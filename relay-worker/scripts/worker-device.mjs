#!/usr/bin/env node
// PURPOSE: Worker-device.mjs - the relay Worker's own device, for the project loop.
// worker-device.mjs - the relay Worker's own device, for the project loop.
//
// relay-agent accepts only calls signed by an approved device (Ed25519 over
// `${ts}.${body}`, headers x-device-pub, x-chronos-ts, x-chronos-sig). The Worker signs
// its loop copies as its own device, named "relay-worker". This script makes that
// device once, on the owner's machine, and enrolls it the way chronos-console's
// lib/device.cjs does (POST {op:"enroll", name, pubkey, ts, sig} to the release
// function, sig over `enroll.${ts}.${pubkey}.${name}`). The owner then approves it in
// the portal, like any other device.
//
// The private key is made here, written once to a file with mode 600, and never
// printed to the terminal. `secret` writes it only into a pipe, for
// `npx wrangler secret put RELAY_DEVICE_KEY`, and refuses when its output is a terminal.
//
//   node scripts/worker-device.mjs enroll       make the key if missing, enroll, print the next steps
//   node scripts/worker-device.mjs enroll --offline   make the key, print the public key and code, no network
//   node scripts/worker-device.mjs status       ask the release function whether the device is approved
//   node scripts/worker-device.mjs pub          print the public key (safe to share; it is the device id)
//   node scripts/worker-device.mjs secret | npx wrangler secret put RELAY_DEVICE_KEY
//
// The key file: RELAY_WORKER_DEVICE_KEY, or ~/.chronos/relay-worker.key.
// The release function: CHRONOS_RELEASE_BASE, or the built-in one below.
// Exit codes: 0 ok, 1 network or service error, 2 usage, 3 key file problem,
// 4 refused by the service, 5 `secret` asked to print to a terminal.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

const NAME = "relay-worker";
const BUILTIN_RELEASE = "https://cgahfflzotplqsanetbb.supabase.co/functions/v1/release";
const AGENT_URL = "https://cgahfflzotplqsanetbb.supabase.co/functions/v1/relay-agent";
const KEYFILE = process.env.RELAY_WORKER_DEVICE_KEY || path.join(os.homedir(), ".chronos", "relay-worker.key");
const BASE = process.env.CHRONOS_RELEASE_BASE || BUILTIN_RELEASE;

function fail(code, line) {
  console.error("worker-device: " + line);
  process.exit(code);
}

// Read the key, or make it when there is none. A new file is written with flag wx, so an
// existing key is never replaced, and mode 600, so only the owner can read it.
function loadKey(create) {
  let pem = null;
  try {
    pem = fs.readFileSync(KEYFILE, "utf8");
  } catch (e) {
    if (e.code !== "ENOENT") fail(3, "cannot read " + KEYFILE + ": " + e.code);
  }
  let made = false;
  if (pem === null) {
    if (!create) fail(3, "no key at " + KEYFILE + ". Run: node scripts/worker-device.mjs enroll");
    const { privateKey } = crypto.generateKeyPairSync("ed25519");
    pem = privateKey.export({ type: "pkcs8", format: "pem" });
    fs.mkdirSync(path.dirname(KEYFILE), { recursive: true, mode: 0o700 });
    fs.writeFileSync(KEYFILE, pem, { mode: 0o600, flag: "wx" });
    made = true;
  }
  const mode = fs.statSync(KEYFILE).mode & 0o777;
  if ((mode & 0o077) !== 0) fail(3, KEYFILE + " is readable by others (mode " + mode.toString(8) + "). Run: chmod 600 " + KEYFILE);
  let sk;
  try {
    sk = crypto.createPrivateKey(pem);
  } catch (e) {
    fail(3, KEYFILE + " is not a readable key");
  }
  if (sk.asymmetricKeyType !== "ed25519") fail(3, KEYFILE + " is not an Ed25519 key");
  const pub = crypto.createPublicKey(sk).export({ type: "spki", format: "der" }).toString("base64");
  return { sk, pub, made, sign: (msg) => crypto.sign(null, Buffer.from(msg), sk).toString("base64") };
}

// The pairing code the release function gives this key (same digest and alphabet).
function pairCode(pub) {
  const h = crypto.createHash("sha256").update(Buffer.from(pub, "base64")).digest();
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 8; i++) s += A[h[i] % 32];
  return s.slice(0, 4) + "-" + s.slice(4);
}

async function post(body, headers = {}) {
  let res;
  try {
    res = await fetch(BASE, { method: "POST", headers: { "content-type": "application/json", ...headers }, body, signal: AbortSignal.timeout(30000) });
  } catch (e) {
    fail(1, "the release function did not answer (" + (e && e.name ? e.name : "error") + "). Check the network and run it again.");
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) fail(res.status === 401 || res.status === 403 ? 4 : 1, "the release function answered HTTP " + res.status + ": " + String(j.error || "").slice(0, 200));
  return j;
}

function nextSteps(k, status) {
  const lines = [
    "",
    "Device id (public key, safe to share): " + k.pub,
    "Pairing code: " + pairCode(k.pub) + "   name: " + NAME,
    "Status: " + status,
    "",
    "Owner steps, one line each, run inside relay-worker/:",
  ];
  let n = 1;
  if (status !== "approved") {
    lines.push(n++ + ". Approve the device in your portal, Devices: name " + NAME + ", check the code is " + pairCode(k.pub) + ".");
    lines.push(n++ + ". node scripts/worker-device.mjs status");
  }
  lines.push(n++ + ". node scripts/worker-device.mjs secret | npx wrangler secret put RELAY_DEVICE_KEY");
  lines.push(n++ + ". node scripts/worker-device.mjs pub | npx wrangler secret put RELAY_DEVICE_PUB");
  lines.push(n++ + ". echo " + AGENT_URL + " | npx wrangler secret put RELAY_AGENT_URL");
  lines.push(n++ + ". sh scripts/gate.sh, then deploy as README.md says.");
  lines.push("The key stays in " + KEYFILE + " (mode 600). It is never printed. To stop the copies, revoke the device in the portal.");
  return lines.join("\n");
}

const [cmd, flag] = process.argv.slice(2);

if (cmd === "enroll") {
  const k = loadKey(true);
  if (k.made) console.log("Made a new device key at " + KEYFILE + " (mode 600).");
  if (flag === "--offline") {
    console.log(nextSteps(k, "not enrolled yet (offline); run node scripts/worker-device.mjs enroll"));
    process.exit(0);
  }
  const ts = String(Date.now());
  const answer = await post(JSON.stringify({ op: "enroll", name: NAME, pubkey: k.pub, ts, sig: k.sign(`enroll.${ts}.${k.pub}.${NAME}`) }));
  if (answer.code && answer.code !== pairCode(k.pub)) fail(4, "the service gave pairing code " + answer.code + ", this key makes " + pairCode(k.pub) + ". Stop and check CHRONOS_RELEASE_BASE.");
  console.log(nextSteps(k, String(answer.status || "unknown")));
} else if (cmd === "status") {
  const k = loadKey(false);
  const body = JSON.stringify({ op: "status" });
  const ts = String(Date.now());
  const answer = await post(body, { "x-device-pub": k.pub, "x-chronos-ts": ts, "x-chronos-sig": k.sign(`${ts}.${body}`) });
  console.log("status " + String(answer.status) + " · code " + String(answer.code));
  process.exit(answer.status === "approved" ? 0 : 4);
} else if (cmd === "pub") {
  process.stdout.write(loadKey(false).pub + "\n");
} else if (cmd === "secret") {
  if (process.stdout.isTTY) fail(5, "refused: this prints the private key. Pipe it: node scripts/worker-device.mjs secret | npx wrangler secret put RELAY_DEVICE_KEY");
  const k = loadKey(false);
  process.stdout.write(k.sk.export({ type: "pkcs8", format: "der" }).toString("base64") + "\n");
} else {
  console.error("usage: node scripts/worker-device.mjs enroll [--offline] | status | pub | secret");
  process.exit(2);
}
