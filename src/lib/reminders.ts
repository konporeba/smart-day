import { addDays, daysBetween, isoWeek } from './dates';
import { endsAt, type Run } from './focus';
import type { Notice } from './notices';
import type { Area } from './planner';
import { habitDue, reminderMinutes, reminderText, ruleParts } from './recurrence';
import type { Checkin, Habit, Task } from './types';
import { isWaiting, personOf } from './waiting';

// Shared by the app and the server, so every time zone is named: nothing here reads the machine's own.
const formats = new Map<string, Intl.DateTimeFormat>();
function parts(ms: number, zone: string) {
  let f = formats.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formats.set(zone, f);
  }
  return Object.fromEntries(f.formatToParts(ms).map((p) => [p.type, p.value])) as Record<
    'year' | 'month' | 'day' | 'hour' | 'minute' | 'second',
    string
  >;
}
export const dayIn = (ms: number, zone: string) => {
  const p = parts(ms, zone);
  return `${p.year}-${p.month}-${p.day}`;
};
export const clockIn = (ms: number, zone: string) => {
  const p = parts(ms, zone);
  return `${p.hour}:${p.minute}`;
};
const offset = (ms: number, zone: string) => {
  const p = parts(ms, zone);
  return (
    Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000
  );
};
/** The moment the clock on the wall shows `minutes` past midnight of a day. */
export function instant(day: string, minutes: number, zone: string): number {
  const wall = Date.parse(`${day}T00:00:00Z`) + minutes * 60_000;
  const first = wall - offset(wall, zone);
  return wall - offset(first, zone);
}
export const safeZone = (zone: unknown) => {
  try {
    if (typeof zone === 'string' && zone) {
      new Intl.DateTimeFormat('en', { timeZone: zone });
      return zone;
    }
  } catch {
    /* Unknown zone. */
  }
  return 'UTC';
};

type Timed = Pick<Task, 'start_at' | 'all_day' | 'floating'>;
export function reminderAt(t: Timed, trigger: string, zone: string): number | null {
  const m = reminderMinutes(trigger);
  if (m === null || !t.start_at) return null;
  const day = t.start_at.slice(0, 10);
  if (t.all_day) return instant(day, m, zone);
  if (t.floating)
    return (
      instant(day, Number(t.start_at.slice(11, 13)) * 60 + Number(t.start_at.slice(14, 16)), zone) +
      m * 60_000
    );
  return Date.parse(t.start_at) + m * 60_000;
}
/** The extra reminder that rings `minutes` from now, written the way task reminders are stored. */
export function snooze(
  t: Timed & Pick<Task, 'reminders'>,
  minutes: number,
  now: number,
  zone: string,
): string[] {
  const zero = reminderAt(t, 'PT0S', zone);
  const kept = t.reminders.filter((r) => !r.startsWith('SNOOZE:'));
  if (zero === null) return kept;
  return [...kept, `SNOOZE:${reminderText(Math.max(0, Math.round((now - zero) / 60_000)) + minutes)}`];
}

export type Watched = {
  tasks: Pick<
    Task,
    | 'id'
    | 'title'
    | 'start_at'
    | 'due_at'
    | 'all_day'
    | 'floating'
    | 'reminders'
    | 'status'
    | 'kind'
    | 'priority'
    | 'repeat_rule'
    | 'list_id'
    | 'waiting_for'
  >[];
  habits: Pick<Habit, 'id' | 'name' | 'quote' | 'reminders' | 'repeat_rule' | 'start_date'>[];
  checkins: Pick<Checkin, 'habit_id' | 'day' | 'status'>[];
  run: Run | null;
  daily: string | null;
  /** When to remind the owner to plan the next day. */
  evening: string | null;
  areaOf: (t: Pick<Task, 'list_id' | 'title'>) => Area;
  habitNudges: boolean;
  zone: string;
};
const toMinutes = (clock: string) => {
  const [h, m] = clock.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/** Everything that should ring after `from` and up to and including `to`. */
export function due(w: Watched, from: number, to: number): Notice[] {
  const out: (Notice & { at: number })[] = [];
  const hit = (at: number | null): at is number => at !== null && at > from && at <= to;
  const today = dayIn(to, w.zone);
  const about = [addDays(today, -1), today, addDays(today, 1)];
  for (const t of w.tasks) {
    if (t.status !== 0) continue;
    for (const r of new Set(t.reminders)) {
      const at = reminderAt(t, r, w.zone);
      if (!hit(at)) continue;
      const day = t.all_day || t.floating ? t.start_at!.slice(0, 10) : dayIn(Date.parse(t.start_at!), w.zone);
      const n = daysBetween(dayIn(at, w.zone), day);
      const word =
        n === 0
          ? 'Today'
          : n === 1
            ? 'Tomorrow'
            : n === -1
              ? 'Yesterday'
              : n > 0
                ? `In ${n} days`
                : `${-n} days ago`;
      const clock = t.all_day
        ? ''
        : ` at ${t.floating ? t.start_at!.slice(11, 16) : clockIn(Date.parse(t.start_at!), w.zone)}`;
      out.push({
        at,
        title: t.title || 'Untitled',
        body: `${isWaiting(t) ? `Waiting for ${personOf(t)}. ` : ''}${word}${clock}`,
        tag: `task-${t.id}`,
        url: `/tasks/today?task=${t.id}`,
        taskId: t.id,
      });
    }
  }
  if (w.habitNudges)
    for (const h of w.habits)
      for (const day of about)
        for (const clock of h.reminders) {
          const at = instant(day, toMinutes(clock), w.zone);
          if (!hit(at) || !habitDue(h.repeat_rule, h.start_date, day)) continue;
          const mine = w.checkins.filter((c) => c.habit_id === h.id);
          if (mine.some((c) => c.day === day && c.status !== 0)) continue;
          const times = Number(ruleParts(h.repeat_rule).TT_TIMES ?? 0);
          if (
            times &&
            mine.filter(
              (c) =>
                c.status === 2 && Math.abs(daysBetween(c.day, day)) < 7 && isoWeek(c.day) === isoWeek(day),
            ).length >= times
          )
            continue;
          out.push({
            at,
            title: h.name,
            body: h.quote || 'Time for your habit',
            tag: `habit-${h.id}-${day}`,
            url: '/habits',
          });
        }
  const dayOf = (t: (typeof w.tasks)[number], iso: string) =>
    t.all_day || t.floating ? iso.slice(0, 10) : dayIn(Date.parse(iso), w.zone);
  const open = w.tasks.filter((t) => t.status === 0 && t.kind !== 'note' && t.start_at && t.due_at);
  if (w.daily)
    for (const day of about) {
      const at = instant(day, toMinutes(w.daily), w.zone);
      if (!hit(at)) continue;
      const now = open
        .filter((t) => dayOf(t, t.start_at!) <= day && dayOf(t, t.due_at!) >= day)
        .sort((a, b) => b.priority - a.priority);
      const late = open.filter((t) => dayOf(t, t.due_at!) < day).length;
      out.push({
        at,
        title: now.length
          ? `${now.length} task${now.length === 1 ? '' : 's'} for today`
          : 'Nothing planned for today',
        body: [
          now
            .slice(0, 3)
            .map((t) => t.title)
            .join(', '),
          late ? `${late} overdue` : '',
        ]
          .filter(Boolean)
          .join('. '),
        tag: `daily-${day}`,
        url: '/tasks/today',
      });
    }
  if (w.evening)
    for (const day of about) {
      const at = instant(day, toMinutes(w.evening), w.zone);
      if (!hit(at)) continue;
      const next = addDays(day, 1);
      // What Plan would ask about, or give a time.
      const mine = open.filter((t) => !t.repeat_rule && !isWaiting(t) && w.areaOf(t) !== 'meeting');
      const left = mine.filter((t) => {
        if (dayOf(t, t.due_at!) > day) return false;
        const clock = t.due_at!.slice(11, 16);
        const end = t.floating
          ? instant(t.due_at!.slice(0, 10), toMinutes(clock), w.zone)
          : Date.parse(t.due_at!);
        return t.all_day || end <= at;
      }).length;
      const loose = mine.filter(
        (t) => t.all_day && dayOf(t, t.start_at!) === next && dayOf(t, t.due_at!) === next,
      ).length;
      if (!left && !loose) continue;
      const count = (n: number) => `${n} task${n === 1 ? '' : 's'}`;
      out.push({
        at,
        title: 'Plan tomorrow',
        body: [left && `${count(left)} still open`, loose && `${count(loose)} for tomorrow without a time`]
          .filter(Boolean)
          .join(', '),
        tag: `evening-${day}`,
        url: '/plan',
      });
    }
  if (w.run?.mode === 'pomo') {
    const at = endsAt(w.run);
    if (hit(at))
      out.push({
        at,
        title:
          w.run.phase === 'work'
            ? 'Focus finished. Time for a break.'
            : 'Break over. Ready for the next one?',
        body: w.run.title,
        tag: `focus-${at}`,
        url: '/focus',
      });
  }
  return out
    .sort((a, b) => a.at - b.at)
    .map(({ at, ...n }) => {
      void at;
      return n;
    });
}
