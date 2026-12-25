#!/usr/bin/env bash
# The editor without Unity: its data and forms, and its whole window with the
# real host, used by somebody who isn't there. On the small game and on any
# other game's directory given, which is only read: the window works on a copy.
# RUNS THE RULES of the games it is given, as project/check.cjs does. Needs
# node with typescript, and Unity's own Mono (UNITY_DATA) or another in MCS and
# MONO. PAGES: a folder for what the window looked like (see picture.py).
set -euo pipefail
cd "$(dirname "$0")/../.."
mcs=${MCS:-"${UNITY_DATA:?}/MonoBleedingEdge/bin/mono $UNITY_DATA/MonoBleedingEdge/lib/mono/4.5/mcs.exe"}
mono=${MONO:-"${UNITY_DATA:-}/MonoBleedingEdge/bin/mono"}
out=$(mktemp -d)
trap 'rm -r "$out"' EXIT
authoring=Packages/com.brooswit.staticvoid/Authoring
$mcs -nologo -langversion:7.2 -warnaserror -out:"$out/data.exe" tools/authoring/ProjectDataCheck.cs $authoring/*.cs &
$mcs -nologo -langversion:7.2 -warnaserror -out:"$out/window.exe" tools/authoring/EditorCheck.cs tools/authoring/EditorPage.cs $authoring/*.cs
wait $!

data() {
  node -e 'process.stdout.write(JSON.stringify(require("./project/open.cjs").openProject(process.argv[1])))' "$1" > "$2/game.json" &&
  "$mono" "$out/data.exe" "$1" "$2/game.json" "$2" project/cases/tile.json project/cases/untouched.json &&
  node tools/authoring/compare.cjs "$1" "$2"
}
pages=${PAGES:-$out/pages}
mkdir -p "$pages"
jobs=() n=0 failed=0
for game in project/examples/pocket-yard "$@"; do
  n=$((n + 1))
  mkdir "$out/$n"
  data "$game" "$out/$n" > "$out/$n.data" 2>&1 & jobs+=("$! $n.data")
  "$mono" --debug "$out/window.exe" "$game" "$out/copy $n" "$pages" > "$out/$n.window" 2>&1 & jobs+=("$! $n.window")
done
for job in "${jobs[@]}"; do
  wait "${job% *}" || failed=1
  cat "$out/${job#* }"
done
exit $failed
