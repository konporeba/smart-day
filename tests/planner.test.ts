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
  placeId,
  planDays,
  type PlanRules,
  type Wish,
  usualLength,
} from '@/lib/planner';
import type { PutOff } from '@/lib/postpone';
import { timesOn } from '@/lib/schedule';
import { undo, write } from '@/lib/store';
import { applyPlan } from '@/lib/tasks';
import type { Priority, Task } from '@/lib/types';
import { beginAt, datesOf, lengthOf } from '@/lib/when';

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
  more: {
    now?: Date;
    days?: string[];
    rules?: Partial<PlanRules>;
    putOffs?: Map<string, PutOff>;
    wishes?: Wish[];
    guesses?: Map<string, number>;
    quiet?: Set<string>;
  } = {},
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
    wishes: more.wishes,
    guesses: more.guesses,
    quiet: more.quiet,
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
    expect(planDays(2, at(MON, 9), DEFAULT_RULES)).toEqual([MON, TUE]);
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
describe('a time the owner chooses', () => {
  const own = (t: Task, day: string, h: number) => ({ [`at:${t.id}`]: placeId(day, h * 60) });
  it('stands beside the suggestion, and the rest makes way', () => {
    const tasks = [
      on('Books', 'private', '2026-12-24', 30),
      on('Tap', 'private', '2026-12-25', 30),
      on('Bill', 'private', MON, 60),
    ];
    const before = plan(tasks);
    expect(pick(before)).toEqual([
      'Books: late move [Mon 17:00 | Already done | Drop it]',
      'Tap: late move [Mon 17:30 | Already done | Drop it]',
    ]);
    const p = plan(tasks, own(tasks[1]!, MON, 17));
    // In its old place, with the way back.
    expect(p.decisions.map((d) => [d.task.title, d.choice, d.own, d.options[0]!.label])).toEqual([
      ['Books', 'move', null, 'Mon 17:30'],
      ['Tap', 'own', 'Mon 17:00', 'Mon 17:30'],
    ]);
    expect(table(p)).toEqual(['28 17:00-17:30 Tap', '28 17:30-18:00 Books', '28 18:00-19:00 Bill']);
  });
  it('goes before every other answer, also for an overlap', () => {
    const t = timed('Draft', 'work', MON, 14, 60);
    const all = [t, timed('Review', 'meeting', MON, 14, 60)];
    const p = plan(all, { [t.id]: 'leave', ...own(t, WED, 9) });
    expect(pick(p)).toEqual(['Draft: clash own [Mon 08:00 | Leave it]']);
    expect(p.actions).toMatchObject([{ kind: 'move', span: { from: WED, clock: [540, 600] } }]);
    expect(p.rest).toEqual([]);
  });
  it('moves what nothing was asked about, and can be switched off', () => {
    const [a, b] = [timed('Draft', 'work', MON, 14, 60), on('Bill', 'private', MON, 30)];
    const answers = { ...own(a, TUE, 11), ...own(b, TUE, 19) };
    const p = plan([a, b], answers);
    expect(p.rest.map((r) => [r.task.title, r.when, r.own])).toEqual([
      ['Draft', 'Tue 11:00', true],
      ['Bill', 'Tue 19:00', true],
    ]);
    expect(table(plan([a, b], { ...answers, [`time:${a.id}`]: 'no' }))).toEqual([
      '28 14:00-15:00 Draft',
      '29 19:00-19:30 Bill',
    ]);
    // Where it already is, nothing changes.
    expect(plan([a], own(a, MON, 14))).toMatchObject({ actions: [], rest: [], decisions: [] });
  });
  it('is forgotten once it has gone by', () => {
    const t = on('Bill', 'private', MON, 30);
    const at19 = plan([t], own(t, MON, 18), { now: at(MON, 19), days: [MON, TUE] });
    expect(at19.rest.map((r) => [r.when, r.own])).toEqual([['Today 19:00', undefined]]);
  });
  it('is offered from what is free, with the others where the plan puts them', () => {
    const t = on('Report', 'work', MON, 60);
    const all = [t, on('A', 'work', MON, 60, { priority: 5 }), timed('Review', 'meeting', MON, 14, 120)];
    const ground = {
      tasks: all,
      rules: { ...DEFAULT_RULES, focus: 0 },
      areaOf: (x: Pick<Task, 'list_id'>) => x.list_id as Area,
      usual: 30,
      now: at(SUN),
    };
    const times = (day: string, minutes = 60) => timesOn(day, t, minutes, plan(all), ground).map(clock);
    // Without the hour of A, lunch and the meeting; its own hour is free for it.
    expect(times(MON)).toEqual(['9:00', '10:00', '11:00', '13:00', '16:00']);
    expect(times(MON, 240)).toEqual([]);
    expect(times('2027-01-02')).toEqual([]);
    expect(times('2027-01-04', 30)).toHaveLength(8);
  });
});
describe('overlaps after the planned days', () => {
  const FAR = '2027-01-07';
  const draft = timed('Draft', 'work', FAR, 14, 60);
  const review = timed('Review', 'meeting', FAR, 14.5, 60);
  it('are asked about after everything else', () => {
    const late = on('Books', 'private', '2026-12-24', 30);
    const p = plan([draft, review, late]);
    expect(pick(p)).toEqual([
      'Books: late move [Mon 17:00 | Already done | Drop it]',
      'Draft: clash move [Thu 7 Jan 08:00 | Leave it]',
    ]);
    expect([p.decisions.map((d) => d.later), p.decisions[1]!.why]).toEqual([
      [undefined, true],
      'Thu 7 Jan 14:00, at the same time as Review',
    ]);
    expect(p.actions).toContainEqual({ kind: 'move', task: draft, span: beginAt(FAR, 480, 60) });
    expect(plan([draft, review], { [draft.id]: 'leave' }).actions).toEqual([]);
  });
  it('are not asked about again once they may stay, until something else overlaps', () => {
    const quiet = new Set([plan([draft, review]).decisions[0]!.about!]);
    expect(plan([draft, review], {}, { quiet })).toMatchObject({ decisions: [], actions: [] });
    const other = timed('Audit', 'meeting', FAR, 14.5, 60);
    expect(plan([draft, other], {}, { quiet }).decisions).toHaveLength(1);
    expect(pick(plan([draft, review, other], {}, { quiet }))).toEqual([
      'Draft: clash move [Thu 7 Jan 08:00 | Leave it]',
    ]);
    // An answer of today can still be changed.
    expect(plan([draft, review], { [draft.id]: 'leave' }, { quiet }).decisions).toHaveLength(1);
  });
  it('leaves a time outside the usual hours alone once it may stay', () => {
    const dentist = timed('Dentist', 'private', MON, 10, 30);
    const quiet = new Set([plan([dentist]).decisions[0]!.about!]);
    expect(plan([dentist], {}, { quiet })).toMatchObject({ decisions: [], actions: [] });
    // Time that is to stay free is another matter.
    const free: Wish = { kind: 'free', day: MON, hours: [540, 720] };
    expect(plan([dentist], {}, { quiet, wishes: [free] }).decisions[0]!.kind).toBe('away');
  });
  it('asks about nothing else there, and only tells of meetings', () => {
    const [early, visit] = [timed('Early', 'work', FAR, 6, 60), timed('Visit', 'meeting', FAR, 15, 60)];
    expect(plan([early])).toMatchObject({ decisions: [], notes: [], unsized: [] });
    expect(plan([review, visit]).notes).toEqual(['Thu 7 Jan 15:00: Review and Visit overlap']);
    // Every week the same two: that is known.
    const weekly = { repeat_rule: 'FREQ=WEEKLY' };
    expect(
      plan([timed('A', 'meeting', MON, 9, 60, weekly), timed('B', 'meeting', MON, 9, 60, weekly)]).notes,
    ).toEqual(['Mon 09:00: A and B overlap']);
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

describe('what the owner asks for', () => {
  const free = (day: string, from: number, to: number): Wish => ({
    ...{ kind: 'free', day, hours: [from * 60, to * 60] },
  });
  const place = (t: Task, more: Partial<Extract<Wish, { kind: 'place' }>> = {}): Wish => ({
    ...{ kind: 'place', task: t.id, days: [], at: null, hours: null },
    ...more,
  });
  const why = (p: ReturnType<typeof plan>) => p.decisions.map((d) => d.why);

  it('keeps time free, and asks about what is in the way', () => {
    const [tap, call] = [on('Tap', 'private', TUE, 60), timed('Call', 'private', TUE, 18, 30)];
    const meeting = timed('Dinner', 'meeting', TUE, 19, 60);
    const p = plan([tap, call, meeting], {}, { wishes: [free(TUE, 17, 22)] });
    expect(table(p)).toEqual(['29 19:00-20:00 Dinner', '30 17:00-18:00 Tap', '30 18:00-18:30 Call']);
    expect(pick(p)).toEqual([
      'Call: away move [Wed 18:00 | Leave it]',
      'Tap: full move [Wed 17:00 | Keep on Tue]',
    ]);
    expect(why(p)[0]).toBe('Set for Tue 18:00, in time you keep free');
    expect(p.notes).toEqual(['Tue 19:00: Dinner is in time you keep free']);
    expect(p.days[1]!.free).toEqual([[1020, 1320]]);
    const left = plan([call], { [call.id]: 'leave' }, { wishes: [free(TUE, 17, 22)] });
    expect([table(left), left.actions]).toEqual([['29 18:00-18:30 Call'], []]);
  });
  it('puts a task on the day and within the hours asked for, before more important ones', () => {
    const [big, poster] = [
      on('Big', 'work', TUE, 120, { priority: 5 }),
      on('Poster', 'work', MON, 60, { priority: 1 }),
    ];
    expect(table(plan([big, poster], {}, { wishes: [place(poster, { days: [TUE] })] }))).toEqual([
      '29 8:00-9:00 Poster',
      '29 9:00-11:00 Big',
    ]);
    const p = plan([big, poster], {}, { wishes: [place(poster, { days: [TUE], hours: [840, 1020] })] });
    expect(table(p)).toEqual(['29 8:00-10:00 Big', '29 14:00-15:00 Poster']);
    expect([p.decisions, p.rest.map((r) => r.when)]).toEqual([[], ['Tue 08:00', 'Tue 14:00']]);
  });
  it('takes a time that was named as it is; the rest makes way', () => {
    const [bank, draft] = [on('Bank', 'private', TUE, 30), timed('Draft', 'work', TUE, 10, 60)];
    const stand = timed('Stand-up', 'meeting', TUE, 10, 15);
    const p = plan([bank, draft, stand], {}, { wishes: [place(bank, { days: [TUE], at: 600 })] });
    expect(table(p)).toEqual(['29 8:00-9:00 Draft', '29 10:00-10:15 Stand-up', '29 10:00-10:30 Bank']);
    expect(p.notes).toEqual([
      'Tue 10:00: Stand-up and Bank overlap',
      'Tue 10:00: Bank is outside your private time, as you asked',
    ]);
  });
  it('goes outside the usual hours only when the hours asked for lie there', () => {
    const bank = on('Bank', 'private', TUE, 30);
    const within = (from: number, to: number) =>
      table(plan([bank], {}, { wishes: [place(bank, { hours: [from * 60, to * 60] })] }));
    expect(within(9, 12)).toEqual(['29 9:00-9:30 Bank']);
    expect(within(15, 20)).toEqual(['29 17:00-17:30 Bank']);
  });
  it('fetches tasks from elsewhere, and sends them away', () => {
    const idea = task('Idea', 'work', { estimate_minutes: 60 });
    const later = on('Later', 'work', '2027-01-20', 60);
    const wishes = [place(later, { days: [MON] }), place(idea, { days: [MON] })];
    expect(plan([idea, later]).actions).toEqual([]);
    expect(table(plan([idea, later], {}, { wishes }))).toEqual(['28 8:00-9:00 Later', '28 9:00-10:00 Idea']);
    // Unticked, they stay where they are.
    const p = plan([idea, later], { [`time:${idea.id}`]: 'no', [`time:${later.id}`]: 'no' }, { wishes });
    expect([table(p), p.actions, p.days[0]!.loose]).toEqual([[], [], []]);
    const slides = on('Slides', 'work', MON, 60);
    const far = plan([slides], {}, { wishes: [place(slides, { days: ['2027-01-15'] })] });
    expect(far.rest).toMatchObject([{ when: 'Fri 15 Jan, no time yet', from: null }]);
    expect(far.actions).toMatchObject([{ span: { from: '2027-01-15', clock: null } }]);
  });
  it('says so when it does not fit where it was asked for', () => {
    const t = on('Report', 'work', MON, 240);
    const block = timed('Workshop', 'meeting', TUE, 9, 180);
    const p = plan([t, block], {}, { wishes: [place(t, { days: [TUE], hours: [480, 720] })] });
    expect(why(p)).toEqual(['No free 4 h on Tuesday, 08:00–12:00']);
    expect(pick(p)).toEqual(['Report: full move [Tue 13:00 | Keep on Tue]']);
  });
  it('answers an overdue task with the time asked for', () => {
    const t = on('Books', 'private', '2026-12-24', 30);
    const p = plan([t], {}, { wishes: [place(t, { days: [WED], hours: [1200, 1320] })] });
    expect(pick(p)).toEqual(['Books: late move [Wed 20:00 | Already done | Drop it]']);
  });
  it('changes nothing once it is so', () => {
    const t = timed('Bank', 'private', TUE, 10, 30);
    const p = plan([t], {}, { wishes: [place(t, { days: [TUE], at: 600 })] });
    expect([table(p), p.actions, p.decisions]).toEqual([['29 10:00-10:30 Bank'], [], []]);
    expect(table(plan([t], {}, { wishes: [place(t, { days: [WED] })] }))).toEqual(['30 17:00-17:30 Bank']);
  });
  it('fills a day no further than asked', () => {
    const tasks = [
      timed('Stand-up', 'meeting', MON, 9, 60),
      timed('High', 'work', MON, 10, 120, { priority: 5 }),
      timed('Low', 'work', MON, 13, 120, { priority: 1 }),
      on('Loose', 'work', MON, 60),
      on('Tap', 'private', MON, 60),
    ];
    const half: Wish = { kind: 'limit', day: MON, part: 'work', percent: 50 };
    const p = plan(tasks, {}, { wishes: [half] });
    expect(table(p)).toEqual([
      '28 8:00-9:00 Loose',
      '28 9:00-10:00 Stand-up',
      '28 10:00-12:00 High',
      '28 17:00-18:00 Tap',
      '29 8:00-10:00 Low',
    ]);
    expect(why(p)).toEqual(['Set for Mon 13:00, but Monday’s work time is kept to 50%']);
    const none = plan([tasks[3]!], {}, { wishes: [{ ...half, percent: 0 }] });
    expect(why(none)).toEqual(['Monday’s work time is kept to 0%']);
  });
  it('leaves a pause between things', () => {
    const tasks = [
      timed('Stand-up', 'meeting', MON, 9, 60),
      on('A', 'work', MON, 60),
      on('B', 'work', MON, 30),
    ];
    expect(table(plan(tasks, {}, { wishes: [{ kind: 'pause', minutes: 15 }] }))).toEqual([
      '28 8:00-8:30 B',
      '28 9:00-10:00 Stand-up',
      '28 10:15-11:15 A',
    ]);
  });
  it('closes a task nothing had to be decided about', () => {
    const [a, b] = [on('A', 'work', MON, 60), task('B', 'private')];
    const p = plan([a, b], { [`end:${a.id}`]: 'done', [`end:${b.id}`]: 'drop' });
    expect(p.actions).toEqual([
      { kind: 'close', task: a, status: 2 },
      { kind: 'close', task: b, status: -1 },
    ]);
    expect([table(p), p.rest]).toEqual([[], []]);
  });
  it('changes the length of a task that has a time', () => {
    const t = timed('Draft', 'work', MON, 10, 60);
    const p = plan([t], { [`length:${t.id}`]: '90' });
    expect(table(p)).toEqual(['28 10:00-11:30 Draft']);
    expect(p.actions).toMatchObject([{ kind: 'move', span: { clock: [600, 690] } }]);
  });
  it('uses a guessed length until the owner says better', () => {
    const [call, books] = [on('Call', 'private', MON, null), on('Books', 'private', MON, null)];
    const guesses = new Map([[call.id, 15]]);
    const p = plan([call, books], {}, { guesses });
    expect(p.unsized).toEqual([call, books]);
    expect(p.rest.map((r) => r.guess)).toEqual([15, 30]);
    expect(plan([call], { [`length:${call.id}`]: '60' }, { guesses }).rest[0]!.guess).toBe(60);
  });
  it('gives nothing less than 15 minutes, wherever the length comes from', () => {
    const t = on('Call', 'private', MON, null);
    const said = on('Email', 'private', MON, 5);
    const late = timed('Post', 'private', '2026-12-26', 9, 10);
    const fifteen = ['28 17:00-17:15 Call'];
    expect(table(plan([t], {}, { guesses: new Map([[t.id, 10]]) }))).toEqual(fifteen);
    expect(table(plan([t], { [`length:${t.id}`]: '10' }))).toEqual(fifteen);
    expect(plan([said]).actions).toMatchObject([{ kind: 'move', span: { clock: [1020, 1035] } }]);
    const [move] = plan([late]).actions;
    expect(move?.kind === 'move' && lengthOf(move.span)).toBe(15);
    expect([usualLength(5), usualLength(0), usualLength(45)]).toEqual([15, 30, 45]);
  });
  it('leaves a shorter task that has its own time as it is', () => {
    const [a, b] = [timed('Post', 'work', MON, 9, 10), timed('Call', 'work', MON, 9, 30)];
    const next = { ...b, ...datesOf(beginAt(MON, 550, 30), false) };
    const p = plan([a, next]);
    expect(table(p)).toEqual(['28 9:00-9:10 Post', '28 9:10-9:40 Call']);
    expect([p.actions, p.decisions]).toEqual([[], []]);
  });
  it('gives the times asked for before focus time', () => {
    const slides = on('Slides', 'work', '2027-01-08', 300, { priority: 5 });
    const tender = on('Tender', 'work', MON, 60);
    const p = plan(
      [slides, tender],
      {},
      { rules: { focus: 60 }, days: [MON], wishes: [place(tender, { days: [MON] })] },
    );
    expect(table(p)).toEqual(['28 8:00-9:00 Tender', '28 9:00-10:00 Focus: Slides']);
  });
});
