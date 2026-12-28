import {
  DndContext,
  type DragEndEvent,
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
  ArrowDownUp,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Menu as MenuIcon,
  MoreHorizontal,
  Plus,
  Sparkles,
  Sunrise,
  Trash2,
  X,
} from 'lucide-react';
import { type MouseEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { ListFilter, NameModal } from '@/components/fields';
import { finish } from '@/components/finish';
import { QuickAdd, presetDay } from '@/components/quick-add';
import { ListIcon, PriorityIcon, TagIcon } from '@/components/item-icon';
import { inScope } from '@/components/scope';
import { Sidebar } from '@/components/sidebar';
import { saveDates } from '@/components/reach';
import { confirmDate, Meta, TaskMenu, Tick } from '@/components/task-bits';
import { purge, TaskDetail } from '@/components/task-detail';
import { TidyUp } from '@/components/tidy-up';
import { SMART, type SmartId, useData } from '@/data';
import { addDays, allDayIso, dayKey, dayLabel, fromDay, moveToDay, startDay } from '@/lib/dates';
import { db } from '@/lib/db';
import { displayName } from '@/lib/list-icons';
import { create, remove, update } from '@/lib/store';
import { moveToList, postpone, setMany, setParent, setTag } from '@/lib/tasks';
import { oldTasks } from '@/lib/tidying';
import type { Priority, Task, ViewMode, ViewOptions } from '@/lib/types';
import {
  between,
  entering,
  type Group,
  type GroupBy,
  groupTasks,
  nest,
  type SortBy,
  sortTasks,
} from '@/lib/views';
import { ask, at, Empty, isTyping, layersOpen, Menu, type Point, Title, toast } from '@/ui';
import { Recap } from './recap';
import { Timeline } from './timeline';

const GROUPS: [GroupBy, string][] = [
  ['date', 'Date'],
  ['section', 'Section'],
  ['priority', 'Priority'],
  ['list', 'List'],
  ['tag', 'Tag'],
  ['person', 'Person'],
  ['none', 'Nothing'],
];
const SORTS: [SortBy, string][] = [
  ['manual', 'My order'],
  ['date', 'Date'],
  ['priority', 'Priority'],
  ['title', 'Title'],
  ['tag', 'Tag'],
  ['created', 'Newest first'],
  ['modified', 'Last changed'],
];
type RowProps = {
  task: Task;
  kids: Map<string, Task[]>;
  hideList?: boolean;
  picked: Set<string>;
  openId: string | null;
  onPick: (t: Task, e: MouseEvent) => void;
  onMenu: (t: Task, p: Point) => void;
};

function Row({ task: t, kids, ...p }: RowProps) {
  const [fold, setFold] = useState(false);
  const mine = kids.get(t.id) ?? [];
  const drag = useDraggable({ id: t.id, data: { task: t }, disabled: t.status !== 0 });
  const drop = useDroppable({ id: `task:${t.id}`, data: { before: t }, disabled: t.status !== 0 });
  const press = useRef<ReturnType<typeof setTimeout>>(undefined);
  return (
    <>
      <div
        ref={(el) => {
          drag.setNodeRef(el);
          drop.setNodeRef(el);
        }}
        {...drag.listeners}
        className={`task${t.status ? ' done' : ''}${p.openId === t.id ? ' open' : ''}${p.picked.has(t.id) ? ' picked' : ''}`}
        role="button"
        tabIndex={0}
        data-task={t.id}
        style={{
          opacity: drag.isDragging ? 0.35 : 1,
          boxShadow: drop.isOver && !drag.isDragging ? '0 -3px 0 var(--brand)' : undefined,
          touchAction: 'pan-y',
        }}
        onClick={(e) => p.onPick(t, e)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.target === e.currentTarget) p.onPick(t, e as never);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          p.onMenu(t, { x: e.clientX, y: e.clientY });
        }}
        onTouchStart={(e) => {
          const x = e.touches[0]!;
          press.current = setTimeout(() => p.onMenu(t, { x: x.clientX, y: x.clientY }), 650);
        }}
        onTouchMove={() => clearTimeout(press.current)}
        onTouchEnd={() => clearTimeout(press.current)}
      >
        <Tick task={t} />
        <div className="grow">
          <div className="t">{t.title || 'Untitled'}</div>
          <Meta task={t} hideList={p.hideList} act />
        </div>
        {mine.length > 0 && (
          <button
            className="icon-btn"
            aria-label={fold ? 'Show subtasks' : 'Hide subtasks'}
            onClick={(e) => {
              e.stopPropagation();
              setFold(!fold);
            }}
          >
            {fold ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
          </button>
        )}
      </div>
      {!fold && mine.map((k) => <Row key={k.id} task={k} kids={kids} {...p} />)}
    </>
  );
}
function GroupBox({
  group: g,
  icon,
  board,
  children,
  onPostpone,
  onAdd,
  onMenu,
}: {
  group: Group;
  /** Of the list or tag this group stands for. */
  icon?: React.ReactNode;
  board: boolean;
  children: React.ReactNode;
  onPostpone?: () => void;
  onAdd?: () => void;
  onMenu?: (p: Point) => void;
}) {
  const [shut, setShut] = useState(false);
  const { setNodeRef, isOver } = useDroppable({
    id: `group:${g.key}`,
    data: { drop: g.drop },
    disabled: !g.drop,
  });
  return (
    <section ref={setNodeRef} className={`group${g.tone ? ' behind' : ''}${isOver ? ' over' : ''}`}>
      {(g.title || board) && (
        <header>
          <button className="fold grow" aria-expanded={!shut} onClick={() => setShut(!shut)}>
            {shut ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
            {icon}
            {g.title || 'Tasks'} <span className="count muted small">{g.tasks.length}</span>
          </button>
          {onPostpone && (
            <button className="chip" onClick={onPostpone}>
              <Sunrise size={13} />
              Move to today
            </button>
          )}
          {onAdd && (
            <button className="icon-btn" aria-label={`Add to ${g.title}`} onClick={onAdd}>
              <Plus size={16} />
            </button>
          )}
          {onMenu && (
            <button className="icon-btn" aria-label={`${g.title} options`} onClick={(e) => onMenu(at(e))}>
              <MoreHorizontal size={16} />
            </button>
          )}
        </header>
      )}
      {!shut && children}
    </section>
  );
}

export function TasksPage() {
  const { scope = 'today' } = useParams();
  const [params, setParams] = useSearchParams();
  const d = useData();
  const { look, prefs, today } = d;
  const openId = params.get('task');
  const [side, setSide] = useState(false);
  const [picked, setPicked] = useState(new Set<string>());
  const [menu, setMenu] = useState<{ tasks: Task[]; point: Point } | null>(null);
  const [opts, setOpts] = useState<Point | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [secMenu, setSecMenu] = useState<{ id: string; point: Point } | null>(null);
  /** The section being named; a new one has no id. */
  const [naming, setNaming] = useState<{ id?: string; name?: string } | null>(null);
  const [dragging, setDragging] = useState<Task | null>(null);
  const [tidying, setTidying] = useState(false);
  const last = useRef<string | null>(null);
  const [kind, id] = scope.includes('-')
    ? [scope.slice(0, scope.indexOf('-')), scope.slice(scope.indexOf('-') + 1)]
    : ['smart', scope];
  const row = kind === 'list' ? look.lists.get(id) : kind === 'tag' ? look.tags.get(id) : undefined;
  const closed = scope === 'completed' || scope === 'wontdo' || scope === 'trash';
  useEffect(() => {
    setSide(false);
    setPicked(new Set());
  }, [scope]);
  const title = row ? displayName(row.name) : (SMART[scope as SmartId] ?? 'Tasks');
  useEffect(() => {
    document.title = `${title} · SmartDay`;
  }, [title]);
  const saved: Partial<ViewOptions> = row ?? prefs.views[scope] ?? {};
  const group = (saved.group_by ??
    (kind === 'list' || scope === 'inbox' ? 'section' : scope === 'waiting' ? 'person' : 'date')) as GroupBy;
  const sort = (saved.sort_by ?? (kind === 'list' || scope === 'inbox' ? 'manual' : 'date')) as SortBy;
  const view: ViewMode = saved.view_mode ?? 'list';
  const setView = (p: Partial<ViewOptions>) => {
    if (row) void update(`${kind}s` as 'lists', row.id, p, 'View changed');
    else d.setPrefs({ views: { ...prefs.views, [scope]: { ...prefs.views[scope], ...p } } });
  };
  const list = useMemo(() => d.tasks.filter((t) => inScope(t, scope, d)), [d, scope]);
  const kicker =
    closed || scope === 'summary'
      ? 'Looking back'
      : [
          scope === 'today' &&
            fromDay(today).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }),
          kind === 'list' && look.lists.get(id)?.kind === 'note'
            ? `${list.length} note${list.length === 1 ? '' : 's'}`
            : `${list.length} open`,
        ]
          .filter(Boolean)
          .join(' · ');
  const done =
    useLiveQuery(async () => {
      if (closed || !prefs.showDone || !['list', 'smart'].includes(kind)) return [];
      if (scope === 'today')
        return (
          await db
            .rows('tasks')
            .where('completed_at')
            .aboveOrEqual(new Date(`${today}T00:00`).toISOString())
            .toArray()
        ).filter((t) => t.status === 2 && !t.deleted_at);
      if (kind !== 'list') return [];
      return (
        await db
          .rows('tasks')
          .where('list_id')
          .equals(id)
          .filter((t) => t.status !== 0 && !t.deleted_at)
          .toArray()
      )
        .sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''))
        .slice(0, 100);
    }, [scope, prefs.showDone, today]) ?? [];
  /** Offered from a few tasks on: fewer are sorted sooner by hand. */
  const old = useMemo(
    () => (['inbox', 'all', 'today'].includes(scope) ? oldTasks(d) : []),
    [scope, d.tasks, d.today, tidying],
  );
  const { top, children } = useMemo(() => nest(sortTasks(list, sort, look)), [list, sort, look]);
  const groups = useMemo(() => {
    const g = groupTasks(top, group, look, kind === 'list' ? id : null);
    if (prefs.overdueAt === 'bottom') {
      const i = g.findIndex((x) => x.tone);
      if (i >= 0) g.push(g.splice(i, 1)[0]!);
    }
    return g;
  }, [top, group, look, kind, id, prefs.overdueAt]);
  const open = (x: string | null, fresh = false) =>
    setParams(
      (q) => {
        if (x) q.set('task', x);
        else q.delete('task');
        return q;
      },
      { replace: !!openId === !!x, state: fresh && { fresh: x } },
    );
  const flat = useMemo(() => {
    const out: Task[] = [];
    const walk = (t: Task) => {
      out.push(t);
      children.get(t.id)?.forEach(walk);
    };
    groups.forEach((g) => g.tasks.forEach(walk));
    return out;
  }, [groups, children]);
  const pick = (t: Task, e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey) {
      const n = new Set(picked);
      if (!n.delete(t.id)) n.add(t.id);
      setPicked(n);
      last.current = t.id;
      return;
    }
    if (e.shiftKey && last.current) {
      const a = flat.findIndex((x) => x.id === last.current);
      const b = flat.findIndex((x) => x.id === t.id);
      setPicked(new Set(flat.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x.id)));
      return;
    }
    if (picked.size) {
      const n = new Set(picked);
      if (!n.delete(t.id)) n.add(t.id);
      setPicked(n);
      return;
    }
    last.current = t.id;
    open(t.id);
  };
  const chosen = flat.filter((t) => picked.has(t.id));
  const preset: Partial<Task> =
    kind === 'list'
      ? { list_id: id, ...(look.lists.get(id)?.kind === 'note' && { kind: 'note', start_at: null }) }
      : scope === 'inbox'
        ? { list_id: null }
        : kind === 'tag'
          ? { tag_ids: [id] }
          : scope === 'today' || scope === 'week'
            ? presetDay(today)
            : scope === 'tomorrow'
              ? presetDay(addDays(today, 1))
              : {};
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 7 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 280, tolerance: 8 } }),
  );
  const onDrop = async ({ active, over, delta }: DragEndEvent) => {
    setDragging(null);
    const t = active.data.current?.task as Task | undefined;
    if (!t || !over) return;
    const moving = picked.has(t.id) ? chosen : [t];
    const before = over.data.current?.before as Task | undefined;
    if (before) {
      if (before.id === t.id) return;
      if (delta.x > 40 && Math.abs(delta.x) > Math.abs(delta.y)) {
        const problem = await setParent(t, before);
        if (problem) toast(problem);
        return;
      }
      const g = groups.find((x) => x.tasks.some((y) => y.id === before.id));
      const siblings = (g?.tasks ?? []).filter((x) => x.id !== t.id);
      const i = siblings.findIndex((x) => x.id === before.id);
      const day = group === 'date' && g?.key.startsWith('1') ? g.key.slice(1) : null;
      const patch: Partial<Task> = {
        sort_order: between(siblings[i - 1]?.sort_order, before.sort_order),
        parent_id: before.parent_id,
        ...entering(t, g, groups),
        ...(day && moveToDay(t, day)),
      };
      if (day && day !== startDay(t)) await saveDates([t], patch, `Moved to ${dayLabel(day, today)}`);
      else await setMany([t], patch, 'Moved');
      if (t.tag_ids.length && patch.tag_ids?.length === 0) toast('Tags removed', true);
      if (sort !== 'manual' && group === 'section')
        toast('Choose "My order" in the sort menu to keep manual positions');
      return;
    }
    const drop = over.data.current?.drop as Partial<Task> | undefined;
    if (!drop) return;
    const box = groups.find((g) => over.id === `group:${g.key}`);
    const tag = box ? undefined : drop.tag_ids?.[0];
    // Tasks that are there already stay as they are. With no change made, Undo would take back an earlier one.
    const coming = moving.filter((m) =>
      box ? !box.tasks.some((x) => x.id === m.id) : !tag || !m.tag_ids.includes(tag),
    );
    if (!coming.length) return;
    if (tag) await setTag(coming, tag, true);
    else if ('list_id' in drop) await moveToList(coming, drop.list_id!, drop.section_id ?? null);
    else await setMany(coming, (m) => (box ? entering(m, box, groups) : drop), 'Moved');
    toast('Moved', true);
    setPicked(new Set());
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // A key that a menu has just used, such as Escape, is not for the page behind it.
      if (e.defaultPrevented || layersOpen() || e.metaKey || e.ctrlKey || isTyping(e)) return;
      if (e.key === 'Escape') {
        if (picked.size) setPicked(new Set());
        else if (openId) open(null);
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const i = flat.findIndex((t) => t.id === openId);
        const n = flat[Math.max(0, Math.min(flat.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
        if (n) {
          e.preventDefault();
          open(n.id);
        }
      }
      const t = flat.find((x) => x.id === openId);
      if (t && e.key === ' ') {
        e.preventDefault();
        void finish([t], d);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const common = {
    kids: children,
    hideList: kind === 'list',
    picked,
    openId,
    onPick: pick,
    onMenu: (t: Task, point: Point) => setMenu({ tasks: picked.has(t.id) ? chosen : [t], point }),
  };
  const isList = kind === 'list' || scope === 'inbox';
  const listId = kind === 'list' ? id : null;
  const body = groups.map((g) => (
    <GroupBox
      key={g.key}
      group={g}
      icon={
        g.key === 'pinned' || g.tone ? undefined : group === 'list' ? (
          <ListIcon list={look.lists.get(g.key)} size={16} />
        ) : group === 'tag' && look.tags.has(g.key) ? (
          <TagIcon tag={look.tags.get(g.key)!} size={16} />
        ) : group === 'priority' ? (
          <PriorityIcon level={Number(g.key.slice(1)) as Priority} />
        ) : undefined
      }
      board={view === 'board'}
      onPostpone={
        g.tone
          ? () => {
              void confirmDate(postpone(g.tasks), g.tasks, `${g.tasks.length} moved to today`);
            }
          : undefined
      }
      onAdd={view === 'board' ? () => setAdding(adding === g.key ? null : g.key) : undefined}
      onMenu={
        isList && group === 'section' && g.key !== 'loose' && g.key !== 'pinned'
          ? (point) => setSecMenu({ id: g.key, point })
          : undefined
      }
    >
      {adding === g.key && (
        <div style={{ marginBottom: 8 }}>
          <QuickAdd
            autoFocus
            onAdded={(t) => open(t.id, true)}
            onOpen={open}
            preset={{
              ...preset,
              ...g.drop,
              ...(g.key.startsWith('1') && group === 'date' && presetDay(g.key.slice(1))),
            }}
          />
        </div>
      )}
      {g.tasks.map((t) => (
        <Row key={t.id} task={t} {...common} />
      ))}
    </GroupBox>
  ));
  const saveSection = (name: string) =>
    naming?.id
      ? update('sections', naming.id, { name })
      : create('sections', {
          name,
          list_id: listId,
          sort_order: Math.max(0, ...d.sections.map((s) => s.sort_order)) + 1024,
        });
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={(e) => setDragging((e.active.data.current?.task as Task) ?? null)}
      onDragCancel={() => setDragging(null)}
      onDragEnd={(e) => void onDrop(e)}
    >
      <div className={`tasks${openId ? ' open' : ''}`}>
        <Sidebar shown={side} />
        {side && <div className="veil" style={{ zIndex: 44 }} onClick={() => setSide(false)} />}
        <div className="page">
          <header className="head">
            <button className="icon-btn menu-btn" aria-label="Lists" onClick={() => setSide(true)}>
              <MenuIcon size={20} />
            </button>
            <Title
              kicker={kicker}
              title={title}
              icon={
                kind === 'list' && row ? (
                  <ListIcon list={look.lists.get(id)} size={24} />
                ) : kind === 'tag' && row ? (
                  <TagIcon tag={look.tags.get(id)!} size={24} />
                ) : undefined
              }
            />
            {scope !== 'today' && old.length > 2 && (
              <button
                className="btn small"
                title="Suggests a list for each old task, or to let it go"
                onClick={() => setTidying(true)}
              >
                <Sparkles size={15} />
                Tidy up {old.length}
              </button>
            )}
            {!closed && scope !== 'summary' && (
              <button
                className="icon-btn"
                aria-label="View, grouping and sorting"
                onClick={(e) => setOpts(at(e))}
              >
                <ArrowDownUp size={18} />
              </button>
            )}
          </header>
          {scope === 'summary' ? (
            <Recap />
          ) : closed ? (
            <Closed scope={scope} onOpen={open} openId={openId} />
          ) : (
            <>
              {/* A task added here would wait for nobody yet, so it would not show. */}
              {scope !== 'waiting' && (
                <div className="adder">
                  <QuickAdd key={scope} preset={preset} onAdded={(t) => open(t.id, true)} onOpen={open} />
                </div>
              )}
              {view === 'timeline' ? (
                <Timeline tasks={list} onOpen={open} />
              ) : view === 'board' ? (
                <div className="board">
                  {body}
                  {isList && group === 'section' && (
                    <button className="btn" style={{ flex: 'none' }} onClick={() => setNaming({})}>
                      <Plus size={16} />
                      Section
                    </button>
                  )}
                </div>
              ) : (
                <div className="scroll">
                  {body}
                  {!list.length && (
                    <Empty
                      icon={<Sunrise size={40} />}
                      title={
                        scope === 'today'
                          ? 'Your day is clear'
                          : scope === 'waiting'
                            ? 'You wait for nobody'
                            : 'Nothing here yet'
                      }
                    >
                      {scope === 'waiting'
                        ? 'Open a task and choose "Waiting for" when someone else does it.'
                        : 'Type above to add something. Try "Call Anna tomorrow 15:00 !high".'}
                    </Empty>
                  )}
                  {done.length > 0 && (
                    <GroupBox group={{ key: 'done', title: 'Done', tasks: done }} board={false}>
                      {done.map((t) => (
                        <Row key={t.id} task={t} {...common} kids={new Map()} />
                      ))}
                    </GroupBox>
                  )}
                </div>
              )}
            </>
          )}
        </div>
        {openId && <TaskDetail id={openId} onClose={() => open(null)} onOpen={(x) => open(x)} />}
      </div>
      <DragOverlay>
        {dragging && (
          <div className="task open" style={{ boxShadow: 'var(--shadow)' }}>
            <span className="t">
              {picked.size > 1 && picked.has(dragging.id) ? `${picked.size} tasks` : dragging.title}
            </span>
          </div>
        )}
      </DragOverlay>
      {picked.size > 0 && (
        <div className="toast" role="toolbar" aria-label="Selected tasks">
          <span>{picked.size} selected</span>
          <button
            onClick={() => {
              void finish(chosen, d);
              setPicked(new Set());
            }}
          >
            <CheckSquare size={15} /> Done
          </button>
          <button onClick={(e) => setMenu({ tasks: chosen, point: { x: at(e).x, y: at(e).y - 420 } })}>
            More
          </button>
          <button aria-label="Clear selection" onClick={() => setPicked(new Set())}>
            <X size={15} />
          </button>
        </div>
      )}
      {menu && <TaskMenu tasks={menu.tasks} point={menu.point} onClose={() => setMenu(null)} onOpen={open} />}
      {tidying && <TidyUp tasks={old} onClose={() => setTidying(false)} />}
      {naming && (
        <NameModal
          title={naming.id ? 'Rename section' : 'New section'}
          value={naming.name}
          onSave={(name) => void saveSection(name)}
          onClose={() => setNaming(null)}
        />
      )}
      {secMenu && (
        <Menu
          point={secMenu.point}
          onClose={() => setSecMenu(null)}
          items={[
            {
              label: 'Rename…',
              onPick: () =>
                setNaming({ id: secMenu.id, name: d.sections.find((x) => x.id === secMenu.id)?.name }),
            },
            {
              label: 'Move first',
              onPick: () =>
                void update('sections', secMenu.id, {
                  sort_order: Math.min(0, ...d.sections.map((s) => s.sort_order)) - 1024,
                }),
            },
            {
              label: 'Delete section (tasks stay)',
              bad: true,
              onPick: () => {
                void remove('sections', secMenu.id);
                toast('Section deleted', true);
              },
            },
          ]}
        />
      )}
      {opts && (
        <Menu
          point={opts}
          onClose={() => setOpts(null)}
          items={[
            scope === 'today' &&
              old.length > 0 && {
                label: `Tidy up ${old.length} old ${old.length === 1 ? 'task' : 'tasks'}…`,
                icon: <Sparkles size={16} />,
                onPick: () => setTidying(true),
              },
            scope === 'today' && old.length > 0 && 'line',
            ...(['list', 'board', 'timeline'] as ViewMode[]).map((v) => ({
              label: { list: 'List', board: 'Board', timeline: 'Timeline' }[v],
              on: view === v,
              hint: view === v ? 'view' : '',
              onPick: () => setView({ view_mode: v }),
            })),
            'line',
            ...GROUPS.filter(([g]) => g !== 'section' || isList).map(([g, name]) => ({
              label: `Group: ${name}`,
              on: group === g,
              onPick: () => setView({ group_by: g }),
            })),
            'line',
            ...SORTS.map(([s, name]) => ({
              label: `Sort: ${name}`,
              on: sort === s,
              onPick: () => setView({ sort_by: s }),
            })),
            'line',
            {
              label: prefs.showDone ? 'Hide done tasks' : 'Show done tasks',
              onPick: () => d.setPrefs({ showDone: !prefs.showDone }),
            },
            {
              label: prefs.showDetails ? 'Hide notes in rows' : 'Show notes in rows',
              onPick: () => d.setPrefs({ showDetails: !prefs.showDetails }),
            },
            isList && { label: 'New section…', onPick: () => setNaming({}) },
          ]}
        />
      )}
    </DndContext>
  );
}

/** Done, Won't do and Trash can hold tens of thousands of rows, so they load a page at a time. */
function Closed({
  scope,
  onOpen,
  openId,
}: {
  scope: string;
  onOpen: (id: string) => void;
  openId: string | null;
}) {
  const { today, lists } = useData();
  const [limit, setLimit] = useState(100);
  const [listId, setListId] = useState('');
  const [menu, setMenu] = useState<{ t: Task; point: Point } | null>(null);
  useEffect(() => setLimit(100), [scope, listId]);
  const rows = useLiveQuery(async () => {
    const table = db.rows('tasks');
    if (scope === 'trash')
      return await table
        .where('deleted_at')
        .above('1971')
        .reverse()
        .filter((t) => !listId || t.list_id === listId)
        .limit(limit)
        .toArray();
    const status = scope === 'completed' ? 2 : -1;
    return table
      .where('completed_at')
      .above('')
      .reverse()
      .filter((t) => t.status === status && !t.deleted_at && (!listId || t.list_id === listId))
      .limit(limit)
      .toArray();
  }, [scope, limit, listId]);
  if (!rows) return null;
  const byDay = new Map<string, Task[]>();
  for (const t of rows) {
    const k = dayKey(new Date((scope === 'trash' ? t.deleted_at : t.completed_at)!));
    byDay.set(k, [...(byDay.get(k) ?? []), t]);
  }
  const empty = async () => {
    const all = await db.rows('tasks').where('deleted_at').above('1971').toArray();
    const sure =
      all.length > 0 &&
      (await ask({
        title: all.length === 1 ? 'Delete 1 task for good?' : `Delete ${all.length} tasks for good?`,
        text: 'This cannot be undone.',
        yes: 'Empty Trash',
        bad: true,
      }));
    if (!sure) return;
    await purge(all);
    toast('Trash emptied');
  };
  return (
    <div className="scroll">
      <div className="row wrap">
        <ListFilter value={listId} lists={lists} onChange={setListId} />
        <span className="grow" />
        {scope === 'trash' && rows.length > 0 && (
          <button className="btn bad" onClick={() => void empty()}>
            <Trash2 size={16} />
            Empty Trash
          </button>
        )}
      </div>
      {[...byDay].map(([day, tasks]) => (
        <section className="group" key={day}>
          <header>
            {dayLabel(day, today)} <span className="muted small">{tasks.length}</span>
          </header>
          {tasks.map((t) => (
            <div
              key={t.id}
              className={`task done${openId === t.id ? ' open' : ''}`}
              role="button"
              tabIndex={0}
              onClick={() => onOpen(t.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ t, point: { x: e.clientX, y: e.clientY } });
              }}
            >
              {scope !== 'trash' && <Tick task={t} />}
              <div className="grow">
                <div className="t">{t.title}</div>
                <Meta task={t} />
              </div>
              {scope === 'trash' && (
                <button
                  className="btn small"
                  onClick={(e) => {
                    e.stopPropagation();
                    void update('tasks', t.id, { deleted_at: null }, 'Restored');
                    toast('Restored', true);
                  }}
                >
                  Restore
                </button>
              )}
            </div>
          ))}
        </section>
      ))}
      {!rows.length && <Empty icon={<Sunrise size={40} />} title="Nothing here" />}
      {rows.length === limit && (
        <button
          className="btn"
          style={{ margin: '16px auto', display: 'flex' }}
          onClick={() => setLimit(limit + 200)}
        >
          Show more
        </button>
      )}
      {menu && <TaskMenu tasks={[menu.t]} point={menu.point} onClose={() => setMenu(null)} />}
    </div>
  );
}
export { allDayIso };
