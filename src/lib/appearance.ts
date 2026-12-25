/**
 * Light by day, dark in the evening. The choice belongs to the device and is not synced: a phone on the
 * night stand and a monitor at a desk can differ. public/theme.js repeats `schemeAt` for the first paint,
 * before the app has loaded; a test keeps the two in step.
 */
export type Scheme = 'light' | 'dark';
export type Mode = 'auto' | 'light' | 'dark' | 'system';
export type Appearance = {
  /** auto: by the clock. system: whatever the device itself is set to. */
  mode: Mode;
  /** "HH:MM" on the device's clock, when auto turns light. */
  dayStart: string;
  /** "HH:MM", when auto turns dark. */
  nightStart: string;
  /** From the sun and moon button: this scheme until `until`, then the schedule again. */
  override: { scheme: Scheme; until: string } | null;
};
export const DEFAULT_APPEARANCE: Appearance = {
  mode: 'auto',
  dayStart: '07:00',
  nightStart: '19:00',
  override: null,
};
export const APPEARANCE_KEY = 'smartday-appearance';
/** The page colour of each scheme, for the browser's own bars. Same as --paper in styles.css. */
export const PAPER: Record<Scheme, string> = { light: '#f4f5fa', dark: '#0c1020' };

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

/** What was saved, with anything damaged replaced by the default. */
export function parseAppearance(raw: string | null): Appearance {
  const D = DEFAULT_APPEARANCE;
  let v: Partial<Appearance> | null = null;
  try {
    v = JSON.parse(raw ?? 'null') as Partial<Appearance> | null;
  } catch {
    /* Not ours: the defaults. */
  }
  if (!v || typeof v !== 'object') return D;
  const clock = (x: unknown, or: string) => (typeof x === 'string' && HHMM.test(x) ? x : or);
  const o = v.override;
  return {
    mode: (['auto', 'light', 'dark', 'system'] as const).find((m) => m === v.mode) ?? D.mode,
    dayStart: clock(v.dayStart, D.dayStart),
    nightStart: clock(v.nightStart, D.nightStart),
    override:
      (o?.scheme === 'light' || o?.scheme === 'dark') && !Number.isNaN(Date.parse(o.until))
        ? { scheme: o.scheme, until: o.until }
        : null,
  };
}
export const liveOverride = (a: Appearance, now: Date) =>
  a.override && Date.parse(a.override.until) > now.getTime() ? a.override : null;

export function schemeAt(a: Appearance, now: Date, system: Scheme): Scheme {
  const flipped = liveOverride(a, now);
  if (flipped) return flipped.scheme;
  if (a.mode === 'system') return system;
  if (a.mode !== 'auto') return a.mode;
  const day = minutes(a.dayStart);
  const night = minutes(a.nightStart);
  const at = now.getHours() * 60 + now.getMinutes();
  // Night can start after midnight, so "by day" may wrap around it.
  const light = day === night || (day < night ? at >= day && at < night : at >= day || at < night);
  return light ? 'light' : 'dark';
}
/** When auto changes next, or null when it never does. */
export function nextSwitch(a: Appearance, now: Date): Date | null {
  if (a.mode !== 'auto' || a.dayStart === a.nightStart) return null;
  const [first] = [a.dayStart, a.nightStart]
    .map((t) => {
      const d = new Date(now);
      d.setHours(Math.floor(minutes(t) / 60), minutes(t) % 60, 0, 0);
      if (d <= now) d.setDate(d.getDate() + 1);
      return d;
    })
    .sort((x, y) => x.getTime() - y.getTime());
  return first!;
}
/** After the sun and moon button. A fixed mode swaps; otherwise the flip lasts until the next switch. */
export function toggled(a: Appearance, now: Date, system: Scheme): Appearance {
  const flip = schemeAt(a, now, system) === 'dark' ? 'light' : 'dark';
  if (a.mode === 'light' || a.mode === 'dark') return { ...a, mode: flip, override: null };
  if (liveOverride(a, now)) return { ...a, override: null };
  const until = nextSwitch(a, now) ?? new Date(now.getTime() + 12 * 3_600_000);
  return { ...a, override: { scheme: flip, until: until.toISOString() } };
}
