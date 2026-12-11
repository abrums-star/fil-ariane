// Time helpers. A "cycle" is one day followed by its night: it starts at the
// family's day-start hour (07:00 by default) and lasts 24 hours.

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;
export const DAY_MIN = 1440;

export const pad = (n) => String(n).padStart(2, '0');

export function dateKey(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function shiftKey(key, days) {
  const d = parseKey(key);
  d.setDate(d.getDate() + days);
  return dateKey(d);
}

/** "07:30" -> 450 */
export function parseHM(hm) {
  const [h, m] = hm.split(':').map(Number);
  return h * 60 + m;
}

/** Timestamp at which the cycle named `key` starts. */
export function cycleStart(key, dayStart) {
  const [y, m, d] = key.split('-').map(Number);
  const min = parseHM(dayStart);
  return new Date(y, m - 1, d, Math.floor(min / 60), min % 60).getTime();
}

/** Key of the cycle a timestamp belongs to. */
export function cycleKeyOf(ts, dayStart) {
  return dateKey(new Date(ts - parseHM(dayStart) * MIN));
}

/** Minutes between the start of a cycle and the start of its night. */
export function nightOffset(dayStart, nightStart) {
  return (parseHM(nightStart) - parseHM(dayStart) + DAY_MIN) % DAY_MIN;
}

/** { start, nightStart, end } timestamps of a cycle. */
export function cycleBounds(key, settings) {
  const start = cycleStart(key, settings.dayStart);
  return {
    key,
    start,
    nightStart: start + nightOffset(settings.dayStart, settings.nightStart) * MIN,
    end: start + DAY,
  };
}

export function fmtTime(ts) {
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 3_900_000 -> "1 h 05", 2_700_000 -> "45 min" */
export function fmtDur(ms) {
  const total = Math.max(0, Math.round(ms / MIN));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  return `${h} h ${pad(m)}`;
}

/**
 * The occurrence of clock time `hm` closest to `near` (within 12 hours either side).
 * Used when a parent edits a time by hand: 07:10 -> 06:50 stays on the same morning.
 */
export function nearestOccurrence(hm, near) {
  const d = new Date(near);
  const min = parseHM(hm);
  const base = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(min / 60), min % 60).getTime();
  return [base - DAY, base, base + DAY].reduce((best, c) =>
    Math.abs(c - near) < Math.abs(best - near) ? c : best);
}

/** The first occurrence of clock time `hm` strictly after `after`. */
export function nextOccurrence(hm, after) {
  const d = new Date(after);
  const min = parseHM(hm);
  let t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(min / 60), min % 60).getTime();
  while (t <= after) t += DAY;
  return t;
}
