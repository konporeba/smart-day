import { addDays, dayKey, hasDuration, moveToDay, startDay } from './dates';
import { build, db, newId } from './db';
import { advance } from './recurrence';
import { type Change, commit } from './store';
import type { Task } from './types';

const T = (id: string, patch: Partial<Task>): Change => ({ table: 'tasks', id, patch });
const event = (task_id: string, action: string, detail: Record<string, unknown> = {}): Change => {
  const row = build('task_events', { task_id, action, detail });
  return { table: 'task_events', id: row.id, patch: row };
};
export async function descendants(id: string): Promise<Task[]> {
  const out: Task[] = [];
  const seen = new Set([id]);
  for (let level = [id]; level.length;) {
    const kids = (await db.rows('tasks').where('parent_id').anyOf(level).toArray()).filter(
      (t) => !t.deleted_at && !seen.has(t.id),
    );
    kids.forEach((k) => seen.add(k.id));
    out.push(...kids);
    level = kids.map((k) => k.id);
  }
  return out;
}

/** Closes tasks (2 done, -1 won't do). A repeating task leaves a finished copy behind and moves on. */
export async function close(tasks: Task[], status: 2 | -1 = 2, now = new Date()) {
  const at = now.toISOString();
  const changes: Change[] = [];
  const done = new Set<string>();
  for (const t of tasks) {
    if (done.has(t.id)) continue;
    const next = advance(t, now);
    const kids = (await descendants(t.id)).filter((k) => k.status === 0);
    if (next) {
      const copy = build('tasks', {
        ...t,
        id: newId(),
        status,
        completed_at: at,
        repeat_rule: null,
        reminders: [],
        progress: status === 2 ? 100 : t.progress,
      });
      changes.push(T(copy.id, copy), T(t.id, next));
    } else {
      changes.push(T(t.id, { status, completed_at: at, ...(status === 2 && { progress: 100 }) }));
      for (const k of kids) {
        done.add(k.id);
        changes.push(T(k.id, { status, completed_at: at }));
      }
    }
    changes.push(event(t.id, status === 2 ? 'completed' : 'wont_do'));
    done.add(t.id);
  }
  await commit(status === 2 ? 'Completed' : "Marked as won't do", changes);
}
export const reopen = (t: Task) =>
  commit('Reopened', [T(t.id, { status: 0, completed_at: null, progress: 0 }), event(t.id, 'reopened')]);

export async function setDay(tasks: Task[], day: string | null) {
  await commit(
    day ? 'Date changed' : 'Date cleared',
    tasks.flatMap((t) => [
      T(
        t.id,
        day
          ? moveToDay(t, day)
          : { start_at: null, due_at: null, all_day: true, reminders: [], repeat_rule: null },
      ),
      event(t.id, 'date', { from: startDay(t), to: day }),
    ]),
  );
}
export const postpone = (tasks: Task[], now = new Date()) => setDay(tasks, dayKey(now));
export const setMany = (tasks: Task[], patch: Partial<Task>, label = 'Changed') =>
  commit(
    label,
    tasks.map((t) => T(t.id, patch)),
  );

/** Moves tasks to a list together with everything under them; section and parent no longer apply. */
export async function moveToList(tasks: Task[], list_id: string | null, section_id: string | null = null) {
  const moving = new Set(tasks.map((t) => t.id));
  const changes: Change[] = [];
  for (const t of tasks) {
    changes.push(
      T(t.id, { list_id, section_id, ...(t.parent_id && !moving.has(t.parent_id) && { parent_id: null }) }),
      event(t.id, 'moved', { to: list_id }),
    );
    for (const k of await descendants(t.id))
      if (!moving.has(k.id)) changes.push(T(k.id, { list_id, section_id }));
  }
  await commit('Moved', changes);
}
export async function trash(tasks: Task[]) {
  const deleted_at = new Date().toISOString();
  const ids = new Set(tasks.map((t) => t.id));
  for (const t of tasks) for (const k of await descendants(t.id)) ids.add(k.id);
  await commit(
    ids.size === 1 ? 'Moved to Trash' : `${ids.size} tasks moved to Trash`,
    [...ids].map((id) => T(id, { deleted_at })),
  );
}
export async function duplicate(t: Task): Promise<string> {
  const ids = new Map([[t.id, newId()]]);
  const kids = (await descendants(t.id)).filter((k) => k.status === 0);
  for (const k of kids) ids.set(k.id, newId());
  const rows = [t, ...kids].map((x) =>
    build('tasks', {
      ...x,
      id: ids.get(x.id)!,
      created_at: new Date().toISOString(),
      status: 0,
      completed_at: null,
      parent_id: x.parent_id ? (ids.get(x.parent_id) ?? x.parent_id) : null,
      sort_order: x.id === t.id ? x.sort_order + 0.5 : x.sort_order,
      items: x.items.map((i) => ({ ...i, id: newId() })),
    }),
  );
  await commit(
    'Duplicated',
    rows.map((r) => T(r.id, r)),
  );
  return ids.get(t.id)!;
}
/** Makes a task a subtask, refusing loops, notes and more than five levels. */
export async function setParent(t: Task, parent: Task | null): Promise<string | null> {
  if (!parent) {
    await commit('Moved out', [T(t.id, { parent_id: null })]);
    return null;
  }
  if (t.kind === 'note' || parent.kind === 'note') return 'Notes cannot hold or be subtasks.';
  const under = await descendants(t.id);
  if (parent.id === t.id || under.some((k) => k.id === parent.id)) return 'A task cannot sit inside itself.';
  let depth = 1;
  for (let up: Task | undefined = parent; up?.parent_id && depth < 10; depth += 1)
    up = await db.rows('tasks').get(up.parent_id);
  if (depth >= 5) return 'Subtasks can go five levels deep.';
  await commit('Moved', [
    T(t.id, { parent_id: parent.id, list_id: parent.list_id, section_id: parent.section_id }),
    ...under.map((k) => T(k.id, { list_id: parent.list_id, section_id: parent.section_id })),
  ]);
  return null;
}
/** Text becomes one checklist line per row, and back again. */
export function convertKind(t: Task, kind: Task['kind']): Partial<Task> {
  if (kind === 'checklist' && t.kind !== 'checklist') {
    const lines = t.content
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    return {
      kind,
      content: '',
      items: lines.map((l) => ({
        id: newId(),
        title: l.replace(/^(?:[-*]\s*)?(?:\[[ xX]\]\s*)?/, ''),
        done: /^(?:[-*]\s*)?\[[xX]\]/.test(l),
      })),
    };
  }
  if (t.kind === 'checklist' && kind !== 'checklist')
    return {
      kind,
      items: [],
      content: [t.content, ...t.items.map((i) => `- [${i.done ? 'x' : ' '}] ${i.title}`)]
        .filter(Boolean)
        .join('\n'),
    };
  return { kind };
}
/** Skips this occurrence of a repeating task without marking it done. */
export async function skip(t: Task) {
  const day = startDay(t);
  const next = advance({ ...t, repeat_from: 'due' }, new Date());
  if (next) await commit('Skipped', [T(t.id, next), event(t.id, 'skipped', { day })]);
}
export const nextWeekDay = (today: string) => addDays(today, 7);
export const spansDays = (t: Task) => hasDuration(t) && startDay(t) !== null;
