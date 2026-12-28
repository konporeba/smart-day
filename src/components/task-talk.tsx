import { ChevronDown, MessageSquarePlus, SquarePen } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useData } from '@/data';
import { asNote } from '@/lib/answer';
import { askAgain, askIt, restore, startNew, stopAsking, type Turn } from '@/lib/ask';
import { db } from '@/lib/db';
import { naming } from '@/lib/lookups';
import { create } from '@/lib/store';
import type { Task } from '@/lib/types';
import { toast, useLoading } from '@/ui';
import { Exchange, useSteps, useTalk } from './exchange';
import { SayBox } from './say-box';

/** A conversation about one task, inside it. Claude knows the task and can search the web for it. */
export function TaskTalk({
  task: t,
  start,
  saved,
  onLeave,
  onOpen,
}: {
  task: Task;
  /** Just asked for, so it takes the caret. */
  start: boolean;
  /** Stores what is still being typed in the task. */
  saved: () => void;
  onLeave: () => void;
  onOpen: (id: string) => void;
}) {
  const data = useData();
  const live = useRef(data);
  live.current = data;
  const { chat, run } = useTalk(t.id);
  useSteps();
  const [text, setText] = useState('');
  /** Only the last answer is shown at first. */
  const [all, setAll] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const place = useRef<HTMLElement>(null);
  const [back, setBack] = useState(false);
  useLoading(!back);
  useEffect(() => {
    void restore(t.id).finally(() => setBack(true));
  }, [t.id]);
  const shown = start || chat.turns.length > 0;
  useEffect(() => {
    if (!start) return;
    box.current?.focus({ preventScroll: true });
    place.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [start]);
  if (!shown) return null;

  const now = () => live.current;
  const send = (question: string) => {
    if (!question.trim() || run) return;
    saved();
    setText('');
    void askIt(question, { name: 'the task of this conversation', task: t.id }, now, t.id).catch((e) => {
      console.error(e);
      setText(question);
    });
    requestAnimationFrame(() => place.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };
  const keep = async (turn: Turn) => {
    const { idFor } = naming(chat.names);
    const ids = [...turn.text.matchAll(/\[\[\s*(t\d+)\s*\]\]/g)].flatMap((m) => idFor(m[1]!) ?? []);
    const rows = await db.rows('tasks').bulkGet(ids);
    const titles = new Map(rows.flatMap((x) => (x ? [[x.id, x.title] as const] : [])));
    const body = asNote(turn, (name) => titles.get(idFor(name) ?? '') ?? '');
    await create('comments', { task_id: t.id, body }, 'Answer saved');
    toast('Saved as a comment', true);
  };
  const first = all ? 0 : Math.max(0, chat.turns.length - 1);
  return (
    <section className="talk" ref={place} aria-label="Conversation about this task">
      <div className="row">
        <h3 className="grow">Ask about this task</h3>
        {chat.turns.length > 0 && (
          <button
            className="icon-btn"
            aria-label="New conversation"
            title="New conversation. This one is deleted."
            onClick={() => {
              startNew(t.id);
              setAll(false);
              box.current?.focus();
            }}
          >
            <SquarePen size={16} />
          </button>
        )}
      </div>
      {first > 0 && (
        <button className="link" onClick={() => setAll(true)}>
          <ChevronDown size={14} aria-hidden />{' '}
          {first === 1 ? '1 earlier question' : `${first} earlier questions`}
        </button>
      )}
      {chat.turns.length > 0 && (
        <div className="log" role="log" aria-busy={!!run}>
          {chat.turns.slice(first).map((turn, k) => (
            <Exchange
              key={`${chat.id}/${first + k}`}
              {...{ chat, run, i: first + k, open: onOpen }}
              onAgain={() => void askAgain(now, t.id)}
              onNew={() => startNew(t.id)}
            >
              <button className="btn small" onClick={() => void keep(turn)}>
                <MessageSquarePlus size={15} />
                Save to the task
              </button>
            </Exchange>
          ))}
        </div>
      )}
      <SayBox
        box={box}
        label="Your question about this task"
        placeholder={chat.turns.length ? 'Ask more' : 'Find and compare three options'}
        most={4000}
        value={text}
        busy={!!run}
        onChange={setText}
        onSend={send}
        onStop={() => stopAsking(t.id)}
        onLeave={() => (chat.turns.length || !text.trim()) && onLeave()}
      />
      {!chat.turns.length && (
        <p className="small muted">
          The task goes to Claude with your question, and Claude may search the web for it.
        </p>
      )}
    </section>
  );
}
