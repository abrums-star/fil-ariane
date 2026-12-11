// Merging two copies of the family's data (two phones, or a phone and a backup).
// Rule: for each record, the most recently edited copy wins. Deletions are kept as
// tombstones (deletedAt) so that a delete on one phone is not undone by the other.

export function mergeEvents(a, b) {
  const map = new Map();
  for (const ev of [...a, ...b]) {
    const cur = map.get(ev.id);
    if (!cur || (ev.updatedAt ?? 0) > (cur.updatedAt ?? 0)) map.set(ev.id, ev);
  }
  return [...map.values()].sort((x, y) => x.start - y.start);
}

/** Shared settings (baby's name, day and night hours, parents): newest copy wins whole. */
export function mergeBaby(a, b) {
  if (!a) return b;
  if (!b) return a;
  return (b.updatedAt ?? 0) > (a.updatedAt ?? 0) ? b : a;
}

export function mergeDocs(a, b) {
  return { baby: mergeBaby(a.baby, b.baby), events: mergeEvents(a.events ?? [], b.events ?? []) };
}
