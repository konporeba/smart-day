/** What passes between the app and the server function that has Claude help with tasks. Tasks, lists and tags go by short names. */
import type { Trouble as NoReply } from './chat';

export type Trouble = NoReply;
/** A list (l1, l2…) or a tag (g1, g2…). `about`: what belongs in a list, as its owner put it. */
export type Place = { id: string; name: string; about?: string };
/** A task the owner has put away before, to learn from. */
/** Without `tags` when it has none: many tasks were just never given any. */
export type Past = { title: string; list: string | null; tags?: string[] };
/** `under`: the title of the task it is a subtask of. */
export type New = { task: string; title: string; under?: string; notes?: string };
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
/** An open task that steps can be added under, with those that are open. `who`: someone else does it. */
export type Topic = {
  task: string;
  title: string;
  list: string | null;
  who?: string;
  steps?: { task: string; title: string; who?: string; when?: string }[];
};
export type Ask =
  /** `word`: also give each a clear title, a better description and key words. */
  | ({ kind: 'file'; word?: true; tasks: New[] } & Shelves)
  | { kind: 'improve'; task: Told }
  | { kind: 'smaller'; today: string; task: Told & { added: string; postponed: number; first_due?: string } }
  | ({ kind: 'tidy'; today: string; tasks: Old[] } & Shelves)
  /** Finds the next steps in the notes of a meeting. `me`: the owner's name, as the notes write it. */
  | ({
      kind: 'steps';
      today: string;
      me: string;
      meeting: { title: string; day: string; notes: string };
      topics: Topic[];
    } & Shelves);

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
export type Noted = {
  /** New topics (n1, n2…), for steps that go under none of the owner's own. */
  topics: { id: string; title: string; list: string | null; tags: string[] }[];
  steps: {
    /** "me", a name as the notes have it, or null when they name nobody. */
    who: string | null;
    title: string;
    notes: string | null;
    checklist: string[];
    /** A task (t1…) or a new topic (n1…); null for a step that stands on its own, which has a list instead. */
    topic: string | null;
    list: string | null;
    tags: string[];
    /** The day that was said for it. */
    due: string | null;
    /** Whether the owner has to know that it got done. */
    matters: boolean;
    /** The open task that asks for the same already. */
    same: string | null;
  }[];
  /** Open tasks that are finished by what the notes say. */
  done: { task: string; why: string }[];
};
/** How long a first step may take. */
export const STEPS = [5, 10, 15];
