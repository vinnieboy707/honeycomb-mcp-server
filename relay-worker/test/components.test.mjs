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

console.log("");
console.log(pass + " pass, " + fail + " fail");
process.exit(fail === 0 ? 0 : 1);
