import type { Data } from '@/data';
import { close, stillOpen } from '@/lib/tasks';
import type { Task } from '@/lib/types';
import { personOf } from '@/lib/waiting';
import { ask, toast } from '@/ui';

let audio: AudioContext | null = null;
/** A short two-note chime made on the spot. */
export function chime(notes = [660, 880]) {
  try {
    audio ??= new AudioContext();
    notes.forEach((f, i) => {
      const o = audio!.createOscillator();
      const g = audio!.createGain();
      const t = audio!.currentTime + i * 0.09;
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      o.connect(g).connect(audio!.destination);
      o.start(t);
      o.stop(t + 0.3);
    });
  } catch {
    /* No sound is fine. */
  }
}

/** Known without a look at the database, because a sound may only follow a tap at once. */
const hasOpen = (tasks: Task[], steps: Data['steps']) =>
  tasks.some((t) => {
    const s = steps.get(t.id);
    return !!s && s.closed < s.total;
  });
/** Closing a task closes its open steps too, so with any left the owner is asked first. */
async function sure(tasks: Task[], as: string): Promise<boolean> {
  const open = await stillOpen(tasks);
  if (!open.length) return true;
  const names = open
    .sort((a, b) => a.sort_order - b.sort_order)
    .slice(0, 4)
    .map((t) => {
      const who = personOf(t);
      return `“${t.title || 'Untitled'}”${who && ` (waiting for ${who})`}`;
    });
  const rest = open.length - names.length;
  return ask({
    title: open.length === 1 ? '1 step is still open' : `${open.length} steps are still open`,
    text: `${names.join(', ')}${rest ? ` and ${rest} more` : ''}. ${open.length === 1 ? 'It is' : 'They are'} ${as} too.`,
    yes: open.length === 1 ? 'Close both' : 'Close all',
    no: 'Keep it open',
  });
}
/** Marks tasks as done. False when the owner keeps them open after all. */
export async function finish(tasks: Task[], data: Pick<Data, 'prefs' | 'steps'>): Promise<boolean> {
  if (hasOpen(tasks, data.steps) && !(await sure(tasks, 'marked as done'))) return false;
  if (data.prefs.completionSound) chime();
  await close(tasks);
  toast(tasks.length > 1 ? `${tasks.length} tasks done` : 'Done', true);
  return true;
}
/** Marks tasks as won't do. False when the owner keeps them open after all. */
export async function letGo(tasks: Task[], data: Pick<Data, 'steps'>): Promise<boolean> {
  if (hasOpen(tasks, data.steps) && !(await sure(tasks, "marked as won't do"))) return false;
  await close(tasks, -1);
  toast("Marked as won't do", true);
  return true;
}
