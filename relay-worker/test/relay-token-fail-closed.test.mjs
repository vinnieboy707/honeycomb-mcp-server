// Fail-closed relay token check (fleet re-run). It runs the Worker from source
// with dummy env strings and a fetch stub. One rule: a relay write request that
// arrives with no shared RELAY_TOKEN, or with the wrong one, must be refused
// with 401 and must never reach Supabase.
//
//   node test/relay-token-fail-closed.test.mjs

const worker = (await import(new URL('../src/index.js', import.meta.url).href + '?fleet-token=1')).default;

const RELAY_TOKEN = 'dummy-relay-token-not-real-fleet';
const WRONG_TOKEN = 'dummy-wrong-token-not-real-fleet';
const SERVICE_KEY = 'dummy-service-key-not-real-fleet';
const SUPABASE_URL = 'https://relay-fleet-dummy.supabase.invalid';
const env = { RELAY_TOKEN, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY };

const goodRow = {
  project: 'honeycomb-relay',
  kind: 'relay_error',
  severity: 'error',
  subject: 'token fail-closed probe',
  detail: { stage: 'token fail closed', code: 503 },
  source: 'relay-worker/test/relay-token-fail-closed.test.mjs',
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
let calls = 0;
globalThis.fetch = async () => {
  calls += 1;
  return { status: 201, ok: true, async text() { return JSON.stringify([{ id: 1 }]); } };
};

async function send(path, headers) {
  const req = new Request('https://relay.example.workers.dev' + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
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

// 1. No Authorization header at all.
calls = 0;
const missing = await send('/errors', {});
check(
  'POST /errors with no token answers 401 bad or missing token',
  missing.status === 401 && missing.body && missing.body.ok === false && missing.body.error === 'bad or missing token',
  missing.status + ' ' + missing.text
);
check('a tokenless POST /errors sends no request to Supabase', calls === 0, 'fetch calls=' + calls);
check('the 401 answer never echoes the token', !missing.text.includes(RELAY_TOKEN), missing.text);

// 2. A wrong token in the bearer header.
calls = 0;
const wrong = await send('/errors', { authorization: 'Bearer ' + WRONG_TOKEN });
check(
  'POST /errors with a wrong token answers 401 bad or missing token',
  wrong.status === 401 && wrong.body && wrong.body.ok === false && wrong.body.error === 'bad or missing token',
  wrong.status + ' ' + wrong.text
);
check('a wrong-token POST /errors sends no request to Supabase', calls === 0, 'fetch calls=' + calls);
check('the 401 answer never echoes the wrong token', !wrong.text.includes(WRONG_TOKEN), wrong.text);

globalThis.fetch = realFetch;
console.log('');
console.log(pass + ' pass, ' + fail + ' fail');
process.exit(fail === 0 ? 0 : 1);
