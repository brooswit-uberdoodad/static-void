#!/usr/bin/env bash
# Builds Static Void as a desktop app, with all that it needs inside:
#   build.sh PLATFORM ARCH EDITOR_BUILD OUT_FILE
#   PLATFORM ARCH: win32 x64 | linux x64 | darwin arm64 | darwin x64
#   EDITOR_BUILD: what tools/build-editor.sh built (.../unity/out)
#   OUT_FILE: the archive to write (.zip, for linux .tar.gz)
# Windows and Linux builds hold no program but Electron's own, so either can be
# made on the other. Optional: TYPESCRIPT (an unpacked typescript package, of the
# version that the world server has; without it, it is downloaded),
# ELECTRON_VERSION. Needs node, npm, npx, tar; for Windows 7z or zip.
set -euo pipefail
[[ $# == 4 ]] || { sed -n 2,10p "$0"; exit 64; }
here=$(cd "$(dirname "$0")" && pwd)
native() { if command -v cygpath >/dev/null; then cygpath -m "$1"; else printf '%s\n' "$1"; fi; }
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
typescript=${TYPESCRIPT:-}
if [[ -z $typescript ]]; then
  # The very package that the server's lock file has, and no other by its name.
  read -r version integrity < <(node -e 'const p = require(process.argv[1]).packages["node_modules/typescript"]; console.log(p.version, p.integrity)' "$(native "$here/../../network/world/package-lock.json")")
  (cd "$work" && npm pack --silent "typescript@$version" >/dev/null)
  [[ sha512-$(node -e 'process.stdout.write(require("crypto").createHash("sha512").update(require("fs").readFileSync(process.argv[1])).digest("base64"))' "$(native "$work/typescript-$version.tgz")") == "$integrity" ]] \
    || { echo "typescript $version isn't the package that network/world/package-lock.json names" >&2; exit 70; }
  tar xzf "$work/typescript-$version.tgz" -C "$work"
  typescript=$work/package
fi
node "$(native "$here/lay-out.cjs")" "$(native "$3")" "$(native "$typescript")" "$(native "$work/app")"
bash "$here/../desktop/electron.sh" "$work/app" 'Static Void' "$1" "$2" "$4" --no-prune
