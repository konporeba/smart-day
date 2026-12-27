/** What passes between the app and the server function that has Claude help with tasks. Tasks, lists and tags go by short names. */
import type { Trouble as NoReply } from './chat';

export type Trouble = NoReply;
/** A list (l1, l2…) or a tag (g1, g2…). */
export type Place = { id: string; name: string };
/** A task the owner has put away before, to learn from. */
/** Without `tags` when it has none: many tasks were just never given any. */
export type Past = { title: string; list: string | null; tags?: string[] };
export type New = { task: string; title: string; notes?: string };
export type Old = New & {
  list: string | null;
  tags: string[];
  /** The day it was added. */
  added: string;
  when?: string;
  postponed?: number;
  /** Another open task that says nearly the same. */
  like?: string;
};
/** One task with all it holds. */
export type Told = {
  title: string;
  list: string;
  tags?: string[];
  when?: string;
  notes?: string;
  /** Those it has for the search. */
  keywords?: string;
  checklist?: { title: string; done?: true }[];
  subtasks?: { title: string; done?: true }[];
};
type Shelves = { lists: Place[]; tags: Place[]; past: Past[] };
export type Ask =
  /** `word`: also give each a clear title, a better description and key words. */
  | ({ kind: 'file'; word?: true; tasks: New[] } & Shelves)
  | { kind: 'improve'; task: Told }
  | { kind: 'smaller'; today: string; task: Told & { added: string; postponed: number; first_due?: string } }
  | ({ kind: 'tidy'; today: string; tasks: Old[] } & Shelves);

/** The wording is there only when it was asked for. */
export type Worded = { title?: string | null; notes?: string | null; keywords?: string[] };
export type Filed = {
  tasks: ({ task: string; list: string | null; tags: string[]; vague: boolean } & Worded)[];
};
/** What is good as it is stays null or empty. */
export type Improved = Worded & { checklist: string[] };
export type Smaller = { step: string; minutes: number; reason: string; let_go: boolean };
export const DEEDS = ['keep', 'file', 'drop'] as const;
export type Tidied = {
  tasks: { task: string; do: (typeof DEEDS)[number]; list: string | null; tags: string[]; why: string }[];
};
/** How long a first step may take. */
export const STEPS = [5, 10, 15];
