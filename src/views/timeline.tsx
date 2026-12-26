import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useRef, useState } from 'react';
import { PriorityFlag } from '@/components/item-icon';
import { confirmDate } from '@/components/task-bits';
import { useData } from '@/data';
import { colorOf } from '@/lib/calendar';
import {
  addDays,
  allDayIso,
  daysBetween,
  lastDay,
  fromDay,
  moveToDay,
  startDay,
  startOfWeek,
  weekday,
} from '@/lib/dates';
import { setMany } from '@/lib/tasks';
import type { Task } from '@/lib/types';
import { groupTasks } from '@/lib/views';

const WIDTH = { days: 44, weeks: 20 } as const;
/** Tasks as bars along the days; drag a bar to move it, or its right edge to change its length. */
export function Timeline({ tasks, onOpen }: { tasks: Task[]; onOpen: (id: string) => void }) {
  const { today, prefs, look } = useData();
  const [zoom, setZoom] = useState<keyof typeof WIDTH>('days');
  const [start, setStart] = useState(addDays(startOfWeek(today, prefs.weekStart), -7));
  const [drag, setDrag] = useState<{ id: string; mode: 'move' | 'end'; days: number } | null>(null);
  const x0 = useRef(0);
  const w = WIDTH[zoom];
  const count = zoom === 'days' ? 42 : 91;
  const end = addDays(start, count - 1);
  const dated = tasks.filter((t) => t.start_at);
  const lists = groupTasks(dated, 'list', look);
  const drop = (t: Task) => {
    const d = drag;
    setDrag(null);
    if (!d) return;
    if (!d.days) {
      onOpen(t.id);
      return;
    }
    if (d.mode === 'move')
      void confirmDate(setMany([t], moveToDay(t, addDays(startDay(t)!, d.days)), 'Moved'), [t], 'Moved');
    else {
      const last = addDays(lastDay(t)!, d.days);
      const day = last < startDay(t)! ? startDay(t)! : last;
      const patch = t.all_day
        ? { due_at: allDayIso(day) }
        : {
            due_at: new Date(
              Math.max(
                Date.parse(t.start_at!),
                Date.parse(t.due_at!) + daysBetween(lastDay(t)!, day) * 86_400_000,
              ),
            ).toISOString(),
          };
      void confirmDate(setMany([t], patch, 'Length changed'), [t], 'Length changed');
    }
  };
  return (
    <div className="scroll" style={{ overflow: 'auto', padding: '0 0 90px' }}>
      <div
        className="row"
        style={{ position: 'sticky', left: 0, padding: '0 20px 8px', width: 'fit-content' }}
      >
        <button className="icon-btn" aria-label="Earlier" onClick={() => setStart(addDays(start, -14))}>
          <ChevronLeft size={18} />
        </button>
        <button
          className="btn small"
          onClick={() => setStart(addDays(startOfWeek(today, prefs.weekStart), -7))}
        >
          Today
        </button>
        <button className="icon-btn" aria-label="Later" onClick={() => setStart(addDays(start, 14))}>
          <ChevronRight size={18} />
        </button>
        <button className="btn small" onClick={() => setZoom(zoom === 'days' ? 'weeks' : 'days')}>
          {zoom === 'days' ? 'Zoom out' : 'Zoom in'}
        </button>
        <span className="muted small">
          {tasks.length - dated.length > 0 && `${tasks.length - dated.length} without a date`}
        </span>
      </div>
      <div style={{ width: count * w, position: 'relative' }}>
        <div
          style={{
            display: 'flex',
            position: 'sticky',
            top: 0,
            background: 'color-mix(in srgb, var(--card) 80%, transparent)',
            backdropFilter: 'blur(10px)',
            zIndex: 2,
            borderBottom: '1px solid var(--line)',
          }}
        >
          {Array.from({ length: count }, (_, i) => addDays(start, i)).map((day) => (
            <div
              key={day}
              style={{
                width: w,
                flex: 'none',
                textAlign: 'center',
                fontSize: '.72rem',
                whiteSpace: 'nowrap',
                color: day === today ? 'var(--brand)' : weekday(day) > 4 ? 'var(--faint)' : 'var(--soft)',
                fontWeight: day === today ? 800 : 500,
              }}
            >
              <div style={{ height: 17 }}>
                {(day.endsWith('-01') || day === start) &&
                  fromDay(day).toLocaleDateString('en-GB', { month: 'short' })}
              </div>
              {(zoom === 'days' || weekday(day) === 0) && Number(day.slice(8))}
            </div>
          ))}
        </div>
        <div
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: (daysBetween(start, today) + 0.5) * w,
            borderLeft: '2px solid var(--sun)',
          }}
        />
        {lists.map((g) => {
          const rows = g.tasks
            .filter((t) => startDay(t)! <= end && lastDay(t)! >= start)
            .sort((a, b) => a.start_at!.localeCompare(b.start_at!));
          return (
            rows.length > 0 && (
              <section key={g.key}>
                <h3 style={{ position: 'sticky', left: 20, width: 'fit-content', padding: '12px 0 4px' }}>
                  {g.title}
                </h3>
                {rows.map((t) => {
                  const move = drag?.id === t.id ? drag : null;
                  const a = daysBetween(start, startDay(t)!) + (move?.mode === 'move' ? move.days : 0);
                  const len = Math.max(
                    1,
                    daysBetween(startDay(t)!, lastDay(t)!) + 1 + (move?.mode === 'end' ? move.days : 0),
                  );
                  return (
                    <div key={t.id} style={{ height: 34 }}>
                      <div
                        role="button"
                        tabIndex={0}
                        aria-label={t.title}
                        onKeyDown={(e) => e.key === 'Enter' && onOpen(t.id)}
                        onPointerDown={(e) => {
                          e.currentTarget.setPointerCapture(e.pointerId);
                          x0.current = e.clientX;
                          setDrag({
                            id: t.id,
                            mode: (e.target as HTMLElement).dataset.end ? 'end' : 'move',
                            days: 0,
                          });
                        }}
                        onPointerMove={(e) =>
                          move && setDrag({ ...move, days: Math.round((e.clientX - x0.current) / w) })
                        }
                        onPointerUp={() => drop(t)}
                        onPointerCancel={() => setDrag(null)}
                        style={{
                          position: 'relative',
                          left: a * w,
                          width: len * w - 4,
                          height: 28,
                          borderRadius: 'var(--r-block)',
                          background: `color-mix(in srgb, ${colorOf(t, look.lists)} 32%, var(--card))`,
                          borderLeft: `4px solid ${colorOf(t, look.lists)}`,
                          padding: '4px 8px',
                          fontSize: '.82rem',
                          whiteSpace: 'nowrap',
                          cursor: 'grab',
                          touchAction: 'none',
                        }}
                      >
                        <span style={{ position: 'sticky', left: 12 }}>
                          <PriorityFlag task={t} />
                          {t.title}
                        </span>
                        <span
                          data-end="1"
                          style={{
                            position: 'absolute',
                            right: 0,
                            top: 0,
                            bottom: 0,
                            width: 9,
                            cursor: 'ew-resize',
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </section>
            )
          );
        })}
      </div>
    </div>
  );
}
