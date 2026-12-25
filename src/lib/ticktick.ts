import type { Prefs } from '@/data';
import { addDays, allDayIso, daysBetween } from './dates';
import { build, stableId } from './db';
import { isIconName } from './list-icons';
import { dayIn, safeZone } from './reminders';
import { reminderMinutes, reminderText, ruleParts } from './recurrence';
import type { Change } from './store';
import type {
  ChecklistItem,
  Checkin,
  Countdown,
  FocusSession,
  Habit,
  List,
  Priority,
  Status,
  Tag,
  Task,
} from './types';

/** RFC 4180: quoted fields may hold commas, line breaks and doubled quotes. */
export function parseCsv(text: string): string[][] {
  const s = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let i = 0;
  while (i <= s.length) {
    let field = '';
    if (s[i] === '"') {
      i += 1;
      for (;;) {
        const q = s.indexOf('"', i);
        if (q < 0) {
          field += s.slice(i);
          i = s.length;
          break;
        }
        field += s.slice(i, q);
        if (s[q + 1] !== '"') {
          i = q + 1;
          break;
        }
        field += '"';
        i = q + 2;
      }
    }
    let end = i;
    while (end < s.length && s[end] !== ',' && s[end] !== '\n' && s[end] !== '\r') end += 1;
    field += s.slice(i, end);
    row.push(field);
    if (s[end] === ',') {
      i = end + 1;
      continue;
    }
    if (row.length > 1 || row[0] !== '') rows.push(row);
    row = [];
    i = end + (s[end] === '\r' && s[end + 1] === '\n' ? 2 : 1);
  }
  return rows;
}

export type Row = {
  id: string;
  parent: string;
  folder: string;
  list: string;
  title: string;
  kind: string;
  tags: string[];
  content: string;
  start: string;
  due: string;
  allDay: boolean;
  floating: boolean;
  zone: string;
  reminders: string;
  repeat: string;
  priority: number;
  status: number;
  created: string;
  completed: string;
  order: number;
  column: string;
  view: string;
};
const NOT_A_BACKUP =
  'This is not a TickTick backup. In TickTick on the web, open Settings, Account, Backup & Restore and choose Generate Backup, then pick that .csv file here.';
export function readBackupCsv(text: string): Row[] {
  const rows = parseCsv(text);
  const at = rows.findIndex((r) => r.includes('Title') && r.includes('List Name') && r.includes('Status'));
  if (at < 0) throw new Error(NOT_A_BACKUP);
  const col = new Map(rows[at]!.map((name, i) => [name.trim(), i]));
  return rows
    .slice(at + 1)
    .filter((r) => r.length > 5)
    .map((r, i) => {
      const get = (name: string) => r[col.get(name) ?? -1] ?? '';
      return {
        id: get('taskId') || `row${i}`,
        parent: get('parentId'),
        folder: get('Folder Name').trim(),
        list: get('List Name').trim(),
        title: get('Title').trim(),
        kind: get('Kind').toUpperCase(),
        tags: get('Tags')
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        content: get('Content').replace(/\r\n?/g, '\n'),
        start: get('Start Date'),
        due: get('Due Date'),
        allDay: get('Is All Day') === 'true',
        floating: get('Is Floating') === 'true',
        zone: get('Timezone'),
        reminders: get('Reminder'),
        repeat: get('Repeat').trim(),
        priority: Number(get('Priority')) || 0,
        status: Number(get('Status')) || 0,
        created: get('Created Time'),
        completed: get('Completed Time'),
        order: Number(get('Order')) || 0,
        column: get('Column Name').trim(),
        view: get('View Mode'),
      };
    });
}

/** What the backup file leaves out, gathered through TickTick's connector. */
export type Extras = {
  app: 'ticktick-extras';
  version: 1;
  saved_at: string;
  lists?: { id: string; name: string; color: string | null; sortOrder: number | null; viewMode?: string }[];
  tags?: { name: string; label?: string; color: string | null; parent: string | null; sortOrder: number }[];
  habitSections?: { id: string; name: string; sortOrder: number }[];
  habits?: {
    id: string;
    name: string;
    color: string | null;
    sortOrder: number;
    status: number;
    encouragement: string | null;
    type: string;
    goal: number;
    step: number;
    unit: string;
    repeatRule: string;
    reminders: string[] | null;
    sectionId: string | null;
    targetDays: number;
    createdTime: string;
  }[];
  checkins?: {
    habitId: string;
    stamp: number;
    time: string | null;
    opTime: string | null;
    value: number;
    goal: number;
    status: number;
  }[];
  focuses?: {
    id: string;
    type: number;
    startTime: string;
    endTime: string;
    duration: number;
    note: string | null;
    added: boolean | null;
    title: string;
  }[];
  countdowns?: {
    id: string;
    type: number;
    name: string;
    date: number;
    ignoreYear: boolean;
    showAge: boolean;
    repeatFlag: string | null;
    reminders: string[] | null;
    remark: string | null;
    createdTime: string;
  }[];
  templates?: { title: string; content: string }[];
  open?: { title: string; created: string; progress: number; repeatFrom: string | null }[];
  settings?: Partial<Prefs> & { pomoWork?: number };
};
export function readExtras(text: string): Extras {
  let x: Extras;
  try {
    x = JSON.parse(text) as Extras;
  } catch {
    throw new Error('The second file could not be read.');
  }
  if (x?.app !== 'ticktick-extras') throw new Error('The .json file is not a set of TickTick extras.');
  return x;
}

const MARK = 'ca11ab1e';
/** Imported tasks carry a mark in their id, so a later import can tell them from tasks made here. */
export const fromImport = (id: string) => id.startsWith(MARK);
const uuid = (hex: string) => {
  const h = `00000000${hex}`;
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};
const own = (id: string, kind: string) =>
  /^[0-9a-f]{24}$/.test(id) ? uuid(id) : stableId(`ticktick/${kind}/${id}`);
export const iso = (value: string | null | undefined): string | null => {
  const ms = Date.parse((value ?? '').trim().replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
};
const lower = (s: string) => s.trim().toLocaleLowerCase();
const isInbox = (name: string) => !name || lower(name) === 'inbox';

/** "🎯WORK" becomes the icon 🎯 and the name WORK. */
export function splitIcon(name: string): { icon: string | null; name: string } {
  const m =
    /^(\p{Extended_Pictographic}[\p{Emoji_Modifier}\uFE0F]*(?:\u200D\p{Extended_Pictographic}[\p{Emoji_Modifier}\uFE0F]*)*)\s*(\S.*)$/u.exec(
      name,
    );
  return m ? { icon: m[1]!, name: m[2]! } : { icon: null, name };
}
/** TickTick ends an all-day range at the midnight after its last day; SmartDay keeps the last day itself. */
export function when(
  r: Pick<Row, 'start' | 'due' | 'allDay' | 'zone'>,
  home: string,
): Pick<Task, 'start_at' | 'due_at' | 'all_day'> {
  const a = iso(r.start) ?? iso(r.due);
  const b = iso(r.due) ?? a;
  if (!a || !b) return { start_at: null, due_at: null, all_day: true };
  if (!r.allDay) return { start_at: a, due_at: b < a ? a : b, all_day: false };
  const zone = safeZone(r.zone || home);
  const first = dayIn(Date.parse(a), zone);
  const end = dayIn(Date.parse(b), zone);
  return {
    start_at: allDayIso(first),
    due_at: allDayIso(daysBetween(first, end) > 0 ? addDays(end, -1) : first),
    all_day: true,
  };
}
export function triggers(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/\s+/)
        .map((t) => reminderMinutes(t))
        .filter((m): m is number => m !== null && Number.isFinite(m))
        .map((m) => reminderText(Math.round(m))),
    ),
  ];
}
export function repeats(text: string): string | null {
  const rule = text
    .split('\n')
    .map((l) => l.trim().replace(/^RRULE:/i, ''))
    .find((l) => /^(ERULE:|FREQ=)/i.test(l));
  if (!rule) return null;
  const p = ruleParts(rule);
  return p.BYDATE || ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(p.FREQ ?? '') ? rule : null;
}
export function checklist(content: string, seed: string): { content: string; items: ChecklistItem[] } {
  const items: ChecklistItem[] = [];
  const rest: string[] = [];
  for (const line of content.split('\n')) {
    const m = /^\s*([▫▪])\s?(.*)$/u.exec(line);
    if (m) items.push({ id: stableId(`${seed}/${items.length}`), title: m[2]!.trim(), done: m[1] === '▪' });
    else rest.push(line);
  }
  return { content: rest.join('\n').trim(), items };
}
const FILE = /!?\[(image|file|audio|video)\]\(([^)\s]*\/)?([^)]*)\)/gi;
/** Files stay in TickTick: the backup only names them. */
const withoutFiles = (text: string) =>
  text.replace(FILE, (_, kind: string, __, name: string) => {
    let n = name;
    try {
      n = decodeURIComponent(name);
    } catch {
      /* Keep it as written. */
    }
    return `(${kind} left in TickTick: ${n.replace(/[[\]()]/g, '')})`;
  });

const HABIT_ICONS: [RegExp, string][] = [
  [/lang|język|english|angiel/i, '🗣️'],
  [/read|book|czyt|książ/i, '📖'],
  [/water|wod/i, '💧'],
  [/teeth|floss|ząb|zęb/i, '🦷'],
  [/screen|phone|telefon/i, '📵'],
  [/sleep|sen\b/i, '😴'],
  [/run|bieg/i, '🏃'],
  [/train|gym|sił|exerc/i, '💪'],
  [/data|code|program|learn|nauk/i, '💻'],
];
const habitIcon = (name: string) => HABIT_ICONS.find(([re]) => re.test(name))?.[1] ?? '🌱';
const COUNTDOWN: Record<number, Countdown['kind']> = {
  1: 'holiday',
  2: 'birthday',
  3: 'anniversary',
  4: 'countdown',
};

export type Plan = {
  changes: Change[];
  prefs: Partial<Prefs> | null;
  count: Record<
    | 'open'
    | 'notes'
    | 'done'
    | 'wontdo'
    | 'lists'
    | 'tags'
    | 'habits'
    | 'checkins'
    | 'focus'
    | 'countdowns'
    | 'templates',
    number
  >;
  files: { all: number; open: string[] };
  odd: string[];
};
export type Here = {
  lists: Pick<List, 'id' | 'name' | 'icon'>[];
  tags: Pick<Tag, 'id' | 'name'>[];
  prefs: Partial<Prefs>;
};

/** Everything the files hold, as rows ready to save. The same files always give the same ids. */
export function planImport(
  rows: Row[],
  extras: Extras | null,
  here: Here,
  home: string,
  history = true,
): Plan {
  const changes: Change[] = [];
  const odd: string[] = [];
  const add = <T extends Change['table']>(table: T, row: Record<string, unknown> & { id: string }) => {
    changes.push({ table, id: row.id, patch: build(table, row as never) } as unknown as Change);
  };
  const count: Plan['count'] = {
    open: 0,
    notes: 0,
    done: 0,
    wontdo: 0,
    lists: 0,
    tags: 0,
    habits: 0,
    checkins: 0,
    focus: 0,
    countdowns: 0,
    templates: 0,
  };

  const known = new Map((extras?.lists ?? []).map((l) => [lower(l.name), l]));
  const mine = new Map(here.lists.map((l) => [lower(`${l.icon ?? ''}${l.name}`), l.id]));
  // An interface icon picked here took the place of the emoji, so those lists are known by name alone.
  const repicked = new Map(here.lists.filter((l) => isIconName(l.icon)).map((l) => [lower(l.name), l.id]));
  const names = [
    ...new Set([...rows.map((r) => r.list), ...(extras?.lists ?? []).map((l) => l.name)]),
  ].filter((n) => !isInbox(n));
  names.sort((a, b) => (known.get(lower(a))?.sortOrder ?? 9e15) - (known.get(lower(b))?.sortOrder ?? 9e15));
  const folders = new Map<string, string>();
  const listId = new Map<string, string>();
  names.forEach((name, i) => {
    const x = known.get(lower(name));
    const first = rows.find((r) => r.list === name);
    const look = splitIcon(name);
    const had =
      mine.get(lower(`${look.icon ?? ''}${look.name}`)) ??
      mine.get(lower(name)) ??
      repicked.get(lower(look.name));
    const id = had ?? own(x?.id ?? lower(name), 'list');
    listId.set(name, id);
    let folder_id: string | null = null;
    if (first?.folder) {
      folder_id = folders.get(first.folder) ?? stableId(`ticktick/folder/${lower(first.folder)}`);
      if (!folders.has(first.folder)) {
        folders.set(first.folder, folder_id);
        add('folders', { id: folder_id, name: first.folder, sort_order: folders.size * 1024 });
      }
    }
    const view = x?.viewMode ?? first?.view;
    count.lists += 1;
    if (!had)
      add('lists', {
        id,
        ...look,
        color: x?.color ?? null,
        folder_id,
        view_mode: view === 'kanban' ? 'board' : view === 'timeline' ? 'timeline' : 'list',
        sort_order: (i + 1) * 1024,
      });
  });

  const tagInfo = new Map((extras?.tags ?? []).map((t) => [lower(t.name), t]));
  const tagId = new Map(here.tags.map((t) => [lower(t.name), t.id]));
  const labels = new Map(
    [...(extras?.tags ?? []).map((t) => t.label || t.name), ...rows.flatMap((r) => r.tags)]
      .reverse()
      .map((t) => [lower(t), t]),
  );
  const order = [...labels.keys()].sort(
    (a, b) => (tagInfo.get(a)?.sortOrder ?? 9e15) - (tagInfo.get(b)?.sortOrder ?? 9e15) || a.localeCompare(b),
  );
  const freshTags = order.filter((k) => !tagId.has(k));
  for (const k of freshTags) tagId.set(k, stableId(`ticktick/tag/${k}`));
  for (const k of freshTags)
    add('tags', {
      id: tagId.get(k)!,
      name: labels.get(k)!,
      color: tagInfo.get(k)?.color ?? null,
      parent_id: tagId.get(lower(tagInfo.get(k)?.parent ?? '')) ?? null,
      sort_order: (order.indexOf(k) + 1) * 1024,
    });
  count.tags = order.length;

  // One leftover column is TickTick's hidden default, so only lists with several get sections.
  const columns = new Map<string, Set<string>>();
  for (const r of rows)
    if (r.status === 0 && r.column && r.column !== 'Not Sectioned')
      columns.set(r.list, (columns.get(r.list) ?? new Set()).add(r.column));
  const sectionId = new Map<string, string>();
  for (const [list, set] of columns)
    if (set.size > 1)
      [...set].forEach((name, i) => {
        const id = stableId(`ticktick/section/${lower(list)}/${lower(name)}`);
        sectionId.set(`${list}/${name}`, id);
        add('sections', { id, list_id: listId.get(list) ?? null, name, sort_order: (i + 1) * 1024 });
      });

  // Every finished round of a repeating task shares its title and creation time; the order of rounds tells them apart.
  const rounds = new Map<string, Row[]>();
  for (const r of rows) {
    const k = `${r.created}|${r.title}`;
    const a = rounds.get(k);
    if (a) a.push(r);
    else rounds.set(k, [r]);
  }
  const ids = new Map<string, string>();
  for (const [k, list] of rounds)
    list
      .sort(
        (a, b) =>
          (a.start || a.completed).localeCompare(b.start || b.completed) ||
          a.completed.localeCompare(b.completed),
      )
      .forEach((r, i) => ids.set(r.id, `${MARK}${stableId(`ticktick/task/${k}/${i}`).slice(8)}`));
  const rank = new Map([...rows].sort((a, b) => a.order - b.order).map((r, i) => [r.id, (i + 1) * 1024]));
  const more = new Map((extras?.open ?? []).map((o) => [`${iso(o.created)}|${o.title.trim()}`, o]));
  const files: Plan['files'] = { all: 0, open: [] };
  const byTitle = new Map<string, Row[]>();
  for (const r of rows) {
    if (r.title) {
      const a = byTitle.get(r.title);
      if (a) a.push(r);
      else byTitle.set(r.title, [r]);
    }
    const status = (r.status === 0 ? 0 : r.status === -1 ? -1 : 2) as Status;
    if (status !== 0 && !history) continue;
    const id = ids.get(r.id)!;
    const held = r.content.match(FILE)?.length ?? 0;
    files.all += held;
    if (held && status === 0) files.open.push(r.title);
    const text = withoutFiles(r.content);
    const list = r.kind === 'CHECKLIST' ? checklist(text, id) : { content: text.trimEnd(), items: [] };
    const repeat_rule = status === 0 ? repeats(r.repeat) : null;
    if (r.repeat && status === 0 && !repeat_rule) odd.push(`${r.title}: the repeat rule could not be read`);
    const x = status === 0 ? more.get(`${iso(r.created)}|${r.title}`) : undefined;
    const dates = when(r, home);
    add('tasks', {
      id,
      list_id: isInbox(r.list) ? null : (listId.get(r.list) ?? null),
      section_id: sectionId.get(`${r.list}/${r.column}`) ?? null,
      parent_id: ids.get(r.parent) ?? null,
      kind: r.kind === 'NOTE' ? 'note' : list.items.length ? 'checklist' : 'text',
      title: r.title || 'Untitled',
      ...list,
      ...dates,
      time_zone: r.zone ? safeZone(r.zone) : home,
      floating: r.floating && !dates.all_day,
      priority: ([1, 3, 5].includes(r.priority) ? r.priority : 0) as Priority,
      progress: Math.max(0, Math.min(100, x?.progress ?? 0)),
      status,
      completed_at: status === 0 ? null : (iso(r.completed) ?? iso(r.created)),
      reminders: dates.start_at ? triggers(r.reminders) : [],
      repeat_rule,
      repeat_from: x?.repeatFrom === '1' ? 'completion' : 'due',
      tag_ids: [...new Set(r.tags.map((t) => tagId.get(lower(t))!))],
      sort_order: rank.get(r.id)!,
      created_at: iso(r.created) ?? new Date().toISOString(),
    });
    if (status === 2) count.done += 1;
    else if (status === -1) count.wontdo += 1;
    else if (r.kind === 'NOTE') count.notes += 1;
    else count.open += 1;
  }

  (extras?.habitSections ?? []).forEach((s) =>
    add('habit_sections', {
      id: own(s.id, 'habit-section'),
      name:
        ({ _morning: 'Morning', _afternoon: 'Afternoon', _night: 'Evening' } as Record<string, string>)[
          s.name
        ] ?? s.name,
      sort_order: s.sortOrder,
    }),
  );
  for (const h of extras?.habits ?? []) {
    count.habits += 1;
    const created_at = iso(h.createdTime) ?? new Date().toISOString();
    add('habits', {
      id: own(h.id, 'habit'),
      section_id: h.sectionId ? own(h.sectionId, 'habit-section') : null,
      name: h.name,
      icon: habitIcon(h.name),
      color: h.color,
      quote: h.encouragement ?? '',
      kind: h.type === 'Real' ? 'amount' : 'yesno',
      goal: h.goal,
      step: h.step,
      unit: h.unit === 'Count' ? 'times' : h.unit,
      repeat_rule: repeats(h.repeatRule) ?? 'FREQ=DAILY;INTERVAL=1',
      reminders: h.reminders ?? [],
      target_days: h.targetDays,
      start_date: dayIn(Date.parse(created_at), home),
      archived_at: h.status === 0 ? null : created_at,
      sort_order: h.sortOrder,
      created_at,
    } satisfies Partial<Habit> & { id: string });
  }
  for (const c of extras?.checkins ?? []) {
    count.checkins += 1;
    const habit_id = own(c.habitId, 'habit');
    const s = String(c.stamp);
    const day = `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
    add('habit_checkins', {
      id: stableId(`${habit_id}/${day}`),
      habit_id,
      day,
      value: c.value,
      goal: c.goal,
      status: (c.status === 2 ? 2 : c.status === 1 ? 1 : 0) as Checkin['status'],
      checked_at: iso(c.time ?? c.opTime),
    });
  }
  for (const f of extras?.focuses ?? []) {
    const start_at = iso(f.startTime);
    const end_at = iso(f.endTime);
    if (!start_at || !end_at) continue;
    count.focus += 1;
    const day = start_at.slice(0, 10);
    const same = f.title
      ? (byTitle.get(f.title.trim()) ?? []).find((r) =>
          [r.completed, r.start].some((d) => iso(d)?.slice(0, 10) === day),
        )
      : undefined;
    add('focus_sessions', {
      id: own(f.id, 'focus'),
      kind: f.type === 1 ? 'stopwatch' : 'pomo',
      start_at,
      end_at,
      pause_seconds: Math.max(0, Math.round((Date.parse(end_at) - Date.parse(start_at) - f.duration) / 1000)),
      task_id: same && (history || same.status === 0) ? ids.get(same.id)! : null,
      title: f.title,
      note: f.note ?? '',
      manual: !!f.added,
      created_at: start_at,
    } satisfies Partial<FocusSession> & { id: string });
  }
  (extras?.countdowns ?? []).forEach((c, i) => {
    count.countdowns += 1;
    const s = String(c.date);
    add('countdowns', {
      id: own(c.id, 'countdown'),
      name: c.name,
      kind: COUNTDOWN[c.type] ?? 'countdown',
      day: `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`,
      ignore_year: c.ignoreYear,
      show_age: c.showAge,
      repeat_rule: repeats(c.repeatFlag ?? ''),
      reminders: triggers((c.reminders ?? []).join('\n')),
      note: c.remark ?? '',
      sort_order: (i + 1) * 1024,
      created_at: iso(c.createdTime) ?? new Date().toISOString(),
    } satisfies Partial<Countdown> & { id: string });
  });
  (extras?.templates ?? []).forEach((t, i) => {
    count.templates += 1;
    add('templates', {
      id: stableId(`ticktick/template/${lower(t.title)}`),
      title: t.title,
      content: t.content,
      sort_order: (i + 1) * 1024,
    });
  });

  let prefs: Plan['prefs'] = null;
  if (extras?.settings) {
    const { pomoWork, defaultList, timedReminders, ...rest } = extras.settings;
    prefs = {
      ...rest,
      defaultList: listId.get(defaultList ?? '') ?? null,
      ...(timedReminders && { timedReminders: triggers(timedReminders.join('\n')) }),
    };
    if (pomoWork)
      prefs.pomo = {
        short: 5,
        long: 15,
        every: 4,
        auto: false,
        sound: 'none',
        ...here.prefs.pomo,
        work: pomoWork,
      };
  }
  return { changes, prefs, count, files, odd };
}
