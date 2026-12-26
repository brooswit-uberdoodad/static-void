#!/usr/bin/env bash
# Puts Electron around a finished app folder and archives it, for build.sh here
# and for Static Void's own (packaging/static-void):
#   electron.sh APP_DIR TITLE PLATFORM ARCH OUT_FILE [PACKAGER_OPTION...]
# Optional: ELECTRON_VERSION (default 45.8.2). Needs npx, tar; on Windows 7z (or zip).
set -euo pipefail
(( $# >= 5 )) || { sed -n 2,5p "$0"; exit 64; }
abspath() { case $1 in /*) printf '%s\n' "$1" ;; *) printf '%s/%s\n' "$PWD" "$1" ;; esac; }
native() { if command -v cygpath >/dev/null; then cygpath -w "$1"; else printf '%s\n' "$1"; fi; }
app=$1 title=$2 platform=$3 arch=$4 out=$(abspath "$5"); shift 5
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT

# Programs run from the app folder, so not in one archive, which is what the packager does unless told.
npx --yes @electron/packager@20 "$app" "$title" --platform="$platform" --arch="$arch" \
  --electron-version="${ELECTRON_VERSION:-45.8.2}" --out "$work/dist" --overwrite --no-asar "$@"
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
