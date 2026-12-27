export const EDU_TYPES = {
  general: { label: 'Общее образование', color: '#0EACA0', short: 'Основной', code: 'ОО' },
  extracurricular: { label: 'Внеурочная деятельность', color: '#FFD12E', short: 'Внеурочка', code: 'ВД' },
  additional: { label: 'Дополнительное образование', color: '#FF9D43', short: 'Доп. обр.', code: 'ДО' },
  sport: { label: 'Спорт', color: '#C2DF0B', short: 'Спорт', code: 'СП' },
};

const DOW_SHORT = ['ВС', 'ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ', 'СБ'];
const MONTH_GEN = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
];
const MONTH_NOM = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
];

export function formatIso(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getTodayIso() {
  return formatIso(new Date());
}

export function buildWeekFromOffset(weekOffset = 0) {
  const now = new Date();
  const todayIso = formatIso(now);
  const dow = (now.getDay() + 6) % 7; // Mon=0 .. Sun=6
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dow + weekOffset * 7);
  const days = [];
  for (let i = 0; i < 7; i++) {
    const cur = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    const iso = formatIso(cur);
    const num = String(cur.getDate());
    const month = MONTH_GEN[cur.getMonth()];
    days.push({
      iso,
      dow: DOW_SHORT[cur.getDay()],
      num,
      month,
      monthIdx: cur.getMonth(),
      year: cur.getFullYear(),
      isToday: iso === todayIso,
      isWeekend: i >= 5,
    });
  }
  const first = days[0];
  const last = days[6];
  const rangeText =
    first.month === last.month
      ? `${first.num}–${last.num} ${last.month}`
      : `${first.num} ${first.month.slice(0, 3)}–${last.num} ${last.month.slice(0, 3)}`;
  return {
    id: `w${weekOffset}`,
    fromIso: first.iso,
    toIso: last.iso,
    rangeText,
    days,
  };
}

export function buildMonthGrid(year, monthIdx) {
  const firstDay = new Date(year, monthIdx, 1);
  const daysCount = new Date(year, monthIdx + 1, 0).getDate();
  const firstDow = (firstDay.getDay() + 6) % 7; // 0=Mon..6=Sun
  const cells = Array(firstDow).fill(null);
  for (let d = 1; d <= daysCount; d++) {
    const iso = `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    cells.push({ day: d, iso });
  }
  return {
    title: `${MONTH_NOM[monthIdx]} ${year}`,
    cells,
  };
}

export const DEFAULT_ATTENDANCE_REASONS = [
  { id: 1, name: 'Болезнь (справка / вызов врача)' },
  { id: 2, name: 'По семейным обстоятельствам' },
  { id: 3, name: 'Участие в олимпиаде / соревнованиях' },
];
