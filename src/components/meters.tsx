import { type DayPlan, type Load, percent } from '@/lib/planner';
import { lengthText } from '@/lib/when';

const hoursText = (l: Load) => `${lengthText(l.used)} of ${lengthText(l.room)}`;
/** How full one kind of time is on a day, in percent. */
function Meter({ name, load, kind }: { name: string; load: Load; kind: 'work' | 'home' }) {
  const p = percent(load);
  return (
    <div
      className={`meter ${kind}${p !== null && p > 100 ? ' over' : ''}`}
      title={`${name}: ${hoursText(load)}`}
    >
      <span>{name}</span>
      <i>
        <i style={{ width: `${Math.min(100, p ?? 0)}%` }} />
      </i>
      <b>{p === null ? '–' : `${p}%`}</b>
    </div>
  );
}
/** Work and private time of a day, one under the other. */
export function Meters({ day }: { day: Pick<DayPlan, 'work' | 'home'> }) {
  return (
    <>
      {day.work ? <Meter name="Work" load={day.work} kind="work" /> : <div className="meter">Day off</div>}
      <Meter name="Private" load={day.home} kind="home" />
    </>
  );
}
