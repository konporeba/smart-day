import { addDays, dayKey, hasDuration, lastDay, moveToDay, startDay } from './dates';
import { build, db, newId } from './db';
import { putOffNudge, putOffs } from './postpone';
import { type Action, focusTitle } from './planner';
import { advance } from './recurrence';
import { type Change, commit } from './store';
import type { Task } from './types';
import { datesOf, type Span } from './when';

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

/** What closing tasks takes (2 done, -1 won't do). A repeating task leaves a finished copy behind and moves on. */
export async function closing(tasks: Task[], status: 2 | -1 = 2, now = new Date()): Promise<Change[]> {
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
    changes.push(
      event(t.id, status === 2 ? 'completed' : 'wont_do', next ? { next: startDay({ ...t, ...next }) } : {}),
    );
    done.add(t.id);
  }
  return changes;
}
export const close = async (tasks: Task[], status: 2 | -1 = 2, now = new Date()) =>
  commit(status === 2 ? 'Completed' : "Marked as won't do", await closing(tasks, status, now));
export const reopen = (t: Task) =>
  commit('Reopened', [T(t.id, { status: 0, completed_at: null, progress: 0 }), event(t.id, 'reopened')]);

/** For the first hour a new task is still being planned, and a note is never put off. */
const planning = (t: Task) => t.kind === 'note' || Date.now() - Date.parse(t.created_at) < 3_600_000;
/** Notes a change of the day a task is due. How often it was postponed is read from these. */
function dateEvent(t: Task, patch: Partial<Task>, plan = planning(t)): Change[] {
  const from = lastDay(t);
  const to = lastDay({ ...t, ...patch });
  return from === to ? [] : [event(t.id, 'date', { from, to, ...(plan && { plan: true }) })];
}
/** What changing a task takes. Every change of a date goes through here, so that none is missing from the activity. */
export const changing = (t: Task, patch: Partial<Task>): Change[] => [T(t.id, patch), ...dateEvent(t, patch)];
export const setMany = (
  tasks: Task[],
  patch: Partial<Task> | ((t: Task) => Partial<Task>),
  label = 'Changed',
) =>
  commit(
    label,
    tasks.flatMap((t) => changing(t, typeof patch === 'function' ? patch(t) : patch)),
  );
export const setDay = (tasks: Task[], day: string | null) =>
  setMany(
    tasks,
    (t) =>
      day
        ? moveToDay(t, day)
        : { start_at: null, due_at: null, all_day: true, reminders: [], repeat_rule: null },
    day ? 'Date changed' : 'Date cleared',
  );
export const postpone = (tasks: Task[], now = new Date()) => setDay(tasks, dayKey(now));
/** After a change of date: how often the task has been postponed, when that change put it off again. */
export async function putOffNote(before: Task): Promise<string | null> {
  const t = await db.rows('tasks').get(before.id);
  const [from, to] = [lastDay(before), t ? lastDay(t) : null];
  if (!from || !to || to <= from) return null;
  const { now } = putOffs(await db.rows('task_events').where('task_id').equals(before.id).toArray());
  return now.length ? putOffNudge(now) : null;
}

/** What moving tasks to a list takes, with everything under them; section and parent no longer apply. */
export async function movingToList(
  tasks: Task[],
  list_id: string | null,
  section_id: string | null = null,
): Promise<Change[]> {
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
  return changes;
}
export const moveToList = async (tasks: Task[], list_id: string | null, section_id: string | null = null) =>
  commit('Moved', await movingToList(tasks, list_id, section_id));
export async function trashing(tasks: Task[]): Promise<Change[]> {
  const deleted_at = new Date().toISOString();
  const ids = new Set(tasks.map((t) => t.id));
  for (const t of tasks) for (const k of await descendants(t.id)) ids.add(k.id);
  return [...ids].map((id) => T(id, { deleted_at }));
}
export async function trash(tasks: Task[]) {
  const changes = await trashing(tasks);
  await commit(changes.length === 1 ? 'Moved to Trash' : `${changes.length} tasks moved to Trash`, changes);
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
/** Skips this occurrence of a repeating task without marking it done. */
const skipping = (t: Task, to: Partial<Task> | null): Change[] =>
  to ? [T(t.id, to), event(t.id, 'skipped', { day: startDay(t) })] : [];
export const skip = (t: Task) =>
  commit('Skipped', skipping(t, advance({ ...t, repeat_from: 'due' }, new Date())));
/** Changes from a picture of the work calendar, as one step to undo. */
export async function saveMeetings(
  w: {
    add: { title: string; place: string | null; span: Span }[];
    move: { task: Task; span: Span }[];
    remove: Task[];
    skip: Task[];
    /** Where new ones go; without one, a list for meetings is made. */
    list: string | null;
  },
  timedReminders: string[],
  now = new Date(),
) {
  const list = w.list ?? newId();
  const made: Change[] =
    w.list || !w.add.length
      ? []
      : [{ table: 'lists', id: list, patch: { name: 'Meetings', icon: '👥', color: '#5b9bf0' } }];
  await commit('Meetings updated', [
    ...made,
    ...w.add.map(({ title, place, span }) => {
      const row = build('tasks', {
        ...datesOf(span, false),
        ...{ title, content: place ?? '', list_id: list, reminders: timedReminders },
        time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      return T(row.id, row);
    }),
    // Someone else moved the meeting, so it does not count as postponed.
    ...w.move.flatMap(({ task, span }) => {
      const dates = datesOf(span, task.floating);
      const patch = { ...dates, ...(task.all_day && { reminders: timedReminders }) };
      return [T(task.id, patch), ...dateEvent(task, patch, true)];
    }),
    ...(await trashing(w.remove)),
    ...w.skip.flatMap((t) => skipping(t, advance({ ...t, repeat_from: 'due' }, now))),
  ]);
}
export const nextWeekDay = (today: string) => addDays(today, 7);
export const spansDays = (t: Task) => hasDuration(t) && startDay(t) !== null;

/** Carries out a plan as one change, so that one undo takes all of it back. */
export async function applyPlan(
  actions: Action[],
  prefs: { timedReminders: string[]; allDayReminders: string[] },
  now = new Date(),
) {
  const closed = (status: 2 | -1) =>
    actions.flatMap((a) => (a.kind === 'close' && a.status === status ? [a.task] : []));
  await commit('Plan applied', [
    ...(await closing(closed(2), 2, now)),
    ...(await closing(closed(-1), -1, now)),
    ...(await trashing(actions.flatMap((a) => (a.kind === 'trash' ? [a.task] : [])))),
    ...actions.flatMap((a) => {
      if (a.kind === 'skip') return skipping(a.task, a.to);
      if (a.kind === 'move') {
        const dates = datesOf(a.span, a.task.floating);
        const reminders = dates.all_day ? prefs.allDayReminders : prefs.timedReminders;
        return changing(a.task, { ...dates, ...(dates.all_day !== a.task.all_day && { reminders }) });
      }
      if (a.kind !== 'focus') return [];
      const { id: parent_id, list_id, section_id, priority, sort_order } = a.task;
      const row = build('tasks', {
        ...{ parent_id, list_id, section_id, priority, sort_order },
        ...datesOf(a.span, false),
        title: focusTitle(a.task),
        reminders: prefs.timedReminders,
        time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      return [T(row.id, row)];
    }),
  ]);
}
