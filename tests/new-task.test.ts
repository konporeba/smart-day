import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PREFS } from '@/data';
import { build } from '@/lib/db';
import { addNew, type NewTask, readNew, setAside, takeAside } from '@/lib/new-task';

const garden = build('lists', { name: 'Garden' });
const errand = build('tags', { name: 'errand' });
const ground = {
  prefs: { ...DEFAULT_PREFS, addTo: 'bottom' as const, defaultTags: [], timedReminders: ['TRIGGER:PT0S'] },
  lists: [garden],
  tags: [errand],
  tasks: [build('tasks', { sort_order: 2048 })],
  today: '2026-12-26',
};
/** A half hour clicked in the calendar. */
const preset = { start_at: '2026-12-26T15:00:00.000Z', due_at: '2026-12-26T15:30:00.000Z', all_day: false };
const line = (text: string, own: NewTask['own'] = {}): NewTask => ({ text, preset, own });

describe('a new task', () => {
  it('takes the time that was clicked, with the usual reminders', () => {
    expect(readNew(line('Buy paint'), ground)).toMatchObject({
      title: 'Buy paint',
      fields: { ...preset, reminders: ['TRIGGER:PT0S'], list_id: null },
    });
  });
  it('lets its words win over the place, and the hand over the words', () => {
    expect(readNew(line('Buy paint !high'), ground).fields.priority).toBe(5);
    expect(readNew(line('Buy paint !high', { priority: 1 }), ground).fields.priority).toBe(1);
    const moved = readNew(line('Buy paint tomorrow'), ground);
    expect(moved.title).toBe('Buy paint');
    expect(moved.fields.start_at).not.toBe(preset.start_at);
    const picked = {
      start_at: '2026-12-30T00:00:00.000Z',
      due_at: '2026-12-30T00:00:00.000Z',
      all_day: true,
    };
    expect(readNew(line('Buy paint tomorrow', { ...picked, reminders: [] }), ground).fields).toMatchObject({
      ...picked,
      reminders: [],
    });
  });
  it('uses the tags there are and makes the ones that are missing, last in its list', () => {
    const { row, changes } = addNew(line('Buy paint #errand #diy', { tag_ids: ['x'] }), ground, 'me');
    expect(changes.map((c) => c.table)).toEqual(['tags', 'tasks']);
    expect(row).toMatchObject({ id: 'me', title: 'Buy paint', sort_order: 3072 });
    expect(row.tag_ids).toEqual(['x', errand.id, changes[0]!.id]);
  });
});
describe('a task left while the page closes', () => {
  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => kept.set(k, v),
      removeItem: (k: string) => kept.delete(k),
    });
  });
  it('is handed back once, and only to its own account', () => {
    const { changes } = addNew(line('Buy paint'), ground);
    setAside('anna', changes);
    expect(takeAside('ben')).toEqual([]);
    expect(takeAside('anna')).toEqual(changes);
    expect(takeAside('anna')).toEqual([]);
  });
});
