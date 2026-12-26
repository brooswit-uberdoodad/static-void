# Static Void

## Open the Unity source

1. In Unity Hub add this **repository root** (the folder containing Assets,
   Packages and ProjectSettings). Use **6000.3.30f1**. Do not open a package
   folder, the generated survey project or an editor cache as the engine.
2. Open [StaticVoidMVP.unity](Assets/Scenes/StaticVoidMVP.unity). It holds
   only the first-person viewer and a light: the world itself is streamed by
   the server at play time.
3. Edit [the embedded C# package](Packages/com.brooswit.staticvoid/Runtime).
   Do not edit Library/PackageCache. The baseline check **Tools → Static Void
   → Check authoring scene** reads the on-disk scene into a temporary preview
   and changes/restores the viewer's move speed there. It checks the original
   names, fields, scripts, materials and project settings, so intentional scene
   changes can invalidate the baseline. For a headless import, use `-batchmode
   -nographics -quit -projectPath <checkout> -executeMethod AuthoringCheck.Run`.

**One world.** Terrain, structures and buildings are generated only by the
[world server](network/world/README.md) from a game's world pack and a seed:
seeded [terrain](network/world/terrain.ts), [structure placement](network/world/structures.ts)
and a reusable seeded [wave function collapse](network/world/wfc.ts)
[building generator](network/world/building.ts). A game supplies data, not a
second generator: see [World packs](network/world/README.md#world-packs-seeds-structures-and-wfc-buildings)
and the engine's [sample pack](Packages/com.brooswit.staticvoid/Samples~/WorldSurvey/World.json). A pack can
ask for [sea, mountains and a far view](network/world/README.md#coast-to-summit-sea-mountains-and-distant-land). The Unity [receiver](Packages/com.brooswit.staticvoid/Runtime/StreamedWorld.cs)
consumes chunk rows, heights and placed tile IDs using the [catalog](Packages/com.brooswit.staticvoid/Samples~/WorldSurvey/Tiles.json).
A game starts a session with `StaticVoidSessionMenu.Install(tiles, facing, ...)`,
passing the same Tiles.json the server was built with; the session streams the
window around the player into a StreamedWorld and stands players and the
creature on its ground. See [survey instructions](network/world/README.md) to
make a fresh sample from module output. Editing a baked mesh does not update
the generator.

**Build a game for the web.** `tools/build-web.sh RULES_TS UNITY_PROJECT OUT`
builds the world module with the game's rules (`OUT/world/dist/bundle.js`),
then the game's enabled scenes as WebGL through
`StaticVoid.Editor.StaticVoidBuild.WebGL`, and assembles the site with its
network client into `OUT/web`. It needs the same toolchain variables as the
world checks, plus `UNITY` set to the editor executable.

**Playtester goals.** A game can ship a versioned list of goals for a
milestone as data (`Resources/PlaytestGoals.json`) and add `PlaytestGoals` to
its scene. The panel is opt-in (press G or the Goals button, then Start
tracking). Goals of kind `event` are ticked only by events the engine or game
raises for things that really happened; goals of kind `observation` are the
tester's own explicit answer, with an optional note. `PlaytestGoals.Install`
takes several lists too, which the tester then picks from. Progress is kept on that
device for that build and list, and the tester copies or downloads a report
with the build, milestone, seeds seen and each goal's result and evidence.
Nothing is sent anywhere and no player identity is recorded. The runner never
changes between milestones: a new milestone ships a new list with a new
`version`. The engine raises `world.chunkCrossed`, `world.regionReached`,
`world.regionEntered`, `world.seedChanged`, `world.biomeReached`,
`world.viewDrawn`, `room.shared` and
`world.storeyReached` (a tower floor under this player's feet, from the
server's motion rows) from the windows, snapshots and motion the server sends;
games raise their own with
`PlaytestEvents.Raise`. A sample list is in
[Samples~/WorldSurvey/PlaytestGoals.json](Packages/com.brooswit.staticvoid/Samples~/WorldSurvey/PlaytestGoals.json),
and the runner is [PlaytestRun.cs](Packages/com.brooswit.staticvoid/Runtime/PlaytestRun.cs).

**Performance telemetry.** Off by default. Whoever runs a game or the editor
can turn on numbers about frames, streaming, joins, server ticks and loading,
kept by a small collector on the same computer. See [telemetry](telemetry/README.md).

**Rigged voxel characters.** A game can draw other players, its creature and
the local player's first-person arms as rigged voxel characters instead of
capsules: `StaticVoidCharacters.Install(characterSetJson, material)` before a
session starts, with a material whose shader draws vertex colours (the
package's `Static Void/Vertex Color`, or the game's own). The character set is
data ([CharacterLook.cs](Packages/com.brooswit.staticvoid/Runtime/CharacterLook.cs)
describes it): small voxel models, skeletons whose bones carry replaceable
body-part meshes and named sockets, keyframe clips for idle, walk, run,
attack, hurt, death, jump and crouch, how each item looks (which parts it
replaces, which socket it is held or holstered in), and which rig the kinds
`player`, `creature` and `viewmodel` use. Clients get item ids only and show
what the set has art for. Wearing or holding something swaps meshes on the
existing parts and sockets; the skeleton and the playing clip never restart,
so a pair of boots replaces both feet and taking them off restores them.
With items, a character wears what sits in its armour slots and holds its
active weapon kit, drawn or on its back, the way the server attacks with it:
the drawn kit first, else the equipment string's weapon. The first-person arms
follow the same items. Each
rig declares the parts and sockets it supports, so one item works on players
and NPCs alike. An attack plays only on a swing the server confirmed: a
creature lost health and exactly one player's request advanced in the same
snapshot. A request the server refused during recovery plays nothing, and so,
for now, does a miss, until the server sends a swing of its own.
NPCs that a world pack's spawn lists place in structures are drawn with a rig
too when the set has a kind for them: `npc:` and the spawn list's creature name
(`npc:trader`) for that creature's own look, else `npc` for every NPC. The
kind's rig, worn items and held items are that NPC's look; it plays hurt and
the reactions the server rolls for it, and faces the viewer while it stands
still. An NPC that walks (a [rival camp's](network/world/README.md#rival-camps))
is drawn between its reported positions as players are, faces where the server
says and plays its swings and shots. What NPCs do stays on the server, where
players and NPCs are [the same characters](network/world/README.md#characters).
A set with neither kind, or a game that never calls Install, keeps the plain
block tinted by stance.
`tools/world/CharacterLookCheck.cs` checks these rules.

## Develop against a local package

For a **disposable** Unity consumer next to this checkout, omit the consumer's
embedded copy from the outset. With sibling folders named `Game` and `Engine`,
include this dependency in `Game/Packages/manifest.json` alongside its own modules:

```json
"com.brooswit.staticvoid": "file:../../Engine/Packages/com.brooswit.staticvoid"
```

The path is relative to the consumer's Packages folder. Verify the consumer's
package lock says `local` and resolves to the intended source; the engine's own
lock says `embedded`. Refresh or reopen the consumer after an engine edit.
Keep scene and script meta files with their sources. This is for authoring;
do not replace pinned build inputs or commit machine paths in a shipping game.

## Open a game's directory

A game is a directory with a `static-void.json` that names its tiles, world and
rules. [`project`](project/README.md) finds a game's files in whatever directory
it is given, lists what data it has and who makes it, and, once you trust its
rules, checks it with the server's own code, with no build. The game and the
server's build don't open directories this way yet, and there is no editor yet.

## Ship outside the browser

The desktop app, with solo play, LAN hosting and joining a server, lives in
[packaging](packaging/README.md). It runs the same Unity build and world server
as the web.
