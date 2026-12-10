-- V MOTIV Connect Anonymous Communication, Monitoring, Risk Detection & Safety System
-- Idempotent migration (also creates ConnectCallSignal if absent from earlier databases).

-- 1. Extend EmployeeRole enum cleanly
DO $$ BEGIN
  ALTER TYPE "EmployeeRole" ADD VALUE IF NOT EXISTS 'COMMUNICATION_MODERATOR';
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
  ALTER TYPE "EmployeeRole" ADD VALUE IF NOT EXISTS 'SENIOR_SAFETY_REVIEWER';
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- 2. Safety & Communication Enums
DO $$ BEGIN CREATE TYPE "CommunicationChannelType" AS ENUM ('CHAT', 'VOICE_CALL', 'ALERT'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "CommunicationSessionType" AS ENUM ('GUEST', 'REGISTERED_USER'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "CommunicationSessionStatus" AS ENUM ('ACTIVE', 'RINGING', 'CONNECTED', 'RESTRICTED', 'SUSPENDED', 'BLOCKED', 'ENDED', 'EXPIRED'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "CommunicationRiskLevel" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "CommunicationMessageDeliveryStatus" AS ENUM ('DELIVERED', 'WARNED', 'QUARANTINED', 'BLOCKED', 'FAILED'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "CallLifecycleStatus" AS ENUM ('REQUESTED', 'AUTH_PASSED', 'AUTH_FAILED', 'RINGING', 'ANSWERED', 'REJECTED', 'MISSED', 'CONNECTED', 'ENDED', 'FAILED', 'RESTRICTED'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "RecordingConsentStatus" AS ENUM ('NOT_REQUESTED', 'PENDING', 'GRANTED', 'DENIED', 'REVOKED'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "AbuseReportCategory" AS ENUM ('HARASSMENT', 'THREATENING_BEHAVIOUR', 'FRAUD_OR_SCAM', 'SUSPICIOUS_PAYMENT_REQUEST', 'SPAM', 'INAPPROPRIATE_MESSAGES', 'UNWANTED_CALLS', 'PRIVACY_VIOLATION', 'OTHER'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "AbuseReportStatus" AS ENUM ('OPEN', 'LINKED_TO_CASE', 'UNDER_REVIEW', 'RESOLVED', 'DISMISSED'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "ModerationCaseStatus" AS ENUM ('NEW', 'TRIAGED', 'ASSIGNED', 'UNDER_REVIEW', 'ACTION_REQUIRED', 'RESOLVED', 'FALSE_POSITIVE', 'DUPLICATE', 'ESCALATED', 'CLOSED'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "ModerationActionType" AS ENUM ('NOTE_ADDED', 'CASE_ASSIGNED', 'STATUS_CHANGED', 'WARNING_ISSUED', 'TEMP_RESTRICTION', 'SESSION_SUSPENDED', 'QR_BLOCKED', 'BLOCK_LIFTED', 'ESCALATED', 'MARKED_FALSE_POSITIVE', 'EVIDENCE_PRESERVED', 'RESOLVED', 'REOPENED'); EXCEPTION WHEN duplicate_object THEN null; END $$;

-- 3. Ensure ConnectCallSignal exists (was present in schema.prisma without prior migration)
CREATE TABLE IF NOT EXISTS "ConnectCallSignal" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "callId" UUID NOT NULL,
  "senderRole" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ConnectCallSignal_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ConnectCallSignal_callId_createdAt_idx" ON "ConnectCallSignal"("callId", "createdAt");
DO $$ BEGIN
  ALTER TABLE "ConnectCallSignal" ADD CONSTRAINT "ConnectCallSignal_callId_fkey"
    FOREIGN KEY ("callId") REFERENCES "ConnectCallSessionReference"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- 4. CommunicationSession
CREATE TABLE IF NOT EXISTS "CommunicationSession" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "sessionReference" TEXT NOT NULL,
  "sessionTokenHash" TEXT NOT NULL,
  "linkId" UUID NOT NULL,
  "vehicleId" UUID NOT NULL,
  "communicationType" "CommunicationChannelType" NOT NULL DEFAULT 'CHAT',
  "sessionType" "CommunicationSessionType" NOT NULL DEFAULT 'GUEST',
  "initiatorUserId" UUID,
  "recipientUserId" UUID NOT NULL,
  "guestSessionReference" TEXT,
  "ipSignalHash" TEXT,
  "deviceSignalHash" TEXT,
  "riskScore" INTEGER NOT NULL DEFAULT 0,
  "riskLevel" "CommunicationRiskLevel" NOT NULL DEFAULT 'LOW',
  "verificationRequired" BOOLEAN NOT NULL DEFAULT false,
  "verifiedAt" TIMESTAMP(3),
  "consentVersion" TEXT NOT NULL DEFAULT 'VMC-SAFETY-2026.1',
  "policyAcceptedAt" TIMESTAMP(3),
  "status" "CommunicationSessionStatus" NOT NULL DEFAULT 'ACTIVE',
  "restrictedUntil" TIMESTAMP(3),
  "legalHold" BOOLEAN NOT NULL DEFAULT false,
  "metadata" JSONB,
  "retentionExpiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "endedAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommunicationSession_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "CommunicationSession_sessionReference_key" ON "CommunicationSession"("sessionReference");
CREATE UNIQUE INDEX IF NOT EXISTS "CommunicationSession_sessionTokenHash_key" ON "CommunicationSession"("sessionTokenHash");
CREATE INDEX IF NOT EXISTS "CommunicationSession_linkId_status_createdAt_idx" ON "CommunicationSession"("linkId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "CommunicationSession_recipientUserId_status_createdAt_idx" ON "CommunicationSession"("recipientUserId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "CommunicationSession_initiatorUserId_createdAt_idx" ON "CommunicationSession"("initiatorUserId", "createdAt");
CREATE INDEX IF NOT EXISTS "CommunicationSession_guestSessionReference_createdAt_idx" ON "CommunicationSession"("guestSessionReference", "createdAt");
CREATE INDEX IF NOT EXISTS "CommunicationSession_ipSignalHash_createdAt_idx" ON "CommunicationSession"("ipSignalHash", "createdAt");
CREATE INDEX IF NOT EXISTS "CommunicationSession_riskLevel_status_idx" ON "CommunicationSession"("riskLevel", "status");
CREATE INDEX IF NOT EXISTS "CommunicationSession_expiresAt_idx" ON "CommunicationSession"("expiresAt");
DO $$ BEGIN ALTER TABLE "CommunicationSession" ADD CONSTRAINT "CommunicationSession_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "CustomerGarageConnectLink"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "CommunicationSession" ADD CONSTRAINT "CommunicationSession_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "CustomerVehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "CommunicationSession" ADD CONSTRAINT "CommunicationSession_initiatorUserId_fkey" FOREIGN KEY ("initiatorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "CommunicationSession" ADD CONSTRAINT "CommunicationSession_recipientUserId_fkey" FOREIGN KEY ("recipientUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- 5. CommunicationParticipant
CREATE TABLE IF NOT EXISTS "CommunicationParticipant" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "communicationSessionId" UUID NOT NULL,
  "participantReference" TEXT NOT NULL,
  "userId" UUID,
  "participantRole" TEXT NOT NULL,
  "ipSignalHash" TEXT,
  "deviceSignalHash" TEXT,
  "consentStatus" TEXT NOT NULL DEFAULT 'ACCEPTED',
  "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leftAt" TIMESTAMP(3),
  CONSTRAINT "CommunicationParticipant_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "CommunicationParticipant_communicationSessionId_participantReference_key" ON "CommunicationParticipant"("communicationSessionId", "participantReference");
CREATE INDEX IF NOT EXISTS "CommunicationParticipant_userId_joinedAt_idx" ON "CommunicationParticipant"("userId", "joinedAt");
CREATE INDEX IF NOT EXISTS "CommunicationParticipant_participantReference_idx" ON "CommunicationParticipant"("participantReference");
DO $$ BEGIN ALTER TABLE "CommunicationParticipant" ADD CONSTRAINT "CommunicationParticipant_communicationSessionId_fkey" FOREIGN KEY ("communicationSessionId") REFERENCES "CommunicationSession"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "CommunicationParticipant" ADD CONSTRAINT "CommunicationParticipant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- 6. CommunicationMessage
CREATE TABLE IF NOT EXISTS "CommunicationMessage" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "communicationSessionId" UUID NOT NULL,
  "senderReference" TEXT NOT NULL,
  "senderRole" TEXT NOT NULL,
  "messageType" TEXT NOT NULL DEFAULT 'TEXT',
  "encryptedContent" TEXT NOT NULL,
  "contentHash" TEXT NOT NULL,
  "contentPreviewRedacted" TEXT,
  "attachmentReferences" JSONB,
  "deliveryStatus" "CommunicationMessageDeliveryStatus" NOT NULL DEFAULT 'DELIVERED',
  "moderationDecision" TEXT NOT NULL DEFAULT 'ALLOW',
  "riskScore" INTEGER NOT NULL DEFAULT 0,
  "riskLevel" "CommunicationRiskLevel" NOT NULL DEFAULT 'LOW',
  "warningBanner" TEXT,
  "legalHold" BOOLEAN NOT NULL DEFAULT false,
  "retentionExpiresAt" TIMESTAMP(3),
  "deletedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommunicationMessage_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "CommunicationMessage_communicationSessionId_createdAt_idx" ON "CommunicationMessage"("communicationSessionId", "createdAt");
CREATE INDEX IF NOT EXISTS "CommunicationMessage_senderReference_createdAt_idx" ON "CommunicationMessage"("senderReference", "createdAt");
CREATE INDEX IF NOT EXISTS "CommunicationMessage_riskLevel_createdAt_idx" ON "CommunicationMessage"("riskLevel", "createdAt");
CREATE INDEX IF NOT EXISTS "CommunicationMessage_deliveryStatus_createdAt_idx" ON "CommunicationMessage"("deliveryStatus", "createdAt");
DO $$ BEGIN ALTER TABLE "CommunicationMessage" ADD CONSTRAINT "CommunicationMessage_communicationSessionId_fkey" FOREIGN KEY ("communicationSessionId") REFERENCES "CommunicationSession"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- 7. CommunicationCallRecord
CREATE TABLE IF NOT EXISTS "CommunicationCallRecord" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "communicationSessionId" UUID NOT NULL,
  "legacyCallRefId" UUID,
  "provider" TEXT NOT NULL DEFAULT 'V_MOTIV_CONNECT',
  "providerReference" TEXT,
  "callerReference" TEXT NOT NULL,
  "receiverReference" TEXT NOT NULL,
  "status" "CallLifecycleStatus" NOT NULL DEFAULT 'REQUESTED',
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "answeredAt" TIMESTAMP(3),
  "endedAt" TIMESTAMP(3),
  "endedByRole" TEXT,
  "endReason" TEXT,
  "durationSeconds" INTEGER,
  "visitorRecordingConsent" "RecordingConsentStatus" NOT NULL DEFAULT 'NOT_REQUESTED',
  "ownerRecordingConsent" "RecordingConsentStatus" NOT NULL DEFAULT 'NOT_REQUESTED',
  "recordingConsentStatus" "RecordingConsentStatus" NOT NULL DEFAULT 'NOT_REQUESTED',
  "consentNoticeVersion" TEXT,
  "consentRecordedAt" TIMESTAMP(3),
  "metadata" JSONB,
  "legalHold" BOOLEAN NOT NULL DEFAULT false,
  "retentionExpiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommunicationCallRecord_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "CommunicationCallRecord_legacyCallRefId_key" ON "CommunicationCallRecord"("legacyCallRefId");
CREATE INDEX IF NOT EXISTS "CommunicationCallRecord_communicationSessionId_startedAt_idx" ON "CommunicationCallRecord"("communicationSessionId", "startedAt");
CREATE INDEX IF NOT EXISTS "CommunicationCallRecord_providerReference_idx" ON "CommunicationCallRecord"("providerReference");
CREATE INDEX IF NOT EXISTS "CommunicationCallRecord_callerReference_startedAt_idx" ON "CommunicationCallRecord"("callerReference", "startedAt");
CREATE INDEX IF NOT EXISTS "CommunicationCallRecord_status_startedAt_idx" ON "CommunicationCallRecord"("status", "startedAt");
DO $$ BEGIN ALTER TABLE "CommunicationCallRecord" ADD CONSTRAINT "CommunicationCallRecord_communicationSessionId_fkey" FOREIGN KEY ("communicationSessionId") REFERENCES "CommunicationSession"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "CommunicationCallRecord" ADD CONSTRAINT "CommunicationCallRecord_legacyCallRefId_fkey" FOREIGN KEY ("legacyCallRefId") REFERENCES "ConnectCallSessionReference"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- 8. CallRecording
CREATE TABLE IF NOT EXISTS "CallRecording" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "callSessionId" UUID NOT NULL,
  "communicationSessionId" UUID NOT NULL,
  "secureStorageReference" TEXT NOT NULL,
  "storageProvider" TEXT NOT NULL DEFAULT 'ENCRYPTED_VAULT',
  "encryptionKeyId" TEXT NOT NULL DEFAULT 'v1',
  "consentRecordReference" JSONB NOT NULL,
  "accessClassification" TEXT NOT NULL DEFAULT 'RESTRICTED_SAFETY_REVIEW',
  "durationSeconds" INTEGER,
  "sha256Checksum" TEXT,
  "legalHold" BOOLEAN NOT NULL DEFAULT false,
  "retentionExpiresAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CallRecording_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "CallRecording_callSessionId_idx" ON "CallRecording"("callSessionId");
CREATE INDEX IF NOT EXISTS "CallRecording_communicationSessionId_idx" ON "CallRecording"("communicationSessionId");
CREATE INDEX IF NOT EXISTS "CallRecording_retentionExpiresAt_deletedAt_idx" ON "CallRecording"("retentionExpiresAt", "deletedAt");
DO $$ BEGIN ALTER TABLE "CallRecording" ADD CONSTRAINT "CallRecording_callSessionId_fkey" FOREIGN KEY ("callSessionId") REFERENCES "CommunicationCallRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- 9. CommunicationEvent
CREATE TABLE IF NOT EXISTS "CommunicationEvent" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "communicationSessionId" UUID NOT NULL,
  "callSessionId" UUID,
  "messageId" UUID,
  "eventType" TEXT NOT NULL,
  "actorReference" TEXT,
  "eventMetadata" JSONB,
  "idempotencyKey" TEXT,
  "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommunicationEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "CommunicationEvent_idempotencyKey_key" ON "CommunicationEvent"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "CommunicationEvent_communicationSessionId_timestamp_idx" ON "CommunicationEvent"("communicationSessionId", "timestamp");
CREATE INDEX IF NOT EXISTS "CommunicationEvent_eventType_timestamp_idx" ON "CommunicationEvent"("eventType", "timestamp");
DO $$ BEGIN ALTER TABLE "CommunicationEvent" ADD CONSTRAINT "CommunicationEvent_communicationSessionId_fkey" FOREIGN KEY ("communicationSessionId") REFERENCES "CommunicationSession"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "CommunicationEvent" ADD CONSTRAINT "CommunicationEvent_callSessionId_fkey" FOREIGN KEY ("callSessionId") REFERENCES "CommunicationCallRecord"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "CommunicationEvent" ADD CONSTRAINT "CommunicationEvent_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "CommunicationMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- 10. CommunicationRiskAssessment
CREATE TABLE IF NOT EXISTS "CommunicationRiskAssessment" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "communicationSessionId" UUID NOT NULL,
  "messageId" UUID,
  "callSessionId" UUID,
  "riskScore" INTEGER NOT NULL,
  "riskLevel" "CommunicationRiskLevel" NOT NULL,
  "riskCategory" TEXT NOT NULL,
  "detectionReasons" JSONB NOT NULL,
  "detectionMethod" TEXT NOT NULL DEFAULT 'RULE_BASED',
  "modelOrRuleVersion" TEXT NOT NULL DEFAULT 'rules-v1.0.0',
  "confidence" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  "recommendedAction" TEXT NOT NULL,
  "aiUsed" BOOLEAN NOT NULL DEFAULT false,
  "isFalsePositive" BOOLEAN NOT NULL DEFAULT false,
  "correctedByEmployeeId" UUID,
  "correctedAt" TIMESTAMP(3),
  "correctionReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommunicationRiskAssessment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "CommunicationRiskAssessment_communicationSessionId_createdAt_idx" ON "CommunicationRiskAssessment"("communicationSessionId", "createdAt");
CREATE INDEX IF NOT EXISTS "CommunicationRiskAssessment_riskLevel_createdAt_idx" ON "CommunicationRiskAssessment"("riskLevel", "createdAt");
CREATE INDEX IF NOT EXISTS "CommunicationRiskAssessment_riskCategory_createdAt_idx" ON "CommunicationRiskAssessment"("riskCategory", "createdAt");
DO $$ BEGIN ALTER TABLE "CommunicationRiskAssessment" ADD CONSTRAINT "CommunicationRiskAssessment_communicationSessionId_fkey" FOREIGN KEY ("communicationSessionId") REFERENCES "CommunicationSession"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "CommunicationRiskAssessment" ADD CONSTRAINT "CommunicationRiskAssessment_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "CommunicationMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "CommunicationRiskAssessment" ADD CONSTRAINT "CommunicationRiskAssessment_callSessionId_fkey" FOREIGN KEY ("callSessionId") REFERENCES "CommunicationCallRecord"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "CommunicationRiskAssessment" ADD CONSTRAINT "CommunicationRiskAssessment_correctedByEmployeeId_fkey" FOREIGN KEY ("correctedByEmployeeId") REFERENCES "Employee"("userId") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- 11. CommunicationBlock
CREATE TABLE IF NOT EXISTS "CommunicationBlock" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "blockerUserId" UUID,
  "blockerReference" TEXT NOT NULL,
  "blockedReference" TEXT NOT NULL,
  "blockedUserId" UUID,
  "blockedGuestRef" TEXT,
  "blockedSignalHash" TEXT,
  "vehicleId" UUID,
  "linkId" UUID,
  "communicationSessionId" UUID,
  "reason" TEXT NOT NULL,
  "scope" TEXT NOT NULL DEFAULT 'RELATIONSHIP',
  "active" BOOLEAN NOT NULL DEFAULT true,
  "liftedByEmployeeId" UUID,
  "liftReason" TEXT,
  "liftedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommunicationBlock_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "CommunicationBlock_vehicleId_active_idx" ON "CommunicationBlock"("vehicleId", "active");
CREATE INDEX IF NOT EXISTS "CommunicationBlock_linkId_active_idx" ON "CommunicationBlock"("linkId", "active");
CREATE INDEX IF NOT EXISTS "CommunicationBlock_blockerReference_blockedReference_active_idx" ON "CommunicationBlock"("blockerReference", "blockedReference", "active");
CREATE INDEX IF NOT EXISTS "CommunicationBlock_blockedSignalHash_active_idx" ON "CommunicationBlock"("blockedSignalHash", "active");
CREATE INDEX IF NOT EXISTS "CommunicationBlock_blockedUserId_active_idx" ON "CommunicationBlock"("blockedUserId", "active");
DO $$ BEGIN ALTER TABLE "CommunicationBlock" ADD CONSTRAINT "CommunicationBlock_blockerUserId_fkey" FOREIGN KEY ("blockerUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "CommunicationBlock" ADD CONSTRAINT "CommunicationBlock_blockedUserId_fkey" FOREIGN KEY ("blockedUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- 12. ModerationCase (before AbuseReport/SafetyAlert FKs)
CREATE TABLE IF NOT EXISTS "ModerationCase" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "caseNumber" TEXT NOT NULL,
  "communicationSessionId" UUID NOT NULL,
  "riskAssessmentId" UUID,
  "vehicleId" UUID,
  "linkId" UUID,
  "qrCodePreview" TEXT,
  "assignedEmployeeId" UUID,
  "status" "ModerationCaseStatus" NOT NULL DEFAULT 'NEW',
  "priority" "CommunicationRiskLevel" NOT NULL DEFAULT 'MEDIUM',
  "riskScore" INTEGER NOT NULL DEFAULT 0,
  "riskCategory" TEXT NOT NULL DEFAULT 'GENERAL',
  "evidenceSnapshot" JSONB,
  "evidenceHash" TEXT,
  "legalHold" BOOLEAN NOT NULL DEFAULT true,
  "summary" TEXT,
  "resolution" TEXT,
  "resolvedAt" TIMESTAMP(3),
  "retentionExpiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ModerationCase_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ModerationCase_caseNumber_key" ON "ModerationCase"("caseNumber");
CREATE INDEX IF NOT EXISTS "ModerationCase_status_priority_createdAt_idx" ON "ModerationCase"("status", "priority", "createdAt");
CREATE INDEX IF NOT EXISTS "ModerationCase_assignedEmployeeId_status_idx" ON "ModerationCase"("assignedEmployeeId", "status");
CREATE INDEX IF NOT EXISTS "ModerationCase_communicationSessionId_idx" ON "ModerationCase"("communicationSessionId");
CREATE INDEX IF NOT EXISTS "ModerationCase_vehicleId_idx" ON "ModerationCase"("vehicleId");
DO $$ BEGIN ALTER TABLE "ModerationCase" ADD CONSTRAINT "ModerationCase_communicationSessionId_fkey" FOREIGN KEY ("communicationSessionId") REFERENCES "CommunicationSession"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "ModerationCase" ADD CONSTRAINT "ModerationCase_riskAssessmentId_fkey" FOREIGN KEY ("riskAssessmentId") REFERENCES "CommunicationRiskAssessment"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "ModerationCase" ADD CONSTRAINT "ModerationCase_assignedEmployeeId_fkey" FOREIGN KEY ("assignedEmployeeId") REFERENCES "Employee"("userId") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- 13. AbuseReport
CREATE TABLE IF NOT EXISTS "AbuseReport" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "communicationSessionId" UUID NOT NULL,
  "callSessionId" UUID,
  "messageId" UUID,
  "vehicleId" UUID,
  "linkId" UUID,
  "reporterReference" TEXT NOT NULL,
  "reporterUserId" UUID,
  "reportedParticipantReference" TEXT NOT NULL,
  "reportedUserId" UUID,
  "category" "AbuseReportCategory" NOT NULL,
  "description" TEXT,
  "evidenceRefs" JSONB,
  "status" "AbuseReportStatus" NOT NULL DEFAULT 'OPEN',
  "moderationCaseId" UUID,
  "legalHold" BOOLEAN NOT NULL DEFAULT true,
  "retentionExpiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AbuseReport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AbuseReport_communicationSessionId_createdAt_idx" ON "AbuseReport"("communicationSessionId", "createdAt");
CREATE INDEX IF NOT EXISTS "AbuseReport_status_category_idx" ON "AbuseReport"("status", "category");
CREATE INDEX IF NOT EXISTS "AbuseReport_moderationCaseId_idx" ON "AbuseReport"("moderationCaseId");
DO $$ BEGIN ALTER TABLE "AbuseReport" ADD CONSTRAINT "AbuseReport_communicationSessionId_fkey" FOREIGN KEY ("communicationSessionId") REFERENCES "CommunicationSession"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "AbuseReport" ADD CONSTRAINT "AbuseReport_reporterUserId_fkey" FOREIGN KEY ("reporterUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "AbuseReport" ADD CONSTRAINT "AbuseReport_reportedUserId_fkey" FOREIGN KEY ("reportedUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "AbuseReport" ADD CONSTRAINT "AbuseReport_moderationCaseId_fkey" FOREIGN KEY ("moderationCaseId") REFERENCES "ModerationCase"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- 14. ModerationAction
CREATE TABLE IF NOT EXISTS "ModerationAction" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "moderationCaseId" UUID NOT NULL,
  "employeeId" UUID NOT NULL,
  "actionType" "ModerationActionType" NOT NULL,
  "reason" TEXT NOT NULL,
  "durationMinutes" INTEGER,
  "previousStatus" "ModerationCaseStatus",
  "newStatus" "ModerationCaseStatus",
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ModerationAction_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ModerationAction_moderationCaseId_createdAt_idx" ON "ModerationAction"("moderationCaseId", "createdAt");
CREATE INDEX IF NOT EXISTS "ModerationAction_employeeId_createdAt_idx" ON "ModerationAction"("employeeId", "createdAt");
DO $$ BEGIN ALTER TABLE "ModerationAction" ADD CONSTRAINT "ModerationAction_moderationCaseId_fkey" FOREIGN KEY ("moderationCaseId") REFERENCES "ModerationCase"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "ModerationAction" ADD CONSTRAINT "ModerationAction_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("userId") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- 15. SafetyAlert
CREATE TABLE IF NOT EXISTS "SafetyAlert" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "alertCode" TEXT NOT NULL,
  "communicationSessionId" UUID NOT NULL,
  "moderationCaseId" UUID,
  "userOrGuestRef" TEXT NOT NULL,
  "vehicleQrRef" TEXT NOT NULL,
  "riskLevel" "CommunicationRiskLevel" NOT NULL,
  "detectionReason" TEXT NOT NULL,
  "relatedEventIds" JSONB,
  "reviewStatus" "ModerationCaseStatus" NOT NULL DEFAULT 'NEW',
  "assignedReviewerId" UUID,
  "resolutionStatus" TEXT,
  "isEscalated" BOOLEAN NOT NULL DEFAULT false,
  "acknowledgedAt" TIMESTAMP(3),
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SafetyAlert_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "SafetyAlert_alertCode_key" ON "SafetyAlert"("alertCode");
CREATE INDEX IF NOT EXISTS "SafetyAlert_reviewStatus_riskLevel_createdAt_idx" ON "SafetyAlert"("reviewStatus", "riskLevel", "createdAt");
CREATE INDEX IF NOT EXISTS "SafetyAlert_communicationSessionId_idx" ON "SafetyAlert"("communicationSessionId");
CREATE INDEX IF NOT EXISTS "SafetyAlert_assignedReviewerId_reviewStatus_idx" ON "SafetyAlert"("assignedReviewerId", "reviewStatus");
DO $$ BEGIN ALTER TABLE "SafetyAlert" ADD CONSTRAINT "SafetyAlert_communicationSessionId_fkey" FOREIGN KEY ("communicationSessionId") REFERENCES "CommunicationSession"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "SafetyAlert" ADD CONSTRAINT "SafetyAlert_moderationCaseId_fkey" FOREIGN KEY ("moderationCaseId") REFERENCES "ModerationCase"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "SafetyAlert" ADD CONSTRAINT "SafetyAlert_assignedReviewerId_fkey" FOREIGN KEY ("assignedReviewerId") REFERENCES "Employee"("userId") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- 16. CommunicationAuditLog
CREATE TABLE IF NOT EXISTS "CommunicationAuditLog" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "employeeId" UUID,
  "actorReference" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "resourceType" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "ipAddress" TEXT,
  "correlationId" TEXT,
  "metadata" JSONB,
  "integrityHash" TEXT NOT NULL,
  "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommunicationAuditLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "CommunicationAuditLog_action_timestamp_idx" ON "CommunicationAuditLog"("action", "timestamp");
CREATE INDEX IF NOT EXISTS "CommunicationAuditLog_resourceType_resourceId_timestamp_idx" ON "CommunicationAuditLog"("resourceType", "resourceId", "timestamp");
CREATE INDEX IF NOT EXISTS "CommunicationAuditLog_employeeId_timestamp_idx" ON "CommunicationAuditLog"("employeeId", "timestamp");
DO $$ BEGIN ALTER TABLE "CommunicationAuditLog" ADD CONSTRAINT "CommunicationAuditLog_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("userId") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- 17. CommunicationWebhookEvent
CREATE TABLE IF NOT EXISTS "CommunicationWebhookEvent" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "provider" TEXT NOT NULL,
  "providerEventId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "signatureVerified" BOOLEAN NOT NULL DEFAULT false,
  "processedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommunicationWebhookEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "CommunicationWebhookEvent_provider_providerEventId_key" ON "CommunicationWebhookEvent"("provider", "providerEventId");
CREATE INDEX IF NOT EXISTS "CommunicationWebhookEvent_createdAt_idx" ON "CommunicationWebhookEvent"("createdAt");
