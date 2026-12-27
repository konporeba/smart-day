import { AudioLines, ChevronRight, RefreshCw, TriangleAlert, Unplug, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useData } from '@/data';
import { dateText, dayKey, dayLabel, time } from '@/lib/dates';
import { seen } from '@/lib/next-steps';
import type { Meeting } from '@/lib/notetaker';
import { connect, connected, disconnect, isNew, loadMeetings, NoMeetings, useWispr } from '@/lib/wispr';
import { ask, toast } from '@/ui';
import { isBegun } from './steps-review';

/** How many of the earlier ones are shown at first: beside the open meeting there is room for more. */
const SHOWN = { wide: 12, narrow: 5 };
/** Connects Wispr Flow, and lists the meetings that wait to be gone through. */
export function WisprMeetings({
  onOpen,
  open: reading,
  wide,
}: {
  onOpen: (m: Meeting) => void;
  /** The meeting that is open beside the list. */
  open?: string;
  wide: boolean;
}) {
  const { prefs, setPrefs, today } = useData();
  const wispr = useWispr();
  const [params, setParams] = useSearchParams();
  const [going, setGoing] = useState(false);
  const [all, setAll] = useState(false);
  /** The owner went to sign in, which may be happening in another window. */
  const [away, setAway] = useState(false);
  const own = prefs.meetings;
  const lost = wispr.trouble?.trouble === 'not-connected';
  const open = !own.wispr || lost;

  /** Only the server knows whether the sign-in worked: this window may have seen nothing of it. */
  const looking = useRef(false);
  const check = async () => {
    if (looking.current) return;
    looking.current = true;
    const got = await loadMeetings();
    looking.current = false;
    if (!got) return false;
    setAway(false);
    await setPrefs((now) => ({ meetings: connected(now.meetings, got.me, today) }));
    toast('Wispr Flow is connected');
    return true;
  };
  const answer = params.get('wispr');
  useEffect(() => {
    if (answer) setParams({}, { replace: true });
    if (answer === 'no') toast('Wispr Flow was not connected');
    else if (answer || open) void check();
  }, []);
  useEffect(() => {
    if (!away) return;
    const back = () => {
      if (document.visibilityState === 'visible') void check();
    };
    // A window that was in sight all the time only gets the focus back.
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, [away]);

  const begin = () => {
    setGoing(true);
    connect()
      .then(() => setAway(true))
      .catch((e) => toast(e instanceof NoMeetings ? e.message : 'That did not work'))
      .finally(() => setGoing(false));
  };
  const trouble = wispr.trouble && !lost && (
    <p className="trouble small" role="alert">
      <TriangleAlert size={16} aria-hidden />
      <span>{wispr.trouble.message}</span>
    </p>
  );
  if (open)
    return (
      <section className="panel wispr">
        <h2>
          <AudioLines size={19} aria-hidden />
          {lost && own.wispr ? 'Wispr Flow has to be connected again' : 'Get meetings from Wispr Flow'}
        </h2>
        <p className="muted">
          {away
            ? 'Sign in at Wispr Flow in the window that opened, and allow it there. Your meetings appear here when you come back.'
            : 'You sign in at Wispr Flow and allow it there. SmartDay then lists your meetings and reads the notes of those you open. It never reads transcripts and changes nothing there.'}
        </p>
        {trouble}
        <div className="row wrap">
          {away && (
            <button
              className="btn main"
              disabled={wispr.busy}
              onClick={() =>
                void check().then((yes) => {
                  if (yes === false) toast('Not connected yet');
                })
              }
            >
              {wispr.busy ? 'One moment…' : 'I have allowed it'}
            </button>
          )}
          <button className={away ? 'btn' : 'btn main'} disabled={going || wispr.busy} onClick={begin}>
            {!away && (going || wispr.busy)
              ? 'One moment…'
              : away || own.wispr
                ? 'Connect again'
                : 'Connect Wispr Flow'}
          </button>
        </div>
      </section>
    );

  const shown = wide ? SHOWN.wide : SHOWN.narrow;
  const list = wispr.list ?? [];
  const fresh = list.filter((m) => isNew(m, own));
  const rest = list.filter((m) => !fresh.includes(m));
  const row = (m: Meeting) => {
    const at = new Date(m.start);
    const read = own.read[m.id];
    const isFresh = fresh.includes(m);
    return (
      <li key={m.id}>
        <button
          className="open"
          disabled={!m.ready}
          aria-current={m.id === reading || undefined}
          onClick={() => onOpen(m)}
        >
          <span className="what">
            <span className="name">{m.title}</span>
            <small>
              {dayLabel(dayKey(at), today)} {time(at)}
              {!m.ready && ', the notes are still being written'}
              {read && `, gone through ${dateText(read, today)}`}
              {isBegun(m.id) && ', not saved yet'}
            </small>
          </span>
          <ChevronRight size={17} aria-hidden />
        </button>
        {isFresh && m.ready && (
          <button
            className="icon-btn"
            aria-label={`Nothing to do from “${m.title}”`}
            title="Nothing to do"
            onClick={() => void setPrefs((now) => ({ meetings: seen(now.meetings, m.id, today) }))}
          >
            <X size={17} />
          </button>
        )}
      </li>
    );
  };
  return (
    <section className="panel wispr">
      <h2>
        <AudioLines size={19} aria-hidden />
        <span className="grow">From Wispr Flow</span>
        <button
          className="icon-btn"
          aria-label="Look again"
          title="Look again"
          disabled={wispr.busy}
          onClick={() => void loadMeetings()}
        >
          <RefreshCw size={17} className={wispr.busy ? 'turning' : ''} />
        </button>
        <button
          className="icon-btn"
          aria-label="Disconnect Wispr Flow"
          title="Disconnect"
          onClick={() =>
            void ask({
              title: 'Disconnect Wispr Flow?',
              text: 'Your tasks stay. You can connect it again at any time.',
              yes: 'Disconnect',
            }).then(async (yes) => {
              if (!yes) return;
              try {
                await disconnect();
                await setPrefs((now) => ({
                  meetings: { me: own.me, read: own.read, ...now.meetings, wispr: undefined },
                }));
              } catch (e) {
                toast(e instanceof NoMeetings ? e.message : 'That did not work');
              }
            })
          }
        >
          <Unplug size={17} />
        </button>
      </h2>
      {trouble}
      {fresh.length > 0 && (
        <>
          <h3>New</h3>
          <ul>{fresh.map(row)}</ul>
        </>
      )}
      {!fresh.length && (wispr.list || wispr.trouble ? !wispr.trouble : true) && (
        <p className="muted">
          {wispr.list ? 'No new meetings. They appear here once their notes are written.' : 'Looking…'}
        </p>
      )}
      {rest.length > 0 && (
        <>
          <h3>Earlier</h3>
          <ul className="rest">{(all ? rest : rest.slice(0, shown)).map(row)}</ul>
          {!all && rest.length > shown && (
            <button className="link small" onClick={() => setAll(true)}>
              {rest.length - shown} more
            </button>
          )}
        </>
      )}
    </section>
  );
}
