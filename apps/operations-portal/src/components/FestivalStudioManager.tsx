import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  FESTIVAL_EFFECT_LABELS,
  FESTIVAL_SCREEN_LABELS,
  FestivalMobilePreview,
  LottieEffectBadge,
  SelectField,
  TextField,
  TextareaField,
  describeApiError,
  statusTone,
  toast,
  type FestivalAnimationEffect,
  type FestivalAssetItem,
  type FestivalAssetKind,
  type FestivalCampaignDto,
  type FestivalGreetingMode,
  type FestivalPalette,
  type FestivalScreenConfigItem,
  type FestivalScreenKey,
  type FestivalStatus,
  type FestivalTemplateKey,
  type FestivalTemplatePreset,
  type FestivalThemeConfigPayload,
} from '@vmotiv/ui';
import { festivalsApi } from '../api';

type StudioView = 'LIST' | 'EDITOR';
type EditorSection = 'DETAILS' | 'THEME' | 'ANIMATIONS' | 'SCREENS' | 'GREETING' | 'ASSETS';
type StatusFilter = 'ALL' | FestivalStatus;

const STATUS_TABS: Array<{ key: StatusFilter; label: string }> = [
  { key: 'ALL', label: 'All Campaigns' },
  { key: 'ACTIVE', label: 'Active' },
  { key: 'SCHEDULED', label: 'Scheduled' },
  { key: 'PENDING_APPROVAL', label: 'Pending Approval' },
  { key: 'DRAFT', label: 'Drafts' },
  { key: 'REJECTED', label: 'Needs Revision' },
  { key: 'EXPIRED', label: 'Expired' },
];

const GREETING_MODES: Array<{ value: FestivalGreetingMode; label: string }> = [
  { value: 'FULL_SCREEN', label: '1. Full-screen greeting' },
  { value: 'HOME_BANNER', label: '2. Home-screen greeting banner' },
  { value: 'COMPACT_PROMO', label: '3. Small promotional greeting' },
  { value: 'DECORATIONS_ONLY', label: '4. App-wide decorations without greeting' },
  { value: 'SCREEN_BANNER', label: '5. Screen-specific banner' },
  { value: 'ANIMATION_ONLY', label: '6. Floating festive animation only' },
];

const ASSET_KINDS: Array<{ key: FestivalAssetKind; label: string; hint: string }> = [
  { key: 'BANNER', label: 'Festival Banner', hint: 'PNG/JPG/WebP landscape banner (e.g. 1200x600)' },
  { key: 'GREETING_ARTWORK', label: 'Full-Screen Greeting Artwork', hint: 'Background illustration for greeting card' },
  { key: 'BACKGROUND_ARTWORK', label: 'App Background Artwork', hint: 'Subtle background pattern overlay' },
  { key: 'DECORATIVE_ICON', label: 'Decorative Floating Asset', hint: 'Custom PNG icon for floating particle effects' },
];

function defaultScreens(): FestivalScreenConfigItem[] {
  return FESTIVAL_SCREEN_LABELS.map((s) => ({
    screenKey: s.key,
    enabled: true,
    showDecorations: true,
    showAnimations: true,
    showBanner: s.key === 'HOME',
    bannerTitle: null,
    bannerSubtitle: null,
    decorationVariant: null,
  }));
}

function toLocalDateTimeInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function uploadFestivalRasterAsset(user: User, file: File): Promise<{ url: string; width?: number; height?: number }> {
  const allowedMime = ['image/png', 'image/jpeg', 'image/webp'];
  if (!allowedMime.includes(file.type)) {
    throw new Error('Only PNG, JPG, or WebP images are permitted for festival assets (SVG/scripts are blocked).');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Asset must be 5 MB or smaller.');
  }

  const signed = await festivalsApi.uploadSignature(user);
  const body = new FormData();
  body.append('file', file);
  body.append('api_key', signed.apiKey);
  body.append('timestamp', String(signed.timestamp));
  body.append('folder', signed.folder);
  body.append('signature', signed.signature);

  const response = await fetch(`https://api.cloudinary.com/v1_1/${signed.cloudName}/image/upload`, {
    method: 'POST',
    body,
  });
  if (!response.ok) {
    throw new Error('Could not upload image to media storage.');
  }
  const data = (await response.json()) as { secure_url?: string; width?: number; height?: number };
  if (!data.secure_url) throw new Error('Upload succeeded without a valid HTTPS URL.');
  return { url: data.secure_url, width: data.width, height: data.height };
}

export function FestivalStudioManager({ user }: { user: User }) {
  const [view, setView] = useState<StudioView>('LIST');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [templates, setTemplates] = useState<FestivalTemplatePreset[]>([]);
  const [campaigns, setCampaigns] = useState<FestivalCampaignDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Studio Editor State
  const [editingId, setEditingId] = useState<string | null>(null);
  const [section, setSection] = useState<EditorSection>('DETAILS');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Seasonal & Holiday');
  const [templateKey, setTemplateKey] = useState<FestivalTemplateKey>('CHRISTMAS');
  const [description, setDescription] = useState('');
  const [internalReference, setInternalReference] = useState('');
  const [startsAt, setStartsAt] = useState(() => toLocalDateTimeInput(new Date(Date.now() + 3600_000).toISOString()));
  const [endsAt, setEndsAt] = useState(() => toLocalDateTimeInput(new Date(Date.now() + 7 * 86400_000).toISOString()));
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [priority, setPriority] = useState('20');
  const [targetAudience, setTargetAudience] = useState<'ALL' | 'SIGNED_IN' | 'NEW_USERS' | 'CITY'>('ALL');
  const [targetCitiesText, setTargetCitiesText] = useState('');
  const [minAppVersion, setMinAppVersion] = useState('');
  const [maxAppVersion, setMaxAppVersion] = useState('');
  const [theme, setTheme] = useState<FestivalThemeConfigPayload | null>(null);
  const [screenConfigs, setScreenConfigs] = useState<FestivalScreenConfigItem[]>(defaultScreens);
  const [assets, setAssets] = useState<FestivalAssetItem[]>([]);
  const [paletteMode, setPaletteMode] = useState<'light' | 'dark'>('light');
  const [saving, setSaving] = useState(false);
  const [uploadingKind, setUploadingKind] = useState<FestivalAssetKind | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<FestivalCampaignDto | null>(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const [tplRes, listRes] = await Promise.all([
        festivalsApi.templates(user),
        festivalsApi.list(user),
      ]);
      setTemplates(tplRes.templates);
      setCampaigns(listRes.items);
    } catch (e) {
      setError(describeApiError(e));
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const applyTemplate = (key: FestivalTemplateKey, currentTemplates = templates) => {
    const preset = currentTemplates.find((t) => t.key === key) ?? currentTemplates[0];
    if (!preset) return;
    setTemplateKey(preset.key);
    setCategory(preset.category);
    setTheme(structuredClone(preset.theme));
  };

  const openCreate = (presetKey: FestivalTemplateKey = 'CHRISTMAS') => {
    setEditingId(null);
    setSection('DETAILS');
    const preset = templates.find((t) => t.key === presetKey) ?? templates[0];
    setName(preset ? preset.label : 'Festival Campaign');
    setCategory(preset?.category ?? 'Custom');
    setTemplateKey(preset?.key ?? 'CUSTOM');
    setDescription(preset?.description ?? '');
    setInternalReference('');
    setStartsAt(toLocalDateTimeInput(new Date(Date.now() + 3600_000).toISOString()));
    setEndsAt(toLocalDateTimeInput(new Date(Date.now() + 7 * 86400_000).toISOString()));
    setTimezone('Asia/Kolkata');
    setPriority('20');
    setTargetAudience('ALL');
    setTargetCitiesText('');
    setMinAppVersion('');
    setMaxAppVersion('');
    setTheme(preset ? structuredClone(preset.theme) : null);
    setScreenConfigs(defaultScreens());
    setAssets([]);
    setView('EDITOR');
  };

  const openEdit = (item: FestivalCampaignDto) => {
    setEditingId(item.id);
    setSection('DETAILS');
    setName(item.name);
    setCategory(item.category);
    setTemplateKey(item.templateKey);
    setDescription(item.description ?? '');
    setInternalReference(item.internalReference ?? '');
    setStartsAt(toLocalDateTimeInput(item.startsAt));
    setEndsAt(toLocalDateTimeInput(item.endsAt));
    setTimezone(item.timezone || 'Asia/Kolkata');
    setPriority(String(item.priority));
    setTargetAudience(item.targetAudience);
    setTargetCitiesText(item.targetCities.join(', '));
    setMinAppVersion(item.minAppVersion ?? '');
    setMaxAppVersion(item.maxAppVersion ?? '');
    setTheme(structuredClone(item.theme));
    setScreenConfigs(item.screenConfigs.length ? item.screenConfigs : defaultScreens());
    setAssets(item.assets);
    setView('EDITOR');
  };

  const filtered = useMemo(
    () => (statusFilter === 'ALL' ? campaigns : campaigns.filter((c) => c.status === statusFilter)),
    [campaigns, statusFilter],
  );

  const buildPayload = () => {
    if (!theme) throw new Error('Theme configuration is not loaded yet.');
    const cities = targetCitiesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return {
      name: name.trim(),
      category: category.trim(),
      templateKey,
      description: description.trim() || null,
      internalReference: internalReference.trim() || null,
      startsAt: new Date(startsAt).toISOString(),
      endsAt: new Date(endsAt).toISOString(),
      timezone: timezone.trim() || 'Asia/Kolkata',
      priority: Math.max(1, Math.min(1000, Number(priority) || 10)),
      targetAudience,
      targetCities: targetAudience === 'CITY' ? cities : [],
      minAppVersion: minAppVersion.trim() || null,
      maxAppVersion: maxAppVersion.trim() || null,
      theme,
      screenConfigs,
    };
  };

  const saveDraft = async (e?: FormEvent): Promise<FestivalCampaignDto | null> => {
    e?.preventDefault();
    setSaving(true);
    try {
      const payload = buildPayload();
      const saved = editingId
        ? await festivalsApi.update(user, editingId, payload)
        : await festivalsApi.create(user, payload);
      setEditingId(saved.id);
      toast.success(editingId ? 'Festival draft saved' : 'Festival campaign created');
      await load();
      return saved;
    } catch (err) {
      toast.error('Could not save campaign', { description: describeApiError(err) });
      return null;
    } finally {
      setSaving(false);
    }
  };

  const submitForApproval = async () => {
    setSaving(true);
    try {
      const saved = await saveDraft();
      const targetId = saved?.id ?? editingId;
      if (!targetId) return;
      await festivalsApi.submit(user, targetId);
      toast.success('Submitted to Admin for approval & publishing');
      setView('LIST');
      await load();
    } catch (err) {
      toast.error('Could not submit campaign', { description: describeApiError(err) });
    } finally {
      setSaving(false);
    }
  };

  const handleUploadAsset = async (kind: FestivalAssetKind, file: File) => {
    if (!editingId) {
      toast.info('Save the draft first before uploading festival artwork.');
      return;
    }
    setUploadingKind(kind);
    try {
      const uploaded = await uploadFestivalRasterAsset(user, file);
      const asset = await festivalsApi.addAsset(user, editingId, {
        kind,
        url: uploaded.url,
        label: file.name.slice(0, 80),
        mimeType: file.type,
        width: uploaded.width,
        height: uploaded.height,
      });
      setAssets((prev) => [...prev, asset]);
      setTheme((prev) => {
        if (!prev) return prev;
        if (kind === 'BACKGROUND_ARTWORK') {
          return {
            ...prev,
            backgroundStyle: {
              ...prev.backgroundStyle,
              mode: 'ARTWORK_OVERLAY',
              tintOpacity: Math.max(0.14, prev.backgroundStyle.tintOpacity || 0.14),
            },
          };
        }
        if (kind === 'DECORATIVE_ICON' && !prev.animations.effects.includes('CUSTOM_ASSET')) {
          const nextEffects = prev.animations.effects.length >= 4
            ? [...prev.animations.effects.slice(0, 3), 'CUSTOM_ASSET' as FestivalAnimationEffect]
            : [...prev.animations.effects, 'CUSTOM_ASSET' as FestivalAnimationEffect];
          return {
            ...prev,
            animations: {
              ...prev.animations,
              enabled: true,
              effects: nextEffects,
            },
          };
        }
        return prev;
      });
      toast.success('Festival artwork uploaded (click Save Draft to persist theme choices)');
    } catch (err) {
      toast.error('Upload failed', { description: describeApiError(err) });
    } finally {
      setUploadingKind(null);
    }
  };

  const updatePaletteColor = (key: keyof FestivalPalette, value: string) => {
    if (!theme) return;
    setTheme((prev) =>
      prev
        ? {
            ...prev,
            [paletteMode === 'light' ? 'lightColors' : 'darkColors']: {
              ...(paletteMode === 'light' ? prev.lightColors : prev.darkColors),
              [key]: value,
            },
          }
        : prev,
    );
  };

  const toggleEffect = (effect: FestivalAnimationEffect) => {
    if (!theme) return;
    setTheme((prev) => {
      if (!prev) return prev;
      const exists = prev.animations.effects.includes(effect);
      const next = exists
        ? prev.animations.effects.filter((e) => e !== effect)
        : [...prev.animations.effects, effect].slice(0, 4);
      return { ...prev, animations: { ...prev.animations, effects: next } };
    });
  };

  const toggleScreenField = (
    screenKey: FestivalScreenKey,
    field: 'enabled' | 'showDecorations' | 'showAnimations' | 'showBanner',
    val: boolean,
  ) => {
    setScreenConfigs((prev) =>
      prev.map((s) => (s.screenKey === screenKey ? { ...s, [field]: val } : s)),
    );
  };

  if (view === 'EDITOR' && theme) {
    const activePalette = paletteMode === 'light' ? theme.lightColors : theme.darkColors;
    return (
      <div className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <button type="button" className="text-xs font-bold text-primary hover:underline" onClick={() => setView('LIST')}>
              ← Back to Festival Campaigns
            </button>
            <h2 className="mt-1 text-xl font-bold">
              {editingId ? `Festival Design Studio · ${name}` : 'Create Festival Experience'}
            </h2>
            <p className="text-sm text-base-content/70">
              Design the app-wide theme, animations, screen customizations, and greeting, then submit for Admin approval.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={saving} onClick={() => void saveDraft()}>
              {saving ? 'Saving…' : 'Save Draft'}
            </Button>
            <Button disabled={saving} onClick={() => void submitForApproval()}>
              Submit for Admin Approval
            </Button>
          </div>
        </div>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_350px]">
          {/* Left: Studio Configuration Tabs */}
          <form onSubmit={(e) => void saveDraft(e)} className="rounded-2xl border border-base-300 bg-base-100 p-4">
            <div role="tablist" className="mb-4 flex flex-wrap gap-1.5 border-b border-base-300 pb-3">
              {(
                [
                  ['DETAILS', 'Campaign & Schedule'],
                  ['THEME', 'Theme Designer'],
                  ['ANIMATIONS', 'Animation Library'],
                  ['SCREENS', 'Screen Customization'],
                  ['GREETING', 'Greeting & Banners'],
                  ['ASSETS', 'Uploaded Assets'],
                ] as Array<[EditorSection, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={section === key}
                  onClick={() => setSection(key)}
                  className={`btn btn-sm ${section === key ? 'btn-primary' : 'btn-ghost'}`}
                >
                  {label}
                </button>
              ))}
            </div>

            {section === 'DETAILS' && (
              <div className="grid gap-3 md:grid-cols-2">
                <div className="md:col-span-2">
                  <label className="mb-1 block text-xs font-bold uppercase text-base-content/70">Template Preset</label>
                  <div className="flex flex-wrap gap-1.5">
                    {templates.map((tpl) => (
                      <button
                        key={tpl.key}
                        type="button"
                        onClick={() => applyTemplate(tpl.key)}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                          templateKey === tpl.key
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-base-300 hover:bg-base-200'
                        }`}
                      >
                        {tpl.label}
                      </button>
                    ))}
                  </div>
                </div>

                <TextField label="Festival Name" required value={name} onChange={(e) => setName(e.target.value)} />
                <TextField label="Category" required value={category} onChange={(e) => setCategory(e.target.value)} />
                <TextField label="Start Date & Time (IST)" type="datetime-local" required value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
                <TextField label="End Date & Time (IST)" type="datetime-local" required value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
                <TextField label="Timezone" value={timezone} onChange={(e) => setTimezone(e.target.value)} />
                <TextField label="Campaign Priority (1–1000)" type="number" min={1} max={1000} value={priority} onChange={(e) => setPriority(e.target.value)} />
                <SelectField
                  label="Target Audience"
                  value={targetAudience}
                  onChange={(e) => setTargetAudience(e.target.value as any)}
                >
                  <option value="ALL">All Customers</option>
                  <option value="SIGNED_IN">Signed-in Customers Only</option>
                  <option value="NEW_USERS">New Users (≤ 7 days)</option>
                  <option value="CITY">Specific Cities</option>
                </SelectField>
                <TextField label="Internal Reference" placeholder="e.g. XMAS-2026-IN" value={internalReference} onChange={(e) => setInternalReference(e.target.value)} />
                {targetAudience === 'CITY' && (
                  <div className="md:col-span-2">
                    <TextField label="Target Cities (comma-separated)" placeholder="Bengaluru, Chennai, Hyderabad" value={targetCitiesText} onChange={(e) => setTargetCitiesText(e.target.value)} />
                  </div>
                )}
                <TextField label="Min App Version (optional)" placeholder="e.g. 1.0.0" value={minAppVersion} onChange={(e) => setMinAppVersion(e.target.value)} />
                <TextField label="Max App Version (optional)" placeholder="e.g. 2.0.0" value={maxAppVersion} onChange={(e) => setMaxAppVersion(e.target.value)} />
                <div className="md:col-span-2">
                  <TextareaField label="Campaign Description" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
                </div>
              </div>
            )}

            {section === 'THEME' && (
              <div className="grid gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-base-content/70">
                    V MOTIV brand identity (#061A38 Navy, #F7B503 Yellow, #FFFFFF) and vector logo remain protected.
                  </p>
                  <div className="flex gap-1.5">
                    <button type="button" onClick={() => setPaletteMode('light')} className={`btn btn-xs ${paletteMode === 'light' ? 'btn-primary' : 'btn-outline'}`}>Light Variant</button>
                    <button type="button" onClick={() => setPaletteMode('dark')} className={`btn btn-xs ${paletteMode === 'dark' ? 'btn-primary' : 'btn-outline'}`}>Dark Variant</button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {(
                    [
                      ['primary', 'Primary Brand'],
                      ['secondary', 'Festive Secondary'],
                      ['accent', 'Accent Highlight'],
                      ['backgroundTint', 'Background Tint'],
                      ['headerBg', 'Header Background'],
                      ['headerText', 'Header Text'],
                      ['navBg', 'Bottom Nav Surface'],
                      ['navActive', 'Bottom Nav Active'],
                      ['cardBorder', 'Card Border'],
                      ['cardAccent', 'Card Accent'],
                    ] as Array<[keyof FestivalPalette, string]>
                  ).map(([key, label]) => (
                    <label key={key} className="flex items-center justify-between gap-2 rounded-lg border border-base-300 px-2.5 py-2 text-xs">
                      <span className="font-semibold">{label}</span>
                      <input
                        type="color"
                        value={activePalette[key].slice(0, 7)}
                        onChange={(e) => updatePaletteColor(key, e.target.value)}
                        className="h-7 w-9 cursor-pointer rounded border-0 bg-transparent"
                      />
                    </label>
                  ))}
                </div>

                <div className="grid gap-3 md:grid-cols-3">
                  <SelectField
                    label="Header Variant"
                    value={theme.headerStyle.variant}
                    onChange={(e) => setTheme({ ...theme, headerStyle: { ...theme.headerStyle, variant: e.target.value as any } })}
                  >
                    <option value="STANDARD">Standard</option>
                    <option value="FESTIVE_RIBBON">Festive Ribbon</option>
                    <option value="GARLAND">Festive Garland</option>
                    <option value="TRICOLOUR_ACCENT">Tricolour Top Bar</option>
                    <option value="GLOW_BORDER">Accent Glow Border</option>
                  </SelectField>
                  <TextField
                    label="Header Badge Text"
                    placeholder="e.g. Merry Christmas"
                    value={theme.headerStyle.badgeText ?? ''}
                    onChange={(e) => setTheme({ ...theme, headerStyle: { ...theme.headerStyle, badgeText: e.target.value || null } })}
                  />
                  <SelectField
                    label="Card Decoration"
                    value={theme.cardDecoration.style}
                    onChange={(e) => setTheme({ ...theme, cardDecoration: { ...theme.cardDecoration, style: e.target.value as any } })}
                  >
                    <option value="NONE">None</option>
                    <option value="ACCENT_BORDER">Festive Border</option>
                    <option value="CORNER_BADGE">Corner Badge</option>
                    <option value="SUBTLE_WASH">Subtle Tint</option>
                  </SelectField>
                </div>
              </div>
            )}

            {section === 'ANIMATIONS' && (
              <div className="grid gap-4">
                <label className="flex items-center gap-2 text-sm font-semibold">
                  <input
                    type="checkbox"
                    className="checkbox checkbox-sm checkbox-primary"
                    checked={theme.animations.enabled}
                    onChange={(e) => setTheme({ ...theme, animations: { ...theme.animations, enabled: e.target.checked } })}
                  />
                  Enable lightweight non-blocking animations (automatically respects OS Reduced Motion & pauses in background)
                </label>

                <div>
                  <p className="mb-2 text-xs font-bold uppercase text-base-content/70">Select up to 4 Effects</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {FESTIVAL_EFFECT_LABELS.map((eff) => {
                      const active = theme.animations.effects.includes(eff.key);
                      return (
                        <button
                          key={eff.key}
                          type="button"
                          onClick={() => toggleEffect(eff.key)}
                          className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold ${
                            active ? 'border-primary bg-primary/10 text-primary' : 'border-base-300 hover:bg-base-200/70'
                          }`}
                        >
                          <LottieEffectBadge effect={eff.key} size={24} />
                          <span>{eff.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  <SelectField
                    label="Animation Speed"
                    value={theme.animations.speed}
                    onChange={(e) => setTheme({ ...theme, animations: { ...theme.animations, speed: e.target.value as any } })}
                  >
                    <option value="SLOW">Slow & Gentle</option>
                    <option value="NORMAL">Normal</option>
                    <option value="LIVELY">Lively (Safe-Capped)</option>
                  </SelectField>
                  <SelectField
                    label="Particle Density"
                    value={theme.animations.density}
                    onChange={(e) => setTheme({ ...theme, animations: { ...theme.animations, density: e.target.value as any } })}
                  >
                    <option value="LOW">Low (Recommended for Battery)</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HIGH">High (Capped Safe Limit)</option>
                  </SelectField>
                </div>
              </div>
            )}

            {section === 'SCREENS' && (
              <div className="grid gap-2">
                <p className="text-xs text-base-content/70">
                  Choose which customer screens receive festive themes, animations, and banners. Header & bottom navigation styling stays consistent app-wide.
                </p>
                <div className="divide-y divide-base-300 rounded-xl border border-base-300">
                  {FESTIVAL_SCREEN_LABELS.map((item) => {
                    const rule = screenConfigs.find((s) => s.screenKey === item.key) ?? {
                      screenKey: item.key,
                      enabled: true,
                      showDecorations: true,
                      showAnimations: true,
                      showBanner: false,
                      bannerTitle: null,
                      bannerSubtitle: null,
                      decorationVariant: null,
                    };
                    return (
                      <div key={item.key} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs">
                        <div>
                          <span className="font-bold">{item.label}</span>
                          <span className="ml-2 text-base-content/60">{item.group}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <label className="flex items-center gap-1">
                            <input type="checkbox" checked={rule.enabled} onChange={(e) => toggleScreenField(item.key, 'enabled', e.target.checked)} />
                            Theme
                          </label>
                          <label className="flex items-center gap-1">
                            <input type="checkbox" checked={rule.showDecorations} disabled={!rule.enabled} onChange={(e) => toggleScreenField(item.key, 'showDecorations', e.target.checked)} />
                            Decorations
                          </label>
                          <label className="flex items-center gap-1">
                            <input type="checkbox" checked={rule.showAnimations} disabled={!rule.enabled} onChange={(e) => toggleScreenField(item.key, 'showAnimations', e.target.checked)} />
                            Animations
                          </label>
                          <label className="flex items-center gap-1">
                            <input type="checkbox" checked={rule.showBanner} disabled={!rule.enabled} onChange={(e) => toggleScreenField(item.key, 'showBanner', e.target.checked)} />
                            Banner
                          </label>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {section === 'GREETING' && (
              <div className="grid gap-3 md:grid-cols-2">
                <div className="md:col-span-2">
                  <SelectField
                    label="Display Mode"
                    value={theme.greeting.mode}
                    onChange={(e) => setTheme({ ...theme, greeting: { ...theme.greeting, mode: e.target.value as FestivalGreetingMode } })}
                  >
                    {GREETING_MODES.map((m) => (
                      <option key={m.value} value={m.value}>{m.label}</option>
                    ))}
                  </SelectField>
                </div>
                <TextField
                  label="Greeting Headline"
                  value={theme.greeting.headline}
                  onChange={(e) => setTheme({ ...theme, greeting: { ...theme.greeting, headline: e.target.value } })}
                />
                <SelectField
                  label="Display Frequency"
                  value={theme.greeting.frequency}
                  onChange={(e) => setTheme({ ...theme, greeting: { ...theme.greeting, frequency: e.target.value as any } })}
                >
                  <option value="ONCE_PER_CAMPAIGN">Once per campaign (Recommended)</option>
                  <option value="ONCE_PER_DAY">Once per day</option>
                  <option value="EVERY_SESSION">Every session open</option>
                </SelectField>
                <div className="md:col-span-2">
                  <TextareaField
                    label="Supporting Message"
                    rows={2}
                    value={theme.greeting.message}
                    onChange={(e) => setTheme({ ...theme, greeting: { ...theme.greeting, message: e.target.value } })}
                  />
                </div>
                <TextField
                  label="Greeting CTA Label (optional)"
                  value={theme.greeting.ctaLabel ?? ''}
                  onChange={(e) => setTheme({ ...theme, greeting: { ...theme.greeting, ctaLabel: e.target.value || null } })}
                />
                <SelectField
                  label="Banner Placement"
                  value={theme.banner.placement}
                  onChange={(e) => setTheme({ ...theme, banner: { ...theme.banner, placement: e.target.value as any } })}
                >
                  <option value="TOP">Top of Screen</option>
                  <option value="BELOW_HERO">Below Hero Section</option>
                  <option value="FLOATING_STRIP">Compact Strip</option>
                </SelectField>
                <TextField
                  label="Banner Headline"
                  value={theme.banner.title ?? ''}
                  onChange={(e) => setTheme({ ...theme, banner: { ...theme.banner, title: e.target.value || null } })}
                />
                <TextField
                  label="Banner Subtitle"
                  value={theme.banner.subtitle ?? ''}
                  onChange={(e) => setTheme({ ...theme, banner: { ...theme.banner, subtitle: e.target.value || null } })}
                />
              </div>
            )}

            {section === 'ASSETS' && (
              <div className="grid gap-3">
                {!editingId ? (
                  <Alert tone="info">Click <strong>Save Draft</strong> first to unlock uploading artwork directly to Cloudinary.</Alert>
                ) : null}
                <div className="grid gap-3 sm:grid-cols-2">
                  {ASSET_KINDS.map((ak) => {
                    const existing = assets.filter((a) => a.kind === ak.key);
                    return (
                      <div key={ak.key} className="rounded-xl border border-base-300 p-3">
                        <p className="text-xs font-bold">{ak.label}</p>
                        <p className="text-[11px] text-base-content/65">{ak.hint}</p>
                        {ak.key === 'GREETING_ARTWORK' && theme.greeting.mode !== 'FULL_SCREEN' ? (
                          <p className="mt-0.5 text-[11px] text-warning">
                            Note: Greeting Mode is currently "{theme.greeting.mode}". Switch to Full-Screen Greeting in Greeting &amp; Banners to show the full-screen popup on app open.
                          </p>
                        ) : null}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          disabled={!editingId || uploadingKind !== null}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleUploadAsset(ak.key, f);
                            e.currentTarget.value = '';
                          }}
                          className="file-input file-input-xs mt-2 w-full"
                        />
                        {existing.map((asset) => (
                          <div key={asset.id} className="mt-2 flex items-center gap-2 rounded-lg bg-base-200/70 p-1.5">
                            <img src={asset.url} alt="" className="h-9 w-12 rounded object-cover" />
                            <span className="flex-1 truncate text-[11px]">{asset.label || asset.kind}</span>
                            <button
                              type="button"
                              className="text-xs font-bold text-error"
                              onClick={() =>
                                void festivalsApi
                                  .removeAsset(user, editingId!, asset.id)
                                  .then(() => setAssets((prev) => prev.filter((x) => x.id !== asset.id)))
                              }
                            >
                              Remove
                            </button>
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </form>

          {/* Right: Live Mobile Preview */}
          <div className="rounded-2xl border border-base-300 bg-base-100 p-3">
            <p className="mb-2 text-xs font-bold uppercase tracking-wider text-base-content/60">
              Live Customer App Preview
            </p>
            <FestivalMobilePreview
              campaignName={name || 'Festival Experience'}
              theme={theme}
              screenConfigs={screenConfigs}
              assets={assets}
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Campaign Management · Festival Experience</h2>
          <p className="mt-1 max-w-3xl text-sm text-base-content/70">
            Design, preview and schedule app-wide festival experiences across V MOTIV. Admin approval and publication are required before customers see any campaign.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => openCreate('DIWALI')}>New Diwali Template</Button>
          <Button onClick={() => openCreate('CHRISTMAS')}>+ Create Festival</Button>
        </div>
      </div>

      {error ? <Alert tone="error" onDismiss={() => setError('')}>{error}</Alert> : null}

      <div role="tablist" className="flex flex-wrap gap-1.5">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={statusFilter === tab.key}
            onClick={() => setStatusFilter(tab.key)}
            className={`btn btn-sm ${statusFilter === tab.key ? 'btn-primary' : 'btn-outline'}`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? <p className="text-sm text-base-content/70">Loading festival campaigns…</p> : null}
      {!loading && filtered.length === 0 ? (
        <EmptyState
          title="No festival campaigns in this view"
          description="Use a template (Christmas, Diwali, New Year, Ugadi, Sankranti, Republic Day, Independence Day) or create a custom campaign."
        />
      ) : null}

      <div className="grid gap-3">
        {filtered.map((item) => (
          <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-base-300 bg-base-100 p-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-bold">{item.name}</p>
                <Badge tone={statusTone(item.status)} dot>{item.status.replace(/_/g, ' ')}</Badge>
                <span className="rounded bg-base-200 px-2 py-0.5 text-xs font-semibold">{item.templateKey}</span>
                <span className="text-xs text-base-content/60">Priority {item.priority}</span>
              </div>
              <p className="mt-1 text-xs text-base-content/70">
                {new Date(item.startsAt).toLocaleString('en-IN')} → {new Date(item.endsAt).toLocaleString('en-IN')} ({item.timezone})
              </p>
              {item.rejectionReason ? (
                <p className="mt-1 text-xs font-semibold text-error">Admin feedback: {item.rejectionReason}</p>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => openEdit(item)}>
                {['DRAFT', 'REJECTED', 'PAUSED'].includes(item.status) ? 'Open Studio & Preview' : 'Preview Config'}
              </Button>
              {['DRAFT', 'REJECTED'].includes(item.status) ? (
                <Button
                  size="sm"
                  onClick={() =>
                    void festivalsApi
                      .submit(user, item.id)
                      .then(() => {
                        toast.success('Submitted for Admin approval');
                        return load();
                      })
                      .catch((e) => toast.error('Submit failed', { description: describeApiError(e) }))
                  }
                >
                  Submit for Approval
                </Button>
              ) : null}
              {['DRAFT', 'REJECTED', 'CANCELLED'].includes(item.status) ? (
                <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(item)}>
                  Delete
                </Button>
              ) : null}
            </div>
          </div>
        ))}
      </div>

      {confirmDelete ? (
        <ConfirmDialog
          onCancel={() => setConfirmDelete(null)}
          onConfirm={async () => {
            await festivalsApi
              .remove(user, confirmDelete.id)
              .then(() => {
                toast.success('Campaign deleted');
                setConfirmDelete(null);
                return load();
              })
              .catch((e) => toast.error('Delete failed', { description: describeApiError(e) }));
          }}
          title="Delete Festival Campaign?"
          message={`Remove "${confirmDelete.name}"? This cannot be undone.`}
          confirmLabel="Delete"
          tone="danger"
        />
      ) : null}
    </div>
  );
}
