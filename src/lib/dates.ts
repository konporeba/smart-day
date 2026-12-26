import type { Task } from './types';

export const DAY = 86_400_000;
const pad = (n: number, w = 2) => String(n).padStart(w, '0');
/** The calendar day of a local Date, as YYYY-MM-DD. */
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = (now = new Date()) => dayKey(now);
export const fromDay = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
};
export const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
export const allDayIso = (day: string) => `${day}T00:00:00.000Z`;
/** 0 = Monday … 6 = Sunday. */
export const weekday = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
export const startOfWeek = (day: string, weekStart = 0) =>
  addDays(day, -((weekday(day) - weekStart + 7) % 7));
export const isoWeek = (day: string) => {
  const thursday = addDays(day, 3 - weekday(day));
  return 1 + Math.floor(daysBetween(`${thursday.slice(0, 4)}-01-01`, thursday) / 7);
};

type Dated = Pick<Task, 'start_at' | 'due_at' | 'all_day' | 'floating'>;
/** Stored value to the local Date the owner reads on the clock. */
export function toLocal(iso: string, t: Pick<Dated, 'all_day' | 'floating'>): Date {
  const d = new Date(iso);
  if (!t.all_day && !t.floating) return d;
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes());
}
export function fromLocal(d: Date, t: Pick<Dated, 'all_day' | 'floating'>): string {
  if (!t.all_day && !t.floating) return d.toISOString();
  return new Date(
    Date.UTC(
      d.getFullYear(),
      d.getMonth(),
      d.getDate(),
      t.all_day ? 0 : d.getHours(),
      t.all_day ? 0 : d.getMinutes(),
    ),
  ).toISOString();
}
export const startDay = (t: Dated) => (t.start_at ? dayKey(toLocal(t.start_at, t)) : null);
export const dueDay = (t: Dated) => (t.due_at ? dayKey(toLocal(t.due_at, t)) : null);
export const hasDuration = (t: Dated) => !!t.start_at && !!t.due_at && t.start_at !== t.due_at;
/** The last day a task takes up. One that ends at midnight does not reach into the day that begins then. */
export function lastDay(t: Dated): string | null {
  const day = dueDay(t);
  if (!day || t.all_day || !hasDuration(t)) return day;
  const end = toLocal(t.due_at!, t);
  return end.getHours() || end.getMinutes() ? day : addDays(day, -1);
}

export function isOverdue(t: Dated & Pick<Task, 'status' | 'kind'>, now = new Date()): boolean {
  if (t.status !== 0 || t.kind === 'note' || !t.due_at) return false;
  return t.all_day ? dueDay(t)! < dayKey(now) : toLocal(t.due_at, t).getTime() < now.getTime();
}
/** True when any day the task covers falls in [from, to]. */
export const touches = (t: Dated, from: string, to: string) => {
  const a = startDay(t);
  return !!a && a <= to && lastDay(t)! >= from;
};

/** Moves a task to another day and keeps its time of day and length. */
export function moveToDay(t: Dated, day: string): Pick<Task, 'start_at' | 'due_at' | 'all_day'> {
  if (!t.start_at || !t.due_at) return { start_at: allDayIso(day), due_at: allDayIso(day), all_day: true };
  const shift = daysBetween(startDay(t)!, day);
  const go = (iso: string) => {
    const d = toLocal(iso, t);
    d.setDate(d.getDate() + shift);
    return fromLocal(d, t);
  };
  return { start_at: go(t.start_at), due_at: go(t.due_at), all_day: t.all_day };
}
export const time = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export function dayLabel(day: string, now = today()): string {
  const n = daysBetween(now, day);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  const d = fromDay(day);
  if (n > 1 && n < 7) return d.toLocaleDateString('en-GB', { weekday: 'long' });
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(day.slice(0, 4) !== now.slice(0, 4) && { year: 'numeric' }),
  });
}
