import { describe, expect, it } from 'vitest';
import { readNotes, type Rich, writeNotes } from '@/lib/richtext';

const again = (text: string) => writeNotes(readNotes(text));
const shape = (n: Rich): unknown =>
  n.text ?? [n.type, ...(n.attrs ? [n.attrs] : []), ...(n.content ?? []).map(shape)];

describe('notes as rich text', () => {
  it('reads every kind of block', () => {
    expect(
      readNotes(
        '# Plan\nText\n\n- one\n    - deep\n1. first\n- [x] done\n- [ ] open\n> said\n---',
      ).content!.map(shape),
    ).toEqual([
      ['heading', { level: 1 }, 'Plan'],
      ['paragraph', 'Text'],
      ['paragraph'],
      ['bulletList', ['listItem', ['paragraph', 'one'], ['bulletList', ['listItem', ['paragraph', 'deep']]]]],
      ['orderedList', { start: 1 }, ['listItem', ['paragraph', 'first']]],
      [
        'taskList',
        ['taskItem', { checked: true }, ['paragraph', 'done']],
        ['taskItem', { checked: false }, ['paragraph', 'open']],
      ],
      ['blockquote', ['paragraph', 'said']],
      ['horizontalRule'],
    ]);
  });
  it.each([
    'One line\nthe next\n\n\nafter two empty lines',
    '## Heading\n### Smaller\n#### Smaller still',
    '- a\n- b\n    - c\n        - d\n    - e\n- f',
    '1. a\n2. b\n    - c\n3. d',
    '4. starts at four\n5. five',
    '- [ ] open\n- [x] done\n    - [ ] inside',
    '> quoted\n> - with a list\n>\n> and more',
    'Text above\n---\nText below',
    '**bold** *italic* ~~gone~~ `code` ***both***',
    'See https://example.com/a_b?c=1, me@example.com and [the page](https://example.com)',
    'snake_case, 2 * 3 * 4, C:\\Users\\me, a < b, [x], ~5',
    '```js\nconst a = `1`;\n\n- not a list\n```',
    '- a\n    more of a\n    > a quote in a\n- b',
    '-no list, 1.no list, #no heading',
    '```js and more words on the line',
    'Zażółć gęślą jaźń 🙂',
  ])('gives back the same text: %s', (text) => {
    expect(again(text)).toBe(text);
  });
  it.each([
    '1\\. May',
    '\\# not a heading',
    '\\- not a list',
    '\\> not a quote',
    '- \\[ ] not a box',
    '- \\--',
  ])('keeps plain signs plain: %s', (text) => {
    expect(again(text)).toBe(text);
    expect(JSON.stringify(readNotes(text))).not.toMatch(/"(heading|orderedList|blockquote|taskList)"/);
  });
  it('escapes signs only where they would turn into formatting', () => {
    const say = (text: string) =>
      writeNotes({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
    expect(say('*really*')).toBe('\\*really\\*');
    expect(say('5 * 4')).toBe('5 * 4');
    expect(say('# 5')).toBe('\\# 5');
    expect(again('\\![a](http://b.pl)')).toBe('\\![a](http://b.pl)');
  });
  it('makes bold over several lines bold on each line', () => {
    expect(again('**one\n  two\nthree** rest')).toBe('**one**\n  **two**\n**three** rest');
    expect(again('**a**b\nc**d**')).toBe('**a**b\nc**d**');
    for (const text of ['\\*\\*a\n\nb\\*\\*', '**a**\n- **b**', '```\n**a\nb**\n```'])
      expect(again(text)).toBe(text);
  });
  it('drops empty lines at the end', () => {
    expect(again('text\n\n\n')).toBe('text');
    expect(again('')).toBe('');
  });
});
