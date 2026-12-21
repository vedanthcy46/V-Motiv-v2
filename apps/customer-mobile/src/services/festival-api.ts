import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, jsonBody } from '../api';
import { withDeadline } from '../api-network';
import {
  isFestivalCampaignActive,
  type GreetingDismissalRecord,
  type PublicFestivalCampaign,
} from './festival-state';

const ACTIVE_CACHE_KEY = 'vmotiv.festival.active.v1';
const GREETING_STATE_KEY = 'vmotiv.festival.greeting.v1';

interface CachedFestivalEnvelope {
  serverNow: string;
  fetchedAtMs: number;
  activeCampaign: PublicFestivalCampaign | null;
}

export async function readCachedFestival(): Promise<CachedFestivalEnvelope | null> {
  try {
    const raw = await AsyncStorage.getItem(ACTIVE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedFestivalEnvelope;
    if (!parsed?.activeCampaign) return null;
    if (!isFestivalCampaignActive(parsed.activeCampaign, parsed.serverNow, parsed.fetchedAtMs)) {
      await AsyncStorage.removeItem(ACTIVE_CACHE_KEY).catch(() => {});
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function fetchActiveFestival(params: {
  city?: string | null;
  appVersion?: string | null;
}): Promise<CachedFestivalEnvelope | null> {
  const qs = new URLSearchParams();
  if (params.city?.trim()) qs.set('city', params.city.trim());
  if (params.appVersion?.trim()) qs.set('appVersion', params.appVersion.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : '';

  const res = await withDeadline(
    api<{ serverNow: string; activeCampaign: PublicFestivalCampaign | null }>(`/festivals/active${suffix}`),
    8_000,
    'FESTIVAL_TIMEOUT',
  );
  const envelope: CachedFestivalEnvelope = {
    serverNow: res.serverNow || new Date().toISOString(),
    fetchedAtMs: Date.now(),
    activeCampaign: res.activeCampaign ?? null,
  };
  if (envelope.activeCampaign && isFestivalCampaignActive(envelope.activeCampaign, envelope.serverNow, envelope.fetchedAtMs)) {
    await AsyncStorage.setItem(ACTIVE_CACHE_KEY, JSON.stringify(envelope)).catch(() => {});
  } else {
    await AsyncStorage.removeItem(ACTIVE_CACHE_KEY).catch(() => {});
    envelope.activeCampaign = null;
  }
  return envelope;
}

export async function readGreetingDismissal(): Promise<GreetingDismissalRecord | null> {
  try {
    const raw = await AsyncStorage.getItem(GREETING_STATE_KEY);
    return raw ? (JSON.parse(raw) as GreetingDismissalRecord) : null;
  } catch {
    return null;
  }
}

export async function saveGreetingDismissal(record: GreetingDismissalRecord): Promise<void> {
  await AsyncStorage.setItem(GREETING_STATE_KEY, JSON.stringify(record)).catch(() => {});
}

export function trackFestivalInteraction(params: {
  campaignId: string;
  eventType: 'GREETING_SHOWN' | 'GREETING_DISMISSED' | 'GREETING_CTA' | 'BANNER_CLICKED';
  screenKey?: string;
}): void {
  void api('/festivals/interactions', {
    method: 'POST',
    body: jsonBody(params),
  }).catch(() => {});
}
