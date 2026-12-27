import React, { useState } from 'react';
import { INITIAL_TEACHER_JOURNAL } from '../data/mockEposData';

export default function JournalScreen({ onShowToast }) {
  const [journal, setJournal] = useState(INITIAL_TEACHER_JOURNAL);
  const [editingCell, setEditingCell] = useState(null); // { studentId, colIdx }

  const choices = ['5', '4', '3', '2', 'Н', '—'];

  const setCellValue = (studentId, colIdx, val) => {
    setJournal((prev) => ({
      ...prev,
      students: prev.students.map((st) =>
        st.id === studentId
          ? { ...st, marks: st.marks.map((m, i) => (i === colIdx ? val : m)) }
          : st
      ),
    }));
    setEditingCell(null);
    onShowToast(`Выставлено «${val}» в журнал`);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="card" style={{ padding: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <div style={{ fontSize: 14.5, fontWeight: 700 }}>{journal.classTitle}</div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Нажмите на любую ячейку, чтобы поставить оценку или «Н»</div>
        </div>
      </div>

      <div className="card" style={{ overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
            <thead>
              <tr style={{ background: 'var(--bg-surface-muted)', color: 'var(--text-secondary)' }}>
                <th style={{ textAlign: 'left', padding: '9px 12px', fontWeight: 600 }}>Ученик</th>
                {journal.dates.map((d) => (
                  <th key={d} style={{ padding: '9px 6px', fontWeight: 600, textAlign: 'center' }}>{d}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {journal.students.map((st, idx) => (
                <tr key={st.id} style={{ borderTop: '1px solid var(--border-hairline)', background: idx % 2 === 1 ? '#FAF9F6' : '#FFFFFF' }}>
                  <td style={{ padding: '9px 12px', fontWeight: 600, whiteSpace: 'nowrap' }}>{st.name}</td>
                  {st.marks.map((val, colIdx) => {
                    const isEditing = editingCell?.studentId === st.id && editingCell?.colIdx === colIdx;
                    return (
                      <td key={colIdx} style={{ padding: 4, textAlign: 'center' }}>
                        <button
                          onClick={() => setEditingCell(isEditing ? null : { studentId: st.id, colIdx })}
                          className="mono"
                          style={{
                            width: 32,
                            height: 30,
                            borderRadius: 8,
                            fontWeight: 700,
                            fontSize: 13,
                            background:
                              val === '5'
                                ? 'var(--green-soft)'
                                : val === '4'
                                  ? 'var(--blue-soft)'
                                  : val === 'Н'
                                    ? 'var(--amber-soft)'
                                    : val === '3' || val === '2'
                                      ? 'var(--red-soft)'
                                      : 'var(--bg-surface-muted)',
                            color:
                              val === '5'
                                ? 'var(--green-text)'
                                : val === '4'
                                  ? 'var(--blue-text)'
                                  : val === 'Н'
                                    ? 'var(--amber-text)'
                                    : val === '3' || val === '2'
                                      ? 'var(--red-text)'
                                      : 'var(--text-muted)',
                            outline: isEditing ? '2px solid var(--accent)' : 'none',
                          }}
                        >
                          {val}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {editingCell && (
          <div style={{ padding: 10, borderTop: '1px solid var(--border-hairline)', background: 'var(--bg-surface-muted)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 600 }}>Выберите отметку:</span>
            <div style={{ display: 'flex', gap: 5 }}>
              {choices.map((c) => (
                <button
                  key={c}
                  onClick={() => setCellValue(editingCell.studentId, editingCell.colIdx, c)}
                  className="chip-btn"
                  style={{ fontWeight: 700, padding: '5px 10px' }}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
