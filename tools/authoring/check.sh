#!/usr/bin/env bash
# The editor's data and forms, without Unity: on the small game and on any
# other game's directory given, which is only read. RUNS THE RULES of the games
# it is given, as project/check.cjs does. Needs Unity's own Mono
# (UNITY_DATA) or another in MCS and MONO.
set -euo pipefail
cd "$(dirname "$0")/../.."
mcs=${MCS:-"${UNITY_DATA:?}/MonoBleedingEdge/bin/mono $UNITY_DATA/MonoBleedingEdge/lib/mono/4.5/mcs.exe"}
mono=${MONO:-"${UNITY_DATA:-}/MonoBleedingEdge/bin/mono"}
out=$(mktemp -d)
trap 'rm -r "$out"' EXIT
$mcs -nologo -langversion:7.2 -warnaserror -out:"$out/check.exe" tools/authoring/ProjectDataCheck.cs Packages/com.brooswit.staticvoid/Authoring/*.cs
for game in project/examples/pocket-yard "$@"; do
  node -e 'process.stdout.write(JSON.stringify(require("./project/open.cjs").openProject(process.argv[1])))' "$game" > "$out/game.json"
  "$mono" "$out/check.exe" "$game" "$out/game.json" "$out" project/cases/tile.json project/cases/untouched.json
  node tools/authoring/compare.cjs "$game" "$out"
done
