/**
 * The project loop, both halves, with one fake: the database door.
 *
 *   node test/relay-agent.test.mjs
 *
 * Part A runs the real relay-agent function (supabase/functions/relay-agent/index.ts).
 * Node strips its TypeScript types (module.stripTypeScriptTypes, Node 22.13 or newer),
 * so the lines that run here are the lines Deno runs. A tiny Deno stand-in hands over
 * the handler and the three env values. The function then calls a real HTTP server on
 * 127.0.0.1 with real fetch. That server is the fake: it stands in for the PostgREST
 * endpoint POST /rest/v1/rpc/loop_event_write of the Chronos project, and it answers
 * the way the SQL door in chronos-console server/migrations/2026-12-14-project-loop.sql
 * answers: the relay's kinds, the mode check, the field checks, one row per key.
 *
 * Part A signs every call as an approved Ed25519 device, the only call relay-agent
 * accepts since main moved it to device signatures. The fake server also answers the
 * function's device lookup (GET /rest/v1/devices), as public.devices would.
 *
 * Part B makes the Worker's own device with the real enroll script
 * (scripts/worker-device.mjs), against a fake of the release function's enroll and
 * status ops (chronos-console server/functions/release/index.ts), then "approves" it in
 * the fake public.devices. It runs the real Worker (src/index.js) with RELAY_AGENT_URL,
 * RELAY_DEVICE_KEY and RELAY_DEVICE_PUB set from that script's own output. The Worker's
 * call to that address is handed to the real function above, so the real Worker code
 * signs and the real relay-agent verifies. Part B checks that the copies land in the
 * door, that a pending, unknown or revoked device, a wrong key, a stale stamp and a
 * changed body are all refused, that each refusal is counted, and that a copy never
 * holds up or changes the answer.
 *
 * The real counterpart of the fake door is proved live by one call from the owner's own
 * shell, written in README.md under "Project loop". No test here reaches Supabase.
 */

import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import module from 'node:module';

const TOKEN = 'test-token-not-real';
const SERVICE_KEY = 'fake-service-key-not-real';
const AGENT_URL = 'https://relay-agent.test/functions/v1/relay-agent';
const RELAY_KINDS = ['heartbeat', 'owner_note', 'owner_reply', 'alert', 'status'];

// One approved device for Part A. The private key lives only in this process.
const enc = new TextEncoder();
const b64 = (buf) => Buffer.from(buf).toString('base64');
const devicePair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
const DEVICE_PUB = b64(await crypto.subtle.exportKey('spki', devicePair.publicKey));
const deviceLookups = [];
async function signedHeaders(raw) {
  const ts = String(Date.now());
  const sig = b64(await crypto.subtle.sign('Ed25519', devicePair.privateKey, enc.encode(`${ts}.${raw}`)));
  return { 'x-device-pub': DEVICE_PUB, 'x-chronos-ts': ts, 'x-chronos-sig': sig };
}

let failures = 0;
function check(name, ok, detail) {
  if (ok) {
    console.log('PASS  ' + name);
  } else {
    failures++;
    console.log('FAIL  ' + name + (detail ? ' -> ' + detail : ''));
  }
}

if (typeof module.stripTypeScriptTypes !== 'function') {
  console.log('FAIL  node:module has no stripTypeScriptTypes on Node ' + process.version);
  console.log('      WHY  the real relay-agent TypeScript cannot be loaded, so the loop write path is not tested.');
  console.log('      FIX  run this check on Node 22.13 or newer (Termux: pkg upgrade nodejs).');
  process.exit(1);
}

/* ------------------------------------------------ the fake database door */

// public.devices, by public key. Part A's device is approved from the start.
const devices = new Map([[DEVICE_PUB, { id: 'dev-test', status: 'approved', code: 'T-1', name: 'test' }]]);

// Stand-in for the release function's enroll and status ops, the way
// chronos-console server/functions/release/index.ts answers them.
const verifyB64 = async (pub, msg, sig) => {
  try {
    const k = await crypto.subtle.importKey('spki', Buffer.from(pub, 'base64'), { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify('Ed25519', k, Buffer.from(sig, 'base64'), enc.encode(msg));
  } catch {
    return false;
  }
};
async function pairCode(pub) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', Buffer.from(pub, 'base64')));
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 8; i++) s += A[h[i] % 32];
  return s.slice(0, 4) + '-' + s.slice(4);
}
const fresh = (t) => /^\d{13}$/.test(t) && Math.abs(Date.now() - Number(t)) <= 60_000;
async function releaseAnswer(raw, headers) {
  let b;
  try {
    b = JSON.parse(raw);
  } catch {
    return [400, { error: 'bad json' }];
  }
  if (b && b.op === 'enroll') {
    if (!/^[A-Za-z0-9+/=]{40,120}$/.test(b.pubkey || '') || !fresh(String(b.ts || ''))) return [400, { error: 'bad enrollment' }];
    if (!(await verifyB64(b.pubkey, `enroll.${b.ts}.${b.pubkey}.${b.name}`, String(b.sig || '')))) return [401, { error: 'bad signature' }];
    if (!devices.has(b.pubkey)) devices.set(b.pubkey, { id: 'dev-' + (devices.size + 1), status: 'pending', code: await pairCode(b.pubkey), name: b.name });
    const d = devices.get(b.pubkey);
    return [200, { ok: true, id: d.id, status: d.status, code: d.code }];
  }
  const pub = headers['x-device-pub'] || '';
  const t = headers['x-chronos-ts'] || '';
  if (!fresh(t) || !(await verifyB64(pub, `${t}.${raw}`, headers['x-chronos-sig'] || ''))) return [401, { error: 'bad signature' }];
  const d = devices.get(pub);
  if (!d) return [403, { error: 'unknown device: enroll first' }];
  return [200, { ok: true, status: d.status, code: d.code }];
}

// Stand-in for POST <SUPABASE_URL>/rest/v1/rpc/loop_event_write on the Chronos project.
const door = { calls: [], rows: [], nextId: 1, down: false, drop: false, refuse: '' };
function doorAnswer(args) {
  const p = args.p_project;
  if (p !== 'relay') return { ok: false, code: 'unknown_project', project: p };
  if (!RELAY_KINDS.includes(args.p_kind)) return { ok: false, code: 'kind_not_allowed', project: p, kind: args.p_kind, allowed: RELAY_KINDS };
  if (!['live', 'shadow', 'mock'].includes(args.p_mode)) return { ok: false, code: 'bad_mode', expected: 'live, shadow or mock', saw: args.p_mode };
  const severity = args.p_severity == null ? 'info' : args.p_severity;
  const subject = args.p_subject == null ? '' : args.p_subject;
  const key = args.p_idempotency_key;
  if (!['debug', 'info', 'warn', 'error', 'fatal'].includes(severity)) return { ok: false, code: 'bad_field', detail: 'severity check' };
  if (subject.length > 200) return { ok: false, code: 'bad_field', detail: 'subject check' };
  if (key != null && (key.length < 1 || key.length > 128)) return { ok: false, code: 'bad_field', detail: 'idempotency_key check' };
  const payload = args.p_payload == null ? {} : args.p_payload;
  if (typeof payload !== 'object' || Array.isArray(payload)) return { ok: false, code: 'bad_field', detail: 'payload check' };
  if (key != null) {
    const seen = door.rows.find((r) => r.project === p && r.idempotency_key === key);
    if (seen) return { ok: true, id: seen.id, duplicate: true };
  }
  const row = { id: door.nextId++, project: p, kind: args.p_kind, severity, mode: args.p_mode, subject, payload, correlation_id: args.p_correlation_id ?? null, idempotency_key: key ?? null };
  door.rows.push(row);
  return { ok: true, id: row.id, duplicate: false };
}

const server = createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    if (req.method === 'GET' && req.url.startsWith('/rest/v1/devices')) {
      deviceLookups.push(req.url);
      const pub = decodeURIComponent((/pubkey=eq\.([^&]+)/.exec(req.url) || [])[1] || '');
      const dev = devices.get(pub);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(dev ? [{ id: dev.id, status: dev.status, code: dev.code }] : []));
      return;
    }
    if (req.method === 'POST' && req.url === '/functions/v1/release') {
      releaseAnswer(raw, req.headers).then(([status, body]) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
      });
      return;
    }
    door.calls.push({ path: req.url, method: req.method, apikey: req.headers.apikey, authorization: req.headers.authorization, body: raw });
    if (door.drop) {
      req.socket.destroy();
      return;
    }
    if (door.down) {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end('{"message":"database is down"}');
      return;
    }
    if (req.method === 'POST' && req.url === '/rest/v1/rpc/loop_event_write') {
      let args = null;
      try {
        args = JSON.parse(raw);
      } catch {
        args = null;
      }
      const answer = door.refuse ? { ok: false, code: door.refuse } : doorAnswer(args || {});
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(answer));
      return;
    }
    if (req.method === 'POST' && req.url === '/rest/v1/agent_events') {
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(raw);
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end('{"message":"no such route in the fake"}');
  });
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const DB_URL = 'http://127.0.0.1:' + server.address().port;

/* ------------------------------------------------- the real relay-agent */

const denoEnv = { SUPABASE_URL: DB_URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY };
let agent = null;
globalThis.Deno = {
  serve(handler) {
    agent = handler;
  },
  env: { get: (name) => denoEnv[name] },
};
const ts = await readFile(new URL('../supabase/functions/relay-agent/index.ts', import.meta.url), 'utf8');
const js = module.stripTypeScriptTypes(ts);
await import('data:text/javascript;base64,' + Buffer.from(js, 'utf8').toString('base64'));
check('the real relay-agent loads with its types stripped and hands over its handler', typeof agent === 'function');

// auth: 'device' signs as the approved device, 'none' sends nothing, or a string is
// sent as a bearer token (the old relay-token way, which the function no longer reads).
async function callAgent(body, auth = 'device') {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  const headers = { 'content-type': 'application/json' };
  if (auth === 'device') Object.assign(headers, await signedHeaders(raw));
  else if (auth !== 'none') headers.authorization = 'Bearer ' + auth;
  const res = await agent(new Request(AGENT_URL, { method: 'POST', headers, body: raw }));
  const text = await res.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  return { status: res.status, body: parsed, text };
}

const ev = (over = {}) => ({ kind: 'owner_note', severity: 'info', subject: 'hello', payload: { a: 1 }, idempotency_key: 'k-' + Math.random().toString(16).slice(2), ...over });

// A1. the device signature
const noSig = await callAgent({ table: 'project_events', rows: [ev()] }, 'none');
check('relay-agent refuses project_events with no device signature (401)', noSig.status === 401, String(noSig.status));
const oldTok = await callAgent({ table: 'project_events', rows: [ev()] }, TOKEN);
check('relay-agent refuses project_events carrying only the old relay token (401)', oldTok.status === 401, String(oldTok.status));
check('a refused call reaches no database', door.calls.length === 0, String(door.calls.length));

// A2. the project and the mode never come from the caller
const one = await callAgent({ table: 'project_events', rows: [ev({ project: 'chronos', mode: 'mock', idempotency_key: 'first-note' })] });
const sent = door.calls.length ? JSON.parse(door.calls[0].body) : {};
check('one good row answers 200 with one ok result and an id', one.status === 200 && one.body.ok === true && one.body.results.length === 1 && one.body.results[0].ok === true && Number.isInteger(one.body.results[0].id), one.text);
check('the call goes to /rest/v1/rpc/loop_event_write', door.calls[0] && door.calls[0].path === '/rest/v1/rpc/loop_event_write', door.calls[0] && door.calls[0].path);
check('a row that says project chronos is written as project relay', sent.p_project === 'relay' && door.rows[0].project === 'relay', JSON.stringify(sent.p_project));
check('a row that says mode mock is written as mode live', sent.p_mode === 'live', JSON.stringify(sent.p_mode));
check('the kind, subject, payload and key reach the door unchanged', sent.p_kind === 'owner_note' && sent.p_subject === 'hello' && sent.p_payload.a === 1 && sent.p_idempotency_key === 'first-note', JSON.stringify(sent));
check('the service key goes to the door as apikey and bearer', door.calls[0].apikey === SERVICE_KEY && door.calls[0].authorization === 'Bearer ' + SERVICE_KEY);
check('the answer holds no service key and no token', !one.text.includes(SERVICE_KEY) && !one.text.includes(TOKEN), one.text);

// A3. the same key twice is one row
const again = await callAgent({ table: 'project_events', rows: [ev({ idempotency_key: 'first-note', subject: 'second try' })] });
check('the same idempotency key again is one row, answered duplicate', again.body.results[0].ok === true && again.body.results[0].duplicate === true && again.body.results[0].id === one.body.results[0].id && door.rows.length === 1, again.text);

// A4. bad rows are refused here, by field, and never reach the door
const before = door.calls.length;
const mixed = await callAgent({
  table: 'project_events',
  rows: [
    ev({ kind: 'execution' }),
    ev({ idempotency_key: undefined }),
    ev({ idempotency_key: 'x'.repeat(129) }),
    ev({ subject: 's'.repeat(201) }),
    ev({ severity: 'critical' }),
    ev({ payload: [1, 2] }),
    ev({ payload: { big: 'p'.repeat(8001) } }),
    ev({ correlation_id: 'not-a-uuid' }),
    'not an object',
    ev({ kind: 'alert', severity: 'error', correlation_id: '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b' }),
  ],
});
const codes = mixed.body && mixed.body.results ? mixed.body.results.map((r) => (r.ok ? 'ok' : r.code)) : [];
check('a batch answers one result per row, in order', codes.join(',') === 'bad_row,bad_row,bad_row,bad_row,bad_row,bad_row,bad_row,bad_row,bad_row,ok', codes.join(','));
check('a kind outside the relay list is refused by name', /kind must be one of heartbeat, owner_note, owner_reply, alert, status/.test(mixed.body.results[0].why), mixed.body.results[0].why);
check('a missing idempotency key is refused', /idempotency_key is required/.test(mixed.body.results[1].why), mixed.body.results[1].why);
check('only the one good row of the batch reached the door', door.calls.length === before + 1, String(door.calls.length - before));
check('the good row kept its severity and correlation id', door.rows[door.rows.length - 1].severity === 'error' && door.rows[door.rows.length - 1].correlation_id === '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b');

// A5. the batch limit, the body and the env
const tooMany = await callAgent({ table: 'project_events', rows: Array.from({ length: 51 }, () => ev()) });
check('51 rows is 400', tooMany.status === 400, String(tooMany.status));
const none = await callAgent({ table: 'project_events', rows: [] });
check('no rows is 400', none.status === 400, String(none.status));
const notJson = await callAgent('not json');
check('a body that is not JSON is 400', notJson.status === 400, String(notJson.status));
delete denoEnv.SUPABASE_SERVICE_ROLE_KEY;
const noEnv = await callAgent({ table: 'project_events', rows: [ev()] });
denoEnv.SUPABASE_SERVICE_ROLE_KEY = SERVICE_KEY;
check('no service key in the env is 503 and no write', noEnv.status === 503, String(noEnv.status));

// A6. a door that fails is a per-row failure, not a crash
door.down = true;
const down = await callAgent({ table: 'project_events', rows: [ev()] });
door.down = false;
check('a door that answers 500 gives rpc_error with its status', down.status === 200 && down.body.results[0].ok === false && down.body.results[0].code === 'rpc_error' && down.body.results[0].status === 500, down.text);
// The device lookup and the door share one base URL, so the door is cut at the socket.
door.drop = true;
const gone = await callAgent({ table: 'project_events', rows: [ev()] });
door.drop = false;
check('a door that cannot be reached gives rpc_unreachable', gone.body && gone.body.results[0].code === 'rpc_unreachable', gone.text);

// A7. the old tables are untouched
const oldPath = await callAgent({ table: 'agent_events', rows: [{ agent: 'laptop', severity: 'info', source: 'test', message: 'old path' }] });
check('the agent_events path still writes as before', oldPath.status === 200 && oldPath.body.written === 1 && door.calls[door.calls.length - 1].path === '/rest/v1/agent_events', oldPath.text);
const unknown = await callAgent({ table: 'executions', rows: [{}] });
check('a table outside the list is still 400', unknown.status === 400, String(unknown.status));

// A8. auth on the legacy path (relay-agent.test.mjs covers stale, bad, unknown and revoked)
const legacyRows = [{ agent: 'test', severity: 'info', source: 'relay-agent.test', message: 'hello' }];
const callsBefore = door.calls.length;
const noAuth = await callAgent({ table: 'agent_events', rows: legacyRows }, 'none');
check('no signature is 401 and writes nothing', noAuth.status === 401 && door.calls.length === callsBefore, String(noAuth.status));
const oldBearer = await callAgent({ table: 'agent_events', rows: legacyRows }, TOKEN);
check('the old relay token alone is 401 and writes nothing', oldBearer.status === 401 && door.calls.length === callsBefore, String(oldBearer.status));
const rightLegacy = await callAgent({ table: 'agent_events', rows: legacyRows });
check('an approved device signature is 200 and writes once', rightLegacy.status === 200 && rightLegacy.body.ok === true && door.calls.length === callsBefore + 1, rightLegacy.text);
check('every accepted call looked the device up', deviceLookups.length > 0 && deviceLookups.every((u) => u.includes(encodeURIComponent(DEVICE_PUB))), String(deviceLookups.length));
check('the write goes to public.agent_events', /\/rest\/v1\/agent_events$/.test(door.calls[door.calls.length - 1]?.path || ''), String(door.calls[door.calls.length - 1]?.path || ''));

/* ------------------------------------------------- Part B: the Worker */

class FakeKV {
  constructor() {
    this.map = new Map();
    this.puts = 0;
  }
  async put(key, value) {
    this.puts++;
    this.map.set(key, String(value));
  }
  async get(key) {
    return this.map.has(key) ? this.map.get(key) : null;
  }
  async list(options = {}) {
    const prefix = options.prefix || '';
    const names = [...this.map.keys()].filter((k) => k.startsWith(prefix)).sort();
    return { keys: names.map((name) => ({ name })), list_complete: true };
  }
}

// B0. The Worker's device, made by the real enroll script against the fake release function.
const script = new URL('../scripts/worker-device.mjs', import.meta.url).pathname;
const keyDir = await mkdtemp(join(tmpdir(), 'relay-worker-device-'));
const keyFile = join(keyDir, 'chronos', 'relay-worker.key');
const runScript = (args) =>
  new Promise((resolve) => {
    execFile(process.execPath, [script, ...args], { env: { ...process.env, RELAY_WORKER_DEVICE_KEY: keyFile, CHRONOS_RELEASE_BASE: DB_URL + '/functions/v1/release' } }, (error, stdout, stderr) =>
      resolve({ code: error ? error.code : 0, stdout, stderr })
    );
  });
const enrolled = await runScript(['enroll']);
const WORKER_PUB = (await runScript(['pub'])).stdout.trim();
const WORKER_KEY = (await runScript(['secret'])).stdout.trim();
check('the enroll script makes the key, enrolls it and prints the code and the next steps', enrolled.code === 0 && /Status: pending/.test(enrolled.stdout) && /wrangler secret put RELAY_DEVICE_KEY/.test(enrolled.stdout) && devices.get(WORKER_PUB)?.status === 'pending' && devices.get(WORKER_PUB)?.name === 'relay-worker', enrolled.stdout + enrolled.stderr);
check('the key file is mode 600', ((await stat(keyFile)).mode & 0o777) === 0o600);
check('the enroll output never holds the private key', WORKER_KEY.length > 40 && !enrolled.stdout.includes(WORKER_KEY) && !enrolled.stdout.includes('BEGIN'));
check('the printed pairing code is the one the service gave', enrolled.stdout.includes(devices.get(WORKER_PUB)?.code || 'none'));
const pendingStatus = await runScript(['status']);
check('status before approval says pending and exits 4', pendingStatus.code === 4 && /status pending/.test(pendingStatus.stdout), pendingStatus.stdout + pendingStatus.stderr);

const source = await readFile(new URL('../src/index.js', import.meta.url), 'utf8');
const worker = (await import('data:text/javascript;base64,' + Buffer.from(source, 'utf8').toString('base64'))).default;
const { signLoopBody } = await import(new URL('../src/core-base.js', import.meta.url));

// The Worker's call to RELAY_AGENT_URL is handed to the real function above. Every
// other address goes out through the real fetch (the function's call to the fake door).
const realFetch = globalThis.fetch;
let agentMode = 'real'; // real, hang, http500
const agentCalls = [];
globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url;
  if (!url.startsWith('https://relay-agent.test/')) return realFetch(input, init);
  agentCalls.push({ url, init });
  if (agentMode === 'hang') {
    return new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => {
        const e = new Error('aborted');
        e.name = 'AbortError';
        reject(e);
      });
    });
  }
  if (agentMode === 'http500') return new Response('{"error":"boom"}', { status: 500 });
  const answer = await agent(new Request(url, init));
  agentCalls[agentCalls.length - 1].status = answer.status;
  return answer;
};
const lastCall = () => agentCalls[agentCalls.length - 1];
const lastSent = () => JSON.parse(lastCall().init.body).rows[0];
const lastDoorRow = () => door.rows[door.rows.length - 1];
const day = new Date().toISOString().slice(0, 10);
const failRec = (store) => JSON.parse(store.map.get('loopfail:' + day) || 'null');

const origin = 'https://relay.example.workers.dev';
function makeCtx() {
  const work = [];
  return { work, waitUntil: (p) => work.push(p), settle: () => Promise.all(work) };
}
async function call(env, ctx, path, body, extra = {}) {
  const req = new Request(origin + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json', 'x-relay-device': 'phone-a', ...extra },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const res = await worker.fetch(req, env, ctx);
  return { status: res.status, body: await res.json() };
}
const loopEnv = (kv, over = {}) => ({ RELAY: kv, RELAY_TOKEN: TOKEN, RELAY_AGENT_URL: AGENT_URL, RELAY_DEVICE_KEY: WORKER_KEY, RELAY_DEVICE_PUB: WORKER_PUB, ...over });

// B1. off unless the address and both device values are set
for (const [label, over] of [
  ['no RELAY_AGENT_URL', { RELAY_AGENT_URL: undefined }],
  ['no RELAY_DEVICE_KEY', { RELAY_DEVICE_KEY: undefined }],
  ['no RELAY_DEVICE_PUB', { RELAY_DEVICE_PUB: undefined }],
  ['a RELAY_DEVICE_PUB that is not base64', { RELAY_DEVICE_PUB: 'not a key!' }],
  ['an http:// RELAY_AGENT_URL', { RELAY_AGENT_URL: 'http://relay-agent.test/functions/v1/relay-agent' }],
]) {
  const kvOff = new FakeKV();
  const c = makeCtx();
  const off = await call(loopEnv(kvOff, over), c, '/note', { from: 'chenzo', text: 'loop off' });
  check('with ' + label + ' the note answers loop "off", nothing is sent, one KV write', off.status === 200 && off.body.loop === 'off' && agentCalls.length === 0 && c.work.length === 0 && kvOff.puts === 1, JSON.stringify(off.body));
}
const offEnv = { RELAY: new FakeKV(), RELAY_TOKEN: TOKEN };
check('with no RELAY_TOKEN the Worker still answers /health', (await (await worker.fetch(new Request(origin + '/health'), loopEnv(new FakeKV(), { RELAY_TOKEN: '' }), makeCtx())).json()).ok === true);

// B2. a pending device: the copy is signed, verified, then refused by status
const kvP = new FakeKV();
let ctx = makeCtx();
const doorBefore = door.rows.length;
const pending = await call(loopEnv(kvP), ctx, '/note', { from: 'chenzo', text: 'before approval' });
await ctx.settle();
check('while the device is pending the copy is refused with 403 and writes no hub row', pending.body.loop === 'queued' && lastCall().status === 403 && door.rows.length === doorBefore, String(lastCall().status));
check('the pending refusal is counted as "http 403"', failRec(kvP)?.last_why === 'http 403' && kvP.puts === 2, JSON.stringify(failRec(kvP)));

// The owner approves the device in the portal.
devices.get(WORKER_PUB).status = 'approved';
const approvedStatus = await runScript(['status']);
check('status after approval says approved and exits 0', approvedStatus.code === 0 && /status approved/.test(approvedStatus.stdout), approvedStatus.stdout + approvedStatus.stderr);

// B3. a note from chenzo lands in the hub door as owner_note
const kv = new FakeKV();
const env = loopEnv(kv);
ctx = makeCtx();
const rowsBefore = door.rows.length;
const note = await call(env, ctx, '/note', { from: 'chenzo', text: 'check the keeper', project: 'keeper', key: 'phone-a-0001' });
check('the note answers 200, loop "queued" and project keeper', note.status === 200 && note.body.loop === 'queued' && note.body.project === 'keeper', JSON.stringify(note.body));
const stored = JSON.parse(kv.map.get('msg:' + note.body.id));
check('the project is stored on the message', stored.project === 'keeper', JSON.stringify(stored));
await ctx.settle();
const nr = lastSent();
const sentHeaders = lastCall().init.headers;
check('the Worker sent one project_events owner_note row, severity info', JSON.parse(lastCall().init.body).table === 'project_events' && nr.kind === 'owner_note' && nr.severity === 'info', JSON.stringify(nr));
check('the copy carries the device headers and no relay token', sentHeaders['x-device-pub'] === WORKER_PUB && /^\d{13}$/.test(sentHeaders['x-chronos-ts']) && sentHeaders['x-chronos-sig'].length > 40 && !('authorization' in sentHeaders), JSON.stringify(Object.keys(sentHeaders)));
check('the real relay-agent accepted the signed copy (200)', lastCall().status === 200, String(lastCall().status));
check('the copy landed: one hub row, project relay, mode live, kind owner_note', door.rows.length === rowsBefore + 1 && lastDoorRow().project === 'relay' && lastDoorRow().mode === 'live' && lastDoorRow().kind === 'owner_note', JSON.stringify(lastDoorRow()));
check('the caller key is the idempotency key', nr.idempotency_key === 'phone-a-0001' && lastDoorRow().idempotency_key === 'phone-a-0001', nr.idempotency_key);
check('the payload names the message, the device and the project it is about', lastDoorRow().payload.message_id === note.body.id && lastDoorRow().payload.device === 'phone-a' && lastDoorRow().payload.about_project === 'keeper' && lastDoorRow().payload.text === 'check the keeper', JSON.stringify(lastDoorRow().payload));
check('a landed copy costs no KV write beyond the message', kv.puts === 1 && failRec(kv) === null, String(kv.puts));

ctx = makeCtx();
const resend = await call(env, ctx, '/note', { from: 'chenzo', text: 'same key again', key: 'phone-a-0001' });
await ctx.settle();
check('a second note with the same key is one hub row (duplicate at the door)', resend.status === 200 && lastSent().idempotency_key === 'phone-a-0001' && door.rows.length === rowsBefore + 1, String(door.rows.length - rowsBefore));

ctx = makeCtx();
const plainNote = await call(env, ctx, '/note', { from: 'chenzo', text: 'x'.repeat(300) });
await ctx.settle();
check('with no key the idempotency key is note:<message id>', lastDoorRow().idempotency_key === 'note:' + plainNote.body.id, lastDoorRow().idempotency_key);
check('with no project the note says relay', plainNote.body.project === 'relay' && lastDoorRow().payload.about_project === 'relay');
check('the subject is the text cut to 200 characters', lastDoorRow().subject.length === 200, String(lastDoorRow().subject.length));

// B4. what is refused before KV, and what is not copied
const puts0 = kv.puts;
const badProject = await call(env, makeCtx(), '/note', { from: 'chenzo', text: 'hi', project: 'Bad Project!' });
const badKey = await call(env, makeCtx(), '/note', { from: 'chenzo', text: 'hi', key: 'k'.repeat(129) });
const spaceKey = await call(env, makeCtx(), '/note', { from: 'chenzo', text: 'hi', key: 'has space' });
check('a bad project is 400 and stores nothing', badProject.status === 400 && /project must be/.test(badProject.body.error), JSON.stringify(badProject.body));
check('a key over 128 characters or with a space is 400', badKey.status === 400 && spaceKey.status === 400, badKey.status + ' ' + spaceKey.status);
check('the refused notes wrote nothing to KV', kv.puts === puts0, String(kv.puts - puts0));
const calls0 = agentCalls.length;
ctx = makeCtx();
const fromBuffy = await call(env, ctx, '/note', { from: 'buffy', text: 'a note from buffy' });
await ctx.settle();
check('a /note from buffy is stored but not copied (it is not an owner note)', fromBuffy.status === 200 && fromBuffy.body.loop === 'skipped' && agentCalls.length === calls0, JSON.stringify(fromBuffy.body));

// B5. reply, alert, heartbeat all land
ctx = makeCtx();
const reply = await call(env, ctx, '/reply', { text: 'answer from buffy' });
await ctx.settle();
check('/reply lands as owner_reply with key reply:<id>', reply.body.loop === 'queued' && lastCall().status === 200 && lastDoorRow().kind === 'owner_reply' && lastDoorRow().idempotency_key === 'reply:' + reply.body.id && lastDoorRow().payload.from === 'buffy', JSON.stringify(lastDoorRow()));

const sev = {};
for (const level of ['alert', 'warn', 'info']) {
  ctx = makeCtx();
  const a = await call(env, ctx, '/alert', { text: 'level ' + level, level, key: 'lvl-' + level });
  await ctx.settle();
  sev[level] = lastDoorRow().kind === 'alert' && lastDoorRow().idempotency_key === 'alert:' + a.body.id ? lastDoorRow().severity : 'missing';
}
check('/alert lands with level mapped to severity: alert=error, warn=warn, info=info', sev.alert === 'error' && sev.warn === 'warn' && sev.info === 'info', JSON.stringify(sev));
const sent0 = agentCalls.length;
ctx = makeCtx();
const dup = await call(env, ctx, '/alert', { text: 'level alert again', key: 'lvl-alert' });
await ctx.settle();
check('a deduped alert sends no copy', dup.body.deduped === true && agentCalls.length === sent0, JSON.stringify(dup.body));

ctx = makeCtx();
const beat = await call(env, ctx, '/heartbeat', { note: 'keeper alive' });
await ctx.settle();
check('/heartbeat lands as a heartbeat row with key beat:<device>:<ts>', beat.body.loop === 'queued' && lastDoorRow().kind === 'heartbeat' && lastDoorRow().subject === 'keeper alive' && lastDoorRow().idempotency_key === 'beat:phone-a:' + beat.body.ts, JSON.stringify(lastDoorRow()));
check('every copy of an approved device landed and none was counted as a failure', failRec(kv) === null, JSON.stringify(failRec(kv)));

// B6. unsigned, wrongly signed, stale, changed and unknown calls are still refused
const rowsAtB6 = door.rows.length;
const probeRaw = JSON.stringify({ table: 'project_events', rows: [ev({ idempotency_key: 'probe-1' })] });
const goodHeaders = await signLoopBody(env, probeRaw);
const send = async (headers, raw = probeRaw) => (await agent(new Request(AGENT_URL, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: raw }))).status;
check('an unsigned call is 401', (await send({})) === 401);
check('the Worker device signature over a changed body is 401', (await send(goodHeaders, probeRaw.replace('probe-1', 'probe-2'))) === 401);
const otherPair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
const otherSig = b64(await crypto.subtle.sign('Ed25519', otherPair.privateKey, enc.encode(`${goodHeaders['x-chronos-ts']}.${probeRaw}`)));
check('the Worker public key with a signature from another key is 401', (await send({ ...goodHeaders, 'x-chronos-sig': otherSig })) === 401);
check('a signature stamped 2 minutes ago is 401', (await send(await signLoopBody(env, probeRaw, Date.now() - 120_000))) === 401);
check('none of those refused calls wrote a hub row', door.rows.length === rowsAtB6, String(door.rows.length - rowsAtB6));

// A Worker whose key does not match RELAY_DEVICE_PUB fails before any call.
const otherKey = b64(await crypto.subtle.exportKey('pkcs8', otherPair.privateKey));
const otherPub = b64(await crypto.subtle.exportKey('spki', otherPair.publicKey));
const kvM = new FakeKV();
const callsM = agentCalls.length;
ctx = makeCtx();
await call(loopEnv(kvM, { RELAY_DEVICE_KEY: otherKey }), ctx, '/note', { from: 'chenzo', text: 'mismatched key' });
await ctx.settle();
check('a key that does not match RELAY_DEVICE_PUB sends nothing and counts "device key mismatch"', agentCalls.length === callsM && failRec(kvM)?.last_why === 'device key mismatch', JSON.stringify(failRec(kvM)));
const kvU = new FakeKV();
ctx = makeCtx();
await call(loopEnv(kvU, { RELAY_DEVICE_KEY: 'bm90IGEga2V5' }), ctx, '/note', { from: 'chenzo', text: 'unreadable key' });
await ctx.settle();
check('an unreadable key sends nothing and counts "device key unreadable"', agentCalls.length === callsM && failRec(kvU)?.last_why === 'device key unreadable', JSON.stringify(failRec(kvU)));
const kvX = new FakeKV();
ctx = makeCtx();
await call(loopEnv(kvX, { RELAY_DEVICE_KEY: otherKey, RELAY_DEVICE_PUB: otherPub }), ctx, '/note', { from: 'chenzo', text: 'never enrolled' });
await ctx.settle();
check('a self-consistent key that was never enrolled is refused 403 unknown device and counted', lastCall().status === 403 && failRec(kvX)?.last_why === 'http 403' && door.rows.length === rowsAtB6, JSON.stringify(failRec(kvX)));
check('the PEM file form of the key signs as well as the one-line form', await (async () => {
  const pem = '-----BEGIN ' + 'PRIV' + 'ATE KEY-----\n' + WORKER_KEY.match(/.{1,64}/g).join('\n') + '\n-----END ' + 'PRIV' + 'ATE KEY-----\n';
  return (await send(await signLoopBody(loopEnv(kv, { RELAY_DEVICE_KEY: pem }), probeRaw), probeRaw)) === 200;
})());

// B7. a failure never touches the answer, and is counted once in KV (a fresh store)
const kv5 = new FakeKV();
const env5 = loopEnv(kv5);
agentMode = 'http500';
ctx = makeCtx();
const f1 = await call(env5, ctx, '/note', { from: 'chenzo', text: 'function down' });
check('with the function answering 500 the note still answers 200', f1.status === 200 && f1.body.ok === true && f1.body.loop === 'queued', JSON.stringify(f1.body));
await ctx.settle();
check('the failure is counted under loopfail:<day> with its reason', failRec(kv5)?.count === 1 && failRec(kv5)?.last_why === 'http 500', JSON.stringify(failRec(kv5)));
check('a failed copy costs exactly one KV write beyond the message', kv5.puts === 2, String(kv5.puts));

agentMode = 'real';
devices.get(WORKER_PUB).status = 'revoked';
ctx = makeCtx();
const revokedRows = door.rows.length;
await call(env5, ctx, '/reply', { text: 'after the owner revoked the device' });
await ctx.settle();
check('a revoked device is refused 403, writes no hub row, and is counted', lastCall().status === 403 && door.rows.length === revokedRows && failRec(kv5)?.count === 2 && failRec(kv5)?.last_why === 'http 403', JSON.stringify(failRec(kv5)));
devices.get(WORKER_PUB).status = 'approved';

agentMode = 'hang';
ctx = makeCtx();
let settled = false;
const startedAt = Date.now();
const hung = await call(env5, ctx, '/heartbeat', { note: 'function hangs' });
const answeredIn = Date.now() - startedAt;
ctx.settle().then(() => (settled = true));
check('a hanging function does not hold up the answer', hung.status === 200 && answeredIn < 1000 && settled === false, answeredIn + ' ms, settled ' + settled);
await ctx.settle();
agentMode = 'real';
check('the hang ends in the timeout and is counted as "timeout"', failRec(kv5)?.count === 3 && failRec(kv5)?.last_why === 'timeout', JSON.stringify(failRec(kv5)));

const stats = await call(env5, makeCtx(), '/stats');
check('/stats shows the loop on and the day\'s failure count', stats.status === 200 && stats.body.loop.on === true && stats.body.loop.failures[0].count === 3 && stats.body.loop.failures[0].day === day, JSON.stringify(stats.body.loop));
const statsOff = await call(offEnv, makeCtx(), '/stats');
check('/stats shows the loop off when the loop secrets are not set', statsOff.body.loop.on === false && statsOff.body.loop.failures.length === 0, JSON.stringify(statsOff.body.loop));

const allValues = [...kv.map.values(), ...kv5.map.values(), ...kvM.map.values(), ...kvU.map.values()].join('\n');
check('no KV value holds the token, the service key or the device key', !allValues.includes(TOKEN) && !allValues.includes(SERVICE_KEY) && !allValues.includes(WORKER_KEY) && !allValues.includes(WORKER_KEY.slice(20, 60)));

// B8. a call with no ctx (an older runtime) still answers and the copy still lands
const noCtxRows = door.rows.length;
const noCtx = await worker.fetch(
  new Request(origin + '/note', { method: 'POST', headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' }, body: JSON.stringify({ from: 'chenzo', text: 'no ctx' }) }),
  env
);
const noCtxBody = await noCtx.json();
await new Promise((resolve) => setTimeout(resolve, 300));
check('with no ctx the note answers and the copy still lands', noCtx.status === 200 && noCtxBody.loop === 'queued' && lastCall().status === 200 && door.rows.length === noCtxRows + 1, JSON.stringify(noCtxBody));

globalThis.fetch = realFetch;
await rm(keyDir, { recursive: true, force: true });
server.close();
console.log('');
console.log(failures === 0 ? 'All checks passed.' : failures + ' check(s) failed.');
process.exit(failures === 0 ? 0 : 1);
