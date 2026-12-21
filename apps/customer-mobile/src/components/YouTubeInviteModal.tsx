import React from 'react';
import { Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ExternalLink, Play, X } from 'lucide-react-native';
import { BrandLogo } from './BrandLogo';
import { radius, space, useAppTheme } from '../theme';
import type { PublicYouTubeConfig } from '../services/youtube-state';

export function YouTubeInviteModal({
  visible,
  channel,
  onVisitChannel,
  onMaybeLater,
  onDismiss,
}: {
  visible: boolean;
  channel: PublicYouTubeConfig | null;
  onVisitChannel: () => void;
  onMaybeLater: () => void;
  onDismiss: () => void;
}) {
  const { theme, isDark } = useAppTheme();
  const c = theme.colors;

  if (!visible || !channel || !channel.configured || !channel.channelUrl) {
    return null;
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onDismiss}
      statusBarTranslucent
    >
      <View style={styles.backdrop}>
        <SafeAreaView style={styles.safeWrap} edges={['top', 'bottom', 'left', 'right']}>
          <View
            accessibilityViewIsModal
            style={[
              styles.card,
              {
                backgroundColor: isDark ? '#0A1E3D' : '#FFFFFF',
                borderColor: '#F7B503',
              },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close YouTube invitation"
              onPress={onDismiss}
              style={[
                styles.closeBtn,
                { backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : '#F1F5F9' },
              ]}
              hitSlop={10}
            >
              <X size={18} color={isDark ? '#FFFFFF' : '#061A38'} />
            </Pressable>

            <View style={styles.brandHeader}>
              <BrandLogo size={32} bodyColor={isDark ? '#FFFFFF' : '#061A38'} />
              <View style={styles.youtubeBadge}>
                <View style={styles.youtubeIconCircle}>
                  <Play size={13} color="#FFFFFF" fill="#FFFFFF" />
                </View>
                <Text style={styles.youtubeBadgeText}>YOUTUBE</Text>
              </View>
            </View>

            <Text accessibilityRole="header" style={[styles.heading, { color: c.textPrimary }]}>
              {channel.invitationHeading || 'Stay Connected with V MOTIV!'}
            </Text>

            <Text style={[styles.description, { color: c.textSecondary }]}>
              {channel.invitationDescription ||
                'Subscribe to our YouTube channel for useful car tips, vehicle updates, buying and selling guidance, and more.'}
            </Text>

            <View
              style={[
                styles.handleCard,
                {
                  backgroundColor: isDark ? '#061A38' : '#F8FAFC',
                  borderColor: isDark ? 'rgba(247, 181, 3, 0.35)' : '#E2E8F0',
                },
              ]}
            >
              <View style={styles.youtubeTile}>
                <Play size={16} color="#FFFFFF" fill="#FFFFFF" />
              </View>
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={[styles.channelName, { color: c.textPrimary }]}>
                  {channel.displayName || channel.channelName}
                </Text>
                {channel.channelHandle ? (
                  <Text style={styles.channelHandle}>{channel.channelHandle}</Text>
                ) : null}
              </View>
            </View>

            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={`${channel.ctaLabel || 'Visit Our YouTube Channel'} (${channel.channelHandle || channel.channelName})`}
              onPress={onVisitChannel}
              activeOpacity={0.88}
              style={styles.primaryCta}
            >
              <Play size={16} color="#061A38" fill="#061A38" />
              <Text style={styles.primaryCtaText}>
                {channel.ctaLabel || 'Visit Our YouTube Channel'}
              </Text>
              <ExternalLink size={15} color="#061A38" />
            </TouchableOpacity>

            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Maybe Later"
              onPress={onMaybeLater}
              activeOpacity={0.75}
              style={[
                styles.secondaryCta,
                { borderColor: isDark ? 'rgba(255,255,255,0.18)' : '#CBD5E1' },
              ]}
            >
              <Text style={[styles.secondaryCtaText, { color: c.textSecondary }]}>Maybe Later</Text>
            </TouchableOpacity>

            <Text style={[styles.tagline, { color: isDark ? '#94A3B8' : '#64748B' }]}>
              YOUR VEHICLE. OUR ACCOUNTABILITY.
            </Text>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(4, 14, 32, 0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: space.lg,
  },
  safeWrap: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
  },
  card: {
    width: '100%',
    borderRadius: 24,
    borderWidth: 1.5,
    padding: space.xl,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.3,
    shadowRadius: 24,
    elevation: 18,
  },
  closeBtn: {
    position: 'absolute',
    top: 14,
    right: 14,
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  brandHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: space.md,
    paddingRight: 36,
  },
  youtubeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(220, 38, 38, 0.14)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  youtubeIconCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#DC2626',
    alignItems: 'center',
    justifyContent: 'center',
  },
  youtubeBadgeText: {
    color: '#EF4444',
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  heading: {
    fontSize: 21,
    fontWeight: '900',
    lineHeight: 27,
  },
  description: {
    marginTop: 8,
    fontSize: 14,
    lineHeight: 20,
  },
  handleCard: {
    marginTop: space.lg,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  youtubeTile: {
    width: 38,
    height: 28,
    borderRadius: 8,
    backgroundColor: '#DC2626',
    alignItems: 'center',
    justifyContent: 'center',
  },
  channelName: {
    fontSize: 14.5,
    fontWeight: '800',
  },
  channelHandle: {
    marginTop: 2,
    fontSize: 13,
    fontWeight: '800',
    color: '#F7B503',
  },
  primaryCta: {
    marginTop: space.lg,
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: '#F7B503',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  primaryCtaText: {
    color: '#061A38',
    fontSize: 14.5,
    fontWeight: '900',
  },
  secondaryCta: {
    marginTop: 10,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  secondaryCtaText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  tagline: {
    marginTop: 14,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.1,
    textAlign: 'center',
  },
});
