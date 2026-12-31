// PURPOSE: GET /errors?since=<ISO>. Checks the RELAY_TOKEN bearer guard, the newest-first.
// GET /errors?since=<ISO>. Checks the RELAY_TOKEN bearer guard, the newest-first
// read from public.error_log, the cell_log fallback, and that no key leaks.
// The fake fetch stands in for Supabase REST. It fails if the route is removed,
// drops the token check, orders oldest first, or stops being read-only.
//
//   node test/errors-route.test.mjs

import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
// Load the real module so its report.js import resolves.
const worker = (await import(new URL('../src/index.js', import.meta.url).href + '?m292=1')).default;

const RELAY_TOKEN = 'relay-test-token-not-real';
const SERVICE_KEY = 'service-key-not-real';
const SINCE = '2026-12-22T01:00:00Z';
const origin = 'https://relay.example.workers.dev';
const env = {
  RELAY_TOKEN,
  SUPABASE_URL: 'https://project.supabase.example',
  SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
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
async function call(path, options = {}) {
  const headers = options.token === undefined ? {} : { authorization: 'Bearer ' + options.token };
  const req = new Request(origin + path, {
    method: options.method || 'GET',
    headers,
  });
  const res = await worker.fetch(req, options.env || env, {});
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch (error) {
    console.log('response is not JSON: ' + (error && error.message ? error.message : String(error)));
  }
  return { status: res.status, body, text };
}

// Existing routes stay up before the new route check.
const health = await call('/health');
check('health route still answers 200', health.status === 200 && health.body && health.body.ok === true, JSON.stringify(health.body));
const keeper = await call('/keeper');
check('keeper route still answers 401 with no token', keeper.status === 401, keeper.status + ' ' + keeper.text);

// No token, wrong token, wrong method.
const noToken = await call('/errors?since=' + encodeURIComponent(SINCE));
check(
  'GET /errors with no token answers 401 bad or missing token',
  noToken.status === 401 && noToken.body && noToken.body.error === 'bad or missing token',
  noToken.status + ' ' + noToken.text
);
const wrong = await call('/errors?since=' + encodeURIComponent(SINCE), { token: 'wrong-token' });
check('GET /errors with the wrong token answers 401', wrong.status === 401, wrong.status + ' ' + wrong.text);
const keeperOnly = await call('/errors?since=' + encodeURIComponent(SINCE), {
  token: 'keeper-only-token',
  env: {
    KEEPER_TOKEN: 'keeper-only-token',
    SUPABASE_URL: env.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
  },
});
check(
  'GET /errors refuses a keeper-only env token and answers 401',
  keeperOnly.status === 401 && keeperOnly.body && keeperOnly.body.error === 'bad or missing token',
  keeperOnly.status + ' ' + keeperOnly.text
);
check(
  'index.js wires path /errors to errorsRoute',
  source.includes('if (path === "/errors")') && source.includes('return await errorsRoute(req, env)'),
  'the /errors route or its handler call is missing from src/index.js'
);
const relayFn = (/function relayTokenOk[\s\S]*?\n\}/.exec(source) || [''])[0];
check(
  'relayTokenOk reads env.RELAY_TOKEN only',
  relayFn.includes('env.RELAY_TOKEN') && !relayFn.includes('env.KEEPER_TOKEN'),
  relayFn.slice(0, 160)
);
const postNoToken = await call('/errors', { method: 'POST' });
check('POST /errors with no token answers 401', postNoToken.status === 401, postNoToken.status + ' ' + postNoToken.text);
const put = await call('/errors?since=' + encodeURIComponent(SINCE), { method: 'PUT', token: RELAY_TOKEN });
check('PUT /errors answers 405 method not allowed', put.status === 405 && put.body && put.body.error === 'method not allowed', put.status + ' ' + put.text);

// since must be an ISO timestamp.
const noSince = await call('/errors', { token: RELAY_TOKEN });
check('GET /errors without since answers 400', noSince.status === 400, noSince.status + ' ' + noSince.text);
const badSince = await call('/errors?since=yesterday', { token: RELAY_TOKEN });
check(
  'GET /errors with a bad since answers 400',
  badSince.status === 400 && /ISO timestamp/.test(String(badSince.body && badSince.body.error)),
  badSince.status + ' ' + badSince.text
);

// Newest first read from public.error_log with GET only.
calls.length = 0;
fakeFetch(async () => ({
  status: 200,
  ok: true,
  async text() {
    return JSON.stringify([
      { id: 2, ts: '2026-12-22T02:00:00Z', subject: 'newer' },
      { id: 1, ts: '2026-12-22T01:30:00Z', subject: 'older' },
    ]);
  },
}));
const good = await call('/errors?since=' + encodeURIComponent(SINCE), { token: RELAY_TOKEN });
const firstCall = calls[0] || { url: '', init: {} };
check(
  'GET /errors with RELAY_TOKEN answers 200 with the row count',
  good.status === 200 && good.body && good.body.ok === true && good.body.count === 2,
  good.status + ' ' + good.text
);
check('the answer names table error_log', good.body && good.body.table === 'error_log', JSON.stringify(good.body && good.body.table));
check(
  'the answer keeps rows newest first',
  good.body && Array.isArray(good.body.errors) && good.body.errors[0].id === 2 && good.body.errors[1].id === 1,
  JSON.stringify(good.body && good.body.errors)
);
check(
  'the read asks error_log for newest first with since and a limit',
  firstCall.url.startsWith('https://project.supabase.example/rest/v1/error_log?') &&
    firstCall.url.includes('order=ts.desc') &&
    firstCall.url.includes('ts=gt.2026-12-22T01%3A00%3A00.000Z') &&
    firstCall.url.includes('limit=500'),
  firstCall.url
);
check(
  'the upstream call is GET with the key in apikey and bearer headers',
  firstCall.init.method === 'GET' &&
    firstCall.init.headers &&
    firstCall.init.headers.apikey === SERVICE_KEY &&
    firstCall.init.headers.authorization === 'Bearer ' + SERVICE_KEY,
  JSON.stringify({ method: firstCall.init.method, headers: firstCall.init.headers })
);

// Fallback to cell_log only when error_log is missing.
calls.length = 0;
fakeFetch(async (url) => {
  if (url.includes('/error_log?')) {
    return { status: 404, ok: false, async text() { return '{"code":"PGRST205","message":"Could not find the table"}'; } };
  }
  return { status: 200, ok: true, async text() { return JSON.stringify([{ id: 3, subject: 'cell row' }]); } };
});
const fallback = await call('/errors?since=' + encodeURIComponent(SINCE), { token: RELAY_TOKEN });
check(
  'missing error_log falls back to cell_log',
  fallback.status === 200 && fallback.body && fallback.body.table === 'cell_log' && fallback.body.count === 1 && calls.length === 2,
  fallback.status + ' ' + fallback.text + ' calls=' + calls.length
);

// A non-missing failure answers 502 and never reads cell_log.
calls.length = 0;
fakeFetch(async () => ({ status: 503, ok: false, async text() { return 'upstream down'; } }));
const down = await call('/errors?since=' + encodeURIComponent(SINCE), { token: RELAY_TOKEN });
check(
  'an upstream 503 answers 502 and does not fall back',
  down.status === 502 && down.body && /http 503/.test(String(down.body.error)) && calls.length === 1,
  down.status + ' ' + down.text + ' calls=' + calls.length
);

// Missing env names answer 500 with the name named, never a value.
const noUrl = await call('/errors?since=' + encodeURIComponent(SINCE), {
  token: RELAY_TOKEN,
  env: { RELAY_TOKEN, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY },
});
check(
  'missing SUPABASE_URL answers 500 and names SUPABASE_URL',
  noUrl.status === 500 && /SUPABASE_URL/.test(String(noUrl.body && noUrl.body.error)),
  noUrl.status + ' ' + noUrl.text
);
const noKey = await call('/errors?since=' + encodeURIComponent(SINCE), {
  token: RELAY_TOKEN,
  env: { RELAY_TOKEN, SUPABASE_URL: 'https://project.supabase.example' },
});
check(
  'missing Supabase key answers 500 and names the key',
  noKey.status === 500 && /no Supabase key/.test(String(noKey.body && noKey.body.error)),
  noKey.status + ' ' + noKey.text
);
const aliasKey = await call('/errors?since=' + encodeURIComponent(SINCE), {
  token: RELAY_TOKEN,
  env: { RELAY_TOKEN, SUPABASE_URL: 'https://project.supabase.example', SUPABASE_SERVICE_KEY: SERVICE_KEY },
});
check('an accepted key alias works', aliasKey.status === 200 || aliasKey.status === 502, aliasKey.status + ' ' + aliasKey.text);

// The key is never echoed in an error body.
fakeFetch(async () => ({ status: 401, ok: false, async text() { return 'bad key ' + SERVICE_KEY; } }));
const echoed = await call('/errors?since=' + encodeURIComponent(SINCE), { token: RELAY_TOKEN });
check(
  'an upstream error never echoes the key',
  echoed.status === 502 && echoed.body && !String(echoed.text).includes(SERVICE_KEY) && String(echoed.body.error).includes('[redacted]'),
  echoed.status + ' ' + echoed.text
);

globalThis.fetch = realFetch;
console.log('');
console.log(pass + ' pass, ' + fail + ' fail');
process.exit(fail === 0 ? 0 : 1);
