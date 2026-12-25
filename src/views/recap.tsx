import { useLiveQuery } from 'dexie-react-hooks';
import { Copy } from 'lucide-react';
import { useState } from 'react';
import { useData } from '@/data';
import { addDays, dayKey, dayLabel, fromDay, startDay, startOfWeek } from '@/lib/dates';
import { db } from '@/lib/db';
import { displayName } from '@/lib/list-icons';
import { Seg, toast } from '@/ui';

const RANGES = [
  ['today', 'Today'],
  ['yesterday', 'Yesterday'],
  ['week', 'This week'],
  ['last', 'Last week'],
  ['month', 'This month'],
] as [string, string][];
/** A ready-to-paste text of what was done and what is still open. */
export function Recap() {
  const { today, prefs, tasks, look, listOf } = useData();
  const [range, setRange] = useState('week');
  const [listId, setListId] = useState('');
  const [open, setOpen] = useState(true);
  const week = startOfWeek(today, prefs.weekStart);
  const [from, to] = {
    today: [today, today],
    yesterday: [addDays(today, -1), addDays(today, -1)],
    week: [week, addDays(week, 6)],
    last: [addDays(week, -7), addDays(week, -1)],
    month: [
      `${today.slice(0, 7)}-01`,
      addDays(`${today.slice(0, 7)}-01`, 31).slice(0, 7) > today.slice(0, 7)
        ? addDays(`${addDays(`${today.slice(0, 7)}-01`, 31).slice(0, 7)}-01`, -1)
        : today,
    ],
  }[range] as [string, string];
  const done =
    useLiveQuery(
      async () =>
        (
          await db
            .rows('tasks')
            .where('completed_at')
            .between(fromDay(from).toISOString(), fromDay(addDays(to, 1)).toISOString())
            .toArray()
        ).filter((t) => t.status === 2 && !t.deleted_at),
      [from, to],
    ) ?? [];
  const mine = <T extends { list_id: string | null }>(t: T) => !listId || t.list_id === listId;
  const lines: string[] = [`${dayLabel(from, today)} – ${dayLabel(to, today)}`];
  const days = new Map<string, typeof done>();
  for (const t of done.filter(mine).sort((a, b) => a.completed_at!.localeCompare(b.completed_at!))) {
    const k = dayKey(new Date(t.completed_at!));
    days.set(k, [...(days.get(k) ?? []), t]);
  }
  for (const [day, rows] of days)
    lines.push(
      '',
      `Done, ${dayLabel(day, today)}`,
      ...rows.map((t) => `- ${t.title}${listOf(t) ? ` (${displayName(listOf(t)!.name)})` : ''}`),
    );
  const left = tasks.filter((t) => mine(t) && t.kind !== 'note' && startDay(t) && startDay(t)! <= to);
  if (open && left.length)
    lines.push('', 'Still open', ...left.map((t) => `- ${t.title}${t.progress ? ` (${t.progress}%)` : ''}`));
  const text = lines.join('\n');
  return (
    <div className="scroll stack" style={{ alignContent: 'start' }}>
      <div className="row wrap">
        <Seg label="Period" value={range} options={RANGES} onChange={setRange} />
        <select
          className="field"
          style={{ width: 'auto' }}
          aria-label="List"
          value={listId}
          onChange={(e) => setListId(e.target.value)}
        >
          <option value="">Every list</option>
          {[...look.lists.values()].map((l) => (
            <option key={l.id} value={l.id}>
              {displayName(l.name)}
            </option>
          ))}
        </select>
        <label className="row small">
          <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} />
          Include open tasks
        </label>
      </div>
      <textarea
        className="field"
        key={text}
        defaultValue={text}
        aria-label="Recap text"
        style={{ minHeight: '50vh', fieldSizing: 'content' } as never}
        id="recap"
      />
      <button
        className="btn main"
        style={{ justifySelf: 'start' }}
        onClick={() =>
          void navigator.clipboard
            .writeText((document.getElementById('recap') as HTMLTextAreaElement).value)
            .then(() => toast('Copied'))
        }
      >
        <Copy size={16} />
        Copy
      </button>
    </div>
  );
}
