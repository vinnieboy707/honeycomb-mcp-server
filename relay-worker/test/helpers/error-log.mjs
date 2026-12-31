// PURPOSE: Verbatim copy of the one error_log writer: aave-keeper-base src/error-log.mjs.
// Verbatim copy of the one error_log writer: aave-keeper-base src/error-log.mjs
// at commit 0bea432 (m260/m262), plus the pacificTime helper it imports from
// aave-keeper-base src/ladders.mjs lines 48-64. honeycomb-mcp-server has no
// public.error_log writer; relay-worker/test/error-path.test.mjs loads this copy
// so the honeycomb gate can prove the real client's row shape and loud failures.
// No behaviour change: the client code below is copied as is.

function pacificTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) throw new Error('readAt is not a valid time');
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')} ${get('timeZoneName')}`;
}

/**
 * One error path for every project.
 *
 * Every error row uses one schema and is written to `public.error_log`. When
 * that table does not exist, the writer and the reader fall back to the shared
 * `public.cell_log` table with the same columns. A project never writes errors
 * only to its own file.
 *
 * A failed read or write returns `{ ok: false, reason }` with FAILED in the
 * reason. The Supabase key is scrubbed and never printed.
 */

export const ERROR_LOG_TABLE = 'error_log';
export const FALLBACK_ERROR_TABLE = 'cell_log';
export const ERROR_SEVERITIES = Object.freeze(['info', 'warn', 'error', 'critical']);
export const ERROR_COLUMNS = Object.freeze([
  'project',
  'kind',
  'severity',
  'subject',
  'detail',
  'source',
  'read_at_pt',
  'status',
  'signature',
  'solomon_feedback_ref',
]);

const URL_NAMES = ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'];
const KEY_NAMES = ['SUPABASE_SECRET_KEY', 'SERVICE_ROLE_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SERVICE_KEY', 'SUPABASE_KEY'];
const SECRET_KEYS = /private[_-]?key|seed|mnemonic|signed[_-]?tx|raw[_-]?transaction|secret|token/i;
const PLAIN = /^[a-z][a-z0-9_-]{0,62}$/;

export function errorSignature(project, kind, subject) {
  return `${String(project).trim().toLowerCase()}:${String(kind).trim().toLowerCase()}:${String(subject).trim().toLowerCase().slice(0, 160)}`;
}

function target(env) {
  const rawUrl = URL_NAMES.map((name) => (env ? env[name] : undefined)).map((value) => (typeof value === 'string' ? value.trim() : '')).find((value) => value !== '');
  if (rawUrl === undefined) return { ok: false, reason: 'FAILED no-url: set SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL' };
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: 'FAILED bad-url: Supabase URL is not a URL' };
  }
  if (parsed.protocol !== 'https:') return { ok: false, reason: 'FAILED bad-url: Supabase URL must be https' };
  const key = KEY_NAMES.map((name) => (env ? env[name] : undefined)).map((value) => (typeof value === 'string' ? value.trim() : '')).find((value) => value !== '');
  if (key === undefined) return { ok: false, reason: `FAILED no-key: set ${KEY_NAMES.join(', ')}` };
  return { ok: true, url: parsed.origin, key };
}

function safe(text, key) {
  return String(text).split(key).join('[redacted]').slice(0, 240);
}

export function buildErrorRow(input) {
  const project = String(input.project ?? '').trim();
  const kind = String(input.kind ?? '').trim();
  const subject = String(input.subject ?? '').trim();
  const source = String(input.source ?? '').trim();
  if (!PLAIN.test(project)) throw new Error('error project must be a plain identifier');
  if (!PLAIN.test(kind)) throw new Error('error kind must be a plain identifier');
  if (subject === '') throw new Error('error subject is required');
  if (source === '') throw new Error('error source is required');
  if (!ERROR_SEVERITIES.includes(input.severity)) {
    throw new Error(`error severity must be one of ${ERROR_SEVERITIES.join(', ')}`);
  }
  const detail = input.detail ?? {};
  if (typeof detail !== 'object' || detail === null || Array.isArray(detail)) throw new Error('error detail must be an object');
  for (const key of Object.keys(detail)) {
    if (SECRET_KEYS.test(key)) throw new Error(`error detail field ${key} looks like a secret and is refused`);
  }
  return {
    project,
    kind,
    severity: input.severity,
    subject: subject.slice(0, 500),
    detail,
    source,
    read_at_pt: pacificTime(input.readAt),
    status: input.status ?? 'new',
    signature: errorSignature(project, kind, subject),
    solomon_feedback_ref: input.solomon_feedback_ref ?? null,
  };
}

async function requestError(table, init, cfg, fetchImpl, suffix = '') {
  let response;
  try {
    response = await fetchImpl(`${cfg.url}/rest/v1/${table}${suffix}`, init);
  } catch (error) {
    const why = error && error.message ? error.message : String(error);
    return { ok: false, status: 0, reason: `FAILED ${table} unreachable: ${safe(why, cfg.key)}` };
  }
  const body = await response.text();
  if (response.status < 200 || response.status >= 300) {
    const missing =
      response.status === 404 ||
      /PGRST205|does not exist|Could not find the table/i.test(body);
    return { ok: false, status: response.status, missing, reason: `FAILED ${table} http ${response.status}: ${safe(body, cfg.key)}` };
  }
  return { ok: true, status: response.status, body };
}

/**
 * Writes one error row to `public.error_log`, with `public.cell_log` as the
 * fallback when the first table is missing. One schema, one path.
 */
export async function writeError(input, options = {}) {
  let row;
  try {
    row = buildErrorRow(input);
  } catch (error) {
    return { ok: false, reason: `FAILED ${error instanceof Error ? error.message : String(error)}` };
  }
  const cfg = target(options.env ?? process.env);
  if (!cfg.ok) return cfg;
  const fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));
  const init = {
    method: 'POST',
    headers: {
      apikey: cfg.key,
      authorization: `Bearer ${cfg.key}`,
      'content-type': 'application/json',
      prefer: 'return=minimal',
    },
    body: JSON.stringify(row),
    signal: AbortSignal.timeout(options.timeoutMs ?? 5_000),
  };
  const first = await requestError(ERROR_LOG_TABLE, init, cfg, fetchImpl);
  if (first.ok) return { ok: true, table: ERROR_LOG_TABLE, status: first.status };
  if (!first.missing) return first;
  const second = await requestError(FALLBACK_ERROR_TABLE, init, cfg, fetchImpl);
  if (second.ok) return { ok: true, table: FALLBACK_ERROR_TABLE, status: second.status };
  return second;
}

/** Reads every error row newer than `since` (ISO time), newest first few first. */
export async function readErrorsSince(since, options = {}) {
  const when = new Date(since);
  if (Number.isNaN(when.getTime())) return { ok: false, reason: 'FAILED bad-since: since must be an ISO timestamp' };
  const cfg = target(options.env ?? process.env);
  if (!cfg.ok) return cfg;
  const fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));
  const query = `?select=*&order=ts.asc&ts=gt.${encodeURIComponent(when.toISOString())}`;
  const init = {
    method: 'GET',
    headers: { apikey: cfg.key, authorization: `Bearer ${cfg.key}`, accept: 'application/json' },
    signal: AbortSignal.timeout(options.timeoutMs ?? 5_000),
  };
  for (const table of [ERROR_LOG_TABLE, FALLBACK_ERROR_TABLE]) {
    const result = await requestError(table, init, cfg, fetchImpl, query);
    if (result.ok) {
      let rows;
      try {
        rows = JSON.parse(result.body || '[]');
      } catch {
        return { ok: false, reason: `FAILED ${table} read: response is not JSON` };
      }
      if (!Array.isArray(rows)) return { ok: false, reason: `FAILED ${table} read: response is not an array` };
      return { ok: true, table, rows, since: when.toISOString() };
    }
    if (!result.missing) return result;
  }
  return { ok: false, reason: 'FAILED no error table: neither public.error_log nor public.cell_log answered' };
}
