import type { PrismaClient } from '@prisma/client';
import { buildAuditIntegrityHash } from './crypto.js';
import { loadConnectSafetyPolicy } from './policy.js';

export interface RetentionExecutionSummary {
  expiredMessagesRedacted: number;
  expiredIpSignalsScrubbed: number;
  expiredRecordingsDeleted: number;
  expiredSessionsClosed: number;
}

/**
 * Executes purpose-based data retention and anonymization while preserving any
 * records locked under an active legal hold or open moderation investigation.
 */
export async function runConnectRetentionSweep(
  db: PrismaClient,
  now = new Date(),
  actorReference = 'SYSTEM_RETENTION_WORKER',
): Promise<RetentionExecutionSummary> {
  if (!(db as any).communicationSession?.findMany) {
    return { expiredMessagesRedacted: 0, expiredIpSignalsScrubbed: 0, expiredRecordingsDeleted: 0, expiredSessionsClosed: 0 };
  }

  const policy = await loadConnectSafetyPolicy(db);
  const ipCutoff = new Date(now.getTime() - policy.retention.ipSignalDays * 86_400_000);
  const msgCutoff = new Date(now.getTime() - policy.retention.messageDays * 86_400_000);

  // 1. Close expired active sessions cleanly
  const expiredSessions = await db.communicationSession.updateMany({
    where: {
      status: { in: ['ACTIVE', 'RINGING', 'CONNECTED'] },
      expiresAt: { lt: now },
    },
    data: { status: 'EXPIRED', endedAt: now },
  });

  // 2. Scrub expired network telemetry hashes when not under legal hold
  const scrubbedIps = await db.communicationSession.updateMany({
    where: {
      legalHold: false,
      ipSignalHash: { not: null },
      createdAt: { lt: ipCutoff },
      moderationCases: { none: { legalHold: true } },
    },
    data: { ipSignalHash: null, deviceSignalHash: null },
  });

  // 3. Soft-delete expired message ciphertexts when legalHold is false and no open case holds it
  const expiredMessages = await db.communicationMessage.updateMany({
    where: {
      deletedAt: null,
      legalHold: false,
      OR: [
        { retentionExpiresAt: { lt: now } },
        { retentionExpiresAt: null, createdAt: { lt: msgCutoff } },
      ],
      session: {
        legalHold: false,
        moderationCases: { none: { legalHold: true } },
      },
    },
    data: {
      deletedAt: now,
      encryptedContent: '[PURGED_BY_RETENTION_POLICY]',
      contentPreviewRedacted: '[PURGED_BY_RETENTION_POLICY]',
    },
  });

  // 4. Delete expired call recording references not under legal hold
  const expiredRecordings = await db.callRecording.updateMany({
    where: {
      deletedAt: null,
      legalHold: false,
      retentionExpiresAt: { lt: now },
      call: { session: { moderationCases: { none: { legalHold: true } } } },
    },
    data: {
      deletedAt: now,
      secureStorageReference: '[PURGED_BY_RETENTION_POLICY]',
    },
  });

  const totalAffected = expiredSessions.count + scrubbedIps.count + expiredMessages.count + expiredRecordings.count;
  if (totalAffected > 0 && (db as any).communicationAuditLog?.create) {
    const ts = now.toISOString();
    const reason = `Automated retention sweep (msg=${expiredMessages.count}, ip=${scrubbedIps.count}, rec=${expiredRecordings.count}, sess=${expiredSessions.count})`;
    await db.communicationAuditLog.create({
      data: {
        actorReference,
        action: 'RETENTION_PURGE_EXECUTED',
        resourceType: 'CommunicationRetention',
        resourceId: 'connect-safety-retention',
        reason,
        metadata: {
          expiredMessagesRedacted: expiredMessages.count,
          expiredIpSignalsScrubbed: scrubbedIps.count,
          expiredRecordingsDeleted: expiredRecordings.count,
          expiredSessionsClosed: expiredSessions.count,
        },
        integrityHash: buildAuditIntegrityHash({
          actorReference,
          action: 'RETENTION_PURGE_EXECUTED',
          resourceType: 'CommunicationRetention',
          resourceId: 'connect-safety-retention',
          reason,
          timestampIso: ts,
        }),
      },
    });
  }

  return {
    expiredMessagesRedacted: expiredMessages.count,
    expiredIpSignalsScrubbed: scrubbedIps.count,
    expiredRecordingsDeleted: expiredRecordings.count,
    expiredSessionsClosed: expiredSessions.count,
  };
}
