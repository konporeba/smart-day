import { describe, expect, it } from 'vitest';
import { distance, easter, occurrence, span, years } from '@/lib/bigdays';
import { build } from '@/lib/db';
import {
  afterEnd,
  begin,
  clock,
  elapsed,
  endsAt,
  follow,
  hours,
  left,
  pause,
  record,
  resume,
} from '@/lib/focus';
import { buckets, level, period, shiftPeriod, tally, timing } from '@/lib/stats';

const M = 60_000;
const P = { work: 20, short: 5, long: 15, every: 4, auto: false, sound: 'none' };
describe('focus timer', () => {
  const r = begin({ mode: 'pomo', minutes: 20, title: 'Poster' }, 0);
  it('does not count paused time', () => {
    const back = resume(pause(r, 5 * M), 15 * M);
    expect(elapsed(pause(r, 5 * M), 60 * M)).toBe(5 * M);
    expect(left(back, 20 * M)).toBe(10 * M);
    expect(endsAt(back)).toBe(30 * M);
    expect(record(back, 30 * M)).toMatchObject({
      pause_seconds: 600,
      end_at: new Date(30 * M).toISOString(),
      title: 'Poster',
    });
  });
  it('gives a long break after every fourth round', () => {
    expect(follow(r, P)).toEqual({ phase: 'short', round: 1, minutes: 5 });
    expect(follow({ ...r, round: 4 }, P).phase).toBe('long');
    expect(follow({ ...r, phase: 'long', round: 4 }, P)).toEqual({ phase: 'work', round: 1, minutes: 20 });
    expect(follow({ ...r, phase: 'short', round: 2 }, P).round).toBe(3);
  });
  it('waits for the owner, unless set to continue and still watching', () => {
    expect(afterEnd(r, P, 20 * M)).toMatchObject({ waiting: true, phase: 'short' });
    expect(afterEnd(r, { ...P, auto: true }, 20 * M + 900)).toMatchObject({ waiting: false, start: 20 * M });
    expect(afterEnd(r, { ...P, auto: true }, 300 * M)).toMatchObject({ waiting: true });
    expect(afterEnd({ ...r, mode: 'stopwatch' }, P, 20 * M)).toBeNull();
  });
  it('keeps no record of breaks or of a few seconds', () => {
    expect(record({ ...r, phase: 'short' }, 5 * M)).toBeNull();
    expect(record(r, 40_000)).toBeNull();
    expect(record(pause(r, 3 * M), 90 * M)).toMatchObject({ end_at: new Date(3 * M).toISOString() });
  });
  it('writes time plainly', () => {
    expect([clock(20 * M), clock(61_000), clock(3_661_000, true), hours(45), hours(125), hours(120)]).toEqual(
      ['20:00', '01:01', '1:01:01', '45m', '2h 5m', '2h'],
    );
  });
});
describe('big days', () => {
  const c = (day: string, more = {}) =>
    build('countdowns', { day, kind: 'birthday', repeat_rule: 'FREQ=YEARLY;INTERVAL=1', ...more });
  it('finds the next birthday and the age', () => {
    expect(occurrence(c('1961-02-14'), '2026-12-25')).toBe('2027-02-14');
    expect(years(c('1961-02-14'), '2026-12-25')).toBe(66);
    expect(occurrence(c('1990-12-25'), '2026-12-25')).toBe('2026-12-25');
    expect(years(c('1961-02-14', { ignore_year: true }), '2026-12-25')).toBeNull();
  });
  it('moves 29 February to the 28th in other years', () => {
    expect(occurrence(c('2000-02-29'), '2026-12-25')).toBe('2027-02-28');
    expect(occurrence(c('2000-02-29'), '2027-12-25')).toBe('2028-02-29');
  });
  it('handles monthly repeats and days without a repeat', () => {
    expect(occurrence(c('2026-01-10', { repeat_rule: 'FREQ=MONTHLY;INTERVAL=1' }), '2026-12-25')).toBe(
      '2027-01-10',
    );
    expect(occurrence(c('2020-01-10', { repeat_rule: null }), '2026-12-25')).toBe('2020-01-10');
  });
  it('measures distance in three ways', () => {
    expect(span('2026-01-31', '2026-03-01')).toEqual({ years: 0, months: 1, days: 1 });
    expect(distance('2027-07-03', '2026-12-25', 'days')).toBe('190 days');
    expect(distance('2027-01-09', '2026-12-25', 'weeks')).toBe('2 weeks 1 day');
    expect(distance('2025-11-24', '2026-12-25', 'full')).toBe('1 year 1 month 1 day');
  });
  it('knows when Easter is', () =>
    expect([easter(2025), easter(2026), easter(2027), easter(2038)]).toEqual([
      '2025-04-20',
      '2026-04-05',
      '2027-03-28',
      '2038-04-25',
    ]));
});
describe('statistics', () => {
  it('cuts time into periods and buckets', () => {
    expect(period('month', '2026-02-10', 0, '')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    const w = period('week', '2026-12-25', 0, '');
    expect(w).toEqual({ from: '2026-12-21', to: '2026-12-27' });
    expect(shiftPeriod('week', w, -1)).toBe('2026-12-20');
    const all = buckets('all', period('all', '2026-12-25', 0, '2018-09-20'), [
      { day: '2018-09-20', value: 2 },
      { day: '2026-01-01', value: 1 },
    ]);
    expect(all.map((b) => b.value)).toEqual([2, 0, 0, 0, 0, 0, 0, 0, 1]);
    expect(buckets('year', period('year', '2026-12-25', 0, ''), []).length).toBe(12);
  });
  it('tells on time from late', () => {
    const t = (due_at: string | null, completed_at: string, all_day = true) =>
      build('tasks', { due_at, start_at: due_at, completed_at, all_day });
    expect(timing(t('2026-12-25T00:00:00.000Z', new Date(2026, 11, 25, 23, 50).toISOString()))).toBe(
      'on time',
    );
    expect(timing(t('2026-12-24T00:00:00.000Z', new Date(2026, 11, 25, 0, 10).toISOString()))).toBe('late');
    expect(timing(t(null, '2026-12-25T10:00:00.000Z'))).toBe('no date');
  });
  it('sorts tallies and climbs levels', () => {
    expect([...tally([['a', 'b'], ['b']], (x) => x)]).toEqual([
      ['b', 2],
      ['a', 1],
    ]);
    expect(level(0, 0, 0)).toEqual({ points: 0, level: 1, from: 0, to: 100 });
    expect(level(250, 40, 10).level).toBe(3);
  });
});
