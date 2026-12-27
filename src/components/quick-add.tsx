import { CalendarDays, FileText, Flag, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useData } from '@/data';
import { allDayIso, startDay } from '@/lib/dates';
import { build, db, newId } from '@/lib/db';
import { displayName } from '@/lib/list-icons';
import { openOf } from '@/lib/filing';
import { addNew, readNew } from '@/lib/new-task';
import { commit } from '@/lib/store';
import type { Priority, Task, Template } from '@/lib/types';
import { ask, at, Menu, type Point, toast } from '@/ui';
import { DatePicker, type When } from './date-picker';
import { ListIcon } from './item-icon';
import { finishNew, Twins } from './new-task-help';
import { ListPicker, pColor, whenText } from './task-bits';

export const useTemplates = () =>
  useLiveQuery(
    () =>
      db
        .rows('templates')
        .filter((t) => !t.deleted_at)
        .sortBy('sort_order'),
    [],
  ) ?? [];
/** What a new task gets from a template. */
export const fromTemplate = (t: Template): Partial<Task> => ({
  ...{ title: t.title, content: t.content, kind: t.kind, tag_ids: t.tag_ids },
  items: t.items.map((i) => ({ ...i, id: newId(), done: false })),
});
export function QuickAdd({
  preset = {},
  autoFocus,
  onAdded,
  onOpen,
  placeholder,
}: {
  preset?: Partial<Task>;
  autoFocus?: boolean;
  onAdded?: (t: Task) => void;
  /** Opens a task that is there already, instead of adding it again. */
  onOpen?: (id: string) => void;
  placeholder?: string;
}) {
  const data = useData();
  const { lists, today } = data;
  const [text, setText] = useState('');
  const [when, setWhen] = useState<When | null>(null);
  const [priority, setPriority] = useState<Priority | null>(null);
  const [list, setList] = useState<string | null | undefined>();
  const [open, setOpen] = useState<{ kind: 'date' | 'list' | 'priority' | 'template'; point: Point } | null>(
    null,
  );
  const input = useRef<HTMLInputElement>(null);
  const templates = useTemplates();
  useEffect(() => {
    if (autoFocus) input.current?.focus();
  }, [autoFocus]);
  const line = {
    text,
    preset,
    own: {
      ...when,
      ...(priority !== null && { priority }),
      ...(list !== undefined && { list_id: list, section_id: null }),
    },
  };
  const { title: typed, fields: chosen, listed } = readNew(line, data);
  const save = async (extra: Partial<Task> = {}) => {
    const tag_ids = [...(chosen.tag_ids ?? []), ...(extra.tag_ids ?? [])];
    const { row, changes } = addNew({ ...line, own: { ...line.own, ...extra, tag_ids } }, data);
    if (!row.title) return;
    await commit('Added', changes);
    setText('');
    setWhen(null);
    setPriority(null);
    setList(undefined);
    input.current?.focus();
    onAdded?.(row);
    void finishNew([openOf(row, listed, data.prefs)], data);
  };
  const paste = async (lines: string[]) => {
    const rows = lines.map((title, i) =>
      build('tasks', { ...chosen, title, sort_order: (chosen.sort_order ?? 0) + i }),
    );
    await commit(
      'Added',
      rows.map((r) => ({ table: 'tasks', id: r.id, patch: r })),
    );
    toast(`${rows.length} tasks added`, true);
    void finishNew(
      rows.map((r) => openOf(r, listed, data.prefs)),
      data,
    );
  };
  const show = (kind: NonNullable<typeof open>['kind']) => (e: { currentTarget: Element }) =>
    setOpen({ kind, point: at(e) });
  const into = lists.find((l) => l.id === chosen.list_id);
  const listName = into ? displayName(into.name) : 'Inbox';
  const preview = chosen.start_at ? whenText(build('tasks', chosen), today) : '';
  return (
    <>
      <form
        className="quick"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Plus size={18} style={{ color: 'var(--brand)', flex: 'none' }} />
        <input
          ref={input}
          value={text}
          aria-label="New task"
          placeholder={placeholder ?? `Add to ${listName}`}
          title="Try: Call Anna tomorrow 15:00 #home !high"
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            const lines = e.clipboardData
              .getData('text')
              .split('\n')
              .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+(?:\[[ x]\]\s*)?/i, '').trim())
              .filter(Boolean);
            if (lines.length < 2) return;
            e.preventDefault();
            const { selectionStart, selectionEnd, value } = e.currentTarget;
            void ask({
              title: `Add ${lines.length} tasks?`,
              text: 'You pasted several lines. Each can be a task of its own.',
              yes: `Add ${lines.length} tasks`,
              no: 'Keep as one',
            }).then((yes) => {
              if (yes) return paste(lines);
              setText(value.slice(0, selectionStart ?? 0) + lines.join(' ') + value.slice(selectionEnd ?? 0));
            });
          }}
        />
        <button
          type="button"
          className={`icon-btn${chosen.start_at ? ' on' : ''}`}
          style={{ width: 'auto', padding: '0 8px', display: 'inline-flex', alignItems: 'center', gap: 5 }}
          aria-label="Date"
          onClick={show('date')}
        >
          <CalendarDays size={17} />
          {preview && <span className="small">{preview}</span>}
        </button>
        <button type="button" className="icon-btn" aria-label="Priority" onClick={show('priority')}>
          <Flag
            size={17}
            style={{ color: pColor(chosen.priority ?? 0) }}
            fill={chosen.priority ? 'currentColor' : 'none'}
          />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label={`List: ${listName}`}
          title={listName}
          onClick={show('list')}
        >
          <ListIcon list={into} size={17} />
        </button>
        {templates.length > 0 && (
          <button type="button" className="icon-btn" aria-label="Use a template" onClick={show('template')}>
            <FileText size={17} />
          </button>
        )}
        {text.trim() && <button className="btn main small">Add</button>}
      </form>
      {typed && (
        <Twins
          title={typed}
          onOpen={
            onOpen &&
            ((id) => {
              setText('');
              onOpen(id);
            })
          }
        />
      )}
      {open?.kind === 'date' && (
        <DatePicker
          point={open.point}
          title={typed}
          value={{
            start_at: null,
            due_at: null,
            all_day: true,
            floating: false,
            reminders: [],
            repeat_rule: null,
            repeat_from: 'due',
            ...chosen,
          }}
          onClose={() => setOpen(null)}
          onSave={setWhen}
        />
      )}
      {open?.kind === 'list' && (
        <ListPicker point={open.point} onClose={() => setOpen(null)} onPick={setList} />
      )}
      {open?.kind === 'priority' && (
        <Menu
          point={open.point}
          onClose={() => setOpen(null)}
          items={([5, 3, 1, 0] as Priority[]).map((p) => ({
            label: { 5: 'High', 3: 'Medium', 1: 'Low', 0: 'None' }[p],
            icon: <Flag size={16} style={{ color: pColor(p) }} fill={p ? 'currentColor' : 'none'} />,
            onPick: () => setPriority(p),
          }))}
        />
      )}
      {open?.kind === 'template' && (
        <Menu
          point={open.point}
          onClose={() => setOpen(null)}
          items={templates.map((t) => ({
            label: t.title,
            icon: <FileText size={16} />,
            onPick: () => void save(fromTemplate(t)),
          }))}
        />
      )}
    </>
  );
}
export const presetDay = (day: string): Partial<Task> => ({
  start_at: allDayIso(day),
  due_at: allDayIso(day),
  all_day: true,
});
export const sameDay = (t: Task, day: string) => startDay(t) === day;
