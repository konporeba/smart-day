/**
 * New tasks that Claude could not be asked about, such as without a connection. They are kept on this device and
 * asked about again, until there is an answer or it has been tried often enough.
 */
import type { NoAnswer } from './ask';
import { db } from './db';
import type { Open } from './filing';
import type { Task } from './types';

export const UNSORTED = 'sd-unsorted';
/** With the task as it was, to leave alone what the owner has changed since. */
type Waiting = Open & { was: Pick<Task, 'title' | 'list_id' | 'tag_ids'>; tries: number; after: number };
const MOST_TRIES = 5;
const PAUSE = 5 * 60_000;

function all(): Record<string, Waiting> {
  try {
    return (JSON.parse(localStorage.getItem(UNSORTED) ?? '') as Record<string, Waiting>) ?? {};
  } catch {
    return {};
  }
}
function keep(rows: Record<string, Waiting>) {
  if (Object.keys(rows).length) localStorage.setItem(UNSORTED, JSON.stringify(rows));
  else localStorage.removeItem(UNSORTED);
}
/** Those that are being asked about right now. */
const asking = new Set<string>();

/** Before Claude is asked, so that a page that closes in the meantime does not lose them. */
export async function askingAbout(wanted: Open[], now = Date.now()) {
  wanted.forEach((w) => asking.add(w.id));
  const tasks = await db.rows('tasks').bulkGet(wanted.map((w) => w.id));
  const rows = all();
  wanted.forEach((w, i) => {
    const t = tasks[i];
    if (!t) return;
    const tries = (rows[w.id]?.tries ?? 0) + 1;
    const { title, list_id, tag_ids } = t;
    rows[w.id] = { ...w, was: { title, list_id, tag_ids }, tries, after: now + PAUSE * tries };
  });
  keep(rows);
}
/** `left`: those without an answer, and why. The others are done. */
export function askedAbout(wanted: Open[], left: string[], why?: NoAnswer['trouble']) {
  const rows = all();
  for (const { id } of wanted) {
    asking.delete(id);
    const row = rows[id];
    if (!row) continue;
    if (!left.includes(id) || why === 'refused') delete rows[id];
    // Not being reached says nothing about the task, so it does not count.
    else if (why === 'offline') rows[id] = { ...row, tries: row.tries - 1, after: 0 };
  }
  keep(rows);
}
/** What can be asked about again now. */
export async function stillUnsorted(now = Date.now()): Promise<Open[]> {
  const rows = all();
  const ids = Object.keys(rows).filter((id) => !asking.has(id));
  if (!ids.length) return [];
  const tasks = await db.rows('tasks').bulkGet(ids);
  // Read again: an answer may have come in the meantime.
  const fresh = all();
  const out: Open[] = [];
  ids.forEach((id, i) => {
    const [t, row] = [tasks[i], fresh[id]];
    if (!row || asking.has(id)) return;
    if (!t || t.deleted_at || t.status !== 0 || t.kind === 'note' || row.tries >= MOST_TRIES)
      return void delete fresh[id];
    if (row.after > now) return;
    out.push({
      id,
      list: row.list && !t.parent_id && t.list_id === row.was.list_id,
      tags: row.tags && t.tag_ids.join() === row.was.tag_ids.join(),
      ...((row.titled || t.title !== row.was.title) && { titled: true }),
    });
  });
  keep(fresh);
  return out;
}
