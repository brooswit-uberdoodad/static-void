#!/usr/bin/env bash
# Puts SpacetimeDB 2.8.3 in a new folder of a desktop app, for build.sh here and
# for Static Void's own (packaging/static-void):
#   spacetime.sh PLATFORM ARCH DIR
#   PLATFORM ARCH: linux x64 | linux arm64 | win32 x64 | darwin arm64 | darwin x64 | darwin universal
# Needs curl, tar; on Windows 7z (or unzip, or PowerShell), for darwin universal lipo.
set -euo pipefail
[[ $# == 3 ]] || { sed -n 2,6p "$0"; exit 64; }
platform=$1 arch=$2 to=$3
spacetime=2.8.3
# A path as native tools see it: Windows paths under Git Bash, unchanged elsewhere.
native() { if command -v cygpath >/dev/null; then cygpath -w "$1"; else printf '%s\n' "$1"; fi; }
# Unzip with whatever the runner has: Windows' Git Bash has no unzip, but has 7z.
unzip_to() { # ZIP DIR
  if command -v unzip >/dev/null; then unzip -q "$1" -d "$2"
  elif command -v 7z >/dev/null; then 7z x -y -o"$(native "$2")" "$(native "$1")" >/dev/null
  else powershell -NoProfile -Command 'Expand-Archive -LiteralPath $args[0] -DestinationPath $args[1] -Force' "$(native "$1")" "$(native "$2")"; fi
}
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
if [[ $platform-$arch == darwin-universal ]]; then
  fetch arm64 "$work/st-arm64"; fetch x64 "$work/st-x64"
  mkdir -p "$to"
  for f in spacetimedb-standalone spacetimedb-cli; do
    lipo -create "$work/st-arm64/$f" "$work/st-x64/$f" -output "$to/$f"
  done
else
  fetch "$arch" "$to"
fi
ext=; [[ $platform == win32 ]] && ext=.exe
for f in spacetimedb-standalone spacetimedb-cli; do
  test -f "$to/$f$ext" || { echo "SpacetimeDB archive is missing $f$ext" >&2; exit 70; }
  chmod +x "$to/$f$ext"
done
