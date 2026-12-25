import { useLiveQuery } from 'dexie-react-hooks';
import {
  Archive,
  Ban,
  Check,
  Flame,
  LayoutGrid,
  Leaf,
  List as ListIcon,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { chime } from '@/components/task-bits';
import { useData } from '@/data';
import { addDays, dayLabel, fromDay } from '@/lib/dates';
import { build, db, stableId } from '@/lib/db';
import { habitStats, nextCheckin } from '@/lib/habits';
import { describeRule, habitDue, ruleParts, ruleText } from '@/lib/recurrence';
import { type Change, commit, create, remove, update } from '@/lib/store';
import type { Checkin, Habit } from '@/lib/types';
import { at, ColorPick, Empty, Menu, Modal, type Point, Title, toast } from '@/ui';
import { MonthGrid } from '@/components/date-picker';

const IDEAS: Partial<Habit>[] = [
  { name: 'Drink water', icon: '💧', color: '#5b9bf0', kind: 'amount', goal: 8, unit: 'glasses' },
  { name: 'Move for 30 minutes', icon: '🏃', color: '#f59a5b' },
  { name: 'Read', icon: '📖', color: '#9b7cf0', kind: 'amount', goal: 20, step: 5, unit: 'pages' },
  { name: 'Lights out by 23:00', icon: '🌙', color: '#7b82f0' },
  {
    name: 'Practise a language',
    icon: '🗣️',
    color: '#3fbf85',
    kind: 'amount',
    goal: 15,
    step: 5,
    unit: 'minutes',
  },
  { name: 'Tidy for 10 minutes', icon: '🧺', color: '#e8b931' },
  { name: 'Phone-free evening', icon: '📵', color: '#ec7fb4' },
  { name: 'Write three lines', icon: '✍️', color: '#b98a6b' },
];
const CODES = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const FACES = ['😞', '😕', '😐', '🙂', '😄'];

export function HabitsPage() {
  const { today, prefs } = useData();
  const [day, setDay] = useState(today);
  const [sel, setSel] = useState<string | null>(null);
  const [edit, setEdit] = useState<Partial<Habit> | null>(null);
  const [grid, setGrid] = useState(false);
  const [old, setOld] = useState(false);
  const [ideas, setIdeas] = useState<Point | null>(null);
  const [amount, setAmount] = useState<Habit | null>(null);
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
    if (h.kind === 'amount' && !h.auto_log && h.step >= h.goal && !find(h, d)) setAmount(h);
    else void put(h, d, nextCheckin(h, find(h, d)));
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
  const Ring = ({ h, d, size = 30 }: { h: Habit; d: string; size?: number }) => {
    const c = find(h, d);
    const part = c?.status === 2 ? 1 : c ? Math.min(1, c.value / (c.goal || 1)) : 0;
    const color = h.color ?? 'var(--brand)';
    return (
      <button
        aria-label={`${h.name}, ${dayLabel(d, today)}: ${c?.status === 2 ? 'done' : c?.status === 1 ? 'not done' : `${c?.value ?? 0} of ${h.goal}`}`}
        onClick={(e) => {
          e.stopPropagation();
          tap(h, d);
        }}
        disabled={d > today}
        style={{
          width: size,
          height: size,
          borderRadius: size / 2.6,
          display: 'grid',
          placeItems: 'center',
          background:
            part === 1
              ? color
              : `linear-gradient(to top, color-mix(in srgb, ${color} 55%, transparent) ${part * 100}%, var(--sunk) 0)`,
          color: h.color ? '#151a2d' : 'var(--brand-ink)',
          opacity: habitDue(h.repeat_rule, h.start_date, d) ? 1 : 0.4,
          border: d === day ? '2px solid var(--ink)' : '2px solid transparent',
        }}
      >
        {part === 1 ? (
          <Check size={size / 2} strokeWidth={3} />
        ) : c?.status === 1 ? (
          <Ban size={size / 2} color="var(--late)" />
        ) : null}
      </button>
    );
  };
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
          <div className="row" style={{ justifyContent: 'space-between', margin: '4px 0 8px' }}>
            {week.map((d) => {
              const all = due(d);
              const n = all.filter((h) => find(h, d)?.status === 2).length;
              return (
                <button
                  key={d}
                  onClick={() => setDay(d)}
                  aria-pressed={d === day}
                  style={{
                    display: 'grid',
                    justifyItems: 'center',
                    gap: 4,
                    padding: '6px 10px',
                    borderRadius: 14,
                    background: d === day ? 'var(--card)' : undefined,
                    boxShadow: d === day ? 'var(--rest)' : undefined,
                  }}
                >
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
          {groups.map((g) => (
            <section key={g.id} className="group">
              {g.name && (
                <header>
                  {g.name} <span className="muted small">{g.list.length}</span>
                </header>
              )}
              <div
                style={
                  grid
                    ? {
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))',
                        gap: 10,
                      }
                    : undefined
                }
              >
                {g.list.map((h) => {
                  const s = habitStats(h, byHabit.get(h.id) ?? [], today);
                  const c = find(h, day);
                  return grid ? (
                    <div
                      key={h.id}
                      className="task"
                      style={{
                        display: 'grid',
                        justifyItems: 'center',
                        textAlign: 'center',
                        gap: 8,
                        margin: 0,
                      }}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSel(h.id)}
                    >
                      <span style={{ fontSize: '1.7rem' }}>{h.icon ?? '🌱'}</span>
                      <b>{h.name}</b>
                      <Ring h={h} d={day} size={48} />
                      <span className="muted small">{s.streak} in a row</span>
                    </div>
                  ) : (
                    <div
                      key={h.id}
                      className={`task${sel === h.id ? ' open' : ''}`}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && setSel(h.id)}
                      onClick={() => setSel(h.id)}
                      style={{ alignItems: 'center' }}
                    >
                      <span style={{ fontSize: '1.4rem' }}>{h.icon ?? '🌱'}</span>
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
                      <div className="row days" style={{ gap: 5 }}>
                        {week.map((d) => (
                          <Ring key={d} h={h} d={d} />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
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
            ...IDEAS.map((x) => ({ label: `${x.icon} ${x.name}`, onPick: () => setEdit(x) })),
          ]}
        />
      )}
      {amount && (
        <Modal title={amount.name} onClose={() => setAmount(null)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const value = Number(new FormData(e.currentTarget).get('v'));
              void put(amount, day, { value, status: value >= amount.goal ? 2 : 0 });
              setAmount(null);
            }}
          >
            <label className="row">
              How many {amount.unit}?
              <input
                className="field"
                name="v"
                type="number"
                step="any"
                min={0}
                defaultValue={amount.goal}
                autoFocus
              />
            </label>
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
        <h1>
          {h.icon} <mark>{h.name}</mark>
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
            {c?.status === 2 ? 'Clear' : h.kind === 'amount' ? `Add ${h.step} ${h.unit}` : 'Done'}
          </button>
          {h.kind === 'amount' && (
            <input
              className="field"
              style={{ width: 90 }}
              type="number"
              step="any"
              aria-label="Amount"
              key={`${day}${c?.value}`}
              defaultValue={c?.value ?? 0}
              onBlur={(e) => {
                const value = Number(e.target.value);
                if (value !== (c?.value ?? 0)) onPut(day, { value, status: value >= h.goal ? 2 : 0 });
              }}
            />
          )}
          <button className="btn" onClick={() => onPut(day, { status: 1, value: 0 })}>
            <Ban size={15} />
            Not this time
          </button>
        </div>
        <div className="row" role="group" aria-label="Mood">
          {FACES.map((f, i) => (
            <button
              key={f}
              aria-label={`Mood ${i + 1} of 5`}
              aria-pressed={c?.mood === i + 1}
              style={{ fontSize: '1.5rem', opacity: c?.mood === i + 1 ? 1 : 0.4 }}
              onClick={() => onPut(day, { mood: c?.mood === i + 1 ? null : i + 1 })}
            >
              {f}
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
            <p key={x.id} className="small">
              <b>{dayLabel(x.day, today)}</b> {x.mood ? FACES[x.mood - 1] : ''} {x.note}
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
              onPick: () => {
                if (confirm(`Delete "${h.name}" and its history?`)) {
                  void remove('habits', h.id);
                  toast('Habit deleted', true);
                  onClose();
                }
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
          <input
            className="field"
            style={{ width: 62, textAlign: 'center' }}
            aria-label="Icon (emoji)"
            value={h.icon ?? ''}
            placeholder="🌱"
            onChange={(e) =>
              set({ icon: [...new Intl.Segmenter().segment(e.target.value)].at(-1)?.segment ?? null })
            }
          />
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
        <label className="row">
          How often
          <select
            className="field grow"
            value={mode}
            onChange={(e) =>
              set({
                repeat_rule: {
                  days: 'FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TU,WE,TH,FR',
                  every: 'FREQ=DAILY;INTERVAL=1',
                  times: 'FREQ=WEEKLY;TT_TIMES=3',
                }[e.target.value]!,
              })
            }
          >
            <option value="every">Every so many days</option>
            <option value="days">On chosen weekdays</option>
            <option value="times">A number of times a week</option>
          </select>
        </label>
        {mode === 'every' && (
          <label className="row">
            Every
            <input
              className="field"
              style={{ width: 80 }}
              type="number"
              min={1}
              max={365}
              value={p.INTERVAL ?? 1}
              onChange={(e) =>
                set({
                  repeat_rule: ruleText({
                    FREQ: 'DAILY',
                    INTERVAL: String(Math.max(1, Number(e.target.value) || 1)),
                  }),
                })
              }
            />
            days
          </label>
        )}
        {mode === 'times' && (
          <label className="row">
            <input
              className="field"
              style={{ width: 80 }}
              type="number"
              min={1}
              max={7}
              value={p.TT_TIMES}
              onChange={(e) =>
                set({
                  repeat_rule: `FREQ=WEEKLY;TT_TIMES=${Math.max(1, Math.min(7, Number(e.target.value) || 1))}`,
                })
              }
            />
            times a week
          </label>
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
        <label className="row">
          Goal
          <select
            className="field grow"
            value={h.kind}
            onChange={(e) =>
              set(e.target.value === 'yesno' ? { kind: 'yesno', goal: 1, step: 1 } : { kind: 'amount' })
            }
          >
            <option value="yesno">Just do it</option>
            <option value="amount">Reach an amount</option>
          </select>
        </label>
        {h.kind === 'amount' && (
          <div className="row wrap">
            <input
              className="field"
              style={{ width: 80 }}
              type="number"
              min={0.1}
              step="any"
              aria-label="Goal"
              value={h.goal}
              onChange={(e) => set({ goal: Number(e.target.value) })}
            />
            <input
              className="field"
              style={{ width: 110 }}
              aria-label="Unit"
              value={h.unit}
              onChange={(e) => set({ unit: e.target.value })}
            />
            <label className="row small">
              each tap adds
              <input
                className="field"
                style={{ width: 80 }}
                type="number"
                min={0.1}
                step="any"
                value={h.step}
                onChange={(e) => set({ step: Number(e.target.value) })}
              />
            </label>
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
          <input
            className="field"
            style={{ width: 120 }}
            type="time"
            aria-label="Add a reminder"
            onBlur={(e) => {
              const v = e.target.value;
              if (v) {
                set({ reminders: [...new Set([...h.reminders, v])].sort() });
                e.target.value = '';
              }
            }}
          />
        </div>
        <label className="row">
          Part of the day
          <select
            className="field grow"
            value={h.section_id ?? ''}
            onChange={(e) => {
              if (e.target.value === '+') {
                const name = prompt('Name')?.trim();
                if (name)
                  void create('habit_sections', { name, sort_order: Date.now() }).then((s) =>
                    set({ section_id: s.id }),
                  );
              } else set({ section_id: e.target.value || null });
            }}
          >
            <option value="">Any time</option>
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
            <option value="+">New…</option>
          </select>
        </label>
        <div className="row wrap">
          <label className="row small">
            Start
            <input
              className="field"
              type="date"
              value={h.start_date ?? ''}
              onChange={(e) => set({ start_date: e.target.value || null })}
            />
          </label>
          <label className="row small">
            Goal days
            <input
              className="field"
              style={{ width: 80 }}
              type="number"
              min={0}
              value={h.target_days}
              onChange={(e) => set({ target_days: Math.max(0, Number(e.target.value) || 0) })}
            />
          </label>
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
    </Modal>
  );
}
