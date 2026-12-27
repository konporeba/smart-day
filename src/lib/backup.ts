import { db, TABLES } from './db';
import { dueDay, startDay, time, toLocal } from './dates';
import type { Change } from './store';
import { writeMany } from './store';
import type { TableName } from './types';

export type Backup = {
  app: 'smartday';
  version: 1;
  saved_at: string;
  tables: Partial<Record<TableName, { id: string }[]>>;
};
/** Everything on this device, as one file that can be read back in. */
export async function makeBackup(): Promise<Backup> {
  const tables: Backup['tables'] = {};
  for (const t of TABLES) tables[t] = await db.table(t).toArray();
  return { app: 'smartday', version: 1, saved_at: new Date().toISOString(), tables };
}
export function readBackup(text: string): Backup {
  let data: Backup;
  try {
    data = JSON.parse(text) as Backup;
  } catch {
    throw new Error('This file is not a SmartDay backup.');
  }
  if (data?.app !== 'smartday' || data.version !== 1 || typeof data.tables !== 'object')
    throw new Error('This file is not a SmartDay backup.');
  return data;
}
/** Puts every row back as it was in the file. Rows made since then stay. */
export async function restore(
  b: Backup,
  userId: string,
  onStep: (done: number, all: number) => void = () => {},
): Promise<number> {
  const changes: Change[] = [];
  for (const t of TABLES)
    for (const row of b.tables[t] ?? []) {
      if (!row || typeof row.id !== 'string') continue;
      const { updated_at, ...patch } = row as Record<string, unknown>;
      void updated_at;
      const id = t === 'preferences' ? userId : row.id;
      changes.push({ table: t, id, patch: { ...patch, id } } as unknown as Change);
    }
  for (let i = 0; i < changes.length; i += 1000) {
    await writeMany(changes.slice(i, i + 1000));
    onStep(Math.min(changes.length, i + 1000), changes.length);
  }
  return changes.length;
}
const cell = (v: unknown) => {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
/** Tasks as a spreadsheet. Cells that a spreadsheet would run as a formula are quoted. */
export async function makeCsv(): Promise<string> {
  const [tasks, lists, tags] = await Promise.all([
    db.rows('tasks').toArray(),
    db.rows('lists').toArray(),
    db.rows('tags').toArray(),
  ]);
  const list = new Map(lists.map((l) => [l.id, l.name]));
  const tag = new Map(tags.map((t) => [t.id, t.name]));
  const head = [
    'Title',
    'List',
    'Tags',
    'Status',
    'Priority',
    'Start',
    'Due',
    'All day',
    'Repeats',
    'Finished',
    'Created',
    'Notes',
    'Checklist',
    'Waiting for',
  ];
  const rows = tasks
    .filter((t) => !t.deleted_at)
    .map((t) => {
      const at = (iso: string | null, day: string | null) =>
        iso ? `${day}${t.all_day ? '' : ` ${time(toLocal(iso, t))}`}` : '';
      return [
        t.title,
        t.list_id ? list.get(t.list_id) : 'Inbox',
        t.tag_ids
          .map((x) => tag.get(x))
          .filter(Boolean)
          .join(', '),
        { 0: 'open', 2: 'done', [-1]: "won't do" }[t.status],
        { 0: 'none', 1: 'low', 3: 'medium', 5: 'high' }[t.priority],
        at(t.start_at, startDay(t)),
        at(t.due_at, dueDay(t)),
        t.all_day ? 'yes' : 'no',
        t.repeat_rule,
        t.completed_at,
        t.created_at,
        t.content,
        t.items.map((i) => `${i.done ? '[x]' : '[ ]'} ${i.title}`).join('\n'),
        t.waiting_for,
      ];
    });
  return `\uFEFF${[head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}`;
}
export function saveFile(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
