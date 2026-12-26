import { describe, expect, it } from 'vitest';
import { columns, spread, stack, tint } from '@/lib/calendar';
import { addDays, allDayIso, touches } from '@/lib/dates';
import { build } from '@/lib/db';
import { habitStats, nextCheckin } from '@/lib/habits';

const today = '2026-12-25';
const done = (...ago: number[]) =>
  ago.map((n) => build('habit_checkins', { day: addDays(today, -n), value: 1, status: 2 }));
describe('habit streaks', () => {
  it('counts back from yesterday when today is still open', () => {
    expect(habitStats(build('habits', {}), done(1, 2, 3, 5, 6), today)).toMatchObject({
      streak: 3,
      best: 3,
      total: 5,
    });
  });
  it('breaks on a missed day and keeps the longest run', () => {
    expect(habitStats(build('habits', {}), done(0, 2, 3, 4, 5), today)).toMatchObject({ streak: 1, best: 4 });
  });
  it('ignores days the habit is not asked for', () => {
    const h = build('habits', { repeat_rule: 'FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,WE,FR' });
    expect(habitStats(h, done(0, 2, 4), today)).toMatchObject({ streak: 3, rate: 100 });
  });
  it('counts weeks for "times a week" habits', () => {
    const h = build('habits', { repeat_rule: 'FREQ=WEEKLY;TT_TIMES=2' });
    expect(habitStats(h, done(0, 1, 7, 9, 14), today)).toMatchObject({ streak: 2 });
  });
  it('adds a step per tap, finishes at the goal, then clears', () => {
    const h = build('habits', { kind: 'amount', goal: 10, step: 6 });
    const a = nextCheckin(h, undefined);
    expect(a).toMatchObject({ value: 6, status: 0 });
    const b = nextCheckin(h, build('habit_checkins', a));
    expect(b).toMatchObject({ value: 10, status: 2 });
    expect(nextCheckin(h, build('habit_checkins', b))).toMatchObject({ value: 0, status: 0 });
  });
});
describe('calendar layout', () => {
  const timed = (h: number, m: number, len: number, more = {}) =>
    build('tasks', {
      all_day: false,
      start_at: new Date(2026, 11, 25, h, m).toISOString(),
      due_at: new Date(2026, 11, 25, h, m + len).toISOString(),
      ...more,
    });
  it('puts overlapping blocks side by side and gives free ones full width', () => {
    const { blocks } = spread([timed(9, 0, 60), timed(9, 30, 60), timed(12, 0, 30)], today, today);
    expect([...columns(blocks).values()]).toEqual([
      { col: 0, of: 2 },
      { col: 1, of: 2 },
      { col: 0, of: 1 },
    ]);
  });
  it('keeps a task that ends at midnight in its own day', () => {
    const late = timed(22, 0, 120);
    const { blocks, bars } = spread([late], today, addDays(today, 1));
    expect(bars).toEqual([]);
    expect(blocks).toMatchObject([{ day: today, from: 1320, to: 1440 }]);
    expect(touches(late, addDays(today, 1), addDays(today, 1))).toBe(false);
    expect(spread([timed(22, 0, 180)], today, today).bars).toMatchObject([{ to: addDays(today, 1) }]);
  });
  it('shows repeats as ghosts and finished tasks once', () => {
    const rule = { repeat_rule: 'FREQ=DAILY;INTERVAL=1' };
    expect(spread([timed(9, 0, 30, rule)], today, addDays(today, 3)).blocks.map((b) => b.ghost)).toEqual([
      false,
      true,
      true,
      true,
    ]);
    expect(spread([timed(9, 0, 30, { ...rule, status: 2 })], today, addDays(today, 3)).blocks).toHaveLength(
      1,
    );
  });
  it('stacks bars without overlap', () => {
    const bar = (a: number, b: number) =>
      build('tasks', { start_at: allDayIso(addDays(today, a)), due_at: allDayIso(addDays(today, b)) });
    const { bars } = spread([bar(0, 2), bar(1, 1), bar(3, 4)], today, addDays(today, 6));
    expect([...stack(bars).values()]).toEqual([0, 1, 0]);
  });
});

describe('the colour of a block', () => {
  const lists = new Map([['l', { color: '#2bb8a6' }]]);
  const of = (chosen?: boolean) =>
    tint({ list_id: 'l', priority: 3 } as Parameters<typeof tint>[0], lists, chosen);
  const share = (x: { background: string }) => Number(/(\d+)%/.exec(x.background)![1]);

  it("is its list's, also at the edge, whatever the priority", () => {
    for (const priority of [0, 1, 3, 5])
      expect(tint({ list_id: 'l', priority } as Parameters<typeof tint>[0], lists).borderLeft).toBe(
        '4px solid #2bb8a6',
      );
  });
  it('is denser, and edged, for the chosen task', () => {
    expect(of().background).toContain('#2bb8a6');
    expect(share(of(true))).toBeGreaterThan(share(of()));
    expect(of(true)).toHaveProperty('outline');
    expect(of()).not.toHaveProperty('outline');
  });
});
