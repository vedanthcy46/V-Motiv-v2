import { z } from 'zod';
import { isValidVersion } from '../app-config.js';
import { isAllowedMediaUrl } from '../home-content.js';

export const FESTIVAL_STATUSES = [
  'DRAFT',
  'PENDING_APPROVAL',
  'APPROVED',
  'SCHEDULED',
  'ACTIVE',
  'PAUSED',
  'EXPIRED',
  'REJECTED',
  'CANCELLED',
] as const;
export type FestivalStatus = (typeof FESTIVAL_STATUSES)[number];

export const FESTIVAL_TEMPLATE_KEYS = [
  'CHRISTMAS',
  'DIWALI',
  'NEW_YEAR',
  'UGADI',
  'SANKRANTI',
  'INDEPENDENCE_DAY',
  'REPUBLIC_DAY',
  'CUSTOM',
] as const;
export type FestivalTemplateKey = (typeof FESTIVAL_TEMPLATE_KEYS)[number];

export const FESTIVAL_GREETING_MODES = [
  'FULL_SCREEN',
  'HOME_BANNER',
  'COMPACT_PROMO',
  'DECORATIONS_ONLY',
  'SCREEN_BANNER',
  'ANIMATION_ONLY',
] as const;
export type FestivalGreetingMode = (typeof FESTIVAL_GREETING_MODES)[number];

export const FESTIVAL_ANIMATION_EFFECTS = [
  'SNOWFLAKES',
  'GIFT_BOXES',
  'STARS',
  'DIYAS',
  'GLOW_PARTICLES',
  'LIGHTS',
  'CONFETTI',
  'FLOWERS',
  'MANGO_LEAVES',
  'TRICOLOUR_RIBBONS',
  'CUSTOM_ASSET',
] as const;
export type FestivalAnimationEffect = (typeof FESTIVAL_ANIMATION_EFFECTS)[number];

export const FESTIVAL_SCREEN_KEYS = [
  'HOME',
  'BUY',
  'SELL',
  'SERVICE',
  'RENTAL',
  'SCRAP',
  'GARAGE',
  'ACTIVITY',
  'PROFILE',
  'ACCOUNT_SETTINGS',
  'VEHICLE_DETAILS',
] as const;
export type FestivalScreenKey = (typeof FESTIVAL_SCREEN_KEYS)[number];

export const FESTIVAL_ASSET_KINDS = [
  'BANNER',
  'GREETING_ARTWORK',
  'BACKGROUND_ARTWORK',
  'DECORATIVE_ICON',
] as const;
export type FestivalAssetKind = (typeof FESTIVAL_ASSET_KINDS)[number];

const hexColor = z.string().trim().regex(/^#[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$/, 'Use a 6 or 8 digit hex color like #061A38');

export const festivalPaletteSchema = z.object({
  primary: hexColor,
  secondary: hexColor,
  accent: hexColor,
  backgroundTint: hexColor,
  headerBg: hexColor,
  headerText: hexColor,
  navBg: hexColor,
  navActive: hexColor,
  navInactive: hexColor,
  cardBorder: hexColor,
  cardAccent: hexColor,
});

export const festivalThemeConfigSchema = z.object({
  lightColors: festivalPaletteSchema,
  darkColors: festivalPaletteSchema,
  headerStyle: z.object({
    variant: z.enum(['STANDARD', 'FESTIVE_RIBBON', 'GARLAND', 'TRICOLOUR_ACCENT', 'GLOW_BORDER']).default('FESTIVE_RIBBON'),
    badgeText: z.string().trim().max(32).optional().nullable().transform(v => v || null),
    showPattern: z.boolean().default(true),
  }).default({ variant: 'FESTIVE_RIBBON', badgeText: null, showPattern: true }),
  bottomNavStyle: z.object({
    variant: z.enum(['PILL_GLOW', 'ACCENT_BORDER', 'FESTIVE_SURFACE']).default('PILL_GLOW'),
    glowEnabled: z.boolean().default(true),
  }).default({ variant: 'PILL_GLOW', glowEnabled: true }),
  cardDecoration: z.object({
    style: z.enum(['NONE', 'CORNER_BADGE', 'ACCENT_BORDER', 'SUBTLE_WASH']).default('ACCENT_BORDER'),
    cornerBadgeText: z.string().trim().max(24).optional().nullable().transform(v => v || null),
  }).default({ style: 'ACCENT_BORDER', cornerBadgeText: null }),
  backgroundStyle: z.object({
    mode: z.enum(['NONE', 'SOFT_TINT', 'ARTWORK_OVERLAY']).default('SOFT_TINT'),
    tintOpacity: z.number().min(0).max(0.35).default(0.08),
  }).default({ mode: 'SOFT_TINT', tintOpacity: 0.08 }),
  animations: z.object({
    enabled: z.boolean().default(true),
    effects: z.array(z.enum(FESTIVAL_ANIMATION_EFFECTS)).max(4).default(['STARS']),
    speed: z.enum(['SLOW', 'NORMAL', 'LIVELY']).default('NORMAL'),
    density: z.enum(['LOW', 'MEDIUM', 'HIGH']).default('MEDIUM'),
  }).default({ enabled: true, effects: ['STARS'], speed: 'NORMAL', density: 'MEDIUM' }),
  greeting: z.object({
    mode: z.enum(FESTIVAL_GREETING_MODES).default('HOME_BANNER'),
    headline: z.string().trim().max(100).default(''),
    message: z.string().trim().max(280).default(''),
    ctaLabel: z.string().trim().max(36).optional().nullable().transform(v => v || null),
    ctaActionType: z.enum(['NONE', 'SCREEN', 'URL']).default('NONE'),
    ctaActionTarget: z.string().trim().max(300).optional().nullable().transform(v => v || null),
    frequency: z.enum(['ONCE_PER_CAMPAIGN', 'ONCE_PER_DAY', 'EVERY_SESSION']).default('ONCE_PER_CAMPAIGN'),
    trigger: z.enum(['APP_OPEN', 'HOME_FOCUS']).default('APP_OPEN'),
    dismissible: z.boolean().default(true),
    showLogo: z.boolean().default(true),
    showAnimation: z.boolean().default(true),
  }).default({
    mode: 'HOME_BANNER',
    headline: '',
    message: '',
    ctaLabel: null,
    ctaActionType: 'NONE',
    ctaActionTarget: null,
    frequency: 'ONCE_PER_CAMPAIGN',
    trigger: 'APP_OPEN',
    dismissible: true,
    showLogo: true,
    showAnimation: true,
  }),
  banner: z.object({
    placement: z.enum(['TOP', 'BELOW_HERO', 'FLOATING_STRIP']).default('TOP'),
    title: z.string().trim().max(80).optional().nullable().transform(v => v || null),
    subtitle: z.string().trim().max(160).optional().nullable().transform(v => v || null),
    ctaLabel: z.string().trim().max(30).optional().nullable().transform(v => v || null),
    ctaActionType: z.enum(['NONE', 'SCREEN', 'URL']).default('NONE'),
    ctaActionTarget: z.string().trim().max(300).optional().nullable().transform(v => v || null),
  }).default({
    placement: 'TOP',
    title: null,
    subtitle: null,
    ctaLabel: null,
    ctaActionType: 'NONE',
    ctaActionTarget: null,
  }),
});

export type FestivalThemeConfigPayload = z.infer<typeof festivalThemeConfigSchema>;

export const festivalScreenConfigInput = z.object({
  screenKey: z.enum(FESTIVAL_SCREEN_KEYS),
  enabled: z.boolean().default(true),
  showDecorations: z.boolean().default(true),
  showAnimations: z.boolean().default(true),
  showBanner: z.boolean().default(false),
  bannerTitle: z.string().trim().max(80).optional().nullable().transform(v => v || null),
  bannerSubtitle: z.string().trim().max(160).optional().nullable().transform(v => v || null),
  decorationVariant: z.string().trim().max(40).optional().nullable().transform(v => v || null),
});

export type FestivalScreenConfigItem = z.infer<typeof festivalScreenConfigInput>;

const optionalVersion = z.string().trim().refine(isValidVersion, 'Use a valid semantic version like 1.0.1').optional().nullable().transform(v => v || null);

const festivalCampaignFields = z.object({
  name: z.string().trim().min(2).max(100),
  category: z.string().trim().min(2).max(60),
  templateKey: z.enum(FESTIVAL_TEMPLATE_KEYS).default('CUSTOM'),
  description: z.string().trim().max(500).optional().nullable().transform(v => v || null),
  internalReference: z.string().trim().max(80).optional().nullable().transform(v => v || null),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date(),
  timezone: z.string().trim().min(3).max(60).default('Asia/Kolkata'),
  priority: z.number().int().min(1).max(1000).default(10),
  targetAudience: z.enum(['ALL', 'SIGNED_IN', 'NEW_USERS', 'CITY']).default('ALL'),
  targetCities: z.array(z.string().trim().min(1).max(80)).max(50).default([]),
  minAppVersion: optionalVersion,
  maxAppVersion: optionalVersion,
  theme: festivalThemeConfigSchema,
  screenConfigs: z.array(festivalScreenConfigInput).max(20).optional(),
}).strict();

export const festivalCampaignCreateInput = festivalCampaignFields.superRefine((val, ctx) => {
  if (val.endsAt <= val.startsAt) {
    ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'Campaign end date/time must be after start date/time.' });
  }
  if (val.targetAudience === 'CITY' && val.targetCities.length === 0) {
    ctx.addIssue({ code: 'custom', path: ['targetCities'], message: 'Select at least one target city when targeting by city.' });
  }
});

export const festivalCampaignUpdateInput = festivalCampaignFields.partial().strict().superRefine((val, ctx) => {
  if (val.startsAt && val.endsAt && val.endsAt <= val.startsAt) {
    ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'Campaign end date/time must be after start date/time.' });
  }
});

export type FestivalCampaignCreateInput = z.infer<typeof festivalCampaignCreateInput>;
export type FestivalCampaignUpdateInput = z.infer<typeof festivalCampaignUpdateInput>;

export const festivalAssetCreateInput = z.object({
  kind: z.enum(FESTIVAL_ASSET_KINDS),
  url: z.string().trim().min(1).max(1000),
  label: z.string().trim().max(80).optional().nullable().transform(v => v || null),
  mimeType: z.string().trim().max(80).optional().nullable().transform(v => v || null),
  width: z.number().int().min(1).max(8000).optional().nullable(),
  height: z.number().int().min(1).max(8000).optional().nullable(),
}).strict();

export const festivalRejectInput = z.object({
  reason: z.string().trim().min(5).max(500),
}).strict();

export const festivalActionReasonInput = z.object({
  reason: z.string().trim().max(500).optional(),
}).strict();

export const festivalPriorityInput = z.object({
  priority: z.number().int().min(1).max(1000),
  reason: z.string().trim().min(3).max(500),
}).strict();

export const festivalInteractionInput = z.object({
  campaignId: z.string().uuid(),
  eventType: z.enum(['GREETING_SHOWN', 'GREETING_DISMISSED', 'GREETING_CTA', 'BANNER_CLICKED']),
  screenKey: z.string().trim().max(40).optional(),
  deviceKey: z.string().trim().min(8).max(120).optional(),
}).strict();

/**
 * Only permit safe raster image/media HTTPS URLs (strictly blocking SVG, JS, HTML, or untrusted hosts
 * so uploaded festival assets can never deliver active/executable script payloads).
 */
export function isAllowedFestivalMediaUrl(value: string, cloudName?: string | null): boolean {
  if (!isAllowedMediaUrl(value, cloudName)) return false;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  const path = parsed.pathname.toLowerCase();
  if (/\.(svg|svgz|html|htm|js|mjs|cjs|xhtml|xml|php|sh|exe)$/i.test(path)) {
    return false;
  }
  return true;
}

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function compareAppVersions(a: string, b: string): number {
  const pa = a.split('.').map(n => parseInt(n, 10) || 0);
  const pb = b.split('.').map(n => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

export function isAppVersionSupported(
  appVersion: string | undefined | null,
  minAppVersion?: string | null,
  maxAppVersion?: string | null,
): boolean {
  if (!appVersion || !isValidVersion(appVersion)) {
    return !minAppVersion;
  }
  if (minAppVersion && isValidVersion(minAppVersion) && compareAppVersions(appVersion, minAppVersion) < 0) {
    return false;
  }
  if (maxAppVersion && isValidVersion(maxAppVersion) && compareAppVersions(appVersion, maxAppVersion) > 0) {
    return false;
  }
  return true;
}

/**
 * Authoritative server-side lifecycle evaluation.
 * Never depends on device clocks; transitions APPROVED/SCHEDULED/ACTIVE cleanly against `now`.
 */
export function computeEffectiveFestivalStatus(
  campaign: {
    status: string;
    startsAt: Date | string;
    endsAt: Date | string;
    publishedAt?: Date | string | null;
  },
  now: Date = new Date(),
): FestivalStatus {
  const raw = campaign.status as FestivalStatus;
  if (['DRAFT', 'PENDING_APPROVAL', 'PAUSED', 'REJECTED', 'CANCELLED', 'EXPIRED'].includes(raw)) {
    return raw;
  }
  const start = new Date(campaign.startsAt);
  const end = new Date(campaign.endsAt);
  if (end <= now) return 'EXPIRED';
  if (!campaign.publishedAt) return raw === 'APPROVED' ? 'APPROVED' : raw;
  if (start > now) return 'SCHEDULED';
  return 'ACTIVE';
}

export interface SelectableCampaign {
  id: string;
  status: string;
  startsAt: Date | string;
  endsAt: Date | string;
  publishedAt?: Date | string | null;
  approvedAt?: Date | string | null;
  priority: number;
  targetAudience: string;
  targetCities: string[];
  minAppVersion?: string | null;
  maxAppVersion?: string | null;
  createdAt: Date | string;
}

export function selectActiveFestivalCampaign<T extends SelectableCampaign>(
  campaigns: T[],
  context: {
    now?: Date;
    city?: string | null;
    appVersion?: string | null;
    isSignedIn?: boolean;
    isNewUser?: boolean;
  } = {},
): T | null {
  const now = context.now ?? new Date();
  const normalizedCity = context.city?.trim().toLowerCase() || '';

  const eligible = campaigns.filter((c) => {
    if (!c.approvedAt || !c.publishedAt) return false;
    if (computeEffectiveFestivalStatus(c, now) !== 'ACTIVE') return false;
    if (!isAppVersionSupported(context.appVersion, c.minAppVersion, c.maxAppVersion)) return false;

    if (c.targetAudience === 'SIGNED_IN' && !context.isSignedIn) return false;
    if (c.targetAudience === 'NEW_USERS' && !context.isNewUser) return false;
    if (c.targetAudience === 'CITY') {
      if (!normalizedCity) return false;
      const matchesCity = c.targetCities.some((target) => target.trim().toLowerCase() === normalizedCity);
      if (!matchesCity) return false;
    }
    return true;
  });

  if (eligible.length === 0) return null;

  eligible.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    const pubA = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
    const pubB = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
    if (pubB !== pubA) return pubB - pubA;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  return eligible[0] ?? null;
}

export interface FestivalTemplatePreset {
  key: FestivalTemplateKey;
  label: string;
  category: string;
  description: string;
  theme: FestivalThemeConfigPayload;
}

export const FESTIVAL_TEMPLATES: FestivalTemplatePreset[] = [
  {
    key: 'CHRISTMAS',
    label: 'Christmas Celebration',
    category: 'Seasonal & Holiday',
    description: 'Snowflakes, subtle gift boxes, glowing stars, warm winter-gold & crimson accents with V MOTIV navy identity.',
    theme: {
      lightColors: {
        primary: '#061A38',
        secondary: '#B91C1C',
        accent: '#F7B503',
        backgroundTint: '#FFF8F6',
        headerBg: '#061A38',
        headerText: '#FFFFFF',
        navBg: '#FFFFFF',
        navActive: '#B91C1C',
        navInactive: '#64748B',
        cardBorder: '#F3D2CE',
        cardAccent: '#B91C1C',
      },
      darkColors: {
        primary: '#061A38',
        secondary: '#EF4444',
        accent: '#F7B503',
        backgroundTint: '#171C2E',
        headerBg: '#061A38',
        headerText: '#FFFFFF',
        navBg: '#0E2343',
        navActive: '#F7B503',
        navInactive: '#94A3B8',
        cardBorder: '#7F1D1D',
        cardAccent: '#F7B503',
      },
      headerStyle: { variant: 'FESTIVE_RIBBON', badgeText: 'Merry Christmas', showPattern: true },
      bottomNavStyle: { variant: 'PILL_GLOW', glowEnabled: true },
      cardDecoration: { style: 'CORNER_BADGE', cornerBadgeText: 'Festive' },
      backgroundStyle: { mode: 'SOFT_TINT', tintOpacity: 0.08 },
      animations: { enabled: true, effects: ['SNOWFLAKES', 'GIFT_BOXES', 'STARS'], speed: 'NORMAL', density: 'MEDIUM' },
      greeting: {
        mode: 'FULL_SCREEN',
        headline: 'Merry Christmas!',
        message: 'May this Christmas bring joy, safe journeys and new possibilities.',
        ctaLabel: 'Explore Festive Offers',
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
        title: 'Season’s Greetings from V MOTIV',
        subtitle: 'Wishing you safe drives and joyful miles this Christmas.',
        ctaLabel: 'Book Service',
        ctaActionType: 'SCREEN',
        ctaActionTarget: 'SERVICE',
      },
    },
  },
  {
    key: 'DIWALI',
    label: 'Diwali Festival of Lights',
    category: 'Festival of Lights',
    description: 'Floating diyas, warm golden glow particles and festive lights complementing V MOTIV yellow & navy.',
    theme: {
      lightColors: {
        primary: '#061A38',
        secondary: '#D97706',
        accent: '#F7B503',
        backgroundTint: '#FFFBEB',
        headerBg: '#061A38',
        headerText: '#FFFFFF',
        navBg: '#FFFDF7',
        navActive: '#B45309',
        navInactive: '#64748B',
        cardBorder: '#FDE68A',
        cardAccent: '#D97706',
      },
      darkColors: {
        primary: '#061A38',
        secondary: '#F59E0B',
        accent: '#F7B503',
        backgroundTint: '#1C1A17',
        headerBg: '#061A38',
        headerText: '#FFFFFF',
        navBg: '#0E2343',
        navActive: '#F7B503',
        navInactive: '#94A3B8',
        cardBorder: '#92400E',
        cardAccent: '#F7B503',
      },
      headerStyle: { variant: 'GLOW_BORDER', badgeText: 'Happy Diwali', showPattern: true },
      bottomNavStyle: { variant: 'PILL_GLOW', glowEnabled: true },
      cardDecoration: { style: 'ACCENT_BORDER', cornerBadgeText: 'Diwali' },
      backgroundStyle: { mode: 'SOFT_TINT', tintOpacity: 0.1 },
      animations: { enabled: true, effects: ['DIYAS', 'GLOW_PARTICLES', 'LIGHTS'], speed: 'SLOW', density: 'MEDIUM' },
      greeting: {
        mode: 'FULL_SCREEN',
        headline: 'Happy Diwali!',
        message: 'May the festival of lights illuminate every journey ahead with safety and prosperity.',
        ctaLabel: 'Celebrate with V MOTIV',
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
        title: 'Happy Diwali from V MOTIV',
        subtitle: 'Bright drives, trusted care and festive readiness.',
        ctaLabel: 'View Cars',
        ctaActionType: 'SCREEN',
        ctaActionTarget: 'BUY',
      },
    },
  },
  {
    key: 'NEW_YEAR',
    label: 'New Year Celebration',
    category: 'Annual Celebration',
    description: 'Confetti, celebratory stars and crisp royal-navy + champagne gold styling.',
    theme: {
      lightColors: {
        primary: '#061A38',
        secondary: '#4F46E5',
        accent: '#F7B503',
        backgroundTint: '#F5F7FF',
        headerBg: '#061A38',
        headerText: '#FFFFFF',
        navBg: '#FFFFFF',
        navActive: '#061A38',
        navInactive: '#64748B',
        cardBorder: '#C7D2FE',
        cardAccent: '#4F46E5',
      },
      darkColors: {
        primary: '#061A38',
        secondary: '#818CF8',
        accent: '#F7B503',
        backgroundTint: '#0F172A',
        headerBg: '#061A38',
        headerText: '#FFFFFF',
        navBg: '#0E2343',
        navActive: '#F7B503',
        navInactive: '#94A3B8',
        cardBorder: '#3730A3',
        cardAccent: '#F7B503',
      },
      headerStyle: { variant: 'FESTIVE_RIBBON', badgeText: 'Happy New Year', showPattern: true },
      bottomNavStyle: { variant: 'ACCENT_BORDER', glowEnabled: true },
      cardDecoration: { style: 'CORNER_BADGE', cornerBadgeText: 'New Year' },
      backgroundStyle: { mode: 'SOFT_TINT', tintOpacity: 0.08 },
      animations: { enabled: true, effects: ['CONFETTI', 'STARS', 'GLOW_PARTICLES'], speed: 'NORMAL', density: 'MEDIUM' },
      greeting: {
        mode: 'FULL_SCREEN',
        headline: 'Happy New Year!',
        message: 'Here is to safe miles, smooth drives and new journeys together.',
        ctaLabel: 'Start Exploring',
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
        title: 'Happy New Year!',
        subtitle: 'Start the year right with a complete hub health check.',
        ctaLabel: 'Book Service',
        ctaActionType: 'SCREEN',
        ctaActionTarget: 'SERVICE',
      },
    },
  },
  {
    key: 'UGADI',
    label: 'Ugadi Traditional',
    category: 'Regional Harvest & New Year',
    description: 'Traditional mango leaves, marigold flowers and warm saffron-gold highlights.',
    theme: {
      lightColors: {
        primary: '#061A38',
        secondary: '#15803D',
        accent: '#F7B503',
        backgroundTint: '#FEFCE8',
        headerBg: '#061A38',
        headerText: '#FFFFFF',
        navBg: '#FFFFFF',
        navActive: '#15803D',
        navInactive: '#64748B',
        cardBorder: '#BBF7D0',
        cardAccent: '#15803D',
      },
      darkColors: {
        primary: '#061A38',
        secondary: '#22C55E',
        accent: '#F7B503',
        backgroundTint: '#0D1F18',
        headerBg: '#061A38',
        headerText: '#FFFFFF',
        navBg: '#0E2343',
        navActive: '#F7B503',
        navInactive: '#94A3B8',
        cardBorder: '#166534',
        cardAccent: '#F7B503',
      },
      headerStyle: { variant: 'GARLAND', badgeText: 'Happy Ugadi', showPattern: true },
      bottomNavStyle: { variant: 'FESTIVE_SURFACE', glowEnabled: false },
      cardDecoration: { style: 'ACCENT_BORDER', cornerBadgeText: 'Ugadi' },
      backgroundStyle: { mode: 'SOFT_TINT', tintOpacity: 0.08 },
      animations: { enabled: true, effects: ['MANGO_LEAVES', 'FLOWERS'], speed: 'SLOW', density: 'LOW' },
      greeting: {
        mode: 'FULL_SCREEN',
        headline: 'Happy Ugadi!',
        message: 'Wishing you abundance, health and joyful journeys in the new year.',
        ctaLabel: 'Continue to V MOTIV',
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
        title: 'Happy Ugadi from V MOTIV',
        subtitle: 'Fresh beginnings and dependable care for your car.',
        ctaLabel: null,
        ctaActionType: 'NONE',
        ctaActionTarget: null,
      },
    },
  },
  {
    key: 'SANKRANTI',
    label: 'Makar Sankranti / Pongal',
    category: 'Harvest Festival',
    description: 'Bright harvest golds, floral garlands and gentle floating marigold petals.',
    theme: {
      lightColors: {
        primary: '#061A38',
        secondary: '#EA580C',
        accent: '#F7B503',
        backgroundTint: '#FFF7ED',
        headerBg: '#061A38',
        headerText: '#FFFFFF',
        navBg: '#FFFFFF',
        navActive: '#EA580C',
        navInactive: '#64748B',
        cardBorder: '#FED7AA',
        cardAccent: '#EA580C',
      },
      darkColors: {
        primary: '#061A38',
        secondary: '#FB923C',
        accent: '#F7B503',
        backgroundTint: '#1F1610',
        headerBg: '#061A38',
        headerText: '#FFFFFF',
        navBg: '#0E2343',
        navActive: '#F7B503',
        navInactive: '#94A3B8',
        cardBorder: '#9A3412',
        cardAccent: '#F7B503',
      },
      headerStyle: { variant: 'GARLAND', badgeText: 'Happy Sankranti', showPattern: true },
      bottomNavStyle: { variant: 'ACCENT_BORDER', glowEnabled: true },
      cardDecoration: { style: 'ACCENT_BORDER', cornerBadgeText: 'Sankranti' },
      backgroundStyle: { mode: 'SOFT_TINT', tintOpacity: 0.08 },
      animations: { enabled: true, effects: ['FLOWERS', 'GLOW_PARTICLES'], speed: 'SLOW', density: 'LOW' },
      greeting: {
        mode: 'HOME_BANNER',
        headline: 'Happy Makar Sankranti!',
        message: 'Celebrating harvest, warmth and smooth highway journeys across India.',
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
        title: 'Happy Makar Sankranti',
        subtitle: 'Warm festive wishes from the V MOTIV team.',
        ctaLabel: null,
        ctaActionType: 'NONE',
        ctaActionTarget: null,
      },
    },
  },
  {
    key: 'INDEPENDENCE_DAY',
    label: 'Independence Day',
    category: 'National Day',
    description: 'Tasteful tricolour saffron, white and emerald ribbons paired with V MOTIV navy.',
    theme: {
      lightColors: {
        primary: '#061A38',
        secondary: '#138808',
        accent: '#FF9933',
        backgroundTint: '#F8FAFC',
        headerBg: '#061A38',
        headerText: '#FFFFFF',
        navBg: '#FFFFFF',
        navActive: '#061A38',
        navInactive: '#64748B',
        cardBorder: '#CBD5E1',
        cardAccent: '#138808',
      },
      darkColors: {
        primary: '#061A38',
        secondary: '#22C55E',
        accent: '#FF9933',
        backgroundTint: '#08172E',
        headerBg: '#061A38',
        headerText: '#FFFFFF',
        navBg: '#0E2343',
        navActive: '#F7B503',
        navInactive: '#94A3B8',
        cardBorder: '#1E3A5F',
        cardAccent: '#FF9933',
      },
      headerStyle: { variant: 'TRICOLOUR_ACCENT', badgeText: 'Independence Day', showPattern: true },
      bottomNavStyle: { variant: 'ACCENT_BORDER', glowEnabled: false },
      cardDecoration: { style: 'ACCENT_BORDER', cornerBadgeText: '15 Aug' },
      backgroundStyle: { mode: 'SOFT_TINT', tintOpacity: 0.06 },
      animations: { enabled: true, effects: ['TRICOLOUR_RIBBONS', 'STARS'], speed: 'SLOW', density: 'LOW' },
      greeting: {
        mode: 'HOME_BANNER',
        headline: 'Happy Independence Day!',
        message: 'Proudly serving drivers across India. Your Vehicle. Our Accountability.',
        ctaLabel: 'Continue',
        ctaActionType: 'NONE',
        ctaActionTarget: null,
        frequency: 'ONCE_PER_CAMPAIGN',
        trigger: 'APP_OPEN',
        dismissible: true,
        showLogo: true,
        showAnimation: true,
      },
      banner: {
        placement: 'TOP',
        title: 'Happy Independence Day',
        subtitle: 'Proudly driving trust across India.',
        ctaLabel: null,
        ctaActionType: 'NONE',
        ctaActionTarget: null,
      },
    },
  },
  {
    key: 'REPUBLIC_DAY',
    label: 'Republic Day',
    category: 'National Day',
    description: 'Dignified tricolour accents and subtle celebratory ribbons with V MOTIV navy.',
    theme: {
      lightColors: {
        primary: '#061A38',
        secondary: '#138808',
        accent: '#FF9933',
        backgroundTint: '#F8FAFC',
        headerBg: '#061A38',
        headerText: '#FFFFFF',
        navBg: '#FFFFFF',
        navActive: '#061A38',
        navInactive: '#64748B',
        cardBorder: '#CBD5E1',
        cardAccent: '#FF9933',
      },
      darkColors: {
        primary: '#061A38',
        secondary: '#22C55E',
        accent: '#FF9933',
        backgroundTint: '#08172E',
        headerBg: '#061A38',
        headerText: '#FFFFFF',
        navBg: '#0E2343',
        navActive: '#F7B503',
        navInactive: '#94A3B8',
        cardBorder: '#1E3A5F',
        cardAccent: '#FF9933',
      },
      headerStyle: { variant: 'TRICOLOUR_ACCENT', badgeText: 'Republic Day', showPattern: true },
      bottomNavStyle: { variant: 'ACCENT_BORDER', glowEnabled: false },
      cardDecoration: { style: 'ACCENT_BORDER', cornerBadgeText: '26 Jan' },
      backgroundStyle: { mode: 'SOFT_TINT', tintOpacity: 0.06 },
      animations: { enabled: true, effects: ['TRICOLOUR_RIBBONS'], speed: 'SLOW', density: 'LOW' },
      greeting: {
        mode: 'HOME_BANNER',
        headline: 'Happy Republic Day!',
        message: 'Wishing India a proud and joyful Republic Day.',
        ctaLabel: null,
        ctaActionType: 'NONE',
        ctaActionTarget: null,
        frequency: 'ONCE_PER_CAMPAIGN',
        trigger: 'APP_OPEN',
        dismissible: true,
        showLogo: true,
        showAnimation: true,
      },
      banner: {
        placement: 'TOP',
        title: 'Happy Republic Day',
        subtitle: 'Driven by transparency and accountability.',
        ctaLabel: null,
        ctaActionType: 'NONE',
        ctaActionTarget: null,
      },
    },
  },
  {
    key: 'CUSTOM',
    label: 'Custom Festival / Campaign',
    category: 'Custom',
    description: 'Fully customizable V MOTIV brand-aligned canvas for any regional festival or event.',
    theme: {
      lightColors: {
        primary: '#061A38',
        secondary: '#0E2A55',
        accent: '#F7B503',
        backgroundTint: '#F6F8FC',
        headerBg: '#061A38',
        headerText: '#FFFFFF',
        navBg: '#FFFFFF',
        navActive: '#061A38',
        navInactive: '#627086',
        cardBorder: '#E2E7F0',
        cardAccent: '#F7B503',
      },
      darkColors: {
        primary: '#061A38',
        secondary: '#182F4D',
        accent: '#F7B503',
        backgroundTint: '#071426',
        headerBg: '#061A38',
        headerText: '#FFFFFF',
        navBg: '#0E2343',
        navActive: '#F7B503',
        navInactive: '#8FA3BF',
        cardBorder: '#29405F',
        cardAccent: '#F7B503',
      },
      headerStyle: { variant: 'STANDARD', badgeText: null, showPattern: true },
      bottomNavStyle: { variant: 'PILL_GLOW', glowEnabled: true },
      cardDecoration: { style: 'NONE', cornerBadgeText: null },
      backgroundStyle: { mode: 'SOFT_TINT', tintOpacity: 0.06 },
      animations: { enabled: true, effects: ['STARS'], speed: 'NORMAL', density: 'LOW' },
      greeting: {
        mode: 'HOME_BANNER',
        headline: 'Warm Festive Wishes!',
        message: 'Celebrating together with reliable car care across India.',
        ctaLabel: null,
        ctaActionType: 'NONE',
        ctaActionTarget: null,
        frequency: 'ONCE_PER_CAMPAIGN',
        trigger: 'APP_OPEN',
        dismissible: true,
        showLogo: true,
        showAnimation: true,
      },
      banner: {
        placement: 'TOP',
        title: null,
        subtitle: null,
        ctaLabel: null,
        ctaActionType: 'NONE',
        ctaActionTarget: null,
      },
    },
  },
];
