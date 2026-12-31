// PURPOSE: Guard test for a failed Supabase write on POST /errors (m304). It runs offline.
// Guard test for a failed Supabase write on POST /errors (m304). It runs offline
// from source with dummy env strings and a fetch stub. It proves one rule:
// with the right token and a valid body, a Supabase write that fails (non-2xx
// or a thrown network error) answers a loud 5xx that names the write failure,
// never 200, and never reports ok.
//
//   node test/errors-write-fail.test.mjs

// Load the real module so its report.js import resolves.
const worker = (await import(new URL('../src/index.js', import.meta.url).href + '?m304=1')).default;

const RELAY_TOKEN = 'dummy-relay-token-not-real-m304';
const SERVICE_KEY = 'dummy-service-key-not-real-m304';
const SUPABASE_URL = 'https://relay-m304-dummy.supabase.invalid';
const origin = 'https://relay.example.workers.dev';
const env = { RELAY_TOKEN, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY };
const path = '/errors';

const goodRow = {
  project: 'honeycomb-relay',
  kind: 'relay_error',
  severity: 'error',
  subject: 'failed write guard row',
  detail: { stage: 'write fail guard', code: 503 },
  source: 'relay-worker/test/errors-write-fail.test.mjs',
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
    return { status: 201, ok: true, async text() { return JSON.stringify([{ id: 1 }]); } };
  };
}

function supabaseWrites() {
  return calls.filter((call) => call.url.startsWith(SUPABASE_URL)).length;
}

async function post() {
  const headers = { authorization: 'Bearer ' + RELAY_TOKEN };
  const req = new Request(origin + path, {
    method: 'POST',
    headers,
    body: JSON.stringify(goodRow),
  });
  const res = await worker.fetch(req, env, {});
  const text = await res.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    console.log('response is not JSON: ' + (error && error.message ? error.message : String(error)));
  }
  return { status: res.status, body: parsed, text };
}

// 0. Control: a 201 from Supabase answers 201 with the row id.
calls.length = 0;
fakeFetch(async () => ({ status: 201, ok: true, async text() { return JSON.stringify([{ id: 304 }]); } }));
const created = await post();
check(
  'control: a good Supabase insert answers 201 with the row id',
  created.status === 201 && created.body && created.body.ok === true && created.body.id === 304,
  created.status + ' ' + created.text
);
check('control: exactly one Supabase write was sent', supabaseWrites() === 1, 'supabase writes=' + supabaseWrites());

// 1. Supabase answers a non-2xx (row refused). The route must answer a loud 5xx
//    that names the failure, never 200, and must not report ok.
calls.length = 0;
fakeFetch(async () => ({
  status: 500,
  ok: false,
  async text() { return 'insert refused: permission denied for table error_log (key ' + SERVICE_KEY + ')'; },
}));
const refused = await post();
const refusedError = String(refused.body && refused.body.error);
check(
  'a non-2xx Supabase write answers a 5xx, never 200',
  refused.status >= 500 && refused.status < 600 && refused.status !== 200,
  refused.status + ' ' + refused.text
);
check(
  'the non-2xx answer is never ok and carries no row id',
  refused.body && refused.body.ok === false && refused.body.id === undefined,
  refused.status + ' ' + refused.text
);
check(
  'the non-2xx answer names the write failure in the response',
  /http 500/.test(refusedError) && /insert refused/.test(refusedError) && /permission denied/.test(refusedError),
  refused.status + ' ' + refused.text
);
check('the non-2xx attempt sent exactly one Supabase write', supabaseWrites() === 1, 'supabase writes=' + supabaseWrites());
check(
  'the non-2xx answer redacts the service key',
  !refused.text.includes(SERVICE_KEY) && refusedError.includes('[redacted]'),
  refused.status + ' ' + refused.text
);

// 2. The Supabase fetch throws a network error. The route must answer a loud 5xx
//    that names the failure, never 200, and must not report ok.
calls.length = 0;
fakeFetch(async () => {
  throw new Error('network down for m304');
});
const thrown = await post();
const thrownError = String(thrown.body && thrown.body.error);
check(
  'a thrown network error on the write answers a 5xx, never 200',
  thrown.status >= 500 && thrown.status < 600 && thrown.status !== 200,
  thrown.status + ' ' + thrown.text
);
check(
  'the thrown-error answer is never ok and carries no row id',
  thrown.body && thrown.body.ok === false && thrown.body.id === undefined,
  thrown.status + ' ' + thrown.text
);
check(
  'the thrown-error answer names the write failure in the response',
  /unreachable/.test(thrownError) && /network down for m304/.test(thrownError),
  thrown.status + ' ' + thrown.text
);
check('the thrown attempt sent exactly one Supabase write', supabaseWrites() === 1, 'supabase writes=' + supabaseWrites());
check(
  'the thrown-error answer never echoes the token or the key',
  !thrown.text.includes(RELAY_TOKEN) && !thrown.text.includes(SERVICE_KEY),
  thrown.status + ' ' + thrown.text
);

globalThis.fetch = realFetch;
console.log('');
console.log(pass + ' pass, ' + fail + ' fail');
process.exit(fail === 0 ? 0 : 1);
