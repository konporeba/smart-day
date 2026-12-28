// Development only: made-up data for trying the interface without an account (open /?demo).
import type { Ask as Assist, Filed, Improved, Noted, Place, Smaller, Tidied } from '@/lib/assist';
import type { Block, Message, Reply } from '@/lib/chat';
import { addDays, allDayIso, fromDay, today, weekday } from '@/lib/dates';
import { build, db, newId } from '@/lib/db';
import type { Listing, Meeting, Wish } from '@/lib/notetaker';
import type { Ask, Guessed, Heard } from '@/lib/planning';
import type { Reading } from '@/lib/screenshot';
import type { Priority, Task } from '@/lib/types';
import { fold } from '@/lib/views';

export const DEMO_ID = '00000000-0000-4000-a000-000000000001';
export async function seedDemo() {
  if (await db.rows('tasks').count()) return;
  const now = today();
  const at = (day: string, h: number, m = 0) => {
    const d = fromDay(day);
    d.setHours(h, m);
    return d.toISOString();
  };
  const [home, work, garden, meetings] = [
    ['Home', '#2bb8a6', '🏡'],
    ['Studio', '#9b7cf0', '🎨'],
    ['Garden', '#8dbb4a', '🌿'],
    ['Meetings', '#5b9bf0', '👥'],
  ].map(([name, color, icon], i) => build('lists', { name, color, icon, sort_order: i })) as [
    ReturnType<typeof build<'lists'>>,
    ReturnType<typeof build<'lists'>>,
    ReturnType<typeof build<'lists'>>,
    ReturnType<typeof build<'lists'>>,
  ];
  const tags = [
    ['errand', '#f59a5b'],
    ['deep work', '#5b9bf0'],
    ['family', '#ec7fb4'],
  ].map(([name, color], i) => build('tags', { name, color, sort_order: i }));
  const sections = [
    build('sections', { name: 'Ideas', list_id: work.id, sort_order: 1 }),
    build('sections', { name: 'In progress', list_id: work.id, sort_order: 2 }),
  ];
  const t = (
    title: string,
    list_id: string | null,
    day: string | null,
    priority: Priority,
    more: Partial<Task> = {},
  ) =>
    build('tasks', {
      title,
      list_id,
      priority,
      created_at: at(addDays(now, -30), 9),
      ...(day && { start_at: allDayIso(day), due_at: allDayIso(day) }),
      ...more,
    });
  /** The workday this many workdays from now; 0 is today, or the next one. */
  const workday = (n: number) => {
    let day = now;
    while (weekday(day) > 4 || n-- > 0) day = addDays(day, 1);
    return day;
  };
  const meet = (title: string, n: number, h: number, minutes: number) =>
    t(title, meetings.id, null, 0, {
      all_day: false,
      start_at: at(workday(n), h),
      due_at: at(workday(n), h, minutes),
    });
  const parent = t('Plan the spring workshop', work.id, addDays(now, 2), 5, {
    content: 'Room for **twelve** people.\n\n- [x] Pick a date\n- [ ] Ask about chairs',
    section_id: sections[1]!.id,
    tag_ids: [tags[1]!.id],
    progress: 25,
  });
  /** A topic from several meetings, with steps that other people do. */
  const topic = t('Autumn exhibition', work.id, null, 3, { tag_ids: [tags[1]!.id] });
  const step = (title: string, who: string | null, day: string | null, more: Partial<Task> = {}) =>
    t(title, work.id, day, 0, {
      ...{ parent_id: topic.id, content: 'From “Studio round”, 24 Dec' },
      ...(who && { waiting_for: who }),
      ...more,
    });
  const tasks = [
    topic,
    step('Send the floor plan', 'Austin', now),
    step('Confirm the insurance for the paintings', 'Marta', addDays(now, 2)),
    step('Choose the opening date', null, addDays(now, 1)),
    step('Ask three printers for a price', 'Austin', null, {
      status: 2,
      completed_at: at(addDays(now, -1), 12),
    }),
    t('Bring back the ladder', home.id, workday(3), 0, {
      ...{ waiting_for: 'Tomek', content: 'From “Garden day”, 20 Dec' },
    }),
    parent,
    t('Write the invitation', work.id, addDays(now, 1), 3, { parent_id: parent.id }),
    t('Book the room', work.id, now, 5, { parent_id: parent.id }),
    t('Return the library books', home.id, addDays(now, -2), 3, { tag_ids: [tags[0]!.id] }),
    t('Fix the kitchen tap', home.id, addDays(now, -1), 1),
    t('Water the seedlings', garden.id, now, 1, {
      repeat_rule: 'FREQ=DAILY;INTERVAL=2',
      all_day: false,
      start_at: at(now, 8),
      due_at: at(now, 8, 20),
      reminders: ['PT0S'],
    }),
    t('Call with Marta', work.id, now, 3, {
      all_day: false,
      start_at: at(now, 15),
      due_at: at(now, 15, 45),
      tag_ids: [tags[1]!.id],
    }),
    t('Sketch the poster', work.id, now, 0, {
      all_day: false,
      start_at: at(now, 15, 15),
      due_at: at(now, 16, 30),
      section_id: sections[0]!.id,
    }),
    t('Pack for the mountains', home.id, addDays(now, 3), 5, {
      kind: 'checklist',
      items: ['Boots', 'Map', 'Thermos'].map((title, i) => ({ id: newId(), title, done: i === 0 })),
    }),
    t('Weekend trip', home.id, null, 1, {
      start_at: allDayIso(addDays(now, 4)),
      due_at: allDayIso(addDays(now, 6)),
      tag_ids: [tags[2]!.id],
    }),
    meet('Team stand-up', 0, 9, 30),
    meet('Quarterly review', 1, 14, 60),
    meet('Supplier workshop', 1, 10, 90),
    meet('Budget talk', 2, 11, 60),
    // An overlap after the days that Plan shows.
    meet('Supplier visit', 6, 10, 60),
    t('Review the contract', work.id, now, 1, {
      all_day: false,
      start_at: at(workday(6), 10, 30),
      due_at: at(workday(6), 11, 30),
    }),
    t('Budget draft', work.id, workday(0), 3, { estimate_minutes: 120 }),
    t('Answer the tender', work.id, workday(1), 5, { estimate_minutes: 180 }),
    t('Expense report', work.id, workday(1), 0, { estimate_minutes: 90 }),
    t('Write the onboarding guide', work.id, workday(1), 1, { estimate_minutes: 120 }),
    t('Prepare the yearly slides', work.id, addDays(now, 13), 5, { progress: 10 }),
    t('Call the insurance', home.id, workday(1), 0),
    t('Learn to bake rye bread', null, null, 0),
    t('Return books to the library', null, null, 0, { created_at: at(addDays(now, -20), 9) }),
    t('Kupić cebulki tulipanów', null, null, 0),
    t('Order canvas for the poster', null, null, 0),
    t('Tickets for the summer fair', null, null, 0, { created_at: at(addDays(now, -170), 9) }),
    t('Sort the photos from the old phone', home.id, null, 0, { created_at: at(addDays(now, -150), 9) }),
    t('Paint colours that worked', home.id, null, 0, { kind: 'note', content: 'Hall: warm white' }),
    ...Array.from({ length: 40 }, (_, i) =>
      t(
        `Finished thing ${i + 1}`,
        [home.id, work.id, garden.id][i % 3]!,
        addDays(now, -(i % 20)),
        ([0, 1, 3, 5] as const)[i % 4]!,
        { status: 2, completed_at: at(addDays(now, -(i % 20)), 9 + (i % 9)) },
      ),
    ),
  ];
  /** Put off by one day on each of the last days before today. */
  const postponed = (title: string, times: number, ask?: string) => {
    const task = tasks.find((x) => x.title === title)!;
    const due = task.due_at!.slice(0, 10);
    return Array.from({ length: times }, (_, i) =>
      build('task_events', {
        task_id: task.id,
        action: 'date',
        detail: { from: addDays(due, i - times), to: addDays(due, i + 1 - times), ...(ask && { ask }) },
        created_at: at(addDays(now, i - times), 18),
      }),
    );
  };
  const evening = build('habit_sections', { name: 'Evening', sort_order: 1 });
  const habits = [
    build('habits', { name: 'Stretch', color: '#3fbf85', icon: '🧘', sort_order: 1 }),
    build('habits', {
      name: 'Glasses of water',
      color: '#5b9bf0',
      icon: '💧',
      kind: 'amount',
      goal: 8,
      unit: 'glasses',
      sort_order: 2,
    }),
    build('habits', {
      name: 'Read',
      color: '#9b7cf0',
      icon: '📖',
      section_id: evening.id,
      kind: 'amount',
      goal: 20,
      step: 5,
      unit: 'pages',
      sort_order: 3,
    }),
  ];
  const checkins = habits.flatMap((h, n) =>
    Array.from({ length: 30 }, (_, i) => i)
      .filter((i) => i > 0 && (i + n) % 4)
      .map((i) =>
        build('habit_checkins', {
          habit_id: h.id,
          day: addDays(now, -i),
          value: h.goal,
          goal: h.goal,
          status: 2,
        }),
      ),
  );
  await db.transaction('rw', db.tables, async () => {
    await Promise.all([
      db.rows('lists').bulkAdd([home, work, garden, meetings]),
      db.rows('tags').bulkAdd(tags),
      db.rows('sections').bulkAdd(sections),
      db.rows('tasks').bulkAdd(tasks.map((x, i) => ({ ...x, sort_order: i * 1024 }))),
      db
        .rows('task_events')
        .bulkAdd([
          ...postponed('Return the library books', 4),
          ...postponed('Fix the kitchen tap', 2),
          ...postponed('Book the room', 3),
          ...postponed('Sketch the poster', 6),
          ...postponed('Pack for the mountains', 1),
          ...postponed('Send the floor plan', 2, 'Austin'),
        ]),
      db.rows('habit_sections').add(evening),
      db.rows('habits').bulkAdd(habits),
      db.rows('habit_checkins').bulkAdd(checkins),
      db.rows('focus_sessions').bulkAdd(
        Array.from({ length: 12 }, (_, i) =>
          build('focus_sessions', {
            start_at: at(addDays(now, -i), 10),
            end_at: at(addDays(now, -i), 10, 25),
            title: 'Sketch the poster',
            task_id: tasks.find((x) => x.title === 'Sketch the poster')?.id ?? null,
          }),
        ),
      ),
    ]);
  });
}

/** What any picture "shows" here: a work week that differs a little from the demo's meetings. */
export async function demoReading(from: string): Promise<Reading> {
  await new Promise((done) => setTimeout(done, 1200));
  let day = from;
  while (weekday(day) > 4) day = addDays(day, 1);
  const days: string[] = [];
  for (; days.length < 3; day = addDays(day, 1)) if (weekday(day) < 5) days.push(day);
  const seen = (
    title: string,
    on: number,
    start: number,
    end: number,
    more: Partial<Reading['meetings'][number]> = {},
  ) => ({
    ...{ title, place: null, day: days[on]!, from: start * 60, to: end * 60, cancelled: false, unclear: [] },
    at: [0.05 + (0.95 * (on + 1)) / 3, 0.18 + (0.82 * (start - 8)) / 9] as [number, number],
    ...more,
  });
  return {
    days,
    dated: true,
    hours: [480, 1020],
    meetings: [
      seen('Team stand-up', 0, 9, 9.5),
      seen('Safety briefing', 0, 13, 13.5, { place: 'Room 4' }),
      seen('Quarterly review', 1, 15, 16),
      seen('1:1 with Ewa', 1, 16, 16.75, { unclear: ['time'], place: 'Microsoft Teams' }),
      seen('Budget talk', 2, 11, 12, { cancelled: true }),
      seen('Project kick-off', 2, 13, 14.5),
    ],
    folded: [days[2]!],
  };
}

/** A made-up answer from the web, in a conversation about a task. */
export async function demoSearch(
  messages: Message[],
  onText: (text: string) => void,
  onDoing: (what: string) => void,
  signal: AbortSignal,
): Promise<Reply> {
  const wait = (ms: number) =>
    new Promise<void>((done, stop) => {
      const t = setTimeout(done, ms);
      signal.addEventListener('abort', () => (clearTimeout(t), stop(new Error('stopped'))), { once: true });
    });
  const question = fold(String(messages.at(-1)!.content.at(-1)!.text));
  await wait(500);
  if (/fail/.test(question)) throw new TypeError('demo');
  const pages = [
    ['https://www.example.com/canvas/50x70', 'Cotton canvas 50 x 70 cm, primed'],
    ['https://art.example.org/shop/linen', 'Linen canvas by the metre'],
    ['https://prints.example.net/prices', 'Printing on canvas: prices'],
  ].map(([url, title]) => ({ url, title }));
  const text = (words: string, ...from: number[]): Block => ({
    ...{ type: 'text', text: words },
    ...(from.length && {
      citations: from.map((n) => ({ type: 'web_search_result_location', ...pages[n]! })),
    }),
  });
  const searches = ['canvas for a poster 50x70 price', 'printing on canvas'].map((query): Block => {
    return { type: 'server_tool_use', id: newId(), name: 'web_search', input: { query } };
  });
  const answer = /thank|short/.test(question)
    ? [text('**Take the cotton one.** It is ready to paint on and arrives before Monday.')]
    : [
        text('**The primed cotton canvas fits best.** Three options:\n\n- **Cotton, primed:** '),
        text('49 zł for 50 x 70 cm, delivered in two days', 0),
        text('.\n- **Linen by the metre:** '),
        text('120 zł, and you stretch it yourself', 1),
        text('.\n- **Print on canvas:** '),
        text('from 89 zł, ready in a week.', 2, 0),
        text('\n\nThe prices are from December. I found no date for the print offer.'),
      ];
  for (const { input } of answer.length > 1 ? searches : []) {
    onText('Let me look that up. ');
    await wait(300);
    onDoing(`Searching for “${(input as { query: string }).query}”`);
    await wait(900);
  }
  for (const word of answer
    .map((b) => String(b.text))
    .join('')
    .split(/(?<=\s)/)) {
    await wait(18);
    onText(word);
  }
  const found = searches.flatMap((b) => [
    text('Let me look that up.'),
    b,
    { type: 'web_search_tool_result', tool_use_id: b.id, content: pages },
  ]);
  return { content: [...(answer.length > 1 ? found : []), ...answer], more: false, tokens: 0 };
}

/** Made-up answers, so that the demo needs no account and no key. The lookups in between are real. */
export async function demoReply(
  messages: Message[],
  onText: (text: string) => void,
  signal: AbortSignal,
): Promise<Reply> {
  const wait = (ms: number) =>
    new Promise<void>((done, stop) => {
      const t = setTimeout(done, ms);
      signal.addEventListener('abort', () => (clearTimeout(t), stop(new Error('stopped'))), { once: true });
    });
  const start = messages.findLastIndex((m) => m.content.some((b) => b.type === 'text' && m.role === 'user'));
  const question = fold(String(messages[start]!.content.at(-1)!.text));
  /** What the lookups for this question brought so far. */
  const found = messages
    .slice(start + 1)
    .flatMap((m) =>
      m.role === 'user' ? m.content.map((b) => ({ failed: b.is_error, text: String(b.content) })) : [],
    );
  const result = (i: number) => JSON.parse(found[i]!.text);
  const call = (name: string, input: object): Block => ({ type: 'tool_use', id: newId(), name, input });
  const now = today();
  const rows = (tasks: { id: string }[]) => tasks.map((t) => `[[${t.id}]]`).join('\n');
  const ask = async (...content: Block[]): Promise<Reply> => {
    await wait(700);
    return { content, more: true, tokens: 0 };
  };
  const say = async (text: string): Promise<Reply> => {
    await wait(500);
    for (const word of text.split(/(?<=\s)/)) {
      await wait(18);
      onText(word);
    }
    return { content: [{ type: 'text', text }], more: false, tokens: 0 };
  };
  const step = found.length;
  if (/fail/.test(question)) throw new TypeError('demo');
  if (/week|free|full/.test(question)) {
    const to = addDays(now, 4);
    if (!step)
      return ask(call('look_at_days', { from: now, to }), call('find_tasks', { postponed: true, limit: 3 }));
    type Day = { day: string; work: { percent: number } | 'day off' };
    const share = (d: Day) => (d.work === 'day off' ? 0 : Number(d.work.percent) || 0);
    const top = (result(0).days as Day[]).reduce((a, b) => (share(b) > share(a) ? b : a));
    const name = fromDay(top.day.slice(4)).toLocaleDateString('en-GB', { weekday: 'long' });
    const more = share(top) > 100 ? 'More work is planned than fits.' : 'Leave it some air.';
    return say(
      `**${name} is the fullest day,** at ${share(top)}% of your work time. ${more}\n\n[[days ${now} ${to}]]\n\nThree tasks keep slipping:\n\n${rows(result(1).tasks)}`,
    );
  }
  if (/wait/.test(question)) {
    if (!step) return ask(call('find_tasks', { waiting: true, limit: 7 }));
    const { tasks, total } = result(0);
    return say(
      `**${total} tasks wait for others.** Ask ${tasks[0].waiting_for} first: that one is due for a check.\n\n${rows(tasks)}`,
    );
  }
  if (/slip|postpon/.test(question)) {
    if (!step) return ask(call('find_tasks', { postponed: true, limit: 3 }));
    const { tasks } = result(0);
    return say(
      `Three tasks. **[[${tasks[0].id}]] is the one to rethink:** you have moved it ${tasks[0].postponed} times.\n\n${rows(tasks)}`,
    );
  }
  if (/tap|move/.test(question)) {
    if (!step) return ask(call('find_tasks', { text: 'kitchen tap' }));
    const task = result(0).tasks[0].id;
    // In work hours at first, which the app refuses.
    let day = addDays(now, 1);
    while (weekday(day) > 4) day = addDays(day, 1);
    const move = { kind: 'move', task, day, minutes: 60 };
    if (step === 1) return ask(call('suggest_changes', { changes: [{ ...move, start: '10:00' }] }));
    if (step === 2) {
      const [on, start] = result(1).refused[0].free[0].split(' ');
      return ask(call('suggest_changes', { changes: [{ ...move, day: on, start }] }));
    }
    return say('I suggest the first free hour after work, so it no longer waits for a weekend.');
  }
  if (/tag|detail/.test(question)) {
    if (!step) return ask(call('find_tasks', { text: 'library' }), call('find_tasks', { text: 'tap' }));
    if (step === 2) {
      const [books, tap] = [result(0).tasks[0].id, result(1).tasks[0].id];
      const day = addDays(now, 1);
      return ask(
        call('suggest_changes', {
          changes: [
            { kind: 'edit', task: books, add_tags: ['family'], remove_tags: ['errand'] },
            { kind: 'move', task: tap, day, start: '18:30', user_chose_time: true },
            {
              ...{ kind: 'edit', task: tap, title: 'Fix the dripping kitchen tap', add_tags: ['errand'] },
              notes: 'Turn the **water off** first. The valve is under the sink.',
              add_items: ['Buy a washer', 'Find the pliers'],
              ...{ add_subtasks: ['Ask Marek for his tools'], reminders: ['0m', '1h'] },
            },
          ],
        }),
      );
    }
    return say('**Both are ready to change.** The tap gets a time, and all it needs.');
  }
  if (/tidy|overdue/.test(question)) {
    if (!step) return ask(call('find_tasks', { postponed: true, limit: 4 }));
    const [a, b, c] = result(0).tasks;
    const day = addDays(now, 7);
    if (step === 1)
      return ask(
        call('suggest_changes', {
          changes: [
            { kind: 'drop', task: a.id },
            { kind: 'move', task: b.id, day },
            { kind: 'complete', task: c.id },
            {
              kind: 'add',
              title: 'Buy a washer for the tap',
              list: 'Home',
              day,
              start: '18:00',
              user_chose_time: true,
            },
          ],
        }),
      );
    return say('**Four small steps clear the backlog.** Take out any you do not agree with.');
  }
  if (!step) return ask(call('find_tasks', { overdue: true }));
  const { tasks, total } = result(0);
  return say(
    total
      ? `**Begin with [[${tasks[0].id}]].** It has waited the longest, and it is quick.\n\n${rows(tasks.slice(0, 4))}\n\n[[plan]]`
      : 'Nothing is overdue.',
  );
}

/** Made-up help with a plan. It knows only a few sentences; the plan that comes of them is real. */
export async function demoHelp(ask: Ask): Promise<Heard | Guessed> {
  await new Promise((done) => setTimeout(done, 900));
  if (ask.kind === 'lengths') {
    const typical: [RegExp, number][] = [
      [/insurance|call/, 15],
      [/books|room/, 20],
      [/tap|plan/, 60],
      [/invitation/, 45],
    ];
    return {
      lengths: ask.tasks.map((t) => ({
        task: t.task,
        minutes: typical.find(([r]) => r.test(fold(t.title)))?.[1] ?? 0,
      })),
    };
  }
  const said = fold(ask.said);
  if (/fail/.test(said)) throw new TypeError('demo');
  const none: Heard = {
    ...{ keep_free: [], place: [], lengths: [], answers: [], limits: [], pause: null, replaces: [] },
    ...{ is_question: false, not_possible: null },
  };
  if (/^(why|how|when|what)\b/.test(said)) return { ...none, is_question: true };
  const days = [...ask.plan.split('\n')[1]!.matchAll(/(\w{3}) (\d{4}-\d\d-\d\d)/g)];
  const on = days.slice(1, 8).filter(([, name]) => new RegExp(`\\b${name}`, 'i').test(said));
  const parts: [RegExp, string, string][] = [
    [/morning/, '08:00', '12:00'],
    [/afternoon/, '12:00', '17:00'],
    [/evening/, '17:00', '22:00'],
  ];
  const [, from, to] = parts.find(([r]) => r.test(said)) ?? [null, null, null];
  const tasks = ask.plan
    .split('\n')
    .filter((l) => l.startsWith('{'))
    .map((l) => JSON.parse(l) as { id: string; title: string })
    .filter((t) =>
      fold(t.title)
        .split(' ')
        .some((w) => w.length > 4 && said.includes(w)),
    );
  const [task] = tasks;
  const list = [...new Map(on.map((d) => [d[1], d[2]!])).values()];
  const minutes = Number(/(\d+) min/.exec(said)?.[1] ?? 0);
  const clock = /\bat (\d\d?)(?::(\d\d))?/.exec(said);
  if (/free/.test(said))
    return { ...none, keep_free: list.map((day) => ({ day, from: from ?? '00:00', to: to ?? '24:00' })) };
  if (/light|easy/.test(said))
    return { ...none, limits: list.map((day) => ({ day, part: 'work' as const, percent: 60 })) };
  if (/between/.test(said)) return { ...none, pause: minutes || 15 };
  if (/never mind|forget/.test(said)) return { ...none, replaces: ['r1'] };
  if (task && /done|already/.test(said)) return { ...none, answers: [{ task: task.id, answer: 'done' }] };
  if (task && minutes) return { ...none, lengths: [{ task: task.id, minutes }] };
  if (task && list.length) {
    const start = clock ? `${clock[1]!.padStart(2, '0')}:${clock[2] ?? '00'}` : null;
    return { ...none, place: [{ task: task.id, days: list, start, earliest: from, latest: to }] };
  }
  return { ...none, not_possible: 'The demo knows only a few sentences, and this is not one of them.' };
}

/** Made-up help with tasks. It knows a few words, in English and in Polish. */
export async function demoAssist(ask: Assist): Promise<Filed | Improved | Smaller | Tidied | Noted> {
  await new Promise((done) => setTimeout(done, 1100));
  if (ask.kind === 'steps') return demoSteps(ask);
  const text = fold(ask.kind === 'file' || ask.kind === 'tidy' ? ask.tasks[0]!.title : ask.task.title);
  if (/fail/.test(text)) throw new TypeError('demo');
  const emoji = (title: string) => {
    const signs: [RegExp, string][] = [
      [/dent/, '🦷'],
      [/kup|buy|milk|mlek/, '🛒'],
      [/poster/, '🎨'],
    ];
    return /^\p{Extended_Pictographic}/u.test(title)
      ? title
      : `${signs.find(([r]) => r.test(fold(title)))?.[1] ?? '📌'} ${title[0]!.toUpperCase()}${title.slice(1)}`;
  };
  const keywords = /dent/.test(text) ? ['stomatolog', 'zęby', 'wizyta', 'dentist'] : ['errand', 'plan'];
  if (ask.kind === 'improve')
    return {
      title: emoji(text.includes('poster') ? 'Draw two drafts of the poster' : `Finish: ${ask.task.title}`),
      keywords,
      notes:
        'Done when **two drafts** are ready to show.\n\n- Which size does the printer need?\n- Use the colours of the last one.',
      checklist: ['Collect three examples', 'Draw a rough version by hand', 'Choose the better one'],
    };
  if (ask.kind === 'smaller')
    return {
      step: text.includes('poster') ? 'Sketch three rough layouts on one sheet' : `Open “${ask.task.title}”`,
      minutes: 15,
      reason: 'Three quick sketches decide the layout, and the rest is easier to begin.',
      let_go: false,
    };
  const places: [RegExp, string][] = [
    [/tulip|seed|garden|ogrod|kwiat|podla/, 'Garden'],
    [/poster|canvas|slides|report|client|raport|klient/, 'Studio'],
    [/book|tap|photo|bread|clean|milk|mlek|dent|dom|kup|sprzat/, 'Home'],
  ];
  const named = (all: Place[], name: string | undefined) => all.find((x) => x.name === name)?.id ?? null;
  const put = (title: string) => {
    const said = fold(title);
    return {
      list: named(ask.lists, places.find(([r]) => r.test(said))?.[1]),
      tags: /book|buy|kup|order|return/.test(said) ? [named(ask.tags, 'errand')].flatMap((x) => x ?? []) : [],
    };
  };
  if (ask.kind === 'file')
    return {
      tasks: ask.tasks.map((t) => ({
        ...{ task: t.task, ...put(t.title) },
        ...(ask.word && {
          ...{ title: emoji(t.title), keywords },
          notes: t.notes ? `${t.notes[0]!.toUpperCase()}${t.notes.slice(1)}.` : null,
        }),
        vague: !/\s/.test(t.title.trim()),
      })),
    };
  return {
    tasks: ask.tasks.map((t) => {
      const keep = { task: t.task, do: 'keep' as const, list: null, tags: [], why: '' };
      if (t.like) return { ...keep, do: 'drop' as const, why: `The same as “${t.like}”` };
      if (/fair/.test(fold(t.title))) return { ...keep, do: 'drop' as const, why: 'The summer is over' };
      const to = put(t.title);
      return to.list && to.list !== t.list
        ? { ...keep, do: 'file' as const, ...to, why: 'Like others in this list' }
        : keep;
    }),
  };
}
/** Takes the lines that name someone in brackets, as meeting recorders write them. */
function demoSteps(ask: Extract<Assist, { kind: 'steps' }>): Noted {
  const { notes } = ask.meeting;
  const known = ask.topics.find((t) => t.title === 'Autumn exhibition');
  const lines = [...notes.matchAll(/^\s*[-*]\s*\(([^)]+)\)\s*(.+?)\.?\s*$/gm)];
  const own = (who: string) => fold(who) === fold(ask.me);
  const alone = (title: string) => /ladder|dentist|holiday/i.test(title);
  const tag = (name: string) => ask.tags.filter((g) => g.name === name).map((g) => g.id);
  return {
    topics: [
      {
        ...{ id: 'n1', title: '🖨️ New catalogue', tags: [] },
        list: ask.lists.find((l) => l.name === 'Studio')?.id ?? null,
      },
    ],
    steps: lines.map(([, who, title]) => ({
      ...{ who: own(who!) ? 'me' : who!, title: title!, due: null, list: null },
      tags: tag(/ladder|printer/i.test(title!) ? 'errand' : 'deep work'),
      topic: alone(title!) ? null : /catalogue|print/i.test(title!) ? 'n1' : (known?.task ?? 'n1'),
      notes: /quote|price/i.test(title!) ? 'Two sizes were discussed: A4 and A5.' : null,
      checklist: /check/i.test(title!) ? ['The cover', 'The prices'] : [],
      matters: !/coffee/i.test(title!),
      same: known?.steps?.find((s) => fold(s.title) === fold(title!))?.task ?? null,
    })),
    done: (known?.steps ?? [])
      .filter((s) => /insurance/.test(s.title) && /insurance is (signed|confirmed)/i.test(notes))
      .map((s) => ({ task: s.task, why: 'The insurance is confirmed' })),
  };
}

export async function demoWispr(
  wish: Wish,
): Promise<Listing | (Meeting & { notes: string }) | { url: string }> {
  await new Promise((done) => setTimeout(done, 700));
  const at = (days: number, h: number) => {
    const d = fromDay(addDays(today(), -days));
    d.setHours(h);
    return d.toISOString();
  };
  const { NoMeetings } = await import('@/lib/wispr');
  const all: Meeting[] = [
    ['Garden day', at(0, 9), false],
    ['Catalogue and exhibition', at(1, 13), true],
    ['Studio round', at(3, 10), true],
    ['Yearly slides', at(12, 11), true],
    ['Talk with the printer', at(20, 15), true],
  ].map(([title, start, ready], i) => ({
    ...{ id: `m${i}`, title: String(title), start: String(start), ready: !!ready },
    link: `https://notes.wisprflow.ai/shared/demo-${i}`,
  }));
  if (wish.do === 'connect') {
    sessionStorage.setItem('demo-wispr', '1');
    return { url: '/meetings?wispr=yes&demo' };
  }
  if (wish.do === 'disconnect') sessionStorage.removeItem('demo-wispr');
  if (wish.do === 'meetings') {
    if (!sessionStorage.getItem('demo-wispr')) throw new NoMeetings('not-connected');
    return { meetings: all, me: 'Jo Miller' };
  }
  if (wish.do === 'notes')
    return {
      ...all.find((m) => m.id === wish.id)!,
      notes: [
        'The insurance is confirmed. Two print sizes are possible.',
        '### Next steps',
        '- (Speaker 1) Ask the printer for a quote for the catalogue.',
        '- (Austin) Send the floor plan.',
        '- (Austin) Measure the big wall for the posters.',
        '- (Jo Miller) Check the texts of the catalogue.',
        '- (Ela) Bring coffee for the next meeting.',
        '- (Jo Miller) Bring back the ladder from the attic.',
      ].join('\n'),
    };
  return { url: '' };
}
