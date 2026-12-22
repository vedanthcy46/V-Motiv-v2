import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, AppState, Easing, Image, StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import {
  durationForSpeed,
  particleCountForDensity,
  type FestivalAnimationEffect,
} from '../../services/festival-state';

interface FestivalAnimationsProps {
  enabled: boolean;
  effects: FestivalAnimationEffect[];
  speed: 'SLOW' | 'NORMAL' | 'LIVELY';
  density: 'LOW' | 'MEDIUM' | 'HIGH';
  accentColor: string;
  secondaryColor: string;
  customAssetUrl?: string | null;
}

const MOBILE_NOTO_WEBP: Record<FestivalAnimationEffect, string> = {
  SNOWFLAKES: 'https://fonts.gstatic.com/s/e/notoemoji/latest/2744/512.webp',
  GIFT_BOXES: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f381/512.webp',
  STARS: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f31f/512.webp',
  DIYAS: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1fa94/512.webp',
  GLOW_PARTICLES: 'https://fonts.gstatic.com/s/e/notoemoji/latest/2728/512.webp',
  LIGHTS: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f4a1/512.webp',
  CONFETTI: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f38a/512.webp',
  FLOWERS: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f338/512.webp',
  MANGO_LEAVES: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f343/512.webp',
  TRICOLOUR_RIBBONS: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f386/512.webp',
  CUSTOM_ASSET: 'https://fonts.gstatic.com/s/e/notoemoji/latest/2728/512.webp',
};

function ParticleGraphic({
  effect,
  index,
  accentColor,
  secondaryColor,
  customAssetUrl,
  assetBroken,
  onAssetError,
}: {
  effect: FestivalAnimationEffect;
  index: number;
  accentColor: string;
  secondaryColor: string;
  customAssetUrl?: string | null;
  assetBroken: boolean;
  onAssetError: () => void;
}) {
  const [notoBroken, setNotoBroken] = useState(false);

  if (effect === 'CUSTOM_ASSET' && customAssetUrl && !assetBroken) {
    return (
      <Image
        source={{ uri: customAssetUrl }}
        style={{ width: 30, height: 30 }}
        resizeMode="contain"
        onError={onAssetError}
      />
    );
  }

  const notoUrl = MOBILE_NOTO_WEBP[effect];
  if (notoUrl && !notoBroken) {
    return (
      <Image
        source={{ uri: notoUrl }}
        style={{ width: effect === 'STARS' || effect === 'GLOW_PARTICLES' ? 24 : 28, height: effect === 'STARS' || effect === 'GLOW_PARTICLES' ? 24 : 28 }}
        resizeMode="contain"
        onError={() => setNotoBroken(true)}
      />
    );
  }

  switch (effect) {
    case 'SNOWFLAKES':
      return (
        <Svg width={20} height={20} viewBox="0 0 24 24">
          <Path
            d="M12 2v20M2 12h20M4.9 4.9l14.2 14.2M19.1 4.9 4.9 19.1"
            stroke="#38BDF8"
            strokeWidth={2.2}
            strokeLinecap="round"
          />
          <Circle cx={12} cy={12} r={2.8} fill={accentColor} />
        </Svg>
      );
    case 'GIFT_BOXES':
      return (
        <Svg width={20} height={20} viewBox="0 0 24 24">
          <Rect x={3} y={9} width={18} height={12} rx={2.5} fill={secondaryColor} />
          <Rect x={2} y={6} width={20} height={4} rx={1.5} fill={accentColor} />
          <Rect x={10.8} y={6} width={2.4} height={15} fill="#FFFFFF" />
          <Path d="M12 6c-2.5 0-4-1.5-3.2-2.8C9.6 2 11.4 3.6 12 6Zm0 0c2.5 0 4-1.5 3.2-2.8C14.4 2 12.6 3.6 12 6Z" fill={accentColor} />
        </Svg>
      );
    case 'DIYAS':
      return (
        <Svg width={20} height={20} viewBox="0 0 24 24">
          <Path d="M12 2c1.8 2.4 2.5 4.2 2.5 5.4A2.5 2.5 0 0 1 9.5 7.4C9.5 6.2 10.2 4.4 12 2Z" fill="#F7B503" />
          <Path d="M4 13c0 4.2 3.6 7 8 7s8-2.8 8-7H4Z" fill={secondaryColor} />
          <Path d="M6 13h12l-1.5 2.5h-9L6 13Z" fill={accentColor} />
        </Svg>
      );
    case 'CONFETTI': {
      const colors = ['#F7B503', '#EF4444', '#22C55E', '#38BDF8', '#A855F7'];
      const fill = colors[index % colors.length]!;
      return (
        <Svg width={14} height={14} viewBox="0 0 16 16">
          <Rect x={2} y={4} width={12} height={6} rx={2} fill={fill} />
        </Svg>
      );
    }
    case 'FLOWERS':
      return (
        <Svg width={18} height={18} viewBox="0 0 24 24">
          <G fill={index % 2 === 0 ? accentColor : secondaryColor}>
            <Circle cx={12} cy={6} r={3.2} />
            <Circle cx={17.5} cy={10} r={3.2} />
            <Circle cx={15.5} cy={16.5} r={3.2} />
            <Circle cx={8.5} cy={16.5} r={3.2} />
            <Circle cx={6.5} cy={10} r={3.2} />
          </G>
          <Circle cx={12} cy={11.5} r={3} fill="#FFFFFF" />
        </Svg>
      );
    case 'MANGO_LEAVES':
      return (
        <Svg width={18} height={22} viewBox="0 0 24 24">
          <Path d="M12 2C7 7 6 13 12 22c6-9 5-15 0-20Z" fill="#15803D" />
          <Path d="M12 4v16" stroke="#BBF7D0" strokeWidth={1.3} />
        </Svg>
      );
    case 'TRICOLOUR_RIBBONS': {
      const shades = ['#FF9933', '#FFFFFF', '#138808'];
      return (
        <Svg width={16} height={16} viewBox="0 0 20 20">
          <Path d="M3 5c5-3 9 3 14 0v6c-5 3-9-3-14 0V5Z" fill={shades[index % 3]!} />
        </Svg>
      );
    }
    case 'GLOW_PARTICLES':
    case 'LIGHTS':
      return (
        <Svg width={14} height={14} viewBox="0 0 16 16">
          <Circle cx={8} cy={8} r={5.5} fill={accentColor} opacity={0.8} />
          <Circle cx={8} cy={8} r={2.5} fill="#FFFFFF" opacity={0.95} />
        </Svg>
      );
    case 'STARS':
    default:
      return (
        <Svg width={18} height={18} viewBox="0 0 24 24">
          <Path
            d="M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4L12 2Z"
            fill={index % 2 === 0 ? accentColor : '#F59E0B'}
          />
        </Svg>
      );
  }
}

export function FestivalAnimations({
  enabled,
  effects,
  speed,
  density,
  accentColor,
  secondaryColor,
  customAssetUrl,
}: FestivalAnimationsProps) {
  const reducedMotion = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const [assetBroken, setAssetBroken] = useState(false);

  useEffect(() => {
    setAssetBroken(false);
  }, [customAssetUrl]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      setAppActive(nextState === 'active');
    });
    return () => sub.remove();
  }, []);

  const effectiveEffects = useMemo<FestivalAnimationEffect[]>(() => {
    if (customAssetUrl && !assetBroken && !effects.includes('CUSTOM_ASSET')) {
      return [...effects, 'CUSTOM_ASSET'];
    }
    return effects;
  }, [effects, customAssetUrl, assetBroken]);

  const shouldRun = enabled && appActive && reducedMotion === false && effectiveEffects.length > 0;
  const count = particleCountForDensity(density);
  const baseDuration = durationForSpeed(speed);

  const particles = useMemo(() => {
    return Array.from({ length: count }, (_, idx) => {
      const effect = effectiveEffects[idx % effectiveEffects.length]!;
      const xFrac = ((idx * 37 + 11) % 88 + 6) / 100;
      const delay = (idx * 550) % Math.max(1800, baseDuration);
      const duration = baseDuration + (idx % 3) * 900;
      return { id: idx, effect, x: width * xFrac, delay, duration };
    });
  }, [count, effectiveEffects, width, baseDuration]);

  if (!shouldRun) return null;

  const hasLights = effects.includes('LIGHTS');

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {hasLights ? (
        <View style={styles.lightsStrip}>
          {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
            <View
              key={idx}
              style={[
                styles.lightBulb,
                { backgroundColor: idx % 2 === 0 ? accentColor : secondaryColor },
              ]}
            />
          ))}
        </View>
      ) : null}

      {particles.map((p) => (
        <FallingParticle
          key={`${p.id}-${p.effect}`}
          startX={p.x}
          screenHeight={height}
          delay={p.delay}
          duration={p.duration}
          effect={p.effect}
          index={p.id}
          accentColor={accentColor}
          secondaryColor={secondaryColor}
          customAssetUrl={customAssetUrl}
          assetBroken={assetBroken}
          onAssetError={() => setAssetBroken(true)}
        />
      ))}
    </View>
  );
}

function FallingParticle({
  startX,
  screenHeight,
  delay,
  duration,
  effect,
  index,
  accentColor,
  secondaryColor,
  customAssetUrl,
  assetBroken,
  onAssetError,
}: {
  startX: number;
  screenHeight: number;
  delay: number;
  duration: number;
  effect: FestivalAnimationEffect;
  index: number;
  accentColor: string;
  secondaryColor: string;
  customAssetUrl?: string | null;
  assetBroken: boolean;
  onAssetError: () => void;
}) {
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let cancelled = false;
    let loop: Animated.CompositeAnimation | null = null;
    const timer = setTimeout(() => {
      if (cancelled) return;
      progress.setValue(0);
      loop = Animated.loop(
        Animated.timing(progress, {
          toValue: 1,
          duration,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
      );
      loop.start();
    }, delay);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      loop?.stop();
    };
  }, [delay, duration, progress]);

  // Diyas float gently upward; other particles drift downward subtly.
  const isRising = effect === 'DIYAS' || effect === 'GLOW_PARTICLES';
  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: isRising ? [screenHeight * 0.85, screenHeight * 0.15] : [-24, screenHeight * 0.85],
  });
  const translateX = progress.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [0, index % 2 === 0 ? 14 : -14, 0],
  });
  const opacity = progress.interpolate({
    inputRange: [0, 0.15, 0.85, 1],
    outputRange: [0, 0.72, 0.72, 0],
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.particle,
        {
          left: startX,
          opacity,
          transform: [{ translateY }, { translateX }],
        },
      ]}
    >
      <ParticleGraphic
        effect={effect}
        index={index}
        accentColor={accentColor}
        secondaryColor={secondaryColor}
        customAssetUrl={customAssetUrl}
        assetBroken={assetBroken}
        onAssetError={onAssetError}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  particle: {
    position: 'absolute',
    top: 0,
  },
  lightsStrip: {
    position: 'absolute',
    top: 4,
    left: 20,
    right: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    opacity: 0.75,
  },
  lightBulb: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
});
