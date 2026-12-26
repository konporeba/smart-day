import { RRule } from 'rrule';
import { addDays, dayKey, daysBetween, fromDay, moveToDay, startDay, startOfWeek, weekday } from './dates';
import type { Task } from './types';

const CODES = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
type Parts = Record<string, string>;

export function ruleParts(rule: string): Parts {
  const parts: Parts = {};
  for (const bit of rule.replace(/^(RRULE|ERULE):/i, '').split(';')) {
    const [k, v] = bit.split('=');
    if (k && v) parts[k.toUpperCase()] = v.toUpperCase();
  }
  return parts;
}
export const ruleText = (parts: Parts) =>
  Object.entries(parts)
    .map(([k, v]) => `${k}=${v}`)
    .join(';');
const customDates = (p: Parts) =>
  p.BYDATE?.split(',')
    .map((d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`)
    .sort();

/** The part of a rule the RRULE standard knows; "first/last workday" becomes its standard form. */
function standard(p: Parts): string {
  const keep = Object.fromEntries(
    Object.entries(p).filter(([k]) => !k.startsWith('TT_') && k !== 'NAME' && k !== 'COUNT'),
  );
  if (p.TT_WORKDAY) {
    delete keep.BYMONTHDAY;
    Object.assign(keep, {
      FREQ: 'MONTHLY',
      BYDAY: 'MO,TU,WE,TH,FR',
      BYSETPOS: p.TT_WORKDAY.startsWith('-') ? '-1' : '1',
    });
  }
  return ruleText(keep);
}

/** The first day after `from` that the rule lands on, on or after `atLeast`. */
export function nextDay(rule: string, from: string, atLeast = from): string | null {
  const p = ruleParts(rule);
  const dates = customDates(p);
  if (dates) return dates.find((d) => d > from && d >= atLeast) ?? null;
  if (!p.FREQ) return null;
  const rr = new RRule({ ...RRule.parseString(standard(p)), dtstart: new Date(`${from}T00:00:00Z`) });
  let after = addDays(atLeast > from ? addDays(atLeast, -1) : from, 0);
  for (let i = 0; i < 400; i += 1) {
    const hit = rr.after(new Date(`${after}T00:00:00Z`));
    if (!hit) return null;
    after = hit.toISOString().slice(0, 10);
    if (!(p.TT_SKIP?.includes('WEEKEND') && weekday(after) > 4)) return after;
  }
  return null;
}

/** Days in [from, to] the rule lands on, for showing future repeats in the calendar. */
export function daysWithin(rule: string, start: string, from: string, to: string, max = 400): string[] {
  const out: string[] = [];
  let at: string | null = start;
  let left = Number(ruleParts(rule).COUNT ?? Infinity) - 1;
  while (at && at <= to && out.length < max && left > 0) {
    at = nextDay(rule, at, at < from && left === Infinity ? from : at);
    left -= 1;
    if (at && at >= from && at <= to) out.push(at);
  }
  return out;
}

/** A one-off extra reminder; it goes away when the task moves to its next date. */
export const isSnooze = (r: string) => r.startsWith('SNOOZE:');
/** What a repeating task becomes when this occurrence is completed; null when it was the last one. */
export function advance(t: Task, now = new Date()): Partial<Task> | null {
  if (!t.repeat_rule) return null;
  const p = ruleParts(t.repeat_rule);
  const count = p.COUNT ? Number(p.COUNT) : null;
  if (count !== null && count <= 1) return null;
  const now0 = dayKey(now);
  const from = t.repeat_from === 'completion' ? now0 : (startDay(t) ?? now0);
  const day = nextDay(t.repeat_rule, from, from < now0 ? now0 : from);
  if (!day) return null;
  return {
    ...moveToDay(t, day),
    progress: 0,
    items: t.items.map((i) => ({ ...i, done: false })),
    reminders: t.reminders.filter((r) => !isSnooze(r)),
    ...(count !== null && { repeat_rule: ruleText({ ...p, COUNT: String(count - 1) }) }),
  };
}

export const ordinal = (n: number) =>
  n === -1 ? 'last' : `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;
export function describeRule(rule: string | null): string {
  if (!rule) return 'Never';
  const p = ruleParts(rule);
  if (p.BYDATE) return 'On chosen dates';
  const n = Number(p.INTERVAL ?? 1);
  const unit = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' }[p.FREQ ?? ''] ?? 'day';
  let text = n === 1 ? `Every ${unit}` : `Every ${n} ${unit}s`;
  if (p.TT_TIMES) return `${p.TT_TIMES} times a week`;
  if (p.TT_WORKDAY) text += p.TT_WORKDAY.startsWith('-') ? ' on the last workday' : ' on the first workday';
  else if (p.BYDAY) {
    const days = p.BYDAY.split(',');
    if (days.join() === 'MO,TU,WE,TH,FR') text = n === 1 ? 'Every weekday' : `${text} on weekdays`;
    else if (days.length < 7)
      text += ` on ${days
        .map((d) => {
          const m = /^(-?\d+)?(\w\w)$/.exec(d)!;
          return `${m[1] ? `the ${ordinal(Number(m[1]))} ` : ''}${NAMES[CODES.indexOf(m[2]!)]}`;
        })
        .join(', ')}`;
  } else if (p.FREQ === 'MONTHLY' && p.BYMONTHDAY)
    text += ` on the ${p.BYMONTHDAY.split(',')
      .map((d) => (d === '-1' ? 'last day' : ordinal(Number(d))))
      .join(', ')}`;
  if (p.TT_SKIP?.includes('WEEKEND')) text += ', skipping weekends';
  if (p.UNTIL) text += ` until ${p.UNTIL.slice(0, 4)}-${p.UNTIL.slice(4, 6)}-${p.UNTIL.slice(6, 8)}`;
  if (p.COUNT) text += `, ${p.COUNT} more`;
  return text;
}

/** A rule apart from when it stops. */
export function splitEnd(rule: string): { rule: string; end: Parts } {
  const { UNTIL, COUNT, ...rest } = ruleParts(rule);
  return { rule: ruleText(rest), end: { ...(UNTIL && { UNTIL }), ...(COUNT && { COUNT }) } };
}
export function describeEnd(rule: string): string {
  const { UNTIL: u, COUNT: n } = splitEnd(rule).end;
  if (u)
    return `Until ${fromDay(`${u.slice(0, 4)}-${u.slice(4, 6)}-${u.slice(6, 8)}`).toLocaleDateString(
      'en-GB',
      {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      },
    )}`;
  return n ? `${n} more time${n === '1' ? '' : 's'}` : 'Endlessly';
}
/** The usual rules for a task on this day, with their names. */
export function usualRules(day: string): [name: string, rule: string][] {
  const d = fromDay(day);
  const code = CODES[weekday(day)];
  const name = d.toLocaleDateString('en-GB', { weekday: 'long' });
  const nth = Math.ceil(d.getDate() / 7);
  return [
    ['Daily', 'FREQ=DAILY;INTERVAL=1'],
    ['Every weekday (Mon–Fri)', 'FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TU,WE,TH,FR'],
    [`Weekly (${name})`, `FREQ=WEEKLY;INTERVAL=1;BYDAY=${code}`],
    [`Monthly (${ordinal(d.getDate())})`, `FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=${d.getDate()}`],
    [
      `Monthly (${nth > 4 ? 'last' : ordinal(nth)} ${name})`,
      `FREQ=MONTHLY;INTERVAL=1;BYDAY=${nth > 4 ? -1 : nth}${code}`,
    ],
    [
      `Yearly (${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })})`,
      `FREQ=YEARLY;INTERVAL=1;BYMONTH=${d.getMonth() + 1};BYMONTHDAY=${d.getDate()}`,
    ],
  ];
}
/** The usual rule this one is, whatever the order of its parts and whenever it stops. */
export function usualRule(rule: string, day: string): [name: string, rule: string] | undefined {
  const key = (r: string) => {
    const { WKST: _, ...p } = ruleParts(splitEnd(r).rule);
    return Object.entries({ INTERVAL: '1', ...p })
      .map(([k, v]) => `${k}=${v.split(',').sort().join()}`)
      .sort()
      .join(';');
  };
  return usualRules(day).find(([, r]) => key(r) === key(rule));
}

/** Whether a habit is asked for on a day. "N times a week" habits are open every day. */
export function habitDue(rule: string, start: string | null, day: string): boolean {
  if (start && day < start) return false;
  const p = ruleParts(rule);
  if (p.TT_TIMES) return true;
  const every = Number(p.INTERVAL ?? 1);
  if (p.FREQ === 'WEEKLY') {
    const onDay = !p.BYDAY || p.BYDAY.split(',').includes(CODES[weekday(day)]!);
    return (
      onDay &&
      (every === 1 || !start || (daysBetween(startOfWeek(start), startOfWeek(day)) / 7) % every === 0)
    );
  }
  return every === 1 || !start || daysBetween(start, day) % every === 0;
}

// --- Reminders: an offset from the start (or, for all-day tasks, from midnight of that day) ------
/** Minutes from the anchor; negative is before. Reads -PT5M, P0DT9H0M0S, TRIGGER:-P1DT15H… */
export function reminderMinutes(trigger: string): number | null {
  const m =
    /^(?:TRIGGER(?:;RELATED=(?:START|END))?:|SNOOZE:)?(-)?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(
      trigger.trim(),
    );
  if (!m) return null;
  const n = (i: number) => Number(m[i] ?? 0);
  const total = n(2) * 10080 + n(3) * 1440 + n(4) * 60 + n(5) + n(6) / 60;
  return m[1] ? -total || 0 : total;
}
export function reminderText(minutes: number): string {
  const a = Math.abs(minutes);
  return `${minutes < 0 ? '-' : ''}P${Math.floor(a / 1440)}DT${Math.floor((a % 1440) / 60)}H${a % 60}M0S`;
}
/** A reminder this many minutes from the start, the way `chosen` has it if it does: PT0S is P0DT0H0M0S too. */
export const reminderAmong = (chosen: string[], minutes: number) =>
  chosen.find((r) => !isSnooze(r) && reminderMinutes(r) === minutes) ?? reminderText(minutes);
export function describeReminder(trigger: string, allDay: boolean): string {
  const m = reminderMinutes(trigger);
  if (m === null) return trigger;
  if (isSnooze(trigger)) return 'Snoozed';
  if (allDay) {
    const days = -Math.floor(m / 1440);
    const at = ((m % 1440) + 1440) % 1440;
    const clock = `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`;
    return days === 0 ? `On the day at ${clock}` : `${days} day${days === 1 ? '' : 's'} before at ${clock}`;
  }
  if (m === 0) return 'On time';
  const a = Math.abs(m);
  const [n, unit] = a % 1440 === 0 ? [a / 1440, 'day'] : a % 60 === 0 ? [a / 60, 'hour'] : [a, 'minute'];
  return `${n} ${unit}${n === 1 ? '' : 's'} ${m < 0 ? 'before' : 'after'}`;
}
