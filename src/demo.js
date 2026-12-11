// Sample data for the demo mode (open the app with ?demo). Never touches real data.

import { MIN, HOUR, cycleKeyOf, cycleStart, shiftKey } from './time.js';

const FOODS = ['Carotte', 'Courgette', 'Patate douce', 'Poire', 'Pomme', 'Haricot vert', 'Banane', 'Potimarron', 'Brocoli', 'Avocat'];
const REACTIONS = ['love', 'love', 'ok', 'love', 'no', 'ok', 'love'];

export function seedDemo(baby, now) {
  let seed = 7;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const jitter = (minutes) => Math.round((rand() - 0.5) * 2 * minutes / 5) * 5 * MIN;

  const events = [];
  let n = 0;
  const parents = baby.parents;
  const push = (type, start, end, extra = {}) => {
    if (start > now) return;
    const by = parents[Math.floor(rand() * parents.length)];
    const ev = { id: `demo-${++n}`, type, start, by, updatedAt: start, ...extra };
    if (type === 'sleep' || type === 'feed') ev.end = end > now ? null : end;
    events.push(ev);
  };

  const todayKey = cycleKeyOf(now, baby.dayStart);
  let foodIndex = 0;
  for (let back = 9; back >= 0; back--) {
    const day = cycleStart(shiftKey(todayKey, -back), baby.dayStart);
    const at = (h, m = 0) => day + (h - 7) * HOUR + m * MIN;
    let side = back % 2 ? 'left' : 'right';
    const feed = (h, m, len = 15) => {
      const s = at(h, m) + jitter(15);
      push('feed', s, s + len * MIN, { side });
      side = side === 'left' ? 'right' : 'left';
    };

    feed(7, 15, 20);
    let s = at(9, 20) + jitter(20);
    push('sleep', s, s + (55 + Math.round(rand() * 6) * 5) * MIN);
    feed(10, 50);

    const known = FOODS.slice(0, Math.max(1, foodIndex));
    const lunch = [known[Math.floor(rand() * known.length)]];
    if (back % 2 === 1 && foodIndex < FOODS.length) lunch.push(FOODS[foodIndex++]);
    else if (foodIndex === 0) foodIndex = 1;
    push('meal', at(11, 50) + jitter(10), null, {
      foods: [...new Set(lunch)],
      reaction: REACTIONS[(back + foodIndex) % REACTIONS.length],
      alert: back === 3,
    });

    s = at(13, 5) + jitter(15);
    push('sleep', s, s + (95 + Math.round(rand() * 8) * 5) * MIN);
    feed(15, 30);
    if (rand() > 0.3) {
      s = at(17, 0) + jitter(10);
      push('sleep', s, s + (25 + Math.round(rand() * 3) * 5) * MIN);
    }
    push('meal', at(18, 10) + jitter(10), null, {
      foods: [known[Math.floor(rand() * known.length)]],
      reaction: REACTIONS[(back * 3 + 1) % REACTIONS.length],
    });
    feed(19, 5, 20);

    const bed = at(19, 40) + jitter(15);
    push('sleep', bed, at(30, 45) + jitter(15));
    const wakes = back === 4 ? 3 : back % 3 === 0 ? 1 : 2;
    if (wakes >= 2) feed(23, 20);
    feed(27, 0);
    if (wakes >= 3) push('wake', at(29, 10) + jitter(10), null);
  }
  return events;
}
