/** What passes between the app and the server function that has Claude help with a plan. */
import type { Trouble as NoReply } from './chat';

export type Trouble = NoReply;
/** A task that does not say how long it takes. */
export type Unsized = { task: string; title: string; list: string; checklist?: number };
/** One of the owner's own tasks with a length, to learn from. */
export type Example = { title: string; list: string; minutes: number };
export type Ask =
  | { kind: 'lengths'; tasks: Unsized[]; examples: Example[] }
  /** What the owner typed, and the plan it is about. */
  | { kind: 'request'; said: string; plan: string };
/** The lengths a guess can have; 0 when the title does not tell. */
export const LENGTHS = [0, 5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240];
export type Guessed = { lengths: { task: string; minutes: number }[] };

export const ANSWERS = ['done', 'drop', 'leave', 'focus', 'no_focus'] as const;
/** A sentence as Claude understood it. Tasks and requests go by short names, days by YYYY-MM-DD, times by HH:MM. */
export type Heard = {
  keep_free: { day: string; from: string; to: string }[];
  place: {
    task: string;
    days: string[];
    start: string | null;
    earliest: string | null;
    latest: string | null;
  }[];
  lengths: { task: string; minutes: number }[];
  answers: { task: string; answer: (typeof ANSWERS)[number] }[];
  limits: { day: string; part: 'work' | 'private'; percent: number }[];
  pause: number | null;
  replaces: string[];
  is_question: boolean;
  not_possible: string | null;
};
