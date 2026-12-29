import {
  addDays,
  dayKey,
  daysBetween,
  fromDay,
  hasDuration,
  lastDay,
  startDay,
  time,
  toLocal,
} from './dates';
import { daysWithin } from './recurrence';
import type { Task } from './types';

export type Block = { key: string; task: Task; day: string; from: number; to: number; ghost: boolean };
export type Bar = { key: string; task: Task; from: string; to: string; ghost: boolean };
/** The shortest a task is, in minutes, and what times snap to when it is dragged. */
export const SNAP = 15;
/** How tall an hour is. On a phone twice as tall: there 15 minutes have to fit a line and a finger. */
export const HOUR = 52;
export const PHONE_HOUR = 104;
const minutes = (d: Date) => d.getHours() * 60 + d.getMinutes();

/** Timed tasks as blocks within a day; all-day and several-day tasks as bars. Repeats show as ghosts. */
export function spread(tasks: Task[], from: string, to: string): { blocks: Block[]; bars: Bar[] } {
  const blocks: Block[] = [];
  const bars: Bar[] = [];
  for (const t of tasks) {
    if (!t.start_at || !t.due_at) continue;
    const a = startDay(t)!;
    const length = daysBetween(a, lastDay(t)!);
    const starts: [string, boolean][] = [[a, false]];
    if (t.repeat_rule && t.status === 0)
      for (const d of daysWithin(t.repeat_rule, a, addDays(from, -length), to, 100)) starts.push([d, true]);
    for (const [day, ghost] of starts) {
      const last = addDays(day, length);
      const key = `${t.id}/${day}`;
      if (day > to || last < from) continue;
      if (t.all_day || length > 0) bars.push({ key, task: t, from: day, to: last, ghost });
      else {
        const s = minutes(toLocal(t.start_at, t));
        // Within one day, an end at 0 is the midnight that closes it.
        const e = hasDuration(t) ? minutes(toLocal(t.due_at, t)) || 1440 : s;
        blocks.push({ key, task: t, day, from: s, to: Math.max(e, s + SNAP), ghost });
      }
    }
  }
  return { blocks, bars };
}
/** When a task begins and ends. One without a length only begins. */
export const hoursOf = (t: Task) =>
  t.start_at && t.due_at
    ? `${time(toLocal(t.start_at, t))}${hasDuration(t) ? `–${time(toLocal(t.due_at, t))}` : ''}`
    : '';
type Placed = Pick<Block, 'key' | 'from' | 'to'>;
/** Side-by-side columns for blocks that overlap. */
export function columns(blocks: Placed[]): Map<string, { col: number; of: number }> {
  const out = new Map<string, { col: number; of: number }>();
  let cluster: Placed[] = [];
  let ends: number[] = [];
  let until = -1;
  const flush = () => {
    for (const b of cluster) out.get(b.key)!.of = ends.length;
    cluster = [];
    ends = [];
  };
  for (const b of [...blocks].sort((x, y) => x.from - y.from || y.to - x.to)) {
    if (b.from >= until) {
      flush();
      until = -1;
    }
    let col = ends.findIndex((e) => e <= b.from);
    if (col < 0) col = ends.length;
    ends[col] = b.to;
    until = Math.max(until, b.to);
    out.set(b.key, { col, of: 1 });
    cluster.push(b);
  }
  flush();
  return out;
}
/** Stacks bars into rows so none overlap; returns each bar's row. */
export function stack(bars: Bar[]): Map<string, number> {
  const rows: string[] = [];
  const out = new Map<string, number>();
  for (const b of [...bars].sort((x, y) => x.from.localeCompare(y.from) || y.to.localeCompare(x.to))) {
    let row = rows.findIndex((end) => end < b.from);
    if (row < 0) row = rows.length;
    rows[row] = b.to;
    out.set(b.key, row);
  }
  return out;
}
export const atMinute = (day: string, m: number) => {
  const d = fromDay(day);
  d.setHours(0, m);
  return d;
};
type Colors = Map<string, { color: string | null }>;
export const colorOf = (t: Pick<Task, 'list_id'>, lists: Colors) =>
  lists.get(t.list_id ?? '')?.color ?? 'var(--brand)';
/** A task's block, all in its list's colour; its priority is signal bars beside the title. The chosen one is denser. */
export const tint = (t: Task, lists: Colors, chosen = false) => {
  const color = colorOf(t, lists);
  return {
    background: `color-mix(in srgb, ${color} ${chosen ? 45 : 26}%, var(--card))`,
    borderLeft: `4px solid ${color}`,
    ...(chosen && { outline: `1.5px solid ${color}`, outlineOffset: -1.5 }),
  };
};
export const dayOfDate = dayKey;
