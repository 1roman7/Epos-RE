export function formatMarkValue(mark, gradeScale) {
  if (!mark) return '—';
  if (gradeScale === 'hundred') {
    return mark.hundred != null ? String(mark.hundred) : String(mark.val * 20);
  }
  if (gradeScale === 'original') {
    return mark.orig || String(mark.val);
  }
  return String(mark.val);
}

export function getGradeClass(val) {
  if (val >= 5) return 'grade-5';
  if (val === 4) return 'grade-4';
  if (val === 3) return 'grade-3';
  if (val <= 2 && val > 0) return 'grade-2';
  return 'grade-neutral';
}

export function calcWeightedAverage(marks, gradeScale = 'five') {
  if (!marks || marks.length === 0) return null;
  const native = typeof window !== 'undefined' ? window.EposNative : null;
  const vals = [];
  const weights = [];
  for (const m of marks) {
    vals.push(gradeScale === 'hundred' ? (m.hundred ?? m.val * 20) : m.val);
    weights.push(m.weight || 1);
  }
  if (native && typeof native.calcWeightedAvg === 'function') {
    try {
      const res = Number(native.calcWeightedAvg(JSON.stringify(vals), JSON.stringify(weights)));
      if (Number.isFinite(res) && res >= 0) return res;
    } catch (_) {}
  }
  let sum = 0;
  let totalW = 0;
  for (let i = 0; i < vals.length; i++) {
    sum += vals[i] * weights[i];
    totalW += weights[i];
  }
  if (totalW === 0) return null;
  return sum / totalW;
}

export function howManyFivesNeeded(marks, targetAvg = 4.5) {
  if (!marks || marks.length === 0) return 0;
  const native = typeof window !== 'undefined' ? window.EposNative : null;
  if (native && typeof native.howManyFivesNeeded === 'function') {
    try {
      const vals = marks.map((m) => m.val);
      const weights = marks.map((m) => m.weight || 1);
      const count = Number(native.howManyFivesNeeded(JSON.stringify(vals), JSON.stringify(weights), targetAvg));
      if (Number.isFinite(count) && count >= 0) return count;
    } catch (_) {}
  }
  let sum = 0;
  let wSum = 0;
  for (const m of marks) {
    const w = m.weight || 1;
    sum += m.val * w;
    wSum += w;
  }
  if (wSum === 0 || sum / wSum >= targetAvg) return 0;
  let count = 0;
  while (count < 20 && (sum + 5 * count) / (wSum + count) < targetAvg) {
    count++;
  }
  return count;
}
