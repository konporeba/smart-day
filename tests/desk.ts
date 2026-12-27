/** A small desk to test with: three lists, and tasks as the pages get them. */
import { type Data, DEFAULT_PREFS } from '@/data';
import { allDayIso, fromDay } from '@/lib/dates';
import { build, db } from '@/lib/db';
import { DEFAULT_RULES, type PlanRules } from '@/lib/planner';
import { putOffsByTask } from '@/lib/postpone';
import type { Task } from '@/lib/types';
import { beginAt, datesOf } from '@/lib/when';
import { asksBy, stepsBy } from '@/lib/waiting';

// 28 December 2026 is a Monday.
export const [SAT, SUN, MON, TUE, WED] = [26, 27, 28, 29, 30].map((n) => `2026-12-${n}`) as [
  string,
  string,
  string,
  string,
  string,
];
export const at = (day: string, h: number, m = 0) => fromDay(day).setHours(h, m);
export const [home, work, meetings] = ['Home', 'Work tasks', 'Meetings'].map((name) =>
  build('lists', { name }),
) as [
  ReturnType<typeof build<'lists'>>,
  ReturnType<typeof build<'lists'>>,
  ReturnType<typeof build<'lists'>>,
];
let n = 0;
export const task = (title: string, list: { id: string } | null, more: Partial<Task> = {}) =>
  build('tasks', { title, list_id: list?.id ?? null, sort_order: (n += 1), ...more });
export const on = (title: string, list: { id: string }, day: string, more: Partial<Task> = {}) =>
  task(title, list, { start_at: allDayIso(day), due_at: allDayIso(day), ...more });
export const timed = (title: string, list: { id: string }, day: string, h: number, minutes: number) =>
  task(title, list, datesOf(beginAt(day, h * 60, minutes), false));

/** What the pages get, from what is stored on the device. */
export async function dataAt(now: number, rules: Partial<PlanRules> = {}): Promise<Data> {
  const today = `2026-12-${new Date(now).getDate()}`;
  const tasks = (await db.rows('tasks').toArray()).filter((t) => !t.deleted_at && t.status === 0);
  const lists = [home, work, meetings];
  const tags = await db.rows('tags').toArray();
  return {
    ...{ userId: 'u', today, now, setPrefs: async () => {}, folders: [], lists, allLists: lists },
    prefs: { ...DEFAULT_PREFS, plan: { ...DEFAULT_RULES, ...rules } },
    ...{ sections: [], tags, tasks, taskById: new Map(tasks.map((t) => [t.id, t])) },
    putOffs: putOffsByTask(await db.rows('task_events').toArray()),
    asks: asksBy(await db.rows('task_events').toArray()),
    steps: stepsBy(await db.rows('tasks').toArray()),
    look: {
      lists: new Map(lists.map((l) => [l.id, l])),
      tags: new Map(tags.map((t) => [t.id, t])),
      sections: [],
      today,
    },
    childTags: () => [],
    listOf: (t) => lists.find((l) => l.id === t.list_id),
  };
}
