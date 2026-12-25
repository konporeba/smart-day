import { addDays, startOfWeek } from './dates';
import { habitDue, ruleParts } from './recurrence';
import type { Checkin, Habit } from './types';

export type HabitStats = { total: number; streak: number; best: number; rate: number; monthDone: number };
const isDone = (c?: Checkin) => c?.status === 2;

/** Streaks count the days a habit was asked for. Today never breaks one, and "N times a week" counts whole weeks. */
export function habitStats(h: Habit, checkins: Checkin[], today: string): HabitStats {
  const byDay = new Map(checkins.map((c) => [c.day, c]));
  const doneDays = [...byDay.values()]
    .filter(isDone)
    .map((c) => c.day)
    .filter((d) => d <= today)
    .sort();
  const first = doneDays[0];
  const total = doneDays.length;
  const monthDone = doneDays.filter((d) => d.startsWith(today.slice(0, 7))).length;
  if (!first) return { total: 0, streak: 0, best: 0, rate: 0, monthDone: 0 };
  let run = 0;
  let best = 0;
  let asked = 0;
  let met = 0;
  const times = Number(ruleParts(h.repeat_rule).TT_TIMES ?? 0);
  if (times) {
    const perWeek = new Map<string, number>();
    for (const d of doneDays) {
      const w = startOfWeek(d);
      perWeek.set(w, (perWeek.get(w) ?? 0) + 1);
    }
    const now = startOfWeek(today);
    for (let w = startOfWeek(first); w <= now; w = addDays(w, 7)) {
      const ok = (perWeek.get(w) ?? 0) >= times;
      if (w !== now || ok) asked += 1;
      if (ok) {
        met += 1;
        run += 1;
      } else if (w !== now) run = 0;
      best = Math.max(best, run);
    }
  } else {
    for (let d = first; d <= today; d = addDays(d, 1)) {
      const c = byDay.get(d);
      const due = habitDue(h.repeat_rule, h.start_date && h.start_date < first ? h.start_date : first, d);
      if (isDone(c)) {
        run += 1;
        met += 1;
        asked += 1;
      } else if (due && d !== today) {
        run = 0;
        asked += 1;
      }
      best = Math.max(best, run);
    }
  }
  return { total, streak: run, best, rate: asked ? Math.round((100 * met) / asked) : 0, monthDone };
}
/** One tap: a yes/no habit switches; an amount grows by its step, and a full one starts over. */
export function nextCheckin(h: Habit, c: Checkin | undefined): Pick<Checkin, 'value' | 'goal' | 'status'> {
  const goal = c?.goal ?? h.goal;
  if (c?.status === 2 || c?.status === 1) return { value: 0, goal, status: 0 };
  const value = h.kind === 'yesno' || h.auto_log ? goal : Math.min(goal, (c?.value ?? 0) + h.step);
  return { value, goal, status: value >= goal ? 2 : 0 };
}
