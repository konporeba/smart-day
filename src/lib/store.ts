import { build, db, type OutboxEntry, type SmartDayDB } from './db';
import type { TableName, Tables } from './types';

export type Change = { [T in TableName]: { table: T; id: string; patch: Partial<Tables[T]> } }[TableName];
export type Step = { label: string; undo: Change[]; redo: Change[] };

const undoStack: Step[] = [];
const redoStack: Step[] = [];
const listeners = new Set<() => void>();
let onWrite: () => void = () => {};
export const setOnWrite = (fn: () => void) => {
  onWrite = fn;
};
export const onHistory = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
export const lastStep = () => undoStack.at(-1) ?? null;
export const takenBack = (s: Step) => redoStack.includes(s);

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
  await write(
    side === 'redo'
      ? step.redo.map((c) => ({ ...c, patch: { deleted_at: null, ...c.patch } }) as Change)
      : step.undo,
  );
  to.push(step);
  listeners.forEach((fn) => fn());
  return step.label;
}
export const undo = () => move(undoStack, redoStack, 'undo');
export const redo = () => move(redoStack, undoStack, 'redo');
/** Takes back this one step, also when others came after it. */
export async function undoStep(s: Step): Promise<void> {
  if (takenBack(s)) return;
  if (lastStep() === s) await undo();
  else await commit(`${s.label}: taken back`, s.undo);
}

export async function create<T extends TableName>(
  table: T,
  values: Partial<Tables[T]>,
  label = 'Added',
): Promise<Tables[T]> {
  const row = build(table, values);
  await commit(label, [{ table, id: row.id, patch: row } as Change]);
  return row;
}
export const update = <T extends TableName>(
  table: T,
  id: string,
  patch: Partial<Tables[T]>,
  label = 'Changed',
) => commit(label, [{ table, id, patch } as Change]);
export const remove = (table: TableName, id: string, label = 'Deleted') =>
  commit(label, [{ table, id, patch: { deleted_at: new Date().toISOString() } } as Change]);

/** Many changes at once, for imports: much faster than write(), and without an undo step. */
export async function writeMany(changes: Change[], store: SmartDayDB = db): Promise<void> {
  const byTable = new Map<TableName, Change[]>();
  for (const c of changes) {
    const a = byTable.get(c.table);
    if (a) a.push(c);
    else byTable.set(c.table, [c]);
  }
  await store.transaction(
    'rw',
    [...[...byTable.keys()].map((n) => store.table(n)), store.outbox],
    async () => {
      for (const [table, list] of byTable) {
        const rows = store.table(table);
        const before = (await rows.bulkGet(list.map((c) => c.id))) as (Record<string, unknown> | undefined)[];
        const after = list.map(
          (c, i) =>
            (before[i]
              ? { ...before[i], ...c.patch }
              : build(table, { ...c.patch, id: c.id } as never)) as Record<string, unknown>,
        );
        await rows.bulkPut(after);
        await store.outbox.bulkAdd(
          list.map((c, i) => {
            const patch: Record<string, unknown> = before[i] ? { ...c.patch } : { ...after[i] };
            delete patch.updated_at;
            return { table, id: c.id, patch } as OutboxEntry;
          }),
        );
      }
    },
  );
  onWrite();
}
