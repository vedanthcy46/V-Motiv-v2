import crypto from 'node:crypto';
import { HttpError } from '../errors.js';

export type MaskedCallProviderName = 'V_MOTIV_CONNECT' | 'EXOTEL_MASKED' | 'TWILIO_PROXY';

export interface InitiateMaskedCallInput {
  callSessionId: string;
  communicationSessionId: string;
  callerReference: string;
  receiverReference: string;
  /** Real owner phone resolved strictly server-side if external PSTN masking is invoked; NEVER returned to clients. */
  ownerPhoneE164?: string | null;
  visitorPhoneE164?: string | null;
  recordingRequested: boolean;
}

export interface InitiateMaskedCallResult {
  provider: MaskedCallProviderName;
  providerReference: string;
  mode: 'WEBRTC_IN_APP' | 'PSTN_MASKED';
  maskedNumberDisplay?: string | null;
}

/**
 * Pluggable masked call provider gateway.
 * - Defaults to V_MOTIV_CONNECT (in-app WebRTC via Socket.IO + durable HTTP signals),
 *   which exposes zero phone numbers and works inside mobile app & webview without PSTN leaks.
 * - Supports external Cloud Telephony masked calling via CONNECT_TELEPHONY_PROVIDER webhook/API,
 *   failing CLOSED on provider outage so an unverified call is never treated as connected.
 */
export async function dispatchMaskedCallToProvider(
  input: InitiateMaskedCallInput,
  fetchImpl: typeof fetch = fetch,
): Promise<InitiateMaskedCallResult> {
  const configuredProvider = (process.env.CONNECT_TELEPHONY_PROVIDER || 'V_MOTIV_CONNECT').trim().toUpperCase();

  if (configuredProvider === 'V_MOTIV_CONNECT' || configuredProvider === 'WEBRTC') {
    return {
      provider: 'V_MOTIV_CONNECT',
      providerReference: `vmc-webrtc-${input.callSessionId}`,
      mode: 'WEBRTC_IN_APP',
      maskedNumberDisplay: null,
    };
  }

  // External PSTN masked bridge (e.g. Exotel / Twilio)
  const endpoint = (process.env.CONNECT_TELEPHONY_API_URL || '').trim();
  const apiToken = (process.env.CONNECT_TELEPHONY_API_TOKEN || '').trim();
  if (!endpoint || !apiToken) {
    throw new HttpError(503, 'MASKED_CALL_PROVIDER_UNCONFIGURED', 'External masked calling provider is not configured.');
  }

  if (!input.ownerPhoneE164 || !input.visitorPhoneE164) {
    throw new HttpError(400, 'MASKED_PSTN_PHONE_REQUIRED', 'Verified phone numbers are required on both sides for PSTN masking.');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiToken}`,
        'X-Idempotency-Key': input.callSessionId,
      },
      signal: controller.signal,
      body: JSON.stringify({
        clientCallRef: input.callSessionId,
        from: input.visitorPhoneE164,
        to: input.ownerPhoneE164,
        virtualNumber: process.env.CONNECT_VIRTUAL_NUMBER || undefined,
        record: input.recordingRequested,
      }),
    });

    if (!resp.ok) {
      throw new HttpError(503, 'MASKED_CALL_PROVIDER_UNAVAILABLE', `Masked calling provider returned ${resp.status}.`);
    }
    const body = (await resp.json().catch(() => ({}))) as { providerCallId?: string; id?: string; virtualNumber?: string };
    const providerRef = body.providerCallId || body.id || `ext-${crypto.randomUUID()}`;
    return {
      provider: configuredProvider === 'TWILIO_PROXY' ? 'TWILIO_PROXY' : 'EXOTEL_MASKED',
      providerReference: providerRef,
      mode: 'PSTN_MASKED',
      maskedNumberDisplay: body.virtualNumber || process.env.CONNECT_VIRTUAL_NUMBER || null,
    };
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(503, 'MASKED_CALL_PROVIDER_UNAVAILABLE', 'Masked calling service temporarily unavailable. Call could not be connected.');
  } finally {
    clearTimeout(timeout);
  }
}

export type NormalizedProviderCallEvent =
  | 'CALL_RINGING'
  | 'CALL_ANSWERED'
  | 'CALL_CONNECTED'
  | 'CALL_REJECTED'
  | 'CALL_MISSED'
  | 'CALL_ENDED'
  | 'CALL_FAILED'
  | 'RECORDING_AVAILABLE';

export function mapProviderEventType(raw: string): NormalizedProviderCallEvent | null {
  const key = (raw || '').trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
  const map: Record<string, NormalizedProviderCallEvent> = {
    RINGING: 'CALL_RINGING',
    CALL_RINGING: 'CALL_RINGING',
    ANSWERED: 'CALL_ANSWERED',
    IN_PROGRESS: 'CALL_CONNECTED',
    CONNECTED: 'CALL_CONNECTED',
    CALL_CONNECTED: 'CALL_CONNECTED',
    BUSY: 'CALL_REJECTED',
    DECLINED: 'CALL_REJECTED',
    REJECTED: 'CALL_REJECTED',
    NO_ANSWER: 'CALL_MISSED',
    MISSED: 'CALL_MISSED',
    COMPLETED: 'CALL_ENDED',
    ENDED: 'CALL_ENDED',
    HANGUP: 'CALL_ENDED',
    FAILED: 'CALL_FAILED',
    CANCELLED: 'CALL_ENDED',
    RECORDING_READY: 'RECORDING_AVAILABLE',
    RECORDING_AVAILABLE: 'RECORDING_AVAILABLE',
  };
  return map[key] ?? null;
}
