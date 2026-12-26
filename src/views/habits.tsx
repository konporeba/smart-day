import { useLiveQuery } from 'dexie-react-hooks';
import {
  Annoyed,
  Archive,
  Ban,
  Flame,
  Frown,
  Laugh,
  LayoutGrid,
  Leaf,
  List as ListIcon,
  Meh,
  MoreHorizontal,
  Pencil,
  Plus,
  Smile,
  Trash2,
} from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { chime } from '@/components/task-bits';
import { useData } from '@/data';
import { addDays, dayLabel, fromDay } from '@/lib/dates';
import { build, db, stableId } from '@/lib/db';
import { habitStats, nextCheckin } from '@/lib/habits';
import { iconFor } from '@/lib/list-icons';
import { describeRule, habitDue, ruleParts, ruleText } from '@/lib/recurrence';
import { type Change, commit, create, remove, update } from '@/lib/store';
import type { Checkin, Habit } from '@/lib/types';
import { clockText } from '@/lib/when';
import {
  ask,
  at,
  ColorPick,
  Empty,
  Menu,
  Modal,
  type Point,
  Popover,
  Seg,
  Stepper,
  Title,
  toast,
} from '@/ui';
import { DateField, NameModal, Select } from '@/components/fields';
import { cardColumns, CheckIn, HabitCard } from '@/components/habit-card';
import { HabitIcon, IconPick } from '@/components/item-icon';
import { MonthGrid } from '@/components/month-grid';
import { TimeField } from '@/components/time-field';

const IDEAS: Partial<Habit>[] = [
  { name: 'Drink water', icon: 'droplets', color: '#5b9bf0', kind: 'amount', goal: 8, unit: 'glasses' },
  { name: 'Move for 30 minutes', icon: 'footprints', color: '#f59a5b' },
  { name: 'Read', icon: 'bookOpen', color: '#9b7cf0', kind: 'amount', goal: 20, step: 5, unit: 'pages' },
  { name: 'Lights out by 23:00', icon: 'moon', color: '#7b82f0' },
  {
    name: 'Practise a language',
    icon: 'languages',
    color: '#3fbf85',
    kind: 'amount',
    goal: 15,
    step: 5,
    unit: 'minutes',
  },
  { name: 'Tidy for 10 minutes', icon: 'brush', color: '#e8b931' },
  { name: 'Phone-free evening', icon: 'phoneOff', color: '#ec7fb4' },
  { name: 'Write three lines', icon: 'pen', color: '#b98a6b' },
];
const CODES = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const FACES = [Frown, Annoyed, Meh, Smile, Laugh];
const Face = ({ mood, size }: { mood: number; size: number }) => {
  const Shape = FACES[mood - 1]!;
  return <Shape size={size} />;
};

export function HabitsPage() {
  const { today, prefs } = useData();
  const [day, setDay] = useState(today);
  const [sel, setSel] = useState<string | null>(null);
  const [edit, setEdit] = useState<Partial<Habit> | null>(null);
  const [grid, setGrid] = useState(false);
  const [old, setOld] = useState(false);
  const [ideas, setIdeas] = useState<Point | null>(null);
  const [amount, setAmount] = useState<{ habit: Habit; value: number } | null>(null);
  const taps = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    document.title = 'Habits · SmartDay';
  }, []);
  const rows = useLiveQuery(
    async () => ({
      habits: (await db.rows('habits').toArray())
        .filter((h) => !h.deleted_at)
        .sort((a, b) => a.sort_order - b.sort_order),
      sections: (await db.rows('habit_sections').toArray())
        .filter((s) => !s.deleted_at)
        .sort((a, b) => a.sort_order - b.sort_order),
      checkins: (await db.rows('habit_checkins').toArray()).filter((c) => !c.deleted_at),
    }),
    [],
  );
  const byHabit = useMemo(() => {
    const m = new Map<string, Checkin[]>();
    for (const c of rows?.checkins ?? []) {
      const a = m.get(c.habit_id);
      if (a) a.push(c);
      else m.set(c.habit_id, [c]);
    }
    return m;
  }, [rows]);
  if (!rows) return null;
  const find = (h: Habit, d: string) => byHabit.get(h.id)?.find((c) => c.day === d);
  const put = async (h: Habit, d: string, patch: Partial<Checkin>, label = 'Checked in') => {
    const c = find(h, d);
    await commit(label, [
      {
        table: 'habit_checkins',
        id: c?.id ?? stableId(`${h.id}/${d}`),
        patch: {
          habit_id: h.id,
          day: d,
          goal: h.goal,
          deleted_at: null,
          checked_at: new Date().toISOString(),
          ...patch,
        },
      } as Change,
    ]);
    if (patch.status === 2 && prefs.completionSound) chime([523, 659, 784]);
  };
  const tap = (h: Habit, d: string) => {
    if (d > today) return;
    // Quick taps wait for one another, so that each counts on from what the one before it saved.
    taps.current = taps.current
      .catch(() => {})
      .then(async () => {
        const c = (await db.rows('habit_checkins').where('habit_id').equals(h.id).toArray()).find(
          (x) => x.day === d && !x.deleted_at,
        );
        if (h.kind === 'amount' && !h.auto_log && h.step >= h.goal && !c)
          setAmount({ habit: h, value: h.goal });
        else await put(h, d, nextCheckin(h, c));
      });
  };
  const shown = rows.habits.filter((h) => !!h.archived_at === old);
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const due = (d: string) =>
    rows.habits.filter((h) => !h.archived_at && habitDue(h.repeat_rule, h.start_date, d));
  const known = new Set(rows.sections.map((s) => s.id));
  const groups = [
    {
      id: '',
      name: rows.sections.length ? 'Any time' : '',
      list: shown.filter((h) => !known.has(h.section_id ?? '')),
    },
    ...rows.sections.map((s) => ({
      id: s.id,
      name: s.name,
      list: shown.filter((h) => h.section_id === s.id),
    })),
  ].filter((g) => g.list.length);
  const picked = rows.habits.find((h) => h.id === sel);
  return (
    <div className={`habits${picked ? ' open' : ''}`}>
      <div className="page">
        <header className="head">
          <Title
            kicker={old ? 'Habits' : `Habits · ${dayLabel(day, today)}`}
            title={old ? 'Archived habits' : 'Small steps, every day.'}
            mark={old ? undefined : 'every day.'}
          />
          <button
            className={`icon-btn${old ? ' on' : ''}`}
            aria-label="Archived habits"
            onClick={() => setOld(!old)}
          >
            <Archive size={18} />
          </button>
          <button
            className="icon-btn"
            aria-label={grid ? 'Show as list' : 'Show as cards'}
            onClick={() => setGrid(!grid)}
          >
            {grid ? <ListIcon size={18} /> : <LayoutGrid size={18} />}
          </button>
          <button className="btn main" onClick={(e) => setIdeas(at(e))}>
            <Plus size={17} />
            Habit
          </button>
        </header>
        <div className="scroll">
          <div className="week-strip">
            {week.map((d) => {
              const all = due(d);
              const n = all.filter((h) => find(h, d)?.status === 2).length;
              return (
                <button key={d} onClick={() => setDay(d)} aria-pressed={d === day}>
                  <span className="muted small">
                    {fromDay(d).toLocaleDateString('en-GB', { weekday: 'short' })}
                  </span>
                  <b>{Number(d.slice(8))}</b>
                  <span
                    style={{
                      width: 26,
                      height: 5,
                      borderRadius: 9,
                      background: `linear-gradient(90deg, var(--brand) ${all.length ? (100 * n) / all.length : 0}%, var(--line) 0)`,
                    }}
                  />
                </button>
              );
            })}
          </div>
          {grid ? (
            <div className="habit-cards" style={{ ['--cols' as string]: cardColumns(shown.length) }}>
              {groups.flatMap((g) =>
                g.list.map((h) => (
                  <HabitCard
                    key={h.id}
                    habit={h}
                    checkins={byHabit.get(h.id) ?? []}
                    section={g.id ? g.name : undefined}
                    day={day}
                    open={sel === h.id}
                    onOpen={() => setSel(h.id)}
                    onTap={(d) => tap(h, d)}
                  />
                )),
              )}
            </div>
          ) : (
            groups.map((g) => (
              <section key={g.id} className="group">
                {g.name && (
                  <header>
                    {g.name} <span className="muted small">{g.list.length}</span>
                  </header>
                )}
                {g.list.map((h) => {
                  const s = habitStats(h, byHabit.get(h.id) ?? [], today);
                  const c = find(h, day);
                  return (
                    <div
                      key={h.id}
                      className={`task${sel === h.id ? ' open' : ''}`}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && setSel(h.id)}
                      onClick={() => setSel(h.id)}
                      style={{ alignItems: 'center' }}
                    >
                      <HabitIcon habit={h} tile={38} size={19} />
                      <div className="grow">
                        <div className="t">{h.name}</div>
                        <div className="meta">
                          <span className="row" style={{ gap: 3 }}>
                            <Flame size={13} />
                            {s.streak} in a row
                          </span>
                          <span>{s.total} in total</span>
                          {h.kind === 'amount' && (
                            <span>
                              {c?.value ?? 0}/{h.goal} {h.unit}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="days">
                        {week.map((d) => (
                          <span key={d} className={d === day ? 'on' : undefined}>
                            <CheckIn habit={h} checkin={find(h, d)} day={d} onTap={(x) => tap(h, x)} />
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </section>
            ))
          )}
          {!shown.length && (
            <Empty
              icon={<Leaf size={40} />}
              title={old ? 'No archived habits' : 'Start with one small habit'}
            >
              {!old && 'Pick an idea with the Habit button, or make your own.'}
            </Empty>
          )}
        </div>
      </div>
      {picked && (
        <HabitDetail
          key={picked.id}
          habit={picked}
          checkins={byHabit.get(picked.id) ?? []}
          day={day}
          onDay={setDay}
          onClose={() => setSel(null)}
          onEdit={() => setEdit(picked)}
          onPut={(d, patch) => void put(picked, d, patch)}
          onTap={(d) => tap(picked, d)}
        />
      )}
      {ideas && (
        <Menu
          point={ideas}
          onClose={() => setIdeas(null)}
          items={[
            { label: 'Make my own…', icon: <Plus size={16} />, onPick: () => setEdit({}) },
            'line',
            ...IDEAS.map((x) => ({
              label: x.name!,
              icon: <HabitIcon habit={build('habits', x)} size={16} />,
              onPick: () => setEdit(x),
            })),
          ]}
        />
      )}
      {amount && (
        <Modal title={amount.habit.name} onClose={() => setAmount(null)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const { habit, value } = amount;
              void put(habit, day, { value, status: value >= habit.goal ? 2 : 0 });
              setAmount(null);
            }}
          >
            <div className="row">
              How many {amount.habit.unit}?
              <Stepper
                label="Amount"
                value={amount.value}
                min={0}
                max={99999}
                by={amount.habit.step}
                decimal
                autoFocus
                onChange={(value) => setAmount({ ...amount, value })}
              />
            </div>
            <button className="btn main">Save</button>
          </form>
        </Modal>
      )}
      {edit && (
        <HabitEditor
          value={edit}
          sections={rows.sections}
          last={Math.max(0, ...rows.habits.map((h) => h.sort_order))}
          onClose={() => setEdit(null)}
        />
      )}
    </div>
  );
}
function HabitDetail({
  habit: h,
  checkins,
  day,
  onDay,
  onClose,
  onEdit,
  onPut,
  onTap,
}: {
  habit: Habit;
  checkins: Checkin[];
  day: string;
  onDay: (d: string) => void;
  onClose: () => void;
  onEdit: () => void;
  onPut: (d: string, p: Partial<Checkin>) => void;
  onTap: (d: string) => void;
}) {
  const { today } = useData();
  const [menu, setMenu] = useState<Point | null>(null);
  const s = habitStats(h, checkins, today);
  const c = checkins.find((x) => x.day === day);
  const facts: [string, string | number][] = [
    ['In a row', s.streak],
    ['Longest run', s.best],
    ['Total', s.total],
    ['This month', s.monthDone],
    ['Success', `${s.rate}%`],
  ];
  return (
    <aside className="detail">
      <div className="head">
        <button className="btn small" onClick={onClose}>
          Close
        </button>
        <span className="grow" />
        <button className="icon-btn" aria-label="Edit habit" onClick={onEdit}>
          <Pencil size={17} />
        </button>
        <button className="icon-btn" aria-label="More" onClick={(e) => setMenu(at(e))}>
          <MoreHorizontal size={18} />
        </button>
      </div>
      <div className="body stack" style={{ alignContent: 'start' }}>
        <h1 className="row" style={{ gap: 12 }}>
          <HabitIcon habit={h} tile={44} size={23} />
          <mark>{h.name}</mark>
        </h1>
        <p className="muted">
          {describeRule(h.repeat_rule)}
          {h.reminders.length > 0 && `, reminder at ${h.reminders.join(', ')}`}
        </p>
        {h.quote && <p style={{ fontStyle: 'italic' }}>{h.quote}</p>}
        <div className="row wrap">
          {facts.map(([name, v]) => (
            <div key={name} style={{ background: 'var(--sunk)', borderRadius: 12, padding: '8px 14px' }}>
              <b style={{ fontSize: '1.2rem' }}>{v}</b>
              <div className="muted small">{name}</div>
            </div>
          ))}
        </div>
        {h.target_days > 0 && (
          <div>
            <div className="small muted">
              {Math.min(s.total, h.target_days)} of {h.target_days} days
            </div>
            <div
              style={{
                height: 8,
                borderRadius: 9,
                background: `linear-gradient(90deg, ${h.color ?? 'var(--brand)'} ${Math.min(100, (100 * s.total) / h.target_days)}%, var(--line) 0)`,
              }}
            />
          </div>
        )}
        <MonthGrid
          from={day}
          onPick={(d) => d <= today && onDay(d)}
          marks={new Set(checkins.filter((x) => x.status === 2).map((x) => x.day))}
        />
        <h2>{dayLabel(day, today)}</h2>
        <div className="row wrap">
          <button className={`btn${c?.status === 2 ? '' : ' main'}`} onClick={() => onTap(day)}>
            {c?.status === 2
              ? 'Clear'
              : h.kind === 'amount'
                ? `Add ${h.step}${h.unit === 'times' ? '' : ` ${h.unit}`}`
                : 'Done'}
          </button>
          {h.kind === 'amount' && (
            <Stepper
              label="Amount"
              value={c?.value ?? 0}
              min={0}
              max={99999}
              by={h.step}
              decimal
              whenDone
              onChange={(value) => onPut(day, { value, status: value >= h.goal ? 2 : 0 })}
            />
          )}
          <button className="btn" onClick={() => onPut(day, { status: 1, value: 0 })}>
            <Ban size={15} />
            Not this time
          </button>
        </div>
        <div className="row" role="group" aria-label="Mood" style={{ gap: 4, marginLeft: -6 }}>
          {FACES.map((_, i) => (
            <button
              key={i}
              className={`icon-btn${c?.mood === i + 1 ? ' on' : ''}`}
              aria-label={`Mood ${i + 1} of 5`}
              aria-pressed={c?.mood === i + 1}
              onClick={() => onPut(day, { mood: c?.mood === i + 1 ? null : i + 1 })}
            >
              <Face mood={i + 1} size={23} />
            </button>
          ))}
        </div>
        <textarea
          className="field"
          key={day}
          defaultValue={c?.note ?? ''}
          placeholder="How did it go?"
          aria-label="Note"
          onBlur={(e) => e.target.value !== (c?.note ?? '') && onPut(day, { note: e.target.value })}
        />
        {checkins
          .filter((x) => x.note)
          .sort((a, b) => b.day.localeCompare(a.day))
          .slice(0, 30)
          .map((x) => (
            <p key={x.id} className="small row" style={{ alignItems: 'start', gap: 6 }}>
              <b style={{ flex: 'none' }}>{dayLabel(x.day, today)}</b>
              {x.mood ? <Face mood={x.mood} size={16} /> : null}
              <span>{x.note}</span>
            </p>
          ))}
      </div>
      {menu && (
        <Menu
          point={menu}
          onClose={() => setMenu(null)}
          items={[
            {
              label: h.archived_at ? 'Bring back' : 'Archive',
              icon: <Archive size={16} />,
              onPick: () => {
                void update('habits', h.id, { archived_at: h.archived_at ? null : new Date().toISOString() });
                toast(h.archived_at ? 'Habit is back' : 'Habit archived', true);
                onClose();
              },
            },
            {
              label: 'Delete',
              bad: true,
              icon: <Trash2 size={16} />,
              onPick: async () => {
                const sure = await ask({
                  title: `Delete “${h.name}”?`,
                  text: 'Its history goes with it.',
                  yes: 'Delete habit',
                  bad: true,
                });
                if (!sure) return;
                void remove('habits', h.id);
                toast('Habit deleted', true);
                onClose();
              },
            },
          ]}
        />
      )}
    </aside>
  );
}
function HabitEditor({
  value,
  sections,
  last,
  onClose,
}: {
  value: Partial<Habit>;
  sections: { id: string; name: string }[];
  last: number;
  onClose: () => void;
}) {
  const { today } = useData();
  const [h, setH] = useState<Habit>(() =>
    value.id ? (value as Habit) : build('habits', { start_date: today, sort_order: last + 1024, ...value }),
  );
  const [naming, setNaming] = useState(false);
  const [pick, setPick] = useState<Point | null>(null);
  const set = (p: Partial<Habit>) => setH({ ...h, ...p });
  const p = ruleParts(h.repeat_rule);
  const mode = p.TT_TIMES ? 'times' : p.FREQ === 'WEEKLY' ? 'days' : 'every';
  const days = p.BYDAY?.split(',') ?? CODES;
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!h.name.trim()) return;
    const { id, created_at, updated_at, ...rest } = h;
    void created_at;
    void updated_at;
    void commit(value.id ? 'Changed' : 'Added', [
      { table: 'habits', id, patch: { ...rest, name: h.name.trim() } },
    ]);
    onClose();
  };
  return (
    <Modal title={value.id ? 'Edit habit' : 'New habit'} onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <div className="row">
          <button
            type="button"
            className="tile-btn"
            aria-label="Choose an icon"
            title="Choose an icon"
            onClick={(e) => setPick(at(e))}
          >
            <HabitIcon habit={h} tile={42} size={21} />
          </button>
          <input
            className="field grow"
            aria-label="Name"
            placeholder="Name"
            autoFocus
            value={h.name}
            onChange={(e) => set({ name: e.target.value })}
          />
        </div>
        <ColorPick value={h.color} onChange={(color) => set({ color })} />
        <div className="row">
          How often
          <Select
            grow
            label="How often"
            value={mode}
            options={[
              ['every', 'Every so many days'],
              ['days', 'On chosen weekdays'],
              ['times', 'A number of times a week'],
            ]}
            onChange={(x) =>
              set({
                repeat_rule: {
                  days: 'FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TU,WE,TH,FR',
                  every: 'FREQ=DAILY;INTERVAL=1',
                  times: 'FREQ=WEEKLY;TT_TIMES=3',
                }[x],
              })
            }
          />
        </div>
        {mode === 'every' && (
          <div className="row">
            Every
            <Stepper
              label="Days between"
              value={Number(p.INTERVAL ?? 1)}
              max={365}
              onChange={(n) => set({ repeat_rule: ruleText({ FREQ: 'DAILY', INTERVAL: String(n) }) })}
            />
            days
          </div>
        )}
        {mode === 'times' && (
          <div className="row">
            <Stepper
              label="Times a week"
              value={Number(p.TT_TIMES)}
              max={7}
              onChange={(n) => set({ repeat_rule: `FREQ=WEEKLY;TT_TIMES=${n}` })}
            />
            times a week
          </div>
        )}
        {mode === 'days' && (
          <div className="row wrap">
            {CODES.map((c, i) => (
              <button
                type="button"
                key={c}
                className={`chip${days.includes(c) ? ' on' : ''}`}
                onClick={() => {
                  const n = CODES.filter((x) => (x === c ? !days.includes(c) : days.includes(x)));
                  if (n.length) set({ repeat_rule: `FREQ=WEEKLY;INTERVAL=1;BYDAY=${n.join()}` });
                }}
              >
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i]}
              </button>
            ))}
          </div>
        )}
        <div className="row wrap">
          Goal
          <Seg
            label="Goal"
            value={h.kind}
            options={[
              ['yesno', 'Just do it'],
              ['amount', 'Reach an amount'],
            ]}
            onChange={(kind) => set(kind === 'yesno' ? { kind, goal: 1, step: 1 } : { kind })}
          />
        </div>
        {h.kind === 'amount' && (
          <div className="row wrap">
            <Stepper
              label="Goal amount"
              value={h.goal}
              min={0.1}
              max={99999}
              decimal
              onChange={(goal) => set({ goal })}
            />
            <input
              className="field"
              style={{ width: 110 }}
              aria-label="Unit"
              value={h.unit}
              onChange={(e) => set({ unit: e.target.value })}
            />
            <div className="row small">
              each tap adds
              <Stepper
                label="Each tap adds"
                value={h.step}
                min={0.1}
                max={99999}
                decimal
                onChange={(step) => set({ step })}
              />
            </div>
          </div>
        )}
        <div className="row wrap">
          Reminders
          {h.reminders.map((r) => (
            <button
              type="button"
              key={r}
              className="chip on"
              aria-label={`Remove ${r}`}
              onClick={() => set({ reminders: h.reminders.filter((x) => x !== r) })}
            >
              {r} ×
            </button>
          ))}
          <TimeField
            label="Add a reminder"
            placeholder="Add"
            value={null}
            onChange={(m) => set({ reminders: [...new Set([...h.reminders, clockText(m)])].sort() })}
          />
        </div>
        <div className="row">
          Part of the day
          <Select
            grow
            label="Part of the day"
            value={h.section_id ?? ''}
            options={[
              ['', 'Any time'],
              ...sections.map((s) => [s.id, s.name] as const),
              ['+', 'New…', <Plus key="+" size={16} />],
            ]}
            onChange={(id) => (id === '+' ? setNaming(true) : set({ section_id: id || null }))}
          />
        </div>
        <div className="row wrap">
          <label className="row small">
            Start
            <DateField
              label="Start"
              value={h.start_date}
              onChange={(start_date) => set({ start_date })}
              onClear={() => set({ start_date: null })}
            />
          </label>
          <div className="row small">
            Goal days
            <Stepper
              label="Goal days"
              value={h.target_days}
              min={0}
              max={9999}
              onChange={(target_days) => set({ target_days })}
            />
          </div>
        </div>
        <input
          className="field"
          placeholder="A line to keep you going"
          aria-label="Encouragement"
          value={h.quote}
          onChange={(e) => set({ quote: e.target.value })}
        />
        <button className="btn main">Save</button>
      </form>
      {pick && (
        <Popover point={pick} onClose={() => setPick(null)}>
          <div style={{ width: 316 }}>
            <IconPick
              value={iconFor(h, 'habit')}
              color={h.color}
              onChange={(icon) => {
                set({ icon });
                setPick(null);
              }}
            />
          </div>
        </Popover>
      )}
      {naming && (
        <NameModal
          title="New part of the day"
          onClose={() => setNaming(false)}
          onSave={(name) =>
            void create('habit_sections', { name, sort_order: Date.now() }).then((s) =>
              setH((now) => ({ ...now, section_id: s.id })),
            )
          }
        />
      )}
    </Modal>
  );
}
