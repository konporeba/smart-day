import { type KeyboardEvent, type ReactNode, useState } from 'react';
import { addDays, dayLabel, fromDay, startOfWeek } from '@/lib/dates';
import type { Bucket } from '@/lib/stats';

const nice = (max: number) => {
  if (max <= 4) return Math.max(2, Math.ceil(max));
  const unit = 10 ** Math.floor(Math.log10(max));
  return (
    [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((n) => n * unit).find((n) => n >= max && Number.isInteger(n / 2)) ??
    10 * unit
  );
};
export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel">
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
  if (!max)
    return (
      <p className="muted small" style={{ padding: '34px 0' }}>
        Nothing in this period.
      </p>
    );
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
      <div
        style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', gap: '0 8px', paddingTop: 16 }}
      >
        <div
          className="muted"
          style={{
            fontSize: '.72rem',
            height: 170,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            textAlign: 'right',
            translate: '0 -8px',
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
            height: 170,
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
          <span
            role="status"
            style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' }}
          >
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
export type BarRow = { key: string; name: string; value: number; color?: string | null };
/** Shares by name, longest first. What does not fit is added up as "Other". */
export function Bars({
  rows,
  format = (n) => n.toLocaleString('en-GB'),
  limit = 8,
  full,
}: {
  rows: BarRow[];
  format?: (n: number) => string;
  limit?: number;
  full?: number;
}) {
  if (!rows.length)
    return (
      <p className="muted small" style={{ padding: '34px 0' }}>
        Nothing in this period.
      </p>
    );
  const rest = rows.slice(limit);
  const shown = rest.length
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
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(90px, 34%) minmax(0, 1fr)',
        gap: '9px 10px',
        alignItems: 'center',
      }}
    >
      {shown.map((r) => (
        <div key={r.key} style={{ display: 'contents' }}>
          <span
            className="small"
            title={r.name}
            style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
          >
            {r.name}
          </span>
          <span className="row" style={{ gap: 8 }}>
            <span
              style={{
                flex: `0 1 ${(82 * r.value) / max}%`,
                minWidth: 3,
                height: 13,
                background: r.color ?? 'var(--chart)',
                borderRadius: '0 4px 4px 0',
              }}
            />
            <span className="small" style={{ fontVariantNumeric: 'tabular-nums' }}>
              {format(r.value)}
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}
/** A year at a glance: one square per day, darker for more. */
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
  const first = `${year}-01-01`;
  const last = `${year}-12-31`;
  const start = startOfWeek(first, weekStart);
  const days: string[] = [];
  for (let d = start; d <= last; d = addDays(d, 1)) days.push(d);
  const sorted = [...counts]
    .filter(([d, n]) => n > 0 && d.startsWith(year))
    .map(([, n]) => n)
    .sort((a, b) => a - b);
  const cuts = [0.25, 0.5, 0.75].map((q) => sorted[Math.floor(q * sorted.length)] ?? 1);
  const shade = (n: number) =>
    n
      ? `color-mix(in srgb, var(--chart) ${[34, 56, 78, 100][cuts.filter((c) => n > c).length]}%, var(--card))`
      : 'var(--sunk)';
  return (
    <>
      <div style={{ overflowX: 'auto', paddingBottom: 6 }}>
        <div
          onPointerLeave={() => setOn(null)}
          style={{
            display: 'grid',
            gridAutoFlow: 'column',
            gridTemplateRows: 'repeat(7, 13px)',
            gridAutoColumns: 13,
            gap: 2,
            width: 'max-content',
          }}
        >
          {days.map((d) =>
            d < first ? (
              <span key={d} />
            ) : (
              <span
                key={d}
                onPointerEnter={() => setOn(d)}
                onPointerDown={() => setOn(d)}
                style={{
                  borderRadius: 3,
                  background: shade(counts.get(d) ?? 0),
                  outline:
                    d === on ? '2px solid var(--ink)' : d === today ? '1.5px solid var(--sun)' : undefined,
                }}
              />
            ),
          )}
        </div>
      </div>
      <div className="row small muted" style={{ marginTop: 6 }}>
        <span className="grow" role="status">
          {on
            ? `${fromDay(on).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}: ${counts.get(on) ?? 0} done`
            : 'Point at a day to read it.'}
        </span>
        Less
        {[0, 34, 56, 78, 100].map((p) => (
          <span
            key={p}
            style={{
              width: 13,
              height: 13,
              borderRadius: 3,
              background: p ? `color-mix(in srgb, var(--chart) ${p}%, var(--card))` : 'var(--sunk)',
            }}
          />
        ))}
        More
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
