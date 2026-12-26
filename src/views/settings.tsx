import type { Session } from '@supabase/supabase-js';
import { useLiveQuery } from 'dexie-react-hooks';
import { Bell, Download, FileText, LogOut, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import {
  type FormEvent,
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';
import { useLocation } from 'react-router-dom';
import { AppearanceSettings } from '@/components/appearance-settings';
import { ListIcon } from '@/components/item-icon';
import { ListPicker, TagPicker } from '@/components/task-bits';
import { type Prefs, type Show, SMART, type SmartId, useData } from '@/data';
import { today as todayKey } from '@/lib/dates';
import { build, db, newId } from '@/lib/db';
import { makeBackup, makeCsv, readBackup, restore, saveFile } from '@/lib/backup';
import { displayName } from '@/lib/list-icons';
import { SOUNDS } from '@/lib/noise';
import { disablePush, enablePush, pushState, type PushState, testPush } from '@/lib/push';
import { describeReminder, reminderText } from '@/lib/recurrence';
import { commit, remove } from '@/lib/store';
import { getSyncState, onSyncState, signOutHere, supabase, sync } from '@/lib/sync';
import type { Priority, Template } from '@/lib/types';
import { PRIORITIES } from '@/lib/views';
import { at, Modal, type Point, Seg, Title, toast } from '@/ui';

const ImportPanel = lazy(async () => ({ default: (await import('./import')).ImportPanel }));
const PARTS: [string, string][] = [
  ['look', 'Look'],
  ['screens', 'Screens'],
  ['tasks', 'New tasks'],
  ['reminders', 'Reminders'],
  ['focus', 'Focus'],
  ['templates', 'Templates'],
  ['keys', 'Shortcuts'],
  ['data', 'Import and backup'],
  ['account', 'Account'],
];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const KEYS: [string, string][] = [
  ['⌘K or /', 'Search everything'],
  ['N', 'New task'],
  ['⌘Z, ⇧⌘Z', 'Undo, redo'],
  ['⌘S', 'Sync now'],
  ['⌘-click, ⇧-click', 'Select several tasks'],
  ['/ in notes', 'Headings, lists, check items and quotes'],
  ['Esc', 'Close'],
  ['G then T', 'Tasks'],
  ['G then I', 'Inbox'],
  ['G then W', 'Next 7 days'],
  ['G then C', 'Calendar'],
  ['G then M', 'Matrix'],
  ['G then H', 'Habits'],
  ['G then F', 'Focus'],
  ['G then D', 'Big days'],
  ['G then P', 'Progress'],
  ['G then S', 'Settings'],
  ['?', 'This list'],
];

export function SettingsPage() {
  const part = useLocation().hash.slice(1) || 'look';
  useEffect(() => {
    document.title = 'Settings · SmartDay';
  }, []);
  useEffect(() => {
    document.querySelector('.settings nav .active')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [part]);
  const body: Record<string, ReactNode> = {
    look: <Look />,
    screens: <Screens />,
    tasks: <Tasks />,
    reminders: <Reminders />,
    focus: <Focus />,
    templates: <Templates />,
    keys: <Keys />,
    data: <DataPart />,
    account: <Account />,
  };
  return (
    <div className="settings">
      <nav aria-label="Settings">
        {PARTS.map(([id, name]) => (
          <a
            key={id}
            href={`#${id}`}
            className={id === part ? 'active' : ''}
            aria-current={id === part ? 'page' : undefined}
          >
            {name}
          </a>
        ))}
      </nav>
      <div className="scroll" style={{ paddingTop: 16 }}>
        <div style={{ maxWidth: 720 }}>
          <Title kicker="Settings" title={PARTS.find(([id]) => id === part)?.[1] ?? 'Look'} />
          <div style={{ height: 10 }} />
          {body[part] ?? body.look}
        </div>
      </div>
    </div>
  );
}
function Opt({ name, hint, children }: { name: string; hint?: string; children: ReactNode }) {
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
function Check({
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
    <label className="opt" style={{ cursor: 'pointer' }}>
      <span>
        {name}
        {hint && (
          <span className="muted small" style={{ display: 'block' }}>
            {hint}
          </span>
        )}
      </span>
      <input
        type="checkbox"
        style={{ width: 20, height: 20, accentColor: 'var(--brand)' }}
        checked={on}
        onChange={(e) => set(e.target.checked)}
      />
    </label>
  );
}
function NumberField({
  name,
  value,
  min = 1,
  max,
  set,
}: {
  name: string;
  value: number;
  min?: number;
  max: number;
  set: (n: number) => void;
}) {
  return (
    <input
      className="field"
      style={{ width: 90 }}
      type="number"
      aria-label={name}
      min={min}
      max={max}
      value={value}
      onChange={(e) => set(Math.max(min, Math.min(max, Math.round(Number(e.target.value)) || min)))}
    />
  );
}

function Look() {
  const { prefs, setPrefs } = useData();
  return (
    <>
      <AppearanceSettings />
      <Opt name="Text size">
        <Seg
          label="Text size"
          value={prefs.text}
          options={[
            ['normal', 'Normal'],
            ['large', 'Large'],
          ]}
          onChange={(text) => void setPrefs({ text })}
        />
      </Opt>
      <Opt name="Weeks start on">
        <select
          className="field"
          aria-label="Weeks start on"
          value={prefs.weekStart}
          onChange={(e) => void setPrefs({ weekStart: Number(e.target.value) })}
        >
          {[0, 5, 6].map((d) => (
            <option key={d} value={d}>
              {DAYS[d]}
            </option>
          ))}
        </select>
      </Opt>
      <Check
        name="Week numbers"
        on={prefs.weekNumbers}
        set={(weekNumbers) => void setPrefs({ weekNumbers })}
      />
      <Check
        name="Notes and details under task names"
        on={prefs.showDetails}
        set={(showDetails) => void setPrefs({ showDetails })}
      />
      <Check
        name="Done tasks at the end of each list"
        on={prefs.showDone}
        set={(showDone) => void setPrefs({ showDone })}
      />
      <Check
        name="Sound when a task is done"
        on={prefs.completionSound}
        set={(completionSound) => void setPrefs({ completionSound })}
      />
      <Opt name="Overdue tasks">
        <Seg
          label="Overdue tasks"
          value={prefs.overdueAt}
          options={[
            ['top', 'First'],
            ['bottom', 'Last'],
          ]}
          onChange={(overdueAt) => void setPrefs({ overdueAt })}
        />
      </Opt>
    </>
  );
}
function Screens() {
  const { prefs, setPrefs } = useData();
  const names: Record<keyof Prefs['features'], string> = {
    calendar: 'Calendar',
    matrix: 'Matrix',
    habits: 'Habits',
    focus: 'Focus',
    countdowns: 'Big days',
  };
  return (
    <>
      <p className="muted">Hide what you do not use. Nothing is deleted.</p>
      {(Object.keys(names) as (keyof Prefs['features'])[]).map((k) => (
        <Check
          key={k}
          name={names[k]}
          on={prefs.features[k]}
          set={(on) => void setPrefs({ features: { ...prefs.features, [k]: on } })}
        />
      ))}
      <h2 style={{ margin: '26px 0 4px' }}>Smart lists</h2>
      {(Object.keys(SMART) as SmartId[]).map((k) => (
        <Opt key={k} name={SMART[k]}>
          <Seg
            label={SMART[k]}
            value={prefs.smart[k]}
            options={
              [
                ['show', 'Show'],
                ['auto', 'If not empty'],
                ['hide', 'Hide'],
              ] as [Show, string][]
            }
            onChange={(v) => void setPrefs({ smart: { ...prefs.smart, [k]: v } })}
          />
        </Opt>
      ))}
    </>
  );
}
function Tasks() {
  const { prefs, setPrefs, look } = useData();
  const [list, setList] = useState<Point | null>(null);
  const [tags, setTags] = useState<Point | null>(null);
  const chips = (key: 'timedReminders' | 'allDayReminders', options: number[], allDay: boolean) => (
    <div className="row wrap">
      {[...new Set([...options.map(reminderText), ...prefs[key]])].map((r) => (
        <button
          key={r}
          className={`chip${prefs[key].includes(r) ? ' on' : ''}`}
          aria-pressed={prefs[key].includes(r)}
          onClick={() =>
            void setPrefs({
              [key]: prefs[key].includes(r) ? prefs[key].filter((x) => x !== r) : [...prefs[key], r],
            })
          }
        >
          {describeReminder(r, allDay)}
        </button>
      ))}
    </div>
  );
  return (
    <>
      <p className="muted">What a new task starts with, unless you say otherwise.</p>
      <Opt name="List" hint="Used from Today, the calendar and other smart places">
        <button className="btn" onClick={(e) => setList(at(e))}>
          <ListIcon list={look.lists.get(prefs.defaultList ?? '')} size={16} />
          {displayName(look.lists.get(prefs.defaultList ?? '')?.name ?? 'Inbox')}
        </button>
      </Opt>
      <Opt name="Date">
        <Seg
          label="Date"
          value={prefs.defaultDate}
          options={[
            ['none', 'None'],
            ['today', 'Today'],
            ['tomorrow', 'Tomorrow'],
          ]}
          onChange={(defaultDate) => void setPrefs({ defaultDate })}
        />
      </Opt>
      <Opt name="Length" hint="Minutes, when a task has a time">
        <NumberField
          name="Length"
          value={prefs.defaultMinutes}
          min={0}
          max={720}
          set={(defaultMinutes) => void setPrefs({ defaultMinutes })}
        />
      </Opt>
      <Opt name="Priority">
        <select
          className="field"
          aria-label="Priority"
          value={prefs.defaultPriority}
          onChange={(e) => void setPrefs({ defaultPriority: Number(e.target.value) as Priority })}
        >
          {PRIORITIES.map((p) => (
            <option key={p.value} value={p.value}>
              {p.name}
            </option>
          ))}
        </select>
      </Opt>
      <Opt name="Tags">
        <button className="btn" onClick={(e) => setTags(at(e))}>
          {prefs.defaultTags
            .map((id) => displayName(look.tags.get(id)?.name ?? ''))
            .filter(Boolean)
            .join(', ') || 'None'}
        </button>
      </Opt>
      <Opt name="Goes to the">
        <Seg
          label="Goes to the"
          value={prefs.addTo}
          options={[
            ['top', 'Top'],
            ['bottom', 'Bottom'],
          ]}
          onChange={(addTo) => void setPrefs({ addTo })}
        />
      </Opt>
      <Opt name="Reminders for a task with a time">
        {chips('timedReminders', [0, -5, -15, -30, -60], false)}
      </Opt>
      <Opt name="Reminders for an all-day task">{chips('allDayReminders', [540, -900], true)}</Opt>
      <Check
        name="Understand dates in what I type"
        hint="“Call Ola tomorrow 15:00” or “Zadzwoń jutro o 15”"
        on={prefs.dateWords}
        set={(dateWords) => void setPrefs({ dateWords })}
      />
      {prefs.dateWords && (
        <Check
          name="Keep the date words in the name"
          on={prefs.keepDateText}
          set={(keepDateText) => void setPrefs({ keepDateText })}
        />
      )}
      {list && (
        <ListPicker
          point={list}
          onClose={() => setList(null)}
          onPick={(defaultList) => void setPrefs({ defaultList })}
        />
      )}
      {tags && (
        <TagPicker
          point={tags}
          onClose={() => setTags(null)}
          value={prefs.defaultTags}
          onChange={(defaultTags) => void setPrefs({ defaultTags })}
        />
      )}
    </>
  );
}
const PUSH: Record<PushState, string> = {
  on: 'This device gets reminders even when SmartDay is closed.',
  off: 'Turn this on to get reminders when SmartDay is closed.',
  denied:
    'Notifications for SmartDay are blocked in this browser. Allow them in the browser or phone settings, then come back.',
  install:
    'On an iPhone or iPad, first add SmartDay to the Home Screen: tap Share, then “Add to Home Screen”. Open it from there and turn reminders on here.',
  unsupported:
    'This browser cannot show reminders when SmartDay is closed. They still appear while it is open.',
};
function Reminders() {
  const { prefs, setPrefs } = useData();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void pushState().then(setState);
  }, []);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'That did not work');
    }
    setState(await pushState());
    setBusy(false);
  };
  return (
    <>
      <Opt name="Notifications on this device" hint={state ? PUSH[state] : ''}>
        {state === 'on' && (
          <>
            <button
              className="btn"
              disabled={busy}
              onClick={() =>
                void run(async () =>
                  toast(
                    (await testPush())
                      ? 'Sent. It should appear in a moment.'
                      : 'The message could not be delivered',
                  ),
                )
              }
            >
              <Bell size={16} />
              Send a test
            </button>
            <button className="btn" disabled={busy} onClick={() => void run(disablePush)}>
              Turn off
            </button>
          </>
        )}
        {state === 'off' && (
          <button className="btn main" disabled={busy} onClick={() => void run(enablePush)}>
            <Bell size={16} />
            Turn on
          </button>
        )}
      </Opt>
      <Check
        name="Plan of the day"
        hint="One message each day with what is due and what is late"
        on={!!prefs.daily}
        set={(on) => void setPrefs({ daily: on ? '09:00' : null })}
      />
      {prefs.daily && (
        <Opt name="Sent at">
          <input
            className="field"
            type="time"
            aria-label="Sent at"
            value={prefs.daily}
            onChange={(e) => e.target.value && void setPrefs({ daily: e.target.value })}
          />
        </Opt>
      )}
      <Check
        name="Habit reminders"
        on={prefs.habitNudges}
        set={(habitNudges) => void setPrefs({ habitNudges })}
      />
      <p className="muted small" style={{ marginTop: 14 }}>
        Times follow {(prefs.timeZone || 'UTC').replace('_', ' ')}, the time zone of the device you used last.
        Reminders arrive within about a minute.
      </p>
    </>
  );
}
function Focus() {
  const { prefs, setPrefs } = useData();
  const p = prefs.pomo;
  const set = (x: Partial<Prefs['pomo']>) => void setPrefs({ pomo: { ...p, ...x } });
  return (
    <>
      <Opt name="Focus" hint="Minutes">
        <NumberField name="Focus minutes" value={p.work} max={180} set={(work) => set({ work })} />
      </Opt>
      <Opt name="Short break" hint="Minutes">
        <NumberField name="Short break minutes" value={p.short} max={60} set={(short) => set({ short })} />
      </Opt>
      <Opt name="Long break" hint="Minutes">
        <NumberField name="Long break minutes" value={p.long} max={120} set={(long) => set({ long })} />
      </Opt>
      <Opt name="Long break after" hint="Focus rounds">
        <NumberField
          name="Rounds before a long break"
          value={p.every}
          max={12}
          set={(every) => set({ every })}
        />
      </Opt>
      <Check name="Start the next part by itself" on={p.auto} set={(auto) => set({ auto })} />
      <Opt name="Background sound">
        <select
          className="field"
          aria-label="Background sound"
          value={p.sound}
          onChange={(e) => set({ sound: e.target.value })}
        >
          {SOUNDS.map(([k, n]) => (
            <option key={k} value={k}>
              {n}
            </option>
          ))}
        </select>
      </Opt>
    </>
  );
}
function Templates() {
  const [edit, setEdit] = useState<Partial<Template> | null>(null);
  const rows =
    useLiveQuery(
      async () =>
        (await db.rows('templates').toArray())
          .filter((t) => !t.deleted_at)
          .sort((a, b) => a.sort_order - b.sort_order),
      [],
    ) ?? [];
  return (
    <>
      <p className="muted">
        Ready-made tasks. Pick one with the page icon when adding a task, or save any task as a template from
        its menu.
      </p>
      {rows.map((t) => (
        <div key={t.id} className="opt">
          <div>
            <FileText size={15} style={{ verticalAlign: -2 }} /> {t.title}
            {t.items.length > 0 && <span className="muted small"> {t.items.length} steps</span>}
          </div>
          <button className="icon-btn" aria-label={`Edit ${t.title}`} onClick={() => setEdit(t)}>
            <Pencil size={16} />
          </button>
          <button
            className="icon-btn"
            aria-label={`Delete ${t.title}`}
            onClick={() => {
              void remove('templates', t.id);
              toast('Template deleted', true);
            }}
          >
            <Trash2 size={16} />
          </button>
        </div>
      ))}
      <button className="btn" style={{ marginTop: 14 }} onClick={() => setEdit({})}>
        <Plus size={16} />
        New template
      </button>
      {edit && (
        <TemplateEditor value={edit} last={rows.at(-1)?.sort_order ?? 0} onClose={() => setEdit(null)} />
      )}
    </>
  );
}
function TemplateEditor({
  value,
  last,
  onClose,
}: {
  value: Partial<Template>;
  last: number;
  onClose: () => void;
}) {
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const title = String(f.get('title')).trim();
    if (!title) return;
    const items = String(f.get('items'))
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean)
      .map((x) => value.items?.find((i) => i.title === x) ?? { id: newId(), title: x, done: false });
    const patch = {
      title,
      content: String(f.get('content')),
      items,
      kind: items.length
        ? ('checklist' as const)
        : value.kind === 'note'
          ? ('note' as const)
          : ('text' as const),
    };
    const row = build('templates', { sort_order: last + 1024, ...value, ...patch });
    void commit(value.id ? 'Changed' : 'Template added', [
      { table: 'templates', id: row.id, patch: value.id ? patch : row },
    ]);
    onClose();
  };
  return (
    <Modal title={value.id ? 'Edit template' : 'New template'} onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <input
          className="field"
          name="title"
          placeholder="Name"
          aria-label="Name"
          defaultValue={value.title}
          autoFocus
          required
        />
        <textarea
          className="field"
          name="content"
          rows={5}
          placeholder="Notes"
          aria-label="Notes"
          defaultValue={value.content}
        />
        <textarea
          className="field"
          name="items"
          rows={6}
          placeholder="Checklist, one step per line"
          aria-label="Checklist, one step per line"
          defaultValue={value.items?.map((i) => i.title).join('\n')}
        />
        <button className="btn main">Save</button>
      </form>
    </Modal>
  );
}
function Keys() {
  return (
    <>
      {KEYS.map(([k, what]) => (
        <Opt key={k} name={what}>
          <kbd>
            {/Mac|iP/.test(navigator.platform) ? k : k.replaceAll('⌘', 'Ctrl+').replaceAll('⇧', 'Shift+')}
          </kbd>
        </Opt>
      ))}
    </>
  );
}
function DataPart() {
  const { userId } = useData();
  const [note, setNote] = useState('');
  const stamp = todayKey();
  const read = async (file: File | undefined) => {
    if (!file) return;
    try {
      const b = readBackup(await file.text());
      const n = Object.values(b.tables).reduce((a, t) => a + (t?.length ?? 0), 0);
      if (
        !confirm(
          `Put back ${n.toLocaleString('en-GB')} records from ${new Date(b.saved_at).toLocaleString('en-GB')}? Things you changed since then go back to how they were in the file.`,
        )
      )
        return;
      await restore(b, userId, (done, all) =>
        setNote(`${done.toLocaleString('en-GB')} of ${all.toLocaleString('en-GB')}`),
      );
      setNote('');
      toast('Backup restored');
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'That did not work');
    }
  };
  return (
    <>
      <Suspense fallback={null}>
        <ImportPanel />
      </Suspense>
      <h2 style={{ margin: '30px 0 4px' }}>Backup</h2>
      <Opt
        name="Save everything to a file"
        hint="Tasks, habits, focus, big days and settings. Attached files are listed but not included."
      >
        <button
          className="btn"
          onClick={() =>
            void makeBackup().then((b) =>
              saveFile(`smartday-${stamp}.json`, JSON.stringify(b), 'application/json'),
            )
          }
        >
          <Download size={16} />
          Save
        </button>
      </Opt>
      <Opt name="Tasks as a spreadsheet" hint="A CSV file for Excel, Numbers or Sheets">
        <button
          className="btn"
          onClick={() => void makeCsv().then((t) => saveFile(`smartday-tasks-${stamp}.csv`, t, 'text/csv'))}
        >
          <Download size={16} />
          Save
        </button>
      </Opt>
      <Opt name="Put a backup back">
        <label className="btn">
          <Upload size={16} />
          Choose file
          <input
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              void read(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
      </Opt>
      {note && (
        <p role="status" className="small">
          {note}
        </p>
      )}
    </>
  );
}
function Account() {
  const [session, setSession] = useState<Session | null>(null);
  const [change, setChange] = useState(false);
  const s = useSyncExternalStore(onSyncState, getSyncState);
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setSession(data.session));
  }, []);
  const out = () => {
    const n = getSyncState().pending;
    if (
      confirm(
        n
          ? `${n} changes have not been sent yet and would be lost. Sign out anyway?`
          : 'Sign out on this device? Your tasks stay in your account.',
      )
    )
      void disablePush()
        .catch(() => {})
        .then(signOutHere);
  };
  return (
    <>
      <Opt name="Signed in as">
        <b>{session?.user.email ?? 'Demo'}</b>
      </Opt>
      <Opt
        name="Sync"
        hint={
          s.phase === 'error'
            ? s.error
            : s.phase === 'offline'
              ? `Offline, ${s.pending} changes waiting`
              : s.pending
                ? `${s.pending} changes waiting`
                : s.at
                  ? `Up to date, ${new Date(s.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
                  : ''
        }
      >
        <button className="btn" onClick={() => void sync()}>
          Sync now
        </button>
      </Opt>
      {session && (
        <>
          <Opt name="Password">
            <button className="btn" onClick={() => setChange(true)}>
              Change
            </button>
          </Opt>
          <Opt name="This device" hint="Removes your tasks from this device only">
            <button className="btn bad" onClick={out}>
              <LogOut size={16} />
              Sign out
            </button>
          </Opt>
        </>
      )}
      {change && (
        <Modal title="Change password" onClose={() => setChange(false)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const password = String(new FormData(e.currentTarget).get('password'));
              void supabase.auth.updateUser({ password }).then(({ error }) => {
                if (error) toast(error.message);
                else {
                  toast('Password changed');
                  setChange(false);
                }
              });
            }}
          >
            <input
              className="field"
              type="password"
              name="password"
              minLength={10}
              autoComplete="new-password"
              placeholder="New password, 10 characters or more"
              aria-label="New password"
              autoFocus
              required
            />
            <button className="btn main">Save</button>
          </form>
        </Modal>
      )}
    </>
  );
}
