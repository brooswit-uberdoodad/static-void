#!/usr/bin/env bash
# Deploy-free test of gate.sh: a fake `gh` serves canned API answers.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin" "$tmp/api"
cat > "$tmp/bin/gh" <<'GH'
#!/usr/bin/env bash
[ "$1" = api ] || exit 2
key=$(printf '%s' "$2" | sed 's/?.*//; s#/#_#g')
cat "$FAKE_API/$key.json"
GH
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" FAKE_API="$tmp/api"
fails=0
expect() { # expect pass|fail DESCRIPTION -- command...
  local want=$1 what=$2; shift 3
  if out=$("$@" 2>"$tmp/err"); then got=pass; else got=fail; fi
  if [ "$got" = "$want" ]; then echo "ok: $what"; else echo "FAIL: $what (got $got)"; cat "$tmp/err"; fails=1; fi
  LAST=$out
}
api() { printf '%s' "$2" > "$FAKE_API/$(printf '%s' "$1" | sed 's#/#_#g').json"; }
R=repos/o/g; W=$R/actions/workflows/ship.yml/runs
all='{"artifacts":[{"name":"server","expired":false},{"name":"server-packages","expired":false},{"name":"web","expired":false},{"name":"desktop-linux","expired":false},{"name":"desktop-win32","expired":false},{"name":"desktop-darwin","expired":false},{"name":"smoke","expired":false}]}'
jobs() { printf '{"jobs":[{"name":"ship / server","conclusion":"success"},{"name":"ship / staging","conclusion":"%s"}]}' "$1"; }

api $W '{"workflow_runs":[{"id":1}]}'; api $R/actions/runs/1/jobs "$(jobs success)"; api $R/actions/runs/1/artifacts "$all"
expect pass "staging passed and every artifact present" -- "$here/gate.sh" run o/g ship.yml abc
[ "$LAST" = 1 ] || { echo "FAIL: picked run $LAST"; fails=1; }

api $R/actions/runs/1/jobs "$(jobs skipped)"
expect fail "green run whose staging was skipped" -- "$here/gate.sh" run o/g ship.yml abc

api $R/actions/runs/1/jobs '{"jobs":[{"name":"ship / server","conclusion":"success"}]}'
expect fail "run with no staging job" -- "$here/gate.sh" run o/g ship.yml abc

api $R/actions/runs/1/jobs "$(jobs success)"
api $R/actions/runs/1/artifacts "$(jq '.artifacts |= map(select(.name != "desktop-darwin"))' <<<"$all")"
expect fail "missing desktop artifact" -- "$here/gate.sh" run o/g ship.yml abc

api $R/actions/runs/1/artifacts "$(jq '(.artifacts[] | select(.name == "web")).expired = true' <<<"$all")"
expect fail "expired web artifact" -- "$here/gate.sh" run o/g ship.yml abc

api $W '{"workflow_runs":[{"id":1},{"id":2}]}'
api $R/actions/runs/1/jobs "$(jobs skipped)"; api $R/actions/runs/2/jobs "$(jobs success)"; api $R/actions/runs/2/artifacts "$all"
expect pass "older run of the same commit that did pass staging" -- "$here/gate.sh" run o/g ship.yml abc
[ "$LAST" = 2 ] || { echo "FAIL: picked run $LAST"; fails=1; }

api $W '{"workflow_runs":[]}'
expect fail "no successful run" -- "$here/gate.sh" run o/g ship.yml abc

mkdir "$tmp/dist"; printf a > "$tmp/dist/g-linux-x64.tar.gz"; printf b > "$tmp/dist/g-server-linux-x64.tar.gz"
da=$(printf a | sha256sum | cut -d' ' -f1); db=$(printf b | sha256sum | cut -d' ' -f1)
api $R/releases/tags/v1 '{"immutable":false,"assets":[]}'
expect pass "mutable release" -- "$here/gate.sh" release o/g v1 "$tmp/dist"
[ "$LAST" = mutable ] || { echo "FAIL: said $LAST"; fails=1; }

api $R/releases/tags/v1 "{\"immutable\":true,\"assets\":[{\"name\":\"g-linux-x64.tar.gz\",\"digest\":\"sha256:$da\"},{\"name\":\"g-server-linux-x64.tar.gz\",\"digest\":\"sha256:$db\"}]}"
expect pass "immutable release with every download attached" -- "$here/gate.sh" release o/g v1 "$tmp/dist"
[ "$LAST" = immutable ] || { echo "FAIL: said $LAST"; fails=1; }

api $R/releases/tags/v1 "{\"immutable\":true,\"assets\":[{\"name\":\"g-linux-x64.tar.gz\",\"digest\":\"sha256:$da\"}]}"
expect fail "immutable release missing a download" -- "$here/gate.sh" release o/g v1 "$tmp/dist"

api $R/releases/tags/v1 "{\"immutable\":true,\"assets\":[{\"name\":\"g-linux-x64.tar.gz\",\"digest\":\"sha256:$db\"},{\"name\":\"g-server-linux-x64.tar.gz\",\"digest\":\"sha256:$db\"}]}"
expect fail "immutable release with a different file" -- "$here/gate.sh" release o/g v1 "$tmp/dist"

exit $fails
