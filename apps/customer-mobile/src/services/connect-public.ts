/**
 * First-party, public V MOTIV Connect scanner API. It intentionally does not
 * send a Firebase token: a passer-by must be able to alert an owner without an
 * account, and the API returns no registration number, address, or phone data.
 */
import { apiBaseUrl, getOptionalAuthToken, resolveRequestUrl } from '../api';

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

/** Accept the V2 printed URL, an unwrapped token, or the app deep link. */
export function parseConnectQr(value: string): { token: string } | null {
  const candidate = value.trim();
  if (TOKEN_PATTERN.test(candidate)) return { token: candidate };

  try {
    const url = new URL(candidate);
    const match = url.pathname.match(/(?:^|\/)connect\/([A-Za-z0-9_-]{32,128})(?:\/|$)/i);
    const pathToken = match?.[1];
    if (pathToken && TOKEN_PATTERN.test(pathToken)) return { token: pathToken };

    if (url.protocol === 'vmotiv:' && url.hostname === 'connect') {
      const token = url.searchParams.get('token') || '';
      if (TOKEN_PATTERN.test(token)) return { token };
    }
    // Also accept web/universal paths ending in /connect/scan?token=...
    if (url.pathname.toLowerCase().includes('/connect/scan')) {
      const token = url.searchParams.get('token') || '';
      if (TOKEN_PATTERN.test(token)) return { token };
    }
  } catch {
    // A malformed scan is handled by the caller with a clear, safe error.
  }
  return null;
}

export type PublicConnectVehicle = {
  nickname: string;
  make?: string;
  model?: string;
  year?: number;
  messagingEnabled: boolean;
  callingEnabled: boolean;
  /** True when the signed-in person scanning is this vehicle's owner (they cannot call or message themselves). */
  isOwnVehicle?: boolean;
  safetyNotice?: string;
  recordingPolicy?: {
    recordingEnabled: boolean;
    requireDualConsent: boolean;
    consentVersion: string;
  };
};

export type ConnectAbuseCategory =
  | 'HARASSMENT'
  | 'THREATENING_BEHAVIOUR'
  | 'FRAUD_OR_SCAM'
  | 'SUSPICIOUS_PAYMENT_REQUEST'
  | 'SPAM'
  | 'INAPPROPRIATE_MESSAGES'
  | 'UNWANTED_CALLS'
  | 'PRIVACY_VIOLATION'
  | 'OTHER';

type PublicAlertReason = 'BLOCKING_ACCESS' | 'LIGHTS_ON' | 'DAMAGE_OR_ACCIDENT' | 'SAFETY_CONCERN' | 'OTHER';
type ApiError = Error & { status?: number; code?: string };

/** What a person should read for each error the Connect API can return (it sends a code, not a sentence). */
const CONNECT_ERROR_MESSAGES: Record<string, string> = {
  CONNECT_STICKER_NOT_FOUND: 'This V MOTIV Connect sticker was not recognised.',
  CONNECT_LINK_NOT_FOUND: 'This V MOTIV Connect sticker is not active.',
  INVALID_CONNECT_QR_TOKEN: 'This QR code is not a valid V MOTIV Connect sticker.',
  CONNECT_CALL_NOT_FOUND: 'This call is no longer available. Please start a new one.',
  CONNECT_CALL_CLOSED: 'The owner has ended or declined this call.',
  CONNECT_CALL_NOT_RINGING: 'This call is no longer ringing.',
  CONNECT_SELF_CONTACT: 'This is your own vehicle, so you cannot call or message yourself. Open My Garage to see its alerts.',
  CONNECT_CALLING_DISABLED: 'The owner is not taking voice calls for this vehicle. You can chat or send an alert instead.',
  CONNECT_MESSAGING_DISABLED: 'The owner is not taking chat messages for this vehicle. You can call or send an alert instead.',
  RATE_LIMITED: 'Too many requests. Please wait a moment and try again.',
  INVALID_INPUT: 'Something in that request was not valid. Please try again.',
};

export function describeConnectFailure(status: number, body: { message?: string; error?: string; code?: string } | null): string {
  if (body?.code && CONNECT_ERROR_MESSAGES[body.code]) return CONNECT_ERROR_MESSAGES[body.code]!;
  if (body?.message) return body.message;
  if (body?.error) return body.error;
  if (status === 429) return CONNECT_ERROR_MESSAGES.RATE_LIMITED!;
  if (status >= 500) return `V MOTIV Connect is not responding right now (error ${status}). Please try again in a minute.`;
  return `Unable to contact V MOTIV Connect (${body?.code || `error ${status}`}).`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  // Public scans work without signing in. If the person is signed in, say so, only so the server can recognise an owner scanning
  // their own vehicle; it is optional and ignored if it cannot be read.
  const token = await getOptionalAuthToken();
  const response = await fetch(resolveRequestUrl(`/api/v2/public/connect${path}`), {
    ...init,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init?.headers,
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(describeConnectFailure(response.status, body)) as ApiError;
    error.status = response.status;
    error.code = body?.code;
    throw error;
  }
  return body as T;
}

export async function lookupPublicConnectVehicle(token: string): Promise<PublicConnectVehicle> {
  const response = await request<{
    active: boolean;
    isOwnVehicle?: boolean;
    vehicle: PublicConnectVehicle;
    safetyNotice?: string;
    recordingPolicy?: PublicConnectVehicle['recordingPolicy'];
  }>(`/${encodeURIComponent(token)}`);
  if (!response.active) throw new Error('This V MOTIV Connect sticker is temporarily paused by its owner.');
  return {
    ...response.vehicle,
    isOwnVehicle: Boolean(response.isOwnVehicle),
    safetyNotice: response.safetyNotice,
    recordingPolicy: response.recordingPolicy,
  };
}

export async function sendPublicConnectAlert(
  token: string,
  reason: PublicAlertReason,
  message?: string,
  photos?: string[],
): Promise<{ success: boolean; alertId: string; deduplicated?: boolean }> {
  return request(`/${encodeURIComponent(token)}/alerts`, {
    method: 'POST',
    body: JSON.stringify({
      reason,
      message: message?.trim() || undefined,
      photos: photos && photos.length > 0 ? photos : undefined,
    }),
  });
}

export async function uploadPublicConnectPhoto(
  token: string,
  base64Data: string,
  mimeType = 'image/jpeg',
): Promise<{ url: string; secureUrl: string }> {
  return request(`/${encodeURIComponent(token)}/photos`, {
    method: 'POST',
    body: JSON.stringify({ base64Data, mimeType }),
  });
}

export async function requestPublicConnectCall(
  token: string,
  mode: 'VOICE' | 'CHAT' = 'VOICE',
  initialMessage?: string,
  options?: {
    guestSessionToken?: string | null;
    recordingRequested?: boolean;
    visitorRecordingConsent?: 'GRANTED' | 'DENIED' | 'NOT_REQUESTED';
  },
): Promise<{
  callSessionId: string;
  status: string;
  alreadyPending?: boolean;
  sessionId?: string;
  sessionReference?: string;
  guestSessionToken?: string | null;
  monitoringNotice?: string;
  recordingPolicy?: PublicConnectVehicle['recordingPolicy'] & { noticeText?: string };
}> {
  return request(`/${encodeURIComponent(token)}/call-requests`, {
    method: 'POST',
    headers: options?.guestSessionToken ? { 'x-connect-session-token': options.guestSessionToken } : undefined,
    body: JSON.stringify({
      consentGiven: true,
      mode,
      initialMessage: initialMessage?.trim() || undefined,
      ...(options?.recordingRequested !== undefined ? { recordingRequested: options.recordingRequested } : {}),
      ...(options?.visitorRecordingConsent ? { visitorRecordingConsent: options.visitorRecordingConsent } : {}),
    }),
  });
}

export async function fetchPublicRealtimeTicket(
  token: string,
  callSessionId: string,
): Promise<{ ticket: string; expiresAt: string }> {
  return request(`/${encodeURIComponent(token)}/calls/${encodeURIComponent(callSessionId)}/realtime-ticket`, {
    method: 'POST',
  });
}

export type WebRtcSignal = {
  id?: string;
  kind: 'OFFER' | 'ANSWER' | 'ICE' | 'HANGUP' | 'CHAT';
  /** Who sent it ('VISITOR' or 'OWNER'); set on saved signals. */
  senderRole?: string;
  payload: Record<string, unknown>;
  createdAt?: string;
};

export async function fetchPublicCallSignals(
  token: string,
  callSessionId: string,
  after?: string,
): Promise<{ status: string; items: WebRtcSignal[] }> {
  return request(`/${encodeURIComponent(token)}/calls/${encodeURIComponent(callSessionId)}/signals${after ? `?after=${encodeURIComponent(after)}` : ''}`);
}

export async function sendPublicCallSignal(
  token: string,
  callSessionId: string,
  kind: WebRtcSignal['kind'],
  payload: Record<string, unknown>,
  guestSessionToken?: string | null,
): Promise<{ success: boolean; safety?: { warningBanner: string | null; riskScore: number; deliveryStatus: string } }> {
  return request(`/${encodeURIComponent(token)}/calls/${encodeURIComponent(callSessionId)}/signals`, {
    method: 'POST',
    headers: guestSessionToken ? { 'x-connect-session-token': guestSessionToken } : undefined,
    body: JSON.stringify({ kind, payload }),
  });
}

export async function reportPublicConnectAbuse(
  token: string,
  input: {
    callSessionId?: string;
    communicationSessionId?: string;
    category: ConnectAbuseCategory;
    description?: string;
    alsoBlock?: boolean;
  },
  guestSessionToken?: string | null,
): Promise<{ reportId: string; status: string; caseNumber?: string | null; blocked: boolean }> {
  return request(`/${encodeURIComponent(token)}/reports`, {
    method: 'POST',
    headers: guestSessionToken ? { 'x-connect-session-token': guestSessionToken } : undefined,
    body: JSON.stringify(input),
  });
}

export async function blockPublicConnectParticipant(
  token: string,
  input: { callSessionId?: string; communicationSessionId?: string; reason?: string },
  guestSessionToken?: string | null,
): Promise<{ blocked: boolean; blockId: string; message: string }> {
  return request(`/${encodeURIComponent(token)}/blocks`, {
    method: 'POST',
    headers: guestSessionToken ? { 'x-connect-session-token': guestSessionToken } : undefined,
    body: JSON.stringify(input),
  });
}

export async function sendPublicRecordingConsent(
  token: string,
  callSessionId: string,
  decision: 'GRANTED' | 'DENIED' | 'REVOKED',
  guestSessionToken?: string | null,
): Promise<{ recordingConsentStatus: string; recordingPermitted: boolean; metadataOnlyFallback: boolean }> {
  return request(`/${encodeURIComponent(token)}/calls/${encodeURIComponent(callSessionId)}/recording-consent`, {
    method: 'POST',
    headers: guestSessionToken ? { 'x-connect-session-token': guestSessionToken } : undefined,
    body: JSON.stringify({ decision }),
  });
}

export function resolveRealtimeSocketUrl(): string {
  if (process.env.EXPO_PUBLIC_REALTIME_URL) {
    return process.env.EXPO_PUBLIC_REALTIME_URL;
  }
  const base = apiBaseUrl();
  return base.replace(/\/api\/v[0-9]+\/?$/, '').replace(/\/api\/?$/, '');
}

