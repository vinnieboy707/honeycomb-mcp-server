// PURPOSE: ReportError (m292). Sends one row to the relay's own POST /errors route with.
// reportError (m292). Sends one row to the relay's own POST /errors route with
// the RELAY_TOKEN bearer and a hard timeout. It never throws. It returns true
// only when the route answers 201. On any failure it prints one loud line to
// stderr naming the reason and the route, and returns false.
//
// Every call uses dummy bindings and a fake fetch. No real secret, no network.
//
//   node test/report-error.test.mjs

import { reportError } from '../src/report.js';

const TOKEN = 'dummy-relay-token-not-real-m292';
const env = { RELAY_TOKEN: TOKEN };
const realFetch = globalThis.fetch;
const realError = console.error;
const calls = [];
const errors = [];

function fakeFetch(handler) {
  calls.length = 0;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init: init || {} });
    return handler(String(url), init || {});
  };
}

function captureStderr() {
  errors.length = 0;
  console.error = (...args) => {
    errors.push(args.map((part) => String(part)).join(' '));
  };
}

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

async function run(err, context) {
  try {
    return { threw: false, value: await reportError(err, context) };
  } catch (error) {
    return { threw: true, value: undefined, error: error && error.message ? error.message : String(error) };
  }
}

// 1. A 201 makes reportError return true, with the row and bearer header.
captureStderr();
fakeFetch(async () => ({ status: 201, ok: true, async text() { return JSON.stringify({ ok: true, id: 12 }); } }));
const ok = await run(new Error('item broke'), { env, route: '/health', source: 'src/index.js:100' });
check('a 201 returns true and never throws', ok.threw === false && ok.value === true, JSON.stringify(ok));
check('one POST goes to the relay /errors route', calls.length === 1 && calls[0].url.endsWith('/errors') && calls[0].init.method === 'POST', JSON.stringify(calls));
check(
  'the request sends the RELAY_TOKEN bearer and JSON header',
  calls[0] && calls[0].init.headers && calls[0].init.headers.authorization === 'Bearer ' + TOKEN && calls[0].init.headers['content-type'] === 'application/json',
  JSON.stringify(calls[0] && calls[0].init.headers)
);
let row = null;
try {
  row = JSON.parse(String(calls[0] && calls[0].init.body));
} catch (error) {
  console.log('request body is not JSON: ' + (error && error.message ? error.message : String(error)));
}
check(
  'the row carries project, kind, severity, subject, detail and source',
  row !== null &&
    row.project === 'honeycomb-relay' &&
    row.kind === 'relay_error' &&
    row.severity === 'error' &&
    typeof row.subject === 'string' &&
    row.subject.includes('item broke') &&
    row.detail &&
    row.detail.route === '/health' &&
    row.detail.source === 'src/index.js:100' &&
    row.detail.message === 'item broke' &&
    row.source === 'src/index.js:100',
  JSON.stringify(row)
);
check('the successful row never echoes the token', !String(calls[0] && calls[0].init.body).includes(TOKEN), String(calls[0] && calls[0].init.body));
check('a 201 prints no loud stderr line', errors.length === 0, JSON.stringify(errors));

// 2. A 500 returns false and prints one loud line naming the reason and route.
captureStderr();
fakeFetch(async () => ({ status: 500, ok: false, async text() { return 'down'; } }));
const failed = await run(new Error('item broke'), { env, route: '/stats', source: 'src/core.js:200' });
check('a 500 returns false and never throws', failed.threw === false && failed.value === false, JSON.stringify(failed));
check(
  'a 500 prints one loud line naming HTTP 500, /errors and the route',
  errors.length === 1 && /HTTP 500/.test(errors[0]) && /\/errors/.test(errors[0]) && /route \/stats/.test(errors[0]),
  JSON.stringify(errors)
);
check('a 500 stderr line names the source', errors.length === 1 && errors[0].includes('src/core.js:200'), JSON.stringify(errors));

// 3. A timeout returns false and prints one loud line, never throws.
captureStderr();
fakeFetch(() => new Promise(() => {}));
const started = Date.now();
const timed = await run(new Error('too slow'), { env, route: '/keeper', source: 'src/index.js:600', timeoutMs: 30 });
const took = Date.now() - started;
check('a timeout returns false and never throws', timed.threw === false && timed.value === false, JSON.stringify(timed));
check('a timeout stops at the hard timeout', took < 1000, 'took ' + took + 'ms');
check(
  'a timeout prints one loud line naming timeout and the route',
  errors.length === 1 && /timeout/.test(errors[0]) && /\/errors/.test(errors[0]) && /route \/keeper/.test(errors[0]),
  JSON.stringify(errors)
);

// 4. A network throw returns false and prints one loud line, never throws.
captureStderr();
fakeFetch(async () => {
  throw new Error('network down for ' + TOKEN);
});
const thrown = await run(new Error('item broke'), { env, route: '/note', source: 'src/core.js:300' });
check('a network throw returns false and never throws', thrown.threw === false && thrown.value === false, JSON.stringify(thrown));
check(
  'a network throw prints one loud line naming the reason and the route',
  errors.length === 1 && /network down/.test(errors[0]) && /\/errors/.test(errors[0]) && /route \/note/.test(errors[0]),
  JSON.stringify(errors)
);
check('the loud line never echoes the token', errors.length === 1 && !errors[0].includes(TOKEN) && errors[0].includes('[redacted]'), JSON.stringify(errors));

// 5. A missing token is a loud failure, not a throw and not a fetch.
captureStderr();
fakeFetch(async () => ({ status: 201, ok: true, async text() { return '{}'; } }));
const noToken = await run(new Error('item broke'), { env: {}, route: '/health', source: 'src/index.js:100' });
check('a missing token returns false and never throws', noToken.threw === false && noToken.value === false, JSON.stringify(noToken));
check('a missing token sends no fetch', calls.length === 0, 'calls=' + calls.length);
check(
  'a missing token prints one loud line naming RELAY_TOKEN and /errors',
  errors.length === 1 && /RELAY_TOKEN/.test(errors[0]) && /\/errors/.test(errors[0]),
  JSON.stringify(errors)
);

globalThis.fetch = realFetch;
console.error = realError;
console.log('');
console.log(pass + ' pass, ' + fail + ' fail');
process.exit(fail === 0 ? 0 : 1);
