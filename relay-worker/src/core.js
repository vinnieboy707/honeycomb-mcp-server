// PURPOSE: Honeycomb relay core entry: page, routes, and the default Worker export.
// Honeycomb relay core entry: page, routes, and the default Worker export.
// Shared helpers live in core-base.js, keeper checks in core-keeper.js, and the
// candle pipeline in core-candles.js. Behavior is unchanged from the one-file core.

import {
  AI_MODEL,
  AI_MODEL_QWEN,
  AI_MODEL_SCOUT,
  BEAT_KEY,
  CANDLE_CRON,
  CANDLE_PREFIX,
  DAILY_CRON,
  DAY_KEY_PREFIX,
  EMBED_MODEL,
  LEVELS,
  LOOP_FAIL_PREFIX,
  LOOP_KINDS,
  LOOP_SEVERITY,
  MAX_EMBED_CHARS,
  MAX_EMBED_TEXTS,
  MAX_LIST,
  MAX_PROMPT,
  PROJECT_DEFAULT,
  PROJECT_PATTERN,
  WATCH_CRON,
  addNote,
  allNotes,
  askAI,
  buildReport,
  deviceOf,
  hideToken,
  json,
  listKeys,
  loopRow,
  loopTarget,
  raiseAlert,
  readBody,
  sendReport,
  toLoop,
  tokenOk,
} from "./core-base.js";

import {
  keeperCheck,
  watchdog,
} from "./core-keeper.js";

import {
  candleRun,
} from "./core-candles.js";

import { page } from "./core-page.js";
import { reportError } from "./report.js";
/* ----------------------------------------------------------------- page */



// Every route, in one place. fetch() below holds it, so one guard covers them all.
async function route(req, env, ctx) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (path === "/health") return json({ ok: true });

    if (path === "/" && req.method === "GET") {
      if (await tokenOk(req, env, true) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      return new Response(page(url.searchParams.get("token")), {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
      });
    }

    if (path === "/note" && req.method === "POST") {
      if (await tokenOk(req, env, false) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      const body = await readBody(req, env);
      if (!body) return json({ ok: false, error: "body must be JSON" }, 400);
      const project = body.project == null ? PROJECT_DEFAULT : body.project;
      if (typeof project !== "string" || !PROJECT_PATTERN.test(project)) {
        return json({ ok: false, error: "project must be 2 to 32 of a-z, 0-9 and _, starting with a letter" }, 400);
      }
      const key = body.key == null ? "" : body.key;
      if (typeof key !== "string" || (key.length > 0 && !/^[\x21-\x7e]{1,128}$/.test(key))) {
        return json({ ok: false, error: "key must be 1 to 128 visible characters" }, 400);
      }
      const r = await addNote(env, body.from, body.text, undefined, deviceOf(req), project);
      if (r.error) return json(r, 400);
      // Only the owner's own note is an owner_note. A note from buffy is not copied.
      const row = r.from === "chenzo"
        ? loopRow(LOOP_KINDS.note, "info", r.text, key || "note:" + r.id, {
            message_id: r.id, from: r.from, device: r.device, about_project: r.project, text: r.text,
          })
        : null;
      r.loop = toLoop(env, ctx, row);
      return json(r);
    }

    if (path === "/reply" && req.method === "POST") {
      if (await tokenOk(req, env, false) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      const body = await readBody(req, env);
      if (!body) return json({ ok: false, error: "body must be JSON" }, 400);
      const r = await addNote(env, "buffy", body.text, undefined, deviceOf(req));
      if (r.error) return json(r, 400);
      r.loop = toLoop(env, ctx, loopRow(LOOP_KINDS.reply, "info", r.text, "reply:" + r.id, {
        message_id: r.id, from: r.from, device: r.device, about_project: r.project, text: r.text,
      }));
      return json(r);
    }

    // The short alert channel: a red message, with optional one-hour dedup by key.
    if (path === "/alert" && req.method === "POST") {
      if (await tokenOk(req, env, false) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      const body = await readBody(req, env);
      if (!body) return json({ ok: false, error: "body must be JSON" }, 400);
      const text = String(body.text == null ? "" : body.text).trim();
      if (!text) return json({ ok: false, error: "text is empty" }, 400);
      const level = LEVELS.indexOf(body.level) >= 0 ? body.level : "alert";
      const key = typeof body.key === "string" ? body.key : "";
      const r = await raiseAlert(env, text, level, key, deviceOf(req));
      if (r.deduped) {
        return json(Object.assign({ ok: true, deduped: true }, r.warnings && r.warnings.length ? { partial: true, warnings: r.warnings } : {}));
      }
      if (r.error) return json({ ok: false, error: r.error }, 400);
      const loop = toLoop(env, ctx, loopRow(LOOP_KINDS.alert, LOOP_SEVERITY[r.note.level] || "error", r.note.text, "alert:" + r.note.id, {
        message_id: r.note.id, level: r.note.level, device: r.note.device, pushed: r.pushed, text: r.note.text,
      }));
      return json(
        Object.assign(
          { ok: true, deduped: false, id: r.note.id, ts: r.note.ts, level: r.note.level, text: r.note.text, device: r.note.device, pushed: r.pushed, loop: loop },
          r.warnings && r.warnings.length ? { partial: true, warnings: r.warnings } : {}
        )
      );
    }

    // The keeper says it is alive. The 5 minute cron checks this.
    if (path === "/heartbeat" && req.method === "POST") {
      if (await tokenOk(req, env, false) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      const body = await readBody(req, env);
      const note = body && typeof body.note === "string" ? body.note.trim().slice(0, 200) : "";
      const ts = Date.now();
      const device = deviceOf(req);
      await env.RELAY.put(BEAT_KEY, JSON.stringify({ ts: ts, note: note, device: device }), { expirationTtl: 604800 });
      const loop = toLoop(env, ctx, loopRow(LOOP_KINDS.heartbeat, "info", note || "heartbeat from " + device, "beat:" + device + ":" + ts, {
        device: device, note: note, ts: ts,
      }));
      return json({ ok: true, ts: ts, note: note, device: device, loop: loop });
    }

    if (path === "/notes" && req.method === "GET") {
      if (await tokenOk(req, env, true) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      const sinceRaw = url.searchParams.get("since");
      const since = sinceRaw === null || sinceRaw === "" ? 0 : Number(sinceRaw);
      if (!Number.isFinite(since) || since < 0) return json({ ok: false, error: "since must be a number" }, 400);
      const found = await allNotes(env);
      const list = found.notes.filter(function (m) { return m.ts > since; });
      return json(
        Object.assign(
          {
            ok: true,
            messages: list,
            notes: list, // same list under the name older clients read
            next: list.length ? list[list.length - 1].ts : since,
          },
          found.warnings.length ? { partial: true, skipped: found.warnings.length, warnings: found.warnings } : {}
        )
      );
    }

    if (path === "/latest" && req.method === "GET") {
      if (await tokenOk(req, env, true) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      const found = await allNotes(env);
      const all = found.notes;
      const list = all.slice(Math.max(0, all.length - MAX_LIST));
      return json(
        Object.assign(
          { ok: true, messages: list, notes: list },
          found.warnings.length ? { partial: true, skipped: found.warnings.length, warnings: found.warnings } : {}
        )
      );
    }

    // The small ledger: one record per day, newest first.
    if (path === "/stats" && req.method === "GET") {
      if (await tokenOk(req, env, true) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      const wantRaw = url.searchParams.get("days");
      const want = wantRaw === null || wantRaw === "" ? 7 : Number(wantRaw);
      if (!Number.isFinite(want) || want < 1 || want > 30) return json({ ok: false, error: "days must be 1 to 30" }, 400);
      const names = (await listKeys(env, DAY_KEY_PREFIX)).sort().slice(-Math.floor(want));
      const records = [];
      const warnings = [];
      for (let i = names.length - 1; i >= 0; i = i - 1) {
        const raw = await env.RELAY.get(names[i]);
        if (raw === null || raw === undefined) continue;
        try {
          records.push(JSON.parse(raw));
        } catch (e) {
          await reportError(e, { env: env, route: "route", source: "src/core.js:193" });
          const why = "damaged day record skipped: " + names[i] + ": " + (e && e.message ? e.message : String(e));
          console.log(why);
          warnings.push(why);
        }
      }
      // The loop's failure counter for the same window, newest first. One key per day
      // with a failure; a day with none has no key.
      const failNames = (await listKeys(env, LOOP_FAIL_PREFIX)).sort().slice(-Math.floor(want));
      const failures = [];
      for (let i = failNames.length - 1; i >= 0; i = i - 1) {
        const raw = await env.RELAY.get(failNames[i]);
        if (raw === null || raw === undefined) continue;
        try {
          failures.push(JSON.parse(raw));
        } catch (e) {
          await reportError(e, { env: env, route: "route", source: "src/core.js:208" });
          const why = "damaged loop failure record skipped: " + failNames[i] + ": " + (e && e.message ? e.message : String(e));
          console.log(why);
          warnings.push(why);
        }
      }
      return json(
        Object.assign(
          { ok: true, days: records.length, records: records, loop: { on: loopTarget(env) !== "", failures: failures } },
          warnings.length ? { partial: true, skipped: warnings.length, warnings: warnings } : {}
        )
      );
    }

    // Send the report of the newest day record now. A send is an outward write, so the
    // token must be in the header. No KV write; no Idempotency-Key, so it always sends.
    if (path === "/report" && req.method === "POST") {
      if (await tokenOk(req, env, false) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      const names = (await listKeys(env, DAY_KEY_PREFIX)).sort();
      if (names.length === 0) return json({ ok: false, error: "no day record yet; the daily check writes one at 15:17 UTC" }, 404);
      const newestKey = names[names.length - 1];
      const raw = await env.RELAY.get(newestKey);
      let rec = null;
      if (raw === null || raw === undefined) {
        console.log("newest day record missing: " + newestKey);
      } else {
        try {
          rec = JSON.parse(raw);
        } catch (e) {
          await reportError(e, { env: env, route: "route", source: "src/core.js:236" });
          console.log("newest day record damaged: " + newestKey + ": " + (e && e.message ? e.message : String(e)));
          rec = null;
        }
      }
      if (!rec) return json({ ok: false, error: "the newest day record is empty or damaged" }, 500);
      const built = buildReport(rec, "");
      const mailed = await sendReport(env, built, "");
      if (mailed.sent === "off") return json({ ok: false, sent: "off", error: "report sender is off: set RESEND_API_KEY and REPORT_TO as Worker secrets" }, 503);
      if (mailed.sent !== "sent") return json({ ok: false, sent: mailed.sent, day: built.day, detail: mailed.detail }, 502);
      return json({ ok: true, sent: "sent", day: built.day });
    }

    // The hourly candles. A read of what the 7 minute cron wrote, no KV access needed.
    if (path === "/candles" && req.method === "GET") {
      if (await tokenOk(req, env, true) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      const pool = (url.searchParams.get("pool") || "").trim();
      const from = (url.searchParams.get("from") || "").trim();
      const to = (url.searchParams.get("to") || "").trim();
      const hourOk = function (s) {
        return /^\d{4}-\d{2}-\d{2}(T\d{2}(:\d{2}(:\d{2})?)?Z?)?$/.test(s);
      };
      if (from && !hourOk(from)) return json({ ok: false, error: "from must be an hour like 2026-12-12T07:00:00Z" }, 400);
      if (to && !hourOk(to)) return json({ ok: false, error: "to must be an hour like 2026-12-12T08:00:00Z" }, 400);
      const names = await listKeys(env, CANDLE_PREFIX);
      const rows = [];
      const warnings = [];
      for (let i = 0; i < names.length; i = i + 1) {
        const hour = names[i].slice(CANDLE_PREFIX.length, CANDLE_PREFIX.length + 20);
        if (from && hour < from) continue;
        if (to && hour > to) continue;
        const raw = await env.RELAY.get(names[i]);
        if (raw === null || raw === undefined) continue;
        let rec;
        try {
          rec = JSON.parse(raw);
        } catch (e) {
          await reportError(e, { env: env, route: "route", source: "src/core.js:272" });
          const why = "damaged candle row skipped: " + names[i] + ": " + (e && e.message ? e.message : String(e));
          console.log(why);
          warnings.push(why);
          continue;
        }
        if (pool) {
          const want = pool.toLowerCase();
          const hit = String(rec.pool || "").toLowerCase() === want || String(rec.poolAddress || "").toLowerCase() === want;
          if (!hit) continue;
        }
        rows.push(rec);
      }
      return json(
        Object.assign(
          { ok: true, count: rows.length, candles: rows },
          warnings.length ? { partial: true, skipped: warnings.length, warnings: warnings } : {}
        )
      );
    }

    if (path === "/ai/models" && req.method === "GET") {
      if (await tokenOk(req, env, true) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      return json({
        ok: true,
        default: AI_MODEL,
        models: [
          { id: AI_MODEL, note: "Default chat model. /ai uses this one when you send no model id." },
          { id: AI_MODEL_SCOUT, note: "Bigger Meta chat model. Slower, good for longer answers." },
          { id: AI_MODEL_QWEN, note: "Qwen chat model. Good at code and short technical answers." },
          { id: EMBED_MODEL, note: "Embedding model. /embed turns text into 768 numbers per text." },
        ],
      });
    }

    if (path === "/ai" && req.method === "POST") {
      if (await tokenOk(req, env, false) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      const body = await readBody(req, env);
      if (!body) return json({ ok: false, error: "body must be JSON" }, 400);
      const prompt = String(body.prompt == null ? "" : body.prompt).trim().slice(0, MAX_PROMPT);
      if (!prompt) return json({ ok: false, error: "prompt is empty" }, 400);
      const model = typeof body.model === "string" && body.model.trim() ? body.model.trim() : AI_MODEL;
      const system = typeof body.system === "string" ? body.system.trim() : "";
      if (!env.AI) return json({ ok: false, error: "The AI binding is missing. Check wrangler.toml." }, 502);
      try {
        const text = await askAI(env, model, system, prompt);
        return json({ ok: true, model: model, text: text });
      } catch (error) {
        await reportError(error, { env: env, route: "route", source: "src/core.js:319" });
        const why = hideToken(error && error.message ? error.message : error, env.RELAY_TOKEN);
        return json({ ok: false, error: "AI call failed: " + why }, 502);
      }
    }

    if (path === "/embed" && req.method === "POST") {
      if (await tokenOk(req, env, false) !== true) return json({ ok: false, error: "bad or missing token" }, 401);
      const body = await readBody(req, env);
      if (!body) return json({ ok: false, error: "body must be JSON" }, 400);
      let list;
      if (Array.isArray(body.texts)) list = body.texts.map(function (t) { return String(t == null ? "" : t); });
      else if (typeof body.text === "string") list = [body.text];
      else return json({ ok: false, error: 'send {"text": "..."} or {"texts": ["...", "..."]}' }, 400);
      if (list.length === 0) return json({ ok: false, error: "no text given" }, 400);
      if (list.length > MAX_EMBED_TEXTS) return json({ ok: false, error: "at most " + MAX_EMBED_TEXTS + " texts per call" }, 400);
      list = list.map(function (t) { return t.slice(0, MAX_EMBED_CHARS); });
      if (list.every(function (t) { return t.trim().length === 0; })) return json({ ok: false, error: "text is empty" }, 400);
      if (!env.AI) return json({ ok: false, error: "The AI binding is missing. Check wrangler.toml." }, 502);
      try {
        const out = await env.AI.run(EMBED_MODEL, { text: list });
        if (!out || !Array.isArray(out.data)) throw new Error("no vectors came back");
        const vectors = out.data;
        if (vectors.length === 0) throw new Error("no vectors came back");
        return json({ ok: true, model: EMBED_MODEL, width: vectors[0].length, count: vectors.length, vectors: vectors });
      } catch (error) {
        await reportError(error, { env: env, route: "route", source: "src/core.js:344" });
        const why = hideToken(error && error.message ? error.message : error, env.RELAY_TOKEN);
        return json({ ok: false, error: "embedding call failed: " + why }, 502);
      }
    }

    const known = ["/", "/note", "/reply", "/alert", "/heartbeat", "/notes", "/latest", "/stats", "/report", "/candles", "/health", "/ai", "/ai/models", "/embed"];
    if (known.indexOf(path) >= 0) return json({ ok: false, error: "method not allowed" }, 405);
    return json({ ok: false, error: "not found" }, 404);
}

export default {
  // One guard for the whole surface. A fault in KV, crypto or a header becomes one
  // JSON line with a 500, never an HTML error page, and the token is scrubbed.
  async fetch(req, env, ctx) {
    const started = Date.now();
    let res;
    try {
      res = await route(req, env, ctx);
    } catch (error) {
      await reportError(error, { env: env, route: "callback", source: "src/core.js:363" });
      const why = hideToken(error && error.message ? error.message : error, env && env.RELAY_TOKEN);
      console.log("relay route error: " + why);
      res = json({ ok: false, error: "relay error: " + why }, 500);
    }
    // One line per request, in JSON. It holds no token: only the route, the status,
    // the time taken and the device name.
    try {
      console.log(
        JSON.stringify({
          route: new URL(req.url).pathname,
          status: res.status,
          ms: Date.now() - started,
          device: deviceOf(req),
        })
      );
    } catch (error) {
      await reportError(error, { env: env, route: "callback", source: "src/core.js:379" });
      console.error("request log line failed: " + (error && error.message ? error.message : String(error)));
    }
    return res;
  },

  // Three crons share this handler, told apart by event.cron. The daily one reads the
  // chain and the balances, the hourly one writes the swap candles, the 5 minute one
  // watches the heartbeat. All three only read and write KV. Nothing here signs or sends.
  async scheduled(event, env, ctx) {
    const cron = event && event.cron ? String(event.cron) : WATCH_CRON;
    let work;
    if (cron === DAILY_CRON) work = keeperCheck(env);
    else if (cron === CANDLE_CRON) work = candleRun(env);
    else work = watchdog(env);
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(work);
    await work;
    return work;
  },
};
