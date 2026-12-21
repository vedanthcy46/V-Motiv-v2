import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { Alert, Button, PageHeader, SelectField, TextareaField, TextField, toast, describeApiError } from '@vmotiv/ui';
import { adminApi } from './api.js';

export function SocialLinksPanel({ user }: { user: User }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [channelName, setChannelName] = useState('V MOTIV');
  const [displayName, setDisplayName] = useState('Official V MOTIV YouTube channel');
  const [channelHandle, setChannelHandle] = useState('');
  const [channelUrl, setChannelUrl] = useState('');
  const [profileVisible, setProfileVisible] = useState(true);
  const [onboardingVisible, setOnboardingVisible] = useState(true);
  const [invitationHeading, setInvitationHeading] = useState('Stay Connected with V MOTIV!');
  const [invitationDescription, setInvitationDescription] = useState(
    'Subscribe to our YouTube channel for useful car tips, vehicle updates, buying and selling guidance, and more.',
  );
  const [ctaLabel, setCtaLabel] = useState('Visit Our YouTube Channel');
  const [frequencyPolicy, setFrequencyPolicy] = useState<'ONCE_AFTER_SIGNUP' | 'ALLOW_ONE_REMINDER' | 'DISABLED'>('ONCE_AFTER_SIGNUP');
  const [stats, setStats] = useState({ shown: 0, openedChannel: 0, dismissed: 0, remindLater: 0 });

  const load = useCallback(async () => {
    setError('');
    try {
      const cfg = await adminApi.youtubeConfig(user);
      setChannelName(cfg.channelName);
      setDisplayName(cfg.displayName);
      setChannelHandle(cfg.channelHandle ?? '');
      setChannelUrl(cfg.channelUrl ?? '');
      setProfileVisible(cfg.profileVisible);
      setOnboardingVisible(cfg.onboardingVisible);
      setInvitationHeading(cfg.invitationHeading);
      setInvitationDescription(cfg.invitationDescription);
      setCtaLabel(cfg.ctaLabel);
      setFrequencyPolicy(cfg.frequencyPolicy);
      setStats(cfg.stats);
    } catch (e) {
      setError(describeApiError(e));
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await adminApi.saveYoutubeConfig(user, {
        channelName: channelName.trim(),
        displayName: displayName.trim(),
        channelHandle: channelHandle.trim() || null,
        channelUrl: channelUrl.trim() || null,
        profileVisible,
        onboardingVisible,
        invitationHeading: invitationHeading.trim(),
        invitationDescription: invitationDescription.trim(),
        ctaLabel: ctaLabel.trim(),
        frequencyPolicy,
      });
      toast.success('Official YouTube channel configuration saved & audited');
      await load();
    } catch (err) {
      const msg = describeApiError(err);
      setError(msg);
      toast.error('Could not save settings', { description: msg });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-4">
      <PageHeader
        eyebrow="Brand channels"
        title="Official Social & YouTube Configuration"
        description="Manage the official V MOTIV YouTube channel shown in the customer Profile and optional post-registration onboarding invitation. All edits are validated and audited."
      />

      {error ? <Alert tone="error" onDismiss={() => setError('')}>{error}</Alert> : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-base-300 bg-base-100 p-3">
          <p className="text-xs text-base-content/60">Invitations Shown</p>
          <p className="mt-1 text-xl font-black">{stats.shown}</p>
        </div>
        <div className="rounded-xl border border-base-300 bg-base-100 p-3">
          <p className="text-xs text-base-content/60">Channel Visits Clicked</p>
          <p className="mt-1 text-xl font-black">{stats.openedChannel}</p>
        </div>
        <div className="rounded-xl border border-base-300 bg-base-100 p-3">
          <p className="text-xs text-base-content/60">Dismissed</p>
          <p className="mt-1 text-xl font-black">{stats.dismissed}</p>
        </div>
        <div className="rounded-xl border border-base-300 bg-base-100 p-3">
          <p className="text-xs text-base-content/60">Maybe Later</p>
          <p className="mt-1 text-xl font-black">{stats.remindLater}</p>
        </div>
      </div>

      {loading ? <p className="text-sm text-base-content/70">Loading social channel settings…</p> : (
        <form onSubmit={(e) => void handleSave(e)} className="grid gap-4 rounded-2xl border border-base-300 bg-base-100 p-5 md:grid-cols-2">
          <TextField label="Channel Name" required value={channelName} onChange={(e) => setChannelName(e.target.value)} />
          <TextField label="Display Name (Profile Card)" required value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
          <TextField
            label="YouTube Handle"
            placeholder="@v-motiv-26"
            hint="Leave blank to temporarily unconfigure the channel safely."
            value={channelHandle}
            onChange={(e) => setChannelHandle(e.target.value)}
          />
          <TextField
            label="Official YouTube Channel URL"
            type="url"
            placeholder="https://www.youtube.com/@v-motiv-26"
            hint="Must start with https://youtube.com/ or https://www.youtube.com/"
            value={channelUrl}
            onChange={(e) => setChannelUrl(e.target.value)}
          />

          <TextField label="Onboarding Invitation Heading" required value={invitationHeading} onChange={(e) => setInvitationHeading(e.target.value)} />
          <TextField label="Primary CTA Button Label" required value={ctaLabel} onChange={(e) => setCtaLabel(e.target.value)} />

          <div className="md:col-span-2">
            <TextareaField
              label="Onboarding Invitation Description"
              required
              rows={2}
              value={invitationDescription}
              onChange={(e) => setInvitationDescription(e.target.value)}
            />
          </div>

          <SelectField
            label="Invitation Frequency Policy"
            value={frequencyPolicy}
            onChange={(e) => setFrequencyPolicy(e.target.value as any)}
          >
            <option value="ONCE_AFTER_SIGNUP">Once after new registration (Recommended)</option>
            <option value="ALLOW_ONE_REMINDER">Allow one follow-up reminder after 7 days if "Maybe Later"</option>
            <option value="DISABLED">Disabled (Profile section only)</option>
          </SelectField>

          <div className="flex flex-col justify-center gap-2 rounded-xl border border-base-300 px-3 py-2.5 text-sm">
            <label className="flex items-center gap-2 font-medium">
              <input type="checkbox" className="checkbox checkbox-sm checkbox-primary" checked={profileVisible} onChange={(e) => setProfileVisible(e.target.checked)} />
              Show YouTube section on customer Profile
            </label>
            <label className="flex items-center gap-2 font-medium">
              <input type="checkbox" className="checkbox checkbox-sm checkbox-primary" checked={onboardingVisible} onChange={(e) => setOnboardingVisible(e.target.checked)} />
              Show optional post-registration YouTube invitation
            </label>
          </div>

          <div className="md:col-span-2 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => void load()}>Reset</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Publishing…' : 'Publish YouTube Settings'}</Button>
          </div>
        </form>
      )}
    </div>
  );
}
