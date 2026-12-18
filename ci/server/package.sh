#!/usr/bin/env bash
# Package a stand-alone game server: SpacetimeDB plus the game's module, with a
# start script that runs the server and publishes the module on first start.
# usage: package.sh PLATFORM MODULE_JS SLUG OUT_FILE
#   PLATFORM: linux-x64 | linux-arm64 | windows-x64 | mac-arm64 | mac-x64
set -euo pipefail
platform=${1:?platform}; module=${2:?module}; slug=${3:?slug}; out=$(realpath -m "${4:?out file}")
version=2.8.3
here=$(cd "$(dirname "$0")" && pwd)
case $platform in
  linux-x64) asset=spacetime-x86_64-unknown-linux-gnu.tar.gz ;;
  linux-arm64) asset=spacetime-aarch64-unknown-linux-gnu.tar.gz ;;
  windows-x64) asset=spacetime-x86_64-pc-windows-msvc.zip ;;
  mac-arm64) asset=spacetime-aarch64-apple-darwin.tar.gz ;;
  mac-x64) asset=spacetime-x86_64-apple-darwin.tar.gz ;;
  *) echo "unknown platform $platform" >&2; exit 64 ;;
esac
[[ $slug =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]] || { echo "bad slug" >&2; exit 64; }
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
dir=$work/$slug-server
mkdir -p "$dir/bin"
curl -fsSL -o "$work/$asset" "https://github.com/clockworklabs/SpacetimeDB/releases/download/v$version/$asset"
case $asset in
  *.zip) unzip -q "$work/$asset" -d "$dir/bin" ;;
  *) tar xzf "$work/$asset" -C "$dir/bin" ;;
esac
cp "$module" "$dir/module.js"
sed "s/@SLUG@/$slug/g" "$here/start.sh" > "$dir/start.sh"; chmod +x "$dir/start.sh"
sed "s/@SLUG@/$slug/g" "$here/start.ps1" > "$dir/start.ps1"
printf '@echo off\r\npowershell -NoProfile -ExecutionPolicy Bypass -File "%%~dp0start.ps1" %%*\r\n' > "$dir/start.cmd"
sed "s/@SLUG@/$slug/g" "$here/README.txt" > "$dir/README.txt"
rm -f "$out"
case $platform in
  windows-*) (cd "$work" && zip -qr "$out" "$slug-server") ;;
  *) tar czf "$out" -C "$work" "$slug-server" ;;
esac
echo "Server package: $out"
