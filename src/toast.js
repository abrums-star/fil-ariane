// One short message at the bottom of the screen, with an optional Undo.

import { t } from './i18n.js';
import { esc } from './ui.js';

let timer;

export function toast(message, { undo = false } = {}) {
  const el = document.getElementById('toast');
  el.innerHTML = `<span>${esc(message)}</span>${undo ? `<button type="button" data-act="undo">${t('undo')}</button>` : ''}`;
  el.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(hideToast, 6000);
}

export function hideToast() {
  clearTimeout(timer);
  document.getElementById('toast').hidden = true;
}
