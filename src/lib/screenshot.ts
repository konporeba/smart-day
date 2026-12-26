/** What a picture of a work calendar holds. Shared by the app and the server function that has it read. */
export type Unclear = 'title' | 'day' | 'time';
export type Meeting = {
  title: string;
  place: string | null;
  day: string;
  /** Minutes of the day. */
  from: number;
  to: number;
  cancelled: boolean;
  /** What could not be read with certainty. */
  unclear: Unclear[];
  /** Where it is in the picture, as parts of its width and height. */
  at: [x: number, y: number] | null;
};
export type Reading = {
  /** The days the picture shows, and whether it shows their dates or only the weekdays. */
  days: string[];
  dated: boolean;
  /** The hours the picture shows; null when it has no hour lines. */
  hours: [from: number, to: number] | null;
  meetings: Meeting[];
  /** Days with more meetings than the picture shows, folded into something like "+2". */
  folded: string[];
};
/** Why a picture was not read. */
export type Trouble =
  'no-key' | 'bad-key' | 'no-credit' | 'busy' | 'slow' | 'too-big' | 'unreadable' | 'signed-out' | 'failed';

const TILE = 28;
const LONGEST = 2576;
const TILES = 4784;
const fits = (w: number, h: number) =>
  Math.ceil(w / TILE) * TILE <= LONGEST &&
  Math.ceil(h / TILE) * TILE <= LONGEST &&
  Math.ceil(w / TILE) * Math.ceil(h / TILE) <= TILES;
/** The largest size at which the picture is read as it is, rather than made smaller on the way. */
export function fitSize(w: number, h: number): [w: number, h: number] {
  if (fits(w, h)) return [w, h];
  if (h > w) {
    const [b, a] = fitSize(h, w);
    return [a, b];
  }
  let lo = 1;
  let hi = w;
  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (fits(mid, Math.max(1, Math.round((mid * h) / w)))) lo = mid;
    else hi = mid;
  }
  return [lo, Math.max(1, Math.round((lo * h) / w))];
}

export const isDay = (x: unknown): x is string =>
  typeof x === 'string' && /^\d{4}-\d\d-\d\d$/.test(x) && !Number.isNaN(Date.parse(`${x}T00:00:00Z`));
export function minutes(x: unknown): number | null {
  const m = typeof x === 'string' ? /^(\d\d?):(\d\d)$/.exec(x.trim()) : null;
  const at = m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  return at >= 0 && at <= 1440 && Number(m![2]) < 60 ? at : null;
}
type Loose = Record<string, unknown>;
const list = <T = unknown>(x: unknown): T[] => (Array.isArray(x) ? x : []);

/** Checks what was read and keeps only what makes sense. Whole days are left out: they take no time. */
export function tidy(raw: Loose, width: number, height: number): Reading {
  const days = [...new Set(list(raw.days).filter(isDay))].sort();
  const h = (raw.hours ?? {}) as Loose;
  const [from, to] = [minutes(h.from), minutes(h.to)];
  const meetings = list<Loose>(raw.events).flatMap((e): Meeting[] => {
    const start = minutes(e.start);
    // An end at 0:00 is the midnight that closes the day.
    const end = minutes(e.end) || (e.end === '00:00' ? 1440 : null);
    if (e.all_day || !isDay(e.day) || start === null || end === null || end <= start) return [];
    if (start === 0 && end === 1440) return [];
    const [x, y] = [Number(e.x) / width, Number(e.y) / height];
    const inside = x >= 0 && x <= 1 && y >= 0 && y <= 1;
    const title = String(e.title ?? '').trim();
    const unclear = (['title', 'day', 'time'] as const).filter((k) => list(e.unclear).includes(k));
    return [
      {
        title: title || 'Meeting',
        place: String(e.place ?? '').trim() || null,
        day: e.day,
        from: start,
        to: end,
        cancelled: !!e.cancelled,
        unclear: title || unclear.includes('title') ? unclear : ['title', ...unclear],
        at: inside ? [x, y] : null,
      },
    ];
  });
  return {
    days: days.length ? days : [...new Set(meetings.map((m) => m.day))].sort(),
    dated: raw.dates_visible !== false,
    hours: from !== null && to !== null && to > from ? [from, to] : null,
    meetings: meetings.sort((a, b) => a.day.localeCompare(b.day) || a.from - b.from || a.to - b.to),
    folded: [...new Set(list(raw.folded_days).filter(isDay))].sort(),
  };
}
