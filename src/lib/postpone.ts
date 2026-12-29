import { dateText, dayKey } from './dates';
import type { TaskEvent } from './types';

/** One postponement: on this day, the date a task was due moved later. */
export type Move = { on: string; from: string; to: string };
/** Every postponement of a task, and those of the date it is working towards now. */
export type PutOff = { all: Move[]; now: Move[] };

/**
 * Reads postponements from one task's activity. Changes made on one day count as one, by where
 * the date began and ended that day, so putting a slip right costs nothing. A cleared date is
 * remembered: a later one still counts. A repeating task starts anew with each next date. While someone
 * else had the task, another day only meant to ask again.
 */
export function putOffs(events: TaskEvent[]): PutOff {
  const days: { on: string; from: string | null; to: string | null }[] = [];
  let start = 0;
  const past = events.filter((e) => !e.deleted_at);
  for (const e of past.sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    if (e.action === 'skipped' || e.detail.next) start = days.length;
    if (e.action !== 'date' || e.detail.plan || e.detail.ask) continue;
    const { from = null, to = null } = e.detail as { from?: string | null; to?: string | null };
    const on = dayKey(new Date(e.created_at));
    const last = days.slice(start).at(-1);
    if (last?.on === on) last.to = to;
    else days.push({ on, from: from ?? last?.to ?? last?.from ?? null, to });
  }
  const later = (d: (typeof days)[number]): d is Move => !!d.from && !!d.to && d.to > d.from;
  return { all: days.filter(later), now: days.slice(start).filter(later) };
}

/** The postponements of every task that has any. */
export function putOffsByTask(events: TaskEvent[]): Map<string, PutOff> {
  const byTask = new Map<string, TaskEvent[]>();
  for (const e of events) {
    const own = byTask.get(e.task_id);
    if (own) own.push(e);
    else byTask.set(e.task_id, [e]);
  }
  const out = new Map<string, PutOff>();
  for (const [id, own] of byTask) {
    const found = putOffs(own);
    if (found.all.length) out.set(id, found);
  }
  return out;
}

/** Where the count turns amber, and where it turns red: the task itself should be thought over again. */
export const OFTEN = 3;
export const RETHINK = 5;
export const putOffLevel = (n: number): 1 | 2 | 3 => (n >= RETHINK ? 3 : n >= OFTEN ? 2 : 1);
/** How often, as on the labels in the lists. */
export const times = (n: number) => `${n}×`;
export const putOffText = (moves: Move[], today?: string) =>
  `Postponed ${times(moves.length)}, first due ${dateText(moves[0]!.from, today)}`;
/** The same, with a nudge at the last level. */
export const putOffNudge = (moves: Move[], today?: string) =>
  `${putOffText(moves, today)}${putOffLevel(moves.length) === 3 ? '. Time to rethink it' : ''}`;
