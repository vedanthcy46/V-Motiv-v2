import { redactPiiPreview } from './crypto.js';

export interface AiSafetyClassification {
  available: boolean;
  provider: string;
  modelVersion: string;
  category: 'CLEAN' | 'THREAT' | 'HARASSMENT' | 'FRAUD_SCAM' | 'IMPERSONATION' | 'PHISHING_URL' | 'PRIVACY_VIOLATION' | 'SPAM';
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  confidence: number;
  reason: string;
  evidenceReferences: string[];
  recommendedAction: 'NONE' | 'WARN' | 'HUMAN_REVIEW' | 'RESTRICT_SESSION';
}

const VALID_CATEGORIES = new Set([
  'CLEAN', 'THREAT', 'HARASSMENT', 'FRAUD_SCAM', 'IMPERSONATION', 'PHISHING_URL', 'PRIVACY_VIOLATION', 'SPAM',
]);

/**
 * Optional AI-assisted content classification.
 * Safeguards:
 * 1. Sends only PII-redacted text (no phone numbers, emails, Aadhaar, PAN, or UPI handles).
 * 2. Fails safely in <= timeoutMs when disabled or provider-unavailable; core safety never depends on it.
 * 3. Returns advisory output only — never proves guilt or auto-bans without corroboration / human review.
 */
export async function classifyWithOptionalAi(
  rawText: string,
  evidenceRef: string,
  fetchImpl: typeof fetch = fetch,
): Promise<AiSafetyClassification | null> {
  const provider = (process.env.CONNECT_AI_PROVIDER || 'none').trim().toLowerCase();
  const apiKey = (process.env.CONNECT_AI_API_KEY || '').trim();
  if (provider === 'none' || !apiKey || !rawText.trim()) {
    return null;
  }

  const sanitizedText = redactPiiPreview(rawText, 500);
  const timeoutMs = Math.min(8000, Math.max(800, Number(process.env.CONNECT_AI_TIMEOUT_MS) || 2500));
  const model = (process.env.CONNECT_AI_MODEL || (provider === 'gemini' ? 'gemini-2.5-flash' : 'gpt-4o-mini')).trim();

  const systemInstruction =
    'You are V MOTIV Trust & Safety classifier for Indian vehicle-contact messages (English, Hindi, Hinglish, Kannada). ' +
    'Return ONLY valid JSON: {category, severity, confidence, reason, recommendedAction}. ' +
    'Categories: CLEAN, THREAT, HARASSMENT, FRAUD_SCAM, IMPERSONATION, PHISHING_URL, PRIVACY_VIOLATION, SPAM. ' +
    'Severities: LOW, MEDIUM, HIGH, CRITICAL. Actions: NONE, WARN, HUMAN_REVIEW, RESTRICT_SESSION. Never invent facts.';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let rawJsonText = '';
    if (provider === 'gemini') {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      const resp = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: `${systemInstruction}\n\nMessage: ${sanitizedText}` }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
        }),
      });
      if (!resp.ok) throw new Error(`GEMINI_HTTP_${resp.status}`);
      const json = (await resp.json()) as any;
      rawJsonText = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    } else if (provider === 'openai') {
      const base = (process.env.CONNECT_AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
      const resp = await fetchImpl(`${base}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          temperature: 0.1,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: sanitizedText },
          ],
        }),
      });
      if (!resp.ok) throw new Error(`OPENAI_HTTP_${resp.status}`);
      const json = (await resp.json()) as any;
      rawJsonText = json?.choices?.[0]?.message?.content || '';
    } else {
      return null;
    }

    const parsed = JSON.parse(rawJsonText) as Record<string, unknown>;
    const cat = String(parsed.category || 'CLEAN').toUpperCase();
    const sev = String(parsed.severity || 'LOW').toUpperCase();
    const act = String(parsed.recommendedAction || 'NONE').toUpperCase();
    return {
      available: true,
      provider,
      modelVersion: `${provider}:${model}`,
      category: (VALID_CATEGORIES.has(cat) ? cat : 'CLEAN') as AiSafetyClassification['category'],
      severity: (['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(sev) ? sev : 'LOW') as AiSafetyClassification['severity'],
      confidence: Math.min(1, Math.max(0, Number(parsed.confidence) || 0.5)),
      reason: String(parsed.reason || 'Automated safety classification').slice(0, 240),
      evidenceReferences: [evidenceRef],
      recommendedAction: (['NONE', 'WARN', 'HUMAN_REVIEW', 'RESTRICT_SESSION'].includes(act)
        ? act
        : 'HUMAN_REVIEW') as AiSafetyClassification['recommendedAction'],
    };
  } catch (err: any) {
    console.warn('[CONNECT_AI_CLASSIFIER_UNAVAILABLE]', err?.message || err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Deterministic investigation summary builder (works even without external AI). */
export function buildInvestigationSummary(input: {
  caseNumber: string;
  riskScore: number;
  riskLevel: string;
  riskCategory: string;
  reasons: Array<{ code?: string; label?: string; reason?: string; points?: number }>;
  reportsCount: number;
  messagesCount: number;
  callsCount: number;
}): string {
  const topReasons = input.reasons
    .slice(0, 4)
    .map(r => r.label || r.reason || r.code)
    .filter(Boolean)
    .join('; ');
  return [
    `Case ${input.caseNumber} (${input.riskLevel} · Score ${input.riskScore}/100 · Category: ${input.riskCategory}).`,
    `Signals observed: ${topReasons || 'Manual abuse report or threshold review'}.`,
    `Session activity count: ${input.messagesCount} message(s), ${input.callsCount} call event(s), ${input.reportsCount} user report(s).`,
    'Human moderator verification is required before imposing permanent restrictions.',
  ].join(' ');
}
