import { Lexer, type Token, type Tokens } from 'marked';

/**
 * Notes are stored as Markdown and edited as rich text. One stored line is one paragraph in the editor and
 * an empty line is an empty paragraph, so text written before the editor existed keeps its exact shape.
 */
export type Mark = { type: string; attrs?: Record<string, unknown> };
export type Rich = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: Rich[];
  marks?: Mark[];
  text?: string;
};

const ITEM = /^([ \t]*)(?:[-*+]|(\d{1,9})[.)])[ \t](.*)$/;
const CHECK = /^\[([ xX])\](?:[ \t]+(.*))?$/;
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*)$/;
const DIVIDER = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^ {0,3}>[ \t]?(.*)$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*([\w+#.-]*)[ \t]*$/;
/** Nested blocks are written this far in, which also suits "10." and other Markdown readers. */
const STEP = '    ';

const spaces = (line: string) => line.replace(/^[ \t]+/, (lead) => lead.replaceAll('\t', STEP));
const indent = (line: string) => /^ */.exec(spaces(line))![0].length;

const MARKS: Record<string, string> = { strong: 'bold', em: 'italic', del: 'strike' };
export function readInline(line: string): Rich[] {
  const out: Rich[] = [];
  const add = (text: string, marks: Mark[]) => {
    if (text) out.push({ type: 'text', text, ...(marks.length && { marks }) });
  };
  const walk = (tokens: Token[], marks: Mark[]) => {
    for (const t of tokens) {
      if (MARKS[t.type]) walk((t as Tokens.Strong).tokens, [...marks, { type: MARKS[t.type]! }]);
      else if (t.type === 'link') {
        const { href, title, tokens: inner } = t as Tokens.Link;
        walk(inner, [...marks, { type: 'link', attrs: { href, ...(title && { title }) } }]);
      } else if (t.type === 'codespan') add((t as Tokens.Codespan).text, [{ type: 'code' }]);
      else if (t.type === 'text' || t.type === 'escape') add((t as Tokens.Text).text, marks);
      // Pictures and HTML have no place in the editor, so they stay visible as they were written.
      else add(t.raw, marks);
    }
  };
  walk(Lexer.lexInline(line, { gfm: true }), []);
  return out;
}
const paragraph = (line: string): Rich => ({ type: 'paragraph', content: readInline(line) });

function readBlocks(lines: string[]): Rich[] {
  const out: Rich[] = [];
  for (let i = 0; i < lines.length;) {
    const line = lines[i]!;
    i += 1;
    const fence = FENCE.exec(line);
    if (fence) {
      const end = lines.findIndex((l, n) => n >= i && l.trim().startsWith(fence[1]!) && !/[^`~\s]/.test(l));
      const code = lines.slice(i, end < 0 ? undefined : end).join('\n');
      i = end < 0 ? lines.length : end + 1;
      out.push({
        type: 'codeBlock',
        attrs: { language: fence[2] || null },
        content: code ? [{ type: 'text', text: code }] : [],
      });
      continue;
    }
    if (DIVIDER.test(line)) {
      out.push({ type: 'horizontalRule' });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      out.push({
        type: 'heading',
        attrs: { level: heading[1]!.length },
        content: readInline(heading[2]!),
      });
      continue;
    }
    if (QUOTE.test(line)) {
      const inside = [QUOTE.exec(line)![1]!];
      for (let m = QUOTE.exec(lines[i] ?? ''); m; m = QUOTE.exec(lines[i] ?? '')) {
        inside.push(m[1]!);
        i += 1;
      }
      out.push({ type: 'blockquote', content: readBlocks(inside) });
      continue;
    }
    const item = ITEM.exec(line);
    if (!item) {
      out.push(paragraph(line));
      continue;
    }
    // Everything further in than the item belongs to it.
    const from = i;
    while (i < lines.length && indent(lines[i]!) >= indent(line) + 2) i += 1;
    const under = lines.slice(from, i).map(spaces);
    const cut = Math.min(...under.filter((l) => l.trim()).map(indent), STEP.length + indent(line));
    const check = item[2] ? null : CHECK.exec(item[3]!);
    const type = item[2] ? 'orderedList' : check ? 'taskList' : 'bulletList';
    const node: Rich = {
      type: check ? 'taskItem' : 'listItem',
      ...(check && { attrs: { checked: check[1] !== ' ' } }),
      content: [
        paragraph(check ? (check[2] ?? '') : item[3]!),
        ...readBlocks(under.map((l) => l.slice(cut))),
      ],
    };
    const last = out.at(-1);
    if (last?.type === type) last.content!.push(node);
    else out.push({ type, ...(item[2] && { attrs: { start: Number(item[2]) } }), content: [node] });
  }
  return out;
}
/** Where a line has two stars that found no partner on it. */
function openBold(line: string): number | null {
  if (!line.includes('**')) return null;
  const found: number[] = [];
  let at = 0;
  for (const t of Lexer.lexInline(line, { gfm: true })) {
    if (t.type === 'text') for (const m of t.raw.matchAll(/(?<!\*)\*\*(?!\*)/g)) found.push(at + m.index);
    at += t.raw.length;
  }
  return found.length === 1 ? found[0]! : null;
}
/** Every line stands alone in the editor, so bold over several lines becomes bold on each of them. */
function boldPerLine(lines: string[]): string[] {
  if (lines.some((l) => FENCE.test(l))) return lines;
  const out = [...lines];
  const bold = (s: string) => s.replace(/^([ \t]*)(.*\S)/, '$1**$2**');
  for (let i = 0; i < out.length; i += 1) {
    const from = openBold(out[i]!);
    if (from === null || !/^\S/.test(out[i]!.slice(from + 2))) continue;
    let end = i + 1;
    const goesOn = (l = '') => l.trim() && ![ITEM, HEADING, QUOTE, DIVIDER].some((r) => r.test(l));
    while (goesOn(out[end]) && openBold(out[end]!) === null) end += 1;
    const to = goesOn(out[end]) ? openBold(out[end]!)! : 0;
    if (!/\S$/.test(out[end]?.slice(0, to) ?? '')) continue;
    const next = [
      out[i]!.slice(0, from) + bold(out[i]!.slice(from + 2)),
      ...out.slice(i + 1, end).map(bold),
      bold(out[end]!.slice(0, to)) + out[end]!.slice(to + 2),
    ];
    if (next.every((l) => !readInline(l).some((n) => n.text?.includes('**'))))
      out.splice(i, next.length, ...next);
  }
  return out;
}
export const readNotes = (text: string): Rich => ({
  type: 'doc',
  content: readBlocks(boldPerLine(text.replace(/\r\n?/g, '\n').split('\n'))),
});

/** An address without the characters that would end it early. */
const address = (m: Mark) => String(m.attrs?.href ?? '').replace(/[<>\\\s]/g, encodeURIComponent);
const same = (a: Mark, b: Mark) =>
  a.type === b.type && (a.type !== 'link' || a.attrs?.href === b.attrs?.href);
/** What a reader sees: every character with its marks. Marks on spaces do not show, so they do not count. */
const look = (nodes: Rich[]) =>
  nodes
    .flatMap((n) => {
      const marks = (n.marks ?? []).map((m) => m.type + (m.type === 'link' ? address(m) : ''));
      const key = marks.sort().join();
      return [...(n.text ?? '')].map((c) => (/\s/.test(c) ? c : c + key));
    })
    .join('\u0000');

type Style = { esc: (s: string) => string; short?: boolean; italic?: string };
function writeMarks(nodes: Rich[], style: Style): string {
  let out = '';
  for (let i = 0; i < nodes.length;) {
    const n = nodes[i]!;
    // The mark that runs furthest goes outside, so marks close in the right order.
    let mark: Mark | undefined;
    let end = i + 1;
    for (const m of n.marks ?? []) {
      let j = i + 1;
      while (nodes[j]?.marks?.some((x) => same(x, m))) j += 1;
      if (!mark || j > end) [mark, end] = [m, j];
    }
    if (!mark) {
      out += style.esc(n.text ?? '');
      i += 1;
      continue;
    }
    const picked = mark;
    const inside = nodes
      .slice(i, end)
      .map((x) => ({ ...x, marks: x.marks!.filter((m) => !same(m, picked)) }));
    i = end;
    if (picked.type === 'code') {
      const code = inside.map((x) => x.text).join('');
      const tick = code.includes('`') ? '``' : '`';
      const pad = code.startsWith('`') || code.endsWith('`') ? ' ' : '';
      out += tick + pad + code + pad + tick;
      continue;
    }
    if (picked.type === 'link') {
      const href = address(picked);
      const words = inside.map((x) => x.text).join('');
      const plain = inside.every((x) => !x.marks.length);
      if (style.short && plain && [words, `http://${words}`, `mailto:${words}`].includes(href)) out += words;
      else {
        const title = picked.attrs?.title ? ` "${String(picked.attrs.title).replaceAll('"', '\\"')}"` : '';
        out += `[${writeMarks(inside, { ...style, short: false })}](${/[()]/.test(href) ? `<${href}>` : href}${title})`;
      }
      continue;
    }
    const body = writeMarks(inside, style);
    const [, before, core, after] = /^(\s*)([^]*?)(\s*)$/.exec(body)!;
    const sign = { bold: '**', strike: '~~', italic: style.italic ?? '*' }[picked.type] ?? '';
    out += core ? before + sign + core + sign + after : body;
  }
  return out;
}
/** The plainest Markdown that reads back as the same text. Signs are escaped only when they must be. */
export function writeInline(nodes: Rich[]): string {
  if (nodes.every((n) => !n.marks?.length)) {
    const text = nodes.map((n) => n.text ?? '').join('');
    if (!/[\\`*_[\]~<@]|:\/\/|www\./i.test(text)) return text;
  }
  const want = look(nodes);
  const as = (signs: RegExp) => (s: string) => s.replace(signs, '\\$&');
  const escapes = [(s: string) => s, as(/[\\`*_[\]~<!]/g), as(/[\\`*_[\]~<!:@.]/g)];
  const read = (style: Style, from = nodes) => {
    const text = writeMarks(from, style);
    return look(readInline(text)) === want ? text : null;
  };
  // Two stars meant as text could pair up with two on another line.
  if (
    nodes
      .map((n) => n.text)
      .join('')
      .includes('**')
  )
    escapes.shift();
  for (const esc of escapes)
    for (const italic of ['*', '_'])
      for (const short of [true, false]) {
        const text = read({ esc, short, italic });
        if (text !== null) return text;
      }
  // Bold next to italic inside one word can have no spelling in Markdown. The words matter more.
  const plain = nodes.map((n) => ({
    ...n,
    marks: n.marks?.filter((m) => m.type === 'link' || m.type === 'code'),
  }));
  return writeMarks(plain, { esc: escapes.at(-1)! });
}
/** Keeps plain text such as "1. May" or "# 5" from turning into a list or a heading when read back. */
function guard(line: string, sign = ''): string {
  const read = readBlocks([sign + line])[0]!;
  // After "- " only a box or more dashes can be misread; anywhere else, whatever is not a paragraph.
  if (read.type === (sign ? 'bulletList' : 'paragraph')) return line;
  return line.replace(
    /^(\s*)(?:(\d+)([.)])|(.))/,
    (_, lead, n, dot, c) => lead + (n ? `${n}\\${dot}` : `\\${c}`),
  );
}
/** A line per hard break. */
const rows = (nodes: Rich[] = []) => {
  const out: Rich[][] = [[]];
  for (const n of nodes) {
    if (n.type === 'hardBreak') out.push([]);
    else out.at(-1)!.push(n);
  }
  return out.map(writeInline);
};
const LISTS = ['bulletList', 'orderedList', 'taskList'];
function writeBlocks(nodes: Rich[] = []): string[] {
  const out: string[] = [];
  nodes.forEach((n, i) => {
    if (n.type === 'heading') {
      const [first, ...more] = rows(n.content);
      out.push(`${'#'.repeat(Number(n.attrs?.level ?? 1))} ${first}`, ...more.map((l) => guard(l)));
    } else if (n.type === 'horizontalRule') out.push('---');
    else if (n.type === 'codeBlock') {
      const code = (n.content ?? []).map((x) => x.text ?? '').join('');
      const fence = '`'.repeat(Math.max(3, ...[...code.matchAll(/`+/g)].map((m) => m[0].length + 1)));
      out.push(fence + String(n.attrs?.language ?? ''), ...code.split('\n'), fence);
    } else if (n.type === 'blockquote') out.push(...writeBlocks(n.content).map((l) => (l ? `> ${l}` : '>')));
    else if (LISTS.includes(n.type))
      n.content?.forEach((item, k) => {
        const sign =
          n.type === 'orderedList'
            ? `${Number(n.attrs?.start ?? 1) + k}. `
            : n.type === 'taskList'
              ? `- [${item.attrs?.checked ? 'x' : ' '}] `
              : '- ';
        const [head, ...rest] = item.content ?? [];
        const [first = '', ...more] = rows(head?.content);
        out.push(
          sign + (n.type === 'bulletList' ? guard(first, sign) : first),
          ...[...more.map((l) => guard(l)), ...writeBlocks(rest)].map((l) => STEP + l),
        );
      });
    else {
      const lines = rows(n.content);
      // Right after a list, a line that starts with spaces would read as part of it.
      if (LISTS.includes(nodes[i - 1]?.type ?? '')) lines[0] = lines[0]!.trimStart();
      out.push(...lines.map((l) => guard(l)));
    }
  });
  return out;
}
export const writeNotes = (doc: Rich): string => writeBlocks(doc.content).join('\n').replace(/\n+$/, '');
