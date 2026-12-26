import { X } from 'lucide-react';
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';
import { undo } from '@/lib/store';

export type Point = { x: number; y: number };
export const at = (e: { currentTarget: Element }): Point => {
  const r = e.currentTarget.getBoundingClientRect();
  return { x: r.left, y: r.bottom + 6 };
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
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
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
        className={`modal${wide ? ' wide' : ''}`}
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
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<Point>(point);
  useLayoutEffect(() => {
    const place = () => {
      const r = box.current!.getBoundingClientRect();
      setPos({
        x: Math.max(8, Math.min(point.x, innerWidth - r.width - 8)),
        y: Math.max(8, Math.min(point.y, innerHeight - r.height - 8)),
      });
    };
    place();
    const seen = new ResizeObserver(place);
    seen.observe(box.current!);
    return () => seen.disconnect();
  }, [point.x, point.y]);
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
      <div ref={box} className="pop" style={{ left: pos.x, top: pos.y, ...style }}>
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
export function Menu({ point, items, onClose }: { point: Point; items: MenuItem[]; onClose: () => void }) {
  return (
    <Popover point={point} onClose={onClose}>
      <div role="menu">
        {items.map((it, i) =>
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
        )}
      </div>
    </Popover>
  );
}

type Toast = { text: string; undoable?: boolean; key: number } | null;
let toastNow: Toast = null;
let hide: ReturnType<typeof setTimeout>;
const watchers = new Set<() => void>();
const setToast = (t: Toast) => {
  toastNow = t;
  watchers.forEach((w) => w());
};
export function toast(text: string, undoable = false) {
  clearTimeout(hide);
  setToast({ text, undoable, key: Date.now() });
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
        {t.undoable && (
          <button
            onClick={() => {
              void undo();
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
}: {
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, name]) => (
        <button
          key={v}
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
export function ColorPick({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (c: string | null) => void;
}) {
  return (
    <div className="row wrap" role="group" aria-label="Colour">
      {[null, ...COLORS].map((c) => (
        <button
          key={c ?? 'none'}
          type="button"
          aria-label={c ?? 'No colour'}
          aria-pressed={value === c}
          onClick={() => onChange(c)}
          style={{
            width: 28,
            height: 28,
            borderRadius: 99,
            background: c ?? 'transparent',
            border: `2px solid ${value === c ? 'var(--ink)' : (c ?? 'var(--line)')}`,
          }}
        />
      ))}
      <input
        type="color"
        aria-label="Custom colour"
        value={value ?? '#0f766e'}
        onChange={(e) => onChange(e.target.value)}
        style={{ width: 34, height: 28, padding: 0, border: 0, background: 'none' }}
      />
    </div>
  );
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
