import { Linking, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, jsonBody } from '../api';
import { withDeadline } from '../api-network';
import {
  sanitizeYouTubeExternalUrl,
  youtubeLaunchUrls,
  type OnboardingYouTubeStatus,
  type PublicYouTubeConfig,
  type YouTubeOnboardingEvent,
} from './youtube-state';

const YOUTUBE_CACHE_KEY = 'vmotiv.social.youtube.v1';
const JUST_REGISTERED_KEY = 'vmotiv.onboarding.just_registered.v1';
const LOCAL_YOUTUBE_ACTION_PREFIX = 'vmotiv.youtube.handled.v1.';

/**
 * Fallback used strictly when the network or un-updated server endpoint fails to respond.
 * Whenever the server responds 200 OK (including configured=false / profileVisible=false),
 * server/Admin configuration strictly takes precedence.
 */
export const DEFAULT_FALLBACK_YOUTUBE_CONFIG: PublicYouTubeConfig = {
  channelKey: 'youtube',
  configured: true,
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
  updatedAt: null,
};

let memoryJustRegistered = false;

/**
 * Called right after OnboardingScreen completes account setup so newly
 * registered users receive the optional YouTube channel invitation once.
 */
export async function markOnboardingJustCompleted(): Promise<void> {
  memoryJustRegistered = true;
  await AsyncStorage.setItem(JUST_REGISTERED_KEY, '1').catch(() => {});
}

export async function consumeOnboardingJustCompleted(): Promise<boolean> {
  if (memoryJustRegistered) {
    memoryJustRegistered = false;
    await AsyncStorage.removeItem(JUST_REGISTERED_KEY).catch(() => {});
    return true;
  }
  try {
    const val = await AsyncStorage.getItem(JUST_REGISTERED_KEY);
    if (val === '1') {
      await AsyncStorage.removeItem(JUST_REGISTERED_KEY).catch(() => {});
      return true;
    }
  } catch {
    // ignore storage errors
  }
  return false;
}

export async function readCachedYouTubeConfig(): Promise<PublicYouTubeConfig | null> {
  try {
    const raw = await AsyncStorage.getItem(YOUTUBE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PublicYouTubeConfig;
    return parsed?.channelKey === 'youtube' ? parsed : null;
  } catch {
    return null;
  }
}

export async function fetchPublicYouTubeConfig(): Promise<PublicYouTubeConfig | null> {
  try {
    const data = await withDeadline(
      api<PublicYouTubeConfig>('/social-links/youtube'),
      6_000,
      'YOUTUBE_CONFIG_TIMEOUT',
    );
    await AsyncStorage.setItem(YOUTUBE_CACHE_KEY, JSON.stringify(data)).catch(() => {});
    return data;
  } catch {
    const cached = await readCachedYouTubeConfig();
    return cached ?? DEFAULT_FALLBACK_YOUTUBE_CONFIG;
  }
}

async function readLocalYouTubeAction(userId?: string | null): Promise<string | null> {
  if (!userId) return null;
  try {
    return await AsyncStorage.getItem(`${LOCAL_YOUTUBE_ACTION_PREFIX}${userId}`);
  } catch {
    return null;
  }
}

async function writeLocalYouTubeAction(userId: string | null | undefined, event: YouTubeOnboardingEvent): Promise<void> {
  if (!userId) return;
  if (event === 'OPENED_CHANNEL' || event === 'DISMISSED' || event === 'REMIND_LATER') {
    await AsyncStorage.setItem(`${LOCAL_YOUTUBE_ACTION_PREFIX}${userId}`, event).catch(() => {});
  }
}

export async function fetchOnboardingYouTubeState(
  justLoggedInOrRegistered: boolean,
  userId?: string | null,
): Promise<OnboardingYouTubeStatus | null> {
  const localAction = await readLocalYouTubeAction(userId);
  try {
    const status = await withDeadline(
      api<OnboardingYouTubeStatus>(
        `/me/onboarding/youtube?justRegistered=${justLoggedInOrRegistered ? 'true' : 'false'}`,
      ),
      6_000,
      'YOUTUBE_ONBOARDING_TIMEOUT',
    );
    if (status.state === 'OPENED_CHANNEL' || status.state === 'DISMISSED') {
      return status;
    }
    if (localAction === 'OPENED_CHANNEL' || localAction === 'DISMISSED') {
      return { ...status, shouldShow: false, state: localAction };
    }
    return status;
  } catch {
    // Graceful fallback if API endpoint is unavailable or older server build is running.
    if (localAction === 'OPENED_CHANNEL' || localAction === 'DISMISSED' || localAction === 'REMIND_LATER') {
      return null;
    }
    if (!justLoggedInOrRegistered) return null;
    const channel = (await readCachedYouTubeConfig()) ?? DEFAULT_FALLBACK_YOUTUBE_CONFIG;
    return {
      shouldShow: true,
      state: 'NOT_SHOWN',
      shownCount: 0,
      channel,
    };
  }
}

export function postOnboardingYouTubeEvent(event: YouTubeOnboardingEvent, userId?: string | null): void {
  void writeLocalYouTubeAction(userId, event);
  void api('/me/onboarding/youtube/event', {
    method: 'POST',
    body: jsonBody({ event }),
  }).catch(() => {});
}

/**
 * Attempts to open the YouTube app deep link if installed and always falls back cleanly
 * to the validated official HTTPS URL in the browser.
 */
export async function openOfficialYouTubeChannel(channelUrl?: string | null): Promise<boolean> {
  const candidates = youtubeLaunchUrls(channelUrl, Platform.OS);
  if (candidates.length === 0) return false;
  const fallbackHttps = sanitizeYouTubeExternalUrl(channelUrl);

  for (const url of candidates) {
    try {
      const supported = url.startsWith('http') ? true : await Linking.canOpenURL(url).catch(() => false);
      if (supported) {
        await Linking.openURL(url);
        return true;
      }
    } catch {
      // Try next URL candidate (HTTPS fallback).
    }
  }

  if (fallbackHttps) {
    try {
      await Linking.openURL(fallbackHttps);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}
