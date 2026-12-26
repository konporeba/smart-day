import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { allDayIso, fromDay } from '@/lib/dates';
import { build, db } from '@/lib/db';
import { alike, compare, together } from '@/lib/meetings';
import type { Area } from '@/lib/planner';
import { fitSize, type Meeting, type Reading, tidy } from '@/lib/screenshot';
import { undo, write } from '@/lib/store';
import { saveMeetings } from '@/lib/tasks';
import type { Task } from '@/lib/types';
import { beginAt, datesOf } from '@/lib/when';

// 28 December 2026 is a Monday.
const [MON, TUE, WED] = ['2026-12-28', '2026-12-29', '2026-12-30'] as const;
const NOW = fromDay(MON);
NOW.setHours(7, 0);
const seen = (title: string, day: string, h: number, minutes: number, more: Partial<Meeting> = {}) => ({
  ...{ title, day, from: h * 60, to: h * 60 + minutes, place: null, cancelled: false, unclear: [], at: null },
  ...more,
});
const picture = (meetings: Meeting[], more: Partial<Reading> = {}): Reading => ({
  ...{ days: [MON, TUE, WED], dated: true, hours: [480, 1020], folded: [], meetings },
  ...more,
});
const kept = (title: string, day: string, h: number, minutes: number, more: Partial<Task> = {}) =>
  build('tasks', {
    ...{ title, list_id: 'meeting', ...datesOf(beginAt(day, h * 60, minutes), false) },
    ...more,
  });
const held = (readings: Reading[], tasks: Task[], now = NOW) => {
  const r = compare(together(readings), readings, tasks, (t) => t.list_id as Area, now);
  return {
    found: r.found.map((f) => `${f.meeting.title}: ${f.state}`),
    gone: r.gone.map((g) => `${g.block.task.title}${g.cancelled ? ' (cancelled)' : ''}`),
  };
};

describe('what was read', () => {
  const event = (more: object = {}) => ({
    ...{ title: 'Review', place: null, day: MON, all_day: false, start: '09:00', end: '10:00' },
    ...{ cancelled: false, unclear: [], x: 500, y: 100, ...more },
  });
  const raw = (...events: object[]) => ({
    ...{
      is_calendar: true,
      dates_visible: true,
      days: [TUE, MON, MON],
      hours: { from: '08:00', to: '17:00' },
    },
    ...{ events, folded_days: [WED, 'soon'] },
  });
  it('is put in order, with places as parts of the picture', () => {
    const r = tidy(raw(event({ start: '11:00', end: '12:00' }), event({ x: 5000 })), 1000, 400);
    expect(r).toMatchObject({ days: [MON, TUE], dated: true, hours: [480, 1020], folded: [WED] });
    expect(r.meetings.map((m) => [m.from, m.to, m.at])).toEqual([
      [540, 600, null],
      [660, 720, [0.5, 0.25]],
    ]);
  });
  it('leaves out whole days, and what cannot be', () => {
    const r = tidy(
      raw(
        event({ all_day: true }),
        event({ all_day: true, start: '00:00', end: '00:00' }),
        event({ start: '00:00', end: '24:00' }),
        event({ start: '00:00', end: '00:00' }),
        event({ start: '10:00', end: '09:00' }),
        event({ start: '25:00' }),
        event({ day: 'Monday' }),
      ),
      1000,
      400,
    );
    expect(r.meetings).toEqual([]);
  });
  it('keeps one that ends at midnight, and flags one without a title', () => {
    const [m] = tidy(raw(event({ start: '22:00', end: '00:00', title: ' ' })), 1000, 400).meetings;
    expect(m).toMatchObject({ from: 1320, to: 1440, title: 'Meeting', unclear: ['title'] });
  });
  it('fits pictures to the size they are read at', () => {
    expect(fitSize(1500, 990)).toEqual([1500, 990]);
    for (const [w, h] of [
      [3840, 2160],
      [1170, 2532],
      [9000, 300],
    ] as const) {
      const [a, b] = fitSize(w, h);
      expect(Math.max(a, b)).toBeLessThanOrEqual(2576);
      expect(Math.ceil(a / 28) * Math.ceil(b / 28)).toBeLessThanOrEqual(4784);
      expect(a / b).toBeCloseTo(w / h, 1);
    }
  });
});

describe('titles', () => {
  it('match with an icon or in another order, and at the same time also when cut off', () => {
    expect(alike('Quarterly rev', '📊 Quarterly review', true)).toBe(true);
    expect(alike('Quarterly rev', '📊 Quarterly review')).toBe(false);
    expect(alike('Canceled: Budget talk', 'Budget talk')).toBe(true);
    expect(alike('Przegląd kwartalny', 'kwartalny przeglad')).toBe(true);
    expect(alike('Budget talk', 'Q1 budget talk with Ewa', true)).toBe(true);
    expect(alike('Budget talk', 'Q1 budget talk with Ewa')).toBe(false);
  });
  it('do not match when they only look alike', () => {
    expect(alike('1:1 with Ewa', '1:1 with Jan', true)).toBe(false);
    expect(alike('Call', 'Callback about the roof', true)).toBe(false);
    expect(alike('👥', '👥', true)).toBe(false);
  });
});

describe('the picture against SmartDay', () => {
  it('tells new meetings from those that are there', () => {
    const r = held(
      [picture([seen('Stand-up', MON, 9, 30), seen('Review', TUE, 14, 60)])],
      [kept('👥 Stand-up', MON, 9, 25)],
    );
    expect(r).toEqual({ found: ['Stand-up: same', 'Review: new'], gone: [] });
  });
  it('finds one at another time or on another day', () => {
    const r = held(
      [picture([seen('Review', TUE, 15, 60), seen('Budget', WED, 9, 60)])],
      [kept('Review', TUE, 14, 60), kept('Budget', MON, 9, 60)],
    );
    expect(r).toEqual({ found: ['Review: moved', 'Budget: moved'], gone: [] });
  });
  it('moves only what surely is the same, and nothing that is over', () => {
    const later = new Date(NOW);
    later.setHours(12, 0);
    const r = held(
      [picture([seen('Sprint', TUE, 9, 30), seen('Budget', WED, 9, 60)])],
      [kept('Sprint planning', TUE, 14, 60), kept('Budget', MON, 9, 60)],
      later,
    );
    expect(r).toEqual({ found: ['Sprint: maybe', 'Budget: new'], gone: [] });
  });
  it('never moves a repeating one, or a task that is not a meeting', () => {
    const weekly = kept('Sync', MON, 9, 30, { repeat_rule: 'FREQ=WEEKLY' });
    const own = kept('Budget', TUE, 9, 30, { list_id: 'work' });
    const r = held([picture([seen('Sync', MON, 11, 30), seen('Budget', TUE, 13, 30)])], [weekly, own]);
    expect(r).toEqual({ found: ['Sync: elsewhere', 'Budget: elsewhere'], gone: [] });
  });
  it('knows each day of a repeating meeting', () => {
    const daily = kept('Stand-up', MON, 9, 30, { repeat_rule: 'FREQ=DAILY' });
    const r = held(
      [picture([seen('Stand-up', MON, 9, 30), seen('Stand-up', TUE, 9, 30), seen('Stand-up', WED, 9, 30)])],
      [daily],
    );
    expect(r).toEqual({ found: ['Stand-up: same', 'Stand-up: same', 'Stand-up: same'], gone: [] });
  });
  it('knows what is already ticked off, also one day of a repeating meeting', () => {
    const later = new Date(NOW);
    later.setHours(8, 0);
    const r = held(
      [picture([seen('Stand-up', MON, 9, 30), seen('Review', TUE, 14, 60), seen('Budget', WED, 13, 60)])],
      [
        kept('Stand-up', MON, 9, 30, { status: 2 }),
        kept('Stand-up', TUE, 9, 30, { repeat_rule: 'FREQ=WEEKLY' }),
        kept('Review', TUE, 14, 60, { status: 2 }),
        kept('Budget', WED, 9, 60, { status: -1 }),
      ],
      later,
    );
    expect(r).toEqual({ found: ['Stand-up: same', 'Review: same', 'Budget: elsewhere'], gone: ['Stand-up'] });
  });
  it('gives a time to one that has only a day', () => {
    const day = (title: string, more: Partial<Task> = {}) =>
      kept(title, TUE, 0, 0, { all_day: true, start_at: allDayIso(TUE), due_at: allDayIso(TUE), ...more });
    const r = held(
      [picture([seen('Review', TUE, 14, 60), seen('Budget', TUE, 9, 60)])],
      [day('Review'), day('Budget', { list_id: 'work' })],
    );
    expect(r).toEqual({ found: ['Budget: elsewhere', 'Review: moved'], gone: [] });
  });
  it('asks before it adds one at the time of another, or with a similar title that day', () => {
    const r = held(
      [picture([seen('Weekly project sync', TUE, 14, 60), seen('Budget', WED, 9, 60)])],
      [kept('Call with the team', TUE, 14, 60), kept('Budget round two', WED, 13, 60)],
    );
    expect(r).toEqual({ found: ['Weekly project sync: maybe', 'Budget: maybe'], gone: [] });
  });
  it('finds nothing new in the same picture once its meetings are saved', () => {
    const all = [seen('Review', TUE, 14, 60), seen('Budget', WED, 9, 60), seen('Late call', WED, 16.75, 45)];
    const saved = all.map((m) => kept(m.title, m.day, m.from / 60, m.to - m.from));
    expect(held([picture(all)], saved).found.every((x) => x.endsWith(': same'))).toBe(true);
  });
  it('asks about meetings the picture should show', () => {
    const tasks = [
      kept('Gone', TUE, 10, 60),
      kept('Before the picture begins', TUE, 7, 30),
      kept('Another week', '2027-01-08', 10, 60),
      kept('A task', TUE, 11, 60, { list_id: 'work' }),
      kept('Whole day', TUE, 0, 0, { all_day: true, start_at: allDayIso(TUE), due_at: allDayIso(TUE) }),
    ];
    expect(held([picture([])], tasks)).toEqual({ found: [], gone: ['Gone'] });
    expect(held([picture([], { days: [MON] })], tasks).gone).toEqual([]);
  });
  it('asks to remove what Outlook shows as cancelled', () => {
    const r = held(
      [
        picture([
          seen('Budget', TUE, 10, 60, { cancelled: true }),
          seen('Other', TUE, 12, 60, { cancelled: true }),
        ]),
      ],
      [kept('Budget', TUE, 10, 60)],
    );
    expect(r).toEqual({ found: ['Other: cancelled'], gone: ['Budget (cancelled)'] });
  });
  it('leaves what is over alone', () => {
    const later = new Date(NOW);
    later.setHours(12, 0);
    const r = held([picture([seen('Early', MON, 9, 30)])], [kept('Missed', MON, 10, 30)], later);
    expect(r).toEqual({ found: ['Early: over'], gone: [] });
  });
  it('counts once what two pictures show', () => {
    const r = held(
      [
        picture([seen('Review', TUE, 14, 60)], { days: [TUE] }),
        picture([seen('Review', TUE, 14, 60), seen('Budget', WED, 9, 60)], { days: [TUE, WED] }),
      ],
      [],
    );
    expect(r.found).toEqual(['Review: new', 'Budget: new']);
  });
});

describe('saving', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map((t) => t.clear()));
  });
  it('is one step, in a new list when there is none for meetings', async () => {
    const rows = [
      kept('Moved', MON, 9, 60, { created_at: '2026-12-01T08:00:00.000Z' }),
      kept('Removed', TUE, 9, 60),
      kept('Weekly', WED, 9, 60, { repeat_rule: 'FREQ=WEEKLY' }),
    ];
    await write(rows.map((r) => ({ table: 'tasks' as const, id: r.id, patch: r })));
    await saveMeetings(
      {
        add: [{ title: 'Review', place: 'Room 4', span: beginAt(TUE, 840, 60) }],
        move: [{ task: rows[0]!, span: beginAt(WED, 600, 60) }],
        remove: [rows[1]!],
        skip: [rows[2]!],
        list: null,
      },
      ['PT0S'],
      NOW,
    );
    const all = await db.rows('tasks').toArray();
    const by = (title: string) => all.find((t) => t.title === title)!;
    const [list] = await db.rows('lists').toArray();
    expect(list).toMatchObject({ name: 'Meetings' });
    expect(by('Review')).toMatchObject({
      list_id: list!.id,
      content: 'Room 4',
      reminders: ['PT0S'],
      all_day: false,
    });
    expect(by('Moved').start_at).toBe(datesOf(beginAt(WED, 600, 60), false).start_at);
    expect(by('Removed').deleted_at).toBeTruthy();
    expect(by('Weekly').start_at).toBe(datesOf(beginAt('2027-01-06', 540, 60), false).start_at);
    // A meeting that others move is not a task put off.
    const moved = (await db.rows('task_events').toArray()).find((e) => e.task_id === rows[0]!.id);
    expect(moved?.detail).toMatchObject({ from: MON, to: WED, plan: true });
    expect(await undo()).toBe('Meetings updated');
    const after = (await db.rows('tasks').toArray()).filter((t) => !t.deleted_at);
    const key = (t: Task) => [t.id, t.start_at, t.due_at];
    expect(after.map(key).sort()).toEqual(rows.map(key).sort());
    expect((await db.rows('lists').toArray()).filter((l) => !l.deleted_at)).toEqual([]);
  });
});
