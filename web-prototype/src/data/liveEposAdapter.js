import { DEFAULT_ATTENDANCE_REASONS, getTodayIso } from './eposConstants';
import { hasLessonHomework, parseHhMmMinutes } from '../utils/scheduleState';

const EPOS_ORIGIN = 'https://edu-epos.permkrai.ru';

function cleanEposText(raw) {
  const s = String(raw ?? '').trim();
  if (!s || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined') return '';
  return s;
}

function sanitizeHttpsUrl(raw) {
  const s = cleanEposText(raw);
  if (!s) return '';
  return /^https:\/\//i.test(s) ? s : '';
}

function normalizeSubjectName(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ');
}

function extractTeacherName(obj) {
  if (!obj || typeof obj !== 'object') return '';
  const fio = [obj.last_name, obj.first_name, obj.middle_name]
    .map((p) => cleanEposText(p))
    .filter(Boolean)
    .join(' ');
  if (fio) return fio;
  const direct =
    cleanEposText(obj.full_name) ||
    cleanEposText(obj.user_name) ||
    cleanEposText(obj.name) ||
    cleanEposText(obj.short_name) ||
    cleanEposText(obj.initials);
  if (direct) return direct;
  if (obj.user && typeof obj.user === 'object') {
    return extractTeacherName(obj.user);
  }
  return '';
}

function initialsOf(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return 'ЭП';
}

function normalizeEduType(rawType) {
  const s = String(rawType || '').toLowerCase();
  if (s === 'ec' || s.includes('extra') || s.includes('внеуроч')) return 'extracurricular';
  if (s.includes('add') || s.includes('доп') || s.includes('ae')) return 'additional';
  if (s.includes('sport') || s.includes('спорт')) return 'sport';
  return 'general';
}

function addMinutesToTime(hhmm, durMin) {
  const [hStr, mStr] = String(hhmm || '08:30').split(':');
  const parsedH = parseInt(hStr, 10);
  const parsedM = parseInt(mStr, 10);
  const parsedDur = Number(durMin);
  const safeH = Number.isFinite(parsedH) ? parsedH : 8;
  const safeM = Number.isFinite(parsedM) ? parsedM : 30;
  const safeDur = Number.isFinite(parsedDur) && parsedDur > 0 ? parsedDur : 40;
  const total = safeH * 60 + safeM + safeDur;
  const hh = String(Math.floor(total / 60) % 24).padStart(2, '0');
  const mm = String(total % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Parses either YYYY-MM-DD[T...] or DD.MM.YYYY into canonical YYYY-MM-DD.
 */
function toIsoDate(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const ru = s.match(/^(\d{2})\.(\d{2})\.(\d{4})/);
  if (ru) return `${ru[3]}-${ru[2]}-${ru[1]}`;
  return '';
}

function toAbsoluteUrl(rawPath) {
  const p = String(rawPath || '').trim();
  if (!p) return '';
  if (/^https?:\/\//i.test(p)) return p;
  return `${EPOS_ORIGIN}${p.startsWith('/') ? '' : '/'}${p}`;
}

function parseMarkNum(m) {
  if (typeof m.val === 'number') return m.val;
  if (Array.isArray(m.values) && m.values.length > 0) {
    const v0 = m.values[0];
    if (typeof v0?.five === 'number' && v0.five > 0) return v0.five;
    const raw = v0?.original ?? v0?.grade?.origin ?? v0?.value ?? v0?.five;
    const n = parseFloat(String(raw || '').replace(',', '.'));
    if (Number.isFinite(n) && n > 0) return Math.round(n);
  }
  const n = parseFloat(String(m.name || '').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n) : null;
}

function getAttachmentDisplayName(item, byId) {
  return String(
    item?.file_file_name ||
    item?.file_name ||
    item?.filename ||
    item?.original_filename ||
    item?.name ||
    item?.title ||
    byId?.file_file_name ||
    byId?.file_name ||
    byId?.filename ||
    byId?.original_filename ||
    byId?.name ||
    byId?.title ||
    ''
  ).trim();
}

function extractFileNameFromPath(rawPath) {
  const clean = String(rawPath || '').split(/[?#]/)[0].trim();
  if (!clean) return '';
  const seg = clean.split('/').pop() || '';
  if (!/\.[a-z0-9]{1,8}$/i.test(seg)) return '';
  try {
    return decodeURIComponent(seg);
  } catch (_) {
    return seg;
  }
}

function dedupeAttachmentList(items) {
  const list = [];
  const idIndex = new Map();
  const urlIndex = new Map();
  const nameSet = new Set();

  items.forEach((item) => {
    if (!item) return;
    const scope = item.isExternal ? 'ext' : 'att';
    const normUrl = String(item.url || '').trim();
    const normName = String(item.name || '').trim();
    const hasId = item.id != null && item.id !== '';
    const scopedId = hasId ? `${scope}:${item.id}` : '';
    const scopedUrl = normUrl ? `${scope}:${normUrl}` : '';

    const existingIdx =
      (scopedId && idIndex.has(scopedId) ? idIndex.get(scopedId) : undefined) ??
      (scopedUrl && urlIndex.has(scopedUrl) ? urlIndex.get(scopedUrl) : undefined);

    if (existingIdx !== undefined) {
      const existing = list[existingIdx];
      if (!existing.url && normUrl) {
        existing.url = normUrl;
        urlIndex.set(scopedUrl, existingIdx);
      }
      if ((!existing.name || /^Файл \d+$/.test(existing.name)) && normName && !/^Файл \d+$/.test(normName)) {
        existing.name = normName;
      }
      if (existing.id == null && hasId) {
        existing.id = item.id;
        idIndex.set(scopedId, existingIdx);
      }
      return;
    }

    if (!scopedId && !scopedUrl && normName) {
      const scopedName = `${scope}:${normName}`;
      if (nameSet.has(scopedName)) return;
      nameSet.add(scopedName);
    }

    const idx = list.length;
    list.push({
      id: hasId ? item.id : null,
      name: normName || `Файл ${idx + 1}`,
      url: normUrl,
      ...(item.isExternal ? { isExternal: true } : {}),
    });
    if (scopedId) idIndex.set(scopedId, idx);
    if (scopedUrl) urlIndex.set(scopedUrl, idx);
  });

  return list;
}

function extractAttachments(hw, he, attachmentById = {}) {
  const heObj = he || hw?.homework_entry || {};
  const attMap = attachmentById || {};
  const collected = [];

  const pushAttRecord = (attObj, fallbackId = null) => {
    if (!attObj || typeof attObj !== 'object') return;
    const rawId = attObj.id ?? fallbackId;
    const numId = Number(rawId);
    const byId = (Number.isFinite(numId) && numId > 0 ? attMap[numId] : null) || (rawId != null ? attMap[rawId] : null);
    const rawPath =
      attObj.path ||
      attObj.url ||
      attObj.download_url ||
      attObj.external_link ||
      attObj.link ||
      byId?.path ||
      byId?.url ||
      byId?.download_url ||
      '';
    const url = toAbsoluteUrl(rawPath);
    const rawName = getAttachmentDisplayName(attObj, byId);
    if (!url && !rawName) return;
    const name = rawName || extractFileNameFromPath(rawPath) || `Файл ${collected.length + 1}`;
    collected.push({
      id: rawId ?? byId?.id ?? null,
      name,
      url,
    });
  };

  const rawArrays = [
    hw?.attachments,
    heObj?.attachments,
    hw?.remote_attachments,
    heObj?.remote_attachments,
    hw?.files,
    heObj?.files,
  ];
  rawArrays.forEach((arr) => {
    if (!Array.isArray(arr)) return;
    arr.forEach((a) => {
      if (!a) return;
      if (typeof a === 'number' || (typeof a === 'string' && /^\d+$/.test(a.trim()))) {
        const att = attMap[Number(a)];
        if (att) pushAttRecord(att, Number(a));
        return;
      }
      if (typeof a === 'string') {
        const url = toAbsoluteUrl(a);
        if (!url) return;
        const name = extractFileNameFromPath(a) || `Файл ${collected.length + 1}`;
        collected.push({ id: null, name, url });
        return;
      }
      pushAttRecord(a);
    });
  });

  [hw?.attachment_ids, heObj?.attachment_ids].forEach((idArr) => {
    if (!Array.isArray(idArr)) return;
    idArr.forEach((rawId) => {
      const numId = Number(typeof rawId === 'object' && rawId !== null ? rawId.id : rawId);
      if (!Number.isFinite(numId) || numId <= 0) return;
      const att = attMap[numId];
      if (!att) return;
      pushAttRecord(att, numId);
    });
  });

  const materialGroups = [
    { key: 'cok', label: 'Материал ЦОК', arrays: [heObj?.cok_materials, hw?.cok_materials] },
    { key: 'book', label: 'Учебник', arrays: [heObj?.books, hw?.books] },
    { key: 'script', label: 'Сценарий урока', arrays: [heObj?.scripts, hw?.scripts] },
    { key: 'test', label: 'Тест', arrays: [heObj?.tests, hw?.tests] },
  ];
  materialGroups.forEach(({ key, label, arrays }) => {
    arrays.forEach((arr) => {
      if (!Array.isArray(arr)) return;
      arr.forEach((m, mIdx) => {
        if (!m || typeof m !== 'object') return;
        const rawLink = m.external_link || m.url || m.path || m.link || '';
        const url = toAbsoluteUrl(rawLink);
        if (!url) return;
        const rawName = String(m.name || m.title || m.file_file_name || m.file_name || '').trim();
        const name = rawName || `${label} ${mIdx + 1}`;
        const matId = m.id != null ? `${key}-${m.id}` : `${key}-${mIdx}-${name}`;
        collected.push({ id: matId, name, url, isExternal: true });
      });
    });
  });

  return dedupeAttachmentList(collected);
}

function mergeAttachments(...arrays) {
  const flat = [];
  arrays.forEach((arr) => {
    if (Array.isArray(arr)) flat.push(...arr);
  });
  return dedupeAttachmentList(flat);
}

function extractComments(hw, he) {
  const heObj = he || hw?.homework_entry || {};
  const raw =
    (Array.isArray(heObj?.homework_entry_comments) && heObj.homework_entry_comments.length > 0
      ? heObj.homework_entry_comments
      : null) ||
    (Array.isArray(heObj?.comments) && heObj.comments.length > 0 ? heObj.comments : null) ||
    (Array.isArray(hw?.comments) ? hw.comments : []);
  const items = raw
    .map((c, idx) => ({
      id: c.id ?? `comment-${idx + 1}`,
      author: c.teacher_name || c.author_name || c.user_name || (c.user_id ? 'Участник' : 'Комментарий'),
      text: c.comment || c.content || c.text || '',
      date: toIsoDate(c.created_at || c.date || ''),
    }))
    .filter((c) => c.text.trim().length > 0);
  if (hw?.comment && String(hw.comment).trim()) {
    items.unshift({
      id: `self-${hw.id || '0'}`,
      author: 'Мой ответ',
      text: String(hw.comment).trim(),
      date: toIsoDate(hw.updated_at || hw.created_at || ''),
    });
  }
  return items;
}

function mergeComments(...arrays) {
  const seenIds = new Set();
  const seenContent = new Set();
  const result = [];
  arrays.forEach((arr) => {
    if (!Array.isArray(arr)) return;
    arr.forEach((c) => {
      const txt = String(c?.text || '').trim();
      if (!txt) return;
      const rawId = c.id != null ? String(c.id) : '';
      const hasRealId = Boolean(rawId && !rawId.startsWith('comment-'));
      const contentKey = `${String(c.author || '').trim()}::${txt}::${c.date || ''}`;
      if ((hasRealId && seenIds.has(rawId)) || seenContent.has(contentKey)) return;
      if (hasRealId) seenIds.add(rawId);
      seenContent.add(contentKey);
      result.push(c);
    });
  });
  return result;
}

export function adaptLiveEposData(envelope) {
  const auth = envelope?.authSummary || {};
  const live = envelope?.liveData || {};
  const userProfile = live.userProfile || {};
  const schoolInfo = live.schoolInfo || {};
  const studentsRaw = Array.isArray(live.students) ? live.students : [];
  const selectedStudentId = live.selectedStudentId || studentsRaw[0]?.id || 0;
  const todayIso = getTodayIso();

  const roleType = String(userProfile.type || auth.profileType || 'student').toLowerCase();
  const isTeacher = roleType.includes('teacher') || roleType.includes('staff');

  const fallbackSchoolName =
    schoolInfo.short_name || schoolInfo.name || userProfile.school?.short_name || userProfile.school?.name || '';
  const fallbackOuTypes = String(schoolInfo.ou_types || '').trim();

  const detectIsSpo = (schoolStr, rawUnit, ouTypesStr, studentObj) => {
    if (studentObj?.is_spo === true) return true;
    const combined = `${schoolStr || ''} ${ouTypesStr || ''} ${studentObj?.education_level || ''} ${studentObj?.ou_type || ''}`.toLowerCase();
    if (/техникум|колледж|училищ|спо|гбпоу|гапоу|кгапоу|кгау|политех|академ|институт|университет|профессиональн/.test(combined)) return true;
    const rawStr = String(rawUnit || '').trim();
    if (!rawStr) return false;
    if (/^(?:группа|гр\.?)\s+/i.test(rawStr)) return true;
    const u = rawStr.replace(/^(?:группа|гр\.?|класс)\s+/i, '').trim();
    if (!u) return false;
    // School class names look like "1", "9А", "11Б", "10-В", "10 класс"; SPO groups look like "101-А", "ИС-21", "ТЭО-2"
    return !/^\d{1,2}\s*-?\s*[А-ЯA-ZЁ]?(?:\s+класс)?$/i.test(u);
  };

  const studentsProfiles = studentsRaw.map((st) => {
    const name = st.user_name || st.short_name || auth.label || 'Профиль ЭПОС';
    const rawUnit = String(
      st.class_unit?.display_name ||
      st.class_unit?.name ||
      st.class_unit_name ||
      st.study_group?.name ||
      st.education_group?.name ||
      ''
    ).trim();
    const cleanUnit = rawUnit.replace(/^(?:группа|гр\.?|класс)\s+/i, '').trim();
    const school = st.school?.short_name || st.school?.name || fallbackSchoolName || '';
    const ouTypes = st.school?.ou_types || fallbackOuTypes;
    const isSpo = detectIsSpo(school, rawUnit, ouTypes, st);
    const course = st.course || st.class_unit?.course || '';
    const unitLabel = isSpo ? 'Группа' : 'Класс';
    const mentorName =
      Array.isArray(st.mentors) && st.mentors.length > 0
        ? st.mentors.map((m) => m.name || m.user_name).filter(Boolean).join(', ')
        : '';
    return {
      id: st.id,
      studentProfileId: st.id,
      name,
      initials: initialsOf(name),
      role: isTeacher ? 'teacher' : 'student',
      roleLabel: isTeacher ? 'Учитель' : isSpo ? 'Студент' : 'Ученик',
      isSpo,
      course,
      unitLabel,
      unitValue: cleanUnit,
      className: cleanUnit ? `${unitLabel} ${cleanUnit}` : '',
      school,
      mentor: mentorName,
    };
  });

  const fallbackName =
    [userProfile.last_name, userProfile.first_name, userProfile.middle_name].filter(Boolean).join(' ') ||
    auth.label ||
    '';
  const fallbackIsSpo = detectIsSpo(fallbackSchoolName, '', fallbackOuTypes, userProfile);

  const activeProfile =
    studentsProfiles.find((p) => Number(p.id) === Number(selectedStudentId)) ||
    studentsProfiles[0] || {
      id: selectedStudentId || auth.profileId || 0,
      studentProfileId: selectedStudentId || 0,
      name: fallbackName,
      initials: initialsOf(fallbackName),
      role: isTeacher ? 'teacher' : 'student',
      roleLabel: isTeacher ? 'Учитель' : roleType.includes('parent') ? 'Родитель' : fallbackIsSpo ? 'Студент' : 'Ученик',
      isSpo: fallbackIsSpo,
      course: '',
      unitLabel: fallbackIsSpo ? 'Группа' : 'Класс',
      unitValue: '',
      className: '',
      school: fallbackSchoolName,
      mentor: '',
    };

  // Subjects map
  const subjectById = {};
  const subjectIdByNormName = {};
  (Array.isArray(live.subjects) ? live.subjects : []).forEach((s) => {
    if (!s || s.id == null) return;
    const label = s.name || s.short_name || 'Предмет';
    subjectById[s.id] = label;
    const norm = normalizeSubjectName(label);
    if (norm && !subjectIdByNormName[norm]) subjectIdByNormName[norm] = Number(s.id);
    if (s.short_name) {
      const shortNorm = normalizeSubjectName(s.short_name);
      if (shortNorm && !subjectIdByNormName[shortNorm]) subjectIdByNormName[shortNorm] = Number(s.id);
    }
  });

  // Teachers map (/core/api/teacher_profiles + student groups + nested objects)
  const teacherById = {};
  const teacherByGroupId = {};
  const teacherBySubjectId = {};
  const teacherBySubjectName = {};

  const registerTeacherProfile = (tp) => {
    if (!tp || typeof tp !== 'object') return '';
    const tName = extractTeacherName(tp);
    const tid = Number(tp.id || 0);
    if (tid > 0 && tName && !teacherById[tid]) {
      teacherById[tid] = tName;
    }
    return tName;
  };

  const recordSubjectTeacher = (subjId, subjName, tName) => {
    const cleanT = cleanEposText(tName);
    if (!cleanT) return;
    const sid = Number(subjId || 0);
    if (sid > 0 && !teacherBySubjectId[sid]) teacherBySubjectId[sid] = cleanT;
    const norm = normalizeSubjectName(subjName || (sid > 0 ? subjectById[sid] : ''));
    if (norm && !teacherBySubjectName[norm]) teacherBySubjectName[norm] = cleanT;
  };

  const teacherProfilesArr = Array.isArray(live.teacherProfiles) ? live.teacherProfiles : [];
  teacherProfilesArr.forEach(registerTeacherProfile);

  const activeStudentRaw =
    studentsRaw.find((st) => Number(st?.id) === Number(selectedStudentId)) || studentsRaw[0] || null;
  const studentGroupIdsSet = new Set();
  (activeStudentRaw ? [activeStudentRaw] : []).forEach((st) => {
    const groups = Array.isArray(st?.groups) ? st.groups : [];
    groups.forEach((g) => {
      if (!g || typeof g !== 'object') return;
      const gid = Number(g.id || 0);
      if (gid > 0) studentGroupIdsSet.add(gid);
      const gSubjId = Number(g.subject_id || g.subject?.id || 0);
      const gSubjName = cleanEposText(g.subject_name || g.subject?.name || subjectById[gSubjId]);
      let gTeacher = cleanEposText(g.teacher_name) || extractTeacherName(g.teacher);
      if (!gTeacher && g.teacher_id && teacherById[g.teacher_id]) {
        gTeacher = teacherById[g.teacher_id];
      }
      if (!gTeacher && Array.isArray(g.teachers) && g.teachers.length > 0) {
        const names = g.teachers
          .map((t) => (typeof t === 'object' ? registerTeacherProfile(t) : teacherById[Number(t)] || ''))
          .filter(Boolean);
        if (names.length > 0) gTeacher = names.join(', ');
      }
      if (gTeacher) {
        if (gid > 0 && !teacherByGroupId[gid]) teacherByGroupId[gid] = gTeacher;
        recordSubjectTeacher(gSubjId, gSubjName, gTeacher);
      }
    });
  });

  // Fallback mapping from teacherProfiles' own subject_ids / group_ids when matched to student's groups
  teacherProfilesArr.forEach((tp) => {
    const tName = registerTeacherProfile(tp);
    if (!tName) return;
    const tpGroups = Array.isArray(tp.group_ids) ? tp.group_ids.map(Number) : [];
    const matchesStudentGroup = tpGroups.some((gid) => studentGroupIdsSet.has(gid));
    if (tpGroups.length > 0) {
      tpGroups.forEach((gid) => {
        if (gid > 0 && studentGroupIdsSet.has(gid) && !teacherByGroupId[gid]) {
          teacherByGroupId[gid] = tName;
        }
      });
    }
    if (matchesStudentGroup || studentGroupIdsSet.size === 0) {
      const sIds = Array.isArray(tp.subject_ids) ? tp.subject_ids : [];
      sIds.forEach((sid) => recordSubjectTeacher(sid, '', tName));
      const sObjs = Array.isArray(tp.subjects) ? tp.subjects : [];
      sObjs.forEach((so) => recordSubjectTeacher(so?.id, so?.name, tName));
    }
  });

  // Control forms map
  const controlFormById = {};
  (Array.isArray(live.controlForms) ? live.controlForms : []).forEach((cf) => {
    if (cf && cf.id != null) controlFormById[cf.id] = cf.name || '';
  });

  // Rooms map (/core/api/rooms?ids=... -> id, number, name)
  const roomById = {};
  (Array.isArray(live.rooms) ? live.rooms : []).forEach((rm) => {
    if (rm && rm.id != null) roomById[rm.id] = rm;
  });

  const isPlaceholderRoomToken = (s) =>
    !s || /^(?:каб\.?|кабинет|аудитория|null|undefined|-|—)$/i.test(s);

  const looksLikeRoomNumber = (s) => {
    const clean = String(s || '')
      .trim()
      .replace(/^(?:каб(?:инет)?\.?\s*)+/i, '')
      .trim();
    if (!clean || isPlaceholderRoomToken(clean)) return false;
    return (
      /^\d+[а-яёa-z0-9/.-]*$/i.test(clean) ||
      /^[а-яёa-z]{1,2}[-.\s]?\d+[а-яёa-z0-9/.-]*$/i.test(clean)
    );
  };

  const formatRoomLabel = (it) => {
    const rm =
      (it.room_id != null ? roomById[it.room_id] : null) ||
      (Array.isArray(it.room_ids) && it.room_ids[0] != null ? roomById[it.room_ids[0]] : null);
    const roomObj =
      it.room && typeof it.room === 'object'
        ? it.room
        : Array.isArray(it.rooms) && it.rooms[0] && typeof it.rooms[0] === 'object'
          ? it.rooms[0]
          : null;
    const roomStr = typeof it.room === 'string' ? it.room.trim() : '';

    const numCandidates = [
      it.room_number,
      it.roomNumber,
      it.cabinet,
      roomObj?.number,
      rm?.number,
      roomObj?.short_name,
      rm?.short_name,
    ];

    let num = '';
    for (const c of numCandidates) {
      const s = String(c ?? '').trim();
      if (!s) continue;
      const stripped = s.replace(/^(?:каб(?:инет)?\.?\s*)+/i, '').trim();
      if (!isPlaceholderRoomToken(stripped)) {
        num = stripped;
        break;
      }
    }

    if (!num) {
      for (const c of [roomObj?.name, rm?.name, it.room_name, roomStr]) {
        const s = String(c ?? '').trim();
        if (!s || isPlaceholderRoomToken(s)) continue;
        if (looksLikeRoomNumber(s)) {
          num = s.replace(/^(?:каб(?:инет)?\.?\s*)+/i, '').trim();
          break;
        }
        const combinedMatch = s.match(/^(?:каб(?:инет)?\.?\s*)?(\d+[а-яёa-z0-9/.-]*)\s*,\s*(.+)$/i);
        if (combinedMatch) {
          num = combinedMatch[1].trim();
          break;
        }
      }
    }

    const titleCandidates = [
      it.room_name,
      it.roomTitle,
      it.room_title,
      roomObj?.title,
      rm?.title,
      roomObj?.full_name,
      rm?.full_name,
      roomObj?.description,
      rm?.description,
      roomObj?.name,
      rm?.name,
      roomStr,
    ];

    let title = '';
    for (const c of titleCandidates) {
      let s = String(c ?? '').trim();
      if (!s || isPlaceholderRoomToken(s)) continue;
      const sNoCab = s.replace(/^(?:каб(?:инет)?\.?\s*)+/i, '').trim();
      if (num && sNoCab.toLowerCase() === num.toLowerCase()) continue;
      if (num) {
        const escapedNum = num.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const prefixRe = new RegExp(`^(?:каб(?:инет)?\\.?\\s*)?${escapedNum}(?:\\s*[,;:\\-–]\\s*|\\s+)`, 'i');
        if (prefixRe.test(s)) {
          s = s.replace(prefixRe, '').trim();
        }
      }
      if (!s || isPlaceholderRoomToken(s)) continue;
      title = s;
      break;
    }

    if (num && title) return `каб.${num}, ${title}`;
    if (num) return `каб.${num}`;
    if (title) return title;
    return '';
  };

  // Attendance markers per schedule_lesson_id / lesson_id
  const absenceByLessonId = {};
  const attendancesArr = Array.isArray(live.attendances) ? live.attendances : [];
  attendancesArr.forEach((a) => {
    if (!a) return;
    const lid = a.schedule_lesson_id || a.lesson_id;
    const label = a.reason || a.attendance_reason_name || 'Н';
    if (lid) absenceByLessonId[lid] = label;
  });

  // Marks from /core/api/marks -> index for lesson matching AND fallback subject list
  const marksArr = Array.isArray(live.marks) ? live.marks : [];
  const marksByLessonId = {};
  const marksBySubjectDate = {};
  const rawMarkEntries = [];

  marksArr.forEach((m) => {
    const val = parseMarkNum(m);
    if (!val) return;
    const v0 = Array.isArray(m.values) ? m.values[0] : null;
    const isoDate = toIsoDate(m.date || m.point_date || m.created_at || '');
    const subjName = subjectById[m.subject_id] || m.subject_name || `Предмет #${m.subject_id || ''}`;
    const mTeacher =
      cleanEposText(m.teacher_name) ||
      extractTeacherName(m.teacher) ||
      (m.teacher_id ? teacherById[m.teacher_id] || '' : '') ||
      (m.group_id ? teacherByGroupId[m.group_id] || '' : '');
    if (mTeacher) {
      recordSubjectTeacher(m.subject_id, subjName, mTeacher);
    }
    const entry = {
      id: m.id,
      val,
      hundred: v0?.hundred ?? v0?.grade?.hundred ?? val * 20,
      original: v0?.original ?? v0?.grade?.origin ?? String(val),
      orig: v0?.original ?? v0?.grade?.origin ?? String(val),
      weight: m.weight || 1,
      form: controlFormById[m.control_form_id] || m.name || m.comment || 'Работа на уроке',
      topic: m.topic_name || '',
      comment: m.comment || '',
      date: isoDate,
      subjectId: m.subject_id,
      subjectName: subjName,
      teacher: mTeacher,
    };
    rawMarkEntries.push(entry);

    const hasLessonLink = Boolean(m.schedule_lesson_id || m.lesson_id);
    if (m.schedule_lesson_id) {
      marksByLessonId[m.schedule_lesson_id] = marksByLessonId[m.schedule_lesson_id] || [];
      marksByLessonId[m.schedule_lesson_id].push(entry);
    }
    if (m.lesson_id && m.lesson_id !== m.schedule_lesson_id) {
      marksByLessonId[m.lesson_id] = marksByLessonId[m.lesson_id] || [];
      marksByLessonId[m.lesson_id].push(entry);
    }
    if (!hasLessonLink && m.subject_id && isoDate) {
      const sdKey = `${m.subject_id}_${isoDate}`;
      marksBySubjectDate[sdKey] = marksBySubjectDate[sdKey] || [];
      marksBySubjectDate[sdKey].push(entry);
    }
  });

  // Also enrich marksBySubjectDate from progressMarks if /core/api/marks didn't include date matches
  const progressArr = Array.isArray(live.progressMarks) ? live.progressMarks : [];

  // Attachments map (/core/api/attachments?ids=...)
  const attachmentById = {};
  (Array.isArray(live.attachments) ? live.attachments : []).forEach((att) => {
    if (att && att.id != null) {
      const numId = Number(att.id);
      if (Number.isFinite(numId) && numId > 0) {
        attachmentById[numId] = att;
      }
      attachmentById[att.id] = att;
    }
  });

  // Student homeworks map
  const hwArr = Array.isArray(live.studentHomeworks) ? live.studentHomeworks : [];
  const hwBySubjectDate = {};
  const hwByEntryId = {};
  const hwById = {};
  const studentHomeworksRaw = [];

  hwArr.forEach((hw) => {
    if (!hw || typeof hw !== 'object') return;
    const he = hw.homework_entry || {};
    const hwMeta = he.homework || {};
    const datePreparedFor = toIsoDate(
      hwMeta.date_prepared_for || hw.date_prepared_for || he.date_prepared_for || hw.prepared_for || ''
    );
    const dateAssignedOn = toIsoDate(
      hwMeta.date_assigned_on || hw.date_assigned_on || he.date_assigned_on || hw.created_at || he.created_at || ''
    );
    const dateKey = datePreparedFor || toIsoDate(hw.created_at || '');
    const subjId = Number(hwMeta.subject_id || hw.subject_id || he.subject_id || 0);
    const subjectName = cleanEposText(
      hwMeta.subject_name || hw.subject_name || he.subject_name || subjectById[subjId] || ''
    );
    const rawIds = Array.isArray(hw.attachment_ids) ? hw.attachment_ids : [];
    const attachmentIds = rawIds.map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0);
    const entryId = Number(hw.homework_entry_id || he.id || 0);
    const homeworkId = Number(he.homework_id || hw.homework_id || 0);

    const hwObj = {
      id: hw.id,
      homeworkEntryId: entryId,
      homeworkId,
      subjectId: subjId,
      subjectName,
      datePreparedFor,
      dateAssignedOn,
      done: Boolean(hw.is_ready),
      text: cleanEposText(he.description) || cleanEposText(hw.description),
      comment: cleanEposText(hw.comment),
      attachmentIds,
      attachments: extractAttachments(hw, he, attachmentById),
      comments: extractComments(hw, he),
    };

    if (hw.id) hwById[hw.id] = hwObj;
    if (entryId) hwByEntryId[entryId] = hwObj;
    if (dateKey && subjId) hwBySubjectDate[`${dateKey}_${subjId}`] = hwObj;
    if (hasLessonHomework({ homework: hwObj })) {
      studentHomeworksRaw.push(hwObj);
    }
  });

  // VK / Sferum call links per schedule_item_id (/vk-id/api/chat_call/list_chat_calls)
  const vkCallByScheduleId = {};
  (Array.isArray(live.vkChatCalls) ? live.vkChatCalls : []).forEach((vc) => {
    if (!vc || typeof vc !== 'object') return;
    const sid = Number(vc.lesson_schedule_item_id || vc.schedule_item_id || vc.lesson_id || 0);
    const link = sanitizeHttpsUrl(
      vc.vk_call?.vk_join_link || vc.vk_join_link || vc.join_link || vc.url
    );
    if (sid > 0 && link && !vkCallByScheduleId[sid]) {
      vkCallByScheduleId[sid] = link;
    }
  });

  // Merge regular schedule + extracurricular schedule items
  const lessonsByDate = {};
  const schedMain = Array.isArray(live.scheduleItems) ? live.scheduleItems : [];
  const schedEc = Array.isArray(live.ecScheduleItems) ? live.ecScheduleItems : [];
  const combinedSched = [
    ...schedMain.map((it) => ({ ...it, _isEc: false })),
    ...schedEc.map((it) => ({ ...it, _isEc: true })),
  ];

  combinedSched.forEach((it, idx) => {
    const iso = toIsoDate(it.iso_date_time || it.date || '');
    if (!iso) return;
    const rawDt = String(it.iso_date_time || '');
    const timeStart = rawDt.length >= 16 ? rawDt.slice(11, 16) : String(it.start_time || it.begin_time || '08:30').slice(0, 5);
    const timeEnd = it.end_time ? String(it.end_time).slice(0, 5) : addMinutesToTime(timeStart, it.duration || 40);
    const subject = it.subject_name || it.ec_activity_name || subjectById[it.subject_id] || 'Урок';

    // Exact topic extraction — NEVER invent fake fallback topic text
    const topic = String(
      it.lesson_name || it.topic || it.lesson_info?.topic || it.course_calendar_info?.topic || ''
    ).trim();

    const schedHwList = [
      ...(Array.isArray(it.homeworks_to_verify) ? it.homeworks_to_verify : []),
      ...(Array.isArray(it.homeworks_to_give) ? it.homeworks_to_give : []),
      ...(Array.isArray(it.homeworks) ? it.homeworks : []),
    ].filter(Boolean);

    const lookupHwMatch = (h) => {
      if (!h) return null;
      return (
        (h.id ? hwById[h.id] || hwByEntryId[h.id] : null) ||
        (h.homework_entry_id ? hwByEntryId[h.homework_entry_id] : null) ||
        (h.homework_entry?.id ? hwByEntryId[h.homework_entry.id] : null) ||
        null
      );
    };

    let baseMatch = null;
    for (const sh of schedHwList) {
      baseMatch = lookupHwMatch(sh);
      if (baseMatch) break;
    }
    if (!baseMatch && it.subject_id) {
      baseMatch = hwBySubjectDate[`${iso}_${it.subject_id}`] || null;
    }

    const schedAttachments = [];
    const schedComments = [];
    let schedDesc = '';
    let schedAssignedOn = '';
    let schedPreparedFor = '';
    schedHwList.forEach((sh) => {
      const she = sh.homework_entry || {};
      const shMeta = she.homework || {};
      if (!schedDesc) {
        schedDesc = cleanEposText(she.description) || cleanEposText(sh.description);
      }
      if (!schedAssignedOn) {
        schedAssignedOn = toIsoDate(shMeta.date_assigned_on || sh.date_assigned_on || she.date_assigned_on || '');
      }
      if (!schedPreparedFor) {
        schedPreparedFor = toIsoDate(shMeta.date_prepared_for || sh.date_prepared_for || she.date_prepared_for || '');
      }
      schedAttachments.push(...extractAttachments(sh, she, attachmentById));
      schedComments.push(...extractComments(sh, she));
    });

    let hwMatch = null;
    if (baseMatch) {
      hwMatch = {
        ...baseMatch,
        subjectId: baseMatch.subjectId || Number(it.subject_id || 0),
        subjectName: baseMatch.subjectName || subject,
        datePreparedFor: baseMatch.datePreparedFor || schedPreparedFor || iso,
        dateAssignedOn: baseMatch.dateAssignedOn || schedAssignedOn || '',
        text: baseMatch.text || schedDesc || '',
        attachments: mergeAttachments(baseMatch.attachments, schedAttachments),
        comments: mergeComments(baseMatch.comments, schedComments),
      };
    } else if (schedHwList.length > 0) {
      const h0 = schedHwList[0];
      const he0 = h0.homework_entry || {};
      const mergedAttachments = mergeAttachments(schedAttachments);
      const mergedComments = mergeComments(schedComments);
      if (schedDesc || mergedAttachments.length > 0 || mergedComments.length > 0) {
        const isStudentHwRecord =
          Boolean(h0.homework_entry) || h0.is_ready !== undefined || h0.comment !== undefined;
        const rawIds0 = isStudentHwRecord && Array.isArray(h0.attachment_ids) ? h0.attachment_ids : [];
        const attachmentIds0 = rawIds0.map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0);
        hwMatch = {
          id: h0.id || `hw-${it.id}`,
          homeworkEntryId: Number(h0.homework_entry_id || he0.id || h0.id || 0),
          homeworkId: Number(he0.homework_id || h0.homework_id || 0),
          subjectId: Number(it.subject_id || 0),
          subjectName: subject,
          datePreparedFor: schedPreparedFor || iso,
          dateAssignedOn: schedAssignedOn || '',
          done: Boolean(h0.is_ready),
          text: schedDesc || '',
          comment: cleanEposText(h0.comment),
          attachmentIds: attachmentIds0,
          attachments: mergedAttachments,
          comments: mergedComments,
        };
      }
    }

    const hasHomework = hasLessonHomework({ homework: hwMatch });

    const byLessonPrimary = it.lesson_id ? marksByLessonId[it.lesson_id] || [] : [];
    const byLessonSched = it.id && it.id !== it.lesson_id ? marksByLessonId[it.id] || [] : [];
    const byLesson = [...byLessonPrimary, ...byLessonSched];
    const bySubjDate = it.subject_id ? marksBySubjectDate[`${it.subject_id}_${iso}`] || [] : [];
    const gradeSeen = new Set();
    const grades = [];
    [...byLesson, ...bySubjDate].forEach((g) => {
      const gk = g.id || `${g.val}-${g.form}-${g.date}`;
      if (!gradeSeen.has(gk)) {
        gradeSeen.add(gk);
        grades.push(g);
      }
    });

    const room = formatRoomLabel(it);
    const teacher =
      cleanEposText(it.teacher_name) ||
      extractTeacherName(it.teacher) ||
      (it.teacher_id ? teacherById[it.teacher_id] || '' : '') ||
      (it.group_id ? teacherByGroupId[it.group_id] || '' : '') ||
      (it.subject_id ? teacherBySubjectId[it.subject_id] || '' : '') ||
      teacherBySubjectName[normalizeSubjectName(subject)] ||
      '';
    if (teacher) {
      recordSubjectTeacher(it.subject_id, subject, teacher);
    }
    const absentMark = absenceByLessonId[it.lesson_id] || absenceByLessonId[it.id] || '';
    const startMin = parseHhMmMinutes(timeStart);
    const endMin = parseHhMmMinutes(timeEnd);
    const rawDuration = Number(it.duration);
    const durationMin =
      startMin != null && endMin != null && endMin > startMin
        ? endMin - startMin
        : Number.isFinite(rawDuration) && rawDuration > 0
          ? Math.round(rawDuration)
          : 40;

    const rawLessonType = String(
      it.lesson_type || it.lesson_info?.lesson_type || it.format || ''
    )
      .trim()
      .toUpperCase();
    const roomLower = String(room || it.room_name || '').toLowerCase();
    const isRemote =
      rawLessonType === 'REMOTE' ||
      Boolean(it.is_remote || it.remote || it.is_distant || it.distant) ||
      /(?:^|[\s,(])дистант/i.test(roomLower);
    const isElectronic =
      !isRemote &&
      (rawLessonType === 'ELECTRONIC' || Boolean(it.is_electronic));
    const lessonFormat = isRemote ? 'remote' : isElectronic ? 'electronic' : 'normal';
    const lessonFormatLabel = isRemote ? 'Дистанционный' : isElectronic ? 'Электронная форма' : '';
    const vkCallUrl = sanitizeHttpsUrl(
      vkCallByScheduleId[it.id] ||
      vkCallByScheduleId[it.lesson_id] ||
      it.vk_call_url ||
      it.vk_join_link ||
      it.call_url ||
      it.conference_url ||
      it.meeting_url
    );

    const lessonObj = {
      id: it.id || idx + 1,
      lessonId: it.lesson_id || it.id,
      subjectId: it.subject_id,
      num: it.lesson_number || it.day_number || idx + 1,
      timeStart,
      timeEnd,
      durationMin,
      subject,
      topic,
      room,
      teacher,
      groupName: String(it.group_name || '').trim(),
      eduType: normalizeEduType(
        it._isEc || it.ec_activity_id ? 'ec' : it.education_type || (it.ae_group_id ? 'ae' : it.type)
      ),
      lessonTypeRaw: rawLessonType || 'NORMAL',
      lessonFormat,
      lessonFormatLabel,
      isRemote,
      isElectronic,
      isHomeBased: Boolean(it.is_home_based),
      vkCallUrl,
      isCurrent: Boolean(it.current),
      replaced: Boolean(it.replaced),
      cancelled: Boolean(it.cancelled),
      absent: Boolean(absentMark),
      absentLabel: absentMark ? 'Н' : '',
      grades,
      homework: hasHomework ? hwMatch : null,
    };
    lessonsByDate[iso] = lessonsByDate[iso] || [];
    lessonsByDate[iso].push(lessonObj);
  });

  Object.keys(lessonsByDate).forEach((d) => {
    lessonsByDate[d].sort((a, b) => a.timeStart.localeCompare(b.timeStart) || a.num - b.num);
    const slotNumbers = new Map();
    let nextSlotNum = 0;
    lessonsByDate[d].forEach((lesson) => {
      lesson.rawNum = lesson.num;
      const stream = lesson.eduType === 'extracurricular' || lesson.eduType === 'ec' ? 'ec' : 'main';
      const slotKey = `${stream}|${lesson.timeStart || ''}`;
      let slotNum = slotNumbers.get(slotKey);
      if (slotNum == null) {
        nextSlotNum += 1;
        slotNum = nextSlotNum;
        slotNumbers.set(slotKey, slotNum);
      }
      lesson.num = slotNum;
    });
  });

  // Aware journals signed dates
  const parentSignedDates = {};
  (Array.isArray(live.awareJournals) ? live.awareJournals : []).forEach((aj) => {
    const wf = toIsoDate(aj.week_from || aj.date);
    if (wf) parentSignedDates[wf] = true;
  });

  // Flatten /core/api/periods_schedules -> nested periods[]
  const rawSchedules = Array.isArray(live.periods) ? live.periods : [];
  const flatPeriods = [];
  const periodIdToName = {};

  rawSchedules.forEach((ps) => {
    if (!ps) return;
    if (Array.isArray(ps.periods) && ps.periods.length > 0) {
      ps.periods.forEach((p) => {
        if (!p) return;
        const pName = p.name || ps.name || 'Период';
        if (p.id != null) periodIdToName[p.id] = pName;
        flatPeriods.push({
          id: p.id || pName,
          name: pName,
          startIso: toIsoDate(p.start_iso || p.begin_date || p.start || ''),
          endIso: toIsoDate(p.end_iso || p.end_date || p.end || ''),
        });
      });
    } else {
      const pName = ps.name || 'Период';
      if (ps.id != null) periodIdToName[ps.id] = pName;
      flatPeriods.push({
        id: ps.id || pName,
        name: pName,
        startIso: toIsoDate(ps.start_iso || ps.begin_date || ps.start || ''),
        endIso: toIsoDate(ps.end_iso || ps.end_date || ps.end || ''),
      });
    }
  });

  const resolveSubjectTeacher = (subjId, subjName, marksList = []) => {
    const fromMark = (Array.isArray(marksList) ? marksList : []).find((m) => m && m.teacher)?.teacher || '';
    if (fromMark) return fromMark;
    const sid = Number(subjId || subjectIdByNormName[normalizeSubjectName(subjName)] || 0);
    if (sid > 0 && teacherBySubjectId[sid]) return teacherBySubjectId[sid];
    return teacherBySubjectName[normalizeSubjectName(subjName)] || '';
  };

  // 1) Primary source for current marks: /reports/api/progress/json (Progress -> periods[] -> marks[])
  const periodBucketsMap = {};
  const progressFinalExtras = [];

  progressArr.forEach((prog) => {
    if (!prog) return;
    const subjName = prog.subject_name || 'Предмет';
    const subjId = Number(prog.subject_id || subjectIdByNormName[normalizeSubjectName(subjName)] || 0);
    if (prog.year_mark != null && String(prog.year_mark).trim() !== '' && String(prog.year_mark) !== 'null') {
      progressFinalExtras.push({
        subject: subjName,
        value: String(prog.year_mark),
        periodLabel: 'Годовая',
      });
    }

    const periodsList = Array.isArray(prog.periods) ? prog.periods : [];
    periodsList.forEach((mp, mpIdx) => {
      if (!mp) return;
      const pName = mp.name || `Период ${mpIdx + 1}`;
      const startIso = toIsoDate(mp.start_iso || mp.start || mp.begin_date || mp.start_date || '');
      const endIso = toIsoDate(mp.end_iso || mp.end || mp.end_date || mp.finish_date || '');

      if (mp.final_mark != null && String(mp.final_mark).trim() !== '' && String(mp.final_mark) !== 'null') {
        progressFinalExtras.push({
          subject: subjName,
          value: String(mp.final_mark),
          periodLabel: mp.is_year_mark ? 'Годовая' : pName,
        });
      }

      if (mp.is_year_mark) return;

      if (!periodBucketsMap[pName]) {
        periodBucketsMap[pName] = {
          id: pName,
          label: pName,
          startIso,
          endIso,
          subjects: [],
          _order: mpIdx,
        };
      } else {
        if (!periodBucketsMap[pName].startIso && startIso) periodBucketsMap[pName].startIso = startIso;
        if (!periodBucketsMap[pName].endIso && endIso) periodBucketsMap[pName].endIso = endIso;
      }

      const rawMarks = Array.isArray(mp.marks) ? mp.marks : [];
      const mappedMarks = rawMarks
        .map((mk, mkIdx) => {
          const v0 = Array.isArray(mk.values) ? mk.values[0] : null;
          const numVal = v0?.five ?? parseMarkNum(mk);
          if (!numVal) return null;
          return {
            id: `${subjName}-${pName}-${mkIdx}-${mk.date || ''}`,
            val: Number(numVal),
            hundred: v0?.hundred ?? Number(numVal) * 20,
            original: v0?.original ?? String(numVal),
            orig: v0?.original ?? String(numVal),
            weight: mk.weight || 1,
            form: mk.control_form_name || 'Работа на уроке',
            topic: mk.topic_name || '',
            comment: mk.comment || mk.topic_name || '',
            date: toIsoDate(mk.date || '') || mk.date || '',
            isExam: Boolean(mk.is_exam),
          };
        })
        .filter(Boolean);

      const subjTeacher = resolveSubjectTeacher(subjId, subjName, mappedMarks);
      periodBucketsMap[pName].subjects.push({
        subject: subjName,
        subjectId: subjId,
        teacher: subjTeacher,
        marks: mappedMarks,
        avgFive: mp.avg_five || prog.avg_five || null,
        avgHundred: mp.avg_hundred || null,
        avgOriginal: mp.avg_original || null,
        finalMark: mp.final_mark || null,
      });
    });
  });

  let marksByPeriod = Object.values(periodBucketsMap);
  const flatPeriodByName = {};
  flatPeriods.forEach((fp) => {
    if (fp?.name) flatPeriodByName[fp.name.trim().toLowerCase()] = fp;
  });
  marksByPeriod.forEach((b) => {
    const matchFp = flatPeriodByName[String(b.label || '').trim().toLowerCase()];
    if (matchFp) {
      if (!b.startIso && matchFp.startIso) b.startIso = matchFp.startIso;
      if (!b.endIso && matchFp.endIso) b.endIso = matchFp.endIso;
    }
    b.subjects.sort((a, c) => a.subject.localeCompare(c.subject, 'ru'));
  });

  // Sort periods so current active period (covering today or latest with marks) is selected first!
  if (marksByPeriod.length > 0) {
    marksByPeriod.sort((a, b) => {
      const aActive = a.startIso && a.endIso && todayIso >= a.startIso && todayIso <= a.endIso ? 1 : 0;
      const bActive = b.startIso && b.endIso && todayIso >= b.startIso && todayIso <= b.endIso ? 1 : 0;
      if (aActive !== bActive) return bActive - aActive;
      const aCount = a.subjects.reduce((s, sub) => s + sub.marks.length, 0);
      const bCount = b.subjects.reduce((s, sub) => s + sub.marks.length, 0);
      if ((aCount > 0) !== (bCount > 0)) return bCount > 0 ? 1 : -1;
      if (a.endIso && b.endIso && a.endIso !== b.endIso) {
        return b.endIso.localeCompare(a.endIso);
      }
      return (b._order ?? 0) - (a._order ?? 0);
    });

    // Reconcile fresh /core/api/marks entries missing from cached /reports/api/progress/json
    if (rawMarkEntries.length > 0) {
      marksByPeriod.forEach((pb, pbIdx) => {
        const hasBounds = Boolean(pb.startIso && pb.endIso);
        if (!hasBounds && (marksByPeriod.length > 1 && pbIdx > 0)) return;
        const matchingRaw = rawMarkEntries.filter((e) => {
          if (!hasBounds) return true;
          if (!e.date) return pbIdx === 0;
          return e.date >= pb.startIso && e.date <= pb.endIso;
        });
        if (matchingRaw.length === 0) return;

        const subjMap = new Map();
        const existingQueueBySig = new Map();
        pb.subjects.forEach((sub) => {
          const normSub = normalizeSubjectName(sub.subject);
          subjMap.set(normSub, sub);
          (sub.marks || []).forEach((mk) => {
            const sig = `${normSub}|${mk.date || ''}|${Number(mk.val || 0)}`;
            if (!existingQueueBySig.has(sig)) existingQueueBySig.set(sig, []);
            existingQueueBySig.get(sig).push(mk);
          });
        });

        let addedToBucket = false;
        matchingRaw.forEach((e) => {
          const normSub = normalizeSubjectName(e.subjectName);
          const sig = `${normSub}|${e.date || ''}|${Number(e.val || 0)}`;
          const q = existingQueueBySig.get(sig);
          if (q && q.length > 0) {
            const matchedMk = q.shift();
            if (e.teacher && !matchedMk.teacher) matchedMk.teacher = e.teacher;
            return;
          }
          let subObj = subjMap.get(normSub);
          if (!subObj) {
            subObj = {
              subject: e.subjectName,
              subjectId: Number(e.subjectId || 0),
              teacher: resolveSubjectTeacher(e.subjectId, e.subjectName, [e]),
              marks: [],
              avgFive: null,
              avgHundred: null,
              avgOriginal: null,
              finalMark: null,
            };
            pb.subjects.push(subObj);
            subjMap.set(normSub, subObj);
            addedToBucket = true;
          }
          subObj.marks.push({
            id: e.id || `raw-${normSub}-${e.date}-${subObj.marks.length}`,
            val: e.val,
            hundred: e.hundred,
            original: e.original,
            orig: e.orig,
            weight: e.weight || 1,
            form: e.form || 'Работа на уроке',
            topic: e.topic || '',
            comment: e.comment || '',
            date: e.date || '',
            teacher: e.teacher || subObj.teacher || '',
            isExam: false,
          });
          if (!subObj.teacher) {
            subObj.teacher = resolveSubjectTeacher(subObj.subjectId, subObj.subject, subObj.marks);
          }
        });

        pb.subjects.forEach((sub) => {
          if (!sub.teacher) {
            sub.teacher = resolveSubjectTeacher(sub.subjectId, sub.subject, sub.marks);
          }
        });
        if (addedToBucket) {
          pb.subjects.sort((a, c) => a.subject.localeCompare(c.subject, 'ru'));
        }
      });
    }
  } else {
    // 2) Fallback / Enrichment via /core/api/marks + flattened periods_schedules
    const buildSubjectListFromEntries = (entries) => {
      const bySubj = {};
      entries.forEach((e) => {
        bySubj[e.subjectName] = bySubj[e.subjectName] || [];
        bySubj[e.subjectName].push(e);
      });
      return Object.keys(bySubj)
        .sort((a, b) => a.localeCompare(b, 'ru'))
        .map((subject) => ({
          subject,
          subjectId: Number(bySubj[subject]?.[0]?.subjectId || 0),
          teacher: resolveSubjectTeacher(bySubj[subject]?.[0]?.subjectId, subject, bySubj[subject]),
          marks: bySubj[subject],
        }));
    };

    if (flatPeriods.length > 0) {
      marksByPeriod = flatPeriods.map((p) => {
        const matched = rawMarkEntries.filter((e) => {
          if (!e.date || !p.startIso || !p.endIso) return true;
          return e.date >= p.startIso && e.date <= p.endIso;
        });
        return {
          id: p.id,
          label: p.name,
          startIso: p.startIso,
          endIso: p.endIso,
          subjects: buildSubjectListFromEntries(matched),
        };
      });
      const anyMatched = marksByPeriod.some((p) => p.subjects.some((s) => s.marks.length > 0));
      if (!anyMatched && rawMarkEntries.length > 0) {
        marksByPeriod = [{ id: 'all', label: 'Текущий период', subjects: buildSubjectListFromEntries(rawMarkEntries) }];
      } else {
        marksByPeriod.sort((a, b) => {
          const aActive = a.startIso && a.endIso && todayIso >= a.startIso && todayIso <= a.endIso ? 1 : 0;
          const bActive = b.startIso && b.endIso && todayIso >= b.startIso && todayIso <= b.endIso ? 1 : 0;
          if (aActive !== bActive) return bActive - aActive;
          const aCount = a.subjects.reduce((s, sub) => s + sub.marks.length, 0);
          const bCount = b.subjects.reduce((s, sub) => s + sub.marks.length, 0);
          return bCount - aCount;
        });
      }
    } else {
      marksByPeriod = [{ id: 'current', label: 'Текущий период', subjects: buildSubjectListFromEntries(rawMarkEntries) }];
    }
  }

  // Final marks with clear periodLabel + deduplication
  const rawFinals = Array.isArray(live.finalMarks) ? live.finalMarks : [];
  const finalSeen = new Set();
  const finalMarks = [];

  const pushFinal = (subject, value, periodLabel, periodId = null) => {
    const cleanVal = String(value ?? '').trim();
    if (!cleanVal || cleanVal === '—' || cleanVal === 'null') return;
    const cleanPeriod = String(periodLabel || 'Аттестация').trim();
    const dedupKey = `${subject}::${cleanPeriod}::${cleanVal}`;
    if (finalSeen.has(dedupKey)) return;
    finalSeen.add(dedupKey);
    finalMarks.push({ subject, value: cleanVal, periodLabel: cleanPeriod, periodId });
  };

  rawFinals.forEach((fm) => {
    const subject = subjectById[fm.subject_id] || fm.subject_name || `Предмет #${fm.subject_id || ''}`;
    const pid = fm.period_id || fm.attestation_period_id || fm.ae_period_id || null;
    const periodLabel =
      (pid != null && periodIdToName[pid]) ||
      (fm.year_mark || fm.is_year_mark ? 'Годовая' : '') ||
      fm.mark_type ||
      'Период';
    const val = fm.grade?.origin ?? fm.value;
    pushFinal(subject, val, periodLabel, pid);
  });

  progressFinalExtras.forEach((pf) => {
    pushFinal(pf.subject, pf.value, pf.periodLabel);
  });

  // Backfill subject.finalMark in marksByPeriod from finalMarks if missing
  if (finalMarks.length > 0 && marksByPeriod.length > 0) {
    marksByPeriod.forEach((pb) => {
      const pLower = String(pb.label || '').trim().toLowerCase();
      pb.subjects.forEach((sub) => {
        if (sub.finalMark != null && String(sub.finalMark).trim() !== '') return;
        const match = finalMarks.find(
          (fm) =>
            fm.subject === sub.subject &&
            String(fm.periodLabel || '').trim().toLowerCase() === pLower
        );
        if (match) sub.finalMark = match.value;
      });
    });
  }

  // Attendance days map (supports single-day and multi-day date_from..date_to ranges)
  const expandDateRange = (fromIso, toIso) => {
    if (!fromIso) return [];
    if (!toIso || toIso <= fromIso) return [fromIso];
    const [fy, fm, fd] = fromIso.split('-').map(Number);
    const [ty, tm, td] = toIso.split('-').map(Number);
    if (!fy || !fm || !fd || !ty || !tm || !td) return [fromIso];
    const startMs = Date.UTC(fy, fm - 1, fd);
    const endMs = Date.UTC(ty, tm - 1, td);
    const days = [];
    for (let ms = startMs, count = 0; ms <= endMs && count < 60; ms += 86400000, count++) {
      const d = new Date(ms);
      days.push(
        `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
      );
    }
    return days;
  };

  const attendanceDays = {};
  (Array.isArray(live.attendanceNotifications) ? live.attendanceNotifications : []).forEach((an) => {
    const fromIso = toIsoDate(an.date_from || an.date || '');
    const toIso = toIsoDate(an.date_to || '');
    if (!fromIso) return;
    const isPartial =
      an.all_day === false ||
      (an.all_day == null && Array.isArray(an.lesson_numbers) && an.lesson_numbers.length > 0);
    expandDateRange(fromIso, toIso).forEach((iso) => {
      attendanceDays[iso] = {
        id: an.id,
        type: isPartial ? 'partial' : 'complete',
        reason: an.reason_name || an.description || 'Уведомление об отсутствии',
        comment: an.description || '',
        events: attendanceDays[iso]?.events || [],
      };
    });
  });
  (Array.isArray(live.events) ? live.events : []).forEach((ev) => {
    const iso = toIsoDate(ev.start_at || ev.begin_date || ev.date || '');
    if (!iso) return;
    const prev = attendanceDays[iso] || { events: [] };
    attendanceDays[iso] = {
      ...prev,
      events: [
        ...(prev.events || []),
        { title: ev.title || ev.name || 'Событие', time: String(ev.start_at || '').slice(11, 16) },
      ],
    };
  });

  // Attendance reasons
  const reasonsRaw = Array.isArray(live.attendanceReasons) ? live.attendanceReasons : [];
  const attendanceReasons =
    reasonsRaw.length > 0
      ? reasonsRaw.map((r) => ({ id: r.id, name: r.name || r.title || 'Причина' }))
      : DEFAULT_ATTENDANCE_REASONS;

  // News
  const news = (Array.isArray(live.news) ? live.news : []).map((n, i) => ({
    id: n.id || i + 1,
    title: n.title || 'Новость школы',
    body: n.body || n.text || '',
    date: toIsoDate(n.created_at || n.date || '') || todayIso,
    unread: !n.read,
  }));

  // Chats
  const chats = (Array.isArray(live.chats) ? live.chats : []).map((c, i) => ({
    id: c.id || i + 1,
    title: c.name || c.title || 'Чат',
    unread: c.unread_count || 0,
    messages: Array.isArray(c.messages)
      ? c.messages.map((m, j) => ({
          id: m.id || j + 1,
          from: m.is_my ? 'me' : 'other',
          author: m.author_name || '',
          text: m.body || m.text || '',
          time: String(m.created_at || '').slice(11, 16),
        }))
      : [],
  }));

  return {
    authSummary: auth,
    activeProfile,
    profiles: studentsProfiles.length > 0 ? studentsProfiles : activeProfile.name ? [activeProfile] : [],
    lessonsByDate,
    studentHomeworksRaw,
    parentSignedDates,
    marksByPeriod,
    finalMarks,
    attendanceDays,
    attendanceReasons,
    news,
    chats,
    networkError: live.networkError || '',
    fetchedAt: live.fetchedAt || 0,
  };
}

export function isSameHomeworkSubject(candSubjectId, candSubjectName, targetSubjectId, targetSubjectName) {
  const cId = Number(candSubjectId || 0);
  const tId = Number(targetSubjectId || 0);
  if (cId > 0 && tId > 0) return cId === tId;
  const cName = normalizeSubjectName(candSubjectName);
  const tName = normalizeSubjectName(targetSubjectName);
  return Boolean(cName && tName && cName === tName);
}

function normalizeHistoryAttachments(rawAttachments) {
  if (!Array.isArray(rawAttachments)) return [];
  const mapped = rawAttachments
    .map((att, idx) => {
      if (!att) return null;
      if (typeof att === 'string') {
        const url = toAbsoluteUrl(att);
        const name = extractFileNameFromPath(att) || `Файл ${idx + 1}`;
        return url ? { id: null, name, url } : null;
      }
      if (typeof att !== 'object') return null;
      const rawPath = att.url || att.path || att.download_url || att.external_link || att.link || '';
      const url = toAbsoluteUrl(rawPath);
      const name = getAttachmentDisplayName(att) || extractFileNameFromPath(rawPath) || `Файл ${idx + 1}`;
      if (!url && !name) return null;
      return {
        id: att.id ?? null,
        name,
        url,
        ...(att.isExternal ? { isExternal: true } : {}),
      };
    })
    .filter(Boolean);
  return dedupeAttachmentList(mapped);
}

function normalizeHistoryItem(raw, isServer = false) {
  if (!raw || typeof raw !== 'object') return null;
  const datePreparedFor = toIsoDate(raw.datePreparedFor || raw.date_prepared_for || raw.date || '');
  const dateAssignedOn = toIsoDate(raw.dateAssignedOn || raw.date_assigned_on || raw.createdAt || raw.created_at || '');
  const text = cleanEposText(raw.text ?? raw.description);
  const comment = cleanEposText(raw.comment);
  const rawComments = Array.isArray(raw.comments) ? raw.comments : [];
  const comments = mergeComments(
    rawComments.map((c, idx) =>
      typeof c === 'string'
        ? { id: `cmt-${idx}`, author: 'Комментарий', text: cleanEposText(c), date: datePreparedFor || dateAssignedOn }
        : {
            id: c?.id ?? `cmt-${idx}`,
            author: c?.author || c?.author_name || c?.teacher_name || 'Комментарий',
            text: cleanEposText(c?.text ?? c?.comment ?? c?.content),
            date: toIsoDate(c?.date || c?.created_at || '') || datePreparedFor || dateAssignedOn,
          }
    ),
    comment
      ? [
          {
            id: `self-${raw.id || raw.homeworkEntryId || '0'}`,
            author: 'Мой ответ',
            text: comment,
            date: datePreparedFor || dateAssignedOn,
          },
        ]
      : []
  );

  const attachments = normalizeHistoryAttachments(raw.attachments);
  const attachmentIds = Array.isArray(raw.attachmentIds)
    ? raw.attachmentIds.map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0)
    : [];

  if (!text && attachments.length === 0 && comments.length === 0) {
    return null;
  }

  return {
    id: raw.id ?? null,
    homeworkEntryId: Number(raw.homeworkEntryId || raw.homework_entry_id || 0),
    homeworkId: Number(raw.homeworkId || raw.homework_id || 0),
    subjectId: Number(raw.subjectId || raw.subject_id || 0),
    subjectName: cleanEposText(raw.subjectName || raw.subject_name),
    datePreparedFor,
    dateAssignedOn,
    lessonTopic: cleanEposText(raw.lessonTopic || raw.topic),
    text,
    comment,
    comments,
    attachments,
    attachmentIds,
    done: Boolean(raw.done ?? raw.is_ready),
    _isServer: Boolean(isServer),
  };
}

/**
 * Instantly collects available homework history for the target subject from
 * already-loaded lessonsByDate and studentHomeworksRaw.
 */
export function collectLocalHomeworkHistory(eposState, lesson) {
  if (!eposState || !lesson) return [];
  const targetSubjectId = Number(lesson.subjectId || lesson.homework?.subjectId || 0);
  const targetSubjectName = cleanEposText(lesson.subject || lesson.homework?.subjectName);
  const collected = [];

  Object.entries(eposState.lessonsByDate || {}).forEach(([dateIso, dayLessons]) => {
    if (!Array.isArray(dayLessons)) return;
    dayLessons.forEach((l) => {
      if (!l || !hasLessonHomework(l)) return;
      if (!isSameHomeworkSubject(l.subjectId, l.subject, targetSubjectId, targetSubjectName)) return;
      const hw = l.homework;
      collected.push({
        id: hw.id ?? null,
        homeworkEntryId: Number(hw.homeworkEntryId || 0),
        homeworkId: Number(hw.homeworkId || 0),
        subjectId: Number(l.subjectId || hw.subjectId || 0),
        subjectName: l.subject || hw.subjectName || targetSubjectName,
        datePreparedFor: hw.datePreparedFor || dateIso,
        dateAssignedOn: hw.dateAssignedOn || '',
        lessonTopic: cleanEposText(l.topic),
        text: cleanEposText(hw.text),
        comment: cleanEposText(hw.comment),
        comments: Array.isArray(hw.comments) ? hw.comments : [],
        attachments: Array.isArray(hw.attachments) ? hw.attachments : [],
        attachmentIds: Array.isArray(hw.attachmentIds) ? hw.attachmentIds : [],
        done: Boolean(hw.done),
      });
    });
  });

  (Array.isArray(eposState.studentHomeworksRaw) ? eposState.studentHomeworksRaw : []).forEach((hw) => {
    if (!hw || !hasLessonHomework({ homework: hw })) return;
    if (!isSameHomeworkSubject(hw.subjectId, hw.subjectName, targetSubjectId, targetSubjectName)) return;
    collected.push({
      id: hw.id ?? null,
      homeworkEntryId: Number(hw.homeworkEntryId || 0),
      homeworkId: Number(hw.homeworkId || 0),
      subjectId: Number(hw.subjectId || 0),
      subjectName: hw.subjectName || targetSubjectName,
      datePreparedFor: hw.datePreparedFor || '',
      dateAssignedOn: hw.dateAssignedOn || '',
      lessonTopic: '',
      text: cleanEposText(hw.text),
      comment: cleanEposText(hw.comment),
      comments: Array.isArray(hw.comments) ? hw.comments : [],
      attachments: Array.isArray(hw.attachments) ? hw.attachments : [],
      attachmentIds: Array.isArray(hw.attachmentIds) ? hw.attachmentIds : [],
      done: Boolean(hw.done),
    });
  });

  return collected;
}

/**
 * Merges local cache entries with remote server homework history entries,
 * deduplicating by entry/student_hw IDs and normalized content, enriching topics,
 * and sorting newest-first.
 */
export function mergeHomeworkHistoryItems(localItems = [], serverItems = [], lessonsByDate = {}, targetLesson = null) {
  const targetSubjectId = Number(targetLesson?.subjectId || targetLesson?.homework?.subjectId || 0);
  const targetSubjectName = cleanEposText(targetLesson?.subject || targetLesson?.homework?.subjectName);

  const topicByDate = {};
  Object.entries(lessonsByDate || {}).forEach(([dateIso, dayLessons]) => {
    if (!Array.isArray(dayLessons)) return;
    dayLessons.forEach((l) => {
      if (!l || !cleanEposText(l.topic)) return;
      if (targetSubjectId > 0 || targetSubjectName) {
        if (!isSameHomeworkSubject(l.subjectId, l.subject, targetSubjectId, targetSubjectName)) return;
      }
      if (!topicByDate[dateIso]) {
        topicByDate[dateIso] = cleanEposText(l.topic);
      }
    });
  });

  const combined = [
    ...(Array.isArray(localItems) ? localItems : []).map((x) => normalizeHistoryItem(x, false)),
    ...(Array.isArray(serverItems) ? serverItems : []).map((x) => normalizeHistoryItem(x, true)),
  ].filter(Boolean);

  const result = [];
  const keyIndex = new Map();

  const keysOf = (item) => {
    const keys = [];
    if (item.homeworkEntryId > 0) keys.push(`entry:${item.homeworkEntryId}`);
    const numId = typeof item.id === 'number' ? item.id : /^\d+$/.test(String(item.id || '')) ? Number(item.id) : 0;
    if (numId > 0) keys.push(`id:${numId}`);
    if (item.homeworkId > 0 && item.datePreparedFor) keys.push(`hw:${item.homeworkId}:${item.datePreparedFor}`);
    const normTxt = item.text.toLowerCase().replace(/\s+/g, ' ');
    const attSig = item.attachments
      .map((a) => String(a.id || a.name || '').trim().toLowerCase())
      .filter(Boolean)
      .sort()
      .join('|');
    const datePart = item.datePreparedFor || item.dateAssignedOn;
    if (datePart && (normTxt || attSig)) {
      keys.push(`content:${datePart}::${normTxt}::${attSig}`);
    }
    return keys;
  };

  combined.forEach((item) => {
    const keys = keysOf(item);
    let existingIdx;
    for (const k of keys) {
      if (keyIndex.has(k)) {
        existingIdx = keyIndex.get(k);
        break;
      }
    }

    if (existingIdx !== undefined) {
      const prev = result[existingIdx];
      const merged = {
        ...prev,
        id: prev.id && /^\d+$/.test(String(prev.id)) ? prev.id : item.id ?? prev.id,
        homeworkEntryId: prev.homeworkEntryId || item.homeworkEntryId,
        homeworkId: prev.homeworkId || item.homeworkId,
        subjectId: prev.subjectId || item.subjectId,
        subjectName: prev.subjectName || item.subjectName,
        datePreparedFor: prev.datePreparedFor || item.datePreparedFor,
        dateAssignedOn: prev.dateAssignedOn || item.dateAssignedOn,
        lessonTopic: prev.lessonTopic || item.lessonTopic,
        text: item._isServer && item.text ? item.text : prev.text || item.text,
        comment: item._isServer && item.comment ? item.comment : prev.comment || item.comment,
        comments: mergeComments(prev.comments, item.comments),
        attachments: mergeAttachments(prev.attachments, item.attachments),
        attachmentIds: Array.from(new Set([...(prev.attachmentIds || []), ...(item.attachmentIds || [])])),
        done: item._isServer ? item.done : Boolean(prev.done || item.done),
      };
      result[existingIdx] = merged;
      keysOf(merged).forEach((k) => keyIndex.set(k, existingIdx));
      return;
    }

    const idx = result.length;
    const enriched = {
      ...item,
      lessonTopic: item.lessonTopic || (item.datePreparedFor ? topicByDate[item.datePreparedFor] || '' : ''),
    };
    delete enriched._isServer;
    result.push(enriched);
    keys.forEach((k) => keyIndex.set(k, idx));
  });

  result.forEach((item) => {
    if (!item.lessonTopic && item.datePreparedFor && topicByDate[item.datePreparedFor]) {
      item.lessonTopic = topicByDate[item.datePreparedFor];
    }
  });

  result.sort((a, b) => {
    const da = a.datePreparedFor || a.dateAssignedOn || '';
    const db = b.datePreparedFor || b.dateAssignedOn || '';
    if (da !== db) return db.localeCompare(da);
    const aa = a.dateAssignedOn || '';
    const ab = b.dateAssignedOn || '';
    if (aa !== ab) return ab.localeCompare(aa);
    return Number(b.homeworkEntryId || b.id || 0) - Number(a.homeworkEntryId || a.id || 0);
  });

  return result;
}
