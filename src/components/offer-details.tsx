/** How the changes that Ask suggests for a task's details look, before the owner agrees to them. */
import { AlarmClock, ListTree, Repeat, UserRoundClock } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Data } from '@/data';
import { type Details, reminderNames, repeatName, waitingName } from '@/lib/edits';
import { displayName } from '@/lib/list-icons';
import { TagIcon } from './item-icon';
import { Markdown } from './markdown';

/** The short ones, as small labels: tags, reminders, repeats and the task it goes under. */
export function detailBits(d: Details, { look, taskById }: Pick<Data, 'look' | 'taskById'>): ReactNode[] {
  const tag = (id: string, off: boolean) => {
    const row = look.tags.get(id);
    if (!row) return [];
    return (
      <span key={id} className={off ? 'gone' : undefined}>
        <TagIcon tag={row} size={14} />
        {off ? (
          <s aria-label={`Without ${displayName(row.name)}`}>{displayName(row.name)}</s>
        ) : (
          displayName(row.name)
        )}
      </span>
    );
  };
  return [
    ...(d.tags?.add ?? []).flatMap((id) => tag(id, false)),
    ...(d.tags?.remove ?? []).flatMap((id) => tag(id, true)),
    d.waiting && (
      <span key="waiting">
        <UserRoundClock size={14} aria-hidden />
        {waitingName(d.waiting).replace(/^./, (c) => c.toUpperCase())}
      </span>
    ),
    d.reminders && (
      <span key="reminders">
        <AlarmClock size={14} aria-hidden />
        {reminderNames(d.reminders)}
      </span>
    ),
    d.repeat && (
      <span key="repeat">
        <Repeat size={14} aria-hidden />
        {repeatName(d.repeat)}
      </span>
    ),
    d.parent !== undefined && (
      <span key="parent">
        <ListTree size={14} aria-hidden />
        {d.parent ? `Under ${taskById.get(d.parent)?.title || 'another task'}` : 'No longer a subtask'}
      </span>
    ),
  ].filter(Boolean);
}
const Part = ({ name, children }: { name: string; children: ReactNode }) => (
  <span className="part">
    <small>{name}</small>
    {children}
  </span>
);
/** The long ones, each below its name: title, description, checklist and subtasks. */
export function DetailParts({ d }: { d: Details }) {
  const { name, content, more, items, subtasks } = d;
  return (
    <>
      {name && (
        <Part name="New title">
          <b>{name}</b>
        </Part>
      )}
      {content && (
        <Part
          name={
            !content.now
              ? 'The description goes'
              : content.was.trim()
                ? 'Description, in place of the one there now'
                : 'Description'
          }
        >
          {content.now && <Markdown text={content.now} />}
        </Part>
      )}
      {more && (
        <Part name="Added to the description">
          <Markdown text={more} />
        </Part>
      )}
      {items && (
        <Part name="Checklist">
          {items.change.map((c) => (
            <span key={c.id} className="item-line" data-sign={c.remove ? '−' : c.done ? '✓' : '•'}>
              {c.remove || c.title ? <s>{c.was}</s> : c.was}
              {c.title && ` ${c.title}`}
              {c.done === false && ' (open again)'}
            </span>
          ))}
          {items.add.map((x) => (
            <span key={x} className="item-line" data-sign="+">
              {x}
            </span>
          ))}
        </Part>
      )}
      {subtasks && (
        <Part name={subtasks.length === 1 ? 'New subtask' : 'New subtasks'}>
          {subtasks.map((x) => (
            <span key={x} className="item-line" data-sign="+">
              {x}
            </span>
          ))}
        </Part>
      )}
    </>
  );
}
