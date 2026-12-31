#!/bin/sh
# Package the app and install it on the Bar ($1, default 10.0.4.20 over USB).
set -eu
cd "$(dirname "$0")"
bar=${1:-10.0.4.20}
id=app.local.navidrome
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
cp -r app "$out/$id"
python3 anims.py "$out/$id"
tar -czf "$out/app.tgz" -C "$out" "$id"
# A running app holds its files open, which makes install fail. Quit it first.
curl -sS -m 10 -o /dev/null -X POST "http://$bar/api/apps/quit" || true
sleep 1
staged=$(curl -sS -m 30 -H 'Content-Type: application/octet-stream' --data-binary "@$out/app.tgz" "http://$bar/api/apps/stage")
key=$(printf '%s' "$staged" | python3 -c 'import json,sys; print(json.load(sys.stdin)["install_key"])')
echo "install: $(curl -sS -m 30 -X POST "http://$bar/api/apps/install?install_key=$key")"
curl -sS -m 10 "http://$bar/api/apps/list" | grep -q "\"id\":\"$id\"" || { echo "app is not installed" >&2; exit 1; }
