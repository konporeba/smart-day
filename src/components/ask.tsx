import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowUp, CalendarCheck2, CircleCheck, History, Square, SquarePen, X } from 'lucide-react';
import {
  Fragment,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useData } from '@/data';
import { HERE, pieces, THERE } from '@/lib/answer';
import {
  approve,
  askAgain,
  askIt,
  askNow,
  canTakeBack,
  type Chat,
  chats,
  changeSuggestion,
  forgetAll,
  onAsk,
  openChat,
  type Page,
  restore,
  retime,
  startNew,
  stateNow,
  stopAsking,
  takeBack,
  TROUBLES,
  type Turn,
} from '@/lib/ask';
import { addDays, dayLabel, fromDay, isOverdue } from '@/lib/dates';
import { db } from '@/lib/db';
import { naming } from '@/lib/lookups';
import {
  effects,
  groundOf,
  type Offer,
  offerName,
  otherTimes,
  snags,
  spanName,
  type Suggestion,
} from '@/lib/offers';
import { readNotes, type Rich } from '@/lib/richtext';
import { daysNow } from '@/lib/schedule';
import { onHistory } from '@/lib/store';
import type { Task } from '@/lib/types';
import { ask, at, layersOpen, Menu, type Point, toast, useMedia } from '@/ui';
import { Meters } from './meters';
import { PutOffBit, Tick, whenText } from './task-bits';
import { TaskCard } from './task-card';

const STARTERS = [
  'How does my week look?',
  'What keeps slipping?',
  'What should I do first today?',
  'When do I have a free hour for something private?',
];
type Open = (id: string, e: { currentTarget: Element }) => void;

/** A task as it is now, also when it is done or deleted. */
function useTask(id: string): Task | undefined {
  const open = useData().taskById.get(id);
  const stored = useLiveQuery(async () => (open ? undefined : db.rows('tasks').get(id)), [id, !open]);
  return open ?? stored;
}
function Row({ id, lit, open }: { id: string; lit: boolean; open: Open }) {
  const { today, now } = useData();
  const t = useTask(id);
  if (!t) return null;
  if (t.deleted_at)
    return (
      <p className="task slim gone">
        <span className="t">{t.title || 'Untitled'}</span>
        <span className="when">Deleted</span>
      </p>
    );
  return (
    <div
      className={`task slim${t.status ? ' done' : ''}${lit ? ' open' : ''}`}
      data-task={id}
      onClick={(e) => open(id, e)}
    >
      <Tick task={t} />
      <button className="t">{t.title || 'Untitled'}</button>
      {t.start_at && (
        <span className={`when${isOverdue(t, new Date(now)) ? ' late' : ''}`}>{whenText(t, today)}</span>
      )}
      <PutOffBit task={t} />
    </div>
  );
}
function TaskRef({ id, open }: { id: string; open: Open }) {
  const t = useTask(id);
  if (!t) return null;
  return (
    <button
      className="ref"
      data-task={t.deleted_at ? undefined : id}
      disabled={!!t.deleted_at}
      onClick={(e) => open(id, e)}
    >
      {t.title || 'Untitled'}
    </button>
  );
}
/** What was said, with its tasks as links that open them. */
function Words({ text, open }: { text: string; open: Open }) {
  const doc = useMemo(() => readNotes(text), [text]);
  const inline = (nodes: Rich[] = []) =>
    nodes.map((n, i) => {
      let out: ReactNode = (n.text ?? '')
        .split(new RegExp(`(${HERE}[^${THERE}]*${THERE})`))
        .map((x, k) =>
          x.startsWith(HERE) ? (
            <TaskRef key={k} id={x.slice(1, -1)} open={open} />
          ) : (
            <Fragment key={k}>{x}</Fragment>
          ),
        );
      for (const m of n.marks ?? []) {
        if (m.type === 'bold') out = <b>{out}</b>;
        else if (m.type === 'italic') out = <em>{out}</em>;
        else if (m.type === 'link') {
          // The address itself, so that nobody is sent somewhere they did not expect.
          const href = String(m.attrs?.href ?? '');
          if (/^(https?|mailto):/.test(href))
            out = (
              <a href={href} target="_blank" rel="noreferrer">
                {href}
              </a>
            );
        }
      }
      return <Fragment key={i}>{out}</Fragment>;
    });
  const block = (n: Rich, i: number): ReactNode => {
    if (n.type === 'horizontalRule') return null;
    if (n.type === 'paragraph') return n.content?.length ? <p key={i}>{inline(n.content)}</p> : null;
    if (n.type === 'heading')
      return (
        <p key={i}>
          <b>{inline(n.content)}</b>
        </p>
      );
    if (n.type === 'codeBlock') return <p key={i}>{n.content?.[0]?.text}</p>;
    const inside = n.content?.map(block);
    if (n.type === 'listItem' || n.type === 'taskItem') return <li key={i}>{inside}</li>;
    if (n.type === 'orderedList')
      return (
        <ol key={i} start={Number(n.attrs?.start ?? 1)}>
          {inside}
        </ol>
      );
    if (n.type === 'bulletList' || n.type === 'taskList') return <ul key={i}>{inside}</ul>;
    return <Fragment key={i}>{inside}</Fragment>;
  };
  return <div className="words">{doc.content?.map(block)}</div>;
}
/** How full these days are now. */
function Loads({ from, to }: { from: string; to: string }) {
  const data = useData();
  const first = from < data.today ? data.today : from;
  const last = to > addDays(first, 13) ? addDays(first, 13) : to;
  const days = useMemo(() => (last < first ? [] : daysNow(first, last, groundOf(data))), [data, first, last]);
  if (!days.length) return null;
  return (
    <div className="loads" role="group" aria-label="How full the days are now">
      <div className="names" aria-hidden>
        <span>Now</span>
        <span>Work</span>
        <span>Private</span>
      </div>
      {days.map((d) => (
        <div key={d.day}>
          <b>{fromDay(d.day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' })}</b>
          <Meters day={d} />
        </div>
      ))}
    </div>
  );
}

const DO: Record<Offer['kind'], [yes: string, done: string]> = {
  move: ['Move it', 'Moved'],
  close: ['Mark as done', 'Done'],
  edit: ['Change it', 'Changed'],
  add: ['Add it', 'Added'],
};
const wordsFor = (o: Offer): [string, string] =>
  o.kind === 'close' && o.status === -1
    ? ['Drop it', 'Dropped']
    : o.kind === 'move' && !o.span
      ? ['Take it off', 'Date taken off']
      : DO[o.kind];
/** Changes that wait for the owner. Until they click, nothing is touched. */
function Suggested({ s, open }: { s: Suggestion; open: Open }) {
  const data = useData();
  const { today, taskById } = data;
  const [menu, setMenu] = useState<{ point: Point; i: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const state = stateNow(s);
  const waiting = state === 'open';
  const chosen = s.offers.filter((_, i) => !s.off.includes(i));
  const many = s.offers.length > 1;
  const nameOf = (o: Offer) =>
    offerName(o, data)
      // A time stays on one line.
      .replace(/(\d)–(\d)/g, '$1\u2060–\u2060$2');
  const lost = (o: Offer) => o.kind !== 'add' && !taskById.has(o.task);
  const impact = useMemo(() => (waiting ? effects(chosen, data) : []), [waiting, s, data]);
  const on = (day: string) => {
    const name = dayLabel(day, today);
    return /^To/.test(name) ? name.toLowerCase() : `on ${name}`;
  };
  const kind = { work: 'work time', home: 'private time' };
  const remarks = (o: Offer) =>
    snags(
      o,
      data,
      chosen.filter((x) => x !== o),
    );
  const timed = (o: Offer) => (o.kind === 'move' || o.kind === 'add') && !!o.span;
  const [yes, done] = many ? [`Apply ${chosen.length}`, 'Applied'] : wordsFor(s.offers[0]!);
  const times = useMemo(() => {
    const o = menu && s.offers[menu.i];
    return o
      ? otherTimes(
          o,
          data,
          chosen.filter((x) => x !== o),
        )
      : [];
  }, [menu, s, data]);
  return (
    <section className="offer" data-state={state} aria-label="Suggested change">
      {many ? (
        <>
          <b>{s.offers.length} changes</b>
          <ul>
            {s.offers.map((o, i) => (
              <li key={i} className={s.off.includes(i) ? 'off' : ''}>
                <label>
                  <input
                    type="checkbox"
                    checked={!s.off.includes(i)}
                    disabled={!waiting}
                    onChange={() =>
                      changeSuggestion(s.id, ({ off }) => ({
                        off: off.includes(i) ? off.filter((x) => x !== i) : [...off, i],
                      }))
                    }
                  />
                  <span>
                    {nameOf(o)}
                    {waiting && lost(o) && <small>Closed or deleted since</small>}
                    {waiting && !s.off.includes(i) && remarks(o).map((x) => <small key={x}>{x}</small>)}
                  </span>
                </label>
                {waiting && timed(o) && !s.off.includes(i) && (
                  <button className="link" onClick={(e) => setMenu({ point: at(e), i })}>
                    Another time
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      ) : (
        s.offers.map((o) => (
          <Fragment key={o.task}>
            {o.kind === 'add' ? (
              <b>{nameOf(o)}</b>
            ) : (
              <button className="name" data-task={o.task} onClick={(e) => open(o.task, e)}>
                {nameOf(o)}
              </button>
            )}
            {waiting && lost(o) && <p className="snag">Closed or deleted since</p>}
            {waiting &&
              remarks(o).map((x) => (
                <p className="snag" key={x}>
                  {x}
                </p>
              ))}
          </Fragment>
        ))
      )}
      {impact.length === 1
        ? impact.map((e) => (
            <p key={e.day}>
              Takes your {kind[e.kind]} {on(e.day)} from {e.from}% to {e.to}%.
            </p>
          ))
        : impact.length > 1 && (
            <p>
              {impact.map((e) => (
                <span key={e.day + e.kind}>
                  {dayLabel(e.day, today)}: {kind[e.kind]} {e.from}% → {e.to}%
                </span>
              ))}
            </p>
          )}
      {waiting ? (
        <div className="row">
          <button
            className="btn main"
            disabled={saving || !chosen.some((o) => !lost(o))}
            onClick={() => {
              setSaving(true);
              void approve(s, data)
                .then((ok) => ok || toast('Nothing left to change'))
                .finally(() => setSaving(false));
            }}
          >
            {yes}
          </button>
          {!many && timed(s.offers[0]!) && (
            <button className="btn" onClick={(e) => setMenu({ point: at(e), i: 0 })}>
              Another time
            </button>
          )}
          <button className="btn plain" onClick={() => changeSuggestion(s.id, () => ({ state: 'no' }))}>
            No
          </button>
        </div>
      ) : (
        <div className="row outcome" role="status">
          {state === 'done' ? <CircleCheck size={18} /> : <X size={18} />}
          {state === 'done' ? done : 'Left as it is'}
          {state === 'done' && canTakeBack(s) && (
            <button className="link" onClick={() => void takeBack()}>
              Undo
            </button>
          )}
          {state === 'no' && (
            <button className="link" onClick={() => changeSuggestion(s.id, () => ({ state: 'open' }))}>
              Show it again
            </button>
          )}
        </div>
      )}
      {menu && (
        <Menu
          point={menu.point}
          onClose={() => setMenu(null)}
          items={
            times.length
              ? times.map((span) => {
                  const name = spanName(span, today);
                  return {
                    label: name[0]!.toUpperCase() + name.slice(1),
                    onPick: () => retime(s.id, menu.i, span),
                  };
                })
              : [{ label: 'No free time in the next two weeks' }]
          }
        />
      )}
    </section>
  );
}

function Answer({
  turn,
  names,
  writing,
  lit,
  open,
}: {
  turn: Turn;
  names: string[];
  /** What is being written right now. */
  writing: string | null;
  lit: string | null;
  open: Open;
}) {
  const parts = useMemo(() => {
    const { idFor } = naming(names);
    const text = [turn.text, writing].filter(Boolean).join('\n\n');
    return pieces(text, idFor, writing !== null);
  }, [turn.text, names, writing]);
  return (
    <>
      {parts.map((p, i) =>
        p.kind === 'text' ? (
          <Words key={i} text={p.text} open={open} />
        ) : p.kind === 'tasks' ? (
          <div className="rows" key={i}>
            {p.ids.map((id) => (
              <Row key={id} id={id} lit={id === lit} open={open} />
            ))}
          </div>
        ) : p.kind === 'days' ? (
          <Loads key={i} from={p.from} to={p.to} />
        ) : (
          <Link key={i} className="btn" to="/plan">
            <CalendarCheck2 size={17} />
            Open Plan
          </Link>
        ),
      )}
      {turn.suggestions.map((s) => (
        <Suggested key={s.id} s={s} open={open} />
      ))}
    </>
  );
}

const PAGES: Record<string, string> = {
  tasks: 'Tasks',
  calendar: 'Calendar',
  plan: 'Plan',
  matrix: 'Matrix',
  habits: 'Habits',
  focus: 'Focus',
  stats: 'Progress',
  settings: 'Settings',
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

/** The conversation, beside or over any page. A task opens on top of it, so the conversation stays. */
export function AskPanel({ onClose }: { onClose: () => void }) {
  const data = useData();
  const live = useRef(data);
  live.current = data;
  const { chat, run } = useNow();
  useSteps();
  const small = useMedia('(max-width: 760px)');
  const place = useLocation();
  const go = useNavigate();
  const [text, setText] = useState('');
  const [card, setCard] = useState<{ id: string; point: Point } | null>(null);
  const [past, setPast] = useState<{ point: Point; all: Chat[] } | null>(null);
  const panel = useRef<HTMLElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const atEnd = useRef(true);

  useEffect(() => {
    void restore();
    const from = document.activeElement as HTMLElement | null;
    if (!matchMedia('(pointer: coarse)').matches) box.current?.focus();
    return () => from?.focus?.();
  }, []);
  // Follows what is written, unless the owner has scrolled up to read.
  useLayoutEffect(() => {
    if (atEnd.current) log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [chat, run]);
  useLayoutEffect(() => {
    const el = box.current!;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  // On a small screen, Back closes the task first.
  const kept = place.state as { askTask?: string } | null;
  const shown = small ? (kept?.askTask ?? null) : (card?.id ?? null);
  const show = (id: string, point: Point) => {
    if (small) go(place, { state: { ...kept, askTask: id }, replace: !!kept?.askTask });
    else setCard({ id, point });
  };
  const open: Open = (id, e) => {
    const left = panel.current!.getBoundingClientRect().left;
    show(id, { x: left - 494, y: e.currentTarget.getBoundingClientRect().top - 60 });
  };
  const send = (question: string) => {
    if (!question.trim() || run) return;
    atEnd.current = true;
    setText('');
    const page: Page = {
      name: PAGES[place.pathname.split('/')[1]!] ?? 'Tasks',
      task: new URLSearchParams(place.search).get('task'),
    };
    void askIt(question, page, () => live.current);
  };
  const last = chat.turns.length - 1;
  const fresh = last < 0;
  return (
    <>
      {shown && (
        <TaskCard
          id={shown}
          draft={null}
          point={card?.point ?? { x: 0, y: 0 }}
          low={small}
          onClose={() => (small ? go(-1) : setCard(null))}
          onOpen={(id) => show(id, card?.point ?? { x: 0, y: 0 })}
        />
      )}
      <aside
        className="chat"
        aria-label="Ask"
        ref={panel}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !layersOpen()) onClose();
        }}
      >
        <header>
          <h2>Ask</h2>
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
              box.current?.focus();
            }}
          >
            <SquarePen size={18} />
          </button>
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            <X size={18} />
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
              <h3>What would you like to know?</h3>
              {STARTERS.map((q) => (
                <button key={q} className="btn" onClick={() => send(q)}>
                  {q}
                </button>
              ))}
              <p>
                Your question goes to Claude, together with the tasks it needs. Nothing changes until you
                agree. Conversations are kept on this device only.
              </p>
            </div>
          )}
          {chat.turns.map((t, i) => (
            <article key={`${chat.id}/${i}`}>
              <p className="question">{t.question}</p>
              <Answer
                turn={t}
                names={chat.names}
                writing={run && i === last ? run.text : null}
                lit={shown}
                open={open}
              />
              {run && i === last && !run.text && (
                <p className="busy" role="status">
                  <i />
                  {run.label}…
                </p>
              )}
              {t.trouble && (
                <p className="trouble" role="alert">
                  {TROUBLES[t.trouble]}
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
            </article>
          ))}
        </div>
        <footer>
          {!fresh && !small && (
            <div className="row chips">
              <Link className="btn small" to="/plan">
                Plan the coming days
              </Link>
              <button
                className="btn small"
                disabled={!!run}
                onClick={() => send('When am I free this week?')}
              >
                Free time this week
              </button>
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(text);
            }}
          >
            <textarea
              ref={box}
              rows={1}
              aria-label="Your question"
              placeholder="Ask about your tasks and time"
              enterKeyHint="send"
              maxLength={4000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
                e.preventDefault();
                send(text);
              }}
            />
            {run ? (
              <button type="button" className="send" aria-label="Stop" onClick={stopAsking}>
                <Square size={14} fill="currentColor" />
              </button>
            ) : (
              <button className="send" aria-label="Send" disabled={!text.trim()}>
                <ArrowUp size={19} />
              </button>
            )}
          </form>
        </footer>
      </aside>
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
    </>
  );
}
