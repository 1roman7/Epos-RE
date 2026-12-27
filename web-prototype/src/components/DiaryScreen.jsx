import React, { useState } from 'react';
import { EDU_TYPES, WEEKS } from '../data/mockEposData';
import { formatMarkValue, getGradeClass } from '../utils/gradeFormat';
import { IconCheck, IconChevron, IconPaperclip } from './Icons';

export default function DiaryScreen({
  lessonsByDate,
  gradeScale,
  onToggleHomeworkDone,
  onSelectLesson,
  onOpenGradeToast,
  onSignAwareJournal,
  parentSignedDates,
}) {
  const [weekIdx, setWeekIdx] = useState(1); // w_curr = 8-14 дек
  const [selectedIso, setSelectedIso] = useState('2026-12-08');
  const [onlyWithHw, setOnlyWithHw] = useState(false);

  const week = WEEKS[weekIdx];
  const dayMeta = week.days.find((d) => d.iso === selectedIso) || week.days[0];
  const rawLessons = lessonsByDate[dayMeta.iso] || [];
  const lessons = onlyWithHw ? rawLessons.filter((l) => l.homework) : rawLessons;

  const grouped = Object.keys(EDU_TYPES)
    .map((typeKey) => ({
      typeKey,
      ...EDU_TYPES[typeKey],
      items: lessons.filter((l) => l.eduType === typeKey),
    }))
    .filter((g) => g.items.length > 0);

  const currentLesson = rawLessons.find((l) => l.isCurrent);
  const hwTotal = rawLessons.filter((l) => l.homework).length;
  const hwDone = rawLessons.filter((l) => l.homework?.done).length;
  const isSigned = !!parentSignedDates[dayMeta.iso];

  const handleChangeWeek = (delta) => {
    const nextIdx = Math.max(0, Math.min(WEEKS.length - 1, weekIdx + delta));
    setWeekIdx(nextIdx);
    setSelectedIso(WEEKS[nextIdx].days[0].iso);
  };

  const jumpToToday = () => {
    setWeekIdx(1);
    setSelectedIso('2026-12-08');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Week Header & Controls */}
      <div className="card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              className="icon-btn"
              style={{ width: 30, height: 30, opacity: weekIdx === 0 ? 0.35 : 1 }}
              disabled={weekIdx === 0}
              onClick={() => handleChangeWeek(-1)}
              aria-label="Предыдущая неделя"
            >
              <IconChevron dir="left" size={15} />
            </button>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 700, letterSpacing: '-0.01em' }}>
                {dayMeta.num} {dayMeta.month}
                {dayMeta.isToday && (
                  <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 600, color: 'var(--accent-text)', background: 'var(--accent-soft)', padding: '2px 7px', borderRadius: 999 }}>
                    Сегодня
                  </span>
                )}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{week.rangeText}</div>
            </div>
            <button
              className="icon-btn"
              style={{ width: 30, height: 30, opacity: weekIdx === WEEKS.length - 1 ? 0.35 : 1 }}
              disabled={weekIdx === WEEKS.length - 1}
              onClick={() => handleChangeWeek(1)}
              aria-label="Следующая неделя"
            >
              <IconChevron dir="right" size={15} />
            </button>
          </div>

          <div style={{ display: 'flex', gap: 6 }}>
            {selectedIso !== '2026-12-08' && (
              <button className="chip-btn" onClick={jumpToToday} style={{ fontSize: 11.5, padding: '5px 9px' }}>
                К сегодня
              </button>
            )}
            <button
              className={`chip-btn ${onlyWithHw ? 'active' : ''}`}
              onClick={() => setOnlyWithHw((v) => !v)}
              style={{ fontSize: 11.5, padding: '5px 9px' }}
            >
              ДЗ ({hwDone}/{hwTotal})
            </button>
          </div>
        </div>

        {/* 7-day timeline strip */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4 }}>
          {week.days.map((d) => {
            const active = d.iso === dayMeta.iso;
            const dayLessons = lessonsByDate[d.iso] || [];
            const hasGrades = dayLessons.some((l) => l.grades && l.grades.length > 0);
            const hasPendingHw = dayLessons.some((l) => l.homework && !l.homework.done);
            return (
              <button
                key={d.iso}
                onClick={() => setSelectedIso(d.iso)}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 3,
                  padding: '7px 2px',
                  borderRadius: 11,
                  background: active ? 'var(--accent)' : d.isToday ? 'var(--accent-soft)' : 'transparent',
                  color: active ? '#FFFFFF' : d.dow === 'СБ' || d.dow === 'ВС' ? 'var(--text-muted)' : 'var(--text-primary)',
                  border: active ? '1px solid var(--accent)' : '1px solid transparent',
                }}
              >
                <span style={{ fontSize: 10, fontWeight: 600, opacity: active ? 0.9 : 0.7 }}>{d.dow}</span>
                <span className="tabular" style={{ fontSize: 14, fontWeight: 700 }}>{d.num}</span>
                <span style={{ display: 'flex', gap: 3, height: 5, alignItems: 'center' }}>
                  {hasGrades && <span style={{ width: 4, height: 4, borderRadius: 99, background: active ? '#FFFFFF' : '#15733A' }} />}
                  {hasPendingHw && <span style={{ width: 4, height: 4, borderRadius: 99, background: active ? '#FDE68A' : '#D97706' }} />}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Current Lesson Banner */}
      {currentLesson && dayMeta.isToday && (
        <div
          className="card"
          style={{
            padding: '11px 13px',
            background: 'linear-gradient(135deg, #0D6E5B 0%, #0A5345 100%)',
            color: '#FFFFFF',
            border: 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 600, opacity: 0.9 }}>
              <span style={{ width: 6, height: 6, borderRadius: 99, background: '#6EE7B7' }} />
              СЕЙЧАС ИДЁТ · до звонка {currentLesson.minutesLeft} мин
            </div>
            <div style={{ fontSize: 14.5, fontWeight: 700, marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {currentLesson.num} урок · {currentLesson.subject}
            </div>
            <div style={{ fontSize: 11.5, opacity: 0.86 }}>
              {currentLesson.room} · {currentLesson.timeStart}–{currentLesson.timeEnd}
            </div>
          </div>
          <button
            onClick={() => onSelectLesson(currentLesson, dayMeta)}
            style={{
              flexShrink: 0,
              padding: '7px 11px',
              borderRadius: 10,
              background: 'rgba(255,255,255,0.16)',
              border: '1px solid rgba(255,255,255,0.28)',
              color: '#FFFFFF',
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            Подробнее
          </button>
        </div>
      )}

      {/* Lessons List */}
      {grouped.length === 0 ? (
        <div className="card" style={{ padding: '28px 16px', textAlign: 'center', color: 'var(--text-muted)' }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-secondary)' }}>
            {onlyWithHw ? 'На этот день нет домашних заданий' : 'Уроков нет — выходной или каникулы'}
          </div>
          <div style={{ fontSize: 12, marginTop: 4 }}>
            Выберите будний день выше или отключите фильтр ДЗ.
          </div>
        </div>
      ) : (
        grouped.map((group) => (
          <div key={group.typeKey} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="section-label">
              <span className="edu-dot" style={{ background: group.color }} />
              {group.label}
            </div>

            {group.items.map((lesson) => (
              <div
                key={lesson.id}
                className="card"
                style={{
                  padding: '11px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  borderLeft: `3px solid ${group.color}`,
                }}
              >
                {/* Top row: number + time + subject + grades */}
                <div
                  onClick={() => onSelectLesson(lesson, dayMeta)}
                  style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, cursor: 'pointer' }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, fontSize: 11.5, color: 'var(--text-muted)' }}>
                      <span className="mono" style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>
                        {lesson.num} · {lesson.timeStart}–{lesson.timeEnd}
                      </span>
                      <span>· {lesson.room}</span>
                      {lesson.replaced && (
                        <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 999, background: 'var(--amber-soft)', color: 'var(--amber-text)' }}>
                          Замена
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 15, fontWeight: 700, marginTop: 2, letterSpacing: '-0.01em' }}>
                      {lesson.subject}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 1, lineHeight: 1.35 }}>
                      {lesson.topic}
                    </div>
                  </div>

                  {/* Grades */}
                  {lesson.grades && lesson.grades.length > 0 && (
                    <div style={{ display: 'flex', gap: 4, flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
                      {lesson.grades.map((g) => (
                        <button
                          key={g.id}
                          onClick={() => onOpenGradeToast(lesson.subject, g)}
                          className={`grade-pill ${getGradeClass(g.val)}`}
                          title={`${g.form} (вес ×${g.weight})`}
                        >
                          {formatMarkValue(g, gradeScale)}
                          {g.weight > 1 && <span className="grade-weight">×{g.weight}</span>}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Homework block */}
                {lesson.homework && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 9,
                      padding: '8px 10px',
                      borderRadius: 10,
                      background: lesson.homework.done ? 'var(--bg-surface-muted)' : '#FAF9F6',
                      border: '1px solid var(--border-hairline)',
                    }}
                  >
                    <button
                      onClick={() => onToggleHomeworkDone(dayMeta.iso, lesson.id)}
                      aria-label="Отметить ДЗ выполненным"
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: 7,
                        flexShrink: 0,
                        marginTop: 1,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        background: lesson.homework.done ? 'var(--accent)' : '#FFFFFF',
                        border: lesson.homework.done ? '1px solid var(--accent)' : '1.5px solid var(--border-strong)',
                        color: '#FFFFFF',
                      }}
                    >
                      {lesson.homework.done && <IconCheck size={13} />}
                    </button>

                    <div
                      onClick={() => onSelectLesson(lesson, dayMeta)}
                      style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 11, fontWeight: 700, color: lesson.homework.done ? 'var(--accent-text)' : 'var(--text-secondary)' }}>
                          {lesson.homework.done ? 'ДЗ выполнено' : 'Домашнее задание'}
                        </span>
                        {lesson.homework.forMark && (
                          <span style={{ fontSize: 10, fontWeight: 600, padding: '1px 6px', borderRadius: 999, background: 'var(--blue-soft)', color: 'var(--blue-text)' }}>
                            На оценку
                          </span>
                        )}
                        {lesson.homework.attachments.length > 0 && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10.5, color: 'var(--text-muted)' }}>
                            <IconPaperclip size={11} /> {lesson.homework.attachments.length}
                          </span>
                        )}
                      </div>
                      <div
                        style={{
                          fontSize: 12.5,
                          color: lesson.homework.done ? 'var(--text-muted)' : 'var(--text-primary)',
                          textDecoration: lesson.homework.done ? 'line-through' : 'none',
                          marginTop: 2,
                          lineHeight: 1.38,
                        }}
                      >
                        {lesson.homework.text}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        ))
      )}

      {/* Parent aware journal footer */}
      {rawLessons.length > 0 && (
        <div className="card" style={{ padding: '10px 12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 600 }}>Ознакомление с дневником</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              {isSigned ? 'Подписано родителем за выбранный день' : 'Подтвердите просмотр уроков и ДЗ'}
            </div>
          </div>
          <button
            onClick={() => onSignAwareJournal(dayMeta.iso)}
            className="chip-btn"
            style={{
              background: isSigned ? 'var(--green-soft)' : 'var(--bg-surface)',
              color: isSigned ? 'var(--green-text)' : 'var(--text-primary)',
              borderColor: isSigned ? 'rgba(21,115,58,0.25)' : 'var(--border-strong)',
              fontWeight: 600,
            }}
          >
            {isSigned ? '✓ Подписано' : 'Подписать день'}
          </button>
        </div>
      )}
    </div>
  );
}
