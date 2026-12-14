// The day view: one cycle drawn as a vertical thread, daylight on top, night below.
// One minute is one pixel, so the timeline is always 1440px tall.

import { t } from './i18n.js';
import { MIN, DAY_MIN, cycleBounds, fmtDur, fmtTime, pad, shiftKey } from './time.js';
import { CHIPS, cycleStats, endOf, foodJournal, isNightSleep, isOngoing, newFoodsOf, runningFor } from './stats.js';
import { dayParts, esc, icon, initial, sideShort, skyGradient } from './ui.js';

const SIDE_ITEM_MIN = 28; // side-lane items are never drawn shorter than this

export function dayHTML(ctx) {
  const { events, baby, key, now, todayKey } = ctx;
  const bounds = cycleBounds(key, baby);
  const journal = foodJournal(events);
  return `
    <section class="day">
      ${headHTML(key, todayKey)}
      <div class="day-grid">
        <aside class="side">
          ${summaryHTML(ctx, bounds, journal)}
          ${trayHTML(events, baby, now)}
        </aside>
        ${timelineHTML(ctx, bounds, journal)}
      </div>
    </section>`;
}

function headHTML(key, todayKey) {
  const d = dayParts(key);
  const isToday = key === todayKey;
  return `
    <div class="day-head">
      <button class="round" data-act="prev" aria-label="${t('prevDay')}">${icon('left')}</button>
      <div class="day-title">
        <h1><span class="dow">${d.dow}</span> <span class="num">${d.num}</span></h1>
        <p class="day-sub"><span>${d.month}</span>${isToday
          ? `<span class="today-pill">${t('today')}</span>`
          : `<button class="today-link" data-act="today">${t('backToday')}</button>`}</p>
      </div>
      <button class="round" data-act="next" aria-label="${t('nextDay')}">${icon('right')}</button>
    </div>`;
}

function summaryHTML({ events, baby, key, now, todayKey }, bounds, journal) {
  const s = cycleStats(events, key, baby, now);
  const newCount = journal.filter((f) => f.first >= bounds.start && f.first < bounds.end).length;

  // In the morning, tonight has not happened yet: show last night instead.
  let night = s.night;
  let nightTitle = t('night');
  let nightKey = '';
  if (!night && key === todayKey && now < bounds.nightStart) {
    const prev = cycleStats(events, shiftKey(key, -1), baby, now);
    if (prev.night) {
      night = prev.night;
      nightTitle = t('lastNight');
      nightKey = prev.key;
    }
  }

  const fact = (n, word) => `<span class="fact"><b>${n}</b> ${word}</span>`;
  const nightBody = night
    ? `<div class="sum-big">${fmtDur(night.sleepMs)}</div>
       <div class="sum-sub">${t('ofSleep')} · ${fmtTime(night.bedtime)} → ${night.ongoing ? '…' : fmtTime(night.morning)}</div>
       <div class="facts">
         ${fact(night.wakeups, t('wakeupsWord', night.wakeups))}
         ${fact(night.feeds, t('feedsWord', night.feeds))}
         ${fact(fmtDur(night.longestMs), t('inARow'))}
       </div>`
    : `<div class="sum-big sum-empty">—</div>
       <div class="sum-sub">${t('noNight')}</div>
       <div class="facts">${s.nightFeeds ? fact(s.nightFeeds, t('feedsWord', s.nightFeeds)) : ''}</div>`;

  const tag = nightKey ? 'button' : 'div';
  return `
    <div class="sums">
      <div class="sum sum-day">
        <div class="sum-top">${icon('sun')}<span>${t('day')}</span></div>
        <div class="sum-big ${s.naps ? '' : 'sum-empty'}">${s.naps ? fmtDur(s.napMs) : '—'}</div>
        <div class="sum-sub">${t('naps', s.naps)}</div>
        <div class="facts">
          ${fact(s.dayFeeds, t('feedsWord', s.dayFeeds))}
          ${fact(s.meals, t('mealsWord', s.meals))}
          ${newCount ? `<span class="fact fact-new">${icon('star')}<b>${newCount}</b> ${t('newWord', newCount)}</span>` : ''}
        </div>
      </div>
      <${tag} class="sum sum-night" ${nightKey ? `data-act="goto" data-key="${nightKey}"` : ''}>
        <div class="sum-top">${icon('moon')}<span>${nightTitle}</span>${night?.ongoing ? `<em class="live-tag">${t('ongoing')}</em>` : ''}</div>
        ${nightBody}
      </${tag}>
    </div>`;
}

function trayHTML(events, baby, now) {
  const chips = CHIPS.map(({ id, type }) => {
    const running = runningFor(id, events, baby, now);
    const label = running ? t('stop') : t(`chip_${id}`);
    const sub = running ? fmtDur(now - running.start) : '';
    return `
      <button class="chip chip-${type} chip-is-${id} ${running ? 'is-live' : ''}" data-type="${type}" data-chip="${id}">
        <span class="chip-ico">${icon(id)}</span>
        <span class="chip-lab">${label}</span>
        ${sub ? `<span class="chip-sub">${sub}</span>` : ''}
      </button>`;
  }).join('');
  return `
    <div class="tray">
      <div class="chips">${chips}</div>
      <p class="tray-hint">${t('trayHint')}</p>
    </div>`;
}

function timelineHTML({ events, baby, now, me }, bounds, journal) {
  const { start, nightStart, end } = bounds;
  const ns = (nightStart - start) / MIN;
  const showBy = baby.parents.filter(Boolean).length > 1;

  const hours = [];
  const lines = [];
  const first = new Date(start).getHours();
  for (let i = 0; i <= 24; i++) {
    hours.push(`<span style="top:${i * 60}px">${pad((first + i) % 24)}:00</span>`);
    if (i > 0 && i < 24) lines.push(`<i class="hr" style="top:${i * 60}px"></i>`);
  }

  const visible = events.filter((e) =>
    (e.type === 'sleep' || e.type === 'feed')
      ? e.start < end && endOf(e, now) > start
      : e.start >= start && e.start < end);

  const by = (e) => (showBy && e.by ? `<i class="by ${e.by === me ? 'by-me' : ''}" title="${esc(t('loggedBy', e.by))}">${esc(initial(e.by))}</i>` : '');

  const sleepBlocks = visible.filter((e) => e.type === 'sleep').map((e) => {
    const realEnd = endOf(e, now);
    const top = (Math.max(e.start, start) - start) / MIN;
    const height = (Math.min(realEnd, end) - Math.max(e.start, start)) / MIN;
    const fromPrev = e.start < start;
    const toNext = realEnd > end;
    const live = isOngoing(e);
    const night = isNightSleep(e, baby, now);
    const size = height < 46 ? 'is-short' : height < 84 ? 'is-mid' : 'is-tall';
    const cls = ['blk', 'blk-sleep', size, night ? 'is-night' : 'is-nap', live && 'is-live', fromPrev && 'from-prev', toNext && 'to-next']
      .filter(Boolean).join(' ');
    return `
      <div class="${cls}" data-id="${e.id}" role="button" tabindex="0" style="top:${top}px;height:${height}px"
           data-top="${top}" data-height="${height}" ${fromPrev ? 'data-fixed="1"' : ''}>
        ${fromPrev ? '' : '<span class="h h-top" data-h="top"></span>'}
        <div class="blk-in">
          <span class="blk-name">${icon('moon')}${night ? t('nightSleep') : t('nap')}</span>
          <span class="blk-dur">${fmtDur(realEnd - e.start)}</span>
          <span class="blk-times">${fmtTime(e.start)} – ${live ? t('ongoing') : fmtTime(e.end)}</span>
        </div>
        ${by(e)}
        ${live || toNext ? '' : '<span class="h h-bot" data-h="bot"></span>'}
      </div>`;
  });

  // Side lane: feeds, meals and wake markers. Items that collide share the width.
  const items = visible
    .filter((e) => e.type !== 'sleep')
    .map((e) => {
      const top = (Math.max(e.start, start) - start) / MIN;
      const height = (Math.min(endOf(e, now), end) - Math.max(e.start, start)) / MIN;
      return { e, top, height, bottom: top + Math.max(height, SIDE_ITEM_MIN) };
    })
    .sort((a, b) => a.top - b.top);
  let cluster = [];
  let clusterBottom = -1;
  const closeCluster = () => {
    const cols = Math.max(1, ...cluster.map((x) => x.col + 1));
    for (const x of cluster) x.cols = cols;
    cluster = [];
  };
  const colBottoms = [];
  for (const it of items) {
    if (cluster.length && it.top >= clusterBottom) {
      closeCluster();
      colBottoms.length = 0;
    }
    let col = colBottoms.findIndex((b) => b <= it.top);
    if (col < 0) col = colBottoms.length;
    colBottoms[col] = it.bottom;
    it.col = col;
    cluster.push(it);
    clusterBottom = Math.max(clusterBottom, it.bottom);
  }
  if (cluster.length) closeCluster();

  const sideBlocks = items.map(({ e, top, height, col, cols }) => {
    const live = isOngoing(e);
    const fromPrev = e.start < start;
    let label = t(e.type);
    let extra = '';
    if (e.type === 'feed') {
      // The drop icon and the colour already say "feed": keep the room for side and length.
      label = e.side ? sideShort(e.side) : t('feed');
      extra = `<span class="blk-dur">${live ? t('ongoing') : fmtDur(endOf(e, now) - e.start)}</span>`;
    } else if (e.type === 'meal') {
      if (e.foods?.length) label = e.foods.join(', ');
      if (newFoodsOf(e, journal).length) extra = `<span class="blk-new" title="${esc(t('newWord', 1))}">${icon('star')}</span>`;
    }
    const cls = ['blk', `blk-${e.type}`, 'blk-side', cols > 1 && 'is-narrow', live && 'is-live', e.alert && 'has-alert']
      .filter(Boolean).join(' ');
    const width = 100 / cols;
    const resizable = e.type === 'feed' && !fromPrev;
    return `
      <div class="${cls}" data-id="${e.id}" role="button" tabindex="0"
           style="top:${top}px;height:${height}px;--col:${col};--cols:${cols};--w:${width}%"
           data-top="${top}" data-height="${height}" ${fromPrev ? 'data-fixed="1"' : ''}>
        ${resizable ? '<span class="h h-top" data-h="top"></span>' : ''}
        <div class="blk-in">
          <span class="blk-time">${fmtTime(e.start)}</span>
          <span class="blk-name">${icon(e.type)}<span>${esc(label)}</span></span>
          ${extra}
        </div>
        ${by(e)}
        ${resizable && !live ? '<span class="h h-bot" data-h="bot"></span>' : ''}
      </div>`;
  });

  const nowMin = (now - start) / MIN;
  const nowLine = nowMin >= 0 && nowMin <= DAY_MIN
    ? `<div class="now" style="top:${nowMin}px"><span>${fmtTime(now)}</span></div>`
    : '';
  const empty = visible.length ? '' : `<p class="tl-empty">${t('emptyDay')}</p>`;

  return `
    <div class="tl-wrap">
      <div class="tl-gutter" aria-hidden="true">${hours.join('')}</div>
      <div class="tl" data-start="${start}" style="background-image:${skyGradient(ns / DAY_MIN, 'to bottom')}">
        <div class="tl-stars" style="top:${ns + 40}px"></div>
        ${lines.join('')}
        <div class="thread"></div>
        <span class="tl-knot tl-knot-day" style="top:0px" title="${t('day')}">${icon('sun')}</span>
        <span class="tl-knot tl-knot-night" style="top:${ns}px" title="${t('night')}">${icon('moon')}</span>
        ${empty}
        <div class="lane lane-sleep">${sleepBlocks.join('')}</div>
        <div class="lane lane-side">${sideBlocks.join('')}</div>
        ${nowLine}
        <div class="tl-guide" hidden><span></span></div>
      </div>
    </div>`;
}
