import { Ban, Check, Flame, Plus } from 'lucide-react';
import { useRef } from 'react';
import { useData } from '@/data';
import { addDays, dayLabel, startOfWeek } from '@/lib/dates';
import { habitStats } from '@/lib/habits';
import { describeRule, habitDue } from '@/lib/recurrence';
import type { Checkin, Habit } from '@/lib/types';
import { useWidth } from '@/ui';
import { HabitIcon } from './item-icon';

const toneOf = (h: Pick<Habit, 'color'>) => h.color ?? 'var(--brand)';
/** How much of a day's goal is reached, from 0 to 1. */
const share = (c: Checkin | undefined) =>
  c?.status === 2 ? 1 : c && c.status !== 1 ? Math.min(1, c.value / (c.goal || 1)) : 0;
const said = (h: Habit, c: Checkin | undefined) =>
  c?.status === 2 ? 'done' : c?.status === 1 ? 'not done' : `${c?.value ?? 0} of ${h.goal}`;

/** One day of a habit: a ring that fills with the count, and a full disc once the day is done. */
export function CheckIn({
  habit: h,
  checkin: c,
  day,
  size = 30,
  onTap,
}: {
  habit: Habit;
  checkin: Checkin | undefined;
  day: string;
  size?: number;
  onTap: (day: string) => void;
}) {
  const { today } = useData();
  const part = share(c);
  return (
    <button
      className={`check-in${part === 1 ? ' full' : ''}${habitDue(h.repeat_rule, h.start_date, day) ? '' : ' off'}`}
      aria-label={`${h.name}, ${dayLabel(day, today)}: ${said(h, c)}`}
      disabled={day > today}
      onClick={(e) => {
        e.stopPropagation();
        onTap(day);
      }}
      style={{ width: size, fontSize: size * 0.36, ['--c' as string]: toneOf(h), ['--part' as string]: part }}
    >
      {part === 1 ? (
        <Check size={size * 0.52} strokeWidth={3} />
      ) : c?.status === 1 ? (
        <Ban size={size * 0.46} className="skipped" />
      ) : part > 0 ? (
        <span>{Number(c!.value.toFixed(1))}</span>
      ) : (
        <Plus size={size * 0.46} className="hint" />
      )}
    </button>
  );
}
const GAP = 3;
/** The last weeks of a habit, as many as fit, one square a day. */
function History({ habit: h, byDay }: { habit: Habit; byDay: Map<string, Checkin> }) {
  const { today, prefs } = useData();
  const box = useRef<HTMLDivElement>(null);
  const weeks = Math.min(40, Math.max(8, Math.floor((useWidth(box) + GAP) / (17 + GAP))));
  const first = addDays(startOfWeek(today, prefs.weekStart), -7 * (weeks - 1));
  return (
    <div
      ref={box}
      className="history"
      role="img"
      aria-label={`The last ${weeks} weeks`}
      style={{ gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))`, gap: GAP }}
    >
      {Array.from({ length: weeks * 7 }, (_, i) => addDays(first, i)).map((d) => {
        const part = share(byDay.get(d));
        return (
          <i
            key={d}
            title={d > today ? undefined : `${dayLabel(d, today)}: ${said(h, byDay.get(d))}`}
            className={d === today ? 'now' : undefined}
            style={{
              visibility: d > today ? 'hidden' : undefined,
              background: part
                ? `color-mix(in srgb, ${toneOf(h)} ${part === 1 ? 100 : 25 + part * 35}%, var(--card))`
                : undefined,
            }}
          />
        );
      })}
    </div>
  );
}
export function HabitCard({
  habit: h,
  checkins,
  section,
  day,
  open,
  onOpen,
  onTap,
}: {
  habit: Habit;
  checkins: Checkin[];
  section?: string;
  day: string;
  open: boolean;
  onOpen: () => void;
  onTap: (day: string) => void;
}) {
  const { today } = useData();
  const byDay = new Map(checkins.map((c) => [c.day, c]));
  const c = byDay.get(day);
  const s = habitStats(h, checkins, today);
  const facts: [string, string | number][] = [
    ['Longest run', s.best],
    ['Total', s.total],
    ['Success', `${s.rate}%`],
  ];
  return (
    <div
      className={`habit-card${open ? ' open' : ''}`}
      role="button"
      tabIndex={0}
      aria-label={h.name}
      onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && onOpen()}
      onClick={onOpen}
    >
      <div className="row">
        <HabitIcon habit={h} tile={42} size={21} />
        <div className="grow">
          <b className="clip">{h.name}</b>
          <div className="muted small clip">
            {[section, describeRule(h.repeat_rule)].filter(Boolean).join(' · ')}
          </div>
        </div>
        <span className="chip" title={`${s.streak} in a row`}>
          <Flame size={13} />
          {s.streak}
        </span>
      </div>
      <div className="row now">
        <CheckIn habit={h} checkin={c} day={day} size={52} onTap={onTap} />
        <div className="grow">
          <b>
            {c?.status === 2
              ? 'Done'
              : c?.status === 1
                ? 'Not this time'
                : h.kind === 'amount'
                  ? `${c?.value ?? 0} of ${h.goal}`
                  : 'Not yet'}
          </b>
          <div className="muted small">
            {h.kind === 'amount' && c?.status !== 1 ? `${h.unit}, ` : ''}
            {h.kind === 'amount' && c?.status !== 1
              ? dayLabel(day, today).toLowerCase()
              : dayLabel(day, today)}
          </div>
        </div>
      </div>
      <History habit={h} byDay={byDay} />
      <div className="facts">
        {facts.map(([name, v]) => (
          <span key={name}>
            <b>{v}</b>
            <span className="muted small">{name}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
/** How many cards stand side by side, so that the last row is as full as the others where it can be. */
export const cardColumns = (n: number) => (n <= 3 ? n : n === 4 ? 2 : [5, 6, 9].includes(n) ? 3 : 4);
