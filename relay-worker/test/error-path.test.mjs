// PURPOSE: Error path proof (m289). honeycomb-mcp-server has no public.error_log writer.
// Error path proof (m289). honeycomb-mcp-server has no public.error_log writer:
// relay-worker/src/index.js only GETs error_log and relay-agent does not allow
// the table. The one real error_log client is writeError in aave-keeper-base
// src/error-log.mjs (commit 0bea432), vendored verbatim in
// test/helpers/error-log.mjs with its pacificTime helper. This test sends one
// fake error through that real client function to a fake Supabase fetch and
// asserts the row body carries project, kind, severity, subject, detail and
// source. It also guards that a failed write is reported as FAILED, never
// swallowed as ok.
//
//   node test/error-path.test.mjs

import { writeError, ERROR_COLUMNS } from './helpers/error-log.mjs';

const BASE_URL = 'https://dummy-project.supabase.invalid';
const DUMMY_KEY = 'dummy-service-key-not-real-m289';
const AT = '2026-12-22T13:00:00Z';
const env = { SUPABASE_URL: BASE_URL, SUPABASE_SERVICE_ROLE_KEY: DUMMY_KEY };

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

const input = {
  project: 'relay-worker',
  kind: 'relay-error',
  severity: 'error',
  subject: 'GET /errors failed',
  detail: { stage: 'test', code: 503 },
  source: 'relay-worker/test/error-path.test.mjs',
  readAt: AT,
};

// 1. One fake error through the real client reaches the fake Supabase.
const calls = [];
async function fakeFetch(url, init) {
  calls.push({ url: String(url), init: init || {} });
  return { status: 201, text: async () => '' };
}
const sent = await writeError(input, { env, fetchImpl: fakeFetch });
check('the real client answers ok:true for table error_log', sent.ok === true && sent.table === 'error_log', JSON.stringify(sent));
check('exactly one request left the client', calls.length === 1, 'calls=' + calls.length);
const call = calls[0] || { url: '', init: {} };
check('the request is POST to <SUPABASE_URL>/rest/v1/error_log', call.url === BASE_URL + '/rest/v1/error_log' && call.init.method === 'POST', call.url + ' ' + call.init.method);
check(
  'the request carries the dummy key in apikey and bearer headers only',
  call.init.headers &&
    call.init.headers.apikey === DUMMY_KEY &&
    call.init.headers.authorization === 'Bearer ' + DUMMY_KEY &&
    call.init.headers['content-type'] === 'application/json',
  JSON.stringify(call.init.headers)
);

let row = null;
try {
  row = JSON.parse(String(call.init.body));
} catch (error) {
  console.log('row body is not JSON: ' + (error && error.message ? error.message : String(error)));
}
check('the row body is JSON', row !== null && typeof row === 'object', String(call.init.body));
check('the row carries project', row && row.project === 'relay-worker', JSON.stringify(row && row.project));
check('the row carries kind', row && row.kind === 'relay-error', JSON.stringify(row && row.kind));
check('the row carries severity', row && row.severity === 'error', JSON.stringify(row && row.severity));
check('the row carries subject', row && row.subject === 'GET /errors failed', JSON.stringify(row && row.subject));
check(
  'the row carries detail as the input object',
  row && row.detail && row.detail.stage === 'test' && row.detail.code === 503,
  JSON.stringify(row && row.detail)
);
check('the row carries source', row && row.source === 'relay-worker/test/error-path.test.mjs', JSON.stringify(row && row.source));
check(
  'the row carries every error_log column',
  row !== null && ERROR_COLUMNS.every((name) => Object.prototype.hasOwnProperty.call(row, name)),
  JSON.stringify(Object.keys(row || {}))
);
check('the row keeps a California read time', row && row.read_at_pt === '2026-12-22 05:00:00 PST', JSON.stringify(row && row.read_at_pt));
check('the dummy key never appears in the row body', !String(call.init.body).includes(DUMMY_KEY), 'the key appeared in the row body');

// 2. A failed read or write is reported as FAILED, never swallowed as ok.
const thrown = await writeError(input, {
  env,
  fetchImpl: async () => {
    throw new Error('dummy network down');
  },
});
check(
  'a fetch that throws answers ok:false with a FAILED reason',
  thrown.ok === false && /^FAILED error_log unreachable: dummy network down/.test(thrown.reason),
  JSON.stringify(thrown)
);
const refused = await writeError(input, {
  env,
  fetchImpl: async () => ({ status: 503, text: async () => 'upstream down' }),
});
check(
  'an upstream HTTP 503 answers ok:false with a FAILED reason',
  refused.ok === false && /^FAILED error_log http 503/.test(refused.reason),
  JSON.stringify(refused)
);
const noUrl = await writeError(input, { env: {}, fetchImpl: fakeFetch });
check(
  'a missing SUPABASE_URL answers ok:false with FAILED no-url',
  noUrl.ok === false && /^FAILED no-url/.test(noUrl.reason),
  JSON.stringify(noUrl)
);
const noKey = await writeError(input, { env: { SUPABASE_URL: BASE_URL }, fetchImpl: fakeFetch });
check(
  'a missing Supabase key answers ok:false with FAILED no-key',
  noKey.ok === false && /^FAILED no-key/.test(noKey.reason),
  JSON.stringify(noKey)
);

console.log('');
console.log(pass + ' pass, ' + fail + ' fail');
process.exit(fail === 0 ? 0 : 1);
