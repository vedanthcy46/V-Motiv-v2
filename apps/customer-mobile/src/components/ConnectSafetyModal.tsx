import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { ShieldAlert, Ban, X } from 'lucide-react-native';
import type { ConnectAbuseCategory } from '../services/connect-public';
import { radius, space, useAppTheme } from '../theme';
import { confirmAction, ConfirmModalPortal } from './ConfirmModal';

const REPORT_CATEGORIES: Array<{ key: ConnectAbuseCategory; label: string }> = [
  { key: 'HARASSMENT', label: 'Harassment' },
  { key: 'THREATENING_BEHAVIOUR', label: 'Threatening behaviour' },
  { key: 'FRAUD_OR_SCAM', label: 'Fraud or scam' },
  { key: 'SUSPICIOUS_PAYMENT_REQUEST', label: 'Suspicious payment request' },
  { key: 'SPAM', label: 'Spam / unwanted solicitation' },
  { key: 'INAPPROPRIATE_MESSAGES', label: 'Inappropriate messages' },
  { key: 'UNWANTED_CALLS', label: 'Unwanted / repeated calls' },
  { key: 'PRIVACY_VIOLATION', label: 'Privacy violation / PII request' },
  { key: 'OTHER', label: 'Other safety concern' },
];

interface ConnectSafetyModalProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  onSubmitReport: (input: {
    category: ConnectAbuseCategory;
    description?: string;
    alsoBlock: boolean;
  }) => Promise<void>;
  onBlockOnly?: () => Promise<void>;
}

export function ConnectSafetyModal({
  visible,
  onClose,
  title = 'Report or Block Contact',
  onSubmitReport,
  onBlockOnly,
}: ConnectSafetyModalProps) {
  const { theme } = useAppTheme();
  const [category, setCategory] = useState<ConnectAbuseCategory>('HARASSMENT');
  const [description, setDescription] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const handleReport = async () => {
    const selectedLabel = REPORT_CATEGORIES.find(c => c.key === category)?.label || 'Safety concern';
    const confirmed = await confirmAction({
      title: alsoBlock ? 'Submit Report & Block?' : 'Submit Safety Report?',
      message: alsoBlock
        ? `Report this contact for "${selectedLabel}" and block them immediately?`
        : `Submit a Trust & Safety report for "${selectedLabel}"?`,
      confirmText: alsoBlock ? 'Report & Block' : 'Submit Report',
      cancelText: 'Cancel',
      tone: alsoBlock ? 'danger' : 'warning',
      icon: 'shield',
    });
    if (!confirmed) return;

    setSubmitting(true);
    try {
      await onSubmitReport({
        category,
        description: description.trim() || undefined,
        alsoBlock,
      });
      setDescription('');
      onClose();
    } catch (err: any) {
      Alert.alert('Could not submit report', err?.message || 'Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickBlock = async () => {
    if (!onBlockOnly) return;
    const confirmed = await confirmAction({
      title: 'Block Immediately?',
      message: 'They will immediately be prevented from calling or messaging you on this contact link.',
      confirmText: 'Block Now',
      cancelText: 'Cancel',
      tone: 'danger',
      icon: 'shield',
    });
    if (!confirmed) return;

    setSubmitting(true);
    try {
      await onBlockOnly();
      onClose();
    } catch (err: any) {
      Alert.alert('Block failed', err?.message || 'Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <ShieldAlert size={20} color="#DC2626" />
              <Text style={[styles.title, { color: theme.colors.textPrimary }]}>{title}</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10}>
              <X size={20} color={theme.colors.textSecondary} />
            </Pressable>
          </View>

          <ScrollView style={{ maxHeight: 430 }} showsVerticalScrollIndicator={false}>
            <Text style={[styles.subtitle, { color: theme.colors.textSecondary }]}>
              Your personal identity remains hidden. Reports are reviewed by V MOTIV Trust &amp; Safety.
            </Text>

            <View style={styles.chipWrap}>
              {REPORT_CATEGORIES.map(item => {
                const selected = category === item.key;
                return (
                  <Pressable
                    key={item.key}
                    onPress={() => setCategory(item.key)}
                    style={[
                      styles.chip,
                      {
                        borderColor: selected ? '#F7B503' : theme.colors.border,
                        backgroundColor: selected ? 'rgba(247,181,3,0.16)' : theme.colors.background,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: selected ? '700' : '500',
                        color: theme.colors.textPrimary,
                      }}
                    >
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <TextInput
              value={description}
              onChangeText={setDescription}
              multiline
              maxLength={800}
              placeholder="Optional: describe what happened (e.g. asked for UPI/OTP, repeated calls)..."
              placeholderTextColor={theme.colors.textSecondary}
              style={[
                styles.input,
                {
                  color: theme.colors.textPrimary,
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.background,
                },
              ]}
            />

            <View style={[styles.switchRow, { borderColor: theme.colors.border }]}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={{ fontWeight: '700', color: theme.colors.textPrimary, fontSize: 13 }}>
                  Also block this participant immediately
                </Text>
                <Text style={{ color: theme.colors.textSecondary, fontSize: 11, marginTop: 2 }}>
                  Stops calls and messages immediately without waiting for moderator approval.
                </Text>
              </View>
              <Switch value={alsoBlock} onValueChange={setAlsoBlock} trackColor={{ true: '#061A38' }} />
            </View>
          </ScrollView>

          <View style={styles.actions}>
            {onBlockOnly && (
              <Pressable
                disabled={submitting}
                onPress={handleQuickBlock}
                style={[styles.blockBtn, { borderColor: '#FCA5A5' }]}
              >
                <Ban size={15} color="#DC2626" />
                <Text style={{ color: '#DC2626', fontWeight: '700', fontSize: 13 }}>Block Only</Text>
              </Pressable>
            )}
            <Pressable
              disabled={submitting}
              onPress={handleReport}
              style={[styles.submitBtn, { backgroundColor: '#061A38', opacity: submitting ? 0.6 : 1 }]}
            >
              {submitting ? (
                <ActivityIndicator color="#F7B503" size="small" />
              ) : (
                <Text style={{ color: '#F7B503', fontWeight: '800', fontSize: 14 }}>
                  Submit Safety Report
                </Text>
              )}
            </Pressable>
          </View>
        </View>
      </View>
      {visible ? <ConfirmModalPortal /> : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(6, 26, 56, 0.6)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
    borderWidth: 1,
    padding: space.lg,
    gap: space.md,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 12,
    lineHeight: 17,
    marginBottom: space.md,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: space.md,
  },
  chip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  input: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: 12,
    minHeight: 84,
    textAlignVertical: 'top',
    fontSize: 13,
    marginBottom: space.md,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: radius.md,
    padding: 12,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  blockBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  submitBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    paddingVertical: 13,
  },
});
