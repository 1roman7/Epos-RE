import { useCallback, useSyncExternalStore } from 'react';

export const MAX_HOMEWORK_ATTACHMENTS = 10;
export const MAX_HOMEWORK_FILE_BYTES = 15 * 1024 * 1024;

const EMPTY_DRAFTS = Object.freeze([]);

const EMPTY_BUCKET = Object.freeze({
  drafts: EMPTY_DRAFTS,
  answerComment: '',
  commentDirty: false,
  uploading: false,
  progressText: '',
  uploadedCount: 0,
  totalCount: 0,
  error: '',
});

const buckets = new Map();
const listenersByKey = new Map();
let draftSeq = 1;

function nextDraftId() {
  draftSeq += 1;
  return `draft-${Date.now()}-${draftSeq}`;
}

function revokePreviewUrl(url) {
  if (
    typeof url === 'string' &&
    url.startsWith('blob:') &&
    typeof URL !== 'undefined' &&
    typeof URL.revokeObjectURL === 'function'
  ) {
    try {
      URL.revokeObjectURL(url);
    } catch (_) {}
  }
}

function notifyKey(key) {
  const set = listenersByKey.get(key);
  if (!set || set.size === 0) return;
  Array.from(set).forEach((listener) => {
    try {
      listener();
    } catch (_) {}
  });
}

function getOrCreateBucket(key) {
  return buckets.get(key) || EMPTY_BUCKET;
}

function setBucket(key, nextBucket) {
  if (
    nextBucket.drafts.length === 0 &&
    !nextBucket.commentDirty &&
    !nextBucket.uploading &&
    !nextBucket.progressText &&
    !nextBucket.error
  ) {
    buckets.delete(key);
  } else {
    buckets.set(key, nextBucket);
  }
  notifyKey(key);
}

/**
 * Resolves a stable draft store key for a homework object across diary cards,
 * lesson modals, and native Android callbacks.
 */
export function getHomeworkDraftKey(hw) {
  if (!hw || typeof hw !== 'object') return '';
  const entryId = Number(hw.homeworkEntryId || 0);
  if (Number.isFinite(entryId) && entryId > 0) {
    return `entry:${Math.trunc(entryId)}`;
  }
  const rawId = hw.id != null ? String(hw.id).trim() : '';
  if (rawId) {
    return `id:${rawId}`;
  }
  const hwId = Number(hw.homeworkId || 0);
  if (Number.isFinite(hwId) && hwId > 0) {
    return `hw:${Math.trunc(hwId)}`;
  }
  return '';
}

export function getHomeworkDraftSnapshot(key) {
  if (!key) return EMPTY_BUCKET;
  return buckets.get(key) || EMPTY_BUCKET;
}

export function subscribeHomeworkDraft(key, listener) {
  if (!key || typeof listener !== 'function') return () => {};
  let set = listenersByKey.get(key);
  if (!set) {
    set = new Set();
    listenersByKey.set(key, set);
  }
  set.add(listener);
  return () => {
    const current = listenersByKey.get(key);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) {
      listenersByKey.delete(key);
    }
  };
}

export function useHomeworkDraft(hwOrKey) {
  const key = typeof hwOrKey === 'string' ? hwOrKey : getHomeworkDraftKey(hwOrKey);
  const subscribe = useCallback((cb) => subscribeHomeworkDraft(key, cb), [key]);
  const getSnapshot = useCallback(() => getHomeworkDraftSnapshot(key), [key]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function appendDrafts(key, items, maxAllowed = MAX_HOMEWORK_ATTACHMENTS) {
  if (!key || !Array.isArray(items) || items.length === 0) {
    return {
      addedCount: 0,
      truncatedCount: 0,
      totalDrafts: getHomeworkDraftSnapshot(key).drafts.length,
    };
  }

  const prev = getOrCreateBucket(key);
  const existingIds = new Set(prev.drafts.map((d) => d.draftId));
  const cap = Math.max(
    0,
    Number.isFinite(Number(maxAllowed)) ? Math.floor(Number(maxAllowed)) : MAX_HOMEWORK_ATTACHMENTS
  );
  const freeSlots = Math.max(0, cap - prev.drafts.length);

  const normalized = [];
  const seenIncoming = new Set();
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const draftId = String(raw.draftId || nextDraftId()).trim();
    if (!draftId || existingIds.has(draftId) || seenIncoming.has(draftId)) {
      if (raw.previewUrl) revokePreviewUrl(raw.previewUrl);
      continue;
    }
    seenIncoming.add(draftId);
    const name = String(raw.name || raw.fileName || 'Файл').trim() || 'Файл';
    const mime = String(raw.mime || raw.mimeType || 'application/octet-stream').trim();
    const sizeBytes = Math.max(0, Number(raw.sizeBytes ?? raw.size ?? 0) || 0);
    const isImage = Boolean(raw.isImage || mime.toLowerCase().startsWith('image/'));
    const previewUrl = typeof raw.previewUrl === 'string' ? raw.previewUrl : '';
    normalized.push({
      draftId,
      name,
      mime,
      sizeBytes,
      isImage,
      previewUrl,
      ...(raw.fileObj ? { fileObj: raw.fileObj } : {}),
    });
  }

  const accepted = normalized.slice(0, freeSlots);
  const rejected = normalized.slice(freeSlots);
  rejected.forEach((d) => revokePreviewUrl(d.previewUrl));

  if (accepted.length === 0) {
    return {
      addedCount: 0,
      truncatedCount: rejected.length,
      totalDrafts: prev.drafts.length,
    };
  }

  const nextDrafts = [...prev.drafts, ...accepted];
  setBucket(key, {
    ...prev,
    drafts: nextDrafts,
    error: '',
  });

  return {
    addedCount: accepted.length,
    truncatedCount: rejected.length,
    totalDrafts: nextDrafts.length,
  };
}

export function removeDraft(key, draftId) {
  if (!key || !draftId) return;
  const prev = buckets.get(key);
  if (!prev || prev.drafts.length === 0) return;
  const target = prev.drafts.find((d) => d.draftId === draftId);
  if (!target) return;
  revokePreviewUrl(target.previewUrl);
  const nextDrafts = prev.drafts.filter((d) => d.draftId !== draftId);
  setBucket(key, {
    ...prev,
    drafts: nextDrafts,
    error: nextDrafts.length === 0 ? '' : prev.error,
  });
}

export function clearDrafts(key) {
  if (!key) return;
  const prev = buckets.get(key);
  if (!prev) return;
  prev.drafts.forEach((d) => revokePreviewUrl(d.previewUrl));
  buckets.delete(key);
  notifyKey(key);
}

export function clearAllDrafts() {
  const keys = Array.from(buckets.keys());
  if (keys.length === 0) return;
  keys.forEach((key) => {
    const prev = buckets.get(key);
    if (prev && Array.isArray(prev.drafts)) {
      prev.drafts.forEach((d) => revokePreviewUrl(d.previewUrl));
    }
    buckets.delete(key);
    notifyKey(key);
  });
}

export function setAnswerComment(key, text) {
  if (!key) return;
  const prev = getOrCreateBucket(key);
  const nextText = String(text ?? '');
  const nextDirty = nextText.length > 0;
  if (prev.commentDirty === nextDirty && prev.answerComment === nextText) return;
  setBucket(key, {
    ...prev,
    answerComment: nextText,
    commentDirty: nextDirty,
  });
}

export function setUploadProgress(key, status) {
  if (!key || !status || typeof status !== 'object') return;
  const rawState = String(status.state || '').trim().toLowerCase();
  if (rawState === 'done' || status.done === true) {
    clearDrafts(key);
    return;
  }

  const prev = getOrCreateBucket(key);
  if (rawState === 'error' || (status.uploading === false && (status.error || status.message))) {
    const errMsg = String(status.message || status.error || 'Не удалось отправить файлы').trim();
    setBucket(key, {
      ...prev,
      uploading: false,
      progressText: '',
      uploadedCount: Math.max(0, Number(status.uploadedCount ?? prev.uploadedCount) || 0),
      totalCount: Math.max(0, Number(status.totalCount ?? prev.totalCount) || prev.drafts.length),
      error: errMsg || 'Не удалось отправить файлы',
    });
    return;
  }

  if (rawState === 'uploading' || status.uploading) {
    const totalCount = Math.max(0, Number(status.totalCount ?? prev.totalCount) || prev.drafts.length);
    const uploadedCount = Math.max(0, Number(status.uploadedCount ?? prev.uploadedCount) || 0);
    const customText = String(status.progressText || '').trim();
    const progressText =
      customText ||
      (totalCount > 0
        ? `Загрузка ${Math.max(1, Math.min(uploadedCount || 1, totalCount))}/${totalCount}...`
        : 'Загрузка...');
    setBucket(key, {
      ...prev,
      uploading: true,
      uploadedCount,
      totalCount,
      progressText,
      error: '',
    });
    return;
  }

  setBucket(key, {
    ...prev,
    uploading: Boolean(status.uploading),
    progressText: String(status.progressText || '').trim(),
    uploadedCount: Math.max(0, Number(status.uploadedCount ?? prev.uploadedCount) || 0),
    totalCount: Math.max(0, Number(status.totalCount ?? prev.totalCount) || 0),
    error: String(status.error || '').trim(),
  });
}

export function formatHomeworkFileSize(bytes) {
  const num = Number(bytes || 0);
  if (!Number.isFinite(num) || num <= 0) return '0 Б';
  if (num < 1024) return `${Math.round(num)} Б`;
  if (num < 1024 * 1024) return `${Math.max(1, Math.round(num / 1024))} КБ`;
  return `${(num / (1024 * 1024)).toFixed(1)} МБ`;
}
