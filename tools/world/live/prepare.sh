#!/bin/bash
# New, source-only opt-in project. Nothing is installed into an existing checkout.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
dest=${1:?absolute fresh project path}
[[ $dest = /* && ! -e $dest && ! -L $dest ]]
pkg=com.brooswit.staticvoid
mkdir "$dest"
mkdir -p "$dest"/{Assets/{Editor,Plugins/WebGL,Resources,WebGLTemplates/SurveyV1},Packages,ProjectSettings}
# Compile only the receiver and sampler, and what they need, without unrelated games, plugins or generators.
src="../../../Packages/$pkg"
mkdir -p "$dest/Packages/$pkg/Runtime"
cp "$src"/{package.json,Runtime}.meta "$src/package.json" "$dest/Packages/$pkg/"
cp "$src"/Runtime/Brooswit.StaticVoid.Runtime.asmdef{,.meta} "$dest/Packages/$pkg/Runtime/"
. ../runtime-files.sh
for f in "${runtimeFiles[@]}"; do cp "$src/Runtime/$f.cs"{,.meta} "$dest/Packages/$pkg/Runtime/"; done
cp -R "$src/Samples~/WorldSurvey" "$dest/Assets/"
for input in Tiles.json Survey.shader; do
  mv "$dest/Assets/WorldSurvey/$input" "$dest/Assets/WorldSurvey/$input.meta" "$dest/Assets/Resources/"
done
printf 'f65a4b9f718edd04c5921717a5632ac65dbd0ff7cc75577b929830c9e078a10e  %s\n' \
  "$dest/Assets/Resources/Tiles.json" | sha256sum --strict -c -
cp SurveyBuild.cs "$dest/Assets/Editor/"
cp SurveyController.cs "$dest/Assets/"
cp SurveyV1.jslib "$dest/Assets/Plugins/WebGL/"
cp index.html "$dest/Assets/WebGLTemplates/SurveyV1/"
cp ../demo/manifest.json "$dest/Packages/"
cp ../demo/ProjectVersion.txt "$dest/ProjectSettings/"
