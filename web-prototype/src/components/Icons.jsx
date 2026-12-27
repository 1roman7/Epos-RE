import React from 'react';

export const IconDiary = ({ size = 20, active = false }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.1 : 1.8} strokeLinecap="round" strokeLinejoin="round">
    <rect x="4" y="3.5" width="16" height="17" rx="3" />
    <path d="M8.5 3.5V20.5" />
    <path d="M12 8.5H16.5" />
    <path d="M12 12.5H16.5" />
    <path d="M12 16.5H14.5" />
  </svg>
);

export const IconMarks = ({ size = 20, active = false }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.1 : 1.8} strokeLinecap="round" strokeLinejoin="round">
    <rect x="4" y="10.5" width="4" height="9.5" rx="1.4" />
    <rect x="10" y="4" width="4" height="16" rx="1.4" />
    <rect x="16" y="7.5" width="4" height="12.5" rx="1.4" />
  </svg>
);

export const IconCalendar = ({ size = 20, active = false }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.1 : 1.8} strokeLinecap="round" strokeLinejoin="round">
    <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
    <path d="M3.5 9.5H20.5" />
    <path d="M8 2.8V6.2" />
    <path d="M16 2.8V6.2" />
    <circle cx="9" cy="14.5" r="1.35" fill="currentColor" stroke="none" />
    <circle cx="15" cy="14.5" r="1.35" fill="currentColor" stroke="none" />
  </svg>
);

export const IconLibrary = ({ size = 20, active = false }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.1 : 1.8} strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 6.5C4 5.1 5.1 4 6.5 4H11.2V19.5H6.5C5.1 19.5 4 18.4 4 17V6.5Z" />
    <path d="M20 6.5C20 5.1 18.9 4 17.5 4H12.8V19.5H17.5C18.9 19.5 20 18.4 20 17V6.5Z" />
  </svg>
);

export const IconUser = ({ size = 20, active = false }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.1 : 1.8} strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="8" r="3.6" />
    <path d="M4.8 19.5C5.6 15.6 8.5 13.7 12 13.7C15.5 13.7 18.4 15.6 19.2 19.5" />
  </svg>
);

export const IconJournal = ({ size = 20, active = false }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.2 : 1.8} strokeLinecap="round" strokeLinejoin="round">
    <rect x="3.5" y="4" width="17" height="16" rx="2" />
    <path d="M9.5 4V20" />
    <path d="M3.5 9.5H20.5" />
    <path d="M3.5 14.5H20.5" />
    <path d="M15 9.5V20" />
  </svg>
);

export const IconBell = ({ size = 19 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <path d="M6.5 15.5V10.5C6.5 7.4 8.9 5 12 5C15.1 5 17.5 7.4 17.5 10.5V15.5L19.5 17.5H4.5L6.5 15.5Z" />
    <path d="M10 19.5C10.5 20.4 11.2 20.8 12 20.8C12.8 20.8 13.5 20.4 14 19.5" />
  </svg>
);

export const IconQr = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <rect x="4" y="4" width="6" height="6" rx="1" />
    <rect x="14" y="4" width="6" height="6" rx="1" />
    <rect x="4" y="14" width="6" height="6" rx="1" />
    <path d="M14 14H17V17H14V14Z" />
    <path d="M20 14V20H14" />
  </svg>
);

export const IconChevron = ({ dir = 'right', size = 16 }) => {
  const rot = dir === 'left' ? 180 : dir === 'down' ? 90 : dir === 'up' ? -90 : 0;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" style={{ transform: `rotate(${rot}deg)` }}>
      <path d="M9 6L15 12L9 18" />
    </svg>
  );
};

export const IconCheck = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12.5L9.5 17L19 7.5" />
  </svg>
);

export const IconClose = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
    <path d="M6 6L18 18" />
    <path d="M18 6L6 18" />
  </svg>
);

export const IconSearch = ({ size = 17 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <circle cx="11" cy="11" r="6.5" />
    <path d="M16 16L20 20" />
  </svg>
);

export const IconPaperclip = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 11.5L12.3 20.2C10.3 22.2 7.1 22.2 5.1 20.2C3.1 18.2 3.1 15 5.1 13L13.8 4.3C15.1 3 17.2 3 18.5 4.3C19.8 5.6 19.8 7.7 18.5 9L10.5 17C9.8 17.7 8.7 17.7 8 17C7.3 16.3 7.3 15.2 8 14.5L15 7.5" />
  </svg>
);

export const IconBolt = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
    <path d="M13 2L4.5 13.5H11.5L10.5 22L19.5 10.5H12.5L13 2Z" />
  </svg>
);

export const IconBookmark = ({ size = 17, filled = false }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M6.5 4.5H17.5V20L12 16.2L6.5 20V4.5Z" />
  </svg>
);

export const IconDownload = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 4V15" />
    <path d="M7.5 11L12 15.5L16.5 11" />
    <path d="M5 19.5H19" />
  </svg>
);

export const IconMic = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <rect x="9" y="3.5" width="6" height="10.5" rx="3" />
    <path d="M5.5 11.5C5.5 15.1 8.4 17.5 12 17.5C15.6 17.5 18.5 15.1 18.5 11.5" />
    <path d="M12 17.5V20.5" />
  </svg>
);
