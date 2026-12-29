import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlarmClock,
  CalendarDays,
  ChevronDown,
  ChevronsRight,
  CircleCheck,
  FileText,
  Hash,
  History,
  ListChecks,
  ListTree,
  MessageCircle,
  MessageSquare,
  MoreHorizontal,
  Paperclip,
  Plus,
  Repeat,
  SlidersHorizontal,
  Sparkles,
  StickyNote,
  Trash2,
  Type,
  UserRoundClock,
  X,
} from 'lucide-react';
import { lazy, type RefObject, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import { useData } from '@/data';
import { dateText, isOverdue } from '@/lib/dates';
import { build, db } from '@/lib/db';
import { forgetTask } from '@/lib/ask';
import { holdNotes, isVague, onPolishing, onVague, polishing, vagueOnes } from '@/lib/filing';
import { shownNotes } from '@/lib/keywords';
import { displayName } from '@/lib/list-icons';
import { type Move, putOffLevel, putOffText } from '@/lib/postpone';
import { commit, create, remove, update, write } from '@/lib/store';
import { supabase } from '@/lib/sync';
import { comesOn, moveToList, onDay, setMany, withItems } from '@/lib/tasks';
import type { Task } from '@/lib/types';
import { PRIORITIES, sortTasks } from '@/lib/views';
import { allClosed, isWaiting, personOf, stepsBy, stepsText } from '@/lib/waiting';
import { at, Menu, type Point, StillLoading, toast, useLoading } from '@/ui';
import { Checklist } from './checklist';
import { DatePicker } from './date-picker';
import { finish } from './finish';
import { FocusTime } from './focus-time';
import { ListIcon, PriorityIcon } from './item-icon';
import { Markdown } from './markdown';
import { Twins } from './new-task-help';
import { ProgressLine } from './progress-line';
import { fromTemplate, useTemplates } from './quick-add';
import { saveDates, type Spot } from './reach';
import { ListPicker, StepMeta, TagChip, TagPicker, TaskMenu, Tick, whenText } from './task-bits';
import type { Draft } from './task-card';
import { Improvement, Unstick, useImprove } from './task-help';
import { TaskTalk } from './task-talk';
import { handTo, PersonPicker, WaitingBanner, WaitingBit, waits } from './waiting';

/** Loaded with the first opened task: the editor is a third of the app's code. */
const Notes = lazy(() => import('./notes'));

type Open = {
  kind: 'date' | 'list' | 'tags' | 'who' | 'more' | 'priority' | 'add' | 'options' | 'progress';
  point: Point;
} | null;
/** A part of the task that shows only once it holds something. */
type Part = 'checklist' | 'subtask' | 'comment' | 'talk';

/** Text saved shortly after typing stops, and always when the field or the task is left. */
function useDraft(value: string, save: (v: string) => void): [string, (v: string) => void, () => void] {
  const [draft, setDraft] = useState(value);
  const dirty = useRef<string | null>(null);
  const saver = useRef(save);
  saver.current = save;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const flush = () => {
    clearTimeout(timer.current);
    if (dirty.current !== null) {
      const v = dirty.current;
      dirty.current = null;
      saver.current(v);
    }
  };
  useEffect(() => {
    if (dirty.current === null) setDraft(value);
  }, [value]);
  useEffect(() => {
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);
  return [
    draft,
    (v) => {
      setDraft(v);
      dirty.current = v;
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, 700);
    },
    flush,
  ];
}
type Place = {
  onClose: () => void;
  /** `key` is a task's id and a day, as in the calendar. */
  onOpen: (id: string, key?: string) => void;
  /** The later day of a repeating task that it was opened on. */
  day?: string;
  /** Laid out for a card beside the task, not for a panel. */
  card?: boolean;
  /** The task is new and not stored yet. */
  draft?: Draft | null;
  /** Leaves a new task without adding it. Any other way out adds it. */
  onCancel?: () => void;
};
export function TaskDetail({ id, draft, ...place }: Place & { id: string }) {
  const { onClose } = place;
  const stored = useLiveQuery(() => db.rows('tasks').get(id), [id]);
  const task = stored ?? draft?.task;
  useLoading(!task);
  if (!task)
    return place.card ? null : (
      <aside className="detail">
        <div className="head">
          <span className="grow" />
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
      </aside>
    );
  return <Editor key={id} task={task} draft={stored ? null : draft} {...place} />;
}
function Editor({ task: t, day, draft, card, onClose, onCancel, onOpen }: Place & { task: Task }) {
  const data = useData();
  const { today, now, look, listOf, putOffs, prefs } = data;
  const [open, setOpen] = useState<Open>(null);
  const fresh = (useLocation().state as { fresh?: string } | null)?.fresh === t.id;
  useEffect(() => (fresh ? holdNotes(t.id) : undefined), [fresh, t.id]);
  const polished = useSyncExternalStore(onPolishing, polishing).has(t.id);
  const templates = useTemplates();
  /** A new task with a page of its own, on a phone. */
  const page = !!draft && !card;
  /** The part just chosen under Add: shown while still empty, with the caret in it. */
  const [adding, setAdding] = useState<Part | null>(null);
  const formats = useRef<((p: Point) => void) | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [showLog, setShowLog] = useState(false);
  const moves = putOffs.get(t.id)?.now;
  const save = (patch: Partial<Task>, label = 'Changed') =>
    draft ? draft.set(patch) : void update('tasks', t.id, patch, label);
  const [title, setTitle, flushTitle] = useDraft(t.title, (v) => save({ title: v.replace(/\n/g, ' ') }));
  const [text, setText, flushText] = useDraft(t.content, (v) => save({ content: v }));
  const parent = useLiveQuery(
    async () => (t.parent_id && (await db.rows('tasks').get(t.parent_id))) || null,
    [t.parent_id],
  );
  const below = useLiveQuery(
    async () =>
      (await db.rows('tasks').where('parent_id').equals(t.id).toArray()).filter((k) => !k.deleted_at),
    [t.id],
  );
  useLoading(parent === undefined || !below);
  const kids = below ?? [];
  const steps = stepsBy(kids).get(t.id);
  const list = listOf(t);
  const later = !!day && comesOn(t, day);
  /** The task as it is on the day it was opened on. */
  const then = later ? onDay(t, day) : t;
  const follow = (to: Spot | null) => {
    if (!to) onClose();
    else if (to.id !== t.id || later) onOpen(to.id, `${to.id}/${to.day}`);
  };
  /** Open, so that it can still be helped along. */
  const alive = !draft && t.status === 0 && !t.deleted_at;
  const flush = () => {
    flushTitle();
    flushText();
  };
  const help = useImprove(t, flush);
  const talks = prefs.features.ask && !draft && !t.deleted_at;
  const unclear = isVague(t, useSyncExternalStore(onVague, vagueOnes));
  const show = (kind: NonNullable<Open>['kind']) => (e: { currentTarget: Element }) =>
    setOpen({ kind, point: at(e) });
  const addKid = async (name: string) => {
    await create('tasks', {
      title: name,
      parent_id: t.id,
      list_id: t.list_id,
      section_id: t.section_id,
      sort_order: Math.max(0, ...kids.map((k) => k.sort_order)) + 1024,
    });
  };
  const close = () => setOpen(null);
  const name = useRef<HTMLTextAreaElement>(null);
  /** Files, comments and the like belong to a stored task. */
  const stored = (then: () => void) => {
    if (!draft || draft.keep()) return then();
    toast('Give it a title first');
    name.current?.focus();
  };
  return (
    <aside className="detail" aria-label="Task">
      <div className="head" style={{ borderBottom: '1px solid var(--line)' }}>
        {page ? (
          <button className="icon-btn" aria-label="Cancel" onClick={onCancel}>
            <X size={20} />
          </button>
        ) : draft ? (
          <span className="tick" />
        ) : (
          <Tick task={then} onDone={later ? onClose : undefined} />
        )}
        {card ? (
          <>
            <span className="sep" />
            <button
              className={`when-text${!draft && isOverdue(then, new Date(now)) ? ' late' : ''}`}
              aria-label="Date"
              onClick={show('date')}
            >
              <CalendarDays size={17} />
              <span className="clip">{whenText(then, today, true) || 'Add a date'}</span>
              {t.repeat_rule && <Repeat size={14} aria-label="Repeats" />}
              {t.reminders.length > 0 && <AlarmClock size={14} aria-label="Has a reminder" />}
            </button>
          </>
        ) : (
          <button className="chip" onClick={show('date')}>
            <CalendarDays size={14} />
            {whenText(then, today) || 'Add a date'}
          </button>
        )}
        <span className="grow" />
        <button
          className="icon-btn"
          aria-label="Priority"
          title={`Priority: ${PRIORITIES.find((p) => p.value === t.priority)!.name}`}
          onClick={show('priority')}
        >
          <PriorityIcon level={t.priority} size={18} button />
        </button>
        {page && (
          <button className="btn main small" onClick={() => stored(onClose)}>
            Add
          </button>
        )}
        {!card && !draft && (
          <>
            <button className="icon-btn" aria-label="More" onClick={show('more')}>
              <MoreHorizontal size={18} />
            </button>
            <button className="icon-btn" aria-label="Close" onClick={onClose}>
              <X size={18} />
            </button>
          </>
        )}
      </div>
      {!draft && !later && t.status === 0 && t.kind !== 'note' && !t.deleted_at && (
        <ProgressLine value={t.progress} onChange={(progress) => save({ progress }, 'Progress changed')} />
      )}
      <div className="body stack" style={{ alignContent: 'start' }}>
        {t.deleted_at && (
          <div className="banner" role="status">
            <Trash2 size={17} />
            <span className="grow">This task is in Trash</span>
            <button className="btn small" onClick={() => save({ deleted_at: null }, 'Restored')}>
              Restore
            </button>
          </div>
        )}
        {alive && isWaiting(t) && (
          <WaitingBanner task={then} onMoved={follow} onDone={later ? onClose : undefined} />
        )}
        {!draft && !later && moves && moves.length > 0 && !isWaiting(t) && <PutOffs moves={moves} />}
        {alive &&
          !later &&
          moves &&
          t.kind !== 'note' &&
          !isWaiting(t) &&
          putOffLevel(moves.length) === 3 &&
          // A step that has its day is a start already.
          !kids.some((k) => k.status === 0 && k.start_at) && <Unstick task={t} onClose={onClose} />}
        {parent && !parent.deleted_at && (
          <button className="muted small" style={{ textAlign: 'left' }} onClick={() => onOpen(parent.id)}>
            ↑ {parent.title}
          </button>
        )}
        <div className="row name-row">
          <textarea
            ref={name}
            className="title"
            rows={1}
            aria-label="Title"
            placeholder={draft ? 'What would you like to do?' : 'What needs doing?'}
            title={draft ? 'Try: Call Anna #home !high' : undefined}
            autoFocus={!!draft}
            value={draft ? draft.text : title}
            onChange={(e) =>
              draft ? draft.setText(e.target.value.replace(/\n/g, ' ')) : setTitle(e.target.value)
            }
            onBlur={flushTitle}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
              e.preventDefault();
              if (draft && card) onClose();
              else e.currentTarget.blur();
            }}
          />
          {card && !t.items.length && (
            <button
              className="icon-btn"
              aria-label="Checklist"
              title="Checklist"
              onClick={() => setAdding('checklist')}
            >
              <ListChecks size={17} />
            </button>
          )}
        </div>
        {draft && (
          <Twins
            title={t.title}
            but={t.id}
            onOpen={(id) => {
              // The one that is there takes its place, unless this one already says more.
              if (!t.content && !t.items.length) draft.setText('');
              onOpen(id);
            }}
          />
        )}
        {polished && (
          <p className="busy small" role="status">
            <i />
            Claude is polishing it…
          </p>
        )}
        {alive && help.state && <Improvement task={t} help={help} />}
        {alive && unclear && !help.state && !polished && (
          <p className="vague small">
            Will you know what this means in a week?
            <button className="link" onClick={() => void help.begin()}>
              Make it clearer
            </button>
          </p>
        )}
        <Suspense
          fallback={
            <StillLoading>
              <Markdown text={shownNotes(text)} />
            </StillLoading>
          }
        >
          <Notes
            value={draft ? t.content : text}
            onChange={draft ? (content) => draft.set({ content }) : setText}
            onLeave={flushText}
            autoFocus={fresh}
            openFormats={formats}
          />
        </Suspense>
        {(t.items.length > 0 || adding === 'checklist') && (
          <Checklist
            items={t.items}
            start={adding === 'checklist'}
            onLeave={() => setAdding(null)}
            onChange={(items) => save(withItems(t, items), 'Checklist changed')}
          />
        )}
        {(kids.length > 0 || adding === 'subtask') && (
          <section>
            <h3>
              Subtasks
              {steps && <span className="muted small steps">{stepsText(steps)}</span>}
            </h3>
            {sortTasks(kids, 'manual', look).map((k) => (
              <div
                key={k.id}
                className={`row${k.status ? ' muted' : ''}`}
                style={{ padding: '6px 0', cursor: 'pointer' }}
                onClick={() => onOpen(k.id)}
              >
                <Tick task={k} />
                <span className="grow">
                  <span style={{ textDecoration: k.status ? 'line-through' : undefined }}>{k.title}</span>
                  <StepMeta task={k} />
                </span>
                <WaitingBit task={k} act short />
                <span className="small muted">{whenText(k, today)}</span>
              </div>
            ))}
            {alive && allClosed(steps) && !t.repeat_rule && (
              <div className="all-done" role="status">
                <CircleCheck size={17} />
                <span className="grow">Every step is closed</span>
                <button
                  className="btn small main"
                  onClick={() => void finish([then], data).then((yes) => yes && later && onClose())}
                >
                  Close it
                </button>
              </div>
            )}
            <LineInput
              placeholder="Add a subtask"
              onAdd={addKid}
              start={adding === 'subtask'}
              onLeave={() => setAdding(null)}
            />
          </section>
        )}
        <div className="row wrap chip-row">
          {t.tag_ids
            .map((x) => look.tags.get(x))
            .filter((x) => !!x)
            .map((tag) => (
              <TagChip key={tag.id} tag={tag}>
                <button
                  aria-label={`Remove ${displayName(tag.name)}`}
                  onClick={() => save({ tag_ids: t.tag_ids.filter((x) => x !== tag.id) })}
                >
                  <X size={12} />
                </button>
              </TagChip>
            ))}
          {card && t.tag_ids.length > 0 ? (
            <button className="chip add" aria-label="Tag" title="Tag" onClick={show('tags')}>
              <Plus size={14} />
            </button>
          ) : (
            <button className={`chip${card ? ' add' : ''}`} onClick={show('tags')}>
              <Hash size={13} />
              Tag
            </button>
          )}
          {t.kind !== 'note' &&
            !t.deleted_at &&
            (draft && isWaiting(t) ? (
              <span className="wait">
                <UserRoundClock size={13} aria-hidden />
                Waiting for {personOf(t)}
                <button aria-label="Now mine" onClick={() => save({ waiting_for: null })}>
                  <X size={12} />
                </button>
              </span>
            ) : (
              !isWaiting(t) &&
              t.status === 0 && (
                <button
                  className={`chip${card ? ' add' : ''}`}
                  title="Someone else does it, and you check that it gets done"
                  onClick={show('who')}
                >
                  <UserRoundClock size={13} />
                  Waiting for
                </button>
              )
            ))}
          {alive && (
            <button
              className={`chip${card ? ' add' : ''}`}
              title="Suggests a clearer title, a description, key words and a checklist"
              disabled={!!help.state}
              onClick={() => void help.begin()}
            >
              <Sparkles size={13} />
              Improve
            </button>
          )}
          {talks && (
            <button
              className={`chip${card ? ' add' : ''}`}
              title="Ask Claude about this task, also for research on the web"
              onClick={() => setAdding('talk')}
            >
              <MessageCircle size={13} />
              Ask
            </button>
          )}
        </div>
        {prefs.features.focus && !draft && t.kind !== 'note' && <FocusTime task={t} kids={kids} />}
        <Files taskId={t.id} picker={picker} />
        <Comments taskId={t.id} start={adding === 'comment'} onLeave={() => setAdding(null)} />
        {talks && (
          <TaskTalk
            task={t}
            start={adding === 'talk'}
            saved={flush}
            onLeave={() => setAdding(null)}
            onOpen={onOpen}
          />
        )}
        {showLog && <Log task={t} />}
      </div>
      <div
        className="head"
        style={{
          borderTop: card ? undefined : '1px solid var(--line)',
          position: 'sticky',
          bottom: 0,
          background: 'var(--card)',
        }}
      >
        <button className={card ? 'in-list' : 'chip'} title="List" onClick={show('list')}>
          {draft?.auto ? <Sparkles size={card ? 17 : 14} /> : <ListIcon list={list} size={card ? 17 : 14} />}
          <span className="name">
            {draft?.auto ? 'AI picks the list' : list ? displayName(list.name) : 'Inbox'}
          </span>
        </button>
        {!card && (
          <button className="chip" onClick={show('add')}>
            <Plus size={14} />
            Add
          </button>
        )}
        <span className="grow" />
        {card && (
          <button className="icon-btn" aria-label="Add" title="Add" onClick={show('add')}>
            <Plus size={18} />
          </button>
        )}
        <button
          className="icon-btn"
          aria-label="Format notes"
          title="Format notes"
          // The notes keep their selection.
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => formats.current?.(at(e))}
        >
          <Type size={17} />
        </button>
        {card ? (
          <>
            <button
              className="icon-btn"
              aria-label="Comment"
              title="Comment"
              onClick={() => stored(() => setAdding('comment'))}
            >
              <MessageSquare size={17} />
            </button>
            <button
              className="icon-btn"
              aria-label="More"
              title="More"
              onClick={(e) => {
                const point = at(e);
                stored(() => setOpen({ kind: 'more', point }));
              }}
            >
              <MoreHorizontal size={18} />
            </button>
          </>
        ) : (
          !draft && (
            <>
              <button
                className="icon-btn"
                aria-label="Task options"
                title="Task options"
                onClick={show('options')}
              >
                <SlidersHorizontal size={17} />
              </button>
              <button
                className={`icon-btn${showLog ? ' on' : ''}`}
                aria-label="Activity"
                title="Activity"
                onClick={() => setShowLog(!showLog)}
              >
                <History size={17} />
              </button>
            </>
          )
        )}
      </div>
      {open?.kind === 'date' && (
        <DatePicker
          point={open.point}
          value={then}
          title={title}
          skip={[t.id]}
          onClose={close}
          onSave={(w) =>
            draft ? draft.set(w) : void saveDates([then], w, 'Date changed').then((to) => to && follow(to))
          }
        />
      )}
      {open?.kind === 'list' && (
        <ListPicker
          point={open.point}
          onClose={close}
          onPick={(x) => (draft ? draft.set({ list_id: x, section_id: null }) : void moveToList([t], x))}
        />
      )}
      {open?.kind === 'tags' && (
        <TagPicker
          point={open.point}
          value={t.tag_ids}
          onClose={close}
          onChange={(tag_ids) => save({ tag_ids }, 'Tags changed')}
        />
      )}
      {open?.kind === 'who' && (
        <PersonPicker
          point={open.point}
          value={isWaiting(t) ? personOf(t) : null}
          onClose={close}
          onPick={(who) => (draft ? draft.set(waits(t, who, data)) : void handTo([then], who, data))}
        />
      )}
      {open?.kind === 'more' && (
        <TaskMenu
          tasks={[then]}
          point={open.point}
          onClose={close}
          onOpen={onOpen}
          onMoved={follow}
          extra={[
            !!card && {
              label: 'More options',
              icon: <SlidersHorizontal size={17} />,
              onPick: () => setOpen({ kind: 'options', point: open.point }),
            },
          ]}
        />
      )}
      {open?.kind === 'priority' && (
        <Menu
          point={open.point}
          onClose={close}
          items={PRIORITIES.map((p) => ({
            label: p.name,
            on: p.value === t.priority,
            icon: <PriorityIcon level={p.value} />,
            onPick: () => save({ priority: p.value }),
          }))}
        />
      )}
      {open?.kind === 'add' && (
        <Menu
          point={open.point}
          onClose={close}
          items={[
            {
              label: 'Checklist',
              icon: <ListChecks size={16} />,
              onPick: () => setAdding('checklist'),
            },
            t.kind !== 'note' && {
              label: 'Subtask',
              icon: <ListTree size={16} />,
              onPick: () => stored(() => setAdding('subtask')),
            },
            {
              label: 'File',
              icon: <Paperclip size={16} />,
              onPick: () => stored(() => picker.current?.click()),
            },
            {
              label: 'Comment',
              icon: <MessageSquare size={16} />,
              onPick: () => stored(() => setAdding('comment')),
            },
            ...(page && templates.length > 0
              ? [
                  'line' as const,
                  ...templates.map((x) => ({
                    label: x.title,
                    icon: <FileText size={16} />,
                    onPick: () => {
                      const { title, tag_ids = [], ...rest } = fromTemplate(x);
                      draft.setText(title!);
                      draft.set({ ...rest, tag_ids: [...new Set([...t.tag_ids, ...tag_ids])] });
                    },
                  })),
                ]
              : []),
          ]}
        />
      )}
      {open?.kind === 'options' && (
        <Menu
          point={open.point}
          onClose={close}
          items={[
            t.kind === 'note'
              ? {
                  label: 'Turn into a task',
                  icon: <CircleCheck size={16} />,
                  onPick: () => save({ kind: t.items.length ? 'checklist' : 'text' }),
                }
              : !kids.length &&
                !t.parent_id && {
                  label: 'Turn into a note (no checkbox)',
                  icon: <StickyNote size={16} />,
                  onPick: () => save({ kind: 'note' }),
                },
            'line',
            { label: 'Set progress…', onPick: () => setOpen({ kind: 'progress', point: open.point }) },
            {
              label: 'Save as template',
              onPick: () =>
                void create('templates', {
                  title: t.title,
                  content: t.content,
                  kind: t.kind,
                  items: t.items,
                  tag_ids: t.tag_ids,
                }).then(() => toast('Template saved')),
            },
            { label: 'Print', onPick: () => print() },
            !!card && {
              label: showLog ? 'Hide activity' : 'Show activity',
              icon: <History size={16} />,
              onPick: () => setShowLog(!showLog),
            },
          ]}
        />
      )}
      {open?.kind === 'progress' && (
        <Menu
          point={open.point}
          onClose={close}
          items={[0, 10, 25, 50, 75, 90].map((n) => ({
            label: `${n}%`,
            on: t.progress === n,
            onPick: () => void setMany([t], { progress: n }),
          }))}
        />
      )}
    </aside>
  );
}
function LineInput({
  placeholder,
  onAdd,
  start,
  onLeave,
}: {
  placeholder: string;
  onAdd: (v: string) => void | Promise<void>;
  /** Just chosen under Add, so it takes the caret. */
  start: boolean;
  /** Left with nothing typed. */
  onLeave: () => void;
}) {
  const [v, setV] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (start) input.current?.focus();
  }, [start]);
  return (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault();
        if (v.trim()) {
          void onAdd(v.trim());
          setV('');
        }
      }}
    >
      <Plus size={17} className="muted" />
      <input
        ref={input}
        className="grow"
        style={{ border: 0, background: 'none', outline: 0, padding: '7px 0' }}
        aria-label={placeholder}
        placeholder={placeholder}
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => !v.trim() && onLeave()}
      />
    </form>
  );
}
function Comments({ taskId, start, onLeave }: { taskId: string; start: boolean; onLeave: () => void }) {
  const found = useLiveQuery(
    async () =>
      (await db.rows('comments').where('task_id').equals(taskId).toArray())
        .filter((c) => !c.deleted_at)
        .sort((a, b) => a.created_at.localeCompare(b.created_at)),
    [taskId],
  );
  useLoading(!found);
  const rows = found ?? [];
  if (!rows.length && !start) return null;
  return (
    <section>
      <h3>Comments</h3>
      {rows.map((c) => (
        <div key={c.id} className="row" style={{ alignItems: 'start', padding: '6px 0' }}>
          <div className="grow">
            <Markdown text={c.body} />
            <span className="small muted">
              {new Date(c.created_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}
            </span>
          </div>
          <button
            className="icon-btn"
            aria-label="Delete comment"
            onClick={() => {
              void remove('comments', c.id, 'Comment deleted');
              toast('Comment deleted', true);
            }}
          >
            <Trash2 size={15} />
          </button>
        </div>
      ))}
      <LineInput
        placeholder="Write a comment"
        start={start}
        onLeave={onLeave}
        onAdd={async (body) => {
          await create('comments', { task_id: taskId, body });
        }}
      />
    </section>
  );
}
const MAX_FILE = 20 * 1024 * 1024;
function Files({ taskId, picker }: { taskId: string; picker: RefObject<HTMLInputElement | null> }) {
  const { userId } = useData();
  const found = useLiveQuery(
    async () =>
      (await db.rows('attachments').where('task_id').equals(taskId).toArray()).filter((a) => !a.deleted_at),
    [taskId],
  );
  useLoading(!found);
  const rows = found ?? [];
  const [urls, setUrls] = useState<Record<string, string>>({});
  const paths = rows.map((r) => r.path).join();
  useEffect(() => {
    if (paths && navigator.onLine)
      void supabase.storage
        .from('attachments')
        .createSignedUrls(paths.split(','), 3600)
        .then(({ data }) =>
          setUrls(
            Object.fromEntries(
              (data ?? []).flatMap((d) => (d.path && d.signedUrl ? [[d.path, d.signedUrl]] : [])),
            ),
          ),
        );
  }, [paths]);
  const add = async (files: FileList | null) => {
    for (const f of files ?? []) {
      if (f.size > MAX_FILE) {
        toast(`${f.name} is over 20 MB`);
        continue;
      }
      const row = build('attachments', { task_id: taskId, name: f.name, mime: f.type, size_bytes: f.size });
      row.path = `${userId}/${row.id}`;
      const { error } = await supabase.storage
        .from('attachments')
        .upload(row.path, f, { contentType: f.type || 'application/octet-stream' });
      if (error) toast(`Could not upload ${f.name}: ${error.message}`);
      else await write([{ table: 'attachments', id: row.id, patch: row }]);
    }
  };
  const input = (
    <input
      ref={picker}
      type="file"
      multiple
      hidden
      aria-label="Attach files"
      onChange={(e) => {
        void add(e.target.files);
        e.target.value = '';
      }}
    />
  );
  if (!rows.length) return input;
  return (
    <section>
      <div className="row">
        <h3 className="grow">Files</h3>
        <button className="icon-btn" aria-label="Attach files" onClick={() => picker.current?.click()}>
          <Paperclip size={16} />
        </button>
        {input}
      </div>
      {rows.map((a) => {
        const url = urls[a.path];
        return (
          <div key={a.id} className="row" style={{ padding: '4px 0' }}>
            {a.mime.startsWith('image/') && url ? (
              <a href={url} target="_blank" rel="noreferrer" className="grow">
                <img src={url} alt={a.name} style={{ maxWidth: '100%', maxHeight: 220, borderRadius: 10 }} />
              </a>
            ) : a.mime.startsWith('audio/') && url ? (
              <audio controls src={url} className="grow" />
            ) : (
              <a
                className="grow"
                href={url}
                target="_blank"
                rel="noreferrer"
                style={{ color: 'var(--brand)' }}
              >
                {a.name}{' '}
                <span className="muted small">{Math.max(1, Math.round(a.size_bytes / 1024))} KB</span>
              </a>
            )}
            <button
              className="icon-btn"
              aria-label={`Remove ${a.name}`}
              onClick={() => {
                void remove('attachments', a.id, 'File removed');
                toast('File removed', true);
              }}
            >
              <X size={15} />
            </button>
          </div>
        );
      })}
    </section>
  );
}
/** How often the task was postponed; opens to show each time. */
function PutOffs({ moves }: { moves: Move[] }) {
  const { today } = useData();
  const [shown, setShown] = useState(false);
  const level = putOffLevel(moves.length);
  return (
    <div className="put-offs small">
      <button className="put-off" data-level={level} aria-expanded={shown} onClick={() => setShown(!shown)}>
        <ChevronsRight size={15} strokeWidth={2.5} />
        {putOffText(moves, today)}
        <ChevronDown size={14} className="fold-mark" />
      </button>
      {shown && (
        <ol>
          {moves.map((m) => (
            <li key={m.on}>
              <span className="muted">On {dateText(m.on, today)}</span>
              {dateText(m.from, today)} → {dateText(m.to, today)}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
const ACTIONS: Record<string, string> = {
  completed: 'Completed',
  wont_do: "Marked as won't do",
  reopened: 'Reopened',
  date: 'Date changed',
  moved: 'Moved',
  skipped: 'Skipped',
  left_out: 'Taken out:',
};
function Log({ task }: { task: Task }) {
  const { today } = useData();
  const rows =
    useLiveQuery(
      async () =>
        (await db.rows('task_events').where('task_id').equals(task.id).toArray())
          // A change that was undone did not happen.
          .filter((e) => !e.deleted_at)
          .sort((a, b) => b.created_at.localeCompare(a.created_at)),
      [task.id],
    ) ?? [];
  const stamp = (iso: string) =>
    new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <section className="small muted">
      <h3>Activity</h3>
      {rows.slice(0, 50).map((r) => (
        <p key={r.id}>
          {stamp(r.created_at)}: {ACTIONS[r.action] ?? r.action}
          {typeof r.detail.day === 'string' &&
            ` ${dateText(r.detail.day, today)}${r.detail.on ? ' and all later ones' : ''}`}
          {r.action === 'date' && ` from ${r.detail.from ?? 'none'} to ${r.detail.to ?? 'none'}`}
          {typeof r.detail.ask === 'string' && `, waiting for ${r.detail.ask}`}
        </p>
      ))}
      <p>{stamp(task.created_at)}: Created</p>
    </section>
  );
}
export const purge = (tasks: Task[]) => {
  for (const t of tasks) void forgetTask(t.id);
  return commit(
    'Deleted for good',
    tasks.map((t) => ({
      table: 'tasks',
      id: t.id,
      patch: { title: '', content: '', items: [], deleted_at: '1970-01-01T00:00:00.000Z' },
    })),
  );
};
