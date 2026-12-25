import { Hourglass } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { type Prefs, savePrefs, useData } from '@/data';
import { stableId } from '@/lib/db';
import { afterEnd, clock, elapsed, endsAt, left, record, type Run } from '@/lib/focus';
import { play } from '@/lib/noise';
import { showNotice } from '@/lib/notices';
import { write } from '@/lib/store';
import { toast } from '@/ui';
import { chime } from './task-bits';

export function useNow(ms: number, on = true) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms, on]);
  return now;
}
/** Saves the finished stretch. The id comes from its start, so two devices write the same record once. */
export async function keep(run: Run, end: number): Promise<boolean> {
  const r = record(run, end);
  if (r) await write([{ table: 'focus_sessions', id: stableId(`focus/${run.start}`), patch: r }]);
  return !!r;
}
export const face = (r: Run, now: number) =>
  r.waiting
    ? clock(r.minutes * 60_000)
    : r.mode === 'pomo'
      ? clock(left(r, now))
      : clock(elapsed(r, now), true);

/** Runs on every page: ends phases on time, plays the background sound and shows what is left. */
export function FocusEngine() {
  const { prefs, userId } = useData();
  const { run, pomo } = prefs;
  const active = !!run && !run.waiting && run.pausedAt === null;
  const now = useNow(500, active);
  const path = useLocation().pathname;
  const end = run ? endsAt(run) : null;
  const over = active && end !== null && now >= end;
  useEffect(() => {
    if (!over || !run || end === null) return;
    void (async () => {
      const next = afterEnd(run, pomo, Date.now());
      await keep(run, end);
      await savePrefs(userId, (p: Partial<Prefs>) =>
        p.run?.start === run.start && p.run.phase === run.phase ? { run: next } : {},
      );
      if (Date.now() - end > 90_000) return;
      const text =
        run.phase === 'work' ? 'Focus finished. Time for a break.' : 'Break over. Ready for the next one?';
      chime(run.phase === 'work' ? [523, 659, 784, 1047] : [784, 659]);
      toast(text);
      if (document.hidden)
        void showNotice({ title: text, body: run.title, tag: `focus-${end}`, url: '/focus' });
    })();
  }, [over]);
  useEffect(() => {
    play(active && run!.phase === 'work' ? pomo.sound : 'none');
  }, [active, run?.phase, pomo.sound]);
  if (!run || run.waiting || path === '/focus') return null;
  return (
    <Link className="pill" to="/focus" aria-label={`Focus timer, ${face(run, now)}`}>
      <Hourglass size={16} />
      {face(run, now)}
      {run.pausedAt !== null && ' paused'}
    </Link>
  );
}
