import { CircleCheck, type LucideIcon, MonitorSmartphone, Moon, Sun, Sunrise } from 'lucide-react';
import { liveOverride, type Mode, nextSwitch, type Scheme } from '@/lib/appearance';
import { setAppearance, useAppearance } from '@/lib/appearance-store';
import { dayKey, dayLabel, time } from '@/lib/dates';

const MODES: { mode: Mode; name: string; Icon: LucideIcon; hint: string }[] = [
  { mode: 'auto', name: 'By time of day', Icon: Sunrise, hint: 'Light by day, dark in the evening' },
  { mode: 'light', name: 'Light', Icon: Sun, hint: 'Always light' },
  { mode: 'dark', name: 'Dark', Icon: Moon, hint: 'Always dark' },
  {
    mode: 'system',
    name: 'Like my device',
    Icon: MonitorSmartphone,
    hint: 'Follows the setting of this device',
  },
];
/** A tiny screen in one scheme, or split in two where it changes. */
function Preview({ schemes }: { schemes: Scheme[] }) {
  return (
    <span className="preview" aria-hidden>
      {schemes.map((s) => (
        <span key={s} className={s}>
          <i />
          <i />
          <i />
        </span>
      ))}
    </span>
  );
}
const when = (d: Date) => {
  const label = dayLabel(dayKey(d));
  return label === 'Today' ? time(d) : `${time(d)} ${label === 'Tomorrow' ? 'tomorrow' : label}`;
};
export function AppearanceSettings() {
  const { prefs, scheme } = useAppearance();
  const now = new Date();
  const flip = liveOverride(prefs, now);
  const next = nextSwitch(prefs, now);
  const setTime = (key: 'dayStart' | 'nightStart', v: string) => {
    if (v) setAppearance({ [key]: v, override: null });
  };
  return (
    <section className="panel stack" style={{ margin: '10px 0 8px' }}>
      <div className="modes" role="radiogroup" aria-label="Light or dark">
        {MODES.map(({ mode, name, Icon, hint }) => {
          const on = prefs.mode === mode;
          return (
            <button
              key={mode}
              role="radio"
              aria-checked={on}
              title={hint}
              className={on ? 'on' : ''}
              onClick={() => setAppearance({ mode, override: null })}
            >
              <Preview schemes={mode === 'light' || mode === 'dark' ? [mode] : ['light', 'dark']} />
              <span className="row" style={{ gap: 6 }}>
                {on ? <CircleCheck size={15} /> : <Icon size={15} />}
                {name}
              </span>
            </button>
          );
        })}
      </div>
      {prefs.mode === 'auto' && (
        <div className="row wrap" style={{ gap: 16 }}>
          <label className="row">
            <Sun size={16} style={{ color: 'var(--sun)' }} />
            Light from
            <input
              className="field"
              style={{ width: 'auto' }}
              type="time"
              value={prefs.dayStart}
              onChange={(e) => setTime('dayStart', e.target.value)}
            />
          </label>
          <label className="row">
            <Moon size={16} style={{ color: 'var(--q2)' }} />
            Dark from
            <input
              className="field"
              style={{ width: 'auto' }}
              type="time"
              value={prefs.nightStart}
              onChange={(e) => setTime('nightStart', e.target.value)}
            />
          </label>
        </div>
      )}
      <div className="row wrap muted small" role="status">
        {flip
          ? `Switched to ${flip.scheme} until ${when(new Date(flip.until))}.`
          : prefs.mode === 'auto'
            ? next
              ? `Now ${scheme}, until ${when(next)}.`
              : 'Both times are the same, so it stays light.'
            : `${MODES.find((m) => m.mode === prefs.mode)!.hint}.`}
        {flip && (
          <button className="btn small" onClick={() => setAppearance({ override: null })}>
            Back to {prefs.mode === 'auto' ? 'the schedule' : 'the setting'}
          </button>
        )}
        <span>This choice is for this device only.</span>
      </div>
    </section>
  );
}
