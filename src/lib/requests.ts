/** What the owner types on the Plan page: "keep Tuesday evening free". Claude reads it, and this checks what it made of it. */
import type { Data } from '@/data';
import { NoAnswer, reasonOf } from './ask';
import { addDays, dayKey, daysBetween, fromDay, lastDay, startDay } from './dates';
import { demo, newId } from './db';
import { displayName } from './list-icons';
import { describe, named, naming } from './lookups';
import { groundOf } from './offers';
import { type Answers, type Hours, isFixed, type Kind, percent, type Plan, type Wish } from './planner';
import type { Ask, Heard } from './planning';
import { isDay, minutes } from './screenshot';
import { supabase } from './sync';
import type { Task } from './types';
import { isWaiting } from './waiting';
import { clockText, lengthText, SNAP } from './when';

/** One thing that was asked for. Its text goes without the day, when it is about one. */
export type Part = { text: string; wish?: Wish; answers?: Answers };
export type Request = {
  id: string;
  said: string;
  /** The day it was made on. */
  on: string;
  parts: Part[];
};
export type Outcome = {
  request: Request | null;
  /** Earlier requests that no longer hold. */
  replaced: string[];
  /** What was left out, and why. */
  not: string[];
  question: boolean;
};

export const wishesOf = (all: Request[]) => all.flatMap((r) => r.parts.flatMap((p) => p.wish ?? []));
export const answersOf = (all: Request[]): Answers =>
  Object.assign({}, ...all.flatMap((r) => r.parts.map((p) => p.answers)));
const dayOf = (p: Part) => (p.wish && 'day' in p.wish ? p.wish.day : null);
/** A day that was to stay free or light stays so until it is over. The rest is about the plan it was said to. */
export const stillHolds = (all: Request[], today: string): Request[] =>
  all
    .map((r) => ({
      ...r,
      parts: r.parts.filter((p) => {
        const day = dayOf(p);
        return day ? day >= today : r.on === today;
      }),
    }))
    .filter((r) => r.parts.length);

const dayName = (day: string, today: string) =>
  day === today
    ? 'Today'
    : fromDay(day).toLocaleDateString('en-GB', {
        ...{ weekday: 'short', day: 'numeric' },
        ...(daysBetween(today, day) > 6 && { month: 'short' }),
      });
/** What it does to the plan, in the app's own words. Days with the same wish are named together. */
export function meaning(r: Request, today: string): string[] {
  const days = new Map<string, string[]>();
  for (const p of r.parts) {
    const day = dayOf(p);
    days.set(p.text, [...(days.get(p.text) ?? []), ...(day ? [dayName(day, today)] : [])]);
  }
  return [...days].map(([text, on]) => (on.length ? `${on.join(', ')}: ${text}` : text));
}

const span = ([a, b]: Hours) => `${clockText(a)}–${b === 1440 ? '24:00' : clockText(b)}`;
const several = (t: Task) => !!t.start_at && startDay(t) !== lastDay(t);
/** Keeps what makes sense and can be done; says what cannot. */
export function understand(
  heard: Partial<Heard>,
  said: string,
  names: string[],
  data: Data,
  plan: Plan,
  earlier: Request[],
): Outcome {
  const { today } = data;
  const now = new Date(data.now);
  const minute = now.getHours() * 60 + now.getMinutes();
  const { areaOf } = groundOf(data);
  const { idFor } = naming(names);
  const parts: Part[] = [];
  const not: string[] = [];
  const list = <T>(x: T[] | undefined): Partial<T>[] => (Array.isArray(x) ? x : []);
  const asked = (id: string) => plan.decisions.some((d) => d.key === id);
  const about = (name: unknown): Task | null => {
    const t = data.taskById.get(idFor(String(name)) ?? '');
    return t && t.kind !== 'note' ? t : null;
  };
  const title = (t: Task) => t.title || 'Untitled';
  const stays = (t: Task) => {
    if (isFixed(t, areaOf(t)))
      not.push(`${title(t)} stays where it is: ${t.repeat_rule ? 'it repeats' : 'it is a meeting'}`);
    else if (several(t)) not.push(`${title(t)} lasts several days, so Plan does not move it`);
    else return false;
    return true;
  };

  for (const f of list(heard.keep_free)) {
    const [from, to] = [minutes(f.from), minutes(f.to)];
    if (!isDay(f.day) || f.day < today || from === null || to === null || to <= from) continue;
    const hours: Hours = [from, to];
    const text = to - from >= 1440 ? 'stays free' : `${span(hours)} stays free`;
    parts.push({ text, wish: { kind: 'free', day: f.day, hours } });
  }
  for (const l of list(heard.limits)) {
    if (!isDay(l.day) || l.day < today || !Number.isFinite(l.percent)) continue;
    const part = l.part === 'private' ? 'private' : 'work';
    const most = Math.max(0, Math.min(100, Math.round(l.percent!)));
    parts.push({
      text: `${part} up to ${most}%`,
      wish: { kind: 'limit', day: l.day, part, percent: most },
    });
  }
  for (const p of list(heard.place)) {
    const t = about(p.task);
    if (!t || stays(t)) continue;
    const days = list(p.days as string[] | undefined).filter((d): d is string => isDay(d) && d >= today);
    if (p.days?.length && !days.length) {
      not.push(`${title(t)}: that day has passed`);
      continue;
    }
    const at = minutes(p.start);
    const [from, to] = [minutes(p.earliest) ?? 0, minutes(p.latest) ?? 1440];
    const hours: Hours | null = at === null && to > from && to - from < 1440 ? [from, to] : null;
    const last = at ?? (hours && hours[1]);
    if (last !== null && days.every((d) => d === today) && days.length && last <= minute) {
      not.push(`${title(t)}: ${clockText(last)} has already passed`);
      continue;
    }
    const when = [
      days.map((d) => dayName(d, today)).join(' or '),
      at !== null ? clockText(at) : hours ? span(hours) : '',
    ].filter(Boolean);
    parts.push({
      text: `${title(t)}: ${when.join(', ') || 'before the others'}`,
      wish: { kind: 'place', task: t.id, days, at, hours },
      answers: { [t.id]: 'move', [`time:${t.id}`]: 'yes', [`end:${t.id}`]: '' },
    });
  }
  for (const l of list(heard.lengths)) {
    const t = about(l.task);
    const wanted = Math.round((Number(l.minutes) || 0) / 5) * 5;
    if (!t || wanted < 5 || wanted > 720 || stays(t)) continue;
    const length = Math.max(SNAP, wanted);
    if (length > wanted) not.push(`${title(t)} gets ${lengthText(SNAP)}, the shortest time in a plan`);
    parts.push({
      text: `${title(t)}: ${lengthText(length)}`,
      answers: { [`length:${t.id}`]: String(length) },
    });
  }
  for (const a of list(heard.answers)) {
    const t = about(a.task);
    if (!t) continue;
    if (a.answer === 'focus' || a.answer === 'no_focus') {
      const on = a.answer === 'focus';
      if (asked(`focus:${t.id}`))
        parts.push({
          text: `${title(t)}: ${on ? 'focus time' : 'no focus time'}`,
          answers: { [`focus:${t.id}`]: on ? 'yes' : 'no' },
        });
      else if (on)
        not.push(`${title(t)} gets no focus time: that is for important work due after these days`);
      continue;
    }
    // A repeat or a meeting that went by can still be answered.
    if (!asked(t.id) && isFixed(t, areaOf(t)) && stays(t)) continue;
    const { id } = t;
    if (a.answer === 'leave')
      parts.push({
        text: `${title(t)}: no time in this plan`,
        answers: { [id]: 'leave', [`time:${id}`]: 'no', [`end:${id}`]: '' },
      });
    else if (a.answer === 'done' || a.answer === 'drop')
      parts.push({
        text: `${title(t)}: ${a.answer === 'done' ? 'done' : 'dropped'}`,
        answers: { [id]: a.answer, [`end:${id}`]: a.answer },
      });
  }
  if (Number.isFinite(heard.pause) && heard.pause! >= 0 && heard.pause! <= 60)
    parts.push({
      text: heard.pause ? `${heard.pause} min between tasks` : 'No pause between tasks',
      wish: { kind: 'pause', minutes: heard.pause! },
    });

  const replaced = list(heard.replaces as string[] | undefined).flatMap(
    (n) => earlier[Number(/^r(\d+)$/.exec(String(n))?.[1] ?? 0) - 1]?.id ?? [],
  );
  if (typeof heard.not_possible === 'string' && heard.not_possible.trim())
    not.push(heard.not_possible.trim());
  const question = !!heard.is_question && !parts.length && !replaced.length;
  if (!parts.length && !replaced.length && !not.length && !question)
    not.push('Nothing in the plan changes by that. Other words may help.');
  return {
    request: parts.length ? { id: newId(), said, on: today, parts } : null,
    ...{ replaced, not: [...new Set(not)], question },
  };
}

// --- What Claude is told -------------------------------------------------------------------------
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const ASKS: Record<Kind, string> = {
  ...{ late: 'overdue', slips: 'keeps slipping', today: 'still open', old: 'overdue for long' },
  ...{ missed: 'a repeat that was missed', past: 'a meeting that went by', clash: 'overlaps' },
  ...{ away: 'in the way of a request', hours: 'outside its hours', full: 'no room on its day' },
  focus: 'gets daily focus time',
};
/** Other open tasks that go along, so that they can be fetched into the plan. */
const OTHERS = 150;
export function tellPlan(data: Data, plan: Plan, earlier: Request[], names: string[]): string {
  const now = new Date(data.now);
  const { rules, areaOf } = groundOf(data);
  const { nameFor } = naming(names);
  const clock = ([a, b]: Hours) => `${clockText(a)}-${clockText(b)}`;
  const at = new Map<string, string[]>();
  const put = (t: Task, where: string) => at.set(t.id, [...(at.get(t.id) ?? []), where]);
  for (const d of plan.days) {
    for (const b of d.blocks)
      put(b.task, `${b.mark === 'focus' ? 'focus time ' : ''}${named(d.day)} ${clock([b.from, b.to])}`);
    for (const t of d.loose) put(t, `${named(d.day)}, no time`);
    for (const t of d.bars) put(t, `${named(d.day)}, all day`);
  }
  const asks = new Map(plan.decisions.map((d) => [d.task.id, ASKS[d.kind]]));
  const inside = data.tasks.filter((t) => at.has(t.id) || asks.has(t.id));
  const others = data.tasks
    .filter(
      (t) => t.kind !== 'note' && !isWaiting(t) && !at.has(t.id) && !asks.has(t.id) && !isFixed(t, areaOf(t)),
    )
    .sort(
      (a, b) =>
        (a.start_at ?? '9').localeCompare(b.start_at ?? '9') || b.created_at.localeCompare(a.created_at),
    );
  const full = plan.days.map((d) => {
    const work = d.work ? `work ${percent(d.work) ?? 0}%` : 'day off';
    return `${named(d.day)} (${work}, private ${percent(d.home) ?? 0}%)`;
  });
  const row = (t: Task) => {
    const { id, title, when, list, priority, minutes: length } = describe(t, data, nameFor);
    return JSON.stringify({
      ...{ id, title, list, date: when, area: areaOf(t), priority, minutes: length },
      fixed: isFixed(t, areaOf(t)) || several(t) || undefined,
      plan: at.get(t.id)?.join('; '),
      asks: asks.get(t.id),
    });
  };
  return [
    `Now: ${named(data.today)}, ${clockText(now.getHours() * 60 + now.getMinutes())}.`,
    `Dates: ${Array.from({ length: 15 }, (_, i) => named(addDays(dayKey(now), i))).join(', ')}.`,
    `Planned days: ${full.join(', ')}.`,
    `Work: ${rules.workDays.map((d) => DAYS[d]).join(', ')} ${clock(rules.work)}${rules.lunch ? `, lunch ${clock(rules.lunch)}` : ''}. Private time: ${clock(rules.evening)} on workdays, ${clock(rules.weekend)} on other days.`,
    'Earlier requests that still hold:',
    ...(earlier.length
      ? earlier.map((r, i) => `r${i + 1}: "${r.said}" (${meaning(r, data.today).join('; ')})`)
      : ['none']),
    'Tasks in the plan:',
    ...inside.map(row),
    'Other open tasks:',
    ...others.slice(0, OTHERS).map((t) => {
      const list = data.look.lists.get(t.list_id ?? '');
      return JSON.stringify({
        ...{ id: nameFor(t.id), title: t.title, list: list ? displayName(list.name) : 'Inbox' },
        date: t.start_at ? named(startDay(t)!) : undefined,
      });
    }),
  ].join('\n');
}

/** Asks the server for help with the plan. */
export async function helpWith<T>(ask: Ask, signal?: AbortSignal): Promise<T> {
  if (import.meta.env.DEV && demo) return (await import('@/demo')).demoHelp(ask) as Promise<T>;
  const { data, error } = await supabase.functions.invoke('plan', { body: ask, signal });
  if (error) throw await reasonOf(error);
  return data as T;
}
export async function hear(
  said: string,
  data: Data,
  plan: Plan,
  earlier: Request[],
  signal: AbortSignal,
): Promise<Outcome> {
  const names: string[] = [];
  const heard = await helpWith<Heard>(
    { kind: 'request', said, plan: tellPlan(data, plan, earlier, names) },
    signal,
  );
  if (signal.aborted) throw new NoAnswer('stopped');
  return understand(heard ?? {}, said, names, data, plan, earlier);
}
