// POST /errors write door (m290). Runs the Worker from source with dummy env
// strings and a fake fetch that records each request. It proves the RELAY_TOKEN
// guard, required-field validation, the 413 body cap, the 201 row id, the row
// and key header that reach Supabase, and that a Supabase failure answers 502
// with the reason, never a false ok.
//
//   node test/errors-write.test.mjs

import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/index.js', import.meta.url), 'utf8');
const worker = (
  await import('data:text/javascript;base64,' + Buffer.from(source, 'utf8').toString('base64'))
).default;

const RELAY_TOKEN = 'dummy-relay-token-not-real-m290';
const WRONG_TOKEN = 'dummy-wrong-token-not-real-m290';
const SERVICE_KEY = 'dummy-service-key-not-real-m290';
const SUPABASE_URL = 'https://relay-m290-dummy.supabase.invalid';
const origin = 'https://relay.example.workers.dev';
const env = { RELAY_TOKEN, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY };
const path = '/errors';

const goodRow = {
  project: 'honeycomb-relay',
  kind: 'relay_error',
  severity: 'error',
  subject: 'keeper heartbeat failed',
  detail: { stage: 'test', code: 503 },
  source: 'relay-worker/test/errors-write.test.mjs',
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
function fakeFetch(handler) {
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init: init || {} });
    return handler(String(url), init || {});
  };
}

async function post(options = {}) {
  const headers = {};
  if (options.token !== undefined) headers.authorization = 'Bearer ' + options.token;
  if (options.contentLength !== undefined) headers['content-length'] = String(options.contentLength);
  const body = options.body === undefined ? JSON.stringify(goodRow) : options.body;
  const req = new Request(origin + path, { method: 'POST', headers, body });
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

// 1. Token guard: no token and wrong token both answer 401, and no fetch leaves.
calls.length = 0;
fakeFetch(async () => ({ status: 201, ok: true, async text() { return JSON.stringify([{ id: 1 }]); } }));
const noToken = await post();
check(
  'POST /errors with no token answers 401 bad or missing token',
  noToken.status === 401 && noToken.body && noToken.body.ok === false && noToken.body.error === 'bad or missing token',
  noToken.status + ' ' + noToken.text
);
check('no fetch leaves the Worker on a tokenless POST', calls.length === 0, 'calls=' + calls.length);
const wrong = await post({ token: WRONG_TOKEN });
check('POST /errors with a wrong bearer token answers 401', wrong.status === 401 && wrong.body && wrong.body.ok === false, wrong.status + ' ' + wrong.text);
check('no fetch leaves the Worker on a wrong-token POST', calls.length === 0, 'calls=' + calls.length);
check('the 401 answer never echoes the token', !noToken.text.includes(RELAY_TOKEN) && !wrong.text.includes(WRONG_TOKEN), noToken.text + ' ' + wrong.text);

// 2. A body missing detail answers 400 and names detail, with no fetch.
const missingDetail = { ...goodRow };
delete missingDetail.detail;
const noDetail = await post({ token: RELAY_TOKEN, body: JSON.stringify(missingDetail) });
check(
  'POST /errors with detail missing answers 400 naming detail',
  noDetail.status === 400 && noDetail.body && noDetail.body.ok === false && /detail/.test(String(noDetail.body.error)),
  noDetail.status + ' ' + noDetail.text
);
check('no fetch leaves the Worker on a missing-field refusal', calls.length === 0, 'calls=' + calls.length);
for (const field of ['project', 'kind', 'severity', 'subject', 'source']) {
  const trimmed = { ...goodRow };
  delete trimmed[field];
  const res = await post({ token: RELAY_TOKEN, body: JSON.stringify(trimmed) });
  check(
    'POST /errors with ' + field + ' missing answers 400 naming ' + field,
    res.status === 400 && res.body && String(res.body.error).includes(field),
    res.status + ' ' + res.text
  );
}
const badSeverity = await post({ token: RELAY_TOKEN, body: JSON.stringify({ ...goodRow, severity: 'bogus' }) });
check(
  'POST /errors with a bad severity answers 400 naming severity',
  badSeverity.status === 400 && /severity/.test(String(badSeverity.body && badSeverity.body.error)),
  badSeverity.status + ' ' + badSeverity.text
);

// 3. A good body answers 201 with the row id and the recorded request carries
//    the row and the service key header.
calls.length = 0;
fakeFetch(async () => ({ status: 201, ok: true, async text() { return JSON.stringify([{ id: 77 }]); } }));
const created = await post({ token: RELAY_TOKEN });
check(
  'POST /errors with a good body answers 201 with the row id',
  created.status === 201 && created.body && created.body.ok === true && created.body.id === 77,
  created.status + ' ' + created.text
);
check('exactly one request left the Worker', calls.length === 1, 'calls=' + calls.length);
const call = calls[0] || { url: '', init: {} };
check(
  'the request is POST to <SUPABASE_URL>/rest/v1/error_log',
  call.url === SUPABASE_URL + '/rest/v1/error_log' && call.init.method === 'POST',
  call.url + ' ' + call.init.method
);
check(
  'the recorded request carries the service key in apikey and bearer headers',
  call.init.headers &&
    call.init.headers.apikey === SERVICE_KEY &&
    call.init.headers.authorization === 'Bearer ' + SERVICE_KEY &&
    call.init.headers['content-type'] === 'application/json' &&
    call.init.headers.prefer === 'return=representation',
  JSON.stringify(call.init.headers)
);
let sent = null;
try {
  sent = JSON.parse(String(call.init.body));
} catch (error) {
  console.log('request body is not JSON: ' + (error && error.message ? error.message : String(error)));
}
check(
  'the recorded row keeps project, kind, severity, subject, detail and source',
  sent !== null &&
    sent.project === goodRow.project &&
    sent.kind === goodRow.kind &&
    sent.severity === goodRow.severity &&
    sent.subject === goodRow.subject &&
    sent.detail &&
    sent.detail.stage === 'test' &&
    sent.detail.code === 503 &&
    sent.source === goodRow.source,
  JSON.stringify(sent)
);
check(
  'the recorded row also carries read_at_pt, status and signature',
  sent !== null &&
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} (PST|PDT)$/.test(String(sent.read_at_pt)) &&
    sent.status === 'new' &&
    sent.signature === 'honeycomb-relay:relay_error:keeper heartbeat failed',
  JSON.stringify(sent)
);
check(
  'the 201 answer never echoes the token or the key',
  !created.text.includes(RELAY_TOKEN) && !created.text.includes(SERVICE_KEY),
  created.status + ' ' + created.text
);

// 4. A Supabase 500 answers 502 with the reason and redacts the key.
calls.length = 0;
fakeFetch(async () => ({ status: 500, ok: false, async text() { return 'database down for key ' + SERVICE_KEY; } }));
const failed = await post({ token: RELAY_TOKEN });
check(
  'a Supabase 500 answers 502 with the reason',
  failed.status === 502 && failed.body && failed.body.ok === false && /http 500/.test(String(failed.body.error)) && /database down/.test(String(failed.body.error)),
  failed.status + ' ' + failed.text
);
check(
  'the 502 answer redacts the service key',
  !failed.text.includes(SERVICE_KEY) && String(failed.body && failed.body.error).includes('[redacted]'),
  failed.status + ' ' + failed.text
);
check('a failed write is never reported as ok', failed.body && failed.body.ok !== true && failed.body.id === undefined, failed.status + ' ' + failed.text);

// 5. A fetch that throws answers 502, never ok.
fakeFetch(async () => {
  throw new Error('dummy network down');
});
const thrown = await post({ token: RELAY_TOKEN });
check(
  'a fetch that throws answers 502 with the reason',
  thrown.status === 502 && thrown.body && thrown.body.ok === false && /unreachable: dummy network down/.test(String(thrown.body.error)),
  thrown.status + ' ' + thrown.text
);

// 6. A 2xx answer with no row id is a failure, never a silent ok.
fakeFetch(async () => ({ status: 201, ok: true, async text() { return JSON.stringify([{}]); } }));
const noId = await post({ token: RELAY_TOKEN });
check(
  'a 2xx answer without a row id answers 502',
  noId.status === 502 && noId.body && noId.body.ok === false && /no row id/.test(String(noId.body.error)),
  noId.status + ' ' + noId.text
);

// 7. Body cap: a body over 16384 bytes answers 413, with no fetch.
calls.length = 0;
fakeFetch(async () => ({ status: 201, ok: true, async text() { return JSON.stringify([{ id: 9 }]); } }));
const huge = JSON.stringify({ ...goodRow, detail: { blob: 'x'.repeat(17000) } });
const over = await post({ token: RELAY_TOKEN, body: huge });
check(
  'a body over the 16384 byte cap answers 413',
  over.status === 413 && over.body && over.body.ok === false && over.body.error === 'body too large',
  over.status + ' ' + over.text
);
check('no fetch leaves the Worker on an oversize POST', calls.length === 0, 'calls=' + calls.length);
const declared = await post({ token: RELAY_TOKEN, contentLength: 99999 });
check(
  'a content-length over the cap answers 413 before the body is parsed',
  declared.status === 413 && declared.body && declared.body.error === 'body too large',
  declared.status + ' ' + declared.text
);

// 8. Missing env names answer 500; bad JSON answers 400; other methods answer 405.
const noUrl = await post({ token: RELAY_TOKEN, env: { RELAY_TOKEN, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY } });
check('missing SUPABASE_URL answers 500', noUrl.status === 500 && /SUPABASE_URL/.test(String(noUrl.body && noUrl.body.error)), noUrl.status + ' ' + noUrl.text);
const noKey = await post({ token: RELAY_TOKEN, env: { RELAY_TOKEN, SUPABASE_URL } });
check('missing Supabase key answers 500', noKey.status === 500 && /no Supabase key/.test(String(noKey.body && noKey.body.error)), noKey.status + ' ' + noKey.text);
const badJson = await post({ token: RELAY_TOKEN, body: '{not json' });
check('a body that is not JSON answers 400', badJson.status === 400 && /JSON/.test(String(badJson.body && badJson.body.error)), badJson.status + ' ' + badJson.text);

globalThis.fetch = realFetch;
console.log('');
console.log(pass + ' pass, ' + fail + ' fail');
process.exit(fail === 0 ? 0 : 1);
