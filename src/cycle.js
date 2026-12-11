// The cycle view: the last two weeks stacked, one row per cycle, so the rhythm shows.

import { locale, t } from './i18n.js';
import { DAY, DAY_MIN, cycleBounds, fmtDur, nightOffset, pad, parseHM, shiftKey } from './time.js';
import { averages, cycleStats, endOf } from './stats.js';
import { dayParts, icon, skyGradient } from './ui.js';

const ROWS = 14;

export function cycleHTML({ events, baby, now, todayKey }) {
  const ns = nightOffset(baby.dayStart, baby.nightStart) / DAY_MIN;
  const sky = skyGradient(ns, 'to right');
  const pct = (ms) => `${((ms / DAY) * 100).toFixed(3)}%`;

  const first = Math.floor(parseHM(baby.dayStart) / 60);
  const ticks = [0, 6, 12, 18, 24]
    .map((h) => `<span style="left:${(h / 24) * 100}%">${pad((first + h) % 24)}</span>`)
    .join('');

  const rows = [];
  for (let i = 0; i < ROWS; i++) {
    const key = shiftKey(todayKey, -i);
    const { start, end } = cycleBounds(key, baby);
    const stats = cycleStats(events, key, baby, now);
    const marks = [];
    for (const e of events) {
      if (e.type === 'sleep') {
        const s = Math.max(e.start, start);
        const f = Math.min(endOf(e, now), end);
        if (f > s) marks.push(`<i class="m m-sleep" style="left:${pct(s - start)};width:${pct(f - s)}"></i>`);
      } else if (e.start >= start && e.start < end) {
        marks.push(`<i class="m m-${e.type}" style="left:${pct(e.start - start)}"></i>`);
      }
    }
    const d = dayParts(key);
    const nowMark = i === 0 && now >= start && now < end
      ? `<i class="m m-now" style="left:${pct(now - start)}"></i>` : '';
    rows.push(`
      <button class="row ${stats.count ? '' : 'is-empty'} ${i === 0 ? 'is-today' : ''}" data-act="goto" data-key="${key}">
        <span class="row-lab"><b>${d.dowShort}</b> ${d.num}</span>
        <span class="row-track" style="background-image:${sky}">${marks.join('')}${nowMark}</span>
        <span class="row-meta">${stats.night && !stats.night.ongoing ? stats.night.wakeups : ''}</span>
      </button>`);
  }

  const past = Array.from({ length: 7 }, (_, i) => shiftKey(todayKey, -(i + 1)));
  const a = averages(events, past, baby, now);
  const num = (v) => (v == null ? '—' : v.toLocaleString(locale(), { maximumFractionDigits: 1 }));
  const kpi = (cls, big, label, sub = '') => `
    <div class="kpi ${cls}"><div class="kpi-big">${big}</div><div class="kpi-lab">${label}</div>${sub ? `<div class="kpi-sub">${sub}</div>` : ''}</div>`;

  return `
    <section class="cycle">
      <header class="page-head">
        <h1>${t('cycleTitle')}</h1>
        <p>${t('cycleSub', baby.dayStart)}</p>
      </header>
      <div class="chart">
        <div class="chart-axis"><span class="row-lab"></span><span class="axis-track">${ticks}</span><span class="row-meta">${icon('sun')}</span></div>
        ${rows.join('')}
        <div class="legend">
          <span><i class="m m-sleep"></i>${t('sleep')}</span>
          <span><i class="m m-feed"></i>${t('feed')}</span>
          <span><i class="m m-meal"></i>${t('meal')}</span>
          <span><i class="m m-wake"></i>${t('wake')}</span>
          <span class="legend-meta">${icon('sun')} = ${t('colWake')}</span>
        </div>
      </div>
      <h2 class="section-title">${t('avg7')}</h2>
      <div class="kpis">
        ${kpi('kpi-night', a.nightMs == null ? '—' : fmtDur(a.nightMs), t('kNight'))}
        ${kpi('kpi-wake', num(a.wakeups), t('kWake'))}
        ${kpi('kpi-nap', num(a.naps), t('kNaps'), a.napMs ? t('napsTotal', fmtDur(a.napMs)) : '')}
        ${kpi('kpi-feed', num(a.feeds), t('kFeeds'))}
      </div>
    </section>`;
}
