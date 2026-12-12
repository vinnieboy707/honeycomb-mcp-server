// Anti-regression check for the relay.
//
// It reads contract.json and compares the frozen facts with src/index.js and
// wrangler.toml. It needs no network and no package.
//
// Run:  node test/regression.test.mjs
// Exit 0 = the contract holds. Exit 1 = a frozen fact changed.
//
// A failure prints four lines:
//   WHY   - what broke and what it costs
//   FIX   - the exact step to put it back
//   ALT   - the way to change the contract on purpose
//   DOC   - the link to read first

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

const contract = JSON.parse(readFileSync(join(root, "contract.json"), "utf8"));
const source = readFileSync(join(root, contract.source.file), "utf8");
const toml = readFileSync(join(root, "wrangler.toml"), "utf8");
const readme = readFileSync(join(root, "README.md"), "utf8");

let pass = 0;
let fail = 0;

function ok(name) {
  pass += 1;
  console.log("  ok   " + name);
}

function bad(id, what, why, fix, alt, doc) {
  fail += 1;
  console.log("  FAIL " + id);
  console.log("       WHY  " + what + " " + why);
  console.log("       FIX  " + fix);
  console.log("       ALT  " + alt);
  console.log("       DOC  " + doc);
}

function need(condition, id, what, why, fix, alt, doc) {
  if (condition) ok(id);
  else bad(id, what, why, fix, alt, doc);
}

const doc = contract.source.doc;
const changeAlt =
  "Change contract.json in the same commit, write the reason in the commit " +
  "message, and add a line to README.md. A silent change is a regression.";

console.log("contract version " + contract.version + ", frozen " + contract.frozen_at);

// 1. Every endpoint still exists in the code.
for (const e of contract.endpoints) {
  need(
    source.includes('"' + e.path + '"') || source.includes("'" + e.path + "'"),
    "endpoint:" + e.id,
    "Route " + e.path + " is not in " + contract.source.file + ".",
    e.why,
    "Put the route back, or restore the file from the last good commit: " +
      "git log --oneline -- " + contract.source.file,
    changeAlt,
    doc
  );
}

// 2. The README still lists the endpoint, so the docs match the code.
for (const e of contract.endpoints) {
  need(
    readme.includes(e.path),
    "docs:" + e.id,
    "README.md does not mention " + e.path + ".",
    "A client reads the README. A route with no line here is a silent change.",
    "Add " + e.path + " to the Endpoints list in README.md.",
    changeAlt,
    doc
  );
}

// 3. Every frozen constant is still the same text.
for (const c of contract.constants) {
  need(
    source.includes(c.text),
    "const:" + c.id,
    "The code no longer holds: " + c.text,
    c.why,
    "Put this exact text back: " + c.text,
    changeAlt,
    doc
  );
}

// 4. The dangerous patterns are still absent.
for (const f of contract.forbidden) {
  need(
    !source.includes(f.text),
    "forbid:" + f.id,
    "The code now holds the text \"" + f.text + "\".",
    f.why,
    "Remove it. If a comment needs the word, write it in words, not as code.",
    "There is no allowed change to this rule. It is a safety limit.",
    doc
  );
}

// 5. wrangler.toml keeps the bindings, the crons and the secret name.
const w = contract.wrangler;
need(toml.includes('binding = "' + w.kv_binding + '"'), "toml:kv", "The KV binding " + w.kv_binding + " is gone.", "The Worker cannot read one message without it.", "Put the [[kv_namespaces]] block back with binding = \"" + w.kv_binding + "\".", changeAlt, w.doc);
need(toml.includes('binding = "' + w.ai_binding + '"'), "toml:ai", "The AI binding " + w.ai_binding + " is gone.", "/ai and /embed answer 502 without it.", "Put the [ai] block back.", changeAlt, w.doc);
for (const cron of w.crons) {
  need(toml.includes('"' + cron + '"'), "toml:cron:" + cron.replace(/ /g, "_"), "The cron \"" + cron + "\" is gone.", "A missing cron stops the daily check or the watchdog.", "Put the string back in crons = [...].", changeAlt, w.doc);
}
need(toml.includes(w.secret_name), "toml:secret", "The name " + w.secret_name + " is gone from wrangler.toml.", "The deploy note must name the secret you set.", "Put the comment line back: npx wrangler secret put " + w.secret_name, changeAlt, w.doc);

// 6. The contract file itself is readable and complete.
need(contract.endpoints.length >= 11, "contract:endpoints", "contract.json lists " + contract.endpoints.length + " endpoints.", "The list must cover every route or the check misses one.", "Add the missing route to contract.json.", changeAlt, doc);
need(contract.forbidden.length >= 4, "contract:forbidden", "contract.json lists " + contract.forbidden.length + " forbidden patterns.", "A short list lets unsafe code in.", "Add the pattern back.", changeAlt, doc);

console.log("");
console.log(pass + " pass, " + fail + " fail");
process.exit(fail === 0 ? 0 : 1);
