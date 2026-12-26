import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { useMemo } from 'react';

// A line of dashes is always a divider here, never a sign that the line above is a heading.
marked.use({ tokenizer: { lheading: () => undefined } });
/** Markdown to read, not to write in. */
export function Markdown({ text }: { text: string }) {
  const html = useMemo(
    () =>
      DOMPurify.sanitize(marked.parse(text, { async: false, breaks: true, gfm: true })).replaceAll(
        '<a ',
        '<a target="_blank" rel="noopener noreferrer" ',
      ),
    [text],
  );
  return <div className="md" dangerouslySetInnerHTML={{ __html: html }} />;
}
