import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  AlertTriangle,
  CheckCircle2,
  LogOut,
  QrCode,
  ShieldAlert,
  Trash2,
} from 'lucide-react-native';
import { radius, useAppTheme } from '../theme';
import {
  addPortalId,
  enqueueConfirmRequest,
  normalizeConfirmOptions,
  removePortalId,
  resolveHeadConfirmRequest,
  type ConfirmIconName,
  type ConfirmOptions,
  type QueuedConfirmRequest,
} from './confirm-state';

export type { ConfirmIconName, ConfirmOptions, ConfirmTone } from './confirm-state';

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

interface ConfirmContextValue {
  confirm: ConfirmFn;
  active: QueuedConfirmRequest | null;
  busy: boolean;
  topPortalId: number | null;
  registerPortal: (id: number) => void;
  unregisterPortal: (id: number) => void;
  handleCancel: () => void;
  handleConfirm: () => Promise<void>;
}

const ConfirmContext = createContext<ConfirmContextValue | null>(null);

let activeConfirmHandler: ConfirmFn | null = null;
let nextPortalId = 1;

/**
 * Common reusable confirmation helper usable from any screen, component, or handler.
 * Shows the branded V MOTIV ConfirmModal when mounted under ConfirmProvider,
 * falling back to native Alert.alert if invoked before mount or in isolation.
 */
export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  if (activeConfirmHandler) {
    return activeConfirmHandler(options);
  }
  const normalized = normalizeConfirmOptions(options);
  return new Promise<boolean>((resolve) => {
    Alert.alert(normalized.title, normalized.message, [
      { text: normalized.cancelText, style: 'cancel', onPress: () => resolve(false) },
      {
        text: normalized.confirmText,
        style: normalized.tone === 'danger' ? 'destructive' : 'default',
        onPress: async () => {
          if (normalized.onConfirm) {
            await normalized.onConfirm();
          }
          resolve(true);
        },
      },
    ]);
  });
}

export function useConfirm(): { confirm: ConfirmFn } {
  const ctx = useContext(ConfirmContext);
  if (ctx) return { confirm: ctx.confirm };
  return { confirm: confirmAction };
}

function renderToneIcon(icon: ConfirmIconName, colorHex: string) {
  switch (icon) {
    case 'trash':
      return <Trash2 size={24} color={colorHex} />;
    case 'shield':
      return <ShieldAlert size={24} color={colorHex} />;
    case 'logout':
      return <LogOut size={24} color={colorHex} />;
    case 'qr':
      return <QrCode size={24} color={colorHex} />;
    case 'check':
      return <CheckCircle2 size={24} color={colorHex} />;
    case 'warning':
    default:
      return <AlertTriangle size={24} color={colorHex} />;
  }
}

function ConfirmDialogSurface({
  active,
  busy,
  onCancel,
  onConfirm,
}: {
  active: QueuedConfirmRequest;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { theme, isDark } = useAppTheme();
  const tone = active.options.tone;
  const iconColor =
    tone === 'danger'
      ? '#EF4444'
      : tone === 'warning'
        ? '#D97706'
        : isDark
          ? theme.colors.brandAccent
          : theme.colors.brandNavy;

  const iconBg =
    tone === 'danger'
      ? isDark
        ? 'rgba(239, 68, 68, 0.16)'
        : '#FEF2F2'
      : tone === 'warning'
        ? isDark
          ? 'rgba(247, 181, 3, 0.16)'
          : '#FEF3C7'
        : isDark
          ? 'rgba(247, 181, 3, 0.16)'
          : '#EDF2F8';

  const confirmBtnBg = tone === 'danger' ? '#DC2626' : theme.colors.brandAccent;
  const confirmBtnText = tone === 'danger' ? '#FFFFFF' : '#061A38';

  return (
    <View style={styles.backdrop}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Dismiss confirmation"
        style={StyleSheet.absoluteFill}
        onPress={onCancel}
      />
      <View
        accessibilityViewIsModal
        style={[
          styles.card,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
          },
        ]}
      >
        <View style={[styles.iconBadge, { backgroundColor: iconBg }]}>
          {renderToneIcon(active.options.icon, iconColor)}
        </View>

        <Text style={[styles.title, { color: theme.colors.textPrimary }]}>
          {active.options.title}
        </Text>

        <Text style={[styles.message, { color: theme.colors.textSecondary }]}>
          {active.options.message}
        </Text>

        <View style={styles.actionsRow}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={active.options.cancelText}
            onPress={onCancel}
            disabled={busy}
            activeOpacity={0.8}
            style={[
              styles.actionBtn,
              styles.cancelBtn,
              {
                backgroundColor: isDark ? theme.colors.surfaceSecondary : '#F1F5F9',
                borderColor: theme.colors.border,
              },
            ]}
          >
            <Text style={[styles.cancelText, { color: theme.colors.textPrimary }]}>
              {active.options.cancelText}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={active.options.confirmText}
            onPress={onConfirm}
            disabled={busy}
            activeOpacity={0.85}
            style={[
              styles.actionBtn,
              { backgroundColor: confirmBtnBg, opacity: busy ? 0.75 : 1 },
            ]}
          >
            {busy ? (
              <ActivityIndicator size="small" color={confirmBtnText} />
            ) : (
              <Text style={[styles.confirmText, { color: confirmBtnText }]}>
                {active.options.confirmText}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

/**
 * Optional portal placed at the bottom of an open React Native <Modal> so confirmation
 * dialogs render cleanly above that modal on both iOS and Android without modal-stacking conflicts.
 */
export function ConfirmModalPortal() {
  const ctx = useContext(ConfirmContext);
  const registerPortal = ctx?.registerPortal;
  const unregisterPortal = ctx?.unregisterPortal;
  const [portalId] = useState(() => nextPortalId++);

  useEffect(() => {
    if (!registerPortal || !unregisterPortal) return undefined;
    registerPortal(portalId);
    return () => unregisterPortal(portalId);
  }, [registerPortal, unregisterPortal, portalId]);

  if (!ctx || !ctx.active || ctx.topPortalId !== portalId) {
    return null;
  }

  return (
    <View style={styles.portalOverlay} pointerEvents="auto">
      <ConfirmDialogSurface
        active={ctx.active}
        busy={ctx.busy}
        onCancel={ctx.handleCancel}
        onConfirm={() => void ctx.handleConfirm()}
      />
    </View>
  );
}

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const queueRef = useRef<QueuedConfirmRequest[]>([]);
  const actionLockRef = useRef(false);
  const [queue, setQueue] = useState<QueuedConfirmRequest[]>([]);
  const [portals, setPortals] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);

  const confirm = useCallback<ConfirmFn>((options) => {
    return new Promise<boolean>((resolve) => {
      const next = enqueueConfirmRequest(queueRef.current, options, resolve);
      queueRef.current = next;
      setQueue(next);
    });
  }, []);

  useEffect(() => {
    activeConfirmHandler = confirm;
    return () => {
      if (activeConfirmHandler === confirm) {
        activeConfirmHandler = null;
      }
      const pending = queueRef.current;
      queueRef.current = [];
      pending.forEach((item) => item.resolve(false));
    };
  }, [confirm]);

  const registerPortal = useCallback((id: number) => {
    setPortals((prev) => addPortalId(prev, id));
  }, []);

  const unregisterPortal = useCallback((id: number) => {
    setPortals((prev) => removePortalId(prev, id));
  }, []);

  const active = queue[0] ?? null;
  const topPortalId = portals.length ? portals[portals.length - 1]! : null;

  useEffect(() => {
    if (active) {
      Keyboard.dismiss();
    }
  }, [active?.id]);

  const dismissRequest = useCallback((targetId: number, result: boolean) => {
    const { target, rest } = resolveHeadConfirmRequest(queueRef.current, targetId);
    if (!target) return;
    queueRef.current = rest;
    setQueue(rest);
    target.resolve(result);
  }, []);

  const handleCancel = useCallback(() => {
    if (busy || actionLockRef.current) return;
    const current = queueRef.current[0];
    if (!current) return;
    dismissRequest(current.id, false);
  }, [busy, dismissRequest]);

  const handleConfirm = useCallback(async () => {
    const current = queueRef.current[0];
    if (!current || busy || actionLockRef.current) return;
    if (!current.options.onConfirm) {
      dismissRequest(current.id, true);
      return;
    }
    actionLockRef.current = true;
    setBusy(true);
    try {
      await current.options.onConfirm();
      dismissRequest(current.id, true);
    } catch {
      dismissRequest(current.id, false);
    } finally {
      actionLockRef.current = false;
      setBusy(false);
    }
  }, [busy, dismissRequest]);

  const value = useMemo<ConfirmContextValue>(
    () => ({
      confirm,
      active,
      busy,
      topPortalId,
      registerPortal,
      unregisterPortal,
      handleCancel,
      handleConfirm,
    }),
    [confirm, active, busy, topPortalId, registerPortal, unregisterPortal, handleCancel, handleConfirm],
  );

  return (
    <ConfirmContext.Provider value={value}>
      {children}
      <Modal
        visible={Boolean(active && topPortalId === null)}
        transparent
        presentationStyle="overFullScreen"
        animationType="fade"
        statusBarTranslucent
        onRequestClose={handleCancel}
      >
        {active ? (
          <ConfirmDialogSurface
            active={active}
            busy={busy}
            onCancel={handleCancel}
            onConfirm={() => void handleConfirm()}
          />
        ) : null}
      </Modal>
    </ConfirmContext.Provider>
  );
}

const styles = StyleSheet.create({
  portalOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 99999,
    elevation: 99999,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(6, 26, 56, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    borderRadius: radius.card ?? 18,
    borderWidth: 1,
    paddingHorizontal: 22,
    paddingTop: 22,
    paddingBottom: 20,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.22,
    shadowRadius: 20,
    elevation: 14,
  },
  iconBadge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 8,
  },
  message: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 20,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
  },
  actionBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  cancelBtn: {
    borderWidth: 1,
  },
  cancelText: {
    fontSize: 14,
    fontWeight: '700',
  },
  confirmText: {
    fontSize: 14,
    fontWeight: '800',
  },
});
