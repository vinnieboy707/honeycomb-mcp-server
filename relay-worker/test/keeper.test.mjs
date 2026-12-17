/**
 * GET and POST /keeper must refuse with 401 when the KEEPER_TOKEN header,
 * x-keeper-token header or bearer token is missing or wrong, and POST must
 * accept a valid keeper event when the token matches env.KEEPER_TOKEN.
 * The webhook-gateway checks cover HMAC signatures, 24 hour dedupe, 503 on a
 * store or push failure, pending retries on the 5 minute cron, and the
 * protected delivery history route.
 *
 *   node test/keeper.test.mjs
 *
 * This test fails if the token check is removed from the route.
 */

import { readFile } from 'node:fs/promises';
import { createHmac } from 'node:crypto';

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
  const puts = [];
  const kv = {
    map,
    puts,
    failGet: false,
    failPut: false,
    failPutError: 'kv put failed for test',
    async get(key) {
      if (kv.failGet) throw new Error('kv get failed for test');
      return map.has(key) ? map.get(key) : null;
    },
    async put(key, value, options) {
      if (kv.failPut) throw new Error(kv.failPutError);
      puts.push({ key, value: String(value), options: options || {} });
      map.set(key, String(value));
    },
  };
  return kv;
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

async function postKeeper(rawBody, e, headers = {}) {
  const response = await worker.fetch(
    new Request(origin + '/keeper', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: rawBody,
    }),
    e,
  );
  const type = response.headers.get('content-type') || '';
  const body = type.includes('json') ? await response.json() : await response.text();
  return { status: response.status, body: body };
}

async function getHistory(headers = {}, e) {
  const response = await worker.fetch(new Request(origin + '/keeper/history', { headers }), e);
  const type = response.headers.get('content-type') || '';
  const body = type.includes('json') ? await response.json() : await response.text();
  return { status: response.status, body: body };
}

function signBody(secret, rawBody) {
  return 'sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex');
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

/* ------------------------------------------------------- HMAC signature */

const HMAC_SECRET = 'hmac-test-secret-not-real';
const sigEnv = {
  RELAY: memoryKV(),
  RELAY_TOKEN: RELAY_TOKEN,
  KEEPER_TOKEN: KEEPER_TOKEN,
  KEEPER_HMAC_SECRET: HMAC_SECRET,
};
const sigRaw = '{\n  "event": "keeper_restart",\n  "text": "[KEEPER] signed raw body",\n  "key": "sig-good"\n}\n';
const sigGood = await postKeeper(sigRaw, sigEnv, {
  KEEPER_TOKEN: KEEPER_TOKEN,
  'x-keeper-signature': signBody(HMAC_SECRET, sigRaw),
});
check(
  'POST /keeper accepts a good HMAC signature over the raw body',
  sigGood.status === 200 && sigGood.body.ok === true && sigGood.body.deduped === false,
  JSON.stringify(sigGood),
);

const sigMissingRaw = JSON.stringify({ event: 'keeper_restart', text: 'missing signature', key: 'sig-missing' });
const sigMissing = await postKeeper(sigMissingRaw, sigEnv, { KEEPER_TOKEN: KEEPER_TOKEN });
check(
  'POST /keeper returns 401 when KEEPER_HMAC_SECRET is set and the signature is missing',
  sigMissing.status === 401 && sigMissing.body.ok === false,
  JSON.stringify(sigMissing),
);

const sigWrongRaw = JSON.stringify({ event: 'keeper_restart', text: 'wrong signature', key: 'sig-wrong' });
const sigWrong = await postKeeper(sigWrongRaw, sigEnv, {
  KEEPER_TOKEN: KEEPER_TOKEN,
  'x-keeper-signature': signBody('not-the-real-secret', sigWrongRaw),
});
check(
  'POST /keeper returns 401 for a bad HMAC signature',
  sigWrong.status === 401 && sigWrong.body.ok === false,
  JSON.stringify(sigWrong),
);

const sigTamperedRaw = sigWrongRaw.replace('wrong signature', 'tampered body');
const sigTampered = await postKeeper(sigTamperedRaw, sigEnv, {
  KEEPER_TOKEN: KEEPER_TOKEN,
  'x-keeper-signature': signBody(HMAC_SECRET, sigWrongRaw),
});
check(
  'POST /keeper returns 401 when the raw body does not match the signature',
  sigTampered.status === 401 && sigTampered.body.ok === false,
  JSON.stringify(sigTampered),
);

const sigNoTokenRaw = JSON.stringify({ event: 'keeper_restart', text: 'no token', key: 'sig-no-token' });
const sigNoToken = await postKeeper(sigNoTokenRaw, sigEnv, {
  'x-keeper-signature': signBody(HMAC_SECRET, sigNoTokenRaw),
});
check(
  'POST /keeper still needs the keeper token when a signature is valid',
  sigNoToken.status === 401,
  String(sigNoToken.status),
);

const noSecretEnv = { RELAY: memoryKV(), RELAY_TOKEN: RELAY_TOKEN, KEEPER_TOKEN: KEEPER_TOKEN };
const noSecretRaw = JSON.stringify({ event: 'keeper_restart', text: 'no secret', key: 'no-secret' });
const noSecret = await postKeeper(noSecretRaw, noSecretEnv, {
  KEEPER_TOKEN: KEEPER_TOKEN,
  'x-keeper-signature': 'sha256=' + '0'.repeat(64),
});
check(
  'POST /keeper ignores the signature header when KEEPER_HMAC_SECRET is not set',
  noSecret.status === 200 && noSecret.body.ok === true,
  JSON.stringify(noSecret),
);

/* ------------------------------------------------------------ dedupe */

const dedupeKV = memoryKV();
const dedupeEnv = {
  RELAY: dedupeKV,
  RELAY_TOKEN: RELAY_TOKEN,
  KEEPER_TOKEN: KEEPER_TOKEN,
  NTFY_TOPIC: 'keeper-dedupe-topic',
};
let pushCount = 0;
globalThis.fetch = async () => {
  pushCount += 1;
  return new Response('ok', { status: 200 });
};

const dedupeFirstRaw = JSON.stringify({ event: 'keeper_restart', text: 'first dedupe event', key: 'dedupe-key-1' });
const dedupeFirst = await postKeeper(dedupeFirstRaw, dedupeEnv, { KEEPER_TOKEN: KEEPER_TOKEN });
check(
  'dedupe miss: a first event with a key pushes once and is not deduped',
  dedupeFirst.status === 200 &&
    dedupeFirst.body.ok === true &&
    dedupeFirst.body.deduped === false &&
    dedupeFirst.body.pushed === 'sent' &&
    pushCount === 1,
  JSON.stringify({ response: dedupeFirst, pushCount }),
);

const dedupeSecond = await postKeeper(dedupeFirstRaw, dedupeEnv, { KEEPER_TOKEN: KEEPER_TOKEN });
check(
  'dedupe hit: the same key returns 200 with deduped true and sends no second push',
  dedupeSecond.status === 200 &&
    dedupeSecond.body.ok === true &&
    dedupeSecond.body.deduped === true &&
    pushCount === 1,
  JSON.stringify({ response: dedupeSecond, pushCount }),
);

const dedupeOtherRaw = JSON.stringify({ event: 'keeper_restart', text: 'other key event', key: 'dedupe-key-2' });
const dedupeOther = await postKeeper(dedupeOtherRaw, dedupeEnv, { KEEPER_TOKEN: KEEPER_TOKEN });
check(
  'dedupe miss: a different key is accepted and pushed',
  dedupeOther.status === 200 &&
    dedupeOther.body.deduped === false &&
    dedupeOther.body.pushed === 'sent' &&
    pushCount === 2,
  JSON.stringify({ response: dedupeOther, pushCount }),
);

const dedupePuts = dedupeKV.puts.filter((p) => p.key.startsWith('keeper:dedupe:') && p.options && p.options.expirationTtl === 86400);
check(
  'dedupe keys are stored in KV with a 24 hour TTL',
  dedupePuts.length >= 2,
  JSON.stringify(dedupeKV.puts.filter((p) => p.key.startsWith('keeper:dedupe:')).map((p) => p.options)),
);

const noKeyBody = JSON.stringify({ event: 'keeper_restart', text: 'body hash event' });
const noKeyFirst = await postKeeper(noKeyBody, dedupeEnv, { KEEPER_TOKEN: KEEPER_TOKEN });
const noKeySecond = await postKeeper(noKeyBody, dedupeEnv, { KEEPER_TOKEN: KEEPER_TOKEN });
check(
  'dedupe falls back to a hash of the raw body when no key is sent',
  noKeyFirst.status === 200 &&
    noKeyFirst.body.deduped === false &&
    typeof noKeyFirst.body.key === 'string' &&
    noKeyFirst.body.key.startsWith('sha256:') &&
    noKeySecond.status === 200 &&
    noKeySecond.body.deduped === true &&
    pushCount === 3,
  JSON.stringify({ first: noKeyFirst, second: noKeySecond, pushCount }),
);

globalThis.fetch = realFetch;

/* ---------------------------------------------------- temporary failure */

const failPutKV = memoryKV();
failPutKV.failPut = true;
failPutKV.failPutError = 'kv put failed near ' + KEEPER_TOKEN;
const failPutEnv = { RELAY: failPutKV, RELAY_TOKEN: RELAY_TOKEN, KEEPER_TOKEN: KEEPER_TOKEN };
const failPutRaw = JSON.stringify({ event: 'keeper_restart', text: 'kv put failure', key: 'kv-put-fail' });
const failPut = await postKeeper(failPutRaw, failPutEnv, { KEEPER_TOKEN: KEEPER_TOKEN });
check(
  'POST /keeper returns 503 when a KV write fails',
  failPut.status === 503 &&
    failPut.body.ok === false &&
    String(failPut.body.error).includes('relay store write failed'),
  JSON.stringify(failPut),
);
check(
  'the 503 error does not leak the keeper token',
  !JSON.stringify(failPut.body).includes(KEEPER_TOKEN) && JSON.stringify(failPut.body).includes('[hidden]'),
  JSON.stringify(failPut.body),
);

const failGetKV = memoryKV();
failGetKV.failGet = true;
const failGetEnv = { RELAY: failGetKV, RELAY_TOKEN: RELAY_TOKEN, KEEPER_TOKEN: KEEPER_TOKEN };
const failGetRaw = JSON.stringify({ event: 'keeper_restart', text: 'kv get failure', key: 'kv-get-fail' });
const failGet = await postKeeper(failGetRaw, failGetEnv, { KEEPER_TOKEN: KEEPER_TOKEN });
check(
  'POST /keeper returns 503 when a KV read fails',
  failGet.status === 503 &&
    failGet.body.ok === false &&
    String(failGet.body.error).includes('relay store read failed'),
  JSON.stringify(failGet),
);

/* ------------------------------------------------ retry with backoff */

const realNow = Date.now;
const realConsoleLog = console.log;
let retryClock = 1800000000000;
Date.now = () => retryClock;

const retryKV = memoryKV();
const retryEnv = {
  RELAY: retryKV,
  RELAY_TOKEN: RELAY_TOKEN,
  KEEPER_TOKEN: KEEPER_TOKEN,
  NTFY_TOPIC: 'keeper-retry-topic',
};
let retryPushCount = 0;
let retryFetchOk = false;
globalThis.fetch = async () => {
  retryPushCount += 1;
  return retryFetchOk ? new Response('ok', { status: 200 }) : new Response('no', { status: 500 });
};

const retryLogs = [];
console.log = function (line) {
  retryLogs.push(String(line));
};

async function runCronTick(targetEnv) {
  await targetEnv.RELAY.put('beat:last', JSON.stringify({ ts: retryClock, note: 'retry test' }));
  return worker.scheduled({ cron: '*/5 * * * *' }, targetEnv, { waitUntil: (p) => p });
}

const retryT0 = retryClock;
const retryRaw = JSON.stringify({ event: 'revert', text: '[KEEPER] retry schedule test', key: 'retry-key-1' });
const retryInitial = await postKeeper(retryRaw, retryEnv, { KEEPER_TOKEN: KEEPER_TOKEN });
const pendingAfterInitial = JSON.parse((await retryKV.get('keeper:pending')) || '[]');
const pendingInitialFields = pendingAfterInitial[0] || {};

retryClock = retryT0 + 30000;
await runCronTick(retryEnv);
const pushCountBeforeWait = retryPushCount;

retryClock = retryT0 + 60000;
await runCronTick(retryEnv);
const pendingAfter2 = JSON.parse((await retryKV.get('keeper:pending')) || '[]');
const pending2 = pendingAfter2[0] || {};

retryClock = retryT0 + 360000;
await runCronTick(retryEnv);
const pendingAfter3 = JSON.parse((await retryKV.get('keeper:pending')) || '[]');
const pending3 = pendingAfter3[0] || {};

retryClock = retryT0 + 2160000;
await runCronTick(retryEnv);
const pendingAfter4 = JSON.parse((await retryKV.get('keeper:pending')) || '[]');
const pending4 = pendingAfter4[0] || {};

retryClock = retryT0 + 9360000;
await runCronTick(retryEnv);
const pendingAfterFinal = JSON.parse((await retryKV.get('keeper:pending')) || '[]');
const historyAfterFinal = JSON.parse((await retryKV.get('keeper:history')) || '[]');
const pushesAfterFinal = retryPushCount;
const scheduleLogs = retryLogs.slice();

retryFetchOk = true;
retryClock = retryT0 + 9660000;
await runCronTick(retryEnv);
const pushesAfterStop = retryPushCount;

// A failed push that later succeeds on the 1 minute retry.
const retryOkKV = memoryKV();
const retryOkEnv = {
  RELAY: retryOkKV,
  RELAY_TOKEN: RELAY_TOKEN,
  KEEPER_TOKEN: KEEPER_TOKEN,
  NTFY_TOPIC: 'keeper-retry-ok-topic',
};
retryFetchOk = false;
retryClock = retryT0;
const retryOkInitial = await postKeeper(
  JSON.stringify({ event: 'keeper_down', text: '[KEEPER] retry succeeds', key: 'retry-ok-1' }),
  retryOkEnv,
  { KEEPER_TOKEN: KEEPER_TOKEN },
);
retryFetchOk = true;
retryClock = retryT0 + 60000;
await runCronTick(retryOkEnv);
const retryOkPending = JSON.parse((await retryOkKV.get('keeper:pending')) || '[]');
const retryOkHistory = JSON.parse((await retryOkKV.get('keeper:history')) || '[]');

console.log = realConsoleLog;
globalThis.fetch = realFetch;
Date.now = realNow;

check(
  'a failed phone push returns 503 and saves the event to the pending list',
  retryInitial.status === 503 &&
    retryInitial.body.ok === false &&
    retryInitial.body.pushed === 'pending' &&
    retryInitial.body.queued === true &&
    pendingAfterInitial.length === 1 &&
    pendingInitialFields.attempts === 1 &&
    pendingInitialFields.nextAttemptAt === retryT0 + 60000,
  JSON.stringify({ response: retryInitial, pending: pendingAfterInitial }),
);

check(
  'the 5 minute cron does not retry before the 1 minute wait is over',
  pushCountBeforeWait === 1,
  'pushes ' + pushCountBeforeWait,
);

check(
  'retry 1 waits 1 minute and schedules the next retry 5 minutes later',
  retryPushCount >= 2 &&
    pending2.attempts === 2 &&
    pending2.nextAttemptAt === retryT0 + 60000 + 300000,
  JSON.stringify(pending2),
);

check(
  'retry 2 waits 5 minutes and schedules the next retry 30 minutes later',
  pending3.attempts === 3 &&
    pending3.nextAttemptAt === retryT0 + 360000 + 1800000,
  JSON.stringify(pending3),
);

check(
  'retry 3 waits 30 minutes and schedules the final retry 120 minutes later',
  pending4.attempts === 4 &&
    pending4.nextAttemptAt === retryT0 + 2160000 + 7200000,
  JSON.stringify(pending4),
);

check(
  'after the 120 minute retry fails, the delivery is marked failed with 5 attempts and leaves the pending list',
  pendingAfterFinal.length === 0 &&
    historyAfterFinal[0] &&
    historyAfterFinal[0].status === 'failed' &&
    historyAfterFinal[0].attempts === 5 &&
    pushesAfterFinal === 5,
  JSON.stringify({ pendingAfterFinal, historyAfterFinal, pushesAfterFinal }),
);

check(
  'the cron stops retrying after the final failed attempt',
  pushesAfterStop === 5 &&
    historyAfterFinal[0] &&
    historyAfterFinal[0].status === 'failed' &&
    historyAfterFinal[0].attempts === 5,
  'pushes ' + pushesAfterStop + ' history ' + JSON.stringify(historyAfterFinal[0]),
);

const parsedScheduleLogs = scheduleLogs
  .map((line) => {
    try {
      return JSON.parse(line);
    } catch (e) {
      return null;
    }
  })
  .filter((row) => row && row.keeper_webhook && typeof row.keeper_webhook.attempts === 'number');
check(
  'each initial and retry push attempt is logged',
  parsedScheduleLogs.length === 5 &&
    parsedScheduleLogs.map((row) => row.keeper_webhook.attempts).join(',') === '1,2,3,4,5',
  JSON.stringify(parsedScheduleLogs),
);

check(
  'a retry that succeeds marks history sent and clears the pending list',
  retryOkInitial.status === 503 &&
    retryOkPending.length === 0 &&
    retryOkHistory[0] &&
    retryOkHistory[0].status === 'sent' &&
    retryOkHistory[0].attempts === 2,
  JSON.stringify({ initial: retryOkInitial, pending: retryOkPending, history: retryOkHistory[0] }),
);

/* ----------------------------------------------------------- history */

const historyKV = memoryKV();
const historyEnv = {
  RELAY: historyKV,
  RELAY_TOKEN: RELAY_TOKEN,
  KEEPER_TOKEN: KEEPER_TOKEN,
  NTFY_TOPIC: 'keeper-history-topic',
};
let historyClock = 1900000000000;
Date.now = () => historyClock;
globalThis.fetch = async () => new Response('ok', { status: 200 });

for (let i = 1; i <= 106; i += 1) {
  historyClock += 3600000;
  const response = await postKeeper(
    JSON.stringify({ event: 'keeper_restart', text: 'history event ' + i, key: 'hist-' + i }),
    historyEnv,
    { KEEPER_TOKEN: KEEPER_TOKEN },
  );
  if (response.status !== 200) {
    check('history setup accepted event ' + i, false, JSON.stringify(response));
  }
}

const historyNoToken = await getHistory({}, historyEnv);
check(
  'GET /keeper/history without a token is 401',
  historyNoToken.status === 401 && historyNoToken.body.ok === false,
  JSON.stringify(historyNoToken),
);

const historyWrong = await getHistory({ authorization: 'Bearer wrong-keeper-token' }, historyEnv);
check(
  'GET /keeper/history with a wrong bearer token is 401',
  historyWrong.status === 401,
  String(historyWrong.status),
);

const historyList = await getHistory({ authorization: 'Bearer ' + KEEPER_TOKEN }, historyEnv);
check(
  'GET /keeper/history with the keeper bearer token returns the newest 100 deliveries',
  historyList.status === 200 &&
    historyList.body.ok === true &&
    historyList.body.count === 100 &&
    Array.isArray(historyList.body.history) &&
    historyList.body.history.length === 100,
  JSON.stringify({ status: historyList.status, count: historyList.body && historyList.body.count }),
);

check(
  'history is newest first and each row holds time, event, key, status and attempts',
  historyList.body.history[0].key === 'hist-106' &&
    historyList.body.history[99].key === 'hist-7' &&
    historyList.body.history.every(
      (row) =>
        typeof row.time === 'string' &&
        row.event === 'keeper_restart' &&
        typeof row.key === 'string' &&
        row.status === 'sent' &&
        row.attempts === 1,
    ),
  JSON.stringify(historyList.body.history.slice(0, 2)),
);

const historyHeaderRow = await getHistory({ KEEPER_TOKEN: KEEPER_TOKEN }, historyEnv);
check(
  'GET /keeper/history accepts the KEEPER_TOKEN header',
  historyHeaderRow.status === 200 && historyHeaderRow.body.count === 100,
  String(historyHeaderRow.status),
);

const historyPost = await worker.fetch(
  new Request(origin + '/keeper/history', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + KEEPER_TOKEN },
  }),
  historyEnv,
);
check('POST /keeper/history is 405', historyPost.status === 405, String(historyPost.status));

globalThis.fetch = realFetch;
Date.now = realNow;

console.log('');
console.log(pass + ' pass, ' + fail + ' fail');
if (fail) process.exit(1);
