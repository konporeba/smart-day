import { describe, expect, it } from 'vitest';
import { build } from '@/lib/db';
import { begin } from '@/lib/focus';
import { advance } from '@/lib/recurrence';
import { due, instant, reminderAt, safeZone, snooze, type Watched } from '@/lib/reminders';

const zone = 'Europe/Warsaw';
const none: Watched = {
  tasks: [],
  habits: [],
  checkins: [],
  countdowns: [],
  run: null,
  daily: null,
  habitNudges: true,
  zone,
};
const at = (iso: string) => Date.parse(iso);
const around = (w: Partial<Watched>, iso: string) => due({ ...none, ...w }, at(iso) - 60_000, at(iso));

describe('reminders', () => {
  it('knows the wall clock on both sides of a clock change', () => {
    expect(new Date(instant('2026-12-25', 540, zone)).toISOString()).toBe('2026-12-25T08:00:00.000Z');
    expect(new Date(instant('2026-07-01', 540, zone)).toISOString()).toBe('2026-07-01T07:00:00.000Z');
    expect(new Date(instant('2026-03-29', 540, zone)).toISOString()).toBe('2026-03-29T07:00:00.000Z');
    expect(new Date(instant('2026-10-25', 540, zone)).toISOString()).toBe('2026-10-25T08:00:00.000Z');
    expect(safeZone('Nowhere/Land')).toBe('UTC');
  });
  it('rings once, five minutes early', () => {
    const t = build('tasks', {
      title: 'Call',
      start_at: '2026-12-25T14:00:00.000Z',
      due_at: '2026-12-25T14:30:00.000Z',
      all_day: false,
      reminders: ['-PT5M'],
    });
    expect(around({ tasks: [t] }, '2026-12-25T13:55:00Z')).toMatchObject([
      { title: 'Call', body: 'Today at 15:00', taskId: t.id },
    ]);
    expect(around({ tasks: [t] }, '2026-12-25T13:56:00Z')).toEqual([]);
    expect(around({ tasks: [t] }, '2026-12-25T13:54:00Z')).toEqual([]);
    expect(around({ tasks: [{ ...t, status: 2 }] }, '2026-12-25T13:55:00Z')).toEqual([]);
  });
  it('rings all-day and floating tasks by the clock on the wall', () => {
    const day = build('tasks', {
      title: 'Taxes',
      start_at: '2026-12-26T00:00:00.000Z',
      due_at: '2026-12-26T00:00:00.000Z',
      reminders: ['-P0DT15H0M0S'],
    });
    expect(around({ tasks: [day] }, '2026-12-25T08:00:00Z')).toMatchObject([{ body: 'Tomorrow' }]);
    const float = build('tasks', {
      start_at: '2026-12-26T07:30:00.000Z',
      due_at: '2026-12-26T07:30:00.000Z',
      all_day: false,
      floating: true,
      reminders: ['PT0S'],
    });
    expect(around({ tasks: [float] }, '2026-12-26T06:30:00Z')).toMatchObject([{ body: 'Today at 07:30' }]);
  });
  it('snoozes once and forgets it on the next date', () => {
    const now = at('2026-12-25T14:10:00Z');
    const t = build('tasks', {
      start_at: '2026-12-25T14:00:00.000Z',
      due_at: '2026-12-25T14:00:00.000Z',
      all_day: false,
      reminders: ['PT0S', 'SNOOZE:P0DT0H1M0S'],
      repeat_rule: 'FREQ=DAILY;INTERVAL=1',
    });
    const reminders = snooze(t, 15, now, zone);
    expect(reminders).toEqual(['PT0S', 'SNOOZE:P0DT0H25M0S']);
    expect(reminderAt(t, reminders[1]!, zone)).toBe(now + 15 * 60_000);
    expect(advance({ ...t, reminders }, new Date(now))?.reminders).toEqual(['PT0S']);
    const day = build('tasks', {
      start_at: '2026-12-25T00:00:00.000Z',
      due_at: '2026-12-25T00:00:00.000Z',
      reminders: [],
    });
    expect(reminderAt(day, snooze(day, 60, now, zone)[0]!, zone)).toBe(now + 3_600_000);
  });
  it('nudges a habit only while it is still open', () => {
    const h = build('habits', {
      name: 'Read',
      icon: '📖',
      reminders: ['21:00'],
      repeat_rule: 'FREQ=WEEKLY;TT_TIMES=2',
    });
    const on = (day: string, status: 0 | 1 | 2 = 2) =>
      build('habit_checkins', { habit_id: h.id, day, status });
    expect(around({ habits: [h] }, '2026-12-25T20:00:00Z')).toMatchObject([
      { title: '📖 Read', url: '/habits' },
    ]);
    expect(around({ habits: [h], checkins: [on('2026-12-25')] }, '2026-12-25T20:00:00Z')).toEqual([]);
    expect(
      around({ habits: [h], checkins: [on('2026-12-21'), on('2026-12-22')] }, '2026-12-25T20:00:00Z'),
    ).toEqual([]);
    expect(around({ habits: [h], habitNudges: false }, '2026-12-25T20:00:00Z')).toEqual([]);
  });
  it('announces big days, the daily plan and the end of a focus round', () => {
    const c = build('countdowns', {
      name: 'Ola',
      kind: 'birthday',
      day: '1990-12-28',
      show_age: true,
      repeat_rule: 'FREQ=YEARLY;INTERVAL=1',
      reminders: ['-P2DT15H0M0S'],
    });
    expect(around({ countdowns: [c] }, '2026-12-25T08:00:00Z')).toMatchObject([
      { body: 'In 3 days, turns 36' },
    ]);
    const t = (title: string, day: string, priority: 0 | 5 = 0) =>
      build('tasks', { title, priority, start_at: `${day}T00:00:00.000Z`, due_at: `${day}T00:00:00.000Z` });
    expect(
      around(
        {
          daily: '09:00',
          tasks: [t('Bins', '2026-12-25'), t('Gift', '2026-12-25', 5), t('Old', '2026-12-20')],
        },
        '2026-12-25T08:00:00Z',
      ),
    ).toMatchObject([{ title: '2 tasks for today', body: 'Gift, Bins. 1 overdue' }]);
    const run = begin({ mode: 'pomo', minutes: 20, title: 'Poster' }, at('2026-12-25T10:00:00Z'));
    expect(around({ run }, '2026-12-25T10:20:00Z')).toMatchObject([
      { title: 'Focus finished. Time for a break.', body: 'Poster' },
    ]);
  });
});
