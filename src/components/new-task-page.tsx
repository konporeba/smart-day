import { useLayoutEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { Task } from '@/lib/types';
import { ask, useEscape, useMedia } from '@/ui';
import { useDraftTask } from './task-card';
import { TaskDetail } from './task-detail';

const NEW = '?new';
/** Where a task opens: these pages have a panel for it, the others do not. */
export const placeOf = (path: string, id: string) =>
  /^\/(tasks|calendar|matrix)/.test(path) ? { search: `?task=${id}` } : `/tasks/all?task=${id}`;
/** Opens the page for a new task, on a phone. Elsewhere there is room for it beside what is there: then null. */
export function useNewTaskPage(): ((preset?: Partial<Task>) => void) | null {
  const go = useNavigate();
  const phone = useMedia('(max-width: 760px)');
  return phone ? (preset = {}) => go({ search: NEW }, { state: { preset } }) : null;
}
export function NewTaskPage() {
  const { search, key } = useLocation();
  return search === NEW && <Page key={key} />;
}
/** Everything a task can hold, on the whole screen. The address keeps it open: Back closes it, and what was written is added. */
function Page() {
  const go = useNavigate();
  const { pathname: path, state } = useLocation();
  const preset = (state as { preset?: Partial<Task> } | null)?.preset;
  const { draft, begin, drop } = useDraftTask();
  useLayoutEffect(() => begin(preset ?? {}), []);
  const leave = () => go({ search: '' }, { replace: true });
  const cancel = async () => {
    const t = draft?.task;
    const written = t && (draft.text.trim() || t.content.trim() || t.items.length);
    if (written) {
      const sure = await ask({
        ...{ title: 'Discard this task?', text: 'What you have written will be lost.' },
        ...{ yes: 'Discard', no: 'Keep writing', bad: true },
      });
      if (!sure) return;
    }
    drop();
    leave();
  };
  useEscape(leave);
  return (
    draft && (
      <div className="peek">
        <TaskDetail
          id={draft.task.id}
          draft={draft}
          onClose={leave}
          onCancel={() => void cancel()}
          onOpen={(id) => go(placeOf(path, id), { replace: true })}
        />
      </div>
    )
  );
}
