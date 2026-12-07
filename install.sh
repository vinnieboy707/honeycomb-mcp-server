#!/usr/bin/env bash
# Honeycomb Cloud MCP Cluster Server — one-command installer.
#
#   curl -fsSL https://raw.githubusercontent.com/vinnieboy707/honeycomb-mcp-server/main/install.sh | bash
#
# What it does, in order: clone (or fast-forward) the repo into
# ~/honeycomb_mcp_server, create a venv, install requirements (none, by design),
# write ~/.config/systemd/user/honeycomb.service, enable + start it, enable
# lingering so it survives logout/reboot, then wait for /health and print the URL.
#
# Overrides (env): HONEYCOMB_DIR, HONEYCOMB_PORT, HONEYCOMB_REPO, HONEYCOMB_BRANCH
set -euo pipefail

REPO_URL="${HONEYCOMB_REPO:-https://github.com/vinnieboy707/honeycomb-mcp-server.git}"
BRANCH="${HONEYCOMB_BRANCH:-main}"
TARGET="${HONEYCOMB_DIR:-$HOME/honeycomb_mcp_server}"
PORT="${HONEYCOMB_PORT:-8080}"
UNIT_NAME="honeycomb.service"
UNIT_DIR="$HOME/.config/systemd/user"
USER_NAME="$(id -un)"

say()  { printf '%s\n' "$*"; }
step() { printf '\n→ %s\n' "$*"; }
die()  { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

say "=============================================================="
say " HONEYCOMB CLOUD MCP SERVER — installer"
say " architect: Vinny / vinnieboy707"
say "=============================================================="

# ---------- 1. prerequisites ----------
step "checking host"
command -v python3 >/dev/null 2>&1 || \
  die "python3 not found. Install it: sudo apt-get install -y python3 python3-venv git"
PYV="$(python3 -c 'import sys;print("%d.%d"%sys.version_info[:2])')"
python3 -c 'import sys;sys.exit(0 if sys.version_info>=(3,8) else 1)' || \
  die "python3 >= 3.8 required, found $PYV"
say "  python3 $PYV at $(command -v python3)"
python3 -c 'import venv, sqlite3' 2>/dev/null || \
  die "python3-venv missing. Install it: sudo apt-get install -y python3-venv"

# ---------- 2. source ----------
step "fetching source into $TARGET"
if [ -d "$TARGET/.git" ]; then
  say "  existing checkout found — fast-forwarding"
  git -C "$TARGET" fetch --all --prune >/dev/null 2>&1 || say "  fetch skipped (offline?)"
  git -C "$TARGET" pull --ff-only || die "git pull failed; commit or stash inside $TARGET first"
elif [ -d "$TARGET" ] && [ -n "$(ls -A "$TARGET" 2>/dev/null || true)" ]; then
  die "$TARGET exists and is not a git checkout. Move it aside, then re-run."
else
  mkdir -p "$(dirname "$TARGET")"
  if command -v git >/dev/null 2>&1; then
    git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$TARGET"
  else
    say "  git not installed — downloading a source tarball instead"
    TARBALL_URL="${REPO_URL%.git}/archive/refs/heads/${BRANCH}.tar.gz"
    TMP="$(mktemp -d)"
    curl -fsSL "$TARBALL_URL" -o "$TMP/src.tar.gz" || die "download failed: $TARBALL_URL"
    mkdir -p "$TARGET"
    tar -xzf "$TMP/src.tar.gz" -C "$TMP"
    cp -a "$TMP"/*/. "$TARGET"/
    rm -rf "$TMP"
    say "  note: install git to enable the 'update' command: sudo apt-get install -y git"
  fi
fi
[ -f "$TARGET/honeycomb_mcp_server.py" ] || die "source incomplete at $TARGET"

# git clones keep the mode bits, but a tarball download or a fresh API-created
# repo may not: make the scripts runnable so ./deploy_production.sh works.
chmod +x "$TARGET/install.sh" "$TARGET/deploy_production.sh" 2>/dev/null || true
find "$TARGET/scripts" -name '*.py' -exec chmod +x {} \; 2>/dev/null || true

# ---------- 3. venv + deps ----------
step "creating venv"
python3 -m venv "$TARGET/.venv" || die "venv creation failed (install python3-venv)"
"$TARGET/.venv/bin/python" -m pip install --quiet --upgrade pip >/dev/null 2>&1 || true
"$TARGET/.venv/bin/pip" install --quiet -r "$TARGET/requirements.txt" || \
  die "pip install failed"
"$TARGET/.venv/bin/python" -c "import honeycomb, sqlite3; print('  honeycomb', honeycomb.VERSION)" \
  || die "import check failed — see $TARGET"
mkdir -p "$TARGET/data"

# ---------- 4. systemd user unit ----------
step "writing $UNIT_DIR/$UNIT_NAME"
command -v systemctl >/dev/null 2>&1 || die "systemctl not found — this installer targets a systemd host"
mkdir -p "$UNIT_DIR"
cat > "$UNIT_DIR/$UNIT_NAME" <<UNIT
[Unit]
Description=Honeycomb Cloud MCP Cluster Server v22.0.0-real-execution
Documentation=https://github.com/vinnieboy707/honeycomb-mcp-server
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=60
StartLimitBurst=5

[Service]
Type=simple
WorkingDirectory=$TARGET
Environment=PYTHONUNBUFFERED=1
Environment=PYTHONIOENCODING=utf-8
Environment=HONEYCOMB_VAULT=$TARGET/vault_store.db
Environment=HONEYCOMB_RATE_LIMIT=120
Environment=HONEYCOMB_RATE_WINDOW=60
ExecStart=$TARGET/.venv/bin/python $TARGET/honeycomb_mcp_server.py --hybrid $PORT --host 0.0.0.0
Restart=always
RestartSec=3
TimeoutStopSec=15
KillSignal=SIGTERM
SyslogIdentifier=honeycomb
StandardOutput=journal
StandardError=journal

NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=read-only
ReadWritePaths=$TARGET
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes
LockPersonality=yes
RestrictNamespaces=yes
SystemCallArchitectures=native

[Install]
WantedBy=default.target
UNIT
say "  wrote $UNIT_DIR/$UNIT_NAME"

# ---------- 5. lingering ----------
step "checking lingering (start at boot with no login session)"
LINGER="$(loginctl show-user "$USER_NAME" -p Linger 2>/dev/null | cut -d= -f2 || true)"
if [ "${LINGER:-}" = "yes" ]; then
  say "  lingering already enabled for $USER_NAME"
else
  if sudo -n loginctl enable-linger "$USER_NAME" 2>/dev/null; then
    say "  lingering enabled"
  else
    say "  could not enable without a password. Run this once:"
    say "      sudo loginctl enable-linger $USER_NAME"
  fi
fi

# ---------- 6. start ----------
step "enabling and starting $UNIT_NAME"
systemctl --user daemon-reload
systemctl --user enable --now "$UNIT_NAME"
STEP_FAILED=0
systemctl --user is-active --quiet "$UNIT_NAME" || STEP_FAILED=1

# ---------- 7. health ----------
step "waiting for http://127.0.0.1:$PORT/health"
READY=0
for _ in $(seq 1 40); do
  if "$TARGET/.venv/bin/python" - "$PORT" <<'PY' >/dev/null 2>&1
import sys, urllib.request
urllib.request.urlopen("http://127.0.0.1:%s/health" % sys.argv[1], timeout=2)
PY
  then READY=1; break; fi
  sleep 0.5
done

if [ "$READY" -ne 1 ]; then
  say "health check did not pass. Last 40 journal lines:"
  journalctl --user -u "$UNIT_NAME" -n 40 --no-pager || true
  die "service did not become healthy (unit active=$((1-STEP_FAILED)))"
fi

LAN_IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
say ""
say "=============================================================="
say " HONEYCOMB IS UP"
say "=============================================================="
say "  UI        http://127.0.0.1:$PORT/ui"
if [ -n "${LAN_IP:-}" ]; then
  say "  Phone     http://$LAN_IP:$PORT/ui      (same Wi-Fi / LAN)"
fi
say "  MCP       POST http://127.0.0.1:$PORT/mcp"
say "  SSE       GET  http://127.0.0.1:$PORT/sse"
say "  CHAT      POST http://127.0.0.1:$PORT/chat"
say "  vault     $TARGET/vault_store.db"
say ""
say "  status    systemctl --user status $UNIT_NAME"
say "  logs      journalctl --user -u $UNIT_NAME -f"
say "  restart   systemctl --user restart $UNIT_NAME"
say "  update    cd $TARGET && git pull && systemctl --user restart $UNIT_NAME"
say "            (or just type 'update' in the UI)"
say "=============================================================="
