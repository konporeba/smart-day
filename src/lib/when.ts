import { atMinute, type Block, SNAP, spread } from './calendar';
import { addDays, dayKey, daysBetween, fromLocal, hasDuration, toLocal } from './dates';
import type { Task } from './types';

type Dated = Pick<Task, 'start_at' | 'due_at' | 'all_day' | 'floating'>;
/** When a task happens, the way its pop-up edits it: days, and minutes after midnight unless it lasts all day. */
export type Span = { from: string; to: string; clock: [start: number, end: number] | null };
export { SNAP };

export function spanOf(t: Dated): Span | null {
  if (!t.start_at || !t.due_at) return null;
  const a = toLocal(t.start_at, t);
  const b = toLocal(t.due_at, t);
  const minute = (d: Date) => d.getHours() * 60 + d.getMinutes();
  return { from: dayKey(a), to: dayKey(b), clock: t.all_day ? null : [minute(a), minute(b)] };
}
export function datesOf(s: Span, floating: boolean): Pick<Task, 'start_at' | 'due_at' | 'all_day'> {
  const all_day = !s.clock;
  const iso = (day: string, m: number) => fromLocal(atMinute(day, m), { all_day, floating });
  return { start_at: iso(s.from, s.clock?.[0] ?? 0), due_at: iso(s.to, s.clock?.[1] ?? 0), all_day };
}
/** Minutes from start to end; for all-day spans, whole days. */
export const lengthOf = (s: Span) =>
  daysBetween(s.from, s.to) * 1440 + (s.clock ? s.clock[1] - s.clock[0] : 0);
/** A span with a time that starts here and lasts this long, past midnight if need be. */
export function beginAt(day: string, start: number, length: number): Span {
  const end = start + length;
  return { from: day, to: addDays(day, Math.floor(end / 1440)), clock: [start, end % 1440] };
}
/** The same span on another day, just as long. */
export const moveSpan = (s: Span, day: string): Span => ({
  ...s,
  from: day,
  to: addDays(day, daysBetween(s.from, s.to)),
});
/** Never shorter than a task can be. */
const longEnough = (s: Span): Span =>
  s.clock && s.from === s.to && lengthOf(s) >= 0 && lengthOf(s) < SNAP
    ? beginAt(s.from, s.clock[0], SNAP)
    : s;
/** Another end time. Within a day of the start it is the first such time after it, so 01:00 can be the next day. */
export function endAt(s: Span, end: number): Span {
  if (!s.clock) return s;
  const [start] = s.clock;
  const to = lengthOf(s) < 1440 ? addDays(s.from, end < start ? 1 : 0) : s.to;
  return longEnough({ ...s, to, clock: [start, end] });
}
/** Another last day. A day before the first one moves the first one too. */
export function endOn(s: Span, day: string, length: number): Span {
  const next = { ...s, from: day < s.from ? day : s.from, to: day };
  return next.clock && lengthOf(next) < 0 ? beginAt(next.from, next.clock[0], length) : longEnough(next);
}

/** Reads a typed time: 6, 615, 06:15, 6.15 or 6:15 pm. */
export function parseClock(text: string): number | null {
  const m = /^\s*(\d{1,2})(?:\s*[:.]\s*(\d{1,2})|(\d{2}))?\s*(am|pm)?\s*$/i.exec(text);
  if (!m) return null;
  const half = m[4]?.toLowerCase();
  const typed = Number(m[1]);
  if (half && (typed < 1 || typed > 12)) return null;
  const h = half ? (typed % 12) + (half === 'pm' ? 12 : 0) : typed;
  const min = Number(m[2] ?? m[3] ?? 0);
  return h > 23 || min > 59 ? null : h * 60 + min;
}
export const clockText = (m: number) =>
  `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export function lengthText(m: number): string {
  const h = Math.floor(m / 60);
  return [h && `${h} h`, (m % 60 || !h) && `${m % 60} min`].filter(Boolean).join(' ');
}

/** What else a day holds, without the tasks being planned. */
export function dayLoad(tasks: Task[], day: string, skip: string[] = []) {
  return spread(
    tasks.filter((t) => t.kind !== 'note' && !skip.includes(t.id)),
    day,
    day,
  );
}
/** Blocks are drawn at least 15 minutes tall; this is when one really ends. */
const ends = ({ task: t, from }: Block) =>
  hasDuration(t) ? from + (Date.parse(t.due_at!) - Date.parse(t.start_at!)) / 60_000 : from;
export const clashes = (blocks: Block[], from: number, to: number) =>
  blocks.filter((b) => b.from < to && (ends(b) > from || b.from === from));
/** The first time from `from` on with nothing planned for `length` minutes; `from` itself when the day is full. */
export function freeSlot(blocks: Block[], length: number, from: number): number {
  for (let m = from; m + length <= 1440; m += SNAP) if (!clashes(blocks, m, m + length).length) return m;
  return from;
}
