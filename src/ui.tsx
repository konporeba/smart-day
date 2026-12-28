import { Minus, Plus, X } from 'lucide-react';
import {
  type CSSProperties,
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createPortal, flushSync } from 'react-dom';
import { undo } from '@/lib/store';

/** Where a pop-up opens. With no room to the right of `x` it ends at `flip`, and with none below `y`, at `above`. */
export type Point = { x: number; y: number; flip?: number; above?: number };
/** Right below what was clicked. */
export const at = (e: { currentTarget: Element }): Point => {
  const r = e.currentTarget.getBoundingClientRect();
  return { x: r.left, y: r.bottom + 6 };
};
/** Next to a row of a menu, like a submenu. */
export const beside = (e: { currentTarget: Element }): Point => {
  const r = e.currentTarget.getBoundingClientRect();
  return { x: r.right + 10, y: r.top - 7, flip: r.left - 10 };
};

const closers: (() => void)[] = [];
/** Escape closes only the top layer. */
export function useEscape(close: () => void) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    const mine = () => latest.current();
    closers.push(mine);
    return () => {
      closers.splice(closers.indexOf(mine), 1);
    };
  }, []);
}
export const layersOpen = () => closers.length > 0;
/** Keys pressed in a text field or the notes editor are text, not shortcuts. */
export const isTyping = (e: Event) =>
  !!(e.target as HTMLElement).closest('input,textarea,select,[contenteditable=true]');
if (typeof window !== 'undefined')
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && closers.length) {
      e.preventDefault();
      closers.at(-1)!();
    }
  });

export function Modal({
  title,
  onClose,
  children,
  wide,
  small,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  small?: boolean;
}) {
  useEscape(onClose);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    if (!box.current?.contains(document.activeElement)) box.current?.focus();
    return () => from?.focus?.();
  }, []);
  return createPortal(
    <div
      className="veil"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={box}
        tabIndex={-1}
        className={`modal${wide ? ' wide' : ''}${small ? ' small' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ outline: 0 }}
      >
        <div className="row" style={{ marginBottom: 14 }}>
          <h2 className="grow">{title}</h2>
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
/** Tells that something in a pop-up is still loading; the answer ends that. */
const Loading = createContext<(() => () => void) | null>(null);
/** While `on`, the pop-up this is in waits to be shown, so that it opens in its full size. */
export function useLoading(on: boolean) {
  const begin = useContext(Loading);
  useLayoutEffect(() => (on && begin ? begin() : undefined), [on, begin]);
}
/** In place of something that is still loading. */
export function StillLoading({ children }: { children?: ReactNode }) {
  useLoading(true);
  return children;
}
/** The longest a pop-up waits, in milliseconds. */
const PATIENCE = 600;
/** What is in a pop-up tells here when it has loaded. `ready` once all of it has. */
export function useReady() {
  const [ready, setReady] = useState(false);
  const open = useRef(0);
  const [begin] = useState(() => {
    // What has loaded may show more that loads, so it is looked at after that is drawn.
    const look = () => queueMicrotask(() => !open.current && setReady(true));
    return () => {
      open.current += 1;
      return () => {
        open.current -= 1;
        look();
      };
    };
  });
  useLayoutEffect(() => {
    if (!open.current) setReady(true);
    const enough = setTimeout(() => setReady(true), PATIENCE);
    return () => clearTimeout(enough);
  }, []);
  return { ready, Provider: Loading.Provider, begin };
}
/** Where a box of this size goes. Once `side` is chosen it stays, however much the box grows. */
export function placeOf(
  point: Point,
  size: { width: number; height: number },
  screen: { width: number; height: number },
  side?: { flip: boolean; above: boolean },
) {
  const left = (point.flip ?? 0) - size.width;
  const top = (point.above ?? 0) - size.height;
  const flip = side ? side.flip : point.x + size.width > screen.width - 8 && left >= 8;
  const above = side ? side.above : point.y + size.height > screen.height - 8 && top >= 8;
  const within = (at: number, length: number, room: number) => Math.max(8, Math.min(at, room - length - 8));
  return {
    x: within(flip ? left : point.x, size.width, screen.width),
    y: within(above ? top : point.y, size.height, screen.height),
    side: { flip, above },
  };
}
/** Keeps a box at its point and on the screen, also while it grows. It is not seen before it is `ready`. */
export function usePlaced(point: Point, ready = true) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<Point>(point);
  useLayoutEffect(() => {
    let side: { flip: boolean; above: boolean } | undefined;
    const place = () => {
      const { width, height } = box.current!.getBoundingClientRect();
      const to = placeOf(point, { width, height }, { width: innerWidth, height: innerHeight }, side);
      if (ready) side = to.side;
      setPos((was) => (was.x === to.x && was.y === to.y ? was : { x: to.x, y: to.y }));
    };
    place();
    // Before the larger box is painted, not after.
    const seen = new ResizeObserver(() => flushSync(place));
    seen.observe(box.current!);
    return () => seen.disconnect();
  }, [point.x, point.y, point.flip, point.above, ready]);
  // Not hidden, only invisible: what takes the caret in it can have it already.
  return { box, style: { left: pos.x, top: pos.y, opacity: ready ? undefined : 0 } };
}
export function Popover({
  point,
  onClose,
  children,
  style,
}: {
  point: Point;
  onClose: () => void;
  children: ReactNode;
  style?: CSSProperties;
}) {
  useEscape(onClose);
  const placed = usePlaced(point);
  return createPortal(
    <>
      <div
        className="veil clear"
        style={{ zIndex: 59 }}
        onMouseDown={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div ref={placed.box} className="pop" style={{ ...placed.style, ...style }}>
        {children}
      </div>
    </>,
    document.body,
  );
}
export type MenuItem =
  | { label: string; icon?: ReactNode; onPick?: () => void; bad?: boolean; on?: boolean; hint?: string }
  | 'line'
  | false
  | null
  | undefined;
/** The rows of a menu. */
export function MenuItems({ items, onClose }: { items: MenuItem[]; onClose: () => void }) {
  return items.map((it, i) =>
    !it ? null : it === 'line' ? (
      <hr key={i} />
    ) : (
      <button
        key={i}
        role="menuitem"
        className={`item${it.bad ? ' bad' : ''}${it.on ? ' on' : ''}`}
        onClick={() => {
          onClose();
          it.onPick?.();
        }}
      >
        {it.icon}
        <span className="grow">{it.label}</span>
        {it.hint && <span className="muted small">{it.hint}</span>}
      </button>
    ),
  );
}
export function Menu({ point, items, onClose }: { point: Point; items: MenuItem[]; onClose: () => void }) {
  return (
    <Popover point={point} onClose={onClose}>
      <div role="menu">
        <MenuItems items={items} onClose={onClose} />
      </div>
    </Popover>
  );
}

type Question = {
  title: string;
  /** What happens then. */
  text?: string;
  yes: string;
  no?: string;
  /** Something is lost: the button is red, and Enter does not press it. */
  bad?: boolean;
  /** One of these is chosen first; the first one is until then. */
  options?: { value: string; name: string; hint?: string }[];
};
/** Answered with what was chosen, or null for no. */
let asked: (Question & { answer: (choice: string | null) => void }) | null = null;
const askers = new Set<() => void>();
const setAsked = (q: typeof asked) => {
  asked = q;
  askers.forEach((a) => a());
};
/** Asks before something is done, in a window of the app. */
export const ask = (q: Question) =>
  new Promise<boolean>((answer) => {
    asked?.answer(null);
    setAsked({ ...q, answer: (choice) => answer(choice !== null) });
  });
/** Asks for one of several ways to do something. */
export const choose = <T extends string>(
  q: Question & { options: { value: T; name: string; hint?: string }[] },
) =>
  new Promise<T | null>((answer) => {
    asked?.answer(null);
    setAsked({ ...q, answer: (choice) => answer(choice as T | null) });
  });
/** Shows what `ask` and `choose` ask. */
export function Asker() {
  const q = useSyncExternalStore(
    (fn) => {
      askers.add(fn);
      return () => {
        askers.delete(fn);
      };
    },
    () => asked,
  );
  const [choice, setChoice] = useState('');
  useLayoutEffect(() => setChoice(q?.options?.[0]?.value ?? ''), [q]);
  if (!q) return null;
  const done = (yes: boolean) => {
    setAsked(null);
    q.answer(yes ? choice : null);
  };
  return (
    <Modal small title={q.title} onClose={() => done(false)}>
      {q.text && <p className="muted">{q.text}</p>}
      {q.options && (
        <div
          className="choices"
          role="radiogroup"
          aria-label={q.title}
          onKeyDown={(e) => e.key === 'Enter' && !e.repeat && done(true)}
        >
          {q.options.map((o) => (
            <label key={o.value}>
              <input
                type="radio"
                name="choice"
                autoFocus={o === q.options![0]}
                checked={choice === o.value}
                onChange={() => setChoice(o.value)}
              />
              <span className="grow">{o.name}</span>
              <span className="muted small">{o.hint}</span>
            </label>
          ))}
        </div>
      )}
      <div className="row answers">
        <button type="button" className="btn" autoFocus={q.bad && !q.options} onClick={() => done(false)}>
          {q.no ?? 'Cancel'}
        </button>
        <button
          type="button"
          className={`btn main${q.bad ? ' bad' : ''}`}
          autoFocus={!q.bad && !q.options}
          onClick={() => done(true)}
        >
          {q.yes}
        </button>
      </div>
    </Modal>
  );
}

type Toast = { text: string; undo: (() => unknown) | null; key: number } | null;
let toastNow: Toast = null;
let hide: ReturnType<typeof setTimeout>;
const watchers = new Set<() => void>();
const setToast = (t: Toast) => {
  toastNow = t;
  watchers.forEach((w) => w());
};
/** With `undoable`, a button takes back the last change, or does what is given here instead. */
export function toast(text: string, undoable: boolean | (() => unknown) = false) {
  clearTimeout(hide);
  setToast({ text, undo: undoable === true ? undo : undoable || null, key: Date.now() });
  hide = setTimeout(() => setToast(null), undoable ? 6000 : 3500);
}
export function Toaster() {
  const t = useSyncExternalStore(
    (fn) => {
      watchers.add(fn);
      return () => {
        watchers.delete(fn);
      };
    },
    () => toastNow,
  );
  return (
    t && (
      <div className="toast" role="status" key={t.key}>
        <span>{t.text}</span>
        {t.undo && (
          <button
            onClick={() => {
              void t.undo?.();
              setToast(null);
            }}
          >
            Undo
          </button>
        )}
      </div>
    )
  );
}
export function Seg<T extends string>({
  value,
  options,
  onChange,
  label,
  fill,
}: {
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
  label: string;
  /** As wide as its place, in equal parts. */
  fill?: boolean;
}) {
  return (
    <div className={`seg${fill ? ' fill' : ''}`} role="group" aria-label={label}>
      {options.map(([v, name]) => (
        <button
          key={v}
          type="button"
          className={v === value ? 'on' : ''}
          aria-pressed={v === value}
          onClick={() => onChange(v)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
export function Switch({
  on,
  onChange,
  label,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      className="switch"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
    />
  );
}
/** A number with a button on each side. */
export function Stepper({
  value,
  onChange,
  label,
  min = 1,
  max = 999,
  by = 1,
  decimal,
  whenDone,
  autoFocus,
}: {
  value: number;
  onChange: (n: number) => void;
  label: string;
  min?: number;
  max?: number;
  /** How much a button adds or takes away. */
  by?: number;
  /** Takes parts of a whole too. */
  decimal?: boolean;
  /** A typed number counts once the field is left, not at every key. */
  whenDone?: boolean;
  autoFocus?: boolean;
}) {
  // While typing, the field may be empty.
  const [draft, setDraft] = useState<string | null>(null);
  const set = (n: number) => {
    const next = Math.max(min, Math.min(max, Number(n.toFixed(3))));
    if (next !== value) onChange(next);
  };
  const done = () => {
    if (whenDone && draft && !Number.isNaN(Number(draft))) set(Number(draft));
    setDraft(null);
  };
  return (
    <span className="stepper">
      <button
        type="button"
        aria-label={`${label}: less`}
        disabled={value <= min}
        onClick={() => set(value - by)}
      >
        <Minus size={14} />
      </button>
      <input
        inputMode={decimal ? 'decimal' : 'numeric'}
        autoComplete="off"
        autoFocus={autoFocus}
        aria-label={label}
        style={{ width: `max(34px, ${String(max).length + (decimal ? 2 : 1)}ch)` }}
        value={draft ?? value}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          const v = decimal
            ? (/\d*\.?\d*/.exec(e.target.value.replace(',', '.').replace(/[^\d.]/g, ''))?.[0] ?? '')
            : e.target.value.replace(/\D/g, '');
          setDraft(v);
          if (!whenDone && /\d/.test(v)) set(Number(v));
        }}
        onBlur={done}
        onKeyDown={(e) => {
          if (e.key === 'Enter') done();
          const step = e.key === 'ArrowUp' ? by : e.key === 'ArrowDown' ? -by : 0;
          if (!step) return;
          e.preventDefault();
          setDraft(null);
          set(value + step);
        }}
      />
      <button
        type="button"
        aria-label={`${label}: more`}
        disabled={value >= max}
        onClick={() => set(value + by)}
      >
        <Plus size={14} />
      </button>
    </span>
  );
}
/** A page's heading: a small line in mono above it, and a highlighter stroke under the words that matter. */
export function Title({
  kicker,
  title,
  mark = title,
  icon,
}: {
  kicker?: string;
  title: string;
  /** The part of `title` to highlight. */
  mark?: string;
  icon?: ReactNode;
}) {
  const from = title.lastIndexOf(mark);
  return (
    <div className="titles">
      {kicker && <p className="kicker">{kicker}</p>}
      <h1>
        {icon}
        <span>
          {title.slice(0, from)}
          <mark key={title}>{mark}</mark>
          {title.slice(from + mark.length)}
        </span>
      </h1>
    </div>
  );
}
export function Empty({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <span className="disc">{icon}</span>
      <h2>{title}</h2>
      {children && <p>{children}</p>}
    </div>
  );
}
export const COLORS = [
  '#f06a82',
  '#f59a5b',
  '#e8b931',
  '#8dbb4a',
  '#3fbf85',
  '#2bb8a6',
  '#5b9bf0',
  '#7b82f0',
  '#9b7cf0',
  '#ec7fb4',
  '#b98a6b',
  '#98a0b3',
];
/** Hue 0-360, the rest 0-1. */
const hslHex = (h: number, s: number, l: number) =>
  `#${[0, 8, 4]
    .map((n) => {
      const k = (n + h / 30) % 12;
      const c = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return Math.round(c * 255)
        .toString(16)
        .padStart(2, '0');
    })
    .join('')}`;
const SHADES = [0.78, 0.67, 0.56, 0.45, 0.34].flatMap((l) =>
  Array.from({ length: 12 }, (_, i) => hslHex(i * 30, 0.6, l)),
);
export function ColorPick({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (c: string | null) => void;
}) {
  const [open, setOpen] = useState<Point | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const own = value !== null && !COLORS.includes(value);
  const close = () => {
    setOpen(null);
    setDraft(null);
  };
  return (
    <div className="colors" role="group" aria-label="Colour">
      {[null, ...COLORS].map((c) => (
        <button
          key={c ?? 'none'}
          type="button"
          aria-label={c ?? 'No colour'}
          aria-pressed={value === c}
          onClick={() => onChange(c)}
          style={{ background: c ?? 'transparent', borderColor: c ?? 'var(--line)' }}
        />
      ))}
      <button
        type="button"
        className={own ? '' : 'any'}
        aria-label="Custom colour"
        aria-haspopup="dialog"
        aria-pressed={own}
        title="Another colour"
        onClick={(e) => setOpen(at(e))}
        style={own ? { background: value, borderColor: value } : undefined}
      />
      {open && (
        <Popover point={open} onClose={close}>
          <div className="shades" role="dialog" aria-label="Another colour">
            <div>
              {SHADES.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={c}
                  aria-pressed={value === c}
                  style={{ background: c }}
                  onClick={() => {
                    onChange(c);
                    close();
                  }}
                />
              ))}
            </div>
            <label className="row small">
              Code
              <input
                className="field"
                autoComplete="off"
                spellCheck={false}
                placeholder="#5b9bf0"
                value={draft ?? value ?? ''}
                onFocus={(e) => e.target.select()}
                onChange={(e) => {
                  setDraft(e.target.value);
                  const code = /^#?([\da-f]{6})$/i.exec(e.target.value.trim())?.[1];
                  if (code) onChange(`#${code.toLowerCase()}`);
                }}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  close();
                }}
              />
            </label>
          </div>
        </Popover>
      )}
    </div>
  );
}
/** An element's own width, kept up to date. */
export function useWidth(ref: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const watch = new ResizeObserver(() => setWidth(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref]);
  return width;
}
export function useMedia(query: string) {
  return useSyncExternalStore(
    (fn) => {
      const m = matchMedia(query);
      m.addEventListener('change', fn);
      return () => m.removeEventListener('change', fn);
    },
    () => matchMedia(query).matches,
  );
}
