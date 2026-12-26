import { CalendarDays, FileText, Flag, Plus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useData } from '@/data';
import { addDays, allDayIso, startDay } from '@/lib/dates';
import { build, db, newId } from '@/lib/db';
import { displayName } from '@/lib/list-icons';
import { parsedDates, parseQuickAdd } from '@/lib/quickadd';
import { type Change, commit } from '@/lib/store';
import type { Priority, Task } from '@/lib/types';
import { fold } from '@/lib/views';
import { ask, at, Menu, type Point, toast } from '@/ui';
import { DatePicker, type When } from './date-picker';
import { ListIcon } from './item-icon';
import { ListPicker, pColor, tagNamed, whenText } from './task-bits';

export function QuickAdd({
  preset = {},
  autoFocus,
  onAdded,
  placeholder,
}: {
  preset?: Partial<Task>;
  autoFocus?: boolean;
  onAdded?: (t: Task) => void;
  placeholder?: string;
}) {
  const { prefs, lists, tags, today, tasks } = useData();
  const [text, setText] = useState('');
  const [when, setWhen] = useState<When | null>(null);
  const [priority, setPriority] = useState<Priority | null>(null);
  const [list, setList] = useState<string | null | undefined>();
  const [open, setOpen] = useState<{ kind: 'date' | 'list' | 'priority' | 'template'; point: Point } | null>(
    null,
  );
  const input = useRef<HTMLInputElement>(null);
  const templates =
    useLiveQuery(
      () =>
        db
          .rows('templates')
          .filter((t) => !t.deleted_at)
          .sortBy('sort_order'),
      [],
    ) ?? [];
  useEffect(() => {
    if (autoFocus) input.current?.focus();
  }, [autoFocus]);
  const parsed = useMemo(
    () => parseQuickAdd(text, new Date(), { dates: prefs.dateWords, keepDateText: prefs.keepDateText }),
    [text, prefs.dateWords, prefs.keepDateText],
  );
  const fields = (): Partial<Task> => {
    const typed = parsedDates(parsed, prefs.defaultMinutes);
    const day =
      prefs.defaultDate === 'today' ? today : prefs.defaultDate === 'tomorrow' ? addDays(today, 1) : null;
    const fallback: Partial<Task> =
      'start_at' in preset
        ? {}
        : day && preset.kind !== 'note'
          ? { start_at: allDayIso(day), due_at: allDayIso(day), all_day: true }
          : {};
    const dates: Partial<Task> = when ?? {
      ...fallback,
      ...Object.fromEntries(
        Object.entries(preset).filter(([k]) => ['start_at', 'due_at', 'all_day'].includes(k)),
      ),
      ...typed,
    };
    if (!when && dates.start_at)
      dates.reminders = dates.all_day ? prefs.allDayReminders : prefs.timedReminders;
    const named = parsed.list ? lists.find((l) => fold(l.name).includes(fold(parsed.list!))) : undefined;
    return {
      list_id: prefs.defaultList && lists.some((l) => l.id === prefs.defaultList) ? prefs.defaultList : null,
      priority: prefs.defaultPriority,
      ...preset,
      ...dates,
      ...(parsed.priority !== null && { priority: parsed.priority }),
      ...(priority !== null && { priority }),
      ...(named && { list_id: named.id, section_id: null }),
      ...(list !== undefined && { list_id: list, section_id: null }),
    };
  };
  const chosen = fields();
  const save = async (extra: Partial<Task> = {}) => {
    const title = parsed.title || extra.title;
    if (!title) return;
    const changes: Change[] = [];
    const tagIds = [...new Set([...(preset.tag_ids ?? prefs.defaultTags), ...(extra.tag_ids ?? [])])];
    for (const name of parsed.tags) {
      let id = tags.find((t) => tagNamed(t, name))?.id;
      if (!id) {
        const row = build('tags', { name, sort_order: (tags.at(-1)?.sort_order ?? 0) + 1024 });
        changes.push({ table: 'tags', id: row.id, patch: row });
        id = row.id;
      }
      if (!tagIds.includes(id)) tagIds.push(id);
    }
    const orders = tasks.filter((t) => t.list_id === (chosen.list_id ?? null)).map((t) => t.sort_order);
    const sort_order =
      preset.sort_order ??
      (prefs.addTo === 'top' ? Math.min(0, ...orders) - 1024 : Math.max(0, ...orders) + 1024);
    const row = build('tasks', {
      ...chosen,
      ...extra,
      title,
      tag_ids: tagIds,
      sort_order,
      time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    changes.push({ table: 'tasks', id: row.id, patch: row });
    await commit('Added', changes);
    setText('');
    setWhen(null);
    setPriority(null);
    setList(undefined);
    input.current?.focus();
    onAdded?.(row);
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
      {open?.kind === 'date' && (
        <DatePicker
          point={open.point}
          title={parsed.title}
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
            onPick: () =>
              void save({
                title: t.title,
                content: t.content,
                kind: t.kind,
                tag_ids: t.tag_ids,
                items: t.items.map((i) => ({ ...i, id: newId(), done: false })),
              }),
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
