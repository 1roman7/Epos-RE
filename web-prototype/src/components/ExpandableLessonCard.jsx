import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { formatMarkValue, getGradeClass } from '../utils/gradeFormat';
import HomeworkDraftComposer from './HomeworkDraftComposer';
import { IconCheck, IconChevron, IconDownload, IconPaperclip } from './Icons';

/**
 * Tracks selected day ISO transitions so switching to an earlier day glides left->right
 * and switching to a later day glides right->left, without re-triggering on card taps,
 * background updates, or dropping directions under React.StrictMode double-renders.
 */
export function useDaySlideDirection(dayIso) {
  const prevRef = useRef(dayIso);
  const activeDirRef = useRef('');

  let cls = activeDirRef.current;
  if (prevRef.current && dayIso && prevRef.current !== dayIso) {
    cls = dayIso > prevRef.current ? 'epos-day-next' : 'epos-day-prev';
  }

  useEffect(() => {
    if (prevRef.current && dayIso && prevRef.current !== dayIso) {
      activeDirRef.current = dayIso > prevRef.current ? 'epos-day-next' : 'epos-day-prev';
    }
    prevRef.current = dayIso;
  }, [dayIso]);

  return cls;
}

const VARIANT_PALETTES = {
  guofeng: {
    boxBg: 'rgba(6, 15, 50, 0.72)',
    boxBorder: 'rgba(232, 200, 114, 0.36)',
    textMain: '#F2F8FF',
    textSub: '#D8EBFF',
    textMuted: '#88C5D0',
    chipBg: 'rgba(27, 44, 193, 0.36)',
    chipBorder: 'rgba(232, 200, 114, 0.45)',
    hwBg: 'rgba(250, 242, 223, 0.94)',
    hwBorder: '#D8AA57',
    hwText: '#1E1712',
    inputBg: 'rgba(9, 21, 64, 0.92)',
    inputBorder: 'rgba(232, 200, 114, 0.48)',
    btnBg: '#1B2CC1',
    btnText: '#FFF8E6',
    accent: '#E8C872',
    radius: 10,
  },
  pixel: {
    boxBg: 'var(--exp-box-bg)',
    boxBorder: 'var(--exp-box-border)',
    textMain: 'var(--exp-text-main)',
    textSub: 'var(--exp-text-sub)',
    textMuted: 'var(--exp-text-muted)',
    chipBg: 'var(--exp-chip-bg)',
    chipBorder: 'var(--exp-chip-border)',
    hwBg: 'var(--exp-hw-bg)',
    hwBorder: 'var(--exp-hw-border)',
    inputBg: 'var(--exp-input-bg)',
    inputBorder: 'var(--exp-input-border)',
    btnBg: 'var(--exp-btn-bg)',
    btnText: 'var(--exp-btn-text)',
    accent: 'var(--exp-accent)',
    radius: 16,
  },
};

function IconHistory({ size = 14 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

function getHomeworkHistoryBtnStyle(variant) {
  if (variant === 'guofeng') {
    return {
      borderRadius: 14,
      background: 'linear-gradient(135deg, rgba(27, 44, 193, 0.48), rgba(9, 21, 64, 0.88))',
      border: '1px solid rgba(232, 200, 114, 0.52)',
      color: '#F6DC9D',
    };
  }
  return {
    borderRadius: 999,
    background: 'var(--px-secondary-container, var(--exp-chip-bg))',
    border: '1px solid var(--px-outline-variant, var(--exp-box-border))',
    color: 'var(--px-on-secondary-container, var(--exp-text-main))',
  };
}

function ExpandableLessonDetailsBody({
  lesson,
  dayMeta,
  variant,
  gradeScale,
  onToggleHomeworkDone,
  onAddHomeworkComment,
  onAttachHomeworkFile,
  onDownloadAttachment,
  onOpenUrl,
  onOpenGradeToast,
  onOpenHomeworkHistory,
}) {
  const [commentText, setCommentText] = useState('');
  const pal = VARIANT_PALETTES[variant] || VARIANT_PALETTES.pixel;
  const hairline = '1px solid';
  const hw = lesson.homework;
  const hasTopic = Boolean(lesson.topic && String(lesson.topic).trim());
  const hwText = hw?.text ? String(hw.text).trim() : '';
  const hasHwText = Boolean(hwText);
  const attachments = hw?.attachments || [];
  const comments = hw?.comments || [];
  const pillRadius = 999;
  const controlRadius = Math.max(8, pal.radius - 4);
  const historyBtnStyle = getHomeworkHistoryBtnStyle(variant);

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
    }
  };

  return (
    <div style={{ paddingTop: 10, paddingBottom: 2, minWidth: 0, maxWidth: '100%' }}>
      <div
        style={{
          paddingTop: 10,
          borderTop: `${hairline} ${pal.boxBorder}`,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          minWidth: 0,
          maxWidth: '100%',
        }}
      >
        {/* Real Lesson Topic (omitted cleanly when absent) */}
        {hasTopic && (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: pal.radius,
              background: pal.boxBg,
              border: `${hairline} ${pal.boxBorder}`,
              minWidth: 0,
              maxWidth: '100%',
            }}
          >
            <div style={{ fontSize: 10, fontWeight: 700, color: pal.accent, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Тема урока
            </div>
            <div style={{ fontSize: 13, fontWeight: 500, color: pal.textMain, marginTop: 3, lineHeight: 1.44, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
              {lesson.topic}
            </div>
          </div>
        )}

        {/* Meta details (time, format, room, teacher/group, cancelled/replaced) */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, minWidth: 0, maxWidth: '100%' }}>
          <span
            className="tabular"
            style={{
              fontSize: 11.5,
              fontWeight: 600,
              padding: '4px 10px',
              borderRadius: pillRadius,
              background: pal.chipBg,
              border: `${hairline} ${pal.chipBorder}`,
              color: pal.textSub,
              maxWidth: '100%',
            }}
          >
            {lesson.timeStart}–{lesson.timeEnd}
          </span>
          {lesson.isRemote && (
            <span
              style={{
                fontSize: 11.5,
                fontWeight: 700,
                padding: '4px 10px',
                borderRadius: pillRadius,
                background: variant === 'guofeng' ? 'rgba(0, 212, 255, 0.20)' : 'rgba(6, 182, 212, 0.16)',
                border: variant === 'guofeng' ? '1px solid rgba(72, 224, 255, 0.58)' : '1px solid rgba(6, 182, 212, 0.45)',
                color: variant === 'guofeng' ? '#8CF0FF' : '#0891B2',
                maxWidth: '100%',
                overflowWrap: 'anywhere',
              }}
            >
              Формат: Дистанционный
            </span>
          )}
          {!lesson.isRemote && lesson.isElectronic && (
            <span
              style={{
                fontSize: 11.5,
                fontWeight: 700,
                padding: '4px 10px',
                borderRadius: pillRadius,
                background: 'rgba(139, 92, 246, 0.16)',
                border: '1px solid rgba(139, 92, 246, 0.42)',
                color: variant === 'guofeng' ? '#D8EBFF' : '#7C3AED',
                maxWidth: '100%',
                overflowWrap: 'anywhere',
              }}
            >
              Формат: Электронная форма
            </span>
          )}
          {lesson.room && (
            <span
              style={{
                fontSize: 11.5,
                padding: '4px 10px',
                borderRadius: pillRadius,
                background: pal.chipBg,
                border: `${hairline} ${pal.chipBorder}`,
                color: pal.textSub,
                maxWidth: '100%',
                overflowWrap: 'anywhere',
                wordBreak: 'break-word',
              }}
            >
              {lesson.room}
            </span>
          )}
          {lesson.teacher && (
            <span
              style={{
                fontSize: 11.5,
                padding: '4px 10px',
                borderRadius: pillRadius,
                background: pal.chipBg,
                border: `${hairline} ${pal.chipBorder}`,
                color: pal.textSub,
                maxWidth: '100%',
                overflowWrap: 'anywhere',
                wordBreak: 'break-word',
              }}
            >
              Преподаватель: {lesson.teacher}
            </span>
          )}
          {lesson.groupName && lesson.groupName !== lesson.teacher && (
            <span
              style={{
                fontSize: 11.5,
                padding: '4px 10px',
                borderRadius: pillRadius,
                background: pal.chipBg,
                border: `${hairline} ${pal.chipBorder}`,
                color: pal.textMuted,
                maxWidth: '100%',
                overflowWrap: 'anywhere',
                wordBreak: 'break-word',
              }}
            >
              {lesson.groupName}
            </span>
          )}
          {lesson.cancelled && (
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                padding: '4px 10px',
                borderRadius: pillRadius,
                background: 'rgba(255, 77, 94, 0.16)',
                border: '1px solid rgba(255, 77, 94, 0.4)',
                color: '#FF4D5E',
                maxWidth: '100%',
              }}
            >
              Урок отменён
            </span>
          )}
          {lesson.replaced && (
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                padding: '4px 10px',
                borderRadius: pillRadius,
                background: 'rgba(245, 158, 11, 0.16)',
                border: '1px solid rgba(245, 158, 11, 0.45)',
                color: '#F59E0B',
                maxWidth: '100%',
              }}
            >
              Замена
            </span>
          )}
        </div>

        {/* Video Call Link (when EPOS returns VK / Sferum call URL) */}
        {lesson.vkCallUrl && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (onOpenUrl) onOpenUrl(lesson.vkCallUrl);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              width: '100%',
              minWidth: 0,
              maxWidth: '100%',
              padding: '9px 13px',
              borderRadius: pillRadius,
              background: variant === 'guofeng' ? 'rgba(0, 212, 255, 0.18)' : 'rgba(6, 182, 212, 0.14)',
              border: variant === 'guofeng' ? '1px solid rgba(72, 224, 255, 0.55)' : '1px solid rgba(6, 182, 212, 0.42)',
              color: variant === 'guofeng' ? '#8CF0FF' : '#0891B2',
              fontSize: 12.5,
              fontWeight: 700,
              textAlign: 'left',
            }}
          >
            <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>Подключиться к видеозвонку</span>
            <IconChevron dir="right" size={13} />
          </button>
        )}

        {/* Grades Detail */}
        {lesson.grades && lesson.grades.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0 }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: pal.textMuted, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Оценки за урок
            </div>
            {lesson.grades.map((g, gi) => (
              <button
                key={g.id || gi}
                type="button"
                onClick={() => onOpenGradeToast && onOpenGradeToast(lesson.subject, g)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 9,
                  padding: '7px 10px',
                  borderRadius: pal.radius,
                  background: pal.boxBg,
                  border: `${hairline} ${pal.boxBorder}`,
                  textAlign: 'left',
                  minWidth: 0,
                }}
              >
                <span className={`grade-pill ${getGradeClass(g.val)}`}>
                  {formatMarkValue(g, gradeScale)}
                  {g.weight > 1 && <span className="grade-weight">×{g.weight}</span>}
                </span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: pal.textMain, overflowWrap: 'anywhere' }}>
                    {g.form || 'Оценка'} {g.weight > 1 ? `· вес ×${g.weight}` : ''}
                  </div>
                  {g.comment && (
                    <div style={{ fontSize: 11.5, color: pal.textMuted, marginTop: 1, overflowWrap: 'anywhere' }}>
                      {g.comment}
                    </div>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}

        {/* Homework Full Panel */}
        {hw ? (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: pal.radius,
              background: pal.hwBg,
              border: `${hairline} ${pal.hwBorder}`,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              minWidth: 0,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: pal.hwText || pal.accent, minWidth: 0, overflowWrap: 'anywhere' }}>
                Домашнее задание
              </span>
              <button
                type="button"
                onClick={() => onToggleHomeworkDone && onToggleHomeworkDone(dayMeta.iso, lesson.id, hw)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '4px 10px',
                  borderRadius: pillRadius,
                  fontSize: 11.5,
                  fontWeight: 600,
                  background: hw.done ? 'rgba(18, 184, 122, 0.16)' : pal.chipBg,
                  color: hw.done ? '#12B87A' : pal.hwText || pal.textMain,
                  border: `1px solid ${hw.done ? 'rgba(18, 184, 122, 0.45)' : pal.chipBorder}`,
                }}
              >
                <IconCheck size={12} />
                {hw.done ? 'Выполнено' : 'Отметить ДЗ'}
              </button>
            </div>

            {hasHwText && (
              <div
                style={{
                  fontSize: 13,
                  lineHeight: 1.44,
                  color: pal.hwText || pal.textMain,
                  textDecoration: hw.done ? 'line-through' : 'none',
                  opacity: hw.done ? 0.72 : 1,
                  overflowWrap: 'anywhere',
                  wordBreak: 'break-word',
                  minWidth: 0,
                  maxWidth: '100%',
                }}
              >
                {hw.text}
              </div>
            )}

            {/* Attachments + Multi-File Draft Composer */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, maxWidth: '100%' }}>
              {attachments.length > 0 && (
                <>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 5,
                      fontSize: hasHwText ? 11 : 12.5,
                      fontWeight: hasHwText ? 700 : 600,
                      color: pal.hwText || pal.textSub,
                    }}
                  >
                    <IconPaperclip size={hasHwText ? 11 : 13} />
                    <span>Файлы к заданию{attachments.length > 1 ? ` (${attachments.length})` : ''}</span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', minWidth: 0, maxWidth: '100%' }}>
                    {attachments.map((rawFile, fIdx) => {
                      const file =
                        typeof rawFile === 'string'
                          ? { id: rawFile, name: rawFile, url: '', isExternal: false }
                          : rawFile;
                      const fileName = file?.name || `Файл ${fIdx + 1}`;
                      const isExt = Boolean(file?.isExternal);
                      return (
                        <button
                          key={file?.id || fIdx}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAttachmentClick(file);
                          }}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            minWidth: 0,
                            maxWidth: '100%',
                            padding: '5px 10px',
                            borderRadius: pillRadius,
                            background: pal.chipBg,
                            border: `${hairline} ${pal.chipBorder}`,
                            fontSize: 11.5,
                            color: pal.hwText || pal.textSub,
                          }}
                        >
                          <IconPaperclip size={11} />
                          <span style={{ minWidth: 0, flex: '1 1 auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {fileName}
                          </span>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 2,
                              fontSize: 10.5,
                              fontWeight: 700,
                              color: pal.hwText ? '#14237A' : pal.accent,
                              flexShrink: 0,
                            }}
                          >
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
                dayIso={dayMeta?.iso}
                variant={variant}
                accent={pal.accent}
                pal={pal}
                pillRadius={pillRadius}
                controlRadius={controlRadius}
                onAttachFallback={onAttachHomeworkFile}
              />
            </div>

            {/* Comments */}
            {comments.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {comments.map((c, cIdx) => (
                  <div
                    key={c.id || cIdx}
                    style={{
                      padding: '6px 9px',
                      borderRadius: controlRadius,
                      background: pal.chipBg,
                      border: `${hairline} ${pal.chipBorder}`,
                      fontSize: 12,
                      color: pal.hwText || pal.textSub,
                      overflowWrap: 'anywhere',
                      wordBreak: 'break-word',
                      minWidth: 0,
                      maxWidth: '100%',
                    }}
                  >
                    <strong>{c.author}:</strong> {c.text}
                  </div>
                ))}
              </div>
            )}

            {/* Add Homework Comment */}
            {onAddHomeworkComment && hw.homeworkEntryId > 0 && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const trimmed = commentText.trim();
                  if (!trimmed) return;
                  onAddHomeworkComment(hw, trimmed);
                  setCommentText('');
                }}
                style={{ display: 'flex', gap: 6, marginTop: 2 }}
              >
                <input
                  type="text"
                  placeholder="Комментарий к заданию..."
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    padding: '8px 10px',
                    borderRadius: controlRadius,
                    border: `${hairline} ${pal.inputBorder}`,
                    background: pal.inputBg,
                    color: pal.textMain,
                    fontSize: 12.5,
                  }}
                />
                <button
                  type="submit"
                  style={{
                    padding: '8px 12px',
                    borderRadius: controlRadius,
                    background: pal.btnBg,
                    color: pal.btnText,
                    fontSize: 12,
                    fontWeight: 600,
                    flexShrink: 0,
                  }}
                >
                  Отпр.
                </button>
              </form>
            )}
          </div>
        ) : (
          <div style={{ fontSize: 12, color: pal.textMuted }}>
            Домашнее задание не задано
          </div>
        )}

        <button
          type="button"
          className="epos-hw-history-btn"
          onClick={(e) => {
            e.stopPropagation();
            if (onOpenHomeworkHistory) onOpenHomeworkHistory(lesson, dayMeta);
          }}
          style={historyBtnStyle}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, minWidth: 0, overflowWrap: 'anywhere' }}>
            <IconHistory size={14} />
            <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>История домашнего задания</span>
          </span>
          <IconChevron dir="right" size={13} />
        </button>
      </div>
    </div>
  );
}

/**
 * Synchronizes preview collapse and details expansion onto the exact same paint frame:
 * - On open: mounts details lazily at `0fr` first while holding `visualOpen = false`, then
 *   flips `visualOpen = true` on the next `rAF` so preview collapse and body expand start together.
 * - On close: flips `visualOpen = false` synchronously before paint while keeping DOM mounted 280ms.
 */
export function useSyncedExpand(expanded, closeDelayMs = 280) {
  const isOpen = Boolean(expanded);
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [visualOpen, setVisualOpen] = useState(isOpen);
  const shouldRenderRef = useRef(isOpen);

  useLayoutEffect(() => {
    if (isOpen) {
      shouldRenderRef.current = true;
      setShouldRender(true);
      return undefined;
    }
    setVisualOpen(false);
    if (!shouldRenderRef.current) return undefined;
    const collapseTimer = setTimeout(() => {
      shouldRenderRef.current = false;
      setShouldRender(false);
    }, closeDelayMs);
    return () => clearTimeout(collapseTimer);
  }, [isOpen, closeDelayMs]);

  useEffect(() => {
    if (!isOpen || !shouldRender || visualOpen) return undefined;
    if (typeof requestAnimationFrame !== 'function') {
      setVisualOpen(true);
      return undefined;
    }
    const rafId = requestAnimationFrame(() => setVisualOpen(true));
    return () => {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
    };
  }, [isOpen, shouldRender, visualOpen]);

  return { shouldRender, visualOpen };
}

/**
 * Shared animated 0fr -> 1fr expandable panel with lazy-mounted children
 * and single-rAF transition trigger (zero forced synchronous reflow).
 */
export function ExpandablePanel({
  expanded = false,
  mounted,
  children,
  className = '',
  onClick,
  panelRef,
}) {
  const isControlledMounted = typeof mounted === 'boolean';
  const internal = useSyncedExpand(isControlledMounted ? false : expanded);
  const shouldRender = isControlledMounted ? mounted : internal.shouldRender;
  const animOpen = isControlledMounted ? Boolean(expanded) : internal.visualOpen;

  return (
    <div
      ref={panelRef}
      data-lazy="true"
      className={`epos-exp-body-wrap ${animOpen ? 'is-open' : ''} ${className}`.trim()}
      aria-hidden={!animOpen}
      onClick={(e) => {
        e.stopPropagation();
        if (onClick) onClick(e);
      }}
    >
      <div className="epos-exp-body-inner">
        {shouldRender ? children : null}
      </div>
    </div>
  );
}

/**
 * Shared animated in-place expandable details panel with LAZY-MOUNTED inner DOM.
 * When collapsed, heavy forms, inputs, attachments and descriptions are NOT kept in DOM,
 * eliminating scroll/render stalls across long schedules.
 * Supports explicit `expanded`/`mounted` props and legacy `.epos-exp-card.is-expanded` class.
 */
export function ExpandableLessonDetails({
  lesson,
  dayMeta,
  variant = 'pixel',
  gradeScale = 'five',
  expanded,
  mounted,
  onToggleHomeworkDone,
  onAddHomeworkComment,
  onAttachHomeworkFile,
  onDownloadAttachment,
  onOpenUrl,
  onOpenGradeToast,
  onOpenHomeworkHistory,
}) {
  const wrapRef = useRef(null);
  const hasExplicitProp = typeof expanded === 'boolean';
  const [observedOpen, setObservedOpen] = useState(false);

  useLayoutEffect(() => {
    if (hasExplicitProp) return undefined;
    const node = wrapRef.current;
    const card = node?.closest?.('.epos-exp-card');
    if (!card) {
      setObservedOpen(true);
      return undefined;
    }
    const sync = () => setObservedOpen(card.classList.contains('is-expanded'));
    sync();
    if (typeof MutationObserver === 'undefined') return undefined;
    const obs = new MutationObserver(sync);
    obs.observe(card, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, [hasExplicitProp]);

  const isOpen = hasExplicitProp ? expanded : observedOpen;

  return (
    <ExpandablePanel expanded={isOpen} mounted={mounted} panelRef={wrapRef}>
      <ExpandableLessonDetailsBody
        lesson={lesson}
        dayMeta={dayMeta}
        variant={variant}
        gradeScale={gradeScale}
        onToggleHomeworkDone={onToggleHomeworkDone}
        onAddHomeworkComment={onAddHomeworkComment}
        onAttachHomeworkFile={onAttachHomeworkFile}
        onDownloadAttachment={onDownloadAttachment}
        onOpenUrl={onOpenUrl}
        onOpenGradeToast={onOpenGradeToast}
        onOpenHomeworkHistory={onOpenHomeworkHistory}
      />
    </ExpandablePanel>
  );
}
