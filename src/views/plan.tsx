import {
  CalendarCheck2,
  CalendarClock,
  Check,
  ChevronLeft,
  CircleCheck,
  Ellipsis,
  ImagePlus,
  Info,
  Lock,
  Repeat,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import {
  type CSSProperties,
  Fragment,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { DayCount, Select } from '@/components/fields';
import { PriorityFlag } from '@/components/item-icon';
import { Meters } from '@/components/meters';
import { OutlookModal, picturesIn } from '@/components/outlook';
import { Peek, usePeek } from '@/components/peek';
import { AREAS, PlanRulesForm, setRules, useAreas } from '@/components/plan-rules';
import { PlanTime } from '@/components/plan-time';
import { GuessedMark, PlanWords, useGuesses, useWords } from '@/components/plan-words';
import { PutOffBit } from '@/components/task-bits';
import { TaskCard } from '@/components/task-card';
import { useData } from '@/data';
import { colorOf, columns } from '@/lib/calendar';
import { addDays, dateText, fromDay } from '@/lib/dates';
import { displayName } from '@/lib/list-icons';
import {
  type Answers,
  areaBy,
  BEYOND,
  type DayPlan,
  type Decision,
  type Hours,
  hoursFor,
  type Kind,
  makePlan,
  type Option,
  overlap,
  type Placed,
  placeId,
  planDays,
  quietId,
  type Rest,
  usualLength,
} from '@/lib/planner';
import { answersOf, type Request, stillHolds, wishesOf } from '@/lib/requests';
import { applyPlan } from '@/lib/tasks';
import type { Task } from '@/lib/types';
import { clockText, lengthOf, lengthText, SNAP, spanOf } from '@/lib/when';
import { at, Menu, Modal, type Point, Seg, Title, toast, useMedia } from '@/ui';

const COUNTS: [string, string][] = [
  ['1', 'Tomorrow'],
  ['3', '3 days'],
  ['7', '7 days'],
  ['custom', 'Custom'],
];
const TAGS: Record<Kind, string> = {
  late: 'Overdue',
  slips: 'Keeps slipping',
  today: 'Still open',
  old: 'Still needed?',
  missed: 'Missed',
  past: 'Past meeting',
  clash: 'Overlap',
  away: 'In the way',
  hours: 'Wrong hours',
  full: 'Does not fit',
  focus: 'Focus time',
};
const LENGTHS = [15, 20, 30, 45, 60, 90, 120, 180, 240];

/** What was chosen today and asked for, kept on this device so that leaving the page loses nothing. */
type Said = {
  answers: Answers;
  requests: Request[];
  /** What may stay as it is, as quietId writes it, and the day that was said; '' for a time that was applied. */
  left: Record<string, string>;
};
const keep = <T,>(all: Record<string, T>, good: (key: string, value: T) => boolean) =>
  Object.fromEntries(Object.entries(all).filter(([key, value]) => good(key, value)));
function useSaid(today: string): [Said, (change: (s: Said) => Partial<Said>) => void] {
  const [kept, setKept] = useState<Partial<Said> & { day?: string }>(() => {
    try {
      return JSON.parse(localStorage.getItem('sd-plan') ?? '') ?? {};
    } catch {
      // Nothing kept, or not readable: start afresh.
      return {};
    }
  });
  const said = useMemo<Said>(
    () => ({
      answers: (kept.day === today && kept.answers) || {},
      requests: stillHolds(kept.requests ?? [], today),
      // Until the time has gone by, which is the second word.
      left: keep(kept.left ?? {}, (about) => (about.split(' ')[1] ?? '') >= today),
    }),
    [kept, today],
  );
  const now = useRef(said);
  now.current = said;
  return [
    said,
    (change) => {
      const next = { day: today, ...now.current, ...change(now.current) };
      setKept(next);
      localStorage.setItem('sd-plan', JSON.stringify(next));
    },
  ];
}

type Act = {
  open: (id: string) => void;
  answer: (key: string, value: string) => void;
  /** Gives a task the owner's own time, or takes that back. */
  place: (task: Task, to: { day: string; from: number } | null) => void;
  /** Lets the owner choose that time. */
  pick: (task: Task, point: Point, then?: () => void) => void;
  /** Whether the length to plan with is a guess of Claude's, and whether one is on its way. */
  guessed: (id: string) => boolean;
  guessing: (id: string) => boolean;
};

export function PlanPage() {
  const d = useData();
  const { prefs, look, putOffs, today } = d;
  const phone = useMedia('(max-width: 760px)');
  // It always opens on tomorrow.
  const [choice, setChoice] = useState('1');
  const count = choice === 'custom' ? prefs.daysToPlan : Number(choice);
  const [{ answers, requests, left }, say] = useSaid(today);
  /** Back to the suggestions, also for what was left today. */
  const clear = () => say((s) => ({ answers: {}, left: keep(s.left, (_, day) => day < today) }));
  const { guesses, busy: guessing, trouble, ask: askLengths } = useGuesses(prefs.plan.guess);
  const [rules, setOpenRules] = useState(false);
  const [saving, setSaving] = useState(false);
  /** Pictures of the work calendar; null while their window is closed. */
  const [shots, setShots] = useState<File[] | null>(null);
  const addShots = (more: File[]) => setShots((s) => [...(s ?? []), ...more]);
  const [peeked, peek] = usePeek();
  const [point, setPoint] = useState<Point>({ x: 0, y: 0 });
  /** The task that gets a time of the owner's own. */
  const [timing, setTiming] = useState<{ task: Task; point: Point; then?: () => void } | null>(null);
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
  const sizes = guesses && [...guesses].join();
  const made = useMemo(() => {
    const now = new Date(d.now);
    return makePlan({
      tasks: d.tasks,
      now,
      days: planDays(count, now, prefs.plan),
      rules: prefs.plan,
      areaOf: areaBy(prefs.plan, look.lists),
      putOffs,
      // A choice made by hand goes before what was typed.
      answers: { ...answersOf(requests), ...answers },
      wishes: wishesOf(requests),
      // What was left today is still shown, so that it can be changed.
      quiet: new Set(Object.keys(left).filter((about) => left[about]! < today)),
      usual: usualLength(prefs.defaultMinutes),
      guesses,
    });
  }, [
    d.tasks,
    beat,
    count,
    prefs.plan,
    look.lists,
    putOffs,
    answers,
    requests,
    left,
    sizes,
    prefs.defaultMinutes,
  ]);
  useEffect(() => askLengths(made.unsized), [made.unsized]);
  const usual = lengthText(usualLength(prefs.defaultMinutes));
  const plan = trouble
    ? {
        ...made,
        notes: [...made.notes, `Claude did not guess the missing lengths, so ${usual} is used. ${trouble}`],
      }
    : made;
  const words = useWords(plan, requests, ({ request, replaced }) =>
    say((s) => {
      const typed = request ? answersOf([request]) : {};
      return {
        // What was typed last counts, also over what was chosen by hand before.
        answers: keep(s.answers, (key) => !(key.replace(/^at:/, '') in typed)),
        requests: [...s.requests.filter((r) => !replaced.includes(r.id)), ...(request ? [request] : [])],
      };
    }),
  );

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
  const typed = answersOf(requests);
  /** Where the plan puts a task. */
  const spanIn = (t: Task) => {
    const to = plan.actions.find((a) => a.kind === 'move' && a.task.id === t.id);
    return to?.kind === 'move' ? to.span : spanOf(t);
  };
  const sizeOf = (t: Task) => {
    const [block] = plan.days
      .flatMap((d) => d.blocks)
      .filter((b) => b.task.id === t.id && b.mark !== 'focus');
    if (block) return Math.max(SNAP, block.to - block.from);
    const span = spanIn(t);
    return Math.max(
      SNAP,
      (span?.clock && lengthOf(span)) ||
        t.estimate_minutes ||
        guesses?.get(t.id) ||
        usualLength(prefs.defaultMinutes),
    );
  };
  const act: Act = {
    open,
    answer: (key, value) =>
      say((s) => {
        const about = plan.decisions.find((x) => x.key === key)?.about ?? '';
        return {
          answers: { ...keep(s.answers, (k) => k !== `at:${key}`), [key]: value },
          left: {
            ...keep(s.left, (k) => k !== about),
            ...(about && value === 'leave' && { [about]: today }),
          },
        };
      }),
    place: (task, to) =>
      say((s) => {
        const { id } = task;
        const own = [id, `at:${id}`, `time:${id}`, `end:${id}`];
        // A small start stays small at another time.
        const small = plan.decisions.some((x) => x.key === id && x.choice === 'short');
        return {
          answers: {
            ...keep(s.answers, (k) => !own.includes(k)),
            ...(to && { [`at:${id}`]: placeId(to.day, to.from) }),
            ...(to && small && { [`length:${id}`]: String(sizeOf(task)) }),
          },
        };
      }),
    pick: (task, point, then) => setTiming({ task, point, then }),
    guessed: (id) => !!guesses?.has(id) && !(answers[`length:${id}`] ?? typed[`length:${id}`]),
    guessing: (id) => guessing && !guesses?.has(id) && !(answers[`length:${id}`] ?? typed[`length:${id}`]),
  };
  const apply = async () => {
    setSaving(true);
    try {
      await applyPlan(plan.actions, prefs);
      // The owner's own times are theirs now: what is unusual about them was seen.
      const seen = plan.days.flatMap((d) =>
        d.blocks
          .filter((b) => answers[`at:${b.task.id}`])
          .flatMap((b) => {
            const over = d.blocks.filter((o) => o !== b && overlap([o.from, o.to], [b.from, b.to]) > 0);
            const what = ['hours', 'away', ...over.map((o) => o.task.id)];
            return what.map((x) => [quietId(b.task.id, d.day, b.from, x), '']);
          }),
      );
      say((s) => ({
        // Where something else was typed as well, the last word still counts.
        answers: keep(s.answers, (key) => !key.startsWith('at:') || key.slice(3) in typed),
        left: { ...s.left, ...Object.fromEntries(seen) },
      }));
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
    <>
      <Seg
        label="Days to plan"
        fill={phone}
        value={choice}
        options={COUNTS.filter(([v]) => !phone || v !== 'custom' || v === choice)}
        onChange={setChoice}
      />
      {choice === 'custom' && (
        <DayCount
          label="Number of days to plan"
          value={prefs.daysToPlan}
          onChange={(daysToPlan) => void d.setPrefs({ daysToPlan })}
        />
      )}
    </>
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
  const typing = (
    <PlanWords
      words={words}
      requests={requests}
      onTakeBack={(id) => say((s) => ({ requests: s.requests.filter((r) => r.id !== id) }))}
    />
  );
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
        <Steps {...parts} key={count} span={span} words={typing} apply={applyButton} onAll={clear} />
      ) : (
        <div className="planner">
          <section className="asks" aria-label="Decisions">
            <div className="list">
              <header className="row">
                <h2 className="grow">{summary(plan.decisions.length, n)}</h2>
                {Object.keys(answers).length > 0 && n > 0 && (
                  <button className="link" onClick={clear}>
                    Use all suggestions
                  </button>
                )}
              </header>
              {!prefs.plan.seen && <FirstRules onChange={parts.onRules} />}
              {!plan.decisions.length && !plan.rest.length && <AllSet />}
              {plan.decisions.map((x, i) => (
                <Fragment key={x.key}>
                  {x.later && !plan.decisions[i - 1]?.later && <Later last={last} />}
                  <Ask decision={x} act={act} />
                </Fragment>
              ))}
              {plan.rest.length > 0 && <RestCard rest={plan.rest} act={act} />}
              {plan.notes.length > 0 && <Notes notes={plan.notes} />}
            </div>
            {typing}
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
      {timing && (
        <PlanTime
          {...timing}
          plan={plan}
          length={sizeOf(timing.task)}
          day={[spanIn(timing.task)?.from ?? first, today].sort().at(-1)!}
          at={answers[`at:${timing.task.id}`] ? (spanIn(timing.task)?.clock?.[0] ?? null) : null}
          onPick={(day, from) => {
            act.place(timing.task, { day, from });
            timing.then?.();
          }}
          onClose={() => setTiming(null)}
        />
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

/** Above the overlaps that come after the planned days. */
function Later({ last }: { last: string }) {
  const { today } = useData();
  return (
    <h3 className="further">
      Further ahead <span>overlaps until {dateText(addDays(last, BEYOND), today)}</span>
    </h3>
  );
}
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
  const guessed = act.guessed(task.id);
  return (
    <span
      className="guess"
      data-busy={act.guessing(task.id) || undefined}
      title={
        guessed ? 'Claude’s guess. Change it if you know better.' : 'This task does not say how long it takes'
      }
    >
      {guessed && <GuessedMark />}
      <Select
        label={`Length of ${task.title}${guessed ? ', guessed' : ''}`}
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
  const { listOf, look } = useData();
  const list = listOf(x.task);
  return (
    <div className="why">
      <span>
        <i className="swatch" style={{ background: colorOf(x.task, look.lists) }} />
        {displayName(list?.name ?? 'Inbox')} · {x.why}
      </span>
      {/* The others say it in their reason. */}
      {['clash', 'hours', 'full'].includes(x.kind) && <PutOffBit task={x.task} />}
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
  const shown = [...x.options, ...(other ? [other] : [])];
  /** The owner's own time comes after the one suggested. */
  const times = shown.findIndex((o) => o.id === 'move') + 1 || shown.length;
  const choice = (o: Option) => (
    <button key={o.id} className="choice" aria-pressed={o.id === x.choice} onClick={() => pick(o.id)}>
      {o.label}
    </button>
  );
  return (
    <article className={`ask${tall ? ' tall' : ''}`} data-kind={x.kind}>
      <header>
        <Name task={x.task} act={act} />
        <span className="tag">{TAGS[x.kind]}</span>
      </header>
      <Why decision={x} act={act} />
      <div className="choices" role="group" aria-label={`What to do with ${x.task.title}`}>
        {shown.slice(0, times).map(choice)}
        {x.own !== undefined && (
          <button
            className="choice own"
            aria-pressed={x.choice === 'own'}
            aria-haspopup="dialog"
            aria-label={x.own ? `${x.own}, your own time. Change it` : `Pick a time for ${x.task.title}`}
            title={x.own ? 'Your own time. Press to change it' : 'Choose any day and time yourself'}
            onClick={(e) => act.pick(x.task, at(e), onPick)}
          >
            <CalendarClock size={15} />
            {x.own ?? 'Pick a time'}
          </button>
        )}
        {shown.slice(times).map(choice)}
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
          <PutOffBit task={r.task} />
          {r.guess !== null && <Length task={r.task} guess={r.guess} act={act} />}
          {r.own && (
            <button
              className="icon-btn undo"
              aria-label={`Undo your time for ${r.task.title}`}
              title="Undo your own time"
              onClick={() => act.place(r.task, null)}
            >
              <RotateCcw size={14} />
            </button>
          )}
          <button
            className={`time${r.on ? '' : ' off'}${r.own ? ' own' : ''}`}
            aria-haspopup="dialog"
            aria-label={`${r.when}. Another time for ${r.task.title}`}
            title="Choose another time"
            onClick={(e) => act.pick(r.task, at(e))}
          >
            {r.when}
          </button>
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

const dayText = (day: string, today: string) =>
  day === today ? 'Today' : fromDay(day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' });

const HOUR = 64;
/** The column with the hours. */
const SIDE = 48;
type Drag = { block: Placed; x: number; y: number; grab: number; day: string; from: number; moved: boolean };
/** The colour of a task's list, for the styles of its block. */
const inks = (t: Task, lists: Parameters<typeof colorOf>[1]): CSSProperties => ({
  ['--own' as string]: colorOf(t, lists),
});
/** The days as the plan would leave them. */
function Days({ days, act, lit }: { days: DayPlan[]; act: Act; lit: string | null }) {
  const { prefs, today, now, look } = useData();
  const rules = prefs.plan;
  const box = useRef<HTMLDivElement>(null);
  const lanes = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const live = useRef<Drag | null>(null);
  /** A block that was dragged is not opened as well. */
  const dragged = useRef(false);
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
  const grid: CSSProperties = { gridTemplateColumns: `${SIDE}px repeat(${days.length}, minmax(0, 1fr))` };
  const put = (g: Drag | null) => {
    live.current = g;
    setDrag(g);
  };
  const minuteAt = (y: number) => h0 * 60 + ((y - lanes.current!.getBoundingClientRect().top) / HOUR) * 60;
  const down = (e: PointerEvent, block: Placed) => {
    dragged.current = false;
    // A finger scrolls; there is "Pick a time" for it.
    if (e.button || e.pointerType === 'touch' || !canMove(block)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const { day, from } = block;
    live.current = {
      ...{ block, day, from, moved: false },
      ...{ x: e.clientX, y: e.clientY, grab: minuteAt(e.clientY) - from },
    };
  };
  const move = (e: PointerEvent) => {
    const g = live.current;
    // A hand that shakes a little still clicks.
    if (!g || (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5)) return;
    const [r, sheet] = [lanes.current!.getBoundingClientRect(), box.current!.getBoundingClientRect()];
    if (e.clientY < sheet.top + 24) box.current!.scrollTop -= 12;
    if (e.clientY > sheet.bottom - 24) box.current!.scrollTop += 12;
    const col = Math.floor(((e.clientX - r.left - SIDE) / (r.width - SIDE)) * days.length);
    const { day } = days[Math.max(0, Math.min(days.length - 1, col))]!;
    const first = day === today ? Math.ceil(minute / SNAP) * SNAP : h0 * 60;
    const snapped = Math.round((minuteAt(e.clientY) - g.grab) / SNAP) * SNAP;
    const from = Math.max(first, Math.min(h1 * 60 - (g.block.to - g.block.from), snapped));
    dragged.current = true;
    if (!g.moved || day !== g.day || from !== g.from) put({ ...g, day, from, moved: true });
  };
  const up = () => {
    const g = live.current;
    put(null);
    if (g?.moved && (g.day !== g.block.day || g.from !== g.block.from)) act.place(g.block.task, g);
  };
  const names = new Map(
    days
      .flatMap((d) => [...d.blocks.map((b) => b.task), ...d.loose, ...d.bars])
      .map((t) => [displayName(look.lists.get(t.list_id ?? '')?.name ?? 'Inbox'), t] as const),
  );
  return (
    <section className="sheet days" aria-label="Days" style={{ ['--hour' as string]: `${HOUR}px` }}>
      <div className="over-days" style={{ minWidth: SIDE + days.length * 112 }}>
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
                  style={inks(t, look.lists)}
                  title={d.loose.includes(t) ? `${t.title}: no time yet` : `${t.title}: all day`}
                  onClick={() => act.open(t.id)}
                >
                  <PriorityFlag task={t} />
                  {t.title}
                </button>
              ))}
            </div>
          ))}
        </div>
        <div ref={box} className="hours">
          <div ref={lanes} className="lanes" style={{ ...grid, height: (h1 - h0) * HOUR }}>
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
                  {d.free.map((f) => (
                    <Fragment key={f.join()}>
                      {zone([Math.max(f[0], h0 * 60), Math.min(f[1], h1 * 60)], 'free', 'Kept free')}
                    </Fragment>
                  ))}
                  {d.day === today && <i className="now" style={{ top: top(minute) }} />}
                  {d.blocks.map((b) => {
                    const c = place.get(b.key)!;
                    const height = Math.max(20, top(b.to) - top(b.from) - 2);
                    const tall = height >= 44;
                    return (
                      <button
                        key={b.key}
                        className="spot"
                        data-task={b.task.id}
                        data-mark={b.mark}
                        data-clash={b.clash || undefined}
                        data-lit={b.task.id === lit || undefined}
                        data-held={drag?.block.key === b.key || undefined}
                        data-loose={canMove(b) || undefined}
                        title={`${clockText(b.from)}–${clockText(b.to)} ${b.title}`}
                        onPointerDown={(e) => down(e, b)}
                        onPointerMove={move}
                        onPointerUp={up}
                        onPointerCancel={() => put(null)}
                        onClick={() => !dragged.current && act.open(b.task.id)}
                        style={{
                          ...inks(b.task, look.lists),
                          top: top(b.from) + 1,
                          height,
                          left: `calc(${(100 * c.col) / c.of}% + 3px)`,
                          width: `calc(${100 / c.of}% - 6px)`,
                        }}
                      >
                        <span
                          style={{
                            WebkitLineClamp: Math.max(1, Math.floor((height - (tall ? 22 : 4)) / 17)),
                          }}
                        >
                          <PriorityFlag task={b.task} />
                          <BlockIcon block={b} />
                          <b>{b.title}</b> {!tall && <small>{clockText(b.from)}</small>}
                        </span>
                        {tall && (
                          <small>
                            {clockText(b.from)}–{clockText(b.to)}
                          </small>
                        )}
                      </button>
                    );
                  })}
                  {drag?.moved && drag.day === d.day && (
                    <div
                      className="spot held"
                      style={{
                        ...inks(drag.block.task, look.lists),
                        top: top(drag.from) + 1,
                        height: Math.max(20, ((drag.block.to - drag.block.from) / 60) * HOUR - 2),
                      }}
                    >
                      <span>
                        <b>
                          {clockText(drag.from)}–{clockText(drag.from + drag.block.to - drag.block.from)}
                        </b>{' '}
                        {drag.block.title}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        <footer className="legend">
          {[...names]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([name, t]) => (
              <span key={name} className="of-list" style={inks(t, look.lists)}>
                {name}
              </span>
            ))}
          <span className="set">Placed by this plan</span>
          <span>
            <Lock size={13} /> Never moved
          </span>
          <span className="hand">Drag a task to move it</span>
        </footer>
      </div>
    </section>
  );
}
/** Meetings and repeats stay where they are. */
const canMove = (b: Placed) => b.mark === 'kept' || b.mark === 'placed';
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
  words,
  apply,
  onAll,
}: {
  plan: ReturnType<typeof makePlan>;
  act: Act;
  onRules: () => void;
  span: ReactNode;
  words: ReactNode;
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
        {(step === 'days' || i === 0) && words}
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
  const { look } = useData();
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
            data-mark={b.mark}
            data-lit={b.task.id === mine || undefined}
            style={inks(b.task, look.lists)}
            onClick={() => act.open(b.task.id)}
          >
            <time>
              {clockText(b.from)}
              {b.to > b.from && `–${clockText(b.to)}`}
            </time>
            <span>
              <PriorityFlag task={b.task} />
              <BlockIcon block={b} />
              {b.title}
            </span>
          </button>
        ))}
        {[...d.bars, ...d.loose].map((t) => (
          <button key={t.id} data-task={t.id} style={inks(t, look.lists)} onClick={() => act.open(t.id)}>
            <time>{d.loose.includes(t) ? 'No time' : 'All day'}</time>
            <span>
              <PriorityFlag task={t} />
              {t.title}
            </span>
          </button>
        ))}
        {d.free.map((f) => (
          <p key={f.join()} className="spare">
            <time>{f[1] - f[0] >= 1440 ? 'All day' : `${clockText(f[0])}–${clockText(f[1])}`}</time>
            <span>Kept free</span>
          </p>
        ))}
        {!d.blocks.length && !d.bars.length && !d.loose.length && !d.free.length && (
          <p className="muted small">Nothing planned</p>
        )}
      </div>
    </article>
  );
}
