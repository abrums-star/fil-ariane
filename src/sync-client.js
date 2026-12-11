// Browser side of the sync: when to sync, and what the screen is told about it.

import { SYNC } from './config.js';
import { DEMO, store } from './store.js';
import { createSupabaseTransport, createSyncEngine, newFamilyCode, normalizeCode, validCode } from './sync.js';

const POLL_MS = 15_000;
const DEBOUNCE_MS = 600;

function resolveConfig() {
  if (DEMO || typeof location === 'undefined') return null; // demo data is never synced
  // On this computer only, ?sync=<url> points the app at the stand-in server of tests/.
  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const dev = isLocal ? new URLSearchParams(location.search).get('sync') : null;
  if (dev) return { url: dev.replace(/\/+$/, ''), key: 'dev' };
  if (SYNC.url && SYNC.key) return { url: SYNC.url.replace(/\/+$/, ''), key: SYNC.key };
  return null;
}

const config = resolveConfig();
const transport = config ? createSupabaseTransport(config) : null;
const listeners = new Set();
let status = { state: 'off' };

const engine = config
  ? createSyncEngine({
    local: store.sync,
    transport,
    onStatus(next) {
      status = next;
      for (const fn of listeners) fn();
    },
  })
  : null;

/** False when this build has no server to talk to (or in demo mode). */
export const syncAvailable = !!config;

export const syncStatus = () => ({
  state: store.sync.state().code ? status.state : 'off',
  code: store.sync.state().code,
  pending: store.sync.pendingCount(),
  lastSyncAt: store.sync.state().lastSyncAt,
});

export const onSyncStatus = (fn) => listeners.add(fn);
export const syncNow = () => engine?.sync();

/** This phone starts the family. Returns the new code to share with the other parent. */
export async function createFamily() {
  const code = newFamilyCode();
  await transport.create(code);
  store.sync.join(code);
  await engine.sync();
  return code;
}

/** This phone joins with a code. Returns 'ok', 'bad_code', 'offline' or 'error'. */
export async function joinFamily(raw) {
  const code = normalizeCode(raw);
  if (!validCode(code)) return 'bad_code';
  store.sync.join(code);
  await engine.sync();
  const { state } = status;
  if (state !== 'ok') leaveFamily();
  return state;
}

export function leaveFamily() {
  store.sync.leave();
  status = { state: 'off' };
  for (const fn of listeners) fn();
}

export const inviteLink = (code) => `${location.origin}${location.pathname}${location.search}#famille=${code}`;

export function startSync() {
  if (!engine) return;

  // Opened from an invite link: join, and take the code out of the address bar.
  const invite = location.hash.match(/^#famille=([A-Za-z0-9-]+)/);
  if (invite) {
    history.replaceState(null, '', location.pathname + location.search);
    if (!store.sync.state().code && validCode(invite[1])) store.sync.join(normalizeCode(invite[1]));
  }

  let timer;
  store.onLocalChange(() => {
    clearTimeout(timer);
    timer = setTimeout(syncNow, DEBOUNCE_MS);
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNow(); });
  window.addEventListener('online', syncNow);
  window.addEventListener('offline', syncNow);
  setInterval(() => { if (!document.hidden) syncNow(); }, POLL_MS);
  syncNow();
}
