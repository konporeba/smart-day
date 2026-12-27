/** Follow-ups on the page: who has them, and what the owner does when it is time to check. */
import {
  CalendarClock,
  CalendarDays,
  Check,
  CircleCheck,
  UserRound,
  UserRoundCheck,
  UserRoundClock,
  UserRoundPlus,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { type Data, useData } from '@/data';
import { addDays, dateText, fromDay, moveToDay, startDay } from '@/lib/dates';
import { db } from '@/lib/db';
import { askAgain, setMany } from '@/lib/tasks';
import type { Task } from '@/lib/types';
import { fold } from '@/lib/views';
import {
  askedOf,
  askedText,
  CHECK_AFTER,
  isWaiting,
  people,
  personOf,
  samePerson,
  waitingFor,
  waitingText,
  workdaysOn,
} from '@/lib/waiting';
import { at, type MenuItem, MenuItems, type Point, Popover, toast } from '@/ui';
import { DatePicker } from './date-picker';
import { finish } from './finish';
import { saveDates, type Spot } from './reach';

/** What letting a task wait for someone changes in it. */
export const waits = (
  t: Pick<Task, 'start_at'>,
  who: string,
  { prefs, today }: Pick<Data, 'prefs' | 'today'>,
) => waitingFor(t, who, { workDays: prefs.plan.workDays, today, reminders: prefs.allDayReminders });
/** Hands tasks to someone, or takes them back when there is no name. */
export async function handTo(tasks: Task[], who: string, data: Pick<Data, 'prefs' | 'today'>) {
  const first = tasks[0];
  if (!first) return;
  const patch = (t: Task) => waits(t, who, data);
  const { waiting_for: name, start_at } = patch(first);
  await setMany(tasks, patch, name ? `Waiting for ${name}` : 'Now mine');
  const one = tasks.length === 1;
  const check = one && start_at ? `. Check on ${dateText(start_at.slice(0, 10), data.today)}` : '';
  toast(
    name
      ? `${one ? '' : `${tasks.length} tasks `}${one ? 'Waiting' : 'wait'} for ${name}${check}`
      : one
        ? 'It is yours now'
        : `${tasks.length} tasks are yours now`,
    true,
  );
}

type Kind = 'all' | 'days' | 'date' | 'person';
/**
 * The menus of a follow-up: everything that can be done about it, or only the days to ask again on. `onMoved` hears
 * where a repeating one is after its date changed.
 */
export function useWaiting(
  t: Task,
  { onMoved, onDone }: { onMoved?: (to: Spot) => void; onDone?: () => void } = {},
) {
  const data = useData();
  const { prefs, today, asks } = data;
  const [open, setOpen] = useState<{ kind: Kind; point: Point } | null>(null);
  const close = () => setOpen(null);
  const who = personOf(t);
  const again = async (patch: Partial<Task>) => {
    const day = startDay({ ...t, ...patch });
    const text = !day
      ? 'Date cleared'
      : `Check again ${day === addDays(today, 1) ? 'tomorrow' : `on ${dateText(day, today)}`}`;
    if (!t.repeat_rule && day) {
      await askAgain(t, patch);
      return toast(text, true);
    }
    // Of a repeating one it can be only this time.
    const to = await saveDates([t], patch, text);
    if (to) onMoved?.(to);
  };
  const days = [
    ['Tomorrow', addDays(today, 1)],
    [`In ${CHECK_AFTER} workdays`, workdaysOn(prefs.plan.workDays, today)],
    ['In a week', addDays(today, 7)],
  ] as const;
  const later = (kind: Kind) => () => open && setOpen({ kind, point: open.point });
  const notYet: MenuItem[] = [
    ...days.map(([label, day]) => ({
      label,
      hint: fromDay(day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }),
      icon: <CalendarClock size={17} />,
      onPick: () => void again(moveToDay(t, day)),
    })),
    { label: 'Pick a date…', icon: <CalendarDays size={17} />, onPick: later('date') },
  ];
  const n = askedOf(asks, t);
  const menus = !open ? null : open.kind === 'date' ? (
    <DatePicker
      point={open.point}
      value={t}
      title={t.title}
      skip={[t.id]}
      onClose={close}
      onSave={(w) => void again(w)}
    />
  ) : open.kind === 'person' ? (
    <PersonPicker
      point={open.point}
      value={who}
      onClose={close}
      onPick={(name) => void handTo([t], name, data)}
    />
  ) : (
    <Popover point={open.point} onClose={close}>
      <div className="task-menu" role="menu">
        {open.kind === 'all' && (
          <>
            <p className="muted small count">
              Waiting for {who}
              {n > 0 && `, ${askedText(n)}`}
            </p>
            <MenuItems
              onClose={close}
              items={[
                {
                  label: 'Closed',
                  icon: <CircleCheck size={17} />,
                  onPick: () => void finish([t], data).then((yes) => yes && onDone?.()),
                },
                {
                  label: 'Now mine',
                  icon: <UserRoundCheck size={17} />,
                  onPick: () => void handTo([t], '', data),
                },
                { label: 'Someone else…', icon: <UserRoundPlus size={17} />, onPick: later('person') },
              ]}
            />
          </>
        )}
        <h3>Not yet? Check again</h3>
        <MenuItems onClose={close} items={notYet} />
      </div>
    </Popover>
  );
  return { show: (kind: Kind, point: Point) => setOpen({ kind, point }), menus };
}

/** Who a task waits for, in its row. `act` makes it a button for what can be done about it. */
export function WaitingBit({ task: t, act, short }: { task: Task; act?: boolean; short?: boolean }) {
  const { asks, today } = useData();
  const { show, menus } = useWaiting(t);
  const who = personOf(t);
  if (!who) return null;
  const open = t.status === 0 && !t.deleted_at;
  const n = open ? askedOf(asks, t) : 0;
  const text = (
    <>
      <UserRoundClock size={12} aria-hidden />
      <span className="clip">{short ? who : open ? `Waiting for ${who}` : who}</span>
      {n > 0 && !short && <span className="asked">{askedText(n)}</span>}
    </>
  );
  if (!act || !open)
    return (
      <span className="wait" aria-label={short ? `Waiting for ${who}` : undefined}>
        {text}
      </span>
    );
  return (
    <>
      <button
        className="wait"
        title={waitingText(t, n, today)}
        aria-label={`${waitingText(t, n, today)}: ${t.title}`}
        aria-haspopup="menu"
        onClick={(e) => {
          e.stopPropagation();
          show('all', at(e));
        }}
      >
        {text}
      </button>
      {/* What happens in a menu is not a press on the row it was opened from. */}
      <span style={{ display: 'contents' }} onClick={(e) => e.stopPropagation()}>
        {menus}
      </span>
    </>
  );
}
/** On an open follow-up: who has it, and what came of asking. */
export function WaitingBanner({
  task: t,
  onMoved,
  onDone,
}: {
  task: Task;
  onMoved?: (to: Spot) => void;
  onDone?: () => void;
}) {
  const data = useData();
  const { show, menus } = useWaiting(t, { onMoved, onDone });
  const [who, ...rest] = waitingText(t, askedOf(data.asks, t), data.today).split(', ');
  const more = rest.join(', ');
  return (
    <div className="waiting" role="group" aria-label={who}>
      <UserRoundClock size={18} aria-hidden />
      <button className="grow" title="Someone else has it?" onClick={(e) => show('person', at(e))}>
        <b>{who}</b>
        {more && <span className="small">{more[0]!.toUpperCase() + more.slice(1)}</span>}
      </button>
      <div className="row">
        <button
          className="btn small main"
          onClick={() => void finish([t], data).then((yes) => yes && onDone?.())}
        >
          Closed
        </button>
        <button className="btn small" aria-haspopup="menu" onClick={(e) => show('days', at(e))}>
          Not yet
        </button>
        <button className="btn small" onClick={() => void handTo([t], '', data)}>
          Now mine
        </button>
      </div>
      {menus}
    </div>
  );
}

/** Chooses who has a task: someone who has others, or a new name. */
export function PersonPicker({
  point,
  value,
  more = [],
  own = 'Now mine',
  onPick,
  onClose,
}: {
  point: Point;
  /** Who has it now; null when it is the owner's own, and empty when several people have some of them. */
  value: string | null;
  /** Others to choose from, before those who have tasks. */
  more?: string[];
  /** What it is called when nobody else has it. */
  own?: string;
  onPick: (who: string) => void;
  onClose: () => void;
}) {
  const { tasks } = useData();
  const [q, setQ] = useState('');
  const [past, setPast] = useState<Task[]>([]);
  useEffect(() => {
    // Those who have nothing open now, but had something lately.
    void db
      .rows('tasks')
      .where('completed_at')
      .above('')
      .reverse()
      .limit(1000)
      .toArray()
      .then((rows) => setPast(rows.filter((t) => isWaiting(t) && !t.deleted_at)));
  }, []);
  const name = q.trim().replace(/\s+/g, ' ');
  const have = people([...tasks, ...past.map((t) => ({ ...t, status: 0 as const }))]);
  const all = [...more, ...have.filter((p) => !more.some((m) => samePerson(m, p)))];
  const hits = all.filter((p) => fold(p).includes(fold(name))).slice(0, 8);
  const known = all.find((p) => samePerson(p, name));
  const pick = (who: string) => {
    onPick(who);
    onClose();
  };
  return (
    <Popover point={point} onClose={onClose}>
      <input
        className="field"
        autoFocus
        aria-label="Who has it"
        placeholder="Who has it?"
        autoCapitalize="words"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        // What was typed, not the first of the names below: a short name can begin a longer one.
        onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && name && pick(known ?? name)}
      />
      {name && !known && (
        <button className="item" onClick={() => pick(name)}>
          <UserRoundPlus size={16} />
          <span className="grow">{name}</span>
        </button>
      )}
      {hits.map((p) => {
        const on = !!value && samePerson(p, value);
        return (
          <button key={p} className={`item${on ? ' on' : ''}`} aria-pressed={on} onClick={() => pick(p)}>
            <UserRound size={16} />
            <span className="grow">{p}</span>
            {on && <Check size={15} />}
          </button>
        );
      })}
      {value !== null && (
        <>
          <hr />
          <button className="item" onClick={() => pick('')}>
            <UserRoundCheck size={16} />
            <span className="grow">{own}</span>
          </button>
        </>
      )}
    </Popover>
  );
}
