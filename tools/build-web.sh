#!/usr/bin/env bash
# One command for CI: a game's world server module and its web build.
#   tools/build-web.sh /abs/game/rules.ts /abs/game/unity-project /abs/new/out
# Needs SPACETIMEDB_283 and STATIC_VOID_SDK_ROOT (see network/world/README.md)
# and UNITY, the Unity 6000.3.30f1 editor executable. Optional STATIC_VOID_WORLD
# and STATIC_VOID_CATALOG pass the game's world pack and tile catalog to the
# world build (absolute paths; the engine's samples otherwise).
# Produces:
#   OUT/world/dist/bundle.js   the module to publish to SpacetimeDB
#   OUT/web/game, OUT/web/web.json   the static site, with its file digests
set -euo pipefail
rules=${1:?absolute path to the game rules.ts}
project=${2:?absolute path to the game Unity project}
out=${3:?new absolute output directory}
unity=${UNITY:?set UNITY to the Unity editor executable}
[[ $rules == /* && $project == /* && $out == /* && ! -e $out ]]
here=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "$out"
STATIC_VOID_RULES="$rules" bash "$here/network/world/build.sh" "$out/world"
node "$here/tools/build-network-overlay.mjs" "$out/world" "$out/overlay"
mkdir "$out/unity"
SV_WEB_OUT="$out/unity/out" "$unity" -batchmode -nographics -quit -projectPath "$project" \
  -executeMethod StaticVoid.Editor.StaticVoidBuild.WebGL -logFile "$out/unity.log"
node "$here/tools/assemble-browser.mjs" "$out/unity/out" "$out/overlay" "$out/web"
echo "World module: $out/world/dist/bundle.js"
echo "Web build: $out/web"
