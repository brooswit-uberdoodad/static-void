#!/bin/bash
# Assemble into a fresh private proof tree; no native executables, no launch.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
player=${1:?absolute SurveyV1 player output}
archive=${2:?absolute pinned survey-v1-sdk.tar.gz}
frames=${3:?absolute offline attempts.json from prediction.sh --v1}
out=${4:?fresh absolute output}
[[ $player = /* && $archive = /* && $frames = /* && $out = /* && ! -e $out && ! -L $out ]]
check() { printf '%s  %s\n' "$1" "$2" | sha256sum --strict --status -c -; }
check cc983a81a9e1ea6cd8b3e85cb0e1ba60b28aa1dde69fe53fdffdee60eac3d0dd "$archive"
check d196a235ca81c3a71e825acaeb8d8613239b34c13e38751e1eedc4fd611492e0 "$frames"
mkdir "$out"
tar -xzf "$archive" --no-same-owner -C "$out" accept/{SHA256SUMS,module.js,runtime.sha256,overlay}
check c4a2fd7b2301f9ba0f855f0648aeb18e25c42727b7082026bdd7850724c8bc4a "$out/accept/SHA256SUMS"
(
  cd "$out/accept"
  grep -E '  (module\.js$|runtime\.sha256$|overlay/)' SHA256SUMS | sha256sum --strict --status -c -
)
mkdir -p "$out/site/Build"
mv "$out/accept/overlay" "$out/site/"
for name in index.html Build/SurveyV1.{loader.js,framework.js,wasm,data}; do
  [[ -f $player/$name && -s $player/$name && ! -L $player/$name ]]
  cp "$player/$name" "$out/site/$name"
done
cp bridge.mjs "$out/site/"
cp SurveyV1.jslib proof.mjs README.md "$out/"
cp "$frames" "$out/attempts.json"
mv "$out/accept/SHA256SUMS" "$out/accept/ORIGINAL-SDK.sha256"
(
  cd "$out"
  find . -type f ! -name SHA256SUMS -print0 | LC_ALL=C sort -z | xargs -0 sha256sum > SHA256SUMS
  sha256sum --strict --status -c SHA256SUMS
)
