import React, { useState } from 'react';
import { FINAL_MARKS_MATRIX } from '../data/mockEposData';
import {
  calcWeightedAverage,
  formatMarkValue,
  getGradeClass,
  howManyFivesNeeded,
} from '../utils/gradeFormat';
import { IconChevron } from './Icons';

export default function MarksScreen({
  marksByPeriod,
  gradeScale,
  onOpenGradeToast,
}) {
  const periods = Object.keys(marksByPeriod);
  const [subTab, setSubTab] = useState('all'); // 'all' | 'final'
  const [period, setPeriod] = useState(periods.includes('2 четверть') ? '2 четверть' : periods[0]);
  const [sortBy, setSortBy] = useState('default'); // 'default' | 'asc' | 'desc'
  const [expandedSubject, setExpandedSubject] = useState(null);
  const [whatIfMarks, setWhatIfMarks] = useState({}); // { [subjectId]: [{ val, hundred, orig, weight, isWhatIf: true }] }

  const subjects = marksByPeriod[period] || [];

  const enriched = subjects.map((sub) => {
    const simList = whatIfMarks[sub.id] || [];
    const combined = [...simList, ...sub.marks];
    const avg = calcWeightedAverage(combined, gradeScale);
    const fiveAvg = calcWeightedAverage(combined, 'five');
    const needFive = howManyFivesNeeded(combined, 4.5);
    return { ...sub, combined, avg, fiveAvg, needFive, simCount: simList.length };
  });

  const sorted = [...enriched].sort((a, b) => {
    if (sortBy === 'asc') return (a.fiveAvg ?? 0) - (b.fiveAvg ?? 0);
    if (sortBy === 'desc') return (b.fiveAvg ?? 0) - (a.fiveAvg ?? 0);
    return 0;
  });

  const overallMarks = enriched.flatMap((s) => s.combined);
  const overallAvg = calcWeightedAverage(overallMarks, gradeScale);

  const addWhatIf = (subjectId, val) => {
    const mapH = { 5: 95, 4: 80, 3: 65, 2: 40 };
    const newMark = {
      val,
      hundred: mapH[val] || 80,
      orig: String(val),
      weight: 1,
      date: 'Прогноз',
      form: 'Пробная оценка',
      comment: 'Смоделировано в калькуляторе ЭПОС',
      isWhatIf: true,
    };
    setWhatIfMarks((prev) => ({
      ...prev,
      [subjectId]: [newMark, ...(prev[subjectId] || [])],
    }));
  };

  const resetWhatIf = (subjectId) => {
    setWhatIfMarks((prev) => {
      const next = { ...prev };
      delete next[subjectId];
      return next;
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Sub-tabs */}
      <div className="segmented">
        <button className={`seg-btn ${subTab === 'all' ? 'active' : ''}`} onClick={() => setSubTab('all')}>
          Все оценки
        </button>
        <button className={`seg-btn ${subTab === 'final' ? 'active' : ''}`} onClick={() => setSubTab('final')}>
          Итоговые оценки
        </button>
      </div>

      {subTab === 'all' ? (
        <>
          {/* Period & Sort Summary Card */}
          <div className="card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Средний балл за период
                </div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 2 }}>
                  <span className="mono" style={{ fontSize: 26, fontWeight: 700, color: 'var(--accent-text)' }}>
                    {overallAvg != null ? (gradeScale === 'hundred' ? Math.round(overallAvg) : overallAvg.toFixed(2)) : '—'}
                  </span>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {overallMarks.length} оценок
                  </span>
                </div>
              </div>

              <select
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
                aria-label="Выбор периода"
                style={{
                  padding: '7px 10px',
                  borderRadius: 10,
                  border: '1px solid var(--border-strong)',
                  background: 'var(--bg-surface)',
                  fontSize: 13,
                  fontWeight: 600,
                  color: 'var(--text-primary)',
                }}
              >
                {periods.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button className={`chip-btn ${sortBy === 'default' ? 'active' : ''}`} onClick={() => setSortBy('default')} style={{ fontSize: 11.5, padding: '5px 9px' }}>
                По умолчанию
              </button>
              <button className={`chip-btn ${sortBy === 'desc' ? 'active' : ''}`} onClick={() => setSortBy('desc')} style={{ fontSize: 11.5, padding: '5px 9px' }}>
                Сначала высокие ↓
              </button>
              <button className={`chip-btn ${sortBy === 'asc' ? 'active' : ''}`} onClick={() => setSortBy('asc')} style={{ fontSize: 11.5, padding: '5px 9px' }}>
                Требуют внимания ↑
              </button>
            </div>
          </div>

          {/* Subject Cards */}
          {sorted.map((sub) => {
            const isOpen = expandedSubject === sub.id;
            const rounded = sub.fiveAvg != null ? Math.round(sub.fiveAvg) : null;
            return (
              <div key={sub.id} className="card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 9 }}>
                <div
                  onClick={() => setExpandedSubject(isOpen ? null : sub.id)}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, cursor: 'pointer' }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 14.5, fontWeight: 700, letterSpacing: '-0.01em' }}>{sub.subject}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      {sub.teacher}
                      {sub.simCount > 0 && (
                        <span style={{ marginLeft: 6, color: 'var(--amber-text)', fontWeight: 600 }}>
                          +{sub.simCount} пробн.
                        </span>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                    <div style={{ textAlign: 'right' }}>
                      <div className="mono" style={{ fontSize: 15, fontWeight: 700, color: (sub.fiveAvg ?? 0) >= 4.5 ? 'var(--green-text)' : (sub.fiveAvg ?? 0) >= 3.5 ? 'var(--blue-text)' : 'var(--amber-text)' }}>
                        {sub.avg != null ? (gradeScale === 'hundred' ? Math.round(sub.avg) : sub.avg.toFixed(2)) : '—'}
                      </div>
                      <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                        {sub.periodGrade ? `Итог: ${sub.periodGrade}` : rounded ? `Прогноз: ${rounded}` : ''}
                      </div>
                    </div>
                    <span style={{ color: 'var(--text-muted)' }}>
                      <IconChevron dir={isOpen ? 'up' : 'down'} size={15} />
                    </span>
                  </div>
                </div>

                {/* Inline marks strip */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                  {sub.combined.map((m, idx) => (
                    <button
                      key={`${sub.id}-${idx}`}
                      onClick={() => onOpenGradeToast(sub.subject, m)}
                      className={`grade-pill ${getGradeClass(m.val)}`}
                      style={{
                        outline: m.isWhatIf ? '1.5px dashed var(--amber-text)' : 'none',
                      }}
                    >
                      {formatMarkValue(m, gradeScale)}
                      {m.weight > 1 && <span className="grade-weight">×{m.weight}</span>}
                    </button>
                  ))}
                </div>

                {/* Expanded What-If & Goal Calculator */}
                {isOpen && (
                  <div
                    style={{
                      marginTop: 2,
                      padding: 10,
                      borderRadius: 11,
                      background: 'var(--bg-surface-muted)',
                      border: '1px solid var(--border-hairline)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <span style={{ fontSize: 12, fontWeight: 600 }}>
                        {sub.needFive === 0
                          ? 'Отлично! Средний балл уже от 4.50 (выходит «5»)'
                          : `До балла 4.50 нужно ещё ${sub.needFive} пятёрки (вес ×1)`}
                      </span>
                      {sub.simCount > 0 && (
                        <button onClick={() => resetWhatIf(sub.id)} style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--red-text)' }}>
                          Сбросить
                        </button>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                      <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>Проверить «Что если»:</span>
                      <div style={{ display: 'flex', gap: 5 }}>
                        {[5, 4, 3, 2].map((v) => (
                          <button
                            key={v}
                            onClick={() => addWhatIf(sub.id, v)}
                            className={`grade-pill ${getGradeClass(v)}`}
                            style={{ minWidth: 32, height: 28, fontSize: 12.5 }}
                          >
                            +{v}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </>
      ) : (
        /* Final Marks Table */
        <div className="card" style={{ overflow: 'hidden' }}>
          <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--border-hairline)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: 14, fontWeight: 700 }}>Итоговая аттестация 2026/27</div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Символ ≈ показывает прогноз по текущему среднему</div>
            </div>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
              <thead>
                <tr style={{ background: 'var(--bg-surface-muted)', color: 'var(--text-secondary)', textAlign: 'center' }}>
                  <th style={{ textAlign: 'left', padding: '9px 12px', fontWeight: 600 }}>Предмет</th>
                  <th style={{ padding: '9px 6px', fontWeight: 600 }}>I</th>
                  <th style={{ padding: '9px 6px', fontWeight: 600 }}>II</th>
                  <th style={{ padding: '9px 6px', fontWeight: 600 }}>III</th>
                  <th style={{ padding: '9px 6px', fontWeight: 600 }}>IV</th>
                  <th style={{ padding: '9px 8px', fontWeight: 700, color: 'var(--text-primary)' }}>Год</th>
                </tr>
              </thead>
              <tbody>
                {FINAL_MARKS_MATRIX.map((row, i) => (
                  <tr key={row.subject} style={{ borderTop: '1px solid var(--border-hairline)', background: i % 2 === 1 ? '#FAF9F6' : 'transparent' }}>
                    <td style={{ padding: '10px 12px', fontWeight: 600 }}>{row.subject}</td>
                    {[row.q1, row.q2, row.q3, row.q4, row.year].map((cell, idx) => {
                      const num = parseInt(cell.replace('≈', ''), 10);
                      const isForecast = cell.startsWith('≈');
                      return (
                        <td key={idx} className="mono" style={{ textAlign: 'center', padding: '8px 6px' }}>
                          {Number.isNaN(num) ? (
                            <span style={{ color: 'var(--text-muted)' }}>{cell}</span>
                          ) : (
                            <span
                              style={{
                                display: 'inline-block',
                                minWidth: 26,
                                padding: '2px 5px',
                                borderRadius: 6,
                                fontWeight: 700,
                                opacity: isForecast ? 0.78 : 1,
                                border: isForecast ? '1px dashed var(--border-strong)' : 'none',
                                background: num >= 5 ? 'var(--green-soft)' : 'var(--blue-soft)',
                                color: num >= 5 ? 'var(--green-text)' : 'var(--blue-text)',
                              }}
                            >
                              {cell}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
