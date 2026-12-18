#!/usr/bin/env bash
# Deploy-free browser smoke test of an exact web build and world module.
# Serves them on one HTTPS origin on 127.0.0.1:443, laid out like a deploy
# (landing page, versions/COMMIT/game/, online.route, /v1 to SpacetimeDB 2.8.3),
# under a reserved .test name that only this run's browser maps to localhost.
# A CA made for this run is trusted only in that browser's own NSS store.
# Then two independent browsers host and join through the landing page links,
# and the server must confirm both players and a move.
# usage: run.sh WEB_DIR MODULE_JS HOST COMMIT TITLE OWNER/REPO SLUG OUT_DIR
#   HOST: e.g. mygame-smoke.test; its first label names the database, as the
#   game's browser route expects. Needs node, openssl, certutil, curl and sudo
#   (to bind port 443).
set -euo pipefail
[[ $# == 8 ]] || { sed -n 2,13p "$0"; exit 64; }
web=$1 module=$2 host=$3 commit=$4 title=$5 repo=$6 slug=$7 out=$8
[[ $host =~ ^[a-z0-9-]+(\.[a-z0-9-]+)*\.test$ ]] || { echo "host must be a name under .test" >&2; exit 64; }
[[ $commit =~ ^[0-9a-f]{40}$ ]] || { echo "bad commit" >&2; exit 64; }
db=${host%%.*}
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
mkdir -p "$out"
pids=()
cleanup() { for p in "${pids[@]}"; do sudo kill "$p" 2>/dev/null || kill "$p" 2>/dev/null || true; done; }
trap cleanup EXIT

echo "::group::Check the web build against its manifest"
node -e '
  const {readFileSync} = require("fs"), {createHash} = require("crypto"), [dir] = process.argv.slice(1)
  const sha = b => createHash("sha256").update(b).digest("hex")
  const {digest, files} = JSON.parse(readFileSync(dir + "/web.json"))
  for (const f of files) if (sha(readFileSync(dir + "/game/" + f.path)) !== f.sha256) throw Error("changed: " + f.path)
  if (sha(files.map(f => f.sha256 + "  " + f.path + "\n").join("")) !== digest) throw Error("web.json digest mismatch")
  console.log("web build", digest, files.length, "files")' "$web"
echo "::endgroup::"

echo "::group::Start SpacetimeDB 2.8.3 and publish the module as $db"
curl -fsSL --retry 6 --retry-delay 5 --retry-all-errors -o "$work/st.tgz" https://github.com/clockworklabs/SpacetimeDB/releases/download/v2.8.3/spacetime-x86_64-unknown-linux-gnu.tar.gz
mkdir "$work/st" && tar xzf "$work/st.tgz" -C "$work/st"
spacetime=$work/st/spacetimedb-cli stdb=$work/stdb server=http://127.0.0.1:3000
"$spacetime" --root-dir "$stdb" start --listen-addr 127.0.0.1:3000 > "$out/spacetimedb.log" 2>&1 & pids+=($!)
for _ in $(seq 60); do curl -fs --noproxy "*" "$server/v1/ping" >/dev/null 2>&1 && break; sleep 1; done
kill -0 "${pids[-1]}" 2>/dev/null || { echo "SpacetimeDB did not start" >&2; cat "$out/spacetimedb.log" >&2; exit 1; }
"$spacetime" --root-dir "$stdb" publish --no-config -y -s "$server" -j "$module" "$db"
echo "::endgroup::"

echo "::group::Lay out the site and serve it on https://$host"
root=$work/www
mkdir -p "$root/versions/$commit"
cp -R "$web/game" "$root/versions/$commit/game"
printf '/v1/database/%s/subscribe' "$db" > "$root/versions/$commit/game/online.route"
node "$here/../landing.mjs" "$root/index.html" "$title" "$commit" "$repo" "$slug" latest
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=Static Void smoke CA" \
  -addext basicConstraints=critical,CA:TRUE -addext keyUsage=critical,keyCertSign \
  -keyout "$work/ca.key" -out "$work/ca.pem" 2>/dev/null
openssl req -newkey rsa:2048 -nodes -subj "/CN=$host" -keyout "$work/site.key" -out "$work/site.csr" 2>/dev/null
printf 'subjectAltName=DNS:%s\nextendedKeyUsage=serverAuth\n' "$host" > "$work/site.ext"
openssl x509 -req -in "$work/site.csr" -CA "$work/ca.pem" -CAkey "$work/ca.key" -CAcreateserial \
  -days 1 -extfile "$work/site.ext" -out "$work/site.pem" 2>/dev/null
sudo "$(command -v node)" "$here/serve.mjs" "$root" "$work/site.pem" "$work/site.key" 443 3000 > "$out/serve.log" 2>&1 & pids+=($!)
for _ in $(seq 30); do curl -fs --noproxy "*" --cacert "$work/ca.pem" --resolve "$host:443:127.0.0.1" "https://$host/" -o /dev/null && break; sleep 1; done
curl -fsS --noproxy "*" --cacert "$work/ca.pem" --resolve "$host:443:127.0.0.1" "https://$host/versions/$commit/game/online.route"; echo
curl -fsS --noproxy "*" --cacert "$work/ca.pem" --resolve "$host:443:127.0.0.1" "https://$host/v1/ping" -o /dev/null
echo "::endgroup::"

echo "::group::Browser with only this run's CA trusted"
home=$work/home
mkdir -p "$home/.pki/nssdb"
certutil -d "sql:$home/.pki/nssdb" -N --empty-password
certutil -d "sql:$home/.pki/nssdb" -A -t "C,," -n "Static Void smoke CA" -i "$work/ca.pem"
export PLAYWRIGHT_BROWSERS_PATH=$work/browsers
npm install --prefix "$work/pw" --no-save --silent playwright@1.66.1 pngjs@7.0.0
"$work/pw/node_modules/.bin/playwright" install --with-deps chromium
cp "$here/smoke.mjs" "$work/pw/smoke.mjs"
echo "::endgroup::"

HOME=$home HOST=$host DB=$db COMMIT=$commit OUT=$out SPACETIME=$spacetime ROOT_DIR=$stdb SERVER=$server \
  node "$work/pw/smoke.mjs"
