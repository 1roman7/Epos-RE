import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { glass } from '../vendor/liquid-glass.mjs';

/**
 * Shared spring + pointer-drag Liquid Glass lens physics hook for inline segmented sliders.
 */
function useLiquidLensPhysics({ count, activeIndex, padPx, onCommit }) {
  const safeActive = Math.max(0, Math.min(Math.max(0, count - 1), activeIndex));
  const trackRef = useRef(null);
  const pillRef = useRef(null);
  const activeIdxRef = useRef(safeActive);
  activeIdxRef.current = safeActive;

  const animRef = useRef({ rafId: 0, pos: safeActive, vel: 0, target: safeActive, lastTs: 0 });
  const commitRafRef = useRef(0);
  const dragRef = useRef({
    active: false,
    pointerId: null,
    startX: 0,
    lastX: 0,
    lastTime: 0,
    lastPointerUpAt: 0,
    hoveredIdx: null,
  });
  const [isDragging, setIsDragging] = useState(false);

  const setHoveredDomIdx = useCallback((nextIdx) => {
    const track = trackRef.current;
    if (!track) return;
    track.querySelectorAll('[data-lg-idx]').forEach((node) => {
      const idx = Number(node.getAttribute('data-lg-idx'));
      node.classList.toggle('is-hovered', nextIdx !== null && idx === nextIdx);
    });
  }, []);

  const clampIdxFloat = (val) => {
    const max = Math.max(0, count - 1);
    if (val < 0) return val * 0.22;
    if (val > max) return max + (val - max) * 0.22;
    return val;
  };

  const applyPillTransform = useCallback(
    (idxFloat, squishX = 1, squishY = 1) => {
      const track = trackRef.current;
      const pill = pillRef.current;
      if (!track || !pill || count <= 0) return;
      const innerW = Math.max(40, track.clientWidth - padPx * 2);
      const cellW = innerW / count;
      pill.style.width = `${cellW.toFixed(2)}px`;
      const clamped = clampIdxFloat(idxFloat);
      const tx = clamped * cellW;
      pill.style.setProperty('--gleam-x', `${Math.min(92, Math.max(8, ((clamped + 0.5) / count) * 100)).toFixed(1)}%`);
      pill.style.transform = `translate3d(${tx.toFixed(2)}px, 0, 0) scaleX(${squishX.toFixed(3)}) scaleY(${squishY.toFixed(3)})`;
    },
    [count, padPx]
  );

  const stopSpring = useCallback(() => {
    if (animRef.current.rafId) {
      cancelAnimationFrame(animRef.current.rafId);
      animRef.current.rafId = 0;
    }
  }, []);

  const startSpringTo = useCallback(
    (targetIdx) => {
      const a = animRef.current;
      a.target = targetIdx;
      if (a.rafId || typeof requestAnimationFrame === 'undefined') {
        if (typeof requestAnimationFrame === 'undefined') applyPillTransform(targetIdx, 1, 1);
        return;
      }
      a.lastTs = performance.now ? performance.now() : Date.now();
      const step = (now) => {
        const dt = Math.min(0.032, Math.max(0.004, (now - a.lastTs) / 1000));
        a.lastTs = now;
        const acc = (a.target - a.pos) * 320 - a.vel * 20;
        a.vel += acc * dt;
        a.pos += a.vel * dt;
        const speed = Math.abs(a.vel);
        if (Math.abs(a.target - a.pos) < 0.003 && speed < 0.02) {
          a.pos = a.target;
          a.vel = 0;
          a.rafId = 0;
          applyPillTransform(a.target, 1, 1);
          return;
        }
        applyPillTransform(a.pos, 1 + Math.min(0.22, speed * 0.028), 1 + Math.min(0.08, speed * 0.01));
        a.rafId = requestAnimationFrame(step);
      };
      a.rafId = requestAnimationFrame(step);
    },
    [applyPillTransform]
  );

  const mountedRef = useRef(false);
  useLayoutEffect(() => {
    if (!dragRef.current.active) {
      if (!mountedRef.current) {
        mountedRef.current = true;
        animRef.current.pos = safeActive;
        animRef.current.target = safeActive;
        applyPillTransform(safeActive, 1, 1);
      } else {
        startSpringTo(safeActive);
      }
    }
  }, [safeActive, count, applyPillTransform, startSpringTo]);

  useEffect(() => () => {
    stopSpring();
    if (commitRafRef.current) {
      cancelAnimationFrame(commitRafRef.current);
      commitRafRef.current = 0;
    }
  }, [stopSpring]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const track = trackRef.current;
    const sync = () => {
      if (!dragRef.current.active && !animRef.current.rafId) applyPillTransform(activeIdxRef.current, 1, 1);
    };
    window.addEventListener('resize', sync);
    const ro = track && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(sync) : null;
    ro?.observe(track);
    return () => {
      window.removeEventListener('resize', sync);
      ro?.disconnect();
    };
  }, [applyPillTransform]);

  const idxFromClientX = (clientX) => {
    const track = trackRef.current;
    if (!track || count <= 0) return { rawFloat: safeActive, snapped: safeActive };
    const rect = track.getBoundingClientRect();
    const cellW = Math.max(40, rect.width - padPx * 2) / count;
    const rawFloat = (clientX - rect.left - padPx) / cellW - 0.5;
    return { rawFloat, snapped: Math.max(0, Math.min(count - 1, Math.round(rawFloat))) };
  };

  const finishPointer = (e, cancelled = false) => {
    const d = dragRef.current;
    if (!d.active || (e.pointerId !== undefined && d.pointerId !== e.pointerId)) return;
    try { trackRef.current?.releasePointerCapture?.(e.pointerId); } catch (_) {}
    const { snapped } = idxFromClientX(typeof e.clientX === 'number' && e.clientX > 0 ? e.clientX : d.lastX);
    const targetIdx = cancelled ? activeIdxRef.current : snapped;
    d.active = false;
    d.pointerId = null;
    d.hoveredIdx = null;
    d.lastPointerUpAt = performance.now ? performance.now() : Date.now();
    setHoveredDomIdx(null);
    pillRef.current?.classList.remove('is-dragging');
    setIsDragging(false);
    startSpringTo(targetIdx);
    if (!cancelled && targetIdx !== activeIdxRef.current) {
      if (commitRafRef.current) cancelAnimationFrame(commitRafRef.current);
      commitRafRef.current = requestAnimationFrame(() => {
        commitRafRef.current = 0;
        onCommit(targetIdx);
      });
    }
  };

  return {
    trackRef,
    pillRef,
    isDragging,
    shouldHandleClick: () => (performance.now ? performance.now() : Date.now()) - dragRef.current.lastPointerUpAt > 140,
    trackHandlers: {
      onPointerDown: (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        const track = trackRef.current;
        if (!track) return;
        stopSpring();
        try { track.setPointerCapture?.(e.pointerId); } catch (_) {}
        const { rawFloat, snapped } = idxFromClientX(e.clientX);
        const d = dragRef.current;
        d.active = true;
        d.pointerId = e.pointerId;
        d.startX = e.clientX;
        d.lastX = e.clientX;
        d.lastTime = performance.now ? performance.now() : Date.now();
        d.hoveredIdx = snapped;
        animRef.current.pos = Math.max(0, Math.min(count - 1, rawFloat));
        animRef.current.vel = 0;
        setIsDragging(true);
        setHoveredDomIdx(snapped);
        applyPillTransform(rawFloat, 1.05, 0.98);
      },
      onPointerMove: (e) => {
        const d = dragRef.current;
        if (!d.active || d.pointerId !== e.pointerId) return;
        pillRef.current?.classList.add('is-dragging');
        const now = performance.now ? performance.now() : Date.now();
        const vx = (e.clientX - d.lastX) / Math.max(8, now - d.lastTime);
        d.lastX = e.clientX;
        d.lastTime = now;
        const { rawFloat, snapped } = idxFromClientX(e.clientX);
        animRef.current.pos = clampIdxFloat(rawFloat);
        if (d.hoveredIdx !== snapped) {
          d.hoveredIdx = snapped;
          setHoveredDomIdx(snapped);
        }
        const stretchX = 1 + Math.min(0.24, Math.abs(vx) * 0.2);
        applyPillTransform(rawFloat, stretchX, Math.max(0.92, 1.04 / Math.sqrt(stretchX)));
      },
      onPointerUp: (e) => finishPointer(e, false),
      onPointerCancel: (e) => finishPointer(e, true),
      onLostPointerCapture: (e) => finishPointer(e, true),
    },
  };
}

/* ---------------- REAL MILLKIVEY/LIQUID-GLASS NAVIGATION DOCK ---------------- */
export const LiquidGlassNavDock = React.memo(function LiquidGlassNavDock({ items, activeId, onSelect, variant = 'pixel', isLight = false, renderIcon }) {
  const navRef = useRef(null);
  const ctrlRef = useRef(null);
  const itemsSig = items.map((it) => it.id).join('|');
  const isGuofeng = variant === 'guofeng';

  const buildGlassOptions = useCallback(() => {
    const isDarkMode = isGuofeng || !isLight;
    return {
      type: 'tabs',
      bezel: 16,
      depth: 14,
      gap: 6,
      ior: 1.45,
      profile: 'soft',
      blur: isDarkMode ? 2.2 : 2.0,
      saturate: 1.62,
      contrast: 1.02,
      bright: isDarkMode ? 1.04 : 1.02,
      // Outer stationary bar omits rainbow multi-tap passes (huge Android WebView win).
      // Chromatic dispersion stays vibrant on the moving drop lens and rim arcs!
      rainbow: 0,
      shine: isGuofeng ? 0.54 : isLight ? 0.56 : 0.46,
      rim: 1.1,
      shade: isDarkMode ? 0.24 : 0.11,
      fine: 1,
      glint: 0,
      drop: {
        kind: 'drop',
        // Keep text 100% native size & razor-sharp (zero scale/weight jump while dragging).
        // The moving droplet still swells, bends the dock edge, stretches, and refracts
        // live page content behind it with full chromatic dispersion.
        zoom: 1.0,
        bezel: 15,
        depth: 18,
        gap: 8,
        ior: 1.48,
        profile: 'drop',
        blur: 0.45,
        saturate: 1.72,
        bright: isDarkMode ? 1.1 : 1.04,
        rainbow: isGuofeng ? 2.4 : 2.5,
        shine: 0.6,
        fine: 1,
        glint: 0,
        smear: 0,
      },
    };
  }, [isGuofeng, isLight]);

  useEffect(() => {
    const el = navRef.current;
    if (!el || typeof document === 'undefined') return undefined;
    let ctrl = null;
    try {
      ctrl = glass(el, buildGlassOptions());
      ctrlRef.current = ctrl;
    } catch (_) {
      ctrlRef.current = null;
    }
    // Re-sync cloned .lg-ink only if this dock's own webfont (Onest) finishes loading,
    // so unrelated slow-4G fonts (e.g. Cinzel/Nunito) never trigger a dock refresh snap.
    const dockFont = variant === 'pixel' ? 'onest' : '';
    const onFontsDone = (evt) => {
      if (dockFont && evt?.fontfaces?.length) {
        const hit = evt.fontfaces.some((f) => String(f.family || '').replace(/['"]/g, '').toLowerCase().includes(dockFont));
        if (!hit) return;
      }
      if (!ctrl || ctrl.p?.on || ctrl.drop?.busy || ctrl.drop?.lifted || ctrl.landing > 0 || (ctrl._pendingPick && performance.now() < ctrl._pendingPick.until)) {
        return;
      }
      try { ctrl.refresh?.(); } catch (_) {}
    };
    const fonts = document.fonts;
    if (fonts && typeof fonts.addEventListener === 'function') {
      fonts.addEventListener('loadingdone', onFontsDone);
    }
    return () => {
      if (fonts && typeof fonts.removeEventListener === 'function') {
        fonts.removeEventListener('loadingdone', onFontsDone);
      }
      try { glass.remove(el); } catch (_) {}
      ctrlRef.current = null;
    };
  }, [itemsSig, variant, isLight, buildGlassOptions]);

  // Note: liquid-glass MutationObserver already tracks aria-current/class changes
  // and animates the water drop smoothly. Never call ctrl.refresh() on tab change,
  // because refresh() jumps instantly with go(on, true) and kills the spring animation.

  // Keep liquid-glass imperatively aligned with React's activeId (e.g. header profile button,
  // Android Back button, or notification deep link) without waiting for async MutationObserver.
  useLayoutEffect(() => {
    const ctrl = ctrlRef.current;
    if (!ctrl || typeof ctrl.syncToIndex !== 'function') return;
    const idx = items.findIndex((it) => it.id === activeId);
    if (idx >= 0) ctrl.syncToIndex(idx);
  }, [activeId, itemsSig]);

  return (
    <div className={`lg-dock-wrap lg-dock-wrap--${variant} ${isLight ? 'is-light' : ''}`}>
      <nav
        ref={navRef}
        data-lg-controlled="1"
        data-lg-touch-none="1"
        className={`lg-mill-dock lg-mill-dock--${variant} ${isLight ? 'is-light' : ''}`}
        style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
        aria-label="Основная навигация"
      >
        {items.map((item, idx) => {
          const isActive = item.id === activeId;
          return (
            <button
              key={item.id}
              type="button"
              data-lg-idx={idx}
              onClick={() => {
                if (item.id !== activeId) onSelect(item.id);
              }}
              className={`lg-mill-item ${isActive ? 'active is-active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
            >
              <span className="lg-dock-icon">
                {renderIcon ? renderIcon(item, isActive) : null}
              </span>
              <span className="lg-dock-label">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
});

/* ---------------- DRAGGABLE LIQUID GLASS SEGMENTED SLIDER ---------------- */
export const LiquidGlassSegmented = React.memo(function LiquidGlassSegmented({ options, value, onChange, variant = 'pixel', style = {} }) {
  const activeIndex = Math.max(0, options.findIndex((o) => o.id === value));
  const { trackRef, pillRef, isDragging, shouldHandleClick, trackHandlers } = useLiquidLensPhysics({
    count: options.length,
    activeIndex,
    padPx: 3.5,
    onCommit: (idx) => {
      if (options[idx]) onChange(options[idx].id);
    },
  });

  return (
    <div
      ref={trackRef}
      role="tablist"
      className={`lg-seg lg-seg--${variant}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)`, ...style }}
      {...trackHandlers}
    >
      <div
        ref={pillRef}
        className={`lg-seg-pill ${isDragging ? 'is-dragging' : ''}`}
        style={{ width: `${100 / Math.max(1, options.length)}%` }}
        aria-hidden="true"
      >
        <span className="lg-pill-gleam" />
      </div>

      {options.map((opt, idx) => {
        const isActive = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            data-lg-idx={idx}
            aria-selected={isActive}
            onClick={() => {
              if (shouldHandleClick() && opt.id !== value) onChange(opt.id);
            }}
            className={`lg-seg-btn ${isActive ? 'is-active' : ''}`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
});
