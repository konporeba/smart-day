import { CopyCheck } from 'lucide-react';
import { useMemo } from 'react';
import { type Data, useData } from '@/data';
import { fileNew, type Open, type Put } from '@/lib/filing';
import { displayName } from '@/lib/list-icons';
import { undoStep } from '@/lib/store';
import { twinsOf } from '@/lib/twins';
import type { Task } from '@/lib/types';
import { toast } from '@/ui';
import { whenText } from './task-bits';

/** "In Home, #errand" */
function whereTo({ tasks }: Put, { look }: Data, wanted: Open[]): string {
  if (tasks.length > 1) return `${tasks.length} tasks sorted`;
  const t = tasks[0]!;
  const list = wanted.find((w) => w.id === t.id)?.list && look.lists.get(t.list_id ?? '');
  const tags = t.tag_ids.flatMap((id) => look.tags.get(id) ?? []).map((x) => `#${displayName(x.name)}`);
  return [list && `In ${displayName(list.name)}`, ...tags].filter(Boolean).join(', ');
}
/** Has new tasks put away. They are saved already; this follows a moment later, and can be taken back. */
export async function putAway(open: (Open | null)[], data: Data) {
  const wanted = open.filter((x) => !!x);
  if (!wanted.length) return;
  const put = await fileNew(wanted, data).catch((e) => (console.error(e), null));
  if (put) toast(whereTo(put, data, wanted), () => undoStep(put.step));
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
