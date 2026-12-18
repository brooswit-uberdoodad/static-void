# Survey V1 · opt-in Unity WebGL client

Private sample based on Static Void b75f01b1b685c3e3e54d696c8301a981e62836d6.
No Prototype Night, baked Frame, seed, generator or native launcher. A generated
SpacetimeDB 2.8.3 connection commits joinRoomV1 before the original observeV1
subscribes to my_position_v1 and my_chunks. The observer matches the connection,
room, join and nine-chunk window. SurveyController checks the pinned format-2
catalog, applies geometry through StreamedWorld and accepts a frame only after
Positioned. The existing WorldSurvey renders height grids and rotated tile
definitions. SurveyPredictionV1 uses processed input (not transform changes)
to retire and reproject outstanding grid steps. No 3D physics prediction.

## Portable proof — offline only

Verify the private archive SHA separately, then extract into fresh scratch.
In the extracted proof directory with approved Node 20.20.2:

    sha256sum --strict -c SHA256SUMS
    node --experimental-default-type=module proof.mjs

The script checks the exact inventory and the original Tiny manifest pins,
then feeds offline reducer frames through the real V1 observer, sample bridge
and JS plugin with fake SDK events and a recording SendMessage. It does not
run browser/Unity/DB. attempts.json is test input outside the served site.
The manifest under accept/ is the original reference, not a list of this
archive's files. No runtime binaries, tokens or user profiles are included.

## Render gate — not a host launch script

Requires separately approved disposable Linux isolation with a working private
loopback namespace, unprivileged sandboxed WebGL2 browser and ephemeral profile,
no host desktop, data, bus, persistent identity, routes or exposed ports.
Retain the V1 runner's namespace, capability, read-only input, tmpfs, process
ownership, short deadlines, private ephemeral signer and no-credential-log
controls. Its one-listener assertion is intentional; do not run it as a web
host or remove that guard. A separately reviewed harness must own and verify
**both** listeners, abort on anything else, and clean up on every exit.

* Check empty listeners, exact accept/runtime.sha256 tools, and load only
  accept/module.js into a fresh survey-fixture DB on 127.0.0.1:3000 using the
  Tiny disposable initialization flow. No persistence. No shared access keys.
* The only document root is site/ on http://127.0.0.1:8080/ in the same
  namespace. Static files only, JS and MJS as JavaScript, WASM as application/wasm,
  no listing or remote resources. Never serve the archive root. Use the normal
  SDK WebSocket at ws://127.0.0.1:3000; no URI, role, token or room query config.
  If isolation, origin access or browser support fails, stop. Do not change policy.
* Click Host for empty alpha; Join is for another client while occupied.
  Wait for Ack 0 and yellow (0,0). Capture the terrain, cyan seam and HUD.
  Use individual taps, wait for each acknowledgement and allow >100 ms per step.
  Left crosses to (-1,0), Ack 1, with the marker now west of cyan. Right returns
  to (0,0), Ack 2. The camera tracks the confirmed cell; white is projection.
* From there tap Right 20 times, Down 13 times. Expect (20,-13), Ack 35.
  Capture the north-south wreck at (21,-15), tile 30, turns=1. Right attempts
  (21,-13), the **end** of the rotated solid: local blocked notice, no packet,
  no displacement, no new ack. Up should work (20,-12), Ack 36. If an early
  tap is server-refused, Ack still advances; compare deltas and actual cells.
* Esc closes this connection and clears the window. No automatic rejoin,
  token retention or cross-session replay. A new explicit open starts a new
  epoch at spawn. Close browser, stop owned HTTP worker, then SIGINT the owned
  DB, require exit 0 and zero remaining listeners; discard all volatile state.

## Source-only reproduction

From tools/world/live in a clean worktree, use absolute, private paths:

    bash prepare.sh /fresh/Survey
    bash check.sh /verified/module
    bash assemble.sh /fresh/player/SurveyV1 /verified/survey-v1-sdk.tar.gz /verified/attempts.json /fresh/proof

check.sh needs UNITY_DATA, STATIC_VOID_SDK_ROOT (locked node_modules), private
TMPDIR and the matching prior world build tree. It runs offline callbacks and
a C# trace check only. Between preparation and assembly the authorized build
host uses Unity 6000.3.30f1 with WebGL support, -batchmode -quit -nographics
-projectPath /fresh/Survey -buildTarget WebGL -executeMethod SurveyBuild.Compile
and SV_WEB_OUT=/fresh/player/SurveyV1, in its existing isolated build environment.
The scene is created only in that disposable project. No AutoRun or editor UI.
Use the exact Tiny SDK archive and prediction.sh --v1 offline trace; assembly
does not rebuild the module, regenerate the SDK or modify the Unity checkout.
