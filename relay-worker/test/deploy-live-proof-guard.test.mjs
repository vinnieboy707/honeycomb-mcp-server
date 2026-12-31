// PURPOSE: Guard proof for deploy-and-prove.sh live checks (m297). Runs the real script.
// Guard proof for deploy-and-prove.sh live checks (m297). Runs the real script
// with --dry-run against a local HTTP server, so no Cloudflare deploy runs and
// no network is used. Dummy values only; no real secret.
//
// It proves:
//   a. the script sends three GET /errors checks: no token, a wrong token, then
//      the real RELAY_TOKEN, and passes when the answers are 401, 401, 200;
//   b. the script prints all three ok lines and the clear line;
//   c. a wrong answer (200 for the no-token call) makes the script exit 1 and
//      print a FAIL line naming the check.
//
//   node test/deploy-live-proof-guard.test.mjs
//
// Exit 0 = the live proof step is present and enforced. Exit 1 = a check
// failed. This test fails if a live proof step is removed or weakened.

import http from 'node:http';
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

function startServer(answer) {
  return new Promise((resolve) => {
    const seen = [];
    const server = http.createServer((req, res) => {
      seen.push({ method: req.method, url: req.url, auth: req.headers.authorization || '' });
      const status = answer(seen[seen.length - 1]);
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: status === 200 || status === 401 }));
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, seen, base: 'http://127.0.0.1:' + server.address().port });
    });
  });
}

function run(base) {
  return new Promise((resolve) => {
    const child = spawn('sh', [script, '--dry-run'], {
      env: {
        ...process.env,
        RELAY_URL: base,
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

// a and b: the right answers pass, and all three checks ran in order.
const good = await startServer((r) => {
  if (r.auth === '') return 401;
  if (r.auth === 'Bearer ' + RELAY_TOKEN) return 200;
  return 401;
});
const okRun = await run(good.base);
good.server.close();
const out = okRun.stdout || '';
console.log(out.trim());
check('dry-run exits 0 when /errors answers 401, 401, 200', okRun.status === 0, 'exit ' + okRun.status + ' stderr: ' + okRun.stderr);
check('three live checks reached the server', good.seen.length === 3, 'saw ' + good.seen.length + ' request(s)');
check('check 1 sends no Authorization header', good.seen[0] && good.seen[0].method === 'GET' && good.seen[0].auth === '' && good.seen[0].url.startsWith('/errors?since='), JSON.stringify(good.seen[0]));
check('check 2 sends a wrong bearer token', good.seen[1] && good.seen[1].auth === 'Bearer m287-wrong-token-not-real', JSON.stringify(good.seen[1]));
check('check 3 sends the real bearer token', good.seen[2] && good.seen[2].auth === 'Bearer ' + RELAY_TOKEN, JSON.stringify(good.seen[2]));
check('prints ok for the no-token check', out.includes('ok   errors no-token: HTTP 401'), 'missing no-token ok line');
check('prints ok for the wrong-token check', out.includes('ok   errors wrong-token: HTTP 401'), 'missing wrong-token ok line');
check('prints ok for the right-token check', out.includes('ok   errors right-token: HTTP 200'), 'missing right-token ok line');
check('prints the live proof clear line', out.includes('live proof clear: /errors answers 401, 401, then 200.'), 'missing live proof clear line');
check('dry-run does not deploy', !out.includes('deploying honeycomb-relay') && !out.includes('stub deploy:'), 'unexpected deploy line');

// c: a wrong answer must fail loudly.
const bad = await startServer(() => 200);
const badRun = await run(bad.base);
bad.server.close();
const badOut = badRun.stdout || '';
console.log(badOut.trim());
check('wrong answer makes the script exit 1', badRun.status === 1, 'exit ' + badRun.status);
check('wrong answer prints a FAIL line naming no-token', badOut.includes('FAIL errors no-token: expected HTTP 401, got HTTP 200'), 'missing FAIL line');

console.log('');
console.log(pass + ' pass, ' + fail + ' fail');
process.exit(fail === 0 ? 0 : 1);
