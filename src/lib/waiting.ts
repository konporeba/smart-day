/** Follow-ups: tasks that someone else does. The owner only checks, on the task's date, whether they are done. */
import { addDays, allDayIso, dateText, dayKey, startDay, weekday } from './dates';
import { times } from './postpone';
import type { Task, TaskEvent } from './types';
import { fold } from './views';

/** How many workdays someone gets before the owner asks, when nobody said a day. */
export const CHECK_AFTER = 3;
type Waits = Pick<Task, 'waiting_for'>;
/** Who a task waits for; empty when it is the owner's own. */
export const personOf = (t: Waits) => t.waiting_for?.trim() ?? '';
export const isWaiting = (t: Waits) => !!personOf(t);
/** The same person, however the name was typed. */
export const samePerson = (a: string, b: string) => fold(a.trim()) === fold(b.trim());

/** The day so many workdays on. A week without workdays counts every day. */
export function workdaysOn(workDays: number[], from: string, n = CHECK_AFTER): string {
  const counts = (day: string) => !workDays.length || workDays.includes(weekday(day));
  let day = from;
  for (let left = n; left > 0;) {
    day = addDays(day, 1);
    if (counts(day)) left -= 1;
  }
  return day;
}
/**
 * What it takes to let a task wait for someone: their name, and a day to check on when it has none.
 * Without a name it is the owner's own again and keeps its date, as the day to do it.
 */
export function waitingFor(
  t: Pick<Task, 'start_at'>,
  who: string,
  { workDays, today, reminders }: { workDays: number[]; today: string; reminders: string[] },
): Partial<Task> {
  const name = who.trim().replace(/\s+/g, ' ');
  if (!name) return { waiting_for: null };
  if (t.start_at) return { waiting_for: name };
  const at = allDayIso(workdaysOn(workDays, today));
  return { waiting_for: name, start_at: at, due_at: at, all_day: true, reminders };
}

/** Everyone tasks wait for now, those with the most first. */
export function people(tasks: Task[]): string[] {
  const by = new Map<string, { name: string; n: number }>();
  for (const t of tasks) {
    const name = personOf(t);
    if (!name || t.status !== 0) continue;
    const own = by.get(fold(name));
    if (own) own.n += 1;
    else by.set(fold(name), { name, n: 1 });
  }
  return [...by.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).map((p) => p.name);
}

const key = (task: string, who: string) => `${task} ${fold(who.trim())}`;
export type Asks = Map<string, number>;
/**
 * How often each person was asked about each task. Its check day going to a later one means that they were asked
 * and it was not done yet; a day counts once. Who had the task before does not count for who has it now.
 */
export function asksBy(events: TaskEvent[]): Asks {
  const days = new Map<string, Set<string>>();
  for (const e of events) {
    const { ask, asked, plan, from, to } = e.detail as Record<string, string | boolean | null | undefined>;
    if (e.deleted_at || e.action !== 'date' || typeof ask !== 'string') continue;
    if (!asked && (plan || !from || !to || to <= from)) continue;
    const k = key(e.task_id, ask);
    days.set(k, (days.get(k) ?? new Set()).add(dayKey(new Date(e.created_at))));
  }
  return new Map([...days].map(([k, on]) => [k, on.size]));
}
export const askedOf = (asks: Asks, t: Pick<Task, 'id' | 'waiting_for'>) =>
  asks.get(key(t.id, personOf(t))) ?? 0;
export const askedText = (n: number, who?: string) =>
  who ? `Asked ${who} ${times(n)}` : `asked ${times(n)}`;

/** A follow-up in one line: who has it, how often they were asked, and when to check. */
export function waitingText(t: Task, asked: number, today: string): string {
  const day = startDay(t);
  const check = !day ? '' : day <= today ? 'time to check' : `check on ${dateText(day, today)}`;
  return [`Waiting for ${personOf(t)}`, asked && askedText(asked), check].filter(Boolean).join(', ');
}

/** How many of a task's steps there are, and how many are closed. */
export type Steps = { closed: number; total: number };
export function stepsBy(kids: Pick<Task, 'parent_id' | 'status' | 'deleted_at'>[]): Map<string, Steps> {
  const out = new Map<string, Steps>();
  for (const k of kids) {
    if (!k.parent_id || k.deleted_at) continue;
    const own = out.get(k.parent_id) ?? { closed: 0, total: 0 };
    own.total += 1;
    if (k.status !== 0) own.closed += 1;
    out.set(k.parent_id, own);
  }
  return out;
}
export const allClosed = (s: Steps | undefined) => !!s && s.closed === s.total;
export const stepsText = ({ closed, total }: Steps) =>
  closed === total
    ? total === 1
      ? 'Its step is closed'
      : `All ${total} closed`
    : `${closed} of ${total} closed`;
