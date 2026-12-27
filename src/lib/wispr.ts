/** The meetings in Wispr Flow, through the `wispr` function. They are looked up when needed and not kept on the device. */
import { useSyncExternalStore } from 'react';
import type { Prefs } from '@/data';
import { addDays, dayKey } from './dates';
import { demo } from './db';
import type { Listing, Meeting, Trouble, Wish } from './notetaker';
import { supabase } from './sync';

const WHY: Record<Trouble | 'offline', string> = {
  'signed-out': 'Your sign-in to SmartDay has run out. Sign in again first.',
  'not-connected': 'The connection to Wispr Flow has ended. Connect it again.',
  refused: 'Wispr Flow did not allow this.',
  busy: 'Too many requests at the moment. A minute usually helps.',
  slow: 'Wispr Flow took too long to answer.',
  failed: 'Wispr Flow could not be read.',
  offline: 'The server cannot be reached. Check the connection.',
};
export class NoMeetings extends Error {
  constructor(
    readonly trouble: Trouble | 'offline',
    why?: string,
  ) {
    super(why ? `Wispr Flow says: ${why}` : WHY[trouble]);
  }
}
async function ask<T>(wish: Wish, signal?: AbortSignal): Promise<T> {
  if (import.meta.env.DEV && demo) return (await import('@/demo')).demoWispr(wish) as Promise<T>;
  const { data, error } = await supabase.functions.invoke('wispr', { body: wish, signal });
  if (!error) return data as T;
  const answer = (error as { context?: unknown }).context;
  if (!(answer instanceof Response)) throw new NoMeetings('offline');
  const { trouble, why } = (await answer.json().catch(() => ({}))) as { trouble?: Trouble; why?: string };
  throw new NoMeetings(trouble ?? 'failed', why);
}

export type Wispr = { busy: boolean; list: Meeting[] | null; trouble: NoMeetings | null };
let state: Wispr = { busy: false, list: null, trouble: null };
let at = 0;
const listeners = new Set<() => void>();
const show = (next: Partial<Wispr>) => {
  state = { ...state, ...next };
  listeners.forEach((fn) => fn());
};
const listen = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
export const useWispr = () => useSyncExternalStore(listen, () => state);

let running: Promise<Listing | null> | null = null;
/** Looks the meetings up. Gives what came back, or null when that did not work. */
export function loadMeetings(): Promise<Listing | null> {
  running ??= (async () => {
    show({ busy: true });
    try {
      const got = await ask<Listing>({ do: 'meetings' });
      at = Date.now();
      show({ busy: false, list: got.meetings, trouble: null });
      return got;
    } catch (e) {
      const trouble = e instanceof NoMeetings ? e : new NoMeetings('failed');
      show({ busy: false, trouble, ...(trouble.trouble === 'not-connected' && { list: null }) });
      return null;
    } finally {
      running = null;
    }
  })();
  return running;
}
const OLD = 15 * 60_000;
/** Keeps the list fresh while the app is in use: at the start, and on coming back after a while. */
export function watchMeetings(): () => void {
  const look = () => {
    if (document.visibilityState === 'visible' && navigator.onLine && Date.now() - at > OLD)
      void loadMeetings();
  };
  look();
  document.addEventListener('visibilitychange', look);
  return () => document.removeEventListener('visibilitychange', look);
}
export const notesOf = async (id: string, signal?: AbortSignal) => {
  const { notes } = await ask<{ notes: string }>({ do: 'notes', id }, signal);
  if (!notes.trim()) throw new NoMeetings('refused', 'there are no notes for this meeting.');
  return notes;
};

/**
 * An app on the home screen or in the Dock. On an iPhone other sites open in a window of their own, which has to be
 * closed by hand; on a Mac the sign-in can also end in the window of the app itself.
 */
export const inWindow = () => matchMedia('(display-mode: standalone)').matches;
/** Goes to Wispr Flow to sign in there. */
export async function connect(): Promise<void> {
  const back = `${location.origin}/${inWindow() ? 'connected' : 'meetings'}`;
  const { url } = await ask<{ url: string }>({ do: 'connect', back });
  if (url) location.assign(url);
}
export async function disconnect(): Promise<void> {
  await ask({ do: 'disconnect' });
  at = 0;
  show({ list: null, trouble: null });
}

type Kept = Prefs['meetings'];
/** So many days before connecting still count as new; what is older waits below, without being counted. */
const BEFORE = 7;
/** Remembers the connection, so that every device looks for meetings. The name is only filled in when there is none. */
export const connected = (was: Kept | undefined, me: string | null, today: string): Kept => ({
  ...{ read: {}, ...was },
  me: was?.me || me || '',
  wispr: was?.wispr ?? addDays(today, -BEFORE),
});
export const isNew = (m: Meeting, { read, wispr }: Kept) =>
  !read[m.id] && !!wispr && dayKey(new Date(m.start)) >= wispr;
/** How many meetings wait to be gone through. */
export const waitingMeetings = ({ list }: Wispr, kept: Kept) =>
  kept.wispr && list ? list.filter((m) => m.ready && isNew(m, kept)).length : 0;
