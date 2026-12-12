/**
 * Runs the Worker against a fake in-memory KV, a fake AI binding and a fake RPC.
 * No network, no Cloudflare account, no real token.
 *
 *   node test/fake-kv.test.mjs
 *
 * The fake list() gives back at most 3 keys per page, so the Worker must follow
 * the cursor to see every message.
 */

import { readFile } from 'node:fs/promises';

const TOKEN = 'test-token-not-real';
const AI_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const SCOUT_MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct';
const QWEN_MODEL = '@cf/qwen/qwen2.5-coder-32b-instruct';
const EMBED_MODEL = '@cf/baai/bge-base-en-v1.5';
const OPERATOR = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f';

class FakeKV {
  constructor(pageSize = 3) {
    this.map = new Map();
    this.pageSize = pageSize;
  }
  async put(key, value) {
    this.map.set(key, String(value));
  }
  async get(key) {
    return this.map.has(key) ? this.map.get(key) : null;
  }
  async list(options = {}) {
    const prefix = options.prefix || '';
    const names = [...this.map.keys()].filter((k) => k.startsWith(prefix)).sort();
    const start = options.cursor ? Number(options.cursor) : 0;
    const end = start + this.pageSize;
    return {
      keys: names.slice(start, end).map((name) => ({ name })),
      list_complete: end >= names.length,
      cursor: end >= names.length ? undefined : String(end),
    };
  }
}

// A fake Workers AI binding. It records each call so the test can look at the input.
const aiCalls = [];
const fakeAI = {
  async run(model, input) {
    aiCalls.push({ model, input });
    if (model === EMBED_MODEL) {
      const texts = Array.isArray(input.text) ? input.text : [input.text];
      if (texts.some((t) => String(t).trim() === 'explode')) throw new Error('embedding model fell over');
      return { data: texts.map(() => [0.1, 0.2, 0.3, 0.4]) };
    }
    const messages = input.messages || [];
    const last = messages[messages.length - 1] || { content: '' };
    if (String(last.content).trim() === 'explode') throw new Error('model fell over with ' + TOKEN);
    return { response: 'echo: ' + String(last.content).slice(0, 40) };
  },
};

// Load the Worker source as an ES module without a package.json.
const source = await readFile(new URL('../src/index.js', import.meta.url), 'utf8');
const worker = (
  await import('data:text/javascript;base64,' + Buffer.from(source, 'utf8').toString('base64'))
).default;

const kv = new FakeKV(3);
const env = { RELAY: kv, RELAY_TOKEN: TOKEN, AI: fakeAI };
const origin = 'https://relay.example.workers.dev';

let failures = 0;
function check(name, ok, detail) {
  if (ok) {
    console.log('PASS  ' + name);
  } else {
    failures++;
    console.log('FAIL  ' + name + (detail ? ' -> ' + detail : ''));
  }
}

async function call(path, options = {}) {
  const response = await worker.fetch(new Request(origin + path, options), env);
  const type = response.headers.get('content-type') || '';
  const body = type.includes('json') ? await response.json() : await response.text();
  return { status: response.status, body, type };
}

const auth = { authorization: 'Bearer ' + TOKEN };
const post = (path, body, headers = auth) =>
  call(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

// Freeze time so every message has its own millisecond and order is known.
let clock = 1765500000000;
Date.now = () => (clock += 1);

// 1. /health
const health = await call('/health');
check('/health is ok without a token', health.status === 200 && health.body.ok === true, JSON.stringify(health));

// 2. auth
const noToken = await call('/latest');
check('/latest without a token is 401 JSON', noToken.status === 401 && noToken.body.ok === false, JSON.stringify(noToken));
const wrongToken = await call('/latest?token=nope');
check('/latest with a wrong token is 401', wrongToken.status === 401, String(wrongToken.status));
const wrongHeader = await call('/latest', { headers: { authorization: 'Bearer nope' } });
check('/latest with a wrong bearer token is 401', wrongHeader.status === 401, String(wrongHeader.status));
const queryWrite = await post('/note', { from: 'chenzo', text: 'no header' }, {});
check('POST /note rejects a query token (writes need the header)', queryWrite.status === 401, String(queryWrite.status));
const queryWriteWithToken = await call('/note?token=' + TOKEN, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ from: 'chenzo', text: 'still no header' }),
});
check('POST /note with ?token= only is still 401', queryWriteWithToken.status === 401, String(queryWriteWithToken.status));

// 3. POST /note
const note = await post('/note', { from: 'chenzo', text: '   hello from vdizzle   ' });
check(
  'POST /note returns id, ts, from and trimmed text',
  note.status === 200 &&
    /^\d{13}-[0-9a-f]{6}$/.test(note.body.id) &&
    note.body.from === 'chenzo' &&
    note.body.text === 'hello from vdizzle' &&
    typeof note.body.ts === 'number',
  JSON.stringify(note.body)
);

const long = await post('/note', { from: 'chenzo', text: 'x'.repeat(5000) });
check('POST /note cuts text to 4000 characters', long.status === 200 && long.body.text.length === 4000, String(long.body.text && long.body.text.length));

const blank = await post('/note', { from: 'chenzo', text: '    ' });
check('POST /note rejects empty text', blank.status === 400, JSON.stringify(blank.body));
const noFrom = await post('/note', { text: 'hi' });
check('POST /note rejects a missing from', noFrom.status === 400, JSON.stringify(noFrom.body));
const badFrom = await post('/note', { from: 'mallory', text: 'hi' });
check('POST /note rejects an unknown from', badFrom.status === 400, JSON.stringify(badFrom.body));
const badJson = await call('/note', { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: 'not json' });
check('POST /note rejects a body that is not JSON', badJson.status === 400, String(badJson.status));

// 4. POST /reply
const reply = await post('/reply', { text: 'answer from buffy', from: 'chenzo' });
check('POST /reply forces from to buffy', reply.status === 200 && reply.body.from === 'buffy', JSON.stringify(reply.body));

// 5. /notes reads every page and keeps order (13 notes, 3 per page -> 5 pages)
for (let i = 1; i <= 10; i++) await post('/note', { from: i % 2 ? 'chenzo' : 'buffy', text: 'msg ' + i });

const all = await call('/notes?since=0&token=' + TOKEN);
check('GET /notes reads all 13 messages across 5 KV pages', all.status === 200 && all.body.notes.length === 13, 'got ' + all.body.notes.length);
const ordered = all.body.notes.every((n, i, arr) => i === 0 || n.ts >= arr[i - 1].ts);
check('GET /notes is oldest first', ordered, JSON.stringify(all.body.notes.map((n) => n.ts)));
check('GET /notes sets next to the last timestamp', all.body.next === all.body.notes[12].ts, String(all.body.next));

// 6. /notes?since
const cut = all.body.notes[9].ts;
const tail = await call('/notes?since=' + cut + '&token=' + TOKEN);
check(
  'GET /notes?since returns only newer messages',
  tail.status === 200 && tail.body.notes.length === 3 && tail.body.notes[0].ts > cut,
  'got ' + tail.body.notes.length
);
const badSince = await call('/notes?since=yesterday&token=' + TOKEN);
check('GET /notes rejects a bad since', badSince.status === 400, String(badSince.status));

// 7. /latest, and its 50 message limit
for (let i = 1; i <= 60; i++) await post('/note', { from: 'chenzo', text: 'bulk ' + i });
const latest = await call('/latest?token=' + TOKEN);
check('GET /latest returns 50 messages', latest.status === 200 && latest.body.notes.length === 50, 'got ' + latest.body.notes.length);
check('GET /latest is newest last', latest.body.notes[49].text === 'bulk 60', latest.body.notes[49].text);
check('GET /latest starts at bulk 11', latest.body.notes[0].text === 'bulk 11', latest.body.notes[0].text);
const latestHeader = await call('/latest', { headers: { authorization: 'Bearer ' + TOKEN } });
check('GET /latest accepts the bearer header', latestHeader.status === 200 && latestHeader.body.notes.length === 50, String(latestHeader.status));

// 8. the page
const page = await call('/?token=' + TOKEN);
check(
  'GET / returns the HTML page',
  page.status === 200 && page.type.includes('text/html') && page.body.includes('<title>Honeycomb relay</title>'),
  String(page.status)
);
check('GET / page posts to /reply and /note', page.body.includes('"/reply"') && page.body.includes('"/note"'));
const pageNoToken = await call('/');
check('GET / without a token is 401', pageNoToken.status === 401, String(pageNoToken.status));

// 9. unknown path and wrong method
const missing = await call('/nope?token=' + TOKEN);
check('GET /nope is 404 JSON', missing.status === 404 && missing.body.ok === false, String(missing.status));
const wrongMethod = await call('/note?token=' + TOKEN);
check('GET /note is 405', wrongMethod.status === 405, String(wrongMethod.status));

// 10. stored shape and key name
const storedKeys = [...kv.map.keys()].filter((k) => k.startsWith('msg:'));
check('keys use the msg: prefix and a padded timestamp', storedKeys.length === 73 && /^msg:\d{13}-[0-9a-f]{6}$/.test(storedKeys[0]), storedKeys[0]);
const storedValue = JSON.parse(kv.map.get(storedKeys[0]));
check(
  'stored value is {id, from, text, ts}',
  ['id', 'from', 'text', 'ts'].every((k) => k in storedValue),
  JSON.stringify(storedValue)
);

/* ------------------------------------------------------------ Workers AI */

// 11. /ai auth
const aiNoToken = await call('/ai', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: 'hi' }) });
check('POST /ai without a token is 401', aiNoToken.status === 401 && aiNoToken.body.ok === false, JSON.stringify(aiNoToken.body));
const aiQueryToken = await post('/ai?token=' + TOKEN, { prompt: 'hi' }, {});
check('POST /ai with ?token= only is 401', aiQueryToken.status === 401, String(aiQueryToken.status));

// 12. /ai answer
aiCalls.length = 0;
const ai = await post('/ai', { prompt: '  what is a honeycomb?  ' });
check(
  'POST /ai returns ok, model and text with the default model',
  ai.status === 200 && ai.body.ok === true && ai.body.model === AI_MODEL && typeof ai.body.text === 'string' && ai.body.text.length > 0,
  JSON.stringify(ai.body)
);
check('POST /ai uses the default model and 1200 max tokens', aiCalls[0].model === AI_MODEL && aiCalls[0].input.max_tokens === 1200, JSON.stringify(aiCalls[0] && aiCalls[0].model));
check('the default /ai model is the new llama-3.3 id', ai.body.model === '@cf/meta/llama-3.3-70b-instruct-fp8-fast', ai.body.model);
check('POST /ai sends the trimmed prompt', aiCalls[0].input.messages[0].role === 'user' && aiCalls[0].input.messages[0].content === 'what is a honeycomb?', JSON.stringify(aiCalls[0].input.messages));

// 13. /ai with a system line and a chosen model
aiCalls.length = 0;
const aiSystem = await post('/ai', { prompt: 'ping', model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', system: 'Answer in five words.' });
check(
  'POST /ai echoes the model and sends the system line',
  aiSystem.status === 200 &&
    aiSystem.body.model === '@cf/meta/llama-3.3-70b-instruct-fp8-fast' &&
    aiCalls[0].model === '@cf/meta/llama-3.3-70b-instruct-fp8-fast' &&
    aiCalls[0].input.messages[0].role === 'system' &&
    aiCalls[0].input.messages[0].content === 'Answer in five words.',
  JSON.stringify(aiSystem.body)
);

// 14. prompt cap
aiCalls.length = 0;
const aiLong = await post('/ai', { prompt: 'y'.repeat(9000) });
const sentPrompt = aiCalls[0].input.messages[aiCalls[0].input.messages.length - 1].content;
check('POST /ai cuts the prompt to 8000 characters', aiLong.status === 200 && sentPrompt.length === 8000, String(sentPrompt.length));

// 15. /ai errors
const aiEmpty = await post('/ai', { prompt: '   ' });
check('POST /ai rejects an empty prompt', aiEmpty.status === 400, JSON.stringify(aiEmpty.body));
const aiBadJson = await call('/ai', { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: 'not json' });
check('POST /ai rejects a body that is not JSON', aiBadJson.status === 400, String(aiBadJson.status));
const aiBoom = await post('/ai', { prompt: 'explode' });
check(
  'POST /ai returns 502 with ok false when the model fails',
  aiBoom.status === 502 && aiBoom.body.ok === false && String(aiBoom.body.error).includes('model fell over'),
  JSON.stringify(aiBoom.body)
);
check('POST /ai never leaks the token in an error', !JSON.stringify(aiBoom.body).includes(TOKEN), JSON.stringify(aiBoom.body));

// 16. /ai/models
const models = await call('/ai/models?token=' + TOKEN);
const modelIds = (models.body.models || []).map((m) => m.id);
check(
  'GET /ai/models lists the four ids and names the default',
  models.status === 200 &&
    models.body.default === '@cf/meta/llama-3.3-70b-instruct-fp8-fast' &&
    modelIds.length === 4 &&
    [AI_MODEL, SCOUT_MODEL, QWEN_MODEL, EMBED_MODEL].every((id) => modelIds.includes(id)) &&
    (models.body.models || []).every((m) => typeof m.note === 'string' && m.note.length > 0),
  JSON.stringify(models.body)
);
const modelsNoToken = await call('/ai/models');
check('GET /ai/models without a token is 401', modelsNoToken.status === 401, String(modelsNoToken.status));

/* ---------------------------------------------------------------- /embed */

// 17. /embed auth and shape
const embedNoToken = await call('/embed', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'hi' }) });
check('POST /embed without a token is 401', embedNoToken.status === 401, String(embedNoToken.status));

const embed = await post('/embed', { text: 'hello honeycomb' });
check(
  'POST /embed returns the vectors, model and width',
  embed.status === 200 &&
    embed.body.ok === true &&
    embed.body.model === EMBED_MODEL &&
    embed.body.count === 1 &&
    embed.body.width === 4 &&
    Array.isArray(embed.body.vectors[0]) &&
    embed.body.vectors[0].length === 4,
  JSON.stringify(embed.body)
);

const embedMany = await post('/embed', { texts: ['one', 'two'] });
check('POST /embed takes a list of texts', embedMany.status === 200 && embedMany.body.count === 2, JSON.stringify(embedMany.body && embedMany.body.count));

const embedEmpty = await post('/embed', {});
check('POST /embed rejects a body with no text', embedEmpty.status === 400, JSON.stringify(embedEmpty.body));

const embedTooMany = await post('/embed', { texts: Array.from({ length: 21 }, (_, i) => 't' + i) });
check('POST /embed rejects more than 20 texts', embedTooMany.status === 400, JSON.stringify(embedTooMany.body));

aiCalls.length = 0;
await post('/embed', { text: 'z'.repeat(5000) });
check('POST /embed cuts each text to 4000 characters', aiCalls[0].input.text[0].length === 4000, String(aiCalls[0].input.text[0].length));

const embedBoom = await post('/embed', { text: 'explode' });
check('POST /embed returns 502 when the model fails', embedBoom.status === 502 && embedBoom.body.ok === false, JSON.stringify(embedBoom.body));

/* ---------------------------------------------------------- keeper cron */

// A fake Base RPC. Every call is recorded.
let rpcMode = 'ok';
const rpcCalls = [];
globalThis.fetch = async function (url, init) {
  const body = JSON.parse(init.body);
  rpcCalls.push(body);
  const ok = (result) =>
    new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }), { status: 200, headers: { 'content-type': 'application/json' } });
  const fail = (message) =>
    new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32000, message } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  if (rpcMode === 'logs-fail' && body.method === 'eth_getLogs') return fail('query timeout');
  if (body.method === 'eth_blockNumber') return ok('0x1000');
  if (body.method === 'eth_getLogs') return ok([{ blockNumber: '0xfff' }, { blockNumber: '0xffe' }]);
  if (body.method === 'eth_getBalance') {
    const who = String(body.params[0]).toLowerCase();
    return ok(who === OPERATOR.toLowerCase() ? '0xde0b6b3a7640000' : '0x1bc16d674ec80000');
  }
  if (body.method === 'eth_getTransactionCount') return ok('0x2a');
  return fail('unexpected method ' + body.method);
};

const lastNote = async () => {
  const latestAgain = await call('/latest?token=' + TOKEN);
  return latestAgain.body.messages[latestAgain.body.messages.length - 1];
};

// 18. scheduled on success
const countKeys = () => [...kv.map.keys()].filter((k) => k.startsWith('msg:')).length;
const before = countKeys();
rpcCalls.length = 0;
await worker.scheduled({ cron: '17 15 * * *' }, env, { waitUntil: (p) => p });
const keeper = await lastNote();
check('cron writes one new message', countKeys() === before + 1, 'keys ' + before + ' -> ' + countKeys());
check('cron message comes from buffy', keeper.from === 'buffy', keeper.from);
check(
  'cron message has block, logs, both balances and the nonce',
  keeper.text === 'keeper check: block 4096, logs 2, operator 1.000000 ETH nonce 42, owner 2.000000 ETH',
  keeper.text
);
check(
  'cron asks the RPC only for read methods',
  rpcCalls.length === 5 &&
    rpcCalls.every((c) => ['eth_blockNumber', 'eth_getLogs', 'eth_getBalance', 'eth_getTransactionCount'].includes(c.method)),
  JSON.stringify(rpcCalls.map((c) => c.method))
);
check('cron asks for logs over the last 3000 blocks', rpcCalls[1].params[0].fromBlock === '0x449' && rpcCalls[1].params[0].toBlock === '0x1000', JSON.stringify(rpcCalls[1].params));

// 19. scheduled when an RPC call fails
rpcMode = 'logs-fail';
rpcCalls.length = 0;
await worker.scheduled({ cron: '17 15 * * *' }, env, { waitUntil: (p) => p });
const failed = await lastNote();
check(
  'cron still writes a message when the RPC fails',
  failed.from === 'buffy' && failed.text.includes('keeper check failed') && failed.text.includes('eth_getLogs'),
  failed.text
);
check('the failed message names the reason and never a token', failed.text.includes('query timeout') && !failed.text.includes(TOKEN), failed.text);

console.log('');
if (failures) {
  console.log(failures + ' check(s) failed.');
  process.exit(1);
}
console.log('All checks passed.');
