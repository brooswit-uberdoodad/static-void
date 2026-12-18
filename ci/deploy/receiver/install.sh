#!/usr/bin/env bash
# Run as root on the server to set up one site's deploy account.
# usage: install.sh ACCOUNT WEB_ROOT DATABASE SPACETIME_SERVER 'ssh-ed25519 AAAA… comment'
# Creates (or reuses) ACCOUNT with no password and no shell access beyond the
# receiver, installs the receiver and a pinned SpacetimeDB 2.8.3 CLI root-owned
# under /usr/local/lib/static-void, writes /etc/static-void/accounts/ACCOUNT.env
# and gives ACCOUNT write access to WEB_ROOT/versions and WEB_ROOT/index.html.
set -euo pipefail
[[ $(id -u) == 0 ]] || { echo "run as root" >&2; exit 1; }
account=${1:?account} web_root=${2:?web root} database=${3:?database} server=${4:?spacetime server} key=${5:?ssh public key}
[[ $account =~ ^[a-z][a-z0-9-]{0,30}$ ]] || { echo "bad account name" >&2; exit 1; }
[[ $key =~ ^ssh-[a-z0-9-]+\ [A-Za-z0-9+/=]+(\ [^\"]*)?$ ]] || { echo "bad public key" >&2; exit 1; }
here=$(cd "$(dirname "$0")" && pwd)
lib=/usr/local/lib/static-void
version=2.8.3 sha=e0f306bfa1e5e09c4243b8bc6075a6a390135830c9df600002fc986823c2f32a

install -d -o root -g root -m 755 "$lib" "$lib/spacetime-$version" /etc/static-void /etc/static-void/accounts
install -o root -g root -m 755 "$here/static-void-receive" "$lib/static-void-receive"
cli=$lib/spacetime-$version/spacetimedb-cli
if ! echo "$sha  $cli" | sha256sum -c --status - 2>/dev/null; then
  curl -fsSL "https://github.com/clockworklabs/SpacetimeDB/releases/download/v$version/spacetime-x86_64-unknown-linux-gnu.tar.gz" \
    | tar xz -C "$lib/spacetime-$version" spacetimedb-cli
  echo "$sha  $cli" | sha256sum -c --quiet -
  chown root:root "$cli"; chmod 755 "$cli"
fi

id "$account" >/dev/null 2>&1 || useradd --system --create-home --shell /bin/sh "$account"
passwd -l "$account" >/dev/null
home=$(getent passwd "$account" | cut -d: -f6)
cat > "/etc/static-void/accounts/$account.env" <<CONF
WEB_ROOT=$web_root
DATABASE=$database
SPACETIME_SERVER=$server
SPACETIME_CLI=$cli
KEEP=5
MAX_MB=512
CONF
chown root:root "/etc/static-void/accounts/$account.env"; chmod 644 "/etc/static-void/accounts/$account.env"

install -d -o root -g "$account" -m 755 "$home/.ssh"
printf 'restrict,command="%s" %s\n' "$lib/static-void-receive" "$key" > "$home/.ssh/authorized_keys"
chown root:"$account" "$home/.ssh/authorized_keys"; chmod 644 "$home/.ssh/authorized_keys"

install -d "$web_root"
install -d -o "$account" -g "$account" -m 755 "$web_root/versions"
chgrp "$account" "$web_root"; chmod g+w "$web_root"
[[ -e $web_root/index.html ]] && chown "$account" "$web_root/index.html"
echo "Set up $account for $web_root (database $database). The account's SpacetimeDB identity lives in $home/.static-void-spacetime;"
echo "if $database already exists under another identity, give this one ownership or remove the old database first."
