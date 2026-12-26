#!/usr/bin/env bash
# Builds one desktop app archive for a Static Void game: offline solo, LAN
# hosting and joining, on the game's own web build and world module.
# Run it on the target OS (CI's desktop-build hook does):
#   build.sh PLATFORM ARCH WEB_DIR MODULE_JS OUT_FILE
#   PLATFORM ARCH: linux x64 | linux arm64 | win32 x64 | darwin arm64 | darwin x64 | darwin universal
#   WEB_DIR: the finished web build (WEB_DIR/game/index.html); MODULE_JS: the world module bundle
# Optional: TITLE (app name; default: OUT_FILE's name before the platform),
# ELECTRON_VERSION (default 45.8.2). Needs node, npx, curl, tar; on Windows 7z (or zip/unzip, or PowerShell).
set -euo pipefail
[[ $# == 5 ]] || { sed -n 2,10p "$0"; exit 64; }
# Absolute path of a file that may not exist yet (GNU realpath -m isn't on macOS).
abspath() { case $1 in /*) printf '%s\n' "$1" ;; *) printf '%s/%s\n' "$PWD" "$1" ;; esac; }
platform=$1 arch=$2 web=$3 module=$4 out=$(abspath "$5")
here=$(cd "$(dirname "$0")" && pwd)
test -f "$web/game/index.html" || { echo "missing $web/game/index.html" >&2; exit 66; }
test -f "$module" || { echo "missing $module" >&2; exit 66; }
name=$(basename "$out"); name=${name%%-linux-*}; name=${name%%-windows-*}; name=${name%%-mac-*}; name=${name%%.*}
title=${TITLE:-$name}
[[ $title =~ ^[A-Za-z0-9][A-Za-z0-9\ ._-]{0,63}$ ]] || { echo "bad title: $title" >&2; exit 64; }

work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
app=$work/app
mkdir -p "$app"
cp "$here"/app/{main.cjs,preload.cjs,server.cjs,address.cjs,pages.cjs,telemetry.cjs,menu.html,menu.js,menu.css} "$app/"
cp -R "$web/game" "$app/web"
cp "$module" "$app/module.js"
node -e 'require("fs").writeFileSync(process.argv[1], JSON.stringify({name: "static-void-game", productName: process.argv[2],
  version: "1.0.0", main: "main.cjs", private: true}, null, 2))' "$app/package.json" "$title"

bash "$here/spacetime.sh" "$platform" "$arch" "$app/spacetime"
bash "$here/electron.sh" "$app" "$title" "$platform" "$arch" "$out"
