import {
  addDays,
  dayLabel,
  daysBetween,
  fromDay,
  isOverdue,
  lastDay,
  moveToDay,
  startDay,
  time,
  toLocal,
  touches,
} from './dates';
import { displayName } from './list-icons';
import type { TaskRule, List, Priority, Section, Tag, Task } from './types';

export type Group = { key: string; title: string; tasks: Task[]; tone?: 'late'; drop?: Partial<Task> };
export type GroupBy = 'date' | 'priority' | 'list' | 'tag' | 'section' | 'person' | 'none';
export type SortBy = 'manual' | 'date' | 'priority' | 'title' | 'tag' | 'created' | 'modified';
export type Lookup = { lists: Map<string, List>; tags: Map<string, Tag>; sections: Section[]; today: string };

export const PRIORITIES: { value: Priority; name: string }[] = [
  { value: 5, name: 'High' },
  { value: 3, name: 'Medium' },
  { value: 1, name: 'Low' },
  { value: 0, name: 'None' },
];

/** Date choices a rule can hold, besides "in:N" (due within N days) and "from..to". */
export const DATE_CHOICES: [string, string][] = [
  ['overdue', 'Overdue'],
  ['today', 'Today'],
  ['tomorrow', 'Tomorrow'],
  ['week', 'Next 7 days'],
  ['month', 'Next 30 days'],
  ['later', 'After 7 days'],
  ['none', 'No date'],
  ['repeat', 'Repeating'],
];
export function matchesDate(t: Task, choice: string, today: string, now = new Date()): boolean {
  if (choice === 'none') return !t.due_at;
  if (choice === 'repeat') return !!t.repeat_rule;
  if (!t.due_at) return false;
  if (choice === 'overdue') return isOverdue(t, now);
  if (choice === 'today') return touches(t, today, today);
  if (choice === 'tomorrow') return touches(t, addDays(today, 1), addDays(today, 1));
  if (choice === 'week') return touches(t, today, addDays(today, 6));
  if (choice === 'month') return touches(t, today, addDays(today, 29));
  if (choice === 'later') return startDay(t)! > addDays(today, 6);
  if (choice.startsWith('in:')) return touches(t, today, addDays(today, Number(choice.slice(3))));
  const [from, to] = choice.split('..');
  return !!from && !!to && touches(t, from, to);
}

export const fold = (s: string) => s.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/\p{M}/gu, '');
export function matchesRule(
  t: Task,
  r: TaskRule,
  today: string,
  childTags: (id: string) => string[] = () => [],
  now = new Date(),
): boolean {
  const tests: boolean[] = [];
  if (r.lists?.length) tests.push(r.lists.includes(t.list_id ?? 'inbox'));
  if (r.tags?.length || r.noTags) {
    const wanted = (r.tags ?? []).flatMap((id) => [id, ...childTags(id)]);
    tests.push((!!r.noTags && !t.tag_ids.length) || t.tag_ids.some((id) => wanted.includes(id)));
  }
  if (r.priorities?.length) tests.push(r.priorities.includes(t.priority));
  if (r.dates?.length) tests.push(r.dates.some((d) => matchesDate(t, d, today, now)));
  if (r.kinds?.length) tests.push(r.kinds.includes(t.kind === 'note' ? 'note' : 'task'));
  if (r.keyword?.trim())
    tests.push(
      fold(`${t.title} ${t.content} ${t.items.map((i) => i.title).join(' ')}`).includes(
        fold(r.keyword.trim()),
      ),
    );
  if (!tests.length) return true;
  return r.match === 'any' ? tests.some(Boolean) : tests.every(Boolean);
}

/** A box of the matrix. `hint` says what belongs in it, next to its name. */
export type Quadrant = { name: string; hint?: string; rule: TaskRule };
export const DEFAULT_QUADRANTS: Quadrant[] = [
  {
    name: 'Do now',
    hint: 'Urgent & Important',
    rule: { priorities: [5, 3], dates: ['overdue', 'today'] },
  },
  {
    name: 'Plan',
    hint: 'Not Urgent & Important',
    rule: { priorities: [5, 3], dates: ['tomorrow', 'later', 'week', 'none'] },
  },
  {
    name: 'Clear quickly',
    hint: 'Urgent & Unimportant',
    rule: { priorities: [1, 0], dates: ['overdue', 'today'] },
  },
  {
    name: 'Maybe later',
    hint: 'Not Urgent & Unimportant',
    rule: { priorities: [1, 0], dates: ['tomorrow', 'later', 'week', 'none'] },
  },
];
/** A task sits in the first quadrant whose rule it meets. */
export const quadrantOf = (
  t: Task,
  quadrants: Quadrant[],
  today: string,
  childTags?: (id: string) => string[],
) => quadrants.findIndex((q) => matchesRule(t, q.rule, today, childTags));

/**
 * The smallest change that brings a task to a box, or null when no change of date or priority can.
 * A task goes to the first box that takes it, so meeting this box's rule is not enough: `lands`
 * says whether a changed task really ends up there.
 */
export function fit(
  t: Task,
  rule: TaskRule,
  today: string,
  lands: (t: Task) => boolean,
): Partial<Task> | null {
  const { priorities = [], dates = [] } = rule;
  const days = dates
    .filter((d) => !['overdue', 'none', 'repeat'].includes(d))
    .map((d) => (d === 'today' ? 0 : d === 'later' ? 7 : 1));
  const moves: Partial<Task>[] = [
    {},
    ...[...days, 1, 7].map((n) => moveToDay(t, addDays(today, n))),
    // Last, because the repeats and reminders go with the date.
    ...(dates.includes('none')
      ? [{ start_at: null, due_at: null, all_day: true, repeat_rule: null, reminders: [] }]
      : []),
  ];
  const flags: Partial<Task>[] = [
    {},
    ...priorities.filter((p) => p !== t.priority).map((priority) => ({ priority })),
  ];
  for (const flag of flags)
    for (const move of moves) if (lands({ ...t, ...move, ...flag })) return { ...move, ...flag };
  return null;
}

const text = new Intl.Collator('pl', { numeric: true, sensitivity: 'base' });
export function sortTasks(tasks: Task[], by: SortBy, look: Lookup): Task[] {
  const manual = (a: Task, b: Task) =>
    a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at);
  const date = (a: Task, b: Task) =>
    (a.start_at ?? '9').localeCompare(b.start_at ?? '9') || Number(b.all_day) - Number(a.all_day);
  const firstTag = (t: Task) => look.tags.get(t.tag_ids[0] ?? '')?.name ?? '\uffff';
  const compare: Record<SortBy, (a: Task, b: Task) => number> = {
    manual,
    date: (a, b) => date(a, b) || b.priority - a.priority,
    priority: (a, b) => b.priority - a.priority || date(a, b),
    title: (a, b) => text.compare(displayName(a.title), displayName(b.title)),
    tag: (a, b) => text.compare(firstTag(a), firstTag(b)),
    created: (a, b) => b.created_at.localeCompare(a.created_at),
    modified: (a, b) => (b.updated_at ?? b.created_at).localeCompare(a.updated_at ?? a.created_at),
  };
  return [...tasks].sort((a, b) => Number(b.pinned) - Number(a.pinned) || compare[by](a, b) || manual(a, b));
}

/**
 * What a task takes on when it is dragged to a group: nothing within its own. Of its tags, only that of the group it
 * leaves makes way for the new one. "No tags" is the one that takes all of them.
 */
export function entering(t: Task, to: Group | undefined, groups: Group[]): Partial<Task> {
  const from = groups.find((g) => g.tasks.some((x) => x.id === t.id));
  if (!to?.drop || to === from) return {};
  const tag = to.drop.tag_ids?.[0];
  if (!tag) return to.drop;
  return { tag_ids: [tag, ...t.tag_ids.filter((x) => x !== tag && x !== from?.key)] };
}
export function groupTasks(
  tasks: Task[],
  by: GroupBy,
  look: Lookup,
  listId?: string | null,
  now = new Date(),
): Group[] {
  const groups = new Map<string, Group>();
  const add = (key: string, title: string, t: Task | null, extra: Partial<Group> = {}) => {
    const g = groups.get(key) ?? { key, title, tasks: [], ...extra };
    if (t) g.tasks.push(t);
    groups.set(key, g);
  };
  const pinned = tasks.filter((t) => t.pinned);
  const rest = tasks.filter((t) => !t.pinned);
  for (const t of pinned) add('pinned', 'Pinned', t);
  const { today } = look;
  if (by === 'none') rest.forEach((t) => add('all', '', t));
  if (by === 'priority')
    for (const p of PRIORITIES)
      rest
        .filter((t) => t.priority === p.value)
        .forEach((t) => add(`p${p.value}`, `${p.name} priority`, t, { drop: { priority: p.value } }));
  if (by === 'list') {
    const order = [
      null,
      ...[...look.lists.values()].sort((a, b) => a.sort_order - b.sort_order).map((l) => l.id),
    ];
    for (const id of order)
      rest
        .filter((t) => (look.lists.has(t.list_id ?? '') ? t.list_id : null) === id)
        .forEach((t) =>
          add(id ?? 'inbox', id ? displayName(look.lists.get(id)!.name) : 'Inbox', t, {
            drop: { list_id: id, section_id: null },
          }),
        );
  }
  if (by === 'tag') {
    for (const tag of [...look.tags.values()].sort((a, b) => a.sort_order - b.sort_order))
      rest
        .filter((t) => t.tag_ids[0] === tag.id)
        .forEach((t) => add(tag.id, displayName(tag.name), t, { drop: { tag_ids: [tag.id] } }));
    rest
      .filter((t) => !look.tags.has(t.tag_ids[0] ?? ''))
      .forEach((t) => add('none', 'No tags', t, { drop: { tag_ids: [] } }));
  }
  if (by === 'person') {
    const who = (t: Task) => t.waiting_for?.trim() ?? '';
    const named = rest.filter(who).sort((a, b) => text.compare(who(a), who(b)));
    // Sorted by name only to put the groups in order; inside one, tasks stay as they came.
    for (const name of new Map(named.map((t) => [fold(who(t)), who(t)])).values())
      rest
        .filter((t) => fold(who(t)) === fold(name))
        .forEach((t) => add(`who:${fold(name)}`, name, t, { drop: { waiting_for: name } }));
    rest.filter((t) => !who(t)).forEach((t) => add('mine', 'Mine', t, { drop: { waiting_for: null } }));
  }
  if (by === 'section') {
    const mine = look.sections
      .filter((s) => s.list_id === (listId ?? null))
      .sort((a, b) => a.sort_order - b.sort_order);
    const known = new Set(mine.map((s) => s.id));
    const loose = rest.filter((t) => !known.has(t.section_id ?? ''));
    if (loose.length || !mine.length)
      add('loose', mine.length ? 'No section' : '', null, { drop: { section_id: null } });
    loose.forEach((t) => add('loose', '', t));
    for (const s of mine) {
      add(s.id, s.name, null, { drop: { section_id: s.id } });
      rest.filter((t) => t.section_id === s.id).forEach((t) => add(s.id, s.name, t));
    }
  }
  if (by === 'date') {
    const place = (t: Task): [string, string, Partial<Group>] => {
      if (t.kind === 'note' && !t.due_at) return ['9note', 'Notes', {}];
      if (!t.due_at) return ['8none', 'No date', {}];
      const due = lastDay(t)!;
      if (due < today) return ['0late', 'Overdue', { tone: 'late' }];
      const day = startDay(t)! < today ? today : startDay(t)!;
      if (day > addDays(today, 6)) return ['7later', 'Later', {}];
      return [`1${day}`, dayLabel(day, today), {}];
    };
    const placed = rest.map((t) => [t, place(t)] as const).sort((a, b) => a[1][0].localeCompare(b[1][0]));
    for (const [t, [key, title, extra]] of placed) add(key, title, t, extra);
  }
  void now;
  return [...groups.values()];
}

/** The task that decides where another one belongs: a subtask without a date of its own goes with its parent. */
export function leader(t: Task, byId: Map<string, Task>): Task {
  const seen = new Set<string>();
  while (!t.due_at && t.parent_id && !seen.has(t.id)) {
    const parent = byId.get(t.parent_id);
    if (!parent || parent.status !== 0 || parent.kind === 'note') break;
    seen.add(t.id);
    t = parent;
  }
  return t;
}
/** Tasks by how soon they are due, in the few wide steps that suit a small box. Order is kept inside a step. */
export function horizons(tasks: Task[], today: string, byId = new Map<string, Task>()): Group[] {
  const named = (word: string, day: string) =>
    `${word}, ${fromDay(day).toLocaleDateString('en-GB', { weekday: 'short' })}`;
  const next = addDays(today, 1);
  const steps: [string, string, (t: Task) => boolean][] = [
    ['pinned', 'Pinned', (t) => t.pinned],
    ['none', 'No date', (t) => !t.due_at],
    ['late', 'Overdue', (t) => lastDay(t)! < today],
    ['today', named('Today', today), (t) => startDay(t)! <= today],
    ['tomorrow', named('Tomorrow', next), (t) => startDay(t)! === next],
    ['week', 'Next 7 days', (t) => startDay(t)! <= addDays(today, 6)],
    ['later', 'Later', () => true],
  ];
  const groups = steps.map(([key, title]): Group => ({
    key,
    title,
    tasks: [],
    ...(key === 'late' && { tone: 'late' }),
  }));
  for (const t of tasks) {
    const by = leader(t, byId);
    groups[steps.findIndex(([, , fits]) => fits(by))]!.tasks.push(t);
  }
  // Undated tasks are told apart early but shown last.
  groups.push(...groups.splice(1, 1));
  return groups.filter((g) => g.tasks.length);
}
/** How far away a task is, in the fewest characters: its time today, else the days until it or since it. */
export function daysAway(t: Task, today: string): string {
  if (!t.start_at) return '';
  const from = startDay(t)!;
  const to = lastDay(t)!;
  if (to < today) return `${daysBetween(to, today)} D`;
  if (from > today) return `${daysBetween(today, from)} D`;
  return t.all_day || from !== to ? 'Today' : time(toLocal(t.start_at, t));
}

/** Subtasks whose parent is also shown sit under it; the others stand on their own. */
export function nest(tasks: Task[]) {
  const shown = new Set(tasks.map((t) => t.id));
  const children = new Map<string, Task[]>();
  const top: Task[] = [];
  for (const t of tasks) {
    if (t.parent_id && t.parent_id !== t.id && shown.has(t.parent_id))
      children.set(t.parent_id, [...(children.get(t.parent_id) ?? []), t]);
    else top.push(t);
  }
  return { top, children };
}
/** A position between two neighbours, for drag and drop. */
export const between = (before?: number, after?: number) =>
  before === undefined ? (after ?? 0) - 1024 : after === undefined ? before + 1024 : (before + after) / 2;
