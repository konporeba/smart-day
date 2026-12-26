// The `outlook` edge function. Edit here, then `npm run build:outlook` writes supabase/functions/outlook/index.js.
//   POST with a user's token and a picture of a calendar: answers with the meetings in it
// The picture is passed on to be read and is stored nowhere. The key is the secret ANTHROPIC_API_KEY.
import Anthropic from '@anthropic-ai/sdk';
import { type Picture, readCalendar, ReadError } from './read-calendar';
import type { Trouble } from '../src/lib/screenshot';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(fn: (r: Request) => Promise<Response>): void;
};
const HOME = Deno.env.get('SUPABASE_URL')!;
/** A little less than what Supabase allows a function to take before it answers. */
const PATIENCE = 135_000;
/** In base64, for a file of about 5 MB. */
const LARGEST = 7_000_000;
const headers = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
  'content-type': 'application/json',
};
const reply = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers });
const no = (trouble: Trouble, status: number) => reply({ trouble }, status);

/** Only what is really a picture with a size and a date is passed on. */
function pictureOf(x: Partial<Picture> | null): Picture | null {
  const size = (n: unknown) => Number.isInteger(n) && (n as number) > 0 && (n as number) < 10_000;
  const fine =
    x &&
    typeof x.image === 'string' &&
    x.image.length > 0 &&
    ['image/png', 'image/jpeg', 'image/webp'].includes(x.type ?? '') &&
    size(x.width) &&
    size(x.height) &&
    /^\d{4}-\d\d-\d\d$/.test(x.today ?? '');
  return fine ? (x as Picture) : null;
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
  const picture = pictureOf((await req.json().catch(() => null)) as Partial<Picture> | null);
  if (!picture) return no('unreadable', 400);
  if (picture.image.length > LARGEST) return no('too-big', 413);
  try {
    const client = new Anthropic({ apiKey, maxRetries: 1 });
    return reply(await readCalendar(client, picture, AbortSignal.timeout(PATIENCE)));
  } catch (e) {
    if (e instanceof ReadError) return no(e.trouble, 502);
    console.error('failed', e instanceof Error ? e.message : e);
    return no('failed', 500);
  }
});
