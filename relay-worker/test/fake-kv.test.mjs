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
const RETIRED_AI_MODEL = '@cf/meta/llama-3.1-8b-instruct';
const SCOUT_MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct';
const QWEN_MODEL = '@cf/qwen/qwen2.5-coder-32b-instruct';
const EMBED_MODEL = '@cf/baai/bge-base-en-v1.5';
const OPERATOR = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f';
const KEEPER_LOGS = '0xb157626af1afc4438222895540fad665d97c807d';
const AAVE_POOL = '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5';
const LIQ_TOPIC = '0xe413a321e8681d831f4dbccbca790d2952b56f977908e45be37335533e005286';
const POOL_CBZEC = '0xe7030be388b8e247abe0c9fa876673e83fbcbd3c';
const POOL_CBHYPE = '0xd80f5c0c76818cc52f0056d51713facc12311bc2';
const POOL_FAR = '0x00000000000000000000000000000000000000c2';
const TOKEN_ZEC = '0xb2000000000000000000008501b13360000cb2ec';
const TOKEN_HYPE = '0xb200000000000000000000451d033a5000cb479e';
const TOKEN_FAR = '0x00000000000000000000000000000000000000a2';
const TOKEN_THIN = '0x00000000000000000000000000000000000000a1';
const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const ZEC_LABEL = 'cbZEC/USDC ' + POOL_CBZEC;
const HYPE_LABEL = 'cbHYPE/USDC ' + POOL_CBHYPE;
const SWAP_TOPIC = '0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67';
const HEAD_BLOCK = 4096;
const HEAD_TS = 1765500000; // seconds, close to the frozen clock below
const SWAP_BLOCK = 2000; // inside the hour window the fake gives
const blockTs = (n) => HEAD_TS + (n - HEAD_BLOCK) * 2;

class FakeKV {
  constructor(pageSize = 3) {
    this.map = new Map();
    this.pageSize = pageSize;
  }
  async put(key, value) {
    this.map.set(key, String(value));
  }
  async get(key) {
    if (this.throwOnGet) throw new Error('kv fell over with ' + this.map.size + ' keys');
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

// 0. strict mode: an ES module always runs strict, so this assignment throws
let strict = false;
try {
  await import('data:text/javascript,' + encodeURIComponent('strictProbeNotDeclared = 1;'));
} catch (error) {
  strict = error instanceof ReferenceError;
}
check('the Worker runs in strict mode (ES module)', strict, String(strict));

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
check('GET / page posts to /reply and /note', page.body.includes('\"/reply\"') && page.body.includes('\"/note\"'));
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
check(
  'the default /ai model is not the retired llama-3.1-8b id',
  ai.body.model !== RETIRED_AI_MODEL &&
    models.body.default !== RETIRED_AI_MODEL &&
    !modelIds.includes(RETIRED_AI_MODEL),
  'default ' + ai.body.model + '; /ai/models default ' + models.body.default + '; list ' + JSON.stringify(modelIds)
);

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

/* ---------------------------------------------------------------- alerts */

const countKeys = () => [...kv.map.keys()].filter((k) => k.startsWith('msg:')).length;
const lastNote = async () => {
  const latestAgain = await call('/latest?token=' + TOKEN);
  const list = latestAgain.body.messages;
  return list[list.length - 1];
};

// 18. /alert
const alertNoToken = await call('/alert', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'x' }) });
check('POST /alert without a token is 401', alertNoToken.status === 401, String(alertNoToken.status));

const alertKeysBefore = countKeys();
const alert = await post('/alert', { text: 'borrower 0xabc is liquidatable', key: 'b-0xabc' });
const alertNote = await lastNote();
check(
  'POST /alert stores a red level alert message',
  alert.status === 200 && alert.body.ok === true && alert.body.deduped === false && alert.body.level === 'alert',
  JSON.stringify(alert.body)
);
check(
  'the alert message carries level alert and from buffy',
  alertNote.level === 'alert' && alertNote.from === 'buffy' && alertNote.text === 'borrower 0xabc is liquidatable',
  JSON.stringify(alertNote)
);
check('the alert adds one message', countKeys() === alertKeysBefore + 1, 'keys ' + alertKeysBefore + ' -> ' + countKeys());

const alertAgain = await post('/alert', { text: 'borrower 0xabc is liquidatable', key: 'b-0xabc' });
check(
  'a second alert with the same key is deduped',
  alertAgain.status === 200 && alertAgain.body.deduped === true && countKeys() === alertKeysBefore + 1,
  JSON.stringify(alertAgain.body)
);
const alertEmpty = await post('/alert', { text: '   ' });
check('POST /alert rejects an empty text', alertEmpty.status === 400, JSON.stringify(alertEmpty.body));

// 19. /heartbeat
const beatNoToken = await call('/heartbeat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
check('POST /heartbeat without a token is 401', beatNoToken.status === 401, String(beatNoToken.status));
const beat = await post('/heartbeat', { note: 'pass 2098' });
check(
  'POST /heartbeat stores the time and the note',
  beat.status === 200 &&
    beat.body.ok === true &&
    typeof beat.body.ts === 'number' &&
    JSON.parse(kv.map.get('beat:last')).note === 'pass 2098',
  JSON.stringify(beat.body)
);

/* ---------------------------------------------------------- keeper cron */

// A fake Base RPC. Every call is recorded, with the host it went to.
const word = (hex) => String(hex).padStart(64, '0');
const addrWord = (address) => '0'.repeat(24) + String(address).slice(2).toLowerCase();
const COL = '0x0000000000000000000000000000000000000001';
const DEBT = '0x0000000000000000000000000000000000000002';
const BORROWER = '0x0000000000000000000000000000000000000003';
const liqLog = (liquidator) => ({
  topics: [LIQ_TOPIC, COL, DEBT, BORROWER],
  data: '0x' + word('1') + word('2') + addrWord(liquidator) + word('1'),
});

// Two known swap prices per pool, so the candle can be checked against a real number.
// The quote is token0, so USDC per token = 2^192 * 10^(base - quote + 6) / sqrtPriceX96^2.
const isqrt = (n) => {
  if (n < 2n) return n;
  let x = n;
  let y = (x + 1n) / 2n;
  while (y < x) {
    x = y;
    y = (x + n / x) / 2n;
  }
  return x;
};
const sqrtInverted = (price6, baseDecimals, quoteDecimals) =>
  isqrt(((1n << 192n) * 10n ** BigInt(baseDecimals + 6 - quoteDecimals)) / price6);
const SQRT_ZEC_A = sqrtInverted(700n * 1000000n, 8, 6); // 700.000000 USDC per cbZEC
const SQRT_ZEC_B = sqrtInverted(710n * 1000000n, 8, 6); // 710.000000
const SQRT_HYPE_A = sqrtInverted(60n * 1000000n, 18, 6); // 60.000000 USDC per cbHYPE
const SQRT_HYPE_B = sqrtInverted(61n * 1000000n, 18, 6); // 61.000000
const wordOf = (v) => {
  const x = v < 0n ? v + (1n << 256n) : v;
  return x.toString(16).padStart(64, '0');
};
const swapLog = (logIndex, amount0, amount1, sqrtPriceX96, poolAddress) => ({
  blockNumber: '0x' + SWAP_BLOCK.toString(16),
  logIndex: '0x' + logIndex.toString(16),
  topics: [SWAP_TOPIC, addrWord(poolAddress), addrWord(poolAddress)],
  data: '0x' + wordOf(amount0) + wordOf(amount1) + wordOf(sqrtPriceX96) + wordOf(0n) + wordOf(0n),
});

// The Dexscreener answer the hunter reads. Ranked by the 24 hour change: FAR is
// first and fails the deepest-pool rule, THIN is second and fails the liquidity
// floor, and the two real pools pass. The ethereum pair on the same token address
// must be dropped by the chain filter.
const SEARCH_PAIRS = [
  { chainId: 'base', dexId: 'uniswap', pairAddress: POOL_FAR, baseToken: { address: TOKEN_FAR, symbol: 'FAR' }, priceUsd: '1', liquidity: { usd: 500000 }, volume: { h24: 900000 }, priceChange: { h24: 60 } },
  { chainId: 'base', dexId: 'uniswap', pairAddress: '0x00000000000000000000000000000000000000c3', baseToken: { address: TOKEN_THIN, symbol: 'THIN' }, priceUsd: '1', liquidity: { usd: 40000 }, volume: { h24: 900000 }, priceChange: { h24: 50 } },
  { chainId: 'base', dexId: 'aerodrome-slipstream', pairAddress: POOL_CBZEC, baseToken: { address: TOKEN_ZEC, symbol: 'cbZEC' }, priceUsd: '720', liquidity: { usd: 687743.9 }, volume: { h24: 752484.73 }, priceChange: { h24: 20 } },
  { chainId: 'base', dexId: 'aerodrome-slipstream', pairAddress: POOL_CBHYPE, baseToken: { address: TOKEN_HYPE, symbol: 'cbHYPE' }, priceUsd: '59', liquidity: { usd: 1215661.13 }, volume: { h24: 744748.3 }, priceChange: { h24: 10 } },
  { chainId: 'ethereum', dexId: 'uniswap', pairAddress: '0x00000000000000000000000000000000000000c4', baseToken: { address: TOKEN_ZEC, symbol: 'cbZEC' }, priceUsd: '720', liquidity: { usd: 9000000 }, volume: { h24: 9000000 }, priceChange: { h24: 99 } },
];

// GeckoTerminal pools: FAR's deepest pool is not the pair Dexscreener showed.
const GECKO_POOLS = {
  [TOKEN_ZEC]: [{ attributes: { address: POOL_CBZEC, reserve_in_usd: '687743.9', name: 'cbZEC / USDC' }, relationships: { base_token: { data: { id: 'base_' + TOKEN_ZEC } } } }],
  [TOKEN_HYPE]: [{ attributes: { address: POOL_CBHYPE, reserve_in_usd: '1215661.13', name: 'cbHYPE / USDC' }, relationships: { base_token: { data: { id: 'base_' + TOKEN_HYPE } } } }],
  [TOKEN_FAR]: [{ attributes: { address: '0x00000000000000000000000000000000000000c1', reserve_in_usd: '600000', name: 'FAR / USDC' }, relationships: { base_token: { data: { id: 'base_' + TOKEN_FAR } } } }],
};

// What the two picked pools answer on chain: token0 is USDC, token1 is the token.
const POOL_META = {
  [POOL_CBZEC]: { token0: USDC, token1: TOKEN_ZEC, fee: 2000 },
  [POOL_CBHYPE]: { token0: USDC, token1: TOKEN_HYPE, fee: 2000 },
};
const TOKEN_META = {
  [USDC]: { decimals: 6 },
  [TOKEN_ZEC]: { decimals: 8 },
  [TOKEN_HYPE]: { decimals: 18 },
};

let rpcMode = 'ok';
const rpcCalls = [];
let ntfyMode = 'ok';
const ntfyCalls = [];
let resendMode = 'ok';
const resendCalls = [];
globalThis.fetch = async function (url, init) {
  const host = new URL(String(url)).host;
  if (host === 'api.resend.com') {
    resendCalls.push({ url: String(url), method: init.method, headers: init.headers || {}, body: JSON.parse(String(init.body || '{}')) });
    if (resendMode === 'throw') throw new Error('network down near the key ' + (init.headers && init.headers.authorization));
    if (resendMode === 'dup') {
      return new Response(JSON.stringify({ statusCode: 409, name: 'invalid_idempotent_request', message: 'Same idempotency key used with a different request payload.' }), { status: 409, headers: { 'content-type': 'application/json' } });
    }
    if (resendMode === 'own-only') {
      return new Response(JSON.stringify({ statusCode: 403, name: 'validation_error', message: 'You can only send testing emails to your own email address.' }), { status: 403, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify({ id: 'mail-' + resendCalls.length }), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  if (host === 'ntfy.sh') {
    ntfyCalls.push({ url: String(url), title: (init.headers && init.headers.title) || '', priority: (init.headers && init.headers.priority) || '', body: String(init.body || '') });
    if (ntfyMode === 'fail') return new Response('no', { status: 500 });
    return new Response('ok', { status: 200 });
  }
  if (host === 'api.dexscreener.com') {
    if (rpcMode === 'pick-fail') return new Response('no', { status: 500 });
    return new Response(JSON.stringify({ pairs: SEARCH_PAIRS }), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  if (host === 'api.geckoterminal.com') {
    const token = String(url).split('/tokens/')[1].split('/')[0].toLowerCase();
    // One token's lookup fails, the other one answers: a short but usable pick.
    if (rpcMode === 'partial-pick' && token === TOKEN_HYPE) return new Response('no', { status: 500 });
    return new Response(JSON.stringify({ data: GECKO_POOLS[token] || [] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  const body = JSON.parse(init.body);
  rpcCalls.push({ method: body.method, params: body.params, host });
  if (rpcMode === 'first-host-down' && host === 'base-rpc.publicnode.com') {
    return new Response('down', { status: 503 });
  }
  const ok = (result) =>
    new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }), { status: 200, headers: { 'content-type': 'application/json' } });
  const fail = (message) =>
    new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32000, message } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  if (body.method === 'eth_blockNumber') return ok('0x1000');
  if (body.method === 'eth_getBlockByNumber') {
    const tag = String(body.params[0]);
    const num = tag === 'latest' ? HEAD_BLOCK : Number(BigInt(tag));
    if (rpcMode === 'block-fail') return fail('block read failed');
    return ok({ number: '0x' + num.toString(16), timestamp: '0x' + blockTs(num).toString(16) });
  }
  if (body.method === 'eth_getLogs') {
    const filter = body.params[0];
    if (String(filter.address).toLowerCase() === KEEPER_LOGS) {
      if (rpcMode === 'logs-fail') return fail('query timeout');
      return ok([{ blockNumber: '0xfff' }, { blockNumber: '0xffe' }]);
    }
    const addr = String(filter.address).toLowerCase();
    if (addr === POOL_CBZEC.toLowerCase() || addr === POOL_CBHYPE.toLowerCase()) {
      if (rpcMode === 'pool-fail') return fail('pool query failed');
      const from = Number(BigInt(filter.fromBlock));
      const to = Number(BigInt(filter.toBlock));
      if (SWAP_BLOCK < from || SWAP_BLOCK > to) return ok([]);
      if (rpcMode === 'quiet' && addr === POOL_CBHYPE.toLowerCase()) return ok([]);
      const zec = addr === POOL_CBZEC.toLowerCase();
      const [a, b] = zec ? [SQRT_ZEC_A, SQRT_ZEC_B] : [SQRT_HYPE_A, SQRT_HYPE_B];
      const [x, y] = zec ? [1000000000n, 2000000000n] : [750000000n, 750000000n];
      return ok([
        { ...swapLog(0, -x, 0n, a, filter.address), address: filter.address },
        { ...swapLog(1, y, 0n, b, filter.address), address: filter.address },
      ]);
    }
    if (addr !== AAVE_POOL.toLowerCase()) return fail('unknown address ' + filter.address);
    if (filter.fromBlock !== '0x0') return ok([]);
    return ok([liqLog(OPERATOR), liqLog('0x00000000000000000000000000000000000000ff')]);
  }
  if (body.method === 'eth_call') {
    const to = String(body.params[0].to).toLowerCase();
    const sel = String(body.params[0].data);
    const meta = POOL_META[to];
    const token = TOKEN_META[to];
    if (sel === '0x0dfe1681' && meta) return ok('0x' + addrWord(meta.token0));
    if (sel === '0xd21220a7' && meta) return ok('0x' + addrWord(meta.token1));
    if (sel === '0xddca3f43' && meta) return ok('0x' + meta.fee.toString(16).padStart(64, '0'));
    if (sel === '0x313ce567' && token) return ok('0x' + token.decimals.toString(16).padStart(64, '0'));
    return fail('no code at ' + to + ' for ' + sel);
  }
  if (body.method === 'eth_gasPrice') return ok('0x2faf080');
  if (body.method === 'eth_getBalance') {
    const who = String(body.params[0]).toLowerCase();
    if (rpcMode === 'low-balance') return ok('0x1');
    return ok(who === OPERATOR.toLowerCase() ? '0xde0b6b3a7640000' : '0x1bc16d674ec80000');
  }
  if (body.method === 'eth_getTransactionCount') return ok('0x2a');
  return fail('unexpected method ' + body.method);
};

const runCron = async (cron) => worker.scheduled({ cron }, env, { waitUntil: (p) => p });

// 20. the watchdog with a fresh heartbeat
rpcCalls.length = 0;
const beatKeysBefore = countKeys();
await runCron('*/5 * * * *');
check('the watchdog says ok when the heartbeat is fresh', countKeys() === beatKeysBefore, 'keys ' + beatKeysBefore + ' -> ' + countKeys());

// 21. the watchdog when the keeper has gone quiet
await kv.put('beat:last', JSON.stringify({ ts: Date.now() - 20 * 60 * 1000, note: 'pass 2098' }));
const staleBefore = countKeys();
await runCron('*/5 * * * *');
const stale = await lastNote();
check(
  'the watchdog writes an alert when the heartbeat is old',
  countKeys() === staleBefore + 1 && stale.level === 'alert' && stale.text.includes('last heartbeat 20 minutes ago'),
  stale.text
);
await runCron('*/5 * * * *');
check('the watchdog does not repeat the same alert within the hour', countKeys() === staleBefore + 1, 'keys ' + countKeys());

// 22. the daily check
await kv.put('beat:last', JSON.stringify({ ts: Date.now() }));
const before = countKeys();
rpcCalls.length = 0;
const daily = await runCron('17 15 * * *');
const keeper = await lastNote();
check('cron writes one new message', countKeys() === before + 1, 'keys ' + before + ' -> ' + countKeys());
check('cron message comes from buffy', keeper.from === 'buffy', keeper.from);
check(
  'cron message has block, logs, balances, nonce, gas and liquidations',
  keeper.text === 'keeper check: block 4096, logs 2, operator 1.000000 ETH nonce 42, owner 2.000000 ETH, gas 0.05 gwei, liquidations 1',
  keeper.text
);
check('the daily run returns its message', typeof daily === 'string' && daily.startsWith('keeper check: block 4096'), daily);
check(
  'cron asks the RPC only for read methods',
  rpcCalls.every((c) => ['eth_blockNumber', 'eth_getLogs', 'eth_getBalance', 'eth_getTransactionCount', 'eth_gasPrice'].includes(c.method)),
  JSON.stringify(rpcCalls.map((c) => c.method))
);
check('cron asks for keeper logs over the last 3000 blocks', rpcCalls[1].params[0].fromBlock === '0x449' && rpcCalls[1].params[0].toBlock === '0x1000', JSON.stringify(rpcCalls[1].params));
check(
  'cron reads the Aave pool in 2000 block chunks',
  rpcCalls.filter((c) => c.method === 'eth_getLogs' && String(c.params[0].address).toLowerCase() === AAVE_POOL.toLowerCase()).length === 3,
  String(rpcCalls.length)
);

// 23. the day record and /stats
const dayKey = [...kv.map.keys()].find((k) => k.startsWith('day:'));
const dayRec = dayKey ? JSON.parse(kv.map.get(dayKey)) : null;
check(
  'the daily run writes one day record',
  dayRec && dayRec.block === 4096 && dayRec.liquidations === 1 && dayRec.assets === 1 && dayRec.chunksFailed === 0,
  JSON.stringify(dayRec)
);
const stats = await call('/stats?days=7&token=' + TOKEN);
check(
  'GET /stats returns the day record, newest first',
  stats.status === 200 && stats.body.days === 1 && stats.body.records[0].block === 4096 && stats.body.records[0].liquidations === 1,
  JSON.stringify(stats.body)
);
const statsNoToken = await call('/stats');
check('GET /stats without a token is 401', statsNoToken.status === 401, String(statsNoToken.status));

// 24. the RPC fallback
rpcMode = 'first-host-down';
rpcCalls.length = 0;
const fallback = await runCron('17 15 * * *');
const fallbackNote = await lastNote();
check(
  'the daily check falls back to the second RPC host',
  fallbackNote.text.startsWith('keeper check: block 4096') &&
    rpcCalls.filter((c) => c.host === 'mainnet.base.org').length === 9 &&
    rpcCalls.some((c) => c.host === 'base-rpc.publicnode.com'),
  fallbackNote.text + ' / ' + JSON.stringify(rpcCalls.map((c) => c.host))
);
check('the fallback run still answers with the keeper line', typeof fallback === 'string' && fallback.includes('liquidations 1'), String(fallback));

// 25. the balance guards
rpcMode = 'low-balance';
const lowBefore = countKeys();
await runCron('17 15 * * *');
const lowMessages = (await call('/latest?token=' + TOKEN)).body.messages.slice(-4);
const lowAlerts = lowMessages.filter((m) => m.level === 'alert');
check(
  'the daily check raises an alert when the operator balance is low',
  lowAlerts.some((m) => m.text.includes('operator 0.000000 ETH, under 0.000200')),
  JSON.stringify(lowAlerts.map((m) => m.text))
);
check(
  'the daily check raises an alert when the owner balance is low',
  lowAlerts.some((m) => m.text.includes('owner 0.000000 ETH, under 0.000200')),
  JSON.stringify(lowAlerts.map((m) => m.text))
);
check('the low balance alerts are new messages', countKeys() === lowBefore + 3, 'keys ' + lowBefore + ' -> ' + countKeys());

// 26. the daily check when an RPC call fails
rpcMode = 'logs-fail';
await runCron('17 15 * * *');
const failed = await lastNote();
check(
  'cron still writes a message when the RPC fails',
  failed.from === 'buffy' && failed.text.includes('keeper check failed') && failed.text.includes('eth_getLogs'),
  failed.text
);
check('the failed message names the reason and never a token', failed.text.includes('query timeout') && !failed.text.includes(TOKEN), failed.text);

// 27. the device header
const devPhone = await post('/note', { from: 'chenzo', text: 'from phone a' }, { ...auth, 'x-relay-device': 'phone-a' });
check('a note keeps the device name', devPhone.status === 200 && devPhone.body.device === 'phone-a', JSON.stringify(devPhone.body));
const devCase = await post('/note', { from: 'chenzo', text: 'case' }, { ...auth, 'x-relay-device': '  Phone-B  ' });
check('the device name is trimmed and lowercased', devCase.body.device === 'phone-b', JSON.stringify(devCase.body));
const devBad = await post('/note', { from: 'chenzo', text: 'bad' }, { ...auth, 'x-relay-device': 'phone a;<script>' });
check('a bad device name becomes unknown', devBad.body.device === 'unknown', JSON.stringify(devBad.body));
const devNone = await post('/note', { from: 'chenzo', text: 'none' });
check('a note with no device is unknown', devNone.body.device === 'unknown', JSON.stringify(devNone.body));
const devStored = JSON.parse(await kv.get('msg:' + devPhone.body.id));
check('the stored record holds the device', devStored.device === 'phone-a', JSON.stringify(devStored));
const devReply = await post('/reply', { text: 'r' }, { ...auth, 'x-relay-device': 'laptop' });
check('a reply keeps the device name', devReply.body.device === 'laptop', JSON.stringify(devReply.body));
const devAlert = await post('/alert', { text: 'a', key: 'dev-key-1' }, { ...auth, 'x-relay-device': 'phone-b' });
check('an alert keeps the device name', devAlert.status === 200 && devAlert.body.device === 'phone-b', JSON.stringify(devAlert.body));
const devAlertUnknown = await post('/alert', { text: 'no header alert', key: 'dev-key-2' });
check('an alert with no header is stamped unknown', devAlertUnknown.body.device === 'unknown', JSON.stringify(devAlertUnknown.body));
const cronAlerts = (await call('/latest?token=' + TOKEN)).body.messages.filter((m) => m.level === 'alert' && m.text.includes('under 0.000200'));
check('a cron alert is stamped worker', cronAlerts.length > 0 && cronAlerts.every((m) => m.device === 'worker'), JSON.stringify(cronAlerts.map((m) => m.device)));
const devBeat = await post('/heartbeat', { note: 'alive' }, { ...auth, 'x-relay-device': 'phone-a' });
check('a heartbeat keeps the device name', devBeat.body.device === 'phone-a', JSON.stringify(devBeat.body));
const devBeatStored = JSON.parse(await kv.get('beat:last'));
check('the stored heartbeat holds the device', devBeatStored.device === 'phone-a', JSON.stringify(devBeatStored));

// 28. the top level guard: a KV fault answers JSON 500, not an HTML page
kv.throwOnGet = true;
const broke = await call('/latest?token=' + TOKEN);
kv.throwOnGet = false;
check('a KV fault answers 500 JSON with ok false', broke.status === 500 && broke.body && broke.body.ok === false, JSON.stringify(broke));
check('the 500 body names the fault and hides the token', String(broke.body.error).includes('kv fell over') && !String(broke.body.error).includes(TOKEN), String(broke.body.error));
const afterBroke = await call('/latest?token=' + TOKEN);
check('the relay answers again after the fault', afterBroke.status === 200 && afterBroke.body.ok === true, String(afterBroke.status));

// 29. the optional push to a phone
env.NTFY_TOPIC = 'test-topic-9f3';
ntfyCalls.length = 0;
const pushedAlert = await post('/alert', { text: 'push me', key: 'push-1' });
check('a red alert is pushed when a topic is set', pushedAlert.body.pushed === 'sent', JSON.stringify(pushedAlert.body));
check(
  'the push carries the text, the title and a high priority',
  ntfyCalls.length === 1 && ntfyCalls[0].body === 'push me' && ntfyCalls[0].title === 'Honeycomb relay' && ntfyCalls[0].priority === 'high',
  JSON.stringify(ntfyCalls)
);
delete env.NTFY_TOPIC;
ntfyCalls.length = 0;
const quietAlert = await post('/alert', { text: 'no push', key: 'push-2' });
check('no topic means no push, and the note still lands', quietAlert.status === 200 && quietAlert.body.pushed === 'off' && ntfyCalls.length === 0, JSON.stringify(quietAlert.body));
env.NTFY_TOPIC = 'test-topic-9f3';
ntfyMode = 'fail';
const failedPush = await post('/alert', { text: 'push fails', key: 'push-3' });
check('a failed push does not lose the alert', failedPush.status === 200 && String(failedPush.body.pushed).startsWith('http 500'), JSON.stringify(failedPush.body));
ntfyMode = 'ok';
const badTopic = 'not a topic!';
env.NTFY_TOPIC = badTopic;
ntfyCalls.length = 0;
const badTopicAlert = await post('/alert', { text: 'bad topic', key: 'push-4' });
check('a topic with a space or a symbol is refused, not sent', badTopicAlert.body.pushed === 'off' && ntfyCalls.length === 0, JSON.stringify(badTopicAlert.body));
delete env.NTFY_TOPIC;

// 30. one structured log line per request, with no token
const logs = [];
const realLog = console.log;
console.log = function (line) { logs.push(String(line)); };
await call('/health');
console.log = realLog;
const parsed = logs.map(function (l) { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
check('each request writes one JSON line', parsed.length === 1 && parsed[0].route === '/health' && parsed[0].status === 200 && typeof parsed[0].ms === 'number', JSON.stringify(logs));
check('the log line holds no token', !JSON.stringify(parsed).includes(TOKEN), JSON.stringify(parsed));

/* ---------------------------------------------------------- candle cron */

const candleKeys = () => [...kv.map.keys()].filter((k) => k.startsWith('candle:'));
const msgKeys = () => [...kv.map.keys()].filter((k) => k.startsWith('msg:')).length;
const HOUR = new Date((Math.floor(HEAD_TS / 3600) * 3600 - 3600) * 1000).toISOString().slice(0, 19) + 'Z';

// 31. the hourly run does not touch the keeper or the watchdog work
rpcMode = 'ok';
check('no candle is written by the daily or the watchdog cron', candleKeys().length === 0, JSON.stringify(candleKeys()));

// 31b. a failed pick source writes one line and no candle
rpcMode = 'pick-fail';
const pickBefore = countKeys();
const pickRun = await runCron('7 * * * *');
const pickNotes = (await call('/latest?token=' + TOKEN)).body.messages.filter((m) => m.text.startsWith('candle pick '));
check(
  'a failed pick source writes one rpc_failed line',
  pickNotes.length === 1 && pickNotes[0].text.includes('rpc_failed') && pickNotes[0].text.includes(HOUR),
  JSON.stringify(pickNotes.map((m) => m.text))
);
check('a failed pick source writes no candle', candleKeys().length === 0, JSON.stringify(candleKeys()));
check('a failed pick source adds one note', countKeys() === pickBefore + 1, 'keys ' + pickBefore + ' -> ' + countKeys());
check('the pick failure names the source and hides the token', String(pickRun).includes('HTTP 500') && !String(pickRun).includes(TOKEN), String(pickRun));
check('the pick failure says there is nothing to reuse', String(pickRun).includes('no stored pick to reuse') && !kv.map.has('pick:last'), String(pickRun));

// 32. a failed pool read writes rpc_failed and no candle
rpcMode = 'pool-fail';
const failMsgsBefore = msgKeys();
const failRun = await runCron('7 * * * *');
const failNotes = (await call('/latest?token=' + TOKEN)).body.messages.filter((m) => m.text.startsWith('candle ') && !m.text.startsWith('candle pick '));
check(
  'a failed pool read writes one rpc_failed note per pool',
  failNotes.length === 2 && failNotes.every((m) => m.text.includes('rpc_failed') && m.text.includes(HOUR)),
  JSON.stringify(failNotes.map((m) => m.text))
);
check('a failed pool read writes no candle', candleKeys().length === 0, JSON.stringify(candleKeys()));
check('a failed pool read still answers with both lines', typeof failRun === 'string' && failRun.split(' | ').length === 2, String(failRun));
check('the failure notes are warn, not info', failNotes.every((m) => m.level === 'warn'), JSON.stringify(failNotes.map((m) => m.level)));
check('a failed pool read adds two notes', msgKeys() === failMsgsBefore + 2, 'messages ' + failMsgsBefore + ' -> ' + msgKeys());

// 33. the good run writes two candles and the matching notes
rpcMode = 'ok';
const goodMsgsBefore = msgKeys();
const goodRun = await runCron('7 * * * *');
const keys = candleKeys().sort();
check(
  'the hourly run writes one candle per pool',
  keys.length === 2 && keys[0] === 'candle:' + HOUR + ':' + POOL_CBHYPE && keys[1] === 'candle:' + HOUR + ':' + POOL_CBZEC,
  JSON.stringify(keys) + ' run: ' + goodRun
);
const candle = JSON.parse(kv.map.get('candle:' + HOUR + ':' + POOL_CBZEC));
check(
  'the candle holds open, high, low, close, volume and swaps',
  candle.open !== null && candle.high !== null && candle.low !== null && candle.close !== null && typeof candle.volume === 'number' && candle.swaps === 2,
  JSON.stringify(candle)
);
check(
  'the close is 710 USDC per cbZEC, computed from the square root',
  Math.abs(candle.close - 710) < 0.05 && Math.abs(candle.open - 700) < 0.05,
  JSON.stringify({ open: candle.open, close: candle.close })
);
check(
  'the candle is in the right direction and the high and low are right',
  candle.open > 600 && candle.open < 800 && candle.high === candle.close && candle.low === candle.open,
  JSON.stringify({ open: candle.open, high: candle.high, low: candle.low })
);
check('the volume is the USDC side summed', candle.volume === 3000, String(candle.volume));
check(
  'the candle keeps its pool, hour, fee and block range',
  candle.pool === POOL_CBZEC && candle.pair === 'cbZEC/USDC' && candle.hour === HOUR && candle.fee === 2000 && candle.fromBlock <= SWAP_BLOCK && candle.toBlock >= SWAP_BLOCK && candle.cut === false,
  JSON.stringify(candle)
);
const candleNotes = (await call('/latest?token=' + TOKEN)).body.messages.filter((m) => m.text.startsWith('candle ') && m.text.includes(HOUR) && !m.text.includes('rpc_failed'));
check('the hourly run writes one summary note per pool', candleNotes.length === 2, JSON.stringify(candleNotes.map((m) => m.text)));
check(
  'the note is one line with pool, hour, close, volume, swaps and calls',
  candleNotes.some((m) => m.text === 'candle ' + ZEC_LABEL + ' ' + HOUR + ' close ' + candle.close.toFixed(6) + ' volume 3000.000000 swaps 2 calls ' + candle.calls) &&
    candleNotes.every((m) => m.text.indexOf('\n') < 0),
  JSON.stringify(candleNotes.map((m) => m.text))
);
check('the hour is the last full hour', /^\d{4}-\d{2}-\d{2}T\d{2}:00:00Z$/.test(HOUR), HOUR);
check('the good run adds two candles and two notes', msgKeys() === goodMsgsBefore + 2 && candleKeys().length === 2, 'messages ' + goodMsgsBefore + ' -> ' + msgKeys());
const storedPick = kv.map.has('pick:last') ? JSON.parse(kv.map.get('pick:last')) : null;
check(
  'the good run keeps its pick for a later outage',
  storedPick && storedPick.picks.length === 2 && typeof storedPick.at === 'string',
  JSON.stringify(storedPick)
);

// 34. a rerun for the same hour writes nothing
const rerunBefore = countKeys();
await runCron('7 * * * *');
check('a rerun for the same hour adds no key and no note', countKeys() === rerunBefore, 'keys ' + rerunBefore + ' -> ' + countKeys());
check('a rerun keeps the same candle value', JSON.parse(kv.map.get('candle:' + HOUR + ':' + POOL_CBZEC)).close === candle.close, 'close changed');

// 35. /candles reads what the cron wrote
const noTokenCandles = await call('/candles');
check('GET /candles without a token is 401', noTokenCandles.status === 401, String(noTokenCandles.status));
const wrongCandles = await call('/candles?token=nope');
check('GET /candles with a wrong token is 401', wrongCandles.status === 401, String(wrongCandles.status));
const allCandles = await call('/candles?token=' + TOKEN);
check(
  'GET /candles returns both rows, oldest first',
  allCandles.status === 200 && allCandles.body.count === 2 && allCandles.body.candles[0].hour === HOUR && allCandles.body.candles[1].hour === HOUR,
  JSON.stringify(allCandles.body).slice(0, 200)
);
const onePool = await call('/candles?pool=' + POOL_CBHYPE + '&token=' + TOKEN);
check('GET /candles filters by pool', onePool.body.count === 1 && onePool.body.candles[0].pool === POOL_CBHYPE, JSON.stringify(onePool.body).slice(0, 200));
const byAddress = await call('/candles?pool=' + POOL_CBZEC.toUpperCase() + '&token=' + TOKEN);
check('GET /candles filters by pool address, in any case', byAddress.body.count === 1 && byAddress.body.candles[0].pool === POOL_CBZEC, JSON.stringify(byAddress.body).slice(0, 200));
const inRange = await call('/candles?from=' + HOUR + '&to=' + HOUR + '&token=' + TOKEN);
check('GET /candles filters by hour range', inRange.body.count === 2, String(inRange.body.count));
const outOfRange = await call('/candles?from=2030-01-01T00:00:00Z&token=' + TOKEN);
check('GET /candles returns nothing outside the range', outOfRange.body.count === 0, String(outOfRange.body.count));
const badFromCandle = await call('/candles?from=yesterday&token=' + TOKEN);
check(
  'GET /candles rejects a bad from',
  badFromCandle.status === 400 && String(badFromCandle.body.error).includes('from must be an hour'),
  JSON.stringify(badFromCandle.body)
);
check('GET /candles hides the token in every answer', !JSON.stringify([allCandles.body, onePool.body, badFromCandle.body]).includes(TOKEN), 'token leaked');

// 36. a picked pool with no Swap log gets a line and no row
for (const name of candleKeys()) kv.map.delete(name);
rpcMode = 'quiet';
await runCron('7 * * * *');
const quietNotes = (await call('/latest?token=' + TOKEN)).body.messages.filter((m) => m.text.includes('no swaps'));
check(
  'a pool with no Swap log writes one line and no row',
  quietNotes.length === 1 && quietNotes[0].text.includes(HYPE_LABEL) && quietNotes[0].text.includes(HOUR),
  JSON.stringify(quietNotes.map((m) => m.text))
);
check(
  'the pool with a Swap log still writes its row',
  candleKeys().length === 1 && candleKeys()[0] === 'candle:' + HOUR + ':' + POOL_CBZEC,
  JSON.stringify(candleKeys())
);

// 37. a failed pick reuses the last good pick, so the hour is not a hole
for (const name of candleKeys()) kv.map.delete(name);
const pickBeforeReuse = JSON.parse(kv.map.get('pick:last'));
rpcMode = 'pick-fail';
const reuseMsgsBefore = msgKeys();
const reuseRun = await runCron('7 * * * *');
const reusePick = (await call('/latest?token=' + TOKEN)).body.messages.filter((m) => m.text.includes('reused the pick'));
check(
  'a failed pick reuses the stored pick and says so',
  reusePick.length === 1 && reusePick[0].text.includes(pickBeforeReuse.at) && reusePick[0].text.includes('HTTP 500'),
  JSON.stringify(reusePick.map((m) => m.text)) + ' run: ' + reuseRun
);
check('the reused pick writes both candles', candleKeys().length === 2, JSON.stringify(candleKeys()));
const reuseRows = candleKeys().map((name) => JSON.parse(kv.map.get(name)));
check(
  'the reused rows say the pick was reused, with its time',
  reuseRows.length === 2 && reuseRows.every((r) => r.pick === 'reused' && r.pickStoredAt === pickBeforeReuse.at),
  JSON.stringify(reuseRows.map((r) => ({ pick: r.pick, at: r.pickStoredAt })))
);
const reuseNotes = (await call('/latest?token=' + TOKEN)).body.messages.filter(
  (m) => m.text.startsWith('candle ') && !m.text.startsWith('candle pick ') && m.text.includes('reused pick')
);
check('the per pool line says it reused the pick', reuseNotes.length === 2, JSON.stringify(reuseNotes.map((m) => m.text)));
check(
  'the reuse adds one pick line and two pool lines',
  msgKeys() === reuseMsgsBefore + 3,
  'messages ' + reuseMsgsBefore + ' -> ' + msgKeys()
);

// 38. a live pick with one token missing keeps the fuller stored pick
const fullerPick = JSON.parse(kv.map.get('pick:last'));
for (const name of candleKeys()) kv.map.delete(name);
rpcMode = 'partial-pick';
const partialMsgsBefore = msgKeys();
const partialRun = await runCron('7 * * * *');
const partialPick = JSON.parse(kv.map.get('pick:last'));
check(
  'a live pick of one pool keeps the fuller stored pick',
  partialPick.at === fullerPick.at &&
    partialPick.picks.length === 2 &&
    partialPick.picks.map((p) => p.address).sort().join() === fullerPick.picks.map((p) => p.address).sort().join(),
  JSON.stringify(partialPick)
);
check(
  'the short run says it kept the fuller pick and names its time',
  String(partialRun).includes('live pick has 1 pool, kept the fuller pick stored at ' + fullerPick.at + ' (2 pools)'),
  String(partialRun)
);
const partialRows = candleKeys().map((name) => JSON.parse(kv.map.get(name)));
check(
  'the short run still candles the pool it did pick, and says it was live',
  partialRows.length === 2 &&
    partialRows.some((r) => r.pool === POOL_CBZEC && r.pick === 'live' && r.pickStoredAt === undefined),
  JSON.stringify(partialRows.map((r) => ({ pool: r.pool, pick: r.pick, at: r.pickStoredAt })))
);
check(
  'the short run also candles the stored pool for the failed token, as reused',
  partialRows.some((r) => r.pool === POOL_CBHYPE && r.pick === 'reused' && r.pickStoredAt === fullerPick.at),
  JSON.stringify(partialRows.map((r) => ({ pool: r.pool, pick: r.pick, at: r.pickStoredAt })))
);
check(
  'the hour has a row for both pools, so the series has no hole',
  candleKeys().sort().join() === ['candle:' + HOUR + ':' + POOL_CBZEC, 'candle:' + HOUR + ':' + POOL_CBHYPE].sort().join(),
  JSON.stringify(candleKeys())
);
check(
  'the stored pool line says it reused the pick',
  String(partialRun).includes('candle ' + HYPE_LABEL + ' ' + HOUR + ' ') && String(partialRun).includes('reused pick'),
  String(partialRun)
);
check(
  'the short run adds one pick line and two pool lines',
  msgKeys() === partialMsgsBefore + 3,
  'messages ' + partialMsgsBefore + ' -> ' + msgKeys()
);

// 39. the fallback after a short pick still holds both pools
for (const name of candleKeys()) kv.map.delete(name);
rpcMode = 'pick-fail';
await runCron('7 * * * *');
const afterShort = candleKeys().map((name) => JSON.parse(kv.map.get(name)));
check(
  'a later outage reuses both pools, not the short pick',
  afterShort.length === 2 && afterShort.every((r) => r.pick === 'reused' && r.pickStoredAt === fullerPick.at),
  JSON.stringify(afterShort.map((r) => ({ pair: r.pair, pick: r.pick, at: r.pickStoredAt })))
);
rpcMode = 'ok';

// 40. the daily report by mail (Resend). A fake here; the live send is proved after the
// deploy with POST /report, which is the real counterpart of these checks.
const RESEND_KEY = 're_test_key_not_real_123';
const REPORT_ADDR = 'owner@example.com';
rpcMode = 'ok';
resendCalls.length = 0;
const quietRun = await runCron('17 15 * * *');
const quietReport = await lastNote();
check(
  'with no sender set the daily note and the return value are unchanged and no mail is sent',
  resendCalls.length === 0 &&
    quietReport.text === 'keeper check: block 4096, logs 2, operator 1.000000 ETH nonce 42, owner 2.000000 ETH, gas 0.05 gwei, liquidations 1' &&
    quietRun === quietReport.text,
  quietReport.text + ' / ' + quietRun + ' / calls ' + resendCalls.length
);
env.RESEND_API_KEY = RESEND_KEY;
check('a key alone, with no REPORT_TO, sends nothing', (await runCron('17 15 * * *'), resendCalls.length === 0), 'calls ' + resendCalls.length);
env.REPORT_TO = REPORT_ADDR;
resendCalls.length = 0;
await runCron('17 15 * * *');
const sentNote = await lastNote();
const mail = resendCalls[0];
check('with a key and an address the daily run sends one mail', resendCalls.length === 1 && mail.method === 'POST' && mail.url === 'https://api.resend.com/emails', JSON.stringify(resendCalls.map((c) => c.url)));
check('the mail goes to REPORT_TO from the Resend test sender', mail && mail.body.to.length === 1 && mail.body.to[0] === REPORT_ADDR && mail.body.from === 'Honeycomb relay <onboarding@resend.dev>', JSON.stringify(mail && mail.body.to) + ' ' + (mail && mail.body.from));
check('the mail carries the key in the header, never in the body', mail && mail.headers.authorization === 'Bearer ' + RESEND_KEY && !JSON.stringify(mail.body).includes(RESEND_KEY), JSON.stringify(mail && Object.keys(mail.headers)));
const mailDay = mail ? mail.body.subject.replace('Honeycomb relay daily report ', '') : '';
const utcDay = new Date().toISOString().slice(0, 10); // the Worker dates the record with new Date(), not the frozen Date.now
check('the daily send has an idempotency key for its UTC day and block', mail && mailDay === utcDay && mail.headers['idempotency-key'] === 'relay-report/' + utcDay + '/4096', JSON.stringify(mail && mail.headers['idempotency-key']) + ' utc ' + utcDay);
check(
  'the mail reads the real day record shape',
  mail && mail.body.text.includes('Operator: 1.000000 ETH   Owner: 2.000000 ETH') && mail.body.text.includes('Gas: 0.05 gwei') && mail.body.text.includes('Liquidations: 1   Failed ranges: 0'),
  mail && mail.body.text
);
check('one liquidation is flagged as a count, not a profit', mail && mail.body.text.includes('RESULT: 1 item(s) need a look.') && mail.body.text.includes('not a profit'), mail && mail.body.text);
check('the note says the report went', sentNote.text.endsWith(', report sent') && sentNote.text.startsWith('keeper check: block 4096'), sentNote.text);
resendMode = 'own-only';
const before403 = countKeys();
await runCron('17 15 * * *');
const note403 = await lastNote();
check('a refused send is named in the note and loses nothing', note403.text.endsWith(', report http 403') && countKeys() === before403 + 1, note403.text + ' keys ' + before403 + ' -> ' + countKeys());
resendMode = 'throw';
await runCron('17 15 * * *');
const noteThrow = await lastNote();
check('a network fault on the send says error, and the note still lands', noteThrow.text.endsWith(', report error'), noteThrow.text);
resendMode = 'dup';
await runCron('17 15 * * *');
check('a key Resend already used today reads as duplicate, not as a failure', (await lastNote()).text.endsWith(', report duplicate'), (await lastNote()).text);
resendMode = 'ok';
const allValues = [...kv.map.values()].join('\n');
check('the Resend key is never stored in KV', !allValues.includes(RESEND_KEY), 'found=' + allValues.includes(RESEND_KEY));
resendMode = 'ok';
rpcMode = 'low-balance';
resendCalls.length = 0;
await runCron('17 15 * * *');
const lowMail = resendCalls[0];
check(
  'a low balance day lists both wallets under the guard',
  lowMail && lowMail.body.text.includes('The operator holds 0.000000 ETH, under the 0.0002 ETH guard.') && lowMail.body.text.includes('The owner holds 0.000000 ETH'),
  lowMail && lowMail.body.text
);
rpcMode = 'logs-fail';
resendCalls.length = 0;
const dailyFailRun = await runCron('17 15 * * *');
const failMail = resendCalls[0];
check(
  'a failed daily check still mails a report that says it failed',
  failMail && failMail.body.text.includes('RESULT: the daily check failed') && failMail.body.text.includes('eth_getLogs') && String(dailyFailRun).endsWith(', report sent') && failMail.headers['idempotency-key'].endsWith('/failed'),
  (failMail && failMail.body.text) + ' / ' + dailyFailRun
);
rpcMode = 'ok';
env.REPORT_TO = 'not an address';
resendCalls.length = 0;
await runCron('17 15 * * *');
check('a REPORT_TO that is not one address sends nothing', resendCalls.length === 0 && !(await lastNote()).text.includes('report'), 'calls ' + resendCalls.length);
env.REPORT_TO = 'a@example.com, b@example.com';
resendCalls.length = 0;
await runCron('17 15 * * *');
check('a REPORT_TO with two addresses is refused, not split', resendCalls.length === 0 && !(await lastNote()).text.includes('report'), 'calls ' + resendCalls.length);
env.REPORT_TO = REPORT_ADDR;
env.REPORT_FROM = 'Relay <relay@mydomain.example>';
resendCalls.length = 0;
await runCron('17 15 * * *');
check('a valid REPORT_FROM replaces the test sender', resendCalls[0] && resendCalls[0].body.from === 'Relay <relay@mydomain.example>', JSON.stringify(resendCalls[0] && resendCalls[0].body.from));
env.REPORT_FROM = 'Relay <relay@mydomain.example>\r\nBcc: x@evil.example';
resendCalls.length = 0;
await runCron('17 15 * * *');
check('a REPORT_FROM with a line break falls back to the test sender', resendCalls[0] && resendCalls[0].body.from === 'Honeycomb relay <onboarding@resend.dev>', JSON.stringify(resendCalls[0] && resendCalls[0].body.from));
for (const badFrom of ['Bcc: x@e.example\r\nRelay <r@d.example>', 'a@x.example, Relay <r@d.example>', 'Relay\tX\u0000 <r@d.example>']) {
  env.REPORT_FROM = badFrom;
  resendCalls.length = 0;
  await runCron('17 15 * * *');
  check('a REPORT_FROM with a control character, a comma or a second address falls back: ' + JSON.stringify(badFrom), resendCalls[0] && resendCalls[0].body.from === 'Honeycomb relay <onboarding@resend.dev>', JSON.stringify(resendCalls[0] && resendCalls[0].body.from));
}
delete env.REPORT_FROM;

// 41. POST /report, the on-demand send and the live proof of the sender
const reportNoToken = await call('/report', { method: 'POST' });
check('POST /report without a token is 401', reportNoToken.status === 401, String(reportNoToken.status));
const reportQuery = await call('/report?token=' + TOKEN, { method: 'POST' });
check('POST /report rejects a query token (a send needs the header)', reportQuery.status === 401, String(reportQuery.status));
const reportGet = await call('/report?token=' + TOKEN);
check('GET /report is 405, not 404', reportGet.status === 405, String(reportGet.status));
resendCalls.length = 0;
const reportNow = await post('/report', {});
check('POST /report sends the newest day record now', reportNow.status === 200 && reportNow.body.sent === 'sent' && resendCalls.length === 1, JSON.stringify(reportNow.body));
check('the on-demand send has no idempotency key, so it always sends', resendCalls[0] && resendCalls[0].headers['idempotency-key'] === undefined, JSON.stringify(resendCalls[0] && resendCalls[0].headers));
const keysAfterReport = countKeys();
await post('/report', {});
check('POST /report writes nothing to KV', countKeys() === keysAfterReport, 'keys ' + keysAfterReport + ' -> ' + countKeys());
resendMode = 'own-only';
const report403 = await post('/report', {});
check('a refused send answers 502 with the reason from Resend', report403.status === 502 && report403.body.sent === 'http 403' && String(report403.body.detail).includes('own email address'), JSON.stringify(report403.body));
resendMode = 'throw';
const reportThrow = await post('/report', {});
check('a network fault answers 502 with the key scrubbed', reportThrow.status === 502 && reportThrow.body.sent === 'error' && !JSON.stringify(reportThrow.body).includes(RESEND_KEY), JSON.stringify(reportThrow.body));
resendMode = 'ok';
delete env.RESEND_API_KEY;
const reportOff = await post('/report', {});
check('POST /report with no sender set says how to turn it on', reportOff.status === 503 && reportOff.body.sent === 'off' && reportOff.body.error.includes('RESEND_API_KEY'), JSON.stringify(reportOff.body));
delete env.REPORT_TO;
// 42. scripts/report.mjs reads the answer /stats really gives, not a hand-made record
const { spawnSync } = await import('node:child_process');
const statsNow = await call('/stats?days=1&token=' + TOKEN);
const printed = spawnSync(process.execPath, [new URL('../scripts/report.mjs', import.meta.url).pathname], { input: JSON.stringify(statsNow.body), encoding: 'utf8' });
const rec0 = statsNow.body.records[0];
check(
  'report.mjs reads the day and both balances from the real /stats answer',
  printed.status === 0 && printed.stdout.includes('Day: ' + rec0.day) && printed.stdout.includes('Operator: ' + rec0.operatorEth + ' ETH'),
  printed.stdout.slice(0, 200) + printed.stderr
);
const lowStats = { ok: true, days: 1, records: [{ ...rec0, operatorEth: '0.000100', gasGwei: '0.01' }] };
const lowPrinted = spawnSync(process.execPath, [new URL('../scripts/report.mjs', import.meta.url).pathname], { input: JSON.stringify(lowStats), encoding: 'utf8' });
check(
  'report.mjs flags a low operator and cheap gas in the real record shape',
  lowPrinted.stdout.includes('The operator holds 0.000100 ETH, under the 0.0002 ETH guard.') && lowPrinted.stdout.includes('Gas is 0.01 gwei.'),
  lowPrinted.stdout.slice(0, 400)
);

const emptyEnv = { RELAY: new FakeKV(3), RELAY_TOKEN: TOKEN, AI: fakeAI, RESEND_API_KEY: RESEND_KEY, REPORT_TO: REPORT_ADDR };
const noDay = await worker.fetch(new Request(origin + '/report', { method: 'POST', headers: auth }), emptyEnv);
const noDayBody = await noDay.json();
check('POST /report with no day record is 404 and names the 15:17 UTC run', noDay.status === 404 && noDayBody.error.includes('15:17 UTC'), JSON.stringify(noDayBody));

console.log('');
if (failures) {
  console.log(failures + ' check(s) failed.');
  process.exit(1);
}
console.log('All checks passed.');
