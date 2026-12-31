# Honeycomb Cloud MCP Server

> **Purpose (plain words):** The Honeycomb MCP server and Cloudflare relay worker. The MCP server gives AI agents on Chenzo's phone and LAN the Honeycomb tools over a local HTTP address; the relay worker gives the same system fixed HTTP routes and a scheduled cron relay, so a phone or agent can reach it from anywhere.
>
> **Status, verified 2026-12-31:** **WORKING.** Checks: `python3 -X dev -W error -m unittest discover -s tests` exit 0, and the relay-worker suite `node --test test/*.test.mjs` 26/26 exit 0. Live relay: `https://honeycomb-relay.chronos707.workers.dev/health` returns `{"ok":true}` (HTTP 200); other routes answer 401 without a token, as designed. Included in the USB "works" folder.
> **USB page:** https://vinnieboy707.github.io/chronos-docs/usb/out/INDEX.html

## How to use (beginner)

1. Install and start it on a Linux machine with one command: run the `gh api ... install.sh` line below, then `bash /tmp/hb-install.sh`.
2. Open the local UI at `http://127.0.0.1:8080/ui` (or the LAN address the installer prints).
3. To check the code on your computer, run `python3 -m unittest discover -s tests`. It must end with `OK` and exit 0.
4. The live relay answers `GET https://honeycomb-relay.chronos707.workers.dev/health` with HTTP 200.

The repo is private, so fetch the installer with your own `gh` login and run it — no root, no
`apt`, no `python3-venv` needed:

```bash
gh api -H "Accept: application/vnd.github.raw" repos/vinnieboy707/honeycomb-mcp-server/contents/install.sh > /tmp/hb-install.sh && bash /tmp/hb-install.sh
```

Want to see the plan first, changing nothing? Add `--check`:

```bash
bash /tmp/hb-install.sh --check
```

That is the whole install on `vdizzle`. It clones to `~/honeycomb_mcp_server`, creates
`~/.config/honeycomb/honeycomb.env` (mode 600, empty dRPC fields, an existing file is kept), then
picks a runtime: a venv if `python3 -m venv` actually works, otherwise the **system interpreter** —
the server is
stdlib-only, so both run identically. Requirements are empty, so `pip` is never called. It writes
`~/.config/systemd/user/honeycomb.service` with the interpreter it chose, enables lingering (or
prints the one `sudo loginctl enable-linger` line and carries on), starts the service, waits for
`/health` on 8080 and 8081, and prints the URL, including the LAN address you open on your phone.
If `/health` never answers it prints the last 40 log lines itself.

```
HONEYCOMB IS UP
  UI        http://127.0.0.1:8080/ui
  Phone     http://<lan-ip>:8080/ui
  MCP       POST http://127.0.0.1:8080/mcp
  SSE       GET  http://127.0.0.1:8080/sse
```

**Architect:** Vinny (Founder & CTO / vinnieboy707)
**Version:** 22.0.0-real-execution · runbook 15.0.0-master-canon

---

## Cloudflare relay

The relay Worker lives in [`relay-worker/`](relay-worker/README.md). Its live address is
`https://honeycomb-relay.chronos707.workers.dev`. It has its own gate, rules, cron
schedule, KV key map, and deploy steps. The latest live route check and the one-line
deploy command are in [`docs/RELAY-LIVE-VS-MAIN.md`](docs/RELAY-LIVE-VS-MAIN.md). The
keeper webhook detail is in [`docs/WEBHOOKS-RELAY.md`](docs/WEBHOOKS-RELAY.md). The
current tree is not deployed: plain probes at 2026-12-17T06:45:22Z found 16 of 19 built
route method pairs live and three keeper routes returning 404. This docs pass did not
deploy and did not use a token.

---

## What this is

Built from the two surviving canon documents — `HONEYCOMB-v22-mindstate.md` (v22.0.0-real-execution)
and `HONEYCOMB-runbook-v15.md` (v15.0.0-master-canon). They are archived verbatim in
[`canon/`](canon). There was no code to recover; this is a build from the spec, in Python 3,
against the launch command the mind state names:

> ```
> python3 honeycomb_mcp_server.py --hybrid 8080
> # http://127.0.0.1:8080/ui
> ```

One process serves both transports — **stdio** for local agent clients and **HTTP/SSE** on the
given port (`/mcp`, `/sse`) — plus the browser terminal at `/ui`. No config editing to start, and
no third-party package to install: nothing can fail on a clean machine for a missing wheel.

---

## What works, and is proven

| Area | Behaviour | Proof |
|---|---|---|
| Entry point | `python3 honeycomb_mcp_server.py --hybrid 8080` binds 8080, serves stdio + HTTP/SSE + `/ui` | live run, banner + `/health` 200 |
| `POST /chat` | `scan my directories` → real `os.scandir` walk; `audit` → real `ast.parse` audit; `update` → real `git fetch` + fast-forward | 36 files / 7 dirs / 471.8 KB returned from the real tree; 25 files / 4643 lines audited |
| Refusal | prompts with no implementation get `HTTP 422` + `NOT IMPLEMENTED…` and execute nothing | `mine bitcoin for me` → 422, `ok:false` |
| Tool contract | every advertised tool answers, every argument is checked against its schema, a failure carries `isError: true` | `tests/test_mcp_tools.py` |
| CORS | `Access-Control-Allow-Origin: *` on `/chat` and `/mcp` | header verified on both |
| MCP | JSON-RPC 2.0 `initialize` / `tools/list` / `tools/call`, 23 tools | over `POST /mcp`, over stdio, and `GET /sse` emits `event: endpoint` |
| `/ui` | single page, prompt `vinny@gcloud-sovereign:~$`, results under `[pickle-rick-c137]` | identity strings verified in served HTML |
| 21 cells | real registry rows in SQLite: name, title, status, notes, revision count; `register_honeycomb_cell` hot-swaps | 21 seeded, add → 22, remove → 21, hot-swap bumps `revisions` |
| Vault | `vault_store.db` in WAL, timeout 10.0: chat history, key/value memory, ten-steps-ahead plan | `PRAGMA integrity_check` → `ok`, `journal_mode` → `wal` |
| Env file | `~/.config/honeycomb/honeycomb.env` read at startup; an existing `export` still wins | `--check-env` and `/health` show the path, the key names and the mode — never a value |
| Port failover | 8080 taken → binds 8081 and logs the switch | live: `PORT FAILOVER: 8080 in use -> bound 8081`, health 200 on 8081 |
| Rate limit | sliding window, `429` + `Retry-After` | `[200,200,200,429,429,429,429,429]`, `Retry-After: 30` |
| Chaos | lock storm, port collision, rate flood — real, measured | 3/3 PASS, 2.44 s total, 400 concurrent writes with 0 lock errors |
| Deployment | Dockerfile, compose, nginx.conf, `deploy_production.sh`, `honeycomb.service`, `install.sh` | files shipped; see *Not proven here* |
| Manifest | 37 MCP server rows, marked manifest-only | test asserts exactly 37 + `MANIFEST ONLY` banner |

### Test run

```
$ python3 -m unittest discover -s tests -v
...
test_store_and_recall (test_honeycomb.TestVault.test_store_and_recall) ... ok
test_wal_and_timeout (test_honeycomb.TestVault.test_wal_and_timeout) ... ok
----------------------------------------------------------------------
Ran 309 tests in 9.5s

OK
```

Covers, as required: router intent parsing (8 tests), directory scan against a temp tree (3),
vault store/recall + WAL + plans (4), cell registry add/remove + hot-swap (3), rate limiter with a
fake clock (1), port failover on a real occupied socket (1) — plus geodesic math, the AST auditor,
the 37-row manifest, the dRPC clients against a local stub server, the env-file loader (17), and
end-to-end HTTP (`/health`, `/ui`, `/chat`, `/mcp`, `/messages` SSE round-trip, 429).
`tests/test_mcp_tools.py` covers the tool contract: all 23 advertised tools are called, every
declared type/enum/minimum is refused when broken, a refusal is not an empty result, and no tool
prints a credential. A count written in this README or in `docs/COMPONENTS.md` is checked against
the code, so a doc cannot promise a number the server does not have.

### Chaos suite

```
$ python3 scripts/run_chaos_suite.py
scenario                       result    seconds
--------------------------------------------------------------------
sqlite lock storm                PASS       0.83
port collision failover          PASS       0.81
rate limit flood                 PASS       0.80
--------------------------------------------------------------------
2.44s total · 0 scenario(s) failed
```

Measured on the build machine, not on `vdizzle`. Re-run them there: the numbers are yours to read.

---

## What is stubbed, and why

Nothing is faked. Where a cell could not be implemented for real, it is registered with status
`declared` and a note saying exactly what is missing — the registry tells the truth about itself.

| Cell | Status | Why |
|---|---|---|
| ALPHA ArbiBot HFT / flash loans | declared | Needs a funded RPC provider, a signing key and audited contracts. No mock trades are produced. |
| GAMMA apparel / NFC | declared | Storefront and NFC provisioning are outside a local MCP server. |
| DELTA Hydra / NoMask assistant | declared | Needs a model provider key this build does not bundle. |
| EPSILON Lovable schematic engine | declared | Needs an external vision model. |
| IOTA AI framework bridge | declared | MCP itself is the shipped bridge; no vendor SDK is bundled. |
| KAPPA revenue automator | declared | Needs live billing credentials; this build collects nothing. |
| LAMBDA certification suite | declared | `audit_code` validates code; there is no certification authority. |
| NU capital / underwriting | declared | Licensed financial data feeds. No numbers invented. |
| XIV PDF canon vault | partial | Markdown canon is in `canon/`; PDF ingestion is not implemented (no PDF library). |
| XVI 37-server stack | manifest | `config/honeycomb_mcp_manifest.json` is a wiring list to copy. **This program starts none of those servers.** Verify packages with `scripts/troubleshooting/verify_manifest_packages.py`. |
| `update` | honest failure mode | Works only inside a git checkout with a clean tree and an upstream. Otherwise it refuses and says why — it never claims an update happened. |
| SSE `POST /messages` | implemented and tested | `tests/test_honeycomb.py` drives the round-trip: `GET /sse` emits `event: endpoint`, `POST /messages?sessionId=…` answers 202, and the JSON-RPC answer arrives as `event: message`. |

---

## Run it

**A. Local, both transports, browser UI**

```bash
cd ~/honeycomb_mcp_server
python3 honeycomb_mcp_server.py --hybrid 8080
```

**B. stdio only, for an MCP client** (Claude Desktop / Code / Cursor / Windsurf)

```json
{
  "mcpServers": {
    "honeycomb": {
      "command": "/home/jeffrey/honeycomb_mcp_server/.venv/bin/python",
      "args": ["/home/jeffrey/honeycomb_mcp_server/honeycomb_mcp_server.py", "--stdio"]
    }
  }
}
```

Use the interpreter the installer printed as `runtime`: `.venv/bin/python` when a venv was built,
`/usr/bin/python3` on a box where `python3 -m venv` is unavailable.

**C. Container**

```bash
./deploy_production.sh          # build, up, wait for health, print URL
./deploy_production.sh --logs
./deploy_production.sh --down
```

The image copies an explicit list of paths, and `.dockerignore` also lists `.env`, so a token file
never enters an image layer. For tokens in a container, create `./.env` (mode 600) and uncomment the
`env_file` lines in `docker-compose.yml`.

**D. The Pickle Rick terminal**

```bash
python3 pickle_rick_terminal.py            # REPL against the running server
python3 pickle_rick_terminal.py audit      # one-shot
```

---

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| POST | `/chat` | Real-execution router. Body `{"prompt": "scan my directories"}`. 200 on success, 422 on refusal, 429 when limited. |
| POST | `/mcp` | MCP JSON-RPC 2.0. 202 for notifications. |
| GET | `/sse` | SSE transport; emits `event: endpoint` with `/messages?sessionId=…`. |
| POST | `/messages?sessionId=…` | SSE message sink. |
| GET | `/ui` | The terminal. |
| GET | `/health` | Live telemetry (pid, port, cells, vault, limiter) + credential presence (booleans). |
| GET | `/manifest` | The 37-row config manifest as JSON. |

### `/chat` intents

| Say | Executes |
|---|---|
| `scan my directories` / `scan /var/log` | `scan_directory(path)` — real counts, real paths |
| `audit` / `audit ./src` | `audit_code(path)` — real AST findings, risk score |
| `update` | `perform_system_update(".")` — real git fetch + `pull --ff-only` |
| `cells` | the registry rows |
| `register cell CELL SIGMA` | hot-swap or register |
| `remove cell CELL SIGMA` | retire |
| `remember project = honeycomb` / `recall project` | vault memory |
| `plan 10 steps ahead` | persists a ten-step plan grounded in live state |
| `geodesic 40.7128 -74.0060 51.5074 -0.1278` | WGS84 Vincenty distance + bearings |
| `geodesic perspective 1.8 25 1920 60` | angular size + pixel projection |
| `history` | recent executions from SQLite |
| `manifest` | 37-row manifest summary (starts nothing) |
| `chaos` | the script index |
| `drpc stats` / `drpc stats last week` | real dRPC balance and usage rows |
| `drpc keys` | the dRPC keys on the account, values masked |
| `drpc overview` | all three dRPC APIs in one call (3 requests, one error per section) |
| `drpc prom` | the Statistics API in Prometheus text form, last 24 h |
| `drpc nodecore keys` | the NodeCore keys for the configured owner, values masked |
| `drpc setup` / `drpc tokens ready?` | which credentials are set and where the env file is |
| `status` | live server telemetry |
| *anything else* | **422 `NOT IMPLEMENTED`** — nothing runs |

---

## dRPC / NodeCloud clients

`honeycomb/drpc.py` holds one read-only client for each API token on the dRPC dashboard
(Dashboard -> Settings -> API Tokens). Tokens are read from the environment only. They are
never written to a file, the vault, a log or a response.

| Client | Endpoint | Header | Token env |
|---|---|---|---|
| Statistics API | `https://drpc.org/api/metrics/json?range=day` | `Authorization: Bearer …` | `DRPC_STATISTICS_TOKEN` |
| Statistics API (Prometheus) | `https://drpc.org/api/metrics/prom` | `Authorization: Bearer …` | `DRPC_STATISTICS_TOKEN` |
| Keys API | `https://drpc.org/api/team/keys/list` | `Authorization: Bearer …` | `DRPC_KEYS_TOKEN` |
| NodeCore API | `https://nodecore.drpc.org/nodecore/owners/<owner_id>` | `X-Api-Token: …` | `DRPC_NODECORE_TOKEN` |
| NodeCore API (keys) | `https://nodecore.drpc.org/nodecore/owners/<owner_id>/keys` | `X-Api-Token: …` | `DRPC_NODECORE_TOKEN` |

The NodeCore owner id comes from `DRPC_NODECORE_OWNER_ID`.

MCP tools: `drpc_status`, `drpc_statistics`, `drpc_keys`, `drpc_nodecore`, `drpc_overview`,
`drpc_prometheus`, `honeycomb_env`.

The three endpoints allow **10 requests per minute**. The clients do not retry and do not loop.
They are read-only: no key is created, nothing is spent, no stats are uploaded.
Every `api_key` / `client_key` value in a response is masked to `****` plus its last 4 characters.

### The env file (where the tokens live)

Do not export anything by hand. The server reads one env file at startup —
`honeycomb/envfile.py` — and `install.sh` writes it for you:

```
~/.config/honeycomb/honeycomb.env     mode 0600
```

Fill the four fields and restart, then check it:

```bash
cd ~/honeycomb_mcp_server && python3 honeycomb_mcp_server.py --check-env
```

`--check-env` prints the file it loaded, the variable **names** found, the file mode, and which
dRPC credential is present. It never prints a value. Exit code is 0 only when all four are set.

Search order (first file that exists wins):

1. `--env-file PATH`
2. `$HONEYCOMB_ENV_FILE`
3. `<repo>/.env`
4. `~/.config/honeycomb/honeycomb.env`

Rules:

- a variable already in the environment is **kept**, not overwritten — so a systemd `Environment=`
  line or an interactive `export` still wins;
- an empty value is reported as empty and is not set;
- `#` starts a comment only at the start of a line, so a token that contains `#` is safe;
- a group- or world-readable file is a warning (`chmod 600` it);
- `.env` and `honeycomb.env` are in `.gitignore`, so they cannot be committed by accident.

Other ways to use it:

```bash
python3 honeycomb_mcp_server.py --write-env-file ~/.config/honeycomb/honeycomb.env  # create template
python3 -m honeycomb.envfile                         # inspect, names only
python3 -m honeycomb.envfile --create                # create, names only
curl -s http://127.0.0.1:8080/health | python3 -m json.tool    # credentials.env_file
```

The systemd unit reads the same file with `EnvironmentFile=-%h/.config/honeycomb/honeycomb.env`
(the `-` makes it optional). The container and a plain `python3` run both find it through the
loader. `GET /health` shows `credentials.env_file` (path, keys, mode) and `credentials.drpc`
(four booleans), and the MCP tool `honeycomb_env` returns the same report.

---

## The 21 cells

Seeded from mind state §2 as durable rows in `vault_store.db` (`cells` table), each with its name,
title, status, notes and a revision counter. `CELL OMEGA` is the registry itself:

```bash
curl -s -X POST http://127.0.0.1:8080/chat -H 'Content-Type: application/json' -d '{"prompt":"register cell CELL SIGMA status=operational notes=my new cell"}'
```

Hot-swapping an existing cell preserves its title and bumps `revisions`; the change survives
restart because it is a SQLite row, not a list in a string.

---

## Operations

**Port failover.** 8080 in use → 8081, logged and shown in the banner:
`PORT FAILOVER: 8080 in use -> bound 8081`.

**Rate limiting.** Sliding window per client IP (`--rate-limit`, `--rate-window`), `429` with
`Retry-After`, `X-RateLimit-*` headers.

**Unattended.** `systemd/honeycomb.service` (user unit, `Restart=always`, hardened with
`ProtectSystem=strict`, `ProtectHome=read-only` + `ReadWritePaths` for the vault). `install.sh`
enables lingering so it starts at boot with no login session.

```bash
systemctl --user status honeycomb.service
journalctl --user -u honeycomb.service -f
systemctl --user restart honeycomb.service
```

**Chaos** — `scripts/chaos/`: `sqlite_lock_storm.py`, `port_collision.py`, `rate_limit_flood.py`;
`scripts/run_chaos_suite.py` runs all three.

**Troubleshooting** — `scripts/troubleshooting/`:

| Script | Does |
|---|---|
| `check_environment.py` | python, SQLite WAL, utf-8 stdout, writable dirs, ports, git, systemd + lingering |
| `repair_vault.py` | integrity check, WAL checkpoint, VACUUM (never deletes rows) |
| `free_port.py 8080 [--kill]` | finds the listener via `ss` or `/proc`, reports; `--kill` sends SIGTERM |
| `verify_manifest_packages.py` | `npm view` every npx row in the manifest |
| `check_drpc_tokens.py [--line]` | which of the four dRPC credentials are set — names only; `--line` prints `ok|...` or `missing|...` for a script |

---

## Layout

```
honeycomb_mcp_server.py   entry point: CLI, banner, stdio + HTTP/SSE, signal handling
pickle_rick_terminal.py   CELL XI REPL client
honeycomb/
  app.py        state wiring        mcp.py      MCP JSON-RPC + 23 tools
  httpd.py      /chat /mcp /sse     ui.py       single-page terminal
  router.py     intent → execution  vault.py    CELL XIII SQLite WAL vault
  cells.py      CELL OMEGA registry scanner.py  real directory scan
  audit.py      CELL MU AST audit   geodesic.py CELL ZETA math
  ratelimit.py  sliding window      updater.py  real self-update
  drpc.py       dRPC Statistics / Keys / NodeCore clients (read-only)
  envfile.py    env-file loader (names only, never values)
config/honeycomb_mcp_manifest.json   37 rows, manifest only
scripts/chaos/  scripts/troubleshooting/  scripts/run_chaos_suite.py
systemd/honeycomb.service  install.sh  Dockerfile  docker-compose.yml
nginx.conf  deploy_production.sh  canon/  tests/
```

**Environment:** `HONEYCOMB_VAULT`, `HONEYCOMB_HOST`, `HONEYCOMB_RATE_LIMIT`,
`HONEYCOMB_RATE_WINDOW`, `HONEYCOMB_PORT` (installer), `HONEYCOMB_URL` (terminal),
`HONEYCOMB_ENV_FILE` (env file path), `DRPC_STATISTICS_TOKEN`, `DRPC_KEYS_TOKEN`,
`DRPC_NODECORE_TOKEN`, `DRPC_NODECORE_OWNER_ID` (dRPC clients).

---

## Security posture

- Runs as **user `jeffrey`** under `systemctl --user`; no root, no capabilities.
- dRPC tokens live in `~/.config/honeycomb/honeycomb.env` at mode 0600, not in the unit file and
  not in the vault. The unit file is world-readable, so it holds no secret.
- Binds `0.0.0.0` by default **so your phone can reach it** — there is no auth layer. Keep it on
  the LAN, or run `--host 127.0.0.1` and put nginx in front. Do not port-forward it to the internet.
- The container runs `read_only` with `cap_drop: ALL` and `no-new-privileges`.
- `scan` and `audit` read whatever path you point them at; they do not delete or modify code.
- AI-shaped output is labelled `UNVERIFIED EXECUTABLE CONTENT` in every `/chat` telemetry block,
  per the governance cell.

---

## Not proven here

The installer is proven end-to-end in a Linux sandbox **as a plain user**: no root, no `sudo`, no
`python3-venv` (simulated exactly as Debian fails it) and no systemd. It fell back to the system
interpreter, skipped pip (requirements are empty), started, answered `/health` 200 and a real
`POST /chat` — `scan` returned 41 files / 9 dirs / 503.7 KB from the real tree, and an unimplemented
prompt still got 422. The same script was run against a stand-in `systemctl` to check the unit it
generates: `ExecStart` pointed at the system interpreter when no venv existed and at
`.venv/bin/python` when one was built. `--check` was shown to create nothing at all.

Still not proven, because this host cannot:

- a **real systemd user session** on `vdizzle` — `systemctl --user`, `journalctl --user` and
  lingering were exercised through the stand-in, not by systemd itself, so the unit's
  `EnvironmentFile=-%h/.config/honeycomb/honeycomb.env` line is checked as text, not by systemd;
- `gh`-authenticated cloning of this private repo (no `gh` here; the sandbox cloned locally);
- Docker/compose, which were not built here (no Docker daemon); the healthcheck command was tested
  as a plain Python one-liner instead;
- the browser UI on a phone: verified by served HTML and `/chat` payloads, not by tapping it;
- a live call to any dRPC endpoint: the dRPC clients were tested against a local stub server only.
- a real systemd timer run: `docs/SESSIONS.md` S-08 is the gate, and the loop does not exist yet
  (`docs/QUEUE.md` Q-014).

Everything in the *What works* table above was executed and observed.
