#!/usr/bin/env bash
# Build the edited town and prepare a fresh disposable Unity preview. No server.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
out=${1:?fresh absolute output directory}
shift
if [[ $# == 0 ]]; then
  set -- --town
elif [[ $# != 2 || "$1" != --structure ]]; then
  echo 'Expected OUT [--structure NAME.json]' >&2
  exit 2
fi
[[ "$out" = /* && ! -e "$out" && ! -L "$out" ]]
mkdir "$out"
bash network/world/build.sh "$out/module" "$@"
NODE_PATH="${STATIC_VOID_SDK_ROOT:?}" node network/world/town-frame.cjs "$out/module" "$1"
# Both use the editor-only snapshot layout; neither includes source descriptors.
bash tools/world/prepare-demo.sh "$out/Survey" "$out/module/Frame.json" --town
