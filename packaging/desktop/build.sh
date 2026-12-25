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
# A path as native tools see it: Windows paths under Git Bash, unchanged elsewhere.
native() { if command -v cygpath >/dev/null; then cygpath -w "$1"; else printf '%s\n' "$1"; fi; }
# Unzip with whatever the runner has: Windows' Git Bash has no unzip, but has 7z.
unzip_to() { # ZIP DIR
  if command -v unzip >/dev/null; then unzip -q "$1" -d "$2"
  elif command -v 7z >/dev/null; then 7z x -y -o"$(native "$2")" "$(native "$1")" >/dev/null
  else powershell -NoProfile -Command 'Expand-Archive -LiteralPath $args[0] -DestinationPath $args[1] -Force' "$(native "$1")" "$(native "$2")"; fi
}
platform=$1 arch=$2 web=$3 module=$4 out=$(abspath "$5")
here=$(cd "$(dirname "$0")" && pwd)
spacetime=2.8.3
electron=${ELECTRON_VERSION:-45.8.2}
test -f "$web/game/index.html" || { echo "missing $web/game/index.html" >&2; exit 66; }
test -f "$module" || { echo "missing $module" >&2; exit 66; }
name=$(basename "$out"); name=${name%%-linux-*}; name=${name%%-windows-*}; name=${name%%-mac-*}; name=${name%%.*}
title=${TITLE:-$name}
[[ $title =~ ^[A-Za-z0-9][A-Za-z0-9\ ._-]{0,63}$ ]] || { echo "bad title: $title" >&2; exit 64; }

asset() {
  case $1-$2 in
    linux-x64) echo spacetime-x86_64-unknown-linux-gnu.tar.gz ;;
    linux-arm64) echo spacetime-aarch64-unknown-linux-gnu.tar.gz ;;
    win32-x64) echo spacetime-x86_64-pc-windows-msvc.zip ;;
    darwin-arm64) echo spacetime-aarch64-apple-darwin.tar.gz ;;
    darwin-x64) echo spacetime-x86_64-apple-darwin.tar.gz ;;
    *) echo "unsupported $1 $2" >&2; return 64 ;;
  esac
}
fetch() { # ARCH DIR: unpack SpacetimeDB for this platform into DIR
  local file; file=$(asset "$platform" "$1")
  mkdir -p "$2"
  curl -fsSL --retry 3 -o "$work/$file" "https://github.com/clockworklabs/SpacetimeDB/releases/download/v$spacetime/$file"
  case $file in *.zip) unzip_to "$work/$file" "$2" ;; *) tar xzf "$work/$file" -C "$2" ;; esac
}

work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
app=$work/app
mkdir -p "$app"
cp "$here"/app/{main.cjs,preload.cjs,server.cjs,address.cjs,menu.html,menu.js,menu.css} "$app/"
cp "$here/../../telemetry/settings.cjs" "$app/telemetry.cjs"
cp -R "$web/game" "$app/web"
cp "$module" "$app/module.js"
node -e 'require("fs").writeFileSync(process.argv[1], JSON.stringify({name: "static-void-game", productName: process.argv[2],
  version: "1.0.0", main: "main.cjs", private: true}, null, 2))' "$app/package.json" "$title"

if [[ $platform-$arch == darwin-universal ]]; then
  fetch arm64 "$work/st-arm64"; fetch x64 "$work/st-x64"
  mkdir -p "$app/spacetime"
  for f in spacetimedb-standalone spacetimedb-cli; do
    lipo -create "$work/st-arm64/$f" "$work/st-x64/$f" -output "$app/spacetime/$f"
  done
else
  fetch "$arch" "$app/spacetime"
fi
ext=; [[ $platform == win32 ]] && ext=.exe
for f in spacetimedb-standalone spacetimedb-cli; do
  test -f "$app/spacetime/$f$ext" || { echo "SpacetimeDB archive is missing $f$ext" >&2; exit 70; }
  chmod +x "$app/spacetime/$f$ext"
done

# Binaries run from the app folder, so no asar.
npx --yes @electron/packager@20 "$app" "$title" --platform="$platform" --arch="$arch" \
  --electron-version="$electron" --out "$work/dist" --overwrite
dir=$(cd "$work/dist" && ls -d */ | head -1); dir=${dir%/}
rm -f "$out"
case $platform in
  linux) tar czf "$out" -C "$work/dist" "$dir" ;;
  win32) if command -v 7z >/dev/null; then (cd "$work/dist" && 7z a -tzip "$(native "$out")" "$dir" >/dev/null)
         else (cd "$work/dist" && zip -qr "$out" "$dir"); fi ;;
  darwin)
    # Ad-hoc signed so Apple Silicon opens it; not notarized.
    codesign --force --deep --sign - "$work/dist/$dir/$title.app"
    ditto -c -k --keepParent "$work/dist/$dir/$title.app" "$out" ;;
esac
echo "Desktop app: $out"
