// Proof runner for the hourly candle cron.
//
//   node scripts/prove-candle.mjs
//
// It runs the real src/index.js against the real Base RPC and a memory KV, then
// prints the notes, the candle rows and the /candles answer. No Cloudflare account
// and no real token are needed. It reads the chain only. It writes nothing outside
// this process.
import { readFile } from 'node:fs/promises';

class MapKV {
  constructor() { this.map = new Map(); }
  async put(key, value) { this.map.set(key, String(value)); }
  async get(key) { return this.map.has(key) ? this.map.get(key) : null; }
  async list(options = {}) {
    const prefix = options.prefix || '';
    const names = [...this.map.keys()].filter((k) => k.startsWith(prefix)).sort();
    return { keys: names.map((name) => ({ name })), list_complete: true };
  }
}

const source = await readFile(new URL('../src/index.js', import.meta.url), 'utf8');
const worker = (await import('data:text/javascript;base64,' + Buffer.from(source, 'utf8').toString('base64'))).default;

const TOKEN = 'proof-token-not-real';
const kv = new MapKV();
const env = { RELAY: kv, RELAY_TOKEN: TOKEN };
const origin = 'https://honeycomb-relay.example.workers.dev';

const realLog = console.log;
console.log = function () {};
const first = await worker.scheduled({ cron: '7 * * * *' }, env, { waitUntil: (p) => p });
console.log = realLog;
console.log('RUN 1: ' + first);
const pickAfterRun1 = kv.map.get('pick:last');

const keys = [...kv.map.keys()].filter((k) => k.startsWith('candle:')).sort();
for (const key of keys) console.log('KEY ' + key + '\nROW ' + kv.map.get(key));

console.log = function () {};
const second = await worker.scheduled({ cron: '7 * * * *' }, env, { waitUntil: (p) => p });
console.log = realLog;
console.log('RUN 2: ' + second);
console.log('CANDLE KEYS AFTER RUN 2: ' + [...kv.map.keys()].filter((k) => k.startsWith('candle:')).length);

const notes = [...kv.map.keys()].filter((k) => k.startsWith('msg:')).sort();
for (const key of notes) console.log('NOTE ' + kv.map.get(key));

const firstPool = keys.length ? keys[0].slice('candle:'.length + 20 + 1) : '';
const queries = ['/candles'];
if (firstPool) queries.push('/candles?pool=' + firstPool);
for (const query of queries) {
  const res = await worker.fetch(new Request(origin + query + (query.includes('?') ? '&' : '?') + 'token=' + TOKEN), env);
  console.log('GET ' + query + ' -> ' + res.status + ' ' + (await res.text()));
}
const noToken = await worker.fetch(new Request(origin + '/candles'), env);
console.log('GET /candles without a token -> ' + noToken.status + ' ' + (await noToken.text()));

// The reuse path: a second KV holds only the pick the live run just stored, and
// both pick sources are cut. The hour must still get its two rows.
const kv2 = new MapKV();
const storedPick = pickAfterRun1;
if (!storedPick) console.log('REUSE RUN skipped: the live run stored no pick');
if (storedPick) await kv2.put('pick:last', storedPick);
const realFetch = globalThis.fetch;
globalThis.fetch = async function (url, init) {
  const host = new URL(String(url)).host;
  if (host === 'api.dexscreener.com' || host === 'api.geckoterminal.com') throw new Error('simulated outage');
  return realFetch(url, init);
};
if (storedPick) {
  console.log = function () {};
  const reuse = await worker.scheduled({ cron: '7 * * * *' }, { RELAY: kv2, RELAY_TOKEN: TOKEN }, { waitUntil: (p) => p });
  console.log = realLog;
  globalThis.fetch = realFetch;
  console.log('REUSE PICK: ' + storedPick);
  console.log('REUSE RUN: ' + reuse);
  for (const key of [...kv2.map.keys()].filter((k) => k.startsWith('candle:')).sort()) {
    console.log('REUSE ROW ' + kv2.map.get(key));
  }
  for (const key of [...kv2.map.keys()].filter((k) => k.startsWith('msg:')).sort()) {
    console.log('REUSE NOTE ' + kv2.map.get(key));
  }
} else {
  globalThis.fetch = realFetch;
}
