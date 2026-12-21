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

let memoryJustRegistered = false;

/**
 * Called right after OnboardingScreen completes account setup so only genuinely newly
 * onboarded users receive the optional YouTube channel invitation once.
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
    return readCachedYouTubeConfig();
  }
}

export async function fetchOnboardingYouTubeState(justRegistered: boolean): Promise<OnboardingYouTubeStatus | null> {
  try {
    return await withDeadline(
      api<OnboardingYouTubeStatus>(`/me/onboarding/youtube?justRegistered=${justRegistered ? 'true' : 'false'}`),
      6_000,
      'YOUTUBE_ONBOARDING_TIMEOUT',
    );
  } catch {
    return null;
  }
}

export function postOnboardingYouTubeEvent(event: YouTubeOnboardingEvent): void {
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
