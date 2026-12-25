import { build, db, type OutboxEntry, type SmartDayDB } from './db';
import type { TableName, Tables } from './types';

export type Change = { [T in TableName]: { table: T; id: string; patch: Partial<Tables[T]> } }[TableName];
type Step = { label: string; undo: Change[]; redo: Change[] };

const undoStack: Step[] = [];
const redoStack: Step[] = [];
const listeners = new Set<() => void>();
let onWrite: () => void = () => {};
export const setOnWrite = (fn: () => void) => { onWrite = fn; };
export const onHistory = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const lastStep = () => undoStack.at(-1)?.label ?? null;

/** Saves changes on the device and queues them for the server, in one transaction. Returns the inverse. */
export async function write(changes: Change[], store: SmartDayDB = db): Promise<Change[]> {
  const inverse: Change[] = [];
  const names = [...new Set(changes.map((c) => c.table))];
  await store.transaction('rw', [...names.map((n) => store.table(n)), store.outbox], async () => {
    for (const { table, id, patch } of changes) {
      const rows = store.table(table);
      const before = (await rows.get(id)) as Record<string, unknown> | undefined;
      const after = before ? { ...before, ...patch } : build(table, { ...patch, id } as never);
      const back: Record<string, unknown> = {};
      if (before) for (const key of Object.keys(patch)) back[key] = before[key] ?? null;
      else back.deleted_at = new Date().toISOString();
      inverse.unshift({ table, id, patch: back } as Change);
      await rows.put(after);
      const sent: Record<string, unknown> = before ? { ...patch } : { ...(after as object) };
      delete sent.updated_at;
      await store.outbox.add({ table, id, patch: sent } as OutboxEntry);
    }
  });
  onWrite();
  return inverse;
}

/** write(), plus an undo step named by label. */
export async function commit(label: string, changes: Change[]): Promise<void> {
  if (!changes.length) return;
  const undo = await write(changes);
  undoStack.push({ label, undo, redo: changes });
  if (undoStack.length > 100) undoStack.shift();
  redoStack.length = 0;
  listeners.forEach((fn) => fn());
}
async function move(from: Step[], to: Step[], side: 'undo' | 'redo') {
  const step = from.pop();
  if (!step) return null;
  await write(side === 'redo' ? step.redo.map((c) => ({ ...c, patch: { deleted_at: null, ...c.patch } }) as Change) : step.undo);
  to.push(step);
  listeners.forEach((fn) => fn());
  return step.label;
}
export const undo = () => move(undoStack, redoStack, 'undo');
export const redo = () => move(redoStack, undoStack, 'redo');

export async function create<T extends TableName>(table: T, values: Partial<Tables[T]>, label = 'Added'): Promise<Tables[T]> {
  const row = build(table, values);
  await commit(label, [{ table, id: row.id, patch: row } as Change]);
  return row;
}
export const update = <T extends TableName>(table: T, id: string, patch: Partial<Tables[T]>, label = 'Changed') =>
  commit(label, [{ table, id, patch } as Change]);
export const remove = (table: TableName, id: string, label = 'Deleted') =>
  commit(label, [{ table, id, patch: { deleted_at: new Date().toISOString() } } as Change]);
