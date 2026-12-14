import { NativeEventEmitter, NativeModules, Platform } from 'react-native';

export const PLAY_UPDATE_AVAILABILITY = {
  UNKNOWN: 0,
  UPDATE_NOT_AVAILABLE: 1,
  UPDATE_AVAILABLE: 2,
  DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS: 3,
} as const;

export const PLAY_INSTALL_STATUS = {
  UNKNOWN: 0,
  PENDING: 1,
  DOWNLOADING: 2,
  INSTALLING: 3,
  INSTALLED: 4,
  FAILED: 5,
  CANCELED: 6,
  DOWNLOADED: 11,
} as const;

export type PlayUpdateMode = 'IMMEDIATE' | 'FLEXIBLE';

export interface PlayUpdateCheckResult {
  available: boolean;
  updateAvailability: number;
  availableVersionCode?: number;
  updatePriority?: number;
  installStatus: number;
  immediateAllowed: boolean;
  flexibleAllowed: boolean;
  clientVersionStalenessDays?: number | null;
  unavailableReason?: string;
}

export interface PlayUpdateStartResult {
  started: boolean;
  alreadyDownloaded?: boolean;
  accepted?: boolean;
  cancelled?: boolean;
  failed?: boolean;
  resultCode?: number;
  reason?: string;
}

export interface PlayInstallStateEvent {
  status: number;
  bytesDownloaded: number;
  totalBytesToDownload: number;
  errorCode: number;
}

interface NativePlayInAppUpdateModule {
  checkForUpdate(): Promise<PlayUpdateCheckResult>;
  startUpdate(mode: PlayUpdateMode): Promise<PlayUpdateStartResult>;
  completeUpdate(): Promise<boolean>;
  addListener?(eventName: string): void;
  removeListeners?(count: number): void;
}

const nativeModule = (
  Platform.OS === 'android' ? NativeModules.PlayInAppUpdate : undefined
) as NativePlayInAppUpdateModule | undefined;

export function isPlayInAppUpdateSupported(): boolean {
  return Platform.OS === 'android' && Boolean(nativeModule?.checkForUpdate && nativeModule?.startUpdate);
}

export async function checkPlayUpdate(): Promise<PlayUpdateCheckResult | null> {
  if (!isPlayInAppUpdateSupported() || !nativeModule) return null;
  try {
    return await nativeModule.checkForUpdate();
  } catch {
    return null;
  }
}

export async function startPlayUpdate(mode: PlayUpdateMode): Promise<PlayUpdateStartResult | null> {
  if (!isPlayInAppUpdateSupported() || !nativeModule) return null;
  try {
    return await nativeModule.startUpdate(mode);
  } catch {
    return null;
  }
}

export async function completePlayUpdate(): Promise<boolean> {
  if (!isPlayInAppUpdateSupported() || !nativeModule?.completeUpdate) return false;
  try {
    return await nativeModule.completeUpdate();
  } catch {
    return false;
  }
}

export function subscribePlayInstallState(listener: (event: PlayInstallStateEvent) => void): () => void {
  if (!isPlayInAppUpdateSupported() || !nativeModule) return () => {};
  const emitter = new NativeEventEmitter(nativeModule as unknown as ConstructorParameters<typeof NativeEventEmitter>[0]);
  const sub = emitter.addListener('PlayInAppUpdateState', listener);
  return () => sub.remove();
}
