/**
 * GET /keeper must refuse with 401 when the KEEPER_TOKEN header or bearer token
 * is missing or wrong, and return ok only when it matches env.KEEPER_TOKEN.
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

const post = await call({ method: 'POST' });
check('POST /keeper is 405, not 404', post.status === 405, String(post.status));

const unset = await call({ headers: { KEEPER_TOKEN: KEEPER_TOKEN } }, { RELAY: {}, RELAY_TOKEN: RELAY_TOKEN });
check('GET /keeper is 401 when KEEPER_TOKEN is not set', unset.status === 401, String(unset.status));

console.log('');
console.log(pass + ' pass, ' + fail + ' fail');
if (fail) process.exit(1);
