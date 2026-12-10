import { PrismaClient, Prisma } from '@prisma/client';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { HttpError } from './errors.js';
import { generateBrandedConnectQrPng } from './connect-qr.js';
import type { NotificationService } from './notification/notification-service.js';
import { isCloudinaryConfigured, uploadToCloudinary } from './cloudinary.js';
import { issueRealtimeTicket } from './connect-realtime.js';
import { readContactPreferences, withContactPreferences, type ConnectContactPreferences } from './connect-preferences.js';
import { ConnectGatewayService } from './connect-safety/gateway-service.js';
import { analyzeCommunicationContent } from './connect-safety/content-analyzer.js';
import { loadConnectSafetyPolicy } from './connect-safety/policy.js';
import { hmacSignal, sha256Hex } from './connect-safety/crypto.js';
import type { AbuseReportCategory } from '@prisma/client';

export function sha256(text: string): string {
  if (typeof text !== 'string') return '';
  return crypto.createHash('sha256').update(text).digest('hex');
}

/** In-memory fallback for call signals if production database lacks the ConnectCallSignal table */
const memorySignalsByCall = new Map<string, Array<{ id: string; kind: string; senderRole: string; payload: unknown; createdAt: Date }>>();

export function verifyConnectSignature(rawBody: string, signature: string, secret: string): boolean {
  if (!signature || !secret || typeof rawBody !== 'string') return false;
  const hmac = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const sigBuffer = Buffer.from(signature, 'utf8');
  const hmacBuffer = Buffer.from(hmac, 'utf8');
  if (sigBuffer.length !== hmacBuffer.length) return false;
  return crypto.timingSafeEqual(sigBuffer, hmacBuffer);
}

export interface LinkVehicleInput {
  token?: string;
  qrUrl?: string;
  claimCode?: string;
}

export interface RequestStickerInput {
  deliveryAddress?: string;
  city?: string;
  pincode?: string;
  instructions?: string;
}

export type PublicConnectAlertInput = {
  reason: 'BLOCKING_ACCESS' | 'LIGHTS_ON' | 'DAMAGE_OR_ACCIDENT' | 'SAFETY_CONCERN' | 'OTHER';
  message?: string;
  photoUrls?: string[];
  photos?: string[];
  visitorIp?: string;
};

const ACTIVE_CONNECT_STATUSES = ['ACTIVE', 'DISABLED'];

/** "2023 Tata Nexon EV": names the car in every owner notification, so it is clear which vehicle a message is about. */
export function connectVehicleLabel(vehicle: { year?: number | null; make?: string | null; model?: string | null } | null | undefined): string {
  return [vehicle?.year, vehicle?.make, vehicle?.model].filter(Boolean).join(' ') || 'vehicle';
}

/** What each alert reason means to the owner, in plain words. */
const ALERT_REASON_TITLES: Record<string, string> = {
  BLOCKING_ACCESS: 'Your vehicle is blocking access',
  LIGHTS_ON: 'Lights are on',
  DAMAGE_OR_ACCIDENT: 'Damage or an accident was reported',
  SAFETY_CONCERN: 'Safety concern reported',
  OTHER: 'Someone needs your attention',
};

function stickerPublicUrl(token: string) {
  const origin = (process.env.CONNECT_PUBLIC_WEB_URL || 'https://www.vmotiv.in').replace(/\/$/, '');
  return `${origin}/connect/${encodeURIComponent(token)}`;
}

type StickerAsset = {
  /** Printable two-panel card PNG (QR on left + instructions/steps/app details on right) for download/share. */
  secureUrl: string;
  publicId: string;
  /** Square branded QR-only PNG (with V MOTIV App Logo in the middle) for clean in-app preview. */
  qrOnlyUrl?: string;
  qrOnlyPublicId?: string;
};

/** Creates both the printable instruction card PNG and in-app QR-only PNG in memory and persists them in Cloudinary. */
export async function uploadConnectStickerAsset(publicUrl: string): Promise<StickerAsset> {
  if (!isCloudinaryConfigured()) {
    throw new HttpError(503, 'CONNECT_STICKER_STORAGE_UNAVAILABLE');
  }
  try {
    const assetId = crypto.randomUUID();
    const cardPng = generateBrandedConnectQrPng(publicUrl, { layout: 'card' });
    const qrOnlyPng = generateBrandedConnectQrPng(publicUrl, { layout: 'qr-only', size: 1024 });

    const [uploadedCard, uploadedQr] = await Promise.all([
      uploadToCloudinary({
        buffer: cardPng,
        folder: 'vmotiv/connect-stickers',
        filename: `connect-card-${assetId}`,
        mimeType: 'image/png',
        resourceType: 'image',
        tags: ['vmotiv-connect', 'qr-sticker-card'],
      }),
      uploadToCloudinary({
        buffer: qrOnlyPng,
        folder: 'vmotiv/connect-stickers',
        filename: `connect-qr-${assetId}`,
        mimeType: 'image/png',
        resourceType: 'image',
        tags: ['vmotiv-connect', 'qr-sticker'],
      }),
    ]);

    return {
      secureUrl: uploadedCard.secureUrl,
      publicId: uploadedCard.publicId,
      qrOnlyUrl: uploadedQr.secureUrl,
      qrOnlyPublicId: uploadedQr.publicId,
    };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    console.error('[CONNECT_STICKER_CLOUDINARY_UPLOAD_FAILED]', error);
    throw new HttpError(503, 'CONNECT_STICKER_STORAGE_UNAVAILABLE');
  }
}

export class PrismaConnectStore {
  public readonly safety: ConnectGatewayService;

  constructor(
    private readonly db: PrismaClient,
    private readonly notificationService?: NotificationService,
    private readonly uploadStickerAsset: (publicUrl: string) => Promise<StickerAsset> = uploadConnectStickerAsset,
  ) {
    this.safety = new ConnectGatewayService(db, notificationService);
  }

  private async assertVehicleOwnership(userId: string, vehicleId: string) {
    const user = await this.db.user.findFirst({ where: { firebaseUid: userId }, select: { id: true } });
    const internalUserId = user ? user.id : userId;

    const vehicle = await this.db.customerVehicle.findFirst({
      where: {
        id: vehicleId,
        userId: internalUserId,
        isArchived: false,
      },
    });

    if (!vehicle) {
      throw new HttpError(404, 'GARAGE_VEHICLE_NOT_FOUND');
    }
    return { vehicle, internalUserId };
  }

  async getConnectStatus(userId: string, vehicleId: string) {
    const { vehicle, internalUserId } = await this.assertVehicleOwnership(userId, vehicleId);

    const activeLink = await this.db.customerGarageConnectLink.findFirst({
      where: {
        vehicleId,
        userId: internalUserId,
        status: { in: ['ACTIVE', 'DISABLED'] },
      },
      orderBy: { createdAt: 'desc' },
      include: {
        notifications: {
          orderBy: { createdAt: 'desc' },
          take: 5,
        },
        callSessions: {
          orderBy: { createdAt: 'desc' },
          take: 5,
        },
      },
    });

    const alertCount = activeLink
      ? await this.db.connectNotificationReference.count({ where: { linkId: activeLink.id } })
      : 0;
    const unreadAlerts = activeLink
      ? await this.db.connectNotificationReference.count({ where: { linkId: activeLink.id, isRead: false } })
      : 0;
    const callCount = activeLink
      ? await this.db.connectCallSessionReference.count({ where: { linkId: activeLink.id } })
      : 0;

    return {
      vehicleId: vehicle.id,
      make: vehicle.make,
      model: vehicle.model,
      year: vehicle.year,
      registrationNumber: vehicle.registrationNumber,
      connectStatus: vehicle.connectStatus,
      isLinked: Boolean(activeLink && activeLink.status === 'ACTIVE'),
      link: activeLink
        ? {
          id: activeLink.id,
          status: activeLink.status,
          qrTokenPreview: activeLink.qrTokenPreview,
          createdAt: activeLink.createdAt,
          lastSyncedAt: activeLink.lastSyncedAt,
          stickerImageUrl: typeof (activeLink.metadata as Record<string, unknown> | null)?.stickerImageUrl === 'string'
            ? (activeLink.metadata as Record<string, unknown>).stickerImageUrl
            : null,
          qrImageUrl: typeof (activeLink.metadata as Record<string, unknown> | null)?.qrImageUrl === 'string'
            ? (activeLink.metadata as Record<string, unknown>).qrImageUrl
            : typeof (activeLink.metadata as Record<string, unknown> | null)?.stickerImageUrl === 'string'
              ? (activeLink.metadata as Record<string, unknown>).stickerImageUrl
              : null,
          ...readContactPreferences(activeLink.metadata),
        }
        : null,
      stats: {
        totalAlerts: alertCount,
        unreadAlerts,
        totalCalls: callCount,
      },
      recentAlerts: activeLink?.notifications || [],
      recentCalls: activeLink?.callSessions || [],
    };
  }

  async linkVehicle(userId: string, vehicleId: string, input: LinkVehicleInput) {
    const { vehicle, internalUserId } = await this.assertVehicleOwnership(userId, vehicleId);

    // Extract raw token from token or full URL
    let rawToken = input.token?.trim() || '';
    if (!rawToken && input.qrUrl) {
      const match = input.qrUrl.match(/\/v\/([a-zA-Z0-9_-]{16,128})/);
      const urlToken = match?.[1];
      if (urlToken) {
        rawToken = urlToken;
      }
    }

    if (!rawToken && input.claimCode) {
      // Standardize claim code as a verified challenge token
      rawToken = input.claimCode.trim().toUpperCase();
    }

    if (!rawToken || rawToken.length < 8) {
      throw new HttpError(400, 'INVALID_CONNECT_QR_TOKEN');
    }

    const qrTokenHash = sha256(rawToken);

    // Verify token is not currently claimed by another vehicle
    const existingActive = await this.db.customerGarageConnectLink.findFirst({
      where: {
        qrTokenHash,
        status: { in: ['ACTIVE', 'DISABLED'] },
        vehicleId: { not: vehicleId },
      },
    });

    if (existingActive) {
      throw new HttpError(409, 'CONNECT_QR_ALREADY_LINKED_TO_ANOTHER_VEHICLE');
    }

    const qrTokenPreview = rawToken.length > 12
      ? `vm_${rawToken.slice(0, 4)}...${rawToken.slice(-4)}`
      : `vm_${rawToken}`;

    return this.db.$transaction(async (tx) => {
      // Revoke any previous links for this vehicle
      await tx.customerGarageConnectLink.updateMany({
        where: {
          vehicleId,
          status: { in: ['ACTIVE', 'DISABLED'] },
        },
        data: {
          status: 'REVOKED',
        },
      });

      const newLink = await tx.customerGarageConnectLink.create({
        data: {
          userId: internalUserId,
          vehicleId,
          qrTokenHash,
          qrTokenPreview,
          status: 'ACTIVE',
          lastSyncedAt: new Date(),
        },
      });

      await tx.customerVehicle.update({
        where: { id: vehicleId },
        data: {
          connectStatus: 'CONNECTED',
          connectDeviceId: newLink.id,
        },
      });

      await tx.connectIntegrationAuditEvent.create({
        data: {
          userId: internalUserId,
          action: 'CONNECT_QR_LINKED',
          entityType: 'CustomerGarageConnectLink',
          entityId: newLink.id,
          details: {
            vehicleId,
            make: vehicle.make,
            model: vehicle.model,
            registrationNumber: vehicle.registrationNumber,
            qrTokenPreview,
          },
        },
      });

      return {
        success: true,
        link: newLink,
        message: 'V MOTIV Connect™ QR Sticker successfully linked to your vehicle.',
      };
    });
  }

  /**
   * Issues a V2-owned QR sticker. The raw token is deliberately returned only
   * once, to its authenticated owner; the database retains only its SHA-256
   * hash. Reissuing invalidates the previous public sticker immediately.
   */
  async issueSticker(userId: string, vehicleId: string) {
    const { vehicle, internalUserId } = await this.assertVehicleOwnership(userId, vehicleId);
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const qrTokenHash = sha256(rawToken);
    const qrTokenPreview = `vm_${rawToken.slice(0, 5)}...${rawToken.slice(-5)}`;
    const publicUrl = stickerPublicUrl(rawToken);
    const stickerAsset = await this.uploadStickerAsset(publicUrl);

    const link = await this.db.$transaction(async (tx) => {
      // A new sticker keeps what the owner chose for calls and chat on this vehicle.
      const previous = await tx.customerGarageConnectLink.findFirst({
        where: { vehicleId, status: { in: ACTIVE_CONNECT_STATUSES } },
        orderBy: { createdAt: 'desc' },
      });
      const contactPreferences = readContactPreferences(previous?.metadata);
      await tx.customerGarageConnectLink.updateMany({
        where: { vehicleId, status: { in: ACTIVE_CONNECT_STATUSES } },
        data: { status: 'REVOKED' },
      });

      const created = await tx.customerGarageConnectLink.create({
        data: {
          userId: internalUserId,
          vehicleId,
          qrTokenHash,
          qrTokenPreview,
          status: 'ACTIVE',
          lastSyncedAt: new Date(),
          metadata: {
            issuer: 'VMOTIV_V2',
            issuedAt: new Date().toISOString(),
            storage: 'CLOUDINARY',
            stickerImageUrl: stickerAsset.secureUrl,
            stickerImagePublicId: stickerAsset.publicId,
            qrImageUrl: stickerAsset.qrOnlyUrl ?? stickerAsset.secureUrl,
            qrImagePublicId: stickerAsset.qrOnlyPublicId ?? stickerAsset.publicId,
            contactPreferences,
          },
        },
      });

      await tx.customerVehicle.update({
        where: { id: vehicleId },
        data: { connectStatus: 'CONNECTED', connectDeviceId: created.id },
      });

      await tx.connectIntegrationAuditEvent.create({
        data: {
          userId: internalUserId,
          action: 'CONNECT_QR_ISSUED',
          entityType: 'CustomerGarageConnectLink',
          entityId: created.id,
          details: { vehicleId, vehicle: `${vehicle.year} ${vehicle.make} ${vehicle.model}`, qrTokenPreview },
        },
      });
      return created;
    });

    return {
      success: true,
      link: {
        id: link.id,
        status: link.status,
        qrTokenPreview: link.qrTokenPreview,
        createdAt: link.createdAt,
      },
      // Never persist this URL or expose it from status/list APIs.
      stickerUrl: publicUrl,
      stickerImageUrl: stickerAsset.secureUrl,
      qrImageUrl: stickerAsset.qrOnlyUrl ?? stickerAsset.secureUrl,
      message: 'Your V MOTIV Connect QR sticker is ready. Save or print it now; reissuing will invalidate this sticker.',
    };
  }

  /** True when the signed-in person scanning is this vehicle's owner. An anonymous scan, or one whose sign-in cannot be read, is never "own". */
  private async isOwnerScan(viewerUid: string | undefined, ownerUserId: string): Promise<boolean> {
    if (!viewerUid) return false;
    const viewer = await this.db.user.findFirst({ where: { firebaseUid: viewerUid }, select: { id: true } });
    return Boolean(viewer && viewer.id === ownerUserId);
  }

  async lookupPublicSticker(rawToken: string, viewerUid?: string) {
    const link = await this.db.customerGarageConnectLink.findFirst({
      where: { qrTokenHash: sha256(rawToken), status: { in: ACTIVE_CONNECT_STATUSES } },
      include: { vehicle: { select: { make: true, model: true, year: true } } },
    });

    if (!link) throw new HttpError(404, 'CONNECT_STICKER_NOT_FOUND');
    if (link.status !== 'ACTIVE') {
      return {
        active: false,
        vehicle: { nickname: 'V MOTIV protected vehicle', messagingEnabled: false, callingEnabled: false },
      };
    }

    const preferences = readContactPreferences(link.metadata);
    const policy = await loadConnectSafetyPolicy(this.db);
    return {
      active: true,
      // Lets the app tell an owner scanning their own car that they cannot call or message themselves.
      isOwnVehicle: await this.isOwnerScan(viewerUid, link.userId),
      vehicle: {
        nickname: `${link.vehicle.year} ${link.vehicle.make} ${link.vehicle.model}`,
        make: link.vehicle.make,
        model: link.vehicle.model,
        year: link.vehicle.year,
        messagingEnabled: preferences.messagingEnabled,
        callingEnabled: preferences.callingEnabled,
      },
      safetyNotice: policy.recording.noticeText,
      recordingPolicy: {
        recordingEnabled: policy.recording.enabled,
        requireDualConsent: policy.recording.requireDualConsent,
        consentVersion: policy.recording.consentVersion,
      },
    };
  }

  /** Creates or resumes an accountable public CommunicationSession with guest token & monitoring disclosure. */
  async openPublicSession(
    rawToken: string,
    input: {
      channel?: 'CHAT' | 'VOICE_CALL' | 'ALERT';
      visitorIp?: string;
      deviceId?: string;
      userAgent?: string;
      guestSessionToken?: string;
      viewerUid?: string;
    },
  ) {
    const link = await this.db.customerGarageConnectLink.findFirst({
      where: { qrTokenHash: sha256(rawToken), status: 'ACTIVE' },
    });
    if (!link) throw new HttpError(404, 'CONNECT_STICKER_NOT_FOUND');
    return this.safety.openOrResumeSession({
      link,
      channel: input.channel || 'CHAT',
      actor: {
        viewerUid: input.viewerUid,
        visitorIp: input.visitorIp,
        deviceId: input.deviceId,
        userAgent: input.userAgent,
        guestSessionToken: input.guestSessionToken,
      },
      consentAccepted: true,
    });
  }

  async uploadPublicAlertPhoto(rawToken: string, base64Data: string, mimeType = 'image/jpeg') {
    const link = await this.db.customerGarageConnectLink.findFirst({
      where: { qrTokenHash: sha256(rawToken), status: 'ACTIVE' },
    });
    if (!link) throw new HttpError(404, 'CONNECT_STICKER_NOT_FOUND');

    const cleanBase64 = base64Data.replace(/^data:image\/[a-z]+;base64,/, '');
    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.length > 8 * 1024 * 1024) {
      throw new HttpError(400, 'FILE_TOO_LARGE');
    }

    if (isCloudinaryConfigured()) {
      try {
        const uploaded = await uploadToCloudinary({
          buffer,
          folder: 'vmotiv/connect-alerts',
          mimeType,
        });
        return { url: uploaded.url, secureUrl: uploaded.secureUrl };
      } catch (e) {
        console.warn('[CONNECT_CLOUDINARY_UPLOAD_FALLBACK]', e);
      }
    }

    const storageBase = process.env.STORAGE_LOCAL_DIR || process.cwd();
    const filename = `connect-alert-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    const uploadDir = path.resolve(storageBase, 'storage/uploads/connect');
    await fs.promises.mkdir(uploadDir, { recursive: true });
    await fs.promises.writeFile(path.join(uploadDir, filename), buffer);
    return {
      url: `/storage/uploads/connect/${filename}`,
      secureUrl: `/storage/uploads/connect/${filename}`,
    };
  }

  async createPublicAlert(rawToken: string, input: PublicConnectAlertInput) {
    const link = await this.db.customerGarageConnectLink.findFirst({
      where: { qrTokenHash: sha256(rawToken), status: 'ACTIVE' },
      include: { vehicle: { select: { year: true, make: true, model: true } } },
    });
    if (!link) throw new HttpError(404, 'CONNECT_STICKER_NOT_FOUND');

    const recent = await this.db.connectNotificationReference.findFirst({
      where: {
        linkId: link.id,
        eventType: 'CONNECT_OWNER_ALERT_CREATED',
        reason: input.reason,
        createdAt: { gte: new Date(Date.now() - 2 * 60 * 1000) },
      },
    });
    if (recent) return { success: true, alertId: recent.id, deduplicated: true };

    const rawPhotos = input.photoUrls || input.photos || [];
    const resolvedPhotoUrls: string[] = [];
    for (const item of rawPhotos) {
      if (typeof item !== 'string' || !item.trim()) continue;
      const trimmed = item.trim();
      if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('/storage/')) {
        resolvedPhotoUrls.push(trimmed);
      } else if (trimmed.startsWith('data:image/') || trimmed.length > 100) {
        try {
          const uploaded = await this.uploadPublicAlertPhoto(rawToken, trimmed);
          resolvedPhotoUrls.push(uploaded.secureUrl || uploaded.url);
        } catch (e) {
          console.warn('[CONNECT_ALERT_PHOTO_UPLOAD_ERROR]', e);
        }
      }
    }

    const alertText = input.message?.trim() || '';
    if (alertText) {
      const scan = analyzeCommunicationContent(alertText);
      if (scan.recommendedDecision === 'BLOCK') {
        const session = await this.safety.openOrResumeSession({
          link,
          channel: 'ALERT',
          actor: { visitorIp: input.visitorIp },
        }).catch(() => null);
        if (session) {
          await this.safety.processChatMessage({
            sessionId: session.sessionId,
            senderRole: 'VISITOR',
            guestSessionToken: session.guestSessionToken ?? undefined,
            text: alertText,
            visitorIp: input.visitorIp,
          }).catch(() => undefined);
        }
        throw new HttpError(403, 'ALERT_BLOCKED_SAFETY_POLICY', scan.warningBanner || 'This alert was blocked by V MOTIV safety controls.');
      }
    }

    const record = await this.db.connectNotificationReference.create({
      data: {
        linkId: link.id,
        userId: link.userId,
        vehicleId: link.vehicleId,
        eventType: 'CONNECT_OWNER_ALERT_CREATED',
        reason: input.reason,
        messagePreview: alertText.slice(0, 300) || null,
        photoUrls: resolvedPhotoUrls.length ? resolvedPhotoUrls : undefined,
        visitorIpHash: hmacSignal(input.visitorIp) || (input.visitorIp ? sha256(input.visitorIp).slice(0, 16) : null),
      },
    });

    const photoBadge = resolvedPhotoUrls.length > 0
      ? ` (📷 ${resolvedPhotoUrls.length} photo${resolvedPhotoUrls.length > 1 ? 's' : ''} attached)`
      : '';

    await this.dispatchOwnerNotification({
      type: 'CONNECT_OWNER_ALERT_CREATED',
      userId: link.userId,
      vehicleId: link.vehicleId,
      referenceId: record.id,
      title: `${ALERT_REASON_TITLES[input.reason] ?? 'Someone needs your attention'}: ${connectVehicleLabel(link.vehicle)}`,
      body: input.message?.trim()
        ? `A passer-by who scanned your V MOTIV Connect sticker says: "${input.message.trim()}"${photoBadge}`
        : `A passer-by who scanned the V MOTIV Connect sticker on your ${connectVehicleLabel(link.vehicle)} reported: ${(ALERT_REASON_TITLES[input.reason] ?? 'they need your attention').toLowerCase()}.${photoBadge}`,
      priority: input.reason === 'SAFETY_CONCERN' ? 'URGENT' : 'HIGH',
    });

    return { success: true, alertId: record.id, deduplicated: false };
  }

  async requestPublicCall(
    rawToken: string,
    visitorIp?: string,
    options?: {
      mode?: 'VOICE' | 'CHAT';
      initialMessage?: string;
      guestSessionToken?: string;
      deviceId?: string;
      userAgent?: string;
      recordingRequested?: boolean;
      visitorRecordingConsent?: 'GRANTED' | 'DENIED' | 'NOT_REQUESTED';
    },
    viewerUid?: string,
  ) {
    const link = await this.db.customerGarageConnectLink.findFirst({
      where: { qrTokenHash: sha256(rawToken), status: 'ACTIVE' },
      include: { vehicle: { select: { year: true, make: true, model: true } } },
    });
    if (!link) throw new HttpError(404, 'CONNECT_STICKER_NOT_FOUND');
    // An owner cannot ring or message their own car: the call would only ever ring their own phone.
    if (await this.isOwnerScan(viewerUid, link.userId)) throw new HttpError(409, 'CONNECT_SELF_CONTACT');

    const mode = options?.mode || 'VOICE';
    const isChat = mode === 'CHAT';
    const initialText = options?.initialMessage?.trim();

    // Enforced here, not just by hiding the buttons: anyone can call this API directly.
    const preferences = readContactPreferences(link.metadata);
    if (isChat && !preferences.messagingEnabled) throw new HttpError(403, 'CONNECT_MESSAGING_DISABLED');
    if (!isChat && !preferences.callingEnabled) throw new HttpError(403, 'CONNECT_CALLING_DISABLED');

    // Open or resume an accountable CommunicationSession (checks relationship blocks & guest limits)
    const commSession = await this.safety.openOrResumeSession({
      link,
      channel: isChat ? 'CHAT' : 'VOICE_CALL',
      actor: {
        viewerUid,
        visitorIp,
        deviceId: options?.deviceId,
        userAgent: options?.userAgent,
        guestSessionToken: options?.guestSessionToken,
      },
      consentAccepted: true,
    });

    // Auto-expire stale RINGING/ACCEPTED calls so a stuck previous session
    // never blocks new requests forever. Calls older than the TTL are
    // closed before the deduplication check runs.
    const ACTIVE_CALL_TTL_MS = 5 * 60_000;
    const staleBefore = new Date(Date.now() - ACTIVE_CALL_TTL_MS);
    await this.db.connectCallSessionReference.updateMany({
      where: { linkId: link.id, status: { in: ['RINGING', 'ACCEPTED'] }, createdAt: { lt: staleBefore } },
      data: { status: 'CLOSED' },
    });

    // Chat and voice are separate customer journeys.  A live passerby chat
    // must never swallow a subsequent voice-call request (or vice versa),
    // otherwise the owner receives no incoming-call prompt.
    const callerType = isChat ? 'visitor_chat' : 'visitor';
    const existing = await this.db.connectCallSessionReference.findFirst({
      where: { linkId: link.id, callerType, status: { in: ['RINGING', 'ACCEPTED'] } },
      orderBy: { createdAt: 'desc' },
    });
    if (existing) {
      if (isChat && initialText) {
        await this.safety.processChatMessage({
          sessionId: commSession.sessionId,
          senderRole: 'VISITOR',
          senderUserId: viewerUid,
          guestSessionToken: commSession.guestSessionToken ?? options?.guestSessionToken,
          text: initialText,
          visitorIp,
        });
        try {
          await this.db.connectCallSignal.create({
            data: {
              callId: existing.id,
              senderRole: 'VISITOR',
              kind: 'CHAT',
              payload: { text: initialText },
            },
          });
        } catch (e: any) {
          if (e?.code !== 'P2021') throw e;
        }
      }
      return {
        callSessionId: existing.callSessionId,
        status: existing.status,
        alreadyPending: true,
        sessionId: commSession.sessionId,
        sessionReference: commSession.sessionReference,
        guestSessionToken: commSession.guestSessionToken,
        verificationRequired: commSession.verificationRequired,
        monitoringNotice: commSession.monitoringNotice,
        recordingPolicy: commSession.recordingPolicy,
      };
    }

    // Ringing or messaging an owner is rationed per vehicle and per kind (call or chat): by default 3 per hour. Re-opening a request
    // that is still pending (above) is free, and so is every message inside a conversation. Checked here, in the database, so it holds
    // on every server instance and cannot be dodged by changing network or by calling the API directly.
    const limit = Math.max(1, Number(process.env.CONNECT_CALL_LIMIT) || 3);
    const windowMinutes = Math.max(1, Number(process.env.CONNECT_CALL_WINDOW_MINUTES) || 60);
    const windowStart = new Date(Date.now() - windowMinutes * 60_000);
    const recent = await this.db.connectCallSessionReference.findMany({ where: { linkId: link.id, callerType, createdAt: { gte: windowStart } }, orderBy: { createdAt: 'asc' }, select: { createdAt: true }, take: limit });
    if (recent.length >= limit) {
      const waitMinutes = Math.max(1, Math.ceil((recent[0]!.createdAt.getTime() + windowMinutes * 60_000 - Date.now()) / 60_000));
      const what = isChat ? 'chats' : 'calls';
      throw new HttpError(429, 'CONNECT_CALL_LIMIT_REACHED', `This owner has already been ${isChat ? 'messaged' : 'called'} ${limit} times in the last ${windowMinutes === 60 ? 'hour' : `${windowMinutes} minutes`}. To avoid disturbing them, please try again in about ${waitMinutes} minute${waitMinutes === 1 ? '' : 's'}, or send a quick alert instead of more ${what}.`);
    }

    if (isChat && initialText) {
      await this.safety.processChatMessage({
        sessionId: commSession.sessionId,
        senderRole: 'VISITOR',
        senderUserId: viewerUid,
        guestSessionToken: commSession.guestSessionToken ?? options?.guestSessionToken,
        text: initialText,
        visitorIp,
      });
    }

    const callSessionId = crypto.randomUUID();
    const [call] = await this.db.$transaction(async (tx) => {
      const createdCall = await tx.connectCallSessionReference.create({
        data: {
          linkId: link.id,
          callSessionId,
          provider: 'V_MOTIV_CONNECT',
          status: 'RINGING',
          callerType,
        },
      });
      await tx.connectNotificationReference.create({
        data: {
          linkId: link.id,
          userId: link.userId,
          vehicleId: link.vehicleId,
          eventType: isChat ? 'CONNECT_CHAT_REQUESTED' : 'CONNECT_CALL_REQUESTED',
          reason: isChat ? 'CHAT_REQUEST' : 'CALL_REQUEST',
          messagePreview: initialText || (isChat ? 'A passerby started a private chat.' : 'A passerby is requesting a privacy-protected call.'),
          callSessionId,
          visitorIpHash: hmacSignal(visitorIp) || (visitorIp ? sha256(visitorIp).slice(0, 16) : null),
        },
      });
      if (isChat && initialText) {
        try {
          await tx.connectCallSignal.create({
            data: {
              callId: createdCall.id,
              senderRole: 'VISITOR',
              kind: 'CHAT',
              payload: { text: initialText },
            },
          });
        } catch (e: any) {
          if (e?.code !== 'P2021') throw e;
        }
      }
      return [createdCall];
    });

    // Capture full call lifecycle & run call-frequency risk engine
    await this.safety.initiateCallWithSafety({
      sessionId: commSession.sessionId,
      legacyCallRefId: call.id,
      callSessionId,
      callerReference: commSession.participantReference,
      receiverReference: commSession.recipientReference,
      recordingRequested: options?.recordingRequested,
      visitorRecordingConsent: options?.visitorRecordingConsent,
      actorIp: visitorIp,
    });

    await this.dispatchOwnerNotification({
      type: 'CONNECT_CALL_REQUESTED',
      userId: link.userId,
      vehicleId: link.vehicleId,
      referenceId: call.id,
      title: isChat ? `New chat about your ${connectVehicleLabel(link.vehicle)}` : `Incoming call about your ${connectVehicleLabel(link.vehicle)}`,
      body: initialText
        ? `A passer-by who scanned your V MOTIV Connect sticker says: "${initialText}"`
        : isChat
          ? `A passer-by who scanned your V MOTIV Connect sticker wants to chat privately. Open the app to reply.`
          : `A passer-by is calling you through V MOTIV Connect. Your phone number stays hidden. Open the app to answer.`,
      priority: 'URGENT',
      callSessionId,
    });

    return {
      callSessionId,
      status: 'RINGING',
      alreadyPending: false,
      sessionId: commSession.sessionId,
      sessionReference: commSession.sessionReference,
      guestSessionToken: commSession.guestSessionToken,
      verificationRequired: commSession.verificationRequired,
      monitoringNotice: commSession.monitoringNotice,
      recordingPolicy: commSession.recordingPolicy,
    };
  }

  async listIncomingCalls(userId: string) {
    const user = await this.db.user.findFirst({ where: { firebaseUid: userId }, select: { id: true } });
    const internalUserId = user ? user.id : userId;

    // Auto-close stale RINGING calls (owner didn't answer within 90s,
    // visitor has likely left). Keeps the incoming list clean so the
    // owner doesn't see phantom ringing calls from long ago.
    const RINGING_TIMEOUT_MS = 90_000;
    const staleRingingBefore = new Date(Date.now() - RINGING_TIMEOUT_MS);
    await this.db.connectCallSessionReference.updateMany({
      where: { link: { userId: internalUserId }, status: 'RINGING', createdAt: { lt: staleRingingBefore } },
      data: { status: 'CLOSED' },
    });

    try {
      return await this.db.connectCallSessionReference.findMany({
        where: { link: { userId: internalUserId }, status: { in: ['RINGING', 'ACCEPTED'] } },
        include: {
          link: { select: { vehicleId: true, vehicle: { select: { make: true, model: true, year: true } } } },
          signals: {
            where: { kind: 'CHAT' },
            orderBy: { createdAt: 'desc' },
            take: 5,
          },
        },
        orderBy: { createdAt: 'asc' },
        take: 10,
      });
    } catch (e: any) {
      if (e?.code === 'P2021') {
        return await this.db.connectCallSessionReference.findMany({
          where: { link: { userId: internalUserId }, status: { in: ['RINGING', 'ACCEPTED'] } },
          include: {
            link: { select: { vehicleId: true, vehicle: { select: { make: true, model: true, year: true } } } },
          },
          orderBy: { createdAt: 'asc' },
          take: 10,
        });
      }
      throw e;
    }
  }

  async respondToIncomingCall(userId: string, callSessionId: string, decision: 'ACCEPT' | 'DECLINE') {
    const user = await this.db.user.findFirst({ where: { firebaseUid: userId }, select: { id: true } });
    const internalUserId = user ? user.id : userId;
    const call = await this.db.connectCallSessionReference.findFirst({
      where: { callSessionId, link: { userId: internalUserId } },
      include: { link: { select: { userId: true, vehicleId: true } } },
    });
    if (!call) throw new HttpError(404, 'CONNECT_CALL_NOT_FOUND');
    if (call.status !== 'RINGING') throw new HttpError(409, 'CONNECT_CALL_NOT_RINGING');

    const status = decision === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED';
    const updated = await this.db.connectCallSessionReference.update({ where: { id: call.id }, data: { status } });
    await this.safety.recordCallTransition({
      legacyCallSessionId: callSessionId,
      eventType: decision === 'ACCEPT' ? 'CALL_ANSWERED' : 'CALL_REJECTED',
      actorReference: `OWN-${internalUserId.slice(0, 12)}`,
      endedByRole: decision === 'DECLINE' ? 'OWNER' : undefined,
      endReason: decision === 'DECLINE' ? 'Declined by vehicle owner' : undefined,
    });
    await this.db.connectIntegrationAuditEvent.create({
      data: {
        userId: internalUserId,
        action: decision === 'ACCEPT' ? 'CONNECT_CALL_ACCEPTED' : 'CONNECT_CALL_DECLINED',
        entityType: 'ConnectCallSessionReference',
        entityId: call.id,
        details: { callSessionId, vehicleId: call.link.vehicleId },
      },
    });
    return { callSessionId: updated.callSessionId, status: updated.status };
  }

  async closeCallSession(firebaseUid: string, callSessionId: string, reason?: string) {
    const user = await this.db.user.findFirst({ where: { firebaseUid }, select: { id: true } });
    const internalUserId = user ? user.id : firebaseUid;
    const call = await this.db.connectCallSessionReference.findFirst({
      where: { callSessionId, link: { userId: internalUserId } },
    });
    if (!call) throw new HttpError(404, 'CONNECT_CALL_NOT_FOUND');
    await this.db.connectCallSessionReference.update({ where: { id: call.id }, data: { status: 'CLOSED' } });
    await this.safety.recordCallTransition({
      legacyCallSessionId: callSessionId,
      eventType: 'CALL_ENDED',
      actorReference: `OWN-${internalUserId.slice(0, 12)}`,
      endedByRole: 'OWNER',
      endReason: reason || 'Closed by owner',
    });
    try {
      await this.db.connectCallSignal.create({
        data: {
          callId: call.id,
          senderRole: 'OWNER',
          kind: 'CLOSE',
          payload: { reason: reason || 'Chat closed by owner' },
        },
      });
    } catch (e: any) {
      if (e?.code !== 'P2021') throw e;
    }
    return { callSessionId, status: 'CLOSED' };
  }

  async addPublicCallSignal(
    rawToken: string,
    callSessionId: string,
    kind: string,
    payload: Record<string, unknown>,
    options?: { guestSessionToken?: string; visitorIp?: string; viewerUid?: string },
  ) {
    const link = await this.db.customerGarageConnectLink.findFirst({
      where: { qrTokenHash: sha256(rawToken), status: 'ACTIVE' },
      include: { vehicle: { select: { year: true, make: true, model: true } } },
    });
    const call = await this.db.connectCallSessionReference.findFirst({ where: { callSessionId, linkId: link?.id } });
    if (!call) throw new HttpError(404, 'CONNECT_CALL_NOT_FOUND');
    if (!['RINGING', 'ACCEPTED'].includes(call.status)) throw new HttpError(409, 'CONNECT_CALL_CLOSED');
    if (kind === 'CHAT' && link && !readContactPreferences(link.metadata).messagingEnabled) throw new HttpError(403, 'CONNECT_MESSAGING_DISABLED');

    // Look up associated CommunicationSession when safety tables are live
    let safetySession: { id: string; sessionTokenHash: string } | null = null;
    if (this.safety.isSafetySchemaAvailable()) {
      const commCall = await this.db.communicationCallRecord.findFirst({
        where: { legacyCallRefId: call.id },
        include: { session: { select: { id: true, sessionTokenHash: true } } },
      });
      if (commCall?.session) {
        safetySession = commCall.session;
        if (options?.guestSessionToken && sha256Hex(options.guestSessionToken) !== safetySession.sessionTokenHash) {
          throw new HttpError(403, 'SESSION_TOKEN_MISMATCH', 'Session credential does not match this call.');
        }
      }
    }

    let chatSafetyResult: { warningBanner: string | null; riskScore: number; deliveryStatus: string } | null = null;
    if (kind === 'CHAT' && typeof payload.text === 'string' && safetySession) {
      const processed = await this.safety.processChatMessage({
        sessionId: safetySession.id,
        senderRole: 'VISITOR',
        senderUserId: options?.viewerUid,
        guestSessionToken: options?.guestSessionToken,
        text: String(payload.text),
        visitorIp: options?.visitorIp,
      });
      chatSafetyResult = {
        warningBanner: processed.warningBanner,
        riskScore: processed.riskScore,
        deliveryStatus: processed.deliveryStatus,
      };
    }

    if (kind === 'HANGUP' || kind === 'CLOSE') {
      await this.db.connectCallSessionReference.update({ where: { id: call.id }, data: { status: 'CLOSED' } });
      await this.safety.recordCallTransition({
        legacyCallSessionId: callSessionId,
        eventType: call.status === 'RINGING' && call.callerType === 'visitor' ? 'CALL_MISSED' : 'CALL_ENDED',
        actorReference: 'VISITOR',
        endedByRole: 'VISITOR',
        endReason: kind === 'HANGUP' ? 'Caller hung up' : 'Session closed by visitor',
      });
      // The caller gave up while it was still ringing: leave a clear "missed call" in the owner's notifications. No call session id is
      // attached, so this is a quiet record and never rings the owner's phone or opens the incoming-call screen.
      if (call.status === 'RINGING' && call.callerType === 'visitor' && link) {
        await this.dispatchOwnerNotification({
          type: 'CONNECT_CALL_MISSED',
          userId: link.userId,
          vehicleId: link.vehicleId,
          referenceId: call.id,
          title: `Missed call about your ${connectVehicleLabel(link.vehicle)}`,
          body: 'A passer-by called you through V MOTIV Connect but hung up before you answered. You can still check the vehicle alerts in My Garage.',
          priority: 'HIGH',
        });
      }
    } else if (kind === 'ANSWER' || kind === 'CONNECTED') {
      await this.safety.recordCallTransition({
        legacyCallSessionId: callSessionId,
        eventType: 'CALL_CONNECTED',
        actorReference: 'VISITOR',
      });
    }

    try {
      await this.db.connectCallSignal.create({ data: { callId: call.id, senderRole: 'VISITOR', kind, payload: payload as Prisma.InputJsonValue } });
    } catch (e: any) {
      if (e?.code !== 'P2021') throw e;
      const list = memorySignalsByCall.get(call.id) || [];
      list.push({ id: crypto.randomUUID(), kind, senderRole: 'VISITOR', payload, createdAt: new Date() });
      if (list.length > 100) list.shift();
      memorySignalsByCall.set(call.id, list);
    }

    // When visitor sends a chat message, notify owner immediately with sound (prepend safety warning if triggered)
    if (kind === 'CHAT' && payload.text && link) {
      const safeBodyText = chatSafetyResult?.warningBanner
        ? `${chatSafetyResult.warningBanner} Message: "${String(payload.text).slice(0, 200)}"`
        : `A passer-by says: "${String(payload.text).slice(0, 300)}"`;
      void this.dispatchOwnerNotification({
        type: 'CONNECT_CALL_REQUESTED',
        userId: link.userId,
        vehicleId: link.vehicleId,
        referenceId: call.id,
        title: `New message about your ${connectVehicleLabel(link.vehicle)}`,
        body: safeBodyText,
        priority: 'URGENT',
        callSessionId,
      }).catch(() => undefined);
    }

    return {
      success: true,
      ...(chatSafetyResult ? { safety: chatSafetyResult } : {}),
    };
  }

  async listPublicCallSignals(rawToken: string, callSessionId: string, after?: Date) {
    const link = await this.db.customerGarageConnectLink.findFirst({ where: { qrTokenHash: sha256(rawToken), status: 'ACTIVE' } });
    const call = await this.db.connectCallSessionReference.findFirst({ where: { callSessionId, linkId: link?.id } });
    if (!call) throw new HttpError(404, 'CONNECT_CALL_NOT_FOUND');
    let signals: Array<{ id: string; kind: string; senderRole: string; payload: unknown; createdAt: Date }> = [];
    try {
      signals = await this.db.connectCallSignal.findMany({
        where: { callId: call.id, ...(after ? { createdAt: { gt: after } } : {}) },
        orderBy: { createdAt: 'asc' },
        take: 100,
      });
    } catch (e: any) {
      if (e?.code !== 'P2021') throw e;
      const memList = memorySignalsByCall.get(call.id) || [];
      signals = after ? memList.filter(s => s.createdAt > after) : memList;
    }
    return {
      status: call.status,
      callerType: call.callerType,
      items: signals.map(s => ({
        id: s.id,
        kind: s.kind,
        senderRole: s.senderRole,
        payload: s.payload,
        createdAt: s.createdAt.toISOString(),
      })),
    };
  }

  async addOwnerCallSignal(firebaseUid: string, callSessionId: string, kind: string, payload: Record<string, unknown>) {
    const user = await this.db.user.findFirst({ where: { firebaseUid }, select: { id: true } });
    const internalUserId = user ? user.id : firebaseUid;
    const call = await this.db.connectCallSessionReference.findFirst({ where: { callSessionId, link: { userId: internalUserId } } });
    if (!call) throw new HttpError(404, 'CONNECT_CALL_NOT_FOUND');
    if (call.status === 'CLOSED' || call.status === 'DECLINED') throw new HttpError(409, 'CONNECT_CALL_CLOSED');

    if (kind === 'HANGUP' || kind === 'CLOSE') {
      await this.db.connectCallSessionReference.update({ where: { id: call.id }, data: { status: 'CLOSED' } });
      await this.safety.recordCallTransition({
        legacyCallSessionId: callSessionId,
        eventType: 'CALL_ENDED',
        actorReference: `OWN-${internalUserId.slice(0, 12)}`,
        endedByRole: 'OWNER',
        endReason: kind === 'HANGUP' ? 'Owner hung up' : 'Session closed by owner',
      });
    } else if (call.status === 'RINGING') {
      await this.db.connectCallSessionReference.update({ where: { id: call.id }, data: { status: 'ACCEPTED' } });
      await this.safety.recordCallTransition({
        legacyCallSessionId: callSessionId,
        eventType: 'CALL_ANSWERED',
        actorReference: `OWN-${internalUserId.slice(0, 12)}`,
      });
    }

    let chatSafetyResult: { warningBanner: string | null; riskScore: number; deliveryStatus: string } | null = null;
    if (kind === 'CHAT' && typeof payload.text === 'string' && this.safety.isSafetySchemaAvailable()) {
      const commCall = await this.db.communicationCallRecord.findFirst({
        where: { legacyCallRefId: call.id },
        select: { communicationSessionId: true },
      });
      if (commCall) {
        const processed = await this.safety.processChatMessage({
          sessionId: commCall.communicationSessionId,
          senderRole: 'OWNER',
          senderUserId: firebaseUid,
          text: String(payload.text),
        });
        chatSafetyResult = {
          warningBanner: processed.warningBanner,
          riskScore: processed.riskScore,
          deliveryStatus: processed.deliveryStatus,
        };
      }
    }

    try {
      await this.db.connectCallSignal.create({ data: { callId: call.id, senderRole: 'OWNER', kind, payload: payload as Prisma.InputJsonValue } });
    } catch (e: any) {
      if (e?.code !== 'P2021') throw e;
      const list = memorySignalsByCall.get(call.id) || [];
      list.push({ id: crypto.randomUUID(), kind, senderRole: 'OWNER', payload, createdAt: new Date() });
      if (list.length > 100) list.shift();
      memorySignalsByCall.set(call.id, list);
    }
    return {
      success: true,
      ...(chatSafetyResult ? { safety: chatSafetyResult } : {}),
    };
  }

  /** Submits an abuse report from the vehicle owner. */
  async reportOwnerCommunication(
    firebaseUid: string,
    input: {
      callSessionId?: string;
      communicationSessionId?: string;
      vehicleId?: string;
      category: AbuseReportCategory;
      description?: string;
      alsoBlock?: boolean;
    },
  ) {
    return this.safety.submitAbuseReport({
      communicationSessionId: input.communicationSessionId,
      legacyCallSessionId: input.callSessionId,
      vehicleId: input.vehicleId,
      reporterRole: 'OWNER',
      reporterUserId: firebaseUid,
      category: input.category,
      description: input.description,
      alsoBlock: input.alsoBlock,
    });
  }

  /** Immediately blocks a caller/chatter from reaching the owner's vehicle. */
  async blockOwnerParticipant(
    firebaseUid: string,
    input: { callSessionId?: string; communicationSessionId?: string; vehicleId?: string; reason?: string },
  ) {
    return this.safety.blockParticipant({
      communicationSessionId: input.communicationSessionId,
      legacyCallSessionId: input.callSessionId,
      vehicleId: input.vehicleId,
      blockerRole: 'OWNER',
      blockerUserId: firebaseUid,
      reason: input.reason,
    });
  }

  /** Records owner call recording consent decision. */
  async recordOwnerRecordingConsent(firebaseUid: string, callSessionId: string, decision: 'GRANTED' | 'DENIED' | 'REVOKED') {
    const user = await this.db.user.findFirst({ where: { firebaseUid }, select: { id: true } });
    const internalUserId = user ? user.id : firebaseUid;
    return this.safety.updateRecordingConsent({
      legacyCallSessionId: callSessionId,
      role: 'OWNER',
      decision,
      actorReference: `OWN-${internalUserId.slice(0, 12)}`,
    });
  }

  /** Submits an abuse report from a passer-by / QR scanner. */
  async reportPublicCommunication(
    rawToken: string,
    input: {
      callSessionId?: string;
      communicationSessionId?: string;
      category: AbuseReportCategory;
      description?: string;
      alsoBlock?: boolean;
      guestSessionToken?: string;
      viewerUid?: string;
    },
  ) {
    const link = await this.db.customerGarageConnectLink.findFirst({
      where: { qrTokenHash: sha256(rawToken), status: { in: ['ACTIVE', 'DISABLED'] } },
      select: { id: true, vehicleId: true },
    });
    if (!link) throw new HttpError(404, 'CONNECT_STICKER_NOT_FOUND');
    return this.safety.submitAbuseReport({
      communicationSessionId: input.communicationSessionId,
      legacyCallSessionId: input.callSessionId,
      linkId: link.id,
      vehicleId: link.vehicleId,
      reporterRole: 'VISITOR',
      reporterUserId: input.viewerUid,
      guestSessionToken: input.guestSessionToken,
      category: input.category,
      description: input.description,
      alsoBlock: input.alsoBlock,
    });
  }

  /** Immediately blocks further communication from the visitor side. */
  async blockPublicParticipant(
    rawToken: string,
    input: { callSessionId?: string; communicationSessionId?: string; guestSessionToken?: string; viewerUid?: string; reason?: string },
  ) {
    const link = await this.db.customerGarageConnectLink.findFirst({
      where: { qrTokenHash: sha256(rawToken), status: { in: ['ACTIVE', 'DISABLED'] } },
      select: { id: true, vehicleId: true },
    });
    if (!link) throw new HttpError(404, 'CONNECT_STICKER_NOT_FOUND');
    return this.safety.blockParticipant({
      communicationSessionId: input.communicationSessionId,
      legacyCallSessionId: input.callSessionId,
      vehicleId: link.vehicleId,
      blockerRole: 'VISITOR',
      blockerUserId: input.viewerUid,
      guestSessionToken: input.guestSessionToken,
      reason: input.reason,
    });
  }

  /** Records visitor call recording consent decision. */
  async recordPublicRecordingConsent(
    rawToken: string,
    callSessionId: string,
    decision: 'GRANTED' | 'DENIED' | 'REVOKED',
    guestSessionToken?: string,
  ) {
    const link = await this.db.customerGarageConnectLink.findFirst({
      where: { qrTokenHash: sha256(rawToken), status: 'ACTIVE' },
      select: { id: true },
    });
    if (!link) throw new HttpError(404, 'CONNECT_STICKER_NOT_FOUND');
    if (guestSessionToken && this.safety.isSafetySchemaAvailable()) {
      const commCall = await this.db.communicationCallRecord.findFirst({
        where: { legacyCallRef: { callSessionId, linkId: link.id } },
        include: { session: { select: { sessionTokenHash: true } } },
      });
      if (commCall && sha256Hex(guestSessionToken) !== commCall.session.sessionTokenHash) {
        throw new HttpError(403, 'SESSION_TOKEN_MISMATCH');
      }
    }
    return this.safety.updateRecordingConsent({
      legacyCallSessionId: callSessionId,
      role: 'VISITOR',
      decision,
      actorReference: 'VISITOR',
    });
  }

  async listOwnerCallSignals(firebaseUid: string, callSessionId: string, after?: Date) {
    const user = await this.db.user.findFirst({ where: { firebaseUid }, select: { id: true } });
    const internalUserId = user ? user.id : firebaseUid;
    const call = await this.db.connectCallSessionReference.findFirst({ where: { callSessionId, link: { userId: internalUserId } } });
    if (!call) throw new HttpError(404, 'CONNECT_CALL_NOT_FOUND');
    let signals: Array<{ id: string; kind: string; senderRole: string; payload: unknown; createdAt: Date }> = [];
    try {
      signals = await this.db.connectCallSignal.findMany({
        where: { callId: call.id, ...(after ? { createdAt: { gt: after } } : {}) },
        orderBy: { createdAt: 'asc' },
        take: 100,
      });
    } catch (e: any) {
      if (e?.code !== 'P2021') throw e;
      const memList = memorySignalsByCall.get(call.id) || [];
      signals = after ? memList.filter(s => s.createdAt > after) : memList;
    }
    return {
      status: call.status,
      callerType: call.callerType,
      items: signals.map(s => ({
        id: s.id,
        kind: s.kind,
        senderRole: s.senderRole,
        payload: s.payload,
        createdAt: s.createdAt.toISOString(),
      })),
    };
  }

  async issuePublicRealtimeTicket(rawToken: string, callSessionId: string) {
    const link = await this.db.customerGarageConnectLink.findFirst({ where: { qrTokenHash: sha256(rawToken), status: 'ACTIVE' } });
    const call = await this.db.connectCallSessionReference.findFirst({ where: { callSessionId, linkId: link?.id } });
    if (!call) throw new HttpError(404, 'CONNECT_CALL_NOT_FOUND');
    return { ticket: issueRealtimeTicket({ callSessionId, role: 'VISITOR', exp: Date.now() + 15 * 60_000 }), expiresAt: new Date(Date.now() + 15 * 60_000).toISOString() };
  }

  async issueOwnerRealtimeTicket(firebaseUid: string, callSessionId: string) {
    const user = await this.db.user.findUnique({ where: { firebaseUid }, select: { id: true } });
    const call = await this.db.connectCallSessionReference.findFirst({ where: { callSessionId, link: { userId: user?.id } } });
    if (!call || call.status !== 'ACCEPTED') throw new HttpError(404, 'CONNECT_CALL_NOT_FOUND');
    return { ticket: issueRealtimeTicket({ callSessionId, role: 'OWNER', exp: Date.now() + 15 * 60_000 }), expiresAt: new Date(Date.now() + 15 * 60_000).toISOString() };
  }

  private async dispatchOwnerNotification(input: {
    type: 'CONNECT_OWNER_ALERT_CREATED' | 'CONNECT_CALL_REQUESTED' | 'CONNECT_CALL_MISSED';
    userId: string;
    vehicleId: string;
    referenceId: string;
    title: string;
    body: string;
    priority: 'HIGH' | 'URGENT';
    callSessionId?: string;
  }) {
    if (!this.notificationService) return;
    try {
      await this.notificationService.dispatchDomainEvent({
        type: input.type,
        actorId: input.userId,
        referenceId: input.referenceId,
        entityType: 'CustomerGarageConnectLink',
        title: input.title,
        body: input.body,
        category: 'SUPPORT',
        priority: input.priority,
        recipientUserIds: [input.userId],
        deepLink: `vmotiv://garage/${input.vehicleId}`,
        metadata: { targetApp: 'CUSTOMER', vehicleId: input.vehicleId, callSessionId: input.callSessionId },
      });
      // Vercel functions have no resident worker. Dispatch urgent call tickets in
      // this request as well, so an incoming Connect request is not held until a
      // separately deployed worker wakes up. The durable queue remains the
      // fallback for all failures and retry handling.
      if (input.type === 'CONNECT_CALL_REQUESTED') {
        await this.notificationService.drainPushTickets(10);
      }
    } catch (error) {
      // A notification-delivery outage must never lose the durable Connect event.
      console.error('[CONNECT_NOTIFICATION_DISPATCH_FAILED]', error);
    }
  }

  async toggleConnectStatus(userId: string, vehicleId: string, enabled: boolean) {
    const { vehicle, internalUserId } = await this.assertVehicleOwnership(userId, vehicleId);

    const activeLink = await this.db.customerGarageConnectLink.findFirst({
      where: {
        vehicleId,
        userId: internalUserId,
        status: { in: ['ACTIVE', 'DISABLED'] },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!activeLink) {
      throw new HttpError(404, 'CONNECT_LINK_NOT_FOUND');
    }

    const nextStatus = enabled ? 'ACTIVE' : 'DISABLED';

    await this.db.$transaction(async (tx) => {
      await tx.customerGarageConnectLink.update({
        where: { id: activeLink.id },
        data: { status: nextStatus },
      });

      await tx.customerVehicle.update({
        where: { id: vehicleId },
        data: { connectStatus: enabled ? 'CONNECTED' : 'DISABLED' },
      });

      await tx.connectIntegrationAuditEvent.create({
        data: {
          userId: internalUserId,
          action: enabled ? 'CONNECT_QR_ENABLED' : 'CONNECT_QR_DISABLED',
          entityType: 'CustomerGarageConnectLink',
          entityId: activeLink.id,
          details: { vehicleId, previousStatus: activeLink.status, newStatus: nextStatus },
        },
      });
    });

    return {
      success: true,
      status: nextStatus,
      connectStatus: enabled ? 'CONNECTED' : 'DISABLED',
    };
  }

  /** Lets the owner allow or stop calls and chat on this vehicle's sticker (the one-way alert and the pause switch are separate). */
  async updateContactPreferences(userId: string, vehicleId: string, update: Partial<ConnectContactPreferences>) {
    const { internalUserId } = await this.assertVehicleOwnership(userId, vehicleId);

    const activeLink = await this.db.customerGarageConnectLink.findFirst({
      where: { vehicleId, userId: internalUserId, status: { in: ['ACTIVE', 'DISABLED'] } },
      orderBy: { createdAt: 'desc' },
    });
    if (!activeLink) throw new HttpError(404, 'CONNECT_LINK_NOT_FOUND');

    const before = readContactPreferences(activeLink.metadata);
    const metadata = withContactPreferences(activeLink.metadata, update);
    const after = readContactPreferences(metadata);

    await this.db.$transaction(async (tx) => {
      await tx.customerGarageConnectLink.update({
        where: { id: activeLink.id },
        data: { metadata: metadata as Prisma.InputJsonValue },
      });
      await tx.connectIntegrationAuditEvent.create({
        data: {
          userId: internalUserId,
          action: 'CONNECT_CONTACT_PREFERENCES_UPDATED',
          entityType: 'CustomerGarageConnectLink',
          entityId: activeLink.id,
          details: { vehicleId, before, after },
        },
      });
    });

    return { success: true, ...after };
  }

  async revokeConnectLink(userId: string, vehicleId: string, reason?: string) {
    const { vehicle, internalUserId } = await this.assertVehicleOwnership(userId, vehicleId);

    const activeLink = await this.db.customerGarageConnectLink.findFirst({
      where: {
        vehicleId,
        userId: internalUserId,
        status: { in: ['ACTIVE', 'DISABLED'] },
      },
    });

    if (!activeLink) {
      throw new HttpError(404, 'CONNECT_LINK_NOT_FOUND');
    }

    await this.db.$transaction(async (tx) => {
      await tx.customerGarageConnectLink.update({
        where: { id: activeLink.id },
        data: { status: 'REVOKED' },
      });

      await tx.customerVehicle.update({
        where: { id: vehicleId },
        data: {
          connectStatus: 'NOT_CONNECTED',
          connectDeviceId: null,
        },
      });

      await tx.connectIntegrationAuditEvent.create({
        data: {
          userId: internalUserId,
          action: 'CONNECT_QR_REVOKED',
          entityType: 'CustomerGarageConnectLink',
          entityId: activeLink.id,
          details: { vehicleId, reason: reason || 'Revoked by owner from My Garage' },
        },
      });
    });

    return {
      success: true,
      revoked: true,
      message: 'QR code revoked. Public scans will no longer reach your account.',
    };
  }

  async requestPhysicalSticker(userId: string, vehicleId: string, input: RequestStickerInput) {
    const { vehicle, internalUserId } = await this.assertVehicleOwnership(userId, vehicleId);

    const requestId = crypto.randomUUID();

    await this.db.connectIntegrationAuditEvent.create({
      data: {
        userId: internalUserId,
        action: 'CONNECT_STICKER_ORDERED',
        entityType: 'CustomerVehicle',
        entityId: vehicleId,
        details: {
          requestId,
          vehicleMake: vehicle.make,
          vehicleModel: vehicle.model,
          registrationNumber: vehicle.registrationNumber,
          deliveryAddress: input.deliveryAddress,
          city: input.city,
          pincode: input.pincode,
          instructions: input.instructions,
        },
      },
    });

    return {
      success: true,
      requestId,
      status: 'PROCESSING',
      message: 'Your printed-sticker request has been recorded. A V MOTIV fulfilment team member must confirm dispatch before delivery can be promised.',
      estimatedDeliveryDays: 3,
    };
  }

  async listAlerts(userId: string, vehicleId?: string, page = 1, limit = 20) {
    const user = await this.db.user.findFirst({ where: { firebaseUid: userId }, select: { id: true } });
    const internalUserId = user ? user.id : userId;

    const where: any = { userId: internalUserId };
    if (vehicleId) {
      where.vehicleId = vehicleId;
    }

    const skip = Math.max(0, (page - 1) * limit);
    const [items, total] = await Promise.all([
      this.db.connectNotificationReference.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.db.connectNotificationReference.count({ where }),
    ]);

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async markAlertRead(userId: string, alertId: string) {
    const user = await this.db.user.findFirst({ where: { firebaseUid: userId }, select: { id: true } });
    const internalUserId = user ? user.id : userId;

    const alert = await this.db.connectNotificationReference.findFirst({
      where: { id: alertId, userId: internalUserId },
    });

    if (!alert) {
      throw new HttpError(404, 'CONNECT_ALERT_NOT_FOUND');
    }

    return this.db.connectNotificationReference.update({
      where: { id: alertId },
      data: { isRead: true, readAt: new Date() },
    });
  }

  async processConnectWebhook(payload: {
    eventType: string;
    tokenHash?: string;
    provider?: string;
    providerEventId?: string;
    providerReference?: string;
    durationSeconds?: number;
    recordingRef?: string;
    recordingChecksum?: string;
    reason?: string;
    message?: string;
    callSessionId?: string;
    visitorIp?: string;
    metadata?: Record<string, unknown>;
  }) {
    if (payload.providerEventId) {
      return this.safety.processProviderWebhook({
        provider: payload.provider || 'TELEPHONY_PROVIDER',
        providerEventId: payload.providerEventId,
        eventType: payload.eventType,
        callSessionId: payload.callSessionId,
        providerReference: payload.providerReference,
        durationSeconds: payload.durationSeconds,
        recordingRef: payload.recordingRef,
        recordingChecksum: payload.recordingChecksum,
        signatureVerified: true,
      });
    }

    if (!payload.tokenHash) {
      return { received: true, matched: false };
    }

    const link = await this.db.customerGarageConnectLink.findFirst({
      where: {
        qrTokenHash: payload.tokenHash,
        status: 'ACTIVE',
      },
      include: {
        vehicle: true,
        user: true,
      },
    });

    if (!link) {
      // Ignored or unlinked QR
      return { received: true, matched: false };
    }

    const visitorIpHash = payload.visitorIp ? sha256(payload.visitorIp).slice(0, 16) : null;

    // Deduplication check: Don't create duplicate alerts for exact same reason/token within 2 minutes
    const recentDuplicate = await this.db.connectNotificationReference.findFirst({
      where: {
        linkId: link.id,
        eventType: payload.eventType,
        reason: payload.reason || null,
        createdAt: { gte: new Date(Date.now() - 2 * 60 * 1000) },
      },
    });

    if (recentDuplicate) {
      return { received: true, matched: true, deduplicated: true };
    }

    const notificationRecord = await this.db.connectNotificationReference.create({
      data: {
        linkId: link.id,
        userId: link.userId,
        vehicleId: link.vehicleId,
        eventType: payload.eventType,
        reason: payload.reason || null,
        messagePreview: payload.message ? payload.message.slice(0, 300) : null,
        callSessionId: payload.callSessionId || null,
        visitorIpHash,
      },
    });

    if (payload.callSessionId) {
      await this.db.connectCallSessionReference.upsert({
        where: { callSessionId: payload.callSessionId },
        create: {
          linkId: link.id,
          callSessionId: payload.callSessionId,
          status: 'requested',
          provider: 'webrtc',
        },
        update: {
          status: 'active',
        },
      });
    }

    // Trigger V2 in-app notification if notificationService provided
    if (this.notificationService) {
      try {
        await this.notificationService.dispatchDomainEvent({
          type: (payload.eventType as any) || 'CONNECT_OWNER_ALERT_CREATED',
          actorId: link.userId,
          referenceId: notificationRecord.id,
          entityType: 'ConnectNotificationReference',
          title: `V MOTIV Connect: Alert for ${link.vehicle.make} ${link.vehicle.model}`,
          body: payload.message || `A passerby reported: ${payload.reason?.replace(/_/g, ' ') || 'Vehicle Attention Needed'}`,
          category: 'SUPPORT',
          recipientUserIds: [link.userId],
          deepLink: `vmotiv://garage/${link.vehicleId}`,
        });
      } catch (err) {
        console.error('[CONNECT_WEBHOOK] Failed to dispatch in-app notification:', err);
      }
    }

    return {
      received: true,
      matched: true,
      alertId: notificationRecord.id,
      vehicleId: link.vehicleId,
    };
  }
}
