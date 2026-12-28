import { useLiveQuery } from 'dexie-react-hooks';
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { today as todayKey } from '@/lib/dates';
import { db } from '@/lib/db';
import { DEFAULT_RULES, type PlanRules } from '@/lib/planner';
import { type PutOff, putOffsByTask } from '@/lib/postpone';
import { write } from '@/lib/store';
import type { Run } from '@/lib/focus';
import type { Folder, List, Priority, Section, Tag, Task, ViewOptions } from '@/lib/types';
import { DEFAULT_QUADRANTS, type Lookup, type Quadrant } from '@/lib/views';
import { type Asks, asksBy, type Steps, stepsBy } from '@/lib/waiting';

export type Show = 'show' | 'hide' | 'auto';
export const SMART = {
  today: 'Today',
  tomorrow: 'Tomorrow',
  week: 'Next 7 days',
  all: 'Everything',
  inbox: 'Inbox',
  waiting: 'Waiting',
  completed: 'Done',
  wontdo: "Won't do",
  trash: 'Trash',
  summary: 'Recap',
} as const;
export type SmartId = keyof typeof SMART;
export type Prefs = {
  text: 'normal' | 'large';
  weekStart: number;
  weekNumbers: boolean;
  completionSound: boolean;
  smart: Record<SmartId, Show>;
  features: {
    calendar: boolean;
    plan: boolean;
    ask: boolean;
    matrix: boolean;
    focus: boolean;
    habits: boolean;
    meetings: boolean;
  };
  defaultList: string | null;
  defaultDate: 'none' | 'today' | 'tomorrow';
  defaultMinutes: number;
  defaultPriority: Priority;
  defaultTags: string[];
  timedReminders: string[];
  allDayReminders: string[];
  addTo: 'top' | 'bottom';
  /** Whether Claude chooses the list and tags of a new task. */
  autoFile: boolean;
  /** Whether Claude words a new task better and gives it key words. */
  autoWord: boolean;
  overdueAt: 'top' | 'bottom';
  dateWords: boolean;
  keepDateText: boolean;
  showDetails: boolean;
  showDone: boolean;
  quadrants: Quadrant[];
  views: Record<string, Partial<ViewOptions>>;
  pomo: { work: number; short: number; long: number; every: number; auto: boolean; sound: string };
  calendar: {
    view: string;
    /** How many days its view Custom shows. */
    days: number;
    showDone: boolean;
    showHabits: boolean;
    showFocus: boolean;
    from: number;
    to: number;
  };
  plan: PlanRules;
  /** How many days Custom plans on the Plan page. */
  daysToPlan: number;
  run: Run | null;
  timeZone: string;
  daily: string | null;
  /** When to remind the owner to plan the next day. */
  evening: string | null;
  habitNudges: boolean;
  /**
   * The owner's name in the notes of meetings, and which meetings were gone through, with the day. `wispr` is there
   * while Wispr Flow is connected: the first day of which meetings count as new.
   */
  meetings: { me: string; read: Record<string, string>; wispr?: string };
};
export const DEFAULT_PREFS: Prefs = {
  text: 'normal',
  weekStart: 0,
  weekNumbers: true,
  completionSound: true,
  smart: {
    today: 'show',
    tomorrow: 'show',
    week: 'show',
    all: 'hide',
    // Claude gives new tasks a list, so it holds only what found none.
    inbox: 'auto',
    waiting: 'auto',
    completed: 'show',
    wontdo: 'auto',
    trash: 'show',
    summary: 'show',
  },
  features: {
    calendar: true,
    plan: true,
    ask: true,
    matrix: true,
    focus: true,
    habits: true,
    meetings: true,
  },
  defaultList: null,
  defaultDate: 'none',
  defaultMinutes: 30,
  defaultPriority: 0,
  defaultTags: [],
  timedReminders: ['PT0S'],
  allDayReminders: [],
  addTo: 'top',
  autoFile: true,
  autoWord: true,
  overdueAt: 'top',
  dateWords: true,
  keepDateText: false,
  showDetails: true,
  showDone: false,
  quadrants: DEFAULT_QUADRANTS,
  views: {},
  pomo: { work: 25, short: 5, long: 15, every: 4, auto: false, sound: 'none' },
  calendar: { view: 'week', days: 5, showDone: true, showHabits: false, showFocus: false, from: 0, to: 24 },
  plan: DEFAULT_RULES,
  daysToPlan: 5,
  run: null,
  // Empty until a device saves its own: the server sends reminders by what is stored, not by this default.
  timeZone: '',
  daily: null,
  evening: null,
  habitNudges: true,
  meetings: { me: '', read: {} },
};
let saving: Promise<unknown> = Promise.resolve();
/** One at a time, so two quick changes never overwrite each other. */
export function savePrefs(
  userId: string,
  p: Partial<Prefs> | ((now: Partial<Prefs>) => Partial<Prefs>),
): Promise<void> {
  const next = saving.then(async () => {
    const now = ((await db.rows('preferences').get(userId))?.data ?? {}) as Partial<Prefs>;
    await write([
      {
        table: 'preferences',
        id: userId,
        patch: { data: { ...now, ...(typeof p === 'function' ? p(now) : p) } },
      },
    ]);
  });
  saving = next.catch(() => {});
  return next;
}
export type Data = {
  userId: string;
  today: string;
  now: number;
  prefs: Prefs;
  setPrefs: (p: Partial<Prefs> | ((now: Partial<Prefs>) => Partial<Prefs>)) => Promise<void>;
  folders: Folder[];
  lists: List[];
  allLists: List[];
  sections: Section[];
  tags: Tag[];
  tasks: Task[];
  taskById: Map<string, Task>;
  /** Tasks that were postponed, by id. */
  putOffs: Map<string, PutOff>;
  /** How often people were asked about their tasks. */
  asks: Asks;
  /** How far along tasks with subtasks are, by id. */
  steps: Map<string, Steps>;
  look: Lookup;
  childTags: (id: string) => string[];
  listOf: (t: Pick<Task, 'list_id'>) => List | undefined;
};
const Ctx = createContext<Data | null>(null);
export const useData = () => useContext(Ctx)!;
const live = <T extends { deleted_at: string | null }>(rows: T[]) => rows.filter((r) => !r.deleted_at);
const ordered = <T extends { sort_order: number; created_at: string }>(rows: T[]) =>
  rows.sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at));

export function DataProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const small = useLiveQuery(async () => {
    const [folders, lists, sections, tags, pref] = await Promise.all([
      db.rows('folders').toArray(),
      db.rows('lists').toArray(),
      db.rows('sections').toArray(),
      db.rows('tags').toArray(),
      db.rows('preferences').get(userId),
    ]);
    return {
      folders: ordered(live(folders)),
      lists: ordered(live(lists)),
      sections: ordered(live(sections)),
      tags: ordered(live(tags)),
      saved: (pref?.data ?? {}) as Partial<Prefs>,
    };
  }, [userId]);
  const open = useLiveQuery(async () => live(await db.rows('tasks').where('status').equals(0).toArray()), []);
  const events = useLiveQuery(() => db.rows('task_events').toArray(), []);
  const putOffs = useMemo(() => putOffsByTask(events ?? []), [events]);
  const asks = useMemo(() => asksBy(events ?? []), [events]);
  const kids = useLiveQuery(() => db.rows('tasks').where('parent_id').above('').toArray(), []);
  const steps = useMemo(() => stepsBy(kids ?? []), [kids]);
  const today = todayKey(new Date(now));
  const value = useMemo<Data | null>(() => {
    if (!small || !open) return null;
    const { saved, lists: allLists, ...rest } = small;
    const D = DEFAULT_PREFS;
    const prefs: Prefs = {
      ...D,
      ...saved,
      smart: { ...D.smart, ...saved.smart },
      features: { ...D.features, ...saved.features },
      pomo: { ...D.pomo, ...saved.pomo },
      calendar: { ...D.calendar, ...saved.calendar },
      plan: { ...D.plan, ...saved.plan },
      meetings: { ...D.meetings, ...saved.meetings },
    };
    const byId = new Map(allLists.map((l) => [l.id, l]));
    const taskById = new Map(open.map((t) => [t.id, t]));
    const shut = new Set(allLists.filter((l) => l.archived_at).map((l) => l.id));
    const under = new Map<string, string[]>();
    for (const t of rest.tags)
      if (t.parent_id) under.set(t.parent_id, [...(under.get(t.parent_id) ?? []), t.id]);
    return {
      ...rest,
      allLists,
      lists: allLists.filter((l) => !l.archived_at),
      tasks: open.filter((t) => !shut.has(t.list_id ?? '')),
      taskById,
      putOffs,
      asks,
      steps,
      userId,
      today,
      now,
      prefs,
      setPrefs: (p) => savePrefs(userId, p),
      look: { lists: byId, tags: new Map(rest.tags.map((t) => [t.id, t])), sections: rest.sections, today },
      childTags: (id) => under.get(id) ?? [],
      listOf: (t) => byId.get(t.list_id ?? ''),
    };
  }, [small, open, putOffs, asks, steps, userId, today, now]);
  useEffect(() => {
    if (value) document.documentElement.dataset.text = value.prefs.text;
  }, [value?.prefs.text]);
  return value && <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
