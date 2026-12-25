#!/usr/bin/env bash
# Builds the player of any Static Void game's directory, once for every game:
#   tools/build-player.sh /abs/new/folder
# Needs UNITY, the Unity 6000.3.30f1 editor executable. Then project/play.cjs
# plays a game with --player /abs/new/folder/unity/out. See project/EDITOR.md.
set -euo pipefail
out=${1:?new absolute output directory}
unity=${UNITY:?set UNITY to the Unity editor executable}
[[ $out == /* && ! -e $out ]]
here=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "$out/unity"
SV_PLAYER_OUT="$out/unity/out" "$unity" -batchmode -nographics -quit -projectPath "$here" \
  -executeMethod StaticVoid.Player.Build.StaticVoidPlayerBuild.WebGL -logFile "$out/unity.log"
echo "Player: $out/unity/out"
