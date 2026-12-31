// PURPOSE: Version in package.json because the Worker is plain ESM JavaScript with no.
// ESLint flat config for the relay Worker (m285). ESLint is pinned to an exact
// version in package.json because the Worker is plain ESM JavaScript with no
// build step: ESLint reads the same files the Worker and tests run.

import js from "@eslint/js";

// Web and Cloudflare Worker globals used by src/ and the tests.
const workerGlobals = {
  AbortController: "readonly",
  AbortSignal: "readonly",
  Blob: "readonly",
  Headers: "readonly",
  Request: "readonly",
  Response: "readonly",
  TextDecoder: "readonly",
  TextEncoder: "readonly",
  URL: "readonly",
  URLSearchParams: "readonly",
  WebSocket: "readonly",
  atob: "readonly",
  btoa: "readonly",
  clearInterval: "readonly",
  clearTimeout: "readonly",
  console: "readonly",
  crypto: "readonly",
  fetch: "readonly",
  // src/index.js loadCore falls back to Node APIs when a test harness loads the
  // module from a data: URL; the Worker path never reaches that block.
  process: "readonly",
  queueMicrotask: "readonly",
  setInterval: "readonly",
  setTimeout: "readonly",
  structuredClone: "readonly",
};

// Node globals used by test/, scripts/ and this config file.
const nodeGlobals = {
  ...workerGlobals,
  Buffer: "readonly",
  Deno: "readonly",
};

export default [
  {
    // supabase/ holds Deno TypeScript for the edge function, not Worker JS.
    ignores: ["node_modules/**", "supabase/**"],
  },
  js.configs.recommended,
  {
    files: ["src/**/*.js"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: workerGlobals,
    },
  },
  {
    files: ["test/**/*.mjs", "scripts/**/*.mjs", "skills/**/*.mjs", "eslint.config.js"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: nodeGlobals,
    },
  },
  {
    rules: {
      // Callback signatures and catch bindings keep their argument names so a
      // thrown value is handled by position, even when the body does not use it.
      "no-unused-vars": ["error", { args: "none", caughtErrors: "none" }],
      // The Worker sets fail-closed defaults (false, 0, empty) before a try
      // block and the test setup does the same; the rule asks for the default
      // to move into the catch branch, which is a style change, not a fault.
      "no-useless-assignment": "off",
      // Existing throws keep their exact message text read by tests and
      // clients. The caught error is logged or redacted before the throw, so
      // attaching it as cause would add no data and could leak a secret.
      "preserve-caught-error": "off",
    },
  },
  {
    // Test fixtures are malformed JSON on purpose; they are data, not code.
    ignores: ["test/fixtures/**"],
  },
];
