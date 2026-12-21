export type FestivalStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'SCHEDULED'
  | 'ACTIVE'
  | 'PAUSED'
  | 'EXPIRED'
  | 'REJECTED'
  | 'CANCELLED';

export type FestivalTemplateKey =
  | 'CHRISTMAS'
  | 'DIWALI'
  | 'NEW_YEAR'
  | 'UGADI'
  | 'SANKRANTI'
  | 'INDEPENDENCE_DAY'
  | 'REPUBLIC_DAY'
  | 'CUSTOM';

export type FestivalGreetingMode =
  | 'FULL_SCREEN'
  | 'HOME_BANNER'
  | 'COMPACT_PROMO'
  | 'DECORATIONS_ONLY'
  | 'SCREEN_BANNER'
  | 'ANIMATION_ONLY';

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

export type FestivalAssetKind =
  | 'BANNER'
  | 'GREETING_ARTWORK'
  | 'BACKGROUND_ARTWORK'
  | 'DECORATIVE_ICON';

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

export interface FestivalThemeConfigPayload {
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
}

export interface FestivalScreenConfigItem {
  screenKey: FestivalScreenKey;
  enabled: boolean;
  showDecorations: boolean;
  showAnimations: boolean;
  showBanner: boolean;
  bannerTitle: string | null;
  bannerSubtitle: string | null;
  decorationVariant: string | null;
}

export interface FestivalAssetItem {
  id: string;
  kind: FestivalAssetKind;
  url: string;
  label: string | null;
  mimeType?: string | null;
  width?: number | null;
  height?: number | null;
  createdAt?: string;
}

export interface FestivalAnalyticsSummary {
  greetingShown: number;
  greetingDismissed: number;
  greetingCtaClicked: number;
  bannerClicked: number;
}

export interface FestivalAuditItem {
  id: string;
  actorId: string;
  action: string;
  reason: string | null;
  fromStatus: string | null;
  toStatus: string | null;
  details: unknown;
  createdAt: string;
}

export interface FestivalCampaignDto {
  id: string;
  name: string;
  category: string;
  templateKey: FestivalTemplateKey;
  description: string | null;
  internalReference: string | null;
  status: FestivalStatus;
  rawStatus?: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  priority: number;
  targetAudience: 'ALL' | 'SIGNED_IN' | 'NEW_USERS' | 'CITY';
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
  assets: FestivalAssetItem[];
  screenConfigs: FestivalScreenConfigItem[];
  analytics?: FestivalAnalyticsSummary;
  audits?: FestivalAuditItem[];
}

export interface FestivalTemplatePreset {
  key: FestivalTemplateKey;
  label: string;
  category: string;
  description: string;
  theme: FestivalThemeConfigPayload;
}

export const FESTIVAL_SCREEN_LABELS: Array<{ key: FestivalScreenKey; label: string; group: string }> = [
  { key: 'HOME', label: 'Home', group: 'Core Tabs' },
  { key: 'BUY', label: 'Buy (Explore)', group: 'Core Tabs' },
  { key: 'GARAGE', label: 'My Garage', group: 'Core Tabs' },
  { key: 'ACTIVITY', label: 'My Activity', group: 'Core Tabs' },
  { key: 'PROFILE', label: 'Profile', group: 'Core Tabs' },
  { key: 'SERVICE', label: 'Service', group: 'Workflows' },
  { key: 'SELL', label: 'Sell', group: 'Workflows' },
  { key: 'RENTAL', label: 'Rental', group: 'Workflows' },
  { key: 'SCRAP', label: 'Scrap', group: 'Workflows' },
  { key: 'VEHICLE_DETAILS', label: 'Vehicle Details', group: 'Detail & Settings' },
  { key: 'ACCOUNT_SETTINGS', label: 'Account Settings', group: 'Detail & Settings' },
];

export const FESTIVAL_EFFECT_LABELS: Array<{ key: FestivalAnimationEffect; label: string; symbol: string }> = [
  { key: 'SNOWFLAKES', label: 'Snowflakes', symbol: '❄' },
  { key: 'GIFT_BOXES', label: 'Floating Gift Boxes', symbol: '🎁' },
  { key: 'STARS', label: 'Glowing Stars', symbol: '✦' },
  { key: 'DIYAS', label: 'Floating Diyas', symbol: '🪔' },
  { key: 'GLOW_PARTICLES', label: 'Warm Glow Particles', symbol: '✨' },
  { key: 'LIGHTS', label: 'Festive String Lights', symbol: '💡' },
  { key: 'CONFETTI', label: 'Celebration Confetti', symbol: '🎊' },
  { key: 'FLOWERS', label: 'Festive Flowers', symbol: '🌼' },
  { key: 'MANGO_LEAVES', label: 'Mango Leaves', symbol: '🌿' },
  { key: 'TRICOLOUR_RIBBONS', label: 'Tricolour Ribbons', symbol: '🇮🇳' },
  { key: 'CUSTOM_ASSET', label: 'Uploaded Decorative Icon', symbol: '🖼' },
];

export const OFFICIAL_BRAND = {
  navy: '#061A38',
  yellow: '#F7B503',
  white: '#FFFFFF',
  tagline: 'YOUR VEHICLE. OUR ACCOUNTABILITY.',
} as const;
