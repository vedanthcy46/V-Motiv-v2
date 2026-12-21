import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  FestivalMobilePreview,
  Modal,
  PageHeader,
  TextareaField,
  TextField,
  describeApiError,
  statusTone,
  toast,
  type FestivalCampaignDto,
  type FestivalStatus,
} from '@vmotiv/ui';
import { adminApi } from './api.js';

type FilterTab = 'ALL' | FestivalStatus;

const TABS: Array<{ key: FilterTab; label: string }> = [
  { key: 'ALL', label: 'All' },
  { key: 'PENDING_APPROVAL', label: 'Pending Approval' },
  { key: 'APPROVED', label: 'Approved' },
  { key: 'ACTIVE', label: 'Active' },
  { key: 'SCHEDULED', label: 'Scheduled' },
  { key: 'PAUSED', label: 'Paused' },
  { key: 'REJECTED', label: 'Rejected' },
  { key: 'EXPIRED', label: 'Expired' },
];

export function FestivalAdminPage({ user }: { user: User }) {
  const [filter, setFilter] = useState<FilterTab>('ALL');
  const [items, setItems] = useState<FestivalCampaignDto[]>([]);
  const [selected, setSelected] = useState<FestivalCampaignDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [priorityDraft, setPriorityDraft] = useState('20');
  const [priorityReason, setPriorityReason] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await adminApi.festivals(user);
      setItems(res.items);
    } catch (e) {
      setError(describeApiError(e));
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const openDetail = async (id: string) => {
    setBusy(true);
    try {
      const detail = await adminApi.festivalDetail(user, id);
      setSelected(detail);
      setPriorityDraft(String(detail.priority));
      setPriorityReason('');
    } catch (e) {
      toast.error('Could not load campaign details', { description: describeApiError(e) });
    } finally {
      setBusy(false);
    }
  };

  const runAction = async (fn: () => Promise<FestivalCampaignDto>, successText: string) => {
    setBusy(true);
    try {
      const updated = await fn();
      toast.success(successText);
      setSelected(updated);
      await openDetail(updated.id);
      await load();
    } catch (e) {
      toast.error('Action failed', { description: describeApiError(e) });
    } finally {
      setBusy(false);
    }
  };

  const filtered = useMemo(
    () => (filter === 'ALL' ? items : items.filter((i) => i.status === filter)),
    [items, filter],
  );

  return (
    <div className="grid gap-4">
      <PageHeader
        eyebrow="Campaign governance"
        title="Festival Approvals & Publishing"
        description="Review Operations-submitted festival themes, preview the live customer app appearance, and approve, publish, pause, cancel, or prioritize campaigns."
        actions={<Button variant="outline" onClick={() => void load()}>Refresh</Button>}
      />

      {error ? <Alert tone="error" onDismiss={() => setError('')}>{error}</Alert> : null}

      <div role="tablist" className="flex flex-wrap gap-1.5">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={filter === t.key}
            onClick={() => setFilter(t.key)}
            className={`btn btn-sm ${filter === t.key ? 'btn-primary' : 'btn-outline'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? <p className="text-sm text-base-content/70">Loading campaigns…</p> : null}
      {!loading && filtered.length === 0 ? (
        <EmptyState title="No festival campaigns in this queue" description="Submitted or published festival campaigns will appear here for Admin review." />
      ) : null}

      <div className="grid gap-3">
        {filtered.map((item) => (
          <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-base-300 bg-base-100 p-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="text-base">{item.name}</strong>
                <Badge tone={statusTone(item.status)} dot>{item.status.replace(/_/g, ' ')}</Badge>
                <span className="rounded bg-base-200 px-2 py-0.5 text-xs font-semibold">{item.templateKey}</span>
                <span className="text-xs text-base-content/60">Priority {item.priority}</span>
              </div>
              <p className="mt-1 text-xs text-base-content/70">
                {new Date(item.startsAt).toLocaleString('en-IN')} → {new Date(item.endsAt).toLocaleString('en-IN')} ({item.timezone})
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => void openDetail(item.id)}>
                Review & Preview
              </Button>
              {item.status === 'PENDING_APPROVAL' ? (
                <Button size="sm" disabled={busy} onClick={() => void runAction(() => adminApi.publishFestival(user, item.id), 'Campaign approved & published')}>
                  Approve & Publish
                </Button>
              ) : null}
            </div>
          </div>
        ))}
      </div>

      {selected ? (
        <Modal
          title={`Review Campaign · ${selected.name}`}
          size="xl"
          onClose={() => setSelected(null)}
        >
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="grid content-start gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={statusTone(selected.status)} dot>{selected.status.replace(/_/g, ' ')}</Badge>
                <span className="text-xs text-base-content/70">
                  {new Date(selected.startsAt).toLocaleString('en-IN')} → {new Date(selected.endsAt).toLocaleString('en-IN')} ({selected.timezone})
                </span>
              </div>

              {/* Action Controls */}
              <div className="flex flex-wrap gap-2 rounded-xl border border-base-300 bg-base-200/40 p-3">
                {selected.status === 'PENDING_APPROVAL' && (
                  <>
                    <Button size="sm" disabled={busy} onClick={() => void runAction(() => adminApi.approveFestival(user, selected.id), 'Campaign approved')}>
                      Approve Only
                    </Button>
                    <Button size="sm" disabled={busy} onClick={() => void runAction(() => adminApi.publishFestival(user, selected.id), 'Campaign approved & published')}>
                      Approve & Publish
                    </Button>
                    <Button size="sm" variant="danger" disabled={busy} onClick={() => { setRejectReason(''); setRejectModalOpen(true); }}>
                      Reject with Reason
                    </Button>
                  </>
                )}
                {selected.status === 'APPROVED' && (
                  <Button size="sm" disabled={busy} onClick={() => void runAction(() => adminApi.publishFestival(user, selected.id), 'Campaign published')}>
                    Publish Now
                  </Button>
                )}
                {(selected.status === 'ACTIVE' || selected.status === 'SCHEDULED') && (
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => void runAction(() => adminApi.pauseFestival(user, selected.id, 'Paused by Admin'), 'Campaign paused')}>
                    Pause Campaign
                  </Button>
                )}
                {selected.status === 'PAUSED' && (
                  <Button size="sm" disabled={busy} onClick={() => void runAction(() => adminApi.resumeFestival(user, selected.id), 'Campaign resumed')}>
                    Resume Campaign
                  </Button>
                )}
                {selected.status !== 'CANCELLED' && selected.status !== 'EXPIRED' && (
                  <Button size="sm" variant="danger" disabled={busy} onClick={() => void runAction(() => adminApi.cancelFestival(user, selected.id, 'Cancelled by Admin'), 'Campaign cancelled')}>
                    Cancel Campaign
                  </Button>
                )}
              </div>

              {/* Priority Override */}
              <div className="grid gap-2 rounded-xl border border-base-300 p-3 sm:grid-cols-[120px_1fr_auto] sm:items-end">
                <TextField label="Priority" type="number" min={1} max={1000} value={priorityDraft} onChange={(e) => setPriorityDraft(e.target.value)} />
                <TextField label="Priority override reason" placeholder="Why adjust priority?" value={priorityReason} onChange={(e) => setPriorityReason(e.target.value)} />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || priorityReason.trim().length < 3}
                  onClick={() => void runAction(() => adminApi.updateFestivalPriority(user, selected.id, Number(priorityDraft) || 10, priorityReason.trim()), 'Priority updated')}
                >
                  Save Priority
                </Button>
              </div>

              {/* Real DB Analytics */}
              {selected.analytics && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="rounded-xl border border-base-300 p-2.5 text-center">
                    <p className="text-[11px] text-base-content/60">Greeting Shown</p>
                    <p className="text-lg font-black">{selected.analytics.greetingShown}</p>
                  </div>
                  <div className="rounded-xl border border-base-300 p-2.5 text-center">
                    <p className="text-[11px] text-base-content/60">Dismissed</p>
                    <p className="text-lg font-black">{selected.analytics.greetingDismissed}</p>
                  </div>
                  <div className="rounded-xl border border-base-300 p-2.5 text-center">
                    <p className="text-[11px] text-base-content/60">Greeting CTA</p>
                    <p className="text-lg font-black">{selected.analytics.greetingCtaClicked}</p>
                  </div>
                  <div className="rounded-xl border border-base-300 p-2.5 text-center">
                    <p className="text-[11px] text-base-content/60">Banner Clicks</p>
                    <p className="text-lg font-black">{selected.analytics.bannerClicked}</p>
                  </div>
                </div>
              )}

              {/* Audit Trail */}
              <div className="rounded-xl border border-base-300 p-3">
                <p className="mb-2 text-xs font-bold uppercase text-base-content/65">Campaign Audit History</p>
                {selected.audits?.length ? (
                  <ul className="max-h-48 space-y-1.5 overflow-y-auto text-xs">
                    {selected.audits.map((a) => (
                      <li key={a.id} className="flex items-start justify-between gap-2 border-b border-base-200 pb-1">
                        <div>
                          <span className="font-bold">{a.action.replace(/_/g, ' ')}</span>
                          {a.toStatus ? <span className="ml-1.5 text-base-content/60">({a.fromStatus ?? 'NEW'} → {a.toStatus})</span> : null}
                          {a.reason ? <p className="text-base-content/75">Reason: {a.reason}</p> : null}
                        </div>
                        <time className="shrink-0 text-base-content/60">{new Date(a.createdAt).toLocaleString('en-IN')}</time>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-base-content/60">No audit entries recorded yet.</p>
                )}
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-bold uppercase text-base-content/65">Full Customer Preview</p>
              <FestivalMobilePreview
                campaignName={selected.name}
                theme={selected.theme}
                screenConfigs={selected.screenConfigs}
                assets={selected.assets}
              />
            </div>
          </div>
        </Modal>
      ) : null}

      {rejectModalOpen && selected ? (
        <Modal
          title="Reject Festival Campaign"
          size="sm"
          onClose={() => setRejectModalOpen(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setRejectModalOpen(false)}>Cancel</Button>
              <Button
                variant="danger"
                disabled={busy || rejectReason.trim().length < 5}
                onClick={async () => {
                  await runAction(() => adminApi.rejectFestival(user, selected.id, rejectReason.trim()), 'Campaign returned to Operations');
                  setRejectModalOpen(false);
                }}
              >
                Confirm Rejection
              </Button>
            </>
          }
        >
          <TextareaField
            label="Reason for rejection (shown to Operations)"
            required
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Explain what needs adjustment in colours, dates, copy, or assets…"
          />
        </Modal>
      ) : null}
    </div>
  );
}
