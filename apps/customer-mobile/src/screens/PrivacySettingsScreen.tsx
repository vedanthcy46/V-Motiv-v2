import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useStackScreenBottomPadding } from '../layout/safe-layout';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ArrowLeft, CheckCircle2, Clock, Database, FileCheck, Lock, Shield, Trash2 } from 'lucide-react-native';
import { useAuth } from '../auth/AuthProvider';
import { color, radius, space, useAppTheme, type ThemeColors } from '../theme';
import type { RootStack } from '../navigation/types';
import { customer } from '../services/customer';
import { friendlyError } from '../format';
import { confirmAction } from '../components/ConfirmModal';

type Props = NativeStackScreenProps<RootStack, 'PrivacySettings'>;

const FALLBACK_DELETION_SCOPE = {
  version: 'VMOTIV-PRIVACY-DEL-V2026.1',
  willDelete: [
    { key: 'profile', label: 'Account Profile & Sign-In Access', description: 'Account is deactivated; name, phone, email & city are erased/anonymized and all sign-in sessions are revoked.' },
    { key: 'addresses', label: 'Saved Pickup & Delivery Addresses', description: 'All saved home, office and custom addresses are permanently deleted.' },
    { key: 'wishlistAndSearches', label: 'Shortlisted Cars & Saved Searches', description: 'All saved vehicle shortlists and custom search filters are permanently deleted.' },
    { key: 'notificationsAndDevices', label: 'Push Devices & Notifications', description: 'Registered push notification tokens, alert preferences and notifications are permanently deleted.' },
    { key: 'connectQrAndGarage', label: 'Connect QR Stickers & Vehicle Notes', description: 'All active Connect QR stickers are revoked, alert previews redacted, and registration/VIN/notes cleared.' },
  ],
  willRetain: [
    { key: 'financialTaxRecords', label: 'Invoices, Payment Receipts & Refunds', description: 'Tax invoices, payment receipts and refund records remain retained for statutory accounting compliance.' },
    { key: 'transactionLedgers', label: 'Completed Service, Rental & Sale Ledgers', description: 'Historical job cards, rental contracts and support cases stay linked to an anonymized account.' },
    { key: 'safetyLegalHolds', label: 'Safety Investigations & Legal Holds', description: 'Records under active Connect Safety legal hold remain preserved until cleared.' },
  ],
};

export function PrivacySettingsScreen({ navigation }: Props) {
  const bottomPadding = useStackScreenBottomPadding();
  const { user, state } = useAuth();
  const { colors, isDark } = useAppTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [message, setMessage] = useState('');
  const [scope, setScope] = useState(FALLBACK_DELETION_SCOPE);
  const [requests, setRequests] = useState<Array<{
    id: string;
    requestType: string;
    status: string;
    resolution?: string | null;
    createdAt: string;
  }>>([]);

  const loadPrivacyData = useCallback(async () => {
    try {
      const [remoteScope, history] = await Promise.all([
        customer.privacyDeletionScope().catch(() => null),
        state === 'signed-in' ? customer.privacyRequests().catch(() => []) : Promise.resolve([]),
      ]);
      if (remoteScope) setScope(remoteScope);
      if (Array.isArray(history)) setRequests(history);
    } catch {
      // Keep fallback copy visible
    }
  }, [state]);

  useEffect(() => {
    void loadPrivacyData();
  }, [loadPrivacyData]);

  const requestPrivacy = async (requestType: 'DATA_ACCESS' | 'ACCOUNT_DELETION') => {
    const isDeletion = requestType === 'ACCOUNT_DELETION';
    const deletionListText = scope.willDelete.map(item => `• ${item.label}`).join('\n');
    const ok = await confirmAction({
      title: isDeletion ? 'Request Account & Data Deletion?' : 'Request Account Data Copy?',
      message: isDeletion
        ? `Once approved by an admin, the following will be permanently deleted or anonymized:\n\n${deletionListText}\n\nTax invoices and legal-hold safety records remain retained for compliance.`
        : 'This creates a request for a copy of your account data. Support will review and respond.',
      confirmText: isDeletion ? 'Submit Deletion Request' : 'Submit Data Request',
      cancelText: 'Cancel',
      tone: isDeletion ? 'danger' : 'primary',
      icon: isDeletion ? 'trash' : 'shield',
    });
    if (!ok) return;
    try {
      await customer.createPrivacyRequest(requestType);
      setMessage(
        isDeletion
          ? 'Deletion request submitted. Once approved by an admin, your listed personal data will be erased.'
          : 'Data-access request submitted.',
      );
      await loadPrivacyData();
    } catch (error) {
      setMessage(friendlyError(error));
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <ArrowLeft size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Privacy & Terms</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottomPadding }]}>
        <View style={styles.card}>
          <View style={styles.iconRow}>
            <FileCheck size={20} color={colors.brandAccent} />
            <Text style={styles.cardTitle}>Terms of Service</Text>
          </View>
          <Text style={styles.bodyText}>
            Version: {user?.termsVersion || 'v1.0 (Standard Customer Agreement)'}
          </Text>
          <Text style={styles.bodyText}>
            Accepted At: {user?.termsAcceptedAt ? new Date(user.termsAcceptedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Verified upon sign-in'}
          </Text>
          <Text style={[styles.bodyText, { marginTop: space.sm, color: colors.textMuted, lineHeight: 18 }]}>
            Applies to customer account, vehicle enquiry, test-drive request and selling-request use of this application.
          </Text>
        </View>

        <View style={styles.card}>
          <View style={styles.iconRow}>
            <Lock size={20} color={colors.brandAccent} />
            <Text style={styles.cardTitle}>Identity & Authentication</Text>
          </View>
          <Text style={[styles.bodyText, { color: colors.textMuted, lineHeight: 18 }]}>
            Your login identity is securely verified through Google Sign-In and Firebase Authentication. We never store or handle your Google account passwords.
          </Text>
        </View>

        <View style={styles.card}>
          <View style={styles.iconRow}>
            <Trash2 size={20} color={colors.error} />
            <Text style={styles.cardTitle}>What Gets Deleted Once Approved</Text>
          </View>
          <Text style={[styles.bodyText, { color: colors.textMuted, marginBottom: 8 }]}>
            When you submit a deletion request and an administrator approves it, V MOTIV permanently deletes or anonymizes:
          </Text>
          {scope.willDelete.map(item => (
            <View key={item.key} style={styles.scopeRow}>
              <Text style={[styles.scopeLabel, { color: colors.textPrimary }]}>• {item.label}</Text>
              <Text style={[styles.scopeDesc, { color: colors.textMuted }]}>{item.description}</Text>
            </View>
          ))}
        </View>

        <View style={styles.card}>
          <View style={styles.iconRow}>
            <Database size={20} color={colors.brandAccent} />
            <Text style={styles.cardTitle}>Retained for Legal & Compliance</Text>
          </View>
          {scope.willRetain.map(item => (
            <View key={item.key} style={styles.scopeRow}>
              <Text style={[styles.scopeLabel, { color: colors.textPrimary }]}>• {item.label}</Text>
              <Text style={[styles.scopeDesc, { color: colors.textMuted }]}>{item.description}</Text>
            </View>
          ))}
        </View>

        <View style={styles.actionCard}>
          <Shield size={20} color={colors.textMuted} />
          <View style={styles.actionTextContainer}>
            <Text style={styles.actionTitle}>Manage Privacy Requests</Text>
            <Text style={styles.actionDesc}>
              Deletion requests require admin review to settle open rentals/services before executing permanent data removal.
            </Text>
          </View>
          <TouchableOpacity style={styles.supportLink} onPress={() => void requestPrivacy('DATA_ACCESS')}>
            <Text style={styles.supportLinkText}>Request my data</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.supportLink} onPress={() => void requestPrivacy('ACCOUNT_DELETION')}>
            <Text style={[styles.supportLinkText, { color: colors.error }]}>Request account &amp; data deletion</Text>
          </TouchableOpacity>
          {message ? (
            <Text accessibilityRole="alert" style={[styles.actionDesc, { color: message.includes('submitted') ? (isDark ? colors.brandAccent : colors.brandNavy) : colors.error }]}>
              {message}
            </Text>
          ) : null}
        </View>

        {requests.length > 0 ? (
          <View style={styles.card}>
            <View style={styles.iconRow}>
              <Clock size={18} color={colors.brandAccent} />
              <Text style={styles.cardTitle}>Your Submitted Requests</Text>
            </View>
            {requests.map(req => {
              const completed = req.status === 'COMPLETED' || req.status === 'APPROVED';
              return (
                <View key={req.id} style={[styles.reqRow, { borderTopColor: colors.border }]}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={[styles.scopeLabel, { color: colors.textPrimary }]}>
                      {req.requestType === 'ACCOUNT_DELETION' ? 'Account Deletion' : 'Data Access'}
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      {completed ? <CheckCircle2 size={13} color={colors.success} /> : null}
                      <Text style={{ fontSize: 12, fontWeight: '700', color: completed ? colors.success : req.status === 'REJECTED' ? colors.error : colors.brandAccent }}>
                        {req.status}
                      </Text>
                    </View>
                  </View>
                  <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 2 }}>
                    Submitted {new Date(req.createdAt).toLocaleDateString('en-IN')}
                  </Text>
                  {req.resolution ? (
                    <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 4 }}>
                      Admin note: {req.resolution}
                    </Text>
                  ) : null}
                </View>
              );
            })}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: space.md,
      paddingVertical: space.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    backBtn: {
      padding: space.xs,
    },
    headerTitle: {
      color: colors.textPrimary,
      fontSize: 16,
      fontWeight: '700',
    },
    content: {
      padding: space.md,
    },
    card: {
      backgroundColor: colors.surface,
      borderRadius: radius.md,
      padding: space.md,
      borderWidth: 1,
      borderColor: colors.border,
      marginBottom: space.md,
    },
    iconRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.sm,
      marginBottom: space.sm,
    },
    cardTitle: {
      color: colors.textPrimary,
      fontSize: 14,
      fontWeight: '700',
    },
    bodyText: {
      color: colors.textSecondary,
      fontSize: 13,
      marginBottom: 4,
    },
    scopeRow: {
      marginBottom: 8,
    },
    scopeLabel: {
      fontSize: 13,
      fontWeight: '700',
    },
    scopeDesc: {
      fontSize: 12,
      lineHeight: 17,
      marginTop: 2,
    },
    reqRow: {
      paddingTop: 10,
      marginTop: 8,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    actionCard: {
      backgroundColor: colors.surface,
      borderRadius: radius.md,
      padding: space.md,
      borderWidth: 1,
      borderColor: colors.border,
      marginBottom: space.md,
    },
    actionTextContainer: {
      marginVertical: space.sm,
    },
    actionTitle: {
      color: colors.textPrimary,
      fontSize: 13,
      fontWeight: '700',
    },
    actionDesc: {
      color: colors.textMuted,
      fontSize: 12,
      marginTop: 4,
      lineHeight: 18,
    },
    supportLink: {
      alignSelf: 'flex-start',
      marginTop: space.xs,
    },
    supportLinkText: {
      color: isDark ? colors.brandAccent : colors.brandNavy,
      fontSize: 13,
      fontWeight: '700',
    },
  });
