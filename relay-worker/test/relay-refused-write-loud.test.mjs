// Refused relay write is loud (fleet re-run). It runs the Worker from source
// with dummy env strings and a fetch stub. One rule: a POST /errors write that
// arrives with no shared RELAY_TOKEN, or with the wrong one, must be refused
// with 401, must write nothing to Supabase, and must log one loud error line.
//
//   node test/relay-refused-write-loud.test.mjs

const worker = (await import(new URL('../src/index.js', import.meta.url).href + '?fleet-refused-loud=1')).default;

const RELAY_TOKEN = 'dummy-relay-token-not-real-fleet';
const WRONG_TOKEN = 'dummy-wrong-token-not-real-fleet';
const SERVICE_KEY = 'dummy-service-key-not-real-fleet';
const SUPABASE_URL = 'https://relay-fleet-dummy.supabase.invalid';
const env = { RELAY_TOKEN, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY };

const goodRow = {
  project: 'honeycomb-relay',
  kind: 'relay_error',
  severity: 'error',
  subject: 'refused write loud probe',
  detail: { stage: 'refused write', code: 503 },
  source: 'relay-worker/test/relay-refused-write-loud.test.mjs',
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
const realError = console.error;
let calls = 0;
let errorLines = [];
function stub() {
  calls = 0;
  errorLines = [];
  globalThis.fetch = async () => {
    calls += 1;
    return { status: 201, ok: true, async text() { return JSON.stringify([{ id: 1 }]); } };
  };
  console.error = (...args) => {
    errorLines.push(args.map((part) => String(part)).join(' '));
  };
}

async function send(headers) {
  const req = new Request('https://relay.example.workers.dev/errors', {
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

function loudRefusalLogged() {
  return errorLines.some(
    (line) => /errors write refused/i.test(line) && /bad or missing token/i.test(line)
  );
}

// 1. No Authorization header at all.
stub();
const missing = await send({});
check(
  'POST /errors with no token answers 401 bad or missing token',
  missing.status === 401 && missing.body && missing.body.ok === false && missing.body.error === 'bad or missing token',
  missing.status + ' ' + missing.text
);
check('a tokenless POST /errors sends no request to Supabase', calls === 0, 'fetch calls=' + calls);
check('a tokenless POST /errors logs one loud error line naming the refusal', loudRefusalLogged(), JSON.stringify(errorLines));
check(
  'the tokenless refusal never echoes the token or the key in the log or the answer',
  !missing.text.includes(RELAY_TOKEN) &&
    !missing.text.includes(SERVICE_KEY) &&
    errorLines.every((line) => !line.includes(RELAY_TOKEN) && !line.includes(SERVICE_KEY)),
  JSON.stringify(errorLines) + ' ' + missing.text
);

// 2. A wrong token in the bearer header.
stub();
const wrong = await send({ authorization: 'Bearer ' + WRONG_TOKEN });
check(
  'POST /errors with a wrong token answers 401 bad or missing token',
  wrong.status === 401 && wrong.body && wrong.body.ok === false && wrong.body.error === 'bad or missing token',
  wrong.status + ' ' + wrong.text
);
check('a wrong-token POST /errors sends no request to Supabase', calls === 0, 'fetch calls=' + calls);
check('a wrong-token POST /errors logs one loud error line naming the refusal', loudRefusalLogged(), JSON.stringify(errorLines));
check(
  'the wrong-token refusal never echoes the token or the key in the log or the answer',
  !wrong.text.includes(WRONG_TOKEN) &&
    !wrong.text.includes(SERVICE_KEY) &&
    errorLines.every((line) => !line.includes(WRONG_TOKEN) && !line.includes(SERVICE_KEY)),
  JSON.stringify(errorLines) + ' ' + wrong.text
);

globalThis.fetch = realFetch;
console.error = realError;
console.log('');
console.log(pass + ' pass, ' + fail + ' fail');
process.exit(fail === 0 ? 0 : 1);
