import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowRight,
  Ban,
  CalendarCheck2,
  CalendarClock,
  CalendarDays,
  CalendarX2,
  Check,
  CircleCheck,
  Clock,
  type LucideIcon,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Timer,
  TriangleAlert,
  Undo2,
  X,
} from 'lucide-react';
import { Fragment, type ReactNode, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '@/data';
import { HERE, pieces, THERE } from '@/lib/answer';
import { approve, canTakeBack, changeSuggestion, retime, stateNow, takeBack, type Turn } from '@/lib/ask';
import { FROM, hostOf, type Source, UNTIL } from '@/lib/chat';
import { dayLabel } from '@/lib/dates';
import { db } from '@/lib/db';
import type { Open as Unplaced } from '@/lib/filing';
import { displayName } from '@/lib/list-icons';
import { naming } from '@/lib/lookups';
import {
  type Effect,
  effects,
  type Offer,
  otherTimes,
  PRIORITY,
  snags,
  spanName,
  type Suggestion,
} from '@/lib/offers';
import { readNotes, type Rich } from '@/lib/richtext';
import type { Task } from '@/lib/types';
import { lengthText } from '@/lib/when';
import { at, Menu, type Point, toast } from '@/ui';
import { DayChart } from './day-chart';
import { ListIcon, PriorityIcon } from './item-icon';
import { finishNew } from './new-task-help';
import { DetailParts, detailBits } from './offer-details';
import { Meta, Tick, whenText } from './task-bits';

type Open = (id: string) => void;

/** A task as it is now, also when it is done or deleted. */
function useTask(id: string): Task | undefined {
  const open = useData().taskById.get(id);
  const stored = useLiveQuery(async () => (open ? undefined : db.rows('tasks').get(id)), [id, !open]);
  return open ?? stored;
}
function Row({ id, lit, open }: { id: string; lit: boolean; open: Open }) {
  const t = useTask(id);
  if (!t) return null;
  if (t.deleted_at)
    return (
      <p className="task gone">
        <span className="t">{t.title || 'Untitled'}</span>
        <span className="muted small">Deleted</span>
      </p>
    );
  return (
    <div
      className={`task${t.status ? ' done' : ''}${lit ? ' open' : ''}`}
      data-task={id}
      onClick={() => open(id)}
    >
      <Tick task={t} />
      <div className="grow">
        <button className="t" aria-expanded={lit}>
          {t.title || 'Untitled'}
        </button>
        <Meta task={t} />
      </div>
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
      onClick={() => open(id)}
    >
      {t.title || 'Untitled'}
    </button>
  );
}
const MARKS = new RegExp(`(${HERE}[^${THERE}]*${THERE}|${FROM}\\d+${UNTIL})`);
/** The number of a source, behind what comes from there. */
function SourceMark({ n, of }: { n: number; of: Source[] }) {
  const s = of[n - 1];
  if (!s) return null;
  return (
    <a
      className="cite"
      href={s.url}
      target="_blank"
      rel="noreferrer"
      title={s.title}
      aria-label={`Source ${n}`}
    >
      {n}
    </a>
  );
}
function Sources({ all }: { all: Source[] }) {
  return (
    <ol className="sources" aria-label="Sources">
      {all.map((s) => (
        <li key={s.url}>
          <a href={s.url} target="_blank" rel="noreferrer">
            {s.title} <small>{hostOf(s.url)}</small>
          </a>
        </li>
      ))}
    </ol>
  );
}
/** Longer than this, a highlighter would shout. */
const KEY = 70;
/** What was said, with its tasks as links that open them. */
function Words({
  text,
  lead,
  sources,
  open,
}: {
  text: string;
  lead: boolean;
  sources: Source[];
  open: Open;
}) {
  const doc = useMemo(() => readNotes(text), [text]);
  const inline = (nodes: Rich[] = [], key = false) => {
    /** The main point: the first words in bold of the answer. */
    const point = key ? nodes.findIndex((n) => n.marks?.some((m) => m.type === 'bold')) : -1;
    return nodes.map((n, i) => {
      let out: ReactNode = (n.text ?? '')
        .split(MARKS)
        .map((x, k) =>
          x.startsWith(HERE) ? (
            <TaskRef key={k} id={x.slice(1, -1)} open={open} />
          ) : x.startsWith(FROM) ? (
            <SourceMark key={k} n={Number(x.slice(1, -1))} of={sources} />
          ) : (
            <Fragment key={k}>{x}</Fragment>
          ),
        );
      for (const m of n.marks ?? []) {
        if (m.type === 'bold')
          out = i === point && (n.text ?? '').length <= KEY ? <mark>{out}</mark> : <b>{out}</b>;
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
  };
  const block = (n: Rich, i: number, top = false): ReactNode => {
    const first = lead && top && i === 0;
    if (n.type === 'horizontalRule') return null;
    if (n.type === 'paragraph')
      return n.content?.length ? (
        <p key={i} className={first ? 'lead' : undefined}>
          {inline(n.content, first)}
        </p>
      ) : null;
    if (n.type === 'heading')
      return (
        <p key={i}>
          <b>{inline(n.content)}</b>
        </p>
      );
    if (n.type === 'codeBlock') return <p key={i}>{n.content?.[0]?.text}</p>;
    const inside = n.content?.map((x, k) => block(x, k));
    if (n.type === 'listItem' || n.type === 'taskItem') return <li key={i}>{inside}</li>;
    if (n.type === 'orderedList')
      return (
        <ol key={i} style={{ counterReset: `n ${Number(n.attrs?.start ?? 1) - 1}` }}>
          {inside}
        </ol>
      );
    if (n.type === 'bulletList' || n.type === 'taskList') return <ul key={i}>{inside}</ul>;
    return <Fragment key={i}>{inside}</Fragment>;
  };
  return <div className="words">{doc.content?.map((n, i) => block(n, i, true))}</div>;
}

/** How a change looks: its icon, what it is, the button that does it, and what it says afterwards. */
type Look = { Icon: LucideIcon; name: string; yes: string; done: string };
const lookOf = (o: Offer): Look =>
  o.kind === 'move'
    ? o.span
      ? { Icon: CalendarClock, name: 'Move', yes: 'Move it', done: 'Moved' }
      : { Icon: CalendarX2, name: 'Take the date off', yes: 'Take it off', done: 'Date taken off' }
    : o.kind === 'close'
      ? o.status === 2
        ? { Icon: CircleCheck, name: 'Mark as done', yes: 'Mark as done', done: 'Done' }
        : { Icon: Ban, name: 'Drop', yes: 'Drop it', done: 'Dropped' }
      : o.kind === 'edit'
        ? { Icon: SlidersHorizontal, name: 'Change', yes: 'Change it', done: 'Changed' }
        : { Icon: Plus, name: 'New task', yes: 'Add it', done: 'Added' };
const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1);
/** A time stays on one line. */
const whole = (s: string) => s.replace(/(\d)–(\d)/g, '$1\u2060–\u2060$2');

/** A new task without a list, for Claude to find one. */
const homeless = (o: Offer): Unplaced | null =>
  o.kind === 'add' && !o.list && !o.parent
    ? { id: o.task, list: true, tags: !o.tags?.add.length, titled: true }
    : null;
/** What a change does, in small labels: from when to when, which list, which priority. */
function Facts({ o, was }: { o: Offer; was: Task | undefined }) {
  const { today, look, taskById, prefs } = useData();
  const when = (o.kind === 'move' || o.kind === 'add') && o.span;
  const listed = 'list' in o && o.list !== undefined;
  const list = listed && o.list ? look.lists.get(o.list) : undefined;
  const minutes = 'minutes' in o ? o.minutes : null;
  const level = 'priority' in o ? o.priority : undefined;
  const bits: ReactNode[] = [];
  if (o.kind === 'move' && was)
    bits.push(
      <span key="was" className="was">
        {whole(whenText(was, today)) || 'No date'}
      </span>,
      <ArrowRight key="to" size={15} aria-label="to" />,
    );
  if (when)
    bits.push(
      <span key="when" className="new">
        <CalendarDays size={14} aria-hidden />
        {whole(capital(spanName(when, today)))}
      </span>,
    );
  else if (o.kind === 'move')
    bits.push(
      <span key="when" className="new">
        No date
      </span>,
    );
  if (level !== undefined && (level || o.kind === 'edit'))
    bits.push(
      <span key="level">
        <PriorityIcon level={level} size={14} />
        {capital(PRIORITY[level])} priority
      </span>,
    );
  // A task with a clock time shows its length there.
  if (minutes && !(when && when.clock))
    bits.push(
      <span key="length">
        <Timer size={14} aria-hidden />
        {lengthText(minutes)}
      </span>,
    );
  const auto = prefs.autoFile && !!homeless(o);
  if (listed)
    bits.push(
      <span key="list">
        {auto ? <Sparkles size={14} aria-hidden /> : <ListIcon list={list} size={14} />}
        {auto ? 'AI picks the list' : displayName(list?.name ?? 'Inbox')}
      </span>,
    );
  const details = o.kind === 'edit' || o.kind === 'add' ? o : null;
  if (details) bits.push(...detailBits(details, { look, taskById }));
  return (
    <>
      {bits.length > 0 && <span className="facts">{bits}</span>}
      {o.kind === 'add' && o.notes && <span className="more-text">{o.notes}</span>}
      {details && <DetailParts d={details} />}
    </>
  );
}
/** What a change does to a day: how full it is now, and how full it would be. */
function Impact({ e }: { e: Effect }) {
  const { today } = useData();
  const name = dayLabel(e.day, today);
  const [less, more] = [Math.min(e.from, e.to, 100), Math.min(Math.max(e.from, e.to), 100)];
  return (
    <p className={`impact ${e.kind}`}>
      <span>
        {e.kind === 'work' ? 'Work' : 'Private'} time {/^To/.test(name) ? name.toLowerCase() : `on ${name}`}
      </span>
      <i aria-hidden>
        <i style={{ width: `${less}%` }} />
        <i className={e.to > e.from ? 'plus' : 'minus'} style={{ width: `${more - less}%` }} />
      </i>
      <span className={`share${e.to > 100 ? ' over' : ''}`}>
        {e.from}% <ArrowRight size={13} aria-label="to" /> <b>{e.to}%</b>
      </span>
    </p>
  );
}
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
  const lost = (o: Offer) => o.kind !== 'add' && !taskById.has(o.task);
  const impact = useMemo(() => (waiting ? effects(chosen, data) : []), [waiting, s, data]);
  const rest = (o: Offer) => chosen.filter((x) => x !== o);
  const timed = (o: Offer) => (o.kind === 'move' || o.kind === 'add') && !!o.span;
  const { yes, done } = many ? { yes: `Apply ${chosen.length}`, done: 'Applied' } : lookOf(s.offers[0]!);
  const times = useMemo(() => {
    const o = menu && s.offers[menu.i];
    return o ? otherTimes(o, data, rest(o)) : [];
  }, [menu, s, data]);
  /** One change; in a list of several it can be left out. */
  const change = (o: Offer, i: number) => {
    const { Icon, name } = lookOf(o);
    const out = s.off.includes(i);
    const title = taskById.get(o.task)?.title || o.title || 'Untitled';
    const notes =
      !waiting || out ? [] : [...(lost(o) ? ['Closed or deleted since'] : snags(o, data, rest(o)))];
    const body = (
      <>
        <span className="tile" aria-hidden>
          <Icon size={18} />
        </span>
        <span className="what">
          <small>{name}</small>
          {many || o.kind === 'add' ? (
            <span className="name">{title}</span>
          ) : (
            <button className="name" data-task={o.task} onClick={() => open(o.task)}>
              {title}
            </button>
          )}
          {/* Once it is done, the task's own time is the new one. */}
          <Facts o={o} was={state === 'done' ? undefined : taskById.get(o.task)} />
          {notes.map((x) => (
            <span className="snag" key={x}>
              <TriangleAlert size={14} aria-hidden />
              {x}
            </span>
          ))}
        </span>
      </>
    );
    if (!many)
      return (
        <div className="change" key={o.kind + o.task}>
          {body}
        </div>
      );
    return (
      <li key={o.kind + o.task} className={out ? 'off' : ''}>
        <label className="change">
          <input
            type="checkbox"
            checked={!out}
            disabled={!waiting}
            onChange={() =>
              changeSuggestion(s.id, ({ off }) => ({
                off: off.includes(i) ? off.filter((x) => x !== i) : [...off, i],
              }))
            }
          />
          {body}
        </label>
        {waiting && timed(o) && !out && (
          <button className="link" onClick={(e) => setMenu({ point: at(e), i })}>
            Another time
          </button>
        )}
      </li>
    );
  };
  return (
    <section className="offer" data-state={state} aria-label="Suggested change">
      {many ? (
        <>
          <p className="count">{s.offers.length} changes</p>
          <ul>{s.offers.map(change)}</ul>
        </>
      ) : (
        s.offers.map(change)
      )}
      {impact.length > 0 && (
        <div className="impacts">
          {impact.map((e) => (
            <Impact key={e.day + e.kind} e={e} />
          ))}
        </div>
      )}
      {waiting ? (
        <div className="row">
          <button
            className="btn main"
            disabled={saving || !chosen.some((o) => !lost(o))}
            onClick={() => {
              setSaving(true);
              void approve(s, data)
                .then((ok) => {
                  if (!ok) return toast('Nothing left to change');
                  // Its words are approved as they are; only its place is still open.
                  const place = { ...data, prefs: { ...data.prefs, autoWord: false } };
                  void finishNew(chosen.map(homeless), place);
                })
                .finally(() => setSaving(false));
            }}
          >
            <Check size={16} />
            {yes}
          </button>
          {!many && timed(s.offers[0]!) && (
            <button className="btn" onClick={(e) => setMenu({ point: at(e), i: 0 })}>
              <Clock size={16} />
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
              <Undo2 size={14} />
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
              ? times.map((span) => ({
                  label: capital(spanName(span, today)),
                  onPick: () => retime(s.id, menu.i, span),
                }))
              : [{ label: 'No free time in the next two weeks' }]
          }
        />
      )}
    </section>
  );
}

/** An answer: what it says, its tasks, how full the days are, and what it suggests. */
export function Answer({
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
  /** The task that is open beside the conversation. */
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
          <Words key={i} text={p.text} lead={i === 0} sources={turn.sources ?? []} open={open} />
        ) : p.kind === 'tasks' ? (
          <div className="task-rows" key={i}>
            {p.ids.map((id) => (
              <Row key={id} id={id} lit={id === lit} open={open} />
            ))}
          </div>
        ) : p.kind === 'days' ? (
          <DayChart key={i} from={p.from} to={p.to} />
        ) : (
          <Link key={i} className="way" to="/plan">
            <span className="tile" aria-hidden>
              <CalendarCheck2 size={18} />
            </span>
            <span>
              Open Plan
              <small>Goes through what is overdue and gives every task a time</small>
            </span>
            <ArrowRight size={18} aria-hidden />
          </Link>
        ),
      )}
      {writing === null && turn.text && !!turn.sources?.length && <Sources all={turn.sources} />}
      {turn.suggestions.map((s) => (
        <Suggested key={s.id} s={s} open={open} />
      ))}
    </>
  );
}
