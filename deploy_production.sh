#!/usr/bin/env bash
# PURPOSE: Honeycomb production deployment (runbook §2C).
# Honeycomb production deployment (runbook §2C).
#
#   ./deploy_production.sh              build, start, wait for health, print URL
#   ./deploy_production.sh --down       stop and remove the container
#   ./deploy_production.sh --logs       follow container logs
#   ./deploy_production.sh --rebuild    no-cache rebuild then start
set -euo pipefail
cd "$(dirname "$0")"

PORT="${HONEYCOMB_PORT:-8080}"
HEALTH_URL="http://127.0.0.1:${PORT}/health"
MODE="${1:-up}"

say() { printf '%s\n' "$*"; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

command -v docker >/dev/null 2>&1 || die "docker is not installed"

compose() {
  if docker compose version >/dev/null 2>&1; then
    docker compose "$@"
  elif command -v docker-compose >/dev/null 2>&1; then
    docker-compose "$@"
  else
    die "neither 'docker compose' nor 'docker-compose' is available"
  fi
}

case "$MODE" in
  --down|down)
    say "→ stopping honeycomb"
    compose down
    say "stopped. data left in ./data (vault_store.db)"
    exit 0
    ;;
  --logs|logs)
    compose logs -f --tail=200
    exit 0
    ;;
  --rebuild|rebuild)
    say "→ rebuilding without cache"
    compose build --no-cache
    ;;
  up|"")
    say "→ building image"
    compose build
    ;;
  *)
    die "unknown mode '$MODE' (use --down, --logs or --rebuild)"
    ;;
esac

mkdir -p data
say "→ starting honeycomb on port ${PORT}"
compose up -d

say "→ waiting for ${HEALTH_URL}"
READY=0
for _ in $(seq 1 40); do
  if command -v curl >/dev/null 2>&1; then
    if curl -fsS --max-time 3 "$HEALTH_URL" >/dev/null 2>&1; then READY=1; break; fi
  elif python3 -c "import urllib.request;urllib.request.urlopen('$HEALTH_URL',timeout=3)" >/dev/null 2>&1; then
    READY=1; break
  fi
  sleep 1
done

if [ "$READY" -ne 1 ]; then
  say "health check did not pass — last 40 log lines:"
  compose logs --tail=40
  die "container is not healthy"
fi

say ""
say "honeycomb is up"
say "  UI      http://127.0.0.1:${PORT}/ui"
say "  MCP     POST http://127.0.0.1:${PORT}/mcp"
say "  SSE     GET  http://127.0.0.1:${PORT}/sse"
say "  CHAT    POST http://127.0.0.1:${PORT}/chat   {\"prompt\": \"scan my directories\"}"
if command -v hostname >/dev/null 2>&1; then
  LAN_IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
  [ -n "${LAN_IP:-}" ] && say "  LAN     http://${LAN_IP}:${PORT}/ui"
fi
say "  vault   $(pwd)/data/vault_store.db"
