import type { ConnectSafetyPolicyConfig } from './policy.js';
import type { ContentAnalysisResult } from './content-analyzer.js';
import type { AiSafetyClassification } from './ai-classifier.js';

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface RiskReason {
  code: string;
  category: string;
  label: string;
  rawPoints: number;
  decayedPoints: number;
  confidence: number;
  evidenceRef?: string;
  occurredAtIso: string;
}

export interface BehavioralContext {
  now?: Date;
  previousScore?: number;
  previousScoreAt?: Date | null;
  priorSignalCodesInWindow?: string[];
  recentFalsePositiveCount?: number;
  // Message frequency / anomalies
  messagesSentInLastMinute?: number;
  identicalMessageCountInSession?: number;
  unansweredConsecutiveMessages?: number;
  // Call frequency / anomalies
  callsToSameVehicleInHour?: number;
  missedCallsInWindow?: number;
  rejectedCallsInWindow?: number;
  shortCallsInWindow?: number;
  // Cross-vehicle / block evasion / late-night
  distinctVehiclesContactedInWindow?: number;
  attemptedContactAfterBlock?: boolean;
  blockEvasionLinkMatched?: boolean;
  /** True when the same IP signal hash maps to >5 distinct users/sessions without cross-abuse (e.g. mobile CGNAT / campus WiFi). */
  isLikelySharedIp?: boolean;
  // External user reports
  activeAbuseReportCount?: number;
}

export interface RiskEvaluationResult {
  riskScore: number;
  riskLevel: RiskLevel;
  riskCategory: string;
  detectionMethod: 'RULE_BASED' | 'STATISTICAL_ANOMALY' | 'CONTENT_SAFETY' | 'HYBRID_AI';
  modelOrRuleVersion: string;
  confidence: number;
  reasons: RiskReason[];
  recommendedAction:
    | 'NORMAL_MONITORING'
    | 'INCREASED_MONITORING'
    | 'FLAG_FOR_MODERATOR_REVIEW'
    | 'REQUIRE_VERIFICATION'
    | 'TEMP_RESTRICT_AND_ESCALATE'
    | 'BLOCK_DELIVERY_AND_ESCALATE';
  requiresHumanReview: boolean;
  shouldCreateAlert: boolean;
  shouldRequireVerification: boolean;
  shouldTempRestrict: boolean;
  aiUsed: boolean;
}

export const RISK_ENGINE_VERSION = 'vmc-risk-engine-v1.0.0';

/** Exponential time-decay multiplier (half-life in hours). */
export function computeDecayFactor(elapsedMs: number, halfLifeHours: number): number {
  if (elapsedMs <= 0 || halfLifeHours <= 0) return 1;
  const elapsedHours = elapsedMs / 3_600_000;
  return Math.pow(0.5, elapsedHours / halfLifeHours);
}

/** IST hour (0-23) derived from UTC+5:30 without mutating runtime locale. */
export function getIstHour(date: Date): number {
  const istMs = date.getTime() + 330 * 60_000;
  return new Date(istMs).getUTCHours();
}

export function isLateNightIst(date: Date, startHour: number, endHour: number): boolean {
  const h = getIstHour(date);
  if (startHour > endHour) {
    return h >= startHour || h < endHour;
  }
  return h >= startHour && h < endHour;
}

export function scoreToRiskLevel(score: number, policy: ConnectSafetyPolicyConfig): RiskLevel {
  if (score >= policy.thresholds.critical) return 'CRITICAL';
  if (score >= policy.thresholds.high) return 'HIGH';
  if (score >= policy.thresholds.medium) return 'MEDIUM';
  return 'LOW';
}

/**
 * Explainable Hybrid Risk Engine.
 * - Never double-counts duplicate signal codes in the same dedup window.
 * - Applies time-decay to prior session score.
 * - Combines late-night policy ONLY with corroborated unwanted/excessive behaviour.
 * - Guards against shared carrier IP false positives.
 * - Never classifies a user permanently solely on an uncertain AI score.
 */
export function evaluateCommunicationRisk(params: {
  policy: ConnectSafetyPolicyConfig;
  behavior: BehavioralContext;
  content?: ContentAnalysisResult | null;
  ai?: AiSafetyClassification | null;
  evidenceRef?: string;
}): RiskEvaluationResult {
  const { policy, behavior, content, ai, evidenceRef } = params;
  const now = behavior.now ?? new Date();
  const nowIso = now.toISOString();
  const priorSet = new Set(behavior.priorSignalCodesInWindow ?? []);
  const reasons: RiskReason[] = [];

  const addSignal = (
    code: string,
    category: string,
    label: string,
    rawPoints: number,
    confidence: number,
    allowRepeat = false,
  ) => {
    if (!allowRepeat && priorSet.has(code)) return;
    if (reasons.some(r => r.code === code)) return;
    priorSet.add(code);
    reasons.push({
      code,
      category,
      label,
      rawPoints,
      decayedPoints: rawPoints,
      confidence,
      evidenceRef,
      occurredAtIso: nowIso,
    });
  };

  // 1. Time-decayed prior baseline
  let decayedBaseline = 0;
  if (behavior.previousScore && behavior.previousScore > 0 && behavior.previousScoreAt) {
    const elapsedMs = Math.max(0, now.getTime() - behavior.previousScoreAt.getTime());
    const factor = computeDecayFactor(elapsedMs, policy.decay.halfLifeHours);
    decayedBaseline = Math.round(behavior.previousScore * factor);
    if (behavior.recentFalsePositiveCount && behavior.recentFalsePositiveCount > 0) {
      // Soften baseline when prior reviewer marked alerts false-positive.
      decayedBaseline = Math.max(0, Math.round(decayedBaseline * 0.6));
    }
  }

  // 2. Content safety signals
  let hasContentRuleSignal = false;
  if (content && content.signals.length > 0) {
    hasContentRuleSignal = true;
    for (const sig of content.signals) {
      addSignal(sig.code, sig.category, sig.reason, sig.points, sig.confidence, true);
    }
  }

  // 3. Chat anomaly signals (Scenario 2)
  if ((behavior.identicalMessageCountInSession ?? 0) >= policy.limits.duplicateMessageThreshold) {
    addSignal('REPEATED_IDENTICAL_MESSAGES', 'SPAM', 'Repeated identical messages sent in short succession', 10, 0.9);
  }
  if ((behavior.messagesSentInLastMinute ?? 0) > policy.limits.messagesPerMinute) {
    addSignal('MESSAGE_BURST_RATE', 'SPAM', 'High message velocity exceeding per-minute safety threshold', 15, 0.88);
  }
  if ((behavior.unansweredConsecutiveMessages ?? 0) >= policy.limits.unansweredMessageThreshold) {
    addSignal('UNANSWERED_MESSAGE_FLOOD', 'HARASSMENT', 'Multiple consecutive messages sent without recipient response', 20, 0.86);
  }

  // 4. Call anomaly signals (Scenario 1)
  if ((behavior.callsToSameVehicleInHour ?? 0) > policy.limits.guestCallsPerHour) {
    addSignal('EXCESSIVE_CALL_ATTEMPTS', 'UNWANTED_CALLS', 'Repeated call attempts to same vehicle within policy window', 15, 0.92);
  }
  if ((behavior.missedCallsInWindow ?? 0) >= 3) {
    addSignal('REPEATED_MISSED_CALLS', 'UNWANTED_CALLS', 'Repeated missed-call pattern detected', 15, 0.85);
  }
  if ((behavior.rejectedCallsInWindow ?? 0) >= 2) {
    addSignal('REPEATED_REJECTED_CALLS', 'HARASSMENT', 'Caller continued calling after recipient explicitly declined', 20, 0.94);
  }
  if ((behavior.shortCallsInWindow ?? 0) >= 3) {
    addSignal('REPEATED_SHORT_CALLS', 'SPAM', 'Repeated brief call drops / hang-ups in window', 10, 0.8);
  }

  // 5. Cross-vehicle QR scan burst (Scenario 5)
  if ((behavior.distinctVehiclesContactedInWindow ?? 0) >= policy.limits.multiVehicleScanThreshold) {
    addSignal(
      'MULTI_VEHICLE_QR_BURST',
      'SPAM',
      `Contacted ${behavior.distinctVehiclesContactedInWindow} unrelated vehicles within ${policy.limits.multiVehicleWindowMinutes}m`,
      20,
      0.9,
    );
  }

  // 6. Block & Evasion detection (Scenario 6)
  if (behavior.attemptedContactAfterBlock) {
    addSignal('CONTACT_AFTER_BLOCK', 'HARASSMENT', 'Attempted to contact participant after block was applied', 30, 0.98, true);
  } else if (behavior.blockEvasionLinkMatched) {
    // Crucial privacy & accuracy check: never assign heavy score on shared carrier IP alone.
    if (behavior.isLikelySharedIp) {
      addSignal('WEAK_SHARED_IP_OVERLAP_INFO', 'OTHER', 'Shared network signal observed (carrier/NAT IP; not treated as evasion alone)', 5, 0.4);
    } else {
      addSignal('BLOCK_EVASION_INDICATED', 'HARASSMENT', 'Session matches blocked participant relationship attempting new session', 30, 0.87);
    }
  }

  // 7. Abuse reports
  if ((behavior.activeAbuseReportCount ?? 0) >= 2) {
    addSignal('MULTIPLE_ABUSE_REPORTS', 'HARASSMENT', 'Multiple abuse reports linked to participant/session', 25, 0.95);
  } else if ((behavior.activeAbuseReportCount ?? 0) === 1) {
    addSignal('USER_ABUSE_REPORT', 'HARASSMENT', 'Participant reported communication for safety review', 20, 0.9);
  }

  // 8. Late-night compound rule (Scenario 7) — NEVER triggers alone!
  const hasCorroboratedUnwantedActivity =
    reasons.length > 0 &&
    reasons.some(r =>
      ['EXCESSIVE_CALL_ATTEMPTS', 'REPEATED_REJECTED_CALLS', 'REPEATED_MISSED_CALLS', 'UNANSWERED_MESSAGE_FLOOD', 'MESSAGE_BURST_RATE', 'THREAT_VIOLENCE_EN', 'THREAT_VIOLENCE_HI', 'THREAT_VIOLENCE_KN', 'HARASSMENT_ABUSE_MULTILINGUAL', 'CONTACT_AFTER_BLOCK', 'BLOCK_EVASION_INDICATED'].includes(
        r.code,
      ),
    );

  if (
    hasCorroboratedUnwantedActivity &&
    isLateNightIst(now, policy.timePolicy.lateNightStartHourIst, policy.timePolicy.lateNightEndHourIst)
  ) {
    addSignal(
      'LATE_NIGHT_PERSISTENT_CONTACT',
      'UNWANTED_CALLS',
      'Persistent unwanted contact attempts during late-night hours (IST)',
      policy.timePolicy.lateNightBonusPoints,
      0.8,
    );
  }

  // 9. Optional AI classification integration
  let aiUsed = false;
  let aiOnlyUncertain = false;
  if (ai && ai.available && ai.category !== 'CLEAN') {
    aiUsed = true;
    const aiPoints = ai.severity === 'CRITICAL' ? 30 : ai.severity === 'HIGH' ? 22 : ai.severity === 'MEDIUM' ? 12 : 5;
    addSignal(`AI_${ai.category}`, ai.category, `AI Safety Advisory: ${ai.reason}`, aiPoints, ai.confidence);
    if (!hasContentRuleSignal && ai.confidence < 0.85 && reasons.length === 1) {
      aiOnlyUncertain = true;
    }
  }

  const incrementalScore = reasons.reduce((sum, r) => sum + r.decayedPoints, 0);
  let totalScore = Math.min(100, decayedBaseline + incrementalScore);

  // Safeguard: uncertain AI classification alone must not push into automated critical enforcement.
  if (aiOnlyUncertain && totalScore >= policy.thresholds.critical) {
    totalScore = policy.thresholds.critical - 1;
  }

  const riskLevel = scoreToRiskLevel(totalScore, policy);
  const topReason = [...reasons].sort((a, b) => b.decayedPoints - a.decayedPoints)[0];
  const riskCategory = topReason?.category ?? (decayedBaseline > 0 ? 'PRIOR_ACTIVITY' : 'CLEAN');

  let detectionMethod: RiskEvaluationResult['detectionMethod'] = 'RULE_BASED';
  if (aiUsed && (hasContentRuleSignal || reasons.length > 1)) detectionMethod = 'HYBRID_AI';
  else if (hasContentRuleSignal) detectionMethod = 'CONTENT_SAFETY';
  else if (reasons.some(r => ['MULTI_VEHICLE_QR_BURST', 'MESSAGE_BURST_RATE', 'EXCESSIVE_CALL_ATTEMPTS'].includes(r.code))) {
    detectionMethod = 'STATISTICAL_ANOMALY';
  }

  const avgConfidence = reasons.length
    ? Number((reasons.reduce((acc, r) => acc + r.confidence, 0) / reasons.length).toFixed(2))
    : 1.0;

  const contentBlocked = Boolean(content?.recommendedDecision === 'BLOCK');
  const shouldRequireVerification = totalScore >= policy.enforcement.autoRequireVerificationAtScore && !aiOnlyUncertain;
  const shouldTempRestrict =
    totalScore >= policy.enforcement.autoTempRestrictAtScore && !aiOnlyUncertain && !behavior.isLikelySharedIp;

  let recommendedAction: RiskEvaluationResult['recommendedAction'] = 'NORMAL_MONITORING';
  if (contentBlocked) recommendedAction = 'BLOCK_DELIVERY_AND_ESCALATE';
  else if (shouldTempRestrict) recommendedAction = 'TEMP_RESTRICT_AND_ESCALATE';
  else if (shouldRequireVerification) recommendedAction = 'REQUIRE_VERIFICATION';
  else if (riskLevel === 'HIGH' || riskLevel === 'CRITICAL') recommendedAction = 'FLAG_FOR_MODERATOR_REVIEW';
  else if (riskLevel === 'MEDIUM') recommendedAction = 'INCREASED_MONITORING';

  return {
    riskScore: totalScore,
    riskLevel,
    riskCategory,
    detectionMethod,
    modelOrRuleVersion: aiUsed && ai ? `${RISK_ENGINE_VERSION}+${ai.modelVersion}` : RISK_ENGINE_VERSION,
    confidence: avgConfidence,
    reasons,
    recommendedAction,
    requiresHumanReview: riskLevel === 'HIGH' || riskLevel === 'CRITICAL',
    shouldCreateAlert: riskLevel === 'HIGH' || riskLevel === 'CRITICAL',
    shouldRequireVerification,
    shouldTempRestrict,
    aiUsed,
  };
}
