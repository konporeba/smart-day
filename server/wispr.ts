// The `wispr` edge function. Edit here, then `npm run build:wispr` writes supabase/functions/wispr/index.js.
//   POST with a user's token   connect, disconnect, list the meetings, or read the notes of one
//   GET                        where Wispr Flow sends the owner back after signing in there
// Deploy it without JWT verification: that second request comes from a browser without a token. It is recognised by a
// secret that was made for this one sign-in; everything else checks the token itself.
import postgres from 'npm:postgres@3';
import type { Trouble, Wish } from '../src/lib/notetaker';
import {
  begin,
  type Desk,
  finish,
  leave,
  type Link,
  meetings,
  NoNotes,
  notes,
  type Store,
} from './notetaker';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(fn: (r: Request) => Promise<Response>): void;
};
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 2, idle_timeout: 20 });
const HOME = Deno.env.get('SUPABASE_URL')!;
const REDIRECT = `${HOME}/functions/v1/wispr`;
const PATIENCE = 40_000;
/** Only pages of SmartDay itself, of its previews, or of a computer it is worked on. */
const OWN = /^(https:\/\/([\w-]+-)?smartday\.konporeba\.workers\.dev|http:\/\/localhost:\d+)\/[\w/-]*$/;
const headers = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
  'content-type': 'application/json',
};
const reply = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers });
const no = (trouble: Trouble, status: number, why?: string) => reply({ trouble, why }, status);

const store: Store = {
  read: async (user) => (await sql<Link[]>`select * from private.wispr where user_id = ${user}`)[0] ?? null,
  save: async (user, patch) => {
    // New keys also end the time in which only one call may ask for them.
    const row = { ...patch, ...('access_token' in patch && { renewing_at: null }) };
    if (patch.client_id)
      await sql`insert into private.wispr ${sql({ user_id: user, ...row } as Record<string, never>)}
                on conflict (user_id) do update set ${sql(row as Record<string, never>)}`;
    else await sql`update private.wispr set ${sql(row as Record<string, never>)} where user_id = ${user}`;
  },
  remove: async (user) => void (await sql`delete from private.wispr where user_id = ${user}`),
  take: async (state) => {
    const [row] = await sql<(Link & { user_id: string })[]>`
      with old as (select * from private.wispr where state = ${state} for update)
      update private.wispr w set state = null, verifier = null from old where w.user_id = old.user_id returning old.*`;
    return row ? { user: row.user_id, link: row } : null;
  },
  claim: async (user) =>
    (
      await sql`update private.wispr set renewing_at = now()
                where user_id = ${user} and (renewing_at is null or renewing_at < now() - interval '20 seconds')
                returning user_id`
    ).length > 0,
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers });
  const desk: Desk = { store, fetch, now: Date.now, signal: AbortSignal.timeout(PATIENCE) };
  if (req.method === 'GET') {
    const { back, ok } = await finish(desk, new URL(req.url).searchParams, REDIRECT).catch((e) => {
      console.error('sign-in failed', e instanceof Error ? e.message : e);
      return { back: null, ok: false };
    });
    if (!back) return new Response('This sign-in is over. Go back to SmartDay and connect again.');
    return new Response(null, { status: 302, headers: { location: `${back}?wispr=${ok ? 'yes' : 'no'}` } });
  }
  if (req.method !== 'POST') return no('failed', 405);
  const who = await fetch(`${HOME}/auth/v1/user`, {
    headers: {
      authorization: req.headers.get('authorization') ?? '',
      apikey: req.headers.get('apikey') ?? '',
    },
  });
  if (!who.ok) return no('signed-out', 401);
  const { id: user } = (await who.json()) as { id: string };
  const wish = (await req.json().catch(() => null)) as Wish | null;
  try {
    if (wish?.do === 'connect' && OWN.test(String(wish.back)))
      return reply({ url: await begin(desk, user, { redirect: REDIRECT, back: wish.back }) });
    if (wish?.do === 'disconnect') {
      await leave(desk, user);
      return reply({});
    }
    if (wish?.do === 'meetings') return reply(await meetings(desk, user));
    if (wish?.do === 'notes' && typeof wish.id === 'string') return reply(await notes(desk, user, wish.id));
    return no('failed', 400);
  } catch (e) {
    if (e instanceof NoNotes) return no(e.trouble, 502, e.why);
    if (e instanceof Error && e.name === 'TimeoutError') return no('slow', 504);
    console.error('failed', e instanceof Error ? e.message : e);
    return no('failed', 500);
  }
});
