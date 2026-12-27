/** Turns the notes of a meeting into tasks: Claude finds the steps, the owner goes through them, one change saves them. */
import type { Data, Prefs } from '@/data';
import type { Noted, Topic as Told } from './assist';
import { assist, shelvesOf } from './assistant';
import { allDayIso, dateText } from './dates';
import { build, db, newId } from './db';
import { pastOf } from './filing';
import { describe, named, naming } from './lookups';
import { groundOf } from './offers';
import { type Change, commit } from './store';
import { closing } from './tasks';
import { sameWord, twinsOf, wordsOf } from './twins';
import type { Task } from './types';
import { personOf, samePerson, workdaysOn } from './waiting';

/** The notes of one meeting. */
export type Source = {
  id: string;
  title: string;
  /** The day it was on. */
  day: string;
  notes: string;
  /** Where the notes can be read. */
  link?: string;
};
export type Do = 'mine' | 'follow' | 'skip';
/** What steps go under: an open task, or a new one. */
export type Topic = {
  key: string;
  title: string;
  list: string | null;
  /** Null when nobody chose any: then its steps say what it is about. */
  tags: string[] | null;
  task?: Task;
};
export type Step = {
  key: string;
  do: Do;
  title: string;
  /** Whom the notes name; empty for the owner and for nobody. */
  who: string;
  /** Null for a step that stands on its own, in `list`. */
  topic: string | null;
  list: string | null;
  tags: string[];
  items: string[];
  notes: string;
  /** To do it, or to check on it. */
  day: string | null;
  /** The open task that asks for the same already. */
  same?: Task;
  /** One that sounds alike. It may be something else. */
  like?: Task;
};
export type Finished = { task: Task; why: string; on: boolean };
export type Found = { source: Source; topics: Topic[]; steps: Step[]; done: Finished[] };

/** How a recorder calls someone whose name it does not know. */
export const isUnnamed = (who: string) =>
  /^(speaker|participant|unknown|mówca|rozmówca|uczestnik)\b[\s#]*\d*$/i.test(who.trim());
const line = (x: unknown) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim() : '');
const DAY = /^\d{4}-\d\d-\d\d$/;

const [TOPICS, NOTES] = [100, 60_000];
/** Open tasks that steps may go under: those that have steps, then those the notes seem to be about. */
function topicsIn(data: Data, source: Source): Task[] {
  const { areaOf } = groundOf(data);
  const words = wordsOf(`${source.title} ${source.notes}`.slice(0, 20_000));
  /** How much of a title is in the notes. */
  const about = (t: Task) => {
    const own = wordsOf(t.title);
    return own.length ? own.filter((w) => words.some((x) => sameWord(w, x))).length / own.length : 0;
  };
  const steps = (t: Task) => (data.steps.has(t.id) ? 1 : 0);
  return data.tasks
    .filter((t) => t.kind !== 'note' && !t.parent_id && !t.repeat_rule && areaOf(t) !== 'meeting')
    .map((t) => ({ t, rank: steps(t) * 2 + about(t) }))
    .sort((a, b) => b.rank - a.rank || b.t.created_at.localeCompare(a.t.created_at))
    .slice(0, TOPICS)
    .map((x) => x.t);
}
/** A list for the meetings themselves is no place for what follows from them. */
const placesOf = (data: Data) => {
  const { areaOf } = groundOf(data);
  return data.lists.filter((l) => areaOf({ list_id: l.id, title: '' }) !== 'meeting');
};
/** When to ask someone who was not given a day, by the workdays since the meeting. Never a day that is over. */
export const checkDay = ({ day }: Pick<Source, 'day'>, { prefs, today }: Pick<Data, 'prefs' | 'today'>) => {
  const check = workdaysOn(prefs.plan.workDays, day);
  return check < today ? today : check;
};
/** The day a step is on once it is this kind of task. */
export function dayFor(kind: Do, said: string | null, source: Source, data: Pick<Data, 'prefs' | 'today'>) {
  if (kind !== 'follow') return said;
  return said ? (said < data.today ? data.today : said) : checkDay(source, data);
}

export async function readSteps(source: Source, data: Data, signal?: AbortSignal): Promise<Found> {
  const { today, prefs } = data;
  const shelves = shelvesOf({ lists: placesOf(data), tags: data.tags });
  const names: string[] = [];
  const { nameFor, idFor } = naming(names);
  const open = topicsIn(data, source);
  const kids = new Map<string, Task[]>();
  for (const t of data.tasks) if (t.parent_id) kids.set(t.parent_id, [...(kids.get(t.parent_id) ?? []), t]);
  const who = (t: Task) => personOf(t) || undefined;
  const topics = open.map((t): Told => {
    const task = nameFor(t.id);
    const steps = (kids.get(t.id) ?? []).map((k) => ({
      ...{ task: nameFor(k.id), title: k.title, who: who(k) },
      when: describe(k, data, () => '').when,
    }));
    return {
      ...{ task, title: t.title, list: shelves.listName(t.list_id), who: who(t) },
      ...(steps.length && { steps }),
    };
  });
  const closed = await db.rows('tasks').where('status').equals(2).toArray();
  const said = await assist<Noted>(
    {
      ...{ kind: 'steps', today: named(today), me: prefs.meetings.me },
      meeting: { title: source.title, day: named(source.day), notes: source.notes.slice(0, NOTES) },
      ...{ topics, lists: shelves.lists, tags: shelves.tags },
      past: pastOf([source.title], [...data.tasks, ...closed], shelves),
    },
    signal,
  );
  /** An open task by its short name, as long as it is still there. */
  const taskFor = (name: unknown) =>
    typeof name === 'string' ? data.taskById.get(idFor(name) ?? '') : undefined;
  const tagsIn = (ids: unknown) =>
    [...new Set((Array.isArray(ids) ? ids : []).flatMap((g) => shelves.tagFor(g) ?? []))].slice(0, MOST_TAGS);
  const found: Topic[] = [];
  const topicFor = (name: unknown): string | null => {
    if (typeof name !== 'string') return null;
    const task = taskFor(name);
    // A step of a topic is no topic itself, so what belongs to it goes beside it.
    const own = task?.parent_id ? data.taskById.get(task.parent_id) : task;
    const key = own ? own.id : name;
    if (found.some((t) => t.key === key)) return key;
    if (own) {
      found.push({ key, title: own.title, list: own.list_id, tags: own.tag_ids, task: own });
      return key;
    }
    const made = (Array.isArray(said.topics) ? said.topics : []).find((t) => t?.id === name);
    const title = line(made?.title).slice(0, 200);
    if (!title) return null;
    const tags = tagsIn(made!.tags);
    found.push({ key, title, list: shelves.listFor(made!.list) ?? null, tags: tags.length ? tags : null });
    return key;
  };
  const steps = (Array.isArray(said?.steps) ? said.steps : []).slice(0, 60).flatMap((x): Step[] => {
    const title = line(x?.title).slice(0, 300);
    if (!title) return [];
    const name = line(x.who);
    const own = name === 'me' || (!!name && samePerson(name, prefs.meetings.me));
    const same = taskFor(x.same);
    const kind: Do = same || (!own && x.matters !== true) ? 'skip' : own || !name ? 'mine' : 'follow';
    const due = line(x.due);
    const day = DAY.test(due) && !Number.isNaN(Date.parse(due)) ? due : null;
    const topic = topicFor(x.topic);
    const like = same ? undefined : twinsOf(title, data.tasks)[0];
    return [
      {
        ...{ key: newId(), do: kind, title, who: own ? '' : name, topic },
        list: topic ? null : (shelves.listFor(x.list) ?? null),
        tags: tagsIn(x.tags),
        items: (Array.isArray(x.checklist) ? x.checklist : []).map(line).filter(Boolean).slice(0, 15),
        ...{ notes: typeof x.notes === 'string' ? x.notes.trim() : '', day },
        ...(same && { same }),
        ...(like && { like }),
      },
    ];
  });
  const over = new Set<string>();
  const done = (Array.isArray(said?.done) ? said.done : []).flatMap((x): Finished[] => {
    const task = taskFor(x?.task);
    // One with open steps is not finished, whatever was said.
    const rest = task && data.steps.get(task.id);
    if (!task || over.has(task.id) || task.repeat_rule || (rest && rest.closed < rest.total)) return [];
    over.add(task.id);
    // Closing is the owner's to decide, so nothing is ticked in advance.
    return [{ task, why: line(x.why), on: false }];
  });
  return { source, topics: found, steps, done };
}

const KEPT = 300;
/** Remembers that a meeting was gone through; the oldest are forgotten in the end. */
export function seen(was: Prefs['meetings'] | undefined, id: string, day: string): Prefs['meetings'] {
  const read = Object.entries(was?.read ?? {}).filter(([k]) => k !== id);
  return { me: '', ...was, read: Object.fromEntries([...read.slice(1 - KEPT), [id, day]]) };
}

/** Takes that back, along with the steps. */
export function unseen(was: Prefs['meetings'], id: string): Prefs['meetings'] {
  return { ...was, read: Object.fromEntries(Object.entries(was.read).filter(([k]) => k !== id)) };
}

/** Whom the notes only number: the owner says who that was. */
export const unnamed = (steps: Step[]) => [...new Set(steps.map((s) => s.who).filter(isUnnamed))];
/** A step for someone else, or for the owner when there is no name. Skipped ones stay skipped. */
export const givenTo = (s: Step, who: string): Step => ({
  ...s,
  who,
  do: s.do === 'skip' ? 'skip' : who ? 'follow' : 'mine',
});

const MOST_TAGS = 3;
/** The tags of a topic: its own, else those that most of its steps have. */
export function tagsOf(topic: Topic, steps: Step[]): string[] {
  if (topic.tags) return topic.tags;
  const uses = new Map<string, number>();
  for (const s of steps)
    if (s.topic === topic.key && s.do !== 'skip')
      for (const id of s.tags) uses.set(id, (uses.get(id) ?? 0) + 1);
  return [...uses]
    .sort((a, b) => b[1] - a[1])
    .slice(0, MOST_TAGS)
    .map(([id]) => id);
}

/** Where a task came from, at the end of its notes. */
export const sourceLine = ({ title, day, link }: Source, today?: string) =>
  `From ${link ? `[${title.replace(/[[\]]/g, '')}](${link})` : `“${title}”`}, ${dateText(day, today)}`;

/** A line of its own, so that what the owner writes below or above it does no harm. */
const CAME = /^From (?:\[([^\]\n]+)\]\(\S+\)|“([^”\n]+)”), .+$/m;
/** The meeting a task came from. */
export const meetingOf = (t: Pick<Task, 'content'>) => {
  const m = CAME.exec(t.content ?? '');
  return m && (m[1] ?? m[2]!);
};
/**
 * What came out of meetings and is not closed yet: each topic with all its open steps, then the tasks that stand on
 * their own. What is due first stands first.
 */
export function stillOpen({ tasks, taskById }: Pick<Data, 'tasks' | 'taskById'>) {
  const open = tasks.filter((t) => t.kind !== 'note' && t.status === 0);
  const topics = new Set<string>();
  const alone: Task[] = [];
  for (const t of open) {
    if (!meetingOf(t)) continue;
    const parent = taskById.get(t.parent_id ?? '');
    if (parent?.status === 0) topics.add(parent.id);
    else alone.push(t);
  }
  const at = (t: Task) => t.start_at ?? '9';
  const sorted = (list: Task[]) =>
    list.sort((a, b) => at(a).localeCompare(at(b)) || a.sort_order - b.sort_order);
  const groups = [...topics].map((id) => ({
    topic: taskById.get(id)! as Task | null,
    steps: sorted(open.filter((t) => t.parent_id === id)),
  }));
  groups.sort((a, b) => at(a.steps[0]!).localeCompare(at(b.steps[0]!)));
  return alone.length ? [...groups, { topic: null, steps: sorted(alone) }] : groups;
}

/** What the chosen steps take: new topics, tasks under them and on their own, and those that are finished. */
export async function savingSteps({ source, topics, steps, done }: Found, data: Data): Promise<Change[]> {
  const chosen = steps.filter((s) => s.do !== 'skip' && s.title.trim() && (s.do === 'mine' || s.who.trim()));
  const { prefs, today } = data;
  const time_zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const changes: Change[] = [];
  const add = (row: Task) => {
    changes.push({ table: 'tasks', id: row.id, patch: row });
    return row;
  };
  const lowest = (list: string | null) => {
    const orders = [
      ...data.tasks.filter((t) => t.list_id === list).map((t) => t.sort_order),
      ...changes.flatMap((c) =>
        c.table === 'tasks' && c.patch.list_id === list && !c.patch.parent_id ? [c.patch.sort_order!] : [],
      ),
    ];
    return prefs.addTo === 'top' ? Math.min(0, ...orders) - 1024 : Math.max(0, ...orders) + 1024;
  };
  const under = new Map<string, Pick<Task, 'id' | 'list_id' | 'section_id'> & { last: number }>();
  for (const t of topics) {
    const own = chosen.filter((s) => s.topic === t.key);
    if (!own.length) continue;
    const stored = t.task && (await db.rows('tasks').get(t.task.id));
    if (stored && !stored.deleted_at && stored.status === 0) {
      const kids = await db.rows('tasks').where('parent_id').equals(stored.id).toArray();
      const last = Math.max(0, ...kids.filter((k) => !k.deleted_at).map((k) => k.sort_order));
      const { id, list_id, section_id } = stored;
      under.set(t.key, { id, list_id, section_id, last });
      continue;
    }
    const { id, list_id } = add(
      build('tasks', {
        ...{ title: t.title.trim() || source.title, list_id: t.list, tag_ids: tagsOf(t, own), time_zone },
        sort_order: lowest(t.list),
      }),
    );
    under.set(t.key, { id, list_id, section_id: null, last: 0 });
  }
  for (const s of chosen) {
    const to = s.topic ? under.get(s.topic) : undefined;
    const day = dayFor(s.do, s.day, source, data);
    const content = [s.notes, sourceLine(source, today)].filter(Boolean).join('\n\n');
    if (to) to.last += 1024;
    add(
      build('tasks', {
        ...{ title: s.title.trim(), content, tag_ids: s.tags, time_zone },
        ...(to
          ? { parent_id: to.id, list_id: to.list_id, section_id: to.section_id, sort_order: to.last }
          : { list_id: s.list, sort_order: lowest(s.list) }),
        ...(s.items.length && {
          kind: 'checklist' as const,
          items: s.items.map((title) => ({ id: newId(), title, done: false })),
        }),
        ...(day && { start_at: allDayIso(day), due_at: allDayIso(day), reminders: prefs.allDayReminders }),
        ...(s.do === 'follow' && { waiting_for: s.who.trim() }),
      }),
    );
  }
  const over = done.flatMap((d) => (d.on ? (data.taskById.get(d.task.id) ?? []) : []));
  return [...changes, ...(await closing(over))];
}
export async function saveSteps(found: Found, data: Data): Promise<void> {
  await commit(`Steps from “${found.source.title}”`, await savingSteps(found, data));
}
