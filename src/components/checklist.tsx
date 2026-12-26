import { Plus, X } from 'lucide-react';
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { newId } from '@/lib/db';
import type { ChecklistItem } from '@/lib/types';

const blank = (title = ''): ChecklistItem => ({ id: newId(), title, done: false });
const filled = (rows: ChecklistItem[]) =>
  rows.map((r) => ({ ...r, title: r.title.trim() })).filter((r) => r.title);
/** A pasted line without the sign that made it a list where it came from. */
const plain = (line: string) =>
  line
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '')
    .replace(/^\s*\[[ xX]?\]\s*/, '')
    .trim();

/** The task's checklist. Enter starts the next item; an empty line is never saved. */
export function Checklist({
  items,
  start,
  onChange,
  onLeave,
}: {
  items: ChecklistItem[];
  /** Just added: begin with an empty item, ready to type in. */
  start: boolean;
  onChange: (items: ChecklistItem[]) => void;
  /** The caret left the checklist, or its last item is gone. */
  onLeave: () => void;
}) {
  const [rows, setRows] = useState(items);
  const now = useRef(rows);
  const saved = useRef(JSON.stringify(items));
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const box = useRef<HTMLElement>(null);
  /** The item to move the caret to after the next change, and where in its text. */
  const next = useRef<{ id: string; at: number } | null>(null);
  const latest = useRef({ onChange, onLeave });
  latest.current = { onChange, onLeave };
  const [drag, setDrag] = useState<number | null>(null);

  const flush = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const full = filled(now.current);
    const key = JSON.stringify(full);
    if (key === saved.current) return;
    saved.current = key;
    latest.current.onChange(full);
  };
  const put = (list: ChecklistItem[], typing = false) => {
    now.current = list;
    setRows(list);
    clearTimeout(timer.current);
    if (typing) timer.current = setTimeout(flush, 700);
    else flush();
  };
  const add = (i: number, title = '') => {
    const row = blank(title);
    next.current = { id: row.id, at: 0 };
    return [...now.current.slice(0, i), row, ...now.current.slice(i)];
  };
  useEffect(() => {
    // Changed on another device, or by Undo.
    const key = JSON.stringify(items);
    if (key === saved.current || timer.current) return;
    saved.current = key;
    now.current = items;
    setRows(items);
  }, [items]);
  useEffect(() => {
    if (!start) return;
    const last = now.current.at(-1);
    if (last && !last.title) focus(last.id, 0);
    else put(add(now.current.length));
  }, [start]);
  useEffect(() => {
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);
  const focus = (id: string, at: number) => {
    const el = box.current?.querySelector<HTMLTextAreaElement>(`[data-item="${id}"]`);
    el?.focus();
    el?.setSelectionRange(at, at);
  };
  useLayoutEffect(() => {
    if (next.current) focus(next.current.id, next.current.at);
    next.current = null;
  }, [rows]);

  const set = (i: number, patch: Partial<ChecklistItem>, typing = false) =>
    put(
      now.current.map((r, n) => (n === i ? { ...r, ...patch } : r)),
      typing,
    );
  const drop = (i: number) => {
    put(now.current.filter((_, n) => n !== i));
    if (!now.current.length) latest.current.onLeave();
  };
  const key = (e: KeyboardEvent<HTMLTextAreaElement>, i: number) => {
    const el = e.currentTarget;
    const row = now.current[i]!;
    const [from, to] = [el.selectionStart, el.selectionEnd];
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      // As in any list: Enter on an empty line ends it.
      if (!row.title.trim()) el.blur();
      else {
        const rest = add(i + 1, row.title.slice(to));
        rest[i] = { ...row, title: row.title.slice(0, from) };
        put(rest);
      }
    } else if (e.key === 'Backspace' && from === 0 && to === 0) {
      const above = now.current[i - 1];
      if (!above && row.title) return;
      e.preventDefault();
      if (!above) return drop(i);
      next.current = { id: above.id, at: above.title.length };
      const list = now.current.filter((_, n) => n !== i);
      list[i - 1] = { ...above, title: above.title + row.title };
      put(list);
    } else if (e.key === 'ArrowUp' && from === 0 && i > 0) {
      e.preventDefault();
      focus(now.current[i - 1]!.id, now.current[i - 1]!.title.length);
    } else if (e.key === 'ArrowDown' && to === row.title.length && i < now.current.length - 1) {
      e.preventDefault();
      focus(now.current[i + 1]!.id, 0);
    }
  };
  /** Empty lines go once the caret has settled elsewhere, so nothing moves under a click. */
  const leave = () => {
    flush();
    setTimeout(() => {
      if (!box.current || box.current.contains(document.activeElement)) return;
      const full = now.current.filter((r) => r.title.trim());
      if (full.length !== now.current.length) put(full);
      latest.current.onLeave();
    }, 200);
  };
  const done = rows.filter((r) => r.done).length;
  const count = rows.filter((r) => r.title.trim()).length;
  return (
    <section ref={box} aria-label="Checklist" onBlur={leave}>
      <h3>Checklist {count > 0 && `${done}/${count}`}</h3>
      {rows.map((r, i) => (
        <div
          key={r.id}
          className={`check${r.done ? ' done' : ''}`}
          draggable
          onDragStart={() => setDrag(i)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={() => {
            if (drag === null || drag === i) return;
            const list = [...now.current];
            list.splice(i, 0, list.splice(drag, 1)[0]!);
            put(list);
            setDrag(null);
          }}
        >
          <input
            type="checkbox"
            checked={r.done}
            aria-label={r.title || 'New item'}
            onChange={() => set(i, { done: !r.done })}
          />
          <textarea
            rows={1}
            data-item={r.id}
            aria-label="Item"
            placeholder="New item"
            value={r.title}
            onChange={(e) => set(i, { title: e.target.value.replace(/\n/g, ' ') }, true)}
            onKeyDown={(e) => key(e, i)}
            onPaste={(e) => {
              const lines = e.clipboardData.getData('text').split(/\r?\n/).map(plain).filter(Boolean);
              if (lines.length < 2) return;
              e.preventDefault();
              const more = lines.map(blank);
              const list = [...now.current];
              list.splice(r.title.trim() ? i + 1 : i, r.title.trim() ? 0 : 1, ...more);
              next.current = { id: more.at(-1)!.id, at: more.at(-1)!.title.length };
              put(list);
            }}
          />
          <button className="icon-btn" aria-label={`Delete ${r.title || 'item'}`} onClick={() => drop(i)}>
            <X size={14} />
          </button>
        </div>
      ))}
      <button
        className="add-line"
        // The caret stays where it is until the new item is there to take it.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          const last = now.current.at(-1);
          if (last && !last.title.trim()) focus(last.id, 0);
          else put(add(now.current.length));
        }}
      >
        <Plus size={17} />
        Add an item
      </button>
    </section>
  );
}
