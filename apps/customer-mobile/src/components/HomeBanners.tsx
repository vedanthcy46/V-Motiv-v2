import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { ArrowUpRight } from 'lucide-react-native';
import { useAppTheme } from '../theme';
import { Carousel } from './Carousel';
import { CaptionScrim } from './CaptionScrim';
import type { HomeItem } from '../services/home-content';

const PAGE_PADDING = 20;
const AUTO_MS = 5000;

/**
 * Promotional banners managed by Operations, framed as rounded inset cards matching the Home card system.
 * When multiple banners exist, they auto-advance and display clean position dots below the card.
 */
export function HomeBanners({ items, onOpen }: { items: HomeItem[]; onOpen: (item: HomeItem) => void }) {
  const { theme } = useAppTheme();
  const c = theme.colors;
  const { width } = useWindowDimensions();
  const cardWidth = Math.max(240, width - PAGE_PADDING * 2);
  const height = Math.round(cardWidth / 2);
  const [broken, setBroken] = useState<Record<string, boolean>>({});

  if (items.length === 0) return null;

  return (
    <View
      accessibilityLabel={`Promotions, ${items.length} ${items.length === 1 ? 'banner' : 'banners'}`}
      style={styles.wrap}
    >
      <Carousel
        data={items}
        keyOf={item => item.id}
        itemWidth={cardWidth}
        gap={12}
        inset={PAGE_PADDING}
        autoAdvanceMs={AUTO_MS}
        dots="below"
        renderItem={item => {
          const hasAction = item.actionType !== 'NONE';
          const showImage = !broken[item.id];
          const showCaption = Boolean(item.title || item.subtitle || (hasAction && item.ctaLabel));
          const label =
            [item.title, item.subtitle, hasAction ? item.ctaLabel : null].filter(Boolean).join('. ') ||
            'Promotional banner';
          const body = (
            <View
              style={[
                styles.card,
                {
                  width: cardWidth,
                  height,
                  backgroundColor: c.brandNavy,
                  borderColor: c.border,
                },
              ]}
            >
              {showImage ? (
                <Image
                  source={{ uri: item.mediaUrl }}
                  resizeMode="cover"
                  style={StyleSheet.absoluteFill}
                  onError={() => setBroken(current => ({ ...current, [item.id]: true }))}
                  accessibilityIgnoresInvertColors
                />
              ) : null}

              <View style={styles.topBadge}>
                <Text style={[styles.topBadgeText, { color: c.brandAccent }]}>FEATURED</Text>
              </View>

              {showCaption ? (
                <>
                  {showImage ? <CaptionScrim height={Math.round(height * 0.56)} /> : null}
                  <View style={styles.captionRow}>
                    <View style={styles.captionText}>
                      {item.title ? (
                        <Text numberOfLines={1} style={styles.title}>
                          {item.title}
                        </Text>
                      ) : null}
                      {item.subtitle ? (
                        <Text numberOfLines={2} style={styles.subtitle}>
                          {item.subtitle}
                        </Text>
                      ) : null}
                    </View>
                    {hasAction && item.ctaLabel ? (
                      <View style={[styles.cta, { backgroundColor: c.brandAccent }]}>
                        <Text numberOfLines={1} style={[styles.ctaText, { color: c.brandNavy }]}>
                          {item.ctaLabel}
                        </Text>
                        <ArrowUpRight size={13} color={c.brandNavy} />
                      </View>
                    ) : null}
                  </View>
                </>
              ) : null}
            </View>
          );

          return hasAction ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={label}
              onPress={() => onOpen(item)}
              style={({ pressed }) => pressed && { opacity: 0.92 }}
            >
              {body}
            </Pressable>
          ) : (
            <View accessible accessibilityRole="image" accessibilityLabel={label}>
              {body}
            </View>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginHorizontal: -PAGE_PADDING,
  },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  topBadge: {
    position: 'absolute',
    top: 12,
    left: 12,
    backgroundColor: 'rgba(6, 26, 56, 0.84)',
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  topBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  captionRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
    paddingHorizontal: 14,
    paddingBottom: 14,
    paddingTop: 8,
  },
  captionText: {
    flex: 1,
    gap: 2,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 16.5,
    fontWeight: '800',
  },
  subtitle: {
    color: '#E2E8F0',
    fontSize: 12.5,
    lineHeight: 16.5,
  },
  cta: {
    flexShrink: 0,
    maxWidth: '42%',
    minHeight: 32,
    paddingHorizontal: 12,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  ctaText: {
    fontSize: 12,
    fontWeight: '800',
  },
});
