#!/usr/bin/env bash
# Builds the Static Void Editor for a browser window, once for every game:
#   tools/build-editor.sh /abs/new/folder
# Needs UNITY, the Unity 6000.3.30f1 editor executable. Then, with a game's
# directory and a new folder for the copy to work on:
#   node project/host.cjs GAME --copy NEWFOLDER --app /abs/new/folder/unity/out
# says a link, which opens it. See project/EDITOR.md.
set -euo pipefail
out=${1:?new absolute output directory}
unity=${UNITY:?set UNITY to the Unity editor executable}
[[ $out == /* && ! -e $out ]]
here=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "$out/unity"
SV_EDITOR_OUT="$out/unity/out" "$unity" -batchmode -nographics -quit -projectPath "$here" \
  -executeMethod StaticVoid.EditorApp.Build.StaticVoidEditorBuild.WebGL -logFile "$out/unity.log"
echo "Editor: $out/unity/out"
