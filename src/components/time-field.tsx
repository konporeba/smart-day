import { useEffect, useRef, useState } from 'react';
import { clockText, lengthText, parseClock, SNAP } from '@/lib/when';
import { at, type Point, Popover } from '@/ui';

const EVERY = Array.from({ length: 1440 / SNAP }, (_, i) => i * SNAP);

/** A time to type or to pick from a list. */
export function TimeField({
  value,
  onChange,
  label,
  after,
  placeholder = '--:--',
}: {
  value: number | null;
  onChange: (minute: number) => void;
  label: string;
  /** For an end time: the list begins after this and shows how long it lasts. */
  after?: number;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [open, setOpen] = useState<Point | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const width = useRef(0);
  const options =
    after === undefined
      ? EVERY.map((m) => ({ m, hint: '' }))
      : EVERY.map((_, i) => (i + 1) * SNAP).map((n) => ({ m: (after + n) % 1440, hint: lengthText(n) }));
  const show = (e: { currentTarget: Element }) => {
    const r = e.currentTarget.getBoundingClientRect();
    width.current = r.width;
    // Never over the field itself: what is typed stays in view.
    setOpen({ ...at(e), above: r.top - 6 });
  };
  const pick = (m: number) => {
    setDraft(null);
    onChange(m);
  };
  const save = () => {
    const m = draft === null ? null : parseClock(draft);
    setDraft(null);
    if (m !== null && m !== value) onChange(m);
  };
  useEffect(() => {
    if (!open) return;
    const box = list.current?.parentElement;
    // The chosen time, else the morning rather than midnight.
    const near = value ?? 540;
    const i = options.reduce(
      (best, o, n) => (Math.abs(o.m - near) < Math.abs(options[best]!.m - near) ? n : best),
      0,
    );
    const row = list.current?.children[i] as HTMLElement | undefined;
    if (box && row) box.scrollTop = row.offsetTop - box.clientHeight / 2 + row.clientHeight / 2;
  }, [open, value]);
  return (
    <>
      <input
        className="field time"
        inputMode="numeric"
        autoComplete="off"
        aria-label={label}
        placeholder={placeholder}
        value={draft ?? (value === null ? '' : clockText(value))}
        onFocus={(e) => {
          e.target.select();
          show(e);
        }}
        onClick={(e) => {
          // Also when it already had the caret: what is typed next replaces the time.
          if (draft === null) e.currentTarget.select();
          show(e);
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          save();
          setOpen(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            save();
            setOpen(null);
          }
          if (e.key === 'Escape') setDraft(null);
          const step = e.key === 'ArrowUp' ? -SNAP : e.key === 'ArrowDown' ? SNAP : 0;
          if (!step) return;
          e.preventDefault();
          if (value !== null) return pick((value + step + 1440) % 1440);
          // With no time yet the arrows only look for one; leaving the field or Enter takes it.
          const near = draft === null ? null : parseClock(draft);
          setDraft(clockText(near === null ? 540 : (near + step + 1440) % 1440));
        }}
      />
      {open && (
        <Popover
          point={open}
          onClose={() => setOpen(null)}
          style={{ minWidth: Math.max(width.current, 84), maxHeight: 232 }}
        >
          <div ref={list} role="listbox" aria-label={label}>
            {options.map(({ m, hint }) => (
              <button
                key={hint || m}
                type="button"
                role="option"
                aria-selected={m === value}
                tabIndex={-1}
                className={`item slot${m === value ? ' on' : ''}`}
                // The field keeps the caret, so a second pick or typing still works.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  pick(m);
                  setOpen(null);
                }}
              >
                {clockText(m)}
                {hint && <span className="muted small">{hint}</span>}
              </button>
            ))}
          </div>
        </Popover>
      )}
    </>
  );
}
