/**
 * relay-agent must refuse POST calls with no token or a wrong token, and write
 * only when the Authorization bearer token matches RELAY_TOKEN.
 *
 *   node test/relay-agent.test.mjs
 *
 * No network: the Supabase REST fetch is replaced by a stub that records calls.
 */

const RELAY_TOKEN = 'relay-agent-test-token-not-real';
const env = {
  RELAY_TOKEN,
  SUPABASE_URL: 'https://project.example.test',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-test-not-real',
};
const dbCalls = [];
let handler;

globalThis.fetch = async (url, opts = {}) => {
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

const noToken = await call();
check('no token is 401 and writes nothing', noToken.status === 401 && dbCalls.length === 0, JSON.stringify(noToken));

const wrongBearer = await call({ authorization: 'Bearer wrong-token' });
check('wrong bearer token is 401 and writes nothing', wrongBearer.status === 401 && dbCalls.length === 0, JSON.stringify(wrongBearer));

const wrongScheme = await call({ authorization: 'Basic ' + RELAY_TOKEN });
check('non-bearer authorization is 401', wrongScheme.status === 401 && dbCalls.length === 0, JSON.stringify(wrongScheme));

env.RELAY_TOKEN = '';
const unset = await call({ authorization: 'Bearer ' + RELAY_TOKEN });
check('unset RELAY_TOKEN refuses with 503', unset.status === 503 && dbCalls.length === 0, JSON.stringify(unset));
env.RELAY_TOKEN = RELAY_TOKEN;

const right = await call({ authorization: 'Bearer ' + RELAY_TOKEN });
check('right bearer token is 200 and writes once', right.status === 200 && right.body.ok === true && dbCalls.length === 1, JSON.stringify(right));
check('the write goes to public.agent_events', /\/rest\/v1\/agent_events$/.test(dbCalls[0]?.url || ''), String(dbCalls[0]?.url || ''));

console.log('');
console.log(pass + ' pass, ' + fail + ' fail');
if (fail) process.exit(1);
