import React, { memo, useEffect, useId, useState } from 'react';

/**
 * Exact data & deterministic PRNG from EPOS-Bear.zip (card-spec.json / src/Winter.tsx)
 */
const NY_DAYS_FULL = [
  'Понедельник',
  'Вторник',
  'Среда',
  'Четверг',
  'Пятница',
  'Суббота',
  'Воскресенье',
];

export function nyWeekdayIndexFromIso(iso) {
  if (!iso || typeof iso !== 'string') return 5;
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return 5;
  return (d.getDay() + 6) % 7; // Mon=0 .. Sun=6
}

export function nyParallaxShift(iso) {
  return nyWeekdayIndexFromIso(iso) - 5; // Mon=-5 .. Sat=0 .. Sun=+1
}

export function nyDateKicker(iso, isToday = false) {
  const name = NY_DAYS_FULL[nyWeekdayIndexFromIso(iso)] || '';
  if (!name) return '';
  return isToday ? `Сегодня, ${name.toLowerCase()}` : name;
}

export function nyShortDayLabel(dow, iso) {
  if (dow && typeof dow === 'string') {
    const clean = dow.trim();
    if (clean) return clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
  }
  const labels = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
  return labels[nyWeekdayIndexFromIso(iso)] || '';
}

function makeSeeds(n) {
  let seed = 83;
  return Array.from({ length: n }, () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  });
}

const POINTS = makeSeeds(320);
const GLINTS = [
  [258, 50, 5],
  [469, 31, 4],
  [630, 50, 6],
  [544, 79, 4],
  [152, 108, 6],
  [318, 102, 3],
  [685, 19, 3],
  [430, 95, 5],
  [573, 21, 3],
  [733, 59, 5],
  [96, 44, 4],
  [203, 80, 3],
];
const PINES = [
  [162, 215, 88],
  [199, 216, 57],
  [233, 209, 91],
  [254, 208, 52],
  [366, 211, 53],
  [395, 222, 92],
  [424, 213, 60],
  [616, 209, 46],
  [648, 231, 83],
  [677, 217, 109],
  [704, 217, 64],
  [767, 217, 148],
];
const DRIFTS = [
  [186, 253, 111],
  [210, 269, 78],
  [88, 269, 107],
  [680, 270, 82],
  [736, 264, 163],
  [773, 256, 140],
  [802, 245, 206],
];
const SNOW_FLAKES = POINTS.slice(0, 37).map((v, i) => ({
  left: `${14 + v * 85}%`,
  width: `${1.3 + POINTS[i + 97] * 3.4}px`,
  duration: `${5 + POINTS[i + 36] * 8}s`,
  delay: `-${POINTS[i + 147] * 13}s`,
  gold: i % 3 === 0,
}));

const FOREST_TRIS = POINTS.slice(0, 110).map((n, i) => {
  const x = i * 7 + 100;
  const y = 162 + 16 * Math.sin(x * 0.026);
  const h = (18 + n * 30).toFixed(1);
  return `M${x} ${y + 30}l8 -${h} 8 ${h}v30h-16Z`;
});

const SKY_DUST = POINTS.slice(0, 78).map((v, i) => ({
  cx: 120 + v * 668,
  cy: 7 + POINTS[i + 84] * 140,
  r: 0.55 + POINTS[i + 155] * 0.96,
  opacity: 0.45 + v * 0.52,
}));

/** Exact 8-layer articulated Polar Bear SVG (art/parts/01..08 & src/Bear.tsx) */
const BearArt = memo(function BearArt() {
  const rawId = useId();
  const id = rawId.replace(/:/g, '');
  return (
    <svg
      aria-hidden="true"
      className="ny-b-reader"
      viewBox="0 0 240 222"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id={`${id}fur`} x1=".1" y1=".1" x2=".7" y2="1">
          <stop stopColor="#FFFEFC" />
          <stop offset=".7" stopColor="#F1F5FF" />
          <stop offset="1" stopColor="#C5D8FF" />
        </linearGradient>
        <linearGradient id={`${id}wool`} x1="0" y1="0" x2=".6" y2="1">
          <stop stopColor="#FFBE79" />
          <stop offset=".5" stopColor="#FF8E68" />
          <stop offset="1" stopColor="#F36862" />
        </linearGradient>
        <linearGradient id={`${id}cover`} x1=".2" x2=".7" y2="1">
          <stop stopColor="#548DF5" />
          <stop offset="1" stopColor="#3156BD" />
        </linearGradient>
      </defs>

      {/* Layer 01: Shadow */}
      <g className="ny-b-layer-shadow">
        <ellipse cx="123" cy="206" rx="101" ry="12" fill="#173886" opacity=".33" />
      </g>

      {/* Layer 02: Body */}
      <g className="ny-b-layer-body">
        <ellipse cx="201" cy="166" rx="20" ry="19" fill="#C4D5F9" />
        <path
          d="M55 169c-1-39 11-60 30-74h72c24 15 52 39 50 77-2 30-24 37-57 37H91c-24 0-36-10-36-40Z"
          fill={`url(#${id}fur)`}
        />
        <path
          d="M94 112c27-4 75 17 80 50 4 22-15 35-48 45 35 0 68 1 75-32 3-16-17-51-41-69Z"
          fill="#C0D7FF"
          opacity=".72"
        />
        <path
          d="M66 164c-21-21-44-11-45 13-1 20 16 34 36 32 20-1 25-24 9-45Z"
          fill="#F7F9FF"
        />
        <path
          d="M51 182c6 4 6 12-1 15-6 4-14-2-15-8 0-5 9-11 16-7Z"
          fill="#ACBFE6"
        />
        <g fill="#ACBFE6">
          <ellipse cx="31" cy="176" rx="3.7" ry="5" />
          <ellipse cx="40" cy="169" rx="3.7" ry="5" transform="rotate(-11 40 169)" />
          <ellipse cx="51" cy="169" rx="3.7" ry="5" transform="rotate(-14 51 169)" />
        </g>
      </g>

      {/* Layer 03: Scarf tail */}
      <g className="ny-b-scarf-tail">
        <path d="M168 102c24 9 30 24 54 13l7 18c-23 13-41 11-67-17Z" fill="#CA464F" />
        <path
          d="M166 102c25-3 30 18 56 8l6 19c-34 16-45-8-67-9Z"
          fill={`url(#${id}wool)`}
        />
        <path d="m210 113 6 20" stroke="#FFD099" strokeWidth="4.5" />
        <path
          d="m224 112 7-3m-5 8 7-3m-5 8 7-3m-5 8 7-3"
          stroke="#EF7562"
          strokeLinecap="round"
          strokeWidth="3"
        />
      </g>

      {/* Layer 04: Scarf */}
      <g className="ny-b-layer-scarf">
        <path
          d="M67 87c-12 9-12 25 2 32 36 20 97 8 114-10 11-11-1-27-10-27Z"
          fill="#C4505D"
        />
        <path
          d="M69 83c-9 4-14 22-2 31 25 18 98 9 114-9 6-7 2-21-6-23Z"
          fill={`url(#${id}wool)`}
        />
        <path
          d="M75 108c14 6 72 11 99-11"
          stroke="#FFB378"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </g>

      {/* Layer 05: Bear head (contains Layer 06: Bear eyes!) */}
      <g className="ny-b-head">
        <circle cx="68" cy="34" r="21.3" fill="#F6F9FF" />
        <circle cx="68" cy="34" r="12" fill="#ADBFDF" />
        <circle cx="162" cy="26" r="22" fill="#E9F1FF" />
        <circle cx="162" cy="26" r="12" fill="#A9BFE7" />
        <path
          d="M53 76c0-29 20-65 61-65 38 0 63 22 66 58 4 30-25 42-62 42-39 1-65-8-65-35Z"
          fill={`url(#${id}fur)`}
        />
        <path
          d="M173 49c4 31-3 52-72 61 46 6 89-6 78-52l-6-9Z"
          fill="#C5D7F7"
          opacity=".52"
        />
        <ellipse cx="69" cy="81" rx="10" ry="5.3" fill="#FFAEAA" opacity=".75" />
        <ellipse cx="143" cy="78" rx="11" ry="5.6" fill="#FFAEAA" opacity=".75" />

        {/* Layer 06: Bear eyes */}
        <g className="ny-b-eyes" fill="#192D56">
          <ellipse cx="77" cy="70" rx="4.3" ry="5.3" />
          <ellipse cx="130" cy="67.4" rx="4.5" ry="5.5" />
          <circle cx="78.5" cy="68.5" r="1.3" fill="white" />
          <circle cx="131.5" cy="65.5" r="1.3" fill="white" />
        </g>

        <ellipse cx="102" cy="84" rx="19" ry="13" fill="#FFFDF8" />
        <path d="M94 77c0-4 16-5 16-1 0 3-5 7-8 7s-8-3-8-6Z" fill="#192D56" />
        <path
          d="M102 82v3c-2 4-6 5-9 2m9-2c3 4 7 4 9 1"
          stroke="#192D56"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M67 51q5-5 10-3m48-2q6-2 11 2"
          stroke="#8798BC"
          strokeWidth="2.4"
          strokeLinecap="round"
          opacity=".8"
        />
      </g>

      {/* Layer 07: Bear book */}
      <g className="ny-b-book">
        <path d="M40 134c-8-22 8-32 22-20 6 5 11 16 8 22Z" fill="#D3E3FA" />
        <path
          d="M39 115q27-6 55 15 25-24 60-24l-3 42-55 12-54-13Z"
          fill="#C2D5F7"
          stroke="#EFF7FF"
          strokeWidth="3"
        />
        <path
          d="M37 114q38 1 57 16-20-20-47-22Zm57 16q25-15 63-19l-7-5q-34 1-56 24Z"
          fill="#FDF9E5"
        />
        <path
          d="M34 115q30-2 60 15v66q-25-14-45-14c-3 0-5-2-5-5l-12-59c0-2 0-3 2-3Z"
          fill="#668FED"
        />
        <path
          d="M94 130q32-20 65-21c4 0 4 3 3 7l-8 60c0 2-2 4-5 4q-35 3-55 16Z"
          fill={`url(#${id}cover)`}
        />
        <path d="M94 132v62" stroke="#274CA7" strokeWidth="7" strokeLinecap="round" />
        <path
          d="M109 141q16-10 38-12"
          stroke="#9FC6FF"
          strokeWidth="3"
          strokeLinecap="round"
          opacity=".75"
        />
        <path
          d="M125 143c0 6 3 9 8 9-5 1-8 4-9 10-1-5-4-8-9-8 6-2 9-6 10-11Z"
          fill="#FFDC90"
        />
        <path d="M57 128c25 6 28 7 29 9" stroke="#A3BCFF" strokeWidth="2" strokeLinecap="round" />
        <path
          d="M57 156c-6 4-24-3-27-15-5-17 24-10 30 0 4 6 2 12-3 15Z"
          fill={`url(#${id}fur)`}
        />
        <path
          d="M167 117c17 10 20 32 8 43-10 10-35 4-37-8-1-10 10-17 20-19Z"
          fill="#A5BDEB"
          opacity=".58"
        />
        <path
          d="M171 113c19 16 13 38-5 43-10 2-26-1-27-10-2-10 10-17 20-18l4-12Z"
          fill={`url(#${id}fur)`}
        />
      </g>

      {/* Layer 08: Front paw */}
      <g className="ny-b-layer-paw">
        <path
          d="M132 179c7-19 24-23 37-12 13 12 3 38-15 43-21 5-30-12-22-31Z"
          fill={`url(#${id}fur)`}
        />
        <path
          d="M149 187c9-2 14 3 11 10-4 7-15 9-19 3-3-5 1-11 8-13Z"
          fill="#A5BAE4"
        />
        <g fill="#A5BAE4">
          <ellipse cx="143.5" cy="179" rx="3.9" ry="5" transform="rotate(19 143.5 179)" />
          <ellipse cx="155" cy="174.5" rx="3.9" ry="5" transform="rotate(16 155 174.5)" />
          <ellipse cx="165" cy="180.5" rx="3.9" ry="5" transform="rotate(23 165 180.5)" />
        </g>
      </g>
    </svg>
  );
});

function Pine({ x, y, h, snow = true, color, blue }) {
  return (
    <g
      className={x === 395 || x === 424 ? 'ny-b-ridge-pine' : undefined}
      transform={`translate(${x} ${y - h}) scale(${h / 110})`}
    >
      <g fill={color}>
        <path d="M-3 85h6v25h-6Z" />
        <path d="M0 0c-5 15-11 28-21 39l10-1C-14 46-23 58-29 64l12-1c-4 11-16 24-21 28 26 10 58 9 76 0-7-5-17-18-21-28l12 1c-8-8-16-19-19-26l10 1C9 23 6 15 0 0Z" />
      </g>
      {snow && (
        <g fill={blue}>
          <path d="M0 0Q-10 24-19 35l10-4 4 2 7-11 14 11Z" />
          <path d="M-11 38Q-20 53-28 62l13-6 8 2 11-12c-8 5-14 5-15-8Z" />
          <path d="M-17 63q-9 16-20 27l20-7 7-1 9-13-11 4Zm34 1q11 17 18 24l-14-7-9-10Z" />
        </g>
      )}
    </g>
  );
}

function Cabin() {
  return (
    <g className="ny-b-cabin">
      <path d="M39 17V-3h10v20" fill="#364274" />
      <path d="M38-1h12" stroke="#C0D8FF" strokeWidth="4" strokeLinecap="round" />
      <path d="M0 25 19 4l24 20v22H0Z" fill="#544B84" />
      <path d="M40 24h29v23H40Z" fill="#353B77" />
      <path d="M-5 25 17 1h33l24 24H40L17 5-2 29Z" fill="#364278" />
      <path d="M-4 21 16-1h36l24 24H40L18 4-2 26q-7 3-2-5Z" fill="#CADFFF" />
      <path d="m18 4 23 19h34L52 0H17Z" fill="#ACC4FF" />
      <g className="ny-b-lit-window" fill="#FFCB87">
        <rect x="6" y="29" width="10" height="11" rx="1" />
        <rect x="24" y="29" width="10" height="11" rx="1" />
        <rect x="15" y="16" width="8" height="7" rx="1" />
        <rect x="49" y="30" width="6" height="7" rx=".5" />
        <rect x="59" y="30" width="6" height="7" rx=".5" />
      </g>
      <path d="M11 29v11m18-11v11M6 34h10m8 0h10" stroke="#795783" strokeWidth="1.2" />
      <path d="M-3 47Q18 39 48 45L74 44l-6 8H-2Z" fill="#ABCAFF" />
    </g>
  );
}

/**
 * Full interactive animated Winter Bear scene from EPOS-Bear.zip.
 * Theme (dark/light) and palette (cobalt/sage/terracotta/lavender) are driven
 * purely by CSS custom properties so animation phase NEVER resets on switch.
 */
export const NewYearWinterBearScene = memo(function NewYearWinterBearScene({ showSnow = true, dayIso = '', isPaused = false }) {
  const rawId = useId();
  const id = rawId.replace(/:/g, '');
  const [wave, setWave] = useState(0);
  const shift = nyParallaxShift(dayIso);

  useEffect(() => {
    if (!wave) return undefined;
    const t = window.setTimeout(() => setWave(0), 1650);
    return () => window.clearTimeout(t);
  }, [wave]);

  return (
    <div className={`ny-b-winter${isPaused ? ' ny-b-paused' : ''}`} style={{ '--ny-shift': shift }}>
      <div className="ny-b-scene-canvas">
        {/* Static winter landscape SVG (zero animated children so Blink never re-layouts 462 paths) */}
        <svg
          aria-hidden="true"
          className="ny-b-backdrop"
          viewBox="0 0 790 280"
          fill="none"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id={`${id}sky`} x1="0" x2=".03" y2="1">
              <stop stopColor="var(--ny-sky-1)" />
              <stop offset=".36" stopColor="var(--ny-sky-2)" />
              <stop offset=".67" stopColor="var(--ny-sky-3)" />
              <stop offset="1" stopColor="var(--ny-sky-4)" />
            </linearGradient>
            <radialGradient id={`${id}glow`}>
              <stop stopColor="var(--ny-glow)" stopOpacity=".8" />
              <stop offset="1" stopColor="var(--ny-glow)" stopOpacity="0" />
            </radialGradient>
            <linearGradient id={`${id}snow`} x1="0" x2="1" y2=".3">
              <stop stopColor="var(--ny-hill-1)" />
              <stop offset=".76" stopColor="var(--ny-hill-2)" />
              <stop offset="1" stopColor="var(--ny-hill-3)" />
            </linearGradient>
            <linearGradient id={`${id}final`} x1=".36" x2=".64" y2="1">
              <stop stopColor="var(--ny-drift-1)" />
              <stop offset="1" stopColor="var(--ny-drift-2)" />
            </linearGradient>
          </defs>

          <path fill={`url(#${id}sky)`} d="M0 0h790v280H0Z" />
          <ellipse cx="412" cy="163" rx="390" ry="92" fill={`url(#${id}glow)`} />

          <g className="ny-b-sky-dust">
            {SKY_DUST.map((s, i) => (
              <circle key={i} cx={s.cx} cy={s.cy} r={s.r} opacity={s.opacity} fill="#fff" />
            ))}
          </g>

          <g className="ny-b-orbit">
            <circle cx="389" cy="61" r="74" fill={`url(#${id}glow)`} opacity=".26" />
            <g className="ny-b-night-only">
              <path d="M397 29a32 32 0 1 0 23 41 29 29 0 0 1-23-41Z" fill="#FFF3C9" />
            </g>
            <g className="ny-b-day-only">
              <circle cx="389" cy="61" r="34" fill="#FFDE80" />
              {Array.from({ length: 12 }, (_, i) => (
                <path
                  key={i}
                  transform={`rotate(${i * 30} 389 61)`}
                  d="M389 17V9"
                  stroke="#fff9dc"
                  strokeWidth="4"
                  strokeLinecap="round"
                />
              ))}
            </g>
          </g>

          <g className="ny-b-distant">
            <path
              d="M-10 168 56 115l74 40L231 87l65 48 35-18 33 25 102-76 82 70 27-12 25 15 78-72 56 46 23-18 93 65v98H0Z"
              fill="var(--ny-mountain)"
            />
            <path
              d="m270 116 25 19 35-18 33 25 102-76 81 70 29-12 25 16 78-73 55 46 23-18 94 65v21L721 156 602 185l-137-63-109 54-70-39Z"
              fill="var(--ny-mountain-shadow)"
            />
            <path
              d="m392 121 74-55 73 63-39-19-22-21 10 24-24-16-15 13 2-14-30 19 10-15Zm239-10 47-44 56 46-23-9-13-9 6 14-29-25-2 13-9-5-15 17 1-8Zm-464 20 64-44 47 35-24-8-17-12 5 13-15-8-25 18 6-16Z"
              fill="var(--ny-ice)"
            />
            <path
              d="M58 186q113-106 205-52t225 19q155-83 227-26t148 14v110H-30Z"
              fill="var(--ny-mid-ridge)"
            />
            {FOREST_TRIS.map((d, i) => (
              <path key={i} d={d} fill="var(--ny-forest)" />
            ))}
            <path
              d="M0 147Q105 87 220 161T476 171Q595 134 734 167T867 142v159H0Z"
              fill="var(--ny-bank)"
            />
          </g>

          <g className="ny-b-nearby">
            <path
              d="M0 150q132-32 291 36t286 10Q766 123 850 172v108H0Z"
              fill="var(--ny-near-ridge)"
            />
            <path d="M117 192q82-24 183 2t212-4l169 32v58H84Z" fill="var(--ny-valley)" />
            <Cabin />
            {PINES.map(([x, y, h], i) => (
              <Pine
                key={i}
                x={x}
                y={y}
                h={h}
                snow={i % 3 !== 1}
                color="var(--ny-tree)"
                blue="var(--ny-tree-snow)"
              />
            ))}
            <path
              d="M0 181q129 5 243 24t158 8q74-48 209-15t238 3v81H0Z"
              fill={`url(#${id}snow)`}
            />
            <path
              d="M171 278q79-63 224-70l90-13q99-18 162 20t209 6v80H158Z"
              fill={`url(#${id}final)`}
            />
            <path
              d="M297 226q65-17 132-14l-46 4-61 15Zm322 10q58-2 110 21l-68-10Z"
              fill="#fff"
              opacity=".25"
            />
          </g>

          <g>
            {DRIFTS.map(([x, y, h], i) => (
              <Pine
                key={i}
                x={x}
                y={y}
                h={h}
                snow={i % 3 !== 1}
                color="var(--ny-pine)"
                blue="var(--ny-pine-snow)"
              />
            ))}
            <path
              d="M0 201q155-17 267 47t222 32Q248 270 0 292Zm570 81q90-19 145-36t100-16v69Z"
              fill="var(--ny-front)"
            />
            <path
              d="M-2 191q141-30 247 54l84 36H0Z"
              fill="var(--ny-front)"
            />
            <path
              d="M282 280c63-12 110-39 207-28q-53 3-137 28Zm291-22c52-8 94-9 130-6l-59-1Z"
              fill="var(--ny-front)"
              opacity=".63"
            />
          </g>
        </svg>

        {/* Decoupled lightweight animated overlay SVG (glints, clouds, chimney smoke, shooting star) */}
        <svg
          aria-hidden="true"
          className="ny-b-backdrop ny-b-anim-layer"
          viewBox="0 0 790 280"
          fill="none"
          preserveAspectRatio="none"
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
        >
          <defs>
            <clipPath id={`${id}skyClip`}>
              <path
                className="ny-b-distant"
                d="M-40 0H880V160L757 95 734 113 678 67 600 139 575 124 548 136 466 66 364 142 331 117 296 135 231 87 130 155 56 115 -40 192Z"
              />
            </clipPath>
          </defs>

          <g className="ny-b-sky-dust">
            {GLINTS.map(([x, y, r], i) => (
              <path
                key={i}
                className="ny-b-glint"
                style={{ animationDelay: `-${i * 0.67}s` }}
                transform={`translate(${x} ${y}) scale(${r / 6})`}
                d="M0-8Q0 0-6 0 0 0 0 8 0 0 6 0 0 0 0-8Z"
                fill="#fffbd4"
              />
            ))}
          </g>

          <g className="ny-b-orbit">
            <g className="ny-b-night-only">
              <path
                className="ny-b-glint"
                d="M412 35q1 7 7 7-6 0-7 7-1-7-7-7 6 0 7-7Z"
                fill="#FFF3C9"
              />
            </g>
          </g>

          <g clipPath={`url(#${id}skyClip)`}>
            <g className="ny-b-clouds" fill="var(--ny-cloud)">
              <path d="M161 72h140c-5-6-18-8-24-6-10-13-25-14-37-10-11-17-37-16-55 6-9 0-18 4-24 10Z" />
              <path d="M533 101h198q-4-11-31-10c-14-24-44-22-59-11-17-36-61-28-78 6q-22 0-30 15Z" />
              <path d="M433 91h71q-3-6-18-7c-8-12-28-10-34 0q-12 1-19 7Z" />
            </g>
          </g>

          <g className="ny-b-nearby">
            <g className="ny-b-cabin">
              <g className="ny-b-smoke" fill="none" stroke="#d7ecff" strokeLinecap="round" opacity=".65">
                <path d="M44 -2q8-6 0-14t0-12" strokeWidth="3" />
                <path d="M49 -31q8-4 2-12" strokeWidth="2" />
              </g>
            </g>
          </g>

          <g className="ny-b-shooting-star">
            <path d="m299 46 74-27-70 29Z" fill="white" />
            <circle cx="301" cy="47" r="2" fill="white" />
          </g>
        </svg>

        <button
          className={`ny-b-bear-touch ${wave ? 'is-waving' : ''}`}
          aria-label="Поприветствовать мишку"
          type="button"
          onClick={() => setWave((v) => v + 1)}
        >
          <BearArt />
          <svg className="ny-b-greeting" aria-hidden="true" viewBox="0 0 48 48">
            <path
              d="M24 42S4 29 4 15.5C4 5 18 1 24 12 30 1 44 5 44 15.5 44 29 24 42 24 42Z"
              fill="#FF9E8D"
            />
          </svg>
        </button>

        {showSnow && (
          <div className="ny-b-flakes" aria-hidden="true">
            {SNOW_FLAKES.map((sf, i) => (
              <i
                key={i}
                style={{
                  left: sf.left,
                  width: sf.width,
                  animationDuration: sf.duration,
                  animationDelay: sf.delay,
                }}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
});

/**
 * Articulated 8-layer snowy Chinese pavilion/house for "Небесный Восток" (Guofeng).
 * Mirrors EPOS-Bear's exact layer rig, day-change parallax, 37 falling snowflakes,
 * drifting mist/clouds, rising smoke, warm window glow, swaying lanterns, fireworks,
 * and tap-to-greet spring animation (1650 ms).
 */
function GuofengPineBonsai({ x, y, scale = 1, flip = false }) {
  const sx = flip ? -scale : scale;
  return (
    <g transform={`translate(${x} ${y}) scale(${sx} ${scale})`}>
      {/* Curved dark trunk */}
      <path
        d="M0 0 C-2 -14, -10 -22, -4 -34 C1 -43, -12 -49, -20 -54 M-4 -34 C6 -40, 14 -39, 22 -44"
        stroke="#1C2744"
        strokeWidth="6.5"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M0 0 C-2 -14, -10 -22, -4 -34 C1 -43, -12 -49, -20 -54"
        stroke="#3A4B78"
        strokeWidth="2.2"
        strokeLinecap="round"
        fill="none"
        opacity=".65"
      />
      {/* Pine foliage pads */}
      <ellipse cx="-22" cy="-55" rx="22" ry="8.5" fill="#17385C" />
      <ellipse cx="22" cy="-45" rx="19" ry="7.5" fill="#143254" />
      <ellipse cx="-2" cy="-68" rx="24" ry="9" fill="#1C426B" />
      <ellipse cx="-32" cy="-42" rx="14" ry="6" fill="#122B4A" />
      {/* Thick moonlit snow caps */}
      <path d="M-42 -56 C-34 -65, -10 -66, -2 -55 C-12 -52, -32 -51, -42 -56Z" fill="#D4E8FF" />
      <path d="M4 -46 C12 -54, 32 -54, 40 -45 C30 -42, 13 -42, 4 -46Z" fill="#C4DDFB" />
      <path d="M-24 -69 C-14 -80, 10 -80, 20 -68 C9 -64, -12 -64, -24 -69Z" fill="#EAF4FF" />
      <path d="M-44 -43 C-38 -49, -25 -49, -19 -42 C-27 -40, -37 -40, -44 -43Z" fill="#BCD6F6" />
    </g>
  );
}

function GuofengFirework({ cx, cy, r = 24, delay = '0s', dur = '7.5s' }) {
  const rays = 12;
  return (
    <g className="ny-gf-firework" style={{ animationDelay: delay, animationDuration: dur }} transform={`translate(${cx} ${cy})`}>
      {Array.from({ length: rays }, (_, i) => {
        const ang = (i * 360) / rays;
        const inner = r * 0.25;
        const outer = i % 2 === 0 ? r : r * 0.72;
        return (
          <line
            key={i}
            transform={`rotate(${ang})`}
            x1="0"
            y1={-inner}
            x2="0"
            y2={-outer}
            stroke={i % 2 === 0 ? '#FFE8A3' : '#F4C668'}
            strokeWidth={i % 2 === 0 ? '1.35' : '1.0'}
            strokeLinecap="round"
          />
        );
      })}
      <circle cx="0" cy="0" r="2.2" fill="#FFF7DA" />
    </g>
  );
}

const GuofengHouseArt = memo(function GuofengHouseArt() {
  const rawId = useId();
  const id = rawId.replace(/:/g, '');
  return (
    <svg
      aria-hidden="true"
      className="ny-gf-house"
      viewBox="0 0 260 228"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id={`${id}wood`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#6D4433" />
          <stop offset="1" stopColor="#3B231D" />
        </linearGradient>
        <linearGradient id={`${id}roof`} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#1D2E5E" />
          <stop offset="1" stopColor="#0D1636" />
        </linearGradient>
        <linearGradient id={`${id}snow`} x1=".1" y1="0" x2=".8" y2="1">
          <stop stopColor="#F5FAFF" />
          <stop offset=".6" stopColor="#D6E6FF" />
          <stop offset="1" stopColor="#9ABCEB" />
        </linearGradient>
        <linearGradient id={`${id}win`} x1=".5" y1="0" x2=".5" y2="1">
          <stop stopColor="#FFF2B8" />
          <stop offset=".55" stopColor="#FFC864" />
          <stop offset="1" stopColor="#EA8E34" />
        </linearGradient>
        <radialGradient id={`${id}hearthGlow`}>
          <stop offset="0%" stopColor="#FFE08C" stopOpacity=".85" />
          <stop offset="52%" stopColor="#FFBE5C" stopOpacity=".42" />
          <stop offset="100%" stopColor="#FF9E44" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}gold`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#FCE7AD" />
          <stop offset="1" stopColor="#C99842" />
        </linearGradient>
        <radialGradient id={`${id}lntGlow`}>
          <stop stopColor="#FFB85C" stopOpacity=".82" />
          <stop offset=".45" stopColor="#FF723B" stopOpacity=".32" />
          <stop offset="1" stopColor="#FF5228" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}lntBody`} cx=".4" cy=".35" r=".7">
          <stop stopColor="#FFD284" />
          <stop offset=".35" stopColor="#FF7B3E" />
          <stop offset="1" stopColor="#B82B24" />
        </radialGradient>
      </defs>

      {/* Layer 01: Ground Shadow */}
      <ellipse cx="130" cy="212" rx="104" ry="11" fill="#040B29" opacity=".52" />

      {/* Layer 02: Rising Warm Chimney / Incense Smoke */}
      <g className="ny-gf-smoke" fill="none" stroke="#F6E5BD" strokeLinecap="round" opacity=".62">
        <path d="M168 48 q10 -10 1 -22 t 2 -20" strokeWidth="3.2" />
        <path d="M174 36 q8 -8 1 -16" strokeWidth="2.1" opacity=".75" />
      </g>

      {/* Layer 03: Stone Plinth & Snow-dusted Steps */}
      <g className="ny-gf-layer-plinth">
        <path d="M36 196 L224 196 L232 210 L28 210 Z" fill="#41527A" />
        <path d="M34 192 L226 192 L226 198 L34 198 Z" fill="#6F86B4" />
        {/* Side fence/railings */}
        <path d="M40 176 L92 176 M40 184 L92 184 M168 176 L220 176 M168 184 L220 184" stroke="#8C6247" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M44 170 V192 M66 172 V192 M88 172 V192 M172 172 V192 M194 172 V192 M216 170 V192" stroke="#5A3929" strokeWidth="3.2" strokeLinecap="round" />
        {/* Central staircase */}
        <path d="M100 192 H160 L170 214 H90 Z" fill="#556B96" />
        <path d="M97 196 H163 M94 202 H166 M92 208 H168" stroke="#CBDFFF" strokeWidth="2.4" strokeLinecap="round" opacity=".88" />
        {/* Plinth snow cap */}
        <path d="M26 208 Q58 202 88 210 L88 214 H26 Z M172 210 Q204 202 234 208 V214 H172 Z" fill={`url(#${id}snow)`} />
      </g>

      {/* Layer 04: Lower Hall + Glowing Lattice Windows */}
      <g className="ny-gf-layer-hall">
        <rect x="48" y="132" width="164" height="60" fill={`url(#${id}wood)`} />
        {/* Pillars */}
        <rect x="48" y="132" width="9" height="60" fill="#4E2D22" />
        <rect x="92" y="132" width="8" height="60" fill="#5B3628" />
        <rect x="160" y="132" width="8" height="60" fill="#5B3628" />
        <rect x="203" y="132" width="9" height="60" fill="#4E2D22" />
        {/* Soft opacity-animated warm hearth glow (replaces 60fps software drop-shadow filter) */}
        <g className="ny-gf-hearth-glow" pointerEvents="none">
          <ellipse cx="74.5" cy="160" rx="24" ry="27" fill={`url(#${id}hearthGlow)`} />
          <ellipse cx="130" cy="165" rx="37" ry="36" fill={`url(#${id}hearthGlow)`} />
          <ellipse cx="185.5" cy="160" rx="24" ry="27" fill={`url(#${id}hearthGlow)`} />
        </g>
        {/* Glowing shoji windows & doors */}
        <g className="ny-gf-windows">
          <rect x="61" y="142" width="27" height="36" rx="2" fill={`url(#${id}win)`} />
          <rect x="106" y="140" width="48" height="50" rx="2" fill={`url(#${id}win)`} />
          <rect x="172" y="142" width="27" height="36" rx="2" fill={`url(#${id}win)`} />
        </g>
        {/* Lattice mullions */}
        <path
          d="M70 142V178 M79 142V178 M61 154H88 M61 166H88
             M118 140V190 M130 140V190 M142 140V190 M106 154H154 M106 168H154 M106 180H154
             M181 142V178 M190 142V178 M172 154H199 M172 166H199"
          stroke="#4F2C1E"
          strokeWidth="1.9"
        />
        {/* Decorative wooden eaves beam */}
        <rect x="42" y="130" width="176" height="7" rx="2" fill="#3B231B" />
        <path d="M46 135 H214" stroke={`url(#${id}gold)`} strokeWidth="1.5" opacity=".72" />
      </g>

      {/* Layer 05: Lower Upturned Roof + Thick Snow Blanket */}
      <g className="ny-gf-layer-roof1">
        <path
          d="M16 133 Q40 132 58 106 H202 Q220 132 244 133 Q232 140 218 139 H42 Q28 140 16 133 Z"
          fill={`url(#${id}roof)`}
        />
        {/* Thick snow on lower roof */}
        <path
          d="M16 131 Q42 128 60 103 Q130 98 200 103 Q218 128 244 131 Q230 134 214 130 Q180 124 130 127 Q80 124 46 130 Q30 134 16 131 Z"
          fill={`url(#${id}snow)`}
        />
        {/* Golden eave trim */}
        <path
          d="M16 133 Q28 140 44 137 H216 Q232 140 244 133"
          stroke={`url(#${id}gold)`}
          strokeWidth="2.1"
          strokeLinecap="round"
          fill="none"
        />
        {/* Curved tip highlights */}
        <circle cx="16" cy="131" r="2.6" fill="#F6DC9D" />
        <circle cx="244" cy="131" r="2.6" fill="#F6DC9D" />
      </g>

      {/* Layer 06: Upper Pavilion Tier */}
      <g className="ny-gf-layer-upper">
        {/* Balcony rail */}
        <rect x="66" y="96" width="128" height="10" rx="1.5" fill="#4B2B21" />
        <path d="M68 95 H192 M78 95 V106 M96 95 V106 M114 95 V106 M130 95 V106 M146 95 V106 M164 95 V106 M182 95 V106" stroke="#C7984E" strokeWidth="1.4" opacity=".8" />
        {/* Upper wall */}
        <rect x="76" y="64" width="108" height="33" fill={`url(#${id}wood)`} />
        <g className="ny-gf-hearth-glow" pointerEvents="none">
          <ellipse cx="98" cy="82" rx="20" ry="19" fill={`url(#${id}hearthGlow)`} />
          <ellipse cx="130" cy="82" rx="20" ry="19" fill={`url(#${id}hearthGlow)`} />
          <ellipse cx="162" cy="82" rx="20" ry="19" fill={`url(#${id}hearthGlow)`} />
        </g>
        <g className="ny-gf-windows">
          <rect x="86" y="70" width="24" height="24" rx="1.5" fill={`url(#${id}win)`} />
          <rect x="118" y="70" width="24" height="24" rx="1.5" fill={`url(#${id}win)`} />
          <rect x="150" y="70" width="24" height="24" rx="1.5" fill={`url(#${id}win)`} />
        </g>
        <path
          d="M94 70V94 M102 70V94 M86 82H110
             M126 70V94 M134 70V94 M118 82H142
             M158 70V94 M166 70V94 M150 82H174"
          stroke="#4E2B1E"
          strokeWidth="1.5"
        />
        {/* Golden plaque */}
        <rect x="113" y="59" width="34" height="10" rx="2" fill="#2A1714" stroke={`url(#${id}gold)`} strokeWidth="1.4" />
        <path d="M122 64 H138" stroke="#F6DC9D" strokeWidth="1.6" strokeLinecap="round" opacity=".85" />
      </g>

      {/* Layer 07: Upper Sweeping Pagoda Roof + Golden Finial Spire */}
      <g className="ny-gf-layer-roof2">
        <path
          d="M46 65 Q82 60 130 22 Q178 60 214 65 Q200 72 184 70 H76 Q60 72 46 65 Z"
          fill={`url(#${id}roof)`}
        />
        <path
          d="M45 63 Q82 57 130 19 Q178 57 215 63 Q198 66 180 61 Q154 55 130 49 Q106 55 80 61 Q62 66 45 63 Z"
          fill={`url(#${id}snow)`}
        />
        <path
          d="M46 65 Q60 72 76 69 H184 Q200 72 214 65"
          stroke={`url(#${id}gold)`}
          strokeWidth="2.1"
          strokeLinecap="round"
          fill="none"
        />
        {/* Finial spire */}
        <g className="ny-gf-finial">
          <path d="M124 22 Q130 14 136 22 Z" fill={`url(#${id}gold)`} />
          <circle cx="130" cy="14" r="4.6" fill={`url(#${id}gold)`} />
          <path d="M130 10 V2" stroke="#FCE7AD" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="130" cy="2" r="2" fill="#FFF7DE" />
        </g>
        <circle cx="45" cy="63" r="2.4" fill="#F6DC9D" />
        <circle cx="215" cy="63" r="2.4" fill="#F6DC9D" />
      </g>

      {/* Layer 08: Swaying Hanging Red Palace Lanterns */}
      <g className="ny-gf-lantern-l">
        <circle cx="42" cy="153" r="24" fill={`url(#${id}lntGlow)`} />
        <line x1="42" y1="136" x2="42" y2="143" stroke="#E8C872" strokeWidth="1.6" />
        <rect x="37" y="142" width="10" height="3.2" rx="1" fill="#E8C872" />
        <ellipse cx="42" cy="153" rx="10.5" ry="9.2" fill={`url(#${id}lntBody)`} />
        <path d="M36 146 Q33 153 36 160 M42 144 V162 M48 146 Q51 153 48 160" stroke="#9F1E1B" strokeWidth="1" fill="none" opacity=".55" />
        <rect x="37" y="160.5" width="10" height="2.8" rx="1" fill="#E8C872" />
        <line x1="42" y1="163.5" x2="42" y2="173" stroke="#F04A3A" strokeWidth="2" strokeLinecap="round" />
      </g>
      <g className="ny-gf-lantern-r">
        <circle cx="218" cy="153" r="24" fill={`url(#${id}lntGlow)`} />
        <line x1="218" y1="136" x2="218" y2="143" stroke="#E8C872" strokeWidth="1.6" />
        <rect x="213" y="142" width="10" height="3.2" rx="1" fill="#E8C872" />
        <ellipse cx="218" cy="153" rx="10.5" ry="9.2" fill={`url(#${id}lntBody)`} />
        <path d="M212 146 Q209 153 212 160 M218 144 V162 M224 146 Q227 153 224 160" stroke="#9F1E1B" strokeWidth="1" fill="none" opacity=".55" />
        <rect x="213" y="160.5" width="10" height="2.8" rx="1" fill="#E8C872" />
        <line x1="218" y1="163.5" x2="218" y2="173" stroke="#F04A3A" strokeWidth="2" strokeLinecap="round" />
      </g>
    </svg>
  );
});

export const NewYearGuofengPavilionScene = memo(function NewYearGuofengPavilionScene({ showSnow = true, dayIso = '', isPaused = false }) {
  const rawId = useId();
  const id = rawId.replace(/:/g, '');
  const [wave, setWave] = useState(0);
  const shift = nyParallaxShift(dayIso);

  useEffect(() => {
    if (!wave) return undefined;
    const t = window.setTimeout(() => setWave(0), 1650);
    return () => window.clearTimeout(t);
  }, [wave]);

  return (
    <div className={`ny-b-winter ny-gf-winter${isPaused ? ' ny-b-paused' : ''}`} style={{ '--ny-shift': shift }}>
      <div className="ny-b-scene-canvas">
        {/* Static Guofeng night landscape SVG (zero animated children) */}
        <svg
          aria-hidden="true"
          className="ny-b-backdrop ny-gf-backdrop"
          viewBox="0 0 790 280"
          fill="none"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id={`${id}sky`} x1="0" x2=".05" y2="1">
              <stop stopColor="#03071E" />
              <stop offset=".38" stopColor="#0A1B4D" />
              <stop offset=".72" stopColor="#16347A" />
              <stop offset="1" stopColor="#2A539B" />
            </linearGradient>
            <radialGradient id={`${id}moonGlow`}>
              <stop stopColor="#FFE9A3" stopOpacity=".65" />
              <stop offset=".45" stopColor="#9EC4FF" stopOpacity=".22" />
              <stop offset="1" stopColor="#0A1B4D" stopOpacity="0" />
            </radialGradient>
            <radialGradient id={`${id}warmGlow`}>
              <stop stopColor="#FF9E44" stopOpacity=".26" />
              <stop offset="1" stopColor="#0A1B4D" stopOpacity="0" />
            </radialGradient>
            <linearGradient id={`${id}snow1`} x1="0" y1="0" x2="1" y2=".4">
              <stop stopColor="#1C3975" />
              <stop offset=".55" stopColor="#4F79C2" />
              <stop offset="1" stopColor="#B8D5FF" />
            </linearGradient>
            <linearGradient id={`${id}snow2`} x1=".2" y1="0" x2=".8" y2="1">
              <stop stopColor="#6B94D8" />
              <stop offset=".6" stopColor="#B9D5FF" />
              <stop offset="1" stopColor="#E6F2FF" />
            </linearGradient>
          </defs>

          {/* Deep sapphire night sky */}
          <path fill={`url(#${id}sky)`} d="M0 0h790v280H0Z" />
          <ellipse cx="555" cy="182" rx="220" ry="90" fill={`url(#${id}warmGlow)`} />

          {/* Static starfield */}
          <g className="ny-b-sky-dust">
            {SKY_DUST.map((s, i) => (
              <circle
                key={i}
                cx={s.cx}
                cy={s.cy}
                r={s.r}
                opacity={s.opacity * 0.9}
                fill={i % 4 === 0 ? '#FFE9B5' : '#FFFFFF'}
              />
            ))}
          </g>

          {/* Crescent moon with day-change parallax */}
          <g className="ny-b-orbit">
            <circle cx="386" cy="56" r="76" fill={`url(#${id}moonGlow)`} />
            <path d="M394 24a30 30 0 1 0 21 39 27 27 0 0 1-21-39Z" fill="#FFF2BF" />
          </g>

          {/* Distant snowy mountain peaks (parallax 4*shift) */}
          <g className="ny-b-distant">
            <path
              d="M-10 198 L65 138 L138 176 L248 106 L318 158 L388 122 L455 162 L528 108 L602 162 L668 96 L748 152 L820 132 V280 H-10 Z"
              fill="#18326F"
            />
            <path
              d="M248 106 L318 158 L272 152 L248 126 Z M388 122 L455 162 L412 160 L388 138 Z M528 108 L602 162 L560 156 L528 128 Z M668 96 L748 152 L702 146 L668 118 Z"
              fill="#6C95DC"
              opacity=".56"
            />
            <path
              d="M0 190 Q120 148 250 184 T520 176 Q660 154 810 188 V280 H0 Z"
              fill="#12275A"
            />
          </g>

          {/* Near ridge + Chinese pine bonsais (parallax 2*shift) */}
          <g className="ny-b-nearby">
            <path d="M0 202 Q160 174 335 206 T680 198 Q740 190 810 206 V280 H0 Z" fill={`url(#${id}snow1)`} />
            <GuofengPineBonsai x={392} y={222} scale={0.76} />
            <GuofengPineBonsai x={662} y={228} scale={0.92} flip />
            <path d="M120 280 Q290 210 470 226 Q620 202 800 228 V280 Z" fill={`url(#${id}snow2)`} opacity=".9" />
          </g>

          {/* Foreground snowbank edge fading to #08153e */}
          <path d="M0 226 Q180 210 385 236 T810 222 V280 H0 Z" fill="#0A1B47" opacity=".76" />
        </svg>

        {/* Decoupled lightweight animated overlay SVG (glints, fireworks, clouds, shooting star) */}
        <svg
          aria-hidden="true"
          className="ny-b-backdrop ny-gf-backdrop ny-b-anim-layer"
          viewBox="0 0 790 280"
          fill="none"
          preserveAspectRatio="none"
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
        >
          <defs>
            <clipPath id={`${id}gfSkyClip`}>
              <path
                className="ny-b-distant"
                d="M-40 0H860V132L820 132 748 152 668 96 602 162 528 108 455 162 388 122 318 158 248 106 138 176 65 138 -40 222Z"
              />
            </clipPath>
          </defs>

          <g className="ny-b-sky-dust">
            {GLINTS.map(([x, y, r], i) => (
              <path
                key={i}
                className="ny-b-glint"
                style={{ animationDelay: `-${i * 0.67}s` }}
                transform={`translate(${x} ${y}) scale(${r / 6})`}
                d="M0-8Q0 0-6 0 0 0 0 8 0 0 6 0 0 0 0-8Z"
                fill={i % 2 === 0 ? '#FFE9A6' : '#FFFFFF'}
              />
            ))}
          </g>

          {/* Soft golden New Year firework bursts */}
          <GuofengFirework cx={648} cy={48} r={30} delay="-1.2s" dur="7.6s" />
          <GuofengFirework cx={686} cy={78} r={19} delay="-4.1s" dur="8.8s" />

          <g className="ny-b-orbit">
            <path
              className="ny-b-glint"
              d="M412 31q1 7 7 7-6 0-7 7-1-7-7-7 6 0 7-7Z"
              fill="#FFF2BF"
            />
          </g>

          {/* Drifting clouds clipped cleanly above mountains */}
          <g clipPath={`url(#${id}gfSkyClip)`}>
            <g className="ny-b-clouds" fill="#9BB8F2" opacity=".18">
              <path d="M161 72h140c-5-6-18-8-24-6-10-13-25-14-37-10-11-17-37-16-55 6-9 0-18 4-24 10Z" />
              <path d="M510 104h200q-4-11-31-10c-14-24-44-22-59-11-17-36-61-28-78 6q-22 0-32 15Z" />
              <path d="M380 116h86q-3-7-22-8c-9-13-32-11-40 0q-14 1-24 8Z" />
            </g>
          </g>

          {/* Shooting star */}
          <g className="ny-b-shooting-star">
            <path d="m299 46 74-27-70 29Z" fill="#FFF0C4" />
            <circle cx="301" cy="47" r="2" fill="#FFF7DE" />
          </g>
        </svg>

        {/* Interactive 8-layer snowy Chinese house (replaces bear in Guofeng style) */}
        <button
          className={`ny-b-bear-touch ny-gf-house-touch ${wave ? 'is-waving' : ''}`}
          aria-label="Поприветствовать пагоду"
          type="button"
          onClick={() => setWave((v) => v + 1)}
        >
          <GuofengHouseArt />
          <svg className="ny-b-greeting ny-gf-greeting" aria-hidden="true" viewBox="0 0 48 48">
            <path
              d="M24 3 C26 15, 33 22, 45 24 C33 26, 26 33, 24 45 C22 33, 15 26, 3 24 C15 22, 22 15, 24 3 Z"
              fill="#F6DC9D"
            />
          </svg>
        </button>

        {/* Exact 37 archive snowflakes (mix of white & warm gold) */}
        {showSnow && (
          <div className="ny-b-flakes" aria-hidden="true">
            {SNOW_FLAKES.map((sf, i) => (
              <i
                key={i}
                className={sf.gold ? 'is-gold' : undefined}
                style={{
                  left: sf.left,
                  width: sf.width,
                  animationDuration: sf.duration,
                  animationDelay: sf.delay,
                }}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
});

/** Exact 7-loop wavy progress indicator from EPOS-Bear.zip (art/wave.svg) */
export function NewYearWaveProgress({ completed = 0, total = 0, fraction = null }) {
  const rawId = useId();
  const clipId = `${rawId.replace(/:/g, '')}w`;
  const loops = 7;
  const width = loops * 20;
  const frac =
    fraction != null
      ? Math.max(0, Math.min(1, fraction))
      : total > 0
        ? Math.max(0, Math.min(1, completed / total))
        : 0;
  const path = Array.from(
    { length: loops },
    (_, i) => `C${4 + i * 20} 0 ${6 + i * 20} 0 ${10 + i * 20} 6S${16 + i * 20} 12 ${20 + i * 20} 6`
  ).join(' ');

  return (
    <div className="ny-b-progress">
      <svg
        aria-hidden="true"
        className="ny-b-wavy"
        viewBox={`0 0 ${width + 6} 12`}
        preserveAspectRatio="none"
        fill="none"
      >
        <defs>
          <clipPath id={clipId}>
            <rect
              className="ny-b-wavy-clip"
              x="0"
              y="-1"
              height="15"
              width={(width + 6) * frac}
            />
          </clipPath>
        </defs>
        <path
          d={`M3 6H${width + 3}`}
          stroke="currentColor"
          opacity=".28"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <g clipPath={`url(#${clipId})`}>
          <path
            d={`M0 6${path}`}
            transform="translate(3 0)"
            stroke="currentColor"
            strokeWidth="4"
            strokeLinecap="round"
          />
        </g>
      </svg>
      <strong>
        {completed} из {total}
      </strong>
    </div>
  );
}

/** Crisp Material Symbols icons matching EPOS-Bear.zip/src/icons */
export function NewYearCardIcon({ name = 'down', size = 20 }) {
  const paths = {
    left: 'm406-481 177 177q9 9 8.5 21t-9.5 21q-9 9-21.5 9t-21.5-9L341-460q-5-5-7-10t-2-11q0-6 2-11t7-10l199-199q9-9 21.5-9t21.5 9q9 9 9 21.5t-9 21.5L406-481Z',
    right:
      'M530-481 353-658q-9-9-8.5-21t9.5-21q9-9 21.5-9t21.5 9l198 198q5 5 7 10t2 11q0 6-2 11t-7 10L396-261q-9 9-21 8.5t-21-9.5q-9-9-9-21.5t9-21.5l176-176Z',
    down: 'M469-358q-5-2-10-7L261-563q-9-9-8.5-21.5T262-606q9-9 21.5-9t21.5 9l175 176 176-176q9-9 21-8.5t21 9.5q9 9 9 21.5t-9 21.5L501-365q-5 5-10 7t-11 2q-6 0-11-2Z',
  };
  return (
    <span className="ny-b-icon" aria-hidden="true" style={{ width: size, height: size }}>
      <svg viewBox="0 -960 960 960" width={size} height={size}>
        <path d={paths[name] || paths.down} fill="currentColor" stroke="currentColor" strokeWidth="18" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
