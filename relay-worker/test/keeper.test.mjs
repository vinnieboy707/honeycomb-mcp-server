/**
 * GET and POST /keeper must refuse with 401 when the KEEPER_TOKEN header,
 * x-keeper-token header or bearer token is missing or wrong, and POST must
 * accept a valid keeper event when the token matches env.KEEPER_TOKEN.
 *
 *   node test/keeper.test.mjs
 *
 * This test fails if the token check is removed from the route.
 */

import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/index.js', import.meta.url), 'utf8');
const worker = (
  await import('data:text/javascript;base64,' + Buffer.from(source, 'utf8').toString('base64'))
).default;

const KEEPER_TOKEN = 'keeper-test-token-not-real';
const RELAY_TOKEN = 'relay-test-token-not-real';
const env = { RELAY: {}, RELAY_TOKEN: RELAY_TOKEN, KEEPER_TOKEN: KEEPER_TOKEN };
const origin = 'https://relay.example.workers.dev';

function memoryKV() {
  const map = new Map();
  return {
    async get(key) {
      return map.has(key) ? map.get(key) : null;
    },
    async put(key, value) {
      map.set(key, value);
    },
  };
}

const postEnv = { RELAY: memoryKV(), RELAY_TOKEN: RELAY_TOKEN, KEEPER_TOKEN: KEEPER_TOKEN };
const eventBody = JSON.stringify({
  event: 'keeper_restart',
  text: '[KEEPER] test: webhook path',
  key: 'webhook-test',
});

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
  if (ok) {
    pass += 1;
    console.log('PASS  ' + name);
  } else {
    fail += 1;
    console.log('FAIL  ' + name + (detail ? ' -> ' + detail : ''));
  }
}

async function call(options = {}, e = env) {
  const response = await worker.fetch(new Request(origin + '/keeper', options), e);
  const type = response.headers.get('content-type') || '';
  const body = type.includes('json') ? await response.json() : await response.text();
  return { status: response.status, body: body };
}

const noToken = await call();
check('GET /keeper without a token is 401', noToken.status === 401 && noToken.body.ok === false, JSON.stringify(noToken));

const wrongHeader = await call({ headers: { KEEPER_TOKEN: 'wrong-keeper-token' } });
check('GET /keeper with a wrong KEEPER_TOKEN header is 401', wrongHeader.status === 401, String(wrongHeader.status));

const wrongBearer = await call({ headers: { authorization: 'Bearer wrong-keeper-token' } });
check('GET /keeper with a wrong bearer token is 401', wrongBearer.status === 401, String(wrongBearer.status));

const relayToken = await call({ headers: { authorization: 'Bearer ' + RELAY_TOKEN } });
check('GET /keeper rejects the relay token', relayToken.status === 401, String(relayToken.status));

const rightHeader = await call({ headers: { KEEPER_TOKEN: KEEPER_TOKEN } });
check('GET /keeper with the right KEEPER_TOKEN header is 200 ok', rightHeader.status === 200 && rightHeader.body.ok === true, JSON.stringify(rightHeader));

const rightBearer = await call({ headers: { authorization: 'Bearer ' + KEEPER_TOKEN } });
check('GET /keeper with the right bearer token is 200 ok', rightBearer.status === 200 && rightBearer.body.ok === true, JSON.stringify(rightBearer));

const put = await call({ method: 'PUT' });
check('PUT /keeper is 405, not 404', put.status === 405, String(put.status));

const postNoToken = await call({ method: 'POST', body: eventBody }, postEnv);
check('POST /keeper without a token is 401', postNoToken.status === 401 && postNoToken.body.ok === false, JSON.stringify(postNoToken));

const postWrongHeader = await call(
  { method: 'POST', body: eventBody, headers: { KEEPER_TOKEN: 'wrong-keeper-token' } },
  postEnv,
);
check('POST /keeper with a wrong KEEPER_TOKEN header is 401', postWrongHeader.status === 401, String(postWrongHeader.status));

const postWrongBearer = await call(
  { method: 'POST', body: eventBody, headers: { authorization: 'Bearer wrong-keeper-token' } },
  postEnv,
);
check('POST /keeper with a wrong bearer token is 401', postWrongBearer.status === 401, String(postWrongBearer.status));

const postRightHeader = await call(
  { method: 'POST', body: eventBody, headers: { KEEPER_TOKEN: KEEPER_TOKEN } },
  postEnv,
);
check(
  'POST /keeper with the right KEEPER_TOKEN header is 200 ok',
  postRightHeader.status === 200 &&
    postRightHeader.body.ok === true &&
    postRightHeader.body.event === 'keeper_restart' &&
    postRightHeader.body.pushed === 'off',
  JSON.stringify(postRightHeader),
);

const postRightXHeader = await call(
  { method: 'POST', body: eventBody, headers: { 'x-keeper-token': KEEPER_TOKEN } },
  postEnv,
);
check(
  'POST /keeper with the right x-keeper-token header is 200 ok',
  postRightXHeader.status === 200 && postRightXHeader.body.ok === true,
  JSON.stringify(postRightXHeader),
);

const postRightBearer = await call(
  { method: 'POST', body: eventBody, headers: { authorization: 'Bearer ' + KEEPER_TOKEN } },
  postEnv,
);
check(
  'POST /keeper with the right bearer token is 200 ok',
  postRightBearer.status === 200 && postRightBearer.body.ok === true,
  JSON.stringify(postRightBearer),
);

const healthWarningBody = JSON.stringify({
  event: 'health_warning',
  text: '[KEEPER] test: health warning',
  key: 'health-warning-test',
});
const postHealthWarning = await call(
  { method: 'POST', body: healthWarningBody, headers: { KEEPER_TOKEN: KEEPER_TOKEN } },
  postEnv,
);
check(
  'POST /keeper accepts health_warning with the right KEEPER_TOKEN header',
  postHealthWarning.status === 200 &&
    postHealthWarning.body.ok === true &&
    postHealthWarning.body.event === 'health_warning' &&
    postHealthWarning.body.pushed === 'off',
  JSON.stringify(postHealthWarning),
);

const healthWarningAction = await call(
  {
    method: 'POST',
    body: JSON.stringify({
      event: 'health_warning',
      text: '[KEEPER] test: health warning with action',
      action: 'send',
    }),
    headers: { KEEPER_TOKEN: KEEPER_TOKEN },
  },
  postEnv,
);
check(
  'POST /keeper refuses health_warning with an action field',
  healthWarningAction.status === 400 &&
    healthWarningAction.body.ok === false &&
    String(healthWarningAction.body.error).includes('refused: this webhook reports only'),
  JSON.stringify(healthWarningAction),
);

let pushedRequest = null;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  pushedRequest = { url: String(url), headers: init && init.headers ? init.headers : {} };
  return new Response('', { status: 200 });
};
const loudEnv = { RELAY: memoryKV(), RELAY_TOKEN: RELAY_TOKEN, KEEPER_TOKEN: KEEPER_TOKEN, NTFY_TOPIC: 'health-warning-topic' };
const postHealthWarningLoud = await call(
  { method: 'POST', body: healthWarningBody, headers: { KEEPER_TOKEN: KEEPER_TOKEN } },
  loudEnv,
);
globalThis.fetch = realFetch;
check(
  'POST /keeper pushes health_warning at high priority',
  postHealthWarningLoud.status === 200 &&
    postHealthWarningLoud.body.ok === true &&
    postHealthWarningLoud.body.pushed === 'sent' &&
    pushedRequest !== null &&
    pushedRequest.headers.priority === 'high' &&
    pushedRequest.headers.tags === 'rotating_light',
  JSON.stringify({ response: postHealthWarningLoud, request: pushedRequest }),
);

const unset = await call({ headers: { KEEPER_TOKEN: KEEPER_TOKEN } }, { RELAY: {}, RELAY_TOKEN: RELAY_TOKEN });
check('GET /keeper is 401 when KEEPER_TOKEN is not set', unset.status === 401, String(unset.status));

console.log('');
console.log(pass + ' pass, ' + fail + ' fail');
if (fail) process.exit(1);
