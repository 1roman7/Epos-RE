export function formatMarkValue(mark, gradeScale) {
  if (!mark) return '—';
  if (gradeScale === 'hundred') {
    const h = mark.hundred != null ? Number(mark.hundred) : NaN;
    if (Number.isFinite(h)) return String(h);
    const v = Number(mark.val);
    return Number.isFinite(v) ? String(v * 20) : '—';
  }
  if (gradeScale === 'original') {
    return mark.orig || String(mark.val);
  }
  return String(mark.val);
}

export function getGradeClass(val) {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n) || n <= 0) return 'grade-neutral';
  if (n >= 5) return 'grade-5';
  if (n === 4) return 'grade-4';
  if (n === 3) return 'grade-3';
  return 'grade-2';
}

export function calcWeightedAverage(marks, gradeScale = 'five') {
  if (!Array.isArray(marks) || marks.length === 0) return null;
  const native = typeof window !== 'undefined' ? window.EposNative : null;
  const vals = [];
  const weights = [];
  for (const m of marks) {
    if (!m) continue;
    const rawVal = Number(m.val);
    if (!Number.isFinite(rawVal) || rawVal <= 0) continue;
    const rawHundred = m.hundred != null ? Number(m.hundred) : NaN;
    const v = gradeScale === 'hundred' ? (Number.isFinite(rawHundred) ? rawHundred : rawVal * 20) : rawVal;
    const rawW = Number(m.weight);
    const w = Number.isFinite(rawW) && rawW > 0 ? rawW : 1;
    vals.push(v);
    weights.push(w);
  }
  if (vals.length === 0) return null;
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
  if (totalW <= 0) return null;
  return sum / totalW;
}

export function howManyFivesNeeded(marks, targetAvg = 4.5) {
  if (!Array.isArray(marks) || marks.length === 0) return 0;
  const target = Number(targetAvg);
  if (!Number.isFinite(target)) return 0;
  let sum = 0;
  let wSum = 0;
  const vals = [];
  const weights = [];
  for (const m of marks) {
    if (!m) continue;
    const v = Number(m.val);
    if (!Number.isFinite(v) || v <= 0) continue;
    const rawW = Number(m.weight);
    const w = Number.isFinite(rawW) && rawW > 0 ? rawW : 1;
    vals.push(v);
    weights.push(w);
    sum += v * w;
    wSum += w;
  }
  if (wSum <= 0 || sum / wSum >= target - 1e-9) return 0;
  if (target >= 5) return 99;
  const native = typeof window !== 'undefined' ? window.EposNative : null;
  if (native && typeof native.howManyFivesNeeded === 'function') {
    try {
      const count = Number(native.howManyFivesNeeded(JSON.stringify(vals), JSON.stringify(weights), target));
      if (Number.isFinite(count) && count >= 0) return count;
    } catch (_) {}
  }
  const needed = Math.ceil((target * wSum - sum - 1e-9) / (5 - target));
  return Math.max(1, Math.min(99, needed));
}
