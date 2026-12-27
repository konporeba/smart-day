/** What Claude may look up while it answers. All of it happens on this device, in the owner's own data. */
import type { Data } from '@/data';
import { spread } from './calendar';
import type { Call } from './chat';
import {
  addDays,
  dateText,
  dayKey,
  daysBetween,
  fromDay,
  hasDuration,
  isOverdue,
  lastDay,
  startDay,
  time,
  toLocal,
  touches,
} from './dates';
import { db, newId } from './db';
import { READS, reminderWords } from './edits';
import { sessionMinutes } from './focus';
import { habitStats } from './habits';
import { ownNotes, splitNotes } from './keywords';
import { displayName } from './list-icons';
import { effects, groundOf, leftUnder, offerName, PRIORITY, readOffers, type Suggestion } from './offers';
import { overlap, percent, type Hours, type Load } from './planner';
import { describeRule, habitDue, isSnooze, ruleParts, ruleText } from './recurrence';
import { daysNow, freeOn } from './schedule';
import { tally } from './stats';
import type { Task } from './types';
import { fold } from './views';
import { askedOf, isWaiting, people, personOf, stepsText } from './waiting';
import { clockText, lengthOf, SNAP, spanOf } from './when';

export type Found = {
  /** For Claude, as JSON. */
  result: string;
  failed?: boolean;
  /** What the owner reads while it works. */
  label: string;
  suggestion?: Suggestion;
};
type Input = Record<string, unknown>;
class Wrong extends Error {}

const DAY = /^\d{4}-\d\d-\d\d$/;
const dayOf = (x: unknown, name: string): string | null => {
  if (x === undefined || x === null || x === '') return null;
  if (typeof x === 'string' && DAY.test(x) && !Number.isNaN(Date.parse(x))) return x;
  throw new Wrong(`${name} is a day written YYYY-MM-DD.`);
};
/** With its weekday, so that nobody has to work it out. */
export const named = (day: string) =>
  `${fromDay(day).toLocaleDateString('en-GB', { weekday: 'short' })} ${day}`;
const range = ([a, b]: Hours) => `${clockText(a)}-${clockText(b)}`;
const short = (day: string) =>
  fromDay(day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

/** Short names for tasks. Claude only ever sees these, so it cannot point to a task that is not there. */
export function naming(names: string[]) {
  return {
    nameFor: (id: string) => {
      if (!names.includes(id)) names.push(id);
      return `t${names.indexOf(id) + 1}`;
    },
    idFor: (name: string) => names[Number(/^t([1-9]\d*)$/.exec(name)?.[1] ?? 0) - 1],
  };
}

/** One task in a few words; what is not there is left out. */
export function describe(t: Task, data: Data, nameFor: (id: string) => string) {
  const { areaOf } = groundOf(data);
  const [a, b] = [startDay(t), lastDay(t)];
  const span = spanOf(t);
  const clock = (iso: string) => time(toLocal(iso, t));
  const when =
    a &&
    (a !== b
      ? `${named(a)} to ${named(b!)}`
      : `${named(a)}${t.all_day ? '' : ` ${clock(t.start_at!)}${hasDuration(t) ? `-${clock(t.due_at!)}` : ''}`}`);
  const moves = data.putOffs.get(t.id)?.now ?? [];
  const list = data.look.lists.get(t.list_id ?? '');
  const steps = data.steps.get(t.id);
  return {
    ...{ id: nameFor(t.id), title: t.title || 'Untitled', when: when || undefined },
    overdue: isOverdue(t, new Date(data.now)) || undefined,
    closed: t.status
      ? `${t.status === 2 ? 'done' : "won't do"} ${t.completed_at ? named(dayKey(new Date(t.completed_at))) : ''}`.trim()
      : undefined,
    list: list ? displayName(list.name) : 'Inbox',
    waiting_for: personOf(t) || undefined,
    asked: (isWaiting(t) && askedOf(data.asks, t)) || undefined,
    steps: steps ? stepsText(steps) : undefined,
    ...(t.kind === 'note' ? { note: true } : { area: areaOf(t) }),
    priority: t.priority ? PRIORITY[t.priority] : undefined,
    postponed: (!t.status && moves.length) || undefined,
    first_due: !t.status && moves.length ? moves[0]!.from : undefined,
    repeats: t.repeat_rule ? describeRule(t.repeat_rule) : undefined,
    minutes: (span?.clock && lengthOf(span)) || t.estimate_minutes || undefined,
    progress: t.progress && !t.status ? `${t.progress}%` : undefined,
    tags: t.tag_ids.length
      ? t.tag_ids.flatMap((id) => data.look.tags.get(id)?.name ?? []).map(displayName)
      : undefined,
    part_of: t.parent_id ? nameFor(t.parent_id) : undefined,
    checklist: t.items.length ? `${t.items.filter((i) => i.done).length} of ${t.items.length}` : undefined,
    has_notes: !!ownNotes(t.content) || undefined,
  };
}

const LEVELS: Record<string, number> = { high: 5, medium: 3, low: 1, none: 0 };
async function find(input: Input, data: Data, nameFor: (id: string) => string): Promise<Found> {
  const { lists, tags, look, putOffs, now } = data;
  const from = dayOf(input.from, 'from');
  const to = dayOf(input.to, 'to');
  const status = String(input.status ?? 'open');
  if (!['open', 'done', 'dropped', 'any'].includes(status))
    throw new Wrong('status is open, done, dropped or any.');
  const called = <T extends { id: string; name: string }>(rows: T[], x: unknown, what: string): T => {
    const n = fold(String(x));
    const row =
      rows.find((r) => fold(r.name) === n || fold(displayName(r.name)) === n) ??
      rows.find((r) => fold(r.name).includes(n));
    if (row) return row;
    throw new Wrong(
      `There is no ${what} called ${String(x)}. ${rows.map((r) => displayName(r.name)).join(', ')}`,
    );
  };
  const list =
    input.list == null
      ? undefined
      : fold(String(input.list)) === 'inbox'
        ? null
        : called(lists, input.list, 'list').id;
  const tag = input.tag == null ? undefined : called(tags, input.tag, 'tag').id;
  const who = input.person == null ? '' : fold(String(input.person)).trim();
  const has = (t: Task) => (who ? fold(personOf(t)).includes(who) : isWaiting(t) === input.waiting);
  if (who && status === 'open' && !data.tasks.some(has)) {
    const all = people(data.tasks);
    throw new Wrong(
      `No open task waits for ${String(input.person)}. ${all.length ? `They wait for: ${all.join(', ')}` : 'None waits for anyone.'}`,
    );
  }
  const levels = Array.isArray(input.priority) ? input.priority.map((p) => LEVELS[String(p)]) : null;
  const closedOn = (t: Task) => (t.completed_at ? dayKey(new Date(t.completed_at)) : '');

  let pool: Task[] = status === 'open' || status === 'any' ? data.tasks : [];
  if (status !== 'open') {
    const closed = await db.rows('tasks').where('completed_at').above('').toArray();
    const want = status === 'done' ? [2] : status === 'dropped' ? [-1] : [2, -1];
    pool = [...pool, ...closed.filter((t) => !t.deleted_at && want.includes(t.status))];
  }
  const inDays = (t: Task) => {
    if (!from && !to) return true;
    const [a, b] = [from ?? '0000-01-01', to ?? '9999-12-31'];
    if (t.status) return closedOn(t) >= a && closedOn(t) <= b;
    if (!t.repeat_rule || !from || !to || daysBetween(from, to) > 366) return touches(t, a, b);
    const there = spread([t], a, b);
    return there.blocks.length + there.bars.length > 0;
  };
  const rows = pool.filter(
    (t) =>
      inDays(t) &&
      (list === undefined || t.list_id === list) &&
      (!tag || t.tag_ids.includes(tag)) &&
      ((!who && typeof input.waiting !== 'boolean') || has(t)) &&
      (!levels || levels.includes(t.priority)) &&
      (!input.overdue || isOverdue(t, new Date(now))) &&
      (!input.without_date || (!t.start_at && t.kind !== 'note')) &&
      (!input.postponed || (!t.status && !!putOffs.get(t.id)?.now.length)) &&
      (input.notes === undefined || (t.kind === 'note') === (input.notes === true)),
  );
  const words = fold(String(input.text ?? ''))
    .split(/\s+/)
    .filter(Boolean);
  let hits = rows;
  let some = false;
  if (words.length) {
    const said = new Map<string, string>();
    await db.rows('comments').each((c) => {
      if (!c.deleted_at) said.set(c.task_id, `${said.get(c.task_id) ?? ''} ${c.body}`);
    });
    const score = new Map(
      rows.map((t) => {
        const names = [
          look.lists.get(t.list_id ?? '')?.name,
          ...t.tag_ids.map((id) => look.tags.get(id)?.name),
        ];
        const all = fold(
          [t.title, t.content, personOf(t), ...t.items.map((i) => i.title), ...names, said.get(t.id)].join(
            ' ',
          ),
        );
        return [t.id, words.filter((w) => all.includes(w)).length] as const;
      }),
    );
    hits = rows.filter((t) => score.get(t.id) === words.length);
    if (!hits.length) {
      some = true;
      hits = rows.filter((t) => score.get(t.id)).sort((a, b) => score.get(b.id)! - score.get(a.id)!);
    }
  }
  const date = (t: Task) => (t.status ? closedOn(t) : (startDay(t) ?? '9999'));
  const moves = (t: Task) => putOffs.get(t.id)?.now.length ?? 0;
  const orders: Record<string, (a: Task, b: Task) => number> = {
    date: (a, b) => date(a).localeCompare(date(b)) || b.priority - a.priority,
    latest: (a, b) => date(b).localeCompare(date(a)),
    priority: (a, b) => b.priority - a.priority || date(a).localeCompare(date(b)),
    postponed: (a, b) => moves(b) - moves(a) || date(a).localeCompare(date(b)),
    oldest: (a, b) => a.created_at.localeCompare(b.created_at),
  };
  const order =
    orders[String(input.sort ?? (input.postponed ? 'postponed' : status === 'open' ? 'date' : 'latest'))];
  if (order && !some) hits = [...hits].sort(order);
  const most = Math.max(1, Math.min(100, Number(input.limit) || 30));
  const shown = hits.slice(0, most);
  return {
    label: `Going through ${hits.length} ${hits.length === 1 ? 'task' : 'tasks'}`,
    result: JSON.stringify({
      total: hits.length,
      ...(hits.length > most && { shown: most }),
      ...(some && hits.length > 0 && { remark: 'None has all of these words. These have some of them.' }),
      tasks: shown.map((t) => describe(t, data, nameFor)),
    }),
  };
}

/** All there is to know about some tasks. */
export async function read(input: Input, data: Data, names: ReturnType<typeof naming>): Promise<Found> {
  const asked = (Array.isArray(input.ids) ? input.ids : [input.ids]).slice(0, 10).map(String);
  const tasks = await Promise.all(
    asked.map(async (name) => {
      const id = names.idFor(name);
      const t = id ? await db.rows('tasks').get(id) : undefined;
      if (!t || t.deleted_at) return { id: name, missing: true };
      const [kids, comments] = await Promise.all([
        db.rows('tasks').where('parent_id').equals(t.id).toArray(),
        db.rows('comments').where('task_id').equals(t.id).toArray(),
      ]);
      const moves = data.putOffs.get(t.id)?.all ?? [];
      const on = (iso: string) => named(dayKey(new Date(iso)));
      const { own, words } = splitNotes(t.content);
      const { TT_EXCEPT: _, ...rule } = ruleParts(t.repeat_rule ?? '');
      return {
        ...describe(t, data, names.nameFor),
        created: on(t.created_at),
        notes: own.slice(0, READS) || undefined,
        notes_cut: own.length > READS || undefined,
        search_words: words.length ? words.join(', ') : undefined,
        reminders: t.reminders.some((r) => !isSnooze(r))
          ? t.reminders.filter((r) => !isSnooze(r)).flatMap((r) => reminderWords(r, t.all_day) ?? [])
          : undefined,
        repeat_rule: t.repeat_rule ? ruleText(rule) : undefined,
        repeat_from: t.repeat_rule && t.repeat_from === 'completion' ? 'done' : undefined,
        items: t.items.length
          ? t.items.map((i) => ({ title: i.title, done: i.done || undefined }))
          : undefined,
        subtasks: kids.some((k) => !k.deleted_at)
          ? kids.filter((k) => !k.deleted_at).map((k) => describe(k, data, names.nameFor))
          : undefined,
        comments: comments
          .filter((c) => !c.deleted_at)
          .sort((a, b) => a.created_at.localeCompare(b.created_at))
          .slice(-20)
          .map((c) => ({ on: on(c.created_at), text: c.body.slice(0, 1000) })),
        postponements: moves.slice(-20),
      };
    }),
  );
  const first = tasks.length === 1 && 'title' in tasks[0]! ? `“${tasks[0].title}”` : `${tasks.length} tasks`;
  return { label: `Reading ${first}`, result: JSON.stringify({ tasks }) };
}

function look(input: Input, data: Data, nameFor: (id: string) => string): Found {
  const ground = groundOf(data);
  const today = dayKey(ground.now);
  const from = dayOf(input.from, 'from') ?? today;
  const to = dayOf(input.to, 'to') ?? from;
  if (to < from) throw new Wrong('to is before from.');
  if (to < today) throw new Wrong('These days are over. Use find_tasks with status done, or statistics.');
  const first = from < today ? today : from;
  const last = daysBetween(first, to) > 30 ? addDays(first, 30) : to;
  /** Many days at once come without their tasks. */
  const full = daysBetween(first, last) < 8;
  const fill = (l: Load) => ({ percent: percent(l) ?? 'over for today', minutes: `${l.used} of ${l.room}` });
  const days = daysNow(first, last, ground).map((d) => {
    const free = (area: 'work' | 'private') => freeOn(d, area, ground).map(range);
    const pairs = d.timed.flatMap((a, i) =>
      d.timed
        .slice(i + 1)
        .filter((b) => overlap([a.from, a.to], [b.from, b.to]) > 0)
        .map((b) => [nameFor(a.task.id), nameFor(b.task.id)]),
    );
    return {
      day: named(d.day),
      work: d.work ? { ...fill(d.work), free: free('work') } : 'day off',
      private: { ...fill(d.home), free: free('private') },
      ...(full && {
        timed: d.timed.map((b) => ({
          ...{ id: nameFor(b.task.id), title: b.task.title, area: b.area },
          time: b.to > b.from ? range([b.from, b.to]) : clockText(b.from),
        })),
        no_time_yet: d.loose.map((l) => ({
          ...{ id: nameFor(l.task.id), title: l.task.title, area: l.area, minutes: l.length },
          ...(!l.known && { minutes_assumed: true }),
        })),
        several_days: d.bars.map((t) => ({ id: nameFor(t.id), title: t.title })),
        overlaps: pairs.length ? pairs : undefined,
      }),
      ...(!full && { tasks: d.timed.length + d.loose.length }),
    };
  });
  const late = data.tasks.filter((t) => isOverdue(t, ground.now)).length;
  return {
    label: `Looking at ${first === last ? short(first) : `${short(first)} to ${short(last)}`}`,
    result: JSON.stringify({ days, overdue_and_not_counted_here: late || undefined }),
  };
}

async function statistics(input: Input, data: Data, nameFor: (id: string) => string): Promise<Found> {
  const today = dayKey(new Date(data.now));
  const to = dayOf(input.to, 'to') ?? today;
  const from = dayOf(input.from, 'from') ?? addDays(to, -6);
  if (to < from) throw new Wrong('to is before from.');
  const within = (day: string) => day >= from && day <= to;
  const at = (iso: string | null) => (iso ? dayKey(new Date(iso)) : '');
  const [closed, sessions, habits, checkins, all] = await Promise.all([
    db.rows('tasks').where('completed_at').above('').toArray(),
    db.rows('focus_sessions').toArray(),
    db.rows('habits').toArray(),
    db.rows('habit_checkins').toArray(),
    db.rows('tasks').toArray(),
  ]);
  const listName = (id: string | null) => displayName(data.look.lists.get(id ?? '')?.name ?? 'Inbox');
  const there = closed.filter((t) => !t.deleted_at && within(at(t.completed_at)));
  const done = there.filter((t) => t.status === 2);
  const byDay = [...tally(done, (t) => [at(t.completed_at)])].sort(([a], [b]) => a.localeCompare(b));
  const moved = [...data.putOffs]
    .map(([id, p]) => [id, p.all.filter((m) => within(m.on)).length] as const)
    .filter(([, n]) => n)
    .sort((a, b) => b[1] - a[1]);
  const focus = sessions.filter((s) => !s.deleted_at && within(at(s.start_at)));
  const minutes = (rows: typeof focus) => Math.round(rows.reduce((n, s) => n + sessionMinutes(s), 0));
  const onTask = tally(
    focus.filter((s) => s.task_id),
    (s) => [s.task_id],
    sessionMinutes,
  );
  const last = to < today ? to : today;
  const own = habits
    .filter((h) => !h.deleted_at && !h.archived_at)
    .map((h) => {
      const mine = checkins.filter((c) => c.habit_id === h.id && !c.deleted_at);
      const { streak, best } = habitStats(h, mine, today);
      let due = 0;
      for (let d = from; d <= last && daysBetween(from, d) < 400; d = addDays(d, 1))
        if (habitDue(h.repeat_rule, h.start_date, d)) due += 1;
      const met = mine.filter((c) => c.status === 2 && within(c.day)).length;
      return { name: h.name, done: `${met} of ${due} days`, streak, best_streak: best };
    });
  return {
    label: `Counting ${dateText(from, today)} to ${dateText(to, today)}`,
    result: JSON.stringify({
      ...{ from: named(from), to: named(to), done: done.length, dropped: there.length - done.length },
      done_by_list: Object.fromEntries(tally(done, (t) => [listName(t.list_id)])),
      done_by_day: byDay.length <= 31 ? Object.fromEntries(byDay) : undefined,
      added: all.filter((t) => !t.deleted_at && within(at(t.created_at))).length,
      postponements: moved.reduce((n, [, x]) => n + x, 0),
      most_postponed: moved.slice(0, 7).map(([id, times]) => ({ id: nameFor(id), times })),
      focus_minutes: minutes(focus),
      focus_by_task: [...onTask].slice(0, 7).map(([id, n]) => ({ id: nameFor(id), minutes: Math.round(n) })),
      habits: own.length ? own : undefined,
    }),
  };
}

function suggest(input: Input, data: Data, names: ReturnType<typeof naming>): Found {
  const taskFor = (name: string) => data.taskById.get(names.idFor(name) ?? '');
  const { offers, refused } = readOffers(input.changes, data, taskFor);
  if (!offers.length && !refused.length) throw new Wrong('changes is a list with at least one change.');
  const short =
    offers.length > 0 &&
    (input.changes as { minutes?: number }[]).some((x) => x?.minutes && x.minutes < SNAP);
  const closing = offers.flatMap((o) => {
    const n = o.kind === 'close' ? leftUnder(o, data, offers) : 0;
    return n ? [`${offerName(o, data)}: ${n} open ${n === 1 ? 'step closes' : 'steps close'} with it`] : [];
  });
  const suggestion: Suggestion = { id: newId(), offers, off: [], state: 'open' };
  return {
    label: 'Preparing a suggestion',
    failed: !offers.length,
    ...(offers.length && { suggestion }),
    result: JSON.stringify({
      shown: offers.length
        ? {
            changes: offers.map((o) => offerName(o, data)),
            occupancy: effects(offers, data).map(
              (e) => `${named(e.day)}, ${e.kind === 'work' ? 'work' : 'private'}: ${e.from}% to ${e.to}%`,
            ),
            also: closing.length ? closing : undefined,
            state: 'waiting for the owner to approve',
          }
        : undefined,
      refused: refused.length ? refused : undefined,
      remark: short
        ? `A task lasts at least ${SNAP} minutes, so a shorter one was made that long.`
        : undefined,
    }),
  };
}

/** Carries out what Claude asked for. A wish that makes no sense is answered with what is wrong, so it can ask better. */
export async function lookUp(call: Call, data: Data, list: string[]): Promise<Found> {
  const names = naming(list);
  const input = (call.input && typeof call.input === 'object' ? call.input : {}) as Input;
  try {
    if (call.name === 'find_tasks') return await find(input, data, names.nameFor);
    if (call.name === 'read_tasks') return await read(input, data, names);
    if (call.name === 'look_at_days') return look(input, data, names.nameFor);
    if (call.name === 'statistics') return await statistics(input, data, names.nameFor);
    if (call.name === 'suggest_changes') return suggest(input, data, names);
    throw new Wrong('This version of the app does not know that.');
  } catch (e) {
    if (!(e instanceof Wrong)) throw e;
    return { label: 'Looking again', failed: true, result: e.message };
  }
}
