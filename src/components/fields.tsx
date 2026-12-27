import { CalendarDays, Check, ChevronDown, Layers } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { useData } from '@/data';
import { addDays, fromDay, parseDay } from '@/lib/dates';
import { displayName } from '@/lib/list-icons';
import type { List } from '@/lib/types';
import { at, Modal, type Point, Popover, Stepper, useMedia } from '@/ui';
import { ListIcon } from './item-icon';
import { MonthGrid } from './month-grid';

export type Choice<T> = readonly [value: T, name: string, icon?: ReactNode];

/** How many days a page shows, when none of its usual choices is the right one. */
export const DayCount = (p: { value: number; onChange: (days: number) => void; label: string }) => (
  <span className="row day-count">
    <Stepper {...p} min={2} max={14} whenDone />
    <span className="muted small">days</span>
  </span>
);

/** One of several, picked from a list. */
export function Select<T extends string | number>({
  value,
  options,
  onChange,
  label,
  grow,
}: {
  value: T;
  options: readonly Choice<T>[];
  onChange: (v: T) => void;
  label: string;
  /** As wide as its row allows. */
  grow?: boolean;
}) {
  const [open, setOpen] = useState<(Point & { width: number }) | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: '', time: 0 });
  const chosen = options.findIndex(([v]) => v === value);
  const show = () => {
    const r = button.current!.getBoundingClientRect();
    setOpen({ x: r.left, y: r.bottom + 6, flip: r.right, above: r.top - 6, width: r.width });
  };
  const close = () => {
    setOpen(null);
    button.current?.focus();
  };
  const rows = () => [...list.current!.children] as HTMLElement[];
  useEffect(() => {
    if (open) rows()[Math.max(0, chosen)]?.focus();
  }, [open]);
  const move = (e: KeyboardEvent) => {
    const now = rows().indexOf(document.activeElement as HTMLElement);
    const last = options.length - 1;
    let next = { ArrowDown: now + 1, ArrowUp: now - 1, Home: 0, End: last }[e.key];
    if (e.key === 'Tab') {
      e.preventDefault();
      close();
    }
    if (e.key.length === 1 && e.key !== ' ' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      // Typing goes to the name that begins like that; the same letter again goes to the one after.
      const t = typed.current;
      const key = e.key.toLowerCase();
      t.text = e.timeStamp - t.time > 700 || t.text === key ? key : t.text + key;
      t.time = e.timeStamp;
      const from = t.text.length > 1 ? now : now + 1;
      const order = options.map((_, i) => (from + i) % options.length);
      next = order.find((i) => options[i]![1].toLowerCase().startsWith(t.text));
    }
    if (next === undefined) return;
    e.preventDefault();
    rows()[Math.max(0, Math.min(last, next))]?.focus();
  };
  const [, name = '', icon] = options[chosen] ?? [];
  return (
    <>
      <button
        ref={button}
        type="button"
        className={`field select${grow ? ' grow' : ''}${open ? ' shown' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={!!open}
        aria-label={`${label}: ${name}`}
        onClick={show}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          show();
        }}
      >
        {icon}
        <span className="clip">{name}</span>
        <ChevronDown size={15} />
      </button>
      {open && (
        <Popover point={open} onClose={close} style={{ minWidth: Math.max(open.width, 120), maxHeight: 320 }}>
          <div ref={list} role="listbox" aria-label={label} onKeyDown={move}>
            {options.map(([v, text, mark]) => (
              <button
                key={v}
                type="button"
                role="option"
                aria-selected={v === value}
                tabIndex={-1}
                className={`item${v === value ? ' on' : ''}`}
                onClick={() => {
                  close();
                  if (v !== value) onChange(v);
                }}
              >
                {mark}
                <span className="grow">{text}</span>
                {v === value && <Check size={15} />}
              </button>
            ))}
          </div>
        </Popover>
      )}
    </>
  );
}

const written = (day: string) => fromDay(day).toLocaleDateString('en-GB');

/** A date to type or to pick from a calendar. */
export function DateField({
  value,
  onChange,
  onClear,
  label,
  max,
}: {
  value: string | null;
  onChange: (day: string) => void;
  /** Given when there may be no date. */
  onClear?: () => void;
  label: string;
  /** The last day that can be picked. */
  max?: string;
}) {
  const { today } = useData();
  // On a touch screen the keyboard would cover the calendar.
  const touch = useMedia('(pointer: coarse)');
  const [draft, setDraft] = useState<string | null>(null);
  const [open, setOpen] = useState<Point | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const read = (text: string) => {
    const day = parseDay(text, today);
    return day && max && day > max ? null : day;
  };
  const save = () => {
    setDraft(null);
    if (draft === null) return;
    const day = read(draft);
    if (day && day !== value) onChange(day);
    if (!draft.trim() && value) onClear?.();
  };
  const close = () => {
    setOpen(null);
    field.current?.focus();
  };
  const pick = (day: string) => {
    setDraft(null);
    onChange(day);
    close();
  };
  return (
    <>
      <span className="date-field">
        <input
          ref={field}
          className={`field date${open ? ' shown' : ''}`}
          autoComplete="off"
          inputMode={touch ? 'none' : undefined}
          aria-label={label}
          placeholder="dd/mm/yyyy"
          value={draft ?? (value ? written(value) : '')}
          onFocus={(e) => e.target.select()}
          onClick={(e) => {
            if (draft === null) e.currentTarget.select();
            setOpen({ ...at(e), above: e.currentTarget.getBoundingClientRect().top - 6 });
          }}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === 'Tab') setOpen(null);
            if (e.key === 'Escape') setDraft(null);
            if (e.key === 'Enter') {
              e.preventDefault();
              save();
              setOpen(null);
            }
            const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
            if (!step) return;
            e.preventDefault();
            const from = (draft && read(draft)) || value;
            const day = from ? addDays(from, step) : today;
            setDraft(null);
            if (!max || day <= max) onChange(day);
          }}
        />
        <CalendarDays size={15} />
      </span>
      {open && (
        <Popover point={open} onClose={close}>
          <div className="date-pop">
            <MonthGrid from={(draft && read(draft)) || value} max={max} onPick={pick} />
            <div className="row">
              <button type="button" className="btn small" onClick={() => pick(today)}>
                Today
              </button>
              {onClear && value && (
                <button
                  type="button"
                  className="btn small"
                  onClick={() => {
                    setDraft(null);
                    onClear();
                    close();
                  }}
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        </Popover>
      )}
    </>
  );
}

/** Asks for a name. */
export function NameModal({
  title,
  value = '',
  onSave,
  onClose,
}: {
  title: string;
  value?: string;
  onSave: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(value);
  return (
    <Modal title={title} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          // A form this one was opened from is not sent with it.
          e.stopPropagation();
          if (!name.trim()) return;
          onSave(name.trim());
          onClose();
        }}
      >
        <input
          className="field"
          aria-label="Name"
          placeholder="Name"
          autoFocus
          value={name}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setName(e.target.value)}
        />
        <button className="btn main" disabled={!name.trim()}>
          Save
        </button>
      </form>
    </Modal>
  );
}

/** Shows one list, or every list. */
export function ListFilter({
  value,
  lists,
  onChange,
}: {
  /** Empty for every list. */
  value: string;
  lists: List[];
  onChange: (id: string) => void;
}) {
  return (
    <Select
      label="List"
      value={value}
      options={[
        ['', 'Every list', <Layers key="all" size={16} />],
        ...lists.map((l) => [l.id, displayName(l.name), <ListIcon key={l.id} list={l} size={16} />] as const),
      ]}
      onChange={onChange}
    />
  );
}
