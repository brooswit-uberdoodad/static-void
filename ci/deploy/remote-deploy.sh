#!/usr/bin/env bash
# Runs on the game server (over SSH, from CI) to switch one site to a new build.
#   bash -s -- HOST COMMIT TARBALL < remote-deploy.sh
# TARBALL holds game/ (the assembled web build), bundle.js (the SpacetimeDB
# module) and index.html (the landing page).
#
# The site's web root and its SpacetimeDB server are read from the web server's
# config for HOST (nginx or Caddy). To pin them instead, create
# /etc/static-void/HOST.env with any of:
#   WEB_ROOT=/srv/...                 directory the site serves
#   SPACETIME_SERVER=http://127.0.0.1:3000
#   DATABASE=prototype-night-staging  default: HOST's first label
set -euo pipefail
host=${1:?host}; commit=${2:?commit}; tarball=${3:?tarball}
[[ $host =~ ^[a-z0-9.-]+$ && $commit =~ ^[0-9a-f]{40}$ && -f $tarball ]] || { echo "bad arguments" >&2; exit 64; }
spacetime_version=2.8.3
spacetime_sha256=e0f306bfa1e5e09c4243b8bc6075a6a390135830c9df600002fc986823c2f32a

as_root() { if [[ $EUID == 0 ]]; then "$@"; else sudo -n "$@"; fi; }

WEB_ROOT=; SPACETIME_SERVER=; DATABASE=
if [[ -f /etc/static-void/$host.env ]]; then
  # shellcheck disable=SC1090
  source "/etc/static-void/$host.env"
fi

if [[ -z $WEB_ROOT || -z $SPACETIME_SERVER ]]; then
  config=$(mktemp)
  trap 'rm -f "$config"' EXIT
  if command -v nginx >/dev/null && as_root nginx -T >"$config" 2>/dev/null; then kind=nginx
  elif [[ -r /etc/caddy/Caddyfile ]]; then cat /etc/caddy/Caddyfile >"$config"; kind=caddy
  else echo "No nginx or Caddy config found; create /etc/static-void/$host.env" >&2; exit 1; fi
  found=$(python3 - "$kind" "$host" "$config" <<'PY'
import re, sys
kind, host, path = sys.argv[1:]
text = open(path).read()
def blocks(src):
    # Yield (header, body) for every top-level-ish brace block.
    out, depth, start, head_start = [], 0, None, 0
    for i, ch in enumerate(src):
        if ch == '{':
            if depth == 0:
                start = i
                head = src[head_start:i]
            depth += 1
        elif ch == '}':
            depth -= 1
            if depth == 0 and start is not None:
                out.append((head.strip().splitlines()[-1] if head.strip() else '', src[start + 1:i]))
                head_start = i + 1
                start = None
        elif ch in ';\n' and depth == 0:
            head_start = i + 1
    return out
root = upstream = ''
if kind == 'nginx':
    servers = []
    for h, body in blocks(text):
        if h.strip().startswith('http'):
            servers += [b for hh, b in blocks(body) if hh.strip() == 'server']
        elif h.strip() == 'server':
            servers.append(body)
    for body in servers:
        names = re.findall(r'^\s*server_name\s+([^;]+);', body, re.M)
        if not any(host in n.split() for n in names):
            continue
        m = re.search(r'^\s*root\s+([^;]+);', body, re.M)
        if m and not root: root = m.group(1).strip()
        for loc, lbody in blocks(body):
            if '/v1' in loc:
                p = re.search(r'proxy_pass\s+([^;]+);', lbody)
                if p and not upstream: upstream = p.group(1).strip().rstrip('/')
else:
    for h, body in blocks(text):
        if host not in re.split(r'[\s,]+', h.strip()):
            continue
        m = re.search(r'^\s*root\s+(?:\*\s+)?(\S+)', body, re.M)
        if m: root = m.group(1)
        p = re.search(r'reverse_proxy\s+(?:/v1\S*\s+)?(\S+)', body)
        if p:
            upstream = p.group(1)
            if not upstream.startswith('http'): upstream = 'http://' + upstream
print(root)
print(upstream)
PY
)
  [[ -n $WEB_ROOT ]] || WEB_ROOT=$(sed -n 1p <<<"$found")
  [[ -n $SPACETIME_SERVER ]] || SPACETIME_SERVER=$(sed -n 2p <<<"$found")
fi
[[ -n $DATABASE ]] || DATABASE=${host%%.*}
[[ -n $WEB_ROOT ]] || { echo "No web root found for $host; set WEB_ROOT in /etc/static-void/$host.env" >&2; exit 1; }
[[ -n $SPACETIME_SERVER ]] || { echo "No /v1 proxy found for $host; set SPACETIME_SERVER in /etc/static-void/$host.env" >&2; exit 1; }
echo "Deploying $commit to $host: database $DATABASE"

# The SpacetimeDB CLI, pinned, kept with its identity between deploys.
state=${XDG_DATA_HOME:-$HOME/.local/share}/static-void
cli=$state/spacetime-$spacetime_version/spacetimedb-cli
if ! echo "$spacetime_sha256  $cli" | sha256sum -c --status - 2>/dev/null; then
  mkdir -p "$(dirname "$cli")"
  curl -fsSL "https://github.com/clockworklabs/SpacetimeDB/releases/download/v$spacetime_version/spacetime-x86_64-unknown-linux-gnu.tar.gz" \
    | tar xz -C "$(dirname "$cli")" spacetimedb-cli
  echo "$spacetime_sha256  $cli" | sha256sum -c --quiet -
fi

work=$(mktemp -d)
trap 'rm -rf "$work" "${config:-}"' EXIT
tar xzf "$tarball" -C "$work"
[[ -f $work/game/index.html && -f $work/bundle.js && -f $work/index.html ]] || { echo "incomplete build tarball" >&2; exit 1; }
printf '/v1/database/%s/subscribe' "$DATABASE" > "$work/game/online.route"

# 1. Server module first, so the new client never meets the old schema.
"$cli" --root-dir "$state/spacetime-home" publish --no-config -s "$SPACETIME_SERVER" \
  -j "$work/bundle.js" --delete-data=on-conflict --yes "$DATABASE"

# 2. Web build into its own version folder, then switch the landing page.
version=$WEB_ROOT/versions/$commit
as_root mkdir -p "$WEB_ROOT/versions"
as_root rm -rf "$version.new"
as_root mkdir -p "$version.new"
as_root cp -R "$work/game" "$version.new/game"
as_root touch "$version.new/.static-void"
as_root rm -rf "$version"
as_root mv "$version.new" "$version"
as_root cp "$work/index.html" "$WEB_ROOT/.index.html.new"
as_root chmod -R a+rX "$version" "$WEB_ROOT/.index.html.new"
as_root mv -f "$WEB_ROOT/.index.html.new" "$WEB_ROOT/index.html"

# 3. Keep the five newest CI builds; leave anything CI didn't put there.
mapfile -t old < <(for d in "$WEB_ROOT"/versions/*/.static-void; do [[ -e $d ]] && echo "$(stat -c %Y "$d") ${d%/.static-void}"; done | sort -rn | tail -n +6 | cut -d' ' -f2-)
for d in "${old[@]}"; do [[ $d != "$version" ]] && as_root rm -rf "$d"; done
rm -f "$tarball"
echo "Deployed $host: /versions/$commit/game/"
