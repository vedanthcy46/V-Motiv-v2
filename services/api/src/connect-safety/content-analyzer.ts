import { redactPiiPreview } from './crypto.js';

export type SafetySignalCategory =
  | 'THREAT'
  | 'HARASSMENT'
  | 'FRAUD_SCAM'
  | 'IMPERSONATION'
  | 'PHISHING_URL'
  | 'DANGEROUS_ATTACHMENT'
  | 'PRIVACY_VIOLATION'
  | 'SPAM'
  | 'CLEAN';

export interface ContentDetectionSignal {
  code: string;
  category: Exclude<SafetySignalCategory, 'CLEAN'>;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  points: number;
  confidence: number;
  reason: string;
  matchedTermRedacted?: string;
  warningBanner?: string;
  shouldBlockDelivery?: boolean;
}

export interface AttachmentInput {
  filename?: string;
  mimeType?: string;
  url?: string;
  sizeBytes?: number;
}

export interface ContentAnalysisResult {
  ruleVersion: string;
  topCategory: SafetySignalCategory;
  signals: ContentDetectionSignal[];
  maxSeverity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  recommendedDecision: 'ALLOW' | 'ALLOW_WITH_WARNING' | 'FLAG_FOR_REVIEW' | 'BLOCK';
  warningBanner: string | null;
  redactedPreview: string;
  containsExternalLinks: boolean;
  languagesDetected: string[];
}

export const CONTENT_RULE_VERSION = 'vmc-content-rules-v1.2.0';

interface PatternRule {
  code: string;
  category: Exclude<SafetySignalCategory, 'CLEAN'>;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  points: number;
  confidence: number;
  reason: string;
  pattern: RegExp;
  langHint?: string;
  warningBanner?: string;
  shouldBlockDelivery?: boolean;
}

/**
 * Explainable multilingual rule patterns covering English, Hindi (Devanagari +
 * Hinglish transliteration), and Kannada (Kannada script + Kanglish).
 */
const CONTENT_RULES: PatternRule[] = [
  // A. Credible Threats / Violence / Extortion (Critical)
  {
    code: 'THREAT_VIOLENCE_EN',
    category: 'THREAT',
    severity: 'CRITICAL',
    points: 45,
    confidence: 0.94,
    reason: 'Threatening or violent language indicator detected',
    pattern: /\b(i will kill|going to kill|murder you|burn your car|smash your|beat you up|attack you|acid attack|stab you|shoot you|find where you live|wait till i catch you|regret this badly)\b/i,
    langHint: 'en',
    shouldBlockDelivery: true,
    warningBanner: 'This message triggered a critical threat safety control and was blocked.',
  },
  {
    code: 'THREAT_VIOLENCE_HI',
    category: 'THREAT',
    severity: 'CRITICAL',
    points: 45,
    confidence: 0.93,
    reason: 'Hindi/Hinglish threat or physical intimidation phrase detected',
    pattern: /(jaan se maar|mar dalunga|maar dunga|kaat dunga|dekh lunga tujhe|zinda nahi chhod|ghar aa ke marunga|thok dunga|फोड़ दूंगा|जान से मार|देख लूंगा|ठोक दूंगा|घर आकर मारूंगा)/i,
    langHint: 'hi',
    shouldBlockDelivery: true,
    warningBanner: 'This message triggered a critical threat safety control and was blocked.',
  },
  {
    code: 'THREAT_VIOLENCE_KN',
    category: 'THREAT',
    severity: 'CRITICAL',
    points: 45,
    confidence: 0.92,
    reason: 'Kannada/Kanglish threat or intimidation phrase detected',
    pattern: /(kondu haktini|saystini|ninna nodkotini|manege bandu|kaal muritini|ಕೊಂದು ಹಾಕ್ತೀನಿ|ನಿನ್ನ ನೋಡ್ಕೋತೀನಿ|ಸಾಯಿಸ್ತೀನಿ)/i,
    langHint: 'kn',
    shouldBlockDelivery: true,
    warningBanner: 'This message triggered a critical threat safety control and was blocked.',
  },
  {
    code: 'COERCION_EXTORTION',
    category: 'THREAT',
    severity: 'HIGH',
    points: 35,
    confidence: 0.88,
    reason: 'Coercive or extortion threat detected',
    pattern: /(pay me or else|paise de warna|viral kar dunga|police complaint karunga unless|transfer money or i will|video viral|ಫೋಟೋ ವೈರಲ್|ಹಣ ಕೊಡು ಇಲ್ಲದಿದ್ದರೆ)/i,
    shouldBlockDelivery: true,
    warningBanner: 'Coercive message blocked by V MOTIV Safety.',
  },

  // B. Harassment & Abusive Language (EN / HI / KN)
  {
    code: 'HARASSMENT_SEXUAL_STALKING',
    category: 'HARASSMENT',
    severity: 'HIGH',
    points: 35,
    confidence: 0.9,
    reason: 'Sexual harassment or stalking indicator detected',
    pattern: /\b(send nudes|sex chat|looking hot baby|come to my room|i am watching you|follow you home|sexy girl)\b/i,
    shouldBlockDelivery: true,
    warningBanner: 'Harassing message blocked by V MOTIV Safety.',
  },
  {
    code: 'HARASSMENT_ABUSE_MULTILINGUAL',
    category: 'HARASSMENT',
    severity: 'HIGH',
    points: 25,
    confidence: 0.86,
    reason: 'Abusive profanity or targeted verbal harassment detected',
    pattern: /(madarchod|behenchod|bhenchod|chutiya|harami|kamina|kutte|saale|bitch|bastard|fuck you|motherfucker|asshole|slutt|sule|boli maga|bewarsi|loude|गांडू|चूतिया|बहनचोद|मादरचोद|ಸೂಳೆ|ಬೋಳಿ ಮಗ)/i,
    langHint: 'hi/kn/en',
  },

  // C. Fraud, Scam, Payment & OTP Phishing
  {
    code: 'SCAM_OTP_CREDENTIAL_THEFT',
    category: 'FRAUD_SCAM',
    severity: 'CRITICAL',
    points: 40,
    confidence: 0.95,
    reason: 'Request for OTP, PIN, CVV, or authentication code detected',
    pattern: /(share otp|send otp|tell me the otp|otp bata|otp bhej|otp share|verification code bhej|bank pin|cvv number|atm pin|ओटीपी बता|ಒಟಿಪಿ ಹೇಳಿ)/i,
    warningBanner: 'SECURITY WARNING: Never share OTPs, PINs, or verification codes with anyone. V MOTIV staff will NEVER ask for your OTP.',
  },
  {
    code: 'SCAM_IMPERSONATION_VMOTIV',
    category: 'IMPERSONATION',
    severity: 'CRITICAL',
    points: 40,
    confidence: 0.9,
    reason: 'Possible impersonation of V MOTIV staff, police, or support',
    pattern: /(calling from v\s?motiv|v\s?motiv\s+(?:support|official|refund|verification|team)|rto fine officer|traffic police challan pay)/i,
    warningBanner: 'WARNING: Official V MOTIV communication only takes place through verified app flows. Verify support identity inside Account → Support.',
  },
  {
    code: 'SCAM_OFFPLATFORM_PAYMENT',
    category: 'FRAUD_SCAM',
    severity: 'HIGH',
    points: 25,
    confidence: 0.87,
    reason: 'Request for direct advance payment, UPI transfer, or towing fee outside V MOTIV',
    pattern: /(send money to upi|pay via gpay|paytm kar|phonepe pe bhej|advance transfer|booking token bhej|towing fee pay|scan qr to receive|paytm link|gpay number|gpay pe|हल्का एडवांस|ಗೂಗಲ್ ಪೇ ಮಾಡಿ|ಫೋನ್‌ಪೇ)/i,
    warningBanner: 'SAFETY REMINDER: Do not pay advance fees or scan payment QRs sent in private chat.',
  },

  // D. Suspicious / Phishing Links
  {
    code: 'PHISHING_SHORTENED_URL',
    category: 'PHISHING_URL',
    severity: 'HIGH',
    points: 25,
    confidence: 0.88,
    reason: 'Shortened or obfuscated URL detected (common phishing vector)',
    pattern: /https?:\/\/(?:bit\.ly|tinyurl\.com|t\.co|cutt\.ly|rb\.gy|is\.gd|shorturl\.at|tiny\.cc|ow\.ly|goo\.gl)\/\S+/i,
    warningBanner: 'Caution: Avoid clicking shortened links from unverified senders.',
  },
  {
    code: 'PHISHING_SUSPICIOUS_URL',
    category: 'PHISHING_URL',
    severity: 'CRITICAL',
    points: 35,
    confidence: 0.91,
    reason: 'Phishing-keyword or raw-IP external URL detected',
    pattern: /(?:https?:\/\/\d{1,3}(?:\.\d{1,3}){3}|https?:\/\/[^\s]*(?:kyc[-_]?update|verify[-_]?upi|paytm[-_]?kyc|bank[-_]?claim|vmotiv[-_]?pay|prize[-_]?claim|apk[-_]?download)[^\s]*)/i,
    warningBanner: 'DANGER: Suspicious external link flagged for potential phishing.',
    shouldBlockDelivery: true,
  },

  // E. Privacy Violations (Doxxing / PII Harvesting / Phone Leak)
  {
    code: 'PRIVACY_PHONE_SHARE',
    category: 'PRIVACY_VIOLATION',
    severity: 'MEDIUM',
    points: 15,
    confidence: 0.92,
    reason: 'Personal Indian mobile number detected inside anonymous chat',
    pattern: /(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/,
    warningBanner: 'Privacy notice: Avoid sharing personal mobile numbers in public QR sessions.',
  },
  {
    code: 'PRIVACY_GOV_ID_OR_BANK',
    category: 'PRIVACY_VIOLATION',
    severity: 'HIGH',
    points: 25,
    confidence: 0.9,
    reason: 'Sensitive identity document or financial identifier (Aadhaar/PAN/UPI) detected',
    pattern: /(?:\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b|\b[A-Z]{5}\d{4}[A-Z]\b|[a-zA-Z0-9._-]+@(?:ok[a-z]+|ybl|paytm|ibl|axl|sbi|upi))/i,
    warningBanner: 'Privacy warning: Do not share Aadhaar, PAN, or UPI details via QR chat.',
  },
  {
    code: 'PRIVACY_HARVESTING_ADDRESS',
    category: 'PRIVACY_VIOLATION',
    severity: 'MEDIUM',
    points: 20,
    confidence: 0.82,
    reason: 'Attempt to solicit home address or personal documents',
    pattern: /(send your home address|ghar ka address bata|where do you live exact|send aadhar|share rc photo|mane address kodu|ನಿಮ್ಮ ಮನೆ ವಿಳಾಸ)/i,
  },

  // F. Spam / Unsolicited Marketing
  {
    code: 'SPAM_SOLICITATION',
    category: 'SPAM',
    severity: 'LOW',
    points: 10,
    confidence: 0.78,
    reason: 'Promotional or bulk spam pattern detected',
    pattern: /\b(loan approved instantly|earn daily guaranteed|whatsapp me for work|click here for discount|promo offer buy now|crypto investment guaranteed)\b/i,
  },
];

const DANGEROUS_EXTENSIONS = /\.(exe|apk|bat|cmd|scr|msi|vbs|ps1|sh|jar|dll|com|hta|iso|img|html?)$/i;
const DANGEROUS_MIME_TYPES = new Set([
  'application/x-msdownload',
  'application/x-dosexec',
  'application/vnd.android.package-archive',
  'application/x-sh',
  'application/x-bat',
  'text/html',
  'application/javascript',
  'text/javascript',
]);

const ALLOWED_SAFE_ATTACHMENT_MIME_PREFIXES = ['image/jpeg', 'image/png', 'image/webp'];

/** Evaluates text and attachments synchronously in ~1-2ms for pre-delivery safety checks. */
export function analyzeCommunicationContent(
  text: string,
  attachments: AttachmentInput[] = [],
): ContentAnalysisResult {
  const normalized = (text || '').trim();
  const signals: ContentDetectionSignal[] = [];
  const langs = new Set<string>();

  if (/[\u0900-\u097F]/.test(normalized)) langs.add('hi');
  if (/[\u0C80-\u0CFF]/.test(normalized)) langs.add('kn');
  if (/[a-zA-Z]/.test(normalized)) langs.add('en');

  for (const rule of CONTENT_RULES) {
    const match = normalized.match(rule.pattern);
    if (match) {
      if (rule.langHint) langs.add(rule.langHint);
      signals.push({
        code: rule.code,
        category: rule.category,
        severity: rule.severity,
        points: rule.points,
        confidence: rule.confidence,
        reason: rule.reason,
        matchedTermRedacted: redactPiiPreview(match[0], 40),
        warningBanner: rule.warningBanner,
        shouldBlockDelivery: rule.shouldBlockDelivery,
      });
    }
  }

  for (const att of attachments) {
    const fname = (att.filename || att.url || '').trim();
    const mime = (att.mimeType || '').trim().toLowerCase();
    if ((fname && DANGEROUS_EXTENSIONS.test(fname)) || (mime && DANGEROUS_MIME_TYPES.has(mime))) {
      signals.push({
        code: 'DANGEROUS_ATTACHMENT_BLOCKED',
        category: 'DANGEROUS_ATTACHMENT',
        severity: 'CRITICAL',
        points: 35,
        confidence: 0.99,
        reason: `Blocked potentially malicious file attachment (${fname || mime})`,
        shouldBlockDelivery: true,
        warningBanner: 'Attachment blocked: executable or unsafe file types are prohibited.',
      });
    } else if (mime && !ALLOWED_SAFE_ATTACHMENT_MIME_PREFIXES.includes(mime)) {
      signals.push({
        code: 'UNSUPPORTED_ATTACHMENT_TYPE',
        category: 'DANGEROUS_ATTACHMENT',
        severity: 'MEDIUM',
        points: 15,
        confidence: 0.95,
        reason: `Unsupported attachment MIME type: ${mime}`,
        shouldBlockDelivery: true,
        warningBanner: 'Only JPEG, PNG, and WebP images are permitted.',
      });
    }
  }

  const containsExternalLinks = /https?:\/\/\S+/i.test(normalized);
  const rank: Record<'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL', number> = { LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };
  let maxSeverity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' = 'LOW';
  let topCategory: SafetySignalCategory = 'CLEAN';
  let highestSignalPoints = -1;

  for (const s of signals) {
    if (rank[s.severity] > rank[maxSeverity]) maxSeverity = s.severity;
    if (s.points > highestSignalPoints) {
      highestSignalPoints = s.points;
      topCategory = s.category;
    }
  }

  const anyBlock = signals.some(s => s.shouldBlockDelivery);
  const anyWarning = signals.find(s => Boolean(s.warningBanner))?.warningBanner ?? null;

  let recommendedDecision: ContentAnalysisResult['recommendedDecision'] = 'ALLOW';
  if (anyBlock) {
    recommendedDecision = 'BLOCK';
  } else if (anyWarning) {
    recommendedDecision = 'ALLOW_WITH_WARNING';
  } else if (maxSeverity === 'HIGH' || maxSeverity === 'CRITICAL') {
    recommendedDecision = 'FLAG_FOR_REVIEW';
  }

  return {
    ruleVersion: CONTENT_RULE_VERSION,
    topCategory,
    signals,
    maxSeverity,
    recommendedDecision,
    warningBanner: anyWarning,
    redactedPreview: redactPiiPreview(normalized, 160),
    containsExternalLinks,
    languagesDetected: [...langs],
  };
}
