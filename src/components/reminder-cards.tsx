import { useLiveQuery } from 'dexie-react-hooks';
import { AlarmClock, Check, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useData } from '@/data';
import { db } from '@/lib/db';
import { type Notice, showNotice } from '@/lib/notices';
import { areaBy } from '@/lib/planner';
import { renewDevice } from '@/lib/push';
import { due, snooze } from '@/lib/reminders';
import { update } from '@/lib/store';
import { at, Menu, type Point, toast } from '@/ui';
import { chime, finish } from './task-bits';

const KEY = 'sd-rang';
const HOUR = 3_600_000;
/** Rings while the app is open. When it is closed, the server sends the same reminders as notifications. */
export function ReminderCards() {
  const data = useData();
  const go = useNavigate();
  const [cards, setCards] = useState<Notice[]>([]);
  const [later, setLater] = useState<{ card: Notice; point: Point } | null>(null);
  const push = useRef(false);
  const rows = useLiveQuery(
    async () => ({
      habits: (await db.rows('habits').toArray()).filter(
        (h) => !h.deleted_at && !h.archived_at && h.reminders.length,
      ),
      checkins: (await db.rows('habit_checkins').orderBy('day').reverse().limit(400).toArray()).filter(
        (c) => !c.deleted_at,
      ),
    }),
    [],
  );
  const latest = useRef({ data, rows });
  latest.current = { data, rows };
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  useEffect(() => {
    renewDevice().then(
      (s) => {
        push.current = s === 'on';
      },
      () => {
        /* Offline, or the server refused: this app rings by itself. */
      },
    );
  }, []);
  useEffect(() => {
    // Only when this device comes into use: two open devices in different zones must not keep correcting each other.
    const claim = () => {
      const { prefs, setPrefs } = latest.current.data;
      if (document.visibilityState === 'visible' && prefs.timeZone !== zone)
        void setPrefs({ timeZone: zone });
    };
    claim();
    document.addEventListener('visibilitychange', claim);
    return () => document.removeEventListener('visibilitychange', claim);
  }, [zone]);
  useEffect(() => {
    const message = (e: MessageEvent) => {
      if (typeof e.data?.open === 'string' && e.data.open.startsWith('/')) go(e.data.open);
    };
    navigator.serviceWorker?.addEventListener('message', message);
    return () => navigator.serviceWorker?.removeEventListener('message', message);
  }, [go]);
  useEffect(() => {
    const look = () => {
      const { data: d, rows: r } = latest.current;
      if (!r) return;
      const now = Date.now();
      const from = Math.max(Number(localStorage.getItem(KEY)) || now, now - HOUR);
      localStorage.setItem(KEY, String(now));
      // A focus round announces itself.
      const fresh = due(
        {
          ...{ tasks: d.tasks, ...r, run: null, zone },
          ...{ daily: d.prefs.daily, habitNudges: d.prefs.habitNudges },
          evening: d.prefs.features.plan ? d.prefs.evening : null,
          areaOf: areaBy(d.prefs.plan, d.look.lists),
        },
        from,
        now,
      );
      if (!fresh.length) return;
      setCards((old) => [...old.filter((c) => !fresh.some((f) => f.tag === c.tag)), ...fresh].slice(-6));
      if (push.current) return;
      chime([784, 988, 784]);
      if (document.hidden) for (const n of fresh) void showNotice(n);
    };
    look();
    const t = setInterval(look, 10_000);
    return () => clearInterval(t);
  }, [!rows]);
  const open = new Map(data.tasks.map((t) => [t.id, t]));
  const shown = cards.filter((c) => !c.taskId || open.has(c.taskId));
  if (!shown.length) return null;
  const drop = (c: Notice) => setCards((all) => all.filter((x) => x.tag !== c.tag));
  const wait = (c: Notice, minutes: number) => {
    const t = open.get(c.taskId!);
    if (t) void update('tasks', t.id, { reminders: snooze(t, minutes, Date.now(), zone) }, 'Snoozed');
    drop(c);
    toast('I will remind you again');
  };
  const tomorrow = () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(9, 0, 0, 0);
    return Math.round((d.getTime() - Date.now()) / 60_000);
  };
  return (
    <div
      role="alert"
      style={{
        position: 'fixed',
        right: 16,
        top: 'calc(16px + env(safe-area-inset-top))',
        zIndex: 70,
        display: 'grid',
        gap: 10,
        width: 'min(340px, calc(100vw - 32px))',
      }}
    >
      {shown.map((c) => (
        <div
          key={c.tag}
          style={{
            background: 'var(--card)',
            border: '1.5px solid var(--sun)',
            borderRadius: 16,
            padding: 14,
            boxShadow: 'var(--shadow)',
          }}
        >
          <div className="row" style={{ alignItems: 'start' }}>
            <AlarmClock size={18} style={{ color: 'var(--sun)', marginTop: 2, flex: 'none' }} />
            <button
              className="grow"
              style={{ textAlign: 'left' }}
              onClick={() => {
                go(c.url);
                drop(c);
              }}
            >
              <b>{c.title}</b>
              <div className="muted small">{c.body}</div>
            </button>
            <button className="icon-btn" style={{ margin: -8 }} aria-label="Dismiss" onClick={() => drop(c)}>
              <X size={16} />
            </button>
          </div>
          {c.taskId && (
            <div className="row" style={{ marginTop: 10 }}>
              <button
                className="btn main small"
                onClick={() => {
                  void finish([open.get(c.taskId!)!], data);
                  drop(c);
                }}
              >
                <Check size={15} />
                Done
              </button>
              <button className="btn small" onClick={(e) => setLater({ card: c, point: at(e) })}>
                Later…
              </button>
            </div>
          )}
        </div>
      ))}
      {later && (
        <Menu
          point={later.point}
          onClose={() => setLater(null)}
          items={(
            [
              ['In 5 minutes', 5],
              ['In 15 minutes', 15],
              ['In 1 hour', 60],
              ['In 3 hours', 180],
              ['Tomorrow at 9:00', tomorrow()],
            ] as [string, number][]
          ).map(([label, m]) => ({ label, onPick: () => wait(later.card, m) }))}
        />
      )}
    </div>
  );
}
