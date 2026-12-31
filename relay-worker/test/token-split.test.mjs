// PURPOSE: Token split (m256). Checks that the /keeper* routes read only KEEPER_TOKEN,.
// Token split (m256). Checks that the /keeper* routes read only KEEPER_TOKEN,
// that every other route reads only RELAY_TOKEN, and that no code or doc names
// an env var that the live Worker does not have.
//
//   node test/token-split.test.mjs
//
// It fails if /keeper accepts RELAY_TOKEN, if /note accepts KEEPER_TOKEN, or if
// the old missing token name appears in any code or doc file.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const repo = join(root, '..');

const indexSource = readFileSync(join(root, 'src/index.js'), 'utf8');
const baseSource = readFileSync(join(root, 'src/core-base.js'), 'utf8');
const worker = (await import(new URL('../src/index.js', import.meta.url).href + '?m292=1')).default;

const KEEPER_TOKEN = 'keeper-test-token-not-real';
const RELAY_TOKEN = 'relay-test-token-not-real';
const origin = 'https://relay.example.workers.dev';
const missingName = ['RELAY', 'KEEPER', 'TOKEN'].join('_');

function memoryKV() {
  const map = new Map();
  return {
    map,
    async get(key) {
      return map.has(key) ? map.get(key) : null;
    },
    async put(key, value) {
      map.set(key, String(value));
    },
  };
}

const splitEnv = { RELAY: memoryKV(), KEEPER_TOKEN, RELAY_TOKEN };

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
  if (ok) {
    pass += 1;
    console.log('  ok   ' + name);
  } else {
    fail += 1;
    console.log('  FAIL ' + name + ' -> ' + detail);
  }
}

async function call(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.token) headers.authorization = 'Bearer ' + options.token;
  const req = new Request(origin + path, {
    method: options.method || 'GET',
    headers,
    body: options.body,
  });
  const res = await worker.fetch(req, options.env || splitEnv, {});
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch (error) {
    console.log('response is not JSON: ' + (error && error.message ? error.message : String(error)));
  }
  return { status: res.status, body, text };
}

const eventBody = JSON.stringify({ event: 'keeper_restart', text: '[KEEPER] split test', key: 'split-test' });

// 1. Every /keeper* route refuses a request that carries only RELAY_TOKEN.
const keeperRoutes = [
  { path: '/keeper', method: 'GET' },
  { path: '/keeper', method: 'POST', body: eventBody },
  { path: '/keeper/history', method: 'GET' },
  { path: '/keeper/replay', method: 'POST', body: JSON.stringify({ key: 'split-test' }) },
  { path: '/keeper/pause', method: 'POST', body: JSON.stringify({ paused: false }) },
];
for (const route of keeperRoutes) {
  const res = await call(route.path, { method: route.method, body: route.body, token: RELAY_TOKEN });
  check(
    `${route.method} ${route.path} with only RELAY_TOKEN answers 401`,
    res.status === 401 && res.body && res.body.ok === false,
    res.status + ' ' + res.text
  );
}

// 2. The /keeper routes accept KEEPER_TOKEN.
const keeperGet = await call('/keeper', { token: KEEPER_TOKEN });
check(
  'GET /keeper with KEEPER_TOKEN answers 200 ok',
  keeperGet.status === 200 && keeperGet.body && keeperGet.body.ok === true,
  keeperGet.status + ' ' + keeperGet.text
);
const keeperPost = await call('/keeper', { method: 'POST', body: eventBody, token: KEEPER_TOKEN });
check(
  'POST /keeper with KEEPER_TOKEN answers 200 ok',
  keeperPost.status === 200 && keeperPost.body && keeperPost.body.ok === true,
  keeperPost.status + ' ' + keeperPost.text
);
const keeperHistory = await call('/keeper/history', { token: KEEPER_TOKEN });
check(
  'GET /keeper/history with KEEPER_TOKEN answers 200 ok',
  keeperHistory.status === 200 && keeperHistory.body && keeperHistory.body.ok === true,
  keeperHistory.status + ' ' + keeperHistory.text
);

// 3. A core route (/note) refuses a request that carries only KEEPER_TOKEN.
const noteBody = JSON.stringify({ from: 'chenzo', text: 'split test note' });
const noteKeeper = await call('/note', { method: 'POST', body: noteBody, token: KEEPER_TOKEN });
check(
  'POST /note with only KEEPER_TOKEN answers 401',
  noteKeeper.status === 401 && noteKeeper.body && noteKeeper.body.ok === false,
  noteKeeper.status + ' ' + noteKeeper.text
);
const noteRelay = await call('/note', { method: 'POST', body: noteBody, token: RELAY_TOKEN });
check(
  'POST /note with RELAY_TOKEN answers 200 ok',
  noteRelay.status === 200 && noteRelay.body && noteRelay.body.ok === true,
  noteRelay.status + ' ' + noteRelay.text
);
const notesKeeper = await call('/notes', { token: KEEPER_TOKEN });
check(
  'GET /notes with only KEEPER_TOKEN answers 401',
  notesKeeper.status === 401 && notesKeeper.body && notesKeeper.body.ok === false,
  notesKeeper.status + ' ' + notesKeeper.text
);
const errorsKeeper = await call('/errors?since=2026-12-22T00:00:00Z', { token: KEEPER_TOKEN });
check(
  'GET /errors with only KEEPER_TOKEN answers 401',
  errorsKeeper.status === 401 && errorsKeeper.body && errorsKeeper.body.ok === false,
  errorsKeeper.status + ' ' + errorsKeeper.text
);
const errorsWriteKeeper = await call('/errors', {
  method: 'POST',
  token: KEEPER_TOKEN,
  body: JSON.stringify({ project: 'relay', kind: 'relay_error', severity: 'error', subject: 's', detail: {}, source: 'test' }),
});
check(
  'POST /errors with only KEEPER_TOKEN answers 401',
  errorsWriteKeeper.status === 401 && errorsWriteKeeper.body && errorsWriteKeeper.body.ok === false,
  errorsWriteKeeper.status + ' ' + errorsWriteKeeper.text
);

// 4. The token checks read the split names, not each other's name.
const keeperFn = (/function keeperTokenOk[\s\S]*?\n\}/.exec(indexSource) || [''])[0];
check(
  'keeperTokenOk reads env.KEEPER_TOKEN only',
  keeperFn.includes('env.KEEPER_TOKEN') && !keeperFn.includes('env.RELAY_TOKEN'),
  keeperFn.slice(0, 160)
);
const relayFn = (/function relayTokenOk[\s\S]*?\n\}/.exec(indexSource) || [''])[0];
check(
  'relayTokenOk reads env.RELAY_TOKEN only',
  relayFn.includes('env.RELAY_TOKEN') && !relayFn.includes('env.KEEPER_TOKEN'),
  relayFn.slice(0, 160)
);
const coreTokenFn = (/export async function tokenOk[\s\S]*?\n\}/.exec(baseSource) || [''])[0];
check(
  'core tokenOk reads env.RELAY_TOKEN only',
  coreTokenFn.includes('env.RELAY_TOKEN') && !coreTokenFn.includes('env.KEEPER_TOKEN'),
  coreTokenFn.slice(0, 160)
);

// 5. No code or doc file names an env var that the live Worker does not have.
// Handoff audit entries are append-only (AGENTS.md) and OPEN-WORK.json is the
// ledger, not code or docs; the rule is about code and docs naming a dead env.
const skipDirs = new Set(['.git', 'node_modules', 'handoff']);
const skipFiles = new Set(['OPEN-WORK.json']);
const found = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (skipDirs.has(name)) continue;
    const path = join(dir, name);
    const st = statSync(path);
    if (st.isDirectory()) {
      walk(path);
    } else if (!skipFiles.has(name) && (/\.(js|mjs|cjs|ts|mts|json|md|toml|sh|yml|yaml)$/.test(name) || name.startsWith('.env'))) {
      const text = readFileSync(path, 'utf8');
      if (text.includes(missingName)) found.push(relative(repo, path));
    }
  }
}
walk(repo);
check(
  'no code or doc file names the missing token env var',
  found.length === 0,
  found.join(', ')
);

console.log('');
console.log(pass + ' pass, ' + fail + ' fail');
process.exit(fail === 0 ? 0 : 1);
