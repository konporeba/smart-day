import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { allDayIso, dayKey, startDay } from '@/lib/dates';
import { build, db } from '@/lib/db';
import {
  checkDay,
  dayFor,
  type Found,
  givenTo,
  isUnnamed,
  meetingOf,
  readSteps,
  savingSteps,
  saveSteps,
  seen,
  type Source,
  sourceLine,
  stillOpen,
  tagsOf,
  unnamed,
} from '@/lib/next-steps';
import { undo } from '@/lib/store';
import type { Task } from '@/lib/types';
import { at, dataAt, home, meetings, MON, SAT, SUN, task, WED, work } from './desk';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@/lib/sync', async (real) => ({
  ...(await real<object>()),
  supabase: { functions: { invoke } },
}));
beforeEach(async () => {
  invoke.mockReset();
  await Promise.all(db.tables.map((t) => t.clear()));
});
const desk = async (...tasks: Task[]) => {
  await db.rows('tasks').bulkPut(tasks);
  const data = await dataAt(at(SUN, 12));
  data.prefs = { ...data.prefs, meetings: { me: 'Jo Miller', read: {} } };
  return data;
};
const source: Source = {
  ...{ id: 'm1', title: 'Shop floor', day: SAT, link: 'https://example.com/n/1' },
  notes: '### Next steps\n- (Austin) Send the floor plan\n- (Jo Miller) Choose the paint',
};
const step = (more: object) => ({
  ...{ who: null, title: 'Something', notes: null, checklist: [], topic: null, list: null, tags: [] },
  ...{ due: null, matters: true, same: null, ...more },
});
const says = (said: object) =>
  invoke.mockResolvedValueOnce({ data: { topics: [], steps: [], done: [], ...said }, error: null });
const sent = () => invoke.mock.calls[0]![1].body;
const stored = async () => (await db.rows('tasks').toArray()).filter((t) => !t.deleted_at);
const read = async (said: object, ...tasks: Task[]) => {
  const data = await desk(...tasks);
  says(said);
  return { data, found: await readSteps(source, data) };
};

describe('what is asked about a meeting', () => {
  it('brings topics with their open steps, and no list that is for meetings', async () => {
    const shop = task('🏬 New shop', work);
    const plan = task('Order the lamps', work, { parent_id: shop.id, waiting_for: 'Marta' });
    const { data } = await read({}, shop, plan, task('Stand-up', meetings), task('Paint the fence', home));
    expect(data.steps.get(shop.id)).toEqual({ closed: 0, total: 1 });
    expect(sent()).toMatchObject({
      ...{ kind: 'steps', me: 'Jo Miller', today: 'Sun 2026-12-27' },
      meeting: { title: 'Shop floor', day: 'Sat 2026-12-26' },
      lists: [
        { id: 'l1', name: 'Home' },
        { id: 'l2', name: 'Work tasks' },
      ],
    });
    expect(sent().topics.map((t: { title: string }) => t.title)).toEqual(['🏬 New shop', 'Paint the fence']);
    expect(sent().topics[0].steps).toEqual([{ task: 't2', title: 'Order the lamps', who: 'Marta' }]);
  });
  it('says what belongs in a list, when its owner wrote that down', async () => {
    const data = await desk();
    data.lists = [{ ...home, about: ' Everything private ' }, work];
    says({});
    await readSteps(source, data);
    expect(sent().lists).toEqual([
      { id: 'l1', name: 'Home', about: 'Everything private' },
      { id: 'l2', name: 'Work tasks' },
    ]);
  });
});

describe('what comes of the answer', () => {
  it('ticks the own steps and those that matter, and leaves out what is there already', async () => {
    const shop = task('New shop', work);
    const lamps = task('Order the lamps', work, { parent_id: shop.id });
    const { found } = await read(
      {
        steps: [
          step({ who: 'me', title: 'Choose the paint', topic: 't1' }),
          step({ who: 'jo miller', title: 'Call the painter', topic: 't2' }),
          step({ who: 'Austin', title: 'Send the floor plan', topic: 't1' }),
          step({ who: 'Ela', title: 'Bring coffee', matters: false }),
          step({ who: 'Marta', title: 'Order lamps', topic: 't1', same: 't2' }),
          step({ title: '  ' }),
        ],
      },
      shop,
      lamps,
    );
    expect(found.steps.map((s) => [s.title, s.do, s.who])).toEqual([
      ['Choose the paint', 'mine', ''],
      ['Call the painter', 'mine', ''],
      ['Send the floor plan', 'follow', 'Austin'],
      ['Bring coffee', 'skip', 'Ela'],
      ['Order lamps', 'skip', 'Marta'],
    ]);
    // A step of a topic is none itself: what was put under it goes beside it.
    expect(found.topics).toMatchObject([{ key: shop.id, title: 'New shop' }]);
    expect(found.steps[1]!.topic).toBe(shop.id);
    expect(found.steps[4]!.same).toMatchObject({ id: lamps.id });
  });
  it('points to a task that sounds alike, and still ticks the step', async () => {
    const paint = task('Choose the paint', home);
    const { found } = await read({ steps: [step({ who: 'me', title: 'Choose paint' })] }, paint);
    expect(found.steps[0]).toMatchObject({ do: 'mine', like: { id: paint.id } });
  });
  it('drops ids that are not there', async () => {
    const { found } = await read({
      topics: [{ id: 'n1', title: 'New shop', list: 'l9' }],
      steps: [
        step({ who: 'me', title: 'One', topic: 'n1', tags: ['g4'], due: 'soon' }),
        step({ who: 'me', title: 'Two', topic: 'n7', list: 'l1', same: 't8' }),
      ],
      done: [{ task: 't5', why: 'x' }],
    });
    expect(found.topics).toEqual([{ key: 'n1', title: 'New shop', list: null, tags: null }]);
    expect(found.steps[0]).toMatchObject({ topic: 'n1', tags: [], day: null });
    expect(found.steps[1]).toMatchObject({ topic: null, list: home.id, do: 'mine' });
    expect(found.done).toEqual([]);
  });
  it('never takes a topic for finished while a step of it is open', async () => {
    const shop = task('New shop', work);
    const lamps = task('Order the lamps', work, { parent_id: shop.id });
    const { found } = await read(
      { done: ['t1', 't2', 't2'].map((task) => ({ task, why: 'Done' })) },
      shop,
      lamps,
    );
    expect(found.done).toMatchObject([{ task: { id: lamps.id }, on: false }]);
  });
});

describe('a day to check', () => {
  it('is three workdays after the meeting, and never one that is over', async () => {
    const data = await desk();
    expect(checkDay({ day: SAT }, data)).toBe(WED);
    expect(checkDay({ day: '2026-12-01' }, data)).toBe(SUN);
    expect(dayFor('follow', null, source, data)).toBe(WED);
    expect(dayFor('follow', MON, source, data)).toBe(MON);
    expect(dayFor('mine', null, source, data)).toBeNull();
  });
});

describe('people without a name', () => {
  it('are told apart from those with one', () => {
    expect(['Speaker 1', 'speaker 12', 'Mówca 2', 'Unknown'].every(isUnnamed)).toBe(true);
    expect(['Austin', 'Speakerman', 'Jo Speaker'].some(isUnnamed)).toBe(false);
  });
  it('become who the owner says, or the owner', async () => {
    const { found } = await read({ steps: [step({ who: 'Speaker 1', title: 'Ask the printer' })] });
    expect(unnamed(found.steps)).toEqual(['Speaker 1']);
    expect(givenTo(found.steps[0]!, 'Marta')).toMatchObject({ do: 'follow', who: 'Marta' });
    expect(givenTo(found.steps[0]!, '')).toMatchObject({ do: 'mine', who: '' });
    expect(givenTo({ ...found.steps[0]!, do: 'skip' }, 'Marta').do).toBe('skip');
  });
});

describe('saving', () => {
  const tag = build('tags', { name: 'shop' });
  const said = {
    topics: [{ id: 'n1', title: '🏬 New shop', list: 'l2' }],
    steps: [
      step({ who: 'me', title: 'Choose the paint', topic: 'n1', checklist: ['Walls', 'Doors'], due: MON }),
      step({ who: 'Austin', title: 'Send the floor plan', topic: 'n1', notes: 'The one with the stairs.' }),
      step({ who: 'me', title: 'Buy a ladder', list: 'l1' }),
      step({ who: 'Ela', title: 'Bring coffee', matters: false }),
    ],
  };
  it('makes one topic without a date, with every step under it, and one undo takes all back', async () => {
    const { data, found } = await read(said);
    found.steps.forEach((s) => s.topic && (s.tags = [tag.id]));
    await saveSteps(found, data);
    const all = await stored();
    expect(all).toHaveLength(4);
    const by = (title: string) => all.find((t) => t.title === title)!;
    const topic = by('🏬 New shop');
    expect(topic).toMatchObject({ list_id: work.id, start_at: null, parent_id: null, tag_ids: [tag.id] });
    const own = by('Choose the paint');
    expect(own).toMatchObject({ parent_id: topic.id, list_id: work.id, kind: 'checklist' });
    expect(own.waiting_for).toBeFalsy();
    expect(own.items.map((i) => i.title)).toEqual(['Walls', 'Doors']);
    expect(startDay(own)).toBe(MON);
    const other = by('Send the floor plan');
    expect(other).toMatchObject({ parent_id: topic.id, waiting_for: 'Austin', all_day: true });
    expect(startDay(other)).toBe(WED);
    expect(other.content).toBe(
      'The one with the stairs.\n\nFrom [Shop floor](https://example.com/n/1), 26 Dec',
    );
    expect(other.sort_order).toBeGreaterThan(own.sort_order);
    expect(by('Buy a ladder')).toMatchObject({ parent_id: null, list_id: home.id, start_at: null });
    await undo();
    expect(await stored()).toEqual([]);
  });
  it('puts new steps after the ones a topic has, in its list, and closes what is finished', async () => {
    const shop = task('New shop', home);
    const lamps = task('Order the lamps', home, { parent_id: shop.id, sort_order: 5000 });
    const { data, found } = await read(
      {
        steps: [step({ who: 'Austin', title: 'Send the floor plan', topic: 't1' })],
        done: [{ task: 't2', why: 'They came' }],
      },
      shop,
      lamps,
    );
    expect(await savingSteps(found, data)).toHaveLength(1);
    found.done[0]!.on = true;
    await saveSteps(found, data);
    const all = await stored();
    expect(all).toHaveLength(3);
    const plan = all.find((t) => t.title === 'Send the floor plan')!;
    expect(plan).toMatchObject({ parent_id: shop.id, list_id: home.id });
    expect(plan.sort_order).toBeGreaterThan(5000);
    const closed = all.find((t) => t.id === lamps.id)!;
    expect([closed.status, dayKey(new Date(closed.completed_at!))]).toEqual([2, dayKey(new Date())]);
    expect(all.find((t) => t.id === shop.id)!.status).toBe(0);
    await undo();
    expect((await db.rows('tasks').get(lamps.id))!.status).toBe(0);
  });
  it('gives a new topic the tags Claude chose for it, else those its steps have', async () => {
    const [shop, paint, floor, more] = ['shop', 'paint', 'floor', 'more'].map((name) =>
      build('tags', { name }),
    );
    const { data, found } = await read(said);
    const topic = found.topics[0]!;
    const [first, second, ...rest] = found.steps;
    first!.tags = [paint!.id, shop!.id];
    second!.tags = [floor!.id, shop!.id, more!.id];
    rest.forEach((s) => (s.tags = [more!.id]));
    // What most steps have comes first; steps elsewhere say nothing about it.
    expect(tagsOf(topic, found.steps)).toEqual([shop!.id, paint!.id, floor!.id]);
    expect(tagsOf(topic, [{ ...first!, do: 'skip' }, second!])).toEqual(second!.tags);
    expect(tagsOf({ ...topic, tags: [more!.id] }, found.steps)).toEqual([more!.id]);
    // Taken off by the owner, they stay off.
    expect(tagsOf({ ...topic, tags: [] }, found.steps)).toEqual([]);
    await saveSteps(found, data);
    const saved = (await stored()).find((t) => t.title === topic.title)!;
    expect(saved.tag_ids).toEqual([shop!.id, paint!.id, floor!.id]);
  });
  it('takes tags only from those there are', async () => {
    const data = await desk();
    data.tags = ['shop', 'paint'].map((name) => build('tags', { name }));
    says({
      topics: [{ id: 'n1', title: 'New shop', list: null, tags: ['g2', 'g2', 'g9'] }],
      steps: [step({ who: 'me', title: 'Choose the paint', topic: 'n1', tags: ['g1', 'x'] })],
    });
    const found = await readSteps(source, data);
    expect(found.topics[0]!.tags).toEqual([data.tags[1]!.id]);
    expect(found.steps[0]!.tags).toEqual([data.tags[0]!.id]);
  });
  it('makes a new topic when the old one was closed meanwhile', async () => {
    const shop = task('New shop', work);
    const { data, found } = await read(
      { steps: [step({ who: 'me', title: 'Choose the paint', topic: 't1' })] },
      shop,
    );
    await db.rows('tasks').update(shop.id, { status: 2 });
    await saveSteps(found, data);
    const paint = (await stored()).find((t) => t.title === 'Choose the paint')!;
    expect(paint.parent_id).not.toBe(shop.id);
    expect((await db.rows('tasks').get(paint.parent_id!))!).toMatchObject({ title: 'New shop', status: 0 });
  });
  it('writes nothing for skipped steps, and none for someone without a name', async () => {
    const { data, found } = await read(said);
    const none: Found = {
      ...found,
      steps: found.steps.map((s, i) => (i ? { ...s, do: 'skip' } : { ...s, do: 'follow', who: ' ' })),
    };
    expect(await savingSteps(none, data)).toEqual([]);
  });
});

describe('what is still open', () => {
  const from = { content: `Two sizes.\n\n${sourceLine(source, SUN)}` };
  it('knows the meeting a task came from, whatever was written around it', () => {
    const bare = { title: 'Plan [B]', day: SAT };
    expect(meetingOf(from)).toBe('Shop floor');
    expect(meetingOf({ content: `${from.content}\n\nCalled them twice` })).toBe('Shop floor');
    expect(meetingOf({ content: sourceLine({ id: 'p', notes: '', ...bare }, SUN) })).toBe('Plan [B]');
    expect(meetingOf({ content: sourceLine({ ...source, ...bare }, SUN) })).toBe('Plan B');
    expect(meetingOf({ content: 'From “home”' })).toBeNull();
    expect(meetingOf({ content: 'Bring it back. From “Shop floor”, 1 May' })).toBeNull();
  });
  it('shows a topic with all its open steps, what is due first on top, and the rest at the end', async () => {
    const topic = task('Shop floor plan', work);
    const other = task('Garden', home);
    const under = (title: string, more: Partial<Task> = {}) =>
      task(title, work, { parent_id: topic.id, ...more });
    const data = await desk(
      ...[topic, other, task('Weed the beds', home, { parent_id: other.id })],
      ...[under('Later', { ...from, start_at: allDayIso(WED) }), under('No day', from)],
      // It was added by hand, and belongs to the topic all the same.
      ...[under('By hand', { start_at: allDayIso(MON) }), under('Closed', { ...from, status: 2 })],
      ...[task('On its own', home, from), task('Elsewhere', home)],
    );
    expect(stillOpen(data).map((g) => [g.topic?.title, g.steps.map((t) => t.title)])).toEqual([
      ['Shop floor plan', ['By hand', 'Later', 'No day']],
      [undefined, ['On its own']],
    ]);
  });
});
it('remembers the meetings that were gone through', () => {
  const was = { me: 'Jo', read: { a: MON, b: MON } };
  expect(seen(was, 'a', WED)).toEqual({ me: 'Jo', read: { b: MON, a: WED } });
  expect(seen(undefined, 'a', WED)).toEqual({ me: '', read: { a: WED } });
  const many = { me: '', read: Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`m${i}`, MON])) };
  const read = Object.keys(seen(many, 'x', WED).read);
  expect([read.length, read[0], read.at(-1)]).toEqual([300, 'm1', 'x']);
});
