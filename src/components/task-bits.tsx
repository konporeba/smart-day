import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlarmClock,
  AlignLeft,
  Ban,
  CalendarDays,
  CalendarX2,
  Check,
  ChevronRight,
  ChevronsRight,
  Copy,
  CornerDownRight,
  FolderInput,
  Hash,
  Link,
  ListChecks,
  ListTree,
  Pin,
  Play,
  Repeat,
  SkipForward,
  Sparkles,
  StickyNote,
  Trash2,
  Undo2,
  UserRoundClock,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useData } from '@/data';
import {
  addDays,
  dateText,
  dayLabel,
  fromDay,
  hasDuration,
  isOverdue,
  lastDay,
  startDay,
  time,
  toLocal,
} from '@/lib/dates';
import { build, db } from '@/lib/db';
import { ownNotes } from '@/lib/keywords';
import { displayName } from '@/lib/list-icons';
import { tagNamed } from '@/lib/new-task';
import { putOffLevel, putOffNudge } from '@/lib/postpone';
import { commit } from '@/lib/store';
import {
  comesOn,
  dayOf,
  duplicate,
  moveToList,
  putOffNote,
  reopen,
  setMany,
  setTag,
  skip,
} from '@/lib/tasks';
import type { List, Priority, Tag, Task } from '@/lib/types';
import { fold, PRIORITIES } from '@/lib/views';
import { allClosed, isWaiting, personOf, samePerson, type Steps, stepsText } from '@/lib/waiting';
import { beside, Menu, type MenuItem, MenuItems, type Point, Popover, toast } from '@/ui';
import { DatePicker, DayMore, quickDays } from './date-picker';
import { finish, letGo } from './finish';
import { ListIcon, PriorityIcon, TagIcon } from './item-icon';
import { deleteTasks, saveDates, type Spot } from './reach';
import { handTo, PersonPicker, WaitingBit } from './waiting';

/** Notes as one plain line, without the marks that only make sense when formatted. */
const preview = (text: string) =>
  text
    .slice(0, 600)
    .replace(/^\s*([-*_])\1{2,}\s*$/gm, '')
    .replace(/^\s*[-*+] (\[[ xX]\] )?/gm, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\\(?=[^\w\s])/g, '')
    .replace(/[#*_>`\s]+/g, ' ')
    .trim()
    .slice(0, 140);
export function Tick({ task, onDone }: { task: Task; onDone?: () => void }) {
  const data = useData();
  if (task.kind === 'note')
    return <StickyNote size={19} style={{ color: 'var(--sun)', flex: 'none', marginTop: 2 }} />;
  const done = task.status !== 0;
  return (
    <button
      className={`tick${done ? ' done' : ''}`}
      aria-label={done ? `Reopen ${task.title}` : `Complete ${task.title}`}
      onClick={(e) => {
        e.stopPropagation();
        void (done ? reopen(task) : finish([task], data).then((yes) => yes && onDone?.()));
      }}
    >
      {task.status === -1 ? <Ban size={13} /> : <Check size={14} strokeWidth={3} />}
    </button>
  );
}
/** When a task is. In full, a day's name comes with its date. */
export function whenText(t: Task, today: string, full = false): string {
  if (!t.start_at) return '';
  const a = startDay(t)!;
  const b = lastDay(t)!;
  const clock = (iso: string) => time(toLocal(iso, t));
  const name = (day: string) => {
    const label = dayLabel(day, today);
    return !full || /\d/.test(label)
      ? label
      : `${label}, ${fromDay(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
  };
  if (a !== b) return `${name(a)} – ${name(b)}`;
  return `${name(a)}${t.all_day ? '' : `${full ? ',' : ''} ${clock(t.start_at)}${hasDuration(t) ? `–${clock(t.due_at!)}` : ''}`}`;
}
/** Confirms a change of date once it is saved. A task put off again also hears how often that was. */
export async function confirmDate(saved: Promise<void>, tasks: Task[], text: string) {
  await saved;
  const note = tasks.length === 1 ? await putOffNote(tasks[0]!) : null;
  toast(note ? `${text}. ${note}` : text, true);
}
/** How often an open task was postponed, in one of three colours. */
export function PutOffBit({ task: t }: { task: Task }) {
  const { putOffs, today } = useData();
  const moves = putOffs.get(t.id)?.now;
  if (!moves?.length || t.status !== 0) return null;
  const text = putOffNudge(moves, today);
  return (
    <span
      className="put-off"
      data-level={putOffLevel(moves.length)}
      role="img"
      aria-label={text}
      title={text}
    >
      <ChevronsRight size={13} strokeWidth={2.5} />
      {moves.length}×
    </span>
  );
}
/** A tag as a pastel pill in its own colour. */
export function TagChip({ tag, children }: { tag: Tag; children?: ReactNode }) {
  return (
    <span
      className="chip"
      style={{ background: `color-mix(in srgb, ${tag.color ?? 'var(--faint)'} 18%, transparent)` }}
    >
      <TagIcon tag={tag} size={12} />
      {displayName(tag.name)}
      {children}
    </span>
  );
}
/** Marks a subtask by the task it belongs to. Rows are never indented, so this is the only sign. */
function ParentBit({ id }: { id: string }) {
  const open = useData().taskById.get(id);
  // Finished and deleted parents are not among the open tasks.
  const stored = useLiveQuery(async () => (open ? undefined : db.rows('tasks').get(id)), [id, !open]);
  const parent = open ?? stored;
  if (!parent || parent.deleted_at) return null;
  return (
    <span className="row parent" title={`Subtask of ${parent.title}`}>
      <CornerDownRight size={14} strokeWidth={2.5} aria-label="Subtask of" />
      <span>{parent.title || 'Untitled'}</span>
    </span>
  );
}
/** A priority in a word, with its bars. */
const PriorityBit = ({ level }: { level: Priority }) => (
  <span className="row level" style={{ gap: 4 }} title={`${nameOf(level)} priority`}>
    <PriorityIcon level={level} size={13} />
    {nameOf(level)}
  </span>
);
const nameOf = (level: Priority) => PRIORITIES.find((p) => p.value === level)!.name;
/** How much of the checklist is ticked. */
const PartsBit = ({ task: t }: { task: Task }) => (
  <span className="row" style={{ gap: 4 }}>
    <ListChecks size={13} aria-label="Checklist" />
    {t.items.filter((i) => i.done).length}/{t.items.length}
  </span>
);
const WhenBit = ({ task: t }: { task: Task }) => {
  const { today, now } = useData();
  return (
    <span className={`row${isOverdue(t, new Date(now)) ? ' late' : ''}`} style={{ gap: 4 }}>
      <CalendarDays size={13} />
      {whenText(t, today)}
      {t.repeat_rule && <Repeat size={12} aria-label="Repeats" />}
      {t.reminders.length > 0 && <AlarmClock size={12} aria-label="Has a reminder" />}
    </span>
  );
};
const StepsBit = ({ task: t, steps }: { task: Task; steps: Steps }) => (
  <span className={`row${t.status === 0 && allClosed(steps) ? ' all-closed' : ''}`} style={{ gap: 4 }}>
    <ListTree size={13} aria-label="Subtasks" />
    {stepsText(steps)}
  </span>
);
/** What a subtask says about itself below its title. Tags it shares with its task are said there already. */
export function StepMeta({ task: t, parent }: { task: Task; parent: Task }) {
  const { look, steps: all } = useData();
  const steps = all.get(t.id);
  const tags = t.tag_ids
    .filter((id) => !parent.tag_ids.includes(id))
    .flatMap((id) => look.tags.get(id) ?? []);
  if (!t.start_at && !isWaiting(t) && !t.priority && !t.items.length && !steps && !tags.length) return null;
  return (
    <span className="step-meta">
      {t.start_at && <WhenBit task={t} />}
      <WaitingBit task={t} act short />
      {t.priority > 0 && <PriorityBit level={t.priority} />}
      {t.items.length > 0 && <PartsBit task={t} />}
      {steps && <StepsBit task={t} steps={steps} />}
      {tags.map((tag) => (
        <TagChip key={tag.id} tag={tag} />
      ))}
    </span>
  );
}
/** `act`: in a row that is not a button itself, so that what is in it can be pressed. */
export function Meta({ task: t, hideList, act }: { task: Task; hideList?: boolean; act?: boolean }) {
  const { look, listOf, prefs, putOffs, steps: all } = useData();
  const steps = all.get(t.id);
  const list = listOf(t);
  const bits: ReactNode[] = [];
  if (t.priority) bits.push(<PriorityBit key="i" level={t.priority} />);
  if (t.parent_id) bits.push(<ParentBit key="u" id={t.parent_id} />);
  if (isWaiting(t)) bits.push(<WaitingBit key="f" task={t} act={act} />);
  if (t.start_at) bits.push(<WhenBit key="w" task={t} />);
  if (putOffs.get(t.id)?.now.length && t.status === 0) bits.push(<PutOffBit key="o" task={t} />);
  if (t.items.length) bits.push(<PartsBit key="c" task={t} />);
  if (steps) bits.push(<StepsBit key="k" task={t} steps={steps} />);
  if (t.progress > 0 && (t.progress < 100 || (!t.status && !t.items.length)))
    bits.push(<span key="p">{t.progress}%</span>);
  if (!hideList)
    bits.push(
      <span key="l" className="row" style={{ gap: 4 }}>
        <ListIcon list={list} size={13} />
        {list ? displayName(list.name) : 'Inbox'}
      </span>,
    );
  for (const id of t.tag_ids) {
    const tag = look.tags.get(id);
    if (tag) bits.push(<TagChip key={id} tag={tag} />);
  }
  const notes = prefs.showDetails && preview(ownNotes(t.content));
  if (notes)
    bits.push(
      <span
        key="d"
        style={{ flexBasis: '100%', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}
      >
        <AlignLeft size={12} style={{ verticalAlign: -1 }} /> {notes}
      </span>,
    );
  return bits.length ? <div className="meta">{bits}</div> : null;
}

export function ListPicker({
  point,
  onPick,
  onAuto,
  onClose,
}: {
  point: Point;
  onPick: (id: string | null) => void;
  /** Leaves the choice to Claude. */
  onAuto?: () => void;
  onClose: () => void;
}) {
  const { lists } = useData();
  const [q, setQ] = useState('');
  const all: { id: string | null; name: string; list?: List }[] = [
    { id: null, name: 'Inbox' },
    ...lists.map((list) => ({ id: list.id, name: displayName(list.name), list })),
  ].filter((l) => fold(l.name).includes(fold(q)));
  return (
    <Popover point={point} onClose={onClose}>
      <input
        className="field"
        autoFocus
        placeholder="Find a list"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && all[0]) {
            onPick(all[0].id);
            onClose();
          }
        }}
      />
      {onAuto && !q && (
        <button
          className="item"
          onClick={() => {
            onAuto();
            onClose();
          }}
        >
          <Sparkles size={18} />
          AI picks the list
        </button>
      )}
      {all.map((l) => (
        <button
          key={l.id ?? 'inbox'}
          className="item"
          onClick={() => {
            onPick(l.id);
            onClose();
          }}
        >
          <ListIcon list={l.list} />
          {l.name}
        </button>
      ))}
    </Popover>
  );
}
/** Whether a typed name means this tag, with or without the emoji its stored name may start with. */
export function TagPicker({
  point,
  value,
  onChange,
  onClose,
}: {
  point: Point;
  value: string[];
  /** All that are ticked now, and the one that was just clicked. */
  onChange: (ids: string[], tag: string, on: boolean) => void;
  onClose: () => void;
}) {
  const { tags } = useData();
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState(value);
  const flip = (id: string) => {
    const on = !picked.includes(id);
    const ids = on ? [...picked, id] : picked.filter((x) => x !== id);
    setPicked(ids);
    onChange(ids, id, on);
  };
  const name = q.trim().replace(/^#/, '');
  const hits = tags.filter((t) => fold(t.name).includes(fold(name)));
  const add = async () => {
    const row = build('tags', { name, sort_order: (tags.at(-1)?.sort_order ?? 0) + 1024 });
    await commit('Tag added', [{ table: 'tags', id: row.id, patch: row }]);
    flip(row.id);
    setQ('');
  };
  const exact = tags.some((t) => tagNamed(t, name));
  return (
    <Popover point={point} onClose={onClose}>
      <input
        className="field"
        autoFocus
        placeholder="Find or create a tag"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || !name) return;
          if (hits[0]) {
            flip(hits[0].id);
            setQ('');
          } else void add();
        }}
      />
      {hits.map((t) => (
        <button
          key={t.id}
          className={`item${picked.includes(t.id) ? ' on' : ''}`}
          aria-pressed={picked.includes(t.id)}
          onClick={() => flip(t.id)}
        >
          <TagIcon tag={t} size={16} />
          <span className="grow">{displayName(t.name)}</span>
          {picked.includes(t.id) && <Check size={15} />}
        </button>
      ))}
      {name && !exact && (
        <button className="item" onClick={() => void add()}>
          <Hash size={15} />
          Create "{name}"
        </button>
      )}
    </Popover>
  );
}

/** The menu for one task or a selection: right-click, long press, or the ⋯ button. */
export function TaskMenu({
  tasks,
  point,
  onClose,
  onOpen,
  onMoved,
  extra = [],
}: {
  /** Of a repeating task it can be a later day: the task as it is then. */
  tasks: Task[];
  point: Point;
  onClose: () => void;
  onOpen?: (id: string) => void;
  /** Hears where the task is after its dates changed, or null when that day of it is gone. */
  onMoved?: (to: Spot | null) => void;
  /** Rows of the place it is opened from. */
  extra?: MenuItem[];
}) {
  const data = useData();
  const go = useNavigate();
  const [picking, setPicking] = useState(false);
  const [sub, setSub] = useState<{ kind: 'list' | 'tags' | 'who'; point: Point } | null>(null);
  const one = tasks.length === 1 ? tasks[0]! : null;
  const first = tasks[0];
  if (!first) return null;
  if (picking)
    return (
      <DatePicker
        point={point}
        value={first}
        title={one ? one.title : `${tasks.length} tasks`}
        skip={tasks.map((t) => t.id)}
        onClose={onClose}
        onSave={(w) => void saveDates(tasks, w, 'Date changed').then((to) => to && onMoved?.(to))}
      />
    );
  const { today } = data;
  const change = (to: (t: Task) => string | null, text: string) => {
    void saveDates(tasks, (t) => dayOf(t, to(t)), text).then((spot) => spot && onMoved?.(spot));
    onClose();
  };
  const move = (d: string | null) => change(() => d, d ? `Moved to ${dayLabel(d, today)}` : 'Date cleared');
  /** From the day each task is on; one without a date counts from today. */
  const dayOn = (t: Task) => addDays(startDay(t) ?? today, 1);
  const stored = one && data.taskById.get(one.id);
  /** A later day of a repeating task. */
  const later = !!stored && !!one.start_at && comesOn(stored, startDay(one)!);
  const dateButton = (name: string, icon: ReactNode, onPick: () => void, on = false, disabled = false) => (
    <button
      key={name}
      className={`icon-btn${on ? ' on' : ''}`}
      title={name}
      aria-label={name}
      aria-pressed={on}
      disabled={disabled}
      onClick={onPick}
    >
      {icon}
    </button>
  );
  const more = (kind: NonNullable<typeof sub>['kind'], icon: ReactNode, label: string) => (
    <button
      className={`item${sub?.kind === kind ? ' shown' : ''}`}
      aria-haspopup="dialog"
      aria-expanded={sub?.kind === kind}
      onClick={(e) => setSub(sub?.kind === kind ? null : { kind, point: beside(e) })}
    >
      {icon}
      <span className="grow">{label}</span>
      <ChevronRight size={16} />
    </button>
  );
  const pinned = tasks.every((t) => t.pinned);
  /** Who has all of them, when it is one person. */
  const who = tasks.every((t) => samePerson(personOf(t), personOf(first))) ? personOf(first) : '';
  const before: MenuItem[] = [
    {
      label: pinned ? 'Unpin' : 'Pin to top',
      icon: <Pin size={17} />,
      onPick: () => void setMany(tasks, { pinned: !pinned }, 'Pinned'),
    },
    {
      label: "Won't do",
      icon: <Ban size={17} />,
      onPick: () => void letGo(tasks, data).then((yes) => yes && later && onMoved?.(null)),
    },
    !!one?.repeat_rule && {
      label: 'Skip this time',
      icon: <SkipForward size={17} />,
      onPick: () => {
        void skip(one).then(() => later && onMoved?.(null));
        toast(later ? `${dateText(startDay(one)!, today)} skipped` : 'Skipped to the next date', true);
      },
    },
  ];
  const focus = data.prefs.features.focus && !!one && one.kind !== 'note';
  const after: MenuItem[] = [
    'line',
    focus && {
      label: 'Focus on this',
      icon: <Play size={17} />,
      onPick: () => go(`/focus?task=${one.id}`),
    },
    focus && 'line',
    !!one && {
      label: 'Duplicate',
      icon: <Copy size={17} />,
      onPick: () =>
        void duplicate(one).then((id) => {
          onOpen?.(id);
          toast('Duplicated', true);
        }),
    },
    !!one && {
      label: 'Copy link',
      icon: <Link size={17} />,
      onPick: () =>
        void navigator.clipboard
          .writeText(`${location.origin}/tasks/all?task=${one.id}`)
          .then(() => toast('Link copied')),
    },
    ...extra,
    {
      label: 'Move to Trash',
      icon: <Trash2 size={17} />,
      bad: true,
      onPick: () => {
        void deleteTasks(tasks).then((gone) => gone && gone !== 'all' && onMoved?.(null));
      },
    },
  ];
  return (
    <>
      <Popover point={point} onClose={onClose}>
        <div className="task-menu">
          {tasks.length > 1 && <p className="muted small count">{tasks.length} tasks</p>}
          <h3>Date</h3>
          <div className="icons" role="group" aria-label="Date">
            {quickDays(today).map(([name, d, icon]) =>
              dateButton(
                name,
                icon,
                () => move(d),
                tasks.every((t) => startDay(t) === d),
              ),
            )}
            {dateButton('+1 day', <DayMore />, () =>
              change(dayOn, one ? `Moved to ${dayLabel(dayOn(one), today)}` : 'Moved one day on'),
            )}
            {dateButton('Pick a date', <CalendarDays size={19} />, () => setPicking(true))}
            {dateButton(
              'Clear the date',
              <CalendarX2 size={19} />,
              () => move(null),
              false,
              !tasks.some((t) => t.start_at),
            )}
          </div>
          <h3>Priority</h3>
          <div className="icons" role="group" aria-label="Priority">
            {PRIORITIES.map((p) => {
              const on = tasks.every((t) => t.priority === p.value);
              return (
                <button
                  key={p.value}
                  className={`icon-btn${on ? ' on' : ''}`}
                  title={`${p.name} priority`}
                  aria-label={`${p.name} priority`}
                  aria-pressed={on}
                  onClick={() => {
                    void setMany(tasks, { priority: p.value }, 'Priority changed');
                    onClose();
                  }}
                >
                  <PriorityIcon level={p.value} size={19} />
                </button>
              );
            })}
          </div>
          <hr />
          <MenuItems items={before} onClose={onClose} />
          {more('list', <FolderInput size={17} />, 'Move to')}
          {more('tags', <Hash size={17} />, 'Tags')}
          {tasks.every((t) => t.kind !== 'note') &&
            more('who', <UserRoundClock size={17} />, who ? `Waiting for ${who}` : 'Waiting for')}
          <MenuItems items={after} onClose={onClose} />
        </div>
      </Popover>
      {sub?.kind === 'list' && (
        <ListPicker
          point={sub.point}
          onClose={onClose}
          onPick={(id) => {
            void moveToList(tasks, id);
            toast('Moved', true);
          }}
        />
      )}
      {sub?.kind === 'tags' && (
        <TagPicker
          point={sub.point}
          onClose={onClose}
          value={tasks.map((t) => t.tag_ids).reduce((a, b) => a.filter((x) => b.includes(x)))}
          onChange={(_, tag, on) => void setTag(tasks, tag, on)}
        />
      )}
      {sub?.kind === 'who' && (
        <PersonPicker
          point={sub.point}
          onClose={onClose}
          value={tasks.some(isWaiting) ? who : null}
          onPick={(name) => void handTo(tasks, name, data)}
        />
      )}
    </>
  );
}
export const RestoreIcon = Undo2;
export { Menu };
