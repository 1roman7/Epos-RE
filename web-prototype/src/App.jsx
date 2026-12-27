import React, { startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { buildWeekFromOffset, getTodayIso } from './data/eposConstants';
import { buildBetaPreviewEnvelope } from './data/betaPreviewEnvelope';
import {
  adaptLiveEposData,
  collectLocalHomeworkHistory,
  isSameHomeworkSubject,
  mergeHomeworkHistoryItems,
} from './data/liveEposAdapter';
import {
  computeScheduleLiveState,
  computeWeekOffsetForDate,
  findLessonMatchForFocusTarget,
  parseNotificationTarget,
  useNowMinutes,
} from './utils/scheduleState';
import {
  MAX_HOMEWORK_ATTACHMENTS,
  MAX_HOMEWORK_FILE_BYTES,
  appendDrafts,
  clearDrafts,
  getHomeworkDraftKey,
  getHomeworkDraftSnapshot,
  removeDraft,
  setUploadProgress,
} from './utils/homeworkDraftStore';
import {
  GuofengBackdrop,
  GuofengLanternPendant,
  GuofengPailouRoofCrest,
} from './components/GuofengOrnaments';
import GuofengLiveCanvas from './components/GuofengLiveCanvas';
import { LiquidGlassNavDock } from './components/LiquidGlass';
import {
  GuofengCalendarView,
  GuofengDiaryView,
  GuofengJournalView,
  GuofengLibraryView,
  GuofengMarksView,
  GuofengProfileView,
} from './components/GuofengViews';
import {
  PixelCalendarView,
  PixelDiaryView,
  PixelHeaderBar,
  PixelJournalView,
  PixelLibraryView,
  PixelMarksView,
  PixelNavIcon,
  PixelProfileView,
} from './components/PixelViews';
import Modals from './components/Modals';
import SplashPreview from './components/SplashPreview';
import UpdateModal from './components/UpdateModal';
import { readNewYearThemeEnabled, saveNewYearThemeEnabled } from './components/NewYearTheme';
import {
  IconBell,
  IconCalendar,
  IconDiary,
  IconJournal,
  IconLibrary,
  IconMarks,
  IconUser,
} from './components/Icons';

const VALID_STYLES = new Set(['pixel', 'guofeng']);
const VALID_SEEDS = new Set(['blue', 'sage', 'terracotta', 'violet']);
const VALID_THEME_MODES = new Set(['auto', 'dark', 'light']);
const VALID_TABS = new Set(['diary', 'marks', 'attendance', 'library', 'profile', 'journal']);
const VIEW_SNAP_KEY = '__eposViewSnap';
const EMPTY_LESSONS = [];

function readBrowserSplashQuery() {
  if (typeof window === 'undefined') {
    return { open: false, style: null, theme: null, seed: null };
  }
  try {
    const params = new URLSearchParams(window.location.search || '');
    const rawSplash = String(params.get('splash') || '').trim().toLowerCase();
    const rawTheme = String(params.get('theme') || '').trim().toLowerCase();
    const rawSeed = String(params.get('seed') || '').trim().toLowerCase();
    const open = Boolean(rawSplash && rawSplash !== '0' && rawSplash !== 'false');
    return {
      open,
      style: VALID_STYLES.has(rawSplash) ? rawSplash : null,
      theme: VALID_THEME_MODES.has(rawTheme) ? rawTheme : null,
      seed: VALID_SEEDS.has(rawSeed) ? rawSeed : null,
    };
  } catch (_) {
    return { open: false, style: null, theme: null, seed: null };
  }
}

function readViewSnap() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage?.getItem(VIEW_SNAP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (_) {
    return null;
  }
}

function persistViewSnap(tab, wOffset) {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage?.setItem(
      VIEW_SNAP_KEY,
      JSON.stringify({ tab, weekOffset: wOffset })
    );
  } catch (_) {}
}

function normalizeNotificationState(rawPayload, fallbackEnabled = true) {
  const baseFallback = {
    enabled: Boolean(fallbackEnabled),
    prefEnabled: Boolean(fallbackEnabled),
    systemGranted: true,
    canRequestDialog: true,
    needsSettings: false,
    exactAlarmAllowed: true,
    ignoringBatteryOptimizations: true,
    pollIntervalSec: 30,
    fastBackgroundReady: true,
  };
  if (!rawPayload) return baseFallback;
  try {
    const parsed = typeof rawPayload === 'string' ? JSON.parse(rawPayload) : rawPayload;
    if (!parsed || typeof parsed !== 'object') return baseFallback;
    const systemGranted = parsed.systemGranted === undefined ? true : Boolean(parsed.systemGranted);
    const prefEnabled = parsed.prefEnabled === undefined ? Boolean(fallbackEnabled) : Boolean(parsed.prefEnabled);
    const enabled = parsed.enabled === undefined ? (systemGranted && prefEnabled) : Boolean(parsed.enabled);
    const canRequestDialog = parsed.canRequestDialog === undefined ? true : Boolean(parsed.canRequestDialog);
    const needsSettings = parsed.needsSettings === undefined ? (!systemGranted && !canRequestDialog) : Boolean(parsed.needsSettings);
    const exactAlarmAllowed = parsed.exactAlarmAllowed === undefined ? true : Boolean(parsed.exactAlarmAllowed);
    const ignoringBatteryOptimizations = parsed.ignoringBatteryOptimizations === undefined ? true : Boolean(parsed.ignoringBatteryOptimizations);
    const pollIntervalSec = Number(parsed.pollIntervalSec || 30) || 30;
    const fastBackgroundReady = parsed.fastBackgroundReady === undefined
      ? (exactAlarmAllowed && ignoringBatteryOptimizations)
      : Boolean(parsed.fastBackgroundReady);
    return {
      ...parsed,
      enabled,
      prefEnabled,
      systemGranted,
      canRequestDialog,
      needsSettings,
      exactAlarmAllowed,
      ignoringBatteryOptimizations,
      pollIntervalSec,
      fastBackgroundReady,
    };
  } catch (_) {
    return baseFallback;
  }
}

function getEposStateSignature(state) {
  if (!state || typeof state !== 'object') return '';
  try {
    return JSON.stringify({ ...state, fetchedAt: 0 });
  } catch (_) {
    return '';
  }
}

function toSafePositiveLong(val) {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
}

function guessMimeFromName(name) {
  const clean = String(name || '').toLowerCase();
  if (clean.endsWith('.png')) return 'image/png';
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg';
  if (clean.endsWith('.webp')) return 'image/webp';
  if (clean.endsWith('.gif')) return 'image/gif';
  if (clean.endsWith('.pdf')) return 'application/pdf';
  return 'application/octet-stream';
}

function findHomeworkByDraftKey(state, targetKey) {
  if (!state || !targetKey) return null;
  const byDate = state.lessonsByDate || {};
  for (const list of Object.values(byDate)) {
    if (!Array.isArray(list)) continue;
    for (const lesson of list) {
      const hw = lesson?.homework;
      if (hw && getHomeworkDraftKey(hw) === targetKey) {
        return hw;
      }
    }
  }
  return null;
}

function findHomeworkByDomKey(state, domKey) {
  if (!state || !domKey) return null;
  const byDate = state.lessonsByDate || {};
  for (const list of Object.values(byDate)) {
    if (!Array.isArray(list)) continue;
    for (let i = 0; i < list.length; i += 1) {
      const lesson = list[i];
      if (!lesson?.homework) continue;
      if (String(lesson.id ?? i) === String(domKey)) {
        return lesson.homework;
      }
    }
  }
  return null;
}

export default function App() {
  const nativeBridge = typeof window !== 'undefined' ? window.EposNative : null;
  const androidEposBridge = typeof window !== 'undefined' ? window.AndroidEpos : null;
  const isAndroidApp = Boolean(nativeBridge || androidEposBridge);
  const isBrowserBetaPreview =
    !isAndroidApp &&
    typeof window !== 'undefined' &&
    window.__EPOS_DISABLE_BETA_PREVIEW__ !== true;
  const initialSplashQueryRef = useRef(null);
  if (initialSplashQueryRef.current === null) {
    initialSplashQueryRef.current = isBrowserBetaPreview
      ? readBrowserSplashQuery()
      : { open: false, style: null, theme: null, seed: null };
  }
  const initialSplashQuery = initialSplashQueryRef.current;

  const [uiStyle, setUiStyle] = useState(() => {
    try {
      const local = window.localStorage?.getItem('epos_ui_style');
      if (VALID_STYLES.has(local)) return local;
      if (local) {
        try { window.localStorage.setItem('epos_ui_style', 'pixel'); } catch (_) {}
      }
    } catch (_) {}
    if (nativeBridge && typeof nativeBridge.getSavedStyle === 'function') {
      const s = nativeBridge.getSavedStyle();
      if (VALID_STYLES.has(s)) return s;
    }
    if (isBrowserBetaPreview && initialSplashQuery.style && VALID_STYLES.has(initialSplashQuery.style)) {
      return initialSplashQuery.style;
    }
    return 'pixel';
  });
  const [gradeScale, setGradeScale] = useState(() => {
    if (nativeBridge && typeof nativeBridge.getSavedScale === 'function') {
      const s = nativeBridge.getSavedScale();
      if (s === 'five' || s === 'hundred' || s === 'original') return s;
    }
    return 'five';
  });
  const [themeMode, setThemeMode] = useState(() => {
    if (nativeBridge && typeof nativeBridge.getSavedThemeMode === 'function') {
      const m = nativeBridge.getSavedThemeMode();
      if (m === 'auto' || m === 'dark' || m === 'light') return m;
    }
    if (isBrowserBetaPreview && initialSplashQuery.theme) {
      return initialSplashQuery.theme;
    }
    return 'auto';
  });
  const [systemDark, setSystemDark] = useState(() => {
    if (nativeBridge && typeof nativeBridge.getSystemDarkMode === 'function') {
      return Boolean(nativeBridge.getSystemDarkMode());
    }
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return true;
  });
  const [pixelSeed, setPixelSeed] = useState(() => {
    if (nativeBridge && typeof nativeBridge.getSavedPixelSeed === 'function') {
      const s = nativeBridge.getSavedPixelSeed();
      if (s === 'blue' || s === 'sage' || s === 'terracotta' || s === 'violet') return s;
    }
    if (isBrowserBetaPreview && initialSplashQuery.seed) {
      return initialSplashQuery.seed;
    }
    return 'blue';
  });
  const [newYearTheme, setNewYearTheme] = useState(() => readNewYearThemeEnabled());
  const [splashPreviewOpen, setSplashPreviewOpen] = useState(() =>
    Boolean(isBrowserBetaPreview && initialSplashQuery.open)
  );
  const [notificationState, setNotificationState] = useState(() => {
    let fallbackEnabled = true;
    if (nativeBridge && typeof nativeBridge.isNotificationsEnabled === 'function') {
      try {
        fallbackEnabled = Boolean(nativeBridge.isNotificationsEnabled());
      } catch (_) {}
    }
    if (nativeBridge && typeof nativeBridge.getNotificationStateJson === 'function') {
      try {
        return normalizeNotificationState(nativeBridge.getNotificationStateJson(), fallbackEnabled);
      } catch (_) {}
    }
    return normalizeNotificationState(null, fallbackEnabled);
  });
  const [notificationsEnabled, setNotificationsEnabled] = useState(() => Boolean(notificationState.enabled));

  const [weekOffset, setWeekOffset] = useState(() => {
    const snap = readViewSnap();
    const w = Number(snap?.weekOffset);
    return Number.isInteger(w) && Math.abs(w) <= 104 ? w : 0;
  });
  const weeks = useMemo(
    () => [buildWeekFromOffset(weekOffset - 1), buildWeekFromOffset(weekOffset), buildWeekFromOffset(weekOffset + 1)],
    [weekOffset]
  );
  const currentWeek = weeks[1];

  const [eposState, setEposState] = useState(() => {
    if (nativeBridge && typeof nativeBridge.getInitialBootstrapJson === 'function') {
      try {
        const parsed = JSON.parse(nativeBridge.getInitialBootstrapJson());
        return adaptLiveEposData(parsed);
      } catch (_) {}
    }
    if (
      !nativeBridge &&
      typeof window !== 'undefined' &&
      (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost') &&
      window.__EPOS_DISABLE_BETA_PREVIEW__ !== true
    ) {
      return adaptLiveEposData(buildBetaPreviewEnvelope());
    }
    return adaptLiveEposData({});
  });

  const [isSyncing, setIsSyncing] = useState(false);
  const [activeTab, setActiveTab] = useState(() => {
    const snap = readViewSnap();
    const tab = typeof snap?.tab === 'string' ? snap.tab : '';
    return VALID_TABS.has(tab) ? tab : 'diary';
  });
  const [navTab, setNavTab] = useState(activeTab);
  const [mountedTabs, setMountedTabs] = useState(() => ({ [`${uiStyle}:${activeTab}`]: true }));
  const [tabTransition, setTabTransition] = useState(() => ({ style: uiStyle, active: activeTab, exiting: null, dir: '' }));
  const tabExitTimerRef = useRef(0);
  const navOrderRef = useRef([]);
  const [parentSignedDates, setParentSignedDates] = useState({});
  const [modal, setModal] = useState(null);
  const [toastMsg, setToastMsg] = useState('');
  const [toastOpen, setToastOpen] = useState(false);
  const toastTimerRef = useRef(null);
  const toastCleanupRef = useRef(null);
  const [notifJumpTarget, setNotifJumpTarget] = useState(null);
  const notifSeqCounterRef = useRef(0);
  const lessonsByDateRef = useRef(eposState.lessonsByDate);
  lessonsByDateRef.current = eposState.lessonsByDate;
  const openMarkNotificationRef = useRef(null);
  const clearNotifJumpTarget = useCallback(() => setNotifJumpTarget(null), []);
  const [updateState, setUpdateState] = useState(() => {
    if (nativeBridge && typeof nativeBridge.getUpdateStateJson === 'function') {
      try {
        return JSON.parse(nativeBridge.getUpdateStateJson());
      } catch (_) {}
    }
    return null;
  });
  const weekOffsetRef = useRef(weekOffset);
  weekOffsetRef.current = weekOffset;
  const expectedWeekKeyRef = useRef(`${currentWeek.fromIso}_${currentWeek.toIso}`);
  const lastSyncAtRef = useRef(0);
  const lastWeekSyncAtRef = useRef(0);
  const lastMarksSyncAtRef = useRef(0);
  const tabRefreshTimerRef = useRef(0);
  const manualRefreshRef = useRef(false);
  const lastManualSeqRef = useRef(Number(updateState?.manualCheckSeq || 0));
  const [hwHistory, setHwHistory] = useState({
    requestId: 0,
    subjectId: 0,
    subjectName: '',
    anchorDateIso: '',
    items: [],
    loading: false,
    error: '',
    fromServer: false,
  });
  const hwHistoryReqRef = useRef({ requestId: 0, subjectId: 0, subjectName: '' });
  const eposStateRef = useRef(eposState);
  eposStateRef.current = eposState;
  const lastEposSigRef = useRef(null);
  if (lastEposSigRef.current === null) {
    lastEposSigRef.current = getEposStateSignature(eposState);
  }
  const lastUpdateJsonRef = useRef(null);
  const modalRef = useRef(modal);
  modalRef.current = modal;
  const splashPreviewOpenRef = useRef(splashPreviewOpen);
  splashPreviewOpenRef.current = splashPreviewOpen;
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const uiStyleRef = useRef(uiStyle);
  uiStyleRef.current = uiStyle;
  const updateStateRef = useRef(updateState);
  updateStateRef.current = updateState;
  const notificationsEnabledRef = useRef(notificationsEnabled);
  notificationsEnabledRef.current = notificationsEnabled;
  const jsErrorCountsRef = useRef(new Map());
  const hwFileInputRef = useRef(null);
  const pendingBrowserPickRef = useRef(null);
  const pendingNativePickRef = useRef(null);
  const betaAttachmentSeqRef = useRef(900000);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (tabRefreshTimerRef.current) {
        clearTimeout(tabRefreshTimerRef.current);
        tabRefreshTimerRef.current = 0;
      }
      if (tabExitTimerRef.current) {
        clearTimeout(tabExitTimerRef.current);
        tabExitTimerRef.current = 0;
      }
    };
  }, []);

  const baseDeviceInfo = useMemo(() => {
    if (nativeBridge && typeof nativeBridge.getDeviceDiagnosticsJson === 'function') {
      try {
        const raw = nativeBridge.getDeviceDiagnosticsJson();
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (parsed && typeof parsed === 'object') {
          return parsed;
        }
      } catch (_) {}
    }
    return {
      appVersionName: '1.6.0-v31',
      appVersionCode: 31,
      hotUiVersion: 31,
      reportsEnabled: false,
      uiStyle: 'pixel',
      androidVersion: '',
      sdkInt: 0,
      manufacturer: '',
      brand: '',
      model: 'Веб-браузер',
      abi: '',
      isWebFallback: true,
    };
  }, [nativeBridge]);

  const deviceInfo = useMemo(
    () => ({
      ...baseDeviceInfo,
      appVersionName: baseDeviceInfo.appVersionName || updateState?.currentVersionName || '1.6.0-v31',
      hotUiVersion: Number(updateState?.activeHotUiVersion || baseDeviceInfo.hotUiVersion || 31),
      reportsEnabled: Boolean(baseDeviceInfo.reportsEnabled),
      uiStyle,
    }),
    [baseDeviceInfo, updateState?.currentVersionName, updateState?.activeHotUiVersion, uiStyle]
  );

  const [bugReportState, setBugReportState] = useState({
    submitting: false,
    error: '',
    submittedId: '',
    submittedSeq: 0,
  });

  useEffect(() => {
    persistViewSnap(activeTab, weekOffset);
  }, [activeTab, weekOffset]);

  const hideToast = useCallback(() => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    if (toastCleanupRef.current) {
      clearTimeout(toastCleanupRef.current);
      toastCleanupRef.current = null;
    }
    setToastOpen(false);
    toastCleanupRef.current = setTimeout(() => {
      toastCleanupRef.current = null;
      setToastMsg('');
    }, 260);
  }, []);

  const showToast = useCallback((msg) => {
    const text = msg == null ? '' : String(msg).trim();
    if (!text) return;
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    if (toastCleanupRef.current) {
      clearTimeout(toastCleanupRef.current);
      toastCleanupRef.current = null;
    }
    setToastMsg(text);
    setToastOpen(true);
    toastTimerRef.current = setTimeout(() => {
      toastTimerRef.current = null;
      hideToast();
    }, 2800);
  }, [hideToast]);

  useEffect(() => () => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    if (toastCleanupRef.current) clearTimeout(toastCleanupRef.current);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    window.__eposToast = (msg) => showToast(msg);
    window.__eposApplyLiveData = (envelope) => {
      const now = Date.now();
      const fetchedFrom = String(envelope?.liveData?.fetchedWeekFrom || '').trim();
      const fetchedTo = String(envelope?.liveData?.fetchedWeekTo || '').trim();
      const fetchMode = String(envelope?.liveData?.fetchMode || '').trim();
      const respWeekKey = fetchedFrom && fetchedTo ? `${fetchedFrom}_${fetchedTo}` : '';
      const matchesExpectedWeek = !respWeekKey || respWeekKey === expectedWeekKeyRef.current;

      if (matchesExpectedWeek) {
        setIsSyncing(false);
      }
      lastSyncAtRef.current = now;
      lastMarksSyncAtRef.current = now;
      if (fetchMode !== 'marks_quick' && matchesExpectedWeek) {
        lastWeekSyncAtRef.current = now;
      }
      const wasManual = manualRefreshRef.current;
      if (matchesExpectedWeek) {
        manualRefreshRef.current = false;
      }
      if (!envelope) return;
      const adapted = adaptLiveEposData(envelope);
      const nextSig = getEposStateSignature(adapted);
      if (!nextSig || nextSig !== lastEposSigRef.current) {
        lastEposSigRef.current = nextSig || null;
        startTransition(() => {
          setEposState(adapted);
        });
      }
      const hasCachedSchedule = Object.keys(adapted.lessonsByDate || {}).length > 0;
      if (adapted.networkError && (wasManual || !hasCachedSchedule)) {
        showToast(adapted.networkError);
      }
    };
    window.__eposApplyUpdateState = (payload) => {
      if (!payload) return;
      try {
        const rawJson = typeof payload === 'string' ? payload : JSON.stringify(payload);
        if (rawJson && rawJson === lastUpdateJsonRef.current) return;
        lastUpdateJsonRef.current = rawJson || null;
        const parsed = typeof payload === 'string' ? JSON.parse(payload) : payload;
        setUpdateState(parsed);
        const manualSeq = Number(parsed?.manualCheckSeq || 0);
        if (manualSeq > lastManualSeqRef.current && !parsed?.checking) {
          lastManualSeqRef.current = manualSeq;
          if (!parsed?.apkUpdateAvailable && parsed?.manualFeedback) {
            const suppressProfileUpToDateToast =
              activeTabRef.current === 'profile' && parsed?.lastCheckStatus === 'up_to_date';
            if (!suppressProfileUpToDateToast) {
              showToast(parsed.manualFeedback);
            }
          }
        }
      } catch (_) {}
    };
    window.__eposApplyNotificationState = (rawPayload) => {
      if (!rawPayload) return;
      try {
        const parsed = typeof rawPayload === 'string' ? JSON.parse(rawPayload) : rawPayload;
        if (!parsed || typeof parsed !== 'object') return;
        const normalized = normalizeNotificationState(parsed, notificationsEnabledRef.current);
        setNotificationState(normalized);
        setNotificationsEnabled(Boolean(normalized.enabled));
      } catch (_) {}
    };
    window.__eposApplyHomeworkHistory = (rawPayload) => {
      if (!rawPayload) return;
      try {
        const payload = typeof rawPayload === 'string' ? JSON.parse(rawPayload) : rawPayload;
        if (!payload || typeof payload !== 'object') return;
        const req = hwHistoryReqRef.current;
        if (!req || !req.requestId) return;

        const hasRespSubject = Number(payload.subjectId || 0) > 0 || Boolean(String(payload.subjectName || '').trim());
        if (
          hasRespSubject &&
          !isSameHomeworkSubject(payload.subjectId, payload.subjectName, req.subjectId, req.subjectName)
        ) {
          return;
        }

        const curState = eposStateRef.current;
        const targetLesson = {
          subjectId: Number(payload.subjectId || req.subjectId || 0),
          subject: String(payload.subjectName || req.subjectName || ''),
        };
        const localItems = collectLocalHomeworkHistory(curState, targetLesson);
        const serverItems = Array.isArray(payload.items) ? payload.items : [];
        const merged = mergeHomeworkHistoryItems(localItems, serverItems, curState.lessonsByDate, targetLesson);

        startTransition(() => {
          setHwHistory((prev) => {
            if (prev.requestId !== req.requestId) return prev;
            return {
              ...prev,
              items: merged,
              loading: false,
              fromServer: payload.ok !== false,
              error: payload.ok === false ? String(payload.error || '') : '',
            };
          });
        });
      } catch (_) {
        const reqId = hwHistoryReqRef.current?.requestId;
        if (reqId) {
          setHwHistory((prev) => (prev.requestId === reqId ? { ...prev, loading: false } : prev));
        }
      }
    };
    window.__eposApplyBugReportResult = (raw) => {
      try {
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (parsed && parsed.ok) {
          const reportId = String(parsed.reportId || parsed.id || 'OK').trim() || 'OK';
          setBugReportState((prev) => ({
            submitting: false,
            error: '',
            submittedId: reportId,
            submittedSeq: (prev?.submittedSeq || 0) + 1,
          }));
          setModal((prev) => (prev?.type === 'support' ? null : prev));
          showToast(`Отчёт #${reportId} отправлен анонимно`);
        } else {
          setBugReportState((prev) => ({
            ...prev,
            submitting: false,
            error:
              String(parsed?.message || parsed?.error || 'Не удалось отправить отчёт').trim() ||
              'Не удалось отправить отчёт',
          }));
        }
      } catch (_) {
        setBugReportState((prev) => ({
          ...prev,
          submitting: false,
          error: 'Не удалось обработать ответ сервера',
        }));
      }
    };
    window.__eposHomeworkDraftsPicked = (rawPayload) => {
      if (!rawPayload) return;
      try {
        const payload = typeof rawPayload === 'string' ? JSON.parse(rawPayload) : rawPayload;
        if (!payload || typeof payload !== 'object') return;
        const targetKey = String(
          payload.targetKey || pendingNativePickRef.current?.targetKey || ''
        ).trim();
        if (!targetKey) return;
        const incoming = Array.isArray(payload.drafts) ? payload.drafts : [];
        if (incoming.length === 0) return;
        const matchedHw = findHomeworkByDraftKey(eposStateRef.current, targetKey);
        const existingCount = Array.isArray(matchedHw?.attachmentIds)
          ? matchedHw.attachmentIds.length
          : 0;
        const maxAddable = matchedHw
          ? Math.max(0, MAX_HOMEWORK_ATTACHMENTS - existingCount)
          : (pendingNativePickRef.current?.maxAddable ?? MAX_HOMEWORK_ATTACHMENTS);
        const res = appendDrafts(targetKey, incoming, maxAddable);
        if (res.truncatedCount > 0) {
          showToast('Можно прикрепить максимум 10 файлов к заданию');
        }
      } catch (_) {}
    };
    window.__eposHomeworkUploadProgress = (rawPayload) => {
      if (!rawPayload) return;
      try {
        const payload = typeof rawPayload === 'string' ? JSON.parse(rawPayload) : rawPayload;
        if (!payload || typeof payload !== 'object') return;
        const targetKey = String(payload.targetKey || '').trim();
        if (!targetKey) return;
        setUploadProgress(targetKey, payload);
      } catch (_) {}
    };
    window.__eposHandleBack = () => {
      if (splashPreviewOpenRef.current) {
        setSplashPreviewOpen(false);
        return true;
      }
      if (modalRef.current) {
        setModal(null);
        setBugReportState((prev) => (prev.error ? { ...prev, error: '' } : prev));
        return true;
      }
      const curUpdate = updateStateRef.current;
      if (curUpdate?.apkUpdateAvailable && !curUpdate?.dismissedThisLaunch) {
        const busy = curUpdate.downloadState === 'downloading' || curUpdate.downloadState === 'verifying';
        if (!busy) {
          setUpdateState((prev) => (prev ? { ...prev, dismissedThisLaunch: true } : prev));
          if (nativeBridge && typeof nativeBridge.skipApkUpdate === 'function') {
            try { nativeBridge.skipApkUpdate(); } catch (_) {}
          }
          return true;
        }
      }
      if (activeTabRef.current !== 'diary') {
        switchTabImmediateRef.current?.('diary');
        return true;
      }
      return false;
    };
    return () => {
      delete window.__eposToast;
      delete window.__eposApplyLiveData;
      delete window.__eposApplyUpdateState;
      delete window.__eposApplyNotificationState;
      delete window.__eposApplyHomeworkHistory;
      delete window.__eposApplyBugReportResult;
      delete window.__eposHomeworkDraftsPicked;
      delete window.__eposHomeworkUploadProgress;
      delete window.__eposHandleBack;
    };
  }, [nativeBridge, showToast]);

  const silentRefreshWeek = useCallback((wOffset = weekOffsetRef.current) => {
    if (!nativeBridge) return;
    const w = buildWeekFromOffset(wOffset);
    expectedWeekKeyRef.current = `${w.fromIso}_${w.toIso}`;
    try {
      if (typeof nativeBridge.refreshWeekOnly === 'function') {
        nativeBridge.refreshWeekOnly(w.fromIso, w.toIso);
      } else if (typeof nativeBridge.refreshAllData === 'function') {
        nativeBridge.refreshAllData(w.fromIso, w.toIso);
      }
    } catch (_) {}
  }, [nativeBridge]);

  const silentRefreshMarksQuick = useCallback(() => {
    if (!nativeBridge) return;
    try {
      if (typeof nativeBridge.refreshMarksQuick === 'function') {
        nativeBridge.refreshMarksQuick();
      } else {
        silentRefreshWeek(weekOffsetRef.current);
      }
    } catch (_) {}
  }, [nativeBridge, silentRefreshWeek]);

  const silentRefreshTab = useCallback((tabId, wOffset = weekOffsetRef.current) => {
    if (!nativeBridge) return;
    const w = buildWeekFromOffset(wOffset);
    expectedWeekKeyRef.current = `${w.fromIso}_${w.toIso}`;
    try {
      if (typeof nativeBridge.refreshTabData === 'function') {
        nativeBridge.refreshTabData(String(tabId || 'diary'), w.fromIso, w.toIso);
      } else if (typeof nativeBridge.refreshAllData === 'function') {
        nativeBridge.refreshAllData(w.fromIso, w.toIso);
      }
    } catch (_) {}
  }, [nativeBridge]);

  useEffect(() => {
    if (!nativeBridge) return undefined;
    const intervalId = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        const now = Date.now();
        if (now - lastWeekSyncAtRef.current >= 42000) {
          silentRefreshWeek(weekOffsetRef.current);
        } else {
          silentRefreshMarksQuick();
        }
      }
    }, 15000);
    const onWake = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastWeekSyncAtRef.current > 15000) {
        silentRefreshTab(activeTabRef.current, weekOffsetRef.current);
      } else if (now - lastMarksSyncAtRef.current > 2000) {
        silentRefreshMarksQuick();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onWake);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', onWake);
    }
    return () => {
      clearInterval(intervalId);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onWake);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', onWake);
      }
    };
  }, [nativeBridge, silentRefreshMarksQuick, silentRefreshTab, silentRefreshWeek]);

  const triggerRefresh = useCallback((wOffset = weekOffsetRef.current, weekOnly = false) => {
    if (!nativeBridge) return;
    const w = buildWeekFromOffset(wOffset);
    expectedWeekKeyRef.current = `${w.fromIso}_${w.toIso}`;
    manualRefreshRef.current = true;
    setIsSyncing(true);
    try {
      if (weekOnly && typeof nativeBridge.refreshWeekOnly === 'function') {
        nativeBridge.refreshWeekOnly(w.fromIso, w.toIso);
      } else if (typeof nativeBridge.refreshAllData === 'function') {
        nativeBridge.refreshAllData(w.fromIso, w.toIso);
      } else {
        manualRefreshRef.current = false;
        setIsSyncing(false);
      }
    } catch (_) {
      manualRefreshRef.current = false;
      setIsSyncing(false);
    }
  }, [nativeBridge]);

  const handleRefreshCurrentWeek = useCallback(() => {
    triggerRefresh(weekOffsetRef.current, false);
  }, [triggerRefresh]);

  openMarkNotificationRef.current = (rawPayload) => {
    const seqFallback = ++notifSeqCounterRef.current || Date.now();
    const parsed = parseNotificationTarget(rawPayload, seqFallback);
    if (!parsed) return;

    const targetDate = parsed.dateIso || getTodayIso();
    const targetWeekOffset = computeWeekOffsetForDate(targetDate);
    const nextTarget = {
      ...parsed,
      dateIso: targetDate,
      seq: parsed.seq || seqFallback,
    };

    const prevOffset = weekOffsetRef.current;
    weekOffsetRef.current = targetWeekOffset;
    const targetWeek = buildWeekFromOffset(targetWeekOffset);
    expectedWeekKeyRef.current = `${targetWeek.fromIso}_${targetWeek.toIso}`;
    setModal(null);
    const prevTab = activeTabRef.current;
    const style = uiStyleRef.current;
    if (prevTab !== 'diary') {
      if (tabExitTimerRef.current) {
        clearTimeout(tabExitTimerRef.current);
        tabExitTimerRef.current = 0;
      }
      setMountedTabs((prev) => (prev[`${style}:diary`] ? prev : { ...prev, [`${style}:diary`]: true }));
      setTabTransition({ style, active: 'diary', exiting: prevTab, dir: 'prev' });
      tabExitTimerRef.current = setTimeout(() => {
        tabExitTimerRef.current = 0;
        setTabTransition((prev) => (prev.exiting || prev.dir ? { ...prev, exiting: null, dir: '' } : prev));
      }, 320);
    }
    setNavTab('diary');
    setActiveTab('diary');
    activeTabRef.current = 'diary';
    persistViewSnap('diary', targetWeekOffset);
    setWeekOffset(targetWeekOffset);
    setNotifJumpTarget(nextTarget);

    const dayLessons = lessonsByDateRef.current?.[targetDate] || [];
    const hasCachedDay = dayLessons.length > 0;
    const matchedCached = hasCachedDay ? findLessonMatchForFocusTarget(dayLessons, nextTarget) : null;
    const hasExpectedMark = Boolean(
      !nextTarget.mark ||
        (matchedCached?.lesson?.grades || []).some(
          (g) =>
            String(g?.val ?? '') === nextTarget.mark ||
            String(g?.orig ?? '') === nextTarget.mark ||
            String(g?.original ?? '') === nextTarget.mark
        )
    );
    if (targetWeekOffset !== prevOffset || !hasCachedDay || !hasExpectedMark) {
      triggerRefresh(targetWeekOffset, false);
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    window.__eposOpenMarkNotification = (payload) => {
      openMarkNotificationRef.current?.(payload);
    };
    return () => {
      delete window.__eposOpenMarkNotification;
    };
  }, []);

  const handleChangeTab = useCallback((tabId) => {
    const prevTab = activeTabRef.current;
    const style = uiStyleRef.current;
    if (prevTab === tabId) return;
    const order = navOrderRef.current;
    const prevIdx = order.indexOf(prevTab);
    const currIdx = order.indexOf(tabId);
    const dir = (prevIdx >= 0 && currIdx >= 0 && prevIdx !== currIdx)
      ? (currIdx > prevIdx ? 'next' : 'prev')
      : 'next';

    activeTabRef.current = tabId;
    persistViewSnap(tabId, weekOffsetRef.current);
    if (tabExitTimerRef.current) {
      clearTimeout(tabExitTimerRef.current);
      tabExitTimerRef.current = 0;
    }
    // Single batched update: mount target if needed, crossfade old & new panes, launch droplet.
    setMountedTabs((prev) => (prev[`${style}:${tabId}`] ? prev : { ...prev, [`${style}:${tabId}`]: true }));
    setTabTransition({ style, active: tabId, exiting: prevTab, dir });
    setNavTab(tabId);
    setActiveTab(tabId);
    tabExitTimerRef.current = setTimeout(() => {
      tabExitTimerRef.current = 0;
      setTabTransition((prev) => (prev.exiting || prev.dir ? { ...prev, exiting: null, dir: '' } : prev));
    }, 320);

    if (tabRefreshTimerRef.current) {
      clearTimeout(tabRefreshTimerRef.current);
      tabRefreshTimerRef.current = 0;
    }
    const now = Date.now();
    if (tabId === 'marks' || tabId === 'diary' || tabId === 'attendance' || tabId === 'profile') {
      if (now - lastMarksSyncAtRef.current > 1500 || now - lastWeekSyncAtRef.current > 15000) {
        const targetOffset = weekOffsetRef.current;
        // Defer background sync until after the liquid-glass flight & view crossfade complete
        tabRefreshTimerRef.current = setTimeout(() => {
          tabRefreshTimerRef.current = 0;
          if (!isMountedRef.current || activeTabRef.current !== tabId) return;
          silentRefreshTab(tabId, targetOffset);
        }, 560);
      }
    }
  }, [silentRefreshTab]);

  const switchTabImmediateRef = useRef(handleChangeTab);
  switchTabImmediateRef.current = handleChangeTab;

  const renderDockIcon = useCallback((item, active) => {
    if (uiStyle === 'pixel') return <PixelNavIcon id={item.id} active={active} />;
    const Icon = item.icon;
    return <Icon size={20} active={active} />;
  }, [uiStyle]);

  const handleSelectDay = useCallback(() => {
    const now = Date.now();
    if (now - lastWeekSyncAtRef.current > 20000) {
      silentRefreshWeek(weekOffsetRef.current);
    } else if (now - lastMarksSyncAtRef.current > 2500) {
      silentRefreshMarksQuick();
    }
  }, [silentRefreshMarksQuick, silentRefreshWeek]);

  const handleChangeWeekOffset = useCallback((nextOffset) => {
    weekOffsetRef.current = nextOffset;
    startTransition(() => {
      setWeekOffset(nextOffset);
    });
    triggerRefresh(nextOffset, true);
  }, [triggerRefresh]);

  const handleSelectStyle = (styleId) => {
    if (VALID_STYLES.has(styleId)) {
      if (tabExitTimerRef.current) {
        clearTimeout(tabExitTimerRef.current);
        tabExitTimerRef.current = 0;
      }
      startTransition(() => {
        setMountedTabs((prev) => (prev[`${styleId}:${activeTabRef.current}`] ? prev : { ...prev, [`${styleId}:${activeTabRef.current}`]: true }));
        setTabTransition({ style: styleId, active: activeTabRef.current, exiting: null, dir: '' });
        setUiStyle(styleId);
      });
      try {
        window.localStorage?.setItem('epos_ui_style', styleId);
      } catch (_) {}
      if (nativeBridge && typeof nativeBridge.saveStyle === 'function') {
        try { nativeBridge.saveStyle(styleId); } catch (_) {}
      }
      const names = {
        guofeng: 'Включён стиль «Небесный Восток»',
        pixel: 'Включён стиль «Google Pixel (Material You)»',
      };
      showToast(names[styleId]);
    }
  };

  const handleChangeThemeMode = (mode) => {
    const next = mode === 'dark' || mode === 'light' || mode === 'auto' ? mode : 'auto';
    startTransition(() => {
      setThemeMode(next);
    });
    if (nativeBridge && typeof nativeBridge.saveThemeMode === 'function') {
      try {
        nativeBridge.saveThemeMode(next);
        if (typeof nativeBridge.setSystemBarStyle === 'function') {
          nativeBridge.setSystemBarStyle(uiStyle, activeTab, '');
        }
      } catch (_) {}
    }
    const labels = { auto: 'Тема: Авто (система)', dark: 'Включена тёмная тема', light: 'Включена светлая тема' };
    showToast(labels[next]);
  };

  const handleChangePixelSeed = (seed) => {
    setPixelSeed(seed);
    if (nativeBridge && typeof nativeBridge.savePixelSeed === 'function') {
      try { nativeBridge.savePixelSeed(seed); } catch (_) {}
    }
    showToast('Палитра Material You обновлена');
  };

  const handleToggleNewYearTheme = useCallback((next) => {
    const enabled = Boolean(next);
    setNewYearTheme(enabled);
    saveNewYearThemeEnabled(enabled);
    showToast(enabled ? 'Новогоднее оформление включено' : 'Новогоднее оформление выключено');
  }, [showToast]);

  const handleRequestNotificationPermission = useCallback(() => {
    if (nativeBridge && typeof nativeBridge.requestNotificationPermission === 'function') {
      try {
        nativeBridge.requestNotificationPermission();
      } catch (_) {
        showToast('Не удалось запросить разрешение на уведомления');
      }
    } else {
      showToast('Системные уведомления работают в Android-приложении');
    }
  }, [nativeBridge, showToast]);

  const handleOpenBackgroundPollSettings = useCallback(() => {
    if (nativeBridge && typeof nativeBridge.openBackgroundPollSettings === 'function') {
      try {
        nativeBridge.openBackgroundPollSettings();
      } catch (_) {
        showToast('Откройте настройки батареи Android для ЭПОС');
      }
    } else {
      showToast('Фоновая проверка работает в Android-приложении');
    }
  }, [nativeBridge, showToast]);

  const handleToggleNotifications = (enabled) => {
    const next = Boolean(enabled);
    if (
      next &&
      notificationState?.systemGranted === false &&
      nativeBridge &&
      typeof nativeBridge.requestNotificationPermission === 'function'
    ) {
      try {
        nativeBridge.requestNotificationPermission();
      } catch (_) {
        showToast('Не удалось запросить разрешение на уведомления');
      }
      return;
    }
    setNotificationsEnabled(next);
    setNotificationState((prev) => ({
      ...prev,
      prefEnabled: next,
      enabled: prev.systemGranted !== false && next,
    }));
    if (nativeBridge && typeof nativeBridge.setNotificationsEnabled === 'function') {
      try { nativeBridge.setNotificationsEnabled(next); } catch (_) {}
    }
    showToast(next ? 'Уведомления о новых оценках включены' : 'Уведомления о новых оценках отключены');
  };

  const handleTestNotification = () => {
    if (nativeBridge && typeof nativeBridge.testMarkNotification === 'function') {
      try { nativeBridge.testMarkNotification(); } catch (_) {}
    } else {
      showToast('Системные уведомления работают в Android-приложении');
    }
  };

  const handleChangeGradeScale = (scale) => {
    setGradeScale(scale);
    if (nativeBridge && typeof nativeBridge.saveScale === 'function') {
      try { nativeBridge.saveScale(scale); } catch (_) {}
    }
    showToast('Шкала оценивания обновлена');
  };

  const handleSelectProfile = (studentId) => {
    if (nativeBridge && typeof nativeBridge.selectStudentProfile === 'function') {
      setIsSyncing(true);
      nativeBridge.selectStudentProfile(Number(studentId), currentWeek.fromIso, currentWeek.toIso);
    }
    showToast('Дневник переключён');
  };

  const handleToggleHomeworkDone = useCallback((_dateIso, _lessonId, hw) => {
    if (!hw?.id) return;
    const w = buildWeekFromOffset(weekOffsetRef.current);
    if (nativeBridge && typeof nativeBridge.setHomeworkReady === 'function') {
      nativeBridge.setHomeworkReady(Number(hw.id), !hw.done, w.fromIso, w.toIso);
    }
    showToast(!hw.done ? 'Задание отмечено выполненным' : 'Отметка о выполнении снята');
  }, [nativeBridge, showToast]);

  const handleAddHomeworkComment = useCallback((hw, text) => {
    if (!hw?.homeworkEntryId || !text?.trim()) {
      showToast('Нельзя отправить пустой комментарий');
      return;
    }
    const w = buildWeekFromOffset(weekOffsetRef.current);
    if (nativeBridge && typeof nativeBridge.postHomeworkComment === 'function') {
      nativeBridge.postHomeworkComment(Number(hw.homeworkEntryId), text.trim(), w.fromIso, w.toIso);
      showToast('Отправка комментария...');
    } else {
      showToast('Отправка комментариев доступна в Android-приложении');
    }
  }, [nativeBridge, showToast]);

  const handleAttachHomeworkFile = useCallback((hw) => {
    if (!hw) return;
    const targetKey = getHomeworkDraftKey(hw);
    if (!targetKey) return;
    const existingIds = Array.isArray(hw.attachmentIds) ? hw.attachmentIds : [];
    const maxAddable = Math.max(0, MAX_HOMEWORK_ATTACHMENTS - existingIds.length);
    const stagedCount = getHomeworkDraftSnapshot(targetKey).drafts.length;
    if (stagedCount >= maxAddable) {
      showToast('Можно прикрепить максимум 10 файлов к заданию');
      return;
    }

    if (nativeBridge) {
      pendingNativePickRef.current = { targetKey, maxAddable };
      if (typeof nativeBridge.pickHomeworkDrafts === 'function') {
        nativeBridge.pickHomeworkDrafts(
          targetKey,
          toSafePositiveLong(hw.id),
          toSafePositiveLong(hw.homeworkEntryId),
          toSafePositiveLong(hw.homeworkId),
          JSON.stringify(existingIds),
          stagedCount
        );
      } else if (typeof nativeBridge.pickHomeworkAttachment === 'function') {
        const w = buildWeekFromOffset(weekOffsetRef.current);
        nativeBridge.pickHomeworkAttachment(
          toSafePositiveLong(hw.id),
          toSafePositiveLong(hw.homeworkEntryId),
          toSafePositiveLong(hw.homeworkId),
          JSON.stringify(existingIds),
          hw.comment || '',
          w.fromIso,
          w.toIso
        );
      } else {
        showToast('Загрузка файлов доступна в Android-приложении');
      }
      return;
    }

    pendingBrowserPickRef.current = { targetKey, hw };
    if (hwFileInputRef.current) {
      hwFileInputRef.current.value = '';
      hwFileInputRef.current.click();
    } else {
      showToast('Не удалось открыть выбор файлов');
    }
  }, [nativeBridge, showToast]);

  const handleBrowserFilesSelected = useCallback((e) => {
    const inputEl = e.target;
    const files = Array.from(inputEl?.files || []);
    if (inputEl) inputEl.value = '';
    if (files.length === 0) return;

    let targetHw = pendingBrowserPickRef.current?.hw || null;
    let targetKey = pendingBrowserPickRef.current?.targetKey || '';

    if (!targetKey && modalRef.current?.type === 'lesson' && modalRef.current?.lesson?.homework) {
      targetHw = modalRef.current.lesson.homework;
      targetKey = getHomeworkDraftKey(targetHw);
    }
    if (!targetKey && typeof document !== 'undefined') {
      const expandedEl = document.querySelector('.epos-exp-card.is-expanded[data-lesson-dom-id]');
      const domId = expandedEl?.getAttribute('data-lesson-dom-id');
      if (domId) {
        targetHw = findHomeworkByDomKey(eposStateRef.current, domId);
        targetKey = getHomeworkDraftKey(targetHw);
      }
    }
    if (!targetKey) return;

    const freshHw = findHomeworkByDraftKey(eposStateRef.current, targetKey) || targetHw;
    const existingCount = Array.isArray(freshHw?.attachmentIds) ? freshHw.attachmentIds.length : 0;
    const maxAddable = Math.max(0, MAX_HOMEWORK_ATTACHMENTS - existingCount);
    const currentStaged = getHomeworkDraftSnapshot(targetKey).drafts.length;
    const freeSlots = Math.max(0, maxAddable - currentStaged);

    const validFiles = [];
    for (const file of files) {
      if (!file) continue;
      if (file.size <= 0) {
        showToast(`Файл «${file.name || 'без имени'}» пустой`);
        continue;
      }
      if (file.size > MAX_HOMEWORK_FILE_BYTES) {
        showToast(`Файл «${file.name || 'без имени'}» превышает 15 МБ`);
        continue;
      }
      validFiles.push(file);
    }
    if (validFiles.length === 0) return;

    if (freeSlots <= 0) {
      showToast('Можно прикрепить максимум 10 файлов к заданию');
      return;
    }

    const truncatedBySlots = validFiles.length > freeSlots;
    const acceptedFiles = validFiles.slice(0, freeSlots);
    const draftItems = acceptedFiles.map((file) => {
      const mime = file.type || guessMimeFromName(file.name);
      const isImage =
        mime.toLowerCase().startsWith('image/') ||
        /\.(png|jpe?g|webp|gif|bmp|heic)$/i.test(file.name || '');
      const previewUrl =
        isImage && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
          ? URL.createObjectURL(file)
          : '';
      return {
        name: file.name || 'Файл',
        mime,
        sizeBytes: file.size,
        isImage,
        previewUrl,
        fileObj: file,
      };
    });

    const res = appendDrafts(targetKey, draftItems, maxAddable);
    if (truncatedBySlots || res.truncatedCount > 0) {
      showToast('Можно прикрепить максимум 10 файлов к заданию');
    }
  }, [showToast]);

  const handleRemoveHomeworkDraft = useCallback((targetKey, draftId) => {
    removeDraft(targetKey, draftId);
    if (nativeBridge && typeof nativeBridge.discardHomeworkDraft === 'function') {
      try {
        nativeBridge.discardHomeworkDraft(String(draftId));
      } catch (_) {}
    }
  }, [nativeBridge]);

  const handleSubmitHomeworkDrafts = useCallback(async (hw, finalComment) => {
    const targetKey = getHomeworkDraftKey(hw);
    if (!targetKey) return;
    const snap = getHomeworkDraftSnapshot(targetKey);
    if (snap.uploading || snap.drafts.length === 0) return;

    const draftsToSend = [...snap.drafts];
    const draftIds = draftsToSend.map((d) => d.draftId);
    const commentToSend = String(finalComment ?? '');

    if (nativeBridge) {
      if (typeof nativeBridge.submitHomeworkDrafts === 'function') {
        const w = buildWeekFromOffset(weekOffsetRef.current);
        setUploadProgress(targetKey, {
          state: 'uploading',
          uploadedCount: 0,
          totalCount: draftIds.length,
          progressText: `Загрузка 1/${draftIds.length}...`,
        });
        try {
          nativeBridge.submitHomeworkDrafts(
            targetKey,
            toSafePositiveLong(hw.id),
            toSafePositiveLong(hw.homeworkEntryId),
            toSafePositiveLong(hw.homeworkId),
            JSON.stringify(hw.attachmentIds || []),
            commentToSend,
            JSON.stringify(draftIds),
            w.fromIso,
            w.toIso
          );
        } catch (_) {
          setUploadProgress(targetKey, {
            state: 'error',
            message: 'Не удалось передать файлы в приложение',
          });
        }
      } else {
        showToast('Обновите приложение для отправки файлов');
        setUploadProgress(targetKey, {
          state: 'error',
          message: 'Обновите приложение для отправки файлов',
        });
      }
      return;
    }

    // Browser beta local multi-step upload simulation
    const total = draftsToSend.length;
    for (let i = 0; i < total; i += 1) {
      if (!isMountedRef.current) return;
      setUploadProgress(targetKey, {
        state: 'uploading',
        uploadedCount: i + 1,
        totalCount: total,
        progressText: `Загрузка ${i + 1}/${total}...`,
        currentFileName: draftsToSend[i].name,
      });
      await new Promise((resolve) => setTimeout(resolve, 240));
    }
    if (!isMountedRef.current) return;

    const uploadedRecords = draftsToSend.map((d) => {
      betaAttachmentSeqRef.current += 1;
      return {
        id: betaAttachmentSeqRef.current,
        name: d.name,
        url: '',
        isExternal: false,
      };
    });

    setEposState((prev) => {
      const nextByDate = {};
      let changed = false;
      Object.entries(prev.lessonsByDate || {}).forEach(([iso, dayLessons]) => {
        if (!Array.isArray(dayLessons)) {
          nextByDate[iso] = dayLessons;
          return;
        }
        let dayChanged = false;
        const nextDay = dayLessons.map((lesson) => {
          if (!lesson?.homework || getHomeworkDraftKey(lesson.homework) !== targetKey) {
            return lesson;
          }
          dayChanged = true;
          const prevHw = lesson.homework;
          const nextIds = Array.from(
            new Set([
              ...(Array.isArray(prevHw.attachmentIds) ? prevHw.attachmentIds : []),
              ...uploadedRecords.map((r) => r.id),
            ])
          );
          const nextAtts = [...(Array.isArray(prevHw.attachments) ? prevHw.attachments : [])];
          const seen = new Set(nextAtts.map((a) => `${a?.id ?? ''}:${a?.name ?? ''}`));
          uploadedRecords.forEach((rec) => {
            const sig = `${rec.id}:${rec.name}`;
            if (!seen.has(sig)) {
              nextAtts.push(rec);
              seen.add(sig);
            }
          });
          return {
            ...lesson,
            homework: {
              ...prevHw,
              comment: commentToSend,
              attachmentIds: nextIds,
              attachments: nextAtts,
            },
          };
        });
        if (dayChanged) changed = true;
        nextByDate[iso] = dayChanged ? nextDay : dayLessons;
      });
      if (!changed) return prev;
      return {
        ...prev,
        lessonsByDate: nextByDate,
      };
    });

    clearDrafts(targetKey);
    showToast(
      total === 1
        ? `Файл «${draftsToSend[0].name}» прикреплён`
        : `Файлы (${total}) прикреплены`
    );
  }, [nativeBridge, showToast]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    window.__eposHwDraftActions = {
      pickFiles: handleAttachHomeworkFile,
      removeDraft: handleRemoveHomeworkDraft,
      submitDrafts: handleSubmitHomeworkDrafts,
    };
    return () => {
      delete window.__eposHwDraftActions;
    };
  }, [handleAttachHomeworkFile, handleRemoveHomeworkDraft, handleSubmitHomeworkDrafts]);

  const handleOpenHomeworkHistory = useCallback((lesson, dayOrIso) => {
    if (!lesson) return;
    const dayIso = typeof dayOrIso === 'string' ? dayOrIso : (dayOrIso?.iso || getTodayIso());
    const subjectId = Number(lesson.subjectId || lesson.homework?.subjectId || 0);
    const subjectName = String(lesson.subject || lesson.homework?.subjectName || '').trim();
    const requestId = (hwHistoryReqRef.current.requestId || 0) + 1;
    hwHistoryReqRef.current = { requestId, subjectId, subjectName };

    const curState = eposStateRef.current;
    const localItems = collectLocalHomeworkHistory(curState, lesson);
    const mergedLocal = mergeHomeworkHistoryItems(localItems, [], curState.lessonsByDate, lesson);
    const canFetchRemote = Boolean(nativeBridge && typeof nativeBridge.fetchHomeworkHistory === 'function');

    setHwHistory({
      requestId,
      subjectId,
      subjectName,
      anchorDateIso: dayIso,
      items: mergedLocal,
      loading: canFetchRemote,
      error: '',
      fromServer: false,
    });
    setModal({
      type: 'homeworkHistory',
      lesson,
      dayIso,
    });

    if (canFetchRemote) {
      try {
        nativeBridge.fetchHomeworkHistory(subjectId, subjectName, dayIso || getTodayIso());
      } catch (_) {
        setHwHistory((prev) =>
          prev.requestId === requestId
            ? { ...prev, loading: false, error: 'Не удалось запросить историю с сервера' }
            : prev
        );
      }
    }
  }, [nativeBridge]);

  const handleSignAwareJournal = useCallback((weekFrom, weekTo) => {
    setParentSignedDates((prev) => ({ ...prev, [weekFrom]: true }));
    if (nativeBridge && typeof nativeBridge.signAwareJournal === 'function') {
      nativeBridge.signAwareJournal(weekFrom, weekTo, Number(eposStateRef.current.activeProfile.studentProfileId || 0));
    }
    showToast('Дневник отмечен как просмотренный');
  }, [nativeBridge, showToast]);

  const handleSaveAbsence = (dateIso, reasonId, description) => {
    if (nativeBridge && typeof nativeBridge.createAbsenceNotification === 'function') {
      nativeBridge.createAbsenceNotification(
        dateIso,
        Number(eposState.activeProfile.studentProfileId || 0),
        Number(reasonId || 1),
        description || '',
        currentWeek.fromIso,
        currentWeek.toIso
      );
    }
    showToast('Уведомление об отсутствии отправлено');
  };

  const handleDeleteAbsence = (notifId) => {
    if (nativeBridge && typeof nativeBridge.deleteAbsenceNotification === 'function') {
      nativeBridge.deleteAbsenceNotification(Number(notifId), currentWeek.fromIso, currentWeek.toIso);
    }
    showToast('Уведомление удалено');
  };

  const handleOpenUrl = useCallback((url) => {
    if (!url) return;
    if (nativeBridge && typeof nativeBridge.openUrl === 'function') {
      nativeBridge.openUrl(url);
    } else {
      window.open(url, '_blank');
    }
  }, [nativeBridge]);

  const handleDownloadAttachment = useCallback((file) => {
    const url = typeof file === 'string' ? file : file?.url;
    const fileName = typeof file === 'string' ? '' : file?.name || '';
    if (!url) {
      showToast('Ссылка на файл отсутствует');
      return;
    }
    if (file?.isExternal) {
      handleOpenUrl(url);
      return;
    }
    if (nativeBridge && typeof nativeBridge.downloadAttachment === 'function') {
      try {
        nativeBridge.downloadAttachment(url, fileName);
      } catch (_) {
        handleOpenUrl(url);
      }
    } else {
      handleOpenUrl(url);
    }
  }, [nativeBridge, handleOpenUrl, showToast]);

  const handleDiaryGradeToast = useCallback((subj, g) => {
    showToast(`${subj}: «${g.val}» (${g.form}, вес ×${g.weight})`);
  }, [showToast]);

  const handleMarksGradeToast = useCallback((subj, g) => {
    showToast(`${subj}: «${g.val}» от ${g.date} (${g.form})`);
  }, [showToast]);

  const handleCheckUpdates = () => {
    if (nativeBridge && typeof nativeBridge.checkUpdatesManual === 'function') {
      try {
        nativeBridge.checkUpdatesManual();
      } catch (_) {
        showToast('Не удалось запустить проверку обновлений');
      }
    } else if (nativeBridge && typeof nativeBridge.checkUpdates === 'function') {
      try {
        nativeBridge.checkUpdates();
      } catch (_) {}
    } else {
      showToast('Проверка обновлений работает в Android-приложении');
    }
  };

  const handleResetBugReportError = useCallback(() => {
    setBugReportState((prev) => (prev.error ? { ...prev, error: '' } : prev));
  }, []);

  const handleSubmitBugReport = useCallback(
    (reportPayload) => {
      if (!nativeBridge || typeof nativeBridge.submitBugReport !== 'function') {
        setBugReportState((prev) => ({
          ...prev,
          submitting: false,
          error: 'Отправка отчётов работает в Android-приложении',
        }));
        return;
      }
      setBugReportState((prev) => ({
        ...prev,
        submitting: true,
        error: '',
      }));
      try {
        nativeBridge.submitBugReport(
          JSON.stringify({
            ...(reportPayload && typeof reportPayload === 'object' ? reportPayload : {}),
            uiStyle,
            activeTab,
          })
        );
      } catch (_) {
        setBugReportState((prev) => ({
          ...prev,
          submitting: false,
          error: 'Не удалось передать отчёт в приложение',
        }));
      }
    },
    [nativeBridge, uiStyle, activeTab]
  );

  const handleLogout = () => {
    if (nativeBridge && typeof nativeBridge.logout === 'function') {
      nativeBridge.logout();
    } else {
      showToast('Выход доступен в Android-приложении');
    }
  };

  const activeProfile = eposState.activeProfile;
  const isTeacher = activeProfile.role === 'teacher';
  const unreadNewsCount = eposState.news.filter((n) => n.unread).length;
  const unreadChatsCount = eposState.chats.reduce((s, c) => s + (c.unread || 0), 0);
  const totalUnread = unreadNewsCount + unreadChatsCount;

  const navItems = useMemo(
    () =>
      isTeacher
        ? [
            { id: 'diary', label: 'Расписание', icon: IconDiary },
            { id: 'journal', label: 'Журнал', icon: IconJournal },
            { id: 'library', label: 'Библиотека', icon: IconLibrary },
            { id: 'profile', label: 'Профиль', icon: IconUser },
          ]
        : [
            { id: 'diary', label: 'Дневник', icon: IconDiary },
            { id: 'marks', label: 'Оценки', icon: IconMarks },
            { id: 'attendance', label: 'Календарь', icon: IconCalendar },
            { id: 'library', label: 'Библиотека', icon: IconLibrary },
            { id: 'profile', label: 'Профиль', icon: IconUser },
          ],
    [isTeacher]
  );

  const pageTitleMap = {
    diary: 'Дневник',
    marks: 'Успеваемость',
    attendance: 'Календарь',
    library: 'Библиотека',
    profile: 'Профиль',
    journal: 'Журнал',
  };

  useEffect(() => {
    if (typeof document === 'undefined' || !nativeBridge) return;
    try {
      const rootStyle = document.documentElement.style;
      if (typeof nativeBridge.getSafeTopDp === 'function') {
        rootStyle.setProperty('--safe-top', `${nativeBridge.getSafeTopDp()}px`);
      }
      if (typeof nativeBridge.getSafeBottomDp === 'function') {
        rootStyle.setProperty('--safe-bottom', `${nativeBridge.getSafeBottomDp()}px`);
      }
    } catch (_) {}
  }, [nativeBridge]);

  useEffect(() => {
    let cleanupReady = null;
    if (nativeBridge && typeof nativeBridge.setActiveWeekRange === 'function') {
      try {
        const w = buildWeekFromOffset(weekOffsetRef.current);
        expectedWeekKeyRef.current = `${w.fromIso}_${w.toIso}`;
        nativeBridge.setActiveWeekRange(w.fromIso, w.toIso);
      } catch (_) {}
    }
    if (nativeBridge && typeof nativeBridge.onWebAppReady === 'function') {
      let cancelled = false;
      let fired = false;
      let timeoutId = 0;
      let raf1 = 0;
      let raf2 = 0;
      const fireReady = () => {
        if (cancelled || fired) return;
        fired = true;
        if (timeoutId) {
          clearTimeout(timeoutId);
          timeoutId = 0;
        }
        try { nativeBridge.onWebAppReady(); } catch (_) {}
      };
      const scheduleDoubleRaf = () => {
        if (cancelled || fired) return;
        if (typeof requestAnimationFrame !== 'function') {
          fireReady();
          return;
        }
        raf1 = requestAnimationFrame(() => {
          raf2 = requestAnimationFrame(fireReady);
        });
      };
      const fontsReady = typeof document !== 'undefined' ? document.fonts?.ready : null;
      if (fontsReady && typeof fontsReady.then === 'function') {
        timeoutId = setTimeout(scheduleDoubleRaf, 350);
        fontsReady.then(scheduleDoubleRaf).catch(scheduleDoubleRaf);
      } else {
        scheduleDoubleRaf();
      }
      cleanupReady = () => {
        cancelled = true;
        if (timeoutId) clearTimeout(timeoutId);
        if (raf1 && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf1);
        if (raf2 && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf2);
      };
    }
    if (nativeBridge && typeof nativeBridge.consumePendingNotificationTarget === 'function') {
      try {
        const pending = nativeBridge.consumePendingNotificationTarget();
        if (pending) {
          openMarkNotificationRef.current?.(pending);
        }
      } catch (_) {}
    }
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onMq = (e) => {
      if (nativeBridge && typeof nativeBridge.getSystemDarkMode === 'function') {
        setSystemDark(Boolean(nativeBridge.getSystemDarkMode()));
      } else {
        setSystemDark(Boolean(e.matches));
      }
    };
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onMq);
      return () => {
        cleanupReady?.();
        mq.removeEventListener('change', onMq);
      };
    }
    return () => { cleanupReady?.(); };
  }, [nativeBridge]);

  useEffect(() => {
    if (!nativeBridge || typeof nativeBridge.setSystemBarStyle !== 'function') return;
    try {
      nativeBridge.setSystemBarStyle(uiStyle, activeTabRef.current, '');
    } catch (_) {}
  }, [nativeBridge, uiStyle, themeMode, systemDark]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const reportJsError = (rawTitle, rawDescription, rawStack) => {
      const title = String(rawTitle || '').trim().slice(0, 180) || 'JS Error';
      const description = String(rawDescription || '').trim().slice(0, 4000);
      const stacktrace = String(rawStack || '').trim().slice(0, 10000);
      if (/resizeobserver loop/i.test(title) || /resizeobserver loop/i.test(description)) {
        return;
      }
      const dedupeKey = `${title}|${stacktrace.slice(0, 300) || description.slice(0, 200)}`;
      const counts = jsErrorCountsRef.current;
      const prevCount = counts.get(dedupeKey) || 0;
      if (prevCount >= 2) return;
      if (counts.size >= 100 && !counts.has(dedupeKey)) {
        counts.clear();
      }
      counts.set(dedupeKey, prevCount + 1);
      if (!nativeBridge || typeof nativeBridge.reportClientError !== 'function') return;
      try {
        nativeBridge.reportClientError(
          JSON.stringify({
            title,
            description: description || title,
            stacktrace,
            uiStyle: uiStyleRef.current,
            activeTab: activeTabRef.current,
          })
        );
      } catch (_) {}
    };

    const handleWindowError = (event) => {
      const err = event?.error;
      const msg = String(event?.message || err?.message || '').trim();
      const errName = String(err?.name || 'Error').trim();
      const loc = event?.filename
        ? `${event.filename}:${event.lineno || 0}:${event.colno || 0}`
        : '';
      const title = msg
        ? errName && !msg.toLowerCase().startsWith(errName.toLowerCase())
          ? `${errName}: ${msg}`
          : msg
        : 'Uncaught JS Error';
      const description = [msg || title, loc ? `at ${loc}` : ''].filter(Boolean).join('\n');
      const stacktrace = err?.stack || loc || '';
      reportJsError(title, description, stacktrace);
    };

    const handleUnhandledRejection = (event) => {
      const reason = event?.reason;
      if (reason && typeof reason === 'object' && ('message' in reason || 'stack' in reason)) {
        const errName = String(reason.name || 'UnhandledRejection').trim();
        const msg = String(reason.message || '').trim();
        const title = msg
          ? msg.toLowerCase().startsWith(errName.toLowerCase())
            ? msg
            : `${errName}: ${msg}`
          : errName;
        reportJsError(title, msg || title, reason.stack || '');
        return;
      }
      let msg = '';
      if (typeof reason === 'string') {
        msg = reason;
      } else {
        try {
          msg = JSON.stringify(reason);
        } catch (_) {
          msg = String(reason ?? 'Unhandled promise rejection');
        }
      }
      const clean = String(msg || 'Unhandled promise rejection').trim();
      reportJsError(`UnhandledRejection: ${clean}`, clean, '');
    };

    window.addEventListener('error', handleWindowError);
    window.addEventListener('unhandledrejection', handleUnhandledRejection);
    return () => {
      window.removeEventListener('error', handleWindowError);
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
    };
  }, [nativeBridge]);

  const resolvedIsLight = uiStyle === 'pixel'
    && (themeMode === 'light' || (themeMode === 'auto' && !systemDark));

  const stageClass = [
    uiStyle === 'guofeng' ? 'stage-guofeng' : 'stage-pixel',
    resolvedIsLight ? 'is-light' : '',
    isAndroidApp ? 'android-app' : '',
  ].filter(Boolean).join(' ');

  const deviceThemeClass = uiStyle === 'pixel' ? 'theme-pixel' : 'theme-guofeng';

  navOrderRef.current = navItems.map((it) => it.id);

  // Idle pre-warming AFTER cold-launch splash finishes so even the very first tap
  // to Profile / Marks / Calendar / Library is instantaneous with 0ms mount hitch.
  useEffect(() => {
    const styleKey = uiStyle;
    const order = ['profile', 'marks', 'attendance', 'library'];
    let cancelled = false;
    let stepTimer = 0;
    let idleId = 0;
    const hasRic = typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function';
    const clearTimers = () => {
      if (stepTimer) { clearTimeout(stepTimer); stepTimer = 0; }
      if (idleId && typeof window !== 'undefined' && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId);
        idleId = 0;
      }
    };
    let idx = 0;
    const pump = () => {
      if (cancelled || uiStyleRef.current !== styleKey) return;
      if (idx >= order.length) return;
      const candidate = order[idx++];
      const key = `${styleKey}:${candidate}`;
      startTransition(() => {
        setMountedTabs((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
      });
      if (idx < order.length) {
        stepTimer = setTimeout(() => {
          stepTimer = 0;
          if (cancelled) return;
          if (hasRic) {
            idleId = window.requestIdleCallback(() => { idleId = 0; pump(); }, { timeout: 500 });
          } else {
            pump();
          }
        }, 360);
      }
    };
    stepTimer = setTimeout(() => {
      stepTimer = 0;
      if (cancelled) return;
      if (hasRic) {
        idleId = window.requestIdleCallback(() => { idleId = 0; pump(); }, { timeout: 600 });
      } else {
        pump();
      }
    }, 1900);
    return () => {
      cancelled = true;
      clearTimers();
    };
  }, [uiStyle]);

  const paneClass = (styleKey, tabId) => {
    const base = `epos-tab-pane ${styleKey === 'pixel' ? 'px-scroll' : 'gf-scroll'}`;
    const isSameStyle = tabTransition.style === styleKey;
    if (activeTab === tabId) {
      if (isSameStyle && tabTransition.active === tabId && tabTransition.dir) {
        return `${base} is-active is-entering-${tabTransition.dir}`;
      }
      return `${base} is-active`;
    }
    if (isSameStyle && tabTransition.exiting === tabId && tabTransition.dir) {
      return `${base} is-exiting-${tabTransition.dir}`;
    }
    return base;
  };

  const handleOpenModalType = useCallback((type) => {
    setModal({ type });
  }, []);

  const handleOpenSplashPreview = useCallback(() => {
    setSplashPreviewOpen(true);
  }, []);

  const handleOpenProfile = useCallback(() => {
    handleChangeTab('profile');
  }, [handleChangeTab]);

  const handleOpenNotifications = useCallback(() => {
    setModal({ type: 'notifications' });
  }, []);

  const nowMinutes = useNowMinutes(15000);
  const todayIso = getTodayIso();
  const todayLessons = eposState.lessonsByDate[todayIso] || EMPTY_LESSONS;
  const todayLiveState = useMemo(
    () => computeScheduleLiveState(todayLessons, nowMinutes, true, Boolean(activeProfile?.isSpo)),
    [todayLessons, nowMinutes, activeProfile?.isSpo]
  );

  const resolvedModal = useMemo(() => {
    if (!modal || modal.type !== 'lesson' || !modal.lesson) return modal;
    const iso = modal.dayMeta?.iso;
    const dayList = (iso && eposState.lessonsByDate?.[iso]) || [];
    const freshLesson = dayList.find((l) => l.id === modal.lesson.id);
    return freshLesson ? { ...modal, lesson: freshLesson } : modal;
  }, [modal, eposState.lessonsByDate]);

  return (
    <div className={`preview-stage ${stageClass}`}>
      <div
        className={`app-device ${deviceThemeClass} ${resolvedIsLight ? 'is-light' : ''} ${uiStyle === 'guofeng' && newYearTheme ? 'is-ny-guofeng' : ''}`.trim()}
        data-px-seed={uiStyle === 'pixel' ? pixelSeed : undefined}
      >
        {/* Rich animated temple backdrop + particle canvas in Guofeng mode */}
        {uiStyle === 'guofeng' && (
          <>
            <GuofengBackdrop />
            <GuofengLiveCanvas newYearTheme={newYearTheme} />
          </>
        )}

        {/* Top Bar */}
        {uiStyle === 'pixel' ? (
          <PixelHeaderBar
            pageTitle={pageTitleMap[activeTab]}
            activeProfile={activeProfile}
            currentLesson={todayLiveState.currentLesson}
            liveState={todayLiveState}
            isSyncing={isSyncing}
            totalUnread={totalUnread}
            onOpenNotifications={handleOpenNotifications}
            onOpenProfile={handleOpenProfile}
          />
        ) : (
          <header className="gf-topbar">
            <GuofengPailouRoofCrest />
            <GuofengLanternPendant side="left" />
            <GuofengLanternPendant side="right" />
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, position: 'relative', zIndex: 5 }}>
              <button onClick={handleOpenProfile} className="gf-oct-logo" aria-label="Профиль">
                <img src="/icon-guofeng.png" alt="Небесный Восток" />
              </button>
              <div>
                <div key={pageTitleMap[activeTab]} className="gf-header-title epos-title-in">{pageTitleMap[activeTab]}</div>
                <span className="gf-jade-pill">❖ НЕБЕСНЫЙ ВОСТОК</span>
              </div>
            </div>
            <button
              className="gf-seal-icon-btn"
              onClick={handleOpenNotifications}
              style={{ position: 'relative', zIndex: 5 }}
              aria-label="Уведомления"
            >
              <IconBell size={17} />
              {totalUnread > 0 && <span className="gf-badge-seal">{totalUnread}</span>}
            </button>
          </header>
        )}

        {/* Native-grade stacked scroll viewports: zero display:none teardown, zero scroll jump, smooth crossfade */}
        <main className="epos-tab-stage">
          {uiStyle === 'pixel' ? (
            <>
              {(mountedTabs['pixel:diary'] || activeTab === 'diary') && (
                <div
                  key="px-diary"
                  role="tabpanel"
                  aria-hidden={activeTab !== 'diary' || undefined}
                  className={paneClass('pixel', 'diary')}
                >
                  <PixelDiaryView
                    weeks={weeks}
                    weekOffset={weekOffset}
                    onChangeWeekOffset={handleChangeWeekOffset}
                    onSelectDay={handleSelectDay}
                    networkError={eposState.networkError}
                    lessonsByDate={eposState.lessonsByDate}
                    gradeScale={gradeScale}
                    onToggleHomeworkDone={handleToggleHomeworkDone}
                    onAddHomeworkComment={handleAddHomeworkComment}
                    onAttachHomeworkFile={handleAttachHomeworkFile}
                    onDownloadAttachment={handleDownloadAttachment}
                    onOpenHomeworkHistory={handleOpenHomeworkHistory}
                    onOpenUrl={handleOpenUrl}
                    onOpenGradeToast={handleDiaryGradeToast}
                    parentSignedDates={parentSignedDates}
                    onSignAwareJournal={handleSignAwareJournal}
                    isSyncing={isSyncing}
                    onRefresh={handleRefreshCurrentWeek}
                    isSpo={Boolean(activeProfile?.isSpo)}
                    nowMinutes={nowMinutes}
                    focusTarget={notifJumpTarget}
                    onClearFocusTarget={clearNotifJumpTarget}
                    newYearTheme={newYearTheme}
                    isTabActive={activeTab === 'diary'}
                  />
                </div>
              )}
              {(mountedTabs['pixel:marks'] || activeTab === 'marks') && (
                <div
                  key="px-marks"
                  role="tabpanel"
                  aria-hidden={activeTab !== 'marks' || undefined}
                  className={paneClass('pixel', 'marks')}
                >
                  <PixelMarksView
                    marksByPeriod={eposState.marksByPeriod}
                    finalMarks={eposState.finalMarks}
                    gradeScale={gradeScale}
                    onOpenGradeToast={handleMarksGradeToast}
                  />
                </div>
              )}
              {(mountedTabs['pixel:attendance'] || activeTab === 'attendance') && (
                <div
                  key="px-attendance"
                  role="tabpanel"
                  aria-hidden={activeTab !== 'attendance' || undefined}
                  className={paneClass('pixel', 'attendance')}
                >
                  <PixelCalendarView
                    attendanceDays={eposState.attendanceDays}
                    attendanceReasons={eposState.attendanceReasons}
                    onSaveAbsence={handleSaveAbsence}
                    onDeleteAbsence={handleDeleteAbsence}
                  />
                </div>
              )}
              {(mountedTabs['pixel:library'] || activeTab === 'library') && (
                <div
                  key="px-library"
                  role="tabpanel"
                  aria-hidden={activeTab !== 'library' || undefined}
                  className={paneClass('pixel', 'library')}
                >
                  <PixelLibraryView onOpenPortal={handleOpenUrl} />
                </div>
              )}
              {(mountedTabs['pixel:journal'] || activeTab === 'journal') && (
                <div
                  key="px-journal"
                  role="tabpanel"
                  aria-hidden={activeTab !== 'journal' || undefined}
                  className={paneClass('pixel', 'journal')}
                >
                  <PixelJournalView onShowToast={showToast} />
                </div>
              )}
              {(mountedTabs['pixel:profile'] || activeTab === 'profile') && (
                <div
                  key="px-profile"
                  role="tabpanel"
                  aria-hidden={activeTab !== 'profile' || undefined}
                  className={paneClass('pixel', 'profile')}
                >
                  <PixelProfileView
                    activeProfile={activeProfile}
                    profiles={eposState.profiles}
                    onSelectProfile={handleSelectProfile}
                    gradeScale={gradeScale}
                    onChangeGradeScale={handleChangeGradeScale}
                    onSelectStyle={handleSelectStyle}
                    themeMode={themeMode}
                    onChangeThemeMode={handleChangeThemeMode}
                    pixelSeed={pixelSeed}
                    onChangePixelSeed={handleChangePixelSeed}
                    notificationsEnabled={notificationsEnabled}
                    notificationState={notificationState}
                    onToggleNotifications={handleToggleNotifications}
                    onRequestNotificationPermission={handleRequestNotificationPermission}
                    onOpenBackgroundPollSettings={handleOpenBackgroundPollSettings}
                    onTestNotification={handleTestNotification}
                    onOpenModal={handleOpenModalType}
                    unreadNewsCount={unreadNewsCount}
                    unreadChatsCount={unreadChatsCount}
                    updateState={updateState}
                    onCheckUpdates={handleCheckUpdates}
                    onLogout={handleLogout}
                    onOpenUrl={handleOpenUrl}
                    newYearTheme={newYearTheme}
                    onToggleNewYearTheme={handleToggleNewYearTheme}
                    onOpenSplashPreview={isBrowserBetaPreview ? handleOpenSplashPreview : null}
                    reportsEnabled={Boolean(deviceInfo?.reportsEnabled)}
                  />
                </div>
              )}
            </>
          ) : (
            <>
              {(mountedTabs['guofeng:diary'] || activeTab === 'diary') && (
                <div
                  key="gf-diary"
                  role="tabpanel"
                  aria-hidden={activeTab !== 'diary' || undefined}
                  className={paneClass('guofeng', 'diary')}
                >
                  <GuofengDiaryView
                    weeks={weeks}
                    weekOffset={weekOffset}
                    onChangeWeekOffset={handleChangeWeekOffset}
                    onSelectDay={handleSelectDay}
                    networkError={eposState.networkError}
                    lessonsByDate={eposState.lessonsByDate}
                    gradeScale={gradeScale}
                    onToggleHomeworkDone={handleToggleHomeworkDone}
                    onAddHomeworkComment={handleAddHomeworkComment}
                    onAttachHomeworkFile={handleAttachHomeworkFile}
                    onDownloadAttachment={handleDownloadAttachment}
                    onOpenHomeworkHistory={handleOpenHomeworkHistory}
                    onOpenUrl={handleOpenUrl}
                    onOpenGradeToast={handleDiaryGradeToast}
                    parentSignedDates={parentSignedDates}
                    onSignAwareJournal={handleSignAwareJournal}
                    isSyncing={isSyncing}
                    onRefresh={handleRefreshCurrentWeek}
                    isSpo={Boolean(activeProfile?.isSpo)}
                    nowMinutes={nowMinutes}
                    focusTarget={notifJumpTarget}
                    onClearFocusTarget={clearNotifJumpTarget}
                    newYearTheme={newYearTheme}
                    isTabActive={activeTab === 'diary'}
                  />
                </div>
              )}
              {(mountedTabs['guofeng:marks'] || activeTab === 'marks') && (
                <div
                  key="gf-marks"
                  role="tabpanel"
                  aria-hidden={activeTab !== 'marks' || undefined}
                  className={paneClass('guofeng', 'marks')}
                >
                  <GuofengMarksView
                    marksByPeriod={eposState.marksByPeriod}
                    finalMarks={eposState.finalMarks}
                    gradeScale={gradeScale}
                    onOpenGradeToast={handleMarksGradeToast}
                  />
                </div>
              )}
              {(mountedTabs['guofeng:attendance'] || activeTab === 'attendance') && (
                <div
                  key="gf-attendance"
                  role="tabpanel"
                  aria-hidden={activeTab !== 'attendance' || undefined}
                  className={paneClass('guofeng', 'attendance')}
                >
                  <GuofengCalendarView
                    attendanceDays={eposState.attendanceDays}
                    attendanceReasons={eposState.attendanceReasons}
                    onSaveAbsence={handleSaveAbsence}
                    onDeleteAbsence={handleDeleteAbsence}
                  />
                </div>
              )}
              {(mountedTabs['guofeng:library'] || activeTab === 'library') && (
                <div
                  key="gf-library"
                  role="tabpanel"
                  aria-hidden={activeTab !== 'library' || undefined}
                  className={paneClass('guofeng', 'library')}
                >
                  <GuofengLibraryView onOpenPortal={handleOpenUrl} />
                </div>
              )}
              {(mountedTabs['guofeng:journal'] || activeTab === 'journal') && (
                <div
                  key="gf-journal"
                  role="tabpanel"
                  aria-hidden={activeTab !== 'journal' || undefined}
                  className={paneClass('guofeng', 'journal')}
                >
                  <GuofengJournalView onShowToast={showToast} />
                </div>
              )}
              {(mountedTabs['guofeng:profile'] || activeTab === 'profile') && (
                <div
                  key="gf-profile"
                  role="tabpanel"
                  aria-hidden={activeTab !== 'profile' || undefined}
                  className={paneClass('guofeng', 'profile')}
                >
                  <GuofengProfileView
                    activeProfile={activeProfile}
                    profiles={eposState.profiles}
                    onSelectProfile={handleSelectProfile}
                    gradeScale={gradeScale}
                    onChangeGradeScale={handleChangeGradeScale}
                    onSelectStyle={handleSelectStyle}
                    notificationsEnabled={notificationsEnabled}
                    notificationState={notificationState}
                    onToggleNotifications={handleToggleNotifications}
                    onRequestNotificationPermission={handleRequestNotificationPermission}
                    onOpenBackgroundPollSettings={handleOpenBackgroundPollSettings}
                    onTestNotification={handleTestNotification}
                    onOpenModal={handleOpenModalType}
                    unreadNewsCount={unreadNewsCount}
                    unreadChatsCount={unreadChatsCount}
                    updateState={updateState}
                    onCheckUpdates={handleCheckUpdates}
                    onLogout={handleLogout}
                    onOpenUrl={handleOpenUrl}
                    newYearTheme={newYearTheme}
                    onToggleNewYearTheme={handleToggleNewYearTheme}
                    onOpenSplashPreview={isBrowserBetaPreview ? handleOpenSplashPreview : null}
                    reportsEnabled={Boolean(deviceInfo?.reportsEnabled)}
                  />
                </div>
              )}
            </>
          )}
        </main>

        {/* Bottom Navigation */}
        <LiquidGlassNavDock
          items={navItems}
          activeId={navTab}
          onSelect={handleChangeTab}
          variant={uiStyle}
          isLight={resolvedIsLight}
          renderIcon={renderDockIcon}
        />

        <Modals
          modal={resolvedModal}
          onClose={() => {
            setModal(null);
            handleResetBugReportError();
          }}
          uiStyle={uiStyle}
          deviceInfo={deviceInfo}
          bugReportState={bugReportState}
          onSubmitBugReport={handleSubmitBugReport}
          onResetBugReportError={handleResetBugReportError}
          hwHistory={hwHistory}
          gradeScale={gradeScale}
          onToggleHomeworkDone={(iso, id) => {
            const lesson = (eposState.lessonsByDate[iso] || []).find((x) => x.id === id);
            if (lesson?.homework) handleToggleHomeworkDone(iso, id, lesson.homework);
          }}
          onAddHomeworkComment={handleAddHomeworkComment}
          onAddHomeworkFile={handleAttachHomeworkFile}
          onDownloadAttachment={handleDownloadAttachment}
          onOpenUrl={handleOpenUrl}
          news={eposState.news}
          onMarkNewsRead={() => {}}
          onMarkAllNewsRead={() => {}}
          chats={eposState.chats}
          onSendChatMessage={() => showToast('Сообщение отправлено')}
          activeProfile={activeProfile}
          onShowToast={showToast}
        />

        <UpdateModal
          updateState={updateState}
          uiStyle={uiStyle}
          onInstall={() => {
            if (nativeBridge && typeof nativeBridge.startApkUpdate === 'function') {
              nativeBridge.startApkUpdate();
            }
          }}
          onSkip={() => {
            setUpdateState((prev) => (prev ? { ...prev, dismissedThisLaunch: true } : prev));
            if (nativeBridge && typeof nativeBridge.skipApkUpdate === 'function') {
              nativeBridge.skipApkUpdate();
            }
          }}
          onRetryInstall={() => {
            if (nativeBridge && typeof nativeBridge.retryApkInstall === 'function') {
              nativeBridge.retryApkInstall();
            }
          }}
        />

        <div
          className={`toast ${toastOpen ? 'is-open' : ''}`}
          role="status"
          aria-live="polite"
          aria-hidden={!toastOpen}
          onClick={hideToast}
        >
          <span>{toastMsg}</span>
        </div>

        {isBrowserBetaPreview && !splashPreviewOpen && (
          <button
            type="button"
            className="beta-splash-fab"
            onClick={() => setSplashPreviewOpen(true)}
            aria-label="Экран загрузки"
          >
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: 999,
                background: 'currentColor',
                opacity: 0.9,
                flexShrink: 0,
              }}
              aria-hidden="true"
            />
            <span>Экран загрузки</span>
          </button>
        )}

        {isBrowserBetaPreview && splashPreviewOpen && (
          <SplashPreview onClose={() => setSplashPreviewOpen(false)} />
        )}

        {!nativeBridge && (
          <input
            ref={hwFileInputRef}
            type="file"
            multiple
            style={{ display: 'none' }}
            aria-hidden="true"
            tabIndex={-1}
            onChange={handleBrowserFilesSelected}
          />
        )}
      </div>
    </div>
  );
}
