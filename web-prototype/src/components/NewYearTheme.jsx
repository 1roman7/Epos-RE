import React from 'react';
export {
  NewYearWinterBearScene,
  NewYearGuofengPavilionScene,
  NewYearWaveProgress,
  NewYearCardIcon,
  nyDateKicker,
  nyShortDayLabel,
  nyParallaxShift,
  nyWeekdayIndexFromIso,
} from './NewYearBearScene';

export const NEW_YEAR_STORAGE_KEY = 'epos_new_year_theme';

/**
 * New Year theme is enabled by default ("по заводу должен быть включён").
 * Stored purely in localStorage so it ships via hot-UI OTA with zero APK change.
 */
export function readNewYearThemeEnabled() {
  if (typeof window === 'undefined') return true;
  try {
    const val = window.localStorage?.getItem(NEW_YEAR_STORAGE_KEY);
    if (val === '0' || val === 'false') return false;
    return true;
  } catch (_) {
    return true;
  }
}

export function saveNewYearThemeEnabled(enabled) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage?.setItem(NEW_YEAR_STORAGE_KEY, enabled ? '1' : '0');
  } catch (_) {}
}

/** Crisp circular status badge matching the archive "(✓) Все пары завершены" chip */
export function NewYearStatusBadge({ variant = 'done' }) {
  if (variant === 'live') {
    return (
      <span className="ny-check-circle is-live" aria-hidden="true">
        <span style={{ width: 6.5, height: 6.5, borderRadius: 99, background: '#065f46' }} />
      </span>
    );
  }
  if (variant === 'break') {
    return (
      <span className="ny-check-circle is-break" aria-hidden="true">
        <span style={{ width: 6.5, height: 6.5, borderRadius: 99, background: '#92400e' }} />
      </span>
    );
  }
  if (variant === 'progress') {
    return (
      <span className="ny-check-circle is-progress" aria-hidden="true">
        <span style={{ width: 5.5, height: 5.5, borderRadius: 99, background: 'currentColor' }} />
      </span>
    );
  }
  if (variant === 'rest') {
    return (
      <span className="ny-check-circle is-rest" aria-hidden="true">
        <svg viewBox="0 -960 960 960" width="12" height="12">
          <path
            d="M190-120q-12.75 0-21.37-8.68-8.63-8.67-8.63-21.5 0-12.82 8.63-21.32 8.62-8.5 21.37-8.5h580q12.75 0 21.38 8.68 8.62 8.67 8.62 21.5 0 12.82-8.62 21.32-8.63 8.5-21.38 8.5H190Zm121-140q-63 0-107-43.5T160-410v-370q0-24.75 17.63-42.38Q195.25-840 220-840h600q24.75 0 42.38 17.62Q880-804.75 880-780v160q0 24.75-17.62 42.37Q844.75-560 820-560h-96v150q0 63-44 106.5T573-260H311Zm0-60h261.98q36.02 0 63.52-27.5T664-410v-370H220v370q0 35 28 62.5t63 27.5Zm413-300h96v-160h-96v160Z"
            fill="currentColor"
          />
        </svg>
      </span>
    );
  }
  return (
    <span className="ny-check-circle" aria-hidden="true">
      <svg viewBox="0 0 16 16" width="11" height="11">
        <path
          d="M 3.4 8.3 L 6.5 11.4 L 12.6 4.8"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

/** Snowflake icon used ONLY inside Settings toggle card */
export function NewYearSnowflakeIcon({ size = 14, color = 'currentColor' }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={color} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="12" y1="2.5" x2="12" y2="21.5" />
      <line x1="3.8" y1="7.2" x2="20.2" y2="16.8" />
      <line x1="20.2" y1="7.2" x2="3.8" y2="16.8" />
      <polyline points="9.5 4.8 12 7.1 14.5 4.8" />
      <polyline points="9.5 19.2 12 16.9 14.5 19.2" />
    </svg>
  );
}

/** Lightweight reusable toggle for styles without their own switch component */
export function NewYearSimpleSwitch({ checked, onChange, ariaLabel }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={ariaLabel}
      onClick={() => onChange && onChange(!checked)}
      className={`ny-simple-switch ${checked ? 'is-checked' : ''}`}
    >
      <span className="ny-simple-switch-thumb" />
    </button>
  );
}
