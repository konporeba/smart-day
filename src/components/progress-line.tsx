import { type PointerEvent, useState } from 'react';

const STEP = 5;
const fit = (n: number) => Math.max(0, Math.min(100, Math.round(n / STEP) * STEP));

/** The line under a task's date. A click or a drag along it sets how far the task has come. */
export function ProgressLine({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  /** The point under the pointer or the finger. */
  const [at, setAt] = useState<number | null>(null);
  const [held, setHeld] = useState(false);
  const point = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return fit((100 * (e.clientX - r.left)) / r.width);
  };
  const set = (n: number) => n !== value && onChange(n);
  const shown = held && at !== null ? at : value;
  return (
    <div
      className={`progress-line${at !== null ? ' on' : ''}`}
      role="slider"
      tabIndex={0}
      aria-label="Progress"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={shown}
      aria-valuetext={`${shown}%`}
      onPointerDown={(e) => {
        if (e.button) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setHeld(true);
        setAt(point(e));
      }}
      onPointerMove={(e) => setAt(point(e))}
      onPointerUp={(e) => {
        if (!held) return;
        setHeld(false);
        set(point(e));
        if (e.pointerType !== 'mouse') setAt(null);
      }}
      // The finger moved on to scroll, so nothing is set.
      onPointerCancel={() => {
        setHeld(false);
        setAt(null);
      }}
      onPointerLeave={() => !held && setAt(null)}
      onKeyDown={(e) => {
        const to = {
          ArrowRight: value + STEP,
          ArrowUp: value + STEP,
          ArrowLeft: value - STEP,
          ArrowDown: value - STEP,
          Home: 0,
          End: 100,
        }[e.key];
        if (to === undefined) return;
        // Up and Down otherwise move through the list of tasks.
        e.preventDefault();
        e.stopPropagation();
        set(fit(to));
      }}
    >
      {at !== null && !held && <i className="ahead" style={{ width: `${at}%` }} />}
      <i style={{ width: `${shown}%` }} />
      {at !== null && (
        <b style={{ left: `clamp(26px, ${at}%, calc(100% - 26px))` }} aria-hidden>
          {at}%
        </b>
      )}
    </div>
  );
}
