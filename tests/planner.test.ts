import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { allDayIso, fromDay, startDay } from '@/lib/dates';
import { build, db } from '@/lib/db';
import {
  type Answers,
  type Area,
  areaBy,
  DEFAULT_RULES,
  guessArea,
  makePlan,
  percent,
  planDays,
  type PlanRules,
} from '@/lib/planner';
import type { PutOff } from '@/lib/postpone';
import { undo, write } from '@/lib/store';
import { applyPlan } from '@/lib/tasks';
import type { Priority, Task } from '@/lib/types';
import { beginAt, datesOf } from '@/lib/when';

// 28 December 2026 is a Monday.
const [SUN, MON, TUE, WED, THU] = [27, 28, 29, 30, 31].map((n) => `2026-12-${n}`) as [
  string,
  string,
  string,
  string,
  string,
];
const at = (day: string, h = 12, m = 0) => {
  const d = fromDay(day);
  d.setHours(h, m);
  return d;
};
let n = 0;
const task = (title: string, list_id: Area, more: Partial<Task> = {}) =>
  build('tasks', { title, list_id, sort_order: (n += 1), ...more });
/** On a day without a time. */
const on = (title: string, list: Area, day: string, minutes: number | null, more: Partial<Task> = {}) =>
  task(title, list, {
    start_at: allDayIso(day),
    due_at: allDayIso(day),
    all_day: true,
    estimate_minutes: minutes,
    ...more,
  });
const timed = (
  title: string,
  list: Area,
  day: string,
  h: number,
  minutes: number,
  more: Partial<Task> = {},
) => task(title, list, { ...datesOf(beginAt(day, h * 60, minutes), false), ...more });
const slipped = (t: Task, times: number): Map<string, PutOff> => {
  const all = Array.from({ length: times }, () => ({ on: SUN, from: '2026-12-10', to: SUN }));
  return new Map([[t.id, { all, now: all }]]);
};
const plan = (
  tasks: Task[],
  answers: Answers = {},
  more: { now?: Date; days?: string[]; rules?: Partial<PlanRules>; putOffs?: Map<string, PutOff> } = {},
) =>
  makePlan({
    tasks,
    answers,
    now: more.now ?? at(SUN),
    days: more.days ?? [MON, TUE, WED],
    rules: { ...DEFAULT_RULES, focus: 0, ...more.rules },
    areaOf: (t) => t.list_id as Area,
    putOffs: more.putOffs ?? new Map(),
    usual: 30,
  });
const clock = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
/** What ends up where, as "Mon 9:00 Title". */
const table = (p: ReturnType<typeof plan>) =>
  p.days.flatMap((d) => d.blocks.map((b) => `${d.day.slice(8)} ${clock(b.from)}-${clock(b.to)} ${b.title}`));
const load = (p: ReturnType<typeof plan>) => p.days.map((d) => [d.work && percent(d.work), percent(d.home)]);
const pick = (p: ReturnType<typeof plan>) =>
  p.decisions.map(
    (d) => `${d.task.title}: ${d.kind} ${d.choice} [${d.options.map((o) => o.label).join(' | ')}]`,
  );

describe('which days to plan', () => {
  it('starts today, or tomorrow once the working day is over', () => {
    expect(planDays(3, at(MON, 9), DEFAULT_RULES)).toEqual([MON, TUE, WED]);
    expect(planDays(3, at(MON, 17), DEFAULT_RULES)).toEqual([TUE, WED, THU]);
    expect(planDays(1, at(MON, 9), DEFAULT_RULES)).toEqual([TUE]);
  });
});
describe('what a list holds', () => {
  it('goes by its name until the owner says so', () => {
    expect(['💼WORK MEETINGS', '🎯WORK TASKS', '🏠PERSONAL', 'Trening', ''].map(guessArea)).toEqual([
      'meeting',
      'work',
      'private',
      'workout',
      'private',
    ]);
    const of = areaBy(
      { ...DEFAULT_RULES, areas: { a: 'work', inbox: 'work' } },
      new Map([['a', { name: 'X' }]]),
    );
    expect([of({ list_id: 'a', title: 'x' }), of({ list_id: null, title: 'x' })]).toEqual(['work', 'work']);
  });
  it('knows a workout in a private list by its name', () => {
    const of = areaBy(DEFAULT_RULES, new Map([['p', { name: 'Personal' }]]));
    expect(['🏊 Swimming', 'Siłownia', 'Run the backup'].map((title) => of({ list_id: 'p', title }))).toEqual(
      ['workout', 'workout', 'private'],
    );
  });
});
describe('giving tasks a time', () => {
  it('keeps work in work time, private tasks after it and lunch free', () => {
    const p = plan([
      on('Report', 'work', MON, 240),
      on('Slides', 'work', MON, 60),
      on('Groceries', 'private', MON, 45),
      on('Swim', 'workout', MON, 60),
      on('Tap', 'private', MON, 60),
    ]);
    expect(table(p)).toEqual([
      '28 6:00-7:00 Swim',
      '28 8:00-12:00 Report',
      '28 13:00-14:00 Slides',
      '28 17:00-17:45 Groceries',
      '28 17:45-18:45 Tap',
    ]);
    expect(p.decisions).toEqual([]);
    expect(p.rest).toHaveLength(5);
    // 5 of 8.5 hours, and 1 h 45 of 5 hours. A workout in its own time takes from neither.
    expect(load(p)[0]).toEqual([59, 35]);
  });
  it('goes around meetings and repeats, which never move', () => {
    const p = plan([
      timed('Stand-up', 'meeting', MON, 8, 30),
      timed('Pills', 'private', '2026-12-21', 9, 30, { repeat_rule: 'FREQ=DAILY;INTERVAL=1' }),
      on('Report', 'work', MON, 60),
    ]);
    expect(table(p).filter((x) => x.startsWith('28'))).toEqual([
      '28 8:00-8:30 Stand-up',
      '28 9:00-9:30 Pills',
      '28 9:30-10:30 Report',
    ]);
    expect(p.actions.map((a) => [a.kind, a.task.title])).toEqual([
      ['move', 'Report'],
      ['skip', 'Pills'],
    ]);
  });
  it('puts what matters first, and what is late before the rest', () => {
    const p = plan([
      on('Low', 'work', MON, 60, { priority: 1 }),
      on('Late low', 'work', '2026-12-24', 60, { priority: 1 }),
      on('High', 'work', MON, 60, { priority: 5 }),
    ]);
    expect(table(p)).toEqual(['28 8:00-9:00 High', '28 9:00-10:00 Late low', '28 10:00-11:00 Low']);
  });
  it('lets what was postponed most often choose first, among tasks of one priority', () => {
    const [once, often, late, high] = [
      on('Once', 'work', MON, 60, { priority: 3 }),
      on('Often', 'work', MON, 60, { priority: 3 }),
      on('Late', 'work', '2026-12-24', 60, { priority: 3 }),
      on('High', 'work', MON, 60, { priority: 5 }),
    ];
    const putOffs = new Map([...slipped(once, 1), ...slipped(often, 4)]);
    expect(table(plan([once, late, often, high], {}, { putOffs }))).toEqual([
      '28 8:00-9:00 High',
      '28 9:00-10:00 Often',
      '28 10:00-11:00 Once',
      '28 11:00-12:00 Late',
    ]);
  });
  it('lets the more postponed of two tasks at the same time keep it', () => {
    const [a, b] = [timed('A', 'work', MON, 9, 60), timed('B', 'work', MON, 9, 60)];
    expect(table(plan([a, b]))).toEqual(['28 8:00-9:00 B', '28 9:00-10:00 A']);
    expect(table(plan([a, b], {}, { putOffs: slipped(b, 3) }))).toEqual([
      '28 8:00-9:00 A',
      '28 9:00-10:00 B',
    ]);
  });
  it('asks how long a task takes when it does not say, and plans with the answer', () => {
    const t = on('Call', 'private', MON, null);
    expect(plan([t]).rest[0]).toMatchObject({ when: 'Mon 17:00', on: true, guess: 30 });
    const p = plan([t], { [`length:${t.id}`]: '60' });
    expect(p.rest[0]!.guess).toBe(60);
    expect(table(p)).toEqual(['28 17:00-18:00 Call']);
  });
  it('leaves a task without a time when that is refused, and still counts it', () => {
    const t = on('Report', 'work', MON, 255);
    const p = plan([t], { [`time:${t.id}`]: 'no' });
    expect([table(p), p.actions, p.days[0]!.loose]).toEqual([[], [], [t]]);
    expect(load(p)[0]).toEqual([50, 0]);
  });
  it('starts from now on the day itself', () => {
    const p = plan([on('Report', 'work', MON, 60)], {}, { now: at(MON, 14, 20) });
    expect(table(p)).toEqual(['28 14:30-15:30 Report']);
    // Of the 2 h 40 that are left.
    expect(load(p)[0]).toEqual([38, 0]);
  });
  it('leaves out meetings that take the whole day, and notes', () => {
    const p = plan([
      on('Conference', 'meeting', MON, null),
      on('Old conference', 'meeting', '2026-12-20', null),
      on('Colours', 'private', MON, null, { kind: 'note' }),
    ]);
    expect([p.decisions, p.rest, p.days[0]!.bars, load(p)[0]]).toEqual([[], [], [], [0, 0]]);
  });
});
describe('what does not fit', () => {
  const day = [timed('Workshop', 'meeting', MON, 8, 270), on('Report', 'work', MON, 240, { priority: 3 })];
  it('goes to the next day with room, or stays when the owner says so', () => {
    const extra = on('Expenses', 'work', MON, 60);
    const p = plan([...day, extra]);
    expect(pick(p)).toEqual(['Expenses: full move [Tue 08:00 | Keep on Mon]']);
    expect(p.decisions[0]!.why).toBe('No work time left on Monday');
    expect(load(p)[0]).toEqual([100, 0]);
    const kept = plan([...day, extra], { [extra.id]: 'keep' });
    expect(load(kept)[0]).toEqual([112, 0]);
    expect(kept.days[0]!.loose).toEqual([extra]);
    // It has no time already, so there is nothing to change.
    expect(kept.actions.map((a) => a.task.title)).toEqual(['Report']);
  });
  it('never puts work on a day off', () => {
    const sat = '2027-01-02';
    const p = plan(
      [on('Report', 'work', sat, 60)],
      {},
      { days: [sat, '2027-01-03'], now: at('2027-01-01', 18) },
    );
    expect(pick(p)).toEqual(['Report: full move [Mon 08:00 | Keep on Sat]']);
    expect(p.decisions[0]!.why).toBe('Saturday is not a workday');
    expect(p.days[0]!.work).toBeNull();
  });
  it('never splits or shortens a task that is too long', () => {
    const t = on('Everything', 'work', MON, 600);
    const p = plan([t]);
    expect(pick(p)).toEqual(['Everything: full keep [Keep on Mon]']);
    expect(p.decisions[0]!.why).toBe('Only 8 h 30 min of work time left on Monday');
    const split = plan([timed('Review', 'meeting', MON, 10, 60), on('Big', 'work', MON, 270)]);
    expect(split.decisions[0]!.why).toBe('No free 4 h 30 min in one piece on Monday');
    expect(p.actions).toEqual([]);
  });
});
describe('what needs a decision', () => {
  it('offers late tasks the first free time, and drops nothing by itself', () => {
    const t = on('Books', 'private', '2026-12-24', 30);
    const p = plan([t], {}, { putOffs: slipped(t, 4) });
    expect(pick(p)).toEqual(['Books: late move [Mon 17:00 | Already done | Drop it]']);
    expect(p.decisions[0]!.why).toBe('Due 24 Dec, postponed 4 times');
    expect(plan([t], { [t.id]: 'drop' }).actions).toEqual([{ kind: 'close', task: t, status: -1 }]);
    expect(table(plan([t], { [t.id]: `day:${WED}` }))).toEqual(['30 17:00-17:30 Books']);
    expect(plan([t], { [t.id]: 'leave' }).actions).toEqual([]);
    expect(plan([t], { [t.id]: 'later' }).actions).toEqual([
      { kind: 'move', task: t, span: { from: THU, to: THU, clock: null } },
    ]);
  });
  it('leaves a long forgotten small task alone until told', () => {
    const p = plan([on('Shelf', 'private', '2026-12-01', 30)]);
    expect(pick(p)).toEqual(['Shelf: old leave [Leave it | Mon 17:00 | Already done | Drop it]']);
    expect(p.actions).toEqual([]);
  });
  it('offers a small start for a task that keeps slipping', () => {
    const t = on('Poster', 'private', TUE, 120);
    const p = plan([t], {}, { putOffs: slipped(t, 6) });
    expect(pick(p)).toEqual([
      'Poster: slips move [Tue 17:00 | Only 30 min, Tue 17:00 | Already done | Drop it]',
    ]);
    expect(table(plan([t], { [t.id]: 'short' }, { putOffs: slipped(t, 6) }))).toEqual([
      '29 17:00-17:30 Poster',
    ]);
  });
  it('skips a missed repeat rather than moving it', () => {
    const t = timed('Plants', 'private', '2026-12-26', 18, 15, { repeat_rule: 'FREQ=DAILY;INTERVAL=2' });
    const p = plan([t]);
    expect(pick(p)).toEqual(['Plants: missed skip [Skip to Mon | Done | Leave it]']);
    expect(p.actions).toMatchObject([{ kind: 'skip', to: { start_at: at(MON, 18).toISOString() } }]);
  });
  it('skips past a time that has gone by today as well', () => {
    const t = timed('Pills', 'private', MON, 7, 15, { repeat_rule: 'FREQ=DAILY;INTERVAL=1' });
    const p = plan([t], {}, { now: at(TUE, 18), days: [WED, THU] });
    expect(pick(p)).toEqual(['Pills: missed skip [Skip to Wed | Done | Leave it]']);
  });
  it('never moves a meeting that went by', () => {
    const p = plan([timed('Review', 'meeting', '2026-12-23', 10, 60)]);
    expect(pick(p)).toEqual(['Review: past done [It took place | Delete it | Leave it]']);
  });
  it('knows a meeting in another list by its link', () => {
    const t = timed('Call', 'work', MON, 18, 30, { content: 'https://teams.microsoft.com/l/x' });
    expect(plan([t]).decisions).toEqual([]);
  });
  it('asks about a private task in work time, and one at the same time as a meeting', () => {
    const [a, b] = [timed('Dentist papers', 'private', MON, 10, 30), timed('Draft', 'work', MON, 14, 60)];
    const all = [a, b, timed('Review', 'meeting', MON, 14, 60)];
    const p = plan(all);
    expect(pick(p)).toEqual([
      'Draft: clash move [Mon 08:00 | Leave it]',
      'Dentist papers: hours move [Mon 17:00 | Leave it]',
    ]);
    expect(p.decisions.map((d) => d.why)).toEqual([
      'Mon 14:00, at the same time as Review',
      'Set for Mon 10:00, outside your private time',
    ]);
    const left = plan(all, { [a.id]: 'leave', [b.id]: 'leave' });
    expect(left.actions).toEqual([]);
    expect(left.notes).toEqual(['Mon 14:00: Review and Draft overlap']);
  });
  it('asks about work that is still open once the working day is over', () => {
    const p = plan(
      [on('Report', 'work', MON, 60), on('Tap', 'private', MON, 30)],
      {},
      {
        now: at(MON, 18),
        days: [TUE, WED, THU],
      },
    );
    // Tonight there is still time for the private one.
    expect(pick(p)).toEqual(['Report: today move [Tue 08:00 | Already done | Drop it]']);
  });
});
describe('focus time', () => {
  const big = (title: string, more: Partial<Task> = {}) =>
    on(title, 'work', '2027-01-08', null, { priority: 5 as Priority, ...more });
  const rules = { focus: 60 };
  it('keeps an hour each workday for important work that is coming up', () => {
    const p = plan([big('Slides')], {}, { rules });
    expect(pick(p)).toEqual(['Slides: focus yes [1 h each workday | Not now]']);
    expect(table(p)).toEqual([MON, TUE, WED].map((d) => `${d.slice(8)} 8:00-9:00 Focus: Slides`));
  });
  it('never pushes another task away', () => {
    const p = plan([big('Slides'), on('A', 'work', MON, 270), on('B', 'work', MON, 240)], {}, { rules });
    expect(table(p).filter((x) => x.startsWith('28'))).toEqual(['28 8:00-12:30 A', '28 13:00-17:00 B']);
    expect(p.decisions[0]!.options[0]!.label).toBe('1 h: Tue, Wed');
  });
  it('takes what is left when the morning is needed', () => {
    const p = plan([big('Slides'), on('A', 'work', MON, 270)], {}, { rules, days: [MON] });
    expect(table(p)).toEqual(['28 8:00-12:30 A', '28 13:00-14:00 Focus: Slides']);
  });
  it('is not asked for twice, nor for work well under way', () => {
    const t = big('Slides');
    const has = [MON, TUE, WED].map((d) => timed('Focus: Slides', 'work', d, 8, 60));
    expect(plan([t, ...has], {}, { rules }).decisions).toEqual([]);
    expect(plan([big('Slides', { progress: 60 })], {}, { rules }).decisions).toEqual([]);
    expect(plan([t], { [`focus:${t.id}`]: 'no' }, { rules }).actions).toEqual([]);
  });
});
describe('worth knowing', () => {
  it('tells of meetings that overlap or run into lunch', () => {
    const p = plan([timed('A', 'meeting', MON, 12, 60), timed('B', 'meeting', MON, 12.5, 60)]);
    expect(p.notes).toEqual(['Mon 12:30: A and B overlap', 'Mon: A runs into lunch']);
    expect(p.days[0]!.blocks.every((b) => b.clash)).toBe(true);
  });
});
describe('applying a plan', () => {
  const prefs = { timedReminders: ['PT0S'], allDayReminders: [] };
  beforeEach(async () => {
    await Promise.all(db.tables.map((t) => t.clear()));
  });
  it('makes every change at once, and one undo takes all of it back', async () => {
    const rows = [
      on('Report', 'work', MON, 60),
      on('Books', 'private', '2026-12-24', 30),
      on('Shelf', 'private', '2026-12-23', 30),
      timed('Plants', 'private', '2026-12-26', 18, 15, { repeat_rule: 'FREQ=DAILY;INTERVAL=2' }),
      on('Slides', 'work', '2027-01-08', null, { priority: 5 }),
    ];
    await write(rows.map((r) => ({ table: 'tasks' as const, id: r.id, patch: r })));
    const before = await db.rows('tasks').toArray();
    const p = plan(rows, { [rows[2]!.id]: 'drop' }, { rules: { focus: 60 } });
    await applyPlan(p.actions, prefs, at(SUN));
    const by = async (title: string) => (await db.rows('tasks').toArray()).filter((t) => t.title === title);
    expect((await by('Report'))[0]).toMatchObject({ all_day: false, reminders: ['PT0S'] });
    expect((await by('Report'))[0]!.start_at).toBe(at(MON, 9).toISOString());
    expect((await by('Shelf'))[0]!.status).toBe(-1);
    expect(startDay((await by('Plants'))[0]!)).toBe(MON);
    const focus = await by('Focus: Slides');
    expect(focus.map((t) => [t.parent_id, t.list_id])).toEqual(Array(3).fill([rows[4]!.id, 'work']));
    // Moving a late task counts as postponing it.
    const moved = (await db.rows('task_events').toArray()).find((e) => e.task_id === rows[1]!.id);
    expect(moved?.detail).toMatchObject({ from: '2026-12-24', to: MON });
    expect(await undo()).toBe('Plan applied');
    const after = (await db.rows('tasks').toArray()).filter((t) => !t.deleted_at);
    const key = (t: Task) => [t.id, t.start_at, t.due_at, t.all_day, t.status, t.reminders];
    expect(after.map(key).sort()).toEqual(before.map(key).sort());
  });
  it('settles: what was planned stays where it is', async () => {
    const rows = [on('Report', 'work', MON, 60), on('Books', 'private', '2026-12-24', 30)];
    await write(rows.map((r) => ({ table: 'tasks' as const, id: r.id, patch: r })));
    await applyPlan(plan(rows).actions, prefs, at(SUN));
    const again = plan(await db.rows('tasks').toArray());
    expect([again.actions, again.decisions, again.rest]).toEqual([[], [], []]);
  });
});
