import { useSearchParams } from 'react-router-dom';
import { useEscape } from '@/ui';
import { TaskDetail } from './task-detail';

/** A task opened over any page; the address keeps it, so Back closes it. */
export function usePeek(): [string | null, (id: string | null, fresh?: boolean) => void] {
  const [params, setParams] = useSearchParams();
  return [
    params.get('task'),
    (id, fresh) =>
      setParams(
        (q) => {
          if (id) q.set('task', id);
          else q.delete('task');
          return q;
        },
        { state: fresh && { fresh: id } },
      ),
  ];
}
type Pick = (task: string, key?: string) => void;
/** With `onPick`, a click on another task (`data-task`) turns to it; any other click beside the panel closes it. */
export function Peek({ onPick, left }: { onPick?: Pick; left?: boolean }) {
  const [id, open] = usePeek();
  return id && <Panel id={id} open={open} onPick={onPick} left={left} />;
}
function Panel({
  id,
  open,
  onPick,
  left,
}: {
  id: string;
  open: (id: string | null) => void;
  onPick?: Pick;
  left?: boolean;
}) {
  useEscape(() => open(null));
  return (
    <>
      <div
        className="veil clear"
        style={{ zIndex: 39 }}
        onClick={(e) => {
          const under = document
            .elementsFromPoint(e.clientX, e.clientY)
            .map((el) => el.closest<HTMLElement>('[data-task]'))
            .find(Boolean);
          if (onPick && under) onPick(under.dataset.task!, under.dataset.key);
          else open(null);
        }}
      />
      <div className={`peek${left ? ' left' : ''}`}>
        <TaskDetail id={id} onClose={() => open(null)} onOpen={open} />
      </div>
    </>
  );
}
