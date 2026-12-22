import type { PrismaClient } from '@prisma/client';
import { HttpError } from '../errors.js';
import {
  extractYouTubeHandleFromUrl,
  normalizeYouTubeChannelUrl,
  shouldPromptYouTubeOnboarding,
  type AdminYouTubeConfigInput,
  type OnboardingPromptStateValue,
} from './schema.js';

export interface PublicYouTubeConfigDto {
  channelKey: 'youtube';
  configured: boolean;
  channelName: string;
  displayName: string;
  channelHandle: string | null;
  channelUrl: string | null;
  profileVisible: boolean;
  onboardingVisible: boolean;
  invitationHeading: string;
  invitationDescription: string;
  ctaLabel: string;
  frequencyPolicy: string;
  updatedAt: string | null;
}

export interface AdminYouTubeConfigDto extends PublicYouTubeConfigDto {
  publishedAt: string | null;
  updatedById: string | null;
  stats: {
    shown: number;
    openedChannel: number;
    dismissed: number;
    remindLater: number;
  };
}

interface SocialConfigRow {
  channelKey: string;
  channelName: string;
  displayName: string;
  channelHandle: string | null;
  channelUrl: string | null;
  profileVisible: boolean;
  onboardingVisible: boolean;
  invitationHeading: string;
  invitationDescription: string;
  ctaLabel: string;
  frequencyPolicy: string;
  publishedAt: Date | null;
  updatedById: string | null;
  updatedAt: Date | null;
}

const DEFAULT_YOUTUBE_ROW: SocialConfigRow = {
  channelKey: 'youtube',
  channelName: 'V MOTIV',
  displayName: 'Official V MOTIV YouTube channel',
  channelHandle: '@v-motiv-26',
  channelUrl: 'https://www.youtube.com/@v-motiv-26',
  profileVisible: true,
  onboardingVisible: true,
  invitationHeading: 'Stay Connected with V MOTIV!',
  invitationDescription:
    'Subscribe to our YouTube channel for useful car tips, vehicle updates, buying and selling guidance, and more.',
  ctaLabel: 'Visit Our YouTube Channel',
  frequencyPolicy: 'ONCE_AFTER_SIGNUP',
  publishedAt: null,
  updatedById: null,
  updatedAt: null,
};

function toPublicDto(row: SocialConfigRow): PublicYouTubeConfigDto {
  const configured = Boolean(row.channelUrl && row.channelHandle);
  return {
    channelKey: 'youtube',
    configured,
    channelName: row.channelName,
    displayName: row.displayName,
    channelHandle: row.channelHandle ?? null,
    channelUrl: row.channelUrl ?? null,
    profileVisible: Boolean(row.profileVisible),
    onboardingVisible: Boolean(row.onboardingVisible),
    invitationHeading: row.invitationHeading,
    invitationDescription: row.invitationDescription,
    ctaLabel: row.ctaLabel,
    frequencyPolicy: row.frequencyPolicy,
    updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
  };
}

export class BrandSocialStore {
  constructor(private readonly db: PrismaClient) {}

  private async readOrDefaultRow() {
    try {
      const existing = await this.db.brandSocialConfig.findUnique({
        where: { channelKey: 'youtube' },
      });
      return existing ?? DEFAULT_YOUTUBE_ROW;
    } catch {
      return DEFAULT_YOUTUBE_ROW;
    }
  }

  async getPublicYouTubeConfig(): Promise<PublicYouTubeConfigDto> {
    const row = await this.readOrDefaultRow();
    return toPublicDto(row);
  }

  async getAdminYouTubeConfig(): Promise<AdminYouTubeConfigDto> {
    const row = await this.readOrDefaultRow();
    let stats = { shown: 0, openedChannel: 0, dismissed: 0, remindLater: 0 };
    try {
      const counts = await this.db.customerOnboardingInteraction.groupBy({
        by: ['state'],
        where: { promptKey: 'youtube_subscribe' },
        _count: { _all: true },
      });
      for (const c of counts) {
        if (c.state === 'SHOWN') stats.shown += c._count._all;
        else if (c.state === 'OPENED_CHANNEL') stats.openedChannel += c._count._all;
        else if (c.state === 'DISMISSED') stats.dismissed += c._count._all;
        else if (c.state === 'REMIND_LATER') stats.remindLater += c._count._all;
      }
    } catch {
      // ignore if table not yet migrated
    }

    return {
      ...toPublicDto(row),
      publishedAt: row.publishedAt ? new Date(row.publishedAt).toISOString() : null,
      updatedById: row.updatedById ?? null,
      stats,
    };
  }

  async saveYouTubeConfig(actorId: string, input: AdminYouTubeConfigInput): Promise<AdminYouTubeConfigDto> {
    const normalizedUrl = input.channelUrl ? normalizeYouTubeChannelUrl(input.channelUrl) : null;
    if (input.channelUrl && !normalizedUrl) {
      throw new HttpError(400, 'INVALID_YOUTUBE_URL', 'Provide a valid https://youtube.com/... URL.');
    }

    const derivedHandle = input.channelHandle?.trim() || (normalizedUrl ? extractYouTubeHandleFromUrl(normalizedUrl) : null);
    const now = new Date();

    await this.db.$transaction(async (tx) => {
      await tx.brandSocialConfig.upsert({
        where: { channelKey: 'youtube' },
        create: {
          channelKey: 'youtube',
          channelName: input.channelName,
          displayName: input.displayName,
          channelHandle: derivedHandle,
          channelUrl: normalizedUrl,
          profileVisible: input.profileVisible,
          onboardingVisible: input.onboardingVisible,
          invitationHeading: input.invitationHeading,
          invitationDescription: input.invitationDescription,
          ctaLabel: input.ctaLabel,
          frequencyPolicy: input.frequencyPolicy,
          publishedAt: normalizedUrl ? now : null,
          updatedById: actorId,
        },
        update: {
          channelName: input.channelName,
          displayName: input.displayName,
          channelHandle: derivedHandle,
          channelUrl: normalizedUrl,
          profileVisible: input.profileVisible,
          onboardingVisible: input.onboardingVisible,
          invitationHeading: input.invitationHeading,
          invitationDescription: input.invitationDescription,
          ctaLabel: input.ctaLabel,
          frequencyPolicy: input.frequencyPolicy,
          publishedAt: normalizedUrl ? now : null,
          updatedById: actorId,
        },
      });

      await tx.auditEvent.create({
        data: {
          actorId,
          action: 'BRAND_SOCIAL_YOUTUBE_UPDATED',
          entityType: 'BrandSocialConfig',
          entityId: 'youtube',
          details: {
            channelHandle: derivedHandle,
            channelUrl: normalizedUrl,
            profileVisible: input.profileVisible,
            onboardingVisible: input.onboardingVisible,
            frequencyPolicy: input.frequencyPolicy,
          } as never,
        },
      });
    });

    return this.getAdminYouTubeConfig();
  }

  async getCustomerYouTubeOnboarding(params: { uid: string; isNewSignupSession: boolean }, now: Date = new Date()) {
    const config = await this.readOrDefaultRow();
    const publicConfig = toPublicDto(config);
    const user = await this.db.user.findUnique({
      where: { firebaseUid: params.uid },
      select: { id: true },
    });
    if (!user) throw new HttpError(404, 'USER_NOT_FOUND', 'Customer account not found.');

    let interaction: {
      state: OnboardingPromptStateValue;
      shownCount: number;
      remindAfterAt: Date | null;
      openedChannelAt: Date | null;
      dismissedAt: Date | null;
    } | null = null;

    try {
      const row = await this.db.customerOnboardingInteraction.findUnique({
        where: { userId_promptKey: { userId: user.id, promptKey: 'youtube_subscribe' } },
      });
      if (row) {
        interaction = {
          state: row.state as OnboardingPromptStateValue,
          shownCount: row.shownCount,
          remindAfterAt: row.remindAfterAt,
          openedChannelAt: row.openedChannelAt,
          dismissedAt: row.dismissedAt,
        };
      }
    } catch {
      interaction = null;
    }

    const shouldShow = shouldPromptYouTubeOnboarding({
      config: {
        channelUrl: publicConfig.channelUrl,
        channelHandle: publicConfig.channelHandle,
        onboardingVisible: publicConfig.onboardingVisible,
        frequencyPolicy: publicConfig.frequencyPolicy,
      },
      interaction,
      isNewSignupSession: params.isNewSignupSession,
      now,
    });

    return {
      shouldShow,
      state: interaction?.state ?? 'NOT_SHOWN',
      shownCount: interaction?.shownCount ?? 0,
      channel: publicConfig,
    };
  }

  async recordCustomerYouTubeEvent(
    uid: string,
    event: 'SHOWN' | 'OPENED_CHANNEL' | 'DISMISSED' | 'REMIND_LATER',
    now: Date = new Date(),
  ) {
    let userId: string | null = null;
    try {
      const user = await this.db.user.findUnique({
        where: { firebaseUid: uid },
        select: { id: true },
      });
      if (!user) throw new HttpError(404, 'USER_NOT_FOUND', 'Customer account not found.');
      userId = user.id;
    } catch (err) {
      if (err instanceof HttpError) throw err;
      return {
        state: event,
        shownCount: event === 'SHOWN' ? 1 : 0,
        openedChannelAt: event === 'OPENED_CHANNEL' ? now.toISOString() : null,
        dismissedAt: event === 'DISMISSED' ? now.toISOString() : null,
      };
    }

    try {
      const existing = await this.db.customerOnboardingInteraction.findUnique({
        where: { userId_promptKey: { userId, promptKey: 'youtube_subscribe' } },
      });

      const remindAfterAt =
        event === 'REMIND_LATER' ? new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000) : null;

      // Never downgrade a terminal OPENED_CHANNEL or DISMISSED state back to SHOWN.
      const keepTerminalState =
        event === 'SHOWN' && (existing?.state === 'OPENED_CHANNEL' || existing?.state === 'DISMISSED');

      const nextState: OnboardingPromptStateValue = keepTerminalState
        ? (existing!.state as OnboardingPromptStateValue)
        : event;

      const updated = await this.db.customerOnboardingInteraction.upsert({
        where: { userId_promptKey: { userId, promptKey: 'youtube_subscribe' } },
        create: {
          userId,
          promptKey: 'youtube_subscribe',
          state: nextState as never,
          shownCount: event === 'SHOWN' ? 1 : 0,
          lastShownAt: event === 'SHOWN' ? now : null,
          openedChannelAt: event === 'OPENED_CHANNEL' ? now : null,
          dismissedAt: event === 'DISMISSED' ? now : null,
          remindAfterAt,
        },
        update: {
          state: nextState as never,
          ...(event === 'SHOWN'
            ? { shownCount: { increment: 1 }, lastShownAt: now }
            : {}),
          ...(event === 'OPENED_CHANNEL' ? { openedChannelAt: now } : {}),
          ...(event === 'DISMISSED' ? { dismissedAt: now } : {}),
          ...(event === 'REMIND_LATER' ? { remindAfterAt } : {}),
        },
      });

      return {
        state: updated.state,
        shownCount: updated.shownCount,
        openedChannelAt: updated.openedChannelAt?.toISOString() ?? null,
        dismissedAt: updated.dismissedAt?.toISOString() ?? null,
      };
    } catch {
      return {
        state: event,
        shownCount: event === 'SHOWN' ? 1 : 0,
        openedChannelAt: event === 'OPENED_CHANNEL' ? now.toISOString() : null,
        dismissedAt: event === 'DISMISSED' ? now.toISOString() : null,
      };
    }
  }
}
