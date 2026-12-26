/** What passes between the app and the server function that has Claude answer. */
import type { Trouble as Unread } from './screenshot';

/** A piece of a message, exactly as Claude gave it: it has to go back unchanged. */
export type Block = { type: string; [key: string]: unknown };
export type Message = { role: 'user' | 'assistant'; content: Block[] };
export type Call = { type: 'tool_use'; id: string; name: string; input: unknown };
/** Why there is no answer. */
export type Trouble = Exclude<Unread, 'unreadable' | 'too-big'> | 'refused' | 'cut' | 'too-long';
/** One message from Claude. With `more`, it wants to look something up first. */
export type Reply = { content: Block[]; more: boolean; tokens: number };
/** What the function sends, bit by bit. */
export type Said = { text: string } | { reply: Reply } | { trouble: Trouble };

export const callsOf = (r: Reply) =>
  r.more ? (r.content.filter((b) => b.type === 'tool_use') as unknown as Call[]) : [];
export const textOf = (r: Reply) =>
  r.content
    .flatMap((b) => (b.type === 'text' ? [String(b.text)] : []))
    .join('\n\n')
    .trim();
