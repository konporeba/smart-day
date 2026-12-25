import { describe, expect, it } from 'vitest';
import { parsedDates, parseQuickAdd } from '@/lib/quickadd';

const now = new Date(2026, 11, 25, 10, 0); // Friday
const p = (s: string) => parseQuickAdd(s, now);

describe('quick add', () => {
  it.each([
    ['Buy milk tomorrow', 'Buy milk', '2026-12-26'],
    ['Kup mleko jutro', 'Kup mleko', '2026-12-26'],
    ['Report on Monday', 'Report', '2026-12-28'],
    ['Raport w poniedziałek', 'Raport', '2026-12-28'],
    ['Call Anna 3 Jan', 'Call Anna', '2027-01-03'],
    ['Dentysta 5 stycznia', 'Dentysta', '2027-01-05'],
    ['Pay rent 31.12', 'Pay rent', '2026-12-31'],
    ['Visa 2027-02-10', 'Visa', '2027-02-10'],
    ['Plan za 3 dni', 'Plan', '2026-12-28'],
    ['Plan in 2 weeks', 'Plan', '2027-01-08'],
    ['Review next week', 'Review', '2026-12-28'],
  ])('%s', (text, title, day) => {
    expect(p(text)).toMatchObject({ title, day });
  });
  it('reads times and ranges', () => {
    expect(p('Gym today at 18:30')).toMatchObject({ title: 'Gym', day: '2026-12-25', minutes: 1110 });
    expect(p('Lunch tomorrow 1pm-2pm')).toMatchObject({ title: 'Lunch', minutes: 780, endMinutes: 840 });
    expect(p('Spotkanie jutro o 15')).toMatchObject({ title: 'Spotkanie', minutes: 900 });
    expect(p('Standup 9:00')).toMatchObject({ day: '2026-12-26', minutes: 540 });
  });
  it('reads repeats', () => {
    expect(p('Water plants every monday')).toMatchObject({
      title: 'Water plants',
      repeat: 'FREQ=WEEKLY;INTERVAL=1;BYDAY=MO',
      day: '2026-12-28',
    });
    expect(p('Leki codziennie o 8')).toMatchObject({
      title: 'Leki',
      repeat: 'FREQ=DAILY;INTERVAL=1',
      minutes: 480,
    });
    expect(p('Backup every 2 weeks')).toMatchObject({
      title: 'Backup',
      repeat: 'FREQ=WEEKLY;INTERVAL=2',
      day: '2026-12-25',
    });
  });
  it('reads tags, list and priority', () => {
    expect(p('Fix fridge #home #🏠-home ~"Work tasks" !high')).toMatchObject({
      title: 'Fix fridge',
      tags: ['home', '🏠-home'],
      list: 'Work tasks',
      priority: 5,
    });
  });
  it.each([
    'Buy 2 sat nav units',
    'Chapter 12',
    'Meet at 25 Main St',
    'March plan',
    'Version 3.14 notes',
    'Order pt parts',
    'Email bob@example.com',
  ])('leaves "%s" alone', (text) => {
    expect(p(text)).toMatchObject({ title: text, day: null, minutes: null });
  });
  it('can keep the date words in the title', () => {
    expect(parseQuickAdd('Call mum tomorrow', now, { dates: true, keepDateText: true })).toMatchObject({
      title: 'Call mum tomorrow',
      day: '2026-12-26',
    });
  });
  it('turns the result into task dates', () => {
    expect(parsedDates(p('Trip 2027-02-10'))).toEqual({
      start_at: '2027-02-10T00:00:00.000Z',
      due_at: '2027-02-10T00:00:00.000Z',
      all_day: true,
    });
    const d = parsedDates(p('Gym today at 18:30'), 30);
    expect(Date.parse(d.due_at!) - Date.parse(d.start_at!)).toBe(1_800_000);
  });
});
