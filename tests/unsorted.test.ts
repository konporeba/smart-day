import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/lib/db';
import { remove, update } from '@/lib/store';
import type { Task } from '@/lib/types';
import { askedAbout, askingAbout, stillUnsorted, UNSORTED } from '@/lib/unsorted';
import { home, task } from './desk';

const kept = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => kept.get(k) ?? null,
  setItem: (k: string, v: string) => kept.set(k, v),
  removeItem: (k: string) => kept.delete(k),
});
const NOW = Date.parse('2026-07-06T12:00:00Z');
const MINUTE = 60_000;
const open = (...tasks: Task[]) => tasks.map((t) => ({ id: t.id, list: true, tags: true }));
beforeEach(async () => {
  kept.clear();
  await Promise.all(db.tables.map((t) => t.clear()));
});
const ask = async (tasks: Task[], left: Task[], why?: Parameters<typeof askedAbout>[2], now = NOW) => {
  await askingAbout(open(...tasks), now);
  askedAbout(
    open(...tasks),
    left.map((t) => t.id),
    why,
  );
};
describe('new tasks without an answer', () => {
  const milk = task('Kup mleko', null);
  const bread = task('Chleb', null);
  it('are asked about again as soon as the connection is back, and only they', async () => {
    await db.rows('tasks').bulkPut([milk, bread]);
    await ask([milk, bread], [milk], 'offline');
    expect(await stillUnsorted(NOW)).toEqual([{ id: milk.id, list: true, tags: true }]);
    await ask([milk], []);
    expect(await stillUnsorted(NOW)).toEqual([]);
    expect(kept.has(UNSORTED)).toBe(false);
  });
  it('are not asked about twice at once, but are after the page was closed in between', async () => {
    await db.rows('tasks').put(milk);
    await askingAbout(open(milk), NOW);
    expect(await stillUnsorted(NOW + 60 * MINUTE)).toEqual([]);
    expect(kept.has(UNSORTED)).toBe(true);
    askedAbout(open(milk), [milk.id], 'offline');
    expect(await stillUnsorted(NOW)).toHaveLength(1);
  });
  it('wait longer after each failure, and no more after five', async () => {
    await db.rows('tasks').put(milk);
    await ask([milk], [milk], 'busy');
    expect(await stillUnsorted(NOW + 4 * MINUTE)).toEqual([]);
    expect(await stillUnsorted(NOW + 5 * MINUTE)).toHaveLength(1);
    for (let i = 0; i < 4; i++) await ask([milk], [milk], 'busy');
    expect(await stillUnsorted(NOW + 600 * MINUTE)).toEqual([]);
    expect(kept.has(UNSORTED)).toBe(false);
  });
  it('keep what the owner has done since', async () => {
    await db.rows('tasks').bulkPut([milk, bread]);
    await ask([milk, bread], [milk, bread], 'offline');
    await update('tasks', milk.id, { list_id: home.id, title: 'Kup dwa mleka' });
    await remove('tasks', bread.id);
    expect(await stillUnsorted(NOW)).toEqual([{ id: milk.id, list: false, tags: true, titled: true }]);
  });
  it('are asked about as subtasks too, but never moved to another list', async () => {
    const step = task('Paragon', home, { parent_id: milk.id });
    await db.rows('tasks').bulkPut([milk, step]);
    await ask([step], [step], 'offline');
    expect(await stillUnsorted(NOW)).toEqual([{ id: step.id, list: false, tags: true }]);
  });
});
