import { useEffect, useState } from 'react';

/**
 * Parses "HH:MM" (or "H:MM[:SS]") into minutes from midnight (0..1439).
 * Returns null if the string cannot be parsed as a valid wall-clock time.
 */
export function parseHhMmMinutes(hhmm) {
  const m = String(hhmm || '').trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const hours = Number(m[1]);
  const mins = Number(m[2]);
  if (!Number.isInteger(hours) || !Number.isInteger(mins)) return null;
  if (hours < 0 || hours > 23 || mins < 0 || mins > 59) return null;
  return hours * 60 + mins;
}

/**
 * Formats minutes from midnight into canonical "HH:MM".
 */
export function formatMinutesToHhMm(min) {
  const num = Number(min);
  if (!Number.isFinite(num)) return '';
  const clamped = ((Math.round(num) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function getLessonDurationMin(lesson) {
  const startM = parseHhMmMinutes(lesson?.timeStart);
  const endM = parseHhMmMinutes(lesson?.timeEnd);
  if (startM != null && endM != null && endM > startM) {
    return endM - startM;
  }
  const rawDur = Number(lesson?.durationMin ?? lesson?.duration);
  if (Number.isFinite(rawDur) && rawDur > 0) {
    return Math.round(rawDur);
  }
  return 40;
}

export function isPairLesson(lesson, isSpoHint = false) {
  return Boolean(isSpoHint) || getLessonDurationMin(lesson) >= 65;
}

export function getLessonWord(lesson, isSpoHint = false) {
  return isPairLesson(lesson, isSpoHint) ? 'пара' : 'урок';
}

/**
 * Returns true only when a lesson actually has homework content
 * (non-empty text, attached files, or comments).
 */
export function hasLessonHomework(lesson) {
  const hw = lesson?.homework;
  if (!hw || typeof hw !== 'object') return false;
  const txt = String(hw.text ?? hw.description ?? '').trim();
  if (txt && txt.toLowerCase() !== 'null') return true;
  if (Array.isArray(hw.attachments) && hw.attachments.length > 0) return true;
  if (Array.isArray(hw.comments) && hw.comments.length > 0) return true;
  if (Array.isArray(hw.studentComments) && hw.studentComments.length > 0) return true;
  const selfComment = String(hw.comment ?? '').trim();
  if (selfComment && selfComment.toLowerCase() !== 'null') return true;
  return false;
}

function toLocalIsoString(dateObj) {
  const d = dateObj instanceof Date && !Number.isNaN(dateObj.getTime()) ? dateObj : new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Computes day lesson/pair completion progress for non-cancelled items.
 * - Past dates -> completed = total (100%)
 * - Future dates -> completed = 0 (0%)
 * - Today -> completed = count of lessons where endM <= nowM, plus active fraction for smooth bar.
 */
export function computeDayLessonsProgress(
  rawLessons,
  nowDate = new Date(),
  isToday = true,
  isSpoHint = false,
  dayIso = '',
  todayIso = ''
) {
  const allLessons = Array.isArray(rawLessons) ? rawLessons.filter(Boolean) : [];
  const validLessons = allLessons.filter((l) => !l.cancelled);
  const hasPairs = Boolean(isSpoHint) || allLessons.some((l) => getLessonDurationMin(l) >= 65);
  const label = hasPairs ? 'Прошло пар' : 'Прошло уроков';
  const total = validLessons.length;

  const resolvedTodayIso = normalizeIsoDate(todayIso) || toLocalIsoString(nowDate);
  const resolvedDayIso = normalizeIsoDate(dayIso);
  const effectiveToday =
    Boolean(isToday) ||
    (Boolean(resolvedDayIso && resolvedTodayIso) && resolvedDayIso === resolvedTodayIso);
  const isPast =
    !effectiveToday &&
    Boolean(resolvedDayIso && resolvedTodayIso && resolvedDayIso < resolvedTodayIso);
  const isFuture = !effectiveToday && !isPast;
  const nowM = resolveNowMinutes(nowDate);

  if (total === 0) {
    return {
      total: 0,
      completed: 0,
      inProgressFraction: 0,
      progressValue: 0,
      percent: 0,
      smoothPercent: 0,
      label,
      hasPairs,
      isToday: effectiveToday,
      isPast,
      isFuture,
    };
  }

  if (isPast) {
    return {
      total,
      completed: total,
      inProgressFraction: 0,
      progressValue: total,
      percent: 100,
      smoothPercent: 100,
      label,
      hasPairs,
      isToday: false,
      isPast: true,
      isFuture: false,
    };
  }

  if (!effectiveToday) {
    return {
      total,
      completed: 0,
      inProgressFraction: 0,
      progressValue: 0,
      percent: 0,
      smoothPercent: 0,
      label,
      hasPairs,
      isToday: false,
      isPast: false,
      isFuture: true,
    };
  }

  let completed = 0;
  let inProgressFraction = 0;

  validLessons.forEach((lesson) => {
    const startM = parseHhMmMinutes(lesson.timeStart);
    const parsedEnd = parseHhMmMinutes(lesson.timeEnd);
    const dur = getLessonDurationMin(lesson);
    const endM =
      startM != null
        ? parsedEnd != null && parsedEnd > startM
          ? parsedEnd
          : startM + dur
        : parsedEnd;

    if (endM != null && endM <= nowM) {
      completed += 1;
    } else if (startM != null && endM != null && startM <= nowM && nowM < endM) {
      const frac = (nowM - startM) / Math.max(1, endM - startM);
      if (frac > inProgressFraction) {
        inProgressFraction = Math.max(0, Math.min(1, frac));
      }
    }
  });

  const progressValue = Math.min(total, completed + inProgressFraction);
  const percent = Math.round((completed / total) * 100);
  const smoothPercent = Math.round((progressValue / total) * 100);

  return {
    total,
    completed,
    inProgressFraction,
    progressValue,
    percent,
    smoothPercent,
    label,
    hasPairs,
    isToday: true,
    isPast: false,
    isFuture: false,
  };
}

function readLocalNowMinutes() {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

function resolveNowMinutes(nowInput) {
  if (typeof nowInput === 'number' && Number.isFinite(nowInput)) {
    return Math.max(0, Math.min(1439, Math.floor(nowInput)));
  }
  if (typeof nowInput === 'string') {
    const parsed = parseHhMmMinutes(nowInput);
    if (parsed != null) return parsed;
  }
  const d = nowInput instanceof Date && !Number.isNaN(nowInput.getTime()) ? nowInput : new Date();
  return d.getHours() * 60 + d.getMinutes();
}

/**
 * Lightweight ticking hook that updates only when the local wall-clock minute changes
 * (or when the WebView/tab returns to foreground). Pass intervalMs <= 0 or enabled = false to pause.
 */
export function useNowMinutes(intervalMs = 15000, enabled = true) {
  const [nowMinutes, setNowMinutes] = useState(() => readLocalNowMinutes());

  useEffect(() => {
    if (!enabled || !intervalMs || intervalMs <= 0 || typeof window === 'undefined') return undefined;
    const sync = () => {
      const next = readLocalNowMinutes();
      setNowMinutes((prev) => (prev === next ? prev : next));
    };
    sync();
    const timerId = window.setInterval(sync, intervalMs);
    const onVisible = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        sync();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisible);
    }
    window.addEventListener('focus', sync);
    return () => {
      window.clearInterval(timerId);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisible);
      }
      window.removeEventListener('focus', sync);
    };
  }, [intervalMs, enabled]);

  return nowMinutes;
}

/**
 * Computes strictly mutually-exclusive schedule live state:
 * - 'lesson' (with effective overlap-clamped end windows)
 * - 'break'  (ONLY when no lesson is running and 1..120 min gap separates consecutive lessons)
 * - 'before' (before first or next far-away lesson)
 * - 'after'  (all lessons finished or none scheduled)
 * - 'idle'   (non-today date)
 */
export function computeScheduleLiveState(rawLessons, nowDate = new Date(), isToday = true, isSpoHint = false) {
  const nowM = resolveNowMinutes(nowDate);
  const defaultWord = isSpoHint ? 'пара' : 'урок';

  if (!isToday) {
    return {
      phase: 'idle',
      isToday: false,
      nowMinutes: nowM,
      currentLesson: null,
      currentBreak: null,
      nextLesson: null,
      minutesLeft: 0,
      minutesUntil: 0,
      pairOrLessonWord: defaultWord,
      liveMap: {},
    };
  }

  const items = (Array.isArray(rawLessons) ? rawLessons : [])
    .map((lesson, origIdx) => {
      if (!lesson || lesson.cancelled) return null;
      const startM = parseHhMmMinutes(lesson.timeStart);
      if (startM == null) return null;
      const parsedEnd = parseHhMmMinutes(lesson.timeEnd);
      const dur = getLessonDurationMin(lesson);
      const endM = parsedEnd != null && parsedEnd > startM ? parsedEnd : startM + dur;
      const eduType = lesson.eduType || 'general';
      return {
        lesson,
        origIdx,
        startM,
        endM,
        durationMin: endM - startM,
        eduType,
        isGeneral: eduType === 'general',
      };
    })
    .filter(Boolean);

  items.sort((a, b) => {
    if (a.startM !== b.startM) return a.startM - b.startM;
    if (a.isGeneral !== b.isGeneral) return a.isGeneral ? -1 : 1;
    const numA = Number(a.lesson.num ?? 0);
    const numB = Number(b.lesson.num ?? 0);
    if (numA !== numB) return numA - numB;
    return a.origIdx - b.origIdx;
  });

  if (items.length === 0) {
    return {
      phase: 'after',
      isToday: true,
      nowMinutes: nowM,
      currentLesson: null,
      currentBreak: null,
      nextLesson: null,
      minutesLeft: 0,
      minutesUntil: 0,
      pairOrLessonWord: defaultWord,
      liveMap: {},
    };
  }

  // Clamp effective active window when consecutive lessons of the same stream overlap
  const singleStream = new Set(items.map((x) => x.eduType)).size <= 1;
  for (let i = 0; i < items.length; i++) {
    const cur = items[i];
    let effectiveEndM = cur.endM;
    for (let j = i + 1; j < items.length; j++) {
      const nxt = items[j];
      if (nxt.startM <= cur.startM) continue;
      if (!singleStream && nxt.eduType !== cur.eduType) continue;
      if (nxt.startM < effectiveEndM) {
        effectiveEndM = nxt.startM;
      }
      break;
    }
    cur.effectiveEndM = Math.max(cur.startM, effectiveEndM);
  }

  // a) Check active lesson first (never coexist with break)
  const activeMatches = items.filter((it) => it.startM <= nowM && nowM < it.effectiveEndM);
  if (activeMatches.length > 0) {
    activeMatches.sort((a, b) => {
      if (a.isGeneral !== b.isGeneral) return a.isGeneral ? -1 : 1;
      if (a.startM !== b.startM) return b.startM - a.startM;
      return a.origIdx - b.origIdx;
    });
    const currentItem = activeMatches[0];
    const currentLesson = currentItem.lesson;
    const minutesLeft = Math.max(1, currentItem.effectiveEndM - nowM);
    const nextItem =
      items.find((it) => it !== currentItem && it.startM >= currentItem.effectiveEndM) ||
      items.find((it) => it !== currentItem && it.startM > currentItem.startM) ||
      null;
    const liveMap = {};
    if (currentLesson.id != null) {
      liveMap[currentLesson.id] = true;
    }

    return {
      phase: 'lesson',
      isToday: true,
      nowMinutes: nowM,
      currentLesson,
      currentBreak: null,
      nextLesson: nextItem ? nextItem.lesson : null,
      minutesLeft,
      minutesUntil: 0,
      pairOrLessonWord: getLessonWord(currentLesson, isSpoHint),
      liveMap,
    };
  }

  // b) No active lesson: check if we are in a break between two adjacent lessons (1..120 min gap)
  const endedBefore = items.filter((it) => it.endM <= nowM);
  const upcomingAfter = items.filter((it) => it.startM > nowM);

  if (endedBefore.length > 0 && upcomingAfter.length > 0) {
    endedBefore.sort((a, b) => {
      if (a.endM !== b.endM) return b.endM - a.endM;
      if (a.isGeneral !== b.isGeneral) return a.isGeneral ? -1 : 1;
      return a.origIdx - b.origIdx;
    });
    const latestEnded = endedBefore[0];
    const earliestNext = upcomingAfter[0];
    const gap = earliestNext.startM - latestEnded.endM;

    if (gap >= 1 && gap <= 120 && latestEnded.endM <= nowM && nowM < earliestNext.startM) {
      const startTime = latestEnded.lesson.timeEnd || formatMinutesToHhMm(latestEnded.endM);
      const endTime = earliestNext.lesson.timeStart || formatMinutesToHhMm(earliestNext.startM);
      return {
        phase: 'break',
        isToday: true,
        nowMinutes: nowM,
        currentLesson: null,
        currentBreak: {
          startTime,
          endTime,
          totalMinutes: gap,
          minutesLeft: Math.max(1, earliestNext.startM - nowM),
          minutesPassed: Math.max(0, nowM - latestEnded.endM),
          afterLesson: latestEnded.lesson,
          nextLesson: earliestNext.lesson,
          isLong: gap >= 20,
        },
        nextLesson: earliestNext.lesson,
        minutesLeft: 0,
        minutesUntil: Math.max(1, earliestNext.startM - nowM),
        pairOrLessonWord: getLessonWord(earliestNext.lesson, isSpoHint),
        liveMap: {},
      };
    }
  }

  // c) Before first lesson (or before an upcoming lesson separated by >120 min)
  if (upcomingAfter.length > 0) {
    const nextItem = upcomingAfter[0];
    return {
      phase: 'before',
      isToday: true,
      nowMinutes: nowM,
      currentLesson: null,
      currentBreak: null,
      nextLesson: nextItem.lesson,
      minutesLeft: 0,
      minutesUntil: Math.max(1, nextItem.startM - nowM),
      pairOrLessonWord: getLessonWord(nextItem.lesson, isSpoHint),
      liveMap: {},
    };
  }

  // d) All lessons finished for today
  return {
    phase: 'after',
    isToday: true,
    nowMinutes: nowM,
    currentLesson: null,
    currentBreak: null,
    nextLesson: null,
    minutesLeft: 0,
    minutesUntil: 0,
    pairOrLessonWord: defaultWord,
    liveMap: {},
  };
}

/**
 * Builds day timeline items inserting explicit break slots (1..120 min, non-overlapping)
 * between consecutive non-cancelled lessons.
 */
export function buildTimelineSlots(lessons, liveState, isToday = true) {
  const list = Array.isArray(lessons) ? lessons : [];
  const slots = [];
  let prevNonCancelled = null;
  const activeBr = isToday && liveState?.phase === 'break' ? liveState.currentBreak : null;
  const activeBrStartM = activeBr ? parseHhMmMinutes(activeBr.startTime) : null;
  const activeBrEndM = activeBr ? parseHhMmMinutes(activeBr.endTime) : null;

  list.forEach((lesson, idx) => {
    if (!lesson) return;
    const startM = parseHhMmMinutes(lesson.timeStart);
    const parsedEnd = parseHhMmMinutes(lesson.timeEnd);
    const endM =
      startM != null && parsedEnd != null && parsedEnd > startM
        ? parsedEnd
        : startM != null
          ? startM + getLessonDurationMin(lesson)
          : null;

    if (!lesson.cancelled && prevNonCancelled && startM != null && prevNonCancelled.endM != null) {
      const gap = startM - prevNonCancelled.endM;
      if (gap >= 1 && gap <= 120) {
        const brStart = prevNonCancelled.lesson.timeEnd || formatMinutesToHhMm(prevNonCancelled.endM);
        const brEnd = lesson.timeStart || formatMinutesToHhMm(startM);
        const isActive = Boolean(
          activeBr &&
            ((activeBrStartM != null &&
              activeBrEndM != null &&
              activeBrStartM === prevNonCancelled.endM &&
              activeBrEndM === startM) ||
              (activeBr.startTime === brStart && activeBr.endTime === brEnd))
        );
        slots.push({
          kind: 'break',
          id: `break-${prevNonCancelled.lesson.id ?? prevNonCancelled.idx}-${lesson.id ?? idx}-${brStart}-${brEnd}`,
          startTime: brStart,
          endTime: brEnd,
          durationMin: gap,
          isLong: gap >= 20,
          isActive,
          minutesLeft: isActive ? activeBr.minutesLeft : 0,
          afterLesson: prevNonCancelled.lesson,
          nextLesson: lesson,
        });
      }
    }

    const isLive = Boolean(
      isToday &&
        liveState?.phase === 'lesson' &&
        !lesson.cancelled &&
        (lesson.id != null
          ? Boolean(liveState.liveMap?.[lesson.id])
          : liveState.currentLesson === lesson)
    );

    slots.push({
      kind: 'lesson',
      id: lesson.id != null ? `lesson-${lesson.id}` : `lesson-idx-${idx}`,
      lesson,
      lessonKey: lesson.id ?? idx,
      isLive,
      idx,
    });

    if (!lesson.cancelled) {
      if (!prevNonCancelled || prevNonCancelled.endM == null || (endM != null && endM > prevNonCancelled.endM)) {
        prevNonCancelled = { lesson, idx, startM, endM };
      }
    }
  });

  return slots;
}

function normalizeIsoDate(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const ru = s.match(/^(\d{2})\.(\d{2})\.(\d{4})/);
  if (ru) return `${ru[3]}-${ru[2]}-${ru[1]}`;
  return '';
}

/**
 * Parses an incoming mark-notification payload (JSON string or object) from Android native bridge.
 */
export function parseNotificationTarget(rawPayload, fallbackSeq = Date.now()) {
  if (!rawPayload) return null;
  let obj = rawPayload;
  if (typeof rawPayload === 'string') {
    const trimmed = rawPayload.trim();
    if (!trimmed || trimmed === 'null' || trimmed === 'undefined') return null;
    try {
      obj = JSON.parse(trimmed);
    } catch (_) {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object') return null;

  const dateIso = normalizeIsoDate(obj.dateIso ?? obj.date ?? obj.targetDateIso ?? obj.notif_date ?? '');
  const scheduleId = Number(obj.scheduleId ?? obj.schedule_id ?? obj.targetScheduleId ?? 0) || 0;
  const lessonId = Number(obj.lessonId ?? obj.lesson_id ?? obj.targetLessonId ?? 0) || 0;
  const subject = String(obj.subject ?? obj.targetSubject ?? obj.notif_subject ?? '').trim();
  const mark = String(obj.mark ?? obj.targetMark ?? obj.notif_mark ?? '').trim();
  const seq = Number(obj.seq) || fallbackSeq;

  if (!dateIso && !scheduleId && !lessonId && !subject) return null;
  return { dateIso, scheduleId, lessonId, subject, mark, seq };
}

/**
 * Computes integer week offset relative to the current week's Monday (matching buildWeekFromOffset).
 */
export function computeWeekOffsetForDate(dateIso, referenceDate = new Date()) {
  const iso = normalizeIsoDate(dateIso);
  if (!iso) return 0;
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return 0;

  const targetLocal = new Date(y, m - 1, d);
  const targetDow = (targetLocal.getDay() + 6) % 7;
  const targetMondayUtc = Date.UTC(y, m - 1, d - targetDow);

  const refDow = (referenceDate.getDay() + 6) % 7;
  const refMondayUtc = Date.UTC(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate() - refDow
  );

  return Math.round((targetMondayUtc - refMondayUtc) / (7 * 86400000));
}

/**
 * Matches a lesson in a day's array by scheduleId / lessonId first, then by subject + mark.
 */
export function findLessonMatchForFocusTarget(lessons, focusTarget) {
  if (!Array.isArray(lessons) || lessons.length === 0 || !focusTarget) return null;

  const schedId = Number(focusTarget.scheduleId || 0);
  if (schedId > 0) {
    const idx = lessons.findIndex((l) => l && Number(l.id) === schedId);
    if (idx >= 0) return { lesson: lessons[idx], index: idx };
  }

  const lId = Number(focusTarget.lessonId || 0);
  if (lId > 0) {
    const idx = lessons.findIndex((l) => l && (Number(l.lessonId) === lId || Number(l.id) === lId));
    if (idx >= 0) return { lesson: lessons[idx], index: idx };
  }

  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const targetSubj = norm(focusTarget.subject);
  const targetMark = String(focusTarget.mark ?? '').trim();
  const hasMark = (l) =>
    Boolean(
      targetMark &&
        Array.isArray(l?.grades) &&
        l.grades.some(
          (g) =>
            String(g?.val ?? '') === targetMark ||
            String(g?.orig ?? '') === targetMark ||
            String(g?.original ?? '') === targetMark
        )
    );

  if (targetSubj) {
    const exactWithMark = lessons.findIndex((l) => norm(l?.subject) === targetSubj && hasMark(l));
    if (exactWithMark >= 0) return { lesson: lessons[exactWithMark], index: exactWithMark };

    const partialWithMark = lessons.findIndex((l) => {
      const s = norm(l?.subject);
      return s && (s.includes(targetSubj) || targetSubj.includes(s)) && hasMark(l);
    });
    if (partialWithMark >= 0) return { lesson: lessons[partialWithMark], index: partialWithMark };

    const exactSubj = lessons.findIndex((l) => norm(l?.subject) === targetSubj);
    if (exactSubj >= 0) return { lesson: lessons[exactSubj], index: exactSubj };

    const partialSubj = lessons.findIndex((l) => {
      const s = norm(l?.subject);
      return s && (s.includes(targetSubj) || targetSubj.includes(s));
    });
    if (partialSubj >= 0) return { lesson: lessons[partialSubj], index: partialSubj };
  }

  if (schedId <= 0 && lId <= 0 && !targetSubj) {
    return { lesson: lessons[0], index: 0 };
  }

  return null;
}
