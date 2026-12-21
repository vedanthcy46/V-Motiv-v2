import React, { useEffect } from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Bookmark, CarFront, CircleUserRound, ClipboardList, House, Warehouse } from 'lucide-react-native';
import { ExploreScreen } from '../screens/ExploreScreen';
import { SellScreen } from '../screens/SellScreen';
import { WishlistScreen } from '../screens/WishlistScreen';
import { RequestsScreen } from '../screens/RequestsScreen';
import { AccountScreen } from '../screens/AccountScreen';
import { VehicleScreen } from '../screens/VehicleScreen';
import { TestDriveScreen } from '../screens/TestDriveScreen';
import { TestDriveDetailsScreen } from '../screens/TestDriveDetailsScreen';
import { HomeScreen } from '../screens/HomeScreen';
import { SupportScreen } from '../screens/SupportScreen';
import { FaqScreen } from '../screens/FaqScreen';
import { VehicleGalleryScreen } from '../screens/VehicleGalleryScreen';
import { InspectionHighlightsScreen } from '../screens/InspectionHighlightsScreen';
import { CitySelectionScreen } from '../screens/CitySelectionScreen';
import { SellingRequestDetailsScreen } from '../screens/SellingRequestDetailsScreen';
import { PurchaseEnquiryScreen } from '../screens/PurchaseEnquiryScreen';
import { PurchaseEnquiryDetailsScreen } from '../screens/PurchaseEnquiryDetailsScreen';
import { QuotationScreen } from '../screens/QuotationScreen';
import { ProfileEditorScreen } from '../screens/ProfileEditorScreen';
import { MarketingPreferencesScreen } from '../screens/MarketingPreferencesScreen';
import { PrivacySettingsScreen } from '../screens/PrivacySettingsScreen';
import { AddressesScreen } from '../screens/AddressesScreen';
import { SupportCaseDetailsScreen } from '../screens/SupportCaseDetailsScreen';
import { MyGarageScreen } from '../screens/MyGarageScreen';
import { ConnectGuestScreen } from '../screens/ConnectGuestScreen';
import { ServiceHomeScreen } from '../screens/ServiceHomeScreen';
import { ServiceRequestDetailsScreen } from '../screens/ServiceRequestDetailsScreen';
import { RentalHomeScreen } from '../screens/RentalHomeScreen';
import { ScrapRequestScreen } from '../screens/ScrapRequestScreen';
import { RentalSearchResultsScreen } from '../screens/RentalSearchResultsScreen';
import { RentalVehicleDetailsScreen } from '../screens/RentalVehicleDetailsScreen';
import { RentalCheckoutScreen } from '../screens/RentalCheckoutScreen';
import { RentalBookingDetailsScreen } from '../screens/RentalBookingDetailsScreen';
import { useAppTheme } from '../theme';
import { TAB_BAR_HEIGHT, useTabBarBottomOffset } from '../layout/safe-layout';
import { hiddenDistance } from '../layout/tab-bar-scroll';
import { AnimatedTabBar, TabBarVisibilityProvider } from '../components/TabBarVisibility';
import { useAuth } from '../auth/AuthProvider';
import { useFestival } from '../components/festival/FestivalProvider';
import { navigationRef } from './navigationRef';
import type { RootStack, Tabs } from './types';

const Tab = createBottomTabNavigator<Tabs>();
const Stack = createNativeStackNavigator<RootStack>();
const icons = {
  Home: House,
  Explore: CarFront,
  Garage: Warehouse,
  Activity: ClipboardList,
  Account: CircleUserRound,
};

function FestivalRouteBridge() {
  const { setCurrentRouteName } = useFestival();
  useEffect(() => {
    const sync = () => {
      if (navigationRef.isReady()) {
        setCurrentRouteName(navigationRef.getCurrentRoute()?.name ?? 'Home');
      }
    };
    sync();
    const unsubscribe = navigationRef.addListener?.('state', sync);
    return () => {
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
    };
  }, [setCurrentRouteName]);
  return null;
}

function CustomerTabs() {
  const { theme, isDark } = useAppTheme();
  const { state: authState } = useAuth();
  const { campaign, screenRule, palette } = useFestival();
  const c = theme.colors;
  const festiveTabs = Boolean(campaign && screenRule.showDecorations && palette);
  const tabBg = festiveTabs && palette
    ? palette.navBg
    : (isDark ? 'rgba(14, 35, 67, 0.95)' : 'rgba(255, 255, 255, 0.97)');
  const tabBorder = festiveTabs && palette
    ? (palette.cardBorder || (isDark ? 'rgba(247, 181, 3, 0.35)' : 'rgba(226, 232, 240, 0.95)'))
    : (isDark ? 'rgba(247, 181, 3, 0.22)' : 'rgba(226, 232, 240, 0.95)');
  const activeColor = festiveTabs && palette ? palette.navActive : (isDark ? '#F7B503' : c.tabBarActive);
  const inactiveColor = festiveTabs && palette ? palette.navInactive : (isDark ? '#8FA3BF' : c.tabBarInactive);
  const shadowTint = festiveTabs && palette && campaign?.theme.bottomNavStyle.glowEnabled
    ? palette.accent
    : (isDark ? '#000000' : '#061A38');

  // Spinny-like floating bottom bar positioning:
  // Floats above device safe area with rounded capsule corners, subtle border, and deep elevated shadow
  // On some Android devices transparent system navigation reports a zero
  // bottom inset. Keep the floating tab bar clear of three-button navigation
  // as well as gesture navigation in that case.
  const bottomFloatingInset = useTabBarBottomOffset();

  return (
    <TabBarVisibilityProvider hiddenDistance={hiddenDistance(TAB_BAR_HEIGHT, bottomFloatingInset)}>
    <Tab.Navigator
      initialRouteName={authState === 'signed-in' ? 'Home' : 'Explore'}
      tabBar={props => <AnimatedTabBar {...props} />}
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: activeColor,
        tabBarInactiveTintColor: inactiveColor,
        tabBarStyle: {
          position: 'absolute',
          left: 16,
          right: 16,
          bottom: bottomFloatingInset,
          height: 64,
          borderRadius: 32,
          backgroundColor: tabBg,
          borderColor: tabBorder,
          borderWidth: 1,
          borderTopWidth: 1,
          borderTopColor: tabBorder,
          paddingTop: 8,
          paddingBottom: 8,
          elevation: 14,
          shadowColor: shadowTint,
          shadowOffset: { width: 0, height: 6 },
          shadowOpacity: isDark || (festiveTabs && campaign?.theme.bottomNavStyle.glowEnabled) ? 0.45 : 0.12,
          shadowRadius: 16,
        },
        tabBarLabelStyle: { fontSize: 10.5, fontWeight: '700', marginTop: 2 },
        tabBarIcon: ({ color: iconColor, size }) => {
          const Icon = icons[route.name as keyof typeof icons] || House;
          return <Icon accessibilityElementsHidden size={22} color={iconColor} />;
        },
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Explore" component={ExploreScreen} />
      <Tab.Screen
        name="Garage"
        component={MyGarageScreen}
        options={{ tabBarLabel: 'Garage' }}
      />
      <Tab.Screen name="Activity" component={RequestsScreen} />
      <Tab.Screen name="Account" component={AccountScreen} />
    </Tab.Navigator>
    </TabBarVisibilityProvider>
  );
}

export function CustomerNavigator() {
  const { theme } = useAppTheme();

  return (
    <>
      <FestivalRouteBridge />
      <Stack.Navigator
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: theme.colors.background },
        animation: 'slide_from_right',
      }}
    >
      <Stack.Screen name="Tabs" component={CustomerTabs} />
      <Stack.Screen name="Vehicle" component={VehicleScreen} />
      <Stack.Screen
        name="VehicleGallery"
        component={VehicleGalleryScreen}
        options={{ presentation: 'fullScreenModal', animation: 'fade' }}
      />
      <Stack.Screen
        name="InspectionHighlights"
        component={InspectionHighlightsScreen}
        options={{ presentation: 'card', animation: 'slide_from_bottom' }}
      />
      <Stack.Screen
        name="CitySelection"
        component={CitySelectionScreen}
        options={{ presentation: 'card', animation: 'slide_from_bottom' }}
      />
      <Stack.Screen name="SellingRequestDetails" component={SellingRequestDetailsScreen} />
      <Stack.Screen name="PurchaseEnquiryDetails" component={PurchaseEnquiryDetailsScreen} />
      <Stack.Screen name="Quotation" component={QuotationScreen} />
      <Stack.Screen
        name="PurchaseEnquiry"
        component={PurchaseEnquiryScreen}
        options={{ presentation: 'card', animation: 'slide_from_bottom', gestureEnabled: false }}
      />
      <Stack.Screen name="ProfileEditor" component={ProfileEditorScreen} />
      <Stack.Screen name="MarketingPreferences" component={MarketingPreferencesScreen} />
      <Stack.Screen name="PrivacySettings" component={PrivacySettingsScreen} />
      <Stack.Screen name="Faq" component={FaqScreen} options={{ presentation: 'card', animation: 'slide_from_right' }} />
      <Stack.Screen
        name="Addresses"
        component={AddressesScreen}
        options={{ presentation: 'card', animation: 'slide_from_bottom', gestureEnabled: false }}
      />
      <Stack.Screen name="SupportCaseDetails" component={SupportCaseDetailsScreen} />
      <Stack.Screen name="TestDriveDetails" component={TestDriveDetailsScreen} />
      <Stack.Screen
        name="TestDrive"
        component={TestDriveScreen}
        options={{ presentation: 'card', animation: 'slide_from_bottom', gestureEnabled: false }}
      />
      <Stack.Screen
        name="Sell"
        component={SellScreen}
        options={{ presentation: 'card', animation: 'slide_from_bottom', gestureEnabled: false }}
      />
      <Stack.Screen
        name="Support"
        component={SupportScreen}
        options={{ presentation: 'card', animation: 'slide_from_bottom', gestureEnabled: false }}
      />
      <Stack.Screen
        name="Wishlist"
        component={WishlistScreen}
        options={{ presentation: 'card', animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="MyGarage"
        component={MyGarageScreen}
        options={{ presentation: 'card', animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="ConnectGuest"
        component={ConnectGuestScreen}
        options={{ presentation: 'card', animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="ServiceHome"
        component={ServiceHomeScreen}
        options={{ presentation: 'card', animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="ServiceRequestDetails"
        component={ServiceRequestDetailsScreen}
        options={{ presentation: 'card', animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="ScrapRequest"
        component={ScrapRequestScreen}
        options={{ presentation: 'card', animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="RentalHome"
        component={RentalHomeScreen}
        options={{ presentation: 'card', animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="RentalSearchResults"
        component={RentalSearchResultsScreen}
        options={{ presentation: 'card', animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="RentalVehicleDetails"
        component={RentalVehicleDetailsScreen}
        options={{ presentation: 'card', animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="RentalCheckout"
        component={RentalCheckoutScreen}
        options={{ presentation: 'card', animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="RentalBookingDetails"
        component={RentalBookingDetailsScreen}
        options={{ presentation: 'card', animation: 'slide_from_right' }}
      />
    </Stack.Navigator>
    </>
  );
}
