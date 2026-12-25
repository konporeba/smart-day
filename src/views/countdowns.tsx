import { useLiveQuery } from 'dexie-react-hooks';
import { Archive, MoreHorizontal, PartyPopper, Pencil, Pin, Plus, Trash2 } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { useData } from '@/data';
import { distance, holidays, occurrence, type Unit, UNITS, years } from '@/lib/bigdays';
import { daysBetween, fromDay } from '@/lib/dates';
import { build, db } from '@/lib/db';
import { describeReminder, describeRule, reminderText } from '@/lib/recurrence';
import { commit, remove, update } from '@/lib/store';
import type { Countdown } from '@/lib/types';
import { at, ColorPick, Empty, Menu, Modal, type Point, Title, toast } from '@/ui';

const KINDS: Record<Countdown['kind'], { name: string; icon: string; color: string }> = {
  countdown: { name: 'Countdown', icon: '⏳', color: '#2bb8a6' },
  birthday: { name: 'Birthday', icon: '🎂', color: '#ec7fb4' },
  anniversary: { name: 'Anniversary', icon: '💞', color: '#f06a82' },
  holiday: { name: 'Holiday', icon: '🎉', color: '#e8b931' },
};
const YEARLY = 'FREQ=YEARLY;INTERVAL=1';
export const bigDayText = (c: Countdown, today: string, unit: Unit = 'days') => {
  const day = occurrence(c, today);
  const n = daysBetween(today, day);
  return n === 0 ? 'Today' : `${distance(day, today, unit)} ${n > 0 ? 'to go' : 'ago'}`;
};
export function CountdownsPage() {
  const { today } = useData();
  const [edit, setEdit] = useState<Partial<Countdown> | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [add, setAdd] = useState<Point | null>(null);
  const [menu, setMenu] = useState<{ row: Countdown; point: Point } | null>(null);
  const [old, setOld] = useState(false);
  useEffect(() => {
    document.title = 'Big days · SmartDay';
  }, []);
  const rows = useLiveQuery(
    async () => (await db.rows('countdowns').toArray()).filter((c) => !c.deleted_at),
    [],
  );
  if (!rows) return null;
  const away = (c: Countdown) => {
    const n = daysBetween(today, occurrence(c, today));
    return n < 0 ? 100_000 - n : n;
  };
  const shown = rows
    .filter((c) => !!c.archived_at === old)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || away(a) - away(b));
  const picked = rows.find((c) => c.id === open);
  const items = (c: Countdown) => [
    { label: 'Edit', icon: <Pencil size={16} />, onPick: () => setEdit(c) },
    {
      label: c.pinned ? 'Unpin' : 'Pin to top',
      icon: <Pin size={16} />,
      onPick: () => void update('countdowns', c.id, { pinned: !c.pinned }),
    },
    {
      label: c.archived_at ? 'Bring back' : 'Archive',
      icon: <Archive size={16} />,
      onPick: () => {
        void update('countdowns', c.id, { archived_at: c.archived_at ? null : new Date().toISOString() });
        toast(c.archived_at ? 'Back on the page' : 'Archived', true);
        setOpen(null);
      },
    },
    {
      label: 'Delete',
      bad: true,
      icon: <Trash2 size={16} />,
      onPick: () => {
        void remove('countdowns', c.id);
        toast('Deleted', true);
        setOpen(null);
      },
    },
  ];
  return (
    <>
      <header className="head">
        <Title
          kicker="Big days"
          title={old ? 'Archived days' : 'Worth waiting for.'}
          mark={old ? undefined : 'waiting for.'}
        />
        <button
          className={`icon-btn${old ? ' on' : ''}`}
          aria-label="Archived days"
          onClick={() => setOld(!old)}
        >
          <Archive size={18} />
        </button>
        <button className="btn main" onClick={(e) => setAdd(at(e))}>
          <Plus size={17} />
          Day
        </button>
      </header>
      <div className="scroll">
        {shown.length ? (
          <div className="bigdays">
            {shown.map((c) => {
              const color = c.color ?? KINDS[c.kind].color;
              const age = years(c, today);
              return (
                <div
                  key={c.id}
                  role="button"
                  tabIndex={0}
                  className="bigday"
                  onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && setOpen(c.id)}
                  onClick={() => setOpen(c.id)}
                  style={{
                    background: `linear-gradient(135deg, color-mix(in srgb, ${color} 26%, var(--card)), var(--card) 78%)`,
                    cursor: 'pointer',
                  }}
                >
                  <div className="row">
                    <span style={{ fontSize: '1.5rem' }}>{c.icon ?? KINDS[c.kind].icon}</span>
                    <b className="grow">{c.name}</b>
                    {c.pinned && <Pin size={15} />}
                    <button
                      className="icon-btn"
                      aria-label={`More for ${c.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setMenu({ row: c, point: at(e) });
                      }}
                    >
                      <MoreHorizontal size={17} />
                    </button>
                  </div>
                  <div className="n">{bigDayText(c, today)}</div>
                  <span className="muted small">
                    {fromDay(occurrence(c, today)).toLocaleDateString('en-GB', {
                      weekday: 'short',
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                    })}
                    {age !== null &&
                      (c.kind === 'birthday'
                        ? c.show_age
                          ? `, turns ${age}`
                          : ''
                        : `, ${age} year${age === 1 ? '' : 's'}`)}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <Empty
            icon={<PartyPopper size={40} />}
            title={old ? 'Nothing archived' : 'Something to look forward to?'}
          >
            {!old && 'Add a trip, a birthday or an anniversary with the Day button.'}
          </Empty>
        )}
      </div>
      {add && (
        <Menu
          point={add}
          onClose={() => setAdd(null)}
          items={[
            ...Object.entries(KINDS).map(([kind, k]) => ({
              label: `${k.icon} ${k.name}`,
              onPick: () =>
                setEdit({
                  kind: kind as Countdown['kind'],
                  repeat_rule: kind === 'countdown' ? null : YEARLY,
                  show_age: kind === 'birthday',
                }),
            })),
            'line' as const,
            ...holidays(today).map((h) => ({
              label: `${h.icon} ${h.name}`,
              onPick: () =>
                setEdit({
                  kind: 'holiday',
                  name: h.name,
                  icon: h.icon,
                  day: h.day,
                  repeat_rule: h.yearly ? YEARLY : null,
                }),
            })),
          ]}
        />
      )}
      {menu && <Menu point={menu.point} onClose={() => setMenu(null)} items={items(menu.row)} />}
      {picked && !edit && <BigDay c={picked} onClose={() => setOpen(null)} onEdit={() => setEdit(picked)} />}
      {edit && <Editor value={edit} onClose={() => setEdit(null)} />}
    </>
  );
}
function BigDay({ c, onClose, onEdit }: { c: Countdown; onClose: () => void; onEdit: () => void }) {
  const { today } = useData();
  const [unit, setUnit] = useState<Unit>('days');
  const day = occurrence(c, today);
  const age = years(c, today);
  return (
    <Modal title={KINDS[c.kind].name} onClose={onClose}>
      <div className="stack" style={{ textAlign: 'center', justifyItems: 'center', padding: '10px 0' }}>
        <span style={{ fontSize: '3.4rem' }}>{c.icon ?? KINDS[c.kind].icon}</span>
        <h1>
          <mark>{c.name}</mark>
        </h1>
        <button
          title="Show it another way"
          onClick={() => setUnit(UNITS[(UNITS.indexOf(unit) + 1) % UNITS.length]!)}
          style={{ fontSize: '2.2rem', fontWeight: 700, letterSpacing: '-.035em' }}
        >
          {bigDayText(c, today, unit)}
        </button>
        <span className="muted small">Tap the number to see weeks or months.</span>
        <p>
          {fromDay(day).toLocaleDateString('en-GB', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })}
          {age !== null && c.kind === 'birthday' && c.show_age && (
            <>
              <br />
              turns {age}
            </>
          )}
        </p>
        {day !== c.day && !c.ignore_year && (
          <p className="muted small">
            {distance(c.day, today, 'full')} since{' '}
            {fromDay(c.day).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}
          </p>
        )}
        <p className="muted small">
          {c.repeat_rule ? describeRule(c.repeat_rule) : 'Once'}
          {c.reminders.length > 0 &&
            `. Reminder: ${c.reminders.map((r) => describeReminder(r, true).toLowerCase()).join(', ')}`}
        </p>
        {c.note && <p style={{ whiteSpace: 'pre-wrap' }}>{c.note}</p>}
        <button className="btn" onClick={onEdit}>
          <Pencil size={16} />
          Edit
        </button>
      </div>
    </Modal>
  );
}
function Editor({ value, onClose }: { value: Partial<Countdown>; onClose: () => void }) {
  const { today } = useData();
  const [c, setC] = useState<Countdown>(() =>
    value.id
      ? (value as Countdown)
      : build('countdowns', { day: today, sort_order: Date.now(), reminders: [reminderText(540)], ...value }),
  );
  const [before, setBefore] = useState(1);
  const [clock, setClock] = useState('09:00');
  const set = (p: Partial<Countdown>) => setC({ ...c, ...p });
  const repeat = [
    ['', 'Once'],
    [YEARLY, 'Every year'],
    ['FREQ=MONTHLY;INTERVAL=1', 'Every month'],
    ['FREQ=WEEKLY;INTERVAL=1', 'Every week'],
    ['FREQ=DAILY;INTERVAL=100', 'Every 100 days'],
  ];
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!c.name.trim() || !c.day) return;
    const { updated_at, ...row } = c;
    void updated_at;
    void commit(value.id ? 'Changed' : 'Day added', [
      { table: 'countdowns', id: c.id, patch: { ...row, name: c.name.trim() } },
    ]);
    onClose();
  };
  return (
    <Modal title={value.id ? 'Edit day' : KINDS[c.kind].name} onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <div className="row">
          <input
            className="field"
            style={{ width: 62, textAlign: 'center' }}
            aria-label="Icon (emoji)"
            value={c.icon ?? ''}
            placeholder={KINDS[c.kind].icon}
            onChange={(e) =>
              set({ icon: [...new Intl.Segmenter().segment(e.target.value)].at(-1)?.segment ?? null })
            }
          />
          <input
            className="field grow"
            aria-label="Name"
            placeholder={c.kind === 'birthday' ? 'Whose birthday?' : 'Name'}
            autoFocus
            value={c.name}
            onChange={(e) => set({ name: e.target.value })}
          />
        </div>
        <div className="row wrap">
          <select
            className="field"
            style={{ width: 'auto' }}
            aria-label="Kind"
            value={c.kind}
            onChange={(e) => set({ kind: e.target.value as Countdown['kind'] })}
          >
            {Object.entries(KINDS).map(([k, x]) => (
              <option key={k} value={k}>
                {x.name}
              </option>
            ))}
          </select>
          <input
            className="field"
            style={{ width: 170 }}
            type="date"
            aria-label="Date"
            value={c.day}
            onChange={(e) => set({ day: e.target.value })}
            required
          />
        </div>
        <label className="row">
          Repeats
          <select
            className="field grow"
            value={c.repeat_rule ?? ''}
            onChange={(e) => set({ repeat_rule: e.target.value || null })}
          >
            {repeat.map(([v, n]) => (
              <option key={v} value={v}>
                {n}
              </option>
            ))}
            {c.repeat_rule && !repeat.some(([v]) => v === c.repeat_rule) && (
              <option value={c.repeat_rule}>{describeRule(c.repeat_rule)}</option>
            )}
          </select>
        </label>
        {(c.kind === 'birthday' || c.kind === 'anniversary') && (
          <div className="row wrap small">
            <label className="row">
              <input
                type="checkbox"
                checked={c.ignore_year}
                onChange={(e) => set({ ignore_year: e.target.checked })}
              />
              I don't know the year
            </label>
            {c.kind === 'birthday' && !c.ignore_year && (
              <label className="row">
                <input
                  type="checkbox"
                  checked={c.show_age}
                  onChange={(e) => set({ show_age: e.target.checked })}
                />
                Show the age
              </label>
            )}
          </div>
        )}
        <div className="stack" style={{ gap: 6 }}>
          <span>Reminders</span>
          <div className="row wrap">
            {c.reminders.map((r) => (
              <button
                type="button"
                key={r}
                className="chip on"
                aria-label={`Remove: ${describeReminder(r, true)}`}
                onClick={() => set({ reminders: c.reminders.filter((x) => x !== r) })}
              >
                {describeReminder(r, true)} ×
              </button>
            ))}
          </div>
          <div className="row wrap small">
            <input
              className="field"
              style={{ width: 70 }}
              type="number"
              min={0}
              max={365}
              aria-label="Days before"
              value={before}
              onChange={(e) => setBefore(Math.max(0, Number(e.target.value) || 0))}
            />
            days before, at
            <input
              className="field"
              style={{ width: 110 }}
              type="time"
              aria-label="Time"
              value={clock}
              onChange={(e) => setClock(e.target.value)}
            />
            <button
              type="button"
              className="btn small"
              onClick={() => {
                const [h, m] = clock.split(':').map(Number);
                const r = reminderText(h! * 60 + m! - before * 1440);
                if (!c.reminders.includes(r)) set({ reminders: [...c.reminders, r] });
              }}
            >
              Add
            </button>
          </div>
        </div>
        <ColorPick value={c.color} onChange={(color) => set({ color })} />
        <textarea
          className="field"
          rows={2}
          placeholder="Note"
          aria-label="Note"
          value={c.note}
          onChange={(e) => set({ note: e.target.value })}
        />
        <button className="btn main">Save</button>
      </form>
    </Modal>
  );
}
