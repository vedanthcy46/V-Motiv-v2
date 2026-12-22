import { useEffect, useId, useMemo, useRef, useState } from 'react';
import lottie, { type AnimationItem } from 'lottie-web/build/player/lottie_light';
import type { FestivalAnimationEffect } from './types';

export interface NotoLottieMeta {
  lottieUrl: string;
  webpUrl: string;
  direction: 'fall' | 'rise' | 'float';
  fallbackSymbol: string;
}

export const FESTIVAL_LOTTIE_ASSETS: Record<FestivalAnimationEffect, NotoLottieMeta> = {
  SNOWFLAKES: {
    lottieUrl: 'https://fonts.gstatic.com/s/e/notoemoji/latest/2744/lottie.json',
    webpUrl: 'https://fonts.gstatic.com/s/e/notoemoji/latest/2744/512.webp',
    direction: 'fall',
    fallbackSymbol: '❄',
  },
  GIFT_BOXES: {
    lottieUrl: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f381/lottie.json',
    webpUrl: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f381/512.webp',
    direction: 'float',
    fallbackSymbol: '🎁',
  },
  STARS: {
    lottieUrl: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f31f/lottie.json',
    webpUrl: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f31f/512.webp',
    direction: 'float',
    fallbackSymbol: '🌟',
  },
  DIYAS: {
    lottieUrl: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1fa94/lottie.json',
    webpUrl: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1fa94/512.webp',
    direction: 'rise',
    fallbackSymbol: '🪔',
  },
  GLOW_PARTICLES: {
    lottieUrl: 'https://fonts.gstatic.com/s/e/notoemoji/latest/2728/lottie.json',
    webpUrl: 'https://fonts.gstatic.com/s/e/notoemoji/latest/2728/512.webp',
    direction: 'rise',
    fallbackSymbol: '✨',
  },
  LIGHTS: {
    lottieUrl: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f4a1/lottie.json',
    webpUrl: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f4a1/512.webp',
    direction: 'float',
    fallbackSymbol: '💡',
  },
  CONFETTI: {
    lottieUrl: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f38a/lottie.json',
    webpUrl: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f38a/512.webp',
    direction: 'fall',
    fallbackSymbol: '🎊',
  },
  FLOWERS: {
    lottieUrl: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f338/lottie.json',
    webpUrl: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f338/512.webp',
    direction: 'fall',
    fallbackSymbol: '🌸',
  },
  MANGO_LEAVES: {
    lottieUrl: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f343/lottie.json',
    webpUrl: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f343/512.webp',
    direction: 'fall',
    fallbackSymbol: '🍃',
  },
  TRICOLOUR_RIBBONS: {
    lottieUrl: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f386/lottie.json',
    webpUrl: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f386/512.webp',
    direction: 'float',
    fallbackSymbol: '🎆',
  },
  CUSTOM_ASSET: {
    lottieUrl: 'https://fonts.gstatic.com/s/e/notoemoji/latest/2728/lottie.json',
    webpUrl: 'https://fonts.gstatic.com/s/e/notoemoji/latest/2728/512.webp',
    direction: 'float',
    fallbackSymbol: '✦',
  },
};

const lottieJsonCache = new Map<string, Promise<unknown | null>>();

function fetchCachedLottieJson(url: string): Promise<unknown | null> {
  const cached = lottieJsonCache.get(url);
  if (cached) return cached;
  const pending = fetch(url)
    .then((res) => (res.ok ? res.json() : null))
    .catch(() => null);
  lottieJsonCache.set(url, pending);
  return pending;
}

let keyframesInjected = false;
function ensureKeyframes() {
  if (keyframesInjected || typeof document === 'undefined') return;
  if (document.getElementById('vmotiv-festival-keyframes')) {
    keyframesInjected = true;
    return;
  }
  const style = document.createElement('style');
  style.id = 'vmotiv-festival-keyframes';
  style.textContent = `
    @keyframes vmotivFestFall {
      0% { transform: translate3d(0, -32px, 0) rotate(-10deg); opacity: 0; }
      12% { opacity: 0.92; }
      50% { transform: translate3d(14px, 280px, 0) rotate(12deg); opacity: 0.92; }
      88% { opacity: 0.92; }
      100% { transform: translate3d(-10px, 585px, 0) rotate(-8deg); opacity: 0; }
    }
    @keyframes vmotivFestRise {
      0% { transform: translate3d(0, 560px, 0) scale(0.85); opacity: 0; }
      15% { opacity: 0.95; }
      55% { transform: translate3d(-12px, 290px, 0) scale(1.04); opacity: 0.95; }
      88% { opacity: 0.9; }
      100% { transform: translate3d(10px, 20px, 0) scale(0.9); opacity: 0; }
    }
    @keyframes vmotivFestFloat {
      0% { transform: translate3d(0, 0px, 0) scale(0.92); opacity: 0.65; }
      50% { transform: translate3d(8px, -18px, 0) scale(1.08); opacity: 1; }
      100% { transform: translate3d(0, 0px, 0) scale(0.92); opacity: 0.65; }
    }
    @keyframes vmotivFestBulb {
      0%, 100% { opacity: 0.55; transform: scale(0.9); }
      50% { opacity: 1; transform: scale(1.15); }
    }
  `;
  document.head.appendChild(style);
  keyframesInjected = true;
}

export function LottieEffectBadge({
  effect,
  customAssetUrl,
  size = 28,
}: {
  effect: FestivalAnimationEffect;
  customAssetUrl?: string | null;
  size?: number;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [fallbackMode, setFallbackMode] = useState<'lottie' | 'webp' | 'symbol'>('lottie');
  const meta = FESTIVAL_LOTTIE_ASSETS[effect] ?? FESTIVAL_LOTTIE_ASSETS.STARS;

  useEffect(() => {
    if (effect === 'CUSTOM_ASSET' && customAssetUrl) return;
    let alive = true;
    let anim: AnimationItem | null = null;
    setFallbackMode('lottie');

    void fetchCachedLottieJson(meta.lottieUrl).then((data) => {
      if (!alive) return;
      if (!data || !hostRef.current) {
        setFallbackMode('webp');
        return;
      }
      try {
        hostRef.current.innerHTML = '';
        anim = lottie.loadAnimation({
          container: hostRef.current,
          renderer: 'svg',
          loop: true,
          autoplay: true,
          animationData: data,
        });
      } catch {
        setFallbackMode('webp');
      }
    });

    return () => {
      alive = false;
      anim?.destroy();
    };
  }, [effect, customAssetUrl, meta.lottieUrl]);

  if (effect === 'CUSTOM_ASSET' && customAssetUrl) {
    return (
      <img
        src={customAssetUrl}
        alt=""
        style={{ width: size, height: size, objectFit: 'contain', borderRadius: 6 }}
      />
    );
  }

  if (fallbackMode === 'webp') {
    return (
      <img
        src={meta.webpUrl}
        alt=""
        style={{ width: size, height: size, objectFit: 'contain' }}
        onError={() => setFallbackMode('symbol')}
      />
    );
  }

  if (fallbackMode === 'symbol') {
    return (
      <span style={{ fontSize: Math.round(size * 0.72), lineHeight: 1 }}>{meta.fallbackSymbol}</span>
    );
  }

  return <div ref={hostRef} style={{ width: size, height: size }} aria-hidden="true" />;
}

export function FestivalEffectsLayer({
  enabled,
  effects,
  speed,
  density,
  accentColor,
  secondaryColor,
  customAssetUrl,
}: {
  enabled: boolean;
  effects: FestivalAnimationEffect[];
  speed: 'SLOW' | 'NORMAL' | 'LIVELY';
  density: 'LOW' | 'MEDIUM' | 'HIGH';
  accentColor: string;
  secondaryColor: string;
  customAssetUrl?: string | null;
}) {
  const instanceId = useId();

  useEffect(() => {
    ensureKeyframes();
  }, []);

  const particleCount = density === 'HIGH' ? 14 : density === 'MEDIUM' ? 9 : 5;
  const baseSeconds = speed === 'LIVELY' ? 4.8 : speed === 'NORMAL' ? 7.2 : 10.5;
  const nonLightEffects = useMemo<FestivalAnimationEffect[]>(() => {
    const base = effects.filter((e) => e !== 'LIGHTS');
    const resolved = base.length > 0 ? base : effects;
    if (customAssetUrl && !resolved.includes('CUSTOM_ASSET')) {
      return [...resolved, 'CUSTOM_ASSET'];
    }
    return resolved;
  }, [effects, customAssetUrl]);

  const particles = useMemo(() => {
    if (!enabled || nonLightEffects.length === 0) return [];
    return Array.from({ length: particleCount }, (_, idx) => {
      const effect = nonLightEffects[idx % nonLightEffects.length]!;
      const meta = FESTIVAL_LOTTIE_ASSETS[effect] ?? FESTIVAL_LOTTIE_ASSETS.STARS;
      const leftPct = 4 + ((idx * 19 + 7) % 86);
      const topPct = 12 + ((idx * 23 + 11) % 72);
      const dur = (baseSeconds + (idx % 3) * 1.1).toFixed(2);
      const delay = (-((idx * 0.85) % Number(dur))).toFixed(2);
      const size = effect === 'STARS' || effect === 'GLOW_PARTICLES' ? 24 : 30;
      return { idx, effect, meta, leftPct, topPct, dur, delay, size };
    });
  }, [enabled, nonLightEffects, particleCount, baseSeconds]);

  if (!enabled || effects.length === 0) return null;

  const hasLights = effects.includes('LIGHTS');

  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden" aria-hidden="true">
      {hasLights && (
        <div className="absolute inset-x-3 top-1 flex items-center justify-between">
          {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((bulbIdx) => (
            <span
              key={`${instanceId}-bulb-${bulbIdx}`}
              className="h-2.5 w-2.5 rounded-full"
              style={{
                backgroundColor: bulbIdx % 2 === 0 ? accentColor : secondaryColor,
                boxShadow: `0 0 8px ${bulbIdx % 2 === 0 ? accentColor : secondaryColor}`,
                animation: `vmotivFestBulb 1.6s ease-in-out ${(bulbIdx * 0.18).toFixed(2)}s infinite`,
              }}
            />
          ))}
        </div>
      )}

      {particles.map((p) => {
        const animName =
          p.meta.direction === 'fall'
            ? 'vmotivFestFall'
            : p.meta.direction === 'rise'
            ? 'vmotivFestRise'
            : 'vmotivFestFloat';
        return (
          <div
            key={`${instanceId}-${p.idx}-${p.effect}`}
            className="absolute"
            style={{
              left: `${p.leftPct}%`,
              top: p.meta.direction === 'float' ? `${p.topPct}%` : '0px',
              animation: `${animName} ${p.dur}s linear ${p.delay}s infinite`,
              willChange: 'transform, opacity',
            }}
          >
            <LottieEffectBadge effect={p.effect} customAssetUrl={customAssetUrl} size={p.size} />
          </div>
        );
      })}
    </div>
  );
}
