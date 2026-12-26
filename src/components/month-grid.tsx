import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useData } from '@/data';
import { addDays, dayKey, fromDay, isoWeek, startOfWeek } from '@/lib/dates';
import { Stepper } from '@/ui';

const monthStart = (day: string) => `${day.slice(0, 7)}-01`;
const shiftMonth = (day: string, n: number) => {
  const d = fromDay(monthStart(day));
  d.setMonth(d.getMonth() + n);
  return dayKey(d);
};

export function MonthGrid({
  from,
  to,
  onPick,
  marks,
  min,
  max,
}: {
  from: string | null;
  to?: string | null;
  onPick: (day: string) => void;
  marks?: Set<string>;
  /** Days before this one cannot be picked. */
  min?: string;
  /** Nor days after this one. */
  max?: string;
}) {
  const { today, prefs } = useData();
  const [month, setMonth] = useState(monthStart(from ?? today));
  /** Choosing a month and year instead of a day. */
  const [far, setFar] = useState(false);
  // Picking a day elsewhere (Today, Tomorrow) turns to its month.
  useEffect(() => {
    if (from) setMonth(monthStart(from));
  }, [from]);
  const first = startOfWeek(month, prefs.weekStart);
  return (
    <div className="month-grid">
      <div className="row">
        <h2 className="grow">
          <button
            type="button"
            title="Choose a month and year"
            aria-expanded={far}
            onClick={() => setFar(!far)}
          >
            {fromDay(month).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}
            <ChevronDown size={15} />
          </button>
        </h2>
        <button
          type="button"
          className="icon-btn"
          aria-label="Previous month"
          onClick={() => setMonth(shiftMonth(month, -1))}
        >
          <ChevronLeft size={18} />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Next month"
          onClick={() => setMonth(shiftMonth(month, 1))}
        >
          <ChevronRight size={18} />
        </button>
      </div>
      {far ? (
        <div className="far">
          <Stepper
            label="Year"
            value={Number(month.slice(0, 4))}
            min={1000}
            max={9999}
            onChange={(y) => setMonth(`${y}${month.slice(4)}`)}
          />
          <div className="picks">
            {Array.from(
              { length: 12 },
              (_, i) => `${month.slice(0, 5)}${String(i + 1).padStart(2, '0')}-01`,
            ).map((m) => (
              <button
                type="button"
                key={m}
                className={m === month ? 'on' : ''}
                aria-pressed={m === month}
                onClick={() => {
                  setMonth(m);
                  setFar(false);
                }}
              >
                {fromDay(m).toLocaleDateString('en-GB', { month: 'short' })}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div
          className="days-grid"
          style={{ gridTemplateColumns: `${prefs.weekNumbers ? '26px ' : ''}repeat(7, 1fr)` }}
        >
          {prefs.weekNumbers && <span />}
          {Array.from({ length: 7 }, (_, i) => (
            <span key={i} className="muted small">
              {fromDay(addDays(first, i)).toLocaleDateString('en-GB', { weekday: 'narrow' })}
            </span>
          ))}
          {Array.from({ length: 6 }, (_, w) => addDays(first, w * 7)).flatMap((week) => [
            ...(prefs.weekNumbers
              ? [
                  <span key={`w${week}`} className="muted week">
                    {isoWeek(addDays(week, 3))}
                  </span>,
                ]
              : []),
            ...Array.from({ length: 7 }, (_, i) => addDays(week, i)).map((day) => {
              const edge = day === from || day === to;
              const inside = from && to && day > from && day < to;
              return (
                <button
                  type="button"
                  key={day}
                  className={[
                    'day',
                    edge && 'edge',
                    inside && 'inside',
                    day === today && 'today',
                    day.slice(0, 7) !== month.slice(0, 7) && 'other',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  aria-label={fromDay(day).toDateString()}
                  aria-pressed={edge}
                  disabled={(!!min && day < min) || (!!max && day > max)}
                  onClick={() => onPick(day)}
                >
                  {Number(day.slice(8))}
                  {marks?.has(day) && <i />}
                </button>
              );
            }),
          ])}
        </div>
      )}
    </div>
  );
}
