export type YouTubeFrequencyPolicy = 'ONCE_AFTER_SIGNUP' | 'ALLOW_ONE_REMINDER' | 'DISABLED';

export type YouTubeOnboardingEvent = 'SHOWN' | 'OPENED_CHANNEL' | 'DISMISSED' | 'REMIND_LATER';

export interface PublicYouTubeConfig {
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
  frequencyPolicy: YouTubeFrequencyPolicy;
  updatedAt: string | null;
}

export interface OnboardingYouTubeStatus {
  shouldShow: boolean;
  state: string;
  shownCount: number;
  channel: PublicYouTubeConfig;
}

/**
 * Only allow https:// or http:// links pointing to youtube.com or youtu.be so tampered config
 * cannot open arbitrary schemes from the mobile client.
 */
export function sanitizeYouTubeExternalUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    const allowed =
      host === 'youtube.com' ||
      host === 'www.youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'youtu.be';
    return allowed ? parsed.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Returns ordered candidate URLs to launch the V MOTIV YouTube channel:
 * first an app deep link when possible, always followed by the validated HTTPS browser URL fallback.
 */
export function youtubeLaunchUrls(channelUrl?: string | null, platformOs: string = 'android'): string[] {
  const safeHttps = sanitizeYouTubeExternalUrl(channelUrl);
  if (!safeHttps) return [];
  const urls: string[] = [];
  try {
    const parsed = new URL(safeHttps);
    const pathPart = parsed.pathname.replace(/^\/+/, '');
    if (pathPart) {
      if (platformOs === 'android') {
        urls.push(`vnd.youtube://www.youtube.com/${pathPart}`);
      } else if (platformOs === 'ios') {
        urls.push(`youtube://www.youtube.com/${pathPart}`);
      }
    }
  } catch {
    // Fallback strictly to safeHttps below.
  }
  urls.push(safeHttps);
  return urls;
}

export function canShowProfileYouTube(config: PublicYouTubeConfig | null | undefined): boolean {
  if (!config) return false;
  return Boolean(
    config.configured &&
      config.profileVisible &&
      sanitizeYouTubeExternalUrl(config.channelUrl) &&
      config.channelHandle,
  );
}

export function canShowOnboardingYouTube(status: OnboardingYouTubeStatus | null | undefined): boolean {
  if (!status || !status.shouldShow) return false;
  const c = status.channel;
  return Boolean(
    c.configured &&
      c.onboardingVisible &&
      c.frequencyPolicy !== 'DISABLED' &&
      sanitizeYouTubeExternalUrl(c.channelUrl),
  );
}
