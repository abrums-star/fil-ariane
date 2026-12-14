// Small rendering helpers shared by the views.

import { locale, t } from './i18n.js';
import { parseKey } from './time.js';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

const MOON = '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>';
const SUN = '<circle cx="12" cy="12" r="4.6"/><path class="st" d="M12 2v2.6M12 19.4V22M2 12h2.6M19.4 12H22M4.9 4.9l1.9 1.9M17.2 17.2l1.9 1.9M4.9 19.1l1.9-1.9M17.2 6.8l1.9-1.9"/>';

const DROP = '<path d="M12 2.5c3.6 4.4 6.5 8 6.5 11.9a6.5 6.5 0 0 1-13 0c0-3.9 2.9-7.5 6.5-11.9Z"/>';

const PATHS = {
  sleep: MOON,
  nap: '<path class="st" d="M4.5 10h8l-8 9.5h8M14.5 3.5h5.5l-5.5 6.5H20"/>',
  eat: DROP,
  moon: MOON,
  wake: SUN,
  sun: SUN,
  feed: DROP,
  meal: '<path d="M2.5 11h19a9.5 9.5 0 0 1-19 0Z"/><circle cx="12" cy="5.5" r="2.5"/>',
  left: '<path class="st" d="M14.5 5.5 8 12l6.5 6.5"/>',
  right: '<path class="st" d="M9.5 5.5 16 12l-6.5 6.5"/>',
  settings: '<path class="st" d="M4 7h8M18 7h2M4 17h2M12 17h8"/><circle class="st" cx="15" cy="7" r="2.6"/><circle class="st" cx="9" cy="17" r="2.6"/>',
  close: '<path class="st" d="M6 6l12 12M18 6 6 18"/>',
  star: '<path d="m12 2.5 2.7 6 6.5.7-4.9 4.4 1.4 6.4L12 16.7 6.3 20l1.4-6.4L2.8 9.2l6.5-.7Z"/>',
};

export const icon = (name) =>
  `<svg class="ico ico-${name}" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name]}</svg>`;

export function dayParts(key) {
  const d = parseKey(key);
  const f = (opts) => new Intl.DateTimeFormat(locale(), opts).format(d);
  return {
    dow: f({ weekday: 'long' }),
    dowShort: f({ weekday: 'short' }).replace('.', ''),
    num: d.getDate(),
    month: f({ month: 'long' }),
  };
}

export function fmtDate(ts) {
  const text = new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short' }).format(new Date(ts));
  // French writes the first of the month "1er".
  return locale() === 'fr-FR' ? text.replace(/^1 /, '1er ') : text;
}

export const initial = (name) => (name ? name.trim().charAt(0).toUpperCase() : '');

export const sideShort = (side) => (side ? t(`${side}Short`) : '');

export const capitalize = (s) => s.charAt(0).toLocaleUpperCase() + s.slice(1);

/** The sky behind a cycle: daylight, dusk, night, first light. `ns` = night start, 0..1. */
export function skyGradient(ns, direction) {
  const p = (x) => `${(Math.min(1, Math.max(0, x)) * 100).toFixed(2)}%`;
  return `linear-gradient(${direction}, var(--sky-dawn) 0%, var(--sky-day) 6%, var(--sky-day) ${p(ns - 0.08)}, `
    + `var(--sky-dusk) ${p(ns - 0.015)}, var(--sky-night) ${p(ns + 0.04)}, var(--sky-night) 94%, var(--sky-predawn) 100%)`;
}
