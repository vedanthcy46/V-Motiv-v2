export type FestivalScreenKey =
  | 'HOME'
  | 'BUY'
  | 'SELL'
  | 'SERVICE'
  | 'RENTAL'
  | 'SCRAP'
  | 'GARAGE'
  | 'ACTIVITY'
  | 'PROFILE'
  | 'ACCOUNT_SETTINGS'
  | 'VEHICLE_DETAILS';

export type FestivalAnimationEffect =
  | 'SNOWFLAKES'
  | 'GIFT_BOXES'
  | 'STARS'
  | 'DIYAS'
  | 'GLOW_PARTICLES'
  | 'LIGHTS'
  | 'CONFETTI'
  | 'FLOWERS'
  | 'MANGO_LEAVES'
  | 'TRICOLOUR_RIBBONS'
  | 'CUSTOM_ASSET';

export type FestivalGreetingMode =
  | 'FULL_SCREEN'
  | 'HOME_BANNER'
  | 'COMPACT_PROMO'
  | 'DECORATIONS_ONLY'
  | 'SCREEN_BANNER'
  | 'ANIMATION_ONLY';

export interface FestivalPalette {
  primary: string;
  secondary: string;
  accent: string;
  backgroundTint: string;
  headerBg: string;
  headerText: string;
  navBg: string;
  navActive: string;
  navInactive: string;
  cardBorder: string;
  cardAccent: string;
}

export interface FestivalScreenRule {
  screenKey: FestivalScreenKey;
  enabled: boolean;
  showDecorations: boolean;
  showAnimations: boolean;
  showBanner: boolean;
  bannerTitle?: string | null;
  bannerSubtitle?: string | null;
  decorationVariant?: string | null;
}

export interface PublicFestivalCampaign {
  id: string;
  name: string;
  category: string;
  templateKey: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  priority: number;
  targetAudience: string;
  theme: {
    lightColors: FestivalPalette;
    darkColors: FestivalPalette;
    headerStyle: {
      variant: 'STANDARD' | 'FESTIVE_RIBBON' | 'GARLAND' | 'TRICOLOUR_ACCENT' | 'GLOW_BORDER';
      badgeText: string | null;
      showPattern: boolean;
    };
    bottomNavStyle: {
      variant: 'PILL_GLOW' | 'ACCENT_BORDER' | 'FESTIVE_SURFACE';
      glowEnabled: boolean;
    };
    cardDecoration: {
      style: 'NONE' | 'CORNER_BADGE' | 'ACCENT_BORDER' | 'SUBTLE_WASH';
      cornerBadgeText: string | null;
    };
    backgroundStyle: {
      mode: 'NONE' | 'SOFT_TINT' | 'ARTWORK_OVERLAY';
      tintOpacity: number;
    };
    animations: {
      enabled: boolean;
      effects: FestivalAnimationEffect[];
      speed: 'SLOW' | 'NORMAL' | 'LIVELY';
      density: 'LOW' | 'MEDIUM' | 'HIGH';
    };
    greeting: {
      mode: FestivalGreetingMode;
      headline: string;
      message: string;
      ctaLabel: string | null;
      ctaActionType: 'NONE' | 'SCREEN' | 'URL';
      ctaActionTarget: string | null;
      frequency: 'ONCE_PER_CAMPAIGN' | 'ONCE_PER_DAY' | 'EVERY_SESSION';
      trigger: 'APP_OPEN' | 'HOME_FOCUS';
      dismissible: boolean;
      showLogo: boolean;
      showAnimation: boolean;
    };
    banner: {
      placement: 'TOP' | 'BELOW_HERO' | 'FLOATING_STRIP';
      title: string | null;
      subtitle: string | null;
      ctaLabel: string | null;
      ctaActionType: 'NONE' | 'SCREEN' | 'URL';
      ctaActionTarget: string | null;
    };
  };
  assets: Array<{
    id: string;
    kind: 'BANNER' | 'GREETING_ARTWORK' | 'BACKGROUND_ARTWORK' | 'DECORATIVE_ICON';
    url: string;
    label: string | null;
  }>;
  screens: FestivalScreenRule[];
}

export interface GreetingDismissalRecord {
  campaignId: string;
  lastShownAtMs: number;
  dismissed: boolean;
}

const ROUTE_TO_SCREEN_KEY: Record<string, FestivalScreenKey> = {
  Home: 'HOME',
  Explore: 'BUY',
  Garage: 'GARAGE',
  MyGarage: 'GARAGE',
  Activity: 'ACTIVITY',
  Account: 'PROFILE',
  Sell: 'SELL',
  SellingRequestDetails: 'SELL',
  ServiceHome: 'SERVICE',
  ServiceRequestDetails: 'SERVICE',
  RentalHome: 'RENTAL',
  RentalSearchResults: 'RENTAL',
  RentalVehicleDetails: 'RENTAL',
  RentalCheckout: 'RENTAL',
  RentalBookingDetails: 'RENTAL',
  ScrapRequest: 'SCRAP',
  Vehicle: 'VEHICLE_DETAILS',
  VehicleGallery: 'VEHICLE_DETAILS',
  InspectionHighlights: 'VEHICLE_DETAILS',
  TestDrive: 'VEHICLE_DETAILS',
  TestDriveDetails: 'VEHICLE_DETAILS',
  PurchaseEnquiry: 'VEHICLE_DETAILS',
  PurchaseEnquiryDetails: 'VEHICLE_DETAILS',
  Quotation: 'VEHICLE_DETAILS',
  ProfileEditor: 'ACCOUNT_SETTINGS',
  MarketingPreferences: 'ACCOUNT_SETTINGS',
  PrivacySettings: 'ACCOUNT_SETTINGS',
  Addresses: 'ACCOUNT_SETTINGS',
  CitySelection: 'ACCOUNT_SETTINGS',
  Wishlist: 'ACCOUNT_SETTINGS',
  Faq: 'ACCOUNT_SETTINGS',
  Support: 'ACCOUNT_SETTINGS',
  SupportCaseDetails: 'ACCOUNT_SETTINGS',
};

export function screenKeyForRouteName(routeName?: string | null): FestivalScreenKey {
  if (!routeName) return 'HOME';
  return ROUTE_TO_SCREEN_KEY[routeName] ?? 'HOME';
}

/**
 * Estimates authoritative server time using serverNow captured at fetch time plus elapsed monotonic delta.
 * Guards against negative device clock shifts or expired cached payloads.
 */
export function authoritativeNowMs(serverNowIso: string, fetchedAtMs: number, localNowMs: number): number {
  const serverMs = new Date(serverNowIso).getTime();
  if (!Number.isFinite(serverMs)) return localNowMs;
  const elapsed = Math.max(0, localNowMs - fetchedAtMs);
  return serverMs + elapsed;
}

export function isFestivalCampaignActive(
  campaign: PublicFestivalCampaign | null | undefined,
  serverNowIso: string,
  fetchedAtMs: number,
  localNowMs: number = Date.now(),
): boolean {
  if (!campaign) return false;
  const startMs = new Date(campaign.startsAt).getTime();
  const endMs = new Date(campaign.endsAt).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return false;
  const authNow = authoritativeNowMs(serverNowIso, fetchedAtMs, localNowMs);
  return authNow >= startMs && authNow < endMs;
}

export function getScreenFestivalRule(
  campaign: PublicFestivalCampaign | null | undefined,
  screenKey: FestivalScreenKey,
): {
  enabled: boolean;
  showDecorations: boolean;
  showAnimations: boolean;
  showBanner: boolean;
  bannerTitle: string | null;
  bannerSubtitle: string | null;
} {
  if (!campaign) {
    return { enabled: false, showDecorations: false, showAnimations: false, showBanner: false, bannerTitle: null, bannerSubtitle: null };
  }
  const match = campaign.screens?.find((s) => s.screenKey === screenKey);
  if (!match) {
    return {
      enabled: true,
      showDecorations: true,
      showAnimations: Boolean(campaign.theme.animations.enabled),
      showBanner: screenKey === 'HOME' && ['HOME_BANNER', 'COMPACT_PROMO'].includes(campaign.theme.greeting.mode),
      bannerTitle: null,
      bannerSubtitle: null,
    };
  }
  const bannerAllowedByMode =
    match.showBanner ||
    (screenKey === 'HOME' && ['HOME_BANNER', 'COMPACT_PROMO'].includes(campaign.theme.greeting.mode));

  return {
    enabled: match.enabled,
    showDecorations: match.enabled && match.showDecorations,
    showAnimations: match.enabled && match.showAnimations && Boolean(campaign.theme.animations.enabled),
    showBanner: match.enabled && bannerAllowedByMode,
    bannerTitle: match.bannerTitle ?? null,
    bannerSubtitle: match.bannerSubtitle ?? null,
  };
}

export function shouldDisplayFullScreenGreeting(params: {
  campaign: PublicFestivalCampaign | null;
  dismissal: GreetingDismissalRecord | null;
  sessionShownCampaignId: string | null;
  nowMs?: number;
}): boolean {
  const { campaign, dismissal, sessionShownCampaignId, nowMs = Date.now() } = params;
  if (!campaign) return false;
  if (campaign.theme.greeting.mode !== 'FULL_SCREEN') return false;
  if (sessionShownCampaignId === campaign.id) return false;

  const freq = campaign.theme.greeting.frequency;
  if (freq === 'EVERY_SESSION') return true;
  if (!dismissal || dismissal.campaignId !== campaign.id) return true;
  if (freq === 'ONCE_PER_CAMPAIGN') return false;
  if (freq === 'ONCE_PER_DAY') {
    return nowMs - dismissal.lastShownAtMs >= 24 * 60 * 60 * 1000;
  }
  return false;
}

export function safeFestivalHttpsUrl(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  return /^https:\/\/\S+$/i.test(trimmed) ? trimmed : null;
}

export function particleCountForDensity(density: 'LOW' | 'MEDIUM' | 'HIGH'): number {
  switch (density) {
    case 'HIGH':
      return 12;
    case 'MEDIUM':
      return 8;
    case 'LOW':
    default:
      return 5;
  }
}

export function durationForSpeed(speed: 'SLOW' | 'NORMAL' | 'LIVELY'): number {
  switch (speed) {
    case 'LIVELY':
      return 4800;
    case 'SLOW':
      return 9200;
    case 'NORMAL':
    default:
      return 6800;
  }
}
