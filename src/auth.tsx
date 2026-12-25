import type { Session } from '@supabase/supabase-js';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { startSync, supabase } from '@/lib/sync';

/** Signed in once per device; afterwards the app opens offline from the saved session. */
export function AuthGate({ children }: { children: (userId: string) => ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>();
  const [reset, setReset] = useState(false);
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((event, s) => { setSession(s); if (event === 'PASSWORD_RECOVERY') setReset(true); });
    return () => data.subscription.unsubscribe();
  }, []);
  const id = session?.user.id;
  useEffect(() => (id ? startSync() : undefined), [id]);
  const demo = import.meta.env.DEV && (location.search.includes('demo') || sessionStorage.getItem('demo') === '1');
  const [demoId, setDemoId] = useState('');
  useEffect(() => { if (import.meta.env.DEV && demo) { sessionStorage.setItem('demo', '1'); void import('./demo').then(async (m) => { await m.seedDemo(); setDemoId(m.DEMO_ID); }); } }, [demo]);
  if (demo) return demoId ? children(demoId) : null;
  if (session === undefined) return null;
  if (!id || reset) return <SignIn reset={reset} onReset={() => setReset(false)} />;
  return children(id);
}
function SignIn({ reset, onReset }: { reset: boolean; onReset: () => void }) {
  const [mode, setMode] = useState<'in' | 'up' | 'forgot'>('in');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = String(form.get('email') ?? '').trim();
    const password = String(form.get('password') ?? '');
    setBusy(true); setNote('');
    const back = { emailRedirectTo: location.origin };
    const { data, error } = reset ? await supabase.auth.updateUser({ password })
      : mode === 'forgot' ? await supabase.auth.resetPasswordForEmail(email, { redirectTo: location.origin })
      : mode === 'up' ? await supabase.auth.signUp({ email, password, options: back }) : await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) setNote(/database error/i.test(error.message) ? 'This address is not approved for SmartDay.' : error.message);
    else if (reset) onReset();
    else if (mode === 'forgot') setNote('If that address has an account, a reset link is on its way.');
    else if (mode === 'up' && !(data as { session: unknown }).session) setNote('Check your email and open the confirmation link, then sign in here.');
  };
  const title = reset ? 'Choose a new password' : mode === 'up' ? 'Create your account' : mode === 'forgot' ? 'Reset your password' : 'Welcome back';
  return <main className="signin"><form onSubmit={submit}>
    <img src="/icon.svg" alt="" /><h1>{title}</h1>
    {!reset && <input className="field" name="email" type="email" placeholder="Email" aria-label="Email" autoComplete="username" required />}
    {(reset || mode !== 'forgot') && <input className="field" name="password" type="password" placeholder="Password" aria-label="Password" minLength={mode === 'in' && !reset ? 1 : 10} autoComplete={mode === 'in' && !reset ? 'current-password' : 'new-password'} required />}
    <button className="btn main" disabled={busy}>{reset ? 'Save password' : mode === 'up' ? 'Create account' : mode === 'forgot' ? 'Send link' : 'Sign in'}</button>
    {note && <p role="alert" className="small">{note}</p>}
    {!reset && <div className="row small"><button type="button" className="muted" onClick={() => { setNote(''); setMode(mode === 'in' ? 'up' : 'in'); }}>{mode === 'in' ? 'First time here?' : 'Back to sign in'}</button><span className="grow" />{mode === 'in' && <button type="button" className="muted" onClick={() => setMode('forgot')}>Forgot password</button>}</div>}
  </form></main>;
}
