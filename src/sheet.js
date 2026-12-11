// The bottom sheet: edit one entry, change the settings, or say who holds the phone.

import { DEMO, store } from './store.js';
import { getLang, t } from './i18n.js';
import { MIN, fmtDur, fmtTime, nearestOccurrence, nextOccurrence } from './time.js';
import { foodJournal, foodKey, isNightSleep, isOngoing, parseFoods } from './stats.js';
import { capitalize, esc, icon } from './ui.js';
import { toast } from './toast.js';
import { formatCode } from './sync.js';
import { createFamily, inviteLink, joinFamily, leaveFamily, onSyncStatus, syncAvailable, syncStatus } from './sync-client.js';

const dialog = () => document.getElementById('sheet');
export const sheetOpen = () => dialog().open;

function open(html, { keepScroll = false } = {}) {
  const d = dialog();
  const top = d.scrollTop;
  d.innerHTML = html;
  if (!d.open) d.showModal();
  d.scrollTop = keepScroll ? top : 0;
}

function ago(ts) {
  const minutes = Math.floor((Date.now() - ts) / 60_000);
  if (minutes < 1) return t('justNow');
  return minutes < 60 ? t('minAgo', minutes) : t('hoursAgo', Math.floor(minutes / 60));
}

/** One line saying where the sync stands, in words a tired parent can read. */
export function syncStatusText(s = syncStatus()) {
  if (s.state === 'offline') return t('sOffline', s.pending);
  if (s.state === 'bad_code') return t('sBadCode');
  if (s.state === 'error') return t('sError');
  if (s.state === 'ok' && s.pending) return t('sPending', s.pending);
  if (s.state === 'ok' && s.lastSyncAt) return t('sOk', ago(s.lastSyncAt));
  return t('sSyncing');
}

function syncSectionHTML() {
  if (DEMO) return `<p class="sheet-note">${t('demoNoSync')}</p>`;
  if (!syncAvailable) return `<p class="sheet-note">${t('syncNote')}</p>`;
  const s = syncStatus();
  if (!s.code) {
    return `
      <p class="sheet-note">${t('syncIntro')}</p>
      <button type="button" class="btn btn-primary wide-btn" data-sync-create>${t('createFamily')}</button>
      <div class="sync-join">
        <input type="text" name="joinCode" placeholder="${t('familyCode')}" aria-label="${t('familyCode')}"
               autocomplete="off" autocapitalize="characters" spellcheck="false">
        <button type="button" class="btn btn-soft" data-sync-join>${t('joinFamily')}</button>
      </div>
      <p class="sync-error" data-sync-error hidden></p>`;
  }
  return `
    <p class="sync-status" data-sync-status data-state="${s.state}">${esc(syncStatusText(s))}</p>
    <label class="field"><span>${t('familyCode')}</span>
      <input type="text" class="code" name="familyCode" readonly value="${formatCode(s.code)}"></label>
    <p class="sheet-note sync-secret">${t('codeSecret')}</p>
    <div class="sheet-foot">
      <button type="button" class="btn btn-soft" data-sync-copy="code">${t('copyCode')}</button>
      <button type="button" class="btn btn-soft" data-sync-copy="link">${t('copyInvite')}</button>
    </div>
    <button type="button" class="btn btn-ghost wide-btn" data-sync-leave>${t('leaveFamily')}</button>`;
}

export function closeSheet() {
  if (dialog().open) dialog().close();
}

export function initSheet() {
  const d = dialog();
  // A click on the dimmed area around the sheet closes it.
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-close]')) closeSheet(); });
  // Optional choices (side, reaction): clicking the selected one again clears it.
  d.addEventListener('click', (e) => {
    const input = e.target.closest('.seg[data-optional] input[type=radio]');
    if (!input) return;
    if (input.dataset.was === '1') input.checked = false;
    for (const other of input.closest('.seg').querySelectorAll('input')) other.dataset.was = other.checked ? '1' : '';
  });
  // Keep the sync line of an open settings sheet current.
  onSyncStatus(() => {
    const line = d.querySelector('[data-sync-status]');
    if (!line) return;
    const s = syncStatus();
    line.dataset.state = s.state;
    line.textContent = syncStatusText(s);
  });
}

const seg = (name, options, value, optional = false) => `
  <div class="seg" role="radiogroup" ${optional ? 'data-optional' : ''}>
    ${options.map(([v, label]) => `
      <label><input type="radio" name="${name}" value="${v}" ${v === value ? 'checked data-was="1"' : ''}><span>${esc(label)}</span></label>`).join('')}
  </div>`;

const head = (cls, ico, title) => `
  <header class="sheet-head ${cls}">
    <span class="chip-ico">${icon(ico)}</span>
    <h2>${esc(title)}</h2>
    <button type="button" class="round" data-close aria-label="${t('close')}">${icon('close')}</button>
  </header>`;

export function openEvent(id, { fresh = false } = {}) {
  const ev = store.get(id);
  if (!ev) return;
  const baby = store.doc.baby;
  const now = Date.now();
  const hasDuration = ev.type === 'sleep' || ev.type === 'feed';
  const live = isOngoing(ev);
  const title = ev.type === 'sleep' ? (isNightSleep(ev, baby, now) ? t('nightSleep') : t('nap')) : t(ev.type);
  const known = foodJournal(store.events.filter((e) => e.id !== ev.id));

  let fields = `
    <label class="field"><span>${hasDuration ? t('start') : t('time')}</span>
      <input type="time" name="start" value="${fmtTime(ev.start)}" required></label>`;
  if (hasDuration) {
    fields += `
      <label class="field"><span>${t('end')}</span>
        <input type="time" name="end" value="${live ? '' : fmtTime(ev.end)}"></label>`;
    if (live) fields += `<button type="button" class="btn btn-soft wide" data-end-now>${t('endNow')} · ${fmtDur(now - ev.start)}</button>`;
  }
  if (ev.type === 'feed') {
    fields += `<div class="field wide"><span>${t('side')}</span>
      ${seg('side', [['left', t('left')], ['right', t('right')], ['both', t('both')], ['bottle', t('bottle')]], ev.side, true)}</div>`;
  }
  if (ev.type === 'meal') {
    fields += `
      <label class="field wide"><span>${t('foods')}</span>
        <input type="text" name="foods" value="${esc((ev.foods ?? []).join(', '))}" placeholder="${t('foodsPh')}"
               autocomplete="off" autocapitalize="sentences" enterkeyhint="done"></label>
      <p class="new-hint wide" hidden></p>
      ${known.length ? `<div class="field wide"><span>${t('already')}</span>
        <div class="suggest">${known.slice(0, 10).map((f) => `<button type="button" data-food="${esc(f.name)}">${esc(capitalize(f.name))}</button>`).join('')}</div></div>` : ''}
      <div class="field wide"><span>${t('reaction')}</span>
        ${seg('reaction', [['love', t('love')], ['ok', t('ok')], ['no', t('no')]], ev.reaction, true)}</div>
      <label class="check wide"><input type="checkbox" name="alert" ${ev.alert ? 'checked' : ''}><span>${t('alert')}</span></label>`;
  }
  fields += `
    <label class="field wide"><span>${t('note')}</span>
      <input type="text" name="note" value="${esc(ev.note)}" placeholder="${t('notePh')}" autocomplete="off"></label>`;

  open(`
    <form class="sheet-form" novalidate>
      ${head(`sheet-${ev.type}`, ev.type === 'sleep' ? 'moon' : ev.type, title)}
      <div class="fields">${fields}</div>
      ${ev.by ? `<p class="sheet-meta">${esc(t('loggedBy', ev.by))}</p>` : ''}
      <footer class="sheet-foot">
        <button type="button" class="btn btn-ghost" data-del>${t('del')}</button>
        <button type="submit" class="btn btn-primary">${t('save')}</button>
      </footer>
    </form>`);

  const form = dialog().querySelector('form');
  const foodsInput = form.elements.foods;

  if (foodsInput) {
    const knownKeys = new Set(known.map((f) => f.key));
    const hint = form.querySelector('.new-hint');
    const refresh = () => {
      const typed = parseFoods(foodsInput.value);
      const fresh = typed.filter((name) => !knownKeys.has(foodKey(name)));
      hint.hidden = !fresh.length;
      hint.innerHTML = fresh.length ? `${icon('star')}${esc(t('newHint', fresh.join(', ')))}` : '';
      const typedKeys = new Set(typed.map(foodKey));
      for (const b of form.querySelectorAll('[data-food]')) b.hidden = typedKeys.has(foodKey(b.dataset.food));
    };
    foodsInput.addEventListener('input', refresh);
    form.querySelector('.suggest')?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-food]');
      if (!b) return;
      foodsInput.value = [...parseFoods(foodsInput.value), b.dataset.food].join(', ');
      refresh();
    });
    refresh();
    if (fresh) foodsInput.focus();
  }

  form.querySelector('[data-end-now]')?.addEventListener('click', () => {
    const end = Math.max(Date.now(), ev.start + MIN);
    store.update(ev.id, { end });
    closeSheet();
    toast(t('tStopped', title, fmtDur(end - ev.start)), { undo: true });
  });

  form.querySelector('[data-del]').addEventListener('click', () => {
    store.remove(ev.id);
    closeSheet();
    toast(t('tDeleted'), { undo: true });
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const startHM = f.get('start');
    if (!startHM) return;
    const patch = { start: startHM === fmtTime(ev.start) ? ev.start : nearestOccurrence(startHM, ev.start) };
    if (hasDuration) {
      const endHM = f.get('end');
      if (endHM) {
        let end = live ? nextOccurrence(endHM, patch.start) : nearestOccurrence(endHM, ev.end);
        if (end <= patch.start) end = nextOccurrence(endHM, patch.start);
        patch.end = end;
      } else {
        patch.end = live ? null : ev.end;
      }
    }
    if (ev.type === 'feed') patch.side = f.get('side') || null;
    if (ev.type === 'meal') {
      patch.foods = parseFoods(f.get('foods'));
      patch.reaction = f.get('reaction') || null;
      patch.alert = f.has('alert');
    }
    patch.note = f.get('note').trim();
    store.update(ev.id, patch);
    closeSheet();
  });
}

export function openSettings({ keepScroll = false } = {}) {
  const { baby } = store.doc;
  const { device } = store;
  const parents = [baby.parents[0] ?? '', baby.parents[1] ?? ''];
  const reopen = () => openSettings({ keepScroll: true });
  open(`
    <form class="sheet-form" novalidate>
      ${head('sheet-settings', 'settings', t('settings'))}
      ${DEMO ? `<p class="sheet-note">${t('demoNote')}</p>` : ''}
      <h3>${t('thisPhone')}</h3>
      <div class="fields">
        <div class="field wide"><span>${t('whoAmI')}</span>
          ${seg('me', baby.parents.filter(Boolean).map((p) => [p, p]), device.me)}</div>
        <div class="field wide"><span>${t('language')}</span>
          ${seg('lang', [['fr', 'Français'], ['en', 'English']], getLang())}</div>
        <div class="field wide"><span>${t('look')}</span>
          ${seg('theme', [['auto', t('auto')], ['day', t('lookDay')], ['night', t('lookNight')]], device.theme)}</div>
      </div>
      <h3>${t('family')}</h3>
      <div class="fields">
        <label class="field wide"><span>${t('babyName')}</span>
          <input type="text" name="name" value="${esc(baby.name)}" autocomplete="off"></label>
        <label class="field"><span>${t('parents')}</span>
          <input type="text" name="parent0" value="${esc(parents[0])}" autocomplete="off"></label>
        <label class="field"><span>&nbsp;</span>
          <input type="text" name="parent1" value="${esc(parents[1])}" autocomplete="off"></label>
        <label class="field"><span>${t('dayStarts')}</span>
          <input type="time" name="dayStart" value="${baby.dayStart}" step="900"></label>
        <label class="field"><span>${t('nightStarts')}</span>
          <input type="time" name="nightStart" value="${baby.nightStart}" step="900"></label>
      </div>
      <h3>${t('sync')}</h3>
      ${syncSectionHTML()}
      <h3>${t('backup')}</h3>
      <p class="sheet-note">${t('backupNote')}</p>
      <div class="sheet-foot">
        <button type="button" class="btn btn-soft" data-export>${t('exportData')}</button>
        <label class="btn btn-soft">${t('importData')}<input type="file" accept="application/json,.json" data-import hidden></label>
      </div>
    </form>`, { keepScroll });

  const form = dialog().querySelector('form');
  form.addEventListener('submit', (e) => e.preventDefault());

  // ----- sync: create a family, join one, share the code, disconnect -----
  const syncError = (state) => {
    const el = form.querySelector('[data-sync-error]');
    if (!el) return;
    el.hidden = false;
    el.textContent = state === 'bad_code' ? t('sBadCode') : state === 'offline' ? t('sOffline', 0) : t('sError');
  };
  form.querySelector('[data-sync-create]')?.addEventListener('click', async (e) => {
    const button = e.currentTarget;
    button.disabled = true;
    try {
      await createFamily();
      reopen();
    } catch (err) {
      button.disabled = false;
      syncError(err.code === 'offline' ? 'offline' : 'error');
    }
  });
  const join = async () => {
    const button = form.querySelector('[data-sync-join]');
    button.disabled = true;
    const result = await joinFamily(form.elements.joinCode.value);
    if (result === 'ok') return reopen();
    button.disabled = false;
    syncError(result);
  };
  form.querySelector('[data-sync-join]')?.addEventListener('click', join);
  form.elements.joinCode?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      join();
    }
  });
  for (const button of form.querySelectorAll('[data-sync-copy]')) {
    button.addEventListener('click', async () => {
      const { code } = syncStatus();
      const label = button.textContent;
      try {
        await navigator.clipboard.writeText(button.dataset.syncCopy === 'link' ? inviteLink(code) : formatCode(code));
        button.textContent = t('copied');
        setTimeout(() => { button.textContent = label; }, 1500);
      } catch {
        form.elements.familyCode.select(); // clipboard refused: the code is selected, ready to copy by hand
      }
    });
  }
  form.querySelector('[data-sync-leave]')?.addEventListener('click', () => {
    leaveFamily();
    reopen();
  });
  form.addEventListener('change', (e) => {
    const { name, value } = e.target;
    if (name === 'me' || name === 'theme') store.setDevice({ [name]: value });
    else if (name === 'lang') {
      store.setDevice({ lang: value });
      openSettings();
    } else if (name === 'name' && value.trim()) store.setBaby({ name: value.trim() });
    else if (name === 'parent0' || name === 'parent1') {
      const next = [form.elements.parent0.value.trim(), form.elements.parent1.value.trim()].filter(Boolean);
      if (!next.length) return;
      const renamed = baby.parents.indexOf(store.device.me);
      store.setBaby({ parents: next });
      if (!next.includes(store.device.me)) store.setDevice({ me: next[Math.max(0, Math.min(renamed, next.length - 1))] });
      openSettings();
    } else if ((name === 'dayStart' || name === 'nightStart') && value && value !== (name === 'dayStart' ? form.elements.nightStart.value : form.elements.dayStart.value)) {
      store.setBaby({ [name]: value });
    }
  });

  form.querySelector('[data-export]').addEventListener('click', () => {
    const blob = new Blob([store.exportJSON()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `fil-${baby.name.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  form.querySelector('[data-import]').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    let message;
    try {
      message = t('tImported', store.importJSON(await file.text()));
    } catch {
      message = t('tImportFail');
    }
    closeSheet();
    toast(message);
  });
}

/** First launch on a phone: who is holding it? */
export function openWho() {
  const { baby } = store.doc;
  open(`
    <div class="sheet-form who">
      <h2>${t('whoTitle')}</h2>
      <p class="sheet-note">${t('whoSub')}</p>
      <div class="who-choices">
        ${baby.parents.filter(Boolean).map((p) => `<button type="button" class="btn btn-who" data-who="${esc(p)}">${esc(p)}</button>`).join('')}
      </div>
    </div>`);
  dialog().querySelector('.who-choices').addEventListener('click', (e) => {
    const b = e.target.closest('[data-who]');
    if (!b) return;
    store.setDevice({ me: b.dataset.who });
    closeSheet();
  });
}
