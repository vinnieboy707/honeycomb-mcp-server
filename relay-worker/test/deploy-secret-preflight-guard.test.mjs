// PURPOSE: Guard proof for scripts/deploy-preflight.sh (m319). Runs the real script with.
// Guard proof for scripts/deploy-preflight.sh (m319). Runs the real script with
// dummy env values and a stub wrangler script, so no deploy and no network run.
// It proves:
//   a. all five required names print SET or MISSING, and no value is printed,
//      not even a shortened or masked part of one;
//   b. the script exits non-zero and names the first missing variable when any
//      name is missing, including when only one secret is missing;
//   c. when CLOUDFLARE_API_TOKEN is present it runs `wrangler deploy --dry-run`
//      and reports the exit code and last lines; when missing, it skips it;
//   d. a failed dry-run exits non-zero and prints a FAIL line naming it.
// Exit 0 = the preflight holds. Exit 1 = a check failed. This test fails when a
// missing secret still lets the preflight pass.
//
//   node test/deploy-secret-preflight-guard.test.mjs

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/deploy-preflight.sh', import.meta.url));
const names = [
  'CLOUDFLARE_API_TOKEN',
  'CLOUDFLARE_ACCOUNT_ID',
  'RELAY_TOKEN',
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
];
const dummy = {
  CLOUDFLARE_API_TOKEN: 'dummy-cf-token-not-real-m319',
  CLOUDFLARE_ACCOUNT_ID: 'dummy-cf-account-not-real-m319',
  RELAY_TOKEN: 'dummy-relay-token-not-real-m319',
  SUPABASE_URL: 'https://dummy-host-not-real-m319.supabase.invalid',
  SUPABASE_SERVICE_ROLE_KEY: 'dummy-service-role-not-real-m319',
};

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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-m319-'));
const stubOk = path.join(tmp, 'wrangler-ok.sh');
const stubFail = path.join(tmp, 'wrangler-fail.sh');
fs.writeFileSync(
  stubOk,
  '#!/bin/sh\nprintf "%s\\n" "$*" > "$STUB_ARGS_FILE"\nprintf "stub wrangler line 1\\nstub wrangler line 2\\nstub wrangler last line\\n"\nexit 0\n'
);
fs.writeFileSync(
  stubFail,
  '#!/bin/sh\nprintf "%s\\n" "$*" > "$STUB_ARGS_FILE"\nprintf "stub fail line 1\\nstub fail last line\\n"\nexit 3\n'
);

function run(vars, stub, argsFile) {
  return new Promise((resolve) => {
    const env = { ...process.env };
    for (const name of names) delete env[name];
    for (const [name, value] of Object.entries(vars)) env[name] = value;
    env.RELAY_PREFLIGHT_WRANGLER = stub;
    env.STUB_ARGS_FILE = argsFile;
    const child = spawn('sh', [script], { env });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (code) => resolve({ status: code, stdout, stderr }));
  });
}

// A leaked value is the full dummy string or any 10-character piece of it. The
// pieces catch a shortened or masked print too.
function leaked(text) {
  const hits = [];
  for (const name of names) {
    const value = dummy[name];
    if (text.includes(value)) {
      hits.push(name);
      continue;
    }
    for (let i = 0; i + 10 <= value.length; i += 10) {
      if (text.includes(value.slice(i, i + 10))) {
        hits.push(name + ' part ' + i);
        break;
      }
    }
  }
  return hits;
}

function hasLine(out, line) {
  return out.split('\n').some((row) => row.trim() === line);
}

let seq = 0;
function argsFileFor() {
  seq += 1;
  return path.join(tmp, 'args-' + seq + '.txt');
}

// a. All five names set: every name is SET, the dry-run runs, and no value prints.
const allArgs = argsFileFor();
const all = await run(dummy, stubOk, allArgs);
const allOut = (all.stdout || '') + (all.stderr || '');
const allLines = (all.stdout || '').split('\n');
console.log((all.stdout || '').trim());
check('all five SET exits 0', all.status === 0, 'exit ' + all.status + ' stderr: ' + all.stderr);
for (const name of names) {
  check(name + ' prints SET', hasLine(all.stdout || '', name + ' SET'), 'missing ' + name + ' SET line');
  check(name + ' prints no MISSING line', !allLines.some((row) => row.trim() === name + ' MISSING'), 'saw ' + name + ' MISSING');
}
check('dry-run reports exit code 0', hasLine(all.stdout || '', 'dry-run exit code: 0'), 'missing dry-run exit code line');
check('dry-run reports the stub last line', allOut.includes('stub wrangler last line'), 'missing stub last line');
check('dry-run reports the stub first reported line', allOut.includes('stub wrangler line 1'), 'missing stub line 1');
check('dry-run ran wrangler deploy --dry-run', fs.existsSync(allArgs) && fs.readFileSync(allArgs, 'utf8').trim() === 'deploy --dry-run', 'args file: ' + (fs.existsSync(allArgs) ? fs.readFileSync(allArgs, 'utf8').trim() : 'missing'));
check('all five SET prints the clear line', allOut.includes('deploy preflight clear: all five names are SET and the dry-run exited 0.'), 'missing clear line');
check('all five SET prints no value', leaked(allOut).length === 0, 'leaked ' + leaked(allOut).join(', '));

// b. One missing name at a time: exit non-zero, MISSING line, and the FAIL line
//    names the first missing variable. The token-present cases still dry-run.
for (const missing of names) {
  const vars = {};
  for (const name of names) if (name !== missing) vars[name] = dummy[name];
  const argsFile = argsFileFor();
  const result = await run(vars, stubOk, argsFile);
  const out = (result.stdout || '') + (result.stderr || '');
  const label = 'missing ' + missing;
  check(label + ': exits non-zero', result.status !== 0, 'exit ' + result.status);
  check(label + ': prints MISSING', hasLine(result.stdout || '', missing + ' MISSING'), 'missing ' + missing + ' MISSING line');
  check(label + ': names the first missing variable', out.includes('FAIL deploy preflight: first missing variable: ' + missing), 'missing FAIL line naming ' + missing);
  const stillSet = names.filter((name) => name !== missing && !hasLine(result.stdout || '', name + ' SET'));
  check(label + ': other four print SET', stillSet.length === 0, 'missing SET for ' + stillSet.join(', '));
  check(label + ': prints no value', leaked(out).length === 0, 'leaked ' + leaked(out).join(', '));
  if (missing === 'CLOUDFLARE_API_TOKEN') {
    check(label + ': skips the dry-run', !fs.existsSync(argsFile), 'stub ran without a token');
    check(label + ': says the dry-run is skipped', out.includes('dry-run skipped: CLOUDFLARE_API_TOKEN is MISSING'), 'missing skip line');
  } else {
    check(label + ': still runs the dry-run', fs.existsSync(argsFile), 'stub did not run with a token present');
    check(label + ': reports dry-run exit code 0', hasLine(result.stdout || '', 'dry-run exit code: 0'), 'missing dry-run exit code line');
  }
}

// c. Two missing names: the first in the fixed order is named.
const twoVars = { ...dummy };
delete twoVars.RELAY_TOKEN;
delete twoVars.SUPABASE_URL;
const two = await run(twoVars, stubOk, argsFileFor());
const twoOut = (two.stdout || '') + (two.stderr || '');
console.log((two.stdout || '').trim());
check('two missing: exits non-zero', two.status !== 0, 'exit ' + two.status);
check('two missing: prints both MISSING lines', hasLine(two.stdout || '', 'RELAY_TOKEN MISSING') && hasLine(two.stdout || '', 'SUPABASE_URL MISSING'), 'missing one MISSING line');
check('two missing: names RELAY_TOKEN as the first missing variable', twoOut.includes('FAIL deploy preflight: first missing variable: RELAY_TOKEN'), 'wrong first missing variable');
check('two missing: does not name SUPABASE_URL as first', !twoOut.includes('FAIL deploy preflight: first missing variable: SUPABASE_URL'), 'named SUPABASE_URL first');
check('two missing: prints no value', leaked(twoOut).length === 0, 'leaked ' + leaked(twoOut).join(', '));

// d. A token that is present but empty counts as MISSING.
const emptyVars = { ...dummy, CLOUDFLARE_API_TOKEN: '' };
const empty = await run(emptyVars, stubOk, argsFileFor());
const emptyOut = (empty.stdout || '') + (empty.stderr || '');
check('empty token: exits non-zero', empty.status !== 0, 'exit ' + empty.status);
check('empty token: prints MISSING', hasLine(empty.stdout || '', 'CLOUDFLARE_API_TOKEN MISSING'), 'missing MISSING line');
check('empty token: names CLOUDFLARE_API_TOKEN first', emptyOut.includes('FAIL deploy preflight: first missing variable: CLOUDFLARE_API_TOKEN'), 'missing FAIL line');

// e. A failed dry-run is loud: exit 1, exit code and last lines reported.
const failArgs = argsFileFor();
const failed = await run(dummy, stubFail, failArgs);
const failedOut = (failed.stdout || '') + (failed.stderr || '');
console.log((failed.stdout || '').trim());
check('failed dry-run: exits non-zero', failed.status !== 0 && failed.status !== null, 'exit ' + failed.status);
check('failed dry-run: reports exit code 3', hasLine(failed.stdout || '', 'dry-run exit code: 3'), 'missing exit code 3');
check('failed dry-run: reports last line', failedOut.includes('stub fail last line'), 'missing fail last line');
check('failed dry-run: prints a FAIL line naming the exit code', failedOut.includes('FAIL deploy preflight: wrangler deploy --dry-run exited 3'), 'missing FAIL line');
check('failed dry-run: prints no value', leaked(failedOut).length === 0, 'leaked ' + leaked(failedOut).join(', '));

fs.rmSync(tmp, { recursive: true, force: true });
console.log('');
console.log(pass + ' pass, ' + fail + ' fail');
process.exit(fail === 0 ? 0 : 1);
