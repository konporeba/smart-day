import { useDroppable } from '@dnd-kit/core';
import {
  Archive,
  Ban,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Filter as FilterIcon,
  FolderPlus,
  Hash,
  Inbox,
  Layers,
  NotebookText,
  Pencil,
  Pin,
  Plus,
  Sun,
  Sunrise,
  Trash2,
} from 'lucide-react';
import { type FormEvent, type ReactNode, useMemo, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { SMART, type SmartId, useData } from '@/data';
import { build } from '@/lib/db';
import { type Change, commit, update } from '@/lib/store';
import type { Filter, FilterRule, Folder, List, Priority, Tag, Task } from '@/lib/types';
import { DATE_CHOICES, matchesRule, PRIORITIES } from '@/lib/views';
import { ColorPick, Menu, Modal, type Point, toast } from '@/ui';
import { inScope } from './scope';

export type Editing =
  | { kind: 'list'; row?: List }
  | { kind: 'tag'; row?: Tag }
  | { kind: 'filter'; row?: Filter }
  | { kind: 'folder'; row?: Folder }
  | null;
const ICONS: Record<SmartId, ReactNode> = {
  today: <Sun size={18} />,
  tomorrow: <Sunrise size={18} />,
  week: <CalendarDays size={18} />,
  all: <Layers size={18} />,
  inbox: <Inbox size={18} />,
  summary: <NotebookText size={18} />,
  completed: <CheckCircle2 size={18} />,
  wontdo: <Ban size={18} />,
  trash: <Trash2 size={18} />,
};

function Item({
  to,
  icon,
  name,
  count,
  color,
  drop,
  onMenu,
  depth = 0,
}: {
  to: string;
  icon: ReactNode;
  name: string;
  count?: number;
  color?: string | null;
  drop?: Partial<Task>;
  onMenu?: (p: Point) => void;
  depth?: number;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `side:${to}`, data: { drop }, disabled: !drop });
  return (
    <NavLink
      ref={setNodeRef}
      to={`/tasks/${to}`}
      className={({ isActive }) => `${isActive ? 'active' : ''}${isOver ? ' over' : ''}`}
      style={{ paddingLeft: 10 + depth * 16 }}
      onContextMenu={(e) => {
        if (onMenu) {
          e.preventDefault();
          onMenu({ x: e.clientX, y: e.clientY });
        }
      }}
    >
      {icon}
      <span className="name">{name}</span>
      {color && <span className="swatch" style={{ background: color }} />}
      {!!count && <span className="count">{count}</span>}
    </NavLink>
  );
}
export function Sidebar({ shown }: { shown: boolean }) {
  const d = useData();
  const { prefs, tasks, lists, folders, tags, filters, today } = d;
  const [editing, setEditing] = useState<Editing>(null);
  const [menu, setMenu] = useState<{ point: Point; edit: NonNullable<Editing> } | null>(null);
  const [old, setOld] = useState(false);
  const counts = useMemo(() => {
    const out: Record<string, number> = {};
    const todo = tasks.filter((t) => t.kind !== 'note');
    for (const id of ['today', 'tomorrow', 'week', 'all', 'inbox'])
      out[id] = todo.filter((t) => inScope(t, id, d)).length;
    for (const t of tasks) {
      if (t.list_id) out[t.list_id] = (out[t.list_id] ?? 0) + 1;
      for (const x of t.tag_ids) out[x] = (out[x] ?? 0) + 1;
    }
    for (const f of filters)
      out[f.id] = tasks.filter((t) => matchesRule(t, f.rule, today, d.childTags)).length;
    return out;
  }, [tasks, filters, today, d]);
  const smart = (id: SmartId) => {
    const show = prefs.smart[id];
    return (
      show !== 'hide' &&
      !(show === 'auto' && !counts[id] && id !== 'wontdo') && (
        <Item
          key={id}
          to={id}
          icon={ICONS[id]}
          name={SMART[id]}
          count={counts[id]}
          drop={id === 'inbox' ? { list_id: null, section_id: null } : undefined}
        />
      )
    );
  };
  const list = (l: List, depth = 0) => (
    <Item
      key={l.id}
      depth={depth}
      to={`list-${l.id}`}
      icon={
        <span style={{ width: 18, textAlign: 'center' }}>
          {l.icon || (l.kind === 'note' ? <NotebookText size={17} /> : <Layers size={17} />)}
        </span>
      }
      name={l.name}
      color={l.color}
      count={counts[l.id]}
      drop={{ list_id: l.id, section_id: null }}
      onMenu={(point) => setMenu({ point, edit: { kind: 'list', row: l } })}
    />
  );
  const tag = (t: Tag, depth = 0): ReactNode => [
    <Item
      key={t.id}
      depth={depth}
      to={`tag-${t.id}`}
      icon={<Hash size={17} />}
      name={t.name}
      color={t.color}
      count={counts[t.id]}
      drop={{ tag_ids: [t.id] }}
      onMenu={(point) => setMenu({ point, edit: { kind: 'tag', row: t } })}
    />,
    ...tags.filter((k) => k.parent_id === t.id).map((k) => tag(k, depth + 1)),
  ];
  const filter = (f: Filter) => (
    <Item
      key={f.id}
      to={`filter-${f.id}`}
      icon={<FilterIcon size={17} />}
      name={f.name}
      color={f.color}
      count={counts[f.id]}
      onMenu={(point) => setMenu({ point, edit: { kind: 'filter', row: f } })}
    />
  );
  const inFolder = new Set(folders.map((f) => f.id));
  const pinned = [
    ...lists.filter((l) => l.pinned).map((l) => list(l)),
    ...filters.filter((f) => f.pinned).map(filter),
    ...tags
      .filter((t) => t.pinned)
      .map((t) => (
        <Item
          key={t.id}
          to={`tag-${t.id}`}
          icon={<Hash size={17} />}
          name={t.name}
          color={t.color}
          count={counts[t.id]}
        />
      )),
  ];
  const archived = d.allLists.filter((l) => l.archived_at);
  const row = menu?.edit.row as (List & Tag & Filter) | undefined;
  return (
    <nav className={`side${shown ? ' shown' : ''}`} aria-label="Lists">
      {(['today', 'tomorrow', 'week', 'all', 'inbox', 'summary'] as const).map(smart)}
      {pinned.length > 0 && (
        <>
          <div className="title">
            <h3>Pinned</h3>
          </div>
          {pinned}
        </>
      )}
      <div className="title">
        <h3>Lists</h3>
        <button className="icon-btn" aria-label="New folder" onClick={() => setEditing({ kind: 'folder' })}>
          <FolderPlus size={16} />
        </button>
        <button className="icon-btn" aria-label="New list" onClick={() => setEditing({ kind: 'list' })}>
          <Plus size={17} />
        </button>
      </div>
      {folders.map((f) => (
        <div key={f.id}>
          <div
            className="row"
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({ point: { x: e.clientX, y: e.clientY }, edit: { kind: 'folder', row: f } });
            }}
          >
            <button
              className="item grow"
              aria-expanded={!f.collapsed}
              onClick={() => void update('folders', f.id, { collapsed: !f.collapsed })}
            >
              {f.collapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
              {f.name}
            </button>
          </div>
          {!f.collapsed && lists.filter((l) => l.folder_id === f.id).map((l) => list(l, 1))}
        </div>
      ))}
      {lists.filter((l) => !inFolder.has(l.folder_id ?? '')).map((l) => list(l))}
      {archived.length > 0 && (
        <>
          <button className="item muted small" onClick={() => setOld(!old)}>
            <Archive size={15} />
            Archived lists ({archived.length})
          </button>
          {old && archived.map((l) => list(l, 1))}
        </>
      )}
      <div className="title">
        <h3>Filters</h3>
        <button className="icon-btn" aria-label="New filter" onClick={() => setEditing({ kind: 'filter' })}>
          <Plus size={17} />
        </button>
      </div>
      {filters.map(filter)}
      <div className="title">
        <h3>Tags</h3>
        <button className="icon-btn" aria-label="New tag" onClick={() => setEditing({ kind: 'tag' })}>
          <Plus size={17} />
        </button>
      </div>
      {tags.filter((t) => !t.parent_id || !d.look.tags.has(t.parent_id)).map((t) => tag(t))}
      <div className="title" />
      {(['completed', 'wontdo', 'trash'] as const).map(smart)}
      {menu && row && (
        <Menu
          point={menu.point}
          onClose={() => setMenu(null)}
          items={[
            { label: 'Edit…', icon: <Pencil size={16} />, onPick: () => setEditing(menu.edit) },
            menu.edit.kind !== 'folder' && {
              label: row.pinned ? 'Unpin' : 'Pin',
              icon: <Pin size={16} />,
              onPick: () => void update(`${menu.edit.kind}s` as 'lists', row.id, { pinned: !row.pinned }),
            },
            menu.edit.kind === 'list' && {
              label: row.archived_at ? 'Bring back' : 'Archive',
              icon: <CalendarClock size={16} />,
              onPick: () => {
                void update('lists', row.id, {
                  archived_at: row.archived_at ? null : new Date().toISOString(),
                });
                toast(row.archived_at ? 'List is back' : 'List archived', true);
              },
            },
            {
              label: 'Delete…',
              bad: true,
              icon: <Trash2 size={16} />,
              onPick: () => void removeRow(menu.edit, d.tasks, d.lists),
            },
          ]}
        />
      )}
      {editing && <Editor editing={editing} onClose={() => setEditing(null)} />}
    </nav>
  );
}
async function removeRow(e: NonNullable<Editing>, tasks: Task[], lists: List[]) {
  const row = e.row!;
  const deleted_at = new Date().toISOString();
  const mine = e.kind === 'list' ? tasks.filter((t) => t.list_id === row.id) : [];
  const text =
    e.kind === 'list'
      ? `Delete "${row.name}"?${mine.length ? ` Its ${mine.length} open tasks go to Trash.` : ''}`
      : e.kind === 'folder'
        ? `Remove the folder "${row.name}"? Its lists stay.`
        : e.kind === 'tag'
          ? `Delete the tag "${row.name}"? Tasks keep everything else.`
          : `Delete the filter "${row.name}"?`;
  if (!confirm(text)) return;
  const changes: Change[] = [
    { table: `${e.kind}s`, id: row.id, patch: { deleted_at } } as Change,
    ...mine.map((t): Change => ({ table: 'tasks', id: t.id, patch: { deleted_at } })),
  ];
  if (e.kind === 'folder')
    changes.push(
      ...lists
        .filter((l) => l.folder_id === row.id)
        .map((l): Change => ({ table: 'lists', id: l.id, patch: { folder_id: null } })),
    );
  if (e.kind === 'tag')
    changes.push(
      ...tasks
        .filter((t) => t.tag_ids.includes(row.id))
        .map((t): Change => ({
          table: 'tasks',
          id: t.id,
          patch: { tag_ids: t.tag_ids.filter((x) => x !== row.id) },
        })),
    );
  await commit('Deleted', changes);
  toast(`${row.name} deleted`, true);
}
export function Editor({ editing, onClose }: { editing: NonNullable<Editing>; onClose: () => void }) {
  const { folders, tags, lists, look } = useData();
  const { kind } = editing;
  const table = `${kind}s` as 'lists';
  const [v, setV] = useState<Record<string, unknown>>(() => ({
    ...(editing.row ??
      build(table, {
        sort_order:
          Math.max(
            0,
            ...(
              { list: lists, tag: tags, filter: [], folder: folders }[kind] as { sort_order: number }[]
            ).map((r) => r.sort_order),
          ) + 1024,
      })),
    ...(kind === 'filter' && !editing.row && { rule: {}, name: '' }),
  }));
  const set = (p: Record<string, unknown>) => setV({ ...v, ...p });
  const save = (e: FormEvent) => {
    e.preventDefault();
    const name = String(v.name).trim();
    if (!name) return;
    const keep: Record<string, string[]> = {
      list: ['name', 'icon', 'color', 'kind', 'folder_id', 'hidden_from_smart', 'view_mode'],
      tag: ['name', 'color', 'parent_id'],
      filter: ['name', 'color', 'rule'],
      folder: ['name'],
    };
    const patch = {
      ...Object.fromEntries(keep[kind]!.map((k) => [k, v[k] ?? null])),
      name,
      ...(!editing.row && { sort_order: v.sort_order }),
    };
    void commit(editing.row ? 'Changed' : 'Added', [{ table, id: v.id as string, patch } as Change]);
    onClose();
  };
  const hasKids = kind === 'tag' && tags.some((t) => t.parent_id === v.id);
  return (
    <Modal title={`${editing.row ? 'Edit' : 'New'} ${kind}`} onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <div className="row">
          {kind === 'list' && (
            <input
              className="field"
              style={{ width: 62, textAlign: 'center' }}
              aria-label="Icon (emoji)"
              placeholder="🙂"
              value={String(v.icon ?? '')}
              onChange={(e) =>
                set({ icon: [...new Intl.Segmenter().segment(e.target.value)].at(-1)?.segment ?? null })
              }
            />
          )}
          <input
            className="field grow"
            autoFocus
            aria-label="Name"
            placeholder="Name"
            value={String(v.name)}
            onChange={(e) => set({ name: e.target.value })}
          />
        </div>
        {kind !== 'folder' && (
          <ColorPick value={(v.color as string) ?? null} onChange={(color) => set({ color })} />
        )}
        {kind === 'list' && (
          <>
            <label className="row">
              Folder
              <select
                className="field grow"
                value={(v.folder_id as string) ?? ''}
                onChange={(e) => set({ folder_id: e.target.value || null })}
              >
                <option value="">None</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="row">
              Holds
              <select
                className="field grow"
                value={String(v.kind)}
                onChange={(e) => set({ kind: e.target.value })}
              >
                <option value="task">Tasks</option>
                <option value="note">Notes</option>
              </select>
            </label>
            <label className="row">
              <input
                type="checkbox"
                checked={!!v.hidden_from_smart}
                onChange={(e) => set({ hidden_from_smart: e.target.checked })}
              />
              Leave out of Today and the other smart lists
            </label>
          </>
        )}
        {kind === 'tag' && !hasKids && (
          <label className="row">
            Under
            <select
              className="field grow"
              value={(v.parent_id as string) ?? ''}
              onChange={(e) => set({ parent_id: e.target.value || null })}
            >
              <option value="">No parent</option>
              {tags
                .filter((t) => t.id !== v.id && !t.parent_id)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
            </select>
          </label>
        )}
        {kind === 'filter' && (
          <RuleEditor rule={v.rule as FilterRule} onChange={(rule) => set({ rule })} look={look} />
        )}
        <button className="btn main">Save</button>
      </form>
    </Modal>
  );
}
export function RuleEditor({
  rule,
  onChange,
}: {
  rule: FilterRule;
  onChange: (r: FilterRule) => void;
  look?: unknown;
}) {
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
        [['inbox', 'Inbox'], ...lists.map((l): [string, string] => [l.id, l.name])],
        rule.lists,
        (x) => onChange({ ...rule, lists: x }),
      )}
      {chips(
        'Tags',
        tags.map((t) => [t.id, t.name]),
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
