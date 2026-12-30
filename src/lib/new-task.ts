import type { Data } from '@/data';
import { addDays, allDayIso } from './dates';
import { build } from './db';
import { displayName } from './list-icons';
import { parsedDates, parseQuickAdd } from './quickadd';
import type { Change } from './store';
import type { Tag, Task } from './types';
import { fold } from './views';

/** A task being written: the typed line, what its place says about it, and what was chosen by hand. */
export type NewTask = { text: string; preset: Partial<Task>; own: Partial<Task> };
type Ground = Pick<Data, 'prefs' | 'lists' | 'tags' | 'tasks' | 'today'>;

/**
 * A subtask from one typed line. It is in the list of its task, and has a day, a priority and tags only when the line
 * says so: the usual ones are for tasks of their own. A line of nothing but such words is its title.
 */
export const subtaskOf = (
  { id, list_id, section_id }: Pick<Task, 'id' | 'list_id' | 'section_id'>,
  text: string,
  sort_order: number,
): NewTask => ({
  text,
  preset: { title: text, parent_id: id, start_at: null, due_at: null, priority: 0, tag_ids: [] },
  own: { list_id, section_id, sort_order },
});
export const tagNamed = (t: Tag, name: string) =>
  fold(t.name) === fold(name) || fold(displayName(t.name)) === fold(name);

/** The hand wins over the words, and the words over the place. */
export function readNew(
  { text, preset, own }: NewTask,
  { prefs, lists, today }: Omit<Ground, 'tasks' | 'tags'>,
) {
  const parsed = parseQuickAdd(text, new Date(), {
    dates: prefs.dateWords,
    keepDateText: prefs.keepDateText,
    lists: !preset.parent_id,
  });
  const day =
    prefs.defaultDate === 'today' ? today : prefs.defaultDate === 'tomorrow' ? addDays(today, 1) : null;
  const dates: Partial<Task> = {
    ...(!('start_at' in preset) &&
      day &&
      preset.kind !== 'note' && { start_at: allDayIso(day), due_at: allDayIso(day), all_day: true }),
    ...Object.fromEntries(
      Object.entries(preset).filter(([k]) => ['start_at', 'due_at', 'all_day'].includes(k)),
    ),
    ...parsedDates(parsed, prefs.defaultMinutes),
  };
  if (dates.start_at) dates.reminders = dates.all_day ? prefs.allDayReminders : prefs.timedReminders;
  const named = parsed.list ? lists.find((l) => fold(l.name).includes(fold(parsed.list!))) : undefined;
  const fields: Partial<Task> = {
    list_id: prefs.defaultList && lists.some((l) => l.id === prefs.defaultList) ? prefs.defaultList : null,
    priority: prefs.defaultPriority,
    tag_ids: prefs.defaultTags,
    ...preset,
    ...('start_at' in own ? {} : dates),
    ...(parsed.priority !== null && { priority: parsed.priority }),
    ...(named && { list_id: named.id, section_id: null }),
    ...own,
  };
  /** Whether its list was chosen, by hand, in words or by where it is added. The Inbox as a place is no choice. */
  const listed = 'list_id' in own || !!named || !!preset.list_id || !!preset.section_id || !!own.section_id;
  return { title: parsed.title, tags: parsed.tags, fields, listed };
}
/** The task as it would be added now, with the tags its words ask for. */
export function addNew(
  n: NewTask,
  ground: Ground,
  id?: string,
): { row: Task; changes: Change[]; listed: boolean } {
  const { tags, tasks, prefs } = ground;
  const { title, tags: names, fields, listed } = readNew(n, ground);
  const changes: Change[] = [];
  const tagIds = [...new Set(fields.tag_ids)];
  for (const name of names) {
    let tag = tags.find((t) => tagNamed(t, name))?.id;
    if (!tag) {
      const row = build('tags', { name, sort_order: (tags.at(-1)?.sort_order ?? 0) + 1024 });
      changes.push({ table: 'tags', id: row.id, patch: row });
      tag = row.id;
    }
    if (!tagIds.includes(tag)) tagIds.push(tag);
  }
  const orders = tasks.filter((t) => t.list_id === (fields.list_id ?? null)).map((t) => t.sort_order);
  const row = build('tasks', {
    ...(id && { id }),
    sort_order: prefs.addTo === 'top' ? Math.min(0, ...orders) - 1024 : Math.max(0, ...orders) + 1024,
    ...fields,
    title: title || fields.title || '',
    tag_ids: tagIds,
    time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  changes.push({ table: 'tasks', id: row.id, patch: row });
  return { row, changes, listed };
}

const LEFT = 'sd-left';
/** A page that closes has no time to store a task, so it waits here for the next start. */
export const setAside = (userId: string, changes: Change[]) =>
  localStorage.setItem(LEFT, JSON.stringify({ userId, changes }));
export const dropAside = () => localStorage.removeItem(LEFT);
/** What this account set aside, once. */
export function takeAside(userId: string): Change[] {
  try {
    const left = JSON.parse(localStorage.getItem(LEFT) ?? 'null') as {
      userId: string;
      changes: Change[];
    } | null;
    if (left?.userId !== userId) return [];
    dropAside();
    return left.changes;
  } catch {
    return [];
  }
}
