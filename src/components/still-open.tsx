import { ListTodo, ListTree, NotebookPen } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useData } from '@/data';
import { startDay } from '@/lib/dates';
import { stillOpen } from '@/lib/next-steps';
import type { Task } from '@/lib/types';
import { isWaiting, stepsText } from '@/lib/waiting';
import { Empty } from '@/ui';
import { PriorityIcon } from './item-icon';
import { usePeek } from './peek';
import { Tick, whenText } from './task-bits';
import { WaitingBit } from './waiting';

/** What came out of the meetings and is not closed yet, by topic. `alone` says so when there is nothing. */
export function StillOpen({ alone }: { alone: boolean }) {
  const data = useData();
  const { today } = data;
  const [, peek] = usePeek();
  const groups = stillOpen(data);
  const n = groups.reduce((sum, g) => sum + g.steps.length, 0);
  if (!n)
    return alone ? (
      <section className="panel">
        <Empty icon={<NotebookPen size={26} />} title="Open a meeting to find its next steps">
          <p>
            Claude finds them in the notes. You choose which ones become your tasks and which ones you only
            follow. Until they are closed, you see them here.
          </p>
        </Empty>
      </section>
    ) : null;
  const row = (t: Task) => {
    const day = startDay(t);
    const when = whenText(t, today);
    return (
      <li key={t.id}>
        <Tick task={t} />
        <button className="name" onClick={() => peek(t.id)}>
          {t.title}
        </button>
        <span className="who-when">
          {t.priority > 0 && <PriorityIcon level={t.priority} size={14} named />}
          <WaitingBit task={t} act short />
          {when && (
            <span className={`check-day${day && day <= today ? (day < today ? ' late' : ' now') : ''}`}>
              {isWaiting(t) && 'Check '}
              {isWaiting(t) && /^(Today|Tomorrow|Yesterday)/.test(when) ? when.toLowerCase() : when}
            </span>
          )}
        </span>
      </li>
    );
  };
  return (
    <section className="panel still-open">
      <h2>
        Still open from your meetings <span className="muted">{n}</span>
      </h2>
      <div className="topics">
        {groups.map(({ topic, steps }) => {
          const far = topic && data.steps.get(topic.id);
          return (
            <section key={topic?.id ?? 'none'}>
              <header>
                {topic ? <ListTree size={16} aria-hidden /> : <ListTodo size={16} aria-hidden />}
                {topic ? (
                  <button className="grow" onClick={() => peek(topic.id)}>
                    {topic.title}
                  </button>
                ) : (
                  <b className="grow">On their own</b>
                )}
                {far && <span className="small muted">{stepsText(far)}</span>}
              </header>
              {far && (
                <i
                  className="how-far"
                  style={{ ['--far' as string]: `${(far.closed / far.total) * 100}%` } as CSSProperties}
                  aria-hidden
                />
              )}
              <ul>{steps.map(row)}</ul>
            </section>
          );
        })}
      </div>
    </section>
  );
}
