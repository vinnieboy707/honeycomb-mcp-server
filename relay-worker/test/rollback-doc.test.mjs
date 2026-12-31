// PURPOSE: Checks that docs/INDEX.md keeps the relay deploy and rollback section, and.
// Checks that docs/INDEX.md keeps the relay deploy and rollback section, and
// that docs/RELAY-DEPLOY-ROLLBACK.md keeps the deploy, gate, rollback, KV backup,
// secret, token scope, and post-rollback checks.
//
//   node test/rollback-doc.test.mjs

import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const repo = join(root, "..");

let pass = 0;
let fail = 0;

function check(name, condition, why) {
  if (condition) {
    pass += 1;
    console.log("  ok   " + name);
  } else {
    fail += 1;
    console.log("  FAIL " + name + " -> " + why);
  }
}

const indexPath = join(repo, "docs/INDEX.md");
const docPath = join(repo, "docs/RELAY-DEPLOY-ROLLBACK.md");
const index = existsSync(indexPath) ? readFileSync(indexPath, "utf8") : "";
const doc = existsSync(docPath) ? readFileSync(docPath, "utf8") : "";

const lines = index.split("\n");
const at = lines.findIndex((line) => line.trim() === "## Relay deploy and rollback");
const next = at < 0 ? -1 : lines.findIndex((line, i) => i > at && line.startsWith("## "));
const section = at < 0 ? [] : lines.slice(at + 1, next < 0 ? lines.length : next);

check(
  "docs-index:rollback-section",
  at >= 0 && section.some((line) => line.includes("RELAY-DEPLOY-ROLLBACK.md")),
  "docs/INDEX.md needs a '## Relay deploy and rollback' section that links RELAY-DEPLOY-ROLLBACK.md"
);
check(
  "rollback-doc:exists",
  doc.length > 0,
  "docs/RELAY-DEPLOY-ROLLBACK.md is missing or empty"
);
check(
  "rollback-doc:gate-red-line",
  doc.includes("sh relay-worker/scripts/gate.sh") &&
    /do not deploy/i.test(doc) &&
    /red check means[\s\S]*no deploy/i.test(doc) &&
    doc.includes("Exit code must be `0`"),
  "the doc needs the gate command and the red line: do not deploy if the gate fails"
);
check(
  "rollback-doc:deploy-command",
  doc.includes("npx --yes wrangler@4 deploy --name honeycomb-relay") &&
    doc.includes('CLOUDFLARE_API_TOKEN="$CLOUDFLARE_API_TOKEN"') &&
    doc.includes("CLOUDFLARE_ACCOUNT_ID=9507f0895055433a6cff3200026759ea"),
  "the doc needs the deploy command with the account id and a CLOUDFLARE_API_TOKEN env reference"
);
check(
  "rollback-doc:secrets-and-scope",
  doc.includes("RELAY_TOKEN") &&
    doc.includes("KEEPER_TOKEN") &&
    doc.includes("KEEPER_HMAC_SECRET") &&
    doc.includes("Workers Scripts") &&
    doc.includes("Workers KV Storage") &&
    doc.includes("Specified Workers"),
  "the doc needs the required secrets and the token scope"
);
check(
  "rollback-doc:rollback-and-backup",
  doc.includes("npx --yes wrangler@4 deployments list --name honeycomb-relay") &&
    doc.includes("npx --yes wrangler@4 rollback <VERSION_ID> --name honeycomb-relay") &&
    doc.includes("npx --yes wrangler@4 kv key list --namespace-id 2974d33f0a2046e7b26d4fc2d3991939 --remote") &&
    doc.includes('npx --yes wrangler@4 kv key get "<key>" --namespace-id 2974d33f0a2046e7b26d4fc2d3991939 --remote --text'),
  "the doc needs deployments list, rollback, KV key list, and KV key get commands"
);
check(
  "rollback-doc:post-rollback-checks",
  doc.includes("/health") &&
    doc.includes("200") &&
    doc.includes("/keeper/history") &&
    doc.includes("401"),
  "the doc must check /health 200 and /keeper/history 401 without a token after rollback"
);
check(
  "rollback-doc:not-verified",
  doc.includes("Not verified in this pass") && /not run/.test(doc),
  "the doc must say which commands were not run or verified"
);

console.log("");
console.log(pass + " pass, " + fail + " fail");
process.exit(fail === 0 ? 0 : 1);
