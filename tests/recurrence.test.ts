import { describe, expect, it } from 'vitest';
import { allDayIso, isoWeek, moveToDay } from '@/lib/dates';
import { build } from '@/lib/db';
import {
  advance,
  daysWithin,
  describeEnd,
  describeRule,
  habitDue,
  nextDay,
  reminderMinutes,
  reminderAmong,
  reminderText,
  splitEnd,
  usualRule,
  usualRules,
} from '@/lib/recurrence';
import { reminderAt } from '@/lib/reminders';

const task = (day: string, rule: string, more = {}) =>
  build('tasks', { start_at: allDayIso(day), due_at: allDayIso(day), repeat_rule: rule, ...more });
const noon = (day: string) => new Date(`${day}T12:00:00`);

describe('repeats', () => {
  it('finds the next day for each kind of rule', () => {
    expect(nextDay('RRULE:FREQ=DAILY;INTERVAL=2', '2026-12-25')).toBe('2026-12-27');
    expect(nextDay('FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,WE,FR', '2026-12-25')).toBe('2026-12-28');
    expect(nextDay('FREQ=MONTHLY;INTERVAL=1;BYDAY=2WE', '2026-12-09')).toBe('2027-01-13');
    expect(nextDay('FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=-1', '2027-01-31')).toBe('2027-02-28');
    expect(nextDay('FREQ=YEARLY;INTERVAL=1;BYMONTH=6;BYMONTHDAY=17', '2026-06-17')).toBe('2027-06-17');
    expect(nextDay('FREQ=DAILY;INTERVAL=1;TT_SKIP=WEEKEND', '2026-12-25')).toBe('2026-12-28');
    expect(nextDay('FREQ=MONTHLY;INTERVAL=1;TT_WORKDAY=1', '2026-12-01')).toBe('2027-01-01');
    expect(nextDay('ERULE:NAME=CUSTOM;BYDATE=20260325,20260330', '2026-03-25')).toBe('2026-03-30');
    expect(nextDay('ERULE:NAME=CUSTOM;BYDATE=20260325', '2026-03-25')).toBeNull();
  });
  it('moves an overdue repeat to today or later, never into the past', () => {
    expect(advance(task('2026-12-20', 'FREQ=DAILY;INTERVAL=1'), noon('2026-12-25'))?.start_at).toBe(
      allDayIso('2026-12-25'),
    );
    expect(advance(task('2026-12-25', 'FREQ=DAILY;INTERVAL=1'), noon('2026-12-25'))?.start_at).toBe(
      allDayIso('2026-12-26'),
    );
  });
  it('counts from the completion day when asked', () => {
    expect(
      advance(task('2026-12-20', 'FREQ=DAILY;INTERVAL=3', { repeat_from: 'completion' }), noon('2026-12-25'))
        ?.start_at,
    ).toBe(allDayIso('2026-12-28'));
  });
  it('uses up COUNT and stops', () => {
    expect(
      advance(task('2026-12-25', 'FREQ=DAILY;INTERVAL=1;COUNT=2'), noon('2026-12-25'))?.repeat_rule,
    ).toBe('FREQ=DAILY;INTERVAL=1;COUNT=1');
    expect(advance(task('2026-12-25', 'FREQ=DAILY;INTERVAL=1;COUNT=1'), noon('2026-12-25'))).toBeNull();
  });
  it('keeps the clock time and length across the spring clock change', () => {
    const t = build('tasks', {
      start_at: new Date(2027, 2, 27, 9, 0).toISOString(),
      due_at: new Date(2027, 2, 27, 9, 30).toISOString(),
      all_day: false,
    });
    const m = moveToDay(t, '2027-03-29');
    expect(new Date(m.start_at!).getHours()).toBe(9);
    expect(new Date(m.due_at!).getMinutes()).toBe(30);
  });
  it('lists the repeats inside a calendar range', () => {
    expect(daysWithin('FREQ=DAILY;INTERVAL=1', '2026-12-25', '2026-12-28', '2026-12-30')).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
    ]);
    expect(daysWithin('FREQ=DAILY;INTERVAL=1;COUNT=3', '2026-12-25', '2026-12-25', '2026-12-31')).toEqual([
      '2026-12-26',
      '2026-12-27',
    ]);
  });
  it('describes rules in words', () => {
    expect(describeRule('FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TU,WE,TH,FR')).toBe('Every weekday');
    expect(describeRule('FREQ=MONTHLY;INTERVAL=1;BYDAY=-1MO')).toBe('Every month on the last Mon');
    expect(describeRule(null)).toBe('Never');
  });
  it('names the usual rules after the day of the task', () => {
    expect(usualRules('2026-12-25').map(([name]) => name)).toEqual([
      'Daily',
      'Every weekday (Mon–Fri)',
      'Weekly (Friday)',
      'Monthly (25th)',
      'Monthly (4th Friday)',
      'Yearly (25 Dec)',
    ]);
    expect(usualRules('2026-12-31')[4]).toEqual([
      'Monthly (last Thursday)',
      'FREQ=MONTHLY;INTERVAL=1;BYDAY=-1TH',
    ]);
  });
  it('knows a usual rule however it is written', () => {
    const name = (r: string) => usualRule(r, '2026-12-25')?.[0];
    expect(name('RRULE:FREQ=WEEKLY;WKST=MO;BYDAY=FR,TH,WE,TU,MO;UNTIL=20270101')).toBe(
      'Every weekday (Mon–Fri)',
    );
    expect(name('FREQ=DAILY;INTERVAL=1;COUNT=3')).toBe('Daily');
    expect(name('FREQ=DAILY;INTERVAL=2')).toBeUndefined();
    expect(name('FREQ=DAILY;INTERVAL=1;TT_SKIP=WEEKEND')).toBeUndefined();
  });
  it('keeps a rule apart from its end', () => {
    expect(splitEnd('FREQ=DAILY;INTERVAL=1;COUNT=3')).toEqual({
      rule: 'FREQ=DAILY;INTERVAL=1',
      end: { COUNT: '3' },
    });
    expect(describeEnd('FREQ=DAILY;INTERVAL=1')).toBe('Endlessly');
    expect(describeEnd('FREQ=DAILY;COUNT=1')).toBe('1 more time');
    expect(describeEnd('FREQ=DAILY;UNTIL=20270325T000000Z')).toBe('Until 25 Mar 2027');
  });
  it('knows when a habit is due', () => {
    expect(habitDue('FREQ=WEEKLY;INTERVAL=1;BYDAY=MO', null, '2026-12-28')).toBe(true);
    expect(habitDue('FREQ=WEEKLY;INTERVAL=1;BYDAY=MO', null, '2026-12-29')).toBe(false);
    expect(habitDue('FREQ=DAILY;INTERVAL=2', '2026-12-25', '2026-12-26')).toBe(false);
  });
  it('numbers weeks the ISO way', () => {
    expect(isoWeek('2026-12-28')).toBe(53);
    expect(isoWeek('2027-01-04')).toBe(1);
  });
});

describe('reminders', () => {
  it('finds one that is written in another way', () => {
    const chosen = ['SNOOZE:PT0S', 'TRIGGER:-PT5M', 'PT0S'];
    expect(reminderAmong(chosen, 0)).toBe('PT0S');
    expect(reminderAmong(chosen, -5)).toBe('TRIGGER:-PT5M');
    expect(reminderAmong(chosen, -15)).toBe(reminderText(-15));
  });
  it('reads every form a reminder can have', () => {
    expect(reminderMinutes('TRIGGER:-PT5M')).toBe(-5);
    expect(reminderMinutes('PT0S')).toBe(0);
    expect(reminderMinutes('TRIGGER:P0DT9H0M0S')).toBe(540);
    expect(reminderMinutes('TRIGGER:-P6DT15H0M0S')).toBe(-9540);
    expect(reminderMinutes('nonsense')).toBeNull();
    for (const m of [-5, 0, 540, -9540]) expect(reminderMinutes(reminderText(m))).toBe(m);
  });
  it('places all-day reminders on the local clock', () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const at = new Date(
      reminderAt(
        { start_at: allDayIso('2026-12-25'), all_day: true, floating: false },
        'TRIGGER:P0DT9H0M0S',
        zone,
      )!,
    );
    expect([at.getDate(), at.getHours()]).toEqual([25, 9]);
  });
});
