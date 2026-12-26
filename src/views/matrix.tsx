import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlarmClock,
  AlignLeft,
  ChevronRight,
  CornerDownRight,
  ListChecks,
  ListTree,
  Paperclip,
  Pencil,
  Repeat,
} from 'lucide-react';
import { Fragment, type ReactNode, useEffect, useMemo, useState } from 'react';
import { ListIcon } from '@/components/item-icon';
import { Peek, usePeek } from '@/components/peek';
import { confirmDate, PutOffBit, TagChip, TaskMenu, Tick, whenText } from '@/components/task-bits';
import { useData } from '@/data';
import { addDays, isOverdue, moveToDay } from '@/lib/dates';
import { db } from '@/lib/db';
import { setMany } from '@/lib/tasks';
import { displayName } from '@/lib/list-icons';
import type { Priority, Task, TaskRule } from '@/lib/types';
import {
  DATE_CHOICES,
  daysAway,
  DEFAULT_QUADRANTS,
  horizons,
  leader,
  matchesRule,
  nest,
  PRIORITIES,
  type Quadrant,
  quadrantOf,
  sortTasks,
} from '@/lib/views';
import { Modal, type Point, Seg, Title } from '@/ui';

const TONES = ['q1', 'q2', 'q3', 'q4'];
/** The smallest change that makes a task fit a quadrant's rule. */
export function fit(t: Task, q: Quadrant, today: string): Partial<Task> {
  const { priorities, dates } = q.rule;
  const patch: Partial<Task> = {};
  if (priorities?.length && !priorities.includes(t.priority)) patch.priority = priorities[0] as Priority;
  if (dates?.length && !matchesRule(t, { dates }, today)) {
    const pick = dates.find((d) => d !== 'overdue') ?? 'today';
    if (pick === 'none')
      Object.assign(patch, { start_at: null, due_at: null, all_day: true, repeat_rule: null, reminders: [] });
    else if (pick !== 'repeat')
      Object.assign(
        patch,
        moveToDay(t, pick === 'today' ? today : pick === 'later' ? addDays(today, 7) : addDays(today, 1)),
      );
  }
  return patch;
}
const NUMERALS = ['I', 'II', 'III', 'IV'];
const FOLDS = 'sd-matrix-folds';
/** Groups and tasks that are folded, kept on this device. */
function useFolds(): [(key: string, start?: boolean) => boolean, (key: string, shut: boolean) => void] {
  const [folds, setFolds] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem(FOLDS) ?? '{}') as Record<string, boolean>;
    } catch {
      return {};
    }
  });
  return [
    (key, start = false) => folds[key] ?? start,
    (key, shut) => {
      const next = { ...folds, [key]: shut };
      localStorage.setItem(FOLDS, JSON.stringify(next));
      setFolds(next);
    },
  ];
}
function Box({
  i,
  q,
  count,
  onEdit,
  children,
}: {
  i: number;
  q: Quadrant;
  count: number;
  onEdit: () => void;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: i });
  return (
    <section
      ref={setNodeRef}
      className={isOver ? 'over' : undefined}
      style={{ ['--q' as string]: `var(--${TONES[i]})`, ['--q-soft' as string]: `var(--${TONES[i]}-soft)` }}
    >
      <header>
        <span className="numeral" aria-hidden>
          {NUMERALS[i]}
        </span>
        <span className="names">
          <h2>{q.name}</h2>
          <span className="hint">{q.hint ?? DEFAULT_QUADRANTS[i]!.hint}</span>
        </span>
        <span className="chip">{count}</span>
        <span className="grow" />
        <button className="icon-btn" aria-label={`Edit ${q.name}`} onClick={onEdit}>
          <Pencil size={15} />
        </button>
      </header>
      <div className="rows">
        {children}
        {!count && <p className="muted small">Nothing here.</p>}
      </div>
    </section>
  );
}
type RowProps = {
  kids?: number;
  shut?: boolean;
  under?: boolean;
  /** It goes where its parent goes, so it cannot be dragged away. */
  fixed: boolean;
  hasFile: boolean;
  onFold?: () => void;
  onOpen: () => void;
  onMenu: (p: Point) => void;
};
/** One line per task: what it is on the left, where it belongs and when it is due on the right. */
function Line({ t, kids, hasFile }: { t: Task } & Pick<RowProps, 'kids' | 'hasFile'>) {
  const { look, today, now, listOf, taskById } = useData();
  const list = listOf(t);
  const tags = t.tag_ids.flatMap((id) => look.tags.get(id) ?? []);
  const parent = t.parent_id && taskById.get(t.parent_id);
  return (
    <>
      <Tick task={t} />
      <span className="name clip" title={t.title}>
        {parent && <CornerDownRight size={13} strokeWidth={2.5} aria-label={`Subtask of ${parent.title}`} />}
        {t.title || 'Untitled'}
      </span>
      <span className="tags">
        {tags.slice(0, 2).map((tag) => (
          <TagChip key={tag.id} tag={tag} />
        ))}
        {tags.length > 2 && (
          <span
            className="chip"
            title={tags
              .slice(2)
              .map((x) => displayName(x.name))
              .join(', ')}
          >
            +{tags.length - 2}
          </span>
        )}
      </span>
      <span className="list" title={list ? displayName(list.name) : 'Inbox'}>
        <ListIcon list={list} size={13} />
        <span className="clip">{list ? displayName(list.name) : 'Inbox'}</span>
      </span>
      <span className="signs">
        {hasFile && <Paperclip size={12} aria-label="Has files" />}
        {!!kids && <ListTree size={12} aria-label={`${kids} subtasks`} />}
        {t.items.length > 0 && <ListChecks size={12} aria-label="Has a checklist" />}
        {t.content.trim() && <AlignLeft size={12} aria-label="Has notes" />}
        {t.repeat_rule && <Repeat size={12} aria-label="Repeats" />}
        {t.reminders.length > 0 && <AlarmClock size={12} aria-label="Has a reminder" />}
        {t.progress > 0 && t.progress < 100 && (
          <i
            className="pie"
            role="img"
            aria-label={`${t.progress}% done`}
            title={`${t.progress}% done`}
            style={{ ['--part' as string]: t.progress / 100 }}
          />
        )}
      </span>
      <PutOffBit task={t} />
      <span className={`due${isOverdue(t, new Date(now)) ? ' late' : ''}`} title={whenText(t, today, true)}>
        {daysAway(t, today)}
      </span>
    </>
  );
}
function Row({ t, kids, shut, under, fixed, hasFile, onFold, onOpen, onMenu }: { t: Task } & RowProps) {
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id: t.id,
    data: { task: t },
    disabled: fixed,
  });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      className={`line${under ? ' under' : ''}${isDragging ? ' away' : ''}`}
      data-task={t.id}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && onOpen()}
      onClick={onOpen}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      {onFold ? (
        <button
          className="turn"
          aria-label={shut ? 'Show subtasks' : 'Hide subtasks'}
          aria-expanded={!shut}
          onClick={(e) => {
            e.stopPropagation();
            onFold();
          }}
        >
          <ChevronRight size={14} />
        </button>
      ) : (
        <span className="turn" />
      )}
      <Line t={t} kids={kids} hasFile={hasFile} />
    </div>
  );
}
export function MatrixPage() {
  const { tasks, prefs, today, look, childTags, setPrefs, taskById } = useData();
  const [, open] = usePeek();
  const [edit, setEdit] = useState<number | null>(null);
  const [menu, setMenu] = useState<{ t: Task; point: Point } | null>(null);
  const [held, setHeld] = useState<Task | null>(null);
  const [folded, setFolded] = useFolds();
  useEffect(() => {
    document.title = 'Matrix · SmartDay';
  }, []);
  const files = useLiveQuery(
    async () =>
      new Set((await db.rows('attachments').toArray()).filter((a) => !a.deleted_at).map((a) => a.task_id)),
    [],
  );
  const sets = useMemo(() => {
    const out: Task[][] = [[], [], [], []];
    for (const t of tasks)
      if (t.kind !== 'note') {
        const i = quadrantOf(leader(t, taskById), prefs.quadrants, today, childTags);
        if (i >= 0) out[i]!.push(t);
      }
    return out.map((x) => sortTasks(x, 'date', look));
  }, [tasks, prefs.quadrants, today, childTags, look, taskById]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 7 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 280, tolerance: 8 } }),
  );
  const q = edit === null ? null : prefs.quadrants[edit]!;
  const put = (next: Quadrant) =>
    setPrefs({ quadrants: prefs.quadrants.map((x, i) => (i === edit ? next : x)) });
  const lines = (all: Task[]) => {
    const { top, children } = nest(all);
    const line = (t: Task, under: boolean): ReactNode => {
      const kids = children.get(t.id) ?? [];
      const shut = folded(t.id, true);
      return (
        <Fragment key={t.id}>
          <Row
            t={t}
            under={under}
            kids={kids.length}
            shut={shut}
            fixed={leader(t, taskById) !== t}
            hasFile={!!files?.has(t.id)}
            onFold={kids.length ? () => setFolded(t.id, !shut) : undefined}
            onOpen={() => open(t.id)}
            onMenu={(point) => setMenu({ t, point })}
          />
          {!shut && kids.map((k) => line(k, true))}
        </Fragment>
      );
    };
    return top.map((t) => line(t, false));
  };
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={({ active }) => setHeld((active.data.current?.task as Task) ?? null)}
      onDragCancel={() => setHeld(null)}
      onDragEnd={({ active, over }) => {
        setHeld(null);
        const t = active.data.current?.task as Task;
        if (!over || !t) return;
        const patch = fit(t, prefs.quadrants[Number(over.id)]!, today);
        if (Object.keys(patch).length)
          void confirmDate(
            setMany([t], patch, 'Moved'),
            [t],
            `Moved to ${prefs.quadrants[Number(over.id)]!.name}`,
          );
      }}
    >
      <header className="head">
        <Title
          kicker={`${sets.reduce((n, x) => n + x.length, 0)} open tasks`}
          title="What matters most."
          mark="matters most."
        />
      </header>
      <div className="matrix">
        {prefs.quadrants.map((x, i) => (
          <Box key={i} i={i} q={x} count={sets[i]!.length} onEdit={() => setEdit(i)}>
            {horizons(sets[i]!, today, taskById).map((g) => {
              const key = `${i}/${g.key}`;
              const shut = folded(key);
              return (
                <div key={g.key} className="step">
                  <button className={g.tone} aria-expanded={!shut} onClick={() => setFolded(key, !shut)}>
                    <ChevronRight size={14} />
                    {g.title}
                    <span className="muted">{g.tasks.length}</span>
                  </button>
                  {!shut && lines(g.tasks)}
                </div>
              );
            })}
          </Box>
        ))}
      </div>
      <DragOverlay dropAnimation={null}>
        {held && (
          <div className="line held">
            <Tick task={held} />
            <span className="name clip">{held.title}</span>
          </div>
        )}
      </DragOverlay>
      {menu && <TaskMenu tasks={[menu.t]} point={menu.point} onClose={() => setMenu(null)} onOpen={open} />}
      {q && (
        <Modal title="Edit this box" onClose={() => setEdit(null)}>
          <div className="stack">
            <input
              className="field"
              aria-label="Name"
              value={q.name}
              onChange={(e) => put({ ...q, name: e.target.value })}
            />
            <input
              className="field"
              aria-label="What belongs here"
              placeholder="What belongs here"
              value={q.hint ?? DEFAULT_QUADRANTS[edit!]!.hint}
              onChange={(e) => put({ ...q, hint: e.target.value })}
            />
            <RuleEditor rule={q.rule} onChange={(rule) => put({ ...q, rule })} />
            <div className="row">
              <button className="btn" onClick={() => put(DEFAULT_QUADRANTS[edit!]!)}>
                Use the default
              </button>
              <span className="grow" />
              <button className="btn main" onClick={() => setEdit(null)}>
                Done
              </button>
            </div>
          </div>
        </Modal>
      )}
      <Peek />
    </DndContext>
  );
}
function RuleEditor({ rule, onChange }: { rule: TaskRule; onChange: (r: TaskRule) => void }) {
  const { lists, tags } = useData();
  const flip = <T,>(xs: T[] | undefined, x: T) =>
    xs?.includes(x) ? xs.filter((y) => y !== x) : [...(xs ?? []), x];
  const chips = <T extends string | number>(
    name: string,
    options: [T, string][],
    on: T[] | undefined,
    put: (v: T[]) => void,
  ) => (
    <div>
      <h3>{name}</h3>
      <div className="row wrap">
        {options.map(([x, label]) => (
          <button
            type="button"
            key={x}
            className={`chip${on?.includes(x) ? ' on' : ''}`}
            aria-pressed={!!on?.includes(x)}
            onClick={() => put(flip(on, x))}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <div className="stack">
      <div className="row small">
        A task must match
        <Seg
          label="A task must match"
          value={rule.match ?? 'all'}
          options={[
            ['all', 'Every part'],
            ['any', 'Any part'],
          ]}
          onChange={(match) => onChange({ ...rule, match })}
        />
      </div>
      {chips('Date', DATE_CHOICES, rule.dates, (dates) => onChange({ ...rule, dates }))}
      {chips<Priority>(
        'Priority',
        PRIORITIES.map((p) => [p.value, p.name]),
        rule.priorities,
        (priorities) => onChange({ ...rule, priorities }),
      )}
      {chips(
        'Lists',
        [['inbox', 'Inbox'], ...lists.map((l): [string, string] => [l.id, displayName(l.name)])],
        rule.lists,
        (x) => onChange({ ...rule, lists: x }),
      )}
      {chips(
        'Tags',
        tags.map((t) => [t.id, displayName(t.name)]),
        rule.tags,
        (x) => onChange({ ...rule, tags: x }),
      )}
      <label className="row small">
        <input
          type="checkbox"
          checked={!!rule.noTags}
          onChange={(e) => onChange({ ...rule, noTags: e.target.checked })}
        />
        Include tasks without tags
      </label>
      {chips(
        'Kind',
        [
          ['task', 'Tasks'],
          ['note', 'Notes'],
        ],
        rule.kinds,
        (kinds) => onChange({ ...rule, kinds }),
      )}
      <input
        className="field"
        placeholder="Contains the words…"
        aria-label="Contains the words"
        value={rule.keyword ?? ''}
        onChange={(e) => onChange({ ...rule, keyword: e.target.value })}
      />
    </div>
  );
}
