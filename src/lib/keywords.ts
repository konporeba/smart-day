/** Key words below a line at the end of a description. The search finds a task by them; its own words stay apart. */
/** Tells them from the owner's own last line. A word joiner: it has no width, so nobody sees it. */
const MARK = '\u2060';
/** One at each dot too, so that a line whose first word was replaced is still known. It also keeps a dot from starting a row. */
const DOT = ` ${MARK}· `;
/** How they were written before: 🔎 one, two */
const SIGN = '🔎';
const BELOW = new RegExp(`(?:^|\\n)[ \\t]*-{3,}[ \\t]*\\n+(${SIGN}[^\\n]*|[^\\n]*${MARK}[^\\n]*)\\s*$`, 'u');

/** What was written about a task, and the key words that were added to it. */
export function splitNotes(content: string): { own: string; words: string[] } {
  const m = BELOW.exec(content);
  if (!m) return { own: content, words: [] };
  const line = m[1]!.replaceAll(MARK, '').replace(SIGN, '');
  const words = line.split(/[,·]/).flatMap((w) => w.trim() || []);
  return { own: content.slice(0, m.index).trimEnd(), words };
}
export const ownNotes = (content: string) => splitNotes(content).own;
export const wordsLine = (words: string[]) => words.join(DOT);
export const joinNotes = (own: string, words: string[]) =>
  words.length ? `${own.trim() ? `${own.trimEnd()}\n\n` : ''}---\n${MARK}${wordsLine(words)}` : own;
/** A description to show, with key words from before in the way they are written now. */
export function shownNotes(content: string): string {
  if (!content.includes(SIGN)) return content;
  const { own, words } = splitNotes(content);
  return words.length ? joinNotes(own, words) : content;
}

const MOST = 10;
/** As Claude gave them, without what the task says already. */
export function cleanWords(said: unknown): string[] {
  const out = new Map<string, string>();
  for (const x of Array.isArray(said) ? said : []) {
    const word = typeof x === 'string' ? x.replace(/[\s,·\u2060]+/g, ' ').trim() : '';
    if (word && word.length <= 40 && !out.has(word.toLowerCase())) out.set(word.toLowerCase(), word);
  }
  return [...out.values()].slice(0, MOST);
}
const parts = (s: string): string[] => s.match(/https?:\/\/[^\s)>\]]+|\d+/g) ?? [];
/** Whether another wording still has every link and number. One that lost any is worth less than the old one. */
export const keepsFacts = (was: string, now: string) => {
  const left = parts(now);
  return parts(was).every((x) => {
    const i = left.indexOf(x);
    if (i >= 0) left.splice(i, 1);
    return i >= 0;
  });
};
