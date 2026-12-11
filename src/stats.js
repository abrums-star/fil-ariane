// Pure calculations on events: what counts as night sleep, how many times the
// baby woke, the food journal. No DOM, no storage: everything here is unit-tested.

import { MIN, cycleBounds, cycleKeyOf } from './time.js';

/** Two awake moments closer than this are the same wake-up (a wake, then a feed). */
export const WAKE_GAP = 15 * MIN;

export const DURATION_TYPES = new Set(['sleep', 'feed']);

export const alive = (events) => events.filter((e) => !e.deletedAt);

/** End of an event. Point events end when they start; a running one ends "now". */
export function endOf(ev, now) {
  if (!DURATION_TYPES.has(ev.type)) return ev.start;
  return ev.end ?? Math.max(now, ev.start);
}

export const isOngoing = (ev) => DURATION_TYPES.has(ev.type) && ev.end == null;

const overlap = (s1, e1, s2, e2) => Math.max(0, Math.min(e1, e2) - Math.max(s1, s2));

/** Sort intervals and fuse those that touch, or sit within `tolerance` of each other. */
export function mergeIntervals(list, tolerance = 0) {
  const sorted = list.map((x) => ({ s: x.s, e: x.e })).sort((a, b) => a.s - b.s);
  const out = [];
  for (const x of sorted) {
    const last = out.at(-1);
    if (last && x.s <= last.e + tolerance) last.e = Math.max(last.e, x.e);
    else out.push(x);
  }
  return out;
}

/** A sleep is night sleep when at least half of it falls inside its cycle's night. */
export function isNightSleep(ev, settings, now) {
  const b = cycleBounds(cycleKeyOf(ev.start, settings.dayStart), settings);
  const end = endOf(ev, now);
  const dur = end - ev.start;
  if (dur <= 0) return ev.start >= b.nightStart;
  return overlap(ev.start, end, b.nightStart, b.end) * 2 >= dur;
}

/**
 * Summary of one cycle (a day and the night after it).
 *
 * Night wake-ups are derived, never typed in: a gap between two night sleeps is a
 * wake-up, and so is a feed or a wake marker laid over a sleep. That way a parent can
 * log the night as one long block plus the feeds, and the count is still right.
 */
export function cycleStats(events, key, settings, now = Date.now()) {
  const { start, nightStart, end } = cycleBounds(key, settings);
  const live = alive(events);
  const own = live.filter((e) => e.start >= start && e.start < end);

  const sleeps = own
    .filter((e) => e.type === 'sleep')
    .map((e) => ({ s: e.start, e: endOf(e, now), night: isNightSleep(e, settings, now), ongoing: e.end == null }))
    .filter((x) => x.e > x.s);

  const naps = sleeps.filter((x) => !x.night);
  const napMs = naps.reduce((n, x) => n + (x.e - x.s), 0);
  const feeds = own.filter((e) => e.type === 'feed');
  const meals = own.filter((e) => e.type === 'meal');

  const nightSleeps = sleeps.filter((x) => x.night);
  const segments = mergeIntervals(nightSleeps);
  let night = null;
  let nightFeedIds;

  if (segments.length) {
    const bedtime = segments[0].s;
    const morning = segments.at(-1).e;
    const awake = [];
    for (let i = 0; i < segments.length - 1; i++) {
      awake.push({ s: segments[i].e, e: segments[i + 1].s });
    }
    const interruptions = live.filter(
      (e) => (e.type === 'feed' || e.type === 'wake') && e.start > bedtime && e.start < morning,
    );
    for (const e of interruptions) {
      awake.push({ s: e.start, e: Math.min(endOf(e, now), morning) });
    }

    const exact = mergeIntervals(awake);
    const awakeMs = exact.reduce((n, x) => n + (x.e - x.s), 0);
    let longestMs = 0;
    let cursor = bedtime;
    for (const x of exact) {
      longestMs = Math.max(longestMs, x.s - cursor);
      cursor = Math.max(cursor, x.e);
    }
    longestMs = Math.max(longestMs, morning - cursor);

    const nightFeeds = interruptions.filter((e) => e.type === 'feed');
    nightFeedIds = new Set(nightFeeds.map((e) => e.id));
    night = {
      bedtime,
      morning,
      sleepMs: morning - bedtime - awakeMs,
      wakeups: mergeIntervals(awake, WAKE_GAP).length,
      feeds: nightFeeds.length,
      longestMs,
      ongoing: nightSleeps.some((x) => x.ongoing),
    };
  } else {
    nightFeedIds = new Set(feeds.filter((e) => e.start >= nightStart).map((e) => e.id));
  }

  return {
    key,
    count: own.length,
    naps: naps.length,
    napMs,
    feeds: feeds.length,
    dayFeeds: feeds.filter((e) => !nightFeedIds.has(e.id)).length,
    nightFeeds: nightFeedIds.size,
    meals: meals.length,
    night,
    totalSleepMs: napMs + (night ? night.sleepMs : 0),
  };
}

/** Averages over several cycles, for the cycle view. Empty cycles are left out. */
export function averages(events, keys, settings, now = Date.now()) {
  const all = keys.map((k) => cycleStats(events, k, settings, now));
  const days = all.filter((s) => s.count > 0);
  const nights = all.filter((s) => s.night && !s.night.ongoing);
  const avg = (arr, f) => (arr.length ? arr.reduce((n, x) => n + f(x), 0) / arr.length : null);
  return {
    days: days.length,
    nights: nights.length,
    nightMs: avg(nights, (s) => s.night.sleepMs),
    wakeups: avg(nights, (s) => s.night.wakeups),
    naps: avg(days, (s) => s.naps),
    napMs: avg(days, (s) => s.napMs),
    feeds: avg(days, (s) => s.feeds),
  };
}

export const foodKey = (name) => name.trim().toLocaleLowerCase();

/** Split what a parent typed ("carotte, poire") into food names. */
export function parseFoods(text) {
  const seen = new Set();
  const out = [];
  for (const raw of String(text ?? '').split(/[,;\n]/)) {
    const name = raw.trim().replace(/\s+/g, ' ');
    const k = foodKey(name);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(name);
  }
  return out;
}

/**
 * Every food ever tasted, newest discovery first. A food is "new" in the meal where it
 * first appears: nobody has to tick a box.
 */
export function foodJournal(events) {
  const meals = alive(events).filter((e) => e.type === 'meal').sort((a, b) => a.start - b.start);
  const map = new Map();
  for (const meal of meals) {
    for (const raw of meal.foods ?? []) {
      const k = foodKey(raw);
      if (!k) continue;
      let food = map.get(k);
      if (!food) {
        food = { key: k, name: raw.trim(), first: meal.start, firstId: meal.id, count: 0, last: meal.start, reaction: null, alert: false };
        map.set(k, food);
      }
      food.count += 1;
      food.last = meal.start;
      if (meal.reaction) food.reaction = meal.reaction;
      if (meal.alert) food.alert = true;
    }
  }
  return [...map.values()].sort((a, b) => b.first - a.first);
}

/** Names of the foods this meal introduced for the first time. */
export function newFoodsOf(meal, journal) {
  return journal.filter((f) => f.firstId === meal.id).map((f) => f.name);
}
