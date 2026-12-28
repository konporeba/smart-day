import { createClient, type Session } from '@supabase/supabase-js';
import { db, type OutboxEntry, TABLES } from './db';
import { setOnWrite } from './store';
import type { TableName } from './types';

/** The session is kept next to the data, where the service worker can reach it too. */
const storage = {
  getItem: async (key: string) => ((await db.meta.get(`auth:${key}`))?.value as string | undefined) ?? null,
  setItem: async (key: string, value: string) => {
    await db.meta.put({ key: `auth:${key}`, value });
  },
  removeItem: async (key: string) => {
    await db.meta.delete(`auth:${key}`);
  },
};
export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_KEY, {
  auth: { storage },
});

/** The sign-in kept on this device, readable offline and after its hourly token has run out. */
export async function savedSession(): Promise<Session | null> {
  for (const { value } of await db.meta.where('key').startsWith('auth:').toArray()) {
    try {
      const s = JSON.parse(String(value)) as Session;
      if (s?.user?.id) return s;
    } catch {
      /* Another kind of entry. */
    }
  }
  return null;
}

export type SyncState = {
  phase: 'idle' | 'syncing' | 'offline' | 'error';
  pending: number;
  error?: string;
  at?: number;
};
let state: SyncState = { phase: 'idle', pending: 0 };
const listeners = new Set<() => void>();
export const getSyncState = () => state;
export const onSyncState = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const setState = (next: Partial<SyncState>) => {
  state = { ...state, ...next };
  listeners.forEach((fn) => fn());
};

const UNREACHABLE = /failed to fetch|load failed|networkerror|network request failed/i;
const PAGE = 1000;
const CHUNK = 200;
const OVERLAP_MS = 10_000;
const ZERO = '00000000-0000-0000-0000-000000000000';
const INSTANTS = [
  'start_at',
  'due_at',
  'completed_at',
  'created_at',
  'end_at',
  'checked_at',
  'deleted_at',
  'archived_at',
];

/** The server writes instants as +00:00 with microseconds; the app compares them as plain ISO text. */
export function normalise(row: Record<string, unknown>) {
  const out = { ...row };
  delete out.user_id;
  for (const key of INSTANTS)
    if (typeof out[key] === 'string' && out[key]) out[key] = new Date(out[key] as string).toISOString();
  return out;
}

/** One merged patch per row, then batches of rows that set exactly the same columns. */
export function batches(entries: OutboxEntry[]) {
  const merged = new Map<string, OutboxEntry>();
  for (const e of entries) {
    const key = `${e.table}/${e.id}`;
    const seen = merged.get(key);
    merged.set(key, { table: e.table, id: e.id, patch: { ...seen?.patch, ...e.patch } });
  }
  const groups = new Map<string, { table: TableName; rows: Record<string, unknown>[] }>();
  for (const { table, id, patch } of merged.values()) {
    const row = { ...patch, id };
    const key = `${table}|${Object.keys(row).sort().join()}`;
    const group = groups.get(key) ?? { table, rows: [] };
    group.rows.push(row);
    groups.set(key, group);
  }
  return [...groups.values()].flatMap(({ table, rows }) =>
    Array.from({ length: Math.ceil(rows.length / CHUNK) }, (_, i) => ({
      table,
      rows: rows.slice(i * CHUNK, (i + 1) * CHUNK),
    })),
  );
}

async function push() {
  for (;;) {
    const entries = await db.outbox.orderBy('seq').limit(2000).toArray();
    if (!entries.length) return;
    for (const { table, rows } of batches(entries)) {
      const { error } = await supabase
        .from(table)
        .upsert(rows as never, { onConflict: 'id', defaultToNull: false });
      if (error) throw new Error(`${table}: ${error.message}`);
      const ids = new Set(rows.map((r) => r.id as string));
      await db.outbox.bulkDelete(
        entries.filter((e) => e.table === table && ids.has(e.id)).map((e) => e.seq!),
      );
      setState({ pending: await db.outbox.count() });
    }
  }
}

async function pull(table: TableName) {
  const key = `cursor:${table}`;
  const saved = (await db.meta.get(key))?.value as string | undefined;
  let at = saved ? new Date(Date.parse(saved) - OVERLAP_MS).toISOString() : '1970-01-01T00:00:00Z';
  let id = ZERO;
  for (;;) {
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .or(`updated_at.gt."${at}",and(updated_at.eq."${at}",id.gt.${id})`)
      .order('updated_at')
      .order('id')
      .limit(PAGE);
    if (error) throw new Error(`${table}: ${error.message}`);
    const last = data.at(-1) as { updated_at: string; id: string } | undefined;
    if (!last) return;
    await db.transaction('rw', [db.table(table), db.outbox, db.meta], async () => {
      const waiting = new Map<string, Record<string, unknown>>();
      for (const e of await db.outbox.orderBy('seq').toArray())
        if (e.table === table) waiting.set(e.id, { ...waiting.get(e.id), ...e.patch });
      await db
        .table(table)
        .bulkPut(
          data.map((r: Record<string, unknown>) => ({ ...normalise(r), ...waiting.get(r.id as string) })),
        );
      await db.meta.put({ key, value: last.updated_at });
    });
    if (data.length < PAGE) return;
    ({ updated_at: at, id } = last);
  }
}

let running: Promise<void> | null = null;
let again = false;
export function sync(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      setState({ pending: await db.outbox.count() });
      if (!navigator.onLine) {
        setState({ phase: 'offline' });
        return;
      }
      setState({ phase: 'syncing', error: undefined });
      const { data, error } = await supabase.auth.getSession();
      if (!data.session) {
        setState({ phase: 'idle' });
        if (error)
          setState({ phase: UNREACHABLE.test(error.message) ? 'offline' : 'error', error: error.message });
        return;
      }
      try {
        await push();
        await Promise.all(TABLES.map(pull));
        await db.meta.put({ key: 'filled', value: true });
        setState({ phase: 'idle', at: Date.now(), pending: await db.outbox.count() });
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        // Browsers can say "online" on a dead connection; an unreachable server counts as offline.
        setState({ phase: navigator.onLine && !UNREACHABLE.test(error) ? 'error' : 'offline', error });
        return;
      }
    } while (again);
  })().finally(() => {
    running = null;
  });
  return running;
}

let timer: ReturnType<typeof setTimeout> | undefined;
const soon = (ms: number) => {
  clearTimeout(timer);
  timer = setTimeout(() => void sync(), ms);
};

/** Another person's data must not stay on the device when a new account signs in. */
export async function claimDevice(userId: string): Promise<void> {
  const owner = (await db.meta.get('owner'))?.value;
  if (owner && owner !== userId) {
    await db.transaction('rw', db.tables, async () => {
      for (const t of db.tables) if (t.name !== 'meta') await t.clear();
      await db.meta.where('key').startsWith('cursor:').delete();
      await db.meta.delete('filled');
    });
    dropNotes();
  }
  await db.meta.put({ key: 'owner', value: userId });
}
export function startSync() {
  setOnWrite(() => {
    void db.outbox.count().then((pending) => setState({ pending }));
    soon(600);
  });
  const wake = () => {
    if (document.visibilityState === 'visible') soon(0);
  };
  window.addEventListener('online', wake);
  window.addEventListener('offline', () => setState({ phase: 'offline' }));
  document.addEventListener('visibilitychange', wake);
  const channel = supabase
    .channel('rows')
    .on('postgres_changes', { event: '*', schema: 'public' }, () => soon(400))
    .subscribe();
  const every = setInterval(wake, 5 * 60_000);
  soon(0);
  return () => {
    clearInterval(every);
    window.removeEventListener('online', wake);
    document.removeEventListener('visibilitychange', wake);
    void supabase.removeChannel(channel);
  };
}

/** What is kept about tasks on this device only. */
const dropNotes = () =>
  ['sd-plan', 'sd-lengths', 'sd-vague', 'sd-tidied', 'sd-unsorted'].forEach((key) =>
    localStorage.removeItem(key),
  );
/** Clears this device. Unsent changes would be lost, so callers check pending first. */
export async function signOutHere() {
  await supabase.auth.signOut({ scope: 'local' });
  dropNotes();
  await db.delete();
  location.assign('/');
}
