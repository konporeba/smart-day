import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { allDayIso, fromDay, lastDay } from '@/lib/dates';
import { build, db } from '@/lib/db';
import { putOffLevel, putOffNudge, putOffs, putOffsByTask, putOffText } from '@/lib/postpone';
import { create, undo, redo } from '@/lib/store';
import { close, duplicate, postpone, putOffNote, setDay, setMany, skip } from '@/lib/tasks';
import type { Task } from '@/lib/types';

const on = (day: string, h = 12) => {
  const d = fromDay(day);
  d.setHours(h);
  return d.toISOString();
};
const ev = (at: string, action: string, detail: Record<string, unknown> = {}, task_id = 'a') =>
  build('task_events', { task_id, action, detail, created_at: at });
const date = (day: string, from: string | null, to: string | null, h?: number) =>
  ev(on(day, h), 'date', { from, to });

describe('reading postponements', () => {
  it('counts only moves to a later day', () => {
    expect(
      putOffs([
        date('2026-12-01', null, '2026-12-05'),
        date('2026-12-05', '2026-12-05', '2026-12-08'),
        date('2026-12-06', '2026-12-08', '2026-12-07'),
        date('2026-12-07', '2026-12-07', '2026-12-10'),
      ]).now,
    ).toEqual([
      { on: '2026-12-05', from: '2026-12-05', to: '2026-12-08' },
      { on: '2026-12-07', from: '2026-12-07', to: '2026-12-10' },
    ]);
  });
  it('takes the changes of one day as one, by where they end', () => {
    const slip = [
      date('2026-12-05', '2026-12-05', '2026-12-08', 9),
      date('2026-12-05', '2026-12-08', '2026-12-06', 10),
    ];
    expect(putOffs(slip).now).toEqual([{ on: '2026-12-05', from: '2026-12-05', to: '2026-12-06' }]);
    expect(putOffs([...slip, date('2026-12-05', '2026-12-06', '2026-12-05', 11)]).now).toEqual([]);
  });
  it('remembers a date that was cleared', () => {
    const cleared = date('2026-12-05', '2026-12-05', null);
    expect(putOffs([cleared]).now).toEqual([]);
    expect(putOffs([cleared, date('2026-12-09', null, '2026-12-12')]).now).toHaveLength(1);
    expect(putOffs([cleared, date('2026-12-09', null, '2026-12-04')]).now).toEqual([]);
  });
  it('starts anew when a repeating task moves on, and keeps the past for the totals', () => {
    const events = [
      date('2026-12-05', '2026-12-05', '2026-12-06'),
      ev(on('2026-12-06'), 'completed', { next: '2026-12-12' }),
      date('2026-12-12', '2026-12-12', '2026-12-13'),
    ];
    expect(putOffs(events).now.map((m) => m.from)).toEqual(['2026-12-12']);
    expect(putOffs(events).all).toHaveLength(2);
    expect(putOffs([...events, ev(on('2026-12-13'), 'skipped')]).now).toEqual([]);
    // Done for good: what it took stays.
    expect(putOffs([events[0]!, ev(on('2026-12-06'), 'completed')]).now).toHaveLength(1);
  });
  it('leaves out undone changes and planning, in any order of arrival', () => {
    const undone = { ...date('2026-12-05', '2026-12-05', '2026-12-08'), deleted_at: on('2026-12-05') };
    const plan = ev(on('2026-12-01'), 'date', { from: '2026-12-01', to: '2026-12-05', plan: true });
    expect(putOffsByTask([undone, plan]).size).toBe(0);
    const [a, b] = [
      date('2026-12-08', '2026-12-08', '2026-12-09'),
      date('2026-12-05', '2026-12-05', '2026-12-08'),
    ];
    expect(putOffs([a, b]).now.map((m) => m.on)).toEqual(['2026-12-05', '2026-12-08']);
  });
  it('says it in words', () => {
    const m = { on: '2026-12-12', from: '2026-12-12', to: '2026-12-14' };
    expect(putOffText([m], '2026-12-20')).toBe('Postponed once, first due 12 Dec');
    expect(putOffText([m, m], '2027-01-02')).toBe('Postponed twice, first due 12 Dec 2026');
    expect(putOffText([m, m, m], '2026-12-20')).toBe('Postponed 3 times, first due 12 Dec');
  });
  it('has three levels, and asks for a rethink at the last', () => {
    expect([1, 2, 3, 4, 5, 9].map(putOffLevel)).toEqual([1, 1, 2, 2, 3, 3]);
    const m = { on: '2026-12-12', from: '2026-12-12', to: '2026-12-14' };
    const nudge = (n: number) => putOffNudge(Array(n).fill(m), '2026-12-20');
    expect(nudge(4)).toBe('Postponed 4 times, first due 12 Dec');
    expect(nudge(5)).toBe('Postponed 5 times, first due 12 Dec. Time to rethink it');
  });
});

describe('postponing a task', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(fromDay('2026-12-07').setHours(12));
  });
  afterEach(() => vi.useRealTimers());
  const add = (day: string | null, more: Partial<Task> = {}) =>
    create('tasks', {
      title: 'Send the invoice',
      created_at: on('2026-12-01'),
      ...(day && { start_at: allDayIso(day), due_at: allDayIso(day) }),
      ...more,
    });
  const now = async (id: string) => (await db.rows('tasks').get(id))!;
  const count = async (id: string) =>
    putOffs(await db.rows('task_events').where('task_id').equals(id).toArray()).now.length;
  const later = (day: string) => vi.setSystemTime(fromDay(day).setHours(12));

  it('counts an overdue task moved to today once, however late it was', async () => {
    const t = await add('2026-12-04');
    expect(await count(t.id)).toBe(0);
    await postpone([t]);
    expect(await count(t.id)).toBe(1);
    expect(await putOffNote(t)).toBe('Postponed once, first due 4 Dec');
    later('2026-12-08');
    const next = await now(t.id);
    await postpone([next]);
    expect(await putOffNote(next)).toBe('Postponed twice, first due 4 Dec');
  });
  it('goes back with undo and returns with redo', async () => {
    const t = await add('2026-12-07');
    await setDay([t], '2026-12-09');
    expect(await count(t.id)).toBe(1);
    await undo();
    expect(await count(t.id)).toBe(0);
    expect(lastDay(await now(t.id))).toBe('2026-12-07');
    await redo();
    expect(await count(t.id)).toBe(1);
  });
  it('ignores a first date, an earlier one, and a new time on the same day', async () => {
    const t = await add(null);
    await setDay([t], '2026-12-09');
    later('2026-12-08');
    await setDay([await now(t.id)], '2026-12-08');
    later('2026-12-09');
    const at = (h: number) => fromDay('2026-12-08').setHours(h);
    const before = await now(t.id);
    await setMany([before], {
      all_day: false,
      start_at: new Date(at(18)).toISOString(),
      due_at: new Date(at(19)).toISOString(),
    });
    expect(await count(t.id)).toBe(0);
    expect(await putOffNote(before)).toBeNull();
    expect(await db.rows('task_events').where('task_id').equals(t.id).count()).toBe(2);
  });
  it('counts a longer task by its last day', async () => {
    const t = await add(null, { start_at: allDayIso('2026-12-07'), due_at: allDayIso('2026-12-08') });
    await setMany([t], { start_at: allDayIso('2026-12-08') });
    expect(await count(t.id)).toBe(0);
    await setMany([await now(t.id)], { due_at: allDayIso('2026-12-10') });
    expect(await count(t.id)).toBe(1);
  });
  it('takes the first hour of a new task as planning', async () => {
    const t = await add('2026-12-07', { created_at: new Date().toISOString() });
    await setDay([t], '2026-12-09');
    expect(await count(t.id)).toBe(0);
    vi.setSystemTime(Date.now() + 2 * 3_600_000);
    await setDay([await now(t.id)], '2026-12-10');
    expect(await count(t.id)).toBe(1);
  });
  it('begins again with each date of a repeating task, and with a copy', async () => {
    const t = await add('2026-12-07', { repeat_rule: 'FREQ=WEEKLY;INTERVAL=1' });
    await setDay([t], '2026-12-08');
    expect(await count(await duplicate(await now(t.id)))).toBe(0);
    later('2026-12-08');
    await close([await now(t.id)]);
    expect(await count(t.id)).toBe(0);
    later('2026-12-15');
    await setDay([await now(t.id)], '2026-12-16');
    expect(await count(t.id)).toBe(1);
    later('2026-12-16');
    await skip(await now(t.id));
    expect(await count(t.id)).toBe(0);
  });
  it('keeps the count of a task that is done', async () => {
    const t = await add('2026-12-07');
    await setDay([t], '2026-12-08');
    later('2026-12-08');
    await close([await now(t.id)]);
    expect(await count(t.id)).toBe(1);
  });
});
