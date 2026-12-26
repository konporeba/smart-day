import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { expect, it } from 'vitest';
import { SmartDayDB } from '@/lib/db';

it('drops the big days of an older version, with their unsent changes, and keeps the rest', async () => {
  const old = new Dexie('upgrade');
  old.version(2).stores({ tasks: 'id', countdowns: 'id', outbox: '++seq, [table+id]', meta: 'key' });
  await old.table('countdowns').add({ id: 'c1', name: 'Birthday' });
  await old.table('tasks').add({ id: 't1', title: 'Stays' });
  await old.table('outbox').bulkAdd([
    { table: 'countdowns', id: 'c1', patch: { name: 'Birthday' } },
    { table: 'tasks', id: 't1', patch: { title: 'Stays' } },
  ]);
  await old.table('meta').bulkAdd([
    { key: 'cursor:countdowns', value: 'x' },
    { key: 'cursor:tasks', value: 'y' },
  ]);
  old.close();
  const next = new SmartDayDB('upgrade');
  expect((await next.outbox.toArray()).map((e) => e.table)).toEqual(['tasks']);
  expect((await next.meta.toArray()).map((m) => m.key)).toEqual(['cursor:tasks']);
  expect(await next.rows('tasks').count()).toBe(1);
  expect(next.tables.some((t) => t.name === 'countdowns')).toBe(false);
  next.close();
});
