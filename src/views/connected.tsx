import { CircleCheck, TriangleAlert } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { Title } from '@/ui';

/** Where a sign-in to another app ends when it had a window of its own. It needs no sign-in to SmartDay. */
export function ConnectedPage() {
  const ok = useSearchParams()[0].get('wispr') === 'yes';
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
      </div>
    </main>
  );
}
