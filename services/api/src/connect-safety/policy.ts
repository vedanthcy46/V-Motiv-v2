import type { PrismaClient } from '@prisma/client';

export interface ConnectSafetyPolicyConfig {
  policyVersion: string;
  thresholds: {
    medium: number;
    high: number;
    critical: number;
  };
  limits: {
    guestCallsPerHour: number;
    guestChatsPerHour: number;
    messagesPerMinute: number;
    duplicateMessageThreshold: number;
    unansweredMessageThreshold: number;
    multiVehicleScanThreshold: number;
    multiVehicleWindowMinutes: number;
    maxMessageLength: number;
    maxAttachmentsPerMessage: number;
  };
  decay: {
    halfLifeHours: number;
  };
  timePolicy: {
    lateNightStartHourIst: number;
    lateNightEndHourIst: number;
    lateNightBonusPoints: number;
  };
  recording: {
    enabled: boolean;
    requireDualConsent: boolean;
    allowMetadataOnlyFallback: boolean;
    noticeText: string;
    consentVersion: string;
  };
  retention: {
    messageDays: number;
    callMetadataDays: number;
    recordingDays: number;
    ipSignalDays: number;
    auditLogDays: number;
  };
  enforcement: {
    autoBlockCriticalThreats: boolean;
    autoRequireVerificationAtScore: number;
    autoTempRestrictAtScore: number;
    tempRestrictMinutes: number;
  };
}

export const DEFAULT_CONNECT_SAFETY_POLICY: ConnectSafetyPolicyConfig = {
  policyVersion: 'vmc-safety-policy-v1',
  thresholds: {
    medium: 25,
    high: 50,
    critical: 75,
  },
  limits: {
    guestCallsPerHour: Math.max(1, Number(process.env.CONNECT_CALL_LIMIT) || 3),
    guestChatsPerHour: Math.max(1, Number(process.env.CONNECT_CHAT_LIMIT) || 3),
    messagesPerMinute: Math.max(3, Number(process.env.CONNECT_MSG_PER_MIN) || 20),
    duplicateMessageThreshold: 3,
    unansweredMessageThreshold: 5,
    multiVehicleScanThreshold: Math.max(2, Number(process.env.CONNECT_MULTI_VEHICLE_LIMIT) || 4),
    multiVehicleWindowMinutes: 30,
    maxMessageLength: 1000,
    maxAttachmentsPerMessage: 5,
  },
  decay: {
    halfLifeHours: 24,
  },
  timePolicy: {
    lateNightStartHourIst: 23,
    lateNightEndHourIst: 6,
    lateNightBonusPoints: 10,
  },
  recording: {
    enabled: process.env.CONNECT_RECORDING_ENABLED === 'true',
    requireDualConsent: process.env.CONNECT_REQUIRE_RECORDING_CONSENT !== 'false',
    allowMetadataOnlyFallback: true,
    consentVersion: 'VMC-REC-CONSENT-2026.1',
    noticeText:
      'V MOTIV Connect protects both participants by masking phone numbers. All chat messages and call metadata are subject to automated and human safety monitoring. Call audio is NEVER recorded secretly; if recording is enabled, both participants must give explicit consent before audio capture.',
  },
  retention: {
    messageDays: Math.max(7, Number(process.env.CONNECT_MESSAGE_RETENTION_DAYS) || 90),
    callMetadataDays: Math.max(30, Number(process.env.CONNECT_CALL_META_RETENTION_DAYS) || 180),
    recordingDays: Math.max(7, Number(process.env.CONNECT_RECORDING_RETENTION_DAYS) || 30),
    ipSignalDays: Math.max(7, Number(process.env.CONNECT_IP_SIGNAL_RETENTION_DAYS) || 30),
    auditLogDays: Math.max(365, Number(process.env.CONNECT_AUDIT_RETENTION_DAYS) || 730),
  },
  enforcement: {
    autoBlockCriticalThreats: true,
    autoRequireVerificationAtScore: 60,
    autoTempRestrictAtScore: 85,
    tempRestrictMinutes: 60,
  },
};

export const CONNECT_SAFETY_POLICY_KEY = 'connect.safety.policy';

export async function loadConnectSafetyPolicy(db?: PrismaClient): Promise<ConnectSafetyPolicyConfig> {
  const runtimeRecordingEnabled = process.env.CONNECT_RECORDING_ENABLED === 'true';
  const runtimeRequireDualConsent = process.env.CONNECT_REQUIRE_RECORDING_CONSENT !== 'false';
  const runtimeDefaults: ConnectSafetyPolicyConfig = {
    ...DEFAULT_CONNECT_SAFETY_POLICY,
    recording: {
      ...DEFAULT_CONNECT_SAFETY_POLICY.recording,
      enabled: runtimeRecordingEnabled,
      requireDualConsent: runtimeRequireDualConsent,
    },
  };

  if (!db || !(db as any).policyVersion?.findFirst) {
    return runtimeDefaults;
  }
  try {
    const active = await db.policyVersion.findFirst({
      where: { key: CONNECT_SAFETY_POLICY_KEY, status: 'ACTIVE' },
      orderBy: { version: 'desc' },
    });
    if (!active || !active.content || typeof active.content !== 'object') {
      return runtimeDefaults;
    }
    const c = active.content as Record<string, any>;
    return {
      policyVersion: `v${active.version}`,
      thresholds: { ...runtimeDefaults.thresholds, ...(c.thresholds || {}) },
      limits: { ...runtimeDefaults.limits, ...(c.limits || {}) },
      decay: { ...runtimeDefaults.decay, ...(c.decay || {}) },
      timePolicy: { ...runtimeDefaults.timePolicy, ...(c.timePolicy || {}) },
      recording: { ...runtimeDefaults.recording, ...(c.recording || {}) },
      retention: { ...runtimeDefaults.retention, ...(c.retention || {}) },
      enforcement: { ...runtimeDefaults.enforcement, ...(c.enforcement || {}) },
    };
  } catch {
    return runtimeDefaults;
  }
}
