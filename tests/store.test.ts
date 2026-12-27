import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { db, stableId } from '@/lib/db';
import { commit, create, redo, undo, update } from '@/lib/store';
import { setTag } from '@/lib/tasks';

it('saves, queues, undoes and redoes a change', async () => {
  const t = await create('tasks', { title: 'A' });
  await update('tasks', t.id, { title: 'B', priority: 5 });
  expect(await db.rows('tasks').get(t.id)).toMatchObject({ title: 'B', priority: 5 });
  expect(await db.outbox.count()).toBe(2);
  await undo();
  expect(await db.rows('tasks').get(t.id)).toMatchObject({ title: 'A', priority: 0 });
  await undo();
  expect((await db.rows('tasks').get(t.id))!.deleted_at).toBeTruthy();
  await redo();
  await redo();
  expect(await db.rows('tasks').get(t.id)).toMatchObject({ title: 'B', deleted_at: null });
});
it('undoes several rows as one step', async () => {
  const [a, b] = [await create('tasks', { title: '1' }), await create('tasks', { title: '2' })];
  await commit('Both', [
    { table: 'tasks', id: a.id, patch: { status: 2 } },
    { table: 'tasks', id: b.id, patch: { status: 2 } },
  ]);
  await undo();
  expect((await db.rows('tasks').bulkGet([a.id, b.id])).map((t) => t!.status)).toEqual([0, 0]);
});
it('gives stable ids that are valid and distinct', () => {
  const ids = Array.from({ length: 5000 }, (_, i) => stableId(`habit-${i % 50}/2026-${i}`));
  expect(new Set(ids).size).toBe(5000);
  expect(ids.every((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/.test(id))).toBe(
    true,
  );
  expect(stableId('x')).toBe(stableId('x'));
});
it('tags several tasks without touching the other tags of each', async () => {
  const made = [
    await create('tasks', { title: '1', tag_ids: ['x'] }),
    await create('tasks', { title: '2', tag_ids: ['y', 'new'] }),
  ];
  const tags = async () => (await db.rows('tasks').bulkGet(made.map((t) => t.id))).map((t) => t!.tag_ids);
  // The menu stays open and goes on with the tasks as they were when it was opened.
  await setTag(made, 'new', true);
  await setTag(made, 'more', true);
  expect(await tags()).toEqual([
    ['x', 'new', 'more'],
    ['y', 'new', 'more'],
  ]);
  await setTag(made, 'new', false);
  expect(await tags()).toEqual([
    ['x', 'more'],
    ['y', 'more'],
  ]);
  await undo();
  await undo();
  await undo();
  expect(await tags()).toEqual([['x'], ['y', 'new']]);
});
