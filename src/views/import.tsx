import { FileUp } from 'lucide-react';
import { useState } from 'react';
import { useData } from '@/data';
import { db } from '@/lib/db';
import { type Change, writeMany } from '@/lib/store';
import {
  type Extras,
  fromImport,
  type Plan,
  planImport,
  readBackupCsv,
  readExtras,
  type Row,
} from '@/lib/ticktick';
import type { TableName } from '@/lib/types';
import { toast } from '@/ui';

type Loaded = {
  rows: Row[];
  extras: Extras | null;
  plan: Plan;
  have: Map<TableName, Set<string>>;
  again: boolean;
};
const pause = () => new Promise((r) => setTimeout(r, 0));
const num = (n: number) => n.toLocaleString('en-GB');

export function ImportPanel() {
  const { allLists, tags, prefs, setPrefs } = useData();
  const [load, setLoad] = useState<Loaded | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState(true);
  const [settings, setSettings] = useState(true);
  const [replace, setReplace] = useState(false);

  const plan = (rows: Row[], extras: Extras | null, past: boolean) =>
    planImport(
      rows,
      extras,
      { lists: allLists, tags, prefs },
      Intl.DateTimeFormat().resolvedOptions().timeZone,
      past,
    );
  const read = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    setNote('Reading…');
    await pause();
    try {
      // A second file picked later joins the first one.
      let rows: Row[] = load?.rows ?? [];
      let extras: Extras | null = load?.extras ?? null;
      for (const f of files) {
        const text = await f.text();
        if (/\.json$/i.test(f.name)) extras = readExtras(text);
        else rows = readBackupCsv(text);
      }
      const have = new Map<TableName, Set<string>>();
      const p = plan(rows, extras, history);
      for (const t of new Set(p.changes.map((c) => c.table)))
        have.set(t, new Set((await db.table(t).toCollection().primaryKeys()) as string[]));
      setLoad({
        rows,
        extras,
        plan: p,
        have,
        again: p.changes.some((c) => c.table === 'tasks' && have.get('tasks')!.has(c.id)),
      });
      setNote('');
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'The file could not be read.');
    }
    setBusy(false);
  };
  const run = async () => {
    if (!load) return;
    setBusy(true);
    try {
      const p = plan(load.rows, load.extras, history);
      const todo: Change[] = p.changes.filter((c) => replace || !load.have.get(c.table)?.has(c.id));
      if (replace && load.rows.length) {
        // Open in the earlier import but no longer in this file: finished or deleted in TickTick since.
        const now = new Set(p.changes.map((c) => c.id));
        const gone = (await db.rows('tasks').where('status').equals(0).toArray()).filter(
          (t) => !t.deleted_at && fromImport(t.id) && !now.has(t.id),
        );
        for (const t of gone)
          todo.push({ table: 'tasks', id: t.id, patch: { deleted_at: new Date().toISOString() } });
      }
      for (let i = 0; i < todo.length; i += 1000) {
        setNote(`${num(i)} of ${num(todo.length)}`);
        await writeMany(todo.slice(i, i + 1000));
        await pause();
      }
      if (settings && p.prefs) await setPrefs(p.prefs);
      setLoad(null);
      setNote(
        todo.length
          ? `Imported ${num(todo.length)} records. They are being sent to your account now; keep SmartDay open until the sync mark is quiet.`
          : 'Everything in these files is already here.',
      );
      toast('Import finished');
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'The import stopped.');
    }
    setBusy(false);
  };
  const c = load?.plan.count;
  const facts: [string, number][] = c
    ? [
        ['Open tasks', c.open],
        ['Notes', c.notes],
        ['Finished tasks', c.done],
        ["Won't do", c.wontdo],
        ['Lists', c.lists],
        ['Tags', c.tags],
        ['Habits', c.habits],
        ['Habit check-ins', c.checkins],
        ['Focus records', c.focus],
        ['Big days', c.countdowns],
        ['Templates', c.templates],
      ]
    : [];
  const check = (name: string, on: boolean, set: (v: boolean) => void) => (
    <label className="row" style={{ cursor: 'pointer', minHeight: 36 }}>
      <input
        type="checkbox"
        style={{ width: 18, height: 18, accentColor: 'var(--brand)' }}
        checked={on}
        disabled={busy}
        onChange={(e) => set(e.target.checked)}
      />
      {name}
    </label>
  );
  return (
    <section>
      <h2 style={{ marginBottom: 4 }}>Import from TickTick</h2>
      <p className="muted">
        Pick the backup file TickTick makes (.csv), together with the extras file (.json) if you have one.
        Nothing is saved until you have seen what is in them.
      </p>
      <label className={`btn${load ? '' : ' main'}`} style={{ marginTop: 12 }}>
        <FileUp size={16} />
        {load ? 'Add or change a file' : 'Choose files'}
        <input
          type="file"
          accept=".csv,.json,text/csv,application/json"
          multiple
          hidden
          disabled={busy}
          onChange={(e) => {
            void read([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
      </label>
      {load && (
        <div className="panel" style={{ marginTop: 14 }}>
          <dl className="tiles">
            {facts
              .filter(([, n]) => n > 0)
              .map(([name, n]) => (
                <div key={name} className="tile">
                  <dt className="muted small">{name}</dt>
                  <dd style={{ margin: 0, fontWeight: 650 }}>{num(n)}</dd>
                </div>
              ))}
          </dl>
          {load.plan.files.all > 0 && (
            <p className="small">
              {num(load.plan.files.all)} pictures and files are not in TickTick's backup, so a short note
              marks where each one was.
              {load.plan.files.open.length > 0 && (
                <> Open tasks with files: {load.plan.files.open.join(', ')}.</>
              )}
            </p>
          )}
          {load.plan.odd.map((x) => (
            <p key={x} className="small" style={{ color: 'var(--late)' }}>
              {x}
            </p>
          ))}
          {check('Bring finished tasks too', history, setHistory)}
          {load.plan.prefs && check('Set SmartDay up like my TickTick', settings, setSettings)}
          {load.again &&
            check('Replace what I imported before with what is in these files', replace, setReplace)}
          {load.again && (
            <p className="small muted">
              {replace
                ? 'Changes you made here to imported tasks go back to the version in the file. Imported tasks that are no longer open in TickTick move to Trash.'
                : 'Only what is missing here is added.'}
            </p>
          )}
          <button className="btn main" style={{ marginTop: 10 }} disabled={busy} onClick={() => void run()}>
            Import
          </button>
        </div>
      )}
      {note && (
        <p role="status" style={{ marginTop: 10 }}>
          {note}
        </p>
      )}
    </section>
  );
}
