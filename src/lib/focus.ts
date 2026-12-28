import type { FocusSession } from './types';

export type Phase = 'work' | 'short' | 'long';
export type PomoPrefs = {
  work: number;
  short: number;
  long: number;
  every: number;
  auto: boolean;
  sound: string;
};
/** The running timer. It lives in the preferences row, so every signed-in device shows the same one. */
export type Run = {
  mode: 'pomo' | 'stopwatch';
  phase: Phase;
  minutes: number;
  round: number;
  start: number;
  pausedAt: number | null;
  pausedMs: number;
  /** The next phase is ready but has not been started. */
  waiting: boolean;
  task_id: string | null;
  habit_id: string | null;
  title: string;
};
const MIN = 60_000;
export const LONGEST = 12 * 60 * MIN;
export const SHORTEST = MIN;

export const elapsed = (r: Run, now: number) =>
  r.waiting ? 0 : Math.max(0, (r.pausedAt ?? now) - r.start - r.pausedMs);
export const left = (r: Run, now: number) => Math.max(0, r.minutes * MIN - elapsed(r, now));
/** When the phase ends if nobody pauses it; null while paused or waiting. */
export const endsAt = (r: Run) =>
  r.waiting || r.pausedAt !== null
    ? null
    : r.start + r.pausedMs + (r.mode === 'pomo' ? r.minutes * MIN : LONGEST);

export const begin = (r: Partial<Run> & Pick<Run, 'mode' | 'minutes'>, now: number): Run => ({
  phase: 'work',
  round: 1,
  task_id: null,
  habit_id: null,
  title: '',
  ...r,
  start: now,
  pausedAt: null,
  pausedMs: 0,
  waiting: false,
});
export const pause = (r: Run, now: number): Run => ({ ...r, pausedAt: r.pausedAt ?? now });
export const resume = (r: Run, now: number): Run =>
  r.pausedAt === null ? r : { ...r, pausedMs: r.pausedMs + now - r.pausedAt, pausedAt: null };

/** What follows a phase: a long break after every few rounds, otherwise a short one, then work again. */
export function follow(r: Run, p: PomoPrefs): Pick<Run, 'phase' | 'round' | 'minutes'> {
  if (r.phase !== 'work')
    return { phase: 'work', round: r.phase === 'long' ? 1 : r.round + 1, minutes: p.work };
  return r.round % p.every === 0
    ? { phase: 'long', round: r.round, minutes: p.long }
    : { phase: 'short', round: r.round, minutes: p.short };
}
/** The state after a phase runs out. It only rolls on by itself when that happened just now. */
export function afterEnd(r: Run, p: PomoPrefs, now: number): Run | null {
  if (r.mode === 'stopwatch') return null;
  const end = endsAt(r) ?? now;
  const next = { ...r, ...follow(r, p), pausedAt: null, pausedMs: 0 };
  return p.auto && now - end < MIN
    ? { ...next, start: end, waiting: false }
    : { ...next, start: end, waiting: true };
}
/** The record a stretch of work leaves behind; null for breaks and for less than a minute. */
export function record(r: Run, end: number): Partial<FocusSession> | null {
  if (r.phase !== 'work' || r.waiting) return null;
  const stop = r.pausedAt ?? end;
  if (elapsed(r, end) < SHORTEST) return null;
  return {
    kind: r.mode,
    start_at: new Date(r.start).toISOString(),
    end_at: new Date(stop).toISOString(),
    pause_seconds: Math.round(r.pausedMs / 1000),
    task_id: r.task_id,
    habit_id: r.habit_id,
    title: r.title,
  };
}
export const sessionMinutes = (s: Pick<FocusSession, 'start_at' | 'end_at' | 'pause_seconds'>) =>
  Math.max(0, (Date.parse(s.end_at) - Date.parse(s.start_at)) / MIN - s.pause_seconds / 60);
/** The focus time a task took, its subtasks included. `below` is the part of the subtasks. */
export function focusOn(
  id: string,
  sessions: Pick<FocusSession, 'task_id' | 'start_at' | 'end_at' | 'pause_seconds' | 'deleted_at'>[],
) {
  const own = sessions.filter((s) => !s.deleted_at);
  const sum = (list: typeof own) => list.reduce((n, s) => n + sessionMinutes(s), 0);
  return { minutes: sum(own), below: sum(own.filter((s) => s.task_id !== id)), times: own.length };
}
export const clock = (ms: number, up = false) => {
  const s = up ? Math.floor(ms / 1000) : Math.ceil(ms / 1000);
  const mm = `${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  return s >= 3600 ? `${Math.floor(s / 3600)}:${mm}` : mm;
};
export const hours = (minutes: number) => {
  const m = Math.round(minutes);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60).toLocaleString('en-GB')}h${m % 60 ? ` ${m % 60}m` : ''}`;
};
