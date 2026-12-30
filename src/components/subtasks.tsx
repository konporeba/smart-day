/** The subtasks of a task on its page: open ones first, each with all that tells it apart below its title. */
import { ChevronRight, CircleCheck } from 'lucide-react';
import { type ReactNode, useSyncExternalStore } from 'react';
import { useData } from '@/data';
import { onPolishing, polishing } from '@/lib/filing';
import type { Task } from '@/lib/types';
import { sortTasks } from '@/lib/views';
import { allClosed, stepsBy, stepsText } from '@/lib/waiting';
import { StepMeta, Tick } from './task-bits';

export function Subtasks({
  task: t,
  kids,
  onOpen,
  onFinish,
  children,
}: {
  task: Task;
  kids: Task[];
  onOpen: (id: string) => void;
  /** Closes the task itself, offered once every subtask is closed. */
  onFinish?: () => void;
  /** The line that adds another one. */
  children: ReactNode;
}) {
  const { look } = useData();
  const busy = useSyncExternalStore(onPolishing, polishing);
  const steps = stepsBy(kids).get(t.id);
  const rows = sortTasks(kids, 'manual', look).sort(
    (a, b) => Number(a.status !== 0) - Number(b.status !== 0),
  );
  return (
    <section className="subs" aria-label="Subtasks">
      <h3>
        Subtasks
        {steps && (
          <span className="count">
            <i aria-hidden>
              <b style={{ width: `${(steps.closed / steps.total) * 100}%` }} />
            </i>
            {stepsText(steps)}
          </span>
        )}
      </h3>
      <div className="box">
        {rows.map((k) => (
          <div key={k.id} className={`sub${k.status ? ' done' : ''}`} onClick={() => onOpen(k.id)}>
            <Tick task={k} />
            <div className="grow">
              {/* The whole row can be pressed; this is what the keyboard reaches. */}
              <button className="name">{k.title || 'Untitled'}</button>
              {busy.has(k.id) ? (
                <span className="busy small" role="status">
                  <i />
                  Claude is polishing it…
                </span>
              ) : (
                <StepMeta task={k} parent={t} />
              )}
            </div>
            <ChevronRight size={16} className="go" aria-hidden />
          </div>
        ))}
        {children}
      </div>
      {onFinish && allClosed(steps) && (
        <div className="all-done" role="status">
          <CircleCheck size={17} />
          <span className="grow">Every step is closed</span>
          <button className="btn small main" onClick={onFinish}>
            Close it
          </button>
        </div>
      )}
    </section>
  );
}
