import React, { memo, useId } from 'react';

/* =========================================================================
   ЮВЕЛИРНАЯ ЖИВАЯ БИБЛИОТЕКА КИТАЙСКОЙ ГРАФИКИ «НЕБЕСНЫЙ ВОСТОК»
   Детальная реконструкция мотивов с примеров + сквозная анимация элементов
   ========================================================================= */

/* Многоярусные пушистые веера сосновой хвои с золотой каймой */
const PINE_FANS = [
  { cx: 48, cy: 132, s: 1.15 },
  { cx: 92, cy: 116, s: 0.94 },
  { cx: 132, cy: 136, s: 0.82 },
  { cx: 68, cy: 174, s: 0.96 },
  { cx: 368, cy: 234, s: 1.05 },
  { cx: 332, cy: 256, s: 0.88 },
  { cx: 374, cy: 432, s: 1.08 },
  { cx: 332, cy: 416, s: 0.9 },
  { cx: 292, cy: 434, s: 0.76 },
  { cx: 56, cy: 616, s: 1.0 },
  { cx: 98, cy: 640, s: 0.82 },
];

const MEIHUA_CLUSTERS = [
  [104, 152, 1.1], [142, 126, 0.9], [174, 114, 0.78], [156, 178, 0.85],
  [298, 224, 0.9], [340, 214, 0.98], [312, 266, 0.78],
  [284, 396, 1.0], [254, 418, 0.82], [318, 492, 0.94], [354, 468, 0.8],
  [82, 594, 0.96], [116, 616, 0.82], [52, 650, 0.88], [198, 566, 0.72],
];

/* 1. Живое многослойное панно фона (Фото 1: облака, шлейфы, хвойные веера, решётка, сфера) */
export const GuofengBackdrop = memo(function GuofengBackdrop() {
  return (
  <svg
    viewBox="0 0 420 860"
    fill="none"
    preserveAspectRatio="xMidYMid slice"
    aria-hidden="true"
    style={{
      position: 'absolute',
      inset: 0,
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
      zIndex: 0,
      transform: 'translate3d(0, 0, 0)',
      contain: 'strict',
    }}
  >
    <defs>
      <radialGradient id="gf_bg_jade" cx="50%" cy="32%" r="76%">
        <stop offset="0%" stopColor="#1B2CC1" />
        <stop offset="36%" stopColor="#3D518C" />
        <stop offset="76%" stopColor="#091540" />
        <stop offset="100%" stopColor="#020024" />
      </radialGradient>
      <radialGradient id="gf_crimson_aura" cx="50%" cy="95%" r="58%">
        <stop offset="0%" stopColor="#1B2CC1" stopOpacity="0.56" />
        <stop offset="52%" stopColor="#091540" stopOpacity="0.28" />
        <stop offset="100%" stopColor="#091540" stopOpacity="0" />
      </radialGradient>
      <linearGradient id="gf_ivory_cloud" x1="0" y1="0" x2="0.85" y2="1">
        <stop offset="0%" stopColor="#FFFBEF" />
        <stop offset="48%" stopColor="#F2E2BE" />
        <stop offset="100%" stopColor="#D3B47C" />
      </linearGradient>
      <linearGradient id="gf_turq_cloud" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#00D4FF" />
        <stop offset="52%" stopColor="#3D518C" />
        <stop offset="100%" stopColor="#162872" />
      </linearGradient>
      <linearGradient id="gf_pine_fan" x1="0.5" y1="0" x2="0.5" y2="1">
        <stop offset="0%" stopColor="#00D4FF" />
        <stop offset="50%" stopColor="#4D6BC4" />
        <stop offset="100%" stopColor="#122266" />
      </linearGradient>
      <linearGradient id="gf_wood_pillar" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#1A0C06" />
        <stop offset="50%" stopColor="#3B1F11" />
        <stop offset="100%" stopColor="#120703" />
      </linearGradient>
      <pattern id="gf_seigaiha" width="44" height="22" patternUnits="userSpaceOnUse">
        <path d="M0 22 A22 22 0 0 1 44 22" stroke="#ABD2FA" strokeWidth="0.65" strokeOpacity="0.12" fill="none" />
        <path d="M8 22 A14 14 0 0 1 36 22" stroke="#ABD2FA" strokeWidth="0.6" strokeOpacity="0.1" fill="none" />
        <path d="M15 22 A7 7 0 0 1 29 22" stroke="#F6DC9D" strokeWidth="0.55" strokeOpacity="0.1" fill="none" />
      </pattern>
      
    </defs>

    {/* Нефритово-бирюзовый градиент + чешуйчатая парча + лаковое свечение */}
    <rect width="420" height="860" fill="url(#gf_bg_jade)" />
    <rect width="420" height="860" fill="url(#gf_seigaiha)" />
    <rect width="420" height="860" fill="url(#gf_crimson_aura)" />

    {/* Небесная астролябия Багуа */}
    <g opacity="0.22" stroke="#F6DC9D" strokeWidth="0.95">
      <circle cx="210" cy="350" r="188" />
      <circle cx="210" cy="350" r="175" strokeDasharray="3 5" />
      <circle cx="210" cy="350" r="136" />
      <circle cx="210" cy="350" r="92" strokeDasharray="6 4" />
      {[0, 45, 90, 135].map((deg) => (
        <line
          key={deg}
          x1="210"
          y1="162"
          x2="210"
          y2="196"
          transform={`rotate(${deg} 210 350)`}
        />
      ))}
      {[180, 225, 270, 315].map((deg) => (
        <line
          key={deg}
          x1="210"
          y1="162"
          x2="210"
          y2="196"
          transform={`rotate(${deg} 210 350)`}
        />
      ))}
    </g>

    {/* Левая резная деревянная решётка павильона (Фото 1: красно-золотая инкрустация) */}
    <g opacity="0.9">
      <rect x="4" y="64" width="30" height="710" fill="url(#gf_wood_pillar)" stroke="#C89B4F" strokeWidth="1.4" />
      <rect x="8.5" y="68" width="21" height="702" fill="none" stroke="#8A6126" strokeWidth="0.85" />
      <path d="M19 68V768" stroke="#D8AA57" strokeWidth="1.2" />
      {[96, 140, 184, 228, 272, 316, 360, 404, 448, 492, 536, 580, 624, 668, 712, 756].map((y, idx) => (
        <g key={y}>
          <path d={`M4 ${y}H34`} stroke="#E8C872" strokeWidth="1.35" />
          <rect
            x="11"
            y={y - 30}
            width="16"
            height="22"
            fill={idx % 2 === 0 ? 'rgba(27, 44, 193, 0.52)' : 'rgba(61, 81, 140, 0.46)'}
            stroke="#D8AA57"
            strokeWidth="0.85"
          />
          <path d={`M11 ${y - 23}H27 M11 ${y - 15}H27`} stroke="#F6DC9D" strokeWidth="0.7" strokeOpacity="0.65" />
        </g>
      ))}
    </g>

    {/* Правая парная резная рама */}
    <g opacity="0.58">
      <rect x="392" y="88" width="22" height="640" fill="url(#gf_wood_pillar)" stroke="#C89B4F" strokeWidth="1.1" />
      {[128, 188, 248, 308, 368, 428, 488, 548, 608, 668].map((y) => (
        <path key={y} d={`M392 ${y}H414`} stroke="#D8AA57" strokeWidth="1.15" />
      ))}
    </g>

    {/* Ветви сосны и сливы мэйхуа */}
    <g>
      <path d="M-10 226 C 34 202, 74 176, 122 132 C 144 112, 168 104, 194 98" stroke="#050B2E" strokeWidth="7.5" strokeLinecap="round" />
      <path d="M46 196 C 64 166, 62 140, 88 116" stroke="#050B2E" strokeWidth="4.2" strokeLinecap="round" />
      <path d="M98 156 C 126 160, 148 176, 168 172" stroke="#050B2E" strokeWidth="3.4" strokeLinecap="round" />

      <path d="M428 282 C 388 264, 356 238, 306 218" stroke="#050B2E" strokeWidth="6" strokeLinecap="round" />
      <path d="M360 248 C 344 268, 326 276, 302 276" stroke="#050B2E" strokeWidth="3.2" strokeLinecap="round" />

      <path d="M430 498 C 382 470, 348 432, 294 404 C 266 392, 246 396, 224 384" stroke="#050B2E" strokeWidth="6.6" strokeLinecap="round" />
      <path d="M364 452 C 346 476, 320 502, 290 516" stroke="#050B2E" strokeWidth="3.8" strokeLinecap="round" />

      <path d="M-8 688 C 32 664, 62 634, 108 604 C 128 590, 146 592, 164 584" stroke="#050B2E" strokeWidth="5.8" strokeLinecap="round" />

      {/* Многослойные пушистые кроны хвои (две ярусные волны на каждом пучке!) */}
      {PINE_FANS.map((c, idx) => (
        <g key={idx} transform={`translate(${c.cx},${c.cy}) scale(${c.s})`}>
          <path
            d="M-34 8 C-36 -5, -18 -14, -4 -9 C6 -19, 25 -15, 29 -2 C40 2, 37 15, 25 17 H-25 C-35 17, -37 11, -34 8Z"
            fill="url(#gf_pine_fan)"
            stroke="#E8C872"
            strokeWidth="1.3"
          />
          <path
            d="M-24 12 C-24 2, -10 -4, 0 2 C8 -5, 22 -1, 24 12 Z"
            fill="#3D518C"
            stroke="#F6DC9D"
            strokeWidth="0.9"
            opacity="0.88"
          />
          <path d="M-22 11 C-12 -1, 0 -3, 11 11 M-6 11 C4 -2, 14 0, 22 11" stroke="#F2F8FF" strokeWidth="0.85" strokeOpacity="0.6" />
        </g>
      ))}

      {/* 5-лепестковые цветы Мэйхуа */}
      {MEIHUA_CLUSTERS.map(([cx, cy, s], idx) => (
        <g key={idx} transform={`translate(${cx},${cy}) scale(${s})`}>
          {[0, 72, 144, 216, 288].map((a) => (
            <circle
              key={a}
              cx={Math.cos((a * Math.PI) / 180) * 4.5}
              cy={Math.sin((a * Math.PI) / 180) * 4.5}
              r="3.5"
              fill="#FFF9EB"
              stroke="#C89B4F"
              strokeWidth="0.7"
            />
          ))}
          <circle cx="0" cy="0" r="2.5" fill="#1B2CC1" />
          <circle cx="0" cy="0" r="1.05" fill="#F6DC9D" />
        </g>
      ))}
    </g>

    {/* Верхние облака Сяньюнь с многослойными шлейфами (Фото 1) */}
    <g>
      {/* Вложенные многоступенчатые шлейфы-скорости */}
      <rect x="-14" y="68" width="152" height="12" rx="6" fill="url(#gf_ivory_cloud)" stroke="#9C6B28" strokeWidth="1.4" />
      <rect x="6" y="71.5" width="102" height="4.5" rx="2.2" fill="#4D6BC4" stroke="#9C6B28" strokeWidth="0.8" />
      <rect x="34" y="85" width="138" height="9" rx="4.5" fill="url(#gf_turq_cloud)" stroke="#E8C872" strokeWidth="1.2" />
      <rect x="52" y="87.5" width="76" height="3.5" rx="1.7" fill="#FFF8E6" fillOpacity="0.7" />
      <rect x="-10" y="99" width="156" height="7" rx="3.5" fill="url(#gf_ivory_cloud)" stroke="#9C6B28" strokeWidth="1.15" />

      {/* Правое объёмное облако Сяньюнь с внутренними завитками */}
      <path
        d="M202 58 H358 C371 58 377 67 374 77 C387 80 393 92 387 102 C382 110 370 112 358 111 C349 123 331 126 319 118 C308 128 289 129 277 119 H214 C199 119 190 108 194 96 C182 92 179 79 188 70 C192 63 196 58 202 58Z"
        fill="url(#gf_ivory_cloud)"
        stroke="#8F6021"
        strokeWidth="2"
      />
      <path
        d="M208 64 H352 C361 64 365 70 363 77 M216 112 H274 M322 109 C331 116 342 113 347 104"
        stroke="#C89B4F"
        strokeWidth="1.2"
        strokeOpacity="0.82"
      />
      <path d="M232 86 C232 78 244 78 244 86 C244 92 235 92 235 88" stroke="#9C6B28" strokeWidth="1.35" strokeLinecap="round" />
      <path d="M328 88 C328 79 342 79 342 88 C342 95 332 95 332 89" stroke="#9C6B28" strokeWidth="1.35" strokeLinecap="round" />
      <rect x="256" y="79" width="58" height="5" rx="2.5" fill="#B8873A" fillOpacity="0.48" />
      <rect x="266" y="88" width="42" height="4" rx="2" fill="#B8873A" fillOpacity="0.38" />
    </g>

    {/* Средние облачные шлейфы */}
    <g opacity="0.86">
      <rect x="-12" y="344" width="96" height="7" rx="3.5" fill="url(#gf_ivory_cloud)" stroke="#9C6B28" strokeWidth="1.1" />
      <rect x="10" y="346" width="46" height="2.8" rx="1.4" fill="#4D6BC4" />
      <rect x="342" y="316" width="92" height="8" rx="4" fill="url(#gf_turq_cloud)" stroke="#E8C872" strokeWidth="1.1" />
      <rect x="332" y="574" width="102" height="7" rx="3.5" fill="url(#gf_ivory_cloud)" stroke="#9C6B28" strokeWidth="1.1" />
    </g>

    {/* Нижние облачные гряды Сяньюнь */}
    <g>
      <rect x="220" y="712" width="212" height="10" rx="5" fill="url(#gf_ivory_cloud)" stroke="#9C6B28" strokeWidth="1.35" />
      <rect x="256" y="714.5" width="120" height="4.5" rx="2" fill="#4D6BC4" fillOpacity="0.7" />
      <rect x="266" y="727" width="166" height="8" rx="4" fill="url(#gf_turq_cloud)" stroke="#E8C872" strokeWidth="1.2" />
      <path
        d="M-12 746 C 20 728, 56 736, 72 758 C 94 750, 124 762, 130 786 C 148 790, 162 808, 156 834 L-12 834Z"
        fill="url(#gf_turq_cloud)"
        stroke="#E8C872"
        strokeWidth="1.6"
      />
      <path d="M24 780 C24 770 38 770 38 780 C38 788 28 788 28 782 M74 796 C74 788 86 788 86 796 C86 802 78 802 78 798" stroke="#F6DC9D" strokeWidth="1.3" strokeLinecap="round" />
      <path
        d="M244 784 C 268 756, 318 752, 344 776 C 368 756, 408 764, 434 790 V870 H214 C218 832, 232 804, 244 784Z"
        fill="url(#gf_ivory_cloud)"
        stroke="#8F6021"
        strokeWidth="2"
      />
      <path d="M298 806 C298 795 316 795 316 806 C316 815 302 815 302 808" stroke="#9C6B28" strokeWidth="1.45" strokeLinecap="round" />
      <rect x="254" y="822" width="84" height="5" rx="2.5" fill="#B8873A" fillOpacity="0.45" />
    </g>
  </svg>
  );
});

/* 2. Изогнутая императорская кровля Пайлоу с пульсирующей жемчужиной */
export const GuofengPailouRoofCrest = memo(function GuofengPailouRoofCrest() {
  return (
  <svg
    viewBox="0 0 420 20"
    fill="none"
    preserveAspectRatio="none"
    aria-hidden="true"
    style={{
      position: 'absolute',
      top: 'var(--safe-top, 0px)',
      left: 0,
      right: 0,
      width: '100%',
      height: 15,
      pointerEvents: 'none',
      zIndex: 2,
    }}
  >
    <defs>
      <linearGradient id="gf_roof_grad" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#020024" />
        <stop offset="50%" stopColor="#16287C" />
        <stop offset="100%" stopColor="#020024" />
      </linearGradient>
    </defs>
    <path d="M0 3 Q26 11 66 11 H178 L210 2 L242 11 H354 Q394 11 420 3 V19 H0 Z" fill="url(#gf_roof_grad)" />
    <path d="M2 3 Q26 11 66 11 H178 L210 2 L242 11 H354 Q394 11 418 3" stroke="#F6DC9D" strokeWidth="1.6" />
    {[38, 62, 86, 110, 134, 158, 262, 286, 310, 334, 358, 382].map((x) => (
      <line key={x} x1={x} y1="11" x2={x} y2="19" stroke="#C89B4F" strokeWidth="1" strokeOpacity="0.58" />
    ))}
    <circle cx="210" cy="5.5" r="3.4" fill="#FFF2BE" stroke="#1E31CA" strokeWidth="1" />
  </svg>
  );
});

/* 3. Дворцовые фонарики 宫灯 */
export const GuofengLanternPendant = memo(function GuofengLanternPendant({ side = 'left' }) {
  return (
  <svg
    width="21"
    height="33"
    viewBox="0 0 28 46"
    fill="none"
    aria-hidden="true"
    style={{
      position: 'absolute',
      top: '100%',
      [side]: 6,
      zIndex: 18,
      pointerEvents: 'none',
    }}
  >
    <defs>
      <radialGradient id={`gf_ltn_${side}`} cx="50%" cy="46%" r="54%">
        <stop offset="0%" stopColor="#FFF1AA" />
        <stop offset="48%" stopColor="#4E72F5" />
        <stop offset="100%" stopColor="#122266" />
      </radialGradient>
    </defs>
    <path d="M14 0V7" stroke="#F6DC9D" strokeWidth="1.5" />
    <path d="M9 7H19L21 10H7Z" fill="#D8AA57" stroke="#091540" strokeWidth="0.9" />
    <ellipse cx="14" cy="20.5" rx="10" ry="10.5" fill={`url(#gf_ltn_${side})`} stroke="#F6DC9D" strokeWidth="1.4" />
    <ellipse cx="14" cy="20.5" rx="5.2" ry="10.2" stroke="#F6DC9D" strokeWidth="0.9" strokeOpacity="0.72" />
    <circle cx="14" cy="20.5" r="4.2" fill="#FFF7C8" />
    <path d="M5 17H23 M5 24H23" stroke="#F6DC9D" strokeWidth="0.7" strokeOpacity="0.55" />
    <rect x="9.5" y="30.5" width="9" height="3" rx="1" fill="#D8AA57" stroke="#091540" strokeWidth="0.8" />
    <circle cx="14" cy="35" r="2.1" fill="#00D4FF" stroke="#F6DC9D" strokeWidth="0.8" />
    <path d="M11.5 36.8V44 M14 37V45.5 M16.5 36.8V44" stroke="#7692FF" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
  );
});

/* 4. Резной уголок 回纹 + камень */
export const GuofengCorner = ({ pos = 'tl', size = 28, color = '#E8C872', gem = '#1B2CC1' }) => {
  const tr = { tl: '', tr: 'scale(-1, 1)', bl: 'scale(1, -1)', br: 'scale(-1, -1)' }[pos];
  const st = {
    tl: { top: 2, left: 2 },
    tr: { top: 2, right: 2 },
    bl: { bottom: 2, left: 2 },
    br: { bottom: 2, right: 2 },
  }[pos];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      style={{ position: 'absolute', pointerEvents: 'none', transform: tr, ...st, zIndex: 4 }}
    >
      <path d="M2 32V6L6 2H32" stroke={color} strokeWidth="1.6" />
      <path d="M2 20H11V11H20V2" stroke={color} strokeWidth="1.2" strokeOpacity="0.88" />
      <path d="M6 16V6H16" stroke="#FAF2E1" strokeWidth="0.9" strokeOpacity="0.72" />
      <path d="M14 26C14 21 21 21 21 15" stroke={color} strokeWidth="0.9" strokeOpacity="0.45" />
      <polygon points="7,4 10,7 7,10 4,7" fill={gem} stroke="#F6DC9D" strokeWidth="0.7" />
    </svg>
  );
};

/* 5. Выходящие за рамку крылатые застёжки-узоры как на игровых табличках (Фото 7/8) */
const GuofengWingFinial = ({ side = 'left' }) => (
  <svg
    width="16"
    height="38"
    viewBox="0 0 18 42"
    fill="none"
    aria-hidden="true"
    style={{
      position: 'absolute',
      top: '50%',
      [side]: -8,
      transform: `translateY(-50%) ${side === 'right' ? 'scaleX(-1)' : ''}`,
      zIndex: 7,
      pointerEvents: 'none',
    }}
  >
    <path d="M16 2 C8 5, 4 12, 8 18 L2 21 L8 24 C4 30, 8 37, 16 40" stroke="#F6DC9D" strokeWidth="1.5" fill="rgba(9, 21, 64,0.9)" />
    <polygon points="8,16 13,21 8,26 3,21" fill="#1B2CC1" stroke="#F6DC9D" strokeWidth="1.1" />
    <circle cx="8" cy="21" r="1.8" fill="#00D4FF" />
  </svg>
);

/* 6. Скульптурная резная табличка (牌匾) с внутренним пейзажем, короной, крыльями и анимацией входа */
export const GuofengPlaque = ({
  children,
  variant = 'jade',
  className = '',
  style = {},
  corners = ['tl', 'tr', 'bl', 'br'],
  cornerSize = 24,
  crownGem = false,
  wings = false,
  watermark = null,
  staggerIdx: _staggerIdx = null,
  'data-lesson-dom-id': dataLessonDomId,
}) => {
  const variantClass = {
    jade: 'gf-plaque-jade',
    crimson: 'gf-plaque-crimson',
    ivory: 'gf-plaque-ivory',
  }[variant] || 'gf-plaque-jade';

  const { padding = '12px', textAlign, ...shellStyle } = style;

  return (
    <div
      data-lesson-dom-id={dataLessonDomId || undefined}
      className={`gf-plaque-shell ${className}`.trim()}
      style={shellStyle}
    >
      {crownGem && (
        <div className="gf-crown-gem" aria-hidden="true">
          <svg width="32" height="14" viewBox="0 0 32 14" fill="none">
            <path d="M1 7 L9.5 1 H22.5 L31 7 L22.5 13 H9.5 Z" fill="#1E31CA" stroke="#F6DC9D" strokeWidth="1.3" />
            <polygon points="16,2.8 20.5,7 16,11.2 11.5,7" fill="#00D4FF" stroke="#FFF9EC" strokeWidth="0.8" />
          </svg>
        </div>
      )}

      {wings && (
        <>
          <GuofengWingFinial side="left" />
          <GuofengWingFinial side="right" />
        </>
      )}

      <div className={`gf-plaque-rim ${variantClass}`}>
        <div className="gf-plaque-surface" style={{ padding, textAlign }}>
          {/* Пейзаж тушью, пагода и облака внутри таблички (зафиксирован по низу без перерастеризации при раскрытии) */}
          <svg
            viewBox="0 0 320 120"
            fill="none"
            preserveAspectRatio="xMidYMax slice"
            aria-hidden="true"
            style={{ position: 'absolute', left: 0, right: 0, bottom: 0, width: '100%', height: 120, pointerEvents: 'none', zIndex: 0 }}
          >
            {/* Дальние горы и пагода справа */}
            <path
              d="M0 105 Q65 78 135 95 T245 84 L320 96 V120 H0 Z"
              fill={variant === 'ivory' ? 'rgba(156,107,40,0.08)' : variant === 'crimson' ? 'rgba(118,146,255,0.12)' : 'rgba(0,212,255,0.10)'}
            />
            <path
              d="M274 88 L279 68 L284 88 M273 74 H285 M275 80 H283"
              stroke={variant === 'ivory' ? 'rgba(120,18,24,0.12)' : 'rgba(246,220,157,0.12)'}
              strokeWidth="1"
            />
            <circle
              cx="260"
              cy="34"
              r="18"
              fill={variant === 'ivory' ? 'rgba(27, 44, 193,0.05)' : 'rgba(246,220,157,0.06)'}
            />
            <path
              d="M178 18 C198 10 226 15 236 25 C256 20 282 29 292 43 H196 C180 43 170 25 178 18Z"
              fill={variant === 'ivory' ? 'rgba(156,107,40,0.06)' : 'rgba(246,220,157,0.055)'}
            />
          </svg>

          <div className="gf-plaque-inner-frame" aria-hidden="true" />

          {watermark && (
            <div className="gf-plaque-watermark" aria-hidden="true">
              {watermark}
            </div>
          )}

          {corners.map((c) => (
            <GuofengCorner
              key={c}
              pos={c}
              size={cornerSize}
              color={variant === 'ivory' ? '#9C6B28' : '#E8C872'}
              gem={variant === 'crimson' ? '#00D4FF' : '#1B2CC1'}
            />
          ))}

          <div style={{ position: 'relative', zIndex: 2 }}>{children}</div>
        </div>
      </div>
    </div>
  );
};

/* 7. 3D змеевидная лента с бусинами и искрами (Фото 2) */
export const GuofengDragonRibbon = memo(function GuofengDragonRibbon() {
  const uid = useId().replace(/:/g, '');
  const ivoryId = `gf_rib_ivory_${uid}`;
  const crimsonId = `gf_rib_crimson_${uid}`;
  return (
    <svg
      viewBox="0 0 380 90"
      fill="none"
      preserveAspectRatio="none"
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: 1,
      }}
    >
      <defs>
        <linearGradient id={ivoryId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FFF9EB" />
          <stop offset="55%" stopColor="#EAD7AF" />
          <stop offset="100%" stopColor="#C3964B" />
        </linearGradient>
        <linearGradient id={crimsonId} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#00D4FF" />
          <stop offset="55%" stopColor="#3156E2" />
          <stop offset="100%" stopColor="#142970" />
        </linearGradient>
      </defs>

      <circle cx="315" cy="40" r="46" stroke="#F6DC9D" strokeOpacity="0.16" strokeWidth="1.5" />
      <circle cx="315" cy="40" r="37" stroke="#F6DC9D" strokeOpacity="0.12" strokeWidth="1" strokeDasharray="3 3" />

      <path
        d="M-8 84 C 42 54, 95 84, 152 62 C 210 40, 268 80, 342 38 C 360 28, 376 16, 386 8 L386 20 C372 30, 356 42, 338 52 C266 92, 208 52, 150 74 C95 94, 42 68, -8 90 Z"
        fill={`url(#${ivoryId})`}
        fillOpacity="0.86"
      />
      <path
        d="M-8 87 C 42 59, 95 87, 152 66 C 210 44, 268 83, 342 43 C 362 32, 376 20, 386 13"
        stroke={`url(#${crimsonId})`}
        strokeWidth="6"
        strokeLinecap="round"
      />
      <path
        d="M-8 85 C 42 57, 95 85, 152 64 C 210 42, 268 81, 342 41 C 362 30, 376 18, 386 11"
        stroke="#F6DC9D"
        strokeWidth="1.25"
      />

      {[
        [34, 69], [68, 71], [108, 75], [148, 64], [188, 54], [228, 60], [268, 64], [308, 53], [346, 37],
      ].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="2" fill="#FFF9EC" fillOpacity="0.94" />
      ))}
      {[
        [126, 18, 6], [254, 24, 7.5], [358, 18, 6.5], [62, 54, 5],
      ].map(([cx, cy, r], i) => (
        <path
          key={`star-${i}`}
          d={`M${cx} ${cy - r} L${cx + r * 0.28} ${cy - r * 0.28} L${cx + r} ${cy} L${cx + r * 0.28} ${cy + r * 0.28} L${cx} ${cy + r} L${cx - r * 0.28} ${cy + r * 0.28} L${cx - r} ${cy} L${cx - r * 0.28} ${cy - r * 0.28} Z`}
          fill="#FFF6DA"
        />
      ))}
    </svg>
  );
});

/* 8. 13-спицевый веер 扇子 (Фото 2) */
export const GuofengFan = ({ size = 86 }) => (
  <svg
    width={size}
    height={size * 0.62}
    viewBox="0 0 96 60"
    fill="none"
    aria-hidden="true"
  >
    <path d="M48 54 L4 23 A52 52 0 0 1 92 23 Z" fill="#F9F1DF" stroke="#B8873A" strokeWidth="1.8" />
    <path d="M48 54 L12 22 A44 44 0 0 1 84 22 Z" fill="#3D518C" />
    <path d="M48 54 L18 24 A38 38 0 0 1 78 24 Z" fill="none" stroke="#F6DC9D" strokeWidth="1.1" strokeDasharray="3 2" />
    {[-40, -32, -24, -16, -8, 0, 8, 16, 24, 32, 40].map((deg, idx) => {
      const rad = ((deg - 90) * Math.PI) / 180;
      const x2 = 48 + Math.cos(rad) * 46;
      const y2 = 54 + Math.sin(rad) * 46;
      return <line key={idx} x1="48" y1="54" x2={x2} y2={y2} stroke="#F6DC9D" strokeWidth="0.95" strokeOpacity="0.8" />;
    })}
    <path d="M48 54 L27 38 A24 24 0 0 1 69 38 Z" fill="#2A0F0A" stroke="#D8AA57" strokeWidth="1.3" />
    <circle cx="48" cy="54" r="4.2" fill="#F6DC9D" stroke="#1A2D9C" strokeWidth="1.3" />
    <circle cx="48" cy="54" r="1.6" fill="#3D518C" />
  </svg>
);

/* 9. Полукруглая чешуйчатая морская арка 海浪纹 */
export const GuofengWaveArch = ({ width = 88 }) => (
  <svg width={width} height={width * 0.45} viewBox="0 0 88 40" fill="none" aria-hidden="true">
    <path d="M4 38 A40 36 0 0 1 84 38 Z" fill="#1B2CC1" stroke="#E8C872" strokeWidth="1.6" />
    <path d="M14 38 A30 26 0 0 1 74 38" stroke="#F1D596" strokeWidth="1.1" strokeOpacity="0.78" />
    <path d="M24 38 A20 17 0 0 1 64 38" stroke="#F9F2E2" strokeWidth="1.1" strokeOpacity="0.82" />
    <path d="M34 38 A10 8 0 0 1 54 38" fill="#D8AA57" fillOpacity="0.92" />
  </svg>
);

/* 10. Многослойная праздничная стела героя по Фото 2: ступенчатый задник + змеиная лента + куб-печать + веер */
export const GuofengHeroComposite = ({
  children,
  sideLabel = 'ЭПОС',
  watermark = '課',
  stampCube = '❖',
}) => (
  <div className="gf-hero-composite gf-anim-unfurl" style={{ '--gf-i': 1 }}>
    {/* Задние смещённые кремовая и алая таблички для 3D-объёма (Фото 2) */}
    <div className="gf-hero-back-cream" aria-hidden="true" />
    <div className="gf-hero-back-crimson" aria-hidden="true" />

    <div className="gf-hero-wrap">
      <GuofengPlaque
        variant="crimson"
        crownGem
        wings
        watermark={watermark}
        style={{ flex: 1, minWidth: 0, padding: '15px 14px 17px' }}
        corners={['tl', 'tr', 'bl']}
        cornerSize={24}
      >
        <GuofengDragonRibbon />
        <div style={{ position: 'absolute', left: 8, bottom: -8, opacity: 0.56, pointerEvents: 'none' }}>
          <GuofengWaveArch width={80} />
        </div>
        <div style={{ position: 'absolute', right: -8, bottom: -12, opacity: 0.68, pointerEvents: 'none' }}>
          <GuofengFan size={98} />
        </div>
        <div style={{ position: 'relative', zIndex: 3 }}>{children}</div>
      </GuofengPlaque>

      <div className="gf-hero-side-stele" aria-hidden="true">
        <span style={{ fontSize: 11, fontWeight: 700 }}>❖</span>
        <span className="gf-hero-side-text">{sideLabel}</span>
        <span style={{ width: 9, height: 9, borderRadius: 2, background: '#3D518C', border: '1px solid #F6DC9D' }} />
      </div>
    </div>

    {/* Маленький повёрнутый сапфировый кубик-печать на углу (как кубики снизу Фото 2) */}
    <div className="gf-stamp-cube" aria-hidden="true">
      {stampCube}
    </div>
  </div>
);

/* 11. Узел Паньчан с нефритовой монетой 玉璧 */
export const GuofengKnotPillar = ({ eduType = 'general' }) => {
  const palette = {
    general: { main: '#00D4FF', knot: '#243C8A', ring: '#F6DC9D', accent: '#ABD2FA' },
    extracurricular: { main: '#E7B963', knot: '#8E621C', ring: '#FFF6DF', accent: '#F6DC9D' },
    additional: { main: '#7692FF', knot: '#1B2CC1', ring: '#F6DC9D', accent: '#FDA4AF' },
  }[eduType] || { main: '#00D4FF', knot: '#243C8A', ring: '#F6DC9D', accent: '#ABD2FA' };

  return (
    <svg
      width="22"
      viewBox="0 0 24 84"
      fill="none"
      style={{ width: 22, minHeight: 68, alignSelf: 'stretch', flexShrink: 0 }}
      aria-hidden="true"
    >
      <circle cx="12" cy="6" r="3" stroke={palette.ring} strokeWidth="1.4" />
      <path d="M12 10 L19.5 17.5 L12 25 L4.5 17.5 Z" fill={palette.knot} stroke={palette.ring} strokeWidth="1.35" />
      <path d="M8 14.5 L16 20.5 M16 14.5 L8 20.5" stroke={palette.accent} strokeWidth="1.15" />
      <path d="M12 13 L15 17.5 L12 22 L9 17.5 Z" fill={palette.main} stroke={palette.ring} strokeWidth="0.9" />
      <circle cx="12" cy="29.5" r="3.8" fill={palette.ring} stroke={palette.knot} strokeWidth="1.1" />
      <rect x="10.4" y="27.9" width="3.2" height="3.2" fill={palette.knot} />
      <rect x="9" y="34" width="6" height="3.2" rx="1" fill={palette.knot} stroke={palette.ring} strokeWidth="0.85" />
      <path d="M8.5 37.5V76 M10.8 37.5V81 M13.2 37.5V81 M15.5 37.5V76" stroke={palette.main} strokeWidth="1.65" strokeLinecap="round" />
      <path d="M12 37.5V81" stroke={palette.ring} strokeWidth="0.75" strokeOpacity="0.82" strokeLinecap="round" />
    </svg>
  );
};

/* 12. Резная императорская печать-штамп Инчжан (印章) с живым откликом */
export const GuofengSealBadge = ({ text, weight, tone = 'jade', onClick, dashed = false }) => {
  const tones = {
    jade: { bg: 'linear-gradient(145deg, #1B2CC1, #162872)', border: '#F6DC9D', inner: 'rgba(246,220,157,0.45)', text: '#FFF9EB' },
    crimson: { bg: 'linear-gradient(145deg, #7692FF, #1A2EA2)', border: '#FFF6DF', inner: 'rgba(255,246,223,0.45)', text: '#FFFFFF' },
    gold: { bg: 'linear-gradient(145deg, #ECC36E, #9C691F)', border: '#382006', inner: 'rgba(56,32,6,0.38)', text: '#1D1004' },
    ivory: { bg: 'linear-gradient(145deg, #FFF7E4, #DFC798)', border: '#2A47DB', inner: 'rgba(27, 44, 193,0.42)', text: '#172A85' },
  }[tone];

  return (
    <button
      onClick={onClick}
      className="mono gf-seal-badge"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 2,
        minWidth: 34,
        height: 32,
        padding: '0 7px',
        clipPath: 'polygon(4px 0%, calc(100% - 4px) 0%, 100% 4px, 100% calc(100% - 4px), calc(100% - 4px) 100%, 4px 100%, 0% calc(100% - 4px), 0% 4px)',
        background: tones.bg,
        color: tones.text,
        border: dashed ? `1.5px dashed ${tones.border}` : `1.5px solid ${tones.border}`,
        boxShadow: `0 4px 10px rgba(0,0,0,0.45), inset 0 0 0 2px ${tones.inner}`,
        fontWeight: 700,
        fontSize: 13.5,
      }}
    >
      {text}
      {weight > 1 && <span style={{ fontSize: 9.5, opacity: 0.92, alignSelf: 'flex-end', marginBottom: 2 }}>×{weight}</span>}
    </button>
  );
};

/* 13. Свиток домашнего задания с деревянными валиками-осями (卷轴) */
export const GuofengHandscroll = ({ children, rightTag = 'ДЗ', style = {} }) => (
  <div className="gf-handscroll" style={style}>
    <div className="gf-scroll-rod-left" aria-hidden="true">
      <span className="gf-rod-cap top" />
      <span className="gf-rod-cap bottom" />
    </div>
    <div className="gf-handscroll-body">{children}</div>
    <div className="gf-scroll-brocade-right" aria-hidden="true">
      <span>{rightTag}</span>
    </div>
  </div>
);

/* 14. Орнаментальный разделитель с вращающейся монетой и черепичной балкой */
export const GuofengSectionDivider = ({ label }) => (
  <div className="gf-divider-row">
    <svg className="gf-div-bar" viewBox="0 0 100 18" fill="none" aria-hidden="true">
      <path d="M2 9H72L79 3.5H92L97 9L92 14.5H79L72 9" stroke="#F1D596" strokeWidth="1.25" strokeOpacity="0.88" />
      <circle cx="85.5" cy="9" r="3" fill="#1B2CC1" stroke="#F6DC9D" strokeWidth="0.9" />
    </svg>
    <span className="gf-divider-label">
      <svg width="16" height="16" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <circle cx="9" cy="9" r="7.4" stroke="#F6DC9D" strokeWidth="1.4" fill="#1B2CC1" />
        <rect x="6.2" y="6.2" width="5.6" height="5.6" fill="#091540" stroke="#F6DC9D" strokeWidth="1.05" />
      </svg>
      {label}
    </span>
    <svg className="gf-div-bar" viewBox="0 0 100 18" fill="none" style={{ transform: 'scaleX(-1)' }} aria-hidden="true">
      <path d="M2 9H72L79 3.5H92L97 9L92 14.5H79L72 9" stroke="#F1D596" strokeWidth="1.25" strokeOpacity="0.88" />
      <circle cx="85.5" cy="9" r="3" fill="#1B2CC1" stroke="#F6DC9D" strokeWidth="0.9" />
    </svg>
  </div>
);

/* 15. Круглое резное окно Юэдунмэнь (月洞门) */
export const GuofengMoonGate = ({ size = 78, children }) => (
  <div
    style={{
      width: size,
      height: size,
      borderRadius: 999,
      position: 'relative',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'radial-gradient(circle, #253D9E 0%, #091540 86%)',
      border: '2.5px solid #F6DC9D',
      flexShrink: 0,
    }}
  >
    <svg
      width={size}
      height={size}
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
    >
      <circle cx="40" cy="40" r="34" stroke="#E8C872" strokeWidth="1.05" strokeDasharray="3 3" strokeOpacity="0.82" />
      <circle cx="40" cy="40" r="29" stroke="#00D4FF" strokeWidth="0.7" strokeOpacity="0.52" />
      <path d="M40 2V11 M40 69V78 M2 40H11 M69 40H78" stroke="#F6DC9D" strokeWidth="1.6" />
    </svg>
    <div style={{ position: 'relative', zIndex: 2, textAlign: 'center' }}>{children}</div>
  </div>
);

/* 16. Шёлковые подвесные полотнища снизу (Фото 2 низ) */
export const GuofengHangingBanners = () => (
  <div style={{ display: 'flex', justifyContent: 'space-around', alignItems: 'flex-start', padding: '0 8px', pointerEvents: 'none' }} aria-hidden="true">
    {[
      { bg: 'linear-gradient(180deg, #3A66F0, #152778)', text: 'УЧЁБА · 學', color: '#FFF6E0', h: 25 },
      { bg: 'linear-gradient(180deg, #4661B0, #122266)', text: 'ЭПОС · 印', color: '#F6DC9D', h: 30 },
      { bg: 'linear-gradient(180deg, #FAF1DD, #DFC798)', text: 'ПЕРМЬ · 玉', color: '#142970', h: 25 },
      { bg: 'linear-gradient(180deg, #3D518C, #0E1F5A)', text: 'КРАЙ · 順', color: '#FFF6E0', h: 23 },
    ].map((b, i) => (
      <div
        key={i}
        style={{
          height: b.h,
          padding: '2px 8px 4px',
          background: b.bg,
          color: b.color,
          border: '1.2px solid #D8AA57',
          borderTop: 'none',
          clipPath: 'polygon(0% 0%, 100% 0%, 100% 100%, 50% 78%, 0% 100%)',
          fontSize: 8.5,
          fontWeight: 700,
          letterSpacing: '0.09em',
          display: 'flex',
          alignItems: 'center',
          boxShadow: '0 5px 12px rgba(0,0,0,0.45)',
        }}
      >
        {b.text}
      </div>
    ))}
  </div>
);
