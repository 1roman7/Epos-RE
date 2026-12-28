import React from 'react';

/* =========================================================================
   MATERIAL 3 EXPRESSIVE (ANDROID 16 / GOOGLE PIXEL) PRIMITIVES
   - Scalloped Cookie-12, Clover-4, Sunny-8 & Arch expressive polygons
   - ContainedLoadingIndicator (morphing polygon spinner)
   - LinearWavyProgressIndicator (animated sine-wave track)
   - M3 Expressive Switch (morphing thumb + animated check)
   - Monet 3-tone Wallpaper Color Wheel Swatch
   - Connected Button Group (outer 22px, inner 14px, morphs to 22px on active)
   - M3 Marks Distribution & Spark Chart
   ========================================================================= */

const M3_COOKIE12_PATH = (() => {
  const cx = 50;
  const cy = 50;
  const pts = 24;
  const coords = [];
  for (let i = 0; i < pts; i++) {
    const a = (i * Math.PI * 2) / pts - Math.PI / 2;
    const r = i % 2 === 0 ? 47 : 39.5;
    coords.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  const lastMid = [(coords[pts - 1][0] + coords[0][0]) / 2, (coords[pts - 1][1] + coords[0][1]) / 2];
  const parts = [`M ${lastMid[0].toFixed(2)} ${lastMid[1].toFixed(2)}`];
  for (let i = 0; i < pts; i++) {
    const c = coords[i];
    const nx = coords[(i + 1) % pts];
    const midX = (c[0] + nx[0]) / 2;
    const midY = (c[1] + nx[1]) / 2;
    parts.push(`Q ${c[0].toFixed(2)} ${c[1].toFixed(2)} ${midX.toFixed(2)} ${midY.toFixed(2)}`);
  }
  parts.push('Z');
  return parts.join(' ');
})();

const M3_SUNNY8_PATH = (() => {
  const pts = 16;
  const coords = [];
  for (let i = 0; i < pts; i++) {
    const a = (i * Math.PI * 2) / pts;
    const r = i % 2 === 0 ? 48 : 35;
    coords.push([50 + Math.cos(a) * r, 50 + Math.sin(a) * r]);
  }
  const parts = [];
  const startMid = [(coords[pts - 1][0] + coords[0][0]) / 2, (coords[pts - 1][1] + coords[0][1]) / 2];
  parts.push(`M ${startMid[0].toFixed(2)} ${startMid[1].toFixed(2)}`);
  for (let i = 0; i < pts; i++) {
    const c = coords[i];
    const nx = coords[(i + 1) % pts];
    parts.push(`Q ${c[0].toFixed(2)} ${c[1].toFixed(2)} ${((c[0] + nx[0]) / 2).toFixed(2)} ${((c[1] + nx[1]) / 2).toFixed(2)}`);
  }
  parts.push('Z');
  return parts.join(' ');
})();

const M3_CLOVER4_PATH =
  'M 50 8 C 68 8, 76 18, 74 32 C 88 30, 92 40, 92 50 C 92 60, 88 70, 74 68 C 76 82, 68 92, 50 92 C 32 92, 24 82, 26 68 C 12 70, 8 60, 8 50 C 8 40, 12 30, 26 32 C 24 18, 32 8, 50 8 Z';

const M3_ARCH_PATH =
  'M 14 50 C 14 24, 30 8, 50 8 C 70 8, 86 24, 86 50 L 86 80 C 86 88, 80 92, 72 92 L 28 92 C 20 92, 14 88, 14 80 Z';

const M3_SHAPE_PATHS = {
  cookie12: M3_COOKIE12_PATH,
  sunny8: M3_SUNNY8_PATH,
  clover4: M3_CLOVER4_PATH,
  arch: M3_ARCH_PATH,
};

export function M3ExpressiveShape({
  shape = 'cookie12',
  size = 44,
  fill = 'var(--px-primary-container, var(--m3-primary-container))',
  stroke = 'none',
  strokeWidth = 0,
  className = '',
  style = {},
  children,
}) {
  const path = M3_SHAPE_PATHS[shape] || M3_ARCH_PATH;

  return (
    <div
      className={`m3-shape-wrap ${className}`.trim()}
      style={{
        position: 'relative',
        width: size,
        height: size,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        ...style,
      }}
    >
      <svg viewBox="0 0 100 100" width={size} height={size} style={{ position: 'absolute', inset: 0, display: 'block' }} aria-hidden="true">
        <path d={path} fill={fill} stroke={stroke} strokeWidth={strokeWidth} />
      </svg>
      {children && (
        <span style={{ position: 'relative', zIndex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
          {children}
        </span>
      )}
    </div>
  );
}

/* Android 16 ContainedLoadingIndicator */
export function M3ExpressiveLoader({ size = 34, label }) {
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
      <div
        className="m3-loader-container"
        style={{ width: size, height: size }}
        role="progressbar"
        aria-label={label || 'Загрузка'}
      >
        <svg viewBox="0 0 100 100" width={Math.round(size * 0.62)} height={Math.round(size * 0.62)} className="m3-loader-svg">
          <path
            d="M 50 8 Q 62 20 78 16 Q 76 34 90 46 Q 78 58 84 74 Q 64 76 54 90 Q 40 78 24 84 Q 24 64 10 52 Q 22 40 16 24 Q 36 24 50 8 Z"
            fill="var(--px-primary, var(--m3-primary))"
          />
        </svg>
      </div>
      {label && <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--px-primary, var(--m3-primary))' }}>{label}</span>}
    </div>
  );
}

/* Android 16 LinearWavyProgressIndicator (strict 1:1 CSS px wave period = 24px) */
const WAVY_PERIOD = 24;
const WAVY_PERIODS = 32;
const WAVY_WIDTH = WAVY_PERIOD * WAVY_PERIODS;
const WAVY_PATH = `M 0 10 Q 6 3.5, 12 10 ${Array.from(
  { length: WAVY_PERIODS * 2 - 1 },
  (_, i) => `T ${(i + 2) * 12} 10`
).join(' ')}`;

export function M3WavyProgressBar({ value = 0, max = 100, height = 14 }) {
  const safeMax = Math.max(1, max);
  const pct = Math.max(0, Math.min(100, (value / safeMax) * 100));

  return (
    <div
      className="m3-wavy-wrap"
      style={{
        height,
        display: 'flex',
        alignItems: 'center',
        gap: 5,
        width: '100%',
        minWidth: 0,
        maxWidth: '100%',
        overflow: 'hidden',
      }}
      role="progressbar"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      {pct > 1 && (
        <div
          className="m3-wavy-active"
          style={{
            width: `${pct}%`,
            height,
            position: 'relative',
            overflow: 'hidden',
            borderRadius: 999,
            minWidth: 0,
            maxWidth: '100%',
            flexShrink: 1,
            contain: 'layout style paint',
            transition: 'width 360ms var(--m3-spring-default, cubic-bezier(0.2, 0.9, 0.25, 1))',
          }}
        >
          <svg
            width={WAVY_WIDTH}
            height={20}
            viewBox={`0 0 ${WAVY_WIDTH} 20`}
            className="m3-wavy-svg"
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: 0,
              top: '50%',
              marginTop: -10,
              width: WAVY_WIDTH,
              height: 20,
              maxWidth: 'none',
              display: 'block',
              pointerEvents: 'none',
              willChange: 'transform',
              backfaceVisibility: 'hidden',
            }}
          >
            <path
              d={WAVY_PATH}
              fill="none"
              stroke="var(--px-primary, var(--m3-primary))"
              strokeWidth="4.4"
              strokeLinecap="round"
            />
          </svg>
        </div>
      )}
      {pct < 99 && (
        <div className="m3-wavy-rest" style={{ flex: 1, minWidth: 8 }} />
      )}
    </div>
  );
}

/* Material 3 Expressive Switch (morphing thumb + checkmark) */
export function M3ExpressiveSwitch({ checked, onChange, ariaLabel }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={ariaLabel}
      onClick={() => onChange && onChange(!checked)}
      className={`m3-switch ${checked ? 'is-checked' : ''}`}
    >
      <span className="m3-switch-thumb">
        <svg viewBox="0 0 16 16" width="14" height="14" className="m3-switch-check" aria-hidden="true">
          <path
            d="M 3.5 8.5 L 6.5 11.5 L 12.8 4.8"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    </button>
  );
}

/* Pixel Wallpaper & Style 3-Tone Monet Swatch */
export function M3ColorWheelSwatch({ active, primary, secondary, tertiary, label, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`m3-wheel-btn ${active ? 'is-active' : ''}`}
      aria-pressed={Boolean(active)}
      aria-label={label}
    >
      <span className="m3-wheel-ring">
        <svg viewBox="0 0 48 48" width="42" height="42" className="m3-wheel-svg" aria-hidden="true">
          <path d="M 24 24 L 4 24 A 20 20 0 0 1 44 24 Z" fill={primary} />
          <path d="M 24 24 L 24 44 A 20 20 0 0 1 4 24 Z" fill={secondary} />
          <path d="M 24 24 L 44 24 A 20 20 0 0 1 24 44 Z" fill={tertiary} />
        </svg>
        {active && (
          <span className="m3-wheel-check" aria-hidden="true">
            <svg viewBox="0 0 16 16" width="13" height="13">
              <path
                d="M 3.2 8.4 L 6.4 11.6 L 12.8 4.6"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
        )}
      </span>
      {label && <span className="m3-wheel-label">{label}</span>}
    </button>
  );
}

/* Material 3 Expressive Connected Button Group */
export function M3ConnectedGroup({ options, value, onChange, compact = false }) {
  return (
    <div
      className={`m3-conn-group ${compact ? 'is-compact' : ''}`}
      style={{ gridTemplateColumns: `repeat(${Math.max(1, options.length)}, minmax(0, 1fr))` }}
      role="tablist"
    >
      {options.map((opt) => {
        const isActive = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange && onChange(opt.id)}
            className={`m3-conn-btn ${isActive ? 'is-active' : ''}`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/* Material 3 Expressive Mark Distribution Bar Chart */
export function M3MarksDistributionBar({ marks = [] }) {
  const counts = { 5: 0, 4: 0, 3: 0, 2: 0 };
  marks.forEach((m) => {
    const v = Math.round(Number(m?.val));
    if (v >= 5) counts[5] += 1;
    else if (v === 4) counts[4] += 1;
    else if (v === 3) counts[3] += 1;
    else if (v > 0) counts[2] += 1;
  });
  const total = counts[5] + counts[4] + counts[3] + counts[2];
  const maxCount = Math.max(1, counts[5], counts[4], counts[3], counts[2]);

  const bars = [
    { key: 5, label: '5', count: counts[5], color: '#22C55E', cls: 'px-mark-5' },
    { key: 4, label: '4', count: counts[4], color: 'var(--px-primary)', cls: 'px-mark-4' },
    { key: 3, label: '3', count: counts[3], color: '#F59E0B', cls: 'px-mark-3' },
    { key: 2, label: '2', count: counts[2], color: '#EF4444', cls: 'px-mark-2' },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%', minWidth: 0, maxWidth: '100%' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6, alignItems: 'end', height: 48, width: '100%', minWidth: 0 }}>
        {bars.map((b) => {
          const hPct = total === 0 ? 18 : Math.max(18, Math.round((b.count / maxCount) * 100));
          return (
            <div key={b.key} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, height: '100%', justifyContent: 'flex-end', minWidth: 0 }}>
              <div
                style={{
                  width: '100%',
                  height: `${hPct}%`,
                  minHeight: 8,
                  borderRadius: 8,
                  background: b.count > 0 ? b.color : 'var(--px-outline)',
                  opacity: b.count > 0 ? 0.9 : 0.45,
                  transition: 'height 320ms var(--m3-spring-default)',
                }}
              />
            </div>
          );
        })}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6, width: '100%', minWidth: 0 }}>
        {bars.map((b) => (
          <div key={b.key} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1, minWidth: 0 }}>
            <span className={`px-display ${b.cls}`} style={{ fontSize: 11, fontWeight: 800, padding: '1px 6px', borderRadius: 999 }}>
              {b.label}
            </span>
            <span className="tabular" style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--px-on-surface-variant)' }}>
              {b.count}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
