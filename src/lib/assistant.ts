/** Has Claude help with a single task or with many. Whatever comes back is checked here before anyone sees it. */
import type { Data } from '@/data';
import { NoAnswer, reasonOf } from './ask';
import type { Ask, Improved, Place, Smaller, Told, Worded } from './assist';
import { STEPS } from './assist';
import { db, demo, newId } from './db';
import { cleanWords, joinNotes, keepsFacts, ownNotes, splitNotes } from './keywords';
import { displayName } from './list-icons';
import { describe, named } from './lookups';
import { dayKey } from './dates';
import { groundOf } from './offers';
import { openings } from './schedule';
import { create } from './store';
import { supabase } from './sync';
import type { ChecklistItem, Task } from './types';
import { fold } from './views';
import { datesOf, type Span } from './when';

export async function assist<T>(ask: Ask, signal?: AbortSignal): Promise<T> {
  if (import.meta.env.DEV && demo) return (await import('@/demo')).demoAssist(ask) as Promise<T>;
  const { data, error } = await supabase.functions.invoke('assist', { body: ask, signal });
  if (signal?.aborted) throw new NoAnswer('stopped');
  if (error) throw await reasonOf(error);
  return data as T;
}

/** Lists and tags by short names, so that Claude cannot choose one that is not there. */
export function shelvesOf({ lists, tags }: Pick<Data, 'lists' | 'tags'>) {
  // A list of notes is no place for a task.
  const places = lists.filter((l) => l.kind !== 'note');
  const short = (rows: { name: string; about?: string | null }[], sign: string): Place[] =>
    rows.map((r, i) => ({
      ...{ id: `${sign}${i + 1}`, name: displayName(r.name) },
      ...(r.about?.trim() && { about: r.about.trim() }),
    }));
  const idFor = (rows: { id: string }[], sign: string) => (name: unknown) =>
    rows.find((_, i) => `${sign}${i + 1}` === name)?.id;
  const nameFor = (rows: { id: string }[], sign: string) => (id: string | null) => {
    const i = rows.findIndex((r) => r.id === id);
    return i < 0 ? null : `${sign}${i + 1}`;
  };
  return {
    lists: short(places, 'l'),
    tags: short(tags, 'g'),
    listFor: idFor(places, 'l'),
    tagFor: idFor(tags, 'g'),
    listName: nameFor(places, 'l'),
    tagNames: (ids: string[]) => ids.flatMap((id) => nameFor(tags, 'g')(id) ?? []),
  };
}
export type Shelves = ReturnType<typeof shelvesOf>;

/** In characters: a longer description is not rewritten. */
export const LONG = 6000;
async function tell(t: Task, data: Data): Promise<Told> {
  const kids = (await db.rows('tasks').where('parent_id').equals(t.id).toArray()).filter(
    (k) => !k.deleted_at,
  );
  const { list, tags, when } = describe(t, data, () => '');
  return {
    ...{ title: t.title, list, tags, when },
    notes: ownNotes(t.content).slice(0, LONG) || undefined,
    keywords: splitNotes(t.content).words.join(', ') || undefined,
    checklist: t.items.length ? t.items.map((i) => part(i.title, i.done)) : undefined,
    subtasks: kids.length ? kids.map((k) => part(k.title, k.status !== 0)) : undefined,
  };
}
const part = (title: string, done: boolean) => ({ title, ...(done && { done: true as const }) });
const line = (x: unknown) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim() : '');

const links = (s: string): string[] => s.match(/https?:\/\/[^\s)>\]]+/g) ?? [];
/** What would make a task clearer. A part that is good enough is not there. */
export type Better = { title?: string; notes?: string; words?: string[]; items: string[] };
/** The wording Claude has for a new task, as far as nothing gets lost by it. A description is only improved, never made up. */
export function worded(t: Task, said: Worded): Pick<Partial<Task>, 'title' | 'content'> {
  const { own, words } = splitNotes(t.content);
  const title = line(said.title);
  const notes = typeof said.notes === 'string' ? splitNotes(said.notes.trim()).own : '';
  const better = own.trim() && notes && own.length <= LONG && keepsFacts(own, notes);
  const found = cleanWords(said.keywords);
  const content = joinNotes(better ? notes : own, found.length ? found : words);
  return {
    ...(title && title.length <= 200 && title !== t.title && keepsFacts(t.title, title) && { title }),
    ...(content !== t.content && { content }),
  };
}
export async function improve(t: Task, data: Data, signal?: AbortSignal): Promise<Better> {
  const task = await tell(t, data);
  const said = await assist<Improved>({ kind: 'improve', task }, signal);
  const title = line(said?.title);
  const { own, words } = splitNotes(t.content);
  const notes = typeof said?.notes === 'string' ? splitNotes(said.notes.trim()).own : '';
  const found = cleanWords(said?.keywords);
  const have = new Set([...(task.checklist ?? []), ...(task.subtasks ?? [])].map((x) => fold(x.title)));
  const items: string[] = [];
  for (const x of Array.isArray(said?.checklist) ? said.checklist : []) {
    const item = line(x);
    if (!item || have.has(fold(item)) || items.length >= 10) continue;
    have.add(fold(item));
    items.push(item);
  }
  return {
    ...(title && title.length <= 200 && title !== t.title.trim() && { title }),
    ...(notes &&
      notes !== own.trim() &&
      own.length <= LONG &&
      links(own).every((x) => notes.includes(x)) && { notes }),
    ...(found.length > 0 && found.join() !== words.join() && { words: found }),
    items,
  };
}
/** What changes in a task when these parts are used. */
export function bettering(t: Task, b: Better): Partial<Task> {
  const items: ChecklistItem[] = [
    ...t.items,
    ...b.items.map((title) => ({ id: newId(), title, done: false })),
  ];
  return {
    ...(b.title && { title: b.title }),
    ...((b.notes || b.words) && {
      content: joinNotes(b.notes ?? ownNotes(t.content), b.words ?? splitNotes(t.content).words),
    }),
    ...(b.items.length && {
      items,
      progress: Math.round((100 * items.filter((i) => i.done).length) / items.length),
      ...(t.kind !== 'note' && { kind: 'checklist' as const }),
    }),
  };
}

/** The first bit of a task that keeps being put off. */
export type FirstStep = { step: string; minutes: number; reason: string; letGo: boolean };
export async function smaller(t: Task, data: Data, signal?: AbortSignal): Promise<FirstStep> {
  const moves = data.putOffs.get(t.id)?.now ?? [];
  const said = await assist<Smaller>(
    {
      ...{ kind: 'smaller', today: named(data.today) },
      task: {
        ...(await tell(t, data)),
        ...{ added: named(dayKey(new Date(t.created_at))), postponed: moves.length },
        ...(moves[0] && { first_due: named(moves[0].from) }),
      },
    },
    signal,
  );
  const step = line(said?.step).slice(0, 200);
  if (!step) throw new NoAnswer('failed');
  return {
    step,
    minutes: STEPS.includes(said.minutes) ? said.minutes : STEPS.at(-1)!,
    reason: line(said.reason),
    letGo: said.let_go === true,
  };
}
/** The next times a first step fits, by the owner's own rules. */
export function timesFor(t: Task, minutes: number, data: Data): Span[] {
  const ground = groundOf(data);
  return openings(ground.areaOf(t), minutes, dayKey(ground.now), ground, 6);
}
/** Adds the first step under its task, at a time or without one. */
export const addStep = (t: Task, { step, minutes }: FirstStep, span: Span | null, data: Data) =>
  create(
    'tasks',
    {
      ...{ parent_id: t.id, list_id: t.list_id, section_id: t.section_id, priority: t.priority },
      ...{ title: step, sort_order: t.sort_order },
      ...(span
        ? { ...datesOf(span, false), reminders: data.prefs.timedReminders }
        : { estimate_minutes: minutes }),
      time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
    'First step added',
  );
