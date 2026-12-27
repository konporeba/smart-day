/** The days as they are now, before anyone plans anything. Plan shows how they could become. */
import { spread } from './calendar';
import { addDays, dayKey, daysBetween, hasDuration, lastDay, startDay } from './dates';
import {
  type Area,
  type DayPlan,
  type Hours,
  hoursFor,
  isFixed,
  loadsOf,
  overlap,
  type Plan,
  type PlanRules,
} from './planner';
import type { Task } from './types';
import { isWaiting } from './waiting';
import { beginAt, lengthOf, SNAP, type Span } from './when';

export type Ground = {
  /** Open tasks. */
  tasks: Task[];
  rules: PlanRules;
  areaOf: (t: Pick<Task, 'list_id' | 'title'>) => Area;
  /** Minutes for a task that does not say how long it takes. */
  usual: number;
  now: Date;
};
export type Timed = { task: Task; from: number; to: number; area: Area };
export type Today = Pick<DayPlan, 'day' | 'work' | 'home' | 'lunch'> & {
  timed: Timed[];
  /** On this day, but without a time. `known`: the task says itself how long it takes. */
  loose: { task: Task; area: Area; length: number; known: boolean }[];
  /** The whole day, or several. */
  bars: Task[];
};
const minuteOf = (d: Date) => d.getHours() * 60 + d.getMinutes();

export function daysNow(from: string, to: string, { tasks, rules, areaOf, usual, now }: Ground): Today[] {
  const there = spread(
    // Meetings that take the whole day do not take up time, and neither does what someone else does.
    tasks.filter(
      (t) => t.kind !== 'note' && t.status === 0 && !isWaiting(t) && !(t.all_day && areaOf(t) === 'meeting'),
    ),
    from,
    to,
  );
  const single = (t: Task) => t.all_day && !t.repeat_rule && startDay(t) === lastDay(t);
  return Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => {
    const day = addDays(from, i);
    const timed = there.blocks
      .filter((b) => b.day === day)
      .map(({ task, from: start, to: end }) => {
        const area = areaOf(task);
        const length = hasDuration(task)
          ? end - start
          : task.estimate_minutes || (isFixed(task, area) ? 0 : usual);
        return { task, area, from: start, to: Math.min(1440, start + length) };
      })
      .sort((a, b) => a.from - b.from);
    const all = there.bars.filter((b) => b.from <= day && b.to >= day).map((b) => b.task);
    const loose = all.filter(single).map((task) => ({
      task,
      area: areaOf(task),
      length: task.estimate_minutes || usual,
      known: !!task.estimate_minutes,
    }));
    return {
      ...{ day, timed, loose, bars: all.filter((t) => !single(t)) },
      ...loadsOf(day, timed, loose, rules, now),
    };
  });
}

/** The parts of these hours with nothing in them, from now on. */
export function gaps(hours: Hours | null, taken: Hours[], day: string, now: Date, least = SNAP): Hours[] {
  if (!hours || day < dayKey(now)) return [];
  let at = day === dayKey(now) ? Math.max(hours[0], Math.ceil(minuteOf(now) / SNAP) * SNAP) : hours[0];
  const out: Hours[] = [];
  const upTo = (end: number) => end - at >= least && out.push([at, end]);
  for (const [a, b] of [...taken].sort((x, y) => x[0] - y[0])) {
    if (b <= at || a >= hours[1]) continue;
    upTo(a);
    at = Math.max(at, Math.ceil(b / SNAP) * SNAP);
  }
  upTo(hours[1]);
  return out;
}
/** When there is time for something of this kind on a day. */
export function freeOn(d: Today, area: Area, { rules, now }: Ground, least = SNAP): Hours[] {
  const taken = d.timed.map((b): Hours => [b.from, b.to]);
  if (area === 'work' && rules.lunch) taken.push(rules.lunch);
  return gaps(hoursFor(rules, area, d.day), taken, d.day, now, least);
}
/** The next times this fits: two a day at most, so that there is a choice of days. */
export function openings(area: Area, length: number, from: string, ground: Ground, most = 6): Span[] {
  const out: Span[] = [];
  for (const d of daysNow(from, addDays(from, 13), ground)) {
    const starts = freeOn(d, area, ground, length).flatMap(([a, b]) =>
      b - a >= 3 * length ? [a, b - length] : [a],
    );
    out.push(...starts.slice(0, 2).map((m) => beginAt(d.day, m, length)));
    if (out.length >= most) break;
  }
  return out.slice(0, most);
}
/** Times to choose from for a task on a day, with the other tasks where the plan puts them. */
export function timesOn(
  day: string,
  task: Task,
  length: number,
  { days, actions }: Pick<Plan, 'days' | 'actions'>,
  ground: Ground,
  most = 8,
): number[] {
  const { rules, now } = ground;
  const area = ground.areaOf(task);
  const planned = days.find((d) => d.day === day);
  const taken: Hours[] = [];
  if (planned) {
    for (const b of planned.blocks) if (b.task.id !== task.id) taken.push([b.from, b.to]);
    taken.push(...planned.free);
  } else {
    const gone = new Set([task.id, ...actions.filter((a) => a.kind !== 'focus').map((a) => a.task.id)]);
    const tasks = ground.tasks.filter((t) => !gone.has(t.id));
    for (const b of daysNow(day, day, { ...ground, tasks })[0]!.timed) taken.push([b.from, b.to]);
    for (const a of actions)
      if (a.kind === 'move' && a.task.id !== task.id && a.span.clock && a.span.from === day)
        taken.push([a.span.clock[0], a.span.clock[0] + lengthOf(a.span)]);
  }
  if (area === 'work' && rules.lunch) taken.push(rules.lunch);
  const all = gaps(hoursFor(rules, area, day), taken, day, now, length).flatMap(([from, to]) => {
    const starts = [from];
    // The whole hours after it.
    for (let m = Math.floor(from / 60) * 60 + 60; m + length <= to; m += 60) starts.push(m);
    return starts;
  });
  const step = (all.length - 1) / (most - 1);
  return all.length <= most ? all : Array.from({ length: most }, (_, i) => all[Math.round(i * step)]!);
}
/** Why a time does not suit what it is for; null when it does. */
export function misplaced(
  { day, from, to }: { day: string; from: number; to: number },
  area: Area,
  rules: PlanRules,
): string | null {
  const h = hoursFor(rules, area, day);
  if (h && from >= h[0] && to <= h[1]) return null;
  const work = area === 'work' || area === 'meeting';
  if (work) return h ? 'outside work hours' : 'on a day off';
  const job = hoursFor(rules, 'work', day);
  if (job && overlap(job, [from, to])) return 'in work hours';
  // A workout may also go in private time.
  const home = hoursFor(rules, 'private', day)!;
  return area === 'workout' && from >= home[0] && to <= home[1] ? null : 'outside private time';
}
