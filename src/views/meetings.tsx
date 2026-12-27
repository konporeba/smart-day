import { ClipboardPaste, Sparkles, UserRound, X } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { DateField } from '@/components/fields';
import { Peek } from '@/components/peek';
import { StepsReview } from '@/components/steps-review';
import { StillOpen } from '@/components/still-open';
import { WisprMeetings } from '@/components/wispr';
import { useData } from '@/data';
import { dayKey } from '@/lib/dates';
import { stableId } from '@/lib/db';
import { displayName } from '@/lib/list-icons';
import { type Source, unseen } from '@/lib/next-steps';
import { undo } from '@/lib/store';
import { notesOf } from '@/lib/wispr';
import { at, Modal, type Point, Popover, Title, toast, useMedia } from '@/ui';

/** A title from the first line of pasted notes, when it is short enough to be one. */
const titleIn = (notes: string) => {
  const first = displayName(
    notes
      .trim()
      .split('\n')[0]!
      .replace(/^#+\s*/, '')
      .trim(),
  );
  return first.length <= 80 && !/[.!?]$/.test(first) ? first : '';
};

/** Whose notes these are, on top of the page. A press changes it. */
function Me() {
  const { prefs, setPrefs } = useData();
  const [open, setOpen] = useState<Point | null>(null);
  const [typed, setTyped] = useState('');
  const me = prefs.meetings.me;
  const words = me.split(/\s+/).filter(Boolean);
  const initials = [words[0], words.length > 1 ? words.at(-1) : ''].map((w) => w?.[0] ?? '').join('');
  const close = () => {
    setOpen(null);
    const name = typed.trim().replace(/\s+/g, ' ');
    if (name !== me) void setPrefs((now) => ({ meetings: { ...prefs.meetings, ...now.meetings, me: name } }));
  };
  return (
    <>
      <button
        className={`me${me ? '' : ' need'}`}
        title="Your name in the notes"
        aria-label={me ? `Your name in the notes: ${me}` : undefined}
        onClick={(e) => {
          setTyped(me);
          setOpen(at(e));
        }}
      >
        <span className="initials" aria-hidden>
          {initials || <UserRound size={16} />}
        </span>
        <span className="clip">{me || 'Your name in the notes?'}</span>
      </button>
      {open && (
        <Popover point={open} onClose={close}>
          <form
            className="stack me-form"
            onSubmit={(e) => {
              e.preventDefault();
              close();
            }}
          >
            <label className="stack">
              Your name in the notes
              <input
                className="field"
                autoFocus
                autoComplete="name"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
              />
            </label>
            <p className="small muted">Claude tells your own steps from those of others by it.</p>
          </form>
        </Popover>
      )}
    </>
  );
}

export function MeetingsPage() {
  const { prefs, setPrefs, today } = useData();
  /** Room for the open meeting beside the list. */
  const wide = useMedia('(min-width: 1081px)');
  const [reading, setReading] = useState<Source | null>(null);
  const [pasting, setPasting] = useState(false);
  const [draft, setDraft] = useState({ title: '', day: today, notes: '' });
  useEffect(() => {
    document.title = 'Meetings · SmartDay';
  }, []);
  const read = (e: FormEvent) => {
    e.preventDefault();
    const notes = draft.notes.trim();
    if (!notes) return;
    setReading({
      ...{ id: `paste-${stableId(notes)}`, day: draft.day, notes },
      title: draft.title.trim() || titleIn(notes) || 'Meeting',
    });
  };
  const review = reading && (
    <StepsReview
      key={reading.id}
      inline={wide}
      source={reading}
      load={reading.notes ? undefined : (signal) => notesOf(reading.id, signal)}
      onClose={() => setReading(null)}
      onSaved={() => {
        if (reading.notes) {
          setDraft({ title: '', day: today, notes: '' });
          setPasting(false);
        }
        toast(
          'Steps saved',
          () =>
            void undo().then(() =>
              setPrefs((now) => ({ meetings: unseen({ ...prefs.meetings, ...now.meetings }, reading.id) })),
            ),
        );
      }}
    />
  );
  const paste = (
    <form className="stack paste" onSubmit={read}>
      <div className="row wrap two">
        <label className="stack grow">
          Meeting
          <input
            className="field"
            placeholder={titleIn(draft.notes) || 'What it was about'}
            value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
          />
        </label>
        <label className="stack">
          Day
          <DateField
            label="Day of the meeting"
            value={draft.day}
            max={today}
            onChange={(day) => setDraft({ ...draft, day })}
          />
        </label>
      </div>
      <label className="stack">
        Notes
        <textarea
          className="field"
          rows={wide ? 14 : 9}
          autoFocus
          placeholder="The whole notes, or only the next steps"
          value={draft.notes}
          onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
        />
      </label>
      <div className="row">
        <button className="btn main" disabled={!draft.notes.trim()}>
          <Sparkles size={16} />
          Find the next steps
        </button>
        {!draft.notes && !!navigator.clipboard?.readText && (
          <button
            type="button"
            className="btn"
            onClick={() =>
              void navigator.clipboard.readText().then(
                (notes) => setDraft({ ...draft, notes }),
                () => toast('Paste into the field instead'),
              )
            }
          >
            <ClipboardPaste size={16} />
            Paste
          </button>
        )}
      </div>
    </form>
  );
  const stop = () => setPasting(false);
  return (
    <div className="page">
      <header className="head">
        <Title kicker="From talk to tasks" title="Meetings" />
        <Me />
        <button
          className="btn paste-btn"
          aria-label="Paste notes from elsewhere"
          title="Paste notes from elsewhere"
          onClick={() => {
            setReading(null);
            setPasting(true);
          }}
        >
          <ClipboardPaste size={16} />
          <span>Paste notes</span>
        </button>
      </header>
      <div className="scroll meetings">
        <WisprMeetings
          wide={wide}
          open={wide ? reading?.id : undefined}
          onOpen={(m) => {
            setPasting(false);
            setReading({
              ...{ id: m.id, title: m.title, day: dayKey(new Date(m.start)), notes: '' },
              ...(m.link && { link: m.link }),
            });
          }}
        />
        {wide && review ? (
          review
        ) : wide && pasting ? (
          <section className="panel" aria-label="Paste notes">
            <div className="row">
              <h2 className="grow">Paste notes</h2>
              <button className="icon-btn" aria-label="Close" onClick={stop}>
                <X size={18} />
              </button>
            </div>
            {paste}
          </section>
        ) : (
          <StillOpen alone={wide} />
        )}
      </div>
      {!wide && review}
      {!wide && pasting && !reading && (
        <Modal title="Paste notes" wide onClose={stop}>
          {paste}
        </Modal>
      )}
      <Peek />
    </div>
  );
}
