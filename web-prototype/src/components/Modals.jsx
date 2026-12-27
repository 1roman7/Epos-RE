import React, { useEffect, useState } from 'react';
import { formatMarkValue, getGradeClass } from '../utils/gradeFormat';
import HomeworkDraftComposer from './HomeworkDraftComposer';
import { IconCheck, IconClose, IconDownload, IconPaperclip } from './Icons';
import { M3ExpressiveLoader } from './PixelExpressive';

const BUG_CATEGORIES = [
  'Проблемы с интерфейсом и анимацией',
  'Расписание, пары и ДЗ',
  'Оценки и средний балл',
  'Уведомления и обновления',
  'Вход через ЕСИА / вылет',
  'Другое',
];

function isValidHttpUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.length > 500 || /\s/.test(trimmed)) return false;
  if (/^data:/i.test(trimmed)) return false;
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.hostname);
  } catch (_) {
    return false;
  }
}

function formatDeviceDiagnosticsLine(deviceInfo, uiStyle) {
  const d = deviceInfo && typeof deviceInfo === 'object' ? deviceInfo : {};
  const manufacturer = String(d.manufacturer || d.brand || '').trim();
  const model = String(d.model || '').trim();
  let deviceName = '';
  if (manufacturer && model) {
    deviceName = model.toLowerCase().startsWith(manufacturer.toLowerCase())
      ? model
      : `${manufacturer} ${model}`;
  } else {
    deviceName = model || manufacturer || (d.isWebFallback ? 'Веб-браузер' : 'Android-устройство');
  }
  const androidVer = String(d.androidVersion || '').trim();
  const sdkInt = Number(d.sdkInt || 0);
  const osLabel = androidVer
    ? `Android ${androidVer}${sdkInt > 0 ? ` (SDK ${sdkInt})` : ''}`
    : sdkInt > 0
      ? `Android SDK ${sdkInt}`
      : 'Web';
  const appVerRaw = String(d.appVersionName || '1.6.0-v31').trim().replace(/^v/i, '');
  const appVerLabel = `v${appVerRaw || '1.6.0-v31'}`;
  const hotUiVer = Number(d.hotUiVersion || 31);
  const styleLabel = String(uiStyle || d.uiStyle || 'pixel').trim();
  return [deviceName, osLabel, appVerLabel, `UI v${hotUiVer}`, styleLabel].filter(Boolean).join(' · ');
}

const HISTORY_MONTHS_GEN = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
];
const HISTORY_DOW_SHORT = ['ВС', 'ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ', 'СБ'];

function formatHistoryDate(rawIso, includeDow = true) {
  const s = String(rawIso || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return s || 'Дата не указана';
  const [y, m, d] = s.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return s;
  const dt = new Date(y, m - 1, d);
  const nowYear = new Date().getFullYear();
  const base = `${d} ${HISTORY_MONTHS_GEN[m - 1] || ''}${y !== nowYear ? ` ${y}` : ''}`.trim();
  if (!includeDow || Number.isNaN(dt.getTime())) return base;
  return `${base}, ${HISTORY_DOW_SHORT[dt.getDay()]}`;
}

export default function Modals({
  modal,
  onClose,
  uiStyle = 'pixel',
  deviceInfo = null,
  bugReportState = null,
  onSubmitBugReport = null,
  onResetBugReportError = null,
  hwHistory = null,
  gradeScale,
  onToggleHomeworkDone,
  onAddHomeworkComment,
  onAddHomeworkFile,
  onDownloadAttachment,
  onOpenUrl,
  news,
  onMarkNewsRead,
  onMarkAllNewsRead,
  chats,
  onSendChatMessage,
  activeProfile,
  onShowToast,
}) {
  const [lessonTab, setLessonTab] = useState('main'); // 'main' | 'history'
  const [commentText, setCommentText] = useState('');

  const [notifTab, setNotifTab] = useState('news'); // 'news' | 'chats'
  const [activeChatId, setActiveChatId] = useState(null);
  const [chatInput, setChatInput] = useState('');

  const [quizAnswer, setQuizAnswer] = useState(null);
  const [codeWord, setCodeWord] = useState(() => String(Math.floor(100000 + Math.random() * 900000)));
  const [bugCategory, setBugCategory] = useState(BUG_CATEGORIES[0]);
  const [bugTitle, setBugTitle] = useState('');
  const [bugDescription, setBugDescription] = useState('');
  const [bugPhotoLinks, setBugPhotoLinks] = useState(['']);
  const [bugValidationError, setBugValidationError] = useState('');
  const [invalidLinkIndices, setInvalidLinkIndices] = useState([]);

  const submittedToken = bugReportState?.submittedSeq
    ? `${bugReportState.submittedSeq}:${bugReportState.submittedId || ''}`
    : (bugReportState?.submittedId || '');

  useEffect(() => {
    if (!submittedToken) return;
    setBugCategory(BUG_CATEGORIES[0]);
    setBugTitle('');
    setBugDescription('');
    setBugPhotoLinks(['']);
    setBugValidationError('');
    setInvalidLinkIndices([]);
  }, [submittedToken]);

  useEffect(() => {
    if (modal?.type === 'support') {
      setBugValidationError('');
      setInvalidLinkIndices([]);
    }
  }, [modal?.type]);

  const handleAttachmentClick = (rawFile) => {
    const file =
      typeof rawFile === 'string'
        ? { id: rawFile, name: rawFile, url: '', isExternal: false }
        : rawFile;
    if (!file) return;
    if (file.isExternal && onOpenUrl) {
      if (file.url) onOpenUrl(file.url);
      return;
    }
    if (onDownloadAttachment) {
      onDownloadAttachment(file);
    } else if (file.url && onOpenUrl) {
      onOpenUrl(file.url);
    } else if (file.url) {
      onShowToast && onShowToast(`Открытие файла «${file.name || 'файл'}»...`);
    } else {
      onShowToast && onShowToast(file.name || 'Файл');
    }
  };

  if (!modal) return null;

  const closeAndReset = () => {
    setLessonTab('main');
    setActiveChatId(null);
    setQuizAnswer(null);
    setBugValidationError('');
    setInvalidLinkIndices([]);
    if (onResetBugReportError) onResetBugReportError();
    onClose();
  };

  const modalTitle =
    modal.type === 'lesson'
      ? modal.lesson.subject
      : modal.type === 'homeworkHistory'
        ? (modal.lesson?.subject || hwHistory?.subjectName || 'История ДЗ')
        : modal.type === 'notifications'
          ? (activeChatId ? 'Чат' : 'Уведомления и чаты')
          : modal.type === 'material'
            ? modal.material.title
            : modal.type === 'qr'
              ? 'Электронный пропуск СКУД'
              : modal.type === 'voice'
                ? 'Алиса и Маруся · Кодовое слово'
                : modal.type === 'support'
                  ? 'Сообщить об ошибке'
                  : modal.type === 'styleInfo'
                    ? `Оформление: ${modal.styleItem.name}`
                    : '';

  const modalSubtitle =
    modal.type === 'lesson'
      ? `${modal.dayMeta.num} ${modal.dayMeta.month} · ${modal.lesson.timeStart}–${modal.lesson.timeEnd} · ${modal.lesson.room}`
      : modal.type === 'homeworkHistory'
        ? `История домашнего задания${hwHistory?.loading ? ' · синхронизация...' : ` · ${(hwHistory?.items || modal.items || []).length} зап.`}`
        : undefined;

  const sheetBody = (
    <>
          {/* 1. LESSON DETAIL */}
          {modal.type === 'lesson' && (() => {
            const lesson = modal.lesson;
            return (
              <>
                <div className="segmented">
                  <button className={`seg-btn ${lessonTab === 'main' ? 'active' : ''}`} onClick={() => setLessonTab('main')}>
                    Урок и ДЗ
                  </button>
                  <button className={`seg-btn ${lessonTab === 'history' ? 'active' : ''}`} onClick={() => setLessonTab('history')}>
                    История ДЗ ({lesson.homework?.history?.length || 0})
                  </button>
                </div>

                {lessonTab === 'main' ? (
                  <>
                    {(lesson.topic || lesson.teacher || lesson.lessonFormatLabel || lesson.vkCallUrl) && (
                      <div style={{ padding: 11, borderRadius: 12, background: 'var(--bg-surface-muted)', fontSize: 13, lineHeight: 1.45, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                        {lesson.lessonFormatLabel && (
                          <div style={{ fontSize: 11.5, fontWeight: 700, color: '#0891B2', marginBottom: 4 }}>
                            Формат: {lesson.lessonFormatLabel}
                          </div>
                        )}
                        {lesson.topic && (
                          <>
                            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Тема урока</div>
                            <div style={{ fontWeight: 600, marginTop: 2 }}>{lesson.topic}</div>
                          </>
                        )}
                        {lesson.teacher && (
                          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: lesson.topic ? 5 : 0 }}>
                            Преподаватель: {lesson.teacher}
                          </div>
                        )}
                        {lesson.vkCallUrl && (
                          <button
                            type="button"
                            onClick={() => onOpenUrl && onOpenUrl(lesson.vkCallUrl)}
                            style={{ marginTop: 8, padding: '6px 10px', borderRadius: 8, background: 'rgba(6, 182, 212, 0.14)', color: '#0891B2', fontSize: 12, fontWeight: 700 }}
                          >
                            Подключиться к видеозвонку
                          </button>
                        )}
                      </div>
                    )}

                    {lesson.grades && lesson.grades.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <div className="section-label" style={{ margin: 0 }}>Оценки за урок</div>
                        {lesson.grades.map((g) => (
                          <div key={g.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 10, borderRadius: 11, border: '1px solid var(--border-hairline)' }}>
                            <span className={`grade-pill ${getGradeClass(g.val)}`}>
                              {formatMarkValue(g, gradeScale)}
                              {g.weight > 1 && <span className="grade-weight">×{g.weight}</span>}
                            </span>
                            <div style={{ fontSize: 12.5 }}>
                              <div style={{ fontWeight: 600 }}>{g.form} (вес ×{g.weight})</div>
                              {g.comment && <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>{g.comment}</div>}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {lesson.homework ? (() => {
                      const hw = lesson.homework;
                      const hwText = hw.text ? String(hw.text).trim() : '';
                      const hasHwText = Boolean(hwText);
                      const attachments = hw.attachments || [];
                      return (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <div className="section-label" style={{ margin: 0 }}>Домашнее задание</div>
                            <button
                              type="button"
                              onClick={() => onToggleHomeworkDone(modal.dayMeta.iso, lesson.id)}
                              className="chip-btn"
                              style={{
                                background: hw.done ? 'var(--accent-soft)' : 'var(--bg-surface)',
                                color: hw.done ? 'var(--accent-text)' : 'var(--text-primary)',
                                borderColor: hw.done ? 'var(--accent)' : 'var(--border-strong)',
                                fontWeight: 600,
                              }}
                            >
                              {hw.done ? '✓ Выполнено' : 'Отметить выполненным'}
                            </button>
                          </div>

                          {hasHwText && (
                            <div style={{ padding: 11, borderRadius: 12, border: '1px solid var(--border-hairline)', fontSize: 13.5, lineHeight: 1.45 }}>
                              {hw.text}
                            </div>
                          )}

                          {/* Attachments + Multi-File Draft Composer */}
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, maxWidth: '100%' }}>
                            {attachments.length > 0 && (
                              <>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: hasHwText ? 11.5 : 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                                  <IconPaperclip size={12} />
                                  <span>Файлы к заданию{attachments.length > 1 ? ` (${attachments.length})` : ''}</span>
                                </div>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', minWidth: 0, maxWidth: '100%' }}>
                                  {attachments.map((rawFile, idx) => {
                                    const fileObj =
                                      typeof rawFile === 'string'
                                        ? { id: rawFile, name: rawFile, url: '', isExternal: false }
                                        : rawFile;
                                    const label = fileObj?.name || `Файл ${idx + 1}`;
                                    const isExt = Boolean(fileObj?.isExternal);
                                    return (
                                      <button
                                        key={fileObj?.id || idx}
                                        type="button"
                                        className="chip-btn"
                                        style={{ fontSize: 11.5, minWidth: 0, maxWidth: '100%' }}
                                        onClick={() => handleAttachmentClick(fileObj)}
                                      >
                                        <IconPaperclip size={12} />
                                        <span style={{ minWidth: 0, flex: '1 1 auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                          {label}
                                        </span>
                                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 10.5, fontWeight: 700, color: 'var(--accent-text)', flexShrink: 0 }}>
                                          {!isExt && <IconDownload size={11} />}
                                          <span>{isExt ? 'Открыть' : 'Скачать'}</span>
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </>
                            )}
                            <HomeworkDraftComposer
                              hw={hw}
                              dayIso={modal.dayMeta?.iso}
                              variant={uiStyle}
                              isModal
                              onAttachFallback={onAddHomeworkFile}
                            />
                          </div>

                          {/* Comments */}
                          {(hw.comments || hw.studentComments || []).length > 0 && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                              {(hw.comments || hw.studentComments || []).map((c, idx) => (
                                <div key={idx} style={{ padding: '7px 10px', borderRadius: 9, background: 'var(--bg-surface-muted)', fontSize: 12.5 }}>
                                  <strong>{c?.author || 'Комментарий'}:</strong> {typeof c === 'string' ? c : c?.text}
                                </div>
                              ))}
                            </div>
                          )}

                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              if (!commentText.trim()) return;
                              onAddHomeworkComment(hw, commentText.trim());
                              setCommentText('');
                            }}
                            style={{ display: 'flex', gap: 6 }}
                          >
                            <input
                              type="text"
                              placeholder="Заметка или комментарий учителю..."
                              value={commentText}
                              onChange={(e) => setCommentText(e.target.value)}
                              style={{ flex: 1, padding: '8px 10px', borderRadius: 10, border: '1px solid var(--border-strong)', fontSize: 13.5 }}
                            />
                            <button type="submit" className="primary-btn" style={{ width: 'auto', padding: '8px 14px' }}>
                              Отправить
                            </button>
                          </form>
                        </div>
                      );
                    })() : (
                      <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Домашнее задание не задано.</div>
                    )}
                  </>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {(lesson.homework?.history || []).length === 0 ? (
                      <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Предыдущих заданий по предмету нет.</div>
                    ) : (
                      lesson.homework.history.map((h, i) => (
                        <div key={i} style={{ padding: 10, borderRadius: 10, border: '1px solid var(--border-hairline)', fontSize: 13 }}>
                          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>{h.date}</div>
                          <div style={{ marginTop: 2 }}>{h.task}</div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </>
            );
          })()}

          {/* 1B. HOMEWORK HISTORY */}
          {modal.type === 'homeworkHistory' && (() => {
            const styleKey = uiStyle === 'guofeng' ? 'guofeng' : 'pixel';
            const items = Array.isArray(hwHistory?.items) ? hwHistory.items : Array.isArray(modal.items) ? modal.items : [];
            const isLoading = Boolean(hwHistory?.loading);
            const errorMsg = String(hwHistory?.error || '').trim();

            const themeMap = {
              pixel: {
                cardBg: 'var(--px-surface, var(--bg-surface))',
                cardBorder: '1px solid var(--px-outline, var(--border-hairline))',
                cardRadius: 22,
                dateColor: 'var(--px-primary, var(--accent))',
                subColor: 'var(--px-muted, var(--text-muted))',
                textColor: 'var(--px-on-surface, var(--text-primary))',
                topicBg: 'var(--px-surface-container, var(--bg-surface-muted))',
                topicBorder: '1px solid var(--px-outline-variant, var(--border-hairline))',
                topicColor: 'var(--px-on-surface-variant, var(--text-secondary))',
                doneBg: 'var(--green-soft)',
                doneColor: 'var(--green-text)',
                doneBorder: '1px solid transparent',
                pendingBg: 'var(--px-secondary-container, var(--bg-surface-muted))',
                pendingColor: 'var(--px-on-secondary-container, var(--text-secondary))',
                pendingBorder: '1px solid transparent',
                attBg: 'var(--px-surface-container-high, var(--bg-surface-muted))',
                attBorder: '1px solid var(--px-outline, var(--border-hairline))',
                attColor: 'var(--px-on-surface, var(--text-primary))',
                attActionColor: 'var(--px-primary, var(--accent))',
                attRadius: 999,
                commentBg: 'var(--px-surface-container, var(--bg-surface-muted))',
                commentBorder: '1px solid var(--px-outline-variant, var(--border-hairline))',
                commentColor: 'var(--px-on-surface-variant, var(--text-secondary))',
                bannerBg: 'var(--px-primary-container, var(--accent-soft))',
                bannerBorder: '1px solid var(--px-outline-variant, transparent)',
                bannerColor: 'var(--px-on-primary-container, var(--accent-text))',
                warnBg: 'var(--amber-soft)',
                warnBorder: '1px solid transparent',
                warnColor: 'var(--amber-text)',
                skelLineBg: 'var(--px-surface-container-high, var(--bg-surface-muted))',
                skelLineSoftBg: 'var(--px-surface-container, var(--bg-surface-muted))',
                skelBadgeBg: 'var(--px-secondary-container, var(--bg-surface-muted))',
              },
              guofeng: {
                cardBg: 'rgba(9, 21, 64, 0.84)',
                cardBorder: '1px solid rgba(232, 200, 114, 0.42)',
                cardRadius: 8,
                dateColor: '#E8C872',
                subColor: '#ABD2FA',
                textColor: '#F2F8FF',
                topicBg: 'rgba(27, 44, 193, 0.25)',
                topicBorder: '1px solid rgba(232, 200, 114, 0.28)',
                topicColor: '#D8EBFF',
                doneBg: 'rgba(27, 44, 193, 0.78)',
                doneColor: '#FFF8DF',
                doneBorder: '1px solid #E8C872',
                pendingBg: 'rgba(61, 81, 140, 0.45)',
                pendingColor: '#ABD2FA',
                pendingBorder: '1px solid rgba(232, 200, 114, 0.32)',
                attBg: 'rgba(27, 44, 193, 0.52)',
                attBorder: '1px solid rgba(232, 200, 114, 0.55)',
                attColor: '#FFF8E6',
                attActionColor: '#E8C872',
                attRadius: 6,
                commentBg: 'rgba(2, 0, 36, 0.55)',
                commentBorder: '1px solid rgba(232, 200, 114, 0.24)',
                commentColor: '#D8EBFF',
                bannerBg: 'rgba(27, 44, 193, 0.34)',
                bannerBorder: '1px solid rgba(232, 200, 114, 0.4)',
                bannerColor: '#E8C872',
                warnBg: 'rgba(232, 200, 114, 0.16)',
                warnBorder: '1px solid rgba(232, 200, 114, 0.48)',
                warnColor: '#F6DC9D',
                skelLineBg: 'rgba(232, 200, 114, 0.24)',
                skelLineSoftBg: 'rgba(171, 210, 250, 0.14)',
                skelBadgeBg: 'rgba(27, 44, 193, 0.45)',
              },
            };

            const t = themeMap[styleKey];

            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {isLoading && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '9px 12px',
                      borderRadius: styleKey === 'pixel' ? 18 : t.cardRadius,
                      background: t.bannerBg,
                      border: t.bannerBorder,
                      color: t.bannerColor,
                      fontSize: 12.5,
                      fontWeight: 600,
                    }}
                  >
                    {styleKey === 'pixel' ? (
                      <M3ExpressiveLoader size={24} label="Загружаем историю заданий с ЭПОС..." />
                    ) : (
                      <span>Загружаем историю заданий с ЭПОС...</span>
                    )}
                  </div>
                )}

                {errorMsg && (
                  <div
                    style={{
                      padding: '8px 12px',
                      borderRadius: styleKey === 'pixel' ? 16 : t.cardRadius,
                      background: t.warnBg,
                      border: t.warnBorder,
                      color: t.warnColor,
                      fontSize: 12,
                      fontWeight: 600,
                    }}
                  >
                    {errorMsg}{items.length > 0 ? ' · Показаны сохранённые задания' : ''}
                  </div>
                )}

                {isLoading && items.length === 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} aria-hidden="true">
                    {[
                      { dateW: '42%', topicW: '68%', lines: ['94%', '74%'], hasTopic: true, pills: 0 },
                      { dateW: '38%', topicW: '56%', lines: ['90%', '84%', '54%'], hasTopic: true, pills: 2 },
                      { dateW: '46%', topicW: '60%', lines: ['86%', '62%'], hasTopic: false, pills: 0 },
                    ].map((sk, sIdx) => (
                      <div
                        key={sIdx}
                        style={{
                          padding: 12,
                          borderRadius: t.cardRadius,
                          background: t.cardBg,
                          border: t.cardBorder,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 9,
                        }}
                      >
                        <div className="epos-skeleton-pulse" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <div style={{ width: sk.dateW, height: 14, borderRadius: 6, background: t.skelLineBg }} />
                          <div
                            style={{
                              width: 72,
                              height: 22,
                              borderRadius: styleKey === 'guofeng' ? 4 : 999,
                              background: t.skelBadgeBg,
                            }}
                          />
                        </div>
                        {sk.hasTopic && (
                          <div
                            className="epos-skeleton-pulse"
                            style={{
                              height: 28,
                              borderRadius: Math.max(4, t.cardRadius - 6),
                              background: t.skelLineSoftBg,
                              display: 'flex',
                              alignItems: 'center',
                              padding: '0 9px',
                            }}
                          >
                            <div style={{ width: sk.topicW, height: 10, borderRadius: 5, background: t.skelLineBg }} />
                          </div>
                        )}
                        <div className="epos-skeleton-pulse" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          {sk.lines.map((w, lIdx) => (
                            <div key={lIdx} style={{ width: w, height: 12, borderRadius: 6, background: t.skelLineSoftBg }} />
                          ))}
                        </div>
                        {sk.pills > 0 && (
                          <div className="epos-skeleton-pulse" style={{ display: 'flex', gap: 6 }}>
                            {Array.from({ length: sk.pills }).map((_, pIdx) => (
                              <div
                                key={pIdx}
                                style={{
                                  width: pIdx === 0 ? 116 : 92,
                                  height: 26,
                                  borderRadius: t.attRadius,
                                  background: t.skelLineSoftBg,
                                }}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : !isLoading && items.length === 0 ? (
                  <div
                    className="epos-panel-content-in"
                    style={{
                      padding: '22px 16px',
                      borderRadius: t.cardRadius,
                      background: t.cardBg,
                      border: t.cardBorder,
                      textAlign: 'center',
                      fontSize: 13,
                      color: t.subColor,
                      lineHeight: 1.45,
                    }}
                  >
                    Домашние задания по этому предмету за последние недели не найдены.
                  </div>
                ) : (
                  <div className="epos-panel-content-in" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {items.map((item, idx) => {
                    const preparedLabel = item.datePreparedFor
                      ? `На ${formatHistoryDate(item.datePreparedFor)}`
                      : item.dateAssignedOn
                        ? `От ${formatHistoryDate(item.dateAssignedOn)}`
                        : 'Дата не указана';
                    const assignedLabel =
                      item.dateAssignedOn && item.dateAssignedOn !== item.datePreparedFor
                        ? `Выдано ${formatHistoryDate(item.dateAssignedOn, false)}`
                        : '';
                    const attachments = Array.isArray(item.attachments) ? item.attachments : [];
                    const comments =
                      Array.isArray(item.comments) && item.comments.length > 0
                        ? item.comments
                        : item.comment
                          ? [{ id: `self-${idx}`, author: 'Мой ответ', text: item.comment }]
                          : [];

                    return (
                      <div
                        key={item.homeworkEntryId || item.id || `${item.datePreparedFor}-${idx}`}
                        style={{
                          padding: 12,
                          borderRadius: t.cardRadius,
                          background: t.cardBg,
                          border: t.cardBorder,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 13, fontWeight: 700, color: t.dateColor, lineHeight: 1.25 }}>
                              {preparedLabel}
                            </div>
                            {assignedLabel && (
                              <div style={{ fontSize: 11, color: t.subColor, marginTop: 2 }}>
                                {assignedLabel}
                              </div>
                            )}
                          </div>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              padding: '3px 9px',
                              borderRadius: styleKey === 'guofeng' ? 4 : 999,
                              fontSize: 11,
                              fontWeight: 700,
                              flexShrink: 0,
                              background: item.done ? t.doneBg : t.pendingBg,
                              color: item.done ? t.doneColor : t.pendingColor,
                              border: item.done ? t.doneBorder : t.pendingBorder,
                            }}
                          >
                            {item.done && <IconCheck size={11} />}
                            <span>{item.done ? 'Выполнено' : 'Задано'}</span>
                          </span>
                        </div>

                        {item.lessonTopic && (
                          <div
                            style={{
                              padding: '6px 9px',
                              borderRadius: Math.max(4, t.cardRadius - 6),
                              background: t.topicBg,
                              border: t.topicBorder,
                              fontSize: 12,
                              color: t.topicColor,
                              lineHeight: 1.38,
                            }}
                          >
                            <span style={{ opacity: 0.78 }}>Тема: </span>
                            {item.lessonTopic}
                          </div>
                        )}

                        {item.text ? (
                          <div
                            style={{
                              fontSize: 13.5,
                              lineHeight: 1.46,
                              color: t.textColor,
                              whiteSpace: 'pre-wrap',
                              wordBreak: 'break-word',
                            }}
                          >
                            {item.text}
                          </div>
                        ) : attachments.length > 0 ? (
                          <div style={{ fontSize: 12.5, fontWeight: 600, color: t.subColor }}>
                            Прикреплённые файлы к заданию
                          </div>
                        ) : null}

                        {attachments.length > 0 && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5, fontWeight: 600, color: t.subColor }}>
                              <IconPaperclip size={12} />
                              <span>Файлы ({attachments.length})</span>
                            </div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                              {attachments.map((rawFile, fIdx) => {
                                const fileObj =
                                  typeof rawFile === 'string'
                                    ? { id: rawFile, name: rawFile, url: '', isExternal: false }
                                    : rawFile;
                                const label = fileObj?.name || `Файл ${fIdx + 1}`;
                                const isExt = Boolean(fileObj?.isExternal);
                                return (
                                  <button
                                    key={fileObj?.id || fIdx}
                                    type="button"
                                    onClick={() => handleAttachmentClick(fileObj)}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 5,
                                      padding: '6px 10px',
                                      borderRadius: t.attRadius,
                                      background: t.attBg,
                                      border: t.attBorder,
                                      color: t.attColor,
                                      fontSize: 11.5,
                                      fontWeight: 600,
                                    }}
                                  >
                                    <IconPaperclip size={11} />
                                    <span style={{ maxWidth: 175, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                      {label}
                                    </span>
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 10.5, fontWeight: 700, color: t.attActionColor }}>
                                      {!isExt && <IconDownload size={11} />}
                                      <span>{isExt ? 'Открыть' : 'Скачать'}</span>
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {comments.length > 0 && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            {comments.map((c, cIdx) => (
                              <div
                                key={c?.id || cIdx}
                                style={{
                                  padding: '6px 9px',
                                  borderRadius: Math.max(4, t.cardRadius - 8),
                                  background: t.commentBg,
                                  border: t.commentBorder,
                                  fontSize: 12,
                                  color: t.commentColor,
                                }}
                              >
                                <strong>{c?.author || 'Комментарий'}:</strong> {typeof c === 'string' ? c : c?.text}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  </div>
                )}
              </div>
            );
          })()}

          {/* 2. NOTIFICATIONS & CHATS */}
          {modal.type === 'notifications' && (() => {
            const activeChat = chats.find((c) => c.id === activeChatId);
            if (activeChat) {
              return (
                <>
                  <button
                    className="chip-btn"
                    style={{ alignSelf: 'flex-start', fontSize: 12 }}
                    onClick={() => setActiveChatId(null)}
                  >
                    ← Все чаты ({activeChat.title})
                  </button>
                  <div className="vk-chat-thread" style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 280, overflowY: 'auto', padding: '4px 0' }}>
                    {activeChat.messages.map((msg) => (
                      <div
                        key={msg.id}
                        className={`vk-chat-bubble ${msg.from === 'me' ? 'me' : ''}`}
                        style={{
                          alignSelf: msg.from === 'me' ? 'flex-end' : 'flex-start',
                          maxWidth: '82%',
                          padding: '8px 11px',
                          borderRadius: 12,
                          background: msg.from === 'me' ? 'var(--accent)' : 'var(--bg-surface-muted)',
                          color: msg.from === 'me' ? '#FFFFFF' : 'var(--text-primary)',
                          fontSize: 13,
                        }}
                      >
                        {msg.from !== 'me' && (
                          <div style={{ fontSize: 10.5, fontWeight: 700, opacity: 0.75, marginBottom: 2 }}>{msg.author}</div>
                        )}
                        <div>{msg.text}</div>
                        <div style={{ fontSize: 10, opacity: 0.72, marginTop: 3, textAlign: 'right' }}>{msg.time}</div>
                      </div>
                    ))}
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!chatInput.trim()) return;
                      onSendChatMessage(activeChat.id, chatInput.trim());
                      setChatInput('');
                    }}
                    style={{ display: 'flex', gap: 6, paddingTop: 6, borderTop: '1px solid var(--border-hairline)' }}
                  >
                    <input
                      type="text"
                      placeholder="Написать сообщение..."
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      style={{ flex: 1, padding: '8px 11px', borderRadius: 10, border: '1px solid var(--border-strong)', fontSize: 14 }}
                    />
                    <button type="submit" className="primary-btn" style={{ width: 'auto', padding: '8px 14px' }}>
                      Отпр.
                    </button>
                  </form>
                </>
              );
            }

            return (
              <>
                <div className="segmented">
                  <button className={`seg-btn ${notifTab === 'news' ? 'active' : ''}`} onClick={() => setNotifTab('news')}>
                    Новости ({news.filter((n) => n.unread).length})
                  </button>
                  <button className={`seg-btn ${notifTab === 'chats' ? 'active' : ''}`} onClick={() => setNotifTab('chats')}>
                    Сообщения ({chats.reduce((acc, c) => acc + c.unread, 0)})
                  </button>
                </div>

                {notifTab === 'news' ? (
                  <>
                    <button
                      className="chip-btn"
                      disabled={news.filter((n) => n.unread).length === 0}
                      style={{
                        alignSelf: 'flex-end',
                        fontSize: 11.5,
                        opacity: news.filter((n) => n.unread).length === 0 ? 0.35 : 1,
                        pointerEvents: news.filter((n) => n.unread).length === 0 ? 'none' : 'auto',
                      }}
                      onClick={onMarkAllNewsRead}
                    >
                      Отметить все прочитанными
                    </button>
                    {news.length === 0 ? (
                      <div
                        style={{
                          padding: '34px 16px 28px',
                          textAlign: 'center',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: 6,
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <div
                          style={{
                            width: 48,
                            height: 48,
                            borderRadius: 999,
                            background: 'var(--bg-surface-muted)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            marginBottom: 4,
                            color: 'var(--text-muted)',
                            fontSize: 22,
                          }}
                          aria-hidden="true"
                        >
                          <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M6.5 15.8V10.5C6.5 7.2 8.95 4.6 12 4.6C15.05 4.6 17.5 7.2 17.5 10.5V15.8L19.4 17.9H4.6L6.5 15.8Z" />
                            <path d="M10.1 20.1C10.5 20.9 11.2 21.3 12 21.3C12.8 21.3 13.5 20.9 13.9 20.1" />
                          </svg>
                        </div>
                        <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-primary)' }}>Нет новых новостей</div>
                        <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Важные объявления и события появятся здесь</div>
                      </div>
                    ) : news.map((n) => (
                      <button
                        key={n.id}
                        onClick={() => onMarkNewsRead(n.id)}
                        style={{
                          padding: 11,
                          borderRadius: 12,
                          textAlign: 'left',
                          border: '1px solid var(--border-hairline)',
                          background: n.unread ? 'var(--accent-soft)' : 'var(--bg-surface)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 3,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)' }}>
                          <span style={{ fontWeight: 700, color: n.unread ? 'var(--accent-text)' : 'var(--text-secondary)' }}>{n.category}</span>
                          <span>{n.time}</span>
                        </div>
                        <div style={{ fontSize: 13.5, fontWeight: 700 }}>{n.title}</div>
                        <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.38 }}>{n.body}</div>
                      </button>
                    ))}
                  </>
                ) : chats.length === 0 ? (
                  <div
                    style={{
                      padding: '34px 16px 28px',
                      textAlign: 'center',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 6,
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <div
                      style={{
                        width: 48,
                        height: 48,
                        borderRadius: 999,
                        background: 'var(--bg-surface-muted)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        marginBottom: 4,
                        color: 'var(--text-muted)',
                      }}
                      aria-hidden="true"
                    >
                      <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M4.5 6.8C4.5 5.25 5.75 4 7.3 4H16.7C18.25 4 19.5 5.25 19.5 6.8V13.8C19.5 15.35 18.25 16.6 16.7 16.6H11.2L6.6 20.1V16.6H7.3C5.75 16.6 4.5 15.35 4.5 13.8V6.8Z" />
                      </svg>
                    </div>
                    <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-primary)' }}>Нет сообщений</div>
                    <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Переписки с преподавателями появятся здесь</div>
                  </div>
                ) : (
                  chats.map((c) => {
                    const last = c.messages[c.messages.length - 1];
                    return (
                      <button
                        key={c.id}
                        onClick={() => setActiveChatId(c.id)}
                        style={{
                          padding: 11,
                          borderRadius: 12,
                          textAlign: 'left',
                          border: '1px solid var(--border-hairline)',
                          background: 'var(--bg-surface)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 10,
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13.5, fontWeight: 700 }}>{c.title}</div>
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{c.subtitle}</div>
                          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {last?.text}
                          </div>
                        </div>
                        {c.unread > 0 && (
                          <span style={{ minWidth: 20, height: 20, borderRadius: 99, background: 'var(--accent)', color: '#fff', fontSize: 11, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            {c.unread}
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </>
            );
          })()}

          {/* 3. MATERIAL PREVIEW / QUIZ */}
          {modal.type === 'material' && (
            <>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                {modal.material.author} · {modal.material.grade} · {modal.material.type}
              </div>
              <div style={{ padding: 12, borderRadius: 12, background: 'var(--bg-surface-muted)', fontSize: 13.5, lineHeight: 1.5 }}>
                {modal.material.excerpt}
              </div>

              {modal.material.chapters && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className="section-label" style={{ margin: 0 }}>Оглавление</div>
                  {modal.material.chapters.map((ch, idx) => (
                    <button
                      key={idx}
                      onClick={() => onShowToast(`Открыт раздел: ${ch}`)}
                      style={{
                        padding: '9px 11px',
                        borderRadius: 10,
                        border: '1px solid var(--border-hairline)',
                        textAlign: 'left',
                        fontSize: 13,
                        fontWeight: 600,
                      }}
                    >
                      {ch}
                    </button>
                  ))}
                </div>
              )}

              {modal.material.quizSample && (
                <div style={{ padding: 12, borderRadius: 12, border: '1px solid var(--border-strong)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent-text)' }}>Мини-проверка задания № 1</div>
                  <div className="mono" style={{ fontSize: 12.5 }}>{modal.material.quizSample.q}</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                    {modal.material.quizSample.options.map((opt, idx) => {
                      const picked = quizAnswer === idx;
                      const correct = idx === modal.material.quizSample.answer;
                      let bg = 'var(--bg-surface-muted)';
                      if (quizAnswer != null && picked) {
                        bg = correct ? 'var(--green-soft)' : 'var(--red-soft)';
                      }
                      return (
                        <button
                          key={opt}
                          onClick={() => setQuizAnswer(idx)}
                          style={{
                            padding: '9px 10px',
                            borderRadius: 10,
                            border: '1px solid var(--border-hairline)',
                            background: bg,
                            fontWeight: 700,
                            fontSize: 13,
                          }}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                  {quizAnswer != null && (
                    <div style={{ fontSize: 12.5, fontWeight: 600, color: quizAnswer === modal.material.quizSample.answer ? 'var(--green-text)' : 'var(--red-text)' }}>
                      {quizAnswer === modal.material.quizSample.answer
                        ? 'Верно! Итерации: 1 + 2 + 3 + 4 = 10.'
                        : 'Попробуйте ещё раз: сложите числа от 1 до 4.'}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* 4. QR PASS */}
          {modal.type === 'qr' && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, padding: '8px 0' }}>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', textAlign: 'center' }}>
                Покажите QR-код турникету школы или преподавателю кружка
              </div>
              <div style={{ padding: 16, borderRadius: 18, border: '1px solid var(--border-hairline)', background: '#FFFFFF' }}>
                <svg width="164" height="164" viewBox="0 0 21 21" shapeRendering="crispEdges">
                  <rect width="21" height="21" fill="#FFFFFF" />
                  {/* Realistic deterministic QR pattern */}
                  <path fill="#14171A" d="M1,1h7v7h-7z M2,2v5h5v-5z M3,3h3v3h-3z M13,1h7v7h-7z M14,2v5h5v-5z M15,3h3v3h-3z M1,13h7v7h-7z M2,14v5h5v-5z M3,15h3v3h-3z M9,2h2v2h-2z M10,5h2v3h-2z M2,9h3v2h-3z M7,9h4v2h-4z M13,9h2v2h-2z M17,9h3v2h-3z M9,13h3v2h-3z M14,13h3v3h-3z M18,13h2v4h-2z M10,16h3v4h-3z M15,17h4v3h-4z" />
                </svg>
              </div>
              <div className="mono" style={{ fontSize: 12.5, fontWeight: 600 }}>
                {activeProfile.name} · {activeProfile.className}
              </div>
              <button className="primary-btn" onClick={() => onShowToast('Проход зарегистрирован (тест СКУД)')}>
                Симулировать скан турникета
              </button>
            </div>
          )}

          {/* 5. VOICE CODE WORD */}
          {modal.type === 'voice' && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', textAlign: 'center', lineHeight: 1.45 }}>
                Назовите это кодовое слово голосовому помощнику Алиса или Маруся в навыке «ЭПОС.Школа». Действует 15 минут.
              </div>
              <div className="mono" style={{ fontSize: 32, fontWeight: 700, letterSpacing: '0.16em', padding: '12px 22px', borderRadius: 14, background: 'var(--accent-soft)', color: 'var(--accent-text)' }}>
                {codeWord}
              </div>
              <div style={{ display: 'flex', gap: 8, width: '100%' }}>
                <button
                  className="secondary-btn"
                  onClick={() => {
                    navigator.clipboard?.writeText(codeWord);
                    onShowToast(`Код ${codeWord} скопирован`);
                  }}
                >
                  Скопировать
                </button>
                <button
                  className="primary-btn"
                  onClick={() => setCodeWord(String(Math.floor(100000 + Math.random() * 900000)))}
                >
                  Обновить код
                </button>
              </div>
            </div>
          )}

          {/* 6. ANONYMOUS BUG REPORT */}
          {modal.type === 'support' && (() => {
            const styleKey = uiStyle === 'guofeng' ? 'guofeng' : 'pixel';
            const supportThemeMap = {
              pixel: {
                bannerBg: 'var(--px-primary-container, var(--accent-soft))',
                bannerBorder: '1px solid var(--px-outline-variant, transparent)',
                bannerColor: 'var(--px-on-primary-container, var(--accent-text))',
                bannerMetaBg: 'var(--px-surface, var(--bg-surface))',
                bannerMetaBorder: '1px solid var(--px-outline, var(--border-hairline))',
                bannerMetaColor: 'var(--px-primary, var(--accent))',
                labelColor: 'var(--px-on-surface, var(--text-primary))',
                subColor: 'var(--px-muted, var(--text-muted))',
                chipBg: 'var(--px-surface-container-high, var(--bg-surface-muted))',
                chipBorder: '1px solid var(--px-outline, var(--border-hairline))',
                chipColor: 'var(--px-on-surface-variant, var(--text-secondary))',
                chipActiveBg: 'var(--px-primary, var(--accent))',
                chipActiveBorder: '1px solid var(--px-primary, var(--accent))',
                chipActiveColor: 'var(--px-on-primary, #FFFFFF)',
                chipRadius: 999,
                inputBg: 'var(--px-surface, var(--bg-surface))',
                inputBorder: '1px solid var(--px-outline, var(--border-strong))',
                inputColor: 'var(--px-on-surface, var(--text-primary))',
                inputRadius: 16,
                cardBg: 'var(--px-surface-container-high, var(--bg-surface-muted))',
                cardBorder: '1px solid var(--px-outline, var(--border-hairline))',
                cardRadius: 20,
                addBtnBg: 'var(--px-secondary-container, var(--bg-surface-muted))',
                addBtnBorder: '1px dashed var(--px-primary, var(--accent))',
                addBtnColor: 'var(--px-on-secondary-container, var(--accent-text))',
                removeBtnBg: 'var(--px-surface-container-high, var(--bg-surface-muted))',
                removeBtnBorder: '1px solid var(--px-outline, var(--border-hairline))',
                removeBtnColor: 'var(--px-on-surface-variant, var(--text-secondary))',
                errorBg: 'var(--px-error-container, var(--red-soft))',
                errorBorder: '1px solid rgba(248, 113, 113, 0.42)',
                errorColor: 'var(--px-on-error-container, var(--red-text))',
                submitBg: 'var(--px-primary, var(--accent))',
                submitBorder: 'none',
                submitColor: 'var(--px-on-primary, #FFFFFF)',
                submitRadius: 999,
              },
              guofeng: {
                bannerBg: 'rgba(27, 44, 193, 0.34)',
                bannerBorder: '1px solid rgba(232, 200, 114, 0.44)',
                bannerColor: '#F2F8FF',
                bannerMetaBg: 'rgba(2, 0, 36, 0.54)',
                bannerMetaBorder: '1px solid rgba(232, 200, 114, 0.28)',
                bannerMetaColor: '#E8C872',
                labelColor: '#E8C872',
                subColor: '#ABD2FA',
                chipBg: 'rgba(9, 21, 64, 0.85)',
                chipBorder: '1px solid rgba(232, 200, 114, 0.36)',
                chipColor: '#D8EBFF',
                chipActiveBg: 'linear-gradient(135deg, #1B2CC1, #3D518C)',
                chipActiveBorder: '1px solid #E8C872',
                chipActiveColor: '#FFF8DF',
                chipRadius: 6,
                inputBg: 'rgba(9, 21, 64, 0.9)',
                inputBorder: '1px solid rgba(232, 200, 114, 0.48)',
                inputColor: '#FAF2E1',
                inputRadius: 8,
                cardBg: 'rgba(9, 21, 64, 0.72)',
                cardBorder: '1px solid rgba(232, 200, 114, 0.3)',
                cardRadius: 8,
                addBtnBg: 'rgba(27, 44, 193, 0.35)',
                addBtnBorder: '1px dashed rgba(232, 200, 114, 0.55)',
                addBtnColor: '#E8C872',
                removeBtnBg: 'rgba(2, 0, 36, 0.65)',
                removeBtnBorder: '1px solid rgba(232, 200, 114, 0.35)',
                removeBtnColor: '#ABD2FA',
                errorBg: 'rgba(180, 35, 24, 0.28)',
                errorBorder: '1px solid rgba(248, 113, 113, 0.5)',
                errorColor: '#FECACA',
                submitBg: 'linear-gradient(120deg, #1B2CC1 0%, #3850E0 55%, #1B2CC1 100%)',
                submitBorder: '1.5px solid #F6DC9D',
                submitColor: '#FFF9EB',
                submitRadius: 8,
              },
            };

            const t = supportThemeMap[styleKey];
            const isSubmitting = Boolean(bugReportState?.submitting);
            const serverError = String(bugReportState?.error || '').trim();
            const displayError = bugValidationError || serverError;

            let resolvedDeviceInfo = deviceInfo;
            if (!resolvedDeviceInfo && typeof window !== 'undefined' && window.EposNative?.getDeviceDiagnosticsJson) {
              try {
                const rawDiag = window.EposNative.getDeviceDiagnosticsJson();
                resolvedDeviceInfo = typeof rawDiag === 'string' ? JSON.parse(rawDiag) : rawDiag;
              } catch (_) {}
            }
            const deviceLine = formatDeviceDiagnosticsLine(resolvedDeviceInfo, uiStyle);
            const reportsEnabled = Boolean(resolvedDeviceInfo?.reportsEnabled);

            if (!reportsEnabled) {
              const issueTitle = encodeURIComponent('Ошибка в Epos-RE');
              const issueBody = encodeURIComponent(
                `Опишите проблему:\n\nШаги для повторения:\n1. \n\nДиагностика (без личных данных):\n${deviceLine}\n`
              );
              const ghIssueUrl = `https://github.com/1roman7/Epos-RE/issues/new?title=${issueTitle}&body=${issueBody}`;
              const tgUrl = 'https://t.me/lx_lox3';

              const openExternal = (targetUrl) => {
                if (typeof onOpenUrl === 'function') {
                  onOpenUrl(targetUrl);
                } else if (typeof window !== 'undefined' && typeof window.open === 'function') {
                  window.open(targetUrl, '_blank', 'noopener,noreferrer');
                }
              };

              const handleCopyDiag = async () => {
                try {
                  if (navigator?.clipboard?.writeText) {
                    await navigator.clipboard.writeText(deviceLine);
                  } else {
                    const ta = document.createElement('textarea');
                    ta.value = deviceLine;
                    ta.style.position = 'fixed';
                    ta.style.opacity = '0';
                    document.body.appendChild(ta);
                    ta.select();
                    document.execCommand('copy');
                    document.body.removeChild(ta);
                  }
                  onShowToast && onShowToast('Диагностика скопирована');
                } catch (_) {
                  onShowToast && onShowToast('Не удалось скопировать');
                }
              };

              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
                  <div
                    style={{
                      padding: '12px 13px',
                      borderRadius: t.cardRadius,
                      background: t.bannerBg,
                      border: t.bannerBorder,
                      color: t.bannerColor,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 9,
                      minWidth: 0,
                    }}
                  >
                    <div style={{ fontSize: 13, lineHeight: 1.44, fontWeight: 500 }}>
                      Публичная сборка Epos-RE не отправляет отчёты на приватные серверы. Чтобы сообщить об ошибке, создайте задачу в GitHub Issues или напишите в Telegram.
                    </div>
                    <div
                      className="mono"
                      style={{
                        padding: '8px 10px',
                        borderRadius: styleKey === 'pixel' ? 12 : Math.max(6, t.cardRadius - 4),
                        background: t.bannerMetaBg,
                        border: t.bannerMetaBorder,
                        color: t.bannerMetaColor,
                        fontSize: 11.5,
                        fontWeight: 600,
                        lineHeight: 1.38,
                        overflowWrap: 'anywhere',
                      }}
                    >
                      {deviceLine}
                    </div>
                    <div style={{ fontSize: 11, opacity: 0.85, lineHeight: 1.35 }}>
                      Имя, школа, логин и оценки в диагностику не включаются.
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleCopyDiag}
                    className="secondary-btn"
                    style={{
                      width: '100%',
                      padding: '10px 14px',
                      borderRadius: t.submitRadius,
                      fontSize: 13,
                      fontWeight: 700,
                    }}
                  >
                    Скопировать диагностику
                  </button>

                  <button
                    type="button"
                    onClick={() => openExternal(ghIssueUrl)}
                    style={{
                      width: '100%',
                      padding: '12px 16px',
                      borderRadius: t.submitRadius,
                      background: t.submitBg,
                      border: t.submitBorder,
                      color: t.submitColor,
                      fontSize: 13.5,
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 7,
                    }}
                  >
                    Открыть GitHub Issues
                  </button>

                  <button
                    type="button"
                    onClick={() => openExternal(tgUrl)}
                    style={{
                      width: '100%',
                      padding: '11px 16px',
                      borderRadius: t.submitRadius,
                      background: t.chipBg,
                      border: t.chipBorder,
                      color: styleKey === 'guofeng' ? '#E8C872' : 'var(--px-on-surface)',
                      fontSize: 13,
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 7,
                    }}
                  >
                    Написать в Telegram (@lx_lox3)
                  </button>
                </div>
              );
            }

            const clearErrors = () => {
              if (bugValidationError) setBugValidationError('');
              if (invalidLinkIndices.length > 0) setInvalidLinkIndices([]);
              if (serverError && onResetBugReportError) onResetBugReportError();
            };

            const handleBugSubmit = (e) => {
              e.preventDefault();
              if (isSubmitting) return;
              clearErrors();

              const trimmedTitle = bugTitle.trim();
              const trimmedDesc = bugDescription.trim();
              if (!trimmedTitle) {
                setBugValidationError('Укажите краткое название проблемы.');
                return;
              }
              if (!trimmedDesc) {
                setBugValidationError('Опишите проблему и шаги для её повторения.');
                return;
              }

              const badIndices = [];
              let hasDataLink = false;
              const cleanedLinks = [];
              bugPhotoLinks.forEach((rawLink, idx) => {
                const trimmed = String(rawLink || '').trim();
                if (!trimmed) return;
                if (/^data:/i.test(trimmed)) {
                  hasDataLink = true;
                  badIndices.push(idx);
                  return;
                }
                if (!isValidHttpUrl(trimmed)) {
                  badIndices.push(idx);
                  return;
                }
                cleanedLinks.push(trimmed);
              });

              if (badIndices.length > 0) {
                setInvalidLinkIndices(badIndices);
                setBugValidationError(
                  hasDataLink
                    ? 'Ссылки формата data: запрещены. Используйте обычную ссылку, начинающуюся с http:// или https://'
                    : 'Каждая ссылка на скриншот должна начинаться строго с http:// или https:// (до 500 символов, без пробелов).'
                );
                return;
              }

              if (cleanedLinks.length > 5) {
                setBugValidationError('Можно прикрепить не более 5 ссылок на скриншоты.');
                return;
              }

              if (!onSubmitBugReport) {
                setBugValidationError('Отправка отчётов временно недоступна.');
                return;
              }

              onSubmitBugReport({
                category: bugCategory,
                title: trimmedTitle,
                description: trimmedDesc,
                photoLinks: cleanedLinks,
              });
            };

            return (
              <form
                noValidate
                onSubmit={handleBugSubmit}
                style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}
              >
                {/* 1. Инфо-плашка об анонимности и техданных */}
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: t.cardRadius,
                    background: t.bannerBg,
                    border: t.bannerBorder,
                    color: t.bannerColor,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    minWidth: 0,
                  }}
                >
                  <div style={{ fontSize: 12.2, lineHeight: 1.42, fontWeight: 500 }}>
                    Отчёт полностью анонимный: имя, школа, логин и оценки не отправляются. Автоматически прикладываются только модель устройства, версия Android, версия приложения и стиль.
                  </div>
                  <div
                    className="mono"
                    style={{
                      padding: '6px 9px',
                      borderRadius: styleKey === 'pixel' ? 12 : Math.max(6, t.cardRadius - 4),
                      background: t.bannerMetaBg,
                      border: t.bannerMetaBorder,
                      color: t.bannerMetaColor,
                      fontSize: 11,
                      fontWeight: 600,
                      lineHeight: 1.35,
                      overflowWrap: 'anywhere',
                    }}
                  >
                    {deviceLine}
                  </div>
                </div>

                {/* 2. Категория проблемы */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: t.labelColor }}>
                    Суть проблемы
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, minWidth: 0 }}>
                    {BUG_CATEGORIES.map((cat) => {
                      const active = bugCategory === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          disabled={isSubmitting}
                          aria-pressed={active}
                          onClick={() => {
                            setBugCategory(cat);
                            clearErrors();
                          }}
                          style={{
                            padding: '6px 11px',
                            borderRadius: t.chipRadius,
                            background: active ? t.chipActiveBg : t.chipBg,
                            border: active ? t.chipActiveBorder : t.chipBorder,
                            color: active ? t.chipActiveColor : t.chipColor,
                            fontSize: 12,
                            fontWeight: active ? 700 : 500,
                            lineHeight: 1.25,
                            textAlign: 'left',
                            opacity: isSubmitting ? 0.72 : 1,
                          }}
                        >
                          {cat}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Название проблемы */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <label htmlFor="epos-bug-title" style={{ fontSize: 12, fontWeight: 700, color: t.labelColor }}>
                      Название проблемы *
                    </label>
                    <span className="tabular" style={{ fontSize: 11, color: t.subColor }}>
                      {bugTitle.length}/140
                    </span>
                  </div>
                  <input
                    id="epos-bug-title"
                    type="text"
                    required
                    maxLength={140}
                    disabled={isSubmitting}
                    placeholder="Краткое название (например: вылет при открытии ДЗ)"
                    value={bugTitle}
                    onChange={(e) => {
                      setBugTitle(e.target.value);
                      clearErrors();
                    }}
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '10px 12px',
                      borderRadius: t.inputRadius,
                      border: t.inputBorder,
                      background: t.inputBg,
                      color: t.inputColor,
                      fontSize: 13.5,
                    }}
                  />
                </div>

                {/* 4. Описание проблемы */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <label htmlFor="epos-bug-desc" style={{ fontSize: 12, fontWeight: 700, color: t.labelColor }}>
                      Описание проблемы *
                    </label>
                    <span className="tabular" style={{ fontSize: 11, color: t.subColor }}>
                      {bugDescription.length}/4000
                    </span>
                  </div>
                  <textarea
                    id="epos-bug-desc"
                    rows={4}
                    required
                    maxLength={4000}
                    disabled={isSubmitting}
                    placeholder="Что именно пошло не так и как повторить ошибку..."
                    value={bugDescription}
                    onChange={(e) => {
                      setBugDescription(e.target.value);
                      clearErrors();
                    }}
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '10px 12px',
                      borderRadius: t.inputRadius,
                      border: t.inputBorder,
                      background: t.inputBg,
                      color: t.inputColor,
                      fontSize: 13.5,
                      lineHeight: 1.45,
                      resize: 'vertical',
                    }}
                  />
                </div>

                {/* 5. Фото / скриншоты ссылками */}
                <div
                  style={{
                    padding: '10px 11px',
                    borderRadius: t.cardRadius,
                    background: t.cardBg,
                    border: t.cardBorder,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    minWidth: 0,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: t.labelColor }}>
                      Скриншоты и фото (ссылками)
                    </span>
                    <span className="tabular" style={{ fontSize: 11, color: t.subColor }}>
                      до 5 ссылок
                    </span>
                  </div>
                  <div style={{ fontSize: 11.5, lineHeight: 1.38, color: t.subColor }}>
                    Скриншоты прикрепляются только ссылками (Imgur, Яндекс Диск, Google Диск и др.) — чтобы не нагружать сервер, файлы напрямую не загружаются.
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                    {bugPhotoLinks.map((linkVal, idx) => {
                      const isInvalid = invalidLinkIndices.includes(idx);
                      const canRemove = bugPhotoLinks.length > 1 || Boolean(String(linkVal || '').trim());
                      return (
                        <div
                          key={idx}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            minWidth: 0,
                            padding: isInvalid ? 2 : 0,
                            borderRadius: isInvalid ? t.inputRadius : 0,
                            border: isInvalid ? t.errorBorder : 'none',
                            background: isInvalid ? t.errorBg : 'transparent',
                          }}
                        >
                          <input
                            type="text"
                            inputMode="url"
                            maxLength={500}
                            disabled={isSubmitting}
                            aria-label={`Ссылка на скриншот ${idx + 1}`}
                            placeholder="https://imgur.com/... или https://disk.yandex.ru/..."
                            value={linkVal}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              setBugPhotoLinks((prev) => prev.map((item, i) => (i === idx ? nextVal : item)));
                              clearErrors();
                            }}
                            style={{
                              flex: 1,
                              minWidth: 0,
                              boxSizing: 'border-box',
                              padding: '8px 10px',
                              borderRadius: Math.max(6, t.inputRadius - 2),
                              border: t.inputBorder,
                              background: t.inputBg,
                              color: t.inputColor,
                              fontSize: 13,
                            }}
                          />
                          {canRemove && (
                            <button
                              type="button"
                              disabled={isSubmitting}
                              aria-label={`Удалить ссылку ${idx + 1}`}
                              onClick={() => {
                                clearErrors();
                                setBugPhotoLinks((prev) => {
                                  if (prev.length <= 1) return [''];
                                  return prev.filter((_, i) => i !== idx);
                                });
                              }}
                              style={{
                                width: 32,
                                height: 32,
                                flexShrink: 0,
                                borderRadius: styleKey === 'pixel' ? 999 : 8,
                                background: t.removeBtnBg,
                                border: t.removeBtnBorder,
                                color: t.removeBtnColor,
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              <IconClose size={14} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {bugPhotoLinks.length < 5 && (
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => {
                        clearErrors();
                        setBugPhotoLinks((prev) => (prev.length < 5 ? [...prev, ''] : prev));
                      }}
                      style={{
                        alignSelf: 'flex-start',
                        padding: '6px 12px',
                        borderRadius: t.chipRadius,
                        background: t.addBtnBg,
                        border: t.addBtnBorder,
                        color: t.addBtnColor,
                        fontSize: 12,
                        fontWeight: 700,
                        opacity: isSubmitting ? 0.65 : 1,
                      }}
                    >
                      + Добавить ссылку
                    </button>
                  )}
                </div>

                {/* Ошибка валидации или отправки */}
                {displayError && (
                  <div
                    role="alert"
                    style={{
                      padding: '9px 12px',
                      borderRadius: styleKey === 'pixel' ? 14 : t.cardRadius,
                      background: t.errorBg,
                      border: t.errorBorder,
                      color: t.errorColor,
                      fontSize: 12.5,
                      fontWeight: 600,
                      lineHeight: 1.38,
                      overflowWrap: 'anywhere',
                    }}
                  >
                    {displayError}
                  </div>
                )}

                {/* 6. Кнопка отправки */}
                <button
                  type="submit"
                  disabled={isSubmitting}
                  style={{
                    width: '100%',
                    padding: '12px 16px',
                    borderRadius: t.submitRadius,
                    background: t.submitBg,
                    border: t.submitBorder,
                    color: t.submitColor,
                    fontSize: 13.5,
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    opacity: isSubmitting ? 0.72 : 1,
                    cursor: isSubmitting ? 'not-allowed' : 'pointer',
                  }}
                >
                  {isSubmitting ? 'Отправка отчёта...' : 'Отправить отчёт анонимно'}
                </button>
              </form>
            );
          })()}

          {/* 7. STYLE INFO */}
          {modal.type === 'styleInfo' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 13.5, lineHeight: 1.5 }}>
                {modal.styleItem.active
                  ? 'Стиль «Нефрит и Киноварь» сейчас активен. После утверждения этого стиля будут добавлены остальные варианты оформления в настройки ЭПОС.'
                  : `Слот «${modal.styleItem.name}» будет добавлен после утверждения текущего стиля.`}
              </div>
              <button className="primary-btn" onClick={closeAndReset}>
                Понятно
              </button>
            </div>
          )}
    </>
  );

  return (
    <div className="sheet-backdrop" onClick={closeAndReset}>
      <div
        className={`sheet-panel${modal.type === 'homeworkHistory' ? ' sheet-panel--history' : ''}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sheet-header">
          <div style={{ minWidth: 0 }}>
            <div
              className={modal.type === 'homeworkHistory' && uiStyle === 'guofeng' ? 'gf-serif' : undefined}
              style={{ fontSize: modal.type === 'homeworkHistory' && uiStyle === 'guofeng' ? 18 : 15.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
            >
              {modal.type === 'lesson' && modal.lesson.subject}
              {modal.type === 'homeworkHistory' && (modal.lesson?.subject || hwHistory?.subjectName || 'История ДЗ')}
              {modal.type === 'notifications' && (activeChatId ? 'Чат' : 'Уведомления и чаты')}
              {modal.type === 'material' && modal.material.title}
              {modal.type === 'qr' && 'Электронный пропуск СКУД'}
              {modal.type === 'voice' && 'Алиса и Маруся · Кодовое слово'}
              {modal.type === 'support' && 'Сообщить об ошибке'}
              {modal.type === 'styleInfo' && `Оформление: ${modal.styleItem.name}`}
            </div>
            {modal.type === 'lesson' && (
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                {modal.dayMeta.num} {modal.dayMeta.month} · {modal.lesson.timeStart}–{modal.lesson.timeEnd} · {modal.lesson.room}
              </div>
            )}
            {modal.type === 'homeworkHistory' && (
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                История домашнего задания
                {hwHistory?.loading
                  ? ' · синхронизация...'
                  : ` · ${(hwHistory?.items || modal.items || []).length} зап.`}
              </div>
            )}
          </div>
          <button className="icon-btn" style={{ width: 32, height: 32 }} onClick={closeAndReset} aria-label="Закрыть">
            <IconClose size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="sheet-body">{sheetBody}</div>
      </div>
    </div>
  );
}
