import { useState } from 'react';
import {
  FESTIVAL_EFFECT_LABELS,
  OFFICIAL_BRAND,
  type FestivalAssetItem,
  type FestivalScreenConfigItem,
  type FestivalScreenKey,
  type FestivalThemeConfigPayload,
} from './types';

type PreviewScreen = 'HOME' | 'BUY' | 'SELL' | 'SERVICE' | 'RENTAL' | 'PROFILE';

const PREVIEW_SCREENS: Array<{ key: PreviewScreen; label: string }> = [
  { key: 'HOME', label: 'Home' },
  { key: 'BUY', label: 'Buy' },
  { key: 'SELL', label: 'Sell' },
  { key: 'SERVICE', label: 'Service' },
  { key: 'RENTAL', label: 'Rental' },
  { key: 'PROFILE', label: 'Profile' },
];

export interface FestivalMobilePreviewProps {
  campaignName: string;
  theme: FestivalThemeConfigPayload;
  screenConfigs: FestivalScreenConfigItem[];
  assets: FestivalAssetItem[];
  initialScreen?: PreviewScreen;
}

function OfficialLogoMini({ accent = OFFICIAL_BRAND.yellow, body = OFFICIAL_BRAND.white }: { accent?: string; body?: string }) {
  return (
    <div className="inline-flex items-center gap-1.5" aria-label="V MOTIV">
      <svg width="26" height="18" viewBox="0 0 1000 667.3" aria-hidden="true">
        <path
          fill={body}
          fillRule="evenodd"
          d="M126 376c14-48 48-84 102-104l202-40c94-18 192-12 288 18l144 44c54 18 92 52 104 102l16 74c8 34-14 66-48 70l-66 8c-28 4-54-14-60-42-8-38-40-66-80-66s-72 28-80 66c-6 28-32 46-60 42H352c-28 4-54-14-60-42-8-38-40-66-80-66s-72 28-80 66c-6 28-32 46-60 42l-46-6c-34-4-54-38-42-72l42-154Z"
        />
        <path fill={accent} d="M292 432 548 164l86 24-252 268-90-24Z" />
        <path fill={body} d="M242 224c68-66 154-100 264-100 102 0 190 30 256 88l-56 32c-56-44-126-66-200-66-84 0-154 24-212 72l-52-26Z" />
      </svg>
      <span className="text-xs font-black tracking-wider" style={{ color: body }}>
        V MOTIV
      </span>
    </div>
  );
}

export function FestivalMobilePreview({
  campaignName,
  theme,
  screenConfigs,
  assets,
  initialScreen = 'HOME',
}: FestivalMobilePreviewProps) {
  const [screen, setScreen] = useState<PreviewScreen>(initialScreen);
  const [mode, setMode] = useState<'light' | 'dark'>('light');
  const [showGreeting, setShowGreeting] = useState(theme.greeting.mode === 'FULL_SCREEN');

  const palette = mode === 'dark' ? theme.darkColors : theme.lightColors;
  const screenRule = screenConfigs.find((s) => s.screenKey === (screen as FestivalScreenKey));
  const screenEnabled = screenRule ? screenRule.enabled : true;
  const showDecorations = screenEnabled && (screenRule?.showDecorations ?? true);
  const showAnimations = screenEnabled && theme.animations.enabled && (screenRule?.showAnimations ?? true);
  const showScreenBanner =
    screenEnabled &&
    ((theme.greeting.mode === 'HOME_BANNER' && screen === 'HOME') ||
      (theme.greeting.mode === 'COMPACT_PROMO' && screen === 'HOME') ||
      (theme.greeting.mode === 'SCREEN_BANNER' && (screenRule?.showBanner ?? false)) ||
      (screenRule?.showBanner ?? false));

  const bannerAsset = assets.find((a) => a.kind === 'BANNER')?.url ?? null;
  const greetingAsset = assets.find((a) => a.kind === 'GREETING_ARTWORK')?.url ?? bannerAsset;
  const bgAsset = assets.find((a) => a.kind === 'BACKGROUND_ARTWORK')?.url ?? null;
  const decoAsset = assets.find((a) => a.kind === 'DECORATIVE_ICON')?.url ?? null;

  const symbols = theme.animations.effects.map(
    (e) => FESTIVAL_EFFECT_LABELS.find((item) => item.key === e)?.symbol ?? '✦',
  );

  const surfaceBg = mode === 'dark' ? '#112744' : '#FFFFFF';
  const baseBg = mode === 'dark' ? '#071426' : '#F6F8FC';
  const textPrimary = mode === 'dark' ? '#FFFFFF' : '#061A38';
  const textMuted = mode === 'dark' ? '#BAC7D9' : '#627086';

  return (
    <div className="grid gap-3">
      {/* Preview Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-base-300 bg-base-200/60 p-2.5">
        <div className="flex flex-wrap gap-1">
          {PREVIEW_SCREENS.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setScreen(item.key);
                setShowGreeting(false);
              }}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                !showGreeting && screen === item.key
                  ? 'bg-[#061A38] text-white'
                  : 'bg-base-100 text-base-content/75 hover:bg-base-300/60'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowGreeting((v) => !v)}
            className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
              showGreeting
                ? 'border-[#F7B503] bg-[#F7B503] text-[#061A38]'
                : 'border-base-300 bg-base-100 text-base-content'
            }`}
          >
            {showGreeting ? 'Exit Greeting' : 'Preview Greeting'}
          </button>
          <button
            type="button"
            onClick={() => setMode((m) => (m === 'light' ? 'dark' : 'light'))}
            className="rounded-lg border border-base-300 bg-base-100 px-2.5 py-1 text-xs font-semibold"
          >
            {mode === 'light' ? '☀ Light' : '🌙 Dark'}
          </button>
        </div>
      </div>

      {/* Realistic Phone Frame */}
      <div className="mx-auto w-[310px] rounded-[34px] border-[6px] border-[#0F172A] bg-[#0F172A] p-1.5 shadow-2xl">
        <div
          className="relative flex h-[590px] flex-col overflow-hidden rounded-[26px]"
          style={{ backgroundColor: baseBg }}
        >
          {/* Background Tint & Artwork Layer */}
          {showDecorations && theme.backgroundStyle.mode !== 'NONE' && (
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                backgroundColor: palette.backgroundTint,
                opacity: Math.max(0.25, theme.backgroundStyle.tintOpacity * 3.5),
              }}
            />
          )}
          {showDecorations && theme.backgroundStyle.mode === 'ARTWORK_OVERLAY' && bgAsset && (
            <img
              src={bgAsset}
              alt=""
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-15"
            />
          )}

          {/* Non-Interactive Floating Particle Preview Layer */}
          {showAnimations && symbols.length > 0 && (
            <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden" aria-hidden="true">
              {[0, 1, 2, 3, 4, 5].map((idx) => {
                const leftPct = 8 + ((idx * 17) % 82);
                const topPct = 14 + ((idx * 19) % 68);
                const sym = symbols[idx % symbols.length];
                return (
                  <span
                    key={idx}
                    className="absolute animate-pulse select-none text-base opacity-70"
                    style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                  >
                    {sym === '🖼' && decoAsset ? (
                      <img src={decoAsset} alt="" className="h-5 w-5 rounded-full object-cover" />
                    ) : (
                      sym
                    )}
                  </span>
                );
              })}
            </div>
          )}

          {/* Header */}
          <div
            className="relative z-20 px-3.5 pb-2.5 pt-3 shadow-sm"
            style={{
              backgroundColor: showDecorations ? palette.headerBg : OFFICIAL_BRAND.navy,
              borderBottom:
                showDecorations && theme.headerStyle.variant === 'GLOW_BORDER'
                  ? `2px solid ${palette.accent}`
                  : '1px solid rgba(255,255,255,0.08)',
            }}
          >
            {showDecorations && theme.headerStyle.variant === 'TRICOLOUR_ACCENT' && (
              <div className="absolute inset-x-0 top-0 flex h-1">
                <span className="flex-1 bg-[#FF9933]" />
                <span className="flex-1 bg-white" />
                <span className="flex-1 bg-[#138808]" />
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <OfficialLogoMini accent={OFFICIAL_BRAND.yellow} body={showDecorations ? palette.headerText : OFFICIAL_BRAND.white} />
              {showDecorations && theme.headerStyle.badgeText ? (
                <span
                  className="rounded-full px-2 py-0.5 text-[10px] font-extrabold"
                  style={{ backgroundColor: palette.accent, color: OFFICIAL_BRAND.navy }}
                >
                  {theme.headerStyle.badgeText}
                </span>
              ) : (
                <span className="text-[10px] font-bold text-white/75">Bengaluru</span>
              )}
            </div>
          </div>

          {/* Scrollable Body Preview */}
          <div className="relative z-10 flex-1 space-y-2.5 overflow-y-auto px-3 pb-20 pt-3">
            {!screenEnabled && (
              <div className="rounded-lg border border-dashed border-base-300 bg-base-100/80 px-2.5 py-1.5 text-[10px] text-base-content/70">
                Decorations disabled for <strong>{screen}</strong> — standard V MOTIV layout active.
              </div>
            )}

            {showScreenBanner && (
              <div
                className="overflow-hidden rounded-2xl border shadow-sm"
                style={{
                  borderColor: palette.cardBorder,
                  backgroundColor: palette.primary,
                }}
              >
                {bannerAsset ? (
                  <img src={bannerAsset} alt="" className="h-24 w-full object-cover" />
                ) : (
                  <div className="px-3 py-2.5" style={{ background: `linear-gradient(135deg, ${palette.primary}, ${palette.secondary})` }}>
                    <p className="text-xs font-extrabold text-white">
                      {screenRule?.bannerTitle || theme.banner.title || theme.greeting.headline || campaignName}
                    </p>
                    <p className="mt-0.5 text-[10px] text-white/85">
                      {screenRule?.bannerSubtitle || theme.banner.subtitle || theme.greeting.message}
                    </p>
                    {theme.banner.ctaLabel && (
                      <span
                        className="mt-1.5 inline-block rounded-full px-2.5 py-0.5 text-[10px] font-extrabold"
                        style={{ backgroundColor: palette.accent, color: OFFICIAL_BRAND.navy }}
                      >
                        {theme.banner.ctaLabel}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Screen-Specific Realistic Content */}
            {screen === 'HOME' && (
              <>
                <div
                  className="rounded-2xl border p-3 shadow-sm"
                  style={{
                    backgroundColor: surfaceBg,
                    borderColor: showDecorations ? palette.cardBorder : 'rgba(148,163,184,0.3)',
                    borderWidth: showDecorations && theme.cardDecoration.style === 'ACCENT_BORDER' ? 1.5 : 1,
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider" style={{ color: showDecorations ? palette.cardAccent : OFFICIAL_BRAND.yellow }}>
                      Certified Service Hubs
                    </span>
                    {showDecorations && theme.cardDecoration.style === 'CORNER_BADGE' && theme.cardDecoration.cornerBadgeText && (
                      <span
                        className="rounded-full px-1.5 py-0.5 text-[9px] font-bold"
                        style={{ backgroundColor: palette.accent, color: OFFICIAL_BRAND.navy }}
                      >
                        {theme.cardDecoration.cornerBadgeText}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-sm font-black" style={{ color: textPrimary }}>
                    Book Car Service & Care
                  </p>
                  <p className="mt-0.5 text-[11px]" style={{ color: textMuted }}>
                    Periodic service, AC cooling, brakes & battery diagnosis.
                  </p>
                  <div
                    className="mt-2.5 inline-flex rounded-xl px-3 py-1.5 text-[11px] font-extrabold"
                    style={{ backgroundColor: showDecorations ? palette.accent : OFFICIAL_BRAND.yellow, color: OFFICIAL_BRAND.navy }}
                  >
                    Book Service Now
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {['Buy Certified', 'Sell Your Car', 'Rent a Car', 'Scrap Vehicle'].map((title) => (
                    <div
                      key={title}
                      className="rounded-xl border p-2.5"
                      style={{
                        backgroundColor: surfaceBg,
                        borderColor: showDecorations ? palette.cardBorder : 'rgba(148,163,184,0.25)',
                      }}
                    >
                      <div className="h-2 w-8 rounded-full" style={{ backgroundColor: showDecorations ? palette.cardAccent : OFFICIAL_BRAND.yellow }} />
                      <p className="mt-1.5 text-xs font-bold" style={{ color: textPrimary }}>{title}</p>
                      <p className="text-[10px]" style={{ color: textMuted }}>Tap to open</p>
                    </div>
                  ))}
                </div>
              </>
            )}

            {screen === 'BUY' && (
              <div className="space-y-2.5">
                <div className="rounded-xl border px-3 py-2 text-xs" style={{ backgroundColor: surfaceBg, borderColor: palette.cardBorder, color: textMuted }}>
                  Search verified cars in Bengaluru...
                </div>
                {['2022 Hyundai Creta SX', '2023 Tata Nexon XZ+'].map((car, idx) => (
                  <div key={car} className="rounded-2xl border p-2.5" style={{ backgroundColor: surfaceBg, borderColor: showDecorations ? palette.cardBorder : 'rgba(148,163,184,0.25)' }}>
                    <div className="h-20 rounded-xl bg-gradient-to-br from-[#061A38] to-[#1E3A5F] p-2">
                      <span className="rounded bg-[#F7B503] px-1.5 py-0.5 text-[9px] font-extrabold text-[#061A38]">
                        200-POINT INSPECTED
                      </span>
                    </div>
                    <p className="mt-2 text-xs font-bold" style={{ color: textPrimary }}>{car}</p>
                    <p className="text-[11px] font-extrabold" style={{ color: showDecorations ? palette.cardAccent : OFFICIAL_BRAND.yellow }}>
                      {idx === 0 ? '₹13.45 Lakh' : '₹10.20 Lakh'}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {(screen === 'SELL' || screen === 'SERVICE' || screen === 'RENTAL') && (
              <div className="space-y-2.5">
                <div className="rounded-2xl border p-3" style={{ backgroundColor: surfaceBg, borderColor: showDecorations ? palette.cardBorder : 'rgba(148,163,184,0.25)' }}>
                  <p className="text-xs font-black uppercase" style={{ color: showDecorations ? palette.cardAccent : OFFICIAL_BRAND.yellow }}>
                    {screen === 'SELL' ? 'Sell With Instant Valuation' : screen === 'SERVICE' ? 'Doorstep Pickup & Hub Care' : 'Self-Drive Fleet'}
                  </p>
                  <p className="mt-1 text-sm font-extrabold" style={{ color: textPrimary }}>
                    {screen === 'SELL' ? '200-Point Physical Evaluation' : screen === 'SERVICE' ? 'Choose Your Service Category' : 'Pick Dates & Verified Hub'}
                  </p>
                  <p className="mt-1 text-[11px]" style={{ color: textMuted }}>
                    Form inputs, buttons & pricing stay clear and interactive beneath decorative accents.
                  </p>
                  <div className="mt-3 rounded-xl py-2 text-center text-xs font-extrabold" style={{ backgroundColor: palette.accent, color: OFFICIAL_BRAND.navy }}>
                    Continue
                  </div>
                </div>
              </div>
            )}

            {screen === 'PROFILE' && (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2.5 rounded-2xl border p-3" style={{ backgroundColor: surfaceBg, borderColor: showDecorations ? palette.cardBorder : 'rgba(148,163,184,0.25)' }}>
                  <div className="grid h-10 w-10 place-items-center rounded-full text-sm font-black" style={{ backgroundColor: palette.accent, color: OFFICIAL_BRAND.navy }}>
                    VM
                  </div>
                  <div>
                    <p className="text-xs font-extrabold" style={{ color: textPrimary }}>V MOTIV Customer</p>
                    <p className="text-[10px]" style={{ color: textMuted }}>Bengaluru · Verified Google Account</p>
                  </div>
                </div>
                <div className="rounded-2xl border p-3" style={{ backgroundColor: surfaceBg, borderColor: palette.cardBorder }}>
                  <p className="text-[10px] font-extrabold uppercase tracking-wide text-[#DC2626]">
                    FOLLOW V MOTIV ON YOUTUBE
                  </p>
                  <p className="mt-0.5 text-xs font-bold" style={{ color: textPrimary }}>Official V MOTIV YouTube channel</p>
                  <p className="text-[10px]" style={{ color: textMuted }}>@v-motiv-26</p>
                </div>
              </div>
            )}
          </div>

          {/* Floating Bottom Tab Bar Preview */}
          <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20">
            <div
              className="flex items-center justify-around rounded-full border px-2 py-2 shadow-lg"
              style={{
                backgroundColor: showDecorations ? palette.navBg : surfaceBg,
                borderColor: showDecorations ? palette.cardBorder : 'rgba(148,163,184,0.3)',
              }}
            >
              {[
                { key: 'HOME', label: 'Home' },
                { key: 'BUY', label: 'Explore' },
                { key: 'GARAGE', label: 'Garage' },
                { key: 'ACTIVITY', label: 'Activity' },
                { key: 'PROFILE', label: 'Account' },
              ].map((tab) => {
                const active = (screen === 'BUY' && tab.key === 'BUY') || (screen === 'PROFILE' && tab.key === 'PROFILE') || (screen !== 'BUY' && screen !== 'PROFILE' && tab.key === 'HOME');
                const color = active
                  ? (showDecorations ? palette.navActive : OFFICIAL_BRAND.yellow)
                  : (showDecorations ? palette.navInactive : textMuted);
                return (
                  <div key={tab.key} className="flex flex-col items-center gap-0.5">
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
                    <span className="text-[9px] font-bold" style={{ color }}>
                      {tab.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Full-Screen Greeting Overlay Preview */}
          {showGreeting && (
            <div
              className="absolute inset-0 z-30 flex flex-col justify-between p-5"
              style={{
                background: `linear-gradient(160deg, ${palette.primary} 0%, ${palette.secondary} 100%)`,
              }}
            >
              {greetingAsset && (
                <img
                  src={greetingAsset}
                  alt=""
                  className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-25"
                />
              )}
              <div className="relative z-10 flex items-center justify-between">
                {theme.greeting.showLogo ? <OfficialLogoMini accent={OFFICIAL_BRAND.yellow} body="#FFFFFF" /> : <span />}
                <button
                  type="button"
                  onClick={() => setShowGreeting(false)}
                  className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-bold text-white"
                >
                  ✕ Close
                </button>
              </div>

              <div className="relative z-10 my-auto text-center">
                {theme.greeting.showAnimation && symbols.length > 0 && (
                  <div className="mb-3 flex justify-center gap-3 text-xl" aria-hidden="true">
                    {symbols.map((sym, i) => (
                      <span key={i}>{sym === '🖼' && decoAsset ? '✦' : sym}</span>
                    ))}
                  </div>
                )}
                <h3 className="text-xl font-black text-white">
                  {theme.greeting.headline || campaignName}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-white/90">
                  {theme.greeting.message}
                </p>
                {theme.greeting.ctaLabel && (
                  <button
                    type="button"
                    onClick={() => setShowGreeting(false)}
                    className="mt-4 rounded-full px-4 py-2 text-xs font-extrabold shadow-md"
                    style={{ backgroundColor: palette.accent, color: OFFICIAL_BRAND.navy }}
                  >
                    {theme.greeting.ctaLabel}
                  </button>
                )}
              </div>

              <p className="relative z-10 text-center text-[9px] font-bold tracking-[0.18em] text-white/75">
                {OFFICIAL_BRAND.tagline}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
