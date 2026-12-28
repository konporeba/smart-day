import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useEscape } from '@/ui';
import { TaskDetail } from './task-detail';

/** A task opened over any page; the address keeps it, so Back closes it. */
export function usePeek(): [string | null, (id: string | null, fresh?: boolean) => void] {
  const [params, setParams] = useSearchParams();
  const address = params.get('task');
  // The router changes the address a moment later. What opens or closes does not wait for that, or it would be
  // seen once more in between, in another place.
  const [ahead, setAhead] = useState<{ from: string | null; to: string | null } | null>(null);
  if (ahead && ahead.from !== address) setAhead(null);
  return [
    ahead?.from === address ? ahead.to : address,
    (id, fresh) => {
      // A fresh one takes its caret from what comes with the address.
      setAhead(fresh || id === address ? null : { from: address, to: id });
      setParams(
        (q) => {
          if (id) q.set('task', id);
          else q.delete('task');
          return q;
        },
        { state: fresh && { fresh: id } },
      );
    },
  ];
}
type Place = {
  /** The later day of a repeating task that it was opened on. */
  day?: string;
  /** Instead of only the address. */
  onOpen?: (id: string, key?: string) => void;
};
export function Peek(place: Place) {
  const [id, open] = usePeek();
  return id && <Panel id={id} open={open} {...place} />;
}
function Panel({ id, open, day, onOpen }: Place & { id: string; open: (id: string | null) => void }) {
  useEscape(() => open(null));
  return (
    <>
      <div className="veil clear" style={{ zIndex: 39 }} onClick={() => open(null)} />
      <div className="peek">
        <TaskDetail
          id={id}
          day={day}
          onClose={() => open(null)}
          onOpen={(to, key) => (onOpen ? onOpen(to, key) : open(to))}
        />
      </div>
    </>
  );
}
