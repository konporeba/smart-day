import { useLiveQuery } from 'dexie-react-hooks';
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { today as todayKey } from '@/lib/dates';
import { db } from '@/lib/db';
import { write } from '@/lib/store';
import type { Run } from '@/lib/focus';
import type { Filter, Folder, List, Priority, Section, Tag, Task, ViewOptions } from '@/lib/types';
import { DEFAULT_QUADRANTS, type Lookup, type Quadrant } from '@/lib/views';

export type Show = 'show' | 'hide' | 'auto';
export const SMART = {
  today: 'Today',
  tomorrow: 'Tomorrow',
  week: 'Next 7 days',
  all: 'Everything',
  inbox: 'Inbox',
  completed: 'Done',
  wontdo: "Won't do",
  trash: 'Trash',
  summary: 'Recap',
} as const;
export type SmartId = keyof typeof SMART;
export type Prefs = {
  theme: 'system' | 'light' | 'dark';
  text: 'normal' | 'large';
  weekStart: number;
  weekNumbers: boolean;
  completionSound: boolean;
  smart: Record<SmartId, Show>;
  features: { calendar: boolean; matrix: boolean; focus: boolean; habits: boolean; countdowns: boolean };
  defaultList: string | null;
  defaultDate: 'none' | 'today' | 'tomorrow';
  defaultMinutes: number;
  defaultPriority: Priority;
  defaultTags: string[];
  timedReminders: string[];
  allDayReminders: string[];
  addTo: 'top' | 'bottom';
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
    showDone: boolean;
    showHabits: boolean;
    showFocus: boolean;
    from: number;
    to: number;
  };
  run: Run | null;
  timeZone: string;
  daily: string | null;
  habitNudges: boolean;
};
export const DEFAULT_PREFS: Prefs = {
  theme: 'system',
  text: 'normal',
  weekStart: 0,
  weekNumbers: true,
  completionSound: true,
  smart: {
    today: 'show',
    tomorrow: 'show',
    week: 'show',
    all: 'hide',
    inbox: 'show',
    completed: 'show',
    wontdo: 'auto',
    trash: 'show',
    summary: 'show',
  },
  features: { calendar: true, matrix: true, focus: true, habits: true, countdowns: true },
  defaultList: null,
  defaultDate: 'none',
  defaultMinutes: 30,
  defaultPriority: 0,
  defaultTags: [],
  timedReminders: ['PT0S'],
  allDayReminders: [],
  addTo: 'top',
  overdueAt: 'top',
  dateWords: true,
  keepDateText: false,
  showDetails: true,
  showDone: false,
  quadrants: DEFAULT_QUADRANTS,
  views: {},
  pomo: { work: 25, short: 5, long: 15, every: 4, auto: false, sound: 'none' },
  calendar: { view: 'week', showDone: true, showHabits: false, showFocus: false, from: 0, to: 24 },
  run: null,
  // Empty until a device saves its own: the server sends reminders by what is stored, not by this default.
  timeZone: '',
  daily: null,
  habitNudges: true,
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
  filters: Filter[];
  tasks: Task[];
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
    const [folders, lists, sections, tags, filters, pref] = await Promise.all([
      db.rows('folders').toArray(),
      db.rows('lists').toArray(),
      db.rows('sections').toArray(),
      db.rows('tags').toArray(),
      db.rows('filters').toArray(),
      db.rows('preferences').get(userId),
    ]);
    return {
      folders: ordered(live(folders)),
      lists: ordered(live(lists)),
      sections: ordered(live(sections)),
      tags: ordered(live(tags)),
      filters: ordered(live(filters)),
      saved: (pref?.data ?? {}) as Partial<Prefs>,
    };
  }, [userId]);
  const open = useLiveQuery(async () => live(await db.rows('tasks').where('status').equals(0).toArray()), []);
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
    };
    const byId = new Map(allLists.map((l) => [l.id, l]));
    const shut = new Set(allLists.filter((l) => l.archived_at).map((l) => l.id));
    const kids = new Map<string, string[]>();
    for (const t of rest.tags)
      if (t.parent_id) kids.set(t.parent_id, [...(kids.get(t.parent_id) ?? []), t.id]);
    return {
      ...rest,
      allLists,
      lists: allLists.filter((l) => !l.archived_at),
      tasks: open.filter((t) => !shut.has(t.list_id ?? '')),
      userId,
      today,
      now,
      prefs,
      setPrefs: (p) => savePrefs(userId, p),
      look: { lists: byId, tags: new Map(rest.tags.map((t) => [t.id, t])), sections: rest.sections, today },
      childTags: (id) => kids.get(id) ?? [],
      listOf: (t) => byId.get(t.list_id ?? ''),
    };
  }, [small, open, userId, today, now]);
  useEffect(() => {
    if (!value) return;
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      document.documentElement.dataset.theme =
        value.prefs.theme === 'system' ? (dark.matches ? 'dark' : 'light') : value.prefs.theme;
      document.documentElement.dataset.text = value.prefs.text;
    };
    apply();
    dark.addEventListener('change', apply);
    return () => dark.removeEventListener('change', apply);
  }, [value?.prefs.theme, value?.prefs.text]);
  return value && <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
