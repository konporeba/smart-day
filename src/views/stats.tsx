import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronLeft, ChevronRight, Flag } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { type BarRow, Bars, Columns, Panel, Split, YearMap } from '@/components/charts';
import { HabitIcon, ListIcon, TagIcon } from '@/components/item-icon';
import { useData } from '@/data';
import { addDays, dayKey, dayLabel, fromDay } from '@/lib/dates';
import { db } from '@/lib/db';
import { hours, sessionMinutes } from '@/lib/focus';
import { habitStats } from '@/lib/habits';
import { displayName } from '@/lib/list-icons';
import { averagePerDay, buckets, period, type Period, shiftPeriod, tally, timing } from '@/lib/stats';
import { PRIORITIES } from '@/lib/views';
import { Seg, Title } from '@/ui';

const NAMES: [Period, string][] = [
  ['week', 'Week'],
  ['month', 'Month'],
  ['year', 'Year'],
  ['all', 'All time'],
];
const iso = (day: string) => fromDay(day).toISOString();
const hourTop = (max: number) => {
  const steps = [30, 60, 120, 180, 240, 360, 480, 600, 900, 1200];
  return steps.find((n) => n >= max) ?? Math.ceil(max / 1200) * 1200;
};

export function StatsPage() {
  const { today, prefs, look } = useData();
  const [p, setP] = useState<Period>('week');
  const [day, setDay] = useState(today);
  useEffect(() => {
    document.title = 'Progress · SmartDay';
  }, []);
  const totals = useLiveQuery(async () => {
    const first = await db.rows('tasks').where('completed_at').above('').first();
    const sessions = (await db.rows('focus_sessions').toArray()).filter((s) => !s.deleted_at);
    const checkins = (await db.rows('habit_checkins').toArray()).filter((c) => !c.deleted_at);
    const habits = (await db.rows('habits').toArray()).filter((h) => !h.deleted_at);
    return {
      first: first?.completed_at ? dayKey(new Date(first.completed_at)) : today,
      sessions,
      checkins,
      habits,
    };
  }, [today]);
  const span = useMemo(
    () => period(p, day, prefs.weekStart, totals?.first ?? today),
    [p, day, prefs.weekStart, totals?.first, today],
  );
  const before = useMemo(
    () => (p === 'all' ? null : period(p, shiftPeriod(p, span, -1), prefs.weekStart, '')),
    [p, span, prefs.weekStart],
  );
  const tasks = useLiveQuery(async () => {
    const between = async (a: string, b: string) =>
      (
        await db
          .rows('tasks')
          .where('completed_at')
          .between(iso(a), iso(addDays(b, 1)), true, false)
          .toArray()
      ).filter((t) => t.status === 2 && !t.deleted_at);
    return {
      key: span.from + span.to,
      now: await between(span.from, span.to),
      then: before ? (await between(before.from, before.to)).length : null,
    };
  }, [span, before]);
  const year = span.to.slice(0, 4);
  const map = useLiveQuery(async () => {
    const m = new Map<string, number>();
    await db
      .rows('tasks')
      .where('completed_at')
      .between(iso(`${year}-01-01`), iso(`${Number(year) + 1}-01-01`))
      .each((t) => {
        if (t.status === 2 && !t.deleted_at) {
          const k = dayKey(new Date(t.completed_at!));
          m.set(k, (m.get(k) ?? 0) + 1);
        }
      });
    return m;
  }, [year]);
  if (!totals || !tasks) return null;

  const inside = (d: string) => d >= span.from && d <= span.to;
  const done = tasks.now;
  const sessions = totals.sessions.filter((s) => inside(dayKey(new Date(s.start_at))));
  const minutes = sessions.reduce((n, s) => n + sessionMinutes(s), 0);
  const checks = totals.checkins.filter((c) => c.status === 2 && inside(c.day));
  const dated = done.map(timing).filter((t) => t !== 'no date');
  const kept = (all: typeof dated) =>
    all.length ? Math.round((100 * all.filter((t) => t === 'on time').length) / all.length) : null;
  const onTime = kept(dated);
  const diff = tasks.then === null ? null : done.length - tasks.then;
  const word = { week: 'week', month: 'month', year: 'year', all: '' }[p];
  const tiles: [string, string, string][] = [
    [
      'Tasks done',
      done.length.toLocaleString('en-GB'),
      diff === null
        ? `${averagePerDay(done.length, span, today).toFixed(1)} a day`
        : diff === 0
          ? `same as the ${word} before`
          : `${Math.abs(diff).toLocaleString('en-GB')} ${diff > 0 ? 'more' : 'fewer'} than the ${word} before`,
    ],
    ['On time', onTime === null ? '–' : `${onTime}%`, `${dated.length.toLocaleString('en-GB')} had a date`],
    ['Focus', hours(minutes), `${sessions.length} record${sessions.length === 1 ? '' : 's'}`],
    [
      'Habit check-ins',
      checks.length.toLocaleString('en-GB'),
      ((n) => `on ${n} day${n === 1 ? '' : 's'}`)(new Set(checks.map((c) => c.day)).size),
    ],
  ];
  const named = (
    m: Map<string, number>,
    name: (id: string) => string | undefined,
    color?: (id: string) => string | null | undefined,
    icon?: (id: string) => ReactNode,
  ): BarRow[] => {
    const rows = new Map<string, BarRow>();
    for (const [key, value] of m) {
      const n = name(key) ?? 'Deleted';
      const r = rows.get(n);
      if (r) r.value += value;
      else rows.set(n, { key, name: n, value, color: color?.(key), icon: icon?.(key) });
    }
    return [...rows.values()].sort((a, b) => b.value - a.value);
  };
  const shownName = (x?: { name: string }) => x && displayName(x.name);
  const listName = (id: string) => (id ? shownName(look.lists.get(id)) : 'Inbox');
  const listColor = (id: string) => look.lists.get(id)?.color ?? 'var(--faint)';
  const byHour = tally(done, (t) => [String(new Date(t.completed_at!).getHours())]);
  const clock = Array.from({ length: 24 }, (_, h) => ({
    key: String(h),
    label: h % 3 === 0 ? String(h) : '',
    long: `${String(h).padStart(2, '0')}:00 to ${String(h + 1).padStart(2, '0')}:00`,
    value: byHour.get(String(h)) ?? 0,
  }));
  const label =
    p === 'all'
      ? `Since ${totals.first.slice(0, 4)}`
      : p === 'year'
        ? year
        : p === 'month'
          ? fromDay(span.from).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
          : inside(today)
            ? 'This week'
            : `${dayLabel(span.from, today)} – ${dayLabel(span.to, today)}`;
  return (
    <>
      <header className="head">
        <Title kicker="Progress" title="Your progress, in numbers." mark="in numbers." />
      </header>
      <div
        className="scroll stack"
        style={{ alignContent: 'start', opacity: tasks.key === span.from + span.to ? 1 : 0.6 }}
      >
        <div className="row wrap">
          <Seg
            label="Period"
            value={p}
            options={NAMES}
            onChange={(v) => {
              setP(v);
              setDay(today);
            }}
          />
          {p !== 'all' && (
            <div className="row" style={{ flex: 'none' }}>
              <button
                className="icon-btn"
                aria-label="Earlier"
                onClick={() => setDay(shiftPeriod(p, span, -1))}
              >
                <ChevronLeft size={19} />
              </button>
              <b style={{ minWidth: 120, textAlign: 'center' }}>{label}</b>
              <button
                className="icon-btn"
                aria-label="Later"
                disabled={span.to >= today}
                style={{ opacity: span.to >= today ? 0.3 : 1 }}
                onClick={() => setDay(shiftPeriod(p, span, 1))}
              >
                <ChevronRight size={19} />
              </button>
            </div>
          )}
        </div>
        <div className="tiles">
          {tiles.map(([name, value, hint]) => (
            <div key={name} className="panel tile">
              <span className="muted small">{name}</span>
              <b>{value}</b>
              <span className="muted small">{hint}</span>
            </div>
          ))}
        </div>
        <div className="charts">
          <Panel title="Tasks done" span={7}>
            <Columns
              name="Tasks done"
              data={buckets(
                p,
                span,
                done.map((t) => ({ day: dayKey(new Date(t.completed_at!)), value: 1 })),
              )}
            />
          </Panel>
          <Panel title="Done by priority" span={5}>
            <Split
              parts={PRIORITIES.map((x) => {
                const mine = done.filter((t) => t.priority === x.value);
                const rate = kept(mine.map(timing).filter((t) => t !== 'no date'));
                const color = `var(--p${x.value})`;
                return {
                  key: String(x.value),
                  name: x.name,
                  value: mine.length,
                  color,
                  icon: <Flag size={14} fill={x.value ? color : 'none'} style={{ color, flex: 'none' }} />,
                  note: rate === null ? 'no dates' : `${rate}% on time`,
                };
              })}
            />
          </Panel>
          <Panel title={`Every day of ${year}`} span={12}>
            {map && <YearMap year={year} counts={map} today={today} weekStart={prefs.weekStart} />}
          </Panel>
          <Panel title="Done by list" span={4}>
            <Bars
              rows={named(
                tally(done, (t) => [t.list_id]),
                listName,
                listColor,
                (id) => (
                  <ListIcon list={look.lists.get(id)} size={15} />
                ),
              )}
            />
          </Panel>
          <Panel title="Done by tag" span={4}>
            <Bars
              rows={named(
                tally(
                  done.filter((t) => t.tag_ids.length),
                  (t) => t.tag_ids,
                ),
                (id) => shownName(look.tags.get(id)),
                (id) => look.tags.get(id)?.color,
                (id) => {
                  const tag = look.tags.get(id);
                  return tag && <TagIcon tag={tag} size={15} />;
                },
              )}
            />
          </Panel>
          <Panel title="Habits" span={4}>
            <Bars
              full={100}
              format={(n) => `${n}%`}
              rows={totals.habits
                .filter((h) => !h.archived_at)
                .map((h) => ({
                  key: h.id,
                  name: h.name,
                  color: h.color,
                  icon: <HabitIcon habit={h} size={15} />,
                  value: habitStats(
                    h,
                    totals.checkins.filter((c) => c.habit_id === h.id),
                    today,
                  ).rate,
                }))
                .sort((a, b) => b.value - a.value)}
            />
            <p className="muted small" style={{ marginTop: 10 }}>
              Share of asked days kept since the first check-in.
            </p>
          </Panel>
          <Panel title="Time of day" span={4}>
            <Columns name="Tasks done" sparse data={clock} />
          </Panel>
          <Panel title="Focus time" span={4}>
            <Columns
              name="Focus time"
              format={hours}
              top={hourTop}
              data={buckets(
                p,
                span,
                sessions.map((s) => ({ day: dayKey(new Date(s.start_at)), value: sessionMinutes(s) })),
              )}
            />
          </Panel>
          <Panel title="Focus by subject" span={4}>
            <Bars
              format={hours}
              rows={named(
                tally(sessions, (s) => [s.title || 'No subject'], sessionMinutes),
                (k) => k,
              )}
            />
          </Panel>
        </div>
      </div>
    </>
  );
}
