import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { buildMonthGrid, DEFAULT_ATTENDANCE_REASONS, EDU_TYPES, getTodayIso } from '../data/eposConstants';
import {
  calcWeightedAverage,
  formatMarkValue,
  howManyFivesNeeded,
} from '../utils/gradeFormat';
import {
  buildTimelineSlots,
  computeDayLessonsProgress,
  computeScheduleLiveState,
  findLessonMatchForFocusTarget,
  getLessonDurationMin,
  getLessonWord,
  hasLessonHomework,
  useNowMinutes,
} from '../utils/scheduleState';
import { ExpandableLessonDetails, ExpandablePanel, useDaySlideDirection, useSyncedExpand } from './ExpandableLessonCard';
import {
  IconBell,
  IconCheck,
  IconChevron,
  IconClose,
  IconDiary,
  IconDownload,
  IconJournal,
  IconLibrary,
  IconMic,
  IconPaperclip,
  IconQr,
  IconUser,
} from './Icons';
import {
  M3ColorWheelSwatch,
  M3ConnectedGroup,
  M3ExpressiveLoader,
  M3ExpressiveShape,
  M3ExpressiveSwitch,
  M3MarksDistributionBar,
  M3WavyProgressBar,
} from './PixelExpressive';
import {
  NewYearCardIcon,
  NewYearSnowflakeIcon,
  NewYearStatusBadge,
  NewYearWaveProgress,
  NewYearWinterBearScene,
  nyDateKicker,
  nyShortDayLabel,
} from './NewYearTheme';
import AboutFooter from './AboutFooter';

const EMPTY_LESSONS = [];

const pxMarkCls = (val) => {
  const n = Number(val);
  if (n >= 5) return 'px-mark-5';
  if (n >= 4) return 'px-mark-4';
  if (n >= 3) return 'px-mark-3';
  return 'px-mark-2';
};

const isCollegeProfile = (profile) => {
  if (!profile) return false;
  if (profile.isSpo) return true;
  const text = `${profile.className || ''} ${profile.school || ''} ${profile.roleLabel || ''}`.toLowerCase();
  return /группа|техникум|колледж|училищ|спо|гбпоу|гапоу|студент/.test(text);
};

/* =========================================================================
   CRISP MATERIAL SYMBOLS ROUNDED NAVIGATION ICONS (Filled Active / Outlined)
   ========================================================================= */
export const PixelNavIcon = ({ id }) => {
  if (id === 'diary') {
    return (
      <svg className="px-nav-svg" width={22} height={22} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          className="px-nav-ico-on"
          fill="currentColor"
          fillRule="evenodd"
          clipRule="evenodd"
          d="M6.9 3.5H17.1C18.7 3.5 20 4.8 20 6.4V17.6C20 19.2 18.7 20.5 17.1 20.5H6.9C5.3 20.5 4 19.2 4 17.6V6.4C4 4.8 5.3 3.5 6.9 3.5ZM7.75 3.5H9.25V20.5H7.75V3.5ZM12 7.7H16.5C16.94 7.7 17.3 8.06 17.3 8.5C17.3 8.94 16.94 9.3 16.5 9.3H12C11.56 9.3 11.2 8.94 11.2 8.5C11.2 8.06 11.56 7.7 12 7.7ZM12 11.7H16.5C16.94 11.7 17.3 12.06 17.3 12.5C17.3 12.94 16.94 13.3 16.5 13.3H12C11.56 13.3 11.2 12.94 11.2 12.5C11.2 12.06 11.56 11.7 12 11.7ZM12 15.7H14.5C14.94 15.7 15.3 16.06 15.3 16.5C15.3 16.94 14.94 17.3 14.5 17.3H12C11.56 17.3 11.2 16.94 11.2 16.5C11.2 16.06 11.56 15.7 12 15.7Z"
        />
        <g className="px-nav-ico-off" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4" y="3.5" width="16" height="17" rx="3" />
          <path d="M8.5 3.5V20.5" />
          <path d="M12 8.5H16.5" />
          <path d="M12 12.5H16.5" />
          <path d="M12 16.5H14.5" />
        </g>
      </svg>
    );
  }

  if (id === 'marks') {
    return (
      <svg className="px-nav-svg" width={22} height={22} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <g className="px-nav-ico-on" fill="currentColor" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4" y="10.5" width="4" height="9.5" rx="1.4" />
          <rect x="10" y="4" width="4" height="16" rx="1.4" />
          <rect x="16" y="7.5" width="4" height="12.5" rx="1.4" />
        </g>
        <g className="px-nav-ico-off" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4" y="10.5" width="4" height="9.5" rx="1.4" />
          <rect x="10" y="4" width="4" height="16" rx="1.4" />
          <rect x="16" y="7.5" width="4" height="12.5" rx="1.4" />
        </g>
      </svg>
    );
  }

  if (id === 'attendance') {
    return (
      <svg className="px-nav-svg" width={22} height={22} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <g className="px-nav-ico-on">
          <path
            fill="currentColor"
            fillRule="evenodd"
            clipRule="evenodd"
            d="M6.5 5H17.5C19.16 5 20.5 6.34 20.5 8V17.5C20.5 19.16 19.16 20.5 17.5 20.5H6.5C4.84 20.5 3.5 19.16 3.5 17.5V8C3.5 6.34 4.84 5 6.5 5ZM3.5 8.75H20.5V10.25H3.5V8.75ZM9 13.05A1.45 1.45 0 1 0 9 15.95A1.45 1.45 0 1 0 9 13.05ZM15 13.05A1.45 1.45 0 1 0 15 15.95A1.45 1.45 0 1 0 15 13.05Z"
          />
          <path d="M8 2.8V6.2" stroke="currentColor" strokeWidth="2.0" strokeLinecap="round" />
          <path d="M16 2.8V6.2" stroke="currentColor" strokeWidth="2.0" strokeLinecap="round" />
        </g>
        <g className="px-nav-ico-off" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
          <path d="M3.5 9.5H20.5" />
          <path d="M8 2.8V6.2" />
          <path d="M16 2.8V6.2" />
          <circle cx="9" cy="14.5" r="1.45" fill="currentColor" stroke="none" />
          <circle cx="15" cy="14.5" r="1.45" fill="currentColor" stroke="none" />
        </g>
      </svg>
    );
  }

  if (id === 'library') {
    return (
      <svg className="px-nav-svg" width={22} height={22} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <g className="px-nav-ico-on" fill="currentColor" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 6.5C4 5.1 5.1 4 6.5 4H11.2V19.5H6.5C5.1 19.5 4 18.4 4 17V6.5Z" />
          <path d="M20 6.5C20 5.1 18.9 4 17.5 4H12.8V19.5H17.5C18.9 19.5 20 18.4 20 17V6.5Z" />
        </g>
        <g className="px-nav-ico-off" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 6.5C4 5.1 5.1 4 6.5 4H11.2V19.5H6.5C5.1 19.5 4 18.4 4 17V6.5Z" />
          <path d="M20 6.5C20 5.1 18.9 4 17.5 4H12.8V19.5H17.5C18.9 19.5 20 18.4 20 17V6.5Z" />
        </g>
      </svg>
    );
  }

  if (id === 'journal') {
    return (
      <svg className="px-nav-svg" width={22} height={22} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <g className="px-nav-ico-on" fill="currentColor">
          <path d="M5.5 4H8.75V8.75H3.5V6C3.5 4.9 4.4 4 5.5 4Z" />
          <path d="M10.25 4H18.5C19.6 4 20.5 4.9 20.5 6V8.75H10.25V4Z" />
          <rect x="3.5" y="10.25" width="5.25" height="3.5" />
          <rect x="10.25" y="10.25" width="4" height="3.5" />
          <rect x="15.75" y="10.25" width="4.75" height="3.5" />
          <path d="M3.5 15.25H8.75V20H5.5C4.4 20 3.5 19.1 3.5 18V15.25Z" />
          <rect x="10.25" y="15.25" width="4" height="4.75" />
          <path d="M15.75 15.25H20.5V18C20.5 19.1 19.6 20 18.5 20H15.75V15.25Z" />
        </g>
        <g className="px-nav-ico-off" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3.5" y="4" width="17" height="16" rx="2" />
          <path d="M9.5 4V20" />
          <path d="M3.5 9.5H20.5" />
          <path d="M3.5 14.5H20.5" />
          <path d="M15 9.5V20" />
        </g>
      </svg>
    );
  }

  // 'profile'
  return (
    <svg className="px-nav-svg" width={22} height={22} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <g className="px-nav-ico-on" fill="currentColor" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="8" r="3.6" />
        <path d="M4.8 19.5C5.6 15.6 8.5 13.7 12 13.7C15.5 13.7 18.4 15.6 19.2 19.5Z" />
      </g>
      <g className="px-nav-ico-off" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="8" r="3.6" />
        <path d="M4.8 19.5C5.6 15.6 8.5 13.7 12 13.7C15.5 13.7 18.4 15.6 19.2 19.5" />
      </g>
    </svg>
  );
};

/* ---------------- PIXEL EXPRESSIVE HEADER BAR ---------------- */
export const PixelHeaderBar = memo(function PixelHeaderBar({
  pageTitle,
  activeProfile,
  todayLessons,
  isSpo = false,
  currentLesson,
  liveState,
  isSyncing = false,
  totalUnread,
  onOpenNotifications,
  onOpenProfile,
}) {
  const useLocalLive = Array.isArray(todayLessons) && liveState == null;
  const nowMinutes = useNowMinutes(useLocalLive ? 15000 : 0, useLocalLive);
  const computedLiveState = useMemo(() => {
    if (!useLocalLive) return null;
    return computeScheduleLiveState(todayLessons, nowMinutes, true, Boolean(isSpo));
  }, [useLocalLive, todayLessons, nowMinutes, isSpo]);
  const effectiveLiveState = liveState ?? computedLiveState;
  const activeLesson = effectiveLiveState
    ? (effectiveLiveState.phase === 'lesson' ? effectiveLiveState.currentLesson : null)
    : currentLesson;
  const activeBreak = effectiveLiveState?.phase === 'break' ? effectiveLiveState.currentBreak : null;

  return (
    <header className="px-header">
      <button
        type="button"
        onClick={onOpenProfile}
        style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0, textAlign: 'left', flex: 1 }}
      >
        <M3ExpressiveShape shape="cookie12" size={42} fill="var(--px-primary-container)">
          <span className="px-display" style={{ fontSize: 13.5, color: 'var(--px-on-primary-container)' }}>
            {activeProfile?.initials || 'ЭП'}
          </span>
        </M3ExpressiveShape>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div key={pageTitle} className="epos-title-in" style={{ fontSize: 22, fontWeight: 800, color: 'var(--px-on-surface)', lineHeight: 1.08, letterSpacing: '-0.025em', overflowWrap: 'anywhere' }}>
            {pageTitle}
          </div>
          {isSyncing ? (
            <div style={{ fontSize: 11.5, color: 'var(--px-primary)', fontWeight: 600, marginTop: 2 }}>
              Синхронизация с ЭПОС...
            </div>
          ) : activeLesson ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2, minWidth: 0 }}>
              <span className="px-live-dot" />
              <span style={{ fontSize: 11.5, color: 'var(--px-primary)', fontWeight: 600, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                Сейчас: {activeLesson.subject}
              </span>
            </div>
          ) : activeBreak ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2, minWidth: 0 }}>
              <span className="px-break-dot" />
              <span style={{ fontSize: 11.5, color: 'var(--amber-text)', fontWeight: 700, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                Перемена · ещё {activeBreak.minutesLeft} мин
                {activeBreak.nextLesson ? ` (далее ${activeBreak.nextLesson.subject})` : ''}
              </span>
            </div>
          ) : activeProfile?.className ? (
            <div style={{ fontSize: 11.5, color: 'var(--px-on-surface-variant)', fontWeight: 500, marginTop: 2, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {activeProfile.className}
            </div>
          ) : null}
        </div>
      </button>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
        {isSyncing && <M3ExpressiveLoader size={34} />}
        <button
          type="button"
          onClick={onOpenNotifications}
          className="px-pill-btn"
          style={{ width: 42, height: 42, padding: 0, position: 'relative' }}
          aria-label="Уведомления"
        >
          <IconBell size={19} />
          {totalUnread > 0 && (
            <span
              style={{
                position: 'absolute',
                top: 2,
                right: 2,
                minWidth: 17,
                height: 17,
                borderRadius: 999,
                background: '#EF4444',
                color: '#FFFFFF',
                fontSize: 10,
                fontWeight: 800,
                padding: '0 4px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                animation: 'm3-badge-pop 240ms var(--m3-spring-fast) both',
              }}
            >
              {totalUnread > 9 ? '9+' : totalUnread}
            </span>
          )}
        </button>
      </div>
    </header>
  );
});

const PixelLessonCard = memo(function PixelLessonCard({
  lesson,
  lessonKey,
  idx,
  dayMeta,
  isLive,
  isExpanded,
  isHighlighted,
  gradeScale,
  onToggleExpand,
  onToggleHomeworkDone,
  onAddHomeworkComment,
  onAttachHomeworkFile,
  onDownloadAttachment,
  onOpenHomeworkHistory,
  onOpenUrl,
  onOpenGradeToast,
}) {
  const eduInfo = EDU_TYPES[lesson.eduType];
  const { shouldRender, visualOpen } = useSyncedExpand(isExpanded);

  return (
    <div
      data-lesson-dom-id={String(lessonKey)}
      className={`px-group-item epos-exp-card ${isLive ? 'is-live' : ''} ${visualOpen ? 'is-expanded' : ''} ${isHighlighted ? 'epos-notif-focus' : ''}`}
      style={{ '--stagger': idx, display: 'flex', flexDirection: 'column', gap: 4 }}
    >
      <div
        className="epos-exp-header"
        onClick={() => onToggleExpand(lessonKey)}
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, cursor: 'pointer', minWidth: 0 }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 11, minWidth: 0, flex: 1 }}>
          {/* Timeline number + start time */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, flexShrink: 0 }}>
            <div className={`px-num-badge px-display ${isLive ? 'is-live' : ''}`}>
              {lesson.num}
            </div>
            <span className="tabular" style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--px-muted)' }}>
              {lesson.timeStart}
            </span>
          </div>

          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="epos-exp-title px-subject-title">
              {lesson.subject}
            </div>
            <div style={{ fontSize: 12, color: 'var(--px-muted)', marginTop: 2, display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center', minWidth: 0 }}>
              <span className="tabular">{lesson.timeStart}–{lesson.timeEnd}</span>
              {lesson.room && <span style={{ overflowWrap: 'anywhere' }}>· {lesson.room}</span>}
              {lesson.isRemote && (
                <span style={{ fontSize: 10, fontWeight: 800, padding: '1px 7px', borderRadius: 999, background: 'rgba(6, 182, 212, 0.16)', color: '#0891B2' }}>
                  Дистант
                </span>
              )}
              {!lesson.isRemote && lesson.isElectronic && (
                <span style={{ fontSize: 10, fontWeight: 800, padding: '1px 7px', borderRadius: 999, background: 'rgba(139, 92, 246, 0.16)', color: '#7C3AED' }}>
                  Эл. форма
                </span>
              )}
              {isLive && (
                <span style={{ fontSize: 10, fontWeight: 800, padding: '1px 6px', borderRadius: 999, background: 'var(--px-tertiary-container)', color: 'var(--px-on-tertiary-container)' }}>
                  Сейчас
                </span>
              )}
              {lesson.eduType && lesson.eduType !== 'general' && eduInfo?.code && (
                <span style={{ fontSize: 10, fontWeight: 800, padding: '1px 6px', borderRadius: 999, background: 'var(--px-secondary-container)', color: 'var(--px-on-secondary-container)' }}>
                  {eduInfo.code}
                </span>
              )}
              {lesson.cancelled && (
                <span style={{ fontSize: 10, fontWeight: 800, padding: '1px 6px', borderRadius: 999, background: 'rgba(239,68,68,0.16)', color: '#EF4444' }}>
                  Отмена
                </span>
              )}
              {lesson.replaced && (
                <span style={{ fontSize: 10, fontWeight: 800, padding: '1px 6px', borderRadius: 999, background: 'rgba(245,158,11,0.18)', color: '#D97706' }}>
                  Замена
                </span>
              )}
            </div>
            {(lesson.topic || hasLessonHomework(lesson)) && (
              <div className={`epos-exp-preview-wrap ${visualOpen ? 'is-collapsed' : ''}`}>
                <div className="epos-exp-preview-inner">
                  {lesson.topic && (
                    <div style={{ fontSize: 12.5, color: 'var(--px-on-surface-variant)', paddingTop: 4, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {lesson.topic}
                    </div>
                  )}
                  {hasLessonHomework(lesson) && (
                    <div style={{ paddingTop: 6, minWidth: 0 }}>
                      <div
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          padding: '4px 10px',
                          borderRadius: 999,
                          background: lesson.homework.done ? 'var(--green-soft)' : 'var(--px-surface-container-high)',
                          color: lesson.homework.done ? 'var(--green-text)' : 'var(--px-primary)',
                          fontSize: 12,
                          fontWeight: 600,
                          minWidth: 0,
                          maxWidth: '100%',
                        }}
                      >
                        <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {lesson.homework.done
                            ? '✓ ДЗ выполнено'
                            : lesson.homework.text && String(lesson.homework.text).trim()
                              ? `ДЗ: ${lesson.homework.text}`
                              : `ДЗ: Файлов — ${lesson.homework.attachments?.length || 1}`}
                        </span>
                        {lesson.homework.attachments?.length > 0 && <IconPaperclip size={11} />}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, maxWidth: visualOpen ? 28 : '52%', minWidth: 0 }}>
          {!visualOpen && (lesson.absent || lesson.grades?.length > 0) && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                flexWrap: 'wrap',
                justifyContent: 'flex-end',
                gap: 6,
                minWidth: 0,
              }}
            >
              {lesson.absent && (
                <span className="px-mark-chip px-mark-2 px-display" style={{ minWidth: 28, padding: '0 7px' }}>
                  Н
                </span>
              )}
              {lesson.grades?.length > 0 && (
                <div
                  style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 4, minWidth: 0 }}
                  onClick={(e) => {
                    e.stopPropagation();
                  }}
                >
                  {lesson.grades.map((g, gi) => (
                    <button
                      key={g.id || gi}
                      type="button"
                      onClick={() => onOpenGradeToast(lesson.subject, g)}
                      className={`px-mark-chip px-display ${pxMarkCls(g.val)}`}
                    >
                      {formatMarkValue(g, gradeScale)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <span className="epos-exp-chevron" style={{ color: 'var(--px-muted)' }}>
            <IconChevron dir="right" size={14} />
          </span>
        </div>
      </div>

      <ExpandableLessonDetails
        lesson={lesson}
        dayMeta={dayMeta}
        variant="pixel"
        gradeScale={gradeScale}
        expanded={visualOpen}
        mounted={shouldRender}
        onToggleHomeworkDone={onToggleHomeworkDone}
        onAddHomeworkComment={onAddHomeworkComment}
        onAttachHomeworkFile={onAttachHomeworkFile}
        onDownloadAttachment={onDownloadAttachment}
        onOpenHomeworkHistory={onOpenHomeworkHistory}
        onOpenUrl={onOpenUrl}
        onOpenGradeToast={onOpenGradeToast}
      />
    </div>
  );
});

/* ---------------- 1. GOOGLE PIXEL DIARY (M3 EXPRESSIVE) ---------------- */
export const PixelDiaryView = memo(function PixelDiaryView({
  weeks,
  weekOffset,
  onChangeWeekOffset,
  onSelectDay = null,
  networkError = '',
  lessonsByDate,
  gradeScale,
  onToggleHomeworkDone,
  onAddHomeworkComment,
  onAttachHomeworkFile,
  onDownloadAttachment,
  onOpenHomeworkHistory,
  onOpenUrl,
  onOpenGradeToast,
  parentSignedDates: _parentSignedDates,
  onSignAwareJournal: _onSignAwareJournal,
  isSyncing,
  onRefresh,
  isSpo = false,
  nowMinutes: nowMinutesProp,
  focusTarget,
  onClearFocusTarget,
  newYearTheme = true,
  isTabActive = true,
}) {
  const todayIso = getTodayIso();
  const [selectedIso, setSelectedIso] = useState(() => focusTarget?.dateIso || todayIso);
  const [filterMode, setFilterMode] = useState('all');
  const [expandedLessonId, setExpandedLessonId] = useState(null);
  const [highlightedLessonKey, setHighlightedLessonKey] = useState(null);
  const handledFocusSeqRef = useRef(0);
  const spotlightScrollRafRef = useRef(0);

  const useInternalClock = nowMinutesProp == null;
  const internalNowMinutes = useNowMinutes(useInternalClock ? 15000 : 0, useInternalClock && isTabActive);
  const nowMinutes = nowMinutesProp ?? internalNowMinutes;

  const prevTodayIsoRef = useRef(todayIso);
  useEffect(() => {
    if (prevTodayIsoRef.current !== todayIso) {
      const prevToday = prevTodayIsoRef.current;
      prevTodayIsoRef.current = todayIso;
      setSelectedIso((prev) => (prev === prevToday ? todayIso : prev));
    }
  }, [todayIso]);

  const curWeek = weeks.find((w) => w.id === `w${weekOffset}`) || weeks[1] || weeks[0];
  const dayMeta = curWeek.days.find((d) => d.iso === selectedIso) || curWeek.days[0];
  const rawDaySlideClass = useDaySlideDirection(dayMeta.iso);
  const [dayAnim, setDayAnim] = useState(() => ({ iso: dayMeta.iso, cls: '' }));
  if (dayAnim.iso !== dayMeta.iso) {
    setDayAnim({
      iso: dayMeta.iso,
      cls: rawDaySlideClass || 'epos-day-transition',
    });
  }
  const daySlideClass = dayAnim.iso === dayMeta.iso ? dayAnim.cls : '';
  const handleDayAnimEnd = useCallback(
    (e) => {
      if (e.target !== e.currentTarget) return;
      setDayAnim((prev) => (prev.iso === dayMeta.iso && prev.cls ? { ...prev, cls: '' } : prev));
    },
    [dayMeta.iso]
  );

  const rawLessons = lessonsByDate[dayMeta.iso] || EMPTY_LESSONS;
  const lessons = filterMode === 'hw' ? rawLessons.filter((l) => hasLessonHomework(l)) : rawLessons;
  const hwCount = rawLessons.filter((l) => hasLessonHomework(l)).length;
  const dayProgress = useMemo(
    () => computeDayLessonsProgress(rawLessons, nowMinutes, dayMeta.isToday, Boolean(isSpo), dayMeta.iso, todayIso),
    [rawLessons, nowMinutes, dayMeta.isToday, isSpo, dayMeta.iso, todayIso]
  );

  const liveState = useMemo(
    () => computeScheduleLiveState(rawLessons, nowMinutes, dayMeta.isToday, Boolean(isSpo)),
    [rawLessons, nowMinutes, dayMeta.isToday, isSpo]
  );

  const hasPairs = Boolean(isSpo) || rawLessons.some((l) => getLessonDurationMin(l) >= 65);

  const slots = useMemo(
    () =>
      filterMode === 'all'
        ? buildTimelineSlots(lessons, liveState, dayMeta.isToday)
        : lessons.map((lesson) => {
            const rawIdx = rawLessons.indexOf(lesson);
            return {
              kind: 'lesson',
              id: lesson.id != null ? `lesson-${lesson.id}` : `lesson-idx-${rawIdx}`,
              lesson,
              lessonKey: lesson.id ?? rawIdx,
              isLive: Boolean(
                dayMeta.isToday &&
                  liveState?.phase === 'lesson' &&
                  !lesson.cancelled &&
                  (lesson.id != null ? Boolean(liveState.liveMap?.[lesson.id]) : liveState.currentLesson === lesson)
              ),
              idx: rawIdx,
            };
          }),
    [filterMode, lessons, rawLessons, liveState, dayMeta.isToday]
  );

  useEffect(() => {
    if (!focusTarget?.dateIso) return;
    setSelectedIso(focusTarget.dateIso);
    setFilterMode('all');
  }, [focusTarget]);

  useEffect(() => {
    if (!focusTarget || !focusTarget.seq) return undefined;
    if (handledFocusSeqRef.current === focusTarget.seq) return undefined;
    const targetDate = focusTarget.dateIso || todayIso;
    if (dayMeta.iso !== targetDate) return undefined;
    if (rawLessons.length === 0) {
      if (!isSyncing) {
        handledFocusSeqRef.current = focusTarget.seq;
        onClearFocusTarget && onClearFocusTarget();
      }
      return undefined;
    }

    const matched = findLessonMatchForFocusTarget(rawLessons, focusTarget);
    if (!matched) {
      if (!isSyncing) {
        handledFocusSeqRef.current = focusTarget.seq;
        onClearFocusTarget && onClearFocusTarget();
      }
      return undefined;
    }

    const targetMark = String(focusTarget.mark ?? '').trim();
    if (targetMark && isSyncing) {
      const hasExpectedMark =
        Array.isArray(matched.lesson?.grades) &&
        matched.lesson.grades.some(
          (g) =>
            String(g?.val ?? '') === targetMark ||
            String(g?.orig ?? '') === targetMark ||
            String(g?.original ?? '') === targetMark
        );
      if (!hasExpectedMark) {
        return undefined;
      }
    }

    const matchedKey = matched.lesson.id ?? matched.index;
    setExpandedLessonId(matchedKey);
    setHighlightedLessonKey(matchedKey);

    let raf1 = 0;
    let raf2 = 0;
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        const selector = `[data-lesson-dom-id="${String(matchedKey).replace(/"/g, '\\"')}"]`;
        const el = document.querySelector(`.px-scroll ${selector}`) || document.querySelector(selector);
        if (el) {
          const scroller = el.closest('.px-scroll');
          if (scroller) {
            const elRect = el.getBoundingClientRect();
            const scRect = scroller.getBoundingClientRect();
            const targetTop = Math.max(
              0,
              scroller.scrollTop + (elRect.top - scRect.top) - Math.max(12, (scRect.height - elRect.height) / 3)
            );
            if (typeof scroller.scrollTo === 'function') {
              scroller.scrollTo({ top: targetTop, behavior: 'smooth' });
            } else {
              scroller.scrollTop = targetTop;
            }
          } else if (typeof el.scrollIntoView === 'function') {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }
        handledFocusSeqRef.current = focusTarget.seq;
        onClearFocusTarget && onClearFocusTarget();
      });
    });

    return () => {
      if (raf1) cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [focusTarget, dayMeta.iso, todayIso, rawLessons, isSyncing, onClearFocusTarget]);

  useEffect(() => {
    if (highlightedLessonKey == null) return undefined;
    const t = setTimeout(() => setHighlightedLessonKey(null), 2400);
    return () => clearTimeout(t);
  }, [highlightedLessonKey]);

  useEffect(() => () => {
    if (spotlightScrollRafRef.current) cancelAnimationFrame(spotlightScrollRafRef.current);
  }, []);

  const handleToggleLesson = useCallback((k) => {
    setExpandedLessonId((prev) => (prev === k ? null : k));
  }, []);

  const handleSelectDay = (iso) => {
    setSelectedIso(iso);
    setExpandedLessonId(null);
    if (onSelectDay) onSelectDay(iso);
  };

  const handleJumpToday = () => {
    if (weekOffset !== 0) {
      setSelectedIso(todayIso);
      setExpandedLessonId(null);
      onChangeWeekOffset(0);
    } else {
      handleSelectDay(todayIso);
    }
  };

  const handleSwitchWeek = (nextOffset) => {
    const delta = nextOffset - weekOffset;
    if (delta === -1 || delta === 1) {
      const dayIdx = Math.max(0, curWeek.days.findIndex((d) => d.iso === dayMeta.iso));
      const targetWeek = delta < 0 ? weeks[0] : weeks[2];
      const nextIso = targetWeek?.days?.[dayIdx]?.iso;
      if (nextIso) setSelectedIso(nextIso);
    }
    setExpandedLessonId(null);
    onChangeWeekOffset(nextOffset);
  };

  const openSpotlightLesson = (lessonObj) => {
    if (!lessonObj) return;
    if (filterMode === 'hw' && !hasLessonHomework(lessonObj)) setFilterMode('all');
    const idx = rawLessons.indexOf(lessonObj);
    const targetKey = lessonObj.id ?? (idx >= 0 ? idx : 0);
    setExpandedLessonId(targetKey);
    if (spotlightScrollRafRef.current) cancelAnimationFrame(spotlightScrollRafRef.current);
    spotlightScrollRafRef.current = requestAnimationFrame(() => {
      spotlightScrollRafRef.current = 0;
      const selector = `[data-lesson-dom-id="${String(targetKey).replace(/"/g, '\\"')}"]`;
      const el = document.querySelector(selector);
      if (!el) return;
      const scroller = el.closest('.px-scroll');
      if (scroller) {
        const elRect = el.getBoundingClientRect();
        const scRect = scroller.getBoundingClientRect();
        if (elRect.top < scRect.top + 8 || elRect.bottom > scRect.bottom - 180) {
          const targetTop = Math.max(0, scroller.scrollTop + (elRect.top - scRect.top) - 12);
          if (typeof scroller.scrollTo === 'function') {
            scroller.scrollTo({ top: targetTop, behavior: 'smooth' });
          } else {
            scroller.scrollTop = targetTop;
          }
        }
      } else if (typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  };

  const nyStatus = useMemo(() => {
    if (rawLessons.length === 0) {
      return { variant: 'done', text: hasPairs ? 'На сегодня пар нет' : 'На сегодня уроков нет', showBar: false, target: null };
    }
    if (dayMeta.isToday && liveState.phase === 'lesson' && liveState.currentLesson) {
      return {
        variant: 'live',
        text: `Идёт ${liveState.currentLesson.num} ${liveState.pairOrLessonWord} · ${liveState.minutesLeft}м`,
        showBar: dayProgress.total > 0,
        target: liveState.currentLesson,
      };
    }
    if (dayMeta.isToday && liveState.phase === 'break' && liveState.currentBreak) {
      return {
        variant: 'break',
        text: `Перемена · ${liveState.currentBreak.minutesLeft} мин`,
        showBar: dayProgress.total > 0,
        target: liveState.currentBreak.nextLesson || null,
      };
    }
    if (dayProgress.total > 0 && dayProgress.completed >= dayProgress.total) {
      return {
        variant: 'done',
        text: hasPairs ? 'Все пары завершены' : 'Все уроки завершены',
        showBar: false,
        target: null,
      };
    }
    if (dayMeta.isToday && liveState.phase === 'before' && liveState.nextLesson) {
      return {
        variant: 'progress',
        text: `След. в ${liveState.nextLesson.timeStart}`,
        showBar: dayProgress.total > 0,
        target: liveState.nextLesson,
      };
    }
    if (dayProgress.total > 0) {
      return {
        variant: dayProgress.completed > 0 ? 'progress' : 'done',
        text: `Прошло ${dayProgress.completed} из ${dayProgress.total}`,
        showBar: true,
        target: null,
      };
    }
    return {
      variant: 'done',
      text: hasPairs ? 'Все пары завершены' : 'Все уроки завершены',
      showBar: false,
      target: null,
    };
  }, [rawLessons.length, hasPairs, dayMeta.isToday, liveState, dayProgress]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0, width: '100%' }}>
      {newYearTheme ? (
        /* Animated 8-layer Winter Polar Bear Hero Card (from EPOS-Bear.zip) */
        <div className="ny-hero-card">
          <NewYearWinterBearScene showSnow dayIso={dayMeta.iso} isPaused={!isTabActive} />
          <div className="ny-hero-content">
            <div className="ny-date-kicker">{nyDateKicker(dayMeta.iso, dayMeta.isToday)}</div>
            <button
              type="button"
              className="ny-date-trigger"
              onClick={() => {
                if (selectedIso !== todayIso || weekOffset !== 0) {
                  handleJumpToday();
                } else if (onRefresh) {
                  onRefresh();
                }
              }}
              aria-label="Текущая дата — вернуться к сегодняшнему дню или обновить"
            >
              <span key={dayMeta.iso} className="ny-date-title">
                {dayMeta.num} {dayMeta.month}
              </span>
              <span className="ny-date-chevron" aria-hidden="true">
                <NewYearCardIcon name="down" size={24} />
              </span>
            </button>

            {nyStatus.target ? (
              <button
                type="button"
                className="ny-status-btn"
                onClick={() => openSpotlightLesson(nyStatus.target)}
              >
                <span className="ny-status-row">
                  <NewYearStatusBadge variant={rawLessons.length === 0 ? 'rest' : nyStatus.variant} />
                  <span className="ny-status-text">{nyStatus.text}</span>
                </span>
              </button>
            ) : (
              <div className="ny-status-btn" style={{ cursor: 'default' }}>
                <div className="ny-status-row">
                  <NewYearStatusBadge variant={rawLessons.length === 0 ? 'rest' : nyStatus.variant} />
                  <span className="ny-status-text">{nyStatus.text}</span>
                </div>
              </div>
            )}

            {dayProgress.total > 0 && (
              <NewYearWaveProgress
                completed={dayProgress.completed}
                total={dayProgress.total}
                fraction={dayProgress.progressValue / Math.max(1, dayProgress.total)}
              />
            )}

            {(selectedIso !== todayIso || weekOffset !== 0) && (
              <button
                type="button"
                className="ny-today-chip"
                onClick={handleJumpToday}
              >
                Сегодня
              </button>
            )}
          </div>

          <div className="ny-week-band">
            <div className="ny-week-row">
              <button
                type="button"
                className="ny-week-arrow"
                onClick={() => handleSwitchWeek(weekOffset - 1)}
                aria-label="Предыдущая неделя"
              >
                <NewYearCardIcon name="left" size={21} />
              </button>
              <div className="ny-week-grid">
                <span
                  className="ny-day-active-pill"
                  aria-hidden="true"
                  style={{ '--ny-pill-idx': Math.max(0, curWeek.days.findIndex((d) => d.iso === dayMeta.iso)) }}
                />
                {curWeek.days.map((d) => {
                  const active = d.iso === dayMeta.iso;
                  const dLessons = lessonsByDate[d.iso] || [];
                  const hasAny = dLessons.length > 0 || dLessons.some((l) => l.grades?.length > 0 || (hasLessonHomework(l) && !l.homework?.done));
                  return (
                    <button
                      key={d.iso}
                      type="button"
                      onClick={() => handleSelectDay(d.iso)}
                      className={`ny-day-pill ${active ? 'is-active' : d.isToday ? 'is-today' : ''}`}
                    >
                      <span className="ny-day-dow">{nyShortDayLabel(d.dow, d.iso)}</span>
                      <span className="ny-day-num">{d.num}</span>
                      <span className="ny-day-dots">
                        {hasAny && <span className="ny-day-dot" />}
                      </span>
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                className="ny-week-arrow"
                onClick={() => handleSwitchWeek(weekOffset + 1)}
                aria-label="Следующая неделя"
              >
                <NewYearCardIcon name="right" size={21} />
              </button>
            </div>
          </div>
        </div>
      ) : (
      /* Pixel Expressive "At a Glance" Hero Card */
      <div className="px-hero-glance">
        <div className="px-hero-watermark" aria-hidden="true">
          <M3ExpressiveShape shape="cookie12" size={124} fill="var(--px-primary)" />
        </div>

        <div style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, minWidth: 0 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, opacity: 0.82, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                {dayMeta.dow} · {curWeek.rangeText}
              </div>
              <div className="px-display" style={{ fontSize: 27, lineHeight: 1.08, marginTop: 3 }}>
                {dayMeta.num} {dayMeta.month}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
              <button
                type="button"
                className="px-pill-btn"
                style={{ width: 34, height: 34, padding: 0, background: 'var(--px-surface)', color: 'var(--px-on-surface)' }}
                onClick={() => handleSwitchWeek(weekOffset - 1)}
                aria-label="Предыдущая неделя"
              >
                <IconChevron dir="left" size={14} />
              </button>
              <button
                type="button"
                className="px-pill-btn"
                style={{ width: 34, height: 34, padding: 0, background: 'var(--px-surface)', color: 'var(--px-on-surface)' }}
                onClick={() => handleSwitchWeek(weekOffset + 1)}
                aria-label="Следующая неделя"
              >
                <IconChevron dir="right" size={14} />
              </button>
              {(selectedIso !== todayIso || weekOffset !== 0) && (
                <button
                  type="button"
                  className="px-pill-btn active"
                  style={{ padding: '7px 12px', fontSize: 12 }}
                  onClick={handleJumpToday}
                >
                  Сегодня
                </button>
              )}
            </div>
          </div>

          {/* Morphing 7-Day Strip */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 5, minWidth: 0 }}>
            {curWeek.days.map((d) => {
              const active = d.iso === dayMeta.iso;
              const dLessons = lessonsByDate[d.iso] || [];
              const hasHw = dLessons.some((l) => hasLessonHomework(l) && !l.homework?.done);
              const hasG = dLessons.some((l) => l.grades?.length > 0);
              return (
                <button
                  key={d.iso}
                  type="button"
                  onClick={() => handleSelectDay(d.iso)}
                  className={`px-day-chip ${active ? 'active' : d.isToday ? 'today' : ''}`}
                >
                  <span style={{ fontSize: 10, fontWeight: 700, opacity: active ? 0.94 : 0.74 }}>{d.dow}</span>
                  <span className="px-display" style={{ fontSize: 15.5 }}>{d.num}</span>
                  <span style={{ display: 'flex', gap: 3, height: 4 }}>
                    {hasG && <span style={{ width: 4, height: 4, borderRadius: 99, background: active ? 'var(--px-on-primary)' : '#22C55E' }} />}
                    {hasHw && <span style={{ width: 4, height: 4, borderRadius: 99, background: active ? 'var(--px-on-primary)' : 'var(--px-primary)' }} />}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Quick-Glance Expressive Pill ("Идёт пара/урок" / "Перемена" / "Следующая пара" / Done) */}
          {dayMeta.isToday && rawLessons.length > 0 && (
            liveState.phase === 'lesson' && liveState.currentLesson ? (
              <button
                type="button"
                onClick={() => openSpotlightLesson(liveState.currentLesson)}
                className="px-next-pill is-live"
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
                  <M3ExpressiveShape
                    shape="clover4"
                    size={38}
                    fill="var(--px-tertiary)"
                  >
                    <span className="px-display" style={{ fontSize: 14, color: 'var(--px-on-primary)' }}>
                      {liveState.currentLesson.num}
                    </span>
                  </M3ExpressiveShape>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', opacity: 0.9, flexWrap: 'wrap', minWidth: 0 }}>
                      <span className="px-live-dot" />
                      <span>{liveState.pairOrLessonWord === 'пара' ? 'Идёт пара' : 'Идёт урок'}</span>
                      <span>· ещё {liveState.minutesLeft} мин</span>
                    </div>
                    <div style={{ fontSize: 14.5, fontWeight: 700, marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {liveState.currentLesson.subject}
                    </div>
                    <div style={{ fontSize: 11.5, opacity: 0.78, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {liveState.currentLesson.timeStart}–{liveState.currentLesson.timeEnd}
                      {liveState.currentLesson.isRemote ? ' · Дистант' : liveState.currentLesson.isElectronic ? ' · Эл. форма' : ''}
                      {liveState.currentLesson.room ? ` · ${liveState.currentLesson.room}` : ''}
                    </div>
                  </div>
                </div>
                <span className="px-pill-btn tonal" style={{ fontSize: 11.5, padding: '6px 11px' }}>
                  Открыть
                </span>
              </button>
            ) : liveState.phase === 'break' && liveState.currentBreak ? (() => {
              const br = liveState.currentBreak;
              const nextL = br.nextLesson;
              const nextWord = getLessonWord(nextL, isSpo);
              return (
                <button
                  type="button"
                  onClick={() => openSpotlightLesson(nextL)}
                  className="px-next-pill is-break"
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
                    <M3ExpressiveShape
                      shape="sunny8"
                      size={38}
                      fill="var(--amber-text)"
                    >
                      <span className="px-display" style={{ fontSize: 12, color: 'var(--px-bg)' }}>
                        {br.minutesLeft}м
                      </span>
                    </M3ExpressiveShape>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--amber-text)', minWidth: 0 }}>
                        <span className="px-break-dot" />
                        <span style={{ minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Перемена · ещё {br.minutesLeft} мин</span>
                      </div>
                      <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {br.startTime}–{br.endTime} · {br.totalMinutes} мин
                      </div>
                      {nextL && (
                        <div style={{ fontSize: 11.5, opacity: 0.84, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          Следом: {nextL.num} {nextWord} · {nextL.subject}
                        </div>
                      )}
                    </div>
                  </div>
                  <span className="px-pill-btn tonal" style={{ fontSize: 11.5, padding: '6px 11px' }}>
                    Открыть
                  </span>
                </button>
              );
            })() : liveState.phase === 'before' && liveState.nextLesson ? (() => {
              const nxt = liveState.nextLesson;
              const nextWord = getLessonWord(nxt, isSpo);
              return (
                <button
                  type="button"
                  onClick={() => openSpotlightLesson(nxt)}
                  className="px-next-pill"
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
                    <M3ExpressiveShape
                      shape="sunny8"
                      size={38}
                      fill="var(--px-primary)"
                    >
                      <span className="px-display" style={{ fontSize: 14, color: 'var(--px-on-primary)' }}>
                        {nxt.num}
                      </span>
                    </M3ExpressiveShape>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', opacity: 0.88, flexWrap: 'wrap', minWidth: 0 }}>
                        <span>{nextWord === 'пара' ? 'Следующая пара' : 'Следующий урок'}</span>
                        {liveState.minutesUntil > 0 && liveState.minutesUntil <= 180 && (
                          <span>· через {liveState.minutesUntil} мин</span>
                        )}
                      </div>
                      <div style={{ fontSize: 14.5, fontWeight: 700, marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {nxt.subject}
                      </div>
                      <div style={{ fontSize: 11.5, opacity: 0.78, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {nxt.timeStart}–{nxt.timeEnd}
                        {nxt.isRemote ? ' · Дистант' : nxt.isElectronic ? ' · Эл. форма' : ''}
                        {nxt.room ? ` · ${nxt.room}` : ''}
                      </div>
                    </div>
                  </div>
                  <span className="px-pill-btn tonal" style={{ fontSize: 11.5, padding: '6px 11px' }}>
                    Открыть
                  </span>
                </button>
              );
            })() : (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  minWidth: 0,
                  padding: '9px 13px',
                  borderRadius: 999,
                  background: 'var(--px-surface)',
                  color: 'var(--px-on-surface)',
                  fontSize: 12,
                  fontWeight: 600,
                }}
              >
                <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Занятия на сегодня завершены</span>
                <span style={{ color: 'var(--px-primary)', fontWeight: 700, flexShrink: 0 }}>Всего: {dayProgress.total || rawLessons.length}</span>
              </div>
            )
          )}

          {/* Android 16 LinearWavyProgressIndicator for Day Lessons Progress */}
          {dayProgress.total > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5, paddingTop: 2, minWidth: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12, fontWeight: 700, minWidth: 0 }}>
                <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{dayProgress.label}</span>
                <span className="tabular" style={{ flexShrink: 0 }}>{dayProgress.completed} из {dayProgress.total} ({dayProgress.percent}%)</span>
              </div>
              <M3WavyProgressBar value={dayProgress.progressValue} max={dayProgress.total} height={14} />
            </div>
          )}
        </div>
      </div>
      )}

      {/* M3 Connected Button Group Filter */}
      <M3ConnectedGroup
        compact
        value={filterMode}
        onChange={(mode) => {
          setExpandedLessonId(null);
          setFilterMode(mode);
        }}
        options={[
          { id: 'all', label: hasPairs ? `Все пары (${rawLessons.length})` : `Все уроки (${rawLessons.length})` },
          { id: 'hw', label: `С ДЗ (${hwCount})` },
        ]}
      />

      {/* Tonal Schedule Timeline */}
      <div
        key={dayMeta.iso}
        className={daySlideClass || undefined}
        style={{ minWidth: 0 }}
        onAnimationEnd={daySlideClass ? handleDayAnimEnd : undefined}
      >
        {lessons.length === 0 ? (
          <div className="px-card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', padding: '28px 18px', gap: 10 }}>
            {isSyncing ? (
              <M3ExpressiveLoader size={46} />
            ) : (
              <M3ExpressiveShape shape="arch" size={50} fill="var(--px-secondary-container)">
                <IconDiary size={22} />
              </M3ExpressiveShape>
            )}
            <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--px-on-surface)' }}>
              {isSyncing
                ? 'Синхронизация расписания...'
                : filterMode === 'hw'
                  ? hasPairs
                    ? 'На этот день нет пар с домашним заданием'
                    : 'На этот день нет уроков с домашним заданием'
                  : hasPairs
                    ? 'На выбранный день пар нет'
                    : 'На выбранный день уроков нет'}
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--px-muted)' }}>
              {isSyncing
                ? 'Загружаем расписание и кабинеты с сервера ЭПОС'
                : filterMode === 'hw'
                  ? 'Переключитесь на «Все» или выберите другой день'
                  : networkError || 'Выберите другой день на полоске недели'}
            </div>
            {!isSyncing && networkError && (
              <button type="button" className="px-pill-btn tonal" style={{ marginTop: 4 }} onClick={onRefresh}>
                Повторить
              </button>
            )}
          </div>
        ) : (
          <div className="px-group-list">
            {slots.map((slot) => {
              if (slot.kind === 'break') {
                return (
                  <div key={slot.id} className={`px-break-slot ${slot.isActive ? 'is-active' : ''}`}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: 1 }}>
                      {slot.isActive ? (
                        <span className="px-break-dot" />
                      ) : (
                        <span
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: 999,
                            background: 'var(--px-muted)',
                            opacity: 0.55,
                            flexShrink: 0,
                          }}
                        />
                      )}
                      <span style={{ minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        Перемена · {slot.durationMin} мин · {slot.startTime}–{slot.endTime}
                      </span>
                    </div>
                    {slot.isActive && (
                      <span className="tabular" style={{ fontSize: 11, fontWeight: 800, flexShrink: 0 }}>
                        ещё {slot.minutesLeft} мин
                      </span>
                    )}
                  </div>
                );
              }

              const { lesson, lessonKey, isLive, idx } = slot;
              return (
                <PixelLessonCard
                  key={lessonKey}
                  lesson={lesson}
                  lessonKey={lessonKey}
                  idx={idx}
                  dayMeta={dayMeta}
                  isLive={isLive}
                  isExpanded={expandedLessonId === lessonKey}
                  isHighlighted={highlightedLessonKey === lessonKey}
                  gradeScale={gradeScale}
                  onToggleExpand={handleToggleLesson}
                  onToggleHomeworkDone={onToggleHomeworkDone}
                  onAddHomeworkComment={onAddHomeworkComment}
                  onAttachHomeworkFile={onAttachHomeworkFile}
                  onDownloadAttachment={onDownloadAttachment}
                  onOpenHomeworkHistory={onOpenHomeworkHistory}
                  onOpenUrl={onOpenUrl}
                  onOpenGradeToast={onOpenGradeToast}
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
});

/* ---------------- 2. GOOGLE PIXEL MARKS (BENTO + CHART + SIMULATOR) ---------------- */
export const PixelMarksView = memo(function PixelMarksView({ marksByPeriod, finalMarks, gradeScale, onOpenGradeToast, studentId = '' }) {
  const [subTab, setSubTab] = useState('all');
  const [periodIdx, setPeriodIdx] = useState(0);
  const [sortMode, setSortMode] = useState('alpha');
  const [expanded, setExpanded] = useState(null);
  const [whatIf, setWhatIf] = useState({});

  useEffect(() => {
    setPeriodIdx((prev) => {
      if (!Array.isArray(marksByPeriod) || marksByPeriod.length === 0) return 0;
      return prev >= marksByPeriod.length || prev < 0 ? 0 : prev;
    });
  }, [marksByPeriod?.length]);

  useEffect(() => {
    setExpanded(null);
  }, [studentId]);

  const activePeriod = marksByPeriod[periodIdx] || marksByPeriod[0] || { label: 'Период', subjects: [] };
  const periodKey = `${studentId}:${activePeriod?.id || periodIdx}`;
  const subjects = useMemo(() => {
    const list = (activePeriod.subjects || []).map((sub) => {
      const whatIfKey = `${periodKey}:${sub.subject}`;
      const sim = whatIf[whatIfKey] || [];
      const simEntries = sim.map((v, i) => ({
        id: `sim-${i}`,
        val: v,
        hundred: { 5: 95, 4: 80, 3: 65, 2: 40 }[v] ?? v * 20,
        orig: String(v),
        weight: 1,
        form: 'Пробная',
        date: '',
      }));
      const merged = [...(sub.marks || []), ...simEntries];
      const avg = calcWeightedAverage(merged, gradeScale);
      const fiveAvg = calcWeightedAverage(merged, 'five');
      const needFive = merged.length > 0 ? howManyFivesNeeded(merged, 4.5) : 0;
      return { ...sub, whatIfKey, avg, fiveAvg, merged, needFive, simCount: sim.length };
    });

    if (sortMode === 'desc') {
      return [...list].sort((a, b) => (b.fiveAvg ?? 0) - (a.fiveAvg ?? 0));
    }
    if (sortMode === 'focus') {
      return [...list].sort((a, b) => (a.fiveAvg ?? 99) - (b.fiveAvg ?? 99));
    }
    return list;
  }, [activePeriod, periodKey, whatIf, gradeScale, sortMode]);

  const allVals = useMemo(() => (activePeriod.subjects || []).flatMap((s) => s.marks || []), [activePeriod]);
  const overallAvg = calcWeightedAverage(allVals, gradeScale);
  const overallFive = calcWeightedAverage(allVals, 'five');
  const maxForScale = gradeScale === 'hundred' ? 100 : 5;
  const formattedOverall =
    overallAvg != null ? (gradeScale === 'hundred' ? Math.round(overallAvg) : overallAvg.toFixed(2)) : '—';

  const addSim = (simKey, val) => {
    setWhatIf((prev) => ({ ...prev, [simKey]: [...(prev[simKey] || []), val] }));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0, width: '100%' }}>
      <M3ConnectedGroup
        compact
        value={subTab}
        onChange={setSubTab}
        options={[
          { id: 'all', label: 'Текущие оценки' },
          { id: 'final', label: 'Итоговые' },
        ]}
      />

      {subTab === 'all' ? (
        <>
          {/* Expressive Semester / Period Pill Switcher */}
          {marksByPeriod.length > 0 && (
            <div className="px-period-strip" role="tablist" aria-label="Выбор периода">
              {marksByPeriod.map((p, i) => {
                const active = i === periodIdx;
                return (
                  <button
                    key={p.id || i}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setPeriodIdx(i);
                      setExpanded(null);
                    }}
                    className={`px-pill-btn ${active ? 'active' : ''}`}
                    style={{ fontSize: 12.5, padding: '7px 14px' }}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* Tonal Bento Summary Grid: GPA Hero + Mark Distribution Chart */}
          <div className="px-bento-grid">
            <div className="px-bento-tile is-primary">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                <M3ExpressiveShape shape="cookie12" size={54} fill="var(--px-primary)">
                  <span className="px-display" style={{ fontSize: gradeScale === 'hundred' ? 16 : 18, color: 'var(--px-on-primary)' }}>
                    {formattedOverall}
                  </span>
                </M3ExpressiveShape>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 10.5, fontWeight: 800, opacity: 0.78, textTransform: 'uppercase', letterSpacing: '0.05em', overflowWrap: 'anywhere' }}>
                    Средний балл
                  </div>
                  <div style={{ fontSize: 14.5, fontWeight: 800, marginTop: 1, overflowWrap: 'anywhere' }}>
                    {allVals.length} отметок
                  </div>
                  <div style={{ fontSize: 11, opacity: 0.8, overflowWrap: 'anywhere' }}>
                    {overallFive != null && overallFive >= 4.5
                      ? 'Отличный темп'
                      : overallFive != null && overallFive >= 3.5
                        ? 'Хороший уровень'
                        : activePeriod.label}
                  </div>
                </div>
              </div>
              {overallAvg != null && <M3WavyProgressBar value={overallAvg} max={maxForScale} height={12} />}
            </div>

            <div className="px-bento-tile">
              <div style={{ fontSize: 10.5, fontWeight: 800, color: 'var(--px-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', minWidth: 0, overflowWrap: 'anywhere' }}>
                Распределение
              </div>
              <M3MarksDistributionBar marks={allVals} />
            </div>
          </div>

          {/* Sort Pills */}
          {subjects.length > 1 && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {[
                { id: 'alpha', label: 'По алфавиту' },
                { id: 'desc', label: 'Высокий балл ↓' },
                { id: 'focus', label: 'Требуют внимания ↑' },
              ].map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSortMode(s.id)}
                  className={`px-pill-btn ${sortMode === s.id ? 'active' : ''}`}
                  style={{ fontSize: 11.5, padding: '6px 11px' }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          )}

          {subjects.length === 0 ? (
            <div className="px-card" style={{ textAlign: 'center', padding: 28, color: 'var(--px-muted)' }}>
              За выбранный период оценок пока нет
            </div>
          ) : (
            <div className="px-group-list">
              {subjects.map((sub, idx) => {
                const isExp = expanded === sub.subject;
                const avgNum =
                  sub.avg != null
                    ? gradeScale === 'hundred'
                      ? Math.round(sub.avg)
                      : sub.avg.toFixed(2)
                    : (gradeScale === 'hundred' ? sub.avgHundred : sub.avgFive) || '—';
                const pct = sub.fiveAvg != null ? Math.min(100, Math.max(4, ((sub.fiveAvg - 2) / 3) * 100)) : 0;
                return (
                  <div
                    key={sub.subject}
                    className={`px-group-item epos-exp-card ${isExp ? 'is-expanded' : ''}`}
                    style={{ '--stagger': idx, display: 'flex', flexDirection: 'column' }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 9, minWidth: 0 }}>
                      <div
                        className="epos-exp-header"
                        onClick={() => setExpanded(isExp ? null : sub.subject)}
                        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, cursor: 'pointer', minWidth: 0 }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--px-on-surface)', lineHeight: 1.28, overflowWrap: 'anywhere' }}>
                            {sub.subject}
                          </div>
                          {sub.teacher && (
                            <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--px-on-surface-variant)', marginTop: 2, overflowWrap: 'anywhere' }}>
                              {sub.teacher}
                            </div>
                          )}
                          <div style={{ fontSize: 12, color: 'var(--px-muted)', marginTop: 2, overflowWrap: 'anywhere' }}>
                            Оценок: {(sub.marks || []).length} {sub.simCount > 0 ? `(+${sub.simCount} пробн.)` : ''}
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                          <span className="px-display" style={{ fontSize: 20, color: 'var(--px-primary)' }}>
                            {avgNum}
                          </span>
                          <span className="epos-exp-chevron" style={{ color: 'var(--px-muted)' }}>
                            <IconChevron dir="right" size={14} />
                          </span>
                        </div>
                      </div>

                      {/* Crisp 4px Subject Progress Track */}
                      {sub.merged.length > 0 && (
                        <div style={{ height: 4, borderRadius: 999, background: 'var(--px-surface-container-high)', overflow: 'hidden' }}>
                          <div
                            style={{
                              width: `${pct}%`,
                              height: '100%',
                              borderRadius: 999,
                              background: (sub.fiveAvg ?? 0) >= 4.5 ? '#22C55E' : (sub.fiveAvg ?? 0) >= 3.5 ? 'var(--px-primary)' : '#F59E0B',
                              transition: 'width 260ms var(--m3-spring-default)',
                            }}
                          />
                        </div>
                      )}

                      {sub.merged.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                          {sub.merged.map((g, gi) => (
                            <button
                              key={g.id || gi}
                              type="button"
                              onClick={() => onOpenGradeToast(sub.subject, g)}
                              className={`px-mark-chip px-display ${pxMarkCls(g.val)}`}
                              style={String(g.id).startsWith('sim-') ? { border: '1.5px dashed var(--px-primary)' } : undefined}
                            >
                              <span>{formatMarkValue(g, gradeScale)}</span>
                              {g.weight > 1 && (
                                <span style={{ fontSize: 9.5, opacity: 0.78, marginLeft: 1 }}>×{g.weight}</span>
                              )}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <ExpandablePanel expanded={isExp}>
                      <div style={{ paddingTop: 9 }}>
                        <div className="px-card-low" style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 12.5, color: 'var(--px-on-surface-variant)', minWidth: 0, flexWrap: 'wrap' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0, flex: 1 }}>
                              {sub.merged.length > 0 && sub.needFive === 0 && (
                                <M3ExpressiveShape shape="sunny8" size={24} fill="var(--px-tertiary-container)">
                                  <IconCheck size={12} />
                                </M3ExpressiveShape>
                              )}
                              <span style={{ fontWeight: 600, minWidth: 0, overflowWrap: 'anywhere' }}>
                                {sub.merged.length === 0
                                  ? 'Добавьте пробную оценку ниже'
                                  : sub.needFive === 0
                                    ? 'Цель 4.50 достигнута'
                                    : `До 4.50 нужно ещё ${sub.needFive} ${
                                        sub.needFive === 1 ? 'пятёрка' : sub.needFive >= 2 && sub.needFive <= 4 ? 'пятёрки' : 'пятёрок'
                                      }`}
                              </span>
                            </div>
                            {sub.simCount > 0 && (
                              <button
                                type="button"
                                onClick={() => setWhatIf((p) => { const n = { ...p }; delete n[sub.whatIfKey]; return n; })}
                                style={{ color: 'var(--px-primary)', fontWeight: 700, fontSize: 12, flexShrink: 0 }}
                              >
                                Сбросить
                              </button>
                            )}
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
                            <span style={{ fontSize: 12, color: 'var(--px-muted)' }}>Калькулятор цели:</span>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              {[5, 4, 3, 2].map((v) => (
                                <button
                                  key={v}
                                  type="button"
                                  onClick={() => addSim(sub.whatIfKey, v)}
                                  className={`px-mark-chip px-display ${pxMarkCls(v)}`}
                                >
                                  +{v}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    </ExpandablePanel>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <div className="px-group-list">
          {finalMarks.length === 0 ? (
            <div className="px-group-item" style={{ textAlign: 'center', padding: 26, color: 'var(--px-muted)' }}>
              Итоговых оценок пока нет
            </div>
          ) : (
            finalMarks.map((fm, i) => {
              const parsed = parseFloat(String(fm.value || '').replace(',', '.'));
              const chipCls = Number.isFinite(parsed) ? pxMarkCls(Math.round(parsed)) : 'px-mark-5';
              return (
                <div
                  key={i}
                  className="px-group-item"
                  style={{ '--stagger': i, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, minWidth: 0 }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 700, fontSize: 14.5, color: 'var(--px-on-surface)', overflowWrap: 'anywhere' }}>{fm.subject}</div>
                    {fm.periodLabel && <div style={{ fontSize: 12, color: 'var(--px-muted)', marginTop: 2, overflowWrap: 'anywhere' }}>{fm.periodLabel}</div>}
                  </div>
                  <strong className={`px-mark-chip px-display ${chipCls}`} style={{ flexShrink: 0 }}>
                    {fm.value}
                  </strong>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
});

/* ---------------- 3. GOOGLE PIXEL CALENDAR ---------------- */
export const PixelCalendarView = memo(function PixelCalendarView({
  attendanceDays,
  attendanceReasons,
  onSaveAbsence,
  onDeleteAbsence,
  onRegisterBackHandler = null,
}) {
  const now = new Date();
  const todayIso = getTodayIso();
  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [viewMonth, setViewMonth] = useState(now.getMonth());
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const safeReasons = useMemo(
    () =>
      Array.isArray(attendanceReasons) && attendanceReasons.length > 0
        ? attendanceReasons
        : DEFAULT_ATTENDANCE_REASONS,
    [attendanceReasons]
  );
  const [creating, setCreating] = useState(false);
  const [reasonId, setReasonId] = useState(safeReasons[0]?.id || 1);
  const [absComment, setAbsComment] = useState('');

  useEffect(() => {
    if (safeReasons.length === 0) return;
    setReasonId((prev) =>
      safeReasons.some((r) => Number(r.id) === Number(prev)) ? prev : safeReasons[0].id
    );
  }, [safeReasons]);

  const prevTodayIsoRef = useRef(todayIso);
  useEffect(() => {
    if (prevTodayIsoRef.current !== todayIso) {
      const prevToday = prevTodayIsoRef.current;
      prevTodayIsoRef.current = todayIso;
      setSelectedDate((prev) => (prev === prevToday ? todayIso : prev));
      const [py, pm] = prevToday.split('-').map(Number);
      const [ny, nm] = todayIso.split('-').map(Number);
      if (py && pm && ny && nm && (py !== ny || pm !== nm)) {
        setViewYear((y) => (y === py ? ny : y));
        setViewMonth((m) => (m === pm - 1 ? nm - 1 : m));
      }
    }
  }, [todayIso]);

  const creatingRef = useRef(creating);
  creatingRef.current = creating;
  useEffect(() => {
    if (typeof onRegisterBackHandler !== 'function') return undefined;
    const handler = () => {
      if (!creatingRef.current) return false;
      setCreating(false);
      return true;
    };
    const unregister = onRegisterBackHandler(handler);
    return () => {
      if (typeof unregister === 'function') {
        unregister();
      } else {
        onRegisterBackHandler(null);
      }
    };
  }, [onRegisterBackHandler]);

  const { title, cells } = useMemo(() => buildMonthGrid(viewYear, viewMonth), [viewYear, viewMonth]);
  const dayInfo = attendanceDays[selectedDate];
  const isCurrentMonth = viewYear === now.getFullYear() && viewMonth === now.getMonth();

  const shiftMonth = (delta) => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0, width: '100%' }}>
      {/* Legend Pills */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <span className="px-pill-btn" style={{ fontSize: 11.5, padding: '5px 10px', background: 'var(--px-surface-container)' }}>
          <span style={{ width: 8, height: 8, borderRadius: 99, background: '#EF4444' }} />
          Полное отсутствие
        </span>
        <span className="px-pill-btn" style={{ fontSize: 11.5, padding: '5px 10px', background: 'var(--px-surface-container)' }}>
          <span style={{ width: 8, height: 8, borderRadius: 99, background: '#F59E0B' }} />
          Частичное
        </span>
        <span className="px-pill-btn" style={{ fontSize: 11.5, padding: '5px 10px', background: 'var(--px-surface-container)' }}>
          <span style={{ width: 7, height: 7, borderRadius: 99, background: 'var(--px-primary)' }} />
          Событие
        </span>
      </div>

      {/* M3 Expressive Calendar Grid */}
      <div className="px-card">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 12, minWidth: 0 }}>
          <button
            type="button"
            className="px-pill-btn"
            style={{ width: 34, height: 34, padding: 0 }}
            onClick={() => shiftMonth(-1)}
            aria-label="Предыдущий месяц"
          >
            <IconChevron dir="left" size={14} />
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <span className="px-display" style={{ fontSize: 17, color: 'var(--px-on-surface)', minWidth: 0, overflowWrap: 'anywhere' }}>{title}</span>
            {!isCurrentMonth && (
              <button
                type="button"
                className="px-pill-btn active"
                style={{ padding: '4px 10px', fontSize: 11 }}
                onClick={() => {
                  setViewYear(now.getFullYear());
                  setViewMonth(now.getMonth());
                  setSelectedDate(todayIso);
                }}
              >
                Сегодня
              </button>
            )}
          </div>
          <button
            type="button"
            className="px-pill-btn"
            style={{ width: 34, height: 34, padding: 0 }}
            onClick={() => shiftMonth(1)}
            aria-label="Следующий месяц"
          >
            <IconChevron dir="right" size={14} />
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', textAlign: 'center', fontSize: 11, fontWeight: 700, marginBottom: 6, minWidth: 0 }}>
          {['ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ', 'СБ', 'ВС'].map((d, i) => (
            <div key={d} style={{ color: i >= 5 ? 'var(--px-primary)' : 'var(--px-muted)', minWidth: 0 }}>{d}</div>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 5, minWidth: 0 }}>
          {cells.map((c, idx) => {
            if (!c) return <div key={`e-${idx}`} />;
            const info = attendanceDays[c.iso];
            const isSel = c.iso === selectedDate;
            const isToday = c.iso === todayIso;
            const absCls = info?.type === 'complete' ? 'is-complete' : info?.type === 'partial' ? 'is-partial' : '';
            return (
              <button
                key={c.iso}
                type="button"
                onClick={() => setSelectedDate(c.iso)}
                className={`px-cal-cell ${absCls} ${isSel ? 'is-selected' : isToday ? 'is-today' : ''}`.trim()}
              >
                <span className="px-display" style={{ fontSize: 13.5 }}>{c.day}</span>
                {info?.events?.length > 0 && (
                  <span
                    style={{
                      width: 4,
                      height: 4,
                      borderRadius: 99,
                      background: isSel ? 'var(--px-on-primary)' : 'var(--px-primary)',
                      marginTop: 1,
                    }}
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Day Info Card */}
      <div className="px-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="px-display" style={{ fontSize: 16.5, color: 'var(--px-on-surface)' }}>
              {selectedDate.split('-').reverse().join('.')}
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--px-on-surface-variant)', marginTop: 2, overflowWrap: 'anywhere' }}>
              {dayInfo?.reason || 'Нет уведомлений об отсутствии'}
            </div>
          </div>
          {dayInfo?.id && (
            <button
              type="button"
              onClick={() => onDeleteAbsence(dayInfo.id, selectedDate)}
              className="px-pill-btn"
              style={{ color: '#EF4444', fontSize: 12 }}
            >
              Удалить
            </button>
          )}
        </div>

        {dayInfo?.events?.map((ev, i) => (
          <div
            key={i}
            className="px-card-low"
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '9px 12px', minWidth: 0 }}
          >
            <span style={{ fontSize: 13, fontWeight: 600, minWidth: 0, flex: 1, overflowWrap: 'anywhere' }}>{ev.title}</span>
            {ev.time && <span className="tabular" style={{ fontSize: 12, color: 'var(--px-primary)', fontWeight: 700, flexShrink: 0 }}>{ev.time}</span>}
          </div>
        ))}

        <button type="button" className="px-primary-btn" onClick={() => setCreating(true)}>
          + Сообщить об отсутствии
        </button>
      </div>

      {/* M3 Expressive Modal Dialog for Absence Notification (portaled above header & dock) */}
      {creating &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="px-modal-backdrop" onClick={() => setCreating(false)}>
            <div className="px-modal-card" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 17, fontWeight: 800 }}>Уведомление об отсутствии</div>
                  <div style={{ fontSize: 12.5, color: 'var(--px-muted)', marginTop: 2 }}>
                    Дата: {selectedDate.split('-').reverse().join('.')}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setCreating(false)}
                  className="px-pill-btn"
                  style={{ width: 34, height: 34, padding: 0 }}
                  aria-label="Закрыть"
                >
                  <IconClose size={16} />
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--px-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Причина
                </div>
                {safeReasons.map((r) => {
                  const selected = Number(reasonId) === Number(r.id);
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setReasonId(r.id)}
                      style={{
                        padding: '10px 13px',
                        borderRadius: selected ? 999 : 16,
                        background: selected ? 'var(--px-primary-container)' : 'var(--px-surface)',
                        color: selected ? 'var(--px-on-primary-container)' : 'var(--px-on-surface)',
                        border: `1.5px solid ${selected ? 'var(--px-primary)' : 'var(--px-outline)'}`,
                        textAlign: 'left',
                        fontSize: 13,
                        fontWeight: selected ? 700 : 500,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{r.name}</span>
                      {selected && <span style={{ display: 'inline-flex', flexShrink: 0 }}><IconCheck size={14} /></span>}
                    </button>
                  );
                })}
              </div>

              <input
                type="text"
                placeholder="Комментарий (необязательно)..."
                value={absComment}
                onChange={(e) => setAbsComment(e.target.value)}
                style={{
                  width: '100%',
                  minWidth: 0,
                  padding: '11px 13px',
                  borderRadius: 16,
                  background: 'var(--px-surface)',
                  color: 'var(--px-on-surface)',
                  border: '1px solid var(--px-outline)',
                  fontSize: 13.5,
                }}
              />

              <div style={{ display: 'flex', gap: 8, marginTop: 2 }}>
                <button type="button" className="px-tonal-btn" style={{ flex: 1 }} onClick={() => setCreating(false)}>
                  Отмена
                </button>
                <button
                  type="button"
                  className="px-primary-btn"
                  style={{ flex: 1 }}
                  onClick={() => {
                    onSaveAbsence(selectedDate, reasonId, absComment);
                    setCreating(false);
                    setAbsComment('');
                  }}
                >
                  Отправить
                </button>
              </div>
            </div>
          </div>,
          document.querySelector('.app-device') || document.body
        )}
    </div>
  );
});

/* ---------------- 4. GOOGLE PIXEL LIBRARY ---------------- */
export const PixelLibraryView = memo(function PixelLibraryView({ onOpenPortal }) {
  const portalUrl = 'https://uchebnik-epos.permkrai.ru/';
  const sections = [
    { title: 'Учебники ФГОС', sub: 'Цифровые пособия', shape: 'cookie12', fill: 'var(--px-primary-container)' },
    { title: 'Тренажёры', sub: 'Интерактивные тесты', shape: 'clover4', fill: 'var(--px-tertiary-container)' },
    { title: 'Видеоуроки', sub: 'Разборы сложных тем', shape: 'sunny8', fill: 'var(--px-secondary-container)' },
    { title: 'ГИА и СПО', sub: 'Подготовка и кейсы', shape: 'arch', fill: 'var(--px-primary-container)' },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0, width: '100%' }}>
      <div className="px-hero-glance" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
          <M3ExpressiveShape shape="arch" size={50} fill="var(--px-primary)">
            <span style={{ color: 'var(--px-on-primary)', display: 'inline-flex' }}>
              <IconLibrary size={22} active />
            </span>
          </M3ExpressiveShape>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 19, fontWeight: 800, overflowWrap: 'anywhere' }}>Библиотека ЭПОС</div>
            <div style={{ fontSize: 12.5, opacity: 0.84, overflowWrap: 'anywhere' }}>Официальный каталог Пермского края</div>
          </div>
        </div>
        <div style={{ fontSize: 13.5, opacity: 0.88, lineHeight: 1.45 }}>
          Учебные пособия, интерактивные задания и материалы для школ и программ СПО
        </div>
        <button type="button" className="px-primary-btn" onClick={() => onOpenPortal(portalUrl)}>
          Открыть каталог permkrai.ru
        </button>
      </div>

      <div className="px-bento-grid" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)' }}>
        {sections.map((sec) => (
          <button
            key={sec.title}
            type="button"
            onClick={() => onOpenPortal(portalUrl)}
            className="px-bento-tile is-clickable"
          >
            <M3ExpressiveShape shape={sec.shape} size={36} fill={sec.fill}>
              <span style={{ color: 'var(--px-on-surface)', display: 'inline-flex' }}>
                <IconLibrary size={16} />
              </span>
            </M3ExpressiveShape>
            <div style={{ minWidth: 0, width: '100%' }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--px-on-surface)', overflowWrap: 'anywhere' }}>{sec.title}</div>
              <div style={{ fontSize: 11.5, color: 'var(--px-muted)', marginTop: 2, overflowWrap: 'anywhere' }}>{sec.sub}</div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
});

/* ---------------- 5. GOOGLE PIXEL SETTINGS & PROFILE (ANDROID 16) ---------------- */
export const PixelProfileView = memo(function PixelProfileView({
  activeProfile,
  profiles,
  onSelectProfile,
  gradeScale,
  onChangeGradeScale,
  onSelectStyle,
  themeMode = 'auto',
  onChangeThemeMode,
  pixelSeed = 'blue',
  onChangePixelSeed,
  notificationsEnabled = true,
  onToggleNotifications,
  onTestNotification,
  notificationState = null,
  onRequestNotificationPermission = null,
  onOpenBackgroundPollSettings = null,
  updateState,
  onCheckUpdates,
  onOpenModal,
  unreadNewsCount,
  unreadChatsCount,
  onLogout,
  newYearTheme = true,
  onToggleNewYearTheme = null,
  onOpenSplashPreview = null,
  onOpenUrl = null,
  reportsEnabled = false,
}) {
  const isSpo = isCollegeProfile(activeProfile);
  const roleBadge = activeProfile?.roleLabel || (activeProfile?.role === 'teacher' ? 'Педагог' : isSpo ? 'Студент СПО' : 'Ученик');
  const systemGranted = notificationState ? Boolean(notificationState.systemGranted) : true;
  const needsSettings = Boolean(notificationState?.needsSettings);
  const fastBackgroundReady = notificationState ? Boolean(notificationState.fastBackgroundReady) : true;
  const effectiveNotifEnabled = systemGranted && Boolean(notificationsEnabled);
  const isCheckingUpdates = Boolean(updateState?.checking);
  const currentVersionName = updateState?.currentVersionName || '1.6.0-v32';
  const activeHotUiVersion = updateState?.activeHotUiVersion || 32;
  const manualFeedback = updateState?.manualFeedback ? String(updateState.manualFeedback).trim() : '';
  const lastCheckStatus = String(updateState?.lastCheckStatus || '').toLowerCase();
  const lastFeedbackRef = useRef(manualFeedback);
  const lastStatusRef = useRef(lastCheckStatus);
  useEffect(() => {
    if (manualFeedback) {
      lastFeedbackRef.current = manualFeedback;
      lastStatusRef.current = lastCheckStatus;
    }
  }, [manualFeedback, lastCheckStatus]);
  const displayedFeedback = manualFeedback || lastFeedbackRef.current;
  const displayedStatus = manualFeedback ? lastCheckStatus : lastStatusRef.current;

  const stylesCatalog = [
    { id: 'pixel', name: 'Google Pixel', sub: 'Активен · Material You', icon: '/icon-pixel.png', active: true },
    { id: 'guofeng', name: 'Небесный Восток', sub: 'Сапфир и золото', icon: '/icon-guofeng.png', active: false },
  ];

  const seeds = [
    { id: 'blue', label: 'Кобальт', primary: '#1A73E8', secondary: '#8AB4F8', tertiary: '#38D9C0' },
    { id: 'sage', label: 'Шалфей', primary: '#1F6D39', secondary: '#9AD7A3', tertiary: '#A7DCEB' },
    { id: 'terracotta', label: 'Терракота', primary: '#B34329', secondary: '#FFB4A2', tertiary: '#E7C26C' },
    { id: 'violet', label: 'Лаванда', primary: '#6750A4', secondary: '#CFBCFF', tertiary: '#F3B7CE' },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0, width: '100%' }}>
      {/* Scalloped Profile Hero Card with School / College awareness */}
      <div className="px-hero-glance" style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <M3ExpressiveShape shape="cookie12" size={62} fill="var(--px-primary)">
          <span className="px-display" style={{ fontSize: 19, color: 'var(--px-on-primary)' }}>
            {activeProfile?.initials || 'ЭП'}
          </span>
        </M3ExpressiveShape>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 17.5, fontWeight: 800, lineHeight: 1.2, overflowWrap: 'anywhere' }}>
              {activeProfile?.name || 'Пользователь ЭПОС'}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 5 }}>
            <span
              style={{
                fontSize: 10.5,
                fontWeight: 800,
                padding: '2px 8px',
                borderRadius: 999,
                background: 'var(--px-surface)',
                color: 'var(--px-primary)',
              }}
            >
              {roleBadge}
            </span>
            {activeProfile?.className && (
              <span style={{ fontSize: 12.5, fontWeight: 700, opacity: 0.92, overflowWrap: 'anywhere' }}>
                {activeProfile.className}
              </span>
            )}
          </div>
          {activeProfile?.school && (
            <div style={{ fontSize: 12, opacity: 0.84, marginTop: 4, lineHeight: 1.3, overflowWrap: 'anywhere' }}>
              {activeProfile.school}
            </div>
          )}
          {activeProfile?.mentor && (
            <div style={{ fontSize: 11.5, opacity: 0.84, marginTop: 2, overflowWrap: 'anywhere' }}>
              {isSpo ? 'Куратор:' : 'Кл. руководитель:'} {activeProfile.mentor}
            </div>
          )}
        </div>
      </div>

      {/* Обои и стиль Monet */}
      <div className="px-card" style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
        <div style={{ fontSize: 14.5, fontWeight: 800, color: 'var(--px-on-surface)' }}>Обои и стиль Monet</div>
        {onChangeThemeMode && (
          <M3ConnectedGroup
            compact
            value={themeMode}
            onChange={onChangeThemeMode}
            options={[
              { id: 'auto', label: 'Авто' },
              { id: 'dark', label: 'Тёмная' },
              { id: 'light', label: 'Светлая' },
            ]}
          />
        )}
        {onChangePixelSeed && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 7 }}>
            {seeds.map((s) => (
              <M3ColorWheelSwatch
                key={s.id}
                label={s.label}
                primary={s.primary}
                secondary={s.secondary}
                tertiary={s.tertiary}
                active={pixelSeed === s.id}
                onClick={() => onChangePixelSeed(s.id)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Новогоднее оформление (рядом с оформлением — видно сразу без прокрутки!) */}
      {onToggleNewYearTheme && (
        <div className="px-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0, flex: 1 }}>
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: 14,
                background: '#233866',
                border: '1px solid rgba(182, 208, 255, 0.36)',
                color: '#e5efff',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
              aria-hidden="true"
            >
              <NewYearSnowflakeIcon size={18} color="#e5efff" />
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 14.5, fontWeight: 800, color: 'var(--px-on-surface)', lineHeight: 1.2 }}>
                Новогоднее оформление
              </div>
              <div style={{ fontSize: 12, color: 'var(--px-muted)', marginTop: 2, lineHeight: 1.3 }}>
                {newYearTheme ? 'Включено · зимняя шапка с мишкой и снегом' : 'Отключено · классическая шапка'}
              </div>
            </div>
          </div>
          <M3ExpressiveSwitch
            checked={newYearTheme}
            onChange={onToggleNewYearTheme}
            ariaLabel="Новогоднее оформление"
          />
        </div>
      )}

      {/* Стиль и иконка приложения */}
      <div className="px-card" style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <span style={{ fontSize: 14.5, fontWeight: 800, color: 'var(--px-on-surface)', minWidth: 0 }}>Стиль и иконка приложения</span>
          <span style={{ fontSize: 12, color: 'var(--px-muted)', flexShrink: 0 }}>2 стиля</span>
        </div>
        <div className="px-group-list">
          {stylesCatalog.map((st, idx) => (
            <button
              key={st.id}
              type="button"
              onClick={() => onSelectStyle(st.id)}
              className="px-group-item"
              style={{
                '--stagger': idx,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                minWidth: 0,
                textAlign: 'left',
                background: st.active ? 'var(--px-primary-container)' : undefined,
                color: st.active ? 'var(--px-on-primary-container)' : undefined,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
                <img src={st.icon} alt={st.name} style={{ width: 34, height: 34, borderRadius: 10, flexShrink: 0 }} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.2, overflowWrap: 'anywhere' }}>{st.name}</div>
                  <div style={{ fontSize: 11.5, opacity: 0.78, marginTop: 1, overflowWrap: 'anywhere' }}>{st.sub}</div>
                </div>
              </div>
              {st.active && (
                <span className="px-pill-btn active" style={{ fontSize: 11, padding: '5px 10px' }}>
                  Активен
                </span>
              )}
            </button>
          ))}
        </div>
        {onOpenSplashPreview && (
          <button
            type="button"
            onClick={onOpenSplashPreview}
            className="px-pill-btn tonal"
            style={{ width: '100%', fontSize: 12.5, marginTop: 2 }}
          >
            Экран загрузки (бета-превью)
          </button>
        )}
      </div>

      {/* Уведомления об оценках + Expressive Switch */}
      {onToggleNotifications && (
        <div className="px-card" style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 14.5, fontWeight: 800, color: 'var(--px-on-surface)' }}>Уведомления о новых оценках</div>
              <div style={{ fontSize: 12, color: !systemGranted ? 'var(--amber-text)' : 'var(--px-muted)', marginTop: 1, fontWeight: !systemGranted ? 600 : 400 }}>
                {!systemGranted
                  ? 'Нет разрешения в системе'
                  : effectiveNotifEnabled
                    ? fastBackgroundReady
                      ? 'Фоновая проверка каждые 30 сек'
                      : 'Фоновая проверка (экономия энергии активна)'
                    : 'Отключены'}
              </div>
            </div>
            <M3ExpressiveSwitch
              checked={effectiveNotifEnabled}
              onChange={onToggleNotifications}
              ariaLabel="Уведомления о новых оценках"
            />
          </div>

          <ExpandablePanel expanded={!systemGranted} mounted={true}>
            <div style={{ paddingTop: 9 }}>
              <div
                style={{
                  padding: '11px 13px',
                  borderRadius: 20,
                  background: 'var(--px-surface-container-high)',
                  border: '1px solid var(--px-outline)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 9,
                  minWidth: 0,
                }}
              >
                <div style={{ fontSize: 12.5, lineHeight: 1.38, color: 'var(--px-on-surface-variant)', overflowWrap: 'anywhere' }}>
                  Чтобы получать уведомления о новых оценках, разрешите их для приложения.
                </div>
                <button
                  type="button"
                  onClick={() => onRequestNotificationPermission && onRequestNotificationPermission()}
                  className="px-pill-btn active"
                  style={{ width: '100%', fontSize: 12.5 }}
                >
                  {needsSettings ? 'Открыть настройки уведомлений' : 'Разрешить уведомления'}
                </button>
              </div>
            </div>
          </ExpandablePanel>

          <ExpandablePanel expanded={Boolean(effectiveNotifEnabled && !fastBackgroundReady && onOpenBackgroundPollSettings)} mounted={true}>
            <div style={{ paddingTop: 9 }}>
              <div
                style={{
                  padding: '10px 13px',
                  borderRadius: 18,
                  background: 'var(--px-surface-container-high)',
                  border: '1px solid var(--px-outline)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  minWidth: 0,
                }}
              >
                <div style={{ fontSize: 12, lineHeight: 1.38, color: 'var(--px-on-surface-variant)', overflowWrap: 'anywhere' }}>
                  Чтобы оценки проверялись в фоне каждые ~30 сек без постоянного значка в шторке, разрешите фоновую работу без ограничений.
                </div>
                <button
                  type="button"
                  onClick={() => onOpenBackgroundPollSettings && onOpenBackgroundPollSettings()}
                  className="px-pill-btn tonal"
                  style={{ width: '100%', fontSize: 12 }}
                >
                  Настроить проверку каждые 30 сек
                </button>
              </div>
            </div>
          </ExpandablePanel>

          {onTestNotification && (
            <div style={{ paddingTop: 9 }}>
              <button type="button" className="px-pill-btn tonal" style={{ fontSize: 12 }} onClick={onTestNotification}>
                Проверить уведомление
              </button>
            </div>
          )}
        </div>
      )}

      {profiles.length > 1 && (
        <div className="px-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 14.5, fontWeight: 800, color: 'var(--px-on-surface)' }}>Профили</div>
          <div className="px-group-list">
            {profiles.map((p, idx) => {
              const isAct = p.id === activeProfile.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectProfile(p.id)}
                  className="px-group-item"
                  style={{
                    '--stagger': idx,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    textAlign: 'left',
                    background: isAct ? 'var(--px-primary-container)' : undefined,
                    color: isAct ? 'var(--px-on-primary-container)' : undefined,
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 700, fontSize: 13.5, overflowWrap: 'anywhere' }}>{p.name}</div>
                    {p.className && <div style={{ fontSize: 11.5, opacity: 0.78, overflowWrap: 'anywhere' }}>{p.className}</div>}
                  </div>
                  <span style={{ fontSize: 12, fontWeight: 700, flexShrink: 0 }}>{isAct ? 'Активен' : 'Выбрать'}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Шкала оценивания */}
      <div className="px-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 14.5, fontWeight: 800, color: 'var(--px-on-surface)' }}>Шкала оценивания</div>
        <M3ConnectedGroup
          compact
          value={gradeScale}
          onChange={onChangeGradeScale}
          options={[
            { id: 'five', label: '5-балльная' },
            { id: 'hundred', label: '100-балльная' },
            { id: 'original', label: 'Оригинальная' },
          ]}
        />
      </div>

      {/* Обновление и версия */}
      <div className="px-card" style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 14.5, fontWeight: 800, color: 'var(--px-on-surface)' }}>Обновление и версия</div>
              <div className="tabular" style={{ fontSize: 12, color: 'var(--px-muted)', marginTop: 1 }}>
                Версия {currentVersionName} · UI v{activeHotUiVersion}
              </div>
            </div>
            <M3ExpressiveShape shape="sunny8" size={38} fill="var(--px-primary-container)">
              <span style={{ color: 'var(--px-on-primary-container)', display: 'inline-flex' }}>
                <IconDownload size={16} />
              </span>
            </M3ExpressiveShape>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', minHeight: 40, minWidth: 0 }}>
            <button
              type="button"
              disabled={isCheckingUpdates}
              onClick={() => onCheckUpdates && onCheckUpdates()}
              className={`px-pill-btn ${lastCheckStatus === 'apk_available' ? 'active' : 'tonal'}`}
              style={{
                width: '100%',
                minHeight: 40,
                fontSize: 12.5,
                opacity: isCheckingUpdates ? 0.84 : 1,
                transition: 'opacity 180ms ease, background-color 180ms ease, transform 160ms var(--m3-spring-default)',
              }}
            >
              {isCheckingUpdates ? (
                <M3ExpressiveLoader size={22} />
              ) : (
                <IconDownload size={14} />
              )}
              <span>{isCheckingUpdates ? 'Проверка обновлений...' : 'Проверить обновления'}</span>
            </button>
          </div>
        </div>

        <ExpandablePanel expanded={Boolean(manualFeedback)} mounted={true}>
          <div style={{ paddingTop: 10 }}>
            <div
              style={{
                padding: '7px 11px',
                borderRadius: 14,
                fontSize: 12,
                fontWeight: 600,
                lineHeight: 1.35,
                overflowWrap: 'anywhere',
                border: '1px solid var(--px-outline-variant)',
                background:
                  displayedStatus === 'apk_available' || displayedStatus === 'hot_ui_applied'
                    ? 'var(--px-primary-container)'
                    : displayedStatus === 'up_to_date'
                      ? 'var(--green-soft)'
                      : displayedStatus === 'offline'
                        ? 'var(--amber-soft)'
                        : 'var(--px-surface)',
                color:
                  displayedStatus === 'apk_available' || displayedStatus === 'hot_ui_applied'
                    ? 'var(--px-on-primary-container)'
                    : displayedStatus === 'up_to_date'
                      ? 'var(--green-text)'
                      : displayedStatus === 'offline'
                        ? 'var(--amber-text)'
                        : 'var(--px-on-surface-variant)',
              }}
            >
              {displayedFeedback}
            </div>
          </div>
        </ExpandablePanel>
      </div>

      {/* Android 16 Grouped Settings Actions */}
      <div className="px-group-list">
        {[
          {
            label: 'Уведомления и чаты',
            sub: `Новых событий: ${unreadNewsCount + unreadChatsCount}`,
            icon: <IconBell size={16} />,
            click: () => onOpenModal('notifications'),
          },
          {
            label: 'Пропуск QR СКУД',
            sub: isSpo ? 'Вход в корпус' : 'Вход в учебное заведение',
            icon: <IconQr size={16} />,
            click: () => onOpenModal('qr'),
          },
          {
            label: 'Алиса и Маруся',
            sub: 'Генерация кодового слова',
            icon: <IconMic size={16} />,
            click: () => onOpenModal('voice'),
          },
          {
            label: 'Telegram-канал',
            sub: 'Новости и обновления · @epos_perm',
            icon: (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M21.9 4.4c.3-1.2-.8-2.2-2-1.7L2.6 9.5c-1.2.5-1.1 2.2.1 2.6l4.4 1.4 1.7 5.2c.3 1 1.6 1.3 2.3.5l2.5-2.6 4.7 3.5c.9.7 2.2.2 2.4-.9L21.9 4.4zm-4.1 3.7-7.7 7-.3 3.1-1.2-3.8 9.2-6.3z" />
              </svg>
            ),
            click: () => {
              const url = 'https://t.me/epos_perm';
              if (typeof onOpenUrl === 'function') onOpenUrl(url);
              else if (typeof window !== 'undefined' && typeof window.open === 'function') window.open(url, '_blank', 'noopener,noreferrer');
            },
          },
          {
            label: 'Сообщить об ошибке',
            sub: reportsEnabled ? 'Анонимный отчёт разработчику' : 'GitHub Issues или Telegram',
            icon: <IconUser size={16} />,
            click: () => onOpenModal('support'),
          },
        ].map((row, idx) => (
          <button
            key={row.label}
            type="button"
            onClick={row.click}
            className="px-group-item"
            style={{ '--stagger': idx, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, width: '100%', minWidth: 0, textAlign: 'left' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0, flex: 1 }}>
              <span
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 999,
                  background: 'var(--px-secondary-container)',
                  color: 'var(--px-on-secondary-container)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                {row.icon}
              </span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--px-on-surface)', overflowWrap: 'anywhere' }}>{row.label}</div>
                <div style={{ fontSize: 11.5, color: 'var(--px-muted)', overflowWrap: 'anywhere' }}>{row.sub}</div>
              </div>
            </div>
            <span style={{ display: 'inline-flex', flexShrink: 0 }}>
              <IconChevron dir="right" size={14} />
            </span>
          </button>
        ))}

        <button
          type="button"
          onClick={onLogout}
          className="px-group-item"
          style={{ '--stagger': 5, textAlign: 'center', color: 'var(--px-error, #EF4444)', fontWeight: 800, fontSize: 14 }}
        >
          Выйти из аккаунта ЭПОС
        </button>
      </div>

      <AboutFooter variant="pixel" onOpenUrl={onOpenUrl} />
    </div>
  );
});

/* ---------------- 6. GOOGLE PIXEL JOURNAL ---------------- */
export const PixelJournalView = memo(function PixelJournalView({ onShowToast, onOpenUrl = null }) {
  const handleOpenJournal = () => {
    const url = 'https://edu-epos.permkrai.ru/';
    if (typeof onOpenUrl === 'function') {
      onOpenUrl(url);
    } else if (typeof window !== 'undefined' && typeof window.open === 'function') {
      window.open(url, '_blank', 'noopener,noreferrer');
    } else if (typeof onShowToast === 'function') {
      onShowToast('Откройте веб-кабинет учителя');
    }
  };

  return (
    <div className="px-hero-glance" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
        <M3ExpressiveShape shape="arch" size={46} fill="var(--px-primary)">
          <span style={{ color: 'var(--px-on-primary)', display: 'inline-flex' }}>
            <IconJournal size={21} active />
          </span>
        </M3ExpressiveShape>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 18, fontWeight: 800, overflowWrap: 'anywhere' }}>Журнал педагога</div>
          <div style={{ fontSize: 12, opacity: 0.8, overflowWrap: 'anywhere' }}>Электронный журнал и отчётность</div>
        </div>
      </div>
      <button type="button" className="px-primary-btn" onClick={handleOpenJournal}>
        Открыть веб-журнал
      </button>
    </div>
  );
});
