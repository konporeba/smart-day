import { type KeyboardEvent, type ReactNode, useRef, useState } from 'react';
import { addDays, dayLabel, daysBetween, fromDay, startOfWeek } from '@/lib/dates';
import { type Bucket, yearFacts } from '@/lib/stats';
import { useWidth } from '@/ui';

const Nothing = () => <p className="muted small nothing">Nothing in this period.</p>;
const nice = (max: number) => {
  if (max <= 4) return Math.max(2, Math.ceil(max));
  const unit = 10 ** Math.floor(Math.log10(max));
  return (
    [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((n) => n * unit).find((n) => n >= max && Number.isInteger(n / 2)) ??
    10 * unit
  );
};
/** A titled box. `span` is its width in twelfths of a row; the panels of a row are equally tall. */
export function Panel({ title, span, children }: { title: string; span: number; children: ReactNode }) {
  return (
    <section className="panel" style={{ ['--span' as string]: span }}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}
function DataTable({ rows, head }: { rows: [string, string][]; head: [string, string] }) {
  return (
    <details>
      <summary>Show as a table</summary>
      <table className="data">
        <thead>
          <tr>
            <th>{head[0]}</th>
            <th>{head[1]}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([a, b]) => (
            <tr key={a}>
              <td>{a}</td>
              <td>{b}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
/** One series over time. Hover, tap or use the arrow keys to read a column. */
export function Columns({
  data,
  name,
  format = (n) => n.toLocaleString('en-GB'),
  top,
  sparse,
}: {
  data: Bucket[];
  name: string;
  format?: (n: number) => string;
  top?: (max: number) => number;
  sparse?: boolean;
}) {
  const [on, setOn] = useState<number | null>(null);
  const max = Math.max(0, ...data.map((d) => d.value));
  if (!max) return <Nothing />;
  const roof = (top ?? nice)(max);
  const peak = data.findIndex((d) => d.value === max);
  const every = data.length > 14 && !sparse ? 5 : 1;
  const keys = (e: KeyboardEvent) => {
    const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (by) {
      e.preventDefault();
      setOn((i) => Math.max(0, Math.min(data.length - 1, (i ?? (by > 0 ? -1 : data.length)) + by)));
    }
  };
  const hit = on === null ? null : data[on]!;
  return (
    <>
      <div className="plot">
        <div
          className="muted"
          style={{
            fontSize: '.72rem',
            // Each number is level with its line.
            margin: '-8px 0',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            textAlign: 'right',
          }}
        >
          {[roof, roof / 2, 0].map((n) => (
            <span key={n}>{format(n)}</span>
          ))}
        </div>
        <div
          role="group"
          aria-label={`${name}. Use the arrow keys to read each column.`}
          tabIndex={0}
          onKeyDown={keys}
          onBlur={() => setOn(null)}
          onPointerLeave={() => setOn(null)}
          style={{
            position: 'relative',
            display: 'flex',
            backgroundImage:
              'linear-gradient(var(--line), var(--line)), linear-gradient(var(--line), var(--line)), linear-gradient(var(--line), var(--line))',
            backgroundSize: '100% 1px',
            backgroundRepeat: 'no-repeat',
            backgroundPosition: '0 0, 0 50%, 0 100%',
          }}
        >
          {data.map((d, i) => (
            <div
              key={d.key}
              onPointerEnter={() => setOn(i)}
              onPointerDown={() => setOn(i)}
              style={{
                flex: 1,
                minWidth: 0,
                display: 'flex',
                alignItems: 'flex-end',
                justifyContent: 'center',
                position: 'relative',
              }}
            >
              {d.value > 0 && (
                <div
                  style={{
                    width: 'min(24px, calc(100% - 2px))',
                    height: `${Math.max(1.2, (100 * d.value) / roof)}%`,
                    background: 'var(--chart)',
                    borderRadius: '4px 4px 0 0',
                    filter: on === i ? 'brightness(1.18)' : undefined,
                  }}
                />
              )}
              {i === peak && on === null && (
                <span
                  className="small"
                  style={{
                    position: 'absolute',
                    bottom: `calc(${(100 * d.value) / roof}% + 2px)`,
                    whiteSpace: 'nowrap',
                    fontWeight: 600,
                    // At an end of the chart it grows inwards.
                    ...(i > 0 && i === data.length - 1 && { right: 0 }),
                  }}
                >
                  {format(d.value)}
                </span>
              )}
            </div>
          ))}
          {hit && (
            <div
              className="tip"
              style={{
                left: `${Math.max(12, Math.min(88, (100 * (on! + 0.5)) / data.length))}%`,
                top: `calc(${100 - (100 * hit.value) / roof}% - 6px)`,
              }}
            >
              <b>{format(hit.value)}</b> {hit.long}
            </div>
          )}
          <span role="status" className="unseen">
            {hit && `${hit.long}: ${format(hit.value)}`}
          </span>
        </div>
        <span />
        <div className="muted" style={{ display: 'flex', fontSize: '.72rem', paddingTop: 5 }}>
          {data.map((d, i) => (
            <span key={d.key} style={{ flex: 1, minWidth: 0, textAlign: 'center', whiteSpace: 'nowrap' }}>
              {every === 1 || i === 0 || (i + 1) % every === 0 ? d.label : ''}
            </span>
          ))}
        </div>
      </div>
      <DataTable head={['When', name]} rows={data.map((d) => [d.long, format(d.value)])} />
    </>
  );
}
export type BarRow = { key: string; name: string; value: number; color?: string | null; icon?: ReactNode };
/** Shares by name, longest first. What does not fit is added up as "Other". */
export function Bars({
  rows,
  format = (n) => n.toLocaleString('en-GB'),
  limit = 8,
  full,
  onPick,
}: {
  rows: BarRow[];
  format?: (n: number) => string;
  limit?: number;
  /** The value of a whole bar, for shares of a limit. Otherwise the longest bar is whole. */
  full?: number;
  /** Makes the names buttons. */
  onPick?: (key: string) => void;
}) {
  if (!rows.length) return <Nothing />;
  const rest = rows.slice(limit);
  const shown: BarRow[] = rest.length
    ? [
        ...rows.slice(0, limit),
        {
          key: 'other',
          name: `Other (${rest.length})`,
          value: rest.reduce((a, r) => a + r.value, 0),
          color: 'var(--faint)',
        },
      ]
    : rows;
  const max = full ?? Math.max(...shown.map((r) => r.value));
  return (
    <div className="ranks">
      {shown.map((r) => (
        <div key={r.key} title={`${r.name}: ${format(r.value)}`}>
          {onPick ? (
            <button className="small name" onClick={() => onPick(r.key)}>
              {r.icon}
              <span className="clip">{r.name}</span>
            </button>
          ) : (
            <span className="small name">
              {r.icon}
              <span className="clip">{r.name}</span>
            </span>
          )}
          <span
            className={full ? 'track' : undefined}
            style={{ ['--c' as string]: r.color ?? 'var(--chart)' }}
          >
            <i style={{ width: `${(100 * r.value) / max}%` }} />
          </span>
          <span className="small value">{format(r.value)}</span>
        </div>
      ))}
    </div>
  );
}
export type Part = {
  key: string;
  name: string;
  value: number;
  color: string;
  icon: ReactNode;
  note?: string;
};
/** One whole split into a few parts: the split as a line, the numbers below it. */
export function Split({ parts }: { parts: Part[] }) {
  const all = parts.reduce((n, p) => n + p.value, 0);
  if (!all) return <Nothing />;
  const share = (p: Part) => `${Math.round((100 * p.value) / all)}%`;
  return (
    <div className="shares">
      <div className="whole" role="img" aria-label={parts.map((p) => `${p.name} ${share(p)}`).join(', ')}>
        {parts.map(
          (p) =>
            p.value > 0 && (
              <i
                key={p.key}
                title={`${p.name}: ${share(p)}`}
                style={{ flexGrow: p.value, background: p.color }}
              />
            ),
        )}
      </div>
      <div className="parts">
        {parts.map((p) => (
          <div key={p.key} style={{ ['--c' as string]: p.color }}>
            <span className="row small">
              {p.icon}
              {p.name}
              <span className="grow" />
              <b>{share(p)}</b>
            </span>
            <b className="big">{p.value.toLocaleString('en-GB')}</b>
            <span className="muted small">{p.note}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
const STEPS = [34, 56, 78, 100];
const tone = (step: number) =>
  step ? `color-mix(in srgb, var(--chart) ${STEPS[step - 1]}%, var(--card))` : 'var(--sunk)';
/** A year at a glance: one square per day, darker for more. It fills its panel; a phone shows two halves. */
export function YearMap({
  year,
  counts,
  today,
  weekStart,
}: {
  year: string;
  counts: Map<string, number>;
  today: string;
  weekStart: number;
}) {
  const [on, setOn] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const narrow = useWidth(box) < 620;
  const first = `${year}-01-01`;
  const last = `${year}-12-31`;
  const facts = yearFacts(counts, year, today);
  const sorted = [...counts]
    .filter(([d, n]) => n > 0 && d.startsWith(year))
    .map(([, n]) => n)
    .sort((a, b) => a - b);
  const cuts = [0.25, 0.5, 0.75].map((q) => sorted[Math.floor(q * sorted.length)] ?? 1);
  const step = (n: number) => (n ? 1 + cuts.filter((c) => n > c).length : 0);
  const long = (d: string) =>
    fromDay(d).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  const keys = (e: KeyboardEvent) => {
    const by = { ArrowRight: 7, ArrowLeft: -7, ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const next = on ? addDays(on, by) : today < last ? today : last;
    if (next >= first && next <= last) setOn(next);
  };
  const part = (from: string, to: string) => {
    const start = startOfWeek(from, weekStart);
    const weeks = Math.floor(daysBetween(start, to) / 7) + 1;
    const column = (d: string) => Math.floor(daysBetween(start, d) / 7);
    const months = Array.from(
      { length: 12 },
      (_, i) => `${year}-${String(i + 1).padStart(2, '0')}-01`,
    ).filter((m) => m >= from && m <= to);
    return (
      <div
        key={from}
        className="year-map"
        style={{ gridTemplateColumns: `auto repeat(${weeks}, minmax(0, 1fr))` }}
      >
        {months.map((m) => (
          <span key={m} className="month" style={{ gridColumn: `${column(m) + 2} / span 4` }}>
            {fromDay(m).toLocaleDateString('en-GB', { month: 'short' })}
          </span>
        ))}
        {[0, 2, 4, 6].map((i) => (
          <span key={i} className="weekday" style={{ gridRow: i + 2 }}>
            {fromDay(addDays(start, i)).toLocaleDateString('en-GB', { weekday: narrow ? 'narrow' : 'short' })}
          </span>
        ))}
        {Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => addDays(from, i)).map((d) => (
          <i
            key={d}
            className={[d === on && 'on', d === today && 'now', d > today && 'ahead']
              .filter(Boolean)
              .join(' ')}
            onPointerEnter={() => setOn(d)}
            onPointerDown={() => setOn(d)}
            style={{
              gridColumn: column(d) + 2,
              gridRow: (daysBetween(start, d) % 7) + 2,
              background: d > today ? undefined : tone(step(counts.get(d) ?? 0)),
            }}
          />
        ))}
        {on && on >= from && on <= to && (
          <span
            className="tip"
            style={{
              left: `${Math.max(10, Math.min(90, (100 * (column(on) + 1)) / weeks))}%`,
              top: `${(100 * (daysBetween(start, on) % 7)) / 8 + 8}%`,
            }}
          >
            <b>{counts.get(on) ?? 0}</b> {long(on)}
          </span>
        )}
      </div>
    );
  };
  return (
    <>
      <div
        ref={box}
        className="stack"
        role="group"
        aria-label={`Tasks done on each day of ${year}. Use the arrow keys to read a day.`}
        tabIndex={0}
        onKeyDown={keys}
        onBlur={() => setOn(null)}
        onPointerLeave={() => setOn(null)}
      >
        {narrow ? [part(first, `${year}-06-30`), part(`${year}-07-01`, last)] : part(first, last)}
        <span role="status" className="unseen">
          {on && `${long(on)}: ${counts.get(on) ?? 0} done`}
        </span>
      </div>
      <div className="year-foot">
        {(
          [
            [facts.total.toLocaleString('en-GB'), 'tasks done'],
            [facts.days, `active day${facts.days === 1 ? '' : 's'}`],
            [facts.run, `day${facts.run === 1 ? '' : 's'} in a row at best`],
            ...(facts.best
              ? [
                  [
                    counts.get(facts.best),
                    `on the best day, ${fromDay(facts.best).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`,
                  ],
                ]
              : []),
          ] as [string | number, string][]
        ).map(([n, words]) => (
          <span key={words} className="small muted">
            <b>{n}</b> {words}
          </span>
        ))}
        <span className="grow" />
        <span className="row small muted" style={{ gap: 5 }}>
          Less
          {[0, 1, 2, 3, 4].map((n) => (
            <i key={n} style={{ background: tone(n) }} />
          ))}
          More
        </span>
      </div>
      <DataTable
        head={['Day', 'Done']}
        rows={[...counts]
          .filter(([d, n]) => n > 0 && d.startsWith(year))
          .sort((a, b) => b[0].localeCompare(a[0]))
          .map(([d, n]) => [dayLabel(d, today), String(n)])}
      />
    </>
  );
}
