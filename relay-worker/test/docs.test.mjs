// PURPOSE: Checks that the relay docs match the code and the live route document.
// Checks that the relay docs match the code and the live route document.
//
//   node test/docs.test.mjs
//
// It reads the Worker source, wrangler.toml, README, live-vs-main, PROOFS,
// MAINNET, the two COMPONENTS files, and gate.sh. It fails when a route, cron,
// KV key, config value, read time, deploy command, proof commit, or gate check is
// missing or wrong.

import { readFileSync, existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const repo = join(root, "..");

let pass = 0;
let fail = 0;

function ok(name) {
  pass += 1;
  console.log("  ok   " + name);
}

function bad(name, why) {
  fail += 1;
  console.log("  FAIL " + name + " -> " + why);
}

function check(name, condition, why) {
  if (condition) ok(name);
  else bad(name, why);
}

function read(path) {
  return readFileSync(path, "utf8");
}

const indexSource = read(join(root, "src/index.js"));
const coreSource = [
  "src/core.js",
  "src/core-base.js",
  "src/core-keeper.js",
  "src/core-candles.js",
  "src/core-page.js",
].map((file) => read(join(root, file))).join("\n");
const toml = read(join(root, "wrangler.toml"));
const readme = read(join(root, "README.md"));
const relayComponents = read(join(root, "COMPONENTS.md"));
const docsComponents = read(join(repo, "docs/COMPONENTS.md"));
const livePath = join(repo, "docs/RELAY-LIVE-VS-MAIN.md");
const liveDoc = existsSync(livePath) ? read(livePath) : "";
const rootReadme = read(join(repo, "README.md"));
const proofs = read(join(repo, "docs/PROOFS.md"));
const mainnet = read(join(root, "MAINNET.md"));

// 1. Route list, read from the code.
const routes = new Set();
for (const m of indexSource.matchAll(/if \(path === "([^"]+)"\) \{([\s\S]*?)\n {4}\}/g)) {
  const routePath = m[1];
  const methods = [...m[2].matchAll(/if \(req\.method === "([A-Z]+)"\)/g)].map((x) => x[1]);
  for (const method of methods) routes.add(method + " " + routePath);
}
for (const m of coreSource.matchAll(/if \(path === "([^"]+)"(?: && req\.method === "([A-Z]+)")?\)/g)) {
  routes.add((m[2] || "GET") + " " + m[1]);
}
const routeList = [...routes].sort();
check("routes:count", routeList.length === 21, "found " + routeList.length + " routes: " + routeList.join(", "));

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function missingRoutes(text) {
  return routeList.filter((route) => {
    const pattern = new RegExp("(^|[^A-Za-z0-9_/-])" + escapeRegExp(route) + "(?![A-Za-z0-9_/-])");
    return !pattern.test(text);
  });
}

for (const [name, text] of [
  ["readme", readme],
  ["live-vs-main", liveDoc],
  ["relay-components", relayComponents],
  ["docs-components", docsComponents],
]) {
  const missing = missingRoutes(text);
  check(
    "routes:" + name,
    missing.length === 0,
    "missing from " + name + ": " + (missing.join(", ") || "no route found")
  );
}

// 2. Cron list, read from wrangler.toml.
const cronBlock = toml.match(/crons\s*=\s*\[([^\]]*)\]/);
const crons = cronBlock ? [...cronBlock[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]) : [];
check("crons:count", crons.length === 3, "found " + crons.length + " crons: " + crons.join(", "));
for (const [name, text] of [
  ["readme", readme],
  ["live-vs-main", liveDoc],
  ["relay-components", relayComponents],
  ["docs-components", docsComponents],
]) {
  const missing = crons.filter((cron) => !text.includes(cron));
  check("crons:" + name, missing.length === 0, "missing from " + name + ": " + missing.join(", "));
}

// 3. KV key constants, read from both Worker source files.
const keyConstants = new Map();
for (const source of [coreSource, indexSource]) {
  for (const m of source.matchAll(/const\s+([A-Z0-9_]*(?:KEY|PREFIX))\s*=\s*"([^"]+)"/g)) {
    const value = m[2];
    if (/^(msg:|beat:|alert:|day:|loopfail:|candle:|pick:|poolmeta:|keeper:)/.test(value)) {
      keyConstants.set(value, m[1]);
    }
  }
}
const keys = [...keyConstants.keys()].sort();
check("kv:count", keys.length === 13, "found " + keys.length + " keys: " + keys.join(", "));
const missingKeys = keys.filter((key) => !readme.includes(key));
check("kv:readme", missingKeys.length === 0, "missing KV keys in README: " + missingKeys.join(", "));

// 4. Environment and secret names, read from both Worker source files.
const envNames = new Set();
for (const source of [coreSource, indexSource]) {
  for (const m of source.matchAll(/env(?:\s*&&\s*env)?\.([A-Z][A-Z0-9_]*)/g)) {
    envNames.add(m[1]);
  }
}
const envList = [...envNames].sort();
check("config:env-count", envList.length === 13, "found " + envList.length + " env names: " + envList.join(", "));
const missingEnv = envList.filter((name) => !readme.includes(name));
check("config:env-readme", missingEnv.length === 0, "missing env names in README: " + missingEnv.join(", "));

// 5. Wrangler values, read from wrangler.toml and checked in README.
const nameMatch = toml.match(/^name\s*=\s*"([^"]+)"/m);
const mainMatch = toml.match(/^main\s*=\s*"([^"]+)"/m);
const dateMatch = toml.match(/^compatibility_date\s*=\s*"([^"]+)"/m);
const workersDev = /^workers_dev\s*=\s*(true|false)\s*$/m.exec(toml);
const kvMatch = toml.match(/\[\[kv_namespaces\]\][\s\S]*?binding\s*=\s*"([^"]+)"[\s\S]*?id\s*=\s*"([^"]+)"/);
const aiMatch = toml.match(/\[ai\][\s\S]*?binding\s*=\s*"([^"]+)"/);
const facts = [];
if (nameMatch) facts.push(["name", nameMatch[1]]);
if (mainMatch) facts.push(["main", mainMatch[1]]);
if (dateMatch) facts.push(["compatibility_date", dateMatch[1]]);
if (workersDev) facts.push(["workers_dev", workersDev[1]]);
if (kvMatch) {
  facts.push(["kv binding", kvMatch[1]]);
  facts.push(["kv id", kvMatch[2]]);
}
if (aiMatch) facts.push(["ai binding", aiMatch[1]]);
for (const cron of crons) facts.push(["cron", cron]);
check("config:wrangler-count", facts.length === 10, "found " + facts.length + " wrangler facts");
const missingFacts = facts.filter(([, value]) => !readme.includes(value)).map(([label, value]) => label + "=" + value);
check("config:wrangler-readme", missingFacts.length === 0, "missing wrangler values in README: " + missingFacts.join(", "));

// 6. Live-vs-main document: read time and exact deploy command.
const readTime = /Read time \(UTC\):\s*`(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)`/.exec(liveDoc);
check("live:read-time", Boolean(readTime), "RELAY-LIVE-VS-MAIN.md needs an ISO UTC Read time line");
const deployCommand = "npx --yes wrangler@4 deploy --name honeycomb-relay";
const liveDeployLine = liveDoc.split("\n").find((line) => line.includes(deployCommand)) || "";
check(
  "live:deploy-command",
  liveDeployLine.trim().endsWith(deployCommand) &&
    /CLOUDFLARE_API_TOKEN=<[^>\s]+>/.test(liveDeployLine) &&
    liveDeployLine.includes("&&"),
  "RELAY-LIVE-VS-MAIN.md needs one line with cd relay-worker, CLOUDFLARE_API_TOKEN=<token>, and the exact deploy command: " + liveDeployLine
);
const readmeDeployLine = readme.split("\n").find((line) => line.includes(deployCommand)) || "";
check(
  "readme:deploy-command",
  readmeDeployLine.trim().endsWith(deployCommand) &&
    /CLOUDFLARE_API_TOKEN=<[^>\s]+>/.test(readmeDeployLine),
  "README.md needs the same one-line deploy command with a token placeholder"
);
check(
  "live:no-token-probe",
  /no token/i.test(liveDoc) && liveDoc.includes("404") && liveDoc.includes("https://honeycomb-relay.chronos707.workers.dev"),
  "RELAY-LIVE-VS-MAIN.md must name the live URL, the no-token method, and 404 missing routes"
);

// 7. Root README points at the relay docs and live state.
check(
  "root-readme:relay-links",
  rootReadme.includes("relay-worker/README.md") &&
    rootReadme.includes("docs/RELAY-LIVE-VS-MAIN.md") &&
    rootReadme.includes("https://honeycomb-relay.chronos707.workers.dev"),
  "root README.md must link relay-worker/README.md, docs/RELAY-LIVE-VS-MAIN.md, and the live URL"
);

// 8. Proof sheet and no-silent-failure rule names the docs check.
check(
  "proofs:current",
  proofs.includes("relay-worker/test/docs.test.mjs") &&
    proofs.includes("relay-worker/scripts/gate.sh") &&
    proofs.includes("relay-worker/test/quoter-preflight.test.mjs") &&
    proofs.includes("relay-worker/test/intent-preflight.test.mjs") &&
    proofs.includes("relay-worker/test/main-vp-release.test.mjs"),
  "docs/PROOFS.md must name the docs check, the gate, the preflight and release loader tests"
);
check(
  "components:docs-check",
  relayComponents.includes("test/docs.test.mjs") &&
    relayComponents.includes("Feedback when it fails") &&
    relayComponents.includes("fails in silence"),
  "relay-worker/COMPONENTS.md must keep the feedback rule and map the docs check"
);

// 9. No-silent-failure rule: every error path that used to be swallowed must keep a
// log or store marker, and no catch block may be empty or swallow its error.
const silentFailureMarkers = [
  ["src/core.js", "request body rejected: "],
  ["src/core.js", "damaged message skipped: "],
  ["src/core.js", "alert dedupe record damaged: "],
  ["src/core.js", "phone push failed: "],
  ["src/core.js", "report send failed: "],
  ["src/core.js", "RPC host failed: "],
  ["src/core.js", "liquidation chunk failed: "],
  ["src/core.js", "keeper gas price read failed: "],
  ["src/core.js", "keeper check failed: "],
  ["src/core.js", "day record not saved: "],
  ["src/core.js", "keeper note not saved: "],
  ["src/core.js", "heartbeat record damaged, treating as no heartbeat: "],
  ["src/core.js", "GeckoTerminal pool lookup failed for "],
  ["src/core.js", "pool meta read failed, reading chain: "],
  ["src/core.js", "pool meta damaged, reading again: "],
  ["src/core.js", "pool fee read failed: "],
  ["src/core.js", "pool meta write failed: "],
  ["src/core.js", "pick:last read failed, no stored pick reused: "],
  ["src/core.js", "pick:last write failed, candles continue: "],
  ["src/core.js", "damaged day record skipped: "],
  ["src/core.js", "newest day record damaged: "],
  ["src/core.js", "damaged candle row skipped: "],
  ["src/core.js", "KV list stopped at the 200 page cap"],
  ["src/core.js", "KV list returned no keys array"],
  ["src/core.js", "candle swaps skipped: "],
  ["src/core.js", "candle head block read failed: "],
  ["src/core.js", "candle block lookup failed: "],
  ["src/core.js", "candle pick lookup failed: "],
  ["src/core.js", "relay route error: "],
  ["src/core.js", "request log line failed: "],
  ["src/index.js", 'action: "store_damaged"'],
  ["src/index.js", 'action: "keeper_signature_check"'],
  ["src/index.js", 'action: "keeper_body_hash"'],
  ["src/index.js", 'status: "dropped_damaged"'],
  ["src/index.js", 'status: "resume_damaged"'],
  ["src/index.js", "keeper paused flag is damaged: "],
  ["src/index.js", "keeper store value damaged at "],
  ["src/index.js", "keeper dedupe mark is damaged at "],
  ["src/index.js", "keeper rate counter is damaged at "],
  ["src/index.js", "core cron failed: "],
  ["src/index.js", "phone push also failed: "],
];
const missingMarkers = silentFailureMarkers
  .filter(([file, marker]) => !(file === "src/core.js" ? coreSource : indexSource).includes(marker))
  .map(([file, marker]) => file + ": " + marker);
check(
  "no-silent-failure:markers",
  missingMarkers.length === 0,
  "missing error-report markers: " + missingMarkers.join(", ")
);

function catchBlocks(source) {
  const blocks = [];
  const re = /(^|[^.\w$])catch\s*(?:\([^)]*\))?\s*\{/g;
  let m;
  while ((m = re.exec(source))) {
    const catchStart = m.index + m[1].length;
    let i = m.index + m[0].length;
    let depth = 1;
    let body = "";
    while (i < source.length && depth > 0) {
      const ch = source[i];
      const next = source[i + 1];
      if (ch === "/" && next === "/") {
        const nl = source.indexOf("\n", i);
        const end = nl < 0 ? source.length : nl + 1;
        body += source.slice(i, end);
        i = end;
        continue;
      }
      if (ch === "/" && next === "*") {
        const end = source.indexOf("*/", i + 2);
        const stop = end < 0 ? source.length : end + 2;
        body += source.slice(i, stop);
        i = stop;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === "`") {
        const quote = ch;
        let j = i + 1;
        while (j < source.length) {
          if (source[j] === "\\") {
            j += 2;
            continue;
          }
          if (source[j] === quote) {
            j += 1;
            break;
          }
          j += 1;
        }
        body += source.slice(i, j);
        i = j;
        continue;
      }
      if (ch === "{") depth += 1;
      if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          i += 1;
          break;
        }
      }
      body += ch;
      i += 1;
    }
    blocks.push({ body: body, line: source.slice(0, catchStart).split("\n").length });
    re.lastIndex = i;
  }
  return blocks;
}

const silentCatches = [];
for (const [file, source] of [
  ["src/core.js", coreSource],
  ["src/index.js", indexSource],
]) {
  for (const block of catchBlocks(source)) {
    const clean = block.body.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1").trim();
    const where = file + ":" + block.line;
    if (clean.length === 0) {
      silentCatches.push(where + " empty catch");
      continue;
    }
    const reports = /console\.(log|error|warn)\s*\(|keeperLog\s*\(|logStoreFailure\s*\(|\bthrow\b|\bjson\s*\(|return\s*\{\s*error\s*:/.test(clean);
    if (!reports) {
      silentCatches.push(where + " catch has no report: " + clean.slice(0, 90).replace(/\s+/g, " "));
    }
  }
}
check(
  "no-silent-failure:catches",
  silentCatches.length === 0,
  "silent catch block(s) in the Worker: " + silentCatches.join("; ")
);

const emptyFallbacks = [];
for (const [file, source] of [
  ["src/core.js", coreSource],
  ["src/index.js", indexSource],
]) {
  for (const m of source.matchAll(/Array\.isArray\([^)]*\)\s*\?[^;\n]*:\s*\[\]/g)) {
    emptyFallbacks.push(file + ": " + m[0].slice(0, 80));
  }
}
check(
  "no-silent-failure:array-fallbacks",
  emptyFallbacks.length === 0,
  "a list read falls back to an empty list: " + emptyFallbacks.join("; ")
);

// 10. Proof documents name the real main commit, not a stale one.
//     The docs record the main commit of the proof run. Update this pair only
//     when the proof run is repeated on a newer main commit.
const expectedMainFull = "2f8e6faa4dd6add1d13823e9d9bf129843e2e56c";
const expectedMainShort = expectedMainFull.slice(0, 7);
const liveShortMatch = /compared with the code on `main` at `([0-9a-f]+)`/.exec(liveDoc);
const liveFullMatch = /Main tree read:\s*`([0-9a-f]+)`/.exec(liveDoc);
const proofBaseHashes = [...proofs.matchAll(/working tree based on\s*`([0-9a-f]+)`/g)].map((m) => m[1]);
const mainnetMatch = /Status at the docs pass on `([0-9a-f]+)`/.exec(mainnet);
const staleCommitClaims = [];
if (!liveShortMatch || liveShortMatch[1] !== expectedMainShort) {
  staleCommitClaims.push("RELAY-LIVE-VS-MAIN main at " + (liveShortMatch ? liveShortMatch[1] : "missing"));
}
if (!liveFullMatch || liveFullMatch[1] !== expectedMainFull) {
  staleCommitClaims.push("RELAY-LIVE-VS-MAIN main tree read " + (liveFullMatch ? liveFullMatch[1] : "missing"));
}
if (proofBaseHashes.length === 0) staleCommitClaims.push("PROOFS working tree base missing");
for (const hash of proofBaseHashes) {
  if (hash !== expectedMainFull) staleCommitClaims.push("PROOFS working tree base " + hash);
}
if (!mainnetMatch || mainnetMatch[1] !== expectedMainShort) {
  staleCommitClaims.push("MAINNET docs pass " + (mainnetMatch ? mainnetMatch[1] : "missing"));
}
const uniqueStaleClaims = [...new Set(staleCommitClaims)];
check(
  "proofs:main-commit-current",
  uniqueStaleClaims.length === 0,
  "docs must name the real main commit " + expectedMainShort + " (" + expectedMainFull + "): " + uniqueStaleClaims.join("; ")
);

// 11. The deploy gate syntax pass and check list cover every test file in test/.
const gateScript = read(join(root, "scripts/gate.sh"));
const testFiles = readdirSync(join(root, "test")).filter((name) => name.endsWith(".test.mjs")).sort();
const syntaxLine = (/for f in ([^\n]*)\ndo/.exec(gateScript) || [])[1] || "";
const runLine = (/for cmd in ([^\n]*)\ndo/.exec(gateScript) || [])[1] || "";
const missingSyntaxTests = testFiles.filter((name) => !syntaxLine.split(/\s+/).includes("test/" + name));
const missingRunTests = testFiles.filter((name) => !runLine.includes('"node test/' + name + '"'));
check(
  "gate:syntax-covers-tests",
  testFiles.length > 0 && missingSyntaxTests.length === 0,
  "scripts/gate.sh syntax pass misses test files: " + (missingSyntaxTests.join(", ") || "none found")
);
check(
  "gate:runs-every-test-file",
  testFiles.length > 0 && missingRunTests.length === 0,
  "scripts/gate.sh check list misses test files: " + (missingRunTests.join(", ") || "none found")
);

console.log("");
console.log(pass + " pass, " + fail + " fail");
process.exit(fail === 0 ? 0 : 1);
