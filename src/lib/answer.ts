import { FROM, type Source, UNTIL } from './chat';

/** Takes an answer apart: what it says, and where it shows tasks, days or the way to Plan. */
export type Piece =
  | { kind: 'text'; text: string }
  | { kind: 'tasks'; ids: string[] }
  | { kind: 'days'; from: string; to: string }
  | { kind: 'plan' };

const MARK = /\[\[\s*(t\d+)\s*\]\]/g;
/** A line with nothing but tasks, also as an item of a list. */
const ROW = /^\s*(?:[-*•]\s+|\d+[.)]\s+)?(?:\[\[\s*t\d+\s*\]\][\s,;.]*)+$/;
const DAYS = /^\[\[\s*days\s+(\d{4}-\d\d-\d\d)(?:\W+(\d{4}-\d\d-\d\d))?\s*\]\]$/;
/** Around a task's id within a sentence. These two characters appear in no text. */
export const [HERE, THERE] = ['\uE000', '\uE001'];

/** Words in bold are bold from their first letter on, also while the end of them is still to come. */
function closed(text: string): string {
  const said = text.replace(/(^|[^*])\*$/, '$1').trimEnd();
  if (said.split('**').length % 2) return said;
  return said.endsWith('**') ? said.slice(0, -2).trimEnd() : `${said}**`;
}
export function pieces(
  text: string,
  /** The task behind a short name; an answer can only show tasks that are there. */
  idFor: (name: string) => string | undefined,
  /** Still being written: a mark that is not finished yet stays out of sight. */
  writing = false,
): Piece[] {
  const out: Piece[] = [];
  const whole = writing ? text.replace(/\[(\[[^\]]*\]?)?$/, '') : text;
  const say = (line: string) => {
    const last = out.at(-1);
    if (last?.kind === 'text') last.text += `\n${line}`;
    else if (line.trim()) out.push({ kind: 'text', text: line });
  };
  for (const line of whole.replace(/\[\[\s*(days\b[^\]]*|plan)\s*\]\]/g, '\n$&\n').split('\n')) {
    const bare = line.trim();
    const days = DAYS.exec(bare);
    if (days) {
      const [from, to = from] = [days[1]!, days[2]];
      out.push(from <= to ? { kind: 'days', from, to } : { kind: 'days', from: to, to: from });
    } else if (/^\[\[\s*plan\s*\]\]$/.test(bare)) out.push({ kind: 'plan' });
    else if (ROW.test(line)) {
      const ids = [...line.matchAll(MARK)].flatMap((m) => idFor(m[1]!) ?? []);
      const last = out.at(-1);
      const rows = last?.kind === 'tasks' ? last : { kind: 'tasks' as const, ids: [] as string[] };
      if (rows !== last && ids.length) out.push(rows);
      for (const id of ids) if (!rows.ids.includes(id)) rows.ids.push(id);
    } else if (bare || out.at(-1)?.kind === 'text')
      say(
        line
          .replace(/["“„]?\[\[\s*(t\d+)\s*\]\]["”]?/g, (_, name: string) => {
            const id = idFor(name);
            return id ? `${HERE}${id}${THERE}` : '';
          })
          .replace(/\[\[[^\]]*\]\]/g, ''),
      );
  }
  for (const p of out) if (p.kind === 'text') p.text = p.text.trim();
  const last = out.at(-1);
  if (writing && last?.kind === 'text') last.text = closed(last.text);
  return out.filter((p) => p.kind !== 'text' || p.text);
}

/** Without pictures and HTML: a picture from the web would tell its owner who looks at it, and what is in its address. */
export const wordsOnly = (text: string) => text.replace(/!(?=\[)/g, '').replace(/<(?=[a-z/!?])/gi, '&lt;');
/** An answer as a comment on its task: Markdown, with the names of its tasks and its sources. */
export function asNote(
  { question, text, sources = [] }: { question: string; text: string; sources?: Source[] },
  titleOf: (name: string) => string,
): string {
  const said = wordsOnly(text)
    .replace(/\[\[\s*(t\d+)\s*\]\]/g, (_, name: string) => titleOf(name))
    .replace(/\[\[[^\]]*\]\]/g, '')
    .replace(new RegExp(`${FROM}(\\d+)${UNTIL}`, 'g'), ' [$1]')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const link = ({ url, title }: Source) =>
    `[${wordsOnly(title)
      .replace(/[[\]\\]/g, ' ')
      .trim()}](${url.replace(/[()\s]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)})`;
  return [
    `**${wordsOnly(question).replace(/\s+/g, ' ').replaceAll('*', '').trim()}**`,
    said,
    sources.map((x, i) => `${i + 1}. ${link(x)}`).join('\n'),
  ]
    .filter(Boolean)
    .join('\n\n');
}
