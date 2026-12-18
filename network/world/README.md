# World server and Unity sample

This is the engine's world server: a **disposable SpacetimeDB 2.8.3 game module**. Use no existing
database, profiles or saves. Neither the default hosted schema nor the existing
dungeon scene is changed. There is one module for local and networked roles,
not two algorithms. This sample does not install a sidecar or change a launcher.

## Players, creatures and game rules

The world server also keeps each room's players and an optional creature.
`rules.ts` holds the game's rules; the default has no creature and no combat,
so players only explore. A game supplies its own `rules.ts` with the same
exports (build with `STATIC_VOID_RULES=/absolute/path/rules.ts`); it may leave
out the optional `encounterRequest` and `nextEntity`. Its cells
are world cells `{x,z}`, and `Ground.walkable(x,z)` answers collision from the
chunks loaded around the room's players.

* Joining adds a `player` row at the origin with the game's starting health.
  The first player to host a room places a fresh creature from
  `initialEntity`. Moves refuse the creature's cell and are refused while
  downed.
* A player who disconnects keeps their place for ten minutes in the private
  `last_tile` table (at most 64 at once). Joining with intent `resume` puts
  them back on that cell, or the nearest free one, with their health, loadout,
  action sequence and recovery time. Equipment picked by choice comes back as
  it was; automatic equipment is worked out again from `equipmentFor` for where
  everyone stands now, since the creature may have moved. A plain `join` to the
  same room keeps that state but starts at the origin. A new host clears the
  room's saved places.
* `actionIntent(sequence, choice)`: choice 0 is the primary action, with an
  optional recovery time. `primaryAction` gets the same `Ground` as the
  creature, so a game can stop shots at walls and buildings. Other choices pick a loadout, then equipment, or ask
  the game for `recover` (a downed player stands up near the start) or `next`
  (replace a defeated creature).
* While a live creature has a live player, a scheduled turn runs every
  `turnMicros`: one counter against the last player who hit it, or one
  cardinal step from `entityStep`.
* Views `players_in_my_room` and `entity_in_my_room` are sender-scoped. Player
  rows carry position and game state, never connections or server clocks.
* `NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/combat.test.cjs` compiles
  the whole module against `fixtures/duel-rules.ts`, which leaves out
  `nextEntity`, then runs the real reducers with it.
* A refused step (blocked cell, diagonal, too soon, downed) keeps the player in
  the room; only a failed call ends the session. `NODE_PATH="$STATIC_VOID_SDK_ROOT"
  node network/test-move-refusal.mjs WORLD_BUILD OVERLAY` drives the emitted Unity
  adapter against these reducers, walks the host to a blocked cell, and checks
  that the same host stays and then moves. Its onError disconnects, as Unity does.
* The browser console traces terrain readiness, one line per change: the room
  and world subscriptions (`observe`'s report), the position and how many of the
  nine chunks are present, Unity's acceptance of the window (or why it was
  rejected) and its chunk mesh count, then the camera's height against the
  streamed ground and whether a camera is on.
  Thirty frames after the first drawn window, `StaticVoidRenderProbe` adds
  `Static Void render:` lines: the graphics device and pipeline, one chunk's
  layer, bounds, mesh, material and shader (and whether it is supported), each
  camera's clear, projection, rect, culling mask and target, what that camera
  draws into a 64x40 texture of its own, and the finished frame's back buffer.

## Ownership and protocol

* Server: `terrain.ts` samples a seeded gradient field in integer X/Z cells.
  Scale is cells per lattice interval; amplitude is a height multiplier.
  Samples round to millimetres. `structures.ts` tests one anchor per root rule
  per chunk against rarity, height and max cardinal rise. Higher seeded local
  priority wins inclusive square overlaps, independently of resident chunks.
  A losing candidate may still suppress another; gaps are intentional.
* `survey.ts` defines two fixture rooms and their seeds. A child inherits
  turns (one turn maps X,Z to -Z,X) and a slot-derived seed; its footprint must
  fit inside its parent. Declaration order breaks sibling conflicts. Cycles,
  depth and placement count are bounded. Towns produce building variants;
  wrecks are low-ground props, not water physics. Dungeons use three immutable
  15×15 blueprints that dungeon.ts generates from seeds 1 to 3. The module
  selects, rotates and resolves their walkable cells, not a Unity client.
* Root anchors and final cells each have one half-open owner. Planning includes
  a halo, so a house from a neighbouring town appears in its own cell's chunk.
  Format 2: room and chunk address, catalog SHA-256, 33×33 row-major heights
  in metres (index z*33+x), and just `{id,x,z,turns}` per placed tile.
  X,Z are absolute world cells; each chunk owns 32×32 cells. No seed, object
  transforms, child relationships or rule data are needed by the receiver.
* Both sides consume the same `Samples~/WorldSurvey/Tiles.json` bytes.
  IDs 101–103 are houses, 20 tree, 21 shrub, 30 wreck, 40 floor. Boxes are
  centred horizontally on the tile; base is an offset from its height sample.
  Format or asset hash mismatch rejects the frame. Independent objects, doors
  and dropped items aren't part of the protocol.
* Only a bound connection can issue a step, one cardinal cell per 100 ms
  (dx,dy maps to X,Z). The server rejects occupied solid rectangles, swapping
  X/Z half extents on odd turns. Unity extrudes their inclusive cells into
  colliders and triangulates heights. This is **not shared 3D physics**:
  no server gravity, slope traversal or swept-volume solver, and no local
  prediction/reconciliation in the connected client. Survey movement does not
  model player collisions.
* Private residency is the union of 3×3 windows, at most four identities per
  room, 72 rows total. Creation budget: nine per join, three per crossing.
  A step cannot request arbitrary coordinates. Eviction follows movement and
  disconnect. Finite precision guard: ±9,999,800 cells, not a pregenerated map.
  The two rooms are disposable Host/Join fixtures, not access-controlled lobbies.

## Build and inspect

On an offline build host with the pinned toolchain set UNITY_DATA to the Unity
6000.3.30f1 Editor/Data folder, UNITY_MONO to its MonoBleedingEdge folder,
SPACETIMEDB_283 to the CLI/standalone folder, STATIC_VOID_SDK_ROOT to locked
node_modules (SDK 2.8.3, TypeScript 5.6.3), TMPDIR to private build storage. Run
`bash tools/world/check.sh`. This compiles the real module and generated
client, runs offline fixtures and compiles the C# consumer. No server or
Unity editor is started. Open the output Survey project in Unity, use an
empty built-in renderer scene and choose **Tools > Static Void > Inspect
Survey (offline)**. In a fresh project this runs the receiver checks, bakes
terrain and landmarks, and opens Assets/SurveyPreview.unity. If already baked,
it opens the saved scene. Inspect that scene in Scene view; no Play Mode,
connection or sidecar is needed. The standalone demo only loads the raw frame
at runtime in a different, blank scene. The baked scene is deliberately static.

The input is an offline reducer snapshot, not a recording of a live session.
Use a fresh project to change inputs; the bake refuses to overwrite a scene
or mesh folder. For a headless import use Unity 6000.3.30f1 with
`-batchmode -quit -nographics -projectPath <fresh-project> -executeMethod InspectSurvey.Bake`.
Editor checks cover warm reuse, rejection and cleanup of malformed windows,
mesh heights, catalog geometry and solid counts, and scene save/reload.

For a real session, do not include the demo entry point. Place WorldSurvey
on a fresh GameObject; configure StreamedWorld with the exact Tiles TextAsset.
Compile observe.ts beside the generated bindings. Supply an already approved
connection to `observe(conn,(method,json)=>unity.SendMessage("Survey",method,json))`.
Use the matching object name. Join via joinRoom({roomId,intent}) then send
moveIntent({dx,dy}); dispose the returned observer on exit/disconnect. The SDK
transfers row changes; the adapter sends a complete bounded window locally to
Unity. Clear before changing sessions. No endpoint selection, auth, transport,
save lifecycle or input binding is supplied by this sample.

## Town example

The optional [SurveyTown.json](../../Assets/Editor/SurveyTown.json) is **one
existing Rule array**, edited in a text editor from the Unity source project.
With the build tools above, run from the repo root, using a new absolute path:

```bash
bash tools/world/town.sh /absolute/fresh/town-a
```

Add `/absolute/fresh/town-a/Survey` in Unity Hub (6000.3.30f1). In an empty
scene use **Tools → Static Void → Inspect Survey (offline)**. Select
`Chunk_-1_0` and press F in Scene view. At seed 351 the western town has
a house at (−17,2), a dungeon centred at (−17,13), a tree and a shrub.
The eastern town uses the same plan at a different rotation. No Play Mode.
Change the house's slot turns to 1, save the JSON in the source project,
and run the same command with a different output, e.g. `town-b`. The anchor
and style stay put but the long side rotates. The bake does not watch edits.

* Town 10 is invisible. Child offsets are in parent cells. A quarter-turn maps
  (x,z) to (−z,x); child turns add to the town rotation. Keep each child
  inside the parent radius. Earlier siblings win touching/overlapping squares.
* This small JSON example uses a single slot per rule ID. Keep dungeon 40
  (radius at least 7) and house 11. The module picks one of the three existing
  dungeon layouts and a house variant from the derived seeds. Higher oneIn
  values make a town rarer. Filters can leave no usable preview at spawn.
* Only `build.sh OUT --town` binds the editor asset to the typed initializer
  in the disposable server build. The ordinary build still copies survey.ts
  verbatim. The generated editor project receives the flat view snapshot in
  Assets/Editor, not the rules, hierarchy, or source seeds. It omits both the
  runtime demo entry and the original world's pinned wreck replay.
* Stock fixture regression (before custom edits):
  `NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/town.test.cjs /absolute/fresh/town-a/module`.
  This uses real reducer/view functions with in-memory storage, not a server.

## One nested structure (opt-in)

From the repo root with the same offline prerequisites as the town bake:

    bash tools/world/town.sh /absolute/fresh/wreck --structure BeachedWreck.json
    node network/world/structure.test.cjs /absolute/fresh/wreck/module

A rendered child may sit on its rendered parent's cell. The server streams one
tile per cell and the parent keeps it; Unity rejects a chunk with two.
`NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/overlap.test.cjs` checks this.

Copy `Assets/Editor/BeachedWreck.json` to another simple JSON filename there
and pass its basename after `--structure`. Use a fresh output each time.
One root per file, one rule per ID, at most three levels below the root.
Stay inside the parent's radius and keep visible tiles on distinct cells.
The wreck (30) has a shrub (21) at local (3,1). Both rotate with the root.
No water or new assets. Only flat tiles and heights reach the preview.

Open the output's **Survey** project → **Tools → Static Void → Inspect Survey
(offline)**. The stock example places the wreck at (21,−15), shrub at
(20,−12). No house or dungeon required. This is a baked snapshot. The existing
Unity inspector smoke still expects a solid and a chunk with at least two
tiles; sparse custom arrangements may export without meeting that smoke.

## Replay the survey grid (offline)

Use the fresh Survey project and module from the same check.sh output. In
Edit Mode choose **Tools > Static Void > Replay survey grid (offline)**.
This loads the recorded frame, checks the real rotated BoxCollider in a
temporary preview scene, then prints the trace. No saved scene is required.
For a comparison with the server, from the repository root use:

```bash
"$UNITY" -batchmode -quit -nographics -projectPath "$OUT/Survey" \
  -executeMethod ReplayMenu.Run -logFile "$OUT/replay.log"
# Only after a successful editor exit:
node tools/world/compare-replay.mjs "$OUT/module" "$OUT/Survey" "$OUT/replay.log"
```

Here UNITY is the editor executable; OUT is the absolute check.sh output.
Use a new log and a closed editor project. Replay v1 pins a format-2 frame
and catalog. Both samplers evaluate cardinal destinations; only open steps
advance. The comparison checks results **and** post-step coordinates against
tools/world/replay.json. The C# grid sampler expects verified snapshot data.
It does not drive the player.

The fixture removes one owner at a time from a copy. A missing chunk within
the catalog's maximum reach makes the answer unknown (`missing`), not empty.
This coverage check belongs to the replay: real moveIntent calls blocked
over its full resident window, and StreamedWorld rejects incomplete windows.
The replay exercises that same server collision function, not authentication,
timing, live subscriptions, Unity physics or predicted player movement.

## Offline prediction control (legacy wire)

With UNITY_DATA, STATIC_VOID_SDK_ROOT and TMPDIR as above, run
`bash tools/world/prediction.sh "$OUT/module"` using the generated
catalog source from a trusted world build. No editor, service or socket is
needed. The test runs the real reducer functions with in-memory tables, reads
the sender view after every attempt, and adds **simulated** input numbers.
Unity's Mono runs the C# sample against the pinned format-2 snapshot. This
tests a tile cursor, not transforms, continuous movement or physics.

`Samples~/WorldSurvey/GridPrediction.cs` is deliberately unwired. Use one
instance for one authenticated session and verified catalog/window; discard
it on leave, reconnect or reset. Check CanQueue before a cardinal TryStep.
Only open cells allocate a sequence. Confirm accepts a cumulative **processed**
prefix, sets the server position, then reprojects the remaining inputs in
order. Blocked inputs contribute no motion. Missing coverage pauses pending
replay until Refresh or a newer confirmation; a *new* missing step is refused
without queueing. Never resend on replay. The 16-step cap is backpressure,
not permission to bypass server timing. Start a new session before wrap.

The original moveIntent takes dx/dy only; my_position exposes no processed
counter. A SenderError rolls back. The optional protocol below does not infer
acknowledgements from a frame count, cooldown deadline or position change.

## Private survey confirmations v1

Use a **fresh disposable module database**. This changes private explorer
storage, not the hosted game, and is not a migration. Existing joinRoom,
moveIntent, my_position, my_chunks and observe.ts retain their old contracts.

* On an authenticated connection, call `joinRoomV1({roomId,intent})`. The
  server assigns a fresh joinId and processed=0. Repeating the same join
  does not reset it. Do not mix movement modes on a connection.
* After join commits, use the separately compiled `observeV1` adapter. Its
  my_position_v1 view is sender-scoped (the view context has no connection).
  The adapter checks the returned connection against the SDK connection
  before binding the join. The join ID correlates inputs, not credentials.
  The reducer enforces sender, current connection and join on every move.
* Start one SurveyPredictionV1 with the verified catalog, its SHA-256 and
  initial join. Pass only verified frames, not arbitrary JSON; keep the
  existing full geometry checks before rendering. Submit TryStep's intent
  unchanged to the adapter's move method (moveIntentV1). Only the next
  cardinal u32 sequence is processed. An early, blocked or out-of-range
  destination commits the counter without advancing the position or cooldown.
  Duplicate, skipped, malformed and wrong-session inputs fail without advancing.
* Each frame contains the cumulative processed prefix and position from
  the same row. Replay the remaining suffix, never resubmit it. Dispose the
  observer and predictor on disconnect, transport/transaction failure or
  sequence exhaustion. Start a fresh join; never replay across joins.

After building with `bash network/world/build.sh "$OUT/module"`, run
`bash tools/world/prediction.sh "$OUT/module" --v1` with the same tools as
above. This exercises real reducer and view code with in-memory table handles
and a stub subscription, then feeds the compiled SDK adapter's frames to the
C# sample. The sequence now originates in the view, not the test driver.
This is not attached to a controller, 3D solver or live game. An isolated
SDK run is still needed to verify commit/notification ordering, coalescing
and reconnect with the real server.
