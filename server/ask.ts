// The `ask` edge function. Edit here, then `npm run build:ask` writes supabase/functions/ask/index.js.
//   POST with a user's token and a conversation: answers with Claude's next message, as it is written. With `web`,
//   Claude can search the web for it
// The conversation is passed on and stored nowhere. The key is the secret ANTHROPIC_API_KEY.
import Anthropic from '@anthropic-ai/sdk';
import type { Message, Said, Trouble } from '../src/lib/chat';
import { answer } from './chat';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(fn: (r: Request) => Promise<Response>): void;
};
const HOME = Deno.env.get('SUPABASE_URL')!;
/** A little less than what Supabase allows a function to take. */
const PATIENCE = 135_000;
/** In characters. A conversation this long is dear and slow. */
const LONGEST = 1_500_000;
const open = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
};
const no = (trouble: Trouble, status: number) =>
  new Response(JSON.stringify({ trouble }), {
    status,
    headers: { ...open, 'content-type': 'application/json' },
  });

/** A conversation begins and ends with the owner, and holds nothing but messages. */
function askedOf(text: string): { messages: Message[]; web: boolean } | null {
  let raw: { messages?: Message[]; web?: unknown } | null;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const all = raw?.messages;
  const fine =
    Array.isArray(all) &&
    all[0]?.role === 'user' &&
    all.at(-1)!.role === 'user' &&
    all.every((m) => ['user', 'assistant'].includes(m?.role) && Array.isArray(m.content) && m.content.length);
  if (!fine) return null;
  return { messages: all.map(({ role, content }) => ({ role, content })), web: raw?.web === true };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: open });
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
  const asked = askedOf(body);
  if (!asked) return no('failed', 400);
  const { messages, web } = asked;

  const client = new Anthropic({ apiKey, maxRetries: 1 });
  /** Set when the owner stops the answer or leaves: then Claude need not finish it either. */
  const gone = new AbortController();
  const signal = AbortSignal.any([gone.signal, AbortSignal.timeout(PATIENCE)]);
  const encoder = new TextEncoder();
  const written = new ReadableStream<Uint8Array>({
    async start(out) {
      const send = (line: string) => {
        if (!gone.signal.aborted) out.enqueue(encoder.encode(`${line}\n\n`));
      };
      // Something at once, so that no one along the way takes the silence for a lost connection.
      send(': thinking');
      try {
        for await (const said of answer(client, messages, { web, signal }))
          send(`data: ${JSON.stringify(said)}`);
      } catch (e) {
        console.error('failed', e instanceof Error ? e.message : e);
        const said: Said = { trouble: 'failed' };
        send(`data: ${JSON.stringify(said)}`);
      }
      if (!gone.signal.aborted) out.close();
    },
    cancel() {
      gone.abort();
    },
  });
  return new Response(written, {
    headers: { ...open, 'content-type': 'text/event-stream', 'cache-control': 'no-store' },
  });
});
