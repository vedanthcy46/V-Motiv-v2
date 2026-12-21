import { z } from 'zod';

export const YOUTUBE_FREQUENCY_POLICIES = [
  'ONCE_AFTER_SIGNUP',
  'ALLOW_ONE_REMINDER',
  'DISABLED',
] as const;
export type YouTubeFrequencyPolicy = (typeof YOUTUBE_FREQUENCY_POLICIES)[number];

export const ONBOARDING_PROMPT_STATES = [
  'NOT_SHOWN',
  'SHOWN',
  'OPENED_CHANNEL',
  'DISMISSED',
  'REMIND_LATER',
] as const;
export type OnboardingPromptStateValue = (typeof ONBOARDING_PROMPT_STATES)[number];

const blankToNull = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? null : value);

/**
 * Validates YouTube channel handles such as `@v-motiv-26` (between 3 and 50 characters after `@`).
 */
export function isValidYouTubeHandle(value: string): boolean {
  return /^@[A-Za-z0-9._-]{3,50}$/.test(value.trim());
}

/**
 * Validates and normalizes an official YouTube channel URL.
 * Strips ephemeral share tracking parameters such as `?si=...` while preserving canonical channel path.
 * Accepts https://youtube.com/@handle, https://www.youtube.com/@handle, /channel/..., /c/..., /user/...
 */
export function normalizeYouTubeChannelUrl(rawUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password) {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (host !== 'youtube.com' && host !== 'www.youtube.com' && host !== 'm.youtube.com') {
    return null;
  }
  const cleanPath = url.pathname.replace(/\/+$/, '');
  const validPath =
    /^\/@[A-Za-z0-9._-]{3,50}$/.test(cleanPath) ||
    /^\/channel\/[A-Za-z0-9_-]{6,64}$/.test(cleanPath) ||
    /^\/c\/[A-Za-z0-9._-]{2,64}$/.test(cleanPath) ||
    /^\/user\/[A-Za-z0-9._-]{2,64}$/.test(cleanPath);
  if (!validPath) return null;
  return `https://www.youtube.com${cleanPath}`;
}

export function extractYouTubeHandleFromUrl(channelUrl: string): string | null {
  try {
    const parsed = new URL(channelUrl);
    const match = /^\/(@[A-Za-z0-9._-]{3,50})$/.exec(parsed.pathname.replace(/\/+$/, ''));
    return match ? match[1]! : null;
  } catch {
    return null;
  }
}

export const adminYouTubeConfigInput = z.object({
  channelName: z.string().trim().min(1).max(80).default('V MOTIV'),
  displayName: z.string().trim().min(1).max(120).default('Official V MOTIV YouTube channel'),
  channelHandle: z.preprocess(blankToNull, z.string().trim().max(60).nullable().optional()),
  channelUrl: z.preprocess(blankToNull, z.string().trim().max(300).nullable().optional()),
  profileVisible: z.boolean().default(true),
  onboardingVisible: z.boolean().default(true),
  invitationHeading: z.string().trim().min(2).max(100).default('Stay Connected with V MOTIV!'),
  invitationDescription: z.string().trim().min(5).max(300).default('Subscribe to our YouTube channel for useful car tips, vehicle updates, buying and selling guidance, and more.'),
  ctaLabel: z.string().trim().min(2).max(40).default('Visit Our YouTube Channel'),
  frequencyPolicy: z.enum(YOUTUBE_FREQUENCY_POLICIES).default('ONCE_AFTER_SIGNUP'),
}).strict().superRefine((val, ctx) => {
  if (val.channelHandle && !isValidYouTubeHandle(val.channelHandle)) {
    ctx.addIssue({ code: 'custom', path: ['channelHandle'], message: 'Enter a valid YouTube handle starting with @ (e.g. @v-motiv-26).' });
  }
  if (val.channelUrl && !normalizeYouTubeChannelUrl(val.channelUrl)) {
    ctx.addIssue({ code: 'custom', path: ['channelUrl'], message: 'Enter a valid https://youtube.com/... channel URL (e.g. https://www.youtube.com/@v-motiv-26).' });
  }
  if ((val.channelHandle && !val.channelUrl) || (!val.channelHandle && val.channelUrl)) {
    if (!val.channelUrl) {
      ctx.addIssue({ code: 'custom', path: ['channelUrl'], message: 'Provide the official YouTube channel URL along with the handle.' });
    }
  }
});

export type AdminYouTubeConfigInput = z.infer<typeof adminYouTubeConfigInput>;

export const onboardingYouTubeEventInput = z.object({
  event: z.enum(['SHOWN', 'OPENED_CHANNEL', 'DISMISSED', 'REMIND_LATER']),
}).strict();

export function shouldPromptYouTubeOnboarding(params: {
  config: {
    channelUrl: string | null;
    channelHandle: string | null;
    onboardingVisible: boolean;
    frequencyPolicy: string;
  };
  interaction: {
    state: OnboardingPromptStateValue;
    shownCount: number;
    remindAfterAt: Date | null;
  } | null;
  isNewSignupSession: boolean;
  now?: Date;
}): boolean {
  const { config, interaction, isNewSignupSession, now = new Date() } = params;
  if (!config.onboardingVisible || config.frequencyPolicy === 'DISABLED') return false;
  if (!config.channelUrl || !config.channelHandle) return false;

  if (!interaction) {
    // Existing users logging back in never see the new-user post-registration prompt unless they just completed onboarding.
    return isNewSignupSession;
  }

  switch (interaction.state) {
    case 'OPENED_CHANNEL':
    case 'DISMISSED':
      return false;
    case 'SHOWN':
      // Shown already in this onboarding flow without click/dismiss yet -> do not repeatedly pop up on subsequent logins.
      return isNewSignupSession && interaction.shownCount < 1;
    case 'REMIND_LATER':
      if (config.frequencyPolicy !== 'ALLOW_ONE_REMINDER') return false;
      if (interaction.shownCount >= 2) return false;
      return Boolean(interaction.remindAfterAt && interaction.remindAfterAt <= now);
    case 'NOT_SHOWN':
    default:
      return isNewSignupSession;
  }
}
