// The `plan` edge function. Edit here, then `npm run build:plan` writes supabase/functions/plan/index.js.
//   POST with a user's token and something to help with: how long tasks take, or what a typed request means
// What is sent is passed on and stored nowhere. The key is the secret ANTHROPIC_API_KEY.
import Anthropic from '@anthropic-ai/sdk';
import type { Ask, Trouble } from '../src/lib/planning';
import { help, NoHelp } from './planning';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(fn: (r: Request) => Promise<Response>): void;
};
const HOME = Deno.env.get('SUPABASE_URL')!;
/** A little less than what Supabase allows a function to take before it answers. */
const PATIENCE = 135_000;
/** In characters: far more than the app sends. */
const LONGEST = 300_000;
const headers = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
  'content-type': 'application/json',
};
const reply = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers });
const no = (trouble: Trouble, status: number) => reply({ trouble }, status);

function askOf(body: string): Ask | null {
  let x: Partial<Record<string, unknown>> | null;
  try {
    x = JSON.parse(body);
  } catch {
    return null;
  }
  const filled = (s: unknown) => typeof s === 'string' && s.trim().length > 0;
  if (x?.kind === 'request' && filled(x.said) && filled(x.plan)) return x as Ask;
  if (x?.kind === 'lengths' && Array.isArray(x.tasks) && x.tasks.length && Array.isArray(x.examples))
    return x as Ask;
  return null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers });
  if (req.method !== 'POST') return no('failed', 405);
  const who = await fetch(`${HOME}/auth/v1/user`, {
    headers: {
      authorization: req.headers.get('authorization') ?? '',
      apikey: req.headers.get('apikey') ?? '',
    },
  });
  if (!who.ok) return no('signed-out', 401);
  await who.body?.cancel();
  const apiKey = Deno.env.get('ANTHROPIC_API_KEY')?.trim();
  if (!apiKey) return no('no-key', 503);
  const body = await req.text();
  if (body.length > LONGEST) return no('too-long', 413);
  const ask = askOf(body);
  if (!ask) return no('failed', 400);
  try {
    const client = new Anthropic({ apiKey, maxRetries: 1 });
    return reply(await help(client, ask, AbortSignal.timeout(PATIENCE)));
  } catch (e) {
    if (e instanceof NoHelp) return no(e.trouble, 502);
    console.error('failed', e instanceof Error ? e.message : e);
    return no('failed', 500);
  }
});
