import { dateText, dayKey, startDay } from '@/lib/dates';
import { describeRule, splitEnd } from '@/lib/recurrence';
import { commit } from '@/lib/store';
import { putOffNote, type Reach, reachOf, redating, removing, trash } from '@/lib/tasks';
import type { Task } from '@/lib/types';
import { choose, toast } from '@/ui';

/** Where a task is after its dates changed; `day` tells the days of a repeating one apart. */
export type Spot = { id: string; day: string | null };

const NAMES: Record<Reach, string> = {
  one: 'Only this one',
  later: 'This and all later ones',
  all: 'All open ones',
};
/** Asks which days of repeating tasks are meant. Undefined when there is only one; null when the owner goes back. */
async function askReach(tasks: Task[], what: 'change' | 'delete'): Promise<Reach | undefined | null> {
  const repeating = tasks.filter((t) => t.repeat_rule);
  const all = (await Promise.all(repeating.map(reachOf))).filter((r) => r?.choices.length);
  const first = all[0];
  if (!first) return undefined;
  const today = dayKey(new Date());
  const one = tasks.length === 1 ? tasks[0]! : null;
  const often = one && describeRule(splitEnd(one.repeat_rule!).rule);
  const hints: Record<Reach, string> = {
    one: dateText(first.day, today),
    later: `From ${dateText(first.day, today)}`,
    all: what === 'delete' ? 'The whole series' : `From ${dateText(first.first, today)}`,
  };
  return choose<Reach>({
    title: what === 'delete' ? 'Delete a repeating task' : 'Change a repeating task',
    text: one
      ? `“${one.title || 'Untitled'}” repeats ${often![0]!.toLowerCase()}${often!.slice(1)}.`
      : `${all.length} of these ${tasks.length} tasks ${all.length === 1 ? 'repeats' : 'repeat'}.`,
    options: (one ? first.choices : (['one', 'all'] as const)).map((value) => ({
      value,
      name: NAMES[value],
      hint: one ? hints[value] : '',
    })),
    yes: what === 'delete' ? 'Delete' : 'Change',
    bad: what === 'delete',
  });
}

const moment = (iso: string | null) => (iso ? Date.parse(iso) : 0);
/** Whether a change gives a repeating task other dates. A rule that is set by hand is for all of them anyway. */
function redates(t: Task, patch: Partial<Task>): boolean {
  const next = { ...t, ...patch };
  if (!t.repeat_rule) return false;
  if (next.start_at && (next.repeat_rule !== t.repeat_rule || next.repeat_from !== t.repeat_from))
    return false;
  return (
    moment(next.start_at) !== moment(t.start_at) ||
    moment(next.due_at) !== moment(t.due_at) ||
    next.all_day !== t.all_day
  );
}
/** Saves other dates, and says so. For a repeating task it first asks which days that is for; null when the owner goes back. */
export async function saveDates(
  tasks: Task[],
  patch: Partial<Task> | ((t: Task) => Partial<Task>),
  text: string,
): Promise<Spot | null> {
  const of = (t: Task) => (typeof patch === 'function' ? patch(t) : patch);
  const asks = tasks.filter((t) => redates(t, of(t)));
  const reach = asks.length ? await askReach(tasks.length > 1 ? tasks : asks, 'change') : undefined;
  if (reach === null) return null;
  const made = await Promise.all(tasks.map((t) => redating(t, of(t), asks.includes(t) ? reach : undefined)));
  await commit(
    text,
    made.flatMap((m) => m.changes),
  );
  const own = made[0]!;
  // A task put off again also hears how often that was.
  const note = tasks.length === 1 && own.id === tasks[0]!.id ? await putOffNote(tasks[0]!) : null;
  toast(note ? `${text}. ${note}` : text, true);
  return own;
}
/** Moves tasks to Trash. Of a repeating one it can be only some days. Returns what went; null when the owner goes back. */
export async function deleteTasks(tasks: Task[]): Promise<Reach | null> {
  const reach = await askReach(tasks, 'delete');
  if (reach === null) return null;
  if (!reach || reach === 'all') {
    await trash(tasks);
    toast('Moved to Trash', true);
    return 'all';
  }
  const made = await Promise.all(tasks.map((t) => removing(t, reach)));
  await commit('Deleted', made.flat());
  const day = dateText(startDay(tasks[0]!)!);
  toast(tasks.length > 1 ? 'Deleted' : reach === 'one' ? `${day} deleted` : `Deleted from ${day}`, true);
  return reach;
}
