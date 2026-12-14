// App shell: decides what is on screen and turns gestures into changes in the store.

import { DEMO, store } from './store.js';
import { setLang, t } from './i18n.js';
import { MIN, cycleBounds, cycleKeyOf, fmtDur, fmtTime, shiftKey } from './time.js';
import { chipType, dropEnd, isOngoing, sleepChip } from './stats.js';
import { esc, icon } from './ui.js';
import { dayHTML } from './day.js';
import { cycleHTML } from './cycle.js';
import { foodsHTML } from './foods.js';
import { initDrag, isDragging, justDragged } from './drag.js';
import { closeSheet, initSheet, openEvent, openSettings, openWho, sheetOpen, syncStatusText } from './sheet.js';
import { hideToast, toast } from './toast.js';
import { onSyncStatus, startSync, syncAvailable, syncStatus } from './sync-client.js';

const app = document.getElementById('app');
const ui = { view: 'day', key: null, range: 14, picked: null, table: false };

const baby = () => store.doc.baby;
const todayKey = () => cycleKeyOf(Date.now(), baby().dayStart);

function applyTheme(now) {
  const b = cycleBounds(todayKey(), baby());
  const auto = now >= b.nightStart ? 'night' : 'day';
  const theme = store.device.theme === 'auto' ? auto : store.device.theme;
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name=theme-color]').content = theme === 'night' ? '#070B24' : '#F3F4FB';
}

function render() {
  if (isDragging()) return;
  setLang(store.device.lang);
  const now = Date.now();
  const today = todayKey();
  ui.key ??= today;
  applyTheme(now);
  document.documentElement.lang = store.device.lang;
  document.title = t('title', baby().name);

  const ctx = {
    events: store.events, baby: baby(), now, key: ui.key, todayKey: today, me: store.device.me,
    range: ui.range, picked: ui.picked, table: ui.table,
  };
  const tabs = [['day', t('tabDay')], ['cycle', t('tabCycle')], ['foods', t('tabFoods')]]
    .map(([v, label]) => `<button class="tab ${ui.view === v ? 'is-on' : ''}" data-act="tab" data-view="${v}" aria-pressed="${ui.view === v}">${label}</button>`)
    .join('');
  const view = ui.view === 'day' ? dayHTML(ctx) : ui.view === 'cycle' ? cycleHTML(ctx) : foodsHTML(ctx);

  app.innerHTML = `
    <header class="top">
      <div class="wordmark">${t('wordmark', esc(baby().name))}${DEMO ? '<em>démo</em>' : ''}</div>
      <nav class="tabs">${tabs}</nav>
      <button class="round" data-act="settings" aria-label="${t('settings')}">${icon('settings')}${syncDot()}</button>
    </header>
    <main class="view view-${ui.view}">${view}</main>`;
}

/** A small dot on the settings button: is this phone in step with the family? */
function syncDot() {
  const s = syncStatus();
  if (!syncAvailable || !s.code) return '';
  return `<i class="sync-dot" data-sync-dot data-state="${s.state}" title="${esc(syncStatusText(s))}"></i>`;
}

onSyncStatus(() => {
  const dot = document.querySelector('[data-sync-dot]');
  if (!dot) return;
  const s = syncStatus();
  dot.dataset.state = s.state;
  dot.title = syncStatusText(s);
});

/** Bring the "now" line (or the start of the day) into view. */
function scrollToNow() {
  const tl = document.querySelector('.tl');
  if (!tl) return;
  const now = tl.querySelector('.now');
  const y = tl.getBoundingClientRect().top + window.scrollY + (now ? now.offsetTop : 0);
  window.scrollTo({ top: Math.max(0, y - window.innerHeight * 0.45) });
}

function go(view, key, { jump = false } = {}) {
  ui.view = view;
  if (key) ui.key = key;
  render();
  if (jump) scrollToNow();
  else if (view !== 'day') window.scrollTo({ top: 0 });
}

/** The word a toast uses: the button's for a sleep (Nap or Sleep), the entry's otherwise. */
const label = (type, chip) => (type === 'sleep' ? t(`chip_${chip}`) : t(type));

/** A tap on a chip means "now": start or stop a timer, or note a moment. */
function tapChip(chip) {
  const type = chipType(chip);
  const now = Math.floor(Date.now() / MIN) * MIN;
  // One sleep at a time: Nap and Sleep both stop the one that is running.
  const running = store.events.find((e) => e.type === type && isOngoing(e));
  let fresh = null;
  if (running) {
    const end = Math.max(Date.now(), running.start + MIN);
    const was = type === 'sleep' ? sleepChip(running, baby(), end) : chip;
    store.update(running.id, { end });
    toast(t('tStopped', label(type, was), fmtDur(end - running.start)), { undo: true });
  } else if (type === 'sleep' || type === 'feed') {
    store.action(() => {
      if (type === 'sleep') {
        // Falling asleep ends the feed that was running.
        for (const e of store.events.filter((x) => x.type === 'feed' && isOngoing(x))) {
          store.update(e.id, { end: Math.max(now, e.start + MIN) });
        }
      }
      store.add({ type, start: now, end: null, ...(type === 'feed' ? { side: nextSide(now) } : {}) });
    });
    toast(t('tStarted', label(type, chip), fmtTime(now)), { undo: true });
  } else {
    fresh = store.add(type === 'meal' ? { type, start: now, foods: [] } : { type, start: now });
    toast(t('tLogged', label(type, chip), fmtTime(now)), { undo: true });
  }
  if (ui.key !== todayKey()) go('day', todayKey(), { jump: true });
  if (fresh?.type === 'meal') openEvent(fresh.id, { fresh: true });
}

/** Breast sides alternate: propose the other one than last time. */
function nextSide(before) {
  const last = store.events
    .filter((e) => e.type === 'feed' && e.start < before && (e.side === 'left' || e.side === 'right'))
    .sort((a, b) => b.start - a.start)[0];
  return last ? (last.side === 'left' ? 'right' : 'left') : null;
}

/** A chip was dropped on the timeline at `ts`. */
function createAt(chip, ts) {
  const type = chipType(chip);
  const now = Date.now();
  const b = cycleBounds(ui.key, baby());
  const fields = { type, start: ts };
  if (type === 'sleep' || type === 'feed') {
    let end;
    if (type === 'feed') {
      end = ts + 15 * MIN;
      fields.side = nextSide(ts);
    } else {
      // A nap lasts an hour, a sleep runs until morning.
      end = dropEnd(chip, ts, b, store.events);
    }
    // Reaching past "now" means it is still going on (unless a timer is already running).
    const alreadyRunning = store.events.some((e) => e.type === type && isOngoing(e));
    fields.end = ts <= now && end > now && !alreadyRunning ? null : end;
  }
  if (type === 'meal') fields.foods = [];
  const ev = store.add(fields);
  toast(t('tLogged', label(type, chip), fmtTime(ts)), { undo: true });
  if (type === 'meal') openEvent(ev.id, { fresh: true });
}

function moveBy(id, deltaMs) {
  const ev = store.get(id);
  if (!ev) return;
  const patch = { start: ev.start + deltaMs };
  if (ev.end != null) patch.end = ev.end + deltaMs;
  store.update(id, patch);
  toast(t('tMoved', fmtTime(patch.start)), { undo: true });
}

function resize(id, patch) {
  const ev = store.get(id);
  if (!ev) return;
  const start = patch.start ?? ev.start;
  const end = patch.end ?? ev.end ?? Date.now();
  if (end - start < MIN) return render();
  store.update(id, patch);
  toast(t('tDuration', fmtDur(end - start)), { undo: true });
}

/** Trend charts: change how many days they cover. */
function pickRange(days) {
  ui.range = days;
  ui.picked = null;
  render();
  document.querySelector(`[data-act="range"][data-n="${days}"]`)?.focus({ preventScroll: true });
}

/** Trend charts: a tap on a bar shows that day in every chart; a second tap lets go. */
function pickDay(key, chart) {
  ui.picked = ui.picked === key ? null : key;
  render();
  document.querySelector(`[data-act="pick"][data-chart="${chart}"][data-key="${key}"]`)?.focus({ preventScroll: true });
}

document.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]');
  if (act) {
    const { act: name, view, key } = act.dataset;
    if (name === 'tab') go(view, null, { jump: view === 'day' });
    else if (name === 'prev') go('day', shiftKey(ui.key, -1));
    else if (name === 'next') go('day', shiftKey(ui.key, 1));
    else if (name === 'today') go('day', todayKey(), { jump: true });
    else if (name === 'goto') go('day', key, { jump: true });
    else if (name === 'range') pickRange(Number(act.dataset.n));
    else if (name === 'pick') pickDay(key, act.dataset.chart);
    else if (name === 'settings') openSettings();
    else if (name === 'undo') {
      store.undo();
      hideToast();
    }
    return;
  }
  if (justDragged()) return;
  const chip = e.target.closest('.chip');
  if (chip) return tapChip(chip.dataset.chip);
  const blk = e.target.closest('.blk');
  if (blk) openEvent(blk.dataset.id);
});

// Remember that the table of numbers is open: the view is redrawn from state.
document.addEventListener('toggle', (e) => {
  if (e.target.matches?.('.ttable')) ui.table = e.target.open;
}, true);

document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('.blk')) {
    e.preventDefault();
    openEvent(e.target.dataset.id);
  }
});

initSheet();
initDrag(app, { onCreate: createAt, onMove: moveBy, onResize: resize, onNoop: render });
store.subscribe(render);

render();
scrollToNow();
if (!store.device.me) openWho();
startSync();

// Keep the clock, the running timers and the day/night look current.
setInterval(() => { if (!sheetOpen()) render(); }, 30_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && !sheetOpen()) render(); });
window.addEventListener('pagehide', closeSheet);

// Offline cache (sw.js): lets the app open from the home screen with no network.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
