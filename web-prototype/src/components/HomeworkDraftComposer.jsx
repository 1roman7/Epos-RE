import React from 'react';
import {
  MAX_HOMEWORK_ATTACHMENTS,
  formatHomeworkFileSize,
  getHomeworkDraftKey,
  removeDraft,
  setAnswerComment,
  useHomeworkDraft,
} from '../utils/homeworkDraftStore';
import { IconClose, IconPaperclip } from './Icons';

function getFileExtLabel(name, mime) {
  const cleanName = String(name || '').trim();
  const dotMatch = cleanName.match(/\.([a-z0-9]{1,5})$/i);
  if (dotMatch) return dotMatch[1].toUpperCase();
  const m = String(mime || '').toLowerCase();
  if (m.includes('pdf')) return 'PDF';
  if (m.includes('word') || m.includes('document')) return 'DOC';
  if (m.includes('sheet') || m.includes('excel')) return 'XLS';
  if (m.includes('presentation') || m.includes('powerpoint')) return 'PPT';
  if (m.includes('zip') || m.includes('rar') || m.includes('7z') || m.includes('archive')) return 'ZIP';
  if (m.startsWith('image/')) return 'IMG';
  if (m.startsWith('video/')) return 'VID';
  if (m.startsWith('audio/')) return 'AUD';
  return 'FILE';
}

function getComposerTheme({ variant, pillRadius, controlRadius, isModal }) {
  if (variant === 'guofeng' && !isModal) {
    return {
      trayBg: 'rgba(255, 250, 238, 0.82)',
      trayBorder: '1px solid rgba(216, 170, 87, 0.78)',
      trayRadius: controlRadius ? Math.max(8, controlRadius + 2) : 10,
      itemBg: 'rgba(255, 253, 247, 0.94)',
      itemBorder: '1px solid rgba(216, 170, 87, 0.55)',
      itemRadius: 8,
      thumbBg: 'rgba(27, 44, 193, 0.12)',
      thumbBorder: '1px solid rgba(27, 44, 193, 0.24)',
      thumbColor: '#1B2CC1',
      titleColor: '#1E1712',
      subColor: '#6E502C',
      accentText: '#14237A',
      removeBg: 'rgba(27, 44, 193, 0.08)',
      removeBorder: '1px solid rgba(27, 44, 193, 0.24)',
      removeColor: '#1B2CC1',
      inputBg: 'rgba(9, 21, 64, 0.92)',
      inputBorder: '1px solid rgba(216, 170, 87, 0.6)',
      inputColor: '#FAF2E1',
      inputRadius: controlRadius || 8,
      dashedBtnBg: 'rgba(27, 44, 193, 0.06)',
      dashedBtnBorder: '1px dashed #1B2CC1',
      dashedBtnColor: '#1B2CC1',
      secondaryBtnBg: 'rgba(27, 44, 193, 0.10)',
      secondaryBtnBorder: '1px solid rgba(27, 44, 193, 0.32)',
      secondaryBtnColor: '#14237A',
      submitBg: 'linear-gradient(135deg, #1B2CC1, #2F46DA)',
      submitBorder: '1px solid #D8AA57',
      submitColor: '#FFF8E6',
      btnRadius: pillRadius || 999,
      errorBg: 'rgba(180, 35, 24, 0.12)',
      errorBorder: '1px solid rgba(180, 35, 24, 0.36)',
      errorColor: '#991B1B',
    };
  }

  if (variant === 'guofeng' && isModal) {
    return {
      trayBg: 'rgba(9, 21, 64, 0.78)',
      trayBorder: '1px solid rgba(232, 200, 114, 0.46)',
      trayRadius: 10,
      itemBg: 'rgba(2, 0, 36, 0.56)',
      itemBorder: '1px solid rgba(232, 200, 114, 0.32)',
      itemRadius: 8,
      thumbBg: 'rgba(27, 44, 193, 0.48)',
      thumbBorder: '1px solid rgba(232, 200, 114, 0.4)',
      thumbColor: '#F6DC9D',
      titleColor: '#FAF2E1',
      subColor: '#ABD2FA',
      accentText: '#E8C872',
      removeBg: 'rgba(27, 44, 193, 0.42)',
      removeBorder: '1px solid rgba(232, 200, 114, 0.38)',
      removeColor: '#FAF2E1',
      inputBg: 'rgba(9, 21, 64, 0.9)',
      inputBorder: '1px solid rgba(232, 200, 114, 0.48)',
      inputColor: '#FAF2E1',
      inputRadius: 8,
      dashedBtnBg: 'rgba(27, 44, 193, 0.28)',
      dashedBtnBorder: '1px dashed rgba(232, 200, 114, 0.65)',
      dashedBtnColor: '#E8C872',
      secondaryBtnBg: 'rgba(27, 44, 193, 0.36)',
      secondaryBtnBorder: '1px solid rgba(232, 200, 114, 0.45)',
      secondaryBtnColor: '#F6DC9D',
      submitBg: 'linear-gradient(120deg, #1B2CC1, #3850E0)',
      submitBorder: '1px solid #F6DC9D',
      submitColor: '#FFF9EB',
      btnRadius: 8,
      errorBg: 'rgba(180, 35, 24, 0.28)',
      errorBorder: '1px solid rgba(248, 113, 113, 0.5)',
      errorColor: '#FECACA',
    };
  }

  // 'pixel' (default)
  return {
    trayBg: isModal
      ? 'var(--px-surface-container-high, var(--exp-box-bg))'
      : 'var(--px-surface, var(--exp-chip-bg))',
    trayBorder: '1px solid var(--px-outline, var(--exp-box-border))',
    trayRadius: 16,
    itemBg: isModal
      ? 'var(--px-surface, var(--exp-input-bg))'
      : 'var(--px-surface-container, var(--exp-box-bg))',
    itemBorder: '1px solid var(--px-outline-variant, var(--exp-box-border))',
    itemRadius: 12,
    thumbBg: 'var(--px-primary-container, var(--accent-soft))',
    thumbBorder: '1px solid var(--px-outline-variant, var(--border-hairline))',
    thumbColor: 'var(--px-on-primary-container, var(--accent-text))',
    titleColor: 'var(--px-on-surface, var(--text-primary))',
    subColor: 'var(--px-muted, var(--text-muted))',
    accentText: 'var(--px-primary, var(--accent))',
    removeBg: 'var(--px-surface-container-high, var(--bg-surface-muted))',
    removeBorder: '1px solid var(--px-outline, var(--border-hairline))',
    removeColor: 'var(--px-on-surface-variant, var(--text-secondary))',
    inputBg: 'var(--px-surface, var(--exp-input-bg))',
    inputBorder: '1px solid var(--px-outline, var(--exp-input-border))',
    inputColor: 'var(--px-on-surface, var(--text-primary))',
    inputRadius: controlRadius || 12,
    dashedBtnBg: 'transparent',
    dashedBtnBorder: '1px dashed var(--px-primary, var(--accent))',
    dashedBtnColor: 'var(--px-primary, var(--accent))',
    secondaryBtnBg: 'var(--px-secondary-container, var(--bg-surface-muted))',
    secondaryBtnBorder: '1px solid var(--px-outline, var(--border-hairline))',
    secondaryBtnColor: 'var(--px-on-secondary-container, var(--text-primary))',
    submitBg: 'var(--px-primary, var(--accent))',
    submitBorder: 'none',
    submitColor: 'var(--px-on-primary, #FFFFFF)',
    btnRadius: pillRadius || 999,
    errorBg: 'var(--px-error-container, var(--red-soft))',
    errorBorder: '1px solid rgba(239, 68, 68, 0.36)',
    errorColor: 'var(--px-on-error-container, var(--red-text))',
  };
}

function FileBadgeTile({ extLabel, t }) {
  return (
    <div
      style={{
        width: 42,
        height: 42,
        borderRadius: Math.max(6, t.itemRadius - 2),
        background: t.thumbBg,
        border: t.thumbBorder,
        color: t.thumbColor,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 1,
        flexShrink: 0,
      }}
      aria-hidden="true"
    >
      <svg
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M14 2.5H7C5.9 2.5 5 3.4 5 4.5V19.5C5 20.6 5.9 21.5 7 21.5H17C18.1 21.5 19 20.6 19 19.5V7.5L14 2.5Z" />
        <path d="M14 2.5V7.5H19" />
      </svg>
      <span style={{ fontSize: 8.5, fontWeight: 800, letterSpacing: '0.03em', lineHeight: 1 }}>
        {extLabel}
      </span>
    </div>
  );
}

export default function HomeworkDraftComposer({
  hw,
  dayIso,
  variant = 'pixel',
  accent,
  pal,
  pillRadius,
  controlRadius,
  isModal = false,
  onAttachFallback,
}) {
  const draftKey = getHomeworkDraftKey(hw);
  const bucket = useHomeworkDraft(draftKey);

  if (!hw || !draftKey) return null;

  const existingIds = Array.isArray(hw.attachmentIds) ? hw.attachmentIds : [];
  const maxAddable = Math.max(0, MAX_HOMEWORK_ATTACHMENTS - existingIds.length);
  const drafts = Array.isArray(bucket.drafts) ? bucket.drafts : [];
  const uploading = Boolean(bucket.uploading);
  const errorMsg = String(bucket.error || '').trim();
  const progressText =
    String(bucket.progressText || '').trim() ||
    `Загрузка ${Math.max(1, bucket.uploadedCount || 1)}/${bucket.totalCount || drafts.length || 1}...`;
  const commentValue = bucket.commentDirty ? bucket.answerComment : String(hw.comment || '');

  const t = getComposerTheme({ variant, accent, pal, pillRadius, controlRadius, isModal });
  const actions = typeof window !== 'undefined' ? window.__eposHwDraftActions : null;

  const handlePickFiles = (e) => {
    e.stopPropagation();
    if (uploading) return;
    if (actions && typeof actions.pickFiles === 'function') {
      actions.pickFiles(hw, { dayIso, maxAddable, stagedCount: drafts.length });
    } else if (typeof onAttachFallback === 'function') {
      onAttachFallback(hw);
    }
  };

  const handleRemoveDraft = (e, draftId) => {
    e.stopPropagation();
    if (uploading) return;
    if (actions && typeof actions.removeDraft === 'function') {
      actions.removeDraft(draftKey, draftId);
    } else {
      removeDraft(draftKey, draftId);
    }
  };

  const handleCommentChange = (e) => {
    e.stopPropagation();
    setAnswerComment(draftKey, e.target.value);
  };

  const handleSubmitDrafts = (e) => {
    e.stopPropagation();
    if (uploading || drafts.length === 0) return;
    if (actions && typeof actions.submitDrafts === 'function') {
      actions.submitDrafts(hw, commentValue, { dayIso });
    }
  };

  const stopProp = (e) => {
    e.stopPropagation();
  };

  if (drafts.length === 0) {
    return (
      <div
        className="epos-hw-draft-empty"
        onClick={stopProp}
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          gap: 6,
          minWidth: 0,
          maxWidth: '100%',
        }}
      >
        {errorMsg && (
          <div
            style={{
              width: '100%',
              padding: '7px 10px',
              borderRadius: t.itemRadius,
              background: t.errorBg,
              border: t.errorBorder,
              color: t.errorColor,
              fontSize: 12,
              fontWeight: 600,
              overflowWrap: 'anywhere',
            }}
          >
            {errorMsg}
          </div>
        )}
        <button
          type="button"
          className="epos-hw-attach-btn"
          onClick={handlePickFiles}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            maxWidth: '100%',
            padding: '5px 11px',
            borderRadius: t.btnRadius,
            background: t.dashedBtnBg,
            border: t.dashedBtnBorder,
            fontSize: 11.5,
            fontWeight: 600,
            color: t.dashedBtnColor,
            opacity: maxAddable <= 0 ? 0.65 : 1,
          }}
        >
          <IconPaperclip size={11} />
          <span>
            {maxAddable <= 0 ? 'Достигнут лимит файлов (10/10)' : '+ Прикрепить файлы / фото'}
          </span>
        </button>
      </div>
    );
  }

  return (
    <div
      className="epos-hw-draft-tray"
      onClick={stopProp}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        padding: '10px',
        borderRadius: t.trayRadius,
        background: t.trayBg,
        border: t.trayBorder,
        minWidth: 0,
        maxWidth: '100%',
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          minWidth: 0,
          flexWrap: 'wrap',
        }}
      >
        <span style={{ fontSize: 12, fontWeight: 700, color: t.accentText }}>
          К отправке ({drafts.length}/{maxAddable})
        </span>
        {existingIds.length > 0 && (
          <span style={{ fontSize: 11, color: t.subColor }}>
            уже прикреплено: {existingIds.length}/10
          </span>
        )}
      </div>

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          minWidth: 0,
          maxWidth: '100%',
        }}
      >
        {drafts.map((draft) => {
          const extLabel = getFileExtLabel(draft.name, draft.mime);
          return (
            <div
              key={draft.draftId}
              className="epos-hw-draft-item"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 9,
                padding: '6px 8px',
                borderRadius: t.itemRadius,
                background: t.itemBg,
                border: t.itemBorder,
                minWidth: 0,
                maxWidth: '100%',
              }}
            >
              {draft.isImage && draft.previewUrl ? (
                <img
                  src={draft.previewUrl}
                  alt={draft.name}
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: Math.max(6, t.itemRadius - 2),
                    objectFit: 'cover',
                    border: t.thumbBorder,
                    background: t.thumbBg,
                    flexShrink: 0,
                    display: 'block',
                  }}
                />
              ) : (
                <FileBadgeTile extLabel={extLabel} t={t} />
              )}

              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                }}
              >
                <div
                  style={{
                    fontSize: 12.5,
                    fontWeight: 600,
                    lineHeight: 1.3,
                    color: t.titleColor,
                    overflowWrap: 'anywhere',
                    wordBreak: 'break-word',
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }}
                >
                  {draft.name}
                </div>
                <div
                  className="tabular"
                  style={{
                    fontSize: 11,
                    color: t.subColor,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    minWidth: 0,
                  }}
                >
                  <span>{formatHomeworkFileSize(draft.sizeBytes)}</span>
                  {draft.isImage ? <span>· Фото</span> : extLabel ? <span>· {extLabel}</span> : null}
                </div>
              </div>

              <button
                type="button"
                className="epos-hw-draft-remove"
                disabled={uploading}
                onClick={(e) => handleRemoveDraft(e, draft.draftId)}
                aria-label={`Удалить файл ${draft.name}`}
                title="Удалить файл"
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 999,
                  background: t.removeBg,
                  border: t.removeBorder,
                  color: t.removeColor,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  opacity: uploading ? 0.45 : 1,
                  cursor: uploading ? 'default' : 'pointer',
                }}
              >
                <IconClose size={13} />
              </button>
            </div>
          );
        })}
      </div>

      {uploading && (
        <div
          role="status"
          aria-live="polite"
          style={{
            padding: '7px 10px',
            borderRadius: t.itemRadius,
            background: t.itemBg,
            border: t.itemBorder,
            fontSize: 12,
            fontWeight: 600,
            color: t.accentText,
            overflowWrap: 'anywhere',
          }}
        >
          {progressText}
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          style={{
            padding: '7px 10px',
            borderRadius: t.itemRadius,
            background: t.errorBg,
            border: t.errorBorder,
            color: t.errorColor,
            fontSize: 12,
            fontWeight: 600,
            overflowWrap: 'anywhere',
          }}
        >
          {errorMsg}
        </div>
      )}

      <input
        type="text"
        placeholder="Пояснение к ответу (необязательно)..."
        value={commentValue}
        disabled={uploading}
        onClick={stopProp}
        onChange={handleCommentChange}
        style={{
          width: '100%',
          minWidth: 0,
          maxWidth: '100%',
          boxSizing: 'border-box',
          padding: '8px 10px',
          borderRadius: t.inputRadius,
          border: t.inputBorder,
          background: t.inputBg,
          color: t.inputColor,
          fontSize: 12.5,
          opacity: uploading ? 0.72 : 1,
        }}
      />

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          flexWrap: 'wrap',
          minWidth: 0,
        }}
      >
        {drafts.length < maxAddable && (
          <button
            type="button"
            className="epos-hw-draft-add-more"
            disabled={uploading}
            onClick={handlePickFiles}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
              padding: '8px 12px',
              borderRadius: t.btnRadius,
              background: t.secondaryBtnBg,
              border: t.secondaryBtnBorder,
              color: t.secondaryBtnColor,
              fontSize: 12,
              fontWeight: 600,
              opacity: uploading ? 0.5 : 1,
              cursor: uploading ? 'default' : 'pointer',
              maxWidth: '100%',
            }}
          >
            + Добавить ещё
          </button>
        )}

        <button
          type="button"
          className="epos-hw-draft-submit"
          disabled={uploading || drafts.length === 0}
          onClick={handleSubmitDrafts}
          style={{
            flex: '1 1 132px',
            minWidth: 0,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 5,
            padding: '8px 14px',
            borderRadius: t.btnRadius,
            background: t.submitBg,
            border: t.submitBorder,
            color: t.submitColor,
            fontSize: 12.5,
            fontWeight: 700,
            opacity: uploading ? 0.72 : 1,
            cursor: uploading ? 'default' : 'pointer',
            maxWidth: '100%',
          }}
        >
          {uploading ? progressText : `Отправить (${drafts.length})`}
        </button>
      </div>
    </div>
  );
}
