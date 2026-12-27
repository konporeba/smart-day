// The `remind` edge function. Edit here, then `npm run build:remind` writes supabase/functions/remind/index.js.
//   GET                      the public key a browser needs to subscribe
//   POST with x-tick         the once-a-minute job: send what became due since the last run
//   POST with a user's token sends a test notification to that user's devices
import postgres from 'npm:postgres@3';
import { areaBy, DEFAULT_RULES, type PlanRules } from '../src/lib/planner';
import { due, safeZone, type Watched } from '../src/lib/reminders';
import { type Device, type Keys, makeKeys, send } from './push';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(fn: (r: Request) => Promise<Response>): void;
};
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 2, idle_timeout: 20 });
const HOME = Deno.env.get('SUPABASE_URL')!;
const LATEST = 60 * 60_000;
const headers = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
  'content-type': 'application/json',
};
const reply = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers });

async function keys(): Promise<Keys> {
  const read = async () => (await sql`select public_key, private_key from private.push_state`)[0]!;
  let row = await read();
  if (!row.public_key) {
    const k = await makeKeys();
    await sql`update private.push_state set public_key = ${k.publicKey}, private_key = ${JSON.stringify(k.privateKey)} where public_key is null`;
    row = await read();
  }
  return {
    publicKey: row.public_key as string,
    privateKey: JSON.parse(row.private_key as string) as JsonWebKey,
  };
}
type Row = Record<string, unknown>;
/** Dates arrive as Date objects; the shared code reads the app's plain ISO text. */
const plain = (rows: Iterable<Row>) =>
  [...rows].map((r) =>
    Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v])),
  );

async function watched(user: string): Promise<Watched> {
  const [prefs, tasks, habits, checkins, lists] = await Promise.all([
    sql`select data from public.preferences where user_id = ${user}`,
    sql`select t.id, t.title, t.start_at, t.due_at, t.all_day, t.floating, t.reminders, t.status, t.kind, t.priority, t.repeat_rule, t.list_id, t.waiting_for from public.tasks t left join public.lists l on l.id = t.list_id
        where t.user_id = ${user} and t.status = 0 and t.deleted_at is null and t.start_at is not null and l.archived_at is null`,
    sql`select id, name, quote, reminders, repeat_rule, start_date::text from public.habits where user_id = ${user} and deleted_at is null and archived_at is null and cardinality(reminders) > 0`,
    sql`select habit_id, day::text, status from public.habit_checkins where user_id = ${user} and deleted_at is null and day > current_date - 10`,
    sql`select id, name from public.lists where user_id = ${user} and deleted_at is null`,
  ]);
  const p = (prefs[0]?.data ?? {}) as {
    timeZone?: string;
    daily?: string | null;
    evening?: string | null;
    features?: { plan?: boolean };
    plan?: Partial<PlanRules>;
    habitNudges?: boolean;
    run?: Watched['run'];
  };
  return {
    tasks: plain(tasks),
    habits: plain(habits),
    checkins: plain(checkins),
    run: p.run ?? null,
    daily: p.daily ?? null,
    evening: p.features?.plan === false ? null : (p.evening ?? null),
    areaOf: areaBy(
      { ...DEFAULT_RULES, ...p.plan },
      new Map(lists.map((l) => [l.id as string, { name: l.name as string }])),
    ),
    habitNudges: p.habitNudges !== false,
    zone: safeZone(p.timeZone),
  } as unknown as Watched;
}
async function push(user: string, messages: object[]) {
  const devices = await sql<
    (Device & { id: string })[]
  >`select id, endpoint, p256dh, auth from public.push_devices where user_id = ${user}`;
  const k = await keys();
  let sent = 0;
  await Promise.all(
    devices.flatMap((d) =>
      messages.map(async (m) => {
        try {
          const status = await send(m, d, k, HOME);
          if (status === 404 || status === 410) await sql`delete from public.push_devices where id = ${d.id}`;
          else if (status < 300) sent += 1;
          else console.error('push refused', status);
        } catch (e) {
          console.error('push failed', e instanceof Error ? e.message : e);
        }
      }),
    ),
  );
  return sent;
}
const same = (a: string, b: string) => {
  let d = a.length ^ b.length;
  for (let i = 0; i < a.length; i += 1) d |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0);
  return d === 0;
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers });
  if (req.method === 'GET') return reply({ key: (await keys()).publicKey });
  const tick = req.headers.get('x-tick');
  if (tick) {
    const [state] = await sql`select tick_secret from private.push_state`;
    if (!same(tick, state!.tick_secret as string)) return reply({ error: 'no' }, 401);
    // Moving last_run in the same statement that reads it means two overlapping runs never send twice.
    const [span] =
      await sql`with old as (select last_run from private.push_state for update) update private.push_state s set last_run = now() from old returning old.last_run as a, s.last_run as b`;
    const to = (span!.b as Date).getTime();
    const last = (span!.a as Date).getTime();
    // After a long pause (no devices, a paused project) start fresh instead of sending old reminders.
    const from = to - last > LATEST ? to - 60_000 : last;
    let sent = 0;
    for (const { user_id } of await sql`select distinct user_id from public.push_devices`) {
      const list = due(await watched(user_id as string), from, to);
      if (list.length) sent += await push(user_id as string, list);
    }
    return reply({ sent });
  }
  const who = await fetch(`${HOME}/auth/v1/user`, {
    headers: {
      authorization: req.headers.get('authorization') ?? '',
      apikey: req.headers.get('apikey') ?? '',
    },
  });
  if (!who.ok) return reply({ error: 'Sign in first.' }, 401);
  const { id } = (await who.json()) as { id: string };
  return reply({
    sent: await push(id, [
      {
        title: 'SmartDay reminders work',
        body: 'You will see your tasks here.',
        tag: 'test',
        url: '/tasks/today',
      },
    ]),
  });
});
