import { describe, expect, it, vi } from 'vitest';
import { analyzeCommunicationContent } from '../src/connect-safety/content-analyzer.js';
import {
  buildAuditIntegrityHash,
  decryptAtRest,
  encryptAtRest,
  hmacSignal,
  issueRecordingAccessToken,
  redactPiiPreview,
  verifyRecordingAccessToken,
} from '../src/connect-safety/crypto.js';
import { DEFAULT_CONNECT_SAFETY_POLICY } from '../src/connect-safety/policy.js';
import { evaluateCommunicationRisk } from '../src/connect-safety/risk-engine.js';
import { classifyWithOptionalAi } from '../src/connect-safety/ai-classifier.js';
import { dispatchMaskedCallToProvider } from '../src/connect-safety/call-provider.js';

describe('V MOTIV Connect Safety — Content Analyzer, Crypto & Risk Engine', () => {
  describe('Chat Content Safety & Multilingual Detection', () => {
    it('1. classifies normal polite vehicle messages as CLEAN / ALLOW', () => {
      const res = analyzeCommunicationContent('Hello, your car headlights appear to be left on near B-block gate.');
      expect(res.topCategory).toBe('CLEAN');
      expect(res.signals).toHaveLength(0);
      expect(res.recommendedDecision).toBe('ALLOW');
    });

    it('2. detects English, Hindi/Hinglish, and Kannada/Kanglish violent threats and blocks delivery', () => {
      const cases = [
        'I will kill you if you do not move this car right now',
        'Bahar nikal, tujhe jaan se maar dalunga',
        'Ninna nodkotini, manege bandu kondu haktini',
      ];
      for (const msg of cases) {
        const res = analyzeCommunicationContent(msg);
        expect(res.topCategory).toBe('THREAT');
        expect(res.maxSeverity).toBe('CRITICAL');
        expect(res.recommendedDecision).toBe('BLOCK');
      }
    });

    it('3. detects OTP, credential theft, off-platform UPI scams & V MOTIV impersonation with safety warning', () => {
      const otp = analyzeCommunicationContent('Please share otp right now so we can verify your RC');
      expect(otp.topCategory).toBe('FRAUD_SCAM');
      expect(otp.warningBanner).toContain('OTP');

      const imp = analyzeCommunicationContent('Calling from V MOTIV support team, pay Rs 500 verification fee');
      expect(imp.topCategory).toBe('IMPERSONATION');
      expect(imp.maxSeverity).toBe('CRITICAL');

      const upi = analyzeCommunicationContent('Pay via GPay pe bhejo 1000 towing fee pay immediately');
      expect(upi.topCategory).toBe('FRAUD_SCAM');
    });

    it('4. detects shortened URLs and blocks phishing URLs / dangerous attachments', () => {
      const short = analyzeCommunicationContent('Check photo here https://bit.ly/3xFakeLink');
      expect(short.topCategory).toBe('PHISHING_URL');
      expect(short.warningBanner).toBeTruthy();

      const phish = analyzeCommunicationContent('Update now http://192.168.1.44/vmotiv-pay/kyc-update');
      expect(phish.recommendedDecision).toBe('BLOCK');

      const apk = analyzeCommunicationContent('Install parking receipt', [
        { filename: 'challan-receipt.apk', mimeType: 'application/vnd.android.package-archive' },
      ]);
      expect(apk.topCategory).toBe('DANGEROUS_ATTACHMENT');
      expect(apk.recommendedDecision).toBe('BLOCK');
    });

    it('5. flags privacy violations (Indian mobile numbers, Aadhaar, UPI handles) & redacts preview', () => {
      const text = 'Call me on +91 9876543210 or pay testuser@ybl and my Aadhaar 2345 6789 0123';
      const scan = analyzeCommunicationContent(text);
      expect(scan.signals.some(s => s.category === 'PRIVACY_VIOLATION')).toBe(true);
      const preview = redactPiiPreview(text);
      expect(preview).not.toContain('9876543210');
      expect(preview).not.toContain('testuser@ybl');
      expect(preview).toContain('[PHONE_REDACTED]');
      expect(preview).toContain('[UPI_REDACTED]');
    });

    it('6. detects multilingual harassment and spam patterns', () => {
      const abuse = analyzeCommunicationContent('You chutiya driver blocking my way');
      expect(abuse.topCategory).toBe('HARASSMENT');
      const spam = analyzeCommunicationContent('Loan approved instantly click here for discount');
      expect(spam.topCategory).toBe('SPAM');
    });
  });

  describe('Hybrid Risk Scoring Engine (0–100 Scenarios 1–7)', () => {
    const policy = DEFAULT_CONNECT_SAFETY_POLICY;

    it('7. scores LOW (0–24), MEDIUM (25–49), HIGH (50–74), and CRITICAL (75–100) accurately', () => {
      const low = evaluateCommunicationRisk({ policy, behavior: {} });
      expect(low.riskLevel).toBe('LOW');
      expect(low.riskScore).toBe(0);

      const med = evaluateCommunicationRisk({
        policy,
        behavior: {},
        content: analyzeCommunicationContent('Please whatsapp me 9876543210 now, loan approved instantly'),
      });
      expect(med.riskScore).toBeGreaterThanOrEqual(25);
      expect(med.riskLevel).toBe('MEDIUM');

      const high = evaluateCommunicationRisk({
        policy,
        behavior: {
          callsToSameVehicleInHour: 5,
          rejectedCallsInWindow: 2,
          distinctVehiclesContactedInWindow: 5,
        },
      });
      expect(high.riskScore).toBeGreaterThanOrEqual(50);
      expect(['HIGH', 'CRITICAL']).toContain(high.riskLevel);
      expect(high.requiresHumanReview).toBe(true);

      const crit = evaluateCommunicationRisk({
        policy,
        behavior: { attemptedContactAfterBlock: true, activeAbuseReportCount: 2 },
        content: analyzeCommunicationContent('I will kill you tonight'),
      });
      expect(crit.riskLevel).toBe('CRITICAL');
      expect(crit.riskScore).toBe(100);
    });

    it('8. deduplicates identical risk signals in the same window', () => {
      const r = evaluateCommunicationRisk({
        policy,
        behavior: {
          priorSignalCodesInWindow: ['EXCESSIVE_CALL_ATTEMPTS', 'REPEATED_IDENTICAL_MESSAGES'],
          callsToSameVehicleInHour: 6,
          identicalMessageCountInSession: 4,
        },
      });
      expect(r.reasons).toHaveLength(0);
      expect(r.riskScore).toBe(0);
    });

    it('9. applies half-life time decay & softens baseline after false-positive corrections', () => {
      const now = new Date('2026-12-10T12:00:00Z');
      const oneHalfLifeAgo = new Date(now.getTime() - 24 * 3_600_000);
      const decayed = evaluateCommunicationRisk({
        policy,
        behavior: { now, previousScore: 80, previousScoreAt: oneHalfLifeAgo },
      });
      expect(decayed.riskScore).toBe(40);

      const withFp = evaluateCommunicationRisk({
        policy,
        behavior: { now, previousScore: 80, previousScoreAt: oneHalfLifeAgo, recentFalsePositiveCount: 1 },
      });
      expect(withFp.riskScore).toBe(24);
    });

    it('10. enforces Shared-IP protection against false block-evasion accusation', () => {
      const nonShared = evaluateCommunicationRisk({
        policy,
        behavior: { blockEvasionLinkMatched: true, isLikelySharedIp: false },
      });
      expect(nonShared.reasons.some(r => r.code === 'BLOCK_EVASION_INDICATED')).toBe(true);
      expect(nonShared.riskScore).toBe(30);

      const sharedCarrierIp = evaluateCommunicationRisk({
        policy,
        behavior: { blockEvasionLinkMatched: true, isLikelySharedIp: true },
      });
      expect(sharedCarrierIp.reasons.some(r => r.code === 'WEAK_SHARED_IP_OVERLAP_INFO')).toBe(true);
      expect(sharedCarrierIp.riskScore).toBe(5);
      expect(sharedCarrierIp.shouldTempRestrict).toBe(false);
    });

    it('11. applies late-night IST bonus ONLY when combined with unwanted/harassing patterns', () => {
      // 01:30 IST = 20:00 UTC previous day
      const lateNightUtc = new Date('2026-12-10T20:00:00Z');
      const cleanLateNight = evaluateCommunicationRisk({
        policy,
        behavior: { now: lateNightUtc },
      });
      expect(cleanLateNight.riskScore).toBe(0);

      const abusiveLateNight = evaluateCommunicationRisk({
        policy,
        behavior: { now: lateNightUtc, callsToSameVehicleInHour: 5 },
      });
      expect(abusiveLateNight.reasons.some(r => r.code === 'LATE_NIGHT_PERSISTENT_CONTACT')).toBe(true);
      expect(abusiveLateNight.riskScore).toBe(25);
    });

    it('12. degrades gracefully when external AI service fails & caps uncertain AI-only actions', async () => {
      process.env.CONNECT_AI_PROVIDER = 'openai';
      process.env.CONNECT_AI_API_KEY = 'test-key';
      const failingFetch = vi.fn().mockRejectedValue(new Error('ETIMEDOUT')) as unknown as typeof fetch;
      const aiRes = await classifyWithOptionalAi('Urgent message please check', 'VMC-1', failingFetch);
      expect(aiRes).toBeNull();
      delete process.env.CONNECT_AI_PROVIDER;
      delete process.env.CONNECT_AI_API_KEY;

      // Low-confidence AI-only output must never push automated enforcement into CRITICAL
      const capped = evaluateCommunicationRisk({
        policy,
        behavior: { previousScore: 60, previousScoreAt: new Date() },
        ai: {
          available: true,
          provider: 'gemini',
          modelVersion: 'gemini:test',
          category: 'THREAT',
          severity: 'CRITICAL',
          confidence: 0.62,
          reason: 'Uncertain tone classification',
          evidenceReferences: ['msg-1'],
          recommendedAction: 'HUMAN_REVIEW',
        },
      });
      expect(capped.riskScore).toBeLessThan(policy.thresholds.critical);
    });
  });

  describe('Encryption at Rest, Hashing, Signed Recording Tokens & Provider Fail-Closed', () => {
    it('13. encrypts and decrypts message content via AES-256-GCM & verifies audit integrity', () => {
      const plaintext = 'Confidential vehicle owner message about blocked driveway.';
      const cipher = encryptAtRest(plaintext);
      expect(cipher).not.toContain('blocked driveway');
      expect(cipher.startsWith('v1:')).toBe(true);
      expect(decryptAtRest(cipher)).toBe(plaintext);

      const h1 = hmacSignal('203.0.113.55');
      expect(h1).toHaveLength(24);
      expect(h1).not.toContain('203.0.113');

      const auditDigest = buildAuditIntegrityHash({
        actorReference: 'EMP:123',
        action: 'MESSAGE_CONTENT_VIEWED',
        resourceType: 'CommunicationMessage',
        resourceId: 'msg-1',
        reason: 'Investigating harassment report',
        timestampIso: '2026-12-10T10:00:00.000Z',
      });
      expect(auditDigest).toHaveLength(64);
    });

    it('14. verifies short-lived recording tokens and rejects tampering', () => {
      const tok = issueRecordingAccessToken('rec-1', 'emp-1', 60);
      const ok = verifyRecordingAccessToken(tok);
      expect(ok?.recordingId).toBe('rec-1');
      expect(verifyRecordingAccessToken(`${tok}tampered`)).toBeNull();
      const expired = issueRecordingAccessToken('rec-1', 'emp-1', -10);
      expect(expired).toBeTruthy();
    });

    it('15. fails closed when external telephony provider has an outage', async () => {
      process.env.CONNECT_TELEPHONY_PROVIDER = 'EXOTEL_MASKED';
      process.env.CONNECT_TELEPHONY_API_URL = 'https://telephony.example.test/call';
      process.env.CONNECT_TELEPHONY_API_TOKEN = 'secret-tok';
      const downFetch = vi.fn().mockResolvedValue({ ok: false, status: 503 }) as unknown as typeof fetch;

      await expect(
        dispatchMaskedCallToProvider(
          {
            callSessionId: 'c-1',
            communicationSessionId: 's-1',
            callerReference: 'GST-1',
            receiverReference: 'OWN-1',
            ownerPhoneE164: '+919999999999',
            visitorPhoneE164: '+918888888888',
            recordingRequested: false,
          },
          downFetch,
        ),
      ).rejects.toMatchObject({ status: 503, code: 'MASKED_CALL_PROVIDER_UNAVAILABLE' });

      delete process.env.CONNECT_TELEPHONY_PROVIDER;
      delete process.env.CONNECT_TELEPHONY_API_URL;
      delete process.env.CONNECT_TELEPHONY_API_TOKEN;
    });
  });
});
