import crypto from 'node:crypto';

const DEFAULT_FALLBACK_KEY = 'vmotiv-connect-dev-encryption-key-change-in-prod-32b';

function deriveAesKey(rawSecret?: string): Buffer {
  const secret = (rawSecret || process.env.CONNECT_CONTENT_ENCRYPTION_KEY || process.env.CONNECT_REALTIME_SECRET || DEFAULT_FALLBACK_KEY).trim();
  return crypto.createHash('sha256').update(secret).digest();
}

function getSignalSalt(): string {
  return (process.env.CONNECT_SIGNAL_SALT || process.env.CONNECT_WEBHOOK_SECRET || 'vmotiv-connect-signal-salt-v1').trim();
}

function getAccessSigningSecret(): string {
  return (process.env.CONNECT_RECORDING_SIGNING_SECRET || process.env.CONNECT_REALTIME_SECRET || process.env.CONNECT_WEBHOOK_SECRET || 'vmotiv-connect-recording-sign-v1').trim();
}

/** Cryptographically random opaque token returned once to client; DB stores sha256Hex(token). */
export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input || '').digest('hex');
}

/**
 * Computes a salted HMAC digest for network/device telemetry so signals can be
 * correlated within retention bounds without storing raw IP addresses or device IDs.
 */
export function hmacSignal(rawValue: string | undefined | null): string | null {
  const cleaned = typeof rawValue === 'string' ? rawValue.trim() : '';
  if (!cleaned) return null;
  return crypto.createHmac('sha256', getSignalSalt()).update(cleaned).digest('hex').slice(0, 24);
}

/** AES-256-GCM authenticated encryption at rest for Connect message content and recording references. */
export function encryptAtRest(plaintext: string, keySecret?: string): string {
  const key = deriveAesKey(keySecret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptAtRest(ciphertext: string, keySecret?: string): string {
  if (!ciphertext) return '';
  if (!ciphertext.startsWith('v1:')) return ciphertext;
  const parts = ciphertext.split(':');
  if (parts.length !== 4) throw new Error('MALFORMED_ENCRYPTED_PAYLOAD');
  const [, ivB64, tagB64, dataB64] = parts;
  const key = deriveAesKey(keySecret);
  const iv = Buffer.from(ivB64!, 'base64url');
  const tag = Buffer.from(tagB64!, 'base64url');
  const data = Buffer.from(dataB64!, 'base64url');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

/** Masks personal phone numbers, Aadhaar, PAN, UPI IDs, and URLs for safe metadata previews. */
export function redactPiiPreview(text: string, maxLength = 160): string {
  if (!text) return '';
  const scrubbed = text
    .replace(/(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/g, '[PHONE_REDACTED]')
    .replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, '[ID_REDACTED]')
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/gi, '[PAN_REDACTED]')
    .replace(/[a-zA-Z0-9._-]+@(?:ok[a-z]+|ybl|paytm|ibl|axl|sbi|upi|icici|hdfcbank)/gi, '[UPI_REDACTED]')
    .replace(/https?:\/\/\S+/gi, '[URL_REDACTED]');
  return scrubbed.trim().slice(0, maxLength);
}

export interface SignedRecordingAccessClaims {
  recordingId: string;
  employeeId: string;
  exp: number;
}

/** Short-lived HMAC-signed access token for authorized recording inspection. */
export function issueRecordingAccessToken(recordingId: string, employeeId: string, ttlSeconds = 120): string {
  const claims: SignedRecordingAccessClaims = {
    recordingId,
    employeeId,
    exp: Date.now() + Math.max(15, ttlSeconds) * 1000,
  };
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const sig = crypto.createHmac('sha256', getAccessSigningSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyRecordingAccessToken(token: string): SignedRecordingAccessClaims | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', getAccessSigningSecret()).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SignedRecordingAccessClaims;
    if (!parsed.recordingId || !parsed.employeeId || typeof parsed.exp !== 'number') return null;
    if (parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function buildAuditIntegrityHash(fields: {
  actorReference: string;
  action: string;
  resourceType: string;
  resourceId: string;
  reason: string;
  timestampIso: string;
}): string {
  return sha256Hex(
    `${fields.actorReference}|${fields.action}|${fields.resourceType}|${fields.resourceId}|${fields.reason}|${fields.timestampIso}`,
  );
}
