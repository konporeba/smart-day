import { ChartColumn } from 'lucide-react';
import { useMemo } from 'react';
import { useData } from '@/data';
import { addDays, fromDay } from '@/lib/dates';
import { groundOf } from '@/lib/offers';
import { type Load, percent } from '@/lib/planner';
import { daysNow, type Today } from '@/lib/schedule';
import { lengthText } from '@/lib/when';
import { useMedia } from '@/ui';
import { Meters } from './meters';

/** What does not fit into a day rises above its bar, up to here. */
const TOP = 160;
const share = (l: Load | null) => (l && percent(l)) ?? 0;
const inWords = (l: Load | null) => (l ? `${lengthText(l.used)} of ${lengthText(l.room)}` : 'day off');

function Pillar({ kind, load, top }: { kind: 'work' | 'home'; load: Load | null; top: number }) {
  const p = share(load);
  return (
    <i className={`pillar ${kind}${load ? '' : ' off'}`}>
      <i className="room" style={{ height: `${(100 / top) * 100}%` }}>
        <i style={{ height: `${Math.min(p, 100)}%` }} />
      </i>
      {p > 100 && <i className="more" style={{ height: `${((Math.min(p, top) - 100) / top) * 100}%` }} />}
    </i>
  );
}
function Share({ kind, load }: { kind: 'work' | 'home'; load: Load | null }) {
  const p = load && percent(load);
  return (
    <span className={`share ${kind}${p && p > 100 ? ' over' : ''}`}>
      <i />
      {load ? (p === null ? '–' : `${p}%`) : 'off'}
    </span>
  );
}
function Day({ day: d, today, top, short }: { day: Today; today: string; top: number; short: boolean }) {
  const date = fromDay(d.day);
  const name = date.toLocaleDateString('en-GB', { weekday: 'long' });
  const lines = [`Work: ${inWords(d.work)}`, `Private: ${inWords(d.home)}`];
  return (
    <div
      className={`day${d.day === today ? ' now' : ''}`}
      tabIndex={0}
      role="img"
      aria-label={`${name}. Work ${d.work ? `${share(d.work)}% full` : 'day off'}, private time ${share(d.home)}% full.`}
    >
      <div className="pillars" aria-hidden>
        <Pillar kind="work" load={d.work} top={top} />
        <Pillar kind="home" load={d.home} top={top} />
      </div>
      <b>{short ? date.toLocaleDateString('en-GB', { weekday: 'short' }) : name}</b>
      <Share kind="work" load={d.work} />
      <Share kind="home" load={d.home} />
      <div className="hint" aria-hidden>
        <b>{d.day === today ? `${name}, what is left of today` : name}</b>
        {lines.map((l) => (
          <span key={l}>{l}</span>
        ))}
      </div>
    </div>
  );
}
/** How full these days are now, in percent: work and private time side by side. */
export function DayChart({ from, to }: { from: string; to: string }) {
  const data = useData();
  const { today } = data;
  const small = useMedia('(max-width: 760px)');
  const first = from < today ? today : from;
  const last = to > addDays(first, 13) ? addDays(first, 13) : to;
  const days = useMemo(() => (last < first ? [] : daysNow(first, last, groundOf(data))), [data, first, last]);
  if (!days.length) return null;
  const top = Math.min(TOP, Math.max(100, ...days.flatMap((d) => [share(d.work), share(d.home)])));
  /** Seven in a row, so that two days of the same name stand below each other. */
  const rows = days.length > 7 ? [days.slice(0, 7), days.slice(7)] : [days];
  const one = days.length === 1 ? days[0]! : null;
  return (
    <figure className="loads" aria-label="How full the days are now">
      <figcaption>
        <ChartColumn size={17} aria-hidden />
        <span>{one ? 'How full the day is' : 'How full your days are'}</span>
        {!one && (
          <>
            <span className="key work">Work</span>
            <span className="key home">Private</span>
          </>
        )}
      </figcaption>
      {one ? (
        <div className="one">
          <b>{fromDay(one.day).toLocaleDateString('en-GB', { weekday: 'long' })}</b>
          <Meters day={one} />
        </div>
      ) : (
        rows.map((row, i) => (
          <div key={i} className="week">
            {i > 0 && <p>A week later</p>}
            <div className="days-row" style={{ ['--n' as string]: row === days ? days.length : 7 }}>
              {row.map((d) => (
                <Day key={d.day} day={d} today={today} top={top} short={small} />
              ))}
            </div>
          </div>
        ))
      )}
    </figure>
  );
}
