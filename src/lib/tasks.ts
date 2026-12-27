import { addDays, dayKey, daysBetween, hasDuration, lastDay, moveToDay, startDay } from './dates';
import { build, db, newId } from './db';
import { putOffNudge, putOffs } from './postpone';
import { type Action, focusTitle } from './planner';
import { advance, daysWithin, isSnooze, movedRule, nextDay, splitAt, without } from './recurrence';
import { type Change, commit } from './store';
import type { ChecklistItem, Task } from './types';
import { asksBy, askedOf, askedText, isWaiting, personOf } from './waiting';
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

/** The task as it is on another of its days. */
export const onDay = (t: Task, day: string): Task => ({ ...t, ...moveToDay(t, day) });
/** Whether a repeating task also comes on this later day. */
export function comesOn(t: Task, day: string): boolean {
  const first = startDay(t);
  if (!t.repeat_rule || t.status !== 0 || !first || day <= first) return false;
  return daysWithin(t.repeat_rule, first, day, day).length > 0;
}
/**
 * A repeating task is stored once, on its nearest open day; its later days follow from its rule. The
 * calendar hands over such a later day as the task moved there. This finds the stored task and that day.
 */
async function seriesOf(t: Task) {
  const row = await db.rows('tasks').get(t.id);
  const first = row && startDay(row);
  if (!first || !row.repeat_rule || row.status !== 0 || row.deleted_at) return null;
  const own = startDay(t);
  const day = own && comesOn(row, own) ? own : first;
  return { row, rule: row.repeat_rule, first, day, later: day > first };
}

/** What closing tasks takes (2 done, -1 won't do). A repeating task leaves a finished copy behind and moves on. */
export async function closing(tasks: Task[], status: 2 | -1 = 2, now = new Date()): Promise<Change[]> {
  const at = now.toISOString();
  const changes: Change[] = [];
  const done = new Set<string>();
  for (const t of tasks) {
    if (done.has(t.id)) continue;
    const s = t.repeat_rule ? await seriesOf(t) : null;
    if (s?.later) {
      // Only that later day: the ones before it stay open.
      const copy = build('tasks', {
        ...afresh(onDay(s.row, s.day)),
        ...{ id: newId(), status, completed_at: at, repeat_rule: null, reminders: [] },
        progress: status === 2 ? 100 : 0,
      });
      changes.push(
        T(copy.id, copy),
        T(t.id, { repeat_rule: without(s.rule, s.first, s.day) }),
        event(t.id, status === 2 ? 'completed' : 'wont_do', { day: s.day }),
      );
      done.add(t.id);
      continue;
    }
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

/** A later day of a repeating task begins with nothing done yet. */
const afresh = (t: Task): Task => ({
  ...t,
  progress: 0,
  items: t.items.map((i) => ({ ...i, done: false })),
  reminders: t.reminders.filter((r) => !isSnooze(r)),
});
/** For the first hour a new task is still being planned, and a note is never put off. */
const planning = (t: Task) => t.kind === 'note' || Date.now() - Date.parse(t.created_at) < 3_600_000;
/**
 * Notes a change of the day a task is due. How often it was postponed is read from these, or how often someone
 * was asked while the task was theirs.
 */
function dateEvent(t: Task, patch: Partial<Task>, plan = planning(t)): Change[] {
  const from = lastDay(t);
  const to = lastDay({ ...t, ...patch });
  const ask = personOf({ ...t, ...patch });
  return from === to
    ? []
    : [event(t.id, 'date', { from, to, ...(plan && { plan: true }), ...(ask && { ask }) })];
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
/** Puts one tag on tasks, or takes it off. Whatever other tags each of them has stay as they are. */
export async function setTag(tasks: Task[], tag: string, on: boolean) {
  // As they are now: a menu that stays open for several tags still holds the tasks from before the first one.
  const rows = await db.rows('tasks').bulkGet(tasks.map((t) => t.id));
  await commit(
    'Tags changed',
    rows.flatMap((t) => {
      if (!t || t.tag_ids.includes(tag) === on) return [];
      return [T(t.id, { tag_ids: on ? [...t.tag_ids, tag] : t.tag_ids.filter((x) => x !== tag) })];
    }),
  );
}
/** What another checklist changes in a task: how far along it is goes by its items. */
export const withItems = (t: Task, items: ChecklistItem[]): Partial<Task> => ({
  items,
  progress: items.length ? Math.round((100 * items.filter((i) => i.done).length) / items.length) : 0,
  ...(t.kind !== 'note' && { kind: items.length ? ('checklist' as const) : ('text' as const) }),
});
/** The dates of a task on another day, or without one. */
export const dayOf = (t: Task, day: string | null): Partial<Task> =>
  day ? moveToDay(t, day) : { start_at: null, due_at: null, all_day: true, reminders: [], repeat_rule: null };
export const setDay = (tasks: Task[], day: string | null) =>
  setMany(tasks, (t) => dayOf(t, day), day ? 'Date changed' : 'Date cleared');
export const postpone = (tasks: Task[], now = new Date()) => setDay(tasks, dayKey(now));
/** After a change of date: how often the task has been postponed, when that change put it off again. */
export async function putOffNote(before: Task): Promise<string | null> {
  const t = await db.rows('tasks').get(before.id);
  const [from, to] = [lastDay(before), t ? lastDay(t) : null];
  if (!t || !from || !to || to <= from) return null;
  const events = await db.rows('task_events').where('task_id').equals(before.id).toArray();
  if (isWaiting(t)) {
    const n = askedOf(asksBy(events), t);
    return n ? askedText(n, personOf(t)) : null;
  }
  const { now } = putOffs(events);
  return now.length ? putOffNudge(now) : null;
}

/** Someone was asked, and it is not done yet: other dates to check on. It counts as asked whatever they are. */
export const askAgain = (t: Task, patch: Partial<Task>) => {
  const detail = { from: lastDay(t), to: lastDay({ ...t, ...patch }), ask: personOf(t), asked: true };
  return commit('Asked again', [T(t.id, patch), event(t.id, 'date', detail)]);
};
/** The open steps that closing these tasks would close along with them. A repeating task leaves its own open. */
export async function stillOpen(tasks: Task[]): Promise<Task[]> {
  const going = new Set(tasks.map((t) => t.id));
  const out = new Map<string, Task>();
  for (const t of tasks)
    if (!t.repeat_rule)
      for (const k of await descendants(t.id)) if (k.status === 0 && !going.has(k.id)) out.set(k.id, k);
  return [...out.values()];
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
/** A copy of a task with its open subtasks. Their dates move by as many days as its own did. */
async function copying(t: Task, by = 0): Promise<{ id: string; changes: Change[] }> {
  const ids = new Map([[t.id, newId()]]);
  const kids = (await descendants(t.id)).filter((k) => k.status === 0);
  for (const k of kids) ids.set(k.id, newId());
  const rows = [t, ...kids].map((x) =>
    build('tasks', {
      ...x,
      ...(by && x.id !== t.id && x.start_at && moveToDay(x, addDays(startDay(x)!, by))),
      id: ids.get(x.id)!,
      created_at: new Date().toISOString(),
      status: 0,
      completed_at: null,
      parent_id: x.parent_id ? (ids.get(x.parent_id) ?? x.parent_id) : null,
      sort_order: x.id === t.id ? x.sort_order + 0.5 : x.sort_order,
      items: x.items.map((i) => ({ ...i, id: newId() })),
    }),
  );
  return { id: ids.get(t.id)!, changes: rows.map((r) => T(r.id, r)) };
}
export async function duplicate(t: Task): Promise<string> {
  const { id, changes } = await copying(t);
  await commit('Duplicated', changes);
  return id;
}
/** New subtasks below those a task has. */
export async function branching(
  parent: Pick<Task, 'id' | 'list_id' | 'section_id'>,
  titles: string[],
): Promise<Change[]> {
  const kids = await db.rows('tasks').where('parent_id').equals(parent.id).toArray();
  const last = Math.max(0, ...kids.filter((k) => !k.deleted_at).map((k) => k.sort_order));
  return titles.map((title, i) => {
    const { list_id, section_id } = parent;
    const row = build('tasks', {
      ...{ title, parent_id: parent.id, list_id, section_id },
      sort_order: last + 1024 * (i + 1),
    });
    return T(row.id, row);
  });
}
export const MOST_LEVELS = 5;
/** What making a task a subtask takes, or why it cannot be one: loops, notes and more than five levels. */
export async function nesting(t: Task, parent: Task): Promise<Change[] | string> {
  if (t.kind === 'note' || parent.kind === 'note') return 'Notes cannot hold or be subtasks.';
  const under = await descendants(t.id);
  if (parent.id === t.id || under.some((k) => k.id === parent.id)) return 'A task cannot sit inside itself.';
  let depth = 1;
  for (let up: Task | undefined = parent; up?.parent_id && depth < 10; depth += 1)
    up = await db.rows('tasks').get(up.parent_id);
  if (depth >= MOST_LEVELS) return 'Subtasks can go five levels deep.';
  return [
    T(t.id, { parent_id: parent.id, list_id: parent.list_id, section_id: parent.section_id }),
    ...under.map((k) => T(k.id, { list_id: parent.list_id, section_id: parent.section_id })),
  ];
}
export async function setParent(t: Task, parent: Task | null): Promise<string | null> {
  if (!parent) {
    await commit('Moved out', [T(t.id, { parent_id: null })]);
    return null;
  }
  const changes = await nesting(t, parent);
  if (typeof changes === 'string') return changes;
  await commit('Moved', changes);
  return null;
}
/** Skips this occurrence of a repeating task without marking it done. */
const skipping = (t: Task, to: Partial<Task> | null): Change[] =>
  to ? [T(t.id, to), event(t.id, 'skipped', { day: startDay(t) })] : [];
const onward = (t: Task) => skipping(t, advance({ ...t, repeat_from: 'due' }, new Date()));
type Series = NonNullable<Awaited<ReturnType<typeof seriesOf>>>;
/** Takes one day out of a repeating task: the nearest one, or a later one. */
const leavingOut = ({ row, rule, first, day, later }: Series): Change[] =>
  later
    ? [T(row.id, { repeat_rule: without(rule, first, day) }), event(row.id, 'left_out', { day })]
    : onward(row);
export async function skip(t: Task) {
  const s = await seriesOf(t);
  await commit('Skipped', s ? leavingOut(s) : []);
}

/** Which days of a repeating task are meant: this one, this one and all later ones, or every open one. */
export type Reach = 'one' | 'later' | 'all';
/** The day a repeating task is on, and which days there are to choose from; none when that is one day. */
export async function reachOf(t: Task): Promise<{ day: string; first: string; choices: Reach[] } | null> {
  const s = await seriesOf(t);
  if (!s) return null;
  const { rule, first, day, later } = s;
  const more = daysWithin(rule, first, addDays(day, 1), '9999-12-31', 1).length > 0;
  return {
    day,
    first,
    choices: later ? ['one', ...(more ? ['later' as const] : []), 'all'] : more ? ['one', 'all'] : [],
  };
}
/** What moving a task to Trash takes, or only some days of a repeating one. */
export async function removing(t: Task, reach: Reach): Promise<Change[]> {
  const s = await seriesOf(t);
  if (!s || reach === 'all' || (reach === 'later' && !s.later)) return trashing([t]);
  if (reach === 'one') return leavingOut(s);
  const [before] = splitAt(s.rule, s.first, s.day);
  return [T(t.id, { repeat_rule: before }), event(t.id, 'left_out', { day: s.day, on: true })];
}
/** What other dates for a task take, and where it is then. Without `reach` there was nothing to choose. */
export async function redating(
  t: Task,
  patch: Partial<Task>,
  reach?: Reach,
): Promise<{ id: string; day: string | null; changes: Change[] }> {
  const s = await seriesOf(t);
  if (!s) return { id: t.id, day: startDay({ ...t, ...patch }), changes: changing(t, patch) };
  const { row, rule, first, day, later } = s;
  const was = onDay(row, day);
  const next = { ...was, ...patch };
  const to = startDay(next);
  const own = later ? afresh(next) : next;
  /** A task of its own from this day on. */
  const apart = async (repeat_rule: string | null, rest: Change[]) => {
    const made = await copying({ ...own, repeat_rule }, to ? daysBetween(first, to) : 0);
    const moved = dateEvent({ ...was, id: made.id }, patch, planning(row));
    return { id: made.id, day: to, changes: [...made.changes, ...moved, ...rest] };
  };
  if (reach === 'one') {
    const rest = leavingOut(s);
    if (rest.length) return apart(null, rest);
  }
  if (reach === 'later' && later) {
    const [before, after] = splitAt(rule, first, day);
    const tail = to && movedRule(after, day, to).rule;
    return apart(tail && nextDay(tail, to) ? tail : null, [
      T(row.id, { repeat_rule: before }),
      event(row.id, 'left_out', { day, on: true }),
    ]);
  }
  if (!to) return { id: row.id, day: to, changes: changing(row, patch) };
  // Every open day: the stored one moves along, and the rule with it.
  const all = reach && movedRule(rule, day, to);
  const start = all ? all.moved(first) : addDays(first, daysBetween(day, to));
  const dates = { ...moveToDay(next, start), ...(all && { repeat_rule: all.rule }) };
  return { id: row.id, day: to, changes: changing(row, { ...patch, ...dates }) };
}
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
