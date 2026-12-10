import { Prisma, type PrismaClient } from '@prisma/client';
import { HttpError } from './errors.js';

export interface DeletionScopeItem {
  key: string;
  label: string;
  description: string;
}

export const DATA_DELETION_SCOPE = {
  version: 'VMOTIV-PRIVACY-DEL-V2026.1',
  willDelete: [
    {
      key: 'profile',
      label: 'Account Profile & Sign-In Access',
      description: 'Account is deactivated; name, phone number, email, city preference, and marketing consent are permanently erased/anonymized and all active sign-in sessions are revoked.',
    },
    {
      key: 'addresses',
      label: 'Saved Pickup & Delivery Addresses',
      description: 'All saved home, office, and custom address book entries are permanently deleted.',
    },
    {
      key: 'wishlistAndSearches',
      label: 'Shortlisted Cars & Saved Searches',
      description: 'All saved vehicle shortlist items and custom search filters are permanently deleted.',
    },
    {
      key: 'notificationsAndDevices',
      label: 'Push Devices & Notification History',
      description: 'Registered push notification tokens, alert preferences, and in-app notifications are permanently deleted.',
    },
    {
      key: 'connectQrAndGarage',
      label: 'Connect QR Stickers & Vehicle Notes',
      description: 'All V MOTIV Connect QR stickers are permanently revoked, passerby alert message previews are redacted, and garage registration numbers/VIN/notes are cleared.',
    },
  ] satisfies DeletionScopeItem[],
  willRetain: [
    {
      key: 'financialTaxRecords',
      label: 'Invoices, Payment Receipts & Refunds',
      description: 'Completed GST invoices, receipts, and refund records remain retained for statutory tax and accounting compliance under an anonymized user reference.',
    },
    {
      key: 'transactionLedgers',
      label: 'Completed Service, Rental & Sale Ledgers',
      description: 'Historical job cards, rental contracts, and support cases remain linked to an anonymized account for warranty and audit integrity.',
    },
    {
      key: 'safetyLegalHolds',
      label: 'Safety Investigations & Legal Holds',
      description: 'Connect abuse reports or moderation evidence flagged under an active safety legal hold remain preserved until formally cleared.',
    },
  ] satisfies DeletionScopeItem[],
} as const;

export interface PrivacyDeletionImpact {
  requestId: string;
  requestType: string;
  status: string;
  userId: string;
  accountStatus: string;
  scopeVersion: string;
  countsToDelete: {
    addresses: number;
    wishlistItems: number;
    savedSearches: number;
    pushDevices: number;
    notifications: number;
    connectQrLinks: number;
    garageVehicles: number;
  };
  countsRetained: {
    invoices: number;
    serviceRequests: number;
    rentalBookings: number;
    supportCases: number;
    legalHoldCases: number;
  };
  blockers: Array<{ code: string; message: string }>;
  canApproveDeletion: boolean;
  policy: typeof DATA_DELETION_SCOPE;
}

export async function computePrivacyDeletionImpact(
  db: PrismaClient,
  requestId: string,
): Promise<PrivacyDeletionImpact & { userPreferredCity: string | null }> {
  const req = await db.privacyRequest.findUnique({
    where: { id: requestId },
    include: {
      user: {
        select: {
          id: true,
          status: true,
          preferredCity: true,
          employee: { select: { active: true, role: true } },
        },
      },
    },
  });
  if (!req) throw new HttpError(404, 'PRIVACY_REQUEST_NOT_FOUND');

  const userId = req.userId;
  const safeCount = async (fn: (() => Promise<number>) | undefined): Promise<number> => {
    if (!fn) return 0;
    try {
      return await fn();
    } catch {
      return 0;
    }
  };

  const [
    addresses,
    wishlistItems,
    savedSearches,
    pushDevices,
    notifications,
    connectQrLinks,
    garageVehicles,
    invoices,
    serviceRequests,
    rentalBookings,
    supportCases,
    activeRentals,
    openServices,
    legalHoldCases,
  ] = await Promise.all([
    safeCount(() => db.customerAddress?.count({ where: { userId } })),
    safeCount(() => db.wishlistItem?.count({ where: { userId } })),
    safeCount(() => db.savedSearch?.count({ where: { userId } })),
    safeCount(() => db.pushDevice?.count({ where: { userId } })),
    safeCount(() => db.notification?.count({ where: { userId } })),
    safeCount(() => db.customerGarageConnectLink?.count({ where: { userId, status: { in: ['ACTIVE', 'DISABLED'] } } })),
    safeCount(() => db.customerVehicle?.count({ where: { userId } })),
    safeCount(() => db.invoiceDocument?.count({ where: { customerId: userId } })),
    safeCount(() => db.serviceRequest?.count({ where: { customerId: userId } })),
    safeCount(() => db.rentalBooking?.count({ where: { customerId: userId } })),
    safeCount(() => db.supportCase?.count({ where: { userId } })),
    safeCount(() =>
      db.rentalBooking?.count({
        where: {
          customerId: userId,
          status: { in: ['CONFIRMED', 'VEHICLE_COLLECTED', 'TRIP_ACTIVE', 'RETURN_INSPECTED'] },
        },
      }),
    ),
    safeCount(() =>
      db.serviceRequest?.count({
        where: {
          customerId: userId,
          status: { notIn: ['DRAFT', 'COMPLETED', 'CANCELLED'] },
        },
      }),
    ),
    safeCount(() =>
      (db as any).moderationCase?.count?.({
        where: {
          legalHold: true,
          status: { in: ['NEW', 'TRIAGED', 'ASSIGNED', 'UNDER_REVIEW', 'ACTION_REQUIRED', 'ESCALATED'] },
          session: { OR: [{ initiatorUserId: userId }, { recipientUserId: userId }] },
        },
      }),
    ),
  ]);

  const blockers: Array<{ code: string; message: string }> = [];
  if (req.user.employee?.active) {
    blockers.push({
      code: 'ACTIVE_EMPLOYEE',
      message: `Account belongs to active employee role (${req.user.employee.role}). Deactivate employee access before deleting account data.`,
    });
  }
  if (activeRentals > 0) {
    blockers.push({
      code: 'ACTIVE_RENTALS',
      message: `${activeRentals} active rental booking(s) still in progress. Settle or cancel before account deletion.`,
    });
  }
  if (openServices > 0) {
    blockers.push({
      code: 'OPEN_SERVICE_REQUESTS',
      message: `${openServices} active hub service booking(s) not yet completed or cancelled.`,
    });
  }
  if (legalHoldCases > 0) {
    blockers.push({
      code: 'ACTIVE_SAFETY_LEGAL_HOLD',
      message: `${legalHoldCases} Connect Safety moderation case(s) under legal hold (records will stay preserved even after account anonymization).`,
    });
  }

  return {
    requestId: req.id,
    requestType: req.requestType,
    status: req.status,
    userId,
    accountStatus: req.user.status,
    userPreferredCity: req.user.preferredCity,
    scopeVersion: DATA_DELETION_SCOPE.version,
    countsToDelete: {
      addresses,
      wishlistItems,
      savedSearches,
      pushDevices,
      notifications,
      connectQrLinks,
      garageVehicles,
    },
    countsRetained: {
      invoices,
      serviceRequests,
      rentalBookings,
      supportCases,
      legalHoldCases,
    },
    blockers,
    canApproveDeletion:
      !req.user.employee?.active &&
      activeRentals === 0 &&
      openServices === 0,
    policy: DATA_DELETION_SCOPE,
  };
}

export async function executeAccountDataDeletion(
  db: PrismaClient,
  params: {
    requestId: string;
    actorUserId: string;
    resolution: string;
    targetStatus: 'APPROVED' | 'COMPLETED';
    revokeTokens?: (firebaseUid: string) => Promise<void>;
  },
) {
  const impact = await computePrivacyDeletionImpact(db, params.requestId);
  if (impact.blockers.some(b => ['ACTIVE_EMPLOYEE', 'ACTIVE_RENTALS', 'OPEN_SERVICE_REQUESTS'].includes(b.code))) {
    const first = impact.blockers.find(b => ['ACTIVE_EMPLOYEE', 'ACTIVE_RENTALS', 'OPEN_SERVICE_REQUESTS'].includes(b.code))!;
    throw new HttpError(409, first.code, first.message);
  }

  const user = await db.user.findUnique({
    where: { id: impact.userId },
    select: { id: true, firebaseUid: true, status: true },
  });
  if (!user) throw new HttpError(404, 'USER_NOT_FOUND');

  const now = new Date();
  const anonymizedEmail = `deleted+${user.id.slice(0, 12)}@redacted.vmotiv.local`;

  const result = await db.$transaction(async (tx) => {
    const safeRun = async <T>(promise: Promise<T> | undefined, fallback: T): Promise<T> => {
      if (!promise) return fallback;
      try {
        return await promise;
      } catch {
        return fallback;
      }
    };

    const [delAddresses, delWishlist, delSearches, delPush, delPref, delNotifs, revokedConnect, redactedNotifs, clearedVehicles] =
      await Promise.all([
        safeRun(tx.customerAddress?.deleteMany({ where: { userId: user.id } }), { count: 0 }),
        safeRun(tx.wishlistItem?.deleteMany({ where: { userId: user.id } }), { count: 0 }),
        safeRun(tx.savedSearch?.deleteMany({ where: { userId: user.id } }), { count: 0 }),
        safeRun(tx.pushDevice?.deleteMany({ where: { userId: user.id } }), { count: 0 }),
        safeRun(tx.notificationPreference?.deleteMany({ where: { userId: user.id } }), { count: 0 }),
        safeRun(tx.notification?.deleteMany({ where: { userId: user.id } }), { count: 0 }),
        safeRun(
          tx.customerGarageConnectLink?.updateMany({
            where: { userId: user.id, status: { in: ['ACTIVE', 'DISABLED'] } },
            data: { status: 'REVOKED' },
          }),
          { count: 0 },
        ),
        safeRun(
          tx.connectNotificationReference?.updateMany({
            where: { userId: user.id },
            data: { messagePreview: '[REDACTED_AFTER_ACCOUNT_DELETION]', photoUrls: Prisma.JsonNull },
          }),
          { count: 0 },
        ),
        safeRun(
          tx.customerVehicle?.updateMany({
            where: { userId: user.id },
            data: {
              registrationNumber: null,
              vin: null,
              notes: null,
              isArchived: true,
              connectStatus: 'REVOKED',
            },
          }),
          { count: 0 },
        ),
      ]);

    await tx.user.update({
      where: { id: user.id },
      data: {
        status: 'DEACTIVATED',
        displayName: 'Deleted User',
        phone: null,
        preferredCity: null,
        marketingConsent: false,
        email: anonymizedEmail,
      },
    });

    const summary = {
      executedAt: now.toISOString(),
      scopeVersion: DATA_DELETION_SCOPE.version,
      anonymizedProfile: true,
      deletedCounts: {
        addresses: delAddresses.count,
        wishlistItems: delWishlist.count,
        savedSearches: delSearches.count,
        pushDevices: delPush.count,
        notificationPreferences: delPref.count,
        notifications: delNotifs.count,
        connectQrLinksRevoked: revokedConnect.count,
        connectAlertsRedacted: redactedNotifs.count,
        garageVehiclesArchivedAndCleared: clearedVehicles.count,
      },
      retainedCounts: impact.countsRetained,
    };

    const existingReq = await tx.privacyRequest.findUnique({ where: { id: params.requestId }, select: { details: true } });
    const prevDetails =
      existingReq?.details && typeof existingReq.details === 'object' && !Array.isArray(existingReq.details)
        ? (existingReq.details as Record<string, unknown>)
        : {};

    const updatedRequest = await tx.privacyRequest.update({
      where: { id: params.requestId },
      data: {
        status: params.targetStatus === 'APPROVED' ? 'COMPLETED' : params.targetStatus,
        resolution: params.resolution.trim(),
        resolvedAt: now,
        resolvedById: params.actorUserId,
        details: {
          ...prevDetails,
          deletionSummary: summary,
        } as Prisma.InputJsonValue,
      },
    });

    await tx.auditEvent.create({
      data: {
        actorId: params.actorUserId,
        action: 'PRIVACY_ACCOUNT_DELETION_EXECUTED',
        entityType: 'PrivacyRequest',
        entityId: params.requestId,
        details: summary as unknown as Prisma.InputJsonValue,
      },
    });

    return { updatedRequest, summary };
  });

  if (params.revokeTokens && user.firebaseUid) {
    await params.revokeTokens(user.firebaseUid).catch((err) => {
      console.warn('[PRIVACY_REVOKE_TOKENS_WARN]', err);
    });
  }

  return result;
}
