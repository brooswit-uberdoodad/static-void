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

**One world.** Terrain, towns and dungeons are generated only by the
[world server](network/world/README.md): edit the authoritative
[terrain](network/world/terrain.ts) and [structures](network/world/structures.ts)
there. The Unity [receiver](Packages/com.brooswit.staticvoid/Runtime/StreamedWorld.cs)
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

### Author a town around a dungeon (Survey only)

Open [SurveyTown.json](Assets/Editor/SurveyTown.json) from the Unity Project
window in your text editor. This is the server's existing `Rule[]` data,
not a new runtime component. For example, change the house (rule 11) from
`"turns": 0` to `"turns": 1` and save. [Build a fresh editor preview](network/world/README.md#town-example)
to see the long house turn a quarter turn without moving its anchor. No Play
Mode, player build, database or change to StaticVoidMVP is needed.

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

## Ship outside the browser

The desktop app, with solo play, LAN hosting and joining a server, lives in
[packaging](packaging/README.md). It runs the same Unity build and world server
as the web.
