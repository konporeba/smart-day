import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { build, db } from '@/lib/db';
import { addStep, bettering, improve, shelvesOf, smaller, timesFor } from '@/lib/assistant';
import { holdNotes, isVague, openOf, pastOf, polish, polishing, sameAsBefore, SETTLE } from '@/lib/filing';
import { joinNotes, ownNotes, shownNotes, splitNotes } from '@/lib/keywords';
import { addNew } from '@/lib/new-task';
import { readNotes, writeNotes } from '@/lib/richtext';
import { redo, undo, undoStep, update } from '@/lib/store';
import { applyTidy, oldTasks, tidy } from '@/lib/tidying';
import type { Task } from '@/lib/types';
import { matchesRule } from '@/lib/views';
import { at, dataAt, home, MON, on, SUN, task, work } from './desk';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@/lib/sync', async (real) => ({
  ...(await real<object>()),
  supabase: { functions: { invoke } },
}));
const kept = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => kept.get(k) ?? null,
  setItem: (k: string, v: string) => kept.set(k, v),
  removeItem: (k: string) => kept.delete(k),
});
const errand = build('tags', { name: '🛒 errand' });
const ideas = build('lists', { name: 'Ideas', kind: 'note' });
beforeEach(async () => {
  invoke.mockReset();
  kept.clear();
  await Promise.all(db.tables.map((t) => t.clear()));
});
const NOON = at(SUN, 12);
const desk = async (...tasks: Task[]) => {
  await db.rows('tasks').bulkPut(tasks);
  const data = await dataAt(NOON, { focus: 0 });
  data.lists = [ideas, ...data.lists];
  data.tags = [errand];
  data.look.tags.set(errand.id, errand);
  return data;
};
const says = (data: unknown) => invoke.mockResolvedValueOnce({ data, error: null });
const sent = (i = 0) => invoke.mock.calls[i]![1].body;
const now = async (t: Task) => (await db.rows('tasks').get(t.id))!;
const added = (title: string, days: number) => ({
  created_at: new Date(NOON - days * 86_400_000).toISOString(),
});

const both = (t: Task) => [{ id: t.id, list: true, tags: true }];
describe('a new task', () => {
  it('goes to its list with its tags, and one undo takes that back', async () => {
    const milk = task('Kup mleko', null);
    const data = await desk(milk, task('Buy bread', home, { tag_ids: [errand.id] }));
    says({ tasks: [{ task: 't1', list: 'l1', tags: ['g1', 'g9'], vague: false }] });
    const put = await polish(both(milk), data);
    expect(put?.tasks[0]).toMatchObject({ list_id: home.id, tag_ids: [errand.id] });
    expect(await now(milk)).toMatchObject({ list_id: home.id, tag_ids: [errand.id] });
    // Notes have a list of their own, which is not offered.
    expect(sent()).toMatchObject({
      kind: 'file',
      lists: [{ id: 'l1', name: 'Home' }, { id: 'l2' }, { id: 'l3' }],
      tags: [{ id: 'g1', name: 'errand' }],
      past: [{ title: 'Buy bread', list: 'l1', tags: ['g1'] }],
      tasks: [{ task: 't1', title: 'Kup mleko' }],
    });
    // Also when something else was written since.
    await update('tasks', milk.id, { content: 'Two bottles' });
    await undoStep(put!.step);
    expect(await now(milk)).toMatchObject({ list_id: null, tag_ids: [], content: 'Two bottles' });
  });
  it('stays in the Inbox when Claude is not sure, names a list that is not there, or does not answer', async () => {
    const some = [task('Kowalski', null), task('Rzecz', null)] as const;
    const data = await desk(...some);
    says({
      tasks: [
        { task: 't1', list: null, tags: [], vague: true },
        { task: 't2', list: 'l9', tags: [], vague: false },
      ],
    });
    expect(await polish([...both(some[0]), ...both(some[1])], data)).toBeNull();
    expect((await now(some[1])).list_id).toBeNull();
    // It remembers which title said too little, until that title is another one.
    const ones = JSON.parse(kept.get('sd-vague')!);
    expect(ones).toEqual({ [some[0].id]: 'Kowalski' });
    expect(isVague(some[0], ones)).toBe(true);
    expect(isVague({ ...some[0], title: 'Call Kowalski' }, ones)).toBe(false);
    expect(isVague({ ...some[0], content: 'About the car' }, ones)).toBe(false);
    invoke.mockResolvedValueOnce({ data: null, error: new Error('offline') });
    expect(await polish(both(some[0]), data)).toBeNull();
  });
  it('is not moved when it was changed or closed in the meantime, and never when that is switched off', async () => {
    const [a, b] = [task('Mleko i chleb', null), task('Report', null)];
    const data = await desk(a, b);
    invoke.mockImplementationOnce(async () => {
      await update('tasks', a.id, { list_id: work.id });
      await update('tasks', b.id, { status: 2 });
      const to = { list: 'l1', tags: [], vague: false };
      return {
        data: {
          tasks: [
            { task: 't1', ...to },
            { task: 't2', ...to },
          ],
        },
        error: null,
      };
    });
    expect(await polish([...both(a), ...both(b)], data)).toBeNull();
    expect((await now(a)).list_id).toBe(work.id);
    invoke.mockReset();
    const off = { ...data.prefs, autoFile: false, autoWord: false };
    expect(await polish(both(a), { ...data, prefs: off })).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  });
  it('goes where the same title went before without asking anyone', async () => {
    const milk = task('Buy milk', null);
    const data = await desk(milk, task('🥛 buy MILK', home, { status: 2, tag_ids: [errand.id] }));
    const plain = { ...data, prefs: { ...data.prefs, autoWord: false } };
    const put = await polish(both(milk), plain);
    expect(put?.tasks[0]).toMatchObject({ list_id: home.id });
    expect(invoke).not.toHaveBeenCalled();
    // Once Claude is asked, its choice counts, and what was before only where it has none.
    await undoStep(put!.step);
    says({ tasks: [{ task: 't1', title: '🥛 Buy milk', list: 'l2', tags: [], vague: false }] });
    const other = await polish(both(milk), data);
    expect(other).toMatchObject({
      tasks: [{ title: '🥛 Buy milk', list_id: work.id, tag_ids: [errand.id] }],
      placed: [milk.id],
    });
    await undoStep(other!.step);
    says({ tasks: [{ task: 't1', title: '🥛 Buy milk', list: null, tags: [], vague: false }] });
    expect((await polish(both(milk), data))?.tasks[0]).toMatchObject({ list_id: home.id });
    // Not when it went to different places.
    const shelves = shelvesOf(data);
    expect(sameAsBefore('x', [task('X', home), task('x', work)], shelves)).toBeNull();
  });
  it('gets its tags from Claude when the same title never had any', async () => {
    const gift = task('Prezent dla Huberta', home);
    const data = await desk(gift, task('Prezent dla Huberta', home, { status: 2 }));
    for (const autoWord of [true, false]) {
      says({ tasks: [{ task: 't1', list: 'l1', tags: ['g1'], vague: false }] });
      const put = await polish(both(gift), { ...data, prefs: { ...data.prefs, autoWord } });
      expect(put).toMatchObject({ tasks: [{ list_id: home.id, tag_ids: [errand.id] }], placed: [gift.id] });
      expect(sent().past).toEqual([{ title: 'Prezent dla Huberta', list: 'l1' }]);
      await undoStep(put!.step);
    }
  });
  it('keeps what was chosen by hand, in words or by the place it was added to', async () => {
    const data = await desk();
    const open = (text: string, preset: Partial<Task> = {}, own: Partial<Task> = {}) => {
      const { row, listed } = addNew({ text, preset, own }, data);
      const o = openOf(row, listed, data.prefs);
      return o && { list: o.list, tags: o.tags };
    };
    expect(open('Milk')).toEqual({ list: true, tags: true });
    expect(open('Milk', { list_id: null })).toEqual({ list: true, tags: true });
    expect(open('Milk', { list_id: home.id })).toEqual({ list: false, tags: true });
    expect(open('Milk', {}, { list_id: null })).toEqual({ list: false, tags: true });
    expect(open('Milk #errand')).toEqual({ list: true, tags: false });
    expect(open('Milk #errand', { list_id: home.id })).toEqual({ list: false, tags: false });
    expect(open('A thought', { kind: 'note' })).toBeNull();
  });
  it('is polished as a subtask too, with its task in mind, and stays in the list of that task', async () => {
    const app = task('📱 Aplikacja eParagon', work);
    const step = task('logowanie', work, { parent_id: app.id });
    const data = await desk(app, step);
    const open = openOf(step, false, data.prefs)!;
    expect(open).toEqual({ id: step.id, list: false, tags: true });
    const said = { list: 'l1', tags: ['g1'], vague: false, notes: null, keywords: ['login'] };
    says({ tasks: [{ task: 't1', title: '🔐 Logowanie', ...said }] });
    // Also when it was a task of its own at first, and was put under another one since.
    await polish([{ ...open, list: true }], data);
    expect(sent().tasks).toEqual([{ task: 't1', title: 'logowanie', under: '📱 Aplikacja eParagon' }]);
    expect(await now(step)).toMatchObject({
      ...{ title: '🔐 Logowanie', content: joinNotes('', ['login']) },
      ...{ parent_id: app.id, list_id: work.id, tag_ids: [errand.id] },
    });
  });
  it('is compared with the alike ones first, each title once as it was last', async () => {
    const data = await desk();
    const past = pastOf(
      ['Wysłać raport'],
      [
        ...Array.from({ length: 20 }, (_, i) => task(`Thing ${i}`, home)),
        task('Wyślij raport roczny', work, { created_at: '2020-01-01T00:00:00Z' }),
        task('In the Inbox', null),
        task('thing 1', work, { created_at: '2020-01-01T00:00:00Z' }),
      ],
      shelvesOf(data),
    );
    expect(past[0]).toEqual({ title: 'Wyślij raport roczny', list: 'l2' });
    expect(past).toHaveLength(4);
  });
  it('shows Claude how the tags were used, before all the tasks that never had any', async () => {
    const data = await desk();
    const old = { created_at: '2020-01-01T00:00:00Z' };
    const past = pastOf(
      ['Prezent dla Oli'],
      [
        ...Array.from({ length: 40 }, (_, i) => task(`Prezent dla kogoś ${i}`, home)),
        task('Prezent dla Huberta', home, { ...old, tag_ids: [errand.id] }),
        // Added again later, without its tag.
        task('🎁 Prezent dla Huberta', work),
        task('Odebrać paczkę', home, { ...old, tag_ids: [errand.id] }),
      ],
      shelvesOf(data),
    );
    expect(past[0]).toEqual({ title: '🎁 Prezent dla Huberta', list: 'l2', tags: ['g1'] });
    expect(past).toContainEqual({ title: 'Odebrać paczkę', list: 'l1', tags: ['g1'] });
  });
});

describe('the wording of a new task', () => {
  const words = (t: Task) => [{ id: t.id, list: false, tags: false }];
  const said = (more: object) => ({
    tasks: [{ ...{ task: 't1', list: null, tags: [], vague: false }, notes: null, keywords: [], ...more }],
  });
  it('gets an emoji, a better description and key words below a line, and one undo takes that back', async () => {
    const t = task('umow dentyste', null, { content: 'tel 600 100 200, najlepiej rano' });
    const data = await desk(t);
    const notes = 'Najlepiej rano.\n\nTelefon: 600 100 200';
    says(said({ title: '🦷 Umów dentystę', notes, keywords: ['stomatolog', 'Zęby', 'zęby', ' '] }));
    const put = await polish(words(t), data);
    expect(sent()).toMatchObject({ word: true, tasks: [{ title: 'umow dentyste', notes: t.content }] });
    const content = joinNotes(notes, ['stomatolog', 'Zęby']);
    expect(await now(t)).toMatchObject({ title: '🦷 Umów dentystę', content });
    // The search looks there, and the editor leaves it as it is.
    expect(matchesRule(await now(t), { keyword: 'stomatolog' }, SUN)).toBe(true);
    expect(writeNotes(readNotes(content))).toBe(content);
    await undoStep(put!.step);
    expect(await now(t)).toMatchObject({ title: t.title, content: t.content });
  });
  it('loses no number and no link, and makes up no description', async () => {
    const [a, b] = [task('Faktura 12/2026', home, { content: 'https://a.pl/1' }), task('Mleko', home)];
    const data = await desk(a, b);
    says(said({ title: '🧾 Faktura', notes: 'Zapłać.', keywords: ['rachunek'] }));
    await polish(words(a), data);
    expect(await now(a)).toMatchObject({
      title: a.title,
      content: joinNotes('https://a.pl/1', ['rachunek']),
    });
    says(said({ title: '🥛 Mleko', notes: 'Kup dwa litry.', keywords: ['nabiał'] }));
    await polish(words(b), data);
    expect(await now(b)).toMatchObject({ title: '🥛 Mleko', content: joinNotes('', ['nabiał']) });
    expect(isVague(await now(b), {})).toBe(true);
  });
  it('leaves alone what was changed in the meantime, and looks again at a new description', async () => {
    const t = task('mleko', home);
    const data = await desk(t);
    invoke.mockImplementationOnce(async () => {
      await update('tasks', t.id, { title: 'Chleb', content: 'z ziarnami' });
      return { data: said({ title: '🥛 Mleko', keywords: ['nabiał'] }), error: null };
    });
    says(said({ title: '🍞 Chleb', notes: 'Z ziarnami.', keywords: ['pieczywo'] }));
    expect(await polish(words(t), data)).toBeNull();
    await vi.waitFor(async () =>
      expect(await now(t)).toMatchObject({ title: 'Chleb', content: joinNotes('Z ziarnami.', ['pieczywo']) }),
    );
    expect(invoke).toHaveBeenCalledTimes(2);
  });
  it('does not change a description while the new task is open', async () => {
    const t = task('mleko', home);
    const data = await desk(t);
    const leave = holdNotes(t.id);
    says(said({ title: '🥛 Mleko', keywords: ['nabiał'] }));
    await polish(words(t), data);
    expect(await now(t)).toMatchObject({ title: '🥛 Mleko', content: '' });
    leave();
    await vi.waitFor(async () => expect((await now(t)).content).toBe(joinNotes('', ['nabiał'])));
    expect(invoke).toHaveBeenCalledTimes(1);
  });
  it('adds no key words when the owner took the rest back', async () => {
    const t = task('mleko', home);
    const data = await desk(t);
    const leave = holdNotes(t.id);
    says(said({ title: '🥛 Mleko', keywords: ['nabiał'] }));
    const put = await polish(words(t), data);
    await undoStep(put!.step);
    leave();
    await new Promise((done) => setTimeout(done, SETTLE + 200));
    expect(await now(t)).toMatchObject({ title: 'mleko', content: '' });
    expect(invoke).toHaveBeenCalledTimes(1);
  });
  it('says when there was none, and sends no other tasks when only the wording is wanted', async () => {
    const t = task('mleko', null);
    const data = await desk(t, task('Chleb', home));
    data.prefs = { ...data.prefs, autoFile: false };
    const why = vi.fn();
    const context = new Response('{"trouble":"no-credit"}', { status: 502 });
    invoke.mockResolvedValueOnce({ data: null, error: { context } });
    expect(await polish(both(t), data, why)).toBeNull();
    expect(why).toHaveBeenCalledWith('no-credit', [t.id]);
    expect(sent()).toMatchObject({ lists: [], tags: [], past: [] });
    expect(polishing().size).toBe(0);
  });
  it('is asked for ten tasks at a time', async () => {
    const some = Array.from({ length: 12 }, (_, i) => task(`Rzecz ${i}`, home));
    const data = await desk(...some);
    invoke.mockImplementation(async (_, { body }) => ({
      data: {
        tasks: body.tasks.map((x: { task: string; title: string }) => ({ ...x, title: `📌 ${x.title}` })),
      },
      error: null,
    }));
    expect((await polish(some.flatMap(words), data))?.tasks).toHaveLength(12);
    expect(invoke).toHaveBeenCalledTimes(2);
    expect((await now(some[11]!)).title).toBe('📌 Rzecz 11');
  });
});

describe('key words below a description', () => {
  /** What the owner sees: a word joiner has no width. */
  const seen = (s: string) => s.replaceAll('\u2060', '');
  it('stand on a line of their own with a dot between them, and no icon', () => {
    const content = joinNotes('Text', ['one', 'two words', 'three']);
    expect(seen(content)).toBe('Text\n\n---\none · two words · three');
    expect(splitNotes(content)).toEqual({ own: 'Text', words: ['one', 'two words', 'three'] });
    expect(seen(joinNotes('', ['one']))).toBe('---\none');
    expect(joinNotes('Text', [])).toBe('Text');
  });
  it('are still known after the owner changed them', () => {
    const content = joinNotes('Text', ['one', 'two']);
    expect(splitNotes(content.replace('\u2060one', 'new')).words).toEqual(['new', 'two']);
    expect(splitNotes(content.replace('---\n', '---\nfirst · ')).words).toEqual(['first', 'one', 'two']);
    expect(splitNotes(`${content}, three`).words).toEqual(['one', 'two', 'three']);
  });
  it('from before are read, and shown the new way', () => {
    const old = 'Text\n\n---\n🔎 one, two';
    expect(splitNotes(old)).toEqual({ own: 'Text', words: ['one', 'two'] });
    expect(shownNotes(old)).toBe(joinNotes('Text', ['one', 'two']));
    expect(shownNotes(shownNotes(old))).toBe(shownNotes(old));
    expect(shownNotes('🔎 Look, here')).toBe('🔎 Look, here');
  });
  it("are not mistaken for the owner's own last line", () => {
    for (const own of ['Text\n\n---\nKonrad', 'Text\n\n---\nbread · milk']) expect(ownNotes(own)).toBe(own);
  });
});

describe('a clearer task', () => {
  it('offers new key words apart from the description', async () => {
    const t = task('🎨 Poster', home, { content: 'For May.\n\n---\n🔎 plakat' });
    const data = await desk(t);
    says({ title: null, notes: null, keywords: ['plakat', 'druk'], checklist: [] });
    const better = await improve(t, data);
    expect(sent().task).toMatchObject({ notes: 'For May.', keywords: 'plakat' });
    expect(better).toEqual({ words: ['plakat', 'druk'], items: [] });
    expect(bettering(t, better)).toEqual({ content: joinNotes('For May.', ['plakat', 'druk']) });
    expect(bettering(t, { notes: 'For June.', items: [] }).content).toBe(joinNotes('For June.', ['plakat']));
  });

  it('offers only what is new and loses nothing', async () => {
    const t = task('poster', home, {
      content: 'See https://example.com/a',
      items: [{ id: '1', title: 'Pick a size', done: true }],
    });
    const data = await desk(t);
    says({
      title: ' Draw the\nposter ',
      notes: 'A poster.',
      checklist: ['pick a size', 'Sketch it', 'sketch it'],
    });
    const better = await improve(t, data);
    expect(sent()).toMatchObject({
      kind: 'improve',
      task: { title: 'poster', list: 'Home', checklist: [{ title: 'Pick a size', done: true }] },
    });
    // The new description had lost the link.
    expect(better).toEqual({ title: 'Draw the poster', items: ['Sketch it'] });
    const patch = bettering(t, better);
    expect(patch).toMatchObject({ title: 'Draw the poster', kind: 'checklist', progress: 50 });
    expect(patch.items!.map((i) => i.title)).toEqual(['Pick a size', 'Sketch it']);
    says({ title: 'poster', notes: 'Look at https://example.com/a first.', checklist: null });
    expect(await improve(t, data)).toEqual({ notes: 'Look at https://example.com/a first.', items: [] });
  });
  it('says why there is none', async () => {
    const t = task('poster', home);
    const data = await desk(t);
    const context = new Response(JSON.stringify({ trouble: 'no-key' }), { status: 503 });
    invoke.mockResolvedValueOnce({ data: null, error: { context } });
    await expect(improve(t, data)).rejects.toMatchObject({ trouble: 'no-key' });
  });
});

describe('a task that keeps being put off', () => {
  it('gets a first step, at a free time of its own kind', async () => {
    const t = on('Tax return', home, MON, { priority: 3 });
    const data = await desk(t);
    says({ step: 'Open the form', minutes: 40, reason: 'It is short.', let_go: false });
    const first = await smaller(t, data);
    expect(first).toEqual({ step: 'Open the form', minutes: 15, reason: 'It is short.', letGo: false });
    const [span] = timesFor(t, 15, data);
    expect(span!.clock![1] - span!.clock![0]).toBe(15);
    const row = await addStep(t, first, span!, data);
    expect(row).toMatchObject({ parent_id: t.id, list_id: home.id, priority: 3, all_day: false });
    const loose = await addStep(t, first, null, data);
    expect(loose).toMatchObject({ start_at: null, estimate_minutes: 15 });
    says({ step: ' ', minutes: 15, reason: '', let_go: true });
    await expect(smaller(t, data)).rejects.toMatchObject({ trouble: 'failed' });
  });
});

describe('the old tasks', () => {
  it('are those of the Inbox, and elsewhere those that waited long without a date', async () => {
    const data = await desk(
      task('New in the Inbox', null, added('', 0)),
      task('Old at home', home, added('', 90)),
      task('Newer at home', home, added('', 10)),
      on('Dated', home, MON, added('', 90)),
      task('Pinned', null, { pinned: true }),
      task('A note', null, { kind: 'note' }),
    );
    expect(oldTasks(data).map((t) => t.title)).toEqual(['Old at home', 'New in the Inbox']);
  });
  it('get one suggestion each, and one undo takes all of them back', async () => {
    const some = [
      task('Return the books', null, added('', 40)),
      task('Return books', null, added('', 20)),
      task('Old photos', home, added('', 90)),
      task('Standing order', null, { ...added('', 10), repeat_rule: 'FREQ=DAILY' }),
      task('Something', null, added('', 5)),
    ];
    const data = await desk(...some);
    const old = oldTasks(data);
    expect(old[0]!.title).toBe('Old photos');
    says({
      tasks: [
        { task: 't1', do: 'file', list: 'l1', tags: [], why: 'It is there already' },
        { task: 't2', do: 'file', list: 'l1', tags: ['g1'], why: 'An errand' },
        { task: 't3', do: 'drop', list: null, tags: [], why: 'Twice' },
        { task: 't4', do: 'drop', list: null, tags: [], why: 'Over' },
      ],
    });
    const { all, trouble } = await tidy(old, data);
    expect(trouble).toBeNull();
    expect(all.map((x) => [x.task.title, x.do])).toEqual([
      ['Old photos', 'keep'],
      ['Return the books', 'file'],
      ['Return books', 'drop'],
      ['Standing order', 'keep'],
      ['Something', 'keep'],
    ]);
    // Only the later of the two is said to be there twice.
    const told = sent().tasks as { title: string; like?: string }[];
    expect(told.map((t) => t.like)).toEqual([undefined, undefined, 'Return the books', undefined, undefined]);
    expect(await applyTidy(all, old, data)).toBe(2);
    expect(await now(some[0]!)).toMatchObject({ list_id: home.id, tag_ids: [errand.id] });
    expect((await now(some[1]!)).status).toBe(-1);
    // One outside the Inbox was looked at, so it rests for a while.
    expect(oldTasks(data).map((t) => t.title)).not.toContain('Old photos');
    await undo();
    expect(await now(some[0]!)).toMatchObject({ list_id: null, tag_ids: [] });
    expect((await now(some[1]!)).status).toBe(0);
    await redo();
    expect((await now(some[1]!)).status).toBe(-1);
  });
  it('are gone through in parts, and a part without an answer does not spoil the rest', async () => {
    const some = Array.from({ length: 20 }, (_, i) =>
      task(`Thing number${i} alone`, null, added('', 40 - i)),
    );
    const data = await desk(...some);
    says({ tasks: [{ task: 't1', do: 'file', list: 'l1', tags: [], why: '' }] });
    invoke.mockResolvedValueOnce({
      data: null,
      error: { context: new Response('{"trouble":"busy"}', { status: 502 }) },
    });
    const { all, trouble } = await tidy(oldTasks(data), data);
    expect([all.length, trouble]).toEqual([15, 'busy']);
    invoke.mockResolvedValue({
      data: null,
      error: { context: new Response('{"trouble":"busy"}', { status: 502 }) },
    });
    await expect(tidy(some, data)).rejects.toMatchObject({ trouble: 'busy' });
  });
});
