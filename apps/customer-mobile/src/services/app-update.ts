import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Application from 'expo-application';
import { api } from '../api';
import {
  choosePlayUpdateMode,
  compareVersions,
  decideUpdate,
  dismissalKey,
  type AppUpdateConfig,
  type UpdateDecision,
} from '../utils/app-version';
import {
  checkPlayUpdate,
  completePlayUpdate,
  isPlayInAppUpdateSupported,
  PLAY_INSTALL_STATUS,
  PLAY_UPDATE_AVAILABILITY,
  startPlayUpdate,
  subscribePlayInstallState,
  type PlayUpdateCheckResult,
} from './play-in-app-update';

const DISMISSED_KEY = 'vmotiv.update.dismissed.v1';
const PLAY_DISMISSED_KEY = 'vmotiv.play.update.dismissed.v1';
/** "Later" hides the card for this long (a newer version brings it back at once). */
const DISMISS_FOR_MS = 24 * 60 * 60 * 1000;
/** How often the app asks the server / Play Store again while returning to foreground. */
const RECHECK_AFTER_MS = 10 * 60 * 1000;

export type PlayUpdateBannerState =
  | { phase: 'idle' }
  | { phase: 'downloading'; progressPercent: number | null }
  | { phase: 'downloaded' };

export const currentAppVersion = (): string => Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? '0.0.0';

export const currentBuildCode = (): number | null => {
  const code = Number.parseInt(String(Application.nativeBuildVersion ?? ''), 10);
  return Number.isFinite(code) ? code : null;
};

async function readDismissed(storageKey: string): Promise<string | null> {
  try {
    const raw = await AsyncStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { version?: string; at?: number };
    return parsed.version && parsed.at && Date.now() - parsed.at < DISMISS_FOR_MS ? parsed.version : null;
  } catch {
    return null;
  }
}

export async function fetchAppConfig(): Promise<AppUpdateConfig | null> {
  try {
    const platform = Platform.OS === 'ios' ? 'ios' : 'android';
    return await api<AppUpdateConfig>(`/api/v2/app-config?app=customer&platform=${platform}`);
  } catch {
    return null;
  }
}

/** The store page for this app: the link published in the app config, else the Play Store listing on Android. */
export function storeLink(config: { url: string | null }): string | null {
  if (config.url) return config.url;
  const id = Constants.expoConfig?.android?.package;
  return Platform.OS === 'android' && id ? `https://play.google.com/store/apps/details?id=${id}` : null;
}

/**
 * Coordinates Google Play Console In-App Updates (native Immediate / Flexible prompts on Android)
 * and falls back seamlessly to backend app-config + Play Store URL (for iOS / sideloaded builds / cancelled prompts).
 */
export function useAppUpdate(): {
  update: UpdateDecision;
  playState: PlayUpdateBannerState;
  dismiss: () => void;
  openStore: () => void;
  installDownloaded: () => void;
} {
  const current = currentAppVersion();
  const [update, setUpdate] = useState<UpdateDecision>({
    kind: 'none',
    current,
    currentCode: currentBuildCode(),
    latest: null,
    notes: null,
    url: null,
  });
  const [playState, setPlayState] = useState<PlayUpdateBannerState>({ phase: 'idle' });
  const lastCheck = useRef(0);
  const lastPlayInfo = useRef<PlayUpdateCheckResult | null>(null);
  const promptedPlayCode = useRef<number | null>(null);

  useEffect(() => {
    if (!isPlayInAppUpdateSupported()) return undefined;
    return subscribePlayInstallState(event => {
      if (event.status === PLAY_INSTALL_STATUS.DOWNLOADED) {
        setPlayState({ phase: 'downloaded' });
      } else if (event.status === PLAY_INSTALL_STATUS.DOWNLOADING) {
        const pct =
          event.totalBytesToDownload > 0
            ? Math.min(100, Math.max(0, Math.round((event.bytesDownloaded / event.totalBytesToDownload) * 100)))
            : null;
        setPlayState({ phase: 'downloading', progressPercent: pct });
      } else if (
        event.status === PLAY_INSTALL_STATUS.INSTALLED ||
        event.status === PLAY_INSTALL_STATUS.CANCELED ||
        event.status === PLAY_INSTALL_STATUS.FAILED
      ) {
        setPlayState({ phase: 'idle' });
      }
    });
  }, []);

  const check = useCallback(async () => {
    lastCheck.current = Date.now();
    const [config, playInfo, dismissedBackend, dismissedPlay] = await Promise.all([
      fetchAppConfig(),
      checkPlayUpdate(),
      readDismissed(DISMISSED_KEY),
      readDismissed(PLAY_DISMISSED_KEY),
    ]);

    lastPlayInfo.current = playInfo;
    const backendDecision = decideUpdate({
      current,
      currentCode: currentBuildCode(),
      config,
      dismissedVersion: dismissedBackend,
    });

    if (playInfo) {
      if (playInfo.installStatus === PLAY_INSTALL_STATUS.DOWNLOADED) {
        setPlayState({ phase: 'downloaded' });
        setUpdate({ ...backendDecision, kind: 'none' });
        return;
      }

      if (
        playInfo.updateAvailability === PLAY_UPDATE_AVAILABILITY.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS &&
        playInfo.immediateAllowed
      ) {
        await startPlayUpdate('IMMEDIATE');
        return;
      }

      if (playInfo.available) {
        const versionCodeKey = playInfo.availableVersionCode ? `play-${playInfo.availableVersionCode}` : null;
        const alreadyPromptedNow =
          Boolean(playInfo.availableVersionCode) && promptedPlayCode.current === playInfo.availableVersionCode;
        const dismissedBuild = Boolean(versionCodeKey && dismissedPlay === versionCodeKey) || alreadyPromptedNow;

        const mode = choosePlayUpdateMode({
          available: true,
          updatePriority: playInfo.updatePriority,
          immediateAllowed: playInfo.immediateAllowed,
          flexibleAllowed: playInfo.flexibleAllowed,
          backendRequired: backendDecision.kind === 'required',
          dismissedBuild,
        });

        if (mode === 'IMMEDIATE' || mode === 'FLEXIBLE') {
          if (playInfo.availableVersionCode) promptedPlayCode.current = playInfo.availableVersionCode;
          const res = await startPlayUpdate(mode);
          if (res?.alreadyDownloaded) {
            setPlayState({ phase: 'downloaded' });
            setUpdate({ ...backendDecision, kind: 'none' });
            return;
          }
          if (res?.started) {
            if (res.cancelled && mode === 'FLEXIBLE' && versionCodeKey) {
              void AsyncStorage.setItem(PLAY_DISMISSED_KEY, JSON.stringify({ version: versionCodeKey, at: Date.now() })).catch(() => undefined);
            }
            // If an IMMEDIATE Play prompt was cancelled, keep the required backend card visible so the user still sees the prompt.
            if (mode === 'IMMEDIATE' && res.cancelled && backendDecision.kind === 'required') {
              setUpdate(backendDecision);
            } else if (res.accepted) {
              setUpdate({ ...backendDecision, kind: 'none' });
            } else {
              setUpdate(backendDecision);
            }
            return;
          }
        }
      }
    }

    setUpdate(backendDecision);
  }, [current]);

  useEffect(() => {
    void check();
    const subscription = AppState.addEventListener('change', next => {
      if (next === 'active' && Date.now() - lastCheck.current > RECHECK_AFTER_MS) void check();
    });
    return () => subscription.remove();
  }, [check]);

  const dismiss = useCallback(() => {
    const key =
      update.kind === 'optional'
        ? dismissalKey(update, update.latest !== null && compareVersions(current, update.latest) === 0)
        : null;
    if (key) void AsyncStorage.setItem(DISMISSED_KEY, JSON.stringify({ version: key, at: Date.now() })).catch(() => undefined);
    setUpdate(prev => (prev.kind === 'required' ? prev : { ...prev, kind: 'none' }));
  }, [update, current]);

  const openStore = useCallback(() => {
    const playInfo = lastPlayInfo.current;
    if (playInfo?.available) {
      const mode = update.kind === 'required' && playInfo.immediateAllowed ? 'IMMEDIATE' : 'FLEXIBLE';
      void startPlayUpdate(mode).then(res => {
        if (!res?.started) {
          const link = storeLink({ url: update.url });
          if (link) void Linking.openURL(link).catch(() => undefined);
        }
      });
      return;
    }
    const link = storeLink({ url: update.url });
    if (link) void Linking.openURL(link).catch(() => undefined);
  }, [update.kind, update.url]);

  const installDownloaded = useCallback(() => {
    void completePlayUpdate();
  }, []);

  return { update, playState, dismiss, openStore, installDownloaded };
}
