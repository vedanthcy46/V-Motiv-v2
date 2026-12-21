import { describe, expect, it } from 'vitest';
import {
  canShowOnboardingYouTube,
  canShowProfileYouTube,
  sanitizeYouTubeExternalUrl,
  youtubeLaunchUrls,
  type OnboardingYouTubeStatus,
  type PublicYouTubeConfig,
} from './youtube-state';

function makeYouTubeConfig(overrides: Partial<PublicYouTubeConfig> = {}): PublicYouTubeConfig {
  return {
    channelKey: 'youtube',
    configured: true,
    channelName: 'V MOTIV',
    displayName: 'Official V MOTIV YouTube channel',
    channelHandle: '@v-motiv-26',
    channelUrl: 'https://www.youtube.com/@v-motiv-26',
    profileVisible: true,
    onboardingVisible: true,
    invitationHeading: 'Stay Connected with V MOTIV!',
    invitationDescription: 'Car tips and updates.',
    ctaLabel: 'Visit Our YouTube Channel',
    frequencyPolicy: 'ONCE_AFTER_SIGNUP',
    updatedAt: null,
    ...overrides,
  };
}

describe('youtube-state', () => {
  it('allows only youtube.com or youtu.be http(s) URLs', () => {
    expect(sanitizeYouTubeExternalUrl('https://www.youtube.com/@v-motiv-26')).toBe(
      'https://www.youtube.com/@v-motiv-26',
    );
    expect(sanitizeYouTubeExternalUrl('https://youtu.be/abc123')).toBe('https://youtu.be/abc123');
    expect(sanitizeYouTubeExternalUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeYouTubeExternalUrl('https://evil.example.com/@v-motiv-26')).toBeNull();
  });

  it('builds app deep link followed by browser HTTPS fallback', () => {
    const androidUrls = youtubeLaunchUrls('https://www.youtube.com/@v-motiv-26', 'android');
    expect(androidUrls).toEqual([
      'vnd.youtube://www.youtube.com/@v-motiv-26',
      'https://www.youtube.com/@v-motiv-26',
    ]);
    const iosUrls = youtubeLaunchUrls('https://www.youtube.com/@v-motiv-26', 'ios');
    expect(iosUrls).toEqual([
      'youtube://www.youtube.com/@v-motiv-26',
      'https://www.youtube.com/@v-motiv-26',
    ]);
  });

  it('handles unconfigured or hidden channels gracefully without crashing', () => {
    expect(canShowProfileYouTube(null)).toBe(false);
    expect(canShowProfileYouTube(makeYouTubeConfig({ configured: false }))).toBe(false);
    expect(canShowProfileYouTube(makeYouTubeConfig({ profileVisible: false }))).toBe(false);
    expect(canShowProfileYouTube(makeYouTubeConfig())).toBe(true);

    const status: OnboardingYouTubeStatus = {
      shouldShow: true,
      state: 'NOT_SHOWN',
      shownCount: 0,
      channel: makeYouTubeConfig({ frequencyPolicy: 'DISABLED' }),
    };
    expect(canShowOnboardingYouTube(status)).toBe(false);
    expect(
      canShowOnboardingYouTube({
        ...status,
        channel: makeYouTubeConfig(),
      }),
    ).toBe(true);
  });
});
