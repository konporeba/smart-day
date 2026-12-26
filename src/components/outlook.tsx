import { useLiveQuery } from 'dexie-react-hooks';
import { ImagePlus, Pencil, RotateCw } from 'lucide-react';
import { type DragEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useData } from '@/data';
import { addDays, daysBetween, fromDay } from '@/lib/dates';
import { db } from '@/lib/db';
import { compare, type Found, type Gone, type Named, together } from '@/lib/meetings';
import { readScreenshot } from '@/lib/outlook';
import { areaBy } from '@/lib/planner';
import type { Reading } from '@/lib/screenshot';
import { saveMeetings } from '@/lib/tasks';
import { beginAt, clockText } from '@/lib/when';
import { Modal, toast } from '@/ui';
import { DateField, Select } from './fields';
import { useAreas } from './plan-rules';
import { TimeField } from './time-field';

type Picture = { url: string; reading?: Reading; error?: string };
const NEW_LIST = 'new';
const dayText = (day: string) =>
  fromDay(day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const range = (from: number, to: number) => `${clockText(from)}–${clockText(to % 1440)}`;

/** Pictures among what was pasted, dropped or chosen. */
export const picturesIn = (d: { files: FileList | null } | null) =>
  [...(d?.files ?? [])].filter((f) => f.type.startsWith('image/'));

/** Reads pictures of the work calendar and brings SmartDay in line with them, once the owner agrees. */
export function OutlookModal({
  files,
  onFiles,
  onClose,
}: {
  files: File[];
  onFiles: (more: File[]) => void;
  onClose: () => void;
}) {
  const d = useData();
  const { prefs, look, today } = d;
  const [pictures, setPictures] = useState<Picture[]>([]);
  const [shift, setShift] = useState(0);
  const [edits, setEdits] = useState<Record<string, Partial<Named>>>({});
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [drops, setDrops] = useState<Record<string, boolean>>({});
  const [lit, setLit] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const own = useAreas().filter((a) => a.list && a.area === 'meeting');
  const [list, setList] = useState<string>(own[0]?.id ?? NEW_LIST);
  const picker = useRef<HTMLInputElement>(null);

  const read = (i: number, file: File) => {
    const set = (p: Partial<Picture>) =>
      setPictures((all) =>
        all.map((x, n) => (n === i ? { ...x, reading: undefined, error: undefined, ...p } : x)),
      );
    set({});
    readScreenshot(file, today).then(
      (reading) => set({ reading }),
      (e: unknown) => set({ error: e instanceof Error ? e.message : String(e) }),
    );
  };
  const begun = useRef(0);
  useEffect(() => {
    const from = begun.current;
    const more = files.slice(from);
    if (!more.length) return;
    begun.current = files.length;
    setPictures((all) => [...all, ...more.map((f) => ({ url: URL.createObjectURL(f) }))]);
    more.forEach((f, i) => read(from + i, f));
  }, [files]);
  const urls = useRef<string[]>([]);
  urls.current = pictures.map((p) => p.url);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const readings = useMemo(
    () =>
      pictures.map((p): Reading => {
        const r = p.reading ?? { days: [], dated: true, hours: null, meetings: [], folded: [] };
        if (r.dated || !shift) return r;
        const on = (day: string) => addDays(day, shift);
        return {
          ...r,
          days: r.days.map(on),
          folded: r.folded.map(on),
          meetings: r.meetings.map((m) => ({ ...m, day: on(m.day) })),
        };
      }),
    [pictures, shift],
  );
  // The app keeps only open tasks at hand. A meeting that is ticked off must be known here too.
  const closed = useLiveQuery(
    async () => (await db.rows('tasks').where('status').notEqual(0).toArray()).filter((t) => !t.deleted_at),
    [],
  );
  const { found, gone } = useMemo(() => {
    const meetings = together(readings).map((m) => ({ ...m, ...edits[m.id] }));
    return compare(
      meetings,
      readings,
      [...d.tasks, ...(closed ?? [])],
      areaBy(prefs.plan, look.lists),
      new Date(d.now),
    );
  }, [readings, edits, d.tasks, closed, d.now, prefs.plan, look.lists]);
  const undated = pictures.find((p) => p.reading && !p.reading.dated && p.reading.days.length);
  const folded = [...new Set(readings.flatMap((r) => r.folded))];
  const reading = !closed || pictures.some((p) => !p.reading && !p.error);
  const done = pictures.some((p) => p.reading);

  const isOn = (f: Found) => ticks[f.meeting.id] ?? (f.state === 'new' || f.state === 'moved');
  const isOut = (g: Gone) => drops[g.block.key] ?? g.cancelled;
  const chosen = found.filter(isOn);
  const out = gone.filter(isOut);
  const adds = chosen.filter((f) => f.state !== 'moved');
  const n = chosen.length + out.length;
  const save = async () => {
    setSaving(true);
    const spanOf = ({ day, from, to }: Named) => beginAt(day, from, to - from);
    try {
      await saveMeetings(
        {
          add: adds.map(({ meeting: m }) => ({ title: m.title, place: m.place, span: spanOf(m) })),
          move: chosen
            .filter((f) => f.state === 'moved')
            .map((f) => ({ task: f.block!.task, span: spanOf(f.meeting) })),
          remove: out.filter((g) => !g.block.task.repeat_rule).map((g) => g.block.task),
          skip: out.filter((g) => g.block.task.repeat_rule).map((g) => g.block.task),
          list: list === NEW_LIST ? null : list,
        },
        prefs.timedReminders,
      );
      toast(adds.length === n ? `${n} meeting${n === 1 ? '' : 's'} added` : 'Meetings updated', true);
      onClose();
    } finally {
      setSaving(false);
    }
  };
  const choose = (
    <button className={`btn${pictures.length ? '' : ' main'}`} onClick={() => picker.current?.click()}>
      <ImagePlus size={16} />
      {pictures.length ? 'Add another' : 'Choose a picture'}
    </button>
  );
  const drop = {
    onDragOver: (e: DragEvent) => e.preventDefault(),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      onFiles(picturesIn(e.dataTransfer));
    },
  };
  return (
    <Modal title="Meetings from Outlook" onClose={onClose} wide>
      <input
        ref={picker}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          onFiles(picturesIn(e.target));
          e.target.value = '';
        }}
      />
      {!pictures.length ? (
        <div className="outlook-start" {...drop}>
          <ImagePlus size={30} />
          <b>Add a screenshot of your calendar</b>
          <p className="muted small">
            Show the work week in Outlook and take a screenshot with the dates and hours in it. Then paste it
            here with Ctrl+V, drop it, or choose the file. Events that take the whole day are left out.
          </p>
          {choose}
        </div>
      ) : (
        <div className="outlook">
          <section aria-label="Pictures" {...drop}>
            {pictures.map((p, i) => (
              <figure key={p.url} className={p.reading || p.error ? '' : 'busy'}>
                <a href={p.url} target="_blank" rel="noreferrer" title="Open the picture in full size">
                  <img src={p.url} alt="Your calendar" />
                  {found.map(
                    (f, k) =>
                      f.meeting.at &&
                      f.meeting.id.startsWith(`${i}.`) && (
                        <span
                          key={f.meeting.id}
                          className="pin"
                          data-on={isOn(f) || undefined}
                          data-lit={lit === f.meeting.id || undefined}
                          style={{ left: `${f.meeting.at[0] * 100}%`, top: `${f.meeting.at[1] * 100}%` }}
                        >
                          {k + 1}
                        </span>
                      ),
                  )}
                </a>
                {p.error && (
                  <figcaption role="alert">
                    <span className="grow">{p.error}</span>
                    <button className="btn small" onClick={() => read(i, files[i]!)}>
                      <RotateCw size={14} />
                      Try again
                    </button>
                  </figcaption>
                )}
              </figure>
            ))}
            {choose}
          </section>
          <section aria-label="Meetings found">
            {undated && (
              <article className="ask row wrap">
                <span className="grow small">The picture shows no dates. Its first day is</span>
                <DateField
                  label="First day of the picture"
                  value={addDays(undated.reading!.days[0]!, shift)}
                  onChange={(day) => day && setShift(daysBetween(undated.reading!.days[0]!, day))}
                />
              </article>
            )}
            {found.map((f, k) => (
              <Row
                key={f.meeting.id}
                n={k + 1}
                found={f}
                on={isOn(f)}
                onTick={(on) => setTicks((t) => ({ ...t, [f.meeting.id]: on }))}
                onEdit={(p) => setEdits((e) => ({ ...e, [f.meeting.id]: { ...e[f.meeting.id], ...p } }))}
                onLit={(on) => setLit(on ? f.meeting.id : null)}
              />
            ))}
            {gone.map((g) => (
              <Missing
                key={g.block.key}
                gone={g}
                out={isOut(g)}
                onPick={(o) => setDrops((x) => ({ ...x, [g.block.key]: o }))}
              />
            ))}
            {folded.length > 0 && (
              <p className="muted small">
                Outlook hides more meetings on {folded.map(dayText).join(', ')}. Open that day in Outlook and
                add another picture to include them.
              </p>
            )}
            {reading && (
              <p className="reading muted" role="status">
                <i />
                Reading the picture. This can take up to a minute.
              </p>
            )}
            {done && !reading && !found.length && !gone.length && (
              <p className="muted">No meetings with a time in this picture.</p>
            )}
          </section>
        </div>
      )}
      <footer className="outlook-foot">
        <p className="muted small grow">
          Anthropic reads the picture for SmartDay and normally deletes it within 30 days. SmartDay does not
          keep it.
        </p>
        {adds.length > 0 && own.length > 1 && (
          <Select
            label="Add to"
            value={list}
            options={own.map((a) => [a.id, a.name] as const)}
            onChange={setList}
          />
        )}
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
        {pictures.length > 0 && (
          <button className="btn main" disabled={!n || reading || saving} onClick={() => void save()}>
            {!n
              ? 'Nothing to add'
              : adds.length === n
                ? `Add ${n} meeting${n === 1 ? '' : 's'}`
                : `Save ${n} change${n === 1 ? '' : 's'}`}
          </button>
        )}
      </footer>
    </Modal>
  );
}

function note({ meeting: m, state, block }: Found, on: boolean): string {
  const day = block && (block.day === m.day ? '' : `${dayText(block.day)}, `);
  const was = block && `${day}${block.whole ? 'that day, without a time' : range(block.from, block.to)}`;
  if (state === 'same') return 'Already in SmartDay';
  if (state === 'over') return 'Already over';
  if (state === 'cancelled') return 'Cancelled in Outlook';
  if (state === 'maybe')
    return on
      ? `Added next to “${block!.task.title}”`
      : `Is this “${block!.task.title}”, ${was}? Tick to add it too`;
  if (state === 'moved' && block!.whole)
    return on ? 'In SmartDay without a time. It gets this one' : 'Stays without a time';
  if (state === 'moved') return on ? `Moves here from ${was}` : `Stays at ${was}`;
  if (state === 'elsewhere') return on ? `Added next to the one there: ${was}` : `In SmartDay: ${was}`;
  const hard = m.unclear.join(' and ');
  return hard ? `New. The ${hard} ${m.unclear.length > 1 ? 'are' : 'is'} hard to read, please check` : 'New';
}
function Row({
  n,
  found: f,
  on,
  onTick,
  onEdit,
  onLit,
}: {
  n: number;
  found: Found;
  on: boolean;
  onTick: (on: boolean) => void;
  onEdit: (p: Partial<Named>) => void;
  onLit: (on: boolean) => void;
}) {
  const { meeting: m } = f;
  const doubt = f.state === 'maybe' || (f.state === 'new' && m.unclear.length > 0);
  const [open, setOpen] = useState(false);
  const length = m.to - m.from;
  return (
    <article
      className="ask found"
      data-state={f.state}
      data-doubt={doubt || undefined}
      onPointerEnter={() => onLit(true)}
      onPointerLeave={() => onLit(false)}
    >
      <span className="pin" data-on={on || undefined}>
        {n}
      </span>
      <div className="grow">
        {open ? (
          <>
            <input
              className="field"
              aria-label="Title"
              value={m.title}
              onChange={(e) => onEdit({ title: e.target.value })}
            />
            <div className="row wrap when">
              <DateField label="Day" value={m.day} onChange={(day) => day && onEdit({ day })} />
              <TimeField
                label="Start"
                value={m.from}
                onChange={(from) => onEdit({ from, to: Math.min(1440, from + length) })}
              />
              –
              <TimeField
                label="End"
                value={m.to % 1440}
                after={m.from}
                onChange={(to) => onEdit({ to: to > m.from ? to : 1440 })}
              />
            </div>
          </>
        ) : (
          <>
            <b>{m.title}</b>
            <div className="small muted">
              {dayText(m.day)}, {range(m.from, m.to)}
              {m.place && ` · ${m.place}`}
            </div>
          </>
        )}
        <div className="note">{note(f, on)}</div>
      </div>
      {(open || f.state !== 'same') && (
        <button
          className="icon-btn"
          aria-label={`Change ${m.title}`}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Pencil size={15} />
        </button>
      )}
      <label className="box">
        <input
          type="checkbox"
          aria-label={`Use ${m.title}`}
          checked={on}
          onChange={(e) => onTick(e.target.checked)}
        />
      </label>
    </article>
  );
}
function Missing({ gone: g, out, onPick }: { gone: Gone; out: boolean; onPick: (out: boolean) => void }) {
  const { block: b, cancelled } = g;
  const options: [string, boolean][] = [
    ['Keep it', false],
    [b.task.repeat_rule ? 'Skip it this time' : 'Remove it', true],
  ];
  return (
    <article className="ask" data-kind="full">
      <header>
        <b className="grow">{b.task.title}</b>
        <span className="tag">{cancelled ? 'Cancelled' : 'Missing'}</span>
      </header>
      <p className="why">
        {dayText(b.day)}, {range(b.from, b.to)}.{' '}
        {cancelled
          ? 'Outlook shows it as cancelled.'
          : 'In SmartDay, but not in the picture. Was it cancelled?'}
      </p>
      <div className="choices" role="group" aria-label={`What to do with ${b.task.title}`}>
        {options.map(([label, value]) => (
          <button key={label} className="choice" aria-pressed={out === value} onClick={() => onPick(value)}>
            {label}
          </button>
        ))}
      </div>
    </article>
  );
}
