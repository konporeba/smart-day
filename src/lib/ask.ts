/** The conversation with Ask. It goes on while its panel is closed, and is kept on this device only. */
import type { Data } from '@/data';
import { type Block, callsOf, type Message, type Reply, type Said, textOf, type Trouble } from './chat';
import { fromDay } from './dates';
import { db, demo, newId } from './db';
import { displayName } from './list-icons';
import { lookUp, naming } from './lookups';
import { applyOffers, groundOf, offerName, type Suggestion } from './offers';
import type { PlanRules } from './planner';
import { lastStep, type Step, takenBack, undo } from './store';
import { supabase } from './sync';
import { clockText, type Span } from './when';

export type Turn = {
  question: string;
  text: string;
  suggestions: Suggestion[];
  /** Why the answer is missing, or not finished. */
  trouble?: Trouble | 'offline' | 'stopped';
  ended: boolean;
  /** How many messages there were before it. */
  base: number;
};
export type Chat = {
  id: string;
  at: number;
  /** What Claude has been told. Only ever added to: it checks that nothing before has changed. */
  messages: Message[];
  /** What the owner sees. */
  turns: Turn[];
  /** Task ids by their short names: t1 is the first. */
  names: string[];
  /** The lists and hours as last told, and what became of each suggestion. */
  told: { overview: string; states: Record<string, Suggestion['state']> };
};
export type Run = { text: string; label: string; stop: AbortController };

/** Beside each of these stands a button to try again. */
export const TROUBLES: Record<NonNullable<Turn['trouble']>, string> = {
  'no-key': 'The key for Claude is not saved yet. Save it in Supabase as ANTHROPIC_API_KEY.',
  'bad-key': 'Anthropic did not accept the key. Check the secret ANTHROPIC_API_KEY in Supabase.',
  'no-credit': 'The Anthropic account has no credit left. Add some first.',
  busy: 'Too many requests at the moment. A minute usually helps.',
  slow: 'The answer took too long. Asking about less at once helps.',
  'too-long': 'This conversation has become too long.',
  'signed-out': 'Your sign-in has run out. Sign in again first.',
  offline: 'The server cannot be reached. Check the connection.',
  refused: 'Claude did not answer this. Another wording may help.',
  cut: 'The answer broke off.',
  failed: 'Something went wrong.',
  stopped: 'Stopped.',
};
export class NoAnswer extends Error {
  constructor(readonly trouble: NonNullable<Turn['trouble']>) {
    super(trouble);
  }
}
/** Lookups in a row before it has to answer. */
const ROUNDS = 12;
/** In tokens, about 300 pages. */
const LONG = 150_000;
const KEEP = 20;
/** After this long, opening Ask starts a new conversation. */
const FRESH = 6 * 3_600_000;

const empty = (): Chat => ({
  ...{ id: newId(), at: Date.now(), messages: [], turns: [], names: [] },
  told: { overview: '', states: {} },
});
let state: { chat: Chat; run: Run | null } = { chat: empty(), run: null };
const listeners = new Set<() => void>();
export const onAsk = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
export const askNow = () => state;
const show = (next: Partial<typeof state>) => {
  state = { ...state, ...next };
  listeners.forEach((fn) => fn());
};
async function save(chat: Chat) {
  await db.chats.put(chat);
  const old = await db.chats.orderBy('at').reverse().offset(KEEP).primaryKeys();
  if (old.length) await db.chats.bulkDelete(old);
}
/** Changes the conversation, wherever it is: an answer may arrive after another one was opened. */
function change(id: string, to: (c: Chat) => Partial<Chat>) {
  if (state.chat.id !== id) return;
  const chat = { ...state.chat, ...to(state.chat) };
  show({ chat });
  void save(chat);
}
const lastTurn = (id: string, patch: (t: Turn) => Partial<Turn>) =>
  change(id, (c) => ({
    turns: c.turns.map((t, i) => (i === c.turns.length - 1 ? { ...t, ...patch(t) } : t)),
  }));

// --- What Claude is told with a question ---------------------------------------------------------
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const hours = ([a, b]: [number, number]) => `${clockText(a)}-${clockText(b)}`;
function overviewOf(data: Data): string {
  const { rules, areaOf, usual } = groundOf(data);
  const r: PlanRules = rules;
  const count = (id: string | null) => data.tasks.filter((t) => t.list_id === id && t.kind !== 'note').length;
  const lists = [
    { id: null, name: 'Inbox', kind: 'task' },
    ...data.lists.map((l) => ({ id: l.id as string | null, name: displayName(l.name), kind: l.kind })),
  ].map(
    (l) =>
      `${l.name} (${l.kind === 'note' ? 'notes' : `${areaOf({ list_id: l.id, title: '' })}, ${count(l.id)} open`})`,
  );
  return [
    `Lists: ${lists.join('; ')}.`,
    data.tags.length && `Tags: ${data.tags.map((t) => displayName(t.name)).join(', ')}.`,
    `Work hours: ${r.workDays.map((d) => DAYS[d]).join(', ')} ${hours(r.work)}${r.lunch ? `, lunch ${hours(r.lunch)}` : ''}.`,
    `Private time: ${hours(r.evening)} on workdays, ${hours(r.weekend)} on other days.`,
    r.sport && `Workouts on workdays: ${hours(r.sport)}.`,
    `Usual length of a task: ${usual} minutes.`,
  ]
    .filter(Boolean)
    .join('\n');
}
/** The state of a suggestion, with an undo from anywhere in the app counted in. */
const applied = new Map<string, Step>();
export function stateNow(s: Suggestion): Suggestion['state'] {
  const step = applied.get(s.id);
  return s.state === 'done' && step && takenBack(step) ? 'open' : s.state;
}
function newsOf(chat: Chat, data: Data): string[] {
  const out: string[] = [];
  const last = chat.turns.at(-1);
  if (last && chat.messages.length > last.base && chat.messages.at(-1)!.role === 'user')
    out.push(`The question before this one got no answer: "${last.question.slice(0, 500)}"`);
  for (const s of chat.turns.flatMap((t) => t.suggestions)) {
    const now = stateNow(s);
    if ((chat.told.states[s.id] ?? 'open') === now) continue;
    const names = s.offers.filter((_, i) => !s.off.includes(i)).map((o) => offerName(o, data));
    out.push(
      `${{ done: 'Approved and done', no: 'Turned down', open: 'Taken back again' }[now]}: ${names.join('; ')}.`,
    );
  }
  return out;
}
export type Page = { name: string; task: string | null };
function questionOf(
  question: string,
  page: Page,
  chat: Chat,
  data: Data,
): { message: Message; told: Chat['told'] } {
  const now = new Date(data.now);
  const overview = overviewOf(data);
  const task = page.task ? data.taskById.get(page.task) : undefined;
  const lines = [
    `Now: ${fromDay(data.today).toLocaleDateString('en-GB', { weekday: 'long' })} ${data.today}, ${clockText(now.getHours() * 60 + now.getMinutes())}.`,
    `On screen: ${page.name}${task ? `, with the task ${naming(chat.names).nameFor(task.id)} open: ${task.title}` : ''}.`,
    ...(overview === chat.told.overview ? [] : [overview]),
    ...newsOf(chat, data),
  ];
  const text = (x: string): Block => ({ type: 'text', text: x });
  const states = Object.fromEntries(
    chat.turns.flatMap((t) => t.suggestions).map((s) => [s.id, stateNow(s)] as const),
  );
  return {
    message: { role: 'user', content: [text(`<app>\n${lines.join('\n')}\n</app>`), text(question)] },
    told: { overview, states },
  };
}

// --- Asking --------------------------------------------------------------------------------------
/** Reads an answer while it is written. */
export async function readReply(
  body: ReadableStream<Uint8Array>,
  onText: (text: string) => void,
): Promise<Reply> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  for (;;) {
    const { done, value } = await reader.read();
    rest += decoder.decode(value, { stream: !done });
    const lines = rest.split('\n');
    rest = lines.pop()!;
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      const said = JSON.parse(line.slice(6)) as Said;
      if ('reply' in said) return said.reply;
      if ('trouble' in said) throw new NoAnswer(said.trouble);
      onText(said.text);
    }
    if (done) throw new NoAnswer('cut');
  }
}
/** Why the server gave no answer. */
export async function reasonOf(error: { context?: unknown }): Promise<NoAnswer> {
  const answer = error.context;
  if (!(answer instanceof Response)) return new NoAnswer('offline');
  const { trouble } = (await answer.json().catch(() => ({}))) as { trouble?: Trouble };
  return new NoAnswer(trouble ?? (answer.status === 401 ? 'signed-out' : 'failed'));
}
async function next(messages: Message[], onText: (t: string) => void, signal: AbortSignal): Promise<Reply> {
  if (import.meta.env.DEV && demo) return (await import('@/demo')).demoReply(messages, onText, signal);
  const { data, error } = await supabase.functions.invoke('ask', { body: { messages }, signal });
  if (!error) return readReply((data as Response).body!, onText);
  throw await reasonOf(error);
}
const joined = (a: string, b: string) => [a, b].filter(Boolean).join('\n\n');

/** Goes back and forth until there is an answer. `data` gives the tasks as they are at that moment. */
async function answerIt(data: () => Data, most = ROUNDS) {
  const { id } = state.chat;
  const stop = new AbortController();
  const run: Run = { text: '', label: 'Thinking', stop };
  const tell = (patch: Partial<Run>) => {
    // Only for the answer that is still wanted.
    if (state.run?.stop === stop) show({ run: { ...state.run, ...patch } });
  };
  show({ run });
  try {
    for (let round = 0; ; round += 1) {
      if (round >= most) throw new NoAnswer('cut');
      const { messages } = state.chat;
      const reply = await next(
        messages,
        (text) => tell({ text: (state.run?.text ?? '') + text }),
        stop.signal,
      );
      if (stop.signal.aborted) throw new NoAnswer('stopped');
      const calls = callsOf(reply);
      const text = textOf(reply);
      if (!calls.length && !text) throw new NoAnswer('failed');
      const own: Message = { role: 'assistant', content: reply.content };
      if (!calls.length) {
        lastTurn(id, (t) => ({ text: joined(t.text, text), ended: true }));
        change(id, () => ({ messages: [...messages, own], at: Date.now() }));
        if (reply.tokens > LONG) lastTurn(id, () => ({ trouble: 'too-long' }));
        return;
      }
      const names = [...state.chat.names];
      const results: Block[] = [];
      const suggestions: Suggestion[] = [];
      for (const call of calls) {
        const found = await lookUp(call, data(), names);
        if (stop.signal.aborted) throw new NoAnswer('stopped');
        tell({ label: found.label });
        if (found.suggestion) suggestions.push(found.suggestion);
        results.push({
          ...{ type: 'tool_result', tool_use_id: call.id, content: found.result },
          ...(found.failed && { is_error: true }),
        });
      }
      // What it says on the way to a lookup is not part of the answer.
      const aside = calls.some((c) => c.name !== 'suggest_changes');
      lastTurn(id, (t) => ({
        text: aside ? t.text : joined(t.text, text),
        suggestions: [...t.suggestions, ...suggestions],
      }));
      change(id, () => ({ names, messages: [...messages, own, { role: 'user', content: results }] }));
      tell({ text: '' });
    }
  } catch (e) {
    const trouble =
      stop.signal.aborted || (e instanceof NoAnswer && e.trouble === 'stopped')
        ? 'stopped'
        : e instanceof NoAnswer
          ? e.trouble
          : e instanceof TypeError
            ? 'cut'
            : 'failed';
    if (trouble === 'failed') console.error(e);
    // What was already written stays there to read.
    const written = state.run?.stop === stop ? state.run.text : '';
    lastTurn(id, (t) => ({
      trouble,
      ended: true,
      text: joined(t.text, trouble === 'stopped' ? written : ''),
    }));
  } finally {
    if (state.run?.stop === stop) show({ run: null });
  }
}
export async function askIt(question: string, page: Page, data: () => Data) {
  const q = question.trim();
  if (!q || state.run) return;
  const { chat } = state;
  const { message, told } = questionOf(q, page, chat, data());
  const last = chat.turns.at(-1);
  // A question that got no answer is dropped: it is told about in the new one.
  const open = last && chat.messages.at(-1)?.role === 'user';
  const before = open ? chat.messages.slice(0, last.base) : chat.messages;
  change(chat.id, (c) => ({
    ...{ at: Date.now(), told, names: [...c.names], messages: [...before, message] },
    turns: [...c.turns, { question: q, text: '', suggestions: [], ended: false, base: before.length }],
  }));
  await answerIt(data);
}
/** Goes on from where the last answer broke off. */
export async function askAgain(data: () => Data) {
  if (state.run || state.chat.messages.at(-1)?.role !== 'user') return;
  lastTurn(state.chat.id, () => ({ trouble: undefined, ended: false, text: '' }));
  await answerIt(data);
}
export const stopAsking = () => state.run?.stop.abort();

// --- Suggestions ---------------------------------------------------------------------------------
export function changeSuggestion(id: string, to: (s: Suggestion) => Partial<Suggestion>) {
  change(state.chat.id, (c) => ({
    turns: c.turns.map((t) => ({
      ...t,
      suggestions: t.suggestions.map((s) => (s.id === id ? { ...s, ...to(s) } : s)),
    })),
  }));
}
export const retime = (id: string, i: number, span: Span) =>
  changeSuggestion(id, (s) => ({ offers: s.offers.map((o, n) => (n === i ? { ...o, span } : o)) }));
/** Does what was suggested; false when none of its tasks is open any more. */
export async function approve(s: Suggestion, data: Data): Promise<boolean> {
  const step = await applyOffers(
    s.offers.filter((_, i) => !s.off.includes(i)),
    data,
  );
  if (!step) return false;
  applied.set(s.id, step);
  changeSuggestion(s.id, () => ({ state: 'done' }));
  return true;
}
/** Whether an undo would take back just this. */
export const canTakeBack = (s: Suggestion) => applied.has(s.id) && lastStep() === applied.get(s.id);
export const takeBack = () => undo();

// --- Conversations -------------------------------------------------------------------------------
export function startNew() {
  stopAsking();
  show({ chat: empty(), run: null });
}
/** One that broke off when the app was closed can be asked again. */
const mended = (c: Chat): Chat => ({
  ...c,
  turns: c.turns.map((t) => (t.ended ? t : { ...t, ended: true, trouble: 'cut' })),
});
export function openChat(c: Chat) {
  if (c.id === state.chat.id) return;
  stopAsking();
  show({ chat: mended(c), run: null });
}
export const chats = () => db.chats.orderBy('at').reverse().toArray();
export async function forgetAll() {
  startNew();
  await db.chats.clear();
}
/** After the app was closed for a moment, the conversation is still there. */
export async function restore() {
  if (state.chat.turns.length) return;
  const [last] = await db.chats.orderBy('at').reverse().limit(1).toArray();
  if (last && Date.now() - last.at < FRESH && !state.chat.turns.length) show({ chat: mended(last) });
}
