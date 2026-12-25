import { addDays, daysBetween } from './dates';
import { nextDay, ruleParts } from './recurrence';
import type { Countdown } from './types';

type Day = Pick<Countdown, 'day' | 'repeat_rule' | 'kind' | 'ignore_year'>;
const sameDate = (day: string, year: number) => {
  const d = `${year}-${day.slice(5)}`;
  // 29 February falls on the 28th in other years.
  return day.endsWith('02-29') && new Date(`${d}T00:00:00Z`).getUTCMonth() !== 1 ? `${year}-02-28` : d;
};
/** The day being counted to: the next one for repeating days, otherwise the day itself. */
export function occurrence(c: Day, today: string): string {
  if (!c.repeat_rule || c.day >= today) return c.day;
  const p = ruleParts(c.repeat_rule);
  if (p.FREQ === 'YEARLY' && (p.INTERVAL ?? '1') === '1' && !p.UNTIL && !p.COUNT && !p.BYDAY) {
    const now = Number(today.slice(0, 4));
    const mine = sameDate(c.day, now);
    return mine >= today ? mine : sameDate(c.day, now + 1);
  }
  return nextDay(c.repeat_rule, c.day, today) ?? c.day;
}
/** Years between the original day and the one being counted to. */
export function years(c: Day, today: string): number | null {
  if (c.ignore_year || (c.kind !== 'birthday' && c.kind !== 'anniversary')) return null;
  const n = Number(occurrence(c, today).slice(0, 4)) - Number(c.day.slice(0, 4));
  return n > 0 ? n : null;
}
/** Whole years, months and days from a to b, whichever comes first. */
export function span(a: string, b: string): { years: number; months: number; days: number } {
  const [from, to] = a <= b ? [a, b] : [b, a];
  const add = (n: number) => {
    const y = Number(from.slice(0, 4));
    const m = Number(from.slice(5, 7)) - 1 + n;
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, m, Math.min(last, Number(from.slice(8))))).toISOString().slice(0, 10);
  };
  let months =
    (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 +
    Number(to.slice(5, 7)) -
    Number(from.slice(5, 7));
  if (add(months) > to) months -= 1;
  return { years: Math.floor(months / 12), months: months % 12, days: daysBetween(add(months), to) };
}
export const UNITS = ['days', 'weeks', 'full'] as const;
export type Unit = (typeof UNITS)[number];
const plural = (n: number, word: string) => `${n.toLocaleString('en-GB')} ${word}${n === 1 ? '' : 's'}`;
export function distance(day: string, today: string, unit: Unit): string {
  const n = Math.abs(daysBetween(today, day));
  if (unit === 'weeks' && n >= 7)
    return [plural(Math.floor(n / 7), 'week'), n % 7 ? plural(n % 7, 'day') : ''].filter(Boolean).join(' ');
  if (unit === 'full') {
    const s = span(today, day);
    return (
      [
        s.years && plural(s.years, 'year'),
        s.months && plural(s.months, 'month'),
        s.days && plural(s.days, 'day'),
      ]
        .filter(Boolean)
        .join(' ') || '0 days'
    );
  }
  return plural(n, 'day');
}
export function easter(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return `${year}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`;
}
export const holidays = (today: string): { name: string; icon: string; day: string; yearly: boolean }[] => {
  const y = Number(today.slice(0, 4));
  const fixed = (name: string, icon: string, md: string) => ({
    name,
    icon,
    day: `${y}-${md}` >= today ? `${y}-${md}` : `${y + 1}-${md}`,
    yearly: true,
  });
  const spring = easter(y) >= today ? easter(y) : easter(y + 1);
  return [
    fixed("New Year's Day", '🎆', '01-01'),
    fixed("Valentine's Day", '💌', '02-14'),
    { name: 'Easter Sunday', icon: '🐣', day: spring, yearly: false },
    { name: 'Corpus Christi', icon: '⛪', day: addDays(spring, 60), yearly: false },
    fixed('Halloween', '🎃', '10-31'),
    fixed('Independence Day (Poland)', '🇵🇱', '11-11'),
    fixed('Christmas Eve', '🌟', '12-24'),
    fixed('Christmas Day', '🎄', '12-25'),
  ].sort((a, b) => a.day.localeCompare(b.day));
};
