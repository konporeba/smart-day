import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import { Slice } from '@tiptap/pm/model';
import { type ChainedCommands, type Editor, EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  type LucideIcon,
  Minus,
  SquareCheck,
  TextQuote,
} from 'lucide-react';
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { shownNotes } from '@/lib/keywords';
import { readNotes, type Rich, writeNotes } from '@/lib/richtext';
import { Menu, type Point } from '@/ui';

type Format = {
  name: string;
  /** What to type at the start of a line for the same result. */
  sign: string;
  icon: LucideIcon;
  on: (e: Editor) => boolean;
  run: (c: ChainedCommands, on: boolean) => ChainedCommands;
};
/** Headings and quotes cannot start inside a list item, so the line leaves its list first. */
const heading = (level: 1 | 2 | 3, icon: LucideIcon): Format => ({
  name: `Heading ${level}`,
  sign: '#'.repeat(level),
  icon,
  on: (e) => e.isActive('heading', { level }),
  run: (c, on) => (on ? c.setParagraph() : c.clearNodes().setHeading({ level })),
});
const FORMATS: Format[] = [
  heading(1, Heading1),
  heading(2, Heading2),
  heading(3, Heading3),
  {
    name: 'Bulleted list',
    sign: '-',
    icon: List,
    on: (e) => e.isActive('bulletList'),
    run: (c) => c.toggleBulletList(),
  },
  {
    name: 'Numbered list',
    sign: '1.',
    icon: ListOrdered,
    on: (e) => e.isActive('orderedList'),
    run: (c) => c.toggleOrderedList(),
  },
  {
    name: 'Check item',
    sign: '[ ]',
    icon: SquareCheck,
    on: (e) => e.isActive('taskList'),
    run: (c) => c.toggleTaskList(),
  },
  {
    name: 'Quote',
    sign: '>',
    icon: TextQuote,
    on: (e) => e.isActive('blockquote'),
    run: (c, on) => (on ? c.unsetBlockquote() : c.clearNodes().setBlockquote()),
  },
  {
    name: 'Horizontal line',
    sign: '---',
    icon: Minus,
    on: () => false,
    run: (c) => c.setHorizontalRule(),
  },
];

type Slash = { from: number; to: number; query: string; x: number; top: number; bottom: number };
/** The "/word" being typed at the caret, if there is one. */
function slashAt(e: Editor): Slash | null {
  const { selection } = e.state;
  if (!selection.empty || !e.isFocused || e.isActive('codeBlock')) return null;
  const { $from } = selection;
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, ' ');
  const m = /(?:^|\s)\/([\p{L}\d]*)$/u.exec(before);
  if (!m) return null;
  const from = $from.pos - m[1]!.length - 1;
  const at = e.view.coordsAtPos(from);
  return { from, to: $from.pos, query: m[1]!.toLowerCase(), x: at.left, top: at.top, bottom: at.bottom };
}
const matching = (query: string) =>
  FORMATS.filter((f) => {
    const name = f.name.toLowerCase();
    return name.replace(' ', '').startsWith(query) || name.split(' ').some((w) => w.startsWith(query));
  });

function SlashMenu({
  at,
  items,
  index,
  onPick,
}: {
  at: Slash;
  items: Format[];
  index: number;
  onPick: (f: Format) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<Point>({ x: at.x, y: at.bottom + 6 });
  useLayoutEffect(() => {
    const r = box.current!.getBoundingClientRect();
    // On a phone the keyboard covers part of the page.
    const height = visualViewport?.height ?? innerHeight;
    const below = at.bottom + 6;
    setPos({
      x: Math.max(8, Math.min(at.x, innerWidth - r.width - 8)),
      y: below + r.height <= height - 8 ? below : Math.max(8, at.top - r.height - 6),
    });
  }, [at.x, at.top, at.bottom, items.length]);
  useEffect(() => {
    box.current?.children[index]?.scrollIntoView({ block: 'nearest' });
  }, [index]);
  return createPortal(
    <div
      ref={box}
      className="pop"
      role="listbox"
      aria-label="Format"
      style={{ left: pos.x, top: pos.y }}
      // The caret stays in the text.
      onMouseDown={(e) => e.preventDefault()}
    >
      {items.map((f, i) => (
        <button
          key={f.name}
          role="option"
          aria-selected={i === index}
          className={`item${i === index ? ' on' : ''}`}
          onClick={() => onPick(f)}
        >
          <f.icon size={17} />
          <span className="grow">{f.name}</span>
          <kbd>{f.sign}</kbd>
        </button>
      ))}
    </div>,
    document.body,
  );
}

/** A task's notes as rich text. `value` and what `onChange` gets are Markdown. */
export default function Notes({
  value,
  onChange,
  onLeave,
  autoFocus,
  openFormats,
}: {
  value: string;
  onChange: (text: string) => void;
  onLeave: () => void;
  autoFocus: boolean;
  /** Set here, for a button elsewhere that opens the list of formats. */
  openFormats: RefObject<((p: Point) => void) | null>;
}) {
  const [slash, setSlash] = useState<Slash | null>(null);
  const [index, setIndex] = useState(0);
  const [formats, setFormats] = useState<Point | null>(null);
  /** Where a "/" was typed that Escape has closed. */
  const closed = useRef<number | null>(null);
  /** The text as given or last sent, and how the editor itself would write it. */
  const known = useRef({ value, written: '' });
  const keys = useRef<(e: KeyboardEvent) => boolean>(() => false);
  const latest = useRef({ onChange, onLeave });
  latest.current = { onChange, onLeave };
  const load = (text: string) => {
    const doc = readNotes(shownNotes(text));
    known.current = { value: text, written: writeNotes(doc) };
    return doc;
  };
  const look = (e: Editor) => {
    const next = slashAt(e);
    if (!next) closed.current = null;
    setSlash(next && closed.current !== next.from ? next : null);
  };
  const [first] = useState(() => load(value));
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        underline: false,
        link: { HTMLAttributes: { target: '_blank', rel: 'noopener noreferrer' } },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({
        placeholder: ({ editor: e }) => (e.isEmpty ? 'Notes, or / for headings, lists and quotes' : ''),
      }),
    ],
    content: first,
    autofocus: autoFocus && 'end',
    coreExtensionOptions: { clipboardTextSerializer: { blockSeparator: '\n' } },
    editorProps: {
      attributes: { class: 'md notes', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Notes' },
      handleKeyDown: (_, e) => keys.current(e),
      clipboardTextParser: (text, _, plain, view) =>
        plain
          ? (null as unknown as Slice)
          : Slice.maxOpen(view.state.schema.nodeFromJSON(readNotes(text)).content),
    },
    onUpdate: ({ editor: e }) => {
      const written = writeNotes(e.getJSON() as Rich);
      // Opening a note, or clicking in it, must not rewrite it.
      if (written === known.current.written) return;
      known.current = { value: written, written };
      latest.current.onChange(written);
    },
    onTransaction: ({ editor: e }) => look(e),
    onFocus: ({ editor: e }) => look(e),
    onBlur: () => {
      setSlash(null);
      latest.current.onLeave();
    },
  });
  useEffect(() => {
    // Changed on another device, or by Undo.
    if (value !== known.current.value) editor.commands.setContent(load(value), { emitUpdate: false });
  }, [value, editor]);
  useEffect(() => {
    openFormats.current = setFormats;
    return () => {
      openFormats.current = null;
    };
  }, [openFormats]);

  const items = slash ? matching(slash.query) : [];
  const query = slash?.query;
  useEffect(() => setIndex(0), [query, !slash]);
  const pick = (f: Format) => {
    const on = f.on(editor);
    let chain = editor.chain().focus();
    if (slash) chain = chain.deleteRange({ from: slash.from, to: slash.to });
    f.run(chain, on).run();
  };
  keys.current = (e) => {
    if (!slash || !items.length || e.isComposing) return false;
    if (e.key === 'ArrowDown') setIndex((index + 1) % items.length);
    else if (e.key === 'ArrowUp') setIndex((index + items.length - 1) % items.length);
    else if (e.key === 'Enter' || e.key === 'Tab') pick(items[index] ?? items[0]!);
    else if (e.key === 'Escape') {
      closed.current = slash.from;
      setSlash(null);
      // Only the menu closes, not the task behind it.
      e.stopPropagation();
    } else return false;
    e.preventDefault();
    return true;
  };
  return (
    <>
      <EditorContent editor={editor} />
      {slash && items.length > 0 && <SlashMenu at={slash} items={items} index={index} onPick={pick} />}
      {formats && (
        <Menu
          point={formats}
          onClose={() => setFormats(null)}
          items={FORMATS.map((f) => ({
            label: f.name,
            icon: <f.icon size={17} />,
            hint: f.sign,
            on: f.on(editor),
            onPick: () => pick(f),
          }))}
        />
      )}
    </>
  );
}
