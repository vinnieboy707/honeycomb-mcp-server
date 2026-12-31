// PURPOSE: Checks that the component map is complete.
// Checks that the component map is complete.
//
//   node test/components.test.mjs
//
// It reads COMPONENTS.md and, for every row of the map:
//   - the file in column 2 must exist
//   - the input, the output and the feedback cells must hold words
//
// A part with no feedback fails in silence. That is the thing this check stops.

import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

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

const text = readFileSync(join(root, "COMPONENTS.md"), "utf8");

// Take the rows of the first table only: the map, not the notes below it.
const rows = [];
for (const line of text.split("\n")) {
  const t = line.trim();
  if (!t.startsWith("|")) continue;
  if (t.startsWith("| ---") || t.startsWith("|---")) continue;
  if (t.startsWith("| Component ")) continue;
  const cells = t.slice(1, t.length - 1).split("|").map((c) => c.trim());
  if (cells.length !== 5) {
    bad("row-shape", "a row has " + cells.length + " cells, want 5: " + t.slice(0, 60));
    continue;
  }
  rows.push({ name: cells[0], file: cells[1], input: cells[2], output: cells[3], feedback: cells[4] });
}

if (rows.length === 0) {
  bad("map", "COMPONENTS.md holds no component row");
}

for (const r of rows) {
  const id = "component:" + r.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  const file = r.file.replace(/`/g, "").trim();

  // Most files sit in this folder. The GitHub check sits at the repo root, two
  // levels up, so both places are tried before the row is called a failure.
  const places = [join(root, file), join(root, "..", file), join(root, "..", "..", file)];
  const found = places.some(function (p) { return existsSync(p); });
  if (found) ok(id + ":file");
  else bad(id + ":file", "no file at " + file + " (looked in relay-worker/, the repo folder and the repo root)");

  for (const [label, value] of [
    ["input", r.input],
    ["output", r.output],
    ["feedback", r.feedback],
  ]) {
    const v = value.replace(/`/g, "").trim();
    if (v.length > 2 && v !== "-" && v.toLowerCase() !== "none") ok(id + ":" + label);
    else bad(id + ":" + label, "column is empty. A part with no " + label + " is not mapped");
  }
}

// The map must still name the files that carry the safety rules.
const mustHave = ["src/index.js", "contract.json", "POLICY.md", "README.md"];
for (const f of mustHave) {
  const named = rows.some((r) => r.file.replace(/`/g, "").trim() === f);
  if (named) ok("named:" + f);
  else bad("named:" + f, "COMPONENTS.md does not map " + f);
}

// Every route in the relay source must be named in docs/COMPONENTS.md.
const docsText = readFileSync(join(root, "..", "docs", "COMPONENTS.md"), "utf8");
const routes = new Set();

const indexSource = readFileSync(join(root, "src", "index.js"), "utf8");
for (const m of indexSource.matchAll(/if \(path === "([^"]+)"\) \{([\s\S]*?)\n {4}\}/g)) {
  const routePath = m[1];
  const methods = [...m[2].matchAll(/if \(req\.method === "([A-Z]+)"\)/g)].map((x) => x[1]);
  for (const method of methods) routes.add(method + " " + routePath);
}

const coreSource = readFileSync(join(root, "src", "core.js"), "utf8");
for (const m of coreSource.matchAll(/if \(path === "([^"]+)"(?: && req\.method === "([A-Z]+)")?\)/g)) {
  routes.add((m[2] || "GET") + " " + m[1]);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const missingRoutes = [...routes].filter((route) => {
  const pattern = new RegExp("(^|[^A-Za-z0-9_/-])" + escapeRegExp(route) + "(?![A-Za-z0-9_/-])");
  return !pattern.test(docsText);
}).sort();

if (routes.size > 0 && missingRoutes.length === 0) {
  ok("routes:docs-COMPONENTS");
} else {
  bad("routes:docs-COMPONENTS", "missing from docs/COMPONENTS.md: " + (missingRoutes.join(", ") || "no routes found"));
}

// The proof table must have no duplicate commit proof row, and every commit
// hash in each Source cell must be 40 lowercase hex characters.
const proofsText = readFileSync(join(root, "..", "docs", "PROOFS.md"), "utf8");
const proofRows = [];
let inProofTable = false;
for (const line of proofsText.split("\n")) {
  const t = line.trim();
  if (t === "| Proof | Result | Source | Read time |") {
    inProofTable = true;
    continue;
  }
  if (!inProofTable) continue;
  if (!t.startsWith("|")) break;
  if (t.startsWith("| ---") || t.startsWith("|---")) continue;
  const cells = t.slice(1, t.length - 1).split("|").map((c) => c.trim());
  if (cells.length !== 4) {
    bad("proofs:commit-rows", "a PROOFS.md row has " + cells.length + " cells, want 4: " + t.slice(0, 60));
    continue;
  }
  proofRows.push(cells);
}

const badProofHashes = [];
const duplicateProofRows = [];
const seenProofRows = new Set();
for (const cells of proofRows) {
  const proofName = cells[0];
  const source = cells[2];
  for (const m of source.matchAll(/`([0-9a-fA-F]{7,})`/g)) {
    const hash = m[1];
    if (!/^[0-9a-f]{40}$/.test(hash)) badProofHashes.push(hash + " in " + proofName);
    else {
      const key = proofName + "|" + hash;
      if (seenProofRows.has(key)) duplicateProofRows.push(hash + " (" + proofName + ")");
      seenProofRows.add(key);
    }
  }
}

if (proofRows.length > 0 && badProofHashes.length === 0 && duplicateProofRows.length === 0) {
  ok("proofs:commit-rows");
} else {
  const why = [];
  if (proofRows.length === 0) why.push("no proof rows found");
  if (badProofHashes.length > 0) why.push("commit hash is not 40 lowercase hex: " + badProofHashes.join(", "));
  if (duplicateProofRows.length > 0) why.push("duplicate commit proof row: " + duplicateProofRows.join(", "));
  bad("proofs:commit-rows", why.join("; "));
}

console.log("");
console.log(pass + " pass, " + fail + " fail");
process.exit(fail === 0 ? 0 : 1);
