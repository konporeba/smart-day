import { Ban, Check, FolderInput, Leaf } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { type Data, useData } from '@/data';
import { TROUBLES } from '@/lib/ask';
import { displayName } from '@/lib/list-icons';
import { applyTidy, type Tidy, tidy } from '@/lib/tidying';
import type { Task } from '@/lib/types';
import { at, Modal, type Point, toast } from '@/ui';
import { ListIcon } from './item-icon';
import { ListPicker, TagChip } from './task-bits';
import { useHelp, Waiting } from './task-help';

/** `was` is what Claude suggested: a task stays in its part of the list while its suggestion is changed. */
type Row = Tidy & { was: Tidy['do']; on: boolean };
const PARTS: [Tidy['do'], string, ReactNode][] = [
  ['file', 'Give it a place', <FolderInput key="i" size={16} />],
  ['drop', 'Let it go', <Ban key="i" size={16} />],
  ['keep', 'Leave as it is', <Leaf key="i" size={16} />],
];

/** The old tasks with a suggestion for each, agreed to together. */
export function TidyUp({ tasks: given, onClose }: { tasks: Task[]; onClose: () => void }) {
  const data = useData();
  const live = useRef<Data>(data);
  live.current = data;
  /** Those that were there when it was opened. */
  const [tasks] = useState(given);
  const [seen, setSeen] = useState(0);
  const [rows, setRows] = useState<Row[]>([]);
  const [pick, setPick] = useState<{ id: string; point: Point } | null>(null);
  const help = useHelp(async (signal) => {
    setSeen(0);
    const got = await tidy(tasks, live.current, signal, (n) => setSeen((s) => s + n));
    setRows(got.all.map((x) => ({ ...x, was: x.do, on: x.do !== 'keep' })));
    return got;
  });
  useEffect(() => void help.begin(), []);
  const { state } = help;
  const change = (id: string, patch: Partial<Row>) =>
    setRows(rows.map((r) => (r.task.id === id ? { ...r, ...patch } : r)));
  const chosen = rows.filter((r) => r.on && r.do !== 'keep');
  const save = async () => {
    onClose();
    const n = await applyTidy(
      chosen,
      rows.map((r) => r.task),
      live.current,
    );
    if (n) toast(n === 1 ? '1 task tidied up' : `${n} tasks tidied up`, true);
  };
  const row = (r: Row) => {
    const { task: t } = r;
    const list = data.look.lists.get(r.list ?? t.list_id ?? '');
    return (
      <li key={t.id} className={r.do !== 'keep' && !r.on ? 'off' : ''}>
        <label>
          {r.do === 'keep' ? (
            <span className="none" />
          ) : (
            <input type="checkbox" checked={r.on} onChange={() => change(t.id, { on: !r.on })} />
          )}
          <span className="what">
            <span className="name">{t.title}</span>
            {r.why && <small>{r.why}</small>}
          </span>
        </label>
        {r.do !== 'drop' && (
          <span className="to">
            {r.tags.flatMap((id) => {
              const tag = data.look.tags.get(id);
              return tag ? [<TagChip key={id} tag={tag} />] : [];
            })}
            <button
              className={`chip${r.list ? ' on' : ''}`}
              aria-label={`List: ${list ? displayName(list.name) : 'Inbox'}`}
              title="Choose another list"
              onClick={(e) => setPick({ id: t.id, point: at(e) })}
            >
              <ListIcon list={list} size={14} />
              {list ? displayName(list.name) : 'Inbox'}
            </button>
          </span>
        )}
      </li>
    );
  };
  const trouble = state?.is === 'here' ? state.got.trouble : null;
  return (
    <Modal title="Tidy up" wide onClose={onClose}>
      <div className="tidy">
        {state?.is !== 'here' ? (
          <Waiting
            state={state}
            text={`Going through ${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}${seen ? `, ${seen} done` : ''}…`}
            begin={help.begin}
            end={onClose}
          />
        ) : (
          <>
            {tasks.some((t) => t.list_id) && (
              <p className="small muted">
                From the Inbox, and from your lists what has waited two months without a date.
              </p>
            )}
            {trouble && <p className="small muted">Some tasks are missing here. {TROUBLES[trouble]}</p>}
            {PARTS.map(([kind, name, icon]) => {
              const own = rows.filter((r) => r.was === kind);
              return (
                own.length > 0 && (
                  <section key={kind} data-kind={kind}>
                    <h3>
                      {icon}
                      {name} <span className="muted">{own.length}</span>
                    </h3>
                    <ul>{own.map(row)}</ul>
                  </section>
                )
              );
            })}
            <footer className="row">
              <span className="grow small muted">
                Nothing changes before you apply it. One undo brings all back.
              </span>
              <button className="btn" onClick={onClose}>
                Cancel
              </button>
              <button className="btn main" disabled={!chosen.length} onClick={() => void save()}>
                <Check size={16} />
                Apply {chosen.length || ''}
              </button>
            </footer>
          </>
        )}
      </div>
      {pick && (
        <ListPicker
          point={pick.point}
          onClose={() => setPick(null)}
          onPick={(id) => {
            const r = rows.find((x) => x.task.id === pick.id)!;
            const list = id && id !== r.task.list_id ? id : undefined;
            const something = !!list || r.tags.length > 0;
            change(pick.id, { list, do: something ? 'file' : 'keep', on: something });
          }}
        />
      )}
    </Modal>
  );
}
