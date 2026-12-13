#!/usr/bin/env node
// Check the skills folder. A skill with no trigger is a skill nobody loads.
// A skill that names a file which is gone sends a reader to a dead end.
import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = dirname(here);
const MAX_BODY_LINES = 300;
const MIN_DESCRIPTION = 80;
const PATH_PREFIX = /^(src|test|scripts|supabase|skills)\//;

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
}

console.log("");
console.log(pass + " pass, " + fail + " fail");
process.exit(fail === 0 ? 0 : 1);
