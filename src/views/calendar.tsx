import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronLeft, ChevronRight, Plus, Repeat, SlidersHorizontal } from 'lucide-react';
import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { DayCount, Select } from '@/components/fields';
import { HabitIcon, PriorityMark } from '@/components/item-icon';
import { Peek, usePeek } from '@/components/peek';
import { useNewTaskPage } from '@/components/new-task-page';
import { TaskCard, useDraftTask } from '@/components/task-card';
import { QuickAdd, presetDay } from '@/components/quick-add';
import { saveDates } from '@/components/reach';
import { Meta, TaskMenu, Tick } from '@/components/task-bits';
import { useData } from '@/data';
import {
  atMinute,
  type Bar,
  type Block,
  colorOf,
  columns,
  hoursOf,
  SNAP,
  spread,
  stack,
  tint,
} from '@/lib/calendar';
import {
  addDays,
  dayKey,
  dayLabel,
  daysBetween,
  fromDay,
  fromLocal,
  isoWeek,
  moveToDay,
  startOfWeek,
  time,
  toLocal,
} from '@/lib/dates';
import { db } from '@/lib/db';
import { displayName } from '@/lib/list-icons';
import { habitDue } from '@/lib/recurrence';
import { onDay } from '@/lib/tasks';
import type { Habit, Task } from '@/lib/types';
import { at, Menu, Modal, type Point, Title, toast, useMedia } from '@/ui';

const VIEWS: [string, string][] = [
  ['day', 'Day'],
  ['three', '3 days'],
  ['week', 'Week'],
  ['custom', 'Custom'],
  ['month', 'Month'],
  ['agenda', 'Agenda'],
  ['year', 'Year'],
];
type Drag = {
  mode: 'new' | 'move' | 'start' | 'end';
  block?: Block;
  day: string;
  from: number;
  to: number;
  grab: number;
  moved: boolean;
  /** Held by a finger, which covers the times on the block itself. */
  touch: boolean;
};
/** A finger that rests this long takes hold; one that moves before that scrolls. */
const HOLD = 350;
/** Dragging this close to the upper or lower edge scrolls. */
const EDGE = 56;
/** How tall an hour is. On a phone twice as tall: there 15 minutes have to fit a line and a finger. */
const HOUR = 52;
const PHONE_HOUR = 104;

export function CalendarPage() {
  const d = useData();
  const { today, prefs, look } = d;
  const phone = useMedia('(max-width: 760px)');
  // A phone always opens on a single day; a computer on the view used last.
  const [view, setLocal] = useState(phone ? 'day' : prefs.calendar.view);
  const [day, setDay] = useState(today);
  const [peeked, peek] = usePeek();
  /** Which of a repeating task's days was opened. */
  const [spot, setSpot] = useState<string | null>(null);
  const [adding, setAdding] = useState<Partial<Task> | null>(null);
  const [opts, setOpts] = useState<Point | null>(null);
  const [menu, setMenu] = useState<{ task: Task; point: Point; key: string } | null>(null);
  const [hide, setHide] = useState<string[]>([]);
  useEffect(() => {
    document.title = 'Calendar · SmartDay';
  }, []);
  const setView = (v: string) => {
    setLocal(v);
    if (!phone) d.setPrefs({ calendar: { ...prefs.calendar, view: v } });
  };
  const month = `${day.slice(0, 7)}-01`;
  const [from, count] =
    view === 'day'
      ? [day, 1]
      : view === 'three'
        ? [day, 3]
        : view === 'custom'
          ? [day, prefs.calendar.days]
          : view === 'week'
            ? [startOfWeek(day, prefs.weekStart), 7]
            : view === 'agenda'
              ? [day, 30]
              : view === 'year'
                ? [`${day.slice(0, 4)}-01-01`, 366]
                : [startOfWeek(month, prefs.weekStart), 42];
  const to = addDays(from, count - 1);
  const step = (n: number) => {
    if (view === 'month') {
      const x = fromDay(month);
      x.setMonth(x.getMonth() + n);
      setDay(dayKey(x));
    } else if (view === 'year') setDay(`${Number(day.slice(0, 4)) + n}-${day.slice(5, 7)}-01`);
    else setDay(addDays(day, n * (view === 'agenda' ? 14 : count)));
  };
  const done =
    useLiveQuery(
      async () =>
        prefs.calendar.showDone
          ? (
              await db
                .rows('tasks')
                .where('due_at')
                .between(
                  new Date(`${addDays(from, -1)}T00:00Z`).toISOString(),
                  new Date(`${addDays(to, 2)}T00:00Z`).toISOString(),
                )
                .toArray()
            ).filter((t) => t.status === 2 && !t.deleted_at)
          : [],
      [from, to, prefs.calendar.showDone],
    ) ?? [];
  const extras = useExtras(from, to);
  const tasks = useMemo(
    () =>
      // One that was just closed or opened again may be in both for a moment.
      [...d.tasks.filter((t) => t.kind !== 'note'), ...done.filter((t) => !d.taskById.has(t.id))].filter(
        (t) => !hide.includes(t.list_id ?? 'inbox'),
      ),
    [d.tasks, done, hide],
  );
  const { draft, drawn, begin, end } = useDraftTask();
  const toPage = useNewTaskPage();
  const planned = useMemo(() => spread(tasks, from, to), [tasks, from, to]);
  /** With the new task that is being written. */
  const { blocks, bars } = useMemo(() => {
    if (!drawn) return planned;
    const own = spread([{ ...drawn, title: drawn.title || 'New task' }], from, to);
    return { blocks: [...planned.blocks, ...own.blocks], bars: [...planned.bars, ...own.bars] };
  }, [planned, drawn, from, to]);
  const days = Array.from({ length: count }, (_, i) => addDays(from, i));
  const title =
    view === 'year'
      ? day.slice(0, 4)
      : fromDay(view === 'month' ? month : day).toLocaleDateString(
          'en-GB',
          phone ? { month: 'short' } : { month: 'long', year: 'numeric' },
        );
  const open = (id: string | null, key?: string) => {
    end();
    setSpot(key ?? null);
    if (id !== peeked) peek(id);
  };
  const cardId = draft?.task.id ?? peeked;
  /** The day it was opened on, which for a repeating task can be a later one. */
  const onThat = cardId && spot?.startsWith(`${cardId}/`) ? spot.slice(cardId.length + 1) : undefined;
  const shown = [...blocks, ...bars].filter((b) => b.task.id === cardId);
  const chosen = (shown.find((b) => b.key === spot) ?? shown.find((b) => !b.ghost))?.key;
  /** The card beside a task. It stays there while the task's date is changed in it. */
  const [point, setPoint] = useState<Point>({ x: 0, y: 0 });
  const placed = useRef({ card: '', block: false });
  const press = useRef({ x: innerWidth / 2 - 200, y: 120 });
  useEffect(() => {
    const down = (e: globalThis.PointerEvent) => (press.current = { x: e.clientX, y: e.clientY });
    addEventListener('pointerdown', down, true);
    return () => removeEventListener('pointerdown', down, true);
  }, []);
  useLayoutEffect(() => {
    const was = placed.current;
    const now = cardId ? `${cardId} ${spot}` : '';
    if (was.card === now && (was.block || !chosen)) return;
    placed.current = { card: now, block: !!chosen };
    if (now) setPoint(besideBlock(chosen, press.current));
  }, [cardId, spot, chosen]);
  const act: Act = {
    open,
    onMenu: (b, point) => {
      // As it is stored, and as it is on that day.
      const task = tasks.find((t) => t.id === b.task.id);
      if (task) setMenu({ task: b.ghost ? onDay(task, dayIn(b)) : task, point, key: b.key });
    },
    onAdd: (preset) => {
      if (toPage) return toPage(preset);
      setSpot(null);
      begin(preset);
    },
    lit: menu?.key ?? chosen,
  };
  return (
    <>
      <header className="head">
        <Title
          kicker={
            phone
              ? undefined
              : prefs.weekNumbers && view === 'week'
                ? `Week ${isoWeek(addDays(from, 3))}`
                : 'Calendar'
          }
          title={title}
          mark={title.split(' ')[0]}
        />
        <Select
          label="View"
          value={view}
          // Several days next to each other do not fit on a phone.
          options={VIEWS.filter(([v]) => !phone || v !== 'custom' || v === view)}
          onChange={setView}
        />
        {view === 'custom' && (
          <DayCount
            label="Days shown"
            value={prefs.calendar.days}
            onChange={(days) => void d.setPrefs({ calendar: { ...prefs.calendar, days } })}
          />
        )}
        <button className="icon-btn" aria-label="Earlier" onClick={() => step(-1)}>
          <ChevronLeft size={19} />
        </button>
        <button className="btn small" onClick={() => setDay(today)}>
          Today
        </button>
        <button className="icon-btn" aria-label="Later" onClick={() => step(1)}>
          <ChevronRight size={19} />
        </button>
        <button className="icon-btn" aria-label="Calendar options" onClick={(e) => setOpts(at(e))}>
          <SlidersHorizontal size={18} />
        </button>
        {!phone && (
          <button className="btn main new-task" title="New task (N)" onClick={() => setAdding({})}>
            <Plus size={16} />
            <span>New task</span>
          </button>
        )}
      </header>
      {['day', 'three', 'week', 'custom'].includes(view) ? (
        <Grid days={days} blocks={blocks} bars={bars} extras={extras} {...act} />
      ) : view === 'month' ? (
        <Month days={days} month={month} blocks={blocks} bars={bars} {...act} />
      ) : view === 'year' ? (
        <Year
          year={day.slice(0, 4)}
          blocks={blocks}
          bars={bars}
          onPick={(x) => {
            setDay(x);
            setLocal('day');
          }}
        />
      ) : (
        <Agenda days={days} blocks={blocks} bars={bars} open={open} lit={act.lit} />
      )}
      {adding && (
        <Modal title="New task" onClose={() => setAdding(null)}>
          <QuickAdd
            autoFocus
            preset={adding}
            onAdded={(t) => {
              setAdding(null);
              peek(t.id, true);
              toast('Added', true);
            }}
            onOpen={(id) => {
              setAdding(null);
              peek(id);
            }}
          />
        </Modal>
      )}
      {menu && (
        <TaskMenu tasks={[menu.task]} point={menu.point} onClose={() => setMenu(null)} onOpen={open} />
      )}
      {opts && (
        <Menu
          point={opts}
          onClose={() => setOpts(null)}
          items={[
            ...(
              [
                ['showDone', 'done tasks'],
                ['showHabits', 'habits'],
                ['showFocus', 'focus sessions'],
              ] as const
            ).map(([k, name]) => ({
              label: `${prefs.calendar[k] ? 'Hide' : 'Show'} ${name}`,
              onPick: () => d.setPrefs({ calendar: { ...prefs.calendar, [k]: !prefs.calendar[k] } }),
            })),
            {
              label: prefs.calendar.from ? 'Show the whole day' : 'Show 06:00 to 23:00',
              onPick: () =>
                d.setPrefs({
                  calendar: {
                    ...prefs.calendar,
                    from: prefs.calendar.from ? 0 : 6,
                    to: prefs.calendar.from ? 24 : 23,
                  },
                }),
            },
            'line',
            ...[{ id: 'inbox', name: 'Inbox' }, ...look.lists.values()].map((l) => ({
              label: displayName(l.name),
              on: !hide.includes(l.id),
              hint: hide.includes(l.id) ? 'hidden' : '',
              onPick: () => setHide(hide.includes(l.id) ? hide.filter((x) => x !== l.id) : [...hide, l.id]),
            })),
          ]}
        />
      )}
      {phone ? (
        <Peek day={onThat} onOpen={open} />
      ) : (
        cardId && (
          <TaskCard
            id={cardId}
            day={onThat}
            draft={draft}
            point={point}
            onClose={() => open(null)}
            onOpen={open}
          />
        )
      )}
    </>
  );
}
/** The width of the task card, as in the styles. */
const CARD = 480;
/** Next to a task's block, or, when the block is as wide as the page, under it where it was clicked. */
function besideBlock(key: string | undefined, press: { x: number; y: number }): Point {
  const parts = key ? [...document.querySelectorAll(`[data-key="${CSS.escape(key)}"]`)] : [];
  const holds = (r: DOMRect) =>
    press.x >= r.left && press.x <= r.right && press.y >= r.top && press.y <= r.bottom;
  const el = parts.find((x) => holds(x.getBoundingClientRect())) ?? parts[0];
  if (!el) return { x: press.x + 12, y: press.y - 20, flip: press.x - 12 };
  el.scrollIntoView({ block: 'nearest' });
  const r = el.getBoundingClientRect();
  if (innerWidth - r.right > CARD + 20 || r.left > CARD + 20)
    return { x: r.right + 8, y: r.top, flip: r.left - 8 };
  return { x: Math.max(r.left, (holds(r) ? press.x : 0) - CARD / 2), y: r.bottom + 8, above: r.top - 8 };
}
type Extra = {
  key: string;
  day: string;
  from: number;
  to: number;
  title: string;
  color: string;
  habit?: Habit;
};
function useExtras(from: string, to: string): Extra[] {
  const { prefs } = useData();
  const { showHabits, showFocus } = prefs.calendar;
  return (
    useLiveQuery(async () => {
      const out: Extra[] = [];
      if (showFocus)
        for (const s of await db
          .rows('focus_sessions')
          .where('start_at')
          .between(fromDay(from).toISOString(), fromDay(addDays(to, 1)).toISOString())
          .toArray())
          if (!s.deleted_at) {
            const a = new Date(s.start_at);
            const m = a.getHours() * 60 + a.getMinutes();
            out.push({
              key: s.id,
              day: dayKey(a),
              from: m,
              to: Math.min(1440, m + Math.max(15, (Date.parse(s.end_at) - Date.parse(s.start_at)) / 60000)),
              title: `Focus${s.title ? `: ${s.title}` : ''}`,
              color: 'var(--sun)',
            });
          }
      if (showHabits)
        for (const h of await db.rows('habits').toArray())
          if (!h.deleted_at && !h.archived_at)
            for (const r of h.reminders)
              for (let x = from; x <= to; x = addDays(x, 1))
                if (habitDue(h.repeat_rule, h.start_date, x)) {
                  const [hh, mm] = r.split(':').map(Number);
                  const m = hh! * 60 + mm!;
                  out.push({
                    key: `${h.id}${x}${r}`,
                    day: x,
                    from: m,
                    to: m + 20,
                    title: h.name,
                    habit: h,
                    color: h.color ?? 'var(--brand)',
                  });
                }
      return out;
    }, [from, to, showHabits, showFocus]) ?? []
  );
}
type Act = {
  open: (id: string, key: string) => void;
  onMenu: (b: Block | Bar, p: Point) => void;
  onAdd: (p: Partial<Task>) => void;
  /** The key of the block whose task is open. */
  lit: string | undefined;
};

/** The day a block or a bar is on; one that is longer begins there. */
const dayIn = (b: Block | Bar) => ('day' in b ? b.day : b.from);
/** Enter on the task itself, not on what is in it. */
const opens = (e: KeyboardEvent) => e.key === 'Enter' && e.target === e.currentTarget;
/** Closes a task where it stands, on the day it stands on. Pressing it neither opens nor drags the task. */
const Closer = ({ b }: { b: Block | Bar }) => (
  <span className="closer" onPointerDown={(e) => e.stopPropagation()}>
    <Tick task={b.ghost ? onDay(b.task, dayIn(b)) : b.task} />
  </span>
);
/** Puts what was dropped on a day there. */
function dropOn(day: string, key: string, all: (Block | Bar)[]) {
  const b = all.find((x) => x.key === key);
  if (!b || dayIn(b) === day) return;
  const task = onDay(b.task, dayIn(b));
  void saveDates([task], moveToDay(task, day), 'Moved');
}
function BarStrip({
  days,
  bars,
  open,
  onMenu,
  lit,
  max = 99,
  onMore,
}: { days: string[]; bars: (Bar & { time?: string })[]; max?: number; onMore?: (day: string) => void } & Omit<
  Act,
  'onAdd'
>) {
  const { look } = useData();
  const first = days[0]!;
  const last = days.at(-1)!;
  const mine = bars.filter((b) => b.from <= last && b.to >= first);
  const rows = stack(mine);
  const shown = mine.filter((b) => rows.get(b.key)! < max);
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
        gridAutoRows: 23,
        gap: '2px 0',
      }}
    >
      {shown.map((b) => {
        const a = b.from < first ? first : b.from;
        const z = b.to > last ? last : b.to;
        return (
          <div
            key={b.key}
            role="button"
            tabIndex={0}
            className="cal-bar"
            data-task={b.task.id}
            data-key={b.key}
            draggable
            onKeyDown={(e) => opens(e) && open(b.task.id, b.key)}
            onDragStart={(e) => e.dataTransfer.setData('text/task', b.key)}
            onClick={(e) => {
              e.stopPropagation();
              open(b.task.id, b.key);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              onMenu(b, { x: e.clientX, y: e.clientY });
            }}
            title={b.time ? `${b.task.title}, ${hoursOf(b.task)}` : b.task.title}
            style={{
              ...tint(b.task, look.lists, b.key === lit),
              gridColumn: `${daysBetween(first, a) + 1} / span ${daysBetween(a, z) + 1}`,
              gridRow: rows.get(b.key)! + 1,
              borderRadius: 'var(--r-block)',
              margin: '0 2px',
              padding: '0 6px 0 4px',
              fontSize: '.78rem',
              textAlign: 'left',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              opacity: (b.task.status || b.ghost) && b.key !== lit ? 0.6 : 1,
              textDecoration: b.task.status ? 'line-through' : undefined,
            }}
          >
            <Closer b={b} />
            <PriorityMark task={b.task} />
            {b.time && <span className="at">{b.time} </span>}
            <span>{b.task.title}</span>
          </div>
        );
      })}
      {onMore &&
        days.map((day, i) => {
          const n = mine.filter((b) => rows.get(b.key)! >= max && b.from <= day && b.to >= day).length;
          return (
            n > 0 && (
              <button
                key={day}
                className="muted small"
                style={{ gridColumn: i + 1, gridRow: max + 1 }}
                onClick={() => onMore(day)}
              >
                +{n}
              </button>
            )
          );
        })}
    </div>
  );
}
/** As tall as a task is long. A short one has room for one line, in smaller letters where it must. */
function sizeOf(minutes: number, hour: number): CSSProperties {
  const height = Math.max(11, (minutes / 60) * hour - 2);
  return height < 22
    ? { height, padding: '0 6px', lineHeight: `${height}px`, fontSize: height < 16 ? '.66rem' : '.8rem' }
    : { height, padding: '2px 6px', fontSize: '.8rem' };
}
/** How many lines of its title a block has room for above its hours. One that has none for both has them side by side. */
const linesOf = (height: number) => Math.floor((height - 2 - 16) / 18);
function Grid({
  days,
  blocks,
  bars,
  extras,
  open,
  onMenu,
  onAdd,
  lit,
}: { days: string[]; blocks: Block[]; bars: Bar[]; extras: Extra[] } & Act) {
  const { today, now, prefs, look } = useData();
  const { from: h0, to: h1 } = prefs.calendar;
  const usual = useMedia('(max-width: 760px)') ? PHONE_HOUR : HOUR;
  /** What the wheel was last turned to, if ever. */
  const [zoom, setZoom] = useState(() => Number(localStorage.getItem('sd-hour')));
  const hour = zoom || usual;
  const [drag, setDrag] = useState<Drag | null>(null);
  const [all, setAll] = useState(false);
  /** The key of the task a finger marked. It has grips to change its times with. */
  const [marked, setMarked] = useState<string>();
  const pick = blocks.find((b) => b.key === marked);
  const box = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const live = useRef<Drag | null>(null);
  const from = useRef({ clientX: 0, clientY: 0 });
  /** Not every browser says so on the click itself. */
  const touch = useRef(false);
  const holding = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** A finger took hold of something. Its lifting is no tap, even when nothing moved. */
  const took = useRef(false);
  /** The pointer left where it was pressed. A closed task does not follow it. */
  const strayed = useRef(false);
  /** Where the finger is, for scrolling while it rests near an edge. */
  const finger = useRef({ clientX: 0, clientY: 0 });
  useEffect(() => {
    const el = grid.current!;
    // The browser only leaves the scrolling to us when a listener that was there from the start says so.
    const keep = (e: TouchEvent) => took.current && e.cancelable && e.preventDefault();
    el.addEventListener('touchmove', keep, { passive: false });
    el.addEventListener('touchend', keep, { passive: false });
    return () => {
      clearTimeout(holding.current);
      el.removeEventListener('touchmove', keep);
      el.removeEventListener('touchend', keep);
    };
  }, []);
  useEffect(() => {
    box.current?.scrollTo({ top: Math.max(0, (new Date().getHours() - h0) * hour - 2 * HOUR) });
  }, []);
  useEffect(() => {
    const el = box.current!;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom((x) => {
        const n = Math.max(30, Math.min(140, (x || usual) - Math.sign(e.deltaY) * 6));
        localStorage.setItem('sd-hour', String(n));
        return n;
      });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [usual]);
  const put = (x: Drag | null) => {
    live.current = x;
    setDrag(x);
  };
  const spot = (e: { clientX: number; clientY: number }) => {
    const r = grid.current!.getBoundingClientRect();
    return {
      day: days[
        Math.max(0, Math.min(days.length - 1, Math.floor(((e.clientX - r.left) / r.width) * days.length)))
      ]!,
      m: Math.max(h0 * 60, Math.min(h1 * 60, h0 * 60 + ((e.clientY - r.top) / hour) * 60)),
    };
  };
  const snap = (m: number) => Math.round(m / SNAP) * SNAP;
  /** Phones hand a touch beside a block to the block. */
  const beside = (block: Element) => from.current.clientX > block.getBoundingClientRect().right + 2;
  const down = (e: PointerEvent, block?: Block, mode: Drag['mode'] = 'move', grip = false) => {
    // A second finger is for something else.
    if (!e.isPrimary) return letGo();
    touch.current = e.pointerType === 'touch';
    took.current = false;
    strayed.current = false;
    from.current = { clientX: e.clientX, clientY: e.clientY };
    // Also for a block that stays put: the time under it is not for a new task.
    e.stopPropagation();
    clearTimeout(holding.current);
    const own = block && touch.current && !grip && beside(e.currentTarget) ? undefined : block;
    // A closed task stays where it is, but its ends can still be dragged. A finger marks it first, for its grips.
    if (e.button || (own?.task.status && mode === 'move' && !touch.current)) return;
    const { pointerId } = e;
    if (!touch.current) {
      e.preventDefault();
      take(pointerId, own, mode);
      return;
    }
    finger.current = from.current;
    // A grip is there to be dragged, so it needs no hold.
    if (grip) {
      took.current = true;
      take(pointerId, own, mode);
      return;
    }
    holding.current = setTimeout(() => {
      took.current = true;
      navigator.vibrate?.(10);
      take(pointerId, own, mode);
    }, HOLD);
  };
  const letGo = () => {
    clearTimeout(holding.current);
    put(null);
  };
  /** Takes hold of a block, or of free time for a new task. */
  const take = (pointer: number, block: Block | undefined, mode: Drag['mode']) => {
    grid.current!.setPointerCapture(pointer);
    if (block?.key !== marked) setMarked(undefined);
    const s = spot(from.current);
    const start = Math.floor(s.m / SNAP) * SNAP;
    put({
      ...(block
        ? {
            mode,
            block,
            day: block.day,
            from: block.from,
            to: block.to,
            grab: s.m - (mode === 'end' ? block.to : block.from),
          }
        : { mode: 'new', day: s.day, from: start, to: start + 30, grab: 0 }),
      ...{ moved: false, touch: touch.current },
    });
  };
  const move = (e: PointerEvent) => {
    const far = Math.hypot(e.clientX - from.current.clientX, e.clientY - from.current.clientY);
    if (far >= 5) strayed.current = true;
    // It scrolls, or swipes.
    if (touch.current && far > 8 && !took.current) clearTimeout(holding.current);
    finger.current = { clientX: e.clientX, clientY: e.clientY };
    // A hand that shakes a little still clicks.
    if (live.current?.moved || far >= 5) follow(finger.current);
  };
  const follow = (at: { clientX: number; clientY: number }) => {
    const g = live.current;
    if (!g) return;
    const s = spot(at);
    if (g.mode === 'move') {
      if (g.block!.task.status) return;
      const f = Math.max(0, Math.min(1440 - (g.to - g.from), snap(s.m - g.grab)));
      if (f !== g.from || s.day !== g.day)
        put({ ...g, day: s.day, from: f, to: f + g.to - g.from, moved: true });
    } else if (g.mode === 'start') {
      const f = Math.max(0, Math.min(g.to - SNAP, snap(s.m - g.grab)));
      if (f !== g.from) put({ ...g, from: f, moved: true });
    } else {
      const t = Math.max(g.from + SNAP, snap(s.m - g.grab));
      if (t !== g.to) put({ ...g, to: t, moved: true });
    }
  };
  const byFinger = !!drag?.touch;
  useEffect(() => {
    if (!byFinger) return;
    const el = box.current!;
    let frame = requestAnimationFrame(function run() {
      const { top, bottom } = el.getBoundingClientRect();
      const y = finger.current.clientY;
      const past = Math.min(0, y - top - EDGE) || Math.max(0, y - bottom + EDGE);
      const was = el.scrollTop;
      if (past && live.current?.moved) el.scrollTop += Math.sign(past) * Math.ceil(Math.abs(past) / 6);
      if (el.scrollTop !== was) follow(finger.current);
      frame = requestAnimationFrame(run);
    });
    return () => cancelAnimationFrame(frame);
  }, [byFinger]);
  /** A tap on free time. While a task is marked, it only ends that. */
  const tap = () => {
    if (pick) return setMarked(undefined);
    const s = spot(from.current);
    const m = Math.floor(s.m / 30) * 30;
    onAdd({
      all_day: false,
      start_at: atMinute(s.day, m).toISOString(),
      due_at: atMinute(s.day, m + 30).toISOString(),
    });
  };
  const up = () => {
    const g = live.current;
    letGo();
    if (!g) return;
    if (g.mode === 'new') {
      onAdd({
        all_day: false,
        start_at: atMinute(g.day, g.from).toISOString(),
        due_at: atMinute(g.day, g.to).toISOString(),
      });
      return;
    }
    const t = g.block!.task;
    if (!g.moved) {
      if (!g.touch) open(t.id, g.block!.key);
      // Held and let go, it is marked. Once more: what a right click does on a computer.
      else if (g.block!.key !== marked) setMarked(g.block!.key);
      else if (g.mode === 'move' && !strayed.current)
        onMenu(g.block!, { x: from.current.clientX, y: from.current.clientY });
      return;
    }
    if (g.block!.key === marked) setMarked(`${t.id}/${g.day}`);
    // Moved, it lasts as long as it did: also when that is too short to be drawn so.
    const lasts = (Date.parse(t.due_at!) - Date.parse(t.start_at!)) / 60_000;
    const patch = {
      start_at: fromLocal(atMinute(g.day, g.from), t),
      due_at: fromLocal(atMinute(g.day, g.mode === 'move' ? g.from + lasts : g.to), t),
    };
    void saveDates([onDay(t, g.block!.day)], patch, g.mode === 'move' ? 'Moved' : 'Length changed');
  };
  const n = new Date(now);
  const nowM = n.getHours() * 60 + n.getMinutes();
  const top = (m: number) => ((m - h0 * 60) / 60) * hour;
  /** A task stays where it is while it is only pressed: that may be a click. */
  const held = drag?.moved ? drag.block : undefined;
  /** Where the marked task is drawn right now. */
  const shown = pick && held?.key === pick.key ? drag! : pick;
  const timed = drag && (drag.mode === 'new' || drag.mode === 'end' ? drag.to : drag.from);
  return (
    <div className="sheet" style={{ display: 'flex', flexDirection: 'column' }}>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '48px minmax(0, 1fr)',
          borderBottom: '1px solid var(--line)',
          paddingRight: 8,
          paddingBottom: 4,
          overflow: 'hidden',
          flex: 'none',
        }}
      >
        <button className="muted small" style={{ alignSelf: 'end' }} onClick={() => setAll(!all)}>
          {all ? 'less' : 'all day'}
        </button>
        <div>
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
            {days.map((day) => (
              <button
                key={day}
                onClick={() => onAdd(presetDay(day))}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => dropOn(day, e.dataTransfer.getData('text/task'), bars)}
                style={{ padding: 6, fontWeight: 700 }}
              >
                {fromDay(day).toLocaleDateString('en-GB', { weekday: 'short' })}{' '}
                <span className={day === today ? 'today-no' : undefined}>{Number(day.slice(8))}</span>
              </button>
            ))}
          </div>
          <div style={{ maxHeight: '30vh', overflowY: 'auto' }}>
            <BarStrip
              days={days}
              bars={bars}
              open={open}
              onMenu={onMenu}
              lit={lit}
              max={all ? 99 : 4}
              onMore={() => setAll(true)}
            />
          </div>
        </div>
      </div>
      <div ref={box} style={{ flex: 1, overflowY: 'auto', paddingBottom: 90 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '48px minmax(0, 1fr)', paddingRight: 8 }}>
          <div style={{ position: 'relative' }}>
            {drag?.touch && (
              <b className="held-at" style={{ top: top(timed!) }}>
                {time(atMinute(drag.day, timed!))}
              </b>
            )}
            {Array.from({ length: h1 - h0 }, (_, i) => (
              <div
                key={i}
                className="muted"
                style={{
                  height: hour,
                  fontSize: '.7rem',
                  textAlign: 'right',
                  paddingRight: 8,
                  translate: '0 -7px',
                }}
              >
                {i > 0 && `${String(h0 + i).padStart(2, '0')}:00`}
              </div>
            ))}
          </div>
          <div
            ref={grid}
            data-grid
            onPointerDown={(e) => down(e)}
            onPointerMove={move}
            onPointerUp={up}
            className="time-grid"
            onPointerCancel={letGo}
            onClick={() => touch.current && !took.current && tap()}
            onContextMenu={(e) => touch.current && e.preventDefault()}
            style={{
              position: 'relative',
              height: (h1 - h0) * hour,
              display: 'grid',
              gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
              backgroundImage: `repeating-linear-gradient(to bottom, var(--line) 0 1px, transparent 1px ${hour}px)`,
            }}
          >
            {days.map((day) => {
              const all = blocks.filter((b) => b.day === day);
              const mine = all.filter((b) => b.key !== held?.key);
              const place = columns(mine);
              const across = (key: string) => {
                const c = place.get(key) ?? { col: 0, of: 1 };
                return {
                  left: `calc((100% - var(--room)) * ${c.col / c.of} + 2px)`,
                  width: `calc((100% - var(--room)) / ${c.of} - 3px)`,
                };
              };
              return (
                <div
                  key={day}
                  style={{
                    position: 'relative',
                    borderLeft: '1px solid var(--line)',
                  }}
                >
                  {extras
                    .filter((x) => x.day === day)
                    .map((x) => (
                      <div
                        key={x.key}
                        title={x.title}
                        style={{
                          position: 'absolute',
                          right: 0,
                          width: '30%',
                          top: top(x.from),
                          height: ((x.to - x.from) / 60) * hour,
                          border: `1.5px dashed ${x.color}`,
                          borderRadius: 'var(--r-block)',
                          fontSize: '.7rem',
                          padding: 2,
                          overflow: 'hidden',
                          pointerEvents: 'none',
                        }}
                      >
                        {x.habit && <HabitIcon habit={x.habit} size={11} />} {x.title}
                      </div>
                    ))}
                  {/* What a finger holds has to stay on the page, or the browser forgets the finger. */}
                  {(held && drag?.touch ? all : mine).map((b) => {
                    const on = [lit, drag?.block?.key, pick?.key].includes(b.key);
                    const size = sizeOf(b.to - b.from, hour);
                    const lines = linesOf(size.height as number);
                    const hours = hoursOf(b.task);
                    return (
                      <div
                        key={b.key}
                        role="button"
                        tabIndex={0}
                        className={`cal-block${lines > 0 ? '' : ' one-line'}`}
                        aria-label={`${b.task.title}, ${hours}`}
                        title={`${b.task.title}, ${hours}`}
                        data-task={b.task.id}
                        data-key={b.key}
                        onKeyDown={(e) => opens(e) && open(b.task.id, b.key)}
                        onPointerDown={(e) => down(e, b)}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (took.current) return;
                          if (touch.current && beside(e.currentTarget)) tap();
                          else if (touch.current || b.task.status) {
                            setMarked(undefined);
                            open(b.task.id, b.key);
                          }
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          // A finger that rests on it holds it. The menu comes when it is let go.
                          if (touch.current) return;
                          put(null);
                          onMenu(b, { x: e.clientX, y: e.clientY });
                        }}
                        style={{
                          ...tint(b.task, look.lists, on),
                          ...(b.key === drag?.block?.key &&
                            drag.touch && { boxShadow: 'var(--shadow)', zIndex: 2 }),
                          position: 'absolute',
                          ...across(b.key),
                          top: top(b.from),
                          ...size,
                          borderRadius: 'var(--r-block)',
                          overflow: 'hidden',
                          cursor: 'pointer',
                          opacity: b.key === held?.key ? 0 : (b.ghost || b.task.status) && !on ? 0.55 : 1,
                        }}
                      >
                        <Closer b={b} />
                        <b
                          style={{
                            fontWeight: 600,
                            textDecoration: b.task.status ? 'line-through' : undefined,
                            WebkitLineClamp: Math.max(1, lines),
                          }}
                        >
                          <PriorityMark task={b.task} />
                          {b.task.repeat_rule && <Repeat size={11} />} {b.task.title}
                        </b>
                        <span className="at">
                          {hours.slice(0, 5)}
                          <span className="until">{hours.slice(5)}</span>
                        </span>
                        {b !== pick && (
                          <>
                            <span className="end up" onPointerDown={(e) => down(e, b, 'start')} />
                            <span className="end" onPointerDown={(e) => down(e, b, 'end')} />
                          </>
                        )}
                      </div>
                    );
                  })}
                  {drag?.day === day && (drag.mode === 'new' || held) && (
                    <div
                      style={{
                        position: 'absolute',
                        // A new task beside others leaves them in view.
                        left:
                          drag.mode === 'new' && mine.some((b) => b.from < drag.to && b.to > drag.from)
                            ? '50%'
                            : 2,
                        right: 2,
                        top: top(drag.from),
                        ...sizeOf(drag.to - drag.from, hour),
                        // Green is for a new task; one that is moved keeps its own colours.
                        ...(held
                          ? { ...tint(held.task, look.lists, true), boxShadow: 'var(--shadow)' }
                          : { background: 'var(--brand)', color: 'var(--brand-ink)' }),
                        borderRadius: 'var(--r-block)',
                        opacity: 0.9,
                        overflow: 'hidden',
                        ...(drag.to - drag.from < 45 && { whiteSpace: 'nowrap' as const }),
                        zIndex: 3,
                      }}
                    >
                      {time(atMinute(day, drag.from))}–{time(atMinute(day, drag.to))}
                      {held && ` ${held.task.title}`}
                    </div>
                  )}
                  {pick && shown?.day === day && (
                    <div
                      className="marked"
                      style={{
                        ...(shown === pick ? across(pick.key) : { left: 2, right: 2 }),
                        top: top(shown.from),
                        height: sizeOf(shown.to - shown.from, hour).height,
                      }}
                    >
                      <span className="grip up" onPointerDown={(e) => down(e, pick, 'start', true)} />
                      <span className="grip" onPointerDown={(e) => down(e, pick, 'end', true)} />
                    </div>
                  )}
                  {day === today && nowM >= h0 * 60 && nowM <= h1 * 60 && (
                    <div
                      style={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        top: top(nowM),
                        borderTop: '2px solid var(--late)',
                        zIndex: 2,
                        pointerEvents: 'none',
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
function Month({
  days,
  month,
  blocks,
  bars,
  open,
  onMenu,
  onAdd,
  lit,
}: { days: string[]; month: string; blocks: Block[]; bars: Bar[] } & Act) {
  const { today, prefs, look } = useData();
  const [more, setMore] = useState<string | null>(null);
  const all: (Bar & { time?: string })[] = [
    ...bars,
    ...blocks.map((b) => ({
      key: b.key,
      task: b.task,
      time: time(toLocal(b.task.start_at!, b.task)),
      from: b.day,
      to: b.day,
      ghost: b.ghost,
    })),
  ];
  return (
    <div
      className="sheet month"
      // A week has room for the day's number, three tasks and "+n"; what stands out lies under the next week.
      style={{ display: 'grid', gridTemplateRows: 'auto repeat(6, minmax(128px, 1fr))' }}
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)' }}>
        {days.slice(0, 7).map((d) => (
          <span key={d} className="muted small" style={{ textAlign: 'center', padding: '8px 0' }}>
            {fromDay(d).toLocaleDateString('en-GB', { weekday: 'short' })}
          </span>
        ))}
      </div>
      {Array.from({ length: 6 }, (_, w) => days.slice(w * 7, w * 7 + 7)).map((week) => (
        <div key={week[0]} style={{ position: 'relative', borderTop: '1px solid var(--line)' }}>
          <div
            style={{ position: 'absolute', inset: 0, display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)' }}
          >
            {week.map((day) => (
              <div
                key={day}
                data-day={day}
                onClick={() => onAdd(presetDay(day))}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => dropOn(day, e.dataTransfer.getData('text/task'), [...bars, ...blocks])}
                style={{
                  borderLeft: day === week[0] ? undefined : '1px solid var(--line)',
                  padding: '3px 8px',
                  color: day.slice(0, 7) !== month.slice(0, 7) ? 'var(--faint)' : undefined,
                  fontWeight: 500,
                }}
              >
                <span className={day === today ? 'today-no' : undefined}>{Number(day.slice(8))}</span>
                {prefs.weekNumbers && day === week[0] && (
                  <span className="muted" style={{ fontSize: '.66rem', fontWeight: 400 }}>
                    {' '}
                    w{isoWeek(addDays(day, 3))}
                  </span>
                )}
              </div>
            ))}
          </div>
          <div style={{ position: 'relative', paddingTop: 26, pointerEvents: 'none' }}>
            <div style={{ pointerEvents: 'none' }} className="bars">
              <BarStrip
                days={week}
                bars={all}
                open={open}
                onMenu={onMenu}
                lit={lit}
                max={3}
                onMore={setMore}
              />
            </div>
          </div>
        </div>
      ))}
      {more && (
        <Modal title={dayLabel(more, today)} onClose={() => setMore(null)}>
          {all
            .filter((b) => b.from <= more && b.to >= more)
            .map((b) => (
              <button
                key={b.key}
                className="item"
                onClick={() => {
                  setMore(null);
                  open(b.task.id, b.key);
                }}
              >
                <span className="swatch" style={{ background: colorOf(b.task, look.lists) }} />
                <span>
                  <PriorityMark task={b.task} />
                  {b.time && <span className="muted">{hoursOf(b.task)} </span>}
                  {b.task.title}
                </span>
              </button>
            ))}
        </Modal>
      )}
    </div>
  );
}
function Agenda({
  days,
  blocks,
  bars,
  open,
  lit,
}: { days: string[]; blocks: Block[]; bars: Bar[] } & Pick<Act, 'open' | 'lit'>) {
  const { today } = useData();
  return (
    <div className="scroll">
      {days.map((day) => {
        const rows = [
          ...bars.filter((b) => b.from <= day && b.to >= day),
          ...blocks.filter((b) => b.day === day).sort((a, b) => a.from - b.from),
        ];
        return (
          (rows.length > 0 || day === today) && (
            <section key={day} className="group">
              <header>
                {dayLabel(day, today)}{' '}
                <span className="muted small">
                  {fromDay(day).toLocaleDateString('en-GB', {
                    weekday: 'short',
                    day: 'numeric',
                    month: 'short',
                  })}
                </span>
              </header>
              {rows.map((b) => (
                <div
                  key={b.key}
                  className={`task${b.task.status ? ' done' : ''}${b.key === lit ? ' open' : ''}`}
                  data-task={b.task.id}
                  data-key={b.key}
                  style={{ opacity: b.ghost && b.key !== lit ? 0.65 : 1 }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && open(b.task.id, b.key)}
                  onClick={() => open(b.task.id, b.key)}
                >
                  {!b.ghost && <Tick task={b.task} />}
                  <div className="grow">
                    <div className="t">{b.task.title}</div>
                    <Meta task={b.task} />
                  </div>
                </div>
              ))}
              {!rows.length && <p className="muted small">Nothing planned.</p>}
            </section>
          )
        );
      })}
    </div>
  );
}
function Year({
  year,
  blocks,
  bars,
  onPick,
}: {
  year: string;
  blocks: Block[];
  bars: Bar[];
  onPick: (day: string) => void;
}) {
  const { today, prefs } = useData();
  const load = new Map<string, number>();
  const bump = (d: string) => load.set(d, (load.get(d) ?? 0) + 1);
  blocks.forEach((b) => bump(b.day));
  bars.forEach((b) => {
    for (let d = b.from; d <= b.to && d.startsWith(year); d = addDays(d, 1)) bump(d);
  });
  return (
    <div
      className="scroll"
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
        gap: 22,
        alignContent: 'start',
      }}
    >
      {Array.from({ length: 12 }, (_, m) => `${year}-${String(m + 1).padStart(2, '0')}-01`).map((first) => {
        const start = startOfWeek(first, prefs.weekStart);
        return (
          <section key={first}>
            <h3 style={{ marginBottom: 6 }}>
              {fromDay(first).toLocaleDateString('en-GB', { month: 'long' })}
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2 }}>
              {Array.from({ length: 42 }, (_, i) => addDays(start, i)).map((day) =>
                day.slice(0, 7) !== first.slice(0, 7) ? (
                  <span key={day} />
                ) : (
                  <button
                    key={day}
                    aria-label={`${day}, ${load.get(day) ?? 0} tasks`}
                    onClick={() => onPick(day)}
                    style={{
                      aspectRatio: '1',
                      borderRadius: 7,
                      fontSize: '.72rem',
                      background: `color-mix(in srgb, var(--brand) ${Math.min(70, (load.get(day) ?? 0) * 14)}%, transparent)`,
                      outline: day === today ? '2px solid var(--sun)' : undefined,
                    }}
                  >
                    {Number(day.slice(8))}
                  </button>
                ),
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
