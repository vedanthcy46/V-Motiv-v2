import { Prisma, type PrismaClient, type ModerationActionType, type ModerationCaseStatus } from '@prisma/client';
import { HttpError } from '../errors.js';
import type { AdminActor } from '../admin-store.js';
import { requirePermission } from '../admin-store.js';
import { enqueueDomainEvent } from '../employee-notifications/outbox.js';
import {
  buildAuditIntegrityHash,
  decryptAtRest,
  issueRecordingAccessToken,
  verifyRecordingAccessToken,
} from './crypto.js';
import { CONNECT_SAFETY_POLICY_KEY, DEFAULT_CONNECT_SAFETY_POLICY, loadConnectSafetyPolicy } from './policy.js';
import { runConnectRetentionSweep } from './retention.js';

export interface SafetyCaseFilters {
  page?: number;
  limit?: number;
  status?: string;
  riskLevel?: string;
  riskCategory?: string;
  communicationType?: string;
  vehicleId?: string;
  assignedEmployeeId?: string;
  search?: string;
  from?: Date;
  to?: Date;
  sort?: 'newest' | 'risk_desc' | 'priority_desc';
}

export class ConnectSafetyModerationService {
  constructor(private readonly db: PrismaClient) {}

  private actorRef(actor: AdminActor): string {
    return `${actor.employeeCode || 'EMP'}:${actor.userId.slice(0, 8)}`;
  }

  /** Appends an immutable record to CommunicationAuditLog with integrity digest. */
  async writeAuditLog(params: {
    actor: AdminActor;
    action: string;
    resourceType: string;
    resourceId: string;
    reason: string;
    ipAddress?: string;
    correlationId?: string;
    metadata?: Record<string, unknown>;
  }) {
    const now = new Date();
    const actorReference = this.actorRef(params.actor);
    const reason = params.reason.trim().slice(0, 500);
    return this.db.communicationAuditLog.create({
      data: {
        employeeId: params.actor.userId,
        actorReference,
        action: params.action,
        resourceType: params.resourceType,
        resourceId: params.resourceId,
        reason,
        ipAddress: params.ipAddress ?? null,
        correlationId: params.correlationId ?? null,
        metadata: (params.metadata ?? {}) as Prisma.InputJsonValue,
        integrityHash: buildAuditIntegrityHash({
          actorReference,
          action: params.action,
          resourceType: params.resourceType,
          resourceId: params.resourceId,
          reason,
          timestampIso: now.toISOString(),
        }),
        timestamp: now,
      },
    });
  }

  /** Section 10: Real DB overview metrics (zero fake/demo figures). */
  async getDashboardOverview(actor: AdminActor) {
    requirePermission(actor, 'connect.safety.dashboard');
    const now = new Date();
    const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

    const [
      totalSessions,
      guestSessions,
      registeredSessions,
      callsToday,
      messagesToday,
      activeCalls,
      flaggedCommunications,
      highRiskSessions,
      criticalAlerts,
      pendingInvestigations,
      resolvedCases,
      falsePositiveCases,
      activeBlocks,
    ] = await Promise.all([
      this.db.communicationSession.count(),
      this.db.communicationSession.count({ where: { sessionType: 'GUEST' } }),
      this.db.communicationSession.count({ where: { sessionType: 'REGISTERED_USER' } }),
      this.db.communicationCallRecord.count({ where: { startedAt: { gte: startOfToday } } }),
      this.db.communicationMessage.count({ where: { createdAt: { gte: startOfToday } } }),
      this.db.communicationCallRecord.count({
        where: { status: { in: ['REQUESTED', 'RINGING', 'ANSWERED', 'CONNECTED'] } },
      }),
      this.db.moderationCase.count({
        where: { status: { in: ['NEW', 'TRIAGED', 'ASSIGNED', 'UNDER_REVIEW', 'ACTION_REQUIRED', 'ESCALATED'] } },
      }),
      this.db.communicationSession.count({ where: { riskLevel: { in: ['HIGH', 'CRITICAL'] } } }),
      this.db.safetyAlert.count({
        where: { riskLevel: 'CRITICAL', reviewStatus: { notIn: ['RESOLVED', 'CLOSED', 'FALSE_POSITIVE'] } },
      }),
      this.db.moderationCase.count({
        where: { status: { in: ['NEW', 'TRIAGED', 'ASSIGNED', 'UNDER_REVIEW', 'ACTION_REQUIRED'] } },
      }),
      this.db.moderationCase.count({ where: { status: { in: ['RESOLVED', 'CLOSED', 'FALSE_POSITIVE'] } } }),
      this.db.moderationCase.count({ where: { status: 'FALSE_POSITIVE' } }),
      this.db.communicationBlock.count({ where: { active: true } }),
    ]);

    const falsePositiveRate =
      resolvedCases > 0 ? Number(((falsePositiveCases / resolvedCases) * 100).toFixed(1)) : 0;

    // 7-day trend buckets from real DB timestamps
    const sevenDaysAgo = new Date(startOfToday.getTime() - 6 * 86_400_000);
    const [recentSessions, recentCases] = await Promise.all([
      this.db.communicationSession.findMany({
        where: { createdAt: { gte: sevenDaysAgo } },
        select: { createdAt: true, communicationType: true, riskLevel: true },
        take: 5000,
      }),
      this.db.moderationCase.findMany({
        where: { createdAt: { gte: sevenDaysAgo } },
        select: { createdAt: true, priority: true },
        take: 2000,
      }),
    ]);

    const trendMap = new Map<string, { date: string; sessions: number; flagged: number; critical: number }>();
    for (let i = 0; i < 7; i++) {
      const d = new Date(sevenDaysAgo.getTime() + i * 86_400_000).toISOString().slice(0, 10);
      trendMap.set(d, { date: d, sessions: 0, flagged: 0, critical: 0 });
    }
    for (const s of recentSessions) {
      const d = s.createdAt.toISOString().slice(0, 10);
      const entry = trendMap.get(d);
      if (entry) entry.sessions += 1;
    }
    for (const c of recentCases) {
      const d = c.createdAt.toISOString().slice(0, 10);
      const entry = trendMap.get(d);
      if (entry) {
        entry.flagged += 1;
        if (c.priority === 'CRITICAL') entry.critical += 1;
      }
    }

    return {
      kpis: {
        totalSessions,
        guestSessions,
        registeredSessions,
        callsToday,
        messagesToday,
        activeCalls,
        flaggedCommunications,
        highRiskSessions,
        criticalAlerts,
        pendingInvestigations,
        resolvedCases,
        falsePositiveCases,
        falsePositiveRate,
        activeBlocks,
      },
      trends: [...trendMap.values()],
    };
  }

  /** Section 10B: Active Calls Metadata View (no personal phone numbers). */
  async listActiveCalls(actor: AdminActor, page = 1, limit = 25) {
    requirePermission(actor, 'connect.session.read');
    const skip = Math.max(0, (page - 1) * limit);
    const where: Prisma.CommunicationCallRecordWhereInput = {
      status: { in: ['REQUESTED', 'RINGING', 'ANSWERED', 'CONNECTED'] },
    };

    const [total, items] = await Promise.all([
      this.db.communicationCallRecord.count({ where }),
      this.db.communicationCallRecord.findMany({
        where,
        orderBy: { startedAt: 'desc' },
        skip,
        take: limit,
        include: {
          session: {
            select: {
              sessionReference: true,
              sessionType: true,
              vehicleId: true,
              riskScore: true,
              riskLevel: true,
              link: { select: { qrTokenPreview: true } },
            },
          },
        },
      }),
    ]);

    return {
      page,
      limit,
      total,
      items: items.map(c => ({
        id: c.id,
        sessionId: c.communicationSessionId,
        sessionReference: c.session.sessionReference,
        callerReference: c.callerReference,
        recipientReference: c.receiverReference,
        qrReference: c.session.link.qrTokenPreview,
        vehicleId: c.session.vehicleId,
        provider: c.provider,
        providerReference: c.providerReference,
        status: c.status,
        startedAt: c.startedAt,
        answeredAt: c.answeredAt,
        recordingConsentStatus: c.recordingConsentStatus,
        riskScore: c.session.riskScore,
        riskLevel: c.session.riskLevel,
      })),
    };
  }

  /** Section 10C: Message Monitoring Metadata List (raw content withheld until audited view). */
  async listMessagesMetadata(actor: AdminActor, filters: SafetyCaseFilters) {
    requirePermission(actor, 'connect.session.read');
    const page = Math.max(1, filters.page ?? 1);
    const limit = Math.min(100, Math.max(1, filters.limit ?? 25));
    const where: Prisma.CommunicationMessageWhereInput = {
      deletedAt: null,
      ...(filters.riskLevel ? { riskLevel: filters.riskLevel as any } : {}),
      ...(filters.vehicleId ? { session: { vehicleId: filters.vehicleId } } : {}),
      ...(filters.from || filters.to
        ? {
            createdAt: {
              ...(filters.from ? { gte: filters.from } : {}),
              ...(filters.to ? { lte: filters.to } : {}),
            },
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      this.db.communicationMessage.count({ where }),
      this.db.communicationMessage.findMany({
        where,
        orderBy: filters.sort === 'risk_desc' ? { riskScore: 'desc' } : { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          session: {
            select: {
              sessionReference: true,
              vehicleId: true,
              recipientUserId: true,
              link: { select: { qrTokenPreview: true } },
            },
          },
          riskAssessments: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { riskCategory: true, detectionReasons: true },
          },
        },
      }),
    ]);

    return {
      page,
      limit,
      total,
      canDecryptContent: actor.permissions.includes('connect.message.read'),
      items: rows.map(m => {
        const ra = m.riskAssessments[0];
        const firstReason = Array.isArray(ra?.detectionReasons)
          ? (ra.detectionReasons[0] as any)?.label || null
          : null;
        return {
          id: m.id,
          sessionId: m.communicationSessionId,
          sessionReference: m.session.sessionReference,
          qrReference: m.session.link.qrTokenPreview,
          senderReference: m.senderReference,
          senderRole: m.senderRole,
          recipientReference: `OWN-${m.session.recipientUserId.slice(0, 12)}`,
          timestamp: m.createdAt,
          riskScore: m.riskScore,
          riskLevel: m.riskLevel,
          riskCategory: ra?.riskCategory ?? 'CLEAN',
          detectionReason: firstReason,
          deliveryStatus: m.deliveryStatus,
          moderationDecision: m.moderationDecision,
          redactedPreview: m.contentPreviewRedacted,
        };
      }),
    };
  }

  /** Decrypts a specific message or session transcript ONLY with connect.message.read + audited reason. */
  async viewPermittedMessageContent(actor: AdminActor, messageId: string, reason: string, ipAddress?: string) {
    requirePermission(actor, 'connect.message.read');
    if (!reason || reason.trim().length < 5) {
      throw new HttpError(400, 'REASON_REQUIRED', 'An investigation reason (min 5 chars) is required to view message content.');
    }

    const msg = await this.db.communicationMessage.findUnique({ where: { id: messageId } });
    if (!msg) throw new HttpError(404, 'MESSAGE_NOT_FOUND');

    await this.writeAuditLog({
      actor,
      action: 'MESSAGE_CONTENT_VIEWED',
      resourceType: 'CommunicationMessage',
      resourceId: msg.id,
      reason,
      ipAddress,
      metadata: { communicationSessionId: msg.communicationSessionId },
    });

    return {
      id: msg.id,
      communicationSessionId: msg.communicationSessionId,
      senderReference: msg.senderReference,
      senderRole: msg.senderRole,
      content: msg.deletedAt ? '[PURGED_BY_RETENTION_POLICY]' : decryptAtRest(msg.encryptedContent),
      contentHash: msg.contentHash,
      deliveryStatus: msg.deliveryStatus,
      riskScore: msg.riskScore,
      riskLevel: msg.riskLevel,
      createdAt: msg.createdAt,
    };
  }

  /** Section 10D & 11: Flagged Communications & Moderation Queue. */
  async listModerationCases(actor: AdminActor, filters: SafetyCaseFilters) {
    requirePermission(actor, 'connect.case.read');
    const page = Math.max(1, filters.page ?? 1);
    const limit = Math.min(100, Math.max(1, filters.limit ?? 25));

    const where: Prisma.ModerationCaseWhereInput = {
      ...(filters.status ? { status: filters.status as ModerationCaseStatus } : {}),
      ...(filters.riskLevel ? { priority: filters.riskLevel as any } : {}),
      ...(filters.riskCategory ? { riskCategory: filters.riskCategory } : {}),
      ...(filters.vehicleId ? { vehicleId: filters.vehicleId } : {}),
      ...(filters.assignedEmployeeId ? { assignedEmployeeId: filters.assignedEmployeeId } : {}),
      ...(filters.communicationType
        ? { session: { communicationType: filters.communicationType as any } }
        : {}),
      ...(filters.from || filters.to
        ? {
            createdAt: {
              ...(filters.from ? { gte: filters.from } : {}),
              ...(filters.to ? { lte: filters.to } : {}),
            },
          }
        : {}),
      ...(filters.search
        ? {
            OR: [
              { caseNumber: { contains: filters.search, mode: 'insensitive' } },
              { qrCodePreview: { contains: filters.search, mode: 'insensitive' } },
              { riskCategory: { contains: filters.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const orderBy: Prisma.ModerationCaseOrderByWithRelationInput[] =
      filters.sort === 'risk_desc'
        ? [{ riskScore: 'desc' }, { createdAt: 'desc' }]
        : filters.sort === 'priority_desc'
        ? [{ priority: 'desc' }, { createdAt: 'desc' }]
        : [{ createdAt: 'desc' }];

    const [total, cases] = await Promise.all([
      this.db.moderationCase.count({ where }),
      this.db.moderationCase.findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
        include: {
          session: {
            select: {
              id: true,
              sessionReference: true,
              communicationType: true,
              sessionType: true,
              status: true,
              guestSessionReference: true,
              initiatorUserId: true,
              recipientUserId: true,
              vehicle: { select: { id: true, make: true, model: true, year: true } },
            },
          },
          assignedEmployee: {
            select: { userId: true, employeeCode: true, user: { select: { displayName: true, email: true } } },
          },
          _count: { select: { reports: true, actions: true, alerts: true } },
        },
      }),
    ]);

    return {
      page,
      limit,
      total,
      items: cases.map(c => ({
        id: c.id,
        caseNumber: c.caseNumber,
        status: c.status,
        priority: c.priority,
        riskScore: c.riskScore,
        riskCategory: c.riskCategory,
        qrReference: c.qrCodePreview,
        vehicleLabel: c.session.vehicle
          ? `${c.session.vehicle.year} ${c.session.vehicle.make} ${c.session.vehicle.model}`
          : 'Vehicle',
        sessionId: c.communicationSessionId,
        sessionReference: c.session.sessionReference,
        communicationType: c.session.communicationType,
        sessionType: c.session.sessionType,
        sessionStatus: c.session.status,
        initiatorReference: c.session.initiatorUserId
          ? `USR-${c.session.initiatorUserId.slice(0, 12)}`
          : c.session.guestSessionReference || 'GUEST',
        recipientReference: `OWN-${c.session.recipientUserId.slice(0, 12)}`,
        assignedEmployee: c.assignedEmployee
          ? {
              id: c.assignedEmployee.userId,
              name: c.assignedEmployee.user.displayName || c.assignedEmployee.user.email,
              code: c.assignedEmployee.employeeCode,
            }
          : null,
        reportsCount: c._count.reports,
        actionsCount: c._count.actions,
        alertsCount: c._count.alerts,
        summary: c.summary,
        legalHold: c.legalHold,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      })),
    };
  }

  /** Section 11: Full Investigation Case Detail with permission-gated message transcripts & recording metadata. */
  async getModerationCaseDetail(actor: AdminActor, caseId: string, viewReason?: string, ipAddress?: string) {
    requirePermission(actor, 'connect.case.read');
    const c = await this.db.moderationCase.findUnique({
      where: { id: caseId },
      include: {
        session: {
          include: {
            link: { select: { id: true, qrTokenPreview: true, status: true } },
            vehicle: { select: { id: true, make: true, model: true, year: true } },
            participants: true,
            events: { orderBy: { timestamp: 'asc' }, take: 200 },
            callRecords: {
              orderBy: { startedAt: 'desc' },
              include: {
                recordings: { where: { deletedAt: null } },
              },
            },
            riskAssessments: { orderBy: { createdAt: 'desc' } },
          },
        },
        reports: { orderBy: { createdAt: 'desc' } },
        alerts: { orderBy: { createdAt: 'desc' } },
        actions: {
          orderBy: { createdAt: 'desc' },
          include: {
            employee: {
              select: { userId: true, employeeCode: true, user: { select: { displayName: true, email: true } } },
            },
          },
        },
        assignedEmployee: {
          select: { userId: true, employeeCode: true, user: { select: { displayName: true, email: true } } },
        },
      },
    });
    if (!c) throw new HttpError(404, 'MODERATION_CASE_NOT_FOUND');

    const canReadMessages = actor.permissions.includes('connect.message.read');
    const canReadRecordings = actor.permissions.includes('connect.recording.read');

    const messages = await this.db.communicationMessage.findMany({
      where: { communicationSessionId: c.communicationSessionId },
      orderBy: { createdAt: 'asc' },
      take: 200,
    });

    const revealMessages = canReadMessages && Boolean(viewReason && viewReason.trim().length >= 5);
    if (revealMessages) {
      await this.writeAuditLog({
        actor,
        action: 'CASE_MESSAGES_REVIEWED',
        resourceType: 'ModerationCase',
        resourceId: c.id,
        reason: viewReason!.trim(),
        ipAddress,
        metadata: { caseNumber: c.caseNumber, messageCount: messages.length },
      });
    } else {
      await this.writeAuditLog({
        actor,
        action: 'MODERATION_CASE_VIEWED',
        resourceType: 'ModerationCase',
        resourceId: c.id,
        reason: viewReason?.trim() || 'Opened case in Moderation Queue (metadata only)',
        ipAddress,
        metadata: { caseNumber: c.caseNumber },
      });
    }

    const hasConsentedRecording = c.session.callRecords.some(
      cr => cr.recordingConsentStatus === 'GRANTED' && cr.recordings.length > 0,
    );

    return {
      case: {
        id: c.id,
        caseNumber: c.caseNumber,
        status: c.status,
        priority: c.priority,
        riskScore: c.riskScore,
        riskCategory: c.riskCategory,
        summary: c.summary,
        resolution: c.resolution,
        legalHold: c.legalHold,
        evidenceHash: c.evidenceHash,
        evidenceSnapshot: c.evidenceSnapshot,
        evidenceScope: hasConsentedRecording
          ? 'CONSENTED_RECORDING_AND_METADATA'
          : messages.length > 0
          ? 'CHAT_CONTENT_AND_METADATA'
          : 'CALL_METADATA_AND_REPORTS_ONLY',
        assignedEmployee: c.assignedEmployee
          ? {
              id: c.assignedEmployee.userId,
              name: c.assignedEmployee.user.displayName || c.assignedEmployee.user.email,
              code: c.assignedEmployee.employeeCode,
            }
          : null,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      },
      session: {
        id: c.session.id,
        sessionReference: c.session.sessionReference,
        communicationType: c.session.communicationType,
        sessionType: c.session.sessionType,
        status: c.session.status,
        qrReference: c.session.link.qrTokenPreview,
        qrStatus: c.session.link.status,
        vehicleLabel: `${c.session.vehicle.year} ${c.session.vehicle.make} ${c.session.vehicle.model}`,
        riskScore: c.session.riskScore,
        riskLevel: c.session.riskLevel,
        verificationRequired: c.session.verificationRequired,
        restrictedUntil: c.session.restrictedUntil,
        createdAt: c.session.createdAt,
        expiresAt: c.session.expiresAt,
      },
      permissions: {
        canReadMessages,
        messagesUnlocked: revealMessages,
        canReadRecordings,
      },
      riskAssessments: c.session.riskAssessments,
      messages: messages.map(m => ({
        id: m.id,
        senderReference: m.senderReference,
        senderRole: m.senderRole,
        deliveryStatus: m.deliveryStatus,
        moderationDecision: m.moderationDecision,
        riskScore: m.riskScore,
        riskLevel: m.riskLevel,
        contentHash: m.contentHash,
        redactedPreview: m.contentPreviewRedacted,
        decryptedContent: revealMessages
          ? m.deletedAt
            ? '[PURGED_BY_RETENTION_POLICY]'
            : decryptAtRest(m.encryptedContent)
          : null,
        createdAt: m.createdAt,
      })),
      callRecords: c.session.callRecords.map(cr => ({
        id: cr.id,
        provider: cr.provider,
        providerReference: cr.providerReference,
        callerReference: cr.callerReference,
        receiverReference: cr.receiverReference,
        status: cr.status,
        startedAt: cr.startedAt,
        answeredAt: cr.answeredAt,
        endedAt: cr.endedAt,
        durationSeconds: cr.durationSeconds,
        visitorRecordingConsent: cr.visitorRecordingConsent,
        ownerRecordingConsent: cr.ownerRecordingConsent,
        recordingConsentStatus: cr.recordingConsentStatus,
        recordings: cr.recordings.map(r => ({
          id: r.id,
          accessClassification: r.accessClassification,
          durationSeconds: r.durationSeconds,
          retentionExpiresAt: r.retentionExpiresAt,
          createdAt: r.createdAt,
          consentProof: r.consentRecordReference,
        })),
      })),
      events: c.session.events,
      reports: c.reports,
      alerts: c.alerts,
      actions: c.actions.map(a => ({
        id: a.id,
        actionType: a.actionType,
        reason: a.reason,
        durationMinutes: a.durationMinutes,
        previousStatus: a.previousStatus,
        newStatus: a.newStatus,
        employeeName: a.employee.user.displayName || a.employee.user.email,
        employeeCode: a.employee.employeeCode,
        createdAt: a.createdAt,
      })),
    };
  }

  /** Section 11: Apply Moderation Action / Case Transition with immutable audit logging. */
  async applyModerationAction(
    actor: AdminActor,
    caseId: string,
    input: {
      actionType: ModerationActionType;
      reason: string;
      assigneeEmployeeId?: string;
      nextStatus?: ModerationCaseStatus;
      durationMinutes?: number;
    },
    ipAddress?: string,
  ) {
    // High-impact blocking/escalation requires connect.case.escalate; routine triage/notes/warnings require connect.case.manage
    const escalationActions = new Set<ModerationActionType>([
      'SESSION_SUSPENDED',
      'QR_BLOCKED',
      'BLOCK_LIFTED',
      'ESCALATED',
    ]);
    if (escalationActions.has(input.actionType)) {
      requirePermission(actor, 'connect.case.escalate');
    } else {
      requirePermission(actor, 'connect.case.manage');
    }

    const reason = input.reason.trim();
    if (reason.length < 5) {
      throw new HttpError(400, 'REASON_REQUIRED', 'A written moderation reason (min 5 characters) is mandatory.');
    }

    const modCase = await this.db.moderationCase.findUnique({
      where: { id: caseId },
      include: { session: true },
    });
    if (!modCase) throw new HttpError(404, 'MODERATION_CASE_NOT_FOUND');

    const now = new Date();
    const defaultNextStatusMap: Partial<Record<ModerationActionType, ModerationCaseStatus>> = {
      CASE_ASSIGNED: 'ASSIGNED',
      ESCALATED: 'ESCALATED',
      MARKED_FALSE_POSITIVE: 'FALSE_POSITIVE',
      RESOLVED: 'RESOLVED',
      REOPENED: 'UNDER_REVIEW',
      WARNING_ISSUED: 'ACTION_REQUIRED',
      TEMP_RESTRICTION: 'ACTION_REQUIRED',
      SESSION_SUSPENDED: 'RESOLVED',
      QR_BLOCKED: 'RESOLVED',
    };
    const nextStatus = input.nextStatus || defaultNextStatusMap[input.actionType] || modCase.status;

    const updated = await this.db.$transaction(async tx => {
      const caseUpdate = await tx.moderationCase.update({
        where: { id: modCase.id },
        data: {
          status: nextStatus,
          ...(input.actionType === 'CASE_ASSIGNED' && input.assigneeEmployeeId
            ? { assignedEmployeeId: input.assigneeEmployeeId }
            : {}),
          ...(input.actionType === 'ESCALATED' ? { priority: 'CRITICAL' } : {}),
          ...(['RESOLVED', 'FALSE_POSITIVE', 'CLOSED'].includes(nextStatus)
            ? { resolvedAt: now, resolution: reason }
            : {}),
        },
      });

      const actionRecord = await tx.moderationAction.create({
        data: {
          moderationCaseId: modCase.id,
          employeeId: actor.userId,
          actionType: input.actionType,
          reason,
          durationMinutes: input.durationMinutes ?? null,
          previousStatus: modCase.status,
          newStatus: nextStatus,
          metadata: input.assigneeEmployeeId ? { assigneeEmployeeId: input.assigneeEmployeeId } : undefined,
        },
      });

      // Keep SafetyAlerts synchronized (alerts never vanish; they maintain status history)
      await tx.safetyAlert.updateMany({
        where: { moderationCaseId: modCase.id },
        data: {
          reviewStatus: nextStatus,
          ...(input.assigneeEmployeeId ? { assignedReviewerId: input.assigneeEmployeeId } : {}),
          ...(input.actionType === 'ESCALATED' ? { isEscalated: true } : {}),
          ...(['RESOLVED', 'FALSE_POSITIVE', 'CLOSED'].includes(nextStatus)
            ? { resolvedAt: now, resolutionStatus: nextStatus }
            : {}),
        },
      });

      // Side-effects on CommunicationSession / Link / RiskAssessment
      if (input.actionType === 'TEMP_RESTRICTION') {
        const mins = Math.max(5, Math.min(10_080, input.durationMinutes ?? 60));
        await tx.communicationSession.update({
          where: { id: modCase.communicationSessionId },
          data: { status: 'RESTRICTED', restrictedUntil: new Date(now.getTime() + mins * 60_000) },
        });
      } else if (input.actionType === 'SESSION_SUSPENDED') {
        await tx.communicationSession.update({
          where: { id: modCase.communicationSessionId },
          data: { status: 'SUSPENDED', endedAt: now },
        });
        await tx.connectCallSessionReference.updateMany({
          where: { linkId: modCase.session.linkId, status: { in: ['RINGING', 'ACCEPTED'] } },
          data: { status: 'CLOSED' },
        });
      } else if (input.actionType === 'QR_BLOCKED') {
        await tx.communicationSession.update({
          where: { id: modCase.communicationSessionId },
          data: { status: 'BLOCKED', endedAt: now },
        });
        if (modCase.linkId) {
          await tx.customerGarageConnectLink.update({
            where: { id: modCase.linkId },
            data: { status: 'DISABLED' },
          });
          await tx.customerVehicle.update({
            where: { id: modCase.session.vehicleId },
            data: { connectStatus: 'DISABLED' },
          });
        }
      } else if (input.actionType === 'MARKED_FALSE_POSITIVE') {
        await tx.communicationRiskAssessment.updateMany({
          where: { communicationSessionId: modCase.communicationSessionId },
          data: {
            isFalsePositive: true,
            correctedByEmployeeId: actor.userId,
            correctedAt: now,
            correctionReason: reason,
          },
        });
        await tx.communicationSession.update({
          where: { id: modCase.communicationSessionId },
          data: { riskScore: 0, riskLevel: 'LOW', verificationRequired: false, restrictedUntil: null, status: 'ACTIVE' },
        });
        await tx.abuseReport.updateMany({
          where: { moderationCaseId: modCase.id },
          data: { status: 'DISMISSED' },
        });
      }

      if (input.actionType === 'CASE_ASSIGNED' && input.assigneeEmployeeId) {
        await enqueueDomainEvent(tx, {
          eventType: 'CONNECT_SAFETY_CASE_ASSIGNED',
          aggregateId: modCase.id,
          actorId: actor.userId,
          assigneeUserIds: [input.assigneeEmployeeId],
          payload: { referenceCode: modCase.caseNumber },
        });
      } else if (['RESOLVED', 'FALSE_POSITIVE', 'CLOSED'].includes(nextStatus)) {
        await enqueueDomainEvent(tx, {
          eventType: 'CONNECT_SAFETY_CASE_RESOLVED',
          aggregateId: modCase.id,
          actorId: actor.userId,
          payload: { referenceCode: modCase.caseNumber, status: nextStatus },
        });
      }

      return { caseUpdate, actionRecord };
    });

    await this.writeAuditLog({
      actor,
      action: `MODERATION_${input.actionType}`,
      resourceType: 'ModerationCase',
      resourceId: modCase.id,
      reason,
      ipAddress,
      metadata: {
        caseNumber: modCase.caseNumber,
        previousStatus: modCase.status,
        newStatus: nextStatus,
        durationMinutes: input.durationMinutes,
      },
    });

    return { case: updated.caseUpdate, action: updated.actionRecord };
  }

  /** Issues a short-lived signed access token for an explicitly consented call recording. */
  async requestRecordingAccess(actor: AdminActor, recordingId: string, reason: string, ipAddress?: string) {
    requirePermission(actor, 'connect.recording.read');
    if (!reason || reason.trim().length < 8) {
      throw new HttpError(400, 'REASON_REQUIRED', 'Mandatory justification (min 8 chars) is required before accessing call audio.');
    }

    const rec = await this.db.callRecording.findUnique({
      where: { id: recordingId },
      include: { call: true },
    });
    if (!rec || rec.deletedAt) throw new HttpError(404, 'RECORDING_NOT_FOUND');

    // Enforce legal safeguard: never serve a recording unless dual consent was GRANTED
    if (rec.call.recordingConsentStatus !== 'GRANTED') {
      await this.writeAuditLog({
        actor,
        action: 'RECORDING_ACCESS_DENIED_NO_CONSENT',
        resourceType: 'CallRecording',
        resourceId: rec.id,
        reason,
        ipAddress,
      });
      throw new HttpError(403, 'RECORDING_CONSENT_REQUIRED', 'Call recording cannot be accessed without recorded consent.');
    }

    await this.writeAuditLog({
      actor,
      action: 'RECORDING_ACCESSED',
      resourceType: 'CallRecording',
      resourceId: rec.id,
      reason,
      ipAddress,
      metadata: { callSessionId: rec.callSessionId, communicationSessionId: rec.communicationSessionId },
    });

    const accessToken = issueRecordingAccessToken(rec.id, actor.userId, 120);
    return {
      recordingId: rec.id,
      signedToken: accessToken,
      expiresInSeconds: 120,
      accessClassification: rec.accessClassification,
      consentRecordReference: rec.consentRecordReference,
    };
  }

  /** Verifies short-lived signed recording access token and returns decrypted storage reference (never public unauthenticated). */
  async resolveRecordingWithSignedToken(actor: AdminActor, recordingId: string, signedToken: string) {
    requirePermission(actor, 'connect.recording.read');
    const claims = verifyRecordingAccessToken(signedToken);
    if (!claims || claims.recordingId !== recordingId || claims.employeeId !== actor.userId) {
      throw new HttpError(403, 'INVALID_OR_EXPIRED_RECORDING_TOKEN');
    }
    const rec = await this.db.callRecording.findUnique({ where: { id: recordingId } });
    if (!rec || rec.deletedAt) throw new HttpError(404, 'RECORDING_NOT_FOUND');

    return {
      recordingId: rec.id,
      storageReference: decryptAtRest(rec.secureStorageReference),
      storageProvider: rec.storageProvider,
      sha256Checksum: rec.sha256Checksum,
      durationSeconds: rec.durationSeconds,
    };
  }

  /** Section 10E: User Safety Management (Reports, Restrictions, Blocks, Verified Repeat Decisions). */
  async listSafetyManagement(actor: AdminActor, page = 1, limit = 25) {
    requirePermission(actor, 'connect.case.read');
    const skip = Math.max(0, (page - 1) * limit);

    const [reports, blocks, restrictedSessions] = await Promise.all([
      this.db.abuseReport.findMany({
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: { moderationCase: { select: { id: true, caseNumber: true, status: true } } },
      }),
      this.db.communicationBlock.findMany({
        where: { active: true },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.db.communicationSession.findMany({
        where: { status: { in: ['RESTRICTED', 'SUSPENDED', 'BLOCKED'] } },
        orderBy: { updatedAt: 'desc' },
        take: limit,
        select: {
          id: true,
          sessionReference: true,
          status: true,
          riskScore: true,
          riskLevel: true,
          restrictedUntil: true,
          guestSessionReference: true,
          initiatorUserId: true,
          updatedAt: true,
        },
      }),
    ]);

    return { page, limit, reports, blocks, restrictedSessions };
  }

  /** Allows senior safety reviewer / admin to lift an active block after review. */
  async liftCommunicationBlock(actor: AdminActor, blockId: string, reason: string, ipAddress?: string) {
    requirePermission(actor, 'connect.case.escalate');
    if (!reason || reason.trim().length < 5) {
      throw new HttpError(400, 'REASON_REQUIRED', 'A written reason is mandatory to lift a safety block.');
    }

    const block = await this.db.communicationBlock.findUnique({ where: { id: blockId } });
    if (!block) throw new HttpError(404, 'BLOCK_NOT_FOUND');

    const updated = await this.db.communicationBlock.update({
      where: { id: blockId },
      data: {
        active: false,
        liftedByEmployeeId: actor.userId,
        liftReason: reason.trim(),
        liftedAt: new Date(),
      },
    });

    await this.writeAuditLog({
      actor,
      action: 'MODERATION_BLOCK_LIFTED',
      resourceType: 'CommunicationBlock',
      resourceId: blockId,
      reason,
      ipAddress,
    });

    return updated;
  }

  /** Section 10F: Safety Audit Logs. */
  async listAuditLogs(actor: AdminActor, filters: { action?: string; resourceType?: string; page?: number; limit?: number }) {
    requirePermission(actor, 'connect.audit.read');
    const page = Math.max(1, filters.page ?? 1);
    const limit = Math.min(100, Math.max(1, filters.limit ?? 30));

    const where: Prisma.CommunicationAuditLogWhereInput = {
      ...(filters.action ? { action: { contains: filters.action, mode: 'insensitive' } } : {}),
      ...(filters.resourceType ? { resourceType: filters.resourceType } : {}),
    };

    const [total, items] = await Promise.all([
      this.db.communicationAuditLog.count({ where }),
      this.db.communicationAuditLog.findMany({
        where,
        orderBy: { timestamp: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          employee: { select: { employeeCode: true, user: { select: { displayName: true, email: true } } } },
        },
      }),
    ]);

    return {
      page,
      limit,
      total,
      items: items.map(log => ({
        id: log.id,
        actorReference: log.actorReference,
        employeeName: log.employee?.user.displayName || log.employee?.user.email || 'System',
        action: log.action,
        resourceType: log.resourceType,
        resourceId: log.resourceId,
        reason: log.reason,
        integrityHash: log.integrityHash,
        timestamp: log.timestamp,
        metadata: log.metadata,
      })),
    };
  }

  async getPolicy(actor: AdminActor) {
    requirePermission(actor, 'connect.safety.dashboard');
    return loadConnectSafetyPolicy(this.db);
  }

  async updatePolicy(actor: AdminActor, content: Record<string, unknown>, reason: string, ipAddress?: string) {
    requirePermission(actor, 'connect.policy.manage');
    if (!reason || reason.trim().length < 5) {
      throw new HttpError(400, 'REASON_REQUIRED');
    }

    const latest = await this.db.policyVersion.findFirst({
      where: { key: CONNECT_SAFETY_POLICY_KEY },
      orderBy: { version: 'desc' },
    });
    const nextVersion = (latest?.version ?? 0) + 1;

    await this.db.$transaction(async tx => {
      await tx.policyVersion.updateMany({
        where: { key: CONNECT_SAFETY_POLICY_KEY, status: 'ACTIVE' },
        data: { status: 'SUPERSEDED' },
      });
      await tx.policyVersion.create({
        data: {
          key: CONNECT_SAFETY_POLICY_KEY,
          version: nextVersion,
          title: 'V MOTIV Connect Safety, Risk & Retention Policy',
          content: { ...DEFAULT_CONNECT_SAFETY_POLICY, ...content } as Prisma.InputJsonValue,
          status: 'ACTIVE',
          effectiveAt: new Date(),
          createdById: actor.userId,
        },
      });
    });

    await this.writeAuditLog({
      actor,
      action: 'SAFETY_POLICY_UPDATED',
      resourceType: 'PolicyVersion',
      resourceId: `${CONNECT_SAFETY_POLICY_KEY}:v${nextVersion}`,
      reason,
      ipAddress,
    });

    return loadConnectSafetyPolicy(this.db);
  }

  async triggerRetentionSweep(actor: AdminActor, reason: string, ipAddress?: string) {
    requirePermission(actor, 'connect.policy.manage');
    const summary = await runConnectRetentionSweep(this.db, new Date(), this.actorRef(actor));
    await this.writeAuditLog({
      actor,
      action: 'MANUAL_RETENTION_SWEEP',
      resourceType: 'CommunicationRetention',
      resourceId: 'connect-safety-retention',
      reason: reason || 'Manual safety retention sweep triggered by administrator',
      ipAddress,
      metadata: summary as unknown as Record<string, unknown>,
    });
    return summary;
  }
}
