// Sync between the parents' phones. Pure logic: no DOM, no timers, no storage of its own.
//
// Each phone keeps a full copy and works offline. A sync is one round trip: send what
// changed here (the outbox), receive what this phone has not seen (everything after its
// cursor). Conflicts are settled the same way on every side: the newest edit wins.

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L: easy to read aloud
const CODE_LENGTH = 20;

/** A new family code: a long random secret shared only by the parents' phones. */
export function newFamilyCode(random = (bytes) => crypto.getRandomValues(bytes)) {
  const out = [];
  while (out.length < CODE_LENGTH) {
    for (const byte of random(new Uint8Array(CODE_LENGTH * 2))) {
      // Skip the bytes that would make some letters more likely than others.
      if (byte < 248 && out.length < CODE_LENGTH) out.push(ALPHABET[byte % ALPHABET.length]);
    }
  }
  return out.join('');
}

/** What a parent typed or pasted -> the code as stored ("abcd-efgh" -> "ABCDEFGH"). */
export const normalizeCode = (raw) => String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** "ABCDEFGHJKMNPQRSTUVW" -> "ABCDE-FGHJK-MNPQR-STUVW" */
export const formatCode = (code) => (code ?? '').replace(/(.{5})(?=.)/g, '$1-');

export const validCode = (code) => normalizeCode(code).length >= 16;

function syncError(code, message = code) {
  return Object.assign(new Error(message), { code });
}

/**
 * Talks to the two database functions of supabase/schema.sql over plain HTTP.
 * `key` is the project's publishable key: public by design, it only opens those functions.
 */
export function createSupabaseTransport({ url, key, fetch: doFetch = (...a) => fetch(...a) }) {
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  // Legacy "anon" keys are JWTs and also go in Authorization; publishable keys must not.
  if (!key.startsWith('sb_')) headers.Authorization = `Bearer ${key}`;

  async function rpc(name, body) {
    let res;
    try {
      res = await doFetch(`${url}/rest/v1/rpc/${name}`, { method: 'POST', headers, body: JSON.stringify(body) });
    } catch {
      throw syncError('offline');
    }
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      // Not JSON: handled below as a server error.
    }
    if (!res.ok) {
      const message = json?.message ?? `HTTP ${res.status}`;
      throw syncError(message.includes('fil_unknown_family') ? 'unknown_family' : 'server', message);
    }
    if (!json || typeof json !== 'object') throw syncError('server', 'empty answer');
    return json;
  }

  return {
    create: (code) => rpc('fil_create_family', { p_code: code }),
    sync: ({ code, cursor, events, baby }) =>
      rpc('fil_sync', { p_code: code, p_cursor: cursor, p_events: events, p_baby: baby }),
  };
}

/**
 * The sync loop for one phone.
 *   local      the store's sync side (see store.js): state, pending, acknowledge, applyRemote
 *   transport  { sync({ code, cursor, events, baby }) -> { events, cursor, baby } }
 *   onStatus   called with { state: 'off' | 'syncing' | 'ok' | 'offline' | 'error' | 'bad_code' }
 */
export function createSyncEngine({ local, transport, onStatus = () => {} }) {
  let running = null;
  let again = false;

  async function once() {
    const { code, cursor } = local.state();
    if (!code) {
      onStatus({ state: 'off' });
      return false;
    }
    const sent = local.pending();
    onStatus({ state: 'syncing' });
    try {
      const answer = await transport.sync({ code, cursor: cursor ?? 0, events: sent.events, baby: sent.baby });
      // The family may have been left, or changed, while the request was in the air.
      if (local.state().code !== code) return false;
      local.acknowledge(sent);
      local.applyRemote({ events: answer.events ?? [], baby: answer.baby ?? null });
      local.setState({ cursor: answer.cursor ?? cursor ?? 0, lastSyncAt: Date.now() });
      onStatus({ state: 'ok' });
      return true;
    } catch (err) {
      const state = err.code === 'offline' ? 'offline' : err.code === 'unknown_family' ? 'bad_code' : 'error';
      onStatus({ state, message: err.message });
      return false;
    }
  }

  return {
    /** Sync now. Calls made while a sync is running are folded into one follow-up run. */
    sync() {
      if (running) {
        again = true;
        return running;
      }
      running = (async () => {
        try {
          let ok;
          do {
            again = false;
            ok = await once();
          } while (again);
          return ok;
        } finally {
          running = null;
        }
      })();
      return running;
    },
  };
}
