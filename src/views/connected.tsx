import { CircleCheck, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { savedSession } from '@/lib/sync';
import { inWindow } from '@/lib/wispr';
import { Title } from '@/ui';

/**
 * Where a sign-in to another app ends when it may have had a window of its own. It needs no sign-in to SmartDay.
 * When it is the window of the app itself, there is nothing to close, and it goes on to the meetings.
 */
export function ConnectedPage() {
  const ok = useSearchParams()[0].get('wispr') === 'yes';
  const go = useNavigate();
  const [home, setHome] = useState(false);
  const open = () => void go(`/meetings?wispr=${ok ? 'yes' : 'no'}`, { replace: true });
  useEffect(() => {
    void savedSession().then((s) => {
      if (s && inWindow()) open();
      else setHome(!!s);
    });
  }, []);
  const Icon = ok ? CircleCheck : TriangleAlert;
  return (
    <main className="signin">
      <div className="stack" style={{ textAlign: 'center', justifyItems: 'center' }}>
        <Icon size={44} color={ok ? 'var(--brand)' : 'var(--sun)'} aria-hidden />
        <Title title={ok ? 'Wispr Flow is connected' : 'That did not work'} />
        <p className="muted">
          {ok
            ? 'Close this window to go back to SmartDay. Your meetings are there.'
            : 'Close this window and connect again from the Meetings page.'}
        </p>
        {home && (
          <button className="btn" onClick={open}>
            Open SmartDay here
          </button>
        )}
      </div>
    </main>
  );
}
