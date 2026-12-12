// relay-agent - the one write path from the Honeycomb relay into Chronos.
//
// The relay Worker holds no Supabase key. It calls this function with the shared
// relay token. The function holds the service role key and writes only the columns
// listed below. It never reads a private key, never signs a transaction and never
// touches executions, approvals or any trading table.
//
// Deploy: see ../../README.md. Set the function secret RELAY_TOKEN in Supabase.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set by Supabase itself.

type Row = Record<string, unknown>;

const MAX_ROWS = 50;

// Table -> the exact columns this function may write.
const TABLES: Record<string, { cols: string[]; conflict?: string; kinds?: string[] }> = {
  agent_events: {
    cols: ["ts", "agent", "severity", "source", "message", "action", "outcome", "detail"],
  },
  ai_findings: {
    cols: ["at", "rule", "table_name", "severity", "message", "proposal_key", "proposal_value"],
  },
  reports: {
    cols: ["day", "kind", "title", "body", "critical"],
    kinds: ["daily-report", "alert", "build-request", "audit", "handoff"],
  },
  heartbeats: {
    cols: ["service", "ts", "mode", "version", "detail"],
    conflict: "service",
  },
  watchdog_state: {
    cols: ["service", "down", "since"],
    conflict: "service",
  },
};

const out = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

// Compare two strings without an early exit, so the time does not leak the match.
function same(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length || x.length === 0) return false;
  let d = 0;
  for (let i = 0; i < x.length; i = i + 1) d = d | (x[i] ^ y[i]);
  return d === 0;
}

function clip(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  if (text.length === 0) return undefined;
  return text.slice(0, max);
}

function keep(row: Row, cols: string[]): Row {
  const clean: Row = {};
  for (const key of cols) {
    if (row[key] !== undefined) clean[key] = row[key];
  }
  return clean;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return out(405, { error: "POST only" });

  const want = Deno.env.get("RELAY_TOKEN") ?? "";
  if (want.length === 0) return out(503, { error: "RELAY_TOKEN is not set for this function" });
  const header = req.headers.get("authorization") ?? "";
  const got = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!same(got, want)) return out(401, { error: "bad or missing token" });

  let body: any;
  try {
    body = await req.json();
  } catch {
    return out(400, { error: "body must be JSON" });
  }

  const table = String(body?.table ?? "");
  const spec = TABLES[table];
  if (!spec) return out(400, { error: "unknown table" });

  const input: Row[] = Array.isArray(body?.rows) ? body.rows : [];
  if (input.length === 0 || input.length > MAX_ROWS) return out(400, { error: `rows must be 1..${MAX_ROWS}` });

  const rows: Row[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out(400, { error: "each row must be an object" });
    const row = keep(raw as Row, spec.cols);

    if (table === "reports") {
      if (spec.kinds && !spec.kinds.includes(String(row.kind))) return out(400, { error: "bad report kind" });
      const title = clip(row.title, 200);
      if (!title) return out(400, { error: "report title is required" });
      row.title = title;
      row.day = clip(row.day, 10) ?? new Date().toISOString().slice(0, 10);
      row.body = row.body && typeof row.body === "object" ? row.body : {};
      row.critical = row.critical === true;
    }

    if (table === "agent_events") {
      const agent = clip(row.agent, 40);
      const severity = clip(row.severity, 20);
      const source = clip(row.source, 80);
      const message = clip(row.message, 2000);
      if (!agent || !severity || !source || !message) {
        return out(400, { error: "agent_events needs agent, severity, source and message" });
      }
      row.agent = agent;
      row.severity = severity;
      row.source = source;
      row.message = message;
      row.action = clip(row.action, 200);
      row.outcome = clip(row.outcome, 40);
      row.detail = row.detail && typeof row.detail === "object" ? row.detail : {};
      delete row.ts;
    }

    if (table === "ai_findings") {
      const rule = clip(row.rule, 80);
      const tableName = clip(row.table_name, 80);
      const severity = clip(row.severity, 20);
      const message = clip(row.message, 2000);
      if (!rule || !tableName || !severity || !message) {
        return out(400, { error: "ai_findings needs rule, table_name, severity and message" });
      }
      row.rule = rule;
      row.table_name = tableName;
      row.severity = severity;
      row.message = message;
      row.proposal_key = clip(row.proposal_key, 120);
      row.proposal_value = clip(row.proposal_value, 400);
      delete row.at;
    }

    if (table === "heartbeats") {
      const service = clip(row.service, 60);
      if (!service) return out(400, { error: "heartbeat needs a service" });
      row.service = service;
      row.mode = clip(row.mode, 40);
      row.version = clip(row.version, 40);
      row.detail = row.detail && typeof row.detail === "object" ? row.detail : {};
    }

    if (table === "watchdog_state") {
      const service = clip(row.service, 60);
      if (!service) return out(400, { error: "watchdog_state needs a service" });
      row.service = service;
      row.down = row.down === true;
      if (typeof row.since !== "string") delete row.since;
    }

    rows.push(row);
  }

  const base = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!base || !key) return out(503, { error: "Supabase env is missing" });

  const prefer = spec.conflict
    ? "return=representation,resolution=merge-duplicates"
    : "return=representation";
  const url = `${base}/rest/v1/${table}${spec.conflict ? `?on_conflict=${spec.conflict}` : ""}`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      apikey: key,
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
      prefer,
    },
    body: JSON.stringify(rows),
  });
  const text = await res.text();
  if (!res.ok) return out(422, { error: "write failed", status: res.status, detail: text.slice(0, 400) });

  let written: unknown = null;
  try {
    written = JSON.parse(text);
  } catch {
    written = null;
  }
  return out(200, { ok: true, table, written: rows.length, rows: written });
});
