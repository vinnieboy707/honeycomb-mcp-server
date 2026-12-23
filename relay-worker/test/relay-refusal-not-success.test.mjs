// A refused relay write is never success, and a failed relay read is never
// zero or empty (fleet re-run). It runs the Worker from source with dummy env
// strings and a fetch stub. Two rules:
//   1. A refused or failed POST /errors never answers a 2xx, never reports
//      ok:true, and never carries an id or a count as if the row landed.
//   2. A refused or failed GET /errors never reports ok:true and never answers
//      count 0 or an empty errors list as if the read had worked.
//
//   node test/relay-refusal-not-success.test.mjs

const worker = (await import(new URL('../src/index.js', import.meta.url).href + '?fleet-refusal=1')).default;

const RELAY_TOKEN = 'dummy-relay-token-not-real-fleet';
const WRONG_TOKEN = 'dummy-wrong-token-not-real-fleet';
const SERVICE_KEY = 'dummy-service-key-not-real-fleet';
const SUPABASE_URL = 'https://relay-fleet-dummy.supabase.invalid';
const env = { RELAY_TOKEN, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY };

const goodRow = {
  project: 'honeycomb-relay',
  kind: 'relay_error',
  severity: 'error',
  subject: 'refusal not success probe',
  detail: { stage: 'refusal not success', code: 503 },
  source: 'relay-worker/test/relay-refusal-not-success.test.mjs',
};

let pass = 0;
let fail = 0;
function check(name, condition, detail) {
  if (condition) {
    pass += 1;
    console.log('  ok   ' + name);
  } else {
    fail += 1;
    console.log('  FAIL ' + name + ' -> ' + detail);
  }
}

const realFetch = globalThis.fetch;
let calls = [];

function stub(handler) {
  calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: (init && init.method) || "GET" });
    if (String(url).startsWith(SUPABASE_URL)) return handler(String(url), init || {});
    return { status: 201, ok: true, async text() { return JSON.stringify([{ id: 1 }]); } };
  };
}

function supabaseCalls() {
  return calls.filter((call) => call.url.startsWith(SUPABASE_URL));
}

async function parse(res) {
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch (error) {
    console.log('response is not JSON: ' + (error && error.message ? error.message : String(error)));
  }
  return { status: res.status, body, text };
}

async function postErrors(headers) {
  const req = new Request('https://relay.example.workers.dev/errors', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(goodRow),
  });
  return parse(await worker.fetch(req, env, {}));
}

async function getErrors(headers) {
  const req = new Request('https://relay.example.workers.dev/errors?since=2026-12-23T00:00:00Z', {
    method: 'GET',
    headers: headers || {},
  });
  return parse(await worker.fetch(req, env, {}));
}

function unset(body, name) {
  return !body || body[name] === undefined;
}

function neverReportsSuccess(res) {
  return res.status >= 400 && res.body && res.body.ok === false && unset(res.body, "id") && unset(res.body, "count");
}

function neverReportsZeroOrEmpty(res) {
  return (
    res.status >= 400 &&
    res.body &&
    res.body.ok === false &&
    unset(res.body, "count") &&
    unset(res.body, "errors") &&
    !/"count"\s*:\s*0/.test(res.text) &&
    !/"errors"\s*:\s*\[\s*\]/.test(res.text)
  );
}

// ---- Rule 1: a refused or failed write is never reported as success. ----

stub(async () => ({ status: 201, ok: true, async text() { return JSON.stringify([{ id: 1 }]); } }));
const refusedNoToken = await postErrors({});
check(
  'a tokenless refused write is never a 2xx, ok:true, id or count',
  neverReportsSuccess(refusedNoToken),
  refusedNoToken.status + ' ' + refusedNoToken.text
);
check('a tokenless refused write sends no Supabase request', supabaseCalls().length === 0, 'supabase calls=' + supabaseCalls().length);

stub(async () => ({ status: 201, ok: true, async text() { return JSON.stringify([{ id: 1 }]); } }));
const refusedWrongToken = await postErrors({ authorization: 'Bearer ' + WRONG_TOKEN });
check(
  'a wrong-token refused write is never a 2xx, ok:true, id or count',
  neverReportsSuccess(refusedWrongToken),
  refusedWrongToken.status + ' ' + refusedWrongToken.text
);
check('a wrong-token refused write sends no Supabase request', supabaseCalls().length === 0, 'supabase calls=' + supabaseCalls().length);

stub(async () => ({
  status: 500,
  ok: false,
  async text() { return 'insert refused: fake supabase down (key ' + SERVICE_KEY + ')'; },
}));
const failedWrite = await postErrors({ authorization: 'Bearer ' + RELAY_TOKEN });
check(
  'a Supabase 500 on write is never a 2xx, ok:true, id or count',
  neverReportsSuccess(failedWrite),
  failedWrite.status + ' ' + failedWrite.text
);

stub(async () => {
  throw new Error('network down for refusal test');
});
const thrownWrite = await postErrors({ authorization: 'Bearer ' + RELAY_TOKEN });
check(
  'a thrown write error is never a 2xx, ok:true, id or count',
  neverReportsSuccess(thrownWrite),
  thrownWrite.status + ' ' + thrownWrite.text
);

// ---- Rule 2: a refused or failed read is never reported as zero or empty. ----

stub(async () => ({ status: 200, ok: true, async text() { return "[]"; } }));
const refusedRead = await getErrors({});
check(
  'a tokenless GET /errors is never ok:true, count 0 or an empty list',
  refusedRead.status === 401 && neverReportsZeroOrEmpty(refusedRead),
  refusedRead.status + ' ' + refusedRead.text
);
check('a tokenless GET /errors sends no Supabase request', supabaseCalls().length === 0, 'supabase calls=' + supabaseCalls().length);

stub(async () => ({
  status: 500,
  ok: false,
  async text() { return 'read refused: fake supabase down (key ' + SERVICE_KEY + ')'; },
}));
const failedRead = await getErrors({ authorization: 'Bearer ' + RELAY_TOKEN });
check(
  'a Supabase 500 on read is never ok:true, count 0 or an empty list',
  neverReportsZeroOrEmpty(failedRead),
  failedRead.status + ' ' + failedRead.text
);
check('a Supabase 500 on read names the failure and redacts the key', /http 500/.test(String(failedRead.body && failedRead.body.error)) && !failedRead.text.includes(SERVICE_KEY), failedRead.status + ' ' + failedRead.text);

stub(async () => {
  throw new Error('network down for refusal read test');
});
const thrownRead = await getErrors({ authorization: 'Bearer ' + RELAY_TOKEN });
check(
  'a thrown read error is never ok:true, count 0 or an empty list',
  neverReportsZeroOrEmpty(thrownRead),
  thrownRead.status + ' ' + thrownRead.text
);

stub(async (url) => {
  if (url.includes("/rest/v1/error_log")) {
    return { status: 404, ok: false, async text() { return "PGRST205: Could not find the table 'public.error_log'"; } };
  }
  return { status: 500, ok: false, async text() { return 'fallback cell_log read failed'; } };
});
const fallbackRead = await getErrors({ authorization: 'Bearer ' + RELAY_TOKEN });
check(
  'a failed fallback read is never ok:true, count 0 or an empty list',
  neverReportsZeroOrEmpty(fallbackRead) && /http 500/.test(String(fallbackRead.body && fallbackRead.body.error)),
  fallbackRead.status + ' ' + fallbackRead.text
);

stub(async () => ({ status: 200, ok: true, async text() { return '{"not":"a list"}'; } }));
const nonArrayRead = await getErrors({ authorization: 'Bearer ' + RELAY_TOKEN });
check(
  'a non-array read answer is never ok:true, count 0 or an empty list',
  neverReportsZeroOrEmpty(nonArrayRead),
  nonArrayRead.status + ' ' + nonArrayRead.text
);

stub(async () => ({ status: 200, ok: true, async text() { return 'not json at all'; } }));
const badJsonRead = await getErrors({ authorization: 'Bearer ' + RELAY_TOKEN });
check(
  'a non-JSON read answer is never ok:true, count 0 or an empty list',
  neverReportsZeroOrEmpty(badJsonRead),
  badJsonRead.status + ' ' + badJsonRead.text
);

globalThis.fetch = realFetch;
console.log('');
console.log(pass + ' pass, ' + fail + ' fail');
process.exit(fail === 0 ? 0 : 1);
