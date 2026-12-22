import React, { useState } from 'react';
import { Image, Linking, Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import { BrandLogo } from '../BrandLogo';
import { radius, space } from '../../theme';
import { safeFestivalHttpsUrl, type FestivalPalette, type PublicFestivalCampaign } from '../../services/festival-state';
import { FestivalAnimations } from './FestivalAnimations';

export function FestivalGreetingModal({
  visible,
  campaign,
  palette,
  onClose,
  onCtaPress,
}: {
  visible: boolean;
  campaign: PublicFestivalCampaign | null;
  palette: FestivalPalette | null;
  onClose: () => void;
  onCtaPress: (actionType: 'NONE' | 'SCREEN' | 'URL', target: string | null) => void;
}) {
  const insets = useSafeAreaInsets();
  const [artworkBroken, setArtworkBroken] = useState(false);

  if (!visible || !campaign || !palette) return null;

  const g = campaign.theme.greeting;
  const greetingArtwork =
    campaign.assets.find((a) => a.kind === 'GREETING_ARTWORK')?.url ??
    campaign.assets.find((a) => a.kind === 'BANNER')?.url ??
    null;
  const decoIcon = campaign.assets.find((a) => a.kind === 'DECORATIVE_ICON')?.url ?? null;

  const handleCta = () => {
    if (g.ctaActionType === 'URL') {
      const safe = safeFestivalHttpsUrl(g.ctaActionTarget);
      if (safe) void Linking.openURL(safe).catch(() => {});
    }
    onCtaPress(g.ctaActionType, g.ctaActionTarget);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (g.dismissible !== false) onClose();
      }}
    >
      <View style={[styles.container, { backgroundColor: palette.primary || '#061A38' }]}>
        {greetingArtwork && !artworkBroken ? (
          <>
            <Image
              source={{ uri: greetingArtwork }}
              style={[StyleSheet.absoluteFill, { opacity: 0.65 }]}
              resizeMode="cover"
              onError={() => setArtworkBroken(true)}
            />
            <View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(6, 26, 56, 0.42)' }]}
            />
          </>
        ) : null}

        {g.showAnimation && campaign.theme.animations.enabled ? (
          <FestivalAnimations
            enabled
            effects={campaign.theme.animations.effects}
            speed={campaign.theme.animations.speed}
            density="MEDIUM"
            accentColor={palette.accent}
            secondaryColor={palette.secondary}
            customAssetUrl={decoIcon}
          />
        ) : null}

        <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 20) + 8 }]}>
          {g.showLogo ? (
            <BrandLogo variant="horizontal" size={30} bodyColor="#FFFFFF" accentColor="#F7B503" />
          ) : (
            <View />
          )}

          {g.dismissible !== false ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Close festival greeting"
              onPress={onClose}
              style={styles.closeBtn}
            >
              <X size={20} color="#FFFFFF" />
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={styles.centerContent}>
          <View style={[styles.categoryPill, { borderColor: palette.accent + '88', backgroundColor: palette.accent + '22' }]}>
            <Text style={[styles.categoryText, { color: palette.accent }]}>
              {campaign.name.toUpperCase()}
            </Text>
          </View>

          <Text style={styles.headline}>{g.headline || campaign.name}</Text>

          {g.message ? <Text style={styles.message}>{g.message}</Text> : null}

          {g.ctaLabel ? (
            <TouchableOpacity
              accessibilityRole="button"
              onPress={handleCta}
              activeOpacity={0.85}
              style={[styles.ctaBtn, { backgroundColor: palette.accent }]}
            >
              <Text style={styles.ctaText}>{g.ctaLabel}</Text>
            </TouchableOpacity>
          ) : null}

          {g.dismissible !== false ? (
            <Pressable
              accessibilityRole="button"
              onPress={onClose}
              style={({ pressed }) => [styles.skipBtn, pressed && { opacity: 0.75 }]}
            >
              <Text style={styles.skipText}>Continue to App</Text>
            </Pressable>
          ) : null}
        </View>

        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 20) + 12 }]}>
          <Text style={styles.tagline}>V MOTIV</Text>
          <Text style={styles.taglineSub}>YOUR VEHICLE. OUR ACCOUNTABILITY.</Text>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'space-between',
  },
  topBar: {
    paddingHorizontal: space.xl,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 10,
  },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerContent: {
    paddingHorizontal: space.xxl,
    alignItems: 'center',
    zIndex: 10,
  },
  categoryPill: {
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    paddingVertical: 5,
    marginBottom: space.md,
  },
  categoryText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  headline: {
    color: '#FFFFFF',
    fontSize: 30,
    fontWeight: '900',
    textAlign: 'center',
    lineHeight: 36,
  },
  message: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 16,
    lineHeight: 24,
    textAlign: 'center',
    marginTop: space.md,
    maxWidth: 320,
  },
  ctaBtn: {
    marginTop: space.xl,
    paddingHorizontal: 26,
    paddingVertical: 14,
    borderRadius: radius.pill,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 6,
  },
  ctaText: {
    color: '#061A38',
    fontSize: 15,
    fontWeight: '900',
  },
  skipBtn: {
    marginTop: space.md,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  skipText: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 13,
    fontWeight: '700',
  },
  footer: {
    alignItems: 'center',
    zIndex: 10,
  },
  tagline: {
    color: '#F7B503',
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 2,
  },
  taglineSub: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.5,
    marginTop: 2,
  },
});
