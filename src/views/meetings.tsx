import { ClipboardPaste, Sparkles } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { DateField } from '@/components/fields';
import { StepsReview } from '@/components/steps-review';
import { useData } from '@/data';
import { stableId } from '@/lib/db';
import { displayName } from '@/lib/list-icons';
import type { Source } from '@/lib/next-steps';
import { undo } from '@/lib/store';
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
  const [me, setMe] = useState(prefs.meetings.me);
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
        <form className="meetings stack" onSubmit={(e) => void read(e)}>
          <p className="muted">
            Paste the notes of a meeting. Claude finds the next steps, and you choose which ones become your
            tasks and which ones you only follow. Nothing is added before you say so.
          </p>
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
      </div>
      {reading && (
        <StepsReview
          key={reading.id}
          source={reading}
          onClose={() => setReading(null)}
          onSaved={() => {
            setDraft({ title: '', day: today, notes: '' });
            toast('Steps saved', () => void undo());
          }}
        />
      )}
    </div>
  );
}
