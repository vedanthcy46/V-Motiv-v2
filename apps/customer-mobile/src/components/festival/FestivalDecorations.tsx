import React, { useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { ArrowUpRight, Sparkles } from 'lucide-react-native';
import { useAppTheme, radius, space } from '../../theme';
import { safeFestivalHttpsUrl } from '../../services/festival-state';
import { useFestival } from './FestivalProvider';

/**
 * Subtle decorative accent strip placed in headers/navigation Chrome when a festival is active
 * and decorations are enabled on the current screen. Never captures touches.
 */
export function FestivalHeaderDecoration() {
  const { campaign, screenRule, palette } = useFestival();
  if (!campaign || !screenRule.showDecorations || !palette) return null;

  const variant = campaign.theme.headerStyle.variant;
  const badgeText = campaign.theme.headerStyle.badgeText;

  return (
    <View pointerEvents="none" style={styles.headerDecoWrap}>
      {variant === 'TRICOLOUR_ACCENT' ? (
        <View style={styles.tricolourBar}>
          <View style={[styles.tricolourSeg, { backgroundColor: '#FF9933' }]} />
          <View style={[styles.tricolourSeg, { backgroundColor: '#FFFFFF' }]} />
          <View style={[styles.tricolourSeg, { backgroundColor: '#138808' }]} />
        </View>
      ) : variant !== 'STANDARD' ? (
        <View style={styles.ribbonBar}>
          <View style={[styles.ribbonSeg, { backgroundColor: palette.secondary || palette.accent }]} />
          <View style={[styles.ribbonSeg, { backgroundColor: palette.accent }]} />
        </View>
      ) : null}

      {badgeText ? (
        <View
          style={[
            styles.badgeRow,
            {
              backgroundColor: (palette.secondary || palette.accent) + '22',
              borderColor: (palette.cardAccent || palette.accent) + '77',
            },
          ]}
        >
          <Sparkles size={11} color={palette.cardAccent || palette.accent} />
          <Text numberOfLines={1} style={[styles.badgeText, { color: palette.cardAccent || palette.accent }]}>
            {badgeText}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Small festive corner pill shown inside cards when cardDecoration is enabled.
 */
export function FestivalCornerBadge() {
  const { campaign, screenRule, palette } = useFestival();
  if (!campaign || !screenRule.showDecorations || !palette) return null;
  if (campaign.theme.cardDecoration.style !== 'CORNER_BADGE') return null;
  const label = campaign.theme.cardDecoration.cornerBadgeText || campaign.name;
  if (!label) return null;

  return (
    <View
      style={[
        styles.cornerBadge,
        {
          backgroundColor: (palette.secondary || palette.accent) + '20',
          borderColor: (palette.cardAccent || palette.accent) + '66',
        },
      ]}
    >
      <Sparkles size={10} color={palette.cardAccent || palette.accent} />
      <Text numberOfLines={1} style={[styles.cornerBadgeText, { color: palette.cardAccent || palette.accent }]}>
        {label}
      </Text>
    </View>
  );
}

/**
 * Screen-level or Home-level festival greeting banner. Gracefully falls back if banner image fails.
 */
export function FestivalBannerCard({
  compact = false,
  onNavigateScreen,
}: {
  compact?: boolean;
  onNavigateScreen?: (screenName: string) => void;
}) {
  const { theme } = useAppTheme();
  const { campaign, screenKey, screenRule, palette, trackBanner } = useFestival();
  const [imgFailed, setImgFailed] = useState(false);

  if (!campaign || !screenRule.showBanner || !palette) return null;

  const bannerAsset =
    campaign.assets.find((a) => a.kind === 'BANNER')?.url ??
    campaign.assets.find((a) => a.kind === 'GREETING_ARTWORK')?.url ??
    null;
  const title = screenRule.bannerTitle || campaign.theme.banner.title || campaign.theme.greeting.headline || campaign.name;
  const subtitle = screenRule.bannerSubtitle || campaign.theme.banner.subtitle || campaign.theme.greeting.message;
  const ctaLabel = campaign.theme.banner.ctaLabel;
  const ctaType = campaign.theme.banner.ctaActionType;
  const ctaTarget = campaign.theme.banner.ctaActionTarget;
  const isInteractive = ctaType !== 'NONE' && Boolean(ctaTarget);

  if (!title && !bannerAsset) return null;

  const handlePress = () => {
    trackBanner(screenKey);
    if (ctaType === 'URL') {
      const safe = safeFestivalHttpsUrl(ctaTarget);
      if (safe) void Linking.openURL(safe).catch(() => {});
      return;
    }
    if (ctaType === 'SCREEN' && ctaTarget && onNavigateScreen) {
      onNavigateScreen(ctaTarget);
    }
  };

  const body = (
    <View
      style={[
        styles.bannerCard,
        compact && styles.bannerCardCompact,
        {
          backgroundColor: palette.primary,
          borderColor: palette.cardBorder || theme.colors.border,
        },
      ]}
    >
      {bannerAsset && !imgFailed ? (
        <>
          <Image
            source={{ uri: bannerAsset }}
            style={[StyleSheet.absoluteFill, { opacity: 0.78 }]}
            resizeMode="cover"
            onError={() => setImgFailed(true)}
          />
          <View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(6, 26, 56, 0.56)' }]}
          />
        </>
      ) : null}

      <View style={styles.bannerBody}>
        <View style={{ flex: 1 }}>
          <View style={[styles.eyebrowPill, { backgroundColor: palette.accent + '28' }]}>
            <Sparkles size={11} color={palette.accent} />
            <Text style={[styles.eyebrowText, { color: palette.accent }]}>
              {campaign.name.toUpperCase()}
            </Text>
          </View>
          {title ? (
            <Text numberOfLines={compact ? 1 : 2} style={styles.bannerTitle}>
              {title}
            </Text>
          ) : null}
          {subtitle && !compact ? (
            <Text numberOfLines={2} style={styles.bannerSubtitle}>
              {subtitle}
            </Text>
          ) : null}
        </View>

        {ctaLabel && isInteractive ? (
          <View style={[styles.bannerCta, { backgroundColor: palette.accent }]}>
            <Text style={[styles.bannerCtaText, { color: '#061A38' }]}>{ctaLabel}</Text>
            <ArrowUpRight size={13} color="#061A38" />
          </View>
        ) : null}
      </View>
    </View>
  );

  if (isInteractive) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title || campaign.name}
        onPress={handlePress}
        style={({ pressed }) => [styles.bannerWrap, pressed && { opacity: 0.92 }]}
      >
        {body}
      </Pressable>
    );
  }

  return <View style={styles.bannerWrap}>{body}</View>;
}

const styles = StyleSheet.create({
  headerDecoWrap: {
    width: '100%',
  },
  tricolourBar: {
    flexDirection: 'row',
    height: 3,
    width: '100%',
  },
  tricolourSeg: {
    flex: 1,
    height: 3,
  },
  ribbonBar: {
    flexDirection: 'row',
    height: 3,
    width: '100%',
  },
  ribbonSeg: {
    flex: 1,
    height: 3,
  },
  cornerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  cornerBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    marginHorizontal: space.lg,
    marginTop: 6,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  bannerWrap: {
    paddingHorizontal: space.lg,
    marginTop: space.sm,
    marginBottom: space.xs,
  },
  bannerCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    overflow: 'hidden',
    padding: space.md,
  },
  bannerCardCompact: {
    paddingVertical: space.sm,
  },
  bannerBody: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  eyebrowPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
    marginBottom: 4,
  },
  eyebrowText: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  bannerTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  bannerSubtitle: {
    color: 'rgba(255,255,255,0.86)',
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  bannerCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
  },
  bannerCtaText: {
    fontSize: 12,
    fontWeight: '800',
  },
});
