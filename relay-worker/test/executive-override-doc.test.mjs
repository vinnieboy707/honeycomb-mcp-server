// PURPOSE: Checks that docs/COUNCIL.md and relay-worker/POLICY.md keep Chenzo's voting.
// Checks that docs/COUNCIL.md and relay-worker/POLICY.md keep Chenzo's voting
// and executive override rule, the 13-seat vote rule, and the pending P-0001
// vote record.
//
//   node test/executive-override-doc.test.mjs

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

const rule =
  "Voting is open to every bot, cell and council seat. " +
  "Executive decisions can be overridden by Chenzo only. " +
  "No bot, cell, relay or automatic process may override, veto or reverse an executive decision of Chenzo or the main VP. " +
  "Chenzo's override is logged as his and only his.";

function readDoc(rel) {
  const path = join(repo, rel);
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

function flat(text) {
  return text.replace(/\s+/g, " ").trim();
}

const council = readDoc("docs/COUNCIL.md");
const policy = readDoc("relay-worker/POLICY.md");

check(
  "executive-override:council-doc",
  flat(council).includes(rule),
  "docs/COUNCIL.md must keep the exact voting and executive override rule"
);
check(
  "executive-override:policy-doc",
  flat(policy).includes(rule),
  "relay-worker/POLICY.md must keep the exact voting and executive override rule"
);
check(
  "executive-override:council-keeps-13-seats",
  council.includes("Today that is 13 cells") &&
    council.includes("With N = 13, a change needs **10 yes votes**") &&
    council.includes("Who votes (13 cells):"),
  "docs/COUNCIL.md must keep the 13-seat vote rule and the P-0001 voter list"
);
check(
  "executive-override:p-0001-pending",
  council.includes("Vote status: **pending**") &&
    council.includes("state = `pending`; yes = 0; no = 0; veto = 0; missing = 13"),
  "docs/COUNCIL.md must keep the pending P-0001 vote record"
);

console.log("");
console.log(pass + " pass, " + fail + " fail");
process.exit(fail === 0 ? 0 : 1);
