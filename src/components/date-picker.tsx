import { Bell, CalendarDays, ChevronLeft, ChevronRight, Repeat, Sun, Sunrise, X } from 'lucide-react';
import { useState } from 'react';
import { useData } from '@/data';
import {
  addDays,
  allDayIso,
  dayKey,
  dayLabel,
  dueDay,
  fromDay,
  fromLocal,
  isoWeek,
  startDay,
  startOfWeek,
  time,
  toLocal,
  weekday,
} from '@/lib/dates';
import { describeReminder, describeRule, reminderText, ruleParts, ruleText } from '@/lib/recurrence';
import type { Task } from '@/lib/types';
import { Modal, Seg } from '@/ui';

export type When = Pick<
  Task,
  'start_at' | 'due_at' | 'all_day' | 'floating' | 'reminders' | 'repeat_rule' | 'repeat_from'
>;
const CODES = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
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
}: {
  from: string | null;
  to?: string | null;
  onPick: (day: string) => void;
  marks?: Set<string>;
}) {
  const { today, prefs } = useData();
  const [month, setMonth] = useState(monthStart(from ?? today));
  const first = startOfWeek(month, prefs.weekStart);
  return (
    <div>
      <div className="row" style={{ marginBottom: 6 }}>
        <h2 className="grow">
          {fromDay(month).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}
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
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `${prefs.weekNumbers ? '26px ' : ''}repeat(7, 1fr)`,
          gap: 2,
          textAlign: 'center',
        }}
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
                <span key={`w${week}`} className="muted" style={{ fontSize: '.7rem', alignSelf: 'center' }}>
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
                aria-label={fromDay(day).toDateString()}
                aria-pressed={edge}
                onClick={() => onPick(day)}
                style={{
                  height: 36,
                  borderRadius: 10,
                  background: edge ? 'var(--brand)' : inside ? 'var(--tint)' : undefined,
                  color: edge
                    ? 'var(--brand-ink)'
                    : day.slice(0, 7) !== month.slice(0, 7)
                      ? 'var(--faint)'
                      : undefined,
                  fontWeight: day === today ? 800 : 500,
                  boxShadow: day === today && !edge ? 'inset 0 -2px var(--sun)' : undefined,
                }}
              >
                {Number(day.slice(8))}
                {marks?.has(day) && (
                  <span
                    style={{
                      display: 'block',
                      width: 4,
                      height: 4,
                      borderRadius: 9,
                      background: 'var(--sun)',
                      margin: '-3px auto 0',
                    }}
                  />
                )}
              </button>
            );
          }),
        ])}
      </div>
    </div>
  );
}

export function DatePicker({
  value,
  onSave,
  onClose,
}: {
  value: When;
  onSave: (w: When) => void;
  onClose: () => void;
}) {
  const { today, prefs } = useData();
  const [w, setW] = useState<When>(value);
  const [span, setSpan] = useState(startDay(value) !== dueDay(value));
  const [ending, setEnding] = useState(false);
  const [custom, setCustom] = useState(false);
  const a = startDay(w);
  const b = dueDay(w);
  const clock = (iso: string | null) => (iso && !w.all_day ? time(toLocal(iso, w)) : '');
  const build = (sd: string, ed: string, st: string, et: string, base: When = w): When => {
    const allDay = !st;
    const mk = (day: string, hm: string) => {
      if (allDay) return allDayIso(day);
      const d = fromDay(day);
      const [h, m] = hm.split(':').map(Number);
      d.setHours(h!, m!);
      return fromLocal(d, { all_day: false, floating: base.floating });
    };
    const start_at = mk(sd, st);
    let due_at = mk(ed < sd ? sd : ed, et || st);
    if (due_at < start_at) due_at = start_at;
    const flipped = allDay !== base.all_day || !base.start_at;
    return {
      ...base,
      start_at,
      due_at,
      all_day: allDay,
      reminders: flipped ? (allDay ? prefs.allDayReminders : prefs.timedReminders) : base.reminders,
    };
  };
  const pick = (day: string) => {
    if (span && ending && a && day >= a) {
      setW(build(a, day, clock(w.start_at), clock(w.due_at)));
      setEnding(false);
    } else {
      setW(build(day, span ? (b && b > day ? b : day) : day, clock(w.start_at), clock(w.due_at)));
      setEnding(span);
    }
  };
  const day = a ?? today;
  const dd = fromDay(day);
  const wd = weekday(day);
  const nth = Math.ceil(dd.getDate() / 7);
  const repeats: [string, string | null][] = [
    ['Never', null],
    ['Every day', 'FREQ=DAILY;INTERVAL=1'],
    [
      `Every week on ${dd.toLocaleDateString('en-GB', { weekday: 'long' })}`,
      `FREQ=WEEKLY;INTERVAL=1;BYDAY=${CODES[wd]}`,
    ],
    ['Every weekday', 'FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TU,WE,TH,FR'],
    [`Every month on day ${dd.getDate()}`, `FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=${dd.getDate()}`],
    [
      `Every month on ${dd.toLocaleDateString('en-GB', { weekday: 'long' })} no. ${nth}`,
      `FREQ=MONTHLY;INTERVAL=1;BYDAY=${nth > 4 ? -1 : nth}${CODES[wd]}`,
    ],
    ['Every year', `FREQ=YEARLY;INTERVAL=1;BYMONTH=${dd.getMonth() + 1};BYMONTHDAY=${dd.getDate()}`],
  ];
  const timed = [0, -5, -15, -30, -60, -1440];
  const allDay = [540, -900, -2340, -9540];
  const options = [...new Set([...(w.all_day ? allDay : timed).map(reminderText), ...w.reminders])];
  return (
    <Modal title="When" onClose={onClose}>
      <div className="stack">
        <div className="row wrap">
          {(
            [
              ['Today', today, <Sun size={16} key="i" />],
              ['Tomorrow', addDays(today, 1), <Sunrise size={16} key="i" />],
              ['Next Monday', addDays(today, 7 - weekday(today)), <CalendarDays size={16} key="i" />],
            ] as const
          ).map(([name, d, icon]) => (
            <button
              key={name}
              className={`btn small${a === d && a === b ? ' main' : ''}`}
              onClick={() => setW(build(d, d, clock(w.start_at), clock(w.due_at)))}
            >
              {icon}
              {name}
            </button>
          ))}
          <span className="grow" />
          <label className="row small">
            <input
              type="checkbox"
              checked={span}
              onChange={(e) => {
                setSpan(e.target.checked);
                setEnding(e.target.checked && !!a);
                if (!e.target.checked && a) setW(build(a, a, clock(w.start_at), clock(w.due_at)));
              }}
            />
            Several days
          </label>
        </div>
        <MonthGrid from={a} to={b} onPick={pick} />
        {span && (
          <p className="small muted">
            {ending ? 'Now pick the last day.' : a && `${dayLabel(a, today)} to ${dayLabel(b!, today)}`}
          </p>
        )}
        <div className="row wrap">
          <label className="row small">
            From
            <input
              className="field"
              style={{ width: 118 }}
              type="time"
              value={clock(w.start_at)}
              onChange={(e) => {
                const st = e.target.value;
                const d = fromDay(a ?? today);
                const [h, m] = st.split(':').map(Number);
                d.setHours(
                  h ?? 0,
                  (m ?? 0) +
                    (w.all_day
                      ? prefs.defaultMinutes
                      : Math.max(
                          0,
                          (Date.parse(w.due_at ?? '') - Date.parse(w.start_at ?? '')) / 60000 || 0,
                        )),
                );
                setW(build(a ?? today, st && !span ? dayKey(d) : (b ?? today), st, st ? time(d) : ''));
              }}
            />
          </label>
          <label className="row small">
            to
            <input
              className="field"
              style={{ width: 118 }}
              type="time"
              disabled={w.all_day}
              value={clock(w.due_at)}
              onChange={(e) =>
                a && e.target.value && setW(build(a, b! > a ? b! : a, clock(w.start_at), e.target.value))
              }
            />
          </label>
          {!w.all_day && (
            <>
              <button
                className="icon-btn"
                aria-label="Remove time"
                onClick={() => a && setW(build(a, b!, '', ''))}
              >
                <X size={16} />
              </button>
              <label className="row small">
                <input
                  type="checkbox"
                  checked={w.floating}
                  onChange={(e) => {
                    const next = { ...w, floating: e.target.checked };
                    setW({
                      ...next,
                      start_at: fromLocal(toLocal(w.start_at!, w), next),
                      due_at: fromLocal(toLocal(w.due_at!, w), next),
                    });
                  }}
                />
                Same clock time everywhere
              </label>
            </>
          )}
        </div>
        <div className="row wrap">
          <Bell size={16} />
          {options.map((r) => (
            <button
              key={r}
              className={`chip${w.reminders.includes(r) ? ' on' : ''}`}
              aria-pressed={w.reminders.includes(r)}
              disabled={!a}
              onClick={() =>
                setW({
                  ...w,
                  reminders: w.reminders.includes(r)
                    ? w.reminders.filter((x) => x !== r)
                    : [...w.reminders, r].slice(0, 5),
                })
              }
            >
              {describeReminder(r, w.all_day)}
            </button>
          ))}
          {!w.all_day && (
            <input
              className="field small"
              style={{ width: 128 }}
              type="number"
              min={1}
              placeholder="min before"
              aria-label="Custom reminder, minutes before"
              onKeyDown={(e) => {
                const n = Number(e.currentTarget.value);
                if (e.key === 'Enter' && n > 0) {
                  setW({ ...w, reminders: [...new Set([...w.reminders, reminderText(-n)])].slice(0, 5) });
                  e.currentTarget.value = '';
                }
              }}
            />
          )}
        </div>
        <div className="row wrap">
          <Repeat size={16} />
          <select
            className="field grow"
            aria-label="Repeat"
            disabled={!a}
            value={
              custom
                ? 'custom'
                : repeats.some(([, r]) => r === w.repeat_rule)
                  ? (w.repeat_rule ?? '')
                  : 'custom'
            }
            onChange={(e) => {
              const v = e.target.value;
              setCustom(v === 'custom');
              if (v !== 'custom') setW({ ...w, repeat_rule: v || null });
              else if (!w.repeat_rule) setW({ ...w, repeat_rule: 'FREQ=WEEKLY;INTERVAL=1' });
            }}
          >
            {repeats.map(([name, r]) => (
              <option key={name} value={r ?? ''}>
                {name}
              </option>
            ))}
            <option value="custom">
              {w.repeat_rule && !repeats.some(([, r]) => r === w.repeat_rule)
                ? describeRule(w.repeat_rule)
                : 'Custom…'}
            </option>
          </select>
        </div>
        {w.repeat_rule && (custom || !repeats.some(([, r]) => r === w.repeat_rule)) && (
          <CustomRepeat rule={w.repeat_rule} onChange={(repeat_rule) => setW({ ...w, repeat_rule })} />
        )}
        {w.repeat_rule && (
          <Seg
            label="Repeat from"
            value={w.repeat_from}
            options={[
              ['due', 'From the due date'],
              ['completion', 'From the day it is done'],
            ]}
            onChange={(repeat_from) => setW({ ...w, repeat_from })}
          />
        )}
        <div className="row">
          <button
            className="btn bad"
            onClick={() => {
              onSave({ ...w, start_at: null, due_at: null, all_day: true, reminders: [], repeat_rule: null });
              onClose();
            }}
          >
            Clear
          </button>
          <span className="grow" />
          <button
            className="btn main"
            onClick={() => {
              onSave(w);
              onClose();
            }}
          >
            Save
          </button>
        </div>
      </div>
    </Modal>
  );
}
function CustomRepeat({ rule, onChange }: { rule: string; onChange: (r: string) => void }) {
  const p = ruleParts(rule);
  if (p.BYDATE)
    return (
      <p className="small muted">
        Repeats on chosen dates:{' '}
        {p.BYDATE.split(',')
          .map((d) => `${d.slice(6)}.${d.slice(4, 6)}.${d.slice(0, 4)}`)
          .join(', ')}
      </p>
    );
  const set = (next: Record<string, string | undefined>) =>
    onChange(
      ruleText(
        Object.fromEntries(Object.entries({ ...p, ...next }).filter(([, v]) => v)) as Record<string, string>,
      ),
    );
  const days = p.BYDAY?.split(',') ?? [];
  const end = p.UNTIL ? 'until' : p.COUNT ? 'count' : 'never';
  return (
    <div className="stack" style={{ background: 'var(--sunk)', padding: 12, borderRadius: 12 }}>
      <div className="row">
        Every
        <input
          className="field"
          style={{ width: 74 }}
          type="number"
          min={1}
          max={365}
          aria-label="Interval"
          value={p.INTERVAL ?? 1}
          onChange={(e) => set({ INTERVAL: String(Math.max(1, Number(e.target.value) || 1)) })}
        />
        <select
          className="field"
          aria-label="Unit"
          value={p.FREQ}
          onChange={(e) => onChange(ruleText({ FREQ: e.target.value, INTERVAL: p.INTERVAL ?? '1' }))}
        >
          <option value="DAILY">days</option>
          <option value="WEEKLY">weeks</option>
          <option value="MONTHLY">months</option>
          <option value="YEARLY">years</option>
        </select>
      </div>
      {p.FREQ === 'WEEKLY' && (
        <div className="row wrap">
          {CODES.map((c, i) => (
            <button
              key={c}
              className={`chip${days.includes(c) ? ' on' : ''}`}
              aria-pressed={days.includes(c)}
              onClick={() =>
                set({
                  BYDAY:
                    CODES.filter((x) => (x === c ? !days.includes(c) : days.includes(x))).join() || undefined,
                })
              }
            >
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i]}
            </button>
          ))}
        </div>
      )}
      {p.FREQ === 'MONTHLY' && (
        <select
          className="field"
          aria-label="Day of the month"
          value={p.TT_WORKDAY ? `w${p.TT_WORKDAY}` : (p.BYMONTHDAY ?? '')}
          onChange={(e) => {
            const v = e.target.value;
            set({
              BYDAY: undefined,
              BYMONTHDAY: v.startsWith('w') ? undefined : v || undefined,
              TT_WORKDAY: v.startsWith('w') ? v.slice(1) : undefined,
            });
          }}
        >
          <option value="">Same day as the date</option>
          {Array.from({ length: 31 }, (_, i) => (
            <option key={i} value={i + 1}>
              Day {i + 1}
            </option>
          ))}
          <option value="-1">Last day</option>
          <option value="w1">First workday</option>
          <option value="w-1">Last workday</option>
        </select>
      )}
      <label className="row small">
        <input
          type="checkbox"
          checked={!!p.TT_SKIP?.includes('WEEKEND')}
          onChange={(e) => set({ TT_SKIP: e.target.checked ? 'WEEKEND' : undefined })}
        />
        Skip weekends
      </label>
      <div className="row wrap">
        Ends
        <select
          className="field"
          style={{ width: 130 }}
          aria-label="Ends"
          value={end}
          onChange={(e) =>
            set({
              UNTIL:
                e.target.value === 'until' ? addDays(dayKey(new Date()), 90).replaceAll('-', '') : undefined,
              COUNT: e.target.value === 'count' ? '10' : undefined,
            })
          }
        >
          <option value="never">never</option>
          <option value="until">on a date</option>
          <option value="count">after</option>
        </select>
        {end === 'until' && (
          <input
            className="field"
            style={{ width: 150 }}
            type="date"
            aria-label="End date"
            value={`${p.UNTIL!.slice(0, 4)}-${p.UNTIL!.slice(4, 6)}-${p.UNTIL!.slice(6, 8)}`}
            onChange={(e) => e.target.value && set({ UNTIL: e.target.value.replaceAll('-', '') })}
          />
        )}
        {end === 'count' && (
          <>
            <input
              className="field"
              style={{ width: 74 }}
              type="number"
              min={1}
              aria-label="Times"
              value={p.COUNT}
              onChange={(e) => set({ COUNT: String(Math.max(1, Number(e.target.value) || 1)) })}
            />
            times
          </>
        )}
      </div>
    </div>
  );
}
