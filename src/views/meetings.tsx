import { ClipboardPaste, Sparkles } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { DateField } from '@/components/fields';
import { StepsReview } from '@/components/steps-review';
import { WisprMeetings } from '@/components/wispr';
import { useData } from '@/data';
import { dayKey } from '@/lib/dates';
import { stableId } from '@/lib/db';
import { displayName } from '@/lib/list-icons';
import { type Source, unseen } from '@/lib/next-steps';
import { undo } from '@/lib/store';
import { notesOf } from '@/lib/wispr';
import { Title, toast } from '@/ui';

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

export function MeetingsPage() {
  const { prefs, setPrefs, today } = useData();
  const [reading, setReading] = useState<Source | null>(null);
  const [typed, setMe] = useState<string | null>(null);
  // Wispr Flow may tell it while this page is open.
  const me = typed ?? prefs.meetings.me;
  const [pasting, setPasting] = useState(false);
  const [draft, setDraft] = useState({ title: '', day: today, notes: '' });
  useEffect(() => {
    document.title = 'Meetings · SmartDay';
  }, []);
  const keepName = () => {
    const name = me.trim().replace(/\s+/g, ' ');
    if (name !== prefs.meetings.me)
      return setPrefs((now) => ({ meetings: { ...prefs.meetings, ...now.meetings, me: name } }));
  };
  const read = async (e: FormEvent) => {
    e.preventDefault();
    const notes = draft.notes.trim();
    if (!notes) return;
    await keepName();
    setReading({
      ...{ id: `paste-${stableId(notes)}`, day: draft.day, notes },
      title: draft.title.trim() || titleIn(notes) || 'Meeting',
    });
  };
  return (
    <div className="page">
      <header className="head">
        <Title kicker="From talk to tasks" title="Meetings" />
      </header>
      <div className="scroll">
        <div className="meetings stack">
          <p className="muted">
            Claude finds the next steps in the notes of a meeting. You choose which ones become your tasks and
            which ones you only follow. Nothing is added before you say so.
          </p>
          <WisprMeetings
            onOpen={(m) =>
              setReading({
                ...{ id: m.id, title: m.title, day: dayKey(new Date(m.start)), notes: '' },
                ...(m.link && { link: m.link }),
              })
            }
          />
          <label className="stack">
            Your name in the notes
            <input
              className="field"
              autoComplete="name"
              placeholder="So that your own steps are known"
              value={me}
              onChange={(e) => setMe(e.target.value)}
              onBlur={() => void keepName()}
            />
          </label>
          {!pasting && (
            <button className="btn paste" onClick={() => setPasting(true)}>
              <ClipboardPaste size={16} />
              Paste notes from elsewhere
            </button>
          )}
        </div>
        {pasting && (
          <form className="meetings stack" onSubmit={(e) => void read(e)}>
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
                rows={9}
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
        )}
      </div>
      {reading && (
        <StepsReview
          key={reading.id}
          source={reading}
          load={reading.notes ? undefined : (signal) => notesOf(reading.id, signal)}
          onClose={() => setReading(null)}
          onSaved={() => {
            setDraft({ title: '', day: today, notes: '' });
            toast(
              'Steps saved',
              () =>
                void undo().then(() =>
                  setPrefs((now) => ({
                    meetings: unseen({ ...prefs.meetings, ...now.meetings }, reading.id),
                  })),
                ),
            );
          }}
        />
      )}
    </div>
  );
}
