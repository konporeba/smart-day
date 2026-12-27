import { beforeEach, describe, expect, it } from 'vitest';
import {
  begin,
  type Desk,
  finish,
  leave,
  type Link,
  meetings,
  NoNotes,
  notes,
  SERVER,
  SIGN_IN,
  type Store,
} from '../server/notetaker';

/** The table, kept in memory. */
class Table implements Store {
  rows = new Map<string, Link & { state: string | null; renewing: boolean }>();
  read = async (user: string) => (this.rows.has(user) ? { ...this.rows.get(user)! } : null);
  save: Store['save'] = async (user, patch) => {
    const none = { access_token: null, refresh_token: null, expires_at: null };
    const empty = { ...none, verifier: null, back: null, asked_at: null, state: null, renewing: false };
    const was = this.rows.get(user) ?? (patch.client_id ? { client_id: '', ...empty } : null);
    if (was) this.rows.set(user, { ...was, ...patch, ...('access_token' in patch && { renewing: false }) });
  };
  remove = async (user: string) => void this.rows.delete(user);
  take = async (state: string) => {
    const [user, link] = [...this.rows].find(([, r]) => r.state === state) ?? [];
    if (!user || !link) return null;
    this.rows.set(user, { ...link, state: null, verifier: null });
    return { user, link };
  };
  claim = async (user: string) => {
    const row = this.rows.get(user);
    if (!row || row.renewing) return false;
    row.renewing = true;
    return true;
  };
}
const BACK = 'https://planner.example/meetings';
const REDIRECT = 'https://functions.example/wispr';
const json = (body: unknown, status = 200, more = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...more } });

/** Wispr Flow as its own pages describe it: each code and each refresh token works once, and keys run out. */
function flow() {
  let n = 0;
  const codes = new Map<string, { challenge: string; client: string }>();
  const live = { access: new Set<string>(), refresh: new Set<string>() };
  const seen: string[] = [];
  const state = { stream: false, broken: '', limited: false };
  const give = () => {
    const [access_token, refresh_token] = [`a${(n += 1)}`, `r${n}`];
    live.access.add(access_token);
    live.refresh.add(refresh_token);
    return json({ access_token, refresh_token, expires_in: 3600 });
  };
  const rows = [
    {
      ...{ id: 'm1', title: ' Shop floor ', start: '2026-12-26T09:00:00Z', finalized: true },
      share_link: 'https://notes.wisprflow.ai/shared/m1',
    },
    {
      id: 'm2',
      title: '',
      start: '2026-12-25T09:00:00Z',
      finalized: false,
      share_link: 'javascript:alert(1)',
    },
    { id: 'm3', title: 'No date', start: 'soon' },
  ];
  const act = async (url: string, init: RequestInit): Promise<Response> => {
    const head = new Headers(init.headers);
    const body =
      init.body instanceof URLSearchParams ? Object.fromEntries(init.body) : JSON.parse(String(init.body));
    if (url === `${SIGN_IN}/oauth2/register`) {
      seen.push('register');
      return json({ client_id: `c${(n += 1)}`, ...body }, 201);
    }
    if (url === `${SIGN_IN}/oauth2/revoke`) {
      seen.push(`revoke ${body.token}`);
      live.refresh.delete(body.token);
      return json({});
    }
    if (url === `${SIGN_IN}/oauth2/token`) {
      seen.push(body.grant_type);
      if (state.limited) return json({}, 429);
      if (body.grant_type === 'refresh_token')
        return live.refresh.delete(body.refresh_token) ? give() : json({ error: 'invalid_grant' }, 400);
      const code = codes.get(body.code);
      codes.delete(body.code);
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body.code_verifier));
      const right =
        code?.challenge === Buffer.from(hash).toString('base64url') && code.client === body.client_id;
      return right && body.redirect_uri === REDIRECT ? give() : json({ error: 'invalid_grant' }, 400);
    }
    if (url !== SERVER) throw new Error(`Nobody lives at ${url}`);
    if (!live.access.has(head.get('authorization')?.replace('Bearer ', '') ?? '')) return json({}, 401);
    const say = (result: object) => {
      const said = { jsonrpc: '2.0', id: body.id, result };
      if (!state.stream) return json(said, 200, { 'mcp-session-id': 's1' });
      const other = { jsonrpc: '2.0', method: 'notifications/message', params: {} };
      return new Response(
        [other, said].map((x) => `event: message\r\ndata: ${JSON.stringify(x)}\r\n\r\n`).join(''),
        { headers: { 'content-type': 'text/event-stream', 'mcp-session-id': 's1' } },
      );
    };
    if (body.method === 'initialize')
      return say({
        protocolVersion: '2025-03-26',
        instructions: 'Use this server for meetings. The authenticated user is "Jo Miller". "I" means them.',
      });
    // Without its session, a server like this one refuses everything else.
    if (head.get('mcp-session-id') !== 's1' || head.get('mcp-protocol-version') !== '2025-03-26')
      return json({}, 400);
    if (body.method === 'notifications/initialized') return new Response(null, { status: 202 });
    seen.push(`${body.params.name} ${JSON.stringify(body.params.arguments)}`);
    if (state.broken) return say({ isError: true, content: [{ type: 'text', text: state.broken }] });
    const data =
      body.params.name === 'search_meetings'
        ? { meetings: rows, count: 3 }
        : { ...rows[0], summary: '### Next steps\n- (Austin) Send the plan', content: 'Ask {them} twice\n' };
    return say({ content: [{ type: 'text', text: JSON.stringify(data) }] });
  };
  return {
    ...{ codes, live, seen, state },
    fetch: ((url: string, init: RequestInit) => act(url, init)) as typeof fetch,
  };
}

let clock = 0;
let store: Table;
let there: ReturnType<typeof flow>;
let desk: Desk;
beforeEach(() => {
  clock = Date.parse('2026-12-27T12:00:00Z');
  store = new Table();
  there = flow();
  desk = { store, fetch: there.fetch, now: () => clock };
});
/** The owner agrees in the browser. Gives what is added to the address on the way back. */
const agree = (url: string) => {
  const q = new URL(url).searchParams;
  there.codes.set('code', { challenge: q.get('code_challenge')!, client: q.get('client_id')! });
  return new URLSearchParams({ code: 'code', state: q.get('state')!, iss: SIGN_IN });
};
const join = async (user = 'u') =>
  finish(desk, agree(await begin(desk, user, { redirect: REDIRECT, back: BACK })), REDIRECT);
const trouble = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) => (e as NoNotes).trouble,
  );

describe('signing in', () => {
  it('registers once, and asks with a secret of its own', async () => {
    const url = new URL(await begin(desk, 'u', { redirect: REDIRECT, back: BACK }));
    expect(url.origin + url.pathname).toBe(`${SIGN_IN}/oauth2/authorize`);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      ...{ response_type: 'code', redirect_uri: REDIRECT, code_challenge_method: 'S256', resource: SERVER },
      scope: 'openid offline_access',
    });
    const row = store.rows.get('u')!;
    // Neither the secret nor what brings the owner back can be read from the address or the table.
    expect(url.href).not.toContain(row.verifier);
    expect(row.state).not.toBe(url.searchParams.get('state'));
    await begin(desk, 'u', { redirect: REDIRECT, back: BACK });
    expect(there.seen).toEqual(['register']);
  });
  it('keeps the keys, and works only once', async () => {
    const back = agree(await begin(desk, 'u', { redirect: REDIRECT, back: BACK }));
    expect(await finish(desk, back, REDIRECT)).toEqual({ back: BACK, ok: true });
    expect(store.rows.get('u')).toMatchObject({ access_token: 'a2', refresh_token: 'r2', verifier: null });
    expect(await finish(desk, back, REDIRECT)).toEqual({ back: null, ok: false });
  });
  it('says no to a stranger, to a no, to another sender, and when it took too long', async () => {
    expect(await finish(desk, new URLSearchParams({ code: 'x', state: 'made up' }), REDIRECT)).toEqual({
      ...{ back: null, ok: false },
    });
    const answer = async (change: (q: URLSearchParams) => void) => {
      const q = agree(await begin(desk, 'u', { redirect: REDIRECT, back: BACK }));
      change(q);
      return finish(desk, q, REDIRECT);
    };
    const no = { back: BACK, ok: false };
    expect(await answer((q) => q.delete('code'))).toEqual(no);
    expect(await answer((q) => q.set('iss', 'https://other.example'))).toEqual(no);
    expect(await answer((q) => q.set('code', 'wrong'))).toEqual(no);
    expect(await answer(() => (clock += 16 * 60_000))).toEqual(no);
    expect(store.rows.get('u')!.access_token).toBeNull();
  });
  it('ends there and here', async () => {
    await join();
    await leave(desk, 'u');
    expect(there.seen.at(-1)).toBe('revoke r2');
    expect(store.rows.size).toBe(0);
    expect(await trouble(meetings(desk, 'u'))).toBe('not-connected');
  });
});

describe('reading', () => {
  for (const stream of [false, true])
    it(`lists the meetings of the last days, answered as ${stream ? 'a stream' : 'one piece'}`, async () => {
      there.state.stream = stream;
      await join();
      expect(await meetings(desk, 'u')).toEqual({
        me: 'Jo Miller',
        meetings: [
          {
            ...{ id: 'm1', title: 'Shop floor', start: '2026-12-26T09:00:00.000Z', ready: true },
            link: 'https://notes.wisprflow.ai/shared/m1',
          },
          { id: 'm2', title: 'Meeting', start: '2026-12-25T09:00:00.000Z', ready: false, link: null },
        ],
      });
      expect(there.seen.at(-1)).toContain('"since":"2026-11-27T12:00:00.000Z"');
    });
  it('reads the notes without the transcript', async () => {
    await join();
    const got = await notes(desk, 'u', 'm1');
    expect(got.notes).toBe('### Next steps\n- (Austin) Send the plan\n\nAsk {them} twice');
    expect(there.seen.at(-1)).toBe('get_meeting {"meeting_id":"m1"}');
  });
  it('gives the reason of Wispr Flow in its own words', async () => {
    await join();
    there.state.broken = 'MCP access has been disabled by your administrator.';
    await expect(meetings(desk, 'u')).rejects.toMatchObject({ trouble: 'refused', why: there.state.broken });
  });
});

describe('keys that run out', () => {
  it('are renewed shortly before, once for all who ask at the same time', async () => {
    await join();
    clock += 3_590_000;
    await Promise.all([meetings(desk, 'u'), notes(desk, 'u', 'm1'), meetings(desk, 'u')]);
    expect(there.seen.filter((x) => x === 'refresh_token')).toHaveLength(1);
    expect(store.rows.get('u')).toMatchObject({ access_token: 'a3', refresh_token: 'r3' });
  });
  it('are renewed when they are turned down before their time', async () => {
    await join();
    there.live.access.clear();
    expect((await meetings(desk, 'u')).meetings).toHaveLength(2);
  });
  it('have to be asked for again once the connection was ended there', async () => {
    await join();
    there.live.access.clear();
    there.live.refresh.clear();
    expect(await trouble(meetings(desk, 'u'))).toBe('not-connected');
    expect(store.rows.get('u')).toMatchObject({ access_token: null, refresh_token: null });
    // The app stays registered.
    expect((await join()).ok).toBe(true);
    expect(there.seen.filter((x) => x === 'register')).toHaveLength(1);
  });
  it('stay when Wispr Flow is only busy', async () => {
    await join();
    clock += 3_600_000;
    there.state.limited = true;
    expect(await trouble(meetings(desk, 'u'))).toBe('busy');
    expect(store.rows.get('u')!.refresh_token).toBe('r2');
  });
});
