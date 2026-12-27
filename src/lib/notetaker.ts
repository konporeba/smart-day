/** What the app and the `wispr` function say to each other. */

export type Meeting = {
  id: string;
  title: string;
  /** When it began, in UTC. */
  start: string;
  /** Where the notes can be read. */
  link: string | null;
  /** Whether the notes are written. */
  ready: boolean;
};
export type Wish =
  /** `back`: the address to go to after signing in. */
  | { do: 'connect'; back: string }
  | { do: 'disconnect' }
  /** The meetings of the last days, the latest first. `me`: the owner's name there. */
  | { do: 'meetings' }
  | { do: 'notes'; id: string };
export type Listing = { meetings: Meeting[]; me: string | null };
export type Trouble =
  | 'signed-out'
  /** Never connected, or the connection has ended. */
  | 'not-connected'
  /** Wispr Flow said no; `why` has its words. */
  | 'refused'
  | 'busy'
  | 'slow'
  | 'failed';
