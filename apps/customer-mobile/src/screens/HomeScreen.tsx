import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bell,
  CarFront,
  CheckCircle2,
  ChevronRight,
  CircleDot,
  Clock,
  Cpu,
  Disc,
  HelpCircle,
  KeyRound,
  MapPin,
  Menu,
  Recycle,
  Shield,
  ShieldCheck,
  Tag,
  Truck,
  Wind,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react-native';
import { useSidebar } from '../components/AppSidebar';
import { BrandLogo } from '../components/BrandLogo';
import { HomeBanners } from '../components/HomeBanners';
import { HubMedia } from '../components/HubMedia';
import { useTabBarScroll } from '../components/TabBarVisibility';
import { PriceBlock } from '../components/PriceBlock';
import { NotificationsModal } from '../components/NotificationsModal';
import { comingSoonMessage, isFeatureOpen } from '../constants/features';
import { INSPECTION_POINT, INSPECTION_POINTS } from '../constants/inspection';
import { CustomerButton } from '../components/customer-ui';
import { customer } from '../services/customer';
import { describeAge } from '../services/inventory-offline';
import { destinationForItem, destinationForScreen, type Destination, type ScreenName } from '../services/home-content';
import { fetchServiceCategories, type ServiceIssueCategory } from '../services/service-api';
import { readSellDraft, sellDraftKey } from '../services/sell-draft';
import {
  clearAllNotifications,
  dismissNotification,
  fetchUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  openAppLink,
  type InAppNotification,
} from '../services/notifications';
import { useAuth } from '../auth/AuthProvider';
import { useHomeContent } from '../hooks/useHomeContent';
import { useRatingPrompt } from '../hooks/useRatingPrompt';
import { useAppTheme } from '../theme';
import { FestivalBannerCard, FestivalHeaderDecoration } from '../components/festival/FestivalDecorations';
import { useFestival } from '../components/festival/FestivalProvider';
import { useTabScreenBottomPadding } from '../layout/safe-layout';
import { formatPrice } from '../format';
import type { Tabs } from '../navigation/types';
import type { VehicleSummary } from '../types';

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  REGULAR_SERVICE: Wrench,
  AC_SERVICE: Wind,
  BATTERY_STARTING: Zap,
  BRAKE_ISSUE: Disc,
  TYRES_WHEELS: CircleDot,
  NOISE_VIBRATION: Activity,
  ENGINE_OVERHEATING: AlertTriangle,
  ELECTRICAL_ISSUE: Cpu,
  BODY_PAINT: Shield,
  OTHER_PROBLEM: HelpCircle,
};

const FALLBACK_SERVICES: Array<{
  categoryKey: string;
  title: string;
  description: string;
  fixedPackageAvailable: boolean;
  packagePricePaise?: string | null;
}> = [
  {
    categoryKey: 'REGULAR_SERVICE',
    title: 'Periodic Service',
    description: 'Engine oil, filters & multi-system hub checkup.',
    fixedPackageAvailable: false,
  },
  {
    categoryKey: 'AC_SERVICE',
    title: 'AC & Cooling',
    description: 'Gas refill, coil cleaning & cabin airflow diagnosis.',
    fixedPackageAvailable: false,
  },
  {
    categoryKey: 'BRAKE_ISSUE',
    title: 'Brakes & Suspension',
    description: 'Pad replacement, rotor check & ride stability test.',
    fixedPackageAvailable: false,
  },
  {
    categoryKey: 'BATTERY_STARTING',
    title: 'Battery & Electricals',
    description: 'Cranking health check, alternator & fault scan.',
    fixedPackageAvailable: false,
  },
];

const SECONDARY_ACTIONS: Array<{
  screen: ScreenName;
  title: string;
  subtitle: string;
  full: string;
  Icon: LucideIcon;
  feature?: 'rental';
}> = [
  { screen: 'BUY', title: 'Buy Certified', subtitle: `${INSPECTION_POINT} inspected`, full: 'Buy a car', Icon: CarFront },
  { screen: 'SELL', title: 'Sell Your Car', subtitle: 'Instant valuation', full: 'Sell a car', Icon: Tag },
  { screen: 'RENTAL', title: 'Rent a Car', subtitle: 'Self-drive fleet', full: 'Rent a car', Icon: KeyRound, feature: 'rental' },
  { screen: 'SCRAP', title: 'Scrap Vehicle', subtitle: 'Authorized EOL', full: 'Scrap a car', Icon: Recycle },
];

export function HomeScreen({ navigation }: BottomTabScreenProps<Tabs, 'Home'>) {
  const tabBottomPadding = useTabScreenBottomPadding();
  const tabBarScroll = useTabBarScroll();
  const { state, profile } = useAuth();
  const { openSidebar } = useSidebar();
  const { theme, isDark } = useAppTheme();
  const { campaign, palette, screenRule } = useFestival();
  const c = theme.colors;

  const [cars, setCars] = useState<VehicleSummary[]>([]);
  const [serviceCategories, setServiceCategories] = useState<ServiceIssueCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [offlineSince, setOfflineSince] = useState<number | null>(null);
  const [draft, setDraft] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<InAppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const root = navigation.getParent();
  const home = useHomeContent(profile?.preferredCity?.trim() ?? '');
  useRatingPrompt(state === 'signed-in');

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setLoading(true);
      setError('');
      setNotifications([]);
      setUnread(0);
      setDraft(false);

      customer
        .inventory({ limit: 4, sort: 'newest' })
        .then((result) => {
          if (!active) return;
          setCars(result.items);
          setOfflineSince(result.fromCache ? result.syncedAt ?? 0 : null);
        })
        .catch(() => {
          if (active) setError('Could not load cars. Pull down to refresh.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });

      fetchServiceCategories()
        .then((cats) => {
          if (active && Array.isArray(cats)) setServiceCategories(cats);
        })
        .catch(() => {});

      readSellDraft(sellDraftKey(profile?.id))
        .then((value) => {
          if (active) setDraft(Boolean(value));
        })
        .catch(() => {});

      if (state === 'signed-in') {
        fetchUserNotifications(30).then((result) => {
          if (active) {
            setNotifications(result.items);
            setUnread(result.unreadCount);
          }
        });
      }

      return () => {
        active = false;
      };
    }, [profile?.id, state]),
  );

  const refresh = async () => {
    setLoading(true);
    setError('');
    try {
      const [result, cats] = await Promise.all([
        customer.inventory({ limit: 4, sort: 'newest' }),
        fetchServiceCategories().catch(() => null),
      ]);
      setCars(result.items);
      setOfflineSince(result.fromCache ? result.syncedAt ?? 0 : null);
      if (Array.isArray(cats)) setServiceCategories(cats);
    } catch {
      setError('Could not load cars. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const ctx = { signedIn: state === 'signed-in', rentalOpen: isFeatureOpen('rental') };

  const go = (destination: Destination, serviceCategoryKey?: string) => {
    const navigator = root as unknown as { navigate: (name: string, params?: unknown) => void } | undefined;
    switch (destination.type) {
      case 'signin':
        navigation.navigate('Account');
        return;
      case 'tab':
        navigation.navigate(destination.name);
        return;
      case 'root':
        if (destination.name === 'ServiceHome' && serviceCategoryKey) {
          navigator?.navigate('ServiceHome', { preselectedCategoryKey: serviceCategoryKey });
        } else {
          navigator?.navigate(destination.name);
        }
        return;
      case 'vehicle':
        navigator?.navigate('Vehicle', { listingId: destination.listingId });
        return;
      case 'url':
        void Linking.openURL(destination.url).catch(() => Alert.alert('Could not open the link', 'Please try again later.'));
        return;
      case 'comingSoon': {
        const message = comingSoonMessage(destination.feature);
        Alert.alert(message.title, message.body, [{ text: 'Got it' }]);
        return;
      }
      case 'none':
        return;
    }
  };

  const displayedServices = useMemo(() => {
    const source = serviceCategories.length > 0 ? serviceCategories : FALLBACK_SERVICES;
    return source.slice(0, 4);
  }, [serviceCategories]);

  const serviceRows = useMemo(() => {
    const rows: Array<typeof displayedServices> = [];
    for (let i = 0; i < displayedServices.length; i += 2) {
      rows.push(displayedServices.slice(i, i + 2));
    }
    return rows;
  }, [displayedServices]);

  const secondaryRows = useMemo(() => {
    const rows: Array<typeof SECONDARY_ACTIONS> = [];
    for (let i = 0; i < SECONDARY_ACTIONS.length; i += 2) {
      rows.push(SECONDARY_ACTIONS.slice(i, i + 2));
    }
    return rows;
  }, []);

  const handleFestivalRoute = (target: string) => {
    switch (target.toUpperCase()) {
      case 'BUY':
        navigation.navigate('Explore');
        break;
      case 'GARAGE':
        navigation.navigate('Garage');
        break;
      case 'ACTIVITY':
        navigation.navigate('Activity');
        break;
      case 'ACCOUNT':
      case 'PROFILE':
        navigation.navigate('Account');
        break;
      case 'SERVICE':
        go(destinationForScreen('SERVICE', ctx));
        break;
      case 'SELL':
        go(destinationForScreen('SELL', ctx));
        break;
      case 'RENTAL':
        go(destinationForScreen('RENTAL', ctx));
        break;
      case 'SCRAP':
        root?.navigate('ScrapRequest');
        break;
      case 'SUPPORT':
        root?.navigate('Support');
        break;
      default:
        break;
    }
  };

  const bannerPlacement = campaign?.theme.banner.placement ?? 'TOP';
  const festiveHeaderAccent = Boolean(campaign && screenRule.showDecorations && palette);

  const greeting = profile?.displayName
    ? `Hi, ${profile.displayName.split(' ')[0]}`
    : 'Welcome to V MOTIV';
  const citySubtitle = profile?.preferredCity?.trim()
    ? `${profile.preferredCity.trim()} · Hub & Doorstep Car Care`
    : 'Hub Servicing, Repairs & Certified Cars';

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: c.background }]} edges={['top', 'left', 'right']}>
      <ScrollView
        {...tabBarScroll}
        contentContainerStyle={[styles.scroll, { paddingBottom: tabBottomPadding }]}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void refresh()} tintColor={c.brandAccent} />}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Top Bar ── */}
        <View
          style={[
            styles.topBar,
            {
              backgroundColor: festiveHeaderAccent && palette ? palette.navBg : c.surface,
              borderColor: festiveHeaderAccent && palette ? (palette.cardBorder || c.border) : c.border,
            },
          ]}
        >
          <View style={styles.topBarLeft}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open navigation menu"
              onPress={openSidebar}
              style={({ pressed }) => [styles.menuBtn, pressed && { opacity: 0.6 }]}
            >
              <Menu size={22} color={isDark ? '#F7B503' : c.textPrimary} />
            </Pressable>
            <BrandLogo size={28} bodyColor={isDark ? '#FFFFFF' : c.brandNavy} />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Notifications${unread > 0 ? `, ${unread} unread` : ''}`}
            onPress={() => (state === 'signed-in' ? setNotificationsOpen(true) : navigation.navigate('Account'))}
            style={({ pressed }) => [styles.bellBtn, pressed && { opacity: 0.6 }]}
          >
            <Bell size={22} color={isDark ? '#FFFFFF' : c.textPrimary} />
            {unread > 0 && (
              <View style={[styles.badge, { backgroundColor: c.brandAccent }]}>
                <Text style={[styles.badgeText, { color: c.brandNavy }]}>{unread > 9 ? '9+' : unread}</Text>
              </View>
            )}
          </Pressable>
        </View>
        <FestivalHeaderDecoration />

        {/* ── Greeting & Garage Shortcut ── */}
        <View style={styles.greetRow}>
          <View style={styles.greetCopy}>
            <Text accessibilityRole="header" style={[styles.greetText, { color: c.textPrimary }]}>
              {greeting}
            </Text>
            <Text numberOfLines={1} style={[styles.greetSub, { color: c.textSecondary }]}>
              {citySubtitle}
            </Text>
          </View>
          {state === 'signed-in' ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open My Garage"
              onPress={() => navigation.navigate('Garage')}
              style={({ pressed }) => [
                styles.garagePill,
                { backgroundColor: c.surface, borderColor: c.border },
                pressed && { opacity: 0.8 },
              ]}
            >
              <CarFront size={15} color={isDark ? c.brandAccent : c.brandNavy} />
              <Text style={[styles.garagePillText, { color: c.textPrimary }]}>Garage</Text>
            </Pressable>
          ) : null}
        </View>

        {bannerPlacement !== 'BELOW_HERO' ? (
          <FestivalBannerCard
            compact={bannerPlacement === 'FLOATING_STRIP'}
            onNavigateScreen={handleFestivalRoute}
          />
        ) : null}

        {/* ── Promotional Banners (First section after greeting) ── */}
        <HomeBanners items={home.banners} onOpen={(item) => go(destinationForItem(item, ctx))} />

        {/* ── Flagship Hero Card: Car Service (Primary Business) ── */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Car Service. Book certified doorstep pickup, workshop diagnostics, and hub servicing."
          onPress={() => go(destinationForScreen('SERVICE', ctx))}
          style={({ pressed }) => [
            styles.heroCard,
            {
              backgroundColor: c.surface,
              borderColor: c.brandAccent,
              shadowColor: isDark ? '#000000' : '#061A38',
            },
            pressed && { opacity: 0.94 },
          ]}
        >
          <View style={styles.heroHeaderRow}>
            <View
              style={[
                styles.heroBadge,
                {
                  backgroundColor: isDark ? 'rgba(247, 181, 3, 0.16)' : '#FFF5D6',
                  borderColor: isDark ? 'rgba(247, 181, 3, 0.35)' : '#FDE68A',
                },
              ]}
            >
              <Wrench size={12} color={isDark ? c.brandAccent : c.brandNavy} />
              <Text style={[styles.heroBadgeText, { color: isDark ? c.brandAccent : c.brandNavy }]}>
                PRIMARY SERVICE · HUB &amp; DOORSTEP
              </Text>
            </View>
            <View
              style={[
                styles.heroIconWrap,
                { backgroundColor: isDark ? 'rgba(247, 181, 3, 0.14)' : '#FFF5D6' },
              ]}
            >
              <Wrench size={20} color={isDark ? c.brandAccent : c.brandNavy} />
            </View>
          </View>

          <View style={styles.heroBody}>
            <Text style={[styles.heroTitle, { color: c.textPrimary }]}>Certified Car Service &amp; Care</Text>
            <Text style={[styles.heroSubtitle, { color: c.textSecondary }]}>
              Doorstep pickup &amp; return, digital workshop diagnostics, upfront estimates, and hub quality checks.
            </Text>
          </View>

          <View style={styles.heroPerksRow}>
            <View style={[styles.heroPerkPill, { backgroundColor: c.surfaceSecondary, borderColor: c.border }]}>
              <Truck size={13} color={isDark ? c.brandAccent : c.brandNavy} />
              <Text style={[styles.heroPerkText, { color: c.textPrimary }]}>Pickup &amp; Return</Text>
            </View>
            <View style={[styles.heroPerkPill, { backgroundColor: c.surfaceSecondary, borderColor: c.border }]}>
              <CheckCircle2 size={13} color={isDark ? c.brandAccent : c.brandNavy} />
              <Text style={[styles.heroPerkText, { color: c.textPrimary }]}>Upfront Estimate</Text>
            </View>
            <View style={[styles.heroPerkPill, { backgroundColor: c.surfaceSecondary, borderColor: c.border }]}>
              <ShieldCheck size={13} color={isDark ? c.brandAccent : c.brandNavy} />
              <Text style={[styles.heroPerkText, { color: c.textPrimary }]}>Hub QC</Text>
            </View>
          </View>

          <View style={[styles.heroCta, { backgroundColor: c.brandAccent }]}>
            <Text style={[styles.heroCtaText, { color: c.brandNavy }]}>Book Car Service</Text>
            <ArrowRight size={18} color={c.brandNavy} />
          </View>
        </Pressable>

        {bannerPlacement === 'BELOW_HERO' ? (
          <FestivalBannerCard onNavigateScreen={handleFestivalRoute} />
        ) : null}

        {/* ── Popular Car Services (2x2 Grid) ── */}
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeader}>
            <View>
              <Text accessibilityRole="header" style={[styles.sectionTitle, { color: c.textPrimary }]}>
                Car Service Categories
              </Text>
              <Text style={[styles.sectionSub, { color: c.textSecondary }]}>
                Pick a service package or workshop inspection
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="View all car services"
              onPress={() => go(destinationForScreen('SERVICE', ctx))}
              style={({ pressed }) => [styles.sectionLinkWrap, pressed && { opacity: 0.7 }]}
            >
              <Text style={[styles.sectionLink, { color: isDark ? c.brandAccent : c.brandNavy }]}>All services</Text>
              <ChevronRight size={15} color={isDark ? c.brandAccent : c.brandNavy} />
            </Pressable>
          </View>

          <View style={styles.gridWrap}>
            {serviceRows.map((row, rowIndex) => (
              <View key={`srv-row-${rowIndex}`} style={styles.gridRow}>
                {row.map((cat) => {
                  const Icon = CATEGORY_ICONS[cat.categoryKey] || Wrench;
                  const fixedPrice = cat.fixedPackageAvailable && cat.packagePricePaise ? formatPrice(cat.packagePricePaise) : null;
                  return (
                    <Pressable
                      key={cat.categoryKey}
                      accessibilityRole="button"
                      accessibilityLabel={`${cat.title}. ${cat.description}`}
                      onPress={() => go(destinationForScreen('SERVICE', ctx), cat.categoryKey)}
                      style={({ pressed }) => [
                        styles.serviceCatCard,
                        { backgroundColor: c.surface, borderColor: c.border },
                        pressed && { opacity: 0.86 },
                      ]}
                    >
                      <View style={styles.serviceCatTop}>
                        <View
                          style={[
                            styles.serviceCatIcon,
                            { backgroundColor: isDark ? 'rgba(247,181,3,0.14)' : '#FFF5D6' },
                          ]}
                        >
                          <Icon size={20} color={isDark ? c.brandAccent : c.brandNavy} />
                        </View>
                        <View
                          style={[
                            styles.serviceCatTag,
                            {
                              backgroundColor: fixedPrice
                                ? c.successBackground
                                : isDark
                                ? 'rgba(255,255,255,0.06)'
                                : c.surfaceSecondary,
                            },
                          ]}
                        >
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.serviceCatTagText,
                              { color: fixedPrice ? c.success : c.textSecondary },
                            ]}
                          >
                            {fixedPrice ? `From ${fixedPrice}` : 'Hub Estimate'}
                          </Text>
                        </View>
                      </View>
                      <Text numberOfLines={2} style={[styles.serviceCatTitle, { color: c.textPrimary }]}>
                        {cat.title}
                      </Text>
                      <Text numberOfLines={2} style={[styles.serviceCatDesc, { color: c.textSecondary }]}>
                        {cat.description}
                      </Text>
                    </Pressable>
                  );
                })}
                {row.length === 1 ? <View style={{ flex: 1 }} /> : null}
              </View>
            ))}
          </View>
        </View>

        {/* ── Other V MOTIV Offerings (2x2 Card Grid) ── */}
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeader}>
            <View>
              <Text accessibilityRole="header" style={[styles.sectionTitle, { color: c.textPrimary }]}>
                Buy, Sell, Rent &amp; Scrap
              </Text>
              <Text style={[styles.sectionSub, { color: c.textSecondary }]}>
                Complete vehicle lifecycle with V MOTIV
              </Text>
            </View>
          </View>

          <View style={styles.gridWrap}>
            {secondaryRows.map((row, rowIndex) => (
              <View key={`sec-row-${rowIndex}`} style={styles.gridRow}>
                {row.map(({ screen, title, subtitle, full, Icon, feature }) => {
                  const soon = feature ? !isFeatureOpen(feature) : false;
                  return (
                    <Pressable
                      key={screen}
                      accessibilityRole="button"
                      accessibilityLabel={`${full}${soon ? ', coming soon' : ''}`}
                      onPress={() => go(destinationForScreen(screen, ctx))}
                      style={({ pressed }) => [
                        styles.actionCard,
                        { backgroundColor: c.surface, borderColor: c.border },
                        pressed && { opacity: 0.86 },
                      ]}
                    >
                      <View style={styles.actionCardTop}>
                        <View
                          style={[
                            styles.actionCardIcon,
                            {
                              backgroundColor: isDark ? 'rgba(247,181,3,0.14)' : '#FFF5D6',
                              opacity: soon ? 0.65 : 1,
                            },
                          ]}
                        >
                          <Icon size={20} color={isDark ? c.brandAccent : c.brandNavy} />
                        </View>
                        {soon ? (
                          <View style={[styles.soonBadge, { backgroundColor: c.brandAccent }]}>
                            <Text style={[styles.soonText, { color: c.brandNavy }]}>SOON</Text>
                          </View>
                        ) : (
                          <ChevronRight size={17} color={c.textMuted} />
                        )}
                      </View>
                      <Text numberOfLines={1} style={[styles.actionCardTitle, { color: c.textPrimary }]}>
                        {title}
                      </Text>
                      <Text numberOfLines={1} style={[styles.actionCardSub, { color: c.textSecondary }]}>
                        {subtitle}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>
        </View>

        {/* ── Sell Form Draft Resume ── */}
        {draft && (
          <View style={[styles.draftCard, { backgroundColor: c.surface, borderColor: c.brandAccent }]}>
            <View style={styles.draftLeft}>
              <View style={[styles.draftIconWrap, { backgroundColor: isDark ? 'rgba(247,181,3,0.14)' : '#FFF5D6' }]}>
                <Clock size={18} color={isDark ? c.brandAccent : c.brandNavy} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.draftTitle, { color: c.textPrimary }]}>Saved sell evaluation</Text>
                <Text style={[styles.draftBody, { color: c.textSecondary }]}>Pick up where you left off.</Text>
              </View>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Resume saved sell form"
              onPress={() => go(destinationForScreen('SELL', ctx))}
              style={({ pressed }) => [
                styles.draftCta,
                { backgroundColor: c.brandAccent },
                pressed && { opacity: 0.85 },
              ]}
            >
              <Text style={[styles.draftCtaText, { color: c.brandNavy }]}>Resume</Text>
            </Pressable>
          </View>
        )}

        {/* ── Hub Photos & Videos (managed by Operations) ── */}
        <HubMedia videos={home.hubVideos} photos={home.hubPhotos} />

        {/* ── Recently Listed Certified Cars ── */}
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeader}>
            <View>
              <Text accessibilityRole="header" style={[styles.sectionTitle, { color: c.textPrimary }]}>
                Certified Pre-Owned Cars
              </Text>
              <Text style={[styles.sectionSub, { color: c.textSecondary }]}>
                {INSPECTION_POINT} inspected vehicles ready to drive
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Explore all cars"
              onPress={() => navigation.navigate('Explore')}
              style={({ pressed }) => [styles.sectionLinkWrap, pressed && { opacity: 0.7 }]}
            >
              <Text style={[styles.sectionLink, { color: isDark ? c.brandAccent : c.brandNavy }]}>See all</Text>
              <ChevronRight size={15} color={isDark ? c.brandAccent : c.brandNavy} />
            </Pressable>
          </View>

          {loading && <ActivityIndicator accessibilityLabel="Loading cars" color={c.brandAccent} style={{ marginVertical: 12 }} />}

          {offlineSince !== null ? (
            <Text accessibilityRole="alert" style={[styles.emptyText, { color: c.textMuted }]}>
              You're offline - showing saved cars (updated {describeAge(offlineSince)}).
            </Text>
          ) : null}

          {error ? (
            <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
              <Text accessibilityRole="alert" style={[styles.cardBody, { color: c.error }]}>
                {error}
              </Text>
              <CustomerButton secondary title="Try again" onPress={() => void refresh()} />
            </View>
          ) : null}

          {!loading && !error && cars.length === 0 && (
            <Text style={[styles.emptyText, { color: c.textMuted }]}>No cars published right now. Check back soon.</Text>
          )}

          {cars.map((car) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`View ${car.title}, priced at ${formatPrice(car.pricePaise)}`}
              key={car.id}
              onPress={() => root?.navigate('Vehicle', { listingId: car.id })}
              style={({ pressed }) => [
                styles.vehicleCard,
                { backgroundColor: c.surface, borderColor: c.border },
                pressed && { opacity: 0.88 },
              ]}
            >
              <View style={[styles.vehicleMediaWrap, { backgroundColor: isDark ? c.surfaceSecondary : c.brandNavy }]}>
                {car.media[0]?.url ? (
                  <Image
                    source={{ uri: car.media[0].url }}
                    accessibilityLabel={car.title}
                    style={styles.vehicleImage}
                    resizeMode="cover"
                  />
                ) : (
                  <View style={[styles.vehicleImagePlaceholder, { backgroundColor: c.surfaceSecondary }]}>
                    <CarFront size={38} color={c.textMuted} accessibilityElementsHidden />
                    <Text style={[styles.vehicleImagePlaceholderText, { color: c.textMuted }]}>Photos in inspection</Text>
                  </View>
                )}

                {car.isHeld ? (
                  <View style={[styles.vehicleBadge, styles.holdBadge]}>
                    <Text style={styles.holdBadgeText}>UNDER HOLD</Text>
                  </View>
                ) : (
                  <View style={styles.vehicleBadge}>
                    <CheckCircle2 size={11} color={c.brandAccent} />
                    <Text style={[styles.vehicleBadgeText, { color: c.brandAccent }]}>{INSPECTION_POINTS}-PT CERTIFIED</Text>
                  </View>
                )}

                <View style={styles.vehicleCityPill}>
                  <MapPin size={11} color="#FFFFFF" />
                  <Text style={styles.vehicleCityText}>{car.vehicle.city || 'V MOTIV HUB'}</Text>
                </View>
              </View>

              <View style={styles.vehicleInfo}>
                <View style={styles.vehicleHeaderRow}>
                  <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text numberOfLines={1} style={[styles.vehicleTitle, { color: c.textPrimary }]}>
                      {car.vehicle.manufacturingYear} {car.vehicle.make} {car.vehicle.model}
                    </Text>
                    <Text numberOfLines={1} style={[styles.vehicleMeta, { color: c.textSecondary }]}>
                      {car.vehicle.variant || 'Standard'}
                    </Text>
                  </View>
                  <PriceBlock
                    pricePaise={car.pricePaise}
                    originalPricePaise={car.originalPricePaise}
                    discountPercent={car.discountPercent}
                  />
                </View>

                <View style={[styles.vehicleSpecBar, { backgroundColor: c.surfaceSecondary, borderColor: c.border }]}>
                  <Text numberOfLines={1} style={[styles.specBarText, { color: c.textSecondary }]}>
                    {car.vehicle.odometerKm.toLocaleString('en-IN')} km  •  {car.vehicle.fuelType}  •  {car.vehicle.transmission}
                  </Text>
                </View>
              </View>
            </Pressable>
          ))}

          {!loading && cars.length > 0 && (
            <CustomerButton
              secondary
              title="Explore all cars"
              onPress={() => navigation.navigate('Explore')}
            />
          )}
        </View>
      </ScrollView>

      <NotificationsModal
        visible={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        notifications={notifications}
        unreadCount={unread}
        onMarkAsRead={async (id) => {
          if (await markNotificationRead(id)) {
            setNotifications((items) => items.map((n) => (n.id === id ? { ...n, read: true } : n)));
            setUnread((n) => Math.max(0, n - 1));
          }
        }}
        onMarkAllAsRead={async () => {
          if (await markAllNotificationsRead()) {
            setNotifications((items) => items.map((n) => ({ ...n, read: true })));
            setUnread(0);
          }
        }}
        onDismiss={async (id) => {
          if (await dismissNotification(id)) {
            const wasUnread = notifications.some((n) => n.id === id && !n.read);
            setNotifications((items) => items.filter((n) => n.id !== id));
            if (wasUnread) setUnread((n) => Math.max(0, n - 1));
          }
        }}
        onClearAll={async () => {
          if (await clearAllNotifications()) {
            setNotifications([]);
            setUnread(0);
          }
        }}
        onSelectNotification={async (n) => {
          setNotificationsOpen(false);
          const selling = /^vmotiv:\/\/selling\/([a-zA-Z0-9-]+)$/.exec(n.deepLink || '');
          const vehicle = /^vmotiv:\/\/vehicles\/([a-zA-Z0-9-]+)$/.exec(n.deepLink || '');
          const isConnect = (n.eventType || '').startsWith('CONNECT') || (n.deepLink || '').includes('garage');
          if (isConnect) navigation.navigate('Garage');
          else if (selling) root?.navigate('SellingRequestDetails', { leadId: selling[1] });
          else if (vehicle) root?.navigate('Vehicle', { listingId: vehicle[1] });
          else if (openAppLink(n.deepLink)) return;
          else navigation.navigate('Activity');
        }}
        title="Notifications"
        subtitle="Your request updates"
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: {
    paddingHorizontal: 20,
    paddingTop: 12,
    gap: 20,
    paddingBottom: 110,
  },
  topBar: {
    borderRadius: 16,
    paddingHorizontal: 18,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
  },
  topBarLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  menuBtn: {
    padding: 4,
    marginLeft: -4,
    borderRadius: 8,
  },
  bellBtn: {
    minWidth: 40,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: 2,
    right: 2,
    borderRadius: 10,
    minWidth: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '800',
  },

  greetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  greetCopy: {
    flex: 1,
    gap: 2,
  },
  greetText: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  greetSub: {
    fontSize: 13,
    fontWeight: '500',
  },
  garagePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  garagePillText: {
    fontSize: 13,
    fontWeight: '700',
  },

  heroCard: {
    borderRadius: 22,
    borderWidth: 1.5,
    padding: 18,
    gap: 14,
    shadowColor: '#061A38',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 14,
    elevation: 4,
  },
  heroHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  heroBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  heroBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  heroIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroBody: {
    gap: 4,
  },
  heroTitle: {
    fontSize: 21,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  heroSubtitle: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '500',
  },
  heroPerksRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  heroPerkPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  heroPerkText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  heroCta: {
    height: 48,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  heroCtaText: {
    fontSize: 15.5,
    fontWeight: '800',
  },

  sectionBlock: {
    gap: 12,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  sectionSub: {
    fontSize: 12.5,
    fontWeight: '500',
    marginTop: 2,
  },
  sectionLinkWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingVertical: 2,
  },
  sectionLink: {
    fontSize: 13.5,
    fontWeight: '700',
  },

  gridWrap: {
    gap: 10,
  },
  gridRow: {
    flexDirection: 'row',
    gap: 10,
  },

  serviceCatCard: {
    flex: 1,
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 8,
    minHeight: 136,
  },
  serviceCatTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  serviceCatIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  serviceCatTag: {
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 3,
    flexShrink: 1,
  },
  serviceCatTagText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  serviceCatTitle: {
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 20,
  },
  serviceCatDesc: {
    fontSize: 12,
    lineHeight: 17,
  },

  actionCard: {
    flex: 1,
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 6,
  },
  actionCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  actionCardIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionCardTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  actionCardSub: {
    fontSize: 12,
    fontWeight: '500',
  },
  soonBadge: {
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  soonText: {
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.5,
  },

  draftCard: {
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  draftLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  draftIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  draftTitle: {
    fontSize: 14.5,
    fontWeight: '700',
  },
  draftBody: {
    fontSize: 12.5,
    marginTop: 1,
  },
  draftCta: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
  },
  draftCtaText: {
    fontSize: 13,
    fontWeight: '800',
  },

  card: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 20,
    gap: 12,
  },
  cardBody: {
    fontSize: 15,
    lineHeight: 22,
  },

  vehicleCard: {
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
  },
  vehicleMediaWrap: {
    position: 'relative',
  },
  vehicleImage: {
    width: '100%',
    aspectRatio: 16 / 9,
  },
  vehicleImagePlaceholder: {
    minHeight: 150,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  vehicleImagePlaceholderText: {
    fontSize: 12,
    fontWeight: '600',
  },
  vehicleBadge: {
    position: 'absolute',
    top: 12,
    left: 12,
    backgroundColor: 'rgba(6, 26, 56, 0.88)',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  vehicleBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  holdBadge: {
    backgroundColor: 'rgba(220, 38, 38, 0.9)',
  },
  holdBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  vehicleCityPill: {
    position: 'absolute',
    bottom: 10,
    left: 12,
    backgroundColor: 'rgba(6, 26, 56, 0.78)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  vehicleCityText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  vehicleInfo: {
    padding: 15,
    gap: 10,
  },
  vehicleHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  vehicleTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  vehicleMeta: {
    fontSize: 13,
    fontWeight: '500',
    marginTop: 2,
  },
  vehicleSpecBar: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  specBarText: {
    fontSize: 12,
    fontWeight: '600',
  },
  emptyText: {
    fontSize: 15,
    textAlign: 'center',
    paddingVertical: 8,
  },
});
