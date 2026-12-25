import { Filter, Moon, Plus, Sun } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useData } from '@/data';
import { toggleScheme, useAppearance } from '@/lib/appearance-store';
import { db } from '@/lib/db';
import { displayName } from '@/lib/list-icons';
import type { Task } from '@/lib/types';
import { fold } from '@/lib/views';
import { Modal } from '@/ui';
import { ListIcon, TagIcon } from './item-icon';
import { Meta, Tick } from './task-bits';

/** Finds pages, lists, tags and every task on the device, finished ones included. */
export function Palette({
  onClose,
  links,
  status,
  onAdd,
}: {
  onClose: () => void;
  links: [string, string, ReactNode, boolean][];
  status: string;
  onAdd: () => void;
}) {
  const { lists, tags, filters } = useData();
  const go = useNavigate();
  const { scheme } = useAppearance();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Task[]>([]);
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    let live = true;
    const words = fold(q).split(/\s+/).filter(Boolean);
    if (!words.length) {
      setHits([]);
      return;
    }
    const t = setTimeout(async () => {
      const said = new Set(
        (
          await db
            .rows('comments')
            .filter((c) => !c.deleted_at && words.every((w) => fold(c.body).includes(w)))
            .toArray()
        ).map((c) => c.task_id),
      );
      const match = (x: Task) =>
        !x.deleted_at &&
        (said.has(x.id) ||
          words.every((w) =>
            fold(`${x.title} ${x.content} ${x.items.map((i) => i.title).join(' ')}`).includes(w),
          ));
      const open = await db.rows('tasks').where('status').equals(0).filter(match).limit(60).toArray();
      const done = closed
        ? await db.rows('tasks').where('completed_at').above('').reverse().filter(match).limit(60).toArray()
        : [];
      if (live) setHits([...open, ...done]);
    }, 140);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, closed]);
  const to = (path: string) => {
    onClose();
    go(path);
  };
  const places = [
    ...links.map(([path, name, icon]) => ({ path, name, icon })),
    ...lists.map((l) => ({
      path: `/tasks/list-${l.id}`,
      name: displayName(l.name),
      icon: <ListIcon list={l} />,
    })),
    ...filters.map((f) => ({ path: `/tasks/filter-${f.id}`, name: f.name, icon: <Filter size={17} /> })),
    ...tags.map((t) => ({
      path: `/tasks/tag-${t.id}`,
      name: displayName(t.name),
      icon: <TagIcon tag={t} />,
    })),
  ]
    .filter((p) => fold(p.name).includes(fold(q.trim())))
    .slice(0, q ? 6 : 9);
  return (
    <Modal title="Search" wide onClose={onClose}>
      <input
        className="field"
        autoFocus={!matchMedia('(pointer: coarse)').matches}
        aria-label="Search"
        placeholder="Tasks, notes, comments, lists, tags…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            if (hits[0]) to(`/tasks/all?task=${hits[0].id}`);
            else if (places[0]) to(places[0].path);
          }
        }}
      />
      <div style={{ marginTop: 10 }}>
        {places.map((p) => (
          <button key={p.path} className="item" onClick={() => to(p.path)}>
            {p.icon}
            {p.name}
          </button>
        ))}
        {!q && (
          <button
            className="item"
            onClick={() => {
              onClose();
              onAdd();
            }}
          >
            <Plus size={17} />
            New task
          </button>
        )}
        {!q && (
          <button className="item" onClick={toggleScheme}>
            {scheme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
            Switch to {scheme === 'dark' ? 'light' : 'dark'}
          </button>
        )}
      </div>
      {q && (
        <label className="row small" style={{ margin: '8px 10px' }}>
          <input type="checkbox" checked={closed} onChange={(e) => setClosed(e.target.checked)} />
          Also search finished tasks
        </label>
      )}
      {hits.map((t) => (
        <div
          key={t.id}
          className={`task${t.status ? ' done' : ''}`}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => e.key === 'Enter' && to(`/tasks/all?task=${t.id}`)}
          onClick={() => to(`/tasks/all?task=${t.id}`)}
        >
          <Tick task={t} />
          <div className="grow">
            <div className="t">{t.title}</div>
            <Meta task={t} />
          </div>
        </div>
      ))}
      {q && !hits.length && !places.length && (
        <p className="muted" style={{ padding: 10 }}>
          Nothing found.
        </p>
      )}
      <p className="muted small" style={{ padding: '10px 10px 0' }}>
        {status}
      </p>
    </Modal>
  );
}
