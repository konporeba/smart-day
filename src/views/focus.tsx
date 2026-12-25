import { useLiveQuery } from 'dexie-react-hooks';
import {
  Coffee,
  Maximize,
  MoreHorizontal,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  SkipForward,
  Square,
  Target,
  Trash2,
  Volume2,
} from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { face, keep, useNow } from '@/components/focus-run';
import { type Prefs, useData } from '@/data';
import { dayKey, dayLabel, time } from '@/lib/dates';
import { build, db } from '@/lib/db';
import {
  begin,
  elapsed,
  endsAt,
  follow,
  hours,
  left,
  pause,
  resume,
  type Run,
  sessionMinutes,
  SHORTEST,
} from '@/lib/focus';
import { SOUNDS } from '@/lib/noise';
import { commit, remove, update } from '@/lib/store';
import type { FocusSession } from '@/lib/types';
import { fold } from '@/lib/views';
import { at, Empty, Menu, Modal, type Point, Popover, Seg, toast } from '@/ui';

type Link = { task_id: string | null; habit_id: string | null; title: string };
const NOTHING: Link = { task_id: null, habit_id: null, title: '' };
const PHASE = { work: 'Focus', short: 'Short break', long: 'Long break' };
type Floating = { requestWindow: (o: { width: number; height: number }) => Promise<Window> };

export function FocusPage() {
  const { prefs, setPrefs, tasks, today } = useData();
  const { run, pomo } = prefs;
  const [params, setParams] = useSearchParams();
  const [mode, setMode] = useState<Run['mode']>(run?.mode ?? 'pomo');
  const [link, setLink] = useState<Link>(NOTHING);
  const [pick, setPick] = useState<Point | null>(null);
  const [sound, setSound] = useState<Point | null>(null);
  const [edit, setEdit] = useState<Partial<FocusSession> | null>(null);
  const [mini, setMini] = useState<Window | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const active = !!run && !run.waiting && run.pausedAt === null;
  const now = useNow(250, active);
  const shown = run ?? begin({ mode, minutes: pomo.work }, now);
  const digits = run
    ? face(run, now)
    : mode === 'pomo'
      ? `${String(pomo.work).padStart(2, '0')}:00`
      : '00:00';

  useEffect(() => {
    document.title = run ? `${digits} · ${PHASE[run.phase]}` : 'Focus · SmartDay';
  }, [digits, run?.phase]);
  useEffect(() => {
    const id = params.get('task');
    const task = id && tasks.find((t) => t.id === id);
    if (!task) return;
    const next = { task_id: task.id, habit_id: null, title: task.title };
    setLink(next);
    if (run) void change((r) => r && { ...r, ...next });
    setParams({}, { replace: true });
  }, [params, tasks]);
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | undefined;
    const ask = () => {
      if (document.visibilityState === 'visible')
        void navigator.wakeLock.request('screen').then(
          (l) => {
            lock = l;
          },
          () => {},
        );
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      document.removeEventListener('visibilitychange', ask);
      void lock?.release();
    };
  }, [active]);

  const change = (fn: (r: Run | null) => Run | null) =>
    setPrefs((p: Partial<Prefs>) => ({ run: fn(p.run ?? null) }));
  const linked: Link = run ?? link;
  const start = () =>
    void change((r) =>
      r?.waiting
        ? { ...r, start: Date.now(), waiting: false, pausedAt: null, pausedMs: 0 }
        : begin({ mode, minutes: pomo.work, ...link }, Date.now()),
    );
  const stop = async () => {
    if (!run) return;
    const end = Date.now();
    const short = run.phase === 'work' && !run.waiting && elapsed(run, end) < SHORTEST;
    const saved = await keep(run, end);
    setLink({ task_id: run.task_id, habit_id: run.habit_id, title: run.title });
    await change(() => null);
    if (saved) toast('Focus saved');
    else if (short) toast('Under a minute, so nothing was saved');
  };
  const skip = () =>
    void change(
      (r) => r && { ...r, ...follow(r, pomo), start: Date.now(), waiting: true, pausedAt: null, pausedMs: 0 },
    );
  const choose = (next: Link) => {
    setLink(next);
    if (run) void change((r) => r && { ...r, ...next });
  };
  const float = async () => {
    const pip = (window as { documentPictureInPicture?: Floating }).documentPictureInPicture;
    if (!pip) return;
    const w = await pip.requestWindow({ width: 230, height: 130 });
    w.addEventListener('pagehide', () => setMini(null));
    setMini(w);
  };
  const controls = (
    <div className="row">
      {!run || run.waiting ? (
        <button className="btn main" style={{ padding: '12px 30px' }} onClick={start}>
          {run?.phase === 'short' || run?.phase === 'long' ? <Coffee size={18} /> : <Play size={18} />}
          {run?.waiting ? `Start ${PHASE[run.phase].toLowerCase()}` : 'Start'}
        </button>
      ) : run.pausedAt === null ? (
        <button
          className="btn main"
          style={{ padding: '12px 26px' }}
          onClick={() => void change((r) => r && pause(r, Date.now()))}
        >
          <Pause size={18} />
          Pause
        </button>
      ) : (
        <button
          className="btn main"
          style={{ padding: '12px 26px' }}
          onClick={() => void change((r) => r && resume(r, Date.now()))}
        >
          <Play size={18} />
          Go on
        </button>
      )}
      {run && !(run.waiting && run.phase === 'work' && run.round === 1) && (
        <button className="btn" style={{ padding: '12px 18px' }} onClick={() => void stop()}>
          <Square size={16} />
          {run.phase === 'work' && !run.waiting ? 'Finish' : 'End'}
        </button>
      )}
      {run?.mode === 'pomo' && run.phase !== 'work' && (
        <button className="icon-btn" aria-label="Skip the break" title="Skip the break" onClick={skip}>
          <SkipForward size={18} />
        </button>
      )}
    </div>
  );
  const part =
    !run || run.waiting
      ? 1
      : run.mode === 'pomo'
        ? left(run, now) / (run.minutes * 60_000)
        : (elapsed(run, now) % 3_600_000) / 3_600_000;
  const R = 46;
  const around = 2 * Math.PI * R;
  return (
    <div className="focus">
      <div className="clock" ref={stage}>
        {!run ? (
          <Seg
            label="Kind of timer"
            value={mode}
            options={[
              ['pomo', 'Pomodoro'],
              ['stopwatch', 'Stopwatch'],
            ]}
            onChange={setMode}
          />
        ) : (
          <span className="chip">
            {PHASE[run.phase]}
            {run.mode === 'pomo' && ` ${run.round} of ${pomo.every}`}
          </span>
        )}
        <button className="btn" onClick={(e) => setPick(at(e))} style={{ maxWidth: '86%' }}>
          <Target size={16} />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {linked.title || 'What are you working on?'}
          </span>
        </button>
        <div className="dial" role="timer" aria-label={`${PHASE[shown.phase]}, ${digits}`}>
          <svg viewBox="0 0 100 100" aria-hidden>
            <linearGradient id="dial" x1="1" x2="0">
              <stop offset="0" stopColor="var(--chart)" />
              <stop offset="1" stopColor="var(--q2)" />
            </linearGradient>
            <circle cx="50" cy="50" r={R} fill="none" stroke="var(--line)" strokeWidth="3" />
            <circle
              cx="50"
              cy="50"
              r={R}
              fill="none"
              stroke={shown.phase === 'work' ? 'url(#dial)' : 'var(--sun)'}
              strokeWidth="3.6"
              strokeLinecap="round"
              strokeDasharray={`${around * part} ${around}`}
              transform="rotate(-90 50 50)"
            />
          </svg>
          <div style={{ textAlign: 'center' }}>
            <div className="digits">{digits}</div>
            {run && endsAt(run) && run.mode === 'pomo' && (
              <span className="muted small">until {time(new Date(endsAt(run)!))}</span>
            )}
            {run?.pausedAt && <span className="muted small">paused</span>}
          </div>
        </div>
        {!run && mode === 'pomo' && (
          <div className="row small" role="group" aria-label="Length">
            {[...new Set([15, 25, 45, 60, pomo.work])]
              .sort((a, b) => a - b)
              .map((m) => (
                <button
                  key={m}
                  className={`chip${m === pomo.work ? ' on' : ''}`}
                  onClick={() => void setPrefs({ pomo: { ...pomo, work: m } })}
                >
                  {m}m
                </button>
              ))}
            <input
              className="field"
              style={{ width: 74, padding: '4px 8px' }}
              type="number"
              min={1}
              max={180}
              aria-label="Minutes"
              value={pomo.work}
              onChange={(e) => {
                const work = Math.max(1, Math.min(180, Number(e.target.value) || 1));
                void setPrefs({ pomo: { ...pomo, work } });
              }}
            />
          </div>
        )}
        {controls}
        <div className="row">
          <button className="btn small" onClick={(e) => setSound(at(e))}>
            <Volume2 size={16} />
            {SOUNDS.find(([k]) => k === pomo.sound)?.[1] ?? 'Silence'}
          </button>
          {document.fullscreenEnabled && (
            <button
              className="icon-btn"
              aria-label="Full screen"
              title="Full screen"
              onClick={() =>
                void (document.fullscreenElement
                  ? document.exitFullscreen()
                  : stage.current?.requestFullscreen())
              }
            >
              <Maximize size={17} />
            </button>
          )}
          {'documentPictureInPicture' in window && (
            <button
              className="icon-btn"
              aria-label="Small floating window"
              title="Small floating window"
              onClick={() => void float()}
            >
              <PictureInPicture2 size={17} />
            </button>
          )}
        </div>
      </div>
      <Records today={today} onEdit={setEdit} link={linked} />
      {mini &&
        createPortal(
          <div
            style={{
              font: '650 34px Geist, system-ui',
              display: 'grid',
              placeItems: 'center',
              height: '100vh',
              margin: -8,
              background: '#151a2d',
              color: '#fff',
              textAlign: 'center',
            }}
          >
            <div>
              {digits}
              <div style={{ fontSize: 13, fontWeight: 500 }}>{linked.title || PHASE[shown.phase]}</div>
              <button
                style={{ marginTop: 6 }}
                onClick={() =>
                  !run || run.waiting
                    ? start()
                    : void change(
                        (r) => r && (r.pausedAt === null ? pause(r, Date.now()) : resume(r, Date.now())),
                      )
                }
              >
                {!run || run.waiting ? 'Start' : run.pausedAt === null ? 'Pause' : 'Go on'}
              </button>
            </div>
          </div>,
          mini.document.body,
        )}
      {pick && <LinkPicker point={pick} onClose={() => setPick(null)} onPick={choose} />}
      {sound && (
        <Menu
          point={sound}
          onClose={() => setSound(null)}
          items={SOUNDS.map(([k, name]) => ({
            label: name,
            on: k === pomo.sound,
            onPick: () => void setPrefs({ pomo: { ...pomo, sound: k } }),
          }))}
        />
      )}
      {edit && <SessionEditor value={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function LinkPicker({
  point,
  onPick,
  onClose,
}: {
  point: Point;
  onPick: (l: Link) => void;
  onClose: () => void;
}) {
  const { tasks, today } = useData();
  const [q, setQ] = useState('');
  const habits =
    useLiveQuery(
      async () => (await db.rows('habits').toArray()).filter((h) => !h.deleted_at && !h.archived_at),
      [],
    ) ?? [];
  const words = fold(q.trim());
  const day = (iso: string | null) => (iso ? iso.slice(0, 10) : '9999');
  const hits = tasks
    .filter((t) => t.kind !== 'note' && fold(t.title).includes(words) && (words || day(t.start_at) <= today))
    .sort((a, b) => day(b.start_at).localeCompare(day(a.start_at)))
    .slice(0, 12);
  const go = (l: Link) => {
    onPick(l);
    onClose();
  };
  return (
    <Popover point={point} onClose={onClose} style={{ width: 300 }}>
      <input
        className="field"
        autoFocus
        placeholder="Find a task or habit"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && hits[0]) go({ task_id: hits[0].id, habit_id: null, title: hits[0].title });
        }}
      />
      <button className="item" onClick={() => go(NOTHING)}>
        Nothing in particular
      </button>
      {hits.map((t) => (
        <button
          key={t.id}
          className="item"
          onClick={() => go({ task_id: t.id, habit_id: null, title: t.title })}
        >
          <Target size={15} />
          {t.title}
        </button>
      ))}
      {habits
        .filter((h) => fold(h.name).includes(words))
        .map((h) => (
          <button
            key={h.id}
            className="item"
            onClick={() => go({ task_id: null, habit_id: h.id, title: h.name })}
          >
            <span>{h.icon ?? '🌱'}</span>
            {h.name}
          </button>
        ))}
    </Popover>
  );
}

function Records({
  today,
  onEdit,
  link,
}: {
  today: string;
  onEdit: (s: Partial<FocusSession>) => void;
  link: Link;
}) {
  const [menu, setMenu] = useState<{ row: FocusSession; point: Point } | null>(null);
  const [max, setMax] = useState(40);
  const rows = useLiveQuery(
    async () =>
      (await db.rows('focus_sessions').orderBy('start_at').reverse().toArray()).filter((s) => !s.deleted_at),
    [],
  );
  const sums = useMemo(() => {
    const all = rows ?? [];
    const now = all.filter((s) => dayKey(new Date(s.start_at)) === today);
    const add = (a: FocusSession[]) => a.reduce((n, s) => n + sessionMinutes(s), 0);
    return [
      ['Rounds today', String(now.filter((s) => s.kind === 'pomo').length)],
      ['Time today', hours(add(now))],
      ['All rounds', all.filter((s) => s.kind === 'pomo').length.toLocaleString('en-GB')],
      ['All time', hours(add(all))],
    ] as const;
  }, [rows, today]);
  const days = new Map<string, FocusSession[]>();
  for (const s of (rows ?? []).slice(0, max)) {
    const k = dayKey(new Date(s.start_at));
    days.set(k, [...(days.get(k) ?? []), s]);
  }
  return (
    <aside className="detail">
      <div className="head">
        <h2 className="grow">Records</h2>
        <button
          className="icon-btn"
          aria-label="Add a record"
          title="Add a record"
          onClick={() => onEdit({ ...link, manual: true })}
        >
          <Plus size={18} />
        </button>
      </div>
      <div className="body">
        <div className="tiles" style={{ gridTemplateColumns: '1fr 1fr' }}>
          {sums.map(([name, v]) => (
            <div
              key={name}
              className="tile"
              style={{ background: 'var(--sunk)', borderRadius: 14, padding: '10px 14px' }}
            >
              <b>{v}</b>
              <span className="muted small">{name}</span>
            </div>
          ))}
        </div>
        {rows && !rows.length && (
          <Empty icon={<Target size={34} />} title="No focus yet">
            Your finished rounds will be listed here.
          </Empty>
        )}
        {[...days].map(([day, list]) => (
          <section key={day} className="group">
            <header>
              {dayLabel(day, today)}
              <span className="muted small">{hours(list.reduce((n, s) => n + sessionMinutes(s), 0))}</span>
            </header>
            {list.map((s) => (
              <div
                key={s.id}
                className="task"
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && onEdit(s)}
                onClick={() => onEdit(s)}
              >
                <div className="grow">
                  <div className="t">{s.title || 'Focus'}</div>
                  <div className="meta">
                    <span>
                      {time(new Date(s.start_at))}–{time(new Date(s.end_at))}
                    </span>
                    <span>{hours(sessionMinutes(s))}</span>
                    {s.manual && <span>added by hand</span>}
                    {s.note && <span style={{ flexBasis: '100%' }}>{s.note}</span>}
                  </div>
                </div>
                <button
                  className="icon-btn"
                  aria-label="More"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenu({ row: s, point: at(e) });
                  }}
                >
                  <MoreHorizontal size={17} />
                </button>
              </div>
            ))}
          </section>
        ))}
        {(rows?.length ?? 0) > max && (
          <button className="btn small" onClick={() => setMax(max + 100)}>
            Show older
          </button>
        )}
        {menu && (
          <Menu
            point={menu.point}
            onClose={() => setMenu(null)}
            items={[
              {
                label: 'Delete',
                bad: true,
                icon: <Trash2 size={16} />,
                onPick: () => {
                  void remove('focus_sessions', menu.row.id);
                  toast('Record deleted', true);
                },
              },
            ]}
          />
        )}
      </div>
    </aside>
  );
}

function SessionEditor({ value, onClose }: { value: Partial<FocusSession>; onClose: () => void }) {
  const { today } = useData();
  const from = value.start_at ? new Date(value.start_at) : new Date(Date.now() - 25 * 60_000);
  const to = value.end_at ? new Date(value.end_at) : new Date();
  const [link, setLink] = useState<Link>({
    task_id: value.task_id ?? null,
    habit_id: value.habit_id ?? null,
    title: value.title ?? '',
  });
  const [pick, setPick] = useState<Point | null>(null);
  const [bad, setBad] = useState('');
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const a = new Date(`${f.get('day')}T${f.get('a')}`);
    const b = new Date(`${f.get('day')}T${f.get('b')}`);
    if (b <= a) b.setDate(b.getDate() + 1);
    if (b.getTime() - a.getTime() > 12 * 3_600_000) {
      setBad('A record can be 12 hours at most.');
      return;
    }
    if (b.getTime() > Date.now() + 60_000) {
      setBad('The end is still in the future.');
      return;
    }
    const patch = {
      ...link,
      note: String(f.get('note')),
      start_at: a.toISOString(),
      end_at: b.toISOString(),
    };
    if (value.id)
      void update('focus_sessions', value.id, {
        ...patch,
        ...(a.getTime() !== from.getTime() - (from.getTime() % 60_000) ||
        b.getTime() !== to.getTime() - (to.getTime() % 60_000)
          ? {}
          : { start_at: value.start_at, end_at: value.end_at }),
      });
    else {
      const row = build('focus_sessions', { ...patch, kind: 'stopwatch', manual: true });
      void commit('Record added', [{ table: 'focus_sessions', id: row.id, patch: row }]);
    }
    onClose();
  };
  return (
    <Modal title={value.id ? 'Focus record' : 'Add a record'} onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <button type="button" className="btn" onClick={(e) => setPick(at(e))}>
          <Target size={16} />
          {link.title || 'Link a task or habit'}
        </button>
        <div className="row wrap">
          <input
            className="field"
            style={{ width: 160 }}
            name="day"
            type="date"
            max={today}
            aria-label="Day"
            defaultValue={dayKey(from)}
            required
          />
          <input
            className="field"
            style={{ width: 110 }}
            name="a"
            type="time"
            aria-label="From"
            defaultValue={time(from)}
            required
          />
          to
          <input
            className="field"
            style={{ width: 110 }}
            name="b"
            type="time"
            aria-label="To"
            defaultValue={time(to)}
            required
          />
        </div>
        <textarea
          className="field"
          name="note"
          placeholder="What did you get done?"
          aria-label="Note"
          defaultValue={value.note ?? ''}
          rows={3}
        />
        {bad && (
          <p role="alert" className="late small">
            {bad}
          </p>
        )}
        <button className="btn main">Save</button>
      </form>
      {pick && <LinkPicker point={pick} onClose={() => setPick(null)} onPick={setLink} />}
    </Modal>
  );
}
