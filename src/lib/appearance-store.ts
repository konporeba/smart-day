import { useSyncExternalStore } from 'react';
import {
  type Appearance,
  APPEARANCE_KEY,
  nextSwitch,
  PAPER,
  parseAppearance,
  type Scheme,
  schemeAt,
  toggled,
} from './appearance';

const device = matchMedia('(prefers-color-scheme: dark)');
const system = (): Scheme => (device.matches ? 'dark' : 'light');
const load = () => {
  try {
    return parseAppearance(localStorage.getItem(APPEARANCE_KEY));
  } catch {
    return parseAppearance(null);
  }
};
type State = { prefs: Appearance; scheme: Scheme };
const from = (prefs: Appearance): State => ({ prefs, scheme: schemeAt(prefs, new Date(), system()) });
let state = from(load());
let timer: ReturnType<typeof setTimeout>;
const watchers = new Set<() => void>();

function paint(fade: boolean) {
  const root = document.documentElement;
  if (fade) {
    root.classList.add('theme-fade');
    setTimeout(() => root.classList.remove('theme-fade'), 700);
  }
  root.dataset.theme = state.scheme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', PAPER[state.scheme]);
}
function apply(prefs: Appearance) {
  const next = from(prefs);
  const changed = next.scheme !== state.scheme;
  if (changed || prefs !== state.prefs) {
    state = next;
    if (changed) paint(true);
    watchers.forEach((w) => w());
  }
  clearTimeout(timer);
  const now = Date.now();
  const at = [nextSwitch(prefs, new Date())?.getTime(), Date.parse(prefs.override?.until ?? '')].filter(
    (t): t is number => !!t && t > now,
  );
  // Timers stop while a device sleeps, so a long wait is taken in steps.
  if (at.length) timer = setTimeout(recheck, Math.min(Math.min(...at) - now + 500, 30 * 60_000));
}
const recheck = () => apply(state.prefs);

/** Follows the clock, the device's own setting, and changes made in another tab. */
export function startAppearance() {
  paint(false);
  recheck();
  device.addEventListener('change', recheck);
  document.addEventListener('visibilitychange', recheck);
  window.addEventListener('storage', (e) => {
    if (e.key === APPEARANCE_KEY) apply(load());
  });
}
export function setAppearance(p: Partial<Appearance>) {
  const next = { ...state.prefs, ...p };
  try {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify(next));
  } catch {
    /* Private windows may refuse; the choice then lasts until the page closes. */
  }
  apply(next);
}
export const toggleScheme = () => setAppearance(toggled(state.prefs, new Date(), system()));
export const useAppearance = () =>
  useSyncExternalStore(
    (fn) => {
      watchers.add(fn);
      return () => {
        watchers.delete(fn);
      };
    },
    () => state,
  );
