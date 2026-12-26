#!/usr/bin/env bash
# The editor without Unity: its data and forms, its whole window with the real
# host, used by somebody who isn't there, and then its app: the same window as
# Unity would show it, with the engine's own drawing of tiles, on a stand-in for
# Unity (AppStubs.cs). Then the player that plays a game as project/play.cjs
# makes it, on the same. On the small game and on any other game's directory
# given, which is only read: they work on copies.
# RUNS THE RULES of the games it is given, as project/check.cjs does. Needs
# node with typescript, python3, and Unity's own Mono (UNITY_DATA) or another in MCS and
# MONO. PAGES: a folder for what the window looked like (see picture.py).
set -euo pipefail
cd "$(dirname "$0")/../.."
mcs=${MCS:-"${UNITY_DATA:?}/MonoBleedingEdge/bin/mono $UNITY_DATA/MonoBleedingEdge/lib/mono/4.5/mcs.exe"}
mono=${MONO:-"${UNITY_DATA:-}/MonoBleedingEdge/bin/mono"}
out=$(mktemp -d)
trap 'rm -r "$out"' EXIT
authoring=Packages/com.brooswit.staticvoid/Authoring
. tools/world/runtime-files.sh
mkdir "$out/runtime" "$out/looks"
python3 tools/authoring/older.py "$out/runtime" $(printf 'Packages/com.brooswit.staticvoid/Runtime/%s.cs ' "${runtimeFiles[@]}")
# What the editor shows characters and items with.
python3 tools/authoring/older.py "$out/looks" Packages/com.brooswit.staticvoid/Runtime/{CharacterLook,VoxelCharacter,UseMotion,StaticVoidItemModels}.cs
# What Unity fills in, or the engine's own files leave unused, is no fault here.
$mcs -nologo -langversion:7.2 -warnaserror -nowarn:0067,0169,0219,0414,0649,0661 -out:"$out/app.exe" tools/authoring/{AppCheck,AppStubs,EditorPage}.cs $authoring/*.cs Packages/com.brooswit.staticvoid.editor/App/*.cs "$out"/{runtime,looks}/*.cs & app=$!
# The game's own runner of playtest goals, its panel, and what plays its sounds: the player has them as they are.
mkdir "$out/goals" "$out/panel"
python3 tools/authoring/older.py "$out/goals" Packages/com.brooswit.staticvoid/Runtime/PlaytestRun.cs
python3 tools/authoring/older.py "$out/panel" Packages/com.brooswit.staticvoid/Runtime/{PlaytestGoals,SoundVoices,CombatEvents}.cs
$mcs -nologo -langversion:7.2 -warnaserror -nowarn:0067,0169,0219,0414,0649,0661 -out:"$out/play.exe" tools/authoring/{PlayCheck,AppStubs}.cs $authoring/*.cs Packages/com.brooswit.staticvoid.player/Player/*.cs "$out"/{runtime,goals,panel}/*.cs & play=$!
# What only a build for the web has is compiled as well. It runs nowhere here, and whether Unity
# lets a package have what it names is still for Unity to say.
$mcs -nologo -langversion:7.2 -warnaserror -nowarn:0067,0169,0219,0414,0649,0661 -target:library -define:UNITY_WEBGL -out:"$out/web.dll" tools/authoring/{PlayCheck,AppStubs}.cs $authoring/*.cs Packages/com.brooswit.staticvoid.{editor/App,player/Player}/*.cs "$out"/{runtime,looks,goals,panel}/*.cs & web=$!
$mcs -nologo -langversion:7.2 -warnaserror -out:"$out/data.exe" tools/authoring/ProjectDataCheck.cs $authoring/*.cs & data=$!
# What that runner says of the same cases as the save and the editor.
$mcs -nologo -langversion:7.2 -warnaserror -nowarn:0067,0169,0219,0414,0649,0661 -out:"$out/goals.exe" tools/authoring/{GoalCheck,AppStubs}.cs $authoring/*.cs "$out"/goals/*.cs & goals=$!
# What the engine makes of a game's default keys, by its own lines.
mkdir "$out/keys"
python3 tools/authoring/keys.py project/resource-types.json Packages/com.brooswit.staticvoid/Runtime ProjectSettings/InputManager.asset > "$out/keys/keys.cs"
python3 tools/authoring/older.py "$out/keys" Packages/com.brooswit.staticvoid/Runtime/QuickSlots.cs
$mcs -nologo -langversion:7.2 -warnaserror -out:"$out/keys.exe" tools/authoring/KeysCheck.cs $authoring/*.cs "$out"/keys/*.cs & keys=$!
$mcs -nologo -langversion:7.2 -warnaserror -out:"$out/window.exe" tools/authoring/EditorCheck.cs tools/authoring/EditorPage.cs $authoring/*.cs
wait $data
wait $goals
wait $app
wait $play
wait $web
wait $keys
"$mono" --debug "$out/goals.exe" project/cases/{goal,goal-list}.json

data() {
  node -e 'process.stdout.write(JSON.stringify(require("./project/open.cjs").openProject(process.argv[1])))' "$1" > "$2/game.json" &&
  "$mono" "$out/data.exe" "$1" "$2/game.json" "$2" project/cases/untouched.json $(ls project/cases/*.json | grep -v /untouched) &&
  node tools/authoring/compare.cjs "$1" "$2"
}
items() {
  node -e 'const {openProject} = require("./project/open.cjs"), path = require("path"); for (const g of process.argv.slice(1)) { const p = openProject(g); for (const d of p.documents) if (d.document === "items") console.log(path.join(p.root, d.file)) }' "$@"
}
pages=${PAGES:-$out/pages}
mkdir -p "$pages"
mapfile -t itemFiles < <(items project/examples/pocket-yard "$@")
"$mono" --debug "$out/keys.exe" project/resource-types.json "${itemFiles[@]}" > "$out/keys.txt" 2>&1 & keys=$!
jobs=("$keys keys.txt") n=0 failed=0
for game in project/examples/pocket-yard "$@"; do
  n=$((n + 1))
  mkdir "$out/$n"
  data "$game" "$out/$n" > "$out/$n.data" 2>&1 & jobs+=("$! $n.data")
  "$mono" --debug "$out/window.exe" "$game" "$out/copy $n" "$pages" > "$out/$n.window" 2>&1 & jobs+=("$! $n.window")
  "$mono" --debug "$out/app.exe" "$game" "$out/app copy $n" "$pages" > "$out/$n.app" 2>&1 & jobs+=("$! $n.app")
  node tools/authoring/pretend.cjs "$game" "$mono" --debug "$out/play.exe" > "$out/$n.play" 2>&1 & jobs+=("$! $n.play")
done
for job in "${jobs[@]}"; do
  wait "${job% *}" || failed=1
  cat "$out/${job#* }"
done
exit $failed
