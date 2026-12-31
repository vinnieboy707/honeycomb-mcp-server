#!/data/data/com.termux/files/usr/bin/sh
# PURPOSE: Termux setup for one phone.
# Termux setup for one phone.
#
#   sh scripts/termux-setup.sh phone-a
#   sh scripts/termux-setup.sh phone-b
#
# It installs git and node, clones the repo to ~/hb-relay, writes the device name
# to .device and runs the two checks.
#
# It never asks for, writes or prints the token. Set RELAY_TOKEN yourself:
#   export RELAY_TOKEN=...      then put the same line in ~/.bashrc
#
# A token in a script is a token in a file. Do not add one here.

set -eu

DEVICE="${1:-}"
case "$DEVICE" in
  phone-a|phone-b) : ;;
  *)
    echo "usage: sh scripts/termux-setup.sh phone-a|phone-b" >&2
    exit 2
    ;;
esac

REPO="https://github.com/vinnieboy707/honeycomb-mcp-server"
DIR="$HOME/hb-relay"

echo "== device: $DEVICE"

if ! command -v git >/dev/null 2>&1 || ! command -v node >/dev/null 2>&1; then
  echo "== installing git and node"
  pkg update -y
  pkg install -y git nodejs
fi

if [ -d "$DIR/.git" ]; then
  echo "== repo found, pulling"
  git -C "$DIR" pull --ff-only
else
  echo "== cloning"
  git clone "$REPO" "$DIR"
fi

echo "$DEVICE" > "$DIR/relay-worker/.device"
echo "== wrote $DIR/relay-worker/.device"

cd "$DIR/relay-worker"

echo "== check 1 of 2"
node test/fake-kv.test.mjs

echo "== check 2 of 2"
node test/regression.test.mjs

if [ -z "${RELAY_TOKEN:-}" ]; then
  echo ""
  echo "== next: set the token in this shell and in ~/.bashrc"
  echo "   export RELAY_TOKEN=...   (ask Chenzo, never in a chat)"
fi

echo "== done. device is $DEVICE, workspace is $DIR"
