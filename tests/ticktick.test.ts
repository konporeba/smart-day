import { describe, expect, it } from 'vitest';
import type { Task } from '@/lib/types';
import {
  checklist,
  fromImport,
  parseCsv,
  planImport,
  readBackupCsv,
  readExtras,
  repeats,
  splitIcon,
  triggers,
  when,
} from '@/lib/ticktick';

const HEAD =
  'Folder Name,List Name,Title,Kind,Tags,Content,Is Check list,Start Date,Due Date,Reminder,Repeat,Priority,Status,Created Time,Completed Time,Order,Timezone,Is All Day,Is Floating,Column Name,Column Order,View Mode,taskId,parentId,projectKind';
type F = Partial<Record<string, string>>;
const line = (f: F) =>
  HEAD.split(',')
    .map((h) => `"${(f[h] ?? '').replaceAll('"', '""')}"`)
    .join(',');
const file = (...rows: F[]) =>
  `"Date: 2026-12-25+0000"\n"Version: 7.2"\n"Status: \n0 Normal\n-1 Abandoned \n2 Completed"\n${HEAD.split(
    ',',
  )
    .map((h) => `"${h}"`)
    .join(
      ',',
    )}\n${rows.map((r) => line({ Timezone: 'Europe/Warsaw', Kind: 'TEXT', Status: '0', Priority: '0', 'Created Time': '2026-01-01T10:00:00+0000', ...r })).join('\n')}\n`;
const here = { lists: [], tags: [], prefs: {} };
const plan = (text: string, extras: Parameters<typeof planImport>[1] = null, h = here, history = true) =>
  planImport(readBackupCsv(text), extras, h, 'Europe/Warsaw', history);
const tasks = (p: ReturnType<typeof plan>) =>
  p.changes.filter((c) => c.table === 'tasks').map((c) => c.patch as Task);

describe('reading the file', () => {
  it('handles quotes, commas and line breaks inside a cell', () => {
    expect(parseCsv('a,"b, ""c""\nd",e\r\n1,,3')).toEqual([
      ['a', 'b, "c"\nd', 'e'],
      ['1', '', '3'],
    ]);
  });
  it('finds the table under the opening lines and refuses anything else', () => {
    expect(readBackupCsv(file({ Title: 'A' }))).toHaveLength(1);
    expect(() => readBackupCsv('name,amount\nx,1')).toThrow(/not a TickTick backup/);
    expect(() => readExtras('{"app":"smartday"}')).toThrow();
  });
});
describe('dates', () => {
  const day = (start: string, due: string) =>
    when({ start, due, allDay: true, zone: 'Europe/Warsaw' }, 'UTC');
  it('ends an all-day range on its last day, across summer time too', () => {
    expect(day('2026-12-23T23:00:00+0000', '2027-01-13T23:00:00+0000')).toEqual({
      start_at: '2026-12-24T00:00:00.000Z',
      due_at: '2027-01-13T00:00:00.000Z',
      all_day: true,
    });
    expect(day('2026-04-02T22:00:00+0000', '2026-12-31T23:00:00+0000').due_at).toBe(
      '2026-12-31T00:00:00.000Z',
    );
  });
  it('keeps a single day and a time as they are', () => {
    expect(day('2026-07-09T22:00:00+0000', '2026-07-09T22:00:00+0000')).toEqual({
      start_at: '2026-07-10T00:00:00.000Z',
      due_at: '2026-07-10T00:00:00.000Z',
      all_day: true,
    });
    expect(
      when(
        { start: '2026-12-25T07:15:00+0000', due: '2026-12-25T07:30:00+0000', allDay: false, zone: '' },
        'UTC',
      ),
    ).toEqual({ start_at: '2026-12-25T07:15:00.000Z', due_at: '2026-12-25T07:30:00.000Z', all_day: false });
    expect(when({ start: '', due: '', allDay: false, zone: '' }, 'UTC').start_at).toBeNull();
  });
});
it('reads reminders, repeats, checklists and list icons', () => {
  expect(triggers('PT0S\n-PT5760M')).toEqual(['P0DT0H0M0S', '-P4DT0H0M0S']);
  expect(triggers('P0DT9H0M0S')).toEqual(['P0DT9H0M0S']);
  expect(repeats('RRULE:FREQ=DAILY;INTERVAL=1')).toBe('FREQ=DAILY;INTERVAL=1');
  expect(repeats('ERULE:NAME=CUSTOM;BYDATE=20260101,20260301')).toContain('BYDATE');
  expect(repeats('FREQ=SOMETIMES')).toBeNull();
  const list = checklist('Pack\n▪Socks\n▫ Tent', 's');
  expect(list.content).toBe('Pack');
  expect(list.items.map((i) => [i.title, i.done])).toEqual([
    ['Socks', true],
    ['Tent', false],
  ]);
  expect(splitIcon('🎯WORK')).toEqual({ icon: '🎯', name: 'WORK' });
  expect(splitIcon('👨🏼‍🎓 Study')).toEqual({ icon: '👨🏼‍🎓', name: 'Study' });
  expect(splitIcon('2026 plans').icon).toBeNull();
});
describe('the plan', () => {
  const text = file(
    {
      'List Name': '🏠HOME',
      Title: 'Water plants',
      Status: '2',
      'Start Date': '2026-01-02T08:00:00+0000',
      'Due Date': '2026-01-02T08:00:00+0000',
      'Completed Time': '2026-01-02T09:00:00+0000',
      taskId: '1',
      Order: '5',
    },
    {
      'List Name': '🏠HOME',
      Title: 'Water plants',
      Tags: '🏠-home, Garden',
      Repeat: 'FREQ=DAILY;INTERVAL=1',
      'Start Date': '2026-01-03T08:00:00+0000',
      'Due Date': '2026-01-03T08:00:00+0000',
      taskId: '2',
      Order: '-9',
      'Column Name': 'TO DO',
    },
    {
      'List Name': '🏠HOME',
      Title: 'Buy a can',
      taskId: '3',
      parentId: '2',
      Content: 'See ![image](65f0/can%20big.png)',
      Priority: '5',
    },
    { 'List Name': 'Inbox', Title: 'Idea', Kind: 'NOTE', taskId: '4' },
  );
  it('keeps rounds of a repeating task apart, with parents, tags, order and the Inbox', () => {
    const p = plan(text);
    const [round, now, child, idea] = tasks(p) as [Task, Task, Task, Task];
    expect(new Set(tasks(p).map((t) => t.id)).size).toBe(4);
    expect(tasks(p).every((t) => fromImport(t.id))).toBe(true);
    expect([round.status, round.completed_at, round.repeat_rule]).toEqual([
      2,
      '2026-01-02T09:00:00.000Z',
      null,
    ]);
    expect(now.repeat_rule).toBe('FREQ=DAILY;INTERVAL=1');
    expect(now.tag_ids).toHaveLength(2);
    expect(now.section_id).toBeNull();
    expect(now.sort_order).toBeLessThan(round.sort_order);
    expect(child.parent_id).toBe(now.id);
    expect(child.content).toBe('See (image left in TickTick: can big.png)');
    expect(p.files).toEqual({ all: 1, open: ['Buy a can'] });
    expect([idea.list_id, idea.kind]).toEqual([null, 'note']);
    expect(p.count).toMatchObject({ open: 2, notes: 1, done: 1, lists: 1, tags: 2 });
  });
  it('gives the same ids every time, and finishing a round keeps earlier ids', () => {
    expect(tasks(plan(text)).map((t) => t.id)).toEqual(tasks(plan(text)).map((t) => t.id));
    const later = text.replace(
      /("Water plants","TEXT","🏠-home, Garden".*?),"0","0",("2026-01-01T10:00:00\+0000"),""/,
      '$1,"0","2",$2,"2026-01-03T09:00:00+0000"',
    );
    expect(later).not.toBe(text);
    expect(tasks(plan(later)).map((t) => t.id)).toEqual(tasks(plan(text)).map((t) => t.id));
    expect(tasks(plan(later))[1]!.status).toBe(2);
  });
  it('uses lists and tags that are already here, and can leave history out', () => {
    const p = plan(
      text,
      null,
      {
        lists: [{ id: 'L', name: 'Home', icon: '🏠' }],
        tags: [{ id: 'T', name: 'garden' }],
        prefs: {},
      } as never,
      false,
    );
    expect(p.changes.some((c) => c.table === 'lists')).toBe(false);
    expect(tasks(p)).toHaveLength(3);
    expect(tasks(p)[0]).toMatchObject({ list_id: 'L', tag_ids: [expect.any(String), 'T'] });
  });
  it('still knows a list whose emoji was replaced by a picked icon', () => {
    const p = plan(file({ 'List Name': '🏠Home', Title: 'a', taskId: '1' }), null, {
      ...here,
      lists: [{ id: 'L', name: 'Home', icon: 'rocket' }] as never,
    });
    expect(p.changes.filter((c) => c.table === 'lists')).toEqual([]);
    expect(tasks(p)[0]!.list_id).toBe('L');
  });
  it('makes sections only where a list really has several', () => {
    const p = plan(
      file(
        { 'List Name': 'A', Title: 'x', 'Column Name': 'Now', taskId: '1' },
        { 'List Name': 'A', Title: 'y', 'Column Name': 'Later', taskId: '2' },
      ),
    );
    expect(
      p.changes.filter((c) => c.table === 'sections').map((c) => (c.patch as { name: string }).name),
    ).toEqual(['Now', 'Later']);
  });
  it('adds habits, check-ins, focus, big days, templates and settings', () => {
    const p = plan(
      text,
      readExtras(
        JSON.stringify({
          app: 'ticktick-extras',
          version: 1,
          saved_at: '2026-12-25',
          lists: [
            {
              id: '5ba3e3d753c24db00e47f70d',
              name: '🏠HOME',
              color: '#63C5D2',
              sortOrder: 1,
              viewMode: 'kanban',
            },
          ],
          habits: [
            {
              id: '67956cee4796112f37fae749',
              name: 'Floss',
              color: null,
              sortOrder: 1,
              status: 0,
              encouragement: null,
              type: 'Real',
              goal: 2,
              step: 1,
              unit: 'Count',
              repeatRule: 'RRULE:FREQ=DAILY;INTERVAL=1',
              reminders: ['22:00'],
              sectionId: null,
              targetDays: 0,
              createdTime: '2025-01-25T23:30:00+0000',
            },
          ],
          checkins: [
            {
              habitId: '67956cee4796112f37fae749',
              stamp: 20260102,
              time: null,
              opTime: '2026-01-02T20:00:00+0000',
              value: 2,
              goal: 2,
              status: 2,
            },
          ],
          focuses: [
            {
              id: '5bff0c6aaf6471292ba2c40e',
              type: 1,
              startTime: '2026-01-02T08:00:00+0000',
              endTime: '2026-01-02T09:00:00+0000',
              duration: 3_000_000,
              note: null,
              added: null,
              title: 'Water plants',
            },
          ],
          countdowns: [
            {
              id: '681f03db73a2e0302bca4cb6',
              type: 3,
              name: 'Us',
              date: 20250617,
              ignoreYear: false,
              showAge: false,
              repeatFlag: 'RRULE:FREQ=YEARLY;INTERVAL=1',
              reminders: ['TRIGGER:-P6DT15H0M0S'],
              remark: null,
              createdTime: '2025-05-10T07:45:03+0000',
            },
          ],
          templates: [{ title: 'Trip', content: '- [ ] Socks' }],
          settings: { theme: 'dark', defaultList: '🏠HOME', timedReminders: ['-PT5M'], pomoWork: 20 },
        }),
      ),
    );
    const row = (t: string) => p.changes.find((c) => c.table === t)!.patch as Record<string, unknown>;
    expect(row('lists')).toMatchObject({
      id: '00000000-5ba3-e3d7-53c2-4db00e47f70d',
      icon: '🏠',
      name: 'HOME',
      color: '#63C5D2',
      view_mode: 'board',
    });
    expect(row('habits')).toMatchObject({
      kind: 'amount',
      goal: 2,
      start_date: '2025-01-26',
      archived_at: null,
    });
    expect(row('habit_checkins')).toMatchObject({ day: '2026-01-02', status: 2, habit_id: row('habits').id });
    expect(row('focus_sessions')).toMatchObject({
      kind: 'stopwatch',
      pause_seconds: 600,
      task_id: tasks(p)[0]!.id,
    });
    expect(row('countdowns')).toMatchObject({
      kind: 'anniversary',
      day: '2025-06-17',
      reminders: ['-P6DT15H0M0S'],
    });
    expect(p.prefs).toMatchObject({
      theme: 'dark',
      defaultList: row('lists').id,
      timedReminders: ['-P0DT0H5M0S'],
      pomo: { work: 20, short: 5 },
    });
  });
});
