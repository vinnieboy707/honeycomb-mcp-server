// PURPOSE: Guard test for the POST /errors write door (m302). It runs offline from source.
// Guard test for the POST /errors write door (m302). It runs offline from source
// with dummy env strings and a fetch stub. It proves two rules:
//   1. A caller with no token header or a wrong token gets 401 and writes nothing.
//   2. A caller with the right token but a missing body or a body that is not
//      valid JSON gets a loud 400, never 200 or 500, and writes nothing.
// It fails if the token check stops refusing, or the body check turns soft.
//
//   node test/errors-write-guard.test.mjs

// Load the real module so its report.js import resolves.
const worker = (await import(new URL('../src/index.js', import.meta.url).href + '?m302=1')).default;

const RELAY_TOKEN = 'dummy-relay-token-not-real-m302';
const WRONG_TOKEN = 'dummy-wrong-token-not-real-m302';
const SERVICE_KEY = 'dummy-service-key-not-real-m302';
const SUPABASE_URL = 'https://relay-m302-dummy.supabase.invalid';
const origin = 'https://relay.example.workers.dev';
const env = { RELAY_TOKEN, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY };
const path = '/errors';

const goodRow = {
  project: 'honeycomb-relay',
  kind: 'relay_error',
  severity: 'error',
  subject: 'guard test row',
  detail: { stage: 'guard', code: 503 },
  source: 'relay-worker/test/errors-write-guard.test.mjs',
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
function fakeFetch() {
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init: init || {} });
    return { status: 201, ok: true, async text() { return JSON.stringify([{ id: 1 }]); } };
  };
}

function supabaseWrites() {
  return calls.filter((call) => call.url.startsWith(SUPABASE_URL)).length;
}

async function post(options = {}) {
  const headers = {};
  if (options.token !== undefined) headers.authorization = 'Bearer ' + options.token;
  const init = { method: 'POST', headers };
  if (options.body !== undefined) init.body = options.body;
  else if (!options.missingBody) init.body = JSON.stringify(goodRow);
  const req = new Request(origin + path, init);
  const res = await worker.fetch(req, options.env || env, {});
  const text = await res.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    console.log('response is not JSON: ' + (error && error.message ? error.message : String(error)));
  }
  return { status: res.status, body: parsed, text };
}

// 1a. No Authorization header and no token header answers 401 and writes nothing.
calls.length = 0;
fakeFetch();
const noAuth = await post();
check(
  'POST /errors with no Authorization or token header answers 401 bad or missing token',
  noAuth.status === 401 && noAuth.body && noAuth.body.ok === false && noAuth.body.error === 'bad or missing token',
  noAuth.status + ' ' + noAuth.text
);
check('no request leaves the Worker on a tokenless POST', calls.length === 0, 'calls=' + calls.length);

// 1b. A wrong bearer token answers 401 and writes nothing.
calls.length = 0;
const wrong = await post({ token: WRONG_TOKEN });
check(
  'POST /errors with a wrong bearer token answers 401 bad or missing token',
  wrong.status === 401 && wrong.body && wrong.body.ok === false && wrong.body.error === 'bad or missing token',
  wrong.status + ' ' + wrong.text
);
check('no request leaves the Worker on a wrong-token POST', calls.length === 0, 'calls=' + calls.length);
check('supabaseWrites stays 0 on a wrong-token POST', supabaseWrites() === 0, 'supabase writes=' + supabaseWrites());

// 2a. A missing body with the right token answers a loud 400, never 200 or 500.
calls.length = 0;
fakeFetch();
const noBody = await post({ token: RELAY_TOKEN, missingBody: true });
check(
  'POST /errors with a missing body and a valid token answers 400 naming JSON',
  noBody.status === 400 && noBody.body && noBody.body.ok === false && /JSON/.test(String(noBody.body.error)),
  noBody.status + ' ' + noBody.text
);
check('a missing body never answers 200 or 500', noBody.status !== 200 && noBody.status !== 500, 'status=' + noBody.status);
check('a missing body writes no Supabase row', supabaseWrites() === 0, 'supabase writes=' + supabaseWrites());

// 2b. A body that is not valid JSON with the right token answers a loud 400.
calls.length = 0;
fakeFetch();
const badJson = await post({ token: RELAY_TOKEN, body: '{not json' });
check(
  'POST /errors with invalid JSON and a valid token answers 400 naming JSON',
  badJson.status === 400 && badJson.body && badJson.body.ok === false && /JSON/.test(String(badJson.body.error)),
  badJson.status + ' ' + badJson.text
);
check('invalid JSON never answers 200 or 500', badJson.status !== 200 && badJson.status !== 500, 'status=' + badJson.status);
check('invalid JSON writes no Supabase row', supabaseWrites() === 0, 'supabase writes=' + supabaseWrites());
check(
  'the 400 answers never echo the token or the key',
  !noBody.text.includes(RELAY_TOKEN) && !badJson.text.includes(RELAY_TOKEN) && !badJson.text.includes(SERVICE_KEY),
  noBody.text + ' ' + badJson.text
);

globalThis.fetch = realFetch;
console.log('');
console.log(pass + ' pass, ' + fail + ' fail');
process.exit(fail === 0 ? 0 : 1);
