import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Calendar, Camera, CheckCircle2, Heart, MapPin, ShieldCheck } from 'lucide-react-native';
import { CaptionScrim } from './CaptionScrim';
import { PriceBlock } from './PriceBlock';
import { useAppTheme, radius, space } from '../theme';
import type { VehicleSummary } from '../types';
import { INSPECTION_POINTS } from '../constants/inspection';

function formatTitleCase(value?: string | null): string {
  if (!value) return '';
  return value
    .toLowerCase()
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function formatOwnership(count?: number | null): string | null {
  if (!count || count < 1) return null;
  if (count === 1) return '1st Owner';
  if (count === 2) return '2nd Owner';
  if (count === 3) return '3rd Owner';
  return `${count}th Owner`;
}

export function VehicleCard({
  vehicle: listing,
  hasTestDrive = false,
  onOpen,
  onSave,
  onBook,
}: {
  vehicle: VehicleSummary;
  hasTestDrive?: boolean;
  onOpen: () => void;
  onSave: () => void;
  onBook: () => void;
}) {
  const { theme, isDark } = useAppTheme();
  const c = theme.colors;
  const vehicle = listing.vehicle;
  const image = listing.media[0]?.url;
  const photoCount = listing.media?.length ?? 0;
  const ownerLabel = formatOwnership(vehicle.ownershipCount);
  const hubLocation = listing.branch?.name
    ? `${listing.branch.name}${vehicle.city ? `, ${vehicle.city}` : ''}`
    : vehicle.city || 'V MOTIV Hub';

  const specParts = [
    `${vehicle.odometerKm.toLocaleString('en-IN')} km`,
    formatTitleCase(vehicle.fuelType),
    formatTitleCase(vehicle.transmission),
    ownerLabel,
  ].filter(Boolean);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`View ${listing.title}`}
      onPress={onOpen}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: c.surface, borderColor: c.border },
        pressed && styles.pressed,
      ]}
    >
      {/* ── Photo Header ── */}
      <View style={[styles.imageWrap, { backgroundColor: isDark ? c.surfaceSecondary : c.brandNavy }]}>
        {image ? (
          <Image
            accessibilityLabel={`${listing.title} exterior`}
            source={{ uri: image }}
            style={styles.image}
            resizeMode="cover"
          />
        ) : (
          <View style={[styles.noImage, { backgroundColor: isDark ? '#092144' : '#E2E8F0' }]}>
            <Text style={[styles.noImageText, { color: c.textMuted }]}>Photos in inspection</Text>
          </View>
        )}

        <CaptionScrim height={72} />

        {/* Top-left Certified / Hold Badge */}
        {listing.isHeld ? (
          <View style={[styles.topBadge, styles.holdBadge]}>
            <Text style={styles.holdBadgeText}>RESERVED · ON HOLD</Text>
          </View>
        ) : (
          <View style={styles.topBadge}>
            <ShieldCheck size={12} color={c.brandAccent} />
            <Text style={[styles.topBadgeText, { color: c.brandAccent }]}>
              ASSURED · {INSPECTION_POINTS}-PT
            </Text>
          </View>
        )}

        {/* Top-right Wishlist Heart */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={listing.isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
          accessibilityState={{ selected: listing.isWishlisted }}
          hitSlop={12}
          onPress={(event) => {
            event.stopPropagation();
            onSave();
          }}
          style={({ pressed }) => [styles.heartBtn, pressed && styles.heartBtnPressed]}
        >
          <Heart
            size={18}
            color={listing.isWishlisted ? '#F7B503' : '#FFFFFF'}
            fill={listing.isWishlisted ? '#F7B503' : 'transparent'}
          />
        </Pressable>

        {/* Bottom Overlay: Hub Location + Photo Count */}
        <View style={styles.bottomOverlayRow}>
          <View style={styles.hubPill}>
            <MapPin size={11} color="#F7B503" />
            <Text numberOfLines={1} style={styles.hubPillText}>
              {hubLocation}
            </Text>
          </View>
          {photoCount > 1 ? (
            <View style={styles.photoCountPill}>
              <Camera size={11} color="#FFFFFF" />
              <Text style={styles.photoCountText}>{photoCount}</Text>
            </View>
          ) : null}
        </View>
      </View>

      {/* ── Editorial Body (Spinny-style Hierarchy) ── */}
      <View style={styles.body}>
        <View style={styles.headerRow}>
          <View style={styles.titleWrap}>
            <Text style={[styles.title, { color: c.textPrimary }]} numberOfLines={1}>
              {vehicle.manufacturingYear} {vehicle.make} {vehicle.model}
            </Text>
            <Text style={[styles.subtitle, { color: c.textSecondary }]} numberOfLines={1}>
              {vehicle.variant || 'Standard'}
              {vehicle.color ? ` · ${formatTitleCase(vehicle.color)}` : ''}
            </Text>
          </View>
          <PriceBlock
            pricePaise={listing.pricePaise}
            originalPricePaise={listing.originalPricePaise}
            discountPercent={listing.discountPercent}
          />
        </View>

        {/* Dot-separated Spec Bar */}
        <View style={[styles.specBar, { backgroundColor: c.surfaceSecondary, borderColor: c.border }]}>
          <Text numberOfLines={1} style={[styles.specBarText, { color: c.textSecondary }]}>
            {specParts.join('  •  ')}
          </Text>
          {vehicle.registrationNumber ? (
            <View
              style={[
                styles.regTag,
                {
                  borderColor: isDark ? 'rgba(247,181,3,0.4)' : 'rgba(6,26,56,0.2)',
                  backgroundColor: isDark ? 'rgba(247,181,3,0.1)' : '#FFFFFF',
                },
              ]}
            >
              <Text style={[styles.regTagText, { color: isDark ? c.brandAccent : c.brandNavy }]}>
                {vehicle.registrationNumber}
              </Text>
            </View>
          ) : null}
        </View>

        {/* Divider + Assurance & Compact Action Row */}
        <View style={[styles.footerRow, { borderTopColor: c.divider }]}>
          <View style={styles.assuranceWrap}>
            <CheckCircle2 size={14} color={listing.isHeld ? c.error : c.success} />
            <Text numberOfLines={1} style={[styles.assuranceText, { color: c.textSecondary }]}>
              {listing.isHeld ? 'Currently reserved' : 'Free hub test drive'}
            </Text>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              hasTestDrive
                ? `Test drive requested for ${listing.title}. View in Activity.`
                : `Book a test drive for ${listing.title}`
            }
            disabled={listing.isHeld}
            onPress={(event) => {
              if (listing.isHeld) return;
              event.stopPropagation();
              onBook();
            }}
            style={({ pressed }) => [
              styles.ctaPill,
              {
                backgroundColor: listing.isHeld
                  ? c.errorBackground
                  : hasTestDrive
                  ? c.selected
                  : c.brandAccent,
                borderColor: listing.isHeld
                  ? c.error
                  : hasTestDrive
                  ? c.brandAccent
                  : c.brandAccent,
              },
              pressed && !listing.isHeld && { opacity: 0.85 },
            ]}
          >
            {listing.isHeld ? (
              <Text style={[styles.ctaText, { color: c.error }]}>On Hold</Text>
            ) : hasTestDrive ? (
              <>
                <CheckCircle2 size={14} color={isDark ? c.brandAccent : c.brandNavy} />
                <Text style={[styles.ctaText, { color: isDark ? c.brandAccent : c.brandNavy }]}>
                  Drive Booked
                </Text>
              </>
            ) : (
              <>
                <Calendar size={14} color={c.brandNavy} />
                <Text style={[styles.ctaText, { color: c.brandNavy }]}>Test Drive</Text>
              </>
            )}
          </Pressable>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
    shadowColor: '#061A38',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
  },
  pressed: {
    opacity: 0.9,
    transform: [{ scale: 0.995 }],
  },
  imageWrap: {
    height: 202,
    position: 'relative',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  noImage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noImageText: {
    fontSize: 13,
    fontWeight: '600',
  },
  topBadge: {
    position: 'absolute',
    left: 12,
    top: 12,
    backgroundColor: 'rgba(6, 26, 56, 0.88)',
    borderColor: 'rgba(247, 181, 3, 0.45)',
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  topBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  holdBadge: {
    backgroundColor: 'rgba(220, 38, 38, 0.92)',
    borderColor: 'rgba(255, 255, 255, 0.25)',
  },
  holdBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.5,
  },
  heartBtn: {
    position: 'absolute',
    right: 12,
    top: 12,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(6, 26, 56, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heartBtnPressed: {
    transform: [{ scale: 0.92 }],
  },
  bottomOverlayRow: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  hubPill: {
    flexShrink: 1,
    backgroundColor: 'rgba(6, 26, 56, 0.82)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  hubPillText: {
    color: '#F1F5F9',
    fontSize: 11,
    fontWeight: '700',
  },
  photoCountPill: {
    backgroundColor: 'rgba(6, 26, 56, 0.82)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  photoCountText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },

  body: {
    paddingHorizontal: space.lg,
    paddingTop: 14,
    paddingBottom: 14,
    gap: 11,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: space.md,
  },
  titleWrap: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  subtitle: {
    fontSize: 13,
    fontWeight: '500',
  },

  specBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  specBarText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  regTag: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  regTagText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.4,
  },

  footerRow: {
    borderTopWidth: 1,
    paddingTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  assuranceWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  assuranceText: {
    fontSize: 12,
    fontWeight: '600',
  },
  ctaPill: {
    minHeight: 36,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  ctaText: {
    fontSize: 13,
    fontWeight: '800',
  },
});
