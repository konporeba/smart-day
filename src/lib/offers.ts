/** Changes that Ask suggests. The rules are kept here, by code; nothing is saved until the owner agrees. */
import type { Data } from '@/data';
import { dayKey, dayLabel, lastDay, startDay } from './dates';
import { build, newId } from './db';
import { displayName } from './list-icons';
import { addNew } from './new-task';
import { type Area, areaBy, hoursFor, overlap, percent, usualLength } from './planner';
import { advance } from './recurrence';
import { daysNow, type Ground, misplaced, openings } from './schedule';
import { type Change, commit, lastStep, type Step } from './store';
import { changing, closing, movingToList } from './tasks';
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
    | { kind: 'edit'; priority?: Priority; list?: string | null; minutes?: number }
    | {
        kind: 'add';
        notes: string;
        list: string | null;
        priority: Priority;
        minutes: number | null;
        span: Span | null;
      }
  );
export type Suggestion = {
  id: string;
  offers: Offer[];
  /** The ones the owner took out. */
  off: number[];
  state: 'open' | 'done' | 'no';
};
type Desk = Pick<Data, 'tasks' | 'taskById' | 'lists' | 'look' | 'prefs' | 'now'>;
export const groundOf = ({ tasks, prefs, look, now }: Omit<Desk, 'taskById' | 'lists'>): Ground => ({
  tasks,
  rules: prefs.plan,
  areaOf: areaBy(prefs.plan, look.lists),
  usual: usualLength(prefs.defaultMinutes),
  now: new Date(now),
});

const CLEARED = { start_at: null, due_at: null, all_day: true, reminders: [], repeat_rule: null };
type Reminders = Pick<Data['prefs'], 'timedReminders' | 'allDayReminders'>;
const patchOf = (t: Task, span: Span | null, prefs: Reminders): Partial<Task> => {
  if (!span) return CLEARED;
  const dates = datesOf(span, t.floating);
  const reminders = dates.all_day ? prefs.allDayReminders : prefs.timedReminders;
  return { ...dates, ...(dates.all_day !== t.all_day && { reminders }) };
};
const newTask = (o: Extract<Offer, { kind: 'add' }>, prefs: Reminders): Partial<Task> => ({
  ...{ title: o.title, content: o.notes, list_id: o.list, section_id: null, priority: o.priority },
  ...(o.span ? datesOf(o.span, false) : { start_at: null, due_at: null }),
  estimate_minutes: o.span?.clock ? null : o.minutes,
  reminders: !o.span ? [] : o.span.clock ? prefs.timedReminders : prefs.allDayReminders,
});
/** The open tasks as these changes would leave them. */
export function after(tasks: Task[], offers: Offer[], prefs: Reminders): Task[] {
  let out = tasks;
  const change = (id: string, to: (t: Task) => Partial<Task>) => {
    out = out.map((t) => (t.id === id ? { ...t, ...to(t) } : t));
  };
  for (const o of offers) {
    if (o.kind === 'move') change(o.task, (t) => patchOf(t, o.span, prefs));
    else if (o.kind === 'close')
      // A repeating task goes on to its next date.
      out = out.flatMap((t) => {
        const next = t.id === o.task ? advance(t) : {};
        return next ? [{ ...t, ...next }] : [];
      });
    else if (o.kind === 'add') out = [...out, build('tasks', { ...newTask(o, prefs), id: o.task })];
    else
      change(o.task, () => ({
        ...(o.priority !== undefined && { priority: o.priority }),
        ...(o.list !== undefined && { list_id: o.list }),
        ...(o.minutes && { estimate_minutes: o.minutes }),
      }));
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

/** What the owner should know before agreeing to a time. */
export function snags(o: Offer, desk: Desk, others: Offer[] = []): string[] {
  const t = desk.taskById.get(o.task);
  const out: string[] = [];
  if (t?.repeat_rule && o.kind === 'move' && o.span) out.push('Repeats: later dates follow the new one');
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
    return `Add ${name}${o.span ? `, ${spanName(o.span, desk.look.today)}` : ''}, to ${list(o.list)}`;
  const to = [
    o.priority !== undefined && `${PRIORITY[o.priority]} priority`,
    o.minutes && `a length of ${lengthText(o.minutes)}`,
    o.list !== undefined && `the list ${list(o.list)}`,
  ];
  return `Change ${name} to ${to.filter(Boolean).join(', ')}`;
}

// --- Reading what Claude asks for ----------------------------------------------------------------
type Raw = Record<string, unknown>;
const DAY = /^\d{4}-\d\d-\d\d$/;
const LEVELS: Record<string, Priority> = { high: 5, medium: 3, low: 1, none: 0 };
class No extends Error {}
const no = (why: string): never => {
  throw new No(why);
};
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
      const list = x.list == null ? (desk.lists.some((l) => l.id === home) ? home : null) : listFor(x.list);
      const length = minutes ?? ground.usual;
      const span: Span | null = !day
        ? null
        : start === null
          ? { from: day, to: day, clock: null }
          : beginAt(day, start, length);
      const task = newId();
      if (span) place(span, ground.areaOf({ list_id: list, title }), task, length, chosen);
      const priority = x.priority == null ? desk.prefs.defaultPriority : levelFor(x.priority);
      return { kind: 'add', task, title, notes: String(x.notes ?? ''), list, priority, minutes, span };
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
      const o: Offer = {
        ...{ kind: 'edit', ...own },
        ...(x.priority != null && { priority: levelFor(x.priority) }),
        ...(x.list != null && { list: listFor(x.list) }),
        ...(minutes && { minutes }),
      };
      return Object.keys(o).length > 3 ? o : no('Say what to change: priority, list or minutes.');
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
  const wishes = Array.isArray(raw) ? raw.slice(0, 20) : [];
  wishes.forEach((x: unknown, i) => {
    try {
      offers.push(read((x ?? {}) as Raw));
    } catch (e) {
      if (!(e instanceof No)) throw e;
      const { free } = e as { free?: string[] };
      refused.push({ change: i + 1, why: e.message, ...(free && { free }) });
    }
  });
  return { offers, refused };
}

/** Saves them as one change, so that one undo takes all of it back. Tasks closed or deleted since are left out. */
export async function applyOffers(offers: Offer[], data: Data, now = new Date()): Promise<Step | null> {
  const changes: Change[] = [];
  const open = (o: Offer) => data.taskById.get(o.task);
  const closed = (status: 2 | -1) =>
    offers.flatMap((o) => (o.kind === 'close' && o.status === status ? (open(o) ?? []) : []));
  for (const o of offers) {
    const t = open(o);
    if (o.kind === 'add') {
      const own = newTask(o, data.prefs);
      changes.push(...addNew({ text: '', preset: {}, own }, data, o.task).changes);
    } else if (t && o.kind === 'move') changes.push(...changing(t, patchOf(t, o.span, data.prefs)));
    else if (t && o.kind === 'edit') {
      const { priority = t.priority, minutes } = o;
      changes.push(...changing(t, { priority, ...(minutes && { estimate_minutes: minutes }) }));
      if (o.list !== undefined && o.list !== t.list_id) changes.push(...(await movingToList([t], o.list)));
    }
  }
  changes.push(...(await closing(closed(2), 2, now)), ...(await closing(closed(-1), -1, now)));
  if (!changes.length) return null;
  await commit(offers.length === 1 ? 'Suggested change' : 'Suggested changes', changes);
  return lastStep();
}
