import { type Block, spread } from './calendar';
import { dayKey, hasDuration, lastDay, startDay } from './dates';
import type { Area } from './planner';
import type { Meeting, Reading } from './screenshot';
import type { Task } from './types';
import { fold } from './views';

/** A meeting that can be told apart from the others: its picture, and its place in it. */
export type Named = Meeting & { id: string };
/** Something in SmartDay on one day. A whole one has a day but no time. */
export type Known = Block & { whole: boolean };
/** A meeting in the picture, and what SmartDay knows about it. */
export type Found = {
  meeting: Named;
  /**
   * new: not in SmartDay. same: there already. moved: there at another time.
   * elsewhere: there at another time, but not to be moved: a repeating or finished task, or not a meeting.
   * maybe: there at the same time with another title, or that day with a similar one. over: it has ended. cancelled: the picture says so.
   */
  state: 'new' | 'same' | 'moved' | 'elsewhere' | 'maybe' | 'over' | 'cancelled';
  block: Known | null;
};
/** A meeting in SmartDay that the picture should show, but does not, or shows as cancelled. */
export type Gone = { block: Known; cancelled: boolean };

/** Times are read off hour lines, so a few minutes make no difference. */
const CLOSE = 15;
const PREFIX = /^((canceled|cancelled|odwolane|updated|fw|fwd|re)\s*:\s*)+/;
const words = (title: string) =>
  fold(title)
    .replace(PREFIX, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
/**
 * The same title, also with an icon or its words in another order. When loose, also one that is cut off,
 * says a little more or differs in a word: enough for two that take place at the same time.
 */
export function alike(a: string, b: string, loose = false): boolean {
  const [x, y] = [words(a), words(b)].sort((p, q) => p.length - q.length) as [string, string];
  if (!x) return false;
  const [few, many] = [new Set(x.split(' ')), new Set(y.split(' '))];
  const shared = [...few].filter((w) => many.has(w)).length;
  const all = few.size + many.size - shared;
  if (shared === all || !loose) return shared === all;
  return (x.length >= 5 && y.startsWith(x)) || (shared === few.size && shared > 1) || shared / all > 0.6;
}

const near = (m: Meeting, b: Block) =>
  m.day === b.day &&
  Math.abs(m.from - b.from) < CLOSE &&
  (!hasDuration(b.task) || Math.abs(m.to - b.to) < CLOSE);

/** Several pictures as one list, in order of time. What two of them show counts once. */
export function together(readings: Reading[]): Named[] {
  const all: Named[] = [];
  for (const m of readings.flatMap((r, p) => r.meetings.map((x, i) => ({ ...x, id: `${p}.${i}` })))) {
    const twin = all.some(
      (o) => o.day === m.day && Math.abs(o.from - m.from) < CLOSE && alike(o.title, m.title, true),
    );
    if (!twin) all.push(m);
  }
  return all.sort((a, b) => a.day.localeCompare(b.day) || a.from - b.from || a.to - b.to);
}

/** Holds the meetings of a picture against the tasks. */
export function compare(
  meetings: Named[],
  readings: Reading[],
  tasks: Task[],
  areaOf: (t: Task) => Area,
  now: Date,
): { found: Found[]; gone: Gone[] } {
  const days = [...new Set([...readings.flatMap((r) => r.days), ...meetings.map((m) => m.day)])].sort();
  if (!days.length) return { found: [], gone: [] };
  const today = dayKey(now);
  const minute = now.getHours() * 60 + now.getMinutes();
  const over = (day: string, to: number) => day < today || (day === today && to <= minute);
  const isMeeting = (b: Known) => areaOf(b.task) === 'meeting';
  // What is finished counts as well: a meeting that was ticked off is still in SmartDay.
  const at = tasks
    .filter((t) => t.kind !== 'note')
    .map((t) => (t.start_at ? t : { ...t, start_at: t.due_at }))
    .filter((t) => t.status === 0 || days.includes(startDay(t) ?? ''));
  const { blocks, bars } = spread(at, days[0]!, days.at(-1)!);
  const known: Known[] = [
    ...blocks.map((b) => ({ ...b, whole: false })),
    ...bars.flatMap((b) =>
      days
        .filter((day) => b.task.all_day && day >= b.from && day <= b.to)
        .map((day) => ({ ...b, key: `${b.key}/${day}`, day, from: 0, to: 1440, whole: true })),
    ),
  ].filter((b) => days.includes(b.day));
  /** One that others may have moved. A repeating or finished one stays as it is. */
  const free = (b: Known) =>
    isMeeting(b) &&
    b.task.status === 0 &&
    !b.task.repeat_rule &&
    (!b.whole || startDay(b.task) === lastDay(b.task));

  // The best pairs first: the same time, the same day, another day, and last what only might be the same.
  type Pair = { i: number; b: Known; cost: number; maybe?: boolean };
  const pairs = meetings.flatMap((m, i) =>
    known.flatMap((b): Pair[] => {
      const close = !b.whole && near(m, b);
      const vague = m.unclear.includes('title');
      const sameDay = m.day === b.day;
      const same = alike(m.title, b.task.title, close || vague);
      if (same && close) return [{ i, b, cost: 0 }];
      if (same && sameDay) return [{ i, b, cost: b.whole ? 2 : 1 + Math.abs(m.from - b.from) / 1440 }];
      if (same && !b.whole && free(b) && !over(b.day, b.to)) return [{ i, b, cost: 4 }];
      if (m.cancelled || !isMeeting(b)) return [];
      if (close) return [{ i, b, cost: vague ? 3 : 5, maybe: !vague }];
      return sameDay && alike(m.title, b.task.title, true) ? [{ i, b, cost: 6, maybe: true }] : [];
    }),
  );
  const pairOf = new Map<number, Pair>();
  const taken = new Set<string>();
  for (const p of pairs.sort((x, y) => x.cost - y.cost)) {
    if (pairOf.has(p.i) || taken.has(p.b.key)) continue;
    pairOf.set(p.i, p);
    taken.add(p.b.key);
  }

  const asked = (b: Known) => isMeeting(b) && b.task.status === 0 && !b.ghost && !b.whole;
  const gone: Gone[] = [];
  const found = meetings.flatMap((meeting, i): Found[] => {
    const { b: block = null, maybe } = pairOf.get(i) ?? {};
    const is = (state: Found['state']) => [{ meeting, state, block }];
    if (meeting.cancelled) {
      if (!block || !asked(block)) return is('cancelled');
      gone.push({ block, cancelled: true });
      return [];
    }
    if (block && !maybe && !block.whole && near(meeting, block)) return is('same');
    if (over(meeting.day, meeting.to)) return is('over');
    if (!block) return is('new');
    return is(maybe ? 'maybe' : free(block) ? 'moved' : 'elsewhere');
  });
  const shown = (b: Known) =>
    readings.some(
      (r) => r.days.includes(b.day) && (!r.hours || (b.from >= r.hours[0] && b.from < r.hours[1])),
    );
  for (const block of known)
    if (asked(block) && !taken.has(block.key) && !over(block.day, block.to) && shown(block))
      gone.push({ block, cancelled: false });
  return { found, gone };
}
