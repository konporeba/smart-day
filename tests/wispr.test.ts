import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import type { Meeting } from '@/lib/notetaker';
import { seen, unseen } from '@/lib/next-steps';
import { connected, isNew, waitingMeetings } from '@/lib/wispr';

const met = (id: string, day: string, ready = true): Meeting => ({
  ...{ id, title: id, start: `${day}T10:00:00.000Z`, link: null, ready },
});
it('counts the meetings of the last week that nobody went through', () => {
  const own = connected(undefined, 'Jo Miller', '2026-12-27');
  expect(own).toEqual({ me: 'Jo Miller', read: {}, wispr: '2026-12-20' });
  const list = [
    met('a', '2026-12-26'),
    met('b', '2026-12-21'),
    met('c', '2026-12-27', false),
    met('d', '2026-12-01'),
  ];
  expect(list.filter((m) => isNew(m, own)).map((m) => m.id)).toEqual(['a', 'b', 'c']);
  const after = seen(own, 'a', '2026-12-27');
  // Going through one keeps the connection.
  expect(after.wispr).toBe('2026-12-20');
  expect(unseen(after, 'a')).toEqual(own);
  // One whose notes are still being written is shown, but not counted.
  const state = { busy: false, list, trouble: null };
  expect([waitingMeetings(state, own), waitingMeetings(state, after)]).toEqual([2, 1]);
  expect(waitingMeetings(state, { me: '', read: {} })).toBe(0);
});
it('keeps the name the owner wrote, and the first day when it is connected again', () => {
  const was = { me: 'Jo', read: { a: '2026-12-01' }, wispr: '2026-11-01' };
  expect(connected(was, 'Jo Miller', '2026-12-27')).toEqual(was);
});
