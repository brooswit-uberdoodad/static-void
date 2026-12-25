// The world server: streamed terrain and structures, the players exploring it,
// an optional creature per room driven by the game's rules.ts, the NPCs the
// world pack's spawn lists place in structures (spawns.ts), and its rival
// camps, which send out waves of them (camps.ts), and its towns, which live by
// themselves (townsfolk.ts). Players and NPCs are both
// characters (character.ts): one way to walk, swing, shoot and be hit, whether
// a person or an AI says what to do. Landed hits may flinch, stagger or knock
// down their target (impact.ts).
import {schema, table, t, ScheduleAt, SenderError, type ReducerCtx, type ViewCtx} from 'spacetimedb/server';
import {callings, conjured as conjurable, size, maxPlayers, windowFor, reconcile, joinBudget, crossingBudget, blocked, tilesOf, solid, solidCells, waterOf, towersOf, surfaceOf, heightAt, gradeAt, hasSlopes, reach, rooms, PLAYTEST, playtestDatabases, seeds, seedFor, formerSeedFor, numberOf, isNatural, seedAs, spawnsIn, camps, campSites, viewFor, farTile, farLook, workBoxes, towns, townsOf, landChunk, currentPayload, ridables, usables} from './survey';
import {farTiles, farKey, farReach, centreOf, viewCells, takeTurns} from './horizon';
import {OUT} from './country';
import {townsfolk, overlayOf, strokes, type Lost} from './townsfolk';
import {asideFor, awayOf, fenceOf, giveBack, homeFor, loadBy, piecesOf, shelve} from './holdings';
import {DEAL, offers, takeUp} from './stalls';
import {SECTION, unpackBlocks} from './masonry';
import {angerFor, atWar, saddled} from './towns';
import {type RidableKind, FIRST_OWED, MOUNT_REACH, exposed, refusal, roam, shared, SHY} from './ridables';
import {faded, owed, shifted, type Weight} from './repute';
import {resident, type SpawnRow, type Stance} from './spawns';
import {type Character, type Body, type Intent, type Side, type Feud, relation, mayStrike, mayShoot, mayMend, mayRave, maySupport, canWalk, spot} from './character';
import {type WaveUnit, type Gear, rivals, nextWave, stepToward, stepRound, reachOf, wayTo, openNear, type Reach} from './camps';
import {move, run, farthest, paced, heading as headingOf, JUMP, laden, underWays, sprintUnder, wallrunUnder, featherUnder, halted, handy, BRISK_PACE, DUCK, PACE, SPRINT_START, TURN_RATE, bars, downhill, ran as onTheRun, cellOf, quantize, validInput, validAct, SPRINT, refill, held, reseat, unheld, rideOf, riding as rideAs, SKIDS, RUN, floors, fitsAt, headroom, straight, clinging, SPENT, heightOf, BODY, LIP, RADIUS, STEP_DOWN, INPUT_SCALE, STEP, SPEED, SPRINT_MAX, TICK_MICROS, TICK_SECONDS, BUDGET_MICROS, WALLRUN_DAMPER, WALLJUMP, GRAVITY, FALL_SPEED, featherTicks, wallrunTicks, type Columns, type Slopes, type Sprint, type Walker, type Walljump, type Wallrun, type Ways} from './walk';
import {skillsOf, UNSKILLED, type Skills} from './skills';
import {CLEAR, type Other, Crowd, among, apart, landedOn, landing, open, other} from './bodies';
import {gauge, type Course, type Leaper, type Reach as Leaps} from './leaps';
import {steer, type Ground as Footing} from './nav';
import {handling, moved, type Defs, type Held, type SwingTiming, type Fists, checkDefs, checkFists, planMove, freePack, isKept, packSlot, FINDS, hands, canGrip, kitCount, reachCells, kitSlot, validLayout, makeRoom, upgrade, priced} from './items';
import {lines, naming} from './trade';
import {checkStacks, exchange, merges, roomFor as roomInPack, stackDefs, type Carried, type Change} from './stacks';
import {type Price, type Resource} from './ledger';
import {isPrivate, keepPack} from './items';
import {lyingLooks, microsOf, checkUsables, withUsables, chargingOf} from './usables';
import {uses, fogsIn, fogged, type Answer, type Snare} from './uses';
import {DAZED, FARSIGHTED, SWEEPING} from './effects';
import {type Breaks, type Shot, type Target, type Vec, at as shotAt, checkBreaks, checkShot, aimOf, scattered, fly, flightTime, burstPoint, inBurst, seesTarget, settle, lob, space, terrain, eyeOf, feetOf as rowFeet, MUZZLE} from './arrow';
import {type Odds, type HitFacts, type Cause, type Durations, type BashMove, type BashKind, type Fall, type State,
  checkOdds, checkDurations, checkBash, checkFall, fallDamage, ratio, roll, forceOf, cellsOf, harmOf, apply, atLeast, active, DOWN, putsDown, bashKind, inFront, wayOff} from './impact';
import {knockback, type Push} from './knockback';
import {placing} from './places';
import {conjuring as conjuringOf, stands, workOf, masonryOf} from './conjured';
import {likenesses, isLikeness} from './likeness';
import {called as calledBy, callingOf, isCalled} from './called';
import {type SweepRules, type SweepTarget, type Side as CutSide, checkSweep, swingSide, arcOf, crescentRange, crescentWall, crescentSpeed, crescentLeg, CRESCENT} from './sweep';
import {type Launch, type Leg, type Window, type Contact, type Resolution, type Stop, advance, expired, seconds, micros} from './projectile';
import * as gameRules from './rules';
import type {Cell, Ground} from './rules';

// A game's rules.ts may leave out these hooks; they read as undefined.
type OptionalHooks = {
  // 'world' moves the room to the next seed in the world pack.
  encounterRequest?: (choice:number) => 'recover' | 'next' | 'world' | undefined;
  nextEntity?: (origin:Cell, requester:Cell, occupied:Cell[], ground:Ground) => (Cell & {health:number}) | undefined;
  // Items (items.ts). A game without an items export has no items at all.
  items?: Defs;
  equipmentSlots?: readonly string[];
  backpackSize?: number;
  // Items lying on the ground when a room is hosted or moves to a new world.
  roomItems?: (origin:Cell, ground:Ground) => {item:string, x:number, z:number, amount?:number}[];
  // Ranged weapons (arrow.ts): the shot this player's equipment releases, or
  // undefined if what they hold doesn't shoot. shootIntent flies it.
  projectile?: (player:Cell & {equipment:string}) => Shot | undefined;
  // The kinds of shot that break a town's blocks where they land (arrow.ts
  // Breaks), by the kind projectile gives them. Any other stops there and
  // leaves them as they were.
  breaks?: Record<string, Breaks>;
  // Weapons only from item kits. With kitsOnly true, a player fights and
  // shoots only with a drawn kit weapon: the loadout's equipment never attacks
  // or shoots, loadout and equipment choices do nothing, and the equipment
  // string the room sees is always '', also for a player resuming with an
  // older choice. So whatever a player can fight with is a drawn kit, which
  // keeps the hands busy for mantling, or their fists. Leave it out to keep loadouts.
  kitsOnly?: boolean;
  // Bare hands (items.ts Fists): what whoever has nothing in them swings, a
  // player with an empty or holstered kit or an NPC without a weapon, by the name
  // sweepHit sees and with numbers of its own. The two take turns, as a pair of
  // weapons does. They are never in anybody's hands: hands stay free for
  // ledges, and hands on a wall, a ladder or the reins don't punch. They leave
  // a town's walls and trees alone. Without it bare hands do nothing.
  fists?: Fists;
  // Hit reactions (impact.ts): the chance a landed hit flinches, staggers or
  // knocks down its target, from how much of its current health the hit took.
  // The attack's Impact is added to what they come to, a tier a point, so odds
  // that go by it too count it twice. Without this only Impact does anything.
  reactionOdds?: (hit:HitFacts) => Odds | undefined;
  // How long each reaction lasts, in microseconds.
  reactionMicros?: Partial<Durations>;
  // The Bash control's shield bash and kick (impact.ts defaultBash).
  bash?: Partial<Record<BashKind, BashMove>>;
  // Coming down hard (impact.ts Fall), for every character alike. Landing on the
  // ground or a floor costs health by how fast the feet were going down, so
  // whatever slows a fall makes it hurt less. Landing on somebody's head always
  // knocks them down, and it is they who take what the fall would have cost.
  // Without it neither does anything.
  fall?: Fall;
  // The front-arc melee sweep (sweep.ts): reach, baseline arc, degrees per
  // point of Cleave, widest arc and recovery (defaultSweep).
  sweep?: Partial<SweepRules>;
  // The damage a swing does to one target it meets, or undefined when the
  // target doesn't count (a friendly NPC, another player without PvP): the
  // blade passes it by without stopping. 0 counts as a hit that does no
  // damage. Without this hook swingIntent does nothing and primaryAction
  // (actionIntent) is the game's swing. Asked the same way whoever swings, a
  // player or an NPC, but only about targets their factions let them strike
  // (character.ts mayStrike): never an ally, and for an NPC only a foe. A kick
  // (the Bash control) asks too, with the equipment 'kick'.
  sweepHit?: (attacker:Cell & {equipment:string}, target:SweepVictim, ground:Ground) => number | undefined;
  // Melee blocking: a player holding a blocking item raised (setBlocking)
  // takes a melee strike on it, with no damage and no reaction, when the
  // strike comes from within this many degrees either side of where the
  // shield faces. Melee strikes are another player's swing and the creature's
  // counter; arrows and bashes are never blocked. Any reaction (flinch,
  // stagger, knockdown) lowers a raised shield, and it can't be raised again
  // until the reaction ends. Without it (or 0) a raised shield blocks nothing
  // and only turns Bash into a shield bash.
  meleeBlockArc?: number;
  // The creature's tell: how long its counterattack winds up, in
  // microseconds, from the hit that arms it to the strike. The wind-up is
  // replicated (attacks_in_my_room) before the strike lands, the creature
  // holds still meanwhile, and the strike lands at the end of it, on the
  // server's clock, whether it hits, is blocked or meets nobody (the target
  // stepped away). A reaction cancels it. Without it (or 0) the counter lands
  // on the creature's next turn with no wind-up.
  counterWindupMicros?: bigint;
  // How long the creature's counter strike itself sweeps, and how long it
  // recovers after, in microseconds, for every client's rig (melee_timings).
  // Presentation only: when the counter lands is counterWindupMicros. Without
  // them (or 0) the rig's clip plays as authored.
  counterActiveMicros?: bigint;
  counterRecoveryMicros?: bigint;
  // How good every player is at moving and kicking (skills.ts), 0 each unless it says so.
  // An NPC's are in the world pack (skills, camps.ts and towns.ts).
  skills?: Partial<Skills>;
  // Sprinting (walk.ts SPRINT): a sprint builds up speed and loses some in a
  // turn, by the character's skills (walk.ts paced), and recoveryMicros is how
  // long it recovers for after its last sprinting tick. turnRate tunes what a
  // turn costs (walk.ts turnLoss, default TURN_RATE, 15): the higher, the
  // gentler. With a speed, in cells
  // per second (over the walking 4, at most SPRINT_MAX), everyone sprints at
  // just that instead, whatever their skills. While a character sprints or
  // recovers it can't swing, shoot, bash, kick, work or raise a shield: what is
  // asked for then is refused, not kept for later. Starting to sprint drops an
  // attack still winding up and lowers a raised shield. Without it nobody
  // sprints: a sprint input walks.
  sprint?: {speed?:number, recoveryMicros:bigint, turnRate?:number};
  // Wallrunning (walk.ts Wallrun), for whoever has the skill: damper is the
  // part of its falling speed a tick beside a wall takes off (0 to 1: 0 leaves
  // the fall alone, 1 stops it; default WALLRUN_DAMPER). playerSeconds is every
  // player's skills.wallrun, as games had it before there were other skills.
  // walljump: jump pressed on a wallrun leaps off the wall, for a second of that
  // time: up from a run, straight out from a slide (walk.ts Walljump), players
  // and NPCs alike. Its numbers: those two speeds in cells per second (up 0 to
  // 20, out over 0 to SPRINT_MAX), how many seconds a leap out goes on (.1 to 1),
  // and for how many after its last touch of the wall a press still counts (0 to .5). Those
  // left out are WALLJUMP's. Without it a press does nothing there.
  wallrun?: {playerSeconds?:number, damper?:number, walljump?:Partial<Walljump>};
};
// Who a swing meets: the room's creature, an NPC, or another player. foe: the
// two are at odds by faction or grudge, so a game without PvP can still let
// an NPC hurt the player it is after.
export type SweepVictim = {kind:'creature' | 'npc' | 'player', name:string, stance:string, health:number, x:number, z:number, foe:boolean};
const rules: typeof gameRules & OptionalHooks = gameRules;
const itemsOn = !!rules.items;
// The shots that break walls (breaks), checked once.
const breaking = checkBreaks(rules.breaks);
// Melee blocking (meleeBlockArc). Between 0 and 180; 0 when the game leaves it out.
const blockArc = typeof rules.meleeBlockArc === 'number' && Number.isFinite(rules.meleeBlockArc) && rules.meleeBlockArc > 0
  ? Math.min(180, rules.meleeBlockArc) : 0;
const armour:readonly string[] = rules.equipmentSlots ?? [];
const backpack = rules.backpackSize ?? 24;
// What is used from a quick slot, and artifacts that act by themselves while worn (usables.ts): items like any other.
const catalog = checkUsables(usables ?? [], armour, !!conjurable, callings.map(c => c.kind));
if (catalog.size && !itemsOn) throw Error('Usables need the game\'s items');
const defs:Defs = withUsables(rules.items ?? {}, catalog);
if (itemsOn) checkDefs(defs, armour, backpack);
checkStacks(defs);
// Whether anybody can carry off what towns are made of here (gather).
const stacksOn = Object.keys(stackDefs(defs)).length > 0;
const rawOf = (def:string) => defs[def]?.resource as Resource|undefined;
const durations = checkDurations(rules.reactionMicros);
const bashMoves = checkBash(rules.bash);
const fists = rules.fists && checkFists(rules.fists, defs);
const sweepRules = checkSweep(rules.sweep);
const fallRules = rules.fall && checkFall(rules.fall, -FALL_SPEED);
const counterWindup = rules.counterWindupMicros ?? 0n;
if (typeof counterWindup !== 'bigint' || counterWindup < 0n || counterWindup > 5_000_000n)
  throw Error('counterWindupMicros must be 0 to 5 s');
const counterActive = rules.counterActiveMicros ?? 0n, counterRecovery = rules.counterRecoveryMicros ?? 0n;
if (typeof counterActive !== 'bigint' || counterActive < 0n || counterActive > 1_000_000n)
  throw Error('counterActiveMicros must be 0 to 1 s');
if (typeof counterRecovery !== 'bigint' || counterRecovery < 0n || counterRecovery > 10_000_000n)
  throw Error('counterRecoveryMicros must be 0 to 10 s');
const {speed: sprintSpeed, recoveryMicros: sprintRecovery, turnRate = TURN_RATE} = rules.sprint ?? {recoveryMicros:0n};
if (sprintSpeed !== undefined && !(typeof sprintSpeed === 'number' && sprintSpeed > SPEED && sprintSpeed <= SPRINT_MAX))
  throw Error('sprint.speed must be over '+SPEED+' and at most '+SPRINT_MAX+' cells per second');
if (typeof sprintRecovery !== 'bigint' || sprintRecovery < 0n || sprintRecovery > 5_000_000n)
  throw Error('sprint.recoveryMicros must be 0 to 5 s');
if (!(typeof turnRate === 'number' && turnRate >= 1 && turnRate <= 100_000)) throw Error('sprint.turnRate must be 1 to 100000');
// Whether sprints build up here, and how somebody with some skills sprints.
const builds = !!rules.sprint && sprintSpeed === undefined;
// How it goes with somebody up: the ridable's own pace, whatever their skills.
const gaitOf = (pace:number):Sprint => ({step:STEP * pace});
const sprintOf = (skills:Skills):Sprint => builds ? {step:0, skills, turnRate} : {step:(sprintSpeed ?? 0) * TICK_SECONDS};
const {playerSeconds, damper: wallrunDamper = WALLRUN_DAMPER} = rules.wallrun ?? {};
const playerSkills = skillsOf('a player', rules.skills, playerSeconds);
if (!(typeof wallrunDamper === 'number' && wallrunDamper >= 0 && wallrunDamper <= 1))
  throw Error('wallrun.damper must be 0 to 1');
const walljump:Walljump | undefined = (hook => {
  if (!hook) return undefined;
  const {up, out, push, grace} = {...WALLJUMP, ...hook};
  for (const [name, n, least, most] of [['up', up, 0, GRAVITY], ['out', out, 1, SPRINT_MAX], ['push', push, .1, 1], ['grace', grace, 0, .5]] as const)
    if (!(typeof n === 'number' && n >= least && n <= most)) throw Error('wallrun.walljump.'+name+' must be '+least+' to '+most);
  return {up, out, push:wallrunTicks(push), grace:wallrunTicks(grace)};
})(rules.wallrun?.walljump);
// Each NPC's skills, by the name clients draw it under: one name, one body.
const npcSkills = new Map<string, Skills>();
for (const u of [...camps.flatMap(c => c.wave), ...callings, ...(towns?.towns ?? []).flatMap(t => [...t.units, ...t.called ?? []])]) {
  const own = skillsOf(u.creature, u.skills, u.wallrun), same = npcSkills.get(u.creature) ?? own;
  if ((Object.keys(own) as (keyof Skills)[]).some(name => own[name] !== same[name])) throw Error(u.creature+' must have the same skills, wallrun and all, wherever it is');
  npcSkills.set(u.creature, own);
}
// Telegraphed melee: a press winds up and the strike follows by itself, when
// the game's sweep, any of its weapons or its fists have a wind-up timing.
const telegraphed = sweepRules.windupMicros > 0n || !!fists || Object.values(defs).some(d => !!d.swing);
// A swing's timing: the drawn weapon's own (items.ts ItemDef.swing), else the
// game's sweep timing.
const timingOf = (own:SwingTiming | undefined):SwingTiming => own ??
  {windupMicros:sweepRules.windupMicros, activeMicros:sweepRules.activeMicros, recoveryMicros:sweepRules.cooldownMicros};
// A swing's blade crosses at chest height: this share of the body over the feet.
const CHEST = 0.55;

const explorer = table({name:'explorer', public:false}, {
  identity:t.identity().primaryKey(), connection:t.connectionId(), roomId:t.string(),
  x:t.i32(), z:t.i32(), nextStep:t.u64(),
  // Empty only for unsequenced explorers. Never change modes in place.
  joinId:t.string(), processed:t.u32(),
  // Server clock for the game's attack recovery. Never subscribed.
  readyAt:t.u64(),
  // When a knockdown ends: no walking or steps before it. Never subscribed.
  downUntil:t.u64().name('down_until').default(0n)
});
const row = () => ({key:t.string().primaryKey(),roomId:t.string(),payload:t.string()});
const chunk = table({name:'chunk',public:false},row());
// What other players in the room may see: position and game state, never the
// connection, sequence keys or server clock kept on explorer. explorer's x,z
// is the source; every move writes both rows in the same transaction.
const playerRow = () => ({
  identity:t.identity().primaryKey(), roomId:t.string(), x:t.i32(), z:t.i32(),
  health:t.u32(), loadout:t.u32(), equipment:t.string(), actionSeq:t.u32().name('action_seq'),
  manualEquipment:t.bool().name('manual_equipment')
});
const player = table({name:'player', public:false}, playerRow());
// Where a disconnected player stood, and their game state, for ten minutes.
// Never subscribed. A resume restores it; a new host clears the room's rows.
// feet is the height they stood at (motion y) on the room's seed feetSeed;
// feetSeed -1 (a row from before towers) means none was kept.
const lastTile = table({name:'last_tile', public:false}, {
  ...playerRow(), until:t.u64(), readyAt:t.u64(),
  feet:t.f64().default(0), feetSeed:t.i64().name('feet_seed').default(-1n)
});
// One creature per room for now. A revision names one observed state.
const entityRow = () => ({
  roomId:t.string().primaryKey(), x:t.i32(), z:t.i32(), health:t.u32(), revision:t.u32()
});
const entity = table({name:'entity', public:false}, entityRow());
// Its body, as npc_body is an NPC's: feet and motion between cell centres. A
// table of its own, because entity is published as it is. It counts only on the
// cell the entity row has (creatureCharacter), so a room saved before it, or a
// creature put somewhere by that row alone, stands on its cell's centre. Never subscribed.
const entityBody = table({name:'entity_body', public:false}, {
  roomId:t.string().primaryKey(), x:t.f64(), z:t.f64(), y:t.f64(), vy:t.f64(), crouch:t.bool(), grip:t.u8()
});
const entityClock = table({name:'entity_clock', public:false}, {
  scheduledId:t.u64().primaryKey().autoInc(), scheduledAt:t.scheduleAt(), roomId:t.string().unique()
});
// First eligible hit in server reducer order wins the next turn. Not client writable.
const reaction = table({name:'reaction', public:false}, {
  roomId:t.string().primaryKey(), target:t.identity(), armedAt:t.u64()
});
// How many switches past the pack's first seed a room is. No row means none.
const room = table({name:'room', public:false}, {
  roomId:t.string().primaryKey(), seedIndex:t.u32().name('seed_index')
});
// The seed itself, so a new list in the pack changes no room in use: only a new
// host or a switch reads the list. A room from before this table gets its row,
// from the former list, the first time anything asks (seedOf). A table of its
// own because a new column on room would be a breaking publish.
const roomSeed = table({name:'room_seed', public:false}, {roomId:t.string().primaryKey(), seed:t.u32()});
// The rooms begun on a seed whose land is left as it is under the towns (towns.ts
// natural). It is written with the seed and never after, so what the pack lists
// changes no room in use: one without a row stays on the levelled ground it has.
const roomNatural = table({name:'room_natural', public:false}, {roomId:t.string().primaryKey()});
// Where each player really stands, between cell centres (walk.ts). explorer
// and player keep the cell this position is in, so everything that works in
// cells (chunks, rules, resume, goals) is unchanged. sequence is the last walk
// input applied; jump counts moves that weren't walking (join, resume,
// recover, a new world), so a client snaps instead of gliding. y is the
// height of the player's feet when standing on a tower's cubes, 0 on open
// terrain (walk.ts); added last with a default so the table migrates.
// vy, crouch and grip (stepIntent) are the walker's vertical speed, 0
// standing, whether it is crouched and what its hands do (0 nothing, 1 to 4
// mantling, 5 a spent mantle: walk.ts); on open terrain a jumping y is the
// height above the ground.
const motionRow = () => ({
  identity:t.identity().primaryKey(), roomId:t.string(), x:t.f64(), z:t.f64(),
  sequence:t.u32(), jump:t.u32(), y:t.f64().default(0),
  vy:t.f64().default(0), crouch:t.bool().default(false), grip:t.u8().default(0)
});
const motion = table({name:'motion', public:false}, motionRow());
// The walk time budget (walk.ts). Never subscribed.
const pace = table({name:'pace', public:false}, {
  identity:t.identity().primaryKey(), allowance:t.u64(), at:t.u64()
});
// Items (items.ts): one row per item instance, never copied. owner is the
// holder's identity in hex, 'npc:KEY' for an NPC's (the npc row's key), empty
// on the ground. slot is '' on the ground, 'pack:N', an armour slot or a
// weapon kit's hand. scope is what the views
// filter on: the room for ground and worn items, 'pack:HEX' for a backpack,
// 'away:HEX' for worn items of a player who isn't connected.
const itemFields = () => ({
  roomId:t.string(), def:t.string(), owner:t.string(), slot:t.string(), scope:t.string(), x:t.f64(), z:t.f64()
});
const item = table({name:'item', public:false}, {id:t.u64().primaryKey().autoInc(), ...itemFields()});
// Which items were made for an NPC (camps.ts gear) and no player has had yet:
// they go when it leaves the room alive, and a room keeps only so many of them
// on the ground, the latest (maxSpoils). at is when it was last laid down, 0
// while an NPC has it. Never subscribed.
const issued = table({name:'issued', public:false}, {id:t.u64().primaryKey(), roomId:t.string(), at:t.u64()});
// How many units of a resource an item is of, by its id: only for items that are some of a resource, and a
// row goes with its item. Every other item is one piece of gear, and has none.
const stack = table({name:'stack', public:false}, {id:t.u64().primaryKey(), roomId:t.string(), amount:t.u32()});
// Which weapon kit a player has active, whether it is drawn, and each kit's
// grip (bit K set: kit K's versatile weapon is held two-handed). twoHanded and
// handsFree are worked out from these and the items, for the room to see.
// Kept across reconnects; roomId is empty while the player is away (or
// 'away:playtest', awayFrom).
const stanceRow = () => ({
  identity:t.identity().primaryKey(), roomId:t.string(), activeKit:t.u8().name('active_kit'), drawn:t.bool(),
  gripMask:t.u8().name('grip_mask'), twoHanded:t.bool().name('two_handed'), handsFree:t.bool().name('hands_free'),
  // Raising a blocking item (a shield) in a drawn kit (setBlocking). Lowered
  // whenever the kit can no longer block. Added last so the table migrates.
  blocking:t.bool().default(false)
});
const stance = table({name:'stance', public:false}, stanceRow());
// Where each player's raised shield faces, in world axes (unit length), for
// melee blocking (meleeBlockArc). setGuard writes it as the player raises the
// shield and again as they turn; the one-argument setBlocking of older clients
// leaves none, so their shield blocks nothing. Read only by the server, and
// kept out of the stance row so no client's rows change shape.
const guard = table({name:'guard', public:false}, {identity:t.identity().primaryKey(), x:t.f64(), z:t.f64()});
// Shots in flight: arrows (arrow.ts) and melee crescents (sweep.ts), all on
// one lifecycle (projectile.ts, shotKinds below). The row is what clients draw: where the shot
// left, its velocity and gravity, and once it stops, how long it flew
// (stopped, in microseconds; 0 while it flies) and whether it stuck in
// geometry. It doesn't change while it flies, so the room sees an insert when
// a shot is released, an update when it stops and a delete when it's cleared
// away. Clients time a flight from when its row arrives. until is the
// longest it can fly, in microseconds (0: no bound known at launch): a melee
// crescent's reach, or less where a wall stops it, so a client holds it there
// rather than drawing it past its stop while that update is on its way. Added
// last with a default so the table migrates.
const shotFields = () => ({
  roomId:t.string(), owner:t.identity(), kind:t.string(),
  x:t.f64(), y:t.f64(), z:t.f64(), vx:t.f64(), vy:t.f64(), vz:t.f64(), gravity:t.f64(),
  stopped:t.u64(), stuck:t.bool(), hits:t.u32(), until:t.u64().default(0n)
});
const projectile = table({name:'projectile', public:false}, {id:t.u64().primaryKey().autoInc(), ...shotFields()});
// The server's side of each shot: when it left, how far the room's tick has
// flown it, when it is spent, its Pierce and damage, and the targets it has
// hit, space separated. Never subscribed.
const flight = table({name:'flight', public:false}, {
  id:t.u64().primaryKey(), launchedAt:t.u64(), flown:t.u64(), end:t.u64(),
  pierce:t.u32(), damage:t.u32(), struck:t.string(), impact:t.u32().default(0)
});
// The server's side of a melee crescent (sweep.ts), by its projectile row
// (kind 'crescent', released where the swinger stood at chest height, its
// velocity the facing at the crescent's speed, no gravity): the swing row's
// seq it belongs to, the weapon, the arc in degrees, the floor it was
// released on (feet) and the height it travels at (chest), and how far it can
// travel (range: its reach, or less where it meets a wall, walled). Never
// subscribed; clients take the arc from the swinger's swing row.
const crescent = table({name:'crescent', public:false}, {
  id:t.u64().primaryKey(), seq:t.u32(), weapon:t.string(), arc:t.f64(), feet:t.f64(), chest:t.f64(),
  range:t.f64(), walled:t.bool()
});
// One clock per room while it has shots.
const shotClock = table({name:'shot_clock', public:false}, {
  scheduledId:t.u64().primaryKey().autoInc(), scheduledAt:t.scheduleAt(), roomId:t.string().unique()
});
// NPCs from the world pack's spawn lists, owned by the server. Each row belongs
// to the resident chunk that holds its spawn point and leaves with it; spawn is
// the stable key (structure instance and point, spawns.ts), so the same seed
// gives the same rows whichever chunks loaded first. The game names the
// creature; stance is friendly, neutral or hostile.
const npcRow = () => ({
  key:t.string().primaryKey(), roomId:t.string(), spawn:t.string(), chunk:t.string(),
  creature:t.string(), stance:t.string(), structure:t.i32(), x:t.i32(), z:t.i32(),
  health:t.u32(), revision:t.u32()
});
const npc = table({name:'npc', public:false}, npcRow());
// What an NPC that walks and fights has beside its npc row, as a player has
// motion and explorer beside theirs (character.ts): where its body is between
// cell centres (npc keeps the cell it is in), when it may attack and walk
// again, what is in its hand (arm: worked out from its items, or for one
// without any the name the game's rules know), and which way it swung last.
// An NPC without a row here keeps to its post. Never subscribed as it is
// (npc_motion_in_my_room).
const npcBody = table({name:'npc_body', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), x:t.f64(), z:t.f64(), y:t.f64(), vy:t.f64(), crouch:t.bool(), grip:t.u8(),
  readyAt:t.u64(), downUntil:t.u64(), equipment:t.string(), side:t.string()
});
// The faction a character is in, by its key ('npc:KEY' or 'player:HEX'); no
// row means none. Who is at war with whom is the world pack's (camps.ts).
const allegiance = table({name:'allegiance', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), faction:t.string()
});
// A faction that has turned on one character: a player who killed one of its
// members. key is 'ROOM/FACTION/WHO', who their character key. It holds for
// members who come later too, until the room is hosted again or moves to a new
// world, or, for a town that forgives, until its anger is over. Never subscribed.
const grudge = table({name:'grudge', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), faction:t.string(), who:t.string()
});
// How long that lasts where the game's towns forgive (towns.ts), by the same key:
// how many of its people they killed, and when it lets go of the grudge. With
// no grudge any more, when it has forgotten that there was one.
const anger = table({name:'anger', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), faction:t.string(), who:t.string(), times:t.u32(), until:t.u64()
});
// In place of both where the game's towns keep scores (repute.ts): what a town
// makes of one player, by the same key; no row is 0. at: when it was that, or
// when it last climbed a point back toward 0. Players see their own (myReputation).
const reputation = table({name:'reputation', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), faction:t.string(), who:t.string(), score:t.i32(), at:t.u64()
});
// How far down a player has already been given credit for each block of a
// section (masonry.ts SECTION): its least health then, '.' for one they never
// hurt. key is 'SECTION/WHO'. A block mended and struck again is worth nothing more.
const townDent = table({name:'town_dent', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), who:t.string(), state:t.string()
});
// The mind of a camp's NPC (think): its camp and which kind of its wave it is,
// the foe it is after ('' with none), the way it faces (unit length), the cell
// it is walking to, when it looks for its way again, the item on the ground it
// is going for (0 for none) and when it next looks for one. Only decisions:
// what it can do is npc_body and the rules everyone shares.
const campUnit = table({name:'camp_unit', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), camp:t.string(), kind:t.u32(),
  foe:t.string(), fx:t.f64(), fz:t.f64(), wx:t.i32(), wz:t.i32(), thinkAt:t.u64(),
  // Added last so the table migrates.
  loot:t.u64().default(0n), lootAt:t.u64().default(0n)
});
// Each camp's clock in a room: when its next wave is due and how many NPCs it
// has sent, which numbers them. Never subscribed.
const camp = table({name:'camp', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), name:t.string(), nextAt:t.u64(), sent:t.u32()
});
// One clock per room while it has camps and a live player.
const campClock = table({name:'camp_clock', public:false}, {
  scheduledId:t.u64().primaryKey().autoInc(), scheduledAt:t.scheduleAt(), roomId:t.string().unique()
});
// What a shot that mends gives back (arrow.ts mends), by its projectile row.
const balm = table({name:'balm', public:false}, {id:t.u64().primaryKey(), mends:t.u32()});
// What a shot that bursts does where it stops (arrow.ts burst), by its projectile row.
const blast = table({name:'blast', public:false}, {id:t.u64().primaryKey(), radius:t.f64(), damage:t.u32()});
// What a shot leaves where it stops (arrow.ts leaves), by its projectile row:
// first the shot's own, with nextAt 0, then that of what it left, which is a
// shot of its kind that goes nowhere, and nextAt when it next does its damage.
const left = table({name:'left', public:false}, {
  id:t.u64().primaryKey(), kind:t.string(), radius:t.f64(), damage:t.u32(), every:t.u64(), lasts:t.u64(), nextAt:t.u64()
});
// What a shot that mends leaves by whom it mends (arrow.ts wards), by its
// projectile row: first the shot's own, not up yet, then that of the ward it
// left, a shot of its kind that goes nowhere, with what it can still take.
const ward = table({name:'ward', public:false}, {
  id:t.u64().primaryKey(), kind:t.string(), radius:t.f64(), takes:t.u32(), lasts:t.u64(), up:t.bool()
});
// Who goes unseen by their foes (sightIn), and until when: a character by its
// key. The row goes when that is over, or once they strike or shoot.
const veil = table({name:'veil', public:false}, {key:t.string().primaryKey(), roomId:t.string(), until:t.u64()});
// What a shot does to who is seen (arrow.ts veils, reveals), by its projectile
// row: first the shot's own, then, up, that of what lies on the floor for it, a
// shot of its kind that goes nowhere. By one with a radius its side sees
// everybody; one of a veil has none, and only shows where that began.
const omen = table({name:'omen', public:false}, {id:t.u64().primaryKey(), kind:t.string(), radius:t.f64(), lasts:t.u64(), up:t.bool()});
// Whom each shot is from, by its projectile row, so it lands as theirs even
// once they have gone (character.ts Side): their key, faction and whether it
// spares neutrals. An NPC's shot has the database itself as its projectile
// row's owner, which is no player's.
const shotBy = table({name:'shot_by', public:false}, {
  id:t.u64().primaryKey(), who:t.string(), faction:t.string(), sparing:t.bool()
});
// Each player's latest confirmed swing (sweep.ts), for animation, written as
// its crescent leaves: seq counts their swings so a client plays each once;
// side is 'rl' or 'lr' (which hand cuts); arc the swing's width in degrees
// (wider with Cleave), its crescent's width; stop the arc (kept for older
// clients); reason '' while its crescent flies, then why it stopped
// ('pierce': on the last target it could hit, 'wall', 'end'); fx, fz the
// facing it flew along; hits how many targets it met, once it stopped;
// weapon its name.
const swingRow = () => ({
  identity:t.identity().primaryKey(), roomId:t.string(), seq:t.u32(), side:t.string(), arc:t.f64(), stop:t.f64(),
  reason:t.string(), fx:t.f64(), fz:t.f64(), hits:t.u32(), weapon:t.string()
});
const swing = table({name:'swing', public:false}, swingRow());
// Each player's latest melee strike that their raised shield took
// (meleeBlockArc), for the shield's recoil: seq counts their blocks so a
// client plays each once; by is the attacker's identity in hex ('' for the
// room's creature); cause 'swing' or 'counter'; swing the attacker's swing seq
// it took (0 for a counter), so one strike is never counted twice (and a
// client matches it to that swing); fromX, fromZ
// where the strike came from. A blocked strike deals no damage and rolls no
// reaction. Arrows are never blocked.
const blockRow = () => ({
  identity:t.identity().primaryKey(), roomId:t.string(), seq:t.u32(), by:t.string(), cause:t.string(),
  swing:t.u32(), fromX:t.f64(), fromZ:t.f64()
});
const block = table({name:'block', public:false}, blockRow());
// What each character's latest confirmed swing met (sweep.ts), for impact
// effects: one row per target, added as the swing's crescent meets it. id is
// 'BY:PLACE'; by the swinger's identity in hex ('npc:KEY' for an NPC and ''
// for the room's creature, whose swing is its attack row's seq); swing the
// swing row's seq it belongs to; place the order it was met in, from 0;
// target 'creature' (the room's creature), 'npc:KEY' or 'player:HEX'; outcome 'hit' (it took the blow
// and lived), 'kill' (the blow took its last health) or 'blocked' (a raised
// shield, or a ward by them, took it: no damage, no reaction); x, z where it stood and y its
// feet, so an effect lands on the right floor even with no model to anchor
// it. A crescent that solid ground or a wall stopped adds a last row, target ''
// and outcome 'wall', with where it met it (y still the swinger's feet: it
// flies at chest height over them). Each swing replaces the swinger's rows, so
// a miss leaves none.
const strikeRow = () => ({
  id:t.string().primaryKey(), roomId:t.string(), by:t.string(), swing:t.u32(), place:t.u32(),
  target:t.string(), outcome:t.string(), x:t.f64(), z:t.f64(), y:t.f64()
});
const strike = table({name:'strike', public:false}, strikeRow());
// Each character's latest two melee attacks as they are let go, hit or miss,
// for whoever poses hands and feet: which part of it struck, and what came of
// it. id is 'KEY/0' or 'KEY/1' in turn, so that one let go at once after
// another never writes over how that one ended; key, target and who are as an
// attack's; seq counts this character's blows. part: 'main' or 'off' (which
// hand), 'kick', 'shield' (a bash) or 'mount' (its mount's own weapon, not the
// rider's). weapon as in its swing row, or 'kick' or 'shield'. outcome is ''
// while its crescent flies, then what it met first ('hit', 'kill' or 'blocked',
// as in a strike row), else 'wall' or 'miss' when it stops; a kick, a bash and a
// counter have theirs at once. swing is the seq of the swing row (a player's) or
// attack row (anybody else's) it goes with, 0 for a kick or a bash. An attack
// that is refused, or dropped before its strike, writes nothing.
const blowRow = () => ({
  id:t.string().primaryKey(), key:t.string(), roomId:t.string(), target:t.string(), who:t.string(), seq:t.u32(),
  part:t.string(), weapon:t.string(), outcome:t.string(), swing:t.u32()
});
const blow = table({name:'blow', public:false}, blowRow());
// Telegraphed melee: each attacker's latest attack, from its wind-up to its
// strike, so every client shows the same tell before the blow. key is
// 'player:HEX', 'creature:ROOM' or 'npc:KEY'; target 'player', 'creature' or
// 'npc' (the kind of attacker), who the player's identity in hex, the room id
// or the NPC's key. An NPC's shot has a row too, with side 'shot' and phase
// 'strike', since the room has no other sign of who shot. seq counts this
// attacker's attacks, so a client plays each once. phase: 'windup' (the
// creature's counter winding up), 'release' (a character's press: winding up,
// and the strike lands by itself once the wind-up has run), 'strike' (it
// landed: the swing row and strikes say what it met) or 'cancel'
// (interrupted, nothing lands). delay is how long after this write the
// wind-up begins (an attack pressed during a cut or its recovery waits for
// it), in microseconds; windup the wind-up's length (the weapon's own).
// weapon, side and arc are what the swing will be, as the swing row has
// them; melee_timings has its cut and recovery. The rest is the server's:
// when the wind-up began and the strike is due, the aim and strafe it swings
// with (taken at the press), and one buffered next press (queued 1) with its
// aim. Never subscribed
// (view attacks_in_my_room leaves them out).
const attackFields = () => ({
  key:t.string().primaryKey(), roomId:t.string(), target:t.string(), who:t.string(), seq:t.u32(),
  phase:t.string(), delay:t.u64(), windup:t.u64(), weapon:t.string(), side:t.string(), arc:t.f64()
});
const attack = table({name:'attack', public:false}, {...attackFields(),
  startsAt:t.u64(), strikeAt:t.u64(), ax:t.i32(), az:t.i32(), strafe:t.i32(),
  queued:t.u8(), qax:t.i32(), qaz:t.i32(), qstrafe:t.i32()});
// One clock per room while an attack's strike is due.
const attackClock = table({name:'attack_clock', public:false}, {
  scheduledId:t.u64().primaryKey().autoInc(), scheduledAt:t.scheduleAt(), roomId:t.string().unique()
});
// Gear changes: each character's latest one, so every client plays its sound
// once. key, target and who are as an attack's; seq counts this character's.
// kind: 'draw' (what is in hand was brought out), 'stow' (put away), 'swap'
// (one for another), 'equip' or 'unequip' (an item put on or taken off, a
// weapon in a kit among them) or 'move'. item is the one it is about, other
// what it takes the place of, if anything; takes how long its hands are busy
// with it, in microseconds. The rest is the server's: until is when they are
// free (0 once they are), and hidden marks an item only its owner may see.
// Never subscribed (view gear_in_my_room leaves those out).
const gearFields = () => ({
  key:t.string().primaryKey(), roomId:t.string(), target:t.string(), who:t.string(), seq:t.u32(),
  kind:t.string(), item:t.string(), other:t.string(), takes:t.u64()
});
const gear = table({name:'gear', public:false}, {...gearFields(), until:t.u64(), hidden:t.bool()});
// One clock per room while somebody's hands are busy.
const gearClock = table({name:'gear_clock', public:false}, {
  scheduledId:t.u64().primaryKey().autoInc(), scheduledAt:t.scheduleAt(), roomId:t.string().unique()
});
// Hit reactions (impact.ts): each target's latest flinch, stagger or
// knockdown. key is 'creature:ROOM', 'player:HEX' or 'npc:KEY'; who is the
// room id, the player's identity in hex or the NPC's key, by the attacker's
// identity in hex ('npc:KEY' for an NPC, empty for the creature). seq counts
// the reactions this target has had, so a client plays each once; duration is
// how long it lasts and fromX, fromZ where the hit came from. until is the server's clock for when it ends: never
// subscribed (view hit_states_in_my_room leaves it out).
const hitFields = () => ({
  key:t.string().primaryKey(), roomId:t.string(), target:t.string(), who:t.string(), by:t.string(),
  state:t.string(), cause:t.string(), seq:t.u32(), duration:t.u64(), fromX:t.f64(), fromZ:t.f64()
});
const hitState = table({name:'hit_state', public:false}, {...hitFields(), until:t.u64()});
// How hard it was, where the state alone doesn't say: a knockdown harder than the
// first tier (impact.ts). until is the reaction's own, so one left from an earlier
// reaction counts for nothing.
const hitForce = table({name:'hit_force', public:false}, {key:t.string().primaryKey(), roomId:t.string(), until:t.u64(), force:t.u32()});
// When each player's bound connection last showed it was alive (join or
// heartbeat). Never subscribed. Tells a closed tab whose disconnect never
// arrived from a live one. No row reads as not alive.
const presence = table({name:'presence', public:false}, {
  identity:t.identity().primaryKey(), connection:t.connectionId(), seenAt:t.u64().name('seen_at')
});
// Distant land (horizon.ts): how far each player sees past their chunks, and the
// coarse tiles that show it. Drawn only: nothing here is walked on. A player
// keeps the view they have (cells around x, z) until every tile of the next one
// is made, so land never blinks out; asked is their own setting, -1 the pack's.
const vista = table({name:'vista', public:false}, {
  identity:t.identity().primaryKey(), roomId:t.string(), seed:t.i64(), asked:t.i32(),
  x:t.i32(), z:t.i32(), cells:t.i32(), nextX:t.i32().name('next_x'), nextZ:t.i32().name('next_z'),
  nextCells:t.i32().name('next_cells')
});
const farLand = table({name:'far_land', public:false}, {key:t.string().primaryKey(), roomId:t.string(), payload:t.string()});
// One clock per room while tiles are missing.
const farClock = table({name:'far_clock', public:false}, {
  scheduledId:t.u64().primaryKey().autoInc(), scheduledAt:t.scheduleAt(), roomId:t.string().unique()
});
// Who had the last tile made in each room, so the next tick starts after them.
const farNext = table({name:'far_next', public:false}, {roomId:t.string().primaryKey(), after:t.string()});
// What stands of each work of a town, as players far from it see it
// (drawWorks): around x, z, in more boxes (near) and in fewer (far), '' while
// nothing of it does; which state of the work that shows (stamp), what it was
// drawn from (look), and when.
const farWork = table({name:'far_work', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), x:t.i32(), z:t.i32(), near:t.string(), far:t.string(),
  stamp:t.u64(), look:t.string(), at:t.u64()
});
// Towns (townsfolk.ts). A town: what it has in stock, and put by for soldiers
// (war_), what its mine still holds, how much of its plan has been opened
// (next), how many people it has had, its raids, when it is looked at next, and
// the data and seed it was founded on (plan). None of these tables is ever
// subscribed; the views below show what is near.
const town = table({name:'town', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), index:t.u32(), name:t.string(), gold:t.u32(), wood:t.u32(),
  warGold:t.u32().name('war_gold'), warWood:t.u32().name('war_wood'), ore:t.u32(), next:t.u32(), born:t.u32(), raids:t.u32(),
  raidAt:t.u64().name('raid_at'), raidUntil:t.u64().name('raid_until'), nextAt:t.u64().name('next_at'), plan:t.string()
});
// One thing a town builds: a road, a building or a piece of its ring. missing
// and hurt count its blocks that aren't there and that are damaged; stamp
// changes with every block; finished once all of it has stood.
const townWork = table({name:'town_work', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), town:t.string(), index:t.u32(), name:t.string(), total:t.u32(),
  missing:t.u32(), hurt:t.u32(), stamp:t.u64(), finished:t.bool()
});
// A work's blueprint, written once: its blocks in building order (masonry.ts
// packBlocks), the blows each takes, a digit a block as town_blocks has them,
// and the places in it people go to.
const townPlan = table({name:'town_plan', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), blocks:t.string(), full:t.string(), spots:t.string()
});
// Where a work is, written once with its blueprint: the cells it covers, for
// the views that show a player what is near. Apart from town_work, which
// changes with every block, so those views don't read whole blueprints again.
const townSite = table({name:'town_site', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), town:t.string(), name:t.string(), index:t.u32(),
  minX:t.i32().name('min_x'), minZ:t.i32().name('min_z'), maxX:t.i32().name('max_x'), maxZ:t.i32().name('max_z'), sections:t.u32()
});
// What of it stands: a digit for each block, a section to a row (masonry.ts).
const townBlocks = table({name:'town_blocks', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), work:t.string(), section:t.u32(), state:t.string()
});
// Fractions of a hit against a block whose structure above hardens it. New
// private table so published HP rows and clients retain their exact format.
// No row is zero; the key is work/block, cleared when it is mended or gone.
const townScuff = table({name:'town_scuff', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), work:t.string(), units:t.u32()
});
// What is still to fall in a town: more came loose at once than one turn takes
// away (townsfolk.ts collapse). Its blocks, work#block,... and the key of who
// broke what held them up, a line for each of those; no row once all is down.
const townFall = table({name:'town_fall', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), blocks:t.string()
});
// Who is coming down with a floor that went from under them, and the key of who
// broke it, '' for nobody: what the fall does is that one's doing. The row goes when
// they are on their feet again (topple, comeDown).
const toppled = table({name:'toppled', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), who:t.string()
});
// Trees somebody has cut into: the wood left, and once there is none the
// height of the ground its stump stands on.
const felling = table({name:'felling', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), x:t.i32(), z:t.i32(), left:t.u32(), base:t.f64()
});
// Who is being trained, by the building it happens in: the unit's creature,
// which stays theirs when the game's list of units changes. And whatever else of
// a town's has a time it is up: townsfolk.ts has the kinds, by how unit begins.
const training = table({name:'training', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), town:t.string(), unit:t.string(), until:t.u64()
});
// The mind of one of a town's people: what they are doing (job) and to what
// (at), the load they carry, whom they are after and the way they face, how
// far along their way they are and since when, when they are looked at next,
// what they have tried in vain, whether they are out on a raid, and whether
// what they hold is put away to climb.
const folk = table({name:'folk', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), town:t.string(), unit:t.string(), job:t.string(), at:t.string(),
  gold:t.u32(), wood:t.u32(), foe:t.string(), fx:t.f64(), fz:t.f64(), leg:t.u32(), legAt:t.u64().name('leg_at'),
  nextAt:t.u64().name('next_at'), tries:t.u32(), shun:t.string(), raid:t.bool(), climbing:t.bool()
});
// Only towns with townsfolk of their own (towns.ts folk) have rows in these four.
// What such a town has of everything but gold and wood, which are on its own
// row, and how much of it is put by for those in arms.
const townStock = table({name:'town_stock', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), town:t.string(), resource:t.string(), amount:t.u32(), war:t.u32()
});
// What grows somewhere, by the key of the work it grows in, once somebody has
// taken of it: what is left, and with nothing left when it is back.
const growth = table({name:'growth', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), left:t.u32(), at:t.u64()
});
// What one of a town's people carries that is neither gold nor wood.
const burden = table({name:'burden', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), resource:t.string(), amount:t.u32()
});
// Who has spoken for a job: the building that offers it (work), what they will
// be, and until when they learn it; 0 while they are on their way there, and it
// isn't paid for yet.
const hiring = table({name:'hiring', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), town:t.string(), work:t.string(), unit:t.string(), until:t.u64()
});
// What a town has outside its walls (country.ts): the middle of each, its plot,
// how high its floor is, the open cell in front of its door, and the way there
// from the town, where its road is laid. n: which it is, and so the numbers of its works. A row is
// there from when it is laid out, and stays with the town, in ruins too.
const outpost = table({name:'outpost', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), town:t.string(), n:t.u32(), x:t.i32(), z:t.i32(), base:t.i32(),
  minX:t.i32().name('min_x'), minZ:t.i32().name('min_z'), maxX:t.i32().name('max_x'), maxZ:t.i32().name('max_z'),
  doorX:t.i32().name('door_x'), doorZ:t.i32().name('door_z'), way:t.string()
});
// A building of the town's round one of those (country.ts), kept the same way.
// post: the n of the outpost it is at; name: which building.
const lot = table({name:'lot', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), town:t.string(), n:t.u32(), x:t.i32(), z:t.i32(), base:t.i32(),
  minX:t.i32().name('min_x'), minZ:t.i32().name('min_z'), maxX:t.i32().name('max_x'), maxZ:t.i32().name('max_z'),
  doorX:t.i32().name('door_x'), doorZ:t.i32().name('door_z'), way:t.string(), post:t.u32(), name:t.string()
});
// Who has their job at an outpost, by its hall, or holds it from a building round it, by that (work). Everybody else has theirs in the town.
const posted = table({name:'posted', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), town:t.string(), work:t.string()
});
// The place somebody has at the building their job is at (mason.ts Anchor), from when they set out to learn it: which of
// those of its kind there. One without a kind is no place in particular, for whoever found none left. It says who has a
// job there, wherever they are just now, and is there as long as they have it and the building is the town's.
// What a town is making (goods.ts Recipe), a row for each place in a building where something is being made, by that place's key.
// who: the one at it or on the way to it, '' for nobody. paid: whether what it takes has been taken. Until then it goes with whoever
// was to do it; after that it stays, with the milliseconds still to do in `left`, for anybody. until: when it is done, 0 while nobody is at it.
// Before it is paid for `left` says no more than whether it was begun on a turn for a shop (townsfolk.ts onTurn): 1 for that, 0 for anything else.
const craft = table({name:'craft', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), town:t.string(), work:t.string(), recipe:t.string(), who:t.string(),
  paid:t.bool(), left:t.u32(), until:t.u64()
});
// A building that has just taken somebody further (steps.ts `cooldown`): when it takes the next, by the building's key.
const facility = table({name:'facility', public:false}, {key:t.string().primaryKey(), roomId:t.string(), town:t.string(), ready:t.u64()});
// The kinds of building somebody has gone further at, with commas between them, by character key. No row: none yet.
const career = table({name:'career', public:false}, {key:t.string().primaryKey(), roomId:t.string(), town:t.string(), been:t.string()});
// The bed somebody of a town has, by character key: the building it is in (work) and which of the beds there, counted from 0. It
// is theirs whatever job they have or go to, and no two have the same. One that is gone or out of reach stays theirs in here until
// another is free (townsfolk.ts house). No row: they have none, and wait for one.
const home = table({name:'home', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), town:t.string(), work:t.string(), n:t.u32()
});
// Who bought a building of a town to live in, by the building's key: a character's key, a player's or somebody's of a town. The town
// has no beds in it from then on, and what is in it is theirs (residence.ts). No row: nobody has, and it is the town's to house
// people in. It goes with the town, and with an owner who is gone for good; a player who has left the room is not.
const homeOwner = table({name:'home_owner', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), town:t.string(), owner:t.string()
});
// What the ground under a home of a town came to when it was paid for, in hundredths of gold, by the building's key: what whoever buys
// it pays for that (townsfolk.ts askedFor). It goes with the town. No row: it was there on the first day, or is from before this was kept.
const homeGround = table({name:'home_ground', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), town:t.string(), worth:t.f64()
});
// What went into something a town is making and isn't done with, by the key of its row in craft or training: at which building (work), of what is
// put by for those in arms (war) or not, and how much of each resource (cost, JSON). It comes back if a later build of the game makes no such
// thing there (townsfolk.ts repaid), and goes once it is done or whoever was learning the job dies. No row: nothing was paid, or it was before this
// was kept, and then nobody says what it was.
const paidFor = table({name:'paid_for', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), town:t.string(), work:t.string(), war:t.bool(), cost:t.string()
});
// What a town has of one resource in one building other than its hall, by the building's key and the resource, and how much of it
// is put by for those in arms. What is in its hall is what the town's own row and town_stock say, so a world from before buildings
// had any of their own has it all there. A town has all of these together, and that is counted (stores.ts), never kept: there is
// no other number. No row: there is none of it there.
const workStock = table({name:'work_stock', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), town:t.string(), work:t.string(), resource:t.string(), amount:t.u32(), war:t.u32()
});
// What a town needs of a resource for all it is about, whatever it has, and how much of its own purse is spoken for: a row for
// each it deals in, brought up to date as the town takes its turn.
const townNeed = table({name:'town_need', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), town:t.string(), resource:t.string(), need:t.u32(), keep:t.u32()
});
// How much of either is only for gear beyond what somebody waits for, by the same key, where shops may be seen to before that
// (`folk.shops`). No row: nothing of it.
const townSpare = table({name:'town_spare', public:false}, {key:t.string().primaryKey(), roomId:t.string(), town:t.string(), over:t.u32()});
// Whom a character is dealing with (stalls.ts), by its key: a shopkeeper or a fence by theirs, from when it turns to them until it
// turns away. It is shown what there is to deal in meanwhile, and nothing is put by for it.
const dealing = table({name:'dealing', public:false}, {key:t.string().primaryKey(), roomId:t.string(), trader:t.string()});
const station = table({name:'station', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), town:t.string(), work:t.string(), unit:t.string(), kind:t.string(), n:t.u32()
});
// Whom an escort looks after (escorts.ts), from when it takes them on, in its town, until they are dead or have another
// job. One who is out and has none takes on nobody else before it is home again.
const minding = table({name:'minding', public:false}, {key:t.string().primaryKey(), roomId:t.string(), who:t.string()});
// Which of a town's people a player was near when they were last looked at: a tenth
// of a second ago, then, and not the second it is between two looks at anybody else.
const watched = table({name:'watched', public:false}, {key:t.string().primaryKey(), roomId:t.string()});
// The way they are on (nav.ts legs).
const route = table({name:'route', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), legs:t.string()
});
// Who sprinted or wallran lately, by character key, and until when they can't act for it
// (rules.ts sprint). Each sprinting tick moves the time on, so it runs out by
// itself however the sprint ends: let go, stopped, crouched, climbing, or a
// connection that went quiet. A row outlives its player leaving, so coming
// straight back is no way out of it; one whose time is up means nothing.
const sprint = table({name:'sprint', public:false}, {key:t.string().primaryKey(), roomId:t.string(), until:t.u64()});
// The wallrun ticks a character has used, by character key, while that is any:
// standing on stable ground deletes the row (walk.ts), and so does being put
// somewhere or leaving the room. The seconds it may have are not kept: they are
// the game's and the pack's to say (Character.skills).
const wallrun = table({name:'wallrun', public:false}, {key:t.string().primaryKey(), roomId:t.string(), used:t.u32()});
// The ticks it has feathered for (walk.ts featherTicks), kept the same way.
const feather = table({name:'feather', public:false}, {key:t.string().primaryKey(), roomId:t.string(), used:t.u32()});
// Where a character is with leaping off a wall (walk.ts Walker.kick), kept the
// same way: while it is just off a wallrun, or in the air on such a leap.
const walljumps = table({name:'walljump', public:false}, {key:t.string().primaryKey(), roomId:t.string(), kick:t.u32()});
// What a character does on a wall, which, and its leaps off walls (walk.ts
// Walker.ride), kept the same way: from the first tick of either until it stands
// on stable ground again. A table of its own, so that a world from before it
// takes this server as it is.
const wallride = table({name:'wallride', public:false}, {key:t.string().primaryKey(), roomId:t.string(), ride:t.u32()});
// How fast a character sprints and where to (walk.ts paced), from its last
// sprinting tick, at, until one that is none. Kept the same way too.
const rush = table({name:'rush', public:false}, {key:t.string().primaryKey(), roomId:t.string(), pace:t.u32(), way:t.i32(), at:t.u64()});
// How fast a character's last tick took it and where to (walk.ts moved), while
// it is on the move on its feet: what a slide along the ground sets off with.
// Kept the same way, and apart from rush, which older worlds have as it is.
const momentum = table({name:'momentum', public:false}, {key:t.string().primaryKey(), roomId:t.string(), speed:t.u32(), course:t.i32(), at:t.u64()});
// A mount or an artifact somebody can ride (ridables.ts), with its own health and
// a body on the ground like a walker's. rider: who is up, by their key, or ''.
// While somebody is, theirs is the body that counts, and this one says where
// they got on. keeper: who it is assigned to while they live, or ''. faction and
// home: the town it belongs to and the townWork it stands at, or ''; parked: it is
// in its place there (spotX, spotZ). With no home the spot is where it was let go.
// owed: what sharing hits left over, in hundredths. fears: who hurt it last.
// placed: which of the world pack's placed ones it is, -1 for none. until: with
// no health left, when it is cleared away or stands there afresh, 0n for neither.
// Never subscribed as it is (ridables_in_my_room).
const ridable = table({name:'ridable', public:false}, {
  key:t.string().primaryKey(), roomId:t.string(), kind:t.string(), faction:t.string(), home:t.string(), parked:t.bool(),
  keeper:t.string(), rider:t.string(), x:t.f64(), z:t.f64(), y:t.f64(), vy:t.f64(), crouch:t.bool(), grip:t.u8(),
  fx:t.f64(), fz:t.f64(), spotX:t.f64().name('spot_x'), spotZ:t.f64().name('spot_z'), health:t.i32(), owed:t.u32(),
  readyAt:t.u64().name('ready_at'), downUntil:t.u64().name('down_until'), fears:t.string(), placed:t.i32(), until:t.u64(), revision:t.u32()
});
// Who is up on what: by the rider's key, the ridable's. One row for one seat,
// written and removed together with ridable.rider (getOn, getOff). Never subscribed.
const riding = table({name:'riding', public:false}, {key:t.string().primaryKey(), roomId:t.string(), on:t.string()});
// Where a shot that winds up first is aimed (arrow.ts windupMicros), while its
// attack row says that it is on its way. Never subscribed.
const aiming = table({name:'aiming', public:false}, {key:t.string().primaryKey(), roomId:t.string(), ax:t.i32(), ay:t.i32(), az:t.i32()});
// What a character has in hand that has to be loaded (arrow.ts loads): which
// weapon, which one of them (heldBy: another crossbow is not loaded by this one),
// the part of its speed it walks at meanwhile, how long that takes, its recovery
// after a shot, and whether it is loaded. While it is being loaded its attack
// row says so. It goes when the weapon leaves the hand, and is unloaded when
// they go down. Never subscribed as it is (my_loading).
const loading = table({name:'loading', public:false}, {key:t.string().primaryKey(), roomId:t.string(), weapon:t.string(), held:t.string(), part:t.f64(), takes:t.u64(), cools:t.u64(), loaded:t.bool()});
// The playtest room's clock (playtestTurn), from its first player until it is
// cleared away.
const playtestClock = table({name:'playtest_clock', public:false}, {
  scheduledId:t.u64().primaryKey().autoInc(), scheduledAt:t.scheduleAt(), roomId:t.string().unique()
});
// ---- Usable items (uses.ts) ----
// What somebody is about to use, while its cast goes on: the attack row of side
// 'use' says when that is over. item is the very one it began with, slot where
// that was, ax to az the aim it began with. Never subscribed.
const casting = table({name:'casting', public:false}, {key:t.string().primaryKey(), roomId:t.string(), item:t.u64(), def:t.string(), slot:t.string(),
  ax:t.i32(), ay:t.i32(), az:t.i32()});
// The latest use of each (id its key) and the latest artifact that went off (id
// its key and '!'), for others to see (uses_in_my_room). item: which very one,
// slot: where that was ('' for an artifact).
const used = table({name:'used', public:false}, {id:t.string().primaryKey(), key:t.string(), roomId:t.string(), seq:t.u32(), item:t.u64(), slot:t.string(), def:t.string(),
  motion:t.string(), phase:t.string(), castMicros:t.u64(), recoverMicros:t.u64(), x:t.f64(), y:t.f64(), z:t.f64()});
// Which usable sent a shot (sparkKind).
const spark = table({name:'spark', public:false}, {id:t.u64().primaryKey(), def:t.string()});
// What lies in wait: whose it is and on which side, in the heights shots fly at.
const trap = table({name:'trap', public:false}, {id:t.u64().primaryKey().autoInc(), roomId:t.string(), def:t.string(), key:t.string(), faction:t.string(), sparing:t.bool(),
  x:t.f64(), y:t.f64(), z:t.f64(), armsAt:t.u64(), until:t.u64()});
// What somebody has for a while (effects.ts CONDITIONS), id its key and which.
// It stays theirs wherever they go. resting: over, and it can't come back yet.
const condition = table({name:'condition', public:false}, {id:t.string().primaryKey(), key:t.string(), is:t.string(), by:t.string(), until:t.u64(),
  left:t.i32(), nextAt:t.u64(), resting:t.bool()});
// When all its charges are back, by the server's clock: of one item ('item:ID',
// whoever has it), and of a holder and a kind of item (owner), so that neither
// another of the kind nor dropping it, wearing it anew or leaving brings any back.
// No row, or one that is past: full.
const usableCharge = table({name:'usable_charge', public:false}, {id:t.string().primaryKey(), full:t.u64(), owner:t.string()});
// When an artifact was put on, until it is taken off. 0: somebody came with it on, or it was no artifact then, and that is long enough. Every one
// that somebody has on has its row (uses.ts donned), so what is worn is found without a look through all the items.
const wornSince = table({name:'worn_since', public:false}, {item:t.u64().primaryKey(), at:t.u64()});
// What a player's artifacts change of how they move (walk.ts Ways), by name with a space between: for their own client.
const wornWays = table({name:'worn_ways', public:false}, {key:t.string().primaryKey(), given:t.string()});
// Which way somebody looked as they used what takes its user that way (usables.ts heads), for each thing that use left to be done later:
// what waits, a shot or a zone, a trap, a field, an oil. By which of these it is and its id; it goes with it (uses.ts drops).
const heading = table({name:'heading', public:false}, {id:t.string().primaryKey(), ax:t.i32(), az:t.i32()});
// Since when somebody has stood right there, and how far somebody has sprinted, when they last did and which way: only of those who wear what asks for that (uses.ts).
const stood = table({name:'stood', public:false}, {key:t.string().primaryKey(), x:t.f64(), y:t.f64(), z:t.f64(), at:t.u64()});
const runUp = table({name:'run_up', public:false}, {key:t.string().primaryKey(), cells:t.f64(), at:t.u64(), way:t.i32()});
// What waits on somebody (effects.ts after, fell, anchor): the part of that item, by its place
// among all its parts, for when `at` comes, or for when they go down before that.
const waiting = table({name:'waiting', public:false}, {id:t.u64().primaryKey().autoInc(), roomId:t.string(), key:t.string(), by:t.string(), faction:t.string(), sparing:t.bool(),
  def:t.string(), part:t.u32(), who:t.string(), fell:t.bool(), at:t.u64(), x:t.f64(), y:t.f64(), z:t.f64()});
// What is on a weapon, that very one, and for how many hits more.
const coat = table({name:'coat', public:false}, {item:t.u64().primaryKey(), key:t.string(), def:t.string(), left:t.u32()});
// The very weapon a shot or a swing's crescent left (by its projectile's id), for one that had
// something on it as it did: whatever is in that hand by the time it lands is no matter.
const coatedShot = table({name:'coated_shot', public:false}, {id:t.u64().primaryKey(), item:t.u64()});
// Where one who bleeds was last looked for, and the cells they walked since it last hurt.
const trail = table({name:'trail', public:false}, {key:t.string().primaryKey(), x:t.f64(), z:t.f64(), cells:t.f64()});
// The shots of usable items that did what they do to their user, which is once each.
const sparkUser = table({name:'spark_user', public:false}, {id:t.u64().primaryKey()});
// What a usable item has open in a room (uses.ts opens): a spot that goes off, a line across
// the floor, or an aura, which is where its user is. dx, dz: the way a line lies. nextAt: when a
// spot goes off, or an aura next does what it does. met: who is on a line now, one to a line of it.
const field = table({name:'field', public:false}, {id:t.u64().primaryKey().autoInc(), roomId:t.string(), kind:t.string(), def:t.string(), key:t.string(), faction:t.string(), sparing:t.bool(),
  x:t.f64(), y:t.f64(), z:t.f64(), dx:t.f64(), dz:t.f64(), radius:t.f64(), length:t.f64(), nextAt:t.u64(), until:t.u64(), met:t.string()});
// The shots of one throw that reaches nobody twice, one sent back among them: which was the first, and whom any of them has reached so far.
const volley = table({name:'volley', public:false}, {id:t.u64().primaryKey(), first:t.u64(), met:t.string()});
// A usable item's shot that turns (uses.ts courses), by the leg of its way that flies now: a chain, a seeker, out or back, one that
// bounces, or one that sticks, on something by then. turns: whom a chain has still to reach, or how often it still bounces. on: whom
// it heads for or is on, x, y, z from there. met: whom its legs this way have met. until: when one that comes back gives up.
const course = table({name:'course', public:false}, {id:t.u64().primaryKey(), kind:t.string(), turns:t.u32(), on:t.string(), x:t.f64(), y:t.f64(), z:t.f64(), met:t.string(), until:t.u64()});
// Conjured blocks (conjured.ts), each one whole work: its blocks and what stands of them (masonry.ts), and how high the ground of
// each cell counts (bases: x, z, height after one another).
const conjured = table({name:'conjured', public:false}, {id:t.u64().primaryKey().autoInc(), roomId:t.string(), key:t.string(), def:t.string(), blocks:t.string(), full:t.string(),
  state:t.string(), bases:t.string(), until:t.u64(), minX:t.i32(), minZ:t.i32(), maxX:t.i32(), maxZ:t.i32()});
// Likenesses (likeness.ts): each an NPC by that key, of which character, what it does, that way, how long it stays and rests
// between two blows. And where an NPC heard something, for as long as it has that in mind.
const likeness = table({name:'likeness', public:false}, {key:t.string().primaryKey(), roomId:t.string(), of:t.string(), act:t.string(),
  ax:t.f64(), az:t.f64(), until:t.u64(), restsTill:t.u64()});
const lured = table({name:'lured', public:false}, {key:t.string().primaryKey(), roomId:t.string(), x:t.i32(), z:t.i32(), until:t.u64()});
// Those an item called to fight beside its user (called.ts): each an NPC by that key and a camp's member of its own kind, of which
// character, how long it stays, and with whom one of the two has come to blows, for as long as it minds that.
const called = table({name:'called', public:false}, {key:t.string().primaryKey(), roomId:t.string(), of:t.string(), until:t.u64(), foe:t.string(), foeTill:t.u64()});
// What outlives one of them: whose it was, for as long as something of its doing may still land, and the side each of its shots left on.
const calledPast = table({name:'called_past', public:false}, {key:t.string().primaryKey(), roomId:t.string(), of:t.string(), until:t.u64()});
const calledShot = table({name:'called_shot', public:false}, {id:t.u64().primaryKey(), of:t.string(), after:t.string()});
// The rest of a volley: how many are still to go, that way, and when the next does.
const barrage = table({name:'barrage', public:false}, {id:t.u64().primaryKey().autoInc(), roomId:t.string(), key:t.string(), def:t.string(), item:t.u64(), slot:t.string(),
  ax:t.i32(), ay:t.i32(), az:t.i32(), left:t.u32(), at:t.u64()});
// The very item a throw is of (by its projectile's id), and the slot it was thrown from: only what is still there is had back
// sooner for where it landed (uses.ts owed). One sent back is another's throw, and has none.
const thrownItem = table({name:'thrown_item', public:false}, {id:t.u64().primaryKey(), item:t.u64(), slot:t.string()});
// What became of a player's latest request to use something (my_use).
const lastUse = table({name:'last_use', public:false}, {identity:t.identity().primaryKey(), at:t.u64(), sequence:t.u32(), answer:t.string()});
// One clock while there is any condition, veil, trap, field or conjured block (effectTurn).
const effectClock = table({name:'effect_clock', public:false}, {scheduledId:t.u64().primaryKey().autoInc(), scheduledAt:t.scheduleAt()});
const db = schema({stack,dealing,explorer,chunk,player,lastTile,entity,entityClock,reaction,room,roomSeed,roomNatural,motion,pace,item,issued,stance,npc,projectile,flight,course,barrage,conjured,likeness,lured,called,calledPast,calledShot,crescent,balm,blast,left,ward,veil,omen,shotClock,hitState,hitForce,swing,presence,block,guard,strike,blow,attack,attackClock,npcBody,allegiance,grudge,campUnit,camp,campClock,shotBy,vista,farLand,farClock,farNext,farWork,town,townWork,townPlan,townSite,townBlocks,townScuff,felling,training,folk,route,playtestClock,sprint,wallrun,walljump:walljumps,wallride,feather,rush,anger,townStock,growth,burden,craft,facility,career,townNeed,townSpare,hiring,townFall,reputation,townDent,toppled,outpost,lot,posted,station,minding,watched,ridable,riding,aiming,entityBody,loading,momentum,gear,gearClock,casting,used,spark,trap,condition,usableCharge,wornSince,wornWays,stood,runUp,heading,lastUse,effectClock,waiting,coat,coatedShot,trail,sparkUser,field,volley,thrownItem,home,homeOwner,workStock,homeGround,paidFor});
export default db;
export type Context = ReducerCtx<typeof db.schemaType>;
// What only reads: a view's context, or a reducer's.
export type Reading = {readonly db:ViewCtx<typeof db.schemaType>['db']};
type Equipped = {loadout:number, equipment:string, manualEquipment:boolean};
type Player = NonNullable<ReturnType<Context['db']['player']['identity']['find']>>;
type Explorer = NonNullable<ReturnType<Context['db']['explorer']['identity']['find']>>;
type Projectile = NonNullable<ReturnType<Context['db']['projectile']['id']['find']>>;
type Flight = NonNullable<ReturnType<Context['db']['flight']['id']['find']>>;
type Omen = NonNullable<ReturnType<Context['db']['omen']['id']['find']>>;
type Left = NonNullable<ReturnType<Context['db']['left']['id']['find']>>;
type Npc = NonNullable<ReturnType<Context['db']['npc']['key']['find']>>;

// Every room starts its players at the world origin.
const origin:Cell = {x:0, z:0};
const same = (a:Cell, b:Cell) => a.x===b.x && a.z===b.z;
const inRoom = (ctx:Context, roomId:string) => [...ctx.db.player.iter()].filter(p=>p.roomId===roomId);

// Items (items.ts). Everything a character carries is keyed by its owner: a
// player's identity in hex, an NPC's 'npc:KEY' (carrierOf).
const hexOf = (identity:Player['identity']) => identity.toHexString();
const carried = (ctx:Reading, owner:string):Held[] =>
  [...ctx.db.item.iter()].filter(i=>i.owner===owner).map(({id,def,slot})=>({id,def,slot}));
// An item somewhere else from now on, or somebody else's: the one way a row of one changes.
type Item = NonNullable<ReturnType<Context['db']['item']['id']['find']>>;
function putItem(ctx:Context, row:Item) {
  const was = catalog.size ? ctx.db.item.id.find(row.id) : undefined;
  ctx.db.item.id.update(row);
  if (was) use.moved(ctx, was, row);
  const units = stacksOn ? ctx.db.stack.id.find(row.id) : undefined;
  if (units && units.roomId !== row.roomId) ctx.db.stack.id.update({...units, roomId:row.roomId});
}
// An item there was not before. amount: of how many units, for what is carried by the unit.
function makeItem(ctx:Context, row:Item, amount = 1) {
  const {id} = ctx.db.item.insert(row), most = defs[row.def].stack;
  if (catalog.size) use.made(ctx, id, row);
  if (most) ctx.db.stack.insert({id, roomId:row.roomId, amount:Math.max(1, Math.min(Math.trunc(amount) || 1, most))});
  return id;
}
// What a character carries, by the unit too.
const packed = (ctx:Context, owner:string):Carried[] => carried(ctx, owner).map(i=>({...i, amount:ctx.db.stack.id.find(i.id)?.amount ?? 0}));
// Units out of a character's backpack and into it, at once and whole, or not at all.
function trades(ctx:Context, c:Actor, out:Price, into:Price = {}):boolean {
  const change = stacksOn ? exchange(defs, packed(ctx, carrierOf(c)), backpack, out, into) : undefined;
  if (change) repack(ctx, c, change);
  return !!change;
}
function repack(ctx:Context, c:Actor, change:Change) {
  const owner = carrierOf(c);
  for (const {id, amount} of change.now) ctx.db.stack.id.update({...ctx.db.stack.id.find(id)!, amount});
  for (const id of change.gone) unmake(ctx, id);
  for (const {def, slot, amount} of change.more) {
    const scope = scopeFor(owner, slot, c.roomId);
    makeItem(ctx, {id:0n, roomId:c.roomId, def, owner, slot, scope, x:0, z:0}, amount);
  }
}
// What one of the server's people has of their own in their backpack, as if the places for what they find were taken (items.ts isKept).
const findPlaces = Array.from({length:FINDS}, (_, i)=>({id:0n, def:'', slot:packSlot(i), amount:0}));
const ownPack = (ctx:Context, owner:string) => [...findPlaces, ...packed(ctx, owner).filter(i=>isKept(i.slot))];
// What somebody has to deal with: all in their backpack, but of one of the server's people only what is their own.
const theirs = (ctx:Context, c:Actor) => c.kind === 'npc' ? ownPack(ctx, c.key) : packed(ctx, carrierOf(c));
// What so much gold more changes among somebody's own places of their backpack; undefined with no room for all of it.
const purseFor = (ctx:Context, owner:string, gold:number):Change|undefined => exchange(defs, ownPack(ctx, owner), backpack, {}, {gold});
// Whether so much gold more goes into it whole. Always, in a game with none to carry.
const pockets = (ctx:Context, key:string, gold:number):boolean => !(gold > 0) || !stacksOn || !stackDefs(defs).gold || !!purseFor(ctx, npcKey(key), gold);
// Gold for one of the server's people to keep, every unit of it there is from now on: in their own places of their backpack, and never
// on a stack they only found, or at their feet with no place left for it. A game with no gold to carry has no such thing.
function earns(ctx:Context, c:Actor, gold:number) {
  const kind = stacksOn ? stackDefs(defs).gold : undefined;
  if (!kind || !(gold > 0)) return;
  const change = purseFor(ctx, carrierOf(c), gold);
  if (change) return repack(ctx, c, change);
  for (let left = gold; left > 0; left -= kind.most) makeItem(ctx, {id:0n, roomId:c.roomId, def:kind.def, owner:'', slot:'', scope:c.roomId, ...spot(c)}, left);
}
const scopeFor = (owner:string, slot:string, roomId:string) => isPrivate(slot) ? 'pack:'+owner : roomId;
const noStance = {activeKit:0, drawn:true, gripMask:0, blocking:false};

// Work out a player's grip and free hands again after their items or stance
// change, and keep the row in their room. Without items, no row is kept.
function refreshStance(ctx:Context, identity:Player['identity'], roomId:string, change:Partial<typeof noStance> = {}) {
  if (!itemsOn) return;
  const old = ctx.db.stance.identity.find(identity);
  const next = {...noStance, ...(old ?? {}), ...change};
  // Legacy saved drawn=false is not a third weapon set. Only the temporary
  // disarm condition suppresses the selected kit; it returns automatically.
  next.drawn = !unarmed(ctx, playerKey(identity));
  const held = hands(defs, carried(ctx, hexOf(identity)), next), busy = handsBusy(ctx, playerKey(identity));
  const value = {identity, roomId, activeKit:next.activeKit, drawn:next.drawn, gripMask:next.gripMask,
    twoHanded:held.twoHanded, handsFree:held.handsFree && !busy, blocking:next.blocking && held.canBlock && !busy};
  if (old) ctx.db.stance.identity.update(value); else ctx.db.stance.insert(value);
  bears(ctx, playerKey(identity));
  if (catalog.size) use.rearmed(ctx, playerKey(identity));
}

// What a character has in hand now, if it has to be loaded (loading rows). It
// stays loaded for as long as that very one stays there. loaded: it just was, or no more.
function bears(ctx:Context, key:string, loaded?:boolean) {
  const old = loadingOf(ctx, key), c = characterOf(ctx, key), hand = c && handOf(ctx, c), shot = hand && shotFrom(c, hand);
  const held = c && shot?.loads ? heldBy(ctx, c, hand!) : undefined, same = !!old && old.held === held && old.weapon === hand!.shoots;
  // What it was loading, or had loaded, goes with it: another is not loaded by that.
  if (old && !same) {
    const a = ctx.db.attack.key.find(key);
    if (isLoading(old, a)) dropAttack(ctx, key);
    else if (old.loaded && a?.phase === 'loaded') writeAttack(ctx, {...a, phase:'cancel'});
  }
  if (!c || !shot?.loads) { if (old) ctx.db.loading.key.delete(key); return; }
  const value = {key, roomId:c.roomId, weapon:hand!.shoots!, held:held!, part:shot.loads, takes:shot.windupMicros!, cools:shot.cooldownMicros, loaded:loaded ?? (same && old!.loaded)};
  if (old) ctx.db.loading.key.update(value); else ctx.db.loading.insert(value);
}
// Which one of its kind that is: the item itself for whoever has items, person
// or NPC; what they ride, for the weapon that brings; and only its name for a
// loadout's, or an NPC sent out without items, who have no other to change it for.
function heldBy(ctx:Context, c:Actor, hand:Hand):string {
  const on = c.mount ? mountOf(ctx, c.key) : undefined;
  if (on?.kind.weapon) return 'ridable:' + on.row.key;
  const has = c.identity ? holding(ctx, c.identity)
    : ctx.db.npcBody.key.find(whoOf(c.key))?.equipment.startsWith(inHand) ? npcHolding(ctx, whoOf(c.key)) : undefined;
  return has?.equipment && has.main ? 'item:' + has.main.id : 'name:' + hand.shoots;
}
const loadingOf = (ctx:Reading, key:string) => Number(ctx.db.loading.count()) ? ctx.db.loading.key.find(key) ?? undefined : undefined;
const isLoading = (row:{weapon:string, loaded:boolean}, a:{phase:string, side:string, weapon:string} | null | undefined) =>
  !row.loaded && !!a && pending(a) && a.side === 'shot' && a.weapon === row.weapon;
// The part of its speed it walks at while it loads something, none when it doesn't.
function ladenBy(ctx:Context, key:string):number | undefined {
  const row = loadingOf(ctx, key);
  return row && isLoading(row, ctx.db.attack.key.find(key)) ? row.part : undefined;
}

const least = (a:number | undefined, b:number | undefined) => a === undefined || b === undefined ? a ?? b : Math.min(a, b);

// Whether a character is still putting something away or bringing it to hand.
function handsBusy(ctx:Context, key:string):boolean {
  return !!Number(ctx.db.gear.count()) && (ctx.db.gear.key.find(key)?.until ?? 0n) > ctx.timestamp.microsSinceUnixEpoch;
}
// What a character has in its hands: the selected kit, suppressed only
// by a temporary disarm. NPCs select an empty set for hand-routes.
function inHands(ctx:Context, c:Actor):Held[] {
  if (!itemsOn || c.kind !== 'player' && c.kind !== 'npc') return [];
  const held = c.identity ? holding(ctx, c.identity) : npcHolding(ctx, whoOf(c.key));
  if (!held || unarmed(ctx, c.key)) return [];
  const {main, off} = held;
  return [main, off].flatMap(i => i ?? []);
}
// Whether something keeps it from holding anything (effects.ts disarmed).
const unarmed = (ctx:Reading, key:string) => catalog.size > 0 && use.disarmed(ctx, key);


// A character's items or stance changed, whoever asked for it: everyone in the
// room is told what it did (gear), and its hands are busy for as long as what it
// put away and brought out takes. Until then it attacks with nothing, like in
// a recovery (readyAt: the one gate every attack asks), its shield is down and
// it has no hand for a ledge or a ladder. Changing again meanwhile never makes
// it shorter. was: inHands before; did: the item it moved, if it moved one.
function handled(ctx:Context, key:string, was:readonly Held[], did?:{kind:string, item:string, other:string, hidden:boolean}) {
  const c = characterOf(ctx, key);
  if (!c) return;
  const {gone, come, takes} = handling(defs, was, inHands(ctx, c), i => ctx.db.item.id.find(i.id)?.owner !== carrierOf(c));
  const [to, from] = [come[0]?.def ?? '', gone[0]?.def ?? ''];
  const act = did ?? (to || from ? {kind:!from ? 'draw' : !to ? 'stow' : 'swap', item:to || from, other:to && from, hidden:false} : undefined);
  if (!act) return;
  const now = ctx.timestamp.microsSinceUnixEpoch, old = ctx.db.gear.key.find(key);
  const until = [takes && now + takes, old?.until ?? 0n].reduce((a,b)=>a > b ? a : b);
  const row = {key, roomId:c.roomId, target:c.kind, who:whoOf(key), seq:((old?.seq ?? 0) + 1)>>>0, ...act, takes, until};
  if (old) ctx.db.gear.key.update(row); else ctx.db.gear.insert(row);
  if (!takes) return;
  dropAttack(ctx, key);
  if (until > c.readyAt) delay(ctx, c, until);
  if (c.identity) {
    refreshStance(ctx, c.identity, c.roomId);
    ctx.db.guard.identity.delete(c.identity);
  }
  if (!ctx.db.gearClock.roomId.find(c.roomId))
    ctx.db.gearClock.insert({scheduledId:0n, scheduledAt:ScheduleAt.interval(TICK_MICROS), roomId:c.roomId});
}

// Whether a player's hands are free for ledges, mantling, climbing and
// wallrunning: true unless a weapon kit with something in it is drawn, or is
// still being put away. A player without a
// stance row (no items in this game) always has free hands.
function handsFree(ctx:Context, identity:Player['identity']):boolean {
  if (!itemsOn) return true;
  const row = ctx.db.stance.identity.find(identity);
  // Derived row is refreshed on all actual equipment/kit changes and join.
  // Old manually holstered rows can survive publication until first input.
  return (row?.drawn ? row.handsFree : !!holding(ctx, identity)?.handsFree) && !handsBusy(ctx, playerKey(identity));
}

// A player rising onto a ledge or climbing a tagged face keeps their hands on
// it: a stance or item change that would take the hands while they cling
// (walk.ts clinging: grip 1 to 4, 6 to 9 or 10 to 13) is refused, so nobody finishes a
// climb with an armed active set. Swapping to an empty set still works.
function takesHands(ctx:Context, identity:Player['identity'], items:Held[], change:Partial<typeof noStance> = {}):boolean {
  if (!clinging(ctx.db.motion.identity.find(identity)?.grip ?? 0)) return false;
  const next = {...noStance, ...(ctx.db.stance.identity.find(identity) ?? {}), ...change};
  return !hands(defs, items, next).handsFree;
}

// The drawn main-hand weapon's name for the game's primaryAction, if any.
function wielded(ctx:Context, identity:Player['identity']):string|undefined {
  return holding(ctx, identity)?.equipment;
}

// What a player holds in the active kit, and how (items.ts hands).
function holding(ctx:Context, identity:Player['identity']) {
  if (!itemsOn) return;
  return hands(defs, carried(ctx, hexOf(identity)), {...(ctx.db.stance.identity.find(identity) ?? noStance), drawn:!unarmed(ctx, playerKey(identity))});
}

function unmake(ctx:Context, id:bigint) {
  const was = (catalog.size ? ctx.db.item.id.find(id) : undefined) ?? undefined;
  ctx.db.item.id.delete(id);
  if (catalog.size) use.unmade(ctx, id, was);
  ctx.db.issued.id.delete(id);
  ctx.db.stack.id.delete(id);
}

// Lay an item on the ground: the one way anything gets there from someone's
// hands. The row stays the same item; only where it is changes.
const maxSpoils = 40;
function lay(ctx:Context, id:bigint, roomId:string, at:{x:number, z:number}) {
  putItem(ctx, {...ctx.db.item.id.find(id)!, roomId, owner:'', slot:'', scope:roomId, x:at.x, z:at.z});
  const mark = ctx.db.issued.id.find(id);
  if (!mark) return;
  ctx.db.issued.id.update({...mark, roomId, at:ctx.timestamp.microsSinceUnixEpoch});
  // Camps fight for as long as somebody is there, so the oldest gear nobody
  // picked up makes way. Whatever a player has had is never among it.
  const lying = [...ctx.db.issued.iter()].filter(i=>i.roomId===roomId && i.at > 0n)
    .sort((a,b)=>a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1);
  for (const old of lying.slice(0, Math.max(0, lying.length - maxSpoils))) unmake(ctx, old.id);
}

// Items an NPC is sent out with: rows like any other, in its slots.
function issue(ctx:Context, key:string, roomId:string, gear:Gear) {
  for (const [slot, def] of Object.entries(gear)) {
    const {id} = ctx.db.item.insert({id:0n, roomId, def, owner:npcKey(key), slot, scope:scopeFor(npcKey(key), slot, roomId), x:0, z:0});
    ctx.db.issued.insert({id, roomId, at:0n});
    if (catalog.size) use.made(ctx, id, {owner:npcKey(key), slot, def});
  }
  arm(ctx, key);
}

// Which pieces of a set somebody of the server's is the better for, one after another: a piece for a slot with nothing in the way of it, or
// worth strictly more than all it pushes out, as for gear off the ground (items.ts upgrade). What they were sent out with stays.
function bettered(ctx:Context, key:string, set:Gear):{set:Gear, off:string[]} {
  let held:Held[] = carried(ctx, npcKey(key));
  const on:Gear = {}, off:string[] = [], worth = (def:string) => defs[def]?.worth ?? 0;
  for (const [slot, def] of Object.entries(set)) {
    const out = makeRoom(defs, held, def, slot, armour, backpack);
    if (!out || out.some(i => ctx.db.issued.id.find(i.id)) || (out.length && worth(def) <= out.reduce((n, i) => n + worth(i.def), 0))) continue;
    const after = putBy(held, out);
    if (!after) continue; // nor for a piece they would have nowhere to keep the old one for
    held = [...after, {id:0n, def, slot}];
    on[slot] = def; off.push(...out.map(i => i.slot));
  }
  return {set:on, off};
}
// What somebody has once these are off them and in their own pack (items.ts keepPack), or undefined with no room there for every one.
function putBy(held:Held[], off:readonly Held[]):Held[]|undefined {
  for (const i of off) {
    const to = keepPack(held, backpack);
    if (!to) return undefined;
    held = held.map(o => o === i ? {...i, slot:to} : o);
  }
  return held;
}
// What of an NPC's own comes off it for these: all it has on, but for the slots it keeps (`stays`), unless something new goes there. First
// what somebody made, then what was only handed to it (`issued`).
const comesOff = (ctx:Context, mine:readonly Held[], set:Gear, stays:(slot:string) => boolean) => {
  const off = mine.filter(i => !isPrivate(i.slot) && (set[i.slot] || !stays(i.slot))), handed = off.filter(i => ctx.db.issued.id.find(i.id));
  return {made:off.filter(i => !handed.includes(i)), handed};
};
// Whether it has room in its own pack for each piece that comes off, once it has been paid this gold as well (earns). Nobody is fitted out
// before: what they have is never put on the ground for it.
function keepsAll(ctx:Context, key:string, set:Gear, stays:(slot:string) => boolean, gold = 0):boolean {
  const mine = carried(ctx, npcKey(key)), {made} = comesOff(ctx, mine, set, stays);
  if (!made.length) return true;
  const more = gold > 0 && stacksOn && stackDefs(defs).gold ? purseFor(ctx, npcKey(key), gold)?.more ?? [] : [];
  return !!putBy([...mine, ...more.map(({def, slot}) => ({id:0n, def, slot}))], made);
}
// What a town put by for one of its people (holdings.ts) goes on them. What they wore stays theirs, in their pack: the same pieces, and the
// town gets none of it back. What was only handed to them is no more theirs to sell in there than before, and is gone with no place left:
// nobody finds it and sells it. stays: the slots they keep what they have on in, unless something new goes there.
function outfit(ctx:Context, key:string, roomId:string, town:string, set:Gear, stays:(slot:string) => boolean = () => false) {
  if (!keepsAll(ctx, key, set, stays)) return giveBack(ctx, town, key);
  const {made, handed} = comesOff(ctx, carried(ctx, npcKey(key)), set, stays);
  for (const {id} of [...made, ...handed]) {
    const to = keepPack(carried(ctx, npcKey(key)), backpack);
    if (to) putItem(ctx, {...ctx.db.item.id.find(id)!, slot:to, scope:scopeFor(npcKey(key), to, roomId)}); else unmake(ctx, id);
  }
  const by = piecesOf(ctx, asideFor(key));
  for (const [slot, def] of Object.entries(set)) {
    const i = by.findIndex(p => p.def === def);
    if (i < 0) continue;
    const [it] = by.splice(i, 1);
    ctx.db.item.id.update({...it, owner:npcKey(key), slot, scope:scopeFor(npcKey(key), slot, roomId)});
    if (catalog.size) use.made(ctx, it.id, {owner:npcKey(key), slot, def});
  }
  giveBack(ctx, town, key);
  arm(ctx, key);
}

// What an NPC has in hand, worked out again after its items change, as
// refreshStance does for a player: kit 0, always drawn. ':' is in no name the
// rules know, so an item is never taken for a bare name.
const npcStance = {activeKit:0, drawn:true, gripMask:0};
const inHand = 'item:';
// A townsperson normally uses kit 0. During a hand-route they actually select
// an empty second set. A named weapon in an older game is a virtual kit 0.
const npcKitEmpty = (ctx:Reading, key:string, kit:number):boolean => {
  const named = kit === 0 && ctx.db.npcBody.key.find(key)?.equipment;
  // Named and item-backed main hands are reflected in the body row by arm().
  // Avoid scanning the whole room's inventory for the usual armed kit 0.
  if (named) return false;
  return !carried(ctx, npcKey(key)).some(i => i.slot === kitSlot(kit, 'mainHand') || i.slot === kitSlot(kit, 'offHand'));
};
const npcActiveKit = (ctx:Reading, key:string):number => towns && ctx.db.folk.key.find(key)?.climbing && !npcKitEmpty(ctx, key, 0) && npcKitEmpty(ctx, key, 1) ? 1 : 0;
const npcHolding = (ctx:Reading, key:string) => hands(defs, carried(ctx, npcKey(key)), {...npcStance, activeKit:npcActiveKit(ctx, key), drawn:!unarmed(ctx, npcKey(key))});
const canFreeNpcHands = (ctx:Context, c:Actor) => c.kind === 'npc' && (npcKitEmpty(ctx, whoOf(c.key), 0) || npcKitEmpty(ctx, whoOf(c.key), 1));
function arm(ctx:Context, key:string) {
  const b = ctx.db.npcBody.key.find(key);
  const {main} = hands(defs, carried(ctx, npcKey(key)), npcStance);
  if (!b) return;
  ctx.db.npcBody.key.update({...b, equipment:main ? inHand + main.def : ''});
  bears(ctx, npcKey(key));
  if (catalog.size) use.rearmed(ctx, npcKey(key));
}

// Everything a fallen NPC had goes on the ground around it, each its own item
// still. Once: from then on it has nothing.
function spill(ctx:Context, c:Actor) {
  const mine = carried(ctx, carrierOf(c));
  if (!mine.length) return;
  const at = spot(c), {solid, columns} = sceneOf(ctx, c.roomId, true);
  for (const [i, it] of mine.entries()) {
    // Camps send people out for as long as somebody is there: what they were
    // given to use up, or to be saved by, is not to be had by felling them.
    // Nor is what somebody was handed once and has since put away for something better.
    if ((catalog.has(it.def) || isKept(it.slot)) && ctx.db.issued.id.find(it.id)) { unmake(ctx, it.id); continue; }
    // Side by side, so each can be seen and reached for; never into a wall.
    const turn = 2*Math.PI*i/mine.length, r = mine.length > 1 ? 0.4 : 0;
    const to = {x:at.x + r*Math.cos(turn), z:at.z + r*Math.sin(turn)};
    lay(ctx, it.id, c.roomId, solid(cellOf(to.x), cellOf(to.z)) || columns(cellOf(to.x), cellOf(to.z)) ? at : to);
  }
  arm(ctx, whoOf(c.key));
}

// A new world: the ground's items belong to the old one. Carried items stay.
function resetGroundItems(ctx:Context, roomId:string, g:Ground, near:Cell = origin) {
  if (!itemsOn) return;
  for (const i of [...ctx.db.item.iter()]) if (i.roomId===roomId && i.owner==='') unmake(ctx, i.id);
  let placed = 0;
  for (const p of rules.roomItems?.(near, g) ?? []) {
    if (placed >= 32) break;
    if (!defs[p.item] || !Number.isFinite(p.x) || !Number.isFinite(p.z) ||
        !g.walkable(Math.round(p.x), Math.round(p.z))) continue;
    makeItem(ctx, {id:0n, roomId, def:p.item, owner:'', slot:'', scope:roomId, x:p.x, z:p.z}, (p as {amount?:number}).amount);
    placed++;
  }
}

// A player's carried items come with them into the room they join.
function bringItems(ctx:Context, identity:Player['identity'], roomId:string) {
  if (!itemsOn) return;
  const owner = hexOf(identity);
  for (const i of [...ctx.db.item.iter()]) if (i.owner===owner)
    putItem(ctx, {...i, roomId, scope:scopeFor(owner, i.slot, roomId)});
  refreshStance(ctx, identity, roomId);
}

const landOverlay = (ctx:Context, roomId:string) => towns ? overlayOf(ctx, roomId, seedOf(ctx, roomId)) : undefined;

// What a loaded chunk holds, as this build reads it (survey.ts currentPayload).
function payloadAt(ctx:Context, key:string):string|undefined {
  const row = ctx.db.chunk.key.find(key);
  return row ? currentPayload(row, seedOf(ctx, row.roomId)) : undefined;
}

// Standing on cubes: the towers over each loaded chunk of a room (walk.ts
// Columns), with what its towns have built and the stumps of felled trees.
// everywhere: also over chunks no player has loaded, straight from the seed,
// for the AI that lives there. A person's ground ends where their client's does.
function columnsFor(ctx:Context, roomId:string, everywhere = false, over = landOverlay(ctx, roomId)):Columns {
  const towerRows = new Map<string, ReturnType<typeof towersOf> | undefined>();
  const far = everywhere && over ? seedOf(ctx, roomId) : undefined;
  const columns:Columns = (x, z) => {
    const cx = Math.floor(x/size), cz = Math.floor(z/size), key = roomId+':'+cx+':'+cz;
    if (!towerRows.has(key)) {
      const row = far === undefined ? payloadAt(ctx, key) : undefined;
      towerRows.set(key, row ? towersOf(row) : far === undefined ? undefined : landChunk(roomId, far, cx, cz).towers);
    }
    const t = towerRows.get(key);
    if (!t) return undefined;
    const r = t.regions.find(r => x>=r.minX && x<=r.maxX && z>=r.minZ && z<=r.maxZ);
    if (!r) {
      const stump = over && t.trees.size && t.trees.has(x+','+z) ? over.felled(x, z) : undefined;
      if (stump) return {base:stump.base, spans:[{lo:stump.base, hi:stump.base + 1}]};
      // The town keeps its own list of what it has built there, and a column is its caller's: a copy, as concat makes one below.
      const raised = over?.raised?.(x, z);
      return raised && {base:raised.base, spans:[...raised.spans]};
    }
    const spans = t.spans.size ? t.spans.get(x+','+z) ?? [] : [], built = over?.spans(x, z);
    return {base:r.base!, spans:built?.length ? spans.concat(built) : spans};
  };
  // Natural towns lack a flattened region around every building. An open cell
  // beside their walls must use its own actual terrain, not the wall's base.
  // Match the client's vertex floats and triangle interpolation, on loaded
  // chunks for players and seeded chunks for NPCs beyond the window.
  if (ctx.db.roomNatural.roomId.find(roomId)) {
    const surfaces = new Map<string, ReturnType<typeof surfaceOf> | undefined>();
    const corner = (x:number,z:number) => {
      const cx=Math.floor(x/size), cz=Math.floor(z/size), key=roomId+':'+cx+':'+cz;
      if (!surfaces.has(key)) {
        const row=far===undefined ? payloadAt(ctx,key) : undefined;
        surfaces.set(key,row ? surfaceOf(row) : far===undefined ? undefined : landChunk(roomId,far,cx,cz).surface);
      }
      const s=surfaces.get(key);
      return s ? Math.fround(heightAt(s,x,z)) : undefined;
    };
    columns.ground = (x,z) => terrain(corner,x,z);
  }
  return columns;
}
// The slope of the ground at each cell (walk.ts Slopes), for a world with ground
// too steep to stand on: over the same chunks as columnsFor.
function slopesFor(ctx:Context, roomId:string, everywhere = false):Slopes | undefined {
  if (!hasSlopes) return undefined;
  const chunks = new Map<string, ReturnType<typeof surfaceOf> | undefined>(), far = everywhere && towns ? seedOf(ctx, roomId) : undefined;
  return (x, z) => {
    const cx = Math.floor(x/size), cz = Math.floor(z/size), key = roomId+':'+cx+':'+cz;
    if (!chunks.has(key)) {
      const row = far === undefined ? payloadAt(ctx, key) : undefined;
      chunks.set(key, row ? surfaceOf(row) : far === undefined ? undefined : landChunk(roomId, far, cx, cz).surface);
    }
    const s = chunks.get(key);
    return s && gradeAt(s, x, z);
  };
}
// Whether what a town built stands in the way of somebody on the ground there.
const builtOver = (columns:Columns) => (x:number, z:number) => {
  const c = columns(x, z);
  return !!c && c.spans.some(s => s.lo < c.base + BODY && s.hi > c.base + 0.35);
};

// A same-world resume inside a tower: back on the floor the player left. The
// floor at the saved cell's centre nearest the saved feet, or if someone is in
// the way there (roomFor), the nearest free cell along that same floor. Undefined: resume on the ground grid as before.
function keptFeet(ctx:Context, roomId:string, saved:{x:number, z:number, feet:number, feetSeed:bigint}):{at:Cell, y:number}|undefined {
  if (saved.feetSeed !== BigInt(ctx.db.room.roomId.find(roomId)?.seedIndex ?? 0)) return;
  const columns = columnsFor(ctx, roomId);
  // The floor at a cell's centre nearest a height, if within reach of it.
  const near = (x:number, z:number, y:number, reach:number) => {
    const col = columns(x, z);
    if (!col) return;
    let best:number|undefined;
    for (const f of floors(col, x, z)) if (best === undefined || Math.abs(f - y) < Math.abs(best - y)) best = f;
    return best !== undefined && Math.abs(best - y) <= reach ? best : undefined;
  };
  // The joining player has no player row yet, so everyone in the room is another.
  const free = roomFor(ctx, roomId);
  // A ramp's height at its centre is within half a cell of anywhere on it.
  const first = near(saved.x, saved.z, saved.feet, 1);
  if (first === undefined) return;
  const queue = [{x:saved.x, z:saved.z, y:first}];
  const seen = new Set([saved.x+','+saved.z]);
  for (let i=0; i<queue.length && i<PLACES; i++) {
    const c = queue[i];
    if (free(c, c.y)) return {at:{x:c.x, z:c.z}, y:c.y};
    for (const [dx,dz] of [[0,-1],[1,0],[0,1],[-1,0]]) {
      const x = c.x+dx, z = c.z+dz, y = near(x, z, c.y, 0.35);
      if (y !== undefined && !seen.has(x+','+z)) { seen.add(x+','+z); queue.push({x, z, y}); }
    }
  }
}

// Stand a player on a cell centre, at ground level: on a tower's cubes the
// next walking tick (walk.ts reseat) lifts the feet to the lowest floor there.
// A jump is any move that isn't walking.
function place(ctx:Context, identity:Player['identity'], roomId:string, at:Cell, jump:boolean) {
  const m = ctx.db.motion.identity.find(identity);
  saveMoves(ctx, playerKey(identity), roomId, {});
  if (!m) { ctx.db.motion.insert({identity,roomId,x:at.x,z:at.z,sequence:0,jump:0,y:0,vy:0,crouch:false,grip:0}); return; }
  ctx.db.motion.identity.update({...m,roomId,x:at.x,z:at.z,y:0,vy:0,crouch:false,grip:0,jump:jump ? (m.jump+1)>>>0 : m.jump});
  if (catalog.size) use.budged(ctx, playerKey(identity));
}

// Collision over the chunks loaded for this room. A footprint can reach across
// a chunk edge, so a cell needs its chunk and all eight neighbours loaded.
// everywhere: chunks nobody has loaded are read from the seed instead (columnsFor).
function ground(ctx:Context, roomId:string, everywhere = false):Ground {
  const seed = everywhere ? seedOf(ctx, roomId) : 0;
  const cache = new Map<string, {tiles:ReturnType<typeof tilesOf>, water:Set<string>} | undefined>();
  const loaded = (cx:number, cz:number) => {
    const key = roomId+':'+cx+':'+cz;
    if (!cache.has(key)) {
      const row = payloadAt(ctx, key);
      cache.set(key, row ? {tiles:tilesOf(row), water:waterOf(row)} : undefined);
    }
    return cache.get(key);
  };
  const over = landOverlay(ctx, roomId), built = over && builtOver(columnsFor(ctx, roomId, everywhere, over)), slopes = slopesFor(ctx, roomId, everywhere);
  return {walkable(x, z) {
    if (!Number.isInteger(x) || !Number.isInteger(z)) return false;
    const cx = Math.floor(x/size), cz = Math.floor(z/size);
    for (let i=cx-1; i<=cx+1; i++) for (let j=cz-1; j<=cz+1; j++) {
      const c = loaded(i,j);
      if (c ? solid(c.tiles,x,z) || c.water.has(x+','+z) : !everywhere || landChunk(roomId, seed, i, j).solid.has(x+','+z)) return false;
    }
    return !built?.(x, z) && !slopes?.(x, z)?.steep;
  }};
}

// Cells looked at for one with room: a body off a cell's centre can be in the
// way of four, and a whole town's worth of people may stand round one place.
const PLACES = 512;
// Breadth-first over walkable cells from a start, skipping those without room.
// Fixed south/east/north/west order breaks distance ties. Bounded probes.
function freeCell(from:Cell, free:(c:Cell)=>boolean, g:Ground):Cell|undefined {
  const key = (c:Cell) => c.x+','+c.z;
  if (!g.walkable(from.x,from.z)) return;
  const queue:Cell[] = [{x:from.x,z:from.z}];
  const seen = new Set([key(from)]);
  for (let i=0; i<queue.length && i<PLACES; i++) {
    const c = queue[i];
    if (free(c)) return c;
    for (const [dx,dz] of [[0,-1],[1,0],[0,1],[-1,0]]) {
      const next = {x:c.x+dx, z:c.z+dz};
      if (!seen.has(key(next)) && g.walkable(next.x,next.z)) { seen.add(key(next)); queue.push(next); }
    }
  }
}

// Where somebody who arrives is put. A town may have built over the place, or
// over all ways from it: then it is the nearest open ground. Nobody is ever put
// where somebody is, so with no room at all they can't come in (yet).
const placeNear = (from:Cell, free:(c:Cell)=>boolean, g:Ground):Cell|undefined =>
  freeCell(from, free, g) ?? openNear(from, (x, z)=>g.walkable(x, z) && free({x, z}), 16);

// One clock only while a live creature has a live player. A disconnected or
// downed last player must not leave a periodic job behind.
function syncClock(ctx:Context, roomId:string) {
  const running = ctx.db.entityClock.roomId.find(roomId);
  const needed = rules.turnMicros > 0n && !!ctx.db.entity.roomId.find(roomId)?.health &&
    inRoom(ctx,roomId).some(p=>p.health>0);
  if (running && !needed) ctx.db.entityClock.roomId.delete(roomId);
  if (!running && needed)
    ctx.db.entityClock.insert({roomId,scheduledId:0n,scheduledAt:ScheduleAt.interval(rules.turnMicros)});
  syncCamps(ctx, roomId);
}

// Keep automatic equipment in step with where everyone stands.
function equip(p:Equipped, at:Cell, creature?:Cell):string {
  if (rules.kitsOnly) return '';
  return p.manualEquipment ? p.equipment : rules.equipmentFor(p.loadout, at, creature);
}

// An NPC leaves the room: its row, and everything kept beside it.
function dropNpc(ctx:Context, key:string) {
  letGo(ctx, npcKey(key));
  ctx.db.npc.key.delete(key);
  ctx.db.home.key.delete(key); // also of one with no body left
  if (Number(ctx.db.homeOwner.count())) for (const r of [...ctx.db.homeOwner.iter()]) if (r.owner===npcKey(key)) ctx.db.homeOwner.key.delete(r.key);
  // What they had put away at home is on the floor there now, for whoever comes by.
  if (itemsOn && towns?.folk) for (const i of piecesOf(ctx, homeFor(npcKey(key)))) lay(ctx, i.id, i.roomId, i);
  calm(ctx, npcKey(key));
  ctx.db.likeness.key.delete(key); ctx.db.lured.key.delete(key); summoned.over(ctx, key);
  // What a job they were learning took is used up with them: nobody has it back (townsfolk.ts graduate).
  ctx.db.paidFor.key.delete(key);
  const body = ctx.db.npcBody.key.find(key);
  if (!body) return;
  // It goes with what it was sent out with; what it took off a player stays.
  unveil(ctx, npcKey(key));
  if (catalog.size) use.left(ctx, npcKey(key), true);
  if (itemsOn) for (const it of carried(ctx, npcKey(key))) {
    if (ctx.db.issued.id.find(it.id)) unmake(ctx, it.id); else lay(ctx, it.id, body.roomId, body);
  }
  // What a town had put by for them on the way to a job is the town's again.
  const folk = towns?.folk && ctx.db.folk.key.find(key);
  if (folk) giveBack(ctx, folk.town, key);
  // And what they were carrying from one of its buildings to another lies where they fell, as what they had themselves does.
  if (folk && itemsOn) for (const i of piecesOf(ctx, loadBy(key))) lay(ctx, i.id, body.roomId, body);
  ctx.db.npcBody.key.delete(key);
  if (toppling(ctx)) ctx.db.toppled.key.delete(npcKey(key));
  ctx.db.campUnit.key.delete(key);
  if (towns) for (const name of ['folk', 'route', 'watched', ...towns.folk ? ['burden', 'hiring', 'station', 'minding', 'career'] as const : [], ...towns.outposts ? ['posted'] as const : []] as const) ctx.db[name].key.delete(key);
  ctx.db.allegiance.key.delete(npcKey(key));
  ctx.db.aiming.key.delete(npcKey(key));
  ctx.db.loading.key.delete(npcKey(key));
  saveMoves(ctx, npcKey(key), body.roomId, {});
  ctx.db.attack.key.delete(npcKey(key));
  ctx.db.gear.key.delete(npcKey(key));
  forgetBlows(ctx, npcKey(key));
  if (Number(ctx.db.strike.count()) > 0) clearStrikes(ctx, npcKey(key));
}

// The seed a room is on now. Everything asks here, never the pack's list.
function seedOf(ctx:Context, roomId:string):number {
  const kept = ctx.db.roomSeed.roomId.find(roomId);
  if (kept) return seedAs(kept.seed, !!ctx.db.roomNatural.roomId.find(roomId));
  const seed = formerSeedFor(roomId, ctx.db.room.roomId.find(roomId)?.seedIndex ?? 0);
  ctx.db.roomSeed.insert({roomId, seed});
  return seed;
}

// Put a room on one of the pack's seeds. Its chunks belong to the old seed.
function setSeed(ctx:Context, roomId:string, seedIndex:number, seed = seedFor(roomId, seedIndex)) {
  const row = ctx.db.room.roomId.find(roomId), index = row?.seedIndex ?? 0;
  const before = seedOf(ctx, roomId);
  if (index === seedIndex && before === seed) return;
  if (row) ctx.db.room.roomId.update({roomId,seedIndex}); else ctx.db.room.insert({roomId,seedIndex});
  ctx.db.roomSeed.roomId.update({roomId, seed:numberOf(seed)});
  if (isNatural(seed) !== isNatural(before)) { if (isNatural(seed)) ctx.db.roomNatural.insert({roomId}); else ctx.db.roomNatural.roomId.delete(roomId); }
  for (const c of [...ctx.db.chunk.iter()]) if (c.roomId===roomId) ctx.db.chunk.key.delete(c.key);
  for (const n of [...ctx.db.npc.iter()]) if (n.roomId===roomId) dropNpc(ctx, n.key);
}

// All writes, including eviction, share the position transaction. Each room's
// share is four players times nine rows at most.
function update(ctx:Context, roomId:string, budget:number) {
  const seed = seedOf(ctx, roomId);
  const delta = reconcile(roomId,seed,ctx.db.explorer.iter(),ctx.db.chunk.iter(),budget);
  for (const key of delta.remove) ctx.db.chunk.key.delete(key);
  for (const row of delta.add) ctx.db.chunk.insert(row);
  // NPCs follow their chunks: the ones arriving bring theirs, the ones leaving
  // take theirs. A town's people live on wherever the players are, and a likeness or somebody called for their time.
  const current:SpawnRow[] = [...ctx.db.npc.iter()].filter(n=>n.roomId===roomId && !n.spawn.startsWith('town:') && !isLikeness(npcKey(n.key)) && !isCalled(npcKey(n.key))).map(n=>({key:n.spawn,
    chunk:n.chunk,structure:n.structure,point:0,creature:n.creature,stance:n.stance as Stance,health:n.health,x:n.x,z:n.z}));
  const npcs = resident(current, delta.remove, delta.add.map(c=>{
    const [, cx, cz] = c.key.split(':');
    return {key:c.key, spawns:spawnsIn(roomId,seed,Number(cx),Number(cz),c.payload)};
  }));
  for (const spawn of npcs.remove) dropNpc(ctx, roomId+'/'+spawn);
  for (const n of npcs.add)
    ctx.db.npc.insert({key:roomId+'/'+n.key,roomId,spawn:n.key,chunk:n.chunk,creature:n.creature,stance:n.stance,
      structure:n.structure,x:n.x,z:n.z,health:n.health,revision:1});
  syncVistas(ctx, roomId, seed);
}

function join(ctx:Context, roomId:string, asked:string, sequenced:boolean, replace = false) {
  const connection = ctx.connectionId;
  if (!connection || !rooms.includes(roomId) ||
      (asked !== 'host' && asked !== 'join' && asked !== 'resume') ||
      roomId === PLAYTEST && !hasPlaytest(ctx)) throw new SenderError('Invalid survey');
  const prior = ctx.db.explorer.identity.find(ctx.sender);
  if (prior) {
    if (prior.roomId===roomId && prior.connection.isEqual(connection) &&
        (prior.joinId!=='')===sequenced) return;
    // Another connection of this same player. A closed or silent one is let go
    // as if it had disconnected, keeping the player's place; a live one only
    // when this connection asks to replace it. Never anyone else's.
    if (prior.connection.isEqual(connection) || (!replace && alive(ctx, prior)))
      throw new SenderError('Already active');
    depart(ctx, prior);
  }
  // Nobody hosts the playtest room, so nobody can reset it for the others:
  // whoever comes first makes it, and everyone after joins what is there.
  const playtest = roomId === PLAYTEST;
  if (playtest) {
    letGoSilent(ctx);
    if (playtestOver(ctx)) clearPlaytest(ctx);
  }
  if (keptElsewhere(ctx, roomId)) throw new SenderError('Unavailable');
  const intent = !playtest || asked === 'resume' ? asked : ctx.db.roomSeed.roomId.find(roomId) ? 'join' : 'host';
  const count = [...ctx.db.explorer.iter()].filter(p=>p.roomId===roomId).length;
  const now = ctx.timestamp.microsSinceUnixEpoch;
  const saved = ctx.db.lastTile.identity.find(ctx.sender);
  const fresh = saved && saved.roomId===roomId && saved.until > now ? saved : undefined;
  if (count >= maxPlayers || (intent==='resume' ? !fresh : !playtest && (intent==='host') !== (count===0)))
    throw new SenderError('Unavailable');
  if (saved) ctx.db.lastTile.delete(saved);
  // A new host always starts on the pack's first seed for the room: same seed, same world.
  if (intent === 'host') setSeed(ctx, roomId, 0);
  // A resume starts where the player left off. Host and join start at the origin,
  // or beside it with somebody there; where towns keep scores, at a town (arrival),
  // unless they still have a place in the room: nobody gets another by coming again.
  const kept = intent === 'resume' || (intent === 'join' && repute) ? fresh : undefined;
  const start = kept ? {x:kept.x, z:kept.z} : origin;
  const joinId = sequenced ? ctx.newUuidV4().toString() : '';
  ctx.db.explorer.insert({identity:ctx.sender,connection,roomId,...start,nextStep:0n,joinId,processed:0,downUntil:0n,
    readyAt:intent==='host' ? 0n : fresh?.readyAt ?? 0n});
  // A new connection starts its walk sequence again from zero.
  ctx.db.motion.identity.delete(ctx.sender);
  ctx.db.pace.identity.delete(ctx.sender);
  place(ctx, ctx.sender, roomId, start, false);
  ctx.db.pace.insert({identity:ctx.sender, allowance:BUDGET_MICROS, at:now});
  seen(ctx, connection);
  update(ctx,roomId,joinBudget);
  if (intent === 'host') {
    // A new host starts a fresh encounter. Chunks are loaded, so ground is known.
    for (const row of [...ctx.db.lastTile.iter()]) if (row.roomId===roomId) ctx.db.lastTile.delete(row);
    ctx.db.reaction.roomId.delete(roomId);
    ctx.db.entityClock.roomId.delete(roomId);
    clearShots(ctx, roomId);
    clearCamps(ctx, roomId);
    const old = ctx.db.entity.roomId.find(roomId);
    const next = rules.initialEntity(origin, ground(ctx,roomId));
    afresh(ctx, roomId);
    if (next) {
      if (!ground(ctx,roomId).walkable(next.x,next.z) || same(next,origin))
        throw new SenderError('Invalid creature spawn');
      const value = {roomId,x:next.x,z:next.z,health:next.health,revision:(old?.revision ?? 0) + 1};
      if (old) ctx.db.entity.roomId.update(value); else ctx.db.entity.insert(value);
    } else if (old) ctx.db.entity.roomId.delete(roomId);
  }
  const creature = ctx.db.entity.roomId.find(roomId);
  const live = creature?.health ? creature : undefined;
  let at = start;
  // Upstairs in a tower on the same seed: back on that floor (motion y).
  const upstairs = kept && keptFeet(ctx, roomId, kept), town = kept ? undefined : arrival(ctx, roomId, ctx.sender);
  if (town) at = settleIn(ctx, ctx.sender, town);
  else if (upstairs) {
    if (!same(upstairs.at,start)) moveExplorer(ctx, ctx.sender, upstairs.at);
    ctx.db.motion.identity.update({...ctx.db.motion.identity.find(ctx.sender)!, y:upstairs.y});
    at = upstairs.at;
  } else {
    // Someone may stand there now, or the creature, or new ground. Take the nearest free cell.
    const free = placeNear(start, roomFor(ctx, roomId), ground(ctx,roomId));
    if (!free) throw new SenderError('Unavailable');
    if (!same(free,start)) moveExplorer(ctx, ctx.sender, free);
    at = free;
  }
  // What there is to begin with lies where whoever opened the room begins.
  if (intent === 'host') resetGroundItems(ctx, roomId, ground(ctx,roomId), town ? at : origin);
  // A returning player keeps their health, choices and action sequence in the same
  // room, whether they resume or join again. A new host resets the room.
  const back = intent !== 'host' ? fresh : undefined;
  const chosen = {loadout:back?.loadout ?? 0, manualEquipment:back?.manualEquipment ?? false,
                  equipment:back?.equipment ?? ''};
  ctx.db.player.insert({identity:ctx.sender, roomId, ...at, health:back?.health ?? rules.initialPlayerHealth,
    ...chosen, equipment:equip(chosen, at, live), actionSeq:back?.actionSeq ?? 0});
  bringItems(ctx, ctx.sender, roomId);
  if (catalog.size) { told(ctx, ctx.sender, back?.actionSeq ?? 0, ''); use.gives(ctx, playerKey(ctx.sender)); use.comes(ctx, playerKey(ctx.sender)); }
  syncClock(ctx,roomId);
  if (playtest && !ctx.db.playtestClock.roomId.find(roomId))
    ctx.db.playtestClock.insert({scheduledId:0n, scheduledAt:ScheduleAt.interval(PLAYTEST_TICK), roomId});
}

// ---- The playtest room (pack.ts playtest) ----
//
// An ordinary room, but for three things. Opening it never resets it. Nothing
// passes between it and the others: a player is on one side or the other, with
// their gear and their saved place, and each side has its own list of saved
// places. And it clears itself away, once nobody is in it and nobody who left
// can still come back to their place. All that clears it is below, and looks
// at no other room's rows.
const PLAYTEST_TICK = 60_000_000n;
// One module may run in several databases, such as a game's staging and its
// production. SpacetimeDB says which this is, no caller can: the room is only
// in those that the pack names, and an unknown one has none.
const hasPlaytest = (ctx:Context) => playtestDatabases.includes(hexOf(ctx.databaseIdentity));
// Where a stance is kept while its player is away (stance.roomId).
const awayFrom = (roomId:string) => roomId === PLAYTEST ? 'away:'+PLAYTEST : '';
const ofPlaytest = (roomId:string) => roomId === PLAYTEST || roomId === awayFrom(PLAYTEST);

// Whether the sender still has a place or gear on the other side.
function keptElsewhere(ctx:Context, roomId:string):boolean {
  const other = (at:string) => ofPlaytest(at) !== ofPlaytest(roomId), owner = hexOf(ctx.sender);
  const place = ctx.db.lastTile.identity.find(ctx.sender), kept = ctx.db.stance.identity.find(ctx.sender);
  return !!place && place.until > ctx.timestamp.microsSinceUnixEpoch && other(place.roomId) || !!kept && other(kept.roomId) ||
    itemsOn && [...ctx.db.item.iter()].some(i=>i.owner===owner && other(i.roomId));
}

// Players whose connection went quiet without closing leave the room, so it
// neither fills up with them nor stays for their sake.
function letGoSilent(ctx:Context) {
  for (const p of [...ctx.db.explorer.iter()]) if (p.roomId===PLAYTEST && !alive(ctx, p)) depart(ctx, p);
}

const playtestOver = (ctx:Context) => ![...ctx.db.explorer.iter()].some(p=>p.roomId===PLAYTEST) &&
  ![...ctx.db.lastTile.iter()].some(p=>p.roomId===PLAYTEST && p.until > ctx.timestamp.microsSinceUnixEpoch);

// Every row of the room, its players' gear and stances with it.
function clearPlaytest(ctx:Context) {
  for (const n of [...ctx.db.npc.iter()]) if (n.roomId===PLAYTEST) dropNpc(ctx, n.key);
  clearShots(ctx, PLAYTEST);
  clearCamps(ctx, PLAYTEST);
  for (const i of [...ctx.db.item.iter()]) if (i.roomId===PLAYTEST) unmake(ctx, i.id);
  for (const name of ['casting', 'used', 'trap', 'waiting', 'field', 'barrage', 'conjured', 'likeness', 'lured', 'called', 'calledPast', 'riding', 'aiming', 'loading', 'gear', 'gearClock', 'ridable', 'chunk', 'lastTile', 'entity', 'entityBody', 'entityClock', 'reaction', 'room', 'roomSeed', 'roomNatural', 'issued', 'stack', 'stance',
    'npcBody', 'allegiance', 'campUnit', 'strike', 'blow', 'attack', 'attackClock', 'hitState', 'hitForce', 'vista', 'farLand', 'farClock',
    'farNext', 'folk', 'route', 'watched', 'burden', 'hiring', 'station', 'minding', 'posted', 'playtestClock', 'sprint', 'wallrun', 'walljump', 'wallride', 'feather', 'rush', 'momentum', 'toppled',
    'dealing', 'craft', 'facility', 'career', 'townNeed', 'townSpare', 'home', 'homeOwner', 'workStock', 'homeGround', 'paidFor'] as const) {
    const rows = ctx.db[name] as unknown as {iter():Iterable<{roomId:string}>, delete(row:{roomId:string}):boolean};
    for (const row of [...rows.iter()]) if (ofPlaytest(row.roomId)) rows.delete(row);
  }
}

export const playtestTurn = db.reducer({onSchedule:playtestClock}, {clock:playtestClock.rowType}, (ctx,{clock}) => {
  if (ctx.connectionId !== null || !ctx.sender.isEqual(ctx.databaseIdentity))
    throw new SenderError('server timer only');
  if (ctx.db.playtestClock.roomId.find(PLAYTEST)?.scheduledId !== clock.scheduledId) return;
  letGoSilent(ctx);
  if (playtestOver(ctx)) clearPlaytest(ctx);
});

export const joinRoom = db.reducer({roomId:t.string(),intent:t.string()},
  (ctx,{roomId,intent})=>join(ctx,roomId,intent,false));
export const joinRoomV1 = db.reducer({roomId:t.string(),intent:t.string()},
  (ctx,{roomId,intent})=>join(ctx,roomId,intent,true));
// "Play in this tab": this connection takes the player over from another
// connection of theirs that is still live, and resumes where they stand. Only
// the sender's own player changes; the old connection's late disconnect finds
// a different connection bound and leaves it alone.
export const playHere = db.reducer({roomId:t.string()},
  (ctx,{roomId})=>join(ctx,roomId,'resume',false,true));

// A connection in a room that stops sending this for LIVE_MICROS counts as
// gone: the next join by the same player lets it go. Browsers may slow a
// hidden tab's timers to one a minute, so a client sends it every 30 s.
const LIVE_MICROS = 90_000_000n;
function seen(ctx:Context, connection:NonNullable<Context['connectionId']>) {
  const value = {identity:ctx.sender, connection, seenAt:ctx.timestamp.microsSinceUnixEpoch};
  if (ctx.db.presence.identity.find(ctx.sender)) ctx.db.presence.identity.update(value);
  else ctx.db.presence.insert(value);
}
function alive(ctx:Context, p:Explorer):boolean {
  const last = ctx.db.presence.identity.find(p.identity);
  return !!last && last.connection.isEqual(p.connection) &&
    ctx.timestamp.microsSinceUnixEpoch - last.seenAt < LIVE_MICROS;
}
// 'Replaced': another connection now plays this player ("Play in this tab").
export const heartbeat = db.reducer({}, ctx=>{
  const p = ctx.db.explorer.identity.find(ctx.sender);
  if (!p || !ctx.connectionId) throw new SenderError('Not in a room');
  if (!p.connection.isEqual(ctx.connectionId)) throw new SenderError('Replaced');
  seen(ctx, ctx.connectionId);
});

function step(ctx:Context, dx:number, dy:number, input?:{joinId:string,sequence:number}) {
  const p = ctx.db.explorer.identity.find(ctx.sender);
  const now = ctx.timestamp.microsSinceUnixEpoch;
  if (!p || !ctx.connectionId || !p.connection.isEqual(ctx.connectionId) ||
      !Number.isInteger(dx) || !Number.isInteger(dy) ||
      Math.abs(dx)+Math.abs(dy)!==1) throw new SenderError('Invalid step');
  if (input ? (!p.joinId || input.joinId!==p.joinId || p.processed===0xffffffff ||
               input.sequence!==p.processed+1) : p.joinId!=='')
    throw new SenderError('Invalid survey sequence');

  // A refused but well-formed V1 input is consumed, not a failed transaction.
  // Only gameplay refusals take this path; storage/catalog errors still abort.
  const processed = input ? input.sequence : p.processed;
  const refuse = (reason:string) => {
    if (!input) throw new SenderError(reason);
    ctx.db.explorer.identity.update({...p,processed});
  };
  if (now<p.nextStep) return refuse('Invalid step');
  const x=p.x+dx, z=p.z+dy;
  // Leave room for the full interest window and overlap halo.
  if (Math.max(Math.abs(x),Math.abs(z)) > 9_999_800) return refuse('Survey limit');
  // The current radius includes every possible owner of a blocking footprint
  // at the next cardinal step, including children over a chunk boundary.
  for (const c of windowFor(p))
    if (blocked(payloadAt(ctx, c.key)!,x,z)) return refuse('Blocked cell');
  if (towns && builtOver(columnsFor(ctx, p.roomId))(x, z)) return refuse('Blocked cell');
  const slopes = slopesFor(ctx, p.roomId);
  if (slopes && bars(slopes, columnsFor(ctx, p.roomId), sceneOf(ctx, p.roomId).solid, 0, p.x, p.z, x, z)) return refuse('Blocked cell');
  const self = ctx.db.player.identity.find(ctx.sender)!;
  if (!self.health || knockedDown(p, now)) return refuse('Downed');
  const creature = ctx.db.entity.roomId.find(p.roomId);
  const live = creature?.health ? creature : undefined;
  if (!passes(ctx, playerCharacter(ctx, self), {x,z})) return refuse('Blocked cell');
  ctx.db.explorer.identity.update({...p,x,z,processed,nextStep:now+100000n});
  ctx.db.player.identity.update({...self,x,z,equipment:equip(self,{x,z},live)});
  place(ctx, ctx.sender, p.roomId, {x,z}, false);
  if (Math.floor(x/size)!==Math.floor(p.x/size) || Math.floor(z/size)!==Math.floor(p.z/size))
    update(ctx,p.roomId,crossingBudget);
  else followView(ctx, p.roomId, ctx.sender, {x,z});
}

// A person's walk input: one tick of continuous walking (walk.ts), done as any
// character's is (perform). What is theirs alone is checked here: the bound
// connection, the input's order and the time budget. A refused input (downed,
// over the time budget) is still consumed, so the client's replay stays in
// order.
// stepIntent (act set) also jumps and crouches (walk.ts move); its input may
// be still. walkIntent is the same tick with nothing held.
function walk(ctx:Context, sequence:number, mx:number, mz:number, act?:number) {
  const p = ctx.db.explorer.identity.find(ctx.sender);
  const input = act === undefined ? validInput(mx, mz) :
    validAct(act) && Number.isInteger(mx) && Number.isInteger(mz) && Math.abs(mx) <= INPUT_SCALE && Math.abs(mz) <= INPUT_SCALE;
  if (!p || !ctx.connectionId || !p.connection.isEqual(ctx.connectionId) ||
      !Number.isInteger(sequence) || !input) throw new SenderError('Invalid walk');
  const m = ctx.db.motion.identity.find(ctx.sender);
  const budget = ctx.db.pace.identity.find(ctx.sender);
  if (!m || !budget) throw new SenderError('Invalid walk');
  // Inputs arrive in order on one connection; an old one is ignored.
  if (sequence <= m.sequence) return;
  const now = ctx.timestamp.microsSinceUnixEpoch;
  const allowance = refill(budget.allowance, now - budget.at);
  ctx.db.motion.identity.update({...m, sequence});
  const self = playerCharacter(ctx, ctx.db.player.identity.find(ctx.sender)!);
  const walks = allowance >= TICK_MICROS && canWalk(self, now);
  ctx.db.pace.identity.update({...budget, allowance:walks ? allowance - TICK_MICROS : allowance, at:now});
  if (walks) perform(ctx, self, {act:'walk', mx, mz, bits:act});
}

export const moveIntent = db.reducer({dx:t.i32(),dy:t.i32()}, (ctx,{dx,dy})=>step(ctx,dx,dy));
export const moveIntentV1 = db.reducer({joinId:t.string(),sequence:t.u32(),dx:t.i32(),dy:t.i32()},
  (ctx,input)=>step(ctx,input.dx,input.dy,input));
export const walkIntent = db.reducer({sequence:t.u32(),mx:t.i32(),mz:t.i32()},
  (ctx,{sequence,mx,mz})=>walk(ctx,sequence,mx,mz));
// One tick that may also jump (act 1, the tick it is pressed), crouch
// (act 2, while held, on the ground), mantle (act 4, every tick jump is held) and sprint
// (act 8, every tick sprint is held while moving); mx and mz may both be 0,
// for a tick in the air or crouching in place. A jump off a ledge it hangs
// from also says where the walker looks, at most one of: along the ledge to
// +x or +z (act 16), to -x or -z (act 32), or away from it (act 64).
export const stepIntent = db.reducer({sequence:t.u32(),mx:t.i32(),mz:t.i32(),act:t.u8()},
  (ctx,{sequence,mx,mz,act})=>walk(ctx,sequence,mx,mz,act));

// Only the connection bound to the player removes them. A late disconnect
// from a connection that was let go or replaced finds another one bound.
export const leave = db.clientDisconnected(ctx=>{
  const p = ctx.db.explorer.identity.find(ctx.sender);
  if (!p || !ctx.connectionId || !p.connection.isEqual(ctx.connectionId)) return;
  depart(ctx, p);
});

// A player's connection leaves the room: they keep their place for ten minutes.
function depart(ctx:Context, p:Explorer) {
  const who = p.identity;
  const self = ctx.db.player.identity.find(who);
  const feet = ctx.db.motion.identity.find(who)?.y ?? 0;
  letGo(ctx, playerKey(who));
  ctx.db.aiming.key.delete(playerKey(who));
  ctx.db.loading.key.delete(playerKey(who));
  if (catalog.size) { use.left(ctx, playerKey(who)); ctx.db.lastUse.identity.delete(who); }
  ctx.db.dealing.key.delete(playerKey(who));
  ctx.db.explorer.identity.delete(who);
  ctx.db.player.identity.delete(who);
  ctx.db.motion.identity.delete(who);
  saveMoves(ctx, playerKey(who), p.roomId, {});
  ctx.db.pace.identity.delete(who);
  ctx.db.swing.identity.delete(who);
  ctx.db.block.identity.delete(who);
  ctx.db.guard.identity.delete(who);
  if (Number(ctx.db.strike.count()) > 0) clearStrikes(ctx, hexOf(who));
  forgetBlows(ctx, playerKey(who));
  ctx.db.presence.identity.delete(who);
  if (Number(ctx.db.attack.count()) > 0) ctx.db.attack.key.delete(playerKey(who));
  // Hands that are busy stay so until they are done, here or back in a room.
  if (!handsBusy(ctx, playerKey(who))) ctx.db.gear.key.delete(playerKey(who));
  forgetHit(ctx, who);
  if (self) remember(ctx, self, p.readyAt, feet);
  if (itemsOn) {
    // Worn items leave with the player and come back when they return.
    const owner = hexOf(who);
    for (const i of [...ctx.db.item.iter()]) if (i.owner===owner && i.scope===i.roomId)
      putItem(ctx, {...i, scope:'away:'+owner});
    const s = ctx.db.stance.identity.find(who);
    if (s) ctx.db.stance.identity.update({...s, roomId:awayFrom(p.roomId)});
  }
  const pending = ctx.db.reaction.roomId.find(p.roomId);
  if (pending && !inRoom(ctx,p.roomId).some(q=>q.identity.isEqual(pending.target))) {
    ctx.db.reaction.roomId.delete(p.roomId);
    dropAttack(ctx, creatureKey(p.roomId));
  }
  update(ctx,p.roomId,0);
  forgetGrudges(ctx, p.roomId);
  syncClock(ctx,p.roomId);
}

export const myChunks = db.view({name:'my_chunks',public:true},t.array(t.row('VisibleChunk',row())),ctx=>{
  const p = ctx.db.explorer.identity.find(ctx.sender);
  if (!p) return [];
  return windowFor(p).map(c=>ctx.db.chunk.key.find(c.key)!);
});

export const myPosition = db.view({name:'my_position',public:true},
  t.array(t.row('SurveyPosition',{roomId:t.string(),x:t.i32(),z:t.i32()})),ctx=>{
    const p = ctx.db.explorer.identity.find(ctx.sender);
    return p ? [{roomId:p.roomId,x:p.x,z:p.z}] : [];
  });

// Views are sender-scoped. Consumers must match the bound connection and join.
export const myPositionV1 = db.view({name:'my_position_v1',public:true},
  t.array(t.row('SurveyPositionV1',{roomId:t.string(),connection:t.connectionId(),
    joinId:t.string(),processed:t.u32(),x:t.i32(),z:t.i32()})),ctx=>{
    const p = ctx.db.explorer.identity.find(ctx.sender);
    if (!p?.joinId) return [];
    const {roomId,connection,joinId,processed,x,z} = p;
    return [{roomId,connection,joinId,processed,x,z}];
  });

// The creature's turn. It does nothing while it reels from a hit or winds up.
// A counter without a wind-up lands now; else it may walk one cell, to the
// middle of the next one (rules.entityStep says which). Never both in one turn.
// It goes there as anybody walks (stride), which stops it at whoever is in the way.
const CREATURE_TICKS = 20, CREATURE_WALK = 8;
export const entityTurn = db.reducer({onSchedule:entityClock}, {clock:entityClock.rowType}, (ctx,{clock}) => {
  if (ctx.connectionId !== null || !ctx.sender.isEqual(ctx.databaseIdentity))
    throw new SenderError('server timer only');
  const {roomId} = clock;
  if (ctx.db.entityClock.roomId.find(roomId)?.scheduledId !== clock.scheduledId) return;
  const c = characterOf(ctx, creatureKey(roomId));
  const players = inRoom(ctx,roomId);
  if (!c?.health || !players.length) return;
  if (checked(ctx, c.key)) return;
  // Somebody's doing has it in the air: the camps' clock brings it down (comeDown).
  if (falling(ctx, c.key)) return;
  const g = ground(ctx,roomId), scene = sceneOf(ctx, roomId, true);
  // One from before it had a body gets it on its first turn, where it stands.
  if (!keptBody(ctx, {roomId, x:c.x, z:c.z})) saveBody(ctx, c, {...c.body!, y:other(scene.columns, c.key, c, c.body).y});
  const armed = ctx.db.reaction.roomId.find(roomId);
  if (armed) {
    if (ctx.timestamp.microsSinceUnixEpoch <= armed.armedAt) return;
    const intent = counter(ctx, c, g);
    if (intent) { perform(ctx, c, intent); return; }
    ctx.db.reaction.roomId.delete(roomId);
  }
  if (part(ctx, c, CREATURE_WALK, scene)) return;
  const dest = c.body?.vy ? undefined : rules.entityStep({x:c.x,z:c.z}, huntedBy(ctx, c, players, scene.world).map(({x,z})=>({x,z})), g);
  const goes = dest && Math.abs(dest.x-c.x)+Math.abs(dest.z-c.z)===1 && g.walkable(dest.x,dest.z) &&
    roomFor(ctx, roomId, c.key, scene.crowd)(dest);
  let left = goes ? CREATURE_WALK : 0;
  const {slippery} = waysOf(ctx, c.key);
  stride(ctx, c, CREATURE_TICKS, b => {
    if (b.vy) return {mx:0, mz:0, bits:0};
    if (left-- <= 0) return slippery && b.speed ? {mx:0, mz:0, bits:0} : undefined;
    const {mx, mz} = steer(b, [{...dest!, y:b.y, move:'walk'}], 0);
    return mx || mz ? {mx, mz, bits:0} : undefined;
  }, scene);
});

// ---- The creature's mind ----
// Its policy, as think is the camps': whom it goes after and when. It fights
// only to answer a hit: the reaction row is the player it is set on, one at a
// time, until its blow at them is spent or it is interrupted.

// It took a hit and lived. Reeling, it forgets whom it was set on. Otherwise a
// wound sets it on the player who dealt it, if the game's counter would reach
// them from where it stood (c, as it was before the hit). With a wind-up it
// swings at once, so the room sees the tell now; without, on its next turn.
function provoked(ctx:Context, c:Actor, wounded:boolean, reacting:boolean, by:HitBy, g:Ground) {
  const {roomId} = c;
  if (reacting) { ctx.db.reaction.roomId.delete(roomId); return; }
  const from = wounded && rules.turnMicros > 0n ? playerOf(ctx, by.who) : undefined, foe = from && playerCharacter(ctx, from);
  if (foe?.roomId !== roomId || rules.counterDamage(c, nextCell(c, foe), g) <= 0 || ctx.db.reaction.roomId.find(roomId)) return;
  const world = arrowWorld(ctx, roomId);
  if (!canSee(world, c, targetOf(world, foe))) return;
  ctx.db.reaction.insert({roomId, target:foe.identity!, armedAt:ctx.timestamp.microsSinceUnixEpoch});
  if (counterWindup <= 0n) return;
  const now = characterOf(ctx, c.key)!;
  perform(ctx, now, swingToward(now, foe));
}

// What it wants to do about the player it is set on, now its turn has come:
// swing, if the game's counter still reaches them.
function counter(ctx:Context, c:Actor, g:Ground):Intent | undefined {
  const foe = setOn(ctx, c);
  return foe && rules.counterDamage(c, nextCell(c, foe), g) > 0 ? swingToward(c, foe) : undefined;
}
const swingToward = (c:Actor, foe:Actor):Intent => {
  const way = toward(spot(c), spot(foe));
  return {act:'swing', ax:Math.round((way?.x ?? 0)*AIM), az:Math.round((way?.z ?? 0)*AIM), press:counterWindup > 0n};
};
// The game's rules for the two go by cells (counterDamage, primaryAction), and
// were written when its cell was its own. Now somebody can be up against it, or on
// its head, with their middle in that same cell: they count as in the next one on
// their side.
function nextCell<T extends Actor>(c:Actor, foe:T):T {
  if (!same(c, foe) || Math.abs((c.body?.y ?? 0) - (foe.body?.y ?? 0)) > BODY + 0.1) return foe;
  const a = spot(c), b = spot(foe), dx = b.x-a.x, dz = b.z-a.z;
  return Math.abs(dx) >= Math.abs(dz) ? {...foe, x:c.x + (dx < 0 ? -1 : 1)} : {...foe, z:c.z + (dz < 0 ? -1 : 1)};
}
// The player it is set on, if they are still here and up.
function setOn(ctx:Context, c:Actor):Actor | undefined {
  const armed = ctx.db.reaction.roomId.find(c.roomId);
  const p = armed && ctx.db.player.identity.find(armed.target);
  return p?.roomId === c.roomId && p.health && !(catalog.size && use.forgot(ctx, c.key, playerKey(p.identity))) ? playerCharacter(ctx, p) : undefined;
}

// One sequence stream per player. Choice zero is the primary action; other
// choices pick a loadout, then equipment, or ask the game for an encounter step.
export const actionIntent = db.reducer({sequence:t.u32(), choice:t.u32()}, (ctx,{sequence,choice}) => {
  const actor = ctx.db.player.identity.find(ctx.sender);
  const lease = ctx.db.explorer.identity.find(ctx.sender);
  if (!actor || !lease || !ctx.connectionId || !lease.connection.isEqual(ctx.connectionId))
    throw new SenderError('Not an active player');
  if (sequence !== actor.actionSeq + 1) return;
  const {roomId} = actor;
  const request = choice ? rules.encounterRequest?.(choice) : undefined;
  if (request === 'world') { nextWorld(ctx, roomId, actor, sequence); return; }
  const current = ctx.db.entity.roomId.find(roomId);
  if (!current) return;
  const g = ground(ctx,roomId);
  if (request === 'recover') {
    if (actor.health) return;
    const town = arrival(ctx, roomId, actor.identity);
    // They may have gone down anywhere, with nobody near the origin.
    const point = town ? {x:town.x, z:town.z} : freeCell(origin, roomFor(ctx, roomId, playerKey(actor.identity)), ground(ctx, roomId, true));
    if (!point) return;
    ctx.db.player.identity.update({...actor,...point,equipment:equip(actor,point,current.health ? current : undefined),
      health:rules.initialPlayerHealth,actionSeq:sequence});
    forgetHit(ctx, actor.identity);
    if (town) settleIn(ctx, actor.identity, town); else moveExplorer(ctx,actor.identity,point,joinBudget);
    syncClock(ctx,roomId);
    return;
  }
  if (!actor.health) return;
  if (request === 'next') {
    if (current.health) return;
    const players = inRoom(ctx,roomId);
    const next = rules.nextEntity
      ? rules.nextEntity(origin, {x:actor.x,z:actor.z}, players.map(({x,z})=>({x,z})), g)
      : rules.initialEntity(origin, g);
    if (!next?.health || !g.walkable(next.x,next.z)) return;
    const point = freeCell(next, roomFor(ctx, roomId), g);
    if (!point) return;
    // Replace only the defeated creature. Never heal the room or reset anyone's recovery.
    ctx.db.reaction.roomId.delete(roomId);
    dropAttack(ctx, creatureKey(roomId));
    calm(ctx, creatureKey(roomId));
    afresh(ctx, roomId);
    ctx.db.entity.roomId.update({...current,...point,health:next.health,revision:current.revision+1});
    for (const p of players) {
      const actionSeq = p.identity.isEqual(actor.identity) ? sequence : p.actionSeq;
      const equipment = p.health ? equip(p,p,point) : p.equipment;
      if (actionSeq !== p.actionSeq || equipment !== p.equipment)
        ctx.db.player.identity.update({...p,equipment,actionSeq});
    }
    syncClock(ctx,roomId);
    return;
  }
  if (!current.health) return;
  if (choice) {
    if (rules.kitsOnly) return; // no loadout or equipment choices
    if (!actor.loadout) {
      if (!rules.validLoadout(choice)) return;
      ctx.db.player.identity.update({...actor,loadout:choice,
        equipment:rules.equipmentFor(choice,actor,current),actionSeq:sequence});
      bears(ctx, playerKey(actor.identity));
    } else {
      const equipment = rules.selectEquipment(actor.loadout, choice);
      if (!equipment || (actor.manualEquipment && equipment === actor.equipment)) return;
      ctx.db.player.identity.update({...actor,equipment,manualEquipment:true,actionSeq:sequence});
      bears(ctx, playerKey(actor.identity));
    }
    return; // selection never spends or resets attack recovery
  }
  // A drawn main-hand weapon is used as it is; otherwise the loadout's
  // equipment, unless the game's weapons come only from kits.
  const weapon = wielded(ctx, actor.identity);
  if (!weapon && (rules.kitsOnly || !actor.loadout)) return;
  ctx.db.player.identity.update({...actor,actionSeq:sequence});
  const now = ctx.timestamp.microsSinceUnixEpoch;
  if (now < lease.readyAt || winded(ctx, playerKey(actor.identity))) return;
  const {x, z} = nextCell(creatureCharacter(ctx, current), playerCharacter(ctx, actor));
  const hit = rules.primaryAction({...actor, x, z, ...(weapon ? {equipment:weapon} : {})}, current, g);
  const {health, cooldownMicros} = typeof hit === 'number' ? {health:hit, cooldownMicros:0n} : hit;
  if (health === current.health) return;
  if (cooldownMicros > 0n) ctx.db.explorer.identity.update({...lease,readyAt:now+cooldownMicros});
  hitCharacter(ctx, creatureCharacter(ctx, current), current.health - health, g,
    {who:playerKey(actor.identity), impact:holding(ctx, actor.identity)?.impact ?? 0, cause:'swing', weapon:weapon ?? actor.equipment, from:standing(ctx, actor)});
});

type Creature = NonNullable<ReturnType<Context['db']['entity']['roomId']['find']>>;
// How a hit landed, for its reaction roll (impact.ts): the attack's Impact,
// who landed it (a character's key) and with what, and where it came from. fells:
// it knocks the target down whatever it takes, straight down (somebody landed on
// it). push: somebody was thrown against it, and this is what is left of that.
export type HitBy = {who:string, impact:number, cause:Cause, weapon:string, from:{x:number, z:number}, steady?:boolean, fells?:boolean, push?:Push,
  /** An artifact did it by itself: it sets off no other. */ quiet?:boolean,
  /** What it had a while longer for is over (uses.ts falls): nothing is in the way of that. */ ends?:boolean,
  /** Cells above the target's feet that it landed at, when that is known: whether it is the rider's alone (ridables.ts exposed). */ over?:number,
  /** It costs that much health, whatever would take a part of a hit of their own: one they took for somebody else (uses.ts takenFor). */ sure?:boolean,
  /** Only madness had it land, there or on whoever was thrown against this one (astray). */ strays?:boolean};

// The state a hit target is in now (impact.ts active).
function reactionOf(ctx:Context, key:string):State {
  const row = ctx.db.hitState.key.find(key);
  return active(row, ctx.timestamp.microsSinceUnixEpoch);
}
/** What is on somebody that changes how it moves. */
const NO_WAYS:Ways = {};
const waysOf = (ctx:Context, key:string):Ways => catalog.size ? use.ways(ctx, key) : NO_WAYS;
/** Whether it can't do anything just now: flinching, staggered, knocked down or asleep. */
const stunned = (ctx:Context, key:string) => reactionOf(ctx, key) !== 'normal' || catalog.size > 0 && use.asleep(ctx, key);
/** One the server walks goes nowhere while it reels or strikes: not on what it still had of its last steps either, then or afterwards. Whether that is so. */
function checked(ctx:Context, key:string):boolean {
  if (!stunned(ctx, key) && !pendingAttack(ctx, key)) return false;
  if (Number(ctx.db.momentum.count())) ctx.db.momentum.key.delete(key);
  return true;
}
const creatureKey = (roomId:string) => 'creature:'+roomId;
const playerKey = (identity:Player['identity']) => 'player:'+hexOf(identity);
const npcKey = (key:string) => 'npc:'+key;
// What follows the kind in a key: a player's identity in hex, an NPC's row key
// or the creature's room.
const whoOf = (key:string) => key.slice(key.indexOf(':') + 1);
// How strike, block and hit rows name an attacker: a player by their identity
// in hex, as they always have, an NPC by its key, the creature by ''. Shots and
// strike rows name a target by its key, and the room's one creature by
// 'creature': a shot in flight keeps whom it met under that name (flight.struck),
// so it must stay the same across an update.
const byOf = (key:string) => key.startsWith('player:') ? whoOf(key) : key.startsWith('creature:') ? '' : key;
const targetName = (key:string) => key.startsWith('creature:') ? 'creature' : key;
const targetNamed = (ctx:Context, roomId:string, name:string) => characterOf(ctx, name === 'creature' ? creatureKey(roomId) : name);
// Clear a player's reaction (left, downed or recovered). Most of the time
// nobody is reacting, so an empty table needs no lookup.
function forgetHit(ctx:Context, identity:Player['identity']) {
  calm(ctx, playerKey(identity));
}
// Knocked down: no walking or steps until it ends (actions wait on readyAt).
const knockedDown = (lease:{downUntil?:bigint}, now:bigint) => (lease.downUntil ?? 0n) > now;

// It is out of whatever it was reeling from: dead, or gone.
function calm(ctx:Context, key:string) {
  if (!Number(ctx.db.hitState.count())) return;
  ctx.db.hitState.key.delete(key);
  ctx.db.hitForce.key.delete(key);
}

// Roll a surviving character's reaction to a hit it just took (damage off health
// it had before), and apply what it does: every reaction interrupts (its attack
// is dropped and it can't start another), a stagger throws it back a cell, a
// knockdown further, and puts it down (no walking, no turns). Whoever is thrown
// against it hits as hard as they still were going, and nothing is rolled.
// Returns whether it is reacting now. The roll is the server's (ctx.random).
function react(ctx:Context, target:Actor, damage:number, before:number, by:HitBy, g:Ground):boolean {
  const now = ctx.timestamp.microsSinceUnixEpoch, {key, roomId} = target, {push} = by;
  // Whoever is steadfast staggers at most, where they stand.
  const firm = catalog.size > 0 && use.has(ctx, key, 'steadfast');
  if (firm && (push || by.fells)) return reactionOf(ctx, key) !== 'normal';
  const odds = push ? undefined : checkOdds(rules.reactionOdds?.({ratio:ratio(damage, before), impact:by.impact, damage, health:before,
    cause:by.cause, weapon:by.weapon}));
  const row = ctx.db.hitState.key.find(key), hard = ctx.db.hitForce.key.find(key);
  const was = row && {...row, force:hard?.until === row.until ? hard.force : undefined};
  const force = () => { const n = forceOf(odds ? roll(odds, ctx.random()) : 'none', by.impact); return firm ? Math.min(DOWN - 1, n) : n; };
  const next = push ? atLeast(was, now, harmOf(push.cells) + 1, durations) : by.fells ? atLeast(was, now, DOWN, durations)
    : apply(was, now, force(), durations);
  if (next.changed) {
    const value = {key, roomId, target:target.kind, who:whoOf(key),
      by:byOf(by.who), state:next.state, cause:by.cause, seq:((row?.seq ?? 0) + 1)>>>0,
      duration:next.until - now, fromX:by.from.x, fromZ:by.from.z, until:next.until};
    if (row) ctx.db.hitState.key.update(value); else ctx.db.hitState.insert(value);
    const kept = {key, roomId, until:next.until, force:next.force};
    if (hard) ctx.db.hitForce.key.update(kept); else if (next.force > DOWN) ctx.db.hitForce.insert(kept);
    // It can't act until the reaction ends, nor walk while knocked down. With
    // melee blocking on (meleeBlockArc), any reaction also breaks a raised guard:
    // the shield drops, and setBlocking and setGuard refuse to raise it again
    // until the reaction is over. (A strike the shield took rolls no reaction.)
    // It interrupts a readied or released attack too: nothing stale lands.
    dropAttack(ctx, key);
    const p = target.kind === 'player' && blockArc ? playerOf(ctx, key) : undefined;
    if (p && ctx.db.stance.identity.find(p.identity)?.blocking) refreshStance(ctx, p.identity, p.roomId, {blocking:false});
    const c = characterOf(ctx, key);
    if (c) delay(ctx, c, c.readyAt < next.until ? next.until : c.readyAt, putsDown(next.state) ? next.until : c.downUntil);
  }
  // Last, as it may hurt it again, and others.
  if (push) fling(ctx, key, push, by);
  else if (next.changed && !by.fells && !firm && cellsOf(next.force)) {
    const c = characterOf(ctx, key), at = c && spot(c);
    if (at) fling(ctx, key, {cells:cellsOf(next.force), way:wayOff(by.from.x, by.from.z, at.x, at.z), met:new Set()}, by);
  }
  return next.state !== 'normal';
}

// Whoever was thrown in this call, for a crowd counted before it (bodiesNear).
const thrown = new WeakMap<Context, Set<string>>();
// Throw a character back (knockback.ts).
const flung:Parameters<typeof knockback>[0] = {characterOf, sceneOf, bodiesNear,
  hit:(ctx, c, damage, by) => { hitCharacter(ctx, c, damage, ground(ctx, c.roomId), by); },
  fixed:(ctx, c) => !c.body || bracedUnder(ctx, c),
  put(ctx, c, at) {
    saveBody(ctx, c, {...at, grip:at.grip ?? 0});
    if (!thrown.has(ctx)) thrown.set(ctx, new Set());
    thrown.get(ctx)!.add(c.key);
    // To the player's client, somewhere it didn't walk to.
    const m = c.identity && ctx.db.motion.identity.find(c.identity);
    if (m) ctx.db.motion.identity.update({...m, jump:(m.jump+1)>>>0});
  },
  drop(ctx, key, who) {
    const c = characterOf(ctx, key)!, row = {key, roomId:c.roomId, who};
    if (ctx.db.toppled.key.find(key)) ctx.db.toppled.key.update(row); else ctx.db.toppled.insert(row);
    // From here the camps' clock has them (comeDown). In a room without one they are down at once.
    if (!ctx.db.campClock.roomId.find(c.roomId)) stride(ctx, c, 600, b => b.vy ? {mx:0, mz:0, bits:0} : undefined, sceneOf(ctx, c.roomId, true), true);
  },
  smash(ctx, by, at, blows) {
    const done = people.smash(ctx, by, at, blows), town = done && ctx.db.townWork.key.find(at.work);
    if (done && town) wronged(ctx, town.roomId, done.town, by.key);
    return done;
  }};
const fling = knockback(flung);
// Whether nothing throws it: not whoever is steadfast, but by their own doing.
const stays = (ctx:Context, key:string, by:string) => key !== by && catalog.size > 0 && use.has(ctx, key, 'steadfast');

// ---- Characters (character.ts) ----
// Players, NPCs and the room's creature behind one model. These adapters are
// the only place that knows which rows a character is kept in: a player in
// player, explorer, motion and their items, as saves and clients have them; an
// NPC in npc and npc_body; the creature in entity. Everything a character does
// goes through perform() below them, but for the creature's step (entityTurn).

// A character with, for a player, the identity their rows are kept under.
export type Actor = Character & {identity?:Player['identity']};
const playerRowOf = (ctx:Context, c:Actor) => c.identity && ctx.db.player.identity.find(c.identity) || undefined;
const playerOf = (ctx:Context, key:string):Player | undefined =>
  key.startsWith('player:') ? [...ctx.db.player.iter()].find(p=>playerKey(p.identity) === key) : undefined;

function factionOf(ctx:Reading, key:string, roomId:string):string {
  const row = Number(ctx.db.allegiance.count()) ? ctx.db.allegiance.key.find(key) : undefined;
  return row?.roomId === roomId ? row.faction : '';
}

// The wallrun ticks a character has used since it last stood on stable ground.
const wallranOf = (ctx:Reading, key:string) => Number(ctx.db.wallrun.count()) ? ctx.db.wallrun.key.find(key)?.used ?? 0 : 0;
const kickOf = (ctx:Reading, key:string) => Number(ctx.db.walljump.count()) ? ctx.db.walljump.key.find(key)?.kick ?? 0 : 0;
const ridesOf = (ctx:Reading, key:string) => Number(ctx.db.wallride.count()) ? ctx.db.wallride.key.find(key)?.ride ?? 0 : 0;
function saveRide(ctx:Context, key:string, roomId:string, ride:number) {
  if (ride === ridesOf(ctx, key)) return;
  if (!ride) ctx.db.wallride.key.delete(key);
  else if (ctx.db.wallride.key.find(key)) ctx.db.wallride.key.update({key, roomId, ride});
  else ctx.db.wallride.insert({key, roomId, ride});
}
const featheredOf = (ctx:Reading, key:string) => Number(ctx.db.feather.count()) ? ctx.db.feather.key.find(key)?.used ?? 0 : 0;
// A sprint the server has heard nothing of for as long as a client may be
// behind (BUDGET_MICROS) is over: standing still doesn't keep its speed.
function rushOf(ctx:Reading & {timestamp?:Context['timestamp']}, key:string):{pace?:number, way?:number} {
  const row = Number(ctx.db.rush.count()) ? ctx.db.rush.key.find(key) : undefined;
  return row && !(ctx.timestamp && ctx.timestamp.microsSinceUnixEpoch - row.at > BUDGET_MICROS) ? {pace:row.pace, way:row.way} : {};
}
// And so is how fast it last went.
function momentumOf(ctx:Reading & {timestamp?:Context['timestamp']}, key:string):{speed?:number, course?:number} {
  const row = Number(ctx.db.momentum.count()) ? ctx.db.momentum.key.find(key) : undefined;
  return row && !(ctx.timestamp && ctx.timestamp.microsSinceUnixEpoch - row.at > BUDGET_MICROS) ? {speed:row.speed, course:row.course} : {};
}
// What a character's last tick leaves for its next, apart from where it is.
type Moves = Pick<Body, 'wallran' | 'kick' | 'ride' | 'feathered' | 'pace' | 'way' | 'speed' | 'course'>;
const movesOf = (ctx:Context, key:string):Moves => ({wallran:wallranOf(ctx, key), kick:kickOf(ctx, key), ride:ridesOf(ctx, key), feathered:featheredOf(ctx, key), ...rushOf(ctx, key), ...momentumOf(ctx, key)});
function saveMoves(ctx:Context, key:string, roomId:string, {wallran: used = 0, kick = 0, ride = 0, feathered = 0, pace = 0, way = 0, speed = 0, course = 0}:Moves) {
  saveRide(ctx, key, roomId, ride);
  const running = Number(ctx.db.rush.count()) ? ctx.db.rush.key.find(key) : undefined, at = ctx.timestamp.microsSinceUnixEpoch;
  if (!pace) { if (running) ctx.db.rush.key.delete(key); }
  else if (running) ctx.db.rush.key.update({key, roomId, pace, way, at});
  else ctx.db.rush.insert({key, roomId, pace, way, at});
  const moving = Number(ctx.db.momentum.count()) ? ctx.db.momentum.key.find(key) : undefined;
  if (!speed) { if (moving) ctx.db.momentum.key.delete(key); }
  else if (moving) ctx.db.momentum.key.update({key, roomId, speed, course, at});
  else ctx.db.momentum.insert({key, roomId, speed, course, at});
  if (kick !== kickOf(ctx, key)) {
    if (!kick) ctx.db.walljump.key.delete(key);
    else if (ctx.db.walljump.key.find(key)) ctx.db.walljump.key.update({key, roomId, kick});
    else ctx.db.walljump.insert({key, roomId, kick});
  }
  if (feathered !== featheredOf(ctx, key)) {
    if (!feathered) ctx.db.feather.key.delete(key);
    else if (ctx.db.feather.key.find(key)) ctx.db.feather.key.update({key, roomId, used:feathered});
    else ctx.db.feather.insert({key, roomId, used:feathered});
  }
  if (used === wallranOf(ctx, key)) return;
  if (!used) ctx.db.wallrun.key.delete(key);
  else if (ctx.db.wallrun.key.find(key)) ctx.db.wallrun.key.update({key, roomId, used});
  else ctx.db.wallrun.insert({key, roomId, used});
}

function playerCharacter(ctx:Context, p:Player):Actor {
  const key = playerKey(p.identity), {roomId} = p;
  const m = ctx.db.motion.identity.find(p.identity), lease = ctx.db.explorer.identity.find(p.identity), up = mountOf(ctx, key);
  return {key, identity:p.identity, kind:'player', roomId, name:p.equipment, stance:'player', x:p.x, z:p.z, health:p.health, tall:up?.kind.tall, mount:up?.row.key,
    body:m && m.roomId === roomId ? {x:m.x, z:m.z, y:m.y, vy:m.vy, crouch:m.crouch, grip:m.grip, ...movesOf(ctx, key)} : undefined,
    skills:playerSkills, readyAt:lease?.readyAt ?? 0n, downUntil:lease?.downUntil ?? 0n, faction:factionOf(ctx, key, roomId), sparing:false};
}

// How tall those who ride are, by the name clients draw them under.
const mounted = new Map((towns?.towns ?? []).flatMap(t => t.units.flatMap(u => { const up = saddled(u); return up ? [[u.creature, up.tall] as [string, number]] : []; })));
function npcCharacter(ctx:Context, n:Npc):Actor {
  const key = npcKey(n.key), {roomId} = n;
  const b = Number(ctx.db.npcBody.count()) ? ctx.db.npcBody.key.find(n.key) : undefined, up = mountOf(ctx, key);
  const likenessOf = drawn.ofWhom(ctx, key);
  return {key, kind:'npc', roomId, name:n.creature, stance:n.stance, x:n.x, z:n.z, health:n.health, tall:up?.kind.tall ?? mounted.get(n.creature), mount:up?.row.key,
    body:b ? {x:b.x, z:b.z, y:b.y, vy:b.vy, crouch:b.crouch, grip:b.grip, ...movesOf(ctx, key)} : undefined,
    skills:npcSkills.get(n.creature) ?? UNSKILLED, readyAt:b?.readyAt ?? 0n, downUntil:b?.downUntil ?? 0n, faction:factionOf(ctx, key, roomId), sparing:true,
    ...likenessOf === undefined ? summoned.stands(ctx, key) : {as:likenessOf, hollow:true}};
}

// Another creature is there now, or none: nothing of the last one's body is left, nor of what was on it.
function afresh(ctx:Context, roomId:string) {
  const key = creatureKey(roomId);
  ctx.db.entityBody.roomId.delete(roomId);
  if (toppling(ctx)) ctx.db.toppled.key.delete(key);
  saveMoves(ctx, key, roomId, {});
  use.left(ctx, key, true);
}

// The room's one creature. Its body counts on the cell its row has: with none
// there (entityBody) it stands on the middle of that cell, on the ground. What
// it can't do yet follows from the hit it reels from, which is also all that
// ever holds it.
function creatureCharacter(ctx:Context, e:Creature):Actor {
  const {roomId, x, z, health} = e, key = creatureKey(roomId);
  const hit = Number(ctx.db.hitState.count()) ? ctx.db.hitState.key.find(key) : undefined;
  const state = hit ? hit.state as State : 'normal', until = hit?.until ?? 0n;
  return {key, kind:'creature', roomId, name:'creature', stance:'hostile', x, z, health, body:creatureBody(ctx, e), skills:UNSKILLED,
    readyAt:state === 'normal' ? 0n : until, downUntil:putsDown(state) ? until : 0n,
    faction:factionOf(ctx, key, roomId), sparing:true};
}

const creatureBody = (ctx:Reading, e:Creature):Body => keptBody(ctx, e) ?? {x:e.x, z:e.z, y:0, vy:0, crouch:false, grip:0};
function keptBody(ctx:Reading, {roomId, x, z}:Pick<Creature, 'roomId' | 'x' | 'z'>):Body | undefined {
  const b = ctx.db.entityBody.roomId.find(roomId);
  return b && cellOf(b.x)===x && cellOf(b.z)===z ? {x:b.x, z:b.z, y:b.y, vy:b.vy, crouch:b.crouch, grip:b.grip} : undefined;
}

// One with nobody up. With a rider it is the rider's Character that everybody
// meets, as tall as they sit on it.
function ridableCharacter(r:Ridable):Actor {
  const {roomId} = r, kind = kindOf(r.kind);
  return {key:ridableKey(r.key), kind:'ridable', roomId, name:r.kind, stance:'neutral', x:cellOf(r.x), z:cellOf(r.z), health:r.health,
    tall:Math.max(BODY, kind?.seat ?? 0), body:{x:r.x, z:r.z, y:r.y, vy:r.vy, crouch:r.crouch, grip:r.grip},
    skills:UNSKILLED, readyAt:r.readyAt, downUntil:r.downUntil, faction:r.faction, sparing:true};
}

function characterOf(ctx:Context, key:string):Actor | undefined {
  if (key.startsWith('ridable:')) { const r = ctx.db.ridable.key.find(whoOf(key)); return r && !r.rider ? ridableCharacter(r) : undefined; }
  if (key.startsWith('creature:')) { const e = ctx.db.entity.roomId.find(whoOf(key)); return e ? creatureCharacter(ctx, e) : undefined; }
  if (key.startsWith('npc:')) { const n = ctx.db.npc.key.find(whoOf(key)); return n ? npcCharacter(ctx, n) : undefined; }
  const p = playerOf(ctx, key);
  return p && playerCharacter(ctx, p);
}

// Everyone present in a room: its living creature and NPCs, then its players,
// the downed included (they still take up their cell).
const charactersIn = (ctx:Context, roomId:string):Actor[] => [
  ...[ctx.db.entity.roomId.find(roomId)].flatMap(e=>e?.health ? [creatureCharacter(ctx, e)] : []),
  ...[...ctx.db.npc.iter()].filter(n=>n.roomId===roomId && n.health).map(n=>npcCharacter(ctx, n)),
  ...idle(ctx, roomId).map(ridableCharacter),
  ...inRoom(ctx, roomId).map(p=>playerCharacter(ctx, p))];

// Everybody living in a room by their cell, to find who is near a place without
// looking at the others' bodies. The npc table is published without an index by
// place (schema.test.cjs), so this reads its rows once a call: for a player's
// step that is one pass, for a turn of all the room's NPCs one for them all.
// Only the cells are kept, bodiesNear reads each body as it is by then.
type Whereabouts = Crowd<{key:string, x:number, z:number}>;
function crowdOf(ctx:Context, roomId:string):Whereabouts {
  const crowd:Whereabouts = new Crowd();
  const e = ctx.db.entity.roomId.find(roomId);
  if (e?.health) crowd.put({key:creatureKey(roomId), x:e.x, z:e.z});
  for (const n of ctx.db.npc.iter()) if (n.health && n.roomId===roomId) crowd.put({key:npcKey(n.key), x:n.x, z:n.z});
  for (const p of inRoom(ctx, roomId)) if (p.health) crowd.put({key:playerKey(p.identity), x:p.x, z:p.z});
  for (const r of idle(ctx, roomId)) crowd.put({key:ridableKey(r.key), x:cellOf(r.x), z:cellOf(r.z)});
  return crowd;
}
// The bodies within some cells of a place, as they stand now: the living but
// for one.
// cells: one more than is asked about, for who was knocked aside meanwhile.
function bodiesNear(ctx:Context, crowd:Whereabouts, columns:Columns, at:{x:number, z:number}, but:string, cells = 2):Other[] {
  // A throw goes further than that.
  for (const key of thrown.get(ctx) ?? []) {
    const was = crowd.get(key), c = was && characterOf(ctx, key);
    if (c && !same(c, was)) crowd.put({key, x:c.x, z:c.z});
  }
  return crowd.near(at.x, at.z, but, cells).flatMap(({key}) => {
    if (key.startsWith('npc:')) {
      const n = ctx.db.npc.key.find(whoOf(key)), b = n?.health ? ctx.db.npcBody.key.find(n.key) ?? undefined : undefined;
      return n?.health ? [other(columns, key, n, b, tallest(ctx, key) ?? mounted.get(n.creature))] : [];
    }
    if (key.startsWith('creature:')) {
      const e = ctx.db.entity.roomId.find(whoOf(key));
      return e?.health ? [other(columns, key, e, creatureBody(ctx, e))] : [];
    }
    if (key.startsWith('ridable:')) {
      const r = ctx.db.ridable.key.find(whoOf(key));
      return r?.health && !r.rider ? [other(columns, key, {x:cellOf(r.x), z:cellOf(r.z)}, r, kindOf(r.kind)?.seat)] : [];
    }
    const p = playerOf(ctx, key);
    return p?.health ? [other(columns, key, p, ctx.db.motion.identity.find(p.identity) ?? undefined, tallest(ctx, key))] : [];
  });
}
// Whether somebody put on a cell's centre in a room would be clear of everyone
// living there, but for one: on the lowest floor there, or with the feet at y.
function roomFor(ctx:Context, roomId:string, but = '', crowd?:Whereabouts):(at:Cell, y?:number) => boolean {
  const columns = columnsFor(ctx, roomId);
  return (at, y = other(columns, but, at).y) =>
    open(columns, {...at, y}, bodiesNear(ctx, crowd ??= crowdOf(ctx, roomId), columns, at, but));
}
// Whether one can be shoved straight to a cell's centre next to it, on the
// ground it is on, with nobody in the way there or in between.
function passes(ctx:Context, c:Actor, to:Cell):boolean {
  const {roomId} = c, columns = columnsFor(ctx, roomId), from = spot(c), y = c.body && !columns(from.x, from.z) ? c.body.y : 0;
  const others = bodiesNear(ctx, crowdOf(ctx, roomId), columns, to, c.key, 3);
  return [0.25, 0.5, 0.75, 1].every(d => open(columns, {x:from.x + (to.x-from.x)*d, z:from.z + (to.z-from.z)*d, y}, others,
    c.body ? Math.max(c.tall ?? 0, heightOf(c.body)) : BODY));
}

function saveHealth(ctx:Context, c:Actor, health:number) {
  if (c.kind === 'npc') {
    const n = ctx.db.npc.key.find(whoOf(c.key))!;
    ctx.db.npc.key.update({...n, health, revision:n.revision+1});
  } else if (c.kind === 'creature') {
    const e = ctx.db.entity.roomId.find(c.roomId)!;
    ctx.db.entity.roomId.update({...e, health, revision:e.revision+1});
  } else if (c.kind === 'ridable') {
    const r = ctx.db.ridable.key.find(whoOf(c.key))!;
    ctx.db.ridable.key.update({...r, health, revision:r.revision+1});
  } else ctx.db.player.identity.update({...playerRowOf(ctx, c)!, health});
}

// When it may attack again, and when it may walk again. The creature keeps
// neither: its hit row holds it while it reels, and its counter's recovery is
// only drawn (counterRecoveryMicros), so a wound during one is still answered.
function delay(ctx:Context, c:Actor, readyAt:bigint, downUntil = c.downUntil) {
  // Knocked down, a sprint is over, and so is a slide along the ground.
  if (downUntil > ctx.timestamp.microsSinceUnixEpoch) {
    if (Number(ctx.db.rush.count())) ctx.db.rush.key.delete(c.key);
    if (Number(ctx.db.momentum.count())) ctx.db.momentum.key.delete(c.key);
    const {state, leaps} = rideOf({ride:ridesOf(ctx, c.key)});
    if (state === SKIDS) saveRide(ctx, c.key, c.roomId, rideAs(0, 0, leaps));
  }
  if (c.kind === 'npc') {
    const b = ctx.db.npcBody.key.find(whoOf(c.key));
    if (b) ctx.db.npcBody.key.update({...b, readyAt, downUntil});
    return;
  }
  if (c.kind === 'ridable') {
    const r = ctx.db.ridable.key.find(whoOf(c.key));
    if (r) ctx.db.ridable.key.update({...r, readyAt, downUntil});
    return;
  }
  if (c.kind === 'creature') return;
  const p = playerRowOf(ctx, c), lease = p && ctx.db.explorer.identity.find(p.identity);
  if (lease) ctx.db.explorer.identity.update({...lease, readyAt, downUntil});
}

// Its body after a tick of walking. When that is another cell, whatever is
// kept by cell follows: a player's chunks and automatic equipment, an NPC's
// row and the chunk it belongs to.
function saveBody(ctx:Context, c:Actor, {wallran, kick, ride, feathered, pace, way, speed, course, ...b}:Body) {
  if (c.kind !== 'ridable') saveMoves(ctx, c.key, c.roomId, {wallran, kick, ride, feathered, pace, way, speed, course});
  const went = !c.body || b.x !== c.body.x || b.z !== c.body.z || b.y !== c.body.y;
  const at = {x:cellOf(b.x), z:cellOf(b.z)};
  if (c.kind === 'ridable') {
    ctx.db.ridable.key.update({...ctx.db.ridable.key.find(whoOf(c.key))!, ...b});
    return;
  }
  if (c.kind === 'npc') {
    const key = whoOf(c.key), n = ctx.db.npc.key.find(key)!;
    ctx.db.npcBody.key.update({...ctx.db.npcBody.key.find(key)!, ...b});
    if (went && catalog.size) use.budged(ctx, c.key);
    if (!same(at, n)) ctx.db.npc.key.update({...n, ...at, chunk:chunkAt(n.roomId, at), revision:n.revision+1});
    return;
  }
  if (c.kind === 'creature') {
    const {roomId} = c, body = {roomId, x:b.x, z:b.z, y:b.y, vy:b.vy, crouch:b.crouch, grip:b.grip}, e = ctx.db.entity.roomId.find(roomId)!;
    if (ctx.db.entityBody.roomId.find(roomId)) ctx.db.entityBody.roomId.update(body); else ctx.db.entityBody.insert(body);
    if (same(at, e)) return;
    ctx.db.entity.roomId.update({...e, ...at, revision:e.revision+1});
    for (const p of inRoom(ctx, roomId)) {
      const equipment = p.health ? equip(p, p, at) : p.equipment;
      if (equipment !== p.equipment) ctx.db.player.identity.update({...p, equipment});
    }
    return;
  }
  const p = playerRowOf(ctx, c)!, lease = ctx.db.explorer.identity.find(p.identity)!;
  ctx.db.motion.identity.update({...ctx.db.motion.identity.find(p.identity)!, ...b});
  if (went && catalog.size) use.budged(ctx, c.key);
  if (same(at, lease)) return;
  // The cell changed: keep explorer and player on it, as a step would.
  const creature = ctx.db.entity.roomId.find(p.roomId);
  ctx.db.explorer.identity.update({...lease, ...at});
  ctx.db.player.identity.update({...p, ...at, equipment:equip(p, at, creature?.health ? creature : undefined)});
  if (chunkAt(p.roomId, at) !== chunkAt(p.roomId, lease)) update(ctx, p.roomId, crossingBudget);
  else followView(ctx, p.roomId, p.identity, at);
}

// Stand it on a cell centre at ground level, however it got there but by
// walking (a knock back, the creature's step).
function stand(ctx:Context, c:Actor, at:Cell) {
  if (c.kind !== 'player') { saveBody(ctx, c, {x:at.x, z:at.z, y:0, vy:0, crouch:false, grip:0}); return; }
  const p = playerRowOf(ctx, c)!, creature = ctx.db.entity.roomId.find(p.roomId);
  ctx.db.player.identity.update({...p, x:at.x, z:at.z, equipment:equip(p, at, creature?.health ? creature : undefined)});
  moveExplorer(ctx, p.identity, at);
}

// ---- Ridables (ridables.ts) ----
// Rows of their own: a mount or an artifact is never made or lost by somebody
// getting on or off it, or by either of the two dying.
type Ridable = NonNullable<ReturnType<Context['db']['ridable']['key']['find']>>;
const ridableKey = (key:string) => 'ridable:'+key;
const kindOf = (name:string):RidableKind | undefined => ridables?.kinds[name];
for (const [name, {weapon}] of Object.entries(ridables?.kinds ?? {}))
  if (weapon && !defs[weapon]) throw new RangeError('World pack: ridables '+name+' has a weapon that is no item: '+weapon);
// What somebody is up on. None of a kind that the world no longer has.
function mountOf(ctx:Reading, who:string):{row:Ridable, kind:RidableKind} | undefined {
  const seat = ridables && Number(ctx.db.riding.count()) ? ctx.db.riding.key.find(who) : undefined;
  const row = seat && ctx.db.ridable.key.find(seat.on), kind = row && kindOf(row.kind);
  return row && kind ? {row, kind} : undefined;
}
// How high somebody up on one reaches, for where they look and shoot from.
const upTo = (c:Actor) => c.mount ? c.tall : undefined;
const tallest = (ctx:Reading, who:string) => mountOf(ctx, who)?.kind.tall;
const bracedUnder = (ctx:Context, c:Actor) => !!(c.kind === 'ridable' ? kindOf(c.name) : c.mount ? mountOf(ctx, c.key)?.kind : undefined)?.braced;
// A room's with nobody up, the broken aside.
const idle = (ctx:Reading, roomId:string):Ridable[] => ridables && Number(ctx.db.ridable.count())
  ? [...ctx.db.ridable.iter()].filter(r => r.roomId===roomId && r.health && !r.rider && kindOf(r.kind)) : [];
const askerOf = (ctx:Reading, c:Side & {roomId:string, identity?:Player['identity']}, r:Ridable) => ({key:c.key, player:!!c.identity, faction:c.faction,
  regard:c.identity && r.faction && scored(r.faction) ? scoreOf(ctx, c.roomId, r.faction, c.key) : 0});

// Nobody's any more: its rider died or left, or took another. A town counts it
// lost; whoever comes by may have it.
function release(ctx:Context, r:Ridable, at:{x:number, z:number} = r) {
  ctx.db.ridable.key.update({...r, faction:'', home:'', keeper:'', parked:false, spotX:at.x, spotZ:at.z, revision:r.revision+1});
}

// Get on. It is theirs from then on (keeper) for as long as they live, and one is
// all anybody keeps: the one they had before is let go. All of it in this one
// call, so two who ask at once can't both have it, nor a town still count one
// that a player rode off on. Refused, nothing changes: ridables.ts says who may.
function getOn(ctx:Context, c:Actor, key:string, {solid, columns, slopes, crowd}:Scene) {
  const r = ridables ? ctx.db.ridable.key.find(key) : undefined, kind = r && kindOf(r.kind), b = c.body;
  if (!r || !kind || !b || !c.health || c.mount || c.kind === 'ridable' || r.roomId !== c.roomId) return;
  if (!canWalk(c, ctx.timestamp.microsSinceUnixEpoch) || stunned(ctx, c.key) || waysOf(ctx, c.key).rooted || clinging(b.grip)) return;
  if (Math.hypot(r.x - b.x, r.z - b.z) > MOUNT_REACH || Math.abs(r.y - b.y) > 1 || refusal(kind, r, askerOf(ctx, c, r))) return;
  // Within reach on foot, with nothing solid between them, and room there for the
  // two of them together: nothing hanging in it, and nobody in the way.
  if (!fitsAt(columns, r.x, r.z, r.y, kind.tall) || !straight(b, r, solid, columns, slopes)) return;
  if (!open(columns, r, bodiesNear(ctx, crowd, columns, r, c.key, 2).filter(o => o.key !== ridableKey(key)), kind.tall)) return;
  dropAttack(ctx, c.key);
  for (const other of [...ctx.db.ridable.iter()]) if (other.keeper === c.key && other.key !== key) release(ctx, other);
  const own = r.faction === c.faction && !!r.home;
  ctx.db.ridable.key.update({...r, rider:c.key, keeper:c.key, faction:c.faction, home:own ? r.home : '', parked:false, fears:'', revision:r.revision+1});
  ctx.db.riding.insert({key:c.key, roomId:c.roomId, on:key});
  calm(ctx, ridableKey(key));
  saveBody(ctx, characterOf(ctx, c.key)!, {x:r.x, z:r.z, y:r.y, vy:r.vy, crouch:false, grip:0});
  if (kind.weapon) bears(ctx, c.key);
}

// Get off, onto clear ground beside it: with none, they stay up. thrown: they come
// off whatever is there, as when they are knocked down or either of the two dies.
function getOff(ctx:Context, c:Actor, thrown = false, scene?:Scene) {
  const up = mountOf(ctx, c.key);
  if (!up) return;
  const now = characterOf(ctx, c.key) ?? c, b = now.body ?? up.row, at = {x:b.x, z:b.z, y:b.y, vy:b.vy};
  const beside = now.health && now.body && up.row.health ? besideOf(ctx, now, scene ?? sceneOf(ctx, c.roomId, !c.identity)) : undefined;
  if (!beside && !thrown) return;
  dropAttack(ctx, c.key);
  ctx.db.riding.key.delete(c.key);
  const r = {...up.row, ...at, crouch:false, grip:0, rider:'', revision:up.row.revision+1};
  // Back in its own place, it is parked.
  r.parked = !!r.home && Math.hypot(r.x - r.spotX, r.z - r.spotZ) <= PARKED;
  ctx.db.ridable.key.update(r);
  if (beside) saveBody(ctx, characterOf(ctx, c.key)!, {...beside, vy:0, crouch:false, grip:0});
  if (up.kind.weapon) bears(ctx, c.key);
}
const PARKED = 1.5;
// The nearest cell centre next to a rider that they could stand on: open, on a
// floor within a step of theirs, with nobody there, and nothing solid on the way.
function besideOf(ctx:Context, c:Actor, {solid, columns, slopes}:Scene):{x:number, z:number, y:number} | undefined {
  // One of the room's own may be far from every player, where nothing of the land is in the tables.
  const b = c.body!, g = ground(ctx, c.roomId, !c.identity), free = roomFor(ctx, c.roomId, c.key);
  const here = {x:cellOf(b.x), z:cellOf(b.z)}, cells:{x:number, z:number, y:number, far:number}[] = [];
  for (let dx=-1; dx<=1; dx++) for (let dz=-1; dz<=1; dz++) {
    const x = here.x + dx, z = here.z + dz, far = Math.hypot(x - b.x, z - b.z);
    if (far < CLEAR + 1/64 || !(columns(x, z) || g.walkable(x, z))) continue;
    // On the floor by their feet, in a building; else on the ground there.
    const floor = columns(x, z) ? nearFloor(floors(columns(x, z)!, x, z), b.y) : 0;
    if (floor !== undefined && Math.abs(floor - b.y) <= 1 && free({x, z}, floor)) cells.push({x, z, y:floor, far});
  }
  const at = cells.sort((p, q) => p.far - q.far || p.x - q.x || p.z - q.z).find(p => straight(b, p, solid, columns, slopes));
  return at && {x:at.x, z:at.z, y:at.y};
}
const nearFloor = (at:readonly number[], y:number) => at.length ? at.reduce((p, q) => Math.abs(q-y) < Math.abs(p-y) ? q : p) : undefined;

// Somebody leaves the room or is gone for good: off what they ride, which stays.
function letGo(ctx:Context, who:string) {
  const up = mountOf(ctx, who), c = up && characterOf(ctx, who);
  if (c) getOff(ctx, {...c, health:0}, true);
  else if (Number(ctx.db.riding.count())) ctx.db.riding.key.delete(who);
}

// Its share of a hit on the two of them.
function harmRidable(ctx:Context, r:Ridable, damage:number, owed:number, by:string) {
  const health = Math.max(0, r.health - damage);
  ctx.db.ridable.key.update({...r, health, owed, fears:by === r.rider ? r.fears : by, revision:r.revision+(damage ? 1 : 0)});
  if (!health) broken(ctx, r.key);
}
// Dead, or in pieces: whoever is up is on their feet where it stood. The row says so
// a while, for everybody to see it go, and is then cleared away (tendRidables).
const WRECK = 3_000_000n;
function broken(ctx:Context, key:string) {
  const r = ctx.db.ridable.key.find(key)!, rider = r.rider ? characterOf(ctx, r.rider) : undefined;
  if (rider) getOff(ctx, rider, true);
  const left = ctx.db.ridable.key.find(key)!, back = r.placed < 0 ? undefined : ridables?.placed?.[r.placed]?.returns;
  ctx.db.ridable.key.update({...left, health:0, rider:'', faction:'', home:'', keeper:'', parked:false, revision:left.revision+1,
    until:r.placed >= 0 && back === undefined ? 0n : ctx.timestamp.microsSinceUnixEpoch + (back === undefined ? WRECK : micros(back))});
}

const freshRidable = (key:string, roomId:string, kind:string, at:Cell & {y?:number}):Ridable => ({key, roomId, kind, faction:'', home:'', parked:false,
  keeper:'', rider:'', x:at.x, z:at.z, y:at.y ?? 0, vy:0, crouch:false, grip:0, fx:0, fz:1, spotX:at.x, spotZ:at.z,
  health:ridables!.kinds[kind].health, owed:FIRST_OWED, readyAt:0n, downUntil:0n, fears:'', placed:-1, until:0n, revision:0});

// One that is nobody's is in the way of somebody at work or with no way round it:
// pushed off that place, on the feet everybody walks on, so never into a wall or a
// body or over an edge. An artifact doesn't get out of the way by itself.
const SHOVE = 12, LAID = 0.05;
function shove(ctx:Context, key:string, from:{x:number, z:number}, scene:Scene):boolean {
  const c = characterOf(ctx, key), was = c?.body;
  if (c?.kind !== 'ridable' || !was) return false;
  stride(ctx, c, SHOVE, (b, _, tick) => {
    if (b.vy || Math.max(Math.abs(b.x-from.x), Math.abs(b.z-from.z)) > 1) return;
    const away = Math.atan2(b.z-from.z, b.x-from.x);
    for (const turn of [0, 1, -1, 2, -2, 3, -3]) {
      const at = away + turn*Math.PI/6, mx = Math.round(Math.cos(at)*INPUT_SCALE), mz = Math.round(Math.sin(at)*INPUT_SCALE), n = tick(mx, mz, 0);
      if (!n.vy && Math.abs(n.y-b.y) <= 0.6 && Math.hypot(n.x-b.x, n.z-b.z) >= 0.05) return {mx, mz, bits:0};
    }
  }, scene);
  const now = characterOf(ctx, key)!.body!;
  return Math.hypot(now.x-was.x, now.z-was.z) >= 0.05;
}
// Those with no way off it, as at the bottom of a hole in a footing, come up with
// what is laid under them: straight up onto its top, where each is or in the middle
// of its cell, all of them or none. Not where one's feet aren't at what comes under
// it. 'low': all that keeps them down is what is built over them.
function lift(ctx:Context, keys:readonly string[], under:{x:number, z:number, lo:number, hi:number}, {columns, crowd, world}:Scene):'up'|'low'|undefined {
  const y = quantize(under.hi), up = new Map<string, {x:number, z:number, y:number}>();
  let low = false;
  for (const key of keys) {
    const c = characterOf(ctx, key), b = c?.body;
    if (c?.kind !== 'ridable' || !b || b.vy) return;
    const k = cellOf(b.x), j = cellOf(b.z), tall = c.tall ?? BODY;
    // Over open ground heights are from there, and that stays so.
    if (under.lo > world.feet(b) + LAID || !columns(k, j) && (k !== under.x || j !== under.z)) return;
    const clear = [{x:b.x, z:b.z, y}, {x:k, z:j, y}].filter(at => open(columns, at, bodiesNear(ctx, crowd, columns, at, key), tall));
    const at = clear.find(at => fitsAt(columns, at.x, at.z, y, tall));
    if (!clear.length) return;
    if (at) up.set(key, at); else low = true;
  }
  if (low) return 'low';
  for (const [key, at] of up) ctx.db.ridable.key.update({...ctx.db.ridable.key.find(whoOf(key))!, ...at});
  return 'up';
}

// One that a town has made, in its place there. keeper: for one of the town's who is to have it already,
// and up: who sits on it, where they are (a saved town from before there were such: townsfolk.ts converted).
function putUp(ctx:Context, key:string, roomId:string, kind:string, at:Cell & {y:number}, own:{faction:string, home:string, keeper:string}, up = false) {
  const fresh = freshRidable(key, roomId, kind, at), b = up ? characterOf(ctx, own.keeper)?.body : undefined;
  ctx.db.ridable.insert({...fresh, ...own, parked:!b, ...b && {x:b.x, z:b.z, y:b.y, vy:b.vy, rider:own.keeper}});
  if (b) ctx.db.riding.insert({key:own.keeper, roomId, on:key});
}

// Whether the one it is assigned to still is: alive and here, or a player whose
// place is kept for them while they are away.
function keeps(ctx:Context, roomId:string, who:string):boolean {
  if (who.startsWith('npc:')) { const n = ctx.db.npc.key.find(whoOf(who)); return !!n?.health && n.roomId === roomId; }
  const p = playerOf(ctx, who);
  if (p) return p.roomId === roomId && p.health > 0;
  const now = ctx.timestamp.microsSinceUnixEpoch;
  return [...ctx.db.lastTile.iter()].some(t => t.roomId === roomId && t.until > now && t.health > 0 && playerKey(t.identity) === who);
}

// On the camps' clock: put the world pack's own where they belong, clear away the
// broken, let go of those whose rider is gone, and let the beasts among the rest
// do as they like (ridables.ts roam), on the feet everybody walks on.
function tendRidables(ctx:Context, roomId:string, scene:Scene) {
  const now = ctx.timestamp.microsSinceUnixEpoch;
  const kept = new Map([...ctx.db.ridable.iter()].filter(r => r.roomId===roomId).map(r => [r.key, r]));
  // everywhere: also where no chunk of the ground is sent, as by a town with nobody near. One with a spot of its own
  // is there from when its ground is.
  const put = (p:{kind:string}, placed:number, key:string, near:() => Cell|undefined, everywhere = false) => {
    const was = kept.get(key);
    if (was && (was.health || !was.until || was.until > now)) return;
    const by = near(), g = ground(ctx, roomId, everywhere), free = roomFor(ctx, roomId, '', scene.crowd);
    const at = by && placeNear(by, c => !scene.solid(c.x, c.z) && !scene.columns(c.x, c.z) && free(c), g);
    if (!at) return;
    const row = {...freshRidable(key, roomId, p.kind, at), placed, revision:(was?.revision ?? 0) + 1};
    if (was) ctx.db.ridable.key.update(row); else ctx.db.ridable.insert(row);
    kept.delete(key);
  };
  let gates:ReturnType<typeof people.byGates>|undefined;
  (ridables!.placed ?? []).forEach((p, placed) => {
    if (p.playtest && roomId !== PLAYTEST) return;
    if (!p.by) return put(p, placed, roomId+'/placed/'+placed, () => ({x:p.x!, z:p.z!}));
    for (const {name} of towns!.towns)
      put(p, placed, roomId+'/placed/'+placed+'/'+name, () => (gates ??= people.byGates(ctx, roomId)).find(g => g.town === name), true);
  });
  let feud:Feud | undefined;
  for (const {key} of [...kept.values()].sort((a, b) => a.key < b.key ? -1 : 1)) {
    let r = ctx.db.ridable.key.find(key)!;
    const kind = kindOf(r.kind);
    if (!kind || !r.health && r.until && r.until <= now && r.placed < 0) {
      if (r.rider) ctx.db.riding.key.delete(r.rider);
      ctx.db.ridable.key.delete(key);
      continue;
    }
    if (!r.health) continue;
    if (r.keeper && !keeps(ctx, roomId, r.keeper)) {
      if (r.rider) letGo(ctx, r.rider);
      // Wherever it stands, in its own place too: its town has lost it.
      release(ctx, ctx.db.ridable.key.find(key)!);
      r = ctx.db.ridable.key.find(key)!;
    }
    if (r.rider) continue;
    const c = ridableCharacter(r), me = c, falls = !!r.vy;
    if (!falls && (!kind.skittish || r.parked || reactionOf(ctx, c.key) !== 'normal')) continue;
    feud ??= feudIn(ctx, roomId);
    const near = falls ? [] : scene.crowd.near(c.x, c.z, c.key, SHY*2).flatMap(({key:who}) => {
      const o = who.startsWith('ridable:') ? undefined : characterOf(ctx, who);
      return o?.health ? [{key:who, ...spot(o), foe:who === r.fears || o.stance === 'hostile' || relation(o, me, feud!) === 'foe'}] : [];
    });
    const way = falls ? {mx:0, mz:0, run:false} : roam(kind, r, near, Number(now / 1_000_000n));
    if (!way) continue;
    const mx = Math.round(way.mx * INPUT_SCALE), mz = Math.round(way.mz * INPUT_SCALE);
    if (mx || mz) ctx.db.ridable.key.update({...r, fx:way.mx, fz:way.mz});
    stride(ctx, c, WALK_TICKS, () => ({mx, mz}), scene, false, way.run ? kind.pace : Math.min(kind.pace, STROLL_PACE));
  }
}
const STROLL_PACE = 0.5;

// What is in its hands: the melee weapon it swings and what it shoots with, by
// the names the game's rules know, and the weapon's own numbers. A player's
// come from their drawn kit or loadout, an NPC's from the item in its hand
// (arm); one sent out without items has only a weapon's name, and gets that
// weapon's numbers. The creature has
// its counter, named '' as in melee_timings, and only while it is set on
// somebody: a blow for that one player and nobody else (only).
type Hand = {weapon?:string, shoots?:string, pierce:number, cleave:number, impact:number, swing?:SwingTiming, only?:boolean, side?:CutSide};
const counterHand:Hand = {weapon:'', only:true, pierce:0, cleave:0, impact:0,
  swing:{windupMicros:counterWindup, activeMicros:counterActive, recoveryMicros:counterRecovery}};
const weaponOf = new Map(Object.values(defs).flatMap(def => def.hand && def.hand !== 'off'
  ? [def.twoHandedEquipment, def.equipment].filter(name => !!name).map(name => [name!, def] as const) : []));
// An item as an NPC would have it in hand.
const wielding = (def:string) => hands(defs, [{id:0n, def, slot:kitSlot(npcStance.activeKit, 'mainHand')}], npcStance);
function handOf(ctx:Context, c:Actor):Hand {
  if (c.kind === 'creature')
    return ctx.db.reaction.roomId.find(c.roomId) ? counterHand : {pierce:0, cleave:0, impact:0};
  if (c.kind === 'ridable') return {pierce:0, cleave:0, impact:0};
  // What they ride may bring a weapon of its own, whoever is up.
  const brings = c.mount ? mountOf(ctx, c.key)?.kind.weapon : undefined;
  if (brings) {
    const held = wielding(brings);
    return {weapon:held.swing ? held.equipment : undefined, shoots:held.equipment, pierce:held.pierce, cleave:held.cleave, impact:held.impact, swing:held.swing};
  }
  if (c.kind === 'npc') {
    const key = whoOf(c.key), kit = npcActiveKit(ctx, key);
    const name = !unarmed(ctx, c.key) && !kit && ctx.db.npcBody.key.find(key)?.equipment || undefined;
    if (kit || name?.startsWith(inHand)) {
      const held = npcHolding(ctx, key);
      return {weapon:held.equipment, shoots:held.equipment, pierce:held.pierce, cleave:held.cleave, impact:held.impact, swing:held.swing};
    }
    const weapon = name, def = weapon ? weaponOf.get(weapon) : undefined;
    return {weapon, shoots:weapon, pierce:def?.pierce ?? 0, cleave:def?.cleave ?? 0, impact:def?.impact ?? 0, swing:def?.swing};
  }
  const p = playerRowOf(ctx, c)!, held = holding(ctx, p.identity);
  return {weapon:meleeWeapon(ctx, p) || undefined, shoots:held?.equipment ?? (rules.kitsOnly ? undefined : p.equipment),
    pierce:held?.pierce ?? 0, cleave:held?.cleave ?? 0, impact:held?.impact ?? 0, swing:held?.swing};
}
// What it would swing, one for each hand that has something to. A pair of
// weapons, or of fists, is two, the main hand's first: that one cuts right to
// left and the other left to right (side), so a cut's side says whose it was.
// Fists are for whoever's hands are free and on nothing: no wall, no
// ladder, no reins.
const PAIR = ['rl', 'lr'] as const;
function strikesOf(ctx:Context, c:Actor):(Hand & {weapon:string})[] {
  const hand = handOf(ctx, c), {weapon} = hand, on = c.mount ? mountOf(ctx, c.key) : undefined;
  if (c.kind === 'creature' || c.kind === 'ridable' || on?.kind.weapon) return weapon === undefined ? [] : [{...hand, weapon}];
  // Reading what an NPC carries is only for one whose off hand may have something to swing.
  const bare = !c.identity && unarmed(ctx, c.key);
  const name = c.identity || npcActiveKit(ctx, whoOf(c.key)) ? undefined : ctx.db.npcBody.key.find(whoOf(c.key))?.equipment, main = name?.startsWith(inHand) ? defs[name.slice(inHand.length)] : undefined;
  const climbs = upLadder(ctx, c);
  const held = !itemsOn || climbs || bare ? undefined : c.identity ? holding(ctx, c.identity) : !name || main?.dual ? npcHolding(ctx, whoOf(c.key)) : undefined;
  if (held && held.strikes.some(s => s.off))
    return held.strikes.map(({off, equipment, pierce, cleave, impact, swing}) => ({weapon:equipment, pierce, cleave, impact, swing, side:PAIR[+off]}));
  if (weapon !== undefined) return [{...hand, weapon}];
  const grip = c.identity ? ctx.db.motion.identity.find(c.identity)?.grip : c.body?.grip;
  if (!fists || climbs || on || clinging(grip ?? 0) || !(c.identity ? handsFree(ctx, c.identity) : (held ? held.handsFree : !name) && !handsBusy(ctx, c.key))) return [];
  const {equipment, pierce = 0, cleave = 0, impact = 0, swing} = fists;
  return PAIR.map(side => ({weapon:equipment, pierce, cleave, impact, swing, side}));
}
// What it swings next: the one weapon it has, or of two the one that didn't
// make its latest cut. The one place an attack's weapon, timing, reach and
// numbers come from, player or NPC.
function attackHand(ctx:Context, c:Actor):Hand {
  const all = strikesOf(ctx, c);
  return all.length < 2 ? all[0] ?? {pierce:0, cleave:0, impact:0} : all[+(lastSide(ctx, c) === PAIR[0])];
}
// Which item that hand's weapon is: none for fists, for what a mount brings, and
// for an NPC sent out with only a weapon's name.
function itemOf(ctx:Context, c:Actor, hand:Hand):bigint | undefined {
  if (!itemsOn || c.mount && mountOf(ctx, c.key)?.kind.weapon) return undefined;
  const held = itemsInHand(ctx, c), name = hand.weapon ?? hand.shoots;
  const off = hand.side === PAIR[1] ? held?.strikes.find(s => s.off) : undefined;
  const [it, its] = off ? [held?.off, off.equipment] : [held?.main, held?.equipment];
  return its !== undefined && its === name ? it?.id : undefined;
}
// How far a swing under a name reaches: its weapon's own, else the game's sweep.
const strikeReach = (weapon:string):number => (weapon === fists?.equipment ? fists.reach : weaponOf.get(weapon)?.reach) ?? sweepRules.reach;
const longest = Math.max(sweepRules.reach, fists?.reach ?? 0, ...Object.values(defs).map(def => def.reach ?? 0));
const shotFrom = (c:Actor, hand:Hand) => hand.shoots === undefined ? undefined
  : checkShot(rules.projectile?.({x:c.x, z:c.z, equipment:hand.shoots}));
const handsFreeOf = (ctx:Context, c:Actor) =>
  c.identity ? handsFree(ctx, c.identity) : (c.kind === 'npc' ? npcKitEmpty(ctx, whoOf(c.key), npcActiveKit(ctx, whoOf(c.key))) : handOf(ctx,c).weapon === undefined) && !handsBusy(ctx, c.key);
// Whether its off hand has nothing to do (items.ts offhandFree), player or NPC:
// one that came with a weapon and no items has it free unless that takes both.
const offhandFreeOf = (ctx:Context, c:Actor):boolean => {
  if (c.identity) return holding(ctx, c.identity)?.offhandFree ?? true;
  const key = whoOf(c.key), kit = npcActiveKit(ctx, key), name = kit ? '' : ctx.db.npcBody.key.find(key)?.equipment ?? '';
  return name && !name.startsWith(inHand) ? weaponOf.get(name)?.hand !== 'two' : npcHolding(ctx, key).offhandFree;
};
// Whether an NPC would rather kick that foe than swing: one with a skill for it
// (skills.ts kick), its off hand free, and not when it has only just kicked it.
const KICK_AGAIN = 3_000_000n;
function kicks(ctx:Context, c:Actor, foe:string):boolean {
  if (!c.skills.kick || c.mount || !offhandFreeOf(ctx, c)) return false;
  const last = ctx.db.hitState.key.find(foe);
  return !(last?.cause === 'kick' && last.by === byOf(c.key) && ctx.timestamp.microsSinceUnixEpoch < last.until + KICK_AGAIN);
}
// Whether it has something to swing: the game says what a weapon's swing does
// (sweepHit), and what the counter does (counterDamage).
const swings = (hand:Hand):hand is Hand & {weapon:string} => hand.weapon !== undefined && (!!hand.only || !!rules.sweepHit);
// The shot row's owner is an identity; an NPC has none, so its shots carry the
// database's, which is no player's (shot_by says whose they are).
const ownerOf = (ctx:Context, c:Actor) => c.identity ?? ctx.databaseIdentity;

// Where its feet are, in the heights shots fly at.
const feetOf = (world:ReturnType<typeof arrowWorld>, c:Actor) => c.body ? world.feet(c.body) : world.floor(c.x, c.z);

// The side its latest swing cut from, which the next one goes against.
function lastSide(ctx:Context, c:Actor):string {
  if (!c.identity) return ctx.db.npcBody.key.find(whoOf(c.key))?.side ?? '';
  const last = ctx.db.swing.identity.find(c.identity);
  return last && last.roomId === c.roomId ? last.side : '';
}

// The cut its next swing makes: which side from and how wide. A blow for one
// player sweeps nothing.
const cutOf = (ctx:Context, c:Actor, hand:Hand) => hand.only ? {side:'', arc:0}
  : {side:hand.side ?? swingSide(sweepRules, lastSide(ctx, c)), arc:arcFor(hand, catalog.size ? use.wider(ctx, c.key) : 0)};
const arcFor = (hand:Hand, more:number) => hand.only ? 0 : arcOf(sweepRules, hand.cleave + more);

// Show the room a swing as it leaves, and return its number: a player's swing
// row; for an NPC or the creature, which have none (the row is keyed by
// identity), its attack row, which already says all of it but the facing
// (npc_motion_in_my_room).
function showSwing(ctx:Context, c:Actor, s:{weapon:string, side:string, arc:number, facing:{x:number, z:number}}, landed?:Attack):number {
  const {weapon, side, arc, facing} = s, {roomId} = c;
  if (!c.identity) {
    const b = c.kind === 'npc' ? ctx.db.npcBody.key.find(whoOf(c.key)) : undefined;
    if (b) ctx.db.npcBody.key.update({...b, side});
    return landed ? landed.seq : showAttack(ctx, c, weapon, side, arc);
  }
  const {identity} = c, last = ctx.db.swing.identity.find(identity);
  const seq = ((last?.seq ?? 0) + 1)>>>0;
  const value = {identity, roomId, seq, side, arc, stop:arc, reason:'', fx:facing.x, fz:facing.z, hits:0, weapon};
  if (last) ctx.db.swing.identity.update(value); else ctx.db.swing.insert(value);
  return seq;
}

// An attack without a wind-up by one who has no swing row, as an attack row
// that has just struck. Presentation only: one that is winding up keeps its row.
function showAttack(ctx:Context, c:Actor, weapon:string, side:string, arc:number):number {
  const row = ctx.db.attack.key.find(c.key), seq = ((row?.seq ?? 0) + 1)>>>0;
  if (row && pending(row)) return row.seq;
  writeAttack(ctx, {key:c.key, roomId:c.roomId, target:c.kind, who:whoOf(c.key), seq, phase:'strike', delay:0n, windup:0n,
    weapon, side, arc, startsAt:0n, strikeAt:0n, ax:0, az:0, strafe:0, queued:0, qax:0, qaz:0, qstrafe:0});
  return seq;
}

// The quarrels in a room: the world pack's camps and towns at war, and the grudges
// factions hold against a character.
const grudgeKey = (roomId:string, faction:string, who:string) => roomId + '/' + faction + '/' + who;
const feudIn = (ctx:Reading, roomId:string):Feud => ({
  enemies:(a, b) => rivals(camps, a, b) || atWar(towns, a, b),
  grudge:(faction, who) => Number(ctx.db.grudge.count()) > 0 && !!ctx.db.grudge.key.find(grudgeKey(roomId, faction, who)) ||
    scored(faction) && scoreOf(ctx, roomId, faction, who) < 0});

// The room as a body moves through it, read once for all who move in one call.
// Hold until loaded (walk.ts held): a cell whose chunk, or a chunk that
// could hold a footprint over it, has no row yet is solid for now. The
// Unity predictor applies the same rule to the chunks its window holds.
// everywhere: chunks nobody has loaded are read from the seed instead (columnsFor).
export type Scene = ReturnType<typeof sceneOf>;
function sceneOf(ctx:Context, roomId:string, everywhere = false) {
  const chunks = new Map<string, ReturnType<typeof solidCells> | undefined>();
  const chunk = (cx:number, cz:number) => {
    const key = roomId+':'+cx+':'+cz;
    if (!chunks.has(key)) {
      const row = far === undefined ? payloadAt(ctx, key) : undefined;
      chunks.set(key, row ? solidCells(row) : far === undefined ? undefined : landChunk(roomId, far, cx, cz).solid);
    }
    return chunks.get(key);
  };
  const over = landOverlay(ctx, roomId), far = everywhere && over ? seedOf(ctx, roomId) : undefined;
  let world:ReturnType<typeof arrowWorld> | undefined, crowd:Whereabouts | undefined;
  // How high the solid tile over a cell stands on its ground, 0 for none, in
  // the same chunks: what a wallrun goes along (walk.ts Wallrun).
  const walls = new Map<string, Map<string, number> | undefined>();
  const wall = (x:number, z:number) => {
    let high = 0;
    for (let cx = Math.floor((x-reach)/size); cx <= Math.floor((x+reach)/size); cx++)
      for (let cz = Math.floor((z-reach)/size); cz <= Math.floor((z+reach)/size); cz++) {
        const key = roomId+':'+cx+':'+cz;
        if (!walls.has(key)) {
          const row = far === undefined ? payloadAt(ctx, key) : undefined;
          walls.set(key, row ? surfaceOf(row).walls : far === undefined ? undefined : landChunk(roomId, far, cx, cz).surface.walls);
        }
        high = Math.max(high, walls.get(key)?.get(x+','+z) ?? 0);
      }
    return high && over?.felled(x, z) ? 0 : high;
  };
  const solid = (x:number, z:number) => Math.max(Math.abs(x),Math.abs(z)) > 9_999_800 || (held(x, z, reach, size, chunk) && !over?.felled(x, z));
  return {wall, /** Who is about (bodiesNear), kept up as they walk. */ get crowd() { return crowd ??= crowdOf(ctx, roomId); },
    columns:columnsFor(ctx, roomId, everywhere, over), slopes:slopesFor(ctx, roomId, everywhere), over, get world() { return world ??= arrowWorld(ctx, roomId, over); },
    // A felled tree leaves a stump to stand on (columnsFor) in place of its cell.
    solid,
    /** A tree a town could fell, still standing. */
    tree:(x:number, z:number) => !!over && !over.felled(x, z) &&
      landChunk(roomId, far ?? seedOf(ctx, roomId), Math.floor(x/size), Math.floor(z/size)).towers.trees.has(x+','+z)};
}

// Do what a character wants to do, if it can: the one place anyone walks,
// swings, shoots, takes, drops or works, whoever decided it. A refused intent
// changes nothing. Who may ask, how often and in what order is the asker's business: the reducers'
// for a person, the camps' clock or the creature's for an AI.
// Sprinting, or just after it, nobody swings, shoots or works (winded).
function perform(ctx:Context, c:Actor, intent:Intent, scene:Scene = sceneOf(ctx, c.roomId, !c.identity)):Answer | void {
  // Asleep it does nothing. A walk only brings it down (walk.ts underWays), and a use has an answer of its own.
  if (catalog.size && intent.act !== 'walk' && intent.act !== 'use' && use.asleep(ctx, c.key)) return;
  if ((intent.act === 'swing' || intent.act === 'shoot' || intent.act === 'bash' || intent.act === 'work') && winded(ctx, c.key)) return;
  // Nobody works from a saddle.
  if (intent.act === 'work' && c.mount) return;
  if (intent.act === 'walk') walkTick(ctx, c, intent.mx, intent.mz, intent.bits, scene);
  else if (intent.act === 'shoot') shoot(ctx, c, intent.ax, intent.ay, intent.az, scene.world);
  else if (intent.act === 'bash') bash(ctx, c, intent.ax, intent.az, scene.world);
  else if (intent.act === 'take') take(ctx, c, intent.item, intent.to, scene);
  else if (intent.act === 'drop') drop(ctx, c, intent.item);
  else if (intent.act === 'mount') getOn(ctx, c, intent.ridable, scene);
  else if (intent.act === 'dismount') getOff(ctx, c, false, scene);
  else if (intent.act === 'work') people.work(ctx, c, intent.task, scene);
  else if (intent.act === 'use') return use.use(ctx, c, intent.slot, intent, scene, intent.item);
  else if (intent.act === 'trade') trade(ctx, c, intent, scene);
  else if (intent.act === 'keep') keep(ctx, c, intent.item, intent.work, scene);
  else if (intent.act === 'fetch') fetch(ctx, c, intent.item, scene);
  else if (intent.act === 'buyHome') buyHome(ctx, c, intent.home, intent.gold, scene);
  else swingAt(ctx, c, intent.ax, intent.az, intent.strafe ?? 0, telegraphed || !!intent.press);
}

// One tick of walking (walk.ts): past the room's solid cells and up its
// towers, and round everybody else (bodies.ts).
function walkTick(ctx:Context, c:Actor, mx:number, mz:number, bits:number | undefined, scene:Scene) {
  stride(ctx, c, 1, () => ({mx, mz, bits}), scene);
}
const wallrunIn = (wall:Scene['wall'], ticks = 0):Wallrun => ({ticks, damper:wallrunDamper, wall, jump:walljump});
const wallrunOf = (skills:Skills, wall:Scene['wall']):Wallrun | undefined => skills.wallrun > 0 ? wallrunIn(wall, wallrunTicks(skills.wallrun)) : undefined;
// How a character with a skill for it would do on a leap (leaps.ts): the same
// ticks as stride's, with free hands and nobody about. undefined: no such skill.
const reachesBy = new Map<string, Leaps>();
// hands: whether it goes by its hands too (handholds.ts). Whoever has such a skill does unless told not to, anybody else only if told to.
function leaperOf(ctx:Context, c:Actor, on:Course, hands = c.skills.wallrun > 0 || c.skills.feather > 0):Leaper | undefined {
  if (!hands && !(c.skills.wallrun > 0 || c.skills.feather > 0)) return undefined;
  const ways = waysOf(ctx, c.key);
  if (ways.rooted || !handy(ways)) return undefined;
  const sprint = sprintUnder(sprintOf(c.skills), ways), who = JSON.stringify(c.skills) + (hands ? ' hands' : '') + Object.keys(ways).map(way => ' ' + way).join('');
  const tickIn = ({solid, columns, slopes, wall = () => 0}:Course):Leaper['tick'] => {
    const wallrun = wallrunUnder(wallrunOf(c.skills, wall), ways, () => wallrunIn(wall)), feather = featherUnder(featherTicks(c.skills.feather), ways);
    return (w, mx, mz, act) => run(w, mx, mz, underWays(mx, mz, act, ways).act, sprint, (w, act, step, mx, mz) => move(w, mx, mz, act, solid, columns, true, step, slopes, wallrun, feather));
  };
  if (!reachesBy.has(who)) reachesBy.set(who, gauge(tickIn));
  return {who, tick:tickIn(on), reach:reachesBy.get(who)!, feathers:c.skills.feather > 0 || !!ways.feathered, hands};
}
// Several ticks of it in one call, for an AI looked at less often than that:
// each tick's input from where the last one left the body, until there is none.
// It is told who is near and where an input would take it (Ahead).
// limp: it goes where it falls, whatever state it is in, and catches at nothing.
type Ahead = (mx:number, mz:number, bits?:number) => Walker;
function stride(ctx:Context, c:Actor, ticks:number, input:(b:Body, others:readonly Other[], tick:Ahead) => {mx:number, mz:number, bits?:number} | undefined, {solid, columns, slopes, crowd, wall}:Scene, limp = false,
    pace = c.mount ? mountOf(ctx, c.key)?.kind.pace : undefined) {
  if (!c.body || !(limp || canWalk(c, ctx.timestamp.microsSinceUnixEpoch))) return;
  // What is on it that changes how it moves. Limp nothing does.
  const ways = limp ? NO_WAYS : waysOf(ctx, c.key);
  if (c.identity && catalog.size) use.gives(ctx, c.key);
  let b:Body = halted(c.body, ways);
  // Ridden, or itself a ridable, it goes at that pace on the feet it stands on: no
  // jump, crouch, climb or wall, and no sprint to be winded by.
  const led = pace !== undefined;
  const free = !led && !limp && handy(ways) && handsFreeOf(ctx, c), brisk = !led && !!ways.quick;
  const others = ways.ghostly ? [] : bodiesNear(ctx, crowd, columns, b, c.key, 2 + Math.floor(ticks*STEP*(brisk ? BRISK_PACE : 1)));
  // Whoever a sprinting tick could meet, which goes further than a walk.
  const sprint = led ? gaitOf(pace) : sprintUnder(sprintOf(c.skills), ways), far = 1 + Math.ceil(CLEAR + farthest(sprint, brisk) + 1 / 64);
  const wallrun = led ? undefined : wallrunUnder(wallrunOf(c.skills, wall), ways, () => wallrunIn(wall)), feather = led ? 0 : featherUnder(featherTicks(c.skills.feather), ways);
  const gait = (mx:number, mz:number, bits = 0) => led ? (mx || mz ? SPRINT : 0) : bits;
  // Its hands busy loading what it shoots with, it only walks, and slower.
  // The same for whoever something slows (effects.ts). Up on something, they can only hold it where it is.
  const part = led || limp ? undefined : least(ladenBy(ctx, c.key), catalog.size ? use.slowed(ctx, c.key) : undefined), on = led ? {asleep:ways.asleep || ways.rooted} : ways;
  const slowed = (mx:number, mz:number, bits = 0) => {
    const at = part !== undefined ? laden(mx, mz, bits, part) : {mx, mz, act:bits};
    return underWays(at.mx, at.mz, at.act, on);
  };
  let done = 0, ran = false, went = false, juked = false, sprang = false, onto:Other | undefined, hard = 0;
  for (; done < ticks && !onto && !hard; done++) {
    const from:Body = b, tick:Ahead = (askedX, askedZ, bitsAsked) => {
      onto = undefined;
      const {mx, mz, act:bits} = slowed(askedX, askedZ, bitsAsked);
      const act = gait(mx, mz, bits), near = far > 2 && !ways.ghostly && (act & SPRINT || brisk || from.pace || (act & DUCK || ways.slippery) && from.speed) ? bodiesNear(ctx, crowd, columns, from, c.key, far) : others;
      return run(from, mx, mz, act, sprint, (w, act, step, mx, mz) => {
        // Up on something, all of the two has to pass under what hangs there.
        const over = c.mount && c.tall ? headroom(columns, w.x, w.z, w.y, c.tall) : columns;
        const n = among(w, mx, mz, act, (mx, mz, act) => move(w, mx, mz, act, solid, over, free, step, slopes, wallrun, feather), near, columns, step, c.tall);
        if (fallRules) onto ??= landedOn(w, n, near, columns);
        return n;
      });
    };
    const i = input(from, others, tick);
    // Only the tick it takes counts, not those it was asked about.
    onto = undefined;
    if (!i) break;
    const {mx, mz, act:bits} = slowed(i.mx, i.mz, i.bits), next = tick(i.mx, i.mz, i.bits);
    if (fallRules) hard = fallDamage(fallRules, onto ? -from.vy : landing(from, next));
    if (next.x !== from.x || next.z !== from.z || next.y !== from.y) went = true;
    if (!led && rules.sprint && onTheRun(from, next, mx, mz, bits)) {
      ran = true;
      if (catalog.size && use.sprints(ctx, c, Math.hypot(next.x - from.x, next.z - from.z), headingOf(mx, mz)) && !limp && !from.vy && !from.crouch) juked = true;
    }
    // Nothing came of the jump it asked for: it only goes on falling.
    if (catalog.size && !led && !limp && bits & JUMP && from.vy && next.vy && next.vy <= from.vy && !clinging(from.grip ?? 0) && !clinging(next.grip ?? 0) && (next.wallran ?? 0) === (from.wallran ?? 0)) sprang = true;
    b = {x:next.x, z:next.z, y:next.y, vy:next.vy, crouch:next.crouch, grip:next.grip ?? 0, wallran:next.wallran, kick:next.kick, ride:next.ride, feathered:next.feathered, pace:next.pace, way:next.way, speed:next.speed, course:next.course};
  }
  if (done) {
    saveBody(ctx, c, b);
    crowd.put({key:c.key, x:cellOf(b.x), z:cellOf(b.z)});
  }
  if (ran) winds(ctx, c);
  if (went && catalog.size) use.budged(ctx, c.key);
  if (juked) use.event(ctx, c.key, 'juked');
  if (sprang && !onto && !hard) use.event(ctx, c.key, 'airJump');
  const from = toppling(ctx) ? ctx.db.toppled.key.find(c.key) : undefined;
  if (from && !b.vy) ctx.db.toppled.key.delete(c.key);
  if ((onto || hard) && c.health) land(ctx, c, b, onto, hard, from?.who);
}

// It came down: on somebody, who goes down under it and takes what the fall
// does, or on the ground, hard enough to be hurt. Where it stands is saved by
// now, on top of them or on the floor, so it falls from there afresh and the
// same landing is never told again. A landing on somebody is the lander's doing,
// as any blow of theirs; a fall is nobody's. Either is the doing of whoever broke
// the floor it came down with (by), but what somebody brings on themselves is nobody's.
function land(ctx:Context, c:Actor, at:Body, onto:Other | undefined, damage:number, by = onto ? c.key : '') {
  if (!onto && catalog.size && use.has(ctx, c.key, 'surefooted')) return;
  const hit = characterOf(ctx, onto ? onto.key : c.key), hard = !onto && damage > 0 && catalog.size > 0;
  if (!hit?.health || hard && use.absorbs(ctx, hit, 'landing')) return;
  hitCharacter(ctx, hit, damage, ground(ctx, c.roomId),
    {who:by === hit.key ? '' : by, impact:0, cause:onto ? 'landing' : 'fall', weapon:'', from:{x:at.x, z:at.z}, fells:!!onto});
  if (hard) use.event(ctx, hit.key, 'landing');
}

// Blocks of a town are gone: whoever stood on one, and on nothing else that is left,
// falls from where they are, like anybody in the air (move in walk.ts). From here a
// player's own ticks take them down, as after a jump, and comeDown everybody else.
// Only what has just gone does this: whoever stands at a height that is out of date
// for another reason is put on the floor (walk.ts stand).
export type Gone = {x:number, z:number, lo:number, hi:number, lip?:object, who:string};
function topple(ctx:Context, roomId:string, gone:readonly Gone[]) {
  let columns:Columns | undefined;
  for (const c of charactersIn(ctx, roomId)) {
    const b = c.body;
    if (!c.health || !b || b.vy || clinging(b.grip)) continue;
    let under:Gone | undefined;
    for (const g of gone) if (Math.max(Math.abs(g.x-b.x), Math.abs(g.z-b.z)) < 0.5 + RADIUS + (g.lip ? LIP : 0) && g.lo < b.y && g.hi > b.y - STEP_DOWN
      && (!under || Math.hypot(g.x-b.x, g.z-b.z) < Math.hypot(under.x-b.x, under.z-b.z))) under = g;
    if (!under || !unheld(columns ??= columnsFor(ctx, roomId, true, landOverlay(ctx, roomId)), b.x, b.z, b.y, heightOf(b))) continue;
    saveBody(ctx, c, {...b, vy:-1 / 4096, pace:0, way:0, speed:0, course:0});
    const row = {key:c.key, roomId, who:under.who};
    if (ctx.db.toppled.key.find(c.key)) ctx.db.toppled.key.update(row); else ctx.db.toppled.insert(row);
  }
}
const falling = (ctx:Reading, key:string) => toppling(ctx) && !!ctx.db.toppled.key.find(key);
const toppling = (ctx:Reading) => Number(ctx.db.toppled.count()) > 0;
// On the camps' clock: down with whoever came loose and doesn't take ticks of their
// own, NPCs whatever they were at and players who are knocked down. Nobody hangs in
// the air until they are up. Nothing else moves them meanwhile (campTurn, townsfolk.ts act).
function comeDown(ctx:Context, roomId:string, scene:Scene) {
  for (const row of [...ctx.db.toppled.iter()].sort((a, b) => a.key < b.key ? -1 : 1)) {
    if (row.roomId !== roomId) continue;
    const c = characterOf(ctx, row.key);
    if (!c?.body?.vy) ctx.db.toppled.key.delete(row.key);
    else if (c.kind !== 'player' || !canWalk(c, ctx.timestamp.microsSinceUnixEpoch))
      stride(ctx, c, WALK_TICKS, b => b.vy ? {mx:0, mz:0, bits:0} : undefined, scene, true);
  }
}

// Whoever has no grip (walk.ts drift) slides on when nothing has it walk, as a player's own
// ticks have them do: an NPC that has not walked in this turn of the clock.
function slideOn(ctx:Context, roomId:string, scene:Scene) {
  if (!catalog.size || !Number(ctx.db.momentum.count())) return;
  for (const row of [...ctx.db.momentum.iter()].sort((a, b) => a.key < b.key ? -1 : 1)) {
    if (row.roomId !== roomId || !row.key.startsWith('npc:')) continue;
    if (checked(ctx, row.key)) continue;
    if (row.at >= ctx.timestamp.microsSinceUnixEpoch || !waysOf(ctx, row.key).slippery) continue;
    const c = characterOf(ctx, row.key);
    if (c?.health) stride(ctx, c, WALK_TICKS, b => b.speed ? {mx:0, mz:0, bits:0} : undefined, scene);
  }
}
// And whoever turns slight on the spot goes low there, and up again once that is over.
function stoop(ctx:Context, roomId:string, scene:Scene) {
  if (!catalog.size) return;
  const slight = new Set(Number(ctx.db.condition.count()) ? [...ctx.db.condition.iter()].filter(r=>r.is==='slight' && !r.resting).map(r=>r.key) : []);
  const some = [...ctx.db.npcBody.iter()].filter(b=>(b.crouch || slight.size && slight.has(npcKey(b.key))) && b.roomId === roomId && !b.vy && !b.grip);
  for (const b of some.sort((a, b) => a.key < b.key ? -1 : 1)) {
    if (mountOf(ctx, npcKey(b.key))) continue;
    const ways = waysOf(ctx, npcKey(b.key));
    if (b.crouch === !!(ways.slight && !ways.asleep)) continue;
    const c = characterOf(ctx, npcKey(b.key));
    if (c?.health) stride(ctx, c, 1, () => ({mx:0, mz:0, bits:0}), scene);
  }
}

// For an AI on one spot with somebody else, as saved rooms may have them, or
// beside two who are: a few ticks of getting clear, by whichever way it can go
// without a fall. On ground too steep to stand on it slides first, as a person's
// client has them do. Whether it had to and could.
function part(ctx:Context, c:Actor, ticks:number, scene:Scene):boolean {
  let moved = false;
  const {slopes, columns, solid} = scene, {rooted, ghostly} = waysOf(ctx, c.key);
  if (rooted) return false;
  if (slopes && c.body) stride(ctx, c, ticks, (b, _, tick) => {
    if (b.vy || b.grip || !downhill(slopes, columns, solid, cellOf(b.x), cellOf(b.z))) return;
    // Unless somebody it can't slide past is in the way: then it is up to where it was going.
    const n = tick(0, 0, 0);
    if (n.x === b.x && n.z === b.z) return;
    moved = true;
    return {mx:0, mz:0, bits:0};
  }, scene);
  if (moved) return true;
  if (c.body && !c.body.vy && !c.body.grip && !ghostly) stride(ctx, c, ticks, (b, others, tick) => {
    if (!others.length) return;
    for (const [mx, mz] of apart(scene.columns, other(scene.columns, c.key, b, b, c.tall), others)) {
      const n = tick(mx, mz, 0);
      if (n.vy || Math.abs(n.y-b.y) > 0.6 || Math.hypot(n.x-b.x, n.z-b.z) < 0.05) continue;
      moved = true;
      return {mx, mz, bits:0};
    }
  }, scene);
  return moved;
}

// Whether a character is sprinting or wallrunning, or still recovering from it:
// it can't act.
function winded(ctx:Context, key:string):boolean {
  if (!Number(ctx.db.sprint.count())) return false;
  return (ctx.db.sprint.key.find(key)?.until ?? 0n) > ctx.timestamp.microsSinceUnixEpoch;
}
// It sprinted or wallran this tick: it can't act for the recovery from now, or until the
// next tick is due when the game has none. What it had readied is dropped, a
// buffered press with it, and its shield comes down. Shots already loosed and
// blows already struck go on.
function winds(ctx:Context, c:Actor) {
  const now = ctx.timestamp.microsSinceUnixEpoch;
  const until = now + (sprintRecovery > TICK_MICROS ? sprintRecovery : TICK_MICROS);
  const value = {key:c.key, roomId:c.roomId, until}, old = ctx.db.sprint.key.find(c.key);
  if (old) ctx.db.sprint.key.update(value);
  else {
    for (const row of [...ctx.db.sprint.iter()]) if (row.until <= now) ctx.db.sprint.key.delete(row.key);
    ctx.db.sprint.insert(value);
  }
  if (old && old.until > now) return;
  dropAttack(ctx, c.key);
  if (!c.identity || !ctx.db.stance.identity.find(c.identity)?.blocking) return;
  refreshStance(ctx, c.identity, c.roomId, {blocking:false});
  ctx.db.guard.identity.delete(c.identity);
}

// Whose items a character's are, in item rows.
const carrierOf = (c:Actor) => c.identity ? hexOf(c.identity) : c.key;

// Whether it can reach an item on the ground from where it stands: near, on
// its floor and with nothing solid between. Items keep no height: they lie on
// the ground, where clients draw them, in a town's buildings too. What stands
// on an item's own cell hides it from nobody beside it, or gear dropped over a
// table would be out of everybody's reach. Of one inside a generated tower
// only the distance is known.
type OnGround = {x:number, z:number};
function reaches({columns, world, over}:Scene, c:Actor, it:OnGround, more = 0):boolean {
  const at = spot(c), dx = it.x-at.x, dz = it.z-at.z, distance = Math.hypot(dx, dz);
  if (distance > reachCells * (1 + more)) return false;
  const x = cellOf(it.x), z = cellOf(it.z), col = columns(x, z);
  if (col && !over?.open(x, z)) return true;
  const feet = feetOf(world, c), low = col ? col.base : world.feet({x:it.x, z:it.z, y:0, vy:0, crouch:false});
  if (Math.abs(low-feet) >= BODY) return false;
  const from = feet + (c.body ? heightOf(c.body) : BODY)*CHEST, to = low + BODY/4;
  for (let d = 0.1; d < distance; d += 0.1) {
    const share = d/distance, px = at.x + dx*share, pz = at.z + dz*share;
    if (col && cellOf(px) === x && cellOf(pz) === z) break;
    if (world.solid(px, from + (to-from)*share, pz)) return false;
  }
  return true;
}

// Somebody of a town to deal with, and what about: a shopkeeper or a fence who is up and no foe, on the same floor, that near and
// with nothing between the two at the height they look at each other. undefined: nobody of the kind.
function across(ctx:Context, c:Actor, trader:string, {world}:Scene, far:number) {
  const other = canWalk(c, ctx.timestamp.microsSinceUnixEpoch) ? characterOf(ctx, npcKey(trader)) : undefined;
  if (!other?.health || other.roomId !== c.roomId) return undefined;
  const a = spot(c), b = spot(other), from = feetOf(world, c), to = feetOf(world, other), distance = Math.hypot(b.x-a.x, b.z-a.z);
  if (distance > far || Math.abs(to-from) >= BODY) return undefined;
  for (let d = 0.1; d < distance; d += 0.1) {
    const share = d/distance;
    if (world.solid(a.x + (b.x-a.x)*share, from + (to-from)*share + BODY*0.9, a.z + (b.z-a.z)*share)) return undefined;
  }
  return relation(c, other, feudIn(ctx, c.roomId)) === 'foe' ? undefined : people.counter(ctx, trader);
}
// Buy from one or sell to them: worked out again from what there is now (stalls.ts), and then both sides at once or neither.
function trade(ctx:Context, c:Actor, ask:Extract<Intent, {act:'trade'}>, scene:Scene) {
  const at = stacksOn ? across(ctx, c, ask.trader, scene, DEAL.stay) : undefined, owner = carrierOf(c);
  const done = at && takeUp(defs, at.stand, theirs(ctx, c), backpack, ask);
  if (!at || !done || typeof done === 'string') return;
  const buys = ask.side === 'buy', gold = {gold:done.gold}, goods = 'id' in done ? {} : {[done.resource]:done.n};
  const it = 'id' in done ? ctx.db.item.id.find(done.id) : undefined;
  // What came with somebody and was never made is nobody's to keep (holdings.ts shelve).
  if (it && ctx.db.issued.id.find(it.id)) return;
  if (!people.deal(ctx, at.town, {...buys ? {takes:gold, gives:goods} : {takes:goods, gives:gold}, at:at.work})) return;
  // The town has done its half by now. Should the other fail this throws, for the database to take back the whole call (not tried yet in a running one).
  if (it && !buys && !shelve(ctx, it.id, fenceOf(at.town))) throw new Error('Half a trade');
  repack(ctx, c, done.change);
  if (it && buys) {
    const slot = freePack(carried(ctx, owner), backpack);
    if (!slot) throw new Error('Half a trade');
    putItem(ctx, {...it, roomId:c.roomId, owner, slot, scope:scopeFor(owner, slot, c.roomId), x:0, z:0});
  }
  // Everyone hears what changed hands once, as anything picked up or laid down.
  const item = it?.def ?? ('resource' in done ? stackDefs(defs)[done.resource]?.def : undefined);
  if (item) handled(ctx, c.key, inHands(ctx, c), {kind:'move', item, other:'', hidden:false});
}

// Take an item off the ground: into the backpack's first free place, or
// straight into the slot asked for, laying what has to make room for it at its
// feet. Whoever asks first gets it: the row says whose it is, and is read
// again here. For everyone, person or AI.
function take(ctx:Context, c:Actor, id:bigint, to:string|undefined, scene:Scene) {
  const it = itemsOn && c.health ? ctx.db.item.id.find(id) : undefined;
  if (!it || it.owner!=='' || it.roomId!==c.roomId || !reaches(scene, c, it, catalog.size ? use.reaching(ctx, c) / 100 : 0)) return;
  const owner = carrierOf(c), now = carried(ctx, owner);
  // Units go onto what there is of the same first. What is left of them is taken as anything else is, and stays where it lies if there is no place for it.
  const units = to === undefined && stacksOn ? ctx.db.stack.id.find(id) : undefined;
  const added = () => handled(ctx, c.key, inHands(ctx, c), {kind:moved('', 'pack:0'), item:it.def, other:'', hidden:false});
  let some = false;
  if (units) {
    let {amount} = units;
    for (const onto of packed(ctx, owner)) {
      if (c.kind === 'npc' && isKept(onto.slot)) continue; // what is their own stays apart from what they find
      const n = merges(defs, {...it, amount}, onto);
      if (n) ctx.db.stack.id.update({...ctx.db.stack.id.find(onto.id)!, amount:onto.amount + n});
      amount -= n;
    }
    if (!amount) { unmake(ctx, id); return added(); }
    some = amount < units.amount;
    if (some) ctx.db.stack.id.update({...units, amount});
  }
  const slot = to ?? freePack(now, backpack);
  const out = to === undefined ? [] : makeRoom(defs, now, it.def, to, armour, backpack);
  if (!slot || !out) { if (some) added(); return; }
  const after = [...now.filter(i=>!out.includes(i)), {id, def:it.def, slot}];
  if (to !== undefined && c.identity && takesHands(ctx, c.identity, after)) return;
  const was = readied(ctx, c), had = inHands(ctx, c), kind = moved('', slot);
  // Theirs before what it replaces is laid down: laying makes room on a full
  // ground by taking the oldest thing off it, and that could be this one.
  putItem(ctx, {...it, owner, slot, scope:scopeFor(owner, slot, c.roomId)});
  const mark = ctx.db.issued.id.find(id);
  if (mark && c.kind === 'player') ctx.db.issued.id.delete(id);
  else if (mark) ctx.db.issued.id.update({...mark, at:0n});
  for (const o of out) lay(ctx, o.id, c.roomId, spot(c));
  rearmed(ctx, c, was);
  handled(ctx, c.key, had, {kind, item:it.def, other:out[0]?.def ?? '', hidden:false});
}

// Put one of its items on the ground where it stands.
function drop(ctx:Context, c:Actor, id:bigint) {
  const it = itemsOn ? ctx.db.item.id.find(id) : undefined;
  if (!it || it.owner !== carrierOf(c)) return;
  const was = readied(ctx, c), had = inHands(ctx, c);
  lay(ctx, id, c.roomId, spot(c));
  rearmed(ctx, c, was);
  handled(ctx, c.key, had, {kind:moved(it.slot, ''), item:it.def, other:'', hidden:false});
}

// Buy the home it stands in from a town that has no need of it: what it costs is worked out here and now, and nothing happens for more than
// it said. The town has the gold and it has the home, or neither. For everyone, person or AI, though no AI thinks of it.
function buyHome(ctx:Context, c:Actor, work:string, most:number, scene:Scene) {
  const sale = stacksOn && canWalk(c, ctx.timestamp.microsSinceUnixEpoch) ? people.homeOffer(ctx, c, work, scene) : undefined;
  const change = sale && sale.gold <= most ? exchange(defs, theirs(ctx, c), backpack, {gold:sale.gold}, {}) : undefined;
  if (change && people.sellHome(ctx, c, work, scene)) repack(ctx, c, change);
}
// Put one of its items away at home: the very same one, theirs still, and nobody else's to take or to count (holdings.ts homeFor). Only in a
// home it may use what is in (residence.ts), standing in there, and no more in one than a backpack holds. Of one of the server's people only
// what is their own; what somebody was only handed is nobody's to keep (as in trade). What goes from a backpack or a quick slot to a home, or back into the
// backpack, has no name for anybody else (gear_in_my_room), as what is moved about in a backpack.
function keep(ctx:Context, c:Actor, id:bigint, work:string, scene:Scene) {
  const it = itemsOn && c.health ? ctx.db.item.id.find(id) : undefined, owner = homeFor(c.key);
  if (!it || it.owner !== carrierOf(c) || c.kind === 'npc' && !isKept(it.slot) || ctx.db.issued.id.find(id)) return;
  if (piecesOf(ctx, owner).filter(i=>i.slot===work).length >= backpack || !people.uses(ctx, c, work, scene)) return;
  const was = readied(ctx, c), had = inHands(ctx, c), {x, z} = spot(c);
  putItem(ctx, {...it, roomId:c.roomId, owner, slot:work, scope:awayOf(owner), x, z});
  rearmed(ctx, c, was);
  handled(ctx, c.key, had, {kind:moved(it.slot, ''), item:it.def, other:'', hidden:isPrivate(it.slot)});
}
// And back out of there into its backpack, if there is a place. Its own it gets back also where it lives no more, and out of ruins.
function fetch(ctx:Context, c:Actor, id:bigint, scene:Scene) {
  const it = itemsOn && c.health ? ctx.db.item.id.find(id) : undefined, owner = carrierOf(c);
  if (!it || it.owner !== homeFor(c.key) || !people.standsIn(ctx, c, it.slot, scene)) return;
  const slot = (c.kind === 'npc' ? keepPack : freePack)(carried(ctx, owner), backpack);
  if (!slot) return;
  putItem(ctx, {...it, roomId:c.roomId, owner, slot, scope:scopeFor(owner, slot, c.roomId), x:0, z:0});
  handled(ctx, c.key, inHands(ctx, c), {kind:'move', item:it.def, other:'', hidden:true});
}

// The melee weapons it swings, which ones they are and their arcs, '' with none: an item change
// that alters it drops a winding-up or buffered attack, so the tell
// never shows one weapon and the strike lands with another, one of the same kind included. Moving anything
// else (a backpack item, armour) leaves it.
function readied(ctx:Context, c:Actor):string {
  return strikesOf(ctx, c).filter(s => s.weapon).map(s => s.weapon + '#' + (itemOf(ctx, c, s) ?? '') + '/' + arcOf(sweepRules, s.cleave)).join();
}
// After its items changed: its stance or what it has in hand, worked out again.
function rearmed(ctx:Context, c:Actor, was:string) {
  if (c.identity) refreshStance(ctx, c.identity, c.roomId); else arm(ctx, whoOf(c.key));
  const now = characterOf(ctx, c.key);
  if (now && readied(ctx, now) !== was) dropAttack(ctx, c.key);
}

// Swing the weapon in hand: wind up first (press), or cut at once.
function swingAt(ctx:Context, c:Actor, ax:number, az:number, strafe:number, windsUp:boolean) {
  if (windsUp) { press(ctx, c, ax, az, strafe); return; }
  if (!c.health || !aimed(ax, az, strafe) || ctx.timestamp.microsSinceUnixEpoch < c.readyAt) return;
  const hand = attackHand(ctx, c);
  if (swings(hand)) swingNow(ctx, c, hand, hand.weapon, ax, az);
}

// Shoot with what is in hand, from its eye.
// One that winds up first (Shot windupMicros) shows that as an attack row, like
// a swing's, and leaves when it is due (strikeDue): loosed is that row. One that
// is loaded (Shot loads) spends that time being loaded, with the same row, and
// leaves on a press of its own once it is.
function shoot(ctx:Context, c:Actor, ax:number, ay:number, az:number, world:ReturnType<typeof arrowWorld>, loosed?:Attack) {
  const now = ctx.timestamp.microsSinceUnixEpoch, hand = handOf(ctx, c);
  const shot = shotFrom(c, hand), aim = aimOf(ax, ay, az);
  if (!c.health || !shot || !aim || now < c.readyAt || !c.body || muted(ctx, c)) return;
  const mine = shot.loads ? loadingOf(ctx, c.key) : undefined;
  if (mine?.loaded && mine.weapon === hand.shoots && mine.held === heldBy(ctx, c, hand)) {
    bears(ctx, c.key, false);
    const row = ctx.db.attack.key.find(c.key);
    if (c.identity && row?.phase === 'loaded') writeAttack(ctx, {...row, phase:'strike'});
  } else if (shot.windupMicros && !loosed) {
    const windup = stretched(ctx, c.key, shot.windupMicros);
    if (pendingAttack(ctx, c.key) || stunned(ctx, c.key)) return;
    unveil(ctx, c.key);
    if (shot.loads) bears(ctx, c.key, false);
    const held = {key:c.key, roomId:c.roomId, ax, ay, az};
    if (ctx.db.aiming.key.find(c.key)) ctx.db.aiming.key.update(held); else ctx.db.aiming.insert(held);
    writeAttack(ctx, {key:c.key, roomId:c.roomId, target:c.kind, who:whoOf(c.key), seq:((ctx.db.attack.key.find(c.key)?.seq ?? 0) + 1)>>>0,
      phase:'release', delay:0n, windup, weapon:hand.shoots!, side:'shot', arc:0,
      startsAt:now, strikeAt:now + windup, ax, az, strafe:0, queued:0, qax:0, qaz:0, qstrafe:0});
    tickAttacks(ctx, c.roomId);
    return;
  }
  if (shot.cooldownMicros > 0n) delay(ctx, c, now + stretched(ctx, c.key, shot.cooldownMicros));
  // One that scatters is several shots from one point, which do nothing but hit.
  const origin = muzzle(c.body, aim, world, upTo(c));
  const flown = scattered(aim, shot.scatter).map(way => launchShot(ctx, {roomId:c.roomId, owner:ownerOf(ctx, c), kind:shot.kind, origin,
    velocity:{x:way.x*shot.speed, y:way.y*shot.speed, z:way.z*shot.speed}, gravity:shot.gravity,
    end:micros(flightTime(shot)), until:0n, pierce:shot.pierce + (catalog.size ? use.deeper(ctx, c.key) : 0), damage:shot.damage, impact:shot.impact}, c)), [id] = flown;
  coated(ctx, c, hand, flown);
  if (shot.mends) ctx.db.balm.insert({id, mends:shot.mends}); else unveil(ctx, c.key);
  const omens = shot.veils ?? shot.reveals;
  if (omens) ctx.db.omen.insert({id, kind:omens.kind, radius:shot.reveals?.radius ?? 0, lasts:micros(omens.seconds), up:false});
  if (shot.wards) {
    const {kind, radius, takes, seconds} = shot.wards;
    ctx.db.ward.insert({id, kind, radius, takes, lasts:micros(seconds), up:false});
  }
  if (shot.burst) ctx.db.blast.insert({id, ...shot.burst});
  if (shot.leaves) {
    const {kind, radius, damage, every, seconds} = shot.leaves;
    ctx.db.left.insert({id, kind, radius, damage, every:micros(every), lasts:micros(seconds), nextAt:0n});
  }
  if (!c.identity && !loosed) showAttack(ctx, c, hand.shoots!, 'shot', 0);
}
const muzzle = (b:Body, aim:Vec, world:ReturnType<typeof arrowWorld>, tall?:number):Vec =>
  ({x:b.x + aim.x*MUZZLE, y:world.eye(b, tall) + aim.y*MUZZLE, z:b.z + aim.z*MUZZLE});

// A melee blow reaches a character: a raised shield facing where it came from
// takes it, else it does its damage. swing is the swinger's swing number.
function strikeCharacter(ctx:Context, c:Actor, damage:number, g:Ground, by:HitBy, swing:number):'hit' | 'kill' | 'blocked' {
  const p = playerRowOf(ctx, c);
  if (p && shieldTakes(ctx, p, by.from)) {
    recordBlock(ctx, p, byOf(by.who), by.cause === 'counter' ? 'counter' : 'swing', swing, by.from);
    if (catalog.size) use.event(ctx, c.key, 'blocked', characterOf(ctx, by.who), by);
    return 'blocked';
  }
  return hitCharacter(ctx, c, damage, g, by);
}

// A character hit by another's blow, shot or bash: it loses health and may
// react. At zero it goes down: a player until they recover, an NPC until its
// chunk unloads (a camp's until the camp's next turn), the creature until
// someone asks for the next one. This is the one place a character falls.
// One that a ward by it takes the whole of is blocked, and does nothing to it,
// but that whoever is landed on goes down all the same.
function hitCharacter(ctx:Context, c:Actor, damage:number, g:Ground, by:HitBy):'hit' | 'kill' | 'blocked' {
  if (c.as !== undefined && drawn.struck(ctx, c)) {
    if (by.cause !== 'shot' && by.cause !== 'collision') unveil(ctx, by.who);
    return 'hit';
  }
  const how = takeHit(ctx, c, damage, g, by);
  if (catalog.size && how !== 'blocked') use.hits(ctx, c, by);
  return how;
}
function takeHit(ctx:Context, c:Actor, damage:number, g:Ground, by:HitBy):'hit' | 'kill' | 'blocked' {
  const met = c.health > 0 && !by.ends;   // what is on them, or by them, has its part in it
  if (by.cause !== 'shot' && by.cause !== 'collision') unveil(ctx, by.who);
  const beside = isCalled(c.key);   // nobody minds what becomes of somebody called, nor has anything for it
  const strays = met && astray(ctx, by, c);
  if (strays && !by.strays) by = {...by, strays};
  if (met && !beside && !strays) wronged(ctx, c.roomId, c.faction, by.who);
  if (met && !by.steady && !strays) summoned.blows(ctx, c.key, by.who);
  if (catalog.size && met && use.lingers(ctx, c.key)) damage = 0;
  if (catalog.size && met && !by.sure) ({damage, by} = use.tempered(ctx, c, damage, by));
  let past = damage && met && !by.sure ? damage - warded(ctx, c, damage, by.who) : damage;
  if (catalog.size && past && met && !by.sure) past -= use.shelled(ctx, c, past);
  if (catalog.size && past && met && use.absorbs(ctx, c, 'struck', by)) past = 0;
  if (damage && !past && !by.fells && !by.push) return 'blocked';
  // Whoever is linked to it takes a part of that, before anything of its own: it is looked at anew after that.
  const linked = catalog.size && past && met ? use.shares(ctx, c, past, by) : 0;
  if (linked) {
    past -= linked;
    const now = characterOf(ctx, c.key);
    if (!now?.health) return 'hit';
    c = now;
  }
  // Up on something: what isn't meant for them alone is shared with it, the one
  // hit in two parts (ridables.ts). It may break or drop under them, and they
  // may go down off it; whoever is left stays as they are.
  const up = c.mount ? mountOf(ctx, c.key) : undefined, both = !!up && !!past && !by.ends && !by.sure && !exposed(up.kind, 0, by.over);
  const part = both ? shared(up.kind, past, up.row.owed) : undefined;
  if (part) harmRidable(ctx, up!.row, part.ride, part.owed, by.who);
  let health = Math.max(0, c.health - (part?.rider ?? past));
  if (!health && met && catalog.size && use.has(ctx, c.key, 'unyielding')) health = 1;
  // Something it wears may have it up again before it is down.
  if (!health && met && catalog.size && use.falls(ctx, c, by)) {
    const again = characterOf(ctx, c.key);
    if (again?.mount) getOff(ctx, again, true);
    return 'hit';
  }
  if (!health && c.health && met && catalog.size && use.takenFor(ctx, c, part?.rider ?? past, by)) return 'hit';
  if (health !== c.health) saveHealth(ctx, c, health);
  if (catalog.size && health && health < c.health) use.hurt(ctx, c.key, by);
  if (catalog.size && health === 1 && c.health > 1 && !by.quiet) use.event(ctx, c.key, 'low');
  if (health && part && (up!.kind.braced || !part.rider && !by.fells && !by.push)) return 'hit';
  if (health && c.kind === 'ridable') {
    const r = ctx.db.ridable.key.find(whoOf(c.key))!;
    ctx.db.ridable.key.update({...r, fears:by.who === c.key ? '' : by.who, revision:r.revision+1});
    if (kindOf(r.kind)?.braced) return 'hit';
  }
  if (health) {
    // Steady harm, a little at a time, throws nobody off what they are doing.
    const reacting = by.steady ? reactionOf(ctx, c.key) !== 'normal' : react(ctx, c, c.health - health, c.health, by, g);
    // What it was thrown against may have been the end of it.
    if (!characterOf(ctx, c.key)?.health) return 'kill';
    // Hurt while loading what it shoots with, it has to begin again.
    if (!by.steady && health < c.health && ladenBy(ctx, c.key) !== undefined) dropAttack(ctx, c.key);
    if (c.kind === 'creature') provoked(ctx, c, health < c.health, reacting, by, g);
    // Put down, they come off what they were on.
    if (up && putsDown(reactionOf(ctx, c.key))) getOff(ctx, characterOf(ctx, c.key)!, true);
    if (catalog.size && health < c.health) use.struck(ctx, characterOf(ctx, c.key)!, by);
    return 'hit';
  }
  calm(ctx, c.key);
  dropAttack(ctx, c.key);
  if (loadingOf(ctx, c.key)?.loaded) bears(ctx, c.key, false);
  unveil(ctx, c.key);
  if (c.kind === 'ridable') { if (c.health) broken(ctx, whoOf(c.key)); return 'kill'; }
  if (up) getOff(ctx, c, true);
  if (c.kind === 'creature') ctx.db.reaction.roomId.delete(c.roomId);
  if (c.kind !== 'npc') syncClock(ctx, c.roomId);
  if (!c.health) return 'kill';   // it was down already
  if (!beside) { if (!strays) fallen(ctx, c, by.who); people.fell(ctx, c); }
  if (catalog.size) use.felled(ctx, c, by);
  if (c.kind === 'npc') spill(ctx, c);
  return 'kill';
}

// How much of what would hurt a character the wards by them take (ward rows),
// the oldest first: their own and those of whoever may help them (character.ts
// maySupport), near enough with no wall between. Nobody's ward is in the way of
// their own blow at one who is no ally. One with nothing more to take is over.
function warded(ctx:Context, c:Actor, damage:number, who:string):number {
  if (!Number(ctx.db.ward.count()) || catalog.size && use.has(ctx, c.key, 'exposed')) return 0;
  const now = ctx.timestamp.microsSinceUnixEpoch, {roomId} = c;
  let left = damage, seen:{world:ReturnType<typeof arrowWorld>, feud:Feud} | undefined;
  for (const row of [...ctx.db.ward.iter()].sort((a,b)=>a.id<b.id ? -1 : 1)) {
    const shot = left && row.up && row.takes ? ctx.db.projectile.id.find(row.id) : undefined, f = shot && ctx.db.flight.id.find(row.id);
    if (!shot || !f || shot.roomId !== roomId || f.launchedAt + f.end <= now) continue;
    seen ??= {world:arrowWorld(ctx, roomId), feud:feudIn(ctx, roomId)};
    const side = sideOf(ctx, shot);
    if (!maySupport(side, c, seen.feud) || side.key === who && relation(side, c, seen.feud) !== 'ally' || !inBurst(shot, row.radius, targetOf(seen.world, c), seen.world.solid)) continue;
    const taken = Math.min(left, row.takes);
    left -= taken;
    ctx.db.ward.id.update({...row, takes:row.takes - taken});
    if (taken === row.takes) endEarly(ctx, f);
  }
  return damage - left;
}

// Who sees whom, when somebody goes unseen (veil) or a shot shows who is about
// (omen): hidden, whether a foe of theirs doesn't see them; shown, whether
// that side sees them by what one of it left. For what an AI goes after and
// what a client is sent; whatever is on its way at them still lands.
type Seen = Side & {x:number, z:number};
type Looker = Seen & {body?:{x:number, z:number}};
function sightIn(ctx:Reading, roomId:string, feud:Feud) {
  const fogs = catalog.size ? fogsIn(ctx, roomId) : [];
  const veiled = new Set([...ctx.db.veil.iter()].filter(v=>v.roomId===roomId).map(v=>v.key));
  const marked = new Set((veiled.size || fogs.length) && Number(ctx.db.condition.count()) ? [...ctx.db.condition.iter()].filter(r=>r.is==='marked').map(r=>r.key) : []);
  const omens = [...ctx.db.omen.iter()].flatMap(o=>{
    const shot = o.up && o.radius ? ctx.db.projectile.id.find(o.id) : undefined;
    return shot?.roomId === roomId && !shot.stopped ? [{x:shot.x, z:shot.z, radius:o.radius, by:sideOf(ctx, shot)}] : [];
  });
  // One who sees far does so for their whole side.
  if ((veiled.size || fogs.length) && Number(ctx.db.condition.count())) for (const r of ctx.db.condition.iter()) if (r.is === 'farsighted' && !r.resting) {
    const at = whereabouts(ctx, r.key, roomId);
    if (at) omens.push({x:at.x, z:at.z, radius:FARSIGHTED, by:{key:r.key, faction:factionOf(ctx, r.key, roomId), sparing:false}});
  }
  const shown = (by:Side, c:{x:number, z:number}) => omens.some(o=>Math.hypot(c.x-o.x, c.z-o.z) <= o.radius && relation(o.by, by, feud) === 'ally');
  // In a fog that the one who looks isn't in: from outside of it, nobody finds a foe in there.
  const dim = (by:Looker, c:{key:string, x:number, z:number}) => fogs.length > 0 && !marked.has(c.key) && fogged(fogs, by.body ?? by, c) && !shown(by, c);
  // What a whole side can't see, wherever any of them is.
  const unseen = (by:Side, c:Seen) => veiled.has(c.key) && !marked.has(c.key) && relation(by, c, feud) === 'foe' && !shown(by, c);
  return {shown, dim, unseen, fog:fogs.length > 0, hidden:(by:Looker, c:Seen) => unseen(by, c) || dim(by, c) && relation(by, c, feud) === 'foe'};
}
export type Sight = ReturnType<typeof sightIn>;
// Where a player or an NPC of that room is, for a view as much as for a reducer.
function whereabouts(ctx:Reading, key:string, roomId:string):{x:number, z:number} | undefined {
  if (key.startsWith('npc:')) { const b = ctx.db.npcBody.key.find(whoOf(key)); return b?.roomId === roomId ? b : undefined; }
  const p = [...ctx.db.player.iter()].find(p => p.roomId === roomId && playerKey(p.identity) === key);
  return p && (ctx.db.motion.identity.find(p.identity) ?? p);
}
// Whether somebody can do nothing to that one, cowed by them.
const lets = (ctx:Context, key:string, of:string) => catalog.size > 0 && use.cowed(ctx, key, of);
// Whether somebody maddened would hit that one, whoever's side it is on.
const raves = (ctx:Context, by:Side, c:Actor) => catalog.size > 0 && mayRave(by, c) && use.raves(ctx, by.key);
// Whether nothing but that had it hit, or had the blow that threw it there: nobody holds such a hit against them, or has them to thank for it.
const astray = (ctx:Context, by:HitBy, c:Actor) => {
  const who = catalog.size > 0 && !by.strays && by.who && use.raves(ctx, by.who) ? characterOf(ctx, by.who) : undefined;
  return !!by.strays || !!who && !(by.cause === 'shot' ? mayShoot : mayStrike)(who, c, feudIn(ctx, c.roomId));
};
// How long it takes over that, with what is on it.
const stretched = (ctx:Context, key:string, micros:bigint) => catalog.size ? use.paced(ctx, key, micros) : micros;
// Whether an AI doesn't notice somebody who isn't hidden from it (sightIn), lets them be, or takes a likeness for them.
const misses = (ctx:Context, c:Actor, o:{key:string, x:number, z:number}) => catalog.size > 0 && (drawn.misses(ctx, c, o) || use.misses(ctx, c, spot(c), o));
// Where the players are that the room's creature may go after, of those it sees, but for one it was made to forget. Each is where it takes
// them to be: a likeness of theirs (likeness.ts) in their place. Before anybody else the one who taunted it, an NPC as much as a player, if it
// sees them; maddened, whoever is nearest of all it sees, an NPC too. It is nobody's foe, so a fog hides everybody in there from it.
const huntedBy = (ctx:Context, c:Actor, players:readonly Player[], world:ReturnType<typeof arrowWorld>):(Cell & {who:string})[] => {
  const {hidden, dim} = sightIn(ctx, c.roomId, feudIn(ctx, c.roomId));
  const seen = players.filter(p=>p.health>0).map(p=>({who:playerKey(p.identity), as:mindedFor(ctx, c, p)})).filter(({who, as})=>!dim(c, {key:who, ...spot(as)}) && canSee(world, c, targetOf(world, as)))
    .map(({who, as:{x,z}})=>({who,x,z}));
  if (!catalog.size) return seen;
  const first = use.first(ctx, c.key), mad = use.raves(ctx, c.key), theirs = seen.filter(p=>p.who === first);
  if (theirs.length) return theirs;
  const goes = seen.filter(p=>!use.forgot(ctx, c.key, p.who)), other = first && !first.startsWith('player:') ? characterOf(ctx, first) : undefined;
  if (!mad && !other) return goes;
  const far = (o:Cell) => Math.hypot(o.x - c.x, o.z - c.z);
  const finds = (o:Actor) => o.kind === 'npc' && o.health > 0 && o.roomId === c.roomId && mayRave(c, o) && !hidden(c, {...o, ...spot(o)}) && !dim(c, {...o, ...spot(o)}) &&
    !misses(ctx, c, {...o, ...spot(o)}) && canSee(world, c, targetOf(world, o));
  if (other && finds(other)) return [{who:other.key, x:other.x, z:other.z}];
  if (!mad) return goes;
  for (const o of charactersIn(ctx, c.roomId)) if (!o.as?.startsWith('player:') && finds(o)) goes.push({who:o.key, x:o.x, z:o.z});
  return goes.sort((a, b)=>far(a) - far(b)).slice(0, 1);
};
// Whom the room's creature takes a player to be: them, or a likeness of theirs.
const mindedFor = (ctx:Context, c:Actor, p:Player):Actor => {
  const who = playerKey(p.identity), it = catalog.size && drawn.misses(ctx, c, {key:who, x:p.x, z:p.z}) ? drawn.oneOf(ctx, who) : undefined;
  return it && characterOf(ctx, npcKey(it.key)) || playerCharacter(ctx, p);
};
function unveil(ctx:Context, key:string) { if (Number(ctx.db.veil.count())) ctx.db.veil.key.delete(key); }

// What a character has when nothing ails it: a player as they join, one of a
// camp or a town as they came. Undefined for one nobody could say it of: the
// creature, and an NPC that only stands at a post.
function wholeOf(ctx:Context, c:Actor):number | undefined {
  if (c.kind === 'player') return rules.initialPlayerHealth;
  if (c.kind === 'creature' || c.kind === 'ridable') return;
  const key = whoOf(c.key), camp = ctx.db.campUnit.key.find(key);
  return camp ? unitOf(camp)?.health ?? 1 : people.wholeOf(ctx, key);
}
// Whether there is anything to mend: alive, and short of its health.
const ails = (ctx:Context, c:Actor) => c.health > 0 && c.health < (wholeOf(ctx, c) ?? 0) && !(catalog.size && use.unmendable(ctx, c.key));

// Move the whole room to the pack's next seed: new terrain and structures for
// everyone in it, all back at the origin, and a fresh creature on the new ground.
function nextWorld(ctx:Context, roomId:string, actor:Player, sequence:number) {
  // The next on the list that isn't this one: a former list may have had it elsewhere.
  const now = seedOf(ctx, roomId);
  let seedIndex = (ctx.db.room.roomId.find(roomId)?.seedIndex ?? 0) + 1;
  const again = () => numberOf(seedFor(roomId, seedIndex)) === numberOf(now);
  for (let i=1; i < seeds.length && again(); i++) seedIndex++;
  // With no other there is, it is the same world again: clients tell worlds apart by the number.
  if (seedIndex >= 0xffffffff) seedIndex = 0;
  setSeed(ctx, roomId, seedIndex, again() ? now : undefined);
  for (const row of [...ctx.db.lastTile.iter()]) if (row.roomId===roomId) ctx.db.lastTile.delete(row);
  ctx.db.reaction.roomId.delete(roomId);
  ctx.db.entityClock.roomId.delete(roomId);
  clearShots(ctx, roomId);
  clearCamps(ctx, roomId);
  for (const a of [...ctx.db.attack.iter()]) if (a.roomId===roomId) ctx.db.attack.key.delete(a.key);
  ctx.db.strike.id.delete(creatureKey(roomId)+':0');
  ctx.db.attackClock.roomId.delete(roomId);
  for (const h of [...ctx.db.hitState.iter()]) if (h.roomId===roomId) calm(ctx, h.key);
  for (const e of [...ctx.db.explorer.iter()])
    if (e.roomId===roomId) {
      ctx.db.explorer.identity.update({...e,...origin});
      place(ctx, e.identity, roomId, origin, true);
    }
  update(ctx, roomId, joinBudget);
  const g = ground(ctx, roomId);
  const old = ctx.db.entity.roomId.find(roomId);
  const next = rules.initialEntity(origin, g);
  afresh(ctx, roomId);
  if (next && g.walkable(next.x,next.z) && !same(next,origin)) {
    const value = {roomId,x:next.x,z:next.z,health:next.health,revision:(old?.revision ?? 0) + 1};
    if (old) ctx.db.entity.roomId.update(value); else ctx.db.entity.insert(value);
  } else if (old) ctx.db.entity.roomId.delete(roomId);
  const creature = ctx.db.entity.roomId.find(roomId);
  const live = creature?.health ? creature : undefined, here = inRoom(ctx, roomId);
  // Side by side, whoever asked in the middle: each clear of those before.
  const crowd = crowdOf(ctx, roomId), free = roomFor(ctx, roomId, '', crowd);
  for (const p of here) crowd.drop(playerKey(p.identity));
  const asked = playerKey(actor.identity), first = here.filter(p => playerKey(p.identity)===asked);
  let begins:Cell = origin;
  for (const p of [...first, ...here.filter(p => !first.includes(p))]) {
    const town = p.health ? arrival(ctx, roomId, p.identity, crowd) : undefined;
    const at = town ? {x:town.x, z:town.z} : p.health ? placeNear(origin, free, g) : origin;
    if (!at) throw new SenderError('Unavailable'); // and all stay in the world they are in
    if (town) settleIn(ctx, p.identity, town); else if (!same(at, origin)) moveExplorer(ctx, p.identity, at);
    if (town && first.includes(p)) begins = at;
    ctx.db.player.identity.update({...p,...at,equipment:equip(p,at,live)});
    bears(ctx, playerKey(p.identity));
    if (p.health) crowd.put({key:playerKey(p.identity), ...at});
  }
  resetGroundItems(ctx, roomId, ground(ctx, roomId), begins);
  ctx.db.player.identity.update({...ctx.db.player.identity.find(actor.identity)!,actionSeq:sequence});
  syncClock(ctx, roomId);
}

// Where a player comes into the world who has no place in it yet, or gets up
// again, where towns keep scores: at the town that thinks most of them
// (townsfolk.ts arrival). Undefined for a game where they don't, or when none
// has room for them: at the origin then, as ever. crowd: who is there meanwhile.
function arrival(ctx:Context, roomId:string, identity:Player['identity'], crowd?:Whereabouts) {
  if (!repute) return;
  settleScores(ctx, roomId);
  const key = playerKey(identity), scene = sceneOf(ctx, roomId, true), who = {key, faction:ctx.db.allegiance.key.find(key)?.faction ?? ''};
  return people.arrival(ctx, roomId, who, scene, town => scoreOf(ctx, roomId, town, key),
    at => open(scene.columns, at, bodiesNear(ctx, crowd ?? scene.crowd, scene.columns, at, key)));
}
// Put them there, with the ground all round it, on its floor.
function settleIn(ctx:Context, identity:Player['identity'], {x, z, y}:{x:number, z:number, y:number}):Cell {
  moveExplorer(ctx, identity, {x, z}, joinBudget);
  ctx.db.motion.identity.update({...ctx.db.motion.identity.find(identity)!, y});
  return {x, z};
}

// Keep a leaving player's place for ten minutes, for at most 64 players: 64 of
// the playtest room's, and 64 of all the others' together.
function remember(ctx:Context, self:Player, readyAt:bigint, feet:number) {
  const now = ctx.timestamp.microsSinceUnixEpoch;
  const rows = [...ctx.db.lastTile.iter()].filter(row => ofPlaytest(row.roomId) === ofPlaytest(self.roomId));
  for (const row of rows) if (row.until <= now) ctx.db.lastTile.delete(row);
  const alive = rows.filter(row => row.until > now);
  if (alive.length >= 64) ctx.db.lastTile.delete(alive.reduce((a,b) => a.until <= b.until ? a : b));
  const feetSeed = BigInt(ctx.db.room.roomId.find(self.roomId)?.seedIndex ?? 0);
  ctx.db.lastTile.insert({...self, until:now + 600_000_000n, readyAt, feet, feetSeed});
}

// A recovered player stands up on a free cell, which can sit in another chunk.
function moveExplorer(ctx:Context, identity:Player['identity'], at:Cell, budget = crossingBudget) {
  const p = ctx.db.explorer.identity.find(identity)!;
  ctx.db.explorer.identity.update({...p,x:at.x,z:at.z});
  place(ctx, identity, p.roomId, at, true);
  if (Math.floor(at.x/size)!==Math.floor(p.x/size) || Math.floor(at.z/size)!==Math.floor(p.z/size))
    update(ctx,p.roomId,budget);
}

// Sender-scoped: everyone in my room, filtered on the server.
export const playersInMyRoom = db.view({name:'players_in_my_room', public:true},
  t.array(t.row('PlayerInMyRoom', playerRow())), ctx => {
    const self = ctx.db.player.identity.find(ctx.sender);
    return self ? ctx.from.player.where(row=>row.roomId.eq(self.roomId)).build()
                : ctx.from.player.where(row=>row.identity.eq(ctx.sender)).build();
  });

// Sender-scoped: where everyone in my room stands between cells, and for my own
// row the last walk input the server applied.
export const motionInMyRoom = db.view({name:'motion_in_my_room', public:true},
  t.array(t.row('WalkerInMyRoom', motionRow())), ctx => {
    const self = ctx.db.player.identity.find(ctx.sender);
    return self ? ctx.from.motion.where(row=>row.roomId.eq(self.roomId)).build()
                : ctx.from.motion.where(row=>row.identity.eq(ctx.sender)).build();
  });

// Sender-scoped: the NPCs resident in my room. A town's people are everywhere at
// once, so only the near ones; the cells are a little past a player's window.
const FOLK_SEEN = 48;
const shows = (self:Player, n:{key:string, x:number, z:number}) => !n.key.startsWith(self.roomId + '/town:') ||
  Math.max(Math.abs(n.x-self.x), Math.abs(n.z-self.z)) <= FOLK_SEEN;
// And nobody who goes unseen by them (sightIn). Their row and their motion are
// sent or left out together: both are asked of where the body stands, not of the
// row's whole cell, which is off by up to half a cell and across an edge.
function sees(ctx:Reading, self:Player):(n:{key:string, x:number, z:number}) => boolean {
  if (!towns) return n => shows(self, n);
  const stands = (n:{key:string, x:number, z:number}) => ctx.db.npcBody.key.find(n.key) ?? n;
  // Dazed, they see nobody but those next to them (effects.ts DAZED).
  const {roomId} = self, key = playerKey(self.identity), dazed = catalog.size && Number(ctx.db.condition.count()) ? ctx.db.condition.id.find(key + ' dazed') : undefined;
  const near = (n:{x:number, z:number}) => !dazed || dazed.resting || Math.hypot(n.x - self.x, n.z - self.z) <= DAZED;
  if (!Number(ctx.db.veil.count()) && !(catalog.size && fogsIn(ctx, roomId).length)) return n => { const at = stands(n); return near(at) && shows(self, at); };
  const sight = sightIn(ctx, roomId, feudIn(ctx, roomId));
  const at = ctx.db.motion.identity.find(self.identity) ?? self, me = {key, faction:factionOf(ctx, key, roomId), sparing:false, x:at.x, z:at.z};
  return n => {
    const {x, z} = stands(n);
    return near({x, z}) && shows(self, {key:n.key, x, z}) && !sight.hidden(me, {key:npcKey(n.key), x, z, faction:factionOf(ctx, npcKey(n.key), roomId), sparing:true});
  };
}
export const npcsInMyRoom = db.view({name:'npcs_in_my_room', public:true},
  t.array(t.row('VisibleNpc', npcRow())), towns ? ctx => {
    const self = ctx.db.player.identity.find(ctx.sender);
    return self ? [...ctx.db.npc.iter()].filter(n=>n.roomId===self.roomId).filter(sees(ctx, self)) : [];
  } : ctx => {
    const self = ctx.db.player.identity.find(ctx.sender);
    return ctx.from.npc.where(row=>row.roomId.eq(self?.roomId ?? '')).build();
  });

export const entityInMyRoom = db.view({name:'entity_in_my_room', public:true},
  t.array(t.row('VisibleEntity', entityRow())), ctx => {
    const self = ctx.db.player.identity.find(ctx.sender);
    return ctx.from.entity.where(row=>row.roomId.eq(self?.roomId ?? '')).build();
  });

// Items and weapon kits (items.ts). A refused request changes nothing and is
// not an error: a failed call would end the player's browser session, and two
// players reaching for one item at once is ordinary play.
function holder(ctx:Context) {
  const actor = ctx.db.player.identity.find(ctx.sender);
  const lease = ctx.db.explorer.identity.find(ctx.sender);
  if (!itemsOn || !actor || !lease || !ctx.connectionId || !lease.connection.isEqual(ctx.connectionId)) return;
  return actor;
}

// Where the player really stands, between cell centres.
function standing(ctx:Context, actor:Player) {
  const m = ctx.db.motion.identity.find(actor.identity);
  return m && m.roomId===actor.roomId ? {x:m.x, z:m.z} : {x:actor.x, z:actor.z};
}

// Pick an item up off the ground within reach, into the first free backpack
// place. If two players ask for it, the first request the server runs gets it.
export const pickUp = db.reducer({itemId:t.u64()}, (ctx,{itemId}) => {
  const actor = holder(ctx);
  if (actor) perform(ctx, playerCharacter(ctx, actor), {act:'take', item:itemId});
});

// Move one of my items to a backpack place, an armour slot or a kit's hand.
// Whatever is already there swaps into its old place, if that layout is legal.
export const moveItem = db.reducer({itemId:t.u64(), to:t.string()}, (ctx,{itemId,to}) => {
  const actor = holder(ctx);
  if (!actor) return;
  const owner = hexOf(actor.identity);
  const now = carried(ctx, owner);
  const plan = planMove(defs, now, itemId, to, armour, backpack);
  if (!plan) return;
  // Units put on units of the same go onto them, as many as fit.
  const [from, onto] = stacksOn && plan.length > 1 ? plan.map(({id}) => ctx.db.stack.id.find(id)) : [];
  if (from && onto) {
    const all = packed(ctx, owner), [mine, its] = [itemId, plan.find(c => c.id !== itemId)!.id].map(id => all.find(i => i.id === id)!), n = merges(defs, mine, its);
    if (n) {
      ctx.db.stack.id.update({...ctx.db.stack.id.find(its.id)!, amount:its.amount + n});
      if (n === mine.amount) unmake(ctx, itemId); else ctx.db.stack.id.update({...ctx.db.stack.id.find(itemId)!, amount:mine.amount - n});
      return handled(ctx, playerKey(actor.identity), inHands(ctx, playerCharacter(ctx, actor)), {kind:'move', item:mine.def, other:its.def, hidden:true});
    }
  }
  const after = now.map(i => ({...i, slot:plan.find(c => c.id===i.id)?.slot ?? i.slot}));
  if (takesHands(ctx, actor.identity, after)) return;
  const me = playerCharacter(ctx, actor), was = readied(ctx, me), had = inHands(ctx, me);
  const it = now.find(i=>i.id===itemId)!, kind = moved(it.slot, to), other = now.find(i=>i.slot===to)?.def ?? '';
  for (const c of plan) {
    const it = ctx.db.item.id.find(c.id)!;
    putItem(ctx, {...it, slot:c.slot, scope:scopeFor(owner, c.slot, actor.roomId)});
  }
  rearmed(ctx, me, was);
  // What never leaves the backpack and the quick slots is nobody else's to know.
  handled(ctx, me.key, had, {kind, item:it.def, other, hidden:isPrivate(it.slot) && isPrivate(to)});
});

// Sender-scoped: of how many units each item I am shown is, for those that are some of a resource: in my room, and in my backpack.
const stackRow = () => ({id:t.u64().primaryKey(), roomId:t.string(), amount:t.u32()});
export const stacksInMyRoom = db.view({name:'stacks_in_my_room', public:true}, t.array(t.row('StackInMyRoom', stackRow())), ctx => {
  const self = ctx.db.player.identity.find(ctx.sender);
  return ctx.from.item.where(row=>row.scope.eq(self?.roomId ?? '-')).rightSemijoin(ctx.from.stack, (i, s)=>i.id.eq(s.id)).build();
});
export const myStacks = db.view({name:'my_stacks', public:true}, t.array(t.row('MyStack', stackRow())), ctx =>
  ctx.from.item.where(row=>row.scope.eq('pack:'+ctx.sender.toHexString())).rightSemijoin(ctx.from.stack, (i, s)=>i.id.eq(s.id)).build());

// One stroke at a tree, a mine or a deposit within reach, whichever lies most that
// way: the stroke a town's worker does there (townsfolk.ts work), out of the same
// tree, mine or deposit, into my backpack. Without room there for it nothing comes off.
export const gatherIntent = db.reducer({sequence:t.u32(), ax:t.i32(), az:t.i32()}, (ctx, {sequence, ax, az}) => {
  const actor = acts(ctx, sequence);
  if (!actor || !stacksOn || !aimed(ax, az, 0)) return;
  const c = playerCharacter(ctx, actor), scene = sceneOf(ctx, c.roomId), task = people.near(ctx, c, {x:ax, z:az}, scene);
  if (task) perform(ctx, c, {act:'work', task}, scene);
});

// Turn to a shopkeeper or a fence within reach, or away from whoever it was (''). What there is to deal in is in trade_lines from then on.
export const tradeWith = db.reducer({sequence:t.u32(), trader:t.string()}, (ctx, {sequence, trader}) => {
  const actor = acts(ctx, sequence);
  if (!actor || !stacksOn) return;
  const c = playerCharacter(ctx, actor);
  ctx.db.dealing.key.delete(c.key);
  if (trader && across(ctx, c, trader, sceneOf(ctx, c.roomId), DEAL.open)) ctx.db.dealing.insert({key:c.key, roomId:c.roomId, trader});
});
// Buy so many of something from them (side 'buy') or sell them so many ('sell'), for no more or no less gold than I was shown.
// If it isn't to be had like that any more nothing happens, and trade_lines says what is.
export const tradeIntent = db.reducer({sequence:t.u32(), what:t.string(), side:t.string(), n:t.u32(), gold:t.u32()}, (ctx, {sequence, what, side, n, gold}) => {
  const actor = acts(ctx, sequence), open = actor && ctx.db.dealing.key.find(playerKey(actor.identity));
  if (open && (side === 'buy' || side === 'sell')) perform(ctx, playerCharacter(ctx, actor), {act:'trade', trader:open.trader, what, side, n, gold});
});
// What I could buy and sell with whoever I am dealing with, each at its price now (stalls.ts Offer). No rows: nobody, or not any more.
export const tradeLines = db.view({name:'trade_lines', public:true}, t.array(t.row('TradeLine', {key:t.string(), trader:t.string(), side:t.string(),
  kind:t.string(), what:t.string(), def:t.string(), n:t.u32(), gold:t.u32(), have:t.u32(), want:t.u32(), why:t.string()})), view => {
  const row = view.db.dealing.key.find(playerKey(view.sender)), ctx = view as unknown as Context; // only looks
  const at = row && people.counter(ctx, row.trader);
  return at ? offers(defs, at.stand, packed(ctx, hexOf(view.sender)), backpack).map(o=>({...o, trader:row.trader})) : [];
});

// The homes of my room I could buy, with what each costs now, and those that are mine. x, z: at the door. One that is not in here is not to be had.
export const homesInMyRoom = db.view({name:'homes_in_my_room', public:true}, t.array(t.row('HomeInRoom', {key:t.string(), town:t.string(), name:t.string(),
  x:t.i32(), z:t.i32(), beds:t.u32(), gold:t.u32(), mine:t.bool()})), ctx => {
  const self = ctx.db.player.identity.find(ctx.sender);
  return self && stacksOn ? people.homesFor(ctx as unknown as Context, self.roomId, playerKey(self.identity)) : []; // only looks
});
// Buy the home I stand in, for no more gold than I was shown.
export const buyHomeIntent = db.reducer({sequence:t.u32(), home:t.string(), gold:t.u32()}, (ctx, {sequence, home, gold}) => {
  const actor = acts(ctx, sequence);
  if (actor) perform(ctx, playerCharacter(ctx, actor), {act:'buyHome', home, gold});
});
// Put one of my items away in a home of mine that I stand in, and take one back out.
export const keepAtHome = db.reducer({itemId:t.u64(), home:t.string()}, (ctx, {itemId, home}) => {
  const actor = holder(ctx);
  if (actor) perform(ctx, playerCharacter(ctx, actor), {act:'keep', item:itemId, work:home});
});
export const fetchFromHome = db.reducer({itemId:t.u64()}, (ctx, {itemId}) => {
  const actor = holder(ctx);
  if (actor) perform(ctx, playerCharacter(ctx, actor), {act:'fetch', item:itemId});
});

// Put one of my items on the ground where I stand.
export const dropItem = db.reducer({itemId:t.u64()}, (ctx,{itemId}) => {
  const actor = holder(ctx);
  if (actor) perform(ctx, playerCharacter(ctx, actor), {act:'drop', item:itemId});
});

// Select the active weapon kit. A kit with items is ready after handling;
// only an empty kit gives free hands.
export const setKit = db.reducer({kit:t.u8()}, (ctx,{kit}) => {
  const actor = holder(ctx);
  if (!actor || !Number.isInteger(kit) || kit < 0 || kit >= kitCount) return;
  if (takesHands(ctx, actor.identity, carried(ctx, hexOf(actor.identity)), {activeKit:kit})) return;
  const had = inHands(ctx, playerCharacter(ctx, actor));
  refreshStance(ctx, actor.identity, actor.roomId, {activeKit:kit});
  dropAttack(ctx, playerKey(actor.identity));
  handled(ctx, playerKey(actor.identity), had);
});

// Legacy wire reducer, intentionally inert for manual holstering.
export const setDrawn = db.reducer({drawn:t.bool()}, (ctx,{drawn}) => {
  const actor = holder(ctx);
  if (!actor) return;
  // Kept for published clients, but no manual holster or drawer exists.
  // No change to gear, attack, or active kit; normalize only a stale save.
  refreshStance(ctx, actor.identity, actor.roomId);
});

// Switch the active kit's versatile weapon between one and two hands. Two
// hands only while the off hand is empty.
export const setGrip = db.reducer({twoHanded:t.bool()}, (ctx,{twoHanded}) => {
  const actor = holder(ctx);
  if (!actor) return;
  const s = {...noStance, ...(ctx.db.stance.identity.find(actor.identity) ?? {})};
  if (!canGrip(defs, carried(ctx, hexOf(actor.identity)), s, !!twoHanded)) return;
  const bit = 1 << s.activeKit;
  refreshStance(ctx, actor.identity, actor.roomId, {gripMask:twoHanded ? s.gripMask | bit : s.gripMask & ~bit});
  dropAttack(ctx, playerKey(actor.identity));
});

// Sender-scoped: items on the ground in my room and everyone's worn and held items.
export const itemsInMyRoom = db.view({name:'items_in_my_room', public:true},
  t.array(t.row('ItemInMyRoom', {id:t.u64(), ...itemFields()})), ctx => {
    const self = ctx.db.player.identity.find(ctx.sender);
    return ctx.from.item.where(row=>row.scope.eq(self?.roomId ?? '-')).build();
  });

// Hands that are done are free again, or have what they reached for. The clock
// stops when no hands are busy.
export const gearTurn = db.reducer({onSchedule:gearClock}, {clock:gearClock.rowType}, (ctx,{clock}) => {
  if (ctx.connectionId !== null || !ctx.sender.isEqual(ctx.databaseIdentity))
    throw new SenderError('server timer only');
  const {roomId} = clock;
  if (ctx.db.gearClock.roomId.find(roomId)?.scheduledId !== clock.scheduledId) return;
  const now = ctx.timestamp.microsSinceUnixEpoch, busy = [...ctx.db.gear.iter()].filter(g=>g.roomId===roomId && g.until);
  for (const g of busy) if (g.until <= now) {
    ctx.db.gear.key.update({...g, until:0n});
    if (g.target !== 'player') continue;
    const s = [...ctx.db.stance.iter()].find(s=>playerKey(s.identity)===g.key);
    if (s) refreshStance(ctx, s.identity, s.roomId);
    // Whoever left with busy hands has nothing more to tell.
    if (!s || !ctx.db.player.identity.find(s.identity)) ctx.db.gear.key.delete(g.key);
  }
  if (!busy.some(g=>g.until > now)) ctx.db.gearClock.roomId.delete(roomId);
});

// Sender-scoped: everyone's latest gear change in my room (gear), without the
// server's clock. What somebody else moves about in their backpack has no name.
export const gearInMyRoom = db.view({name:'gear_in_my_room', public:true},
  t.array(t.row('GearChange', gearFields())), ctx => {
    const self = ctx.db.player.identity.find(ctx.sender);
    if (!self) return [];
    const mine = playerKey(self.identity);
    return [...ctx.db.gear.iter()].filter(g=>g.roomId===self.roomId)
      .map(({until:_u, hidden, ...g})=>hidden && g.key !== mine ? {...g, item:'', other:''} : g);
  });

// Sender-scoped: what is in my backpack.
export const myBackpack = db.view({name:'my_backpack', public:true},
  t.array(t.row('BackpackItem', {id:t.u64(), ...itemFields()})), ctx =>
    ctx.from.item.where(row=>row.scope.eq('pack:'+ctx.sender.toHexString())).build());

// Sender-scoped: what I have put away in homes, wherever they are. home: the building it is in, by its key. amount: how many units, 0 for a piece of gear.
export const myThingsAtHome = db.view({name:'my_things_at_home', public:true},
  t.array(t.row('ThingAtHome', {id:t.u64(), home:t.string(), def:t.string(), amount:t.u32()})), ctx =>
    itemsOn ? piecesOf(ctx, homeFor(playerKey(ctx.sender))).map(({id, slot, def})=>({id, home:slot, def, amount:ctx.db.stack.id.find(id)?.amount ?? 0})) : []);

// Sender-scoped: every player's active kit, drawn state, grip and free hands.
// Raise or lower a blocking item (a shield) in the drawn kit. Refused
// without one; lowered by itself when the kit is holstered, switched or
// loses the shield (refreshStance). This is the contract older clients call,
// unchanged: a shield raised this way has no facing, so it blocks no melee
// strike (meleeBlockArc); setGuard raises it with one.
export const setBlocking = db.reducer({blocking:t.bool()}, (ctx,{blocking}) => raiseGuard(ctx, !!blocking, 0, 0));

// setBlocking with where the player faces: ax, az in world axes like
// swingIntent's (each up to 1000000). Send it as the shield goes up and again
// as the player turns while blocking, so meleeBlockArc measures from where the
// shield faces. 0, 0 raises it with no facing, which blocks nothing.
export const setGuard = db.reducer({blocking:t.bool(), ax:t.i32(), az:t.i32()}, (ctx,{blocking,ax,az}) => raiseGuard(ctx, !!blocking, ax, az));

function raiseGuard(ctx:Context, blocking:boolean, ax:number, az:number) {
  const actor = holder(ctx);
  if (!actor) return;
  if (blocking && !holding(ctx, actor.identity)?.canBlock) return;
  // With melee blocking on, no guard while flinching, staggered or knocked
  // down: the reaction broke it.
  if (blockArc && blocking && reactionOf(ctx, playerKey(actor.identity)) !== 'normal') return;
  // Nor asleep.
  if (blocking && catalog.size && use.asleep(ctx, playerKey(actor.identity))) return;
  // Nor while sprinting or recovering from it.
  if (blocking && winded(ctx, playerKey(actor.identity))) return;
  // Nor before it is in hand, or while something else is on its way there.
  if (blocking && handsBusy(ctx, playerKey(actor.identity))) return;
  refreshStance(ctx, actor.identity, actor.roomId, {blocking});
  const len = Number.isInteger(ax) && Number.isInteger(az) && Math.abs(ax) <= 1_000_000 && Math.abs(az) <= 1_000_000
    ? Math.hypot(ax, az) : 0;
  const up = ctx.db.stance.identity.find(actor.identity)?.blocking;
  const old = ctx.db.guard.identity.find(actor.identity);
  if (up && len) {
    const value = {identity:actor.identity, x:ax/len, z:az/len};
    if (old) ctx.db.guard.identity.update(value); else ctx.db.guard.insert(value);
  } else if (old) ctx.db.guard.identity.delete(actor.identity);
}


// Whether a target's raised shield takes a melee strike that comes from
// `from`: the game turns blocking on, the target holds a blocking item raised
// in a drawn kit with a facing, and the strike comes from within blockArc of
// that facing. From behind, from the very spot it stands on, or with the
// shield lowered, the strike lands as usual.
/** Which way somebody holds their raised shield, if they do. */
function shieldUp(ctx:Context, identity:Player['identity']) {
  return ctx.db.stance.identity.find(identity)?.blocking && holding(ctx, identity)?.canBlock ? ctx.db.guard.identity.find(identity) ?? undefined : undefined;
}
function shieldTakes(ctx:Context, target:Player, from:{x:number, z:number}):boolean {
  if (!blockArc || !target.health) return false;
  const g = shieldUp(ctx, target.identity);
  if (!g) return false;
  const here = standing(ctx, target);
  if (Math.hypot(from.x - here.x, from.z - here.z) < 1e-6) return false;
  return inFront(here.x, here.z, g.x, g.z, from.x, from.z, Infinity, blockArc);
}

// Record a strike a raised shield took, once: the same attacker's same swing
// never counts twice for one target.
function recordBlock(ctx:Context, target:Player, by:string, cause:'swing' | 'counter', swingSeq:number, from:{x:number, z:number}) {
  const last = ctx.db.block.identity.find(target.identity);
  if (last && cause === 'swing' && last.cause === 'swing' && last.by === by && last.swing === swingSeq) return;
  const value = {identity:target.identity, roomId:target.roomId, seq:((last?.seq ?? 0) + 1)>>>0, by, cause,
    swing:swingSeq, fromX:from.x, fromZ:from.z};
  if (last) ctx.db.block.identity.update(value); else ctx.db.block.insert(value);
}

// The Bash control (impact.ts): a shield bash while blocking with a shield,
// else a kick with both feet on the ground. ax, az: the way the player
// faces, in world axes (0, 0 counts anything in reach). It shares the action
// sequence and recovery time with actionIntent and shootIntent; a bash that
// meets nobody still uses them. A landed bash takes its damage (none by
// default) and rolls a reaction with its Impact (a shield's own Impact adds
// to a shield bash).
export const bashIntent = db.reducer({sequence:t.u32(), ax:t.i32(), az:t.i32()}, (ctx,{sequence,ax,az}) => {
  const actor = ctx.db.player.identity.find(ctx.sender);
  const lease = ctx.db.explorer.identity.find(ctx.sender);
  if (!actor || !lease || !ctx.connectionId || !lease.connection.isEqual(ctx.connectionId))
    throw new SenderError('Not an active player');
  if (sequence !== actor.actionSeq + 1) return;
  ctx.db.player.identity.update({...actor,actionSeq:sequence});
  if (Number.isInteger(ax) && Number.isInteger(az) && Math.abs(ax) <= 1_000_000 && Math.abs(az) <= 1_000_000)
    perform(ctx, playerCharacter(ctx, actor), {act:'bash', ax, az});
});

// A character's shield bash or kick (Bash control, impact.ts), player or NPC.
// Not from a seat, nor by what isn't on two feet of its own: the creature or a ridable. In
// the air (a jump) there is no kick, nor with hands on a wall, a ladder or a
// ledge (walk.ts clinging: a mantle, a hang from a ledge, or a climb stopped at a
// capped face, all with no vertical speed). Otherwise a walker without vertical
// speed is on the ground.
function bash(ctx:Context, c:Actor, ax:number, az:number, world:ReturnType<typeof arrowWorld>) {
  const now = ctx.timestamp.microsSinceUnixEpoch, {body, roomId} = c;
  if (!c.health || now < c.readyAt || c.mount || c.kind === 'creature' || c.kind === 'ridable') return;
  const grounded = !body || (body.vy === 0 && !clinging(body.grip));
  const kind = bashKind(!!c.identity && !!ctx.db.stance.identity.find(c.identity)?.blocking, grounded && !upLadder(ctx, c));
  if (!kind) return;
  // It takes the place of a readied attack, and shows whoever went unseen when it lands.
  dropAttack(ctx, c.key);
  const move = bashMoves[kind];
  if (move.cooldownMicros > 0n) delay(ctx, c, now + move.cooldownMicros);
  const at = spot(c), feet = feetOf(world, c), feud = feudIn(ctx, roomId), g = ground(ctx, roomId);
  const clear = clearFrom(world, at, feet + (body ? heightOf(body) : BODY)*CHEST);
  // The nearest in front, on the same floor: the same x, z a storey up or down is
  // out of reach. A move for foes (impact.ts BashMove) meets whom a swing would, asking the
  // game's sweepHit whether they count (as 'shield' or 'kick'), with nothing
  // solid between; the creature always counts. One that isn't is for the creature alone.
  let foe:Actor | undefined, near = Infinity;
  for (const o of charactersIn(ctx, roomId)) {
    if (!o.health || o.key === c.key || (!move.foes && o.kind !== 'creature')) continue;
    const there = spot(o), away = Math.hypot(there.x - at.x, there.z - at.z);
    if (away >= near || !inFront(at.x, at.z, ax, az, there.x, there.z, move.reach, move.arc) || Math.abs(feet - feetOf(world, o)) >= BODY) continue;
    if (move.foes) {
      if (o.kind !== 'creature' && (!(mayStrike(c, o, feud) || raves(ctx, c, o)) || lets(ctx, c.key, o.key) || rules.sweepHit?.({x:c.x, z:c.z, equipment:kind}, victimOf(ctx, c, o, feud), g) === undefined)) continue;
      const way = toward(at, there);
      if (way && clear(way.x, way.z, away) < away) continue;
    }
    foe = o; near = away;
  }
  showBlow(ctx, c, kind, kind, 0);
  if (!foe) { endBlow(ctx, c.key, 0, 'miss'); return; }
  const impact = move.impact + (kind === 'kick' ? c.skills.kick : c.identity ? holding(ctx, c.identity)?.shieldImpact ?? 0 : 0);
  const how = hitCharacter(ctx, foe, move.damage, g, {who:c.key, impact, cause:kind === 'shield' ? 'bash' : 'kick', weapon:kind, from:at});
  endBlow(ctx, c.key, 0, how);
  if (catalog.size && how !== 'blocked') use.event(ctx, c.key, 'bashed', foe);
}
// Somebody of a town on a ladder has both hands and feet to it (townsfolk.ts).
const upLadder = (ctx:Context, c:Actor) => !c.identity && !!towns && !!ctx.db.folk.key.find(whoOf(c.key))?.climbing;

// The melee swing (sweep.ts): the server picks the strike's side, the other
// way from the last one whatever the movement, sweeps the drawn weapon's arc (wider with
// Cleave) in front of the player, and hits the targets the game counts in the
// order the blade meets them, each once, up to Pierce + 1, stopping at solid
// geometry. Each hit goes through the same path as any other (Impact,
// reactions, death). The swing is replicated (swings_in_my_room) so every
// client draws the same direction, width and stop. strafe is accepted from
// older clients and no longer picks a side. ax, az: where the player faces, like bashIntent. It shares the
// action sequence and recovery time with actionIntent, shootIntent and
// bashIntent. Telegraphed (a wind-up in the sweep or a weapon's timing) it
// is a press, exactly like windUp: the strike lands once the wind-up has run.
export const swingIntent = db.reducer({sequence:t.u32(), ax:t.i32(), az:t.i32(), strafe:t.i32()}, (ctx,{sequence,ax,az,strafe}) => {
  const {actor} = attacker(ctx);
  if (sequence !== actor.actionSeq + 1) return;
  ctx.db.player.identity.update({...actor,actionSeq:sequence});
  perform(ctx, playerCharacter(ctx, actor), {act:'swing', ax, az, strafe});
});

// The bound connection's player and their lease, or a SenderError.
function attacker(ctx:Context) {
  const actor = ctx.db.player.identity.find(ctx.sender);
  const lease = ctx.db.explorer.identity.find(ctx.sender);
  if (!actor || !lease || !ctx.connectionId || !lease.connection.isEqual(ctx.connectionId))
    throw new SenderError('Not an active player');
  return {actor, lease};
}
const aimed = (ax:number, az:number, strafe:number) => Number.isInteger(ax) && Number.isInteger(az) &&
  Number.isInteger(strafe) && Math.abs(ax) <= 1_000_000 && Math.abs(az) <= 1_000_000 && Math.abs(strafe) <= 1;
// A drawn kit's weapon swings as it is; otherwise the loadout's equipment,
// unless the game's weapons come only from kits (kitsOnly): then a holstered
// player has only their fists, if the game has any, even with an old loadout
// kept on a resume.
const meleeWeapon = (ctx:Context, actor:Player) =>
  wielded(ctx, actor.identity) ?? (rules.kitsOnly || !actor.loadout ? undefined : actor.equipment);

// Telegraphed melee. windUp is one press (mouse down): it starts the drawn
// weapon's wind-up (its swing timing, else sweep.windupMicros), which every
// client sees, and the strike follows by itself once that has run: a quick
// cut (activeMicros), then the weapon's recovery (recoveryMicros) before the
// next wind-up can begin. Nothing about the button after the press matters:
// letting go early neither cancels nor changes the strike, and holding it
// neither delays it nor repeats it. A press during a wind-up, a cut or a
// recovery buffers one next attack (one only: a further press is dropped),
// which winds up as soon as the recovery ends and then strikes by itself.
// cancelAttack drops the buffered attack (focus or pointer lock lost); one
// already winding up still lands. A reaction, going down, leaving, a kit
// change, a change of the weapon in hand or a bash drops it all. With a weapon
// in each hand, or bare hands, they take turns: each attack winds up, reaches
// and lands as its own hand's does (attackHand). windUp
// shares the action sequence with the other actions; ax, az and strafe are as
// for swingIntent, taken at the press. releaseAttack is kept for older
// clients and does nothing.
export const windUp = db.reducer({sequence:t.u32(), ax:t.i32(), az:t.i32(), strafe:t.i32()}, (ctx,{sequence,ax,az,strafe}) => {
  const {actor} = attacker(ctx);
  if (sequence !== actor.actionSeq + 1) return;
  ctx.db.player.identity.update({...actor,actionSeq:sequence});
  perform(ctx, playerCharacter(ctx, actor), {act:'swing', ax, az, strafe, press:true});
});

export const releaseAttack = db.reducer({ax:t.i32(), az:t.i32(), strafe:t.i32()}, ctx => {
  attacker(ctx);
});

export const cancelAttack = db.reducer({}, ctx => {
  const {actor} = attacker(ctx);
  const row = ctx.db.attack.key.find(playerKey(actor.identity));
  if (!row || !pending(row)) return;
  const now = ctx.timestamp.microsSinceUnixEpoch;
  if (!row.strikeAt || row.startsAt > now) dropAttack(ctx, row.key);
  else if (row.queued) writeAttack(ctx, {...row, queued:0});
});

const pending = (row:{phase:string}) => row.phase === 'windup' || row.phase === 'release';
const pendingAttack = (ctx:Context, key:string) => {
  const row = Number(ctx.db.attack.count()) ? ctx.db.attack.key.find(key) : undefined;
  return !!row && pending(row);
};

// Mouse down, or an AI's mind made up: start a wind-up now, or buffer one next
// attack.
function press(ctx:Context, c:Actor, ax:number, az:number, strafe:number) {
  if (!c.health || !aimed(ax, az, strafe)) return;
  const hand = attackHand(ctx, c);
  if (!swings(hand)) return;
  const {key} = c;
  const row = ctx.db.attack.key.find(key);
  const now = ctx.timestamp.microsSinceUnixEpoch;
  if (row && pending(row)) {
    // Winding up: this press is the one buffered next attack. One already
    // buffered, or this attack itself waiting out a recovery: dropped.
    // Nor is any while something is being used.
    if (row.queued || row.startsAt > now || row.side === 'use') return;
    writeAttack(ctx, {...row, queued:1, qax:ax, qaz:az, qstrafe:strafe});
    return;
  }
  // No readying while flinching, staggered or knocked down.
  if (stunned(ctx, key)) return;
  // During a cut or its recovery it waits for the recovery to end.
  begin(ctx, c, hand, hand.weapon, row?.seq ?? 0, c.readyAt > now ? c.readyAt : now, ax, az, strafe);
}

// A new attack's wind-up, from startsAt: the strike is due when the weapon in
// hand's wind-up has run. The creature's reads windup, as clients know its tell.
function begin(ctx:Context, c:Actor, hand:Hand, weapon:string, lastSeq:number, startsAt:bigint, ax:number, az:number, strafe:number) {
  const windupMicros = stretched(ctx, c.key, timingOf(hand.swing).windupMicros);
  unveil(ctx, c.key);
  const strikeAt = startsAt + windupMicros;
  writeAttack(ctx, {key:c.key, roomId:c.roomId, target:c.kind, who:whoOf(c.key),
    seq:(lastSeq + 1)>>>0, phase:c.kind === 'creature' ? 'windup' : 'release', delay:0n, windup:windupMicros, weapon,
    ...cutOf(ctx, c, hand),
    startsAt, strikeAt, ax, az, strafe, queued:0, qax:0, qaz:0, qstrafe:0});
  if (strikeAt <= ctx.timestamp.microsSinceUnixEpoch) strikeDue(ctx, ctx.db.attack.key.find(c.key)!);
  else tickAttacks(ctx, c.roomId);
}

// Write an attack row, with its delay counted from now.
function writeAttack(ctx:Context, value:Attack) {
  const now = ctx.timestamp.microsSinceUnixEpoch;
  const v = {...value, delay:pending(value) && value.startsAt > now ? value.startsAt - now : 0n};
  if (ctx.db.attack.key.find(v.key)) ctx.db.attack.key.update(v); else ctx.db.attack.insert(v);
}
type Attack = NonNullable<ReturnType<Context['db']['attack']['key']['find']>>;

// Interrupted: whatever was readied, released or buffered never lands.
function dropAttack(ctx:Context, key:string) {
  if (!Number(ctx.db.attack.count())) return;
  const row = ctx.db.attack.key.find(key);
  if (row && pending(row)) writeAttack(ctx, {...row, phase:'cancel', strikeAt:0n, queued:0});
  if (row?.side === 'shot') ctx.db.aiming.key.delete(key);
  if (row?.side === 'use' && pending(row)) use.broke(ctx, key, row.strikeAt);
}

// Keep the room's attack clock running while a strike is due.
function tickAttacks(ctx:Context, roomId:string) {
  if (!ctx.db.attackClock.roomId.find(roomId))
    ctx.db.attackClock.insert({scheduledId:0n, scheduledAt:ScheduleAt.interval(TICK_MICROS), roomId});
}

// Land every strike that is due in a room. The clock stops when none is left.
export const attackTurn = db.reducer({onSchedule:attackClock}, {clock:attackClock.rowType}, (ctx,{clock}) => {
  if (ctx.connectionId !== null || !ctx.sender.isEqual(ctx.databaseIdentity))
    throw new SenderError('server timer only');
  const {roomId} = clock;
  if (ctx.db.attackClock.roomId.find(roomId)?.scheduledId !== clock.scheduledId) return;
  const now = ctx.timestamp.microsSinceUnixEpoch;
  const due = [...ctx.db.attack.iter()].filter(a=>a.roomId===roomId && pending(a) && a.strikeAt && a.strikeAt <= now)
    .sort((a,b)=>a.strikeAt<b.strikeAt ? -1 : a.strikeAt>b.strikeAt ? 1 : a.key<b.key ? -1 : 1);
  for (const a of due) {
    const row = ctx.db.attack.key.find(a.key);
    if (row && pending(row) && row.strikeAt && row.strikeAt <= now) strikeDue(ctx, row);
  }
  if (![...ctx.db.attack.iter()].some(a=>a.roomId===roomId && pending(a) && a.strikeAt))
    ctx.db.attackClock.roomId.delete(roomId);
});

// A due strike lands, whoever wound it up.
function strikeDue(ctx:Context, row:Attack) {
  const c = characterOf(ctx, row.key);
  const now = ctx.timestamp.microsSinceUnixEpoch;
  if (row.side === 'use') {
    writeAttack(ctx, {...row, phase:'strike', strikeAt:0n, queued:0});
    if (!use.goes(ctx, row.key)) use.broke(ctx, row.key, row.strikeAt);
    return;
  }
  if (row.side === 'shot') {
    const hand = c && handOf(ctx, c);
    const aim = ctx.db.aiming.key.find(row.key);
    if (!c?.health || !aim || hand?.shoots !== row.weapon || c.roomId !== row.roomId || now < c.readyAt ||
        stunned(ctx, row.key) || winded(ctx, row.key) || muted(ctx, c)) { dropAttack(ctx, row.key); return; }
    const loads = !!shotFrom(c, hand)?.loads;
    if (loads && loadingOf(ctx, row.key)?.held !== heldBy(ctx, c, hand)) { dropAttack(ctx, row.key); return; }
    ctx.db.aiming.key.delete(row.key);
    if (loads) {
      writeAttack(ctx, {...row, phase:'loaded', strikeAt:0n, queued:0});
      bears(ctx, c.key, true);
      return;
    }
    writeAttack(ctx, {...row, phase:'strike', strikeAt:0n, queued:0});
    shoot(ctx, c, aim.ax, aim.ay, aim.az, arrowWorld(ctx, c.roomId), row);
    return;
  }
  const hand = c && attackHand(ctx, c);
  // The strike lands with the weapon and arc the wind-up showed, or not at all.
  if (!c || !hand || !swings(hand) || !c.health || c.roomId !== row.roomId || now < c.readyAt ||
      hand.weapon !== row.weapon || arcFor(hand, 0) !== row.arc && arcFor(hand, SWEEPING) !== row.arc ||
      stunned(ctx, row.key) || winded(ctx, row.key)) { dropAttack(ctx, row.key); return; }
  writeAttack(ctx, {...row, phase:'strike', strikeAt:0n, queued:0});
  swingNow(ctx, c, hand, hand.weapon, row.ax, row.az, row);
  // The buffered press winds up as the recovery ends, with the hand whose turn it is.
  if (row.queued) {
    const after = characterOf(ctx, row.key)!, next = attackHand(ctx, after);
    if (swings(next)) begin(ctx, after, next, next.weapon, row.seq, after.readyAt > now ? after.readyAt : now, row.qax, row.qaz, row.qstrafe);
  }
}

// One swing now: it releases its crescent (sweep.ts), then its recovery runs
// before the next can begin. A player's swing row says what the swing is at once
// (seq, side, arc, facing, weapon) with reason '' and no hits while the
// crescent flies; the shot tick fills reason and hits in when it stops, and
// adds a strike row for each target as the crescent meets it. landed is the
// attack row whose wind-up this ends, if it had one. A blow for one player
// (the creature's counter) goes straight to them instead: no crescent.
function swingNow(ctx:Context, c:Actor, hand:Hand, weapon:string, ax:number, az:number, landed?:Attack) {
  const {activeMicros} = timingOf(hand.swing), recoveryMicros = stretched(ctx, c.key, timingOf(hand.swing).recoveryMicros);
  unveil(ctx, c.key);
  if (activeMicros + recoveryMicros > 0n) delay(ctx, c, ctx.timestamp.microsSinceUnixEpoch+activeMicros+recoveryMicros);
  // As wide as it was wound up, whatever has worn off since.
  const arc = landed?.arc ?? cutOf(ctx, c, hand).arc, cut = {...cutOf(ctx, c, hand), arc};
  const len = Math.hypot(ax, az);
  const facing = len ? {x:ax/len, z:az/len} : {x:0, z:1};
  const seq = showSwing(ctx, c, {weapon, ...cut, facing}, landed);
  const part = c.mount && mountOf(ctx, c.key)?.kind.weapon ? 'mount' : hand.side === PAIR[1] ? 'off' : 'main';
  showBlow(ctx, c, part, weapon, seq);
  if (hand.only) { endBlow(ctx, c.key, seq, landCounter(ctx, c, seq)); return; }
  const world = arrowWorld(ctx, c.roomId);
  clearStrikes(ctx, byOf(c.key));
  coated(ctx, c, hand, [releaseCrescent(ctx, world, c, {feet:feetOf(world, c), facing, arc, pierce:hand.pierce + (catalog.size ? use.deeper(ctx, c.key) : 0), impact:hand.impact, weapon, seq, activeMicros})]);
}

// The counter reaches the one it was meant for, if they are still there and
// within the game's counterDamage of its cell; hit or miss, it is spent. Returns
// what came of it.
function landCounter(ctx:Context, c:Actor, seq:number):Outcome {
  const id = c.key+':0';
  ctx.db.strike.id.delete(id);
  const foe = setOn(ctx, c), g = ground(ctx, c.roomId);
  ctx.db.reaction.roomId.delete(c.roomId);
  const damage = foe ? rules.counterDamage(c, nextCell(c, foe), g) : 0;
  if (!foe || damage <= 0) return 'miss';
  const at = spot(foe), y = feetOf(arrowWorld(ctx, c.roomId), foe);
  const outcome = strikeCharacter(ctx, foe, damage, g,
    {who:c.key, impact:0, cause:'counter', weapon:'', from:spot(c)}, 0);
  ctx.db.strike.insert({id, roomId:c.roomId, by:byOf(c.key), swing:seq, place:0, target:targetName(foe.key), outcome, ...at, y});
  return outcome;
}

// Tell the room of a blow as it is let go (blow).
type Outcome = 'hit' | 'kill' | 'blocked' | 'wall' | 'miss';
const blowsOf = (key:string) => [key+'/0', key+'/1'];
function showBlow(ctx:Context, c:Actor, part:string, weapon:string, swing:number) {
  const seq = (Math.max(...blowsOf(c.key).map(id => ctx.db.blow.id.find(id)?.seq ?? 0)) + 1)>>>0, id = blowsOf(c.key)[seq % 2];
  const row = {id, key:c.key, roomId:c.roomId, target:c.kind, who:whoOf(c.key), seq, part, weapon, outcome:'', swing};
  if (ctx.db.blow.id.find(id)) ctx.db.blow.id.update(row); else ctx.db.blow.insert(row);
}
// What came of the one that went with this swing, the first time it is known.
function endBlow(ctx:Context, key:string, swing:number, outcome:Outcome) {
  for (const id of blowsOf(key)) {
    const row = ctx.db.blow.id.find(id);
    if (row && row.swing === swing && !row.outcome) ctx.db.blow.id.update({...row, outcome});
  }
}
function forgetBlows(ctx:Context, key:string) {
  for (const id of blowsOf(key)) ctx.db.blow.id.delete(id);
}

// Release a swing's crescent from where the swinger stands. It travels at
// chest height: solid geometry there stops it.
function releaseCrescent(ctx:Context, world:ReturnType<typeof arrowWorld>, c:Actor, s:{feet:number,
    facing:{x:number, z:number}, arc:number, pierce:number, impact:number, weapon:string, seq:number, activeMicros:bigint}) {
  const {facing, arc, feet, seq, weapon} = s, at = spot(c), reach = strikeReach(weapon);
  const chest = feet + (c.body ? heightOf(c.body) : BODY) * CHEST;
  const {range, walled} = crescentRange(facing, arc, reach, clearFrom(world, at, chest), sweepRules.step);
  const speed = crescentSpeed(reach, s.activeMicros);
  let end = micros(range / speed);
  if (end < 1n) end = 1n;
  const id = launchShot(ctx, {roomId:c.roomId, owner:ownerOf(ctx, c), kind:CRESCENT, origin:{x:at.x, y:chest, z:at.z},
    velocity:{x:facing.x*speed, y:0, z:facing.z*speed}, gravity:0, end, until:end, pierce:s.pierce, damage:0, impact:s.impact}, c);
  ctx.db.crescent.insert({id, seq, weapon, arc, feet, chest, range, walled});
  return id;
}

// How far from `at` a crescent travels along unit direction (dx, dz) at
// height y before something solid, up to distance.
const clearFrom = (world:ReturnType<typeof arrowWorld>, at:{x:number, z:number}, y:number) =>
  (dx:number, dz:number, distance:number) => {
    for (let d = 0.05; d < distance; d += 0.05) if (world.solid(at.x + dx*d, y, at.z + dz*d)) return d;
    return distance;
  };

// Whose a shot is (shot_by). One without a row is its owner's.
function sideOf(ctx:Reading, shot:Projectile):Side {
  const row = ctx.db.shotBy.id.find(shot.id);
  return row ? {key:row.who, faction:row.faction, sparing:row.sparing, ...summoned.stood(ctx, shot.id)} : {key:playerKey(shot.owner), faction:'', sparing:false};
}

// What the game is told about somebody a swing or a kick could meet (sweepHit).
// Its rules know a ridable as an NPC, by its kind's name.
const victimOf = (ctx:Context, by:Side, c:Actor, feud:Feud):SweepVictim => ({kind:c.kind === 'ridable' ? 'npc' : c.kind, name:c.name, stance:c.stance,
  health:c.health, x:c.x, z:c.z, foe:relation(by, c, feud) === 'foe' || raves(ctx, by, c)});

// What a crescent could meet: in reach of where it was released
// (at) and on that floor (feet less than a body apart, so not a storey up or
// down), with where each target's feet are and what the game is told about
// it (sweepHit, asked only once the crescent meets it). Only whom the
// swinger's side may strike (character.ts mayStrike).
function meleeTargets(ctx:Context, roomId:string, by:Side, at:{x:number, z:number}, feet:number, reach:number,
    world:ReturnType<typeof arrowWorld>) {
  const victims = new Map<string, SweepVictim>();
  const heights = new Map<string, number>();
  const targets:SweepTarget[] = [];
  const feud = feudIn(ctx, roomId);
  const inReach = (x:number, z:number, y:number) =>
    Math.hypot(x - at.x, z - at.z) - 0.4 <= reach && Math.abs(y - feet) < BODY;
  for (const c of charactersIn(ctx, roomId)) {
    if (!c.health || c.key === by.key) continue;
    const here = spot(c), y = feetOf(world, c);
    if (!inReach(here.x, here.z, y) || !(mayStrike(by, c, feud) || raves(ctx, by, c)) || lets(ctx, by.key, c.key)) continue;
    const key = targetName(c.key);
    victims.set(key, victimOf(ctx, by, c, feud));
    heights.set(key, y);
    targets.push({key, ...here, radius:0.4});
  }
  return {targets, victims, heights};
}

// A melee crescent (projectile.ts kind): its shape is the arc front
// expanding from where it was released (sweep.ts crescentLeg), meeting
// targets where they stand as it reaches them, nearest first; it stops by
// itself on a wall or at its reach (reason 'wall' or 'end', never stuck), or
// at once when its swinger has left the room. A character's is the same
// whoever they are. The game's sweepHit is asked
// once for each target it meets: one it doesn't count (a friendly NPC)
// passes through and takes none of the Pierce. A raised shield facing where
// the crescent came from takes it. A swinger who went down still has theirs
// land. When it stops, a player's swing row says why and how many it met.
const crescentKind:ShotKind = {
  turn(ctx, shot, f, world, g) {
    const c = ctx.db.crescent.id.find(shot.id);
    if (!c) return undefined;
    const speed = Math.hypot(shot.vx, shot.vz) || 1;
    const facing = {x:shot.vx/speed, z:shot.vz/speed}, at = {x:shot.x, z:shot.z};
    const {roomId} = shot, reach = strikeReach(c.weapon);
    const side = sideOf(ctx, shot), swinger = characterOf(ctx, side.key);
    const actor = swinger?.roomId === roomId ? swinger : undefined;
    const scene = actor && meleeTargets(ctx, roomId, side, at, c.feet, reach, world);
    const shape = (w:Window):Leg => {
      const from = w.from ? seconds(w.from) * speed : -1;
      const front = w.to >= w.end ? c.range : seconds(w.to) * speed;
      const contacts = scene ? crescentLeg(at, facing, c.arc, c.range, from, front, scene.targets,
        clearFrom(world, at, c.chest), w.skip, scene.targets.length)
        .map(m => ({key:m.key, t:Math.max(m.at, from, 0) / speed})) : [];
      const stop:Stop | undefined = w.to >= w.end ? {at:w.end, reason:c.walled ? 'wall' : 'end', stuck:false}
        : !actor ? {at:w.to, reason:'end', stuck:false} : undefined;
      return {contacts, stop};
    };
    const resolve = ({key}:Contact, place:number):Resolution => {
      const {targets, victims, heights} = scene!;
      const d = rules.sweepHit!({x:actor!.x, z:actor!.z, equipment:c.weapon}, victims.get(key)!, g);
      if (d === undefined || !Number.isFinite(d) || d < 0) return 'passed';
      const dealt = Math.floor(d), who = byOf(side.key);
      const struck = (outcome:'hit' | 'kill' | 'blocked') => {
        const where = targets.find(target => target.key === key);
        ctx.db.strike.insert({id:who+':'+place, roomId, by:who, swing:c.seq, place, target:key, outcome,
          x:where?.x ?? 0, z:where?.z ?? 0, y:heights.get(key) ?? c.feet});
      };
      const by:HitBy = {who:side.key, impact:f.impact, cause:'swing', weapon:c.weapon, from:at, over:c.chest - (heights.get(key) ?? c.feet)};
      const target = targetNamed(ctx, roomId, key);
      if (target?.health) {
        const outcome = strikeCharacter(ctx, target, dealt, g, by, c.seq);
        struck(outcome);
        endBlow(ctx, side.key, c.seq, outcome);
        if (outcome !== 'blocked') oiled(ctx, actor, shot.id, target.key, {x:at.x, y:c.chest, z:at.z}, world);
      }
      return 'counted';
    };
    const stopped = (stop:Stop, hits:number) => {
      endBlow(ctx, side.key, c.seq, actor && stop.reason === 'wall' ? 'wall' : 'miss');
      const row = ctx.db.swing.identity.find(shot.owner);
      if (row && row.seq === c.seq && row.roomId === roomId) ctx.db.swing.identity.update({...row, reason:stop.reason, hits});
      if (actor && stop.reason === 'wall') {
        const met = crescentWall(facing, c.arc, reach, clearFrom(world, at, c.chest), sweepRules.step)
          ?? {x:facing.x * c.range, z:facing.z * c.range};
        const who = byOf(side.key);
        ctx.db.strike.insert({id:who+':'+hits, roomId, by:who, swing:c.seq, place:hits, target:'', outcome:'wall',
          x:at.x + met.x, z:at.z + met.z, y:c.feet});
      }
      // What it cut into, if it met nobody: a town's wall, or a tree. A fist does nothing to either.
      if (towns && actor && !hits && c.weapon !== fists?.equipment) wronged(ctx, roomId,
        people.struck(ctx, roomId, side, at, facing, strokes(c.feet, (c.chest - c.feet) / CHEST), reach, sceneOf(ctx, roomId, true)), side.key);
    };
    return {shape, resolve, stopped};
  },
  forget(ctx, id) { ctx.db.crescent.id.delete(id); }
};

// Forget who a swinger's last swing met (a new swing, or they left).
function clearStrikes(ctx:Context, by:string) {
  for (const row of [...ctx.db.strike.iter()]) if (row.by === by) ctx.db.strike.id.delete(row.id);
}

// Sender-scoped: the latest swing of everyone in my room.
export const swingsInMyRoom = db.view({name:'swings_in_my_room', public:true},
  t.array(t.row('SwingInMyRoom', swingRow())), ctx => {
    const self = ctx.db.player.identity.find(ctx.sender);
    return ctx.from.swing.where(row=>row.roomId.eq(self?.roomId ?? '-')).build();
  });

// Sender-scoped: the latest two blows of everyone in my room.
export const blowsInMyRoom = db.view({name:'blows_in_my_room', public:true},
  t.array(t.row('BlowInMyRoom', blowRow())), ctx => {
    const self = ctx.db.player.identity.find(ctx.sender);
    return ctx.from.blow.where(row=>row.roomId.eq(self?.roomId ?? '-')).build();
  });

// Sender-scoped: the latest blocked strike of everyone in my room.
export const blocksInMyRoom = db.view({name:'blocks_in_my_room', public:true},
  t.array(t.row('BlockInMyRoom', blockRow())), ctx => {
    const self = ctx.db.player.identity.find(ctx.sender);
    return ctx.from.block.where(row=>row.roomId.eq(self?.roomId ?? '-')).build();
  });

// Sender-scoped: who everyone in my room last struck, and how it went.
export const strikesInMyRoom = db.view({name:'strikes_in_my_room', public:true},
  t.array(t.row('StrikeInMyRoom', strikeRow())), ctx => {
    const self = ctx.db.player.identity.find(ctx.sender);
    return ctx.from.strike.where(row=>row.roomId.eq(self?.roomId ?? '-')).build();
  });

// Sender-scoped: everyone's latest attack in my room (telegraphed melee),
// without the server's clock, aim or buffered press.
export const attacksInMyRoom = db.view({name:'attacks_in_my_room', public:true},
  t.array(t.row('AttackInMyRoom', attackFields())), ctx => {
    const self = ctx.db.player.identity.find(ctx.sender);
    if (!self) return [];
    return [...ctx.db.attack.iter()].filter(a=>a.roomId===self.roomId && a.side!=='use')
      .map(({startsAt:_s, strikeAt:_t, ax:_x, az:_z, strafe:_f, queued:_q, qax:_qx, qaz:_qz, qstrafe:_qf, ...a})=>a);
  });

// Every melee weapon's swing timing, in microseconds, so each client plays a
// wind-up, cut and recovery as long as the server's: weapon is the name a
// swing or attack row names (an item's equipment, or its two-handed one, or the fists'), ''
// the room creature's counter, '*' any weapon without its own timing (the
// game's sweep). active 0: the rig's clip as authored. The same for everyone.
const meleeTimingRow = () => ({weapon:t.string(), windup:t.u64(), active:t.u64(), recovery:t.u64()});
const meleeTimings = (() => {
  const rows = new Map<string, {weapon:string, windup:bigint, active:bigint, recovery:bigint}>();
  const add = (weapon:string, own:SwingTiming | undefined) => {
    const t = timingOf(own);
    if (!rows.has(weapon)) rows.set(weapon, {weapon, windup:t.windupMicros, active:t.activeMicros, recovery:t.recoveryMicros});
  };
  for (const def of Object.values(defs)) if (def.hand && def.hand !== 'off') {
    if (def.equipment) add(def.equipment, def.swing);
    if (def.twoHandedEquipment) add(def.twoHandedEquipment, def.swing);
  }
  if (fists) add(fists.equipment, fists.swing);
  add('*', undefined);
  rows.set('', {weapon:'', windup:counterWindup, active:counterActive, recovery:counterRecovery});
  return [...rows.values()];
})();
export const meleeTimingsView = db.view({name:'melee_timings', public:true},
  t.array(t.row('MeleeTiming', meleeTimingRow())), _ctx => meleeTimings);

// How sprinting works in this game (rules.ts sprint), so each client predicts
// its own as the server runs it: the speed in cells per second, or what it
// starts at where it builds up, and the recovery in microseconds. No row:
// nobody sprints here. The same for everyone.
const sprintRules = rules.sprint ? [{speed:sprintSpeed ?? SPRINT_START * SPEED, recovery:sprintRecovery}] : [];
export const sprintRulesView = db.view({name:'sprint_rules', public:true},
  t.array(t.row('SprintRule', {speed:t.f64(), recovery:t.u64()})), _ctx => sprintRules);

// A player's skills in a game where sprints build up (walk.ts paced), for each
// client to predict its own with, and what a turn costs there (turnRate). No
// row: they are at the one speed.
const sprintSkills = builds ? [{sprint:playerSkills.sprint, acceleration:playerSkills.acceleration, juke:playerSkills.juke, turnRate}] : [];
export const sprintSkillsView = db.view({name:'sprint_skills', public:true},
  t.array(t.row('SprintSkill', {sprint:t.f64(), acceleration:t.f64(), juke:t.f64(), turnRate:t.f64()})), _ctx => sprintSkills);
// The asking player's own pace and way (walk.ts Walker), while they sprint so.
// Theirs alone.
export const mySprint = db.view({name:'my_sprint', public:true},
  t.array(t.row('SprintPace', {pace:t.u32(), way:t.i32()})), ctx => {
    const {pace, way} = rushOf(ctx, playerKey(ctx.sender));
    return pace ? [{pace, way:way!}] : [];
  });
// Their own speed and course (walk.ts Walker), while they are on the move on their
// feet. Theirs alone too, and a view of its own: my_sprint stays as clients know it.
export const myMomentum = db.view({name:'my_momentum', public:true},
  t.array(t.row('GroundMomentum', {speed:t.u32(), course:t.i32()})), ctx => {
    const {speed, course} = momentumOf(ctx, playerKey(ctx.sender));
    return speed ? [{speed, course:course!}] : [];
  });

// What the asking player has in hand that has to be loaded (arrow.ts loads), so
// that their client predicts the slower walk meanwhile as the server runs it
// (walk.ts laden), and shows whether it is loaded: part is of their speed, takes and
// cools (after a shot, before it can be loaded again) in microseconds. No row: nothing to load. Theirs alone.
export const myLoading = db.view({name:'my_loading', public:true},
  t.array(t.row('OwnLoading', {weapon:t.string(), part:t.f64(), takes:t.u64(), cools:t.u64(), loading:t.bool(), loaded:t.bool()})), ctx => {
    const key = playerKey(ctx.sender), row = ctx.db.loading.key.find(key);
    return row ? [{weapon:row.weapon, part:row.part, takes:row.takes, cools:row.cools, loading:isLoading(row, ctx.db.attack.key.find(key)), loaded:row.loaded}] : [];
  });

// How a player wallruns in this game (rules.ts wallrun), for each client to
// predict its own with: the seconds it has and the damper of its fall. No row:
// no player does; 0 seconds: only one an item lets (walk.ts Ways wallborne). The same for everyone.
const wallrunRules = playerSkills.wallrun > 0 || catalog.size ? [{seconds:Math.max(0, playerSkills.wallrun), damper:wallrunDamper}] : [];
export const wallrunRulesView = db.view({name:'wallrun_rules', public:true},
  t.array(t.row('WallrunRule', {seconds:t.f64(), damper:t.f64()})), _ctx => wallrunRules);
// The ticks of it the asking player has used, while that is any. Theirs alone:
// what others do is drawn from where their motion puts them. A client that
// joins, or comes back, goes on from here.
export const myWallrun = db.view({name:'my_wallrun', public:true},
  t.array(t.row('WallrunUsed', {used:t.u32()})), ctx => {
    const used = wallranOf(ctx, playerKey(ctx.sender));
    return used ? [{used}] : [];
  });
// How those who wallrun leap off a wall in this game (rules.ts walljump), for
// each client to predict its own with: the speeds up and out, and the ticks it
// is carried out and has to let go in. No row: no player does.
const walljumpRules = (playerSkills.wallrun > 0 || catalog.size) && walljump ? [walljump] : [];
export const walljumpRulesView = db.view({name:'walljump_rules', public:true},
  t.array(t.row('WalljumpRule', {up:t.f64(), out:t.f64(), push:t.u32(), grace:t.u32()})), _ctx => walljumpRules);
// The asking player's own kick (walk.ts Walker), while it is any. Theirs alone.
export const myWalljump = db.view({name:'my_walljump', public:true},
  t.array(t.row('WalljumpKick', {kick:t.u32()})), ctx => {
    const kick = kickOf(ctx, playerKey(ctx.sender));
    return kick ? [{kick}] : [];
  });
// Who is on a wall in my room, and who has leapt off one since they last stood on
// stable ground: every character, player:HEX or npc:KEY, me among them. ride: 0
// for on none now, 1 running, 2 sliding, or on no wall 3 sliding along the ground,
// crouched; wall: the way to it, 1 to 4 for +x, -x, +z and -z; leaps goes up with each leap. What poses and sounds go by. NPCs whom
// npc_motion_in_my_room leaves out are left out here.
export const wallrideInMyRoom = db.view({name:'wallride_in_my_room', public:true},
  t.array(t.row('WallrideInRoom', {key:t.string().primaryKey(), ride:t.u32(), wall:t.u32(), leaps:t.u32()})), ctx => {
    const self = Number(ctx.db.wallride.count()) ? ctx.db.player.identity.find(ctx.sender) : undefined;
    const rows = self ? [...ctx.db.wallride.iter()].filter(r => r.roomId === self.roomId) : [];
    if (!self || !rows.length) return [];
    const seen = sees(ctx, self);
    return rows.filter(r => {
      if (!r.key.startsWith('npc:')) return true;
      const body = ctx.db.npcBody.key.find(whoOf(r.key));
      return !!body && seen(body);
    }).map(r => {
      const {state, wall, leaps} = rideOf(r);
      return {key:r.key, ride:state, wall, leaps};
    });
  });

// What a landing takes in this game (rules.ts fall, its defaults filled in), for
// each client to price the fall somebody is in as fallDamage does. No row: nothing.
export const fallRulesView = db.view({name:'fall_rules', public:true},
  t.array(t.row('FallRule', {safe:t.f64(), full:t.f64(), damage:t.u32(), curve:t.f64()})), _ctx => fallRules ? [fallRules] : []);

// How long a player can feather for in this game (rules.ts skills.feather), for
// each client to predict its own with. No row: no player does. The same for
// everyone.
const featherRules = playerSkills.feather > 0 ? [{seconds:playerSkills.feather}] : [];
export const featherRulesView = db.view({name:'feather_rules', public:true},
  t.array(t.row('FeatherRule', {seconds:t.f64()})), _ctx => featherRules);
// The ticks of it the asking player has used, while that is any. Theirs alone.
export const myFeather = db.view({name:'my_feather', public:true},
  t.array(t.row('FeatherUsed', {used:t.u32()})), ctx => {
    const used = featheredOf(ctx, playerKey(ctx.sender));
    return used ? [{used}] : [];
  });
// The same for everybody in the room, by the keys of wallride_in_my_room, and
// with the NPCs left out that it leaves out: whoever's goes up is feathering
// now, which others hear and see. A view of its own, because what a published
// one gives can't change.
export const feathersInMyRoom = db.view({name:'feathers_in_my_room', public:true},
  t.array(t.row('FeatherInRoom', {key:t.string().primaryKey(), used:t.u32()})), ctx => {
    const self = Number(ctx.db.feather.count()) ? ctx.db.player.identity.find(ctx.sender) : undefined;
    const rows = self ? [...ctx.db.feather.iter()].filter(r => r.roomId === self.roomId) : [];
    if (!self || !rows.length) return [];
    const seen = sees(ctx, self);
    return rows.filter(r => {
      if (!r.key.startsWith('npc:')) return true;
      const body = ctx.db.npcBody.key.find(whoOf(r.key));
      return !!body && seen(body);
    }).map(({key, used}) => ({key, used}));
  });

export const stanceInMyRoom = db.view({name:'stance_in_my_room', public:true},
  t.array(t.row('VisibleStance', stanceRow())), ctx => {
    const self = ctx.db.player.identity.find(ctx.sender);
    return ctx.from.stance.where(row=>row.roomId.eq(self?.roomId ?? '-')).build();
  });

// Shooting (arrow.ts). A shot leaves from just in front of the shooter's eye,
// in the direction they aim, and flies a little each tick of its room's clock:
// through the room's targets in the order it reaches them, up to Pierce + 1 of
// them, and never past solid geometry. Each hit takes the shot's damage off
// the target's health through the same path as a swing (hitCharacter). The eye is
// where the shooter really is: up in a jump, lower crouched (arrow.ts eyeOf).
// How long a stopped shot stays: stuck in a wall for a while, else just long
// enough for clients to see where it stopped.
// (projectile.ts expired).

// What arrows meet in a room: its loaded terrain, towers and solid tiles
// (arrow.ts space), and where something standing on a cell has its feet.
function arrowWorld(ctx:Context, roomId:string, over = landOverlay(ctx, roomId)) {
  const columns = columnsFor(ctx, roomId, true, over), far = over && seedOf(ctx, roomId);
  const surfaces = new Map<string, ReturnType<typeof surfaceOf> | undefined>();
  const surface = (cx:number, cz:number) => {
    const key = roomId+':'+cx+':'+cz;
    if (!surfaces.has(key)) {
      const row = far === undefined ? payloadAt(ctx, key) : undefined;
      surfaces.set(key, row ? surfaceOf(row) : far === undefined ? undefined : landChunk(roomId, far, cx, cz).surface);
    }
    return surfaces.get(key);
  };
  const corner = (x:number, z:number) => {
    const s = surface(Math.floor(x/size), Math.floor(z/size));
    return s ? heightAt(s, x, z) : undefined;
  };
  const ground = (x:number, z:number) => terrain(corner, x, z);
  // A solid tile reaches at most `reach` cells from its own chunk's tile.
  const wall = (k:number, j:number) => {
    let h = 0;
    for (let cx = Math.floor((k-reach)/size); cx <= Math.floor((k+reach)/size); cx++)
      for (let cz = Math.floor((j-reach)/size); cz <= Math.floor((j+reach)/size); cz++)
        h = Math.max(h, surface(cx, cz)?.walls.get(k+','+j) ?? 0);
    return h && over?.felled(k, j) ? 0 : h;
  };
  const eye = (m:{x:number, z:number, y:number, vy:number, crouch:boolean, grip?:number}, tall?:number) => eyeOf(columns, ground, m, tall);
  const feet = (m:{x:number, z:number, y:number, vy:number, crouch:boolean, grip?:number}) => rowFeet(columns, ground, m);
  return {solid:space(columns, ground, wall), eye, feet, /** Of the ground itself, at a corner. */ height:(x:number, z:number) => corner(x, z) ?? 0,
    floor:(x:number, z:number) => { const col = columns(x, z); return col ? reseat(columns, x, z, col.base) : corner(x, z) ?? 0; }};
}

// Server projectiles (projectile.ts): every kind shares the projectile row
// clients draw, the server's flight row and the room's shot clock; a kind
// adds only how one tick flies it (its shape strategy), what the game does
// with each target it meets, and any row of its own. The first kind whose
// turn claims a shot flies it; the ballistic arrow claims the rest.
type ShotTurn = {
  shape:(w:Window) => Leg,
  resolve:(contact:Contact, place:number) => Resolution,
  stopped?:(stop:Stop, hits:number) => void,
  /** Still on its way, this long after it left, having met those. */
  flew?:(flown:bigint, struck:string) => void
};
type ShotKind = {
  turn(ctx:Context, shot:Projectile, f:Flight, world:ReturnType<typeof arrowWorld>, g:Ground):ShotTurn | undefined,
  forget?(ctx:Context, id:bigint):void
};

// Launch a shot: its projectile and flight rows, and its room's clock if the
// room had no shots. by is who released it. Returns its id, for a kind's own row.
function launchShot(ctx:Context, d:Launch<Player['identity']>, by:Side) {
  const {roomId} = d;
  const row = ctx.db.projectile.insert({id:0n, roomId, owner:d.owner, kind:d.kind, x:d.origin.x, y:d.origin.y, z:d.origin.z,
    vx:d.velocity.x, vy:d.velocity.y, vz:d.velocity.z, gravity:d.gravity, stopped:0n, stuck:false, hits:0, until:d.until});
  ctx.db.flight.insert({id:row.id, launchedAt:ctx.timestamp.microsSinceUnixEpoch, flown:0n, end:d.end,
    pierce:d.pierce, damage:d.damage, struck:'', impact:d.impact});
  ctx.db.shotBy.insert({id:row.id, who:by.key, faction:by.faction, sparing:by.sparing});
  summoned.shoots(ctx, row.id, by);
  if (!ctx.db.shotClock.roomId.find(roomId))
    ctx.db.shotClock.insert({scheduledId:0n, scheduledAt:ScheduleAt.interval(TICK_MICROS), roomId});
  return row.id;
}

// Clear a shot away: its rows, and every kind's own row for it.
function forgetShot(ctx:Context, id:bigint) {
  ctx.db.projectile.id.delete(id);
  ctx.db.flight.id.delete(id);
  for (const kind of shotKinds) kind.forget?.(ctx, id);
  if (Number(ctx.db.coatedShot.count())) ctx.db.coatedShot.id.delete(id);
  ctx.db.shotBy.id.delete(id);
  if (Number(ctx.db.calledShot.count())) ctx.db.calledShot.id.delete(id);
}

function clearShots(ctx:Context, roomId:string) {
  if (catalog.size) use.cleared(ctx, roomId);
  for (const p of [...ctx.db.projectile.iter()]) if (p.roomId===roomId) forgetShot(ctx, p.id);
  ctx.db.shotClock.roomId.delete(roomId);
}

// Get on what stands near, or off it again. They share the action sequence with
// the other actions; one that is refused uses up its number and changes nothing.
function acts(ctx:Context, sequence:number):Player | undefined {
  const actor = ctx.db.player.identity.find(ctx.sender), lease = ctx.db.explorer.identity.find(ctx.sender);
  if (!actor || !lease || !ctx.connectionId || !lease.connection.isEqual(ctx.connectionId))
    throw new SenderError('Not an active player');
  if (sequence !== actor.actionSeq + 1) return;
  ctx.db.player.identity.update({...actor, actionSeq:sequence});
  return actor;
}
export const mountIntent = db.reducer({sequence:t.u32(), ridable:t.string()}, (ctx, {sequence, ridable:key}) => {
  const actor = acts(ctx, sequence);
  if (actor) perform(ctx, playerCharacter(ctx, actor), {act:'mount', ridable:key});
});
export const dismountIntent = db.reducer({sequence:t.u32()}, (ctx, {sequence}) => {
  const actor = acts(ctx, sequence);
  if (actor) perform(ctx, playerCharacter(ctx, actor), {act:'dismount'});
});

// The kinds of ridable there are, for a client to walk one as the server does
// (walk.ts move) and to draw its rider at the right height. The same for everyone.
const ridableKinds = Object.entries(ridables?.kinds ?? {}).map(([kind, k]) =>
  ({kind, pace:k.pace, seat:k.seat, tall:k.tall, health:k.health, weapon:k.weapon ? wielding(k.weapon).equipment ?? '' : ''}));
export const ridableRulesView = db.view({name:'ridable_rules', public:true},
  t.array(t.row('RidableRule', {kind:t.string().primaryKey(), pace:t.f64(), seat:t.f64(), tall:t.f64(), health:t.i32(), weapon:t.string()})), _ctx => ridableKinds);

// Sender-scoped: the ridables near me, the broken ones while they fall apart
// included. rider: who is up, as the npc and player rows name them ('npc:KEY',
// 'player:HEX'); it is then where they are. refuses: why I couldn't get on
// were I next to it (ridables.ts Refusal), '' when I could.
export const ridablesInMyRoom = db.view({name:'ridables_in_my_room', public:true},
  t.array(t.row('VisibleRidable', {key:t.string().primaryKey(), kind:t.string(), x:t.f64(), z:t.f64(), y:t.f64(), fx:t.f64(), fz:t.f64(),
    health:t.i32(), rider:t.string(), faction:t.string(), mine:t.bool(), refuses:t.string(), revision:t.u32()})), ctx => {
    const self = ridables && Number(ctx.db.ridable.count()) ? ctx.db.player.identity.find(ctx.sender) : undefined;
    if (!self) return [];
    const {roomId} = self, key = playerKey(self.identity);
    const me = {key, roomId, identity:self.identity, faction:factionOf(ctx, key, roomId), sparing:false};
    return [...ctx.db.ridable.iter()].flatMap(r => {
      const kind = r.roomId === roomId && (r.health || r.until) ? kindOf(r.kind) : undefined;
      if (!kind) return [];
      const body = !r.rider ? r : r.rider.startsWith('npc:') ? ctx.db.npcBody.key.find(whoOf(r.rider)) ?? r
        : [...ctx.db.motion.iter()].find(m => playerKey(m.identity) === r.rider) ?? r;
      const {x, z, y} = body;
      if (Math.max(Math.abs(x-self.x), Math.abs(z-self.z)) > FOLK_SEEN) return [];
      return [{key:r.key, kind:r.kind, x, z, y, fx:r.fx, fz:r.fz, health:r.health, rider:r.rider, faction:r.faction,
        mine:r.keeper === key, refuses:refusal(kind, r, askerOf(ctx, me, r)) ?? '', revision:r.revision}];
    });
  });

// Release a shot. Shares the action sequence with actionIntent, so a press
// is never counted twice. A refused shot (nothing that shoots, recovering,
// downed, no aim) uses up its sequence number and changes nothing else.
// ax, ay, az: the aim in world axes, any length up to 1000000 on each.
export const shootIntent = db.reducer({sequence:t.u32(), ax:t.i32(), ay:t.i32(), az:t.i32()}, (ctx,{sequence,ax,ay,az}) => {
  const actor = ctx.db.player.identity.find(ctx.sender);
  const lease = ctx.db.explorer.identity.find(ctx.sender);
  if (!actor || !lease || !ctx.connectionId || !lease.connection.isEqual(ctx.connectionId))
    throw new SenderError('Not an active player');
  if (sequence !== actor.actionSeq + 1) return;
  ctx.db.player.identity.update({...actor,actionSeq:sequence});
  perform(ctx, playerCharacter(ctx, actor), {act:'shoot', ax, ay, az});
});

// Use what is in a quick slot (0 to 3), aimed as a shot is. Shares the action
// sequence too. my_use says what became of it: a refused one is not kept for later.
export const useIntent = db.reducer({sequence:t.u32(), slot:t.u8(), item:t.u64(), ax:t.i32(), ay:t.i32(), az:t.i32()}, (ctx, {sequence, slot, item, ax, ay, az}) => {
  const actor = acts(ctx, sequence);
  if (actor) told(ctx, actor.identity, sequence, perform(ctx, playerCharacter(ctx, actor), {act:'use', slot, item, ax, ay, az}) ?? '');
});
function told(ctx:Context, identity:Player['identity'], sequence:number, answer:Answer) {
  const row = {identity, at:ctx.timestamp.microsSinceUnixEpoch, sequence, answer};
  if (ctx.db.lastUse.identity.find(identity)) ctx.db.lastUse.identity.update(row); else ctx.db.lastUse.insert(row);
}

// What is in its hands, a player's or an NPC's with items.
const itemsInHand = (ctx:Context, c:Actor) => c.identity ? holding(ctx, c.identity)
  : itemsOn && c.kind === 'npc' ? npcHolding(ctx, whoOf(c.key)) : undefined;
// The weapon in the main hand of its kit in use, drawn or put away.
const weaponInHand = (ctx:Context, c:Actor):Held | undefined => { const main = itemsInHand(ctx, c)?.main; return main && defs[main.def].equipment ? main : undefined; };
// These leave that hand's weapon now: if something is on it, they are that one's from here on (coated_shot).
function coated(ctx:Context, c:Actor, hand:Hand, shots:readonly bigint[]) {
  if (!catalog.size || !Number(ctx.db.coat.count())) return;
  const item = itemOf(ctx, c, hand);
  if (item !== undefined && ctx.db.coat.item.find(item)) for (const id of shots) ctx.db.coatedShot.insert({id, item});
}
// A shot or a crescent of somebody's landed on that one: what is on the weapon it left does its part.
function oiled(ctx:Context, by:Actor | undefined, shot:bigint, key:string, from:Vec, world:ReturnType<typeof arrowWorld>) {
  const row = by && Number(ctx.db.coatedShot.count()) ? ctx.db.coatedShot.id.find(shot) : undefined;
  if (row) use.oiled(ctx, by!, row.item, key, from, world);
}
// Whether what is in its main hand works by magic, which one who is silenced can't use.
const muted = (ctx:Context, c:Actor):boolean => {
  if (!catalog.size || !use.has(ctx, c.key, 'silenced')) return false;
  const main = itemsInHand(ctx, c)?.main;
  return !!main && !!defs[main.def].magic;
};

// Everything about using items is in uses.ts; what it needs of the engine is here.
function wakeEffects(ctx:Context) { if (!Number(ctx.db.effectClock.count())) ctx.db.effectClock.insert({scheduledId:0n, scheduledAt:ScheduleAt.interval(EFFECT_TICK)}); }
const landings = (ctx:Context, roomId:string) => [origin, ...repute ? inRoom(ctx, roomId).flatMap(p => arrival(ctx, roomId, p.identity) ?? []) : []];
// Conjured blocks (conjured.ts), for the usable items that raise some.
const conjuring = conjuringOf({charactersIn, sceneOf:(ctx, roomId) => sceneOf(ctx, roomId, true), columnsOf:(ctx, roomId) => columnsFor(ctx, roomId, true),
  arrivals:landings, put:flung.put, drop:flung.drop, wake:wakeEffects});
// The ways somebody is put somewhere else at once (places.ts), and where there is room for one more.
const places = placing({
  movable(ctx, key, who) {
    const c = characterOf(ctx, key);
    return c?.body && !c.mount && c.kind !== 'ridable' && !stays(ctx, key, who) && !flung.fixed(ctx, c) ? c : undefined;
  },
  sceneOf, targetOf, put:flung.put, drop:flung.drop,
  walkable(ctx, roomId) { const {walkable} = ground(ctx, roomId, true); return walkable; },
  free:(ctx, c, {columns, crowd}) => (at, y) => open(columns, {...at, y}, bodiesNear(ctx, crowd, columns, {x:cellOf(at.x), z:cellOf(at.z)}, c.key), Math.max(BODY, c.tall ?? 0)),
});
// Likenesses and noises (likeness.ts), for those that draw AI away from somebody.
const drawn = likenesses({characterOf, charactersIn, sceneOf:(ctx, roomId) => sceneOf(ctx, roomId, true), beside:places.beside,
  enters(ctx, roomId, spawn, {creature, stance, equipment, faction}, at) {
    const key = roomId+'/'+spawn, cell = {x:cellOf(at.x), z:cellOf(at.z)};
    ctx.db.npc.insert({key, roomId, spawn, chunk:chunkAt(roomId, cell), creature, stance, structure:0, ...cell, health:1, revision:1});
    ctx.db.npcBody.insert({key, roomId, x:at.x, z:at.z, y:at.y, vy:0, crouch:false, grip:0, readyAt:0n, downUntil:0n, equipment, side:''});
    if (faction) ctx.db.allegiance.insert({key:npcKey(key), roomId, faction});
  },
  drops:dropNpc, feudIn, sightIn, wake:wakeEffects, sees(ctx, c, o) { const {world} = sceneOf(ctx, c.roomId, true); return canSee(world, c, targetOf(world, o)); },
  holds:(ctx, c) => c.kind === 'npc' ? ctx.db.npcBody.key.find(whoOf(c.key))?.equipment ?? '' : c.name,
  stride:(ctx, c, input, scene) => stride(ctx, c, WALK_TICKS, (b, _, tick) => input(b, tick), scene), part:(ctx, c, scene) => part(ctx, c, WALK_TICKS, scene),
  helpless:(ctx, c) => falling(ctx, c.key) || stunned(ctx, c.key), show:flourish,
  minds:(ctx, key) => !!(ctx.db.campUnit.key.find(whoOf(key)) ?? ctx.db.folk.key.find(whoOf(key)))});
// Those an item calls to fight beside its user (called.ts): members of a camp of their own, with nothing to take.
const summoned = calledBy(callings, {characterOf, beside:places.beside,
  enters(ctx, roomId, spawn, kind, camp, faction, at) {
    const key = roomId+'/'+spawn, cell = {x:cellOf(at.x), z:cellOf(at.z)};
    ctx.db.npc.insert({key, roomId, spawn, chunk:chunkAt(roomId, cell), creature:kind.creature, stance:'neutral', structure:0, ...cell, health:kind.health ?? 1, revision:1});
    ctx.db.npcBody.insert({key, roomId, x:at.x, z:at.z, y:at.y, vy:0, crouch:false, grip:0, readyAt:0n, downUntil:0n, equipment:kind.equipment, side:''});
    if (faction) ctx.db.allegiance.insert({key:npcKey(key), roomId, faction});
    ctx.db.campUnit.insert({key, roomId, camp, kind:0, foe:'', fx:0, fz:1, wx:cell.x, wz:cell.z, thinkAt:0n, loot:0n, lootAt:0n});
  },
  drops:(ctx, key) => dropNpc(ctx, key), shoots:(ctx, c) => !!shotFrom(c, handOf(ctx, c)), wake:wakeEffects});
// One swings what they hold, with nobody in the way of it.
function flourish(ctx:Context, c:Actor, facing:{x:number, z:number}) { const hand = handOf(ctx, c); showSwing(ctx, c, {weapon:hand.weapon ?? '', ...cutOf(ctx, c, hand), facing}); }
const use = uses(catalog, armour, {characterOf, targetOf, saveHealth, wholeOf, delay, winded, dropAttack, unveil, offhandFree:offhandFreeOf,
  charactersIn:(ctx, roomId) => charactersIn(ctx, roomId),
  carrying(ctx, owner) { const p = owner && !owner.includes(':') ? [...ctx.db.player.iter()].find(p=>hexOf(p.identity)===owner) : undefined; return p && playerKey(p.identity); },
  carrierOf:c => carrierOf(c),
  feudIn:(ctx, roomId) => feudIn(ctx, roomId),
  worldOf:(ctx, roomId) => sceneOf(ctx, roomId, true).world,
  hit:(ctx, c, damage, by) => { hitCharacter(ctx, c, damage, ground(ctx, c.roomId), by); },
  down(ctx, c, by, until) {
    const {key, roomId} = c, now = ctx.timestamp.microsSinceUnixEpoch, old = ctx.db.hitState.key.find(key);
    const row = {key, roomId, target:c.kind, who:whoOf(key), by:byOf(by.who), state:'knockdown', cause:by.cause, seq:((old?.seq ?? 0) + 1)>>>0,
      duration:until - now, fromX:by.from.x, fromZ:by.from.z, until};
    if (old) ctx.db.hitState.key.update(row); else ctx.db.hitState.insert(row);
    ctx.db.hitForce.key.delete(key);
    delay(ctx, c, c.readyAt < until ? until : c.readyAt, until);
  },
  minds:(ctx, c) => c.kind === 'creature' || c.kind === 'npc' && (!!ctx.db.campUnit.key.find(whoOf(c.key)) || people.minds(ctx, whoOf(c.key))),
  after(ctx, c) {
    if (c.kind !== 'creature') return (ctx.db.campUnit.key.find(whoOf(c.key)) ?? ctx.db.folk.key.find(whoOf(c.key)))?.foe || undefined;
    const off = (p:Cell) => Math.hypot(p.x - c.x, p.z - c.z);
    return setOn(ctx, c)?.key ?? huntedBy(ctx, c, inRoom(ctx, c.roomId), sceneOf(ctx, c.roomId, true).world).sort((a, b)=>off(a) - off(b))[0]?.who;
  },
  reacting:stunned,
  held:(ctx, c) => !!c.mount || clinging(c.body?.grip ?? 0) || rideOf({ride:ridesOf(ctx, c.key)}).state === RUN,
  pending:(ctx, key) => pendingAttack(ctx, key),
  winds(ctx, c, def, cast) {
    const now = ctx.timestamp.microsSinceUnixEpoch;
    delay(ctx, c, now + cast);
    writeAttack(ctx, {key:c.key, roomId:c.roomId, target:c.kind, who:whoOf(c.key), seq:((ctx.db.attack.key.find(c.key)?.seq ?? 0) + 1)>>>0,
      phase:'release', delay:0n, windup:cast, weapon:def, side:'use', arc:0, startsAt:now, strikeAt:now + cast, ax:0, az:0, strafe:0,
      queued:0, qax:0, qaz:0, qstrafe:0});
    tickAttacks(ctx, c.roomId);
  },
  carried:(ctx, c) => carried(ctx, carrierOf(c)),
  fire:(ctx, c, world, aim, shot) => launchShot(ctx, {roomId:c.roomId, owner:ownerOf(ctx, c), kind:shot.kind, origin:muzzle(c.body!, aim, world, upTo(c)),
    velocity:{x:aim.x*shot.speed, y:aim.y*shot.speed, z:aim.z*shot.speed}, gravity:shot.gravity, end:micros(flightTime(shot)), until:0n,
    pierce:shot.pierce, damage:0, impact:0}, c),
  leg(ctx, id, {at, v, gravity, seconds, pierce}, stays) {
    const shot = ctx.db.projectile.id.find(id)!, way = ctx.db.heading.id.find('spark' + id);
    // Nobody's hand let go of it: the server's own, though it hits as whoever sent it (shotBy).
    const next = launchShot(ctx, {roomId:shot.roomId, owner:ctx.databaseIdentity, kind:shot.kind, origin:at, velocity:v, gravity, end:micros(seconds), until:0n, pierce, damage:0, impact:0}, sideOf(ctx, shot));
    // All that goes with it is with that leg now.
    const {spark, thrownItem, volley, sparkUser} = ctx.db;
    const a = spark.id.find(id), b = thrownItem.id.find(id), c = volley.id.find(id), d = sparkUser.id.find(id);
    if (a) { spark.id.delete(id); spark.insert({...a, id:next}); }
    if (b) { thrownItem.id.delete(id); thrownItem.insert({...b, id:next}); }
    if (c) { volley.id.delete(id); volley.insert({...c, id:next}); }
    if (d) { sparkUser.id.delete(id); sparkUser.insert({id:next}); }
    if (way) { ctx.db.heading.id.delete(way.id); ctx.db.heading.insert({...way, id:'spark' + next}); }
    if (!stays) forgetShot(ctx, id);
    return next;
  },
  shifts(ctx, id, at) { const shot = ctx.db.projectile.id.find(id); if (shot) ctx.db.projectile.id.update({...shot, ...at}); },
  forget:(ctx, id) => forgetShot(ctx, id),
  from:(c, world, aim) => muzzle(c.body!, aim, world, upTo(c)),
  aimAt,
  arrivals:landings,
  lay(ctx, by, roomId, part, at) {
    const from = {roomId, owner:ownerIn(ctx, by)}, floor = settle(at, arrowWorld(ctx, roomId).solid);
    const what = {id:0n, kind:part.look ?? lyingLooks[part.do as keyof typeof lyingLooks], radius:part.radius!, lasts:microsOf(part.seconds!)};
    if (part.do === 'zone') return leaveBehind(ctx, from, by, {...what, damage:0, every:microsOf(part.every!)}, floor);
    if (part.do === 'halo') ctx.db.ward.insert({...what, id:layDown(ctx, from, by, what, floor), takes:part.takes!, up:true});
    else omenAt(ctx, from, by, {...what, up:true}, floor);
  },
  veil(ctx, by, c, part) {
    const {solid} = arrowWorld(ctx, c.roomId), {x, y, z} = targetOf(arrowWorld(ctx, c.roomId), c);
    veilOver(ctx, {roomId:c.roomId, owner:ownerIn(ctx, by)}, by, c,
      {id:0n, kind:part.look ?? lyingLooks.veil, radius:0, lasts:microsOf(part.seconds!), up:true}, settle({x, y:y + 0.5, z}, solid));
  },
  breach(ctx, by, roomId, at, n, radius) {
    if (towns) for (const town of people.breach(ctx, by, at, {blows:n, burst:radius}, sceneOf(ctx, roomId, true))) wronged(ctx, roomId, town, by.key);
  },
  raised:conjuring, drawn, called:summoned,
  downed:(ctx, key) => putsDown(reactionOf(ctx, key)),
  climbing:c => clinging(c.body?.grip ?? 0),
  weapon:weaponInHand,
  dozes(ctx, c, who) {
    dropAttack(ctx, c.key);
    if (c.identity && ctx.db.stance.identity.find(c.identity)?.blocking) refreshStance(ctx, c.identity, c.roomId, {blocking:false});
    // A player's own ticks bring them down.
    const b = c.body, hangs = clinging(b?.grip ?? 0);
    if (c.kind !== 'npc' || !b || c.mount || !b.vy && !hangs) return;
    saveBody(ctx, c, {...b, vy:b.vy || -1 / 4096, grip:hangs ? SPENT : b.grip, kick:0, pace:0, way:0, speed:0, course:0});
    flung.drop(ctx, c.key, who);
  },
  stows(ctx, c, away, to) {
    const had = inHands(ctx, c);
    to();
    if (away) dropAttack(ctx, c.key);
    if (c.identity) refreshStance(ctx, c.identity, c.roomId); else bears(ctx, c.key);
    handled(ctx, c.key, had);
  },
  blocking:(ctx, c) => !!blockArc && !!c.identity && !!shieldUp(ctx, c.identity),
  unaware:(ctx, c) => c.kind === 'npc' && !(ctx.db.campUnit.key.find(whoOf(c.key)) ?? ctx.db.folk.key.find(whoOf(c.key)))?.foe,
  pull(ctx, key, to, cells, by) {
    const c = characterOf(ctx, key);
    if (!c || stays(ctx, key, by.who)) return;
    // Along the axis a hit would throw them, but back: into whoever does it they don't run.
    const at = spot(c), off = wayOff(to.x, to.z, at.x, at.z), n = Math.min(cells, Math.round(Math.abs(off.x ? at.x - to.x : at.z - to.z)));
    if (n) fling(ctx, key, {cells:n, way:{x:0 - off.x, z:0 - off.z}, met:new Set([by.who])}, by);
  },
  lift(ctx, key, speed, who) {
    const c = characterOf(ctx, key), b = c?.body;
    if (!b || c.mount || c.kind === 'ridable' || stays(ctx, key, who) || flung.fixed(ctx, c)) return;
    // A little over a whole number: exactly nothing left of it at the top would be standing (walk.ts).
    flung.put(ctx, c, {...b, vy:speed + 1/4096, grip:clinging(b.grip ?? 0) ? SPENT : 0, kick:0, pace:0, way:0, speed:0, course:0});
    flung.drop(ctx, key, who === key ? '' : who);
  },
  place:places,
  wake:wakeEffects});

// Whose what a character leaves there is to a client: a player's own, or nobody's.
const ownerIn = (ctx:Context, by:Side) => characterOf(ctx, by.key)?.identity ?? ctx.databaseIdentity;
const EFFECT_TICK = 100_000n;
export const effectTurn = db.reducer({onSchedule:effectClock}, {clock:effectClock.rowType}, (ctx, {clock}) => {
  if (ctx.connectionId !== null || !ctx.sender.isEqual(ctx.databaseIdentity)) throw new SenderError('server timer only');
  if (!ctx.db.effectClock.scheduledId.find(clock.scheduledId)) return;
  if (!use.tick(ctx)) ctx.db.effectClock.scheduledId.delete(clock.scheduledId);
});

// Sender-scoped: the charges of what I carry that isn't full, in microseconds.
// full: when, by the server's clock, all of them are back.
export const myCharges = db.view({name:'my_charges', public:true},
  t.array(t.row('MyCharge', {id:t.u64().primaryKey(), max:t.u32(), every:t.u64(), full:t.u64()})), ctx => {
    if (!catalog.size || !Number(ctx.db.usableCharge.count())) return [];
    const owner = hexOf(ctx.sender);
    return [...ctx.db.item.iter()].flatMap(i => {
      const e = i.owner === owner ? catalog.get(i.def) : undefined, full = e ? use.fullOf(ctx, owner, i.id, e) : 0n;
      return e && full ? [{id:i.id, max:chargingOf(e).max, every:chargingOf(e).every, full}] : [];
    });
  });

// Sender-scoped: what became of my latest request to use something, and the
// server's time then, by which charges and conditions count.
export const myUse = db.view({name:'my_use', public:true},
  t.array(t.row('UseAnswerRow', {now:t.u64(), sequence:t.u32(), answer:t.string()})), ctx => {
    const row = catalog.size ? ctx.db.lastUse.identity.find(ctx.sender) : undefined;
    return row ? [{now:row.at, sequence:row.sequence, answer:row.answer}] : [];
  });

// Whom a player sees of those in their room, by key.
const seesWho = (ctx:Reading, self:Player) => {
  const seen = sees(ctx, self);
  return (key:string) => {
    if (key.startsWith('npc:')) { const b = ctx.db.npcBody.key.find(whoOf(key)); return !!b && b.roomId === self.roomId && seen(b); }
    if (key.startsWith('player:')) return [...ctx.db.player.iter()].some(p => p.roomId === self.roomId && playerKey(p.identity) === key);
    return key === creatureKey(self.roomId);
  };
};
// Sender-scoped: the latest use of each in my room, and the latest artifact of
// theirs that went off (phase 'trigger'); seq counts the uses of one of them.
// item is the very one it is a use of and slot where that was, only in my own
// row and not of an artifact: else 0 and ''. What others carry is their own business.
export const usesInMyRoom = db.view({name:'uses_in_my_room', public:true},
  t.array(t.row('UseInMyRoom', {who:t.string(), seq:t.u32(), item:t.u64(), slot:t.string(), def:t.string(), motion:t.string(), phase:t.string(),
    castMicros:t.u64(), recoverMicros:t.u64(), x:t.f64(), y:t.f64(), z:t.f64()})), ctx => {
    const self = catalog.size && Number(ctx.db.used.count()) ? ctx.db.player.identity.find(ctx.sender) : undefined;
    if (!self) return [];
    const seen = seesWho(ctx, self), mine = playerKey(self.identity);
    return [...ctx.db.used.iter()].filter(u => u.roomId === self.roomId && seen(u.key))
      .map(({id:_i, roomId:_r, key, item, slot, ...u}) => ({who:key, ...u, item:key === mine && slot ? item : 0n, slot:key === mine ? slot : ''}));
  });
// Sender-scoped: what everybody I see has for a while. until by the server's clock.
// 0: for as long as I wear what gives it, only of mine and what my client moves me by (walk.ts Ways), or how much further off I
// can pick something up (reach), left then being that part in hundredths.
export const conditionsInMyRoom = db.view({name:'conditions_in_my_room', public:true},
  t.array(t.row('ConditionInMyRoom', {who:t.string(), is:t.string(), until:t.u64(), left:t.i32()})), ctx => {
    const mine = playerKey(ctx.sender), worn = catalog.size ? ctx.db.wornWays.key.find(mine) : undefined, any = catalog.size > 0 && Number(ctx.db.condition.count()) > 0;
    const self = any || worn ? ctx.db.player.identity.find(ctx.sender) : undefined;
    if (!self) return [];
    const seen = any ? seesWho(ctx, self) : undefined, own = worn?.given.split(' ').map(word => { const [is, left = '0'] = word.split(':'); return {who:mine, is, until:0n, left:Number(left)}; }) ?? [];
    return seen ? [...[...ctx.db.condition.iter()].filter(r => !r.resting && seen(r.key)).map(({key, is, until, left}) => ({who:key, is, until, left})), ...own] : own;
  });
// Sender-scoped: the traps in my room, a foe's only from close by. arms: when
// it goes off for whoever steps on it, by the server's clock. How near is by the edge
// of where it does (uses.ts offTrap), so that a wide one is seen before it is stepped on.
const TRAP_SEEN = 2;
export const trapsInMyRoom = db.view({name:'traps_in_my_room', public:true},
  t.array(t.row('TrapInMyRoom', {id:t.u64().primaryKey(), def:t.string(), who:t.string(), x:t.f64(), y:t.f64(), z:t.f64(), arms:t.u64()})), ctx => {
    const self = catalog.size && Number(ctx.db.trap.count()) ? ctx.db.player.identity.find(ctx.sender) : undefined;
    if (!self) return [];
    const key = playerKey(self.identity), feud = feudIn(ctx, self.roomId), at = ctx.db.motion.identity.find(self.identity) ?? self;
    const me = {key, faction:factionOf(ctx, key, self.roomId), sparing:false};
    return [...ctx.db.trap.iter()].filter(r => r.roomId === self.roomId &&
      (relation(me, r, feud) !== 'foe' || use.offTrap(r, at) <= TRAP_SEEN))
      .map(({id, def, key:who, x, y, z, armsAt}) => ({id, def, who, x, y, z, arms:armsAt}));
  });

// Sender-scoped: the spots, lines and auras in my room (field), and the zones items left where
// they stopped (left), which are shots as well. An aura is wherever `who` is, and only of
// somebody I see. at: when a spot goes off, by the server's clock.
const ZONES = 1n << 63n;
export const fieldsInMyRoom = db.view({name:'fields_in_my_room', public:true},
  t.array(t.row('FieldInMyRoom', {id:t.u64().primaryKey(), kind:t.string(), def:t.string(), who:t.string(), x:t.f64(), y:t.f64(), z:t.f64(),
    dx:t.f64(), dz:t.f64(), radius:t.f64(), length:t.f64(), at:t.u64(), until:t.u64()})), ctx => {
    const self = catalog.size && (Number(ctx.db.field.count()) || Number(ctx.db.spark.count())) ? ctx.db.player.identity.find(ctx.sender) : undefined;
    if (!self) return [];
    const seen = seesWho(ctx, self);
    // Each has the number of its shot, moved out of the way of the others'.
    const zones = [...ctx.db.spark.iter()].flatMap(({id, def}) => {
      const l = ctx.db.left.id.find(id), p = l?.nextAt ? ctx.db.projectile.id.find(id) : undefined, f = p?.roomId === self.roomId ? ctx.db.flight.id.find(id) : undefined;
      return f ? [{id:ZONES + id, kind:'zone', def, who:ctx.db.shotBy.id.find(id)?.who ?? '', x:p!.x, y:p!.y, z:p!.z, dx:0, dz:0, radius:l!.radius, length:0, at:0n, until:f.launchedAt + f.end}] : [];
    });
    return zones.concat([...ctx.db.field.iter()].filter(r => r.roomId === self.roomId && r.kind !== 'tether' && (r.kind !== 'aura' || seen(r.key)))
      .map(({id, kind, def, key:who, x, y, z, dx, dz, radius, length, nextAt, until}) => ({id, kind, def, who, x, y, z, dx, dz, radius, length, at:kind === 'spot' ? nextAt : 0n, until})));
  });

// Sender-scoped: who is tied to whom in my room, by which item and until when. Only of two that I both see.
export const tiesInMyRoom = db.view({name:'ties_in_my_room', public:true},
  t.array(t.row('TieInMyRoom', {id:t.u64().primaryKey(), def:t.string(), who:t.string(), other:t.string(), until:t.u64()})), ctx => {
    const self = catalog.size && Number(ctx.db.field.count()) ? ctx.db.player.identity.find(ctx.sender) : undefined;
    if (!self) return [];
    const seen = seesWho(ctx, self);
    return [...ctx.db.field.iter()].filter(r => r.kind === 'tether' && r.roomId === self.roomId && seen(r.key) && seen(r.met)).map(({id, def, key:who, met:other, until}) => ({id, def, who, other, until}));
  });

// What of a character a shot can hit: a cylinder on its feet, as tall as its
// pose makes it (walk.ts heightOf), so a crouch lets one pass overhead, or as
// tall as it sits (Character tall). An AI
// aims at the same one.
function targetOf(world:ReturnType<typeof arrowWorld>, c:Actor):Target {
  return {key:c.key, ...spot(c), y:feetOf(world, c), radius:0.4, height:c.body ? c.tall && !c.body.crouch ? c.tall : heightOf(c.body) : BODY};
}

// The one geometric sight test for camps, towns and creatures. This is not
// reputation: hostile actors can be unseen, and veils still have their own rules.
function canSee(world:ReturnType<typeof arrowWorld>, c:Actor, foe:Target):boolean {
  const me = targetOf(world, c);
  const y = c.body ? world.eye(c.body, c.tall && !c.body.crouch ? c.tall : undefined) : me.y + me.height * .75;
  return seesTarget({x:me.x, y, z:me.z}, foe, world.solid);
}

// What a shot with these numbers does to one target it reaches is the shot's
// own damage, through the same path as a swing (hitCharacter). It meets whom
// its shooter's side may shoot (character.ts mayShoot) and passes through
// everyone else.
// Shields never take one.
function shotTargets(ctx:Context, roomId:string, by:Side, world:ReturnType<typeof arrowWorld>):Target[] {
  const out:Target[] = [];
  const feud = feudIn(ctx, roomId);
  for (const c of charactersIn(ctx, roomId)) if (c.health && (mayShoot(by, c, feud) || raves(ctx, by, c)) && !lets(ctx, by.key, c.key))
    out.push({...targetOf(world, c), key:targetName(c.key)});
  return out;
}

// A point on a straight or falling path (arrow.ts fly), meeting targets and
// stopping in geometry (stuck) or when spent: how a bow's shot goes, and one
// that mends.
const pointShape = (shot:Projectile, world:ReturnType<typeof arrowWorld>, targets:Target[]) => (w:Window):Leg => {
  // Pierce is counted by the shared lifecycle, so fly reports every target.
  const leg = fly({x:shot.x, y:shot.y, z:shot.z}, {x:shot.vx, y:shot.vy, z:shot.vz}, shot.gravity,
    seconds(w.from), seconds(w.to), seconds(w.end), world.solid, targets, w.skip, Infinity);
  return {contacts:leg.hits,
    stop:leg.stop === undefined ? undefined : {at:micros(leg.stop), reason:leg.reason!, stuck:leg.reason === 'wall'}};
};

// A foe's shot that is about to hit somebody may not (uses.ts turns): it stops there, or
// flies back the way it came as a shot of theirs, with all that it had (rows).
function turned(ctx:Context, shot:Projectile, f:Flight, c:Actor, t:number, rows:(id:bigint)=>void):'' | 'stops' | 'back' {
  const how = catalog.size ? use.turns(ctx, c.key) : '';
  if (how === 'back') rows(launchShot(ctx, {roomId:shot.roomId, owner:ownerOf(ctx, c), kind:shot.kind, origin:shotAt(shot, {x:shot.vx, y:shot.vy, z:shot.vz}, shot.gravity, t),
    velocity:{x:0 - shot.vx, y:shot.gravity*t - shot.vy, z:0 - shot.vz}, gravity:shot.gravity, end:f.end, until:0n, pierce:f.pierce, damage:f.damage, impact:f.impact}, c));
  return how;
}

// A bow's shot (projectile.ts kind), at whom its shooter may hurt
// (shotTargets). A shooter who left while it flew still
// has it land, with no counterattack against a missing player. One that bursts
// (its blast row) then does so where it stopped, to everybody else it could
// have hit who is near enough with no wall between; and one that leaves
// something (its left row) does so there too.
const arrowKind:ShotKind = {
  turn(ctx, shot, f, world, g) {
    const {roomId} = shot;
    const side = sideOf(ctx, shot);
    const shape = pointShape(shot, world, shotTargets(ctx, roomId, side, world));
    const met = new Set(f.struck.split(' '));
    // Sent back: whatever it would do where it stops is with the one that flies back.
    let gone = false;
    const resolve = ({key, t}:Contact):Resolution => {
      const c = targetNamed(ctx, roomId, key);
      const how = c?.health ? turned(ctx, shot, f, c, t, id => {
        gone = true;
        if (row) ctx.db.blast.insert({...row, id});
        if (leaves) ctx.db.left.insert({...leaves, id});
        if (reveals) ctx.db.omen.insert({...reveals, id});
      }) : '';
      if (how) { met.add(key); return 'stopped'; }
      const landed = c?.health && hitCharacter(ctx, c, f.damage, g,
        {who:side.key, impact:f.impact, cause:'shot', weapon:shot.kind, from:{x:c.x - shot.vx, z:c.z - shot.vz},
          over:shotAt(shot, {x:shot.vx, y:shot.vy, z:shot.vz}, shot.gravity, t).y - feetOf(world, c)});
      if (landed && landed !== 'blocked') oiled(ctx, characterOf(ctx, side.key), shot.id, c.key, {x:c.x - shot.vx, y:shot.y, z:c.z - shot.vz}, world);
      met.add(key);
      return 'counted';
    };
    const row = ctx.db.blast.id.find(shot.id), heavy = towns && breaking.get(shot.kind);
    const leaves = ctx.db.left.id.find(shot.id), reveals = ctx.db.omen.id.find(shot.id);
    const stopped = row || heavy || leaves || reveals ? (({at, stuck}:Stop) => {
      if (gone) return;
      const v = {x:shot.vx, y:shot.vy, z:shot.vz}, s = seconds(at);
      // Off the face it went into, not inside it.
      const p = stuck ? burstPoint(shot, v, shot.gravity, s, world.solid) : shotAt(shot, v, shot.gravity, s);
      if (leaves) leaveBehind(ctx, shot, side, leaves, settle(p, world.solid));
      if (reveals) omenAt(ctx, shot, side, reveals, settle(p, world.solid));
      if (row) {
        for (const target of shotTargets(ctx, roomId, side, world)) {
          const c = !met.has(target.key) && inBurst(p, row.radius, target, world.solid) ? targetNamed(ctx, roomId, target.key) : undefined;
          if (c?.health) hitCharacter(ctx, c, row.damage, g, {who:side.key, impact:f.impact, cause:'shot', weapon:shot.kind, from:{x:p.x, z:p.z}});
        }
      }
      // Walls after people, who had their shelter until now. A little way in from the face it went into.
      if (heavy && stuck) for (const town of people.breach(ctx, side, inward(shotAt(shot, v, shot.gravity, s), {...v, y:v.y - shot.gravity*s}), heavy, sceneOf(ctx, roomId, true)))
        wronged(ctx, roomId, town, side.key);
    }) : undefined;
    return {shape, resolve, stopped};
  },
  forget:(ctx, id) => { ctx.db.blast.id.delete(id); }
};
type Origin = Pick<Projectile, 'roomId' | 'owner'>;
function leaveBehind(ctx:Context, shot:Origin, side:Side, {id:_, ...row}:Omit<Left, 'nextAt'>, origin:Vec) {
  const id = layDown(ctx, shot, side, row, origin);
  ctx.db.left.insert({...row, id, nextAt:ctx.timestamp.microsSinceUnixEpoch + row.every});
  return id;
}
// The omen a shot brought, up where it lies from now on.
function omenAt(ctx:Context, shot:Origin, side:Side, omen:Omen, origin:Vec) {
  ctx.db.omen.id.delete(omen.id);
  ctx.db.omen.insert({...omen, id:layDown(ctx, shot, side, omen, origin), up:true});
}
// What a shot leaves is a shot too, one that stays where it is until it is
// spent, so the room draws it and clears it away like any other. The one of its
// kind before it from the same hands in the same room ends, so nobody stacks them.
function layDown(ctx:Context, {roomId, owner}:Origin, side:Side, {kind, lasts}:{kind:string, lasts:bigint}, origin:Vec) {
  const now = ctx.timestamp.microsSinceUnixEpoch;
  for (const p of [...ctx.db.projectile.iter()]) {
    const f = p.roomId === roomId && p.kind === kind && !p.vx && !p.vy && !p.vz && ctx.db.shotBy.id.find(p.id)?.who === side.key && ctx.db.flight.id.find(p.id);
    if (f && f.launchedAt + f.end > now) endEarly(ctx, f);
  }
  return launchShot(ctx, {roomId, owner, kind, origin, velocity:{x:0, y:0, z:0}, gravity:0,
    end:lasts, until:lasts, pierce:0, damage:0, impact:0}, side);
}
// A shot is spent as of now, whatever it had left.
function endEarly(ctx:Context, f:Flight) {
  const now = ctx.timestamp.microsSinceUnixEpoch;
  ctx.db.flight.id.update({...f, end:now > f.launchedAt ? now - f.launchedAt : 1n});
}
const inward = (p:Vec, v:Vec):Vec => { const n = 0.05 / (Math.hypot(v.x, v.y, v.z) || 1); return {x:p.x + v.x*n, y:p.y + v.y*n, z:p.z + v.z*n}; };

// A shot that mends (projectile.ts kind), by its balm row. It meets only those
// its sender's side may mend (character.ts mayMend) who need it as it comes by,
// and goes past everyone else, a foe as much as a friend with nothing wrong.
const mendKind:ShotKind = {
  turn(ctx, shot, _f, world) {
    const row = ctx.db.balm.id.find(shot.id);
    if (!row) return undefined;
    const {roomId} = shot, side = sideOf(ctx, shot), feud = feudIn(ctx, roomId);
    const targets = charactersIn(ctx, roomId).filter(c=>mayMend(side, c, feud) && ails(ctx, c))
      .map(c=>({...targetOf(world, c), key:targetName(c.key)}));
    const resolve = ({key}:Contact):Resolution => {
      const c = targetNamed(ctx, roomId, key), whole = c && ails(ctx, c) ? wholeOf(ctx, c)! : 0;
      if (!c || !whole) return 'passed';
      saveHealth(ctx, c, Math.min(whole, c.health + row.mends));
      if (catalog.size) use.gave(ctx, side.key, c);
      const wards = ctx.db.ward.id.find(shot.id), veils = ctx.db.omen.id.find(shot.id);
      if (wards || veils) {
        const {x, y, z} = targetOf(world, c), floor = settle({x, y:y + 0.5, z}, world.solid);
        if (wards) {
          const {id:_, ...kept} = wards;
          ctx.db.ward.id.delete(shot.id);
          ctx.db.ward.insert({...kept, id:layDown(ctx, shot, side, kept, floor), up:true});
        }
        if (veils && (camps.length || towns)) veilOver(ctx, shot, side, c, veils, floor); // whose clock ends it
      }
      return 'counted';
    };
    return {shape:pointShape(shot, world, targets), resolve};
  },
  forget:(ctx, id) => { ctx.db.balm.id.delete(id); }
};

function veilOver(ctx:Context, shot:Origin, side:Side, c:Actor, veils:Omen, floor:Vec) {
  unveil(ctx, c.key);
  ctx.db.veil.insert({key:c.key, roomId:c.roomId, until:ctx.timestamp.microsSinceUnixEpoch + veils.lasts});
  omenAt(ctx, shot, side, {...veils, lasts:veils.lasts < VEIL_SIGN ? veils.lasts : VEIL_SIGN}, floor);
}

// A ward one of them left (projectile.ts kind), by its ward row. It goes
// nowhere and meets nobody: what would hurt somebody by it asks it (warded).
const wardKind:ShotKind = {
  turn:(ctx, shot) => ctx.db.ward.id.find(shot.id)?.up ? {shape:() => ({contacts:[]}), resolve:() => 'passed'} : undefined,
  forget:(ctx, id) => { ctx.db.ward.id.delete(id); }
};

// An omen on the floor (projectile.ts kind), by its omen row, meets nobody
// either: it is asked who is seen by it (sightIn). How long that of a veil lies.
const VEIL_SIGN = 1_000_000n;
const omenKind:ShotKind = {
  turn:(ctx, shot) => ctx.db.omen.id.find(shot.id)?.up ? {shape:() => ({contacts:[]}), resolve:() => 'passed'} : undefined,
  forget:(ctx, id) => { ctx.db.omen.id.delete(id); }
};

// One that a usable item sent (projectile.ts kind), by its spark row: whom it
// meets, what it does to each and what where it stops is the item's (uses.ts).
const sparkKind:ShotKind = {
  turn(ctx, shot, f, world) {
    // What it left where it stopped is that kind's to turn, as any other's is.
    if (!catalog.size || !ctx.db.spark.id.find(shot.id) || ctx.db.left.id.find(shot.id)) return undefined;
    const {roomId} = shot, v = {x:shot.vx, y:shot.vy, z:shot.vz};
    const spark = use.flying(ctx, shot.id, roomId, sideOf(ctx, shot), world, new Set(f.struck.split(' ')), targetName);
    if (!spark) return undefined;
    let gone = false, held = false, hit = '';
    const resolve = ({key, t}:Contact, place:number):Resolution => {
      if (spark.full(place)) return 'passed';
      const c = targetNamed(ctx, roomId, key);
      const how = c?.health && spark.foes ? turned(ctx, shot, f, c, t, id => { gone = true; use.turnsBack(ctx, shot.id, id);
        const thrown = ctx.db.volley.id.find(shot.id); if (thrown) ctx.db.volley.insert({...thrown, id}); }) : '';
      if (how) { held = true; return 'stopped'; }
      hit = c?.key ?? '';
      if (c?.health) spark.meets(c.key, {x:c.x - v.x, y:shotAt(shot, v, shot.gravity, t).y, z:c.z - v.z});
      return 'counted';
    };
    const now = (s:number) => ({at:shotAt(shot, v, shot.gravity, s), v:{...v, y:v.y - shot.gravity * s}, gravity:shot.gravity, seconds:seconds(f.end) - s});
    return {shape:spark.rests ? () => ({contacts:[]}) : pointShape(shot, world, spark.targets.map(target=>({...target, key:targetName(target.key)}))), resolve,
      stopped({at, stuck, reason}, hits) {
        if (gone) return;
        const s = seconds(at), leg = {...now(s), pierce:f.pierce - hits};
        if (stuck) leg.at = burstPoint(shot, v, shot.gravity, s, world.solid);
        // One that somebody's guard stopped goes nowhere from there.
        if (held) spark.ends(leg.at); else spark.stops(leg, stuck ? 'wall' : reason === 'pierce' ? 'hit' : 'spent', hit);
      },
      flew:(flown, struck) => spark.flew?.({...now(seconds(flown)), pierce:f.pierce}, shotAt(shot, v, shot.gravity, seconds(f.flown)), seconds(flown), struck)};
  },
  forget:(ctx, id) => { use.forgets(ctx, id); ctx.db.sparkUser.id.delete(id); ctx.db.volley.id.delete(id); ctx.db.thrownItem.id.delete(id); ctx.db.course.id.delete(id); }
};

// What a shot left where it stopped (projectile.ts kind), by its left row. It
// goes nowhere and meets nobody; each time it is due it hurts whoever its
// shooter's side may shoot (shotTargets) near it with no wall between, or does
// what the item does that left it (its spark row; uses.ts pulse).
const leftKind:ShotKind = {
  turn(ctx, shot, f, world, g) {
    const row = ctx.db.left.id.find(shot.id);
    if (!row?.nextAt) return undefined;
    const now = ctx.timestamp.microsSinceUnixEpoch, over = f.launchedAt + f.end, side = sideOf(ctx, shot);
    let {nextAt} = row;
    const spark = catalog.size > 0 && !!ctx.db.spark.id.find(shot.id);
    for (; nextAt <= now && nextAt <= over; nextAt += row.every)
      if (spark) use.pulse(ctx, shot.id, shot.roomId, side, world, shot);
      else for (const target of shotTargets(ctx, shot.roomId, side, world)) {
        const c = inBurst(shot, row.radius, target, world.solid) ? targetNamed(ctx, shot.roomId, target.key) : undefined;
        if (c?.health) hitCharacter(ctx, c, row.damage, g, {who:side.key, impact:0, cause:'shot', weapon:shot.kind, from:shot, steady:true});
      }
    if (nextAt !== row.nextAt) ctx.db.left.id.update({...row, nextAt});
    return {shape:() => ({contacts:[]}), resolve:() => 'passed'};
  },
  forget:(ctx, id) => { ctx.db.left.id.delete(id); }
};

// The first that claims a shot flies it.
const shotKinds:ShotKind[] = [sparkKind, crescentKind, mendKind, wardKind, omenKind, leftKind, arrowKind];

// Fly every shot in a room up to now, and clear away the ones that stopped a
// while ago. The clock stops when the room has none left.
export const shotTurn = db.reducer({onSchedule:shotClock}, {clock:shotClock.rowType}, (ctx,{clock}) => {
  if (ctx.connectionId !== null || !ctx.sender.isEqual(ctx.databaseIdentity))
    throw new SenderError('server timer only');
  const {roomId} = clock;
  if (ctx.db.shotClock.roomId.find(roomId)?.scheduledId !== clock.scheduledId) return;
  const now = ctx.timestamp.microsSinceUnixEpoch;
  const shots = [...ctx.db.projectile.iter()].filter(p=>p.roomId===roomId).sort((a,b)=>a.id<b.id ? -1 : a.id>b.id ? 1 : 0);
  const world = arrowWorld(ctx, roomId);
  const g = ground(ctx, roomId);
  for (const shot of shots) {
    const f = ctx.db.flight.id.find(shot.id);
    if (!f) { forgetShot(ctx, shot.id); continue; }
    if (shot.stopped) {
      if (expired(f.launchedAt, shot.stopped, shot.stuck, now)) forgetShot(ctx, shot.id);
      continue;
    }
    let turn:ShotTurn | undefined;
    for (const kind of shotKinds) if ((turn = kind.turn(ctx, shot, f, world, g))) break;
    const out = turn && advance(f, now, turn.shape, turn.resolve);
    if (!turn || !out) continue;
    ctx.db.flight.id.update({...f, flown:out.flown, struck:out.struck});
    if (out.stopped || out.hits !== shot.hits)
      ctx.db.projectile.id.update({...shot, stopped:out.stopped, stuck:out.stop?.stuck ?? shot.stuck, hits:out.hits});
    if (out.stop) turn.stopped?.(out.stop, out.hits); else turn.flew?.(out.flown, out.struck);
  }
  if (![...ctx.db.projectile.iter()].some(p=>p.roomId===roomId)) ctx.db.shotClock.roomId.delete(roomId);
});

// Sender-scoped: the shots in my room.
export const projectilesInMyRoom = db.view({name:'projectiles_in_my_room', public:true},
  t.array(t.row('ShotInMyRoom', {id:t.u64(), ...shotFields()})), ctx => {
    const self = ctx.db.player.identity.find(ctx.sender);
    return ctx.from.projectile.where(row=>row.roomId.eq(self?.roomId ?? '-')).build();
  });

// Sender-scoped: the hit reactions in my room, without the server's clock.
export const hitStatesInMyRoom = db.view({name:'hit_states_in_my_room', public:true},
  t.array(t.row('HitStateInMyRoom', hitFields())), ctx => {
    const self = ctx.db.player.identity.find(ctx.sender);
    if (!self) return [];
    return [...ctx.db.hitState.iter()].filter(h=>h.roomId===self.roomId).map(({until:_, ...h})=>h);
  });

// ---- Rival camps (camps.ts) ----
// The first policy over characters. The world pack says where each camp
// stands, who its enemies are, what a wave is and how often one leaves; the
// server decides who spawns, whose side they are on and whom they go after
// (think). What they then do is what any character does: think only returns
// intents, and perform() carries them out.

// How often a room's camps are looked at, and the walking ticks in between.
const CAMP_TICK = 100_000n;
const WALK_TICKS = Number(CAMP_TICK / TICK_MICROS);
type Mind = NonNullable<ReturnType<Context['db']['campUnit']['key']['find']>>;
const unitOf = (u:Mind):Pick<WaveUnit, 'health' | 'pace' | 'rest' | 'scavenge'> & {stays?:boolean} | undefined =>
  camps.find(d=>d.name===u.camp)?.wave[u.kind] ?? (catalog.size ? callingOf(callings, u.camp) : undefined);

// How whoever holds it fights, if at all: a shooter by the kind of its shot.
// An AI keeps to its own way: an archer has no use for a wand, however good.
const wayOf = (equipment:string):`shoots ${string}` | 'mends' | 'swings' | undefined => {
  const shot = checkShot(rules.projectile?.({...origin, equipment}));
  return shot ? shot.mends ? 'mends' : `shoots ${shot.kind}` : !rules.sweepHit ? undefined : 'swings';
};
const inKit = (set:Record<string, string>) => hands(defs, Object.entries(set).map(([slot, def], i)=>({id:BigInt(i), def, slot})), npcStance).equipment;
for (const c of camps) for (const u of c.wave) {
  const fail = (why:string):never => { throw Error('Camp ' + c.name + ': ' + u.creature + ' ' + why); };
  if (!wayOf(u.equipment) || wayOf(u.equipment) === 'mends') fail('needs the game\'s sweepHit, or equipment that shoots');
  for (const set of u.gear ?? []) {
    const worn = Object.entries(set).map(([slot, def], i)=>({id:BigInt(i), def, slot}));
    if (!itemsOn || !validLayout(defs, worn, armour, backpack)) fail('has gear that doesn\'t fit: ' + JSON.stringify(set));
    const {equipment} = hands(defs, worn, npcStance);
    if (!equipment || !wayOf(equipment) || wayOf(equipment) === 'mends') fail('has gear with nothing to fight with in kit0.mainHand');
  }
}

for (const c of callings) if (!wayOf(c.equipment) || wayOf(c.equipment) === 'mends')
  throw Error('Calling ' + c.kind + ' needs the game\'s sweepHit, or equipment that shoots');
for (const u of (towns?.towns ?? []).flatMap(t=>t.units)) for (const held of [u.equipment, ...(itemsOn ? u.gear ?? [] : []).map(inKit)])
  if ((u.role === 'healer') !== (held !== undefined && wayOf(held) === 'mends'))
    throw Error('Town unit ' + u.creature + (u.role === 'healer' ? ' is a healer and needs equipment whose shot mends' : ' is no healer, and its equipment mends'));

for (const [name, b] of Object.entries(towns?.buildings ?? {})) for (const r of [...b.recipes ?? [], ...b.wares ?? []]) for (const item of Object.keys(r.items ?? {}))
  if (!itemsOn || !defs[item]) throw Error('Town building ' + name + ' makes ' + item + ', which is no item');
for (const [name, b] of Object.entries(towns?.buildings ?? {})) for (const r of b.wares ?? []) if (r.staple) for (const item of Object.keys(r.items ?? {}))
  if (!priced(defs[item].price)) throw Error('Town building ' + name + ' always has ' + item + ' for sale, which has no price');
for (const [name, b] of Object.entries(towns?.buildings ?? {})) for (const {item} of b.forges ?? [])
  if (!itemsOn || !defs[item]?.worth) throw Error('Town building ' + name + ' forges ' + item + ', which is no item anybody would trade up to');

const chunkAt = (roomId:string, c:Cell) => roomId+':'+Math.floor(c.x/size)+':'+Math.floor(c.z/size);

// A character went down: its faction turns on the player who landed the blow,
// and only it does; or, a town that keeps scores, what it and its enemies make of them changes.
const fallen = (ctx:Context, c:Actor, by:string) => c.faction && scored(c.faction)
  ? credit(ctx, c.roomId, c.faction, by, repute!.kill) : wronged(ctx, c.roomId, c.faction, by, true);

// ---- What towns make of a player (repute.ts) ----

const repute = towns?.reputation;
const scored = (faction:string) => !!repute && towns!.towns.some(t=>t.name===faction);
const scoreOf = (ctx:Reading, roomId:string, town:string, who:string) => ctx.db.reputation.key.find(grudgeKey(roomId, town, who))?.score ?? 0;

// The one place where a deed changes a score: something was done to a town, once,
// and by is the key of who is to answer for it. Only a player's counts: what an
// NPC does is the towns' war, and what nobody did ('') is nobody's.
// times, gained: how many times over it counts, for the town and for its enemies.
function credit(ctx:Context, roomId:string, town:string, by:string, {loss, gain}:Weight, times = 1, gained = times) {
  by = summoned.answers(ctx, by);
  if (!by.startsWith('player:')) return;
  const now = ctx.timestamp.microsSinceUnixEpoch;
  for (const {name} of towns!.towns) {
    const change = name === town ? -loss*times : atWar(towns, name, town) ? gain*gained : 0;
    if (!change) continue;
    const key = grudgeKey(roomId, name, by), row = ctx.db.reputation.key.find(key), next = shifted(repute!, row ?? undefined, now, change);
    if (!next.score) { if (row) ctx.db.reputation.key.delete(key); }
    else if (row) ctx.db.reputation.key.update({...row, ...next}); else ctx.db.reputation.insert({key, roomId, faction:name, who:by, ...next});
  }
}
// Blocks of a town lost health: all of it counts against whoever did it, but its
// enemies thank them only for what they had not done to that block before.
function harmed(ctx:Context, town:{name:string, roomId:string}, who:string, lost:Lost[]) {
  who = summoned.answers(ctx, who);
  if (!scored(town.name) || !who.startsWith('player:')) return;
  let all = 0, first = 0;
  const dents = new Map<string, string[]>();
  for (const {work, block, was, now} of lost) {
    const key = work+'/'+Math.floor(block/SECTION)+'/'+who, i = block%SECTION;
    let dent = dents.get(key);
    if (!dent) dents.set(key, dent = [...ctx.db.townDent.key.find(key)?.state ?? '.'.repeat(SECTION)]);
    const least = dent[i] === '.' ? was : Math.min(was, parseInt(dent[i], 36));
    all += was - now;
    if (now < least) { first += least - now; dent[i] = now.toString(36); }
  }
  for (const [key, dent] of dents) {
    const row = {key, roomId:town.roomId, who, state:dent.join('')};
    if (ctx.db.townDent.key.find(key)) ctx.db.townDent.key.update(row); else ctx.db.townDent.insert(row);
  }
  credit(ctx, town.roomId, town.name, who, repute!.block, all, first);
}
// Scores below 0 climb back by the server's clock, whoever is there meanwhile.
// What a town held against somebody before the game kept scores becomes one that
// is back at 0 when that would have ended, or a killing's worth if it had no end.
function settleScores(ctx:Context, roomId:string) {
  if (!repute) return;
  const now = ctx.timestamp.microsSinceUnixEpoch;
  if (Number(ctx.db.grudge.count()) || Number(ctx.db.anger.count())) {
    for (const g of [...ctx.db.grudge.iter()]) if (g.roomId===roomId && scored(g.faction)) {
      const until = ctx.db.anger.key.find(g.key)?.until;
      const score = until === undefined ? Math.max(repute.least, -repute.kill.loss) : owed(repute, Number(until - now)/1e6);
      if (score && !ctx.db.reputation.key.find(g.key)) ctx.db.reputation.insert({key:g.key, roomId, faction:g.faction, who:g.who, score, at:now});
      ctx.db.grudge.key.delete(g.key);
    }
    for (const a of [...ctx.db.anger.iter()]) if (a.roomId===roomId && scored(a.faction)) ctx.db.anger.key.delete(a.key);
  }
  for (const row of [...ctx.db.reputation.iter()]) if (row.roomId===roomId && row.score < 0) {
    const next = faded(repute, row, now);
    if (!next.score) ctx.db.reputation.key.delete(row.key); else if (next.score !== row.score) ctx.db.reputation.key.update({...row, ...next});
  }
}

// A player did something to a faction's people or its buildings. Only a killing
// starts a quarrel; anything more while it lasts keeps a town that forgives
// angry as long again, and another killing longer (towns.ts angerFor).
function wronged(ctx:Context, roomId:string, faction:string | undefined, by:string, killed = false) {
  by = summoned.answers(ctx, by);   // what somebody called does is their caller's doing
  if (!faction || scored(faction) || !by.startsWith('player:')) return;
  const key = grudgeKey(roomId, faction, by), held = ctx.db.grudge.key.find(key);
  if (!held && !killed) return;
  if (!held) ctx.db.grudge.insert({key, roomId, faction, who:by});
  if (!forgives(faction)) return;
  const row = ctx.db.anger.key.find(key), most = !!row && angerFor(towns!.forgive!, row.times) >= towns!.forgive!.most;
  const times = !row ? 1 : killed && !most ? row.times + 1 : row.times;
  const next = {key, roomId, faction, who:by, times, until:ctx.timestamp.microsSinceUnixEpoch + angerMicros(times)};
  if (row) ctx.db.anger.key.update(next); else ctx.db.anger.insert(next);
}
const forgives = (faction:string) => !!towns?.forgive && towns.towns.some(t=>t.name===faction);
const angerMicros = (times:number) => BigInt(angerFor(towns!.forgive!, times)) * 1_000_000n;

// Towns get over it by the server's clock, whoever is there meanwhile. A town's
// grudge from before they did starts its time now.
function forgive(ctx:Context, roomId:string) {
  if (!Number(ctx.db.grudge.count()) && !Number(ctx.db.anger.count())) return;
  const now = ctx.timestamp.microsSinceUnixEpoch;
  for (const g of [...ctx.db.grudge.iter()]) if (g.roomId===roomId && forgives(g.faction) && !ctx.db.anger.key.find(g.key))
    ctx.db.anger.insert({key:g.key, roomId, faction:g.faction, who:g.who, times:1, until:now + angerMicros(1)});
  for (const a of [...ctx.db.anger.iter()]) {
    if (a.roomId!==roomId || (forgives(a.faction) && a.until > now)) continue;
    const until = forgives(a.faction) && ctx.db.grudge.key.find(a.key) ? a.until + angerMicros(a.times) : 0n;
    if (until) ctx.db.grudge.key.delete(a.key);
    if (until > now) ctx.db.anger.key.update({...a, until}); else ctx.db.anger.key.delete(a.key);
  }
}

// Grudges against players who can no longer come back to where they left are
// let go, and so is their own faction, so a busy room doesn't collect them.
// One with a time of its own (anger) waits for that, and a town's score stays: nobody is forgiven for leaving.
function forgetGrudges(ctx:Context, roomId:string) {
  if (!Number(ctx.db.grudge.count()) && !Number(ctx.db.allegiance.count()) && !Number(ctx.db.townDent.count())) return;
  const known = new Set([...inRoom(ctx, roomId), ...[...ctx.db.lastTile.iter()].filter(p=>p.roomId===roomId)].map(p=>playerKey(p.identity)));
  for (const g of [...ctx.db.grudge.iter()])
    if (g.roomId===roomId && !known.has(g.who) && !ctx.db.anger.key.find(g.key) && !scored(g.faction)) ctx.db.grudge.key.delete(g.key);
  for (const d of [...ctx.db.townDent.iter()]) if (d.roomId===roomId && !known.has(d.who)) ctx.db.townDent.key.delete(d.key);
  for (const a of [...ctx.db.allegiance.iter()])
    if (a.roomId===roomId && a.key.startsWith('player:') && !known.has(a.key)) ctx.db.allegiance.key.delete(a.key);
}

// A fresh room or a new world: nobody out, no grudges or scores, every camp's clock anew.
function clearCamps(ctx:Context, roomId:string) {
  for (const u of [...ctx.db.campUnit.iter()]) if (u.roomId===roomId) dropNpc(ctx, u.key);
  for (const c of [...ctx.db.camp.iter()]) if (c.roomId===roomId) ctx.db.camp.key.delete(c.key);
  for (const g of [...ctx.db.grudge.iter()]) if (g.roomId===roomId) ctx.db.grudge.key.delete(g.key);
  for (const a of [...ctx.db.anger.iter()]) if (a.roomId===roomId) ctx.db.anger.key.delete(a.key);
  for (const r of [...ctx.db.reputation.iter()]) if (r.roomId===roomId) ctx.db.reputation.key.delete(r.key);
  for (const v of [...ctx.db.veil.iter()]) if (v.roomId===roomId) ctx.db.veil.key.delete(v.key);
  for (const name of ['riding', 'aiming', 'loading', 'ridable'] as const) for (const row of [...ctx.db[name].iter()]) if (row.roomId===roomId) ctx.db[name].key.delete(row.key);
  people.clear(ctx, roomId);
  for (const w of [...ctx.db.farWork.iter()]) if (w.roomId===roomId) ctx.db.farWork.key.delete(w.key);
  ctx.db.campClock.roomId.delete(roomId);
}

// The camps' clock runs only while a live player is in the room, so an empty
// room, or one whose players are all down, sends nobody out.
function syncCamps(ctx:Context, roomId:string) {
  if (!camps.length && !towns && !ridables && !callings.length) return;
  const running = ctx.db.campClock.roomId.find(roomId);
  const needed = inRoom(ctx, roomId).some(p=>p.health>0);
  if (running && !needed) ctx.db.campClock.roomId.delete(roomId);
  if (!running && needed) ctx.db.campClock.insert({roomId, scheduledId:0n, scheduledAt:ScheduleAt.interval(CAMP_TICK)});
}

// One look at a room's camps: clear away their dead, send out any wave that is
// due, then let every member make up its mind and do it.
export const campTurn = db.reducer({onSchedule:campClock}, {clock:campClock.rowType}, (ctx,{clock}) => {
  if (ctx.connectionId !== null || !ctx.sender.isEqual(ctx.databaseIdentity))
    throw new SenderError('server timer only');
  const {roomId} = clock;
  if (ctx.db.campClock.roomId.find(roomId)?.scheduledId !== clock.scheduledId) return;
  if (!inRoom(ctx, roomId).some(p=>p.health>0)) return;
  const units = () => [...ctx.db.campUnit.iter()].filter(u=>u.roomId===roomId).sort((a,b)=>a.key<b.key ? -1 : a.key>b.key ? 1 : 0);
  // The dead lie where they fell until a swing they had released has landed,
  // as a downed player's does.
  const flying = new Set([...ctx.db.crescent.iter()].filter(c=>!ctx.db.projectile.id.find(c.id)?.stopped)
    .map(c=>ctx.db.shotBy.id.find(c.id)?.who));
  // Members of a camp the world no longer has (published again with other data) go too.
  for (const u of units()) if (!unitOf(u) || (!ctx.db.npc.key.find(u.key)?.health && !flying.has(npcKey(u.key)))) dropNpc(ctx, u.key);
  if (towns) for (const f of [...ctx.db.folk.iter()])
    if (f.roomId===roomId && !ctx.db.npc.key.find(f.key)?.health && !flying.has(npcKey(f.key))) dropNpc(ctx, f.key);
  for (const v of [...ctx.db.veil.iter()]) if (v.roomId===roomId && v.until <= ctx.timestamp.microsSinceUnixEpoch) ctx.db.veil.key.delete(v.key);
  settleScores(ctx, roomId);
  forgive(ctx, roomId);
  const scene = sceneOf(ctx, roomId);
  sendWaves(ctx, roomId, scene);
  // Over what the seed says is there, also where no player has the chunk: on nothing but
  // loaded ones, a town's own would go on down through the ground under their feet.
  if (toppling(ctx)) comeDown(ctx, roomId, sceneOf(ctx, roomId, true));
  if (ridables) tendRidables(ctx, roomId, sceneOf(ctx, roomId, true));
  for (const u of units()) {
    const c = characterOf(ctx, npcKey(u.key));
    if (!c?.health || falling(ctx, c.key)) continue;
    // In somebody, as in a room saved before bodies were solid: out of them first.
    if (c.body && !stunned(ctx, c.key) && !pendingAttack(ctx, c.key) && part(ctx, c, WALK_TICKS, scene)) continue;
    for (const intent of think(ctx, c, u, scene)) perform(ctx, characterOf(ctx, c.key)!, intent, scene);
  }
  if (towns) people.turn(ctx, roomId, sceneOf(ctx, roomId, true));
  slideOn(ctx, roomId, sceneOf(ctx, roomId, true));
  stoop(ctx, roomId, sceneOf(ctx, roomId, true));
  if (towns) drawWorks(ctx, roomId);
});

// The towns' people, and all a town does (townsfolk.ts): on the camps' clock.
const people = townsfolk({chip:conjuring.chip, first:(ctx, key) => catalog.size ? use.first(ctx, key) : undefined, raves:(ctx, key) => catalog.size > 0 && use.raves(ctx, key), heard:(ctx, key) => catalog.size ? drawn.heard(ctx, key) : undefined, heeded:drawn.heeded, seedOf, characterOf, charactersIn, perform, stride, leaper:leaperOf, part, delay, topple, falling, attackOn, targetOf, feudIn, sightIn, misses, canSee, chunkAt, issue, better:bettered, keepsAll, outfit, dropNpc, harmed,
  // Whoever has a backpack gathers into that. An NPC has none: what a town's people carry is on their own rows.
  // undefined where nothing of the kind can be carried, too.
  pocket:(ctx, c) => stacksOn && c.kind !== 'npc' ? {
    room:what => roomInPack(defs, packed(ctx, carrierOf(c)), backpack, what),
    gain:(what, n) => { trades(ctx, c, {}, {[what]:n}); }} : undefined,
  earns, pockets,
  worth:what => {
    const kinds = stacksOn ? stackDefs(defs) : {}, of = kinds[what];
    return !kinds.gold ? undefined : what === 'gold' ? 100 : of && defs[of.def].hundred;
  },
  bid(ctx, c, stand) {
    // What came with them was never made, and is nobody's to sell (trade).
    const all = stacksOn ? theirs(ctx, c) : [], goods = all.filter(i=>i.id && !i.amount && !ctx.db.issued.id.find(i.id)), at = goods.length ? stand() : undefined;
    // Only what the deal itself would go through for: with their pack full, the price of one piece may find no place where another's does.
    const line = at && lines(defs, at, {goods, gold:0, room:true}).find(l=>l.side === 'sell' && !l.why && typeof takeUp(defs, at, all, backpack, {what:l.what, side:'sell', n:1, gold:l.gold}) !== 'string');
    return line && {id:naming(line.what)!.id!, what:line.what, gold:line.gold};
  },
  spare(ctx, c) {
    // Of their own places in it half are for what they may yet sell, and for their gold. What they use up stays with them.
    const all = itemsOn ? theirs(ctx, c).filter(i=>i.id) : [], most = backpack - FINDS >> 1;
    const gear = all.filter(i=>!i.amount && !catalog.has(i.def) && !ctx.db.issued.id.find(i.id)), sells = gear.filter(i=>stacksOn && defs[i.def]?.price);
    const never = gear.filter(i=>!sells.includes(i)), held = all.length - never.length;
    return {over:[...never, ...sells.slice(0, Math.max(0, held - most))].map(i=>i.id), room:Math.max(0, most - all.length), holds:backpack};
  },
  lay:(ctx, id, roomId, at) => itemsOn && lay(ctx, id, roomId, at), unmake,
  idle:(ctx, key) => !stunned(ctx, key) && !pendingAttack(ctx, key),
  harm:speed => fallRules ? fallDamage(fallRules, speed) : 0,
  gait:(ctx, c) => mountOf(ctx, c.key)?.kind.pace ?? (waysOf(ctx, c.key).quick ? BRISK_PACE : 1),
  rooted:(ctx, key) => !!waysOf(ctx, key).rooted,
  sprint(ctx, c, b, mx, mz) {
    if (!rules.sprint || c.mount || !(mx || mz)) return 0;
    const ways = waysOf(ctx, c.key), s = sprintUnder(sprintOf(c.skills), ways), far = s.skills ? STEP * paced(b, mx, mz, s.skills, s.turnRate).pace / PACE : s.step;
    return ways.quick && far > 0 ? Math.max(far, STEP * BRISK_PACE) : far;
  },
  tall:kind => kindOf(kind)!.tall,
  putUp, shove, lift,
  rearm(ctx, key, roomId, item) {
    // What they had in hand goes with them, on their back, or at their feet with no room there.
    const slot = kitSlot(npcStance.activeKit, 'mainHand'), mine = carried(ctx, npcKey(key)), was = mine.find(i => i.slot === slot), to = freePack(mine, backpack);
    if (was?.def === item) return;
    const had = inHands(ctx, characterOf(ctx, npcKey(key))!);
    if (was && to) putItem(ctx, {...ctx.db.item.id.find(was.id)!, slot:to, scope:scopeFor(npcKey(key), to, roomId)});
    else if (was) lay(ctx, was.id, roomId, spot(characterOf(ctx, npcKey(key))!));
    issue(ctx, key, roomId, {[slot]:item});
    handled(ctx, npcKey(key), had);
  },
  // Up a ladder and off it again: what they hold is put away and brought out as anybody's.
  climbs(ctx, c, to) { const had = inHands(ctx, c); to(); bears(ctx, c.key); handled(ctx, c.key, had); },
  canFreeHands:canFreeNpcHands,
  busy:(ctx, c) => handsBusy(ctx, c.key), snares:snaresFor,
  prizes:(ctx, c, round, scene, theirs) => prizesFor(ctx, c, round, scene, theirs, 0n, true),
  clear:(ctx, roomId, scene) => { const free = roomFor(ctx, roomId, '', scene.crowd); return at => free(at, at.y); },
  goods:(ctx, roomId) => [...ctx.db.item.iter()].filter(i=>i.owner==='' && i.roomId===roomId && (defs[i.def]?.price || rawOf(i.def))).map(({id,def,x,z})=>({id,x,z,raw:rawOf(def)})),
  rawOf,
  wants:(ctx, c, item) => !!betterWith(ctx, c)(item),
  bare:(ctx, c) => !!fists && strikesOf(ctx, c)[0]?.weapon === fists.equipment,
  shoots(ctx, c) { const shot = shotFrom(c, handOf(ctx, c)); return shot && !shot.mends ? shot.range : 0; },
  strikeReach(ctx, c) { return strikeReach(attackHand(ctx,c).weapon ?? ''); },
  mends(ctx, c) { const shot = shotFrom(c, handOf(ctx, c)); return shot?.mends ? shot.range : 0; },
  ails,
  breaks(ctx, c) { const shot = shotFrom(c, handOf(ctx, c)); return shot && breaking.has(shot.kind) ? shot.range : 0; },
  lobAt(ctx, c, to, world) {
    const shot = shotFrom(c, handOf(ctx, c)), b = c.body;
    const way = shot && b && lob(to.x-b.x, to.y-world.eye(b, upTo(c)), to.z-b.z, shot.speed, shot.gravity);
    if (!way) return;
    const [ax, ay, az] = [way.x, way.y, way.z].map(v=>Math.round(v*AIM)), aim = aimOf(ax, ay, az)!, end = flightTime(shot);
    const from = muzzle(b, aim, world, upTo(c)), v = {x:aim.x*shot.speed, y:aim.y*shot.speed, z:aim.z*shot.speed};
    const {stop, reason} = fly(from, v, shot.gravity, 0, end, end, world.solid, [], new Set(), 1);
    return reason === 'wall' ? {intent:{act:'shoot', ax, ay, az}, lands:inward(shotAt(from, v, shot.gravity, stop!), {...v, y:v.y - shot.gravity*stop!})} : undefined;
  },
  lying:(ctx, roomId, at) => [...ctx.db.item.iter()].filter(i=>i.owner==='' && i.roomId===roomId && Math.hypot(i.x-at.x, i.z-at.z) < 1).map(i=>i.def),
  make(ctx, roomId, item, at) {
    const id = makeItem(ctx, {id:0n, roomId, def:item, owner:'', slot:'', scope:roomId, x:at.x, z:at.z});
    ctx.db.issued.insert({id, roomId, at:0n});
    lay(ctx, id, roomId, at);
  },
  reaches:(scene, c, at, it) => reaches(scene, {...c, ...at, body:{...c.body!, ...at}}, it),
  show:flourish});

// The traps an NPC sees, as near as a player does (TRAP_SEEN), of those that would
// go off under it, and the rings, strips and zones on the floor: it walks round them where there is a way. Not with a foe so
// near that its eyes are on them, so one may still be led over a trap.
const EYES = 6, BESIDE = 0.5;
function snaresFor(ctx:Context, c:Actor, on = 0):Snare[] {
  const near = catalog.size ? use.snares(ctx, c, TRAP_SEEN + on) : [];
  if (!near.length) return near;
  const here = spot(c), feud = feudIn(ctx, c.roomId), sight = sightIn(ctx, c.roomId, feud), world = arrowWorld(ctx, c.roomId);
  return charactersIn(ctx, c.roomId).some(o=>{
    const at = spot(o);
    return o.health && Math.hypot(at.x-here.x, at.z-here.z) <= EYES && relation(c, o, feud) === 'foe' && !sight.hidden(c, {...o, ...at}) && !misses(ctx, c, {...o, ...at}) && canSee(world, c, targetOf(world, o));
  }) ? [] : near;
}
// The cells of those: a way from middle to middle, corners cut or not, stays clear of them.
// One it has turned aside from it still knows of a little further off, or it would step
// out of sight of it, head straight for it again and pace to and fro there.
function shunned(ctx:Context, c:Actor, u:Mind) {
  const here = spot(c), near = snaresFor(ctx, c, TRAP_SEEN).filter(s=>{
    const x = s.x-here.x, z = s.z-here.z;
    return s.plain || Math.hypot(x, z) - s.reach <= TRAP_SEEN || x*u.fx + z*u.fz <= 0;
  });
  return near.length ? (x:number, z:number) => near.some(s=>Math.hypot(s.x-x, s.z-z) < s.reach + BESIDE) : undefined;
}

// Where a camp's NPC may head: open ground outside towers with room for it
// beside everybody there, that nobody else of a camp is walking to.
function freeCells(ctx:Context, roomId:string, scene:Scene, self = '') {
  const others = charactersIn(ctx, roomId).filter(c=>c.key !== self && c.health), bodies = new Crowd<Other>();
  for (const c of others) bodies.put(other(scene.columns, c.key, c, c.body, c.tall));
  const taken = new Set(others.map(c=>c.x+','+c.z));
  for (const u of ctx.db.campUnit.iter())
    if (u.roomId===roomId && npcKey(u.key) !== self && ctx.db.npc.key.find(u.key)?.health) taken.add(u.wx+','+u.wz);
  const clear = (x:number, z:number) => open(scene.columns, {x, z, y:0}, bodies.near(x, z));
  return Object.assign((x:number, z:number) => !taken.has(x+','+z) && !scene.solid(x, z) && !scene.columns(x, z) && !scene.slopes?.(x, z)?.steep && clear(x, z), {clear});
}

// Send out each wave that is due, up to the camp's cap of living members. A
// camp whose ground isn't loaded waits until it is; waves never add up. One with
// no room round its muster cell stays home, and the next wave makes up for it.
function sendWaves(ctx:Context, roomId:string, scene:Scene) {
  const now = ctx.timestamp.microsSinceUnixEpoch;
  for (const {camp:def, structure, muster} of campSites(seedOf(ctx, roomId))) {
    const key = roomId+'/'+def.name;
    const row = ctx.db.camp.key.find(key) ??
      ctx.db.camp.insert({key, roomId, name:def.name, nextAt:now + micros(def.first ?? def.every), sent:0});
    if (now < row.nextAt || !muster.every(m=>ctx.db.chunk.key.find(chunkAt(roomId, m)))) continue;
    const living = [...ctx.db.campUnit.iter()].filter(u=>u.roomId===roomId && u.camp===def.name && ctx.db.npc.key.find(u.key)?.health).length;
    let {sent} = row;
    for (const [i, unit] of nextWave(def, living).entries()) {
      const at = openNear(muster[i % muster.length], freeCells(ctx, roomId, scene));
      if (at) sendOut(ctx, roomId, scene, {def, unit, structure}, 'camp:'+def.name+'#'+(++sent), at);
    }
    ctx.db.camp.key.update({...row, nextAt:now + micros(def.every), sent});
  }
}

// One new member of a camp: an NPC with a body, its camp for a faction, and a
// mind to go after its foes.
function sendOut(ctx:Context, roomId:string, scene:Scene, {def, unit, structure}:{def:(typeof camps)[number], unit:WaveUnit, structure:number}, spawn:string, at:Cell) {
  const key = roomId+'/'+spawn;
  ctx.db.npc.insert({key, roomId, spawn, chunk:chunkAt(roomId, at), creature:unit.creature, stance:'neutral',
    structure, x:at.x, z:at.z, health:unit.health ?? 1, revision:1});
  ctx.db.npcBody.insert({key, roomId, x:at.x, z:at.z, y:0, vy:0, crouch:false, grip:0, readyAt:0n, downUntil:0n,
    equipment:unit.equipment, side:''});
  if (unit.gear) issue(ctx, key, roomId, unit.gear[Math.min(unit.gear.length - 1, Math.floor(ctx.random()*unit.gear.length))]);
  scene.crowd.put({key:npcKey(key), ...at});
  ctx.db.allegiance.insert({key:npcKey(key), roomId, faction:def.name});
  ctx.db.campUnit.insert({key, roomId, camp:def.name, kind:def.wave.indexOf(unit), foe:'', fx:0, fz:1, wx:at.x, wz:at.z, thinkAt:0n, loot:0n, lootAt:0n});
}

// What a camp's NPC wants to do now: go after its nearest foe, whoever of the
// room's characters that is; in reach, attack; else walk on the way there. It
// stands while it winds up, recovers or reels from a hit, and when there is
// nobody to fight. A scavenger with no foe near goes for better gear on the
// ground first (prizesFor), as long as there is a way to it. Only this
// decides; none of it moves or hurts anyone, or picks anything up.
function think(ctx:Context, c:Actor, u:Mind, scene:Scene):Intent[] {
  const unit = unitOf(u);
  if (!unit || !c.body || stunned(ctx, c.key) || pendingAttack(ctx, c.key)) return [];
  const now = ctx.timestamp.microsSinceUnixEpoch, here = spot(c), {world} = scene;
  const mind = (change:Partial<Mind>) => {
    const next = {...u, ...change};
    if ((Object.keys(next) as (keyof Mind)[]).some(k=>next[k] !== u[k])) ctx.db.campUnit.key.update(next);
  };
  const feud = feudIn(ctx, c.roomId), sight = sightIn(ctx, c.roomId, feud);
  const all = charactersIn(ctx, c.roomId), own = isCalled(c.key);   // one of a camp's, or somebody called (called.ts)
  const mad = catalog.size > 0 && use.raves(ctx, c.key), first = catalog.size ? use.first(ctx, c.key) : undefined;
  const foes = (own ? summoned.foes(ctx, c, all, feud, mad) : all.filter(o=>o.health && (mad ? mayRave(c, o) : relation(c, o, feud) === 'foe')))
    .filter(o=>!sight.hidden(c, {...o, ...spot(o)}) && !misses(ctx, c, {...o, ...spot(o)})).map(o=>targetOf(world, o));
  // Whoever taunted it before anybody nearer, but only while it sees them.
  const distance = (o:Target) => o.key === first ? -1 : (o.x-here.x)**2 + (o.z-here.z)**2;
  const foe = foes.sort((a,b)=>distance(a)-distance(b) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)).find(o=>canSee(world,c,o));
  const facing = (foe && toward(here, foe)) ?? {x:u.fx, z:u.fz};
  // What it was sent out with to use, before what it fights with.
  const wish = catalog.size ? use.wish(ctx, c, foe, world) : undefined;
  if (wish) { mind({foe:foe?.key ?? '', fx:facing.x, fz:facing.z, loot:0n}); return [wish]; }
  const attack = foe && attackOn(ctx, c, foe, facing, world);
  if (foe && (attack || now < c.readyAt)) {
    mind({foe:foe.key, fx:facing.x, fz:facing.z, loot:0n});
    return attack && now >= c.readyAt + micros(unit.rest ?? 0) ? [attack] : [];
  }
  if (unit.stays) { mind({foe:foe?.key ?? '', ...(foe ? {fx:facing.x, fz:facing.z} : {})}); return []; }
  // Gear comes after staying alive: not with a foe near, nor with one who
  // could hit it from where they are.
  const looks = !!unit.scavenge && (u.loot !== 0n || now >= u.lootAt);
  let prizes = looks && !(foe && Math.hypot(foe.x-here.x, foe.z-here.z) <= WARY) ? prizesFor(ctx, c, [{...here, within:unit.scavenge!}], scene, going(ctx, u), u.loot) : [];
  if (foe && prizes.length) {
    const them = characterOf(ctx, foe.key), me = targetOf(world, c);
    if (them && attackOn(ctx, them, me, toward(spot(them), me) ?? facing, world)) prizes = [];
  }
  let loot = 0n, lootAt = looks && !prizes.length ? now + LOOK : u.lootAt;
  // Finish the already chosen step towards someone seen on the previous
  // turn, at most until its existing timeout; never use an unseen position.
  const continuing = !foe && !prizes.length && !!u.foe && foes.some(o=>o.key===u.foe) && now < u.thinkAt &&
    Math.hypot(u.wx-here.x, u.wz-here.z) >= .02;
  // Something it heard, once there is nobody to fight: it goes there, has a look, and that was that.
  if (foe && catalog.size) drawn.heeded(ctx, c.key);
  let heard = !catalog.size || foe || prizes.length || continuing ? undefined : own ? summoned.follows(ctx, c) : drawn.heard(ctx, c.key);
  if (heard && !own && Math.hypot(heard.x-here.x, heard.z-here.z) <= HEARD_AT) { drawn.heeded(ctx, c.key); heard = undefined; }
  if (!foe && !prizes.length && !continuing && !heard) { mind({foe:'', loot, lootAt}); return []; }
  const grab = (p:Prize):Intent[] => {
    mind({foe:'', loot:0n});
    return [{act:'take', item:p.it.id, to:p.to}];
  };
  // On its way: from cell centre to cell centre, looking for the way again at
  // each. Knocked off it, or not getting there, it starts again from the
  // centre of the cell it is in. Somebody on the place it was going to, or on
  // that centre: it looks for another way from where it is.
  const free = freeCells(ctx, c.roomId, scene, c.key);
  let to = {x:u.wx, z:u.wz}, {thinkAt} = u;
  if (Math.abs(to.x-c.x) + Math.abs(to.z-c.z) > 1 || now >= thinkAt) to = {x:c.x, z:c.z};
  if (Math.hypot(to.x-here.x, to.z-here.z) < 0.02 || !free.clear(to.x, to.z)) {
    let next:Cell | undefined;
    // The best it can get to, however many better ones it can't: one search of
    // the ground around it, bounded by scavenge, does for all of them. Nothing
    // is remembered, so when a way opens its next look finds it.
    const shun = shunned(ctx, c, u), far = 2*Math.ceil(unit.scavenge!);
    const reaching = !prizes.length ? [] : [...shun ? [reachOf(c, (x, z)=>free(x, z) && !shun(x, z), far)] : [], reachOf(c, free, far)];
    for (const p of prizes) {
      if (reaches(scene, c, p.it)) return grab(p);
      for (const reach of reaching) next ??= wayTo(reach, graspFrom(scene, c, p.it, reach));
      if (next) { loot = p.it.id; break; }
    }
    if (prizes.length && !loot) lootAt = now + LOOK;   // nothing it can get to
    const goal = foe ? {x:cellOf(foe.x), z:cellOf(foe.z)} : heard;
    next ??= goal && (shun ? stepRound(c, goal, free, shun) : stepToward(c, goal, free));
    if (!next) { mind({foe:foe?.key ?? '', fx:facing.x, fz:facing.z, wx:to.x, wz:to.z, loot, lootAt}); return []; }
    to = next;
  } else {
    // Between two cells it keeps to what it went for, if that is still there.
    const p = prizes.find(p=>p.it.id === u.loot);
    if (p && reaches(scene, c, p.it)) return grab(p);
    if (p) loot = u.loot;
  }
  if (to.x !== u.wx || to.z !== u.wz || now >= thinkAt) thinkAt = now + ARRIVE;
  const way = toward(here, to)!, left = Math.hypot(to.x-here.x, to.z-here.z) / STEP;
  mind({foe:loot ? '' : foe?.key ?? (continuing ? u.foe : ''), fx:way.x, fz:way.z, wx:to.x, wz:to.z, thinkAt, loot, lootAt});
  const brisk = !c.mount && waysOf(ctx, c.key).quick ? BRISK_PACE : 1, speed = (unit.pace ?? 1) * brisk, walk:Intent[] = [];
  for (let i=0; i<WALK_TICKS && left - i*speed > 1e-6; i++) {
    const share = Math.min(speed, left - i*speed) / brisk * INPUT_SCALE;
    walk.push({act:'walk', mx:Math.round(way.x*share), mz:Math.round(way.z*share)});
  }
  return walk;
}
// How long it gives itself to reach the next cell, how long before it looks for
// gear again after finding none, and how near a foe keeps its mind off gear.
const ARRIVE = 3_000_000n, LOOK = 500_000n, WARY = 8;
// How near to where it heard something it has seen all there is.
const HEARD_AT = 2;

// Where an item would leave a character of the server's better off, and by how
// much; undefined for one it has no use for: worth no more than all it pushes
// out (items.ts upgrade), or a weapon that fights another way than its own.
function betterWith(ctx:Context, c:Actor) {
  const held = carried(ctx, carrierOf(c)), shoots = handOf(ctx, c).shoots;
  return (def:string) => {
    const better = upgrade(defs, held, def, npcStance.activeKit, armour, backpack);
    if (better?.to === kitSlot(npcStance.activeKit, 'mainHand')) {
      const {equipment} = wielding(def);
      const way = equipment && wayOf(equipment);
      if (!way || (shoots ? wayOf(shoots) !== way : way === 'mends')) return;
    }
    return better;
  };
}

// Gear on the ground that would leave it better off, the best first: within
// what it notices, on open ground (it never walks into a tower; indoors: a
// town's people know their way about towns), worth more
// than all it pushes out (items.ts upgrade), and a weapon only if it fights
// the way it does now: an archer keeps to bows, a fighter to blades. Not what
// others of its side are already going for (theirs); what it is going for
// itself (mine) comes first of its equals.
type Prize = {it:OnGround & {id:bigint}, to:string, gain:number, far:number};
const going = (ctx:Context, u:Mind) => new Set([...ctx.db.campUnit.iter()].filter(o=>o.roomId===u.roomId && o.camp===u.camp && o.key!==u.key &&
  ctx.db.npc.key.find(o.key)?.health).map(o=>o.loot));
function prizesFor(ctx:Context, c:Actor, round:{x:number, z:number, within:number}[], scene:Scene, theirs:Set<bigint>, mine:bigint, indoors = false):Prize[] {
  const here = spot(c), out:Prize[] = [];
  const near = [...ctx.db.item.iter()].filter(i=>i.owner==='' && i.roomId===c.roomId && defs[i.def]?.worth &&
    round.some(r=>Math.hypot(i.x-r.x, i.z-r.z) <= r.within));
  if (!near.length) return out;
  const better = betterWith(ctx, c);
  for (const it of near) {
    const x = cellOf(it.x), z = cellOf(it.z);
    if (theirs.has(it.id) || (scene.columns(x, z) && !(indoors && scene.over?.open(x, z)))) continue;
    const gain = better(it.def);
    if (gain) out.push({it, ...gain, far:Math.hypot(it.x-here.x, it.z-here.z)});
  }
  const other = (p:Prize) => p.it.id === mine ? 0 : 1;
  return out.sort((a,b)=>b.gain-a.gain || other(a)-other(b) || a.far-b.far || (a.it.id < b.it.id ? -1 : 1));
}

// The cells it can walk to that an item can be taken from, standing in the middle.
function graspFrom(scene:Scene, c:Actor, it:OnGround, reach:Reach):Cell[] {
  const at = {x:cellOf(it.x), z:cellOf(it.z)}, out:Cell[] = [], r = Math.ceil(reachCells);
  for (let x = at.x-r; x <= at.x+r; x++) for (let z = at.z-r; z <= at.z+r; z++)
    if (reach.has(x + ',' + z) && Math.hypot(it.x-x, it.z-z) <= reachCells - 0.1 && !scene.columns(x, z) &&
        reaches(scene, {...c, x, z, body:{x, z, y:0, vy:0, crouch:false, grip:0}}, it)) out.push({x, z});
  return out;
}

const toward = (a:{x:number, z:number}, b:{x:number, z:number}) => {
  const d = Math.hypot(b.x-a.x, b.z-a.z);
  return d > 1e-6 ? {x:(b.x-a.x)/d, z:(b.z-a.z)/d} : undefined;
};
const AIM = 1_000_000;

// The aim with which a shot from where it stands would reach somebody who stays put.
function aimAt(c:Actor, foe:Target, shot:{speed:number, range:number, gravity:number}, world:ReturnType<typeof arrowWorld>) {
  if (!c.body) return;
  const here = spot(c), dx = foe.x-here.x, dz = foe.z-here.z;
  const dy = foe.y + foe.height*CHEST - world.eye(c.body, upTo(c)), t = Math.hypot(dx, dy, dz) / shot.speed;
  const up = dy + shot.gravity*t*t/2, len = Math.hypot(dx, up, dz);
  if (len < 1e-6) return;
  const [ax, ay, az] = [dx, up, dz].map(v=>Math.round(v/len*AIM)), aim = aimOf(ax, ay, az)!, end = flightTime(shot);
  const leg = fly(muzzle(c.body, aim, world, upTo(c)), {x:aim.x*shot.speed, y:aim.y*shot.speed, z:aim.z*shot.speed}, shot.gravity,
    0, end, end, world.solid, [foe], new Set(), 1);
  return leg.hits.length ? {ax, ay, az} : undefined;
}

// The attack that would reach a foe who stays put, from where it stands, with
// what is in its hands; undefined when none would. A shot goes from its eye at
// the foe's chest, raised for the drop on the way there, if that flight, flown
// ahead of time as the shot itself will be (arrow.ts fly), reaches them. A
// swing needs them within its reach, on its floor, with nothing solid between
// and nothing beside the way that would stop it short of them.
function attackOn(ctx:Context, c:Actor, foe:Target, facing:{x:number, z:number},
    world:ReturnType<typeof arrowWorld>):Intent | undefined {
  const here = spot(c), dx = foe.x-here.x, dz = foe.z-here.z, hand = handOf(ctx, c), shot = shotFrom(c, hand);
  if (shot && c.body) { const aim = aimAt(c, foe, shot, world); return aim && {act:'shoot', ...aim}; }
  const distance = Math.hypot(dx, dz), feet = feetOf(world, c), way = toward(here, foe);
  if (distance > longest || Math.abs(foe.y-feet) >= BODY) return;
  const next = attackHand(ctx, c), reach = strikeReach(next.weapon ?? '');
  if (!next.weapon || distance > reach) return;
  const clear = clearFrom(world, here, feet + (c.body ? heightOf(c.body) : BODY)*CHEST);
  if (way && clear(way.x, way.z, distance) < distance) return;
  // Nor to either side: the first wall or post across its arc stops it (releaseCrescent).
  const {arc} = cutOf(ctx, c, next), {range} = crescentRange(facing, arc, reach, clear, sweepRules.step);
  if (range < reach && !crescentLeg(here, facing, arc, range, -1, range, [foe], clear, new Set(), 1).length) return;
  const ax = Math.round(facing.x*AIM), az = Math.round(facing.z*AIM);
  return distance <= bashMoves.kick.reach && kicks(ctx, c, foe.key) ? {act:'bash', ax, az} : {act:'swing', ax, az, press:true};
}

// Sender-scoped: where each NPC in my room that walks really stands, between
// cell centres and, y, above the ground, as motion_in_my_room has the players,
// and by its character's key (creature:ROOM) the room's creature, once it has a body;
// its faction, whom it is after ('npc:KEY', 'player:HEX' or '') and the way it
// faces, by npc row key.
const npcMotionRow = () => ({key:t.string().primaryKey(), roomId:t.string(), x:t.f64(), z:t.f64(), y:t.f64(),
  faction:t.string(), foe:t.string(), fx:t.f64(), fz:t.f64()});
export const npcMotionInMyRoom = db.view({name:'npc_motion_in_my_room', public:true},
  t.array(t.row('NpcMotion', npcMotionRow())), ctx => {
    const self = ctx.db.player.identity.find(ctx.sender);
    if (!self) return [];
    const npcs = [...ctx.db.npcBody.iter()].filter(b=>b.roomId===self.roomId).filter(sees(ctx, self)).map(({key, roomId, x, z, y})=>{
      const u = ctx.db.campUnit.key.find(key) ?? (towns && ctx.db.folk.key.find(key));
      return {key, roomId, x, z, y, faction:ctx.db.allegiance.key.find('npc:'+key)?.faction ?? '',
        foe:u?.foe ?? '', fx:u?.fx ?? 0, fz:u?.fz ?? 1};
    });
    const e = ctx.db.entity.roomId.find(self.roomId);
    const b = e && keptBody(ctx, e);
    if (!b) return npcs;
    const key = creatureKey(self.roomId), {x, z, y} = b;
    return [...npcs, {key, roomId:self.roomId, x, z, y, faction:ctx.db.allegiance.key.find(key)?.faction ?? '', foe:'', fx:0, fz:1}];
  });
// How they move besides, as motion_in_my_room has the players: the speed up or
// down, whether crouched and what the hands do. Only those doing any of it have
// a row. A view of its own, because a published view can't gain a column.
const npcMovesRow = () => ({key:t.string().primaryKey(), vy:t.f64(), crouch:t.bool(), grip:t.u8()});
export const npcMovesInMyRoom = db.view({name:'npc_moves_in_my_room', public:true},
  t.array(t.row('NpcMoves', npcMovesRow())), ctx => {
    const self = ctx.db.player.identity.find(ctx.sender);
    if (!self) return [];
    const npcs = [...ctx.db.npcBody.iter()].filter(b=>b.roomId===self.roomId && (b.vy !== 0 || b.crouch || b.grip !== 0)).filter(sees(ctx, self))
      .map(({key, vy, crouch, grip})=>({key, vy, crouch, grip}));
    const e = ctx.db.entity.roomId.find(self.roomId), b = e && keptBody(ctx, e);
    return b && (b.vy !== 0 || b.crouch || b.grip) ? [...npcs, {key:creatureKey(self.roomId), vy:b.vy, crouch:b.crouch, grip:b.grip ?? 0}] : npcs;
  });

// The NPC's actual selected kit, including before they touch a wall. A new
// optional view keeps every published NPC motion view unchanged.
export const npcKitsInMyRoom = db.view({name:'npc_kits_in_my_room', public:true},
  t.array(t.row('NpcKit', {key:t.string().primaryKey(), activeKit:t.u8(), disarmed:t.bool()})), ctx => {
    const self = ctx.db.player.identity.find(ctx.sender);
    if (!self) return [];
    return [...ctx.db.npcBody.iter()].filter(b=>b.roomId===self.roomId).filter(sees(ctx,self)).flatMap(({key})=>{
      const activeKit=npcActiveKit(ctx,key), disarmed=unarmed(ctx,npcKey(key));
      return activeKit || disarmed ? [{key,activeKit,disarmed}] : [];
    });
  });

// Distant land (horizon.ts). Each player's view follows them loosely; its tiles
// are samples of the room's terrain, made a couple per tick, nearest first, and
// shared by everyone in the room whose view holds them.
const FAR_TICK = 50_000n, FAR_PER_TICK = 2;
const shownTiles = (v:{x:number, z:number, cells:number}) => farTiles(v.x, v.z, v.cells && v.cells + farReach);
const nextTiles = (v:{nextX:number, nextZ:number, nextCells:number}) => farTiles(v.nextX, v.nextZ, v.nextCells && v.nextCells + farReach);

function syncVistas(ctx:Context, roomId:string, seed:number) {
  const view = viewFor(seed);
  if (!view.max && !Number(ctx.db.vista.count())) return;
  const here = [...ctx.db.explorer.iter()].filter(e=>e.roomId===roomId);
  for (const v of [...ctx.db.vista.iter()])
    if (v.roomId===roomId && !here.some(e=>e.identity.isEqual(v.identity))) ctx.db.vista.identity.delete(v.identity);
  for (const e of here) {
    const old = ctx.db.vista.identity.find(e.identity);
    const same = old && old.roomId===roomId && old.seed===BigInt(seed) ? old : undefined;
    const asked = old?.asked ?? -1;
    const nextCells = viewCells(asked < 0 ? view.default : asked, view.max);
    const nextX = centreOf(e.x, same?.nextX), nextZ = centreOf(e.z, same?.nextZ);
    if (same && same.nextX===nextX && same.nextZ===nextZ && same.nextCells===nextCells) continue;
    // Nothing on screen yet, or another world: show the new view as it is made.
    const shown = same?.cells ? {x:same.x, z:same.z, cells:same.cells} : {x:nextX, z:nextZ, cells:nextCells};
    const row = {identity:e.identity, roomId, seed:BigInt(seed), asked, ...shown, nextX, nextZ, nextCells};
    if (old) ctx.db.vista.identity.update(row); else ctx.db.vista.insert(row);
  }
  settleVistas(ctx, roomId, seed);
}

// Between chunk crossings: a player who has walked off the middle of their view.
function followView(ctx:Context, roomId:string, identity:Player['identity'], at:Cell) {
  const v = Number(ctx.db.vista.count()) ? ctx.db.vista.identity.find(identity) : undefined;
  if (v && (centreOf(at.x, v.nextX)!==v.nextX || centreOf(at.z, v.nextZ)!==v.nextZ)) syncVistas(ctx, roomId, Number(v.seed));
}

// Turn each player to their next view once all of it is there, drop the tiles
// nobody sees any more, and run the clock only while some are missing.
function settleVistas(ctx:Context, roomId:string, seed:number) {
  const keep = new Set<string>();
  let missing = false, watched = false;
  for (const v of [...ctx.db.vista.iter()]) {
    if (v.roomId!==roomId) continue;
    watched = true;
    const next = nextTiles(v).map(tile=>farKey(roomId, seed, tile, farLook));
    const ready = next.every(key=>ctx.db.farLand.key.find(key));
    if (!ready) missing = true;
    else if (v.x!==v.nextX || v.z!==v.nextZ || v.cells!==v.nextCells)
      ctx.db.vista.identity.update({...v, x:v.nextX, z:v.nextZ, cells:v.nextCells});
    for (const key of next) keep.add(key);
    if (!ready) for (const tile of shownTiles(v)) keep.add(farKey(roomId, seed, tile, farLook));
  }
  for (const row of [...ctx.db.farLand.iter()]) if (row.roomId===roomId && !keep.has(row.key)) ctx.db.farLand.key.delete(row.key);
  if (!watched && ctx.db.farNext.roomId.find(roomId)) ctx.db.farNext.roomId.delete(roomId);
  const running = ctx.db.farClock.roomId.find(roomId);
  if (running && !missing) ctx.db.farClock.roomId.delete(roomId);
  if (!running && missing) ctx.db.farClock.insert({roomId, scheduledId:0n, scheduledAt:ScheduleAt.interval(FAR_TICK)});
}

export const farTurn = db.reducer({onSchedule:farClock}, {clock:farClock.rowType}, (ctx,{clock}) => {
  if (ctx.connectionId !== null || !ctx.sender.isEqual(ctx.databaseIdentity))
    throw new SenderError('server timer only');
  const {roomId} = clock;
  if (ctx.db.farClock.roomId.find(roomId)?.scheduledId !== clock.scheduledId) return;
  const seed = seedOf(ctx, roomId);
  // Players take turns, across ticks too: however many wait, and however long
  // one view stays unfinished, each gets every nth tile.
  const wanting = new Map([...ctx.db.vista.iter()].filter(v=>v.roomId===roomId).map(v=>[v.identity.toHexString(),
    nextTiles(v).map(tile=>({key:farKey(roomId, seed, tile, farLook), tile})).filter(({key})=>!ctx.db.farLand.key.find(key))]));
  const before = ctx.db.farNext.roomId.find(roomId);
  const {made, after} = takeTurns(wanting, before?.after ?? '', FAR_PER_TICK);
  for (const {key, tile} of made) ctx.db.farLand.insert({key, roomId, payload:farTile(seed, tile)});
  if (!before) ctx.db.farNext.insert({roomId, after});
  else if (before.after !== after) ctx.db.farNext.roomId.update({roomId, after});
  settleVistas(ctx, roomId, seed);
});

// Keep the distant picture of a room's towns up with what stands in them: a few
// works a tick, the longest out of date first, and one that is being built or
// knocked down only every so often. It reads the towns' rows and changes none.
const WORKS_PER_TICK = 2, WORK_EVERY = 5_000_000n;
function drawWorks(ctx:Context, roomId:string) {
  const works = new Map([...ctx.db.townWork.iter()].filter(w=>w.roomId===roomId && w.total).map(w=>[w.key, w]));
  for (const row of [...ctx.db.farWork.iter()]) if (row.roomId===roomId && !works.has(row.key)) ctx.db.farWork.key.delete(row.key);
  if (!works.size || ![...ctx.db.vista.iter()].some(v=>v.roomId===roomId && v.nextCells)) return;
  const seed = seedOf(ctx, roomId), now = ctx.timestamp.microsSinceUnixEpoch, look = farLook+':'+seed;
  const stale = [...works.values()].map(work=>({work, row:ctx.db.farWork.key.find(work.key)}))
    .filter(({work, row})=>row?.look !== look || row.stamp !== work.stamp && now-row.at >= WORK_EVERY)
    .sort((a, b)=>{ const d = (a.row?.at ?? 0n)-(b.row?.at ?? 0n); return d<0n ? -1 : d>0n ? 1 : a.work.key<b.work.key ? -1 : 1; });
  for (const {work, row} of stale.slice(0, WORKS_PER_TICK)) {
    const plan = ctx.db.townPlan.key.find(work.key), site = ctx.db.townSite.key.find(work.key);
    const home = townsOf(seed).find(here=>roomId+'/'+here.name === work.town);
    if (!plan || !site || !home) continue;
    const state = new Map<number, string>();
    const all = unpackBlocks(plan.blocks), base = work.index < OUT ? home.site.base : all.reduce((low, b)=>Math.min(low, b.y), Infinity);
    const stands = all.filter((_, i)=>{
      const section = Math.floor(i/SECTION);
      if (!state.has(section)) state.set(section, ctx.db.townBlocks.key.find(work.key+'/'+section)?.state ?? '');
      return (state.get(section)![i%SECTION] ?? '0') !== '0';
    });
    const next = {key:work.key, roomId, x:Math.round((site.minX+site.maxX)/2), z:Math.round((site.minZ+site.maxZ)/2),
      near:workBoxes(seed, base, stands, 1), far:workBoxes(seed, base, stands, 2), stamp:work.stamp, look, at:now};
    if (row) ctx.db.farWork.key.update(next); else ctx.db.farWork.insert(next);
  }
}

/** How far to draw distant land, in cells: 0 off, else rounded to whole tiles
 * and held to the pack's most. It changes nothing but this player's drawing. */
export const setViewDistance = db.reducer({cells:t.i32()}, (ctx,{cells}) => {
  const p = ctx.db.explorer.identity.find(ctx.sender);
  if (!p || !ctx.connectionId || !p.connection.isEqual(ctx.connectionId) || !Number.isInteger(cells) || cells < 0)
    throw new SenderError('Invalid view distance');
  const v = ctx.db.vista.identity.find(ctx.sender);
  if (!v || v.asked === cells) return;
  ctx.db.vista.identity.update({...v, asked:cells});
  syncVistas(ctx, p.roomId, Number(v.seed));
});

export const distantLand = db.view({name:'distant_land', public:true},
  t.array(t.row('DistantTile', {key:t.string(), payload:t.string()})), ctx => {
    const v = ctx.db.vista.identity.find(ctx.sender);
    if (!v) return [];
    return shownTiles(v).flatMap(tile=>{
      const row = ctx.db.farLand.key.find(farKey(v.roomId, Number(v.seed), tile, farLook));
      return row ? [{key:row.key, payload:row.payload}] : [];
    });
  });

/** What stands of the towns inside a player's view: one row a work, its blocks
 * as plain boxes, fewer of them for a town further off. A client leaves out the
 * works it has block by block (works_near). */
const WORK_NEAR = 192;
export const distantWorks = db.view({name:'distant_works', public:true},
  t.array(t.row('DistantWork', {key:t.string(), payload:t.string()})), ctx => {
    const v = towns && ctx.db.vista.identity.find(ctx.sender);
    if (!v || !v.cells) return [];
    return [...ctx.db.farWork.iter()].flatMap(w=>{
      const away = Math.hypot(w.x-v.x, w.z-v.z), payload = away<WORK_NEAR ? w.near : w.far;
      return w.roomId===v.roomId && away<v.cells && payload ? [{key:w.key, payload}] : [];
    });
  });

/** The view on screen (cells, 0 for none), the most this world allows, and how
 * many tiles it takes, so a client knows when all of it has arrived. */
export const viewDistance = db.view({name:'view_distance', public:true},
  t.array(t.row('PlayerView', {seed:t.i64(), cells:t.i32(), most:t.i32(), tiles:t.i32()})), ctx => {
    const v = ctx.db.vista.identity.find(ctx.sender);
    return v ? [{seed:BigInt(numberOf(Number(v.seed))), cells:v.cells, most:viewFor(Number(v.seed)).max, tiles:shownTiles(v).length}] : [];
  });

// ---- What a player sees of the towns (townsfolk.ts) ----
//
// Four views, for a client that knows them; one that doesn't still walks where
// the server says. Blueprints and what stands of them come apart: a blueprint
// is sent once, and a block placed or knocked out changes one short row.

type Seeing = ViewCtx<typeof db.schemaType>;
type Near = {roomId:string, minX:number, minZ:number, maxX:number, maxZ:number};
function nearOf(ctx:Seeing):Near|undefined {
  const p = towns && ctx.db.explorer.identity.find(ctx.sender);
  if (!p) return undefined;
  const cx = Math.floor(p.x/size), cz = Math.floor(p.z/size);
  return {roomId:p.roomId, minX:(cx-1)*size, minZ:(cz-1)*size, maxX:(cx+2)*size-1, maxZ:(cz+2)*size-1};
}
const worksNear = (ctx:Seeing) => {
  const n = nearOf(ctx);
  return n ? [...ctx.db.townSite.iter()].filter(s => s.roomId===n.roomId &&
    s.minX<=n.maxX && s.maxX>=n.minX && s.minZ<=n.maxZ && s.maxZ>=n.minZ) : [];
};

// Whether the game raises any now or not: whoever walks into one sees it (conjured.ts stands).
const conjuredNear = (ctx:Seeing) => {
  const n = nearOf(ctx);
  return n ? [...ctx.db.conjured.iter()].filter(s => s.roomId===n.roomId && s.minX<=n.maxX && s.maxX>=n.minX && s.minZ<=n.maxZ && s.maxZ>=n.minZ && stands(s)) : [];
};

/** The blueprints of every work over a player's chunks, conjured ones (conjured.ts) among them. */
export const worksInMyWindow = db.view({name:'works_in_my_window', public:true},
  t.array(t.row('VisibleWork', {key:t.string(), town:t.string(), name:t.string(), index:t.u32(), blocks:t.string(), full:t.string()})), ctx =>
    [...worksNear(ctx).flatMap(({key, town, name, index}) => {
      const plan = ctx.db.townPlan.key.find(key);
      return plan ? [{key, town:town.slice(town.lastIndexOf('/')+1), name, index, blocks:plan.blocks, full:plan.full}] : [];
    }), ...conjuredNear(ctx).map(workOf)]);

/** What stands of them, a section of blocks to a row; none for a section with nothing yet. */
export const masonryInMyWindow = db.view({name:'masonry_in_my_window', public:true},
  t.array(t.row('VisibleMasonry', {key:t.string(), work:t.string(), section:t.u32(), state:t.string()})), ctx =>
    [...worksNear(ctx).flatMap(s => {
      const out:{key:string, work:string, section:number, state:string}[] = [];
      for (let i = 0; i < s.sections; i++) {
        const b = ctx.db.townBlocks.key.find(s.key+'/'+i);
        if (b) out.push({key:b.key, work:b.work, section:b.section, state:b.state});
      }
      return out;
    }), ...conjuredNear(ctx).flatMap(masonryOf)]);

/** Stumps of felled trees over a player's chunks: a block (object) on ground at a height. */
export const stumpsInMyWindow = db.view({name:'stumps_in_my_window', public:true},
  t.array(t.row('VisibleStump', {key:t.string(), object:t.i32(), x:t.i32(), z:t.i32(), base:t.f64()})), ctx => {
    const n = nearOf(ctx);
    return n ? [...ctx.db.felling.iter()].filter(f => f.roomId===n.roomId && !f.left &&
      f.x>=n.minX && f.x<=n.maxX && f.z>=n.minZ && f.z<=n.maxZ)
      .map(({key, x, z, base}) => ({key, object:towns!.wood.stump, x, z, base})) : [];
  });

/** How each town of a player's room is doing, wherever they are: what it has,
 * who lives there, what it is building and what of it is missing or damaged. */
export const townsInMyRoom = db.view({name:'towns_in_my_room', public:true},
  t.array(t.row('VisibleTown', {key:t.string(), name:t.string(), label:t.string(), x:t.i32(), z:t.i32(),
    gold:t.u32(), wood:t.u32(), warGold:t.u32().name('war_gold'), warWood:t.u32().name('war_wood'),
    workers:t.u32(), soldiers:t.u32(), away:t.u32(), raids:t.u32(), built:t.u32(), works:t.u32(),
    building:t.string(), missing:t.u32(), hurt:t.u32()})), ctx => {
    const n = nearOf(ctx);
    return n ? people.standings(ctx, n.roomId) : [];
  });

/** What each town of a player's room has in stock besides gold and wood: a row for
 * each resource, amount to build and trade with and war put by for those in arms. */
export const storesInMyRoom = db.view({name:'stores_in_my_room', public:true},
  t.array(t.row('VisibleStore', {key:t.string(), town:t.string(), resource:t.string(), amount:t.u32(), war:t.u32()})), ctx => {
    const n = nearOf(ctx);
    return n ? people.stores(ctx, n.roomId) : [];
  });

/** Whose likeness an NPC in a player's room is (likeness.ts), so that a person's is drawn as that person. */
export const likenessesInMyRoom = db.view({name:'likenesses_in_my_room', public:true},
  t.array(t.row('LikenessInRoom', {key:t.string().primaryKey(), of:t.string()})), ctx => {
    const self = Number(ctx.db.likeness.count()) ? ctx.db.player.identity.find(ctx.sender) : undefined;
    if (!self) return [];
    const seen = sees(ctx, self);
    return [...ctx.db.likeness.iter()].filter(r => r.roomId === self.roomId).flatMap(({key, of}) => { const b = ctx.db.npcBody.key.find(key); return b && seen(b) ? [{key, of}] : []; });
  });

/** What each town of a player's room makes of them, where towns keep scores: 0
 * to begin with, and the town is after them below it. least and most are as far as it goes. */
export const myReputation = db.view({name:'my_reputation', public:true},
  t.array(t.row('TownReputation', {town:t.string(), score:t.i32(), least:t.i32(), most:t.i32()})), ctx => {
    const p = repute && ctx.db.explorer.identity.find(ctx.sender);
    return p ? towns!.towns.map(({name}) => ({town:name, score:scoreOf(ctx, p.roomId, name, playerKey(ctx.sender)), least:repute!.least, most:repute!.most})) : [];
  });
