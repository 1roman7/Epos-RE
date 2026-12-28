import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import {
  GuofengHandscroll,
  GuofengHangingBanners,
  GuofengHeroComposite,
  GuofengKnotPillar,
  GuofengMoonGate,
  GuofengPlaque,
  GuofengSealBadge,
  GuofengSectionDivider,
} from './GuofengOrnaments';
import {
  IconCheck,
  IconChevron,
  IconMic,
  IconPaperclip,
  IconQr,
} from './Icons';
import {
  NewYearCardIcon,
  NewYearGuofengPavilionScene,
  NewYearSimpleSwitch,
  NewYearSnowflakeIcon,
  NewYearStatusBadge,
  NewYearWaveProgress,
  nyDateKicker,
  nyShortDayLabel,
} from './NewYearTheme';
import { LiquidGlassSegmented } from './LiquidGlass';
import { ExpandableLessonDetails, ExpandablePanel, useDaySlideDirection, useSyncedExpand } from './ExpandableLessonCard';
import AboutFooter from './AboutFooter';

const EMPTY_LESSONS = [];

const GF_MARKS_SEG_STYLE = { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', minWidth: 0, maxWidth: '100%' };
const GF_MARKS_SEG_OPTIONS = [
  { id: 'all', label: 'Все оценки' },
  { id: 'final', label: 'Итоговые оценки' },
];

const GF_SCALE_SEG_STYLE = { gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', minWidth: 0, maxWidth: '100%' };
const GF_SCALE_SEG_OPTIONS = [
  { id: 'five', label: '5-балльная' },
  { id: 'hundred', label: '100-балльная' },
  { id: 'original', label: 'Оригинальная' },
];

function formatFivesWord(n) {
  const abs = Math.abs(Math.trunc(Number(n) || 0));
  const mod100 = abs % 100;
  const mod10 = abs % 10;
  if (mod100 >= 11 && mod100 <= 14) return 'пятёрок';
  if (mod10 === 1) return 'пятёрка';
  if (mod10 >= 2 && mod10 <= 4) return 'пятёрки';
  return 'пятёрок';
}

const sealTone = (val) => {
  if (val >= 5) return 'jade';
  if (val === 4) return 'ivory';
  if (val === 3) return 'gold';
  return 'crimson'; // Mapped cleanly to deep sapphire + gold seal in GuofengOrnaments
};

const HAN_NUMS = ['壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖', '拾'];

const GuofengLessonCard = memo(function GuofengLessonCard({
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
  const { shouldRender, visualOpen } = useSyncedExpand(isExpanded);

  return (
    <GuofengPlaque
      data-lesson-dom-id={String(lessonKey)}
      variant="jade"
      wings={isLive}
      staggerIdx={idx}
      watermark={HAN_NUMS[(Math.max(1, Number(lesson.num || 1)) - 1) % 10]}
      className={`epos-exp-card ${visualOpen ? 'is-expanded' : ''} ${isHighlighted ? 'epos-notif-focus' : ''}`}
      style={{ padding: visualOpen ? '15px 17px 18px' : '14px 16px' }}
      corners={['tr', 'bl']}
      cornerSize={18}
    >
      <div style={{ display: 'flex', gap: 10, minWidth: 0 }}>
        <GuofengKnotPillar eduType={lesson.eduType} />

        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <div
            className="epos-exp-header"
            onClick={() => onToggleExpand(lessonKey)}
            style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, cursor: 'pointer', minWidth: 0 }}
          >
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, fontSize: 11.5, color: '#ABD2FA', minWidth: 0 }}>
                <span className="mono" style={{ fontWeight: 700, color: '#E8C872' }}>
                  {lesson.num} · {lesson.timeStart}–{lesson.timeEnd}
                </span>
                {lesson.room && <span style={{ overflowWrap: 'anywhere' }}>· {lesson.room}</span>}
                {lesson.isRemote && (
                  <span style={{ fontSize: 9.5, fontWeight: 700, padding: '1px 6px', borderRadius: 3, background: 'rgba(0, 212, 255, 0.22)', color: '#8CF0FF', border: '1px solid #48E0FF' }}>
                    Дистант
                  </span>
                )}
                {!lesson.isRemote && lesson.isElectronic && (
                  <span style={{ fontSize: 9.5, fontWeight: 700, padding: '1px 6px', borderRadius: 3, background: 'rgba(139, 92, 246, 0.28)', color: '#D8EBFF', border: '1px solid #A78BFA' }}>
                    Эл. форма
                  </span>
                )}
                {lesson.replaced && (
                  <span style={{ fontSize: 9.5, fontWeight: 700, padding: '1px 6px', borderRadius: 3, background: '#1B2CC1', color: '#FFFFFF', border: '1px solid #E8C872' }}>
                    Замена
                  </span>
                )}
                {lesson.absent && (
                  <span style={{ fontSize: 9.5, fontWeight: 700, padding: '1px 6px', borderRadius: 3, background: '#3D518C', color: '#F2F8FF', border: '1px solid #E8C872' }}>
                    Н
                  </span>
                )}
              </div>
              <div className="gf-serif epos-exp-title" style={{ fontSize: 19, fontWeight: 700, color: '#F2F8FF', marginTop: 1, overflowWrap: 'anywhere' }}>
                {lesson.subject}
              </div>
              {lesson.topic && (
                <div className={`epos-exp-preview-wrap ${visualOpen ? 'is-collapsed' : ''}`}>
                  <div className="epos-exp-preview-inner">
                    <div style={{ fontSize: 12, color: '#D8EBFF', lineHeight: 1.36, paddingTop: 2, overflowWrap: 'anywhere' }}>
                      {lesson.topic}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, maxWidth: '55%', minWidth: 0 }}>
              {lesson.grades && lesson.grades.length > 0 && (
                <div
                  aria-hidden={visualOpen}
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'flex-end',
                    gap: 5,
                    minWidth: 0,
                    opacity: visualOpen ? 0 : 1,
                    pointerEvents: visualOpen ? 'none' : 'auto',
                    transition: 'opacity 170ms ease',
                  }}
                  onClick={(e) => {
                    if (!visualOpen) e.stopPropagation();
                  }}
                >
                  {lesson.grades.map((g) => (
                    <GuofengSealBadge
                      key={g.id}
                      text={formatMarkValue(g, gradeScale)}
                      weight={g.weight}
                      tone={sealTone(g.val)}
                      onClick={() => !visualOpen && onOpenGradeToast(lesson.subject, g)}
                    />
                  ))}
                </div>
              )}
              <span className="epos-exp-chevron" style={{ color: '#E8C872' }}>
                <IconChevron dir="right" size={14} />
              </span>
            </div>
          </div>

          {hasLessonHomework(lesson) && (
            <div className={`epos-exp-preview-wrap ${visualOpen ? 'is-collapsed' : ''}`}>
              <div className="epos-exp-preview-inner">
                <div style={{ padding: '9px 0 5px' }}>
                  <GuofengHandscroll rightTag="ДЗ">
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 9, minWidth: 0 }}>
                      <button
                        type="button"
                        tabIndex={visualOpen ? -1 : undefined}
                        onClick={() => !visualOpen && onToggleHomeworkDone(dayMeta.iso, lesson.id, lesson.homework)}
                        className={`gf-hw-stamp ${lesson.homework.done ? 'stamped' : ''}`}
                        aria-label="Отметить ДЗ выполненным"
                      >
                        {lesson.homework.done ? <IconCheck size={14} /> : '印'}
                      </button>

                      <div onClick={() => !visualOpen && onToggleExpand(lessonKey)} style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span style={{ fontSize: 11, fontWeight: 700, color: lesson.homework.done ? '#1B2CC1' : '#5A3E1B' }}>
                            {lesson.homework.done ? 'Выполнено' : 'Домашнее задание'}
                          </span>
                          {lesson.homework.attachments?.length > 0 && (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10.5, color: '#6E502C' }}>
                              <IconPaperclip size={11} /> {lesson.homework.attachments.length}
                            </span>
                          )}
                        </div>
                        <div
                          style={{
                            fontSize: 12.5,
                            color: lesson.homework.done ? '#7B6751' : '#1E1712',
                            textDecoration: lesson.homework.done ? 'line-through' : 'none',
                            marginTop: 2,
                            lineHeight: 1.38,
                            fontWeight: 500,
                            overflowWrap: 'anywhere',
                            wordBreak: 'break-word',
                          }}
                        >
                          {Boolean(lesson.homework.text && String(lesson.homework.text).trim())
                            ? lesson.homework.text
                            : 'Прикреплённые файлы'}
                        </div>
                      </div>
                    </div>
                  </GuofengHandscroll>
                </div>
              </div>
            </div>
          )}

          <ExpandableLessonDetails
            lesson={lesson}
            dayMeta={dayMeta}
            variant="guofeng"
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
      </div>
    </GuofengPlaque>
  );
});

/* ---------------- 1. ДНЕВНИК («НЕБЕСНЫЙ ВОСТОК») ---------------- */
export const GuofengDiaryView = memo(function GuofengDiaryView({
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
  const [onlyWithHw, setOnlyWithHw] = useState(false);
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

  useEffect(() => {
    if (newYearTheme) setOnlyWithHw(false);
  }, [newYearTheme]);

  const effectiveOnlyWithHw = !newYearTheme && onlyWithHw;

  const curWeek = weeks.find((w) => w.id === `w${weekOffset}`) || weeks[1] || weeks[0];
  const dayMeta = curWeek.days.find((d) => d.iso === selectedIso) || curWeek.days[0];
  const rawDaySlideClass = useDaySlideDirection(dayMeta.iso);
  const [daySlideAnim, setDaySlideAnim] = useState(() => ({ iso: dayMeta.iso, cls: '' }));
  const syncedDayIsoRef = useRef(dayMeta.iso);
  useLayoutEffect(() => {
    if (syncedDayIsoRef.current !== dayMeta.iso) {
      syncedDayIsoRef.current = dayMeta.iso;
      setDaySlideAnim({ iso: dayMeta.iso, cls: rawDaySlideClass || '' });
    }
  }, [dayMeta.iso, rawDaySlideClass]);
  const daySlideClass = daySlideAnim.iso === dayMeta.iso ? daySlideAnim.cls : (rawDaySlideClass || '');
  const rawLessons = lessonsByDate[dayMeta.iso] || EMPTY_LESSONS;
  const lessons = effectiveOnlyWithHw ? rawLessons.filter((l) => hasLessonHomework(l)) : rawLessons;
  const hwCount = rawLessons.filter((l) => hasLessonHomework(l)).length;

  const liveState = useMemo(
    () => computeScheduleLiveState(rawLessons, nowMinutes, dayMeta.isToday, Boolean(isSpo)),
    [rawLessons, nowMinutes, dayMeta.isToday, isSpo]
  );
  const dayProgress = useMemo(
    () => computeDayLessonsProgress(rawLessons, nowMinutes, dayMeta.isToday, Boolean(isSpo), dayMeta.iso, todayIso),
    [rawLessons, nowMinutes, dayMeta.isToday, isSpo, dayMeta.iso, todayIso]
  );
  const hasPairs = Boolean(isSpo) || rawLessons.some((l) => getLessonDurationMin(l) >= 65);
  const gfNyStatus = useMemo(() => {
    if (rawLessons.length === 0) {
      return { variant: 'done', text: hasPairs ? 'На сегодня пар нет' : 'На сегодня уроков нет', showBar: false };
    }
    if (dayMeta.isToday && liveState.phase === 'lesson' && liveState.currentLesson) {
      return {
        variant: 'live',
        text: `Идёт ${liveState.currentLesson.num} ${liveState.pairOrLessonWord} · ${liveState.minutesLeft}м`,
        showBar: dayProgress.total > 0,
      };
    }
    if (dayMeta.isToday && liveState.phase === 'break' && liveState.currentBreak) {
      return {
        variant: 'break',
        text: `Перемена · ${liveState.currentBreak.minutesLeft} мин`,
        showBar: dayProgress.total > 0,
      };
    }
    if (dayProgress.total > 0 && dayProgress.completed >= dayProgress.total) {
      return {
        variant: 'done',
        text: hasPairs ? 'Все пары завершены' : 'Все уроки завершены',
        showBar: false,
      };
    }
    if (dayMeta.isToday && liveState.phase === 'before' && liveState.nextLesson) {
      return {
        variant: 'progress',
        text: `След. в ${liveState.nextLesson.timeStart}`,
        showBar: dayProgress.total > 0,
      };
    }
    if (dayProgress.total > 0) {
      return {
        variant: dayProgress.completed > 0 ? 'progress' : 'done',
        text: `Прошло ${dayProgress.completed} из ${dayProgress.total}`,
        showBar: true,
      };
    }
    return { variant: 'done', text: hasPairs ? 'Все пары завершены' : 'Все уроки завершены', showBar: false };
  }, [rawLessons.length, hasPairs, dayMeta.isToday, liveState, dayProgress]);

  const grouped = useMemo(
    () =>
      Object.keys(EDU_TYPES)
        .map((typeKey) => ({
          typeKey,
          ...EDU_TYPES[typeKey],
          items: lessons.filter((l) => l.eduType === typeKey),
        }))
        .filter((g) => g.items.length > 0),
    [lessons]
  );

  useEffect(() => {
    if (!focusTarget?.dateIso) return;
    setSelectedIso(focusTarget.dateIso);
    setOnlyWithHw(false);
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
        const el = document.querySelector(`.gf-scroll ${selector}`) || document.querySelector(selector);
        if (el) {
          const scroller = el.closest('.gf-scroll');
          if (scroller) {
            const elRect = el.getBoundingClientRect();
            const scRect = scroller.getBoundingClientRect();
            const targetTop = Math.max(
              0,
              scroller.scrollTop + (elRect.top - scRect.top) - Math.max(16, (scRect.height - elRect.height) / 3)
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

  const handleJumpToday = () => {
    if (weekOffset !== 0) {
      setSelectedIso(todayIso);
      setExpandedLessonId(null);
      onChangeWeekOffset(0);
    } else {
      setSelectedIso(todayIso);
      setExpandedLessonId(null);
      if (onSelectDay) onSelectDay(todayIso);
    }
  };

  const openSpotlightLesson = (lessonObj) => {
    if (!lessonObj) return;
    if (effectiveOnlyWithHw && !hasLessonHomework(lessonObj)) setOnlyWithHw(false);
    const idx = rawLessons.indexOf(lessonObj);
    const targetKey = lessonObj.id ?? (idx >= 0 ? idx : 0);
    setExpandedLessonId(targetKey);
    if (spotlightScrollRafRef.current) cancelAnimationFrame(spotlightScrollRafRef.current);
    spotlightScrollRafRef.current = requestAnimationFrame(() => {
      spotlightScrollRafRef.current = 0;
      const selector = `[data-lesson-dom-id="${String(targetKey).replace(/"/g, '\\"')}"]`;
      const el = document.querySelector(selector);
      if (!el) return;
      const scroller = el.closest('.gf-scroll');
      if (scroller && typeof scroller.scrollTo === 'function') {
        const elRect = el.getBoundingClientRect();
        const scRect = scroller.getBoundingClientRect();
        const topOffset = elRect.top - scRect.top;
        const maxComfortableTop = Math.max(120, scRect.height - 220);
        if (topOffset < 12 || topOffset > maxComfortableTop) {
          const targetTop = Math.max(0, scroller.scrollTop + topOffset - 16);
          scroller.scrollTo({ top: targetTop, behavior: 'smooth' });
        }
      } else if (typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  };

  const shiftWeek = (delta) => {
    const dayIdx = Math.max(0, curWeek.days.findIndex((d) => d.iso === dayMeta.iso));
    const targetWeek = delta < 0 ? weeks[0] : weeks[2];
    const nextIso = targetWeek?.days?.[dayIdx]?.iso;
    if (nextIso) setSelectedIso(nextIso);
    setExpandedLessonId(null);
    onChangeWeekOffset(weekOffset + delta);
  };

  let cardIdx = 2;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 13, minWidth: 0 }}>
      {/* Крылатая панель недели с храмовыми табличками дней 祈福牌 (или новогодняя зимняя пагода) */}
      {newYearTheme ? (
        <div className="ny-hero-card ny-hero-card--guofeng">
          <NewYearGuofengPavilionScene showSnow dayIso={dayMeta.iso} isPaused={!isTabActive} />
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
              <span key={dayMeta.iso} className="ny-date-title">{dayMeta.num} {dayMeta.month}</span>
              <span className="ny-date-chevron" aria-hidden="true">
                <NewYearCardIcon name="down" size={23} />
              </span>
            </button>
            <div className="ny-status-btn" style={{ cursor: 'default' }}>
              <div className="ny-status-row">
                <NewYearStatusBadge variant={rawLessons.length === 0 ? 'rest' : gfNyStatus.variant} />
                <span className="ny-status-text">{gfNyStatus.text}</span>
              </div>
            </div>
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
              <button type="button" className="ny-week-arrow" onClick={() => shiftWeek(-1)} aria-label="Предыдущая неделя">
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
                  const hasGrades = dLessons.some((l) => l.grades && l.grades.length > 0);
                  return (
                    <button
                      key={d.iso}
                      type="button"
                      onClick={() => {
                        setSelectedIso(d.iso);
                        setExpandedLessonId(null);
                        if (onSelectDay) onSelectDay(d.iso);
                      }}
                      className={`ny-day-pill ${active ? 'is-active' : d.isToday ? 'is-today' : ''}`}
                    >
                      <span className="ny-day-dow">{nyShortDayLabel(d.dow, d.iso)}</span>
                      <span className="ny-day-num">{d.num}</span>
                      <span className="ny-day-dots">
                        {hasGrades ? (
                          <span className="ny-day-dot is-grade" />
                        ) : dLessons.length > 0 ? (
                          <span className="ny-day-dot" />
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
              <button type="button" className="ny-week-arrow" onClick={() => shiftWeek(1)} aria-label="Следующая неделя">
                <NewYearCardIcon name="right" size={21} />
              </button>
            </div>
          </div>
        </div>
      ) : (
      <GuofengPlaque variant="jade" crownGem wings staggerIdx={0} style={{ padding: '14px 12px 12px' }} cornerSize={26}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 11, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0, flex: 1 }}>
            <button
              className="gf-seal-icon-btn"
              style={{ width: 29, height: 29, flexShrink: 0 }}
              onClick={() => shiftWeek(-1)}
              aria-label="Предыдущая неделя"
            >
              <IconChevron dir="left" size={14} />
            </button>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span className="gf-serif" style={{ fontSize: 19, fontWeight: 700, color: '#F2F8FF' }}>
                  {dayMeta.num} {dayMeta.month}
                </span>
                {dayMeta.isToday && (
                  <span style={{ fontSize: 9.5, fontWeight: 700, color: '#F2F8FF', background: '#1B2CC1', border: '1px solid #E8C872', padding: '1px 7px', borderRadius: 3 }}>
                    Сегодня
                  </span>
                )}
              </div>
              <div style={{ fontSize: 11, color: '#ABD2FA' }}>{curWeek.rangeText}</div>
            </div>
            <button
              className="gf-seal-icon-btn"
              style={{ width: 29, height: 29, flexShrink: 0 }}
              onClick={() => shiftWeek(1)}
              aria-label="Следующая неделя"
            >
              <IconChevron dir="right" size={14} />
            </button>
          </div>

          <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
            {(selectedIso !== todayIso || weekOffset !== 0) && (
              <button
                className="gf-chip"
                onClick={handleJumpToday}
              >
                Сегодня
              </button>
            )}
            <button
              className={`gf-chip ${effectiveOnlyWithHw ? 'active' : ''}`}
              onClick={() => setOnlyWithHw((v) => !v)}
            >
              ДЗ ({hwCount})
            </button>
          </div>
        </div>

        {/* 7 храмовых табличек дней */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 4 }}>
          {curWeek.days.map((d) => {
            const active = d.iso === dayMeta.iso;
            const dayLessons = lessonsByDate[d.iso] || [];
            const hasGrades = dayLessons.some((l) => l.grades && l.grades.length > 0);
            const hasPendingHw = dayLessons.some((l) => hasLessonHomework(l) && !l.homework?.done);
            return (
              <button
                key={d.iso}
                onClick={() => {
                  setSelectedIso(d.iso);
                  setExpandedLessonId(null);
                  if (onSelectDay) onSelectDay(d.iso);
                }}
                className={`gf-prayer-slip ${active ? 'active' : d.isToday ? 'today' : ''}`}
              >
                <span style={{ fontSize: 9.5, fontWeight: 600, color: active ? '#F2F8FF' : d.isWeekend ? '#E8C872' : '#ABD2FA' }}>
                  {d.dow}
                </span>
                <span className="tabular" style={{ fontSize: 14, fontWeight: 700, color: active ? '#FFFFFF' : '#F2F8FF' }}>
                  {d.num}
                </span>
                <span style={{ display: 'flex', gap: 3, height: 5, alignItems: 'center' }}>
                  {hasGrades && <span style={{ width: 4, height: 4, borderRadius: 1, background: active ? '#E8C872' : '#00D4FF' }} />}
                  {hasPendingHw && <span style={{ width: 4, height: 4, borderRadius: 1, background: active ? '#FFFFFF' : '#E8C872' }} />}
                </span>
              </button>
            );
          })}
        </div>
      </GuofengPlaque>
      )}

      {/* Многослойная праздничная стела «Сейчас идёт» или компактная планка перемены */}
      {dayMeta.isToday && rawLessons.length > 0 && (
        liveState.phase === 'lesson' && liveState.currentLesson ? (() => {
          const cur = liveState.currentLesson;
          const isPair = liveState.pairOrLessonWord === 'пара';
          const hanNum = HAN_NUMS[(Math.max(1, Number(cur.num || 1)) - 1) % 10];
          return (
            <GuofengHeroComposite
              sideLabel={`${isPair ? 'ПАРА' : 'УРОК'} ${hanNum}`}
              watermark="課"
              stampCube={hanNum}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, minWidth: 0 }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10, fontWeight: 700, color: '#E8C872', letterSpacing: '0.09em', textTransform: 'uppercase' }}>
                    <span className="gf-live-pulse" />
                    <span>Сейчас идёт · ещё {liveState.minutesLeft} мин</span>
                  </div>
                  <div className="gf-serif" style={{ fontSize: 21, fontWeight: 700, color: '#FFFFFF', marginTop: 2, overflowWrap: 'anywhere' }}>
                    {cur.num} {liveState.pairOrLessonWord} · {cur.subject}
                  </div>
                  <div style={{ fontSize: 12, color: '#ABD2FA', opacity: 0.94 }}>
                    {cur.isRemote ? 'Дистант · ' : cur.isElectronic ? 'Эл. форма · ' : ''}{cur.room ? `${cur.room} · ` : ''}{cur.timeStart}–{cur.timeEnd}
                  </div>
                </div>
                <button type="button" onClick={() => openSpotlightLesson(cur)} className="gf-ivory-btn" style={{ flexShrink: 0 }}>
                  Открыть
                </button>
              </div>
            </GuofengHeroComposite>
          );
        })() : liveState.phase === 'break' && liveState.currentBreak ? (() => {
          const br = liveState.currentBreak;
          const nextL = br.nextLesson;
          const nextWord = getLessonWord(nextL, isSpo);
          return (
            <GuofengPlaque variant="jade" staggerIdx={1} style={{ padding: '11px 12px' }} corners={['tl', 'br']} cornerSize={18}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, minWidth: 0 }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, fontSize: 10.5, fontWeight: 700, color: '#E8C872', letterSpacing: '0.07em', textTransform: 'uppercase' }}>
                    <span className="gf-break-pulse" />
                    <span>Перемена · {br.minutesLeft} мин</span>
                    <span className="tabular" style={{ color: '#ABD2FA', fontWeight: 600, textTransform: 'none', letterSpacing: 0 }}>
                      {br.startTime}–{br.endTime} · {br.totalMinutes} мин
                    </span>
                  </div>
                  {nextL && (
                    <div style={{ fontSize: 13, color: '#F2F8FF', fontWeight: 600, marginTop: 3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      Следом: {nextL.num} {nextWord} · {nextL.subject}
                    </div>
                  )}
                </div>
                {nextL && (
                  <button
                    type="button"
                    onClick={() => openSpotlightLesson(nextL)}
                    className="gf-ivory-btn"
                    style={{ flexShrink: 0 }}
                  >
                    Открыть
                  </button>
                )}
              </div>
            </GuofengPlaque>
          );
        })() : null
      )}

      {/* Каскад карточек уроков */}
      <div
        key={dayMeta.iso}
        className={daySlideClass}
        onAnimationEnd={(e) => {
          if (e.target !== e.currentTarget) return;
          setDaySlideAnim((prev) => (prev.iso === dayMeta.iso && prev.cls ? { iso: dayMeta.iso, cls: '' } : prev));
        }}
        style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}
      >
        {grouped.length === 0 ? (
          <GuofengPlaque variant="jade" staggerIdx={2} style={{ padding: '26px 16px', textAlign: 'center' }}>
            <div className="gf-serif" style={{ fontSize: 18, fontWeight: 700, color: '#E8C872' }}>
              {isSyncing
                ? 'Синхронизация расписания...'
                : effectiveOnlyWithHw
                  ? hasPairs
                    ? 'На этот день нет пар с домашним заданием'
                    : 'На этот день нет уроков с домашним заданием'
                  : hasPairs
                    ? 'На выбранный день пар нет'
                    : 'На выбранный день уроков нет'}
            </div>
            <div style={{ fontSize: 12, color: '#ABD2FA', marginTop: 4 }}>
              {isSyncing
                ? 'Загружаем расписание с сервера ЭПОС...'
                : effectiveOnlyWithHw
                  ? 'Отключите фильтр «ДЗ» или выберите другой день.'
                  : networkError || 'Выберите другой день на полоске недели.'}
            </div>
            {!isSyncing && networkError && (
              <button onClick={onRefresh} className="gf-ivory-btn" style={{ marginTop: 12 }}>
                Повторить
              </button>
            )}
          </GuofengPlaque>
        ) : (
          grouped.map((group) => {
            const groupSlots = effectiveOnlyWithHw
              ? group.items.map((l) => {
                  const fallbackIdx = rawLessons.indexOf(l);
                  return {
                    kind: 'lesson',
                    id: l.id != null ? `lesson-${l.id}` : `lesson-idx-${fallbackIdx}`,
                    lesson: l,
                    lessonKey: l.id ?? fallbackIdx,
                    isLive: Boolean(
                      dayMeta.isToday &&
                        liveState.phase === 'lesson' &&
                        !l.cancelled &&
                        (l.id != null ? liveState.liveMap?.[l.id] : liveState.currentLesson === l)
                    ),
                  };
                })
              : buildTimelineSlots(group.items, liveState, dayMeta.isToday).map((slot) =>
                  slot.kind === 'lesson'
                    ? {
                        ...slot,
                        lessonKey: slot.lesson.id ?? rawLessons.indexOf(slot.lesson),
                      }
                    : slot
                );

            return (
              <div key={group.typeKey} style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
                <GuofengSectionDivider label={group.label} />

                {groupSlots.map((slot) => {
                  if (slot.kind === 'break') {
                    return (
                      <div key={slot.id} className="gf-break-divider">
                        <span className="gf-break-line" />
                        <span className={`gf-break-pill ${slot.isActive ? 'is-active' : ''}`}>
                          {slot.isActive && <span className="gf-break-pulse" />}
                          <span className="tabular">
                            Перемена · {slot.durationMin} мин · {slot.startTime}–{slot.endTime}
                            {slot.isActive ? ` · ещё ${slot.minutesLeft} мин` : ''}
                          </span>
                        </span>
                        <span className="gf-break-line" />
                      </div>
                    );
                  }

                  const { lesson, lessonKey, isLive } = slot;
                  const idx = cardIdx++;
                  return (
                    <GuofengLessonCard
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
            );
          })
        )}
      </div>

      <GuofengHangingBanners />
    </div>
  );
});

/* ---------------- 2. ОЦЕНКИ ---------------- */
export const GuofengMarksView = memo(function GuofengMarksView({
  marksByPeriod,
  finalMarks,
  gradeScale,
  onOpenGradeToast,
  studentId = '',
}) {
  const [subTab, setSubTab] = useState('all');
  const [periodIdx, setPeriodIdx] = useState(0);
  const [sortBy, setSortBy] = useState('default');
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

  const enriched = useMemo(() => {
    const subjects = activePeriod.subjects || [];
    return subjects.map((sub, i) => {
      const id = sub.subject || i;
      const whatIfKey = `${periodKey}:${sub.subject || i}`;
      const simList = whatIf[whatIfKey] || [];
      const combined = [...simList, ...(sub.marks || [])];
      const avg = calcWeightedAverage(combined, gradeScale);
      const fiveAvg = calcWeightedAverage(combined, 'five');
      const needFive = combined.length > 0 ? howManyFivesNeeded(combined, 4.5) : 0;
      return { ...sub, id, whatIfKey, combined, avg, fiveAvg, needFive, simCount: simList.length };
    });
  }, [activePeriod, periodKey, whatIf, gradeScale]);

  const sorted = useMemo(() => {
    if (sortBy === 'asc') {
      return [...enriched].sort((a, b) => (a.fiveAvg ?? 99) - (b.fiveAvg ?? 99));
    }
    if (sortBy === 'desc') {
      return [...enriched].sort((a, b) => (b.fiveAvg ?? 0) - (a.fiveAvg ?? 0));
    }
    return enriched;
  }, [enriched, sortBy]);

  const { overallMarks, overallAvg } = useMemo(() => {
    const marks = enriched.flatMap((s) => s.combined);
    return { overallMarks: marks, overallAvg: calcWeightedAverage(marks, gradeScale) };
  }, [enriched, gradeScale]);

  const addSim = (simKey, val) => {
    const mapH = { 5: 95, 4: 80, 3: 65, 2: 40 };
    setWhatIf((prev) => ({
      ...prev,
      [simKey]: [{ val, hundred: mapH[val], orig: String(val), weight: 1, date: 'Прогноз', form: 'Пробная', isWhatIf: true }, ...(prev[simKey] || [])],
    }));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 13, minWidth: 0 }}>
      <div className="gf-anim-unfurl" style={{ '--gf-i': 0, minWidth: 0 }}>
        <LiquidGlassSegmented
          variant="guofeng"
          value={subTab}
          onChange={setSubTab}
          style={GF_MARKS_SEG_STYLE}
          options={GF_MARKS_SEG_OPTIONS}
        />
      </div>

      {subTab === 'all' ? (
        <>
          <GuofengHeroComposite sideLabel="БАЛЛЫ" watermark="榜" stampCube="榜">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 11, minWidth: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0, flex: '1 1 160px' }}>
                  <GuofengMoonGate size={72}>
                    <div className="mono" style={{ fontSize: 22, fontWeight: 700, color: '#E8C872', lineHeight: 1 }}>
                      {overallAvg != null ? (gradeScale === 'hundred' ? Math.round(overallAvg) : overallAvg.toFixed(2)) : '—'}
                    </div>
                    <div style={{ fontSize: 9, color: '#ABD2FA', marginTop: 2 }}>Ср. балл</div>
                  </GuofengMoonGate>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 10, fontWeight: 700, color: '#E8C872', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                      ❖ Сводка периода
                    </div>
                    <div className="gf-serif" style={{ fontSize: 19, fontWeight: 700, color: '#FFFFFF' }}>
                      {overallMarks.length} отметок
                    </div>
                    <div style={{ fontSize: 11, color: '#D8EBFF', opacity: 0.9 }}>Нажмите предмет для прогноза</div>
                  </div>
                </div>

                <select
                  value={periodIdx}
                  onChange={(e) => setPeriodIdx(Number(e.target.value))}
                  style={{ padding: '7px 10px', borderRadius: 4, border: '1.5px solid #E8C872', background: '#091540', color: '#F2F8FF', fontSize: 12, fontWeight: 700, minWidth: 0, maxWidth: '100%', flexShrink: 1 }}
                >
                  {marksByPeriod.map((p, idx) => <option key={p.id || idx} value={idx}>{p.label}</option>)}
                </select>
              </div>

              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                {[
                  { id: 'default', label: 'По умолчанию' },
                  { id: 'desc', label: 'Высокие ↓' },
                  { id: 'asc', label: 'Ниже 4.5 ↑' },
                ].map((s) => (
                  <button key={s.id} className={`gf-chip ${sortBy === s.id ? 'active' : ''}`} onClick={() => setSortBy(s.id)}>
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          </GuofengHeroComposite>

          {sorted.length === 0 ? (
            <GuofengPlaque variant="jade" staggerIdx={2} style={{ padding: '26px 16px', textAlign: 'center' }}>
              <div className="gf-serif" style={{ fontSize: 18, fontWeight: 700, color: '#E8C872' }}>
                За выбранный период оценок пока нет
              </div>
            </GuofengPlaque>
          ) : (
            sorted.map((sub, i) => {
              const isOpen = expanded === sub.id;
              const rounded = sub.fiveAvg != null ? Math.round(sub.fiveAvg) : null;
              const pct = sub.fiveAvg != null ? Math.min(100, Math.max(0, ((sub.fiveAvg - 2) / 3) * 100)) : 0;
              return (
                <GuofengPlaque key={sub.id} variant="jade" staggerIdx={i + 2} watermark="印" style={{ padding: 12 }} corners={['tr', 'bl']} cornerSize={20}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 9, minWidth: 0 }}>
                      <div onClick={() => setExpanded(isOpen ? null : sub.id)} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, cursor: 'pointer', minWidth: 0 }}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="gf-serif" style={{ fontSize: 18.5, fontWeight: 700, color: '#F2F8FF', overflowWrap: 'anywhere' }}>{sub.subject}</div>
                          {sub.teacher && (
                            <div style={{ fontSize: 12, color: '#ABD2FA', marginTop: 2, overflowWrap: 'anywhere' }}>{sub.teacher}</div>
                          )}
                          {sub.simCount > 0 && <div style={{ fontSize: 11, color: '#E8C872' }}>+{sub.simCount} пробн.</div>}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                          <div style={{ textAlign: 'right' }}>
                            <div className="mono" style={{ fontSize: 16.5, fontWeight: 700, color: (sub.fiveAvg ?? 0) >= 4.5 ? '#E8C872' : '#D8EBFF' }}>
                              {sub.avg != null ? (gradeScale === 'hundred' ? Math.round(sub.avg) : sub.avg.toFixed(2)) : '—'}
                            </div>
                            {rounded && (
                              <div style={{ fontSize: 10, color: '#E8C872' }}>Прогноз: {rounded}</div>
                            )}
                          </div>
                          <IconChevron dir={isOpen ? 'up' : 'down'} size={15} />
                        </div>
                      </div>

                      <div style={{ width: '100%', maxWidth: '100%', minWidth: 0, height: 4.5, borderRadius: 2, background: 'rgba(255,255,255,0.1)', position: 'relative', overflow: 'hidden' }}>
                        <div
                          className="gf-progress-flow"
                          style={{
                            width: `${pct}%`,
                            maxWidth: '100%',
                            height: '100%',
                            transition: 'width 360ms cubic-bezier(0.22, 1, 0.36, 1)',
                            background: (sub.fiveAvg ?? 0) >= 4.5
                              ? 'linear-gradient(90deg, #00B4D8, #48E0FF)'
                              : 'linear-gradient(90deg, #1B2CC1, #6482FF)',
                          }}
                        />
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, minWidth: 0 }}>
                        {sub.combined.map((m, idx) => (
                          <GuofengSealBadge
                            key={`${sub.id}-${idx}`}
                            text={formatMarkValue(m, gradeScale)}
                            weight={m.weight}
                            tone={sealTone(m.val)}
                            dashed={!!m.isWhatIf}
                            onClick={() => onOpenGradeToast(sub.subject, m)}
                          />
                        ))}
                      </div>
                    </div>

                    <ExpandablePanel expanded={isOpen}>
                      <div style={{ paddingTop: 9, paddingBottom: 4 }}>
                        <GuofengHandscroll rightTag="Пр">
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0, fontSize: 12, fontWeight: 600 }}>
                              <span style={{ minWidth: 0 }}>
                                {sub.combined.length === 0
                                  ? 'Добавьте пробную оценку ниже'
                                  : sub.needFive === 0
                                    ? 'Цель 4.50 достигнута — идёт на «5»!'
                                    : `До 4.50 нужно ещё ${sub.needFive} ${formatFivesWord(sub.needFive)}`}
                              </span>
                              {sub.simCount > 0 && (
                                <button
                                  onClick={() => setWhatIf((p) => { const n = { ...p }; delete n[sub.whatIfKey]; return n; })}
                                  style={{ color: '#1B2CC1', fontWeight: 700, flexShrink: 0 }}
                                >
                                  Сбросить
                                </button>
                              )}
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
                              <span style={{ fontSize: 11.5, color: '#5A3E1B' }}>Добавить пробную оценку:</span>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                                {[5, 4, 3, 2].map((v) => (
                                  <GuofengSealBadge key={v} text={`+${v}`} tone={sealTone(v)} onClick={() => addSim(sub.whatIfKey, v)} />
                                ))}
                              </div>
                            </div>
                          </div>
                        </GuofengHandscroll>
                      </div>
                    </ExpandablePanel>
                  </div>
                </GuofengPlaque>
              );
            })
          )}
        </>
      ) : (
        <GuofengPlaque variant="ivory" crownGem wings staggerIdx={1} style={{ padding: 0 }} cornerSize={22}>
          <div style={{ padding: '14px 14px 12px', background: 'linear-gradient(120deg, #1B2CC1, #091540)', color: '#F2F8FF', borderBottom: '2px solid #E8C872', position: 'relative', overflow: 'hidden' }}>
            <div className="gf-sheen-sweep" />
            <div className="gf-serif" style={{ fontSize: 19, fontWeight: 700 }}>Ведомость итоговых оценок</div>
            <div style={{ fontSize: 11.5, color: '#E8C872' }}>Официальные итоги из ЭПОС</div>
          </div>
          {finalMarks.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', fontSize: 13, color: '#5A3E1B' }}>
              Итоговых оценок за период пока нет
            </div>
          ) : (
            <div style={{ padding: '6px 12px' }}>
              {finalMarks.map((fm, i) => (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '9px 4px', borderTop: i > 0 ? '1px solid rgba(184,135,58,0.35)' : 'none', fontSize: 13.5, minWidth: 0 }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 700, color: '#201812', overflowWrap: 'anywhere' }}>{fm.subject}</div>
                    {fm.periodLabel && <div style={{ fontSize: 11, color: '#6E502C', marginTop: 1, overflowWrap: 'anywhere' }}>{fm.periodLabel}</div>}
                  </div>
                  <strong className="mono" style={{ color: '#1B2CC1', flexShrink: 0 }}>{fm.value}</strong>
                </div>
              ))}
            </div>
          )}
        </GuofengPlaque>
      )}
    </div>
  );
});

/* ---------------- 3. КАЛЕНДАРЬ (ЛУННЫЙ АЛЬМАНАХ 黄历) ---------------- */
export const GuofengCalendarView = memo(function GuofengCalendarView({
  attendanceDays,
  attendanceReasons,
  onSaveAbsence,
  onDeleteAbsence,
}) {
  const todayIso = getTodayIso();
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [creating, setCreating] = useState(false);
  const safeReasons = useMemo(
    () =>
      Array.isArray(attendanceReasons) && attendanceReasons.length > 0
        ? attendanceReasons
        : DEFAULT_ATTENDANCE_REASONS,
    [attendanceReasons]
  );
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
    }
  }, [todayIso]);

  const [todayYear, todayMonthIdx] = useMemo(() => {
    const [y, m] = todayIso.split('-').map(Number);
    return [y || new Date().getFullYear(), (m || 1) - 1];
  }, [todayIso]);

  const { title, cells } = useMemo(() => buildMonthGrid(todayYear, todayMonthIdx), [todayYear, todayMonthIdx]);
  const dayInfo = attendanceDays[selectedDate];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 13, minWidth: 0 }}>
      <GuofengPlaque variant="jade" staggerIdx={0} style={{ padding: '10px 12px' }} corners={['tl', 'br']} cornerSize={18}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 11.5 }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 11, height: 11, borderRadius: 2, background: '#1B2CC1', border: '1px solid #E8C872' }} /> Полное отсутствие
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 11, height: 11, borderRadius: 2, background: '#00D4FF', border: '1px solid #E8C872' }} /> Частичное
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ color: '#E8C872', fontWeight: 700 }}>✿</span> Событие школы
          </span>
        </div>
      </GuofengPlaque>

      <GuofengPlaque variant="jade" crownGem wings staggerIdx={1} watermark="曆" style={{ padding: '14px 13px' }} cornerSize={24}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="gf-serif" style={{ fontSize: 20, fontWeight: 700, textAlign: 'center', color: '#E8C872' }}>
            ❖ {title} · Альманах ❖
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', textAlign: 'center', fontSize: 10.5, fontWeight: 700, color: '#E8C872' }}>
            {['ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ', 'СБ', 'ВС'].map((d) => <div key={d}>{d}</div>)}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 5 }}>
            {cells.map((c, idx) => {
              if (!c) return <div key={`e-${idx}`} />;
              const info = attendanceDays[c.iso];
              const isSel = c.iso === selectedDate;
              const isToday = c.iso === todayIso;
              const dow = idx % 7;
              let bg = 'rgba(9, 21, 64, 0.72)';
              if (info?.type === 'complete') bg = 'linear-gradient(155deg, #7692FF, #1B2CC1)';
              else if (info?.type === 'partial') bg = 'linear-gradient(155deg, #3D518C, #00D4FF)';
              return (
                <button
                  key={c.iso}
                  onClick={() => { setSelectedDate(c.iso); setCreating(false); }}
                  className="tabular gf-seal-badge"
                  style={{
                    width: '100%',
                    minWidth: 0,
                    height: 39,
                    clipPath: 'polygon(4px 0, calc(100% - 4px) 0, 100% 4px, 100% calc(100% - 4px), calc(100% - 4px) 100%, 4px 100%, 0 calc(100% - 4px), 0 4px)',
                    background: bg,
                    color: dow >= 5 ? '#E8C872' : '#F2F8FF',
                    fontWeight: isSel || isToday ? 700 : 500,
                    fontSize: 13.5,
                    border: isSel ? '2px solid #E8C872' : isToday ? '1.5px solid #00D4FF' : '1px solid rgba(232,200,114,0.28)',
                    position: 'relative',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {c.day}
                  {info?.events?.length > 0 && (
                    <span style={{ position: 'absolute', bottom: 1, fontSize: 8.5, color: '#E8C872' }}>✿</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </GuofengPlaque>

      <div className="gf-anim-unfurl" style={{ '--gf-i': 2, minWidth: 0 }}>
        <GuofengHandscroll rightTag="ДН">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 9, minWidth: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="gf-serif" style={{ fontSize: 18.5, fontWeight: 700, color: '#091540' }}>
                  Дата: {selectedDate.split('-').reverse().join('.')}
                </div>
                <div style={{ fontSize: 12, color: '#5A3E1B', overflowWrap: 'anywhere' }}>
                  {dayInfo?.reason || 'Нет уведомлений об отсутствии'}
                </div>
              </div>
              {dayInfo?.id && (
                <button onClick={() => onDeleteAbsence(dayInfo.id, selectedDate)} style={{ padding: '5px 10px', borderRadius: 3, background: '#1B2CC1', border: '1px solid #E8C872', color: '#FFF', fontSize: 11.5, fontWeight: 700, flexShrink: 0 }}>
                  Удалить
                </button>
              )}
            </div>

            {dayInfo?.events?.map((ev, i) => (
              <div key={i} style={{ padding: '8px 10px', borderRadius: 4, background: 'rgba(27, 44, 193, 0.12)', border: '1px solid #1B2CC1', fontSize: 12.5, minWidth: 0, overflowWrap: 'anywhere' }}>
                <div style={{ fontWeight: 700, color: '#091540' }}>✿ {ev.title}</div>
                <div style={{ fontSize: 11.5, color: '#3D518C' }}>{ev.time}</div>
              </div>
            ))}

            {!creating ? (
              <button className="gf-primary-btn" onClick={() => setCreating(true)}>
                + Создать уведомление об отсутствии
              </button>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, borderTop: '1px solid rgba(184,135,58,0.4)', paddingTop: 8, minWidth: 0 }}>
                <select value={reasonId} onChange={(e) => setReasonId(Number(e.target.value))} style={{ padding: 9, borderRadius: 5, width: '100%', minWidth: 0, maxWidth: '100%' }}>
                  {safeReasons.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
                <input type="text" placeholder="Комментарий..." value={absComment} onChange={(e) => setAbsComment(e.target.value)} style={{ padding: 9, borderRadius: 5, width: '100%', minWidth: 0, maxWidth: '100%' }} />
                <div style={{ display: 'flex', gap: 8, minWidth: 0 }}>
                  <button className="gf-ivory-btn" style={{ flex: 1, minWidth: 0 }} onClick={() => setCreating(false)}>Отмена</button>
                  <button
                    className="gf-primary-btn"
                    style={{ flex: 1, minWidth: 0 }}
                    onClick={() => {
                      onSaveAbsence(selectedDate, reasonId, absComment);
                      setCreating(false);
                      setAbsComment('');
                    }}
                  >
                    Сохранить
                  </button>
                </div>
              </div>
            )}
          </div>
        </GuofengHandscroll>
      </div>
    </div>
  );
});

/* ---------------- 4. БИБЛИОТЕКА ---------------- */
export const GuofengLibraryView = memo(function GuofengLibraryView({ onOpenPortal }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 13, minWidth: 0 }}>
      <GuofengHeroComposite sideLabel="СВИТКИ" watermark="藏" stampCube="藏">
        <div style={{ minWidth: 0 }}>
          <div className="gf-serif" style={{ fontSize: 20, fontWeight: 700, color: '#FFFFFF' }}>Библиотека ЭПОС</div>
          <div style={{ fontSize: 12, color: '#ABD2FA', marginTop: 3 }}>
            Официальный каталог учебных материалов, видеоуроков и тестов Пермского края
          </div>
          <button
            className="gf-ivory-btn"
            style={{ marginTop: 12 }}
            onClick={() => onOpenPortal('https://uchebnik-epos.permkrai.ru/')}
          >
            Открыть библиотеку permkrai.ru
          </button>
        </div>
      </GuofengHeroComposite>
    </div>
  );
});

/* ---------------- 5. ПРОФИЛЬ И ВЫБОР СТИЛЕЙ ---------------- */
export const GuofengProfileView = memo(function GuofengProfileView({
  activeProfile,
  profiles,
  onSelectProfile,
  gradeScale,
  onChangeGradeScale,
  onSelectStyle,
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
    { id: 'guofeng', name: 'Небесный Восток', sub: 'Активен · Сапфир и золото', color: '#E8C872', icon: '/icon-guofeng.png', active: true },
    { id: 'pixel', name: 'Google Pixel', sub: 'Material You', color: '#A8C7FA', icon: '/icon-pixel.png', active: false },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 13, minWidth: 0 }}>
      <GuofengHeroComposite sideLabel="ПРОФИЛЬ" watermark="閣" stampCube="閣">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
          <GuofengMoonGate size={56}>
            <span style={{ fontWeight: 700, fontSize: 16, color: '#E8C872' }}>{activeProfile.initials}</span>
          </GuofengMoonGate>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="gf-serif" style={{ fontSize: 20, fontWeight: 700, color: '#FFFFFF', overflowWrap: 'anywhere' }}>
              {activeProfile.name || 'Пользователь ЭПОС'}
            </div>
            {(activeProfile.className || activeProfile.school) && (
              <div style={{ fontSize: 12, color: '#ABD2FA', overflowWrap: 'anywhere' }}>
                {[activeProfile.className, activeProfile.school].filter(Boolean).join(' · ')}
              </div>
            )}
            {activeProfile.mentor && (
              <div style={{ fontSize: 11, color: '#E8C872', marginTop: 2, overflowWrap: 'anywhere' }}>
                {activeProfile.isSpo ? 'Куратор:' : 'Рук.:'} {activeProfile.mentor}
              </div>
            )}
          </div>
        </div>
      </GuofengHeroComposite>

      <GuofengPlaque variant="jade" staggerIdx={2} style={{ padding: 12 }} corners={['tr', 'bl']} cornerSize={20}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: '#E8C872', textTransform: 'uppercase', letterSpacing: '0.07em' }}>
              Стили оформления
            </span>
            <span style={{ fontSize: 11, color: '#ABD2FA', flexShrink: 0 }}>2 стиля</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 6 }}>
            {stylesCatalog.map((st, sIdx) => (
              <button
                key={st.id}
                onClick={() => onSelectStyle(st.id)}
                style={{
                  gridColumn: undefined,
                  width: '100%',
                  minWidth: 0,
                  padding: '8px 7px',
                  clipPath: 'polygon(5px 0, calc(100% - 5px) 0, 100% 5px, 100% calc(100% - 5px), calc(100% - 5px) 100%, 5px 100%, 0 calc(100% - 5px), 0 5px)',
                  border: st.active ? '1.5px solid #E8C872' : '1px dashed rgba(232,200,114,0.45)',
                  background: st.active ? 'linear-gradient(135deg, rgba(27,44,193,0.94), rgba(9,21,64,0.96))' : 'rgba(9,21,64,0.68)',
                  textAlign: 'left',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <img
                  src={st.icon}
                  alt={st.name}
                  style={{ width: 24, height: 24, borderRadius: 6, border: `1.5px solid ${st.color}`, flexShrink: 0 }}
                />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#F2F8FF', lineHeight: 1.15, overflowWrap: 'anywhere' }}>
                    {st.name}
                  </div>
                  <div style={{ fontSize: 9.5, color: st.active ? '#E8C872' : '#ABD2FA', lineHeight: 1.15, marginTop: 1, overflowWrap: 'anywhere' }}>{st.sub}</div>
                </div>
              </button>
            ))}
          </div>
          {onOpenSplashPreview && (
            <button
              type="button"
              onClick={onOpenSplashPreview}
              className="gf-ivory-btn"
              style={{ width: '100%', textAlign: 'center', fontSize: 11.5, marginTop: 2 }}
            >
              Экран загрузки (бета-превью)
            </button>
          )}
        </div>
      </GuofengPlaque>

      {profiles.length > 1 && (
        <GuofengPlaque variant="jade" staggerIdx={3} style={{ padding: 12 }} corners={['tl', 'br']} cornerSize={18}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#E8C872', textTransform: 'uppercase', letterSpacing: '0.07em' }}>
              Смена профиля / дневника
            </div>
            {profiles.map((p) => (
              <button
                key={p.id}
                onClick={() => onSelectProfile(p.id)}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                  width: '100%',
                  minWidth: 0,
                  padding: '8px 10px',
                  borderRadius: 4,
                  background: p.id === activeProfile.id ? 'rgba(27,44,193,0.48)' : 'rgba(9,21,64,0.65)',
                  border: p.id === activeProfile.id ? '1px solid #E8C872' : '1px solid rgba(232,200,114,0.24)',
                  textAlign: 'left',
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#FFF', overflowWrap: 'anywhere' }}>{p.name}</div>
                  <div style={{ fontSize: 11, color: '#D8EBFF', overflowWrap: 'anywhere' }}>{[p.roleLabel, p.className].filter(Boolean).join(' · ')}</div>
                </div>
                <span style={{ fontSize: 11.5, fontWeight: 700, color: p.id === activeProfile.id ? '#E8C872' : '#ABD2FA', flexShrink: 0 }}>
                  {p.id === activeProfile.id ? 'Активен' : 'Выбрать'}
                </span>
              </button>
            ))}
          </div>
        </GuofengPlaque>
      )}

      <GuofengPlaque variant="jade" staggerIdx={4} style={{ padding: 12 }} corners={['tr', 'bl']} cornerSize={18}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 7, minWidth: 0 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#E8C872', textTransform: 'uppercase', letterSpacing: '0.07em' }}>
            Шкала оценивания
          </div>
          <LiquidGlassSegmented
            variant="guofeng"
            value={gradeScale}
            onChange={onChangeGradeScale}
            style={GF_SCALE_SEG_STYLE}
            options={GF_SCALE_SEG_OPTIONS}
          />
          {onToggleNewYearTheme && (
            <div style={{ marginTop: 4, paddingTop: 8, paddingBottom: 6, borderTop: '1px solid rgba(232,200,114,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
                <NewYearSnowflakeIcon size={16} color="#E8C872" />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: '#F2F8FF' }}>Новогоднее оформление</div>
                  <div style={{ fontSize: 10.5, color: '#ABD2FA' }}>
                    {newYearTheme ? 'Зимняя пагода, фонарики и снег' : 'Классическая шапка'}
                  </div>
                </div>
              </div>
              <NewYearSimpleSwitch
                checked={newYearTheme}
                onChange={onToggleNewYearTheme}
                ariaLabel="Новогоднее оформление"
              />
            </div>
          )}
          {onToggleNotifications && (
            <div style={{ marginTop: 4, paddingTop: 8, borderTop: '1px solid rgba(232,200,114,0.2)', display: 'flex', flexDirection: 'column', minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, minWidth: 0 }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: '#F2F8FF' }}>Уведомления об оценках</div>
                  <div style={{ fontSize: 10.5, color: !systemGranted ? '#E8C872' : '#ABD2FA', display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 1 }}>
                    <span>
                      {!systemGranted
                        ? 'Нет разрешения в системе'
                        : effectiveNotifEnabled
                          ? fastBackgroundReady
                            ? 'Фон: каждые 30 сек'
                            : 'Включены'
                          : 'Отключены'}
                    </span>
                    {onTestNotification && (
                      <button type="button" onClick={onTestNotification} style={{ color: '#E8C872', fontWeight: 700 }}>
                        Проверить
                      </button>
                    )}
                    {effectiveNotifEnabled && !fastBackgroundReady && onOpenBackgroundPollSettings && (
                      <button type="button" onClick={onOpenBackgroundPollSettings} style={{ color: '#E8C872', fontWeight: 700 }}>
                        Фон 30 сек
                      </button>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onToggleNotifications(!effectiveNotifEnabled)}
                  style={{
                    padding: '5px 11px',
                    borderRadius: 99,
                    fontSize: 11,
                    fontWeight: 700,
                    border: effectiveNotifEnabled ? '1px solid #E8C872' : '1px solid rgba(171,210,250,0.35)',
                    background: effectiveNotifEnabled ? 'linear-gradient(135deg, #1B2CC1, #00A8E8)' : 'rgba(2,0,36,0.6)',
                    color: effectiveNotifEnabled ? '#FFF8DF' : '#ABD2FA',
                    flexShrink: 0,
                  }}
                >
                  {effectiveNotifEnabled ? 'ВКЛ' : 'ВЫКЛ'}
                </button>
              </div>
              <ExpandablePanel expanded={!systemGranted} mounted={true}>
                <div style={{ paddingTop: 8 }}>
                  <div
                    style={{
                      padding: '9px 10px',
                      borderRadius: 6,
                      background: 'rgba(2, 0, 36, 0.58)',
                      border: '1px solid #E8C872',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                      minWidth: 0,
                    }}
                  >
                    <div style={{ fontSize: 11.5, lineHeight: 1.38, color: '#F2F8FF', overflowWrap: 'anywhere' }}>
                      Чтобы получать уведомления о новых оценках, разрешите их для приложения.
                    </div>
                    <button
                      type="button"
                      onClick={() => onRequestNotificationPermission && onRequestNotificationPermission()}
                      className="gf-ivory-btn"
                      style={{ width: '100%', textAlign: 'center', fontSize: 11.5 }}
                    >
                      {needsSettings ? 'Открыть настройки уведомлений' : 'Разрешить уведомления'}
                    </button>
                  </div>
                </div>
              </ExpandablePanel>
            </div>
          )}
          <div style={{ marginTop: 4, paddingTop: 8, borderTop: '1px solid rgba(232,200,114,0.2)', display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, minWidth: 0 }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: '#F2F8FF' }}>Обновление приложения</div>
                <div className="tabular" style={{ fontSize: 10.5, color: '#ABD2FA', marginTop: 1, overflowWrap: 'anywhere' }}>
                  v{currentVersionName} · UI v{activeHotUiVersion}
                </div>
              </div>
              <button
                type="button"
                disabled={isCheckingUpdates}
                onClick={() => onCheckUpdates && onCheckUpdates()}
                aria-label="Проверить обновления"
                style={{
                  minWidth: 92,
                  padding: '5px 11px',
                  borderRadius: 99,
                  fontSize: 11,
                  fontWeight: 700,
                  textAlign: 'center',
                  border: '1px solid #E8C872',
                  background: isCheckingUpdates
                    ? 'rgba(2,0,36,0.6)'
                    : 'linear-gradient(135deg, #1B2CC1, #00A8E8)',
                  color: isCheckingUpdates ? '#ABD2FA' : '#FFF8DF',
                  opacity: isCheckingUpdates ? 0.85 : 1,
                  flexShrink: 0,
                  transition: 'opacity 180ms ease, background 180ms ease',
                }}
              >
                {isCheckingUpdates ? 'Проверка...' : 'Проверить'}
              </button>
            </div>
            <ExpandablePanel expanded={Boolean(manualFeedback)} mounted={true}>
              <div style={{ paddingTop: 6 }}>
                <div
                  style={{
                    fontSize: 11,
                    lineHeight: 1.35,
                    overflowWrap: 'anywhere',
                    color:
                      displayedStatus === 'apk_available' ||
                      displayedStatus === 'hot_ui_applied' ||
                      displayedStatus === 'offline'
                        ? '#E8C872'
                        : '#ABD2FA',
                  }}
                >
                  {displayedFeedback}
                </div>
              </div>
            </ExpandablePanel>
          </div>
        </div>
      </GuofengPlaque>

      <GuofengPlaque variant="jade" staggerIdx={5} style={{ padding: 0 }} corners={['tl', 'br']} cornerSize={18}>
        {[
          { label: 'Уведомления и чаты', sub: `Событий: ${unreadNewsCount} · Сообщений: ${unreadChatsCount}`, click: () => onOpenModal('notifications'), icon: null },
          { label: 'Электронный пропуск QR СКУД', sub: 'Проход в учебное заведение', click: () => onOpenModal('qr'), icon: <IconQr size={16} /> },
          { label: 'Алиса / Маруся · Кодовое слово', sub: 'Генерация временного кода', click: () => onOpenModal('voice'), icon: <IconMic size={16} /> },
          {
            label: 'Telegram-канал',
            sub: 'Новости и обновления · @epos_perm',
            click: () => {
              const url = 'https://t.me/epos_perm';
              if (typeof onOpenUrl === 'function') onOpenUrl(url);
              else if (typeof window !== 'undefined' && typeof window.open === 'function') window.open(url, '_blank', 'noopener,noreferrer');
            },
            icon: (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M21.9 4.4c.3-1.2-.8-2.2-2-1.7L2.6 9.5c-1.2.5-1.1 2.2.1 2.6l4.4 1.4 1.7 5.2c.3 1 1.6 1.3 2.3.5l2.5-2.6 4.7 3.5c.9.7 2.2.2 2.4-.9L21.9 4.4zm-4.1 3.7-7.7 7-.3 3.1-1.2-3.8 9.2-6.3z" />
              </svg>
            ),
          },
          { label: 'Сообщить об ошибке', sub: reportsEnabled ? 'Анонимный отчёт разработчику' : 'GitHub Issues или Telegram', click: () => onOpenModal('support'), icon: null },
        ].map((row, idx) => (
          <button
            key={row.label}
            onClick={row.click}
            style={{
              width: '100%',
              minWidth: 0,
              padding: '11px 13px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              textAlign: 'left',
              borderTop: idx > 0 ? '1px solid rgba(232,200,114,0.24)' : 'none',
            }}
          >
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: '#F2F8FF', overflowWrap: 'anywhere' }}>{row.label}</div>
              <div style={{ fontSize: 11, color: '#ABD2FA', overflowWrap: 'anywhere' }}>{row.sub}</div>
            </div>
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#E8C872', flexShrink: 0 }}>
              {row.icon}
              <IconChevron dir="right" size={14} />
            </span>
          </button>
        ))}
        <button
          onClick={onLogout}
          style={{
            width: '100%',
            padding: '12px 13px',
            borderTop: '1px solid rgba(232,200,114,0.28)',
            color: '#E8C872',
            fontWeight: 700,
            fontSize: 13,
            textAlign: 'center',
          }}
        >
          Выйти из аккаунта ЭПОС
        </button>
      </GuofengPlaque>

      <AboutFooter variant="guofeng" onOpenUrl={onOpenUrl} />
    </div>
  );
});

/* ---------------- 6. ЖУРНАЛ УЧИТЕЛЯ ---------------- */
export const GuofengJournalView = memo(function GuofengJournalView({ onShowToast, onOpenUrl = null }) {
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 13, minWidth: 0 }}>
      <GuofengHeroComposite sideLabel="ЖУРНАЛ" watermark="師" stampCube="師">
        <div style={{ minWidth: 0 }}>
          <div className="gf-serif" style={{ fontSize: 19, fontWeight: 700, color: '#FFF' }}>Журнал учителя ЭПОС</div>
          <div style={{ fontSize: 12, color: '#ABD2FA', marginTop: 3 }}>Открывайте и заполняйте ведомость через защищённый веб-кабинет</div>
          <button className="gf-ivory-btn" style={{ marginTop: 10 }} onClick={handleOpenJournal}>
            Открыть журнал
          </button>
        </div>
      </GuofengHeroComposite>
    </div>
  );
});
