import { ChevronLeft, ChevronRight, Repeat, TriangleAlert } from 'lucide-react';
import { type PointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useData } from '@/data';
import { columns, HOUR, PHONE_HOUR, tint } from '@/lib/calendar';
import { addDays, dayLabel, fromDay } from '@/lib/dates';
import { beginAt, clashes, clockText, dayLoad, lengthOf, lengthText, SNAP, type Span } from '@/lib/when';
import { useMedia } from '@/ui';
import { PriorityMark } from './item-icon';

/** Close enough to an edge that dragging there scrolls. */
const EDGE = 28;
type Mode = 'move' | 'start' | 'end';

/** The day a task is planned on, with everything already there. Its own block is dragged to a time. */
export function DayPlan({
  span,
  title,
  skip,
  onChange,
}: {
  span: Span & { clock: [number, number] };
  title: string;
  /** Tasks being planned, which are not in their own way. */
  skip: string[];
  onChange: (s: Span) => void;
}) {
  const { tasks, today, now, look } = useData();
  const hour = useMedia('(max-width: 760px)') ? PHONE_HOUR : HOUR;
  const top = (m: number) => (m / 60) * hour;
  /** As tall as it is long; the shortest ones in smaller letters. */
  const tall = (m: number) => {
    const height = Math.max(11, top(m) - 2);
    return {
      height,
      ...(height < 18 && { padding: '0 6px', fontSize: '.64rem', lineHeight: `${height}px` }),
    };
  };
  const day = span.from;
  const start = span.clock[0];
  const length = lengthOf(span);
  const end = Math.min(1440, start + length);
  const { blocks, bars } = useMemo(() => dayLoad(tasks, day, skip), [tasks, day, skip.join()]);
  const place = useMemo(() => columns(blocks), [blocks]);
  const hits = clashes(blocks, start, Math.max(end, start + 1));
  const box = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  /** The pointer while it holds the block; `grab` is how far below the block's start it took hold. */
  const held = useRef({ y: 0, from: 0, grab: 0, moved: false });

  const minuteAt = (y: number) => {
    const r = box.current!.getBoundingClientRect();
    const inside = Math.max(r.top, Math.min(r.bottom, y));
    return ((inside - grid.current!.getBoundingClientRect().top) / hour) * 60;
  };
  const snap = (m: number, min: number, max: number) =>
    Math.max(min, Math.min(max, Math.round(m / SNAP) * SNAP));
  const drag = (y: number) => {
    const m = minuteAt(y);
    let next: Span;
    if (mode === 'start') {
      const from = snap(m, 0, Math.min(1440, start + length) - SNAP);
      next = beginAt(day, from, start + length - from);
    } else if (mode === 'end') next = beginAt(day, start, snap(m, start + SNAP, 1440) - start);
    // What fits in the day stays in it; what runs past midnight only has to start in it.
    else
      next = beginAt(
        day,
        snap(m - held.current.grab, 0, start + length <= 1440 ? 1440 - length : 1440 - SNAP),
        length,
      );
    if (next.clock![0] !== start || lengthOf(next) !== length) onChange(next);
  };
  const latest = useRef(drag);
  latest.current = drag;
  useEffect(() => {
    if (!mode) return;
    let frame = 0;
    const tick = () => {
      const el = box.current!;
      const r = el.getBoundingClientRect();
      const { y, moved } = held.current;
      const by = !moved ? 0 : y < r.top + EDGE ? -7 : y > r.bottom - EDGE ? 7 : 0;
      if (by) {
        el.scrollTop += by;
        latest.current(y);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [mode]);
  // Times set in the fields come into view; a dragged block is in view already.
  const first = useRef(true);
  useEffect(() => {
    const el = box.current!;
    const out = top(start) < el.scrollTop || top(end) > el.scrollTop + el.clientHeight;
    if (first.current || (!mode && out))
      el.scrollTo({ top: top(start) - HOUR * 1.5, behavior: first.current ? 'auto' : 'smooth' });
    first.current = false;
  }, [start, end, day]);

  const down = (e: PointerEvent, kind: Mode) => {
    if (e.button) return;
    e.preventDefault();
    e.stopPropagation();
    grid.current!.setPointerCapture(e.pointerId);
    held.current = { y: e.clientY, from: e.clientY, grab: minuteAt(e.clientY) - start, moved: false };
    setMode(kind);
  };
  const drop = () => {
    // The click that ends a drag must not also place the block.
    if (mode) setTimeout(() => setMode(null));
  };
  const nowAt = new Date(now).getHours() * 60 + new Date(now).getMinutes();
  const times = `${clockText(start)}–${clockText(start + length)}`;
  const name = dayLabel(day, today);
  const date = fromDay(day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  return (
    <section className="plan" aria-label={`Plan for ${date}`}>
      <header className="row">
        <button
          type="button"
          className="icon-btn"
          aria-label="Day before"
          onClick={() => onChange(beginAt(addDays(day, -1), start, length))}
        >
          <ChevronLeft size={17} />
        </button>
        <b className="grow">{/^(Today|Tomorrow|Yesterday)$/.test(name) ? `${name}, ${date}` : date}</b>
        <button
          type="button"
          className="icon-btn"
          aria-label="Day after"
          onClick={() => onChange(beginAt(addDays(day, 1), start, length))}
        >
          <ChevronRight size={17} />
        </button>
      </header>
      {bars.length > 0 && (
        <div className="all-day" title={bars.map((b) => b.task.title).join('\n')}>
          {bars.slice(0, 2).map((b) => (
            <span key={b.key} style={tint(b.task, look.lists)}>
              <PriorityMark task={b.task} size={10} />
              {b.task.title}
            </span>
          ))}
          {bars.length > 2 && <span className="muted">+{bars.length - 2} more all day</span>}
        </div>
      )}
      <div ref={box} className="hours">
        <div
          ref={grid}
          className="grid"
          style={{ height: 24 * hour, ['--hour' as string]: `${hour}px` }}
          onPointerMove={(e) => {
            if (!mode) return;
            const h = held.current;
            h.y = e.clientY;
            h.moved ||= Math.abs(h.y - h.from) > 3;
            if (h.moved) drag(e.clientY);
          }}
          onPointerUp={drop}
          onPointerCancel={drop}
          onClick={(e) => {
            if (mode || (e.target as Element).closest('[data-block]')) return;
            const m = Math.floor(minuteAt(e.clientY) / SNAP) * SNAP;
            onChange(beginAt(day, Math.max(0, Math.min(1440 - SNAP, m)), length));
          }}
        >
          {Array.from({ length: 23 }, (_, i) => (
            <span key={i} className="hour" style={{ top: top((i + 1) * 60) }}>
              {clockText((i + 1) * 60)}
            </span>
          ))}
          <div className="lane">
            {blocks.map((b) => {
              const c = place.get(b.key)!;
              return (
                <div
                  key={b.key}
                  data-block
                  className={`slot-block${b.ghost ? ' ghost' : ''}`}
                  title={`${clockText(b.from)} ${b.task.title}`}
                  style={{
                    ...tint(b.task, look.lists),
                    left: `${(100 * c.col) / c.of}%`,
                    width: `calc(${100 / c.of}% - 3px)`,
                    top: top(b.from),
                    ...tall(b.to - b.from),
                  }}
                >
                  <PriorityMark task={b.task} size={10} />
                  {b.task.repeat_rule && <Repeat size={10} />} {b.task.title}
                </div>
              );
            })}
            {day === today && <i className="now" style={{ top: top(nowAt) }} />}
            <div
              data-block
              className={`mine${hits.length ? ' clash' : ''}${mode ? ' held' : ''}`}
              role="slider"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label="Time of this task"
              aria-valuemin={0}
              aria-valuemax={1440}
              aria-valuenow={start}
              aria-valuetext={times}
              style={{ top: top(start), ...tall(end - start) }}
              onPointerDown={(e) => down(e, 'move')}
              onKeyDown={(e) => {
                const step = e.key === 'ArrowUp' ? -SNAP : e.key === 'ArrowDown' ? SNAP : 0;
                if (!step) return;
                e.preventDefault();
                if (e.shiftKey) onChange(beginAt(day, start, Math.max(SNAP, length + step)));
                else onChange(beginAt(day, Math.max(0, Math.min(1440 - SNAP, start + step)), length));
              }}
            >
              <span>
                <b>{times}</b> {title}
              </span>
              <i className="grip up" onPointerDown={(e) => down(e, 'start')} />
              {start + length <= 1440 && <i className="grip" onPointerDown={(e) => down(e, 'end')} />}
            </div>
          </div>
        </div>
      </div>
      <p className={`small note${hits.length ? ' late' : ' muted'}`} role="status">
        {hits.length ? (
          <>
            <TriangleAlert size={13} />
            <span>Overlaps {hits.map((b) => b.task.title).join(', ')}</span>
          </>
        ) : (
          <span>{lengthText(length)}, nothing else at this time</span>
        )}
      </p>
    </section>
  );
}
