import {
  DndContext,
  PointerSensor,
  pointerWithin,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { Pencil } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { Peek, usePeek } from '@/components/peek';
import { QuickAdd } from '@/components/quick-add';
import { Meta, TaskMenu, Tick } from '@/components/task-bits';
import { useData } from '@/data';
import { addDays, allDayIso, moveToDay } from '@/lib/dates';
import { setMany } from '@/lib/tasks';
import { displayName } from '@/lib/list-icons';
import type { Priority, Task, TaskRule } from '@/lib/types';
import {
  DATE_CHOICES,
  DEFAULT_QUADRANTS,
  groupTasks,
  matchesRule,
  PRIORITIES,
  type Quadrant,
  quadrantOf,
  sortTasks,
} from '@/lib/views';
import { Modal, type Point, Title, toast } from '@/ui';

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
      style={{
        background: `color-mix(in srgb, var(--${TONES[i]}-soft) 45%, var(--card))`,
        border: `1px solid ${isOver ? 'var(--brand)' : 'var(--line)'}`,
        boxShadow: isOver ? 'var(--ring)' : 'var(--rest)',
        borderRadius: 20,
        padding: 12,
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
      }}
    >
      <div className="row">
        <h2 className="grow row" style={{ color: `var(--${TONES[i]})` }}>
          {q.name}
          <span className="chip" style={{ background: `var(--${TONES[i]}-soft)` }}>
            {count}
          </span>
        </h2>
        <button className="icon-btn" aria-label={`Edit ${q.name}`} onClick={onEdit}>
          <Pencil size={15} />
        </button>
      </div>
      <div style={{ overflowY: 'auto', flex: 1 }}>{children}</div>
    </section>
  );
}
function Card({ t, onOpen, onMenu }: { t: Task; onOpen: () => void; onMenu: (p: Point) => void }) {
  const { setNodeRef, listeners, transform, isDragging } = useDraggable({ id: t.id, data: { task: t } });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      className="task"
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && onOpen()}
      onClick={onOpen}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu({ x: e.clientX, y: e.clientY });
      }}
      style={{
        transform: transform ? `translate(${transform.x}px, ${transform.y}px)` : undefined,
        zIndex: isDragging ? 20 : undefined,
        position: 'relative',
      }}
    >
      <Tick task={t} />
      <div className="grow">
        <div className="t">{t.title}</div>
        <Meta task={t} />
      </div>
    </div>
  );
}
export function MatrixPage() {
  const { tasks, prefs, today, look, childTags, setPrefs } = useData();
  const [, open] = usePeek();
  const [edit, setEdit] = useState<number | null>(null);
  const [menu, setMenu] = useState<{ t: Task; point: Point } | null>(null);
  useEffect(() => {
    document.title = 'Matrix · SmartDay';
  }, []);
  const sets = useMemo(() => {
    const out: Task[][] = [[], [], [], []];
    for (const t of tasks)
      if (t.kind !== 'note') {
        const i = quadrantOf(t, prefs.quadrants, today, childTags);
        if (i >= 0) out[i]!.push(t);
      }
    return out.map((x) => sortTasks(x, 'date', look));
  }, [tasks, prefs.quadrants, today, childTags, look]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 7 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 280, tolerance: 8 } }),
  );
  const q = edit === null ? null : prefs.quadrants[edit]!;
  const put = (next: Quadrant) =>
    setPrefs({ quadrants: prefs.quadrants.map((x, i) => (i === edit ? next : x)) });
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragEnd={({ active, over }) => {
        const t = active.data.current?.task as Task;
        if (!over || !t) return;
        const patch = fit(t, prefs.quadrants[Number(over.id)]!, today);
        if (Object.keys(patch).length) {
          void setMany([t], patch, 'Moved');
          toast(`Moved to ${prefs.quadrants[Number(over.id)]!.name}`, true);
        }
      }}
    >
      <header className="head">
        <Title
          kicker={`${sets.reduce((n, x) => n + x.length, 0)} open tasks`}
          title="What matters most."
          mark="matters most."
        />
      </header>
      <div className="adder">
        <QuickAdd onAdded={(t) => open(t.id, true)} />
      </div>
      <div className="matrix">
        {prefs.quadrants.map((x, i) => (
          <Box key={i} i={i} q={x} count={sets[i]!.length} onEdit={() => setEdit(i)}>
            {groupTasks(sets[i]!, 'date', look).map((g) => (
              <div key={g.key} className={`group${g.tone ? ' behind' : ''}`} style={{ marginTop: 6 }}>
                <header>{g.title}</header>
                {g.tasks.map((t) => (
                  <Card
                    key={t.id}
                    t={t}
                    onOpen={() => open(t.id)}
                    onMenu={(point) => setMenu({ t, point })}
                  />
                ))}
              </div>
            ))}
          </Box>
        ))}
      </div>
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
      <label className="row small">
        A task must match
        <select
          className="field"
          style={{ width: 'auto' }}
          value={rule.match ?? 'all'}
          onChange={(e) => onChange({ ...rule, match: e.target.value as 'all' })}
        >
          <option value="all">every part</option>
          <option value="any">any part</option>
        </select>
      </label>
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
export { allDayIso };
