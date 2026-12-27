import { X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type Data, useData } from '@/data';
import { build, newId } from '@/lib/db';
import { openOf } from '@/lib/filing';
import { addNew, dropAside, type NewTask, readNew, setAside } from '@/lib/new-task';
import { commit, update } from '@/lib/store';
import type { Task } from '@/lib/types';
import { type Point, toast, useEscape, usePlaced } from '@/ui';
import { putAway } from './new-task-help';
import { TaskDetail } from './task-detail';

/** A new task that is still being written. */
export type Draft = {
  task: Task;
  /** The title as typed, with its words for dates, lists and tags. */
  text: string;
  setText: (v: string) => void;
  set: (patch: Partial<Task>) => void;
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
} {
  const data = useData();
  const [now, setNow] = useState<Now | null>(null);
  const live = useRef<Now | null>(null);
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
    const now = ground.current;
    void commit('Added', made.changes).then(() => putAway([openOf(made.row, made.listed, now.prefs)], now));
    toast('Added', true);
    return true;
  };
  const aside = () => {
    const n = live.current;
    const made = n && !n.kept && written(n);
    if (made) setAside(data.userId, made.changes);
  };
  const leave = useRef({ keep, aside });
  leave.current = { keep, aside };
  useEffect(() => {
    const hide = () => leave.current.aside();
    // Back from the browser's memory, with the card still open.
    const show = (e: PageTransitionEvent) => e.persisted && dropAside();
    addEventListener('pagehide', hide);
    addEventListener('pageshow', show);
    return () => {
      removeEventListener('pagehide', hide);
      removeEventListener('pageshow', show);
      leave.current.keep();
    };
  }, []);
  const { lists, prefs, today } = data;
  /** Tags that its words ask for stay words until it is added. */
  const task = useMemo(() => {
    if (!now) return null;
    const { title, fields } = readNew(now, { lists, prefs, today });
    return build('tasks', { ...fields, id: now.id, title });
  }, [now, lists, prefs, today]);
  const seen = useRef('');
  if (now && data.taskById.has(now.id)) seen.current = now.id;
  return {
    drawn: now && seen.current !== now.id ? task : null,
    draft:
      now && task && !now.left
        ? {
            task,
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
    end: () => put(keep() ? { ...live.current!, left: true } : null),
  };
}
/** A task beside its place on the page. A click on another task turns to it, any other click closes the card. */
export function TaskCard({
  id,
  day,
  draft,
  point,
  low,
  onClose,
  onOpen,
}: {
  id: string;
  /** The later day of a repeating task that it was opened on. */
  day?: string;
  draft: Draft | null;
  point: Point;
  /** At the bottom of a small screen, instead of beside its place. */
  low?: boolean;
  onClose: () => void;
  onOpen: (id: string, key?: string) => void;
}) {
  useEscape(onClose);
  const placed = usePlaced(point);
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
        <TaskDetail id={id} day={day} draft={draft} card onClose={onClose} onOpen={onOpen} />
      </div>
    </>
  );
}
