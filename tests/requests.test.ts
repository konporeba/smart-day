import 'fake-indexeddb/auto';
import Anthropic from '@anthropic-ai/sdk';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Data } from '@/data';
import { NoAnswer } from '@/lib/ask';
import { db } from '@/lib/db';
import { examplesOf, guess, missing, usable } from '@/lib/guesses';
import { groundOf } from '@/lib/offers';
import { type Answers, makePlan } from '@/lib/planner';
import type { Ask, Heard } from '@/lib/planning';
import {
  answersOf,
  hear,
  meaning,
  type Request,
  stillHolds,
  tellPlan,
  understand,
  wishesOf,
} from '@/lib/requests';
import type { Task } from '@/lib/types';
import { help } from '../server/planning';
import { at, dataAt, home, meetings, MON, on, SAT, SUN, task, timed, TUE, WED, work } from './desk';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@/lib/sync', async (real) => ({
  ...(await real<object>()),
  supabase: { functions: { invoke } },
}));
const kept = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => kept.get(k) ?? null,
  setItem: (k: string, v: string) => kept.set(k, v),
});
beforeEach(async () => {
  invoke.mockReset();
  kept.clear();
  await Promise.all(db.tables.map((t) => t.clear()));
});

const NOON = at(SUN, 12);
const desk = async (...tasks: Task[]) => {
  await db.rows('tasks').bulkPut(tasks);
  return dataAt(NOON, { focus: 0 });
};
const planOf = (data: Data, requests: Request[] = [], answers: Answers = {}) => {
  const { tasks, rules, areaOf, usual, now } = groundOf(data);
  return makePlan({
    ...{ tasks, rules, areaOf, usual, now, putOffs: data.putOffs, days: [MON, TUE, WED] },
    answers: { ...answersOf(requests), ...answers },
    wishes: wishesOf(requests),
  });
};
/** What the app makes of a sentence as Claude understood it; tasks are t1, t2 and so on. */
const made = (data: Data, tasks: Task[], heard: Partial<Heard>, earlier: Request[] = []) =>
  understand(
    heard,
    'words',
    tasks.map((t) => t.id),
    data,
    planOf(data, earlier),
    earlier,
  );
const place = (more: Partial<Heard['place'][number]>) => ({
  ...{ task: 't1', days: [], start: null, earliest: null, latest: null },
  ...more,
});

describe('a typed request', () => {
  it('becomes something to plan by, said in the app’s own words', async () => {
    const [poster, call] = [on('Poster', work, MON), on('Call', home, MON)];
    const data = await desk(poster, call);
    const { request, not } = made(data, [poster, call], {
      keep_free: [
        { day: MON, from: '17:00', to: '22:00' },
        { day: TUE, from: '17:00', to: '22:00' },
        { day: WED, from: '00:00', to: '24:00' },
      ],
      limits: [{ day: TUE, part: 'work', percent: 60 }],
      place: [place({ days: [TUE], earliest: '12:00', latest: '17:00' })],
      lengths: [{ task: 't2', minutes: 14 }],
      pause: 10,
    });
    expect(not).toEqual([]);
    expect(meaning(request!, SUN)).toEqual([
      'Mon 28, Tue 29: 17:00–22:00 stays free',
      'Wed 30: stays free',
      'Tue 29: work up to 60%',
      'Poster: Tue 29, 12:00–17:00',
      'Call: 15 min',
      '10 min between tasks',
    ]);
    const p = planOf(data, [request!]);
    expect(p.days.map((d) => d.blocks.map((b) => `${b.title} ${b.from}`))).toEqual([[], ['Poster 720'], []]);
  });
  it('gives a task at least 15 minutes, and says so', async () => {
    const call = on('Call', home, MON);
    const data = await desk(call);
    const { request, not } = made(data, [call], { lengths: [{ task: 't1', minutes: 10 }] });
    expect(meaning(request!, SUN)).toEqual(['Call: 15 min']);
    expect(not).toEqual(['Call gets 15 min, the shortest time in a plan']);
    expect(planOf(data, [request!]).days[0]!.blocks.map((b) => b.to - b.from)).toEqual([15]);
  });
  it('answers for tasks, whatever was decided about them', async () => {
    const [books, note] = [on('Books', home, SAT), on('Notes', work, MON)];
    const data = await desk(books, note);
    const { request } = made(data, [books, note], {
      answers: [
        { task: 't1', answer: 'done' },
        { task: 't2', answer: 'drop' },
      ],
    });
    expect(planOf(data, [request!]).actions).toMatchObject([
      { kind: 'close', task: { title: 'Notes' }, status: -1 },
      { kind: 'close', task: { title: 'Books' }, status: 2 },
    ]);
    // A later request goes before it, and a choice by hand before both.
    const again = made(data, [books, note], {
      place: [place({ days: [TUE] }), place({ task: 't2', days: [TUE] })],
    });
    const both = [request!, again.request!];
    expect(planOf(data, both).actions.map((a) => a.kind)).toEqual(['move', 'move']);
    expect(planOf(data, both, { [books.id]: 'drop' }).actions).toContainEqual({
      ...{ kind: 'close', status: -1 },
      task: expect.objectContaining({ title: 'Books' }),
    });
  });
  it('is refused where the rules say so, or where it makes no sense', async () => {
    const [stand, trip, call] = [
      timed('Stand-up', meetings, MON, 9, 30),
      task('Trip', home, { start_at: `${MON}T00:00:00.000Z`, due_at: `${WED}T00:00:00.000Z` }),
      on('Call', home, MON),
    ];
    const data = await desk(stand, trip, call);
    const o = made(data, [stand, trip, call], {
      place: [
        place({ days: [TUE] }),
        place({ task: 't2', days: [TUE] }),
        place({ task: 't3', days: [SAT] }),
        place({ task: 't3', days: [SUN], start: '09:00' }),
        place({ task: 't9', days: [TUE] }),
      ],
      answers: [
        { task: 't1', answer: 'drop' },
        { task: 't3', answer: 'focus' },
      ],
      keep_free: [
        { day: SAT, from: '08:00', to: '10:00' },
        { day: MON, from: '10:00', to: '08:00' },
        { day: 'Monday', from: '08:00', to: '10:00' },
      ],
      not_possible: 'No new tasks here.',
    });
    expect(o.request).toBeNull();
    expect(o.not).toEqual([
      'Stand-up stays where it is: it is a meeting',
      'Trip lasts several days, so Plan does not move it',
      'Call: that day has passed',
      'Call: 09:00 has already passed',
      'Call gets no focus time: that is for important work due after these days',
      'No new tasks here.',
    ]);
    expect(made(data, [], {}).not).toHaveLength(1);
    expect(made(data, [], { is_question: true })).toMatchObject({ question: true, not: [], request: null });
  });
  it('takes the place of earlier ones', async () => {
    const data = await desk();
    const first = made(data, [], { keep_free: [{ day: TUE, from: '17:00', to: '22:00' }] }).request!;
    expect(made(data, [], { replaces: ['r1', 'r7'] }, [first])).toMatchObject({
      ...{ request: null, replaced: [first.id], not: [] },
    });
  });
  it('holds until its day is over; the rest only on the day it was said', async () => {
    const poster = on('Poster', work, MON);
    const { request } = made(await desk(poster), [poster], {
      keep_free: [{ day: TUE, from: '17:00', to: '22:00' }],
      place: [place({ days: [TUE] })],
    });
    const texts = (day: string) => stillHolds([request!], day).map((r) => r.parts.map((p) => p.text));
    expect(texts(SUN)).toEqual([['17:00–22:00 stays free', 'Poster: Tue 29']]);
    expect(texts(TUE)).toEqual([['17:00–22:00 stays free']]);
    expect(texts(WED)).toEqual([]);
  });
});

describe('what Claude is told', () => {
  it('gets the plan, the tasks by short names, and what was asked before', async () => {
    const [poster, stand, idea] = [
      on('Poster', work, MON, { content: 'Secret notes' }),
      timed('Stand-up', meetings, MON, 9, 30),
      task('Idea', home),
    ];
    const data = await desk(poster, stand, idea);
    const first = made(data, [], { keep_free: [{ day: TUE, from: '17:00', to: '22:00' }] }).request!;
    const names: string[] = [];
    const text = tellPlan(data, planOf(data, [first]), [first], names);
    expect(text).toContain('Now: Sun 2026-12-27, 12:00.');
    expect(text).toContain('Dates: Sun 2026-12-27, Mon 2026-12-28,');
    expect(text).toContain('Planned days: Mon 2026-12-28 (work 12%, private 0%), Tue 2026-12-29');
    expect(text).toContain('r1: "words" (Tue 29: 17:00–22:00 stays free)');
    const rows = text.split('\n').flatMap((l) => (l.startsWith('{') ? [JSON.parse(l)] : []));
    const row = (title: string) => rows.find((r) => r.title === title);
    expect(row('Poster')).toMatchObject({ area: 'work', plan: 'Mon 2026-12-28 08:00-08:30' });
    expect(row('Stand-up')).toMatchObject({ fixed: true, plan: 'Mon 2026-12-28 09:00-09:30' });
    expect(row('Idea')).toEqual({ id: 't3', title: 'Idea', list: 'Home' });
    expect(names).toHaveLength(3);
    expect(text).not.toMatch(new RegExp(`Secret|${poster.id}`));
  });
  it('is asked through the server, and its trouble is told', async () => {
    const poster = on('Poster', work, MON);
    const data = await desk(poster);
    const go = () => hear('poster on Tuesday', data, planOf(data), [], new AbortController().signal);
    invoke.mockResolvedValueOnce({ data: { place: [place({ days: [TUE] })] }, error: null });
    expect((await go()).request).toMatchObject({ said: 'poster on Tuesday', on: SUN });
    expect(invoke.mock.calls[0]![0]).toBe('plan');
    expect(invoke.mock.calls[0]![1].body).toMatchObject({ kind: 'request', said: 'poster on Tuesday' });
    const context = new Response(JSON.stringify({ trouble: 'no-credit' }), { status: 502 });
    invoke.mockResolvedValueOnce({ data: null, error: { context } });
    await expect(go()).rejects.toEqual(new NoAnswer('no-credit'));
    invoke.mockResolvedValueOnce({ data: null, error: {} });
    await expect(go()).rejects.toMatchObject({ trouble: 'offline' });
  });
});

describe('guessed lengths', () => {
  it('learns from the owner’s own lengths', async () => {
    const data = await desk();
    const tasks = [
      timed('Swim', home, SAT, 9, 60),
      task('swim ', home, { estimate_minutes: 45 }),
      task('Report', work, { estimate_minutes: 120 }),
      timed('Stand-up', meetings, SAT, 9, 30),
      on('No length', home, SAT),
    ].map((t, i) => ({ ...t, updated_at: `2026-12-2${9 - i}` }));
    expect(examplesOf(tasks, data)).toEqual([
      { title: 'Swim', list: 'Home', minutes: 60 },
      { title: 'Report', list: 'Work tasks', minutes: 120 },
    ]);
  });
  it('asks once for each task, and again when its title changes', async () => {
    const [call, name] = [on('Call the bank', home, MON), on('Anna', home, MON)];
    const data = await desk(call, name);
    kept.set('sd-lengths', JSON.stringify({ gone: { title: 'Gone', minutes: 5 } }));
    invoke.mockResolvedValueOnce({
      ...{ error: null },
      data: {
        lengths: [
          { task: 't1', minutes: 15 },
          { task: 't2', minutes: 7 },
        ],
      },
    });
    const now = await guess([call, name], data);
    expect(now).toEqual({
      [call.id]: { title: 'Call the bank', minutes: 15 },
      [name.id]: { title: 'Anna', minutes: 0 },
    });
    expect(missing(now, [call, name])).toEqual([]);
    expect([...usable(now, [call, name])]).toEqual([[call.id, 15]]);
    const renamed = { ...call, title: 'Call the bank about the loan' };
    expect(missing(now, [renamed, name])).toEqual([renamed]);
    expect(usable(now, [renamed]).size).toBe(0);
  });
});

describe('the server', () => {
  const said = (text: string, stop_reason = 'end_turn') => {
    const sent: Record<string, any>[] = [];
    const client = new Anthropic({
      ...{ apiKey: 'test', maxRetries: 0 },
      fetch: async (_url, init) => {
        sent.push(JSON.parse(String(init?.body)));
        const content = [
          { type: 'thinking', thinking: '', signature: 's' },
          { type: 'text', text },
        ];
        const usage = { input_tokens: 1, output_tokens: 1 };
        return new Response(
          JSON.stringify({ ...{ id: 'm', type: 'message', role: 'assistant' }, content, stop_reason, usage }),
          { headers: { 'content-type': 'application/json' } },
        );
      },
    });
    return { client, sent };
  };
  const request: Ask = { kind: 'request', said: 'Keep Tuesday free', plan: 'the plan' };
  it('has Claude fill in the form that suits the question', async () => {
    const { client, sent } = said('{"keep_free":[]}');
    expect(await help(client, request)).toEqual({ keep_free: [] });
    await help(client, {
      kind: 'lengths',
      tasks: [{ task: 't1', title: 'Call', list: 'Home' }],
      examples: [],
    });
    const [a, b] = sent;
    expect(a!.messages[0].content.map((c: { text: string }) => c.text)).toEqual([
      '<plan>\nthe plan\n</plan>',
      'Keep Tuesday free',
    ]);
    const form = a!.output_config.format.schema;
    expect(form.required).toEqual(Object.keys(form.properties));
    expect(Object.keys(form.properties)).toContain('not_possible');
    expect(b!.output_config).toMatchObject({ effort: 'low', format: { schema: { required: ['lengths'] } } });
    expect(JSON.parse(b!.messages[0].content).tasks).toHaveLength(1);
  });
  it('says what went wrong', async () => {
    await expect(help(said('', 'refusal').client, request)).rejects.toMatchObject({ trouble: 'refused' });
    await expect(help(said('{"keep', 'max_tokens').client, request)).rejects.toMatchObject({
      trouble: 'failed',
    });
    await expect(help(said('not a form').client, request)).rejects.toMatchObject({ trouble: 'failed' });
  });
});
