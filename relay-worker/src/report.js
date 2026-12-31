// PURPOSE: Error reporter for the relay Worker: sends one row to this relay's own.
// Error reporter for the relay Worker: sends one row to this relay's own
// POST /errors route with the RELAY_TOKEN bearer. The call site keeps its
// local log line; this is the ledger record.
//
// It never throws. On any failure it prints one loud line to stderr naming
// the reason and the route, and returns false. It returns true only when
// POST /errors answered 201.

const ERRORS_ROUTE_URL = "https://honeycomb-relay.chronos707.workers.dev/errors";
const REPORT_TIMEOUT_MS = 2000;
const PROJECT = "honeycomb-relay";
const KIND = "relay_error";

function loud(reason, source, route, target) {
  console.error(
    "reportError: POST /errors failed: " + reason + " (target " + target + ", route " + route + ", source " + source + ")"
  );
  return false;
}

export async function reportError(err, context) {
  let target = ERRORS_ROUTE_URL;
  let source = "relay-worker";
  let route = "/errors";
  try {
    const ctx = context && typeof context === "object" ? context : {};
    const env = ctx.env && typeof ctx.env === "object" ? ctx.env : {};
    if (typeof ctx.source === "string" && ctx.source.trim() !== "") source = ctx.source.trim();
    if (typeof ctx.route === "string" && ctx.route.trim() !== "") route = ctx.route.trim();
    const token = typeof env.RELAY_TOKEN === "string" ? env.RELAY_TOKEN.trim() : "";
    const rawReason = err && err.message !== undefined ? String(err.message) : String(err);
    if (token === "") return loud("RELAY_TOKEN is missing", source, route, target);
    const scrub = (value) => String(value).split(token).join("[redacted]").slice(0, 800);
    const reason = scrub(rawReason);
    const name = err && err.name ? scrub(err.name) : "Error";
    const stack = err && err.stack ? scrub(err.stack) : "";
    const timeoutMs = Math.min(Math.max(Number(ctx.timeoutMs) || REPORT_TIMEOUT_MS, 1), REPORT_TIMEOUT_MS);
    const row = {
      project: PROJECT,
      kind: KIND,
      severity: "error",
      subject: (route + ": " + reason).slice(0, 500),
      detail: { route: route, source: source, name: name, message: reason, stack: stack },
      source: source,
    };
    const controller = new AbortController();
    let timer = null;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve({ timedOut: true });
      }, timeoutMs);
    });
    const sent = fetch(target, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + token },
      body: JSON.stringify(row),
      signal: controller.signal,
    })
      .then((res) => ({ res: res }))
      .catch((error) => ({ error: error }));
    const result = await Promise.race([sent, timeout]);
    clearTimeout(timer);
    if (result.timedOut) return loud("timeout after " + timeoutMs + "ms", source, route, target);
    if (result.error) {
      const why =
        result.error && result.error.name === "AbortError"
          ? "timeout after " + timeoutMs + "ms"
          : result.error && result.error.message
            ? result.error.message
            : String(result.error);
      return loud(scrub(why), source, route, target);
    }
    if (result.res && result.res.status === 201) return true;
    return loud("HTTP " + (result.res ? result.res.status : "no response"), source, route, target);
  } catch (error) {
    const why = error && error.message ? String(error.message) : String(error);
    return loud(why, source, route, target);
  }
}
