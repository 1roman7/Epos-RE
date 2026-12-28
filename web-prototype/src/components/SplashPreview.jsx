import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IconClose } from './Icons';

const DEFAULT_SPLASH_CONFIG = {
  schema: 1,
  version: 1,
  mode: 'native',
  bgColor: '#000424',
  bgImage: 'splash/winter-bg.webp',
  bgGravity: 'bottom',
  logoImage: 'splash/bear-body.webp',
  logoWidthFraction: 0.295,
  logoMinWidthDp: 112,
  logoMaxWidthDp: 152,
  logoTopFraction: 0.285,
  logoGapTitleDp: 18,
  titleImage: 'splash/wordmark.webp',
  titleImageWidthFraction: 0.288,
  titleImageMinWidthDp: 108,
  titleImageMaxWidthDp: 148,
  title: 'ЭПОС',
  titleColor: '#FFFFFF',
  titleSizeSp: 32,
  titleLetterSpacing: 0.08,
  subtitle: '',
  subtitleColor: '#A8C7FA',
  subtitleSizeSp: 13.5,
  wifi: {
    enabled: true,
    layers: [
      'splash/wifi-arc-1.webp',
      'splash/wifi-arc-2.webp',
      'splash/wifi-arc-3.webp',
    ],
    cycleMs: 1600,
    glowColor: '#00E5C8',
  },
  snow: {
    enabled: true,
    count: 58,
    minRadiusDp: 0.7,
    maxRadiusDp: 2.3,
    speed: 1.0,
    drift: 1.0,
    opacity: 0.75,
    color: '#FFFFFF',
  },
  minDisplayMs: 1550,
  maxHoldMs: 4500,
  exit: {
    durationMs: 520,
    scaleTo: 1.045,
  },
};

function assetUrl(rel) {
  if (!rel) return '';
  if (rel.startsWith('/') || rel.startsWith('http://') || rel.startsWith('https://') || rel.startsWith('data:')) {
    return rel;
  }
  return `/${rel}`;
}

function smoothStep(x) {
  const c = Math.max(0, Math.min(1, x));
  return c * c * (3 - 2 * c);
}

function computeWifiArcAlpha(phaseRaw, index) {
  const t = ((phaseRaw % 1) + 1) % 1;
  const startIn = index === 0 ? 0.03 : index === 1 ? 0.19 : 0.35;
  const endIn = startIn + 0.16;
  const startOut = 0.74 + index * 0.02;
  const endOut = startOut + 0.16;
  if (t < startIn) return 0;
  if (t < endIn) return smoothStep((t - startIn) / (endIn - startIn));
  if (t < startOut) return 1;
  if (t < endOut) return 1 - smoothStep((t - startOut) / (endOut - startOut));
  return 0;
}

function createSeededRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function mergeConfig(raw) {
  if (!raw || typeof raw !== 'object') return DEFAULT_SPLASH_CONFIG;
  return {
    ...DEFAULT_SPLASH_CONFIG,
    ...raw,
    wifi: {
      ...DEFAULT_SPLASH_CONFIG.wifi,
      ...(raw.wifi && typeof raw.wifi === 'object' ? raw.wifi : {}),
    },
    snow: {
      ...DEFAULT_SPLASH_CONFIG.snow,
      ...(raw.snow && typeof raw.snow === 'object' ? raw.snow : {}),
    },
    exit: {
      ...DEFAULT_SPLASH_CONFIG.exit,
      ...(raw.exit && typeof raw.exit === 'object' ? raw.exit : {}),
    },
  };
}

export default function SplashPreview({ onClose }) {
  const [config, setConfig] = useState(() => {
    try {
      const b = typeof window !== 'undefined' ? window.EposNative : null;
      if (b && typeof b.getSplashConfigJson === 'function') {
        const parsed = JSON.parse(b.getSplashConfigJson());
        if (parsed && typeof parsed === 'object') return mergeConfig(parsed);
      }
    } catch (_) {}
    return DEFAULT_SPLASH_CONFIG;
  });
  const [exiting, setExiting] = useState(false);
  const canvasRef = useRef(null);
  const rootRef = useRef(null);
  const wifiGlowRef = useRef(null);
  const wifiLayerRefs = useRef([]);
  const closeTimerRef = useRef(null);
  const exitingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const exitDur = Math.max(180, Math.min(1200, Number(config.exit?.durationMs) || 520));
  const exitDurRef = useRef(exitDur);
  exitDurRef.current = exitDur;

  // Sync live splash/splash.json from Hot-UI / web bundle
  useEffect(() => {
    let cancelled = false;
    fetch('/splash/splash.json', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!cancelled && json && typeof json === 'object') {
          setConfig(mergeConfig(json));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Optional debug phase override via ?splashPhase=0.6 for crisp visual verification
  const forcedPhase = useMemo(() => {
    try {
      const p = new URLSearchParams(window.location.search || '').get('splashPhase');
      if (p !== null && p !== '') {
        const n = Number(p);
        if (Number.isFinite(n)) return Math.max(0, Math.min(1, n));
      }
    } catch (_) {}
    return null;
  }, []);

  // Smooth falling snow + 1->2->3 Wi-Fi arc loop (identical timing to Android SplashOverlayView.kt)
  useEffect(() => {
    const canvas = canvasRef.current;
    const host = rootRef.current;
    if (!canvas || !host) return undefined;

    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    const snowCfg = config.snow || DEFAULT_SPLASH_CONFIG.snow;
    const wifiCfg = config.wifi || DEFAULT_SPLASH_CONFIG.wifi;
    const layerCount = wifiCfg.enabled ? (wifiCfg.layers || []).length : 0;
    const applyWifiPhase = (phase) => {
      let firstAlpha = 0;
      let lastAlpha = 0;
      for (let idx = 0; idx < layerCount; idx += 1) {
        const alpha = computeWifiArcAlpha(phase, idx);
        if (idx === 0) firstAlpha = alpha;
        if (idx === layerCount - 1) lastAlpha = alpha;
        const el = wifiLayerRefs.current[idx];
        if (el) el.style.opacity = String(alpha);
      }
      const glow = Math.max(0, Math.min(1, firstAlpha * 0.45 + lastAlpha * 0.55));
      if (wifiGlowRef.current) {
        wifiGlowRef.current.style.opacity = String(glow);
      }
    };
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const rng = createSeededRng(20261226);
    const count = snowCfg.enabled ? Math.max(0, Math.min(140, Number(snowCfg.count) || 0)) : 0;
    const minR = Number(snowCfg.minRadiusDp) || 0.8;
    const maxR = Math.max(minR + 0.2, Number(snowCfg.maxRadiusDp) || 2.7);
    const speedMult = Number(snowCfg.speed) || 1.0;
    const driftMult = Number(snowCfg.drift) || 1.0;
    const baseOpacity = Number(snowCfg.opacity) || 0.82;
    const flakes = Array.from({ length: count }, () => {
      const depth = rng();
      const r = minR + (maxR - minR) * (depth * depth * 0.72 + depth * 0.28);
      return {
        x: rng(),
        y: rng(),
        r,
        speedY: (0.032 + depth * 0.088) * speedMult,
        driftAmp: (4 + depth * 12) * driftMult,
        driftFreq: 0.55 + rng() * 0.95,
        phase: rng() * Math.PI * 2,
        alpha: Math.max(0.08, Math.min(1, (0.28 + depth * 0.62) * baseOpacity)),
        isSoft: depth > 0.62,
      };
    });

    const drawSnow = (elapsed) => {
      const rect = host.getBoundingClientRect();
      const w = rect.width;
      const h = rect.height;
      ctx.clearRect(0, 0, w, h);
      if (!snowCfg.enabled || flakes.length === 0) return;

      for (let i = 0; i < flakes.length; i += 1) {
        const f = flakes[i];
        const sx = f.x * w + Math.sin(elapsed * f.driftFreq + f.phase) * f.driftAmp;
        const sy = f.y * h;
        const outerR = f.isSoft ? f.r * 2.4 : f.r * 1.45;
        const grad = ctx.createRadialGradient(sx, sy, 0, sx, sy, outerR);
        grad.addColorStop(0, `rgba(255, 255, 255, ${f.alpha.toFixed(3)})`);
        grad.addColorStop(0.38, `rgba(232, 242, 255, ${(f.alpha * 0.55).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(220, 236, 255, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(sx, sy, outerR, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    let currentElapsed = 0;
    const resize = () => {
      const rect = host.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawSnow(currentElapsed);
    };

    if (forcedPhase !== null) {
      currentElapsed = forcedPhase * 4.0;
      for (let i = 0; i < flakes.length; i += 1) {
        flakes[i].y = (flakes[i].y + flakes[i].speedY * currentElapsed) % 1.0;
      }
      applyWifiPhase(forcedPhase);
      resize();
      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
      if (ro) ro.observe(host);
      return () => {
        if (ro) ro.disconnect();
      };
    }

    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    if (ro) ro.observe(host);

    if (reduced) {
      applyWifiPhase(0.62);
      drawSnow(0);
      return () => {
        if (ro) ro.disconnect();
      };
    }

    const cycleSec = Math.max(0.65, (Number(wifiCfg.cycleMs) || 1600) / 1000);
    let lastTs = performance.now();
    let elapsed = 0;
    let rafId = 0;
    applyWifiPhase(0);

    const tick = (now) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      elapsed += dt;
      currentElapsed = elapsed;
      applyWifiPhase((elapsed % cycleSec) / cycleSec);

      for (let i = 0; i < flakes.length; i += 1) {
        const f = flakes[i];
        f.y += f.speedY * dt;
        if (f.y > 1.04) {
          f.y = -0.04;
          f.x = (f.x + 0.37) % 1;
        }
      }
      drawSnow(elapsed);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      if (ro) ro.disconnect();
    };
  }, [config.snow, config.wifi, forcedPhase]);

  const handleClose = useCallback(() => {
    if (exitingRef.current) return;
    exitingRef.current = true;
    setExiting(true);
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      if (onCloseRef.current) onCloseRef.current();
    }, exitDurRef.current);
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [handleClose]);

  useEffect(() => () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const wifiLayers = config.wifi?.enabled ? config.wifi.layers || [] : [];
  wifiLayerRefs.current.length = wifiLayers.length;
  const initialPhase = forcedPhase !== null ? forcedPhase : 0;
  const initialArcAlphas = wifiLayers.map((_, idx) => computeWifiArcAlpha(initialPhase, idx));
  const initialGlowStrength = Math.max(
    0,
    Math.min(1, (initialArcAlphas[0] || 0) * 0.45 + (initialArcAlphas[initialArcAlphas.length - 1] || 0) * 0.55)
  );
  const exitScale = Math.max(0.95, Math.min(1.15, Number(config.exit?.scaleTo) || 1.045));
  const logoPct = Math.round((Number(config.logoWidthFraction) || 0.295) * 1000) / 10;
  const titlePct = Math.round((Number(config.titleImageWidthFraction) || 0.288) * 1000) / 10;
  const topPct = Math.round((Number(config.logoTopFraction) || 0.285) * 1000) / 10;

  return (
    <section
      ref={rootRef}
      className={`splash-winter-overlay ${exiting ? 'is-exiting' : ''}`}
      style={{
        backgroundColor: config.bgColor || '#000424',
        transition: exiting
          ? `opacity ${exitDur}ms cubic-bezier(0.22, 1, 0.36, 1), transform ${exitDur}ms cubic-bezier(0.22, 1, 0.36, 1)`
          : undefined,
        transform: exiting ? `scale(${exitScale})` : 'scale(1)',
        opacity: exiting ? 0 : 1,
      }}
      aria-label="Экран загрузки ЭПОС"
    >
      {/* Full-bleed bottom-anchored snowy twilight river backdrop */}
      {config.bgImage && (
        <img
          src={assetUrl(config.bgImage)}
          alt=""
          className="splash-winter-bg"
          style={{
            objectPosition:
              config.bgGravity === 'top'
                ? 'center top'
                : config.bgGravity === 'center'
                ? 'center center'
                : 'center bottom',
          }}
          draggable={false}
        />
      )}

      {/* Smooth falling parallax snow canvas */}
      <canvas ref={canvasRef} className="splash-winter-snow" aria-hidden="true" />

      {/* Centered exact bear + laptop + sequential 1->2->3 turquoise Wi-Fi arcs + ЭПОС */}
      <div
        className="splash-winter-center"
        style={{
          top: `${topPct}%`,
        }}
      >
        <div
          className="splash-winter-bear-stage"
          style={{
            width: `clamp(${config.logoMinWidthDp || 112}px, ${logoPct}%, ${config.logoMaxWidthDp || 152}px)`,
          }}
        >
          {/* Soft turquoise glow pulsing behind the Wi-Fi waves */}
          <div
            ref={wifiGlowRef}
            className="splash-winter-wifi-glow"
            style={{
              opacity: initialGlowStrength,
            }}
            aria-hidden="true"
          />

          {/* Exact extracted gradient bear + white laptop */}
          {config.logoImage && (
            <img
              src={assetUrl(config.logoImage)}
              alt="ЭПОС"
              className="splash-winter-bear-img"
              draggable={false}
            />
          )}

          {/* Sequential 1 -> 2 -> 3 glowing turquoise Wi-Fi arcs */}
          {wifiLayers.map((src, idx) => (
            <img
              key={src}
              ref={(el) => {
                wifiLayerRefs.current[idx] = el;
              }}
              src={assetUrl(src)}
              alt=""
              className="splash-winter-wifi-layer"
              style={{ opacity: initialArcAlphas[idx] }}
              draggable={false}
              aria-hidden="true"
            />
          ))}
        </div>

        {/* Exact ЭПОС wordmark (image or live text fallback for future remote edits) */}
        {config.titleImage ? (
          <img
            src={assetUrl(config.titleImage)}
            alt={config.title || 'ЭПОС'}
            className="splash-winter-wordmark"
            style={{
              marginTop: `${config.logoGapTitleDp ?? 18}px`,
              width: `clamp(${config.titleImageMinWidthDp || 108}px, ${titlePct}%, ${config.titleImageMaxWidthDp || 148}px)`,
            }}
            draggable={false}
          />
        ) : (
          config.title && (
            <div
              className="splash-winter-title-text"
              style={{
                marginTop: `${config.logoGapTitleDp ?? 18}px`,
                color: config.titleColor || '#FFFFFF',
                fontSize: `${config.titleSizeSp || 32}px`,
                letterSpacing: `${config.titleLetterSpacing ?? 0.08}em`,
              }}
            >
              {config.title}
            </div>
          )
        )}

        {config.subtitle && (
          <div
            className="splash-winter-subtitle"
            style={{
              color: config.subtitleColor || '#A8C7FA',
              fontSize: `${config.subtitleSizeSp || 13.5}px`,
            }}
          >
            {config.subtitle}
          </div>
        )}
      </div>

      {/* Minimal top preview close pill (shown ONLY in preview mode) */}
      <div className="splash-winter-preview-bar">
        <span className="splash-winter-preview-chip">Экран запуска · OTA</span>
        <button type="button" className="splash-winter-close-btn" onClick={handleClose}>
          <span>К расписанию</span>
          <IconClose size={13} />
        </button>
      </div>
    </section>
  );
}
