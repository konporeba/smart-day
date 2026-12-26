import {
  CalendarCheck2,
  CalendarDays,
  CloudOff,
  Grid2x2,
  Hourglass,
  Leaf,
  ListTodo,
  MessageCircle,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sun,
  TrendingUp,
} from 'lucide-react';
import { lazy, type ReactNode, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AuthGate } from './auth';
import { FocusEngine } from './components/focus-run';
import { Palette } from './components/palette';
import { QuickAdd } from './components/quick-add';
import { ReminderCards } from './components/reminder-cards';
import { DataProvider, useData } from './data';
import { toggleScheme, useAppearance } from './lib/appearance-store';
import { takeAside } from './lib/new-task';
import { commit, redo, undo } from './lib/store';
import { getSyncState, onSyncState, sync } from './lib/sync';
import { ASK, Asker, isTyping, layersOpen, Modal, toast, Toaster, useMedia } from './ui';
import { TasksPage } from './views/tasks';

const AskPanel = lazy(async () => ({ default: (await import('./components/ask')).AskPanel }));
const CalendarPage = lazy(async () => ({ default: (await import('./views/calendar')).CalendarPage }));
const PlanPage = lazy(async () => ({ default: (await import('./views/plan')).PlanPage }));
const MatrixPage = lazy(async () => ({ default: (await import('./views/matrix')).MatrixPage }));
const HabitsPage = lazy(async () => ({ default: (await import('./views/habits')).HabitsPage }));
const FocusPage = lazy(async () => ({ default: (await import('./views/focus')).FocusPage }));
const StatsPage = lazy(async () => ({ default: (await import('./views/stats')).StatsPage }));
const SettingsPage = lazy(async () => ({ default: (await import('./views/settings')).SettingsPage }));
export function App() {
  return (
    <AuthGate>
      {(userId) => (
        <DataProvider userId={userId}>
          <Routes>
            <Route element={<Shell />}>
              <Route path="/tasks/:scope" element={<TasksPage />} />
              <Route path="/calendar" element={<CalendarPage />} />
              <Route path="/plan" element={<PlanPage />} />
              <Route path="/matrix" element={<MatrixPage />} />
              <Route path="/habits" element={<HabitsPage />} />
              <Route path="/focus" element={<FocusPage />} />
              <Route path="/stats" element={<StatsPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/tasks/today" replace />} />
            </Route>
          </Routes>
          <FocusEngine />
          <ReminderCards />
          <Toaster />
          <Asker />
        </DataProvider>
      )}
    </AuthGate>
  );
}
const HOLDS_TASKS = /^\/(tasks|calendar|matrix)/;
/** The matrix only sorts what is there. */
const ADDS_TASKS = /^\/(tasks|calendar)/;
function Shell() {
  const { prefs, userId } = useData();
  useEffect(() => {
    const left = takeAside(userId);
    if (left.length) void commit('Added', left).then(() => toast('Added', true));
  }, [userId]);
  const go = useNavigate();
  const place = useLocation();
  const path = place.pathname;
  const [find, setFind] = useState(false);
  const [add, setAdd] = useState(false);
  const s = useSyncExternalStore(onSyncState, getSyncState);
  const { scheme } = useAppearance();
  const f = prefs.features;
  const [beside, setBeside] = useState(false);
  /** On a small screen Ask covers the page, so it is a step in the history: Back closes it. */
  const small = useMedia('(max-width: 760px)');
  const kept = place.state as { ask?: boolean } | null;
  const asking = f.ask && (small ? !!kept?.ask : beside);
  const openAsk = () => {
    if (!small) setBeside(true);
    else if (!kept?.ask) go(place, { state: { ...kept, ask: true } });
  };
  // Where Ask lies over the page, a task opened on that page would be hidden by it.
  const room = useMedia('(min-width: 1380px)');
  const task = new URLSearchParams(place.search).get('task');
  useEffect(() => {
    if (task && !room) setBeside(false);
  }, [task]);
  const closeAsk = () => (small ? go(-1) : setBeside(false));
  const toAsk = useRef(openAsk);
  toAsk.current = openAsk;
  /** A question from another page. */
  const [wanted, setWanted] = useState<string | null>(null);
  useEffect(() => {
    const take = (e: Event) => {
      setWanted((e as CustomEvent<string>).detail);
      toAsk.current();
    };
    addEventListener(ASK, take);
    return () => removeEventListener(ASK, take);
  }, []);
  const links = (
    [
      ['/tasks/today', 'Tasks', <ListTodo key="i" size={21} />, true],
      ['/calendar', 'Calendar', <CalendarDays key="i" size={21} />, f.calendar],
      ['/plan', 'Plan', <CalendarCheck2 key="i" size={21} />, f.plan],
      ['/matrix', 'Matrix', <Grid2x2 key="i" size={21} />, f.matrix],
      ['/habits', 'Habits', <Leaf key="i" size={21} />, f.habits],
      ['/focus', 'Focus', <Hourglass key="i" size={21} />, f.focus],
      ['/stats', 'Progress', <TrendingUp key="i" size={21} />, true],
    ] as [string, string, ReactNode, boolean][]
  ).filter((l) => l[3]);
  useEffect(() => {
    let g = 0;
    const key = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const typing = isTyping(e);
      if (mod && e.key === 'k') {
        e.preventDefault();
        setFind(true);
        return;
      }
      if (mod && e.key === 's') {
        e.preventDefault();
        void sync().then(() => toast('Synced'));
        return;
      }
      if (typing || layersOpen()) return;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        void (e.shiftKey ? redo() : undo()).then(
          (l) => l && toast(`${e.shiftKey ? 'Redid' : 'Undid'}: ${l}`),
        );
        return;
      }
      if (mod) return;
      if (e.key === 'n') {
        e.preventDefault();
        setAdd(true);
      }
      if (e.key === '/') {
        e.preventDefault();
        setFind(true);
      }
      if (e.key === '?') go('/settings#keys');
      if (e.key === 'g') {
        g = Date.now();
        return;
      }
      if (Date.now() - g < 900) {
        const to = (
          {
            t: '/tasks/today',
            i: '/tasks/inbox',
            w: '/tasks/week',
            c: '/calendar',
            l: '/plan',
            m: '/matrix',
            h: '/habits',
            f: '/focus',
            p: '/stats',
            s: '/settings',
          } as Record<string, string>
        )[e.key];
        if (to) go(to);
        if (e.key === 'a') {
          e.preventDefault();
          toAsk.current();
        }
        g = 0;
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [go]);
  const status =
    s.phase === 'error'
      ? `Could not sync: ${s.error}`
      : s.phase === 'offline'
        ? `Offline${s.pending ? `, ${s.pending} changes waiting` : ''}`
        : s.pending
          ? `${s.pending} changes waiting`
          : s.phase === 'syncing'
            ? 'Syncing'
            : 'Synced';
  const link = ([to, name, icon]: [string, string, ReactNode, boolean]) => (
    <NavLink
      key={to}
      to={to}
      className={({ isActive }) =>
        isActive || (to.startsWith('/tasks') && location.pathname.startsWith('/tasks')) ? 'active' : ''
      }
    >
      {icon}
      {name}
    </NavLink>
  );
  return (
    <div className={`shell${asking ? ' asking' : ''}`}>
      <nav className="rail" aria-label="Main">
        <img src="/icon.svg" alt="SmartDay" />
        {links.map(link)}
        <span className="gap" />
        {f.ask && (
          <button
            className={asking ? 'active' : ''}
            aria-expanded={asking}
            title="Ask about your tasks and time"
            onClick={asking ? closeAsk : openAsk}
          >
            <MessageCircle size={21} />
            Ask
          </button>
        )}
        <button title="Search (⌘K)" onClick={() => setFind(true)}>
          <Search size={21} />
          Search
        </button>
        <button
          aria-label={status}
          title={status}
          onClick={() => {
            void sync();
            toast(status);
          }}
        >
          {s.phase === 'offline' ? (
            <CloudOff size={21} />
          ) : (
            <RefreshCw size={21} style={{ opacity: s.phase === 'syncing' ? 0.5 : 1 }} />
          )}
          {(s.pending > 0 || s.phase === 'error') && (
            <span className={`dot${s.phase === 'error' ? ' bad' : ''}`} />
          )}
          Sync
        </button>
        <button
          aria-label={`Switch to ${scheme === 'dark' ? 'light' : 'dark'}`}
          title={`Switch to ${scheme === 'dark' ? 'light' : 'dark'}`}
          onClick={toggleScheme}
        >
          {scheme === 'dark' ? <Sun size={21} /> : <Moon size={21} />}
          {scheme === 'dark' ? 'Light' : 'Dark'}
        </button>
        {link(['/settings', 'Settings', <Settings key="i" size={21} />, true])}
      </nav>
      <main className="page">
        <Suspense fallback={null}>
          <Outlet />
        </Suspense>
      </main>
      <nav className="bar" aria-label="Main">
        {links.slice(0, f.ask ? 3 : 4).map(link)}
        {f.ask && (
          <button onClick={openAsk}>
            <MessageCircle size={21} />
            Ask
          </button>
        )}
        <button onClick={() => setFind(true)}>
          <Search size={21} />
          {s.phase === 'error' && <span className="dot bad" />}More
        </button>
      </nav>
      {ADDS_TASKS.test(path) && (
        <button className="fab" aria-label="New task" onClick={() => setAdd(true)}>
          <Plus size={26} />
        </button>
      )}
      {asking && (
        <Suspense fallback={null}>
          <AskPanel first={wanted} onFirst={() => setWanted(null)} onClose={closeAsk} />
        </Suspense>
      )}
      {find && (
        <Palette
          onClose={() => setFind(false)}
          links={[...links, ['/settings', 'Settings', <Settings key="i" size={18} />, true]]}
          status={status}
          onAdd={() => setAdd(true)}
        />
      )}
      {add && (
        <Modal title="New task" onClose={() => setAdd(false)}>
          <QuickAdd
            autoFocus
            onAdded={(t) => {
              setAdd(false);
              // These pages have a panel for the task; the others stay as they are.
              if (HOLDS_TASKS.test(path)) go({ search: `?task=${t.id}` }, { state: { fresh: t.id } });
              toast('Added', true);
            }}
          />
        </Modal>
      )}
    </div>
  );
}
