#!/usr/bin/env bash
# Source-only guard against accidental changes to frozen runtime/schema/exports.
set -euo pipefail
cd "$(dirname "$0")/../.."
base=6f60167821fb412ab1fdfdc3f42acdd39bf3dcd6
paths=(network/hosted network/client Packages/com.brooswit.staticvoid/Runtime desktop/solo)
git diff --exit-code --no-ext-diff --no-textconv --name-only "$base" -- "${paths[@]}"
untracked=$(git ls-files --others --exclude-standard -- "${paths[@]}")
[[ -z "$untracked" ]] || { echo "Unexpected untracked runtime sources" >&2; exit 1; }
echo "Hosted schema/exports, SDK bindings, Unity runtime and desktop Solo unchanged from $base"
