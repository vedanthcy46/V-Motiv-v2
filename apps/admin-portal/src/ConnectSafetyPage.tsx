import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { PageHeader as UiPageHeader, toast } from '@vmotiv/ui';
import { adminApi, ApiError } from './api.js';
import type {
  AdminActor,
  ConnectActiveCallItem,
  ConnectMessageMetadataItem,
  ConnectModerationCaseDetail,
  ConnectModerationCaseItem,
  ConnectSafetyOverview,
} from './types.js';

type SafetyTab = 'overview' | 'calls' | 'messages' | 'flagged' | 'management' | 'audit' | 'policy';

const RISK_COLORS: Record<string, { bg: string; fg: string; border: string }> = {
  CRITICAL: { bg: '#FEF2F2', fg: '#991B1B', border: '#FCA5A5' },
  HIGH: { bg: '#FFF7ED', fg: '#9A3412', border: '#FDBA74' },
  MEDIUM: { bg: '#FFFBEB', fg: '#92400E', border: '#FDE68A' },
  LOW: { bg: '#F0FDF4', fg: '#166534', border: '#86EFAC' },
};

function RiskBadge({ level, score }: { level: string; score?: number }) {
  const palette = RISK_COLORS[level] || RISK_COLORS.LOW;
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.35rem',
        padding: '0.2rem 0.55rem',
        borderRadius: '999px',
        fontSize: '0.75rem',
        fontWeight: 700,
        backgroundColor: palette.bg,
        color: palette.fg,
        border: `1px solid ${palette.border}`,
      }}
    >
      {level}
      {typeof score === 'number' ? ` · ${score}` : ''}
    </span>
  );
}

function CaseInvestigationDialog({
  user,
  actor,
  caseId,
  onClose,
  onMutated,
}: {
  user: User;
  actor: AdminActor;
  caseId: string;
  onClose: () => void;
  onMutated: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [detail, setDetail] = useState<ConnectModerationCaseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [unlockReason, setUnlockReason] = useState('');
  const [actionType, setActionType] = useState('NOTE_ADDED');
  const [actionReason, setActionReason] = useState('');
  const [durationMinutes, setDurationMinutes] = useState('60');
  const [submitting, setSubmitting] = useState(false);

  const loadDetail = async (viewReason?: string) => {
    setLoading(true);
    setError('');
    try {
      const res = await adminApi.connectSafetyCaseDetail(user, caseId, viewReason);
      setDetail(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'FAILED_TO_LOAD_CASE');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    ref.current?.showModal();
    void loadDetail();
  }, [caseId]);

  const handleUnlockMessages = async () => {
    if (unlockReason.trim().length < 5) {
      toast.error('Enter a valid audit reason (minimum 5 characters) to unlock message content.');
      return;
    }
    await loadDetail(unlockReason.trim());
    toast.success('Message review access logged to CommunicationAuditLog.');
  };

  const handleAccessRecording = async (recordingId: string) => {
    const r = window.prompt('Enter mandatory legal/safety justification (min 8 chars) to access consented call audio:');
    if (!r || r.trim().length < 8) return;
    try {
      const tokenRes = await adminApi.connectSafetyRequestRecording(user, recordingId, r.trim());
      const resolved = await adminApi.connectSafetyResolveRecording(user, recordingId, tokenRes.signedToken);
      toast.success(`Audited recording access granted (${resolved.storageProvider}). Check audit logs.`);
    } catch (err) {
      toast.error(err instanceof ApiError ? `${err.code}: ${err.message}` : 'Recording access denied.');
    }
  };

  const handleSubmitAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (actionReason.trim().length < 5) {
      toast.error('Please enter a written reason (minimum 5 characters).');
      return;
    }
    setSubmitting(true);
    try {
      await adminApi.connectSafetyApplyAction(user, caseId, {
        actionType,
        reason: actionReason.trim(),
        ...(actionType === 'CASE_ASSIGNED' ? { assigneeEmployeeId: actor.userId } : {}),
        ...(actionType === 'TEMP_RESTRICTION' ? { durationMinutes: Number(durationMinutes) || 60 } : {}),
      });
      toast.success(`Moderation action "${actionType.replace(/_/g, ' ')}" recorded.`);
      setActionReason('');
      await loadDetail();
      onMutated();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.code : 'Action failed');
    } finally {
      setSubmitting(false);
    }
  };

  const canManage = actor.permissions.includes('connect.case.manage');
  const canEscalate = actor.permissions.includes('connect.case.escalate');

  return (
    <dialog ref={ref} onCancel={onClose} className="dialog support-dialog" style={{ maxWidth: '64rem', width: '95vw' }}>
      <header style={{ background: '#061A38', color: '#FFFFFF', padding: '1rem 1.25rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <p style={{ margin: 0, fontSize: '0.75rem', color: '#F7B503', fontWeight: 700, textTransform: 'uppercase' }}>
            V MOTIV Trust &amp; Safety Investigation
          </p>
          <h2 style={{ margin: '0.2rem 0 0', color: '#FFFFFF', fontSize: '1.15rem' }}>
            {detail ? `${detail.case.caseNumber} · ${detail.session.vehicleLabel}` : 'Loading Investigation...'}
          </h2>
        </div>
        <button type="button" className="button secondary" onClick={onClose} style={{ minHeight: '2rem', padding: '0.25rem 0.75rem' }}>
          Close
        </button>
      </header>

      <div style={{ padding: '1.25rem', maxHeight: '80vh', overflowY: 'auto', display: 'grid', gap: '1rem' }}>
        {loading && <p>Loading preserved evidence &amp; risk assessments...</p>}
        {error && <div className="panel" style={{ borderColor: '#FCA5A5', color: '#991B1B' }}>Failed to load case: {error}</div>}
        {detail && (
          <>
            {/* Summary & Evidence Integrity Banner */}
            <div
              className="panel"
              style={{
                borderLeft: '4px solid #F7B503',
                background: 'color-mix(in oklab, #061A38 4%, var(--color-base-100))',
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  <RiskBadge level={detail.case.priority} score={detail.case.riskScore} />
                  <span className="badge badge-outline">{detail.case.status}</span>
                  <span className="badge badge-outline">{detail.session.sessionType}</span>
                  <span className="badge badge-outline">Scope: {detail.case.evidenceScope}</span>
                  {detail.case.legalHold && <span className="badge badge-warning">LEGAL HOLD ACTIVE</span>}
                </div>
                <small style={{ color: 'var(--muted)' }}>
                  QR: <code>{detail.session.qrReference}</code> · Session: <code>{detail.session.sessionReference}</code>
                </small>
              </div>
              {detail.case.summary && <p style={{ margin: '0.65rem 0 0.25rem', fontSize: '0.9rem' }}>{detail.case.summary}</p>}
              {detail.case.evidenceHash && (
                <small style={{ color: 'var(--muted)', display: 'block', wordBreak: 'break-all' }}>
                  Tamper-Evident Evidence SHA-256: <code>{detail.case.evidenceHash}</code>
                </small>
              )}
            </div>

            {/* Risk Signals */}
            <section className="panel">
              <h3 style={{ marginTop: 0 }}>Explainable Risk Signals</h3>
              {detail.riskAssessments.length === 0 ? (
                <p style={{ color: 'var(--muted)', margin: 0 }}>No automated risk assessments recorded.</p>
              ) : (
                <div style={{ display: 'grid', gap: '0.5rem' }}>
                  {detail.riskAssessments.slice(0, 5).map(ra => (
                    <div key={ra.id} style={{ border: '1px solid var(--border)', borderRadius: '0.5rem', padding: '0.6rem 0.8rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                        <strong>{ra.riskCategory} ({ra.detectionMethod})</strong>
                        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                          {ra.isFalsePositive && <span className="badge badge-info">FALSE POSITIVE</span>}
                          <RiskBadge level={ra.riskLevel} score={ra.riskScore} />
                        </div>
                      </div>
                      <ul style={{ margin: '0.4rem 0 0', paddingLeft: '1.2rem', fontSize: '0.85rem' }}>
                        {(ra.detectionReasons || []).map((r, idx) => (
                          <li key={idx}>
                            <code>{r.code}</code> — {r.label} (+{r.rawPoints} pts, conf {Math.round((r.confidence || 0) * 100)}%)
                          </li>
                        ))}
                      </ul>
                      <small style={{ color: 'var(--muted)' }}>
                        Action: {ra.recommendedAction} · Model/Rule: {ra.modelOrRuleVersion}
                      </small>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Permitted Message Transcript */}
            <section className="panel">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.6rem' }}>
                <h3 style={{ margin: 0 }}>Communication Messages ({detail.messages.length})</h3>
                {detail.permissions.canReadMessages && !detail.permissions.messagesUnlocked && detail.messages.length > 0 && (
                  <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                    <input
                      className="input"
                      placeholder="Audit reason to decrypt (min 5 chars)"
                      value={unlockReason}
                      onChange={e => setUnlockReason(e.target.value)}
                      style={{ minHeight: '2rem', fontSize: '0.82rem', width: '16rem' }}
                    />
                    <button type="button" className="button primary" onClick={handleUnlockMessages} style={{ minHeight: '2rem', padding: '0.25rem 0.75rem' }}>
                      Audit &amp; View Content
                    </button>
                  </div>
                )}
              </div>
              {!detail.permissions.canReadMessages && (
                <p style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>
                  You hold metadata access only (`connect.message.read` permission is required to view message text).
                </p>
              )}
              {detail.messages.length === 0 ? (
                <p style={{ color: 'var(--muted)', margin: 0 }}>No chat messages in this session.</p>
              ) : (
                <div style={{ display: 'grid', gap: '0.45rem' }}>
                  {detail.messages.map(m => (
                    <div key={m.id} style={{ padding: '0.55rem 0.75rem', border: '1px solid var(--border)', borderRadius: '0.45rem', fontSize: '0.85rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.2rem' }}>
                        <span><strong>{m.senderRole}</strong> (<code>{m.senderReference}</code>) · {m.deliveryStatus}</span>
                        <RiskBadge level={m.riskLevel} score={m.riskScore} />
                      </div>
                      <p style={{ margin: '0.2rem 0', fontFamily: m.decryptedContent ? 'inherit' : 'monospace' }}>
                        {m.decryptedContent ?? m.redactedPreview ?? '[Encrypted content locked — unlock with audit reason]'}
                      </p>
                      <small style={{ color: 'var(--muted)' }}>{new Date(m.createdAt).toLocaleString()} · Hash: <code>{m.contentHash.slice(0, 12)}</code></small>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Call Metadata & Consented Recordings */}
            <section className="panel">
              <h3 style={{ marginTop: 0 }}>Call Metadata &amp; Recording Consent ({detail.callRecords.length})</h3>
              {detail.callRecords.length === 0 ? (
                <p style={{ color: 'var(--muted)', margin: 0 }}>No call attempts recorded for this session.</p>
              ) : (
                <div style={{ display: 'grid', gap: '0.5rem' }}>
                  {detail.callRecords.map(cr => (
                    <div key={cr.id} style={{ border: '1px solid var(--border)', borderRadius: '0.45rem', padding: '0.6rem 0.8rem', fontSize: '0.85rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                        <span><strong>{cr.provider}</strong> · Status: <strong>{cr.status}</strong> · Duration: {cr.durationSeconds ?? 0}s</span>
                        <span className="badge badge-outline">Recording Consent: {cr.recordingConsentStatus}</span>
                      </div>
                      <small style={{ color: 'var(--muted)' }}>
                        Caller: <code>{cr.callerReference}</code> → Owner: <code>{cr.receiverReference}</code> · Started {new Date(cr.startedAt).toLocaleString()}
                      </small>
                      {cr.recordingConsentStatus !== 'GRANTED' && (
                        <div style={{ marginTop: '0.35rem', color: 'var(--muted)', fontSize: '0.8rem' }}>
                          Metadata-only audit record: Call audio was NOT recorded because dual consent was not granted.
                        </div>
                      )}
                      {cr.recordings.map(rec => (
                        <div key={rec.id} style={{ marginTop: '0.45rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span>Consented Recording ({rec.accessClassification})</span>
                          {detail.permissions.canReadRecordings && (
                            <button type="button" className="button secondary" onClick={() => handleAccessRecording(rec.id)} style={{ minHeight: '1.8rem', padding: '0.2rem 0.65rem' }}>
                              Request Signed Audio Access
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* User Reports & Prior Moderation History */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.85rem' }}>
              <section className="panel">
                <h4 style={{ marginTop: 0 }}>Participant Abuse Reports ({detail.reports.length})</h4>
                {detail.reports.length === 0 ? (
                  <p style={{ color: 'var(--muted)', fontSize: '0.85rem', margin: 0 }}>Automated detection only (no manual report).</p>
                ) : (
                  detail.reports.map(r => (
                    <div key={r.id} style={{ fontSize: '0.83rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.4rem', marginBottom: '0.4rem' }}>
                      <strong>{r.category}</strong> · {r.reporterReference} → {r.reportedParticipantReference}
                      {r.description && <p style={{ margin: '0.2rem 0' }}>{r.description}</p>}
                    </div>
                  ))
                )}
              </section>

              <section className="panel">
                <h4 style={{ marginTop: 0 }}>Investigation Action History ({detail.actions.length})</h4>
                {detail.actions.length === 0 ? (
                  <p style={{ color: 'var(--muted)', fontSize: '0.85rem', margin: 0 }}>No moderator actions recorded yet.</p>
                ) : (
                  detail.actions.map(a => (
                    <div key={a.id} style={{ fontSize: '0.83rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.4rem', marginBottom: '0.4rem' }}>
                      <strong>{a.actionType}</strong> by {a.employeeName}
                      <p style={{ margin: '0.15rem 0' }}>{a.reason}</p>
                      <small style={{ color: 'var(--muted)' }}>{new Date(a.createdAt).toLocaleString()}</small>
                    </div>
                  ))
                )}
              </section>
            </div>

            {/* Moderator Decision Form */}
            {(canManage || canEscalate) && (
              <form onSubmit={handleSubmitAction} className="panel" style={{ borderColor: '#061A38' }}>
                <h3 style={{ marginTop: 0 }}>Take Moderation Action</h3>
                <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
                  <label>
                    Action
                    <select value={actionType} onChange={e => setActionType(e.target.value)}>
                      {canManage && <option value="NOTE_ADDED">Add Internal Investigation Note</option>}
                      {canManage && <option value="CASE_ASSIGNED">Claim / Assign Case to Me</option>}
                      {canManage && <option value="WARNING_ISSUED">Issue Participant Warning</option>}
                      {canManage && <option value="TEMP_RESTRICTION">Apply Temporary Communication Restriction</option>}
                      {canEscalate && <option value="SESSION_SUSPENDED">Suspend Communication Session</option>}
                      {canEscalate && <option value="QR_BLOCKED">Disable / Block Vehicle QR Contact</option>}
                      {canEscalate && <option value="ESCALATED">Escalate to Senior Safety Team</option>}
                      {canManage && <option value="MARKED_FALSE_POSITIVE">Resolve as False Positive</option>}
                      {canManage && <option value="RESOLVED">Resolve Case</option>}
                    </select>
                  </label>
                  {actionType === 'TEMP_RESTRICTION' && (
                    <label>
                      Restriction Duration (minutes)
                      <input type="number" min={5} max={10080} value={durationMinutes} onChange={e => setDurationMinutes(e.target.value)} />
                    </label>
                  )}
                </div>
                <label style={{ marginTop: '0.65rem', display: 'block' }}>
                  Written Justification / Investigation Note (mandatory, audited)
                  <textarea
                    required
                    rows={3}
                    minLength={5}
                    value={actionReason}
                    onChange={e => setActionReason(e.target.value)}
                    placeholder="Document observed evidence, proportionality check, and reason for decision..."
                    style={{ width: '100%', marginTop: '0.25rem' }}
                  />
                </label>
                <div style={{ marginTop: '0.75rem', display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                  <button type="submit" className="button primary" disabled={submitting} style={{ background: '#061A38', color: '#F7B503', fontWeight: 700 }}>
                    {submitting ? 'Recording...' : 'Record Audited Decision'}
                  </button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}

export function ConnectSafetyPage({ user, actor }: { user: User; actor: AdminActor }) {
  const [tab, setTab] = useState<SafetyTab>('overview');
  const [overview, setOverview] = useState<ConnectSafetyOverview | null>(null);
  const [activeCalls, setActiveCalls] = useState<ConnectActiveCallItem[]>([]);
  const [messages, setMessages] = useState<ConnectMessageMetadataItem[]>([]);
  const [canDecrypt, setCanDecrypt] = useState(false);
  const [cases, setCases] = useState<ConnectModerationCaseItem[]>([]);
  const [management, setManagement] = useState<{ reports: any[]; blocks: any[]; restrictedSessions: any[] } | null>(null);
  const [auditLogs, setAuditLogs] = useState<Array<{ id: string; actorReference: string; employeeName: string; action: string; resourceType: string; resourceId: string; reason: string; integrityHash: string; timestamp: string }>>([]);
  const [policy, setPolicy] = useState<Record<string, any> | null>(null);
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  // Filters
  const [caseStatus, setCaseStatus] = useState('');
  const [riskLevel, setRiskLevel] = useState('');
  const [channelType, setChannelType] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'newest' | 'risk_desc' | 'priority_desc'>('newest');

  useEffect(() => {
    adminApi.connectSafetyOverview(user).then(setOverview).catch(() => undefined);
    if (tab === 'calls') {
      adminApi.connectSafetyActiveCalls(user).then(r => setActiveCalls(r.items)).catch(() => undefined);
    } else if (tab === 'messages') {
      const p = new URLSearchParams({ limit: '50', ...(riskLevel ? { riskLevel } : {}) });
      adminApi.connectSafetyMessages(user, p).then(r => { setMessages(r.items); setCanDecrypt(r.canDecryptContent); }).catch(() => undefined);
    } else if (tab === 'flagged' || tab === 'overview') {
      const p = new URLSearchParams({
        limit: '50',
        sort,
        ...(caseStatus ? { status: caseStatus } : {}),
        ...(riskLevel ? { riskLevel } : {}),
        ...(channelType ? { communicationType: channelType } : {}),
        ...(search ? { search } : {}),
      });
      adminApi.connectSafetyCases(user, p).then(r => setCases(r.items)).catch(() => undefined);
    } else if (tab === 'management') {
      adminApi.connectSafetyManagement(user).then(setManagement).catch(() => undefined);
    } else if (tab === 'audit') {
      adminApi.connectSafetyAuditLogs(user, new URLSearchParams({ limit: '50' })).then(r => setAuditLogs(r.items)).catch(() => undefined);
    } else if (tab === 'policy') {
      adminApi.connectSafetyPolicy(user).then(setPolicy).catch(() => undefined);
    }
  }, [user, tab, caseStatus, riskLevel, channelType, search, sort, reload]);

  const decryptSingleMessage = async (msgId: string) => {
    const reason = window.prompt('Enter mandatory audit reason (min 5 chars) to inspect message content:');
    if (!reason || reason.trim().length < 5) return;
    try {
      const res = await adminApi.connectSafetyDecryptMessage(user, msgId, reason.trim());
      toast.success(`Decrypted (Audited): "${res.content}"`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.code : 'Failed to decrypt');
    }
  };

  const handleLiftBlock = async (blockId: string) => {
    const reason = window.prompt('Enter mandatory justification (min 5 chars) to lift block:');
    if (!reason || reason.trim().length < 5) return;
    try {
      await adminApi.connectSafetyLiftBlock(user, blockId, reason.trim());
      toast.success('Block lifted and audited.');
      setReload(n => n + 1);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.code : 'Could not lift block');
    }
  };

  const handleTriggerRetention = async () => {
    try {
      const res = await adminApi.connectSafetyRunRetention(user, 'Administrator manual retention compliance sweep');
      toast.success(`Retention sweep complete: ${res.expiredMessagesRedacted} messages redacted, ${res.expiredIpSignalsScrubbed} IP signals scrubbed.`);
      setReload(n => n + 1);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.code : 'Retention sweep failed');
    }
  };

  const k = overview?.kpis;

  return (
    <>
      <UiPageHeader
        eyebrow="V MOTIV Trust & Safety"
        title="Connect Communication Safety"
        description="Accountable QR communication monitoring, risk scoring, fraud/harassment detection, consented call governance, and human moderation workflows."
        actions={
          <button type="button" className="button secondary" onClick={() => setReload(n => n + 1)}>
            Refresh Metrics
          </button>
        }
      />

      {/* Branded Summary Header Banner */}
      <section
        className="panel"
        style={{
          background: '#061A38',
          color: '#FFFFFF',
          border: '1px solid #F7B503',
          marginBottom: '1rem',
        }}
      >
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '0.85rem' }}>
          {[
            ['Total Sessions', k?.totalSessions ?? 0, '#FFFFFF'],
            ['Calls Today', k?.callsToday ?? 0, '#FFFFFF'],
            ['Messages Today', k?.messagesToday ?? 0, '#FFFFFF'],
            ['Active Calls', k?.activeCalls ?? 0, '#F7B503'],
            ['Flagged Cases', k?.flaggedCommunications ?? 0, '#F7B503'],
            ['High-Risk Sessions', k?.highRiskSessions ?? 0, '#FCA5A5'],
            ['Critical Alerts', k?.criticalAlerts ?? 0, '#FCA5A5'],
            ['Pending Reviews', k?.pendingInvestigations ?? 0, '#F7B503'],
            ['Resolved Cases', k?.resolvedCases ?? 0, '#86EFAC'],
            ['False-Positive Rate', `${k?.falsePositiveRate ?? 0}%`, '#93C5FD'],
          ].map(([label, val, color]) => (
            <div key={String(label)} style={{ background: 'rgba(255,255,255,0.06)', borderRadius: '0.6rem', padding: '0.65rem 0.85rem' }}>
              <div style={{ fontSize: '0.72rem', opacity: 0.8, textTransform: 'uppercase', letterSpacing: '0.03em' }}>{label}</div>
              <div style={{ fontSize: '1.35rem', fontWeight: 800, color: String(color), marginTop: '0.15rem' }}>{val}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Navigation Tabs */}
      <div className="tab-row" role="tablist" style={{ overflowX: 'auto', marginBottom: '1rem' }}>
        {[
          ['overview', 'A. Communication Overview'],
          ['calls', 'B. Active Calls'],
          ['messages', 'C. Message Monitoring'],
          ['flagged', 'D. Flagged & Moderation Queue'],
          ['management', 'E. Reports & Blocks'],
          ['audit', 'F. Safety Audit Logs'],
          ...(actor.permissions.includes('connect.policy.manage') ? [['policy', 'G. Risk & Retention Policy']] : []),
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`tab-button ${tab === key ? 'active' : ''}`}
            onClick={() => setTab(key as SafetyTab)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Overview Tab */}
      {tab === 'overview' && (
        <div style={{ display: 'grid', gap: '1rem' }}>
          <section className="panel">
            <h3 style={{ marginTop: 0 }}>Session Distribution &amp; 7-Day Safety Trend</h3>
            <p style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>
              Guest Sessions: <strong>{k?.guestSessions ?? 0}</strong> · Registered User Sessions: <strong>{k?.registeredSessions ?? 0}</strong> · Active Relationship Blocks: <strong>{k?.activeBlocks ?? 0}</strong>
            </p>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr><th>Date</th><th>Sessions</th><th>Flagged Cases</th><th>Critical Escalations</th></tr>
                </thead>
                <tbody>
                  {(overview?.trends || []).map(t => (
                    <tr key={t.date}>
                      <td>{t.date}</td>
                      <td>{t.sessions}</td>
                      <td>{t.flagged}</td>
                      <td>{t.critical}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel">
            <h3 style={{ marginTop: 0 }}>Latest Priority Cases</h3>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr><th>Case</th><th>Vehicle / QR</th><th>Type</th><th>Risk</th><th>Status</th><th>Action</th></tr>
                </thead>
                <tbody>
                  {cases.slice(0, 10).map(c => (
                    <tr key={c.id}>
                      <td><strong>{c.caseNumber}</strong><br /><small>{c.riskCategory}</small></td>
                      <td>{c.vehicleLabel}<br /><small><code>{c.qrReference}</code></small></td>
                      <td>{c.communicationType} ({c.sessionType})</td>
                      <td><RiskBadge level={c.priority} score={c.riskScore} /></td>
                      <td><span className="badge badge-outline">{c.status}</span></td>
                      <td>
                        <button type="button" className="button primary" style={{ minHeight: '2rem', padding: '0.2rem 0.7rem' }} onClick={() => setSelectedCaseId(c.id)}>
                          Investigate
                        </button>
                      </td>
                    </tr>
                  ))}
                  {cases.length === 0 && <tr><td colSpan={6} style={{ color: 'var(--muted)' }}>No flagged Connect safety cases recorded.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* Active Calls Tab */}
      {tab === 'calls' && (
        <section className="panel table-panel">
          <div className="panel-heading"><h3>Active Masked Calls (Metadata Only)</h3></div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr><th>Call ID</th><th>Caller Ref</th><th>Recipient Ref</th><th>QR Ref</th><th>Started</th><th>Status</th><th>Recording Consent</th><th>Risk</th></tr>
              </thead>
              <tbody>
                {activeCalls.map(c => (
                  <tr key={c.id}>
                    <td><code>{c.sessionReference}</code><br /><small>{c.provider}</small></td>
                    <td><code>{c.callerReference}</code></td>
                    <td><code>{c.recipientReference}</code></td>
                    <td><code>{c.qrReference}</code></td>
                    <td>{new Date(c.startedAt).toLocaleString()}</td>
                    <td><span className="badge badge-outline">{c.status}</span></td>
                    <td>{c.recordingConsentStatus}</td>
                    <td><RiskBadge level={c.riskLevel} score={c.riskScore} /></td>
                  </tr>
                ))}
                {activeCalls.length === 0 && <tr><td colSpan={8} style={{ color: 'var(--muted)' }}>No active calls right now.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Message Monitoring Tab */}
      {tab === 'messages' && (
        <section className="panel table-panel">
          <div className="panel-heading" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div>
              <h3 style={{ margin: 0 }}>Message Monitoring Pipeline</h3>
              <small style={{ color: 'var(--muted)' }}>Encrypted at rest. Decryption is gated by `connect.message.read` and logged immutably.</small>
            </div>
            <select value={riskLevel} onChange={e => setRiskLevel(e.target.value)}>
              <option value="">All risk levels</option>
              <option value="CRITICAL">Critical</option>
              <option value="HIGH">High</option>
              <option value="MEDIUM">Medium</option>
              <option value="LOW">Low</option>
            </select>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr><th>Session / Sender</th><th>Recipient</th><th>Category / Decision</th><th>Risk</th><th>Redacted Preview</th><th>Timestamp</th><th>Content</th></tr>
              </thead>
              <tbody>
                {messages.map(m => (
                  <tr key={m.id}>
                    <td><code>{m.sessionReference}</code><br /><small>{m.senderRole}: <code>{m.senderReference}</code></small></td>
                    <td><code>{m.recipientReference}</code></td>
                    <td><strong>{m.riskCategory}</strong><br /><small>{m.deliveryStatus} · {m.detectionReason || 'Clean'}</small></td>
                    <td><RiskBadge level={m.riskLevel} score={m.riskScore} /></td>
                    <td style={{ maxWidth: '16rem', fontSize: '0.8rem' }}>{m.redactedPreview || '—'}</td>
                    <td>{new Date(m.timestamp).toLocaleString()}</td>
                    <td>
                      {canDecrypt ? (
                        <button type="button" className="button secondary" style={{ minHeight: '1.9rem', padding: '0.2rem 0.6rem' }} onClick={() => decryptSingleMessage(m.id)}>
                          View Full
                        </button>
                      ) : (
                        <span style={{ color: 'var(--muted)', fontSize: '0.8rem' }}>Restricted</span>
                      )}
                    </td>
                  </tr>
                ))}
                {messages.length === 0 && <tr><td colSpan={7} style={{ color: 'var(--muted)' }}>No monitored messages match the selected filter.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Flagged Communications & Moderation Queue Tab */}
      {tab === 'flagged' && (
        <section className="panel table-panel">
          <div className="panel-heading" style={{ display: 'grid', gap: '0.65rem', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
            <input className="input" placeholder="Search case / QR / category" value={search} onChange={e => setSearch(e.target.value)} />
            <select value={caseStatus} onChange={e => setCaseStatus(e.target.value)}>
              <option value="">All statuses</option>
              <option value="NEW">NEW</option>
              <option value="TRIAGED">TRIAGED</option>
              <option value="ASSIGNED">ASSIGNED</option>
              <option value="UNDER_REVIEW">UNDER_REVIEW</option>
              <option value="ACTION_REQUIRED">ACTION_REQUIRED</option>
              <option value="ESCALATED">ESCALATED</option>
              <option value="RESOLVED">RESOLVED</option>
              <option value="FALSE_POSITIVE">FALSE_POSITIVE</option>
              <option value="CLOSED">CLOSED</option>
            </select>
            <select value={riskLevel} onChange={e => setRiskLevel(e.target.value)}>
              <option value="">All risk levels</option>
              <option value="CRITICAL">Critical</option>
              <option value="HIGH">High</option>
              <option value="MEDIUM">Medium</option>
              <option value="LOW">Low</option>
            </select>
            <select value={channelType} onChange={e => setChannelType(e.target.value)}>
              <option value="">All channels</option>
              <option value="CHAT">Chat</option>
              <option value="VOICE_CALL">Voice Call</option>
              <option value="ALERT">Alert</option>
            </select>
            <select value={sort} onChange={e => setSort(e.target.value as any)}>
              <option value="newest">Newest first</option>
              <option value="risk_desc">Highest risk score</option>
              <option value="priority_desc">Highest priority</option>
            </select>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr><th>Case</th><th>Session / QR</th><th>Category</th><th>Risk</th><th>Reviewer</th><th>Status</th><th>Inspect</th></tr>
              </thead>
              <tbody>
                {cases.map(c => (
                  <tr key={c.id}>
                    <td><strong>{c.caseNumber}</strong><br /><small>{new Date(c.createdAt).toLocaleString()}</small></td>
                    <td>{c.vehicleLabel}<br /><small><code>{c.sessionReference}</code> · <code>{c.qrReference}</code></small></td>
                    <td>{c.riskCategory}<br /><small>{c.reportsCount} report(s)</small></td>
                    <td><RiskBadge level={c.priority} score={c.riskScore} /></td>
                    <td>{c.assignedEmployee?.name || 'Unassigned'}</td>
                    <td><span className="badge badge-outline">{c.status}</span></td>
                    <td>
                      <button type="button" className="button primary" style={{ minHeight: '2rem', padding: '0.2rem 0.7rem' }} onClick={() => setSelectedCaseId(c.id)}>
                        Open Case
                      </button>
                    </td>
                  </tr>
                ))}
                {cases.length === 0 && <tr><td colSpan={7} style={{ color: 'var(--muted)' }}>No moderation cases match your filters.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* User Safety Management Tab */}
      {tab === 'management' && management && (
        <div style={{ display: 'grid', gap: '1rem' }}>
          <section className="panel table-panel">
            <div className="panel-heading"><h3>Active Relationship Blocks ({management.blocks.length})</h3></div>
            <div className="table-scroll">
              <table>
                <thead><tr><th>Blocker Ref</th><th>Blocked Ref</th><th>Scope / Reason</th><th>Created</th><th>Action</th></tr></thead>
                <tbody>
                  {management.blocks.map(b => (
                    <tr key={b.id}>
                      <td><code>{b.blockerReference}</code></td>
                      <td><code>{b.blockedReference}</code></td>
                      <td>{b.scope} · {b.reason}</td>
                      <td>{new Date(b.createdAt).toLocaleString()}</td>
                      <td>
                        {actor.permissions.includes('connect.case.escalate') && (
                          <button type="button" className="button secondary" style={{ minHeight: '1.9rem', padding: '0.2rem 0.65rem' }} onClick={() => handleLiftBlock(b.id)}>
                            Lift Block
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {management.blocks.length === 0 && <tr><td colSpan={5} style={{ color: 'var(--muted)' }}>No active participant blocks.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel table-panel">
            <div className="panel-heading"><h3>Submitted Abuse Reports ({management.reports.length})</h3></div>
            <div className="table-scroll">
              <table>
                <thead><tr><th>Category</th><th>Reporter</th><th>Reported</th><th>Status</th><th>Case</th><th>Created</th></tr></thead>
                <tbody>
                  {management.reports.map(r => (
                    <tr key={r.id}>
                      <td><strong>{r.category}</strong><br /><small>{r.description || '—'}</small></td>
                      <td><code>{r.reporterReference}</code></td>
                      <td><code>{r.reportedParticipantReference}</code></td>
                      <td>{r.status}</td>
                      <td>
                        {r.moderationCase ? (
                          <button type="button" className="button secondary" style={{ minHeight: '1.8rem' }} onClick={() => setSelectedCaseId(r.moderationCase.id)}>
                            {r.moderationCase.caseNumber}
                          </button>
                        ) : '—'}
                      </td>
                      <td>{new Date(r.createdAt).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* Safety Audit Logs Tab */}
      {tab === 'audit' && (
        <section className="panel table-panel">
          <div className="panel-heading">
            <h3 style={{ margin: 0 }}>Immutable Communication Safety Audit Log</h3>
            <small style={{ color: 'var(--muted)' }}>Records every message decryption, recording access, moderation decision, and retention sweep.</small>
          </div>
          <div className="table-scroll">
            <table>
              <thead><tr><th>Timestamp</th><th>Employee</th><th>Action</th><th>Resource</th><th>Reason</th><th>Integrity Hash</th></tr></thead>
              <tbody>
                {auditLogs.map(log => (
                  <tr key={log.id}>
                    <td>{new Date(log.timestamp).toLocaleString()}</td>
                    <td>{log.employeeName}<br /><small><code>{log.actorReference}</code></small></td>
                    <td><code>{log.action}</code></td>
                    <td>{log.resourceType}<br /><small><code>{log.resourceId.slice(0, 14)}</code></small></td>
                    <td>{log.reason}</td>
                    <td><code>{log.integrityHash.slice(0, 14)}…</code></td>
                  </tr>
                ))}
                {auditLogs.length === 0 && <tr><td colSpan={6} style={{ color: 'var(--muted)' }}>No safety audit entries recorded yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Policy & Retention Tab */}
      {tab === 'policy' && policy && (
        <section className="panel" style={{ display: 'grid', gap: '1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div>
              <h3 style={{ margin: 0 }}>Active Safety &amp; Retention Policy ({policy.policyVersion})</h3>
              <small style={{ color: 'var(--muted)' }}>Recording enabled: {String(policy.recording?.enabled)} · Dual consent required: {String(policy.recording?.requireDualConsent)}</small>
            </div>
            <button type="button" className="button primary" onClick={handleTriggerRetention}>
              Run Retention Compliance Sweep
            </button>
          </div>
          <pre style={{ background: '#061A38', color: '#FFFFFF', padding: '1rem', borderRadius: '0.6rem', overflowX: 'auto', fontSize: '0.82rem' }}>
            {JSON.stringify(policy, null, 2)}
          </pre>
        </section>
      )}

      {selectedCaseId && (
        <CaseInvestigationDialog
          user={user}
          actor={actor}
          caseId={selectedCaseId}
          onClose={() => setSelectedCaseId(null)}
          onMutated={() => setReload(n => n + 1)}
        />
      )}
    </>
  );
}
