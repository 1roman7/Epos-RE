import React, { useState } from 'react';
import { IconChevron } from './Icons';

const MONTHS = [
  { id: '2026-11', label: 'Ноябрь 2026', year: 2026, month: 10, daysInMonth: 30, firstDow: 6 }, // Nov 1 2026 = Sunday (index 6 in Mon-Sun)
  { id: '2026-12', label: 'Декабрь 2026', year: 2026, month: 11, daysInMonth: 31, firstDow: 1 }, // Dec 1 2026 = Tuesday (index 1)
];

const REASONS = [
  'Болезнь (справка / вызов врача)',
  'По семейным обстоятельствам',
  'Участие в олимпиаде / соревнованиях',
  'Плановый приём у врача',
];

export default function AttendanceScreen({
  attendanceDays,
  onSaveAbsence,
  onDeleteAbsence,
}) {
  const [monthIdx, setMonthIdx] = useState(1); // December
  const [selectedDate, setSelectedDate] = useState('2026-12-08');
  const [creating, setCreating] = useState(false);
  const [absMode, setAbsMode] = useState('complete'); // 'complete' | 'partial'
  const [absReason, setAbsReason] = useState(REASONS[0]);
  const [absComment, setAbsComment] = useState('');
  const [selectedLessons, setSelectedLessons] = useState(['1. Алгебра', '2. Русский язык', '3. Физика']);

  const m = MONTHS[monthIdx];
  const cells = [];
  for (let i = 0; i < m.firstDow; i++) cells.push(null);
  for (let d = 1; d <= m.daysInMonth; d++) {
    const iso = `${m.id}-${String(d).padStart(2, '0')}`;
    cells.push({ day: d, iso });
  }

  const dayInfo = attendanceDays[selectedDate];
  const allSampleLessons = ['1. Алгебра', '2. Русский язык', '3. Физика', '4. Английский язык', '5. История России'];

  const toggleLessonCheck = (name) => {
    setSelectedLessons((prev) =>
      prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]
    );
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    onSaveAbsence(selectedDate, {
      type: absMode,
      reason: absReason,
      comment: absComment.trim() || (absMode === 'complete' ? 'Весь учебный день' : 'Частичное отсутствие'),
      lessons: absMode === 'complete' ? allSampleLessons : selectedLessons,
      events: dayInfo?.events || [],
    });
    setCreating(false);
    setAbsComment('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Legend matching official APK */}
      <div className="card" style={{ padding: '10px 12px', display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
          <span style={{ width: 12, height: 12, borderRadius: 99, background: '#FFAE88', border: '1px solid rgba(0,0,0,0.08)' }} />
          Полное отсутствие
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
          <span style={{ width: 12, height: 12, borderRadius: 99, background: '#A7DFEA', border: '1px solid rgba(0,0,0,0.08)' }} />
          Частичное
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
          <span style={{ width: 7, height: 7, borderRadius: 99, background: '#EF4444' }} />
          Событие школы
        </div>
      </div>

      {/* Month Grid */}
      <div className="card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <button
            className="icon-btn"
            style={{ width: 32, height: 32, opacity: monthIdx === 0 ? 0.35 : 1 }}
            disabled={monthIdx === 0}
            onClick={() => setMonthIdx(0)}
          >
            <IconChevron dir="left" size={15} />
          </button>
          <div style={{ fontSize: 14.5, fontWeight: 700 }}>{m.label}</div>
          <button
            className="icon-btn"
            style={{ width: 32, height: 32, opacity: monthIdx === 1 ? 0.35 : 1 }}
            disabled={monthIdx === 1}
            onClick={() => setMonthIdx(1)}
          >
            <IconChevron dir="right" size={15} />
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, textAlign: 'center', fontSize: 11, fontWeight: 600, color: 'var(--text-muted)' }}>
          {['ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ', 'СБ', 'ВС'].map((d) => (
            <div key={d} style={{ padding: '4px 0' }}>{d}</div>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 5 }}>
          {cells.map((c, idx) => {
            if (!c) return <div key={`empty-${idx}`} />;
            const info = attendanceDays[c.iso];
            const isSelected = c.iso === selectedDate;
            const isToday = c.iso === '2026-12-08';
            const dow = idx % 7;
            const isWeekend = dow === 5 || dow === 6;

            let bg = 'transparent';
            if (info?.type === 'complete') bg = '#FFAE88';
            else if (info?.type === 'partial') bg = '#A7DFEA';

            return (
              <button
                key={c.iso}
                onClick={() => {
                  setSelectedDate(c.iso);
                  setCreating(false);
                }}
                className="tabular"
                style={{
                  height: 38,
                  borderRadius: 11,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  position: 'relative',
                  background: bg,
                  fontSize: 13.5,
                  fontWeight: isSelected || isToday ? 700 : 500,
                  color: isWeekend ? 'var(--text-muted)' : 'var(--text-primary)',
                  outline: isSelected ? '2px solid var(--accent)' : isToday ? '1.5px solid var(--border-strong)' : 'none',
                  outlineOffset: -1,
                }}
              >
                {c.day}
                {info?.events?.length > 0 && (
                  <span style={{ position: 'absolute', bottom: 4, width: 5, height: 5, borderRadius: 99, background: '#EF4444' }} />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Day Details */}
      <div className="card" style={{ padding: 13, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div>
            <div style={{ fontSize: 14, fontWeight: 700 }}>Дата: {selectedDate.split('-').reverse().join('.')}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {dayInfo?.type === 'complete'
                ? 'Полное отсутствие на уроках'
                : dayInfo?.type === 'partial'
                  ? 'Частичное отсутствие на уроках'
                  : 'Присутствие без пропусков'}
            </div>
          </div>

          {dayInfo?.reason && (
            <button
              onClick={() => onDeleteAbsence(selectedDate)}
              className="chip-btn"
              style={{ color: 'var(--red-text)', borderColor: 'rgba(180,35,24,0.25)', fontSize: 11.5 }}
            >
              Удалить уведомление
            </button>
          )}
        </div>

        {dayInfo?.reason && (
          <div style={{ padding: 10, borderRadius: 10, background: 'var(--bg-surface-muted)', fontSize: 12.5, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div><strong>Причина:</strong> {dayInfo.reason}</div>
            {dayInfo.comment && <div style={{ color: 'var(--text-secondary)' }}>{dayInfo.comment}</div>}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
              {dayInfo.lessons.map((l) => (
                <span key={l} style={{ fontSize: 11, padding: '3px 8px', borderRadius: 999, background: '#FFFFFF', border: '1px solid var(--border-hairline)' }}>
                  {l}
                </span>
              ))}
            </div>
          </div>
        )}

        {dayInfo?.events?.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div className="section-label">Мероприятия на день</div>
            {dayInfo.events.map((ev, i) => (
              <div key={i} style={{ padding: '9px 11px', borderRadius: 10, background: 'var(--red-soft)', color: '#7F1D1D', fontSize: 12.5 }}>
                <div style={{ fontWeight: 700 }}>{ev.title}</div>
                <div style={{ fontSize: 11.5, opacity: 0.85 }}>{ev.time}</div>
              </div>
            ))}
          </div>
        )}

        {!creating ? (
          <button className="primary-btn" onClick={() => setCreating(true)}>
            + Создать уведомление об отсутствии
          </button>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 4, borderTop: '1px solid var(--border-hairline)' }}>
            <div className="segmented">
              <button type="button" className={`seg-btn ${absMode === 'complete' ? 'active' : ''}`} onClick={() => setAbsMode('complete')}>
                Весь день
              </button>
              <button type="button" className={`seg-btn ${absMode === 'partial' ? 'active' : ''}`} onClick={() => setAbsMode('partial')}>
                Выбрать уроки
              </button>
            </div>

            {absMode === 'partial' && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {allSampleLessons.map((l) => {
                  const active = selectedLessons.includes(l);
                  return (
                    <button
                      key={l}
                      type="button"
                      className={`chip-btn ${active ? 'active' : ''}`}
                      onClick={() => toggleLessonCheck(l)}
                      style={{ fontSize: 11.5 }}
                    >
                      {l}
                    </button>
                  );
                })}
              </div>
            )}

            <label style={{ fontSize: 12, fontWeight: 600 }}>
              Причина:
              <select
                value={absReason}
                onChange={(e) => setAbsReason(e.target.value)}
                style={{
                  width: '100%',
                  marginTop: 5,
                  padding: '9px 10px',
                  borderRadius: 10,
                  border: '1px solid var(--border-strong)',
                  background: '#FFFFFF',
                  fontSize: 13.5,
                }}
              >
                {REASONS.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </label>

            <input
              type="text"
              placeholder="Подробнее (по желанию)..."
              value={absComment}
              onChange={(e) => setAbsComment(e.target.value)}
              style={{
                width: '100%',
                padding: '9px 11px',
                borderRadius: 10,
                border: '1px solid var(--border-strong)',
                fontSize: 14,
              }}
            />

            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="secondary-btn" onClick={() => setCreating(false)}>
                Отмена
              </button>
              <button type="submit" className="primary-btn">
                Сохранить уведомление
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
