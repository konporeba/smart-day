/**
 * What Ask can change in a task besides its date, list, priority and length: its wording, tags, checklist, subtasks,
 * reminders and repeats. Claude's wishes are checked here, before the owner sees them.
 */
import type { Data } from '@/data';
import { addDays, startDay } from './dates';
import { newId } from './db';
import { joinNotes, splitNotes } from './keywords';
import { displayName } from './list-icons';
import { tagNamed } from './new-task';
import {
  describeEnd,
  describeReminder,
  describeRule,
  isSnooze,
  nextDay,
  reminderAmong,
  reminderMinutes,
  reminderText,
  ruleParts,
  ruleText,
  splitEnd,
} from './recurrence';
import { withItems } from './tasks';
import type { Task } from './types';
import { fold } from './views';
import { isWaiting, personOf, samePerson, waitingFor } from './waiting';
import { clockText, parseClock } from './when';

export type Details = {
  /** The new title. */
  name?: string;
  /** The description, in place of what was there. */
  content?: { now: string; was: string };
  /** What is added below the description. */
  more?: string;
  tags?: { add: string[]; remove: string[] };
  items?: {
    add: string[];
    change: { id: string; was: string; title?: string; done?: boolean; remove?: boolean }[];
  };
  /** Titles of new subtasks. */
  subtasks?: string[];
  /** The task it becomes a subtask of; null takes it out. */
  parent?: string | null;
  /** All it should have, in minutes from its start, or from midnight when it has no time of day. */
  reminders?: { minutes: number[]; allDay: boolean };
  repeat?: { rule: string | null; from: Task['repeat_from'] };
  /** Who it waits for from now on, with a day to check when it had none. Null: the owner does it. */
  waiting?: Partial<Task>;
};
export type Raw = Record<string, unknown>;
/** Why a wish cannot be carried out, for Claude to read. */
export class No extends Error {}
export const no = (why: string): never => {
  throw new No(why);
};

/** In characters: so much of a description Claude gets to read. */
export const READS = 4000;
const [MOST_ITEMS, MOST_SUBTASKS, MOST_REMINDERS] = [30, 20, 5];
const listed = (x: unknown): unknown[] => (x == null ? [] : Array.isArray(x) ? x : [x]);
const line = (x: unknown) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim() : '');
const lines = (x: unknown) => [...new Set(listed(x).map(line).filter(Boolean))];

// --- Reminders, as Claude reads and writes them --------------------------------------------------
/** "15m" before the start; "1d 18:00" for a task without a time of day; "+10m" for after the start. */
export function reminderWords(trigger: string, allDay: boolean): string | null {
  const m = reminderMinutes(trigger);
  if (m === null) return null;
  if (allDay) {
    const days = -Math.floor(m / 1440);
    return `${days ? `${days}d ` : ''}${clockText(m + days * 1440)}`;
  }
  const a = Math.abs(m);
  const [n, unit] = a && a % 1440 === 0 ? [a / 1440, 'd'] : a && a % 60 === 0 ? [a / 60, 'h'] : [a, 'm'];
  return `${m > 0 ? '+' : ''}${n}${unit}`;
}
export function reminderFrom(words: string, allDay: boolean): number | null {
  if (allDay) {
    const m = /^(?:(\d{1,2})d\s+)?(\d{1,2}:\d\d)$/.exec(words.trim());
    const clock = m ? parseClock(m[2]!) : null;
    return clock === null ? null : clock - Number(m![1] ?? 0) * 1440;
  }
  const m = /^(\+)?(\d{1,3})\s*([mhd])$/.exec(words.trim());
  if (!m) return null;
  const far = Number(m[2]) * { m: 1, h: 60, d: 1440 }[m[3] as 'm' | 'h' | 'd'];
  return m[1] ? far : -far || 0;
}

// --- Repeats -------------------------------------------------------------------------------------
const several = (one: string) => new RegExp(`^${one}(,${one})*$`);
const RULE: Record<string, RegExp> = {
  FREQ: /^(DAILY|WEEKLY|MONTHLY|YEARLY)$/,
  INTERVAL: /^[1-9]\d{0,2}$/,
  COUNT: /^[1-9]\d{0,2}$/,
  UNTIL: /^\d{8}$/,
  BYDAY: several('(-1|[1-5])?(MO|TU|WE|TH|FR|SA|SU)'),
  BYMONTHDAY: several('(-1|[1-9]|[12]\\d|3[01])'),
  BYMONTH: several('([1-9]|1[0-2])'),
  // The app's own words for "first or last workday" and "not at weekends".
  TT_WORKDAY: /^-?1$/,
  TT_SKIP: /^WEEKEND$/,
};
/** A rule in the form the app stores, or what is wrong with it. */
function ruleFrom(text: string): string {
  const { WKST: _, TT_EXCEPT: __, BYSETPOS, ...p } = ruleParts(text.trim());
  if (p.UNTIL) p.UNTIL = p.UNTIL.replace(/T.*$/, '').replaceAll('-', '');
  if (BYSETPOS) {
    const workdays = p.BYDAY?.split(',').sort().join() === 'FR,MO,TH,TU,WE';
    if (p.FREQ !== 'MONTHLY' || !workdays || !/^-?1$/.test(BYSETPOS))
      no(
        'BYSETPOS is only for the first or last workday of a month. Otherwise write BYDAY=2MO or BYDAY=-1FR.',
      );
    delete p.BYDAY;
    p.TT_WORKDAY = BYSETPOS;
  }
  const odd = Object.entries(p).find(([k, v]) => !RULE[k]?.test(v));
  if (odd || !p.FREQ)
    no(`repeat is a rule such as FREQ=WEEKLY;BYDAY=MO${odd ? `; not ${odd.join('=')}` : ''}.`);
  if (/\d/.test(p.BYDAY ?? '') && !['MONTHLY', 'YEARLY'].includes(p.FREQ!))
    no('A numbered weekday such as 2MO goes with FREQ=MONTHLY or FREQ=YEARLY.');
  if (p.COUNT && p.UNTIL) no('A rule ends by COUNT or by UNTIL, not by both.');
  // In the order the app's own menu writes them.
  const { FREQ, INTERVAL = '1', ...rest } = p;
  return ruleText({ FREQ: FREQ!, INTERVAL, ...rest });
}
/** The first day from `day` on that the rule names; `day` itself when it names none. */
function landing(rule: string, day: string): string | null {
  const p = ruleParts(splitEnd(rule).rule);
  if (!p.BYDAY && !p.BYMONTHDAY && !p.TT_WORKDAY) return day;
  return nextDay(ruleText({ ...p, INTERVAL: '1' }), addDays(day, -1));
}
function readRepeat(x: Raw, t: Task): Details['repeat'] {
  const from = x.repeat_from === 'done' ? 'completion' : x.repeat_from === 'date' ? 'due' : undefined;
  if (x.repeat_from != null && !from) no('repeat_from is date or done.');
  if (/^none$/i.test(line(x.repeat))) return t.repeat_rule ? { rule: null, from: 'due' } : undefined;
  const day = startDay(t) ?? no('Only a task with a date can repeat.');
  let rule = t.repeat_rule ?? '';
  if (x.repeat != null) {
    rule = ruleFrom(String(x.repeat));
    const first = landing(rule, day);
    if (first && first !== day)
      no(`The task is on ${day}, and the rule does not name that day. Move the task to ${first} as well.`);
    // Days that were done, moved or deleted on their own stay left out.
    const { TT_EXCEPT } = ruleParts(t.repeat_rule ?? '');
    if (TT_EXCEPT) rule = ruleText({ ...ruleParts(rule), TT_EXCEPT });
    if (!nextDay(rule, day) || ruleParts(rule).COUNT === '1')
      no('This rule has no date after the first one.');
  } else if (!rule) no('It does not repeat yet. Give the rule in repeat.');
  const next = { rule, from: from ?? (x.repeat == null ? t.repeat_from : 'due') };
  return next.rule === t.repeat_rule && next.from === t.repeat_from ? undefined : next;
}

// --- Reading what Claude asks for ----------------------------------------------------------------
/** The details a wish names, without those the task has already. `t` is the task as it would be by then. */
export function readDetails(
  x: Raw,
  t: Task,
  { tags, prefs, look }: Pick<Data, 'tags' | 'prefs' | 'look'>,
): Details {
  const out: Details = {};
  const { own } = splitNotes(t.content);
  if (x.title != null) {
    const name = line(x.title);
    if (!name || name.length > 300) no('A title is one line of at most 300 characters.');
    if (name !== t.title) out.name = name;
  }
  if (x.notes != null) {
    const now = splitNotes(String(x.notes).trim()).own;
    if (now !== own.trim()) {
      if (own.length > READS) no('These notes are too long to write anew. Use add_to_notes.');
      out.content = { now, was: own };
    }
  }
  const more = splitNotes(String(x.add_to_notes ?? '').trim()).own;
  if (more) out.more = more;

  const tagFor = (name: unknown) =>
    tags.find((r) => tagNamed(r, line(name).replace(/^#/, '')))?.id ??
    no(`There is no tag called ${String(name)}. Only the owner can make a new one.`);
  const ids = (x: unknown) => [...new Set(listed(x).map(tagFor))];
  const [add, remove] = [ids(x.add_tags), ids(x.remove_tags)];
  if (add.some((id) => remove.includes(id))) no('A tag is either added or removed.');
  const [on, off] = [
    add.filter((id) => !t.tag_ids.includes(id)),
    remove.filter((id) => t.tag_ids.includes(id)),
  ];
  if (on.length || off.length) out.tags = { add: on, remove: off };

  const change: NonNullable<Details['items']>['change'] = [];
  for (const raw of listed(x.change_items)) {
    const c = (raw ?? {}) as Raw;
    const said = fold(line(c.item));
    const item =
      t.items.find((i) => fold(line(i.title)) === said && !change.some((y) => y.id === i.id)) ??
      no(
        `There is no checklist item “${line(c.item)}”. It has: ${t.items.map((i) => i.title).join('; ') || 'none'}.`,
      );
    const title = line(c.title);
    const to = {
      ...(title && title !== item.title && { title }),
      ...(typeof c.done === 'boolean' && c.done !== item.done && { done: c.done }),
    };
    if (c.remove === true) change.push({ id: item.id, was: item.title, remove: true });
    else if (Object.keys(to).length) change.push({ id: item.id, was: item.title, ...to });
  }
  const gone = new Set(change.filter((c) => c.remove).map((c) => c.id));
  const there = new Set(t.items.filter((i) => !i.done && !gone.has(i.id)).map((i) => fold(line(i.title))));
  const fresh = lines(x.add_items).filter((title) => !there.has(fold(title)));
  if (fresh.length > MOST_ITEMS) no(`At most ${MOST_ITEMS} checklist items at once.`);
  if (fresh.length || change.length) out.items = { add: fresh, change };

  const subtasks = lines(x.add_subtasks);
  if (subtasks.length > MOST_SUBTASKS) no(`At most ${MOST_SUBTASKS} subtasks at once.`);
  if (subtasks.length && t.kind === 'note') no('A note cannot have subtasks.');
  if (subtasks.length) out.subtasks = subtasks;

  if (x.waiting_for != null) {
    const said = line(x.waiting_for);
    const who = /^none$/i.test(said) ? '' : said;
    if (who.length > 80) no('waiting_for is a name.');
    if (who && t.kind === 'note') no('A note cannot wait for someone.');
    if (!samePerson(who, personOf(t)))
      out.waiting = waitingFor(t, who, {
        workDays: prefs.plan.workDays,
        today: look.today,
        reminders: prefs.allDayReminders,
      });
  }
  if (x.reminders != null) {
    if (!t.start_at) no('Only a task with a date can have reminders.');
    const wrong = t.all_day
      ? 'This task has no time of day. Write its reminders as 09:00 for the day itself, or 1d 18:00 for the day before.'
      : 'This task has a time of day. Write its reminders as 0m, 15m, 2h or 1d before it.';
    const minutes = [
      ...new Set(listed(x.reminders).map((r) => reminderFrom(String(r), t.all_day) ?? no(wrong))),
    ];
    if (minutes.length > MOST_REMINDERS) no(`At most ${MOST_REMINDERS} reminders.`);
    const has = t.reminders.filter((r) => !isSnooze(r)).map(reminderMinutes);
    if (has.length !== minutes.length || minutes.some((m) => !has.includes(m)))
      out.reminders = { minutes, allDay: t.all_day };
  }
  if (x.repeat != null || x.repeat_from != null) {
    const repeat = readRepeat(x, t);
    if (repeat) out.repeat = repeat;
  }
  return out;
}

// --- Carrying it out -----------------------------------------------------------------------------
/** What these details change in the task itself. Subtasks and its place under another task are apart from it. */
export function detailing(t: Task, d: Details): Partial<Task> {
  const { own, words } = splitNotes(t.content);
  const text = d.content ? d.content.now : own;
  const { items, tags, reminders, repeat, waiting } = d;
  return {
    // It may have got a date since, which then is the day to check.
    ...(waiting && (t.start_at ? { waiting_for: waiting.waiting_for } : waiting)),
    ...(d.name && { title: d.name }),
    ...((d.content || d.more) && {
      content: joinNotes(d.more ? [text.trimEnd(), d.more].filter(Boolean).join('\n\n') : text, words),
    }),
    ...(tags && {
      tag_ids: [...new Set([...t.tag_ids.filter((id) => !tags.remove.includes(id)), ...tags.add])],
    }),
    ...(items &&
      withItems(t, [
        ...t.items.flatMap((i) => {
          const c = items.change.find((y) => y.id === i.id);
          return c?.remove ? [] : { ...i, title: c?.title ?? i.title, done: c?.done ?? i.done };
        }),
        ...items.add.map((title) => ({ id: newId(), title, done: false })),
      ])),
    // Another time may have been picked since: "1d 18:00" means nothing to a task that starts at 10:00.
    ...(reminders &&
      t.start_at &&
      reminders.allDay === t.all_day && {
        reminders: [
          ...reminders.minutes.map((m) => reminderAmong(t.reminders, m)),
          ...t.reminders.filter(isSnooze),
        ],
      }),
    ...(repeat && (t.start_at || !repeat.rule) && { repeat_rule: repeat.rule, repeat_from: repeat.from }),
  };
}

// --- What they are called ------------------------------------------------------------------------
export const reminderNames = ({ minutes, allDay }: NonNullable<Details['reminders']>): string =>
  minutes.length ? minutes.map((m) => describeReminder(reminderText(m), allDay)).join(', ') : 'No reminder';
export function repeatName({ rule, from }: NonNullable<Details['repeat']>): string {
  if (!rule) return 'No longer repeats';
  const { UNTIL, COUNT } = splitEnd(rule).end;
  const end = UNTIL || COUNT ? `, ${describeEnd(rule).replace(/^U/, 'u')}` : '';
  return `${describeRule(splitEnd(rule).rule)}${end}${from === 'completion' ? ', from the day it is done' : ''}`;
}
export const waitingName = (w: Partial<Task>) =>
  isWaiting(w as Task) ? `waiting for ${personOf(w as Task)}` : 'yours to do';
/** In words, for the middle of a sentence. */
export function detailNames(d: Details, { look, taskById }: Pick<Data, 'look' | 'taskById'>): string[] {
  const tagged = (ids: string[]) => ids.map((id) => displayName(look.tags.get(id)?.name ?? '?')).join(', ');
  const items = d.items && [
    ...d.items.change.map((c) =>
      c.remove
        ? `without “${c.was}”`
        : [
            `“${c.was}”`,
            c.title && `now “${c.title}”`,
            c.done !== undefined && (c.done ? 'ticked' : 'open again'),
          ]
            .filter(Boolean)
            .join(' '),
    ),
    ...d.items.add.map((x) => `new “${x}”`),
  ];
  const out = [
    d.name && `the title “${d.name}”`,
    d.content && (d.content.now ? 'a new description' : 'no description'),
    d.more && 'more in the description',
    d.tags?.add.length && `tagged ${tagged(d.tags.add)}`,
    d.tags?.remove.length && `no longer tagged ${tagged(d.tags.remove)}`,
    items && `checklist ${items.join(', ')}`,
    d.subtasks && `new subtasks ${d.subtasks.map((x) => `“${x}”`).join(', ')}`,
    d.parent && `a subtask of “${taskById.get(d.parent)?.title ?? 'Untitled'}”`,
    d.parent === null && 'no longer a subtask',
    d.reminders && (d.reminders.minutes.length ? `reminders ${reminderNames(d.reminders)}` : 'no reminders'),
    d.waiting && waitingName(d.waiting),
    d.repeat && (d.repeat.rule ? `repeats ${repeatName(d.repeat)}` : 'no longer repeats'),
  ];
  return out.filter((x): x is string => !!x);
}
