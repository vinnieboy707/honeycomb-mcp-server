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
