/** Puts a new task into its list and gives it its tags, just after it was added. It learns from the owner's own tasks. */
import type { Data } from '@/data';
import type { Filed, Past } from './assist';
import { assist, type Shelves, shelvesOf } from './assistant';
import { db } from './db';
import { type Change, commit, lastStep, type Step } from './store';
import { movingToList } from './tasks';
import { likeness, wordsOf } from './twins';
import type { Task } from './types';
import { fold } from './views';

/** What nobody has chosen for a new task: neither by hand nor in words, nor by adding it to a certain list. */
export type Open = { id: string; list: boolean; tags: boolean };
export function openOf(t: Task, listed: boolean, { defaultTags }: Pick<Data['prefs'], 'defaultTags'>) {
  if (t.kind === 'note' || t.parent_id || !t.title.trim()) return null;
  const tags = t.tag_ids.every((id) => defaultTags.includes(id));
  return listed && !tags ? null : ({ id: t.id, list: !listed, tags } satisfies Open);
}

const [SIMILAR, EACH, MOST] = [25, 4, 60];
const newest = (a: Task, b: Task) => b.created_at.localeCompare(a.created_at);
/** Tasks that were put away before, each title once as it was last: the alike ones, then the latest of every list. */
export function pastOf(titles: string[], tasks: Task[], shelves: Shelves): Past[] {
  const seen = new Set<string>();
  const all = [...tasks].sort(newest).filter((t) => {
    const key = fold(t.title.trim());
    if (!key || seen.has(key) || t.kind === 'note' || t.deleted_at) return false;
    if (!shelves.listName(t.list_id) && !shelves.tagNames(t.tag_ids).length) return false;
    return seen.add(key);
  });
  const wanted = titles.map(wordsOf);
  const alike = all
    .map((t) => ({ t, like: Math.max(0, ...wanted.map((w) => likeness(w, wordsOf(t.title)))) }))
    .filter((x) => x.like > 0)
    .sort((a, b) => b.like - a.like)
    .slice(0, SIMILAR)
    .map((x) => x.t);
  const chosen = new Set(alike);
  const count = new Map<string | null, number>();
  for (const t of all) {
    if (chosen.size >= MOST) break;
    const n = count.get(t.list_id) ?? 0;
    if (chosen.has(t) || n >= EACH) continue;
    count.set(t.list_id, n + 1);
    chosen.add(t);
  }
  return [...chosen].map((t) => ({
    ...{ title: t.title, list: shelves.listName(t.list_id), tags: shelves.tagNames(t.tag_ids) },
  }));
}
type Choice = { list: string | null; tags: string[] };
/** Where the very same title went before, when that was the same place each time. This needs no one to ask. */
export function sameAsBefore(title: string, tasks: Task[], shelves: Shelves): Choice | null {
  const key = fold(title.trim());
  const [last, ...more] = tasks
    .filter((t) => fold(t.title.trim()) === key && t.kind !== 'note' && !t.deleted_at)
    .sort(newest)
    .slice(0, 3);
  if (!last || !shelves.listName(last.list_id) || more.some((t) => t.list_id !== last.list_id)) return null;
  return { list: last.list_id, tags: last.tag_ids.filter((id) => shelves.tagNames([id]).length) };
}

// --- Titles that say too little ------------------------------------------------------------------
export const VAGUE = 'sd-vague';
let vague: Record<string, string> | null = null;
const listeners = new Set<() => void>();
export const onVague = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
/** Titles that did not say what to do, by task. Kept on this device. */
export function vagueOnes(): Record<string, string> {
  if (vague) return vague;
  try {
    vague = (JSON.parse(localStorage.getItem(VAGUE) ?? '') as Record<string, string>) ?? {};
  } catch {
    vague = {};
  }
  return vague;
}
function noteVague(titles: Record<string, string>) {
  if (!Object.keys(titles).length) return;
  vague = Object.fromEntries(Object.entries({ ...vagueOnes(), ...titles }).slice(-100));
  localStorage.setItem(VAGUE, JSON.stringify(vague));
  listeners.forEach((fn) => fn());
}
/** Whether a task could do with a clearer title: nothing explains it, and it is a bare word or was found unclear. */
export const isVague = (t: Task, ones: Record<string, string>) =>
  t.kind === 'text' &&
  t.status === 0 &&
  !t.content.trim() &&
  !t.items.length &&
  !t.repeat_rule &&
  !!t.title.trim() &&
  (ones[t.id] === t.title || (!t.start_at && wordsOf(t.title).length === 1));

// --- Putting them away ---------------------------------------------------------------------------
/** After this long, a task that moves by itself would only surprise. */
const PATIENCE = 20_000;
export type Put = { step: Step; tasks: Task[] };
/**
 * Chooses lists and tags for tasks that were just added, and saves them as one step. Quiet when it cannot: the task
 * then stays where it is. What the owner has changed in the meantime is left alone.
 */
export async function fileNew(wanted: Open[], data: Data): Promise<Put | null> {
  const shelves = shelvesOf(data);
  const want = wanted.filter((w) => (w.list && shelves.lists.length) || (w.tags && shelves.tags.length));
  if (!data.prefs.autoFile || !want.length) return null;
  const table = db.rows('tasks');
  const fresh = new Set(want.map((w) => w.id));
  const before = new Map(
    (await table.bulkGet([...fresh])).flatMap((t) => (t && !t.deleted_at ? [[t.id, t] as const] : [])),
  );
  const past = [...data.tasks, ...(await table.where('status').equals(2).toArray())].filter(
    (t) => !fresh.has(t.id),
  );
  const choices = new Map<string, Choice>();
  for (const t of before.values()) {
    const same = sameAsBefore(t.title, past, shelves);
    if (same) choices.set(t.id, same);
  }
  const left = [...before.values()].filter((t) => !choices.has(t.id)).slice(0, 50);
  if (left.length)
    try {
      const { tasks } = await assist<Filed>(
        {
          ...{ kind: 'file', lists: shelves.lists, tags: shelves.tags },
          past: pastOf(
            left.map((t) => t.title),
            past,
            shelves,
          ),
          tasks: left.map((t, i) => ({
            ...{ task: `t${i + 1}`, title: t.title },
            ...(t.content && { notes: t.content.slice(0, 300) }),
          })),
        },
        AbortSignal.timeout(PATIENCE),
      );
      const unclear: Record<string, string> = {};
      left.forEach((t, i) => {
        const said = tasks?.find((x) => x.task === `t${i + 1}`);
        if (!said) return;
        if (said.vague === true) unclear[t.id] = t.title;
        const tags = Array.isArray(said.tags) ? said.tags.flatMap((x) => shelves.tagFor(x) ?? []) : [];
        choices.set(t.id, { list: shelves.listFor(said.list) ?? null, tags: tags.slice(0, 3) });
      });
      noteVague(unclear);
    } catch {
      // Nobody asked for this, so nobody has to read why it did not work. What is known from before still counts.
    }
  const changes: Change[] = [];
  const moved: Task[] = [];
  for (const w of want) {
    const [was, choice] = [before.get(w.id), choices.get(w.id)];
    const now = was && (await table.get(w.id));
    if (!choice || !now || now.deleted_at || now.status !== 0) continue;
    const list = w.list && now.list_id === was.list_id && choice.list !== now.list_id ? choice.list : null;
    const same = now.tag_ids.join() === was.tag_ids.join();
    const tag_ids = w.tags && same ? [...new Set([...now.tag_ids, ...choice.tags])] : now.tag_ids;
    const more = tag_ids.length > now.tag_ids.length;
    if (list) changes.push(...(await movingToList([now], list)));
    if (!list && !more) continue;
    const orders = data.tasks.filter((t) => t.list_id === list).map((t) => t.sort_order);
    const sort_order =
      data.prefs.addTo === 'top' ? Math.min(0, ...orders) - 1024 : Math.max(0, ...orders) + 1024;
    const patch = { ...(more && { tag_ids }), ...(list && { sort_order }) };
    changes.push({ table: 'tasks', id: now.id, patch });
    moved.push({ ...now, ...patch, ...(list && { list_id: list }) });
  }
  if (!moved.length) return null;
  await commit('List and tags chosen', changes);
  return { step: lastStep()!, tasks: moved };
}
