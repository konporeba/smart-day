import {
  CalendarDays,
  Check,
  CircleCheck,
  CornerDownRight,
  ExternalLink,
  Hash,
  ListChecks,
  ListTodo,
  ListTree,
  Plus,
  UserRoundClock,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { type Data, useData } from '@/data';
import { dateText, dayLabel } from '@/lib/dates';
import { newId } from '@/lib/db';
import { displayName } from '@/lib/list-icons';
import {
  dayFor,
  type Do,
  type Found,
  givenTo,
  isUnnamed,
  readSteps,
  saveSteps,
  seen,
  type Source,
  type Step,
  tagsOf,
  type Topic,
  unnamed,
} from '@/lib/next-steps';
import type { Task } from '@/lib/types';
import { fold } from '@/lib/views';
import { stepsText } from '@/lib/waiting';
import { at, Modal, type Point, Popover, Seg } from '@/ui';
import { ListIcon } from './item-icon';
import { MonthGrid } from './month-grid';
import { ListPicker, TagChip, TagPicker } from './task-bits';
import { useHelp, Waiting } from './task-help';
import { PersonPicker } from './waiting';

const WAYS: [Do, string][] = [
  ['mine', 'My task'],
  ['follow', 'Follow up'],
  ['skip', 'Skip'],
];
/** What was read but not saved yet. It stays while the app is open, so looking elsewhere costs nothing. */
const drafts = new Map<string, Found>();
export const isBegun = (id: string) => drafts.has(id);
type Open = {
  kind: 'who' | 'day' | 'topic' | 'list' | 'tags' | 'speaker' | 'topic-list' | 'topic-tags';
  id: string;
  point: Point;
};

/** The next steps of a meeting, gone through and saved together. */
export function StepsReview({
  source,
  load,
  inline,
  onClose,
  onSaved,
}: {
  source: Source;
  /** Gets the notes, when they are not in `source` yet. */
  load?: (signal: AbortSignal) => Promise<string>;
  /** Beside the meetings instead of over them. */
  inline?: boolean;
  onClose: () => void;
  /** After everything is stored, as the last step to undo. */
  onSaved: () => void;
}) {
  const data = useData();
  const live = useRef<Data>(data);
  live.current = data;
  const { look, today } = data;
  const [found, setFound] = useState<Found | null>(() => drafts.get(source.id) ?? null);
  const [open, setOpen] = useState<Open | null>(null);
  const help = useHelp(async (signal) => {
    const notes = load ? await load(signal) : source.notes;
    const got = await readSteps({ ...source, notes }, live.current, signal);
    setFound(got);
    return got;
  });
  useEffect(() => {
    if (!found) void help.begin();
  }, []);
  useEffect(() => {
    if (found) drafts.set(source.id, found);
  }, [found]);
  const again = () => {
    drafts.delete(source.id);
    setFound(null);
    void help.begin();
  };
  const change = (patch: Partial<Found>) => setFound((f) => f && { ...f, ...patch });
  const steps = found?.steps ?? [];
  const topics = found?.topics ?? [];
  const setStep = (key: string, to: (s: Step) => Step) =>
    change({ steps: steps.map((s) => (s.key === key ? to(s) : s)) });
  const setTopic = (key: string, patch: Partial<Topic>) =>
    change({ topics: topics.map((t) => (t.key === key ? { ...t, ...patch } : t)) });
  const show = (kind: Open['kind'], id: string) => (e: { currentTarget: Element }) =>
    setOpen({ kind, id, point: at(e) });
  const chosen = steps.filter((s) => s.do !== 'skip');
  const before = data.prefs.meetings.read[source.id];
  const over = found?.done.filter((d) => d.on) ?? [];
  const save = async () => {
    if (!found) return;
    drafts.delete(source.id);
    onClose();
    await saveSteps(found, live.current);
    await live.current.setPrefs((now) => ({ meetings: seen(now.meetings, source.id, today) }));
    onSaved();
  };
  const name = (list: string | null) => {
    const l = look.lists.get(list ?? '');
    return l ? displayName(l.name) : 'Inbox';
  };
  /** Each opens the tags to change them; without any there is a place to add one. */
  const tags = (ids: string[], open: ReturnType<typeof show>) => {
    const own = ids.flatMap((id) => look.tags.get(id) ?? []);
    if (!own.length)
      return (
        <button className="chip" onClick={open}>
          <Hash size={13} />
          Tag
        </button>
      );
    return own.map((tag) => (
      <button key={tag.id} aria-label={`Tags: ${displayName(tag.name)}`} onClick={open}>
        <TagChip tag={tag} />
      </button>
    ));
  };
  const step = (s: Step) => {
    const day = dayFor(s.do, s.day, source, data);
    return (
      <li key={s.key} className={s.do === 'skip' ? 'off' : ''}>
        <div className="what">
          <textarea
            className="name"
            rows={1}
            aria-label="What there is to do"
            value={s.title}
            onChange={(e) => setStep(s.key, (x) => ({ ...x, title: e.target.value.replace(/\n/g, ' ') }))}
          />
          {s.notes && <small>{s.notes}</small>}
          {s.items.length > 0 && (
            <small className="parts">
              <ListChecks size={13} aria-hidden />
              {s.items.join(' · ')}
            </small>
          )}
          {s.same && (
            <small className="same">
              There is already “{s.same.title}”{s.do === 'skip' ? '' : ', this would be a second one'}
            </small>
          )}
          {s.like && s.do !== 'skip' && <small className="same">Sounds like “{s.like.title}”</small>}
        </div>
        <div className="to">
          <Seg
            label={`What to do with “${s.title}”`}
            value={s.do}
            options={WAYS}
            onChange={(to) => {
              setStep(s.key, (x) => ({ ...x, do: to }));
              if (to === 'follow' && !s.who) {
                const button = document.activeElement;
                if (button) setOpen({ kind: 'who', id: s.key, point: at({ currentTarget: button }) });
              }
            }}
          />
          {s.do === 'follow' && (
            <button className={`chip${s.who ? '' : ' need'}`} onClick={show('who', s.key)}>
              <UserRoundClock size={13} />
              {s.who || 'Who has it?'}
            </button>
          )}
          {s.do !== 'skip' && (
            <>
              <button
                className="chip"
                title={s.do === 'follow' ? 'When to check' : 'When to do it'}
                onClick={show('day', s.key)}
              >
                <CalendarDays size={13} />
                {day ? `${s.do === 'follow' ? 'Check ' : ''}${dayLabel(day, today)}` : 'No date'}
              </button>
              <button className="chip" title="The topic it belongs to" onClick={show('topic', s.key)}>
                <ListTree size={13} />
                {s.topic ? 'Topic' : 'On its own'}
              </button>
              {!s.topic && (
                <button className="chip" title="List" onClick={show('list', s.key)}>
                  <ListIcon list={look.lists.get(s.list ?? '')} size={13} />
                  {name(s.list)}
                </button>
              )}
              {tags(s.tags, show('tags', s.key))}
            </>
          )}
        </div>
      </li>
    );
  };
  const strangers = unnamed(steps);
  const own = steps.filter((s) => !s.topic || !topics.some((t) => t.key === s.topic));
  const picked = open && steps.find((s) => s.key === open.id);
  const tagged = open?.kind === 'topic-tags' && topics.find((t) => t.key === open.id);
  /** Everyone the notes name, to choose from. */
  const others = [...new Set(steps.map((s) => s.who).filter((w) => w && !isUnnamed(w)))];
  const page = (
    <>
      <div className="tidy steps-review">
        <p className="small muted row wrap">
          {dateText(source.day, today)}
          {before && `, gone through ${dateText(before, today)}`}
          {source.link && (
            <a className="link row" href={source.link} target="_blank" rel="noreferrer">
              Open the notes <ExternalLink size={13} />
            </a>
          )}
          {found && (
            <button className="link" onClick={again}>
              Read them again
            </button>
          )}
        </p>
        {!found ? (
          <Waiting state={help.state} text="Looking for the next steps…" begin={help.begin} end={onClose} />
        ) : (
          <>
            {strangers.length > 0 && (
              <section className="speakers">
                {strangers.map((who) => (
                  <div key={who} className="row">
                    <span className="grow">
                      Who is <b>{who}</b>?<small>They take: {steps.find((s) => s.who === who)!.title}</small>
                    </span>
                    <button className="btn small" onClick={show('speaker', who)}>
                      Choose
                    </button>
                  </div>
                ))}
              </section>
            )}
            {topics.map((t) => {
              const mine = steps.filter((s) => s.topic === t.key);
              if (!mine.length) return null;
              const far = t.task && data.steps.get(t.task.id);
              return (
                <section key={t.key} className="topic">
                  <header>
                    <ListTree size={16} aria-hidden />
                    {t.task ? (
                      <b className="grow">{t.title}</b>
                    ) : (
                      <input
                        className="grow"
                        aria-label="Name of the new topic"
                        value={t.title}
                        onChange={(e) => setTopic(t.key, { title: e.target.value })}
                      />
                    )}
                    <span className="small muted">{t.task ? far && stepsText(far) : 'New topic'}</span>
                    {t.task ? (
                      <span className="chip" title="A step goes where its topic is">
                        <ListIcon list={look.lists.get(t.list ?? '')} size={13} />
                        {name(t.list)}
                      </span>
                    ) : (
                      <>
                        <button className="chip on" title="List" onClick={show('topic-list', t.key)}>
                          <ListIcon list={look.lists.get(t.list ?? '')} size={13} />
                          {name(t.list)}
                        </button>
                        {tags(tagsOf(t, steps), show('topic-tags', t.key))}
                      </>
                    )}
                  </header>
                  <ul>{mine.map(step)}</ul>
                </section>
              );
            })}
            {own.length > 0 && (
              <section className="topic">
                <header>
                  <ListTodo size={16} aria-hidden />
                  <b className="grow">On their own</b>
                </header>
                <ul>{own.map(step)}</ul>
              </section>
            )}
            {found.done.length > 0 && (
              <section>
                <h3>
                  <CircleCheck size={16} />
                  Looks finished <span className="muted">{found.done.length}</span>
                </h3>
                <ul>
                  {found.done.map((d) => (
                    <li key={d.task.id} className={d.on ? '' : 'off'}>
                      <label>
                        <input
                          type="checkbox"
                          checked={d.on}
                          onChange={() =>
                            change({ done: found.done.map((x) => (x === d ? { ...x, on: !x.on } : x)) })
                          }
                        />
                        <span className="what">
                          <span className="name">{d.task.title}</span>
                          <small>{[parentOf(d.task, data)?.title, d.why].filter(Boolean).join(': ')}</small>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {!steps.length && !found.done.length && <p className="muted">No next steps in these notes.</p>}
            <footer className="row">
              <span className="grow small muted">
                Nothing changes before you save. One undo takes all back.
              </span>
              <button className="btn" onClick={onClose}>
                Not now
              </button>
              <button
                className="btn main"
                // With nothing chosen the meeting still counts as gone through.
                disabled={chosen.some((s) => s.do === 'follow' && !s.who)}
                onClick={() => void save()}
              >
                <Check size={16} />
                {[
                  chosen.length ? `Add ${chosen.length}` : '',
                  over.length ? `${chosen.length ? 'close' : 'Close'} ${over.length}` : '',
                ]
                  .filter(Boolean)
                  .join(', ') || 'Add nothing'}
              </button>
            </footer>
          </>
        )}
      </div>
      {open && picked && (open.kind === 'who' || open.kind === 'day' || open.kind === 'topic') && (
        <>
          {open.kind === 'who' && (
            <PersonPicker
              point={open.point}
              value={picked.who || null}
              more={others}
              own="My task"
              onPick={(who) => setStep(picked.key, (s) => ({ ...givenTo({ ...s, do: 'follow' }, who) }))}
              onClose={() => setOpen(null)}
            />
          )}
          {open.kind === 'day' && (
            <Popover point={open.point} onClose={() => setOpen(null)}>
              <div className="date-pop">
                <MonthGrid
                  from={dayFor(picked.do, picked.day, source, data)}
                  onPick={(day) => {
                    setStep(picked.key, (s) => ({ ...s, day }));
                    setOpen(null);
                  }}
                />
                {picked.day && (
                  <button
                    className="btn small"
                    onClick={() => {
                      setStep(picked.key, (s) => ({ ...s, day: null }));
                      setOpen(null);
                    }}
                  >
                    {picked.do === 'follow' ? 'As suggested' : 'No date'}
                  </button>
                )}
              </div>
            </Popover>
          )}
          {open.kind === 'topic' && (
            <TopicPicker
              point={open.point}
              value={picked.topic}
              topics={topics}
              tasks={data.tasks}
              onPick={(to) => {
                if (to && !topics.some((t) => t.key === to.key))
                  change({
                    topics: [...topics, to],
                    steps: steps.map((s) => (s === picked ? { ...s, topic: to.key } : s)),
                  });
                else
                  setStep(picked.key, (s) => ({
                    ...s,
                    topic: to?.key ?? null,
                    // It stays where it would have gone.
                    list: to ? s.list : (topics.find((t) => t.key === s.topic)?.list ?? s.list),
                  }));
              }}
              onClose={() => setOpen(null)}
            />
          )}
        </>
      )}
      {open?.kind === 'list' && (
        <ListPicker
          point={open.point}
          onClose={() => setOpen(null)}
          onPick={(list) => setStep(open.id, (s) => ({ ...s, list }))}
        />
      )}
      {open?.kind === 'topic-list' && (
        <ListPicker
          point={open.point}
          onClose={() => setOpen(null)}
          onPick={(list) => setTopic(open.id, { list })}
        />
      )}
      {open?.kind === 'tags' && picked && (
        <TagPicker
          point={open.point}
          value={picked.tags}
          onClose={() => setOpen(null)}
          onChange={(tags) => setStep(open.id, (s) => ({ ...s, tags }))}
        />
      )}
      {open && tagged && (
        <TagPicker
          point={open.point}
          value={tagsOf(tagged, steps)}
          onClose={() => setOpen(null)}
          onChange={(tags) => setTopic(open.id, { tags })}
        />
      )}
      {open?.kind === 'speaker' && (
        <PersonPicker
          point={open.point}
          value=""
          more={others}
          own="That is me"
          onPick={(who) =>
            change({ steps: steps.map((s) => (s.who === open.id ? givenTo(known(s, who), who) : s)) })
          }
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
  if (!inline)
    return (
      <Modal title={source.title} wide onClose={onClose}>
        {page}
      </Modal>
    );
  return (
    <section className="panel open-meeting" aria-label={source.title}>
      <div className="row">
        <h2 className="grow">{source.title}</h2>
        <button className="icon-btn" aria-label="Close" onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      {page}
    </section>
  );
}
/** Once it is clear that a skipped step is the owner's, it is not skipped any more, unless it is there already. */
const known = (s: Step, who: string): Step => (!who && !s.same ? { ...s, do: 'mine' } : s);
const parentOf = (t: Task, data: Data) => data.taskById.get(t.parent_id ?? '');

/** Chooses what a step goes under: a topic of this meeting, any open task, a new topic, or nothing. */
function TopicPicker({
  point,
  value,
  topics,
  tasks,
  onPick,
  onClose,
}: {
  point: Point;
  value: string | null;
  topics: Topic[];
  tasks: Task[];
  onPick: (to: Topic | null) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const has = (title: string) => fold(title).includes(fold(q.trim()));
  const pick = (to: Topic | null) => {
    onPick(to);
    onClose();
  };
  const row = (t: Topic) => (
    <button key={t.key} className={`item${t.key === value ? ' on' : ''}`} onClick={() => pick(t)}>
      <ListTree size={16} />
      <span className="grow">{t.title}</span>
      {t.key === value && <Check size={15} />}
    </button>
  );
  const more = tasks
    .filter((t) => q.trim() && t.kind !== 'note' && !t.parent_id && !t.repeat_rule && has(t.title))
    .filter((t) => !topics.some((x) => x.key === t.id))
    .slice(0, 8);
  return (
    <Popover point={point} onClose={onClose}>
      <input
        className="field"
        autoFocus
        aria-label="Topic"
        placeholder="Find or name a topic"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {topics.filter((t) => has(t.title)).map(row)}
      {more.map((task) =>
        row({ key: task.id, title: task.title, list: task.list_id, tags: task.tag_ids, task }),
      )}
      {q.trim() && (
        <button
          className="item"
          onClick={() => pick({ key: newId(), title: q.trim(), list: null, tags: null })}
        >
          <Plus size={16} />
          <span className="grow">New topic “{q.trim()}”</span>
        </button>
      )}
      <hr />
      <button className={`item${value ? '' : ' on'}`} onClick={() => pick(null)}>
        <CornerDownRight size={16} />
        <span className="grow">On its own</span>
      </button>
    </Popover>
  );
}
