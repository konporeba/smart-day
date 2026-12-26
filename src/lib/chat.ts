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
/** What the function sends, bit by bit. `doing` is what it looks up on the web at that moment. */
export type Said = { text: string } | { doing: string } | { reply: Reply } | { trouble: Trouble };

export const callsOf = (r: Reply) =>
  r.more ? (r.content.filter((b) => b.type === 'tool_use') as unknown as Call[]) : [];
/** A page on the web that an answer goes by. */
export type Source = { url: string; title: string };
/** Around the number of a source in an answer. These two characters appear in no text. */
export const [FROM, UNTIL] = ['\uE002', '\uE003'];
const isWeb = (b: Block) => b.type === 'server_tool_use' || b.type.endsWith('_tool_result');
/** "example.com", or nothing when it is not an address on the web. */
export const hostOf = (url: string) => /^https?:\/\/(?:www\.)?([^/?#\s]+)/i.exec(url)?.[1] ?? '';
const pageOf = (url: unknown, title: unknown): Source[] => {
  const host = typeof url === 'string' ? hostOf(url) : '';
  return host ? [{ url: String(url), title: (typeof title === 'string' && title.trim()) || host }] : [];
};
/**
 * What an answer says, with the number of its source after each statement that has one. `before` are the sources
 * that already have a number. What was said on the way to a search is not part of the answer.
 */
export function readAnswer(r: Reply, before: Source[] = []): { text: string; sources: Source[] } {
  const sources = [...before];
  const number = (s: Source) => {
    const i = sources.findIndex((x) => x.url === s.url);
    return i < 0 ? sources.push(s) : i + 1;
  };
  const from = r.content.findLastIndex(isWeb) + 1;
  let text = '';
  r.content.forEach((b, i) => {
    if (i < from || b.type !== 'text') return;
    // A statement with a source is a block of its own, in the middle of a sentence.
    const apart = text && r.content[i - 1]?.type !== 'text' ? '\n\n' : '';
    const cited = Array.isArray(b.citations) ? (b.citations as Record<string, unknown>[]) : [];
    const numbers = [...new Set(cited.flatMap((c) => pageOf(c.url, c.title)).map(number))];
    const said = String(b.text);
    // Within bold words, not after them: they would not end there otherwise.
    const end = said.search(/[*_]*\s*$/);
    const marks = numbers.map((n) => `${FROM}${n}${UNTIL}`).join('');
    text += apart + said.slice(0, end) + marks + said.slice(end);
  });
  // A page it has opened counts as well: what comes from there has no number.
  for (const b of r.content) {
    const page = b.type === 'web_fetch_tool_result' ? (b.content as Record<string, unknown>) : null;
    if (page?.type !== 'web_fetch_result') continue;
    const { title } = (page.content ?? {}) as { title?: unknown };
    pageOf(page.url, title).forEach(number);
  }
  // "two days.1", as in a book.
  const marks = new RegExp(`((?:${FROM}\\d+${UNTIL})+)([.,;:!?]+)`, 'g');
  return { text: text.trim().replace(marks, '$2$1'), sources };
}
