// The foods view: everything the baby has tasted, newest discovery first.

import { t } from './i18n.js';
import { DAY } from './time.js';
import { foodJournal } from './stats.js';
import { capitalize, esc, fmtDate, icon } from './ui.js';

export function foodsHTML({ events, baby, now }) {
  const journal = foodJournal(events);
  const thisWeek = journal.filter((f) => f.first > now - 7 * DAY).length;

  const list = journal.map((f) => `
    <li class="food ${f.first > now - 7 * DAY ? 'is-new' : ''}">
      <span class="food-mark">${f.first > now - 7 * DAY ? icon('star') : icon('meal')}</span>
      <span class="food-main">
        <b>${esc(capitalize(f.name))}</b>
        <small>${t('firstOn', fmtDate(f.first))} · ${t('times', f.count)}</small>
      </span>
      ${f.alert ? `<span class="tag tag-alert">${t('alertShort')}</span>` : ''}
      ${f.reaction ? `<span class="tag tag-${f.reaction}">${t(f.reaction)}</span>` : ''}
    </li>`).join('');

  return `
    <section class="foods">
      <header class="page-head">
        <h1>${t('foodsTitle', journal.length)}</h1>
        <p>${t('foodsSub', thisWeek)}</p>
      </header>
      ${journal.length
        ? `<ul class="food-list">${list}</ul>`
        : `<p class="empty-card">${icon('meal')}${esc(t('foodsEmpty', baby.name))}</p>`}
    </section>`;
}
