import { Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { addDays, fromDay, weekday } from '@/lib/dates';
import {
  describeReminder,
  describeRule,
  reminderAmong,
  ruleParts,
  ruleText,
  splitEnd,
  usualRule,
  usualRules,
} from '@/lib/recurrence';
import type { Task } from '@/lib/types';
import { type Point, Popover, Seg, Stepper, Switch } from '@/ui';
import { MonthGrid } from './month-grid';
import { TimeField } from './time-field';

const CODES = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const MAX_REMINDERS = 5;

function Pick({
  on,
  multi,
  onClick,
  children,
  more,
}: {
  on: boolean;
  /** One of several that can be on together. */
  multi?: boolean;
  onClick: () => void;
  children: ReactNode;
  /** Opens more choices instead of choosing. */
  more?: boolean;
}) {
  return (
    <button
      type="button"
      role={multi ? 'menuitemcheckbox' : 'menuitemradio'}
      aria-checked={on}
      className={`item${on ? ' on' : ''}`}
      onClick={onClick}
    >
      <span className="grow">{children}</span>
      {on && <Check size={15} />}
      {more && <ChevronRight size={15} />}
    </button>
  );
}

export function ReminderMenu({
  point,
  value,
  allDay,
  onChange,
  onClose,
}: {
  point: Point;
  value: string[];
  allDay: boolean;
  onChange: (reminders: string[]) => void;
  onClose: () => void;
}) {
  const [n, setN] = useState(allDay ? 3 : 10);
  const [unit, setUnit] = useState<'1' | '60' | '1440'>('1');
  const [clock, setClock] = useState(540);
  const usual = (allDay ? [540, -900, -2340, -9540] : [0, -5, -15, -30, -60, -1440]).map((m) =>
    reminderAmong(value, m),
  );
  const own = reminderAmong(value, allDay ? clock - n * 1440 : -n * Number(unit));
  const add = (r: string) => onChange([...new Set([...value, r])].slice(0, MAX_REMINDERS));
  return (
    <Popover point={point} onClose={onClose}>
      <div role="menu" aria-label="Reminder" className="fly">
        <Pick
          on={!value.length}
          onClick={() => {
            onChange([]);
            onClose();
          }}
        >
          None
        </Pick>
        {[...new Set([...usual, ...value])].map((r) => (
          <Pick
            key={r}
            multi
            on={value.includes(r)}
            onClick={() => (value.includes(r) ? onChange(value.filter((x) => x !== r)) : add(r))}
          >
            {describeReminder(r, allDay)}
          </Pick>
        ))}
        <hr />
        <div className="own">
          <div className="row">
            <Stepper value={n} onChange={setN} label={allDay ? 'Days before' : 'How long before'} />
            {allDay ? (
              <>
                <span className="small muted">days before, at</span>
                <TimeField value={clock} onChange={setClock} label="Time of the reminder" />
              </>
            ) : (
              <Seg
                fill
                label="Unit"
                value={unit}
                onChange={setUnit}
                options={[
                  ['1', 'min'],
                  ['60', 'hours'],
                  ['1440', 'days'],
                ]}
              />
            )}
          </div>
          <button
            type="button"
            className="btn small"
            disabled={value.length >= MAX_REMINDERS || value.includes(own)}
            onClick={() => add(own)}
          >
            Add “{describeReminder(own, allDay)}”
          </button>
        </div>
      </div>
    </Popover>
  );
}

export function RepeatMenu({
  point,
  rule,
  from,
  day,
  onChange,
  onClose,
}: {
  point: Point;
  rule: string | null;
  from: Task['repeat_from'];
  day: string;
  onChange: (rule: string | null, from: Task['repeat_from']) => void;
  onClose: () => void;
}) {
  const [custom, setCustom] = useState(false);
  const usual = rule && from === 'due' ? usualRule(rule, day) : undefined;
  /** When it stops stays as it was. */
  const keep = (next: string) => ruleText({ ...ruleParts(next), ...(rule ? splitEnd(rule).end : {}) });
  if (custom && rule)
    return (
      <Popover point={point} onClose={onClose}>
        <div className="fly own" role="dialog" aria-label="Custom repeat">
          <button type="button" className="item" onClick={() => setCustom(false)}>
            <ChevronLeft size={16} />
            <b className="grow">Custom repeat</b>
          </button>
          <CustomRepeat rule={rule} day={day} onChange={(r) => onChange(r, from)} />
          <span className="small muted">Count from</span>
          <Seg
            fill
            label="Count from"
            value={from}
            onChange={(x) => onChange(rule, x)}
            options={[
              ['due', 'Due date'],
              ['completion', 'Day it is done'],
            ]}
          />
          <button type="button" className="btn main" onClick={onClose}>
            Done
          </button>
        </div>
      </Popover>
    );
  return (
    <Popover point={point} onClose={onClose}>
      <div role="menu" aria-label="Repeat" className="fly">
        <Pick
          on={!rule}
          onClick={() => {
            onChange(null, 'due');
            onClose();
          }}
        >
          None
        </Pick>
        {usualRules(day).map(([name, r]) => (
          <Pick
            key={r}
            on={usual?.[1] === r}
            onClick={() => {
              onChange(keep(r), 'due');
              onClose();
            }}
          >
            {name}
          </Pick>
        ))}
        <hr />
        <Pick
          on={!!rule && !usual}
          more
          onClick={() => {
            if (!rule) onChange(`FREQ=WEEKLY;INTERVAL=1;BYDAY=${CODES[weekday(day)]}`, 'due');
            setCustom(true);
          }}
        >
          {rule && !usual ? describeRule(splitEnd(rule).rule) : 'Custom'}
        </Pick>
      </div>
    </Popover>
  );
}
function CustomRepeat({ rule, day, onChange }: { rule: string; day: string; onChange: (r: string) => void }) {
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
  const weekdays = p.BYDAY?.split(',') ?? [];
  const dates = p.BYMONTHDAY?.split(',') ?? [];
  const flip = (list: string[], x: string) =>
    (list.includes(x) ? list.filter((y) => y !== x) : [...list, x])
      // The last day comes after all others.
      .sort((a, b) => ((Number(a) + 33) % 33) - ((Number(b) + 33) % 33));
  const chip = (label: string, on: boolean, next: Record<string, string | undefined>) => (
    <button
      type="button"
      key={label}
      className={`chip${on ? ' on' : ''}`}
      aria-pressed={on}
      onClick={() => set(next)}
    >
      {label}
    </button>
  );
  return (
    <>
      <div className="row">
        <span className="grow">Every</span>
        <Stepper
          value={Number(p.INTERVAL ?? 1)}
          max={365}
          onChange={(n) => set({ INTERVAL: String(n) })}
          label="Interval"
        />
      </div>
      <Seg
        fill
        label="Unit"
        value={p.FREQ ?? 'DAILY'}
        onChange={(FREQ) =>
          onChange(
            ruleText({
              FREQ,
              INTERVAL: p.INTERVAL ?? '1',
              ...(FREQ === 'WEEKLY' && { BYDAY: CODES[weekday(day)]! }),
              ...splitEnd(rule).end,
            }),
          )
        }
        options={[
          ['DAILY', 'Day'],
          ['WEEKLY', 'Week'],
          ['MONTHLY', 'Month'],
          ['YEARLY', 'Year'],
        ]}
      />
      {p.FREQ === 'WEEKLY' && (
        <div className="picks" role="group" aria-label="Days of the week">
          {CODES.map((c, i) => {
            const d = fromDay(addDays('2026-12-28', i));
            const on = weekdays.includes(c);
            return (
              <button
                type="button"
                key={c}
                className={on ? 'on' : ''}
                aria-pressed={on}
                aria-label={d.toLocaleDateString('en-GB', { weekday: 'long' })}
                onClick={() =>
                  set({
                    BYDAY: CODES.filter((x) => (x === c ? !on : weekdays.includes(x))).join() || undefined,
                  })
                }
              >
                {d.toLocaleDateString('en-GB', { weekday: 'narrow' })}
              </button>
            );
          })}
        </div>
      )}
      {p.FREQ === 'MONTHLY' && (
        <>
          <div className="picks" role="group" aria-label="Days of the month">
            {Array.from({ length: 31 }, (_, i) => String(i + 1)).map((d) => (
              <button
                type="button"
                key={d}
                className={dates.includes(d) ? 'on' : ''}
                aria-pressed={dates.includes(d)}
                onClick={() =>
                  set({
                    BYMONTHDAY: flip(dates, d).join() || undefined,
                    BYDAY: undefined,
                    TT_WORKDAY: undefined,
                  })
                }
              >
                {d}
              </button>
            ))}
          </div>
          <div className="row wrap">
            {chip('Last day', dates.includes('-1'), {
              BYMONTHDAY: flip(dates, '-1').join() || undefined,
              BYDAY: undefined,
              TT_WORKDAY: undefined,
            })}
            {(
              [
                ['First workday', '1'],
                ['Last workday', '-1'],
              ] as const
            ).map(([name, v]) =>
              chip(name, p.TT_WORKDAY === v, {
                TT_WORKDAY: p.TT_WORKDAY === v ? undefined : v,
                BYMONTHDAY: undefined,
                BYDAY: undefined,
              }),
            )}
          </div>
        </>
      )}
      <div className="row">
        <span className="grow">Skip weekends</span>
        <Switch
          label="Skip weekends"
          on={!!p.TT_SKIP?.includes('WEEKEND')}
          onChange={(on) => set({ TT_SKIP: on ? 'WEEKEND' : undefined })}
        />
      </div>
    </>
  );
}

export function EndMenu({
  point,
  rule,
  day,
  onChange,
  onClose,
}: {
  point: Point;
  rule: string;
  day: string;
  onChange: (rule: string) => void;
  onClose: () => void;
}) {
  const { rule: base, end } = splitEnd(rule);
  const until = end.UNTIL && `${end.UNTIL.slice(0, 4)}-${end.UNTIL.slice(4, 6)}-${end.UNTIL.slice(6, 8)}`;
  const set = (next: Record<string, string>) =>
    onChange(ruleText({ ...ruleParts(base), TT_EXCEPT: end.TT_EXCEPT ?? '', ...next }));
  const stop = (d: string) => set({ UNTIL: d.replaceAll('-', '') });
  return (
    <Popover point={point} onClose={onClose}>
      <div role="menu" aria-label="Ends" className="fly">
        <Pick
          on={!until && !end.COUNT}
          onClick={() => {
            set({});
            onClose();
          }}
        >
          Endlessly
        </Pick>
        <Pick on={!!until} onClick={() => !until && stop(addDays(day, 30))}>
          On a date
        </Pick>
        {until && (
          <div className="own">
            <MonthGrid from={until} min={day} onPick={stop} />
          </div>
        )}
        <Pick on={!!end.COUNT} onClick={() => !end.COUNT && set({ COUNT: '10' })}>
          After a number of times
        </Pick>
        {end.COUNT && (
          <div className="own row">
            <Stepper value={Number(end.COUNT)} onChange={(n) => set({ COUNT: String(n) })} label="Times" />
            <span className="small muted">more times, this one included</span>
          </div>
        )}
      </div>
    </Popover>
  );
}
