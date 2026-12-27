import { type Prefs, useData } from '@/data';
import { displayName } from '@/lib/list-icons';
import { type Area, DEFAULT_RULES, guessArea, type Hours, type PlanRules, usualLength } from '@/lib/planner';
import type { List } from '@/lib/types';
import { lengthText } from '@/lib/when';
import { Seg, Stepper } from '@/ui';
import { ListIcon } from './item-icon';
import { Check, Opt } from './options';
import { TimeField } from './time-field';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const AREAS: [Area, string][] = [
  ['work', 'Work'],
  ['meeting', 'Meetings'],
  ['private', 'Private'],
  ['workout', 'Workouts'],
];
/** Every place a task can be in, with what it holds. */
export function useAreas(): { id: string; name: string; list?: List; area: Area }[] {
  const { lists, prefs } = useData();
  const area = (id: string, name: string) => prefs.plan.areas[id] ?? guessArea(name);
  return [
    { id: 'inbox', name: 'Inbox', area: area('inbox', '') },
    ...lists
      .filter((l) => l.kind === 'task')
      .map((list) => ({
        id: list.id,
        name: displayName(list.name),
        list,
        area: area(list.id, list.name),
      })),
  ];
}
/** Always starts from what is stored, so two quick changes keep each other. */
export const setRules = (setPrefs: ReturnType<typeof useData>['setPrefs'], p: Partial<PlanRules>) =>
  setPrefs((now: Partial<Prefs>) => ({ plan: { ...DEFAULT_RULES, ...now.plan, ...p } }));

function Range({ label, value, onChange }: { label: string; value: Hours; onChange: (h: Hours) => void }) {
  const [from, to] = value;
  return (
    <span className="row range">
      <TimeField
        label={`${label} from`}
        value={from}
        onChange={(m) => onChange([m, m < to ? to : Math.min(1439, m + 60)])}
      />
      –
      <TimeField
        label={`${label} until`}
        value={to}
        onChange={(m) => onChange([m > from ? from : Math.max(0, m - 60), m])}
      />
    </span>
  );
}
/** The owner's hours, and what each list holds. */
export function PlanRulesForm() {
  const { prefs, setPrefs } = useData();
  const r = prefs.plan;
  const areas = useAreas();
  const set = (p: Partial<PlanRules>) => void setRules(setPrefs, p);
  return (
    <>
      <p className="muted">Plan keeps to these. Meetings and repeating tasks are never moved.</p>
      <Opt name="Workdays">
        <div className="row wrap">
          {DAYS.map((name, d) => {
            const on = r.workDays.includes(d);
            return (
              <button
                key={name}
                className={`chip${on ? ' on' : ''}`}
                aria-pressed={on}
                onClick={() =>
                  set({ workDays: on ? r.workDays.filter((x) => x !== d) : [...r.workDays, d].sort() })
                }
              >
                {name}
              </button>
            );
          })}
        </div>
      </Opt>
      <Opt name="Work">
        <Range label="Work" value={r.work} onChange={(work) => set({ work })} />
      </Opt>
      <Check
        name="Lunch"
        hint="Kept free on workdays"
        on={!!r.lunch}
        set={(on) => set({ lunch: on ? DEFAULT_RULES.lunch : null })}
      />
      {r.lunch && (
        <Opt name="Lunch time">
          <Range label="Lunch" value={r.lunch} onChange={(lunch) => set({ lunch })} />
        </Opt>
      )}
      <Opt name="Private time on workdays">
        <Range label="Private time on workdays" value={r.evening} onChange={(evening) => set({ evening })} />
      </Opt>
      <Opt name="Private time on other days">
        <Range
          label="Private time on other days"
          value={r.weekend}
          onChange={(weekend) => set({ weekend })}
        />
      </Opt>
      <Check
        name="Time for workouts"
        hint="Nothing else goes here"
        on={!!r.sport}
        set={(on) => set({ sport: on ? DEFAULT_RULES.sport : null })}
      />
      {r.sport && (
        <Opt name="Workout time">
          <Range label="Workouts" value={r.sport} onChange={(sport) => set({ sport })} />
        </Opt>
      )}
      <Check
        name="Focus time"
        hint="Each workday, for high-priority work due in the next 4 weeks"
        on={r.focus > 0}
        set={(on) => set({ focus: on ? DEFAULT_RULES.focus : 0 })}
      />
      {r.focus > 0 && (
        <Opt name="Focus length" hint="Minutes">
          <Stepper
            label="Focus length"
            value={r.focus}
            min={15}
            max={240}
            by={15}
            whenDone
            onChange={(focus) => set({ focus })}
          />
        </Opt>
      )}
      <Check
        name="Guess missing lengths"
        hint={`Claude goes by the titles and by your other tasks. Without it, ${lengthText(usualLength(prefs.defaultMinutes))} is used.`}
        on={r.guess}
        set={(on) => set({ guess: on })}
      />
      <h2 style={{ margin: '26px 0 4px' }}>What each list holds</h2>
      {areas.map((a) => (
        <Opt
          key={a.id}
          name={
            <span className="row">
              <ListIcon list={a.list} size={17} />
              {a.name}
            </span>
          }
        >
          <Seg
            label={a.name}
            value={a.area}
            options={AREAS}
            onChange={(area) => set({ areas: { ...r.areas, [a.id]: area } })}
          />
        </Opt>
      ))}
    </>
  );
}
