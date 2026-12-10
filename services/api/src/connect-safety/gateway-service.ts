import crypto from 'node:crypto';
import { Prisma, type PrismaClient, type AbuseReportCategory, type RecordingConsentStatus } from '@prisma/client';
import { HttpError } from '../errors.js';
import { currentCalendarYear } from '../calendar.js';
import type { NotificationService } from '../notification/notification-service.js';
import { enqueueDomainEvent } from '../employee-notifications/outbox.js';
import { analyzeCommunicationContent, type AttachmentInput } from './content-analyzer.js';
import { buildInvestigationSummary, classifyWithOptionalAi } from './ai-classifier.js';
import { dispatchMaskedCallToProvider, mapProviderEventType } from './call-provider.js';
import { buildAuditIntegrityHash, encryptAtRest, generateOpaqueToken, hmacSignal, redactPiiPreview, sha256Hex } from './crypto.js';
import { loadConnectSafetyPolicy, type ConnectSafetyPolicyConfig } from './policy.js';
import { evaluateCommunicationRisk, type BehavioralContext, type RiskEvaluationResult } from './risk-engine.js';

export interface SessionActorInput {
  viewerUid?: string;
  visitorIp?: string;
  deviceId?: string;
  userAgent?: string;
  guestSessionToken?: string;
  verificationCode?: string;
}

export interface CreateGatewaySessionResult {
  sessionId: string;
  sessionReference: string;
  sessionType: 'GUEST' | 'REGISTERED_USER';
  guestSessionReference: string | null;
  guestSessionToken: string | null;
  participantReference: string;
  recipientReference: string;
  verificationRequired: boolean;
  expiresAt: string;
  monitoringNotice: string;
  recordingPolicy: {
    recordingEnabled: boolean;
    requireDualConsent: boolean;
    noticeText: string;
    consentVersion: string;
  };
}

function makeCode(prefix: string): string {
  return `${prefix}-${currentCalendarYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export class ConnectGatewayService {
  constructor(
    private readonly db: PrismaClient,
    private readonly notificationService?: NotificationService,
  ) {}

  /** Checks whether our safety tables exist on the supplied db handle (allows legacy partial mocks to skip cleanly). */
  isSafetySchemaAvailable(): boolean {
    const d = this.db as any;
    return Boolean(d?.communicationSession?.create && d?.communicationEvent?.create);
  }

  private async resolveInternalUserId(uid?: string): Promise<string | null> {
    if (!uid) return null;
    const u = await this.db.user.findFirst({ where: { firebaseUid: uid }, select: { id: true } });
    return u?.id ?? null;
  }

  /** Appends an immutable CommunicationEvent with optional idempotency. */
  async recordEvent(input: {
    communicationSessionId: string;
    callSessionId?: string | null;
    messageId?: string | null;
    eventType: string;
    actorReference?: string | null;
    eventMetadata?: Record<string, unknown>;
    idempotencyKey?: string;
  }) {
    if (!this.isSafetySchemaAvailable()) return null;
    try {
      return await this.db.communicationEvent.create({
        data: {
          communicationSessionId: input.communicationSessionId,
          callSessionId: input.callSessionId ?? null,
          messageId: input.messageId ?? null,
          eventType: input.eventType,
          actorReference: input.actorReference ?? null,
          eventMetadata: (input.eventMetadata ?? {}) as Prisma.InputJsonValue,
          idempotencyKey: input.idempotencyKey ?? null,
        },
      });
    } catch (err: any) {
      if (err?.code === 'P2002' && input.idempotencyKey) {
        return this.db.communicationEvent.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
      }
      throw err;
    }
  }

  /** Checks active participant/relationship blocks and detects potential block-evasion signals. */
  async checkBlockAndEvasion(params: {
    linkId: string;
    vehicleId: string;
    recipientUserId: string;
    initiatorUserId: string | null;
    guestSessionReference: string | null;
    ipSignalHash: string | null;
    deviceSignalHash: string | null;
  }): Promise<{
    blocked: boolean;
    blockReason?: string;
    blockEvasionMatched: boolean;
    isLikelySharedIp: boolean;
  }> {
    if (!(this.db as any).communicationBlock?.findMany) {
      return { blocked: false, blockEvasionMatched: false, isLikelySharedIp: false };
    }

    const orClauses: Prisma.CommunicationBlockWhereInput[] = [];
    if (params.initiatorUserId) {
      orClauses.push({ blockedUserId: params.initiatorUserId, vehicleId: params.vehicleId });
      orClauses.push({ blockedUserId: params.initiatorUserId, linkId: params.linkId });
      orClauses.push({ blockedReference: `USR-${params.initiatorUserId.slice(0, 12)}` });
    }
    if (params.guestSessionReference) {
      orClauses.push({ blockedGuestRef: params.guestSessionReference, vehicleId: params.vehicleId });
      orClauses.push({ blockedReference: params.guestSessionReference, linkId: params.linkId });
    }
    if (params.deviceSignalHash) {
      orClauses.push({ blockedSignalHash: params.deviceSignalHash, vehicleId: params.vehicleId });
    }

    if (orClauses.length > 0) {
      const directBlock = await this.db.communicationBlock.findFirst({
        where: {
          active: true,
          AND: [
            { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
            { OR: orClauses },
          ],
        },
      });
      if (directBlock) {
        return {
          blocked: true,
          blockReason: directBlock.reason,
          blockEvasionMatched: false,
          isLikelySharedIp: false,
        };
      }
    }

    // Check signal overlap for block evasion without treating shared carrier IP as conclusive proof
    let blockEvasionMatched = false;
    let isLikelySharedIp = false;

    if (params.ipSignalHash) {
      const distinctSessionsOnIp = await this.db.communicationSession.findMany({
        where: {
          ipSignalHash: params.ipSignalHash,
          createdAt: { gte: new Date(Date.now() - 24 * 3_600_000) },
        },
        select: { initiatorUserId: true, guestSessionReference: true },
        take: 20,
      });
      const distinctActors = new Set(
        distinctSessionsOnIp.map(s => s.initiatorUserId || s.guestSessionReference).filter(Boolean),
      );
      if (distinctActors.size >= 5) {
        isLikelySharedIp = true;
      }

      const priorSignalBlock = await this.db.communicationBlock.findFirst({
        where: {
          active: true,
          vehicleId: params.vehicleId,
          blockedSignalHash: params.ipSignalHash,
        },
      });
      if (priorSignalBlock) {
        blockEvasionMatched = true;
      }
    }

    return {
      blocked: false,
      blockEvasionMatched,
      isLikelySharedIp,
    };
  }

  /** Creates or resumes a tracked CommunicationSession with opaque guest token when applicable. */
  async openOrResumeSession(params: {
    link: { id: string; userId: string; vehicleId: string; status: string };
    channel: 'CHAT' | 'VOICE_CALL' | 'ALERT';
    actor: SessionActorInput;
    consentAccepted?: boolean;
  }): Promise<CreateGatewaySessionResult> {
    const policy = await loadConnectSafetyPolicy(this.db);
    const initiatorUserId = await this.resolveInternalUserId(params.actor.viewerUid);
    const sessionType = initiatorUserId ? 'REGISTERED_USER' : 'GUEST';
    const ipSignalHash = hmacSignal(params.actor.visitorIp);
    const deviceSignalHash = hmacSignal(params.actor.deviceId || params.actor.userAgent);

    if (initiatorUserId && initiatorUserId === params.link.userId) {
      throw new HttpError(409, 'CONNECT_SELF_CONTACT', 'You cannot start an anonymous session on your own vehicle.');
    }

    // Resume validated session when guest token is passed
    if (params.actor.guestSessionToken && this.isSafetySchemaAvailable()) {
      const tokenHash = sha256Hex(params.actor.guestSessionToken);
      const existing = await this.db.communicationSession.findUnique({
        where: { sessionTokenHash: tokenHash },
      });
      if (!existing || existing.linkId !== params.link.id) {
        throw new HttpError(401, 'INVALID_SESSION_TOKEN', 'Session token is invalid or bound to another QR code.');
      }
      if (existing.status === 'SUSPENDED' || existing.status === 'BLOCKED') {
        throw new HttpError(403, 'COMMUNICATION_SESSION_BLOCKED', 'This communication session has been restricted for safety.');
      }
      if (existing.status === 'RESTRICTED' && existing.restrictedUntil && existing.restrictedUntil > new Date()) {
        throw new HttpError(403, 'COMMUNICATION_SESSION_RESTRICTED', 'Temporary communication restriction is in effect.');
      }
      if (existing.expiresAt <= new Date() || existing.status === 'EXPIRED' || existing.status === 'ENDED') {
        throw new HttpError(410, 'COMMUNICATION_SESSION_EXPIRED', 'This anonymous session has expired. Scan the QR code again.');
      }

      const initParticipantRef = existing.initiatorUserId
        ? `USR-${existing.initiatorUserId.slice(0, 12)}`
        : existing.guestSessionReference || `GST-${existing.id.slice(0, 10)}`;

      return {
        sessionId: existing.id,
        sessionReference: existing.sessionReference,
        sessionType: existing.sessionType,
        guestSessionReference: existing.guestSessionReference,
        guestSessionToken: null, // Never re-issue existing token
        participantReference: initParticipantRef,
        recipientReference: `OWN-${existing.recipientUserId.slice(0, 12)}`,
        verificationRequired: Boolean(existing.verificationRequired),
        expiresAt: existing.expiresAt.toISOString(),
        monitoringNotice: policy.recording.noticeText,
        recordingPolicy: {
          recordingEnabled: policy.recording.enabled,
          requireDualConsent: policy.recording.requireDualConsent,
          noticeText: policy.recording.noticeText,
          consentVersion: policy.recording.consentVersion,
        },
      };
    }

    // Block check before creating a new session
    const guestRef = initiatorUserId ? null : `GST-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const blockState = await this.checkBlockAndEvasion({
      linkId: params.link.id,
      vehicleId: params.link.vehicleId,
      recipientUserId: params.link.userId,
      initiatorUserId,
      guestSessionReference: guestRef,
      ipSignalHash,
      deviceSignalHash,
    });
    if (blockState.blocked) {
      throw new HttpError(403, 'PARTICIPANT_BLOCKED', 'Communication with this vehicle is blocked.');
    }

    // Prevent unlimited guest sessions: cap active guest sessions per signal hash per hour
    if (!initiatorUserId && ipSignalHash && this.isSafetySchemaAvailable()) {
      const recentGuestCount = await this.db.communicationSession.count({
        where: {
          sessionType: 'GUEST',
          ipSignalHash,
          createdAt: { gte: new Date(Date.now() - 60 * 60_000) },
        },
      });
      // Soft cap at 12 guest sessions/hr on non-shared IP before requiring verification challenge
      const maxGuestSessionsPerHour = Math.max(4, Number(process.env.CONNECT_GUEST_SESSIONS_PER_HOUR) || 12);
      if (recentGuestCount >= maxGuestSessionsPerHour && !blockState.isLikelySharedIp && !params.actor.verificationCode) {
        throw new HttpError(
          429,
          'GUEST_SESSION_LIMIT_REACHED',
          'Too many anonymous contact sessions started recently. Sign in with V MOTIV or verify your contact session before continuing.',
        );
      }
    }

    const rawToken = generateOpaqueToken(32);
    const tokenHash = sha256Hex(rawToken);
    const sessionReference = makeCode('VMC');
    const participantRef = initiatorUserId ? `USR-${initiatorUserId.slice(0, 12)}` : guestRef!;
    const recipientRef = `OWN-${params.link.userId.slice(0, 12)}`;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + (sessionType === 'GUEST' ? 2 * 3_600_000 : 24 * 3_600_000));
    const retentionExpiresAt = new Date(now.getTime() + policy.retention.callMetadataDays * 86_400_000);

    if (!this.isSafetySchemaAvailable()) {
      return {
        sessionId: crypto.randomUUID(),
        sessionReference,
        sessionType,
        guestSessionReference: guestRef,
        guestSessionToken: rawToken,
        participantReference: participantRef,
        recipientReference: recipientRef,
        verificationRequired: false,
        expiresAt: expiresAt.toISOString(),
        monitoringNotice: policy.recording.noticeText,
        recordingPolicy: {
          recordingEnabled: policy.recording.enabled,
          requireDualConsent: policy.recording.requireDualConsent,
          noticeText: policy.recording.noticeText,
          consentVersion: policy.recording.consentVersion,
        },
      };
    }

    const session = await this.db.$transaction(async tx => {
      const created = await tx.communicationSession.create({
        data: {
          sessionReference,
          sessionTokenHash: tokenHash,
          linkId: params.link.id,
          vehicleId: params.link.vehicleId,
          communicationType: params.channel,
          sessionType,
          initiatorUserId,
          recipientUserId: params.link.userId,
          guestSessionReference: guestRef,
          ipSignalHash,
          deviceSignalHash,
          consentVersion: policy.recording.consentVersion,
          policyAcceptedAt: params.consentAccepted === false ? null : now,
          status: 'ACTIVE',
          verificationRequired: blockState.blockEvasionMatched && !blockState.isLikelySharedIp,
          retentionExpiresAt,
          expiresAt,
          metadata: {
            isLikelySharedIp: blockState.isLikelySharedIp,
            blockEvasionMatched: blockState.blockEvasionMatched,
          },
        },
      });

      await tx.communicationParticipant.createMany({
        data: [
          {
            communicationSessionId: created.id,
            participantReference: participantRef,
            userId: initiatorUserId,
            participantRole: sessionType === 'GUEST' ? 'INITIATOR_GUEST' : 'INITIATOR_USER',
            ipSignalHash,
            deviceSignalHash,
          },
          {
            communicationSessionId: created.id,
            participantReference: recipientRef,
            userId: params.link.userId,
            participantRole: 'VEHICLE_OWNER',
          },
        ],
      });

      await tx.communicationEvent.create({
        data: {
          communicationSessionId: created.id,
          eventType: 'SESSION_CREATED',
          actorReference: participantRef,
          eventMetadata: {
            channel: params.channel,
            sessionType,
            vehicleId: params.link.vehicleId,
            verificationRequired: created.verificationRequired,
          },
        },
      });

      return created;
    });

    // If block evasion signal was triggered at session creation, run immediate risk evaluation
    if (blockState.blockEvasionMatched) {
      await this.evaluateAndPersistRisk({
        sessionId: session.id,
        linkId: params.link.id,
        vehicleId: params.link.vehicleId,
        qrCodePreview: `qr_${params.link.id.slice(0, 8)}`,
        actorRef: participantRef,
        policy,
        behavior: {
          now,
          previousScore: 0,
          blockEvasionLinkMatched: true,
          isLikelySharedIp: blockState.isLikelySharedIp,
        },
      });
    }

    return {
      sessionId: session.id,
      sessionReference: session.sessionReference,
      sessionType: session.sessionType,
      guestSessionReference: session.guestSessionReference,
      guestSessionToken: rawToken,
      participantReference: participantRef,
      recipientReference: recipientRef,
      verificationRequired: Boolean(session.verificationRequired),
      expiresAt: session.expiresAt.toISOString(),
      monitoringNotice: policy.recording.noticeText,
      recordingPolicy: {
        recordingEnabled: policy.recording.enabled,
        requireDualConsent: policy.recording.requireDualConsent,
        noticeText: policy.recording.noticeText,
        consentVersion: policy.recording.consentVersion,
      },
    };
  }

  /**
   * 11-Step Chat Monitoring & Delivery Pipeline (Section 5).
   * Validates session, sender, length/attachments, rate limits, content safety + optional AI,
   * hybrid risk score, encrypts content at rest, emits event, triggers alerts/cases, and returns decision.
   */
  async processChatMessage(params: {
    sessionId: string;
    senderRole: 'VISITOR' | 'OWNER';
    senderUserId?: string;
    guestSessionToken?: string;
    text: string;
    attachments?: AttachmentInput[];
    visitorIp?: string;
  }) {
    if (!this.isSafetySchemaAvailable()) {
      const content = analyzeCommunicationContent(params.text, params.attachments);
      return {
        messageId: crypto.randomUUID(),
        deliveryStatus: content.recommendedDecision === 'BLOCK' ? 'BLOCKED' : content.warningBanner ? 'WARNED' : 'DELIVERED',
        warningBanner: content.warningBanner,
        riskScore: content.signals.reduce((a, b) => a + b.points, 0),
        riskLevel: content.maxSeverity,
        blocked: content.recommendedDecision === 'BLOCK',
      };
    }

    const policy = await loadConnectSafetyPolicy(this.db);
    const now = new Date();

    // 1-2. Receive & validate session
    const session = await this.db.communicationSession.findUnique({
      where: { id: params.sessionId },
      include: { link: { select: { id: true, qrTokenPreview: true, status: true, metadata: true } } },
    });
    if (!session) throw new HttpError(404, 'COMMUNICATION_SESSION_NOT_FOUND');
    if (session.status === 'SUSPENDED' || session.status === 'BLOCKED') {
      throw new HttpError(403, 'COMMUNICATION_SESSION_BLOCKED', 'This conversation has been suspended by safety controls.');
    }
    if (session.status === 'RESTRICTED' && session.restrictedUntil && session.restrictedUntil > now) {
      throw new HttpError(403, 'COMMUNICATION_SESSION_RESTRICTED', 'Messaging is temporarily restricted on this session.');
    }
    if (session.expiresAt <= now || session.status === 'ENDED' || session.status === 'EXPIRED') {
      throw new HttpError(409, 'COMMUNICATION_SESSION_ENDED', 'This communication session has ended.');
    }

    // 3. Validate sender permissions (owner vs visitor session token or authenticated user)
    let senderReference = '';
    if (params.senderRole === 'OWNER') {
      const internalUid = await this.resolveInternalUserId(params.senderUserId);
      if (!internalUid || internalUid !== session.recipientUserId) {
        throw new HttpError(403, 'FORBIDDEN_SESSION_SENDER');
      }
      senderReference = `OWN-${internalUid.slice(0, 12)}`;
    } else {
      if (params.guestSessionToken) {
        if (sha256Hex(params.guestSessionToken) !== session.sessionTokenHash) {
          throw new HttpError(403, 'SESSION_TOKEN_MISMATCH', 'Invalid session credential.');
        }
      } else if (session.initiatorUserId && params.senderUserId) {
        const internalUid = await this.resolveInternalUserId(params.senderUserId);
        if (internalUid !== session.initiatorUserId) {
          throw new HttpError(403, 'FORBIDDEN_SESSION_SENDER');
        }
      }
      senderReference = session.initiatorUserId
        ? `USR-${session.initiatorUserId.slice(0, 12)}`
        : session.guestSessionReference || `GST-${session.id.slice(0, 10)}`;
    }

    // Check active block on either direction
    const recipientReference =
      params.senderRole === 'OWNER'
        ? (session.initiatorUserId ? `USR-${session.initiatorUserId.slice(0, 12)}` : session.guestSessionReference || '')
        : `OWN-${session.recipientUserId.slice(0, 12)}`;

    const block = await this.db.communicationBlock.findFirst({
      where: {
        active: true,
        OR: [
          { vehicleId: session.vehicleId, blockedReference: senderReference },
          { blockerReference: recipientReference, blockedReference: senderReference },
          ...(session.initiatorUserId ? [{ blockedUserId: session.initiatorUserId, vehicleId: session.vehicleId }] : []),
          ...(session.guestSessionReference ? [{ blockedGuestRef: session.guestSessionReference, vehicleId: session.vehicleId }] : []),
        ],
      },
    });
    if (block) {
      await this.evaluateAndPersistRisk({
        sessionId: session.id,
        linkId: session.linkId,
        vehicleId: session.vehicleId,
        qrCodePreview: session.link.qrTokenPreview,
        actorRef: senderReference,
        policy,
        behavior: { now, previousScore: session.riskScore, previousScoreAt: session.updatedAt, attemptedContactAfterBlock: true },
      });
      throw new HttpError(403, 'PARTICIPANT_BLOCKED', 'You cannot message this participant because they blocked communication.');
    }

    // 4. Validate length and attachment types
    const text = (params.text || '').trim();
    const attachments = params.attachments ?? [];
    if (!text && attachments.length === 0) {
      throw new HttpError(400, 'INVALID_INPUT', 'Message cannot be empty.');
    }
    if (text.length > policy.limits.maxMessageLength) {
      throw new HttpError(400, 'MESSAGE_TOO_LONG', `Message exceeds ${policy.limits.maxMessageLength} characters.`);
    }
    if (attachments.length > policy.limits.maxAttachmentsPerMessage) {
      throw new HttpError(400, 'TOO_MANY_ATTACHMENTS', `Maximum ${policy.limits.maxAttachmentsPerMessage} attachments allowed.`);
    }

    // 5. Rate limits & behavioral history
    const oneMinuteAgo = new Date(now.getTime() - 60_000);
    const recentWindowAgo = new Date(now.getTime() - policy.limits.multiVehicleWindowMinutes * 60_000);
    const contentHash = sha256Hex(text.toLowerCase());

    const [msgsLastMinute, recentSessionMsgs, distinctVehicleSessions, priorSignals, activeReportCount, fpCount] =
      await Promise.all([
        this.db.communicationMessage.count({
          where: { communicationSessionId: session.id, senderReference, createdAt: { gte: oneMinuteAgo } },
        }),
        this.db.communicationMessage.findMany({
          where: { communicationSessionId: session.id },
          orderBy: { createdAt: 'desc' },
          take: 20,
          select: { senderRole: true, contentHash: true },
        }),
        this.db.communicationSession.findMany({
          where: {
            OR: [
              ...(session.initiatorUserId ? [{ initiatorUserId: session.initiatorUserId }] : []),
              ...(session.guestSessionReference ? [{ guestSessionReference: session.guestSessionReference }] : []),
              ...(session.ipSignalHash ? [{ ipSignalHash: session.ipSignalHash }] : []),
            ],
            createdAt: { gte: recentWindowAgo },
          },
          select: { vehicleId: true },
          take: 25,
        }),
        this.db.communicationRiskAssessment.findMany({
          where: { communicationSessionId: session.id, createdAt: { gte: recentWindowAgo } },
          select: { detectionReasons: true },
          take: 20,
        }),
        this.db.abuseReport.count({
          where: { communicationSessionId: session.id, status: { not: 'DISMISSED' } },
        }),
        this.db.communicationRiskAssessment.count({
          where: { communicationSessionId: session.id, isFalsePositive: true },
        }),
      ]);

    const identicalCount = recentSessionMsgs.filter(m => m.senderRole === params.senderRole && m.contentHash === contentHash).length + 1;
    let unansweredCount = 0;
    for (const m of recentSessionMsgs) {
      if (m.senderRole === params.senderRole) unansweredCount++;
      else break;
    }
    if (params.senderRole === 'VISITOR') unansweredCount++;

    const priorSignalCodes: string[] = [];
    for (const ra of priorSignals) {
      if (Array.isArray(ra.detectionReasons)) {
        for (const r of ra.detectionReasons as any[]) {
          if (r && typeof r.code === 'string') priorSignalCodes.push(r.code);
        }
      }
    }

    const distinctVehicles = new Set(distinctVehicleSessions.map(s => s.vehicleId)).size;

    // 6. Content safety checks + optional AI classifier
    const contentAnalysis = analyzeCommunicationContent(text, attachments);
    const aiResult =
      contentAnalysis.signals.length > 0 || text.length >= 25
        ? await classifyWithOptionalAi(text, `session:${session.sessionReference}`)
        : null;

    // 7. Risk evaluation
    const behavior: BehavioralContext = {
      now,
      previousScore: session.riskScore,
      previousScoreAt: session.updatedAt,
      priorSignalCodesInWindow: priorSignalCodes,
      recentFalsePositiveCount: fpCount,
      messagesSentInLastMinute: msgsLastMinute + 1,
      identicalMessageCountInSession: identicalCount,
      unansweredConsecutiveMessages: unansweredCount,
      distinctVehiclesContactedInWindow: distinctVehicles,
      activeAbuseReportCount: activeReportCount,
      isLikelySharedIp: Boolean((session.metadata as any)?.isLikelySharedIp),
    };

    const risk = evaluateCommunicationRisk({
      policy,
      behavior,
      content: contentAnalysis,
      ai: aiResult,
      evidenceRef: `session:${session.sessionReference}`,
    });

    const isBlockedByContent = contentAnalysis.recommendedDecision === 'BLOCK';
    const isRateLimitedBurst = msgsLastMinute >= policy.limits.messagesPerMinute;
    const deliveryStatus = isBlockedByContent || isRateLimitedBurst
      ? 'BLOCKED'
      : contentAnalysis.warningBanner
      ? 'WARNED'
      : risk.riskLevel === 'CRITICAL'
      ? 'QUARANTINED'
      : 'DELIVERED';

    // 8. Store message securely (never silently discard without recording decision!)
    const msgRetentionExpires = new Date(now.getTime() + policy.retention.messageDays * 86_400_000);
    const messageRecord = await this.db.communicationMessage.create({
      data: {
        communicationSessionId: session.id,
        senderReference,
        senderRole: params.senderRole,
        messageType: attachments.length > 0 ? 'ATTACHMENT' : 'TEXT',
        encryptedContent: encryptAtRest(text || '[ATTACHMENT]'),
        contentHash,
        contentPreviewRedacted: contentAnalysis.redactedPreview,
        attachmentReferences: attachments.length ? (attachments as unknown as Prisma.InputJsonValue) : undefined,
        deliveryStatus,
        moderationDecision: isBlockedByContent ? 'BLOCK' : contentAnalysis.recommendedDecision,
        riskScore: risk.riskScore,
        riskLevel: risk.riskLevel,
        warningBanner: contentAnalysis.warningBanner,
        legalHold: risk.riskLevel === 'HIGH' || risk.riskLevel === 'CRITICAL',
        retentionExpiresAt: msgRetentionExpires,
      },
    });

    // 9 & 10. Create event + persist risk assessment + alert/case if threshold exceeded
    const event = await this.recordEvent({
      communicationSessionId: session.id,
      messageId: messageRecord.id,
      eventType: deliveryStatus === 'BLOCKED' ? 'MESSAGE_BLOCKED' : 'MESSAGE_EVALUATED',
      actorReference: senderReference,
      eventMetadata: {
        deliveryStatus,
        riskScore: risk.riskScore,
        riskLevel: risk.riskLevel,
        riskCategory: risk.riskCategory,
        redactedPreview: contentAnalysis.redactedPreview,
      },
    });

    await this.persistRiskAndAlert({
      sessionId: session.id,
      linkId: session.linkId,
      vehicleId: session.vehicleId,
      qrCodePreview: session.link.qrTokenPreview,
      messageId: messageRecord.id,
      eventId: event?.id,
      actorRef: senderReference,
      policy,
      risk,
      messagesCount: recentSessionMsgs.length + 1,
      callsCount: 0,
    });

    // 11. Deliver according to moderation policy
    if (isRateLimitedBurst) {
      throw new HttpError(429, 'CHAT_RATE_LIMIT_EXCEEDED', 'You are sending messages too quickly. Please pause before sending more.');
    }
    if (isBlockedByContent) {
      throw new HttpError(
        403,
        'MESSAGE_BLOCKED_SAFETY_POLICY',
        contentAnalysis.warningBanner || 'This message violates V MOTIV safety guidelines and was blocked.',
      );
    }

    return {
      messageId: messageRecord.id,
      deliveryStatus,
      moderationDecision: messageRecord.moderationDecision,
      warningBanner: contentAnalysis.warningBanner,
      riskScore: risk.riskScore,
      riskLevel: risk.riskLevel,
      blocked: false,
    };
  }

  /** Creates/updates a CommunicationCallRecord & captures full call lifecycle telemetry. */
  async initiateCallWithSafety(params: {
    sessionId: string;
    legacyCallRefId: string;
    callSessionId: string;
    callerReference: string;
    receiverReference: string;
    recordingRequested?: boolean;
    visitorRecordingConsent?: RecordingConsentStatus;
    ownerPhoneE164?: string | null;
    visitorPhoneE164?: string | null;
    actorIp?: string;
  }) {
    const policy = await loadConnectSafetyPolicy(this.db);
    const now = new Date();

    const wantRecording = Boolean(policy.recording.enabled && params.recordingRequested);
    const visitorConsent: RecordingConsentStatus = wantRecording
      ? (params.visitorRecordingConsent ?? 'PENDING')
      : 'NOT_REQUESTED';

    // Dispatch via masked call provider (fails closed on external provider outage)
    const providerResult = await dispatchMaskedCallToProvider({
      callSessionId: params.callSessionId,
      communicationSessionId: params.sessionId,
      callerReference: params.callerReference,
      receiverReference: params.receiverReference,
      ownerPhoneE164: params.ownerPhoneE164,
      visitorPhoneE164: params.visitorPhoneE164,
      recordingRequested: wantRecording,
    });

    if (!this.isSafetySchemaAvailable()) {
      return { callRecordId: null, providerResult, risk: null };
    }

    const session = await this.db.communicationSession.findUnique({
      where: { id: params.sessionId },
      include: { link: { select: { qrTokenPreview: true } } },
    });
    if (!session) throw new HttpError(404, 'COMMUNICATION_SESSION_NOT_FOUND');

    const oneHourAgo = new Date(now.getTime() - 60 * 60_000);
    const [callsInHour, missedCalls, rejectedCalls, shortCalls, distinctVehicles] = await Promise.all([
      this.db.communicationCallRecord.count({
        where: { session: { linkId: session.linkId }, startedAt: { gte: oneHourAgo } },
      }),
      this.db.communicationCallRecord.count({
        where: { callerReference: params.callerReference, status: 'MISSED', startedAt: { gte: oneHourAgo } },
      }),
      this.db.communicationCallRecord.count({
        where: { callerReference: params.callerReference, status: 'REJECTED', startedAt: { gte: oneHourAgo } },
      }),
      this.db.communicationCallRecord.count({
        where: {
          callerReference: params.callerReference,
          status: 'ENDED',
          durationSeconds: { lt: 10 },
          startedAt: { gte: oneHourAgo },
        },
      }),
      this.db.communicationSession.findMany({
        where: {
          OR: [
            ...(session.initiatorUserId ? [{ initiatorUserId: session.initiatorUserId }] : []),
            ...(session.guestSessionReference ? [{ guestSessionReference: session.guestSessionReference }] : []),
          ],
          createdAt: { gte: new Date(now.getTime() - policy.limits.multiVehicleWindowMinutes * 60_000) },
        },
        select: { vehicleId: true },
        take: 25,
      }),
    ]);

    const callRecord = await this.db.communicationCallRecord.create({
      data: {
        communicationSessionId: params.sessionId,
        legacyCallRefId: params.legacyCallRefId,
        provider: providerResult.provider,
        providerReference: providerResult.providerReference,
        callerReference: params.callerReference,
        receiverReference: params.receiverReference,
        status: 'RINGING',
        startedAt: now,
        visitorRecordingConsent: visitorConsent,
        ownerRecordingConsent: wantRecording ? 'PENDING' : 'NOT_REQUESTED',
        recordingConsentStatus: wantRecording ? 'PENDING' : 'NOT_REQUESTED',
        consentNoticeVersion: policy.recording.consentVersion,
        consentRecordedAt: now,
        retentionExpiresAt: new Date(now.getTime() + policy.retention.callMetadataDays * 86_400_000),
      },
    });

    await this.recordEvent({
      communicationSessionId: params.sessionId,
      callSessionId: callRecord.id,
      eventType: 'CALL_REQUESTED',
      actorReference: params.callerReference,
      eventMetadata: { provider: providerResult.provider, mode: providerResult.mode },
    });
    await this.recordEvent({
      communicationSessionId: params.sessionId,
      callSessionId: callRecord.id,
      eventType: 'CALL_AUTH_PASSED',
      actorReference: params.callerReference,
    });
    await this.recordEvent({
      communicationSessionId: params.sessionId,
      callSessionId: callRecord.id,
      eventType: 'CALL_RINGING',
      actorReference: params.callerReference,
      eventMetadata: { providerReference: providerResult.providerReference },
    });

    const risk = await this.evaluateAndPersistRisk({
      sessionId: params.sessionId,
      linkId: session.linkId,
      vehicleId: session.vehicleId,
      qrCodePreview: session.link.qrTokenPreview,
      callRecordId: callRecord.id,
      actorRef: params.callerReference,
      policy,
      behavior: {
        now,
        previousScore: session.riskScore,
        previousScoreAt: session.updatedAt,
        callsToSameVehicleInHour: callsInHour + 1,
        missedCallsInWindow: missedCalls,
        rejectedCallsInWindow: rejectedCalls,
        shortCallsInWindow: shortCalls,
        distinctVehiclesContactedInWindow: new Set(distinctVehicles.map(v => v.vehicleId)).size,
        isLikelySharedIp: Boolean((session.metadata as any)?.isLikelySharedIp),
      },
    });

    return { callRecordId: callRecord.id, providerResult, risk };
  }

  /** Transitions call lifecycle state cleanly and records immutable call events + durationSeconds. */
  async recordCallTransition(params: {
    legacyCallSessionId?: string;
    callRecordId?: string;
    eventType:
      | 'CALL_RINGING'
      | 'CALL_ANSWERED'
      | 'CALL_REJECTED'
      | 'CALL_MISSED'
      | 'CALL_CONNECTED'
      | 'CALL_ENDED'
      | 'CALL_FAILED'
      | 'CALL_REPORTED'
      | 'CALL_FLAGGED'
      | 'CALL_RESTRICTED';
    actorReference: string;
    endedByRole?: string;
    endReason?: string;
    durationSeconds?: number;
    idempotencyKey?: string;
    metadata?: Record<string, unknown>;
  }) {
    if (!this.isSafetySchemaAvailable()) return null;

    const call = params.callRecordId
      ? await this.db.communicationCallRecord.findUnique({ where: { id: params.callRecordId } })
      : params.legacyCallSessionId
      ? await this.db.communicationCallRecord.findFirst({
          where: {
            OR: [
              { legacyCallRef: { callSessionId: params.legacyCallSessionId } },
              { providerReference: params.legacyCallSessionId },
            ],
          },
        })
      : null;

    if (!call) return null;

    const now = new Date();
    const statusMap: Record<string, any> = {
      CALL_RINGING: 'RINGING',
      CALL_ANSWERED: 'ANSWERED',
      CALL_CONNECTED: 'CONNECTED',
      CALL_REJECTED: 'REJECTED',
      CALL_MISSED: 'MISSED',
      CALL_ENDED: 'ENDED',
      CALL_FAILED: 'FAILED',
      CALL_RESTRICTED: 'RESTRICTED',
    };

    const nextStatus = statusMap[params.eventType];
    const computedDuration =
      typeof params.durationSeconds === 'number'
        ? params.durationSeconds
        : call.answeredAt && (params.eventType === 'CALL_ENDED' || params.eventType === 'CALL_FAILED')
        ? Math.max(0, Math.round((now.getTime() - call.answeredAt.getTime()) / 1000))
        : call.durationSeconds;

    if (nextStatus) {
      await this.db.communicationCallRecord.update({
        where: { id: call.id },
        data: {
          status: nextStatus,
          ...(params.eventType === 'CALL_ANSWERED' || params.eventType === 'CALL_CONNECTED'
            ? { answeredAt: call.answeredAt ?? now }
            : {}),
          ...(['CALL_ENDED', 'CALL_REJECTED', 'CALL_MISSED', 'CALL_FAILED', 'CALL_RESTRICTED'].includes(params.eventType)
            ? {
                endedAt: call.endedAt ?? now,
                endedByRole: params.endedByRole ?? call.endedByRole,
                endReason: params.endReason ?? call.endReason,
                durationSeconds: computedDuration,
              }
            : {}),
        },
      });

      if (call.legacyCallRefId && computedDuration !== null && computedDuration !== undefined) {
        await this.db.connectCallSessionReference.update({
          where: { id: call.legacyCallRefId },
          data: { durationSeconds: computedDuration },
        }).catch(() => undefined);
      }
    }

    await this.recordEvent({
      communicationSessionId: call.communicationSessionId,
      callSessionId: call.id,
      eventType: params.eventType,
      actorReference: params.actorReference,
      idempotencyKey: params.idempotencyKey,
      eventMetadata: {
        durationSeconds: computedDuration,
        endReason: params.endReason,
        ...(params.metadata || {}),
      },
    });

    if (params.eventType === 'CALL_REJECTED' || params.eventType === 'CALL_MISSED') {
      const policy = await loadConnectSafetyPolicy(this.db);
      const session = await this.db.communicationSession.findUnique({
        where: { id: call.communicationSessionId },
        include: { link: { select: { qrTokenPreview: true } } },
      });
      if (session) {
        const oneHourAgo = new Date(now.getTime() - 60 * 60_000);
        const [callsInHour, missedCalls, rejectedCalls] = await Promise.all([
          this.db.communicationCallRecord.count({
            where: { session: { linkId: session.linkId }, startedAt: { gte: oneHourAgo } },
          }),
          this.db.communicationCallRecord.count({
            where: { callerReference: call.callerReference, status: 'MISSED', startedAt: { gte: oneHourAgo } },
          }),
          this.db.communicationCallRecord.count({
            where: { callerReference: call.callerReference, status: 'REJECTED', startedAt: { gte: oneHourAgo } },
          }),
        ]);
        if (rejectedCalls >= 2 || missedCalls >= 3) {
          await this.evaluateAndPersistRisk({
            sessionId: session.id,
            linkId: session.linkId,
            vehicleId: session.vehicleId,
            qrCodePreview: session.link?.qrTokenPreview || `qr_${session.linkId.slice(0, 8)}`,
            callRecordId: call.id,
            actorRef: call.callerReference,
            policy,
            behavior: {
              now,
              previousScore: session.riskScore,
              previousScoreAt: session.updatedAt,
              callsToSameVehicleInHour: callsInHour,
              missedCallsInWindow: missedCalls,
              rejectedCallsInWindow: rejectedCalls,
              isLikelySharedIp: Boolean((session.metadata as any)?.isLikelySharedIp),
            },
          });
        }
      }
    }

    return call;
  }

  /** Explicitly updates recording consent for visitor or owner — NEVER records secretly when denied. */
  async updateRecordingConsent(params: {
    legacyCallSessionId: string;
    role: 'VISITOR' | 'OWNER';
    decision: 'GRANTED' | 'DENIED' | 'REVOKED';
    actorReference: string;
  }) {
    if (!this.isSafetySchemaAvailable()) {
      return { recordingConsentStatus: params.decision, recordingPermitted: false, metadataOnlyFallback: true };
    }

    const call = await this.db.communicationCallRecord.findFirst({
      where: { legacyCallRef: { callSessionId: params.legacyCallSessionId } },
    });
    if (!call) throw new HttpError(404, 'CONNECT_CALL_NOT_FOUND');

    const policy = await loadConnectSafetyPolicy(this.db);
    const visitorConsent = params.role === 'VISITOR' ? params.decision : call.visitorRecordingConsent;
    const ownerConsent = params.role === 'OWNER' ? params.decision : call.ownerRecordingConsent;

    let combined: RecordingConsentStatus = 'PENDING';
    if (visitorConsent === 'REVOKED' || ownerConsent === 'REVOKED') combined = 'REVOKED';
    else if (visitorConsent === 'DENIED' || ownerConsent === 'DENIED') combined = 'DENIED';
    else if (visitorConsent === 'GRANTED' && ownerConsent === 'GRANTED') combined = 'GRANTED';

    await this.db.communicationCallRecord.update({
      where: { id: call.id },
      data: {
        visitorRecordingConsent: visitorConsent,
        ownerRecordingConsent: ownerConsent,
        recordingConsentStatus: combined,
        consentNoticeVersion: policy.recording.consentVersion,
        consentRecordedAt: new Date(),
      },
    });

    await this.recordEvent({
      communicationSessionId: call.communicationSessionId,
      callSessionId: call.id,
      eventType: `RECORDING_CONSENT_${params.decision}`,
      actorReference: params.actorReference,
      eventMetadata: { role: params.role, visitorConsent, ownerConsent, combined },
    });

    return {
      callSessionId: params.legacyCallSessionId,
      visitorConsent,
      ownerConsent,
      recordingConsentStatus: combined,
      recordingPermitted: policy.recording.enabled && combined === 'GRANTED',
      metadataOnlyFallback: combined !== 'GRANTED',
    };
  }

  /** Idempotent telecom provider webhook handler (with recording consent gate). */
  async processProviderWebhook(payload: {
    provider: string;
    providerEventId: string;
    eventType: string;
    callSessionId?: string;
    providerReference?: string;
    durationSeconds?: number;
    recordingRef?: string;
    recordingChecksum?: string;
    signatureVerified: boolean;
  }) {
    if (!this.isSafetySchemaAvailable()) {
      return { received: true, deduplicated: false };
    }

    // Idempotency guard via unique (provider, providerEventId)
    try {
      await this.db.communicationWebhookEvent.create({
        data: {
          provider: payload.provider,
          providerEventId: payload.providerEventId,
          eventType: payload.eventType,
          payload: payload as unknown as Prisma.InputJsonValue,
          signatureVerified: payload.signatureVerified,
        },
      });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        return { received: true, deduplicated: true };
      }
      throw err;
    }

    const normalized = mapProviderEventType(payload.eventType);
    if (!normalized) return { received: true, deduplicated: false, ignored: true };

    const call = await this.db.communicationCallRecord.findFirst({
      where: {
        OR: [
          ...(payload.callSessionId ? [{ legacyCallRef: { callSessionId: payload.callSessionId } }] : []),
          ...(payload.providerReference ? [{ providerReference: payload.providerReference }] : []),
        ],
      },
    });
    if (!call) return { received: true, deduplicated: false, matched: false };

    if (normalized === 'RECORDING_AVAILABLE' && payload.recordingRef) {
      const policy = await loadConnectSafetyPolicy(this.db);
      // Enforce strict legal consent gate: never persist/activate recording if dual consent is not GRANTED!
      if (!policy.recording.enabled || call.recordingConsentStatus !== 'GRANTED') {
        await this.recordEvent({
          communicationSessionId: call.communicationSessionId,
          callSessionId: call.id,
          eventType: 'RECORDING_REJECTED_NO_CONSENT',
          actorReference: `PROVIDER:${payload.provider}`,
          eventMetadata: { consentStatus: call.recordingConsentStatus },
        });
        return { received: true, matched: true, recordingAccepted: false, reason: 'CONSENT_NOT_GRANTED' };
      }

      await this.db.callRecording.create({
        data: {
          callSessionId: call.id,
          communicationSessionId: call.communicationSessionId,
          secureStorageReference: encryptAtRest(payload.recordingRef),
          storageProvider: payload.provider,
          consentRecordReference: {
            visitorConsent: call.visitorRecordingConsent,
            ownerConsent: call.ownerRecordingConsent,
            noticeVersion: call.consentNoticeVersion,
            recordedAt: call.consentRecordedAt?.toISOString(),
          },
          durationSeconds: payload.durationSeconds ?? call.durationSeconds,
          sha256Checksum: payload.recordingChecksum ?? sha256Hex(payload.recordingRef),
          retentionExpiresAt: new Date(Date.now() + policy.retention.recordingDays * 86_400_000),
        },
      });
    } else if (normalized !== 'RECORDING_AVAILABLE') {
      await this.recordCallTransition({
        callRecordId: call.id,
        eventType: normalized,
        actorReference: `PROVIDER:${payload.provider}`,
        durationSeconds: payload.durationSeconds,
        idempotencyKey: `wh:${payload.provider}:${payload.providerEventId}`,
      });
    }

    await this.db.communicationWebhookEvent.update({
      where: { provider_providerEventId: { provider: payload.provider, providerEventId: payload.providerEventId } },
      data: { processedAt: new Date() },
    });

    return { received: true, matched: true, deduplicated: false };
  }

  /** Submits an abuse report from either participant, preserves evidence snapshot, and creates Alert + Moderation Case. */
  async submitAbuseReport(params: {
    communicationSessionId?: string;
    legacyCallSessionId?: string;
    vehicleId?: string;
    linkId?: string;
    reporterRole: 'VISITOR' | 'OWNER';
    reporterUserId?: string;
    guestSessionToken?: string;
    category: AbuseReportCategory;
    description?: string;
    alsoBlock?: boolean;
  }) {
    if (!this.isSafetySchemaAvailable()) {
      return { reportId: crypto.randomUUID(), blocked: Boolean(params.alsoBlock), caseNumber: null };
    }

    const now = new Date();
    const policy = await loadConnectSafetyPolicy(this.db);

    let session = params.communicationSessionId
      ? await this.db.communicationSession.findUnique({ where: { id: params.communicationSessionId }, include: { link: true } })
      : params.legacyCallSessionId
      ? await this.db.communicationSession.findFirst({
          where: { callRecords: { some: { legacyCallRef: { callSessionId: params.legacyCallSessionId } } } },
          include: { link: true },
        })
      : params.linkId || params.vehicleId
      ? await this.db.communicationSession.findFirst({
          where: {
            ...(params.linkId ? { linkId: params.linkId } : {}),
            ...(params.vehicleId ? { vehicleId: params.vehicleId } : {}),
          },
          orderBy: { createdAt: 'desc' },
          include: { link: true },
        })
      : null;

    if (!session) throw new HttpError(404, 'COMMUNICATION_SESSION_NOT_FOUND', 'No matching Connect session found to report.');

    const internalReporterId = await this.resolveInternalUserId(params.reporterUserId);
    if (params.reporterRole === 'OWNER' && (!internalReporterId || internalReporterId !== session.recipientUserId)) {
      throw new HttpError(403, 'FORBIDDEN_REPORT_ACTOR');
    }
    if (params.reporterRole === 'VISITOR' && params.guestSessionToken) {
      if (sha256Hex(params.guestSessionToken) !== session.sessionTokenHash) {
        throw new HttpError(403, 'SESSION_TOKEN_MISMATCH');
      }
    }

    const visitorRef = session.initiatorUserId
      ? `USR-${session.initiatorUserId.slice(0, 12)}`
      : session.guestSessionReference || `GST-${session.id.slice(0, 10)}`;
    const ownerRef = `OWN-${session.recipientUserId.slice(0, 12)}`;

    const reporterReference = params.reporterRole === 'OWNER' ? ownerRef : visitorRef;
    const reportedParticipantReference = params.reporterRole === 'OWNER' ? visitorRef : ownerRef;
    const reportedUserId = params.reporterRole === 'OWNER' ? session.initiatorUserId : session.recipientUserId;

    const report = await this.db.abuseReport.create({
      data: {
        communicationSessionId: session.id,
        vehicleId: session.vehicleId,
        linkId: session.linkId,
        reporterReference,
        reporterUserId: internalReporterId,
        reportedParticipantReference,
        reportedUserId,
        category: params.category,
        description: params.description?.trim().slice(0, 2000) || null,
        evidenceRefs: { sessionReference: session.sessionReference, callSessionId: params.legacyCallSessionId ?? null },
        status: 'OPEN',
        legalHold: true,
        retentionExpiresAt: new Date(now.getTime() + policy.retention.auditLogDays * 86_400_000),
      },
    });

    await this.recordEvent({
      communicationSessionId: session.id,
      eventType: 'ABUSE_REPORT_SUBMITTED',
      actorReference: reporterReference,
      eventMetadata: { reportId: report.id, category: params.category },
    });

    let blockId: string | null = null;
    if (params.alsoBlock) {
      const b = await this.blockParticipant({
        communicationSessionId: session.id,
        blockerRole: params.reporterRole,
        blockerUserId: params.reporterUserId,
        guestSessionToken: params.guestSessionToken,
        reason: `Blocked on report (${params.category}): ${params.description || 'User requested block'}`,
      });
      blockId = b.blockId;
    }

    const totalReports = await this.db.abuseReport.count({
      where: { communicationSessionId: session.id, status: { not: 'DISMISSED' } },
    });

    const result = await this.evaluateAndPersistRisk({
      sessionId: session.id,
      linkId: session.linkId,
      vehicleId: session.vehicleId,
      qrCodePreview: session.link?.qrTokenPreview || `qr_${session.linkId.slice(0, 8)}`,
      actorRef: reportedParticipantReference,
      policy,
      forceCaseCategory: params.category,
      behavior: {
        now,
        previousScore: session.riskScore,
        previousScoreAt: session.updatedAt,
        activeAbuseReportCount: totalReports,
        attemptedContactAfterBlock: Boolean(params.alsoBlock),
      },
    });

    if (result?.moderationCaseId) {
      await this.db.abuseReport.update({
        where: { id: report.id },
        data: { moderationCaseId: result.moderationCaseId, status: 'LINKED_TO_CASE' },
      });
    }

    return {
      reportId: report.id,
      status: result?.moderationCaseId ? 'LINKED_TO_CASE' : report.status,
      caseNumber: result?.caseNumber ?? null,
      blocked: Boolean(blockId),
      blockId,
    };
  }

  /** Immediate blocking between participants — requires NO moderator approval. */
  async blockParticipant(params: {
    communicationSessionId?: string;
    legacyCallSessionId?: string;
    vehicleId?: string;
    blockerRole: 'VISITOR' | 'OWNER';
    blockerUserId?: string;
    guestSessionToken?: string;
    reason?: string;
  }) {
    if (!this.isSafetySchemaAvailable()) {
      return { blocked: true, blockId: crypto.randomUUID(), immediate: true };
    }

    const session = params.communicationSessionId
      ? await this.db.communicationSession.findUnique({ where: { id: params.communicationSessionId } })
      : params.legacyCallSessionId
      ? await this.db.communicationSession.findFirst({
          where: { callRecords: { some: { legacyCallRef: { callSessionId: params.legacyCallSessionId } } } },
        })
      : null;

    if (!session) throw new HttpError(404, 'COMMUNICATION_SESSION_NOT_FOUND');

    const internalBlockerId = await this.resolveInternalUserId(params.blockerUserId);
    if (params.blockerRole === 'OWNER' && (!internalBlockerId || internalBlockerId !== session.recipientUserId)) {
      throw new HttpError(403, 'FORBIDDEN_BLOCK_ACTOR');
    }
    if (params.blockerRole === 'VISITOR' && params.guestSessionToken) {
      if (sha256Hex(params.guestSessionToken) !== session.sessionTokenHash) {
        throw new HttpError(403, 'SESSION_TOKEN_MISMATCH');
      }
    }

    const visitorRef = session.initiatorUserId
      ? `USR-${session.initiatorUserId.slice(0, 12)}`
      : session.guestSessionReference || `GST-${session.id.slice(0, 10)}`;
    const ownerRef = `OWN-${session.recipientUserId.slice(0, 12)}`;

    const blockerReference = params.blockerRole === 'OWNER' ? ownerRef : visitorRef;
    const blockedReference = params.blockerRole === 'OWNER' ? visitorRef : ownerRef;
    const blockedUserId = params.blockerRole === 'OWNER' ? session.initiatorUserId : session.recipientUserId;
    const blockedGuestRef = params.blockerRole === 'OWNER' ? session.guestSessionReference : null;
    const isShared = Boolean((session.metadata as any)?.isLikelySharedIp);
    // Store device/IP evasion signal ONLY when not flagged as shared carrier IP
    const blockedSignalHash =
      params.blockerRole === 'OWNER' ? session.deviceSignalHash || (!isShared ? session.ipSignalHash : null) : null;

    const block = await this.db.$transaction(async tx => {
      const created = await tx.communicationBlock.create({
        data: {
          blockerUserId: internalBlockerId,
          blockerReference,
          blockedReference,
          blockedUserId,
          blockedGuestRef,
          blockedSignalHash,
          vehicleId: session.vehicleId,
          linkId: session.linkId,
          communicationSessionId: session.id,
          reason: (params.reason || 'Participant blocked unwanted contact').slice(0, 500),
          active: true,
        },
      });

      await tx.communicationSession.update({
        where: { id: session.id },
        data: { status: 'BLOCKED', endedAt: new Date() },
      });

      await tx.connectCallSessionReference.updateMany({
        where: { linkId: session.linkId, status: { in: ['RINGING', 'ACCEPTED'] } },
        data: { status: 'CLOSED' },
      });

      return created;
    });

    await this.recordEvent({
      communicationSessionId: session.id,
      eventType: 'PARTICIPANT_BLOCKED',
      actorReference: blockerReference,
      eventMetadata: { blockId: block.id, blockedReference },
    });

    return {
      blocked: true,
      blockId: block.id,
      immediate: true,
      message: 'Contact has been blocked immediately. They can no longer reach you through this session.',
    };
  }

  /** Evaluates risk and updates Session + creates/updates SafetyAlert, ModerationCase & Employee Outbox Notification. */
  async evaluateAndPersistRisk(params: {
    sessionId: string;
    linkId: string;
    vehicleId: string;
    qrCodePreview: string;
    messageId?: string;
    callRecordId?: string;
    eventId?: string;
    actorRef: string;
    policy: ConnectSafetyPolicyConfig;
    behavior: BehavioralContext;
    forceCaseCategory?: string;
  }) {
    if (!this.isSafetySchemaAvailable()) return null;

    const risk = evaluateCommunicationRisk({
      policy: params.policy,
      behavior: params.behavior,
      evidenceRef: `session:${params.sessionId}`,
    });

    return this.persistRiskAndAlert({
      ...params,
      risk,
      messagesCount: 0,
      callsCount: 0,
    });
  }

  private async persistRiskAndAlert(params: {
    sessionId: string;
    linkId: string;
    vehicleId: string;
    qrCodePreview: string;
    messageId?: string;
    callRecordId?: string;
    eventId?: string;
    actorRef: string;
    policy: ConnectSafetyPolicyConfig;
    risk: RiskEvaluationResult;
    forceCaseCategory?: string;
    messagesCount: number;
    callsCount: number;
  }) {
    const { risk } = params;
    const now = new Date();
    const shouldEnforceVerification = risk.shouldRequireVerification;
    const shouldTempRestrict = risk.shouldTempRestrict;

    const assessment = await this.db.communicationRiskAssessment.create({
      data: {
        communicationSessionId: params.sessionId,
        messageId: params.messageId ?? null,
        callSessionId: params.callRecordId ?? null,
        riskScore: risk.riskScore,
        riskLevel: risk.riskLevel,
        riskCategory: params.forceCaseCategory || risk.riskCategory,
        detectionReasons: risk.reasons as unknown as Prisma.InputJsonValue,
        detectionMethod: risk.detectionMethod,
        modelOrRuleVersion: risk.modelOrRuleVersion,
        confidence: risk.confidence,
        recommendedAction: risk.recommendedAction,
        aiUsed: risk.aiUsed,
      },
    });

    await this.db.communicationSession.update({
      where: { id: params.sessionId },
      data: {
        riskScore: risk.riskScore,
        riskLevel: risk.riskLevel,
        ...(shouldEnforceVerification ? { verificationRequired: true } : {}),
        ...(shouldTempRestrict
          ? {
              status: 'RESTRICTED',
              restrictedUntil: new Date(now.getTime() + params.policy.enforcement.tempRestrictMinutes * 60_000),
            }
          : {}),
        ...(risk.riskLevel === 'HIGH' || risk.riskLevel === 'CRITICAL' ? { legalHold: true } : {}),
      },
    });

    const openCaseNeeded = risk.shouldCreateAlert || Boolean(params.forceCaseCategory);
    if (!openCaseNeeded) {
      return { assessmentId: assessment.id, risk, moderationCaseId: null, caseNumber: null };
    }

    // Reuse active non-closed ModerationCase on this session to prevent alert storming
    let modCase = await this.db.moderationCase.findFirst({
      where: {
        communicationSessionId: params.sessionId,
        status: { in: ['NEW', 'TRIAGED', 'ASSIGNED', 'UNDER_REVIEW', 'ACTION_REQUIRED', 'ESCALATED'] },
      },
      orderBy: { createdAt: 'desc' },
    });

    const casePriority =
      risk.riskLevel === 'CRITICAL' || params.forceCaseCategory === 'THREATENING_BEHAVIOUR' ? 'CRITICAL' : risk.riskLevel;
    const summaryText = buildInvestigationSummary({
      caseNumber: modCase?.caseNumber || 'NEW-CASE',
      riskScore: risk.riskScore,
      riskLevel: casePriority,
      riskCategory: params.forceCaseCategory || risk.riskCategory,
      reasons: risk.reasons,
      reportsCount: params.forceCaseCategory ? 1 : 0,
      messagesCount: params.messagesCount,
      callsCount: params.callsCount,
    });

    const evidenceManifest = {
      sessionId: params.sessionId,
      assessmentId: assessment.id,
      messageId: params.messageId ?? null,
      callRecordId: params.callRecordId ?? null,
      eventId: params.eventId ?? null,
      capturedAt: now.toISOString(),
      reasonCodes: risk.reasons.map(r => r.code),
    };
    const evidenceHash = sha256Hex(JSON.stringify(evidenceManifest));

    if (!modCase) {
      const caseNumber = makeCode('SAF');
      modCase = await this.db.moderationCase.create({
        data: {
          caseNumber,
          communicationSessionId: params.sessionId,
          riskAssessmentId: assessment.id,
          vehicleId: params.vehicleId,
          linkId: params.linkId,
          qrCodePreview: params.qrCodePreview,
          status: 'NEW',
          priority: casePriority,
          riskScore: risk.riskScore,
          riskCategory: params.forceCaseCategory || risk.riskCategory,
          evidenceSnapshot: evidenceManifest as Prisma.InputJsonValue,
          evidenceHash,
          legalHold: true,
          summary: summaryText.replace('NEW-CASE', caseNumber),
          retentionExpiresAt: new Date(now.getTime() + params.policy.retention.auditLogDays * 86_400_000),
        },
      });
    } else {
      modCase = await this.db.moderationCase.update({
        where: { id: modCase.id },
        data: {
          priority: modCase.priority === 'CRITICAL' ? 'CRITICAL' : casePriority,
          riskScore: Math.max(modCase.riskScore, risk.riskScore),
          riskAssessmentId: assessment.id,
          evidenceSnapshot: evidenceManifest as Prisma.InputJsonValue,
          evidenceHash,
          summary: summaryText,
        },
      });
    }

    const alertReason =
      risk.reasons[0]?.label ||
      (params.forceCaseCategory ? `Abuse report submitted (${params.forceCaseCategory})` : 'Risk threshold exceeded');

    await this.db.safetyAlert.create({
      data: {
        alertCode: makeCode('ALT'),
        communicationSessionId: params.sessionId,
        moderationCaseId: modCase.id,
        userOrGuestRef: params.actorRef,
        vehicleQrRef: params.qrCodePreview,
        riskLevel: casePriority,
        detectionReason: alertReason,
        relatedEventIds: [params.eventId, params.messageId, params.callRecordId].filter(Boolean) as Prisma.InputJsonValue,
        reviewStatus: modCase.status,
      },
    });

    // Notify safety team cleanly through existing Employee Notification Outbox (NEVER leak message text!)
    const eventType =
      risk.riskCategory === 'THREAT' || params.forceCaseCategory === 'THREATENING_BEHAVIOUR'
        ? 'CONNECT_CRITICAL_THREAT_DETECTED'
        : ['FRAUD_SCAM', 'IMPERSONATION', 'PHISHING_URL'].includes(risk.riskCategory) ||
          ['FRAUD_OR_SCAM', 'SUSPICIOUS_PAYMENT_REQUEST'].includes(params.forceCaseCategory || '')
        ? 'CONNECT_FRAUD_INDICATOR_DETECTED'
        : risk.reasons.some(r => ['CONTACT_AFTER_BLOCK', 'BLOCK_EVASION_INDICATED', 'REPEATED_REJECTED_CALLS'].includes(r.code))
        ? 'CONNECT_REPEATED_HARASSMENT_REPORTED'
        : 'CONNECT_ABUSE_REPORTED';

    await enqueueDomainEvent(this.db, {
      eventType,
      aggregateId: modCase.id,
      payload: {
        referenceCode: modCase.caseNumber,
        reasonCode: params.forceCaseCategory || risk.riskCategory,
        status: modCase.status,
      },
      dedupKey: `${eventType}:${modCase.id}:${Math.floor(now.getTime() / (10 * 60_000))}`,
    }).catch(err => console.warn('[SAFETY_OUTBOX_ENQUEUE_WARN]', err?.message || err));

    return { assessmentId: assessment.id, risk, moderationCaseId: modCase.id, caseNumber: modCase.caseNumber };
  }
}
