import { CopyCheck } from 'lucide-react';
import { useMemo } from 'react';
import { type Data, useData } from '@/data';
import { TROUBLES } from '@/lib/ask';
import { type Open, polish, type Put } from '@/lib/filing';
import { displayName } from '@/lib/list-icons';
import { undoStep } from '@/lib/store';
import { twinsOf } from '@/lib/twins';
import type { Task } from '@/lib/types';
import { toast } from '@/ui';
import { whenText } from './task-bits';

/** "🛒 Buy milk, in Home, #errand" */
function outcome({ tasks }: Put, { look, prefs }: Data, wanted: Open[]): string {
  if (tasks.length > 1) return `${tasks.length} tasks ${prefs.autoWord ? 'polished' : 'sorted'}`;
  const t = tasks[0]!;
  const list = wanted.find((w) => w.id === t.id)?.list && look.lists.get(t.list_id ?? '');
  const tags = t.tag_ids.flatMap((id) => look.tags.get(id) ?? []).map((x) => `#${displayName(x.name)}`);
  const place = [list && `${prefs.autoWord ? 'in' : 'In'} ${displayName(list.name)}`, ...tags];
  const title = t.title.length > 40 ? `${t.title.slice(0, 38).trimEnd()}…` : t.title;
  return [prefs.autoWord && title, ...place].filter(Boolean).join(', ');
}
/** Has new tasks polished and put away. They are saved already; this follows a moment later, and can be taken back. */
export async function finishNew(open: (Open | null)[], data: Data) {
  const wanted = open.filter((x) => !!x);
  if (!wanted.length) return;
  const put = await polish(wanted, data, (why) => {
    // Without a connection there is nothing to be done about it.
    if (data.prefs.autoWord && why !== 'offline')
      toast(`Claude left it as it is. ${why === 'stopped' ? TROUBLES.slow.split('. ')[0] : TROUBLES[why]}`);
  }).catch((e) => (console.error(e), null));
  if (put) toast(outcome(put, data, wanted), () => undoStep(put.step));
}

/** Says that a task like the one being written is there already. */
export function Twins({
  title,
  but,
  onOpen,
}: {
  title: string;
  but?: string;
  onOpen?: (id: string) => void;
}) {
  const { tasks, today, look } = useData();
  const twins = useMemo(() => twinsOf(title, tasks, but).slice(0, 2), [title, tasks, but]);
  const place = (t: Task) =>
    [displayName(look.lists.get(t.list_id ?? '')?.name ?? 'Inbox'), whenText(t, today)]
      .filter(Boolean)
      .join(', ');
  if (!twins.length) return null;
  return (
    <div className="twins" role="status">
      <CopyCheck size={16} aria-hidden />
      <div>
        You already have {twins.length === 1 ? 'a similar task' : 'similar tasks'}:
        {twins.map((t) => (
          <button key={t.id} type="button" disabled={!onOpen} onClick={() => onOpen?.(t.id)}>
            <b>{t.title}</b> <span>{place(t)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
