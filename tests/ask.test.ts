import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type Data, DEFAULT_PREFS } from '@/data';
import { HERE, pieces, THERE } from '@/lib/answer';
import type { Block, Reply, Said } from '@/lib/chat';
import { allDayIso, fromDay } from '@/lib/dates';
import { build, db } from '@/lib/db';
import { lookUp } from '@/lib/lookups';
import { applyOffers, effects, groundOf, offerName, otherTimes, snags, spanName } from '@/lib/offers';
import { DEFAULT_RULES, percent, type PlanRules } from '@/lib/planner';
import { putOffsByTask } from '@/lib/postpone';
import { daysNow, freeOn } from '@/lib/schedule';
import { undo, write } from '@/lib/store';
import type { Task } from '@/lib/types';
import { beginAt, clockText, datesOf } from '@/lib/when';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@/lib/sync', async (real) => ({
  ...(await real<object>()),
  supabase: { functions: { invoke } },
}));

// 28 December 2026 is a Monday.
const [SAT, SUN, MON, TUE, WED] = [26, 27, 28, 29, 30].map((n) => `2026-12-${n}`) as [
  string,
  string,
  string,
  string,
  string,
];
const at = (day: string, h: number, m = 0) => fromDay(day).setHours(h, m);
const [home, work, meetings] = ['Home', 'Work tasks', 'Meetings'].map((name) => build('lists', { name })) as [
  ReturnType<typeof build<'lists'>>,
  ReturnType<typeof build<'lists'>>,
  ReturnType<typeof build<'lists'>>,
];
let n = 0;
const task = (title: string, list: { id: string } | null, more: Partial<Task> = {}) =>
  build('tasks', { title, list_id: list?.id ?? null, sort_order: (n += 1), ...more });
const on = (title: string, list: { id: string }, day: string, more: Partial<Task> = {}) =>
  task(title, list, { start_at: allDayIso(day), due_at: allDayIso(day), ...more });
const timed = (title: string, list: { id: string }, day: string, h: number, minutes: number) =>
  task(title, list, datesOf(beginAt(day, h * 60, minutes), false));

/** What the pages get, from what is stored on the device. */
async function dataAt(now: number, rules: Partial<PlanRules> = {}): Promise<Data> {
  const today = `2026-12-${new Date(now).getDate()}`;
  const tasks = (await db.rows('tasks').toArray()).filter((t) => !t.deleted_at && t.status === 0);
  const lists = [home, work, meetings];
  return {
    ...{ userId: 'u', today, now, setPrefs: async () => {}, folders: [], lists, allLists: lists },
    prefs: { ...DEFAULT_PREFS, plan: { ...DEFAULT_RULES, ...rules } },
    ...{ sections: [], tags: [], tasks, taskById: new Map(tasks.map((t) => [t.id, t])) },
    putOffs: putOffsByTask(await db.rows('task_events').toArray()),
    look: { lists: new Map(lists.map((l) => [l.id, l])), tags: new Map(), sections: [], today },
    childTags: () => [],
    listOf: (t) => lists.find((l) => l.id === t.list_id),
  };
}
const NOON = at(SUN, 12);
const store = async (...tasks: Task[]) => {
  await db.rows('tasks').bulkPut(tasks);
  return dataAt(NOON);
};
beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});
/** What a lookup brings, read back. */
async function look(name: string, input: object, data: Data, names: string[] = []) {
  const found = await lookUp({ type: 'tool_use', id: 'c', name, input } as never, data, names);
  return { ...found, json: found.failed ? null : JSON.parse(found.result), names };
}
/** Suggests these for the tasks t1, t2 and so on. */
const suggest = (data: Data, tasks: Task[], ...changes: object[]) =>
  lookUp(
    { type: 'tool_use', id: 'c', name: 'suggest_changes', input: { changes } } as never,
    data,
    tasks.map((t) => t.id),
  );
const refused = async (data: Data, tasks: Task[], change: object) => {
  const { result, suggestion } = await suggest(data, tasks, change);
  expect(suggestion).toBeUndefined();
  return JSON.parse(result).refused[0] as { why: string; free?: string[] };
};

describe('the days as they are now', () => {
  it('counts work and private time apart, and says when each is free', async () => {
    const data = await store(
      timed('Review', meetings, MON, 9, 60),
      timed('Slides', work, MON, 10, 120),
      on('Draft', work, MON, { estimate_minutes: 75 }),
      timed('Dentist', home, MON, 18, 60),
      on('Company week', meetings, MON),
    );
    const ground = groundOf(data);
    const [mon, tue] = daysNow(MON, TUE, ground);
    // 255 of the 510 minutes between 8 and 17 that lunch leaves, and 60 of the 300 after work.
    expect([percent(mon!.work!), percent(mon!.home)]).toEqual([50, 20]);
    expect([percent(tue!.work!), percent(tue!.home)]).toEqual([0, 0]);
    const free = (area: 'work' | 'private') =>
      freeOn(mon!, area, ground).map(([a, b]) => `${clockText(a)}-${clockText(b)}`);
    expect(free('work')).toEqual(['08:00-09:00', '12:00-12:30', '13:00-17:00']);
    expect(free('private')).toEqual(['17:00-18:00', '19:00-22:00']);
  });
  it('gives no work time on a day off, and none that is over', async () => {
    const [sun] = daysNow(SUN, SUN, groundOf(await store()));
    expect(sun!.work).toBeNull();
    expect(freeOn(sun!, 'private', groundOf(await store()))).toEqual([[720, 1320]]);
  });
});

describe('finding out', () => {
  it('finds by words, also in comments, and gives short names in place of ids', async () => {
    const tap = task('Naprawić kran w kuchni', home);
    const other = task('Call the bank', home);
    const data = await store(tap, other);
    await db.rows('comments').put(build('comments', { task_id: other.id, body: 'Ask about the loan' }));
    const found = await look('find_tasks', { text: 'naprawic KRAN' }, data);
    expect(found.json).toMatchObject({ total: 1, tasks: [{ id: 't1', title: tap.title, list: 'Home' }] });
    expect(found.names).toEqual([tap.id]);
    expect(found.result).not.toContain(tap.id);
    expect((await look('find_tasks', { text: 'loan' }, data)).json.tasks[0].title).toBe('Call the bank');
  });
  it('tells overdue from planned, and done from open', async () => {
    const late = on('Late', home, SAT);
    const done = on('Done', home, SAT, { status: 2, completed_at: new Date(at(SAT, 10)).toISOString() });
    const data = await store(late, on('Soon', work, TUE), done);
    const titles = async (input: object) =>
      (await look('find_tasks', input, data)).json.tasks.map((t: { title: string }) => t.title);
    expect(await titles({ overdue: true })).toEqual(['Late']);
    expect(await titles({ from: MON, to: WED })).toEqual(['Soon']);
    expect(await titles({ status: 'done', from: SAT, to: SAT })).toEqual(['Done']);
    expect(await titles({ list: 'work' })).toEqual(['Soon']);
  });
  it('counts how often a task was put off', async () => {
    const t = on('Poster', work, MON);
    await store(t, on('Never', work, MON));
    const moved = (when: string, from: string, to: string) =>
      build('task_events', {
        ...{ task_id: t.id, action: 'date', detail: { from, to } },
        created_at: new Date(at(when, 9)).toISOString(),
      });
    await db.rows('task_events').bulkPut([moved(SAT, SAT, SUN), moved(SUN, SUN, MON)]);
    const { json } = await look('find_tasks', { postponed: true }, await dataAt(NOON));
    expect(json).toMatchObject({ total: 1, tasks: [{ title: 'Poster', postponed: 2, first_due: SAT }] });
  });
  it('shows a day with its free time and overlaps', async () => {
    const data = await store(timed('One', work, MON, 9, 60), timed('Two', work, MON, 9, 30));
    const { json } = await look('look_at_days', { from: MON, to: MON }, data);
    expect(json.days[0]).toMatchObject({ day: `Mon ${MON}`, overlaps: [['t1', 't2']] });
    expect(json.days[0].private).toMatchObject({ percent: 0, free: ['17:00-22:00'] });
  });
  it('answers a wish that makes no sense with what is wrong', async () => {
    const data = await store();
    expect(await look('look_at_days', { from: 'soon' }, data)).toMatchObject({ failed: true });
    expect((await look('find_tasks', { list: 'Nope' }, data)).result).toContain('Meetings');
    expect(await look('delete_everything', {}, data)).toMatchObject({ failed: true });
    expect((await look('read_tasks', { ids: ['t9'] }, data)).json.tasks).toEqual([
      { id: 't9', missing: true },
    ]);
  });
  it('counts what was done', async () => {
    const done = { status: 2 as const, completed_at: new Date(at(SAT, 10)).toISOString() };
    const data = await store(task('A', home, done), task('B', work, done));
    const { json } = await look('statistics', {}, data);
    expect(json).toMatchObject({ done: 2, done_by_list: { Home: 1, 'Work tasks': 1 } });
  });
});

describe('suggesting a change', () => {
  it('keeps private tasks out of work hours, and says what is free', async () => {
    const t = on('Fix the tap', home, SAT);
    const data = await store(t, timed('Dentist', home, MON, 17, 60));
    const no = await refused(data, [t], { kind: 'move', task: 't1', day: MON, start: '10:00', minutes: 60 });
    expect(no.why).toContain('in work hours');
    expect(no.free![0]).toBe(`${MON} 18:00`);
    const over = await refused(data, [t], { kind: 'move', task: 't1', day: MON, start: '17:30' });
    expect(over.why).toContain('Dentist');
  });
  it('keeps work out of the evening and off a day off', async () => {
    const t = on('Report', work, TUE);
    const data = await store(t);
    expect((await refused(data, [t], { kind: 'move', task: 't1', start: '18:00' })).why).toContain(
      'outside work hours',
    );
    expect((await refused(data, [t], { kind: 'move', task: 't1', day: SUN })).why).toContain('day off');
  });
  it('takes the very time the owner named, but never one that is over', async () => {
    const t = on('Fix the tap', home, SAT);
    const data = await store(t);
    const wish = { kind: 'move', task: 't1', start: '10:00', user_chose_time: true };
    const { suggestion } = await suggest(data, [t], { ...wish, day: MON });
    expect(snags(suggestion!.offers[0]!, data)).toEqual(['In work hours']);
    expect((await refused(data, [t], { ...wish, day: SUN })).why).toContain('over');
    expect((await refused(data, [t], { ...wish, day: SAT })).why).toContain('over');
  });
  it('leaves meetings, closed tasks and tasks it cannot know alone', async () => {
    const [call, old] = [timed('Review', meetings, MON, 9, 60), task('Old', home, { status: 2 })];
    const data = await store(call, old);
    expect((await refused(data, [call], { kind: 'move', task: 't1', day: TUE })).why).toContain('Meetings');
    for (const name of ['t2', 't7', old.id])
      expect((await refused(data, [call, old], { kind: 'drop', task: name })).why).toContain('no such task');
  });
  it('shows what fits and gives back what does not', async () => {
    const [a, b] = [on('A', home, SAT), on('B', home, SAT)];
    const data = await store(a, b);
    const { suggestion, result, failed } = await suggest(
      data,
      [a, b],
      { kind: 'move', task: 't1', day: MON, start: '18:00', minutes: 60 },
      { kind: 'move', task: 't2', day: MON, start: '18:30' },
      { kind: 'complete', task: 't1' },
    );
    expect(failed).toBe(false);
    expect(suggestion!.offers.map((o) => offerName(o, data))).toEqual(['Move “A” to tomorrow 18:00–19:00']);
    const { shown, refused: not } = JSON.parse(result);
    expect(shown.occupancy).toEqual([`Mon ${MON}, private: 0% to 20%`]);
    expect(not.map((r: { change: number }) => r.change)).toEqual([2, 3]);
  });
  it('changes nothing until it is approved, and one undo takes all of it back', async () => {
    const [a, b, c] = [on('A', home, SAT), on('B', home, SAT), on('C', home, SAT)];
    const data = await store(a, b, c);
    const { suggestion } = await suggest(
      data,
      [a, b, c],
      { kind: 'move', task: 't1', day: MON, start: '18:00', minutes: 60 },
      { kind: 'complete', task: 't2' },
      { kind: 'edit', task: 't3', priority: 'high', list: 'Work tasks', minutes: 45 },
      { kind: 'add', title: 'Buy a washer', list: 'Home', day: TUE },
    );
    const before = await db.rows('tasks').orderBy('id').toArray();
    expect(before).toHaveLength(3);
    expect(await applyOffers(suggestion!.offers, data)).toBeTruthy();
    const now = async (id: string) => (await db.rows('tasks').get(id))!;
    expect(await now(a.id)).toMatchObject({ all_day: false, start_at: new Date(at(MON, 18)).toISOString() });
    expect((await now(b.id)).status).toBe(2);
    expect(await now(c.id)).toMatchObject({ priority: 5, list_id: work.id, estimate_minutes: 45 });
    expect(await now(suggestion!.offers[3]!.task)).toMatchObject({ title: 'Buy a washer', list_id: home.id });
    // It keeps its name in the conversation after it is closed.
    expect(offerName(suggestion!.offers[1]!, await dataAt(NOON))).toBe('Mark “B” as done');
    await undo();
    const back = (await db.rows('tasks').toArray()).filter((t) => !t.deleted_at);
    expect(back.map((t) => [t.title, t.status, t.start_at, t.priority, t.list_id]).sort()).toEqual(
      before.map((t) => [t.title, t.status, t.start_at, t.priority, t.list_id]).sort(),
    );
  });
  it('does nothing for a task that was closed in the meantime', async () => {
    const t = on('A', home, SAT);
    const data = await store(t);
    const { suggestion } = await suggest(data, [t], { kind: 'move', task: 't1', day: MON });
    await write([{ table: 'tasks', id: t.id, patch: { status: 2 } }]);
    expect(await applyOffers(suggestion!.offers, await dataAt(NOON))).toBeNull();
  });
  it('moves a repeating task that is done to its next date', async () => {
    const t = on('Water', home, SUN, { repeat_rule: 'FREQ=DAILY' });
    const data = await store(t);
    const { suggestion } = await suggest(data, [t], { kind: 'complete', task: 't1' });
    expect(effects(suggestion!.offers, data).map((e) => e.day)).not.toContain(SAT);
    await applyOffers(suggestion!.offers, data);
    const open = (await db.rows('tasks').toArray()).filter((x) => x.status === 0);
    expect(open.map((x) => x.start_at)).toEqual([allDayIso(MON)]);
  });
  it('offers other times that are free and suit the task', async () => {
    const t = on('Fix the tap', home, SAT, { estimate_minutes: 60 });
    const data = await store(t, timed('Dinner', home, SUN, 12, 600));
    const { suggestion } = await suggest(data, [t], { kind: 'move', task: 't1', day: MON, start: '17:00' });
    const names = otherTimes(suggestion!.offers[0]!, data).map((s) => spanName(s, SUN));
    expect(names[0]).toBe('tomorrow 21:00–22:00');
    expect(names).not.toContain('tomorrow 17:00–18:00');
    expect(names).toHaveLength(6);
  });
});

describe('taking an answer apart', () => {
  const idFor = (name: string) => ({ t1: 'one', t2: 'two' })[name];
  it('turns marks into rows, days and names', () => {
    const text = `**Start with [[t1]].**\n\n[[t1]]\n- [[t2]]\n\n[[days ${MON} ${WED}]]\nThen plan. [[plan]]`;
    expect(pieces(text, idFor)).toEqual([
      { kind: 'text', text: `**Start with ${HERE}one${THERE}.**` },
      { kind: 'tasks', ids: ['one', 'two'] },
      { kind: 'days', from: MON, to: WED },
      { kind: 'text', text: 'Then plan.' },
      { kind: 'plan' },
    ]);
  });
  it('never shows a task that is not there, nor half a mark', () => {
    expect(pieces('[[t9]]', idFor)).toEqual([]);
    expect(pieces('See [[t9]] and [[what]].', idFor)).toEqual([{ kind: 'text', text: 'See  and .' }]);
    for (const end of ['[', '[[', '[[t1', '[[t1]'])
      expect(pieces(`Look: ${end}`, idFor, true)).toEqual([{ kind: 'text', text: 'Look:' }]);
  });
});

describe('a conversation', async () => {
  const chat = await import('@/lib/ask');
  const sent: { messages: { role: string; content: Block[] }[] }[] = [];
  /** Answers in turn, each written in pieces that break anywhere. */
  const answers = (...all: Said[][]) => {
    sent.length = 0;
    invoke.mockReset();
    invoke.mockImplementation(async (_: string, { body }: { body: (typeof sent)[0] }) => {
      sent.push(structuredClone(body));
      const said = all.shift()!;
      const bytes = new TextEncoder().encode(
        `: thinking\n\n${said.map((x) => `data: ${JSON.stringify(x)}\n\n`).join('')}`,
      );
      const stream = new ReadableStream<Uint8Array>({
        start(c) {
          for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7));
          c.close();
        },
      });
      return { data: new Response(stream), error: null };
    });
  };
  const says = (text: string, tokens = 10): Said[] => [
    { text: text.slice(0, 3) },
    { text: text.slice(3) },
    { reply: { content: [{ type: 'text', text }], more: false, tokens } satisfies Reply },
  ];
  const calls = (name: string, input: object): Said[] => [
    { reply: { content: [{ type: 'tool_use', id: `c${(n += 1)}`, name, input }], more: true, tokens: 10 } },
  ];
  const page = { name: 'Tasks', task: null };
  const last = () => chat.askNow().chat.turns.at(-1)!;
  const asked = (i: number) => sent[i]!.messages.at(-1)!.content.map((b) => String(b.text));
  let data: Data;
  const t = on('Fix the tap', home, SAT);
  beforeEach(async () => {
    chat.startNew();
    data = await store(t);
  });

  it('looks things up, suggests, and hears what became of it', async () => {
    answers(
      calls('find_tasks', { text: 'tap' }),
      calls('suggest_changes', { changes: [{ kind: 'move', task: 't1', day: MON, start: '17:00' }] }),
      says('Zażółć [[t1]]'),
      says('Good.'),
      says('Fine.'),
    );
    await chat.askIt('Move the tap', page, () => data);
    expect(last()).toMatchObject({ question: 'Move the tap', text: 'Zażółć [[t1]]', ended: true });
    expect(chat.askNow().chat.names).toEqual([t.id]);
    // Every request holds the one before it, so that Anthropic can reuse what it has read.
    for (const i of [1, 2])
      expect(sent[i]!.messages.slice(0, sent[i - 1]!.messages.length)).toEqual(sent[i - 1]!.messages);
    expect(asked(0)[0]).toContain('Work hours: Mon, Tue, Wed, Thu, Fri 08:00-17:00, lunch 12:30-13:00');

    const [s] = last().suggestions;
    expect(await chat.approve(s!, data)).toBe(true);
    expect(chat.stateNow(last().suggestions[0]!)).toBe('done');
    data = await dataAt(NOON);
    await chat.askIt('And now?', page, () => data);
    expect(asked(3)[0]).toContain('Approved and done: Move “Fix the tap” to tomorrow 17:00–17:30.');
    expect(asked(3)[0]).not.toContain('Work hours');
    await undo();
    expect(chat.stateNow(chat.askNow().chat.turns[0]!.suggestions[0]!)).toBe('open');
    await chat.askIt('Hm', page, () => data);
    expect(asked(4)[0]).toContain('Taken back again');
  });
  it('stops, keeps what was written, and goes on when asked again', async () => {
    invoke.mockReset();
    invoke.mockImplementation(async (_: string, { signal }: { signal: AbortSignal }) => ({
      error: null,
      data: new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(new TextEncoder().encode('data: {"text":"Half an"}\n\n'));
            signal.addEventListener('abort', () => c.error(new DOMException('', 'AbortError')));
          },
        }),
      ),
    }));
    const asking = chat.askIt('Well?', page, () => data);
    await vi.waitFor(() => expect(chat.askNow().run?.text).toBe('Half an'));
    chat.stopAsking();
    await asking;
    expect(last()).toMatchObject({ text: 'Half an', trouble: 'stopped' });
    expect(chat.askNow().run).toBeNull();
    answers(says('Whole.'));
    await chat.askAgain(() => data);
    expect(last()).toMatchObject({ text: 'Whole.', trouble: undefined });
  });
  it('explains trouble, and drops the question that got no answer', async () => {
    answers([{ text: 'x' }, { trouble: 'busy' }], says('Yes.'));
    await chat.askIt('First', page, () => data);
    expect(last().trouble).toBe('busy');
    await chat.askIt('Second', page, () => data);
    expect(sent[1]!.messages).toHaveLength(1);
    expect(asked(1)[0]).toContain('got no answer: "First"');
  });
  it('knows a refusal by the server from being offline', async () => {
    const failing = async (error: object) => {
      invoke.mockReset();
      invoke.mockResolvedValue({ data: null, error });
      await chat.askIt('Q', page, () => data);
      return last().trouble;
    };
    const answer = (body: string, status: number) => ({ context: new Response(body, { status }) });
    expect(await failing({ context: new TypeError('fetch') })).toBe('offline');
    expect(await failing(answer('{"trouble":"no-key"}', 503))).toBe('no-key');
    expect(await failing(answer('nope', 401))).toBe('signed-out');
    expect(await failing(answer('nope', 500))).toBe('failed');
  });
  it('gives up when the answer never comes to an end', async () => {
    answers(...Array.from({ length: 20 }, () => calls('find_tasks', {})));
    await chat.askIt('Loop', page, () => data);
    expect(last().trouble).toBe('cut');
    expect(sent.length).toBeLessThan(15);
  });
  it('is kept on the device, and can be opened again or deleted', async () => {
    answers(says('One.'), says('Two.'));
    await chat.askIt('Q1', page, () => data);
    const first = chat.askNow().chat.id;
    chat.startNew();
    // They are sorted by time, so they must not fall into the same millisecond.
    await new Promise((later) => setTimeout(later, 5));
    await chat.askIt('Q2', page, () => data);
    const all = await chat.chats();
    expect(all.map((c) => c.turns[0]!.question)).toEqual(['Q2', 'Q1']);
    chat.openChat(all[1]!);
    expect(chat.askNow().chat.id).toBe(first);
    await chat.forgetAll();
    expect(await chat.chats()).toEqual([]);
    expect(chat.askNow().chat.turns).toEqual([]);
  });
});
