// PURPOSE: Relay-agent must accept POST calls only from an approved device whose Ed25519.
/**
 * relay-agent must accept POST calls only from an approved device whose Ed25519
 * signature over `${ts}.${body}` is valid, and write only the tables in its
 * allowlist. A missing, bad, stale, unknown, pending, or revoked signature is
 * refused and writes nothing.
 *
 *   node test/relay-agent.test.mjs
 *
 * No network: the Supabase device lookup and REST write are replaced by stubs.
 */

const SUPABASE_URL = 'https://project.example.test';
const SERVICE_KEY = 'service-role-test-not-real';
const env = {
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
};

const devices = new Map(); // pubkey -> {id,status,code}
const dbCalls = [];
let deviceLookup = null; // null, 'throw', or an HTTP status number
let lookupCalls = 0;
let handler;

globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.includes('/rest/v1/devices')) {
    lookupCalls += 1;
    if (deviceLookup === 'throw') throw new Error('device lookup network down');
    if (typeof deviceLookup === 'number') {
      return new Response('lookup failed', { status: deviceLookup });
    }
    const m = /pubkey=eq\.([^&]+)/.exec(u);
    const pub = m ? decodeURIComponent(m[1]) : '';
    const dev = devices.get(pub);
    return new Response(JSON.stringify(dev ? [dev] : []), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }
  dbCalls.push({ url, method: opts.method, body: opts.body });
  return new Response(JSON.stringify([{ id: 1 }]), {
    status: 201,
    headers: { 'content-type': 'application/json' },
  });
};

globalThis.Deno = {
  env: { get: (name) => env[name] },
  serve: (fn) => { handler = fn; },
};

await import('../supabase/functions/relay-agent/index.ts');

const enc = new TextEncoder();
const b64 = (buf) => Buffer.from(buf).toString('base64');

async function makeKey() {
  const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const pub = b64(await crypto.subtle.exportKey('spki', pair.publicKey));
  return { pub, priv: pair.privateKey };
}

async function sign(raw, ts, priv) {
  const sig = await crypto.subtle.sign('Ed25519', priv, enc.encode(`${ts}.${raw}`));
  return b64(sig);
}

function signedHeaders(pub, ts, sig) {
  return { 'x-device-pub': pub, 'x-chronos-ts': String(ts), 'x-chronos-sig': sig };
}

const validBody = JSON.stringify({
  table: 'agent_events',
  rows: [{ agent: 'test', severity: 'info', source: 'relay-agent.test', message: 'hello' }],
});

async function call(headers = {}, body = validBody) {
  const response = await handler(
    new Request('https://project.example.test/functions/v1/relay-agent', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body,
    }),
  );
  return { status: response.status, body: await response.json() };
}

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

const good = await makeKey();
const other = await makeKey();

// No signature at all.
const noSig = await call();
check('no signature is 401 and writes nothing', noSig.status === 401 && dbCalls.length === 0, JSON.stringify(noSig));

// The old shared bearer token must not authorize a call.
const bearerOnly = await call({ authorization: 'Bearer relay-agent-test-token-not-real' });
check('shared bearer token alone is 401 and writes nothing', bearerOnly.status === 401 && dbCalls.length === 0, JSON.stringify(bearerOnly));

// Signed by a key that is not the one named in x-device-pub.
const ts = Date.now();
const wrongKeySig = await sign(validBody, ts, other.priv);
const badSig = await call(signedHeaders(good.pub, ts, wrongKeySig));
check('bad signature is 401 and writes nothing', badSig.status === 401 && dbCalls.length === 0, JSON.stringify(badSig));

// Body changed after signing.
const goodSig = await sign(validBody, ts, good.priv);
const tamperedBody = JSON.stringify({ table: 'agent_events', rows: [{ agent: 'x', severity: 'info', source: 's', message: 'changed' }] });
const tampered = await call(signedHeaders(good.pub, ts, goodSig), tamperedBody);
check('tampered body is 401 and writes nothing', tampered.status === 401 && dbCalls.length === 0, JSON.stringify(tampered));

// Signature outside the 60 second window.
const oldTs = Date.now() - 120_000;
const oldSig = await sign(validBody, oldTs, good.priv);
const stale = await call(signedHeaders(good.pub, oldTs, oldSig));
check('stale signature is 401 and writes nothing', stale.status === 401 && dbCalls.length === 0, JSON.stringify(stale));

// Valid signature but the key is not in public.devices.
const unknown = await call(signedHeaders(good.pub, ts, goodSig));
check('unregistered device is 403 and writes nothing', unknown.status === 403 && /unknown device/.test(unknown.body.error || '') && dbCalls.length === 0, JSON.stringify(unknown));

// Valid signature, pending device.
devices.set(good.pub, { id: 'dev-pending', status: 'pending', code: 'PEND-CODE' });
const pending = await call(signedHeaders(good.pub, ts, goodSig));
check('pending device is 403 and writes nothing', pending.status === 403 && /device pending/.test(pending.body.error || '') && dbCalls.length === 0, JSON.stringify(pending));

// Valid signature, revoked device.
devices.set(good.pub, { id: 'dev-revoked', status: 'revoked', code: 'REVK-CODE' });
const revoked = await call(signedHeaders(good.pub, ts, goodSig));
check('revoked device is 403 and writes nothing', revoked.status === 403 && /device revoked/.test(revoked.body.error || '') && dbCalls.length === 0, JSON.stringify(revoked));

// Device lookup fails: refuse closed, write nothing.
devices.set(good.pub, { id: 'dev-approved', status: 'approved', code: 'GOOD-CODE' });
deviceLookup = 'throw';
const lookupThrow = await call(signedHeaders(good.pub, ts, goodSig));
check('device lookup error is 503 and writes nothing', lookupThrow.status === 503 && dbCalls.length === 0, JSON.stringify(lookupThrow));
deviceLookup = 500;
const lookup500 = await call(signedHeaders(good.pub, ts, goodSig));
check('device lookup HTTP 500 is 503 and writes nothing', lookup500.status === 503 && dbCalls.length === 0, JSON.stringify(lookup500));
deviceLookup = null;

// Missing Supabase env: refuse closed.
env.SUPABASE_URL = '';
const noEnv = await call(signedHeaders(good.pub, ts, goodSig));
check('missing Supabase env is 503 and writes nothing', noEnv.status === 503 && dbCalls.length === 0, JSON.stringify(noEnv));
env.SUPABASE_URL = SUPABASE_URL;

// Approved device with a fresh valid signature writes once.
const freshTs = Date.now();
const freshSig = await sign(validBody, freshTs, good.priv);
const right = await call(signedHeaders(good.pub, freshTs, freshSig));
check('approved device signature is 200 and writes once', right.status === 200 && right.body.ok === true && dbCalls.length === 1, JSON.stringify(right));
check('the write goes to public.agent_events', /\/rest\/v1\/agent_events$/.test(dbCalls[0]?.url || ''), String(dbCalls[0]?.url || ''));
check('the device lookup reads public.devices by pubkey', lookupCalls > 0, 'lookupCalls ' + lookupCalls);

console.log('');
console.log(pass + ' pass, ' + fail + ' fail');
if (fail) process.exit(1);
