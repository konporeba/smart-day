/** Finds open tasks that say nearly the same as a new one. All on this device, while the title is typed. */
import type { Task } from './types';
import { fold } from './views';

/** Words that say nothing about what a task is. Without accents, as `fold` leaves them. */
const SMALL = new Set(
  (
    'a an the to for of on in at by and or with from my our me it is do ' +
    'z ze w we na do od o po dla i oraz u za przy pod sie ten ta to mi moj moja moje sprawie'
  ).split(' '),
);
const kept = new WeakMap<Task, string[]>();
export const wordsOf = (title: string): string[] => [
  ...new Set(
    fold(title)
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w && !SMALL.has(w)),
  ),
];
const wordsIn = (t: Task) => {
  // A changed task is a new object, so what is kept here never gets old.
  if (!kept.has(t)) kept.set(t, wordsOf(t.title));
  return kept.get(t)!;
};
/**
 * Polish words change their ending: "zadzwonić" and "zadzwoń", "faktura" and "fakturę". Two words are the same
 * when most of the longer one is. Numbers have to be equal: invoice 12 is not invoice 13.
 */
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  if (/\d/.test(a + b)) return false;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  let same = 0;
  while (same < short.length && short[same] === long[same]) same += 1;
  return same >= 3 && same >= long.length * 0.6;
}
/** How alike two titles are, from 0 to 1. */
export function likeness(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const left = [...b];
  const both = a.filter((w) => {
    const i = left.findIndex((x) => sameWord(w, x));
    if (i >= 0) left.splice(i, 1);
    return i >= 0;
  }).length;
  const share = (2 * both) / (a.length + b.length);
  // One title within the other, such as "buy milk" and "buy milk and bread", is alike sooner than two titles
  // that each name something of their own, such as "call Anna about the car" and "call Marek about the car".
  return both === a.length || both === b.length ? share : share - 0.15;
}
const ALIKE = 0.75;

/** The open tasks a title repeats, the most alike first. */
export function twinsOf(title: string, tasks: Task[], but?: string): Task[] {
  const words = wordsOf(title);
  if (!words.length || fold(title).trim().length < 3) return [];
  return tasks
    .flatMap((t) => {
      const like = t.id === but || t.kind === 'note' ? 0 : likeness(words, wordsIn(t));
      return like >= ALIKE ? [{ t, like }] : [];
    })
    .sort((a, b) => b.like - a.like)
    .map((x) => x.t);
}
