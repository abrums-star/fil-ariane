// Trends: one small chart per measure over the last full days, all sharing the same days.
// Tapping a bar picks that day in every chart at once.

import { locale, t } from './i18n.js';
import { HOUR, fmtDur, fmtTime, parseKey, shiftKey } from './time.js';
import { axis, mean, trend } from './stats.js';

export const RANGES = [7, 14, 30];

const COUNTS = [1, 2, 5, 10, 20];
const HOURS = [1, 2, 3, 4, 6, 12].map((h) => h * HOUR);

const num = (v) => (v == null ? '—' : v.toLocaleString(locale(), { maximumFractionDigits: 1 }));
const dur = (v) => (v == null ? '—' : fmtDur(v));
const pct = (v, max) => `${((v / max) * 100).toFixed(2)}%`;

function dayLabel(key, long = true) {
  const opts = long ? { weekday: 'short', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short' };
  return new Intl.DateTimeFormat(locale(), opts).format(parseKey(key));
}

/** What each chart plots, and how it words its numbers. */
const CHARTS = [
  {
    id: 'wake',
    field: 'wakeups',
    steps: COUNTS,
    tick: (v) => v,
    big: num,
    label: () => t('kWake'),
    pickedLabel: (p) => t('wakeupsWord', p.wakeups ?? 2),
    one: (p) => `${p.wakeups} ${t('wakeupsWord', p.wakeups)}`,
    sub: () => '',
  },
  {
    id: 'night',
    field: 'nightMs',
    marker: 'longestMs',
    steps: HOURS,
    tick: (v) => t('hoursShort', v / HOUR),
    big: dur,
    label: () => t('kNight'),
    pickedLabel: () => t('ofSleep'),
    one: (p) => `${fmtDur(p.nightMs)} · ${fmtTime(p.bedtime)} → ${fmtTime(p.morning)}`,
    sub: (points) => {
      const m = mean(points, 'longestMs');
      return m == null ? '' : t('avgStretch', fmtDur(m));
    },
    pickedSub: (p) => (p.longestMs == null ? '' : t('avgStretch', fmtDur(p.longestMs))),
  },
  {
    id: 'nap',
    field: 'napMs',
    steps: HOURS,
    tick: (v) => t('hoursShort', v / HOUR),
    big: dur,
    label: () => t('kNapTime'),
    pickedLabel: () => t('ofNap'),
    one: (p) => `${fmtDur(p.napMs)} · ${t('naps', p.naps)}`,
    sub: (points) => {
      const m = mean(points, 'naps');
      return m == null ? '' : `${num(m)} ${t('kNaps')}`;
    },
    pickedSub: (p) => (p.naps == null ? '' : t('naps', p.naps)),
  },
  {
    id: 'feed',
    field: 'feeds',
    steps: COUNTS,
    tick: (v) => v,
    big: num,
    label: () => t('kFeeds'),
    pickedLabel: (p) => t('feedsWord', p.feeds ?? 2),
    one: (p) => `${p.feeds} ${t('feedsWord', p.feeds)}`,
    sub: (points) => {
      const m = mean(points, 'nightFeeds');
      return m == null ? '' : t('ofWhichNight', num(m));
    },
    pickedSub: (p) => (p.nightFeeds == null ? '' : t('ofWhichNight', p.nightFeeds)),
  },
];

function chartHTML(chart, points, picked) {
  const values = points.map((p) => p[chart.field]);
  const markers = chart.marker ? points.map((p) => p[chart.marker]) : [];
  const top = Math.max(0, ...values.filter((v) => v != null), ...markers.filter((v) => v != null));
  const { max, ticks } = axis(top, chart.steps);
  const every = points.length <= 7 ? 1 : points.length <= 14 ? 2 : 5;

  const cols = points.map((p, i) => {
    const v = values[i];
    const label = `${dayLabel(p.key)} : ${v == null ? t('nothingLogged') : chart.one(p)}`;
    const bar = v == null ? '' : `<i class="bar ${v === 0 ? 'is-zero' : ''}" style="height:${v === 0 ? '3px' : pct(v, max)}"></i>`;
    const dot = markers[i] == null ? '' : `<i class="dot" style="bottom:${pct(markers[i], max)}"></i>`;
    return `<button class="col ${p.key === picked ? 'is-on' : ''}" data-act="pick" data-key="${p.key}" data-chart="${chart.id}"
      aria-pressed="${p.key === picked}" aria-label="${label}" title="${label}">${bar}${dot}</button>`;
  }).join('');

  const xs = points.map((p, i) => {
    const show = (points.length - 1 - i) % every === 0;
    return `<span>${show ? parseKey(p.key).getDate() : ''}</span>`;
  }).join('');

  const p = picked ? points.find((x) => x.key === picked) : null;
  const head = p
    ? `<div class="kpi-big">${chart.big(p[chart.field])}</div>
       <div class="kpi-lab">${chart.pickedLabel(p)} · <b>${dayLabel(p.key)}</b></div>
       <div class="kpi-sub">${p[chart.field] == null ? t('nothingLogged') : (chart.pickedSub?.(p) ?? '')}&nbsp;</div>`
    : `<div class="kpi-big">${chart.big(mean(points, chart.field))}</div>
       <div class="kpi-lab">${chart.label()}</div>
       <div class="kpi-sub">${chart.sub(points)}&nbsp;</div>`;

  const legend = chart.marker
    ? `<div class="tlegend"><span><i class="key key-bar"></i>${t('legNight')}</span><span><i class="key key-dot"></i>${t('legStretch')}</span></div>`
    : '';

  return `
    <article class="tcard tcard-${chart.id}">
      <header class="tcard-head">${head}</header>
      <div class="plot ${points.length > 14 ? 'is-dense' : ''}" style="--n:${points.length}">
        <div class="plot-y">${ticks.map((v) => `<span style="bottom:${pct(v, max)}">${chart.tick(v)}</span>`).join('')}</div>
        <div class="plot-area">
          ${ticks.map((v) => `<i class="gl" style="bottom:${pct(v, max)}"></i>`).join('')}
          <div class="cols">${cols}</div>
        </div>
        <div class="plot-x">${xs}</div>
      </div>
      ${legend}
    </article>`;
}

function tableHTML(points, open) {
  const cell = (v, cls = '') => `<td class="${cls}">${v}</td>`;
  const day = (key) => {
    const d = parseKey(key);
    const f = (opts) => new Intl.DateTimeFormat(locale(), opts).format(d);
    return `${f({ weekday: 'short' })} ${d.getDate()}<span class="mo"> ${f({ month: 'short' })}</span>`;
  };
  const rows = [...points].reverse().map((p) => `
    <tr class="${p.logged ? '' : 'is-empty'}">
      <th scope="row">${day(p.key)}</th>
      ${cell(p.nightMs == null ? '—' : `${fmtDur(p.nightMs)}<small>${fmtTime(p.bedtime)} → ${fmtTime(p.morning)}</small>`)}
      ${cell(p.wakeups ?? '—')}
      ${cell(dur(p.longestMs), 'wide-only')}
      ${cell(p.napMs == null ? '—' : `${fmtDur(p.napMs)}<small>${t('naps', p.naps)}</small>`)}
      ${cell(p.feeds == null ? '—' : `${p.feeds}<small>${t('nightCount', p.nightFeeds)}</small>`)}
    </tr>`).join('');
  return `
    <details class="ttable" ${open ? 'open' : ''}>
      <summary>${t('tableShow')}</summary>
      <div class="ttable-scroll">
        <table>
          <thead><tr><th scope="col">${t('thDay')}</th><th scope="col">${t('night')}</th><th scope="col">${t('thWake')}</th>
            <th scope="col" class="wide-only">${t('thStretch')}</th><th scope="col">${t('thNaps')}</th><th scope="col">${t('thFeeds')}</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </details>`;
}

/** `range` = how many full days back from yesterday; `picked` = the cycle key a bar was tapped on; `table` = numbers shown. */
export function trendsHTML({ events, baby, now, todayKey }, { range, picked, table }) {
  const keys = Array.from({ length: range }, (_, i) => shiftKey(todayKey, i - range));
  const points = trend(events, keys, baby, now);
  const on = keys.includes(picked) ? picked : null;

  const ranges = RANGES.map((n) =>
    `<button class="tab ${n === range ? 'is-on' : ''}" data-act="range" data-n="${n}" aria-pressed="${n === range}">${t('rangeDays', n)}</button>`).join('');

  const hint = on
    ? `<b>${dayLabel(on)}</b> <button class="link" data-act="goto" data-key="${on}">${t('openDay')}</button>`
    : t('trendsHint', dayLabel(keys[0], false), dayLabel(keys.at(-1), false));

  return `
    <section class="trends">
      <div class="trends-head">
        <h2 class="section-title">${t('trendsTitle')}</h2>
        <div class="tabs ranges" role="group" aria-label="${t('rangeLabel')}">${ranges}</div>
      </div>
      <p class="trends-hint" aria-live="polite">${hint}</p>
      <div class="tcards">${CHARTS.map((c) => chartHTML(c, points, on)).join('')}</div>
      ${tableHTML(points, table)}
    </section>`;
}
