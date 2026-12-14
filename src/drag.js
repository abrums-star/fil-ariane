// Drag and drop on the day timeline, built on pointer events so that the same code
// serves a mouse and a finger:
//   - drag a chip from the tray onto the thread  -> create an entry at that time
//   - drag a block                               -> move it (long-press first on touch,
//                                                   so the page can still be scrolled)
//   - drag a block's top or bottom edge          -> change when it starts or ends
// Everything snaps to 5 minutes; the page scrolls by itself near the edges.

import { DAY_MIN, MIN, fmtDur, fmtTime } from './time.js';

const SNAP = 5;
const LONG_PRESS_MS = 280;
const snap = (min) => Math.round(min / SNAP) * SNAP;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

let drag = null;
let suppressClickUntil = 0;
let handlers = {};

export const isDragging = () => !!drag?.active;
/** True right after a drag ended: the click that follows the release must be ignored. */
export const justDragged = () => performance.now() < suppressClickUntil;

export function initDrag(root, h) {
  handlers = h;
  root.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', cancel);
  // Once a drag is live on a touch screen, the page must not scroll under the finger.
  document.addEventListener('touchmove', (e) => { if (drag?.active) e.preventDefault(); }, { passive: false });
  root.addEventListener('contextmenu', (e) => { if (e.target.closest('.blk, .chip')) e.preventDefault(); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drag) cancel(); });
}

function timeline() {
  const tl = document.querySelector('.tl');
  return tl ? { tl, rect: tl.getBoundingClientRect(), start: Number(tl.dataset.start) } : null;
}

function onDown(e) {
  if (e.button > 0 || drag) return;
  const chip = e.target.closest('.chip');
  const blk = e.target.closest('.blk');
  const handle = e.target.closest('.h');
  if (!chip && !blk) return;

  const base = {
    pointerId: e.pointerId, touch: e.pointerType === 'touch',
    x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY,
    scroll0: window.scrollY, active: false, dropMin: null,
  };

  if (chip) {
    drag = { ...base, kind: 'chip', type: chip.dataset.type, chip: chip.dataset.chip, el: chip, leftTray: false };
  } else if (handle) {
    drag = { ...base, kind: 'resize', edge: handle.dataset.h, el: blk, id: blk.dataset.id,
      top: Number(blk.dataset.top), height: Number(blk.dataset.height) };
    e.preventDefault();
  } else {
    if (blk.dataset.fixed) return;
    drag = { ...base, kind: 'move', el: blk, id: blk.dataset.id,
      top: Number(blk.dataset.top), height: Number(blk.dataset.height) };
    if (drag.touch) {
      drag.timer = setTimeout(() => {
        if (drag && drag.kind === 'move' && !drag.active) {
          activate();
          navigator.vibrate?.(8);
        }
      }, LONG_PRESS_MS);
    }
  }
}

function activate() {
  drag.active = true;
  document.documentElement.classList.add('is-dragging');
  const tray = document.querySelector('.tray');
  const fixedTray = tray && getComputedStyle(tray).position === 'fixed';
  drag.bottomEdge = fixedTray ? tray.getBoundingClientRect().top : window.innerHeight;
  const head = document.querySelector('.day-head');
  drag.topEdge = head ? Math.max(0, head.getBoundingClientRect().bottom) : 0;

  if (drag.kind === 'chip') {
    const ghost = drag.el.cloneNode(true);
    ghost.classList.add('chip-ghost');
    ghost.classList.remove('is-live');
    document.body.append(ghost);
    drag.ghost = ghost;
  } else {
    drag.el.classList.add('is-lifted');
  }
  update();
  drag.raf = requestAnimationFrame(autoScroll);
}

function onMove(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  drag.x = e.clientX;
  drag.y = e.clientY;
  if (!drag.active) {
    const dist = Math.hypot(drag.x - drag.x0, drag.y - drag.y0);
    if (drag.kind === 'move' && drag.touch) {
      // Finger moved before the long-press fired: the user is scrolling.
      if (dist > 8) cancel();
      return;
    }
    if (dist < (drag.kind === 'chip' ? 8 : 4)) return;
    activate();
  }
  update();
}

/** Redraw the element being dragged from the latest pointer position. */
function update() {
  const info = timeline();
  if (!info || !drag?.active) return;
  const { rect, start } = info;
  const guide = info.tl.querySelector('.tl-guide');
  const showGuide = (min, text) => {
    guide.hidden = false;
    guide.style.top = `${min}px`;
    guide.firstElementChild.textContent = text;
  };

  if (drag.kind === 'chip') {
    drag.ghost.style.transform = `translate(${drag.x}px, ${drag.y}px)`;
    if (drag.y < drag.bottomEdge - 4) drag.leftTray = true;
    const over = drag.x > rect.left - 60 && drag.x < rect.right + 20
      && drag.y > rect.top - 10 && drag.y < Math.min(rect.bottom + 10, drag.bottomEdge);
    if (over) {
      drag.dropMin = clamp(snap(drag.y - rect.top), 0, DAY_MIN - SNAP);
      guide.dataset.type = drag.type;
      showGuide(drag.dropMin, fmtTime(start + drag.dropMin * MIN));
    } else {
      drag.dropMin = null;
      guide.hidden = true;
    }
    drag.ghost.classList.toggle('is-over', over);
    return;
  }

  const delta = snap(drag.y - drag.y0 + (window.scrollY - drag.scroll0));
  guide.dataset.type = '';
  if (drag.kind === 'move') {
    drag.newTop = clamp(snap(drag.top) + delta, 0, DAY_MIN - SNAP);
    drag.el.style.top = `${drag.newTop}px`;
    showGuide(drag.newTop, fmtTime(start + drag.newTop * MIN));
  } else if (drag.edge === 'top') {
    const bottom = drag.top + drag.height;
    drag.newTop = clamp(snap(drag.top) + delta, 0, bottom - SNAP);
    drag.el.style.top = `${drag.newTop}px`;
    drag.el.style.height = `${bottom - drag.newTop}px`;
    showGuide(drag.newTop, `${fmtTime(start + drag.newTop * MIN)} · ${fmtDur((bottom - drag.newTop) * MIN)}`);
  } else {
    drag.newBottom = clamp(snap(drag.top + drag.height) + delta, drag.top + SNAP, DAY_MIN);
    drag.el.style.height = `${drag.newBottom - drag.top}px`;
    showGuide(drag.newBottom, `${fmtTime(start + drag.newBottom * MIN)} · ${fmtDur((drag.newBottom - drag.top) * MIN)}`);
  }
}

function autoScroll() {
  if (!drag?.active) return;
  const zone = 70;
  let dy = 0;
  if (drag.y < drag.topEdge + zone) {
    dy = -Math.min(18, Math.ceil((drag.topEdge + zone - drag.y) / 5));
  } else if (drag.y > drag.bottomEdge - zone && (drag.kind !== 'chip' || drag.leftTray)) {
    dy = Math.min(18, Math.ceil((drag.y - (drag.bottomEdge - zone)) / 5));
  }
  if (dy) {
    const before = window.scrollY;
    window.scrollBy(0, dy);
    if (window.scrollY !== before) update();
  }
  drag.raf = requestAnimationFrame(autoScroll);
}

function onUp(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  const d = drag;
  const info = timeline();
  const wasActive = d.active;
  cleanup();
  if (!wasActive || !info) return; // a plain tap: the click handler takes it from here
  suppressClickUntil = performance.now() + 350;

  const at = (min) => info.start + min * MIN;
  if (d.kind === 'chip') {
    if (d.dropMin != null) handlers.onCreate?.(d.chip, at(d.dropMin));
  } else if (d.kind === 'move') {
    const deltaMin = d.newTop - d.top;
    if (deltaMin) handlers.onMove?.(d.id, deltaMin * MIN);
    else handlers.onNoop?.();
  } else if (d.edge === 'top') {
    if (d.newTop !== d.top) handlers.onResize?.(d.id, { start: at(d.newTop) });
    else handlers.onNoop?.();
  } else if (d.newBottom !== d.top + d.height) {
    handlers.onResize?.(d.id, { end: at(d.newBottom) });
  } else {
    handlers.onNoop?.();
  }
}

function cancel() {
  if (!drag) return;
  const wasActive = drag.active;
  cleanup();
  if (wasActive) handlers.onNoop?.();
}

function cleanup() {
  if (!drag) return;
  clearTimeout(drag.timer);
  cancelAnimationFrame(drag.raf);
  drag.ghost?.remove();
  drag.el?.classList.remove('is-lifted');
  document.documentElement.classList.remove('is-dragging');
  const guide = document.querySelector('.tl-guide');
  if (guide) guide.hidden = true;
  drag = null;
}
