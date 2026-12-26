import {
  ArrowUp,
  CalendarCheck2,
  CalendarDays,
  ChevronsRight,
  History,
  Hourglass,
  type LucideIcon,
  Sparkles,
  SquarePen,
  Sun,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Answer } from '@/components/answer';
import { SayBox } from '@/components/say-box';
import { TaskCard } from '@/components/task-card';
import { TaskDetail } from '@/components/task-detail';
import { useData } from '@/data';
import {
  askAgain,
  askIt,
  askNow,
  type Chat,
  chats,
  forgetAll,
  onAsk,
  openChat,
  type Page,
  restore,
  startNew,
  stopAsking,
  TROUBLES,
} from '@/lib/ask';
import { onHistory } from '@/lib/store';
import { ask, at, layersOpen, Menu, type Point, Title, useMedia } from '@/ui';

const STARTERS: [LucideIcon, string][] = [
  [Sun, 'What should I do first today?'],
  [CalendarDays, 'How does my week look?'],
  [Hourglass, 'When do I have a free hour for something private?'],
  [ChevronsRight, 'What keeps slipping?'],
];
/** What a link to this page can bring along. */
export type Arrival = {
  /** Where it was opened from, so that "this task" is understood. */
  from?: Page;
  /** A question to begin with. */
  question?: string;
  /** The task was opened here: closing it goes a step back. */
  opened?: boolean;
};
const useNow = () => useSyncExternalStore(onAsk, askNow);
let steps = 0;
/** An undo elsewhere may have taken back what was approved here. */
const useSteps = () =>
  useSyncExternalStore(
    (fn) =>
      onHistory(() => {
        steps += 1;
        fn();
      }),
    () => steps,
  );

/** A conversation about the tasks and the time. A task opens beside it, on a phone over it. */
export function AskPage() {
  const data = useData();
  const live = useRef(data);
  live.current = data;
  const { chat, run } = useNow();
  useSteps();
  const small = useMedia('(max-width: 760px)');
  const place = useLocation();
  const arrival = place.state as Arrival | null;
  const go = useNavigate();
  const [params, setParams] = useSearchParams();
  const shown = params.get('task');
  const [text, setText] = useState('');
  const [past, setPast] = useState<{ point: Point; all: Chat[] } | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const atEnd = useRef(true);

  useEffect(() => {
    void restore();
    if (!matchMedia('(pointer: coarse)').matches) box.current?.focus();
  }, []);
  // Follows what is written, unless the owner has scrolled up to read.
  useLayoutEffect(() => {
    if (atEnd.current) log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [chat, run]);

  const close = () => {
    if (arrival?.opened) go(-1);
    else setParams({}, { replace: true });
  };
  /** A click on the task that is open closes it again. */
  const open = (id: string) => {
    if (id === shown) close();
    else setParams({ task: id }, { replace: !!shown, state: shown ? arrival : { opened: true } });
  };
  // The panel leaves less room: the task that was clicked stays in sight.
  useLayoutEffect(() => {
    if (shown) log.current?.querySelector('.task.open')?.scrollIntoView({ block: 'nearest' });
  }, [shown]);
  const escape = useRef(close);
  escape.current = close;
  useEffect(() => {
    if (!shown || small) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !layersOpen()) escape.current();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [!shown, small]);

  const send = (question: string) => {
    if (!question.trim() || run) return;
    atEnd.current = true;
    setText('');
    const from = !shown && arrival?.from;
    const page: Page = from
      ? { name: `Ask, opened from ${from.name}`, task: from.task }
      : { name: 'Ask', task: shown };
    void askIt(question, page, () => live.current);
  };
  // A question that was typed elsewhere. It is asked once, not again when the page is loaded again.
  useEffect(() => {
    if (!arrival?.question) return;
    if (run) setText(arrival.question);
    else send(arrival.question);
    go(place, { replace: true, state: { ...arrival, question: undefined } });
  }, [arrival?.question]);
  const last = chat.turns.length - 1;
  const fresh = last < 0;
  return (
    <div className={`ask-page${shown && !small ? ' open' : ''}`}>
      <section className="chat" aria-label="Ask">
        <header className="head">
          <Title kicker="Ask SmartDay" title="Chat" />
          <button
            className="icon-btn"
            aria-label="Earlier conversations"
            title="Earlier conversations"
            onClick={(e) => {
              const point = at(e);
              void chats().then((all) => setPast({ point, all }));
            }}
          >
            <History size={18} />
          </button>
          <button
            className="icon-btn"
            aria-label="New conversation"
            title="New conversation"
            disabled={fresh}
            onClick={() => {
              startNew();
              if (shown) close();
              box.current?.focus();
            }}
          >
            <SquarePen size={18} />
          </button>
        </header>
        <div
          className="log"
          ref={log}
          role="log"
          aria-busy={!!run}
          onScroll={(e) => {
            const el = e.currentTarget;
            atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
          }}
        >
          {fresh && (
            <div className="hello">
              <span className="tile" aria-hidden>
                <Sparkles size={24} />
              </span>
              <h2>
                What can I <mark>help with?</mark>
              </h2>
              <p>
                Ask about your tasks and your time, or ask for a change in plain words. Nothing changes until
                you agree, and every change can be undone.
              </p>
              <div className="starters">
                {STARTERS.map(([Icon, q]) => (
                  <button key={q} onClick={() => send(q)}>
                    <Icon size={19} aria-hidden />
                    <span>{q}</span>
                    <ArrowUp size={16} aria-hidden />
                  </button>
                ))}
              </div>
              <small>
                Your question goes to Claude, together with the tasks it needs. Conversations are kept on this
                device only.
              </small>
            </div>
          )}
          {chat.turns.map((t, i) => {
            const now = !!run && i === last;
            return (
              <article key={`${chat.id}/${i}`}>
                <p className="question">{t.question}</p>
                <div className="reply">
                  <span className="tile" data-busy={now || undefined} aria-hidden>
                    <Sparkles size={17} />
                  </span>
                  <div>
                    <Answer
                      turn={t}
                      names={chat.names}
                      writing={now ? run.text : null}
                      lit={shown}
                      open={open}
                    />
                    {now && !run.text && (
                      <p className="thinking" role="status">
                        {run.label}
                        <i />
                        <i />
                        <i />
                      </p>
                    )}
                    {t.trouble && (
                      <p className="trouble" role="alert">
                        <TriangleAlert size={17} aria-hidden />
                        <span>{TROUBLES[t.trouble]}</span>
                        {i === last &&
                          !run &&
                          (t.trouble === 'too-long' ? (
                            <button className="link" onClick={startNew}>
                              New conversation
                            </button>
                          ) : (
                            <button className="link" onClick={() => void askAgain(() => live.current)}>
                              Try again
                            </button>
                          ))}
                      </p>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
        <footer>
          {!fresh && !small && (
            <div className="row chips">
              <Link to="/plan">
                <CalendarCheck2 size={15} aria-hidden />
                Plan the coming days
              </Link>
              <button disabled={!!run} onClick={() => send('When am I free this week?')}>
                <Hourglass size={15} aria-hidden />
                Free time this week
              </button>
            </div>
          )}
          <SayBox
            box={box}
            label="Your question"
            placeholder="Ask about your tasks and time"
            most={4000}
            value={text}
            busy={!!run}
            onChange={setText}
            onSend={send}
            onStop={stopAsking}
          />
        </footer>
      </section>
      {shown &&
        (small ? (
          <TaskCard id={shown} draft={null} point={{ x: 0, y: 0 }} low onClose={close} onOpen={open} />
        ) : (
          <TaskDetail id={shown} onClose={close} onOpen={open} />
        ))}
      {past && (
        <Menu
          point={past.point}
          onClose={() => setPast(null)}
          items={
            past.all.length
              ? [
                  ...past.all.map((c) => {
                    const q = c.turns[0]?.question ?? '';
                    return {
                      label: q.length > 44 ? `${q.slice(0, 42).trimEnd()}…` : q,
                      hint: new Date(c.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
                      on: c.id === chat.id,
                      onPick: () => {
                        atEnd.current = true;
                        openChat(c);
                      },
                    };
                  }),
                  'line',
                  {
                    label: 'Delete all conversations',
                    bad: true,
                    onPick: () =>
                      void ask({
                        title: 'Delete all conversations?',
                        text: 'Your tasks stay as they are.',
                        yes: 'Delete',
                        bad: true,
                      }).then((yes) => (yes ? forgetAll() : undefined)),
                  },
                ]
              : [{ label: 'No earlier conversations' }]
          }
        />
      )}
    </div>
  );
}
