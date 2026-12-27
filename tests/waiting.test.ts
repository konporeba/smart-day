import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { inScope } from '@/components/scope';
import { allDayIso, fromDay, lastDay, moveToDay, startDay } from '@/lib/dates';
import { build, db } from '@/lib/db';
import { DEFAULT_RULES, makePlan } from '@/lib/planner';
import { putOffs } from '@/lib/postpone';
import { undo } from '@/lib/store';
import { askAgain, close, putOffNote, setDay, setMany, stillOpen } from '@/lib/tasks';
import type { Task } from '@/lib/types';
import { groupTasks } from '@/lib/views';
import {
  allClosed,
  askedOf,
  asksBy,
  isWaiting,
  people,
  stepsBy,
  stepsText,
  waitingFor,
  waitingText,
  workdaysOn,
} from '@/lib/waiting';

const OLD = '2026-11-01T09:00:00.000Z';
const dated = (day: string) => ({ start_at: allDayIso(day), due_at: allDayIso(day), all_day: true });
const task = (title: string, more: Partial<Task> = {}) => build('tasks', { title, created_at: OLD, ...more });
const put = async (...tasks: Task[]) => {
  await db.rows('tasks').bulkPut(tasks);
  return tasks;
};
const row = async (t: Task) => (await db.rows('tasks').get(t.id))!;
const events = () => db.rows('task_events').toArray();
/** Makes what was noted so far look as if it happened on this day. */
const noted = async (day: string) =>
  db
    .rows('task_events')
    .filter((e) => e.created_at > '2026-12-27')
    .modify({ created_at: fromDay(day).toISOString() });

beforeEach(async () => {
  await db.rows('tasks').clear();
  await db.rows('task_events').clear();
});

describe('a task that waits for someone', () => {
  const how = { workDays: [0, 1, 2, 3, 4], today: '2026-12-25', reminders: ['PT9H'] };
  it('gets a day to check, three workdays on', () => {
    // From a Friday: Monday, Tuesday, Wednesday.
    expect(workdaysOn(how.workDays, '2026-12-25')).toBe('2026-12-30');
    expect(workdaysOn([], '2026-12-25')).toBe('2026-12-28');
    expect(waitingFor(task('A'), '  Austin  Smith ', how)).toEqual({
      waiting_for: 'Austin Smith',
      ...dated('2026-12-30'),
      reminders: ['PT9H'],
    });
  });
  it('keeps the date it has, also when it is the owner’s again', () => {
    const t = task('A', dated('2027-01-04'));
    expect(waitingFor(t, 'Austin', how)).toEqual({ waiting_for: 'Austin' });
    expect(waitingFor(t, ' ', how)).toEqual({ waiting_for: null });
    expect(isWaiting(task('A', { waiting_for: null }))).toBe(false);
  });
  it('says who has it and when to check', () => {
    const t = task('A', { waiting_for: 'Austin', ...dated('2026-12-30') });
    expect(waitingText(t, 0, '2026-12-28')).toBe('Waiting for Austin, check on 30 Dec');
    expect(waitingText(t, 2, '2026-12-30')).toBe('Waiting for Austin, asked twice, time to check');
  });
});

describe('asking again', () => {
  it('counts for whom it was asked, once a day, and is no postponement', async () => {
    const [t] = await put(task('Send the plan', { waiting_for: 'Austin', ...dated('2026-12-20') }));
    await setDay([t!], '2026-12-22');
    await noted('2026-12-20');
    await askAgain(await row(t!), moveToDay(t!, '2026-12-23'));
    await noted('2026-12-22');
    await askAgain(await row(t!), moveToDay(t!, '2026-12-24'));
    await noted('2026-12-22');
    const now = await row(t!);
    expect(startDay(now)).toBe('2026-12-24');
    expect(askedOf(asksBy(await events()), now)).toBe(2);
    expect(putOffs(await events()).all).toEqual([]);
    // The name in another spelling is the same person; another person was not asked yet.
    expect(askedOf(asksBy(await events()), { ...now, waiting_for: 'austin ' })).toBe(2);
    expect(askedOf(asksBy(await events()), { ...now, waiting_for: 'Marta' })).toBe(0);
  });
  it('counts even when the next check is no later, but a move back does not', async () => {
    const [t] = await put(task('A', { waiting_for: 'Austin', ...dated('2026-12-30') }));
    await setDay([t!], '2026-12-29');
    expect(askedOf(asksBy(await events()), t!)).toBe(0);
    await askAgain(await row(t!), moveToDay(t!, '2026-12-29'));
    expect(askedOf(asksBy(await events()), t!)).toBe(1);
    await undo();
    expect(askedOf(asksBy(await events()), t!)).toBe(0);
  });
  it('is told after the date changed', async () => {
    const [t] = await put(task('A', { waiting_for: 'Austin', ...dated('2026-12-20') }));
    await setDay([t!], '2026-12-29');
    expect(await putOffNote(t!)).toBe('Asked Austin once');
  });
  it('starts to count as postponed again once it is the owner’s', async () => {
    const [t] = await put(task('A', { waiting_for: 'Austin', ...dated('2026-12-20') }));
    await setDay([t!], '2026-12-22');
    await noted('2026-12-20');
    await setMany([await row(t!)], { waiting_for: null });
    await setDay([await row(t!)], '2026-12-24');
    expect(putOffs(await events()).now.map((m) => m.to)).toEqual(['2026-12-24']);
    expect(lastDay(await row(t!))).toBe('2026-12-24');
  });
});

describe('a topic with steps', () => {
  it('counts how many are closed', async () => {
    const main = task('Exhibition');
    const kids = ['a', 'b', 'c', 'd'].map((x) => task(x, { parent_id: main.id }));
    kids[0]!.status = 2;
    kids.push(task('gone', { parent_id: main.id, deleted_at: OLD }));
    const s = stepsBy([main, ...kids]).get(main.id)!;
    expect(stepsText(s)).toBe('1 of 4 closed');
    expect(allClosed(s)).toBe(false);
    expect(stepsText({ closed: 4, total: 4 })).toBe('All 4 closed');
    expect(allClosed(undefined)).toBe(false);
  });
  it('knows which open steps would close along with it', async () => {
    const main = task('Exhibition');
    const a = task('a', { parent_id: main.id, waiting_for: 'Austin' });
    const under = task('a1', { parent_id: a.id });
    const b = task('b', { parent_id: main.id, status: 2 });
    const weekly = task('weekly', { repeat_rule: 'FREQ=WEEKLY', ...dated('2026-12-28') });
    const own = task('own', { parent_id: weekly.id });
    await put(main, a, under, b, weekly, own);
    expect((await stillOpen([main])).map((t) => t.title)).toEqual(['a', 'a1']);
    // Chosen together: nothing closes that was not chosen. A repeating task leaves its steps open.
    expect((await stillOpen([main, a, under, weekly])).length).toBe(0);
    await close([main]);
    expect((await row(under)).status).toBe(2);
  });
});

describe('where follow-ups show', () => {
  const look = { lists: new Map(), tags: new Map(), sections: [], today: '2026-12-28' };
  const d = { today: '2026-12-28', look, childTags: () => [] };
  it('gathers them by person, in any spelling', () => {
    const tasks = [
      task('1', { waiting_for: 'Marta' }),
      task('2', { waiting_for: 'austin' }),
      task('3'),
      task('4', { waiting_for: 'Austin' }),
    ];
    expect(tasks.filter((t) => inScope(t, 'waiting', d)).map((t) => t.title)).toEqual(['1', '2', '4']);
    const groups = groupTasks(tasks, 'person', look);
    expect(groups.map((g) => g.tasks.map((t) => t.title))).toEqual([['2', '4'], ['1'], ['3']]);
    expect(groups[1]!.drop).toEqual({ waiting_for: 'Marta' });
    expect(groups[2]!.drop).toEqual({ waiting_for: null });
    expect(people(tasks)).toEqual(['austin', 'Marta']);
  });
  it('leaves them out of the plan of a day', () => {
    const now = new Date(2026, 11, 28, 8);
    const plan = (t: Task) =>
      makePlan({
        ...{ tasks: [t], now, days: ['2026-12-28'], rules: DEFAULT_RULES, areaOf: () => 'work' },
        ...{ putOffs: new Map(), answers: {}, usual: 30 },
      });
    const own = task('Write', dated('2026-12-20'));
    expect(plan(own).decisions).toHaveLength(1);
    const theirs = plan({ ...own, waiting_for: 'Austin' });
    expect([...theirs.decisions, ...theirs.rest, ...theirs.actions]).toEqual([]);
  });
});
