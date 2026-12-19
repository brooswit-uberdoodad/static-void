#!/usr/bin/env bash
# Starts the @SLUG@ server on port 3000 (or the port you pass) and keeps it running.
set -euo pipefail
cd "$(dirname "$0")"
port=${1:-3000}
bin/spacetimedb-cli --root-dir data start --listen-addr "0.0.0.0:$port" &
server=$!
trap 'kill $server 2>/dev/null' EXIT INT TERM
for _ in $(seq 60); do curl -fs "http://127.0.0.1:$port/v1/ping" >/dev/null 2>&1 && break; sleep 1; done
bin/spacetimedb-cli --root-dir data publish --no-config -s "http://127.0.0.1:$port" -j module.js \
  --delete-data=on-conflict --yes @SLUG@
echo "@SLUG@ server is running on port $port. Press Ctrl+C to stop."
wait $server
