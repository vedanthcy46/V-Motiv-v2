import { describe, expect, it } from 'vitest';
import {
  authoritativeNowMs,
  getScreenFestivalRule,
  isFestivalCampaignActive,
  safeFestivalHttpsUrl,
  screenKeyForRouteName,
  shouldDisplayFullScreenGreeting,
  type GreetingDismissalRecord,
  type PublicFestivalCampaign,
} from './festival-state';

function makeCampaign(overrides: Partial<PublicFestivalCampaign> = {}): PublicFestivalCampaign {
  return {
    id: 'fest-1',
    name: 'Diwali Festival',
    category: 'DIWALI',
    templateKey: 'DIWALI',
    priority: 100,
    startsAt: '2026-11-01T00:00:00.000Z',
    endsAt: '2026-11-10T23:59:59.000Z',
    timezone: 'Asia/Kolkata',
    targetAudience: 'ALL',
    theme: {
      lightColors: {
        primary: '#061A38',
        secondary: '#F7B503',
        accent: '#FFB703',
        backgroundTint: '#FFFBEB',
        headerBg: '#FFFFFF',
        headerText: '#061A38',
        navBg: '#FFFFFF',
        navActive: '#061A38',
        navInactive: '#64748B',
        cardBorder: '#F7B503',
        cardAccent: '#F7B503',
      },
      darkColors: {
        primary: '#0E2343',
        secondary: '#F7B503',
        accent: '#F7B503',
        backgroundTint: '#1E1B10',
        headerBg: '#0E2343',
        headerText: '#FFFFFF',
        navBg: '#0E2343',
        navActive: '#F7B503',
        navInactive: '#8FA3BF',
        cardBorder: '#F7B503',
        cardAccent: '#F7B503',
      },
      backgroundStyle: { mode: 'SOFT_TINT', tintOpacity: 0.08 },
      headerStyle: { variant: 'FESTIVE_RIBBON', badgeText: 'Happy Diwali', showPattern: true },
      bottomNavStyle: { variant: 'PILL_GLOW', glowEnabled: true },
      cardDecoration: { style: 'ACCENT_BORDER', cornerBadgeText: 'Festive' },
      animations: { enabled: true, effects: ['DIYAS', 'GLOW_PARTICLES'], density: 'MEDIUM', speed: 'NORMAL' },
      greeting: {
        mode: 'FULL_SCREEN',
        headline: 'Happy Diwali!',
        message: 'Safe journeys ahead.',
        ctaLabel: 'Explore',
        ctaActionType: 'SCREEN',
        ctaActionTarget: 'HOME',
        frequency: 'ONCE_PER_CAMPAIGN',
        trigger: 'APP_OPEN',
        dismissible: true,
        showLogo: true,
        showAnimation: true,
      },
      banner: {
        placement: 'TOP',
        title: 'Festive Season',
        subtitle: 'Book service today',
        ctaLabel: null,
        ctaActionType: 'NONE',
        ctaActionTarget: null,
      },
    },
    assets: [],
    screens: [
      {
        screenKey: 'HOME',
        enabled: true,
        showAnimations: true,
        showDecorations: true,
        showBanner: true,
        bannerTitle: null,
        bannerSubtitle: null,
      },
      {
        screenKey: 'SELL',
        enabled: false,
        showAnimations: false,
        showDecorations: false,
        showBanner: false,
        bannerTitle: null,
        bannerSubtitle: null,
      },
    ],
    ...overrides,
  };
}

describe('festival-state', () => {
  it('verifies campaign active window using authoritative server clock', () => {
    const campaign = makeCampaign();
    expect(
      isFestivalCampaignActive(campaign, '2026-11-05T12:00:00.000Z', 1_000, 2_000),
    ).toBe(true);
    expect(
      isFestivalCampaignActive(campaign, '2026-11-11T00:00:01.000Z', 1_000, 2_000),
    ).toBe(false);
    expect(authoritativeNowMs('invalid-date', 1000, 5000)).toBe(5000);
  });

  it('respects screen-level customization and disables decorations/animations on excluded screens', () => {
    const campaign = makeCampaign();
    const homeRule = getScreenFestivalRule(campaign, 'HOME');
    const sellRule = getScreenFestivalRule(campaign, 'SELL');

    expect(homeRule.enabled).toBe(true);
    expect(homeRule.showDecorations).toBe(true);
    expect(sellRule.enabled).toBe(false);
    expect(sellRule.showDecorations).toBe(false);
    expect(sellRule.showAnimations).toBe(false);
    expect(sellRule.showBanner).toBe(false);
  });

  it('displays full-screen greeting once per campaign without repeating after dismissal', () => {
    const campaign = makeCampaign();
    expect(
      shouldDisplayFullScreenGreeting({ campaign, dismissal: null, sessionShownCampaignId: null }),
    ).toBe(true);

    const dismissed: GreetingDismissalRecord = {
      campaignId: campaign.id,
      lastShownAtMs: 1_000,
      dismissed: true,
    };
    expect(
      shouldDisplayFullScreenGreeting({ campaign, dismissal: dismissed, sessionShownCampaignId: null }),
    ).toBe(false);
  });

  it('maps navigation routes safely and rejects unsafe URL schemes', () => {
    expect(screenKeyForRouteName('Explore')).toBe('BUY');
    expect(screenKeyForRouteName('ServiceHome')).toBe('SERVICE');
    expect(screenKeyForRouteName('RentalVehicleDetails')).toBe('RENTAL');
    expect(screenKeyForRouteName('Account')).toBe('PROFILE');
    expect(safeFestivalHttpsUrl('https://vmotiv.in/offers')).toBe('https://vmotiv.in/offers');
    expect(safeFestivalHttpsUrl('javascript:alert(1)')).toBeNull();
  });
});
