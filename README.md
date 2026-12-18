# Static Void

## Open the Unity source

1. In Unity Hub add this **repository root** (the folder containing Assets,
   Packages and ProjectSettings). Use **6000.3.30f1**. Do not open a package
   folder, the generated survey project or an editor cache as the engine.
2. Open [StaticVoidMVP.unity](Assets/Scenes/StaticVoidMVP.unity). Select
   **Dungeon Preview**. Enable Gizmos in Scene view and change **Seed** or
   **Room Count** in the Inspector. The original seed is 12345, size 24×24,
   room count 6. Undo or save a scene copy to keep the starting scene intact.
3. Edit [the embedded C# package](Packages/com.brooswit.staticvoid/Runtime).
   Do not edit Library/PackageCache. The baseline check **Tools → Static Void
   → Check authoring scene** reads the on-disk scene into a temporary preview
   and changes/restores its seed there. It checks the original names, fields,
   scripts, materials and project settings, so intentional scene changes can
   invalidate the baseline. For a headless import, use `-batchmode -nographics
   -quit -projectPath <checkout> -executeMethod AuthoringCheck.Run`.

**Two different worlds.** The scene above is the existing dungeon authoring
sample, not the streamed world. For the survey, edit the authoritative
[terrain](network/world/terrain.ts) and [structures](network/world/structures.ts)
on the server side; the Unity [receiver](Packages/com.brooswit.staticvoid/Runtime/StreamedWorld.cs)
consumes chunk rows, heights and placed tile IDs using the [catalog](Packages/com.brooswit.staticvoid/Samples~/WorldSurvey/Tiles.json).
See [survey instructions](network/world/README.md) to make a fresh sample
from module output. Editing a baked mesh does not update the generator.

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

## Earlier JavaScript experiments

Dependency-free JavaScript voxel world core. Run `bun test` here.

Read one MagicaVoxel model per Uint8Array with readVox. World.set takes integer XYZ coordinates and a shared array of entries. An entry contains object.model (asset key), offset in metres from tile centre, rotation in radians around Y, scale in metres per voxel on each axis and solid. Tiles span two metres. Chunks span 16 tiles on each axis.

Pass world.near(playerPositionsInMetres, chunkRadius) and a model dictionary to compile. Recompile when the active chunks change. Draw transforms take voxel boundary coordinates. The solid flag generates oriented boxes using six greedy merge orders, without a guarantee of global minimality. blocked tests an upright cylinder against the boxes.

wave.js offers a six-direction Wave Function Collapse solver with equal weights. Pass integer XYZ cells, a domain function returning bit masks in north, west, south, east, up, down order and a seeded random function. A contradiction returns null. Global reachability is the caller's responsibility.

walker builds an index over static colliders. Call move(dx,dz,seconds,jump) each frame. The upright body can climb 24 cm steps and has a 29 cm radius.
