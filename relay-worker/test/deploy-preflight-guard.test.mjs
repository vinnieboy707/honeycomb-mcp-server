// PURPOSE: Guard proof for the pre-deploy prove-all-routes call in deploy-and-prove.sh.
// Guard proof for the pre-deploy prove-all-routes call in deploy-and-prove.sh
// (m297). Runs the real script with a stub deploy (RELAY_TEST_DEPLOY=1) and a
// stub prove-all-routes script (RELAY_PROVE_ALL_ROUTES), against a local HTTP
// server. No Cloudflare deploy runs and no network is used. Dummy values only.
//
// It proves:
//   a. when the prove script passes, it runs before the deploy line and before
//      the live checks, and the script exits 0;
//   b. when the prove script fails, the run exits 1, prints the FAIL line, does
//      not deploy, and sends no live check.
//
//   node test/deploy-preflight-guard.test.mjs
//
// Exit 0 = the pre-deploy guard is present and enforced. Exit 1 = a check
// failed. This test fails if the prove-all-routes call is removed or ignored.

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/deploy-and-prove.sh', import.meta.url));
const RELAY_TOKEN = 'dummy-relay-token-not-real-m297';

let pass = 0;
let fail = 0;
function check(name, condition, detail) {
  if (condition) {
    pass += 1;
    console.log('  ok   ' + name);
  } else {
    fail += 1;
    console.log('  FAIL ' + name + ' -> ' + detail);
  }
}

function startServer() {
  return new Promise((resolve) => {
    const seen = [];
    const server = http.createServer((req, res) => {
      seen.push({ method: req.method, url: req.url, auth: req.headers.authorization || '' });
      let status = 401;
      if (req.headers.authorization === 'Bearer ' + RELAY_TOKEN) status = 200;
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: status === 200 || status === 401 }));
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, seen, base: 'http://127.0.0.1:' + server.address().port });
    });
  });
}

function run(base, proveScript) {
  return new Promise((resolve) => {
    const child = spawn('sh', [script], {
      env: {
        ...process.env,
        RELAY_URL: base,
        RELAY_TEST_DEPLOY: '1',
        RELAY_PROVE_ALL_ROUTES: proveScript,
        CLOUDFLARE_API_TOKEN: 'dummy-cloudflare-api-token-not-real-m297',
        CLOUDFLARE_ACCOUNT_ID: 'dummy-cloudflare-account-id-not-real-m297',
        RELAY_TOKEN,
      },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (code) => resolve({ status: code, stdout, stderr }));
  });
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-m297-'));
const proveOk = path.join(tmp, 'prove-ok.sh');
const proveBad = path.join(tmp, 'prove-bad.sh');
fs.writeFileSync(proveOk, '#!/bin/sh\nprintf "stub prove-all-routes: ok\\n"\nexit 0\n');
fs.writeFileSync(proveBad, '#!/bin/sh\nprintf "FAIL stub prove-all-routes: route failed\\n"\nexit 1\n');

const good = await startServer();
const okRun = await run(good.base, proveOk);
const out = okRun.stdout || '';
console.log(out.trim());
check('run exits 0 when the prove script passes', okRun.status === 0, 'exit ' + okRun.status + ' stderr: ' + okRun.stderr);
const atProve = out.indexOf('stub prove-all-routes: ok');
const atDeploy = out.indexOf('stub deploy: skipped wrangler deploy (test mode).');
const atLive = out.indexOf('live proof clear: /errors answers 401, 401, then 200.');
check('pre-deploy prove-all-routes call ran', atProve !== -1, 'stub prove script was not run');
check('stub deploy ran', atDeploy !== -1, 'missing stub deploy line');
check('prove-all-routes ran before the deploy', atProve !== -1 && atDeploy !== -1 && atProve < atDeploy, 'order: prove=' + atProve + ' deploy=' + atDeploy);
check('live proof ran after the deploy', atLive !== -1 && atDeploy !== -1 && atDeploy < atLive, 'order: deploy=' + atDeploy + ' live=' + atLive);
check('three live checks ran after deploy', good.seen.length === 3, 'saw ' + good.seen.length + ' request(s)');
good.server.close();

const bad = await startServer();
const badWithRealBad = await run(bad.base, proveBad);
bad.server.close();
const badOut = badWithRealBad.stdout || '';
console.log(badOut.trim());
check('run exits 1 when the prove script fails', badWithRealBad.status === 1, 'exit ' + badWithRealBad.status);
check('failure prints a clear pre-deploy FAIL line', badOut.includes('FAIL pre-deploy proof: prove-all-routes.sh failed; no deploy ran.'), 'missing pre-deploy FAIL line');
check('failed prove run does not deploy', !badOut.includes('stub deploy:'), 'stub deploy line appeared after failed prove run');
check('failed prove run sends no live check', bad.seen.length === 0, 'saw ' + bad.seen.length + ' request(s)');
check('prove failure line appears before any deploy line', badOut.indexOf('FAIL stub prove-all-routes: route failed') !== -1, 'stub prove failure line missing');

fs.rmSync(tmp, { recursive: true, force: true });
console.log('');
console.log(pass + ' pass, ' + fail + ' fail');
process.exit(fail === 0 ? 0 : 1);
