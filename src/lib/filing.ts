/**
 * Polishes a new task just after it was added: a clear title, a better description, key words, its list and its tags.
 * It learns from the owner's own tasks.
 */
import type { Data } from '@/data';
import { NoAnswer } from './ask';
import type { Filed, Past } from './assist';
import { assist, LONG, type Shelves, shelvesOf, worded } from './assistant';
import { db } from './db';
import { ownNotes } from './keywords';
import { displayName } from './list-icons';
import { type Change, commit, lastStep, type Step } from './store';
import { movingToList } from './tasks';
import { likeness, wordsOf } from './twins';
import type { Task } from './types';
import { fold } from './views';

/** What nobody has chosen for a new task: neither by hand nor in words, nor by adding it to a certain list. */
export type Open = {
  id: string;
  list: boolean;
  tags: boolean;
  /** Its title is as it should be; only the description is new. */
  titled?: boolean;
};
export function openOf(t: Task, listed: boolean, { defaultTags }: Pick<Data['prefs'], 'defaultTags'>) {
  if (t.kind === 'note' || !t.title.trim()) return null;
  const tags = t.tag_ids.every((id) => defaultTags.includes(id));
  // A subtask is always in the list of its task.
  return { id: t.id, list: !listed && !t.parent_id, tags } satisfies Open;
}
/** A title to compare by: the emoji before it says nothing new. */
const keyOf = (title: string) => fold(displayName(title));

const [SIMILAR, EACH, MOST] = [24, 3, 60];
const newest = (a: Task, b: Task) => b.created_at.localeCompare(a.created_at);
/**
 * Tasks that were put away before, each title once as it was last: the alike ones, then the latest of every tag and
 * list. Those with tags come first, since the others tell nothing about them.
 */
export function pastOf(titles: string[], tasks: Task[], shelves: Shelves): Past[] {
  const seen = new Set<string>();
  /** The tags a title had last. It may have been added without them since. */
  const tagged = new Map<string, string[]>();
  const all = [...tasks].sort(newest).filter((t) => {
    const key = keyOf(t.title);
    if (!key || t.kind === 'note' || t.deleted_at) return false;
    const tags = shelves.tagNames(t.tag_ids);
    if (tags.length && !tagged.has(key)) tagged.set(key, tags);
    if (seen.has(key) || (!shelves.listName(t.list_id) && !tags.length)) return false;
    return seen.add(key);
  });
  const tagsOf = (t: Task) => tagged.get(keyOf(t.title)) ?? [];
  const wanted = titles.map(wordsOf);
  const alike = all
    .map((t) => ({ t, like: Math.max(0, ...wanted.map((w) => likeness(w, wordsOf(t.title)))) }))
    .filter((x) => x.like > 0)
    .map((x) => ({ ...x, like: x.like + (tagsOf(x.t).length ? 0.2 : 0) }))
    .sort((a, b) => b.like - a.like)
    .slice(0, SIMILAR)
    .map((x) => x.t);
  const chosen = new Set(alike);
  const count = new Map<string | null, number>();
  const latest = (placesOf: (t: Task) => (string | null)[]) => {
    for (const t of all) {
      if (chosen.size >= MOST) break;
      const few = placesOf(t).filter((x) => (count.get(x) ?? 0) < EACH);
      if (chosen.has(t) || !few.length) continue;
      few.forEach((x) => count.set(x, (count.get(x) ?? 0) + 1));
      chosen.add(t);
    }
  };
  latest(tagsOf);
  latest((t) => [t.list_id]);
  return [...chosen].map((t) => {
    const tags = tagsOf(t);
    return { title: t.title, list: shelves.listName(t.list_id), ...(tags.length && { tags }) };
  });
}
type Choice = { list: string | null; tags: string[] };
/** Where the very same title went before, when that was the same place each time. */
export function sameAsBefore(title: string, tasks: Task[], shelves: Shelves): Choice | null {
  const key = keyOf(title);
  const [last, ...more] = tasks
    .filter((t) => keyOf(t.title) === key && t.kind !== 'note' && !t.deleted_at)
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
  !ownNotes(t.content).trim() &&
  !t.items.length &&
  !t.repeat_rule &&
  !!t.title.trim() &&
  (ones[t.id] === t.title || (!t.start_at && wordsOf(t.title).length === 1));

// --- Polishing them ------------------------------------------------------------------------------
/** After this long, a task that changes by itself would only surprise. */
const PATIENCE = 20_000;
/** Writing takes longer than choosing a list. */
const WORDING = 60_000;
const [BATCH, MANY] = [10, 50];

/** The tasks that Claude works on right now. */
let busy: ReadonlySet<string> = new Set();
const watchers = new Set<() => void>();
export const onPolishing = (fn: () => void) => {
  watchers.add(fn);
  return () => {
    watchers.delete(fn);
  };
};
export const polishing = () => busy;
const setBusy = (ids: string[], on: boolean) => {
  busy = new Set(on ? [...busy, ...ids] : [...busy].filter((id) => !ids.includes(id)));
  watchers.forEach((fn) => fn());
};
/** New tasks that are still open. A description must not change under the owner's hands, so it waits until they leave. */
const held = new Map<string, Promise<void>>();
/** Until what was typed last is stored. */
export const SETTLE = 300;
export function holdNotes(id: string): () => void {
  let free = () => {};
  const left = new Promise<void>((done) => (free = done));
  held.set(id, left);
  return () =>
    void setTimeout(() => {
      if (held.get(id) === left) held.delete(id);
      free();
    }, SETTLE);
}

/** `placed`: those whose list was chosen, also when they were in it already. */
export type Put = { step: Step; tasks: Task[]; placed: string[] };
type Said = Choice & { patch: Pick<Partial<Task>, 'title' | 'content'> };
/**
 * Chooses lists and tags for tasks that were just added, words them better, and saves it as one step. When it cannot,
 * the task stays as it is and `onTrouble` hears why, and for which. What the owner has changed in the meantime is left alone.
 */
export async function polish(
  wanted: Open[],
  data: Data,
  onTrouble?: (why: NoAnswer['trouble'], left: string[]) => void,
): Promise<Put | null> {
  const { autoFile, autoWord } = data.prefs;
  // Without the choice of a place, none of the owner's lists, tags and earlier titles are sent.
  const shelves = shelvesOf(autoFile ? data : { lists: [], tags: [] });
  const want = wanted
    .map((w) => ({ ...w, list: w.list && !!shelves.lists.length, tags: w.tags && !!shelves.tags.length }))
    .filter((w) => autoWord || w.list || w.tags);
  if (!want.length) return null;
  const table = db.rows('tasks');
  const fresh = new Map(want.map((w) => [w.id, w]));
  const before = new Map(
    (await table.bulkGet([...fresh.keys()])).flatMap((t) => (t && !t.deleted_at ? [[t.id, t] as const] : [])),
  );
  const past = autoFile
    ? [...data.tasks, ...(await table.where('status').equals(2).toArray())].filter((t) => !fresh.has(t.id))
    : [];
  /** What a subtask is a step of. Its own title often says little without it. */
  const above = new Map(
    (await table.bulkGet([...before.values()].flatMap((t) => t.parent_id ?? []))).flatMap((p) =>
      p?.title.trim() ? [[p.id, p.title] as const] : [],
    ),
  );
  const choices = new Map<string, Said>();
  const known = new Map<string, Choice>();
  for (const t of before.values()) {
    const same = sameAsBefore(t.title, past, shelves);
    if (same) known.set(t.id, same);
    // It counts until Claude has chosen, and where Claude has nothing to say.
    if (same) choices.set(t.id, { ...same, patch: {} });
  }
  const clear = (t: Task) => {
    const same = known.get(t.id);
    return !!same && (same.tags.length > 0 || !fresh.get(t.id)!.tags);
  };
  const left = [...before.values()].filter((t) => autoWord || !clear(t)).slice(0, MANY);
  const some = async (part: Task[]) => {
    const { tasks } = await assist<Filed>(
      {
        ...{ kind: 'file', lists: shelves.lists, tags: shelves.tags },
        ...(autoWord && { word: true as const }),
        past: pastOf(
          part.map((t) => t.title),
          past,
          shelves,
        ),
        tasks: part.map((t, i) => {
          const notes = ownNotes(t.content).slice(0, autoWord ? LONG : 300);
          const under = above.get(t.parent_id ?? '');
          return {
            ...{ task: `t${i + 1}`, title: t.title },
            ...(under && { under }),
            ...(notes && { notes }),
          };
        }),
      },
      AbortSignal.timeout(autoWord ? WORDING : PATIENCE),
    );
    const unclear: Record<string, string> = {};
    part.forEach((t, i) => {
      const said = tasks?.find((x) => x.task === `t${i + 1}`);
      if (!said) return;
      const patch = autoWord ? worded(t, said) : {};
      if (fresh.get(t.id)!.titled) delete patch.title;
      if (said.vague === true) unclear[t.id] = patch.title ?? t.title;
      const tags = Array.isArray(said.tags) ? said.tags.flatMap((x) => shelves.tagFor(x) ?? []) : [];
      const same = known.get(t.id);
      choices.set(t.id, {
        list: shelves.listFor(said.list) ?? same?.list ?? null,
        tags: tags.length ? tags.slice(0, 3) : (same?.tags ?? []),
        patch,
      });
    });
    noteVague(unclear);
  };
  const ids = left.map((t) => t.id);
  if (left.length) {
    setBusy(ids, true);
    const size = autoWord ? BATCH : MANY;
    const parts = Array.from({ length: Math.ceil(left.length / size) }, (_, i) =>
      left.slice(i * size, (i + 1) * size),
    );
    const answers = await Promise.allSettled(parts.map(some));
    setBusy(ids, false);
    // What is known from before still counts.
    const failed = answers.find((a) => a.status === 'rejected')?.reason as unknown;
    const without = parts.flatMap((part, i) =>
      answers[i]!.status === 'rejected' ? part.map((t) => t.id) : [],
    );
    if (failed) onTrouble?.(failed instanceof NoAnswer ? failed.trouble : 'failed', without);
  }
  const changes: Change[] = [];
  const done: Task[] = [];
  const placed: string[] = [];
  const later: (() => void)[] = [];
  for (const w of want) {
    const [was, choice] = [before.get(w.id), choices.get(w.id)];
    const now = was && (await table.get(w.id));
    if (!choice || !now || now.deleted_at || now.status !== 0) continue;
    const free = w.list && !now.parent_id && now.list_id === was.list_id;
    const list = free && choice.list !== now.list_id ? choice.list : null;
    const same = now.tag_ids.join() === was.tag_ids.join();
    const tag_ids = w.tags && same ? [...new Set([...now.tag_ids, ...choice.tags])] : now.tag_ids;
    const more = tag_ids.length > now.tag_ids.length;
    const { title, content } = choice.patch;
    const open = held.get(w.id);
    if (list) changes.push(...(await movingToList([now], list)));
    const orders = data.tasks.filter((t) => t.list_id === list).map((t) => t.sort_order);
    const sort_order =
      data.prefs.addTo === 'top' ? Math.min(0, ...orders) - 1024 : Math.max(0, ...orders) + 1024;
    const patch: Partial<Task> = {
      ...(title && now.title === was.title && { title }),
      ...(content !== undefined && !open && now.content === was.content && { content }),
      ...(more && { tag_ids }),
      ...(list && { sort_order }),
    };
    if (autoWord && (open || now.content !== was.content)) {
      const { sort_order: _, ...rest } = patch;
      const put = { ...rest, ...(list && { list_id: list }) };
      later.push(
        () => void (open ?? Promise.resolve()).then(() => describeLater(was, put, content, w, data)),
      );
    }
    if (!Object.keys(patch).length) continue;
    if (w.list && choice.list) placed.push(now.id);
    changes.push({ table: 'tasks', id: now.id, patch });
    done.push({ ...now, ...patch, ...(list && { list_id: list }) });
  }
  if (done.length) await commit('Polished by Claude', changes);
  const step = lastStep();
  later.forEach((f) => f());
  return done.length ? { step: step!, tasks: done, placed } : null;
}
/** When a new task is left: its key words, or another look at a description that was written in the meantime. */
async function describeLater(
  was: Task,
  put: Partial<Task>,
  content: string | undefined,
  w: Open,
  data: Data,
) {
  const now = await db.rows('tasks').get(was.id);
  if (!now || now.deleted_at || now.status !== 0) return;
  // The owner took the rest back, so they do not want this either.
  const keys = Object.keys(put) as (keyof Task)[];
  if (keys.length && keys.every((k) => String(now[k]) === String(was[k]))) return;
  if (now.content === was.content) {
    if (content !== undefined)
      await commit('Polished by Claude', [{ table: 'tasks', id: now.id, patch: { content } }]);
  } else if (!w.titled && ownNotes(now.content).trim())
    await polish([{ id: now.id, list: false, tags: false, titled: true }], data);
}
