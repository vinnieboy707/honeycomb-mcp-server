// PURPOSE: Red-proof preload for test/quoter-preflight.test.mjs.
// Red-proof preload for test/quoter-preflight.test.mjs.
// Loaded with node --import before scripts/quoter-preflight.mjs so every read fails
// without touching the network. The CLI must print FAILED and exit non-zero.
globalThis.fetch = async () => {
  throw new Error("red-proof forced read failure");
};
