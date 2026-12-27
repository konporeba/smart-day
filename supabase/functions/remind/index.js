// server/remind.ts
import postgres from "npm:postgres@3";

// src/lib/dates.ts
var DAY = 864e5;
var fromDay = (day) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
};
var addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
var daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
var weekday = (day) => ((/* @__PURE__ */ new Date(`${day}T00:00:00Z`)).getUTCDay() + 6) % 7;
var startOfWeek = (day, weekStart = 0) => addDays(day, -((weekday(day) - weekStart + 7) % 7));
var isoWeek = (day) => {
  const thursday = addDays(day, 3 - weekday(day));
  return 1 + Math.floor(daysBetween(`${thursday.slice(0, 4)}-01-01`, thursday) / 7);
};

// server/rrule.ts
import pkg from "npm:rrule@2.8.1";
var RRule = pkg.RRule;

// src/lib/recurrence.ts
var CODES = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
function ruleParts(rule) {
  const parts2 = {};
  for (const bit of rule.replace(/^(RRULE|ERULE):/i, "").split(";")) {
    const [k, v] = bit.split("=");
    if (k && v) parts2[k.toUpperCase()] = v.toUpperCase();
  }
  return parts2;
}
function habitDue(rule, start, day) {
  if (start && day < start) return false;
  const p = ruleParts(rule);
  if (p.TT_TIMES) return true;
  const every = Number(p.INTERVAL ?? 1);
  if (p.FREQ === "WEEKLY") {
    const onDay = !p.BYDAY || p.BYDAY.split(",").includes(CODES[weekday(day)]);
    return onDay && (every === 1 || !start || daysBetween(startOfWeek(start), startOfWeek(day)) / 7 % every === 0);
  }
  return every === 1 || !start || daysBetween(start, day) % every === 0;
}
function reminderMinutes(trigger) {
  const m = /^(?:TRIGGER(?:;RELATED=(?:START|END))?:|SNOOZE:)?(-)?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(
    trigger.trim()
  );
  if (!m) return null;
  const n = (i) => Number(m[i] ?? 0);
  const total = n(2) * 10080 + n(3) * 1440 + n(4) * 60 + n(5) + n(6) / 60;
  return m[1] ? -total || 0 : total;
}

// src/lib/views.ts
var fold = (s) => s.toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/\p{M}/gu, "");
var text = new Intl.Collator("pl", { numeric: true, sensitivity: "base" });

// src/lib/waiting.ts
var personOf = (t) => t.waiting_for?.trim() ?? "";
var isWaiting = (t) => !!personOf(t);

// src/lib/planner.ts
var DEFAULT_RULES = {
  workDays: [0, 1, 2, 3, 4],
  work: [480, 1020],
  lunch: [750, 780],
  sport: [360, 480],
  evening: [1020, 1320],
  weekend: [480, 1320],
  focus: 60,
  guess: true,
  areas: {},
  seen: false
};
function guessArea(name) {
  const n = fold(name);
  if (/meeting|spotkan/.test(n)) return "meeting";
  if (/\bwork\b|\bpraca\b|office|studio|\bjob\b|\bfirma\b/.test(n)) return "work";
  if (/sport|\bgym\b|fitness|workout|trening/.test(n)) return "workout";
  return "private";
}
var SPORT = /\b(gym|swim(ming)?|workout|jogging|yoga|silownia|basen|plywanie|bieganie|trening|joga)\b|[🏊🏋🏃🚴🧘]/u;
var areaBy = (rules, lists) => (t) => {
  const list = lists.get(t.list_id ?? "");
  const area = rules.areas[list ? t.list_id : "inbox"] ?? guessArea(list?.name ?? "");
  return area === "private" && SPORT.test(fold(t.title)) ? "workout" : area;
};
var once = (name) => {
  const kept = /* @__PURE__ */ new Map();
  return (day) => {
    if (!kept.has(day)) kept.set(day, name(day));
    return kept.get(day);
  };
};
var short = once(
  (day) => fromDay(day).toLocaleDateString("en-GB", { weekday: "short", day: "numeric" })
);
var long = once((day) => fromDay(day).toLocaleDateString("en-GB", { weekday: "long" }));
var dayOfWeek = once(weekday);

// src/lib/focus.ts
var MIN = 6e4;
var LONGEST = 12 * 60 * MIN;
var endsAt = (r) => r.waiting || r.pausedAt !== null ? null : r.start + r.pausedMs + (r.mode === "pomo" ? r.minutes * MIN : LONGEST);

// src/lib/reminders.ts
var formats = /* @__PURE__ */ new Map();
function parts(ms, zone) {
  let f = formats.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
    formats.set(zone, f);
  }
  return Object.fromEntries(f.formatToParts(ms).map((p) => [p.type, p.value]));
}
var dayIn = (ms, zone) => {
  const p = parts(ms, zone);
  return `${p.year}-${p.month}-${p.day}`;
};
var clockIn = (ms, zone) => {
  const p = parts(ms, zone);
  return `${p.hour}:${p.minute}`;
};
var offset = (ms, zone) => {
  const p = parts(ms, zone);
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1e3) * 1e3;
};
function instant(day, minutes, zone) {
  const wall = Date.parse(`${day}T00:00:00Z`) + minutes * 6e4;
  const first = wall - offset(wall, zone);
  return wall - offset(first, zone);
}
var safeZone = (zone) => {
  try {
    if (typeof zone === "string" && zone) {
      new Intl.DateTimeFormat("en", { timeZone: zone });
      return zone;
    }
  } catch {
  }
  return "UTC";
};
function reminderAt(t, trigger, zone) {
  const m = reminderMinutes(trigger);
  if (m === null || !t.start_at) return null;
  const day = t.start_at.slice(0, 10);
  if (t.all_day) return instant(day, m, zone);
  if (t.floating)
    return instant(day, Number(t.start_at.slice(11, 13)) * 60 + Number(t.start_at.slice(14, 16)), zone) + m * 6e4;
  return Date.parse(t.start_at) + m * 6e4;
}
var toMinutes = (clock) => {
  const [h, m] = clock.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
function due(w, from, to) {
  const out = [];
  const hit = (at) => at !== null && at > from && at <= to;
  const today = dayIn(to, w.zone);
  const about = [addDays(today, -1), today, addDays(today, 1)];
  for (const t of w.tasks) {
    if (t.status !== 0) continue;
    for (const r of new Set(t.reminders)) {
      const at = reminderAt(t, r, w.zone);
      if (!hit(at)) continue;
      const day = t.all_day || t.floating ? t.start_at.slice(0, 10) : dayIn(Date.parse(t.start_at), w.zone);
      const n = daysBetween(dayIn(at, w.zone), day);
      const word = n === 0 ? "Today" : n === 1 ? "Tomorrow" : n === -1 ? "Yesterday" : n > 0 ? `In ${n} days` : `${-n} days ago`;
      const clock = t.all_day ? "" : ` at ${t.floating ? t.start_at.slice(11, 16) : clockIn(Date.parse(t.start_at), w.zone)}`;
      out.push({
        at,
        title: t.title || "Untitled",
        body: `${isWaiting(t) ? `Waiting for ${personOf(t)}. ` : ""}${word}${clock}`,
        tag: `task-${t.id}`,
        url: `/tasks/today?task=${t.id}`,
        taskId: t.id
      });
    }
  }
  if (w.habitNudges)
    for (const h of w.habits)
      for (const day of about)
        for (const clock of h.reminders) {
          const at = instant(day, toMinutes(clock), w.zone);
          if (!hit(at) || !habitDue(h.repeat_rule, h.start_date, day)) continue;
          const mine = w.checkins.filter((c) => c.habit_id === h.id);
          if (mine.some((c) => c.day === day && c.status !== 0)) continue;
          const times2 = Number(ruleParts(h.repeat_rule).TT_TIMES ?? 0);
          if (times2 && mine.filter(
            (c) => c.status === 2 && Math.abs(daysBetween(c.day, day)) < 7 && isoWeek(c.day) === isoWeek(day)
          ).length >= times2)
            continue;
          out.push({
            at,
            title: h.name,
            body: h.quote || "Time for your habit",
            tag: `habit-${h.id}-${day}`,
            url: "/habits"
          });
        }
  const dayOf = (t, iso) => t.all_day || t.floating ? iso.slice(0, 10) : dayIn(Date.parse(iso), w.zone);
  const open = w.tasks.filter((t) => t.status === 0 && t.kind !== "note" && t.start_at && t.due_at);
  if (w.daily)
    for (const day of about) {
      const at = instant(day, toMinutes(w.daily), w.zone);
      if (!hit(at)) continue;
      const now = open.filter((t) => dayOf(t, t.start_at) <= day && dayOf(t, t.due_at) >= day).sort((a, b) => b.priority - a.priority);
      const late = open.filter((t) => dayOf(t, t.due_at) < day).length;
      out.push({
        at,
        title: now.length ? `${now.length} task${now.length === 1 ? "" : "s"} for today` : "Nothing planned for today",
        body: [
          now.slice(0, 3).map((t) => t.title).join(", "),
          late ? `${late} overdue` : ""
        ].filter(Boolean).join(". "),
        tag: `daily-${day}`,
        url: "/tasks/today"
      });
    }
  if (w.evening)
    for (const day of about) {
      const at = instant(day, toMinutes(w.evening), w.zone);
      if (!hit(at)) continue;
      const next = addDays(day, 1);
      const mine = open.filter((t) => !t.repeat_rule && !isWaiting(t) && w.areaOf(t) !== "meeting");
      const left = mine.filter((t) => {
        if (dayOf(t, t.due_at) > day) return false;
        const clock = t.due_at.slice(11, 16);
        const end = t.floating ? instant(t.due_at.slice(0, 10), toMinutes(clock), w.zone) : Date.parse(t.due_at);
        return t.all_day || end <= at;
      }).length;
      const loose = mine.filter(
        (t) => t.all_day && dayOf(t, t.start_at) === next && dayOf(t, t.due_at) === next
      ).length;
      if (!left && !loose) continue;
      const count = (n) => `${n} task${n === 1 ? "" : "s"}`;
      out.push({
        at,
        title: "Plan tomorrow",
        body: [left && `${count(left)} still open`, loose && `${count(loose)} for tomorrow without a time`].filter(Boolean).join(", "),
        tag: `evening-${day}`,
        url: "/plan"
      });
    }
  if (w.run?.mode === "pomo") {
    const at = endsAt(w.run);
    if (hit(at))
      out.push({
        at,
        title: w.run.phase === "work" ? "Focus finished. Time for a break." : "Break over. Ready for the next one?",
        body: w.run.title,
        tag: `focus-${at}`,
        url: "/focus"
      });
  }
  return out.sort((a, b) => a.at - b.at).map(({ at, ...n }) => {
    void at;
    return n;
  });
}

// server/push.ts
var text2 = (s) => new TextEncoder().encode(s);
var b64 = (b) => btoa(String.fromCharCode(...b)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
var unb64 = (s) => Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
var join = (...parts2) => {
  const out = new Uint8Array(parts2.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts2) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
var CURVE = { name: "ECDH", namedCurve: "P-256" };
async function makeKeys() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify"
  ]);
  return {
    publicKey: b64(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))),
    privateKey: await crypto.subtle.exportKey("jwk", pair.privateKey)
  };
}
async function hkdf(salt, secret, info, length) {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(
    await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8)
  );
}
async function encrypt(message, d) {
  const theirs = unb64(d.p256dh);
  const mine = await crypto.subtle.generateKey(CURVE, true, ["deriveBits"]);
  const minePublic = new Uint8Array(await crypto.subtle.exportKey("raw", mine.publicKey));
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: await crypto.subtle.importKey("raw", theirs, CURVE, false, []) },
      mine.privateKey,
      256
    )
  );
  const secret = await hkdf(unb64(d.auth), shared, join(text2("WebPush: info\0"), theirs, minePublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    "raw",
    await hkdf(salt, secret, text2("Content-Encoding: aes128gcm\0"), 16),
    "AES-GCM",
    false,
    ["encrypt"]
  );
  const iv = await hkdf(salt, secret, text2("Content-Encoding: nonce\0"), 12);
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, join(text2(message), new Uint8Array([2])))
  );
  return join(salt, new Uint8Array([0, 0, 16, 0, minePublic.length]), minePublic, sealed);
}
async function authorization(endpoint, keys2, contact, now = Date.now()) {
  const key = await crypto.subtle.importKey(
    "jwk",
    keys2.privateKey,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );
  const part = (o) => b64(text2(JSON.stringify(o)));
  const body = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1e3) + 12 * 3600, sub: contact })}`;
  const sign = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, text2(body)));
  return `vapid t=${body}.${b64(sign)}, k=${keys2.publicKey}`;
}
async function send(message, d, keys2, contact) {
  const res = await fetch(d.endpoint, {
    method: "POST",
    body: await encrypt(JSON.stringify(message), d),
    signal: AbortSignal.timeout(1e4),
    headers: {
      authorization: await authorization(d.endpoint, keys2, contact),
      "content-encoding": "aes128gcm",
      "content-type": "application/octet-stream",
      ttl: "3600",
      urgency: "high"
    }
  });
  await res.body?.cancel();
  return res.status;
}

// server/remind.ts
var sql = postgres(Deno.env.get("SUPABASE_DB_URL"), { prepare: false, max: 2, idle_timeout: 20 });
var HOME = Deno.env.get("SUPABASE_URL");
var LATEST = 60 * 6e4;
var headers = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
  "content-type": "application/json"
};
var reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });
async function keys() {
  const read = async () => (await sql`select public_key, private_key from private.push_state`)[0];
  let row = await read();
  if (!row.public_key) {
    const k = await makeKeys();
    await sql`update private.push_state set public_key = ${k.publicKey}, private_key = ${JSON.stringify(k.privateKey)} where public_key is null`;
    row = await read();
  }
  return {
    publicKey: row.public_key,
    privateKey: JSON.parse(row.private_key)
  };
}
var plain = (rows) => [...rows].map(
  (r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v]))
);
async function watched(user) {
  const [prefs, tasks, habits, checkins, lists] = await Promise.all([
    sql`select data from public.preferences where user_id = ${user}`,
    sql`select t.id, t.title, t.start_at, t.due_at, t.all_day, t.floating, t.reminders, t.status, t.kind, t.priority, t.repeat_rule, t.list_id, t.waiting_for from public.tasks t left join public.lists l on l.id = t.list_id
        where t.user_id = ${user} and t.status = 0 and t.deleted_at is null and t.start_at is not null and l.archived_at is null`,
    sql`select id, name, quote, reminders, repeat_rule, start_date::text from public.habits where user_id = ${user} and deleted_at is null and archived_at is null and cardinality(reminders) > 0`,
    sql`select habit_id, day::text, status from public.habit_checkins where user_id = ${user} and deleted_at is null and day > current_date - 10`,
    sql`select id, name from public.lists where user_id = ${user} and deleted_at is null`
  ]);
  const p = prefs[0]?.data ?? {};
  return {
    tasks: plain(tasks),
    habits: plain(habits),
    checkins: plain(checkins),
    run: p.run ?? null,
    daily: p.daily ?? null,
    evening: p.features?.plan === false ? null : p.evening ?? null,
    areaOf: areaBy(
      { ...DEFAULT_RULES, ...p.plan },
      new Map(lists.map((l) => [l.id, { name: l.name }]))
    ),
    habitNudges: p.habitNudges !== false,
    zone: safeZone(p.timeZone)
  };
}
async function push(user, messages) {
  const devices = await sql`select id, endpoint, p256dh, auth from public.push_devices where user_id = ${user}`;
  const k = await keys();
  let sent = 0;
  await Promise.all(
    devices.flatMap(
      (d) => messages.map(async (m) => {
        try {
          const status = await send(m, d, k, HOME);
          if (status === 404 || status === 410) await sql`delete from public.push_devices where id = ${d.id}`;
          else if (status < 300) sent += 1;
          else console.error("push refused", status);
        } catch (e) {
          console.error("push failed", e instanceof Error ? e.message : e);
        }
      })
    )
  );
  return sent;
}
var same = (a, b) => {
  let d = a.length ^ b.length;
  for (let i = 0; i < a.length; i += 1) d |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0);
  return d === 0;
};
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method === "GET") return reply({ key: (await keys()).publicKey });
  const tick = req.headers.get("x-tick");
  if (tick) {
    const [state] = await sql`select tick_secret from private.push_state`;
    if (!same(tick, state.tick_secret)) return reply({ error: "no" }, 401);
    const [span] = await sql`with old as (select last_run from private.push_state for update) update private.push_state s set last_run = now() from old returning old.last_run as a, s.last_run as b`;
    const to = span.b.getTime();
    const last = span.a.getTime();
    const from = to - last > LATEST ? to - 6e4 : last;
    let sent = 0;
    for (const { user_id } of await sql`select distinct user_id from public.push_devices`) {
      const list = due(await watched(user_id), from, to);
      if (list.length) sent += await push(user_id, list);
    }
    return reply({ sent });
  }
  const who = await fetch(`${HOME}/auth/v1/user`, {
    headers: {
      authorization: req.headers.get("authorization") ?? "",
      apikey: req.headers.get("apikey") ?? ""
    }
  });
  if (!who.ok) return reply({ error: "Sign in first." }, 401);
  const { id } = await who.json();
  return reply({
    sent: await push(id, [
      {
        title: "SmartDay reminders work",
        body: "You will see your tasks here.",
        tag: "test",
        url: "/tasks/today"
      }
    ])
  });
});
