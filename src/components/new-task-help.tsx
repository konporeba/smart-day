import { CopyCheck } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { type Data, useData } from '@/data';
import { type NoAnswer, TROUBLES } from '@/lib/ask';
import { type Open, polish, type Put } from '@/lib/filing';
import { displayName } from '@/lib/list-icons';
import { undoStep } from '@/lib/store';
import { twinsOf } from '@/lib/twins';
import type { Task } from '@/lib/types';
import { askedAbout, askingAbout, stillUnsorted } from '@/lib/unsorted';
import { toast } from '@/ui';
import { whenText } from './task-bits';

/** "🛒 Buy milk, in Home, #errand", or "🛒 Buy milk, left in Inbox, no tag fits" */
function outcome({ tasks, placed }: Put, { look, prefs }: Data, wanted: Open[]): string {
  if (tasks.length > 1) return `${tasks.length} tasks ${prefs.autoWord ? 'polished' : 'sorted'}`;
  const t = tasks[0]!;
  const open = prefs.autoFile ? wanted.find((w) => w.id === t.id) : undefined;
  const list = open?.list && displayName(look.lists.get(t.list_id ?? '')?.name ?? 'Inbox');
  const tags = t.tag_ids.flatMap((id) => look.tags.get(id) ?? []).map((x) => `#${displayName(x.name)}`);
  const where = list && `${placed.includes(t.id) ? 'in' : 'left in'} ${list}`;
  const place = [where, ...tags, open?.tags && !tags.length && look.tags.size > 0 && 'no tag fits'];
  const title = t.title.length > 40 ? `${t.title.slice(0, 38).trimEnd()}…` : t.title;
  const said = [prefs.autoWord && title, ...place].filter(Boolean).join(', ');
  return said && said[0]!.toUpperCase() + said.slice(1);
}
/** Has new tasks polished and put away. They are saved already; this follows a moment later, and can be taken back. */
export async function finishNew(open: (Open | null)[], data: Data, again = false) {
  const wanted = open.filter((x) => !!x);
  if (!wanted.length) return;
  await askingAbout(wanted);
  let left: string[] = [];
  let trouble: NoAnswer['trouble'] | undefined;
  const put = await polish(wanted, data, (why, without) => {
    [trouble, left] = [why, without];
    if (again) return;
    const { autoFile, autoWord } = data.prefs;
    if (why === 'offline') {
      if (autoFile && wanted.some((w) => w.list)) toast('Added. AI sorts it when the connection is back');
    } else if (autoFile || autoWord)
      toast(`Claude left it as it is. ${why === 'stopped' ? TROUBLES.slow.split('. ')[0] : TROUBLES[why]}`);
  }).catch((e) => {
    console.error(e);
    [trouble, left] = ['failed', wanted.map((w) => w.id)];
    return null;
  });
  askedAbout(wanted, left, trouble);
  if (put) toast(outcome(put, data, wanted), () => undoStep(put.step));
}

const EVERY = 5 * 60_000;
/** Asks again about new tasks that got no answer: at the start, when the connection or the owner is back, and now and then. */
export function useUnsorted() {
  const data = useData();
  const live = useRef(data);
  live.current = data;
  useEffect(() => {
    const look = async () => {
      if (!navigator.onLine || document.hidden) return;
      const left = await stillUnsorted();
      if (left.length) await finishNew(left, live.current, true);
    };
    const wake = () => void look().catch(console.error);
    wake();
    const timer = setInterval(wake, EVERY);
    addEventListener('online', wake);
    document.addEventListener('visibilitychange', wake);
    return () => {
      clearInterval(timer);
      removeEventListener('online', wake);
      document.removeEventListener('visibilitychange', wake);
    };
  }, []);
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
