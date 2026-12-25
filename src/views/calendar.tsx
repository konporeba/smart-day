import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronLeft, ChevronRight, Repeat, SlidersHorizontal } from 'lucide-react';
import { type PointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Peek, usePeek } from '@/components/peek';
import { QuickAdd, presetDay } from '@/components/quick-add';
import { Meta, pColor, TaskMenu, Tick } from '@/components/task-bits';
import { useData } from '@/data';
import { atMinute, type Bar, type Block, columns, spread, stack } from '@/lib/calendar';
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
import { habitDue } from '@/lib/recurrence';
import { update } from '@/lib/store';
import type { Task } from '@/lib/types';
import { at, Menu, Modal, type Point, toast, useMedia } from '@/ui';

const VIEWS: [string, string][] = [
  ['day', 'Day'],
  ['three', '3 days'],
  ['week', 'Week'],
  ['month', 'Month'],
  ['agenda', 'Agenda'],
  ['year', 'Year'],
];
const SNAP = 15;
type Drag = {
  mode: 'new' | 'move' | 'end';
  block?: Block;
  day: string;
  from: number;
  to: number;
  grab: number;
  moved: boolean;
};

export function CalendarPage() {
  const d = useData();
  const { today, prefs, look } = d;
  const phone = useMedia('(max-width: 760px)');
  const [view, setLocal] = useState(phone ? 'three' : prefs.calendar.view);
  const [day, setDay] = useState(today);
  const [, open] = usePeek();
  const [adding, setAdding] = useState<Partial<Task> | null>(null);
  const [opts, setOpts] = useState<Point | null>(null);
  const [menu, setMenu] = useState<{ task: Task; point: Point } | null>(null);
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
      [...d.tasks.filter((t) => t.kind !== 'note'), ...done].filter(
        (t) => !hide.includes(t.list_id ?? 'inbox'),
      ),
    [d.tasks, done, hide],
  );
  const { blocks, bars } = useMemo(() => spread(tasks, from, to), [tasks, from, to]);
  const days = Array.from({ length: count }, (_, i) => addDays(from, i));
  const title =
    view === 'year'
      ? day.slice(0, 4)
      : fromDay(view === 'month' ? month : day).toLocaleDateString('en-GB', {
          month: 'long',
          year: 'numeric',
        });
  const act = { open, onMenu: (task: Task, point: Point) => setMenu({ task, point }), onAdd: setAdding };
  return (
    <>
      <header className="head">
        <h1>
          <span className={view === 'year' ? '' : 'only-wide'}>{title}</span>
          {view !== 'year' && (
            <span className="only-phone">
              {fromDay(view === 'month' ? month : day).toLocaleDateString('en-GB', { month: 'short' })}
            </span>
          )}
          {prefs.weekNumbers && view === 'week' && (
            <span className="muted small only-wide"> week {isoWeek(addDays(from, 3))}</span>
          )}
        </h1>
        <select
          className="field"
          style={{ width: 'auto' }}
          aria-label="View"
          value={view}
          onChange={(e) => setView(e.target.value)}
        >
          {VIEWS.map(([v, name]) => (
            <option key={v} value={v}>
              {name}
            </option>
          ))}
        </select>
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
      </header>
      {['day', 'three', 'week'].includes(view) ? (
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
        <Agenda days={days} blocks={blocks} bars={bars} open={open} />
      )}
      {adding && (
        <Modal title="New task" onClose={() => setAdding(null)}>
          <QuickAdd
            autoFocus
            preset={adding}
            onAdded={() => {
              setAdding(null);
              toast('Added', true);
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
              label: l.name,
              on: !hide.includes(l.id),
              hint: hide.includes(l.id) ? 'hidden' : '',
              onPick: () => setHide(hide.includes(l.id) ? hide.filter((x) => x !== l.id) : [...hide, l.id]),
            })),
          ]}
        />
      )}
      <Peek />
    </>
  );
}
type Extra = { key: string; day: string; from: number; to: number; title: string; color: string };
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
                    title: `${h.icon ?? ''} ${h.name}`,
                    color: h.color ?? 'var(--brand)',
                  });
                }
      return out;
    }, [from, to, showHabits, showFocus]) ?? []
  );
}
type Act = {
  open: (id: string) => void;
  onMenu: (t: Task, p: Point) => void;
  onAdd: (p: Partial<Task>) => void;
};
const tint = (t: Task, lists: Map<string, { color: string | null }>) => ({
  background: `color-mix(in srgb, ${lists.get(t.list_id ?? '')?.color ?? 'var(--brand)'} 26%, var(--card))`,
  borderLeft: `4px solid ${pColor(t.priority)}`,
});

function BarStrip({
  days,
  bars,
  open,
  onMenu,
  max = 99,
  onMore,
}: { days: string[]; bars: Bar[]; max?: number; onMore?: (day: string) => void } & Pick<
  Act,
  'open' | 'onMenu'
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
          <button
            key={b.key}
            draggable={!b.ghost}
            onDragStart={(e) => e.dataTransfer.setData('text/task', b.task.id)}
            onClick={(e) => {
              e.stopPropagation();
              open(b.task.id);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              onMenu(b.task, { x: e.clientX, y: e.clientY });
            }}
            title={b.task.title}
            style={{
              ...tint(b.task, look.lists),
              gridColumn: `${daysBetween(first, a) + 1} / span ${daysBetween(a, z) + 1}`,
              gridRow: rows.get(b.key)! + 1,
              borderRadius: 7,
              margin: '0 2px',
              padding: '0 6px',
              fontSize: '.78rem',
              textAlign: 'left',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              opacity: b.task.status || b.ghost ? 0.6 : 1,
              textDecoration: b.task.status ? 'line-through' : undefined,
            }}
          >
            {b.task.title}
          </button>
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
function Grid({
  days,
  blocks,
  bars,
  extras,
  open,
  onMenu,
  onAdd,
}: { days: string[]; blocks: Block[]; bars: Bar[]; extras: Extra[] } & Act) {
  const { today, now, prefs, look } = useData();
  const { from: h0, to: h1 } = prefs.calendar;
  const [hour, setHour] = useState(() => Number(localStorage.getItem('sd-hour')) || 52);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [all, setAll] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const live = useRef<Drag | null>(null);
  useEffect(() => {
    box.current?.scrollTo({ top: Math.max(0, (new Date().getHours() - 2 - h0) * hour) });
  }, []);
  useEffect(() => {
    const el = box.current!;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setHour((x) => {
        const n = Math.max(30, Math.min(140, x - Math.sign(e.deltaY) * 6));
        localStorage.setItem('sd-hour', String(n));
        return n;
      });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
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
  const down = (e: PointerEvent, block?: Block, mode: Drag['mode'] = 'move') => {
    if (e.button || e.pointerType === 'touch' || block?.ghost || block?.task.status) return;
    e.stopPropagation();
    e.preventDefault();
    grid.current!.setPointerCapture(e.pointerId);
    const s = spot(e);
    put(
      block
        ? {
            mode,
            block,
            day: block.day,
            from: block.from,
            to: block.to,
            grab: s.m - block.from,
            moved: false,
          }
        : {
            mode: 'new',
            day: s.day,
            from: Math.floor(s.m / SNAP) * SNAP,
            to: Math.floor(s.m / SNAP) * SNAP + 30,
            grab: 0,
            moved: false,
          },
    );
  };
  const move = (e: PointerEvent) => {
    const g = live.current;
    if (!g) return;
    const s = spot(e);
    if (g.mode === 'move') {
      const f = Math.max(0, Math.min(1440 - (g.to - g.from), snap(s.m - g.grab)));
      if (f !== g.from || s.day !== g.day)
        put({ ...g, day: s.day, from: f, to: f + g.to - g.from, moved: true });
    } else {
      const t = Math.max(g.from + SNAP, snap(s.m));
      if (t !== g.to) put({ ...g, to: t, moved: true });
    }
  };
  const up = () => {
    const g = live.current;
    put(null);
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
      open(t.id);
      return;
    }
    const point = t.start_at === t.due_at && g.mode === 'move';
    void update(
      'tasks',
      t.id,
      {
        start_at: fromLocal(atMinute(g.day, g.from), t),
        due_at: fromLocal(atMinute(g.day, point ? g.from : g.to), t),
      },
      'Moved',
    );
    toast('Moved', true);
  };
  const n = new Date(now);
  const nowM = n.getHours() * 60 + n.getMinutes();
  const top = (m: number) => ((m - h0 * 60) / 60) * hour;
  const dropAll = (day: string, id: string) => {
    const t = [...bars, ...blocks].find((b) => b.task.id === id)?.task;
    if (t) void update('tasks', id, moveToDay(t, day), 'Moved');
  };
  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '48px minmax(0, 1fr)',
          borderBottom: '1px solid var(--line)',
          paddingRight: 8,
          paddingBottom: 4,
          overflow: 'hidden',
          scrollbarGutter: 'stable',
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
                onDrop={(e) => dropAll(day, e.dataTransfer.getData('text/task'))}
                style={{ padding: 6, fontWeight: 700, color: day === today ? 'var(--brand)' : undefined }}
              >
                {fromDay(day).toLocaleDateString('en-GB', { weekday: 'short' })} {Number(day.slice(8))}
              </button>
            ))}
          </div>
          <div style={{ maxHeight: '30vh', overflowY: 'auto' }}>
            <BarStrip
              days={days}
              bars={bars}
              open={open}
              onMenu={onMenu}
              max={all ? 99 : 4}
              onMore={() => setAll(true)}
            />
          </div>
        </div>
      </div>
      <div ref={box} style={{ flex: 1, overflowY: 'auto', paddingBottom: 90, scrollbarGutter: 'stable' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '48px minmax(0, 1fr)', paddingRight: 8 }}>
          <div>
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
            onPointerCancel={() => put(null)}
            onClick={(e) => {
              if ((e.nativeEvent as globalThis.PointerEvent).pointerType !== 'touch') return;
              const s = spot(e);
              const m = Math.floor(s.m / 30) * 30;
              onAdd({
                all_day: false,
                start_at: atMinute(s.day, m).toISOString(),
                due_at: atMinute(s.day, m + 30).toISOString(),
              });
            }}
            style={{
              position: 'relative',
              height: (h1 - h0) * hour,
              display: 'grid',
              gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
              backgroundImage: `repeating-linear-gradient(to bottom, var(--line) 0 1px, transparent 1px ${hour}px)`,
            }}
          >
            {days.map((day) => {
              const mine = blocks.filter((b) => b.day === day && b.key !== drag?.block?.key);
              const place = columns(mine);
              return (
                <div
                  key={day}
                  style={{
                    position: 'relative',
                    borderLeft: '1px solid var(--line)',
                    background: day === today ? 'var(--tint)' : undefined,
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
                          borderRadius: 7,
                          fontSize: '.7rem',
                          padding: 2,
                          overflow: 'hidden',
                          pointerEvents: 'none',
                        }}
                      >
                        {x.title}
                      </div>
                    ))}
                  {mine.map((b) => {
                    const c = place.get(b.key)!;
                    return (
                      <div
                        key={b.key}
                        role="button"
                        tabIndex={0}
                        aria-label={b.task.title}
                        onKeyDown={(e) => e.key === 'Enter' && open(b.task.id)}
                        onPointerDown={(e) => down(e, b)}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (
                            (e.nativeEvent as globalThis.PointerEvent).pointerType === 'touch' ||
                            b.ghost ||
                            b.task.status
                          )
                            open(b.task.id);
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          put(null);
                          onMenu(b.task, { x: e.clientX, y: e.clientY });
                        }}
                        style={{
                          ...tint(b.task, look.lists),
                          position: 'absolute',
                          left: `calc(${(100 * c.col) / c.of}% + 2px)`,
                          width: `calc(${100 / c.of}% - 4px)`,
                          top: top(b.from),
                          height: Math.max(20, ((b.to - b.from) / 60) * hour - 2),
                          borderRadius: 8,
                          padding: '2px 6px',
                          fontSize: '.8rem',
                          overflow: 'hidden',
                          ...(b.to - b.from < 45 && {
                            whiteSpace: 'nowrap' as const,
                            textOverflow: 'ellipsis',
                          }),
                          cursor: 'pointer',
                          opacity: b.ghost || b.task.status ? 0.55 : 1,
                          userSelect: 'none',
                        }}
                      >
                        <b
                          style={{
                            fontWeight: 600,
                            textDecoration: b.task.status ? 'line-through' : undefined,
                          }}
                        >
                          {b.task.repeat_rule && <Repeat size={11} />} {b.task.title}
                        </b>
                        {b.to - b.from >= 45 && (
                          <div className="muted small">{time(atMinute(day, b.from))}</div>
                        )}
                        {!b.ghost && !b.task.status && (
                          <span
                            onPointerDown={(e) => down(e, b, 'end')}
                            style={{
                              position: 'absolute',
                              left: 0,
                              right: 0,
                              bottom: 0,
                              height: 7,
                              cursor: 'ns-resize',
                            }}
                          />
                        )}
                      </div>
                    );
                  })}
                  {drag?.day === day && (
                    <div
                      style={{
                        position: 'absolute',
                        left: 2,
                        right: 2,
                        top: top(drag.from),
                        height: ((drag.to - drag.from) / 60) * hour,
                        background: 'var(--brand)',
                        color: 'var(--brand-ink)',
                        borderRadius: 8,
                        padding: '2px 8px',
                        fontSize: '.8rem',
                        opacity: 0.9,
                        zIndex: 3,
                      }}
                    >
                      {time(atMinute(day, drag.from))}–{time(atMinute(day, drag.to))}
                      {drag.block && ` ${drag.block.task.title}`}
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
}: { days: string[]; month: string; blocks: Block[]; bars: Bar[] } & Act) {
  const { today, prefs } = useData();
  const [more, setMore] = useState<string | null>(null);
  const all: Bar[] = [
    ...bars,
    ...blocks.map((b) => ({
      key: b.key,
      task: { ...b.task, title: `${time(toLocal(b.task.start_at!, b.task))} ${b.task.title}` },
      from: b.day,
      to: b.day,
      ghost: b.ghost,
    })),
  ];
  const drop = (day: string, id: string) => {
    const t = [...bars, ...blocks].find((b) => b.task.id === id)?.task;
    if (t) {
      void update('tasks', id, moveToDay(t, day), 'Moved');
      toast('Moved', true);
    }
  };
  return (
    <div
      className="scroll"
      style={{
        display: 'grid',
        gridTemplateRows: 'auto repeat(6, minmax(112px, 1fr))',
        padding: '0 12px 90px',
      }}
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)' }}>
        {days.slice(0, 7).map((d) => (
          <span key={d} className="muted small" style={{ textAlign: 'center' }}>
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
                onDrop={(e) => drop(day, e.dataTransfer.getData('text/task'))}
                style={{
                  borderLeft: '1px solid var(--line)',
                  padding: '3px 6px',
                  background: day === today ? 'var(--tint)' : undefined,
                  color: day.slice(0, 7) !== month.slice(0, 7) ? 'var(--faint)' : undefined,
                  fontWeight: day === today ? 800 : 500,
                }}
              >
                {Number(day.slice(8))}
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
              <BarStrip days={week} bars={all} open={open} onMenu={onMenu} max={3} onMore={setMore} />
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
                  open(b.task.id);
                }}
              >
                <span className="swatch" style={{ background: pColor(b.task.priority) }} />
                {b.task.title}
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
}: {
  days: string[];
  blocks: Block[];
  bars: Bar[];
  open: (id: string) => void;
}) {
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
                  className={`task${b.task.status ? ' done' : ''}`}
                  style={{ opacity: b.ghost ? 0.65 : 1 }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && open(b.task.id)}
                  onClick={() => open(b.task.id)}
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
