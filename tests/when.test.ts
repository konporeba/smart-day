import { describe, expect, it } from 'vitest';
import { build } from '@/lib/db';
import { parseDay } from '@/lib/dates';
import {
  beginAt,
  clashes,
  clockText,
  datesOf,
  dayLoad,
  endAt,
  endOn,
  freeSlot,
  lengthOf,
  lengthText,
  moveSpan,
  parseClock,
  type Span,
  spanOf,
} from '@/lib/when';

const day = '2026-12-25';
const at = (from: number, length: number, more = {}) =>
  build('tasks', { ...datesOf(beginAt(day, from, length), false), ...more });

describe('when a task happens', () => {
  it('reads and writes the same span', () => {
    const spans: Span[] = [
      { from: day, to: day, clock: null },
      { from: day, to: '2026-12-28', clock: null },
      { from: day, to: day, clock: [360, 375] },
      { from: day, to: '2026-12-26', clock: [1380, 60] },
    ];
    for (const s of spans)
      for (const floating of [false, true]) expect(spanOf({ floating, ...datesOf(s, floating) })).toEqual(s);
    expect(spanOf(build('tasks', {}))).toBeNull();
  });
  it('keeps the length when it starts elsewhere', () => {
    expect(beginAt(day, 1410, 60)).toEqual({ from: day, to: '2026-12-26', clock: [1410, 30] });
    expect(lengthOf(beginAt(day, 1410, 60))).toBe(60);
    expect(moveSpan(beginAt(day, 1410, 60), '2026-12-31').to).toBe('2027-01-01');
  });
  it('takes an end before the start as the next day, and comes back', () => {
    const night = endAt(beginAt(day, 1320, 60), 60);
    expect(night).toEqual({ from: day, to: '2026-12-26', clock: [1320, 60] });
    expect(endAt(night, 1380)).toEqual({ from: day, to: day, clock: [1320, 1380] });
  });
  it('keeps the last day of a span over several days when its end time changes', () => {
    const trip: Span = { from: day, to: '2026-12-28', clock: [600, 660] };
    expect(endAt(trip, 540)).toEqual({ ...trip, clock: [600, 540] });
  });
  it('never ends before it starts', () => {
    expect(endOn({ from: day, to: day, clock: null }, '2026-12-23', 30)).toEqual({
      from: '2026-12-23',
      to: '2026-12-23',
      clock: null,
    });
    expect(endOn({ from: day, to: '2026-12-26', clock: [1320, 60] }, day, 30)).toEqual(
      beginAt(day, 1320, 30),
    );
  });
});
describe('typed times', () => {
  it('reads the usual ways to write one', () => {
    expect(
      ['6', '615', '0615', '06:15', '6.15', '6: 15', '6:15 pm', '12am', '12 pm'].map(parseClock),
    ).toEqual([360, 375, 375, 375, 375, 375, 1095, 0, 720]);
    expect(['', '24:00', '12:60', '13pm', 'noon', '12345'].map(parseClock)).toEqual(Array(6).fill(null));
  });
  it('writes times and lengths', () => {
    expect([clockText(375), clockText(1440)]).toEqual(['06:15', '00:00']);
    expect([0, 15, 60, 90].map(lengthText)).toEqual(['0 min', '15 min', '1 h', '1 h 30 min']);
  });
});
describe('planning around a day', () => {
  const call = at(540, 15, { title: 'Call' });
  const visit = at(600, 60, { title: 'Visit' });
  const note = at(600, 60, { kind: 'note' });
  it('leaves out notes and the task being planned', () => {
    const { blocks } = dayLoad([call, visit, note], day, [call.id]);
    expect(blocks.map((b) => b.task.id)).toEqual([visit.id]);
  });
  it('finds what overlaps by real times, not by drawn height', () => {
    const { blocks } = dayLoad([call, visit], day);
    expect(clashes(blocks, 555, 600)).toEqual([]);
    expect(clashes(blocks, 540, 615).map((b) => b.task.title)).toEqual(['Call', 'Visit']);
  });
  it('offers the first free time that is long enough', () => {
    const { blocks } = dayLoad([call, visit], day);
    expect(freeSlot(blocks, 30, 540)).toBe(555);
    expect(freeSlot(blocks, 60, 540)).toBe(660);
    expect(freeSlot(dayLoad([at(0, 1439)], day).blocks, 30, 540)).toBe(540);
  });
  it('counts repeats of other tasks', () => {
    const daily = at(540, 30, { repeat_rule: 'FREQ=DAILY;INTERVAL=1' });
    expect(dayLoad([daily], '2026-12-28').blocks).toMatchObject([{ from: 540, to: 570, ghost: true }]);
  });
});

describe('a typed date', () => {
  const read = (text: string) => parseDay(text, '2026-12-26');
  it('is read day first', () => {
    for (const text of [
      '16/3/1985',
      '16.03.1985',
      '16-3-85',
      '16031985',
      '16 mar 1985',
      '16 March 1985',
      '1985-03-16',
    ])
      expect(read(text), text).toBe('1985-03-16');
  });
  it('is this year without a year, and up to 20 years ahead with a short one', () => {
    expect(read('3/7')).toBe('2026-07-03');
    expect(read('3 jul')).toBe('2026-07-03');
    expect(read('1/1/46')).toBe('2046-01-01');
    expect(read('1/1/47')).toBe('1947-01-01');
  });
  it('is nothing when there is no such day', () => {
    for (const text of ['', '31/6/2026', '29/2/2026', '12/13/2026', '3 foo', '16', '1/1/0999', '16/3/198'])
      expect(read(text), text).toBeNull();
    expect(read('29/2/2028')).toBe('2028-02-29');
  });
});
