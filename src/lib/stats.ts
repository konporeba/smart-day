import { addDays, dayKey, daysBetween, dueDay, fromDay, startOfWeek, toLocal } from './dates';
import type { Task } from './types';

export type Period = 'week' | 'month' | 'year' | 'all';
export type Span = { from: string; to: string };
/** The week, month or year around a day; "all" starts at the first finished task. */
export function period(p: Period, day: string, weekStart: number, first: string): Span {
  if (p === 'week') {
    const from = startOfWeek(day, weekStart);
    return { from, to: addDays(from, 6) };
  }
  if (p === 'month') {
    const from = `${day.slice(0, 7)}-01`;
    return { from, to: addDays(`${addDays(from, 31).slice(0, 7)}-01`, -1) };
  }
  if (p === 'year') return { from: `${day.slice(0, 4)}-01-01`, to: `${day.slice(0, 4)}-12-31` };
  return { from: `${first.slice(0, 4)}-01-01`, to: `${day.slice(0, 4)}-12-31` };
}
export const shiftPeriod = (p: Period, s: Span, by: 1 | -1) =>
  by < 0 ? addDays(s.from, -1) : addDays(s.to, 1);

export type Bucket = { key: string; label: string; long: string; value: number };
/** One bucket per day, per month of a year, or per year of the whole history. */
export function buckets(p: Period, s: Span, points: { day: string; value: number }[]): Bucket[] {
  const cut = p === 'year' ? 7 : p === 'all' ? 4 : 10;
  const sums = new Map<string, number>();
  for (const x of points) {
    const k = x.day.slice(0, cut);
    sums.set(k, (sums.get(k) ?? 0) + x.value);
  }
  const keys: string[] = [];
  for (let d = s.from; d <= s.to; d = addDays(d, 1)) {
    const k = d.slice(0, cut);
    if (keys.at(-1) !== k) keys.push(k);
  }
  return keys.map((key) => {
    const at = fromDay(cut === 10 ? key : cut === 7 ? `${key}-01` : `${key}-01-01`);
    const fmt = (o: Intl.DateTimeFormatOptions) => at.toLocaleDateString('en-GB', o);
    const label =
      p === 'week'
        ? fmt({ weekday: 'short' })
        : p === 'month'
          ? String(at.getDate())
          : p === 'year'
            ? fmt({ month: 'short' })
            : key;
    const long =
      cut === 10
        ? fmt({ weekday: 'long', day: 'numeric', month: 'long' })
        : cut === 7
          ? fmt({ month: 'long', year: 'numeric' })
          : key;
    return { key, label, long, value: sums.get(key) ?? 0 };
  });
}
/** Whether a finished task met its date: by the end of the day, or by the hour when it had one. */
export function timing(
  t: Pick<Task, 'due_at' | 'start_at' | 'all_day' | 'floating' | 'completed_at'>,
): 'on time' | 'late' | 'no date' {
  if (!t.due_at || !t.completed_at) return 'no date';
  const done = new Date(t.completed_at);
  const ok = t.all_day
    ? dayKey(done) <= dueDay(t)!
    : done.getTime() <= toLocal(t.due_at, t).getTime() + 60_000;
  return ok ? 'on time' : 'late';
}
export function tally<T>(
  rows: T[],
  keys: (row: T) => (string | null)[],
  amount: (row: T) => number = () => 1,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) for (const k of keys(r)) out.set(k ?? '', (out.get(k ?? '') ?? 0) + amount(r));
  return new Map([...out].sort((a, b) => b[1] - a[1]));
}
export const averagePerDay = (total: number, s: Span, today: string) => {
  const last = s.to < today ? s.to : today;
  return last < s.from ? 0 : total / (daysBetween(s.from, last) + 1);
};
/** What stands out in a year of finished tasks: how many, on how many days, the fullest day and the longest run. */
export function yearFacts(
  counts: Map<string, number>,
  year: string,
  today: string,
): { total: number; days: number; best: string | null; run: number } {
  let total = 0;
  let days = 0;
  let best: string | null = null;
  let run = 0;
  let longest = 0;
  for (let d = `${year}-01-01`; d <= today && d.startsWith(year); d = addDays(d, 1)) {
    const n = counts.get(d) ?? 0;
    run = n ? run + 1 : 0;
    longest = Math.max(longest, run);
    if (!n) continue;
    total += n;
    days += 1;
    if (!best || n > counts.get(best)!) best = d;
  }
  return { total, days, best, run: longest };
}
