// PURPOSE: Guard test for the relay /errors pair (m297). It runs offline from source with.
// Guard test for the relay /errors pair (m297). It runs offline from source with
// dummy env strings and a fetch stub. It proves two rules:
//   1. Every /errors 5xx answer names the failing step in its error text
//      (http <status>: ..., unreachable: ..., response is not JSON,
//      response has no row id, response is not an array, or the missing env name).
//   2. No Supabase write that fails silently (2xx with an empty body, an empty
//      array, a row without an id, or a body that is not JSON) answers 200.
// It fails if the route drops a step name from a 5xx text, or if it reports ok
// when a write did not land.
//
//   node test/errors-step-name-guard.test.mjs

// Load the real module so its report.js import resolves.
const worker = (await import(new URL('../src/index.js', import.meta.url).href + '?m297=1')).default;

const RELAY_TOKEN = 'dummy-relay-token-not-real-step-guard';
const SERVICE_KEY = 'dummy-service-key-not-real-step-guard';
const SUPABASE_URL = 'https://relay-step-guard-dummy.supabase.invalid';
const SINCE = '2026-12-23T00:00:00Z';
const origin = 'https://relay.example.workers.dev';
const env = { RELAY_TOKEN, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY };

const goodRow = {
  project: 'honeycomb-relay',
  kind: 'relay_error',
  severity: 'error',
  subject: 'step name guard row',
  detail: { stage: 'step guard', code: 503 },
  source: 'relay-worker/test/errors-step-name-guard.test.mjs',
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
const calls = [];
// The Supabase URL uses the handler. Every other URL (the relay's own reportError
// call) answers 201 so it stays out of the way.
function fakeFetch(handler) {
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init: init || {} });
    if (String(url).startsWith(SUPABASE_URL)) return handler(String(url), init || {});
    return { status: 201, ok: true, async text() { return JSON.stringify({ ok: true, id: 1 }); } };
  };
}

function supabaseWrites() {
  return calls.filter((call) => call.url.startsWith(SUPABASE_URL)).length;
}

function is5xx(res) {
  return res.status >= 500 && res.status < 600;
}

function errOf(res) {
  return String(res.body && res.body.error);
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

async function post(options = {}) {
  const req = new Request(origin + '/errors', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + RELAY_TOKEN },
    body: JSON.stringify(goodRow),
  });
  return parse(await worker.fetch(req, options.env || env, {}));
}

async function get(options = {}) {
  const req = new Request(origin + '/errors?since=' + encodeURIComponent(SINCE), {
    method: 'GET',
    headers: { authorization: 'Bearer ' + RELAY_TOKEN },
  });
  return parse(await worker.fetch(req, options.env || env, {}));
}

// 0. Control: a 201 with a row id answers 201 ok:true and the id.
calls.length = 0;
fakeFetch(async () => ({ status: 201, ok: true, async text() { return JSON.stringify([{ id: 297 }]); } }));
const created = await post();
check(
  'control: a good POST /errors write answers 201 with the row id',
  created.status === 201 && created.body && created.body.ok === true && created.body.id === 297,
  created.status + ' ' + created.text
);

// 1. POST /errors: a non-2xx Supabase write answers a 5xx that names the http step.
calls.length = 0;
fakeFetch(async () => ({ status: 500, ok: false, async text() { return 'step guard refused'; } }));
const refused = await post();
check(
  'POST /errors non-2xx answers a 5xx naming the http 500 step and reason, never 200',
  is5xx(refused) && refused.status !== 200 && refused.body && refused.body.ok === false &&
    /^http 500: /.test(errOf(refused)) && /step guard refused/.test(errOf(refused)),
  refused.status + ' ' + refused.text
);

// 2. POST /errors: a thrown network error answers a 5xx that names the unreachable step.
calls.length = 0;
fakeFetch(async () => {
  throw new Error('write network down for m297');
});
const thrown = await post();
check(
  'POST /errors network throw answers a 5xx naming the unreachable step and reason, never 200',
  is5xx(thrown) && thrown.status !== 200 && thrown.body && thrown.body.ok === false &&
    /^unreachable: .*write network down for m297/.test(errOf(thrown)),
  thrown.status + ' ' + thrown.text
);

// 3. POST /errors: every silent Supabase write failure answers a 5xx naming its
//    step, never 200, and never reports ok.
const silentCases = [
  { label: 'an empty 201 body', status: 201, raw: '', step: 'response has no row id' },
  { label: 'an empty array 201', status: 201, raw: '[]', step: 'response has no row id' },
  { label: 'an empty object 201', status: 201, raw: '{}', step: 'response has no row id' },
  { label: 'a row without an id', status: 201, raw: '[{"subject":"no id"}]', step: 'response has no row id' },
  { label: 'a 2xx with ok:false and no id', status: 200, raw: '{"ok":false}', step: 'response has no row id' },
  { label: 'a 201 whose body is not JSON', status: 201, raw: 'not json for m297', step: 'response is not JSON' },
];
for (const testCase of silentCases) {
  calls.length = 0;
  fakeFetch(async () => ({ status: testCase.status, ok: true, async text() { return testCase.raw; } }));
  const res = await post();
  check(
    'POST /errors ' + testCase.label + ' answers a 5xx naming ' + testCase.step + ', never 200',
    is5xx(res) && res.status !== 200 && res.body && res.body.ok === false &&
      errOf(res) === testCase.step && res.body.id === undefined && supabaseWrites() === 1,
    res.status + ' ' + res.text + ' supabase writes=' + supabaseWrites()
  );
}

// 4. POST /errors: a missing env name answers a 5xx that names the missing name.
calls.length = 0;
fakeFetch(async () => ({ status: 201, ok: true, async text() { return JSON.stringify([{ id: 1 }]); } }));
const postNoUrl = await post({ env: { RELAY_TOKEN, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY } });
check(
  'POST /errors with no SUPABASE_URL answers a 5xx naming SUPABASE_URL',
  postNoUrl.status === 500 && postNoUrl.status !== 200 && /SUPABASE_URL/.test(errOf(postNoUrl)),
  postNoUrl.status + ' ' + postNoUrl.text
);
const postNoKey = await post({ env: { RELAY_TOKEN, SUPABASE_URL } });
check(
  'POST /errors with no Supabase key answers a 5xx naming the missing key',
  postNoKey.status === 500 && postNoKey.status !== 200 && /no Supabase key/.test(errOf(postNoKey)),
  postNoKey.status + ' ' + postNoKey.text
);

// 5. Control: a good GET /errors read answers 200 with the row count.
calls.length = 0;
fakeFetch(async () => ({ status: 200, ok: true, async text() { return JSON.stringify([{ id: 5, subject: 'row' }]); } }));
const read = await get();
check(
  'control: a good GET /errors read answers 200 with the row count',
  read.status === 200 && read.body && read.body.ok === true && read.body.count === 1,
  read.status + ' ' + read.text
);

// 6. GET /errors: a non-2xx Supabase read answers a 5xx that names the http step.
calls.length = 0;
fakeFetch(async () => ({ status: 503, ok: false, async text() { return 'step guard read refused'; } }));
const readRefused = await get();
check(
  'GET /errors non-2xx answers a 5xx naming the http 503 step and reason, never 200',
  is5xx(readRefused) && readRefused.status !== 200 && readRefused.body && readRefused.body.ok === false &&
    /^http 503: /.test(errOf(readRefused)) && /step guard read refused/.test(errOf(readRefused)),
  readRefused.status + ' ' + readRefused.text
);

// 7. GET /errors: a thrown network error answers a 5xx that names the unreachable step.
calls.length = 0;
fakeFetch(async () => {
  throw new Error('read network down for m297');
});
const readThrown = await get();
check(
  'GET /errors network throw answers a 5xx naming the unreachable step and reason, never 200',
  is5xx(readThrown) && readThrown.status !== 200 && readThrown.body && readThrown.body.ok === false &&
    /^unreachable: .*read network down for m297/.test(errOf(readThrown)),
  readThrown.status + ' ' + readThrown.text
);

// 8. GET /errors: a 2xx read that is not JSON names the JSON step.
calls.length = 0;
fakeFetch(async () => ({ status: 200, ok: true, async text() { return 'not json for m297'; } }));
const readNonJson = await get();
check(
  'GET /errors with a non-JSON 2xx body answers a 5xx naming response is not JSON, never 200',
  is5xx(readNonJson) && readNonJson.status !== 200 && readNonJson.body && readNonJson.body.ok === false &&
    errOf(readNonJson) === 'response is not JSON',
  readNonJson.status + ' ' + readNonJson.text
);

// 9. GET /errors: a 2xx read that is not an array names the array step.
calls.length = 0;
fakeFetch(async () => ({ status: 200, ok: true, async text() { return JSON.stringify({ rows: [] }); } }));
const readNotArray = await get();
check(
  'GET /errors with a non-array 2xx body answers a 5xx naming response is not an array, never 200',
  is5xx(readNotArray) && readNotArray.status !== 200 && readNotArray.body && readNotArray.body.ok === false &&
    errOf(readNotArray) === 'response is not an array',
  readNotArray.status + ' ' + readNotArray.text
);

// 10. GET /errors: a missing env name answers a 5xx that names the missing name.
calls.length = 0;
fakeFetch(async () => ({ status: 200, ok: true, async text() { return '[]'; } }));
const getNoUrl = await get({ env: { RELAY_TOKEN, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY } });
check(
  'GET /errors with no SUPABASE_URL answers a 5xx naming SUPABASE_URL',
  getNoUrl.status === 500 && getNoUrl.status !== 200 && /SUPABASE_URL/.test(errOf(getNoUrl)),
  getNoUrl.status + ' ' + getNoUrl.text
);
const getNoKey = await get({ env: { RELAY_TOKEN, SUPABASE_URL } });
check(
  'GET /errors with no Supabase key answers a 5xx naming the missing key',
  getNoKey.status === 500 && getNoKey.status !== 200 && /no Supabase key/.test(errOf(getNoKey)),
  getNoKey.status + ' ' + getNoKey.text
);

globalThis.fetch = realFetch;
console.log('');
console.log(pass + ' pass, ' + fail + ' fail');
process.exit(fail === 0 ? 0 : 1);
