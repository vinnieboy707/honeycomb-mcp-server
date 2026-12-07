HONEYCOMB CLOUD MCP CLUSTER SERVER — MASTER OPERATIONAL RUNBOOK (v15.0.0-master-canon)

1. SYSTEM OVERVIEW & HEXAGONAL TOPOLOGY (21 CELLS)
A unified Model Context Protocol server, interactive Agentic REPL terminal, multi-model AI adapter and containerised web application. Cell list matches the v22 mind state.

2. OPERATIONS & DEPLOYMENT RUNBOOK
A. Quick start (POSIX / Bash / Zsh)
  cd ~/honeycomb_mcp_server
  python3 honeycomb_mcp_server.py --hybrid 8080
  python3 pickle_rick_terminal.py
  python3 scripts/run_chaos_suite.py
B. Windows PowerShell (user scope, no admin)
  Set-Alias -Name python3 -Value (Get-Command python).Source
  python honeycomb_mcp_server.py --hybrid 8080
C. Production container deployment
  ./deploy_production.sh
  docker-compose up -d --build

3. TROUBLESHOOTING & SELF-HEALING TAXONOMY
- python3: command not found (Windows) -> Set-Alias to python.
- UnicodeEncodeError (cp1252) -> sys.stdout.reconfigure(encoding='utf-8'), PYTHONIOENCODING=utf-8.
- UnauthorizedAccessException -> target $HOME user-scope directory.
- Port 8080 in use -> fail over to 8081 automatically, log the switch.
- SQLite WAL lock error -> PRAGMA journal_mode=WAL, timeout=10.0.
- HTTP 429 rate limit -> sliding-window token limiter with Retry-After.

Additional capabilities named in the canon that the build must include:
- 37-server MCP configuration manifest for Claude Desktop / Claude Code / Cursor / Windsurf.
- Persistent SQLite vault (vault_store.db) for chat history, key-value memory and 10-steps-ahead plans.
- Chaos engineering scripts (scripts/chaos/) and self-healing recovery scripts (scripts/troubleshooting/).
- Hardened multi-stage Dockerfile, docker-compose.yml, nginx.conf, deploy_production.sh.
- Hot-swappable cell registry (register_honeycomb_cell).
- Governance: zero-trust, deterministic deployment, AI output classified as UNVERIFIED EXECUTABLE CONTENT.
