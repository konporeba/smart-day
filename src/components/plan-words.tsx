import { Check, Sparkles, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useData } from '@/data';
import { NoAnswer, TROUBLES } from '@/lib/ask';
import { guess, keptGuesses, missing, usable } from '@/lib/guesses';
import type { Plan } from '@/lib/planner';
import { hear, meaning, type Outcome, type Request } from '@/lib/requests';
import type { Task } from '@/lib/types';
import { useMedia } from '@/ui';
import type { Arrival } from '@/views/ask';
import { SayBox } from './say-box';

const troubleOf = (e: unknown) => {
  if (e instanceof NoAnswer) return e.trouble;
  console.error(e);
  return 'failed';
};

/** What is being said to the plan. It lives in the page, so that it outlasts a step on the phone. */
export function useWords(plan: Plan, requests: Request[], onHeard: (o: Outcome) => void) {
  const data = useData();
  const live = useRef({ data, plan, requests, onHeard });
  live.current = { data, plan, requests, onHeard };
  const [text, setText] = useState('');
  const [stop, setStop] = useState<AbortController | null>(null);
  /** What to say back: what was left out, or that it is a question for Ask. */
  const [reply, setReply] = useState<{ lines: string[]; question?: string; bad?: boolean } | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);
  const send = async (words: string) => {
    const said = words.trim();
    if (!said || running.current) return;
    const own = new AbortController();
    running.current = own;
    setStop(own);
    setReply(null);
    try {
      const { data: d, plan: p, requests: all } = live.current;
      const o = await hear(said, d, p, all, own.signal);
      live.current.onHeard(o);
      setText('');
      if (o.question) setReply({ lines: ['That is a question, not a change to the plan.'], question: said });
      else if (o.not.length) setReply({ lines: o.not });
    } catch (e) {
      // The words stay in the box, to send them again.
      if (!own.signal.aborted) setReply({ lines: [TROUBLES[troubleOf(e)]], bad: true });
    } finally {
      if (running.current === own) running.current = null;
      setStop(null);
    }
  };
  return { text, setText, send, reply, close: () => setReply(null), stop };
}

/** Changes the plan in words. Each request stays in sight as what it does, and can be taken back. */
export function PlanWords({
  words: { text, setText, send, reply, close, stop },
  requests,
  onTakeBack,
}: {
  words: ReturnType<typeof useWords>;
  requests: Request[];
  onTakeBack: (id: string) => void;
}) {
  const { today, prefs } = useData();
  const go = useNavigate();
  const small = useMedia('(max-width: 760px)');
  const box = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLUListElement>(null);
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [requests.length]);
  return (
    <section className="plan-words" aria-label="Change the plan in words">
      {requests.length > 0 && (
        <ul ref={log} aria-label="What you asked for">
          {requests.map((r) => (
            <li key={r.id} title={`You wrote: ${r.said}`}>
              <Check size={15} aria-hidden />
              <span>
                {meaning(r, today).map((line) => (
                  <span key={line}>{line}</span>
                ))}
              </span>
              <button
                className="icon-btn"
                aria-label={`Take back: ${meaning(r, today).join('; ')}`}
                title="Take back"
                onClick={() => onTakeBack(r.id)}
              >
                <X size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div role="status">
        {stop && (
          <p className="busy">
            <i />
            Working it out…
          </p>
        )}
        {reply && (
          <div className="back" data-bad={reply.bad || undefined}>
            <div>
              {reply.lines.map((l) => (
                <p key={l}>{l}</p>
              ))}
              {reply.question && prefs.features.ask && (
                <button
                  className="link"
                  onClick={() => {
                    const state: Arrival = { question: reply.question, from: { name: 'Plan', task: null } };
                    close();
                    go('/ask', { state });
                  }}
                >
                  Ask this
                </button>
              )}
            </div>
            <button className="icon-btn" aria-label="Close" onClick={close}>
              <X size={15} />
            </button>
          </div>
        )}
      </div>
      <SayBox
        box={box}
        label="Change the plan in words"
        placeholder={small ? 'Or say it in your own words' : 'Or say it: keep Tuesday evening free'}
        most={600}
        value={text}
        busy={!!stop}
        onChange={setText}
        onSend={(t) => void send(t)}
        onStop={() => stop?.abort()}
      />
    </section>
  );
}

/** Lengths for tasks that do not say how long they take, guessed once for each. */
export function useGuesses(on: boolean) {
  const data = useData();
  const live = useRef(data);
  live.current = data;
  const [kept, setKept] = useState(keptGuesses);
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  /** After a failure not again, until the page is opened anew. */
  const still = useRef(true);
  const ask = (tasks: Task[]) => {
    const some = on && still.current ? missing(keptGuesses(), tasks) : [];
    if (!some.length) return;
    still.current = false;
    setBusy(true);
    guess(some, live.current)
      .then(
        (now) => {
          still.current = true;
          setKept(now);
        },
        (e) => setTrouble(TROUBLES[troubleOf(e)]),
      )
      .finally(() => setBusy(false));
  };
  return { guesses: on ? usable(kept, data.tasks) : undefined, busy, trouble: on ? trouble : null, ask };
}
export const GuessedMark = () => <Sparkles size={13} aria-hidden />;
