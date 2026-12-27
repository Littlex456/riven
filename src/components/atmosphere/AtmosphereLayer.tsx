import { useEffect, useMemo, useState } from 'react';
import { useTheme } from '../../app/providers/ThemeProvider';
import { getBackgroundById } from '../../constants/atmospheres';
import { cn } from '../../lib/utilities/cn';
import type { ChatAtmosphereConfig } from '../../types/atmosphere';

const PARTICLE_POINTS = [
  { left: '12%', top: '20%', size: 6, delay: '0s' },
  { left: '78%', top: '16%', size: 5, delay: '1.8s' },
  { left: '34%', top: '62%', size: 7, delay: '3.2s' },
  { left: '66%', top: '74%', size: 4, delay: '0.9s' },
  { left: '86%', top: '48%', size: 6, delay: '2.4s' },
  { left: '22%', top: '82%', size: 5, delay: '4.1s' },
];

export function AtmosphereLayer({
  config,
  reduceAnimations = false,
  className = '',
}: {
  config: ChatAtmosphereConfig;
  reduceAnimations?: boolean;
  className?: string;
}) {
  const { resolvedTheme } = useTheme();
  const [imageFailed, setImageFailed] = useState(false);
  const [docHidden, setDocHidden] = useState(
    () => typeof document !== 'undefined' && document.visibilityState === 'hidden'
  );
  const [reducedMotion, setReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    setImageFailed(false);
  }, [config.backgroundImageUrl]);

  useEffect(() => {
    const onVisibility = () => setDocHidden(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', onVisibility);
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onMq = () => setReducedMotion(Boolean(mq?.matches));
    mq?.addEventListener?.('change', onMq);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      mq?.removeEventListener?.('change', onMq);
    };
  }, []);

  const lowPerfDevice = useMemo(() => {
    if (typeof navigator === 'undefined') return false;
    const cores = navigator.hardwareConcurrency;
    return typeof cores === 'number' && cores > 0 && cores <= 2;
  }, []);

  const allowMotion = !reduceAnimations && !reducedMotion && !docHidden && !lowPerfDevice;
  const bgDef = getBackgroundById(config.backgroundId);
  const isCustomUpload =
    config.backgroundId === 'custom_upload' && Boolean(config.backgroundImageUrl) && !imageFailed;

  const baseBackground = useMemo(() => {
    if (config.backgroundColor) return config.backgroundColor;
    if (bgDef) return resolvedTheme === 'dark' ? bgDef.darkStyle : bgDef.lightStyle;
    return 'var(--riven-bg-canvas)';
  }, [bgDef, config.backgroundColor, resolvedTheme]);

  const patternBg = useMemo(() => {
    const p = bgDef?.pattern;
    const stroke = resolvedTheme === 'dark' ? 'rgba(255,255,255,0.045)' : 'rgba(20,23,21,0.045)';
    if (p === 'dots') {
      return {
        backgroundImage: `radial-gradient(${stroke} 1px, transparent 1px)`,
        backgroundSize: '20px 20px',
      };
    }
    if (p === 'grid') {
      return {
        backgroundImage: `linear-gradient(${stroke} 1px, transparent 1px), linear-gradient(90deg, ${stroke} 1px, transparent 1px)`,
        backgroundSize: '28px 28px',
      };
    }
    if (p === 'waves') {
      return {
        backgroundImage: `radial-gradient(ellipse 80% 45% at 50% 0%, ${stroke}, transparent), radial-gradient(ellipse 65% 40% at 85% 100%, ${stroke}, transparent)`,
      };
    }
    if (p === 'orbs') {
      return {
        backgroundImage: `radial-gradient(circle at 22% 28%, ${stroke}, transparent 42%), radial-gradient(circle at 76% 72%, ${stroke}, transparent 40%)`,
      };
    }
    if (p === 'grain') {
      return {
        backgroundImage: `repeating-radial-gradient(circle at 0 0, ${stroke} 0, transparent 2px)`,
        backgroundSize: '12px 12px',
        opacity: 0.65,
      };
    }
    return null;
  }, [bgDef?.pattern, resolvedTheme]);

  const accentTint = config.accentColor || (resolvedTheme === 'dark' ? '#34c79b' : '#0f6b5c');

  return (
    <div
      aria-hidden="true"
      className={cn(
        'pointer-events-none select-none overflow-hidden absolute inset-0 z-0',
        !allowMotion && 'riven-atm-paused',
        className
      )}
    >
      {/* Base solid or gradient layer */}
      <div
        className={cn(
          'absolute inset-0 transition-[background] duration-300',
          allowMotion && (config.animatedBg || config.ambientEffect === 'drift') && 'riven-atm-drift'
        )}
        style={{ background: baseBackground }}
      />

      {/* Built-in low-contrast geometric / organic pattern */}
      {!isCustomUpload && patternBg && (
        <div className="absolute inset-0" style={patternBg} />
      )}

      {/* Private custom uploaded image with focal crop, zoom, blur, and graceful fallback */}
      {isCustomUpload && (
        <>
          <img
            src={config.backgroundImageUrl}
            alt=""
            loading="lazy"
            onError={() => setImageFailed(true)}
            className="absolute inset-0 size-full object-cover transition-transform duration-200"
            style={{
              objectPosition: `${config.backgroundCrop.x}% ${config.backgroundCrop.y}%`,
              transform: `scale(${config.backgroundCrop.zoom})`,
              filter:
                config.backgroundCrop.blur > 0
                  ? `blur(${config.backgroundCrop.blur}px)`
                  : undefined,
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              backgroundColor:
                resolvedTheme === 'dark'
                  ? `rgba(8, 10, 9, ${config.backgroundCrop.dim})`
                  : `rgba(247, 247, 245, ${config.backgroundCrop.dim * 0.85})`,
            }}
          />
        </>
      )}

      {/* Restrained depth vignette */}
      {config.ambientEffect === 'depth' && (
        <div
          className="absolute inset-0"
          style={{
            background:
              resolvedTheme === 'dark'
                ? 'radial-gradient(circle at 50% 45%, transparent 45%, rgba(0,0,0,0.34) 100%)'
                : 'radial-gradient(circle at 50% 45%, transparent 50%, rgba(20,23,21,0.08) 100%)',
          }}
        />
      )}

      {/* Gentle diagonal light sweep */}
      {config.ambientEffect === 'light_sweep' && allowMotion && (
        <div
          className="absolute -inset-y-24 left-0 w-1/2 riven-atm-sweep"
          style={{
            background: `linear-gradient(90deg, transparent, ${accentTint}1a, transparent)`,
          }}
        />
      )}

      {/* Soft floating particles (lightweight CSS, low count) */}
      {config.ambientEffect === 'particles' && allowMotion && (
        <div className="absolute inset-0">
          {PARTICLE_POINTS.map((pt, idx) => (
            <span
              key={idx}
              className="absolute rounded-full riven-atm-particle"
              style={{
                left: pt.left,
                top: pt.top,
                width: `${pt.size}px`,
                height: `${pt.size}px`,
                backgroundColor: accentTint,
                animationDelay: pt.delay,
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
