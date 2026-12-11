// Storage. Three separate things live here:
//   - the family document (baby settings + events): shared by both parents, built to be
//     merged between phones (ids, updatedAt, deletion tombstones, who logged it);
//   - the device preferences (who I am, language, appearance, sync state): stay on this phone;
//   - the outbox: ids changed on this phone that the family's server has not received yet.
// Everything is kept in localStorage; src/sync.js moves the outbox to the server.

import { mergeDocs } from './merge.js';
import { alive } from './stats.js';
import { seedDemo } from './demo.js';

export function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

const defaultBaby = () => ({
  name: 'Ariane',
  dayStart: '07:00',
  nightStart: '19:00',
  parents: ['Augustin', 'Sapna'],
  updatedAt: 0,
});
const defaultSync = () => ({ code: null, cursor: 0, lastSyncAt: null });
const defaultDevice = () => ({ me: null, lang: 'fr', theme: 'auto', sync: defaultSync() });

const newId = () =>
  (globalThis.crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

/**
 * `profile` names a separate storage: "demo" is the sample-data mode, any other name is a
 * second "phone" on the same computer (used to test sync). Empty = the real data.
 */
export function createStore({ storage = memoryStorage(), profile = '', now = () => Date.now() } = {}) {
  const demo = profile === 'demo';
  const NS = profile ? `fil-${profile}` : 'fil';
  const DOC_KEY = `${NS}:doc:v1`;
  const DEVICE_KEY = `${NS}:device:v1`;
  const OUTBOX_KEY = `${NS}:outbox:v1`;

  const read = (key) => {
    try {
      return JSON.parse(storage.getItem(key));
    } catch {
      return null;
    }
  };
  const write = (key, value) => {
    try {
      storage.setItem(key, JSON.stringify(value));
    } catch {
      // Storage full or blocked: the session keeps working from memory.
    }
  };

  const savedDoc = read(DOC_KEY);
  const doc = { baby: { ...defaultBaby(), ...savedDoc?.baby }, events: savedDoc?.events ?? [] };
  const savedDevice = read(DEVICE_KEY);
  const device = { ...defaultDevice(), ...savedDevice, sync: { ...defaultSync(), ...savedDevice?.sync } };
  const savedOutbox = read(OUTBOX_KEY);
  const outbox = { ids: new Set(savedOutbox?.ids ?? []), baby: !!savedOutbox?.baby };

  if (demo) {
    if (!device.me) device.me = doc.baby.parents[0];
    if (!doc.events.length) doc.events = seedDemo(doc.baby, now());
  }

  const listeners = new Set(); // anything changed: redraw
  const localListeners = new Set(); // this phone changed something: a sync is due
  let undoLog = null; // Map of id -> the event as it was before the last action (null = did not exist)
  let recording = null;

  const saveDoc = () => write(DOC_KEY, doc);
  const saveDevice = () => write(DEVICE_KEY, device);
  const saveOutbox = () => write(OUTBOX_KEY, { ids: [...outbox.ids], baby: outbox.baby });
  const notify = () => { for (const fn of listeners) fn(); };

  /** Record that these changed here and must reach the family (only once this phone is linked). */
  function queue(ids, baby = false) {
    if (!device.sync.code) return;
    for (const id of ids) outbox.ids.add(id);
    if (baby) outbox.baby = true;
    saveOutbox();
    for (const fn of localListeners) fn();
  }

  function touch(id) {
    if (recording && !recording.has(id)) {
      const prev = doc.events.find((e) => e.id === id);
      recording.set(id, prev ? { ...prev } : null);
    }
  }

  const store = {
    doc,
    device,
    demo,

    /** Events that are not deleted. */
    get events() {
      return alive(doc.events);
    },

    get(id) {
      return doc.events.find((e) => e.id === id && !e.deletedAt);
    },

    subscribe(fn) {
      listeners.add(fn);
    },

    onLocalChange(fn) {
      localListeners.add(fn);
    },

    /** Group several changes into one action: one save, one undo step. */
    action(fn) {
      if (recording) return fn();
      recording = new Map();
      try {
        return fn();
      } finally {
        const touched = [...recording.keys()];
        if (touched.length) undoLog = recording;
        recording = null;
        saveDoc();
        if (touched.length) queue(touched);
        notify();
      }
    },

    add(fields) {
      return this.action(() => {
        const ev = { id: newId(), by: device.me, ...fields, updatedAt: now() };
        touch(ev.id);
        doc.events.push(ev);
        return ev;
      });
    },

    update(id, patch) {
      return this.action(() => {
        const ev = doc.events.find((e) => e.id === id);
        if (!ev) return null;
        touch(id);
        // Strictly later than the previous edit, even within the same millisecond.
        Object.assign(ev, patch, { updatedAt: Math.max(now(), (ev.updatedAt ?? 0) + 1) });
        return ev;
      });
    },

    /** Deleting leaves a tombstone so the other phone learns about it. */
    remove(id) {
      return this.update(id, { deletedAt: now() });
    },

    canUndo: () => !!undoLog,

    undo() {
      if (!undoLog) return;
      const log = undoLog;
      undoLog = null;
      const at = now();
      const ids = [];
      for (const [id, prev] of log) {
        const i = doc.events.findIndex((e) => e.id === id);
        if (i < 0) continue;
        // An undo is a new edit: it must win over the state it replaces, on every phone.
        const stamp = Math.max(at, (doc.events[i].updatedAt ?? 0) + 1);
        doc.events[i] = prev ? { ...prev, updatedAt: stamp } : { ...doc.events[i], deletedAt: at, updatedAt: stamp };
        ids.push(id);
      }
      saveDoc();
      queue(ids);
      notify();
    },

    setBaby(patch) {
      Object.assign(doc.baby, patch, { updatedAt: now() });
      saveDoc();
      queue([], true);
      notify();
    },

    setDevice(patch) {
      Object.assign(device, patch);
      saveDevice();
      notify();
    },

    exportJSON() {
      return JSON.stringify({ app: 'fil', version: 1, exportedAt: now(), ...doc }, null, 2);
    },

    /** Merge a backup (or the other phone's export) into this phone. Returns the event count. */
    importJSON(text) {
      const incoming = JSON.parse(text);
      if (incoming?.app !== 'fil' || !Array.isArray(incoming.events)) throw new Error('not a backup');
      const merged = mergeDocs(doc, { baby: incoming.baby, events: incoming.events });
      doc.baby = { ...defaultBaby(), ...merged.baby };
      doc.events = merged.events;
      undoLog = null;
      saveDoc();
      queue(incoming.events.map((e) => e.id), true);
      notify();
      return alive(incoming.events).length;
    },

    /** The side of the store that src/sync.js talks to. */
    sync: {
      state: () => device.sync,

      setState(patch) {
        Object.assign(device.sync, patch);
        saveDevice();
      },

      /** Link this phone to a family: everything it already holds is due to be sent. */
      join(code) {
        device.sync = { ...defaultSync(), code };
        saveDevice();
        outbox.ids = new Set(doc.events.map((e) => e.id));
        outbox.baby = (doc.baby.updatedAt ?? 0) > 0;
        saveOutbox();
        notify();
      },

      /** Unlink this phone. Its own copy of the data stays. */
      leave() {
        device.sync = defaultSync();
        saveDevice();
        outbox.ids = new Set();
        outbox.baby = false;
        saveOutbox();
        notify();
      },

      pendingCount: () => outbox.ids.size + (outbox.baby ? 1 : 0),

      /** A snapshot of what must be sent. */
      pending() {
        return {
          events: doc.events.filter((e) => outbox.ids.has(e.id)).map((e) => ({ ...e })),
          baby: outbox.baby ? { ...doc.baby } : null,
        };
      },

      /** The server has what was sent: forget it, unless it changed again in the meantime. */
      acknowledge(sent) {
        for (const e of sent.events) {
          const cur = doc.events.find((x) => x.id === e.id);
          if (!cur || cur.updatedAt === e.updatedAt) outbox.ids.delete(e.id);
        }
        if (sent.baby && doc.baby.updatedAt === sent.baby.updatedAt) outbox.baby = false;
        saveOutbox();
      },

      /** Merge what the server sent. Returns true when something on this phone changed. */
      applyRemote({ events = [], baby = null }) {
        const before = new Map(doc.events.map((e) => [e.id, e.updatedAt ?? 0]));
        const merged = mergeDocs(doc, { baby, events });
        const eventsChanged = merged.events.length !== doc.events.length
          || merged.events.some((e) => before.get(e.id) !== (e.updatedAt ?? 0));
        const babyChanged = (merged.baby?.updatedAt ?? 0) !== (doc.baby.updatedAt ?? 0);
        if (!eventsChanged && !babyChanged) return false;
        if (eventsChanged) doc.events = merged.events;
        if (babyChanged) doc.baby = { ...defaultBaby(), ...merged.baby };
        saveDoc();
        notify();
        return true;
      },
    },
  };

  return store;
}

// ----- the store of this browser tab -----

function browserProfile() {
  if (typeof location === 'undefined') return '';
  const params = new URLSearchParams(location.search);
  if (params.has('demo')) return 'demo';
  return (params.get('profile') ?? '').replace(/[^a-z0-9-]/gi, '').slice(0, 24).toLowerCase();
}

function browserStorage() {
  try {
    return typeof localStorage === 'undefined' ? memoryStorage() : localStorage;
  } catch {
    return memoryStorage();
  }
}

export const PROFILE = browserProfile();
export const DEMO = PROFILE === 'demo';
export const store = createStore({ storage: browserStorage(), profile: PROFILE });
