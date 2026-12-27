/** Changes that Ask suggests. The rules are kept here, by code; nothing is saved until the owner agrees. */
import type { Data } from '@/data';
import { dayKey, dayLabel, lastDay, startDay } from './dates';
import { build, newId } from './db';
import { detailing, detailNames, type Details, No, no, type Raw, readDetails } from './edits';
import { keepsFacts, ownNotes } from './keywords';
import { displayName } from './list-icons';
import { addNew } from './new-task';
import { type Area, areaBy, hoursFor, overlap, percent, usualLength } from './planner';
import { advance } from './recurrence';
import { daysNow, type Ground, misplaced, openings } from './schedule';
import { type Change, commit, lastStep, type Step } from './store';
import { branching, changing, closing, MOST_LEVELS, movingToList, nesting } from './tasks';
import type { Priority, Task } from './types';
import { fold } from './views';
import {
  beginAt,
  clockText,
  datesOf,
  lengthOf,
  lengthText,
  moveSpan,
  parseClock,
  SNAP,
  type Span,
  spanOf,
} from './when';

export type Offer = {
  /** Its id, also of one that is still to be added. */
  task: string;
  /** What it was called then, for when it is closed. */
  title: string;
} &
  /** Without a span, the date is taken away. */
  (
    | { kind: 'move'; span: Span | null }
    | { kind: 'close'; status: 2 | -1 }
    | ({ kind: 'edit'; priority?: Priority; list?: string | null; minutes?: number } & Details)
    | ({
        kind: 'add';
        notes: string;
        list: string | null;
        priority: Priority;
        minutes: number | null;
        span: Span | null;
      } & Details)
  );
export type Suggestion = {
  id: string;
  offers: Offer[];
  /** The ones the owner took out. */
  off: number[];
  state: 'open' | 'done' | 'no';
};
type Desk = Pick<Data, 'tasks' | 'taskById' | 'lists' | 'tags' | 'look' | 'prefs' | 'now'>;
export const groundOf = ({ tasks, prefs, look, now }: Omit<Desk, 'taskById' | 'lists' | 'tags'>): Ground => ({
  tasks,
  rules: prefs.plan,
  areaOf: areaBy(prefs.plan, look.lists),
  usual: usualLength(prefs.defaultMinutes),
  now: new Date(now),
});

const CLEARED = { start_at: null, due_at: null, all_day: true, reminders: [], repeat_rule: null };
type Reminders = Pick<Data['prefs'], 'timedReminders' | 'allDayReminders' | 'defaultTags'>;
const patchOf = (t: Task, span: Span | null, prefs: Reminders): Partial<Task> => {
  if (!span) return CLEARED;
  const dates = datesOf(span, t.floating);
  const reminders = dates.all_day ? prefs.allDayReminders : prefs.timedReminders;
  return { ...dates, ...(dates.all_day !== t.all_day && { reminders }) };
};
const newTask = (o: Extract<Offer, { kind: 'add' }>, prefs: Reminders): Partial<Task> => {
  const plain: Partial<Task> = {
    ...{ title: o.title, content: o.notes, list_id: o.list, section_id: null, priority: o.priority },
    ...(o.span ? datesOf(o.span, false) : { start_at: null, due_at: null }),
    estimate_minutes: o.span?.clock ? null : o.minutes,
    reminders: !o.span ? [] : o.span.clock ? prefs.timedReminders : prefs.allDayReminders,
    tag_ids: prefs.defaultTags,
  };
  return { ...plain, ...detailing(build('tasks', plain), o) };
};
/** What a change of a task's details writes to it, apart from its list and its place under another task. */
const editing = (t: Task, o: Extract<Offer, { kind: 'edit' }>): Partial<Task> => ({
  ...(o.priority !== undefined && { priority: o.priority }),
  ...(o.minutes && { estimate_minutes: o.minutes }),
  ...detailing(t, o),
});
/** Reminders and repeats go by a task's date, so a new date comes before the other changes of the same task. */
const inTurn = <T extends { kind?: unknown }>(all: T[]): T[] => {
  const late = (x: T) => Number(x.kind === 'edit');
  return [...all].sort((a, b) => late(a) - late(b));
};
/** The open tasks as these changes would leave them. */
export function after(tasks: Task[], offers: Offer[], prefs: Reminders): Task[] {
  let out = tasks;
  const change = (id: string, to: (t: Task) => Partial<Task>) => {
    out = out.map((t) => (t.id === id ? { ...t, ...to(t) } : t));
  };
  for (const o of inTurn(offers)) {
    if (o.kind === 'move') change(o.task, (t) => patchOf(t, o.span, prefs));
    else if (o.kind === 'close')
      // A repeating task goes on to its next date.
      out = out.flatMap((t) => {
        const next = t.id === o.task ? advance(t) : {};
        return next ? [{ ...t, ...next }] : [];
      });
    else if (o.kind === 'add') out = [...out, build('tasks', { ...newTask(o, prefs), id: o.task })];
    else
      change(o.task, (t) => {
        const up = o.parent && out.find((x) => x.id === o.parent);
        return {
          ...editing(t, o),
          ...(o.list !== undefined && { list_id: o.list }),
          ...(up && { list_id: up.list_id }),
        };
      });
  }
  return out;
}

/** How full the days they touch become, where that changes. */
export type Effect = { day: string; kind: 'work' | 'home'; from: number; to: number };
export function effects(offers: Offer[], desk: Desk): Effect[] {
  const ground = groundOf(desk);
  const today = dayKey(ground.now);
  const next = after(desk.tasks, offers, desk.prefs);
  const days = new Set<string>();
  for (const o of offers)
    for (const list of [desk.tasks, next]) {
      const t = list.find((x) => x.id === o.task);
      const day = t && startDay(t);
      if (day && day >= today && day === lastDay(t)) days.add(day);
    }
  return [...days].sort().flatMap((day) => {
    const [a, b] = [desk.tasks, next].map((tasks) => daysNow(day, day, { ...ground, tasks })[0]!);
    return (['work', 'home'] as const).flatMap((kind): Effect[] => {
      const [from, to] = [a, b].map((d) => (d![kind] ? percent(d![kind]!) : null));
      return from == null || to == null || from === to ? [] : [{ day, kind, from, to }];
    });
  });
}

/** How many open steps would close along with a task, besides those that are closed on their own. */
export function leftUnder(o: Offer, { tasks }: Pick<Desk, 'tasks'>, others: Offer[] = []): number {
  const count = (id: string): number =>
    tasks.reduce((n, t) => {
      const own = t.parent_id === id && !others.some((x) => x.kind === 'close' && x.task === t.id);
      return n + (own ? 1 + count(t.id) : 0);
    }, 0);
  return count(o.task);
}
/** What the owner should know before agreeing to it. */
export function snags(o: Offer, desk: Desk, others: Offer[] = []): string[] {
  const t = desk.taskById.get(o.task);
  const out: string[] = [];
  const steps = o.kind === 'close' ? leftUnder(o, desk, others) : 0;
  if (steps)
    out.push(steps === 1 ? 'A step under it is still open' : `${steps} steps under it are still open`);
  if (t?.repeat_rule && o.kind === 'move' && o.span) out.push('Repeats: later dates follow the new one');
  if (t && o.kind === 'edit' && o.content) {
    const own = ownNotes(t.content);
    if (own !== o.content.was) out.push('The description has changed since');
    else if (own.trim() && !keepsFacts(own, o.content.now))
      out.push('Links or numbers of the old description are gone');
  }
  if (!('span' in o) || !o.span?.clock || o.span.from !== o.span.to) return out;
  const [from, to] = o.span.clock;
  const ground = groundOf(desk);
  const area = ground.areaOf(t ?? { list_id: ('list' in o && o.list) || null, title: o.title });
  const wrong = misplaced({ day: o.span.from, from, to }, area, ground.rules);
  if (wrong) out.push(wrong[0]!.toUpperCase() + wrong.slice(1));
  const rest = after(desk.tasks, others, desk.prefs).filter((x) => x.id !== o.task);
  const [day] = daysNow(o.span.from, o.span.from, { ...ground, tasks: rest });
  const hit = day!.timed.filter((b) => overlap([b.from, b.to], [from, to]) > 0);
  if (hit.length) out.push(`At the same time as ${hit.map((b) => b.task.title || 'Untitled').join(', ')}`);
  return out;
}
/** Other times that suit it, the soonest first. */
export function otherTimes(o: Offer, desk: Desk, others: Offer[] = []): Span[] {
  if (o.kind !== 'move' && o.kind !== 'add') return [];
  const ground = groundOf(desk);
  const t = desk.taskById.get(o.task);
  const area = ground.areaOf(t ?? { list_id: ('list' in o && o.list) || null, title: o.title });
  const length = (o.span?.clock && lengthOf(o.span)) || t?.estimate_minutes || ground.usual;
  const tasks = after(desk.tasks, others, desk.prefs).filter((x) => x.id !== o.task);
  const now = o.span?.clock ? JSON.stringify(o.span) : '';
  return openings(area, length, dayKey(ground.now), { ...ground, tasks }, 7)
    .filter((s) => JSON.stringify(s) !== now)
    .slice(0, 6);
}

// --- What they are called ------------------------------------------------------------------------
/** "Monday 17:30–18:30", for the middle of a sentence. */
export function spanName(s: Span, today: string): string {
  const day = (d: string) => dayLabel(d, today).replace(/^(To|Yes)/, (x) => x.toLowerCase());
  const clock = s.clock && `${clockText(s.clock[0])}${lengthOf(s) ? `–${clockText(s.clock[1])}` : ''}`;
  if (s.from !== s.to && !(clock && lengthOf(s) < 1440)) return `${day(s.from)} – ${day(s.to)}`;
  return clock ? `${day(s.from)} ${clock}` : day(s.from);
}
export const PRIORITY: Record<Priority, string> = { 5: 'high', 3: 'medium', 1: 'low', 0: 'no' };
export function offerName(o: Offer, desk: Pick<Desk, 'look' | 'taskById'>): string {
  const name = `“${desk.taskById.get(o.task)?.title || o.title || 'Untitled'}”`;
  const list = (id: string | null) => displayName(desk.look.lists.get(id ?? '')?.name ?? 'Inbox');
  if (o.kind === 'move')
    return o.span ? `Move ${name} to ${spanName(o.span, desk.look.today)}` : `Take the date off ${name}`;
  if (o.kind === 'close') return o.status === 2 ? `Mark ${name} as done` : `Drop ${name}`;
  if (o.kind === 'add')
    return [
      `Add ${name}${o.span ? `, ${spanName(o.span, desk.look.today)}` : ''}, to ${list(o.list)}`,
      ...detailNames(o, desk),
    ].join('; ');
  const to = [
    o.priority !== undefined && `${PRIORITY[o.priority]} priority`,
    o.minutes && `a length of ${lengthText(o.minutes)}`,
    o.list !== undefined && `the list ${list(o.list)}`,
    ...detailNames(o, desk),
  ];
  return `Change ${name}: ${to.filter(Boolean).join('; ')}`;
}

// --- Reading what Claude asks for ----------------------------------------------------------------
const DAY = /^\d{4}-\d\d-\d\d$/;
const LEVELS: Record<string, Priority> = { high: 5, medium: 3, low: 1, none: 0 };
/** So many changes one suggestion can hold. */
const MOST = 20;
/** Turns the wishes into changes that keep the owner's rules. Those that do not are given back with the reason. */
export function readOffers(
  raw: unknown,
  desk: Desk,
  /** The task behind a short name such as t3. */
  taskFor: (name: string) => Task | undefined,
): { offers: Offer[]; refused: { change: number; why: string; free?: string[] }[] } {
  const offers: Offer[] = [];
  const refused: { change: number; why: string; free?: string[] }[] = [];
  const today = dayKey(new Date(desk.now));
  const listFor = (name: unknown): string | null => {
    const n = fold(String(name));
    if (n === 'inbox') return null;
    const same = (x: string) => fold(x) === n || fold(displayName(x)) === n;
    return desk.lists.find((l) => same(l.name))?.id ?? no(`There is no list called ${String(name)}.`);
  };
  const levelFor = (x: unknown) => LEVELS[String(x)] ?? no('Priority is high, medium, low or none.');
  /** A shorter length becomes the shortest there is. */
  const minutesFor = (x: unknown) =>
    Number.isInteger(x) && (x as number) > 0 && (x as number) <= 720
      ? Math.max(SNAP, x as number)
      : no(`minutes is a whole number from ${SNAP} to 720.`);
  /** Refuses a time that breaks a rule, unless the owner asked for exactly that. */
  const place = (span: Span, area: Area, id: string, length: number, chosen: boolean) => {
    if (span.from < today) no('That day is over.');
    const base = groundOf(desk);
    const ground = { ...base, tasks: after(desk.tasks, offers, desk.prefs).filter((t) => t.id !== id) };
    const minute = ground.now.getHours() * 60 + ground.now.getMinutes();
    if (span.clock && span.from === today && span.clock[0] < minute) no('That time is over.');
    if (chosen) return;
    const free = () =>
      openings(area, length, span.from, ground, 4).map((s) => `${s.from} ${clockText(s.clock![0])}`);
    const refuse = (why: string) => {
      throw Object.assign(new No(why), { free: free() });
    };
    if (area === 'meeting') no('Meetings are moved with the others who take part, not here.');
    if (!hoursFor(ground.rules, area, span.from)) refuse('A work task does not go on a day off.');
    if (!span.clock || span.from !== span.to) return;
    const [from, to] = span.clock;
    const wrong = misplaced({ day: span.from, from, to }, area, ground.rules);
    if (wrong) refuse(`This is a ${area} task, and that time is ${wrong}.`);
    const [day] = daysNow(span.from, span.from, ground);
    const hit = day!.timed.find((b) => overlap([b.from, b.to], [from, to]) > 0);
    if (hit) refuse(`At that time there is already: ${hit.task.title}.`);
  };
  /** A task with all those above it, as these changes would leave them. */
  const rise = (id: string): string[] => {
    const up: string[] = [];
    for (let at: string | null = id; at && !up.includes(at);) {
      up.push(at);
      const own = offers.findLast(
        (o) => o.task === at && (o.kind === 'edit' || o.kind === 'add') && o.parent !== undefined,
      );
      at = own && 'parent' in own ? own.parent! : (desk.taskById.get(at)?.parent_id ?? null);
    }
    return up;
  };
  /** The task that a new or another one goes under. */
  const parentFor = (name: unknown, id: string): Task => {
    const up = taskFor(String(name)) ?? no('There is no such parent task. Use an id that a tool gave you.');
    if (up.deleted_at || up.status !== 0) no('The parent task is closed already.');
    if (up.kind === 'note') no('A note cannot have subtasks.');
    const above = rise(up.id);
    if (above.includes(id)) no('A task cannot sit inside itself.');
    if (above.length >= MOST_LEVELS) no('Subtasks can go five levels deep.');
    return up;
  };
  const deepEnough = (d: Details, id: string, parent: string | null | undefined) => {
    const levels = parent ? rise(parent).length + 1 : parent === null ? 1 : rise(id).length;
    if (d.subtasks && levels >= MOST_LEVELS) no('Subtasks can go five levels deep.');
  };
  const read = (x: Raw): Offer => {
    const chosen = x.user_chose_time === true;
    const day = x.day === undefined || x.day === null ? null : String(x.day);
    if (day && (!DAY.test(day) || Number.isNaN(Date.parse(day)))) no('day is written YYYY-MM-DD.');
    const start = x.start == null ? null : (parseClock(String(x.start)) ?? no('start is written HH:MM.'));
    const minutes = x.minutes == null ? null : minutesFor(x.minutes);
    const ground = groundOf(desk);
    if (x.kind === 'add') {
      const title = String(x.title ?? '').trim();
      if (!title) no('A new task needs a title.');
      if (start !== null && !day) no('A time needs a day.');
      const home = desk.prefs.defaultList;
      const task = newId();
      const up = x.parent == null || x.parent === 'none' ? null : parentFor(x.parent, task);
      if (up && x.list != null) no('A subtask is always in the list of its task. Leave out list.');
      const list = up
        ? up.list_id
        : x.list == null
          ? desk.lists.some((l) => l.id === home)
            ? home
            : null
          : listFor(x.list);
      const length = minutes ?? ground.usual;
      const span: Span | null = !day
        ? null
        : start === null
          ? { from: day, to: day, clock: null }
          : beginAt(day, start, length);
      if (span) place(span, ground.areaOf({ list_id: list, title }), task, length, chosen);
      const priority = x.priority == null ? desk.prefs.defaultPriority : levelFor(x.priority);
      const plain: Extract<Offer, { kind: 'add' }> = {
        ...{ kind: 'add', task, title, notes: String(x.notes ?? '').trim() },
        ...{ list, priority, minutes, span, ...(up && { parent: up.id }) },
      };
      const details = readDetails(x, build('tasks', { ...newTask(plain, desk.prefs), id: task }), desk);
      deepEnough(details, task, up?.id);
      return { ...plain, ...details };
    }
    const t = taskFor(String(x.task)) ?? no('There is no such task. Use an id that a tool gave you.');
    const own = { task: t.id, title: t.title };
    if (t.deleted_at) no('This task was deleted.');
    if (t.status !== 0) no('This task is closed already.');
    const before = offers.filter((o) => o.task === t.id);
    const same = x.kind === 'edit' ? 'edit' : x.kind === 'complete' || x.kind === 'drop' ? 'close' : 'move';
    if (before.some((o) => o.kind === 'close' || o.kind === same) || (before.length && same === 'close'))
      no('There is another change for this task already.');
    if (x.kind === 'complete') return { kind: 'close', ...own, status: 2 };
    if (x.kind === 'drop') return { kind: 'close', ...own, status: -1 };
    if (x.kind === 'clear_date')
      return t.start_at ? { kind: 'move', ...own, span: null } : no('It has no date.');
    if (x.kind === 'edit') {
      const now = spanOf(t);
      if (minutes && now?.clock && lengthOf(now))
        no('It has a time. Use move with minutes to change its length.');
      // With a move in the same suggestion, what counts is the date the task will have then.
      const [then] = after([t], before, desk.prefs) as [Task];
      const details = readDetails(x, then, desk);
      if (x.parent != null) {
        if (x.list != null) no('A subtask is always in the list of its task. Leave out list or parent.');
        const parent = x.parent === 'none' ? null : parentFor(x.parent, t.id).id;
        if (parent && t.kind === 'note') no('A note cannot be a subtask.');
        if (parent !== t.parent_id) details.parent = parent;
      }
      deepEnough(details, t.id, details.parent);
      const o: Offer = {
        ...{ kind: 'edit', ...own },
        ...(x.priority != null && { priority: levelFor(x.priority) }),
        ...(x.list != null && { list: listFor(x.list) }),
        ...(minutes && { minutes }),
        ...details,
      };
      if (Object.keys(o).length > 3) return o;
      const asked = Object.keys(x).some((k) => !['kind', 'task', 'user_chose_time'].includes(k));
      return no(asked ? 'The task is like that already.' : 'Say what to change.');
    }
    if (x.kind !== 'move') no('kind is move, clear_date, complete, drop, edit or add.');
    const now = spanOf(t);
    const on = day ?? now?.from ?? no('Say which day.');
    const length = Math.max(
      SNAP,
      minutes ?? ((now?.clock && lengthOf(now)) || t.estimate_minutes || ground.usual),
    );
    let span: Span;
    if (start !== null) span = beginAt(on, start, length);
    else if (now?.clock && minutes) span = beginAt(on, now.clock[0], length);
    else span = now ? moveSpan(now, on) : { from: on, to: on, clock: null };
    if (now && JSON.stringify(now) === JSON.stringify(span)) no('It is there already.');
    place(span, ground.areaOf(t), t.id, length, chosen);
    return { kind: 'move', ...own, span };
  };
  const wishes = (Array.isArray(raw) ? raw : []).map((x) => (x ?? {}) as Raw);
  /** Where each of the offers stood among the wishes, which is how the owner sees them. */
  const places = new Map<Offer, number>();
  for (const x of inTurn(wishes)) {
    const i = wishes.indexOf(x);
    try {
      if (i >= MOST) no(`Only ${MOST} changes fit into one suggestion. Suggest the rest in another one.`);
      const o = read(x);
      offers.push(o);
      places.set(o, i);
    } catch (e) {
      if (!(e instanceof No)) throw e;
      const { free } = e as { free?: string[] };
      refused.push({ change: i + 1, why: e.message, ...(free && { free }) });
    }
  }
  return {
    offers: offers.sort((a, b) => places.get(a)! - places.get(b)!),
    refused: refused.sort((a, b) => a.change - b.change),
  };
}

/** Saves them as one change, so that one undo takes all of it back. Tasks closed or deleted since are left out. */
export async function applyOffers(offers: Offer[], data: Data, now = new Date()): Promise<Step | null> {
  const changes: Change[] = [];
  const open = (o: Offer) => data.taskById.get(o.task);
  const closed = (status: 2 | -1) =>
    offers.flatMap((o) => (o.kind === 'close' && o.status === status ? (open(o) ?? []) : []));
  /** Tasks as the changes before have left them. */
  const changed = new Map<string, Task>();
  for (const o of inTurn(offers)) {
    const was = changed.get(o.task) ?? open(o);
    const up = 'parent' in o && o.parent ? data.taskById.get(o.parent) : undefined;
    if (o.kind === 'add') {
      const { list_id, section_id } = up ?? {};
      const own = { ...newTask(o, data.prefs), ...(up && { parent_id: up.id, list_id, section_id }) };
      const { row, changes: made } = addNew({ text: '', preset: {}, own }, data, o.task);
      changes.push(...made, ...(await branching(row, o.subtasks ?? [])));
    } else if (was && o.kind === 'move') {
      const patch = patchOf(was, o.span, data.prefs);
      changes.push(...changing(was, patch));
      changed.set(o.task, { ...was, ...patch });
    } else if (was && o.kind === 'edit') {
      const patch = editing(was, o);
      const t = { ...was, ...patch };
      if (Object.keys(patch).length) changes.push(...changing(was, patch));
      if (o.parent === null) {
        changes.push({ table: 'tasks', id: t.id, patch: { parent_id: null } });
        t.parent_id = null;
      }
      const into = up ? await nesting(t, up) : [];
      if (up && typeof into !== 'string') {
        changes.push(...into);
        Object.assign(t, { parent_id: up.id, list_id: up.list_id, section_id: up.section_id });
      }
      if (o.list !== undefined && o.list !== t.list_id) {
        changes.push(...(await movingToList([t], o.list)));
        Object.assign(t, { list_id: o.list, section_id: null });
      }
      changes.push(...(await branching(t, o.subtasks ?? [])));
      changed.set(o.task, t);
    }
  }
  changes.push(...(await closing(closed(2), 2, now)), ...(await closing(closed(-1), -1, now)));
  if (!changes.length) return null;
  await commit(offers.length === 1 ? 'Suggested change' : 'Suggested changes', changes);
  return lastStep();
}
