/** How long tasks probably take, for those that do not say so. Each is guessed once, and kept on this device. */
import type { Data } from '@/data';
import { db } from './db';
import { displayName } from './list-icons';
import { groundOf } from './offers';
import type { Example, Guessed } from './planning';
import { LENGTHS } from './planning';
import { helpWith } from './requests';
import type { Task } from './types';
import { fold } from './views';
import { lengthOf, spanOf } from './when';

export const GUESSES = 'sd-lengths';
/** With the title it was guessed from; 0 minutes when that did not tell. */
type Kept = Record<string, { title: string; minutes: number }>;
const MOST = 40;
const EXAMPLES = 40;

export function keptGuesses(): Kept {
  try {
    return (JSON.parse(localStorage.getItem(GUESSES) ?? '') as Kept) ?? {};
  } catch {
    return {};
  }
}
export const missing = (kept: Kept, tasks: Task[]) =>
  tasks.filter((t) => t.title.trim() && kept[t.id]?.title !== t.title);
export const usable = (kept: Kept, tasks: Task[]) =>
  new Map(
    tasks.flatMap((t) => {
      const g = kept[t.id];
      return g?.title === t.title && g.minutes ? [[t.id, g.minutes] as const] : [];
    }),
  );

/** The owner's own lengths, the latest first, each title once. */
export function examplesOf(tasks: Task[], data: Pick<Data, 'look' | 'prefs' | 'now' | 'tasks'>): Example[] {
  const { areaOf } = groundOf(data);
  const out = new Map<string, Example>();
  for (const t of [...tasks].sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? ''))) {
    if (out.size >= EXAMPLES) break;
    const s = spanOf(t);
    const length = (s?.clock && lengthOf(s)) || t.estimate_minutes || 0;
    const key = fold(displayName(t.title));
    if (!key || out.has(key) || t.kind === 'note' || t.deleted_at || length < 5 || length > 720) continue;
    if (areaOf(t) !== 'meeting') out.set(key, { title: t.title, list: listName(t, data), minutes: length });
  }
  return [...out.values()];
}
const listName = (t: Task, { look }: Pick<Data, 'look'>) => {
  const list = look.lists.get(t.list_id ?? '');
  return list ? displayName(list.name) : 'Inbox';
};

/** Has the lengths of these tasks guessed, and keeps them. */
export async function guess(tasks: Task[], data: Data): Promise<Kept> {
  const some = tasks.slice(0, MOST);
  const done = await db.rows('tasks').where('status').equals(2).toArray();
  const { lengths } = await helpWith<Guessed>({
    kind: 'lengths',
    tasks: some.map((t, i) => ({
      ...{ task: `t${i + 1}`, title: t.title, list: listName(t, data) },
      ...(t.items.length && { checklist: t.items.length }),
    })),
    examples: examplesOf([...data.tasks, ...done], data),
  });
  const now = keptGuesses();
  // Only for tasks that are still open: the rest would pile up here.
  const kept: Kept = Object.fromEntries(Object.entries(now).filter(([id]) => data.taskById.has(id)));
  some.forEach((t, i) => {
    const said = lengths?.find((l) => l.task === `t${i + 1}`)?.minutes ?? 0;
    kept[t.id] = { title: t.title, minutes: LENGTHS.includes(said) ? said : 0 };
  });
  localStorage.setItem(GUESSES, JSON.stringify(kept));
  return kept;
}
