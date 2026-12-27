import { AlarmClock, CalendarSync, ChevronRight, Clock, Repeat, Sun, Sunrise, X } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useData } from '@/data';
import { addDays, daysBetween, fromDay, hasDuration } from '@/lib/dates';
import {
  describeEnd,
  describeReminder,
  describeRule,
  ruleParts,
  splitEnd,
  usualRule,
} from '@/lib/recurrence';
import type { Task } from '@/lib/types';
import {
  beginAt,
  datesOf,
  dayLoad,
  endAt,
  endOn,
  freeSlot,
  lengthOf,
  moveSpan,
  type Span,
  spanOf,
} from '@/lib/when';
import { at, beside, type Point, Popover, Seg, Switch, useMedia } from '@/ui';
import { EndMenu, ReminderMenu, RepeatMenu } from './date-menus';
import { DayPlan } from './day-plan';
import { MonthGrid } from './month-grid';
import { TimeField } from './time-field';

export type When = Pick<
  Task,
  'start_at' | 'due_at' | 'all_day' | 'floating' | 'reminders' | 'repeat_rule' | 'repeat_from'
>;
/** Only the dates of what may be a whole task: saving any more would undo changes made elsewhere meanwhile. */
const datesIn = (t: When): When => ({
  start_at: t.start_at,
  due_at: t.due_at,
  all_day: t.all_day,
  floating: t.floating,
  reminders: t.reminders,
  repeat_rule: t.repeat_rule,
  repeat_from: t.repeat_from,
});
/** A calendar page that says +7. */
const WeekAhead = ({ size = 18 }: { size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    <rect x="3" y="4" width="18" height="18" rx="2" />
    <path d="M3 9h18M8 2v4M16 2v4M6.5 15.5h4M8.5 13.5v4M13.5 13h4l-2.3 5.5" />
  </svg>
);
/** Counts from the day a task is on, not from today: so it is no calendar page. */
export const DayMore = () => (
  <b className="day-more" aria-hidden>
    +1
  </b>
);
/** The days picked most, each with its own icon. */
export const quickDays = (today: string): [name: string, day: string, icon: ReactNode][] => [
  ['Today', today, <Sun size={19} key="i" />],
  ['Tomorrow', addDays(today, 1), <Sunrise size={19} key="i" />],
  ['In a week', addDays(today, 7), <WeekAhead size={19} key="i" />],
];
const NONE: string[] = [];
const FIELDS = 316;
const PLAN = 292;

/** Sets when a task happens: a date, or a duration planned against the rest of the day. */
export function DatePicker({
  point,
  value,
  title = '',
  skip = NONE,
  onSave,
  onClose,
}: {
  point: Point;
  value: When;
  /** Shown on its block in the day plan. */
  title?: string;
  /** The tasks being changed, left out of the day plan. */
  skip?: string[];
  onSave: (w: When) => void;
  onClose: () => void;
}) {
  const { today, now, prefs, tasks } = useData();
  const phone = useMedia('(max-width: 760px)');
  const [w, setW] = useState<When>(() => datesIn(value));
  const [tab, setTab] = useState<'date' | 'span'>(hasDuration(value) ? 'span' : 'date');
  const [open, setOpen] = useState<{
    kind: 'from' | 'to' | 'reminder' | 'repeat' | 'ends';
    point: Point;
  } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  /** What the other tab held, and what this one began with. */
  const other = useRef<{ was: When; now: When } | null>(null);
  /** The times to go back to when All day is turned off again. */
  const clock = useRef<Span['clock']>(null);
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => from?.focus?.();
  }, []);

  const s: Span = spanOf(w) ?? { from: today, to: today, clock: null };
  const usual = prefs.defaultMinutes || 30;
  const dated = (next: Span): When => {
    const allDay = !next.clock;
    return {
      ...w,
      ...datesOf(next, w.floating),
      ...((allDay !== w.all_day || !w.start_at) && {
        reminders: allDay ? prefs.allDayReminders : prefs.timedReminders,
      }),
    };
  };
  const put = (next: Span) => setW(dated(next));
  /** A free time on a day: from now on today, from nine on other days. */
  const free = (day: string) => {
    const n = new Date(now);
    const soon = Math.min(1410, Math.ceil((n.getHours() * 60 + n.getMinutes()) / 30) * 30);
    return freeSlot(dayLoad(tasks, day, skip).blocks, usual, day === today ? soon : 540);
  };
  const swap = (next: typeof tab) => {
    if (next === tab) return;
    setOpen(null);
    const before = other.current;
    let to = w;
    // Only looking at the other tab changes nothing.
    if (before?.now === w) to = before.was;
    else if (next === 'date') {
      if (w.start_at) to = dated({ from: s.from, to: s.from, clock: s.clock && [s.clock[0], s.clock[0]] });
    } else {
      const old = before && spanOf(before.was);
      if (old && !old.clock && !s.clock) to = dated(moveSpan(old, s.from));
      else
        to = dated(
          beginAt(s.from, s.clock ? s.clock[0] : free(s.from), (old?.clock && lengthOf(old)) || usual),
        );
    }
    other.current = { was: w, now: to };
    setW(to);
    setTab(next);
  };
  const allDay = (on: boolean) => {
    if (on) {
      clock.current = s.clock;
      put({ ...s, clock: null });
      return;
    }
    const [a, b] = clock.current ?? [free(s.from), null];
    const end = b ?? Math.min(1439, a + usual);
    // Times past midnight were chosen for two days; on one day they would run backwards.
    put(s.from === s.to && end < a ? beginAt(s.from, a, usual) : { ...s, clock: [a, end] });
  };
  /** A reminder or a repeat needs a date to count from. */
  const base = () => (w.start_at ? w : dated(s));
  const show =
    (kind: NonNullable<typeof open>['kind'], where = beside) =>
    (e: { currentTarget: Element }) =>
      setOpen(open?.kind === kind ? null : { kind, point: where(e) });
  const close = () => setOpen(null);
  const save = (next: When) => {
    onSave(next);
    onClose();
  };

  const planned = tab === 'span' && !!s.clock;
  const beforeFields = point.x + FIELDS + PLAN > innerWidth - 8 && point.x - PLAN >= 8;
  const plan = planned && (
    <DayPlan span={{ ...s, clock: s.clock! }} title={title || 'This task'} skip={skip} onChange={put} />
  );
  const rule = w.repeat_rule;
  const ruleName =
    rule &&
    ((w.repeat_from === 'due' && usualRule(rule, s.from)?.[0]) ||
      `${describeRule(splitEnd(rule).rule)}${w.repeat_from === 'completion' ? ', from the day it is done' : ''}`);
  const line = (
    kind: 'reminder' | 'repeat' | 'ends',
    icon: ReactNode,
    name: string,
    text: string | null,
    plain?: boolean,
  ) => (
    <button
      type="button"
      className={`item${text && !plain ? ' set' : ''}${open?.kind === kind ? ' shown' : ''}`}
      aria-haspopup="menu"
      aria-expanded={open?.kind === kind}
      aria-label={`${name}: ${text ?? 'none'}`}
      title={text ?? undefined}
      onClick={show(kind, phone ? at : beside)}
    >
      {icon}
      <span className={`grow clip${text ? '' : ' muted'}`}>{text ?? name}</span>
      <ChevronRight size={16} />
    </button>
  );
  const dayField = (kind: 'from' | 'to', day: string, name: string) => (
    <button
      type="button"
      className={`field date${open?.kind === kind ? ' shown' : ''}`}
      aria-haspopup="dialog"
      aria-expanded={open?.kind === kind}
      aria-label={`${name}: ${fromDay(day).toDateString()}`}
      onClick={show(kind, at)}
    >
      {fromDay(day).toLocaleDateString('en-GB')}
    </button>
  );
  return (
    <>
      <Popover
        point={planned && !phone && beforeFields ? { ...point, x: point.x - PLAN } : point}
        onClose={onClose}
      >
        <div
          ref={box}
          tabIndex={-1}
          role="dialog"
          aria-label="When"
          className={`when${planned && !phone ? ' wide' : ''}`}
          style={{ ['--fields' as string]: `${FIELDS}px`, ['--plan' as string]: `${PLAN}px` }}
          // Anything but the rows that open a menu closes the open one.
          onMouseDown={(e) => !(e.target as Element).closest('[aria-haspopup]') && close()}
          onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && save(w)}
        >
          {!phone && beforeFields && plan}
          <div className="fields">
            <Seg
              fill
              label="Kind of date"
              value={tab}
              onChange={swap}
              options={[
                ['date', 'Date'],
                ['span', 'Duration'],
              ]}
            />
            {tab === 'date' ? (
              <>
                <div className="quick-days">
                  {quickDays(today).map(([name, day, icon]) => {
                    const on = !!w.start_at && s.from === day;
                    return (
                      <button
                        key={name}
                        type="button"
                        className={`icon-btn${on ? ' on' : ''}`}
                        aria-label={name}
                        aria-pressed={on}
                        title={name}
                        onClick={() => put(moveSpan(s, day))}
                      >
                        {icon}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="+1 day"
                    title="+1 day, from the date it has"
                    onClick={() => put(moveSpan(s, addDays(s.from, 1)))}
                  >
                    <DayMore />
                  </button>
                </div>
                <MonthGrid from={w.start_at ? s.from : null} onPick={(day) => put(moveSpan(s, day))} />
              </>
            ) : (
              <div className="ends">
                <span>Start</span>
                {dayField('from', s.from, 'Start date')}
                {s.clock && (
                  <TimeField
                    label="Start time"
                    value={s.clock[0]}
                    onChange={(m) => put(beginAt(s.from, m, lengthOf(s)))}
                  />
                )}
                <span>End</span>
                {dayField('to', s.to, 'End date')}
                {s.clock && (
                  <TimeField
                    label="End time"
                    value={s.clock[1]}
                    after={daysBetween(s.from, s.to) < 2 && lengthOf(s) < 1440 ? s.clock[0] : undefined}
                    onChange={(m) => put(endAt(s, m))}
                  />
                )}
                <span className="wide-label">All day</span>
                <Switch label="All day" on={!s.clock} onChange={allDay} />
              </div>
            )}
            {phone && plan}
            <div className="lines">
              {tab === 'date' && (
                <div className={`item flat${s.clock ? ' set' : ''}`}>
                  <Clock size={17} />
                  <span className={`grow${s.clock ? '' : ' muted'}`}>Time</span>
                  {s.clock && (
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Remove time"
                      onClick={() => put({ ...s, clock: null })}
                    >
                      <X size={15} />
                    </button>
                  )}
                  <TimeField
                    label="Time"
                    value={s.clock?.[0] ?? null}
                    onChange={(m) => put({ ...s, clock: [m, m] })}
                  />
                </div>
              )}
              {line(
                'reminder',
                <AlarmClock size={17} />,
                'Reminder',
                w.reminders.map((r) => describeReminder(r, w.all_day)).join(', ') || null,
              )}
              {line('repeat', <Repeat size={17} />, 'Repeat', ruleName)}
              {rule &&
                !ruleParts(rule).BYDATE &&
                line('ends', <CalendarSync size={17} />, 'Ends', describeEnd(rule), true)}
            </div>
            <footer>
              <button
                type="button"
                className="btn"
                onClick={() =>
                  save({
                    ...w,
                    start_at: null,
                    due_at: null,
                    all_day: true,
                    reminders: [],
                    repeat_rule: null,
                  })
                }
              >
                Clear
              </button>
              <button type="button" className="btn main" onClick={() => save(w)}>
                OK
              </button>
            </footer>
          </div>
          {!phone && !beforeFields && plan}
        </div>
      </Popover>
      {(open?.kind === 'from' || open?.kind === 'to') && (
        <Popover point={open.point} onClose={close}>
          <div className="fly own">
            <MonthGrid
              from={open.kind === 'from' ? s.from : s.to}
              onPick={(day) => {
                put(open.kind === 'from' ? moveSpan(s, day) : endOn(s, day, usual));
                close();
              }}
            />
          </div>
        </Popover>
      )}
      {open?.kind === 'reminder' && (
        <ReminderMenu
          point={open.point}
          value={w.reminders}
          allDay={w.all_day}
          onClose={close}
          onChange={(reminders) => setW({ ...base(), reminders })}
        />
      )}
      {open?.kind === 'repeat' && (
        <RepeatMenu
          point={open.point}
          rule={rule}
          from={w.repeat_from}
          day={s.from}
          onClose={close}
          onChange={(repeat_rule, repeat_from) => setW({ ...base(), repeat_rule, repeat_from })}
        />
      )}
      {open?.kind === 'ends' && rule && (
        <EndMenu
          point={open.point}
          rule={rule}
          day={s.from}
          onClose={close}
          onChange={(repeat_rule) => setW({ ...w, repeat_rule })}
        />
      )}
    </>
  );
}
