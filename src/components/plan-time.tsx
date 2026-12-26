import { useEffect, useRef, useState } from 'react';
import { useData } from '@/data';
import { fromDay } from '@/lib/dates';
import { groundOf } from '@/lib/offers';
import type { Plan } from '@/lib/planner';
import { timesOn } from '@/lib/schedule';
import type { Task } from '@/lib/types';
import { clockText, lengthText } from '@/lib/when';
import { type Point, Popover } from '@/ui';
import { MonthGrid } from './month-grid';
import { TimeField } from './time-field';

/** The owner's own time for a task in the plan: a day, then one of its free times or any other. */
export function PlanTime({
  point,
  task,
  length,
  day: first,
  at,
  plan,
  onPick,
  onClose,
}: {
  point: Point;
  task: Task;
  length: number;
  day: string;
  /** The time it has on that day, when the owner chose it. */
  at: number | null;
  plan: Plan;
  onPick: (day: string, from: number) => void;
  onClose: () => void;
}) {
  const data = useData();
  const { today, now } = data;
  const [day, setDay] = useState(first);
  const [other, setOther] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => from?.focus?.();
  }, []);
  const ground = groundOf(data);
  const times = timesOn(day, task, length, plan, ground);
  const area = ground.areaOf(task);
  const n = new Date(now);
  const gone = other !== null && day === today && other < n.getHours() * 60 + n.getMinutes();
  const pick = (m: number) => {
    onPick(day, m);
    onClose();
  };
  return (
    <Popover point={point} onClose={onClose}>
      <div
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-label={`Your own time for ${task.title || 'Untitled'}`}
        className="own-time"
      >
        <MonthGrid from={day} min={today} onPick={setDay} />
        <section>
          <p>
            <b>
              Free on{' '}
              {fromDay(day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}
            </b>
            <span className="muted small">for {lengthText(length)}</span>
          </p>
          {times.length > 0 ? (
            <div className="free-times">
              {times.map((m) => (
                <button
                  key={m}
                  type="button"
                  className="choice"
                  aria-pressed={day === first && m === at}
                  onClick={() => pick(m)}
                >
                  {clockText(m)}
                </button>
              ))}
            </div>
          ) : (
            <p className="muted small">
              Nothing free in your {area === 'meeting' ? 'work' : area} time. Choose any time below.
            </p>
          )}
        </section>
        <footer>
          <span className="grow small">{gone ? 'That has gone by' : 'Another time'}</span>
          <TimeField label="Another time" value={other} onChange={setOther} />
          <button
            type="button"
            className="btn main"
            disabled={other === null || gone}
            onClick={() => pick(other!)}
          >
            OK
          </button>
        </footer>
      </div>
    </Popover>
  );
}
