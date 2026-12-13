import React, { useRef, useState } from 'react';
import { FlatList, Image, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Camera, Maximize2, Play, X } from 'lucide-react-native';
import { useAppTheme } from '../theme';
import { Carousel } from './Carousel';
import { CaptionScrim } from './CaptionScrim';
import { HubVideoSurface } from './HubVideoSurface';
import { posterFor, type HomeItem } from '../services/home-content';

const PAGE_PADDING = 20;
const PHOTO_AUTO_MS = 6000;

/**
 * "Inside Our Hubs": Operations-managed hub videos and photos, visually differentiated:
 * - Videos sit in a clean 16:9 showcase card with a subtle tour pill and dots below.
 * - Photos sit in a smooth peeking horizontal gallery strip (or full card when alone) and open full screen on tap.
 */
export function HubMedia({ videos, photos }: { videos: HomeItem[]; photos: HomeItem[] }) {
  const { theme } = useAppTheme();
  const c = theme.colors;
  const { width } = useWindowDimensions();
  const cardWidth = Math.max(240, width - PAGE_PADDING * 2);
  const videoHeight = Math.round((cardWidth * 9) / 16);
  const hasMultiplePhotos = photos.length > 1;
  const photoCardWidth = hasMultiplePhotos ? Math.round(cardWidth * 0.76) : cardWidth;
  const photoCardHeight = hasMultiplePhotos ? Math.round((photoCardWidth * 10) / 14) : Math.round((cardWidth * 9) / 16);

  const [viewer, setViewer] = useState<number | null>(null);
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  if (videos.length + photos.length === 0) return null;

  const caption = (item: HomeItem) => [item.title, item.hubName].filter(Boolean).join(' · ');

  const captionBand = (text: string, cardH: number) =>
    text ? (
      <>
        <CaptionScrim height={Math.round(cardH * 0.44)} />
        <View style={styles.captionRow}>
          <Text numberOfLines={1} style={styles.captionText}>
            {text}
          </Text>
        </View>
      </>
    ) : null;

  const renderVideoCard = (item: HomeItem, active: boolean) => {
    const text = caption(item);
    return (
      <View
        accessible
        accessibilityLabel={`Hub video${text ? `: ${text}` : ''}`}
        style={[
          styles.card,
          {
            width: cardWidth,
            height: videoHeight,
            backgroundColor: c.brandNavy,
            borderColor: c.border,
          },
        ]}
      >
        <HubVideoSurface url={item.mediaUrl} poster={posterFor(item)} active={active} />
        <View style={styles.mediaPill}>
          <Play size={10} color={c.brandAccent} fill={c.brandAccent} />
          <Text style={[styles.mediaPillText, { color: c.brandAccent }]}>HUB TOUR</Text>
        </View>
        {captionBand(text, videoHeight)}
      </View>
    );
  };

  const renderPhotoCard = (item: HomeItem) => {
    const text = caption(item);
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`View photo${text ? `: ${text}` : ''}`}
        onPress={() => setViewer(Math.max(0, photos.findIndex(photo => photo.id === item.id)))}
        style={({ pressed }) => [
          styles.card,
          {
            width: photoCardWidth,
            height: photoCardHeight,
            backgroundColor: c.brandNavy,
            borderColor: c.border,
          },
          pressed && { opacity: 0.9 },
        ]}
      >
        {!broken[item.id] ? (
          <Image
            source={{ uri: item.mediaUrl }}
            resizeMode="cover"
            style={StyleSheet.absoluteFill}
            onError={() => setBroken(current => ({ ...current, [item.id]: true }))}
            accessibilityIgnoresInvertColors
          />
        ) : null}
        <View style={styles.expandPill}>
          <Maximize2 size={11} color="#FFFFFF" />
        </View>
        {captionBand(text, photoCardHeight)}
      </Pressable>
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={[styles.heading, { color: c.textPrimary }]}>
            Inside Our Hubs
          </Text>
          <Text style={[styles.subheading, { color: c.textSecondary }]}>
            Service bays, digital diagnostics &amp; workshop care
          </Text>
        </View>
        <View style={[styles.countPill, { backgroundColor: c.surface, borderColor: c.border }]}>
          <Camera size={13} color={c.textSecondary} />
          <Text style={[styles.countPillText, { color: c.textPrimary }]}>
            {videos.length + photos.length}
          </Text>
        </View>
      </View>

      {videos.length > 0 ? (
        <View style={styles.mediaGroup}>
          {photos.length > 0 ? (
            <Text style={[styles.groupLabel, { color: c.textSecondary }]}>
              Workshop Videos ({videos.length})
            </Text>
          ) : null}
          <Carousel
            style={styles.bleed}
            data={videos}
            keyOf={item => item.id}
            itemWidth={cardWidth}
            gap={12}
            inset={PAGE_PADDING}
            dots="below"
            renderItem={(item, _index, active) => renderVideoCard(item, active)}
          />
        </View>
      ) : null}

      {photos.length > 0 ? (
        <View style={styles.mediaGroup}>
          {videos.length > 0 ? (
            <Text style={[styles.groupLabel, { color: c.textSecondary }]}>
              Hub Photo Gallery ({photos.length})
            </Text>
          ) : null}
          <Carousel
            style={styles.bleed}
            data={photos}
            keyOf={item => item.id}
            itemWidth={photoCardWidth}
            gap={12}
            inset={PAGE_PADDING}
            dots={hasMultiplePhotos ? 'below' : 'none'}
            autoAdvanceMs={PHOTO_AUTO_MS}
            renderItem={item => renderPhotoCard(item)}
          />
        </View>
      ) : null}

      {viewer !== null ? <PhotoViewer photos={photos} start={viewer} onClose={() => setViewer(null)} /> : null}
    </View>
  );
}

/** Full-screen photos, swiped left and right. Starts on the one that was tapped. */
function PhotoViewer({ photos, start, onClose }: { photos: HomeItem[]; start: number; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const [position, setPosition] = useState(start);
  const list = useRef<FlatList<HomeItem>>(null);
  const current = photos[position];
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.viewer}>
        <FlatList
          ref={list}
          data={photos}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          keyExtractor={item => item.id}
          initialScrollIndex={start}
          getItemLayout={(_data, i) => ({ length: width, offset: width * i, index: i })}
          onMomentumScrollEnd={event =>
            setPosition(Math.max(0, Math.min(photos.length - 1, Math.round(event.nativeEvent.contentOffset.x / width))))
          }
          renderItem={({ item }) => (
            <View style={{ width, height }}>
              <Image
                source={{ uri: item.mediaUrl }}
                resizeMode="contain"
                style={StyleSheet.absoluteFill}
                accessibilityLabel={[item.title, item.hubName].filter(Boolean).join(', ') || 'Hub photo'}
              />
            </View>
          )}
        />
        <Pressable accessibilityRole="button" accessibilityLabel="Close photo" onPress={onClose} style={styles.close} hitSlop={8}>
          <X size={24} color="#FFFFFF" />
        </Pressable>
        <View style={styles.viewerFooter} pointerEvents="none">
          {current && (current.title || current.hubName) ? (
            <Text style={styles.viewerCaption}>{[current.title, current.hubName].filter(Boolean).join(' · ')}</Text>
          ) : null}
          {photos.length > 1 ? (
            <Text style={styles.counter}>
              {position + 1} / {photos.length}
            </Text>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  heading: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  subheading: {
    fontSize: 12.5,
    fontWeight: '500',
    marginTop: 2,
  },
  countPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  countPillText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  mediaGroup: {
    gap: 8,
  },
  groupLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  bleed: {
    marginHorizontal: -PAGE_PADDING,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  mediaPill: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: 'rgba(6, 26, 56, 0.86)',
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  mediaPillText: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  expandPill: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(6, 26, 56, 0.78)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  captionRow: {
    paddingHorizontal: 12,
    paddingBottom: 12,
    paddingTop: 8,
  },
  captionText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  viewer: {
    flex: 1,
    backgroundColor: '#000000',
  },
  close: {
    position: 'absolute',
    top: 48,
    right: 16,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewerFooter: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 36,
    alignItems: 'center',
    gap: 6,
  },
  viewerCaption: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
  },
  counter: {
    color: '#CBD5E1',
    fontSize: 13,
    fontWeight: '600',
  },
});
