import { describe, expect, it } from 'vitest';
import { hoursOf } from '@/lib/calendar';
import { build } from '@/lib/db';
import { placeOf } from '@/ui';

describe('where a card opens', () => {
  const screen = { width: 1440, height: 820 };
  const near = { x: 500, y: 640, flip: 400, above: 610 };
  it('goes above when there is no room below, and beside when there is none on the right', () => {
    expect(placeOf(near, { width: 480, height: 300 }, screen)).toMatchObject({ x: 500, y: 310 });
    expect(placeOf({ ...near, x: 1300, flip: 1200 }, { width: 480, height: 100 }, screen)).toMatchObject({
      x: 720,
      y: 640,
    });
  });
  it('keeps the side it opened on while it grows, and stays on the screen', () => {
    const small = placeOf(near, { width: 480, height: 100 }, screen);
    expect(small).toMatchObject({ y: 640, side: { above: false } });
    expect(placeOf(near, { width: 480, height: 300 }, screen, small.side).y).toBe(512);
  });
});
describe('the hours of a task', () => {
  const task = (start_at: string | null, due_at: string | null) =>
    build('tasks', { title: 'Call', start_at, due_at, all_day: false, time_zone: 'UTC' });
  it('says when it begins and ends', () => {
    expect(hoursOf(task('2026-07-01T09:00:00.000Z', '2026-07-01T10:30:00.000Z'))).toMatch(
      /^\d\d:00–\d\d:30$/,
    );
  });
  it('says only when it begins without a length, and nothing without a date', () => {
    expect(hoursOf(task('2026-07-01T09:00:00.000Z', '2026-07-01T09:00:00.000Z'))).toMatch(/^\d\d:00$/);
    expect(hoursOf(task(null, null))).toBe('');
  });
});
