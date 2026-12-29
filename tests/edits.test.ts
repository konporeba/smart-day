import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Data } from '@/data';
import { allDayIso } from '@/lib/dates';
import { build, db } from '@/lib/db';
import { reminderFrom, reminderWords } from '@/lib/edits';
import { joinNotes } from '@/lib/keywords';
import { lookUp } from '@/lib/lookups';
import { applyOffers, offerName, snags } from '@/lib/offers';
import { undo } from '@/lib/store';
import type { Task } from '@/lib/types';
import { at, dataAt, home, MON, on, SAT, SUN, task, timed, TUE, work } from './desk';

const NOON = at(SUN, 12);
const [errand, flat] = [build('tags', { name: 'errand' }), build('tags', { name: '🏠 Flat' })];
const item = (title: string, done = false) => ({ id: `i-${title}`, title, done });
const store = async (...tasks: Task[]) => {
  await db.rows('tags').bulkPut([errand, flat]);
  await db.rows('tasks').bulkPut(tasks);
  return dataAt(NOON);
};
beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});
const call = (name: string, input: object, data: Data, tasks: Task[]) =>
  lookUp(
    { type: 'tool_use', id: 'c', name, input } as never,
    data,
    tasks.map((t) => t.id),
  );
/** Suggests these for the tasks t1, t2 and so on. */
const suggest = (data: Data, tasks: Task[], ...changes: object[]) =>
  call('suggest_changes', { changes }, data, tasks);
const refused = async (data: Data, tasks: Task[], ...changes: object[]) =>
  (JSON.parse((await suggest(data, tasks, ...changes)).result).refused as { why: string }[])[0]!.why;
const now = async (t: { id: string }) => (await db.rows('tasks').get(t.id))!;
/** Suggests and approves. */
const apply = async (tasks: Task[], ...changes: object[]) => {
  const data = await store(...tasks);
  const { suggestion, result } = await suggest(data, tasks, ...changes);
  expect(JSON.parse(result).refused).toBeUndefined();
  await applyOffers(suggestion!.offers, data);
  return suggestion!.offers;
};
const edit = (more: object, id = 't1') => ({ kind: 'edit', task: id, ...more });

describe('changing the tags of a task', () => {
  it('adds and removes only those named, whatever the case, the sign or the emoji', async () => {
    const other = build('tags', { name: 'later' });
    const a = task('A', home, { tag_ids: [errand.id, other.id] });
    await db.rows('tags').put(other);
    await apply([a], edit({ add_tags: ['#flat'], remove_tags: ['Errand'] }));
    expect((await now(a)).tag_ids).toEqual([other.id, flat.id]);
    await undo();
    expect((await now(a)).tag_ids).toEqual([errand.id, other.id]);
  });
  it('touches nothing else, so that a change from another device stays', async () => {
    const a = task('A', home, { priority: 3 });
    await apply([a], edit({ add_tags: ['errand'] }));
    expect(await db.outbox.toArray()).toMatchObject([{ id: a.id, patch: { tag_ids: [errand.id] } }]);
    expect(Object.keys((await db.outbox.toArray())[0]!.patch)).toEqual(['tag_ids']);
  });
  it('knows no tag that is not there, and says when nothing would change', async () => {
    const a = task('A', home, { tag_ids: [errand.id] });
    const data = await store(a);
    expect(await refused(data, [a], edit({ add_tags: ['garden'] }))).toContain('no tag called garden');
    expect(await refused(data, [a], edit({ add_tags: ['errand'] }))).toContain('like that already');
    expect(await refused(data, [a], edit({}))).toContain('Say what to change');
  });
});

describe('changing the words of a task', () => {
  it('writes a title and a description anew, and keeps its key words for the search', async () => {
    const a = task('Tap', home, { content: 'Old\n\n---\n🔎 plumber, water' });
    const [o] = await apply([a], edit({ title: ' Fix the\ntap ', notes: 'New' }));
    expect(await now(a)).toMatchObject({
      title: 'Fix the tap',
      content: joinNotes('New', ['plumber', 'water']),
    });
    expect(offerName(o!, await dataAt(NOON))).toBe(
      'Change “Fix the tap”: the title “Fix the tap”; a new description',
    );
    await undo();
    expect(await now(a)).toMatchObject({ title: 'Tap', content: a.content });
  });
  it('adds below what is there', async () => {
    const [a, b] = [task('A', home, { content: 'One\n\n---\n🔎 x' }), task('B', home)];
    await apply([a, b], edit({ add_to_notes: 'Two' }), edit({ add_to_notes: 'Two' }, 't2'));
    expect((await now(a)).content).toBe(joinNotes('One\n\nTwo', ['x']));
    expect((await now(b)).content).toBe('Two');
  });
  it('warns when links or numbers would go, or when the description has changed since', async () => {
    const a = task('A', home, { content: 'Order 4711, https://shop.pl/a' });
    const data = await store(a);
    const of = async (notes: string) => (await suggest(data, [a], edit({ notes }))).suggestion!.offers[0]!;
    expect(snags(await of('Order 4711 at https://shop.pl/a'), data)).toEqual([]);
    expect(snags(await of('An order'), data)).toEqual(['Links or numbers of the old description are gone']);
    const late = await store({ ...a, content: 'Something else' });
    expect(snags(await of('An order'), late)).toEqual(['The description has changed since']);
  });
  it('does not write over a description that Claude has read only in part', async () => {
    const a = task('A', home, { content: 'x'.repeat(5000) });
    const data = await store(a);
    expect(await refused(data, [a], edit({ notes: 'Short' }))).toContain('too long');
    const read = JSON.parse((await call('read_tasks', { ids: ['t1'] }, data, [a])).result).tasks[0];
    expect(read).toMatchObject({ notes_cut: true });
    expect((await suggest(data, [a], edit({ add_to_notes: 'More' }))).suggestion).toBeDefined();
  });
});

describe('changing a checklist', () => {
  it('adds, ticks, renames and removes, and counts how far along it is', async () => {
    const a = task('Shop', home, { kind: 'checklist', items: [item('Milk'), item('Bread'), item('Eggs')] });
    await apply(
      [a],
      edit({
        add_items: ['Butter', 'milk'],
        change_items: [
          { item: 'milk', done: true },
          { item: 'Bread', title: 'Rye bread' },
          { item: 'Eggs', remove: true },
        ],
      }),
    );
    const t = await now(a);
    expect(t.items.map((i) => [i.title, i.done])).toEqual([
      ['Milk', true],
      ['Rye bread', false],
      ['Butter', false],
    ]);
    expect(t).toMatchObject({ kind: 'checklist', progress: 33 });
    expect(t.items[0]!.id).toBe('i-Milk');
  });
  it('makes one where there is none, and says what is there when an item is not', async () => {
    const [a, b] = [task('A', home), task('B', home, { items: [item('Milk')] })];
    await apply([a], edit({ add_items: ['One'] }));
    expect(await now(a)).toMatchObject({ kind: 'checklist', items: [{ title: 'One', done: false }] });
    const data = await store(b);
    expect(await refused(data, [b], edit({ change_items: [{ item: 'Tea', done: true }] }))).toContain('Milk');
  });
});

describe('changing subtasks', () => {
  it('adds new ones to the list of their task, below those there', async () => {
    const a = task('Trip', work, { section_id: 's' });
    const kid = task('Old', work, { parent_id: a.id, sort_order: 5000 });
    await apply([a, kid], edit({ add_subtasks: ['Book', 'Pack'] }));
    const kids = (await db.rows('tasks').where('parent_id').equals(a.id).sortBy('sort_order')).slice(1);
    expect(kids.map((k) => [k.title, k.list_id, k.section_id])).toEqual([
      ['Book', work.id, 's'],
      ['Pack', work.id, 's'],
    ]);
    await undo();
    const left = await db.rows('tasks').where('parent_id').equals(a.id).toArray();
    expect(left.filter((k) => !k.deleted_at).map((k) => k.title)).toEqual(['Old']);
  });
  it('puts a task under another one and takes it out again', async () => {
    const [a, b] = [task('A', home), task('B', work)];
    await apply([a, b], edit({ parent: 't2' }));
    expect(await now(a)).toMatchObject({ parent_id: b.id, list_id: work.id });
    await apply([await now(a), b], edit({ parent: 'none' }));
    expect(await now(a)).toMatchObject({ parent_id: null, list_id: work.id });
  });
  it('never puts a task inside itself, not even in two steps', async () => {
    const [a, b] = [task('A', home), task('B', home)];
    const data = await store(a, b);
    expect(await refused(data, [a, b], edit({ parent: 't1' }))).toContain('inside itself');
    const both = [edit({ parent: 't2' }), edit({ parent: 't1' }, 't2')];
    expect(await refused(data, [a, b], ...both)).toContain('inside itself');
  });
  it('goes five levels deep', async () => {
    const all: Task[] = [];
    for (let i = 0; i < 5; i += 1) all.push(task(`L${i}`, home, { parent_id: all.at(-1)?.id ?? null }));
    const x = task('X', home);
    const data = await store(...all, x);
    expect(await refused(data, [x, ...all], edit({ parent: 't6' }))).toContain('five levels');
    expect(await refused(data, all, edit({ add_subtasks: ['Y'] }, 't5'))).toContain('five levels');
    expect((await suggest(data, all, edit({ add_subtasks: ['Y'] }, 't4'))).suggestion).toBeDefined();
  });
});

describe('changing reminders', () => {
  it('reads what it writes', () => {
    for (const [words, allDay, minutes] of [
      ['0m', false, 0],
      ['15m', false, -15],
      ['2h', false, -120],
      ['1d', false, -1440],
      ['+10m', false, 10],
      ['09:00', true, 540],
      ['1d 18:00', true, -360],
    ] as const)
      expect(reminderFrom(words, allDay), words).toBe(minutes);
    for (const [trigger, allDay, words] of [
      ['PT0S', false, '0m'],
      ['-PT90M', false, '90m'],
      ['-P1DT0H0M0S', false, '1d'],
      ['P0DT9H0M0S', true, '09:00'],
      ['-P0DT6H0M0S', true, '1d 18:00'],
    ] as const)
      expect(reminderWords(trigger, allDay), trigger).toBe(words);
    expect([reminderFrom('09:00', false), reminderFrom('15m', true), reminderFrom('soon', false)]).toEqual([
      null,
      null,
      null,
    ]);
  });
  it('replaces them, but keeps one that was snoozed', async () => {
    const a = { ...timed('Call', home, MON, 18, 30), reminders: ['PT0S', 'SNOOZE:P0DT0H15M0S'] };
    await apply([a], edit({ reminders: ['0m', '1h'] }));
    expect((await now(a)).reminders).toEqual(['PT0S', '-P0DT1H0M0S', 'SNOOZE:P0DT0H15M0S']);
    await apply([a], edit({ reminders: [] }));
    expect((await now(a)).reminders).toEqual(['SNOOZE:P0DT0H15M0S']);
  });
  it('goes by the time the task gets in the same suggestion, in whichever order', async () => {
    const a = on('Call', home, SAT);
    const move = { kind: 'move', task: 't1', day: MON, start: '18:00' };
    await apply([a], edit({ reminders: ['30m'] }), move);
    expect(await now(a)).toMatchObject({ all_day: false, reminders: ['-P0DT0H30M0S'] });
    const data = await store(a);
    expect(await refused(data, [a], edit({ reminders: ['30m'] }))).toContain('no time of day');
    // Without the move, a reminder for a time of day has nothing to go by.
    const { suggestion } = await suggest(data, [a], edit({ reminders: ['30m'], add_tags: ['errand'] }), move);
    await applyOffers(suggestion!.offers.slice(0, 1), data);
    expect(await now(a)).toMatchObject({ reminders: [], tag_ids: [errand.id] });
  });
  it('needs a date', async () => {
    const a = task('A', home);
    expect(await refused(await store(a), [a], edit({ reminders: ['09:00'] }))).toContain('with a date');
  });
});

describe('changing repeats', () => {
  const rule = async (day: string, repeat: string, more: Partial<Task> = {}) => {
    const a = on('Water', home, day, more);
    const [o] = await apply([a], edit({ repeat }));
    return {
      t: await now(a),
      name: offerName(o!, await dataAt(NOON))
        .split('; ')[0]!
        .split(': ')[1],
    };
  };
  it('takes the usual rules, in the form the app writes them', async () => {
    const weekly = await rule(MON, 'RRULE:FREQ=WEEKLY;BYDAY=MO,TH;UNTIL=20270131T000000Z');
    expect(weekly.t.repeat_rule).toBe('FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TH;UNTIL=20270131');
    expect(weekly.name).toBe('repeats Every week on Mon, Thu, until 31 Jan 2027');
    const last = await rule('2026-12-31', 'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1');
    expect(last.t.repeat_rule).toBe('FREQ=MONTHLY;INTERVAL=1;TT_WORKDAY=-1');
    expect((await rule(MON, 'FREQ=DAILY;COUNT=5')).t.repeat_rule).toBe('FREQ=DAILY;INTERVAL=1;COUNT=5');
  });
  it('stops, and counts from the day it is done', async () => {
    const a = on('Water', home, MON, { repeat_rule: 'FREQ=DAILY;INTERVAL=2' });
    await apply([a], edit({ repeat_from: 'done' }));
    expect(await now(a)).toMatchObject({ repeat_rule: a.repeat_rule, repeat_from: 'completion' });
    await apply([a], edit({ repeat: 'none' }));
    expect(await now(a)).toMatchObject({ repeat_rule: null, start_at: allDayIso(MON) });
  });
  it('leaves out the days that were done or deleted on their own', async () => {
    const { t } = await rule(MON, 'FREQ=WEEKLY;BYDAY=MO,TU,WE', {
      repeat_rule: 'FREQ=DAILY;TT_EXCEPT=20261229',
    });
    expect(t.repeat_rule).toContain('TT_EXCEPT=20261229');
  });
  it('refuses what makes no sense, and says what would', async () => {
    const [a, b] = [on('A', home, TUE), task('B', home)];
    const data = await store(a, b);
    const why = (repeat: string, id = 't1') => refused(data, [a, b], edit({ repeat }, id));
    expect(await why('FREQ=WEEKLY;BYDAY=FR')).toContain('Move the task to 2027-01-01');
    expect(await why('FREQ=DAILY', 't2')).toContain('with a date');
    expect(await why('every day')).toContain('FREQ=WEEKLY;BYDAY=MO');
    expect(await why('FREQ=HOURLY')).toContain('not FREQ=HOURLY');
    expect(await why('FREQ=WEEKLY;BYDAY=2TU')).toContain('numbered weekday');
    expect(await why('FREQ=DAILY;UNTIL=20261201')).toContain('no date after');
    expect(await why('FREQ=DAILY;COUNT=1')).toContain('no date after');
  });
  it('takes a rule together with the move to its first day', async () => {
    const a = on('A', home, TUE);
    await apply([a], edit({ repeat: 'FREQ=WEEKLY;BYDAY=FR' }), {
      kind: 'move',
      task: 't1',
      day: '2027-01-01',
    });
    expect(await now(a)).toMatchObject({
      start_at: allDayIso('2027-01-01'),
      repeat_rule: 'FREQ=WEEKLY;INTERVAL=1;BYDAY=FR',
    });
  });
});

describe('a new task with details', () => {
  it('comes with its tags, checklist, reminders, repeat and subtasks, and goes with one undo', async () => {
    const [o] = await apply([], {
      ...{ kind: 'add', title: 'Water the plants', day: MON, start: '18:00', list: 'Home' },
      ...{ add_tags: ['flat'], add_items: ['Balcony', 'Kitchen'], reminders: ['10m'] },
      ...{ repeat: 'FREQ=WEEKLY;BYDAY=MO', add_subtasks: ['Buy soil'], notes: 'A little.' },
    });
    const t = await now({ id: o!.task });
    expect(t).toMatchObject({
      ...{ title: 'Water the plants', content: 'A little.', list_id: home.id, tag_ids: [flat.id] },
      ...{ kind: 'checklist', reminders: ['-P0DT0H10M0S'], repeat_rule: 'FREQ=WEEKLY;INTERVAL=1;BYDAY=MO' },
    });
    expect(t.items.map((i) => i.title)).toEqual(['Balcony', 'Kitchen']);
    const kids = () => db.rows('tasks').where('parent_id').equals(t.id).toArray();
    expect((await kids()).map((k) => [k.title, k.list_id])).toEqual([['Buy soil', home.id]]);
    await undo();
    expect((await db.rows('tasks').toArray()).every((x) => x.deleted_at)).toBe(true);
  });
  it('can go under another task, with a date of its own', async () => {
    const a = task('Report', work, { section_id: 's' });
    const [o] = await apply([a], { kind: 'add', title: 'Draft', day: MON, parent: 't1' });
    expect(await now({ id: o!.task })).toMatchObject({
      ...{ parent_id: a.id, list_id: work.id, section_id: 's', start_at: allDayIso(MON) },
    });
  });
});

it('says when a suggestion holds more than fits, in place of dropping the rest', async () => {
  const all = Array.from({ length: 22 }, (_, i) => task(`T${i}`, home));
  const { suggestion, result } = await suggest(
    await store(...all),
    all,
    ...all.map((_, i) => edit({ add_tags: ['errand'] }, `t${i + 1}`)),
  );
  expect(suggestion!.offers).toHaveLength(20);
  expect(JSON.parse(result).refused.map((r: { change: number }) => r.change)).toEqual([21, 22]);
});
it('gives Claude the reminders and the rule in the words it writes them in', async () => {
  const a = on('A', home, MON, {
    ...{ reminders: ['P0DT9H0M0S'], repeat_rule: 'FREQ=DAILY;TT_EXCEPT=20261229' },
    content: 'Text\n\n---\n🔎 one, two',
  });
  const { result } = await call('read_tasks', { ids: ['t1'] }, await store(a), [a]);
  expect(JSON.parse(result).tasks[0]).toMatchObject({
    ...{ notes: 'Text', search_words: 'one, two', reminders: ['09:00'], repeat_rule: 'FREQ=DAILY' },
  });
});

describe('tasks that wait for someone', () => {
  const plan = () => on('Send the floor plan', work, TUE, { waiting_for: 'Austin' });
  it('are found by who has them, and say how far a topic is', async () => {
    const shop = task('New shop', work);
    const kids = [plan(), task('Choose the paint', work)].map((t) => ({ ...t, parent_id: shop.id }));
    const tasks = [shop, ...kids];
    const data = await store(...tasks);
    const find = async (input: object) => call('find_tasks', input, data, tasks);
    const [found] = JSON.parse((await find({ waiting: true })).result).tasks;
    expect(found).toMatchObject({ id: 't2', waiting_for: 'Austin', when: 'Tue 2026-12-29', part_of: 't1' });
    expect(JSON.parse((await find({ person: 'aust' })).result).total).toBe(1);
    expect(JSON.parse((await find({ waiting: false })).result).total).toBe(2);
    expect(JSON.parse((await find({ text: 'new shop' })).result).tasks[0].steps).toBe('0 of 2 closed');
    expect(await find({ person: 'Ela' })).toMatchObject({
      failed: true,
      result: expect.stringContaining('Austin'),
    });
  });
  it('get a day to check when they had none, and go back to their owner', async () => {
    const [paint, own] = [task('Choose the paint', work), plan()];
    const [offer] = await apply(
      [paint, own],
      edit({ waiting_for: 'Marta' }),
      edit({ waiting_for: 'none' }, 't2'),
    );
    // Three workdays after Sunday the 27th.
    expect(await now(paint)).toMatchObject({ waiting_for: 'Marta', start_at: allDayIso('2026-12-30') });
    expect(await now(own)).toMatchObject({ waiting_for: null, start_at: allDayIso(TUE) });
    const desk = await dataAt(NOON);
    expect(offerName(offer!, desk)).toBe('Change “Choose the paint”: waiting for Marta');
    await undo();
    expect((await now(own)).waiting_for).toBe('Austin');
  });
  it('keep a day they were given meanwhile, and can be new', async () => {
    const paint = task('Choose the paint', work);
    const data = await store(paint);
    const { suggestion } = await suggest(data, [paint], edit({ waiting_for: 'Marta' }), {
      ...{ kind: 'add', title: 'Order the lamps', list: 'Work tasks', waiting_for: 'Ela', day: MON },
    });
    await db.rows('tasks').update(paint.id, { start_at: allDayIso(TUE), due_at: allDayIso(TUE) });
    await applyOffers(suggestion!.offers, await dataAt(NOON));
    expect(await now(paint)).toMatchObject({ waiting_for: 'Marta', start_at: allDayIso(TUE) });
    const lamps = (await db.rows('tasks').toArray()).find((t) => t.title === 'Order the lamps');
    expect(lamps).toMatchObject({ waiting_for: 'Ela', start_at: allDayIso(MON) });
  });
  it('are named when a topic would close over them', async () => {
    const shop = task('New shop', work);
    const kid = { ...plan(), parent_id: shop.id };
    const data = await store(shop, kid);
    const { suggestion, result } = await suggest(data, [shop, kid], { kind: 'complete', task: 't1' });
    expect(snags(suggestion!.offers[0]!, data)).toEqual(['A step under it is still open']);
    expect(JSON.parse(result).shown.also).toEqual(['Mark “New shop” as done: 1 open step closes with it']);
    const both = await suggest(
      data,
      [shop, kid],
      ...['t1', 't2'].map((t) => ({ kind: 'complete', task: t })),
    );
    expect(JSON.parse(both.result).shown.also).toBeUndefined();
  });
  it('leave alone what is like that already', async () => {
    const own = plan();
    const data = await store(own);
    expect(await refused(data, [own], edit({ waiting_for: 'austin' }))).toBe(
      'The task is like that already.',
    );
  });
});
