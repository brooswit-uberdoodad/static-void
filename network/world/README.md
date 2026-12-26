# World server and Unity sample

This is the engine's world server: a **disposable SpacetimeDB 2.8.3 game module**. Use no existing
database, profiles or saves. There is one module for local and networked roles,
not two algorithms. This sample does not install a sidecar or change a launcher.

## Players, creatures and game rules

The world server also keeps each room's players and an optional creature.
`rules.ts` holds the game's rules; the default has no creature and no combat,
so players only explore. A game supplies its own `rules.ts` with the same
exports (build with `STATIC_VOID_RULES=/absolute/path/rules.ts`); it may leave
out the optional `encounterRequest` and `nextEntity`. Its cells
are world cells `{x,z}`, and `Ground.walkable(x,z)` answers collision from the
chunks loaded around the room's players.

`STATIC_VOID_ANY_GAME=1 network/world/build.sh OUT` builds the server once for
every game instead. `any-game.cjs` makes a text of a game's rules, world and
tiles; in front of that build's `dist/bundle.js` it is the module that the game's
own build would be, tables and client included. That takes typescript alone, so
a game can be loaded on a computer that can't build a server. The rules have to
be one file for it, and are not type checked there, so the module refuses to
load, by name, rules that lack what the server calls. SpacetimeDB is what runs
them. `any-game-check.mjs` plays two games on such a build, each in a server of
its own and by its own rules, and has two with rules that can't run refused
(`.github/workflows/any-game.yml` runs it on GitHub's machines).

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
  same room keeps that state but starts at the origin, unless towns keep
  scores (Reputation, below), where it goes back to that cell too. A new host
  clears the room's saved places.
* One connection plays a player at a time. A second connection of the same
  player (another tab, or a reopened one) joining while the first is bound
  is refused with `Already active` only while the first still looks live: a
  connection in a room calls `heartbeat` every 30 s (the browser adapter does),
  and one silent for 90 s, or one from before heartbeats, is let go as if it
  had disconnected, so the player resumes with their place and state. While
  it is live, `playHere(roomId)` ("Play in this tab") lets this connection
  take the player over and resume where they stand; nobody else's rows
  change. The replaced connection's `heartbeat` answers `Replaced`, its inputs
  are refused, and its late disconnect leaves the new connection alone, as
  any disconnect from a connection that is no longer bound does. Host still
  needs a room with no other player in it. `reconnect.test.cjs` covers a
  reopened tab, a silent tab, a late disconnect and Play in this tab.
* `actionIntent(sequence, choice)`: choice 0 is the primary action, with an
  optional recovery time. `primaryAction` gets the same `Ground` as the
  creature, so a game can stop shots at walls and buildings. Other choices pick a loadout, then equipment, or ask
  the game for `recover` (a downed player stands up near the start), `next`
  (replace a defeated creature) or `world` (the room moves to the pack's next seed).
* `shootIntent(sequence, ax, ay, az)` releases a shot (an arrow) along an
  integer aim from the shooter's eye (1.5 cells over their feet, half that
  crouched, and up with them in a jump), when the game's optional
  `projectile(player)` hook returns `{speed, range, pierce?, gravity?, damage?,
  cooldownMicros?, impact?, kind?, mends?, burst?, leaves?, wards?, veils?, reveals?, scatter?}` for what they hold. It shares the action
  sequence with `actionIntent`. The server flies the shot on a room clock
  (`arrow.ts`): it hits targets in travel order, up to `pierce + 1` different
  ones (0 by default), and stops at the first solid ground, wall or tower
  cube, or at its range. A player or NPC is as tall a target as its pose
  (1.8 cells, 0.9 crouched), so a crouch lets a high shot pass over; the
  creature is always 1.8. A hit wounds the creature exactly as a primary
  action does. A shot in a wall or the ground stays visible for 3 s; others
  go after 0.3 s. View `projectiles_in_my_room` sends launch point, velocity,
  gravity, the flight time at which it stopped (0 while flying) and `until`,
  the longest it can fly (0 for an arrow; a melee crescent's reach or the
  wall it will meet), so a client draws it without per-tick rows and never
  past its stop. `NODE_PATH="$STATIC_VOID_SDK_ROOT" node
  network/world/arrow.test.cjs` tests the flight, and `shooting.test.cjs` runs
  the reducers with `fixtures/archery-rules.ts`.
* Every server projectile, an arrow or a melee crescent, runs one lifecycle
  (`projectile.ts`): a launch descriptor, then each tick of the room's shot
  clock advances it, takes what it meets in order, and stops it or lets it
  expire, while its rows replicate and are cleared away. What is shared
  lives in one place: `launchShot` writes the projectile row clients draw and
  the server's flight row and starts the room's clock; `advance` meets each
  target at most once per shot, asks the game about each contact in order,
  stops the shot on its `pierce + 1`th counted contact at that moment
  (a contact the game passes through, such as a friendly NPC for a
  crescent, counts for nothing and is never asked about again), and
  otherwise takes the kind's own stop, counting nothing past it, and a shot
  is spent at its end even if its shape never says so; `expired` says when a stopped shot
  goes (3 s stuck, 0.3 s otherwise), and `forgetShot` clears every row of
  it. A kind is an entry in `shotKinds` (`index.ts`) with three parts:
  its shape strategy, which says what the shot meets between where the last
  tick left it and now, in the order it meets them, and where it stops by
  itself (the arrow's straight or falling path through `arrow.ts` `fly`,
  stuck in geometry; the crescent's expanding arc front through `sweep.ts`
  `crescentLeg`, ending at its reach or a wall); its contact handling, which
  applies the game's damage, reactions, blocking and attribution and says
  whether the contact counts; and any row of its own (the crescent row, and
  what a shot that mends gives back, the ward it lays and whom it veils, or
  what one that bursts, leaves something or reveals does where it stops),
  cleared with the shot. To add a kind: call `launchShot` with its
  descriptor (and insert its own row with the id it returns), then add a
  `ShotKind` whose `turn` claims its shots and returns `shape`, `resolve`
  and, if it reports anything when it stops, `stopped`, plus `forget` for
  its own row. The first kind whose `turn` claims a shot flies it, and the
  arrow claims the rest, so put a new kind before it. It needs no new table
  for flight, Pierce or cleanup, and no change to what clients receive.
  `projectile.test.cjs` checks the lifecycle on its own, then an arrow and
  a crescent flying side by side in one room.
* While a live creature has a live player, a scheduled turn runs every
  `turnMicros`: one counter against the last player who hit it, or one
  cardinal step from `entityStep`, walked as anybody walks. A creature in a hit
  reaction, or in the air, skips its turns.
* Hit reactions (`impact.ts`). Every hit that leaves its target alive (a swing,
  a shot, a bash or kick, the creature's counter) comes to a force on the server,
  a whole number with no upper end: 0 nothing; 1 a flinch, which interrupts and
  moves nobody; 2 a stagger, which interrupts and throws the target 1 cell straight
  back from where the hit came; 3 a knockdown, which puts it down (a player can't
  walk, step or act, a creature skips its turns) and throws it 2 cells; 4 the same
  and 3 cells, 5 and 4, and so on. It is made up of three things, in this order:
  1. A roll of 0 to 3. The game's optional `reactionOdds(hit)` turns
     `{ratio, impact, damage, health, cause, weapon}` into
     `{flinch?, stagger?, knockdown?}` chances (each 0 to 1, together at most 1);
     `ratio` is the damage dealt divided by the target's health just before the
     hit, not its maximum. Without the hook it is 0.
  2. The attack's Impact, added whole: a tier for each point, never more damage.
     It comes from item data (`impact`, a mace's +1), a shot's `impact`, or the
     Bash control. Odds that grow with `hit.impact` as well count it twice.
  3. What the target still reels from (`escalate`, a table with tests): a hit less
     hard than that changes nothing and moves nobody, one at least as hard goes a
     tier over it. So a flinch on a flinch is a stagger, a stagger on a stagger a
     knockdown, and a knockdown on a knockdown a harder one.
  `reactionMicros` sets how long each lasts (defaults 0.3 s, 0.6 s and 1.5 s; every
  force from 3 up lasts as a knockdown). A harder one starts it over, any other hit
  keeps the window it had, and once it ends the target is as new. A lethal hit is a
  death, never a reaction. A fall rolls with cause `fall` and nobody behind it, and
  coming down on somebody (cause `landing`) puts them down without a roll (Landing,
  below); neither has a direction, so neither throws anybody.
* Being thrown (`knockback.ts`), the same for a player, an NPC, the creature and a
  ridable. A throw is a number of cells, used up by the ground really covered, and
  the body is swept over it with the steps everybody walks with: it is never put in
  or past a wall or somebody, goes up and down stairs, and over an edge flies on at
  its height and falls from where the throw ends (Landing, below). It meets only who
  and what is on its own floor, the creature too. When something is in the way, what is
  left does harm, a point of health or a blow to a block for each cell, halves up
  (`harmOf`), once to each of the two:
  * a town's block takes it as blows, under the rules for the attacker's own (an
    NPC's do nothing to its own side's), and all that follows from those: what leant
    on it falls, the town minds, workers mend it. If it breaks, the blows it withstood
    come off the throw, which goes on with the rest and meets whatever is next. If it
    holds, the throw is over;
  * somebody takes the damage, and the rest of the throw as their own: they stagger
    or go down by it (cause `collision`, nothing rolled) and are thrown on, into
    whoever or whatever is behind them. The first one stops where they met. Nobody is
    met twice in one throw, and it ends after 32 bodies at the latest;
  * anything else (a tower's wall, a tree, water's edge, a braced ridable) ends it.

  Five cells of throw (force 6), say, with everybody 1.5 cells apart, so that two
  of them meet after 0.9:

  | in the way | travelled | harm |
  | --- | --- | --- |
  | nothing | 5 | none |
  | a hard wall, its near face 1.5 off | 1.2 | 4 to who was thrown |
  | a block with 1 blow left there, then nothing | 1.2, then 2.8 more | 4 to who was thrown, the block gone |
  | a new stone block there (5 blows) | 1.2 | 4 to who was thrown, 4 blows to the block |
  | two people in a row | 0.9, then 0.9, then 3.2 | 4, 4 + 3 and 3 |
  | the same with a wall 0.2 behind the last | 0.9, 0.9 and 0.2 | 4, 7 and 3 + 3 |

  All of it is put down to whoever landed the first hit: a kill, a grudge, a block.
  `knockback.test.cjs` checks this over open ground, against walls
  and through people, `towns-knockback.test.cjs` through what a town built.
* The Bash control, `bashIntent(sequence, ax, az)`: one button. While a
  blocking item (a shield) is raised it is a shield bash (Impact 1, plus the
  shield's own `impact`); otherwise, with both feet on the ground, a forward
  kick (Impact 2, and a point more for each of the kicker's `kick` skill). Neither deals damage by default: their Impact alone makes a
  bash at least a flinch and a kick at least a stagger, so a cell back. The game's
  optional `bash` export changes `{impact, damage, reach, arc, cooldownMicros, foes}` for `shield` and `kick`. It reaches
  within `reach` cells in front of the facing `ax, az` and on the
  same floor (feet less than `BODY` apart, so not a storey up), shares the
  action sequence and recovery with `actionIntent`, and one that meets
  nobody still recovers. With `foes` true it is for
  the nearest character there with nothing solid between: the creature, or
  anybody a swing would count (`sweepHit`, asked with the equipment `'shield'`
  or `'kick'`), never an ally. With it false it is for the room's creature alone,
  whatever stands between. A kick has it true unless the game says otherwise, a
  shield bash only if the game says so (`bash = {shield:{foes:true}}`). A raised
  shield stops neither. There is no kick from a
  ridable or with hands on a wall, a ledge or a ladder. Either is every character's action
  (`{act:'bash', ax, az}`, character.ts): an NPC with a `kick` skill and its off
  hand free kicks a foe in reach, then fights on for 3 seconds or more before
  the next. No NPC raises a shield yet, so none bashes with one. `kick.test.cjs` runs both at players and NPCs.
  The off hand is free (`hands(...).offhandFree` in items.ts, `offhandFreeOf`
  for any character, `StaticVoidRoomSession.OffhandFree` in the client) with
  the selected kit having nothing in the off hand and its weapon not
  held in both. The control kicks whatever the hands hold; a game that puts it
  on the button that raises a shield asks this first. `setBlocking({blocking})` raises or lowers a drawn
  blocking item (refused with none; switching away lowers it), with no facing;
  `setGuard({blocking, ax, az})` does the same facing `ax, az` (send it again
  as the player turns). Without `meleeBlockArc` either changes the Bash
  control and the stance only, not damage taken. `setBlocking` keeps its
  one-argument contract so clients built before `setGuard` still raise and
  lower the shield; the facing lives in the private `guard` table, so no
  existing row a client reads changed shape.
* Melee blocking, only for a game that exports `meleeBlockArc` (degrees
  either side of the shield's facing). A melee strike (another player's
  swing, the creature's counter) from within that arc into a raised shield
  deals no damage and rolls no reaction; the guard stays up. From behind,
  outside the arc, with the shield lowered or raised with no facing
  (`setBlocking`, or `setGuard` with `ax, az` 0, 0) it lands as usual. Arrows
  and bashes are never blocked. Any reaction (flinch, stagger, knockdown)
  lowers a raised shield, and both reducers refuse to raise it again until
  the reaction ends. View `blocks_in_my_room`: each player's latest blocked
  strike (`seq`, `by` the attacker's identity or '' for the creature, `cause`
  swing or counter, `swing` the attacker's swing `seq`, where it came from).
  `block.test.cjs` runs it with `fixtures/block-rules.ts`.
* The front-arc melee sweep, `swingIntent(sequence, ax, az, strafe)` (only
  for a game that exports `sweepHit`; without it `actionIntent` stays the
  swing). A drawn kit's weapon swings, else the loadout's equipment; with
  `kitsOnly` only a selected armed kit does, so an empty-kit player swings nothing but
  their fists (below).
  Each committed swing (the instant one, or the end of a wind-up) launches
  exactly one crescent: a projectile row in `projectiles_in_my_room` with
  kind `crescent`, released where the attacker stands at chest height
  (feet + 0.55 of the body), moving along the facing `ax, az` with no
  gravity at `reach` per active window (0.1 s when the weapon has none), so
  it covers `reach` and stops. Its front is an arc around the facing as
  wide as the swing's `arc`; the room's shot tick flies it on the server and
  a target counts once the front reaches it. Successive swings alternate
  right to left, then left to right, starting right to left, whether the
  attacker stands or moves in any direction (`strafe` is still accepted but
  no longer picks a side); the side only picks the hand that cuts, and the
  crescent meets targets nearest first (ties by target key). It hits each
  player, NPC or creature at most once. `pierce` N on the drawn weapon
  passes through and damages N targets, then damages and stops at the next
  (Pierce 0 hits one, Pierce 3 up to four); `cleave` widens the arc by
  `perCleave` degrees each and changes neither reach nor hit count. Only
  targets on the attacker's floor count (feet less than `BODY` apart). It
  travels at chest height: a wall anywhere across its width stops the whole
  crescent there (reason wall), and a target behind solid geometry is not
  reached. If the attacker leaves the room it stops with no hits. The
  game's `sweepHit(attacker, target, ground)` returns the damage, 0 to hit
  without damage, or undefined to let the crescent pass (a friendly NPC; it
  is asked once per crescent and uses up no Pierce); each hit adds the
  weapon's Impact and may roll a reaction, and a raised shield facing the
  crescent's origin blocks it as it did the sweep. The game's optional
  `sweep` export sets `{reach, arc, perCleave, maxArc, step, cooldownMicros, windupMicros, activeMicros}`
  (defaults 1.5 cells, 60°, 20°, 240°, 5°, 0.6 s, 0 s, 0 s); a weapon's own
  `swing` timing (below) replaces the last three for it and its `reach` (0.5
  to 8 cells) the first; `sweep.ts` holds the
  geometry (`step` is how finely the crescent's width is checked for
  walls). View `swings_in_my_room`: each player's latest swing (`seq`,
  `side` rl or lr, `arc`, `stop` the arc, `reason` empty while its crescent
  flies, then pierce, wall or end, the facing, `hits` once it stops,
  `weapon`) so every client animates the confirmed swing. View
  `strikes_in_my_room`: what each character's latest swing met, one row per
  target in the order the crescent met them, added as it meets them (`by`,
  `swing` the swing's `seq`, `place` from 0, `target` creature, npc:KEY or
  player:HEX, `outcome` hit, kill or blocked, where it stood and its feet
  `y`), and last, if solid ground, a wall or a building stopped it, one with
  `outcome` wall, no `target`, that spot and the swinger's feet `y`. So impact
  effects and sounds are at the real contact; a miss leaves none.
  `sweep.test.cjs` checks the geometry; `swings.test.cjs` and
  `crescent.test.cjs` run the reducers with `fixtures/sweep-rules.ts`.
* Telegraphed melee (a weapon's `swing` timing, or `sweep.windupMicros`;
  with neither, the old instant swing). Each main-hand weapon's item def may
  carry `swing: {windupMicros, activeMicros, recoveryMicros}`: the wind-up
  after a press (0 to 2 s), the active cut, the time its crescent takes to
  cover the weapon's reach (10 ms
  to 1 s), and the recovery after it before the next wind-up may begin (0 to
  10 s). Put a weapon's weight in its wind-up and recovery and keep its cut
  short. Weapons swinging under one name (`equipment` or
  `twoHandedEquipment`) must share one timing and reach. One press, `windUp(sequence,
  ax, az, strafe)`, commits an attack: its wind-up shows at once and the
  strike lands by itself once it has run, on the room's attack clock, with
  the same crescent as `swingIntent`. Letting go early neither cancels nor
  strikes (`releaseAttack` is kept for older clients and does nothing), and
  the server never repeats a strike on its own: a client repeats a held
  button by pressing again as each strike lands (`StaticVoidMeleeHold`),
  and that wind-up begins the moment the cut and recovery end. A press
  during a wind-up, cut or recovery buffers exactly one next attack, which
  winds up as soon as it may; a further press is dropped. `cancelAttack()`
  (letting go of a held button, focus or pointer lock lost) drops a buffered
  attack or one still waiting out the recovery; one already winding up
  still lands. A reaction,
  going down, leaving, a kit or grip change, a bash, and an item
  move or drop that changes the weapon in hand (or its arc) drop it all, so
  the tell and the strike always show the same weapon; moving other items
  leaves it. With a wind-up, the legacy `swingIntent` is a press. The creature's
  counter gets the same tell with the game's `counterWindupMicros` (its cut
  and follow-through drawn over the optional `counterActiveMicros` and
  `counterRecoveryMicros`): the
  wind-up is replicated when a wound arms it, the creature holds still, and
  the strike lands at its end on the server's clock (a target who stepped
  away is missed); a reaction cancels it. View `attacks_in_my_room`: each
  attacker's latest attack (`key` player:HEX or creature:ROOM, `target`,
  `who`, `seq`, `phase` windup for the creature's tell, release for a
  player's committed press, strike or cancel, `delay` until the wind-up
  begins and `windup` in microseconds, `weapon`, `side`, `arc`), never the
  server's clock, aim or buffered press. View `melee_timings`: every swing
  name's `windup`, `active` and `recovery` in microseconds (`*` the default
  for a weapon without its own, `''` the creature's counter), fixed by the
  item data, so clients draw each cut over its weapon's short active time
  and time effects with it. `windup.test.cjs` runs it with
  `fixtures/block-rules.ts` plus per-weapon timings.
* Two hands, players and NPCs alike. With a weapon in each (`dual`), attacks
  take turns: the main hand cuts right to left, the off hand left to right,
  and each attack goes against the side of the one before it. Each winds up,
  reaches, cuts and recovers by its own weapon's item def, with its Pierce,
  Cleave and Impact and its name in the attack and swing rows; a buffered press
  is the other hand's. An attack called off is still that hand's turn, and a
  pair just drawn goes on from the last cut made, whatever made it. A `dual`
  weapon in the off hand alone cuts left to right. A shield or anything else in
  the off hand swings nothing. `fixedSide` is for a single weapon.
* Bare hands. A game's `fists` export, `{equipment, swing, reach?, pierce?,
  cleave?, impact?}`, is what a melee press swings with nothing in hand: the
  two take turns as a pair does, under the one name (no item's), which `sweepHit` gets
  as the attacker's equipment. Without it bare hands swing nothing, as before.
  They are for free hands that hold on to nothing: not in a mantle, a hang, a climb, a
  ladder or on a ridable, and taking hold of one, or drawing a weapon, drops a
  punch winding up. Punching leaves `handsFree` as it is. Fists do nothing
  to a town's blocks and trees. An NPC with no weapon has them too: a camp's
  unit fights with them as with any weapon, and for townsfolk see
  `folk.shelters`. `fists.test.cjs` runs both with players and NPCs.
* A character has skills (`skills.ts`): `sprint`, `acceleration` and `juke` (0
  to 10 each), `wallrun` and `feather` (seconds, 0 to 60 each), numbers in the
  game's data and 0 wherever it gives none. `kick` (a whole number, 0 to 16) is a point of Impact each on a kick. The `skills` hook has the players',
  and `skills` of a camp's or town's unit in the world pack has an NPC's, one
  set for a creature name wherever it is. The two mean the same and neither is
  given the other's. `wallrun.playerSeconds` and a unit's `wallrun`, from before
  the others, still set that one skill; giving it both ways is refused.
* Sprinting is the game's optional `sprint` hook, `{recoveryMicros, turnRate, speed}`.
  Without `speed` a sprint builds up (`walk.ts` `paced`): it starts at 1.5 times
  the walking speed of 4 cells/s and gains evenly up to (2 + `sprint` skill)
  times, in 4 / (1 + `acceleration` skill) seconds: 8 cells/s in 4 seconds
  without skills, 12 with a sprint skill of 1. Turning takes speed off, but
  never below the 1.5 it started at: no sprint is slower than that, however hard
  or long it turns, and a speed under it, kept by a server from before that rule,
  is 1.5 from the next sprinting tick. From there it builds up as above. A turn is the shortest angle between the ways it is asked to
  go on one tick and on the next: looking elsewhere while the keys keep the way,
  or sliding along a wall, is none. Any tick that is no sprint, and being
  knocked down, ends it, and the next starts at 1.5 again. It builds up in the
  air and against a wall too. With `speed`, cells per second over the walking 4
  and at most 6.5, everyone sprints at just that instead, whatever their skills,
  and turns for free.
* What a turn costs is `turnLoss` in `walk.ts` and `TurnLoss` in
  `StaticVoidWalk.cs`, in times the walking speed:
  `degrees / (turnRate * (1 + juke skill) * tick seconds)`. **At the default
  `turnRate` of 15 that is a strong brake**, since a tick is 1/20 of a second:
  1 degree in one tick costs 1.33 of a walking speed, and 1.2 degrees take a
  player at 3 times straight to the least, 1.5, from where 3 again takes 4
  seconds. They get back 0.019 a tick, so any steady turn of more than about 0.3
  of a degree a second loses speed all the while. `turnRate` (1 to 100000) is the game's to tune, with
  no change to the engine: twice the rate is half the cost, and it is about the
  degrees a second one may turn for one walking speed a tick. A `juke` skill of
  1 halves the cost as well.
* A sprinting tick that goes further than 0.325 of a cell, a tick at 6.5 cells/s,
  is made in as many equal steps as it takes (`walk.ts` `run`), each checked like
  a walker's own. That is what 6.5 is the most for: one step up a ramp stays
  inside what a walker may step up, and one step can't get past a corner, an edge
  or somebody. So nobody goes through at speed what stops a walk, and a sprint of
  one step is what it was before.
* `recoveryMicros` is how long a character recovers after its last sprinting
  tick, however fast it was. A character sprints on every `stepIntent` tick that
  has act 8 and an input, on the ground or in the air and in any direction;
  crouched (on the ground: nobody is in the air) it crawls, and on a wall or
  ledge it climbs as usual. While it sprints
  and until it has recovered, the server refuses its swings, shots, bashes,
  kicks, work, primary action and raised shield. A refused one is never kept for
  later. Starting to sprint drops an attack that is winding up or buffered and
  lowers a raised shield; a shot already loosed flies on. It ends with the last
  tick however that came about (key up, standing still, a lost connection), and
  leaving and coming back doesn't shorten it. A tick that wallruns (below)
  counts as one for all of this, also with no input, though it
  builds up no speed then. Players and NPCs are the same here: an NPC sprints
  when its AI asks for a walk with that bit, and none does yet. Who sprinted is
  in the private `sprint` table, and how fast and which way in the private table
  `rush`; view `sprint_rules` gives every client the speed (the one it starts
  at, where it builds up) and the recovery, or no row in a game without the
  hook, where act 8 walks. `sprint_skills` adds the player's three skills and
  `turnRate` where it builds up, and `my_sprint` a player's own speed and way. A
  client from before those two predicts one speed and is corrected; a server
  from before them gives one speed. `sprint.test.cjs` and `rush.test.cjs` cover
  it, and `WalkParity` runs their cases through `StaticVoidWalk` and
  `StaticVoidBodies.Run`.
* Wallrunning is the game's optional `wallrun` hook, `{playerSeconds, damper,
  walljump}`: how long a player can do it for (0 to 60, 0 not at all) and the
  part of its falling speed that a tick beside a wall takes off (0 to 1, default
  .2, which settles at about 4 cells/s). The seconds are the character's
  `wallrun` skill (above), a player's or an NPC's, and one rule in `walk.ts`
  (`move`) reads it. In the air, on a `stepIntent` tick with the run key held
  (act 8, the bit a sprint goes by) and a wall within 1/16 of a cell of its
  side, whichever way it is asked to go or none, crouch held or not, sprinting
  before or not, a character with both hands free and time left rises under half
  the gravity, or falls with the damper on, and has used one tick of its time.
  Letting go of the key, or leaving the wall, stops the count and never gives
  any back, nor does touching a wall; standing on ground that holds it gives
  back all of it. Free hands are those a ledge takes (below): no weapon or
  shield in the active kit for players or NPCs. Selecting an occupied kit on the
  way is not refused as it is on a ledge, but ends the run with the next tick and leaves the time
  it has; after switching to an empty kit it can go on. A wall is a tower's or town's cube at the
  height of the body, or a solid tile whose top is over the feet: not the
  world's edge, deep water, an unloaded chunk or another character. Nothing
  pushes the walker up or toward the wall, and mantling, climbing and hanging go
  first: those are jump's (act 4), which has no part in this, though a press of it
  leaps off the wall (below). A jump of 1.22
  cells comes to 2.27 beside a wall with the key held, so with jump held as well
  it reaches a ledge one cube higher than the mantle does below. A sprint goes
  on along the wall as on the ground; one of several steps a tick uses one tick
  of the time. No NPC's AI holds it in the air yet; one that is given such an
  intent wallruns like a player. The ticks used are in the private table
  `wallrun` while there are any, and `my_wallrun` gives a player its own.
  `wallrun_rules` gives every client the players' two numbers, or no row in a
  game without it; with 0 seconds in a game that has quick items but no wallrun of its own,
  for whoever something makes `wallborne`. Coming into a room, also after a lost connection, puts a
  player on the ground, with all its time. `wallrun.test.cjs` covers it, and
  `WalkParity` runs its cases through `StaticVoidWalk.Move`, by which the client
  predicts it.
* On a wall a character runs or slides, and which goes by how it really moves,
  not by what it is asked for: rising, or going along the wall at 3.5 cells/s, it
  runs, and goes on running down to 2.5, so that a speed between the two doesn't
  flicker; falling with less way along it, it slides (`walk.ts` `rideOf`). With
  two walls in reach it stays with the one it was on, else takes the one it pushes
  toward most. The private table `wallride` has it for players and NPCs alike,
  and view `wallride_in_my_room` (`key`, `ride` 1 running or 2 sliding, or on no
  wall 3 sliding along the ground (Ground slide, below), `wall` 1
  to 4 for the way to it, +x, -x, +z and -z, and `leaps`, one more for each leap
  off a wall until it stands again) tells it to everybody in the room, in the
  frame of the tick. The client has it on its motion and NPC rows, all 0 from a
  server without the view.
* `walljump` in that hook, `{up, out, push, grace}`, adds a leap off the wall;
  without it there is none. A character in the air that presses jump (act 1, as on
  the ground) during a wallrun, or up to `grace` seconds after its last tick of one
  with the run key still held (default .15), with more than a second of wallrun left, uses exactly one second and
  leaps, whichever way it is asked to go. Off a run it leaves at `up` cells/s
  (default 7.5, a jump's) and goes on across as its keys say, not pushed off the
  wall. Off a slide it leaves at `out` cells/s (6) straight out from the wall, for
  `push` seconds (.3) or until something stops it, and falls as it did; then its
  keys steer it again. The wall must still stand in the next cell, by the same
  walls as wallrunning, and the leap needs room for its first tick: overhead for
  a run, which also may not rise faster already, outward for a slide. When any of
  this fails, the press does nothing and uses nothing. Where the same press pulls
  the character up, pushing into a ledge or rungs in reach, it does that instead.
  Holding jump on leaps no second time: every leap takes a press of its own and a
  wallrun since the last one, which a leap up goes straight on with while the run
  key is held. Letting go of the run key only ends the wallrun: no leap, no push,
  nothing used, and no chance left. Only the ground gives time back. Selecting a weapon or shield loses the
  chance, and switching to an empty set doesn't bring it back; a leap already made
  goes on. A leap turns round nobody: one out with somebody in its way isn't
  made. Players and NPCs have the same numbers, though no NPC's AI holds the run
  key in the air yet. The private table `walljump` has a character's chance or
  leap while there is one, `my_walljump` a player's own and `walljump_rules` the
  numbers (also in a game with quick items where only something `wallborne` runs on walls), which clients from before it don't ask for. `walk.ts` `leapOff`
  (`StaticVoidWalk.LeapOff`) is the one rule for both leaps: given a place, the
  way to the wall, run or slide, and what has been used, it says how the leap goes
  or that there is none, so a search for a way can ask it too. `pushOff` is the
  outward half, for a leap off anything else a character holds. The same test and
  parity cases cover it.
* Feathering: with a `feather` skill, a character in the air with jump held (act
  4) falls under half of gravity, on the way up as on the way down, for up to
  that many seconds; without the skill nothing changes. It takes no wall, no
  free hands and no way pressed, and holding crouch changes nothing. The tick that leaves the
  ground is an ordinary jump's, or a walk's off an edge, a small step down
  included; from there, holding jump all the way makes a jump of 1.22 cells one
  of 2.27. It adds no speed and is no second jump. Letting go stops the count
  and holding again goes on from there. Standing on ground that holds it gives
  all the time back; a wall, a slope it slides down and somebody's head don't.
  It does nothing on the ground or while the hands hold on (mantling, climbing,
  hanging), and uses none there: a character whose climb or hang ends in the air
  with jump still held feathers from the next tick, with the time it had left
  and without pressing again. Beside a wall with the run key held too it goes
  with a wallrun: a quarter of gravity on the way up, and on the way down the
  wallrun's damper on a fall under half of it. Each uses its own time, a tick a
  tick, and when one runs out the other goes on alone; a leap off the wall costs
  wallrun time only. It is no sprint, so attacks go on as ever. Players and NPCs
  have the same rule, and as with wallrunning no NPC's AI holds jump in the air
  for it yet. The private table `feather` has the ticks used while there are
  any, `my_feather` a player's own, `feathers_in_my_room` everybody's in the room
  by the same keys as `wallride_in_my_room` (for how others sound) and
  `feather_rules` the players' seconds, or no row in a game without it; clients
  from before them don't ask, and with an older server others tell 0.
  `feather.test.cjs` covers it, and `WalkParity` runs its cases through
  `StaticVoidWalk.Move`.
* The first-person view leans away from the wall of a wallrun while it goes on:
  `wallLean` degrees (11, 0 for none) with the wall square beside, less the more
  it is ahead or behind, eased over about `wallLeanSeconds` (.3), both on
  `StaticVoidFirstPerson`. It is a roll of the picture alone
  (`StaticVoidWallLean.cs`), taken off again before anything is worked out from
  the view, and the server knows nothing of it. It ends with the wallrun, so
  also when a weapon or shield is drawn. `network/input-test` covers it.
* Hands go where they hold on, again for the picture alone
  (`StaticVoidHands.cs`): the one nearest the wall of a wallrun is put down on
  that wall, and both on the edge of a ledge while a character hangs from it and
  until it is drawn standing on top. A hand that is down stays on that spot of
  the world. On a wall it is lifted, carried over and put down again further on
  about every half cell; on a ledge it moves only as the body goes along it, hand over
  hand, one always down, or round a corner. The arms, the lean and the
  bend over the ledge are worked out on the rig after its clips, for other
  players' characters (`StaticVoidCharacterDriver`) and a player's own arms
  (`StaticVoidViewModel`), and ease away within an eighth of a second when the
  hands are no longer free, a knockdown comes (`StaticVoidKnockdowns`: the last
  row still says they grip), or whatever held them ends. Where the hands go is
  read off the same rows and rules as the walking: the wall the row says is
  ridden, `StaticVoidWalk.Edged` and the grip. NPCs that walk are posed the
  same way, from the same fields of `npc_moves_in_my_room`.
* A climb is posed by how high it has got and by nothing else: every .6 cells
  (`StaticVoidHands.Rung`, as often as the `climb` cue) a hand and the other
  side's foot reach their next hold, then the other two. The two that hold stay
  on that spot of the face. Nobody who stopped goes on moving: a hand on its way
  goes to the wall where it is. Holds keep to the sides and the top of the face,
  and at the top the hands go over to the ledge. Someone sliding down a wall
  (`ride` 2) isn't running on it: the near hand and the near foot scrape down
  along it with the body, which leans further off, and the other leg is held
  still under it.
  `tools/world/HandPoseCheck.cs` runs real ticks of
  the walk with a rig of a player's measures.
* View `hit_states_in_my_room`: each target's latest reaction in the room
  (`target` creature or player, `who`, `by`, `state`, `cause`, a `seq` that
  goes up with each new or harder reaction, its `duration` and where the hit
  came from), never the recovery clock. `impact.test.cjs` checks the table and
  the numbers; `reactions.test.cjs` runs the reducers with
  `fixtures/impact-rules.ts`.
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

## Characters

A player, an NPC and the room's one creature are all characters
(`character.ts`), with one implementation of what a character does. Three
things stay apart:

* **State and execution.** A `Character` has a body, health, clocks for when it
  may act and walk, and a faction. `perform` in `index.ts` is the only place
  anyone walks (`walk.ts`, with its collision, stairs, jumps and climbs),
  swings (wind-up, strike, crescent, recovery), shoots, or takes and drops an
  item; `hitCharacter` is the only place one loses health, reacts, is knocked
  back or goes down.
* **Intents.** `walk`, `swing`, `shoot`, `take` and `drop` say what a character
  wants next. A person's come through the reducers, which check what only a
  person has: the connection, the input's order and the time budget. An AI's
  come from the server: `think` for a camp's NPC, `provoked` and `counter` for
  the creature, which answers a wound with a `swing` at whoever dealt it.
  Neither moves or hurts anyone by itself.
* **Policy.** Who spawns, whom an AI goes after, and factions. A faction is a
  name on any character, a player too (the private `allegiance` table). The
  same faction are allies, factions at war, grudges and a score below 0 with a
  town make foes, anyone else is neutral. No attack lands on an ally. An AI's lands only on foes; a player's
  swing may also hit a neutral, and their arrows a neutral NPC, as before. The
  creature is hostile, but only goes after a player who wounded it.

The tables, saves and views that clients know are as they were: `playerCharacter`,
`npcCharacter` and `creatureCharacter` read a character from its rows, and
`saveBody`, `saveHealth` and `delay` write it back. An NPC that walks has a private `npc_body` row and
shows in `npc_motion_in_my_room`. So does the creature, by the private `entity_body`
and the key `creature:ROOM`. A room saved before it had a body has no such row: the
creature is on the middle of the cell its `entity` row says, and gets one there on
its first turn. The row counts only on that cell, so an older server may move it in
between, and nothing else of the save changes. `by` in `hit_state`, `strikes` and `blocks`
is the player's identity, `npc:KEY`, or empty for the creature. A knock back
never ends on a cell another living character stands on, whoever is knocked.

`NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/character.test.cjs` gives a
player, through the reducers, and a camp's NPC the same intents from the same
start and compares every tick: walking through a tower, and swings and shots
for each pairing of player and NPC with every reaction, then factions.
`creature.test.cjs` lands the same blows on a player, a camp's NPC and the
creature, then runs its counter from the wound to the hit, block, miss,
interruption or death that ends it.

### Ridables: mounts and artifacts

A mount from a stable and a catapult from a siege works are one thing to the
server: a *ridable* (`ridables.ts`), a row of its own with its own health, place
and one seat. What tells them apart is their kind, data in the world pack:

```json
"ridables": {
  "kinds": {
    "steed": {"pace": 1.5, "seat": 1.4, "tall": 2.4, "health": 8, "rider": 75, "skittish": true, "regard": 40},
    "engine": {"pace": 0.75, "seat": 1.2, "tall": 2.8, "health": 20, "rider": 5, "weapon": "lobber", "braced": true}
  },
  "placed": [{"kind": "engine", "x": 6, "z": 0, "returns": 60}]
}
```

* **Whoever is up stays an ordinary Character**, a person or an NPC. `mount` and
  `dismount` are two more intents; walking, attacks and hits go through the same
  `perform` and `hitCharacter`. They go at the kind's `pace`, without jumping,
  crouching, climbing or bashing, and with a `weapon` they make its attack in
  place of their own. Nothing changes hands: it is in nobody's kit.
* **A hit** on the two is resolved once, as on anybody, and then shared: `rider`
  percent for the rider, the rest for the ridable. Health is whole, so what a hit
  owes the rider is carried in the row (`owed`, hundredths of a point): twenty
  hits of 1 come to 15 and 5 at 75%, to 1 and 19 at 5%. Only a rider who loses
  something reacts. A hit above `seat` lands on the rider alone, one on a ridable
  with nobody up on it alone. `braced`: no hit throws it back or breaks off what
  its rider is doing.
* **Either may fall.** The other is left where it stood, on its own feet.
* **Whose it is.** Whoever gets on keeps it (`keeper`) while they live: thrown or
  on foot, nobody else can take it, and taking another one lets it go. When they
  die it is anybody's, also one parked in its place: its town has lost it. `refusal` is the one rule on who may get on: `dead`,
  `taken`, `kept` or `locked`. Getting on changes seat and keeper in one step.
* **Room.** It takes a straight way there on foot (`straight` in `walk.ts`) with
  nothing solid in between, `tall` cells of headroom where it stands, and nobody
  else in that space; getting off, the same way to clear ground beside it. Up on it
  the two pass only where `tall` cells are free (`headroom`, on the server, in the
  Unity client's prediction and where townsfolk look for a way).
* **With nobody up** a `skittish` one waits for its living keeper and runs from
  anybody else who comes near; once nobody's, it wanders, and runs from foes only.
  Any other stands where it was left.
* `placed` ones belong to no town. `returns`: seconds until another stands there.
  With `"playtest": true` they stand in the disposable playtest room alone. Only
  there may one have `"by": "gates"` in place of `x` and `z`, for one outside each
  town's front gate, where players arrive: anywhere else a town's mounts and
  machines are those it has paid for.

Any shot rule may have `windupMicros`: the attack is shown in `attacks` as
`release` with side `shot` for that long, for every client to draw, and then one
projectile leaves along the aim it began with. Getting off, or a hit that would
break off a swing, cancels it.

**Scattering.** A shot rule with `scatter: {count, spread}` lets `count` shots
like it go at one press (2 to 12), each a projectile of its own with all of the
rule's damage, Pierce and Impact, over a cone of `spread` degrees to each side of
the aim (above 0, at most 45). One goes exactly where it was aimed and the rest
lie round it (`scattered` in `arrow.ts`): the same aim always gives the same
spread, nothing is rolled, and a player's and an NPC's are alike. They leave from
one point in one transaction, after one `windupMicros` or loading and with one
`cooldownMicros`, and Unity's `StaticVoidShots.Released` tells of them once. Up
close several can hit the same body, each as a hit of its own. It can't go with
`mends`, `burst`, `leaves` or `reveals`. It needs no table, and without it a shot
is as it was. `NODE_PATH="$STATIC_VOID_SDK_ROOT" node
network/world/scatter.test.cjs` tests it.

**Loading** (a crossbow, say). A shot rule with both `windupMicros` and `loads`
has to be loaded first: one press loads it for `windupMicros`, and nothing
leaves; it then stays loaded, and the next press shoots at once, where the
shooter aims at that moment. `cooldownMicros` follows each shot. `loads` is the
part of its speed the shooter walks at meanwhile, above 0 and at most 1; it
can't sprint or attack then either. A hit that hurts, or a stagger, breaks the
loading off, and the next press begins it anew. What is loaded stays so through
hits, jumps and sprints, until it leaves the hand (another kit or weapon,
dropping it) or its holder goes down. Each one is loaded by itself:
another of the same kind has to be loaded anew, and stops a loading under way.
Riding, nobody is slowed. A player and an NPC follow the same rule. Without
`loads` a shot is as it was.

`my_loading` tells a player about the weapon in their own hand alone:
`{weapon, part, takes, cools, loading, loaded}`, with no row while nothing there
needs loading. Unity's `StaticVoidRoomSession` has it as `TryLoading`, and walks
its own view slower from the press on, by the rule the server uses
(`laden` in `walk.ts`, `StaticVoidWalk.Laden`). The table `loading` and the view
are new; no table or view that saves and clients know changed. `NODE_PATH="$STATIC_VOID_SDK_ROOT"
node network/world/loading.test.cjs` tests it.

Clients read `ridables_in_my_room`, whose `refuses` says for each viewer whether
they may get on, and call `mount_intent` and `dismount_intent`. The Unity client
predicts the walk at the ridable's pace. It draws `ridable:KIND` for one with
nobody up. A creature on one is `npc:CREATURE+KIND` where the character set has
that rig, for the two together; else each keeps its own, the rider's head at `tall`:
a `tall` of 1.8 and the height of a deck stands them on it, a lower one in a saddle. The
tables `ridable`, `riding` and `aiming` are new; no table or view that saves and
clients know changed.

`NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/ridables.test.cjs` gives a
player and an NPC the same intents on both kinds.

### Bodies: characters are solid

No two living characters stand in the same place, whoever they are. A body is an
upright cylinder, 0.3 cells round and as tall as it is now: 1.8 standing, 0.9
crouched, a rider's own `tall`. `among` (`bodies.ts`) takes one tick of `climb` or
`move` and never lets it end with two centres nearer than 0.6 cells where their
heights overlap too. A walker stops at contact or slides round. People on two
floors aren't in each other's way, one can jump over somebody who crouches, and
one who comes down on a head slips off it (what that does to the two: Landing,
below). Nobody is ever pushed by another's step.
Somebody held up by a head, before slipping off it, isn't free in the air
(`walk.ts` `LOW`): crouch works there as on the ground, and off the head the body
stands up again.
The dead are in nobody's way. The room's creature is a body like the rest, not a
solid cell.

* Everybody's ticks go through it: a player's `walkIntent` and `stepIntent` at any
  speed, and all an AI's (`stride`). The old one-cell steps are refused where
  somebody stands. A knock back or stagger lands only where there is room on the
  way and at its end.
* Joining, resuming, recovering, the next world, camp members and trained
  townspeople take the nearest free place to where they would have stood
  (`freeCell`, `roomFor`). A resumed player whose own place is free keeps it to
  the fraction. With no free place near, nobody is put on anybody: a join or a move
  to the next world is refused (`Unavailable`), and a camp's member stays home until
  its next wave.
* Rooms saved with people on one spot are left as they are. Two who are too near
  may only move apart, so nobody is stuck and nobody gets deeper. An AI there steps
  aside by itself (`part`).
* To find who is near, a call reads the room's NPC and player rows once into cells
  (`Crowd`) and then only the bodies in the cells around the walker: one pass
  for a player's step, and one for a whole turn of the towns or camps. No pair of
  characters is ever compared unless they are near. The `npc` table is published
  without an index by place, which can't be added to it later.
* The Unity client predicts with the same steps (`StaticVoidBodies.cs`, held to
  `bodies.ts` by `tools/world/WalkParity.cs`), against the others' newest rows.
  They have walked on since, so a brush with somebody on the move can still end in
  a small correction. No row tells a client how tall somebody rides, or that an NPC
  crouches: it takes both for standing. Met on the level that changes nothing. Who
  comes down on a rider from above is held up a little higher by the server, and
  put right as after any other correction (`bodies.test.cjs`).

An AI on its way goes round whoever is there, to the right when either side would do
(`manners.ts skirt`). Where two of a town's people can't pass, in a doorway or on a
stair or ladder, one of them goes back to the nearest place off the other's way and
lets them by (`townsfolk.ts heldUp`, `letsBy`), never to a place behind the other; and
if going there gets them nowhere for two seconds, the other makes way. Who stands on the
way out of a doorway is asked by the step they block, even once the one inside is due to
leave it (`manners.ts legLeft`), so they don't step aside onto that same spot. Whoever the
edge of a landing holds up over the top step of its stair is on that stair for their way
(`under`), and on a head with no room to slip off straight away from it they take the nearest
side there is (`down`). A row of people has a way round each of them by the next one's place:
after four such on one way (`ROUNDS`), whoever of it stands on their way is asked to make way too, and that
they set out once more counts for nothing. One held up for longer looks for another way,
through another door too, or leaves that work for some other for a while: a worker who
can't get to the stores with a full load builds meanwhile.

The same goes for every goal one of a town's people picks for themselves: a job, the
stores, a post, a stop on the round, a foe, somebody to heal, a wall to knock down. Once
a whole search finds no way there, or they get no further for a while, they let go of it, so that
somebody else may have it, and take the next one there is a way to, of another kind if need be: with
nothing to build that anybody can get at, a builder fetches wood or gold. They keep
what they carry and what was paid. They think of it again after 30 seconds (10 where it was
only somebody in the way), or as soon as a block of the town's has changed since, never for
good. A search put off because the turn's share was used up says nothing about a way and leaves
nothing alone (`townsfolk.ts avoid`, `blocked`).

`bodies.test.cjs` checks the rule by itself. `solid.test.cjs` has players and NPCs
meet on the server in every pairing, walking and sprinting, and then blows, joins,
the dead and old overlaps. `towns-doorway.test.cjs` is the crowded doorway: loads in and
people out past somebody standing in half the door, the whole door stood in, a second
door, a soldier whose foe stands in it, two who meet over one step of a narrow
stair, three at the head of it, somebody over its top step beside a taken landing,
and somebody on another's head. `towns-blocked.test.cjs` is what nobody can get to: works, a foe, a stop
on the round. `towns-row.test.cjs`
is people shoulder to shoulder across a gate and a door: their own let a worker by, strangers have
them go round or leave that work. `towns-rest.test.cjs` is a gate whose last
blocks wait for two at rest who lean over their place: they step back
(`townsfolk.ts rest`), and it is finished.

What still differs, and isn't solved yet:

* The creature walks with everybody's steps, but where to is still the game's
  `entityStep`: on its own clock, one cell of open ground at a time. So it takes
  no stairs, never jumps or climbs, and on top of a wall it stays there until
  something throws it off. It goes round nobody: whoever is in the way stops it.
* The game's `counterDamage` and `primaryAction` go by cells. Somebody up against
  the creature, or on its head, with their middle in its own cell counts as in the
  next one on their side.
* The creature's counter is the shared attack up to the moment it lands (its
  wind-up, clock, seq and cancelling). Then it does the game's `counterDamage`
  to the one player it is set on, where any other swing lets a crescent go. Its
  recovery is only drawn, and it has no other attack. It fights only players.
* The creature keeps its own rows (`entity`, `entity_clock`, `reaction`), one to
  a room, as saves and clients have them.
* NPCs from a spawn list have no body, so nothing moves them or knocks them
  back. They are hit like anyone else.
* A camp's NPC can carry real items (`gear`, [Rival camps](#rival-camps)) but has
  no kits to switch between and never raises a shield. One without gear, and
  every NPC from a spawn list, has only the name of its weapon, or nothing:
  it drops nothing when it dies.
* Bash works for players only, and only on the creature.
* `swing`, `block` and `guard` rows are keyed by identity, so an NPC's swing
  shows as its attack row instead.
* The older one-cell steps (`moveIntent`, `moveIntentV1`) are for players only
  and don't go through `perform`.
* Nothing sets a player's faction yet; only the tests do.

## Items and weapon kits

A game opts in by exporting item data from its `rules.ts` (see
`fixtures/item-rules.ts`); without an `items` export the module has no items
and nothing below runs. `items.ts` holds the checks; it never copies an item.

* `items`: item id → `{slots?, hand?, dual?, equipment?, twoHandedEquipment?, swing?, reach?, pierce?, cleave?, impact?, block?, worth?, drawMicros?, stowMicros?}`.
  `slots` are armour and accessory slots from `equipmentSlots` (a quiver goes
  in an ammo slot and is never held). `hand` is how it is held in a weapon kit:
  `one`, `versatile` (one hand, or two while the off hand is empty), `two` (the
  off hand stays empty; a bow, a great axe) or `off` (off hand only, a shield).
  `dual` lets a one-handed weapon sit in the off hand beside another dual
  weapon (two knives, two swords). `equipment` is the name `primaryAction`
  sees while the item is drawn in the main hand. `pierce` (how many targets a
  sweep or arrow passes through before it stops at the next; 0 hits one) and
  `cleave` (how far the swing's angle widens past the narrow front arc; 0 is
  the baseline) are whole numbers 0 to 16 kept for the game's combat rules;
  this module only checks them. `impact` (0 to 16) is the Impact a drawn
  main-hand weapon adds to its hits (a shield's adds to a shield bash), and
  `block` marks a held item that can be raised to block. `worth` (whole, 0 to
  1000) is how good the item is to an NPC choosing gear; nothing else reads it,
  and an item without one is of no interest to them.
* `drawMicros` and `stowMicros` (0 to 3 s, held items only) are how long an item
  takes to bring to hand and to put away, in microseconds. See Changing gear
  below; without them it takes no time.
* `equipmentSlots` (armour and accessories), `backpackSize` (1 to 64, default
  24) and `roomItems(origin, ground)`: items lying on open ground when a room
  is hosted or moves to a new world (at most 32).
* Every item is one row in the private `item` table: `owner` (holder's
  identity in hex, `npc:KEY` for an NPC's, empty on the ground), `slot` (`''` on the ground, `pack:N`,
  an armour slot, or `kit0.mainHand`, `kit0.offHand`, `kit1.mainHand`,
  `kit1.offHand`) and `x,z` where it lies. Picking up, dropping and moving only
  change that row, in one transaction, so an item can never be in two places.
  `items.test.cjs` races two players through thousands of requests to check it.
* Players and NPCs take and drop through the same `take` and `drop` intents,
  so the same rules hold for both: within 1.5 cells, on the same floor with
  nothing solid between (inside a tower, where an item's floor isn't kept, only
  the distance counts), and whoever the server hears first gets it. `take` can
  also go straight into a slot; what doesn't fit beside the new item is then
  laid on the ground.
* Reducers: `pickUp({itemId})` (a `take` into the first free backpack place),
  `moveItem({itemId,to})` (an item already in `to` swaps into the old place;
  the whole layout must stay legal: one item per slot, each in a slot it fits,
  each kit's hands paired), `dropItem({itemId})` (onto the ground where the
  player stands), `setKit({kit})`, `setDrawn({drawn})`, `setGrip({twoHanded})`.
  A refused request changes nothing and is not an error, since a failed call
  ends a browser session.
* Two saved weapon kits. `stance` keeps the active kit and each kit's grip.
  The selected kit is always active after its handling time; only an empty
  selected kit leaves both hands free for ledges, mantling, climbing and wallrun.
  The legacy `drawn` flag now represents temporary disarm alone, and historical
  manually holstered rows normalize on reconnect. `setDrawn` is retained as an
  inert compatibility reducer; it cannot free occupied hands. Movement reads
  `handsFree(ctx, identity)` (true for a game without items). An active main-hand
  weapon is used by `actionIntent`'s primary action without a loadout; otherwise
  the legacy loadout's equipment is used as before. Town NPCs select a real empty
  alternate kit for hand routes; two occupied kits cannot take them.
* `export const kitsOnly = true` in the rules makes drawn kits the only weapons:
  the loadout's equipment never attacks (`actionIntent`) or shoots
  (`shootIntent`), loadout and equipment choices do nothing, and every
  player's `equipment` is `''`, also a player who resumes with a choice made
  before the game turned it on. Whatever can fight is then a drawn kit, so it
  keeps the hands busy for mantling, or bare hands (`fists`). Leave it out and loadouts work as before.
  `kits.test.cjs` resumes such a legacy player.
* Carried items follow their owner into any room they join. Worn items of a
  player who disconnects leave the room view (`scope` `away:HEX`) and come back
  when they return. A new host or a new world replaces only the ground items.
* Views: `items_in_my_room` (ground items and everyone's worn and held items),
  `my_backpack` (only my backpack) and `stance_in_my_room` (each player's
  active kit, drawn state, grip, `twoHanded`, `handsFree` and `blocking`), so
  first- and third-person views agree. The optional `npc_kits_in_my_room` view
  adds selected kit and temporary disarm state for visible NPCs without
  changing existing motion rows.
* An item with `resource` (one a town's ledger counts, see `ledger.ts`) and `stack` (how many units go in one
  place, 1 to 1,000,000) is some of that resource; `hundred` is its worth in trade (`market.ts`). How many units each is of is its row in the `stack` table,
  under the item's own id; an item without a row is one piece. A stack is held in no hand and worn nowhere.
  Whoever picks one up fills the stacks they have first, and what there is no place for stays on the ground.
  `stacks.ts` works each change out whole, so no units are made or lost; views `stacks_in_my_room` and
  `my_stacks` show the numbers to whoever sees the item.
* Unity: `StaticVoidCharacterDriver` draws an NPC that has items from those rows,
  as it does a player, and bare once it has dropped them; an NPC that never had
  any keeps the items its character kind names.
* Unity: the browser adapter subscribes to those views on their own (only when
  the game passes `onItems`; a server without them fails only that query set)
  and sends one item frame per transaction, ids as decimal strings.
  `StaticVoidRoomSession` raises `ItemsChanged` and has `PickUp`, `MoveItem`,
  `DropItem`, `SetKit`, `SetDrawn`, `SetGrip`, `SetBlocking(blocking, facing)`,
  `HoldGuard(held, facing)` (call every frame with the block input: it sends
  the facing again as the player turns and asks again after a reaction broke
  the guard), `TryStance`, `HandsFree` and `Blocking`; with melee blocking,
  `Blocks` and `BlocksChanged` (only when the adapter passes `onBlocks`). With the melee sweep, `Strikes` and
  `StrikesChanged` (only when the adapter passes `onStrikes`); see Combat
  sounds below. For reactions it has `SendBash(sequence,
  facing)`, `Hits`, `TryHit` and `HitsChanged` (only for a game whose adapter
  passes `onHits`); `StaticVoidCharacterDriver` plays a new reaction as the
  rig's `flinch`, `stagger` or `knockdown` clip (a knockdown held for as long
  as it lasts; `hurt` on a rig without them), a landed bash or kick as the
  attacker's `bash` or `kick` (else `attack`), and a raised shield as the
  rig's `block` pose on its arms. `KnockedDown` is true while the server
  holds this player's own knockdown (timed from when it arrived);
  `StaticVoidFirstPerson` then drops the steps it predicted that the server
  hasn't applied, settles on the server's row and sends nothing, held keys
  included, until it ends.
  For the sweep it has `SendSwing(sequence,
  facing, strafe)`, `Swings` and `SwingsChanged` (adapter `onSwings`); a new
  confirmed swing plays as the rig's `swing_rl` or `swing_lr` clip (else
  `attack`), turned through the confirmed arc on the rig's `swingBone`
  (default `spine`; a viewmodel sets its own) with a short recoil and
  recovery. `StaticVoidShots` draws each crescent from its projectile row
  (`StaticVoidCrescentView`, a pale ribbon on the swing's arc at the
  distance it has flown, fading where it stopped). A crescent always
  launches from the hand in a room the view was already showing, even when
  its first row arrives already stopped (a point-blank hit), and a flight
  shorter than `StaticVoidShots.MinimumLaunchSeconds` (0.09 s) is drawn over
  that long at the pace of its bound, so it visibly leaves and travels;
  crescents already over when the view joins aren't replayed. A game draws its own by
  setting `StaticVoidShots.CreateShotFor` to return an object with an
  `IStaticVoidShotView`, which gets the row, its release point, where it is
  now and its direction every frame. A crescent plays no `shoot` clip. `StaticVoidViewModel` plays the local
  player's confirmed swing on the arms, holds the rig's `block` pose while
  the server has the local shield raised, plays `shoot` on a released shot
  (else `attack`, on every character) and adds `blockHit` on top
  (`VoxelCharacter.Jolt`, never the camera) when a raised shield takes a
  strike (a new `blocks_in_my_room` row; `StaticVoidCharacterDriver.BlockConfirmed`
  and `Shot` let a game add its own effects). An item's `pose`/`offPose`
  (character set `items`) names a state held on the arms while it is drawn,
  such as a shield carried low or a bow held ready; `block` plays over it, and a one-shot (a swing, a shot) only on the bones its own clip poses.
  `VoxelCharacter.Bone`, `Socket`, `HeldIn` and `StateTime` let a game draw
  effects that follow the body, a held item or a clip.
  `StaticVoidInventory.Install(itemsJson)` adds the equipment screen to each
  session: ground items drawn where they lie, a pick-up prompt in reach, armour
  slots laid out from the game's JSON, both kits, the backpack, rebindable keys
  (defaults: I screen, E pick up, Q swap kit, V grip, X drop;
  G stays with the playtest goals panel;
  a game's JSON may change them, a player's choice is kept in PlayerPrefs) and
  a placeholder block in hand for each drawn weapon (first person, and on
  other players' capsules, with temporarily disarmed weapons on the back) in games without
  characters; where `StaticVoidCharacters` draws a player or the viewmodel, the
  rig shows held items instead. Where the character set has art for an item
  (its `held` model, else the models its `parts` put on, side by side),
  `StaticVoidItemModels` draws it on the ground (flat side down, a little
  larger than in hand, tilted with the slope and resting on it, on a tower's
  ground floor inside a tower, hidden until its terrain is loaded) and as the
  picture in its equipment-screen slots; items without art keep the coloured
  block and swatch from the items JSON. It raises playtest events `items.pickedUp`,
  `items.equipped`, `items.drawn`, `items.swapped`, `items.dropped`, `items.gained` (more units of
  a resource are carried than before) and
  `items.takenByOther` from server frames only, and no `items.used` until the
  server confirms a swing. A game with usable items lists up to four server slots
  in its JSON as `quickSlots`: `StaticVoidQuickBar` then draws them along the
  bottom of the screen, each with its key (1 to 4 by default), picture, charges,
  how long a charge takes and how long until the next, and the equipment screen
  has a row for them. An item's `kind`, `text`, `charges`, `every`, `cast`
  and `passive` in the JSON are the words of its tooltip there, and change
  nothing the server decides. What is left of a recharge is told from the server's
  own deadline and the server's own clock (`QuickSlots.cs`), so a reload, a
  reconnect or a move between slots never starts it again. A key press only
  raises `StaticVoidQuickBar.Pressed`, with the slot and the very item in it, for the game to
  send; nothing is raised while the equipment screen or a trader's is open, a text field has the
  keyboard, or the game's own `StaticVoidQuickBar.Blocked` says so.
  The slots keep their keys: an action a player had bound to one of them before
  there were quick slots goes back to its own key, or to another of the game's
  that is free (`QuickBindings`). A player can still give a slot another key.
  While the off hand is taken (a populated offhand in the selected kit, or a main weapon
  held in both), usable items are dimmed and marked; a press is still sent, since
  the server has the last word, and its answer is said over the bar
  (`StaticVoidRoomSession.UseAnswered`, then the event `Refused`).
  While an item is used, the item itself is shown in the off hand, of the view
  model and of the character others see, moved by the rig's clip for its motion:
  the states `useDrink`, `useRead`, `useThrow` and `usePlace`, whose `active` is
  the moment of use. The clip runs up to that moment over the cast and on from
  it over the recovery (`UseMotion.cs`), a thrown or put down item leaves the
  hand there, and a broken cast lets go at once. One use is of one very item: a player's own row names its id
  and slot (`item`, `slot`; both "" in other players' and NPCs' rows, since what others carry isn't told), and a row that names
  another, or that item leaving that slot before the moment of use, ends the motion as broken, so a replacement is never
  shown, one of the same kind included (`UseEvents.cs`). Others see the server's own `broken`.
  A character may have two rows, the latest use and the latest worn thing that went off (`trigger`), each with its own `seq`; only the bones the clip poses
  move, so the main hand keeps its weapon. A rig may give the item a socket of its own, `use.l`
  (else the off hand's), and a small item's model may be drawn finer with a `voxel` size of its own. `StaticVoidCharacterDriver.Apply(StaticVoidUseFrame)`
  and `StaticVoidUseSounds.Apply` take the server's rows for it, players and NPCs alike.
  `StaticVoidUseSounds.Install(clips)` plays a game's clips for them: an item's own
  (`potion_ember.use`), else its cue's (`throw.use`, the item's `cue`), else its
  kind's, else nothing, once for each step seen here.
  `StaticVoidTraps` lays each trap this player may know of as its item's art, flat on the ground and
  small until the server's time reaches its `arms`. `StaticVoidFields` draws each ring, line, aura and
  thrown zone, each fog, lamp and light round whoever is `lit` as a plain shape on the floor, its outline where the middle of somebody is just out of the
  server's reach (its radius and half a body, `FieldShape.cs`; of the last three their radius). On a stair or a hillside only the floors
  the server reaches from its height are marked: a strip those less than 1.2 over or under it, the others
  as far as their radius goes up and down as well. The inside of a ring fills in until it goes off, once
  an answer to a use of this player's has told the server's time. `StaticVoidTies` draws each tie as a plain
  straight band between the two it holds. All are there in any game that installs
  its items, one without quick slots too, for what NPCs use. A game's items JSON may give each kind a look of its own, else it is in the item's `color`
  (`"fields": [{"kind": "spot", "color": "#ff6a3c", "edge": 0.12, "line": 0.9, "fill": 0.12}]`; the kinds are
  `spot`, `line`, `aura`, `zone`, `fog`, `lamp` and `glow`, the last for whoever is `lit`, and `tether` for a tie, whose `edge` is how wide it is and `line` how solid). `StaticVoidFields` draws over whatever a game shows for a zone's own shot. None of it makes a sound. The quick bar lists this player's own conditions
  over itself, bad ones first, each with its time left; a game's items JSON names them
  (`"conditions": [{"id": "slowed", "name": "Slowed", "text": "walks at half speed", "bad": true}]`, `Conditions.cs`).
  `NODE_PATH="$STATIC_VOID_SDK_ROOT"
  node network/test-items-bridge.mjs OVERLAY` drives the emitted adapter through
  pick up, wield, draw, swap, drop, the other player's pick up and units on the ground and carried.
  Stacks show how many units they are of, and what has just been gained shows for a moment. For the hint
  to gather, a game's items JSON names `nodes` (`{"objects": [20, 21], "item": "wood", "reach": 1.6}`,
  tile ids of the world's catalog; reach is along the sides and has to be what the server goes by: 1.6, and 2.6 for a
  gold mine), and the game sets `gather` to its key and calls `StaticVoidRoomSession.SendGather(sequence, facing)`.
  The hint names what that stroke is for by the server's own rule (Gathering by hand below). It can't tell that a
  deposit has nothing left just now.
  Where the items JSON names `traders` (`[{"creatures": ["north-fence"], "label": "Fence"}]`), `Install` adds
  `StaticVoidTrading` too: beside one of them a prompt, and on `key` (the game sets it, and `nextSequence` for the action
  sequence) a list of what there is to buy or sell with them, each with its picture, how much there is, how badly
  the town wants it and a button for every lot with its price. `money` names the item paid with (`gold`). It closes by itself
  when either walks off, and shows only what `trade_lines` says, so a price it shows is the server's. `IsOpen` is for the game's
  pointer lock. Its playtest events are `trade.opened`, `trade.bought` and `trade.sold`, the last two once the
  server has moved the gold.

### Changing gear

Every character changes gear through one path (`handled` in `index.ts`), whether
a player asked for it, an NPC took something better or somebody of a town selected
an empty kit for a ladder. What is in its hands before and after says what is
put away and what is brought out; both hands work at once, so a change takes the
longest `stowMicros` of what goes and then the longest `drawMicros` of what
comes. Letting go (`dropItem`) takes no time of its own.

The rows say at once what it now has in hand, but until that time is over its
hands are busy:

* It starts no attack: `readyAt`, which every swing, shot, bash and kick
  asks, whoever's, is not before then. A primary attack pressed meanwhile starts
  as the change ends, like one pressed in a recovery, and one winding up is
  dropped. This is the only rule about attacking while changing gear.
* Its shield is down, and `handsFree` is false, so there is no hand for a
  ledge, a ladder, a mantle or a wall either. Somebody of a town waits at the
  foot of a ladder until theirs are free.
* Changing again never makes it shorter, and neither does dropping what was
  drawn, leaving the room or coming back.

Armour, what is only in the backpack, and an inactive kit change at once.

`gear_in_my_room` has each character's latest change, players and NPCs alike:
`seq` counts them, `kind` is `draw`, `stow` or `swap` for what is in its hands,
`equip` or `unequip` for an item put on or taken off (a weapon in a kit among
them) and `move` for one only moved, picked up, dropped, bought or sold, `item` the one it is about, `other` what
it took the place of and `takes` how long its hands are busy with it, in
microseconds. What somebody else moves about inside their backpack or quick slots has no name.
A refused request makes no change. What an NPC is sent out with and what
somebody drops as they die are not changes of gear.

`gearchange.test.cjs` checks all this through the reducers, with players and a
camp's NPC, two clients, a late joiner and a game without times.

### Usable items and artifacts

A potion, scroll, throwable or device goes in one of four quick slots and is used up a charge at a
time; an artifact is worn and acts by itself on an event. Both are data: the game's world pack
lists them in `usables` (`usables.ts` has the words and refuses one it can't do, `missing(entry)`
says which those are). An entry is one form, how it reaches somebody (`self`, `touch`, `cone`, `bolt`, `lob`,
`lance`, `volley`, `chain`, `seeker`, `returning`, `nova`, `trap`, `coat`, `fan`, `spot`, `line`, `aura`, `tether`), and a list of parts, what it then does (`harm`, `mend`, `push`, `pull`, `lift`,
`burst`, `has`, `cleanse`, `strip`, `steal`, `hand`, `spread`, `revive`, `other`, `user`, `after`, `fell`, `veil`,
`zone`, `halo`, `reveal`, `breach`, `when`, `blink`, `scatter`, `swap`, `fetch`, `anchor`, `leap`, `hook`), one interpreter for all of them (`effects.ts`):

```json
{"id": "healing_draught", "kind": "potion", "charges": 4, "every": 10, "cast": 0.8, "recover": 0.3,
 "ai": "hurt", "form": {"kind": "self", "who": "self"}, "does": [{"do": "mend", "n": 2}]}
```

An empty or missing list changes nothing in a game: no slots, no rows.

* **Who.** Any Character, through the one `perform` (`{act: 'use', ...}` in `character.ts`): a player's
  client asks with `useIntent`, a camp's NPC with something in its quick slots by its own `ai` word.
  The checks are the same (`uses.ts`). Townsfolk don't ask yet.
* **Whom it helps.** What is for `friends` reaches allies, the user where it is a burst or a nova,
  and any player in the room who isn't a foe of the user (`maySupport` in `character.ts`: a faction at
  war, a grudge or a town's anger makes one). A foe gets nothing of it, nor does an NPC that is no
  ally. Nothing for `friends` may hurt or hinder (`harm`, `push`, `pull`, `lift`, `steal`, `hand`, `spread` and every bad
  condition are refused there).
  An NPC still picks only allies to help.
* **Whom an inner part is for.** A `burst`, a `zone` or a `when` may name them (`who`). One that doesn't is for whom the
  part round it is for, all the way out to the form (`within` in `effects.ts`), and that is what the rule on friends
  goes by too. A potion's or an artifact's own area is for foes, and so is what an artifact does round the `other` one,
  unless it says. A halo is always for friends.
* **A free off hand** (`hands` in `items.ts`, `offhandFree`), as the character stands: only the selected
  kit matters. A two-handed weapon or anything in its offhand takes it;
  inactive kits do not occupy the hands. Artifacts don't need one. A refusal costs nothing.
* **One very item.** `useIntent` names the item (`item`) as well as the slot. Another one there,
  of the same kind too, is answered `changed`. One that is moved, swapped or dropped before
  the cast is over breaks the use: no charge of either is spent, and the other is neither used nor shown.
* **When a charge is spent.** As the cast ends and it goes off, whomever it then reaches: a bolt for
  friends that finds nobody to help costs one like a knife that misses.
* **Charges** are one saved time for each item, `usable_charge.full`, when all of them are back;
  they come back one after another. It goes with the item wherever that goes, so leaving, coming back,
  another slot, another owner and a republish change nothing. An item is never used up itself.
  Artifacts that share (`shares`, all that act on `falling`) also keep a time for their wearer, so a
  second one isn't a second life, and any artifact has to be worn 10 s (`worn_since`) first.
* **What it does** goes through what is there already: shots are `projectile` rows, hits
  `hitCharacter`, so guards, allegiance and deaths are those of any other hit. Conditions (`condition`,
  the list in `effects.ts`) are one of a name on a body, the longest and strongest of two, saved.
  Traps (`trap`) belong to who laid them, are set off by a foe, and are at most 6 of one layer and 48 in a room.
  One that `keeps` stays when it is stepped on and gives whoever comes only conditions, anew once less than half of one is left.
* **Who sees a trap.** Its own side always does; a foe, player or NPC, from 2 cells off where it goes off (`TRAP_SEEN`,
  `offTrap` in `uses.ts`). An NPC, of a camp or a town, then walks round it where that is only a few steps longer
  (`stepRound` in `camps.ts`, `roundTraps` in `townsfolk.ts`). One that a camp's
  NPC has turned aside from it knows of for as far again (`shunned` in `index.ts`), or it would pace to and fro at the
  edge of its sight. With no such way it walks on over it, so a trap never shuts anybody in. With a foe it can see within 6 cells it minds the foe and no trap, so it may still be led over one.
* **What lies there.** A `zone` does its `then` to everybody in it every so often, a `halo` takes harm meant for
  friends, a `reveal` shows its user's side who is near. They are the rows a caster's shots leave (`left`, `ward`,
  `omen`), so they are drawn, ended and cleared like those, and a second of one look from the same hands ends the
  first. A `veil` hides its wearer from foes until it strikes. A `breach` does to a town's blocks what a siege
  shot does, by the same rules, and nothing else touches them.
* **`slowed`** walks at half speed with no sprint, players and NPCs alike (`stride`, the least of that and
  loading), and a player's own client foresees it (`StaticVoidRoomSession.LadenPart`).
* **Conditions of moving** (`Ways` in `walk.ts`, `WalkWays` in Unity), for players and NPCs alike, in `stride`, and foreseen by a
  player's own client. `rooted`: no walk or jump, but it may turn, duck, fight and use items; `grounded`: no jump, climb, ledge,
  wallrun or feathering; `asleep`: nothing at all until it is hurt, let go of whatever it held on to; `quick`: walks and crouches
  half as fast again, and no sprint is slower than that; `swift`: one more of the sprint and acceleration skills, or half a walking speed
  more in a game with one sprint speed; `nimble`: loses no speed in a turn; `springy`: jumps twice as high; `feathered`: feathers,
  and `wallborne` wallruns, for as long as it lasts, in a game that has neither too; `ghostly`: through people, never through walls;
  `slippery`: keeps the speed and the way it had, which what it asks for only draws round, by `SLICK_GRIP` (4) cells a second every second, so a walker sets off
  slowly, goes wide in a turn and slides two cells on when it stops: only on its feet, not in the air or crouched, and an NPC that means to stand slides like anybody (`slideOn`), but not while it flinches or strikes, which also ends its slide (`checked`);
  `slight`: as low as when crouched for as long as it is on the ground, at whatever speed it would have standing up. It stands to jump and while jump is held, so it climbs,
  hangs and vaults like anybody, where there is room to stand; crouched on purpose it is as slow as anybody, and an NPC that stands still goes low and up again on the camps' clock (`stoop`).
  `rooted` and `asleep` can't come back until 6 s after they end. `grounded` goes before `feathered` and `wallborne`, and up on a ridable only
  being rooted or asleep counts: it stands. `node network/world/ways.test.cjs` tests how they move, `usables.test.cjs` them in a room.
* **What it leaves for later.** `after` does its `then` to them once `seconds` are over, wherever they are by then, and `fell`
  where they fall, if that is within `seconds`. Both wait as rows of their own (`waiting`), so a republish loses nothing;
  one who falls or leaves has no `after` left. `user` does its `then` to whoever used it, once a use, if it reached anybody at all.
* **Somewhere else at once** (`places.ts`), a player, an NPC or the creature alike. `blink`: up to `n` cells the way the user looks, as far as is
  any good; anybody else goes away from where it reached them. `scatter`: `n` cells some way or other, or a few less. `swap`: they and the user change
  places. `fetch`: beside the user. `anchor`: back to where they were as it began, after `seconds` or at the next use. Nobody is ever put into anything or
  anybody, or where there is no floor within 2 cells of their own height, and `blink`, `scatter` and `fetch` need a clear line to there as well, so uphill a blink
  may be a short one. With no such place nothing happens, and the charge is spent. It goes through `rooted`, but moves nobody who is up on something, braced or steadfast against a
  foe. A client shows a player there and nothing between (`motion.jump`), an NPC as if thrown that far. Whoever falls has no `anchor` left.
* **`leap`** throws them `up` and `out` cells a second, backwards for an `out` below 0. On the way what they press neither turns nor speeds them, a wall takes the speed that is
  lost on it, and a ledge in reach can be caught (`soars` in `walk.ts`, `StaticVoidWalk.Soars` in Unity, foreseen by a player's own client). They come down as from any
  jump, so from high enough it hurts. Somebody `rooted` or `grounded` can't do it to themselves.
* **Conditions passed about.** `steal` takes a good one for the user, `hand` gives them the user's bad ones, `spread`
  puts their bad ones on their side within `radius` too, each with the time it had left.
* **`coat`** is an oil: on the weapon of the selected kit, until its `hits` are used up (`coat`, by the weapon's own
  id). Each hit of that weapon that lands does the oil's `does` as well, a swing's or a shot's. A miss or a hit on a raised shield uses none;
  a scatter shot uses one for each pellet that lands. It is gone with the weapon when that is dropped or handed on, and refused
  (`weapon`) with none there. A shot or a swing is the weapon's it left (`coated_shot`, written as it leaves and gone with the shot):
  changing kits, putting the weapon away or having another of the same kind in hand by the time it lands makes no difference, each of
  two weapons has only what is on itself, and once the weapon is dropped or somebody else's nothing more comes of it. Like everything else it asks for a free off hand; an inactive bow isn't a target for oil.
* **More than one place.** A `fan` is `count` bolts at once, level over `arc` degrees; with `once` they reach nobody twice between them,
  by a hit, by a `burst` round where any of them lands or by one inside of that (`volley`): the bursts of the first landing that reaches
  somebody all do their part, everything after it leaves them out, and a bolt sent back still counts. A `burst` or `spread` that would
  only come later (`after`, `fell`) is refused beside it. A `spot` is a ring on the floor where its user aims, up to `range` off, which
  goes off after `delay` on whoever stands in it then. A `line` lies across the way they look, `length` long or as far as there is room, and does its part to whoever comes onto it,
  again only once they have left it. An `aura` goes with its user and does its part every `every` seconds. The last three are rows of
  their own (`field`), so a republish keeps them; a new line or aura of one item takes the place of its user's old one, an aura ends as
  its user falls, and all of them go when their user leaves. NPCs keep off a foe's `spot`, `line` and `zone` as off its traps
  (`snares` in `uses.ts`): from as far off as they look ahead, on their own floor only (by its height in the world, up or down a hill too), not with a foe near, and through it where there is no short way round.
* **Shots that turn.** Whoever draws a shot goes by its straight way, or its fall, so one that turns is a row of such shots, each a leg from where
  the last one left off (`course`, `flights.ts`; `leg` in `index.ts`): no client needs to know. A `chain` goes from the first it meets to the
  nearest other within `jump` that it can see, `count` of them in all and nobody twice. A `seeker` turns after the nearest it can see, or with
  `seeks` that many degrees a second at most after the one nearest to its way. Both go only for a foe or somebody hostile, or for friends only for an ally, never for a
  mount or somebody veiled, one who goes unseen on the way included (`seeks` in `uses.ts`); whoever else a shot may hit, a neutral player for a friend's too, only gets it by standing in the way. `returning` goes out to its `range` or a wall and home to wherever its user is by then: each way it does its part to
  1 + `through` bodies and goes past the rest; with nobody to catch it, it is gone. Its `curve` is kept for whoever will draw it: so far nothing sends or draws it, so it looks as straight as it flies. A `lob` with `bounces` does its part where it lands and
  goes on from there so many times, as long as its `range` lasts, unless it hit somebody; with `once` to nobody twice. One with `sticks` stays on what it hits, body or wall, and does all of its part
  so many seconds later wherever that is, once: what is for a body to the one it is on, unless they fell or left meanwhile, and then what goes off round it. A `hook` pulls the user off their feet to where the shot stops, or turns, not while `rooted` or `grounded`.
  Sent back (`mirrored`), any of them flies on straight, and a guard ends it.
* **A `volley`** is `count` bolts 0.2 seconds apart for one charge, all the way its user looked, from wherever they are by then (`barrage`). Whoever is down, thrown, asleep or gone sends no more.
* **A `tether`** ties its user to one other for `seconds`: whoever is nearest to where they aim, within 30 degrees and `reach`, in their sight
  (`ties` in `uses.ts`). It does its part to the one tied every `every` seconds, 1 if it says nothing (`tugs`): harm from it is steady, and a condition it gives holds
  until the next turn. A `when` with `far` in it sees to whoever is at the end of it. It breaks more than 4 cells past `reach`, out of sight, as either falls or leaves, or by another
  of the same item; walls, wards and the friends' rule are as for any other form. With nobody there the charge is spent all the same. It is a row of `field`, so a republish keeps it.
  Only a tie gives the condition `linked`, and it is over at once with that tie (`looses`): whoever ties them takes half of each hit on its bearer, and the odd one; never of steady harm, nor of a hit by a friend of theirs, and it goes no further than that one.
* **`raise`** puts up blocks for `seconds` (`conjured.ts`), of the pack's `conjured: {block, ramp}`, in a game with towns: a `wall` five wide and four high across the aim, a `ring`
  of eight posts, a `pillar` one or two cells ahead, a `dome` three high and open to the sky, `steps` up to a landing, or a `bridge` with a ramp at each end. Once in an entry, on a `self` or a `spot`; a wall and a bridge
  only on a spot. They hold people up and stop shots by the rules a town's blocks go by, and clients get them in the same two views (the work `conjured`, of no town), so nothing new draws them. But no town owns, counts, repairs or pays for
  them, breaking one earns nothing and angers nobody, and anybody at all breaks a block in three blows, with what stands on it. They stand on open ground only: never in or within two cells of a town, tower, outpost or stump, over deep water,
  within four cells of where people arrive, on one another, or in a cell that any body is in or over. A cell that is taken is left out; steps and a bridge need their middle row whole. With no room at all the use is refused (`place`) and costs nothing; if the room goes during the
  delay of a spot, the charge is spent. Three for each user and 24 in a room, the oldest go first. A town that comes to build there has the ground. When their time is up, all goes at once: whoever is on them falls from there, and traps and areas that lay on them lie on the ground. Those a saved room has standing when a game stops raising any last out their time, to touch and to see; if the pack no longer has their blocks, they are gone for both at once.
* **`decoy`** leaves a likeness of its user for `seconds` 1 to 60 (`likeness.ts`): it `stand`s, `run`s the way they looked, round what is in its way and never over an edge, or goes for foes in reach and
  strikes at them (`fight`), which hurts nobody. Once in an entry, right inside `does`, on a `self`, a `spot` or a `lob` that doesn't bounce. It is an NPC like any other, with the user's side, looks and weapon in hand, but it has nothing
  on it, any hit at all ends it, and nobody has hurt or killed anyone by that: no loot, grudge or credit. It stands to everyone as its user does, except that it can't be helped. An AI that could mind either minds it and not its user, as long as it sees it and is within
  16 cells of that AI and the user isn't within 2: camps, townsfolk and the room's creature. A town isn't called out by one. One for each user, a new one takes the old one's place, and it goes as they fall or leave. With no room
  for it a use is refused (`place`) and costs nothing; a thrown one that finds none leaves nothing. Clients get it as an NPC, and whose it is in `likenesses_in_my_room`: `StaticVoidRoomSession.LikenessesChanged`. A person's is drawn
  as a person and wears and holds what they do, an NPC's what that NPC does; an older client draws a person's as the game's default NPC.
* **`noise`** gives every foe within `radius` 1 to 32, and 8 up or down, who is an AI a place to go and look at for 12 seconds, once it sees nobody to fight. A camp's goes there; a town's goes no further than the ground it holds, a guard
  no further than its post's, and a raid under way isn't turned. Once within 2 cells it has seen all there is. Nothing is heard by players: it has no sound of its own.
* **`call`** has one of the pack's `callings` fight beside its user for `seconds` 1 to 60 (`called.ts`): `{kind, creature, equipment, health?, pace?, rest?, skills?, wallrun?, stays?}`, as in a camp's wave, up to 32, each `kind` its own; one that `stays` never leaves where it was put, such as a post that shoots.
  Once in an entry, right inside `does`, on a `self` or a `spot`; a kind the pack doesn't have is refused as the module loads. It has the row, body and mind of a camp's member, so it walks, swings, shoots, is hit and falls by the same rules.
  It stands to everyone as its caller does, and what it does is its caller's doing: scores, grudges and quarrels are theirs, also for a shot of its that lands once it is gone. It goes for its caller's foes and whatever is hostile within 16 cells of either of them, and for whoever has come to blows
  with one of the two in the last 8 seconds, though one that shoots leaves neutral players alone, as any shot does. With nobody to fight it keeps within 3 cells of its caller. Its side's help reaches it. Nobody has anything for felling it: no loot, score,
  grudge or artifact's turn. A town isn't called out by one. One for each user, a new one takes the old one's place, and it goes with its time, or as its caller falls or leaves. With no room for it a use is refused (`place`) and costs nothing; if the room goes
  during the delay of a spot, the charge is spent. An AI calls one with a foe there, and not while it has one. Clients get it as an NPC, by its `creature`. In a saved room that goes on in a game without its `kind`, it is gone at once.
* **`taunt` and `quit`** work on whom an AI goes for: a camp's, a town's or an item's fighter, or the room's creature; a player keeps their own mind. For foes only, for `seconds` 0.5 to 60. `taunt`: it goes for the user before
  anybody else it would fight, as far as it may go at all: a guard no further than its post, and somebody who isn't its foe has no use of one. Whom it can't see it doesn't go for, taunted or maddened as it may be: until it sees the user again, it is anybody else. `quit`: it has forgotten whomever it is after as it is reached and picks among the others,
  until that one harms it again. A later one of either goes before the other for that person. They are the conditions `taunted` and `forgetful`, which only these two parts give: nothing cleanses, steals, hands on or spreads them.
* **`fog` and `lamp`** lie on the floor where they are laid for `seconds` 1 to 60, up to `radius` 8 and 16, and do nothing to anybody (`hangs` and `fieldTurn` in `uses.ts`). Whoever is in a `fog`, anybody's, at any height, can't be found there by a foe
  who is outside of that one: no AI goes for them, no `seeker` or `chain` turns after them, and a player isn't sent an NPC that is in it (`sightIn`), as with a `veil`; players are always sent. `marked`, a `reveal` and one who sees far undo it, and what is sent in there by hand lands.
  The room's creature is nobody's foe, and still goes after nobody in a fog that it isn't in, a taunter included.
  Within the fog, and out of it, everybody sees as ever. A `lamp`, and the condition `lit`, which is 6 cells round whoever has it, are light to look at and nothing else: they hide, show and draw nobody. Each bolt of a `volley` may leave a `lamp`.
  Whatever a game's items are by then, those a saved room has last out their time.
* **`maddened`** turns its bearer on their own side too (`mayRave`): their blows, shots and what they use land on friends as on foes, and an AI goes for whoever is nearest, player or NPC, though not a ridable or whoever is friendly to all. The room's creature goes there too, though it still strikes only back at a player.
  What only that let them hit, or threw somebody against another, is held against nobody: no grudge, score, anger or reputation, no artifact of a kill, and nobody calls for help over it. Their help still goes to their friends.
* **Conditions of a fight.** `bleeding` costs 1 for every 8 cells its bearer walks, never for being thrown; `exposed`: no ward or shell
  takes anything for them; `dulled`: their next hit does no harm; `clumsy`: half as long again to wind up and recover, whatever they
  do; `cowed`: they can't hurt whoever did it to them; `charged`: a hit on them does 1 to the nearest of their side within 3 cells;
  `hushed`: nobody's AI notices them from beyond 7 cells, and every client leaves out the sounds they make themselves: steps, slides,
  falls, gear, uses and the swing itself (`Conditions.Hushed`, from `conditions_in_my_room`), never a blow where it lands. It only
  leaves out, nothing is played in their place; an artifact's `while` has no row there, so from one it is the AI's part alone. `dazed`: nobody further off than 4 is there for them, for an AI as
  it looks for foes, for a player in what they are sent of a world with towns (`sees` in `index.ts`, as for a veil).
* **Conditions that turn or add.** `arrowproof` stops the next 2 shots of foes dead, a shot's own `burst` still going off there;
  `mirrored` sends the next one back, as its bearer's. `surefooted`: no landing hurts; `clearheaded`: no bad condition takes hold;
  `unyielding`: health stays at 1 or more; `piercing` and `sweeping`: a weapon's hits go through 1 body more, a swing has 2 more Cleave;
  `hasty`: two thirds of the time to wind up and recover; `leeching`: every second blow that harms mends 1; `thorny`: a blow from close
  by costs its striker 1; `farsighted`: its side sees everybody within 10 cells; `primed`: the next scroll has no wind-up. A bad one,
  `disarmed`, puts away what they hold until it is over; they still have their fists.
* **`when` and `if`** ask something of somebody first: `hurt`, `airborne`, `alone`, `unaware` (an NPC after nobody), `far` (over 8 cells off), a condition's name, `{"healthAtMost": 1}`
  and so on (`Test` in `usables.ts`). `ends` uses the condition up. An artifact whose `if` isn't so stays ready.
* **`while`** in place of `on` gives an artifact's wearer good conditions for exactly as long as it is worn, with both
  hands full too. They have no row and no end, so nothing strips them, and no client is told of them but the wearer's own of those of moving,
  with an `until` of 0 (`worn_ways`, `conditions_in_my_room`), which no list of conditions shows.
  `recharge` there has a charge of one kind of item (`what`) back sooner by a part of its time (`by`, at most half for all it wears).
  `reach` there picks things up from further off by a part (`by`, 0.1 to 2) of `reachCells`; its wearer's client is told so as `reach` in `conditions_in_my_room`, with `left` the percent: the sum of what they wear in whole hundredths, which is also what the server goes by.
  An `if` of `blocking` is a shield held up, and of `duel` exactly one living foe within six cells.
* **What an artifact answers** (`on`): `struck` by somebody (not a fall, a burn or itself) or having `blocked` a strike with a shield,
  either narrowed by `cause` to a `strike` or a `shot`; a `hit` of its weapon that got there, a `shotHit`, a `thrownHit`, a `bashed`
  or a `felled`; `low`, down to 1; `afflicted` by a bad condition; `gaveHealth` to somebody else; `drank` or `usedScroll`, once that went off;
  a `landing` that hurts; `falling`. Its wearer's own movement: `juked`, a turn of 60 to 120 degrees at a sprint on the ground; `airJump`, a fresh press
  of Space in the air with nothing to jump off, which their client foresees nothing of; `still`, once they have stood in one place for `seconds` by the clock, which a step or a
  blow begins again (`stood`), and again whenever its cooldown is over. An `if` of `sprinted` is six cells at a sprint in one go, at most two seconds ago (`run_up`). What an artifact does sets off no other, and no shield takes a shot, so `blocked` by one is refused.
* **What only an artifact does.** `absorb` takes the whole of the hit or the landing it answers: after wards and shells, no harm, and nobody is
  thrown. `linger`, on `falling`, keeps its wearer at 1 health for `seconds`, past hurting and mending (`lingering`, a condition nothing
  else gives or ends); then they go down by whoever struck that blow, unless a hit of their own hurt somebody first. `refund` has charges back:
  `seconds` of the wait of the very item that was thrown (`this`), if whoever threw it still has it in the slot it was thrown from as it
  lands, and of no other like it, or `charges` for all in the quick slots (`quick`), never more than are missing.
  `takeFor`, on `friendFalling`, takes the hit that would have a friend within `radius` cells down: the friend isn't hurt at all, and the nearest wearer with more
  health than the hit costs loses that much, past their armor, and past a ward, a shell or `unburnt` of their own. `radius` is measured up and down too. Only somebody's blow, as for `struck`.
  `most` on a `burst` keeps it to the nearest few it would do something for, and `who` `others` is friends without the user.
* **To clients**: `my_charges` (max, seconds and the saved time), `my_use` (the answer to the last
  request, "" when it was taken), `uses_in_my_room` (who uses which kind, with which motion, its cast and
  recovery, `broken` when it was; an artifact that went off has a row of its own with the phase `trigger`),
  `conditions_in_my_room`, `traps_in_my_room`, `fields_in_my_room` (rings, lines and auras, and the zones that lie where something stopped, each with
  how far it reaches; an aura is wherever `who` is), `ties_in_my_room` (each tie between two that are both seen: `who`, `other`, the item and until when). Which very item it was and in which slot only its own player is told.
  The adapter subscribes to each by itself and only for a client that asks (`onCharges` and so on), so
  a server without them costs a client nothing.
* **In Unity** `StaticVoidRoomSession.SendUse(sequence, slot, itemId, aim)` asks, with the slot and item of
  `StaticVoidQuickBar.Pressed`, and `ChargesChanged`, `UseAnswered`, `UsesChanged`, `ConditionsChanged`,
  `TrapsChanged`, `FieldsChanged` and `TiesChanged` are those views. The quick bar, `StaticVoidTraps`, `StaticVoidFields`, `StaticVoidTies`, `StaticVoidUseSounds` and the characters listen by themselves; a game only sends.

`node usables.test.cjs` plays it with two players and an NPC: every refusal, the swap during a cast,
leaving and coming back, dropping and picking up, a republish, traps, zones, halos, veils, shots that turn, what is worn, and getting up once.
`node towns-traps.test.cjs` lays traps on the ways of a town's folk, who go round them and build on.
`node towns-cooldowns.test.cjs` takes a half used potion and an artifact at rest through a town: sold to the fence,
bought back by somebody else, over a republish, fallen with an NPC and fetched by the custodian. Only time fills them.
`NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/test-usables-bridge.mjs OVERLAY` drives the emitted adapter.
`bash tools/world/session.sh` (Mono and a C compiler; `check.sh` runs it too) runs the real `StaticVoidRoomSession`
as a WebGL build compiles it: the exact item, slot and number a use asks for, another room's frames left
alone, and everything gone and told again over a room change or a lost connection.
`node conjured.test.cjs` does so with raised blocks, for a player and a townsperson, in a saved room that goes on in a game without any, and with a town at work around them.
`node likeness.test.cjs` does so with likenesses and noises, for a player and a townsperson, before a camp's, a town's and the room's creature, and in a saved room that goes on in a game without any.
`node called.test.cjs` does so with those an item calls, for a player and a townsperson: whom they fight, whose doing it is, and a saved room that goes on in a game without any.
`node turned.test.cjs` does so with what changes whom somebody goes for: a camp's fighter, a town's, one an item called, the room's creature and a player, taunted, made to forget and maddened.

## Ownership and protocol

* Server: `terrain.ts` samples a seeded gradient field in integer X/Z cells.
  Scale is cells per lattice interval; amplitude is a height multiplier.
  Samples round to millimetres. `structures.ts` tests one anchor per root rule
  per chunk against rarity, height and max cardinal rise. Higher seeded local
  priority wins inclusive square overlaps, independently of resident chunks.
  A losing candidate may still suppress another; gaps are intentional.
* `survey.ts` runs a game's **world pack** through the generators. The pack is
  data only (see below). Each room starts on a seed from the pack; a child
  inherits turns (one turn maps X,Z to -Z,X) and a slot-derived seed; its
  footprint must fit inside its parent. Declaration order breaks sibling
  conflicts. Cycles, depth and placement count are bounded. Structure
  placement and building layout are separate steps: `structures.ts` decides
  where a structure goes, then `building.ts` lays out a building there with
  `wfc.ts`, a reusable seeded wave function collapse solver.
* Root anchors and final cells each have one half-open owner. Planning includes
  a halo, so a house from a neighbouring village appears in its own cell's chunk.
  Format 2: room and chunk address, catalog SHA-256, the room's current seed,
  33×33 row-major heights in metres (index z*33+x), `{id,x,z,turns}` per
  placed tile, and `regions`: the bounds of each WFC building that touches
  the chunk (`{name,kind,minX,minZ,maxX,maxZ}`, inclusive cells), so a client
  can tell when a player is inside one. X,Z are absolute world cells; each
  chunk owns 32×32 cells. No object transforms, child relationships or rule
  data are needed by the receiver.
* Both sides consume the same tile catalog bytes; the engine's sample is
  `Samples~/WorldSurvey/Tiles.json` (IDs 101–103 houses, 20 tree, 21 shrub,
  30 wreck, 40 floor). A game passes its own with `STATIC_VOID_CATALOG`. Boxes are
  centred horizontally on the tile; base is an offset from its height sample.
  Format or asset hash mismatch rejects the frame. Independent objects and doors
  aren't part of the protocol; dropped items have their own table (above).
* Players walk continuously; the world stays on the cell grid. A player is
  a square of half-width 0.3 cells that slides along solid cells
  (`walk.ts`). `walkIntent({sequence,mx,mz})` is one 50 ms tick: a
  world-frame direction (x east, z north) scaled to 1000, longer input
  normalized, so diagonals are no faster. 4 cells per second at full input.
  Sequences must increase; an older one is ignored. Each player has a 500 ms
  budget of ticks ahead of the server clock, refilled at 102% of real time; a
  tick over budget, or from a downed player, is consumed without moving.
  Positions are kept on a 1/4096 grid in the private `motion` table and shown
  to the room by `motion_in_my_room` (x, z, last applied sequence, and a
  `jump` counter that changes on a teleport: next world, recover, resume).
  The player's integer cell (`player`, `explorer`, `my_position`) is always
  the cell under that position, so windows, goals, combat and resume work on
  cells as before. Collision is the server's: solid tile footprints (X/Z half
  extents swapped on odd turns), then everybody's bodies. Unknown
  terrain holds: a cell is solid until every chunk that could hold a footprint
  over it (within the catalog's widest solid half extent, `reach`) has a row,
  so a walker waits at a seam whose chunk is still pending and walks on the
  tick after it arrives (`walk.ts held`). No gravity or slopes: height is the triangulated
  ground under the position. Characters block each other
  ([Bodies](#bodies-characters-are-solid)).
* The Unity client (`StaticVoidFirstPerson`) predicts its own player with the
  same steps (`StaticVoidWalk.cs`, checked against `walk.ts` by
  `tools/world/WalkParity.cs`), keeps unapplied inputs and replays them from
  each motion row, and fades small corrections out instead of snapping. It
  applies the same hold-until-loaded rule to the chunks its window holds
  (`StaticVoidWalk.Held`, from `StreamedWorld.IsSolid`), and keeps off the other
  living players and NPCs, where the server last had them. Other players are
  drawn 100 ms behind their motion rows.
* Jump and crouch: `stepIntent({sequence,mx,mz,act})` is the same tick with
  an action byte (1 = jump, 2 = crouch, 4 = jump held, 8 = sprint and wallrun,
  64 = looking away from the ledge held, sent with a jump; anything else is refused). A grounded,
  standing walker that sends jump leaves the floor at 7.5 cells/s under 20
  cells/s² gravity (falls capped at 20 cells/s), so the feet top out about
  1.22 cells up: a one-cube step can be jumped, a two-cube wall can't.
  Holding jump in the air doesn't jump again; a character with the `feather`
  skill falls slower while it does (above). In the air the walker keeps
  its horizontal input, solid cells and tower walls still block, a ceiling
  stops the head and starts the fall, and it lands on the first floor under
  its feet; from a floor it falls by a jump or over an edge (Edges, below).
  Crouch is for the ground: it lowers the body from 1.8 to 0.9 cells and halves
  the step, can't jump, and stays crouched under anything lower than a standing
  body; releasing it stands up once there is room. In the air (a jump, a fall, a
  wallrun, feathering) nobody crouches, player or NPC: the key doesn't change the
  body, its height or its speed, only that the hands take hold of nothing while
  it is held, and it is crouched on the tick it lands. Whoever goes
  over an edge crouched stands up in that same tick, or, under something lower
  than a standing body, as soon as there is room; it is never put inside
  anything. Hanging from an edge gone over that way is the exception (Ledge hang,
  below). `crouch.test.cjs` checks it: every kind of flight with the key and
  without, low ceilings and slots, hangs, ladders, somebody else's head, random
  walls, and a player and an NPC through the reducers. The motion row adds `vy`
  (vertical speed) and `crouch`, so other players see both. `walkIntent` is
  the same tick with no action (stand up when there's room, keep falling).
  The Unity client predicts this with `StaticVoidWalk.Move` (Space jumps,
  Left Ctrl or C crouches, either Shift sprints and wallruns) and `WalkParity`
  checks it against `walk.ts move`
  over the cases in `jump.test.cjs` and wandering ticks in the real tower.
* Ground slide (`walk.ts` `skids`): crouch pressed by somebody who stands and is
  on the move doesn't stop them. Crouched, they slide on the way they were going,
  as fast as they were, walking or sprinting, and lose 6 cells/s of it every
  second (`SLIDE_BRAKE`): 1.4 cells off a walk, 12 off a player's fastest sprint
  of 12 cells/s. How they were going is what their last tick really did
  (`moved`), not what is asked for as crouch is pressed. With the other keys let
  go of or changed on that very tick they slide on all the same; along a wall
  they go on along it; and whoever got nowhere against one, stands, or sets off
  only on that tick just crouches. Nothing they press or look at turns it, speeds
  it up or holds it up. Letting go of crouch ends it, on their feet where there is
  room, and so does coming to rest: with the key still held they are crouched like
  anybody else. A wall ahead ends it at once, one along the way takes the speed
  that is lost on it, and at an edge they let themselves down into the hang with
  free hands, or go off it. Still held from the air, crouch only crouches. It is
  the same tick for players, NPCs and the client's prediction (`run`). Its speed
  and way are kept as a sprint's are, in `rush` and `my_sprint`. Those of the last
  tick on their feet have a private table and a view of their own, `momentum` and
  `my_momentum`: whoever walks or sprints has a row there, and a client that stops
  sends one tick more to say so. A client from before that view is corrected while it
  slides, and a server from before it has nobody slide.
  Everybody sees and hears a slide by `ride` 3. It is no sprint: attacks wait for
  the recovery of the sprint before it and no longer. A knockdown ends it.
  `skid.test.cjs` checks it.
* Edges (`walk.ts` `STEP_OFF`): walking or sprinting goes over an edge when the
  next surface is one cube below the feet or less, exactly one included, and
  stops at the edge for anything deeper. It is the real height between the two
  surfaces: a slab, a ramp, the ground a tower stands on and open terrain beside
  it all count by where their tops are, in loaded chunks and across their seams
  alike. Nothing puts the walker down there: it leaves the edge into the
  ordinary fall (grip 14 on the way), against every wall and ceiling, and until it
  lands it isn't carried past the far edge of what it is coming down on if that
  is deeper again. Holding crouch goes over any edge. With free hands and room
  for the body under it that lowers the walker into a hang from the edge it left
  (Ledge hang, below), and otherwise it is a fall. NPCs move by the same rule: a
  route walks down one cube, and where it goes down more the NPC leaps, as before.
  `stepdown.test.cjs` checks it at every speed: the exact limit and 1/4096 more,
  no floor at all, stairs, corners, seams, hangs, falls and seeded wandering.
* Rising land (`walk.ts` `meets`): beside something built a height in the air is
  a real one, so open land that rises on the way can come up to the feet. It
  carries them from there: whoever falls lands on it, and whoever still rises
  goes on up from it. Where there is no room for the body over it they stop
  short. `rising-ground.test.cjs` checks it.
* Low overhangs (`walk.ts` `bows`): a body leans over the cells beside it, so
  open land that goes up can carry its head into something that hangs there. On
  foot and in the air it stops where its head still fits, and can slide along
  or go back. A door with room to stand in is gone in at as before, and nobody
  is held by what they are in already. `low-overhang.test.cjs` checks it.
* Mantle: in the air, holding jump (act 4, sent every tick it is held) while
  pushing into a tower wall pulls the walker up onto the ledge, if the top is
  at most 2 cells over its feet, its hands are free (no weapon drawn; the
  stance row's `hands_free`), it isn't crouched, and the standing body fits
  on the ledge and on the way up. With the jump's 1.22 that reaches a
  three-cube wall and never a four-cube one (a wallrun, above, with jump held too,
  reaches that, and so does feathering, above). It never happens without holding
  jump while rising, and never from the ground (falling past a ledge, or rising past one the hands can hold
  with room to hang from it, catches it and hangs instead, below: that takes a new press to climb). One with
  room on top but no hold in the hands' way, such as a block two cubes high or a slope they can't reach the
  edge of, is gone up by the same press of jump, held. The walker rises at 5 cells/s to the top,
  then steps across at walking speed to stand just past the edge, ignoring
  input until it stands; one that loses its ledge, or whose hands become
  busy on the way, falls and can't mantle again until it lands. While a
  player mantles, the server refuses `setKit` and `moveItem`
  changes that would fill their hands (an empty set can still be selected). The motion row adds `grip` (0 nothing, 1 to 4
  mantling toward +x, -x, +z, -z, 5 spent, 6 to 9 climbing, 10 to 13 hanging,
  14 falling off a small edge, 15 and up letting go of a ledge; a climber who has let go of jump has 16 more for
  each tick it still holds on), and the shot eye follows it.
  `StaticVoidWalk.Move` predicts it with the same hands (`HandsFree`), and
  `WalkParity` checks the mantle cases and wandering among one- to four-cube
  walls in `jump.test.cjs`.
* Climbing tagged faces: pushing into a block's climbable face (catalog
  `climb`) with jump held climbs it, from the floor or caught in the air, if
  the hands are free and the walker isn't crouched. It rises at 3 cells/s in
  place against the face (grip 6 to 9, toward +x, -x, +z, -z) as long as the
  tagged surface goes on over the body, through tagged blocks stacked on each
  other, and stops a cube under the surface's top or at a ceiling over its
  own cells. Once a ledge is in mantle reach with room for the standing body,
  the climb tops out as a mantle, with the mantle's headroom checks, so a
  tagged wall of any height can be climbed and a blocked top never can.
  Pushing any other way, crouching or busy hands let go: the walker falls, spent,
  and can't grab again until it lands. Releasing jump does too, but `LOOSE` ticks later (4, a fifth of
  a second), still on the face till then. A fresh press of jump, in that time or
  any other while climbing, leaps off (below). Untagged walls
  keep the jump-plus-mantle limit of three cubes (without a wallrun or
  feathering). The same hands rule holds as for a mantle (no drawing while
  climbing), and `StaticVoidWalk.Move` predicts it. `climb.test.cjs` checks a five-cube tagged wall beside a plain
  one, letting go, blocked tops, ceilings, stacked and ending surfaces, the
  tower's outer wall and wandering among tagged and plain walls, and
  `WalkParity` checks its cases.
* Ledge hang: falling past a ledge in reach of the hands (2 cells over the
  feet, so a jump catches a three-cube ledge and never a four), in any
  direction the walker touches a wall, catches it and hangs (grip 10 to 13,
  toward +x, -x, +z, -z) if the hands are free, the walker isn't ducking, the
  ledge has half a cube of room over it and the hanging body fits under it,
  clear of the floor. Catching needs no held jump, and one held through the
  catch does nothing: the walker settles into the hang, whether it jumped,
  feathered, wallran or climbed there, until jump is let go and pressed again.
  That press, with nothing to push off from (below), pulls up at 5 cells/s for as
  long as it is held; releasing it before the feet reach the ledge
  lowers the walker back to the hang (a peek), and reaching the ledge with
  room to stand commits to the mantle's step across (on a top that slopes, held by
  its edge, up or down the slope to where it stands). With no room on top the
  pull only peeks a cube under the ledge, and a ceiling over the walker caps
  it. Ducking lets go, and the hands are free for the next ledge on the way
  down (below); busy hands let go too, and leave the walker spent until it
  lands. Hanging gives back all that standing on the ground does: wallrunning and
  feathering time, the count of leaps, and what a fall has come to. A walker that crouched off an edge is lowered
  at the same 5 cells/s into the hang it would have caught there, crouched until
  crouch is released: that press doesn't let go, the next one does. That goes by
  the key alone. Released under something too low to stand up beneath, on the way
  down, the walker stays crouched until it is clear of that (its grip has 16 more
  meanwhile), and a new press lets go all the same. A fresh press of jump with
  something to push off from leaps off (below).
  Climbing a
  tagged face to a ledge with room to hang enters the same hang, so at
  a ladder's top jump has to be pressed again; a short climb with no room under the hang
  still tops out as a mantle. The hands rule is the mantle's (no drawing
  while hanging). `StaticVoidWalk.Move` predicts it, `ledge.test.cjs` checks
  catching off a jump and off an edge, three-, four- and two-cube walls,
  pulls, peeks, capped tops, roofs, ducking, drawn weapons, ladder tops, the
  tower's storeys and seeded wandering, and `WalkParity` checks its cases.
* From ledge to ledge: a walker that ducks out of a hang catches the next ledge
  it falls, slides or wallruns past, whether or not that duck is still held
  (held, it goes on holding the new one, and the next press lets go of that). It
  never goes back on the ledge it let go before that is behind it: until its
  hands are under it or it is out of reach, only a lower one will do (its grip is
  15 and 16 for each way to that ledge meanwhile, 80 more while that duck is
  held). A duck begun in the air passes them all, as ever.
* Along a ledge: hanging still, pushing along it goes that way at 2 cells/s,
  hands a quarter of a cell either side, as far as the ledge goes on at that
  height with room over it and for the body under it. At the end of the block it goes round
  an outside corner where the next side can be held, and in an inside corner
  over to the ledge of the wall it comes up to. The view comes round with it, so the same
  key goes on. It isn't grounded there: it can't crouch, and draws nothing.
* Jumping out of a hang: only with something to push off from, a solid block or
  the ground right under the cube of the one held. Where the walker is going picks
  it, or with no way pressed where it looks, and it comes with the press (act 16, 32, 64: `facing` in `walk.ts`): at the
  ledge, or steeply up, an ordinary jump straight up; away from it, straight out
  and down like off a wallslide; along it, up and that way along the wall. At
  the edge of a thin floor with nothing over or under its cube there is nothing
  to push off from but also nothing ahead: looking at it swings forward under the
  floor. After any of them the hands are free, and jump held on after the one
  straight up goes on up onto the ledge it left, where there is room to stand. `chain.test.cjs` checks these three, with seeded wandering
  over blocks, floors and corners that never puts a walker in anything solid or back
  on the ledge it let go, and `WalkParity` checks its cases.
* Leaping off what is held: a climber's fresh jump, or one in a hang looking away, goes
  straight out from the wall, whichever way a climber looks or pushes. It is the
  wallslide's leap (`pushOff`), with a game's own `walljump` numbers if it has
  them and otherwise the usual 6 cells/s out for 6 ticks, falling from rest, and
  collision stops it like any other move. After a climb the hands are spent until it lands, so
  it can't grab the wall again, and it uses no wallrun time. The press that starts
  a climb never leaps. With no room for its first tick, or somebody there, it isn't
  made and the walker climbs on or pulls up. The leap counts in the same `leaps`
  as one off a wall, so everybody hears and sees it alike. NPCs go by the same
  rule from the same act byte. `holdleap.test.cjs` checks it, for a player and an
  NPC through the reducers too, and `WalkParity` checks its cases.
* The original cardinal step, `moveIntent({dx,dy})`, still works, one cell per
  100 ms, and puts the player at the cell centre. The client uses it only
  against a server that sends no motion rows. The browser adapter subscribes
  to `motion_in_my_room` separately from players and entities, so a world
  server from before walking fails only that subscription: admission, terrain
  and cell steps still work (`network/test-move-refusal.mjs` with that
  module's build).
* Private residency is the union of 3×3 windows, at most four identities per
  room, 36 rows a room. Creation budget: nine per join, three per crossing.
  A step cannot request arbitrary coordinates. Eviction follows movement and
  disconnect. Finite precision guard: ±9,999,800 cells, not a pregenerated map.
  The two rooms are disposable Host/Join fixtures, not access-controlled lobbies.
  A game may ask for a third, for tests ([The playtest room](#the-playtest-room)).

## The playtest room

`"playtest": ["DATABASE_IDENTITY"]` in the world pack adds a room, `playtest`,
for trying a running server without touching what its players have in alpha and
beta. It names the databases that have the room, by the public identity that
`spacetime publish` prints (64 hex digits, not a credential). The server reads
which database it runs in from SpacetimeDB, so one and the same module opens the
room in staging and refuses it in production, in a desktop app's own server and
in any other database, whatever a client sends. A refused join is refused like
one to an unknown room. A database that is deleted and made anew has another
identity, and no playtest room until the pack names it. The server alone decides
this; a page that asks for the room is only a page.

It goes through the same reducers, clocks and views as the others, on alpha's
ground. Four things differ:

* Nobody hosts it. Whoever comes first makes it, whether they ask to host or
  join, and everyone after joins what is there, up to four. Opening it never
  resets it.
* Nobody crosses. Whoever has gear or a saved place in alpha or beta is refused
  here, and the other way round, so neither can be lost to the other.
* Each side has its own list of 64 saved places.
* It clears itself away: once nobody is in it and nobody who left can still come
  back (ten minutes), its own timer deletes every row of it, its players' gear
  included, and stops. Somebody whose connection went quiet for 90 seconds counts
  as having left. That code reads and deletes rows of this room only; alpha and
  beta are never cleared by it.

A web page opens it with `?online=playtest`, if the game's route says so
(`BrowserRoute`, `playtest: true`); the desktop app has no such page. Everybody
uses the same address. The page keeps its player in the tab (`sessionStorage`):
a reload is the same player, another tab is another one, and the player this
browser plays the game with is neither read nor changed. A *duplicated* tab
copies its player, so open the address anew instead.

It is not a second server: it shares the database, and its processor time, with
the rooms in use. `playtest.test.cjs` compares every row before and after.

## World packs: seeds, structures and WFC buildings

A game describes its world as data in one JSON file and passes it with
`STATIC_VOID_WORLD=/absolute/path/world.json` (default: the engine's
[sample](../../Packages/com.brooswit.staticvoid/Samples~/WorldSurvey/World.json)).
`stage.cjs` copies it into the build as `worlddata.ts`; `pack.ts` checks it
when the module loads and the build loads it once, so a bad pack fails the
build. The pack never carries code; the generators stay in the engine.

* `seeds`: a room starts on one of these (alpha on the first, beta on the
  second). The same seed and pack always give the same world, for every
  player and every server. `actionIntent` with the choice the game's
  `encounterRequest` maps to `'world'` (choice 100 in the default rules) moves
  the whole room to the next seed: chunks regenerate, everyone returns to the
  start and the creature is placed again. A new host starts on the first seed.
  A room keeps the seed it is on (`room_seed`), so changing the list moves
  nobody: only a new host or a switch reads the new one, and both clear the
  room's saved places, items and creature with its ground.
* `formerSeeds`: optional. Servers from before `room_seed` kept only a room's
  place in the list. When the list changes on such a server, give that old
  list; every one of them must still be in `seeds`, and no landscape profile
  may cover them. A room gets its own seed row from it the first time anyone
  joins, resumes or walks into a new chunk there after the publish. A room
  nobody touches has no row, but its saved places last ten minutes, so after
  that only a new host can open it. Leave `formerSeeds` as the original list
  through later list changes, for as long as a server may be upgraded from
  before `room_seed`: another list there would put its rooms on other ground.
  `upgrade.test.cjs` publishes a new list over rooms in use.
  A new catalog is another matter: a room's loaded chunks are made again when
  someone next joins it or walks into a new chunk there. Until then a page left
  open keeps the ones it has, and the server reads that ground as the new build
  makes it, so walking and shots there go on (survey.ts `currentPayload`).
* `playtest`: optional, the databases that have [the playtest room](#the-playtest-room).
* `terrain`: amplitude and scale of the seeded gradient field. With a
  `profile` some or all seeds get a landscape instead
  ([Coast to summit](#coast-to-summit-sea-mountains-and-distant-land)).
  `steep` makes ground too steep to stand on
  ([Steep ground](#steep-ground)); without it people walk up anything.
* `spawn.clear`: no root structure comes within this many cells of the
  origin, so players always start on open ground.
* `structures`: placement rules (`root`, `radius`, `oneIn`, height and slope
  limits, `children` with offsets and turns) with one of `object` (a catalog
  id), `objects` (one picked by the placement's seed) or `build` (a WFC
  building from a tileset, `width` × `depth` tiles). `landmark: {min,max}`
  places a root exactly once per world on the square ring that many cells from
  the origin; it skips rarity and terrain tests and wins overlaps. `flatten`
  levels the ground under the footprint and eases it back over three cells.
* `tilesets`: a tile is an arrangement of reusable catalog objects on a
  `tileSize` square, with a socket label on each side (north +Z, east +X,
  south −Z, west −X). Neighbours fit when their shared sides carry the same
  label. `rotate` adds the quarter turns. `border` is the label every outer
  side must show, `entrance` the label of one doorway on the south side, and
  `connected` rejects layouts where an open cell can't be reached from it.
  `floor` names a catalog object of shape `floor`, laid as a slab in the ground
  under every cell of the building, the doorway's too: its top is level with the
  ground, so it changes nobody's height and no way through, and the structure
  must `flatten` with a `radius` a cell wider than the building, so the ground
  is level to its edge. Without `floor` the terrain is the floor.

* `spawnLists`: named weighted lists of NPCs. Each entry names the game's
  `creature`, a whole-number `weight`, a `stance` (`friendly`, `neutral` or
  `hostile`) and optional `health` (default 1); `empty` is the weight of
  rolling nothing. A structure's `spawns` are points `{list,x,z}` in its own
  cells (inside its radius, turned with the placement, at most 32). Each point
  of each placed structure rolls once from the room's seed, the structure
  instance (its id and anchor cell) and the point's index (`spawns.ts`), so
  the same seed gives the same NPCs whichever chunks load first or which way
  players walk in. The chunk holding a point owns its spawn; a point on a
  solid tile, inside the start clearing, or on a cell another point took first
  spawns nothing.

`NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/generation.test.cjs
[--world F --catalog F]` checks the solver, every tileset, the pack checks,
determinism, seed differences, seams, the spawn clearing and the landmark.

### Towers: storeys on whole cubes

A structure with `tower: {tileset, width, depth, storeys}` (and `flatten`) is
a building of stacked storeys that players walk up. Cells are cubes: one unit
wide, deep and tall, and a walker is `BODY` (1.8) cubes tall, so a doorway or
ceiling needs two clear cubes. Each storey is a flat WFC maze from the same
solver; the storeys are joined by real staircases, reserved first from the
seed, and a storey is kept only when every open cell on it is reachable from
where you arrive. That guarantees a walking route from the entrance to the top.

* The tower's tileset adds `storeyHeight` (cubes per storey), `floor` (the
  catalog object laid as a slab under every storey's open cells, the ground
  storey's too, where its top is level with the ground),
  `stairs: {foot, head}` (a tileset without them is for towers of one storey:
  a tent, a hut, a low ruin) and a `legend`. A tower is 1 to 8 tiles a side, and at
  least 2 with a second storey. A tile may be drawn as `rows`
  (north row first), one character per cell: a legend entry names an object
  and its height `y` in the storey (`{"id":603,"y":1}`), `{"void":true}` leaves
  the cell open with no floor (a stairwell), and `.` is open floor. `"tall":4`
  makes a stack of four, and `"under":700` fills the cubes below its `y` with that
  block, as in the towns' rooms, so a wall of single blocks can have its ledge
  halfway up. The stair
  foot is entered from its south side and climbs north; the stair head sits
  on the same tile one storey up and leads out north.
* Catalog objects for towers carry `shape`: `block` (fills `height` cubes),
  `floor` (a slab just under its cube), `ramp` (rises one cube over its own
  cell toward the side its turns face) or `beam` (a bar overhead: Ledges and
  beams, below), with `halfX`/`halfZ` 0 and `rgb` for
  their colour. A `block` with `boxes` is drawn as those instead of a whole
  cube, each `width`, `depth` and `height` big, from `base` up, its middle at
  `x`, `z` from the cube's, turned with the block: a table, a rack, a barrel.
  It stops people and shots as the whole cube all the same, so its boxes should
  come near the cube's sides and top. A shaped object is only for towers, and a
  tower uses only shaped objects. A `block` may tag sides climbable with `climb`: some of
  `"n"`, `"e"`, `"s"` and `"w"` in its own frame (north is +z), each once,
  turned with the block (a quarter turn takes north to west, as ramps turn).
  `climbRgb` colours those faces (0: a darker `rgb`). A ladder, vines or a
  brick face is a block with its open side tagged; untagged walls stay walls.
* Chunk payloads gain `cubes: [{id,x,y,z,turns}]` (only when a chunk has
  some, so other worlds keep their exact payloads) and a `tower` region with
  its ground height `base`, `storeys` and `storeyHeight`.
* Walking is floor-aware (`walk.ts climb`): inside a tower region the motion
  row's `y` is the walker's feet. It steps up or down at most 0.35 cubes
  between cells, needs `BODY` headroom, goes over an edge only as Edges (above) has it, and walks up a
  ramp from its foot; its sides are walls where the slope is higher than a step (`flanks`), and somebody
  who is inside one all the same comes out on its slope (`reseat`). Open terrain is walked exactly as before with `y` 0.
  Cardinal steps still use the cell grid, where a tower block on any storey
  is a solid cell. The client draws the cubes (`StreamedWorld`), predicts the
  same climb with `StaticVoidWalk.Climb` over `StreamedWorld.Column`, and
  places walkers with `StreamedWorld.TryFeet`. Anything that needs to stand a
  body on a tower floor (an NPC spawn, say) can use `walk.ts reseat` over
  `survey.ts towersOf` columns, as `index.ts walk` does, or
  `survey.ts floorsAt` for every floor at a cell.
* Somebody at rest half over a floor's edge, as after a jump that landed there,
  stands on that floor for everybody: for their own next step, for whoever
  bumps into them, and for where their shots start and what hits them
  (`walk.ts stand`). They fall only once nothing under their footprint holds them.
* A player who disconnects upstairs keeps that floor: `last_tile` saves the
  feet (`feet`, with the room's seed index in `feet_seed`), and a resume on
  the same seed stands them on the floor at that cell nearest those feet, or
  the nearest free cell along that floor if someone stands there. A fresh
  join, a new host and a new seed start on the ground as before.

`NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/tower.test.cjs
[--world F --catalog F] [--cases OUT]` lays out towers, checks spans, then
walks the streamed chunks of three worlds from outside to the top storey with
the real walking ticks (`fixtures/tower-*.json` by default), then runs the
module's reducers to leave and resume on the top floor; `--cases` writes
climb cases for `tools/world/WalkParity.cs`.

### Town structures: routes first, then the rest

`mason.ts` generates the bigger buildings a town raises: halls, barracks,
farms, wall runs, gates and corners, from a game's tile data on the same cubes
as towers. Where a tower solves its storeys and then asks whether they joined
up, here the ways through come first:

1. The seed places the destinations: doors, rooms, stair and ladder landings,
   the ends where a wall joins its neighbour.
2. A seeded walk over the tile grid joins them all, level by level. Rooms are
   ends of a way, never part of one.
3. Every tile on a route, and every connector, is locked.
4. `wfc.ts` fills in around the locked tiles. A contradiction or a shut-off
   corner is solved again with the next roll, a bounded number of times, with
   the routes kept.
5. The finished cubes are walked, from the door to every destination and back,
   on `walk.ts`'s own collision. A layout that fails is never returned.

The result is a `Blueprint`: a list of blocks and where everything is. Nothing
in `mason.ts` places it: a town's workers do, block by block (Autonomous towns,
below).

* A `MasonSet` has tiles as towers do, plus `group` (what a level names to use
  a tile), `room` (the destination a tile furnishes) and sockets that may list
  alternatives (`"open|door|solid"`). `frames` says what blocks a socket puts
  along a side. `links` are the connectors, each a `foot` and `head` tile with
  the sides it is entered and left by: straight stairs, spiral stairs, ladders.
* A `StructurePlan` is a size in tiles, its `levels` (tile groups, frame,
  rooms), its `openings` (the first is the front door) and the connector kinds
  it may use. `climb: false` is a wall run with no way up of its own.
  An optional `basement` is a normal level, with optional connector kinds,
  solved below level 0. Its walls and rooms retain locked routes from the
  surface entrance in both directions. Country lots excavate the saved plan's
  lowest columns; legacy levelled town works still use their original layout.
  New and damaged cellars keep the excavated ground visible even without a floor.

`nav.ts` finds the way: `findPath` searches the places a body can stand, over
walks (stairs included), jumps, tagged faces and drops, and `steer` turns the
path into one tick's input for `walk.ts`, the same a player sends. It never
moves anybody, so a path that no longer holds leaves a walker short of its next
step, not inside a wall.

**Ways that take a skill** (`leaps.ts`). Where a way on foot ends, `findPath` can also ask for
*leaps*: a jump toward another cell with some keys held, which is how a body hangs, pulls itself up,
runs along or up a wall and leaps off one. A leap is only a way if it was tried out: the walker is
taken through it tick by tick with `walk.ts` `move`, its own skills, the ground as it stands and its
hands empty, and has to end standing on the cell it was for. So nothing in it states how far or how high
anybody gets; what is plainly out of reach is told by the same ticks taken once over open air (`gauge`).

| Leap | What the walker does |
| --- | --- |
| over, or up onto a ledge | jumps, or runs and jumps; catches the edge and pulls up where it must (`hang`) |
| along a wall | keeps to it on the left or right with the run key held (`wallrun`) |
| up off a wall | presses jump at the top of a *run* on it, as often as the time lasts |
| out from a wall | slides down it, then presses jump and is thrown straight out to a ledge across |
| out from an edge | catches one on the wall beside or across from them, and leaps straight out from it by its hands |
| out from rungs | climbs until high enough, then leaps straight out from them by its hands |
| any of them with jump held | falls slower (`feather`): further over, higher up, and down from twice as high |

By the hands (`handholds.ts`) there are more, to a ledge or a beam or from one, and there a way may stop
and go on: a place on it with `hold` is one they hang in, in the middle of its cell.

| Leap | What the walker does |
| --- | --- |
| `catch`, `lower` | jumps at a ledge or a beam, over a gap of up to four cells too; ducks off an edge onto it |
| `along` | goes on along it by a cell, round a corner inside or out, and from beam to beam or ledge |
| `pull`, `drop` | gets up onto it, or in under an open floor; lets go, for whatever the hands take next on the way down |
| `up`, `side`, `out` | the jumps off a ledge: to a higher one or forward under an open edge, along the wall, away from it |

* **Who.** `Leaper` is made of a character's own skills. Whoever has neither `wallrun` nor `feather` gets
  none, and their ways, and what it takes to find them, are what they were. The ways by the hands are for
  whoever has either of those, and otherwise for a town's unit that says `hands: true`; `hands: false` is
  without them. Nobody who rides has any. The two leaps off a wall are
  also there only in a world whose rules have `wallrun.walljump`, and jump is only held by whoever has
  `feather`: on the way down from high up to land softer, and otherwise where it gets them there at all.
  Nobody crouches on a leap.
* **What is left.** A place come to with less of the time in the air left is another arrival than the
  same place with all of it (`used`), and is kept if it was cheaper; one that is worse in both is
  dropped, and there are never over 8 to a place. By `walk.ts` whoever stands on firm ground has all of
  it back, so today the two nearly always come to the same.
* **What it costs**, in cells walked: the time it takes, 4 more for the hands and the stop, 1 for each
  second of the skill, half for each cube over 3 there is to fall, and what the landing would do by the
  world's own `fall` (forty for each health, and never one that kills). So a way on foot stays the way
  where it is no longer than that.
* **What it takes to find.** At most 30 are tried in one turn of a room's towns, everybody together, each
  counted as 40 places looked at; what came of one is remembered for half a minute. Whoever found no way
  while there were some left to try looks again, up to four times in a row.
* **Once off the ground** they finish it, also when they lose sight of the foe they were after.
* **Several at once.** Somebody with the skill begins to look only in a turn where fewer than 1500 places
  have been looked at, and goes first in the next one otherwise, in the order they came. Weighing a gate
  against a wall looks at 6000 at most. Without a way by then they go on foot for the next half minute.
* **From where.** Every one starts and ends standing, but for those by the hands, which also start and end
  hanging. The climb up the rungs, or the jump to catch the edge,
  is part of the leap that goes out from them, and is tried out with it.
* **Walking it.** `steer` gives the same keys the trial had, one tick at a time, by where the walker is.
  Somebody in the way of it, or of where it lands, is waited for at the start. A walker who isn't where
  the leap has them any more is `lost`, and looks for a way from there, on foot for a while. Before anybody
  takes hold of anything, all of the way until they stand again is gone through once more, as things and
  people are by then: nobody hangs about for room to get up, and where that has gone they let go.

A town's people have their hands free before a leap, and what they carried in them again after it.
Going into a walled town or out of one, whoever has the skill weighs the way through the gate against the
one over the wall, and goes over where that is well shorter. Everybody else goes through the gate.

`leaps.test.cjs` checks each kind on small maps and walks every way it finds over odd ones, and
`handholds.test.cjs` does so for the hands, and along a generated building's own ledges and rafters;
`towns-leaps.test.cjs` has soldiers of a town walk each of them in a room;
`towns-raid-ways.test.cjs` is a raid on a walled town with a long way round to its gate, where one
goes over the wall and the other through the gate; `towns-raid-many.test.cjs` sets off four with the
skill in the same turn.

`NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/mason.test.cjs` generates
seven structures over eight seeds from `fixtures/town-structures.json`, then
walks a body to every destination and back, tick by tick, up each kind of
connector.

### Ledges and beams

Two shapes are there to be hung from. Both are ordinary objects of the catalog,
in any tower, town building, wall, gate or outpost: they are laid by the same
tiles and frames, paid for, damaged, held up and mended as any block, and stop
bodies and shots by what they really fill, no more.

**A ledge** sticks out of a `block`:
`"ledge": {"sides": ["n"], "base": 0.4, "height": 0.2, "corner": 722}`.
`sides` are those of the block's own frame, as in `climb`, and turn with it. It
goes from `base` over the block's bottom up through `height`, and sticks out 0.2
(`walk.ts LIP`). Hands take it as they do the top of a wall, in the middle of a
wall too; feet can stand on it. Where one block has it on two sides that meet, it
goes round the corner between them, and hands go round with it.

* In a `frame` the block is turned for you: its own north is the side it stands
  on, so one block does for all four walls. Where two sides meet, the cell is
  `corner` instead: the same block with the same ledge out of two sides that meet.
  Without a `corner` the ledge ends there, and so does the way along it.
* Next to each other they go on as one if their tops are level. A step up or
  down, a gap, or a cell with nothing under the hands ends it.
* `climb` on the same side works as before, but a ledge above bars the way up it: a
  climber goes as far as the ledge and has to take hold of that.

**A beam** is a shape of its own:
`"shape": "beam", "beam": {"ways": ["n", "s"], "base": 0.7, "height": 0.3}`.
It is 0.3 wide (`walk.ts BEAM` to each side), from the middle of its cube out to
each side in `ways`: one for an end, two for a straight one or an elbow, three for a
T, four for a crossing. Its underside is `base` over the cube's bottom, and a body
hangs 1.9 under that, so one three cubes over the floor is in reach of a jump.

* Two beams meet only where both have an arm to that side and they overlap in
  height; hands go on only where the undersides are level. An arm may also end
  at a block. `tower.ts looseEnds(cubes, shapeOf)` lists the arms that end in the
  air, for tests and tools.
* Draw them over what stands on the floor with a tile's `over`: a second set of
  `rows`, with the same `legend`. Both turn with the tile. No two things may take
  one cube, and a beam may not lie in the cube of the floor (`y` 0).
* Beams meet across tiles only if the sockets see to it: give a side they cross
  a label of its own (`beam` in the example) and draw them at the same cells there.
* One with 1.8 or more under it is overhead: routes go under it, and it may cross an
  open side. A lower one shuts its cell. People walk under, not along on top.
* For `strength` a beam touches what is beside it only at the end of an arm, and
  another beam only where that has one to meet it. So a beam of four cells
  between two walls needs 2, and one across a room of six needs 3. A block set over or
  under it leans on it as on any block.

**Leave room.** The hands need half a cube free over a ledge. From one hang to
another straight up, down or on, the body needs its own 1.8 clear of tables and
walls. Between the top of a ledge and the underside of a beam leave half a cube or more
to swing from one to the other. In the top cube of a storey the slab above
begins at 0.75, so a beam there should end by then.

**Looks.** Without `boxes` both are drawn plain, exactly as big as they are, in
the object's `rgb`. With `boxes` those are drawn instead, turned with it. Make them reach as
far as the ledge or beam does, or hands will hold on to air.

**Existing worlds.** Nothing is read differently in a pack that has neither. A
building of a town keeps the blueprint it was laid out by, so a frame that gets
ledges, or a new structure, shows in those begun after that; world towers are
laid out from the seed and change with their tiles. Don't add a ledge or a beam to an
object that saved buildings are already made of: give it a number of its own, and
a price in `blocks`, for its `corner` too. A `paint` may only swap objects with the
same ledge and beam.

`fixtures/ledges-and-beams.json` is a whole example: a two-storey lodge and a hut, with
a course round the outside, sills, and beams that go on from tile to tile, over a
workshop's benches too. `shapes.test.cjs` lays them out on several seeds, goes round the walls and
along every beam in the hands, and checks the client's shapes (`TileShapes.cs`) against
the server's; `towns-upgrade.test.cjs` brings them to a saved town.

### Spawned NPCs on the server

The server keeps spawned NPCs in the private `npc` table, keyed by room and
spawn (`alpha/20@12,-4#2`): creature, stance, structure id, cell, health and a
revision. A chunk that arrives in the room adds its NPCs; one that leaves takes
them away; a world switch replaces them all. `npcs_in_my_room` shows them to
the room. The Unity client subscribes to that view on its own query set (an
older server fails only that one) and draws each NPC as a capsule on its cell,
tinted by stance (`StaticVoidReplicatedMovement`), shown only once its ground
has loaded locally. A character set with a kind named `npc:` plus the creature
(`npc:knight`) draws that creature as a rigged character instead;
`StaticVoidRoomSession.TryCreature` says where the room's creature stands between cells.
`StaticVoidRoomSession.Npcs` and `NpcsChanged` give a game the rows to draw its
own. NPCs from a spawn list only stand where they were placed, and a defeated
one would come back when its chunk loads again; the ones that walk and fight
belong to camps, below. No NPC blocks a player's walking.

`NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/spawns.test.cjs
[--world F --catalog F]` checks the list and point rules, the weighted rolls,
one owner per point, the same spawns in any load order and along different
routes, and the server's rows and view per room, across a world switch and
when everyone leaves.

### Rival camps

`camps` in the world pack (up to 8) names groups that send out NPCs and fight
each other. All of it is data, checked as the module loads (`camps.ts`):

* `name`, and `structure`: a root structure with a `landmark` ring, one per
  camp, so each camp stands exactly once per world at a seeded spot. Landmarks
  that would overlap an earlier one take another seeded spot on their ring; a
  world with a single landmark is laid out as before.
* `enemies`: the camps it fights on sight; naming one side is enough. A camp is
  neutral to everyone else, players included.
* `muster`: where a wave appears, in the structure's own cells (the nearest
  open cell when somebody stands there).
* `wave`: up to 8 kinds of `{creature, equipment, count}`, with optional
  `health` (default 1), `pace` (0.1 to 1, its share of a player's walking
  speed, default 1) and `rest` (seconds it waits after its weapon has
  recovered, default 0). `equipment` is what the game's rules know: a kind whose
  equipment makes a `projectile` is an archer, any other swings by `sweepHit`
  with that weapon's Pierce, Cleave, Impact and timing.
* `gear` (optional, in a kind of the wave): what its members really carry, a
  list of 1 to 16 sets of slot and item id, such as
  `{"kit0.mainHand":"sword","head":"helmet"}`. Each member is sent out with one
  of them, picked at random; a set listed twice comes twice as often. They are
  ordinary item rows, so the room sees them worn, and the weapon in
  `kit0.mainHand` is what the member fights with. Without `gear` it has only
  the name in `equipment` and drops nothing.
* `scavenge` (optional, 0 to 16 cells, default 0): how far off a member notices
  better gear on the ground.
* `first` and `every`: seconds until the first wave and between waves. `cap`
  (1 to 32): the most living members a camp keeps in a room; a wave only fills
  up to it, one of each kind in turn. Waves are only sent while a living player
  is in the room and the camp's ground is loaded, and never add up.

A camp is a faction, and only policy: its members are
[characters](#characters), and everything they do goes the way a player's
walking and fighting goes. What is a camp's own is deciding (`index.ts campTurn`
and `think`, ten times a second): each member picks the nearest living foe in
its room, a character of an enemy faction or one its camp has turned on. In
reach, with nothing its swing would meet first, it wants to attack, else to walk on, from cell centre to cell centre
round anything solid or occupied; with no foe it stands. A fighter swings where
its wind-up faced, so stepping away dodges it; an archer only shoots when the
flight would reach. Its attacks pass through anyone its camp isn't fighting.
Members keep out of towers.

When a member dies, everything it carries lies on the ground around it: the same
rows, once. Anyone can take them. A scavenging member goes for an item when no
foe is within 8 cells or could hit it from where they are, and the item

* is worth strictly more (`worth`) than all it would push out of the slot, so
  equal gear is never swapped and what it lays down never calls it back;
* suits how it fights: an archer keeps to weapons that shoot, a fighter to ones
  that don't;
* lies on open ground, with a whole walkable path to a cell it can be reached
  from; and
* isn't what another living member of its camp is already going for.

It walks there as it walks anywhere, takes the item into the slot, fights with it
from then on, and leaves the old one where it stands. If somebody else gets there
first, or the way closes, it lets go. A room keeps the latest 40 items that only
NPCs have had lying about (private `issued` table); an item a player has had is
never cleared away. A member that leaves without dying, as when its chunk
unloads, takes its own gear with it and lays down what it took off a player.

`gear.test.cjs` checks all of this on the real reducers: two killing blows at
once, player against NPC for one item, the whole loop from a fighter's fall to
a player picking up the finder's old sword, and what must not move anyone.

A player who lands the killing blow on a member, with a swing or a shot, turns
that camp, and only that camp, on themselves: every member out now and every
one it sends later, until the room is hosted afresh or moves to a new world.
Wounding one, or finishing it as another camp's NPC, turns nobody. Players'
arrows hit any NPC whose stance isn't `friendly`.

`npc_motion_in_my_room` shows the room where each member really stands between
cells, as `motion_in_my_room` has players, its faction, the foe it is after and
the way it faces. A member keeps an ordinary `npcs_in_my_room` row (spawn
`camp:NAME#N`, stance `neutral`); its weapon, clock, the camps' own clocks and
their grudges stay private. In `strikes` and `blocks`, `by` is `npc:KEY` for a
member's swing, which has no `swings` row: clients draw its crescent at the
default arc.
`npc_moves_in_my_room` adds what players' motion rows also have: `vy`, `crouch`
and `grip`, by the same key, with a row only for an NPC off the ground, crouched
or holding on. The browser adapter puts them in its NPC rows, 0 where there is no
row or the server is older.

### Landing: falls, and coming down on somebody

A game that exports `fall` has falls hurt, and makes landing on somebody a blow.
Without it neither does anything. It is the same for a player and an NPC: `stride`,
which takes every tick of either, judges the landing on the server from the speed
the body really had, so no client says how far it fell.

`export const fall = {safe: 10, full: 20, damage: 3, curve: 1}` (the defaults):

* `safe`: cells per second down that do nothing. A jump on the level lands at 5.5,
  a step down a cube at 5, jumping off one, two, three or four cubes at 8.5, 10.5,
  11.5 and 13.5, off six at 15.5, off eight at 18.5, and nobody falls faster than 20.
* `full`: from here on it takes the most, `damage`, in health.
* `curve`: how it grows between the two, 1 evenly, over 1 gently at first.

`fallDamage(rule, speed)` (`impact.ts`) is that sum and nothing else, to price a
landing with; a bad number stops the module at its start. `fall_rules` tells
clients the numbers, one row or none, and `StaticVoidFallRule.Takes` is the same
sum there (`StaticVoidRoomSession.FallRule`).

* **On the ground** the one who fell takes it, by the shared `hitCharacter`: with
  the game's reaction odds, and if it kills them the ordinary death, with nobody to
  blame. What slows a fall counts, as the speed is what is left of it: feathering
  (from 4 cubes 8.5 and not 12, from 8 cubes 12 and not 17), a slide down a wall, a
  catch at a ledge.
* **On somebody living** the one landed on takes all of it, in place of the lander,
  and is knocked down, whatever it took: an ordinary jump that comes down on a head
  is enough. It is a blow by the lander in all else: it interrupts, lowers a shield
  (none keeps it off), and a kill, its loot and its grudges are theirs. Whose side the
  two are on doesn't matter. One who is down already stays down no longer for it.
* **Once a landing.** It is told on the tick the feet come down on the head
  (`landedOn` in `bodies.ts`), and only by a body that was falling onto it: meeting
  somebody from the side, from below, or in passing is none, nor is standing there,
  slipping off or the step down after it. The fall starts again on the head, so the
  ground right after takes nothing. Nothing is kept in a table for this.
* **A floor that breaks** under somebody lets them fall from where they are, like
  any other fall: over as many ticks, at the speed they reach, hurt or landing on
  somebody by the same rule. Either is then the doing of whoever broke it, once, and
  not of the one who fell; what that does to whoever broke it is nobody's (`topple` in
  `index.ts`; Autonomous towns, below). Whoever is knocked down falls all the same, and
  an NPC does nothing else until it is down.
* **No fall:** a step down, being let down to hang from an edge, and a height that is
  out of date, as in a saved room whose land has changed: they are put on the ground.
* **Ways** (`nav.ts` `Ground.drops`, `dropSpeed`): a town's people count each health
  a drop would take as forty steps, and never take one that would kill them, so they
  go by the stair where there is one near enough.

Known limits: a standing person's head is over a level jump's reach (1.8 cells to
1.2), so it takes a height, somebody who crouches, or feathering (2.27); somebody who leaves the room in the air doesn't land.

`landing.test.cjs` checks all this through the reducers, players and NPCs landing on
each other every way round; `impact.test.cjs` the numbers, `bodies.test.cjs` the
one landing at every speed.

### Combat sounds

Every character's melee is heard through one path. `CombatEvents` (Unity
runtime) turns the `swings`, `attacks` and `strikes` frames into one event per
swing let go (a player's `swings` row, an NPC's or the creature's `attacks` row
reaching `strike`; never a wind-up) and one per confirmed impact (`flesh`,
`block` or `wall`, from its `strikes` row, with where it was). Rows already told,
a room's first frame and any frame marked `initial` make no event. The browser
adapter marks what stood in the room when this player joined it `initial` for
these three, though their subscriptions were open before the join. An impact is
matched to its own swing by who and `seq`, for its weapon and its timing, even
when the next swing is already let go. Only the latest 256 swings are remembered.
Changing room, or coming back to one, raises `Cleared`: sounds stop, and impacts
still on their way are dropped.

`StaticVoidCombatSounds.Install(table)` plays them for every session: swings at
the swinger's drawn character, impacts where they landed as the crescent gets
there, each quieter with distance and silent from `far`. This player's own
swings and hits come the same way, so a game needs no sound callbacks of its
own. Which clips, how loud and how far is the game's, as JSON:
`{"format": 1, "sounds": [{"event": "swing", "weapon": "", "clips":
["Folder/name"], "volume": 0.7, "near": 1, "far": 30}]}` with `event` swing,
flesh, block or wall, `weapon` "" for any, and `clips` under Resources, taken in
turn.

A kick has no swing or strike row, so it is heard from its blow (Posing blows,
below): `swing` as it is let go, then `flesh` if it hit or `block` if all of it
was taken, both at whoever kicks, and nothing more for a miss. A fist's or a
weapon's blow makes no sound of its own, as its rows above already do. A kick's
sounds are the table's with `weapon` "kick"; without one it is silent, never the
sound for any weapon.

Not covered yet: arrows and bolts, shield and mount bashes, and a worker's
strokes make no sound, and an NPC's impacts are heard but not drawn by the engine. `hits` and
`blocks` frames are not yet marked `initial` on a join. The next small step is
to draw every character's contact effects from the same `CombatEvents`.

`tools/world/CombatEventsCheck.cs` (run by `tools/world/check.sh`) checks the
events, the choice of clip and the falloff without Unity, and
`tools/world/CombatSoundsCheck.cs` (`tools/world/session.sh`) which clips start,
and where, for each blow of this player, another one and an NPC; `NODE_PATH="$STATIC_VOID_SDK_ROOT"
node network/test-combat-bridge.mjs OVERLAY` runs a real room through the
adapter: a first swing, a late joiner and a reconnect.

`NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/camps.test.cjs` checks
the pack rules, waves and pathing, then two regressions on the real reducers:
the two camps fighting while a player stands by, and a player's killing blow by
sword and by arrow with the wave cap.

### Posing blows

`StaticVoidRoomSession.Blows` gives one cue for every melee attack the server
lets go, struck or missed, with the hand it was made with. A game hangs its own
poses on it; the engine has none, and of its sounds only a kick's come from here:

```csharp
session.Blows.Mine += blow => {          // this player's own, for first person
    if (blow.stage == BlowEvent.Begun) arms.Strike(blow.part, blow.weapon);
    else arms.Settle(blow.part, blow.outcome);
};
session.Blows.Happened += Pose;          // everybody's: blow.by says whose
session.Blows.Cleared += arms.Rest;      // joined, left, cut off, came back
```

* `part`: `main`, `off`, `kick`, `shield` (a bash) or `mount` (a ridable's own
  weapon). With two weapons, or two fists, it is the hand that struck, from the
  server, so nobody has to work it out from what is held or from whose turn it
  is. One weapon alone is always `main`.
* `weapon`: the name its swing row carries, the off hand's own for `off`;
  `kick` and `shield` for those two.
* `stage`: `begun` as it is let go (its wind-up is over) and `ended` once it is
  known how it went. Every blow told begins once and ends once. A cut ends as
  its crescent meets somebody or stops, up to its active time later; a kick and
  a bash end at once, in the same frame.
* `outcome` of an ended one: `hit`, `kill`, `blocked` (a guard took it), `wall`
  (it was stopped before it met anybody) or `miss`. One that meets several
  tells the first. "" for one whose end nobody told, because whoever struck
  left as it flew: put the hand back all the same.
* `seq` counts that attacker's blows. `swing` is the seq of its
  `StaticVoidSwing` (an NPC's: of its `attack` row), 0 for a kick or a bash, for
  what else hangs on the swing.

Quick blows in turn can overlap: the off hand may begin before the main hand's
has ended, so keep a pose for each part. Changing weapons after a blow is let go
doesn't change it; changing while it winds up drops it, and nothing is told.

Only what the server did is told. An attack it refused (stunned, hanging, in
the air, recovering, a sequence it already had) gives no cue, and nothing here
is predicted, so nothing comes twice or has to be taken back. The price is the
trip to the server and back: a cue comes that much after it was let go. For the
wind-up before it, use `AttacksChanged`: the row's `side` says the hand of a
pair there too, `rl` the main one and `lr` the off one (a single weapon takes
both sides in turn with the same hand). Shots, thrown items and usable items are not blows.
Joining, coming back or another room replays nothing.

The rows are `blows_in_my_room`: each attacker's latest two, so a blow still
flying as the next begins keeps its place, for players, NPCs and the creature
alike. That is a short history, not a log: a client whose updates stall while
somebody strikes three times or more is told only the latest two, and one of
those before it whose end it missed ends with "". Don't count blows with these
cues or hang anything on them that has to happen; `seq` shows what was passed
over. A client or a server without the rows just gives no cues.

`blows.test.cjs` checks them on the real reducers, for a player and an NPC alike
(one weapon, two, fists, a foot, a shield; hit, blocked, killed, walled, missed,
refused, swapped, overlapping, gone), `ridables.test.cjs` a ridable's own weapon,
`creature.test.cjs` the creature's counter, `test-combat-bridge.mjs` the rows
through the adapter, `tools/world/BlowEventsCheck.cs` the cue itself and
`tools/world/session.sh` the session over rooms and lost connections.

### Gear sounds

`GearEvents` (Unity runtime) turns `gear_in_my_room` into one event for each
change the server confirms, whoever's: this player's own come the same way and
are never guessed as they ask, so nothing is heard twice. A room's first frame,
and what stood in it when this page joined or came back, is silent.

`StaticVoidGearSounds.Install(table)` plays them for every session at the
character's drawn chest, on 8 voices of its own. Which clips, how loud and how
far is the game's, as JSON:
`{"format": 1, "sounds": [{"event": "draw", "item": "sword", "clips":
["Folder/name"], "volume": 0.6, "near": 1, "far": 16}]}` with `event` draw,
stow, swap, equip, unequip or move, `item` an item id or "" for every item
without a sound of its own (a swap goes by what is brought out), and `clips`
under Resources, taken in turn. A sound with no clips is one the game still
lacks: it is silent, or the one for any item plays, and the editor and
development builds log its name once at start.

Not covered yet: no clip is drawn for a draw, a stow or a swap; the item is in
hand from the first frame.

`tools/world/GearEventsCheck.cs` (run by `tools/world/check.sh`) checks the
events and the choice of clip without Unity, and `test-combat-bridge.mjs` the
rows through the adapter.

### Movement sounds

Every character's movement is heard through one path too. `MovementEvents`
(Unity runtime) is told where characters are, tick by tick, in the same few
numbers for all (`StaticVoidMovementState`): other players from `MotionChanged`,
NPCs from `NpcsChanged`, the room's creature from the same frame (`StaticVoidNpcFrame.creature`; its cell, with
an older server), and this player from
its own prediction (`OwnMoved`). It makes one `MovementEvent` for each:

* `step`: a foot down, by the distance really covered: half a stride from
  standing, then one each `stride` cells and `lengthen` more for each cell per
  second, so 1.8 apart at a walk. Not in the air, and not walking against a
  wall. Coming down softer than 2 cells per second, or down a small step (grip
  14), is a step too.
* `wallstep`: the same along the wall of a wallrun. `climb`: a hold taken, each
  `rung` cells climbed, or gone along a ledge.
* `jump`: a takeoff, from the ground, a wall, a climb or a hang.
* `land`: down after a fall, with how fast, in cells per second (5.5 for a jump on
  level ground, 20 at most; `MovementEvents.Landing`). On somebody's head counts,
  and slipping off it to the ground is the same landing.
* `catch`: hands take hold of a ledge. `mantle`: up on top of it.
* `slide`: scraping down a wall starts, and lasts while `Sliding` says so. `skid`:
  the same along the ground, with no feet heard meanwhile.
* `feather`: the held jump starts to slow the way up or down, and lasts while
  `Feathering` says so: until the key is let go, its time is used up, or it
  stands or takes hold of something. It goes by the count of ticks used
  (`StaticVoidMovementState.feathered`), so not by any key.
* `fall`: coming down so fast that landing now would take any health (the game's
  `fall` rule, rounded as the server rounds it; none, no fast falls), with how
  fast, and lasts while `Falling` says so: until it lands, on the ground or a head,
  hangs, climbs, is slowed, put elsewhere or gone. Both may go on at once.

Whoever hangs in the air without news for .3 s (a stalled connection) is heard
in neither until it moves again.

`wallstep` and `slide` go by what the rows, or this player's own ticks, say is
done on a wall (`StaticVoidMovementState.ride`), and a leap out from one, which
gains no height, by their count of `leaps`.

This player's own row makes no events, and a correction of its prediction repeats
none. Whoever is new to the room, back in it, or put somewhere (a respawn, a
knock over a cell) only says where they start from. Whoever is gone is forgotten.

`StaticVoidMovementSounds.Install(table)` plays them for every session, at the
character's feet: this player's at once, everybody else's as late as they are
drawn. It has voices of its own (24, 8 slides, and the air past 8 who feather and 8 who fall, besides this player), so a crowd's feet never cost a
blow its sound. Which clips, how loud and how far is the game's, as JSON:
`{"format": 1, "stride": 0.8, "lengthen": 0.25, "rung": 0.6, "sounds":
[{"event": "land", "from": 0, "full": 16, "soft": 0.3, "clips": ["Folder/name"],
"volume": 0.8, "near": 1, "far": 24}]}`. `clips` are under Resources and taken in
turn (`slide`, `skid`, `feather` and `fall` loop their first, and a table without a `skid` plays its
`slide` for it). `from` picks another sound at that speed and over,
and `soft` is the part of `volume` left at speed 0, rising to all of it at `full`.
A `fall` has no `full`: it is as loud as landing now would be deadly to that very
character (`StaticVoidFallRule.Deadly`), a player or an NPC. It has `soft` of its
`volume` where the first health would go and all of it from where the last they have
left would. Between them it follows the damage before rounding, `curve` and all, so
it rises tick by tick with no jump. With one health left it is all there at once; where even the
worst fall leaves them alive, it never gets to all of it. Whoever's health isn't
told yet counts as having the rule's `damage`. It prices the fall alone: not a ward
that would take part of it, nor a landing on somebody, who would take it instead.
A sound with no clips is as if it weren't there.
An event without a sound is silent.

Not covered yet: a rider sounds as if on foot, and an NPC's row comes every other tick, so its landing may be told up to 1 cell per second
slower or faster than it was.

`tools/world/MovementEventsCheck.cs` (run by `tools/world/check.sh`) walks,
sprints, jumps, falls, climbs, hangs and mantles with the real
`StaticVoidWalk`, each told as this player, another and an NPC. `camps.test.cjs`
checks the view, `test-combat-bridge.mjs` the NPC rows through the adapter, and
`network/input-test` what this player's prediction tells. `Corners.cs` there
  hangs this player from a ledge and has the view go round its corners.

### Autonomous towns

`towns` in the world pack founds up to a handful of towns that run themselves.
Nobody gives orders and there is no view of them but the world. All of it is
data, checked as the module loads (`towns.ts`, `TownsDef`):

* **Where.** `distance` from the origin to a town's middle, in cells. Each town
  takes a seeded spot on ground the terrain calls buildable, levelled for it,
  with its own forest and gold mine in walking distance. The first two in
  `towns` stand across the origin from each other, and lie where they lie
  whatever comes after them. Each further one takes the widest gap left round
  it, or room farther out: dry, low where there is any, on nobody else's
  ground, and within a walk of the others. So a game adds a town at the end of
  the list, never between or before others, and a saved world keeps those it
  has, where they are and with all they have; the new one is founded beside
  them (`towns-upgrade.test.cjs`). Ruins that stood on its ground are gone.
  On a coast the least rough ground for one of the first two can be the sea
  floor, and a town down there never has a soul in it (seed 221732). `ashore`
  puts it on dry land instead, by the rules the further ones go by. It is how
  many towns the game has the day it first says so, and stays that number when
  more are added: `2` for a game of two, `4` for one of four. Without it nothing
  changes, and such a world stays as it is. A game that turns it on changes
  saved worlds with such a town, and no others: that town is founded again on
  land, with the stores a new one has, and its ground, its forest and its mine
  with it. Every other town stays, with all it has. Say a number lower than the
  towns that saved worlds have, or change it later, and towns move and lose what
  they had (`towns-ashore.test.cjs`).
  Every two of them are at war, each has its own stores, and a player's
  quarrel is with one town only (`towns-four.test.cjs`).
* **What it builds.** `tilesets` and `structures` (above), `buildings`, each
  with the `needs` that must stand first and the people it feeds, and the
  `order` they go up in. `ring` names the structures of the town's wall: gates
  over its two roads, corners, and runs between them. `former` lists the orders
  the game had before (below).
* **What it stands on.** `road`, the `floor` object roads are laid with. A
  building's own floor is its tileset's `floor`, on the ground storey as on
  those above: blocks of its blueprint like any other, in the town's `paint`,
  laid first, paid for, broken and mended. On the ground their tops are level
  with it, so they change no height and no way through (`towns-floor.test.cjs`).
* **What it costs.** `blocks` gives every object a price in gold or wood and
  the blows it takes; `units` have a cost, a time, a building they are trained
  in, a role, and what they hold (`equipment`, or `gear` as a camp's units
  have it).

The plan is made whole before the first block (`planTown`): every plot has its
front door on a road tile joined to the hall, and the piece of road it lacks
comes before it in the list of works. A town opens one work after another.

**One stroke, one block, one price.** A blueprint is not a building. Workers
walk to within reach of the open work and act (`{act: 'work', task}` through
`perform`, like any character's action). Each stroke places one missing block
or makes one damaged block whole, and takes that block's price out of the
town's stock in the same reducer call. It does nothing, and takes nothing, when
the block is whole, the stock is short, the block is out of reach, a character
stands in it, or the worker is not of that town. An empty stock stops the work
until somebody brings more.

**One job, one worker.** Before workers set out they speak for one block or one
tree and for a place of their own to stand at it, and nobody else of their town
goes for either: the next one takes the next that is free, at a building the
one farthest from the others, and with none free does something else or rests.
At the mine and the stores it is the place alone. All of it is in the worker's
own `folk` row, in `job` and `at` as `TARGET@PLACE`, so nothing is left behind
when they finish, die, are called off, find no way or get nowhere for three
seconds, or somebody else has done it meanwhile, and the others may have it.
A row saved without a place reads as one who has spoken for none. Only the
stores are ever shared, by who has twice found no place left there.
A worker choosing its next block, tree, deposit or crop may take one from
another worker still on a known route, provided it has a reachable work
position and its own route is meaningfully shorter in travel time (including
height). The former owner's claim and path are released in the same turn;
its load, posting and any paid work stay its own. Ties, active strokes,
provisional gate routes and paid crafting are not transferred. A handoff
doesn't add to the work's crew limit. On a building that is still going up a
worker first takes a block of it that nobody has spoken for, and one of
somebody else's only when it can get to none of those: that way everybody lays
blocks, and nobody begins their way again for nothing. In a repair the highest
layer comes first, claimed or not.
`towns-jobs.test.cjs` and `towns-handoff.test.cjs` check it.

**Blocks break.** A melee blow that reaches a block of a town takes one from
its hits, whoever swings; at none it is gone, from collision, from everybody's
paths and from the next view, so a hole two blocks high is a way in. Workers
mend finished works before they go on with the open one.

**What holds a block up.** Off until a pack gives its `blocks` a `strength`, 0 to
16, all of them or none. A block then stands as long as some way from it to the
ground its town is laid on costs no more than its own strength: a step to a block
under it, straight or cornerwise, costs 0, one to a block level with it 1, one to
a block over it 2 (`support.ts`). So a pillar stands however tall, the first cell
beside its top lies on its corner for nothing, and from there a beam reaches as
many cells as it is strong. A ring or an island with no way down falls whatever
it is made of. Blocks touch at faces, edges and corners, beams
only at the ends of their arms (Ledges and beams, above). Everything of a town
counts, across its works and across chunks, from the saved rows and never from
what somebody has loaded. `bears: false`, for furniture, is a block that has to be
held up but holds up nothing but more of its kind. The ground itself never gives.

What breaks a block, a blow, a stone or a worker shut in, takes down in the same
call whatever nothing holds up without it, and without that in turn. Nobody is
paid for any of it and the blueprint keeps it all, so workers put it back at its
price; but they neither set out for nor pay for a block that would not stand yet,
and a town goes on with other work when there is no more than that to do. Only
what is round the broken block is looked at. One call takes down no more than 160
blocks; the rest is kept in `town_fall` and comes down over the next turns, after
a restart too, but for what somebody props up in the meantime.
Each block goes with the key of who broke what held it up, a player or an NPC, in
`town_fall` too (`collapse` in `townsfolk.ts`). Whoever stood on it, or on any block
that is broken under them, and on nothing else that is left, falls with it for real
(Landing, above). Until they are down they have a row in `toppled`, a private table: their
key, and who broke it, which is who is to blame for what the fall does. A player's own
ticks take them down, as after a jump; NPCs, and players who are knocked down, come down
on the room's clock, onto the same ground whether or not anybody has that chunk loaded.
Whoever hung from an edge that goes lets go of it, and that is an ordinary fall, nobody's
doing.

Nothing looks for what doesn't stand when a pack turns this on. A town saved
before keeps every block it has, hanging ones too, until something that touches or
leans on one of them breaks. A pack that uses it should check that its own buildings
stand (`raisedAt` and `Support`): the engine doesn't, for it would have to raise them all.
`support.test.cjs` checks the rule, `towns-collapse.test.cjs` a room.

**What is above a block.** A pack with structural strengths may set
`towns.overburden` (a whole number from 1 to 64, omitted to keep every former
hit unchanged). Its standing structural blocks take less damage as more is
connected above them: steps straight up earn 2, up and across earn 1, alongside
or down (including down and across) earn 0. A path only earns points when
reaching a new high point, so it can go down and round to a higher part of the
same structure but cannot get more points by going up and down in a loop.
Unbuilt or unsupported blocks and furniture don't contribute. Like support,
every connected work of that town counts, through chunks not loaded. The engine
calculates all the scores of such a component in one height-ordered merge tree,
kept until the structure changes.

The tunable damage is `blows / (1 + score / overburden)`; for example a divisor
of 8 and a score of 8 halve a strike. A fraction of a point is kept by the private
`town_scuff` table, not rounded away on each swing: ordinary one-blow swings,
player or NPC, siege bursts and collisions all wear it down. Repairs and gone
blocks clear that fraction; old saves have none. A collision that breaks a
block uses up the corresponding incoming force, not merely the integer HP lost,
and the remainder carries on. The hit totals, existing town tables and their
published views are unchanged. `overburden.test.cjs` checks scores and damage;
`towns-overburden.test.cjs` tests actual town damage, persistence and repair.


**People** are Characters: a town is their faction, and `townsfolk.ts` only
decides what they intend. They walk paths `nav.ts` finds with the input a player
would send, stairs and ladders included, look for another way when a block
closes theirs, and give a place up for a while when there is none; a worker
walled in takes out a block of the town's own to get free. Soldiers
keep inside the gate, off any plot that is being built on or mended, go after
foes they see and march on a rival in raids that are paid for one by one: there
are no free waves. Half of every load is put by for them, and so is whatever the
next stretch of building and one more worker will not need, up to the price of a
raid.

`raid.spares`, if given, lets a beaten town get up again: nobody sets out against
one with fewer soldiers than that (its own, not those it called up), and they go as
soon as it has them, if their hour has come. Those already there stay their time.
Without it every rival is fair game, as before.

**Forgiving.** As with a camp, a player who kills one of a town's people turns that town
on themselves, and wounding one does not. `forgive: {after, most}`, in seconds, lets it
get over that: `after` so long without another blow from them it leaves them be. While it
is angry, any blow of theirs at its people or its buildings starts the time again. Each
more of its people they kill doubles it, up to `most`, and once it is over the town
remembers for as long again, so a killing then counts as one more. The time goes by on
the server's clock, with the player gone or the room empty too, and leaving the room ends
nothing. It is kept in `anger`, a private table beside `grudge`; a grudge saved before the
game had `forgive` gets its time at the first look after the publish. Towns at war with
each other stay so: that is the game's data, not a grudge. Without `forgive` a town holds
it against them until the room is hosted afresh, as a camp does.

**Reputation.** `reputation: {kill: {loss, gain}, block: {loss, gain}, fade, least, most}`
takes the place of `forgive` (a game has one or the other): each town keeps a score for
each player, 0 to begin with. A town is after whoever is below 0 with it and nobody else,
so one it is at war with may be a friend of theirs and another not. `repute.ts` has the
arithmetic, `reputation` (private) the scores.

* **Deeds.** Killing one of its people takes `kill.loss` off the score with their town, and
  each point of health its blocks really lose takes `block.loss` off. Each town at war with
  it, however many, adds `gain` for the same deed. A score stays within `least` and `most`.
  Everything goes through one function, `credit` in `index.ts`, once: `fallen` calls it with
  whoever a death is put down to, by hand, by arrow, by breaking the floor under them (or
  under whoever then lands on them) or by any other cause that names them, and `harmed` with the health blocks lost, those that only came down with what held them
  up included. What towns do to each other, what a worker clears away or a block falling
  by itself is nobody's deed. A block a player damaged, that was mended and that they damage
  again costs them again with its town, and pleases nobody a second time (`town_dent`, private).
* **Fading.** A score below 0 climbs back a point every `fade` seconds, on the server's
  clock, with the player gone or the room empty too. One above 0 stays.
* **Arriving.** Somebody new to the room, or getting up again after a death, comes in at the
  town that thinks best of them, by lot when several think the same, and even if all are
  against them. They stand outside its gate on free ground from which they can walk to it,
  apart from everybody else. A town with no such place is passed over for the next best, and
  with none at all they start at the origin as in a game without scores. Coming back to a
  saved place, by `join` too, is no arrival. The starting `roomItems` lie by whoever hosted.
* **Saved rooms.** A grudge kept from before becomes the score that is back at 0 when the
  grudge would have ended, or one killing's worth if it had no end. Scores go when the
  room's towns do: with a fresh host or a new world. Camps keep their grudges as above.

`my_reputation` gives each player their own scores and how far one goes: `{town, score,
least, most}`, empty in a game without them. The bridge puts them on each town's row
(`StaticVoidTown.score`, `least`, `most`), and subscribes to them on their own: a server
without them still sends the towns, which are not `Scored`.

Soldiers are trained by `share`, whichever buildings they come from: none is
begun while the town has a whole share more of that kind than of the one it is
shortest of, so what is put by adds up for the dear ones too.

**Riders.** A soldier with `rides: {pace, tall}` sits on something. It takes the
same steps by the same rules as everybody (`stride`, `walk.ts`), `pace` times as
many of them in the same time (1 to 2, in quarters, on top of the unit's own
`pace`; counted on the clock, so as many near a player as with nobody about),
and keeps off ladders. `tall` is how high the two reach together, in
cells: that is what an arrow may hit, and how high they are in others' way. What they pass under is still a body's
height, so keep it below the doorways (2.9 at most). It is one character with one
health; the client draws `npc:CREATURE`, whatever that sits on.

**What a stable or a siege works makes.** A soldier's `rides` may name a ridable
(Ridables, above) instead, which its building then makes, apart from the people:

```json
{"creature": "ember-pilot", "role": "soldier", "at": "siege", "cost": {"gold": 60}, "seconds": 24, "equipment": "sword", "places": 1,
 "rides": {"ridable": "engine", "cost": {"gold": 140, "wood": 80, "metal": 20}, "seconds": 30, "room": "bay"}}
```

* `places` (1 to 8) is both: how many may have the job, and how many stalls there
  are, for each such building in use. One place, one ridable. Its price is paid
  once, as work on it begins, and it stands parked in its stall, on the ground
  floor of the room with `room` in its name, with nobody up.
* People are taken on only for one that stands there free. It is theirs from then
  on. They fetch it for a march, or when foes are about, get on by the same intent
  as a player, and bring it back to its stall. Thrown, they get on again once no
  foe is near, and until then fight on foot. With no way to it for now they go on
  on foot too, and look again as things change: it stays theirs as long as they live.
* Lost, it is made and paid for again, for whoever has none, with nobody new taken
  on. When its rider dies it is lost to the town, parked at home or not: a beast
  wanders off, and a machine stands there for anybody, for good.
* Nothing that has health is ever taken away to make room. The next one gets a clear
  place beside whatever stands in the building, or in front of its door, and waits
  if there is none. What is nobody's and stands on a block people are to place, or
  in a passage with no way round, they push aside on its own feet, a bit at a time.
  With no way off, as at the bottom of a hole in a footing, it comes up with each
  block laid under it, wherever it fits on top; what was built low over its head is
  taken down first, and put back at its price.
* A parked one is locked, except to a player whose standing with the town is the
  kind's `regard` or more. The town makes another in its stead.
* **Saved towns.** Change a unit's `rides` (or give a unit one) and keep its name:
  everybody who has the job, or has paid for it, is handed one, once and for
  nothing, and those who held what they no longer fight with keep it in the
  backpack. A row in `training` says it is done. What the town has learnt counts on.

`towns-ridables.test.cjs` follows one town from the first beast made to a raid and
back; `towns-upgrade-ridables.test.cjs` publishes a saved one, twice more over.

**Stalls need room.** Each stands on a free cell's middle, 1.5 cells or more from
the next and over 2 from the door, by a wall if there is one, never on the middle
of a room tile, with somewhere beside it to get down and its whole `tall` free above it. The ways out
need that height too: a rider doesn't fit where the two together don't.

**Watch.** A building with `watch: 2` is a lookout for two of the town's archers:
its structure has a room with `lookout` in the name on a level above the ground,
and it is laid out near the front gate. They climb to it by the building's own
stairs and take the places at the edge from which most of the ground around can be
seen, over a railing or through the gaps of a parapet (`outlooks`, `masonry.ts`),
nearer to a foe when there is one. `watch` may be up to 8, but a small lookout, or
one with holes in its floor, has fewer places: only as many archers as it has
places for are kept from the march. From there they shoot at whoever what they hold
reaches, up to 32 cells off, and do not run after anybody. Those who shoot
farthest go, riders never; the town marches without them. When one falls another
takes the place, and a lookout that is mostly knocked down is left. Whoever is
shot at from up there shoots back.

The town wall can be watched from too: `ring.watch` (1 to 8, and the gate needs a
way up) is how many archers stand on the walks on top of it while they are at
home, after those the lookouts take. There is one over each gate first, then one on
each other piece with stairs, a spiral or a ladder of its own, in the order they were
built, then a second on each (`wallWatch`, `towns.ts`). Each has a place at the
outer edge that nobody else has, and walks and climbs there. They shoot at what they
reach outside; at a foe inside the town they can't hit from there they come down.
Whoever has a room to wait in (`waits`) stays there instead. They are no garrison:
they march with the rest when a raid goes, so a raid's size and its hour are the
same with them as without. When the floor of a place goes, its archer takes another;
when a piece has no place left, is mostly knocked down, or can't be got up to any
more, they turn to the next one, and nobody tries one there is no way up to again
until something on the wall has been knocked down, mended or built.

**Healers.** A unit with the role `healer` holds equipment whose shot `mends` (a
whole number of health, for the game's `projectile` hook). That is a shot like any
other, released with the same `shoot` intent by any character who holds such a
thing, a player too, but it hurts nobody: it gives that much health back to the
first friend it reaches who is hurt, up to what they came with, and passes by
everybody else. A friend is somebody of the shooter's own faction, or any player who
isn't a foe of theirs (`maySupport` in `character.ts`); a player without a faction
mends other players and no NPC. A town's healer goes to its own people only. Healers are trained and paid for like soldiers, with a
`share` and a place in the raid's cost, from the building named in `at`, and fight
nobody. Anywhere inside the town they walk to whoever is hurt, each to somebody else
where there are several; with nobody hurt they wait in the ground-floor room of that
building with `ward` in its name, or in another of its rooms. One stays at home, the
others go along with a raid behind the soldiers and mend on the march those within
28 cells. A raid's `size` does not count them. Somebody they cannot get to is left
for the next one and tried again now and then. In a camp's waves such equipment is
refused.

**Casters.** A shot with `burst: {radius, damage}` (up to 6 cells, whole damage) also
hurts whoever is near where it stops, be that in somebody, in a wall, on the ground or
at the end of its range: everybody else the shot itself could have hit who is within
`radius` of there with no wall between. Against something solid that is a point in the
open, back along its way and at most 0.1 cells from where it went in, however slow it
was there. Nobody takes both. It is a shot like any
other but for that, released with the same `shoot` intent by a player or an NPC, by the
same rules on whom it may hurt: never the shooter's own faction, and for an NPC nobody
neutral either. It does not break blocks (`breaks` below does). A caster is a unit with the role `soldier`
and such equipment, so nothing else about it is new: `at`, `needs`, `cost`, `seconds`,
`rest` and `share` say what it takes to have some, and it defends and marches with the
rest. `kind` on the shot tells the client how to draw it, and an AI only trades what it
holds for something that shoots the same kind, so an archer leaves a wand where it
lies and a caster a bow. A town comes to a building where its `order` puts it, so a
large one for casters can go after the first `ring`.

**What a shot leaves.** One with `leaves: {kind, radius, damage, seconds, every}` leaves
something on the floor below where it stops, for `seconds` (0.25 to 30). Every `every`
seconds (0.25 at least), the first time that long after it lands, it does `damage` to
everybody the shot itself could have hit who is then within `radius` cells (up to 6)
with no wall between, by a burst's own rules: so one of the shooter's own may stand in
it, and whoever steps out in time is not hurt. It is the shooter's doing even after
they have gone, but rolls no reaction, so nobody is held in it by flinching. A new one of the
same kind from the same hands in the same room ends the last, so they don't add up. To a client it is
one more row of `projectiles_in_my_room`, of its own `kind`, half a cell over the
floor, with no velocity and `until` the time it stays; so a game draws it with
`StaticVoidShots.CreateShot` as it does its shots. A town's caster needs nothing but the
equipment. Nobody's AI walks round one yet. `towns-left.test.cjs` checks it, the same
for a player and a town's caster.

**Riders, pilots and escorts.** Three jobs like the others: hired from among the townfolk,
one place each, paid for and learnt where the unit says.

* `rider` needs `rides` with a ridable that has no weapon, `pilot` one with a weapon. Nobody
  is hired before one stands ready, and each has one of their own. They raid and fight as a
  soldier with `rides` does, which still works and is the same thing.
* `escort` needs `places` at a building where somebody else has a job, and rides nothing. It
  goes with one of those: whoever is out on a raid first, then whoever has a job that goes
  on them, and no two go with the same one while another is without. It keeps `CLOSE` (2)
  cells off, on foot, by ways everybody walks, and goes along on a raid when they go. A foe
  within `THREAT` (7) of them or `BY` (4) of itself is its foe, under the same rule of who is
  one as for everybody. It goes back when it has seen them off, and never after anybody else.
* It has its turn in the same look as they do, after them, so it is no nearer in one part of a second
  than in another, whatever its number is. Given somebody else, or after their turn has moved, its own
  comes to that by a fifth of a second a turn, and no more. It is the escort that waits: nobody it
  looks after goes before others for it, least of all before who has waited to look for a way (`ROOM`).
  With nobody to look after it goes on a turn a second.
* It is given somebody in its own town, and keeps to them while it is out (private table
  `minding`). When they die, or have another job, it is off the raid at once and goes back to
  its town, past whoever is in sight, whatever others of its building are doing. It fights only
  who comes within `BY` of it, and then goes on home. There it is given somebody as ever. Without
  a way to them it goes home too, and back to them if one turns up before it is there.
* Escorts are not counted when a raid's size is made up, and a raid is over when all but they
  have fallen: a town sends the same raid as before, with company.

**Wards.** A shot that mends may have `wards: {kind, radius, seconds, takes}`. The first
friend it mends then has a ward left on the floor by them for `seconds` (0.25 to 30);
one that finds nobody hurt leaves none. The ward takes what would hurt its sender or a
friend of theirs within `radius` cells of it (up to 6) with no wall between, whoever or
whatever it is from (but the sender's own blow at a player who is no ally), until it has taken `takes` in all, and is over then. Where several
reach somebody, the oldest is used first. A blow it takes the whole of is `blocked`,
as by a raised shield: no harm and no reaction. Of a bigger one the rest goes
through. It moves with nobody, shelters none of the other side and does not protect the
blocks of a building. In every other way it is like what a shot leaves: one row of
its own `kind` with no velocity, and a new one from the same hands in the same room
ends the last. A town's healer needs nothing but the equipment, and players and NPCs
have it by the same rules. `towns-ward.test.cjs` checks it for both.

**Going unseen.** A shot that mends may have `veils: {kind, seconds}`. The first friend it
mends is then not seen by their foes for `seconds` (0.25 to 30), or until they swing,
shoot at somebody or go down; mending and work don't end it. No camp or town goes after
somebody it can't see, and in a game with towns a player who is a foe is not sent an NPC
that is veiled: its rows leave `npcs_in_my_room` and `npc_motion_in_my_room` and come back
with the veil's end. Friends and everybody neutral see them as ever. They can still be hit
by whatever comes their way. Players are never left out of what a client is sent, and the
room's creature takes no notice of a veil. One row of its own `kind` lies where it began for
a second, for a game to draw, with no velocity. It needs a game with camps or towns.

**Seeing.** A shot that doesn't mend may have `reveals: {kind, radius, seconds}`: where it
stops it leaves something of its own `kind` on the floor for `seconds`, drawn like any
other that one leaves. While it lies there its sender's side sees everybody within `radius`
cells (up to 16), however high and whatever is between, veiled or not; and a town's
soldiers go after a foe it shows them from 28 cells off where they notice one by themselves
from 14, but for those who wait inside, keep watch or break walls. A new one from the same hands in
the same room ends the last. Both are the equipment's, for a player and for a town's people
by the same rules. `towns-veil.test.cjs` checks them.

**Those who are called.** A soldier with `calls: {creature, most}` calls up a fighter
beside them when a foe is near: one of its town's `called`, a list of `{creature, label?,
equipment, health?, pace?, rest?, stays}`. That is a stroke like any other of theirs,
`{act: 'work', task: {on: 'call'}}`, which the server refuses without room in the open
within two cells, or while `most` (1 to 4) of theirs have time left, the fallen
counted. So each caller has at most `most` of them in any `stays` seconds (1 to 600),
and there is nothing else to pay. What comes is a character of the town like the rest:
it fights as a soldier does, goes along with its caller's raid and home again, and can
be hurt and mended. But nobody trains it, it eats nothing, counts neither as a soldier
for a raid's `size` nor in `towns_in_my_room`, keeps no watch and takes no gear; and
when its time is up it is gone, with nothing left behind.

**Those who raise the fallen.** With `fallen` in it, `calls: {creature, most, fallen}`,
the called one comes only where somebody fell: up to 8 cells from who calls, no more than
`fallen` seconds ago (1 to 120), with no wall between and a living foe near, on the spot
or one beside it. It may have been one of a town or a camp, on either side, but no player
and nobody who was called, and each who fell is good for one. A healer may call this way and no
other, and does it before they mend; so may a soldier. The rest is as above: `stays`,
`most` and nothing to pay. While a town has such units the server remembers where people
fell for as long as the longest `fallen`, in rows of its private `training` table.
`towns-raise.test.cjs` checks it.

**Siege.** The game's optional `breaks` rule, `{KIND: {blows, burst?}}`, names the
kinds of shot that break a town's blocks: each block within `burst` cells (0 to 3) of
where one lands takes that many `blows` (1 to 35), or with no `burst` the one it hit.
That is the damage a swing at a wall does, so blocks go, breaches open to walk through
and workers put them back at their price the same way. Any other shot leaves blocks as
they were. A player's breaks anybody's; an NPC's only those of a town its own is at war
with. The same shot hurts whom it hits as ever, and may have a `burst` for people too.
A soldier with such equipment is a siege engine's crew, and nothing else about it is new in the
data. It runs after nobody, leaves gear and the lookout to others, and on a raid keeps
its distance: from within range of the nearest of the rival's buildings still in use it
breaks that, the near side first, and what of theirs is in the way, such as the town's
wall. Where nothing can be got at it goes nearer, up to four times, then leaves it for a
while.

**Upstairs.** `waits` on a soldier or a healer names a room of the building it was
trained in, on any floor. With nothing to do it goes there by the building's own
stairs, spirals or ladders and takes a place of its own, instead of standing about at
the muster. From upstairs it notices a foe within 24 cells, two floors down as well,
if there is a clear line of sight, and comes down and out to them. While the building is in ruins, or there is no way to
the room, it waits outside with the others.

**Seeing a foe.** New personal aggro requires a clear geometric line from the
observer's eye to an exposed part of the target, within that NPC's existing
range. Walls, intact floors and terrain block it; a head above low cover can
be seen. This uses the same solid world as arrows, in addition to veils and
other awareness rules. Faction hatred, grudges and raid orders do not change.
A guard may answer a witnessed ally's call; a pursuit already in progress can
finish its known route, but never retargets the unseen foe's current position.
Whoever runs from a foe to somebody in arms likewise finishes the way there,
though a corner hides that foe, while it is still about and whoever they run to
is still there: once that one has moved off or can't look after them, they stop.

**Trees.** `wood.trees` are the flat objects anybody may fell with a weapon.
What is left is `wood.stump`, a cube: it stops a walk and is jumped onto. It
stays in the room as the town's blocks do.

**Gear.** A soldier sent out with `gear` carries real items, as a camp's members
do, and drops them where they fall. With `scavenge` (0 to 16 cells, default 0)
one that has nothing to fight goes over to better gear it notices and can walk
to, indoors too, takes it and leaves what it replaces. The rules of what is
better are the camps' own; an archer keeps to bows. No two of a town go for the
same item.

**Trades.** A building that `takes` gold, wood or both stands by the gate such
loads come in at, and a worker carrying nothing else may put them down there: in
its room with `stores` in the name, or just inside the door. They go to the hall
or there, whichever is the shorter walk. One that `forges` makes gear: a list of
items with a `cost` and `seconds`, each of an item with `worth` in the game's
rules. Its smith makes what most of the soldiers at home would trade up to, one
piece at a time, paid from what is put by for soldiers and only while the next of
those can still be paid. The piece lies in the room with `forge` in its name. A
soldier who has something worse walks in for it, `scavenge` or not, and leaves
the old one; a player may get there first. With nobody in want of anything
nothing is made. Both trades stop while the building is mostly knocked down, as
does the training of units that need it. One already paid for waits, and comes
once the building they learn in and all they need stand again, for nothing more.

**Studies.** A town's `studies` list what it learns for good: each `at` a building
of its own, with a `cost`, `seconds`, the `units` it is for (called ones too), and
what it gives them: more `health`, a quicker `pace`, less `rest` between attacks.
`needs` names other buildings and `after` a study that comes first. The town goes
down the list by itself, one at a time at each building, paid from what is put by
for soldiers and, while there is room for more of those, only if the next can still
be paid. It waits while the building is mostly knocked down. Everybody it is for is
better for it at once, whoever comes later too, and it stays when the building
falls. What a town knows is kept in `training`, so there is no new table; studies
added to a pack later are taken up by the towns a room has.

Gear in a town lies on the ground floor, where it is drawn. A player or a
townsperson takes it from beside it, not through a wall or a floor: the line from
their chest to it must be clear of blocks, bar those of its own cell.

Everything runs on the room's camp clock while somebody is in the room, near or
not. People within 72 cells of a player are looked after ten times a second; the
rest take a second's walking at once. Who was near one at their last look is on record
(private table `watched`), so the next one after a player leaves is worth the tenth it is,
also when the server has started again in between. Hosting a room founds its towns anew;
joining and resuming find them as they are.

A server published again with other data goes on with the towns its rooms have.
What was laid out keeps its saved blueprint, its damage, and the stock and people
that built it; new prices, people, looks, structures and later works count from
then on.

A building saved when its ground storey had no floor of blocks gets one before
the town's next turn (`townsfolk.ts` `floored`), once: laid whole where the
building was finished, and as much of it as the old server drew where it was going
up. Every block it had keeps its hits by what and where it is, and nobody pays.

To put a building into `order` before others, add the order as it was to the end
of `former` and leave it there for good. A town that was begun by it keeps all it
has where it has it, and goes on with what today's order has that it lacks, in
that order, on ground that is still free and by a road to its door. What there is
no room for any more it does without. How many works it had when the order changed
is kept at the end of its row's `plan` (`SEED:HASH:0@9`, the first former order
until nine works). A building its order never had is not asked for by units that
now need it until its own has once stood. An order changed without that founds
grown towns anew.

Only a town that no longer lies where it was, or whose first works lie
otherwise, or with blocks of an object the catalog no longer has, is founded anew,
and only that one. Members of a camp the pack no longer has are cleared away.

Five sender-scoped views serve the client: `works_in_my_window` (blueprints of
what is near), `masonry_in_my_window` (a digit a block for what stands, 128 to a
row, so a placed block sends one short row), `stumps_in_my_window`,
`towns_in_my_room` (each town's gold and wood, people and open work) and
`stores_in_my_room` (the rest of its stock, a row a resource, where towns have
townsfolk: `StaticVoidTown.stone`, `ore`, `metal`, `gems` and `food`, and
`warMetal` and so on for what is put by for those in arms). That last one is
subscribed on its own: a server without it still sends the rest, and the towns
are not `stocked`. The bridge passes
them on with `onTowns`, a blueprint once and then only the sections that change.
In Unity, `TownBlocks` keeps the blocks and gives the walking code the same
columns the server has, `StreamedTowns` draws them, and
`StaticVoidRoomSession.Towns` and `TownsChanged` give a game the numbers. A game
that never sets `StreamedWorld.masonry` gets a plain vertex-coloured material.

`NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns.test.cjs [--cases
OUT]` runs two towns for 17 minutes with their only player far away and checks
both stocks to the coin on every turn, then the rules of a stroke, a breach
opened by hand, walked through and mended for its price, two players' views, and
a felled tree. `--cases` writes the blocks for `tools/world/TownBlocksCheck.cs`,
which holds the client's columns against the server's. `node
network/test-towns-bridge.mjs OVERLAY` runs the same towns through the browser
adapter. `towns-gear.test.cjs` lays axes and a bow by two fighters and an archer
and sees who takes what, and that a wall is in the way until it is opened.
`towns-trades.test.cjs` runs two towns with a mill and a smithy, stocks to the
coin again, until every soldier has walked over for a better weapon; then knocks
the mill down, and has a player take a piece from the anvil.
`towns-riders.test.cjs` gives them a stable, holds riders to their share and
their speed, and shoots over a soldier's head into a rider at the same height.
`towns-forgive.test.cjs` has a player kill, wound and strike at walls, wait, leave and come
back, and publishes `forgive` over a grudge that had none.
`towns-reputation.test.cjs` has four towns, all at war, and a player who kills, strikes at
walls, shoots at them and brings a pole down: who thinks what of them after each, what the
towns' own war and a worker's clearing leave alone, scores fading back to 0, where they
come in and get up, by lot among equals, a crowd at one gate, no town to go to, and saved
grudges published over.
`towns-spares.test.cjs` holds a raid back from a town with too few soldiers and sends it
when there are enough.
`towns-paces.test.cjs` times riders at one and a quarter and one and three
quarters, near a player, far from one and as one leaves them, and has two barracks
choose in one look.
`towns-corner.test.cjs` puts two foes round a corner from each other, near enough to
hit but for it: a soldier steps up and hits with the first swing, and a worker, who
can't, goes on with their work.
`towns-watch.test.cjs` sends two archers of each town up a tower, keeps them there
while the rest march, has them hit a foe on the ground and be shot at, replaces
one that falls and takes the tower away from under them.
`towns-wall-watch.test.cjs` has six towns man their walls by stairs, spirals and
ladders, one to a piece; puts a foe outside and one inside; takes away a place, the
way up and the whole piece; and calls the march.
`towns-watch-room.test.cjs` asks for eight where there is room and where there is
not, breaks the floor under three, and counts who marches and who stays.
`towns-upgrade.test.cjs` publishes seven other builds over a room eight minutes
old and holds each to the paragraph above. `schema.test.cjs` fails when a
table, view or reducer that published databases already have changes: such a
publish would want their data deleted or everybody disconnected. New ones go into
its fixtures with `--write`, in the same change.

The hands a town started with (`start.workers`, or `workers` where that is fewer) come before its
soldiers. What they eat is kept for them while any is missing, and they are trained even where
there is no food left over, as when a farm is broken or soldiers were there first; so a town is
over what it can feed by the hands it was missing at most. It pays for them as ever. A town with fewer than half its first hands takes the next worker for whatever gold it has, and one with none left gets one for nothing, so it is never quite gone. `towns-hands.test.cjs` takes workers from a full town.
`towns-heal.test.cjs` gives both towns a temple and healers, hurts a worker, a
player and those on the march, puts one where nobody can get to, lays better
gear about, and holds a player's mending to an NPC's.
`towns-arcane.test.cjs` has both towns raise a building of three floors after the first of
their wall, follows its casters up to the study at the top and down to a foe at the
door, and holds a player's bursts to an NPC's: near and far, among their own, into the
ground and at a wall.
`towns-siege.test.cjs` sends slingers out with a raid: their stones open the rival's
buildings from a distance and never touch their own, the rival's workers put every
block back, and a player's stone breaks a wall where an arrow does nothing.
`towns-called.test.cjs` sends callers out with a raid: what they call stands beside them,
fights, is never more than it may be, and goes when its time is up.
`towns-studies.test.cjs` follows every coin while both towns learn all there is, knocks
a smith down in between, and times the same fighters before and after. Not here yet:
nobody wins the war for good.

#### Jobs and what a town owns

Two modules without tables hold the rules that a town with homes, jobs and nine
resources goes by, and are what a new kind of job is added to. "Homes, jobs and
food" below is how a pack turns them on.

`ledger.ts` counts **gold, wood, stone, ore, metal, gems, food, fiber and cloth** in whole
units. A price is so many of any of them, and is paid whole or not at all. A town deals
in those its pack has a use or a source for, and says so with a row for each, 0 when it
has run out. There is no row for the others: none is not the same as never. A saved town
has none of what its game deals in from now on.

For whoever deals with a town, in the same reducer as their own side of it:

- `people.deal(ctx, town, {takes, gives, at})` (`townsfolk.ts`) gives the town what it takes
  and hands over what it gives, both or neither, and never what the town keeps for itself.
  `at` is the building it is done in (`counter` says which), the hall without one.
  It is `false`, with nothing changed, for a resource there isn't, for anything but whole
  numbers of 0 to 100000 a side, for the same one both ways, for more than a town's stores
  can count, and for nothing at all.
- The table `town_need` says how much of each a town has a use for (`need`, whatever it
  has of it already) and how much of that is not for sale (`keep`). It is written in the
  town's own turn, when it changes.
- `people.surplus(ctx, town, item, work)` is how many pieces of gear the shop in one of its
  buildings may sell: what is on that building's own shelf, over what its own places need.
  `onShelf` (`holdings.ts`) are those pieces.

`goods.ts` and `holdings.ts` are for gear a town makes: `recipes` of a building, the `kit`
a job takes, how many sets each building has to have by (one for each of its places a job
is learnt at) and how many are made for it (half as many again, rounded up). Two buildings
with a place each keep one set and make two each. Somebody is fitted out from the shelf of
the building they learn at and from no other (`people.fitting`): what is over elsewhere is carried there first. Whoever
began with less comes by the rest at home, but gives up nothing they picked up themselves for a piece
worth no more (`worth`, the measure for gear off the ground); a new job is learnt with its own set. A piece is one row of `item` from the
day it is made, and only its owner changes: `stock:TOWN`, `aside:KEY` for whoever is on
the way to a job, `bound:WORK` and `load:KEY` between two buildings, `fence:TOWN`, or `home:WHO` for what a character has put away at home. `steps.ts` says who may go from one job to another
(`from`, `least`, `cooldown`, `master`).

Workers make it (`making.ts` has the rules, `townsfolk.ts` who does it):

- One of them goes to a place of the recipe's `station` kinds in that building, pays the
  whole price from the stores with the first stroke there, and is at it for its `seconds`.
  `craft` has a row for each place somebody is at, or began at and left.
- First comes what a building has less of than its own places need, and what is wanting for
  that and made here too (fiber into cloth), that before single pieces. While somebody waits for a
  coat they weave no more than those coats take, nor more than they keep by. They go for the fiber or
  gems of the first of those before the town is all built. Then the usual work, and then what is made for
  the shelf, and any cloth, up to their targets. Half of the workers at most make things.
- Whoever stops half way, dies or is called away, leaves it as far as it was. The next goes on with it,
  for the one price, also after a new version or once a ruined building is in use again.
  Only if the place itself is gone does the town have its price back.
- A finished piece is for the shelf of a building that has too few of it, else for this one's.
  A new one goes first to a building that has none of it and a place free for somebody who takes
  one along. So nobody waits at an outpost or a guardhouse while the hall's shelf fills up.
  Somebody who came with less goes in for it, also a guard on their rounds.
- For another building's shelf it has to be carried. It lies where it was made (`bound:WORK`, with the
  building it is for in `slot`) until a worker with free hands comes in for it, and is in their hands
  (`load:KEY`) until they stand inside the other building. Until then nobody is fitted out with it and no
  shop has it, but it counts as there for what is still to be made. The next fetched is one that somebody
  could take up a job with right away. One worker takes up to three pieces for the same building.
- What is over on one shelf goes the same way to a building with none of it, once somebody there is short
  of one or could take up the job it is for.
- Called away, they bring it later. Where they fall it lies on the ground, as what they had on does, and custodians
  or anybody else may pick it up. With the building it is for gone, it is for the next with a use for it. With the one it
  lies in down, it waits there until that is mended, and nobody is sent into ruins for it.
- A room saved before keeps all that is on its shelves, where it is. `towns-carried.test.cjs` does all of this.
- A town starts with none of it. With no cloth and no gems it makes its own as the workers bring in
  fiber and dig; a job whose gear nobody has made waits.

`wares` of a building are as `recipes` are, up to 512, for its shop alone: things the town
itself has no use for. They are no part of a kit, and of nobody's floor or target.

- Each has a `target` of its own, how many of it the shop is to have (1 to 8). It has nothing for
  sale that isn't there, piece by piece.
- `shelf` is how many pieces of all of them the building has room for (24, at most 64). A list whose
  targets add up to more than that takes turns: each day (UTC) as many kinds as there is room for,
  the same for everybody. What is left from another day stays for sale, and takes up room.
- `staple: true` marks what a shop is known for. Those take no turns: each has room for its `target`
  every day, whatever else lies there, and only the rest of the shelf is for the others. A pack
  whose staples need more room than the shelf has, or have no price, is refused. In a room saved
  before there were any, what already lies there stays and the staples are made besides, so for a
  while it may hold more than `shelf`.
- A building makes one at a time, of the kind it has the smallest part of its target of.
- They come last: after building, mending, what people wear and what the shelves are to have of
  that. They only take what the town has over and would sell anyhow.
- With `folk.shops: true` a `staple` a shop has none of doesn't wait for all that. With at least
  `folk.hands` workers, one of them at a time makes such a piece before the next thing is built, for
  the whole price, out of what neither building nor anybody's gear takes. Nobody does while something
  that stood is damaged, a foe is in the town or within 80 cells of it, or needed gear can be made: those
  come first. All that is looked at again until the piece is paid for, with the first stroke at the
  bench: if something comes up on the way there, whoever set out for it lets go of it and the bench is
  free, with nothing spent. What is made last of all, a second piece of the same kind and what is no
  staple among it, goes on just as it does without `folk.shops`, whatever waits. What is paid for is
  finished, by them or, if they are kept from it, by another later. Off unless the pack says so.
  `town_spare` says how much of `town_need` is only for gear nobody waits for.
- What a town still has to make for gear nobody waits for doesn't keep it from putting by for war, up
  to what it puts by at most. So a mount or a machine comes before the third sword on a shelf, also in
  a town that has less metal than all its shelves would take. `towns-put-by.test.cjs` does that.
- What the next one of a building takes and the town has none of to spare, workers go and
  get from the deposits, or make first (cloth), also last of all. While the town puts by for war,
  one worker at a time sees to all of this. One that takes something there is no
  way to get asks for nothing, and the others are made without it.

Somebody goes from one job to another the way anybody takes up a first one, and stays who
they are: same key, same work, same name.

- The town picks who: they have the job it is taken `from`, are at home and well with their
  hands empty, and have never gone further at a building of that name (`career`). A town
  keeps the workers it cannot do without, and somebody to hold it.
- As they set out a place there, a whole set from that building's shelf and the price are
  put by for them. They have their old job until they are at the place and have learnt the
  new one, then the old one is somebody else's to take.
- All they had stays theirs. What the new job has no use for goes into their own pack, the
  same `item` row with the same id: the last free place, `pack:23` first, and never the
  first three, which are for what a custodian finds and brings to the town (`items.ts`
  `keepPack`, `isKept`). The town gets none of it back, so the next one needs a new one.
- Nobody is made to put any of it down. Without a place for each piece that will come off,
  and for the pay, somebody isn't picked. Out of places on the way, they don't go after all,
  and the set and the price are the town's again. Out of places once they have paid, they
  wait in their old job, with the set still put by, until there is one: it is paid once, and
  that holds over a restart. Better gear that comes later (`fitOut`) needs a place for the
  old piece too.
- What they were only handed is not theirs to sell: it keeps its `issued` mark in the pack,
  no shelf, fence or shop takes it, it needs no place, and with none left it is gone, as it
  is when they fall. The rest they leave where they fall, as all they have on.
- A piece of the set they have on already, one the town made, needs no second one: they keep
  it, and only what they lack is put by. The set is whole all the same, or they don't go:
  the town picks from those there is a whole set for. `towns-worn.test.cjs` does that.
- The building then rests for the job's `cooldown` (`facility`, over a restart as well).
- Killed on the way, or with the building gone, everything is back where it was.
- Whoever comes to learn may have the place of somebody in arms who only keeps it between
  watches. Such a one gets the next that is free.
- A piece is for the shelf of the building that has least of what it has to have by, with what is on its way there. Only
  the first set of a job's `kit` is kept by; the others will do if they are there.
- A town's outposts have their own shelf and floor, for the jobs they offer.

`jobs.ts` says who does what. A building offers a job, and the world pack says so on
the units of a town:

```json
{"creature": "ember-guard", "role": "guard", "at": "guardhouse", "places": 2,
 "cost": {"gold": 20, "metal": 2}, "seconds": 10, "needs": ["barracks"], "share": 1}
```

- `role` is one of `folk`, `worker`, `guard`, `militia`, `soldier`, `healer`, `shopkeeper`,
  `fence` and `custodian`.
  `ROLES` says what each does: works, fights, goes on raids, mends, and whose stock pays
  for it. Code asks that table, never whether somebody "is no worker".
- `at` is the building that offers it, `places` how many may hold it for each of
  those in use, `cost` and `seconds` what learning it takes, `needs` and `share` as before.
- `folk` have no job. Homes raise them for food; they are never offered as a job.

A job goes to the nearest townsperson without one within hearing (`nearest`). They
speak for it, walk to the building, and only there is it paid for, once. They learn it
inside and are then the same person with another unit: same key, same place. They keep
it until they die, and then the place is open again.

The gold of that price is their pay. As it leaves the town's stores it is a stack of gold in
their own backpack (`earns`), to the coin and once for each job, a first one and the ones after
it alike; the other resources a job costs are used up. It is an item like any other: it lies
where they fall, for anybody to pick up. With no place left in the backpack for all of it the
pay of a first job lies at their feet, and nobody goes from one job to the next at all
(`pockets`): they stay as they are, and nothing is paid or put by for it until there is room.
The first three places of a backpack are for what a custodian finds, and never had more in them,
in a town saved before either; from the fourth on it is their own (`isKept`, items.ts), which no
custodian brings to the town. Pay that was due before there was any isn't made up for. In a game
whose items have no gold (`resource: 'gold'`) a job's gold is used up like the rest.
`towns-pay.test.cjs` lives through all of it.

What is their own and not worn they sell (`sell`). With nothing else to do, called nowhere and in
no raid they walk to the nearest fence of their town and take up the offer anybody has there, by the
same `trade`: the piece is the fence's then, and its price comes out of the town's stores into
their backpack, one piece at a time. With their pack full, only a piece whose price has a place there
once it is gone. What has no price stays with them, and so does everything while the
town is short of gold, the fence has all they can keep or there is no way to one. What they came with
and what a custodian found is never sold. `towns-sells.test.cjs` lives through all of it.

What they don't sell they keep at home (`keepAtHome`). With nothing to sell either, whoever has a bed that can
be walked to takes there what has no price, and of what has one all that is more than half of their own
places holds, so there is room for pay and for the next piece. Beside the bed they put it down as anybody does (`keep`): the
same row, owned by `home:WHO` now, `slot` the building, so no store counts it and no worker, custodian or neighbor
touches it. Gold, what they wear, what they use up, what they were only handed (`issued`) and what a custodian found stay on them.
With another bed they go by the old house first (`fetch`) and bring it all along. If they die it lies on the
floor where it was, once, and so it does with a town that is cleared. Without beds in its rooms a game has none of
this, and a saved town begins with nothing put away. `towns-keeps.test.cjs` lives through all of it.

`openings` gives a building's jobs in the order they are filled. Until a town has its
first `hands` workers nobody takes another job; after that whoever is furthest behind
their share comes first, and more workers turn and turn about with those in arms.
What is put by adds up for the dearer ones, and those ahead of their share wait for it.
They don't wait for whoever lacks something they don't cost themselves: a town without
metal goes on taking militia, up to their `places`. Nor do those with `places` wait for somebody
who only waits their own turn: a town without gems, whose soldiers wait for a healer, goes on
filling its guards' and militia's posts.

Guards and militia hold the town and stay when a raid goes; soldiers are who raids. All
three are paid from what is put by for soldiers, and all three cost gold. Guards and
soldiers cost metal as well. Militia have wooden clubs: they cost wood, and never metal.
How much is the pack's to say, and `noJob` says what is wrong with a price that breaks this.

**Who holds the town.** A town can have units of the roles `guard` and `militia` now, at
the price of any other unit. They fight as soldiers do, but only in and round the town
(40 cells past its edge): whoever gets away further is let go, and nobody shoots past it.
They hit whoever is in reach of what they hold, but go after nobody except the one they
are called to. They stay when a raid sets out and don't stand on lookouts. `guards.ts`
says who goes where, worked out afresh every turn, so there is nothing saved and nothing to call off:

- A **foe** that anybody of the town has in sight calls three of them, guards or militia,
  the nearest first; every foe has one before any has two.
- One of the town who doesn't fight and is **hurt** has a guard walk with them until they are
  well. Healers do the mending, in a town that has some.
- What was **struck** or broken in the last minute has a guard stand by it, off its plot. The
  workers mend it, for its price, as ever.
- With none of that, **militia** wait where their unit `waits`, or on the green, and
  **guards** go the rounds: the door of every building in use, the gates and the green, a
  few seconds at each, no two bound for the same one. At most half of them are away from it
  for the hurt and what was struck.

`guards.test.cjs` checks who is sent, and `towns-guards.test.cjs` lives through all of it in
a town. In a pack with `folk` they are hired and paid for like any other job, and `noJob`
checks their prices.

**Who minds its trade.** Three more roles keep a town's trade. They don't fight, and run from a
foe near them to whoever does. Nobody takes one of these jobs before the town has its `hands`
and somebody in arms.

- A **`shopkeeper`** has a place of their own (`station`) in their building and stands at it.
- A **`fence`** goes about the town. All the fences of a town have the same to sell.
- A **`custodian`** picks up what lies in and round the town, carries up to three pieces home and
  leaves them there: from then on they are the fences' to sell, the very same rows. No two go for
  the same thing, and somebody else may be there first. What they find no way to they leave for a
  while, and what lies by an anvil is left for whoever it was made for. They fetch nothing more
  while the fences have forty. With nothing to fetch they go about, and look round where they stop and
  before they go on. A stack of wood, or of anything
  else the town has a use for (`stacks.ts`), counts as one piece: it goes into the stores of the building they are based in, like any
  load, every unit of it once, and never to the fences, however much those have. What no
  town here has a use for is left where it is.

A fence and a custodian can have their job at an outpost too (`outposts.jobs`), and that
custodian brings what lies out there in there. An item that is no stack is worth something to any of them only
with a `price` (`items.ts`), in whole gold from 4. `trade.ts` says what a shop and a fence
do with it: a shop asks all of it and buys nothing, a fence pays a quarter and asks three quarters.
`keepers.ts` is what they do all day, `errands.ts` who fetches what, and `masters.ts` who
becomes the one master of a job in a building. `traders.test.cjs` checks the rules and
`towns-traders.test.cjs` lives with them. With `from` a shopkeeper is taken from the workers, who
walks to the counter and learns it there like any other step; the shopkeeper a saved town has stays.

**Its masters.** A unit of its own with `master`, the unit it is the master of, and with the same
role and `at`, taken `from` that very unit:

```json
{"creature": "ember-guard-master", "master": "ember-guard", "from": ["ember-guard"], "role": "guard", "at": "guardhouse",
 "station": ["master"], "kit": [{"kit0.mainHand": "battleaxe"}], "cost": {"gold": 60, "metal": 10}, "seconds": 6}
```

- There is one at most in each building. Once the town has its `hands` and the `kit` is there, whoever
  has had the job longest of those who are free goes and learns it, at a station of the kind `master`.
  That place is theirs from then on, also while they are out on a raid, so a building needs one for
  each of the jobs it has a master of. When they die it is open again, and the next one goes.
- A building keeps one set for each master it can have, not one for each place that could be theirs. What nobody but a
  master wears is made once somebody is in their trade; until then everybody else's gear comes first. And a town
  puts by for one master at a time, not for a whole raid of them, so a dear one doesn't keep it poor.
- They keep their trade, and wear and drop the `kit` like anybody's gear. The unit's own `health` and `kit`
  are what makes them stronger.
- They stand and fight. A master among the workers goes for a foe the others run from, though not for
  another town's who only came for wood. A master among the healers mends as before, and one who trades
  still runs.
- A master of riders or pilots names no `rides`: they keep what they rode before (`mastered` in `towns.ts`). It
  has one of the `places` of that job, so nothing more is made and nobody more is taken on for it. They set out
  on foot; whoever gets up on the way puts it back in its place first. With one place, the only pilot is the
  master too. An escort's master rides nothing, so another escort comes.

`towns-masters.test.cjs` goes through it in a town, with a shop whose keeper was a worker.
`towns-riding-masters.test.cjs` does for riders, pilots and escorts.
`towns-masters-turns.test.cjs` does with a turn for the shops (`folk.shops`) and without.

`raises` tells a home when to raise one more: a bed free, a job for them (`employs` counts those), nobody much without one, and
food for it, with the next one's food kept by once there are two workers, so that a town
that loses everybody can start again. `jobs.test.cjs` checks all of it.

#### Homes, jobs and food

A pack turns this on with `folk`. Without it towns feed and train their people as above.

```json
"folk": {"start": 1, "hands": 4, "near": 120, "idle": 2},
"start": {"gold": 200, "wood": 150, "built": 4, "workers": 0},
"buildings": {
  "hall":  {"structure": "hall", "homes": 4},
  "house": {"structure": "house", "homes": 6},
  "farm":  {"structure": "farm", "grows": {"each": 40, "again": 90, "room": "granary"}}
}
```

- `homes` is how many have a bed there, where its rooms have no beds to walk up to (below).
  While there are more beds than people, and more jobs, each home raises one at a time for the price of the
  unit with the role `folk`, which is food.
- **No more people than jobs.** A town has as many jobs as the buildings it uses have `places`, `jobs` of a building included, with
  workers up to `workers` and one master for each building that has them, and what its outposts have places for, also one that is
  still being built. A job whose `needs` don't stand isn't counted, nor
  one nobody can come to: guards taken `from` the militia need two places for militia, since the last one stays (`attainable`
  in `steps.ts`). Whoever has such a job already keeps it, and counts besides. **One with no `places` has no end**: while such a building
  stands, only beds, food and `idle` hold a town back, so a game that wants its soldiers counted gives them a number. Whoever lives
  there already stays, in a saved town with more people than jobs too, and nobody new comes until a job has no one for it.
- `grows` is a field: `each` food at a time, ripe again `again` seconds after it was
  picked bare. A worker goes to the `room` it names (the middle if none), picks it a
  `bite` at a time and carries it home. Something to eat comes before other work while
  the next one couldn't be raised.
- `folk.start` is how many are there on the first day, `hands` how many workers come before
  any other job, `idle` how many may be without a job before no more are raised. `near` is
  how far a job is heard of, and must reach across the town.
  On the first day they all stand by the hall's door, on a slope wherever somebody walks to
  from there.
- `folk.meals` is how many people's food a town lays by while its fields bear, 3 to 100, and
  half that while fewer than `hands` of them work.
  Without it a town stops at what the next two or three eat, and one whose workers are killed
  soon has nobody to pick and nothing to raise anybody with. Give a pack with raids more.
- `folk.quiet` keeps people in while a foe is that near the door, 1 to 100 cells: nobody is
  raised there, comes out, or is taken on to work. Who was on the way has eaten and waits.
  Whoever has no job is still called to arms there, once the town has the hands it needs.
  Without it homes go on sending people out to raiders at the door, and all the food with them.
- `folk.wages` is how many workers' pay building, ground and war leave alone, 1 to 30, and 1
  if not said. It is there for whoever comes after a raid. A town that says it also raises no
  more than one beyond those it can pay, and digs for its next worker's pay before it repairs.
- `folk.digs`: with nobody at work and too little gold in the town to pay the first who would
  be, those without a job dig for that pay and carry it home. Nobody works for nothing. Without
  it a town that has people and no gold stays like that for good.
- `folk.flees`: with more than three foes in the town, or within 80 cells of it, to each fighter it
  has left there, workers and those without a job leave by a gate no foe is near, for the mine or the
  forest. A worker digs meanwhile, and brings it home once they are gone. Whoever is called to be a guard,
  a militia or a soldier stays and learns it, so that somebody holds the town again. Raiders whose raid is
  over and who are on their way home don't count, unless they are after somebody there. Without it workers stay at their work and fall, and a
  town that is raided often may never have more than one or two of them.
- `folk.wanders`: those without a job walk about instead of waiting inside the gate. Each picks a building of
  the town that stands and one of its four corners outside, by the room's seed, goes there, stays a moment
  and picks another; what stands at the town's outposts counts. They keep off doors, off what is still to be
  built or mended, and off a corner somebody else is on the way to. One they can't get to they leave alone for a while. They
  hear of a job wherever they are, and are off to it at once.
- `folk.shelters`: those without a job run from a foe within sight before they go for a job or anywhere. They go
  to somebody of their own town in arms within 60 cells whom they can get to, stand beside them and not where they
  are, and never by a way that is past the foe. They go after them if they move, to somebody else if they fall,
  and where there is nobody, to wherever is farthest from the foe. A gate with a foe by it is no way in: they
  take another, or keep off. When the turn has no looking left for a way they go a few steps off the foe, not on
  along the way they were on. They run (`sprint` in rules.ts), or walk at their fastest in a game without
  running; every other walk is at their usual `pace`. A job they were called to stays theirs. Somebody of another town who never goes after anybody, a worker out for wood, scares nobody.
  In a game with `fists`, whoever is no fighter and has nothing in their hands punches a foe who is
  right at them, but only while they stand: shut in, or by the guard they ran to with the foe still on them. They
  never stop running to do it, and go after nobody. Without `shelters` or `flees` they punch and go on with their day.
- `start` may name any resource, and a price may name any that a town can come by: gold,
  wood, food where some grows, and what it starts with. `food` caps are for packs without `folk`.
- `places` on a unit says how many may hold that job for each such building.

Nobody comes for free: every resident is paid for in food and every job at its price. A town looks
after its own way back. It keeps by what the next resident eats and the next worker is paid, and
builds with neither. With nobody left who works or could, the hall, even in ruins, raises one more
for that food, and what was put by for war may help pay. In a game with [beds](#beds) it needs a free one for them as well. A town that has lost everybody and
that too is gone.

`"relief": true` in `folk` is an emergency for a pack that would rather have such a town back. The hall
then raises one more for whatever there is to eat, even nothing, and a town with fewer than half its
`hands` takes a worker for whatever gold it has. In a game with beds only the second holds. It is off by default.

What a town has lies in its buildings. What its hall holds is on the town's own row and in `town_stock`;
every other building, outposts too, has a row in `work_stock` for each thing there is any of. The town
has all of these together: `stores.ts` counts it when somebody asks, and it is saved nowhere, so no
second number can say something else. A load lies where it was brought, and what is smelted or made lies
where that was done. What a custodian fetches lies in the building they are based in, and what somebody
buys or sells comes out of and into the one whoever they deal with is based in. What is spent comes out
of the building it is spent in first (a fee where the job is learnt, a batch where it is smelted), then
out of the others, and out of the hall last. Putting by for soldiers moves nothing. A building in ruins keeps what lay in it: the town still owns it, may
spend it and brings no more loads there until it is mended. A world saved before has all it has in its
hall, on the rows it always had: nothing is moved, so nothing can be moved twice.

Without more data loads go to the hall, and to an outpost or a building that `takes` them. With
`stores: {each, detour?}` in the towns every building with a room of its own takes them, but for homes:
`each` is how many goods it holds, of all kinds together, unless the building says another number
(`holds`, 0 for none). It takes a whole load or none of it. Workers walk to the nearest one with room;
one they find no way into is left out for a while, and the hall takes whatever comes. Whether there is
room is looked at once more as they put it down: with none left they keep the load and walk on with it to
the next. A custodian whose own building is full does so too. Goods never turn up in another building than
the one somebody stands in: what is made, sold to the town or given back in a full one stays there. A building
with more in it than it holds keeps it all and is brought no more. `storehouse: true` on a building sends loads there first,
as long as it is no more than `detour` cells (16) further than the nearest.

A home belongs to who lives there. `towns.ts` `isHome` says which buildings are one: those with `homes`
where the town has no business, so no hall or outpost, no storehouse, nothing that `takes`, `grows`, `makes`, `forges`, sells or
keeps watch, and no job to have or learn. Nobody brings a town's goods there, and should a row of `work_stock`
name one it is no part of what the town has: it is not counted, spent, sold or moved. `holds` on one is an
error in the data. A hall, an outpost or a farm with beds keeps the town's goods at its `store` places, and
what is private belongs in its bedrooms, which have no such place.

A tile's `stations` may name places of kind `store`: a free cell where somebody stands to put goods
down, reached from the door. Every building but a home should have one, and a storehouse several, so that they do
not wait for each other. Without one they go to a room called `stores` or else to just inside the door, as before.

Goods are only ever put down from inside: whoever has them has come into that building, stands on the floor its place is on, and
has nothing solid between their chest and that place. The same goes for the way there, so that nobody stops outside
a wall with the room right behind it, or on the ground under a raised outpost. It is so for workers and for custodians, who
bring what they find to the building they are based in, whatever loads that `takes` from workers, and to the nearest with room when it
is full. The hall is no exception, also on land left as it is, where it is a building out there like any other. While a
hall lies in ruins, maybe without a floor, the ground in there will do. Only a building saved before anybody knew its
rooms takes goods at its door, from outside.

The tables are private: `town_stock` (what a town's hall holds besides gold and wood; no row yet means what
the pack starts it with), `work_stock` (what its other buildings hold), `growth` (what is left in a field), `burden` (food in somebody's hands)
and `hiring` (who is on the way to a job, unpaid, or learning it, paid). An NPC that takes a job
keeps its key and changes its `creature`; the Unity adapter draws it again.

A pack in use can turn this on. Everybody keeps their trade, homes go up as later works
do (`former`), and who is missing from then on is raised and takes a job.

`towns-start.test.cjs` starts both towns on both coast worlds with one resident each and no
metal. The resident takes a job, a harvest raises the next, and they fill up to all their workers and
wooden-clubbed militia. Then each loses a worker, its farms with all its food, and everybody, and pays
its own way back. Last, everybody goes and all it had: it stays gone, and with `relief` it comes back. `towns-homes.test.cjs` holds a job to one
payment and a field to what has grown, and sees that only soldiers raid.
`towns-stores.test.cjs` opens a world from before twice, with the same goods both times, builds with an
empty hall out of a full farm, and out of both in ruins, with every bit on the books at every tick.
`towns-haul.test.cjs` follows one load at a time: past the home they stand in to the next building, on to another when that
is full or fills up before they are there, to the storehouse first, past one whose door is built shut, and into the hall when all are full.
It also leaves goods in a home of a town with next to nothing, where nobody counts or touches them, puts a worker with a load outside
the wall of a farm and of the hall, right by its room, and a custodian with metal on the ground under the outpost they are based at: neither puts any
down before they are in there, on its floor.
`towns-beds.test.cjs` sees that the bed a person has (`home`) goes with them, and that beds and what is
in each building (`work_stock`) go with their town, by the town each row names.
`towns-owners.test.cjs` gives an empty house to a player and to somebody of a town, and sees whose it stays and who lives in it.
`towns-buys.test.cjs` sells the spare homes of two towns to a player and to somebody of a town, and none that anybody needs,
nor one that somebody is on the way to a job in or where something paid for isn't done.
`towns-people-jobs.test.cjs` gives a town of five jobs twice the beds: it stops at five, and one saved with more keeps them all.
`towns-meals.test.cjs` empties a town with bare fields: it raises as many as it had laid by food for.
`towns-beset.test.cjs` puts raiders at the doors of an empty one: it spends nothing and nobody comes
out until they are gone, and then it is worked again, also with not a coin left.
`towns-flees.test.cjs` lets raiders into one with nobody to hold it: its workers live, dig, and mend it after.
With raiders standing by, those called to arms are trained all the same, and once the raid is
over the workers come back though the raiders stand there still. One who fights in the town, on no
raid, has them leave again, and one who only stands there on the way home doesn't.
In all five of these, every tick accounts for all seven resources. `towns-upgrade.test.cjs` turns
homes and jobs on in saved towns.
`towns-idle.test.cjs` watches those without a job: each goes round several buildings, an outpost's too, and is
off to a real job within seconds of it coming free. With a foe near they run to a guard, after him when he moves, to
another when he falls, and away from it when there is nobody. `manners.ts` has that way out by itself, `refuge`,
for anybody else who can't face a foe.

#### Beds

A room's tile says where its beds are as it says where people work (next section), with the kind `bed`: `x` and `z`
are the free cell beside it, where somebody gets in, and not the bed itself.

```json
{"name": "bedroom", "room": "bedroom", "rows": ["......", ".b..b.", ".b..b.", "......", "......", "......"],
 "stations": [{"kind": "bed", "x": 2, "z": 4}, {"kind": "bed", "x": 3, "z": 4}]}
```

- **How many live there.** A building laid out with such places has that many beds, and its `homes` is not read. On land
  left as it is, one without any has none in such a game, whatever its `homes` say, so its hall needs some in its rooms. `homes` still
  counts there for what stands as it was laid out before the game had beds: by a drawing kept for it (`legacyStructures`), or
  until its turn to get its places comes. It counts too on levelled land for one without any, and in a game with no beds. `homes` 0 is for a building that
  shares such rooms and is nobody's home. A building whose rooms may have beds has to say one or the other. No number is the engine's.
- **One each.** The private table `home` has the building and the number of the bed for each person. It is theirs in every
  job they go to. Somebody new, or whose bed is gone, gets a free one in the building nearest to them, and whoever has been
  in the town longest chooses first.
- **A bed counts** while its building is in use, or is the hall, its floor stands, and, with any block of the building gone,
  there is still a way to it from the door. Whoever loses theirs lives on, takes a free one, or waits, and has
  theirs back once it is mended.
- **Nobody is raised without one.** It takes a bed that is free and food for one, and whoever is on the way counts as in theirs. That
  goes for a town with nobody left to work too, and `relief` doesn't change it: with all its beds taken by others it waits until one is free.
  One that has lost everybody, and its hall down to the last bed, is gone.
  If the bed is gone by the time they would come, they wait, paid for once, and come when there is one again.
- **A new town** in a game with beds in any room starts with no more people than its hall has beds and it has jobs, however many `start.workers` and
  `folk.start` ask for: workers first, since they build the houses, and each costs the food anybody raised costs. The rest are
  raised as beds come. Put a building with beds early in the towns' `order`, because until it stands the town works with
  those few. A game with no beds has all of them there on the first day, as ever.
- **Saved towns** keep everybody. Buildings that stand get the places as they get those for work, one building a turn, and no
  block changes. A room that has no free cell for one goes without, so an old building may have fewer than a new one. With
  more people than beds, nobody leaves, and nobody new comes until there is room.
- **A home is private.** Its beds and what is in it are for those who have a bed there, unless somebody bought it: then they are the
  buyer's alone. `residence.ts` is that rule, one for every character by their key, a player or somebody of a town, and
  `people.residence` tells it whose a building is. Whoever only works for the town or fetches for it is never let in.
- **A home somebody bought** has a row in the private table `home_owner`: the building, its town, and the character. The town has
  no beds there from then on, so it houses nobody in it and raises nobody for it. It stays theirs while they are away and through a new
  build, and goes back to the town with an owner who is gone for good. Only one that is nobody's and that nobody has a
  bed in may be given over (`vacant`), so nobody loses theirs. Older rooms have no such row.
- **Buying one** is the intent `buyHome` (`home`, and `gold`, the most they agreed to), the same for a player and somebody of a town.
  `sales: {homes: 100}` in the game's data turns it on: what a home costs, in percent of what its ground came to and its blocks cost, in gold,
  goods at what a hundred of them are worth (`hundred`), rounded up. Without `sales` nothing is for sale. What the ground came to is kept when it is
  paid, in the private table `home_ground`, so a new price for ground changes nothing for what stands. A home from the first day, which nobody
  paid ground for, or from before that table goes by what ground costs now. With goods in it that the game gives no price, a home isn't sold.
- **For sale is only a spare one**: a home that is whole and nobody's, that nobody has a bed, grows up or keeps anything in, with no goods or gear of
  the town's there or meant for it. Nor while somebody is on the way to a job there or has a set put by for one, as in a room saved when that house
  still had jobs: it is sold once both are done with, or they are dead. The same for anything the town has paid for there and that isn't done (next). A home once bought gives nobody of the town a job either, whatever a later build makes of it.
  It stays private in any later build, also one that says such a house takes loads, grows, makes or sells something: nobody of the town
  puts anything down there, takes anything up, picks, works or learns there, the town counts nothing in it as its own, and plans on other
  buildings for all that. Only the walls are still the town's to mend. The houses nobody bought are what that build says.
  And only while the beds in the town's other whole buildings are enough (`bedsNeeded`): one for everybody who lives there or is on the way, and one
  more for each place at a job that nobody has and nobody without a job can take. So seven who fight with no number of places and seven places nobody
  has are fourteen beds. Places nobody can ever come to keep none free. A job with no number of places keeps no bed free, but a town with one goes on raising people
  while it has beds, so its homes fill up: give each job its `places` where homes are to be spare.
- **What a town pays for ahead of time** is written down in the private table `paid_for`: what its people make at a bench, a batch of metal, a piece at a
  smith's, a mount or a machine, and what a job takes besides the pay, with the building, what it cost and whether that came from what is put by
  for war. The row goes when the thing is done. Where it can't be done any more, as the town no longer has the building, or it makes no such thing in this
  build or is somebody's home now, the town has exactly what was paid back, once, where it came from and never in a home, whatever such a thing costs by
  then; whoever was learning keeps their pay. That goes for a sword at a smithy that is gone too, due or not: nothing is made where there is nothing. In a building
  that is there, but works no metal any more, it is finished if the game still knows it. Whoever dies learning a job takes what it took with them: that is used up, nothing of it comes back, and the row
  goes as they do. A row with nothing behind it any more, as in a room saved before that, is crossed out at the town's next look, and gives nothing back.
  Of what was begun before that table nobody knows what was paid or from where, so nothing is written down or given back for it: it is done as it was begun where
  that can be, and otherwise it waits as it is, counted as nothing the town will have, and that home unsold, for a build where it can be done. Whoever was
  learning such a job where there is none any more keeps their pay and looks for another.
- **They buy it standing in it**, up, no foe of its town, with all of the gold in their own backpack. The town gets exactly what they pay, and
  the row in `home_owner` is written with it, or nothing happens at all. People of a town never buy one by themselves: towns give them theirs.
- **A client** reads `homes_in_my_room` (what is for sale and for how much, and what is mine) and `my_things_at_home` (mine alone), and calls
  `buy_home_intent`, `keep_at_home` and `fetch_from_home`. Nobody is told who bought a home, only that it is no longer for sale.
- **What is kept in a home** belongs to who put it there, not to the house. `keep` and `fetch` are intents of any character standing in
  the building: on a floor that one can walk to from its rooms without leaving it, so not in the air over it or on its roof; in ruins on
  whatever is left. `keep` only if they may use it (`mayUse`), up to a backpack's worth each. Their own they may fetch back
  also where they live no more. Of what goes in from a backpack or a quick slot, or back into a backpack, nobody else in the room is told the name.
  `keptIn(ctx, work)` in `holdings.ts` is everything anybody has in a building: whoever comes to sell homes
  asks for one that is `vacant` and has nothing in it. Players get no reducer or view for either yet; those come with buying a home.

`towns-housed.test.cjs` looks at every bed on every tick: through every job up to guard, with a house razed and mended and a
floor gone from under one, in a town saved with more people than there are beds now, and in new ones, on built and on natural
land, whose game asks for three times as many as there are beds. It takes a town's workers away while others have all its
beds, and a bed while somebody is raised for it. A farm there that declares six homes and has no bed raises nobody.

#### Places to work at, and one job at several buildings

A room's tile can say where in it people work, one cell for one person:

```json
{"name": "armory", "room": "armory", "rows": ["......", ".R..R.", ".R..R.", ".B..C.", ".RRRR.", "......"],
 "stations": [{"kind": "drill", "x": 2, "z": 4}, {"kind": "drill", "x": 2, "z": 3}, {"kind": "post", "x": 3, "z": 2}]}
```

`kind` is any name of the pack's; `x` and `z` count from the tile's low corner, so `x` is
the letter in a row and `z` 0 its last row. They turn with the tile. They can be moved, or
added to a new room, without touching a rule. `checkMason` refuses one on a side cell, on
an object, on another, or in the middle, and a tile where somebody at every place would
leave no way in to each of them. They change nothing about what is laid out for a seed.

A unit says which kinds its job is done at, first choice first: `"station": ["drill",
"post"]`. Each building that offers the job needs one of them in a room it always has. A
kind nobody names is just there, for something else to use.

- Whoever sets out for a job gets a place there of their own, walks to that cell, and pays
  for the job and learns it there. The private table `station` says who has which. Two
  never have the same one.
- Those who keep a place (`places` or `waits` on the unit, and healers) go back to it whenever
  they have nothing else to do. It stays theirs, and counts, while they are on their rounds,
  called to a foe or at a meal. Workers and soldiers give theirs up once they know the job.
- A place with no way to it, or with somebody on it, is left alone for a while, and they
  take another. With none left they have the job all the same, by the door, and take
  the next one that is free. While the building is being mended they keep off it.
- **Saved towns** get the places in buildings that stand already, one building a turn:
  as laid out today where that is the same building, and otherwise beside the middle of
  its rooms, wherever there is a way past. No block changes and nobody loses a job. A
  pack that moves its places later has them moved the same way.

A building can offer a job that is trained at another, so many from each:
`"hall": {"structure": "hall", "homes": 4, "jobs": {"ember-guard": 1, "ember-militia": 2}}`.
Its price, needs and seconds are the unit's own. `places` still counts for the building
in the unit's `at`, and the town may have as many as all of them offer together.

A job that takes something to ride (`rides`, below) has both: a place to work at in the
building, and a mount or an engine with a stall of its own there, never on one of those
places. Nobody sets out for it before one stands ready (`readyFor`, townsfolk.ts), and it is
looked for again on arrival, before they pay. Such a job is offered only by the building that makes
what is ridden. Off duty its people stand at their places, and theirs in its stall.

`towns-stations.test.cjs` lives through it, and `mason.test.cjs` walks to every place past
somebody at each of the others.

#### Stone, ore, gems and metal

With `folk`, a pack can also say what else lies round every town, what is made of it, and what
ground costs. Each part is optional.

```json
"deposits": [
  {"object": 731, "resource": "ore", "count": 6, "each": 200},
  {"object": 733, "resource": "food", "count": 4, "each": 40, "again": 120}
],
"land": {"road": {"gold": 1}, "plot": {"gold": 2}},
"buildings": {
  "smelter": {"structure": "smithy", "makes": {"from": {"ore": 20, "wood": 5}, "to": {"metal": 10}, "seconds": 15}}
}
```

- `deposits` lie in patches just outside the walls, each kind in its own, on the two sides without a
  gate. `object` is a flat solid object of one cell, and holds `stone`, `ore`, `gems` or `food`. A worker
  walks there, breaks off a `bite` at a time and carries it to the stores, one kind to a load. With `again`
  a deposit grows back so many seconds after the last of it went, as a bush does; without, `each` is all
  there ever is, and the empty deposit stays lying there. A town that builds with stone also repairs
  with it for as long as it lives, so give that plenty or let it grow back.
- `makes` turns one thing into another. A batch is paid for from the stores as it goes in and comes back
  to them `seconds` later, and one is begun only while the town wants for what it makes. Nobody has to stand
  there, as with a forge. In a ruined building the batch waits and comes out once it is repaired.
- `land` is the price of ground: `road` for each cell of a road, `plot` for each tile a building or a piece
  of the wall stands on. A town pays it once, whole, before it begins the work, and only with the
  next resident's food and the next worker's pay still put by. What stands on the first day is free.
- Any price may then name these: blocks of stone, soldiers and guards for metal, studies for gems.
  The pack is refused if a price names something a town could never come by.

Workers fetch whatever the town is shortest of for what it is building, training and learning. Whoever
has some of what there is none of in store lays no block before that is home, with as much more of it as they can dig
and carry: whoever is to be hired for it waits. Any other part of a load they keep in hand while there is something
to build. New kinds
of deposit go at the end of the list, so those before them stay where they are. A pack in use can turn any
of this on: what a town has begun is never charged for ground, and somebody standing where a
deposit appears walks out of it. What is left in a deposit is kept in `growth`, and a batch in `training`.

#### Gathering by hand

Whoever is nobody's worker, a player or an NPC, gathers from the same trees, mines and deposits by the same
`work` as a town's workers (`townsfolk.ts`): the same time to a stroke, one `bite` at
a time, a tree felled and kept as a stump, a deposit left empty or growing back. What is there is counted once,
so two at one deposit, whoever they are, take no more than it had. What comes off goes into their backpack as
stacks (Items above) and into no town's stores. Only what fits comes off: with no room, nothing does.
A resource that no item stands for can't be gathered by hand.

`gatherIntent({sequence, ax, az})` is one stroke the way they face, on the action sequence; it takes both feet
on the ground, no steed and no reaction under way. What it is for is one rule, `aim.ts` on the server and
`StaticVoidAim.cs` line by line for the client's hint. In turn:

- **In reach:** 1.6 along each side from the middle of a tree or a deposit, 2.6 from a mine's, so 1.5 by 1.5 is
  near enough. That is as near as a worker works from. (Workers get there by their own routes and are asked
  no more than they were.)
- **On their level:** the ground under it no more than a body's height above or below their feet.
- **Nothing between:** no solid block, tile or ground in the way at an arm's height, 1.36 above the feet.
- **In front:** within 60 degrees of the way they face, or right underfoot. Without a way they face, nothing.
- **Which one:** the one most ahead, then the nearest, then the lower `x`, then the lower `z`.

One that is picked but has nothing left isn't passed over for another; the stroke does nothing. `aim.test.cjs` has the
rule's edges and 4000 made-up places. `gather.test.cjs` has a player and a worker at one deposit to its last
unit, a full backpack, a felled tree, growing back, a server that starts again half way, and strokes from all
round, on the diagonal and between two trees, each worked out from the chunks the player was sent and then
held against what really lost units. `tools/world/AimCheck.cs` runs the client's copy over both tests' cases.

#### Trading with a town

Beside one of a town's shopkeepers or fences a player turns to them with `tradeWith({sequence, trader})` (`''` turns
away) and sees in `trade_lines` what there is to do: a row for each lot, with its price now, how many there are and `why` when
it can't be done. `tradeIntent({sequence, what, side, n, gold})` takes one up: any whole number of units, for the gold they were
shown. `stalls.ts` works it out again from the rows as they are; at a worse price nothing happens, at a better one they have
that. Both sides change in the same reducer (`townsfolk.ts` `deal`): should the second fail it throws, for the database to
take back the first. The tests see it throw; that a running database takes it back has not been tried.

- The shop in the hall sells the resources the town can spare, over what it keeps for itself, and buys nothing. Any shop
  sells the gear on its own shelf over what its building keeps, and its `wares` that are there. A staple it is out of has
  its row too, with why: `being made`, `waits for metal` (all the town has none of to spare), or `none`.
- A fence buys resources, straight into the town's stores, so has none to sell. Gear they buy and sell again (`trade.ts`),
  until a town's fences have 80 pieces: then they buy no more of it, and still sell.
- What the town deals in and is out of has a row that says `none`. What the game's towns don't deal in has no row.
- They stand still while somebody deals with them, unless they are in the way or have to run.

`market.ts` is the price of resources. An item's `hundred` says what a
hundred units are worth in gold to a town that has just what it needs; without it nobody trades in it. What a unit is worth goes from
twice what it is worth when the town has none, through once at what it needs, to half from twice that on; the town pays
three quarters and asks five, over the very units that change hands, so a sale comes to the same however it is
split and buying back never pays. `trading.test.cjs` has it in real towns: into the right town's stores and used there, round
trips over what the town needs, everything that is refused, gear over the counter and from the fence at the hall to the one at an outpost, a deal that breaks
halfway, and a server that starts again half way.

`towns-gather.test.cjs` starts both towns on both coast worlds with one resident and none of any of it, and
sees them dig, smelt, and only then train guards and soldiers and learn what takes gems, with
every tick accounting for all seven resources. `towns-gather-upgrade.test.cjs` turns it on in saved towns.
`towns-load.test.cjs` has somebody bring home the little a town was out of, with plenty left to build.

#### Outposts: choosing a place

`outposts.ts` says where a town would put an outpost: a small hall of its own, out where the walks are
long. It only picks the place; what a town does with it is the next section.

```ts
nextOutpost({plot: 12, margin: 4, far: 130, apart: 80, walk: 260, most: 3, saves: 60, gains: 40},
  seed, 'ember', posts, wants, land, press)
```

- `far` is how far from a hall or outpost of its own that stands, at most, so one can lead on to the
  next. `apart` is how far from anybody's, at least, those in ruins and those only planned among them:
  add `planned(faction, site)` to `posts` and the next to choose keeps clear of it.
- `saves` is how much shorter a walk there and back must get to be worth one, to something the town is
  short of (`wants`). How badly it is needed weighs in. Walks are measured on foot round
  whatever is in the way, so what is close by but can't be reached counts for nothing. Failing
  that, with rivals to `press`, it may be a foothold at least `gains` nearer to one.
- `most` is how many a town may have. It gets no other while one is unbuilt or in ruins.
- It needs level, free ground of `plot` and `margin`, and a way on foot of at most `walk`. No road.

All are cells, and these numbers are a first guess. `land` must count everything that stands as not
free and not open, towers and other landmarks too. The same seed, map and needs always give the same
site, in whatever order they come. `outposts.test.cjs` also tries it on real coasts, against `nav.ts`.

#### Outposts: building and holding one

A pack turns them on with `towns.outposts`, which takes `folk`, and names a building that is in no
`order` and `takes` loads. Without it nothing of a town changes.

```ts
buildings: {outpost: {structure: 'outpost', takes: ['gold', 'wood', 'ore']}},
outposts: {plot: 12, margin: 2, far: 110, apart: 70, walk: 200, most: 2, saves: 40, gains: 40,
  building: 'outpost', footing: 700, deep: 2, after: 2, again: 60, jobs: {'ember-worker': 1, 'ember-militia': 1}}
```

- **When.** One at a time, up to `most` (1..63 per town), after each `after` works of its plan that are done, with nothing of its own
  half built, and when it can pay for the ground (`land.plot`) and still have what its people live on.
  A town looks for a place once for the same reasons, and no sooner than `again` seconds after the last
  time. The land is read a few chunks a turn, and one town begins something in a turn.
- **How.** `country.ts` fits the building to the ground: its door to the way in, level inside and out, on
  `footing` blocks where the ground falls away, at most `deep` of them. It needs no road. Workers walk there
  and lay it a block at a time at the usual price, footing first, so every block has what holds it up
  (`support.ts`). Nothing joins it to the town but the open ground between: that is how people walk there and carry home.
- **What it is for.** Loads go to the nearest of the town's stores that takes them, hall or outpost, into the one
  ledger. Only from inside: with its door built shut or the building in ruins, on to the next.
- **Who.** `jobs` are filled from the townsfolk like any other, at the usual fee, once it stands and the town has the
  `hands` it cannot do without. They come before the next job in the town. With `homes` of its own the building has
  beds for them, so the town keeps as many people at home as before. Workers there gather what is near it and mend
  it. Militia and guards stand by its door and see off whoever comes at it. A raid may go for an outpost in place of the town, turn about.
- **Kept for it.** Its places open only once it stands. From the day it is begun, a town that has enough ready for a raid
  (`raid.size`) takes on no more who go on raids while its people without a job, and those it can still raise, are only as many as the
  places of `jobs` that are open there or will be. Those are counted up to the last fence or custodian in `jobs`, as they are filled in that
  order; an outpost whose `jobs` have neither keeps nobody. Workers, militia, guards and all others are taken on as ever.
  What stands ready to ride with nobody to ride it (`rides`) takes one of those kept, as it is paid for already.
  It counts anew each turn: called off, in ruins or with its places filled, an outpost keeps nobody. Nobody is raised for it without a bed or food, and nobody loses a job for it. `towns-held.test.cjs` checks it.
- **Where it is kept.** In the tables `outpost` and `posted`, both new and private; its blocks are works of the
  town like the others, numbered from 1000. A saved town keeps its plan and all it has, and begins them when due.
- **Its ground.** A cell with a block of an outpost or a road is a column from its lowest planned block up, standing
  or not. Client and server find that the same way (`TownBlocks.Raised`, `TownHere.raised`).

##### Growing round one

With `outposts.grows` an outpost that stands is one more middle of the same town, and not only a place to put things down:

```js
grows: {order: ['farm', 'house', 'barracks'], most: 4, near: 40, gap: 2, after: 12, each: 2, hall: 2}
```

The hall itself is another such middle, once the town's own plan is done, with `hall` buildings at most outside its gates; without `hall`
none. The two have the same roads, by the same code: `rootAt` (`country.ts`) says where they start, at an outpost's door or before each
of the town's gates, and nothing after that asks which it was.

- **What goes up.** The next of `order` whose `needs` stand and that there is room for, at the outpost with fewest round it, `most`
  to each. The first once the town has done `after` works of its plan, and one for every `each` more until that is done.
- **Homes for the jobs.** `homes: {building: 'house', percent: 150, before: ['mill']}` in `grows` has a town lay out houses until it has beds for that
  many percent of its jobs, rounded up, one house at a time. Off without it, and a saved town that gets it keeps all it has and builds what is missing.
  - The jobs are those with a number of places that somebody can come to (`bedsNeeded`), at buildings that stand. A job without `places` has no end, so it can't count.
  - The beds are those the town has laid out for its own people, up already or not. A house that is broken is mended and counts meanwhile. One somebody bought has no bed for
    the town, so another goes up.
  - Nobody is raised for it. People come for the jobs there are, each to a real bed, so the beds over that stay free (and can be bought, `towns.sales`).
  - They go up once the town's own plan is done, or there is no more ground for it, before anything else of `order`, round the hall first and then at the
    outposts. They go over `most` and `hall` but count for them.
  - Where there is room for one at no root, neither at the hall nor at any outpost that stands, none goes up and the town goes on with what is left of its plan
    and with `order`. After `again` seconds (`outposts.again`), or as long as the looking took if that was longer, once it can pay for one and isn't halfway looking for a place for something else, it looks for a home again; a new outpost is tried at once.
  - `before`, on natural land alone, names buildings of the town's plan that wait for these homes. Whatever comes earlier in the plan goes up first as it did, and the homes take
    the place of the houses the plan names later. `building` must be only a home, with beds in its rooms where beds have places. `towns-houses.test.cjs` checks it.
- **Where.** At the end of a path, off a road that leads from that outpost or hall, by the way that costs least (`streets.ts`, below).
  Its middle is within `near` of the outpost's, which is never more than half of `apart`. `gap` cells round it stay clear of whatever else was built.
- **In what order.** The way to it first, piece by piece, then the building. As with all a town builds out there, one work at a time.
- **Whose it is.** The town's: the same stock pays for the ground, the road and every block; `homes`, `needs`, jobs, fields and smelters count as they do at
  home, and its people repair and defend it as part of that outpost.
- **Where it is kept.** In the table `lot`, new and private, shaped as `outpost` is; its works are numbered from `hallAt(64)` on. A room
  saved before a pack said `grows` keeps all it has and goes on from its outposts as they stand.

##### Roads and paths

A road is no more than a row of buildings with nothing on them. Each piece is a row of `lot` and a work like any other: a plan of blocks,
paid for and laid one at a time, knocked down and mended (`streets.ts`). There is nothing else that lays roads out there.

```js
streets: {road: {size: 4, rises: 2}, path: {size: 2, rises: 1, most: 4}, every: 3, fences: [
  {name: 'none', tall: 0, weight: 3}, {name: 'low picket', tall: 1, weight: 1, block: 740}, {name: 'picket', tall: 2, weight: 1, block: 740}]}
```

- **A road** is made of squares as wide as the town's streets, `size` cells, one after another or out of the side of a level one.
  **A path** is one or more narrower squares from the side of a road to a door, at most `most` if given; otherwise the search budget bounds its extent. A per-piece `cost` may prefer narrower access paths over new wide roads. `surface` and `ramp` optionally choose the flat and graded materials. `rises` is how many rows of stairs one may have. With `streets.paint: true`, both kinds need a catalog `shape: "floor"` surface marked `terrainPaint` (positive game-defined material style). Newly laid rows are stored as `p` and paint the walkable native terrain, after their ordinary construction cost; no collision slab or new street ramp is generated. Existing `=`, `+`, `-` plans and legacy physical tile IDs stay as they were. Entrances still build their real paid footing, landing and ramps down to a native threshold. Native marked cells never support structures or have a synthetic walking height. Near terrain meshes receive exact per-cell vertex colour and UV2.x style; distant boxes omit these flat records.
- **Townwide plan fallback.** `outposts.grows.fillPlanAtOutposts` lets native towns meet their own mandatory multiset of buildings at independent outpost roots after hall search reports no room. Outpost distance and capacity still apply; the old ordinary growth order follows outstanding required buildings. The usual resource-saving and tactical site choices are preferred; when neither exists, an explicit room shortage can justify one reachable free outpost.
- **Roots.** Roads start at a hall or an outpost. Each has its own, and they need not meet. Where a road comes to another one, of whichever
  root, at its height, it goes on over it, and from then on they are one.
- **The way first.** `seekStreet` looks for the cheapest way from a root over pieces to where a building fits with its door at the last.
  Everything out there is found so: a place that no road comes to is not taken.
- **Then the fences**, by wave function collapse along each side (`wfc.ts`), the same for the same seed. One is `tall` 0, 1 or 2 blocks of
  `block`, on the cells beside a level piece, and part of its work and price. What must stay open is settled before: wherever another
  piece, a road's end or a door comes to, beside stairs, and every `every`th piece, for what is built later. Nothing goes up later
  where a fence stands, but beside it.
- Without `streets`, both are half stairs at most, a path is half as wide as a road, and there are no fences.
- **In a saved room** a road of the old kind, one cell wide, stays as it was laid, is mended as ever, and new ones may start anywhere along it.

##### On ground that isn't level

Without more, an outpost stands only where the ground is level at its door, and roads go only where it is nearly level.
`towns.grades` has all that a town builds out there fit the land instead, which is never changed:

```js
grades: {footing: 700, stair: 703, deep: 3, steps: 4}
```

- **A floor** lies at the lowest whole height that no ground under its plot reaches over, edges and corners included. What is open
  beneath it is filled with `footing`, from the ground up: under each cell from the lowest the ground is anywhere in it, edges and corners
  too (`lowest`, over the triangles it is drawn with), so nothing hangs over a falling edge. A place that would need more than `deep` under any cell is no place for it.
- **Its way in** goes down from the whole width of the door by `stair` ramps, at most `steps` cells of them, to its road.
- **A piece of road or path** is level, or goes up or down by rows of `stair` across it, on the same `footing` as a floor, and meets the next at its
  height. It bends round what is too steep for that.
- **All of it** is blocks like any other: in the plan of the building or road, laid from the ground up, paid for, knocked down and
  mended. The ground for a road is paid by the cell, however much is under it. `paint` gives each town its own footing and stairs.
- **From open ground** onto such a cell somebody steps at the height the ground has in its middle, however far down its footing
  goes (`treadOf`, and `TownBlocks.Raised` in the client).
- **In a saved room** whatever was begun stays where it was laid, and what is begun from then on is built this way.

##### A town on land left as it is

A town within its walls is on ground levelled for it. `natural` names seeds on which nothing is:

```js
natural: {seeds: [77]}
```

- **No square, no plan.** The hall is a building out there like any other. It stands as near the middle of what would be the
  town's square as it needs little footing and has room for a road before its door (`hallFor`, `country.ts`).
- **All of `order`** comes along the roads from the hall's door, by the code that grows an outpost and in the same rows of `lot`.
  Its `start` stands on the first day, roads too, and what doesn't fit anywhere is passed over.
- **Room for the biggest.** With `first`, such as `natural: {seeds: [77], first: ['temple', 'arcane']}`, ground for one of each of those is found before
  anything else is laid out, in that order and a little a turn (`roomFor`, `country.ts`). They still come when `order` has them and are paid for then. Until that
  no other building or fence goes there, though a road may. Without it the smaller ones, which come sooner, can leave no plot large enough. What isn't on
  the list gets what is left, so name all that a town can't do without, the biggest first. It says where things go from then on and moves nothing, so a
  room in use can have it any time.
- **It leaves a way on.** Neither a building nor the way to it may shut the last road in, as long as there is anywhere for one to go (`leads`, `streets.ts`).
- **Its wall** follows the land, with `ring.land` (`wallFor`, `country.ts`): `{runs: ['rampart', 'stub'], gates: 3, deep: 8}`.
  - `runs`: what it is made of there. Each is a building of its own, closed at both ends, with its door to the inside, all as deep and of one tileset.
  - `gates`: how many roads go out through it from the hall, 1 to 4, each over another side. There are fewer only where the land has no way.
  - `deep`: how much footing there may be under one cell of it. Every piece has its floor over the highest ground under it and is footed to the lowest.
  - It goes round the edge of the square the hall was looked for in, laid out whole on the first day, and is kept in rows of `lot` like the rest. Nothing
    else is ever planned on that line, and the pieces go up at each `ring` in `order`, those nearest to a gate first, every block paid for.
  - Where no piece can stand (the sea, a cliff) there is a gap. Workers and soldiers go out by the roads. `ring.watch` stands on the pieces with a way up.
  - Without `ring.land` such a town is open on all sides, and one saved without a wall never gets one. So a game gives it before it lists a seed.
    One saved with a wall keeps it, whatever `ring.land` says later, or if it is gone: its gates, floors and doors come from the rows of `lot`, and what
    isn't up yet still goes up. Only a piece whose own structure has another size by then, or is gone, isn't begun any more.
- **Only new rooms, and only where the pack says so.** Any seed may be in `natural`, high or low, old or new, and no number means it by itself.
  What it says goes for a room when somebody hosts it anew or switches it to that seed. The room then has a row of its own (`room_natural`),
  written with its seed and never after. So a room in use has the ground it had whatever the list says later: levelled without that row, also
  if its very seed is listed now, and natural with it, also if its seed is listed no more. Leave `grades` and `outposts` in for those.
- **Rooms from before `room_seed`** find theirs by the old list, so the pack has to give `formerSeeds` along with `natural`. Only one with a
  landscape profile on all its seeds needs none, as every such room is older than profiles.

`grades.ts` has the rules, pure. `grades.test.cjs` tries them on made-up land,
`streets.test.cjs` does so with roads, paths and fences. `uneven.test.cjs` grows outposts and halls on hilly worlds, held to one set of rules
(`fixtures/roots.cjs`): what is under every cell, that every door is walked to and through, and that both are planned by the same code. `towns-uneven.test.cjs`
plays rooms in which towns pay for it all, use it and mend it, and a saved one. `towns-natural.test.cjs` plays whole towns on land left as it is,
`towns-natural-wall.test.cjs` those with a wall, `towns-natural-room.test.cjs` those that keep room for their biggest buildings, and
`towns-natural-steps.test.cjs` one in which militia and fighters go further.

`country.test.cjs` does the same as `uneven.test.cjs` on worlds as they come. `towns-grown.test.cjs` plays two
rooms in which they grow, knocks a building and its road down and goes on from a saved one. `towns-outposts.test.cjs`
plays two rooms: the same load from the same spot with and without the outpost, a door built shut, ruins, a raid, a
saved room, and every tick's books. All the numbers above are a first guess.

### Steep ground

`"terrain": {…, "steep": 1.2}` says how much the ground may rise over one cell
before nobody can stand on it: 1 is 45 degrees, 1.2 about 50 (0.5 to 8). It is
one rule for players and NPCs, in the same ticks they already walk by
(`walk.ts` `Slopes`, `downhill`, `bars`):

* **Nobody goes up it.** Where either of two cells is too steep, a walker's
  middle only crosses to ground as low or lower.
  That holds walking, sprinting, jumping, for a push from a hit and for the
  cardinal step, so there is no hopping up a cliff.
* **Whoever is on it slides down**, at walking speed and with no key held. Keys
  steer at half strength; there is no jumping or climbing until they are off. An
  NPC slides before it does anything else on its turn. A cell with nothing lower
  beside it holds them: the foot of a bank, walked along like the level ground
  it is as high as (so a bank against a levelled doorway doesn't shut it), or the
  bottom of a hollow. Only a hollow with no way on but up lets them climb out.
* **No route goes over it** (`nav.ts` `Ground.slopes`), but for the way down
  from it and along a foot, and nobody is placed on it: joins, waves and what a town sends out
  take the nearest ground that is level enough.
* **What was levelled is level**: ground under a `flatten`, a tower, a town's
  blocks or a stump is never steep.

A cell is too steep when either of the two triangles its square is drawn as is
(`survey.ts` `tooSteep`): its own corner's height, those one cell east and north
and the far one, from the chunk's `heights`, split from the first to the far one
as `StreamedWorld` draws and measures it. Payloads carry the number as `steep`
right after `seed`, and the client works out the same cells from it
(`StreamedWorld.Slope`) and predicts the slide with the same arithmetic
(`StaticVoidWalk`, checked tick for tick by `tools/world/WalkParity.cs`).
Without `steep` the payloads and the walking are what they were. Publishing it over
rooms in use makes their chunks again on the same ground; whoever stands on a slope
then slides off it, and whoever comes back to one is put beside it.

Choose the number on the game's own worlds: a low one can cut a valley off, or
leave a hollow that everything slides back into. Measure that every place
people must get to is reached, and left again.

`NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/slope.test.cjs [CASES_OUT]`

### Coast to summit: sea, mountains and distant land

A pack can give its seeds a landscape: open sea, beaches, plains with woods,
foothills with valleys, rock and snowy peaks, and a view that reaches far past
the detailed chunks.

```json
"terrain": {"amplitude": 6, "scale": 24, "profile": {
  "name": "coast-to-summit", "version": 1,
  "seeds": [11, 12], "view": {"default": 512, "max": 768}}}
```

* **Old worlds stay as they are.** Without `profile`, or on a seed that its
  `seeds` leaves out (no `seeds` means every seed), the world and its chunk
  payloads are byte for byte what they were. To put coast seeds at the front of
  the list of a game that is already running, also give `formerSeeds`, so rooms
  in use stay on the ground they have. `version` names the landscape's
  rules: a change that would move the ground of a published world gets a new
  number, and the old one keeps working.
* **The land** (`land.ts`) is a function of the seed alone. Islands stand on a
  loose lattice with open water between every two, so there is one sea and no
  water is ever cut off inland. Players start on a coastal plain 105 cells from
  the shore; over 520 seeds the sea was within 170 cells of the start and snow
  within 340. Peaks top out around 100 to 140.
* **Biomes** come with the height: deep, shallows, beach, grass, forest, hills,
  rock, snow. Chunk payloads of these worlds add `sea` (its height) and `land`
  (a biome digit per corner). A walker can wade to 0.9 below the sea; deeper
  cells are solid like any other, on the server and in the client's copy.
* **Structures** stand on dry ground only. A rule's `biomes` says where
  (`"biomes": ["grass", "forest"]`), and a landmark on its ring moves on to
  buildable ground. `flatten` works as before.

**For code that puts things on the ground** (towns, resources, NPCs):
`survey.ts` exports `landAt(seed, x, z)` for the height, biome and sea at a
cell before any structure levels it, and `buildable(seed, x, z, radius)` for
dry ground level enough for a footprint. On an old world every place is
`grass`, the sea is minus infinity and `buildable` is always true, so callers need no
second path. Don't read `world.pack.terrain`; it says nothing about these.

**Distant land** (`horizon.ts`) is the same ground sampled coarsely: squares of
32×32 quads with corners 4, 8 or 16 cells apart, finest near the player. Every
corner is a chunk vertex at the chunk's height. It is only drawn. It has no
collision, nothing lives on it and it loads no chunk: a player still
has 3×3 chunks.

* `setViewDistance({cells})` sets this player's distance: 0 is off, else whole
  steps of 128 from 256 up to the pack's `view.max` (768 at most). The view
  `view_distance` tells them `{seed, cells, most, tiles}` and `distant_land`
  holds their squares, `{key, payload}`. The server makes two squares a tick on
  one clock per room, only while someone lacks one, and shares them between
  players. Players take turns, and the next tick starts after whoever had the
  last square (`far_next`), so nobody waits for another's whole view. A new
  view shows when all of it is there.
* The view's middle follows a player loosely, 32 cells at a time, and squares
  reach 48 past the distance, so the whole of it is always there.
* **Buildings** come with the square they stand on (`silhouette.ts`, `built` in
  its payload): towers, houses, ruins and camps that level their ground, as
  plain boxes in the catalog's colours, up to 800 a square, coarser in the
  farthest ones. They are made from the seed on the server, from the same plan
  as the chunks, without loading or simulating one. Loose scenery (trees,
  shrubs) isn't among them. The client leaves out those over a loaded chunk.
* **Towns** are drawn as they stand now, half built or breached: the view
  `distant_works` holds a row a work, `{key, payload}`, boxes again, in more
  detail within 192 cells. `drawWorks` keeps them on the camps' clock, two works
  a tick, a work that keeps changing every 5 s, only while somebody has a
  distant view. It reads the towns' tables and writes only its own (`far_work`).
  `DistantWorks.cs` hides a work while the player has it block by block.
* In Unity, `StaticVoidSessionMenu.Distant(land, sea, built)` sets the materials
  (the package has plain ones, used without a call; the one for buildings
  fades into the land material's `_Fog`) and
  `StreamedWorld.BiomeColors` the palette. `FarMesh.cs` says how squares of
  different detail meet: each bends into the next coarser shape with distance,
  in the shader (`StaticVoidLand.cginc`), before the server swaps it. Include
  that file in your own ground shader for the bend and the haze.
* Playtest events: `world.biomeReached {biome, height, seed, room}` and
  `world.viewDrawn {cells, tiles, seed}`.

**Budget**, for one player at the largest distance. The first four are held by
`coast.test.cjs`; the last two need a build. Buildings come on top: one more
draw call for a square that has any and for each work of a town, and 20 vertices
and 10 triangles a box.

| | Allowed | Seen |
| --- | --- | --- |
| Squares (a draw call each) | 60 | 56 at most |
| Vertices | 66,000 | 60,984 |
| Triangles | 123,000 | 114,688 |
| Chunks per player | 9 | 9 |
| Frame time, 95% under | 17.2 ms (60 Hz) | measure on the build |
| Added by distance, at 95% | 2 ms | measure on the build |

A whole view is about 340 to 380 kB of JSON once, then only new squares as the
player moves. Buildings add about 20 bytes a box.

**To measure a build**: open the world, stand still where the far land fills
the view, press O for the readout, then P. It turns distant land off, times 300
frames, turns it on, times 300 more, and says whether both frame budgets hold.
The same result goes to the browser's log as `[view distance]` with the build,
the page's path, seed, place, size of the page and graphics device. `-` and `=`
change the distance. Close other tabs first, and keep the tab in front.

`node network/world/coast.test.cjs` checks old worlds, seeds, the single sea,
seams, structures, squares against chunks, the budget, and a walk from the
water to the snow on the real reducers with a second player joining, and that
four players far apart share the making of squares evenly.
`tools/world/FarMeshCheck.cs` draws its squares as the client does and checks
that no edge cracks, that nothing jumps when the view moves, and that the hole
under the chunks fits. `node network/world/silhouette.test.cjs` holds distant
towers and towns against the chunks and blocks they show, and
`tools/world/FarBuiltCheck.cs` draws them. `node network/test-land-bridge.mjs
OVERLAY` and `test-towns-bridge.mjs` run the emitted browser adapter. `check.sh`
runs all but those two.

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
walkIntent({sequence,mx,mz}) or stepIntent({sequence,mx,mz,act}) ticks (or the cardinal moveIntent({dx,dy})); dispose the returned observer on exit/disconnect. The SDK
transfers row changes; the adapter sends a complete bounded window locally to
Unity. Clear before changing sessions. No endpoint selection, auth, transport,
save lifecycle or input binding is supplied by this sample.

## One nested structure

A rendered child may sit on its rendered parent's cell. The server streams one
tile per cell and the parent keeps it; Unity rejects a chunk with two.
`NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/overlap.test.cjs` checks this
with a small world pack of its own.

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

Retiring a former seeded structure without moving nearby terrain is supported by a placement with `groundOnly`: `raw` preserves a raw-height flattened footprint, `cell` preserves a whole-cell floor footprint, and `reserve` maintains only its place in seeded spacing. These rows never have objects, WFC buildings, towers or NPC spawn points; their children must also be ground-only. Existing chunk payloads are regenerated on the next survey reconciliation when the retirement rules change, and far-land keys already include the world pack.
