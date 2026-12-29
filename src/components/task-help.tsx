import {
  AlignLeft,
  Ban,
  CalendarDays,
  Check,
  Clock,
  ListChecks,
  type LucideIcon,
  PencilLine,
  Plus,
  Search,
  Sparkles,
  TriangleAlert,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { type Data, useData } from '@/data';
import { NoAnswer, TROUBLES } from '@/lib/ask';
import { addStep, type Better, bettering, type FirstStep, improve, smaller, timesFor } from '@/lib/assistant';
import { db } from '@/lib/db';
import { ownNotes, wordsLine } from '@/lib/keywords';
import { spanName } from '@/lib/offers';
import { update } from '@/lib/store';
import type { Task } from '@/lib/types';
import type { Span } from '@/lib/when';
import { at, Menu, type Point, toast } from '@/ui';
import { letGo } from './finish';
import { NoMeetings } from '@/lib/wispr';
import { Markdown } from './markdown';

export const troubleOf = (e: unknown): NoAnswer['trouble'] => {
  if (e instanceof NoAnswer) return e.trouble;
  console.error(e);
  return 'failed';
};
type State<T> = { is: 'busy' } | { is: 'here'; got: T } | { is: 'trouble'; why: string } | null;
/** One piece of help at a time. Leaving the task, or Stop, ends the wait for it. */
export function useHelp<T>(ask: (signal: AbortSignal) => Promise<T>) {
  const [state, setState] = useState<State<T>>(null);
  const running = useRef<AbortController | null>(null);
  const end = () => {
    running.current?.abort();
    running.current = null;
    setState(null);
  };
  useEffect(() => () => running.current?.abort(), []);
  const begin = async () => {
    running.current?.abort();
    const own = new AbortController();
    running.current = own;
    setState({ is: 'busy' });
    try {
      const got = await ask(own.signal);
      if (!own.signal.aborted) setState({ is: 'here', got });
    } catch (e) {
      const why = e instanceof NoMeetings ? e.message : TROUBLES[troubleOf(e)];
      if (!own.signal.aborted) setState({ is: 'trouble', why });
    }
  };
  return { state, begin, end };
}
/** While it is worked out, or when that did not work. */
export function Waiting({
  state,
  text,
  begin,
  end,
}: Pick<ReturnType<typeof useHelp<unknown>>, 'state' | 'begin' | 'end'> & { text: string }) {
  if (state?.is === 'busy')
    return (
      <p className="busy small" role="status">
        <i />
        {text}
        <button className="link" onClick={end}>
          Stop
        </button>
      </p>
    );
  if (state?.is === 'trouble')
    return (
      <p className="trouble small" role="alert">
        <TriangleAlert size={16} aria-hidden />
        <span>{state.why}</span>
        <button className="link" onClick={() => void begin()}>
          Try again
        </button>
      </p>
    );
  return null;
}
const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1);

type Part = { key: 'title' | 'notes' | 'words' | 'items'; Icon: LucideIcon; name: string; what: ReactNode };
/** What could be better about a task. Each part can be left out, and nothing changes before the click. */
export function Improvement({ task: t, help }: { task: Task; help: ReturnType<typeof useImprove> }) {
  const { state, begin, end } = help;
  const [off, setOff] = useState<Part['key'][]>([]);
  useEffect(() => setOff([]), [state]);
  if (state?.is !== 'here')
    return <Waiting {...{ state, begin, end }} text="Looking for a clearer wording…" />;
  const { better, asked } = state.got;
  /** A description that was written on since is not written over. */
  const changed = t.content !== asked.content;
  const parts: Part[] = [];
  if (better.title)
    parts.push({ key: 'title', Icon: PencilLine, name: 'Title', what: <b>{better.title}</b> });
  if (better.notes && !changed)
    parts.push({
      ...{ key: 'notes', Icon: AlignLeft },
      name: ownNotes(t.content).trim() ? 'Description, in place of the one there now' : 'Description',
      what: <Markdown text={better.notes} />,
    });
  if (better.words)
    parts.push({
      ...{ key: 'words', Icon: Search, name: 'Key words for the search' },
      what: wordsLine(better.words),
    });
  if (better.items.length)
    parts.push({
      ...{ key: 'items', Icon: ListChecks, name: 'Checklist' },
      what: (
        <ul>
          {better.items.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      ),
    });
  if (!parts.length)
    return (
      <p className="small muted row" role="status">
        <Check size={16} aria-hidden />
        <span className="grow">
          {better.notes ? 'The description has changed since.' : 'This task is clear as it is.'}
        </span>
        <button className="link" onClick={end}>
          Close
        </button>
      </p>
    );
  const chosen = parts.filter((p) => !off.includes(p.key)).map((p) => p.key);
  const use = () => {
    const patch = bettering(t, {
      ...(chosen.includes('title') && { title: better.title }),
      ...(chosen.includes('notes') && { notes: better.notes }),
      ...(chosen.includes('words') && { words: better.words }),
      items: chosen.includes('items') ? better.items : [],
    });
    void update('tasks', t.id, patch, 'Improved').then(() => toast('Improved', true));
    end();
  };
  return (
    <section className="offer parts" data-state="open" aria-label="Suggested improvements">
      <ul>
        {parts.map(({ key, Icon, name, what }) => (
          <li key={key} className={off.includes(key) ? 'off' : ''}>
            <label className="change">
              <input
                type="checkbox"
                checked={!off.includes(key)}
                onChange={() => setOff(off.includes(key) ? off.filter((x) => x !== key) : [...off, key])}
              />
              <span className="what">
                <small>
                  <Icon size={14} aria-hidden />
                  {name}
                </small>
                {what}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="row">
        <button className="btn main" disabled={!chosen.length} onClick={use}>
          <Check size={16} />
          {parts.length === 1 ? 'Use it' : `Use ${chosen.length} of ${parts.length}`}
        </button>
        <button className="btn plain" onClick={end}>
          No
        </button>
      </div>
    </section>
  );
}
/** `saved` stores what is still being typed. */
export function useImprove(t: Task, saved: () => void) {
  const data = useData();
  return useHelp<{ better: Better; asked: Task }>(async (signal) => {
    saved();
    const asked = (await db.rows('tasks').get(t.id)) ?? t;
    return { better: await improve(asked, data, signal), asked };
  });
}

/** For a task that was put off again and again: its first 15 minutes, or letting it go. */
export function Unstick({ task: t, onClose }: { task: Task; onClose: () => void }) {
  const data = useData();
  const live = useRef(data);
  live.current = data;
  const [menu, setMenu] = useState<Point | null>(null);
  /** The time chosen; undefined for the first that is free. */
  const [chosen, setChosen] = useState<Span | null | undefined>();
  const { state, begin, end } = useHelp<{ first: FirstStep; times: Span[] }>(async (signal) => {
    setChosen(undefined);
    const now: Data = live.current;
    const first = await smaller((await db.rows('tasks').get(t.id)) ?? t, now, signal);
    return { first, times: timesFor(t, first.minutes, live.current) };
  });
  const drop = () => {
    end();
    void letGo([t], live.current).then((yes) => yes && onClose());
  };
  const letGoButton = (main: boolean) => (
    <button className={`btn${main ? ' main' : ''}`} onClick={drop}>
      <Ban size={16} />
      Let it go
    </button>
  );
  if (state?.is !== 'here')
    return (
      <div className="unstick">
        <p>Time to rethink it: begin with a small piece, or let it go.</p>
        {state ? (
          <Waiting {...{ state, begin, end }} text="Looking for a first step…" />
        ) : (
          <div className="row wrap">
            <button className="btn" onClick={() => void begin()}>
              <Sparkles size={16} />
              Find a 15-minute start
            </button>
            {letGoButton(false)}
          </div>
        )}
      </div>
    );
  const { first, times } = state.got;
  const span = chosen === undefined ? (times[0] ?? null) : chosen;
  const add = () => {
    end();
    void addStep(t, first, span, data).then(() => toast('First step added', true));
  };
  const step = (
    <button className={`btn${first.letGo ? '' : ' main'}`} onClick={add}>
      <Plus size={16} />
      Add this step
    </button>
  );
  return (
    <section className="offer parts" data-state="open" aria-label="A first step">
      <div className="change">
        <span className="what">
          <small>
            <Clock size={14} aria-hidden />
            First step, {first.minutes} min
          </small>
          <b>{first.step}</b>
          <span className="facts">
            <button className="new" aria-label="Time of the step" onClick={(e) => setMenu(at(e))}>
              <CalendarDays size={14} aria-hidden />
              {span ? capital(spanName(span, data.today)) : 'Without a time'}
            </button>
          </span>
          {first.reason && <span className="more-text">{first.reason}</span>}
        </span>
      </div>
      <div className="row">
        {first.letGo ? (
          <>
            {letGoButton(true)}
            {step}
          </>
        ) : (
          <>
            {step}
            {letGoButton(false)}
          </>
        )}
        <button className="btn plain" onClick={end}>
          No
        </button>
      </div>
      {menu && (
        <Menu
          point={menu}
          onClose={() => setMenu(null)}
          items={[
            ...times.map((s) => ({
              label: capital(spanName(s, data.today)),
              on: s === span,
              onPick: () => setChosen(s),
            })),
            { label: 'Without a time', on: !span, onPick: () => setChosen(null) },
          ]}
        />
      )}
    </section>
  );
}
