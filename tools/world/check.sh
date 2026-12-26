#!/usr/bin/env bash
# Use Unity's bundled compilers and reference assemblies only. No editor or play mode.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
data=${UNITY_DATA:?set UNITY_DATA to the installed Editor/Data directory}
out=$(mktemp -d "${TMPDIR:?choose a scratch volume}/world.XXXXXXXX")
export TMPDIR="$out" DOTNET_CLI_HOME="$out" DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_SKIP_FIRST_TIME_EXPERIENCE=1
rt=Packages/com.brooswit.staticvoid/Runtime
sample=Packages/com.brooswit.staticvoid/Samples~/WorldSurvey
bash network/world/build.sh "$out/module"
cp network/world/{structures,terrain}.test.cjs "$out/module/check/"
node "$out/module/check/terrain.test.cjs"
node "$out/module/check/structures.test.cjs"
echo 'PASS seeded Perlin, seams, bounds, rules, rotation, load order, suppression, recursion, landmarks'
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/generation.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/ground-only.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/overlap.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/spawns.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/session.test.cjs "$out/module"
# One connection per player: closed tabs, Play in this tab, late disconnects.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/reconnect.test.cjs
# Row type names must not clash with generated table and view types.
node network/world/names.test.cjs
# A game as a directory: found, listed and checked, whichever game it is.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node project/test.cjs
# The server that is built once for every game is, with a game in front, that game's own.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/any-game.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node packaging/static-void/test.cjs
# A game's own desktop app starts with what is in its folder, whichever way it was put together.
node packaging/desktop/test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node packaging/desktop/layout.test.cjs
# The editor's data and forms: a tile of that game changed, saved in a copy, opened again and checked.
NODE_PATH="$STATIC_VOID_SDK_ROOT" tools/authoring/check.sh
# Items and weapon kits, with the duplication test.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/items.test.cjs
# Draw, stow and swap times, and the gear changes everybody in the room is told.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/gearchange.test.cjs
node --experimental-default-type=module network/world/observe.test.mjs "$out/module"
# Continuous walking: the reducer and view, then the client's C# copy of
# walk.ts against the same cases. The tower test climbs a streamed tower and
# adds floor-aware cases.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/walk.test.cjs "$out/module" "$out/walk-cases.txt"
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/tower.test.cjs --cases "$out/tower-cases.txt"
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/jump.test.cjs "$out/module" "$out/jump-cases.txt"
# Climbing tagged faces: the catalog's climb sides and the climb itself.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/climb.test.cjs "$out/climb-cases.txt"
# Ledge catch and hang: the held pull, the peek, duck drops, ladder tops.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/ledge.test.cjs "$out/ledge-cases.txt"
# Off an edge: down a cube on foot, a stop at anything deeper, ducking over it into a hang or a fall, seams, stairs, NPCs and the reducers.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/stepdown.test.cjs "$out/stepdown-cases.txt"
# In the air over open land that rises beside something built: they come down on it, and never go under it.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/rising-ground.test.cjs "$out/rising-cases.txt"
# Open land that goes up beneath something that hangs over it: nobody's head goes in, on foot or in the air.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/low-overhang.test.cjs "$out/low-cases.txt"
# Leaping off a climb or a hang
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/holdleap.test.cjs "$out/holdleap-cases.txt"
# Crouching, which is for the ground alone: the air the same with the key held, off edges and roofs, hangs, heads, players and NPCs.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/crouch.test.cjs "$out/crouch-cases.txt"
# Crouching on the move: a slide along the ground until it rests or is let go.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/skid.test.cjs "$out/skid-cases.txt"
# Hanging as a way to get about: from ledge to ledge down a wall, along one and round its corners, the four jumps off it, and never back on the one let go.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/chain.test.cjs "$out/chain-cases.txt"
# Ledges that stick out of a wall, and beams overhead: caught, gone along, round corners and over crossings, and nothing through either.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/overhead.test.cjs "$out/overhead-cases.txt"
# Characters are solid to each other: the rule on its own, then players and NPCs meeting, joining, being thrown and saved
# on one spot, and a town's people at a crowded doorway: past each other, round by another door, or on to other work.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/bodies.test.cjs "$out/body-cases.txt"
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/solid.test.cjs
# Falls that hurt and coming down on somebody: players and NPCs, once a landing, and no more than that.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/landing.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-doorway.test.cjs
# What a town is out of comes home before another block is laid.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-load.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-rest.test.cjs
# Ground too steep to stand on: nobody gets up it, whoever is on it slides down, routes and joins keep off it.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/slope.test.cjs "$out/slope-cases.txt"
# Sprinting: its speed, no attacks in it or in the recovery after it, for players and NPCs alike.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/sprint.test.cjs "$out/sprint-cases.txt"
# Sprints that build up speed: by whose skills, what a turn costs, what ends them, and nobody through anything at the most there may be.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/rush.test.cjs "$out/rush-cases.txt"
# Wallrunning: its time, its half gravity and damped fall, what is a wall, the time back on the ground, and the leap off a wall, for players and NPCs alike.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/wallrun.test.cjs "$out/wallrun-cases.txt"
# Feathering: half gravity in the air with jump held, a quarter up a wall with both, two budgets, for players and NPCs alike.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/feather.test.cjs "$out/feather-cases.txt"
# Ways that take a skill: each found by walk.ts itself, walked by a town's people, and weighed against the gate in a raid.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/leaps.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/ways-ground.test.cjs
# And by the hands: along ledges, round corners, under beams, down from one to the next, and every jump off them.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/handholds.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-leaps.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-raid-ways.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-raid-many.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/foundation-order.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-lift.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-layers.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-next-supplies.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-work-balance.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-handoff.test.cjs
# Whose bed is whose, and what is in each building: gone with the person, and with the town.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-beds.test.cjs
# A home somebody bought is theirs alone: no beds of the town's in it, through a leave, a new build and a town cleared.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-owners.test.cjs
# However many beds a town has, it raises nobody there is no job for, and a saved one keeps all it has.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-people-jobs.test.cjs
# What a town has lies in its buildings: counted, spent and saved once, those in ruins and an older world's too.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-stores.test.cjs
# Loads go into the buildings people can walk to: whole, no more than fits, a storehouse first.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-haul.test.cjs
# A new town has no more people than beds, and those few build a house for more.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-housed.test.cjs fresh
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-housed.test.cjs last
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-housed.test.cjs bare
# Everybody a town starts with is there, on a slope too.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-arrive.test.cjs
# What a town keeps by and may sell, building by building, deals with it, and an older world that gets fiber and cloth.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/goods.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-ledger.test.cjs
# What gear costs, who sells it, who becomes master, and the people who mind a town's trade: about their rounds, in danger, and at an outpost.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/traders.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-traders.test.cjs
# Beds for its workers, its defenders, its fence and custodian and a whole raid come before one for each shopkeeper.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-shops-last.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-raid-beds.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-no-raid.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-first-raid.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-no-ground.test.cjs
# Who is kept without a job for an outpost that is still going up: until it stands, or is called off, and never before the town's own hands.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-held.test.cjs
# Gathering by hand: what a stroke is for, by the rule alone and in a room where what a client works out is what loses a unit; then trade prices.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/aim.test.cjs "$out/aim-cases.txt"
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/gather.test.cjs "$out/gather-cases.txt"
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/market.test.cjs
# From one job to another: with the very piece there is and never without, sold or worn but not both, rests over a restart, and guards at outposts, fences and escorts.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-steps.test.cjs
# What they have on counts: only what they lack is put by, the set is whole or nobody goes, and no piece is lost or there twice.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-worn.test.cjs
# What a job costs in gold is the pay of who takes it: from the stores to their own backpack to the coin, once, and theirs until they fall.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-pay.test.cjs
# Gear of their own that they don't wear goes to the town's fence, for what anybody gets for it.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-sells.test.cjs
# And what they don't sell to their own home: by their own bed, theirs alone, brought along, and on the floor there once they are gone.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-keeps.test.cjs
# Masters: one of a trade in a building, chosen, walked to and replaced; and a worker who takes over a shop.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-masters.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-masters-turns.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-riding-masters.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-posts.test.cjs
# What they find that is better than the town’s own set they keep, and the town keeps its set.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-better.test.cjs
# What a town makes: from not one piece of gear, with no cloth and no gems, to guards, soldiers and an escort; and a few of its shops’ hundreds of wares.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-makers.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-wares.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-staples.test.cjs
# Two shops from nothing: what their wares take is fetched, made, bought and used, and one that was lost comes back from the fence.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-retail.test.cjs
# What goes wrong while they make it: whoever is at it dies, a new version, a place taken, the building in ruins, and a town that can't pay.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-bench.test.cjs
# Short of coats and of cloth: while somebody waits for a coat, no more is woven than the town keeps by.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-sew.test.cjs
# Where a new piece goes: first to a building with none of it and a place free. An outpost gets its people, and the town still arms its own.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-outposts-gear.test.cjs
# Trading with a town: what is on offer and what comes of it, then in real towns, resources and gear, and nothing changed by what is refused.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/stalls.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/trading.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/arrow.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/shooting.test.cjs
# Scattering: several from one press, in the same pattern every time, alike for players and NPCs; bows as they were.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/scatter.test.cjs
# Loading: a press loads, it stays loaded, the next one shoots; slower and no sprint meanwhile, what stops it, bows as they were.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/loading.test.cjs "$out/loading-cases.txt"
# What changes how somebody moves (rooted, quick, springy and the rest): what becomes of each tick under it.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/ways.test.cjs "$out/ways-cases.txt"
# Weapons only from kits: a legacy loadout resume fights with nothing.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/kits.test.cjs
# Hit reactions, Impact and the Bash control: the table on its own, then the server.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/impact.test.cjs "$out/fall-cases.txt"
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/reactions.test.cjs
# Being thrown, and what is in the way: walls, people, crowds, then what a town built.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/knockback.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-knockback.test.cjs
# Front-arc melee: its geometry on its own, then swings and their crescents on the server.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/sweep.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/swings.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/crescent.test.cjs
# The shared projectile lifecycle on its own, then arrows and crescents in one room.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/projectile.test.cjs
# Melee blocking: front strikes into a raised shield, guard breaks on a reaction.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/block.test.cjs
# Telegraphed melee: one press, per-weapon timing, buffering, held repeats, cancels, sides, the creature's tell.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/windup.test.cjs
# Two weapons take turns, each by its own timing and reach; bare hands punch: players and NPCs alike, as both of two clients see it.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/fists.test.cjs
# A kick is every character's: force before harm, further by the kick skill, whom it meets, a free off hand.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/kick.test.cjs
# Every blow told once, with the hand, foot or shield it was, and what came of it; players and NPCs alike.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/blows.test.cjs
# Players and NPCs as characters: the same intents walk, swing, shoot and hurt alike, a faction works on either.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/character.test.cjs
# The room's creature as a character: hit, knocked back and countering through the same code.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/creature.test.cjs
# Its body: walks, is in the way, falls, is landed on and thrown as anybody; a room saved without one.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/creature-body.test.cjs
# Rival camps: the two fight each other, a killing blow turns one on the killer, waves stop at the cap.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/camps.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/aggro-los.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-los.test.cjs
# NPC gear: real items, dropped once at death, one winner, a scavenger's real upgrade and none for equal gear.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/gear.test.cjs
# The playtest room: joined and never reset, apart from the other rooms' players, gear and places, gone without a trace.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/playtest.test.cjs
# A new seed list published over rooms in use: they keep their ground, places and items.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/upgrade.test.cjs
# Coast to summit: one sea, seams, the distant land's budget, an ocean-to-snow walk through real chunk loading.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/coast.test.cjs --cases "$out/far-cases.txt"
# Buildings from far away: towers and towns as boxes, on their chunks' ground, as they stand and no more often than they should.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/silhouette.test.cjs --cases "$out/built-cases.txt"
# Town structures: seeded buildings and walls round locked routes, walked upstairs and up ladders by real people.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/seeking.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/mason.test.cjs
# Ledges and beams as data: what a catalog may say of one, what each fills turned any way, and buildings with both, gone round and through in the hands.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/shapes.test.cjs "$out/shape-cases.txt"
# Usable items, and the blocks that some of them raise, each by a player and a townsperson.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/usables.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/conjured.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/likeness.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/called.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/turned.test.cjs
# Autonomous towns: 17 minutes unattended with exact books, one paid block a stroke, a breach and its mending, trees and stumps.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns.test.cjs --cases "$out/town-cases.txt"
# What holds a town's blocks up: the rule on its own, then blocks that come down with what they leant on, what workers put back, saved towns.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/support.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/overburden.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-overburden.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-collapse.test.cjs
# What towns make of a player: who a deed is put down to, once, scores that fade, where they come in, saved grudges.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-reputation.test.cjs
# Outposts: the land, blocks, doors and roads of many, then a room whose towns build, staff and mend them, and what they save on the way.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/country.test.cjs --cases "$out/outpost-cases.txt"
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-outposts.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/streets.test.cjs
# The same on ground that isn't level: floors, footing, stairs and roads on made-up land, on hilly worlds, then in a room.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/grades.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/uneven.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-uneven.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-natural.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-natural-steps.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-natural-wall.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-compact.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-natural-room.test.cjs
# Places to work at inside, one each, and what people do who have no job: about the town, and to a guard from a foe.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-stations.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-idle.test.cjs
# A town's soldiers: real gear, a better weapon taken and the old one left, all of it dropped once.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-gear.test.cjs
# Publishing over a running room: its towns go on, and no table it already has changes.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-upgrade.test.cjs
# A town that would lie in the sea goes to dry land where a pack says so, and nothing else moves.
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-ashore.test.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/schema.test.cjs
"$data/MonoBleedingEdge/bin/mono" "$data/MonoBleedingEdge/lib/mono/4.5/mcs.exe" -nologo -out:"$out/WalkParity.exe" \
  tools/world/WalkParity.cs "$rt/StaticVoidWalk.cs" "$rt/StaticVoidBodies.cs"
"$data/MonoBleedingEdge/bin/mono" "$out/WalkParity.exe" "$out/walk-cases.txt" "$out/tower-cases.txt" "$out/jump-cases.txt" "$out/climb-cases.txt" "$out/ledge-cases.txt" "$out/sprint-cases.txt" "$out/body-cases.txt" "$out/slope-cases.txt" "$out/wallrun-cases.txt" "$out/rush-cases.txt" "$out/feather-cases.txt" "$out/stepdown-cases.txt" "$out/holdleap-cases.txt" "$out/crouch-cases.txt" "$out/chain-cases.txt" "$out/overhead-cases.txt" "$out/skid-cases.txt" "$out/loading-cases.txt" "$out/ways-cases.txt" "$out/rising-cases.txt" "$out/low-cases.txt"
# Performance telemetry: off, its rules, cleaning and limits, the engine's side of them, and the editor's timings on a real game.
node telemetry/check.cjs
NODE_PATH="$STATIC_VOID_SDK_ROOT" node telemetry/editor.cjs --rounds 2 --trust-rules project/examples/pocket-yard
NODE_PATH="$STATIC_VOID_SDK_ROOT" node telemetry/editing.test.cjs
# What a stroke of gathering is for: the client's pick is the server's, on the rule's own cases and on strokes in a real room.
"$data/MonoBleedingEdge/bin/mono" "$data/MonoBleedingEdge/lib/mono/4.5/mcs.exe" -nologo -out:"$out/AimCheck.exe" \
  tools/world/AimCheck.cs "$rt/StaticVoidAim.cs" "$rt/StaticVoidWalk.cs"
"$data/MonoBleedingEdge/bin/mono" "$out/AimCheck.exe" "$out/aim-cases.txt" "$out/gather-cases.txt"
# Rigged characters: what each body part and hand socket shows for what is worn and held.
"$data/MonoBleedingEdge/bin/mono" "$data/MonoBleedingEdge/lib/mono/4.5/mcs.exe" -nologo -out:"$out/CharacterLookCheck.exe" \
  tools/world/CharacterLookCheck.cs "$rt/CharacterLook.cs"
"$data/MonoBleedingEdge/bin/mono" "$out/CharacterLookCheck.exe"
# Holding the melee button: tap once, held repeats, letting go, pointer recapture.
"$data/MonoBleedingEdge/bin/mono" "$data/MonoBleedingEdge/lib/mono/4.5/mcs.exe" -nologo -out:"$out/MeleeHoldCheck.exe" \
  tools/world/MeleeHoldCheck.cs "$rt/StaticVoidMeleeHold.cs"
"$data/MonoBleedingEdge/bin/mono" "$out/MeleeHoldCheck.exe"
# Hands on the wall of a wallrun and on a ledge: where they are put, that they stay there, and the arms and body to them.
"$data/MonoBleedingEdge/bin/mono" "$data/MonoBleedingEdge/lib/mono/4.5/mcs.exe" -nologo -out:"$out/HandPoseCheck.exe" \
  tools/world/HandPoseCheck.cs "$rt/StaticVoidHands.cs" "$rt/StaticVoidGrasp.cs" "$rt/StaticVoidWalk.cs" "$rt/StaticVoidSessionContracts.cs"
"$data/MonoBleedingEdge/bin/mono" "$out/HandPoseCheck.exe"
"$data/MonoBleedingEdge/bin/mono" "$out/HandPoseCheck.exe" --contact-frame > "$out/natural-ledge.txt"
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/natural-ledge.test.cjs "$out/natural-ledge.txt"
# Ledges and beams of the catalog: the client fills what the server does, and draws just that.
"$data/MonoBleedingEdge/bin/mono" "$data/MonoBleedingEdge/lib/mono/4.5/mcs.exe" -nologo -out:"$out/TileShapesCheck.exe" \
  tools/world/TileShapesCheck.cs "$rt/TileShapes.cs" "$rt/StaticVoidWalk.cs"
"$data/MonoBleedingEdge/bin/mono" "$out/TileShapesCheck.exe" "$out/shape-cases.txt"
# Shots: where an arrow from the server is drawn, and when it counts as a release.
"$data/MonoBleedingEdge/bin/mono" "$data/MonoBleedingEdge/lib/mono/4.5/mcs.exe" -nologo -out:"$out/ShotFlightCheck.exe" \
  tools/world/ShotFlightCheck.cs "$rt/ShotFlight.cs"
"$data/MonoBleedingEdge/bin/mono" "$out/ShotFlightCheck.exe"
# Melee as heard: one sound per swing let go and per confirmed impact, whoever swings, and nothing replayed.
"$data/MonoBleedingEdge/bin/mono" "$data/MonoBleedingEdge/lib/mono/4.5/mcs.exe" -nologo -out:"$out/CombatEventsCheck.exe" \
  tools/world/CombatEventsCheck.cs "$rt/CombatEvents.cs" "$rt/StaticVoidSessionContracts.cs"
"$data/MonoBleedingEdge/bin/mono" "$out/CombatEventsCheck.exe"
# Gear as heard: one sound for each confirmed change, whoever's, and nothing replayed.
"$data/MonoBleedingEdge/bin/mono" "$data/MonoBleedingEdge/lib/mono/4.5/mcs.exe" -nologo -out:"$out/GearEventsCheck.exe" \
  tools/world/GearEventsCheck.cs "$rt/GearEvents.cs" "$rt/CombatEvents.cs" "$rt/StaticVoidSessionContracts.cs"
"$data/MonoBleedingEdge/bin/mono" "$out/GearEventsCheck.exe"
# Blows as told: one cue for each melee attack let go, with the hand, foot or shield it was made with, struck or missed, and nothing replayed.
"$data/MonoBleedingEdge/bin/mono" "$data/MonoBleedingEdge/lib/mono/4.5/mcs.exe" -nologo -out:"$out/BlowEventsCheck.exe" \
  tools/world/BlowEventsCheck.cs "$rt/CombatEvents.cs" "$rt/StaticVoidSessionContracts.cs"
"$data/MonoBleedingEdge/bin/mono" "$out/BlowEventsCheck.exe"
# Moving as heard: feet by the distance covered, takeoffs, landings, ledges and climbs, the same told as a player, this one or an NPC.
"$data/MonoBleedingEdge/bin/mono" "$data/MonoBleedingEdge/lib/mono/4.5/mcs.exe" -nologo -out:"$out/MovementEventsCheck.exe" \
  tools/world/MovementEventsCheck.cs "$rt/MovementEvents.cs" "$rt/CombatEvents.cs" "$rt/StaticVoidBodies.cs" "$rt/StaticVoidWalk.cs" \
  "$rt/StaticVoidSessionContracts.cs"
"$data/MonoBleedingEdge/bin/mono" "$out/MovementEventsCheck.exe" "$out/fall-cases.txt"
# Quick slots: charges and countdowns told from the server's own deadline, over reloads and wrong clocks, and the words shown.
"$data/MonoBleedingEdge/bin/mono" "$data/MonoBleedingEdge/lib/mono/4.5/mcs.exe" -nologo -out:"$out/QuickSlotsCheck.exe" \
  tools/world/QuickSlotsCheck.cs "$rt/QuickSlots.cs"
"$data/MonoBleedingEdge/bin/mono" "$out/QuickSlotsCheck.exe"
# What is on a player: bad first, over on time by the server's clock, and only their own.
"$data/MonoBleedingEdge/bin/mono" "$data/MonoBleedingEdge/lib/mono/4.5/mcs.exe" -nologo -out:"$out/ConditionsCheck.exe" \
  tools/world/ConditionsCheck.cs "$rt/Conditions.cs" "$rt/QuickSlots.cs" "$rt/StaticVoidSessionContracts.cs"
"$data/MonoBleedingEdge/bin/mono" "$out/ConditionsCheck.exe"
# The areas items make as they are drawn: outlines where the server stops reaching, on whichever floor they are.
"$data/MonoBleedingEdge/bin/mono" "$data/MonoBleedingEdge/lib/mono/4.5/mcs.exe" -nologo -langversion:7.2 -out:"$out/FieldShapeCheck.exe" \
  tools/world/FieldShapeCheck.cs "$rt/FieldShape.cs" "$rt/StaticVoidSessionContracts.cs" "$rt/StaticVoidWalk.cs"
"$data/MonoBleedingEdge/bin/mono" "$out/FieldShapeCheck.exe"
# Items as heard: one sound per use begun, made, broken off or set off, whoever uses it, and nothing replayed.
"$data/MonoBleedingEdge/bin/mono" "$data/MonoBleedingEdge/lib/mono/4.5/mcs.exe" -nologo -out:"$out/UseEventsCheck.exe" \
  tools/world/UseEventsCheck.cs "$rt/UseEvents.cs" "$rt/QuickSlots.cs" "$rt/CombatEvents.cs" "$rt/StaticVoidSessionContracts.cs"
"$data/MonoBleedingEdge/bin/mono" "$out/UseEventsCheck.exe"
# The room session itself: what a use asks the page, and which frames of usable items it takes, over room changes and lost connections.
bash tools/world/session.sh
# The off hand while an item is used: up, the moment of use, and back.
"$data/MonoBleedingEdge/bin/mono" "$data/MonoBleedingEdge/lib/mono/4.5/mcs.exe" -nologo -out:"$out/UseMotionCheck.exe" \
  tools/world/UseMotionCheck.cs "$rt/UseMotion.cs"
"$data/MonoBleedingEdge/bin/mono" "$out/UseMotionCheck.exe"
# Distant land as drawn: no cracks between tiles, no jumps when the view moves, the chunks' hole and riser.
"$data/MonoBleedingEdge/bin/mono" "$data/MonoBleedingEdge/lib/mono/4.5/mcs.exe" -nologo -out:"$out/FarMeshCheck.exe" \
  tools/world/FarMeshCheck.cs "$rt/FarMesh.cs"
"$data/MonoBleedingEdge/bin/mono" "$out/FarMeshCheck.exe" "$out/far-cases.txt"
# Distant buildings as drawn: every face of the server's boxes outward, and those over loaded chunks left out.
"$data/MonoBleedingEdge/bin/mono" "$data/MonoBleedingEdge/lib/mono/4.5/mcs.exe" -nologo -out:"$out/FarBuiltCheck.exe" \
  tools/world/FarBuiltCheck.cs "$rt/FarBuilt.cs" "$rt/FarMesh.cs"
"$data/MonoBleedingEdge/bin/mono" "$out/FarBuiltCheck.exe" "$out/built-cases.txt"
# Towns as the client builds them: every cell's blocks as the server has them, a breach included.
"$data/MonoBleedingEdge/bin/mono" "$data/MonoBleedingEdge/lib/mono/4.5/mcs.exe" -nologo -out:"$out/TownBlocksCheck.exe" \
  tools/world/TownBlocksCheck.cs "$rt/TownBlocks.cs" "$rt/GroundCut.cs" "$rt/StaticVoidWalk.cs" "$rt/StaticVoidSessionContracts.cs"
"$data/MonoBleedingEdge/bin/mono" "$out/TownBlocksCheck.exe" "$out/town-cases.txt" "$out/outpost-cases.txt"
# Below-grade cellars: terrain remains excavated before a floor is laid or after it is broken.
"$data/MonoBleedingEdge/bin/mono" "$data/MonoBleedingEdge/lib/mono/4.5/mcs.exe" -nologo -out:"$out/CellarCutCheck.exe" \
  tools/world/CellarCutCheck.cs "$rt/TownBlocks.cs" "$rt/GroundCut.cs" "$rt/StaticVoidWalk.cs" "$rt/StaticVoidSessionContracts.cs"
"$data/MonoBleedingEdge/bin/mono" "$out/CellarCutCheck.exe"
# The ground under floors as drawn: left out there and nowhere else, and closed beside them where it isn't level.
"$data/MonoBleedingEdge/bin/mono" "$data/MonoBleedingEdge/lib/mono/4.5/mcs.exe" -nologo -out:"$out/GroundCutCheck.exe" \
  tools/world/GroundCutCheck.cs "$rt/GroundCut.cs"
"$data/MonoBleedingEdge/bin/mono" "$out/GroundCutCheck.exe"
bash tools/world/prepare-demo.sh "$out/Survey" "$out/module/Frame.json"
refs=("-r:$data/NetStandard/ref/2.1.0/netstandard.dll")
for reference in "$data"/PlaybackEngines/WebGLSupport/Managed/UnityEngine.{CoreModule,PhysicsModule,AudioModule,JSONSerializeModule,InputLegacyModule,IMGUIModule}.dll; do
  refs+=("-r:$reference")
done
compile() {
  "$data/NetCoreRuntime/dotnet" "$data/DotNetSdkRoslyn/csc.dll" -noconfig -nologo -nostdlib -langversion:9.0 \
    -target:library -deterministic -nowarn:0618,0649 "${refs[@]}" "$@"
}
dll="$out/Brooswit.StaticVoid.Runtime.dll"
compile -out:"$dll" "$rt"/*.cs
compile -out:"$out/Survey.dll" -r:"$dll" "$sample"/*.cs tools/world/demo/SurveyEntry.cs
echo 'PASS package + separate survey consumer C# compile'
printf 'Offline build and demo: %s\n' "$out"
