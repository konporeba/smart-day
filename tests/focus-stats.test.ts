import { describe, expect, it } from 'vitest';
import { build } from '@/lib/db';
import {
  afterEnd,
  begin,
  clock,
  elapsed,
  endsAt,
  focusOn,
  follow,
  hours,
  left,
  pause,
  record,
  resume,
} from '@/lib/focus';
import { buckets, period, shiftPeriod, tally, timing, yearFacts } from '@/lib/stats';

const M = 60_000;
const P = { work: 20, short: 5, long: 15, every: 4, auto: false, sound: 'none' };
describe('focus time of a task', () => {
  const at = (task_id: string, from: number, to: number, more = {}) => ({
    task_id,
    start_at: new Date(from * M).toISOString(),
    end_at: new Date(to * M).toISOString(),
    pause_seconds: 0,
    deleted_at: null,
    ...more,
  });
  it('adds up its own time and that of its subtasks, without pauses and deleted ones', () => {
    const all = [
      at('a', 0, 25),
      at('a', 60, 90, { pause_seconds: 300 }),
      at('step', 100, 110),
      at('a', 200, 260, { deleted_at: new Date(0).toISOString() }),
    ];
    expect(focusOn('a', all)).toEqual({ minutes: 60, below: 10, times: 3 });
    expect(focusOn('a', [])).toEqual({ minutes: 0, below: 0, times: 0 });
  });
});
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
  it('sorts tallies', () => {
    expect([...tally([['a', 'b'], ['b']], (x) => x)]).toEqual([
      ['b', 2],
      ['a', 1],
    ]);
  });
});

describe('a year at a glance', () => {
  it('finds the total, the fullest day and the longest run up to today', () => {
    const counts = new Map([
      ['2025-12-31', 9],
      ['2026-01-01', 1],
      ['2026-01-02', 4],
      ['2026-01-03', 4],
      ['2026-01-05', 2],
      ['2026-01-09', 7],
    ]);
    expect(yearFacts(counts, '2026', '2026-01-06')).toEqual({
      total: 11,
      days: 4,
      best: '2026-01-02',
      run: 3,
    });
    expect(yearFacts(new Map(), '2026', '2026-01-06')).toEqual({ total: 0, days: 0, best: null, run: 0 });
  });
});
