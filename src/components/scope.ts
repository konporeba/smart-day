import type { Data } from '@/data';
import { addDays, lastDay, startDay } from '@/lib/dates';
import type { Task } from '@/lib/types';
import { isWaiting } from '@/lib/waiting';

/** Whether an open task belongs in the list named by the address, e.g. today, list-<id>, tag-<id>. */
export function inScope(t: Task, scope: string, d: Pick<Data, 'today' | 'look' | 'childTags'>): boolean {
  if (scope.startsWith('list-')) return t.list_id === scope.slice(5);
  if (scope.startsWith('tag-')) {
    const id = scope.slice(4);
    return t.tag_ids.some((x) => x === id || d.childTags(id).includes(x));
  }
  if (scope === 'inbox') return !t.list_id || !d.look.lists.has(t.list_id);
  if (d.look.lists.get(t.list_id ?? '')?.hidden_from_smart) return false;
  if (scope === 'all') return true;
  if (scope === 'waiting') return isWaiting(t);
  const a = startDay(t);
  const b = lastDay(t);
  if (!a || !b) return false;
  if (scope === 'today') return a <= d.today && (t.kind !== 'note' || b >= d.today);
  if (scope === 'tomorrow') {
    const day = addDays(d.today, 1);
    return a <= day && b >= day;
  }
  if (scope === 'week') return a <= addDays(d.today, 6) && (t.kind !== 'note' || b >= d.today);
  return false;
}
