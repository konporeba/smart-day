import { useDroppable } from '@dnd-kit/core';
import {
  Archive,
  Ban,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Inbox,
  Layers,
  NotebookText,
  Pencil,
  Pin,
  Plus,
  Sun,
  Sunrise,
  Trash2,
  UserRoundClock,
} from 'lucide-react';
import { type FormEvent, type ReactNode, useMemo, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { SMART, type SmartId, useData } from '@/data';
import { build } from '@/lib/db';
import { type Change, commit, update } from '@/lib/store';
import type { Folder, List, Tag, Task } from '@/lib/types';
import { ask, ColorPick, Menu, Modal, type Point, Seg, toast } from '@/ui';
import { displayName, iconFor } from '@/lib/list-icons';
import { Select } from './fields';
import { IconPick, ListIcon, TagIcon } from './item-icon';
import { inScope } from './scope';

export type Editing =
  { kind: 'list'; row?: List } | { kind: 'tag'; row?: Tag } | { kind: 'folder'; row?: Folder } | null;
const ICONS: Record<SmartId, ReactNode> = {
  today: <Sun size={18} />,
  tomorrow: <Sunrise size={18} />,
  week: <CalendarDays size={18} />,
  all: <Layers size={18} />,
  inbox: <Inbox size={18} />,
  waiting: <UserRoundClock size={18} />,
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
  drop,
  onMenu,
  depth = 0,
}: {
  to: string;
  icon: ReactNode;
  name: string;
  count?: number;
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
      {!!count && <span className="count">{count}</span>}
    </NavLink>
  );
}
export function Sidebar({ shown }: { shown: boolean }) {
  const d = useData();
  const { prefs, tasks, lists, folders, tags } = d;
  const [editing, setEditing] = useState<Editing>(null);
  const [menu, setMenu] = useState<{ point: Point; edit: NonNullable<Editing> } | null>(null);
  const [old, setOld] = useState(false);
  const counts = useMemo(() => {
    const out: Record<string, number> = {};
    const todo = tasks.filter((t) => t.kind !== 'note');
    for (const id of ['today', 'tomorrow', 'week', 'all', 'waiting'])
      out[id] = todo.filter((t) => inScope(t, id, d)).length;
    // Nothing in it may go unseen, so notes count as well.
    out.inbox = tasks.filter((t) => inScope(t, 'inbox', d)).length;
    for (const t of tasks) {
      if (t.list_id) out[t.list_id] = (out[t.list_id] ?? 0) + 1;
      for (const x of t.tag_ids) out[x] = (out[x] ?? 0) + 1;
    }
    return out;
  }, [tasks, d]);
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
      icon={<ListIcon list={l} />}
      name={displayName(l.name)}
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
      icon={<TagIcon tag={t} />}
      name={displayName(t.name)}
      count={counts[t.id]}
      drop={{ tag_ids: [t.id] }}
      onMenu={(point) => setMenu({ point, edit: { kind: 'tag', row: t } })}
    />,
    ...tags.filter((k) => k.parent_id === t.id).map((k) => tag(k, depth + 1)),
  ];
  const inFolder = new Set(folders.map((f) => f.id));
  const pinned = [
    ...lists.filter((l) => l.pinned).map((l) => list(l)),
    ...tags
      .filter((t) => t.pinned)
      .map((t) => (
        <Item
          key={t.id}
          to={`tag-${t.id}`}
          icon={<TagIcon tag={t} />}
          name={displayName(t.name)}
          count={counts[t.id]}
        />
      )),
  ];
  const archived = d.allLists.filter((l) => l.archived_at);
  const row = menu?.edit.row as (List & Tag) | undefined;
  return (
    <nav className={`side${shown ? ' shown' : ''}`} aria-label="Lists">
      {(['today', 'tomorrow', 'week', 'all', 'inbox', 'waiting', 'summary'] as const).map(smart)}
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
  const name = displayName(row.name);
  const sure = await ask(
    e.kind === 'list'
      ? {
          title: `Delete “${name}”?`,
          text: mine.length
            ? `Its ${mine.length === 1 ? 'open task goes' : `${mine.length} open tasks go`} to Trash.`
            : 'It has no open tasks.',
          yes: 'Delete list',
          bad: true,
        }
      : e.kind === 'folder'
        ? {
            title: `Remove the folder “${row.name}”?`,
            text: 'Its lists stay.',
            yes: 'Remove folder',
            bad: true,
          }
        : {
            title: `Delete the tag “${name}”?`,
            text: 'Tasks with this tag stay, without it.',
            yes: 'Delete tag',
            bad: true,
          },
  );
  if (!sure) return;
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
  toast(`${displayName(row.name)} deleted`, true);
}
export function Editor({ editing, onClose }: { editing: NonNullable<Editing>; onClose: () => void }) {
  const { folders, tags, lists } = useData();
  const { kind } = editing;
  const table = `${kind}s` as 'lists';
  const [v, setV] = useState<Record<string, unknown>>(() => ({
    ...(editing.row ??
      build(table, {
        sort_order:
          Math.max(
            0,
            ...({ list: lists, tag: tags, folder: folders }[kind] as { sort_order: number }[]).map(
              (r) => r.sort_order,
            ),
          ) + 1024,
      })),
  }));
  const set = (p: Record<string, unknown>) => setV({ ...v, ...p });
  const save = (e: FormEvent) => {
    e.preventDefault();
    const name = String(v.name).trim();
    if (!name) return;
    const keep: Record<string, string[]> = {
      // What was never written is not sent, like an icon of a tag.
      list: [
        ...['name', 'icon', 'color', 'kind', 'folder_id', 'hidden_from_smart', 'view_mode'],
        ...(v.about === undefined ? [] : ['about']),
      ],
      tag: ['name', 'color', 'parent_id', ...(v.icon === undefined ? [] : ['icon'])],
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
          {kind === 'list' && <ListIcon list={v as unknown as List} size={22} />}
          {kind === 'tag' && <TagIcon tag={v as unknown as Tag} size={22} />}
          <input
            className="field"
            autoFocus
            aria-label="Name"
            placeholder="Name"
            value={String(v.name)}
            onChange={(e) => set({ name: e.target.value })}
          />
        </div>
        {(kind === 'list' || kind === 'tag') && (
          <IconPick
            value={iconFor(v as { name: string; icon?: string }, v.kind === 'note' ? 'note' : kind)}
            color={(v.color as string) ?? null}
            onChange={(icon) => set({ icon })}
          />
        )}
        {kind !== 'folder' && (
          <ColorPick value={(v.color as string) ?? null} onChange={(color) => set({ color })} />
        )}
        {kind === 'list' && (
          <>
            <label className="stack about">
              What belongs here
              <input
                className="field"
                maxLength={200}
                placeholder="Such as: projects outside work"
                value={String(v.about ?? '')}
                onChange={(e) => set({ about: e.target.value })}
              />
              <span className="small muted">Claude reads this when it chooses a list.</span>
            </label>
            {/* Folders cannot be made here any more; lists can still leave or change the ones there are. */}
            {folders.length > 0 && (
              <div className="row">
                Folder
                <Select
                  grow
                  label="Folder"
                  value={(v.folder_id as string) ?? ''}
                  options={[['', 'None'], ...folders.map((x) => [x.id, x.name] as const)]}
                  onChange={(id) => set({ folder_id: id || null })}
                />
              </div>
            )}
            <div className="row">
              Holds
              <Seg
                label="Holds"
                value={v.kind as List['kind']}
                options={[
                  ['task', 'Tasks'],
                  ['note', 'Notes'],
                ]}
                onChange={(x) => set({ kind: x })}
              />
            </div>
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
          <div className="row">
            Under
            <Select
              grow
              label="Under"
              value={(v.parent_id as string) ?? ''}
              options={[
                ['', 'No parent'],
                ...tags
                  .filter((t) => t.id !== v.id && !t.parent_id)
                  .map((t) => [t.id, displayName(t.name), <TagIcon key={t.id} tag={t} size={16} />] as const),
              ]}
              onChange={(id) => set({ parent_id: id || null })}
            />
          </div>
        )}
        <button className="btn main">Save</button>
      </form>
    </Modal>
  );
}
