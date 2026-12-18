#!/usr/bin/env bash
# Copy the opt-in sample to a fresh, local Unity project. No editor launch.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../.." && pwd)
dest=${1:?usage: bash tools/world/prepare-demo.sh /absolute/new/directory}
[[ "$dest" == /* && ! -e "$dest" && ! -L "$dest" ]] || exit 2
frame=${2:?provide the offline module test Frame.json}
test -s "$frame"
mkdir -- "$dest"
mkdir "$dest"/{Assets,Packages,ProjectSettings}
mkdir "$dest/Assets/Resources" "$dest/Assets/Editor"
pkg=com.brooswit.staticvoid
cp -R "$root/Packages/$pkg" "$dest/Packages/"
cp -R "$root/Packages/$pkg/Samples~/WorldSurvey" "$dest/Assets/"
mv "$dest/Assets/WorldSurvey/Tiles.json" "$dest/Assets/Resources/"
mv "$dest/Assets/WorldSurvey/Tiles.json.meta" "$dest/Assets/Resources/"
cp "$root/tools/world/demo/InspectSurvey.cs" "$dest/Assets/Editor/"
# The V1 wreck replay is pinned to the original world, not the town example.
case "${3:-}" in
  '') cp "$frame" "$dest/Assets/Resources/Frame.json"
      cp "$root/tools/world/demo/SurveyEntry.cs" "$dest/Assets/"
      cp "$root/tools/world/demo/ReplayMenu.cs" "$root/tools/world/ReplayChecks.cs" \
        "$root/tools/world/replay.json" "$dest/Assets/Editor/" ;;
  --town) cp "$frame" "$dest/Assets/Editor/Frame.json" ;;
  *) exit 2 ;;
esac
cp "$root/tools/world/demo/manifest.json" "$dest/Packages/"
cp "$root/tools/world/demo/ProjectVersion.txt" "$dest/ProjectSettings/"
printf 'Open %s in Unity 6000.3.30f1. Choose Tools > Static Void > Inspect Survey (offline).\n' "$dest"
