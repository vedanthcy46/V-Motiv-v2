import { createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { HttpError } from '../errors.js';
import {
  FESTIVAL_SCREEN_KEYS,
  FESTIVAL_TEMPLATES,
  computeEffectiveFestivalStatus,
  isAllowedFestivalMediaUrl,
  isValidTimezone,
  selectActiveFestivalCampaign,
  type FestivalAssetKind,
  type FestivalCampaignCreateInput,
  type FestivalCampaignUpdateInput,
  type FestivalScreenConfigItem,
  type FestivalStatus,
  type FestivalThemeConfigPayload,
} from './schema.js';

export interface FestivalAnalyticsSummary {
  greetingShown: number;
  greetingDismissed: number;
  greetingCtaClicked: number;
  bannerClicked: number;
}

export interface PublicFestivalDto {
  id: string;
  name: string;
  category: string;
  templateKey: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  priority: number;
  targetAudience: string;
  theme: FestivalThemeConfigPayload;
  assets: Array<{
    id: string;
    kind: FestivalAssetKind;
    url: string;
    label: string | null;
  }>;
  screens: FestivalScreenConfigItem[];
}

export interface ManageFestivalDto {
  id: string;
  name: string;
  category: string;
  templateKey: string;
  description: string | null;
  internalReference: string | null;
  status: FestivalStatus;
  rawStatus: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  priority: number;
  targetAudience: string;
  targetCities: string[];
  minAppVersion: string | null;
  maxAppVersion: string | null;
  rejectionReason: string | null;
  createdById: string;
  updatedById: string | null;
  submittedById: string | null;
  submittedAt: string | null;
  approvedById: string | null;
  approvedAt: string | null;
  publishedById: string | null;
  publishedAt: string | null;
  pausedById: string | null;
  pausedAt: string | null;
  cancelledById: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
  theme: FestivalThemeConfigPayload;
  assets: Array<{
    id: string;
    kind: FestivalAssetKind;
    url: string;
    label: string | null;
    mimeType: string | null;
    width: number | null;
    height: number | null;
    createdAt: string;
  }>;
  screenConfigs: FestivalScreenConfigItem[];
  analytics?: FestivalAnalyticsSummary;
  audits?: Array<{
    id: string;
    actorId: string;
    action: string;
    reason: string | null;
    fromStatus: string | null;
    toStatus: string | null;
    details: unknown;
    createdAt: string;
  }>;
}

function defaultScreenConfigs(): FestivalScreenConfigItem[] {
  return FESTIVAL_SCREEN_KEYS.map((screenKey) => ({
    screenKey,
    enabled: true,
    showDecorations: true,
    showAnimations: true,
    showBanner: screenKey === 'HOME',
    bannerTitle: null,
    bannerSubtitle: null,
    decorationVariant: null,
  }));
}

function toManageDto(
  row: any,
  now: Date = new Date(),
  analytics?: FestivalAnalyticsSummary,
): ManageFestivalDto {
  const effectiveStatus = computeEffectiveFestivalStatus(row, now);
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    templateKey: row.templateKey,
    description: row.description ?? null,
    internalReference: row.internalReference ?? null,
    status: effectiveStatus,
    rawStatus: row.status,
    startsAt: new Date(row.startsAt).toISOString(),
    endsAt: new Date(row.endsAt).toISOString(),
    timezone: row.timezone,
    priority: row.priority,
    targetAudience: row.targetAudience,
    targetCities: Array.isArray(row.targetCities) ? row.targetCities : [],
    minAppVersion: row.minAppVersion ?? null,
    maxAppVersion: row.maxAppVersion ?? null,
    rejectionReason: row.rejectionReason ?? null,
    createdById: row.createdById,
    updatedById: row.updatedById ?? null,
    submittedById: row.submittedById ?? null,
    submittedAt: row.submittedAt ? new Date(row.submittedAt).toISOString() : null,
    approvedById: row.approvedById ?? null,
    approvedAt: row.approvedAt ? new Date(row.approvedAt).toISOString() : null,
    publishedById: row.publishedById ?? null,
    publishedAt: row.publishedAt ? new Date(row.publishedAt).toISOString() : null,
    pausedById: row.pausedById ?? null,
    pausedAt: row.pausedAt ? new Date(row.pausedAt).toISOString() : null,
    cancelledById: row.cancelledById ?? null,
    cancelledAt: row.cancelledAt ? new Date(row.cancelledAt).toISOString() : null,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
    theme: (row.theme?.config ?? FESTIVAL_TEMPLATES[FESTIVAL_TEMPLATES.length - 1]!.theme) as FestivalThemeConfigPayload,
    assets: (row.assets ?? []).map((a: any) => ({
      id: a.id,
      kind: a.kind,
      url: a.url,
      label: a.label ?? null,
      mimeType: a.mimeType ?? null,
      width: a.width ?? null,
      height: a.height ?? null,
      createdAt: new Date(a.createdAt).toISOString(),
    })),
    screenConfigs: (row.screenConfigs ?? []).map((s: any) => ({
      screenKey: s.screenKey,
      enabled: Boolean(s.enabled),
      showDecorations: Boolean(s.showDecorations),
      showAnimations: Boolean(s.showAnimations),
      showBanner: Boolean(s.showBanner),
      bannerTitle: s.bannerTitle ?? null,
      bannerSubtitle: s.bannerSubtitle ?? null,
      decorationVariant: s.decorationVariant ?? null,
    })),
    ...(analytics ? { analytics } : {}),
    ...(Array.isArray(row.audits)
      ? {
          audits: row.audits.map((e: any) => ({
            id: e.id,
            actorId: e.actorId,
            action: e.action,
            reason: e.reason ?? null,
            fromStatus: e.fromStatus ?? null,
            toStatus: e.toStatus ?? null,
            details: e.details ?? null,
            createdAt: new Date(e.createdAt).toISOString(),
          })),
        }
      : {}),
  };
}

function toPublicDto(row: any): PublicFestivalDto {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    templateKey: row.templateKey,
    startsAt: new Date(row.startsAt).toISOString(),
    endsAt: new Date(row.endsAt).toISOString(),
    timezone: row.timezone,
    priority: row.priority,
    targetAudience: row.targetAudience,
    theme: (row.theme?.config ?? FESTIVAL_TEMPLATES[FESTIVAL_TEMPLATES.length - 1]!.theme) as FestivalThemeConfigPayload,
    assets: (row.assets ?? []).map((a: any) => ({
      id: a.id,
      kind: a.kind,
      url: a.url,
      label: a.label ?? null,
    })),
    screens: (row.screenConfigs ?? []).map((s: any) => ({
      screenKey: s.screenKey,
      enabled: Boolean(s.enabled),
      showDecorations: Boolean(s.showDecorations),
      showAnimations: Boolean(s.showAnimations),
      showBanner: Boolean(s.showBanner),
      bannerTitle: s.bannerTitle ?? null,
      bannerSubtitle: s.bannerSubtitle ?? null,
      decorationVariant: s.decorationVariant ?? null,
    })),
  };
}

export class FestivalStore {
  constructor(
    private readonly db: PrismaClient,
    private readonly cloudName: () => string | null = () => null,
  ) {}

  listTemplates() {
    return FESTIVAL_TEMPLATES;
  }

  private assertAllowedAssetUrls(theme: FestivalThemeConfigPayload) {
    const ctaTarget = theme.greeting?.ctaActionType === 'URL' ? theme.greeting.ctaActionTarget : null;
    if (ctaTarget && !ctaTarget.startsWith('https://')) {
      throw new HttpError(400, 'INVALID_URL', 'Greeting CTA link must start with https://');
    }
    const bannerTarget = theme.banner?.ctaActionType === 'URL' ? theme.banner.ctaActionTarget : null;
    if (bannerTarget && !bannerTarget.startsWith('https://')) {
      throw new HttpError(400, 'INVALID_URL', 'Banner CTA link must start with https://');
    }
  }

  async listCampaigns(filter: { status?: FestivalStatus } = {}, now: Date = new Date()): Promise<{ items: ManageFestivalDto[] }> {
    const rows = await this.db.festivalCampaign.findMany({
      include: { theme: true, assets: true, screenConfigs: true },
      orderBy: [{ priority: 'desc' }, { startsAt: 'desc' }, { createdAt: 'desc' }],
      take: 150,
    });
    const mapped = rows.map((row) => toManageDto(row, now));
    const items = filter.status ? mapped.filter((item) => item.status === filter.status) : mapped;
    return { items };
  }

  async getCampaignDetail(id: string, now: Date = new Date()): Promise<ManageFestivalDto> {
    const row = await this.db.festivalCampaign.findUnique({
      where: { id },
      include: {
        theme: true,
        assets: { orderBy: { createdAt: 'asc' } },
        screenConfigs: true,
        audits: { orderBy: { createdAt: 'desc' }, take: 50 },
      },
    });
    if (!row) throw new HttpError(404, 'FESTIVAL_CAMPAIGN_NOT_FOUND', 'Festival campaign not found.');

    const grouped = await this.db.festivalUserInteraction.groupBy({
      by: ['eventType'],
      where: { campaignId: id },
      _count: { _all: true },
    });

    const analytics: FestivalAnalyticsSummary = {
      greetingShown: 0,
      greetingDismissed: 0,
      greetingCtaClicked: 0,
      bannerClicked: 0,
    };
    for (const g of grouped) {
      const count = g._count._all;
      if (g.eventType === 'GREETING_SHOWN') analytics.greetingShown = count;
      else if (g.eventType === 'GREETING_DISMISSED') analytics.greetingDismissed = count;
      else if (g.eventType === 'GREETING_CTA') analytics.greetingCtaClicked = count;
      else if (g.eventType === 'BANNER_CLICKED') analytics.bannerClicked = count;
    }

    return toManageDto(row, now, analytics);
  }

  async createCampaign(actorId: string, input: FestivalCampaignCreateInput): Promise<ManageFestivalDto> {
    if (!isValidTimezone(input.timezone)) {
      throw new HttpError(400, 'INVALID_TIMEZONE', 'Enter a valid IANA timezone such as Asia/Kolkata.');
    }
    this.assertAllowedAssetUrls(input.theme);
    const screens = input.screenConfigs?.length ? input.screenConfigs : defaultScreenConfigs();

    const created = await this.db.$transaction(async (tx) => {
      const row = await tx.festivalCampaign.create({
        data: {
          name: input.name,
          category: input.category,
          templateKey: input.templateKey,
          description: input.description ?? null,
          internalReference: input.internalReference ?? null,
          status: 'DRAFT',
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          timezone: input.timezone,
          priority: input.priority,
          targetAudience: input.targetAudience,
          targetCities: input.targetCities,
          minAppVersion: input.minAppVersion ?? null,
          maxAppVersion: input.maxAppVersion ?? null,
          createdById: actorId,
          updatedById: actorId,
          theme: {
            create: { config: input.theme as never },
          },
          screenConfigs: {
            create: screens.map((s) => ({
              screenKey: s.screenKey,
              enabled: s.enabled,
              showDecorations: s.showDecorations,
              showAnimations: s.showAnimations,
              showBanner: s.showBanner,
              bannerTitle: s.bannerTitle ?? null,
              bannerSubtitle: s.bannerSubtitle ?? null,
              decorationVariant: s.decorationVariant ?? null,
            })),
          },
          audits: {
            create: {
              actorId,
              action: 'CAMPAIGN_CREATED',
              fromStatus: null,
              toStatus: 'DRAFT',
              details: { templateKey: input.templateKey, name: input.name } as never,
            },
          },
        },
        include: { theme: true, assets: true, screenConfigs: true },
      });

      await tx.auditEvent.create({
        data: {
          actorId,
          action: 'FESTIVAL_CAMPAIGN_CREATED',
          entityType: 'FestivalCampaign',
          entityId: row.id,
          details: { name: row.name, templateKey: row.templateKey } as never,
        },
      });
      return row;
    });

    return toManageDto(created);
  }

  async updateCampaign(actorId: string, id: string, patch: FestivalCampaignUpdateInput): Promise<ManageFestivalDto> {
    const current = await this.db.festivalCampaign.findUnique({
      where: { id },
      include: { theme: true, assets: true, screenConfigs: true },
    });
    if (!current) throw new HttpError(404, 'FESTIVAL_CAMPAIGN_NOT_FOUND', 'Festival campaign not found.');

    const effective = computeEffectiveFestivalStatus(current);
    if (!['DRAFT', 'REJECTED', 'PAUSED'].includes(effective)) {
      throw new HttpError(409, 'CAMPAIGN_LOCKED', 'Only Draft, Rejected, or Paused campaigns can be edited by Operations.');
    }

    if (patch.timezone && !isValidTimezone(patch.timezone)) {
      throw new HttpError(400, 'INVALID_TIMEZONE', 'Enter a valid IANA timezone such as Asia/Kolkata.');
    }
    const nextStart = patch.startsAt ?? current.startsAt;
    const nextEnd = patch.endsAt ?? current.endsAt;
    if (nextEnd <= nextStart) {
      throw new HttpError(400, 'INVALID_INPUT', 'Campaign end date/time must be after start date/time.');
    }
    if (patch.theme) {
      this.assertAllowedAssetUrls(patch.theme);
    }

    const updated = await this.db.$transaction(async (tx) => {
      if (patch.theme) {
        await tx.festivalThemeConfig.upsert({
          where: { campaignId: id },
          create: { campaignId: id, config: patch.theme as never },
          update: { config: patch.theme as never },
        });
      }

      if (patch.screenConfigs) {
        await tx.festivalScreenConfig.deleteMany({ where: { campaignId: id } });
        await tx.festivalScreenConfig.createMany({
          data: patch.screenConfigs.map((s) => ({
            campaignId: id,
            screenKey: s.screenKey,
            enabled: s.enabled,
            showDecorations: s.showDecorations,
            showAnimations: s.showAnimations,
            showBanner: s.showBanner,
            bannerTitle: s.bannerTitle ?? null,
            bannerSubtitle: s.bannerSubtitle ?? null,
            decorationVariant: s.decorationVariant ?? null,
          })),
        });
      }

      const nextStatus = current.status === 'REJECTED' ? 'DRAFT' : current.status;
      const row = await tx.festivalCampaign.update({
        where: { id },
        data: {
          ...(patch.name !== undefined ? { name: patch.name } : {}),
          ...(patch.category !== undefined ? { category: patch.category } : {}),
          ...(patch.templateKey !== undefined ? { templateKey: patch.templateKey } : {}),
          ...(patch.description !== undefined ? { description: patch.description } : {}),
          ...(patch.internalReference !== undefined ? { internalReference: patch.internalReference } : {}),
          ...(patch.startsAt !== undefined ? { startsAt: patch.startsAt } : {}),
          ...(patch.endsAt !== undefined ? { endsAt: patch.endsAt } : {}),
          ...(patch.timezone !== undefined ? { timezone: patch.timezone } : {}),
          ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
          ...(patch.targetAudience !== undefined ? { targetAudience: patch.targetAudience } : {}),
          ...(patch.targetCities !== undefined ? { targetCities: patch.targetCities } : {}),
          ...(patch.minAppVersion !== undefined ? { minAppVersion: patch.minAppVersion } : {}),
          ...(patch.maxAppVersion !== undefined ? { maxAppVersion: patch.maxAppVersion } : {}),
          status: nextStatus as never,
          updatedById: actorId,
        },
        include: { theme: true, assets: true, screenConfigs: true },
      });

      await tx.festivalAuditEvent.create({
        data: {
          campaignId: id,
          actorId,
          action: 'CAMPAIGN_UPDATED',
          fromStatus: current.status,
          toStatus: nextStatus,
          details: { fields: Object.keys(patch) } as never,
        },
      });
      await tx.auditEvent.create({
        data: {
          actorId,
          action: 'FESTIVAL_CAMPAIGN_UPDATED',
          entityType: 'FestivalCampaign',
          entityId: id,
          details: { fields: Object.keys(patch) } as never,
        },
      });
      return row;
    });

    return toManageDto(updated);
  }

  async addAsset(
    actorId: string,
    campaignId: string,
    input: { kind: FestivalAssetKind; url: string; label?: string | null; mimeType?: string | null; width?: number | null; height?: number | null },
  ) {
    const campaign = await this.db.festivalCampaign.findUnique({ where: { id: campaignId } });
    if (!campaign) throw new HttpError(404, 'FESTIVAL_CAMPAIGN_NOT_FOUND', 'Festival campaign not found.');

    if (!isAllowedFestivalMediaUrl(input.url, this.cloudName())) {
      throw new HttpError(
        400,
        'INVALID_ASSET_URL',
        'Upload a safe raster image (PNG, JPG, WebP) through the media uploader. SVG or executable files are blocked.',
      );
    }

    const asset = await this.db.$transaction(async (tx) => {
      const created = await tx.festivalAsset.create({
        data: {
          campaignId,
          kind: input.kind,
          url: input.url,
          label: input.label ?? null,
          mimeType: input.mimeType ?? null,
          width: input.width ?? null,
          height: input.height ?? null,
          createdById: actorId,
        },
      });
      await tx.festivalAuditEvent.create({
        data: {
          campaignId,
          actorId,
          action: 'ASSET_ADDED',
          details: { kind: input.kind, assetId: created.id } as never,
        },
      });
      return created;
    });

    return {
      id: asset.id,
      kind: asset.kind,
      url: asset.url,
      label: asset.label,
      mimeType: asset.mimeType,
      width: asset.width,
      height: asset.height,
      createdAt: asset.createdAt.toISOString(),
    };
  }

  async removeAsset(actorId: string, campaignId: string, assetId: string) {
    const asset = await this.db.festivalAsset.findFirst({ where: { id: assetId, campaignId } });
    if (!asset) throw new HttpError(404, 'FESTIVAL_ASSET_NOT_FOUND', 'Festival asset not found.');

    await this.db.$transaction(async (tx) => {
      await tx.festivalAsset.delete({ where: { id: assetId } });
      await tx.festivalAuditEvent.create({
        data: {
          campaignId,
          actorId,
          action: 'ASSET_REMOVED',
          details: { assetId, kind: asset.kind } as never,
        },
      });
    });

    return { deleted: true };
  }

  async submitForApproval(actorId: string, id: string): Promise<ManageFestivalDto> {
    const current = await this.db.festivalCampaign.findUnique({
      where: { id },
      include: { theme: true, assets: true, screenConfigs: true },
    });
    if (!current) throw new HttpError(404, 'FESTIVAL_CAMPAIGN_NOT_FOUND', 'Festival campaign not found.');
    if (!['DRAFT', 'REJECTED'].includes(current.status)) {
      throw new HttpError(409, 'INVALID_CAMPAIGN_TRANSITION', 'Only Draft or Rejected campaigns can be submitted for Admin approval.');
    }

    const updated = await this.db.$transaction(async (tx) => {
      const row = await tx.festivalCampaign.update({
        where: { id },
        data: {
          status: 'PENDING_APPROVAL',
          submittedById: actorId,
          submittedAt: new Date(),
          rejectionReason: null,
          updatedById: actorId,
        },
        include: { theme: true, assets: true, screenConfigs: true },
      });
      await tx.festivalAuditEvent.create({
        data: {
          campaignId: id,
          actorId,
          action: 'CAMPAIGN_SUBMITTED',
          fromStatus: current.status,
          toStatus: 'PENDING_APPROVAL',
        },
      });
      await tx.auditEvent.create({
        data: {
          actorId,
          action: 'FESTIVAL_CAMPAIGN_SUBMITTED',
          entityType: 'FestivalCampaign',
          entityId: id,
          details: { name: row.name } as never,
        },
      });
      return row;
    });

    return toManageDto(updated);
  }

  async deleteDraft(actorId: string, id: string) {
    const current = await this.db.festivalCampaign.findUnique({ where: { id } });
    if (!current) throw new HttpError(404, 'FESTIVAL_CAMPAIGN_NOT_FOUND', 'Festival campaign not found.');
    if (!['DRAFT', 'REJECTED', 'CANCELLED'].includes(current.status)) {
      throw new HttpError(409, 'CANNOT_DELETE_CAMPAIGN', 'Only Draft, Rejected, or Cancelled campaigns can be deleted.');
    }

    await this.db.$transaction(async (tx) => {
      await tx.festivalCampaign.delete({ where: { id } });
      await tx.auditEvent.create({
        data: {
          actorId,
          action: 'FESTIVAL_CAMPAIGN_DELETED',
          entityType: 'FestivalCampaign',
          entityId: id,
          details: { name: current.name, status: current.status } as never,
        },
      });
    });

    return { deleted: true };
  }

  // ---------------------------------------------------------------------------
  // Admin Approval & Publishing Controls
  // ---------------------------------------------------------------------------

  async approveCampaign(actorId: string, id: string, reason?: string): Promise<ManageFestivalDto> {
    const current = await this.db.festivalCampaign.findUnique({ where: { id } });
    if (!current) throw new HttpError(404, 'FESTIVAL_CAMPAIGN_NOT_FOUND', 'Festival campaign not found.');
    if (current.status !== 'PENDING_APPROVAL') {
      throw new HttpError(409, 'INVALID_CAMPAIGN_TRANSITION', 'Campaign must be pending approval before it can be approved.');
    }

    const updated = await this.db.$transaction(async (tx) => {
      const row = await tx.festivalCampaign.update({
        where: { id },
        data: {
          status: 'APPROVED',
          approvedById: actorId,
          approvedAt: new Date(),
          rejectionReason: null,
          updatedById: actorId,
        },
        include: { theme: true, assets: true, screenConfigs: true },
      });
      await tx.festivalAuditEvent.create({
        data: {
          campaignId: id,
          actorId,
          action: 'CAMPAIGN_APPROVED',
          reason: reason ?? null,
          fromStatus: current.status,
          toStatus: 'APPROVED',
        },
      });
      await tx.auditEvent.create({
        data: {
          actorId,
          action: 'FESTIVAL_CAMPAIGN_APPROVED',
          entityType: 'FestivalCampaign',
          entityId: id,
          details: { name: row.name, reason: reason ?? null } as never,
        },
      });
      return row;
    });

    return toManageDto(updated);
  }

  async rejectCampaign(actorId: string, id: string, reason: string): Promise<ManageFestivalDto> {
    const current = await this.db.festivalCampaign.findUnique({ where: { id } });
    if (!current) throw new HttpError(404, 'FESTIVAL_CAMPAIGN_NOT_FOUND', 'Festival campaign not found.');
    if (!['PENDING_APPROVAL', 'APPROVED'].includes(current.status)) {
      throw new HttpError(409, 'INVALID_CAMPAIGN_TRANSITION', 'Only submitted or un-published approved campaigns can be rejected.');
    }

    const updated = await this.db.$transaction(async (tx) => {
      const row = await tx.festivalCampaign.update({
        where: { id },
        data: {
          status: 'REJECTED',
          rejectionReason: reason,
          updatedById: actorId,
        },
        include: { theme: true, assets: true, screenConfigs: true },
      });
      await tx.festivalAuditEvent.create({
        data: {
          campaignId: id,
          actorId,
          action: 'CAMPAIGN_REJECTED',
          reason,
          fromStatus: current.status,
          toStatus: 'REJECTED',
        },
      });
      await tx.auditEvent.create({
        data: {
          actorId,
          action: 'FESTIVAL_CAMPAIGN_REJECTED',
          entityType: 'FestivalCampaign',
          entityId: id,
          details: { name: row.name, reason } as never,
        },
      });
      return row;
    });

    return toManageDto(updated);
  }

  async publishCampaign(actorId: string, id: string, now: Date = new Date()): Promise<ManageFestivalDto> {
    const current = await this.db.festivalCampaign.findUnique({ where: { id } });
    if (!current) throw new HttpError(404, 'FESTIVAL_CAMPAIGN_NOT_FOUND', 'Festival campaign not found.');
    if (!['APPROVED', 'PENDING_APPROVAL'].includes(current.status)) {
      throw new HttpError(409, 'APPROVAL_REQUIRED', 'Only Admin-approved campaigns can be published.');
    }
    if (new Date(current.endsAt) <= now) {
      throw new HttpError(409, 'CAMPAIGN_ALREADY_ENDED', 'Cannot publish a campaign whose end date/time is already in the past.');
    }

    const targetStatus = new Date(current.startsAt) > now ? 'SCHEDULED' : 'ACTIVE';
    const approvedAt = current.approvedAt ?? now;
    const approvedById = current.approvedById ?? actorId;

    const updated = await this.db.$transaction(async (tx) => {
      const row = await tx.festivalCampaign.update({
        where: { id },
        data: {
          status: targetStatus as never,
          approvedAt,
          approvedById,
          publishedAt: now,
          publishedById: actorId,
          pausedAt: null,
          pausedById: null,
          updatedById: actorId,
        },
        include: { theme: true, assets: true, screenConfigs: true },
      });
      await tx.festivalAuditEvent.create({
        data: {
          campaignId: id,
          actorId,
          action: 'CAMPAIGN_PUBLISHED',
          fromStatus: current.status,
          toStatus: targetStatus,
        },
      });
      await tx.auditEvent.create({
        data: {
          actorId,
          action: 'FESTIVAL_CAMPAIGN_PUBLISHED',
          entityType: 'FestivalCampaign',
          entityId: id,
          details: { name: row.name, status: targetStatus } as never,
        },
      });
      return row;
    });

    return toManageDto(updated, now);
  }

  async pauseCampaign(actorId: string, id: string, reason?: string): Promise<ManageFestivalDto> {
    const current = await this.db.festivalCampaign.findUnique({ where: { id } });
    if (!current) throw new HttpError(404, 'FESTIVAL_CAMPAIGN_NOT_FOUND', 'Festival campaign not found.');
    const effective = computeEffectiveFestivalStatus(current);
    if (!['ACTIVE', 'SCHEDULED'].includes(effective)) {
      throw new HttpError(409, 'INVALID_CAMPAIGN_TRANSITION', 'Only Active or Scheduled campaigns can be paused.');
    }

    const updated = await this.db.$transaction(async (tx) => {
      const row = await tx.festivalCampaign.update({
        where: { id },
        data: {
          status: 'PAUSED',
          pausedById: actorId,
          pausedAt: new Date(),
          updatedById: actorId,
        },
        include: { theme: true, assets: true, screenConfigs: true },
      });
      await tx.festivalAuditEvent.create({
        data: {
          campaignId: id,
          actorId,
          action: 'CAMPAIGN_PAUSED',
          reason: reason ?? null,
          fromStatus: effective,
          toStatus: 'PAUSED',
        },
      });
      await tx.auditEvent.create({
        data: {
          actorId,
          action: 'FESTIVAL_CAMPAIGN_PAUSED',
          entityType: 'FestivalCampaign',
          entityId: id,
          details: { name: row.name, reason: reason ?? null } as never,
        },
      });
      return row;
    });

    return toManageDto(updated);
  }

  async resumeCampaign(actorId: string, id: string, now: Date = new Date()): Promise<ManageFestivalDto> {
    const current = await this.db.festivalCampaign.findUnique({ where: { id } });
    if (!current) throw new HttpError(404, 'FESTIVAL_CAMPAIGN_NOT_FOUND', 'Festival campaign not found.');
    if (current.status !== 'PAUSED') {
      throw new HttpError(409, 'INVALID_CAMPAIGN_TRANSITION', 'Only Paused campaigns can be resumed.');
    }
    if (new Date(current.endsAt) <= now) {
      throw new HttpError(409, 'CAMPAIGN_ALREADY_ENDED', 'Cannot resume a campaign that has already expired.');
    }

    const targetStatus = new Date(current.startsAt) > now ? 'SCHEDULED' : 'ACTIVE';
    const updated = await this.db.$transaction(async (tx) => {
      const row = await tx.festivalCampaign.update({
        where: { id },
        data: {
          status: targetStatus as never,
          publishedAt: current.publishedAt ?? now,
          publishedById: current.publishedById ?? actorId,
          pausedAt: null,
          pausedById: null,
          updatedById: actorId,
        },
        include: { theme: true, assets: true, screenConfigs: true },
      });
      await tx.festivalAuditEvent.create({
        data: {
          campaignId: id,
          actorId,
          action: 'CAMPAIGN_RESUMED',
          fromStatus: 'PAUSED',
          toStatus: targetStatus,
        },
      });
      await tx.auditEvent.create({
        data: {
          actorId,
          action: 'FESTIVAL_CAMPAIGN_RESUMED',
          entityType: 'FestivalCampaign',
          entityId: id,
          details: { name: row.name, status: targetStatus } as never,
        },
      });
      return row;
    });

    return toManageDto(updated, now);
  }

  async cancelCampaign(actorId: string, id: string, reason?: string): Promise<ManageFestivalDto> {
    const current = await this.db.festivalCampaign.findUnique({ where: { id } });
    if (!current) throw new HttpError(404, 'FESTIVAL_CAMPAIGN_NOT_FOUND', 'Festival campaign not found.');
    if (current.status === 'CANCELLED') {
      throw new HttpError(409, 'ALREADY_CANCELLED', 'Campaign is already cancelled.');
    }

    const updated = await this.db.$transaction(async (tx) => {
      const row = await tx.festivalCampaign.update({
        where: { id },
        data: {
          status: 'CANCELLED',
          cancelledById: actorId,
          cancelledAt: new Date(),
          updatedById: actorId,
        },
        include: { theme: true, assets: true, screenConfigs: true },
      });
      await tx.festivalAuditEvent.create({
        data: {
          campaignId: id,
          actorId,
          action: 'CAMPAIGN_CANCELLED',
          reason: reason ?? null,
          fromStatus: current.status,
          toStatus: 'CANCELLED',
        },
      });
      await tx.auditEvent.create({
        data: {
          actorId,
          action: 'FESTIVAL_CAMPAIGN_CANCELLED',
          entityType: 'FestivalCampaign',
          entityId: id,
          details: { name: row.name, reason: reason ?? null } as never,
        },
      });
      return row;
    });

    return toManageDto(updated);
  }

  async updatePriority(actorId: string, id: string, priority: number, reason: string): Promise<ManageFestivalDto> {
    const current = await this.db.festivalCampaign.findUnique({ where: { id } });
    if (!current) throw new HttpError(404, 'FESTIVAL_CAMPAIGN_NOT_FOUND', 'Festival campaign not found.');

    const updated = await this.db.$transaction(async (tx) => {
      const row = await tx.festivalCampaign.update({
        where: { id },
        data: { priority, updatedById: actorId },
        include: { theme: true, assets: true, screenConfigs: true },
      });
      await tx.festivalAuditEvent.create({
        data: {
          campaignId: id,
          actorId,
          action: 'PRIORITY_UPDATED',
          reason,
          details: { fromPriority: current.priority, toPriority: priority } as never,
        },
      });
      await tx.auditEvent.create({
        data: {
          actorId,
          action: 'FESTIVAL_PRIORITY_UPDATED',
          entityType: 'FestivalCampaign',
          entityId: id,
          details: { fromPriority: current.priority, toPriority: priority, reason } as never,
        },
      });
      return row;
    });

    return toManageDto(updated);
  }

  // ---------------------------------------------------------------------------
  // Public / Customer App Endpoints
  // ---------------------------------------------------------------------------

  async getActiveForClient(
    params: {
      city?: string | null;
      appVersion?: string | null;
      isSignedIn?: boolean;
      isNewUser?: boolean;
    },
    now: Date = new Date(),
  ): Promise<{ serverNow: string; activeCampaign: PublicFestivalDto | null; etag: string }> {
    let rows: any[] = [];
    try {
      rows = await this.db.festivalCampaign.findMany({
        where: {
          status: { in: ['APPROVED', 'SCHEDULED', 'ACTIVE'] },
          approvedAt: { not: null },
          publishedAt: { not: null },
          startsAt: { lte: now },
          endsAt: { gt: now },
        },
        include: { theme: true, assets: true, screenConfigs: true },
        orderBy: [{ priority: 'desc' }, { publishedAt: 'desc' }],
        take: 25,
      });
    } catch {
      // Before migration is applied, fall back cleanly to normal V MOTIV app appearance.
      rows = [];
    }

    const winner = selectActiveFestivalCampaign(rows, {
      now,
      city: params.city,
      appVersion: params.appVersion,
      isSignedIn: params.isSignedIn,
      isNewUser: params.isNewUser,
    });

    const activeCampaign = winner ? toPublicDto(winner) : null;
    const etag = `W/"fest-${createHash('sha1').update(JSON.stringify(activeCampaign)).digest('hex').slice(0, 16)}"`;

    return {
      serverNow: now.toISOString(),
      activeCampaign,
      etag,
    };
  }

  async recordInteraction(params: {
    campaignId: string;
    eventType: 'GREETING_SHOWN' | 'GREETING_DISMISSED' | 'GREETING_CTA' | 'BANNER_CLICKED';
    screenKey?: string;
    userId?: string | null;
    deviceKey?: string | null;
  }) {
    try {
      const exists = await this.db.festivalCampaign.findUnique({
        where: { id: params.campaignId },
        select: { id: true },
      });
      if (!exists) return { recorded: false };

      await this.db.festivalUserInteraction.create({
        data: {
          campaignId: params.campaignId,
          userId: params.userId ?? null,
          deviceKey: params.deviceKey ?? null,
          eventType: params.eventType,
          screenKey: params.screenKey ?? null,
        },
      });
      return { recorded: true };
    } catch {
      return { recorded: false };
    }
  }
}
