import { useLiveQuery } from 'dexie-react-hooks';
import DOMPurify from 'dompurify';
import {
  CalendarDays,
  Eye,
  Flag,
  Hash,
  History,
  ListChecks,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Plus,
  StickyNote,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import { marked } from 'marked';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useData } from '@/data';
import { build, db, newId } from '@/lib/db';
import { commit, create, remove, update, write } from '@/lib/store';
import { supabase } from '@/lib/sync';
import { convertKind, setMany } from '@/lib/tasks';
import type { ChecklistItem, Priority, Task } from '@/lib/types';
import { PRIORITIES, sortTasks } from '@/lib/views';
import { at, Menu, type Point, toast } from '@/ui';
import { DatePicker } from './date-picker';
import { ListPicker, pColor, TagPicker, TaskMenu, Tick, whenText } from './task-bits';
import { moveToList } from '@/lib/tasks';

type Open = {
  kind: 'date' | 'list' | 'tags' | 'more' | 'priority' | 'type' | 'progress';
  point: Point;
} | null;

/** Text saved shortly after typing stops, and always when the field or the task is left. */
function useDraft(value: string, save: (v: string) => void): [string, (v: string) => void, () => void] {
  const [draft, setDraft] = useState(value);
  const dirty = useRef<string | null>(null);
  const saver = useRef(save);
  saver.current = save;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const flush = () => {
    clearTimeout(timer.current);
    if (dirty.current !== null) {
      const v = dirty.current;
      dirty.current = null;
      saver.current(v);
    }
  };
  useEffect(() => {
    if (dirty.current === null) setDraft(value);
  }, [value]);
  useEffect(() => {
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);
  return [
    draft,
    (v) => {
      setDraft(v);
      dirty.current = v;
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, 700);
    },
    flush,
  ];
}
// A line of dashes is always a divider here, never a sign that the line above is a heading.
marked.use({ tokenizer: { lheading: () => undefined } });
export function Markdown({ text, onToggle }: { text: string; onToggle?: (index: number) => void }) {
  const html = useMemo(
    () =>
      DOMPurify.sanitize(marked.parse(text, { async: false, breaks: true, gfm: true }))
        .replaceAll('<a ', '<a target="_blank" rel="noopener noreferrer" ')
        .replaceAll('disabled=""', ''),
    [text],
  );
  return (
    <div
      className="md"
      dangerouslySetInnerHTML={{ __html: html }}
      onClick={(e) => {
        const el = e.target as HTMLElement;
        if (el instanceof HTMLInputElement && onToggle) {
          e.stopPropagation();
          onToggle([...e.currentTarget.querySelectorAll('input[type=checkbox]')].indexOf(el));
        } else if (el.closest('a')) e.stopPropagation();
      }}
    />
  );
}
const toggleLine = (text: string, index: number) => {
  let i = -1;
  return text.replace(/^(\s*[-*]\s+\[)([ xX])(\])/gm, (all, a, mark, c) => {
    i += 1;
    return i === index ? `${a}${mark === ' ' ? 'x' : ' '}${c}` : all;
  });
};

export function TaskDetail({
  id,
  onClose,
  onOpen,
}: {
  id: string;
  onClose: () => void;
  onOpen: (id: string) => void;
}) {
  const task = useLiveQuery(() => db.rows('tasks').get(id), [id]);
  if (!task)
    return (
      <aside className="detail">
        <div className="head">
          <span className="grow" />
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
      </aside>
    );
  return <Editor key={id} task={task} onClose={onClose} onOpen={onOpen} />;
}
function Editor({
  task: t,
  onClose,
  onOpen,
}: {
  task: Task;
  onClose: () => void;
  onOpen: (id: string) => void;
}) {
  const { today, look, listOf } = useData();
  const [open, setOpen] = useState<Open>(null);
  const [reading, setReading] = useState(t.content.length > 0);
  const [showLog, setShowLog] = useState(false);
  const save = (patch: Partial<Task>, label = 'Changed') => void update('tasks', t.id, patch, label);
  const [title, setTitle, flushTitle] = useDraft(t.title, (v) => save({ title: v.replace(/\n/g, ' ') }));
  const [text, setText, flushText] = useDraft(t.content, (v) => save({ content: v }));
  const parent = useLiveQuery(
    async () => (t.parent_id ? db.rows('tasks').get(t.parent_id) : undefined),
    [t.parent_id],
  );
  const kids =
    useLiveQuery(
      async () =>
        (await db.rows('tasks').where('parent_id').equals(t.id).toArray()).filter((k) => !k.deleted_at),
      [t.id],
    ) ?? [];
  const list = listOf(t);
  const show = (kind: NonNullable<Open>['kind']) => (e: { currentTarget: Element }) =>
    setOpen({ kind, point: at(e) });
  const addKid = async (name: string) => {
    await create('tasks', {
      title: name,
      parent_id: t.id,
      list_id: t.list_id,
      section_id: t.section_id,
      sort_order: Math.max(0, ...kids.map((k) => k.sort_order)) + 1024,
    });
  };
  const close = () => setOpen(null);
  return (
    <aside className="detail" aria-label="Task">
      <div className="head" style={{ borderBottom: '1px solid var(--line)' }}>
        <Tick task={t} />
        <button className="chip" onClick={show('date')}>
          <CalendarDays size={14} />
          {whenText(t, today) || 'Add a date'}
        </button>
        <span className="grow" />
        <button className="icon-btn" aria-label="Priority" onClick={show('priority')}>
          <Flag size={18} style={{ color: pColor(t.priority) }} fill={t.priority ? 'currentColor' : 'none'} />
        </button>
        <button className="icon-btn" aria-label="More" onClick={show('more')}>
          <MoreHorizontal size={18} />
        </button>
        <button className="icon-btn" aria-label="Close" onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      {t.progress > 0 && t.status === 0 && (
        <div style={{ height: 3, width: `${t.progress}%`, background: 'var(--brand)' }} />
      )}
      <div className="body stack" style={{ alignContent: 'start' }}>
        {t.deleted_at && (
          <div className="row chip" style={{ padding: 10 }}>
            <span className="grow">This task is in Trash.</span>
            <button className="btn small" onClick={() => save({ deleted_at: null }, 'Restored')}>
              Restore
            </button>
          </div>
        )}
        {parent && !parent.deleted_at && (
          <button className="muted small" style={{ textAlign: 'left' }} onClick={() => onOpen(parent.id)}>
            ↑ {parent.title}
          </button>
        )}
        <textarea
          className="title"
          rows={1}
          aria-label="Title"
          placeholder="What needs doing?"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={flushTitle}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
        />
        {reading && text ? (
          <div
            role="button"
            tabIndex={0}
            aria-label="Edit notes"
            onClick={() => setReading(false)}
            onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && setReading(false)}
          >
            <Markdown
              text={text}
              onToggle={(i) => {
                const next = toggleLine(text, i);
                setText(next);
              }}
            />
          </div>
        ) : (
          <textarea
            className="text"
            aria-label="Notes"
            placeholder="Notes, links, **bold**, - lists…"
            value={text}
            autoFocus={!!text && !reading}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => {
              flushText();
              if (text) setReading(true);
            }}
          />
        )}
        {t.kind === 'checklist' && (
          <Checklist
            items={t.items}
            onChange={(items) =>
              save(
                {
                  items,
                  progress: items.length
                    ? Math.round((100 * items.filter((i) => i.done).length) / items.length)
                    : 0,
                },
                'Checklist changed',
              )
            }
          />
        )}
        {t.kind !== 'note' && (
          <section>
            <h3>Subtasks</h3>
            {sortTasks(kids, 'manual', look).map((k) => (
              <div
                key={k.id}
                className={`row${k.status ? ' muted' : ''}`}
                style={{ padding: '6px 0', cursor: 'pointer' }}
                onClick={() => onOpen(k.id)}
              >
                <Tick task={k} />
                <span className="grow" style={{ textDecoration: k.status ? 'line-through' : undefined }}>
                  {k.title}
                </span>
                <span className="small muted">{whenText(k, today)}</span>
              </div>
            ))}
            <LineInput placeholder="Add a subtask" onAdd={addKid} />
          </section>
        )}
        <div className="row wrap">
          {t.tag_ids
            .map((x) => look.tags.get(x))
            .filter((x) => !!x)
            .map((tag) => (
              <span
                key={tag.id}
                className="chip"
                style={{ background: `color-mix(in srgb, ${tag.color ?? 'var(--faint)'} 26%, transparent)` }}
              >
                {tag.name}
                <button
                  aria-label={`Remove ${tag.name}`}
                  onClick={() => save({ tag_ids: t.tag_ids.filter((x) => x !== tag.id) })}
                >
                  <X size={12} />
                </button>
              </span>
            ))}
          <button className="chip" onClick={show('tags')}>
            <Hash size={13} />
            Tag
          </button>
        </div>
        <Files taskId={t.id} />
        <Comments taskId={t.id} />
        {showLog && <Log task={t} />}
      </div>
      <div
        className="head"
        style={{
          borderTop: '1px solid var(--line)',
          position: 'sticky',
          bottom: 0,
          background: 'var(--card)',
        }}
      >
        <button className="chip" onClick={show('list')}>
          <span className="swatch" style={{ background: list?.color ?? 'var(--faint)' }} />
          {list?.name ?? 'Inbox'}
        </button>
        <span className="grow" />
        <button
          className="icon-btn"
          aria-label={reading ? 'Edit notes' : 'Preview notes'}
          onClick={() => {
            flushText();
            setReading(!reading);
          }}
        >
          {reading ? <Pencil size={17} /> : <Eye size={17} />}
        </button>
        <button className="icon-btn" aria-label="Kind" onClick={show('type')}>
          {t.kind === 'note' ? (
            <StickyNote size={17} />
          ) : t.kind === 'checklist' ? (
            <ListChecks size={17} />
          ) : (
            <Type size={17} />
          )}
        </button>
        <button
          className={`icon-btn${showLog ? ' on' : ''}`}
          aria-label="Activity"
          onClick={() => setShowLog(!showLog)}
        >
          <History size={17} />
        </button>
      </div>
      {open?.kind === 'date' && (
        <DatePicker value={t} onClose={close} onSave={(w) => save(w, 'Date changed')} />
      )}
      {open?.kind === 'list' && (
        <ListPicker point={open.point} onClose={close} onPick={(x) => void moveToList([t], x)} />
      )}
      {open?.kind === 'tags' && (
        <TagPicker
          point={open.point}
          value={t.tag_ids}
          onClose={close}
          onChange={(tag_ids) => save({ tag_ids }, 'Tags changed')}
        />
      )}
      {open?.kind === 'more' && <TaskMenu tasks={[t]} point={open.point} onClose={close} onOpen={onOpen} />}
      {open?.kind === 'priority' && (
        <Menu
          point={open.point}
          onClose={close}
          items={PRIORITIES.map((p) => ({
            label: p.name,
            on: p.value === t.priority,
            icon: <Flag size={16} style={{ color: pColor(p.value as Priority) }} />,
            onPick: () => save({ priority: p.value }),
          }))}
        />
      )}
      {open?.kind === 'type' && (
        <Menu
          point={open.point}
          onClose={close}
          items={[
            {
              label: 'Text',
              icon: <Type size={16} />,
              on: t.kind === 'text',
              onPick: () => save(convertKind(t, 'text')),
            },
            {
              label: 'Checklist',
              icon: <ListChecks size={16} />,
              on: t.kind === 'checklist',
              onPick: () => save(convertKind(t, 'checklist')),
            },
            !kids.length &&
              !t.parent_id && {
                label: 'Note (no checkbox)',
                icon: <StickyNote size={16} />,
                on: t.kind === 'note',
                onPick: () => save(convertKind(t, 'note')),
              },
            'line',
            { label: 'Set progress…', onPick: () => setOpen({ kind: 'progress', point: open.point }) },
            {
              label: 'Save as template',
              onPick: () =>
                void create('templates', {
                  title: t.title,
                  content: t.content,
                  kind: t.kind,
                  items: t.items,
                  tag_ids: t.tag_ids,
                }).then(() => toast('Template saved')),
            },
            { label: 'Print', onPick: () => print() },
          ]}
        />
      )}
      {open?.kind === 'progress' && (
        <Menu
          point={open.point}
          onClose={close}
          items={[0, 10, 25, 50, 75, 90].map((n) => ({
            label: `${n}%`,
            on: t.progress === n,
            onPick: () => void setMany([t], { progress: n }),
          }))}
        />
      )}
    </aside>
  );
}
function LineInput({
  placeholder,
  onAdd,
}: {
  placeholder: string;
  onAdd: (v: string) => void | Promise<void>;
}) {
  const [v, setV] = useState('');
  return (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault();
        if (v.trim()) {
          void onAdd(v.trim());
          setV('');
        }
      }}
    >
      <Plus size={17} className="muted" />
      <input
        className="grow"
        style={{ border: 0, background: 'none', outline: 0, padding: '7px 0' }}
        aria-label={placeholder}
        placeholder={placeholder}
        value={v}
        onChange={(e) => setV(e.target.value)}
      />
    </form>
  );
}
function Checklist({ items, onChange }: { items: ChecklistItem[]; onChange: (i: ChecklistItem[]) => void }) {
  const [drag, setDrag] = useState<number | null>(null);
  const put = (i: number, patch: Partial<ChecklistItem>) =>
    onChange(items.map((x, n) => (n === i ? { ...x, ...patch } : x)));
  return (
    <section>
      <h3>Checklist {items.length > 0 && `${items.filter((i) => i.done).length}/${items.length}`}</h3>
      {items.map((it, i) => (
        <div
          key={it.id}
          className="row"
          draggable
          onDragStart={() => setDrag(i)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={() => {
            if (drag === null || drag === i) return;
            const next = [...items];
            next.splice(i, 0, next.splice(drag, 1)[0]!);
            onChange(next);
            setDrag(null);
          }}
          style={{ padding: '3px 0' }}
        >
          <input
            type="checkbox"
            checked={it.done}
            aria-label={it.title}
            onChange={() => put(i, { done: !it.done })}
            style={{ width: 18, height: 18, accentColor: 'var(--brand)' }}
          />
          <input
            className="grow"
            defaultValue={it.title}
            key={it.title}
            aria-label="Item"
            style={{
              border: 0,
              background: 'none',
              outline: 0,
              padding: '5px 0',
              textDecoration: it.done ? 'line-through' : undefined,
              color: it.done ? 'var(--faint)' : undefined,
            }}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (!v) onChange(items.filter((_, n) => n !== i));
              else if (v !== it.title) put(i, { title: v });
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
          />
          <button
            className="icon-btn"
            aria-label={`Delete ${it.title}`}
            onClick={() => onChange(items.filter((_, n) => n !== i))}
          >
            <X size={14} />
          </button>
        </div>
      ))}
      <LineInput
        placeholder="Add an item"
        onAdd={(title) => onChange([...items, { id: newId(), title, done: false }])}
      />
    </section>
  );
}
function Comments({ taskId }: { taskId: string }) {
  const rows =
    useLiveQuery(
      async () =>
        (await db.rows('comments').where('task_id').equals(taskId).toArray())
          .filter((c) => !c.deleted_at)
          .sort((a, b) => a.created_at.localeCompare(b.created_at)),
      [taskId],
    ) ?? [];
  return (
    <section>
      <h3>Comments</h3>
      {rows.map((c) => (
        <div key={c.id} className="row" style={{ alignItems: 'start', padding: '6px 0' }}>
          <div className="grow">
            <Markdown text={c.body} />
            <span className="small muted">
              {new Date(c.created_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}
            </span>
          </div>
          <button
            className="icon-btn"
            aria-label="Delete comment"
            onClick={() => {
              void remove('comments', c.id, 'Comment deleted');
              toast('Comment deleted', true);
            }}
          >
            <Trash2 size={15} />
          </button>
        </div>
      ))}
      <LineInput
        placeholder="Write a comment"
        onAdd={async (body) => {
          await create('comments', { task_id: taskId, body });
        }}
      />
    </section>
  );
}
const MAX_FILE = 20 * 1024 * 1024;
function Files({ taskId }: { taskId: string }) {
  const { userId } = useData();
  const rows =
    useLiveQuery(
      async () =>
        (await db.rows('attachments').where('task_id').equals(taskId).toArray()).filter((a) => !a.deleted_at),
      [taskId],
    ) ?? [];
  const [urls, setUrls] = useState<Record<string, string>>({});
  const paths = rows.map((r) => r.path).join();
  useEffect(() => {
    if (paths && navigator.onLine)
      void supabase.storage
        .from('attachments')
        .createSignedUrls(paths.split(','), 3600)
        .then(({ data }) =>
          setUrls(
            Object.fromEntries(
              (data ?? []).flatMap((d) => (d.path && d.signedUrl ? [[d.path, d.signedUrl]] : [])),
            ),
          ),
        );
  }, [paths]);
  const add = async (files: FileList | null) => {
    for (const f of files ?? []) {
      if (f.size > MAX_FILE) {
        toast(`${f.name} is over 20 MB`);
        continue;
      }
      const row = build('attachments', { task_id: taskId, name: f.name, mime: f.type, size_bytes: f.size });
      row.path = `${userId}/${row.id}`;
      const { error } = await supabase.storage
        .from('attachments')
        .upload(row.path, f, { contentType: f.type || 'application/octet-stream' });
      if (error) toast(`Could not upload ${f.name}: ${error.message}`);
      else await write([{ table: 'attachments', id: row.id, patch: row }]);
    }
  };
  return (
    <section>
      <div className="row">
        <h3 className="grow">Files</h3>
        <label className="icon-btn" style={{ cursor: 'pointer' }}>
          <Paperclip size={16} />
          <input
            type="file"
            multiple
            hidden
            aria-label="Attach files"
            onChange={(e) => {
              void add(e.target.files);
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {rows.map((a) => {
        const url = urls[a.path];
        return (
          <div key={a.id} className="row" style={{ padding: '4px 0' }}>
            {a.mime.startsWith('image/') && url ? (
              <a href={url} target="_blank" rel="noreferrer" className="grow">
                <img src={url} alt={a.name} style={{ maxWidth: '100%', maxHeight: 220, borderRadius: 10 }} />
              </a>
            ) : a.mime.startsWith('audio/') && url ? (
              <audio controls src={url} className="grow" />
            ) : (
              <a
                className="grow"
                href={url}
                target="_blank"
                rel="noreferrer"
                style={{ color: 'var(--brand)' }}
              >
                {a.name}{' '}
                <span className="muted small">{Math.max(1, Math.round(a.size_bytes / 1024))} KB</span>
              </a>
            )}
            <button
              className="icon-btn"
              aria-label={`Remove ${a.name}`}
              onClick={() => {
                void remove('attachments', a.id, 'File removed');
                toast('File removed', true);
              }}
            >
              <X size={15} />
            </button>
          </div>
        );
      })}
    </section>
  );
}
const ACTIONS: Record<string, string> = {
  completed: 'Completed',
  wont_do: "Marked as won't do",
  reopened: 'Reopened',
  date: 'Date changed',
  moved: 'Moved',
  skipped: 'Skipped',
};
function Log({ task }: { task: Task }) {
  const rows =
    useLiveQuery(
      async () =>
        (await db.rows('task_events').where('task_id').equals(task.id).toArray()).sort((a, b) =>
          b.created_at.localeCompare(a.created_at),
        ),
      [task.id],
    ) ?? [];
  const stamp = (iso: string) =>
    new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <section className="small muted">
      <h3>Activity</h3>
      {rows.slice(0, 50).map((r) => (
        <p key={r.id}>
          {stamp(r.created_at)}: {ACTIONS[r.action] ?? r.action}
          {r.action === 'date' && ` from ${r.detail.from ?? 'none'} to ${r.detail.to ?? 'none'}`}
        </p>
      ))}
      <p>{stamp(task.created_at)}: Created</p>
    </section>
  );
}
export const purge = (tasks: Task[]) =>
  commit(
    'Deleted for good',
    tasks.map((t) => ({
      table: 'tasks',
      id: t.id,
      patch: { title: '', content: '', items: [], deleted_at: '1970-01-01T00:00:00.000Z' },
    })),
  );
