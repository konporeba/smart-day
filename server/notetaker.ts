// Signs in to Wispr Flow and reads meetings there. Kept apart from the web request in wispr.ts, so it can be tested.
// Wispr Flow is a remote MCP server: every app registers itself, the owner signs in there, and the app gets keys.
import type { Listing, Meeting, Trouble } from '../src/lib/notetaker';

export const SERVER = 'https://api.wisprflow.ai/connect/mcp';
export const SIGN_IN = 'https://mcp-auth.wisprflow.com';
const SCOPE = 'openid offline_access';
const PROTOCOL = '2025-06-18';
/** How long a sign-in may take. */
const FOR_SIGN_IN = 15 * 60_000;
/** Its plan may keep notes for 30 days only, and older next steps are rarely of use. */
const DAYS = 30;

export type Link = {
  client_id: string;
  access_token: string | null;
  refresh_token: string | null;
  expires_at: Date | null;
  verifier: string | null;
  back: string | null;
  asked_at: Date | null;
};
export type Store = {
  read(user: string): Promise<Link | null>;
  /** Makes the row when there is none, which needs a client_id. */
  save(user: string, patch: Partial<Link> & { state?: string | null }): Promise<void>;
  remove(user: string): Promise<void>;
  /** The sign-in that was begun with this. It can be taken only once. */
  take(state: string): Promise<{ user: string; link: Link } | null>;
  /** Whether this call may renew the keys. False while another one does. */
  claim(user: string): Promise<boolean>;
};
export type Desk = { store: Store; fetch: typeof fetch; now: () => number; signal?: AbortSignal };

export class NoNotes extends Error {
  constructor(
    readonly trouble: Trouble,
    readonly why?: string,
  ) {
    super(why ?? trouble);
  }
}

const b64 = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
const secret = () => b64(crypto.getRandomValues(new Uint8Array(32)));
const hash = async (text: string) =>
  b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));

const troubleOf = (status: number): Trouble => (status === 429 ? 'busy' : 'failed');
async function post(desk: Desk, path: string, body: Record<string, string> | object, form = true) {
  return desk.fetch(`${SIGN_IN}${path}`, {
    method: 'POST',
    headers: {
      'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json',
      accept: 'application/json',
    },
    body: form ? new URLSearchParams(body as Record<string, string>) : JSON.stringify(body),
    signal: desk.signal,
  });
}

// --- Signing in ----------------------------------------------------------------------------------
/** Begins a sign-in. Gives the address where the owner agrees to it. `redirect` is where Wispr Flow answers. */
export async function begin(
  desk: Desk,
  user: string,
  { redirect, back }: { redirect: string; back: string },
): Promise<string> {
  let client = (await desk.store.read(user))?.client_id;
  if (!client) {
    const answer = await post(
      desk,
      '/oauth2/register',
      {
        ...{ client_name: 'SmartDay', redirect_uris: [redirect], response_types: ['code'] },
        ...{ grant_types: ['authorization_code', 'refresh_token'], token_endpoint_auth_method: 'none' },
      },
      false,
    );
    if (!answer.ok) throw new NoNotes(troubleOf(answer.status));
    client = ((await answer.json()) as { client_id?: string }).client_id;
    if (!client) throw new NoNotes('failed');
  }
  const [state, verifier] = [secret(), secret()];
  // Only its hash is kept, so that reading the table does not help anyone to finish a sign-in.
  await desk.store.save(user, {
    ...{ client_id: client, state: await hash(state), verifier, back, asked_at: new Date(desk.now()) },
  });
  const q = new URLSearchParams({
    ...{ response_type: 'code', client_id: client, redirect_uri: redirect, scope: SCOPE, state },
    ...{ code_challenge: await hash(verifier), code_challenge_method: 'S256', resource: SERVER },
  });
  return `${SIGN_IN}/oauth2/authorize?${q}`;
}

type Keys = { access_token?: string; refresh_token?: string; expires_in?: number };
const keeping = (k: Keys, now: number) => ({
  access_token: k.access_token!,
  // Some answers leave out a refresh token that stays the same.
  ...(k.refresh_token && { refresh_token: k.refresh_token }),
  expires_at: new Date(now + (Number(k.expires_in) || 300) * 1000),
});
/** Finishes a sign-in with what Wispr Flow added to the address. */
export async function finish(
  desk: Desk,
  answer: URLSearchParams,
  redirect: string,
): Promise<{ back: string | null; ok: boolean }> {
  const state = answer.get('state');
  const begun = state && (await desk.store.take(await hash(state)));
  if (!begun) return { back: null, ok: false };
  const { user, link } = begun;
  const over = !link.asked_at || desk.now() - link.asked_at.getTime() > FOR_SIGN_IN;
  const code = answer.get('code');
  const iss = answer.get('iss');
  const no = { back: link.back, ok: false };
  if (over || !code || !link.verifier || (iss && iss !== SIGN_IN)) return no;
  const got = await post(desk, '/oauth2/token', {
    ...{ grant_type: 'authorization_code', code, redirect_uri: redirect, resource: SERVER },
    ...{ client_id: link.client_id, code_verifier: link.verifier },
  });
  const keys = got.ok ? ((await got.json()) as Keys) : {};
  if (!keys.access_token) return no;
  await desk.store.save(user, keeping(keys, desk.now()));
  return { back: link.back, ok: true };
}
/** Ends the connection, there and here. */
export async function leave(desk: Desk, user: string): Promise<void> {
  const link = await desk.store.read(user);
  if (!link) return;
  const token = link.refresh_token ?? link.access_token;
  // Here it ends in any case.
  if (token) await post(desk, '/oauth2/revoke', { token, client_id: link.client_id }).catch(() => null);
  await desk.store.remove(user);
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** A key that works. With `not`, one other than this, which was turned down. */
async function keyFor(desk: Desk, user: string, not?: string): Promise<string> {
  for (let tries = 0; tries < 12; tries += 1) {
    const link = await desk.store.read(user);
    const { access_token: key, refresh_token, expires_at } = link ?? {};
    if (key && key !== not && expires_at && expires_at.getTime() > desk.now() + 60_000) return key;
    if (!link || !refresh_token) throw new NoNotes('not-connected');
    if (!(await desk.store.claim(user))) {
      // Another device gets new ones right now.
      await wait(400);
      continue;
    }
    const got = await post(desk, '/oauth2/token', {
      ...{ grant_type: 'refresh_token', refresh_token, client_id: link.client_id, resource: SERVER },
    });
    if (got.ok) {
      const keys = (await got.json()) as Keys;
      if (!keys.access_token) throw new NoNotes('failed');
      await desk.store.save(user, keeping(keys, desk.now()));
      return keys.access_token;
    }
    if (got.status !== 400 && got.status !== 401) throw new NoNotes(troubleOf(got.status));
    // Ended there, so it has to be connected again.
    await desk.store.save(user, { access_token: null, refresh_token: null, expires_at: null });
    throw new NoNotes('not-connected');
  }
  throw new NoNotes('busy');
}

// --- Reading -------------------------------------------------------------------------------------
type Answer = { id?: number; result?: Record<string, unknown>; error?: { message?: string } };
/** The answer to one message, which comes as JSON or as a stream of events. */
async function answerIn(r: Response, id: number): Promise<Answer | null> {
  const body = await r.text();
  if (!r.headers.get('content-type')?.includes('text/event-stream')) return JSON.parse(body) as Answer;
  for (const event of body.split(/\r?\n\r?\n/)) {
    const data = event
      .split(/\r?\n/)
      .flatMap((l) => (l.startsWith('data:') ? l.slice(5).trimStart() : []))
      .join('\n');
    if (!data) continue;
    const said = JSON.parse(data) as Answer;
    if (said.id === id) return said;
  }
  return null;
}
class Outdated extends Error {}
async function visit(desk: Desk, key: string, tool: string, input: object) {
  let session: string | null = null;
  let version: string | null = null;
  const send = async (message: object, id?: number) => {
    const r = await desk.fetch(SERVER, {
      method: 'POST',
      headers: {
        ...{ authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        accept: 'application/json, text/event-stream',
        ...(session && { 'mcp-session-id': session }),
        ...(version && { 'mcp-protocol-version': version }),
      },
      body: JSON.stringify({ jsonrpc: '2.0', ...(id && { id }), ...message }),
      signal: desk.signal,
    });
    if (r.status === 401) throw new Outdated();
    if (!r.ok) throw new NoNotes(troubleOf(r.status));
    session = r.headers.get('mcp-session-id') ?? session;
    if (!id) {
      await r.body?.cancel();
      return {};
    }
    const said = await answerIn(r, id);
    if (!said?.result) throw new NoNotes('refused', said?.error?.message?.slice(0, 200));
    return said.result;
  };
  const hello = await send(
    {
      method: 'initialize',
      params: { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'SmartDay', version: '1' } },
    },
    1,
  );
  version = typeof hello.protocolVersion === 'string' ? hello.protocolVersion : PROTOCOL;
  await send({ method: 'notifications/initialized' });
  const result = await send({ method: 'tools/call', params: { name: tool, arguments: input } }, 2);
  const text = (Array.isArray(result.content) ? (result.content as { text?: unknown }[]) : [])
    .map((c) => (typeof c?.text === 'string' ? c.text : ''))
    .join('\n');
  if (result.isError) throw new NoNotes('refused', text.trim().slice(0, 200) || undefined);
  return { data: (result.structuredContent ?? jsonIn(text)) as Record<string, unknown>, hello };
}
/** The JSON in a text that may have a remark around it. */
function jsonIn(text: string): unknown {
  try {
    return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  } catch {
    throw new NoNotes('failed');
  }
}
async function call(desk: Desk, user: string, tool: string, input: object) {
  const key = await keyFor(desk, user);
  try {
    return await visit(desk, key, tool, input);
  } catch (e) {
    if (!(e instanceof Outdated)) throw e;
  }
  try {
    return await visit(desk, await keyFor(desk, user, key), tool, input);
  } catch (e) {
    throw e instanceof Outdated ? new NoNotes('not-connected') : e;
  }
}
const text = (x: unknown) => (typeof x === 'string' ? x : '');
const LINK = /^https:\/\/notes\.wisprflow\.ai\//;
function meetingIn(x: Record<string, unknown> | null): Meeting | null {
  const [id, start, link] = [text(x?.id), text(x?.start), text(x?.share_link)];
  if (!id || Number.isNaN(Date.parse(start))) return null;
  return {
    ...{ id, title: text(x!.title).trim().slice(0, 300) || 'Meeting', start: new Date(start).toISOString() },
    ...{ link: LINK.test(link) ? link : null, ready: x!.finalized !== false },
  };
}
export async function meetings(desk: Desk, user: string): Promise<Listing> {
  const since = new Date(desk.now() - DAYS * 86_400_000).toISOString();
  const { data, hello } = await call(desk, user, 'search_meetings', { sort: 'start', since, limit: 50 });
  const rows = Array.isArray(data.meetings) ? (data.meetings as Record<string, unknown>[]) : [];
  return {
    meetings: rows.flatMap((x) => meetingIn(x) ?? []),
    // The server tells every app whose notes these are, so that "I" is understood.
    me: /authenticated user is "([^"\n]{1,80})"/i.exec(text(hello.instructions))?.[1]?.trim() || null,
  };
}
/** The notes of one meeting: the summary, and what the owner typed. Never the transcript. */
export async function notes(desk: Desk, user: string, id: string): Promise<Meeting & { notes: string }> {
  const { data } = await call(desk, user, 'get_meeting', { meeting_id: id });
  const m = meetingIn(data);
  if (!m) throw new NoNotes('failed');
  const own = text(data.content).trim();
  return { ...m, notes: [text(data.summary).trim(), own].filter(Boolean).join('\n\n') };
}
