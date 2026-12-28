import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronDown, Hourglass, Play } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useData } from '@/data';
import { dateText, dayKey, time } from '@/lib/dates';
import { db } from '@/lib/db';
import { focusOn, hours, sessionMinutes } from '@/lib/focus';
import type { Task } from '@/lib/types';
import { useLoading } from '@/ui';

const SHOWN = 8;
/** How long the owner focused on a task and its subtasks. Opened, it lists each time. */
export function FocusTime({ task: t, kids }: { task: Task; kids: Task[] }) {
  const { today, prefs } = useData();
  const go = useNavigate();
  const [open, setOpen] = useState(false);
  const ids = [t.id, ...kids.map((k) => k.id)];
  const rows = useLiveQuery(
    async () =>
      (await db.rows('focus_sessions').where('task_id').anyOf(ids).toArray())
        .filter((s) => !s.deleted_at)
        .sort((a, b) => b.start_at.localeCompare(a.start_at)),
    [ids.join()],
  );
  useLoading(!rows);
  const { run } = prefs;
  const now = !!run && run.phase === 'work' && !run.waiting && ids.includes(run.task_id ?? '');
  if (!rows?.length && !now) return null;
  const { minutes, below, times } = focusOn(t.id, rows ?? []);
  return (
    <section className="focus-time">
      <div className="row">
        {times > 0 ? (
          <button className="total" aria-expanded={open} onClick={() => setOpen(!open)}>
            <Hourglass size={15} aria-hidden />
            <b>{hours(minutes)}</b> of focus
            <span className="muted">{times === 1 ? 'once' : `${times} times`}</span>
            <ChevronDown size={14} className="fold-mark" aria-hidden />
          </button>
        ) : (
          <span className="total">
            <Hourglass size={15} aria-hidden />
            No focus time yet
          </span>
        )}
        <span className="grow" />
        {now ? (
          <button className="link" onClick={() => go('/focus')}>
            {run.pausedAt === null ? 'Timer is running' : 'Timer is paused'}
          </button>
        ) : (
          t.status === 0 &&
          !t.deleted_at &&
          !run && (
            <button className="link row" onClick={() => go(`/focus?task=${t.id}`)}>
              <Play size={13} aria-hidden />
              Focus
            </button>
          )
        )}
      </div>
      {open && rows && (
        <>
          {below > 0 && <p className="muted">{hours(below)} of it on subtasks</p>}
          <ol>
            {rows.slice(0, SHOWN).map((s) => (
              <li key={s.id}>
                <span className="day">{dateText(dayKey(new Date(s.start_at)), today)}</span>
                <span className="muted">
                  {time(new Date(s.start_at))}–{time(new Date(s.end_at))}
                </span>
                <span className="long">{hours(sessionMinutes(s))}</span>
                {(s.note || s.task_id !== t.id) && (
                  <small className="muted">
                    {[s.task_id !== t.id && kids.find((k) => k.id === s.task_id)?.title, s.note]
                      .filter(Boolean)
                      .join(': ')}
                  </small>
                )}
              </li>
            ))}
          </ol>
          {rows.length > SHOWN && <p className="muted">And {rows.length - SHOWN} earlier</p>}
        </>
      )}
    </section>
  );
}
