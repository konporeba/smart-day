/** Key words below a line at the end of a description. The search finds a task by them; its own words stay apart. */
const SIGN = '🔎';
const BELOW = new RegExp(`(?:^|\\n)[ \\t]*-{3,}[ \\t]*\\n+${SIGN}([^\\n]*)\\s*$`, 'u');

/** What was written about a task, and the key words that were added to it. */
export function splitNotes(content: string): { own: string; words: string[] } {
  const m = BELOW.exec(content);
  if (!m) return { own: content, words: [] };
  const words = m[1]!.split(',').flatMap((w) => w.trim() || []);
  return { own: content.slice(0, m.index).trimEnd(), words };
}
export const ownNotes = (content: string) => splitNotes(content).own;
export const joinNotes = (own: string, words: string[]) =>
  words.length ? `${own.trim() ? `${own.trimEnd()}\n\n` : ''}---\n${SIGN} ${words.join(', ')}` : own;

const MOST = 10;
/** As Claude gave them, without what the task says already. */
export function cleanWords(said: unknown): string[] {
  const out = new Map<string, string>();
  for (const x of Array.isArray(said) ? said : []) {
    const word = typeof x === 'string' ? x.replace(/[\s,]+/g, ' ').trim() : '';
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
