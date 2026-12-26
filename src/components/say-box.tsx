import { ArrowUp, Square } from 'lucide-react';
import { type RefObject, useLayoutEffect } from 'react';

/** A line to write to Claude. It grows with the text; Enter sends it. */
export function SayBox({
  box,
  label,
  placeholder,
  value,
  most,
  busy,
  onChange,
  onSend,
  onStop,
  onLeave,
}: {
  box: RefObject<HTMLTextAreaElement | null>;
  label: string;
  placeholder: string;
  value: string;
  most: number;
  busy: boolean;
  onChange: (text: string) => void;
  onSend: (text: string) => void;
  onStop: () => void;
  onLeave?: () => void;
}) {
  useLayoutEffect(() => {
    const el = box.current!;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [value, placeholder]);
  return (
    <form
      className="say"
      onSubmit={(e) => {
        e.preventDefault();
        onSend(value);
      }}
    >
      <textarea
        ref={box}
        rows={1}
        aria-label={label}
        placeholder={placeholder}
        enterKeyHint="send"
        maxLength={most}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onLeave}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          onSend(value);
        }}
      />
      {busy ? (
        <button type="button" className="send" aria-label="Stop" onClick={onStop}>
          <Square size={14} fill="currentColor" />
        </button>
      ) : (
        <button className="send" aria-label="Send" disabled={!value.trim()}>
          <ArrowUp size={19} />
        </button>
      )}
    </form>
  );
}
