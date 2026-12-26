import type { ReactNode } from 'react';
import { Switch } from '@/ui';

/** One setting: its name on the left, what it is set to on the right. */
export function Opt({ name, hint, children }: { name: ReactNode; hint?: string; children: ReactNode }) {
  return (
    <div className="opt">
      <div>
        {name}
        {hint && <div className="muted small">{hint}</div>}
      </div>
      {children}
    </div>
  );
}
export function Check({
  name,
  hint,
  on,
  set,
}: {
  name: string;
  hint?: string;
  on: boolean;
  set: (on: boolean) => void;
}) {
  return (
    <label className="opt">
      <span>
        {name}
        {hint && (
          <span className="muted small" style={{ display: 'block' }}>
            {hint}
          </span>
        )}
      </span>
      <Switch label={name} on={on} onChange={set} />
    </label>
  );
}
