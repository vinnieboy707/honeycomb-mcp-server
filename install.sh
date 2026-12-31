#!/usr/bin/env bash
# PURPOSE: Honeycomb Cloud MCP Cluster Server — one-command installer, no root required.
# Honeycomb Cloud MCP Cluster Server — one-command installer, no root required.
#
#   gh api -H "Accept: application/vnd.github.raw" \
#     repos/vinnieboy707/honeycomb-mcp-server/contents/install.sh > /tmp/hb-install.sh
#   bash /tmp/hb-install.sh            # install (or update) and start
#   bash /tmp/hb-install.sh --check    # print the plan and change nothing
#
# The server is Python 3 plus the standard library. A venv is preferred but
# optional: when `python3 -m venv` fails — Debian/Ubuntu ship Python without
# ensurepip until the python3-venv package is installed — the installer runs the
# server from the system interpreter instead. Nothing here calls apt or sudo.
#
# Overrides (env): HONEYCOMB_DIR, HONEYCOMB_PORT, HONEYCOMB_REPO, HONEYCOMB_BRANCH
set -euo pipefail

REPO_URL="${HONEYCOMB_REPO:-https://github.com/vinnieboy707/honeycomb-mcp-server.git}"
BRANCH="${HONEYCOMB_BRANCH:-main}"
TARGET="${HONEYCOMB_DIR:-$HOME/honeycomb_mcp_server}"
PORT="${HONEYCOMB_PORT:-8080}"
UNIT_NAME="honeycomb.service"
UNIT_DIR="$HOME/.config/systemd/user"
ENV_FILE="$HOME/.config/honeycomb/honeycomb.env"
USER_NAME="$(id -un)"
CHECK=0
VENV_ERR=""
START_MODE=""

TMP="$(mktemp -d "${TMPDIR:-/tmp}/honeycomb-install.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

say()  { printf '%s\n' "$*"; }
step() { printf '\n→ %s\n' "$*"; }
die()  { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'USAGE'
Honeycomb Cloud MCP Server installer — runs as your own user, no root.

  bash install.sh             install (or update) and start the server
  bash install.sh --check     print what it would do and why, change nothing
  bash install.sh --help      this text

Environment overrides:
  HONEYCOMB_DIR      install directory   (default ~/honeycomb_mcp_server)
  HONEYCOMB_PORT     HTTP port           (default 8080, fails over to 8081)
  HONEYCOMB_REPO     git URL             (default the GitHub repo)
  HONEYCOMB_BRANCH   branch              (default main)
USAGE
}

case "${1:-}" in
  "")                    ;;
  --check|--dry-run|-n)  CHECK=1 ;;
  --help|-h)             usage; exit 0 ;;
  *)                     usage >&2; printf '\nERROR: unknown option %s\n' "$1" >&2; exit 2 ;;
esac

say "=============================================================="
say " HONEYCOMB CLOUD MCP SERVER — installer"
say " architect: Vinny / vinnieboy707"
[ "$CHECK" -eq 1 ] && say " mode: --check — nothing will be changed"
say "=============================================================="

# ---------------------------------------------------------------- helpers ---
requirements_packages() {
  local f="${1:-}" n=0
  if [ -f "$f" ]; then
    # pipefail is on, and grep exits 1 when a comment-only file matches nothing
    n="$(grep -v -E '^[[:space:]]*(#|$)' "$f" 2>/dev/null | wc -l | tr -d ' ' || true)"
  fi
  printf '%s' "${n:-0}"
}

# Create a venv at $1. On failure, capture a one-line reason in VENV_ERR and
# remove the partial directory. Never fatal: the caller falls back.
try_create_venv() {
  local dir="$1" log="$TMP/venv.log"
  : >"$log"
  if python3 -m venv "$dir" >"$log" 2>&1; then
    return 0
  fi
  if tr -s ' \n' ' ' <"$log" 2>/dev/null | grep -q 'ensurepip is not available'; then
    VENV_ERR="ensurepip is not available (Debian/Ubuntu split it into the python3-venv package)"
  elif tr -s ' \n' ' ' <"$log" 2>/dev/null | grep -q 'No module named .venv'; then
    VENV_ERR="the venv module is missing from this Python"
  else
    VENV_ERR="$(tr -s ' \n' ' ' <"$log" | cut -c1-200)"
  fi
  [ -n "${VENV_ERR:-}" ] || VENV_ERR="python3 -m venv exited non-zero"
  rm -rf "$dir"
  return 1
}

systemd_user_ok() {
  command -v systemctl >/dev/null 2>&1 || return 1
  systemctl --user show-environment >/dev/null 2>&1
}

port_open() {
  python3 - "$1" >/dev/null 2>&1 <<'PY'
import socket, sys
sock = socket.socket()
sock.settimeout(1)
try:
    raise SystemExit(0 if sock.connect_ex(("127.0.0.1", int(sys.argv[1]))) == 0 else 1)
finally:
    sock.close()
PY
}

health_ok() {
  "$PY" - "$1" >/dev/null 2>&1 <<'PY'
import json, sys, urllib.request
try:
    with urllib.request.urlopen("http://127.0.0.1:%s/health" % sys.argv[1], timeout=2) as resp:
        data = json.load(resp)
except Exception:
    raise SystemExit(1)
name = str((data.get("server") or {}).get("name", ""))
raise SystemExit(0 if data.get("status") == "ok" and "honeycomb" in name.lower() else 1)
PY
}

health_pid() {
  "$PY" - "$1" 2>/dev/null <<'PY' || true
import json, sys, urllib.request
try:
    with urllib.request.urlopen("http://127.0.0.1:%s/health" % sys.argv[1], timeout=2) as resp:
        data = json.load(resp)
except Exception:
    raise SystemExit(1)
name = str((data.get("server") or {}).get("name", ""))
if "honeycomb" in name.lower():
    print(data.get("pid", ""))
PY
}

# Which dRPC credentials are set right now, as `<kind>|<names>`. It runs
# check_drpc_tokens.py with the interpreter and the env file the server will use,
# so the answer is the server's answer. Names only: no value is printed, and a
# missing token never fails the install.
drpc_token_state() {
  local raw
  raw="$( cd "$TARGET" && HONEYCOMB_ENV_FILE="$ENV_FILE" "$PY" \
           scripts/troubleshooting/check_drpc_tokens.py --line 2>/dev/null || true )"
  case "$raw" in
    ok\|*|missing\|*) printf '%s' "$raw" ;;
    *)               printf '%s' "unknown|could not run check_drpc_tokens.py" ;;
  esac
}


# A honeycomb left running on this port (previous install, or a failover) would
# answer /health and make this run look successful while its own process sits on
# the next port. Stop anything honeycomb-shaped on $PORT and $PORT+1 first.
stop_stale_honeycomb() {
  local p pid
  for p in "$PORT" "$((PORT + 1))"; do
    pid="$(health_pid "$p")"
    if [ -n "${pid:-}" ]; then
      say "  a honeycomb is already answering on $p (pid $pid) — stopping it first"
      kill "$pid" 2>/dev/null || true
      for _ in $(seq 1 25); do
        kill -0 "$pid" 2>/dev/null || break
        sleep 0.2
      done
    fi
  done
}

lan_ip() {
  local ip=""
  command -v hostname >/dev/null 2>&1 && ip="$(hostname -I 2>/dev/null | awk '{print $1}')"
  if [ -z "${ip:-}" ]; then
    ip="$(python3 - <<'PY' 2>/dev/null || true
import socket
sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
try:
    sock.connect(("1.1.1.1", 80))
    print(sock.getsockname()[0])
except Exception:
    pass
finally:
    sock.close()
PY
)"
  fi
  printf '%s' "${ip:-}"
}

install_requirements() {
  local py="$1" req="$2" pkgs="$3" log="$TMP/pip.log"
  if ! "$py" -m pip --version >/dev/null 2>&1; then
    die "requirements.txt lists $pkgs package(s) but $py has no pip.

This installer does not run as root, so fix pip as your own user:
    $py -m ensurepip --user
or ask whoever administers this box for the distro package, e.g.
    sudo apt-get install -y python3-pip python3-venv     # needs root
Then run this installer again."
  fi
  say "  installing $pkgs package(s) into your user site: $py -m pip install --user"
  if "$py" -m pip install --user -r "$req" >"$log" 2>&1; then
    say "  user-site install ok"
    return 0
  fi
  if grep -qi 'externally-managed-environment' "$log"; then
    say "  pip refused: this Python is marked externally managed (PEP 668)."
    say "  reason: --break-system-packages only relaxes that guard for ~/.local;"
    say "  no system files or distro packages are touched. Retrying with it."
    if "$py" -m pip install --user --break-system-packages -r "$req" >>"$log" 2>&1; then
      say "  user-site install ok (via --break-system-packages)"
      return 0
    fi
  fi
  say "  pip output:"
  tail -n 20 "$log" | sed 's/^/    /'
  die "pip install failed (see the lines above)"
}

dump_logs() {
  if [ "$START_MODE" = "systemd" ]; then
    say "  last 40 journal lines for $UNIT_NAME:"
    journalctl --user -u "$UNIT_NAME" -n 40 --no-pager 2>&1 | sed 's/^/    /' || true
  else
    say "  last 40 lines of $LOGFILE:"
    tail -n 40 "$LOGFILE" 2>/dev/null | sed 's/^/    /' || true
  fi
}

# ------------------------------------------------------------ host checks ---
step "checking host"
command -v python3 >/dev/null 2>&1 || die "python3 is not installed.

Nothing here runs as root, so install it the way your distro allows, for example:
    sudo apt-get install -y python3        # needs root — whoever administers this box
then run this installer again."
SYS_PY="$(command -v python3)"
PYV="$(python3 -c 'import sys;print("%d.%d"%sys.version_info[:2])')"
python3 -c 'import sys;sys.exit(0 if sys.version_info>=(3,8) else 1)' || \
  die "python3 >= 3.8 required, found $PYV"
python3 -c 'import sqlite3' 2>/dev/null || \
  die "this python3 has no sqlite3 module, so the vault cannot work.
Ask whoever administers this box for the distro package, e.g.
    sudo apt-get install -y python3-sqlite3     # needs root"
say "  python3 $PYV at $SYS_PY"
say "  sqlite3 module present"
say "  this installer never calls apt or sudo"

HAS_GIT=0
command -v git >/dev/null 2>&1 && HAS_GIT=1
# The repo is private: gh, when present and logged in, is what lets clone and
# pull authenticate without a password prompt.
GH=0
command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1 && GH=1
SLUG="$(printf '%s' "$REPO_URL" | sed -e 's#^https\{0,1\}://github\.com/##' -e 's#\.git$##')"
GIT_AUTH=()
[ "$GH" -eq 1 ] && GIT_AUTH=(-c credential.helper='!gh auth git-credential')

# ---------------------------------------------------------------- --check ---
if [ "$CHECK" -eq 1 ]; then
  step "probing venv support (temporary directory, removed immediately)"
  if try_create_venv "$TMP/probe-venv"; then
    VENV_OK=1
    say "  python3 -m venv works"
  else
    VENV_OK=0
    say "  python3 -m venv failed: $VENV_ERR"
    say "  → would run from the system interpreter $SYS_PY instead (no root needed)"
  fi

  if [ -d "$TARGET/.git" ]; then
    TARGET_STATE="existing git checkout — would fast-forward to origin/$BRANCH"
  elif [ -d "$TARGET" ] && [ -n "$(ls -A "$TARGET" 2>/dev/null || true)" ]; then
    TARGET_STATE="directory exists and is not a git checkout — install would STOP and ask you to move it"
  else
    TARGET_STATE="fresh clone"
  fi
  if [ "$HAS_GIT" -eq 1 ] && [ "$GH" -eq 1 ]; then
    GIT_STATE="git + gh (logged in) present — private clone and 'update' authenticate through gh"
  elif [ "$HAS_GIT" -eq 1 ]; then
    GIT_STATE="git present but gh is not logged in — the private clone would need 'gh auth login' first"
  else
    GIT_STATE="git missing — would download the tarball; the 'update' command would stay disabled"
  fi

  if [ -f "$TARGET/requirements.txt" ]; then
    PKGS="$(requirements_packages "$TARGET/requirements.txt")"
    REQ_STATE="$PKGS package(s) in $TARGET/requirements.txt"
  else
    PKGS="0"
    REQ_STATE="read after cloning (the server is stdlib-only, so this is normally 0)"
  fi

  if port_open "$PORT"; then
    PORT_STATE="something already listens on $PORT — the server would bind $((PORT + 1)) and log the failover"
  else
    PORT_STATE="free"
  fi

  if systemd_user_ok; then
    SERVICE_STATE="systemctl --user works — would write $UNIT_DIR/$UNIT_NAME, enable it and restart it"
  elif command -v systemctl >/dev/null 2>&1; then
    SERVICE_STATE="systemctl exists but no user session is reachable here — would still write the unit, then start the server detached with nohup ($TARGET/honeycomb.log)"
  else
    SERVICE_STATE="no systemctl — would start the server detached with nohup ($TARGET/honeycomb.log)"
  fi

  say ""
  say "PLAN (in order):"
  say "  1. source    $TARGET — $TARGET_STATE"
  say "               $GIT_STATE"
  say "  2. runtime   $( [ "$VENV_OK" -eq 1 ] && printf 'venv at %s/.venv/bin/python' "$TARGET" || printf 'system interpreter %s' "$SYS_PY" )"
  say "  3. deps      $REQ_STATE$( [ "$PKGS" = "0" ] && printf ' → pip is not called at all' || printf ' → pip install --user (never root)' )"
  say "  4. verify    import honeycomb + sqlite3 with that interpreter"
  say "  5. service   $SERVICE_STATE"
  say "  6. tokens    create $ENV_FILE (mode 600) with empty dRPC fields"
  say "               an existing file is left unchanged; values are never printed"
  say "  7. lingering only with systemd: enable-linger so it starts at boot"
  say "               (if that needs root it prints the one sudo command and carries on)"
  say "  8. start     python3 honeycomb_mcp_server.py --hybrid $PORT --host 0.0.0.0"
  say "  9. health    GET http://127.0.0.1:$PORT/health every 0.5s for 20s"
  say "               (checks $((PORT + 1)) too, the documented failover port)"
  say "               on failure it prints the last 40 log lines itself"
  say " 10. tokens    read the env file and list any dRPC credential still missing"
  say "               (names only — no value is printed, and nothing fails)"
  say " 11. summary   UI + LAN URL for your phone, plus whether dRPC will work"
  say ""
  say "  port $PORT: $PORT_STATE"
  say "  user: $USER_NAME (home $HOME)"
  say ""
  say "nothing above was executed — this was --check."
  exit 0
fi

# ---------------------------------------------------------------- 1 source ---
step "fetching source into $TARGET"
if [ -d "$TARGET/.git" ]; then
  say "  existing checkout found — fast-forwarding"
  git -C "$TARGET" ${GIT_AUTH[@]+"${GIT_AUTH[@]}"} fetch --all --prune >/dev/null 2>&1 || say "  fetch skipped (offline?)"
  git -C "$TARGET" ${GIT_AUTH[@]+"${GIT_AUTH[@]}"} pull --ff-only || \
    die "git pull failed; commit or stash inside $TARGET first"
elif [ -d "$TARGET" ] && [ -n "$(ls -A "$TARGET" 2>/dev/null || true)" ]; then
  die "$TARGET exists and is not a git checkout. Move it aside, then re-run."
else
  mkdir -p "$(dirname "$TARGET")"
  if [ "$GH" -eq 1 ] && [ "$SLUG" != "$REPO_URL" ]; then
    say "  cloning with gh — the private repo's credentials come from your gh login"
    gh repo clone "$SLUG" "$TARGET" -- --depth 1 --branch "$BRANCH" || \
      die "gh repo clone failed. Check 'gh auth status', then re-run."
  elif [ "$HAS_GIT" -eq 1 ]; then
    GIT_TERMINAL_PROMPT=0 git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$TARGET" || \
      die "git clone failed and this repo is private.

Authenticate git for GitHub once, as your own user (no root):
    gh auth login
    gh auth setup-git

then run this installer again."
  else
    say "  git not installed — downloading a source tarball instead"
    TARBALL_URL="${REPO_URL%.git}/archive/refs/heads/${BRANCH}.tar.gz"
    curl -fsSL "$TARBALL_URL" -o "$TMP/src.tar.gz" || die "download failed: $TARBALL_URL"
    mkdir -p "$TARGET"
    mkdir -p "$TMP/unpack"
    tar -xzf "$TMP/src.tar.gz" -C "$TMP/unpack"
    cp -a "$TMP/unpack"/*/. "$TARGET"/
    say "  note: install git to enable the 'update' command"
  fi
fi
[ -f "$TARGET/honeycomb_mcp_server.py" ] || die "source incomplete at $TARGET"

# git clones keep mode bits, but a tarball or a fresh API-created repo may not.
chmod +x "$TARGET/install.sh" "$TARGET/deploy_production.sh" 2>/dev/null || true
find "$TARGET/scripts" -name '*.py' -exec chmod +x {} \; 2>/dev/null || true

# --------------------------------------------------------------- 2 runtime ---
step "selecting a runtime"
PY="$SYS_PY"
RUNTIME="system interpreter"
if [ -x "$TARGET/.venv/bin/python" ] && \
   "$TARGET/.venv/bin/python" -c 'import sys; raise SystemExit(0 if sys.prefix != sys.base_prefix else 1)' 2>/dev/null; then
  PY="$TARGET/.venv/bin/python"
  RUNTIME="venv"
  say "  reusing existing venv: $PY"
elif try_create_venv "$TARGET/.venv"; then
  PY="$TARGET/.venv/bin/python"
  RUNTIME="venv"
  say "  venv created: $PY"
else
  say "  venv unavailable here: $VENV_ERR"
  say "  python3-venv is a separate Debian/Ubuntu package and it is optional:"
  say "  the server is stdlib-only, so it runs fine on the system interpreter."
  say "  falling back to: $SYS_PY"
  rm -rf "$TARGET/.venv"
fi

# ------------------------------------------------------------------ 3 deps ---
step "checking requirements"
PKGS="$(requirements_packages "$TARGET/requirements.txt")"
if [ "$PKGS" -eq 0 ]; then
  say "  requirements.txt lists 0 packages — nothing to install, pip not called"
else
  install_requirements "$PY" "$TARGET/requirements.txt" "$PKGS"
fi

step "import check with $PY"
( cd "$TARGET" && "$PY" -c 'import honeycomb, sqlite3, sys; print("  honeycomb", honeycomb.VERSION, "on python", sys.version.split()[0])' ) || \
  die "import check failed — see $TARGET"
mkdir -p "$TARGET/data"

# --------------------------------------------------------------- 4 service ---
if command -v systemctl >/dev/null 2>&1; then
  step "writing $UNIT_DIR/$UNIT_NAME (ExecStart: $RUNTIME)"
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
EnvironmentFile=-$ENV_FILE
Environment=HONEYCOMB_ENV_FILE=$ENV_FILE
Environment=PYTHONUNBUFFERED=1
Environment=PYTHONIOENCODING=utf-8
Environment=HONEYCOMB_VAULT=$TARGET/vault_store.db
Environment=HONEYCOMB_RATE_LIMIT=120
Environment=HONEYCOMB_RATE_WINDOW=60
ExecStart=$PY $TARGET/honeycomb_mcp_server.py --hybrid $PORT --host 0.0.0.0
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
  say "  wrote it, running as: $PY"
fi

if systemd_user_ok; then
  START_MODE="systemd"
else
  START_MODE="nohup"
fi

# -------------------------------------------------------------- 5 tokens ---
step "env file for the dRPC tokens"
if [ -f "$ENV_FILE" ]; then
  say "  $ENV_FILE already exists — left unchanged"
else
  mkdir -p "$(dirname "$ENV_FILE")" 2>/dev/null || true
  chmod 700 "$(dirname "$ENV_FILE")" 2>/dev/null || true
  if ( cd "$TARGET" && "$PY" honeycomb_mcp_server.py --write-env-file "$ENV_FILE" >/dev/null ); then
    chmod 600 "$ENV_FILE" 2>/dev/null || true
    say "  created $ENV_FILE (mode 600) with four empty dRPC fields"
  else
    say "  could not create $ENV_FILE — the server will report the tokens as missing"
  fi
fi
say "  the file holds the tokens; no value is ever printed or logged"

# ------------------------------------------------------------- 6 lingering ---
if [ "$START_MODE" = "systemd" ]; then
  step "lingering (start at boot with no login session)"
  LINGER="$(loginctl show-user "$USER_NAME" -p Linger 2>/dev/null | cut -d= -f2 || true)"
  if [ "${LINGER:-}" = "yes" ]; then
    say "  lingering already enabled for $USER_NAME"
  elif timeout 5 loginctl enable-linger "$USER_NAME" </dev/null >/dev/null 2>&1; then
    say "  lingering enabled"
  else
    say "  lingering is off, so the server stops when your last session ends."
    say "  This one needs root once — run it yourself when convenient:"
    say "      sudo loginctl enable-linger $USER_NAME"
  fi
fi

# ----------------------------------------------------------------- 7 start ---
step "starting the server"
if [ "$START_MODE" = "systemd" ]; then
  systemctl --user daemon-reload
  systemctl --user enable "$UNIT_NAME" >/dev/null 2>&1 || true
  systemctl --user stop "$UNIT_NAME" >/dev/null 2>&1 || true
  stop_stale_honeycomb
  systemctl --user restart "$UNIT_NAME" || die "systemctl --user restart $UNIT_NAME failed"
  say "  systemd unit $UNIT_NAME active"
else
  LOGFILE="$TARGET/honeycomb.log"
  PIDFILE="$TARGET/honeycomb.pid"
  if [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE" 2>/dev/null)" 2>/dev/null; then
    say "  stopping the previous instance (pid $(cat "$PIDFILE"))"
    kill "$(cat "$PIDFILE")" 2>/dev/null || true
    for _ in $(seq 1 25); do
      kill -0 "$(cat "$PIDFILE" 2>/dev/null)" 2>/dev/null || break
      sleep 0.2
    done
  fi
  stop_stale_honeycomb
  : >"$LOGFILE"
  # The subshell replaces itself with the server (exec), and $! is written
  # outside it, so the installer keeps no child that holds stdout open.
  if command -v setsid >/dev/null 2>&1; then
    ( cd "$TARGET" && HONEYCOMB_VAULT="$TARGET/vault_store.db" \
        exec setsid nohup "$PY" "$TARGET/honeycomb_mcp_server.py" --hybrid "$PORT" --host 0.0.0.0 \
        >>"$LOGFILE" 2>&1 ) &
  else
    ( cd "$TARGET" && HONEYCOMB_VAULT="$TARGET/vault_store.db" \
        exec nohup "$PY" "$TARGET/honeycomb_mcp_server.py" --hybrid "$PORT" --host 0.0.0.0 \
        >>"$LOGFILE" 2>&1 ) &
  fi
  echo $! >"$PIDFILE"
  say "  started detached (pid $(cat "$PIDFILE")) — no user systemd session here,"
  say "  so start/stop are: bash $TARGET/install.sh  /  kill \$(cat $PIDFILE)"
  say "  log: $LOGFILE"
fi

# ---------------------------------------------------------------- 8 health ---
step "waiting for http://127.0.0.1:$PORT/health"
READY=0
ACTIVE_PORT="$PORT"
for _ in $(seq 1 40); do
  if health_ok "$PORT"; then READY=1; ACTIVE_PORT="$PORT"; break; fi
  if health_ok "$((PORT + 1))"; then READY=1; ACTIVE_PORT="$((PORT + 1))"; break; fi
  sleep 0.5
done

if [ "$READY" -ne 1 ]; then
  say "  health check did not pass."
  dump_logs
  die "server did not become healthy on $PORT or $((PORT + 1))"
fi

if [ "$ACTIVE_PORT" != "$PORT" ]; then
  say "  $PORT was in use — the server failed over to $ACTIVE_PORT (logged in its output)"
fi
if [ "$START_MODE" = "nohup" ]; then
  # setsid/nohup made $! the wrapper's pid; record the pid the server reports
  REAL_PID="$(health_pid "$ACTIVE_PORT")"
  [ -n "${REAL_PID:-}" ] && printf '%s\n' "$REAL_PID" >"$PIDFILE"
fi
say "  /health 200 ok on port $ACTIVE_PORT"

LAN_IP="$(lan_ip)"

# Env file check last: the tokens are what decide whether dRPC works yet.
step "checking the dRPC credentials in $ENV_FILE"
TOKEN_STATE="$(drpc_token_state)"
TOKEN_KIND="${TOKEN_STATE%%|*}"
TOKEN_LIST="${TOKEN_STATE#*|}"
case "$TOKEN_KIND" in
  ok)
    say "  all four set: $TOKEN_LIST"
    say "  dRPC calls will work."
    ;;
  missing)
    say "  still missing: $TOKEN_LIST"
    say "  dRPC calls will NOT work yet — paste those values into:"
    say "      $ENV_FILE"
    ;;
  *)
    say "  could not read the credential state: $TOKEN_LIST"
    ;;
esac

say ""
say "=============================================================="
say " HONEYCOMB IS UP"
say "=============================================================="
say "  runtime   $RUNTIME — $PY"
say "  service   $( [ "$START_MODE" = "systemd" ] && printf 'systemd user unit %s' "$UNIT_NAME" || printf 'detached process, pid %s' "$(cat "$TARGET/honeycomb.pid" 2>/dev/null)" )"
say "  UI        http://127.0.0.1:$ACTIVE_PORT/ui"
if [ -n "${LAN_IP:-}" ]; then
  say "  Phone     http://$LAN_IP:$ACTIVE_PORT/ui      (same Wi-Fi / LAN)"
fi
say "  MCP       POST http://127.0.0.1:$ACTIVE_PORT/mcp"
say "  SSE       GET  http://127.0.0.1:$ACTIVE_PORT/sse"
say "  CHAT      POST http://127.0.0.1:$ACTIVE_PORT/chat"
say "  vault     $TARGET/vault_store.db"
say "  tokens    $ENV_FILE"
if [ "$TOKEN_KIND" = "ok" ]; then
  say "  dRPC      ready — all four credentials set"
else
  say "  dRPC      NOT ready — missing: ${TOKEN_LIST:-unknown}"
  say "            paste those into $ENV_FILE, then restart"
fi
say "            check: cd $TARGET && python3 honeycomb_mcp_server.py --check-env"
say ""
if [ "$START_MODE" = "systemd" ]; then
  say "  status    systemctl --user status $UNIT_NAME"
  say "  logs      journalctl --user -u $UNIT_NAME -f"
  say "  restart   systemctl --user restart $UNIT_NAME"
else
  say "  logs      tail -f $TARGET/honeycomb.log"
  say "  restart   bash $TARGET/install.sh"
fi
say "  update    cd $TARGET && git pull && restart as above"
say "            (or just type 'update' in the UI)"
say "=============================================================="
