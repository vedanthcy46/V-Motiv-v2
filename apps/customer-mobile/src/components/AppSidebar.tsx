import React, {
  createContext,
  useContext,
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
  type ReactNode,
} from 'react';
import {
  Alert,
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  TouchableOpacity,
  Animated,
  Dimensions,
  Platform,
  BackHandler,
  Keyboard,
  Modal,
  PanResponder,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { confirmAction, ConfirmModalPortal } from './ConfirmModal';
import {
  ArrowRight,
  X,
  House,
  CarFront,
  KeyRound,
  Wrench,
  Tag,
  Warehouse,
  ClipboardList,
  Bookmark,
  MapPin,
  PhoneCall,
  CircleUserRound,
  ChevronRight,
  ShieldCheck,
  LogOut,
  LogIn,
  Recycle,
  Sparkles,
  type LucideIcon,
} from 'lucide-react-native';
import { comingSoonMessage, isFeatureOpen } from '../constants/features';
import { useAppTheme } from '../theme';
import { useAuth } from '../auth/AuthProvider';
import { navigate, navigateToTab } from '../navigation/navigationRef';
import type { Tabs, RootStack } from '../navigation/types';
import { safeBottom } from '../layout/safe-layout';
import { INSPECTION_POINT } from '../constants/inspection';
import { useFestival } from './festival/FestivalProvider';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');
const DRAWER_WIDTH = Math.min(324, SCREEN_WIDTH * 0.84);

// ─────────────────────────────────────────────────────────────
// SIDEBAR CONTEXT
// ─────────────────────────────────────────────────────────────
interface SidebarContextType {
  isOpen: boolean;
  openSidebar: () => void;
  closeSidebar: () => void;
  toggleSidebar: () => void;
  isKeyboardVisible: boolean;
}

const SidebarContext = createContext<SidebarContextType>({
  isOpen: false,
  openSidebar: () => {},
  closeSidebar: () => {},
  toggleSidebar: () => {},
  isKeyboardVisible: false,
});

export const useSidebar = () => useContext(SidebarContext);

// ─────────────────────────────────────────────────────────────
// SIDEBAR PROVIDER
// ─────────────────────────────────────────────────────────────
interface SidebarProviderProps {
  children: ReactNode;
}

export function SidebarProvider({ children }: SidebarProviderProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);
  const insets = useSafeAreaInsets();
  const { theme, isDark } = useAppTheme();
  const c = theme.colors;
  const { state, profile, signOut } = useAuth();
  const { campaign, palette, screenRule } = useFestival();
  const festiveDrawer = Boolean(campaign && palette && screenRule.showDecorations);

  const drawerAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => setIsKeyboardVisible(true),
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setIsKeyboardVisible(false),
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const openSidebar = useCallback(() => {
    Keyboard.dismiss();
    setIsOpen(true);
    Animated.spring(drawerAnim, {
      toValue: 1,
      damping: 24,
      mass: 0.8,
      stiffness: 220,
      useNativeDriver: true,
    }).start();
  }, [drawerAnim]);

  const closeSidebar = useCallback(() => {
    Animated.timing(drawerAnim, {
      toValue: 0,
      duration: 210,
      useNativeDriver: true,
    }).start(() => {
      setIsOpen(false);
    });
  }, [drawerAnim]);

  const toggleSidebar = useCallback(() => {
    if (isOpen) closeSidebar();
    else openSidebar();
  }, [isOpen, openSidebar, closeSidebar]);

  useEffect(() => {
    if (!isOpen) return;
    const backSub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeSidebar();
      return true;
    });
    return () => backSub.remove();
  }, [isOpen, closeSidebar]);

  const contextValue = useMemo<SidebarContextType>(
    () => ({
      isOpen,
      openSidebar,
      closeSidebar,
      toggleSidebar,
      isKeyboardVisible,
    }),
    [isOpen, openSidebar, closeSidebar, toggleSidebar, isKeyboardVisible],
  );

  const backdropOpacity = drawerAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 0.6],
  });

  const drawerTranslateX = drawerAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-DRAWER_WIDTH, 0],
  });

  // Edge pull-tab safe vertical bounds
  const minTriggerY = insets.top + 74;
  const maxTriggerY = Math.max(minTriggerY + 120, SCREEN_HEIGHT - insets.bottom - 136);
  const defaultTriggerY = Math.min(Math.max(Math.round(SCREEN_HEIGHT * 0.42), minTriggerY), maxTriggerY);

  const [triggerY, setTriggerY] = useState(defaultTriggerY);
  const triggerYRef = useRef(defaultTriggerY);

  useEffect(() => {
    if (triggerYRef.current < minTriggerY) {
      triggerYRef.current = minTriggerY;
      setTriggerY(minTriggerY);
    } else if (triggerYRef.current > maxTriggerY) {
      triggerYRef.current = maxTriggerY;
      setTriggerY(maxTriggerY);
    }
  }, [minTriggerY, maxTriggerY]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dy) > 5 || gesture.dx > 10,
        onPanResponderMove: (_, gesture) => {
          if (gesture.dx > 28) {
            openSidebar();
            return;
          }
          const nextY = Math.min(Math.max(triggerYRef.current + gesture.dy, minTriggerY), maxTriggerY);
          setTriggerY(nextY);
        },
        onPanResponderRelease: (_, gesture) => {
          if (gesture.dx > 22) {
            openSidebar();
            return;
          }
          const nextY = Math.min(Math.max(triggerYRef.current + gesture.dy, minTriggerY), maxTriggerY);
          triggerYRef.current = nextY;
          setTriggerY(nextY);
        },
      }),
    [openSidebar, minTriggerY, maxTriggerY],
  );

  const handleNavToTab = (tab: keyof Tabs) => {
    closeSidebar();
    setTimeout(() => {
      if (state !== 'signed-in' && tab !== 'Explore') {
        navigateToTab('Account');
        return;
      }
      navigateToTab(tab);
    }, 150);
  };

  const handleNavToStack = (route: keyof RootStack, params?: any) => {
    closeSidebar();
    setTimeout(() => {
      const allowedWithoutAuth = ['Vehicle', 'VehicleGallery', 'InspectionHighlights', 'CitySelection'];
      if (state !== 'signed-in' && !allowedWithoutAuth.includes(route)) {
        navigateToTab('Account');
        return;
      }
      navigate(route, params);
    }, 150);
  };

  const iconTint = isDark ? c.brandAccent : c.brandNavy;
  const iconBoxBg = isDark ? 'rgba(247, 181, 3, 0.12)' : c.surfaceSecondary;
  const mutedChevron = isDark ? c.textMuted : '#94A3B8';

  const renderNavRow = ({
    label,
    subtitle,
    Icon,
    onPress,
    badge,
    disabledStyle,
    rightPill,
  }: {
    label: string;
    subtitle: string;
    Icon: LucideIcon;
    onPress: () => void;
    badge?: string;
    disabledStyle?: boolean;
    rightPill?: string;
  }) => (
    <TouchableOpacity
      key={label}
      style={[styles.navItem, disabledStyle && { opacity: 0.62 }]}
      onPress={onPress}
      accessibilityState={disabledStyle ? { disabled: true } : undefined}
      activeOpacity={0.72}
    >
      <View style={[styles.navIconBox, { backgroundColor: iconBoxBg, borderColor: c.border }]}>
        <Icon size={17} color={iconTint} />
      </View>
      <View style={styles.navTextBox}>
        <View style={styles.navTitleRow}>
          <Text numberOfLines={1} style={[styles.navTitle, { color: c.textPrimary }]}>
            {label}
          </Text>
          {badge ? (
            <View style={[styles.inlineBadge, { backgroundColor: c.brandAccent }]}>
              <Text style={[styles.inlineBadgeText, { color: c.brandNavy }]}>{badge}</Text>
            </View>
          ) : null}
          {rightPill ? (
            <View
              style={[
                styles.cityPill,
                { backgroundColor: isDark ? 'rgba(247, 181, 3, 0.14)' : '#FFF5D6' },
              ]}
            >
              <Text style={[styles.cityPillText, { color: isDark ? c.brandAccent : c.brandNavy }]}>
                {rightPill}
              </Text>
            </View>
          ) : null}
        </View>
        <Text numberOfLines={1} style={[styles.navSubtitle, { color: c.textSecondary }]}>
          {subtitle}
        </Text>
      </View>
      <ChevronRight size={15} color={mutedChevron} />
    </TouchableOpacity>
  );

  return (
    <SidebarContext.Provider value={contextValue}>
      <View style={styles.container}>
        {children}

        {/* ── Minimal Left-Bezel Edge Pull Tab (Option 1) ── */}
        {!isOpen && !isKeyboardVisible && (
          <View
            {...panResponder.panHandlers}
            style={[styles.pullTabHitZone, { top: triggerY }]}
          >
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Open Navigation Menu"
              accessibilityHint="Tap or swipe right to open menu, or drag vertically along the left edge"
              onPress={openSidebar}
              activeOpacity={0.85}
              style={styles.pullTabTouchable}
            >
              <View
                style={[
                  styles.pullTabPill,
                  {
                    backgroundColor: isDark ? 'rgba(17, 39, 68, 0.92)' : 'rgba(6, 26, 56, 0.9)',
                    borderColor: isDark ? 'rgba(247, 181, 3, 0.5)' : 'rgba(247, 181, 3, 0.65)',
                  },
                ]}
              >
                <View style={[styles.pullTabBar, { backgroundColor: c.brandAccent }]} />
              </View>
            </TouchableOpacity>
          </View>
        )}

        {/* ── Sliding Navigation Drawer Modal ── */}
        {isOpen && (
          <Modal
            transparent
            visible={isOpen}
            animationType="none"
            onRequestClose={closeSidebar}
          >
            <View style={styles.drawerModalContainer}>
              <Animated.View style={[styles.backdrop, { opacity: backdropOpacity }]}>
                <Pressable
                  style={StyleSheet.absoluteFill}
                  onPress={closeSidebar}
                  accessibilityLabel="Close navigation drawer"
                />
              </Animated.View>

              <Animated.View
                style={[
                  styles.drawerSheet,
                  {
                    width: DRAWER_WIDTH,
                    backgroundColor: festiveDrawer && palette ? palette.navBg : c.background,
                    borderRightColor: festiveDrawer && palette ? (palette.cardBorder || c.border) : c.border,
                    transform: [{ translateX: drawerTranslateX }],
                    paddingTop: Math.max(insets.top, 14),
                    paddingBottom: safeBottom(insets.bottom, 14),
                  },
                ]}
              >
                {/* ── Header ── */}
                <View style={[styles.drawerHeader, { borderBottomColor: festiveDrawer && palette ? (palette.cardBorder || c.divider) : c.divider }]}>
                  <View style={{ flex: 1 }}>
                    <View style={styles.brandRow}>
                      <Text style={[styles.brandTitle, { color: c.textPrimary }]}>V MOTIV</Text>
                      <View style={[styles.brandPill, { backgroundColor: festiveDrawer && palette ? palette.accent : c.brandAccent }]}>
                        <Text style={[styles.brandPillText, { color: c.brandNavy }]}>AUTO CARE</Text>
                      </View>
                    </View>
                    <Text style={[styles.brandTagline, { color: c.textSecondary }]}>
                      {festiveDrawer && campaign ? `${campaign.name} · ` : ''}Service · Certified Cars · Mobility
                    </Text>
                  </View>

                  <TouchableOpacity
                    onPress={closeSidebar}
                    style={[styles.closeButton, { backgroundColor: c.surfaceSecondary }]}
                    accessibilityLabel="Close menu"
                  >
                    <X size={18} color={c.textPrimary} />
                  </TouchableOpacity>
                </View>

                {/* ── Compact Member Card ── */}
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => handleNavToTab('Account')}
                  style={[styles.profileCard, { backgroundColor: c.surface, borderColor: c.border }]}
                >
                  <View style={[styles.avatarCircle, { backgroundColor: c.brandAccent }]}>
                    <Text style={[styles.avatarInitial, { color: c.brandNavy }]}>
                      {profile?.displayName ? profile.displayName.charAt(0).toUpperCase() : 'V'}
                    </Text>
                  </View>
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={[styles.profileName, { color: c.textPrimary }]} numberOfLines={1}>
                      {profile?.displayName || 'V MOTIV Guest'}
                    </Text>
                    <View style={styles.profileMetaRow}>
                      {state === 'signed-in' ? (
                        <>
                          <ShieldCheck size={12} color={c.success} />
                          <Text style={[styles.profileBadgeText, { color: c.success }]}>Verified Member</Text>
                        </>
                      ) : (
                        <>
                          <Sparkles size={12} color={isDark ? c.brandAccent : c.brandNavy} />
                          <Text style={[styles.profileBadgeText, { color: isDark ? c.brandAccent : c.brandNavy }]}>
                            Tap to Sign In
                          </Text>
                        </>
                      )}
                      {profile?.preferredCity ? (
                        <Text style={[styles.profileCityText, { color: c.textSecondary }]} numberOfLines={1}>
                          · {profile.preferredCity}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                  <ChevronRight size={16} color={mutedChevron} />
                </TouchableOpacity>

                {/* ── Featured Main Business CTA: Car Service ── */}
                <TouchableOpacity
                  activeOpacity={0.88}
                  onPress={() => handleNavToStack('ServiceHome')}
                  style={[
                    styles.serviceHeroTile,
                    {
                      backgroundColor: c.surface,
                      borderColor: c.brandAccent,
                    },
                  ]}
                >
                  <View style={[styles.serviceHeroIcon, { backgroundColor: c.brandAccent }]}>
                    <Wrench size={18} color={c.brandNavy} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={styles.navTitleRow}>
                      <Text style={[styles.serviceHeroTitle, { color: c.textPrimary }]}>Book Car Service</Text>
                      <View style={[styles.inlineBadge, { backgroundColor: c.brandAccent }]}>
                        <Text style={[styles.inlineBadgeText, { color: c.brandNavy }]}>MAIN</Text>
                      </View>
                    </View>
                    <Text style={[styles.serviceHeroSub, { color: c.textSecondary }]} numberOfLines={1}>
                      Doorstep pickup, diagnostics &amp; hub QC
                    </Text>
                  </View>
                  <ArrowRight size={17} color={isDark ? c.brandAccent : c.brandNavy} />
                </TouchableOpacity>

                {/* ── Scrollable Navigation Sections ── */}
                <ScrollView
                  style={styles.navScroll}
                  contentContainerStyle={styles.navScrollContent}
                  showsVerticalScrollIndicator={false}
                  bounces={false}
                >
                  <Text style={[styles.sectionHeading, { color: c.textMuted }]}>MY MOBILITY &amp; BOOKINGS</Text>
                  {renderNavRow({
                    label: 'Home',
                    subtitle: 'Service hub & featured vehicles',
                    Icon: House,
                    onPress: () => handleNavToTab('Home'),
                  })}
                  {renderNavRow({
                    label: 'My Garage',
                    subtitle: 'Vehicles, docs & Connect QR',
                    Icon: Warehouse,
                    onPress: () => handleNavToTab('Garage'),
                  })}
                  {renderNavRow({
                    label: 'Activity & Bookings',
                    subtitle: 'Service jobs, drives & enquiries',
                    Icon: ClipboardList,
                    onPress: () => handleNavToTab('Activity'),
                  })}
                  {renderNavRow({
                    label: 'Saved Addresses',
                    subtitle: 'Pickup & return locations',
                    Icon: MapPin,
                    onPress: () => handleNavToStack('Addresses'),
                  })}
                  {renderNavRow({
                    label: 'Saved Cars Wishlist',
                    subtitle: 'Shortlisted pre-owned cars',
                    Icon: Bookmark,
                    onPress: () => handleNavToStack('Wishlist'),
                  })}

                  <Text style={[styles.sectionHeading, { color: c.textMuted, marginTop: 14 }]}>
                    EXPLORE V MOTIV
                  </Text>
                  {renderNavRow({
                    label: 'Buy Certified Cars',
                    subtitle: `${INSPECTION_POINT} inspected fleet`,
                    Icon: CarFront,
                    onPress: () => handleNavToTab('Explore'),
                  })}
                  {renderNavRow({
                    label: 'Sell Your Car',
                    subtitle: 'Instant evaluation & offer',
                    Icon: Tag,
                    onPress: () => handleNavToStack('Sell'),
                  })}
                  {renderNavRow({
                    label: 'Self-Drive Rentals',
                    subtitle: 'Hourly & daily rental cars',
                    Icon: KeyRound,
                    badge: isFeatureOpen('rental') ? 'NEW' : 'SOON',
                    disabledStyle: !isFeatureOpen('rental'),
                    onPress: () => {
                      if (isFeatureOpen('rental')) {
                        handleNavToStack('RentalHome');
                        return;
                      }
                      const message = comingSoonMessage('rental');
                      Alert.alert(message.title, message.body, [{ text: 'Got it' }]);
                    },
                  })}
                  {renderNavRow({
                    label: 'Scrap a Vehicle',
                    subtitle: 'Authorized EOL disposal',
                    Icon: Recycle,
                    onPress: () => handleNavToStack('ScrapRequest'),
                  })}

                  <Text style={[styles.sectionHeading, { color: c.textMuted, marginTop: 14 }]}>
                    ASSISTANCE &amp; SETTINGS
                  </Text>
                  {renderNavRow({
                    label: 'Explore City',
                    subtitle: 'Switch hub & inventory city',
                    Icon: MapPin,
                    rightPill: profile?.preferredCity || undefined,
                    onPress: () => handleNavToStack('CitySelection'),
                  })}
                  {renderNavRow({
                    label: 'Help & Support',
                    subtitle: 'Support cases & FAQs',
                    Icon: PhoneCall,
                    onPress: () => handleNavToStack('Support'),
                  })}
                  {renderNavRow({
                    label: 'Profile & Settings',
                    subtitle: 'Account, security, terms & privacy',
                    Icon: CircleUserRound,
                    onPress: () => handleNavToTab('Account'),
                  })}
                </ScrollView>

                {/* ── Clean Compact Footer ── */}
                <View style={[styles.drawerFooter, { borderTopColor: c.divider }]}>
                  <View style={styles.footerRow}>
                    <TouchableOpacity
                      onPress={() => handleNavToStack('Support')}
                      activeOpacity={0.8}
                      style={[
                        styles.footerBtn,
                        {
                          backgroundColor: isDark ? 'rgba(247, 181, 3, 0.12)' : '#FFF5D6',
                          borderColor: isDark ? 'rgba(247, 181, 3, 0.35)' : '#FDE68A',
                        },
                      ]}
                    >
                      <PhoneCall size={14} color={iconTint} />
                      <Text numberOfLines={1} style={[styles.footerBtnText, { color: iconTint }]}>
                        Support Desk
                      </Text>
                    </TouchableOpacity>

                    {state === 'signed-in' ? (
                      <TouchableOpacity
                        onPress={() => {
                          void confirmAction({
                            title: 'Sign Out of V MOTIV?',
                            message: 'Your saved searches, bookings, and vehicle alerts will remain available when you sign back in.',
                            confirmText: 'Sign Out',
                            cancelText: 'Cancel',
                            tone: 'danger',
                            icon: 'logout',
                          }).then((ok) => {
                            if (!ok) return;
                            closeSidebar();
                            void signOut();
                          });
                        }}
                        style={[styles.footerBtn, { backgroundColor: c.surface, borderColor: c.border }]}
                        activeOpacity={0.75}
                      >
                        <LogOut size={14} color={c.textSecondary} />
                        <Text style={[styles.footerBtnText, { color: c.textSecondary }]}>Sign Out</Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        onPress={() => handleNavToTab('Account')}
                        style={[styles.footerBtn, { backgroundColor: c.brandAccent, borderColor: c.brandAccent }]}
                        activeOpacity={0.8}
                      >
                        <LogIn size={14} color={c.brandNavy} />
                        <Text style={[styles.footerBtnText, { color: c.brandNavy }]}>Sign In</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                  <Text style={[styles.appVersionText, { color: c.textMuted }]}>V MOTIV Customer</Text>
                </View>
              </Animated.View>
            </View>
            {isOpen ? <ConfirmModalPortal /> : null}
          </Modal>
        )}
      </View>
    </SidebarContext.Provider>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  pullTabHitZone: {
    position: 'absolute',
    left: 0,
    width: 24,
    height: 64,
    justifyContent: 'center',
    alignItems: 'flex-start',
    zIndex: 9999,
  },
  pullTabTouchable: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  pullTabPill: {
    width: 11,
    height: 46,
    borderTopRightRadius: 10,
    borderBottomRightRadius: 10,
    borderWidth: 1,
    borderLeftWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: '#000000',
    shadowOffset: { width: 1, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    opacity: 0.85,
  },
  pullTabBar: {
    width: 3,
    height: 22,
    borderRadius: 2,
  },

  drawerModalContainer: {
    flex: 1,
    flexDirection: 'row',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#000000',
  },
  drawerSheet: {
    height: '100%',
    borderRightWidth: 1,
    elevation: 24,
    shadowColor: '#000000',
    shadowOffset: { width: 6, height: 0 },
    shadowOpacity: 0.4,
    shadowRadius: 20,
    flexDirection: 'column',
  },
  drawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  brandTitle: {
    fontSize: 19,
    fontWeight: '900',
    letterSpacing: -0.4,
  },
  brandPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  brandPillText: {
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  brandTagline: {
    fontSize: 11,
    marginTop: 2,
    fontWeight: '500',
  },
  closeButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },

  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginTop: 12,
    padding: 11,
    borderRadius: 14,
    borderWidth: 1,
  },
  avatarCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitial: {
    fontSize: 15,
    fontWeight: '800',
  },
  profileName: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  profileMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  profileBadgeText: {
    fontSize: 10.5,
    fontWeight: '600',
  },
  profileCityText: {
    fontSize: 10.5,
    fontWeight: '600',
    flexShrink: 1,
  },

  serviceHeroTile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 4,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1.5,
  },
  serviceHeroIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  serviceHeroTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  serviceHeroSub: {
    fontSize: 11,
    marginTop: 1,
  },

  navScroll: {
    flex: 1,
  },
  navScrollContent: {
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  sectionHeading: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: 4,
    marginLeft: 6,
  },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 10,
  },
  navIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  navTextBox: {
    flex: 1,
  },
  navTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  navTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  navSubtitle: {
    fontSize: 11,
    marginTop: 1,
  },
  inlineBadge: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  inlineBadgeText: {
    fontSize: 8.5,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  cityPill: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 5,
  },
  cityPillText: {
    fontSize: 9.5,
    fontWeight: '800',
  },

  drawerFooter: {
    paddingHorizontal: 16,
    paddingTop: 10,
    borderTopWidth: 1,
    gap: 8,
  },
  footerRow: {
    flexDirection: 'row',
    gap: 8,
  },
  footerBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  footerBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  appVersionText: {
    fontSize: 10,
    textAlign: 'center',
    fontWeight: '500',
  },
});
