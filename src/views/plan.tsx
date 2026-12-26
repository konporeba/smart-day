import {
  CalendarCheck2,
  Check,
  ChevronLeft,
  CircleCheck,
  Ellipsis,
  ImagePlus,
  Info,
  Lock,
  Repeat,
  SlidersHorizontal,
} from 'lucide-react';
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Select } from '@/components/fields';
import { OutlookModal, picturesIn } from '@/components/outlook';
import { Peek, usePeek } from '@/components/peek';
import { AREAS, PlanRulesForm, setRules, useAreas } from '@/components/plan-rules';
import { TaskCard } from '@/components/task-card';
import { useData } from '@/data';
import { columns } from '@/lib/calendar';
import { fromDay } from '@/lib/dates';
import { displayName } from '@/lib/list-icons';
import {
  type Answers,
  areaBy,
  type DayPlan,
  type Decision,
  type Hours,
  hoursFor,
  type Kind,
  type Load,
  makePlan,
  percent,
  type Placed,
  planDays,
  type Rest,
} from '@/lib/planner';
import { applyPlan } from '@/lib/tasks';
import type { Task } from '@/lib/types';
import { clockText, lengthText } from '@/lib/when';
import { at, Menu, Modal, type Point, Seg, Title, toast, useMedia } from '@/ui';

const COUNTS: [string, string][] = [
  ['1', 'Tomorrow'],
  ['3', '3 days'],
  ['7', '7 days'],
];
const TAGS: Record<Kind, string> = {
  late: 'Overdue',
  slips: 'Keeps slipping',
  today: 'Still open',
  old: 'Still needed?',
  missed: 'Missed',
  past: 'Past meeting',
  clash: 'Overlap',
  hours: 'Wrong hours',
  full: 'Does not fit',
  focus: 'Focus time',
};
const LENGTHS = [10, 15, 20, 30, 45, 60, 90, 120, 180, 240];

/** What was chosen today, kept on this device so that leaving the page loses nothing. */
function useAnswers(today: string): [Answers, (change: (a: Answers) => Answers) => void] {
  const [kept, setKept] = useState<{ day: string; answers: Answers }>(() => {
    try {
      const x = JSON.parse(localStorage.getItem('sd-plan') ?? '');
      if (x.day === today) return x;
    } catch {
      // Nothing kept, or not readable: start afresh.
    }
    return { day: today, answers: {} };
  });
  const answers = kept.day === today ? kept.answers : NONE;
  return [
    answers,
    (change) => {
      const next = { day: today, answers: change(answers) };
      setKept(next);
      localStorage.setItem('sd-plan', JSON.stringify(next));
    },
  ];
}
const NONE: Answers = {};

type Act = {
  open: (id: string) => void;
  answer: (key: string, value: string) => void;
};

export function PlanPage() {
  const d = useData();
  const { prefs, look, putOffs, today } = d;
  const phone = useMedia('(max-width: 760px)');
  const [count, setCount] = useState(() => localStorage.getItem('sd-plan-days') ?? '3');
  const [answers, setAnswers] = useAnswers(today);
  const [rules, setOpenRules] = useState(false);
  const [saving, setSaving] = useState(false);
  /** Pictures of the work calendar; null while their window is closed. */
  const [shots, setShots] = useState<File[] | null>(null);
  const addShots = (more: File[]) => setShots((s) => [...(s ?? []), ...more]);
  const [peeked, peek] = usePeek();
  const [point, setPoint] = useState<Point>({ x: 0, y: 0 });
  const press = useRef({ x: innerWidth / 2 - 240, y: 120 });
  useEffect(() => {
    document.title = 'Plan · SmartDay';
    const down = (e: globalThis.PointerEvent) => (press.current = { x: e.clientX, y: e.clientY });
    addEventListener('pointerdown', down, true);
    return () => removeEventListener('pointerdown', down, true);
  }, []);
  // A screenshot can be pasted anywhere on this page.
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const more = picturesIn(e.clipboardData);
      if (!more.length) return;
      e.preventDefault();
      addShots(more);
    };
    addEventListener('paste', paste);
    return () => removeEventListener('paste', paste);
  }, []);
  // Suggestions for today move on every five minutes, not every time the clock ticks.
  const beat = Math.floor(d.now / 300_000);
  const plan = useMemo(() => {
    const now = new Date(d.now);
    return makePlan({
      tasks: d.tasks,
      now,
      days: planDays(Number(count), now, prefs.plan),
      rules: prefs.plan,
      areaOf: areaBy(prefs.plan, look.lists),
      putOffs,
      answers,
      usual: prefs.defaultMinutes || 30,
    });
  }, [d.tasks, beat, count, prefs.plan, look.lists, putOffs, answers, prefs.defaultMinutes]);

  const open = (id: string | null) => {
    if (id) {
      const { x, y } = press.current;
      const el = document
        .elementsFromPoint(x, y)
        .map((e) => e.closest<HTMLElement>('[data-task]'))
        .find((e) => e?.dataset.task === id);
      const r = el?.getBoundingClientRect() ?? new DOMRect(x, y, 0, 0);
      setPoint({ x: r.right + 8, y: r.top, flip: r.left - 8 });
    }
    peek(id);
  };
  const act: Act = { open, answer: (key, value) => setAnswers((a) => ({ ...a, [key]: value })) };
  const apply = async () => {
    setSaving(true);
    try {
      await applyPlan(plan.actions, prefs);
      toast('Plan applied', true);
    } finally {
      setSaving(false);
    }
  };
  const n = plan.actions.length;
  const [first, last] = [plan.days[0]!.day, plan.days.at(-1)!.day];
  const head = {
    title: 'Plan',
    kicker: first === last ? weekdayText(first) : `${weekdayText(first)} – ${weekdayText(last)}`,
  };
  const span = (
    <Seg
      label="Days to plan"
      fill={phone}
      value={count}
      options={COUNTS}
      onChange={(v) => {
        setCount(v);
        localStorage.setItem('sd-plan-days', v);
      }}
    />
  );
  const options = (
    <button
      className="icon-btn"
      aria-label="Planning rules"
      title="Planning rules"
      onClick={() => setOpenRules(true)}
    >
      <SlidersHorizontal size={18} />
    </button>
  );
  const outlook = (
    <button
      className={phone ? 'icon-btn' : 'btn from-outlook'}
      aria-label="Add Outlook screenshot"
      title="Add Outlook screenshot"
      onClick={() => setShots([])}
    >
      <ImagePlus size={phone ? 18 : 16} />
      {!phone && <span>Add Outlook screenshot</span>}
    </button>
  );
  const applyButton = (
    <button className="btn main" disabled={!n || saving} onClick={() => void apply()}>
      <Check size={16} />
      {n ? `Apply ${n} change${n === 1 ? '' : 's'}` : 'Nothing to change'}
    </button>
  );
  const parts = { plan, act, onRules: () => setOpenRules(true) };
  return (
    <>
      <header className="head planner-head">
        <Title {...head} />
        {!phone && span}
        {outlook}
        {options}
        {!phone && applyButton}
      </header>
      {phone ? (
        <Steps {...parts} key={count} span={span} apply={applyButton} onAll={() => setAnswers(() => ({}))} />
      ) : (
        <div className="planner">
          <section className="asks" aria-label="Decisions">
            <header className="row">
              <h2 className="grow">{summary(plan.decisions.length, n)}</h2>
              {Object.keys(answers).length > 0 && n > 0 && (
                <button className="link" onClick={() => setAnswers(() => ({}))}>
                  Use all suggestions
                </button>
              )}
            </header>
            {!prefs.plan.seen && <FirstRules onChange={parts.onRules} />}
            {!plan.decisions.length && !plan.rest.length && <AllSet />}
            {plan.decisions.map((x) => (
              <Ask key={x.key} decision={x} act={act} />
            ))}
            {plan.rest.length > 0 && <RestCard rest={plan.rest} act={act} />}
            {plan.notes.length > 0 && <Notes notes={plan.notes} />}
          </section>
          <Days days={plan.days} act={act} lit={peeked} />
        </div>
      )}
      {rules && (
        <Modal title="Planning rules" wide onClose={() => setOpenRules(false)}>
          <PlanRulesForm />
          <div className="row answers">
            <button
              className="btn main"
              onClick={() => {
                void setRules(d.setPrefs, { seen: true });
                setOpenRules(false);
              }}
            >
              Done
            </button>
          </div>
        </Modal>
      )}
      {shots && <OutlookModal files={shots} onFiles={addShots} onClose={() => setShots(null)} />}
      {phone ? (
        <Peek />
      ) : (
        peeked && (
          <TaskCard
            id={peeked}
            draft={null}
            point={point}
            onClose={() => open(null)}
            onOpen={(id) => open(id)}
          />
        )
      )}
    </>
  );
}
const weekdayText = (day: string) =>
  fromDay(day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const summary = (decisions: number, changes: number) =>
  decisions
    ? `${decisions} decision${decisions === 1 ? '' : 's'}`
    : changes
      ? 'Nothing to decide'
      : 'Your days are planned';

function AllSet() {
  return (
    <div className="ask row">
      <CircleCheck size={20} style={{ color: 'var(--brand)', flex: 'none' }} />
      <span className="muted small">Every task in these days has its time. Nothing is late.</span>
    </div>
  );
}
/** Shown until the owner has looked the rules over: which list is work decides where a task may go. */
function FirstRules({ onChange }: { onChange: () => void }) {
  const { prefs, setPrefs } = useData();
  const areas = useAreas();
  const { work, evening } = prefs.plan;
  return (
    <article className="ask first">
      <b>Are your lists in the right place?</b>
      <p className="muted small">
        Work goes in {hours(work)}, private tasks in {hours(evening)} on workdays.
      </p>
      <dl className="small">
        {AREAS.map(([area, name]) => {
          const own = areas.filter((a) => a.area === area).map((a) => a.name);
          return (
            own.length > 0 && (
              <div key={area}>
                <dt>{name}</dt>
                <dd>{own.join(', ')}</dd>
              </div>
            )
          );
        })}
      </dl>
      <div className="row wrap">
        <button className="btn small main" onClick={() => void setRules(setPrefs, { seen: true })}>
          Looks right
        </button>
        <button className="btn small" onClick={onChange}>
          Change
        </button>
      </div>
    </article>
  );
}
const hours = ([from, to]: Hours) => `${clockText(from)}–${clockText(to)}`;

/** How long a task takes, for one that does not say so. */
function Length({ task, guess, act }: { task: Task; guess: number; act: Act }) {
  const options = [...new Set([...LENGTHS, guess])].sort((a, b) => a - b);
  return (
    <span className="guess" title="This task does not say how long it takes">
      <Select
        label={`Length of ${task.title}`}
        value={guess}
        options={options.map((m) => [m, lengthText(m)] as const)}
        onChange={(m) => act.answer(`length:${task.id}`, String(m))}
      />
    </span>
  );
}
function Name({ task, act }: { task: Task; act: Act }) {
  return (
    <button className="name" data-task={task.id} onClick={() => act.open(task.id)}>
      {task.title || 'Untitled'}
    </button>
  );
}
/** Where a task is, how long it takes and why it is asked about. */
function Why({ decision: x, act }: { decision: Decision; act: Act }) {
  const { listOf } = useData();
  const list = listOf(x.task);
  return (
    <div className="why">
      <span>
        {displayName(list?.name ?? 'Inbox')} · {x.why}
      </span>
      {x.guess !== null && <Length task={x.task} guess={x.guess} act={act} />}
    </div>
  );
}
function Ask({
  decision: x,
  act,
  tall,
  onPick,
}: {
  decision: Decision;
  act: Act;
  tall?: boolean;
  onPick?: () => void;
}) {
  const [menu, setMenu] = useState<Point | null>(null);
  const other = x.more.find((o) => o.id === x.choice);
  const pick = (id: string) => {
    act.answer(x.key, id);
    onPick?.();
  };
  return (
    <article className={`ask${tall ? ' tall' : ''}`} data-kind={x.kind}>
      <header>
        <Name task={x.task} act={act} />
        <span className="tag">{TAGS[x.kind]}</span>
      </header>
      <Why decision={x} act={act} />
      <div className="choices" role="group" aria-label={`What to do with ${x.task.title}`}>
        {[...x.options, ...(other ? [other] : [])].map((o) => (
          <button key={o.id} className="choice" aria-pressed={o.id === x.choice} onClick={() => pick(o.id)}>
            {o.label}
          </button>
        ))}
        {x.more.length > 0 && (
          <button
            className="choice more"
            aria-label={`More choices for ${x.task.title}`}
            aria-haspopup="menu"
            onClick={(e) => setMenu(at(e))}
          >
            {tall ? 'Something else' : <Ellipsis size={16} />}
          </button>
        )}
      </div>
      {menu && (
        <Menu
          point={menu}
          onClose={() => setMenu(null)}
          items={x.more.map((o) => ({ label: o.label, on: o.id === x.choice, onPick: () => pick(o.id) }))}
        />
      )}
    </article>
  );
}
function RestCard({ rest, act }: { rest: Rest[]; act: Act }) {
  const on = rest.filter((r) => r.on).length;
  return (
    <article className="ask rest">
      <header>
        <b className="grow">
          {on} task{on === 1 ? ' gets' : 's get'} a time
        </b>
      </header>
      {rest.map((r) => (
        <div key={r.task.id} className="rest-row">
          <input
            type="checkbox"
            aria-label={`Give ${r.task.title} a time`}
            checked={r.on}
            onChange={() => act.answer(`time:${r.task.id}`, r.on ? 'no' : 'yes')}
          />
          <Name task={r.task} act={act} />
          {r.guess !== null && <Length task={r.task} guess={r.guess} act={act} />}
          <time className={r.on ? '' : 'off'}>{r.when}</time>
        </div>
      ))}
    </article>
  );
}
function Notes({ notes }: { notes: string[] }) {
  return (
    <article className="ask notes-card">
      <b className="row">
        <Info size={16} />
        Worth knowing
      </b>
      <ul>
        {notes.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </article>
  );
}

const hoursText = (l: Load) => `${lengthText(l.used)} of ${lengthText(l.room)}`;
/** How full one kind of time is on a day, in percent. */
function Meter({ name, load, kind }: { name: string; load: Load; kind: 'work' | 'home' }) {
  const p = percent(load);
  return (
    <div
      className={`meter ${kind}${p !== null && p > 100 ? ' over' : ''}`}
      title={`${name}: ${hoursText(load)}`}
    >
      <span>{name}</span>
      <i>
        <i style={{ width: `${Math.min(100, p ?? 0)}%` }} />
      </i>
      <b>{p === null ? '–' : `${p}%`}</b>
    </div>
  );
}
function Meters({ day }: { day: DayPlan }) {
  return (
    <>
      {day.work ? <Meter name="Work" load={day.work} kind="work" /> : <div className="meter">Day off</div>}
      <Meter name="Private" load={day.home} kind="home" />
    </>
  );
}
const dayText = (day: string, today: string) =>
  day === today ? 'Today' : fromDay(day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' });

const HOUR = 44;
/** The days as the plan would leave them. */
function Days({ days, act, lit }: { days: DayPlan[]; act: Act; lit: string | null }) {
  const { prefs, today, now } = useData();
  const rules = prefs.plan;
  const box = useRef<HTMLDivElement>(null);
  const all = days.flatMap((d) => d.blocks);
  const begins = [...all.map((b) => b.from), rules.sport?.[0] ?? rules.work[0], rules.weekend[0]];
  const ends = [...all.map((b) => b.to), rules.evening[1], rules.weekend[1]];
  const h0 = Math.floor(Math.min(...begins) / 60);
  const h1 = Math.min(24, Math.ceil(Math.max(...ends) / 60));
  const top = (m: number) => ((m - h0 * 60) / 60) * HOUR;
  // The working day first: early hours are a scroll away.
  useLayoutEffect(() => {
    box.current?.scrollTo({ top: Math.max(0, top(rules.work[0]) - HOUR * 1.4) });
  }, [h0]);
  const minute = new Date(now).getHours() * 60 + new Date(now).getMinutes();
  const grid: CSSProperties = { gridTemplateColumns: `48px repeat(${days.length}, minmax(0, 1fr))` };
  return (
    <section className="sheet days" aria-label="Days" style={{ ['--hour' as string]: `${HOUR}px` }}>
      <div className="over-days" style={{ minWidth: 48 + days.length * 112 }}>
        <div className="tops" style={grid}>
          <span />
          {days.map((d) => (
            <div key={d.day}>
              <b>{dayText(d.day, today)}</b>
              <Meters day={d} />
              {[...d.bars, ...d.loose].map((t) => (
                <button
                  key={t.id}
                  className="loose"
                  data-task={t.id}
                  title={d.loose.includes(t) ? `${t.title}: no time yet` : `${t.title}: all day`}
                  onClick={() => act.open(t.id)}
                >
                  {t.title}
                </button>
              ))}
            </div>
          ))}
        </div>
        <div ref={box} className="hours">
          <div className="lanes" style={{ ...grid, height: (h1 - h0) * HOUR }}>
            <div className="lane">
              {Array.from({ length: h1 - h0 - 1 }, (_, i) => (
                <span key={i} className="hour" style={{ top: (i + 1) * HOUR }}>
                  {clockText((h0 + i + 1) * 60)}
                </span>
              ))}
            </div>
            {days.map((d) => {
              const place = columns(d.blocks.map((b) => ({ ...b, to: Math.max(b.to, b.from + 25) })));
              const zone = (h: Hours | null, name: string, label?: string) =>
                h && (
                  <i className={`zone ${name}`} style={{ top: top(h[0]), height: top(h[1]) - top(h[0]) }}>
                    {label}
                  </i>
                );
              return (
                <div key={d.day} className="lane">
                  {zone(hoursFor(rules, 'work', d.day), 'work')}
                  {zone(hoursFor(rules, 'private', d.day), 'home')}
                  {zone(rules.sport, 'sport', 'Workouts')}
                  {zone(d.lunch, 'lunch', 'Lunch')}
                  {d.day === today && <i className="now" style={{ top: top(minute) }} />}
                  {d.blocks.map((b) => {
                    const c = place.get(b.key)!;
                    const height = Math.max(19, top(b.to) - top(b.from) - 2);
                    return (
                      <button
                        key={b.key}
                        className="spot"
                        data-task={b.task.id}
                        data-area={b.area}
                        data-mark={b.mark}
                        data-clash={b.clash || undefined}
                        data-lit={b.task.id === lit || undefined}
                        title={`${clockText(b.from)}–${clockText(b.to)} ${b.title}`}
                        onClick={() => act.open(b.task.id)}
                        style={{
                          top: top(b.from) + 1,
                          height,
                          left: `calc(${(100 * c.col) / c.of}% + 3px)`,
                          width: `calc(${100 / c.of}% - 6px)`,
                        }}
                      >
                        <span style={{ WebkitLineClamp: Math.max(1, Math.floor((height - 4) / 17)) }}>
                          <BlockIcon block={b} />
                          <b>{b.title}</b> <small>{clockText(b.from)}</small>
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
        <footer className="legend">
          <span data-area="meeting">Meetings and repeats, never moved</span>
          <span data-area="work">Work</span>
          <span data-area="private">Private</span>
          <span data-mark="placed">Placed by this plan</span>
        </footer>
      </div>
    </section>
  );
}
function BlockIcon({ block: b }: { block: Placed }) {
  if (b.mark !== 'fixed') return null;
  return b.task.repeat_rule ? (
    <Repeat size={11} aria-label="Repeats" />
  ) : (
    <Lock size={11} aria-label="Fixed" />
  );
}

/** On a phone: one decision at a time, with the day it changes under it, and the days at the end. */
function Steps({
  plan,
  act,
  onRules,
  span,
  apply,
  onAll,
}: {
  plan: ReturnType<typeof makePlan>;
  act: Act;
  onRules: () => void;
  span: ReactNode;
  apply: ReactNode;
  onAll: () => void;
}) {
  const { prefs, today } = useData();
  const box = useRef<HTMLDivElement>(null);
  const steps = [...plan.decisions.map((x) => x.key), ...(plan.rest.length ? ['rest'] : []), 'days'];
  const [now, setNow] = useState(steps[0]!);
  // A decision can go away once another one makes room for it.
  const was = useRef(0);
  const i = steps.includes(now) ? steps.indexOf(now) : Math.min(was.current, steps.length - 1);
  was.current = i;
  const step = steps[i]!;
  const go = (n: number) => {
    setNow(steps[Math.max(0, Math.min(steps.length - 1, n))]!);
    box.current?.scrollTo({ top: 0 });
  };
  const x = plan.decisions.find((o) => o.key === step);
  const change = x && plan.actions.find((a) => a.task.id === x.task.id);
  const day = change && 'span' in change ? plan.days.find((d) => d.day === change.span.from) : undefined;
  return (
    <>
      <div ref={box} className="scroll steps">
        {step === 'days' || i === 0 ? span : null}
        {step !== 'days' && (
          <div className="progress" role="img" aria-label={`Step ${i + 1} of ${steps.length}`}>
            {steps.map((s, k) => (
              <i key={s} className={k <= i ? 'on' : ''} />
            ))}
          </div>
        )}
        {i === 0 && !prefs.plan.seen && <FirstRules onChange={onRules} />}
        {x && (
          <>
            <p className="muted small">
              Decision {i + 1} of {plan.decisions.length}
            </p>
            <Ask key={x.key} decision={x} act={act} tall onPick={() => go(i + 1)} />
            {day && <DayList day={day} title={dayText(day.day, today)} mine={x.task.id} act={act} />}
          </>
        )}
        {step === 'rest' && <RestCard rest={plan.rest} act={act} />}
        {step === 'days' && (
          <>
            {!plan.actions.length && !plan.decisions.length && <AllSet />}
            {plan.days.map((d) => (
              <DayList key={d.day} day={d} title={dayText(d.day, today)} act={act} />
            ))}
            {plan.notes.length > 0 && <Notes notes={plan.notes} />}
          </>
        )}
      </div>
      <footer className="step-foot">
        {i > 0 && (
          <button className="btn" onClick={() => go(i - 1)}>
            <ChevronLeft size={16} />
            Back
          </button>
        )}
        <span className="grow" />
        {step === 'days' ? (
          apply
        ) : step === 'rest' ? (
          <button className="btn main" onClick={() => go(i + 1)}>
            <CalendarCheck2 size={16} />
            See the days
          </button>
        ) : (
          <button
            className="link"
            onClick={() => {
              onAll();
              go(steps.length - 1);
            }}
          >
            Use all suggestions
          </button>
        )}
      </footer>
    </>
  );
}
/** A day as a list, for narrow screens. */
function DayList({ day: d, title, mine, act }: { day: DayPlan; title: string; mine?: string; act: Act }) {
  return (
    <article className="ask day-list">
      <header>
        <b className="grow">{title}</b>
      </header>
      <Meters day={d} />
      <div className="rows">
        {d.blocks.map((b) => (
          <button
            key={b.key}
            data-task={b.task.id}
            data-area={b.area}
            data-mark={b.mark}
            data-lit={b.task.id === mine || undefined}
            onClick={() => act.open(b.task.id)}
          >
            <time>
              {clockText(b.from)}
              {b.to > b.from && `–${clockText(b.to)}`}
            </time>
            <span>
              <BlockIcon block={b} />
              {b.title}
            </span>
          </button>
        ))}
        {[...d.bars, ...d.loose].map((t) => (
          <button key={t.id} data-task={t.id} onClick={() => act.open(t.id)}>
            <time>{d.loose.includes(t) ? 'No time' : 'All day'}</time>
            <span>{t.title}</span>
          </button>
        ))}
        {!d.blocks.length && !d.bars.length && !d.loose.length && (
          <p className="muted small">Nothing planned</p>
        )}
      </div>
    </article>
  );
}
