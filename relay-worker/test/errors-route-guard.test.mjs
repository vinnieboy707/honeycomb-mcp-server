// GET /errors guard proof (m280). Runs the Worker from source with the repo's
// own harness and three dummy env strings, never a real secret. It proves:
//   a. no Authorization header answers 401, never 200;
//   b. a wrong bearer token answers 401, never 200;
//   c. the correct dummy bearer token leaves the Worker for the dummy
//      SUPABASE_URL and answers 200 with ok:true, or the real upstream error
//      with ok:false and the reason in the body.
//
//   node test/errors-route-guard.test.mjs              # all three checks
//   node test/errors-route-guard.test.mjs tokenless    # check a only
//   node test/errors-route-guard.test.mjs wrong-token  # check b only
//   node test/errors-route-guard.test.mjs upstream     # check c only
//
// Exit 0 = the guard holds. Exit 1 = a check failed. This file fails the gate
// if GET /errors ever answers 200 to a tokenless or wrong-token request.

import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/index.js', import.meta.url), 'utf8');
const worker = (
  await import('data:text/javascript;base64,' + Buffer.from(source, 'utf8').toString('base64'))
).default;

// Dummy strings only. None of these is a real token, key or address.
const RELAY_TOKEN = 'dummy-relay-token-not-real-m280';
const WRONG_TOKEN = 'dummy-wrong-token-not-real-m280';
const SUPABASE_URL = 'https://relay-m280-dummy.supabase.invalid';
const SUPABASE_SERVICE_ROLE_KEY = 'dummy-service-role-key-not-real-m280';
const SINCE = '2026-12-22T00:00:00Z';
const origin = 'https://relay.example.workers.dev';
const env = { RELAY_TOKEN, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY };

const wanted = (process.argv[2] || 'all').trim();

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

async function call(path, options = {}) {
  const headers = {};
  if (options.token !== undefined) headers.authorization = 'Bearer ' + options.token;
  const req = new Request(origin + path, { method: 'GET', headers });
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

const path = '/errors?since=' + encodeURIComponent(SINCE);

// a. No Authorization header must answer 401, never 200.
if (wanted === 'all' || wanted === 'tokenless') {
  const res = await call(path);
  console.log('tokenless GET /errors -> HTTP ' + res.status + ' ' + res.text);
  check(
    'GET /errors with no Authorization header answers 401, never 200',
    res.status === 401 && res.status !== 200 && res.body && res.body.ok === false,
    'HTTP ' + res.status + ' ' + res.text
  );
  check(
    'tokenless answer names the missing token',
    res.body && res.body.error === 'bad or missing token',
    res.status + ' ' + res.text
  );
}

// b. A wrong bearer token must answer 401, never 200.
if (wanted === 'all' || wanted === 'wrong-token') {
  const res = await call(path, { token: WRONG_TOKEN });
  console.log('wrong-token GET /errors -> HTTP ' + res.status + ' ' + res.text);
  check(
    'GET /errors with a wrong bearer token answers 401, never 200',
    res.status === 401 && res.status !== 200 && res.body && res.body.ok === false,
    'HTTP ' + res.status + ' ' + res.text
  );
}

// c. The correct dummy bearer token reaches the dummy SUPABASE_URL and answers
// 200 ok:true, or the real upstream error with ok:false and the reason.
if (wanted === 'all' || wanted === 'upstream') {
  const res = await call(path, { token: RELAY_TOKEN });
  console.log('dummy-token GET /errors -> HTTP ' + res.status + ' ' + res.text);
  const isOk = res.status === 200 && res.body && res.body.ok === true && typeof res.body.count === 'number';
  const isUpstreamError =
    res.status === 502 &&
    res.body &&
    res.body.ok === false &&
    typeof res.body.error === 'string' &&
    res.body.error.length > 0;
  check(
    'GET /errors with the correct dummy token answers 200 ok:true or the real upstream error (502 ok:false)',
    (isOk || isUpstreamError) && res.status !== 401,
    'HTTP ' + res.status + ' ' + res.text
  );
  check(
    'the body says which of the two happened',
    (isOk && res.body.table && typeof res.body.errors !== 'undefined') ||
      (isUpstreamError && /unreachable|http |read failed|no Supabase key|SUPABASE_URL/.test(res.body.error)),
    res.status + ' ' + res.text
  );
  check(
    'the dummy key is never echoed in the answer',
    !String(res.text).includes(SUPABASE_SERVICE_ROLE_KEY),
    res.status + ' ' + res.text
  );
}

if (!['all', 'tokenless', 'wrong-token', 'upstream'].includes(wanted)) {
  fail += 1;
  console.log('  FAIL unknown check name: ' + wanted + ' (use all, tokenless, wrong-token or upstream)');
}

console.log('');
console.log(pass + ' pass, ' + fail + ' fail');
process.exit(fail === 0 ? 0 : 1);
