// Failed relay write is loud (fleet re-run). It runs the Worker from source
// with dummy env strings and a fetch stub. One rule: when Supabase returns an
// error for POST /errors, the route answers a loud 5xx with ok:false and names
// the failure. It never reports success, an id, or zero as if the write landed.
//
//   node test/relay-write-supabase-error.test.mjs

const worker = (await import(new URL('../src/index.js', import.meta.url).href + '?fleet-write-fail=1')).default;

const RELAY_TOKEN = 'dummy-relay-token-not-real-fleet';
const SERVICE_KEY = 'dummy-service-key-not-real-fleet';
const SUPABASE_URL = 'https://relay-fleet-dummy.supabase.invalid';
const env = { RELAY_TOKEN, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY };

const goodRow = {
  project: 'honeycomb-relay',
  kind: 'relay_error',
  severity: 'error',
  subject: 'failed write probe',
  detail: { stage: 'supabase error', code: 500 },
  source: 'relay-worker/test/relay-write-supabase-error.test.mjs',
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

async function postWith(handler) {
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith(SUPABASE_URL)) return handler();
    return { status: 201, ok: true, async text() { return JSON.stringify([{ id: 1 }]); } };
  };
  const req = new Request('https://relay.example.workers.dev/errors', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + RELAY_TOKEN },
    body: JSON.stringify(goodRow),
  });
  const res = await worker.fetch(req, env, {});
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch (error) {
    console.log('response is not JSON: ' + (error && error.message ? error.message : String(error)));
  }
  return { status: res.status, body, text };
}

// 1. Supabase answers 500. The route must fail loudly and must not look landed.
const refused = await postWith(async () => ({
  status: 500,
  ok: false,
  async text() { return 'insert refused: fake supabase down (key ' + SERVICE_KEY + ')'; },
}));
const refusedError = String(refused.body && refused.body.error);
check(
  'a Supabase 500 answers a 5xx, never 200',
  refused.status >= 500 && refused.status < 600 && refused.status !== 200,
  refused.status + ' ' + refused.text
);
check(
  'the failed write is never ok and carries no row id',
  refused.body && refused.body.ok === false && refused.body.id === undefined,
  refused.status + ' ' + refused.text
);
check(
  'the failed write never reports count zero as a landed write',
  refused.body && refused.body.count === undefined,
  refused.status + ' ' + refused.text
);
check(
  'the failed write names the Supabase error and redacts the service key',
  /http 500/.test(refusedError) && /insert refused/.test(refusedError) && /fake supabase down/.test(refusedError) &&
    !refused.text.includes(SERVICE_KEY) && refusedError.includes('[redacted]'),
  refused.status + ' ' + refused.text
);

// 2. Supabase fetch throws. The route must fail loudly, never report success.
const thrown = await postWith(async () => {
  throw new Error('network down for fleet write test');
});
const thrownError = String(thrown.body && thrown.body.error);
check(
  'a thrown write error answers a 5xx, never 200',
  thrown.status >= 500 && thrown.status < 600 && thrown.status !== 200,
  thrown.status + ' ' + thrown.text
);
check(
  'the thrown write error is never ok and names the failure',
  thrown.body && thrown.body.ok === false && /unreachable/.test(thrownError) && /network down/.test(thrownError),
  thrown.status + ' ' + thrown.text
);

globalThis.fetch = realFetch;
console.log('');
console.log(pass + ' pass, ' + fail + ' fail');
process.exit(fail === 0 ? 0 : 1);
