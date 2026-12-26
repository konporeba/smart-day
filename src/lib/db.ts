import Dexie, { type Table } from 'dexie';
import type { Chat } from './ask';
import type { TableName, Tables } from './types';

export type OutboxEntry = { seq?: number; table: TableName; id: string; patch: Record<string, unknown> };

const STORES: Record<TableName, string> = {
  folders: 'id',
  lists: 'id',
  sections: 'id, list_id',
  tags: 'id',
  tasks: 'id, status, list_id, parent_id, completed_at, due_at, deleted_at, *tag_ids',
  comments: 'id, task_id',
  task_events: 'id, task_id',
  attachments: 'id, task_id',
  templates: 'id',
  habit_sections: 'id',
  habits: 'id',
  habit_checkins: 'id, habit_id, day',
  focus_sessions: 'id, start_at, task_id',
  preferences: 'id',
};
export const TABLES = Object.keys(STORES) as TableName[];

export class SmartDayDB extends Dexie {
  outbox!: Table<OutboxEntry, number>;
  meta!: Table<{ key: string; value: unknown }, string>;
  /** Conversations with Ask. They stay on this device. */
  chats!: Table<Chat, string>;
  constructor(name = 'smartday') {
    super(name);
    this.version(1).stores({
      ...STORES,
      filters: 'id',
      countdowns: 'id',
      outbox: '++seq, [table+id]',
      meta: 'key',
    });
    // Saved filters were removed from the app.
    this.version(2).stores({ filters: null });
    // So were big days. A change to one that was never sent would hold up every later one.
    this.version(3)
      .stores({ countdowns: null })
      .upgrade(async (tx) => {
        await tx
          .table('outbox')
          .filter((e: { table: string }) => e.table === 'countdowns')
          .delete();
        await tx.table('meta').delete('cursor:countdowns');
      });
    this.version(4).stores({ chats: 'id, at' });
    // A conversation can belong to a task.
    this.version(5).stores({ chats: 'id, at, task' });
  }
  rows<T extends TableName>(name: T): Table<Tables[T], string> {
    return this.table(name);
  }
}
/** The made-up demo data keeps to its own database, so it can never reach a real account. */
export const demo =
  import.meta.env?.DEV &&
  typeof sessionStorage !== 'undefined' &&
  (location.search.includes('demo') || sessionStorage.getItem('demo') === '1');
export const db = new SmartDayDB(demo ? 'smartday-demo' : 'smartday');
export const newId = () => crypto.randomUUID();

/** The same words always give the same id, so two offline devices agree on "this habit, this day". */
export function stableId(text: string): string {
  let out = '';
  for (let part = 0; part < 4; part += 1) {
    let h = 0x811c9dc5 ^ (part * 0x9e3779b1);
    for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193 + part * 2);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    out += ((h ^ (h >>> 13)) >>> 0).toString(16).padStart(8, '0');
  }
  return `${out.slice(0, 8)}-${out.slice(8, 12)}-8${out.slice(13, 16)}-a${out.slice(17, 20)}-${out.slice(20, 32)}`;
}

const base = () => ({ created_at: new Date().toISOString(), deleted_at: null });
const view = { view_mode: 'list', group_by: null, sort_by: null };
const DEFAULTS: { [T in TableName]: () => Omit<Tables[T], 'id'> } = {
  folders: () => ({ ...base(), name: '', sort_order: 0, collapsed: false }),
  lists: () =>
    ({
      ...base(),
      ...view,
      folder_id: null,
      name: '',
      icon: null,
      color: null,
      kind: 'task',
      pinned: false,
      hidden_from_smart: false,
      archived_at: null,
      sort_order: 0,
    }) as Omit<Tables['lists'], 'id'>,
  sections: () => ({ ...base(), list_id: null, name: '', sort_order: 0 }),
  tags: () =>
    ({ ...base(), ...view, parent_id: null, name: '', color: null, pinned: false, sort_order: 0 }) as Omit<
      Tables['tags'],
      'id'
    >,
  tasks: () => ({
    ...base(),
    list_id: null,
    section_id: null,
    parent_id: null,
    kind: 'text',
    title: '',
    content: '',
    items: [],
    start_at: null,
    due_at: null,
    all_day: true,
    time_zone: null,
    floating: false,
    priority: 0,
    progress: 0,
    status: 0,
    completed_at: null,
    reminders: [],
    repeat_rule: null,
    repeat_from: 'due',
    tag_ids: [],
    pinned: false,
    estimate_minutes: null,
    estimate_pomos: null,
    sort_order: 0,
  }),
  comments: () => ({ ...base(), task_id: '', body: '' }),
  task_events: () => ({ ...base(), task_id: '', action: '', detail: {} }),
  attachments: () => ({ ...base(), task_id: '', path: '', name: '', mime: '', size_bytes: 0 }),
  templates: () => ({
    ...base(),
    kind: 'text',
    title: '',
    content: '',
    items: [],
    tag_ids: [],
    sort_order: 0,
  }),
  habit_sections: () => ({ ...base(), name: '', sort_order: 0 }),
  habits: () => ({
    ...base(),
    section_id: null,
    name: '',
    icon: null,
    color: null,
    quote: '',
    kind: 'yesno',
    goal: 1,
    step: 1,
    unit: 'times',
    repeat_rule: 'FREQ=DAILY;INTERVAL=1',
    reminders: [],
    target_days: 0,
    start_date: null,
    auto_log: false,
    archived_at: null,
    sort_order: 0,
  }),
  habit_checkins: () => ({
    ...base(),
    habit_id: '',
    day: '',
    value: 0,
    goal: 1,
    status: 0,
    checked_at: null,
    note: '',
    mood: null,
  }),
  focus_sessions: () => ({
    ...base(),
    kind: 'pomo',
    start_at: '',
    end_at: '',
    pause_seconds: 0,
    task_id: null,
    habit_id: null,
    title: '',
    note: '',
    manual: false,
  }),
  preferences: () => ({ ...base(), data: {} }),
};
export function build<T extends TableName>(table: T, values: Partial<Tables[T]>): Tables[T] {
  return { id: newId(), ...DEFAULTS[table](), ...values } as Tables[T];
}
