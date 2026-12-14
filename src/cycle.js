// The cycle view: the last two weeks stacked, one row per cycle, so the rhythm shows,
// then the trend charts (src/trends.js).

import { t } from './i18n.js';
import { DAY, DAY_MIN, cycleBounds, nightOffset, pad, parseHM, shiftKey } from './time.js';
import { cycleStats, endOf } from './stats.js';
import { dayParts, icon, skyGradient } from './ui.js';
import { trendsHTML } from './trends.js';

const ROWS = 14;

export function cycleHTML(ctx) {
  const { events, baby, now, todayKey } = ctx;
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
      ${trendsHTML(ctx, ctx)}
    </section>`;
}
