/** Goes through the old tasks and suggests a place for each, or to let it go. Nothing changes until the owner agrees. */
import type { Data } from '@/data';
import { NoAnswer } from './ask';
import type { Tidied } from './assist';
import { assist, shelvesOf } from './assistant';
import { addDays, dayKey } from './dates';
import { db } from './db';
import { pastOf } from './filing';
import { ownNotes } from './keywords';
import { describe, named } from './lookups';
import { type Change, commit } from './store';
import { closing, movingToList } from './tasks';
import { twinsOf } from './twins';
import type { Task } from './types';
import { isWaiting } from './waiting';

/** So many days without a date make a task an old one. */
const OLD = 60;
const [BATCH, MOST] = [15, 60];
export const TIDIED = 'sd-tidied';
/** When a task outside the Inbox was last gone through, so that it is not brought up again at once. */
function seenOnes(): Record<string, string> {
  try {
    return (JSON.parse(localStorage.getItem(TIDIED) ?? '') as Record<string, string>) ?? {};
  } catch {
    return {};
  }
}
/** What is worth going through, the oldest first: the Inbox, and tasks elsewhere that have waited long without a date. */
export function oldTasks({ tasks, today, look }: Pick<Data, 'tasks' | 'today' | 'look'>): Task[] {
  const before = addDays(today, -OLD);
  const seen = seenOnes();
  return tasks
    .filter((t) => {
      if (t.kind === 'note' || t.parent_id || t.pinned || isWaiting(t) || !t.title.trim()) return false;
      if (!t.list_id) return true;
      const long = !t.start_at && dayKey(new Date(t.created_at)) < before;
      return long && look.lists.get(t.list_id)?.kind !== 'note' && !((seen[t.id] ?? '') > before);
    })
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .slice(0, MOST);
}

export type Tidy = {
  task: Task;
  do: Tidied['tasks'][number]['do'];
  /** The new list; undefined when it stays in its own. */
  list?: string;
  /** Tags it gets besides its own. */
  tags: string[];
  why: string;
};
/** One suggestion for each task. When a part of them gets no answer, those are left out and `trouble` says why. */
export async function tidy(
  tasks: Task[],
  data: Data,
  signal?: AbortSignal,
  onSome?: (n: number) => void,
): Promise<{ all: Tidy[]; trouble: NoAnswer['trouble'] | null }> {
  const shelves = shelvesOf(data);
  const old = new Set(tasks.map((t) => t.id));
  const done = await db.rows('tasks').where('status').equals(2).toArray();
  const known = [...data.tasks.filter((t) => !old.has(t.id)), ...done];
  /** Of two that say the same, only the later one is pointed out: otherwise both could go. */
  const first = (t: Task) =>
    twinsOf(t.title, data.tasks, t.id).find(
      (x) => x.created_at < t.created_at || (x.created_at === t.created_at && x.id < t.id),
    );
  const some = async (part: Task[]): Promise<Tidy[]> => {
    const said = await assist<Tidied>(
      {
        ...{ kind: 'tidy', today: named(data.today), lists: shelves.lists, tags: shelves.tags },
        past: pastOf(
          part.map((t) => t.title),
          known,
          shelves,
        ),
        tasks: part.map((t, i) => {
          const { when, postponed } = describe(t, data, () => '');
          const like = first(t)?.title;
          return {
            ...{ task: `t${i + 1}`, title: t.title, notes: ownNotes(t.content).slice(0, 300) || undefined },
            ...{ list: shelves.listName(t.list_id), tags: shelves.tagNames(t.tag_ids) },
            ...{ added: named(dayKey(new Date(t.created_at))), when, postponed, like },
          };
        }),
      },
      signal,
    );
    onSome?.(part.length);
    return part.map((task, i): Tidy => {
      const x = said?.tasks?.find((s) => s.task === `t${i + 1}`);
      const why = typeof x?.why === 'string' ? x.why.trim() : '';
      const list = shelves.listFor(x?.list);
      const tags = (Array.isArray(x?.tags) ? x.tags : [])
        .flatMap((g) => shelves.tagFor(g) ?? [])
        .filter((id, n, all) => !task.tag_ids.includes(id) && all.indexOf(id) === n)
        .slice(0, 3);
      const elsewhere = list && list !== task.list_id ? list : undefined;
      // One that comes back again and again is in use, so it is not dropped here.
      if (x?.do === 'drop' && !task.repeat_rule) return { task, do: 'drop', tags: [], why };
      if (x?.do === 'file' && (elsewhere || tags.length))
        return { task, do: 'file', list: elsewhere, tags, why };
      return { task, do: 'keep', tags: [], why: '' };
    });
  };
  const parts = Array.from({ length: Math.ceil(tasks.length / BATCH) }, (_, i) =>
    tasks.slice(i * BATCH, (i + 1) * BATCH),
  );
  const answers = await Promise.allSettled(parts.map(some));
  if (signal?.aborted) throw new NoAnswer('stopped');
  const all = answers.flatMap((a) => (a.status === 'fulfilled' ? a.value : []));
  const failed = answers.find((a) => a.status === 'rejected')?.reason as unknown;
  if (failed && !(failed instanceof NoAnswer)) console.error(failed);
  const trouble = failed ? (failed instanceof NoAnswer ? failed.trouble : 'failed') : null;
  if (trouble && !all.length) throw new NoAnswer(trouble);
  return { all, trouble };
}

/** Does what was agreed to as one change, so that one undo takes all of it back. Returns how many tasks it changed. */
export async function applyTidy(chosen: Tidy[], gone: Task[], data: Data): Promise<number> {
  const open = chosen.flatMap((x) => {
    const task = data.taskById.get(x.task.id);
    return task && x.do !== 'keep' ? [{ ...x, task }] : [];
  });
  const changes: Change[] = [];
  for (const { task, do: deed, list, tags } of open) {
    if (deed !== 'file') continue;
    if (list) changes.push(...(await movingToList([task], list)));
    if (tags.length)
      changes.push({
        ...{ table: 'tasks', id: task.id },
        patch: { tag_ids: [...new Set([...task.tag_ids, ...tags])] },
      });
  }
  const drops = open.filter((x) => x.do === 'drop').map((x) => x.task);
  changes.push(...(await closing(drops, -1)));
  await commit('Tidied up', changes);
  const seen = Object.entries(seenOnes()).filter(([id]) => data.taskById.has(id));
  const now = gone.filter((t) => t.list_id).map((t) => [t.id, data.today] as const);
  localStorage.setItem(TIDIED, JSON.stringify(Object.fromEntries([...seen, ...now])));
  return open.length;
}
