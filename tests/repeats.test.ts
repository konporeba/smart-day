import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { spread } from '@/lib/calendar';
import { addDays, startDay } from '@/lib/dates';
import { db } from '@/lib/db';
import { putOffs } from '@/lib/postpone';
import { daysWithin, movedRule, nextDay, splitAt, usualRule, without } from '@/lib/recurrence';
import { commit, undo, write } from '@/lib/store';
import { close, dayOf, onDay, type Reach, reachOf, redating, removing, skip } from '@/lib/tasks';
import type { Task } from '@/lib/types';
import { beginAt, datesOf, endAt, endOn, lengthOf, spanOf } from '@/lib/when';
import { at, home, MON, on, SUN, timed, TUE, WED } from './desk';

const WEEKLY = 'FREQ=WEEKLY;INTERVAL=1;BYDAY=MO';
const THREE = 'FREQ=DAILY;INTERVAL=3';
const END = '2027-01-31';
const days = (rule: string | null, start: string, to = END) => [
  start,
  ...(rule ? daysWithin(rule, start, start, to) : []),
];
const short = (list: string[]) => list.map((d) => d.slice(5)).join(' ');

describe('a rule without some of its days', () => {
  it('leaves out one day and keeps its rhythm', () => {
    const rule = without(THREE, MON, '2027-01-03')!;
    expect(short(days(rule, MON, '2027-01-12'))).toBe('12-28 12-31 01-06 01-09 01-12');
    expect(nextDay(rule, '2026-12-31')).toBe('2027-01-06');
    expect(usualRule(without(WEEKLY, MON, '2027-01-04')!, MON)?.[0]).toBe('Weekly (Monday)');
  });
  it('counts a day that was left out as one of its times', () => {
    const rule = without(`${WEEKLY};COUNT=4`, MON, '2027-01-04')!;
    expect(short(days(rule, MON))).toBe('12-28 01-11 01-18');
    expect(without(`${WEEKLY};COUNT=2`, MON, '2027-01-04')).toBeNull();
  });
  it('takes a day from a list of chosen dates', () => {
    expect(without('BYDATE=20270104,20270109', MON, '2027-01-04')).toBe('BYDATE=20270109');
    expect(without('BYDATE=20270104', MON, '2027-01-04')).toBeNull();
  });
  it('splits before a later day, in every kind of rule', () => {
    for (const rule of [
      WEEKLY,
      `${WEEKLY};COUNT=5`,
      `${WEEKLY};UNTIL=20270125`,
      'BYDATE=20270104,20270111,20270118',
    ]) {
      const [before, after] = splitAt(rule, MON, '2027-01-11');
      const all = days(rule, MON);
      expect([...days(before, MON), ...days(after, '2027-01-11')], rule).toEqual(all);
      expect(days(before, MON), rule).toEqual([MON, '2027-01-04']);
    }
    expect(splitAt(WEEKLY, MON, '2027-01-04')[0]).toBeNull();
  });
});
describe('a rule that moves to another day', () => {
  const after = (rule: string, from: string, to: string, end = END) => {
    const made = movedRule(rule, from, to);
    return short(days(made.rule, made.moved(from), end));
  };
  it('takes its weekday, its day of the month or its place in the month along', () => {
    expect(after(WEEKLY, MON, TUE)).toBe('12-29 01-05 01-12 01-19 01-26');
    expect(after('FREQ=WEEKLY;INTERVAL=1', MON, TUE, '2027-01-12')).toBe('12-29 01-05 01-12');
    expect(movedRule('FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=28', MON, WED).rule).toContain('BYMONTHDAY=30');
    expect(movedRule('FREQ=MONTHLY;INTERVAL=1;BYDAY=2TU', '2027-01-12', '2027-01-20').rule).toContain(
      'BYDAY=3WE',
    );
    expect(
      movedRule('FREQ=YEARLY;INTERVAL=1;BYMONTH=12;BYMONTHDAY=31', '2026-12-31', '2027-01-02').rule,
    ).toBe('FREQ=YEARLY;INTERVAL=1;BYMONTH=1;BYMONTHDAY=2');
    expect(movedRule('FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=-1', '2026-12-31', '2026-12-30').rule).toContain(
      '=30',
    );
  });
  it('moves only that one of several weekdays', () => {
    const { rule, moved } = movedRule('FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,FR', MON, TUE);
    expect(rule).toContain('BYDAY=TU,FR');
    expect([moved(MON), moved('2027-01-01')]).toEqual([TUE, '2027-01-01']);
  });
  it('has as many days as before when it ends, and leaves out the same ones', () => {
    expect(after(`${WEEKLY};UNTIL=20270111`, MON, TUE)).toBe('12-29 01-05 01-12');
    expect(after(`${WEEKLY};UNTIL=20270113`, MON, SUN)).toBe('12-27 01-03 01-10');
    expect(after(without(WEEKLY, MON, '2027-01-04')!, MON, TUE)).toBe('12-29 01-12 01-19 01-26');
  });
});

describe('some days of a repeating task', () => {
  let t: Task;
  const rows = async () => (await db.rows('tasks').toArray()).filter((x) => !x.deleted_at);
  const row = async (id: string) => (await db.rows('tasks').get(id))!;
  /** Every open day with its time, as the calendar shows them. */
  const shown = async (to = '2027-01-12') => {
    const { blocks, bars } = spread(
      (await rows()).filter((x) => x.status === 0),
      '2026-12-01',
      to,
    );
    return [
      ...blocks.map((b) => `${b.day.slice(5)} ${Math.floor(b.from / 60)}-${b.to / 60}`),
      ...bars.map((b) => b.from.slice(5)),
    ]
      .sort()
      .join(', ');
  };
  const add = async (x: Task) => {
    await write([{ table: 'tasks', id: x.id, patch: x }]);
    return x;
  };
  const change = async (x: Task, patch: Partial<Task>, reach?: Reach) => {
    const made = await redating(x, patch, reach);
    await commit('Moved', made.changes);
    return made;
  };
  const timeOf = (day: string, h: number, minutes: number) => datesOf(beginAt(day, h * 60, minutes), false);
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: at(MON, 8) });
    await Promise.all([db.rows('tasks').clear(), db.rows('task_events').clear()]);
    t = await add({
      ...timed('Water the plants', home, MON, 9, 60),
      repeat_rule: WEEKLY,
      created_at: '2026-11-01T00:00:00.000Z',
    });
  });
  const LATER = '2027-01-04';

  it('offers only choices that differ', async () => {
    expect((await reachOf(t))!.choices).toEqual(['one', 'all']);
    expect((await reachOf(onDay(t, LATER)))!).toEqual({
      day: LATER,
      first: MON,
      choices: ['one', 'later', 'all'],
    });
    // A day it does not come on is not a day of its own.
    expect((await reachOf(onDay(t, TUE)))!.day).toBe(MON);
    const twice = await add({ ...t, id: 'twice', repeat_rule: `${WEEKLY};COUNT=2` });
    expect((await reachOf(onDay(twice, LATER)))!.choices).toEqual(['one', 'all']);
    expect(
      (await reachOf(await add({ ...t, id: 'last', repeat_rule: `${WEEKLY};COUNT=1` })))!.choices,
    ).toEqual([]);
    expect(await reachOf(await add(on('Once', home, MON)))).toBeNull();
  });
  it('deletes the day that was picked, and not the nearest one', async () => {
    await commit('Deleted', await removing(onDay(t, LATER), 'one'));
    expect(await shown()).toBe('01-11 9-10, 12-28 9-10');
    await undo();
    expect(await shown()).toBe('01-04 9-10, 01-11 9-10, 12-28 9-10');
    await commit('Deleted', await removing(t, 'one'));
    expect(await shown()).toBe('01-04 9-10, 01-11 9-10');
    await undo();
    await commit('Deleted', await removing(onDay(t, LATER), 'later'));
    expect(await shown()).toBe('12-28 9-10');
    await undo();
    await commit('Deleted', await removing(onDay(t, LATER), 'all'));
    expect(await shown()).toBe('');
  });
  it('skips the day that was picked', async () => {
    await skip(onDay(t, LATER));
    expect(await shown()).toBe('01-11 9-10, 12-28 9-10');
    await skip(t);
    expect(await shown()).toBe('01-11 9-10');
    // Nothing is left of the day that was passed.
    expect((await row(t.id)).repeat_rule).toBe(WEEKLY);
  });
  it('finishes a later day and leaves the ones before it open', async () => {
    await close([onDay(t, LATER)]);
    expect(await shown()).toBe('01-11 9-10, 12-28 9-10');
    const done = (await rows()).filter((x) => x.status === 2);
    expect(done.map((x) => [startDay(x), x.repeat_rule, x.progress])).toEqual([[LATER, null, 100]]);
  });
  it('moves only one day, as a task of its own', async () => {
    const own = await change(onDay(t, LATER), timeOf('2027-01-05', 14, 15), 'one');
    expect(own.id).not.toBe(t.id);
    expect(await shown()).toBe('01-05 14-14.25, 01-11 9-10, 12-28 9-10');
    expect((await row(own.id)).repeat_rule).toBeNull();
    await undo();
    expect(await shown()).toBe('01-04 9-10, 01-11 9-10, 12-28 9-10');
    // The nearest one: the series goes on with the next.
    const near = await change(t, dayOf(t, WED), 'one');
    expect(await shown()).toBe('01-04 9-10, 01-11 9-10, 12-30 9-10');
    const events = await db.rows('task_events').toArray();
    expect(putOffs(events.filter((e) => e.task_id === near.id)).now).toHaveLength(1);
    expect(putOffs(events.filter((e) => e.task_id === t.id)).now).toHaveLength(0);
  });
  it('gives one day its subtasks, with what was not done yet', async () => {
    await add({ ...on('Fill the can', home, SUN), parent_id: t.id });
    await add({ ...t, progress: 50, items: [{ id: 'i', title: 'Roses', done: true }] as Task['items'] });
    const own = await change(onDay(t, LATER), dayOf(t, '2027-01-05'), 'one');
    const kid = (await rows()).find((x) => x.parent_id === own.id)!;
    expect(startDay(kid)).toBe(addDays(SUN, 8));
    expect([(await row(own.id)).progress, (await row(own.id)).items[0]!.done]).toEqual([0, false]);
    expect((await row(t.id)).items[0]!.done).toBe(true);
  });
  it('moves one day and all later ones', async () => {
    await change(onDay(t, LATER), timeOf('2027-01-05', 14, 30), 'later');
    expect(await shown('2027-01-19')).toBe('01-05 14-14.5, 01-12 14-14.5, 01-19 14-14.5, 12-28 9-10');
  });
  it('keeps the number of times when it is split', async () => {
    const some = await add({ ...t, repeat_rule: `${WEEKLY};COUNT=4` });
    await change(onDay(some, LATER), timeOf(LATER, 14, 30), 'later');
    expect(await shown('2027-03-01')).toBe('01-04 14-14.5, 01-11 14-14.5, 01-18 14-14.5, 12-28 9-10');
  });
  it('moves every open day, from whichever one is picked', async () => {
    const to = await change(onDay(t, LATER), timeOf('2027-01-05', 14, 30), 'all');
    expect(to).toMatchObject({ id: t.id, day: '2027-01-05' });
    expect(await shown()).toBe('01-05 14-14.5, 01-12 14-14.5, 12-29 14-14.5');
  });
  it('gives a new rule or reminder to all of them, and stays where it is', async () => {
    const then = onDay(t, LATER);
    const same = { start_at: then.start_at, due_at: then.due_at, all_day: false };
    await change(then, { ...same, reminders: ['-PT5M'], repeat_rule: THREE, repeat_from: 'due' });
    expect(await row(t.id)).toMatchObject({ reminders: ['-PT5M'], repeat_rule: THREE });
    expect(startDay(await row(t.id))).toBe(MON);
  });
  it('can lose its date once or for good', async () => {
    const own = await change(t, dayOf(t, null), 'one');
    expect((await row(own.id)).start_at).toBeNull();
    expect(await shown()).toBe('01-04 9-10, 01-11 9-10');
    await undo();
    await change(t, dayOf(t, null), 'all');
    expect(await row(t.id)).toMatchObject({ start_at: null, repeat_rule: null });
  });
});

describe('the shortest task', () => {
  it('is 15 minutes in the calendar and in the date window', () => {
    const t = timed('Call', home, MON, 9, 15);
    expect(spread([t], MON, MON).blocks[0]).toMatchObject({ from: 540, to: 555 });
    const s = spanOf(t)!;
    expect(lengthOf(endAt(s, 545))).toBe(15);
    expect(lengthOf(endAt(s, 540))).toBe(15);
    expect(lengthOf(endAt(s, 560))).toBe(20);
    expect(lengthOf(endOn({ ...s, to: TUE, clock: [540, 545] }, MON, 30))).toBe(15);
  });
});
