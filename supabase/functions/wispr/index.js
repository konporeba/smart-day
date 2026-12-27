// server/wispr.ts
import postgres from "npm:postgres@3";

// server/notetaker.ts
var SERVER = "https://api.wisprflow.ai/connect/mcp";
var SIGN_IN = "https://mcp-auth.wisprflow.com";
var SCOPE = "openid offline_access";
var PROTOCOL = "2025-06-18";
var FOR_SIGN_IN = 15 * 6e4;
var DAYS = 30;
var NoNotes = class extends Error {
  constructor(trouble, why) {
    super(why ?? trouble);
    this.trouble = trouble;
    this.why = why;
  }
  trouble;
  why;
};
var b64 = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
var secret = () => b64(crypto.getRandomValues(new Uint8Array(32)));
var hash = async (text2) => b64(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text2))));
var troubleOf = (status) => status === 429 ? "busy" : "failed";
async function post(desk, path, body, form = true) {
  return desk.fetch(`${SIGN_IN}${path}`, {
    method: "POST",
    headers: {
      "content-type": form ? "application/x-www-form-urlencoded" : "application/json",
      accept: "application/json"
    },
    body: form ? new URLSearchParams(body) : JSON.stringify(body),
    signal: desk.signal
  });
}
async function begin(desk, user, { redirect, back }) {
  let client = (await desk.store.read(user))?.client_id;
  if (!client) {
    const answer = await post(
      desk,
      "/oauth2/register",
      {
        ...{ client_name: "SmartDay", redirect_uris: [redirect], response_types: ["code"] },
        ...{ grant_types: ["authorization_code", "refresh_token"], token_endpoint_auth_method: "none" }
      },
      false
    );
    if (!answer.ok) throw new NoNotes(troubleOf(answer.status));
    client = (await answer.json()).client_id;
    if (!client) throw new NoNotes("failed");
  }
  const [state, verifier] = [secret(), secret()];
  await desk.store.save(user, {
    ...{ client_id: client, state: await hash(state), verifier, back, asked_at: new Date(desk.now()) }
  });
  const q = new URLSearchParams({
    ...{ response_type: "code", client_id: client, redirect_uri: redirect, scope: SCOPE, state },
    ...{ code_challenge: await hash(verifier), code_challenge_method: "S256", resource: SERVER }
  });
  return `${SIGN_IN}/oauth2/authorize?${q}`;
}
var keeping = (k, now) => ({
  access_token: k.access_token,
  // Some answers leave out a refresh token that stays the same.
  ...k.refresh_token && { refresh_token: k.refresh_token },
  expires_at: new Date(now + (Number(k.expires_in) || 300) * 1e3)
});
async function finish(desk, answer, redirect) {
  const state = answer.get("state");
  const begun = state && await desk.store.take(await hash(state));
  if (!begun) return { back: null, ok: false };
  const { user, link } = begun;
  const over = !link.asked_at || desk.now() - link.asked_at.getTime() > FOR_SIGN_IN;
  const code = answer.get("code");
  const iss = answer.get("iss");
  const no2 = { back: link.back, ok: false };
  if (over || !code || !link.verifier || iss && iss !== SIGN_IN) return no2;
  const got = await post(desk, "/oauth2/token", {
    ...{ grant_type: "authorization_code", code, redirect_uri: redirect, resource: SERVER },
    ...{ client_id: link.client_id, code_verifier: link.verifier }
  });
  const keys = got.ok ? await got.json() : {};
  if (!keys.access_token) return no2;
  await desk.store.save(user, keeping(keys, desk.now()));
  return { back: link.back, ok: true };
}
async function leave(desk, user) {
  const link = await desk.store.read(user);
  if (!link) return;
  const token = link.refresh_token ?? link.access_token;
  if (token) await post(desk, "/oauth2/revoke", { token, client_id: link.client_id }).catch(() => null);
  await desk.store.remove(user);
}
var wait = (ms) => new Promise((done) => setTimeout(done, ms));
async function keyFor(desk, user, not) {
  for (let tries = 0; tries < 12; tries += 1) {
    const link = await desk.store.read(user);
    const { access_token: key, refresh_token, expires_at } = link ?? {};
    if (key && key !== not && expires_at && expires_at.getTime() > desk.now() + 6e4) return key;
    if (!link || !refresh_token) throw new NoNotes("not-connected");
    if (!await desk.store.claim(user)) {
      await wait(400);
      continue;
    }
    const got = await post(desk, "/oauth2/token", {
      ...{ grant_type: "refresh_token", refresh_token, client_id: link.client_id, resource: SERVER }
    });
    if (got.ok) {
      const keys = await got.json();
      if (!keys.access_token) throw new NoNotes("failed");
      await desk.store.save(user, keeping(keys, desk.now()));
      return keys.access_token;
    }
    if (got.status !== 400 && got.status !== 401) throw new NoNotes(troubleOf(got.status));
    await desk.store.save(user, { access_token: null, refresh_token: null, expires_at: null });
    throw new NoNotes("not-connected");
  }
  throw new NoNotes("busy");
}
async function answerIn(r, id) {
  const body = await r.text();
  if (!r.headers.get("content-type")?.includes("text/event-stream")) return JSON.parse(body);
  for (const event of body.split(/\r?\n\r?\n/)) {
    const data = event.split(/\r?\n/).flatMap((l) => l.startsWith("data:") ? l.slice(5).trimStart() : []).join("\n");
    if (!data) continue;
    const said = JSON.parse(data);
    if (said.id === id) return said;
  }
  return null;
}
var Outdated = class extends Error {
};
async function visit(desk, key, tool, input) {
  let session = null;
  let version = null;
  const send = async (message, id) => {
    const r = await desk.fetch(SERVER, {
      method: "POST",
      headers: {
        ...{ authorization: `Bearer ${key}`, "content-type": "application/json" },
        accept: "application/json, text/event-stream",
        ...session && { "mcp-session-id": session },
        ...version && { "mcp-protocol-version": version }
      },
      body: JSON.stringify({ jsonrpc: "2.0", ...id && { id }, ...message }),
      signal: desk.signal
    });
    if (r.status === 401) throw new Outdated();
    if (!r.ok) throw new NoNotes(troubleOf(r.status));
    session = r.headers.get("mcp-session-id") ?? session;
    if (!id) {
      await r.body?.cancel();
      return {};
    }
    const said = await answerIn(r, id);
    if (!said?.result) throw new NoNotes("refused", said?.error?.message?.slice(0, 200));
    return said.result;
  };
  const hello = await send(
    {
      method: "initialize",
      params: { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "SmartDay", version: "1" } }
    },
    1
  );
  version = typeof hello.protocolVersion === "string" ? hello.protocolVersion : PROTOCOL;
  await send({ method: "notifications/initialized" });
  const result = await send({ method: "tools/call", params: { name: tool, arguments: input } }, 2);
  const text2 = (Array.isArray(result.content) ? result.content : []).map((c) => typeof c?.text === "string" ? c.text : "").join("\n");
  if (result.isError) throw new NoNotes("refused", text2.trim().slice(0, 200) || void 0);
  return { data: result.structuredContent ?? jsonIn(text2), hello };
}
function jsonIn(text2) {
  try {
    return JSON.parse(text2.slice(text2.indexOf("{"), text2.lastIndexOf("}") + 1));
  } catch {
    throw new NoNotes("failed");
  }
}
async function call(desk, user, tool, input) {
  const key = await keyFor(desk, user);
  try {
    return await visit(desk, key, tool, input);
  } catch (e) {
    if (!(e instanceof Outdated)) throw e;
  }
  try {
    return await visit(desk, await keyFor(desk, user, key), tool, input);
  } catch (e) {
    throw e instanceof Outdated ? new NoNotes("not-connected") : e;
  }
}
var text = (x) => typeof x === "string" ? x : "";
var LINK = /^https:\/\/notes\.wisprflow\.ai\//;
function meetingIn(x) {
  const [id, start, link] = [text(x?.id), text(x?.start), text(x?.share_link)];
  if (!id || Number.isNaN(Date.parse(start))) return null;
  return {
    ...{ id, title: text(x.title).trim().slice(0, 300) || "Meeting", start: new Date(start).toISOString() },
    ...{ link: LINK.test(link) ? link : null, ready: x.finalized !== false }
  };
}
async function meetings(desk, user) {
  const since = new Date(desk.now() - DAYS * 864e5).toISOString();
  const { data, hello } = await call(desk, user, "search_meetings", { sort: "start", since, limit: 50 });
  const rows = Array.isArray(data.meetings) ? data.meetings : [];
  return {
    meetings: rows.flatMap((x) => meetingIn(x) ?? []),
    // The server tells every app whose notes these are, so that "I" is understood.
    me: /authenticated user is "([^"\n]{1,80})"/i.exec(text(hello.instructions))?.[1]?.trim() || null
  };
}
async function notes(desk, user, id) {
  const { data } = await call(desk, user, "get_meeting", { meeting_id: id });
  const m = meetingIn(data);
  if (!m) throw new NoNotes("failed");
  const own = text(data.content).trim();
  return { ...m, notes: [text(data.summary).trim(), own].filter(Boolean).join("\n\n") };
}

// server/wispr.ts
var sql = postgres(Deno.env.get("SUPABASE_DB_URL"), { prepare: false, max: 2, idle_timeout: 20 });
var HOME = Deno.env.get("SUPABASE_URL");
var REDIRECT = `${HOME}/functions/v1/wispr`;
var PATIENCE = 4e4;
var OWN = /^(https:\/\/([\w-]+-)?smartday\.konporeba\.workers\.dev|http:\/\/localhost:\d+)\/[\w/-]*$/;
var headers = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
  "content-type": "application/json"
};
var reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });
var no = (trouble, status, why) => reply({ trouble, why }, status);
var store = {
  read: async (user) => (await sql`select * from private.wispr where user_id = ${user}`)[0] ?? null,
  save: async (user, patch) => {
    const row = { ...patch, ..."access_token" in patch && { renewing_at: null } };
    if (patch.client_id)
      await sql`insert into private.wispr ${sql({ user_id: user, ...row })}
                on conflict (user_id) do update set ${sql(row)}`;
    else await sql`update private.wispr set ${sql(row)} where user_id = ${user}`;
  },
  remove: async (user) => void await sql`delete from private.wispr where user_id = ${user}`,
  take: async (state) => {
    const [row] = await sql`
      with old as (select * from private.wispr where state = ${state} for update)
      update private.wispr w set state = null, verifier = null from old where w.user_id = old.user_id returning old.*`;
    return row ? { user: row.user_id, link: row } : null;
  },
  claim: async (user) => (await sql`update private.wispr set renewing_at = now()
                where user_id = ${user} and (renewing_at is null or renewing_at < now() - interval '20 seconds')
                returning user_id`).length > 0
};
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  const desk = { store, fetch, now: Date.now, signal: AbortSignal.timeout(PATIENCE) };
  if (req.method === "GET") {
    const { back, ok } = await finish(desk, new URL(req.url).searchParams, REDIRECT).catch((e) => {
      console.error("sign-in failed", e instanceof Error ? e.message : e);
      return { back: null, ok: false };
    });
    if (!back) return new Response("This sign-in is over. Go back to SmartDay and connect again.");
    return new Response(null, { status: 302, headers: { location: `${back}?wispr=${ok ? "yes" : "no"}` } });
  }
  if (req.method !== "POST") return no("failed", 405);
  const who = await fetch(`${HOME}/auth/v1/user`, {
    headers: {
      authorization: req.headers.get("authorization") ?? "",
      apikey: req.headers.get("apikey") ?? ""
    }
  });
  if (!who.ok) return no("signed-out", 401);
  const { id: user } = await who.json();
  const wish = await req.json().catch(() => null);
  try {
    if (wish?.do === "connect" && OWN.test(String(wish.back)))
      return reply({ url: await begin(desk, user, { redirect: REDIRECT, back: wish.back }) });
    if (wish?.do === "disconnect") {
      await leave(desk, user);
      return reply({});
    }
    if (wish?.do === "meetings") return reply(await meetings(desk, user));
    if (wish?.do === "notes" && typeof wish.id === "string") return reply(await notes(desk, user, wish.id));
    return no("failed", 400);
  } catch (e) {
    if (e instanceof NoNotes) return no(e.trouble, 502, e.why);
    if (e instanceof Error && e.name === "TimeoutError") return no("slow", 504);
    console.error("failed", e instanceof Error ? e.message : e);
    return no("failed", 500);
  }
});
