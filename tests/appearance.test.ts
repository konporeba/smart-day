import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  type Appearance,
  DEFAULT_APPEARANCE as D,
  nextSwitch,
  PAPER,
  parseAppearance,
  type Scheme,
  schemeAt,
  toggled,
} from '@/lib/appearance';

const at = (hhmm: string, day = 25) => new Date(`2026-12-${day}T${hhmm}:00`);
const with_ = (p: Partial<Appearance>): Appearance => ({ ...D, ...p });

describe('light or dark', () => {
  it('is light from 07:00 and dark from 19:00', () => {
    const got = ['00:00', '06:59', '07:00', '12:00', '18:59', '19:00', '23:59'].map((t) =>
      schemeAt(D, at(t), 'light'),
    );
    expect(got).toEqual(['dark', 'dark', 'light', 'light', 'light', 'dark', 'dark']);
  });
  it('can turn dark after midnight', () => {
    const late = with_({ dayStart: '09:00', nightStart: '01:00' });
    expect(['00:30', '01:00', '08:59', '09:00', '23:00'].map((t) => schemeAt(late, at(t), 'dark'))).toEqual([
      'light',
      'dark',
      'dark',
      'light',
      'light',
    ]);
  });
  it('asks the device only when told to', () => {
    expect(schemeAt(with_({ mode: 'system' }), at('12:00'), 'dark')).toBe('dark');
    expect(schemeAt(with_({ mode: 'light' }), at('23:00'), 'dark')).toBe('light');
    expect(schemeAt(with_({ mode: 'dark' }), at('12:00'), 'light')).toBe('dark');
  });
  it('knows when it changes next', () => {
    expect(nextSwitch(D, at('12:00'))).toEqual(at('19:00'));
    expect(nextSwitch(D, at('19:00'))).toEqual(at('07:00', 26));
    expect(nextSwitch(with_({ mode: 'dark' }), at('12:00'))).toBeNull();
    expect(nextSwitch(with_({ nightStart: '07:00' }), at('12:00'))).toBeNull();
  });
  it('switches by hand until the next scheduled change', () => {
    const dark = toggled(D, at('12:00'), 'light');
    expect(schemeAt(dark, at('18:59'), 'light')).toBe('dark');
    expect(schemeAt(dark, at('07:30', 26), 'light')).toBe('light');
    // A second press goes back to the schedule.
    expect(toggled(dark, at('12:05'), 'light')).toEqual(D);
    expect(toggled(with_({ mode: 'light' }), at('12:00'), 'light')).toEqual(with_({ mode: 'dark' }));
  });
  it('replaces damaged settings with the defaults', () => {
    for (const raw of [null, '', 'nonsense', '[]', '{"mode":"pink","dayStart":"7","override":{}}'])
      expect(parseAppearance(raw)).toEqual(D);
  });
});

describe('the first paint', () => {
  const code = readFileSync('public/theme.js', 'utf8');
  /** Runs public/theme.js as a page would, at a given moment. */
  const paint = (raw: string | null, now: Date, system: Scheme) => {
    const root = { dataset: {} as { theme?: string } };
    let bar = '';
    class Clock extends Date {
      constructor() {
        super(now);
      }
    }
    runInNewContext(code, {
      Date: Clock,
      localStorage: { getItem: () => raw },
      matchMedia: () => ({ matches: system === 'dark' }),
      document: {
        documentElement: root,
        querySelector: () => ({ setAttribute: (_: string, v: string) => (bar = v) }),
      },
    });
    return [root.dataset.theme, bar];
  };
  it('agrees with the app at every hour and setting', () => {
    const override = (scheme: Scheme) => ({ scheme, until: at('15:00').toISOString() });
    const settings: (Partial<Appearance> | null)[] = [
      null,
      {},
      { mode: 'light' },
      { mode: 'dark' },
      { mode: 'system' },
      { dayStart: '09:30', nightStart: '01:00' },
      { nightStart: '07:00' },
      { dayStart: 'soon' },
      { override: override('dark') },
      { mode: 'system', override: override('light') },
    ];
    for (const s of settings)
      for (const system of ['light', 'dark'] as const)
        for (let h = 0; h < 24; h++) {
          const raw = s && JSON.stringify(s);
          const now = at(`${String(h).padStart(2, '0')}:15`);
          const want = schemeAt(parseAppearance(raw), now, system);
          expect([raw, h, system, ...paint(raw, now, system)]).toEqual([raw, h, system, want, PAPER[want]]);
        }
  });
  it('uses the page colours of the stylesheet', () => {
    const papers = [...readFileSync('src/styles.css', 'utf8').matchAll(/--paper: (#\w+);/g)].map((m) => m[1]);
    expect(papers).toEqual([PAPER.light, PAPER.dark]);
    expect(readFileSync('index.html', 'utf8')).toContain(`content="${PAPER.light}"`);
  });
});
