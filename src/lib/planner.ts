/**
 * Plans the coming days by the owner's rules: what is late, what does not fit, and when the rest gets
 * done. It only suggests. Nothing is saved until the plan is applied (applyPlan in tasks.ts).
 */
import { spread } from './calendar';
import {
  addDays,
  dateText,
  dayKey,
  daysBetween,
  fromDay,
  hasDuration,
  isOverdue,
  lastDay,
  startDay,
  weekday,
} from './dates';
import { type PutOff, RETHINK, times } from './postpone';
import { advance, describeRule } from './recurrence';
import type { List, Task } from './types';
import { fold } from './views';
import { isWaiting } from './waiting';
import { beginAt, clockText, lengthOf, lengthText, SNAP, type Span, spanOf } from './when';

/** What a list holds. Meetings are never moved; the others each have their own hours. */
export type Area = 'work' | 'meeting' | 'private' | 'workout';
/** Minutes after midnight. */
export type Hours = [from: number, to: number];
export type PlanRules = {
  /** 0 = Monday. */
  workDays: number[];
  work: Hours;
  lunch: Hours | null;
  /** Kept for workouts. Without it they go in private time. */
  sport: Hours | null;
  /** Private time on workdays, and on the other days. */
  evening: Hours;
  weekend: Hours;
  /** Minutes a workday for each important task that is coming up; 0 for none. */
  focus: number;
  /** Claude guesses how long a task takes that does not say so. */
  guess: boolean;
  /** What each list holds, by its id or 'inbox'. A list that is not here goes by its name. */
  areas: Record<string, Area>;
  /** The owner has looked them over. */
  seen: boolean;
};
export const DEFAULT_RULES: PlanRules = {
  workDays: [0, 1, 2, 3, 4],
  work: [480, 1020],
  lunch: [750, 780],
  sport: [360, 480],
  evening: [1020, 1320],
  weekend: [480, 1320],
  focus: 60,
  guess: true,
  areas: {},
  seen: false,
};

/** From a list's name, until the owner says what it holds. */
export function guessArea(name: string): Area {
  const n = fold(name);
  if (/meeting|spotkan/.test(n)) return 'meeting';
  if (/\bwork\b|\bpraca\b|office|studio|\bjob\b|\bfirma\b/.test(n)) return 'work';
  if (/sport|\bgym\b|fitness|workout|trening/.test(n)) return 'workout';
  return 'private';
}
const SPORT =
  /\b(gym|swim(ming)?|workout|jogging|yoga|silownia|basen|plywanie|bieganie|trening|joga)\b|[🏊🏋🏃🚴🧘]/u;
/** Tells what a task is, by its list. A workout in a private list is known by its name. */
export const areaBy =
  (rules: PlanRules, lists: Map<string, Pick<List, 'name'>>) =>
  (t: Pick<Task, 'list_id' | 'title'>): Area => {
    const list = lists.get(t.list_id ?? '');
    const area = rules.areas[list ? t.list_id! : 'inbox'] ?? guessArea(list?.name ?? '');
    return area === 'private' && SPORT.test(fold(t.title)) ? 'workout' : area;
  };
/** Something that takes place with others, whatever list it is in. */
export const CALL = /teams\.(microsoft|live)\.com|zoom\.us\/|meet\.google\.com|webex\.com/i;

export type Kind =
  'late' | 'slips' | 'today' | 'old' | 'missed' | 'past' | 'clash' | 'away' | 'hours' | 'full' | 'focus';
export type Option = { id: string; label: string };
/** One thing for the owner to decide. A suggestion is chosen from the start. */
export type Decision = {
  /** Where its answer is kept. */
  key: string;
  task: Task;
  kind: Kind;
  why: string;
  options: Option[];
  /** Less usual answers. */
  more: Option[];
  choice: string;
  /** The length to plan with, when the task does not say how long it takes. */
  guess: number | null;
  /** The time the owner chose instead; null without one, and not there when it cannot have one. */
  own?: string | null;
  /** An overlap after the planned days. */
  later?: boolean;
  /** What it is about, as quietId writes it, so that what may stay is not asked about again. */
  about?: string;
};
/** A task that simply gets a time on its own day, or where the owner asked for it. */
export type Rest = {
  task: Task;
  day: string;
  /** Nothing for a day too far off to look for a free time. */
  from: number | null;
  when: string;
  on: boolean;
  guess: number | null;
  /** The owner chose this time. */
  own?: boolean;
};
export type Mark = 'fixed' | 'kept' | 'placed' | 'focus';
export type Placed = {
  key: string;
  task: Task;
  title: string;
  day: string;
  from: number;
  to: number;
  area: Area;
  mark: Mark;
  /** Overlaps something else. */
  clash: boolean;
};
export type Load = { used: number; room: number };
export type DayPlan = {
  day: string;
  /** Nothing on a day without work. */
  work: Load | null;
  home: Load;
  blocks: Placed[];
  /** On this day, but without a time. */
  loose: Task[];
  /** The whole day, or several. */
  bars: Task[];
  lunch: Hours | null;
  /** Kept free because the owner asked for it. */
  free: Hours[];
};
export type Action =
  | { kind: 'move'; task: Task; span: Span }
  | { kind: 'close'; task: Task; status: 2 | -1 }
  | { kind: 'trash'; task: Task }
  /** On to its next time that is still to come. */
  | { kind: 'skip'; task: Task; to: Partial<Task> }
  | { kind: 'focus'; task: Task; span: Span };
/**
 * What the owner chose, by task: an option, a length after 'length:', or 'no' after 'time:' and 'focus:'.
 * After 'end:', 'done' or 'drop' for a task that nothing had to be decided about. After 'at:', the day and
 * minute the owner chose for it, as placeId writes them; that goes before every other answer.
 */
export type Answers = Record<string, string>;
/** Something the owner asked for that shapes the plan. It goes before the usual rules. */
export type Wish =
  | { kind: 'free'; day: string; hours: Hours }
  /** On one of these days, or where it already is when there are none; at this time, or within these hours. */
  | { kind: 'place'; task: string; days: string[]; at: number | null; hours: Hours | null }
  /** How full that part of a day may become, in percent. */
  | { kind: 'limit'; day: string; part: 'work' | 'private'; percent: number }
  /** Minutes between one thing and the next. */
  | { kind: 'pause'; minutes: number };
export type Plan = {
  days: DayPlan[];
  decisions: Decision[];
  rest: Rest[];
  notes: string[];
  actions: Action[];
  /** Tasks that do not say how long they take. */
  unsized: Task[];
};

/** How many days to look past the plan, for a free time and for tasks at the same time. */
export const BEYOND = 14;
/** How long a task takes that does not say so. Nothing in a plan is shorter than `SNAP`. */
export const usualLength = (minutes: number) => Math.max(SNAP, minutes || 30);
/** A small start, for a task that keeps slipping. */
const START = 30;
const FOCUS_DAYS = 28;
const LATE_FOR_LONG = 14;
const ORDER: Kind[] = [
  ...(['late', 'slips', 'today', 'missed', 'past', 'old'] as const),
  ...(['clash', 'away', 'hours', 'full', 'focus'] as const),
];
/** Kinds that have a way to stay as they are among their usual answers. */
const STAYS: Kind[] = ['old', 'clash', 'away', 'hours', 'full'];
const FOCUS = 'Focus: ';
export const focusTitle = (t: Pick<Task, 'title'>) => FOCUS + t.title;

export const overlap = (a: Hours, b: Hours) => Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0]));
/** Writing out a date is slow, and a plan names the same few days thousands of times. */
const once = <T>(name: (day: string) => T) => {
  const kept = new Map<string, T>();
  return (day: string) => {
    if (!kept.has(day)) kept.set(day, name(day));
    return kept.get(day)!;
  };
};
const short = once((day: string) =>
  fromDay(day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' }),
);
const long = once((day: string) => fromDay(day).toLocaleDateString('en-GB', { weekday: 'long' }));
const dayOfWeek = once(weekday);
export const isWorkday = (rules: PlanRules, day: string) => rules.workDays.includes(dayOfWeek(day));
/** What is never moved: it repeats, or others take part. */
export const isFixed = (t: Task, area: Area) => !!t.repeat_rule || area === 'meeting' || CALL.test(t.content);
/** The hours for an area on a day; none for work on a day off. */
export function hoursFor(rules: PlanRules, area: Area, day: string): Hours | null {
  const work = isWorkday(rules, day);
  if (area === 'work' || area === 'meeting') return work ? rules.work : null;
  return (area === 'workout' && rules.sport) || (work ? rules.evening : rules.weekend);
}
/** The days to plan. Once the working day is over, planning starts tomorrow. */
export function planDays(count: number, now: Date, rules: PlanRules): string[] {
  const today = dayKey(now);
  const over = now.getHours() * 60 + now.getMinutes() >= rules.work[1];
  const first = count === 1 || over ? addDays(today, 1) : today;
  return Array.from({ length: count }, (_, i) => addDays(first, i));
}
/** How full, in percent; null when that time is over. */
export const percent = (l: Load) => (l.room > 0 ? Math.round((l.used / l.room) * 100) : null);

/**
 * How full the work and the private time of a day are; of today only what is still to come. What lies
 * outside both counts by what it is, and a workout there counts nowhere.
 */
export function loadsOf(
  day: string,
  blocks: { from: number; to: number; area: Area }[],
  /** On this day, but without a time. */
  loose: { area: Area; length: number }[],
  rules: PlanRules,
  now: Date,
): Pick<DayPlan, 'work' | 'home' | 'lunch'> {
  const on = isWorkday(rules, day);
  const minute = now.getHours() * 60 + now.getMinutes();
  const left = (h: Hours): Hours =>
    day === dayKey(now) ? [Math.max(h[0], minute), Math.max(h[1], minute)] : h;
  const job = left(rules.work);
  const lunch = on && rules.lunch ? left(rules.lunch) : null;
  const home = left(on ? rules.evening : rules.weekend);
  const load = { work: 0, home: 0 };
  for (const b of blocks) {
    const h = left([b.from, b.to]);
    const inWork = on ? overlap(h, job) : 0;
    const inHome = overlap(h, home);
    load.work += inWork;
    load.home += inHome;
    const other = Math.max(0, h[1] - h[0] - inWork - inHome);
    if (b.area !== 'workout') load[on && b.area !== 'private' ? 'work' : 'home'] += other;
  }
  for (const it of loose)
    load[on && it.area !== 'private' && it.area !== 'workout' ? 'work' : 'home'] += it.length;
  return {
    work: on ? { used: load.work, room: job[1] - job[0] - (lunch ? overlap(job, lunch) : 0) } : null,
    home: { used: load.home, room: home[1] - home[0] },
    lunch: on ? rules.lunch : null,
  };
}

/** The task is already where it was asked for. */
function granted(t: Task, w: Place): boolean {
  const s = spanOf(t)!;
  if (w.days.length && !w.days.includes(s.from)) return false;
  if (!s.clock) return false;
  if (w.at !== null) return s.clock[0] === w.at;
  return !w.hours || (s.clock[0] >= w.hours[0] && s.clock[0] + lengthOf(s) <= w.hours[1]);
}

type Place = Extract<Wish, { kind: 'place' }>;
export const placeId = (day: string, from: number) => `${day}/${from}`;
/** A task at this time, and what is wrong with that: the task it overlaps, or a kind. */
export const quietId = (task: string, day: string, from: number, what: string) =>
  [task, placeId(day, from), what].join(' ');
/** How a plan names a day, and a time on it. */
function namesFor(today: string) {
  const dayName = once((day) =>
    day === today
      ? 'Today'
      : daysBetween(today, day) < 7
        ? fromDay(day).toLocaleDateString('en-GB', { weekday: 'short' })
        : `${short(day)} ${fromDay(day).toLocaleDateString('en-GB', { month: 'short' })}`,
  );
  const slotText = (s: Goal) =>
    s.from === null ? `${dayName(s.day)}, no time yet` : `${dayName(s.day)} ${clockText(s.from)}`;
  return { dayName, slotText };
}

type Item = {
  task: Task;
  area: Area;
  length: number;
  /** The task says itself how long it takes. */
  known: boolean;
  /** The day it is wanted on. */
  own: string;
  late: boolean;
  /** Why it needs a decision; null when it only needs a time. */
  kind: Kind | null;
  why: string;
  /** Where the owner asked for it, and which of several comes first. */
  wish?: Place & { order: number };
  /** After the planned days: only asked about when it overlaps something. */
  later?: boolean;
  about?: string;
};
type Slot = { day: string; from: number };
/** A day without a time when it is too far off to look for one. */
type Goal = { day: string; from: number | null };
/** Time for an important task on a day: ahead of the other tasks, or in what they leave free. */
type Focus = { task: Task; day: string; early: boolean };
type Draft = Omit<Plan, 'notes' | 'unsized'> & { where: Map<string, string | null> };

type Input = {
  /** Open tasks. */
  tasks: Task[];
  now: Date;
  days: string[];
  rules: PlanRules;
  areaOf: (t: Task) => Area;
  putOffs: Map<string, PutOff>;
  answers: Answers;
  /** Minutes for a task that does not say how long it takes. */
  usual: number;
  /** Better guesses for some of these, by task. */
  guesses?: Map<string, number>;
  wishes?: Wish[];
  /** What may stay as it is, as quietId writes it. */
  quiet?: Set<string>;
};
export function makePlan(input: Input): Plan {
  const { tasks, now, answers, wishes = [] } = input;
  const today = dayKey(now);
  const minute = now.getHours() * 60 + now.getMinutes();
  /** The times the owner chose by hand, as long as they are still to come. */
  const own = new Map<string, Place & { at: number }>();
  for (const { id } of tasks) {
    const [day, from] = (answers[`at:${id}`] ?? '').split('/');
    if (day && (day > today || (day === today && Number(from) >= minute)))
      own.set(id, { kind: 'place', task: id, days: [day], at: Number(from), hours: null });
  }
  if (!own.size) return propose(input);
  const others = Object.entries(answers).filter(([key]) => !own.has(key.replace(/^end:/, '')));
  const go = (but?: string) => {
    const mine = [...own.values()].filter((w) => w.task !== but);
    const asked = wishes.filter((w) => w.kind !== 'place' || !mine.some((m) => m.task === w.task));
    return propose({ ...input, answers: Object.fromEntries(others), wishes: [...mine, ...asked] });
  };
  const plan = go();
  const { slotText } = namesFor(today);
  for (const r of plan.rest) if (own.has(r.task.id)) r.own = true;
  // What was asked about a task stays in its place, with the suggestion still there to go back to.
  for (const [id, w] of own) {
    const before = go(id).decisions;
    const i = before.findIndex((d) => d.key === id);
    if (i < 0) continue;
    const now = plan.decisions.find((d) => d.key === id) ?? plan.rest.find((r) => r.task.id === id);
    const rest = plan.decisions.filter((d) => d.key !== id);
    const above = before.slice(0, i).findLast((d) => rest.some((o) => o.key === d.key));
    rest.splice(above ? rest.findIndex((o) => o.key === above.key) + 1 : 0, 0, {
      ...before[i]!,
      choice: 'own',
      own: slotText({ day: w.days[0]!, from: w.at }),
      guess: now?.guess ?? null,
    });
    plan.decisions = rest;
    plan.rest = plan.rest.filter((r) => r.task.id !== id);
  }
  return plan;
}
/** The plan by the rules, with what was asked for. */
function propose({
  tasks: all,
  now,
  days,
  rules,
  areaOf,
  putOffs,
  answers,
  usual,
  guesses,
  wishes = [],
  quiet,
}: Input): Plan {
  /** What someone else does takes none of the owner's time. */
  const tasks = all.filter((t) => !isWaiting(t));
  const today = dayKey(now);
  const minute = now.getHours() * 60 + now.getMinutes();
  const [first, last] = [days[0]!, days.at(-1)!];
  const ahead = [...days, ...Array.from({ length: BEYOND }, (_, i) => addDays(last, i + 1))];
  /** How often it was postponed to the date it has now. */
  const slipped = (t: Task) => putOffs.get(t.id)?.now.length ?? 0;
  /** The hours for an area that are still to come. */
  const window = (area: Area, day: string): Hours | null => {
    const h = hoursFor(rules, area, day);
    if (!h || day !== today) return h;
    const from = Math.max(h[0], Math.ceil(minute / SNAP) * SNAP);
    return from < h[1] ? [from, h[1]] : null;
  };
  const { dayName, slotText } = namesFor(today);

  // --- What the owner asked for ------------------------------------------------------------------
  const asked = new Map<string, NonNullable<Item['wish']>>();
  const limits = wishes.filter((w) => w.kind === 'limit');
  /** Kept free, by day. */
  const spare = new Map<string, Hours[]>();
  let pause = 0;
  for (const [order, w] of wishes.entries()) {
    if (w.kind === 'place') asked.set(w.task, { ...w, order });
    if (w.kind === 'free') spare.set(w.day, [...(spare.get(w.day) ?? []), w.hours]);
    if (w.kind === 'pause') pause = w.minutes;
  }
  const kept = (day: string, h: Hours) => (spare.get(day) ?? []).some((f) => overlap(f, h) > 0);

  // --- What there is ---------------------------------------------------------------------------
  const fixed: Task[] = [];
  const missed: Task[] = [];
  const past: Task[] = [];
  /** Tasks with a time of their own, and those that need one. */
  const timed: Item[] = [];
  const open: Item[] = [];
  /** Asked for to be closed, though nothing had to be decided about them. */
  const ended: Action[] = [];
  const unsized: Task[] = [];
  const item = (task: Task, area: Area, own: string, more: Partial<Item> = {}): Item => {
    const span = spanOf(task);
    const said = (span?.clock && lengthOf(span)) || task.estimate_minutes || 0;
    if (!said && !more.later) unsized.push(task);
    const length = Math.max(
      SNAP,
      Number(answers[`length:${task.id}`]) || said || guesses?.get(task.id) || usual,
    );
    return { task, area, length, known: !!said, own, late: false, kind: null, why: '', ...more };
  };
  for (const t of tasks) {
    if (t.kind === 'note' || t.status !== 0) continue;
    const area = areaOf(t);
    const wish = asked.get(t.id);
    const end = answers[`end:${t.id}`];
    if (!t.start_at || !t.due_at) {
      if (end) ended.push({ kind: 'close', task: t, status: end === 'done' ? 2 : -1 });
      else if (wish) open.push(item(t, area, wish.days[0] ?? first, { wish }));
      continue;
    }
    // Meetings that take the whole day do not take up time.
    if (area === 'meeting' && t.all_day) continue;
    const late = isOverdue(t, now);
    if (t.repeat_rule) {
      fixed.push(t);
      if (late) missed.push(t);
      continue;
    }
    if (!t.all_day && (area === 'meeting' || CALL.test(t.content))) {
      fixed.push(t);
      if (late) past.push(t);
      continue;
    }
    const day = startDay(t)!;
    const due = lastDay(t)!;
    const slips = slipped(t);
    const was = `Due ${dateText(due, today)}${slips ? `, postponed ${times(slips)}` : ''}`;
    const over = hoursFor(rules, area, today);
    /** Where the owner asked for it, and else here. */
    const wanted = (own: string) => ({ own: wish?.days[0] ?? own, wish });
    if (late) {
      const old = daysBetween(due, today) >= LATE_FOR_LONG && t.priority <= 1;
      const kind = old ? 'old' : slips >= RETHINK ? 'slips' : 'late';
      open.push(item(t, area, first, { late, kind, why: was, ...wanted(first) }));
    } else if (due === today && first > today && t.all_day && (!over || minute >= over[1])) {
      const kind = slips >= RETHINK ? 'slips' : 'today';
      const why = slips ? was : 'Due today, and still open';
      open.push(item(t, area, first, { late: true, kind, why, ...wanted(first) }));
    } else if (end) ended.push({ kind: 'close', task: t, status: end === 'done' ? 2 : -1 });
    else if (day !== due) fixed.push(t);
    else if (wish && !granted(t, wish))
      open.push(item(t, area, day, wanted(days.includes(day) ? day : first)));
    else if (!t.all_day)
      ahead.includes(day)
        ? timed.push(item(t, area, day, { wish, later: !days.includes(day) }))
        : fixed.push(t);
    else if (days.includes(day))
      open.push(item(t, area, day, slips >= RETHINK ? { kind: 'slips', why: was } : {}));
  }
  /** A task that stays where it is also keeps its own end, however soon that is. */
  const asIs = ({ task, length }: Item) =>
    (!answers[`length:${task.id}`] && lengthOf(spanOf(task)!)) || length;
  const there = spread(fixed, first, ahead.at(-1)!);
  /** Who chooses a time first: what was asked for, what matters most, then what was put off most often. */
  const rank = (a: Item, b: Item) =>
    (a.wish?.order ?? wishes.length) - (b.wish?.order ?? wishes.length) ||
    b.task.priority - a.task.priority ||
    slipped(b.task) - slipped(a.task) ||
    Number(b.late) - Number(a.late) ||
    a.own.localeCompare(b.own) ||
    a.task.sort_order - b.task.sort_order;
  timed.sort(rank);

  /** One go at the plan, with this focus time. */
  const run = (focus: Focus[]): Draft => {
    const busy = new Map<string, Hours[]>(ahead.map((d) => [d, []]));
    const blocks: Placed[] = [];
    /** What takes up time, also after the planned days. */
    const taken: { task: Task; day: string; from: number; to: number }[] = [];
    const loose = new Map<string, Item[]>(days.map((d) => [d, []]));
    const actions: Action[] = [];
    const decisions: Decision[] = [];
    const rest: Rest[] = [];
    const where = new Map<string, string | null>();

    const add = (
      task: Task,
      title: string,
      area: Area,
      mark: Mark,
      day: string,
      from: number,
      len: number,
    ) => {
      const to = Math.min(1440, from + len);
      if (len) {
        busy.get(day)?.push([from, to]);
        taken.push({ task, day, from, to });
      }
      if (days.includes(day))
        blocks.push({
          key: `${task.id}/${day}/${from}`,
          task,
          title,
          day,
          from,
          to,
          area,
          mark,
          clash: false,
        });
    };
    const hit = (day: string, from: number, len: number) =>
      kept(day, [from, from + len]) ||
      busy.get(day)!.some((b) => overlap(b, [from - pause, from + len + pause]) > 0);
    /** What the owner allows of this part of the day, when this much more would be too much. */
    const tight = (day: string, area: Area, length: number) => {
      const part = area === 'work' || area === 'meeting' ? 'work' : 'private';
      const most = limits.findLast((l) => l.day === day && l.part === part);
      if (!most || !days.includes(day)) return null;
      const held = loose.get(day)!;
      const on = blocks.filter((b) => b.day === day);
      const load = loadsOf(day, on, held, rules, now)[part === 'work' ? 'work' : 'home'];
      return load && load.used + length > (load.room * most.percent) / 100 ? most : null;
    };
    /** The first free time on one of these days, in the hours for it. */
    const find = (area: Area, length: number, on: string[], within?: Hours): Slot | null => {
      for (const day of on) {
        if (tight(day, area, length)) continue;
        const w = within ?? window(area, day);
        const lunch = area === 'work' ? rules.lunch : null;
        for (let m = w?.[0] ?? 0; w && m + length <= w[1]; m += SNAP)
          if (!hit(day, m, length) && !(lunch && overlap(lunch, [m, m + length]))) return { day, from: m };
      }
      return null;
    };

    /** The time the owner asked for; null when it is taken. */
    const seek = ({ area, own, length, wish }: Item): Goal | null => {
      if (wish!.at !== null) return { day: own, from: wish!.at };
      if (own > ahead.at(-1)!) return { day: own, from: null };
      const { days: named, hours } = wish!;
      const on = named.length ? named.filter((d) => ahead.includes(d)) : ahead.slice(ahead.indexOf(own));
      if (!hours) return find(area, length, on);
      for (const day of on) {
        const usually = window(area, day);
        const both: Hours | null = usually && [
          Math.max(usually[0], hours[0]),
          Math.min(usually[1], hours[1]),
        ];
        const from = day === today ? Math.max(hours[0], Math.ceil(minute / SNAP) * SNAP) : hours[0];
        // Their own words go before the usual hours, where the two do not go together.
        const s = find(area, length, [day], both && both[1] - both[0] >= length ? both : [from, hours[1]]);
        if (s) return s;
      }
      return null;
    };
    const limitText = (l: { day: string; part: string; percent: number }) =>
      `${long(l.day)}’s ${l.part} time is kept to ${l.percent}%`;
    /** Why a task has no place on its own day. */
    const noRoom = ({ area, own, length, wish }: Item) => {
      const most = days.includes(own) && tight(own, area, length);
      if (most) return limitText(most);
      if (wish && (wish.hours || wish.days.length > 1)) {
        const where = wish.days.length > 1 ? 'on the days you asked for' : `on ${long(own)}`;
        const within = wish.hours ? `, ${clockText(wish.hours[0])}–${clockText(wish.hours[1])}` : '';
        return `No free ${lengthText(length)} ${where}${within}`;
      }
      if (!hoursFor(rules, area, own)) return `${long(own)} is not a workday`;
      const w = window(area, own);
      let left = 0;
      for (let m = w?.[0] ?? 0; w && m < w[1]; m += SNAP)
        if (find(area, SNAP, [own], [m, m + SNAP])) left += SNAP;
      const on = own === today ? 'today' : `on ${long(own)}`;
      if (left >= length) return `No free ${lengthText(length)} in one piece ${on}`;
      return `${left ? `Only ${lengthText(left)} of` : 'No'} ${area} time left ${on}`;
    };

    for (const b of there.blocks) {
      // A repeat that was missed is decided on; only its next times take up the days.
      if (!b.ghost && missed.includes(b.task)) continue;
      const len = hasDuration(b.task) ? lengthOf(spanOf(b.task)!) : 0;
      add(b.task, b.task.title, areaOf(b.task), 'fixed', b.day, b.from, len);
    }
    const queue: Item[] = [...open];
    /** Times the owner named themselves: everything else makes way for these. */
    const named = open.flatMap(({ task: t, wish, own, length }) => {
      const said = answers[t.id] ?? 'move';
      if (!wish || wish.at === null || said !== 'move' || answers[`time:${t.id}`] === 'no') return [];
      const [from, to] = [wish.at, wish.at + length];
      busy.get(own)?.push([from, to]);
      return [{ task: t, day: own, from, to }];
    });
    for (const it of timed) {
      const from = spanOf(it.task)!.clock![0];
      const length = asIs(it);
      const own: Hours = [from, from + length];
      const h = hoursFor(rules, it.area, it.own);
      const when = slotText({ day: it.own, from });
      const about = (what: string) => quietId(it.task.id, it.own, from, what);
      /** Asked about, unless it may stay; an answer of today can still be changed. */
      const asks = (what: string) => !!answers[it.task.id] || !quiet?.has(about(what));
      const other = [...taken, ...named].find(
        (b) => b.day === it.own && overlap([b.from, b.to], own) > 0 && asks(b.task.id),
      );
      const most = tight(it.own, it.area, length);
      const wrong: (false | null | undefined | [Kind, string])[] = [
        !!other && ['clash', `${when}, at the same time as ${other.task.title}`],
        !it.later && kept(it.own, own) && ['away', `Set for ${when}, in time you keep free`],
        !it.later &&
          it.area !== 'workout' &&
          (!h || from < h[0] || own[1] > h[1]) && ['hours', `Set for ${when}, outside your ${it.area} time`],
        !it.later && most && ['away', `Set for ${when}, but ${limitText(most)}`],
      ];
      const why = it.wish ? null : wrong.find((x) => !!x && (x[0] === 'clash' || asks(x[0])));
      if (why)
        queue.push({
          ...it,
          kind: why[0],
          why: why[1],
          about: about(why[0] === 'clash' ? other!.task.id : why[0]),
        });
      if (why && answers[it.task.id] !== 'leave') continue;
      // The owner gave it another length.
      const span = beginAt(it.own, from, length);
      const longer = answers[`length:${it.task.id}`] && it.known && lengthOf(spanOf(it.task)!) !== length;
      add(it.task, it.task.title, it.area, longer ? 'placed' : 'kept', it.own, from, length);
      if (longer) actions.push({ kind: 'move', task: it.task, span });
    }
    actions.push(...ended);
    const concentrate = (early: boolean) => {
      for (const { task: t, day } of focus.filter((f) => f.early === early)) {
        const s = find('work', rules.focus, [day]);
        if (!s) continue;
        add(t, focusTitle(t), 'work', 'focus', day, s.from, rules.focus);
        actions.push({ kind: 'focus', task: t, span: beginAt(day, s.from, rules.focus) });
      }
    };

    /** Gives a task its place, or asks about it. */
    const settle = (it: Item) => {
      const { task: t, area } = it;
      const put = (s: Goal, len: number) => {
        if (s.from === null) return untimed(s.day);
        add(t, t.title, area, 'placed', s.day, s.from, len);
        actions.push({ kind: 'move', task: t, span: beginAt(s.day, s.from, len) });
        where.set(t.id, s.day);
      };
      const untimed = (day: string) => {
        loose.get(day)?.push(it);
        if (day !== startDay(t) || !t.all_day)
          actions.push({ kind: 'move', task: t, span: { from: day, to: day, clock: null } });
        where.set(t.id, null);
      };
      const goal = it.wish ? seek(it) : null;
      const free: Goal | null =
        goal ?? find(area, it.length, ahead.slice(Math.max(0, ahead.indexOf(it.own))));
      if (!it.kind && free && (it.wish ? goal : free.day === it.own)) {
        const on = answers[`time:${t.id}`] !== 'no';
        const guess = it.known || free.from === null ? null : it.length;
        rest.push({ task: t, ...free, when: slotText(free), on, guess });
        if (on) return put(free, it.length);
        where.set(t.id, free.day);
        // It stays where it was.
        const [day, clock] = [startDay(t), spanOf(t)?.clock];
        if (!day || !loose.has(day)) return;
        if (clock) add(t, t.title, area, 'kept', day, clock[0], asIs(it));
        else loose.get(day)!.push(it);
        return;
      }
      const kind = it.kind ?? 'full';
      const less = kind === 'slips' && it.length > START && !it.wish;
      const soon = less ? find(area, START, ahead.slice(ahead.indexOf(it.own))) : null;
      const after = ahead.slice(days.length).find((d) => hoursFor(rules, area, d)) ?? addDays(last, 1);
      const move = free && { id: 'move', label: slotText(free) };
      const leave = { id: 'leave', label: 'Leave it' };
      const drop = { id: 'drop', label: 'Drop it' };
      const done = { id: 'done', label: 'Already done' };
      const options = (
        {
          old: [leave, move, done, drop],
          clash: [move, leave],
          away: [move, leave],
          hours: [move, leave],
          full: [move, { id: 'keep', label: `Keep on ${dayName(it.own)}` }],
        } as Partial<Record<Kind, (Option | null)[]>>
      )[kind] ?? [
        move,
        soon && { id: 'short', label: `Only ${lengthText(START)}, ${slotText(soon)}` },
        done,
        drop,
      ];
      const usualOnes = options.filter((o) => !!o);
      const near = it.later ? [] : days;
      const more = [
        ...near
          .filter((d) => window(area, d) && d !== free?.day && (kind !== 'full' || d !== it.own))
          .map((d) => ({ id: `day:${d}`, label: `On ${d === today ? 'today' : short(d)}` })),
        ...(it.later ? [] : [{ id: 'later', label: `On ${short(after)}, no time yet` }]),
        ...[done, drop, leave].filter((o) => !usualOnes.includes(o) && !(kind === 'full' && o === leave)),
      ];
      const said = answers[t.id] === 'leave' && kind === 'full' ? 'keep' : answers[t.id];
      const choice =
        [...usualOnes, ...more].find((o) => o.id === said)?.id ??
        // Nothing free anywhere: it stays as it is until the owner says otherwise.
        (free || STAYS.includes(kind) ? usualOnes[0]!.id : 'leave');
      const takesTime = choice === 'move' || choice.startsWith('day:');
      decisions.push({
        key: t.id,
        task: t,
        kind,
        why: kind !== 'full' ? it.why : noRoom(it),
        options: usualOnes,
        more,
        choice,
        guess: it.known || !takesTime || (choice === 'move' && free?.from === null) ? null : it.length,
        own: null,
        later: it.later,
        about: it.about,
      });
      if (choice === 'move') put(free!, it.length);
      else if (choice === 'short') put(soon!, START);
      else if (choice === 'later') untimed(after);
      else if (choice === 'keep') untimed(it.own);
      else if (choice.startsWith('day:')) {
        const day = choice.slice(4);
        const s = find(area, it.length, [day]);
        if (s) put(s, it.length);
        else untimed(day);
      } else if (choice === 'done' || choice === 'drop')
        actions.push({ kind: 'close', task: t, status: choice === 'done' ? 2 : -1 });
      else if (choice !== said && ['clash', 'away', 'hours'].includes(kind))
        add(t, t.title, area, 'kept', it.own, spanOf(t)!.clock![0], asIs(it));
    };
    queue.sort(rank);
    queue.filter((it) => it.wish).forEach(settle);
    concentrate(true);
    queue.filter((it) => !it.wish).forEach(settle);
    concentrate(false);

    // --- Repeats and meetings that went by -------------------------------------------------------
    for (const t of missed) {
      const step = (x: Task) => advance({ ...x, repeat_from: 'due' }, now);
      let next = step(t);
      // Today's time may have gone by as well.
      if (next && isOverdue({ ...t, ...next }, now)) next = step({ ...t, ...next });
      const options = [
        next && { id: 'skip', label: `Skip to ${dayName(startDay({ ...t, ...next })!)}` },
        { id: 'done', label: 'Done' },
        { id: 'leave', label: 'Leave it' },
      ].filter((o) => !!o);
      const choice = options.find((o) => o.id === answers[t.id])?.id ?? (next ? 'skip' : 'leave');
      const why = `${describeRule(t.repeat_rule)}, last due ${dateText(lastDay(t)!, today)}`;
      decisions.push({ key: t.id, task: t, kind: 'missed', why, options, more: [], choice, guess: null });
      if (choice === 'skip') actions.push({ kind: 'skip', task: t, to: next! });
      if (choice === 'done') actions.push({ kind: 'close', task: t, status: 2 });
    }
    for (const t of past) {
      const options = [
        { id: 'done', label: 'It took place' },
        { id: 'trash', label: 'Delete it' },
        { id: 'leave', label: 'Leave it' },
      ];
      const choice = options.find((o) => o.id === answers[t.id])?.id ?? 'done';
      const span = spanOf(t)!;
      const why = `${dateText(span.from, today)}, ${clockText(span.clock![0])}`;
      decisions.push({ key: t.id, task: t, kind: 'past', why, options, more: [], choice, guess: null });
      if (choice === 'done') actions.push({ kind: 'close', task: t, status: 2 });
      if (choice === 'trash') actions.push({ kind: 'trash', task: t });
    }

    // --- How full each day is --------------------------------------------------------------------
    const plans = days.map((day): DayPlan => {
      const own = blocks.filter((b) => b.day === day).sort((a, b) => a.from - b.from);
      for (const b of own) b.clash = own.some((o) => o !== b && overlap([o.from, o.to], [b.from, b.to]) > 0);
      const held = loose.get(day)!;
      const { work, home, lunch } = loadsOf(day, own, held, rules, now);
      return {
        day,
        work,
        home,
        blocks: own,
        loose: held.map((it) => it.task),
        bars: there.bars.filter((b) => b.from <= day && b.to >= day).map((b) => b.task),
        lunch,
        free: spare.get(day) ?? [],
      };
    });
    decisions.sort(
      (a, b) =>
        Number(a.later ?? false) - Number(b.later ?? false) || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind),
    );
    rest.sort((a, b) => a.day.localeCompare(b.day) || (a.from ?? 1440) - (b.from ?? 1440));
    return { days: plans, decisions, rest, actions, where };
  };

  // --- Focus time: only where it pushes nothing else away ----------------------------------------
  const notes: string[] = [];
  const plainRun = run([]);
  const wanted = tasks
    .filter((t) => {
      const due = t.due_at && lastDay(t);
      return (
        rules.focus > 0 &&
        due &&
        !asked.has(t.id) &&
        !answers[`end:${t.id}`] &&
        t.priority === 5 &&
        t.progress < 50 &&
        t.kind !== 'note' &&
        !t.repeat_rule &&
        due > last &&
        due <= addDays(today, FOCUS_DAYS) &&
        areaOf(t) === 'work' &&
        !t.title.startsWith(FOCUS)
      );
    })
    .sort((a, b) => a.due_at!.localeCompare(b.due_at!))
    .slice(0, 3);
  const focus: Focus[] = [];
  let best = plainRun;
  const about: Decision[] = [];
  for (const [i, t] of wanted.entries()) {
    const on = days.filter(
      (d) =>
        window('work', d) &&
        !tasks.some((x) => x.status === 0 && x.title === focusTitle(t) && startDay(x) === d),
    );
    if (!on.length) continue;
    const said = answers[`focus:${t.id}`];
    const yes = said ? said !== 'no' : i < 2;
    const got: string[] = [];
    if (yes)
      for (const day of on)
        for (const early of [true, false]) {
          const tried = run([...focus, { task: t, day, early }]);
          const count = (d: Draft) => d.actions.filter((a) => a.kind === 'focus').length;
          if (count(tried) <= count(best)) continue;
          if ([...plainRun.where].some(([id, d]) => tried.where.get(id) !== d)) continue;
          focus.push({ task: t, day, early });
          got.push(day);
          best = tried;
          break;
        }
    if (yes && !got.length) {
      if (on.length === days.filter((d) => window('work', d)).length)
        notes.push(`No room for focus time on ${t.title}`);
      continue;
    }
    const listed = got.length && got.length < on.length ? got : on.length === 1 ? on : [];
    const names = listed.map(dayName).join(', ').replace('Today', 'today') || 'each workday';
    about.push({
      key: `focus:${t.id}`,
      task: t,
      kind: 'focus',
      why: `High priority, due ${dateText(lastDay(t)!, today)}, ${t.progress}% done`,
      options: [
        {
          id: 'yes',
          label: `${lengthText(rules.focus)}${listed.length ? ':' : ''} ${names}`,
        },
        { id: 'no', label: 'Not now' },
      ],
      more: [],
      choice: yes ? 'yes' : 'no',
      guess: null,
    });
  }

  // --- Worth knowing -----------------------------------------------------------------------------
  for (const d of best.days) {
    d.blocks.forEach((a, i) => {
      const when = `${dayName(d.day)} ${clockText(a.from)}`;
      d.blocks.slice(i + 1).forEach((b) => {
        if (overlap([a.from, a.to], [b.from, b.to]) > 0)
          notes.push(`${dayName(d.day)} ${clockText(b.from)}: ${a.title} and ${b.title} overlap`);
      });
      if (a.mark === 'fixed' && kept(d.day, [a.from, a.to]))
        notes.push(`${when}: ${a.title} is in time you keep free`);
      const h = hoursFor(rules, a.area, d.day);
      if (a.mark === 'placed' && asked.has(a.task.id) && a.area !== 'workout')
        if (!h || a.from < h[0] || a.to > h[1])
          notes.push(`${when}: ${a.title} is outside your ${a.area} time, as you asked`);
    });
    const eats = d.lunch && d.blocks.find((b) => overlap([b.from, b.to], d.lunch!) > 0);
    if (eats) notes.push(`${dayName(d.day)}: ${eats.title} runs into lunch`);
  }
  // After the planned days only what cannot be moved is told: the rest is asked about.
  const set = there.blocks
    .filter((b) => b.day > last && hasDuration(b.task))
    .map((b) => ({ ...b, to: b.from + lengthOf(spanOf(b.task)!) }));
  set.forEach((a, i) => {
    for (const b of set.slice(i + 1)) {
      const often = a.task.repeat_rule && b.task.repeat_rule;
      if (often || a.day !== b.day || !overlap([a.from, a.to], [b.from, b.to])) continue;
      const from = clockText(Math.max(a.from, b.from));
      notes.push(`${dayName(a.day)} ${from}: ${a.task.title} and ${b.task.title} overlap`);
    }
  });
  const { where: _, ...out } = best;
  const [soon, later] = [out.decisions.filter((d) => !d.later), out.decisions.filter((d) => d.later)];
  return { ...out, decisions: [...soon, ...about, ...later], notes, unsized };
}
