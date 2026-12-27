import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { allDayIso, startDay } from '@/lib/dates';
import { build, db } from '@/lib/db';
import { undo } from '@/lib/store';
import { close, duplicate, moveToList, setParent, trash } from '@/lib/tasks';
import type { Task } from '@/lib/types';
import { batches } from '@/lib/sync';
import {
  daysAway,
  DEFAULT_QUADRANTS,
  entering,
  fit,
  groupTasks,
  horizons,
  leader,
  matchesRule,
  nest,
  type Quadrant,
  quadrantOf,
  sortTasks,
} from '@/lib/views';

const today = '2026-12-25';
const now = new Date(2026, 11, 25, 10);
const on = (day: string | null, more: Partial<Task> = {}) =>
  build('tasks', { ...(day && { start_at: allDayIso(day), due_at: allDayIso(day) }), ...more });
const look = { lists: new Map(), tags: new Map(), sections: [], today };
const get = async (id: string) => (await db.rows('tasks').get(id))!;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  await db.rows('tasks').clear();
  await db.outbox.clear();
});

afterEach(() => vi.useRealTimers());

describe('views', () => {
  it('groups by date, with overdue first and undated last', () => {
    const g = groupTasks(
      [on(null), on('2027-03-01'), on('2026-12-26'), on(today), on('2026-12-20')],
      'date',
      look,
    );
    expect(g.map((x) => x.title)).toEqual(['Overdue', 'Today', 'Tomorrow', 'Later', 'No date']);
  });
  it('shows a task that spans today under Today', () => {
    expect(
      groupTasks(
        [build('tasks', { start_at: allDayIso('2026-12-20'), due_at: allDayIso('2026-12-31') })],
        'date',
        look,
      )[0]!.title,
    ).toBe('Today');
  });
  it('splits a box of the matrix into steps of time, in order and without empty ones', () => {
    const tasks = [
      on(null),
      on('2027-01-01'),
      on('2026-12-31'),
      on('2026-12-26'),
      on(today),
      on('2026-12-20'),
      on('2027-02-01', { pinned: true }),
    ];
    const g = horizons(tasks, today);
    expect(g.map((x) => x.title)).toEqual([
      'Pinned',
      'Overdue',
      'Today, Fri',
      'Tomorrow, Sat',
      'Next 7 days',
      'Later',
      'No date',
    ]);
    expect(g.every((x) => x.tasks.length === 1)).toBe(true);
    expect(horizons([on(today), on(today)], today).map((x) => x.tasks.length)).toEqual([2]);
    expect(horizons([], today)).toEqual([]);
  });
  it('counts a task that is under way as today, and one that ended as overdue', () => {
    const span = (a: string, b: string) => build('tasks', { start_at: allDayIso(a), due_at: allDayIso(b) });
    const steps = [span('2026-12-20', '2026-12-31'), span('2026-12-20', '2026-12-24')];
    expect(horizons(steps, today).map((x) => x.key)).toEqual(['late', 'today']);
    expect(steps.map((t) => daysAway(t, today))).toEqual(['Today', '1 D']);
  });
  it('keeps an undated subtask with its parent, and a dated one on its own day', () => {
    const top = on(today, { priority: 5 });
    const plain = on(null, { parent_id: top.id });
    const deep = on(null, { parent_id: plain.id });
    const dated = on('2026-12-26', { parent_id: top.id });
    const all = [top, plain, deep, dated];
    const byId = new Map(all.map((t) => [t.id, t]));
    expect(all.map((t) => leader(t, byId))).toEqual([top, top, top, dated]);
    expect(horizons(all, today, byId).map((g) => g.tasks)).toEqual([[top, plain, deep], [dated]]);
    // Finished parents, and loops, lead nobody.
    expect(leader(plain, new Map([[top.id, { ...top, status: 2 }]]))).toBe(plain);
    const a = on(null, { id: 'a', parent_id: 'b' });
    const b = on(null, { id: 'b', parent_id: 'a' });
    expect(['a', 'b']).toContain(
      leader(
        a,
        new Map([
          ['a', a],
          ['b', b],
        ]),
      ).id,
    );
  });
  it('says how far away a task is', () => {
    const at = (h: number) => new Date(2026, 11, 25, h).toISOString();
    const timed = build('tasks', { start_at: at(9), due_at: at(10), all_day: false });
    expect(daysAway(timed, today)).toBe('09:00');
    expect(daysAway(on('2026-12-23'), today)).toBe('2 D');
    expect(daysAway(on('2027-01-13'), today)).toBe('19 D');
    expect(daysAway(on(null), today)).toBe('');
  });
  it('puts every task in exactly one default quadrant', () => {
    for (const priority of [0, 1, 3, 5] as const)
      for (const day of [null, '2026-12-20', today, '2026-12-26', '2027-05-01'])
        expect(quadrantOf(on(day, { priority }), DEFAULT_QUADRANTS, today)).toBe(
          (priority >= 3 ? 0 : 2) + (day && day <= today ? 0 : 1),
        );
  });
  describe('a drop on a box of the matrix', () => {
    /** The task after the drop, or null when nothing can bring it there. */
    const drop = (t: Task, to: number, boxes: Quadrant[] = DEFAULT_QUADRANTS) => {
      const patch = fit(t, boxes[to]!.rule, today, (x) => quadrantOf(x, boxes, today) === to);
      return patch && { ...t, ...patch };
    };
    it('brings every task to every default box', () => {
      for (const priority of [0, 1, 3, 5] as const)
        for (const day of [null, '2026-12-20', today, '2026-12-26', '2027-05-01'])
          for (const to of [0, 1, 2, 3])
            expect(quadrantOf(drop(on(day, { priority }), to)!, DEFAULT_QUADRANTS, today)).toBe(to);
    });
    it('moves what is due today or overdue to tomorrow, and keeps its priority when it can', () => {
      for (const day of [today, '2026-12-20']) {
        const plan = drop(on(day, { priority: 3 }), 1)!;
        expect([startDay(plan), plan.priority]).toEqual(['2026-12-26', 3]);
        const later = drop(on(day, { priority: 1 }), 3)!;
        expect([startDay(later), later.priority]).toEqual(['2026-12-26', 1]);
      }
      const both = drop(on(today, { priority: 5 }), 3)!;
      expect([startDay(both), both.priority]).toEqual(['2026-12-26', 1]);
    });
    it('changes no more than it has to', () => {
      const boxes = DEFAULT_QUADRANTS;
      const change = (t: Task, to: number) =>
        fit(t, boxes[to]!.rule, today, (x) => quadrantOf(x, boxes, today) === to);
      expect(change(on(today, { priority: 5 }), 0)).toEqual({});
      expect(change(on('2026-12-28', { priority: 0 }), 1)).toEqual({ priority: 5 });
      expect(change(on(null, { priority: 5 }), 3)).toEqual({ priority: 1 });
    });
    it('follows rules of your own', () => {
      const boxes: Quadrant[] = [
        { name: 'Soon', rule: { dates: ['week'] } },
        { name: 'Month', rule: { dates: ['month'] } },
        { name: 'Someday', rule: { dates: ['none'] } },
        { name: 'Errands', rule: { tags: ['errand'] } },
      ];
      const t = on(today, { repeat_rule: 'FREQ=DAILY;INTERVAL=1' });
      expect(startDay(drop(t, 1, boxes)!)).toBe('2027-01-01');
      expect(drop(t, 2, boxes)).toMatchObject({ start_at: null, repeat_rule: null });
      expect(drop(t, 3, boxes)).toBeNull();
      // The date goes only when nothing else brings the task there.
      const mixed = [boxes[0]!, { name: 'Not yet', rule: { dates: ['none', 'later'] } }];
      expect(startDay(drop(t, 1, mixed)!)).toBe('2027-01-01');
    });
  });
  it('matches rules with all or any', () => {
    const t = on(today, { title: 'Łódź trip', priority: 5, list_id: 'a' });
    expect(matchesRule(t, { priorities: [5], dates: ['today'], lists: ['a'] }, today, undefined, now)).toBe(
      true,
    );
    expect(matchesRule(t, { priorities: [1], dates: ['today'] }, today, undefined, now)).toBe(false);
    expect(matchesRule(t, { match: 'any', priorities: [1], dates: ['today'] }, today, undefined, now)).toBe(
      true,
    );
    expect(matchesRule(t, { keyword: 'lodz' }, today, undefined, now)).toBe(true);
    expect(matchesRule(t, { tags: ['parent'] }, today, () => ['child'], now)).toBe(false);
  });
  it('swaps only the tag of the group a dragged task leaves', () => {
    const tags = new Map(['a', 'b', 'c'].map((id) => [id, build('tags', { id, name: id })]));
    const tagged = (...tag_ids: string[]) => build('tasks', { tag_ids });
    const [both, other, three, plain] = [tagged('a', 'c'), tagged('b'), tagged('c', 'b'), tagged()];
    const pinned = build('tasks', { tag_ids: ['a'], pinned: true });
    const groups = groupTasks([both, other, three, plain, pinned], 'tag', { ...look, tags });
    const to = (title: string) => groups.find((g) => g.title === title);
    const after = (t: Task, title: string) => entering(t, to(title), groups).tag_ids;
    expect(after(both, 'b')).toEqual(['b', 'c']);
    expect(after(three, 'b')).toEqual(['b']);
    expect(after(plain, 'b')).toEqual(['b']);
    expect(after(both, 'No tags')).toEqual([]);
    // It does not leave a tag's group, so it keeps that tag.
    expect(after(pinned, 'b')).toEqual(['b', 'a']);
    // Only the order changes within its own group.
    expect(entering(both, to('a'), groups)).toEqual({});
    expect(entering(both, to('Pinned'), groups)).toEqual({});
  });
  it('keeps the section of a task that is dragged within its own list', () => {
    const lists = new Map(['x', 'y'].map((id) => [id, build('lists', { id, name: id })]));
    const [mine, theirs] = ['x', 'y'].map((list_id) => build('tasks', { list_id, section_id: 's' }));
    const groups = groupTasks([mine!, theirs!], 'list', { ...look, lists });
    expect(entering(mine!, groups[0], groups)).toEqual({});
    expect(entering(mine!, groups[1], groups)).toEqual({ list_id: 'y', section_id: null });
  });
  it('sorts pinned tasks first', () => {
    expect(
      sortTasks(
        [on(today, { title: 'b', priority: 5 }), on(null, { title: 'a', pinned: true })],
        'priority',
        look,
      )[0]!.title,
    ).toBe('a');
  });
  it('keeps a subtask visible when its parent is not shown', () => {
    expect(nest([on(today, { parent_id: 'elsewhere' })]).top).toHaveLength(1);
  });
});

describe('task actions', () => {
  it('leaves a finished copy when a repeating task is completed, and undoes both', async () => {
    const t = on(today, { title: 'Pills', repeat_rule: 'FREQ=DAILY;INTERVAL=1' });
    await db.rows('tasks').add(t);
    await close([t], 2, now);
    const all = await db.rows('tasks').toArray();
    expect(all).toHaveLength(2);
    expect((await get(t.id)).start_at).toBe(allDayIso('2026-12-26'));
    expect(all.find((x) => x.id !== t.id)).toMatchObject({
      status: 2,
      repeat_rule: null,
      start_at: allDayIso(today),
    });
    await undo();
    expect((await get(t.id)).start_at).toBe(allDayIso(today));
    expect((await db.rows('tasks').toArray()).filter((x) => !x.deleted_at)).toHaveLength(1);
  });
  it('completes, moves and trashes subtasks with their parent', async () => {
    const parent = on(null);
    const child = on(null, { parent_id: parent.id });
    const grand = on(null, { parent_id: child.id });
    await db.rows('tasks').bulkAdd([parent, child, grand]);
    await moveToList([parent], 'L');
    expect((await get(grand.id)).list_id).toBe('L');
    await close([await get(parent.id)], 2, now);
    expect((await get(grand.id)).status).toBe(2);
    await trash([await get(parent.id)]);
    expect((await get(grand.id)).deleted_at).toBeTruthy();
  });
  it('refuses loops', async () => {
    const parent = on(null);
    const child = on(null, { parent_id: parent.id });
    await db.rows('tasks').bulkAdd([parent, child]);
    expect(await setParent(parent, child)).toMatch(/inside itself/);
  });
  it('duplicates a task with its subtasks', async () => {
    const parent = on(null, { title: 'P' });
    const child = on(null, { parent_id: parent.id });
    await db.rows('tasks').bulkAdd([parent, child]);
    const id = await duplicate(parent);
    expect(await db.rows('tasks').where('parent_id').equals(id).count()).toBe(1);
  });
});

it('sends one merged patch per row and never mixes column sets', () => {
  const b = batches([
    { table: 'tasks', id: '1', patch: { title: 'a' } },
    { table: 'tasks', id: '1', patch: { title: 'b', priority: 1 } },
    { table: 'tasks', id: '2', patch: { title: 'c' } },
    { table: 'tasks', id: '3', patch: { title: 'd' } },
  ]);
  expect(b.map((x) => x.rows)).toEqual([
    [{ id: '1', title: 'b', priority: 1 }],
    [
      { id: '2', title: 'c' },
      { id: '3', title: 'd' },
    ],
  ]);
});
