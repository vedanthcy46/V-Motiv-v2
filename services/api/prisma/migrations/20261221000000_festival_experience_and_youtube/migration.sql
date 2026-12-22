-- App-Wide Festival Experience Engine & Brand Social / YouTube Integration (additive).

-- CreateEnum
CREATE TYPE "FestivalCampaignStatus" AS ENUM (
    'DRAFT',
    'PENDING_APPROVAL',
    'APPROVED',
    'SCHEDULED',
    'ACTIVE',
    'PAUSED',
    'EXPIRED',
    'REJECTED',
    'CANCELLED'
);

-- CreateEnum
CREATE TYPE "FestivalGreetingMode" AS ENUM (
    'FULL_SCREEN',
    'HOME_BANNER',
    'COMPACT_PROMO',
    'DECORATIONS_ONLY',
    'SCREEN_BANNER',
    'ANIMATION_ONLY'
);

-- CreateEnum
CREATE TYPE "FestivalAssetKind" AS ENUM (
    'BANNER',
    'GREETING_ARTWORK',
    'BACKGROUND_ARTWORK',
    'DECORATIVE_ICON'
);

-- CreateEnum
CREATE TYPE "OnboardingPromptState" AS ENUM (
    'NOT_SHOWN',
    'SHOWN',
    'OPENED_CHANNEL',
    'DISMISSED',
    'REMIND_LATER'
);

-- CreateTable
CREATE TABLE "FestivalCampaign" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "templateKey" TEXT NOT NULL DEFAULT 'CUSTOM',
    "description" TEXT,
    "internalReference" TEXT,
    "status" "FestivalCampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "priority" INTEGER NOT NULL DEFAULT 10,
    "targetAudience" TEXT NOT NULL DEFAULT 'ALL',
    "targetCities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "minAppVersion" TEXT,
    "maxAppVersion" TEXT,
    "rejectionReason" TEXT,
    "createdById" UUID NOT NULL,
    "updatedById" UUID,
    "submittedById" UUID,
    "submittedAt" TIMESTAMP(3),
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "publishedById" UUID,
    "publishedAt" TIMESTAMP(3),
    "pausedById" UUID,
    "pausedAt" TIMESTAMP(3),
    "cancelledById" UUID,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FestivalCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FestivalThemeConfig" (
    "id" UUID NOT NULL,
    "campaignId" UUID NOT NULL,
    "config" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FestivalThemeConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FestivalAsset" (
    "id" UUID NOT NULL,
    "campaignId" UUID NOT NULL,
    "kind" "FestivalAssetKind" NOT NULL,
    "url" TEXT NOT NULL,
    "label" TEXT,
    "mimeType" TEXT,
    "width" INTEGER,
    "height" INTEGER,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FestivalAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FestivalScreenConfig" (
    "id" UUID NOT NULL,
    "campaignId" UUID NOT NULL,
    "screenKey" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "showDecorations" BOOLEAN NOT NULL DEFAULT true,
    "showAnimations" BOOLEAN NOT NULL DEFAULT true,
    "showBanner" BOOLEAN NOT NULL DEFAULT false,
    "bannerTitle" TEXT,
    "bannerSubtitle" TEXT,
    "decorationVariant" TEXT,

    CONSTRAINT "FestivalScreenConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FestivalAuditEvent" (
    "id" UUID NOT NULL,
    "campaignId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "reason" TEXT,
    "fromStatus" TEXT,
    "toStatus" TEXT,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FestivalAuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FestivalUserInteraction" (
    "id" UUID NOT NULL,
    "campaignId" UUID NOT NULL,
    "userId" UUID,
    "deviceKey" TEXT,
    "eventType" TEXT NOT NULL,
    "screenKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FestivalUserInteraction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BrandSocialConfig" (
    "channelKey" TEXT NOT NULL DEFAULT 'youtube',
    "channelName" TEXT NOT NULL DEFAULT 'V MOTIV',
    "displayName" TEXT NOT NULL DEFAULT 'Official V MOTIV YouTube channel',
    "channelHandle" TEXT,
    "channelUrl" TEXT,
    "profileVisible" BOOLEAN NOT NULL DEFAULT true,
    "onboardingVisible" BOOLEAN NOT NULL DEFAULT true,
    "invitationHeading" TEXT NOT NULL DEFAULT 'Stay Connected with V MOTIV!',
    "invitationDescription" TEXT NOT NULL DEFAULT 'Subscribe to our YouTube channel for useful car tips, vehicle updates, buying and selling guidance, and more.',
    "ctaLabel" TEXT NOT NULL DEFAULT 'Visit Our YouTube Channel',
    "frequencyPolicy" TEXT NOT NULL DEFAULT 'ONCE_AFTER_SIGNUP',
    "publishedAt" TIMESTAMP(3),
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BrandSocialConfig_pkey" PRIMARY KEY ("channelKey")
);

-- CreateTable
CREATE TABLE "CustomerOnboardingInteraction" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "promptKey" TEXT NOT NULL DEFAULT 'youtube_subscribe',
    "state" "OnboardingPromptState" NOT NULL DEFAULT 'NOT_SHOWN',
    "shownCount" INTEGER NOT NULL DEFAULT 0,
    "lastShownAt" TIMESTAMP(3),
    "openedChannelAt" TIMESTAMP(3),
    "dismissedAt" TIMESTAMP(3),
    "remindAfterAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerOnboardingInteraction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FestivalCampaign_status_priority_startsAt_endsAt_idx" ON "FestivalCampaign"("status", "priority", "startsAt", "endsAt");
CREATE INDEX "FestivalCampaign_createdAt_idx" ON "FestivalCampaign"("createdAt");
CREATE UNIQUE INDEX "FestivalThemeConfig_campaignId_key" ON "FestivalThemeConfig"("campaignId");
CREATE INDEX "FestivalAsset_campaignId_kind_idx" ON "FestivalAsset"("campaignId", "kind");
CREATE UNIQUE INDEX "FestivalScreenConfig_campaignId_screenKey_key" ON "FestivalScreenConfig"("campaignId", "screenKey");
CREATE INDEX "FestivalAuditEvent_campaignId_createdAt_idx" ON "FestivalAuditEvent"("campaignId", "createdAt");
CREATE INDEX "FestivalUserInteraction_campaignId_eventType_createdAt_idx" ON "FestivalUserInteraction"("campaignId", "eventType", "createdAt");
CREATE INDEX "FestivalUserInteraction_campaignId_userId_idx" ON "FestivalUserInteraction"("campaignId", "userId");
CREATE INDEX "FestivalUserInteraction_campaignId_deviceKey_idx" ON "FestivalUserInteraction"("campaignId", "deviceKey");
CREATE UNIQUE INDEX "CustomerOnboardingInteraction_userId_promptKey_key" ON "CustomerOnboardingInteraction"("userId", "promptKey");
CREATE INDEX "CustomerOnboardingInteraction_promptKey_state_idx" ON "CustomerOnboardingInteraction"("promptKey", "state");

-- AddForeignKey
ALTER TABLE "FestivalThemeConfig" ADD CONSTRAINT "FestivalThemeConfig_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "FestivalCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FestivalAsset" ADD CONSTRAINT "FestivalAsset_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "FestivalCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FestivalScreenConfig" ADD CONSTRAINT "FestivalScreenConfig_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "FestivalCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FestivalAuditEvent" ADD CONSTRAINT "FestivalAuditEvent_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "FestivalCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FestivalUserInteraction" ADD CONSTRAINT "FestivalUserInteraction_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "FestivalCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FestivalUserInteraction" ADD CONSTRAINT "FestivalUserInteraction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CustomerOnboardingInteraction" ADD CONSTRAINT "CustomerOnboardingInteraction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Seed default V MOTIV official YouTube channel row (editable anytime by Admin)
INSERT INTO "BrandSocialConfig" (
    "channelKey",
    "channelName",
    "displayName",
    "channelHandle",
    "channelUrl",
    "profileVisible",
    "onboardingVisible",
    "invitationHeading",
    "invitationDescription",
    "ctaLabel",
    "frequencyPolicy",
    "publishedAt",
    "createdAt",
    "updatedAt"
) VALUES (
    'youtube',
    'V MOTIV',
    'Official V MOTIV YouTube channel',
    '@v-motiv-26',
    'https://www.youtube.com/@v-motiv-26',
    true,
    true,
    'Stay Connected with V MOTIV!',
    'Subscribe to our YouTube channel for useful car tips, vehicle updates, buying and selling guidance, and more.',
    'Visit Our YouTube Channel',
    'ONCE_AFTER_SIGNUP',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
) ON CONFLICT ("channelKey") DO NOTHING;

-- Seed RBAC permissions for Festival Campaigns & Social/YouTube management on existing databases
INSERT INTO "Permission" ("id", "key", "description")
VALUES
    (gen_random_uuid(), 'festival.manage', 'Create, configure, preview and submit festival celebration campaigns in the Operations portal.'),
    (gen_random_uuid(), 'festival.publish', 'Approve, reject, publish, pause, resume, cancel and prioritize festival celebration campaigns in Admin.'),
    (gen_random_uuid(), 'brand_social.manage', 'Configure official V MOTIV social channels and YouTube onboarding settings in Admin.')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id" FROM "Role" r CROSS JOIN "Permission" p
WHERE p."key" = 'festival.manage' AND r."key"::text IN ('SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER')
ON CONFLICT DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id" FROM "Role" r CROSS JOIN "Permission" p
WHERE p."key" IN ('festival.publish', 'brand_social.manage') AND r."key"::text IN ('SUPER_ADMIN', 'ADMIN')
ON CONFLICT DO NOTHING;
