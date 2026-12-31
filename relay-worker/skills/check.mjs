#!/usr/bin/env node
// PURPOSE: Check the skills folder. Four questions.
// Check the skills folder. Four questions:
//
//   1. Is each skill well formed: a folder, a name, a description with a trigger?
//   2. Does every path a skill names still exist, so a reader is not sent to a dead end?
//   3. Does two skills own the same constant? One fact, one owner.
//   4. Does the trigger map in AGENTS.md point at every skill?
//
// A skill with no trigger is a skill nobody loads. Two skills with one fact are two
// answers to one question, and the reader picks the wrong one.
import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = dirname(here);
const MAX_BODY_LINES = 300;
const MIN_DESCRIPTION = 80;
const PATH_PREFIX = /^(src|test|scripts|supabase|skills)\//;

// Words that are not a constant, even when they are in capitals.
const SHARED = new Set([
  "R1", "R2", "R3", "R6", "R7", "R9", "R10", "R11", "R12",
  "USDC", "KV", "TTL", "WHY", "FIX", "ALT", "DOC", "JSON", "HTTP", "UTC",
  "AGENTS", "README", "POLICY", "SKILL",
]);

let pass = 0;
let fail = 0;

function check(name, ok, detail) {
  if (ok) {
    pass = pass + 1;
    console.log("PASS " + name);
  } else {
    fail = fail + 1;
    console.log("FAIL " + name + (detail ? "  detail: " + detail : ""));
  }
}

function frontmatter(text) {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!m) return null;
  const box = {};
  const lines = m[1].split("\n");
  for (let i = 0; i < lines.length; i = i + 1) {
    const line = lines[i];
    const at = line.indexOf(":");
    if (at < 1) continue;
    box[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  box.__body = text.slice(m[0].length);
  return box;
}

const names = readdirSync(here).filter(function (entry) {
  return statSync(join(here, entry)).isDirectory();
});

check("the folder holds at least six skills", names.length >= 6, "got " + names.length);

const index = readFileSync(join(here, "README.md"), "utf8");
const agents = readFileSync(join(root, "AGENTS.md"), "utf8");
const owners = new Map(); // constant -> the skills that name it

for (let i = 0; i < names.length; i = i + 1) {
  const name = names[i];
  const file = join(here, name, "SKILL.md");
  check(name + ": has SKILL.md", existsSync(file));
  if (!existsSync(file)) continue;

  const text = readFileSync(file, "utf8");
  const fm = frontmatter(text);
  check(name + ": has frontmatter", fm !== null);
  if (!fm) continue;

  check(name + ": name matches the folder", fm.name === name, "got " + fm.name);
  check(name + ": name is lowercase, digits and hyphens", /^[a-z0-9-]+$/.test(String(fm.name)));
  check(
    name + ": description is long enough to trigger",
    String(fm.description || "").length >= MIN_DESCRIPTION,
    "got " + String(fm.description || "").length
  );
  check(
    name + ": description says when to use it",
    /Use (it )?when/.test(String(fm.description || "")),
    String(fm.description || "").slice(0, 60)
  );
  const bodyLines = fm.__body.split("\n").length;
  check(name + ": body stays under " + MAX_BODY_LINES + " lines", bodyLines <= MAX_BODY_LINES, "got " + bodyLines);
  check(name + ": the index lists it", index.indexOf("`" + name + "`") >= 0);
  check(
    name + ": the AGENTS.md trigger map points at it",
    agents.indexOf("skills/" + name + "/SKILL.md") >= 0
  );

  // Every path a skill names must exist, so a reader is never sent to a dead end.
  const found = String(fm.__body).match(/`[^`\n]+`/g) || [];
  let bad = 0;
  for (let j = 0; j < found.length; j = j + 1) {
    const raw = found[j].slice(1, -1).trim();
    if (!PATH_PREFIX.test(raw)) continue;
    if (/\s/.test(raw) || raw.indexOf("*") >= 0 || raw.indexOf("<") >= 0) continue;
    if (existsSync(join(root, raw))) continue;
    bad = bad + 1;
    console.log("     missing path in " + name + ": " + raw);
  }
  check(name + ": every path it names exists", bad === 0, bad + " missing");

  // A constant named in backticks belongs to one skill only.
  for (let j = 0; j < found.length; j = j + 1) {
    const raw = found[j].slice(1, -1).trim();
    if (!/^[A-Z][A-Z0-9_]{5,}$/.test(raw)) continue;
    if (SHARED.has(raw)) continue;
    if (!owners.has(raw)) owners.set(raw, []);
    if (owners.get(raw).indexOf(name) < 0) owners.get(raw).push(name);
  }
}

let shared = 0;
owners.forEach(function (who, constant) {
  if (who.length < 2) return;
  shared = shared + 1;
  console.log("     " + constant + " is owned by " + who.join(" and "));
});
check("one fact has one owner across the skills", shared === 0, shared + " shared constants");

console.log("");
console.log(pass + " pass, " + fail + " fail");
process.exit(fail === 0 ? 0 : 1);
