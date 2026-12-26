import { Sparkles, TriangleAlert } from 'lucide-react';
import { type ReactNode, useSyncExternalStore } from 'react';
import { askNow, type Chat, onAsk, type Place, type Run, TROUBLES } from '@/lib/ask';
import { onHistory } from '@/lib/store';
import { Answer } from './answer';

export const useTalk = (place?: Place) => useSyncExternalStore(onAsk, () => askNow(place));
let steps = 0;
/** An undo elsewhere may have taken back what was approved here. */
export const useSteps = () =>
  useSyncExternalStore(
    (fn) =>
      onHistory(() => {
        steps += 1;
        fn();
      }),
    () => steps,
  );

/** One question with its answer, also while it is being written. */
export function Exchange({
  chat,
  i,
  run,
  lit = null,
  open,
  onAgain,
  onNew,
  children,
}: {
  chat: Chat;
  /** Which question of the conversation. */
  i: number;
  run: Run | null;
  /** The task that is open beside the conversation. */
  lit?: string | null;
  open: (id: string) => void;
  onAgain: () => void;
  onNew: () => void;
  /** Below a finished answer. */
  children?: ReactNode;
}) {
  const t = chat.turns[i]!;
  const last = i === chat.turns.length - 1;
  const now = last ? run : null;
  return (
    <article>
      <p className="question">{t.question}</p>
      <div className="reply">
        <span className="tile" data-busy={!!now || undefined} aria-hidden>
          <Sparkles size={17} />
        </span>
        <div>
          <Answer turn={t} names={chat.names} writing={now ? now.text : null} lit={lit} open={open} />
          {now && !now.text && (
            <p className="thinking" role="status">
              {now.label}
              <i />
              <i />
              <i />
            </p>
          )}
          {t.trouble && (
            <p className="trouble" role="alert">
              <TriangleAlert size={17} aria-hidden />
              <span>{TROUBLES[t.trouble]}</span>
              {last &&
                !run &&
                (t.trouble === 'too-long' ? (
                  <button className="link" onClick={onNew}>
                    New conversation
                  </button>
                ) : (
                  <button className="link" onClick={onAgain}>
                    Try again
                  </button>
                ))}
            </p>
          )}
          {!now && t.text && children}
        </div>
      </div>
    </article>
  );
}
