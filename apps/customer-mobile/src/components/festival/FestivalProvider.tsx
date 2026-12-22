import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Image, StyleSheet, View } from 'react-native';
import { useAppTheme } from '../../theme';
import { useAuth } from '../../auth/AuthProvider';
import { currentAppVersion } from '../../services/app-update';
import { navigationRef } from '../../navigation/navigationRef';
import {
  fetchActiveFestival,
  readCachedFestival,
  readGreetingDismissal,
  saveGreetingDismissal,
  trackFestivalInteraction,
} from '../../services/festival-api';
import {
  authoritativeNowMs,
  getScreenFestivalRule,
  isFestivalCampaignActive,
  screenKeyForRouteName,
  shouldDisplayFullScreenGreeting,
  type FestivalPalette,
  type FestivalScreenKey,
  type GreetingDismissalRecord,
  type PublicFestivalCampaign,
} from '../../services/festival-state';
import { FestivalAnimations } from './FestivalAnimations';
import { FestivalGreetingModal } from './FestivalGreetingModal';

interface FestivalContextValue {
  campaign: PublicFestivalCampaign | null;
  screenKey: FestivalScreenKey;
  screenRule: ReturnType<typeof getScreenFestivalRule>;
  palette: FestivalPalette | null;
  setCurrentRouteName: (routeName?: string | null) => void;
  trackBanner: (screenKey: FestivalScreenKey) => void;
  refreshFestival: () => Promise<void>;
}

const DEFAULT_RULE = getScreenFestivalRule(null, 'HOME');

const FestivalContext = createContext<FestivalContextValue>({
  campaign: null,
  screenKey: 'HOME',
  screenRule: DEFAULT_RULE,
  palette: null,
  setCurrentRouteName: () => {},
  trackBanner: () => {},
  refreshFestival: async () => {},
});

export function useFestival() {
  return useContext(FestivalContext);
}

export function FestivalProvider({
  children,
  suppressOverlays = false,
}: {
  children: React.ReactNode;
  suppressOverlays?: boolean;
}) {
  const { isDark, setFestivalPaletteOverride } = useAppTheme();
  const { state: authState, profile } = useAuth();

  const [campaign, setCampaign] = useState<PublicFestivalCampaign | null>(null);
  const [serverNowIso, setServerNowIso] = useState<string>('');
  const [fetchedAtMs, setFetchedAtMs] = useState<number>(Date.now());
  const [routeName, setRouteName] = useState<string | null>('Home');
  const [dismissal, setDismissal] = useState<GreetingDismissalRecord | null>(null);
  const [greetingVisible, setGreetingVisible] = useState(false);
  const [bgBroken, setBgBroken] = useState(false);

  const sessionShownCampaignRef = useRef<string | null>(null);
  const lastFetchAtRef = useRef<number>(0);

  const screenKey = useMemo(() => screenKeyForRouteName(routeName), [routeName]);
  const screenRule = useMemo(() => getScreenFestivalRule(campaign, screenKey), [campaign, screenKey]);
  const palette = useMemo<FestivalPalette | null>(() => {
    if (!campaign) return null;
    return isDark ? campaign.theme.darkColors : campaign.theme.lightColors;
  }, [campaign, isDark]);

  const applyEnvelope = useCallback(
    (env: { serverNow: string; fetchedAtMs: number; activeCampaign: PublicFestivalCampaign | null } | null) => {
      if (!env || !env.activeCampaign || !isFestivalCampaignActive(env.activeCampaign, env.serverNow, env.fetchedAtMs)) {
        setCampaign(null);
        setGreetingVisible(false);
        return;
      }
      setBgBroken(false);
      setServerNowIso(env.serverNow);
      setFetchedAtMs(env.fetchedAtMs);
      setCampaign(env.activeCampaign);
    },
    [],
  );

  const refreshFestival = useCallback(async () => {
    lastFetchAtRef.current = Date.now();
    try {
      const env = await fetchActiveFestival({
        city: profile?.preferredCity,
        appVersion: currentAppVersion(),
      });
      applyEnvelope(env);
    } catch {
      // Never block or crash the app if festival API is unreachable.
    }
  }, [applyEnvelope, profile?.preferredCity]);

  // Initial load from cache (instant) + fresh server sync.
  useEffect(() => {
    let active = true;
    void Promise.all([readCachedFestival(), readGreetingDismissal()]).then(([cached, dismissed]) => {
      if (!active) return;
      if (dismissed) setDismissal(dismissed);
      if (cached) applyEnvelope(cached);
    });
    void refreshFestival();
    return () => {
      active = false;
    };
  }, [applyEnvelope, refreshFestival, authState]);

  // Refresh cleanly when app returns to foreground (max once per 60s) and verify expiry.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') return;
      if (campaign && !isFestivalCampaignActive(campaign, serverNowIso, fetchedAtMs)) {
        setCampaign(null);
        setGreetingVisible(false);
      }
      if (Date.now() - lastFetchAtRef.current > 60_000) {
        void refreshFestival();
      }
    });
    return () => sub.remove();
  }, [campaign, fetchedAtMs, refreshFestival, serverNowIso]);

  // Authoritative server-time expiration timer: automatically clears festive UI the moment endsAt passes.
  useEffect(() => {
    if (!campaign || !serverNowIso) return undefined;
    const endMs = new Date(campaign.endsAt).getTime();
    const authNow = authoritativeNowMs(serverNowIso, fetchedAtMs, Date.now());
    const remainingMs = endMs - authNow;
    if (remainingMs <= 0) {
      setCampaign(null);
      setGreetingVisible(false);
      return undefined;
    }
    const cappedDelay = Math.min(remainingMs, 2_147_000_000);
    const timer = setTimeout(() => {
      if (!isFestivalCampaignActive(campaign, serverNowIso, fetchedAtMs)) {
        setCampaign(null);
        setGreetingVisible(false);
      }
    }, cappedDelay);
    return () => clearTimeout(timer);
  }, [campaign, fetchedAtMs, serverNowIso]);

  // Sync theme override into ThemeProvider whenever active campaign or screen rule changes.
  useEffect(() => {
    if (campaign && screenRule.enabled) {
      setFestivalPaletteOverride({
        lightColors: campaign.theme.lightColors,
        darkColors: campaign.theme.darkColors,
      });
    } else {
      setFestivalPaletteOverride(null);
    }
    return () => {
      setFestivalPaletteOverride(null);
    };
  }, [campaign, screenRule.enabled, setFestivalPaletteOverride]);

  // Evaluate Full-Screen Greeting trigger once campaign & dismissal state are ready.
  useEffect(() => {
    if (suppressOverlays || !campaign) return;
    if (campaign.theme.greeting.trigger === 'HOME_FOCUS' && screenKey !== 'HOME') return;
    const show = shouldDisplayFullScreenGreeting({
      campaign,
      dismissal,
      sessionShownCampaignId: sessionShownCampaignRef.current,
    });
    if (show) {
      sessionShownCampaignRef.current = campaign.id;
      setGreetingVisible(true);
      const record: GreetingDismissalRecord = {
        campaignId: campaign.id,
        lastShownAtMs: Date.now(),
        dismissed: false,
      };
      setDismissal(record);
      void saveGreetingDismissal(record);
      trackFestivalInteraction({ campaignId: campaign.id, eventType: 'GREETING_SHOWN', screenKey });
    }
  }, [campaign, dismissal, screenKey, suppressOverlays]);

  const handleCloseGreeting = useCallback(() => {
    setGreetingVisible(false);
    if (!campaign) return;
    const record: GreetingDismissalRecord = {
      campaignId: campaign.id,
      lastShownAtMs: Date.now(),
      dismissed: true,
    };
    setDismissal(record);
    void saveGreetingDismissal(record);
    trackFestivalInteraction({ campaignId: campaign.id, eventType: 'GREETING_DISMISSED', screenKey });
  }, [campaign, screenKey]);

  const handleGreetingCta = useCallback(
    (actionType: 'NONE' | 'SCREEN' | 'URL', target: string | null) => {
      setGreetingVisible(false);
      if (campaign) {
        const record: GreetingDismissalRecord = {
          campaignId: campaign.id,
          lastShownAtMs: Date.now(),
          dismissed: true,
        };
        setDismissal(record);
        void saveGreetingDismissal(record);
        trackFestivalInteraction({ campaignId: campaign.id, eventType: 'GREETING_CTA', screenKey });
      }
      if (actionType === 'SCREEN' && target && navigationRef.isReady()) {
        const map: Record<string, () => void> = {
          HOME: () => navigationRef.navigate('Tabs', { screen: 'Home' }),
          BUY: () => navigationRef.navigate('Tabs', { screen: 'Explore' }),
          GARAGE: () => navigationRef.navigate('Tabs', { screen: 'Garage' }),
          SERVICE: () => navigationRef.navigate('ServiceHome'),
          SELL: () => navigationRef.navigate('Sell'),
          RENTAL: () => navigationRef.navigate('RentalHome'),
          SCRAP: () => navigationRef.navigate('ScrapRequest'),
          SUPPORT: () => navigationRef.navigate('Support'),
        };
        map[target]?.();
      }
    },
    [campaign, screenKey],
  );

  const trackBanner = useCallback(
    (sk: FestivalScreenKey) => {
      if (!campaign) return;
      trackFestivalInteraction({ campaignId: campaign.id, eventType: 'BANNER_CLICKED', screenKey: sk });
    },
    [campaign],
  );

  const value = useMemo<FestivalContextValue>(
    () => ({
      campaign,
      screenKey,
      screenRule,
      palette,
      setCurrentRouteName: (name) => setRouteName(name ?? 'Home'),
      trackBanner,
      refreshFestival,
    }),
    [campaign, screenKey, screenRule, palette, trackBanner, refreshFestival],
  );

  const bgAssetUrl = campaign?.assets.find((a) => a.kind === 'BACKGROUND_ARTWORK')?.url ?? null;
  const decoAssetUrl = campaign?.assets.find((a) => a.kind === 'DECORATIVE_ICON')?.url ?? null;

  return (
    <FestivalContext.Provider value={value}>
      <View style={styles.root}>
        {children}

        {/* App-wide non-interactive festive background artwork + lightweight particles */}
        {!suppressOverlays && campaign && palette && screenRule.enabled ? (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            {screenRule.showDecorations && campaign.theme.backgroundStyle.mode !== 'NONE' ? (
              <View
                style={[
                  StyleSheet.absoluteFill,
                  {
                    backgroundColor: palette.backgroundTint,
                    opacity: Math.min(0.22, Math.max(0.08, campaign.theme.backgroundStyle.tintOpacity || 0.1)),
                  },
                ]}
              />
            ) : null}
            {screenRule.showDecorations && campaign.theme.backgroundStyle.mode !== 'NONE' && bgAssetUrl && !bgBroken ? (
              <Image
                source={{ uri: bgAssetUrl }}
                style={[
                  StyleSheet.absoluteFill,
                  {
                    opacity: isDark
                      ? Math.min(0.26, Math.max(0.16, campaign.theme.backgroundStyle.tintOpacity || 0.16))
                      : Math.min(0.14, Math.max(0.09, campaign.theme.backgroundStyle.tintOpacity || 0.1)),
                  },
                ]}
                resizeMode="cover"
                onError={() => setBgBroken(true)}
              />
            ) : null}
            <FestivalAnimations
              enabled={screenRule.showAnimations}
              effects={campaign.theme.animations.effects}
              speed={campaign.theme.animations.speed}
              density={campaign.theme.animations.density}
              accentColor={palette.accent}
              secondaryColor={palette.secondary}
              customAssetUrl={decoAssetUrl}
            />
          </View>
        ) : null}

        <FestivalGreetingModal
          visible={!suppressOverlays && greetingVisible}
          campaign={campaign}
          palette={palette}
          onClose={handleCloseGreeting}
          onCtaPress={handleGreetingCta}
        />
      </View>
    </FestivalContext.Provider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
