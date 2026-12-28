import { X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type Data, useData } from '@/data';
import { build, db, newId } from '@/lib/db';
import { openOf, SETTLE } from '@/lib/filing';
import { addNew, dropAside, type NewTask, readNew, setAside } from '@/lib/new-task';
import { commit, update } from '@/lib/store';
import type { Task } from '@/lib/types';
import { type Point, toast, useEscape, usePlaced, useReady } from '@/ui';
import { finishNew } from './new-task-help';
import { TaskDetail } from './task-detail';

/** A new task that is still being written. */
export type Draft = {
  task: Task;
  /** The title as typed, with its words for dates, lists and tags. */
  text: string;
  setText: (v: string) => void;
  set: (patch: Partial<Task>) => void;
  /** Its list is still for Claude to choose. */
  auto: boolean;
  /** Adds it, once it holds something. */
  keep: () => boolean;
};
type Now = NewTask & { id: string; kept: boolean; left: boolean };

/** A new task kept in hand until it holds something. Whatever was typed is added when it is left. */
export function useDraftTask(): {
  draft: Draft | null;
  /** What to draw for it on the page, until the stored task is there. */
  drawn: Task | null;
  begin: (preset: Partial<Task>) => void;
  end: () => void;
  /** Lets go of it without adding it. */
  drop: () => void;
} {
  const data = useData();
  const [now, setNow] = useState<Now | null>(null);
  const live = useRef<Now | null>(null);
  const added = useRef<Added | null>(null);
  const ground = useRef<Data>(data);
  ground.current = data;
  const put = (x: Now | null) => {
    live.current = x;
    setNow(x);
  };
  /** What adding it takes; nothing while it is empty. */
  const written = (n: Now) => {
    const made = addNew(n, ground.current, n.id);
    const { row } = made;
    return row.title || row.content || row.items.length ? made : null;
  };
  const keep = () => {
    const n = live.current;
    if (!n || n.kept) return !!n;
    const made = written(n);
    if (!made) return false;
    put({ ...n, kept: true });
    added.current = { ...made, stored: commit('Added', made.changes) };
    toast(ground.current.prefs.autoWord ? 'Added. Claude is polishing it…' : 'Added', true);
    return true;
  };
  /** Adds what is there. Claude gets it only now that it is left, so with all that was written. */
  const leaveIt = () => {
    const there = keep();
    const made = added.current;
    added.current = null;
    if (made) void finish(made, ground.current);
    return there;
  };
  const aside = () => {
    const n = live.current;
    const made = n && !n.kept && written(n);
    if (made) setAside(data.userId, made.changes);
  };
  const leave = useRef({ leaveIt, aside });
  leave.current = { leaveIt, aside };
  useEffect(() => {
    const hide = () => leave.current.aside();
    // A phone may end an app that is not in view, and says nothing then.
    const turn = () => (document.hidden ? hide() : dropAside());
    // Back from the browser's memory, with the card still open.
    const show = (e: PageTransitionEvent) => e.persisted && dropAside();
    addEventListener('pagehide', hide);
    addEventListener('pageshow', show);
    document.addEventListener('visibilitychange', turn);
    return () => {
      removeEventListener('pagehide', hide);
      removeEventListener('pageshow', show);
      document.removeEventListener('visibilitychange', turn);
      leave.current.leaveIt();
    };
  }, []);
  const { lists, prefs, today } = data;
  /** Tags that its words ask for stay words until it is added. */
  const task = useMemo(() => {
    if (!now) return null;
    const { title, fields, listed } = readNew(now, { lists, prefs, today });
    const made = build('tasks', { ...fields, id: now.id, title });
    return { made, auto: prefs.autoFile && !listed && !now.kept && made.kind !== 'note' };
  }, [now, lists, prefs, today]);
  const seen = useRef('');
  if (now && data.taskById.has(now.id)) seen.current = now.id;
  return {
    drawn: now && task && seen.current !== now.id ? task.made : null,
    draft:
      now && task && !now.left
        ? {
            task: task.made,
            auto: task.auto,
            text: now.text,
            setText: (text) => put({ ...live.current!, text }),
            set: (patch) => {
              const n = live.current!;
              if (n.kept) void update('tasks', n.id, patch);
              else put({ ...n, own: { ...n.own, ...patch } });
            },
            keep,
          }
        : null,
    begin: (preset) => put({ id: newId(), text: '', preset, own: {}, kept: false, left: false }),
    end: () => put(leaveIt() ? { ...live.current!, left: true } : null),
    drop: () => put(null),
  };
}
type Added = { row: Task; listed: boolean; stored: Promise<void> };
/** What was chosen by hand after it was added, such as with a comment, is no longer for Claude to choose. */
async function finish({ row, listed, stored }: Added, data: Data) {
  await stored;
  await new Promise((done) => setTimeout(done, SETTLE));
  const [open, now] = [openOf(row, listed, data.prefs), await db.rows('tasks').get(row.id)];
  if (!open || !now) return;
  const list = open.list && now.list_id === row.list_id;
  await finishNew([{ ...open, list, tags: open.tags && now.tag_ids.join() === row.tag_ids.join() }], data);
}
/** A task beside its place on the page. A click on another task turns to it, any other click closes the card. */
export function TaskCard(props: CardProps) {
  // Another task is another card, so it also waits until it can be shown in its place.
  return <Card key={props.id} {...props} />;
}
type CardProps = {
  id: string;
  /** The later day of a repeating task that it was opened on. */
  day?: string;
  draft: Draft | null;
  point: Point;
  /** At the bottom of a small screen, instead of beside its place. */
  low?: boolean;
  onClose: () => void;
  onOpen: (id: string, key?: string) => void;
};
function Card({ id, day, draft, point, low, onClose, onOpen }: CardProps) {
  useEscape(onClose);
  const { ready, Provider, begin } = useReady();
  const placed = usePlaced(point, ready);
  return (
    <>
      <div
        className="veil clear"
        style={{ zIndex: 39 }}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
        onClick={(e) => {
          const under = document
            .elementsFromPoint(e.clientX, e.clientY)
            .map((el) => el.closest<HTMLElement>('[data-task]'))
            .find(Boolean);
          if (!under) onClose();
          else if (under.dataset.task !== id || !draft) onOpen(under.dataset.task!, under.dataset.key);
        }}
      />
      <div
        ref={placed.box}
        className={`card${low ? ' low' : ''}`}
        style={low ? undefined : placed.style}
        role="dialog"
        aria-label="Task"
      >
        {low && (
          <button className="grip" aria-label="Close" onClick={onClose}>
            <X size={20} aria-hidden />
          </button>
        )}
        <Provider value={begin}>
          <TaskDetail id={id} day={day} draft={draft} card onClose={onClose} onOpen={onOpen} />
        </Provider>
      </div>
    </>
  );
}
