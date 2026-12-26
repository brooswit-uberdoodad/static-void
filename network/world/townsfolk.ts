// The people of the towns (towns.ts), and everything they change: index.ts
// keeps the tables and lets characters act, this file decides. Nobody orders a
// town about. Once a second each looks at what it has and what it still wants:
// the next road, building or piece of wall, somebody to train, a raid. Its
// people see to the rest themselves:
//
//   workers   dig, fell, carry the load to the hall, place the open work's
//             blocks one at a time, and mend what has been knocked about
//   soldiers  keep inside the front gate, go after foes they see, and march on
//             a rival when enough of them have gathered; between two things to
//             do they take up better gear than their own that lies about, and
//             fetch what the town's smith has made for them. Where a building
//             has a lookout, the archers with the longest reach keep watch from
//             the top of it while the rest march; where the game asks for it
//             (towns.ts ring), others do from the walk on the town wall, until
//             a raid goes. Casters are soldiers whose
//             shot bursts (arrow.ts). Those the game gives a room to wait in
//             (towns.ts waits) go up to it while there is nothing to do. Those
//             whose shot breaks walls (rules.ts breaks) shell the rival's
//             buildings from a distance on a raid, and run after nobody.
//             Some call up a fighter of another kind when a foe is near
//             (towns.ts calls): it fights beside them until its time is up.
//             Some, and healers too, raise one where somebody fell
//   guards    and militia stay and hold the town (guards.ts): they fight like
//             soldiers but only in and near it, never go on a raid or a lookout,
//             and go where somebody of theirs sees a foe. Guards go the rounds
//             meanwhile, walk with the hurt who can't fight, and stand by what
//             has just been struck while the workers mend it
//   healers   go to whoever of their town is hurt and mend them with what they
//             hold, a shot like any other but for what it does. They fight
//             nobody. One stays at home for the workers, by the place they
//             learnt it; the rest go along with a raid
//
// What is put by for soldiers also pays for what the town learns (towns.ts
// studies): once, for good, and for everybody it is for, those there already too.
//
// Two rules hold it together. What a town builds is known from the start and
// stands only as far as somebody has placed it: a block takes a worker within
// reach, an action, and its price out of the town's stock, all in one call.
// And people of a town are characters like any other: they walk paths found by
// nav.ts with the input a player would give, and do everything through
// perform(). Nobody is moved, and nothing is built, any other way.
//
// Someone near a player is looked after ten times a second. The rest take a
// second's worth of walking at once, so a town far from everybody goes on at
// the same pace for a tenth of the work.
import {type Body, type Character, type Feud, type Intent, type Side, type Task, mayRave, relation, spot} from './character';
import {aimed, gets, shut, type Thing} from './aim';
import {EYE as AIMS, type Target, type Vec} from './arrow';
import {FINDS, reachCells} from './items';
import {answer, circuit, onward, type Call, type Holder} from './guards';
import {STOCKED, type Lying} from './errands';
import {keepers} from './keepers';
import {BY, CLOSE, THREAT, beside, inStep, lateBy, wardOf, type Ward} from './escorts';
import {ROLES, bedsNeeded, employs, escorts, fights, holds, inArms, marches, offeredAt, patrols, placesAt, smithed, nearest as closest, openings, posting, raises, shy, trades, unpaid, waitingFor, type Hiring, type Job, type Employer} from './jobs';
import {RESOURCES, covers, least, less, most as greatest, noPrice, parts, plus, stock, total, type Price, type Resource, type Stock} from './ledger';
import {kinds, roomIn, shareOut, sumOf, type Lot, type Purses} from './stores';
import {forItem, idle, lacksOf, nextWare, stuffShort, takes, withParts, type Lack} from './making';
import type {Out} from './trade';
import {furnished} from './mason';
import {outlooks, packBlocks, refit, unpackBlocks, workReach, Fabric, SECTION, highestWall, highestLob} from './masonry';
import {Support, resisted, type Piece} from './support';
import {CLEAR, type Other} from './bodies';
import {WARY, clearOf, dread, heeds, legLeft, nearest, offFrom, onLadder, refuge, skirt, through} from './manners';
import {conjuredIn, isConjured} from './conjured';
import {hung, there as holdAt} from './handholds';
import {FAR, fly, keysOf, settled, Trials, type Course, type Keys, type Leaper} from './leaps';
import {mix} from './terrain';
import {dropSpeed, findPath, flood, nearby, standAt, steer, type Ground, type Leg, type Node, type Search} from './nav';
import {landChunk, raisedAt, shapeOf, terrainPaintOf, size, spanOf, towns, townSince, townsOf, type TownHere} from './survey';
import {HALL, LOT, OUT, RING, aloft, baseOf, besideOf, centreOf, groundAt, hallAt, hallFor, hallOf, hallWork, isPlot, leftOfOrder, settle, landFor, laneTo, lookoutsOf, outpostAt, outpostOf, outpostsOf, pieceOf, plotsOf, raiseLot, roadAt, roadOn, rootAt, roundAll, roundOut, seekingLot, seekingOutpost, seekingRoom, seekingWall, structureAt, surveyed, underPlan, walledIn, withOutposts, type Chosen, type LotRow, type Outpost, type Root, type Under} from './country';
import {isStreet, rowsOf} from './streets';
import {ranged, type Post, type Want} from './outposts';
import {some, type Seeking} from './seeking';
import {ranked} from './repute';
import {along, atWar, blockOf, built, hasBeds, isHome, landOf, saddled, studied, wallWatch, weighty, type BuiltRide, type CalledUnit, type Raised, type Study, type TownUnit} from './towns';
import {BODY, INPUT_SCALE, RADIUS, SPRINT, STEP, TICK_MICROS, cellOf, clinging, footing as surface, hanging, headroom, heightOf, letGo, fitsAt, reseat, straight, topOf, type Span, type Walker} from './walk';
import {MOUNT_REACH} from './ridables';
import {floorOf, pieces, setFrom, shortOf, spareOf, type Count, type Loadout, type Offer, type Recipe, type Shelf, type Ware} from './goods';
import {asideFor, boundAt, countOf, fenceOf, giveBack, homeFor, keptAll, loadBy, made, onTheWay, piecesOf, send, setAside, shelfOf, shelve, stockOf, waitsAt} from './holdings';
import {advanced, attainable, may, spares, type Step} from './steps';
import {brave, heir} from './masters';
import {mayUse, vacant, type Residence} from './residence';
import {DEAL, type Stand} from './stalls';
import {isLikeness} from './likeness';
import {isCalled} from './called';
import type {Context, Actor, Gone, Scene, Sight} from './index';

/** What a view may ask of the town tables. */
type Reading = {[T in 'town' | 'townWork' | 'folk']: Pick<Context['db'][T], 'iter'>};
type Stocked = {townStock: {key: Pick<Context['db']['townStock']['key'], 'find'>}, workStock: Pick<Context['db']['workStock'], 'iter'>, townWork: {key: Pick<Context['db']['townWork']['key'], 'find'>}} & Owning;
/** And who has bought which of its homes. */
type Owning = {homeOwner: {key: Pick<Context['db']['homeOwner']['key'], 'find'>}};
type Row<T extends 'town' | 'townWork' | 'folk'> = NonNullable<ReturnType<Context['db'][T]['key']['find']>>;
type Town = Row<'town'>;
type Work = Row<'townWork'>;
type Folk = Row<'folk'>;
type Station = NonNullable<ReturnType<Context['db']['station']['key']['find']>>;

/** What index.ts lends: the shared character path and what it knows of a room. */
export interface Hooks {
  seedOf(ctx: Context, roomId: string): number;
  characterOf(ctx: Context, key: string): Actor | undefined;
  charactersIn(ctx: Context, roomId: string): Actor[];
  perform(ctx: Context, c: Actor, intent: Intent, scene: Scene): void;
  /** Several ticks of walking, kept once: input for each from where the body is, until there is none.
   * others: who is near; tick: where an input would take them. */
  stride(ctx: Context, c: Actor, ticks: number, input: (b: Body, others: readonly Other[], tick: (mx: number, mz: number, bits?: number) => Walker) =>
    {mx: number, mz: number, bits: number} | undefined, scene: Scene): void;
  /** What somebody with a skill for it can do beyond going on foot (leaps.ts); undefined for everybody else. */
  leaper(ctx: Context, c: Actor, on: Course, hands?: boolean): Leaper | undefined;
  /** Whether at least one actual weapon set leaves both hands empty. */
  canFreeHands(ctx: Context, c: Actor): boolean;
  /** Blows to some conjured blocks (conjured.ts), which are nobody's: anybody's count. */
  chip(ctx: Context, work: string, blocks: Iterable<number>, blows: number, who: string): {took: number, broke: boolean} | undefined;
  /** These blocks of a town are gone: whoever stood on them falls. */
  topple(ctx: Context, roomId: string, gone: readonly Gone[]): void;
  /** Whether somebody is coming down with a floor. Till they land nothing else moves them. */
  falling(ctx: Context, key: string): boolean;
  /** On one spot with somebody else: a few ticks of getting clear. Whether they had to and could. */
  part(ctx: Context, c: Actor, ticks: number, scene: Scene): boolean;
  /** Whether somebody new would have room for their body on a cell, their feet there. */
  clear(ctx: Context, roomId: string, scene: Scene): (at: Node) => boolean;
  idle(ctx: Context, key: string): boolean;          // neither reeling nor winding up
  harm(speed: number): number;                       // the health that landing so fast takes
  delay(ctx: Context, c: Actor, readyAt: bigint): void;
  show(ctx: Context, c: Actor, facing: {x: number, z: number}): void; // the swing the room sees
  attackOn(ctx: Context, c: Actor, foe: Target, facing: {x: number, z: number}, world: Scene['world']): Intent | undefined;
  /** Whether they have nothing to fight with but their fists. */
  bare(ctx: Context, c: Actor): boolean;
  targetOf(world: Scene['world'], c: Actor): Target;
  canSee(world: Scene['world'], c: Actor, foe: Target): boolean;
  feudIn(ctx: Context, roomId: string): Feud;
  sightIn(ctx: Context, roomId: string, feud: Feud): Sight;
  /** Whether they don't notice somebody they could see, or let them be, for what is on either (uses.ts misses). */
  misses(ctx: Context, c: Actor, o: {key: string, x: number, z: number}): boolean;
  /** Who has them go for them before their other foes, and whether they hit anybody (uses.ts). */
  first(ctx: Context, key: string): string | undefined;
  raves(ctx: Context, key: string): boolean;
  /** Where they heard something and might go and look, and that they have, or have better to do (likeness.ts). */
  heard(ctx: Context, key: string): {x: number, z: number} | undefined;
  heeded(ctx: Context, key: string): void;
  chunkAt(roomId: string, at: {x: number, z: number}): string;
  issue(ctx: Context, key: string, roomId: string, gear: Record<string, string>): void;
  /** Which of these pieces they are the better for, by slot: for a slot they have nothing in, or worth more than all that has to
   * go for it, the other hand's too. off: the slots that have to be empty for it. Never what they came with. */
  better(ctx: Context, key: string, set: Loadout): {set: Loadout, off: string[]};
  /** Whether they have room in their own pack for all that comes off them for that, once they are paid so much gold as well. */
  keepsAll(ctx: Context, key: string, set: Loadout, stays: (slot: string) => boolean, gold?: number): boolean;
  /** What was put by for them goes on them, and what they wore into their own pack, but for the slots they keep. Without room there
   * (`keepsAll`) nothing changes. */
  outfit(ctx: Context, key: string, roomId: string, town: string, set: Loadout, stays?: (slot: string) => boolean): void;
  dropNpc(ctx: Context, key: string): void;
  /** Gear on the ground round any of these places that would leave them better off, the best first, but for what others are after. */
  /** How many times as fast as on foot what they are up on goes; 1 on foot. */
  gait(ctx: Context, c: Actor): number;
  /** Something holds it where it is: it doesn't walk, but does all else. */
  rooted(ctx: Context, key: string): boolean;
  /** How far its next tick on the run takes it that way, in cells: 0 in a game where nobody runs, or for whoever is on something. */
  sprint(ctx: Context, c: Actor, b: Body, mx: number, mz: number): number;
  /** How much room a kind of ridable takes with somebody up on it. */
  tall(kind: string): number;
  /** A ridable of a town's, new, in its place at the building it is from. up: with its keeper on it, where they are. */
  putUp(ctx: Context, key: string, roomId: string, kind: string, at: Node, own: {faction: string, home: string, keeper: string}, up?: boolean): void;
  /** A ridable that is nobody's, pushed off a place it is in the way on, as far as there is room for it to go. Whether it moved. */
  shove(ctx: Context, key: string, from: {x: number, z: number}, scene: Scene): boolean;
  /** Such ones that can't be pushed off a place, up onto the block about to be laid under them: 'up' if all of them are, and
   * 'low' if there is only too little room for them on it, under what is built there. */
  lift(ctx: Context, keys: readonly string[], under: {x: number, z: number, lo: number, hi: number}, scene: Scene): 'up' | 'low' | undefined;
  /** What somebody who is none of a town's people gathers into, if they have anything to: how much more of a thing
   * there is room for, and that much of it put in. */
  pocket(ctx: Context, c: Actor): Hands | undefined;
  /** So much gold is theirs from now on, to keep. What a town had of it is gone from there by then. */
  earns(ctx: Context, c: Actor, gold: number): void;
  /** What a hundred units of something are worth in gold (items.ts hundred); undefined for what can't be weighed in it, and for all with no gold to carry. */
  worth(what: Resource): number | undefined;
  /** Whether they have room in their own pack for all of that. */
  pockets(ctx: Context, key: string, gold: number): boolean;
  /** The next piece of gear in their backpack that is their own and that somebody would have, and for how much. stand: who, asked only with something to sell. */
  bid(ctx: Context, c: Actor, stand: () => Stand | undefined): {id: bigint, what: string, gold: number} | undefined;
  /** Of what is their own in their backpack, what they would rather have at home: gear nobody would ever buy, and, past half of their places, what
   * somebody would. room: how much more they would carry about. holds: how much one of them can have in one home. */
  spare(ctx: Context, c: Actor): {over: bigint[], room: number, holds: number};
  /** An item on the ground there from now on, and nobody's. */
  lay(ctx: Context, id: bigint, roomId: string, at: {x: number, z: number}): void;
  /** An item is no more, nor is anything the game knew of it: how many there were of it, or how often it could be used yet. */
  unmake(ctx: Context, id: bigint): void;
  /** Another item in hand than they were sent out with, which they keep. */
  rearm(ctx: Context, key: string, roomId: string, item: string): void;
  /** What they hold is put away for a climb, or brought out after one: to() says so on their row. */
  climbs(ctx: Context, c: Actor, to: () => void): void;
  /** Whether their hands are still busy with that, or with any other change of gear. */
  busy(ctx: Context, c: Actor): boolean;
  /** The traps that would go off under them and that they see from where they are, or from as many cells further on; none with a foe near. */
  snares(ctx: Context, c: Actor, on: number): {x: number, y: number, z: number, reach: number}[];
  prizes(ctx: Context, c: Actor, round: {x: number, z: number, within: number}[], scene: Scene, theirs: Set<bigint>): {it: {id: bigint, x: number, z: number}, to: string}[];
  /** What lies about in a room that somebody would pay for (items.ts price), or is so many units of a resource. */
  goods(ctx: Context, roomId: string): Lying[];
  /** What an item is so many units of, if it is (items.ts resource). */
  rawOf(def: string): Resource | undefined;
  /** Whether they would be better off with one of these. */
  wants(ctx: Context, c: Actor, item: string): boolean;
  /** How far what they hold shoots, in cells; 0 for what doesn't. */
  shoots(ctx: Context, c: Actor): number;
  /** The physical reach of the next melee swing. */
  strikeReach(ctx: Context, c: Actor): number;
  /** How far what they hold mends; 0 for what doesn't. */
  mends(ctx: Context, c: Actor): number;
  /** Alive, and short of the health they came with. */
  ails(ctx: Context, c: Actor): boolean;
  /** The same for what breaks walls (rules.ts breaks), and 0 for whatever else shoots. */
  breaks(ctx: Context, c: Actor): number;
  /** The shot that would come down at a place, and where it stops if something is in the way of that. */
  lobAt(ctx: Context, c: Actor, to: Vec, world: Scene['world']): {intent: Intent, lands: Vec} | undefined;
  /** What lies on the ground just there. */
  lying(ctx: Context, roomId: string, at: {x: number, z: number}): string[];
  /** A new item, on the ground. */
  make(ctx: Context, roomId: string, item: string, at: {x: number, z: number}): void;
  reaches(scene: Scene, c: Actor, at: {x: number, z: number, y: number}, it: {x: number, z: number}): boolean;
  /** Blocks of a town lost health for good, and who is to answer for it: a character's key, or '' for nobody.
   * Whatever takes health off a block says so here, once for each loss. */
  harmed(ctx: Context, town: Town, who: string, lost: Lost[]): void;
}
/** Where what is gathered goes. gain takes no more than there is room for. */
export interface Hands {room(what: Resource): number; gain(what: Resource, n: number): void}
/** Health a block really lost: a work, a block of it, and its health before and after. */
export interface Lost {work: string; block: number; was: number; now: number}

/** What the towns deal in but for gold and wood, which are on their own row. A
 * game without townsfolk has none, and never reads any of it. */
const OTHERS: Resource[] = towns?.folk ? RESOURCES.filter(what => what !== 'gold' && what !== 'wood' && (!!towns!.start[what] ||
  Object.values(towns!.blocks).some(b => b[what]) || Object.values(towns!.buildings).some(b => (what === 'food' && b.grows) || b.makes?.from[what] || b.makes?.to[what] || b.forges?.some(p => p.cost[what]) || [...b.recipes ?? [], ...b.wares ?? []].some(r => r.from[what] || r.to?.[what])) ||
  towns!.deposits?.some(d => d.resource === what) || towns!.land?.road?.[what] || towns!.land?.plot?.[what] ||
  towns!.towns.some(t => [...t.units, ...t.studies ?? []].some(o => o.cost[what]) || t.units.some(u => built(u)?.cost[what])))) : [];
/** Whether anybody in these towns is fitted out with gear off a shelf. */
const GEARED = !!towns?.folk && towns.towns.some(t => t.units.some(u => u.kit));
/** Whether the towns of this game have anything to do with a resource. One they do they may have none of; of one they don't there is nothing to say. */
export const dealsIn = (what: Resource): boolean => what === 'gold' || what === 'wood' ? !!towns : OTHERS.includes(what);
/** What a town may spend, and what is put by for those in arms. */
type Owned = Purses;

const HOLDS_ALL = 0xffffffff;    // of one resource, both purses together: what a row can count
const SECOND = 1_000_000n;
const TURN = 100_000n;           // between looks at someone near a player
const WORKING = 800_000n;       // between two strokes of work
const TREE = 1.6, MINE = 2.6;   // how near to stand for one, a deposit as for a tree; a mine is three across
const NEAR = 72;                 // cells from a player that count as near
const SIGHT = 14;                // cells a soldier notices a foe at
const FRESH = 60n;               // seconds a block's last blow or mending keeps a guard by it
const FARSEES = 28;              // and one that a spell of their side shows them
const ARM = 3;                   // and anybody at all, or one of those who hold a town wherever they are
const NEARS = 80;                // round a town, where foes are as good as in it to those who can't fight
const HOLDS = 3;                 // foes to each of its own fighters there that a town still holds against
const ABOUT = 24;                // and how far round an outpost those who hold it go
const CALM = 20;                 // and how far one is from who can't fight before they are over their fright
const KEEPS = 6;                 // cells they stay off one meanwhile, whoever is there to look after them
const BESIDE = 4;                // and how near to that one they stand
const GUARDED = 60;              // and how far off anybody in arms is still somebody to run to
const HEARS = 24;                // and one waiting upstairs or on the wall, until they are seen to
const TENDS = 28;                // and a healer on the march somebody hurt
const RAISES = 8;                // and who fell, for one who raises them
const WATCH = 32;                // and one on watch, from up there, if what it holds carries that far
const UNSEEN = WATCH + 4;        // out of sight of all of those
const ARRIVING = 60_000;         // places looked at for a way when somebody comes in (arrival)
const WALL = 'wall@';            // before a piece of the wall, as a goal (goalOf)
const RETRY = 30_000_000n;       // what they got nowhere with is left alone for that long,
const SOON = 10_000_000n;        // or that, if it was only others in the way, or once something was built or knocked down since
const KEPT = 16;                 // goals left alone at a time, the latest
const EYE = BODY * 0.9;
const STALL = 3_000_000n;       // without getting anywhere, before looking for another way
const PATIENCE = 4n;             // times as long, while it is somebody else who holds them up
const QUEUES = 2_000_000n;       // behind somebody on their own way, before looking for one round them
const LETS = 8_000_000n;         // out of somebody's way at the most, before going on with what they were at
const AWAY = 8;                  // cells off that still count as on their way past
/** What somebody leaves alone who found no way to a thing on the ground (Folk shun), before its id. */
const LOOT = 'loot ';
const SELL = 'sell';              // folk.job: over to a fence with gear of their own
const KEEP = 'keep';              // folk.job: home with gear of their own, or to where they used to live for it
const LOOK = 8n;                 // seconds between looks for better gear
const AHEAD = 48;                // blocks of a work that may be placed now
const FALLS = 160;               // blocks that come down in one call, all that broke by itself apart, before the rest wait for the next turn
const WEIGHED = 400_000;         // and pieces looked at for what holds them up before they do
/** Where a swing meets a wall, from the top of it down: a hole two blocks high
 * opens to somebody who only strikes straight ahead, and so do low things. */
export const strokes = (feet: number, height = BODY) => [feet + height * 0.85, feet + height * 0.5, feet + 0.4];
const LOOKS = 9000;              // places looked at for ways in one turn, all towns together, before the rest wait
const AGAIN = 4;                 // looks in a row somebody with a skill gives one way while there are leaps left to try for it
const TRIES = 30;                // leaps tried out in one turn, all of them together
const SLIP = 200_000n;           // how much later an escort's turn may be than a second after its last, to come to be with theirs
const ROOM = 1500;               // places looked at in one turn before looking what a skill is good for waits for the next
const COMPARED = 6000;           // and at most in such a look: without a way by then they go on foot
const REMEMBER = 30;             // seconds what came of one is taken as so
const TRIED = 40;                // places looked at that trying one out is worth
const NEARBY = 24;               // cells from a town's wall that whoever has a skill compares the ways in from
const FAIR = 1.1;                // how much longer a way may be that is found sooner, for whoever has two to choose from
const LEAPS = 'leaps';           // every leap, as a goal, for whoever one came to nothing for
const FORGE = 'forge:';          // a training row that is a piece of work at a smith's, its key the work's and this after it
const MAKE = 'make:';            // or a batch of what is made there, the building's name after this, its key the work's and this after it
const CALLED = 'called:';        // or somebody called up, until when they stay: who called them after this, its key the town's, /called/ and their number
const FELL = 'fell:';            // or where somebody fell, x,z,y after this, for as long as they may be raised (towns.ts calls): its key theirs, of no town
const STUDY = 'study:';          // or something the town is learning, its name after this, its key the town's, /study/ and the name
// How much of a search for a place a town does in one turn (seeking.ts).
const SOUGHT = 3000;
// And on the first day of one on land left as it is, while nobody lives there yet to take a turn: people come sooner.
const FOUNDING = 4 * SOUGHT;
const SCOUT = 'scout:';          // or where the next outpost goes was looked into: what for, and whether there was a place, after this, its key the town's and /scout
const KNOWN = 'known:';          // which stays, as this, once it has been learnt
const RIDE = 'ride:';            // or something to ride that is being made, its kind after this, its key the work's and this after it
const RIDDEN = 'ridden:';        // or that a unit has what it rides made for it, its creature after this, its key the town's, /ridden/ and the creature
/** Whether a training row is somebody the town raises or trains, and none of those above. */
const isRaised = (r: {unit: string}): boolean => ![FORGE, MAKE, CALLED, STUDY, KNOWN, SCOUT, RIDE, RIDDEN].some(other => r.unit.startsWith(other));
const npcKey = (key: string) => 'npc:' + key;
const workKey = (town: string, index: number) => town + '/' + index;
/** The number of a work in its town's plan. */
const indexOf = (work: string) => Number(work.slice(work.lastIndexOf('/') + 1));
/** Of a town, or of one of its works. */
const stockKey = (whose: string, what: Resource) => whose + '/stock/' + what;
const depositKey = (town: string, x: number, z: number) => town + '/deposit/' + x + ',' + z;
const treeKey = (roomId: string, x: number, z: number) => roomId + '/' + x + '/' + z;
const micros = (seconds: number) => BigInt(Math.round(seconds * 1e6));
const far = (a: {x: number, z: number}, b: {x: number, z: number}) => Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z));
const inSquare = (o: {x: number, z: number, size: number}, p: {x: number, z: number}) => p.x >= o.x && p.z >= o.z && p.x < o.x + o.size && p.z < o.z + o.size;
const share = (key: string) => { let h = 7; for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193) >>> 0; return h; };
/** What a town row stands on: the seed, where the town is and how the works it
 * has laid out so far lie. A server published with other data goes on with the
 * same town as long as that is the same: what has been laid out keeps its saved
 * blueprint, and other prices, people, looks, blocks or later works count from
 * then on. A town begun by a former order says so at the end: 0@9 is the first
 * of them, until it had nine works. */
const footings = new WeakMap<TownHere, string[]>();
function footing(seed: number, here: TownHere, laid: number): string | undefined {
  let all = footings.get(here);
  if (!all) {
    const {x, z, size, base, front} = here.site;
    all = [String(share(JSON.stringify([x, z, size, base, front])))];
    for (const {kind, name, tx, tz, turns, structure, cells, front: door} of here.plan.works) {
      const s = towns!.structures[structure!];
      all.push(String(share(JSON.stringify([all[all.length - 1], kind, name, tx, tz, turns, s?.width, s?.depth, cells, door]))));
    }
    footings.set(here, all);
  }
  return laid < all.length ? seed + ':' + all[laid] + (here.past.length ? ':' + here.past.map(p => p.order + '@' + p.until).join() : '') : undefined;
}
/** The town of a row as it lies and will go on: by today's order, or by the
 * former ones it says, or by one more that it lies by and so was begun by, up to
 * now. Nothing if the data no longer has any such town. */
function laidAs(seed: number, today: TownHere, row: {plan: string, next: number}): TownHere | undefined {
  const past = (row.plan.split(':')[2] ?? '').split(',').filter(Boolean).map(p => { const [order, until] = p.split('@').map(Number); return {order, until}; });
  const orders = towns!.former?.length ?? 0, last = past[past.length - 1]?.order ?? -1, mark = row.plan.split(':').slice(0, 2).join(':');
  if (past.some(p => p.order >= orders)) return undefined;
  const same = (here: TownHere) => footing(seed, here, row.next)?.split(':').slice(0, 2).join(':') === mark;
  const said = townSince(seed, today, past);
  if (same(said)) return said;
  for (let order = orders - 1; order > last; order--) {
    const here = townSince(seed, today, [...past, {order, until: row.next}]);
    if (same(here)) return here;
  }
  return undefined;
}
/** A seed's towns as a room has them, with what they have begun outside their walls. */
const townsIn = (ctx: Context, roomId: string, seed: number): TownHere[] => {
  const out = towns!.outposts ? [...ctx.db.outpost.iter(), ...ctx.db.lot.iter()].filter(o => o.roomId === roomId) : [];
  return townsOf(seed).map(today => {
    const key = roomId + '/' + today.name, row = ctx.db.town.key.find(key), own = out.filter(o => o.town === key);
    return withOutposts(settle(roomId, seed, row && laidAs(seed, today, row) || today, own), own, work => { const f = fabricOf(ctx, workKey(key, work)); return f && underOf(f); },
      (x, z) => groundAt(roomId, seed, x, z));
  });
};
/** The lowest block of a work over each cell it covers, the highest, and how high they go from the one without a gap. */
const unders = new WeakMap<Fabric, Under[]>();
function underOf(f: Fabric): Under[] {
  let all = unders.get(f);
  if (!all) unders.set(f, all = underPlan(f.blocks));
  return all;
}

// What stands of each work, kept between calls and never trusted without its
// row's stamp: a call that failed leaves another here than the row has.
const fabrics = new Map<string, Fabric>();
function fabricOf(ctx: Context, key: string): Fabric | undefined {
  const row = ctx.db.townWork.key.find(key);
  if (!row) return undefined;
  let f = fabrics.get(key);
  if (f?.stamp === row.stamp) return f;
  const plan = ctx.db.townPlan.key.find(key);
  if (!plan) return undefined;
  const blocks = unpackBlocks(plan.blocks);
  if (blocks.some(b => !shapeOf(b.id))) return undefined; // saved with an object the game no longer has: found() sees to it
  f = new Fabric(blocks, Uint8Array.from(blocks, (_, i) => parseInt(plan.full[i], 36)), spanOf, terrainPaintOf);
  for (let s = 0; s < f.sections; s++) f.read(s, ctx.db.townBlocks.key.find(key + '/' + s)?.state ?? '');
  f.stamp = row.stamp;
  fabrics.delete(key);
  if (fabrics.size >= 1024) fabrics.delete(fabrics.keys().next().value!);
  fabrics.set(key, f);
  return f;
}
const later = (ctx: Context, stamp: bigint) => {
  const now = ctx.timestamp.microsSinceUnixEpoch;
  return now > stamp ? now : stamp + 1n;
};
/** Change some blocks of a work, and the rows that say so, each once. */
function setBlocks(ctx: Context, work: Work, f: Fabric, list: Iterable<number>, hits: number) {
  const sections = new Set<number>();
  for (const i of list) {
    if (!hits || hits >= f.full[i]) {
      const key = work.key + '/' + i;
      if (ctx.db.townScuff.key.find(key)) ctx.db.townScuff.key.delete(key);
    }
    f.set(i, hits); sections.add(Math.floor(i / SECTION));
  }
  for (const section of sections) {
    const key = work.key + '/' + section, row = ctx.db.townBlocks.key.find(key);
    const value = {key, roomId: work.roomId, work: work.key, section, state: f.text(section)};
    if (row) ctx.db.townBlocks.key.update(value); else ctx.db.townBlocks.insert(value);
  }
  const {missing, hurt} = f.tally(), stamp = later(ctx, work.stamp);
  f.stamp = stamp;
  ctx.db.townWork.key.update({...work, missing, hurt, stamp, finished: work.finished || !missing});
  frames.get(work.town)?.told(work, f, list);
}
const setBlock = (ctx: Context, work: Work, f: Fabric, i: number, hits: number) => setBlocks(ctx, work, f, [i], hits);

// ---- What holds a town up ----

const heavy = !!towns && weighty(towns);
type Loose = Piece & {work: number, block: number};
/** A town's blocks as support.ts has them: all its works together, for a wall
 * holds up what is built against it, and whatever chunks they are in. Pieces are
 * made as somebody asks for them, and only the works they belong to are read. */
class Frame {
  readonly support: Support;
  private readonly works = new Map<number, {fabric: Fabric, stamp: bigint, pieces: Loose[]} | undefined>();
  private readonly columns = new Map<number, readonly Loose[]>();
  private seen = -1n;
  constructor(private ctx: Context, private readonly town: string, readonly plan: string, private readonly here: TownHere) {
    this.support = new Support((x, z) => this.over(x, z), (x, z) => here.raised?.(x, z) ?? here.site.base);
  }
  private workOf(index: number) {
    if (!this.works.has(index)) {
      const fabric = fabricOf(this.ctx, workKey(this.town, index));
      this.works.set(index, fabric && {fabric, stamp: fabric.stamp, pieces: []});
    }
    return this.works.get(index);
  }
  private over(x: number, z: number): readonly Loose[] {
    const {site} = this.here, k = (x - site.x) * 65536 + z - site.z;
    let all = this.columns.get(k);
    if (!all) {
      const ours = x >= site.x && z >= site.z && x < site.x + site.size && z < site.z + site.size || this.here.raised?.(x, z) !== undefined || this.here.worksAt(x,z).length > 0;
      this.columns.set(k, all = (ours ? this.here.worksAt(x, z) : []).flatMap(index => {
        const w = this.workOf(index);
        return (w?.fabric.over(x, z) ?? []).filter(block => !terrainPaintOf(w!.fabric.blocks[block].id)).map(block => {
          const cube = w!.fabric.blocks[block], {lo, hi, beam} = spanOf(cube), {strength, bears} = blockOf(towns!, this.here.index, cube.id);
          return w!.pieces[block] = {x, z, lo, hi, strength, bears, ...(beam === undefined ? {} : {ways: beam}), there: !!w!.fabric.state[block], work: index, block};
        });
      }));
    }
    return all;
  }
  /** Whether it is still as the rows have it: a call that failed leaves another here. Read once a call. */
  sound(ctx: Context): boolean {
    const at = ctx.timestamp.microsSinceUnixEpoch;
    if (this.ctx === ctx && this.seen === at) return true;
    this.ctx = ctx;
    for (const [index, w] of this.works) if (w && (fabricOf(ctx, workKey(this.town, index)) !== w.fabric || w.stamp !== w.fabric.stamp)) return false;
    this.seen = at;
    return true;
  }
  piece(index: number, block: number): Loose | undefined {
    const w = this.workOf(index), at = w?.fabric.blocks[block];
    if (at) this.over(at.x, at.z);
    return w?.pieces[block];
  }
  /** Some blocks of a work were placed, mended or struck, or are gone. */
  told(work: Work, f: Fabric, list: Iterable<number>) {
    const w = this.works.get(work.index);
    if (w?.fabric !== f || w.stamp !== work.stamp) return; // not as it was here either: sound() sees to it
    w.stamp = f.stamp;
    for (const i of list) {
      const p = w.pieces[i];
      if (p && f.state[i]) this.support.place(p); else if (p) this.support.fall([p]);
    }
  }
}
const frames = new Map<string, Frame>();
/** What holds a town's blocks up now, in a game where they need it. */
function frameOf(ctx: Context, key: string): Frame | undefined {
  const town = heavy ? ctx.db.town.key.find(key) : undefined;
  if (!town) return undefined;
  let frame = frames.get(key);
  if (frame && frame.plan === town.plan && frame.sound(ctx)) return frame;
  const here = townsIn(ctx, town.roomId, parseInt(town.plan)).find(t => t.index === town.index);
  frames.delete(key);
  if (!here) return undefined;
  if (frames.size >= 64) frames.delete(frames.keys().next().value!);
  frames.set(key, frame = new Frame(ctx, key, town.plan, here));
  return frame;
}
/** Blocks of a town come down: these, which somebody broke or cleared, or none
 * new; and whatever nothing holds up without them, and without that in turn, until
 * all that is left near them stands. Nobody is given anything for them, and the
 * blueprint keeps them, to be placed and paid for again. What is more than one
 * call may take away is written down (town_fall) and goes on with the next turn.
 * who: the key of who broke these, a player or an NPC, and it stays with
 * everything that comes down for it, in later turns too; none is ''. Gives back
 * what came down now, by that key: each block once, whatever it had left. */
function collapse(ctx: Context, key: string, broken: {work: string, block: number}[], who = ''): Map<string, Lost[]> {
  const down = new Map<string, Map<number, string>>(), lost = new Map<string, Lost[]>(), frame = frameOf(ctx, key);
  const take = (work: string, block: number, who: string) => { const all = down.get(work); if (all) all.set(block, who); else down.set(work, new Map([[block, who]])); };
  for (const {work, block} of broken) take(work, block, who);
  if (frame) {
    const {support} = frame, was = ctx.db.townFall.key.find(key), looked = support.looked;
    // What was put off, but for what somebody has propped up since.
    let loose = new Map<Loose, string>();
    for (const line of was?.blocks.split('\n') ?? []) {
      const cut = line.indexOf(' ');
      for (const b of line.slice(0, cut).split(',')) { const [work, block] = b.split('#').map(Number), p = frame.piece(work, block); if (p) loose.set(p, line.slice(cut + 1)); }
    }
    let next = broken.flatMap(({work, block}): [Loose, string][] => { const p = frame.piece(Number(work.slice(key.length + 1)), block); return p ? [[p, who]] : []; });
    for (let left = FALLS;;) {
      for (const [who, all] of grouped(next)) for (const p of support.fall(all) as Loose[]) if (!loose.has(p)) loose.set(p, who);
      loose = new Map([...loose].filter(([p]) => p.there && !support.stands(p)));
      if (!loose.size || !left || (left < FALLS && support.looked - looked > WEIGHED)) break; // some of it at least, each time
      next = [...loose].slice(0, left);
      left -= next.length;
      for (const [p, who] of next) { loose.delete(p); take(workKey(key, p.work), p.block, who); }
    }
    const blocks = [...grouped(loose)].map(([who, all]) => all.map(p => p.work + '#' + p.block).join() + ' ' + who).join('\n');
    if (blocks) {
      const row = {key, roomId: ctx.db.town.key.find(key)!.roomId, blocks};
      if (was) ctx.db.townFall.key.update(row); else ctx.db.townFall.insert(row);
    } else if (was) ctx.db.townFall.key.delete(key);
  }
  for (const [work, blocks] of down) {
    const row = ctx.db.townWork.key.find(work), f = row && fabricOf(ctx, work);
    if (!f) continue;
    for (const [block, who] of blocks) if (f.state[block]) {
      const one = {work, block, was: f.state[block], now: 0}, all = lost.get(who);
      if (all) all.push(one); else lost.set(who, [one]);
    }
    setBlocks(ctx, row!, f, blocks.keys(), 0);
  }
  return lost;
}
/** What has come loose, by who it is for. */
function grouped(all: Iterable<[Loose, string]>): Map<string, Loose[]> {
  const by = new Map<string, Loose[]>();
  for (const [p, who] of all) { const same = by.get(who); if (same) same.push(p); else by.set(who, [p]); }
  return by;
}

/** What towns and fallen trees change about a room's ground, over the chunks
 * made from its seed. Read afresh for each call, and right through it: a block
 * placed in it counts at once. */
export interface Overlay {
  spans(x: number, z: number): readonly Span[];
  felled(x: number, z: number): {base: number} | undefined;
  /** Ground a town or a stump stands on, as against a generated tower's. */
  open(x: number, z: number): boolean;
  /** The column over a cell of what a town has outside its walls, or of what is conjured up there. */
  raised(x: number, z: number): {base: number, spans: readonly Span[]} | undefined;
  blockAt(x: number, y: number, z: number): {work: string, block: number} | undefined;
  /** A town's ground, built on or not. */
  town(x: number, z: number): boolean;
  /** Whether something is conjured up there (conjured.ts). */
  conjured(x: number, z: number): boolean;
}
export function overlayOf(ctx: Context, roomId: string, seed: number): Overlay | undefined {
  if (!towns) return undefined;
  const sites = townsIn(ctx, roomId, seed), known = new Map<string, Fabric | undefined>();
  const wide = sites.some(t => t.outposts); // most towns have nothing outside
  // The same cell is asked for again and again: by raised, by spans and by open.
  let lastX = NaN, lastZ = NaN, last: TownHere | undefined;
  const townAt = (x: number, z: number) => {
    if (x === lastX && z === lastZ) return last;
    lastX = x; lastZ = z;
    return last = sites.find(t => x >= t.site.x && z >= t.site.z && x < t.site.x + t.site.size && z < t.site.z + t.site.size) ??
      (wide ? sites.find(t => t.raised?.(x, z) !== undefined || t.worksAt(x,z).length > 0) : undefined);
  };
  const felled = (x: number, z: number) => {
    const row = ctx.db.felling.key.find(treeKey(roomId, x, z));
    return row && !row.left ? row : undefined;
  };
  const up = conjuredIn(ctx, roomId);
  const over = (x: number, z: number): [string, Fabric][] => {
    const t = townAt(x, z), own = up(x, z);
    const out: [string, Fabric][] = [];
    if (t) for (const i of t.worksAt(x, z)) {
      const key = workKey(roomId + '/' + t.name, i);
      if (!known.has(key)) known.set(key, fabricOf(ctx, key));
      const f = known.get(key);
      if (f) out.push([key, f]);
    }
    if (own) out.push([own.key, own.fabric]);
    return out;
  };
  const none: Span[] = [];
  const spans = (x: number, z: number) => {
    let all: Span[] = none;
    for (const [, f] of over(x, z)) { const s = f.spansAt(x, z); if (s.length) all = all.length ? all.concat(s) : s; }
    return all;
  };
  return {
    spans,
    felled,
    // underPlan excludes logical paint before it calculates a physical base.
    // A planned cellar remains excavated even if a mark or its floor is unbuilt.
    raised(x, z) { const base = (wide ? townAt(x, z)?.raised?.(x, z) : undefined) ?? up(x, z)?.bases.get(x + ',' + z); return base === undefined ? undefined : {base, spans: spans(x, z)}; },
    open: (x, z) => !!townAt(x, z) || !!felled(x, z) || !!up(x, z),
    town: (x, z) => !!townAt(x, z),
    conjured: (x, z) => !!up(x, z),
    blockAt(x, y, z) {
      for (const [work, f] of over(cellOf(x), cellOf(z))) { const block = f.blockAt(x, y, z); if (block !== undefined) return {work, block}; }
      return undefined;
    }
  };
}

export function townsfolk(h: Hooks) {
  /** What became of the leaps tried out in each room lately. */
  const tried = new Map<string, Trials>();
  const trialsIn = (roomId: string, now: bigint) => {
    if (!tried.has(roomId)) tried.set(roomId, new Trials(TRIES));
    return tried.get(roomId)!.renew(Number(now) / 1e6, REMEMBER);
  };

  /** Who has yet to look for a way that may take a skill, in each room: first come, first. */
  const queues = new Map<string, Set<string>>();
  const queueIn = (roomId: string) => { if (!queues.has(roomId)) queues.set(roomId, new Set()); return queues.get(roomId)!; };

  // ---- What anybody can do to a town's things ----

  /** Whether somebody has bought a building. It was only a home then, and is theirs for good, also in a build of the game where such a building is something else. */
  const bought = (ctx: {db: Owning}, work: string): boolean => !!ctx.db.homeOwner.key.find(work);
  /** Whether what lies in a building is somebody's own and not the town's: people live there and nothing else is done (towns.ts isHome), or somebody bought it. */
  const personal = (ctx: {db: Owning}, w: Work): boolean => isHome(towns!, w.name) || bought(ctx, w.key);
  const lived = (ctx: {db: Stocked}, work: string): boolean => { const w = ctx.db.townWork.key.find(work); return !!w && personal(ctx, w); };
  /** What lies in each of a town's buildings, the hall first and by itself on the town's own row and in town_stock, and then
   * each other one with anything in it, but for people's homes. Of what the hall has never had to do with it has what the game's towns start with. */
  function lotsOf(ctx: {db: Stocked}, town: Town): Lot[] {
    const hall: Lot = {at: 0, town: stock({gold: town.gold, wood: town.wood}), war: stock({gold: town.warGold, wood: town.warWood})}, more = new Map<number, Lot>();
    for (const what of OTHERS) {
      const row = ctx.db.townStock.key.find(stockKey(town.key, what));
      hall.town[what] = row ? row.amount : towns!.start[what] ?? 0;
      hall.war[what] = row?.war ?? 0;
    }
    for (const row of ctx.db.workStock.iter()) if (row.town === town.key && !lived(ctx, row.work)) {
      const at = indexOf(row.work), lot = more.get(at) ?? {at, town: stock(), war: stock()};
      lot.town[row.resource as Resource] = row.amount; lot.war[row.resource as Resource] = row.war;
      more.set(at, lot);
    }
    return [hall, ...[...more.values()].sort((a, b) => a.at - b.at)];
  }
  /** How many goods more a building has room for (towns.ts stores), of what lies in each. */
  const roomAt = (w: Work, lots: readonly Lot[]): number =>
    !towns!.stores || isHall(w) ? Infinity : roomIn(towns!.buildings[w.name]?.holds ?? towns!.stores.each, lots.find(lot => lot.at === w.index));
  /** All a town has: what its buildings hold together, those in ruins too. */
  const ownedBy = (ctx: {db: Stocked}, town: Town): Owned => sumOf(lotsOf(ctx, town));
  /** And what it has from now on. at: the building it comes into or is taken from; without one, or in somebody's home, the hall (stores.ts shareOut). */
  function own(ctx: Context, town: Town, has: Owned, at?: Work): Town {
    const to = at && !isHall(at) && !personal(ctx, at) ? at.index : 0, was = lotsOf(ctx, town);
    if (to && !was.some(lot => lot.at === to)) was.push({at: to, town: stock(), war: stock()});
    const [hall, ...more] = shareOut(was, has, to);
    const next = {...town, gold: hall.town.gold, wood: hall.town.wood, warGold: hall.war.gold, warWood: hall.war.wood};
    ctx.db.town.key.update(next);
    for (const what of OTHERS) {
      const key = stockKey(town.key, what), row = ctx.db.townStock.key.find(key), amount = hall.town[what], war = hall.war[what];
      if (!row) ctx.db.townStock.insert({key, roomId: town.roomId, town: town.key, resource: what, amount, war});
      else if (row.amount !== amount || row.war !== war) ctx.db.townStock.key.update({...row, amount, war});
    }
    // There is a row for each thing a building has any of, and none for what it is out of.
    for (const [i, lot] of more.entries()) for (const what of new Set([...kinds(was[i + 1]), ...kinds(lot)])) {
      const work = workKey(town.key, lot.at), key = stockKey(work, what), amount = lot.town[what], war = lot.war[what], row = ctx.db.workStock.key.find(key);
      if (!amount && !war) ctx.db.workStock.key.delete(key);
      else if (!row) ctx.db.workStock.insert({key, roomId: town.roomId, town: town.key, work, resource: what, amount, war});
      else if (row.amount !== amount || row.war !== war) ctx.db.workStock.key.update({...row, amount, war});
    }
    return next;
  }
  /** Both purses of a town together. */
  const purseOf = (ctx: {db: Stocked}, town: Town): Stock => { const has = ownedBy(ctx, town); return plus(has.town, has.war); };
  /** Pay a price whole, or nothing of it: then there was too little. at: the building it is paid in, which gives what it has of it first. */
  function spend(ctx: Context, town: Town, price: Price, from: keyof Owned = 'town', at?: Work): Town | undefined {
    const has = ownedBy(ctx, town);
    return covers(has[from], price) ? own(ctx, town, {...has, [from]: less(has[from], price)}, at) : undefined;
  }
  /** Write down what went into something a building of a town's is at and is not done with yet, by that something's key, and out of which purse
   * (index.ts paidFor). Only as it is paid: of what was begun before any of that was written down nobody knows what it came to, and nobody says. */
  function paidOut(ctx: Context, town: Town, key: string, work: string, cost: Price, from: keyof Owned = 'town') {
    ctx.db.paidFor.key.delete(key);
    ctx.db.paidFor.insert({key, roomId: town.roomId, town: town.key, work, war: from === 'war', cost: JSON.stringify(Object.fromEntries(parts(cost)))});
  }
  /** What went into something that can't be done any more where it was begun comes back, once, as much as was paid then and to the purse it came out
   * of. at: the building it was in, if the town still has it; in somebody's home nothing of the town's is put down (own). undefined: nobody wrote
   * down what it came to, and nothing has changed. */
  function repaid(ctx: Context, town: Town, key: string, at?: Work): Town | undefined {
    const row = ctx.db.paidFor.key.find(key);
    if (!row) return undefined;
    ctx.db.paidFor.key.delete(key);
    const from = row.war ? 'war' : 'town', has = ownedBy(ctx, town);
    return own(ctx, town, {...has, [from]: plus(has[from], JSON.parse(row.cost) as Price)}, at);
  }
  /** Once a look: what is written down of something nobody is at and that isn't there any more is crossed out. Whoever was learning a job has died, and
   * what it took is used up with them: a room saved before that was crossed out as they fell has such rows. */
  function crossOut(ctx: Context, town: Town) {
    if (Number(ctx.db.paidFor.count())) for (const r of [...ctx.db.paidFor.iter()])
      if (r.town === town.key && !ctx.db.training.key.find(r.key) && !ctx.db.craft.key.find(r.key)?.paid && !ctx.db.hiring.key.find(r.key)?.until) ctx.db.paidFor.key.delete(r.key);
  }
  /** How much of what a town may spend is not for sale: what it said it keeps when it last had its turn, or what those on
   * their way to a job have been promised since, if that is more. */
  function notForSale(ctx: Context, town: Town): Stock {
    const said = stock(), due = owed(ctx, town, 'town');
    for (const r of ctx.db.townNeed.iter()) if (r.town === town.key) said[r.resource as Resource] = r.keep;
    return greatest(said, due);
  }
  /** What a town has a use for just now and what of it isn't for sale, for whoever deals with it: a row for each resource, written
   * when it changes. need: all of it, whatever the town has of it already. spare: what of either is for gear beyond what somebody waits for. */
  function tell(ctx: Context, town: Town, need: Stock, keep: Stock, spare: Stock) {
    for (const resource of RESOURCES) if (dealsIn(resource)) {
      const row = {key: stockKey(town.key, resource), roomId: town.roomId, town: town.key, resource, need: need[resource], keep: keep[resource]}, old = ctx.db.townNeed.key.find(row.key);
      if (!old) ctx.db.townNeed.insert(row); else if (old.need !== row.need || old.keep !== row.keep) ctx.db.townNeed.key.update(row);
      const over = towns!.folk?.shops ? spare[resource] : 0, was = ctx.db.townSpare.key.find(row.key);
      if (!over) { if (was) ctx.db.townSpare.key.delete(row.key); }
      else if (!was) ctx.db.townSpare.insert({key: row.key, roomId: town.roomId, town: town.key, over}); else if (was.over !== over) ctx.db.townSpare.key.update({...was, over});
    }
  }
  /** What a town could hand over of one resource now, in a deal or for anything else it has no need to. */
  function spare(ctx: Context, townKey: string, what: Resource): number {
    const town = ctx.db.town.key.find(townKey);
    return town && towns && dealsIn(what) ? Math.max(0, ownedBy(ctx, town).town[what] - notForSale(ctx, town)[what]) : 0;
  }
  /** Somebody deals with a town: it gets what it `takes`, as it gets any load, and hands over what it `gives` out of what it may
   * spend and has no other use for. Both, or neither. Whoever is on the other side does their part in the same reducer.
   * Both sides are taken as they come: a resource there isn't, or that this game has no use for, anything but whole numbers of
   * 0..100000, the same one both ways, more than a town's stores can count, or nothing at all, is no deal.
   * at: the building it is done in, by its key: what the town gets is there from then on, and what it gives is taken from there first. */
  function deal(ctx: Context, townKey: string, {takes = {}, gives = {}, at}: {takes?: Price, gives?: Price, at?: string}): boolean {
    const town = ctx.db.town.key.find(townKey);
    if (!town || !towns || noPrice(takes) || noPrice(gives)) return false;
    const comes = parts(takes), goes = parts(gives);
    if (!comes.length && !goes.length || [...comes, ...goes].some(([what]) => !dealsIn(what)) || comes.some(([what]) => gives[what])) return false;
    const has = ownedBy(ctx, town);
    if (comes.some(([what, n]) => has.town[what] + has.war[what] + n > HOLDS_ALL)) return false;
    if (!covers(less(has.town, notForSale(ctx, town)), gives)) return false;
    const w = at ? ctx.db.townWork.key.find(at) ?? undefined : undefined;
    bank(ctx, own(ctx, town, {...has, town: less(has.town, gives)}, w), takes, w);
    return true;
  }
  /** Where jobs that take a kit are learnt in one building: for each kind of place there how many, and the set each job
   * there is made (its first: the others are as good, if there is one, and nothing is made or kept for them). Of a master's there is one,
   * however many places could be theirs: a building has no more than one of each. */
  function offersAt(ctx: Context, town: Town, w: Work): Offer[] {
    if (bought(ctx, w.key)) return []; // somebody bought it: no job is to be had there
    const here = defOf(town).units.filter(u => u.kit && learntAt(u, w)), places = here.length ? laidOut(ctx, w.key).stations : [];
    const at = (kind: string) => here.filter(u => !u.master && u.station?.includes(kind)).map(u => u.kit![0]);
    return [...[...new Set(places.map(s => s.name))].map(kind => ({points: places.filter(s => s.name === kind).length, sets: at(kind)})),
      ...here.filter(u => u.master && places.some(s => u.station?.includes(s.name))).map(u => ({points: 1, sets: [u.kit![0]]}))];
  }
  /** What a building has to have on its own shelf, of each item, for everybody who could take up a job in it at once (goods.ts). */
  const floorIn = (ctx: Context, town: Town, w: Work): Count => inUse(ctx, w) ? floorOf(offersAt(ctx, town, w)) : {};
  /** An item on the shelf of a building, and what of it has to stay there. */
  const shelfIn = (ctx: Context, town: Town, w: Work, item: string): Shelf =>
    shelfOf(ctx, town.key, w.key, [...ctx.db.folk.iter()].filter(f => f.town === town.key).map(f => f.key), item, floorIn(ctx, town, w)[item] ?? 0);
  /** How many of an item the shop in a building may sell now: what is on its own shelf, over what its own places need. What
   * the town has anywhere else is neither here nor there. */
  function surplus(ctx: Context, townKey: string, item: string, workKey: string): number {
    const town = ctx.db.town.key.find(townKey), w = ctx.db.townWork.key.find(workKey);
    return town && towns?.folk && w?.town === townKey && inUse(ctx, w) ? spareOf(shelfIn(ctx, town, w, item)) : 0;
  }
  /** What the shelf of a building is to have on it, of each item, for whoever takes up a job in it. */
  function floors(ctx: Context, townKey: string, workKey: string): Count {
    const town = ctx.db.town.key.find(townKey), w = ctx.db.townWork.key.find(workKey);
    return town && towns?.folk && w?.town === townKey ? floorIn(ctx, town, w) : {};
  }
  /** The pieces somebody may be fitted out with in a building: those on its own shelf. What is over anywhere else is carried there first (sendOn). */
  const fitting = (ctx: Context, town: Town, w: Work): ReturnType<typeof piecesOf> => piecesOf(ctx, stockOf(town.key)).filter(i => i.slot === w.key);
  /** What is on its way to a shelf, by building and item (keyed as here). What waits in ruins doesn't count: nobody knows when that comes. */
  function comingTo(ctx: Context, town: Town): Map<string, number> {
    const out = new Map<string, number>();
    for (const i of onTheWay(ctx, town.key, [...ctx.db.folk.iter()].filter(f => f.town === town.key).map(f => f.key))) {
      const at = waitsAt(i), w = at === undefined ? undefined : ctx.db.townWork.key.find(at);
      if (at === undefined || w && inUse(ctx, w)) out.set(i.slot + ' ' + i.def, (out.get(i.slot + ' ' + i.def) ?? 0) + 1);
    }
    return out;
  }
  /** All that is on its way in a town, as this turn has it. */
  function onWay(t: Turn, town: Town): ReturnType<typeof piecesOf> {
    if (!GEARED) return [];
    let all = (t.onWay ??= new Map()).get(town.key);
    if (!all) t.onWay.set(town.key, all = onTheWay(t.ctx, town.key, t.folk.filter(f => f.town === town.key).map(f => f.key)));
    return all;
  }
  /** Whether a building still has a place for somebody who would take one of these along to it. */
  const awaits = (ctx: Context, town: Town, w: Work, item: string, by: (u: TownUnit) => boolean = () => true): boolean => defOf(town).units.some(u => !!u.kit && !!pieces(u.kit[0])[item] && learntAt(u, w)
    && holders(ctx, w.key).filter(r => r.unit === u.creature).length < (outAt(w) ? towns!.outposts!.jobs[u.creature] : placesAt(jobOf(u), w.name)) && by(u));
  /** Whether a piece on its way is for a shelf with none of it, and somebody could take up a job there with one. */
  function awaited(ctx: Context, town: Town, i: {slot: string, def: string}): boolean {
    const w = ctx.db.townWork.key.find(i.slot);
    return !!w && inUse(ctx, w) && !piecesOf(ctx, stockOf(town.key)).some(o => o.slot === w.key && o.def === i.def) && awaits(ctx, town, w, i.def);
  }
  /** The building whose shelf a piece goes on that somebody has made, or has no more use for: the one with least of what it has to have,
   * else the one furthest from what it would like, and of two alike the one it was made at. '' where nobody takes up a job with one. But
   * what is `fresh` goes first to one that has none of it and a place free for somebody with it: a hall has to have many more than an
   * outpost, and would lack most until it had them all, also once nobody is to come there. What is on its way counts as there. */
  function shelfFor(ctx: Context, town: Town, item: string, at: string, fresh = false): string {
    const coming = comingTo(ctx, town), near = [...ctx.db.townWork.iter()].filter(w => w.town === town.key && inUse(ctx, w)).sort((a, b) => Number(b.key === at) - Number(a.key === at) || a.index - b.index)
      .map(w => { const s = shelfIn(ctx, town, w, item); return {key: w.key, work: w, ...s, held: s.held + (coming.get(w.key + ' ' + item) ?? 0)}; }).filter(s => s.floor);
    const by = (short: (s: typeof near[number]) => number) => near.reduce<typeof near[number] | undefined>((best, s) => short(s) > (best ? short(best) : 0) ? s : best, undefined);
    const waits = fresh ? by(s => !(s.aside + s.held) && awaits(ctx, town, s.work, item) ? s.floor : 0) : undefined;
    return (waits ?? by(s => s.floor - s.aside - s.held) ?? by(s => shortOf(s, 0)) ?? near[0])?.key ?? '';
  }
  /** What there is to deal in with one of a town's people (stalls.ts), if they keep a shop or are a fence, and the building they do it in (work). A shop is that of the
   * building they have their place in, and the hall's has resources too. All as it is now: nothing is changed or put by here. */
  function counter(ctx: Context, key: string): {town: string, work?: string, stand: Stand} | undefined {
    const f = towns?.folk ? ctx.db.folk.key.find(key) : undefined, town = f && ctx.db.town.key.find(f.town), unit = town && unitOf(town, f.unit), trade = unit && trades(unit.role);
    if (!town || trade !== 'shop' && trade !== 'fence') return undefined;
    const place = ctx.db.station.key.find(key), at = place && ctx.db.townWork.key.find(place.work)?.name || unit!.at;
    const has = ownedBy(ctx, town), kept = notForSale(ctx, town), shelves: Stand['shelves'] = {};
    for (const r of ctx.db.townNeed.iter()) if (r.town === town.key && r.resource !== 'gold' && dealsIn(r.resource as Resource)) {
      const what = r.resource as Resource;
      shelves[what] = {have: has.town[what] + has.war[what], need: r.need, spare: Math.max(0, has.town[what] - kept[what])};
    }
    const wares = towns!.buildings[at]?.wares ?? [];
    // Out of a staple. The rows themselves, not how many: whoever looks at this is told when one changes.
    const out = (def: string): Out => {
      const r = place && wares.find(r => r.staple && r.items![def]);
      if (!r) return 'none';
      if ([...ctx.db.craft.iter()].some(c => c.work === place.work && c.recipe === r.name && c.paid)) return 'being made';
      const lacks = parts(r.from).filter(([what, n]) => !canSpare(ctx, town, {[what]: n})).map(([what]) => what);
      return lacks.length ? `waits for ${lacks.join(' and ')}` : 'none';
    };
    const goods = trade === 'fence' ? piecesOf(ctx, fenceOf(town.key)) : place ? piecesOf(ctx, stockOf(town.key)).filter(i => i.slot === place.work) : [];
    return {town: town.key, work: place?.work, stand: {trade, raw: trade === 'fence' || at === towns!.order[0], shelves, gold: Math.max(0, has.town.gold - kept.gold),
      // What those of its building wear and what it is known for, whether there is any or not; and of the hundreds of other things it makes for the shop, those that are there.
      sells: trade === 'shop' ? [...new Set([...defOf(town).units.filter(u => u.kit && offeredAt({at: u.at, also: alsoAt(u.creature)}).includes(at)).flatMap(u => u.kit!.flatMap(set => Object.values(set))),
        ...wares.filter(r => r.staple).flatMap(r => Object.keys(r.items!)), ...goods.filter(i => wares.some(r => r.items![i.def])).map(i => i.def)])] : [],
      goods, out, full: goods.length >= STOCKED,
      spare: def => place ? surplus(ctx, town.key, def, place.work) : 0}};
  }
  /** Where whoever is dealing with one of them stands, while that is near enough to go on with it. */
  function customerOf({t, c}: Me): {x: number, z: number} | undefined {
    for (const row of t.ctx.db.dealing.iter()) if (npcKey(row.trader) === c.key && row.roomId === t.roomId) {
      const who = h.characterOf(t.ctx, row.key), at = who?.health ? spot(who) : undefined;
      if (at && Math.hypot(at.x - c.body!.x, at.z - c.body!.z) <= DEAL.stay) return at;
    }
    return undefined;
  }
  /** What one of its people carries. */
  function loadOf(ctx: Context, f: Folk): Stock {
    const load = stock({gold: f.gold, wood: f.wood}), more = OTHERS.length ? ctx.db.burden.key.find(f.key) : undefined;
    if (more) load[more.resource as Resource] = more.amount;
    return load;
  }
  /** A load into the town's stores. Once there is somewhere to train soldiers, half of it
   * is put by for them, up to a raid's worth, so building never spends it all. at: the building it is brought to, made in or
   * sold in. It is there from then on, and nowhere else: what is made or dealt for in one with no room left stays there too. */
  function bank(ctx: Context, town: Town, load: Price, at?: Work): Town {
    const has = ownedBy(ctx, town), half = stock();
    for (const [what, n] of parts(load)) half[what] = n >> 1;
    const war = least(half, less(chest(ctx, town), has.war));
    return own(ctx, town, {town: less(plus(has.town, load), war), war: plus(has.war, war)}, at);
  }
  /** Whether one of a town's buildings takes in what somebody brings: one in use, with room for all of it, that is nobody's home. */
  const takesIn = (ctx: Context, town: Town, w: Work, load: Price): boolean =>
    isHall(w) || inUse(ctx, w) && !personal(ctx, w) && roomAt(w, lotsOf(ctx, town)) >= total(load);
  /** Somebody puts what they have brought down in a building, all of it or nothing, by what there is room for at that moment. When it is
   * nothing they still have it, and take it on to another. */
  function putIn(ctx: Context, town: Town, load: Price, w?: Work): boolean {
    if (w && !takesIn(ctx, town, w, load)) return false;
    bank(ctx, town, load, w);
    return true;
  }
  /** What is left somewhere that held so much, and holds it again once it has grown back, if it does. */
  function heldAt(ctx: Context, key: string, {each, again}: {each: number, again?: number}): number {
    const row = ctx.db.growth.key.find(key);
    return !row || (again && !row.left && ctx.timestamp.microsSinceUnixEpoch >= row.at) ? each : row.left;
  }
  /** What there is to pick in a building now. */
  function ripe(ctx: Context, w: Work): number {
    const grows = inUse(ctx, w) ? towns!.buildings[w.name]?.grows : undefined;
    return grows ? heldAt(ctx, w.key, grows) : 0;
  }
  /** What there is at one of the deposits round a town. */
  const leftAt = (ctx: Context, town: Town, d: TownHere['deposits'][number]) => heldAt(ctx, depositKey(town.key, d.x, d.z), towns!.deposits![d.kind]);
  /** Take up to a stroke's worth from there into somebody's hands. */
  function harvest(ctx: Context, roomId: string, hands: Hands, key: string, of: {each: number, again?: number}, resource: Resource): boolean {
    const has = heldAt(ctx, key, of), taken = Math.min(hands.room(resource), towns!.bite, has);
    if (taken <= 0) return false;
    const left = has - taken, row = {key, roomId, left, at: left || !of.again ? 0n : ctx.timestamp.microsSinceUnixEpoch + micros(of.again)};
    if (ctx.db.growth.key.find(key)) ctx.db.growth.key.update(row); else ctx.db.growth.insert(row);
    hands.gain(resource, taken);
    return true;
  }
  /** What one of a town's people has hands for: a load in all, and of what comes from fields and deposits one kind at a time. */
  function handsOf(ctx: Context, f: Folk): Hands {
    const room = towns!.load - total(loadOf(ctx, f)), held = ctx.db.burden.key.find(f.key), own = (what: Resource) => what === 'gold' || what === 'wood';
    return {
      room: what => own(what) || !held || held.resource === what ? room : 0,
      gain(what, n) {
        if (own(what)) { const now = ctx.db.folk.key.find(f.key)!; ctx.db.folk.key.update({...now, [what]: now[what as 'gold' | 'wood'] + n}); }
        else if (held) ctx.db.burden.key.update({...held, amount: held.amount + n});
        else ctx.db.burden.insert({key: f.key, roomId: f.roomId, resource: what, amount: n});
      }};
  }

  /** Somebody's blows land on some blocks, all at once. Those that take their last of it are
   * gone, and with them, only then, what they held up. */
  function hurt(ctx: Context, by: Side, hit: Iterable<[string, Iterable<number>]>, blows = 1) {
    const broken = new Map<string, {work: string, block: number}[]>(), lost = new Map<string, Lost[]>();
    const result = new Map<string, {took: number, broke: boolean}>();
    for (const [key, blocks] of hit) if (isConjured(key)) h.chip(ctx, key, blocks, blows, by.key); // nobody's
    else for (const i of blocks) {
      const work = ctx.db.townWork.key.find(key), f = work && fabricOf(ctx, key), was = f?.state[i];
      if (!work || !f || !was || !blows) continue;
      const scuff = key + '/' + i, before = ctx.db.townScuff.key.find(scuff), divisor = towns?.overburden ?? 0;
      const frame = divisor ? frameOf(ctx, work.town) : undefined, piece = frame?.piece(work.index, i);
      const score = piece ? frame!.support.above(piece) : 0;
      const hit = resisted(blows, was, score, divisor, divisor ? before?.units ?? 0 : 0);
      result.set(scuff, {took: hit.took, broke: hit.broke});
      // A hit need not remove a whole point of health. Its remaining fraction
      // stays with this block even across restart or a different attacker.
      if (hit.carry) {
        const row = {key: scuff, roomId: work.roomId, work: key, units: hit.carry};
        if (!before) ctx.db.townScuff.insert(row); else if (before.units !== hit.carry) ctx.db.townScuff.key.update(row);
      } else if (before) ctx.db.townScuff.key.delete(scuff);
      if (hit.broke) broken.set(work.town, [...broken.get(work.town) ?? [], {work: key, block: i}]);
      else if (hit.harm) {
        setBlock(ctx, work, f, i, was - hit.harm);
        lost.set(work.town, [...lost.get(work.town) ?? [], {work: key, block: i, was, now: was - hit.harm}]);
      }
    }
    for (const [town, all] of lost) harmed(ctx, town, by.key, all);
    for (const [town, blocks] of broken) fall(ctx, town, blocks, by.key);
    return result;
  }
  /** collapse, and whoever it is for answers for it: this and hurt are where a town's blocks are harmed.
   * Down with it goes whoever stood on any of it. */
  function fall(ctx: Context, key: string, broken: {work: string, block: number}[], who = '') {
    const gone: Gone[] = [];
    for (const [by, all] of collapse(ctx, key, broken, who)) {
      harmed(ctx, key, by, all);
      for (const {work, block} of all) { const b = fabricOf(ctx, work)!.blocks[block]; if (!terrainPaintOf(b.id)) gone.push({x: b.x, z: b.z, ...spanOf(b), who: by}); }
    }
    if (gone.length) h.topple(ctx, ctx.db.town.key.find(key)!.roomId, gone);
  }
  function harmed(ctx: Context, key: string, who: string, lost: Lost[]) {
    const town = ctx.db.town.key.find(key);
    if (town) h.harmed(ctx, town, who, lost);
  }
  /** Cut wood from a standing tree; how much came off. The last of it leaves a stump. */
  function chop(ctx: Context, roomId: string, x: number, z: number, most: number): number {
    const key = treeKey(roomId, x, z), row = ctx.db.felling.key.find(key), left = row?.left ?? towns!.wood.each;
    const cut = Math.min(left, most);
    if (!cut) return 0;
    if (row) ctx.db.felling.key.update({...row, left: left - cut});
    else {
      const cx = Math.floor(x / size), cz = Math.floor(z / size), s = landChunk(roomId, h.seedOf(ctx, roomId), cx, cz).surface;
      const height = s.heights[(z - cz * size) * (size + 1) + (x - cx * size)];
      ctx.db.felling.insert({key, roomId, x, z, left: left - cut, base: Math.round(height * 8) / 8});
    }
    return cut;
  }
  /** Where a swing that met nobody ends: the block or tree it meets first, at
   * the highest of its heights (strokes) that meets one. An AI's goes only for
   * its enemies' walls. The town whose block it was, if it did anything to one. */
  function struck(ctx: Context, roomId: string, by: Side, at: {x: number, z: number}, facing: {x: number, z: number},
      heights: number[], reach: number, scene: Scene): string | undefined {
    const over = scene.over;
    if (!over) return;
    if (by.sparing) {
      // A conjured block is nobody's: whoever finds one in their way breaks it, and answers to no town.
      const townOf = (hit:{work:string}) => isConjured(hit.work) ? undefined : ctx.db.town.key.find(ctx.db.townWork.key.find(hit.work)!.town);
      const target = highestWall(at,facing,heights,reach,(x,y,z)=>over.blockAt(x,y,z),(x,y,z)=>scene.world.solid(x,y,z),
        hit=>{const town=townOf(hit);return isConjured(hit.work) || !!town && atWar(towns,by.faction,town.name)});
      if(!target)return;
      hurt(ctx,by,[[target.hit.work,[target.hit.block]]]);
      return townOf(target.hit)?.name;
    }
    for (const y of heights) for (let d = 0.1; d <= reach; d += 0.1) {
      const x = at.x + facing.x * d, z = at.z + facing.z * d, hit = over.blockAt(x, y, z);
      if (hit && isConjured(hit.work)) { hurt(ctx, by, [[hit.work, [hit.block]]]); return; }
      if (hit) {
        const town = ctx.db.town.key.find(ctx.db.townWork.key.find(hit.work)!.town);
        if (by.sparing && !(town && atWar(towns, by.faction, town.name))) return;
        hurt(ctx, by, [[hit.work, [hit.block]]]);
        return town?.name;
      }
      if (!by.sparing && scene.tree(cellOf(x), cellOf(z)) && scene.world.solid(x, y, z)) {
        // What comes off is theirs, as far as they have room for it: the rest stays on the tree.
        const who = h.characterOf(ctx, by.key), hands = who && h.pocket(ctx, who);
        const cut = chop(ctx, roomId, cellOf(x), cellOf(z), hands ? Math.min(towns!.bite, hands.room('wood')) : towns!.bite);
        if (cut) hands?.gain('wood', cut);
        return;
      }
      if (scene.world.solid(x, y, z)) break;
    }
  }

  /** Blows to one block, by whoever they are put down to: an AI's do nothing but to its
   * enemies'. What it withstood of them, whether that was the last of it, and whose it was. */
  function smash(ctx: Context, by: Side, {work, block}: {work: string, block: number}, blows: number): {took: number, broke: boolean, town?: string} | undefined {
    if (isConjured(work)) return h.chip(ctx, work, [block], blows, by.key);
    const row = ctx.db.townWork.key.find(work), town = row && ctx.db.town.key.find(row.town), was = fabricOf(ctx, work)?.state[block];
    if (!was || (by.sparing && !(town && atWar(towns, by.faction, town.name)))) return undefined;
    const done = hurt(ctx, by, [[work, [block]]], blows).get(work + '/' + block);
    return done && {...done, town: town?.name};
  }

  /** Where a shot that breaks walls came down: every block that near takes its
   * blows, behind another or not. An AI's counts only against its enemies'. The towns it did anything to. */
  function breach(ctx: Context, by: Side, at: Vec, {blows, burst: r}: {blows: number, burst: number}, scene: Scene): Set<string> {
    const over = scene.over, hit = new Map<string, Set<number>>(), dealt: [string, Set<number>][] = [], harmed = new Set<string>();
    if (!over) return harmed;
    // Every quarter up, half across: no block is thinner than that.
    const n = Math.floor(r * 2), m = Math.floor(r * 4);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) for (let k = -m; k <= m; k++) {
      const x = i / 2, z = j / 2, y = k / 4;
      const b = x * x + y * y + z * z <= r * r + 1e-9 ? over.blockAt(at.x + x, at.y + y, at.z + z) : undefined;
      if (b) hit.set(b.work, (hit.get(b.work) ?? new Set()).add(b.block));
    }
    for (const [work, blocks] of hit) {
      if (isConjured(work)) { dealt.push([work, blocks]); continue; }
      const town = ctx.db.town.key.find(ctx.db.townWork.key.find(work)!.town);
      if (by.sparing && !(town && atWar(towns, by.faction, town.name))) continue;
      dealt.push([work, blocks]);
      if (town) harmed.add(town.name);
    }
    hurt(ctx, by, dealt, blows);
    return harmed;
  }

  /** A ridable that is nobody's, with nobody up: it stays where it was left, for whoever wants it. */
  const stray = (ctx: Context, key: string) => {
    const r = key.startsWith('ridable:') ? ctx.db.ridable.key.find(key.slice('ridable:'.length)) : undefined;
    return !!r?.health && !r.rider && !r.keeper && !r.home;
  };
  /** Whose mine or deposits somebody gathers at: their own town's, or for whoever is of none, any there is. */
  const digs = (ctx: Context, roomId: string, own?: Town) =>
    (towns!.outposts ? townsIn(ctx, roomId, h.seedOf(ctx, roomId)) : townsOf(h.seedOf(ctx, roomId))).filter(t => !own || t.name === own.name);
  const reaches = (b: {x: number, z: number}, x: number, z: number, reach: number) => Math.max(Math.abs(x - b.x), Math.abs(z - b.z)) <= reach;
  /** What a stroke at a tree, a mine or a deposit takes, and where: the same for everybody, one of a town's
   * people or not. Each has only so much, so whoever strokes last finds what the others left. */
  function gathers(ctx: Context, c: Actor, b: Body, task: Task, scene: Scene, hands: Hands, own?: Town): {x: number, z: number} | undefined {
    if (task.on === 'tree') {
      const {x, z} = task, room = hands.room('wood');
      const cut = room > 0 && reaches(b, x, z, TREE) && scene.tree(x, z) ? chop(ctx, c.roomId, x, z, Math.min(room, towns!.bite)) : 0;
      if (cut) hands.gain('wood', cut);
      return cut ? {x, z} : undefined;
    }
    if (task.on === 'mine') for (const {name, site: {mine: {x, z}}} of digs(ctx, c.roomId, own)) {
      const town = reaches(b, x, z, MINE) ? ctx.db.town.key.find(c.roomId + '/' + name) : undefined;
      const dug = town ? Math.max(0, Math.min(hands.room('gold'), towns!.bite, town.ore)) : 0;
      if (!dug) continue;
      ctx.db.town.key.update({...town!, ore: town!.ore - dug});
      hands.gain('gold', dug);
      return {x, z};
    }
    if (task.on === 'deposit') for (const {name, deposits} of digs(ctx, c.roomId, own)) {
      const d = deposits.find(d => d.x === task.x && d.z === task.z), of = d && towns!.deposits![d.kind];
      if (d && of && reaches(b, d.x, d.z, TREE) && harvest(ctx, c.roomId, hands, depositKey(c.roomId + '/' + name, d.x, d.z), of, of.resource)) return {x: d.x, z: d.z};
    }
    return undefined;
  }
  /** What there is to gather round somebody who is none of a town's people, and how they stand to it (aim.ts). */
  function nodes(ctx: Context, c: Actor, b: Body, scene: Scene) {
    const found: {task: Task, thing: Thing}[] = [], groundOf = (x: number, z: number) => scene.columns(x, z)?.base ?? scene.world.floor(x, z);
    const add = (task: Task, x: number, z: number, reach: number) => { if (reaches(b, x, z, reach)) found.push({task, thing: {x, z, reach, ground: groundOf(x, z)}}); };
    for (let x = Math.ceil(b.x - TREE); x <= b.x + TREE; x++) for (let z = Math.ceil(b.z - TREE); z <= b.z + TREE; z++)
      if (scene.tree(x, z)) add({on: 'tree', x, z}, x, z, TREE);
    for (const {site: {mine}, deposits} of digs(ctx, c.roomId)) {
      add({on: 'mine'}, mine.x, mine.z, MINE);
      for (const {x, z} of deposits) add({on: 'deposit', x, z}, x, z, TREE);
    }
    const closed = (k: number, j: number, h: number) => { const col = scene.columns(k, j); return shut(col, col ? col.base : scene.world.floor(k, j), scene.wall(k, j), h); };
    // Among blocks a body's y is as high as they count it, and on open ground over that.
    return {found, closed, at: {x: b.x, z: b.z, feet: scene.columns(cellOf(b.x), cellOf(b.z)) ? b.y : scene.world.feet(b)}};
  }
  /** What a stroke of theirs that way is for. */
  function near(ctx: Context, c: Actor, facing: {x: number, z: number}, scene: Scene): Task | undefined {
    if (!towns || !c.body) return undefined;
    const {found, closed, at} = nodes(ctx, c, c.body, scene);
    return found[aimed(found.map(f => f.thing), at, facing.x, facing.z, closed)]?.task;
  }
  /** Whether they can get at it from where they are. */
  function gettable(ctx: Context, c: Actor, b: Body, task: Task, scene: Scene): boolean {
    const {found, closed, at} = nodes(ctx, c, b, scene);
    return found.some(({task: t, thing}) => t.on === task.on && (!('x' in t) || 'x' in task && t.x === task.x && t.z === task.z) && gets(at, thing, closed));
  }

  /** A stroke of work (character.ts Task) by one of a town's people, if they
   * can: in reach, rested, and, for a block, with its price in stock. Whoever
   * is none of them can only gather, into what they carry (Hooks.pocket). */
  function work(ctx: Context, c: Actor, task: Task, scene: Scene): boolean {
    const now = ctx.timestamp.microsSinceUnixEpoch, b = c.body;
    const f = c.kind === 'npc' ? ctx.db.folk.key.find(c.key.slice(4)) : undefined, town = (f && ctx.db.town.key.find(f.town)) ?? undefined;
    if (!towns || !b || !c.health || now < c.readyAt || now < c.downUntil) return false;
    const face = (x: number, z: number) => {
      const d = Math.hypot(x - b.x, z - b.z) || 1, facing = {x: (x - b.x) / d, z: (z - b.z) / d};
      h.show(ctx, c, facing);
      h.delay(ctx, c, now + WORKING);
      return {fx: facing.x, fz: facing.z};
    };
    if (task.on === 'tree' || task.on === 'mine' || task.on === 'deposit') {
      // Whoever comes by it on foot may be up on something, behind something or in the middle of something else.
      const hands = f && town ? handsOf(ctx, f) : h.idle(ctx, c.key) && gettable(ctx, c, b, task, scene) ? h.pocket(ctx, c) : undefined;
      const at = hands && gathers(ctx, c, b, task, scene, hands, town);
      if (!at) return false;
      const faced = face(at.x, at.z);
      if (f) ctx.db.folk.key.update({...ctx.db.folk.key.find(f.key)!, ...faced});
      return true;
    }
    if (!f || !town) return false;
    if (task.on === 'block') {
      const row = ctx.db.townWork.key.find(task.work), fabric = row && fabricOf(ctx, task.work), i = task.block;
      if (!row || !fabric || row.town !== town.key || !(i in fabric.blocks)) return false;
      const high = (at: Node) => row.index < OUT ? at.y : feetAt(scene, c.roomId, h.seedOf(ctx, c.roomId), at);
      if (!fabric.within(i, b.x, b.z, high(b) + EYE)) return false;
      const block = fabric.blocks[i];
      if (task.clear) {   // shut in: out through its own wall
        if (!fabric.state[i]) return false;
        fall(ctx, town.key, [{work: row.key, block: i}], c.key);
      } else {
        const price = blockOf(towns, town.index, block.id);
        if (fabric.state[i] >= fabric.full[i] || buildFirst(row, fabric)(i) || !fabric.state[i] && overPit(row, fabric, ctx, h.charactersIn(ctx, c.roomId), scene)(i) || !covers(ownedBy(ctx, town).town, price)) return false;
        // Where each really stands: the height of one that hasn't moved since may be from before anything was planned there.
        const there = fabric.state[i] ? [] : h.charactersIn(ctx, c.roomId).filter(o => o.health && Math.abs(o.x - block.x) < 3 && Math.abs(o.z - block.z) < 3 &&
          fabric.meets(i, o.body?.x ?? o.x, o.body?.z ?? o.z, o.body ? scene.world.feet(o.body) : scene.world.floor(o.x, o.z), RADIUS, Math.max(BODY, o.tall ?? 0)));
        // What nobody has any more and doesn't move of itself is pushed off it first: that is this stroke.
        if (there.length && !there.every(o => stray(ctx, o.key))) return false;
        if (there.map(o => h.shove(ctx, o.key, block, scene)).some(moved => moved)) {
          ctx.db.folk.key.update({...f, ...face(block.x, block.z)});
          return true;
        }
        // Nothing goes up that would only come down again.
        const frame = fabric.state[i] ? undefined : frameOf(ctx, town.key), piece = frame?.piece(row.index, i);
        if (piece && !frame!.support.stands(piece)) return false;
        // With no way off it, as down a hole in a footing, it comes up with the block. What is over its head there comes down first.
        const under = spanOf(block), lifted = there.length ? h.lift(ctx, there.map(o => o.key), {x: block.x, z: block.z, ...under}, scene) : 'up';
        if (lifted !== 'up') {
          const over = lifted && fabric.over(block.x, block.z).filter((j: number) => fabric.state[j] && spanOf(fabric.blocks[j]).hi > under.hi)
            .sort((p: number, q: number) => spanOf(fabric.blocks[p]).lo - spanOf(fabric.blocks[q]).lo)[0];
          if (over === undefined) return false;
          fall(ctx, town.key, [{work: row.key, block: over}], c.key);
          ctx.db.folk.key.update({...f, ...face(block.x, block.z)});
          return true;
        }
        spend(ctx, town, price);
        setBlock(ctx, row, fabric, i, fabric.full[i]);
      }
      ctx.db.folk.key.update({...f, ...face(block.x, block.z)});
      return true;
    }
    if (task.on === 'call') {
      const to = call(ctx, c as Actor & {body: Body}, f, town, scene);
      if (to) ctx.db.folk.key.update({...f, ...face(to.x, to.z)});
      return !!to;
    }
    const load = loadOf(ctx, f), [here] = digs(ctx, c.roomId, town);
    if (!here) return false;
    const by = (at: Node, reach: number) => reaches(b, at.x, at.z, reach) && Math.abs(at.y - b.y) <= BODY;
    if (task.on === 'craft') return craft(ctx, c, f, town, task.place, by, face);
    if (task.on === 'crop') {
      const row = ctx.db.townWork.key.find(task.work), grows = row && inUse(ctx, row) ? towns.buildings[row.name]?.grows : undefined;
      if (!row || !grows || row.town !== town.key) return false;
      const at = roomOf(ctx, town, here, row.index, grows.room ?? '');
      if (!by(at, 2.6) || !harvest(ctx, c.roomId, handsOf(ctx, f), row.key, grows, 'food')) return false;
      ctx.db.folk.key.update({...f, ...face(at.x, at.z)});
      return true;
    }
    if (task.on === 'job') {
      // Taken up where it is offered, and paid for then and there, once.
      const row = ctx.db.hiring.key.find(f.key), unit = row && unitOf(town, row.unit), w = row && ctx.db.townWork.key.find(row.work);
      if (!row || row.until || !unit || !w || !offers(ctx, w, unit)) return false;
      const own = placeAt(ctx, ctx.db.station.key.find(f.key)), at = own ?? roomOf(ctx, town, here, w.index, '');
      // What they were to ride went to somebody else meanwhile.
      if (readyFor(ctx, town, unit, w.key) < 0) return false;
      const fee = feeOf(ctx, town, unit), set = dressed(ctx, unit, f.key);
      if (!set || !roomy(ctx, town, unit, f.key, set)) return false; // the town sees to it (graduate)
      if (!by(at, own ? 0.5 : 3.5) || !spend(ctx, town, fee, fundOf(ctx, town, unit), w)) return false;
      // The gold of it is their pay. What else it takes is used up, unless they can't learn it there after all (graduate).
      h.earns(ctx, c, fee.gold ?? 0);
      paidOut(ctx, town, f.key, w.key, usedUp(fee), fundOf(ctx, town, unit));
      ctx.db.hiring.key.update({...row, until: now + micros(unit.seconds)});
      ctx.db.folk.key.update({...f, ...face(at.x, at.z)});
      return true;
    }
    if (task.on === 'gear') {
      // Gear for another building's shelf: up into free hands where it was made, and down where it is for.
      // Both buildings have to be in use then and there: either may have come down since they set out.
      const row = ctx.db.townWork.key.find(task.work); if (!hasShelf(ctx, row) || row.town !== town.key) return false;
      const hands = loadBy(f.key), has = piecesOf(ctx, hands), down = has.filter(i => i.slot === task.work);
      const lies = has.length || total(load) || unitOf(town, f.unit)?.role !== 'worker' ? [] : piecesOf(ctx, boundAt(task.work)), to = (lies.find(i => awaited(ctx, town, i)) ?? lies[0])?.slot, up = to && hasShelf(ctx, ctx.db.townWork.key.find(to)) ? lies.filter(i => i.slot === to).slice(0, FINDS) : [];
      if (!down.length && !up.length) return false;
      const at = storesAt(ctx, town, here, row.index, row.name).find(s => by(s.low ? {...s, y: Math.min(s.y, b.y)} : s, s.cell ? 1.6 : 3.5) && handsTo(here, scene, s, b));
      if (!at) return false;
      for (const i of down) shelve(ctx, i.id, stockOf(town.key), row.key);
      for (const i of up) shelve(ctx, i.id, hands, i.slot);
      ctx.db.folk.key.update({...f, ...face(at.x, at.z)});
      return true;
    }
    // Into the hall's stores, or another building's that takes such a load.
    const store = total(load) ? storesOf(ctx, town, here, load).sort((p, q) => far(p, b) - far(q, b)).find(s => by(s.low ? {...s, y: Math.min(s.y, b.y)} : s, s.cell ? 1.6 : 3.5) && handsTo(here, scene, s, b)) : undefined;
    if (!store) return false;
    if (!putIn(ctx, town, load, ctx.db.townWork.key.find(workKey(town.key, store.work)) ?? undefined)) return false;
    if (OTHERS.length) ctx.db.burden.key.delete(f.key);
    ctx.db.folk.key.update({...f, gold: 0, wood: 0, ...face(store.x, store.z)});
    return true;
  }

  // ---- What a town has ----

  /** Feet as high as blocks count it. On open ground a body's or a place's y is over that (walk.ts), which in a town is
   * nowhere, but all round an outpost. */
  const feetAt = (scene: Scene, roomId: string, seed: number, {x, z, y}: Node) =>
    scene.columns(cellOf(x), cellOf(z)) ? y : y + groundAt(roomId, seed, cellOf(x), cellOf(z));
  /** The outpost somebody has their job at, or holds from a building there, or undefined for one of the town itself. */
  const postOf = (ctx: Context, here: TownHere, key: string): Outpost | undefined => {
    const row = here.outposts && ctx.db.posted.key.find(key), w = row && ctx.db.townWork.key.find(row.work);
    return w ? centreOf(here, w.index) : undefined;
  };

  const worksOf = (ctx: Context, town: Town) =>
    [...ctx.db.townWork.iter()].filter(w => w.town === town.key).sort((a, b) => a.index - b.index);
  /** It stands: finished once, and most of it still there. */
  const upright = (w: Work) => w.finished && w.missing * 2 < w.total;
  /** In use by the town: it stands, and it is the town's. What somebody has bought is theirs, whatever a later build says is done in such a building:
   * the town makes, keeps, sells and grows nothing there, learns nothing there and puts nobody to work there. */
  const inUse = (ctx: {db: Owning}, w: Work) => upright(w) && !bought(ctx, w.key);
  /** Whether gear may be taken from a building or put down in it, on the way from one to another: never in ruins, the hall's neither, nor in
   * somebody's home. It stays where it is until they are mended, or it is for another one (sendOn). */
  const hasShelf = (ctx: {db: Owning}, w: Work | null | undefined): w is Work => !!w && inUse(ctx, w) && !isHome(towns!, w.name);
  /** Whether something of it is to be mended. */
  const broken = (w: Work) => w.finished && !!(w.missing || w.hurt);
  const has = (works: Work[], name: string) => works.some(w => w.name === name && upright(w));
  const defOf = (town: Town) => towns!.towns[town.index];
  // Those who are called are nobody the town trains, feeds or counts: only what
  // looks somebody up by what they are finds them, as soldiers.
  const guests = new WeakMap<CalledUnit, TownUnit>();
  function guestOf(town: Town, creature: string): TownUnit | undefined {
    const u = defOf(town).called?.find(u => u.creature === creature);
    if (u && !guests.has(u)) guests.set(u, {...u, role: 'soldier', at: '', cost: {}, seconds: 0});
    return u && guests.get(u);
  }
  const unitOf = (town: Town, creature: string): TownUnit | undefined => defOf(town).units.find(u => u.creature === creature) ?? guestOf(town, creature);
  /** Whether that is one of those a raid is made of: somebody a saved town has whom its data no longer lists is not. */
  const goesOut = (town: Town, creature: string) => { const unit = unitOf(town, creature); return !!unit && marches(unit.role); };
  /** What a town has learnt. */
  const known = (ctx: Context, town: Town): Study[] =>
    (defOf(town).studies ?? []).filter(s => ctx.db.training.key.find(studyKey(town, s))?.unit === KNOWN + s.name);
  const studyKey = (town: Town, s: Study) => town.key + '/study/' + s.name;
  /** One of its people as they are with all of that. */
  const asLearnt = (ctx: Context, town: Town, creature: string): TownUnit | undefined => {
    const u = unitOf(town, creature);
    return u && studied(u, known(ctx, town));
  };
  /** What one of a town's people has with nothing the matter with them. */
  function wholeOf(ctx: Context, key: string): number | undefined {
    const f = towns && ctx.db.folk.key.find(key), town = f && ctx.db.town.key.find(f.town), unit = town && asLearnt(ctx, town, f.unit);
    return unit ? unit.health ?? 1 : undefined;
  }
  /** Whether they go for a foe at all. */
  const goesFor = (u: TownUnit) => u.role !== 'healer' && u.role !== 'folk' && !trades(u.role);
  function minds(ctx: Context, key: string): boolean {
    const f = towns && ctx.db.folk.key.find(key), town = f && ctx.db.town.key.find(f.town), unit = town && unitOf(town, f.unit);
    return !!unit && goesFor(unit);
  }
  const garrisoned = (ctx: Context, town: Town) => {
    const works = worksOf(ctx, town);
    return defOf(town).units.some(u => inArms(u.role) && u.at !== towns!.hall && has(works, u.at));
  };
  /** What the dearest of those in arms costs, but for the masters: there is one of each, and never a whole raid of them. */
  const dearest = (town: Town): Stock => greatest(...defOf(town).units.filter(u => inArms(u.role) && !u.master).map(u => u.cost));
  /** Whether what is put by pays for something and still for the dearest of those in arms, if there is room for one. With
   * townsfolk only what it is made of counts: a town without metal is no nearer to a soldier for learning nothing. */
  const affords = (town: Town, war: Stock, cost: Price, room: boolean) => {
    const next: Price = room ? dearest(town) : {};
    return covers(war, cost, towns!.folk ? Object.fromEntries(parts(cost).map(([what]) => [what, next[what] ?? 0])) : next);
  };
  /** The most a town puts by for soldiers: what the dearest raid would cost it,
   * or one of them and the dearest thing its smiths make or it could learn, or its dearest master, if that is more. */
  const chest = (ctx: Context, town: Town): Stock => {
    if (!garrisoned(ctx, town)) return stock();
    const works = worksOf(ctx, town), pieces: {cost: Price}[] = works.flatMap(w => inUse(ctx, w) ? towns!.buildings[w.name]?.forges ?? [] : []);
    for (const s of defOf(town).studies ?? []) if (!ctx.db.training.key.find(studyKey(town, s)) && works.some(w => w.name === s.at && inUse(ctx, w))) pieces.push(s);
    for (const u of defOf(town).units) { const ride = built(u); if (ride && works.some(w => w.name === u.at && inUse(ctx, w))) pieces.push(ride); }
    for (const u of defOf(town).units) if (u.master && inArms(u.role) && works.some(w => w.name === u.at && inUse(ctx, w))) pieces.push(u);
    const each = dearest(town), piece = greatest(...pieces.map(p => p.cost)), most = stock();
    for (const what of RESOURCES) most[what] = Math.max(towns!.raid.size * each[what], piece[what] && piece[what] + each[what]);
    return most;
  };
  type Spot = Node & {name: string};
  /** Where goods are put down in a building. cell: whether it is a place of its own for that (station `store`). first: whether loads go there
   * before anywhere else. out: in front of its door, for one of before with no room known in it. */
  type Store = Node & {work: number, cell: boolean, first: boolean, out: boolean, low: boolean};
  const spots = new Map<string, Layout>();
  const spotsOf = (ctx: Context, key: string): Spot[] => laidOut(ctx, key).rooms;
  /** Its places to work at, by kind, and what of the game's data they were laid out by (fittings). */
  function laidOut(ctx: Context, key: string): Layout {
    const row = ctx.db.townPlan.key.find(key);
    if (!row) return {rooms: [], stations: [], by: '', history: []};
    let s = spots.get(row.spots);
    if (!s) {
      if (spots.size >= 256) spots.clear();
      const all = JSON.parse(row.spots) as Spot[], those = (what: string) => all.filter(s => s.name.startsWith(what)).map(s => ({...s, name: s.name.slice(what.length)}));
      const history = those(FITTED).map(s => s.name);
      spots.set(row.spots, s = {rooms: all.filter(s => !s.name.startsWith(STATION) && !s.name.startsWith(FITTED)), stations: those(STATION), by: history[history.length - 1] ?? '', history});
    }
    return s;
  }
  /** Rooms and stations as a plan's row has them: in one list, the rooms first. */
  const spotsRow = (name: string, rooms: Spot[], stations: Spot[], history: string[] = [], structure?:string) => {
    const by = fittings(name,structure);
    return JSON.stringify([...rooms, ...by ? [...stations.map(s => ({...s, name: STATION + s.name})), ...[...history.filter(o => o !== by), by].map(o => ({name: FITTED + o, x: 0, z: 0, y: 0}))] : []].map(({name, x, z, y}) => ({name, x, z, y})));
  };
  /** The room of a building with this in its name, on the ground floor; without
   * one just inside its door, or failing that outside it. */
  function roomOf(ctx: Context, town: Town, here: TownHere, work: number, name: string): Node {
    const all = spotsOf(ctx, workKey(town.key, work));
    return all.find(s => s.name.includes(name) && s.y === baseOf(here, work)) ?? all[0] ?? doorOf(here, work);
  }
  /** The room of the building they were trained in that they wait in, on whichever floor it is. */
  function waitsIn(t: Turn, town: Town, unit: TownUnit): Node | undefined {
    const w = unit.waits && worksIn(t, town).find(w => w.name === unit.at && inUse(t.ctx, w) && !w.missing);
    return w ? spotsOf(t.ctx, w.key).find(s => s.name.includes(unit.waits!)) : undefined;
  }
  /** Where goods are put down in one building: its places to do so (station `store`), one each, or else the room for it. low: it
   * lies in ruins, maybe without a floor to bring them up to, so that whoever is in there may stand below it as well. */
  function storesAt(ctx: Context, town: Town, here: TownHere, work: number, name: string): Store[] {
    const key = workKey(town.key, work), w = ctx.db.townWork.key.find(key), low = !!w && !upright(w);
    const cells = laidOut(ctx, key).stations.filter(s => s.name === 'store'), first = !!towns!.buildings[name]?.storehouse;
    return (cells.length ? cells : [roomOf(ctx, town, here, work, 'stores')]).map(({x, z, y}) => ({x, z, y, work, cell: !!cells.length, first, out: !cells.length && !spotsOf(ctx, key).length, low}));
  }
  /** Where a load may go: the hall's stores, and those of any other building in use that takes all there is in it. With
   * `stores` (towns.ts) that is each with room for it, but nobody's home. */
  function storesOf(ctx: Context, town: Town, here: TownHere, load: Price): Store[] {
    const lots = towns!.stores && lotsOf(ctx, town);
    const more = worksOf(ctx, town).filter(w => {
      const b = towns!.buildings[w.name];
      return b && !isHall(w) && (b.takes || lots && !personal(ctx, w)) && inUse(ctx, w) && (!b.takes || parts(load).every(([what]) => b.takes!.includes(what))) && (!lots || roomAt(w, lots) >= total(load));
    });
    return [{index: hallWork(here), name: towns!.hall}, ...more].flatMap(({index, name}) => storesAt(ctx, town, here, index, name));
  }
  /** Whether something can be put down there from here: only by who has come into the building, on the same floor, with nothing between
   * them and the place at the height of their chest. Never over a wall or through a door that is built shut. */
  function handsTo(here: TownHere, {world}: Scene, to: Node & {work: number, out?: boolean, low?: boolean}, at: Node): boolean {
    if (to.low ? at.y - to.y >= 1 : Math.abs(at.y - to.y) >= 1) return false;
    const x = cellOf(at.x), z = cellOf(at.z), o = outpostOf(here, to.work);
    if (!to.out && !(o ? roundOut(o, 0)(x, z) : here.worksAt(x, z).includes(to.work))) return false;
    const [tx, tz] = [cellOf(to.x), cellOf(to.z)], dx = tx - at.x, dz = tz - at.z, n = Math.ceil(Math.hypot(dx, dz) * 10);
    const chest = world.feet({x: at.x, z: at.z, y: at.y, vy: 0, crouch: false}) + BODY * 0.55;
    for (let i = 1; i < n; i++) {
      const px = at.x + dx * i / n, pz = at.z + dz * i / n;
      if (cellOf(px) === tx && cellOf(pz) === tz) break; // what may stand on the place itself is no wall
      if (world.solid(px, chest, pz)) return false;
    }
    return true;
  }
  /** The same for who walks to it and will stand in the middle of that cell. */
  const handsFrom = (m: Me, to: Node & {work: number, out?: boolean, low?: boolean}, n: Node) => handsTo(m.here, m.t.scene, to, {x: cellOf(n.x), z: cellOf(n.z), y: n.y});
  /** The places on a building's lookout, those with the most to see first (masonry.ts outlooks).
   * out: on the walk of a piece of the wall, to look out this way. */
  const posts = new WeakMap<Fabric, Node[]>();
  function postsOf(ctx: Context, here: TownHere, work: Work, out?: {x: number, z: number}): Node[] {
    const f = fabricOf(ctx, work.key), named = f ? spotsOf(ctx, work.key) : [];
    const at = out ? named.find(s => s.y > baseOf(here, work.index)) : named.find(s => s.name.includes('lookout'));
    if (!f || !at) return [];
    let all = posts.get(f);
    if (!all) posts.set(f, all = outlooks(f, spanOf, at, baseOf(here, work.index), AIMS, undefined, out));
    return all;
  }
  /** The road cell in front of a building. */
  const doorOf = (here: TownHere, work: number): Node => {
    const out = outpostOf(here, work || hallWork(here));
    if (out) { // on a stair, halfway up it; on open ground 0 as everywhere
      const {doorX: x, doorZ: z} = out;
      return {x, z, y: (here.raised!(x, z) ?? 0) + (here.paved!(x, z) === Infinity ? 0.5 : 0)};
    }
    const w = here.plan.works[work], at = w?.front ?? here.plan.muster;
    return {x: here.site.x + at.x, z: here.site.z + at.z, y: here.site.base};
  };

  // ---- Founding, and an end ----

  /** Each town of a room as anybody may know it (index.ts townsInMyRoom). */
  function standings(ctx: {db: Reading & Stocked}, roomId: string) {
    if (!towns) return [];
    const works = [...ctx.db.townWork.iter()].filter(w => w.roomId === roomId), folk = [...ctx.db.folk.iter()].filter(f => f.roomId === roomId);
    return [...ctx.db.town.iter()].filter(t => t.roomId === roomId).sort((a, b) => a.index - b.index).map(town => {
      const has = ownedBy(ctx, town);
      const def = towns!.towns[town.index], all = works.filter(w => w.town === town.key), own = all.filter(w => w.index < OUT), mine = folk.filter(f => f.town === town.key && !guestOf(town, f.unit));
      const role = (f: Folk) => def?.units.find(u => u.creature === f.unit)?.role ?? 'worker';
      const soldiers = mine.filter(f => inArms(role(f))), idle = mine.filter(f => role(f) === 'folk'); // healers too
      const seed = parseInt(town.plan), today = townsOf(seed).find(t => t.index === town.index), here = today && laidAs(seed, today, town);
      const todo = all.filter(w => !w.finished).sort((a, b) => a.index - b.index)[0];
      return {key: town.key, name: town.name, label: def?.label ?? town.name,
        x: here ? here.site.x + (here.site.size >> 1) : 0, z: here ? here.site.z + (here.site.size >> 1) : 0,
        gold: has.town.gold, wood: has.town.wood, warGold: has.war.gold, warWood: has.war.wood,
        workers: mine.length - soldiers.length - idle.length, soldiers: soldiers.length, away: soldiers.filter(f => f.raid).length, raids: town.raids,
        built: own.filter(w => w.finished).length, works: here?.plan.works.length ?? 0,
        building: todo ? towns!.buildings[todo.name]?.label ?? todo.name : '',
        missing: all.reduce((n, w) => n + w.missing, 0), hurt: all.reduce((n, w) => n + w.hurt, 0)};
    });
  }

  /** What each has of everything but gold and wood, which are in `standings`; nothing in a game without `folk`. */
  function stores(ctx: {db: Reading & Stocked}, roomId: string) {
    if (!towns?.folk) return [];
    return [...ctx.db.town.iter()].filter(t => t.roomId === roomId).sort((a, b) => a.index - b.index).flatMap(town => {
      const has = ownedBy(ctx, town);
      return OTHERS.map(resource => ({key: stockKey(town.key, resource), town: town.key, resource, amount: has.town[resource], war: has.war[resource]}));
    });
  }

  /** Where somebody from outside comes in: at the town they have the highest score with that has anybody left
   * or is still to be founded, by lot among equals. Inside its front gate if they can be there, else by another
   * gate or out in the open round it: on the ground, clear of everybody, out of sight of all who are after
   * them, and with a way to its gates. If there is no such place, by the next town; undefined if by none.
   * scene: with the ground nobody has loaded too. free: whether they would have room there. */
  function arrival(ctx: Context, roomId: string, who: {key: string, faction: string}, scene: Scene, score: (town: string) => number,
      free: (at: Node) => boolean): Node | undefined {
    if (!towns) return undefined;
    const {columns, solid, slopes} = scene, ground: Ground = {columns, solid, slopes}, feud = h.feudIn(ctx, roomId);
    const folk = [...ctx.db.folk.iter()].filter(f => f.roomId === roomId && ctx.db.npc.key.find(f.key)?.health);
    const able = townsIn(ctx, roomId, h.seedOf(ctx, roomId)).filter(({name}) => {
      const row = ctx.db.town.key.find(roomId + '/' + name);
      return !row?.born || folk.some(f => f.town === row.key);
    });
    const foes = h.charactersIn(ctx, roomId).filter(c => c.health && relation(c, who, feud) === 'foe');
    const footed = (x: number, z: number): Node | undefined => {
      if (solid(x, z) || (!columns(x, z) && slopes?.(x, z)?.steep)) return undefined;
      const y = reseat(columns, x, z, 0), on = standAt(ground, x, z, y);
      return on !== undefined && Math.abs(on - y) < 0.1 ? {x, z, y} : undefined;
    };
    const spent = {looked: 0};
    for (const {site, plan} of ranked(able, t => score(t.name), () => ctx.random())) {
      const at = (c: {x: number, z: number}) => ({x: site.x + c.x, z: site.z + c.z}), gates = plan.gates.length ? plan.gates.map(g => at(g.out)) : [at(plan.muster)];
      const goals = gates.flatMap(g => footed(g.x, g.z) ?? []), mid = {x: site.x + site.size / 2, z: site.z + site.size / 2};
      if (!goals.length) continue;
      const front = Math.atan2(gates[0].z - mid.z, gates[0].x - mid.x), off = site.size / 2 + UNSEEN + 4;
      const round = Array.from({length: 16}, (_, i) => front + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * Math.PI / 8)
        .map(a => ({x: Math.round(mid.x + Math.cos(a) * off), z: Math.round(mid.z + Math.sin(a) * off)}));
      for (const spot of [at(plan.muster), ...plan.gates.flatMap(g => [at(g.in), at(g.out)]), ...round]) {
        const place = around(spot, 6, (x, z) => {
          if (foes.some(c => Math.hypot(c.x - x, c.z - z) <= UNSEEN)) return undefined;
          const n = footed(x, z);
          return n && free(n) ? n : undefined;
        });
        if (place && spent.looked < ARRIVING && findPath(ground, place, goals, {budget: ARRIVING / 4, spent})) return place;
      }
    }
    return undefined;
  }
  /** A place outside each town's front gate, off the road and out of the way of who goes through it. */
  function byGates(ctx: Context, roomId: string): {town: string, x: number, z: number}[] {
    return !towns ? [] : townsIn(ctx, roomId, h.seedOf(ctx, roomId)).flatMap(({name, site, plan}) => {
      const gate = plan.gates[0];
      if (!gate) return [];
      const dx = Math.sign(Math.round(gate.out.x - gate.in.x)), dz = Math.sign(Math.round(gate.out.z - gate.in.z));
      return [{town: name, x: Math.round(site.x + gate.out.x) + dx * 5 - dz * 5, z: Math.round(site.z + gate.out.z) + dz * 5 + dx * 5}];
    });
  }
  /** The first cell round a place that will do, the nearest rings first. */
  function around(at: {x: number, z: number}, most: number, will: (x: number, z: number) => Node | undefined): Node | undefined {
    for (let r = 0; r <= most; r++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
      const n = Math.max(Math.abs(dx), Math.abs(dz)) === r ? will(at.x + dx, at.z + dz) : undefined;
      if (n) return n;
    }
    return undefined;
  }

  /** Everything of a room's towns, or of one of them. */
  function clear(ctx: Context, roomId: string, town?: string) {
    // By the town each row names, whatever its key does and whatever the pack has now: a bed goes also when whoever had it is long gone.
    for (const table of ['home', 'homeOwner', 'homeGround', 'workStock', 'craft', 'paidFor'] as const) for (const row of [...ctx.db[table].iter()])
      if (row.roomId === roomId && (!town || row.town === town)) ctx.db[table].key.delete(row.key);
    // What anybody had put away in its homes is theirs and not the town's: it lies there, as what they carry does. In a fresh room there is nothing.
    for (const i of keptAll(ctx, roomId, town)) if (town) h.lay(ctx, i.id, roomId, i); else h.unmake(ctx, i.id);
    if (!towns) return;
    for (const f of [...ctx.db.folk.iter()]) if (f.roomId === roomId && (!town || f.town === town)) h.dropNpc(ctx, f.key);
    for (const table of ['town', 'townWork', 'townPlan', 'townSite', 'townBlocks', 'townScuff', 'training', 'felling', 'townStock', 'growth', 'townFall', 'townDent', 'outpost', 'lot', 'posted', 'station', 'townNeed', 'townSpare', 'facility', 'career'] as const) {
      if (town && table === 'felling') continue; // no town's own
      const rows = ctx.db[table] as unknown as {iter(): Iterable<{key: string, roomId: string}>, key: {delete(key: string): boolean}};
      for (const row of [...rows.iter()])
        if (row.roomId === roomId && (!town || row.key === town || row.key.startsWith(town + '/'))) rows.key.delete(row.key);
    }
    // What it had made goes with it, whoever that was put by for.
    if (OTHERS.length) for (const i of [...ctx.db.item.iter()])
      if (i.roomId === roomId && (town ? i.owner === stockOf(town) || i.owner === fenceOf(town) || i.owner.startsWith(boundAt(town + '/')) : /^(stock|fence|aside|bound|load):/.test(i.owner))) h.unmake(ctx, i.id);
  }
  /** What something is worth in gold, in hundredths: undefined if any of it can't be weighed in gold. */
  const worthOf = (price: Price): number | undefined => parts(price).reduce<number | undefined>((sum, [what, n]) => {
    const each = h.worth(what);
    return sum === undefined || each === undefined ? undefined : sum + n * each;
  }, 0);
  /** A home keeps what its ground came to when that was paid, for whoever buys it one day (onSale). */
  function grounded(ctx: Context, town: Town, index: number, name: string, price: Price) {
    const worth = isHome(towns!, name) ? worthOf(price) : undefined, key = workKey(town.key, index);
    if (worth === undefined) return;
    ctx.db.homeGround.key.delete(key);
    ctx.db.homeGround.insert({key, roomId: town.roomId, town: town.key, worth});
  }
  /** Lay out one work: its blocks are known from now on, and none of them stands yet. */
  function open(ctx: Context, town: Town, here: TownHere, seed: number, index: number, standing: boolean): Town {
    layDown(ctx, town, index, here.plan.works[index].name, raisedAt(here, index), standing);
    const next = {...town, next: index + 1, plan: footing(seed, here, index + 1)!};
    ctx.db.town.key.update(next);
    return next;
  }
  function layDown(ctx: Context, town: Town, index: number, name: string, raised: Raised | undefined, standing: boolean, structure?:string) {
    const {roomId} = town, key = workKey(town.key, index), total = raised?.cubes.length ?? 0;
    const cubes = raised?.cubes ?? [], full = cubes.map(c => blockOf(towns!, town.index, c.id).hits.toString(36)).join('');
    const span = (of: 'x' | 'z') => cubes.reduce(([a, b], c) => [Math.min(a, c[of]), Math.max(b, c[of])], [Infinity, -Infinity]);
    const [minX, maxX] = span('x'), [minZ, maxZ] = span('z');
    if (total) ctx.db.townSite.insert({key, roomId, town: town.key, name, index, minX, minZ, maxX, maxZ, sections: Math.ceil(total / SECTION)});
    ctx.db.townPlan.insert({key, roomId, blocks: packBlocks(cubes), full,
      spots: spotsRow(name, raised?.spots ?? [], raised?.stations ?? [],[],structure)});
    ctx.db.townWork.insert({key, roomId, town: town.key, index, name, total,
      missing: standing ? 0 : total, hurt: 0, stamp: later(ctx, 0n), finished: standing || !total});
    if (standing) {
      for (let s = 0; s * SECTION < total; s++)
        ctx.db.townBlocks.insert({key: key + '/' + s, roomId, work: key, section: s, state: full.slice(s * SECTION, (s + 1) * SECTION)});
    }
  }
  /** A building saved before a ground storey had floor blocks of its own gets
   * them, as raise() lays them: before all its others, its town's paint over
   * them. Every block it had keeps what it was, missing, damaged or whole. The
   * floor was drawn then without being built: all of it in a finished building,
   * else as much more of it as of the blocks that stood, until a quarter of
   * them did. What was drawn is there now, whole, and nobody pays for it. The
   * rest is still to be laid, like any block. */
  function floored(ctx: Context, town: Town, here: TownHere, work: Work) {
    const old = fabricOf(ctx, work.key), site = ctx.db.townSite.key.find(work.key), plan = ctx.db.townPlan.key.find(work.key);
    const laid = here.plan.works[work.index], set = towns!.tilesets[towns!.structures[laid?.structure]?.tileset];
    if (!old || !site || !plan || !set) return; // a road is all floor
    const {minX, maxX, minZ, maxZ} = site, y = old.blocks.reduce((low, b) => Math.min(low, b.y), Infinity);
    if (old.blocks.some(b => b.y === y && shapeOf(b.id)!.shape === 'floor')) return;
    const id = towns!.towns[town.index].paint?.[set.floor] ?? set.floor, {hits} = blockOf(towns!, town.index, id);
    const wide = maxX - minX + 1, cells = wide * (maxZ - minZ + 1);
    const drawn = work.finished ? cells : Math.min(cells, Math.floor(4 * cells * (work.total - work.missing) / work.total));
    const own = (c: {x: number, z: number}) => ({x: c.x - here.site.x, z: c.z - here.site.z});
    const all = Array.from({length: cells}, (_, i) => ({block: {id, x: minX + i % wide, y, z: minZ + Math.floor(i / wide), turns: laid.turns}, full: hits, now: i < drawn ? hits : 0}))
      .sort((a, b) => along(set.tileSize, own(a.block), own(b.block)))
      .concat(old.blocks.map((block, i) => ({block, full: old.full[i], now: old.state[i]})));
    const next = new Fabric(all.map(a => a.block), Uint8Array.from(all, a => a.full), spanOf, terrainPaintOf);
    all.forEach((a, i) => next.set(i, a.now));
    // A migrated old plan prepends new floors, changing every block index.
    // A fractional scratch belongs to the old indices, not to the new ones.
    for (const r of [...ctx.db.townScuff.iter()]) if (r.work === work.key) ctx.db.townScuff.key.delete(r.key);
    ctx.db.townPlan.key.update({...plan, blocks: packBlocks(next.blocks), full: all.map(a => a.full.toString(36)).join('')});
    ctx.db.townSite.key.update({...site, sections: next.sections});
    for (let section = 0; section < next.sections; section++) {
      const key = work.key + '/' + section, value = {key, roomId: work.roomId, work: work.key, section, state: next.text(section)};
      if (ctx.db.townBlocks.key.find(key)) ctx.db.townBlocks.key.update(value); else ctx.db.townBlocks.insert(value);
    }
    next.stamp = later(ctx, work.stamp);
    fabrics.set(work.key, next);
    ctx.db.townWork.key.update({...work, ...next.tally(), total: all.length, stamp: next.stamp});
  }
  // Towns whose saved blocks this server has seen to be objects it still has.
  const sound = new Set<string>();
  const stands = (ctx: Context, town: Town, here: TownHere) => {
    const key = town.key + ' ' + town.plan;
    if (sound.has(key)) return true;
    const works = [...ctx.db.townWork.iter()].filter(w => w.town === town.key && w.total);
    if (works.some(w => !fabricOf(ctx, w.key))) return false;
    for (const w of works) floored(ctx, town, here, w);
    if (sound.size >= 1024) sound.clear();
    sound.add(key);
    return true;
  };
  /** The town rows a room should have. One that is missing is founded. One begun
   * by an order the game had before goes on by today's, with all it has. One that
   * no longer lies as the data has it (footing) is founded again, on its own. */
  function found(ctx: Context, roomId: string, seed: number): Town[] {
    const rows = [...ctx.db.town.iter()].filter(t => t.roomId === roomId), sites = townsOf(seed);
    const kept = rows.flatMap(row => {
      const today = sites.find(t => t.name === row.name && t.index === row.index), here = today && laidAs(seed, today, row);
      if (!here || !stands(ctx, row, here)) return [];
      const town = {...row, plan: footing(seed, here, row.next)!};
      if (town.plan !== row.plan) ctx.db.town.key.update(town);
      return [town];
    });
    if (kept.length < rows.length || kept.length < sites.length) {
      for (const row of rows) if (!kept.some(k => k.key === row.key)) clear(ctx, roomId, row.key);
      const now = ctx.timestamp.microsSinceUnixEpoch;
      for (const here of sites) if (!kept.some(t => t.index === here.index)) {
        // Its ground and forest start whole, whatever stood there before.
        for (const f of [...ctx.db.felling.iter()]) if (f.roomId === roomId && here.keeps(f.x, f.z, 0)) ctx.db.felling.key.delete(f.key);
        kept.push(ctx.db.town.insert({key: roomId + '/' + here.name, roomId, index: here.index, name: here.name,
          gold: towns!.start.gold ?? 0, wood: towns!.start.wood ?? 0, warGold: 0, warWood: 0, ore: towns!.gold.each, next: 0, born: 0, raids: 0,
          raidAt: now + micros(towns!.raid.first), raidUntil: 0n, nextAt: now, plan: footing(seed, here, 0)!}));
      }
    }
    return kept.sort((a, b) => a.index - b.index);
  }

  // ---- One turn ----

  /** What one turn knows of the room, read once. */
  /** shown: by a spell of their side (index.ts sightIn). */
  type Foe = Target & {shown: boolean};
  interface Turn {
    ctx: Context; roomId: string; now: bigint; seed: number; scene: Scene; ground: Ground;
    here: TownHere[]; people: Actor[]; watchers: Actor[]; folk: Folk[];
    spent: {looked: number, cut?: boolean};
    trials: Trials;
    queue: Set<string>;  // who has yet to look for a way that may take a skill
    course: Course;      // what those are flown over: as the ground was when the turn began
    opened: boolean;     // a work was laid out: one a turn, it takes a while
    foes: Map<string, Foe[]>;
    sight?: Sight;
    overrun: Map<string, boolean>; // of each town, whether it is (overrun)
    about: Map<string, number>; // and how many foes are in it or near it (foesAbout)
    harmless?: Set<string>; // those of any town who go after nobody (threatsTo)
    hurt: Map<string, Actor[]>; // of each faction, who is
    works: Map<string, Work[]>;
    watch: Map<string, Map<string, Watch>>;
    calls: Map<string, Map<string, Call>>; // of each town, who of those who hold it is wanted where
    still?: Map<number, Stander[]>; // who stands where (standersIn)
    changed?: bigint; // when a block of any town's last came or went (changedAt)
    makes: Map<string, Makes>; // of each town, what it is short of that it makes (makesOf)
    onWay?: Map<string, ReturnType<typeof piecesOf>>; // of each town, what is on its way to another shelf (onWay)
    beds?: Map<string, Map<string, number[]>>; // of each town, those of each of its works that somebody can sleep in (bedsOf)
  }
  /** Somebody on a cell, and their town if they have one (standersIn). */
  interface Stander {key: string; y: number; town: string}
  /** Whose watch it is: the work they look out from, the places there, and which
   * of those have a floor now. stays: also while the rest go out on a raid, and
   * whatever goes on below; on the wall nobody does. shun: what who finds no way up
   * there leaves alone for a while: any lookout, or this piece of the wall, and that for everybody. */
  interface Watch {work: string; posts: Node[]; open: number[]; stays: boolean; shun: string}
  /** Its works, as this turn has them. An outpost begun in this very turn is not among them: where that lies is known
   * from the next one on (here, townsIn). */
  const worksIn = (t: Turn, town: Town) => {
    let w = t.works.get(town.key);
    if (!w) {
      const here = t.here.find(o => o.index === town.index);
      t.works.set(town.key, w = worksOf(t.ctx, town).filter(w => w.index < OUT || !!here && !!outpostOf(here, w.index)));
    }
    return w;
  };
  /** Who of a town keeps watch, by their key: of its archers who are at home
   * those who shoot farthest, as many as its lookouts and then its wall take and
   * have places for, each at the one they are at already if they can be. Worked out afresh each turn: when one falls or
   * a lookout does, that is all there is to change. */
  function watchOf(t: Turn, town: Town, here: TownHere): Map<string, Watch> {
    let out = t.watch.get(town.key);
    if (out) return out;
    t.watch.set(town.key, out = new Map());
    const {ctx} = t, works = worksIn(t, town);
    const place = (w: Work, most: number, side?: {x: number, z: number}) => {
      const f = fabricOf(ctx, w.key), posts = postsOf(ctx, here, w, side);
      const open = posts.map((_, i) => i).filter(i => f!.spansAt(posts[i].x, posts[i].z).some(s => Math.abs(topOf(s, posts[i].x, posts[i].z) - posts[i].y) < 0.1));
      return {work: w.key, posts, open, left: Math.min(most, open.length), stays: !side, shun: side ? WALL + w.key : 'watch'};
    };
    const places = works.filter(w => towns!.buildings[w.name]?.watch && inUse(ctx, w)).map(w => place(w, towns!.buildings[w.name].watch!)).filter(p => p.left);
    // One on each piece of the wall, and round again while there are more of them than pieces.
    const up = new Map(works.map(w => [w.index, w])), shun = new Map(t.folk.filter(f => f.town === town.key).map(f => [f.key, left(t, ctx.db.folk.key.find(f.key)?.shun ?? '').map(o => o.goal)]));
    // A piece one of them found no way up to is left to nobody for a while. Not on the word of
    // who found none to another either: it is they who are cut off, on what is left of a walk, say.
    const shut = (w: Work) => [...shun.values()].some(s => s.includes(WALL + w.key) && !s.some(g => g.includes('#') && blockIn(g).work !== w.key));
    // Those with nowhere left to stand don't count, however little of them is gone.
    const standing = (i: number) => up.has(i) && upright(up.get(i)!);
    const walls = [...wallWatch(towns!, here.plan, standing), ...towns!.ring?.watch ? lookoutsOf(here).map(({n, out}) => ({work: hallAt(n), out})).filter(p => standing(p.work)) : []].filter(p => !shut(up.get(p.work)!))
      .map(({work, out}) => place(up.get(work)!, 0, out)).filter(p => p.open.length);
    for (let left = towns!.ring?.watch ?? 0, on = true; on && left;) {
      on = false;
      for (const p of walls) if (left && p.left < p.open.length) { p.left++; left--; on = true; }
    }
    const lists = [places, walls.filter(p => p.left)];
    if (!lists.some(p => p.length)) return out;
    const home = atHome(here); // not still on the way back from the others' town
    const able = t.folk.filter(f => f.town === town.key).flatMap(o => {
      const f = ctx.db.folk.key.find(o.key), unit = f && unitOf(town, f.unit), c = f && h.characterOf(ctx, npcKey(f.key));
      if (!c?.health || !unit || !marches(unit.role) || guestOf(town, f!.unit) || unit.rides || f!.raid || towns!.folk && ctx.db.hiring.key.find(f!.key) || blocked(t, f!, 'watch') || h.breaks(ctx, c) || !home(c.x, c.z)) return [];
      const reach = h.shoots(ctx, c), at = f!.job === 'watch' ? f!.at.split('#')[0] : '';
      return reach ? [{key: f!.key, reach, at, waits: !!unit!.waits}] : [];
    });
    // The lookouts first; whoever has a room to wait in goes on doing that while there is only the wall to stand on.
    for (const [i, list] of lists.entries()) {
      const there = (a: {at: string}) => +list.some(p => p.work === a.at);
      const best = able.filter(a => !out!.has(a.key) && !(i && a.waits)).sort((a, b) => b.reach - a.reach || there(b) - there(a) || (a.key < b.key ? -1 : 1)).slice(0, list.reduce((n, p) => n + p.left, 0));
      for (const same of [true, false]) for (const p of list) for (const a of best)
        if (p.left > 0 && !out.has(a.key) && (!same || a.at === p.work) && !shun.get(a.key)?.includes(WALL + p.work)) { out.set(a.key, p); p.left--; }
    }
    return out;
  }

  function turn(ctx: Context, roomId: string, scene: Scene) {
    if (!towns) return;
    const seed = h.seedOf(ctx, roomId), now = ctx.timestamp.microsSinceUnixEpoch;
    const rows = found(ctx, roomId, seed);
    dismiss(ctx, roomId, now);
    if (heavy) for (const {key} of rows) if (ctx.db.townFall.key.find(key)) fall(ctx, key, []);
    const alive = [...ctx.db.folk.iter()].filter(f => f.roomId === roomId && ctx.db.npc.key.find(f.key)?.health)
      .sort((a, b) => a.key < b.key ? -1 : 1).filter(f => {
        const known = rows.some(r => r.key === f.town && unitOf(r, f.unit));
        if (!known) h.dropNpc(ctx, f.key); // the game has no such people any more
        return known;
      });
    const due = alive.filter(f => now >= f.nextAt), ready = rows.filter(t => now >= t.nextAt);
    if (!due.length && !ready.length) return;
    const people = h.charactersIn(ctx, roomId).filter(c => c.health);
    const t: Turn = {ctx, roomId, now, seed, scene, ground: {columns: scene.columns, solid: scene.solid, slopes: scene.slopes}, here: townsIn(ctx, roomId, seed), people,
      watchers: people.filter(c => c.kind === 'player'), folk: alive, spent: {looked: 0}, trials: trialsIn(roomId, now), queue: queueIn(roomId), course: settled(scene), opened: false, foes: new Map(), overrun: new Map(), about: new Map(), hurt: new Map(), works: new Map(), watch: new Map(), calls: new Map(), makes: new Map()};
    for (const town of ready) manage(t, town);
    // The town may just have called them out or home: go by what stands now.
    // Who has waited to look for a way that may take a skill goes first, so nobody waits for good.
    const {queue} = t;
    for (const key of queue) if (!alive.some(f => f.key === key)) queue.delete(key);
    if (queue.size) { const place = new Map([...queue].map((key, i) => [key, i])), at = (f: Folk) => place.get(f.key) ?? place.size; due.sort((a, b) => at(a) - at(b)); }
    // An escort goes after whoever it looks after. One who has waited to look for a way keeps its place, like anybody who has.
    for (const {key} of towns.folk ? inStep(due, f => queue.has(f.key) ? undefined : ctx.db.minding.key.find(f.key)?.who, f => npcKey(f.key)) : due) {
      const f = ctx.db.folk.key.find(key);
      if (f) { act(t, f); keepStep(ctx, key); }
    }
  }
  /** An escort has its turn when whoever it looks after has theirs, so how far it is from them is no matter of which turn of the second
   * either began on. It is never early, and comes to that by a little a turn (SLIP), when it is given somebody or their second has moved:
   * however often that is, it has nearly a turn a second. Near a player everybody has every turn, and there is nothing to wait for.
   * Nor does it wait while either of them makes way for somebody. With nobody to look after its own second goes on as it is. */
  function keepStep(ctx: Context, key: string) {
    const who = towns!.folk && ctx.db.minding.key.find(key)?.who, ward = who ? ctx.db.folk.key.find(who.slice(npcKey('').length)) : undefined;
    const f = ward && ctx.db.folk.key.find(key);
    if (!f || f.job === ASIDE || ward.job === ASIDE || !ctx.db.npc.key.find(ward.key)?.health || ctx.db.watched.key.find(key) || ctx.db.watched.key.find(ward.key)) return;
    const late = lateBy(f.nextAt, ward.nextAt, SECOND, SLIP);
    if (late) ctx.db.folk.key.update({...f, nextAt: f.nextAt + late});
  }

  /** The first day of a town on land left as it is: its hall, then as much along its roads as it begins with, all of it standing already.
   * One building a turn. True until that is there, or all there is room for. */
  function firstDay(t: Turn, town: Town, here: TownHere): boolean {
    const {ctx, roomId, seed} = t, works = worksIn(t, town);
    if (t.opened) return true;
    const stand = (o: LotRow) => {
      layDown(ctx, town, hallAt(o.n), o.name, raiseLot(roomId, seed, here, o), true, isPlot(o) ? structureAt(o) : undefined);
      t.opened = true;
      frames.delete(town.key);
      t.works.delete(town.key);
    };
    if (!hallOf(here)) {
      rooms.delete(town.key); fulls.delete(town.key); homeless.delete(town.key); // of a room that was there before
      const hall = hallFor(roomId, seed, here);
      if (!hall) return true; // no ground for it anywhere: there will be no such town
      ctx.db.lot.insert({key: town.key + '/' + hallAt(hall.n), roomId, town: town.key, ...hall});
      stand(hall);
      return true;
    }
    // Next the line of its wall, if there is to be one, with the roads out through that. Those lie there from the start, the wall it builds in its order.
    if (towns!.ring?.land && works.length === 1 && !here.outposts!.some(o => o.name === RING)) {
      let look = lines.get(town.key);
      if (!look) lines.set(town.key, look = {seeking: seekingWall(roomId, seed, here), done: false});
      if (!look.done) {
        const rows = some(look.seeking, FOUNDING);
        if (!rows) return true;
        look.done = true;
        for (const row of rows.value) ctx.db.lot.insert({key: town.key + '/' + hallAt(row.n), roomId, town: town.key, ...row});
        return true;
      }
    }
    for (const o of here.outposts!) if (o.name !== RING && !works.some(w => w.index === hallAt(o.n))) { stand(o as LotRow); if (!isStreet(o.name)) return true; }
    if (t.opened) return true;
    if (planOf(town, here).begun >= towns!.start.built || ctx.db.training.key.find(plotKey(town))?.unit === SCOUT + 'none') return t.opened;
    grow(t, town, here, works, n => has(works, n), true, () => true);
    return true;
  }
  /** Once a second: what the town as a whole does next. */
  function manage(t: Turn, was: Town) {
    const {ctx, now} = t, here = t.here.find(o => o.index === was.index);
    if (!here || !towns) return;
    let town = was;
    const save = (change: Partial<Town>) => { town = {...town, ...change}; ctx.db.town.key.update(town); };
    if (here.natural && !town.born && firstDay(t, town, here)) return;
    if (town.next < Math.min(towns.start.built, here.plan.works.length)) { // the first day
      if (t.opened) return;
      t.opened = true;
      open(ctx, town, here, t.seed, town.next, true);
      return;
    }
    const units = defOf(town).units, worker = units.find(u => u.role === 'worker')!, folk = units.find(u => u.role === 'folk');
    if (!town.born) {
      if (folk && bedded) town = settlers(t, town, here, folk, worker);
      else {
        for (let i = 0; folk && i < towns.folk!.start; i++) town = arrive(t, town, here, folk, 0);
        for (let i = 0; i < towns.start.workers; i++) town = arrive(t, town, here, worker, 0);
      }
      save({nextAt: now + SECOND});
      return;
    }
    save({nextAt: now + SECOND});
    const works = worksIn(t, town);
    // Those whose training is over. With the place they learn at or a building
    // they need in ruins, they wait for it, paid for already.
    // A town begun before the game had such a building does without until its own has once stood.
    const met = (n: string) => metBy(here, works, n);
    const canLearn = (u: TownUnit, w: Work) => (inUse(ctx, w) || (u.role === 'folk' && isHall(w))) && (u.needs ?? []).every(met);
    converted(t, town, here, works);
    crossOut(ctx, town);
    if (folk) town = graduate(t, town, here, works, canLearn);
    const all = t.folk.filter(f => f.town === town.key), mine = all.filter(f => !guestOf(town, f.unit));
    const rows = [...ctx.db.training.iter()].filter(r => r.town === town.key), learning = rows.filter(isRaised);
    const inTraining: typeof rows = [], held = new Set<string>();
    // How many there are of each, those in training too: kept up as they arrive and
    // begin below, so that everything decided in this look goes by the same numbers.
    const numbers = new Map<string, number>(), add = (creature: string) => numbers.set(creature, count(creature) + 1);
    const count = (creature: string) => numbers.get(creature) ?? 0;
    for (const f of mine) add(f.unit);
    const fresh: Folk[] = []; // whoever comes in this look, whom `mine` knows nothing of
    for (const r of learning) {
      const unit = unitOf(town, r.unit), place = works.find(w => w.key === r.key);
      // Somebody raised for a bed comes out while any is free, whatever has become of the home they grew up in, and waits while none is.
      const grown = bedded && unit?.role === 'folk' ? mine.length + fresh.length < bedsFor(bedsOf(t, town, here, works)) : !unit || !place || canLearn(unit, place);
      if (!grown || unit?.role === 'folk' && place && beset(t, town, here, place)) held.add(r.key);
      if (now < r.until || held.has(r.key)) { inTraining.push(r); add(r.unit); continue; }
      const {born} = town;
      if (unit) town = arrive(t, town, here, unit, Number(r.key.slice(town.key.length + 1)));
      if (town.born > born) { add(r.unit); fresh.push(ctx.db.folk.key.find(t.roomId + '/' + spawnOf(town, town.born))!); }
      else if (folk && unit) { inTraining.push(r); add(r.unit); continue; } // no room to stand yet: they have eaten already
      ctx.db.training.key.delete(r.key);
    }
    town = expand(t, town, here, works, met, plus(owed(ctx, town, 'town'), plus(folk?.cost ?? {}, worker.cost, towns.folk?.wages ?? 1)));
    // The next thing to build, once the last one stands.
    // Its ground is paid for as it is begun, once, whole, and with what the next to come and
    // to work cost still there after. What was begun before the game asked for that is the town's.
    const ground = groundOf(town, here, works), kept = plus(owed(ctx, town, 'town'), plus(folk?.cost ?? {}, worker.cost, towns.folk?.wages ?? 1));
    if (!t.opened && ground && covers(ownedBy(ctx, town).town, ground, only(kept, ground))) {
      t.opened = true;
      if (total(ground)) town = spend(ctx, town, ground)!;
      grounded(ctx, town, town.next, here.plan.works[town.next].name, ground);
      town = open(ctx, town, here, t.seed, town.next, false);
      t.works.delete(town.key);
    }
    // What the next stretch of building and one more worker will not need goes to the soldiers too.
    const needs = plus(folk ? plus(plus(owed(ctx, town, 'town'), folk.cost, 2), worker.cost, towns.folk?.wages ?? 1) : worker.cost, groundOf(town, here, works) ?? {});
    for (const w of works) if (!w.finished || w.missing || w.hurt) {
      const f = fabricOf(ctx, w.key);
      for (const i of f?.todo(AHEAD) ?? []) { const p = blockOf(towns, town.index, f!.blocks[i].id); for (const what of RESOURCES) needs[what] += p[what]; }
    }
    // But not before what its shelves would only like to have, when everybody who comes for a job now finds a set: that waits for
    // what a mount or a machine takes, however many sets a town with masters keeps.
    let later = stock();
    if (folk) {
      town = tidy(t, town, here, works);
      const {wants, first} = makesOf(t, town);
      for (const what of RESOURCES) needs[what] += wants[what];
      later = less(wants, first);
      tell(ctx, town, plus(needs, chest(ctx, town)), needs, later);
    }
    town = smelt(t, town, works, folk ? plus(needs, shopOf(t, town)) : needs, kept);
    const owned = ownedBy(ctx, town), over = least(less(owned.town, less(needs, later)), less(chest(ctx, town), owned.war));
    if (total(over)) town = own(ctx, town, {town: less(owned.town, over), war: plus(owned.war, over)});
    // Somebody new, where there is food for them and a place to learn it. The hands a town
    // started with come first: what they eat is kept for them while any is missing, and they
    // come even where soldiers eat it all already, so that a town can always work its way back.
    const food = works.reduce((n, w) => n + (inUse(ctx, w) ? towns!.buildings[w.name]?.food ?? 0 : 0), 0);
    let fed = food - [...numbers.values()].reduce((n, m) => n + m, 0);
    const apart = garrisoned(ctx, town);
    const workers = () => units.reduce((n, u) => n + (u.role === 'worker' ? count(u.creature) : 0), 0);
    const missing = () => Math.max(0, Math.min(towns!.start.workers, towns!.workers) - workers());
    const part = (u: TownUnit) => count(u.creature) / (u.share ?? 1);
    // Soldiers and healers keep to their shares across the buildings they are trained in: nobody
    // gets a whole share ahead of those the town has fewest of, so what is put by adds up for the dearer ones.
    const soldiery = units.filter(u => u.role !== 'worker' && works.some(w => w.name === u.at && canLearn(u, w)));
    for (const w of folk ? [] : works) {
      if (!inUse(ctx, w) || inTraining.some(r => r.key === w.key)) continue;
      const fewest = Math.min(Infinity, ...soldiery.map(part));
      const open = units.filter(u => u.at === w.name && canLearn(u, w) && (!built(u) || readyFor(ctx, town, u, w.key) > 0 && count(u.creature) < u.places! * works.filter(o => o.name === w.name && inUse(ctx, o)).length) &&
        (u.role !== 'worker' ? fed > missing() && part(u) < fewest + 1 : missing() || fed > 0 && workers() < towns!.workers));
      const pick = open.sort((a, b) => part(a) - part(b) || units.indexOf(a) - units.indexOf(b))[0];
      if (!pick) continue;
      // Soldiers are paid from what was put by for them, workers never.
      // A town short of hands takes the next worker for whatever it can pay.
      const purse = apart && pick.role !== 'worker', short = !purse && pick.role === 'worker' && workers() * 2 < towns!.start.workers;
      const has = ownedBy(ctx, town).town, {gold, wood} = stock(pick.cost), paid = spend(ctx, town, short ? least({gold, wood}, has) : {gold, wood}, purse ? 'war' : 'town', w);
      if (!paid) continue;
      town = paid;
      ctx.db.training.insert({key: w.key, roomId: t.roomId, town: town.key, unit: pick.creature, until: now + micros(pick.seconds)});
      add(pick.creature);
      fed--;
    }
    // With townsfolk nobody comes that way: homes raise them, and they take the jobs there are.
    let more = fed > missing();
    if (folk) fitOut(t, town, here, mine);
    if (folk) house(t, town, here, works, [...mine, ...fresh]);
    if (folk) ({town, more} = employ(t, town, here, works, [...mine, ...fresh], inTraining, met));
    if (GEARED) sendOn(t, town, here, works, mine);
    if (folk) refurnish(t, town, here, works);
    const pays = (cost: Price) => {
      if (!affords(town, ownedBy(ctx, town).war, cost, more)) return false;
      town = spend(ctx, town, cost, 'war')!;
      return true;
    };
    town = stables(t, town, here, works, canLearn);
    smiths(t, town, here, works, rows.filter(r => r.unit.startsWith(FORGE)), mine, pays, (key, work) => {
      const back = repaid(ctx, town, key, works.find(w => w.key === work));
      if (back) town = back;
      return !!back;
    });
    learn(t, town, works, met, pays);
    // Never quite gone: with nobody left to work, nor on the way, one more comes, for nothing.
    const waiting = inTraining.filter(r => held.has(r.key) && unitOf(town, r.unit)?.role === 'worker').length;
    if (!folk && workers() <= waiting) town = arrive(t, town, here, worker, 0);
    // Out to a rival, all of them together but those on a lookout, and home again after a while. A
    // town that can feed no more goes with those it has. Healers go along, all but the one who
    // stays for those at home, and are no reason to go or to be out still. An escort goes when
    // whoever it looks after does (escort).
    const soldiers = mine.filter(f => goesOut(town, f.unit) && !(folk && ctx.db.hiring.key.find(f.key))), out = soldiers.filter(f => f.raid);
    const healers = mine.filter(f => unitOf(town, f.unit)?.role === 'healer');
    const watch = watchOf(t, town, here), free = soldiers.filter(f => !watch.get(f.key)?.stays);
    if (town.raidUntil && (now >= town.raidUntil || !out.length)) {
      for (const f of all) if (f.raid) release(ctx, f, {raid: false});
      save({raidUntil: 0n, raidAt: now + micros(towns.raid.first) / 2n});
    } else if (!town.raidUntil && now >= town.raidAt && free.length && (more ? free : soldiers).length >= towns.raid.size && rivalsOf(t, town).some(o => !spared(t, o))) {
      for (const f of [...free, ...healers.slice(1)]) release(ctx, f, {raid: true});
      t.watch.delete(town.key);
      save({raidUntil: now + micros(towns.raid.for), raids: town.raids + 1});
    }
  }
  // ---- Outposts (country.ts) ----

  /** What a town knows of the land it looks for a place in, and the place, until it has begun something there. Kept
   * only as long as the server runs: after that it looks again. */
  const scouts = new Map<string, {at: number, box: ReturnType<typeof ranged>, was: string[], why: string, seeking?: Seeking<Chosen | undefined>, found?: Chosen}>();
  /** And for its next building at a root of its roads, the hall's gates or an outpost: tried, how many it knows there is no room for. */
  type Plotting = {root: Root, at: number, tried: number, names: string, out: string, seeking?: Seeking<LotRow[] | undefined>, lots?: LotRow[]};
  const plots = new Map<string, Plotting>();
  /** The room kept for what gets its ground first on land left as it is (`natural.first`), looked for once: again only when the module starts anew. */
  const rooms = new Map<string, {seeking: Seeking<LotRow[][]>, kept?: LotRow[][]}>();
  /** What there was no room left for inside its wall, by town. Only in here too, as what it saves is another long look. */
  const fulls = new Map<string, Set<string>>();
  /** By town: the roots there was no room for one of its homes at (homesDue), since when it has looked, and once that is all of them until when it leaves it at that. */
  const homeless = new Map<string, {at: Set<string>, since: bigint, until?: bigint}>();
  /** Of each town on its first day on land left as it is, the line its wall is to have. */
  const lines = new Map<string, {seeking: Seeking<LotRow[]>, done: boolean}>();
  /** What has been begun outside their walls so near a place, by whichever town, and all that the one there has begun. */
  const roundThere = (t: Turn, at: {x: number, z: number}, within: number, own = '') => t.here.flatMap(o => (o.outposts ?? [])
    .filter(p => o.name === own || Math.hypot(p.x - at.x, p.z - at.z) < within).map(p => o.name + ':' + p.n));
  /** What roads and buildings of a town's start from outside it: each outpost, and its hall, if the game says so, once its own plan is done. */
  const rootsOf = (town: Town, here: TownHere): (Outpost | undefined)[] => [...here.natural || towns!.outposts?.grows?.hall && town.next >= here.plan.works.length ? [undefined] : [], ...outpostsOf(here)];
  const plotKey = (town: Town, post?: Outpost) => town.key + '/plot/' + (post ? post.n : HALL);
  /** How many works a town has begun of its own plan, and how many those are in all. On land left as it is they are the buildings along the
   * roads from its hall, each as good as two with its road. */
  const isHall = (w: Work) => !w.index || w.name === towns!.hall;
  const ownOrder = () => towns!.order.filter(name => name !== 'ring');
  const townwide = (here: TownHere) => !!here.natural && !!towns!.outposts?.grows?.fillPlanAtOutposts;
  const leftToBuild = (here: TownHere, all = townwide(here)) => leftOfOrder(ownOrder(),here.outposts ?? [],all);
  const hallExhausted = (ctx:Context,town:Town,here:TownHere) => !!here.natural && ctx.db.training.key.find(plotKey(town))?.unit === SCOUT + 'none';
  const planOf = (town: Town, here: TownHere) => here.natural ? {begun: 2 * (townwide(here) ? ownOrder().length-leftToBuild(here).length : plotsOf(here).length), all: 2 * ownOrder().length} : {begun: town.next, all: here.plan.works.length};
  /** How many pieces of its wall a town on such land has got to in its order: as many as that names before the next of its own to come, and all once it has
   * the whole of it, or there is room for no more. */
  const wallDue = (ctx: Context, town: Town, here: TownHere) => {
    const own = townwide(here) ? ownOrder().length-leftToBuild(here).length : plotsOf(here).length, {order} = towns!;
    if (own >= ownOrder().length || ctx.db.training.key.find(plotKey(town))?.unit === SCOUT + 'none') return Infinity;
    let pieces = 0, others = 0;
    for (const name of order) if (name === 'ring') pieces++; else if (++others > own) break;
    return pieces;
  };
  /** Whether it has done so many of those, or all it can. */
  const ahead = (ctx: Context, town: Town, here: TownHere, works: number) => {
    const {begun, all} = planOf(town, here);
    return begun >= Math.min(all, works) || hallExhausted(ctx,town,here);
  };
  /** The next work a town begins outside its walls, if it is time for one, there is a place, and it can pay for
   * the ground: whatever is laid out already, piece by piece of the road and then the building at its end, or between two works of its own something new. It looks for a place once for the same
   * reasons, no sooner than `again` after the last time, and at a little of the land in one turn. */
  function expand(t: Turn, was: Town, here: TownHere, works: Work[], met: (building: string) => boolean, kept: Stock): Town {
    const {ctx, now, roomId, seed} = t, out = towns!.outposts, all = here.outposts ?? [], rows = outpostsOf(here);
    if (!out || t.opened || !here.natural && !ahead(ctx, was, here, out.after)) return was;
    let town = was;
    const has = ownedBy(ctx, town).town, pays = (price: Stock) => covers(has, price, only(kept, price));
    const plot = (name: string, structure = towns!.buildings[name].structure) => { const {width, depth} = towns!.structures[structure]; return plus({}, towns!.land?.plot ?? {}, width * depth); };
    // One at a time. On land left as it is, where looking takes long, a place for the next is looked for while they build.
    if (works.some(w => !w.finished && w.index >= OUT)) return here.natural ? grow(t, town, here, works, met, false, (name, structure) => pays(plot(name, structure))) : was;
    // Its blocks make other ground of those cells: with somebody on one, later. A road's is as high as what was
    // there, give or take less than a step, so only somebody in the air over it has to come down first: its own
    // people walk that way all day.
    const clear = (cells: readonly {x: number, z: number}[], road = false) => {
      const on = new Set(cells.map(c => c.x + ',' + c.z));
      return !h.charactersIn(ctx, roomId).some(({x, z, body}) => (!road || body?.vy) && [-1, 0, 1].some(i => [-1, 0, 1].some(j => on.has(cellOf(x) + i + ',' + (cellOf(z) + j)))));
    };
    const begin = (index: number, name: string, raised: Raised | undefined, price: Stock, structure?:string) => {
      t.opened = true;
      if (total(price)) town = spend(ctx, town, price)!;
      grounded(ctx, town, index, name, price);
      layDown(ctx, town, index, name, raised, false,structure);
      frames.delete(town.key);
      t.works.delete(town.key);
      return town;
    };
    const begun = (index: number) => works.some(w => w.index === index);
    let due = here.natural ? wallDue(ctx, town, here) : 0;
    for (const o of all) if (o.name !== undefined && (o.name !== RING || due-- > 0) && !begun(hallAt(o.n))) {
      // One laid out before roads had pieces has a road of its own first.
      if (laneTo(o) && !begun(roadAt(o.n))) {
        const raised = roadOn(roomId, seed, here, o), price = plus({}, towns!.land?.road ?? {}, new Set(raised?.cubes.map(c => c.x + ',' + c.z)).size);
        return pays(price) && clear(raised?.cubes ?? [], true) ? begin(roadAt(o.n), 'road', raised, price) : town;
      }
      const raised = raiseLot(roomId, seed, here, o as LotRow), piece = pieceOf(o);
      if (!raised) continue;
      const road = new Set(piece && rowsOf(piece).flat().map(c => c.x + ',' + c.z)), physical = raised.cubes.filter(c=>!terrainPaintOf(c.id)), on = physical.filter(c => road.has(c.x + ',' + c.z)), off = physical.filter(c => !on.includes(c));
      const price = piece ? plus({}, towns!.land?.road ?? {}, new Set(raised.cubes.map(c => c.x + ',' + c.z)).size) : plot(o.name, structureAt(o));
      return pays(price) && clear(on, true) && clear(off) ? begin(hallAt(o.n), o.name, raised, price, !piece&&o.name!==RING?structureAt(o):undefined) : town;
    }
    // Between two works of its own. But a search that is under way goes on while they build.
    const between = works.every(w => w.finished), looking = scouts.has(town.key) || rootsOf(town, here).some(o => plots.has(plotKey(town, o)));
    if (!between && !looking) return town;
    town = grow(t, town, here, works, met, between, (name, structure) => pays(plot(name, structure)));
    if (t.opened || !between && !scouts.has(town.key)) return town;
    const price = plot(out.building);
    if (rows.length >= out.most || !ahead(ctx, town, here, out.after * (rows.length + 1)) || !pays(price)) return town;
    const key = town.key + '/scout', row = ctx.db.training.key.find(key);
    if (row && now < row.until && !scouts.has(town.key)) return town;

    const posts: Post[] = t.here.flatMap(o => {
      const key = roomId + '/' + o.name, state = (index: number) => { const w = o.name === town.name && ctx.db.townWork.key.find(workKey(key, index)); return !w || upright(w); };
      const at = ctx.db.townSite.key.find(workKey(key, hallWork(o))), half = o.site.size / 2;
      return [{faction: o.name, x: at ? (at.minX + at.maxX + 1) / 2 : o.site.x + half, z: at ? (at.minZ + at.maxZ + 1) / 2 : o.site.z + half,
        door: doorOf(o, hallWork(o)), hall: true, stands: state(hallWork(o))},
        ...outpostsOf(o).map(p => ({faction: o.name, x: p.x, z: p.z, door: {x: p.doorX, z: p.doorZ}, stands: state(hallAt(p.n))}))];
    });
    const press = posts.filter(p => p.hall && atWar(towns, town.name, p.faction));
    // What it uses, by how much of that it wants and how little it has, and where some is left.
    const left = new Map<Resource, {x: number, z: number}[]>(), add = (what: Resource, spots: {x: number, z: number}[]) => { if (spots.length) left.set(what, [...left.get(what) ?? [], ...spots]); };
    if (town.ore) add('gold', [here.site.mine]);
    add('wood', here.trees.filter(({x, z}) => t.scene.tree(x, z)));
    for (const d of here.deposits) if (leftAt(ctx, town, d)) add(towns!.deposits![d.kind].resource, [{x: d.x, z: d.z}]);
    const wants: Want[] = [...left].map(([what, spots]) => ({what, spots, need: (1 + kept[what] + chest(ctx, town)[what]) / (1 + has[what])}));
    // The same reasons have the same answer.
    const roomNeeded = townwide(here) && hallExhausted(ctx,town,here) ? leftToBuild(here).filter(name => (towns!.buildings[name].needs ?? []).every(met)) : [];
    const why = share(JSON.stringify([posts.map(p => [p.faction, p.x, p.z, p.stands]), wants.map(w => [w.what, w.spots.length >> 3]), press.length, town.plan,...roomNeeded.length?[roomNeeded]:[]])).toString(36);
    // What it has begun to look into it looks into to the end, whatever has changed since, and there it goes. But if anybody
    // has begun anything near that place by then it looks afresh, no sooner than ever.
    let scout = scouts.get(town.key);
    if (scout?.found && roundThere(t, scout.found.row, out.apart).some(p => !scout!.was.includes(p))) { scouts.delete(town.key); scout = undefined; }
    if (!scout && (!between || row && now < row.until)) return town;
    if (!scout?.found) {
      if (!scout && row?.unit === SCOUT + why + ':none') { ctx.db.training.key.update({...row, until: now + micros(out.again)}); return town; }
      if (!scout) scouts.set(town.key, scout = {why, at: 0, was: roundThere(t, here.site, Infinity), box: ranged(out, posts.filter(p => p.faction === town.name && p.stands), wants)});
      if (scout.at >= 0) scout.at = surveyed(roomId, seed, scout.box, scout.at, 24);
      if (scout.at >= 0) return town;
      scout.seeking ??= seekingOutpost(roomId, seed, here, posts, wants, landFor(roomId, seed, here, t.here), press,roomNeeded.length ? {names:roomNeeded,all:t.here} : false);
      const sought = some(scout.seeking!, SOUGHT);
      if (!sought) return town;
      scout.found = sought.value;
      scout.seeking = undefined;
      const value = {key, roomId, town: town.key, unit: SCOUT + scout.why + ':' + (scout.found ? 'site' : 'none'), until: now + micros(out.again)};
      if (row) ctx.db.training.key.update(value); else ctx.db.training.insert(value);
      if (!scout.found) { scouts.delete(town.key); return town; }
    }
    const {row: at, raised} = scout.found!;
    if (!between || !clear(raised.cubes)) return town;
    scouts.delete(town.key);
    ctx.db.outpost.insert({key: town.key + '/' + hallAt(at.n), roomId, town: town.key, ...at});
    return begin(hallAt(at.n), out.building, raised, price);
  }
  /** Where those go that get their ground first and are still to come, or undefined while that is being looked for, a little a turn. Once found it stays, so that none of them loses its own to another. */
  function roomKept(t: Turn, town: Town, here: TownHere, first: readonly string[]): LotRow[][] | undefined {
    let room = rooms.get(town.key);
    if (!room) {
      const root = rootAt(t.roomId, t.seed, here), line = walledIn(here);
      if (!root) return [];
      rooms.set(town.key, room = {seeking: seekingRoom(t.roomId, t.seed, here, t.here, line ? [withinLine(root, line), root] : [root], first)});
    }
    return (room.kept ??= some(room.seeking, town.born ? SOUGHT : FOUNDING)?.value)?.filter(rows => first.includes(rows[rows.length - 1].name));
  }
  /** A root for what is to go inside a town's wall. */
  const withinLine = (root: Root, line: {x: number, z: number, size: number}): Root => ({...root, near: (x, z) => root.near(x, z) && inSquare(line, {x, z})});
  /** Whether a town has laid out fewer beds than its jobs call for (`outposts.grows.homes`). A home somebody has bought has none for it. What is
   * broken or still going up counts as it will be, so nothing goes up in place of what is only to be mended. */
  function homesDue(ctx: Context, town: Town, here: TownHere, works: Work[], met: (building: string) => boolean): boolean {
    const {homes} = towns!.outposts!.grows!;
    if (!homes) return false;
    const {jobs, offer, reach} = workFor(ctx, town, works, met);
    return works.reduce((n, w) => n + (bought(ctx, w.key) ? 0 : bedsMade(ctx, here, w)), 0) < Math.ceil(bedsNeeded(jobs, offer, reach, []) * homes.percent / 100);
  }
  /** The next building a town puts up outside its walls (`outposts.grows`), at the root of its roads that has the fewest: laid out here with
   * all of the road and the path to it, and begun one after the other as any other work out there is. It is the next in the order
   * that it has what it takes for and that there is room for. The same for its hall and for each outpost. */
  function grow(t: Turn, town: Town, here: TownHere, works: Work[], met: (building: string) => boolean, between: boolean, pays: (building: string, structure?: string) => boolean): Town {
    const {ctx, now, roomId, seed} = t, out = towns!.outposts!, grows = out.grows, lots = here.outposts?.filter(isPlot).length ?? 0, line = walledIn(here);
    if (!grows) return town;
    // On land left as it is what a town's own plan names comes along the roads from its hall too, and before all else.
    const own = here.natural ? ownOrder() : [], todo = here.natural ? leftToBuild(here) : [];
    const fallback = townwide(here) && hallExhausted(ctx,town,here) && todo.length > 0;
    const hallDone = here.natural ? own.length-leftToBuild(here,false).length : 0;
    const more = ahead(ctx, town, here, grows.after + grows.each * (lots - (own.length - todo.length)));
    const many = (post?: Outpost) => plotsOf(here, post).filter(o => o !== post).length, half = here.site.size / 2;
    const stands = (post?: Outpost) => !post || works.some(w => w.index === hallAt(post.n) && upright(w)), none = (post?: Outpost) => ctx.db.training.key.find(plotKey(town, post))?.unit === SCOUT + 'none';
    // Homes for the jobs it has come before all it needn't have, and after all of its plan there is room for, or sooner if they come before what is next in that.
    const next = todo.find(name => (towns!.buildings[name].needs ?? []).every(met)), sooner = next !== undefined && !!grows.homes?.before?.includes(next) && homesDue(ctx, town, here, works, met);
    const planOver = here.natural ? !todo.length || none() && (!fallback || outpostsOf(here).every(post => !stands(post) || many(post) >= grows.most || none(post))) : town.next >= here.plan.works.length;
    const short = !sooner && planOver && homesDue(ctx, town, here, works, met);
    // Where there is room for none at any root it goes on with the rest, and looks again after a while, as that may have changed.
    // It doesn't put by for one there may be no place for, nor leave off looking for a place for something else halfway.
    const over = now >= (homeless.get(town.key)?.until ?? now + 1n), home = towns!.buildings[grows.homes?.building ?? '']?.structure, tight = here.natural && home ? towns!.compactStructures?.[home] : undefined;
    if (over && home && (pays(grows.homes!.building, home) || tight && pays(grows.homes!.building, tight)) && !rootsOf(town, here).some(post => { const look = plots.get(plotKey(town, post)); return look && (look.at >= 0 || look.seeking && !look.lots); })) homeless.delete(town.key);
    if (short && !homeless.has(town.key)) homeless.set(town.key, {at: new Set(), since: now});
    const nowhere = homeless.get(town.key), housing = short && rootsOf(town, here).some(post => stands(post) && !nowhere?.at.has(plotKey(town, post)));
    // The rest has at least as long as that took.
    if (short && !housing) nowhere!.until ??= now + (now - nowhere!.since > micros(out.again) ? now - nowhere!.since : micros(out.again));
    else if (!short && nowhere?.until === undefined) homeless.delete(town.key);
    if (!more && !todo.length && !housing) return town;
    const hallFirst = !!todo.length || housing;
    for (const {post, n} of rootsOf(town, here).map(post => ({post, n: many(post) - (post ? 0 : hallDone)})).sort((a, b) => Number(!b.post && hallFirst) - Number(!a.post && hallFirst) || a.n - b.n || (a.post?.n ?? -1) - (b.post?.n ?? -1))) {
      const key = plotKey(town, post);
      const planned = !housing && !!todo.length && (!post || fallback);
      if (planned && !todo.some(name => (towns!.buildings[name].needs ?? []).every(met))) continue; // it is being built
      if (!planned && !housing && (!more || n >= (post ? grows.most : grows.hall ?? 0)) || post && n >= grows.most && !housing || !stands(post)) continue;
      if (housing && nowhere?.at.has(key)) continue;
      const row = ctx.db.training.key.find(key);
      let look = plots.get(key);
      if (!look && (!between && !planned || !housing && row && now < row.until)) continue;
      if (!look) {
        const root = rootAt(roomId, seed, here, post);
        if (!root) { if (housing) nowhere!.at.add(key); continue; }
        plots.set(key, look = {root, at: 0, tried: 0, names: '', out: ''});
      }
      if (look.at >= 0) look.at = surveyed(roomId, seed, look.root.box, look.at, 24);
      if (look.at >= 0) return town;
      // Ground for its biggest is found before anything else is laid out, and then kept from the rest.
      const first = here.natural ? (towns!.natural?.first ?? []).filter(name => todo.includes(name) && !plotsOf(here).some(o => o.name === name)) : [];
      const kept = first.length ? roomKept(t, town, here, first) : [];
      if (!kept) return town;
      const order = planned ? sooner ? [grows.homes!.building, ...todo] : todo : housing ? [grows.homes!.building] : grows.order.map((_, i) => grows.order[(i + n + (post?.n ?? 0)) % grows.order.length]), names = [...new Set(order)].filter(name => (towns!.buildings[name].needs ?? []).every(met));
      // What there is to choose from may change while they build.
      const choices = names.map(name => {
        const primary = towns!.buildings[name].structure, compact = here.natural && towns!.compactStructures?.[primary];
        return compact ? name + ':' + Number(pays(name, primary)) + Number(pays(name, compact)) : name;
      }).join();
      if (look.names !== choices) { look.names = choices; look.tried = 0; }
      // What its own order names goes inside its wall while there is room for it there. Once there is none for one, the next of its kind needn't look.
      const walled = !!line && planned && !post, full = fulls.get(town.key) ?? new Set<string>();
      // Nor need one that ground is kept for outside it, or nowhere.
      if (walled) for (const name of first) if (!kept.some(rows => { const lot = rows[rows.length - 1]; return lot.name === name && inSquare(line!, lot); })) full.add(name);
      if (walled && !(look.tried & 1) && full.has(names[look.tried >> 1])) look.tried++;
      const name = names[walled ? look.tried >> 1 : look.tried], inside = walled && !(look.tried & 1);
      if (name !== undefined) {
        // A smaller authored lot can be affordable even when its primary is not.
        // Search the primary first only when its own price is within reach.
        const primary = towns!.buildings[name].structure, compact = here.natural ? towns!.compactStructures?.[primary] : undefined;
        const fullPays = pays(name, primary), compactPays = !!compact && pays(name, compact);
        if (!fullPays && !compactPays) return town;
        const begun = name + (fullPays ? ':full' : '') + (compactPays ? ':compact' : '') + (inside ? ' in ' : ' ') + roundThere(t, post ?? {x: here.site.x + half, z: here.site.z + half}, out.far + (post ? 0 : half), town.name);
        if (look.out !== begun) { look.out = begun; look.lots = undefined; look.seeking = seekingLot(roomId, seed, here, t.here, inside ? withinLine(look.root, line!) : look.root, name, kept.filter(rows => rows[rows.length - 1].name !== name).flat(), fullPays ? undefined : 0, compactPays ? undefined : 0); }
        const sought = look.lots ? {value: look.lots} : some(look.seeking!, town.born ? SOUGHT : FOUNDING), laid = sought?.value;
        if (!sought) return town;
        if (!laid) { if (inside && fullPays) fulls.set(town.key, full.add(name)); look.tried++; look.out = ''; look.seeking = undefined; return town; }
        look.lots = laid;
        if (!between) return town;
        const picked = structureAt(laid[laid.length - 1]);
        if (!picked || !pays(name, picked)) return town;
        for (const lot of laid) ctx.db.lot.insert({key: town.key + '/' + hallAt(lot.n), roomId, town: town.key, ...lot});
        t.opened = true;
        frames.delete(town.key);
      }
      plots.delete(key);
      // What it found for those homes says nothing of what its plan and its order have room for, so that is left as it was.
      if (housing) { if (name === undefined) nowhere!.at.add(key); }
      else {
        const value = {key, roomId, town: town.key, unit: SCOUT + (name === undefined ? 'none' : 'site'), until: now + (name === undefined ? micros(out.again) : 0n)};
        if (row) ctx.db.training.key.update(value); else ctx.db.training.insert(value);
      }
      if (name !== undefined) return town;
    }
    return town;
  }

  // ---- Townsfolk (jobs.ts) ----

  /** Whether this is an outpost: not a road, nor a building of the town's round one. */
  const outAt = (w: Work) => w.index >= OUT && outpostAt(w.index)! < LOT && !(w.index & 1);
  /** Whether somebody may take up a job there now. The hall gives work out even in ruins: there a town begins again. */
  const offers = (ctx: {db: Owning}, w: Work, u: Pick<TownUnit, 'role'>) => inUse(ctx, w) || (isHall(w) && !inArms(u.role));
  const workersOf = (ctx: Context, town: Town) => [...ctx.db.folk.iter()].filter(f => f.town === town.key && unitOf(town, f.unit)?.role === 'worker').length;
  /** What a job is paid from: what is put by for those in arms, once anything is. */
  const fundOf = (ctx: Context, town: Town, u: TownUnit): keyof Owned => ROLES[u.role].purse === 'war' && garrisoned(ctx, town) ? 'war' : 'town';
  /** What somebody costs who takes up a job. With `relief`, a town short of hands takes the next worker for whatever it can pay. */
  const feeOf = (ctx: Context, town: Town, u: TownUnit): Price =>
    towns!.folk!.relief && u.role === 'worker' && workersOf(ctx, town) * 2 < towns!.folk!.hands ? least(u.cost, ownedBy(ctx, town).town) : u.cost;
  /** What of it nobody has afterwards: the gold is their pay. */
  const usedUp = (fee: Price): Price => { const {gold, ...rest} = fee; return rest; };
  /** What is spoken for by those on their way to a job. */
  function owed(ctx: Context, town: Town, from: keyof Owned, but = ''): Stock {
    let sum = stock();
    if (towns!.folk) for (const r of ctx.db.hiring.iter()) {
      const unit = r.town === town.key && !r.until && r.key !== but ? unitOf(town, r.unit) : undefined;
      if (unit && fundOf(ctx, town, unit) === from) sum = plus(sum, feeOf(ctx, town, unit));
    }
    return sum;
  }
  /** Those who have learnt their job have it from now on: the same person, where they stand, with what they
   * need for it. With the place in ruins, or a building it takes, they wait, paid for already. In one that is somebody's now, or with no such job any more,
   * they can't: they keep their pay, and the town has the rest of what was paid for it back. With whoever died learning it, it is used up. */
  function graduate(t: Turn, was: Town, here: TownHere, works: Work[], canLearn: (u: TownUnit, w: Work) => boolean): Town {
    let town = was;
    const {ctx, now} = t, folk = defOf(town).units.find(u => u.role === 'folk')!;
    for (const r of [...ctx.db.hiring.iter()].filter(r => r.town === town.key)) {
      const i = t.folk.findIndex(f => f.key === r.key), f = i < 0 ? undefined : ctx.db.folk.key.find(r.key);
      const unit = unitOf(town, r.unit), w = works.find(w => w.key === r.work), before = f && unitOf(town, f.unit);
      const further = !!before && before.role !== 'folk';
      if (!f || !unit || !w || !before || bought(ctx, r.work) || further && !may({creature: f.unit, been: beenAt(ctx, r.key)}, unit, w.name, folk.creature)) {
        if (f && r.until) town = repaid(ctx, town, r.key, w) ?? town;
        forget(ctx, r); if (f) release(ctx, f); continue;
      }
      // Nothing is paid yet, and the place is gone, or what was put by for them, or their room for what they have on: the same goes for
      // somebody else then, or for them later.
      const set = dressed(ctx, unit, r.key), keeps = staysOn(ctx, unit, r.key, set ?? {});
      if (!r.until && (further || unit.kit) && (!offers(ctx, w, unit) || !set || !roomy(ctx, town, unit, r.key, set))) { forget(ctx, r); t.folk[i] = release(ctx, f); continue; }
      if (r.until && further) {
        // They learn it there and nowhere else: called away, they come back and have it then.
        const c = h.characterOf(ctx, npcKey(r.key)), post = placeAt(ctx, ctx.db.station.key.find(r.key)), at = post ?? roomOf(ctx, town, here, w.index, '');
        if (!c?.body || far({x: cellOf(c.body.x), z: cellOf(c.body.z)}, at) > (post ? 0 : 2) || Math.abs(c.body.y - at.y) >= 1) continue;
      }
      if (!r.until || now < r.until || !offers(ctx, w, unit) || (!isHall(w) && !canLearn(unit, w))) continue;
      if ((unit.kit || further && unit.gear) && !h.keepsAll(ctx, r.key, set ?? {}, keeps)) continue; // paid for, and theirs once they have room
      const n = ctx.db.npc.key.find(r.key)!, b = ctx.db.npcBody.key.find(r.key)!, whole = (u: TownUnit) => asLearnt(ctx, town, u.creature)!.health ?? 1;
      ctx.db.hiring.key.delete(r.key); ctx.db.paidFor.key.delete(r.key);
      // As hurt as they were, and no more.
      ctx.db.npc.key.update({...n, creature: unit.creature, health: Math.max(1, whole(unit) - Math.max(0, whole(before) - n.health)), revision: n.revision + 1});
      if (!further || unit.gear || unit.kit) ctx.db.npcBody.key.update({...b, equipment: unit.equipment});
      if (unit.kit || further && unit.gear) h.outfit(ctx, r.key, t.roomId, town.key, set ?? {}, keeps);
      if (unit.gear && !unit.kit) h.issue(ctx, r.key, t.roomId, unit.gear[Math.min(unit.gear.length - 1, Math.floor(ctx.random() * unit.gear.length))]);
      t.folk[i] = release(ctx, f, {unit: unit.creature, shun: ''});
      if (further) {
        if (ctx.db.minding.key.find(r.key)) ctx.db.minding.key.delete(r.key);
        if (advanced(unit, folk.creature)) {
          const been = {key: r.key, roomId: t.roomId, town: town.key, been: [...beenAt(ctx, r.key), w.name].join()};
          if (ctx.db.career.key.find(r.key)) ctx.db.career.key.update(been); else ctx.db.career.insert(been);
        }
      }
      if (unit.cooldown) {
        const rest = {key: w.key, roomId: t.roomId, town: town.key, ready: now + micros(unit.cooldown)};
        if (ctx.db.facility.key.find(w.key)) ctx.db.facility.key.update(rest); else ctx.db.facility.insert(rest);
      }
      if (!settles(unit)) reserve(t, town, r.key, unit, w.key, false); // whoever comes to learn it next needs the place
      // Who held the town at one building and has learnt their next job at another holds it there from now on, or nowhere.
      const post = ctx.db.posted.key.find(r.key), stays = {key: r.key, roomId: t.roomId, town: town.key, work: w.key};
      if (outAt(w) || w.index >= OUT && holds(unit.role)) { if (post) ctx.db.posted.key.update(stays); else ctx.db.posted.insert(stays); }
      else if (post) ctx.db.posted.key.delete(r.key);
      const p = t.people.findIndex(c => c.key === npcKey(r.key));
      if (p >= 0) t.people[p] = h.characterOf(ctx, npcKey(r.key))!;
    }
    return town;
  }
  // ---- One job after another (steps.ts) ----

  /** The kinds of building somebody has gone further at. */
  const beenAt = (ctx: Context, key: string): string[] => ctx.db.career.key.find(key)?.been.split(',') ?? [];
  /** What somebody has on that the town made: a set for their next job is whole with that. What they were only sent out with is no such piece. */
  const wornBy = (ctx: Context, key: string): Loadout =>
    Object.fromEntries(piecesOf(ctx, npcKey(key)).filter(i => !i.slot.startsWith('pack:') && !ctx.db.issued.id.find(i.id)).map(i => [i.slot, i.def]));
  /** What they go to their new job with, besides what they have on: a set out of what is put by for them, as much of one as it may be
   * taken with, or nothing for a job that takes none. Undefined: they can't have it yet. */
  const dressed = (ctx: Context, unit: TownUnit, key: string): Loadout | undefined => {
    const has = countOf(ctx, asideFor(key));
    return unit.kit ? setFrom(unit.kit, item => has[item] ?? 0, unit.least, wornBy(ctx, key)) : {};
  };
  /** The slots they keep what they have on in, as they go to that job with these besides. */
  const staysOn = (ctx: Context, unit: TownUnit, key: string, set: Loadout): (slot: string) => boolean => {
    if (!unit.kit) return () => false;
    const worn = wornBy(ctx, key), whole = unit.kit.find(k => Object.entries(k).every(([slot, item]) => (set[slot] ?? worn[slot]) === item)) ?? unit.kit[0];
    return slot => !!whole[slot];
  };
  /** Whether they can keep all they have as they go to that job with these, paid for it as well: nobody has to put down anything of theirs.
   * Nor does anybody go from one job to the next for pay they have no room for. That of a first job may lie at their feet (`earns`). */
  function roomy(ctx: Context, town: Town, unit: TownUnit, key: string, set: Loadout): boolean {
    const {gold = 0} = feeOf(ctx, town, unit), f = ctx.db.folk.key.find(key);
    if (f && unitOf(town, f.unit)?.role !== 'folk' && !h.pockets(ctx, key, gold)) return false;
    return !unit.kit && !(unit.gear && unit.from) || h.keepsAll(ctx, key, set, staysOn(ctx, unit, key, set), gold);
  }
  /** They don't go for that job after all: what was put by for them is the town's again, and their place there anybody's. */
  function forget(ctx: Context, r: {key: string, town: string}) {
    ctx.db.hiring.key.delete(r.key); ctx.db.paidFor.key.delete(r.key);
    ctx.db.station.key.delete(r.key);
    giveBack(ctx, r.town, r.key);
  }
  /** What of its set somebody who hasn't all of one is the better for, out of what a building can give them now. Whatever good thing they came
   * by themselves they keep, and the town its piece. off: what has to go for it. */
  function fitAt(ctx: Context, town: Town, f: Folk, w: Work, from = fitting(ctx, town, w)): {set: Loadout, off: string[], from: ReturnType<typeof piecesOf>} | undefined {
    const kit = unitOf(town, ctx.db.folk.key.find(f.key)!.unit)?.kit;
    if (!kit || ctx.db.hiring.key.find(f.key)) return;
    const worn = new Map(piecesOf(ctx, npcKey(f.key)).map(i => [i.slot, i])), fits = (slot: string, def: string) => kit.some(k => k[slot] === def);
    // One who has all of any of its sets is fitted out, and what somebody was sent out with is as good as what is made.
    if (kit.some(k => Object.keys(k).every(slot => { const i = worn.get(slot); return !!i && (k[slot] === i.def || !!ctx.db.issued.id.find(i.id)); }))) return;
    const some: Record<string, string> = {}, left: Count = {};
    for (const i of from) left[i.def] = (left[i.def] ?? 0) + 1;
    for (const [slot, def] of Object.entries(kit[0])) {
      const i = worn.get(slot);
      if ((!i || !fits(slot, i.def)) && left[def]) { some[slot] = def; left[def]--; }
    }
    const {set, off} = h.better(ctx, f.key, some);
    return Object.keys(set).length ? {set, off, from} : undefined;
  }
  /** Whoever had to start with less than a whole set comes by the rest of it at the building they have their job at, or in the
   * hall, out of what is on the shelf there since. Nobody gives up anything better for it. */
  function fitOut(t: Turn, town: Town, here: TownHere, mine: Folk[]) {
    const {ctx} = t, some = mine.filter(f => unitOf(town, f.unit)?.kit && !f.raid);
    if (!some.length || !piecesOf(ctx, stockOf(town.key)).length) return;
    for (const f of some) {
      const c = t.people.find(c => c.key === npcKey(f.key));
      if (!c?.body) continue;
      const own = ctx.db.station.key.find(f.key)?.work, b = c.body, by = here.worksAt(cellOf(b.x), cellOf(b.z));
      const w = by.flatMap(i => ctx.db.townWork.key.find(workKey(town.key, i)) ?? []).find(w => isHall(w) || w.key === own), fit = w && fitAt(ctx, town, f, w);
      if (fit && setAside(ctx, f.key, fit.set, w.key, fit.from)) h.outfit(ctx, f.key, t.roomId, town.key, fit.set, slot => !fit.off.includes(slot));
    }
  }
  /** Once a second: what is over on one building's shelf is for another that has none of it, with a place free for somebody who would take one
   * along or with somebody there who is short of one. Nobody has it before a worker has carried it over. And what was on its way to a
   * building that has come down since is for the next that can use it, or for where it still lies; the hall takes the rest. */
  function sendOn(t: Turn, town: Town, here: TownHere, works: Work[], mine: Folk[]) {
    const {ctx} = t, hall = ctx.db.townWork.key.find(workKey(town.key, hallWork(here))), rows = new Map(works.map(w => [w.key, w]));
    if (!hall) return;
    t.onWay?.delete(town.key);
    for (const i of onWay(t, town)) {
      const to = rows.get(i.slot), from = waitsAt(i), at = from === undefined || rows.has(from) ? from : hall.key;
      if (at === from && to && (inUse(ctx, to) || to.key === hall.key)) continue;
      const next = to && inUse(ctx, to) ? to.key : shelfFor(ctx, town, i.def, at ?? '') || (at ?? hall.key);
      if (at === undefined) shelve(ctx, i.id, i.owner, next); else send(ctx, i.id, town.key, at, next);
    }
    const all = piecesOf(ctx, stockOf(town.key)), lies = new Map<string, typeof all>(), over = new Map<string, typeof all>();
    // What a building left that is no more is with the hall's.
    for (const i of all) {
      const at = rows.has(i.slot) ? i.slot : hall.key, key = at + ' ' + i.def;
      if (at !== i.slot) shelve(ctx, i.id, i.owner, at);
      lies.set(key, [...lies.get(key) ?? [], i]);
    }
    if (!all.length) return;
    const put: Count = {}, people = new Set(mine.map(f => asideFor(f.key))), floor = new Map(works.map(w => [w.key, floorIn(ctx, town, w)]));
    for (const i of ctx.db.item.iter()) if (people.has(i.owner)) put[i.slot + ' ' + i.def] = (put[i.slot + ' ' + i.def] ?? 0) + 1;
    for (const w of works) for (const [key, some] of lies) if (key.startsWith(w.key + ' ')) {
      const item = some[0].def, n = inUse(ctx, w) ? spareOf({held: some.length, aside: put[key] ?? 0, floor: floor.get(w.key)![item] ?? 0}) : some.length;
      if (n) over.set(item, [...over.get(item) ?? [], ...some.slice(-n).map(i => ({...i, slot: w.key}))]);
    }
    t.onWay?.delete(town.key);
    if (!over.size) return;
    // What waits in ruins is on its way as well, for this: one is sent for from there, not all of them.
    const coming = new Map(onWay(t, town).map(i => [i.slot + ' ' + i.def, 1]));
    const lacks = (w: Work, item: string) => !lies.get(w.key + ' ' + item)?.length && !coming.get(w.key + ' ' + item);
    const off = (w: Work, i: {slot: string}) => far(doorOf(here, w.index), doorOf(here, rows.get(i.slot)!.index));
    const move = (w: Work, item: string) => {
      const from = over.get(item)?.filter(i => i.slot !== w.key).sort((a, b) => off(w, a) - off(w, b))[0];
      if (!from || !send(ctx, from.id, town.key, from.slot, w.key)) return;
      over.set(item, over.get(item)!.filter(i => i !== from));
      t.onWay?.delete(town.key);
      coming.set(w.key + ' ' + item, 1);
    };
    // Somebody has to be there for it who can be spared: what is over is kept from nobody for a job that none of them can go on to yet.
    const role = (f: Folk) => unitOf(town, f.unit)?.role ?? 'folk', folk = defOf(town).units.find(u => u.role === 'folk')?.creature ?? '', post = (f: Folk) => ctx.db.posted.key.find(f.key)?.work;
    const could = (u: TownUnit, w: Work) => !advanced(u, folk) || mine.some(f => (centreOf(here, w.index) ? post(f) === w.key : !postOf(ctx, here, f.key)) && may({creature: f.unit, been: beenAt(ctx, f.key)}, u, w.name, folk) &&
      spares(role(f), u.role, {same: mine.filter(o => o.unit === f.unit).length, workers: mine.filter(o => role(o) === 'worker' && !post(o)).length, hands: towns!.folk!.hands, holding: mine.filter(o => holds(role(o))).length}, !!u.master));
    for (const w of works) if (inUse(ctx, w)) for (const [item, n] of Object.entries(floor.get(w.key)!)) if (n && over.get(item)?.length && lacks(w, item) && awaits(ctx, town, w, item, u => could(u, w))) move(w, item);
    for (const f of mine) {
      const kit = unitOf(town, f.unit)?.kit?.[0], w = kit && rows.get(ctx.db.station.key.find(f.key)?.work ?? '');
      const some = w && inUse(ctx, w) ? [...new Set(Object.values(kit!))].flatMap(item => lacks(w, item) ? over.get(item)?.filter(i => i.slot !== w.key).slice(0, 1) ?? [] : []) : [];
      if (some.length) for (const item of Object.keys(pieces(fitAt(ctx, town, f, w!, some)?.set ?? {}))) if (lacks(w!, item)) move(w!, item);
    }
  }
  /** Off to the building they have their job at, if there is something for them there. For those whose rounds would never take them in. */
  function toShelf(m: Me): boolean {
    const {t, town, here, f} = m, {ctx} = t, w = ctx.db.townWork.key.find(ctx.db.station.key.find(f.key)?.work ?? '');
    if (!w || !inUse(ctx, w) || w.missing || blocked(t, f, SHELF) || !fitAt(ctx, town, f, w)) return false;
    const at = roomOf(ctx, town, here, w.index, ''), b = h.characterOf(ctx, m.c.key)!.body!, within = (n: {x: number, z: number}) => here.worksAt(n.x, n.z).includes(w.index);
    // In there it is theirs the next time the town sees to it.
    if (within({x: cellOf(b.x), z: cellOf(b.z)})) {
      if (f.tries < 5) m.save({job: 'wait', at: spotIn(at), tries: f.tries + 1, nextAt: t.now + SECOND}); else avoid(m, SHELF, {job: '', at: '', tries: 0});
      return true;
    }
    const r = route(m, [at], {budget: 12000, greed: 2, ...wayTo(here, w.index), done: within}, 'wait', spotIn(at));
    if (r === 'none') avoid(m, SHELF, {job: '', at: ''}); else if (r === 'later') m.save();
    return true;
  }
  const SHELF = 'shelf', TAKE = 'gear', BRING = 'bring', GEAR = 'gear ';
  /** Everybody whose job is at that building, or who is on the way to one there: what they have, or will, and which of the two. */
  const holders = (ctx: Context, work: string): {key: string, unit: string, coming: boolean}[] =>
    [...ctx.db.station.iter()].filter(r => r.work === work && ctx.db.folk.key.find(r.key)).map(({key, unit}) => ({key, unit, coming: !!ctx.db.hiring.key.find(key)})).sort((a, b) => a.key < b.key ? -1 : 1);

  // ---- Places to work at (mason.ts Anchor) ----

  // Whoever has a job, or is on the way to one, has a row that says at which of the town's buildings, and which place of
  // theirs it is there: one of the kinds their unit names (towns.ts TownUnit station), nobody else's. They go there to
  // learn it, and those who keep a place go back whenever they have nothing else to do. The job is theirs while they
  // are out, whatever for. A place there is no way to, or that somebody is in, they leave alone for a while like any
  // goal, and take another of those left; with none left they have the job all the same, by the door, until one is.

  const STATION = 'station:', BED = 'bed', FITTED = 'fitted:', spotIn = (n: {x: number, z: number}) => n.x + ',' + n.z;
  interface Layout {rooms: Spot[]; stations: Spot[]; by: string; history: string[]}
  /** What a building's stations are laid out by: another word for it when the game's data has them elsewhere. None without any. */
  const fitted = new Map<string, string>();
  function fittings(name: string, structure = towns!.buildings[name]?.structure): string {
    const s = towns!.structures[structure];
    if (!s) return '';
    let by = fitted.get(structure);
    if (by === undefined) {
      const tiles = towns!.tilesets[s.tileset].tiles.filter(o => s.levels.some(l => l.groups.includes(o.group)));
      fitted.set(structure, by = tiles.some(o => o.stations?.length) ? share(JSON.stringify(tiles.map(o => [o.name, o.stations ?? []]))).toString(36) : '');
    }
    return by;
  }
  /** Match an existing work's old placement/room contract before any refit.
   * Newly laid current plans keep their current fittings hash, including in
   * old worlds. Old natural lots can match by saved footprint and door. */
  function fittingStructure(ctx:Context, here:TownHere, w:Work):string|undefined {
    const current=towns!.buildings[w.name]?.structure;
    if (!current) return undefined;
    if (w.index<OUT) return here.plan.works[w.index]?.structure ?? current;
    const row=outpostOf(here,w.index), actual=row && structureAt(row);
    if (actual && actual!==current) return actual;
    const old=towns!.legacyStructures?.[current], by=laidOut(ctx,w.key).by;
    if (old && by!==fittings(w.name,current) && (!here.natural || by===fittings(w.name,old))) return old;
    return current;
  }
  /** The other buildings that offer a job (towns.ts TownBuilding jobs), and how many. */
  const alsoAt = (creature: string): Record<string, number> =>
    Object.fromEntries(Object.entries(towns!.buildings).flatMap(([name, b]) => b.jobs?.[creature] ? [[name, b.jobs[creature]]] : []));
  /** Whether a job is to be had at that building. An outpost has its own list (country.ts). */
  const learntAt = (u: TownUnit, w: Work): boolean => outAt(w) ? !!towns!.outposts!.jobs[u.creature] : offeredAt({at: u.at, also: alsoAt(u.creature)}).includes(w.name);
  /** A unit as the job it is. Each building has one master of a trade at most. */
  const jobOf = (u: TownUnit): Job & Step => ({...u, also: alsoAt(u.creature), ...u.master ? {places: 1} : built(u) && {mounts: true}});
  /** Whether they keep a place of their own once they know their job. A worker is out all day, and a soldier with the
   * others: theirs is for the next who comes to learn it. */
  const settles = (u: TownUnit) => u.places !== undefined || !!u.master || !!u.waits || ROLES[u.role].mends;
  const placeAt = (ctx: Context, r: Pick<Station, 'work' | 'kind' | 'n'> | null | undefined): Spot | undefined => r?.kind ? laidOut(ctx, r.work).stations.filter(s => s.name === r.kind)[r.n] : undefined;
  const stationKey = (r: Pick<Station, 'work' | 'kind' | 'n'>) => STATION + r.work + '#' + r.kind + r.n;
  /** Whether something to ride has its own place there: in a town saved before the rooms had any to work at. */
  const stalled = (ctx: Context, work: string, at: Node) => Number(ctx.db.ridable.count()) > 0 && [...ctx.db.ridable.iter()].some(r => !!r.health && r.home === work && cellOf(r.spotX) === at.x && cellOf(r.spotZ) === at.z);
  /** Whether they could be there now, for all they know: its floor stands, nothing is kept there, and they haven't found it out of reach. */
  const usable = (t: Turn, f: Folk | null | undefined, r: Pick<Station, 'work' | 'kind' | 'n'>) => {
    const at = placeAt(t.ctx, r), y = at && standAt(t.ground, at.x, at.z, at.y);
    return y !== undefined && Math.abs(y - at!.y) <= 0.6 && !stalled(t.ctx, r.work, at!) && !(f && blocked(t, f, stationKey(r)));
  };
  /** The first place there that is nobody's, of the kinds a job names. Whoever comes to learn one may have that of somebody in
   * arms who only keeps it between watches, last of all: a building with as many guards as places could never teach another. */
  function openAt(t: Turn, town: Town, key: string, unit: TownUnit, work: string): Station | undefined {
    const {ctx} = t, f = ctx.db.folk.key.find(key), taken = new Map([...ctx.db.station.iter()].filter(r => r.work === work && r.key !== key && r.kind).map(r => [stationKey(r), r])), all = laidOut(ctx, work).stations;
    const those = (unit.station ?? []).flatMap(kind => all.filter(s => s.name === kind).map((_, n): Station => ({key, roomId: t.roomId, town: town.key, work, unit: unit.creature, kind, n})))
      .filter(r => usable(t, f, r) && !ctx.db.craft.key.find(stationKey(r))?.who);
    return those.find(r => !taken.has(stationKey(r))) ?? (f?.unit === unit.creature ? undefined : those.find(r => kept(ctx, town, taken.get(stationKey(r))!)));
  }
  /** Whether a place is somebody's in arms who only keeps it between watches: they make room for whoever has something to do there. */
  const kept = (ctx: Context, town: Town, r: Station) => { const u = unitOf(town, r.unit); return !!u && inArms(u.role) && !u.master && !ctx.db.hiring.key.find(r.key); };
  /** A place there for them (openAt), and theirs from now on; whoever had it gets another when there is one. Without
   * one, or not `real`, they are only counted. */
  function reserve(t: Turn, town: Town, key: string, unit: TownUnit, work: string, real = true): Station {
    const {ctx} = t, old = ctx.db.station.key.find(key);
    const as = (kind: string, n: number): Station => ({key, roomId: t.roomId, town: town.key, work, unit: unit.creature, kind, n});
    let own = real ? openAt(t, town, key, unit, work) : undefined;
    if (!own) {
      const others = [...ctx.db.station.iter()].filter(r => r.work === work && r.key !== key);
      const counted = new Set(others.filter(r => !r.kind && r.unit === unit.creature).map(r => r.n));
      let n = 0;
      while (counted.has(n)) n++;
      own = as('', n);
    }
    if (old) ctx.db.station.key.update(own); else ctx.db.station.insert(own);
    const place = own.kind && stationKey(own), had = place ? [...ctx.db.station.iter()].find(r => r.work === work && r.key !== key && r.kind && stationKey(r) === place) : undefined;
    if (had) reserve(t, town, had.key, unitOf(town, had.unit)!, work);
    return own;
  }
  /** The place they have at that building, or another if they can't be there. */
  function theirPlace(m: Me, unit: TownUnit, work: string): Station {
    const {t, f, town} = m, own = t.ctx.db.station.key.find(f.key);
    return own && own.work === work && own.unit === unit.creature && usable(t, f, own) ? own : reserve(t, town, f.key, unit, work);
  }
  /** To their own place with nothing else to do, and there. False for who keeps none or has none they can get to, and while
   * the building is in ruins or being mended: nobody can lay a block where somebody stands. */
  function toStation(m: Me): boolean {
    const {t, c, here, unit, f} = m, {ctx} = t, row = unit.station && settles(unit) ? ctx.db.station.key.find(f.key) : undefined, w = row && ctx.db.townWork.key.find(row.work);
    if (!w || !inUse(ctx, w) || w.missing) return false;
    const own = theirPlace(m, unit, w.key), at = placeAt(ctx, own), b = h.characterOf(ctx, c.key)!.body!;
    if (!at) return false;
    if (cellOf(b.x) === at.x && cellOf(b.z) === at.z && Math.abs(b.y - at.y) < 1) { m.save({job: 'wait', at: spotIn(at), tries: 0, nextAt: t.now + SECOND}); return true; }
    const r = route(m, [at], {budget: 12000, greed: 2, ...wayTo(here, w.index)}, 'wait', spotIn(at));
    if (r === 'none') avoid(m, stationKey(own), {job: '', at: ''}); else if (r === 'later') m.save();
    return true;
  }
  /** Who has which job where, as it is now: nothing for who has none any more, and for those who had one before there
   * were such rows, or whose building is gone for good, another building with room for one more. */
  function keep(t: Turn, town: Town, works: Work[], mine: Folk[]): Station[] {
    const {ctx} = t, all = [...ctx.db.station.iter()].filter(r => r.town === town.key), out: Station[] = [];
    const at = new Map(works.map(w => [w.key, w])), without: {f: Folk, unit: TownUnit}[] = [];
    for (const {key} of mine) {
      const f = ctx.db.folk.key.find(key)!, going = ctx.db.hiring.key.find(key), unit = unitOf(town, going?.unit ?? f.unit), i = all.findIndex(r => r.key === key), row = i < 0 ? undefined : all.splice(i, 1)[0];
      if (!unit || unit.role === 'folk') { if (row) ctx.db.station.key.delete(key); continue; }
      if (row && at.has(row.work) && row.unit === unit.creature && (!going || going.work === row.work)) out.push(row); else without.push({f, unit});
    }
    for (const r of all) if (!ctx.db.folk.key.find(r.key)) ctx.db.station.key.delete(r.key);
    for (const {f, unit} of without) {
      const job = jobOf(unit), has = (w: Work) => out.filter(r => r.work === w.key && r.unit === unit.creature).length;
      const known = at.get(ctx.db.hiring.key.find(f.key)?.work ?? ctx.db.posted.key.find(f.key)?.work ?? '');
      const w = known ?? works.filter(w => w.finished && !bought(ctx, w.key) && offeredAt(job).includes(w.name)).sort((a, b) => Number(has(a) >= placesAt(job, a.name)) - Number(has(b) >= placesAt(job, b.name)) || has(a) - has(b) || a.index - b.index)[0];
      if (w) out.push(reserve(t, town, f.key, unit, w.key, settles(unit) || !!ctx.db.hiring.key.find(f.key)));
      else ctx.db.station.key.delete(f.key);
    }
    return out;
  }
  /** One building that was laid out before its rooms had any places to work at, or had them elsewhere, gets them as they are
   * now: as it would be laid out today, where that is the same building, and otherwise wherever there is room. No block of
   * it changes. */
  function refurnish(t: Turn, town: Town, here: TownHere, works: Work[]) {
    const {ctx} = t, w = works.find(w => {const by=fittings(w.name,fittingStructure(ctx,here,w)); return w.total && by && laidOut(ctx,w.key).by!==by;}), f = w && fabricOf(ctx, w.key);
    if (!w || !f || t.opened) return;
    t.opened = true;
    const structure=fittingStructure(ctx,here,w)!;
    const {rooms, stations, history} = laidOut(ctx, w.key), plan = towns!.structures[structure], has = furnished(towns!.tilesets[plan.tileset], plan), raised = w.index < OUT ? raisedAt(here, w.index) : undefined;
    const text = (cubes: Raised['cubes']) => cubes.map(c => [c.id, c.x, c.y, c.z, c.turns].join()).sort().join(';');
    const kinds = (room: string) => has.find(r => r.name === room && r.kinds.length)?.kinds ?? [];
    // Station reservations and craft state refer to a kind's ordinal in this saved list. A new
    // WFC variant must never move or reorder those anchors, even if its fittings hash changed.
    const same = raised && text(raised.cubes) === text(f.blocks) ? raised : undefined;
    const choices = same ? same.stations : refit(f, spanOf, rooms, kinds);
    // A truly unfurnished room can refine its center around its first stations, as before.
    // A saved furnished room and its reserved anchors stay where they were.
    if (!stations.length && !history.length) {
      ctx.db.townPlan.key.update({...ctx.db.townPlan.key.find(w.key)!, spots: spotsRow(w.name, same?.spots ?? rooms, choices, [], structure)});
      return;
    }
    // Only an explicit loss of capacity in the room contract retires old slots. A refit
    // can find fewer candidates on the old geometry; that does not make the old slots invalid.
    const capacity = new Map<string, number>();
    for (const room of rooms) {
      const most = new Map<string, number>();
      for (const option of has.filter(o => o.name === room.name)) {
        const count = new Map<string, number>();
        for (const kind of option.kinds) count.set(kind, (count.get(kind) ?? 0) + 1);
        for (const [kind, n] of count) most.set(kind, Math.max(n, most.get(kind) ?? 0));
      }
      for (const [kind, n] of most) capacity.set(kind, n + (capacity.get(kind) ?? 0));
    }
    const used = new Map<string, number>();
    const kept = stations.filter(s => {
      const n = (used.get(s.name) ?? 0) + 1;
      used.set(s.name, n);
      return n <= (capacity.get(s.name) ?? 0);
    }), needed = new Map<string, number>();
    for (const s of choices) needed.set(s.name, (needed.get(s.name) ?? 0) + 1);
    for (const s of kept) needed.set(s.name, (needed.get(s.name) ?? 0) - 1);
    for (const s of choices) if ((needed.get(s.name) ?? 0) > 0 && ![...rooms, ...kept].some(o => o.x === s.x && o.y === s.y && o.z === s.z)) {
      kept.push(s); needed.set(s.name, needed.get(s.name)! - 1);
    }
    ctx.db.townPlan.key.update({...ctx.db.townPlan.key.find(w.key)!, spots: spotsRow(w.name, rooms, kept, history, structure)});
  }
  // ---- Beds ----

  /** The places beside a building's beds, in the order they are numbered by (home in index.ts). */
  const bedsides = (ctx: Context, w: Work) => laidOut(ctx, w.key).stations.filter(s => s.name === BED);
  /** How many beds a building has, whole or not: as many as its rooms have places at. One whose rooms have none, like everything laid out
   * before there were any, has as many as its `homes` says, and those are nowhere in particular. On land left as it is, in a game with beds,
   * only what is still as such an old game laid it out does: anything else without a place at a bed has no bed. */
  const bedsMade = (ctx: Context, here: TownHere, w: Work): number => {
    const b = towns!.buildings[w.name], placed = b?.homes ? bedsides(ctx, w).length : 0;
    return !b?.homes || placed || bedded && here.natural && !beforeBeds(ctx, here, w) ? placed : b.homes;
  };
  /** Whether a building is as it was laid out before there were beds: by a layout kept for what stands already (`legacyStructures`), or
   * one that has them now and hasn't given this one its places yet (refurnish). */
  function beforeBeds(ctx: Context, here: TownHere, w: Work): boolean {
    const structure = fittingStructure(ctx, here, w), old = towns!.legacyStructures?.[towns!.buildings[w.name].structure];
    return !!structure && (structure === old || withBeds.has(structure) && laidOut(ctx, w.key).by !== fittings(w.name, structure));
  }
  /** Whose a building's beds and what is in it are, for residence.ts to say who may use it. */
  const residence = (ctx: Context, work: string): Residence => ({owner: ctx.db.homeOwner.key.find(work)?.owner ?? '',
    sleepers: [...ctx.db.home.iter()].filter(r => r.work === work).map(r => npcKey(r.key))});
  /** The numbers of those somebody can sleep in now: nobody has bought the building (home_owner), it is in use, or the hall, and
   * where a bed has a place of its own, there is a floor there and, with any of the building gone, still a way to it from the door. */
  function bedsIn(t: Turn, here: TownHere, w: Work): number[] {
    const {ctx} = t, made = bedsMade(ctx, here, w), placed = bedsides(ctx, w), all = Array.from({length: made}, (_, n) => n);
    if (!made || !upright(w) && !isHall(w) || bought(ctx, w.key)) return [];
    const stands = placed.length ? all.filter(n => usable(t, undefined, {work: w.key, kind: BED, n})) : all;
    if (!placed.length || !w.missing || !stands.length) return stands;
    const door = doorOf(here, w.index), got = flood(t.ground, door, {inside: (x, z) => far({x, z}, door) <= 3 || here.worksAt(x, z).includes(w.index)});
    return stands.filter(n => got.some(o => o.x === placed[n].x && o.z === placed[n].z && Math.abs(o.y - placed[n].y) <= 0.6));
  }
  /** The same for all a town has, once a turn. */
  function bedsOf(t: Turn, town: Town, here: TownHere, works: Work[]): Map<string, number[]> {
    let beds = (t.beds ??= new Map()).get(town.key);
    if (!beds) t.beds.set(town.key, beds = new Map(works.map(w => [w.key, bedsIn(t, here, w)])));
    return beds;
  }
  const bedsFor = (beds: Map<string, number[]>) => [...beds.values()].reduce((n, all) => n + all.length, 0);
  /** Whether this game has beds to walk up to in any building at all. One without goes on as it always did. */
  const bedded = !!towns?.folk && Object.values(towns.buildings).some(b => hasBeds(towns!, b));
  /** Whether a building others need is there, or comes too late in the town's own plan for them to wait for. */
  const metBy = (here: TownHere, works: Work[], n: string) => has(works, n) || here.plan.late.includes(n) && !works.some(w => w.name === n && w.finished);
  /** The jobs of a town and what it has to offer now, those at the outposts it has and is building too, and which of them somebody can come to (steps.ts attainable). */
  const workFor = (ctx: {db: Owning}, town: Town, works: Work[], met: (building: string) => boolean) => {
    const {units} = defOf(town), jobs = units.map(jobOf), folk = units.find(u => u.role === 'folk')!.creature;
    const offer: Employer = {met, workers: towns!.workers, hands: towns!.folk!.hands, posts: works.filter(w => outAt(w) && (!w.finished || upright(w))).length, places: towns!.outposts?.jobs ?? {},
      offered: (j, name) => works.filter(w => w.name === name && !outAt(w) && offers(ctx, w, j)).length};
    return {jobs, offer, reach: attainable(jobs, offer, folk)};
  };
  /** How many people a town has jobs for that somebody can come to (jobs.ts employs). */
  const jobsFor = (ctx: {db: Owning}, town: Town, works: Work[], met: (building: string) => boolean, have: {creature: string, out: boolean}[] = []): number => {
    const {jobs, offer, reach} = workFor(ctx, town, works, met);
    return employs(jobs, offer, reach, have);
  };
  /** Who has a job at an outpost of a town, or is on the way to one (spoken), and at which: they are one more than the town itself has. */
  const outFor = (ctx: Context, town: Town, here: TownHere, works: Work[], spoken: {key: string, town: string, work: string}[]): Map<string, string> =>
    new Map([...here.outposts ? ctx.db.posted.iter() : [], ...spoken].filter(r => r.town === town.key && works.some(w => w.key === r.work && outAt(w))).map(r => [r.key, r.work]));
  /** Everybody of a town once, by the job they have or are on the way to, and everybody it raises or trains. */
  const everybody = (spoken: {key: string, unit: string}[], out: ReadonlyMap<string, string>, mine: {key: string, unit: string}[], coming: {unit: string}[]) =>
    [...mine.map(f => ({creature: spoken.find(r => r.key === f.key)?.unit ?? f.unit, out: out.has(f.key)})), ...coming.map(r => ({creature: r.unit, out: false}))];
  /** The structures with beds in their rooms. */
  const withBeds = new Set(bedded ? Object.keys(towns!.structures).filter(structure => hasBeds(towns!, {structure})) : []);
  /** Who is there on the first day, where there are beds: no more than have one and a job to go to, and each has eaten what somebody raised eats. Those
   * who work come first, since nobody else builds a house. Whoever there is no room for is raised later, as anybody is (employ). */
  function settlers(t: Turn, was: Town, here: TownHere, folk: TownUnit, worker: TownUnit): Town {
    const {start} = towns!, works = worksIn(t, was), room = Math.min(bedsFor(bedsOf(t, was, here, works)), jobsFor(t.ctx, was, works, n => metBy(here, works, n)));
    let town = was;
    for (const u of [...Array(start.workers).fill(worker), ...Array(towns!.folk!.start).fill(folk)].slice(0, room)) {
      if (!covers(ownedBy(t.ctx, town).town, folk.cost)) break;
      const {born} = town, next = arrive(t, town, here, u, 0);
      if (next.born > born) town = spend(t.ctx, next, folk.cost)!;
    }
    return town;
  }
  /** Everybody has a bed of their own, one each, and keeps it whatever they become and wherever they work. Whose bed is gone gets
   * one that is free, in the building nearest to them, and who has been in the town longest chooses first. While none is free they
   * live on without, and keep theirs in mind for when it is mended. */
  function house(t: Turn, town: Town, here: TownHere, works: Work[], mine: Folk[]) {
    const {ctx} = t, beds = bedsOf(t, town, here, works), at = new Map(works.map(w => [w.key, w])), living = new Set(mine.map(f => f.key));
    const free = new Map([...beds].map(([work, all]) => [work, new Set(all)])), without = new Set(living);
    for (const r of [...ctx.db.home.iter()].filter(r => r.town === town.key)) {
      if (!ctx.db.folk.key.find(r.key)) ctx.db.home.key.delete(r.key);
      else if (free.get(r.work)?.delete(r.n)) without.delete(r.key); // also of who has just fallen, until they are gone
    }
    const age = (key: string) => Number(key.slice(key.lastIndexOf('#') + 1));
    for (const key of [...without].sort((a, b) => age(a) - age(b))) {
      const old = ctx.db.home.key.find(key), c = h.characterOf(ctx, npcKey(key)), open = works.filter(w => free.get(w.key)?.size && !bought(ctx, w.key));
      const off = (w: Work) => { const door = doorOf(here, w.index), {x, z} = c ? spot(c) : door; return Math.hypot(door.x - x, door.z - z); };
      const w = open.map(w => ({w, off: off(w)})).sort((a, b) => a.off - b.off || a.w.index - b.w.index)[0]?.w;
      if (w) {
        const n = Math.min(...free.get(w.key)!), row = {key, roomId: t.roomId, town: town.key, work: w.key, n};
        free.get(w.key)!.delete(n);
        if (old) ctx.db.home.key.update(row); else ctx.db.home.insert(row);
      } else if (old && !(at.has(old.work) && old.n < bedsMade(ctx, here, at.get(old.work)!))) ctx.db.home.key.delete(key);
    }
  }
  /** Whether a foe the town knows of is near this building's door (`folk.quiet`): nobody new comes out to meet them there,
   * and nobody is taken on to work. */
  function beset(t: Turn, town: Town, here: TownHere, w: Work): boolean {
    const near = towns!.folk?.quiet, door = doorOf(here, w.index);
    return !!near && foesOf(t, {key: '', faction: town.name} as Actor).some(o => Math.hypot(o.x - door.x, o.z - door.z) <= near);
  }
  /** Who is raised, and who of those without a job goes for which. more: whether there is, or could be, somebody for one in arms. */
  function employ(t: Turn, was: Town, here: TownHere, all: Work[], mine: Folk[], coming: {key: string, unit: string}[],
      met: (building: string) => boolean): {town: Town, more: boolean} {
    // What somebody has bought is theirs: the town raises nobody there, and has no job to give in it.
    const {ctx, now, roomId} = t, works = all.filter(w => !bought(ctx, w.key)), def = towns!.folk!, units = defOf(was).units, folk = units.find(u => u.role === 'folk')!;
    let town = was;
    const spoken = [...ctx.db.hiring.iter()].filter(r => r.town === town.key), numbers = new Map<string, number>();
    const count = (creature: string) => numbers.get(creature) ?? 0, add = (creature: string) => numbers.set(creature, count(creature) + 1);
    const out = outFor(ctx, town, here, works, spoken);
    // Who goes from one job to another has the one until they have learnt the other, and takes up a place in both.
    for (const f of mine) if (!out.has(f.key)) { const to = spoken.find(r => r.key === f.key)?.unit; if (!to || f.unit !== folk.creature) add(f.unit); if (to) add(to); }
    for (const r of coming) add(r.unit);
    const held = keep(t, town, works, mine), workers = () => units.reduce((n, u) => n + (u.role === 'worker' ? count(u.creature) : 0), 0);
    let idle = mine.filter(f => f.unit === folk.creature && !spoken.some(r => r.key === f.key)).map(f => ctx.db.folk.key.find(f.key)!);
    const open = bedsOf(t, town, here, works), homes = works.filter(w => open.get(w.key)?.length), beds = bedsFor(open), have = everybody(spoken, out, mine, coming),
      jobs = jobsFor(ctx, town, works, met, have), most = Math.min(beds, jobs);

    // With nobody left who works, what the next one eats and is paid may come out of what was put by for war.
    if (!workers()) {
      const has = ownedBy(ctx, town), back = least(less(plus(folk.cost, units.find(u => u.role === 'worker')!.cost), has.town), has.war);
      if (total(back)) town = own(ctx, town, {town: plus(has.town, back), war: less(has.war, back)});
    }
    // Each building with a job to give tells one at a time, and the nearest who hears of it goes.
    const purse = ownedBy(ctx, town), apart = garrisoned(ctx, town);
    purse.town = less(purse.town, owed(ctx, town, 'town'));
    purse.war = apart ? less(purse.war, owed(ctx, town, 'war')) : purse.town;
    const cheap = def.relief && workersOf(ctx, town) * 2 < def.hands;
    // But an outpost comes first, and has all it has places for on their way at once: it is a long way there, and a
    // town always has one more to take on, so by then nobody would be left for it.
    // What a job takes besides its price is put by for them as they set out: a set out of the town's stores, and a place at the
    // building. Of those jobs as many are learnt there at once as it has places.
    let shelves = new Map<string, ReturnType<typeof piecesOf>>();
    const from = (w: Work) => { let all = shelves.get(w.key); if (!all) shelves.set(w.key, all = fitting(ctx, town, w)); return all; };
    const made = (u: TownUnit, w: Work, key?: string) => u.kit ? setFrom(u.kit, item => from(w).filter(i => i.def === item).length, u.role === 'worker' && workers() >= def.hands ? undefined : u.least, key === undefined ? {} : wornBy(ctx, key)) : {};
    const fits = (u: TownUnit, w: Work, key: string) => { const set = made(u, w, key); return !!set && roomy(ctx, town, u, key, set); };
    const as = (creature: string) => units.find(u => u.creature === creature)!;
    const thereAt = (w: Work) => { const all = mine.filter(f => out.get(f.key) === w.key).map(f => spoken.find(r => r.key === f.key)?.unit ?? f.unit); return (c: string) => all.filter(o => o === c).length; };
    // An outpost opens its places only once it stands, long after it is begun, and by then everybody may have a job and every
    // bed be taken. So with enough to go on a raid already, no more are taken on for that while those without a job, and those
    // there is still a bed and a job for, are only as many as the outposts it builds or has are short of. One in ruins, or gone, asks for nobody.
    const without = () => idle.length + coming.filter(r => r.unit === folk.creature).length, living = () => mine.length + coming.length;
    const short = () => works.reduce((n, w) => n + (outAt(w) && (!w.finished || upright(w)) ? waitingFor(units.map(jobOf), towns!.outposts!.jobs, thereAt(w), j => !advanced(as(j.creature), folk.creature) && (j.needs ?? []).every(met)) : 0), 0);
    const ready = () => { const watch = watchOf(t, town, here); return mine.filter(f => goesOut(town, f.unit) && !spoken.some(r => r.key === f.key) && !watch.get(f.key)?.stays).length; };
    const enough = short() > 0 && ready() >= towns!.raid.size, spare = () => without() - (enough ? Math.max(0, short() - Math.max(0, most - living())) : 0);
    // But whatever stands ready to ride with nobody to ride it takes one of them: it is paid for already.
    const stands = (u: TownUnit) => !!built(u) && !u.master && readyFor(ctx, town, u) > 0;
    const later = (creature: string) => enough && marches(as(creature).role) && !stands(as(creature)) && spare() <= 0;
    const asked = (w: Work, can: (u: TownUnit) => boolean): Hiring => {
      const jobs = units.map(u => ({...jobOf(u), ...cheap && u.role === 'worker' && {cost: least(u.cost, purse.town)}}));
      return {jobs, stands: (name: string) => works.filter(o => o.name === name && offers(ctx, o, folk)).length, met, count, workers: towns!.workers, hands: def.hands, purse,
        here: (creature: string) => held.filter(r => r.work === w.key && r.unit === creature).length,
        lacks: (creature: string) => { const u = as(creature); return readyFor(ctx, town, u, u.at === w.name ? w.key : undefined) > 0 ? undefined : built(u)!.cost; },
        can: (creature: string) => can(as(creature))};
    };
    /** They set out for it: a place there, a set to put on and its price are spoken for from now on. */
    const send = (key: string, unit: TownUnit, w: Work, cost: Price) => {
      const row = {key, roomId, town: town.key, work: w.key, unit: unit.creature, until: 0n};
      if (unit.kit) { setAside(ctx, key, made(unit, w, key)!, w.key, from(w)); shelves = new Map(); }
      ctx.db.hiring.insert(row);
      spoken.push(row);
      const i = held.findIndex(r => r.key === key);
      if (i >= 0) held.splice(i, 1);
      held.push(reserve(t, town, key, unit, w.key));
      if (outAt(w)) out.set(key, w.key); else add(unit.creature);
      release(ctx, ctx.db.folk.key.find(key)!);
      const pays = ROLES[unit.role].purse === 'war' && apart ? 'war' : 'town';
      purse[pays] = less(purse[pays], cost);
      if (!apart) purse.war = purse.town;
    };
    const first = (u: TownUnit, w: Work) => !advanced(u, folk.creature) && (!u.kit || !!made(u, w) && !!openAt(t, town, '', u, w.key));
    for (const w of [...works].sort((a, b) => Number(outAt(b)) - Number(outAt(a)))) {
      const busy = !outAt(w) && spoken.some(r => r.work === w.key);
      if (!idle.length || busy && !units.some(u => u.kit && learntAt(u, w))) continue;
      const shut = beset(t, town, here, w), hiring = {...asked(w, u => first(u, w) && (!busy || !!u.kit)), later};
      // With a foe at the door nobody is taken on to work there, but the town still counts the workers it has: enough of
      // them, and it calls to arms. To an outpost, far off, nobody sets out before the foe is gone.
      const job = outAt(w) ? inUse(ctx, w) && !shut ? posting(hiring, towns!.outposts!.jobs, thereAt(w)) : undefined
        : openings(hiring, w.name).find(j => !(shut && j.role === 'worker') && offers(ctx, w, as(j.creature)));
      const near = job && closest(idle.filter(f => !blocked(t, f, w.key)).map(f => ({key: f.key, ...spot(t.people.find(c => c.key === npcKey(f.key))!)})), doorOf(here, w.index), outAt(w) || def.wanders ? Infinity : def.near);
      if (!job || !near) continue;
      send(near.key, as(job.creature), w, job.cost);
      numbers.set(folk.creature, count(folk.creature) - 1);
      idle = idle.filter(f => f.key !== near.key);
    }
    // Then whoever goes from the job they have to another, one from each building in a look, and never on what
    // somebody without a job is waiting for the town to be able to pay.
    const further = units.filter(u => advanced(u, folk.creature));
    for (const w of further.length ? works : []) {
      const here = further.filter(u => learntAt(u, w) && offers(ctx, w, u));
      if (!here.length || !inUse(ctx, w)) continue;
      const who = new Map<string, string | undefined>(), pick = (u: TownUnit) => { if (!who.has(u.creature)) who.set(u.creature, hopeful(u, w)); return who.get(u.creature); };
      const hiring = asked(w, u => here.includes(u) && !!pick(u)), there = outAt(w) ? holders(ctx, w.key).map(r => r.unit) : [];
      const job = outAt(w) ? posting(hiring, towns!.outposts!.jobs, c => there.filter(o => o === c).length) : openings(hiring, w.name)[0];
      if (!job) continue;
      const waits = idle.length ? unpaid({...asked(w, u => first(u, w)), later}).filter(o => ROLES[o.role].purse === ROLES[job.role].purse || !apart) : [];
      if (!waits.some(o => parts(o.cost).some(([what]) => job.cost[what]))) send(pick(as(job.creature))!, as(job.creature), w, job.cost);
    }

    /** Who takes that job there next, of those who have the one it is taken from: not somebody on a raid, with their hands full,
     * whom the town can't spare, for whom there is no whole set yet with what they have on, who has no room for what comes off,
     * or who has gone further at such a building before. Nobody comes in from an outpost for it, nor goes out to one; on land left as it is, where all a town has stands out in the
     * country, that is only what is by an outpost. A master comes from their own trade there, and is who has been in the town longest
     * (masters.ts); of the rest it is the nearest. */
    function hopeful(u: TownUnit, w: Work): string | undefined {
      const resting = (ctx.db.facility.key.find(w.key)?.ready ?? 0n) > now || spoken.some(r => r.work === w.key && as(r.unit)?.cooldown);
      if (u.cooldown && resting) return undefined;
      const stays = mine.flatMap(f => ctx.db.folk.key.find(f.key) ?? []).filter(f => !spoken.some(r => r.key === f.key));
      const role = (f: Folk) => unitOf(town, f.unit)?.role ?? 'folk', posted = (f: Folk) => here.outposts ? ctx.db.posted.key.find(f.key)?.work : undefined;
      const able = stays.filter(f => may({creature: f.unit, been: beenAt(ctx, f.key)}, u, w.name, folk.creature) && !f.raid && !total(loadOf(ctx, f)) && !onWay(t, town).some(i => i.owner === loadBy(f.key)) && !blocked(t, f, w.key) &&
        (centreOf(here, w.index) ? posted(f) === w.key : !postOf(ctx, here, f.key)) && (!u.master || held.some(r => r.key === f.key && r.work === w.key)) &&
        spares(role(f), u.role, {same: stays.filter(o => o.unit === f.unit).length, workers: stays.filter(o => role(o) === 'worker' && !posted(o)).length, hands: def.hands, holding: stays.filter(o => holds(role(o))).length}, !!u.master) &&
        fits(u, w, f.key) && !!openAt(t, town, f.key, u, w.key));
      const at = able.flatMap(f => { const c = t.people.find(c => c.key === npcKey(f.key)); return c?.health && c.body && !c.mount ? [{key: f.key, ...spot(c)}] : []; });
      if (!u.master) return closest(at, doorOf(here, w.index), Infinity)?.key;
      const fit = new Set(at.map(o => o.key));
      return heir({from: '', becomes: u.creature, work: w.key}, held.map(r => ({key: r.key, unit: fit.has(r.key) ? '' : r.unit, work: r.work, free: fit.has(r.key)})));
    }

    // And each home raises one at a time.
    const begin = (w: Work, price: Price) => {
      town = spend(ctx, town, price)!;
      const row = {key: w.key, roomId, town: town.key, unit: folk.creature, until: now + micros(folk.seconds)};
      ctx.db.training.insert(row);
      coming.push(row);
      add(folk.creature);
    };
    // No more wait for a job than there is pay for, but one: a poor town has better use for what they eat.
    const pay = units.find(u => u.role === 'worker')!.cost;
    const paid = () => def.wages === undefined || !without() || covers(plus(ownedBy(ctx, town).town, ownedBy(ctx, town).war), plus({}, pay, without() + 1));
    for (const w of homes) if (!coming.some(r => r.key === w.key) && !beset(t, town, here, w) && paid() &&
      raises(folk, {beds, jobs, living: living(), idle: without(), workers: workers(), food: ownedBy(ctx, town).town}, def)) begin(w, folk.cost);
    // With nobody left who works or could, the hall raises one more, whatever its `homes` say: for what anybody eats, which the town
    // has kept by (raises, wanted). Without that it is gone for good, unless the pack grants it `relief`: then for whatever there is.
    // Where there are beds to walk up to, nobody is ever raised without one that is free and the whole of that food, then neither (above).
    if (!bedded && !workers() && !without() && !coming.some(r => r.key === works[0].key) && !beset(t, town, here, works[0])) {
      const has = ownedBy(ctx, town).town;
      if (def.relief || covers(has, folk.cost)) begin(works[0], least(folk.cost, has));
    }
    return {town, more: living() < most || spare() > 0};
  }
  /** With nobody at work and too little gold to pay the first who would be (`folk.digs`), whoever waits digs for that,
   * and brings it home, as a worker does. Not with a foe in sight. */
  function scrape(m: Me): boolean {
    const {t, c, f, here, town} = m, {ctx, now} = t, row = ctx.db.town.key.find(town.key)!, load = total(loadOf(ctx, f));
    if (!towns!.folk!.digs) return false;
    const held = t.folk.reduce((n, o) => n + (o.town === town.key ? ctx.db.folk.key.find(o.key)?.gold ?? 0 : 0), 0);
    const short = !workersOf(ctx, row) && purseOf(ctx, row).gold + held < (defOf(row).units.find(u => u.role === 'worker')!.cost.gold ?? 0);
    const digs = short && load < towns!.load && !!row.ore && !blocked(t, f, 'mine') && !nearestFoe(t, c, f, SIGHT), job = digs ? 'mine' : 'store';
    if (!digs && !load) return false;
    if (now < c.readyAt) { m.save(); return true; }
    if (f.job === job && t.scene) {
      h.perform(ctx, h.characterOf(ctx, c.key)!, {act: 'work', task: {on: job}}, t.scene);
      const {gold, wood, fx, fz} = ctx.db.folk.key.find(f.key)!;
      m.save({gold, wood, fx, fz, tries: 0, legAt: now});
      if (ctx.db.npcBody.key.find(f.key)!.readyAt > now) return true;
    }
    if (!digs) { fetchOrCarry(m, new Set()); return true; }
    const {x, z} = here.site.mine, taken = new Set(t.people.filter(o => o.key !== c.key).map(o => cellOf(o.x) + ',' + cellOf(o.z)));
    const r = route(m, [{x, z, y: 0}], {done: n => far(n, {x, z}) <= 2 && Math.abs(n.y) < 1 && !taken.has(n.x + ',' + n.z)}, 'mine', '', '');
    if (r === 'none') giveUp(m, 'mine'); else if (r === 'later') m.save();
    return true;
  }
  /** Whether that is in a town, or near it. */
  const nearTown = ({site: {x, z, size: n}}: TownHere, o: {x: number, z: number}) => o.x >= x - NEARS && o.z >= z - NEARS && o.x < x + n + NEARS && o.z < z + n + NEARS;
  /** How many foes are in this town, or near it. */
  function foesAbout(t: Turn, town: Town, here: TownHere): number {
    let n = t.about.get(town.key);
    if (n === undefined) {
      // Another town's who are neither on a raid nor after anybody are on their way home: nobody waits outside for them. Nor for a likeness or somebody called.
      const home = new Set(t.folk.filter(f => !f.raid && !f.foe).map(f => npcKey(f.key)));
      t.about.set(town.key, n = foesOf(t, {key: '', faction: town.name} as Actor).filter(o => !home.has(o.key) && !isLikeness(o.key) && !isCalled(o.key) && nearTown(here, o)).length);
    }
    return n;
  }
  /** Whether more foes are in this town, or near it, than those of its own who are there to fight can hold off. */
  function overrun(t: Turn, town: Town, here: TownHere): boolean {
    let is = t.overrun.get(town.key);
    if (is === undefined) {
      const foes = foesAbout(t, town, here);
      const own = foes ? t.folk.filter(f => f.town === town.key && brave(unitOf(town, f.unit))).map(f => t.people.find(c => c.key === npcKey(f.key))).filter(c => c && nearTown(here, spot(c))).length : 0;
      t.overrun.set(town.key, is = foes > HOLDS * own);
    }
    return is;
  }
  /** With the town overrun nobody stays in it who can't fight and isn't called to learn it (`folk.flees`): out to its mine
   * or its forest, by a gate no foe is near, and a worker digs meanwhile. True while there is nothing else for them to do. */
  function flee(m: Me): boolean {
    const {t, c, f, here, town, unit} = m, {ctx, now} = t, at = spot(c);
    if (!overrun(t, town, here) || !within(here, at) && postOf(ctx, here, f.key)) return false;
    // Whoever is called to arms goes and learns it: with them gone too, the next raid would find nobody to hold the town.
    const call = ctx.db.hiring.key.find(f.key);
    if (call && brave(unitOf(town, call.unit))) return false;
    if (now < c.readyAt) { m.save(); return true; }
    type Spot = {x: number, z: number};
    const foes = foesOf(t, c), off = (p: Spot) => foes.reduce((d, o) => Math.min(d, Math.hypot(o.x - p.x, o.z - p.z)), Infinity);
    const stop = () => { release(ctx, m.f); m.again(); m.save({job: 'flee', nextAt: now + SECOND}); return true; };
    // On the way out already, unless a foe has got there first.
    const own = claimOf(f), job = f.job === 'gate' ? own.job : f.job, path = pathOf(ctx, f), end = path[path.length - 1];
    if (going(m) && end && ['mine', 'tree', 'deposit', 'flee'].includes(job) && off(end) > SIGHT) { walkOn(m); return true; }
    const {mine, forest, x, z} = here.site, row = ctx.db.town.key.find(town.key)!, taken = new Set(t.people.filter(o => o.key !== c.key).map(o => cellOf(o.x) + ',' + cellOf(o.z)));
    const go = (to: Spot & {y?: number}, near: number, job: string, where = (_: Node) => true) => {
      const r = route(m, [{x: to.x, z: to.z, y: to.y ?? 0}], {done: n => far(n, to) <= near && where(n) && !taken.has(n.x + ',' + n.z)}, job, '', '');
      if (r === 'later') m.save();
      return r !== 'none' || stop();
    };
    if (within(here, at) && (!here.natural || walledIn(here))) {
      // Out by the nearest gate they are at well before any foe is; with none, as far from them as the town goes.
      const gate = here.plan.gates.map(g => ({x: x + g.out.x, z: z + g.out.z})).filter(g => off(g) > far(g, at) + 2 * SIGHT).sort((p, q) => far(p, at) - far(q, at))[0];
      if (gate) return go(gate, 4, 'flee', n => !within(here, n));
      const doors = worksIn(t, town).filter(w => w.name !== 'ring').map(w => doorOf(here, w.index)), last = doors.sort((p, q) => off(q) - off(p))[0];
      return !last || far(last, at) <= 4 ? stop() : go(last, 3, 'flee');
    }
    // Whoever can still dig goes to the mine for it, if no foe is about there.
    const can = unit.role === 'worker' && !!row.ore && total(loadOf(ctx, f)) < towns!.load;
    const safe = [mine, forest].filter(p => off(p) > 2 * SIGHT).sort((p, q) => can ? (p === mine ? -1 : 1) : far(p, at) - far(q, at))[0], digs = can && safe === mine;
    if (!safe) return stop();
    if (!digs) return far(at, safe) <= 6 ? stop() : go(safe, 5, 'flee');
    if (f.job === 'mine' && t.scene) {
      h.perform(ctx, h.characterOf(ctx, c.key)!, {act: 'work', task: {on: 'mine'}}, t.scene);
      const {gold, wood, fx, fz} = ctx.db.folk.key.find(f.key)!;
      m.save({gold, wood, fx, fz, tries: 0, legAt: now});
      if (ctx.db.npcBody.key.find(f.key)!.readyAt > now) return true;
    }
    return go(safe, 2, 'mine', n => Math.abs(n.y) < 1);
  }
  /** Those of the towns who are out for wood, or for a walk, and never go after anybody first. */
  const harmlessIn = (t: Turn): Set<string> => t.harmless ??= new Set(t.folk.filter(f => { const town = t.ctx.db.town.key.find(f.town), u = town && unitOf(town, f.unit); return u && !fights(u.role); }).map(f => npcKey(f.key)));
  /** The foes near somebody that are any danger to them: not those of another town who are out for wood, or for a walk. */
  function threatsTo(m: Me, within: number, unseen = false): Foe[] {
    const {t, c} = m, b = c.body!;
    const harmless = harmlessIn(t);
    return foesOf(t, c).filter(o => !harmless.has(o.key) && Math.abs(o.y - b.y) < 7 && Math.hypot(o.x - b.x, o.z - b.z) <= within && (unseen || h.canSee(t.scene.world, c, o)));
  }
  /** Somebody who is no fighter and has nothing in their hands puts up their fists, against whoever is any danger to
   * them and near enough to hit: only with nowhere to run, or nothing that has them run. They go after nobody. */
  function scrap(m: Me): boolean {
    const {t, c: was, f, unit} = m, {ctx, now} = t;
    if (ROLES[unit.role].fights || !foesOf(t, was).length) return false;
    const c = h.characterOf(ctx, was.key), b = c?.body;
    if (!c?.health || !b || b.vy || b.grip || now < c.readyAt + micros(unit.rest ?? 0) || !h.bare(ctx, c)) return false;
    const off = (o: Target) => Math.hypot(o.x - b.x, o.z - b.z) || 1;
    for (const foe of threatsTo({...m, c}, ARM).sort((p, q) => off(p) - off(q))) {
      const facing = {x: (foe.x - b.x) / off(foe), z: (foe.z - b.z) / off(foe)}, punch = h.attackOn(ctx, c, foe, facing, t.scene.world);
      if (!punch) continue;
      m.save({foe: foe.key, fx: facing.x, fz: facing.z, legAt: now});
      h.perform(ctx, c, punch, t.scene);
      return true;
    }
    return false;
  }
  /** With a foe near, whoever has no job and nothing to fight with (`folk.shelters`) runs to one of their own in arms: by them,
   * off the foe and with them in between if there is room, by a way that isn't past the foe. With nobody there to run to,
   * wherever is farthest from it. What they were called for stays theirs, and they go on with it once it is clear. True while it isn't. */
  function shelter(m: Me): boolean {
    const {t, c, here, town} = m, {ctx, now} = t, own = claimOf(m.f), hid = own.job === SHELTER, call = ctx.db.hiring.key.find(m.f.key);
    // Whoever is learning to fight has all but done it.
    if (call?.until && brave(unitOf(town, call.unit))) return false;
    const threats = threatsTo(m, hid ? CALM : SIGHT), b = c.body!, by = (n: Node, g: Node, room: number) => far(n, g) <= room && Math.abs(n.y - g.y) < 1;
    const bodyOf = (f: Folk) => { const o = h.characterOf(ctx, npcKey(f.key)); return o?.health && o.body && !o.body.grip ? {key: o.key, x: o.body.x, z: o.body.z, y: o.body.y} : undefined; };
    /** Their own in arms, near enough to run to. */
    const inArms = () => overrun(t, town, here) ? [] : t.folk.flatMap(f => {
      if (f.town !== town.key || f.key === m.f.key || !brave(unitOf(town, f.unit)) || ctx.db.folk.key.find(f.key)?.raid) return [];
      const o = bodyOf(f);
      return o && Math.abs(o.y - b.y) < 3 && far(o, b) <= GUARDED ? [o] : [];
    });
    const path = pathOf(ctx, m.f), end = path[path.length - 1], gate = m.f.job === 'gate';
    if (!threats.length) {
      // They don't turn back half way, to run again: nor at the first corner that hides who they run from, who is still about,
      // while whoever they run to is still there to run to, and by where they are bound for.
      if (hid && own.target && going(m) && threatsTo(m, CALM * 2, true).length) {
        const to = inArms().find(o => o.key === own.target);
        if (to && (gate || by(end, to, BESIDE + 2))) { walkOn(m); return true; }
      }
      if (hid) { const {nextAt} = m.f; release(ctx, m.f); m.again(); m.save({nextAt, legAt: now}); }
      return false;
    }
    if (now < c.readyAt) { m.save(); return true; }
    const off = (p: {x: number, z: number}) => offFrom(threats, p), at = {x: cellOf(b.x), z: cellOf(b.z), y: b.y}, armed = inArms(), {taken, clear} = standing(m);
    const stay = (target: string) => { ctx.db.route.key.delete(m.f.key); m.save({job: SHELTER, at: claim(target), leg: 0, tries: 0, legAt: now, nextAt: now + TURN * 5n}); return true; };
    const crowd = (x: number, z: number, y: number) => stoodOn(t, x, z, y, c.key) ? CROWDED : 0;
    /** Off from them by themselves, with so much of a look for where to. */
    const away = (target: string, budget?: number) => {
      const from = startOf(t, b, c.key), inside = atHome(here);
      const way = refuge(groundFor(t, c), from, threats, CALM, {will: n => !taken.has(n.x + ',' + n.z) && clear(n), extra: crowd, spent: t.spent, budget, ...inside(at.x, at.z) && {inside}});
      if (!way?.length) return stay(target);
      setOut(ctx, m.f, from.aside ? [{x: from.x, z: from.z, y: from.y, move: 'walk'}, ...way] : way);
      m.save({job: SHELTER, at: claim(target), leg: 0, legAt: now, tries: 0});
      walkOn(m);
      return true;
    };
    // On the way there already, while it is still a good place to go and no foe has got in between.
    const to = armed.find(o => o.key === own.target);
    if (hid && going(m)) {
      const keep = Math.min(WARY, off(at)) - 1;
      const good = off(end) >= KEEPS && path.slice(m.f.leg, m.f.leg + 8).every(l => off(l) >= keep) && (gate || !own.target || !!to && by(end, to, BESIDE + 2));
      if (good) { walkOn(m); return true; }
    }
    // By somebody who looks after them.
    const beside = armed.find(o => by(at, o, BESIDE + 1) && Math.hypot(o.x - b.x, o.z - b.z) >= CLEAR);
    if (beside && off(at) >= KEEPS - 1 && clear(at)) return stay(beside.key);
    const guards = armed.filter(o => !blocked(t, m.f, o.key, o)).sort((p, q) => far(p, b) - far(q, b)).slice(0, 6), fear = dread(threats, at);
    if (guards.length) {
      const safe = (n: Node) => off(n) >= KEEPS && guards.some(g => by(n, g, BESIDE) && Math.hypot(n.x - g.x, n.z - g.z) >= 1.5 && off(n) >= off(g)) && !taken.has(n.x + ',' + n.z) && clear(n);
      const r = route(m, guards.map(g => ({x: cellOf(g.x), z: cellOf(g.z), y: g.y})), {done: safe, budget: 5000, extra: (x, z, y) => fear(x, z) + crowd(x, z, y)},
        SHELTER, last => claim(guards.filter(g => by(last, g, BESIDE)).sort((p, q) => far(p, last) - far(q, last))[0]?.key ?? ''));
      if (r === 'found') { walkOn(m); return true; }
      // Others had all the looking there is this turn. Wherever they were bound for may be right by the foe: they keep only to a way
      // they ran by already, while it takes them no nearer. Otherwise a few steps off, which is little to look for, and again next time.
      if (r === 'later') { if (hid && going(m) && heeds(path, m.f.leg, threats, at)) { walkOn(m); return true; } return away(LATER, 150); }
      avoid(m, guards.map(g => g.key), {}, undefined, SECOND * 5n);
    }
    // Nobody: away from them. Where they are will do once it is as far as this.
    if (off(at) >= SIGHT && clear(at)) return stay('');
    return away('');
  }
  /** Where others are, and where somebody with nothing to do may stand: off what is still to be built or mended, and off
   * the ground before a door. */
  function standing(m: Me): {taken: Set<string>, clear: (n: {x: number, z: number}) => boolean} {
    const {t, c, here, town} = m, works = worksIn(t, town), open = new Set(works.filter(w => w.missing).map(w => w.index));
    const doors = works.filter(w => !isStreet(w.name) && w.name !== 'ring').map(w => doorOf(here, w.index));
    return {taken: new Set(t.people.filter(o => o.key !== c.key).map(o => cellOf(o.x) + ',' + cellOf(o.z))),
      clear: n => !doors.some(d => far(d, n) <= 2) && !here.worksAt(n.x, n.z).some(i => open.has(i))};
  }

  const SHELTER = 'shelter', LATER = 'later', STROLL = 'stroll', LINGER = 'linger';
  /** What nobody waits for: they may as well see to something of their own. */
  const IDLE = new Set(['rest', 'wait', 'ward', 'look', STROLL, LINGER]);
  /** The ground a building stands on, both ends in it. */
  function groundsOf(here: TownHere, work: number): {minX: number, minZ: number, maxX: number, maxZ: number} | undefined {
    const out = outpostOf(here, work || hallWork(here));
    if (out) return out;
    const w = here.plan.works[work], s = w && !w.cells && towns!.structures[w.structure];
    if (!s) return undefined;
    const {tileSize} = towns!.tilesets[s.tileset], odd = w.turns & 1, minX = here.site.x + w.tx * tileSize, minZ = here.site.z + w.tz * tileSize;
    return {minX, minZ, maxX: minX + (odd ? s.depth : s.width) * tileSize - 1, maxZ: minZ + (odd ? s.width : s.depth) * tileSize - 1};
  }
  /** Nobody has a job for them (`folk.wanders`): to a corner of any building of the town that stands, outside it, one at its
   * outposts too, a moment there, and on to another. One they can't get to they leave alone for a while. Which is by the
   * room's seed, who they are and the second it is: the same again each time it is played. */
  function wander(m: Me): boolean {
    if (!towns!.folk!.wanders) return false;
    const {t, c, f, here, town, unit} = m, {ctx, now} = t, own = claimOf(f), b = h.characterOf(ctx, c.key)!.body!, at = {x: cellOf(b.x), z: cellOf(b.z)};
    const roll = (salt: number) => mix(t.seed, share(f.key), Number(now / SECOND), salt) >>> 0, {taken, clear} = standing(m);
    if (f.job === STROLL && clear(at) && !taken.has(at.x + ',' + at.z)) { m.save({job: LINGER, at: String(now + SECOND * BigInt(2 + roll(0x7763) % 4)), tries: 0, legAt: now, nextAt: now + SECOND}); return true; }
    if (f.job === LINGER && now < BigInt(f.at) && clear(at)) { m.save({nextAt: now + SECOND}); return true; }
    const others = new Set(t.folk.filter(o => o.town === f.town && o.key !== f.key).flatMap(o => ctx.db.folk.key.find(o.key) ?? []).map(claimOf).filter(o => o.job === STROLL).map(o => o.target));
    const threats = towns!.folk!.shelters ? threatsTo(m, CALM * 4) : []; // not to where there is a foe
    const all = worksIn(t, town).flatMap(w => {
      const g = !isStreet(w.name) && w.name !== 'ring' && w.finished && !w.missing ? groundsOf(here, w.index) : undefined, y = w.index < OUT ? here.site.base : 0;
      const corners = g ? [g.minX, g.maxX].flatMap(x => [g.minZ, g.maxZ].map(z => ({x, z, y}))).map((p, i) => ({...p, key: w.key + '#' + i})).filter(p => !others.has(p.key) && !blocked(t, f, p.key) && offFrom(threats, p) > CALM) : [];
      return corners.length ? [{w, g: g!, corners}] : [];
    });
    // Through a gate, and on to the same.
    const same = f.job === 'gate' && own.job === STROLL ? all.flatMap(o => o.corners.filter(p => p.key === own.target).map(p => ({...o, p})))[0] : undefined;
    const elsewhere = all.filter(o => o.corners.every(p => far(p, at) > 4)), some = elsewhere.length ? elsewhere : all;
    if (!same && (!some.length || f.tries >= 3)) return false;
    const pick = some[roll(0x7764) % some.length], {w, g, p} = same ?? {...pick, p: pick.corners[roll(0x7765) % pick.corners.length]};
    const beside = w.index >= OUT ? besideOf(here, outpostOf(here, w.index)!) : (x: number, z: number) => x <= g.minX || x >= g.maxX || z <= g.minZ || z >= g.maxZ;
    const paved = (n: Node) => n.y > p.y + 0.6 || !!here.raised?.(n.x, n.z);
    const r = route(m, [p], {...wayTo(here, w.index), done: n => far(n, p) <= 3 && Math.abs(n.y - p.y) < 1 && beside(n.x, n.z) && !paved(n) && !taken.has(n.x + ',' + n.z) && clear(n)}, STROLL, claim(p.key));
    if (r === 'none') avoid(m, p.key, {job: '', at: '', tries: f.tries + 1, nextAt: now + SECOND}); else if (r === 'later') m.save();
    return true;
  }
  /** Somebody without a job, or on the way to another: over to the building that has one for them, to learn it inside, or out of everybody's way. */
  function seek(m: Me) {
    const {t, c, f, here, town} = m, {ctx, now} = t, row = ctx.db.hiring.key.find(f.key), w = row && ctx.db.townWork.key.find(row.work);
    if (f.job === 'out' && breakOut(m)) return;
    // Nobody learns anything from up there: what they ride goes back in its place first.
    if (row && c.mount && park(m)) return;
    if (!row || !w) { if (!scrape(m) && !wander(m)) rest(m); return; }
    // At the place they have there, if one can be had; else by the door, as near as there is room.
    const work = asLearnt(ctx, town, row.unit)!, own = theirPlace(m, work, w.key), post = placeAt(ctx, own);
    const at = post ?? roomOf(ctx, town, here, w.index, ''), there = (n: Node) => far(n, at) <= (post ? 0 : 2) && Math.abs(n.y - at.y) < 1;
    const stay = () => m.save({job: 'learn', at: '', tries: 0, legAt: now, nextAt: now + SECOND});
    // Not theirs after all: somebody else may have it, and they something else.
    const leave = () => { if (!row.until) forget(ctx, row); giveUp(m, w.key); };
    if (!post && !row.until && (m.unit.role !== 'folk' || work.kit)) { leave(); return; } // no place there for them any more
    const b = h.characterOf(ctx, c.key)!.body!;
    if (there({x: cellOf(b.x), z: cellOf(b.z), y: b.y})) {
      if (row.until) { stay(); return; }
      // What there was to do it with may be gone by now: then it costs them nothing to do something else.
      if (readyFor(ctx, town, work, w.key) < 0) { leave(); return; }
      if (now < c.readyAt) { m.save(); return; }
      h.perform(ctx, h.characterOf(ctx, c.key)!, {act: 'work', task: {on: 'job'}}, t.scene);
      if (!ctx.db.hiring.key.find(f.key)!.until) { leave(); return; }
      const {fx, fz} = ctx.db.folk.key.find(f.key)!;
      m.save({fx, fz});
      stay();
      return;
    }
    if (!row.until && blocked(t, f, w.key)) { leave(); return; }
    const taken = new Set(t.people.filter(o => o.key !== c.key).map(o => cellOf(o.x) + ',' + cellOf(o.z)));
    const r = route(m, [at], {...wayTo(here, w.index), done: n => there(n) && !taken.has(n.x + ',' + n.z)}, 'learn', w.key);
    if (r === 'none') { if (post) avoid(m, stationKey(own), {job: '', at: ''}); else leave(); } else if (r === 'later') m.save();
  }

  /** What is on the anvils. A piece that is done lies by it until one of the
   * soldiers comes for it (gather), or whoever else gets there first. The next
   * is whichever most of them at home would take, begun once the last wanted one
   * is gone, and paid from what was put by for soldiers, so long as the next of
   * those can still be trained. */
  function smiths(t: Turn, town: Town, here: TownHere, works: Work[], making: {key: string, unit: string, until: bigint}[], mine: Folk[],
      pays: (cost: Price) => boolean, back: (key: string, work: string) => boolean) {
    const {ctx, now, roomId} = t;
    let home: Actor[] | undefined;
    for (const r of making) {
      const at = r.key.slice(0, -FORGE.length), its = lived(ctx, at) ? undefined : works.find(w => w.key === at);
      if (its && towns!.buildings[its.name]?.forges) continue;
      // Begun before the game had its people make them, or where nothing is made now: it is finished all the same, and goes on a shelf. With no
      // shelf for it, or nobody to say what it is, what went into it comes back. So it does at once if the building is gone or is
      // somebody's home, whatever it was to be: nothing of the town's is done there. Until then it stays.
      const item = r.unit.slice(FORGE.length), known = !!its && Object.values(towns!.buildings).some(b => b.recipes?.some(o => o.items?.[item]));
      if (known && now < r.until) continue;
      const shelf = known ? shelfFor(ctx, town, item, at, true) || at : '';
      if (!shelf && !back(r.key, at)) continue;
      ctx.db.training.key.delete(r.key); ctx.db.paidFor.key.delete(r.key);
      if (shelf) made(ctx, roomId, town.key, item, shelf, at);
    }
    for (const w of works) {
      const forges = towns!.buildings[w.name]?.forges;
      if (!forges || !inUse(ctx, w)) continue;
      const at = roomOf(ctx, town, here, w.index, 'forge'), piece = making.find(r => r.key === w.key + FORGE);
      if (piece) {
        const item = piece.unit.slice(FORGE.length), its = forges.find(p => p.item === item);
        if (its ? now < piece.until : !back(piece.key, w.key)) continue;
        ctx.db.training.key.delete(piece.key); ctx.db.paidFor.key.delete(piece.key);
        if (its) h.make(ctx, roomId, item, at);
        continue;
      }
      home ??= mine.filter(f => !f.raid && inArms(unitOf(town, f.unit)!.role) && smithed(unitOf(town, f.unit)!.role)).flatMap(f => h.characterOf(ctx, npcKey(f.key)) ?? []);
      const asked = forges.map(p => home!.filter(c => h.wants(ctx, c, p.item)).length), most = Math.max(...asked);
      const next = most ? forges[asked.indexOf(most)] : undefined;
      if (!next || h.lying(ctx, roomId, at).some(item => forges.some(p => p.item === item) && home!.some(c => h.wants(ctx, c, item)))) continue;
      if (!pays(next.cost)) continue;
      paidOut(ctx, town, w.key + FORGE, w.key, next.cost, 'war');
      ctx.db.training.insert({key: w.key + FORGE, roomId, town: town.key, unit: FORGE + next.item, until: now + micros(next.seconds)});
    }
  }
  /** What the ground of the next thing to build costs, once the last one stands: undefined when there is nothing to begin. */
  const groundOf = (town: Town, here: TownHere, works: Work[]): Stock | undefined =>
    works.every(w => w.finished || w.index >= OUT) && town.next < here.plan.works.length ? landOf(towns!, here.plan.works[town.next]) : undefined;
  /** Material demand for one known next work, not a made-up future site.
   * Prefetch only one carry-load of each material it really uses. The work
   * remains unopened and none of its blocks become eligible to place. */
  const beforeWork = new WeakMap<object, Stock>();
  function nextSupplies(town: Town, here: TownHere): Stock {
    if (here.natural) return stock(); // no future lot has been allocated yet
    const work = here.plan.works[town.next];
    if (!work) return stock();
    let cost = beforeWork.get(work);
    if (!cost) {
      cost = stock(); const limit = towns!.load;
      for (const c of raisedAt(here, town.next)?.cubes ?? []) {
        const p = blockOf(towns!, town.index, c.id);
        for (const what of RESOURCES) cost[what] = Math.min(limit, cost[what] + p[what]);
      }
      beforeWork.set(work, cost);
    }
    return cost;
  }
  /** What of a stock a price asks for. */
  const only = (of: Stock, price: Price): Price => Object.fromEntries(parts(price).map(([what]) => [what, of[what]]));
  /** Buildings that turn one thing into another (towns.ts Making), each a batch at a time: paid for from the stores as it goes in,
   * brought back to them when it is done, and begun only while the town has less of it than it wants. In a building that is
   * mostly knocked down it waits. */
  function smelt(t: Turn, town: Town, works: Work[], needs: Stock, kept: Stock): Town {
    const {ctx, now, roomId} = t, makers = works.filter(w => towns!.buildings[w.name]?.makes && !bought(ctx, w.key));
    // One in a building where nothing is made any more, or that is somebody's now, is never done: what went into it comes back.
    for (const row of [...ctx.db.training.iter()]) if (row.town === town.key && row.unit.startsWith(MAKE)) {
      const work = row.key.slice(0, -MAKE.length);
      if (makers.some(w => w.key === work)) continue;
      const back = repaid(ctx, town, row.key, works.find(w => w.key === work));
      if (back) { town = back; ctx.db.training.key.delete(row.key); }
    }
    const batch = (w: Work) => ctx.db.training.key.find(w.key + MAKE);
    for (const w of makers) {
      const {from, to, seconds} = towns!.buildings[w.name].makes!, row = batch(w);
      if (row && !inUse(ctx, w)) { if (now < row.until) ctx.db.training.key.update({...row, until: row.until + SECOND}); continue; }
      if (row) {
        if (now < row.until) continue;
        ctx.db.training.key.delete(row.key); ctx.db.paidFor.key.delete(row.key);
        town = bank(ctx, town, to, w);
      }
      if (!inUse(ctx, w)) continue;
      const has = ownedBy(ctx, town), short = wanting(ctx, town, works, needs, has);
      if (!parts(to).some(([what]) => short[what]) || !covers(has.town, from, only(kept, from))) continue;
      town = spend(ctx, town, from, 'town', w)!;
      paidOut(ctx, town, w.key + MAKE, w.key, from);
      ctx.db.training.insert({key: w.key + MAKE, roomId, town: town.key, unit: MAKE + w.name, until: now + micros(seconds)});
    }
    return town;
  }
  /** What a town is short of for what it needs and what it puts by for war, over what it has and what is being made. */
  function wanting(ctx: Context, town: Town, works: Work[], needs: Price, has: Owned): Stock {
    const war = chest(ctx, town);
    let have = plus(has.town, least(war, has.war));
    for (const w of works) if (ctx.db.training.key.find(w.key + MAKE) && !bought(ctx, w.key)) have = plus(have, towns!.buildings[w.name]?.makes?.to ?? {});
    return less(plus(needs, war), have);
  }
  // ---- What they make (making.ts) ----

  // A piece, or some cloth, is made by one of the town's workers at a place for it in a building: they take the place, walk to it, and
  // only there is it paid for, whole. It is done once somebody has been at it for as long as it takes. Until it is paid for it is
  // nobody's but whoever was to do it. After that it stays there for the next, whatever becomes of them. The row is gone in the same
  // reducer that puts what was made on a shelf, so there is one of it, whoever finishes it and however often the server starts again.
  type Craft = NonNullable<ReturnType<Context['db']['craft']['key']['find']>>;
  const CRAFT = 'craft', DAY = 86_400n * SECOND;
  /** wants: what its workers fetch for that. first: as much of it as somebody waits for. next: what the first piece that somebody can't do
   * without takes, if nobody is at it. */
  interface Makes {lacks: Lack[]; wants: Stock; first: Stock; next?: Price; shop?: Stock}
  const begunIn = (ctx: Context, town: Town): Craft[] => Number(ctx.db.craft.count()) ? [...ctx.db.craft.iter()].filter(r => r.town === town.key) : [];
  /** All of that but what is paid for and can't be finished as things are (tidy): nobody waits for that. */
  const craftsOf = (t: Turn, town: Town): Craft[] => begunIn(t.ctx, town).filter(r => !r.paid || worksIn(t, town).some(w => w.key === r.work) && atBench(t.ctx, r));
  /** Whether it can be finished where it was begun: that is made there, by the town, and the place for it is there. */
  const atBench = (ctx: Context, r: Craft): boolean => !!recipeOf(ctx, r) && !bought(ctx, r.work) && benchesOf(ctx, r.work).some(b => b.key === r.key);
  const recipesAt = (ctx: {db: Owning}, w: Work): Recipe[] => inUse(ctx, w) && towns!.buildings[w.name]?.recipes || [];
  const waresAt = (ctx: {db: Owning}, w: Work): Ware[] => inUse(ctx, w) && towns!.buildings[w.name]?.wares || [];
  const wareOf = (ctx: Context, r: Craft) => { const w = ctx.db.townWork.key.find(r.work); return w && towns!.buildings[w.name]?.wares?.find(o => o.name === r.recipe); };
  const recipeOf = (ctx: Context, r: Craft) => { const w = ctx.db.townWork.key.find(r.work); return w && towns!.buildings[w.name]?.recipes?.find(o => o.name === r.recipe) || wareOf(ctx, r); };
  /** Whether a town may make something nobody there needs out of that: none of it is what it said it has a use for. */
  const canSpare = (ctx: Context, town: Town, from: Price): boolean => {
    const {town: has, war} = ownedBy(ctx, town);
    return idle(from, has, war, what => ctx.db.townNeed.key.find(stockKey(town.key, what)) ?? undefined);
  };
  /** Whether somebody may make what a shop is known for out of that on a turn (`folk.shops`): out of what isn't for anything but more gear
   * than anybody waits for. */
  const canTurn = (ctx: Context, town: Town, from: Price): boolean => {
    if (!towns!.folk?.shops) return false;
    const {town: has, war} = ownedBy(ctx, town);
    return idle(from, has, war, what => { const key = stockKey(town.key, what), row = ctx.db.townNeed.key.find(key), over = ctx.db.townSpare.key.find(key)?.over ?? 0; return row ? {need: row.need - over, keep: row.keep - over} : undefined; });
  };
  /** Whether something somebody can't take up a job without could be begun now: with what it takes there, and a place to make it at. */
  function gearDue(t: Turn, town: Town): boolean {
    const {ctx} = t, low = makesOf(t, town).lacks.filter(l => l.low);
    if (!low.length) return false;
    const crafts = craftsOf(t, town), has = ownedBy(ctx, town).town, works = worksIn(t, town);
    const keep = crafts.reduce((sum, r) => plus(sum, r.paid || wareOf(ctx, r) ? {} : recipeOf(ctx, r)?.from ?? {}), keptBack(ctx, town));
    const held = new Set([...ctx.db.station.iter()].filter(r => r.town === town.key && r.kind && !kept(ctx, town, r)).map(stationKey));
    return low.some(l => works.some(w => recipesAt(ctx, w).some(r => r.items?.[l.item] && covers(has, r.from, only(keep, r.from)) &&
      benchesOf(ctx, w.key).some(b => r.station.includes(b.name) && !held.has(b.key) && !crafts.some(o => o.key === b.key) && !stalled(ctx, w.key, b)))));
  }
  /** Whether somebody set out for it on a turn for a shop and hasn't paid for it yet. */
  const onTurn = (r: Craft): boolean => !r.paid && r.left > 0;
  /** Whether nobody has a turn for a shop now, nor pays for what they set out for on one: something is to be mended, a foe is about, or gear
   * somebody waits for could be made. Who is at something that is paid for finishes it all the same, and what is made last of all goes by none of it. */
  const turnsWait = (t: Turn, town: Town, here: TownHere): boolean =>
    worksOf(t.ctx, town).some(broken) || !!foesAbout(t, town, here) || gearDue(t, town);
  /** What a town's shops are known for and have none of, of what it can make now: a turn for those, before the next thing is built. While
   * one of its people is at something for a shop nobody else is. */
  function turnsOf(t: Turn, town: Town, here: TownHere): {w: Work, next: Ware}[] {
    const {ctx} = t, crafts = craftsOf(t, town);
    if (crafts.some(r => r.who && wareOf(ctx, r)) || turnsWait(t, town, here)) return [];
    let store: ReturnType<typeof piecesOf> | undefined;
    return worksIn(t, town).flatMap(w => waresAt(ctx, w).filter(r => r.staple).flatMap(next =>
      !(store ??= piecesOf(ctx, stockOf(town.key))).some(i => i.slot === w.key && next.items![i.def]) && canTurn(ctx, town, next.from) ? [{w, next}] : []));
  }
  /** For each building with too few of its wares and none being made: which it makes next, of those it can. */
  function waresNext(t: Turn, town: Town, can: (r: Ware) => boolean): {w: Work, next: Ware}[] {
    const {ctx} = t, crafts = craftsOf(t, town), at = worksIn(t, town).filter(w => waresAt(ctx, w).length && !crafts.some(r => r.work === w.key && wareOf(ctx, r)));
    if (!at.length) return [];
    const day = Number(t.now / DAY), store = piecesOf(ctx, stockOf(town.key));
    return at.flatMap(w => {
      const wares = waresAt(ctx, w), known = new Set(wares.flatMap(r => Object.keys(r.items!)));
      const next = nextWare(wares, store.filter(i => i.slot === w.key && known.has(i.def)).map(i => i.def), w.key, day, can, towns!.buildings[w.name].shelf);
      return next ? [{w, next}] : [];
    });
  }
  /** What a town is short of for the next ware of each of its shops, over all it has a use for itself: 0 for what it has enough of.
   * What can be made out of something else counts with that. A ware out of what there is no way for it to get asks for nothing. */
  function shopOf(t: Turn, town: Town): Stock {
    const made = makesOf(t, town);
    if (made.shop) return made.shop;
    made.shop = stock();
    const {ctx} = t, works = worksIn(t, town);
    if (!works.some(w => waresAt(ctx, w).length)) return made.shop;
    const here = t.here.find(o => o.index === town.index)!, has = ownedBy(ctx, ctx.db.town.key.find(town.key)!), crafts = craftsOf(t, town);
    const makers = works.filter(w => inUse(ctx, w) && towns!.buildings[w.name]?.makes), turns = [...works.flatMap(w => recipesAt(ctx, w)).filter(r => r.to), ...makers.map(w => towns!.buildings[w.name].makes!)];
    const said = (what: Resource) => ctx.db.townNeed.key.find(stockKey(town.key, what)), dug = (what: Resource) => here.deposits.some(d => towns!.deposits![d.kind].resource === what);
    const got = (what: Resource, less: Resource[] = []): boolean => !!said(what) && (what === 'gold' || what === 'wood' || what === 'food' || dug(what) ||
      turns.some(r => r.to![what] && parts(r.from).every(([from]) => from !== what && !less.includes(from) && got(from, [...less, what]))));
    const coming = makers.reduce((sum, w) => plus(sum, ctx.db.training.key.find(w.key + MAKE) ? towns!.buildings[w.name].makes!.to : {}), crafts.reduce((sum, r) => plus(sum, recipeOf(ctx, r)?.to ?? {}), stock()));
    const short = (what: Resource, n: number) => { const own = said(what); return own ? Math.max(own.keep, own.need - has.war[what]) + n - has.town[what] - coming[what] : 0; };
    const next = waresNext(t, town, r => parts(r.from).every(([what, n]) => got(what) || canSpare(ctx, town, {[what]: n}))).reduce((sum, o) => plus(sum, o.next.from), stock());
    const all = withParts(next, turns, short);
    for (const what of RESOURCES) if (all[what]) made.shop[what] = Math.max(0, short(what, all[what]));
    return made.shop;
  }
  /** The places of a building to work at, with the key of each. */
  const benchesOf = (ctx: Context, work: string): (Spot & {key: string})[] => {
    const n = new Map<string, number>();
    return laidOut(ctx, work).stations.map(s => { const i = n.get(s.name) ?? 0; n.set(s.name, i + 1); return {...s, key: stationKey({work, kind: s.name, n: i})}; });
  };
  function makesOf(t: Turn, town: Town): Makes {
    let made = t.makes.get(town.key);
    if (made) return made;
    const {ctx} = t, works = worksIn(t, town), recipes = works.flatMap(w => recipesAt(ctx, w));
    if (!recipes.length) made = {lacks: [], wants: stock(), first: stock()};
    else {
      const crafts = craftsOf(t, town), making: Count = {}, has = ownedBy(ctx, town), units = defOf(town).units;
      let coming = plus(has.town, has.war), owes = stock();
      for (const c of crafts) {
        const r = recipeOf(ctx, c);
        if (!r) continue;
        for (const [item, n] of Object.entries(r.items ?? {})) making[item] = (making[item] ?? 0) + n;
        coming = plus(coming, r.to ?? {});
        if (!c.paid && !wareOf(ctx, c)) owes = plus(owes, r.from); // what those take comes last (shopOf)
      }
      // All shelves at one look through what the town has.
      const store = stockOf(town.key), aside = new Set(t.folk.filter(f => f.town === town.key).map(f => asideFor(f.key))), held = new Map<string, number>(), put = new Map<string, number>();
      for (const i of ctx.db.item.iter()) { const on = i.owner === store ? held : aside.has(i.owner) ? put : undefined; if (on) on.set(i.slot + ' ' + i.def, (on.get(i.slot + ' ' + i.def) ?? 0) + 1); }
      for (const [on, n] of comingTo(ctx, town)) held.set(on, (held.get(on) ?? 0) + n); // on its way there: nothing is made twice for that
      const shelves = works.flatMap(w => Object.entries(floorIn(ctx, town, w)).map(([item, floor]) => ({item, floor, held: held.get(w.key + ' ' + item) ?? 0, aside: put.get(w.key + ' ' + item) ?? 0})));
      const first = (item: string) => { const n = units.findIndex(u => u.kit && Object.values(u.kit[0]).includes(item)); return n < 0 ? units.length : n; };
      // What only a master has is for one of their trade to go on to: with nobody in it yet, everybody else's comes first.
      const jobs = new Set(t.folk.filter(f => f.town === town.key).map(f => f.unit));
      const comes = (item: string) => units.some(u => u.kit && Object.values(u.kit[0]).includes(item) && (!u.master || jobs.has(u.master)));
      const lacks = lacksOf(shelves, making, first, comes), low = lacks.find(l => l.low && forItem(recipes, l.item));
      const ahead = 2 * towns!.load;
      made = {lacks, wants: plus(takes(lacks, recipes, coming, ahead), owes), first: plus(takes(lacks.filter(l => l.low), recipes, coming, ahead), owes), next: low && forItem(recipes, low.item)!.from};
    }
    t.makes.set(town.key, made);
    return made;
  }
  /** Once a second: whatever nobody is at any more is left for the next, or, if it isn't paid for, was never begun. What was paid for
   * something at a place that is no more, in a building where that isn't made any more or in one that is somebody's now, comes back. */
  function tidy(t: Turn, was: Town, here: TownHere, works: Work[]): Town {
    let town = was;
    const {ctx, now} = t;
    for (const r of begunIn(ctx, town)) {
      const f = r.who ? ctx.db.folk.key.find(r.who) : undefined, job = f && claimOf(f), at = job?.job === CRAFT && job.target === r.key;
      const there = works.some(w => w.key === r.work) && atBench(ctx, r);
      if (there && (at || (r.paid && !r.who))) continue;
      if (there && r.paid) { ctx.db.craft.key.update({...r, who: '', left: r.until ? Number((r.until > now ? r.until - now : 0n) / 1000n) : r.left, until: 0n}); continue; }
      if (r.paid) {
        const back = repaid(ctx, town, r.key, works.find(w => w.key === r.work));
        // Nobody wrote down what it came to: it stays, for a build where it can be finished, and nobody is at it.
        if (!back) { if (r.who) ctx.db.craft.key.update({...r, who: ''}); continue; }
        town = back;
      }
      ctx.db.craft.key.delete(r.key);
    }
    // Nor does anybody go on to what they had a turn for and isn't paid for once that has to wait.
    for (const r of begunIn(ctx, town)) if (onTurn(r) && turnsWait(t, town, here)) {
      const f = ctx.db.folk.key.find(r.who);
      ctx.db.craft.key.delete(r.key);
      if (f) release(ctx, f);
      t.makes.delete(town.key);
    }
    return town;
  }
  /** What a town keeps by whatever it makes: the pay of who is on the way to a job, and what the next to come and to work cost. */
  function keptBack(ctx: Context, town: Town): Stock {
    const units = defOf(town).units;
    return plus(owed(ctx, town, 'town'), plus(units.find(u => u.role === 'folk')?.cost ?? {}, units.find(u => u.role === 'worker')!.cost, towns!.folk?.wages ?? 1));
  }
  /** A stroke at what they are making: the first pays for it, and the one after it is done puts it on the shelf there, or by for whoever carries it to another's. */
  function craft(ctx: Context, c: Actor, f: Folk, town: Town, place: string, by: (at: Node, reach: number) => boolean, face: (x: number, z: number) => {fx: number, fz: number}): boolean {
    const now = ctx.timestamp.microsSinceUnixEpoch, r = ctx.db.craft.key.find(place), w = r && ctx.db.townWork.key.find(r.work), recipe = r && recipeOf(ctx, r);
    if (!r || r.who !== f.key || r.town !== town.key || !w || !inUse(ctx, w) || !recipe) return false;
    const at = benchesOf(ctx, w.key).find(b => b.key === place);
    if (!at || !by(at, 1)) return false;
    if (!r.paid) {
      const {from} = recipe;
      if (!covers(ownedBy(ctx, town).town, from, only(keptBack(ctx, town), from)) || (wareOf(ctx, r) && !(onTurn(r) ? canTurn : canSpare)(ctx, town, from))) { ctx.db.craft.key.delete(place); return false; }
      spend(ctx, town, from, 'town', w);
      paidOut(ctx, town, place, w.key, from);
      ctx.db.craft.key.update({...r, paid: true, left: recipe.seconds * 1000, until: now + micros(recipe.seconds)});
    } else if (!r.until) ctx.db.craft.key.update({...r, until: now + BigInt(r.left) * 1000n});
    else if (now >= r.until) {
      ctx.db.craft.key.delete(place); ctx.db.paidFor.key.delete(place);
      if (recipe.to) bank(ctx, town, recipe.to, w);
      for (const [item, n] of Object.entries(recipe.items ?? {})) for (let i = 0; i < n; i++) made(ctx, c.roomId, town.key, item, shelfFor(ctx, town, item, w.key, true) || w.key, w.key);
    }
    // They look at what they are at, or on as they stand if that is right there.
    const b = c.body!, right = Math.hypot(at.x - b.x, at.z - b.z) < 0.3;
    ctx.db.folk.key.update({...f, ...right ? face(b.x + (f.fx || (f.fz ? 0 : 1)), b.z + f.fz) : face(at.x, at.z)});
    return true;
  }
  /** Off to make something, if there is anything to make that can be: what somebody began and left first, then what is most needed. For
   * needed only that, or what is wanting for it; for wares only those, and for a turn only what a shop is known for and out of. False: nothing they could do. */
  function setTo(m: Me, what: 'needed' | 'wanting' | 'wares' | 'turn', claims: Claim[], places: Set<string>, home: () => boolean, miss: (goal: string) => void): boolean {
    const {t, town, here, f, c} = m, {ctx} = t, low = what === 'needed', works = worksIn(t, town).filter(w => recipesAt(ctx, w).length || waresAt(ctx, w).length);
    if (!works.length || claims.filter(o => o.job === CRAFT).length >= Math.max(1, claims.length >> 1)) return false;
    const crafts = craftsOf(t, town), row = ctx.db.town.key.find(town.key)!, has = ownedBy(ctx, row);
    // What those on their way to make something will pay there is as good as spent.
    let keep = crafts.reduce((sum, r) => plus(sum, r.paid ? {} : recipeOf(ctx, r)?.from ?? {}), keptBack(ctx, row));
    const pays = (r: Recipe) => covers(has.town, r.from, only(keep, r.from));
    const holds = new Map([...ctx.db.station.iter()].filter(r => r.town === town.key && r.kind).map(r => [stationKey(r), r])), stands = new Map(t.people.filter(o => o.key !== c.key).map(o => [cellOf(o.x) + ',' + cellOf(o.z), o.key]));
    /** A place to make something at that nobody is at, nor on the way to. */
    const free = (w: Work, b: Spot & {key: string}) => {
      const y = standAt(t.ground, b.x, b.z, b.y), whose = holds.get(b.key), there = stands.get(b.x + ',' + b.z);
      return y !== undefined && Math.abs(y - b.y) <= 0.6 && (!whose || kept(ctx, town, whose)) && (!there || !!whose && there === npcKey(whose.key)) && !places.has(placeOf(b)) && !stalled(ctx, w.key, b) && !blocked(t, f, b.key);
    };
    const begin = (w: Work, at: Spot & {key: string}, recipe: string): boolean => {
      if (total(loadOf(ctx, f))) return home(); // with their hands free
      const whose = holds.get(at.key); // who keeps it goes elsewhere once somebody is on the way
      const r = route(m, [at], {...wayTo(here, w.index), whose: whose && npcKey(whose.key), done: n => n.x === at.x && n.z === at.z && Math.abs(n.y - at.y) < 1}, CRAFT, () => claim(at.key, placeOf(at)), at.key);
      if (r === 'none') { miss(at.key); return false; }
      if (r === 'later') { m.save({at: ''}); return true; }
      const old = ctx.db.craft.key.find(at.key);
      if (old) ctx.db.craft.key.update({...old, who: f.key}); else ctx.db.craft.insert({key: at.key, roomId: t.roomId, town: town.key, work: w.key, recipe, who: f.key, paid: false, left: what === 'turn' ? 1 : 0, until: 0n});
      t.makes.delete(town.key);
      if (whose) reserve(t, town, whose.key, unitOf(town, whose.unit)!, w.key);
      return true;
    };
    const turns = what === 'turn' ? turnsOf(t, row, here) : [];
    if (what === 'turn' && !turns.length) return false;
    for (const r of crafts) if (r.paid && !r.who && (!low || !wareOf(ctx, r)) && (what !== 'turn' || turns.some(o => o.w.key === r.work && o.next.name === r.recipe))) {
      const w = works.find(w => w.key === r.work), at = w && benchesOf(ctx, r.work).find(b => b.key === r.key);
      if (w && at && free(w, at) && begin(w, at, r.recipe)) return true;
    }
    for (const {w, next} of what === 'turn' ? turns.filter(o => pays(o.next)) : what === 'wares' ? waresNext(t, town, r => pays(r) && canSpare(ctx, row, r.from)) : [])
      for (const at of benchesOf(ctx, w.key)) if (next.station.includes(at.name) && !crafts.some(r => r.key === at.key) && free(w, at) && begin(w, at, next.name)) return true;
    const all = works.flatMap(w => recipesAt(ctx, w).map(recipe => ({w, recipe}))).sort((a, b) => a.recipe.seconds - b.recipe.seconds || far(doorOf(here, a.w.index), c) - far(doorOf(here, b.w.index), c));
    let tried = 0;
    const one = (those: typeof all): boolean => {
      for (const {w, recipe} of those) for (const kind of recipe.station) for (const at of benchesOf(ctx, w.key)) {
        if (at.name !== kind || crafts.some(r => r.key === at.key) || !free(w, at)) continue;
        if (begin(w, at, recipe.name)) return true;
        if (++tried > 2) return false;
      }
      return false;
    };
    if (what === 'turn') return false;
    // What a ware takes that the town has too little of, if that is made here too.
    if (what === 'wares') { const shop = shopOf(t, town); return one(all.filter(({recipe}) => parts(recipe.to ?? {}).some(([what]) => shop[what]) && pays(recipe) && canSpare(ctx, row, recipe.from))); }
    const {lacks, wants} = makesOf(t, town), making = crafts.reduce((sum, r) => plus(sum, recipeOf(ctx, r)?.to ?? {}), plus(has.town, has.war));
    const stuff = all.filter(o => o.recipe.to && stuffShort(o.recipe, wants, making) && pays(o.recipe));
    // That comes before any piece, as long as one that is wanting takes some: many wait for it, and there are few places to make it at.
    // While somebody waits for a piece they make it only up to what they keep by of it, or what the dearest of those pieces takes, and no more than all of
    // those take: the rest comes after them.
    const into = new Set(lacks.filter(l => !low || l.low).flatMap(l => all.filter(o => o.recipe.items?.[l.item]).flatMap(o => parts(o.recipe.from).map(([what]) => what))));
    const needed = lacks.filter(l => l.low).map(l => ({n: l.now, from: all.find(o => o.recipe.items?.[l.item])?.recipe.from ?? {}}));
    const due = needed.reduce((sum, {n, from}) => plus(sum, from, n), stock()), dearest = needed.reduce((most, {from}) => greatest(most, from), stock());
    const enough = (what: Resource, r: Recipe) => needed.length > 0 && making[what] >= Math.min(due[what], Math.max(dearest[what], r.keep ?? 0));
    if (one(stuff.filter(({recipe}) => parts(recipe.to!).some(([what]) => into.has(what) && !enough(what, recipe))))) return true;
    for (const l of lacks) {
      if (low && !l.low) break;
      const those = all.filter(o => o.recipe.items?.[l.item]);
      if (!those.length) continue;
      const {from} = those[0].recipe;
      if (pays(those[0].recipe)) { if (one(those)) return true; continue; }
      // While what it waits for is being made here, what there is of that is for this, or a cheaper piece would have it every time.
      for (const [what, n] of parts(from)) if (has.town[what] - keep[what] < n)
        if (crafts.some(r => recipeOf(ctx, r)?.to?.[what])) keep = plus(keep, {[what]: n});
    }
    return !low && one(stuff);
  }

  /** What the town learns for good: the first on its list that it can, one at a
   * time at each building, paid from what was put by for soldiers, so long as
   * the next of those can still be trained. While the place is mostly knocked
   * down it waits. Those it is for are the better for it the moment it is done. */
  function learn(t: Turn, was: Town, works: Work[], met: (name: string) => boolean, pays: (cost: Price) => boolean) {
    const {ctx, now} = t, studies = defOf(was).studies ?? [], busy = new Set<string>();
    if (!studies.length) return;
    const stands = (name: string) => works.some(w => w.name === name && inUse(ctx, w));
    for (const s of studies) {
      const row = ctx.db.training.key.find(studyKey(was, s));
      if (row?.unit !== STUDY + s.name) continue;
      if (!stands(s.at)) ctx.db.training.key.update({...row, until: row.until + SECOND});
      else if (now >= row.until) {
        ctx.db.training.key.update({...row, unit: KNOWN + s.name});
        // Whoever came this very second too, and as this turn sees them, or a healer would take them for hurt.
        if (s.health) for (const f of [...ctx.db.folk.iter()]) if (f.town === was.key && s.units.includes(f.unit)) {
          const n = ctx.db.npc.key.find(f.key), i = t.people.findIndex(c => c.key === npcKey(f.key));
          if (!n?.health) continue;
          ctx.db.npc.key.update({...n, health: n.health + s.health, revision: n.revision + 1});
          if (i >= 0) t.people[i] = h.characterOf(ctx, npcKey(f.key))!;
        }
        continue;
      }
      busy.add(s.at);
    }
    const learnt = new Set(known(ctx, was).map(s => s.name));
    for (const s of studies) {
      if (busy.has(s.at) || !stands(s.at) || !(s.needs ?? []).every(met) || (s.after && !learnt.has(s.after)) || ctx.db.training.key.find(studyKey(was, s))) continue;
      busy.add(s.at); // nothing further down the list goes before it
      if (!pays(s.cost)) continue;
      ctx.db.training.insert({key: studyKey(was, s), roomId: t.roomId, town: was.key, unit: STUDY + s.name, until: now + micros(s.seconds)});
    }
  }
  /** The towns it is at war with, nearest first. */
  function rivalsOf(t: Turn, town: Town): TownHere[] {
    const own = t.here.find(o => o.index === town.index)!;
    return t.here.filter(o => atWar(towns, town.name, o.name)).sort((a, b) => far(a.site, own.site) - far(b.site, own.site));
  }
  /** Has it too few soldiers of its own for anybody to set out against it? Those it called up or raised are none. */
  function spared(t: Turn, o: TownHere): boolean {
    const least = towns!.raid.spares ?? 0, units = towns!.towns[o.index].units, key = t.roomId + '/' + o.name;
    return !!least && t.folk.filter(f => f.town === key && units.some(u => u.creature === f.unit && u.role === 'soldier')).length < least;
  }
  /** The one a raid goes to: the nearest not spared, or for those already out when all are, the nearest. */
  function rivalOf(t: Turn, town: Town): TownHere | undefined {
    const all = rivalsOf(t, town);
    return all.find(o => !spared(t, o)) ?? all[0];
  }
  /** Drop what somebody was doing, so they think again at once. */
  function release(ctx: Context, f: Folk, change: Partial<Folk> = {}): Folk {
    const now = ctx.db.folk.key.find(f.key)!;
    const next = {...now, job: '', at: '', leg: 0, tries: 0, ...change};
    ctx.db.folk.key.update(next);
    if (ctx.db.route.key.find(f.key)) ctx.db.route.key.delete(f.key);
    return next;
  }

  /** One more of a town's people, in front of the building they come from. */
  function arrive(t: Turn, town: Town, here: TownHere, u: TownUnit, work: number): Town {
    const {ctx, roomId, now} = t, n = town.born + 1;
    const door = doorOf(here, work), clear = h.clear(ctx, roomId, t.scene);
    let at: Node | undefined;
    for (let r = 0; r < 12 && !at; r++) for (let dx = -r; dx <= r && !at; dx++) for (let dz = -r; dz <= r && !at; dz++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
      const x = door.x + dx, z = door.z + dz, y = standAt(t.ground, x, z, door.y);
      if (y !== undefined && Math.abs(y - door.y) < 0.1 && clear({x, z, y})) at = {x, z, y};
    }
    // On a slope little is as high as the door. Then the nearest place to walk to from there, and back again.
    if (!at) at = nearby(t.ground, door, clear, (x, z) => far({x, z}, door) < 12);
    if (!at) return town;
    const c = settle(ctx, town, u, at);
    t.people.push(c);
    t.scene.crowd.put({key: c.key, x: at.x, z: at.z});
    const next = {...town, born: n};
    ctx.db.town.key.update(next);
    return next;
  }
  /** The rows of one more of them, the next in number, on their feet there. */
  function settle(ctx: Context, town: Town, u: TownUnit, at: Node, raid = false): Actor {
    const {roomId} = town, now = ctx.timestamp.microsSinceUnixEpoch;
    const spawn = spawnOf(town, town.born + 1), key = roomId + '/' + spawn, {x, z, y} = at;
    ctx.db.npc.insert({key, roomId, spawn, chunk: h.chunkAt(roomId, at), creature: u.creature, stance: 'neutral', structure: 0,
      x, z, health: asLearnt(ctx, town, u.creature)!.health ?? 1, revision: 1});
    ctx.db.npcBody.insert({key, roomId, x, z, y, vy: 0, crouch: false, grip: 0, readyAt: 0n, downUntil: 0n,
      equipment: u.equipment, side: ''});
    if (u.gear) h.issue(ctx, key, roomId, u.gear[Math.min(u.gear.length - 1, Math.floor(ctx.random() * u.gear.length))]);
    ctx.db.allegiance.insert({key: npcKey(key), roomId, faction: town.name});
    ctx.db.folk.insert({key, roomId, town: town.key, unit: u.creature, job: '', at: '', gold: 0, wood: 0, foe: '', fx: 0, fz: 1,
      leg: 0, legAt: now, nextAt: now + BigInt(share(key) % 10) * TURN, tries: 0, shun: '', raid, climbing: false});
    return h.characterOf(ctx, npcKey(key))!;
  }
  const spawnOf = (town: Town, n: number) => 'town:' + town.name + '#' + n;

  // ---- Those who are called ----

  /** Who somebody has called whose time is not up, the fallen among them too. */
  const calledBy = (ctx: Context, f: Folk) => [...ctx.db.training.iter()].filter(r => r.town === f.town && r.unit === CALLED + f.key).length;
  /** Near enough to call somebody up against: in sight, and their feet about as high. */
  const against = (foe: Target, me: Target) => Math.hypot(foe.x - me.x, foe.z - me.z) <= SIGHT && Math.abs(foe.y - me.y) <= 2;
  /** How long the longest-minded of those who raise the fallen may take over it, in seconds. */
  const lies = Math.max(0, ...towns?.towns.flatMap(t => t.units.map(u => u.calls?.fallen ?? 0)) ?? []);
  /** Somebody has fallen: kept in mind where, while there may be one who raises them. Nobody who was called rises again. */
  function fell(ctx: Context, c: Actor) {
    const id = c.key.slice(npcKey('').length), f = ctx.db.folk.key.find(id), town = f && ctx.db.town.key.find(f.town);
    if (!lies || c.kind !== 'npc' || !c.body || (town && guestOf(town, f!.unit))) return;
    const key = id + '/fell', {x, z, y} = c.body;
    ctx.db.training.key.delete(key);
    ctx.db.training.insert({key, roomId: c.roomId, town: '', unit: FELL + [x, z, y].join(), until: ctx.timestamp.microsSinceUnixEpoch + micros(lies)});
  }
  /** Where somebody fell lately enough and near enough for one of them to raise, the nearest first. */
  function fallenBy(ctx: Context, roomId: string, b: Node, within: number): (Node & {key: string})[] {
    const now = ctx.timestamp.microsSinceUnixEpoch, off = (p: Node) => Math.hypot(p.x - b.x, p.z - b.z);
    return [...ctx.db.training.iter()].flatMap(r => {
      if (r.roomId !== roomId || !r.unit.startsWith(FELL) || now >= r.until - micros(lies - within)) return [];
      const [x, z, y] = r.unit.slice(FELL.length).split(',').map(Number);
      return off({x, z, y}) <= RAISES ? [{x, z, y, key: r.key}] : [];
    }).sort((p, q) => off(p) - off(q) || (p.key < q.key ? -1 : 1));
  }
  /** Call one up: on open ground beside them with nothing between, or right
   * by where somebody fell, if that is how they call. Where, or nothing if no
   * living foe of theirs is near, there is no such place or they have called
   * all they may. */
  function call(ctx: Context, c: Actor & {body: Body}, f: Folk, town: Town, scene: Scene): Node | undefined {
    const calls = unitOf(town, f.unit)?.calls, def = calls && defOf(town).called?.find(u => u.creature === calls.creature), b = c.body;
    if (!def || b.vy || b.grip || calledBy(ctx, f) >= calls!.most) return undefined;
    const graves = calls!.fallen ? fallenBy(ctx, c.roomId, b, calls!.fallen) : undefined;
    if (graves && !graves.length) return undefined;
    const ground: Ground = {columns: scene.columns, solid: scene.solid, slopes: scene.slopes}, feud = h.feudIn(ctx, c.roomId);
    // Feet by the heights of the world, as targets have them: a body's own y counts from the ground where the land has no blocks.
    const feet = (p: Node) => h.targetOf(scene.world, {...c, ...p, body: {...b, ...p}}).y, me = h.targetOf(scene.world, c);
    const alive = h.charactersIn(ctx, c.roomId).filter(o => o.health), taken = alive.map(o => h.targetOf(scene.world, o));
    const sight = h.sightIn(ctx, c.roomId, feud);
    if (!alive.some((o, i) => relation(c as Character, o, feud) === 'foe' && against(taken[i], me) && !sight.hidden(c, {...o, ...spot(o)}) && !h.misses(ctx, c, {...o, ...spot(o)}) && h.canSee(scene.world, c, taken[i]))) return undefined;
    /** Standing room for one more within `cells` of there, with nothing between it and who calls. */
    const room = (by: Node, cells: number, fits: (y: number, low: number) => boolean) => {
      const spots: Node[] = [];
      for (let dx = -cells; dx <= cells; dx++) for (let dz = -cells; dz <= cells; dz++) {
        const x = cellOf(by.x) + dx, z = cellOf(by.z) + dz, y = standAt(ground, x, z, by.y);
        if (y === undefined) continue;
        const low = feet({x, z, y});
        if (!fits(y, low) || taken.some(o => Math.hypot(o.x - x, o.z - z) < 1 && Math.abs(o.y - low) < BODY)) continue;
        const d = Math.hypot(x - b.x, z - b.z), n = Math.ceil(d * 4);
        // Beside them it is level enough; further off the look goes down or up to there.
        const from = graves ? me.y : Math.max(me.y, low), to = graves ? low : from;
        if (![0.7, BODY * 0.9].some(up => Array.from({length: n}, (_, i) => (i + 1) / n).some(s => scene.world.solid(b.x + (x - b.x) * s, from + (to - from) * s + up, b.z + (z - b.z) * s)))) spots.push({x, z, y});
      }
      return spots;
    };
    let at: Node | undefined;
    if (graves) for (const g of graves) {
      const down = feet(g), off = (p: Node) => Math.hypot(p.x - g.x, p.z - g.z);
      if (Math.abs(down - me.y) > 4) continue; // they may have fallen in a jump, and lie lower
      at = room(g, 1, (_, low) => low <= down + 0.6 && low >= down - 2.5 && Math.abs(low - me.y) <= 2).sort((p, q) => off(p) - off(q) || p.x - q.x || p.z - q.z)[0];
      if (at) { ctx.db.training.key.delete(g.key); break; }
    } else {
      // In front of them, towards whoever they are at.
      const ahead = (p: Node) => (p.x - b.x) * f.fx + (p.z - b.z) * f.fz - Math.abs(Math.hypot(p.x - b.x, p.z - b.z) - 1.5);
      at = room(b, 2, y => Math.abs(y - b.y) <= 0.6).sort((p, q) => ahead(q) - ahead(p) || p.x - q.x || p.z - q.z)[0];
    }
    if (!at) return undefined;
    const n = town.born + 1, now = ctx.timestamp.microsSinceUnixEpoch;
    scene.crowd.put({key: settle(ctx, town, guestOf(town, def.creature)!, at, f.raid).key, x: at.x, z: at.z});
    ctx.db.town.key.update({...town, born: n});
    ctx.db.training.insert({key: town.key + '/called/' + n, roomId: c.roomId, town: town.key, unit: CALLED + f.key, until: now + micros(def.stays)});
    return at;
  }
  /** Gone, whose time is up. */
  function dismiss(ctx: Context, roomId: string, now: bigint) {
    for (const r of [...ctx.db.training.iter()]) if (r.roomId === roomId && r.unit.startsWith(FELL) && now >= r.until) ctx.db.training.key.delete(r.key);
    for (const r of [...ctx.db.training.iter()]) if (r.roomId === roomId && r.unit.startsWith(CALLED) && now >= r.until) {
      ctx.db.training.key.delete(r.key);
      const town = ctx.db.town.key.find(r.town), key = town && roomId + '/' + spawnOf(town, Number(r.key.split('/').pop()));
      if (key && ctx.db.folk.key.find(key)) h.dropNpc(ctx, key);
    }
  }

  // ---- One of them ----

  const paths = new Map<string, Leg[]>(), HELD = ' @';
  function pathOf(ctx: Context, f: Folk): Leg[] {
    const row = ctx.db.route.key.find(f.key);
    if (!row) return [];
    let p = paths.get(row.legs);
    if (!p) {
      if (paths.size >= 256) paths.delete(paths.keys().next().value!);
      const n = JSON.parse(row.legs) as (number | string)[];
      p = [];
      for (let i = 0; i + 3 < n.length; i += 4) {
        // By the hands there: what they hold goes behind the move (setOut).
        const [move, hold] = (n[i + 3] as string).split(HELD);
        p.push({x: n[i] as number, z: n[i + 1] as number, y: n[i + 2] as number, move: move as Leg['move'], ...hold && {hold: +hold}});
      }
      paths.set(row.legs, p);
    }
    return p;
  }

  function act(t: Turn, was: Folk) {
    const {ctx, now, scene} = t, town = ctx.db.town.key.find(was.town);
    const who = h.characterOf(ctx, npcKey(was.key));
    const here = town && t.here.find(o => o.index === town.index), unit = town && asLearnt(ctx, town, was.unit);
    if (!who?.body || !who.health || !town || !here || !unit) return;
    let c = who as Actor & {body: Body};
    const near = t.watchers.some(w => far(w, c) <= NEAR), wait = near ? TURN : SECOND;
    // Whoever a player has just left was looked at a moment ago: that much further now, and a second's worth in a second.
    // It is on record, for the first look after the server starts again.
    const watched = !!ctx.db.watched.key.find(was.key), since = watched ? TURN : wait;
    if (near && !watched) ctx.db.watched.insert({key: was.key, roomId: was.roomId});
    if (!near && watched) ctx.db.watched.key.delete(was.key);
    // Their own second, whatever turn it falls in.
    let f: Folk = {...was, nextAt: near ? now + TURN : was.nextAt + SECOND > now ? was.nextAt + SECOND : now + SECOND};
    const save = (change: Partial<Folk> = {}) => { f = {...f, ...change}; ctx.db.folk.key.update(f); };
    // Coming down with a floor (index.ts comeDown), or thrown off what they were at.
    if (h.falling(ctx, c.key) || !h.idle(ctx, c.key)) { save({legAt: now}); return; }
    // What they ride goes the same steps, more of them in the same time. They are counted
    // on the clock, so the parts of a step this look leaves over are in the next one's,
    // however long either is: as many in a second near a player as far from everybody.
    const quarters = BigInt((saddled(unit)?.pace ?? 1) * 4), stepsBy = (at: bigint) => at / TICK_MICROS * quarters / 4n;
    const ticks = Number(stepsBy(now) - stepsBy(now - since));
    // Whether they are still on their feet: whoever comes down hard may not be (index.ts land).
    const fit = () => !!h.characterOf(ctx, c.key)?.health && h.idle(ctx, c.key);
    // Nobody hangs in the air, in a fight or not: down with whoever the floor has gone from
    // under while they only stood there.
    const {x, z, y, vy, grip} = c.body, idle = f.leg >= pathOf(ctx, f).length, hung = hanging(grip) && idle, loose = !vy && !grip && (standAt(t.ground, cellOf(x), cellOf(z), y) ?? -Infinity) < y - 0.05;
    if (loose || hung || (vy && idle)) {
      let first = loose;
      h.stride(ctx, c, ticks, (b, others, tick) => b.vy || b.grip || first ? (first = false, {...down(t, b, others, tick), bits: letGo(b)}) : undefined, scene);
      c = h.characterOf(ctx, c.key) as typeof c;
      if (c.body.vy || !fit()) { save({legAt: now}); return; }
    }
    // Two on one spot, as saved rooms may have them, get clear of each other first.
    if (h.part(ctx, c, ticks, scene)) { save({legAt: now}); return; }
    const me: Me = {t, c, town, here, unit, ticks, every: since, get f() { return f; }, save, again() { f = ctx.db.folk.key.find(f.key)!; }};

    /** Call somebody up against a foe near by, if they may. */
    const summon = (foe?: Target) => {
      if (!foe || !unit.calls || now < c.readyAt || !against(foe, h.targetOf(scene.world, c)) || calledBy(ctx, f) >= unit.calls.most) return false;
      const d = Math.hypot(foe.x - c.body!.x, foe.z - c.body!.z) || 1;
      save({fx: (foe.x - c.body!.x) / d, fz: (foe.z - c.body!.z) / d, legAt: now, ...brave(unit) && {foe: foe.key}});
      h.perform(ctx, c, {act: 'work', task: {on: 'call'}}, scene);
      return ctx.db.npcBody.key.find(f.key)!.readyAt > now;
    };

    // A healer has no use for a foe but to raise the fallen against them: after
    // that whoever of their own is hurt comes first.
    if (unit.role === 'healer') {
      if (unit.calls?.fallen && fallenBy(ctx, t.roomId, c.body, unit.calls.fallen).length && summon(nearestFoe(t, c, f, SIGHT))) return;
      if (tend(me)) return;
      if (f.job === 'mend') f = {...release(ctx, f), nextAt: f.nextAt};
    }

    // Whoever is in the way comes first. Up on watch it is whoever they can hit, and they
    // stay where they are, but come down off the wall to one inside it whom they can't;
    // from the ground they shoot back at somebody that high.
    const soldier = brave(unit), home = holds(unit.role), post = soldier && aloft(here, t.ground.columns, c) ? watchOf(t, town, here).get(f.key) : undefined, up = !!post;
    // On the way from the job they have to another they go on with it for as long as there is nothing to learn there, and
    // while they are called to whoever is after the town.
    const next = towns!.folk && unit.role !== 'folk' ? ctx.db.hiring.key.find(f.key) : undefined, to = next && ctx.db.townWork.key.find(next.work), into = next && unitOf(town, next.unit);
    const learning = !!to && !!into && offers(ctx, to, into) && !(home && callsOf(t, town, here).has(f.key));
    // An escort minds whoever comes near the one it looks after, or gets at itself, and nobody farther off: with
    // nobody to look after it is out on no raid either, and has only itself to defend on the way home.
    const ward = escorts(unit.role) && !next ? wardFor(me) : undefined;
    if (escorts(unit.role) && f.raid !== !!ward?.f.raid) f = {...release(ctx, f, {raid: !!ward?.f.raid}), nextAt: f.nextAt};
    const by = escorts(unit.role) && ((o: Target) => far(o, c) <= BY || !!ward && far(o, ward.c) <= THREAT);
    // A master who works stands and fights like a soldier, but leaves alone those of another town who only came for wood.
    const calm = soldier && !fights(unit.role) ? (o: Target) => Math.hypot(o.x - c.body!.x, o.z - c.body!.z) <= ARM || !harmlessIn(t).has(o.key) : undefined;
    const foe = !goesFor(unit) ? undefined : turnedOn(me, up, home || by) ?? (home ? theirFoe(me) : by ? nearestFoe(t, c, f, SIGHT, 7, false, by) ?? (!c.body.vy && !c.body.grip ? inShot(t, c, f, SIGHT, by) : undefined) : (up ? undefined : unit.waits && (f.job === 'foe' || aloft(here, t.ground.columns, c)) ? nearestFoe(t, c, f, HEARS, SIGHT) : nearestFoe(t, c, f, soldier ? SIGHT : ARM, 7, false, calm)) ?? (soldier && !c.body.vy && !c.body.grip ? inShot(t, c, f, up ? WATCH : SIGHT, calm) : undefined)
      ?? (soldier && fights(unit.role) && !up && !unit.waits && !h.breaks(ctx, c) ? nearestFoe(t, c, f, FARSEES, FARSEES, true) : undefined)
      ?? (post && !post.stays ? nearestFoe(t, c, f, HEARS, 7, false, o => within(here, o)) : undefined));
    if (mountUp(me, foe)) return;
    // Whoever is no fighter and has only their fists looks to getting away first (scrap).
    if (foe && (soldier || !h.bare(ctx, c))) {
      const d = Math.hypot(foe.x - c.body.x, foe.z - c.body.z) || 1, facing = {x: (foe.x - c.body.x) / d, z: (foe.z - c.body.z) / d};
      if (summon(foe)) return;
      const attack = h.attackOn(ctx, c, foe, facing, scene.world);
      if (attack || (now < c.readyAt && soldier)) {
        save({foe: foe.key, fx: facing.x, fz: facing.z, legAt: now});
        if (attack && now >= c.readyAt + micros(unit.rest ?? 0)) h.perform(ctx, c, attack, scene);
        return;
      }
      if (soldier && !h.breaks(ctx, c)) { // what breaks walls is no use at somebody's heels
        // After them, looking again for the way when they have moved off it.
        const goal = {x: cellOf(foe.x), z: cellOf(foe.z), y: foe.y}, [ax, az] = f.job === 'foe' ? f.at.split(',').map(Number) : [Infinity, 0];
        if (f.job !== 'foe' || far(goal, {x: ax, z: az}) > 2 || !going(me)) {
          // In the middle of a jump or a leap there is no other way to be had: that one first.
          const off = !!(c.body.vy || c.body.grip) && going(me);
          if (off && (c.body.vy || keysOf(pathOf(ctx, f)[f.leg].move))) { walkOn(me); return; }
          const y = scene.columns(goal.x, goal.z) ? foe.y : 0;
          // Beside them already, and what they hold doesn't get there past a corner: right up to them.
          const beside = far(goal, {x: cellOf(c.body.x), z: cellOf(c.body.z)}) <= 1;
          const r = route(me, [{...goal, y}], {close: beside ? 0 : 1, budget: unit.waits || up ? 12000 : 2500}, 'foe', goal.x + ',' + goal.z);
          if (r === 'none') avoid(me, foe.key, off ? {foe: ''} : {job: '', at: '', foe: ''}, foe);
          // None from up a ladder: on up or down it, as they were.
          if (r !== 'found') { if (off) walkOn(me); else if (r === 'later') save(); return; }
        }
        save({foe: foe.key});
        walkOn(me);
        return;
      }
    }
    // A pursuit begun in sight may finish the route already computed to
    // the last-known location. Never recompute against the unseen target's
    // coordinates, and give up if the foe died, left, or is no longer hostile.
    if (f.foe && f.job === 'foe' && going(me) && foesOf(t, c).some(o=>o.key===f.foe)) {
      walkOn(me); return;
    }
    if (f.foe) save({foe: ''});
    if (f.job === 'foe') {
      // Lost sight of them in the middle of a leap: that is finished first, as nothing else gets them down as well.
      if ((c.body.vy || c.body.grip) && going(me) && keysOf(pathOf(ctx, f)[f.leg].move)) { walkOn(me); return; }
      f = {...release(ctx, f), nextAt: f.nextAt};
    }
    // Called somewhere else than where they are off to, or no longer called there.
    if (home && going(me) && !c.body.vy && !c.body.grip) {
      const call = callsOf(t, town, here).get(f.key), {job, target} = claimOf(f), [to, x, z] = job === 'call' ? target.split('|') : [''];
      if (to !== (call?.key ?? '') || (call && far(call, {x: +x, z: +z}) > Math.max(3, far(call, {x: c.body.x, z: c.body.z}) / 4))) f = {...release(ctx, f), nextAt: f.nextAt};
    }
    // Whoever they look after has moved on, by more the farther off they are, or is somebody else by now.
    if (f.job === 'follow' && escorts(unit.role) && going(me) && !c.body.vy && !c.body.grip) {
      const [x, z, ...who] = f.at.split(',');
      if (!ward || who.join() !== ward.c.key || far(ward.c, {x: +x, z: +z}) > Math.max(CLOSE, far(ward.c, c) / 4)) f = {...release(ctx, f), nextAt: f.nextAt};
    }
    if ((towns!.folk?.shelters && unit.role === 'folk' || shy(unit.role)) && !c.body.vy && !c.body.grip && shelter(me)) { if (!going(me)) scrap(me); return; }
    if ((towns!.folk?.flees && (unit.role === 'worker' && !soldier || unit.role === 'folk') || shy(unit.role)) && !c.body.vy && !c.body.grip && flee(me)) { if (!going(me)) scrap(me); return; }
    if (scrap(me)) return;
    // With a customer: they stand and look at them, unless they are in somebody's way. Afterwards they go on where they were off to.
    if (trades(unit.role) && !c.body.vy && !c.body.grip && f.job !== ASIDE) {
      const to = customerOf(me);
      if (to) { const d = Math.hypot(to.x - c.body.x, to.z - c.body.z) || 1; save({fx: (to.x - c.body.x) / d, fz: (to.z - c.body.z) / d, legAt: now}); return; }
    }
    const walked = going(me);
    if (walked) { walkOn(me); if (going(me) || !fit()) return; }
    if (f.job === ASIDE) {
      if (now - f.legAt < LETS && letsBy(me)) { save(); return; }
      f = {...release(ctx, f, asWas(f)), nextAt: f.nextAt};
    }
    // Land first: nobody stops in the middle of a jump.
    if (c.body.vy || c.body.grip) h.stride(ctx, h.characterOf(ctx, c.key)!, me.ticks, (b, others, tick) => b.vy || b.grip ? {...down(t, b, others, tick), bits: 0} : undefined, scene);
    if (!fit()) return;
    if (!learning && (sell(me) || keepAtHome(me))) return;
    if (unit.role === 'folk' || learning) seek(me); else if (unit.role === 'worker') toil(me); else if (trades(unit.role)) mind(me); else if (unit.role === 'healer') attend(me); else if (escorts(unit.role)) { if (escort(me, ward) && !walked) walkOn(me); } else patrol(me);
  }

  interface Me {
    t: Turn; c: Actor; town: Town; here: TownHere; unit: TownUnit; ticks: number;
    every: bigint; // since they were last looked at
    readonly f: Folk;
    save(change?: Partial<Folk>): void;
    again(): void; // f as its row has it now
  }
  // ---- What they got nowhere with ----

  // Whoever finds no way to what they are after, or gets nowhere on it, gives it
  // up and turns to the next thing there is a way to: somebody else may have it
  // meanwhile. It is left alone (Folk shun: each goal, since and until when and,
  // of somebody who moves, where that was) until a while is over, less if it was only
  // others in the way or once something was built or knocked down, or until they are
  // somewhere else. A search put off because too many looked this turn (route 'later') says nothing about a goal.
  /** When the blocks of the towns here last changed. */
  const changedAt = (t: Turn) => t.changed ??= [...t.ctx.db.townWork.iter()].reduce((at, w) => w.roomId === t.roomId && w.stamp > at ? w.stamp : at, 0n);
  const left = (t: Turn, shun: string) => (shun ? shun.split('\n') : []).flatMap(row => {
    const [goal, since, until, x, z] = row.split('\t'), at = BigInt(since || 0);
    return t.now >= BigInt(until || 0) || (t.now - at >= SOON && changedAt(t) > at) ? [] : [{row, goal, x, z}];
  });
  /** Whether they leave this alone for now. at: where it is, if it moves. */
  const blocked = (t: Turn, f: Folk, goal: string, at?: {x: number, z: number}) =>
    !!f.shun && left(t, f.shun).some(o => o.goal === goal && !(at && o.x && far(at, {x: +o.x, z: +o.z}) > 3));
  /** Leave these alone from now, for that long, and whatever else they change with it. */
  function avoid(m: Me, goal: string | string[], change: Partial<Folk> = {}, at?: {x: number, z: number}, wait = RETRY) {
    const goals = [goal].flat(), where = at ? '\t' + cellOf(at.x) + '\t' + cellOf(at.z) : '';
    const rows = [...left(m.t, m.f.shun).filter(o => !goals.includes(o.goal)).map(o => o.row), ...goals.map(g => g + '\t' + m.t.now + '\t' + (m.t.now + wait) + where)];
    m.save({...change, shun: rows.slice(-KEPT).join('\n')});
  }
  /** What they are on their way to, as they would leave it alone. */
  function goalOf(m: Me): {goal: string, at?: {x: number, z: number}} {
    const {t, f} = m, {job, target} = claimOf(f), mind = (key: string) => ({goal: key, at: t.people.find(o => o.key === key)});
    if (job === 'foe') return mind(f.foe);
    if (job === 'call') return mind(target.split('|')[0]);
    if (job === 'mend' || job === 'follow' || job === SELL) return mind(target.split(',').slice(2).join());
    if (job === KEEP) return {goal: target.split(',').slice(2).join()};
    if (job === 'watch') { const {work} = blockIn(target); return {goal: t.ctx.db.townWork.key.find(work)?.name === 'ring' ? WALL + work : 'watch'}; }
    if (job === 'round') return {goal: STOP + target};
    if (job === 'loot') return {goal: LOOT + target};
    if (job === 'siege') return {goal: blockIn(target).work};
    if (job === 'wait' || job === 'learn') { const own = t.ctx.db.station.key.find(f.key); if (placeAt(t.ctx, own) && (job === 'learn' || target === spotIn(placeAt(t.ctx, own)!))) return {goal: stationKey(own!)}; }
    if (job === 'wait') return {goal: 'room'};
    if (job === 'learn') return {goal: t.ctx.db.hiring.key.find(f.key)?.work ?? job};
    // One block after another of the same work: it is the work there is no getting to.
    if (job === 'block') { const {work} = blockIn(target); return {goal: left(t, f.shun).some(o => blockIn(o.goal).work === work) ? work : target}; }
    return {goal: target || job};
  }
  const STOP = 'stop ', TWICE = '?';
  /** There is something to do, but no way to any of it for now: stay here, and see again in a second. */
  const hold = (m: Me) => m.save({job: '', at: '', nextAt: m.t.now + SECOND});
  // ---- In each other's way (manners.ts) ----

  // Out of somebody's way for a moment: job says so, and at who for and what
  // they were at, which stays spoken for meanwhile (claimOf).
  const ASIDE = 'aside';
  /** What they are at, or were before they made way. */
  function asWas({job, at}: Folk): {job: string, at: string} {
    if (job !== ASIDE) return {job, at};
    const [, was, ...rest] = at.split('\n');
    return {job: was, at: rest.join('\n')};
  }
  /** Of two who are in each other's way the lower goes on: whoever has no footing to go back from, then
   * the one who came to town first, or, out of the way of one, as if they were that one. */
  function rankOf(f: Folk, b: Body): string {
    const [first] = f.job === ASIDE ? f.at.split('\n') : [f.key];
    return (b.vy || b.grip ? '0' : '1') + '\n' + first + '\n' + (f.job === ASIDE ? '1' : '0') + '\n' + f.key;
  }
  const cellNo = (x: number, z: number) => (x + 2 ** 20) * 2 ** 21 + z + 2 ** 20;
  /** Who stands about as this turn began, not on their way anywhere, by the cells whose middle they are on. */
  function standersIn(t: Turn): Map<number, Stander[]> {
    if (t.still) return t.still;
    t.still = new Map();
    const towns = new Map(t.folk.map(f => [npcKey(f.key), f.town])), walks = new Set(t.folk.filter(f => f.leg < pathOf(t.ctx, f).length).map(f => npcKey(f.key)));
    for (const c of t.people) if (!walks.has(c.key)) {
      const {x, z, y} = c.body ?? {...c, y: 0}, r = CLEAR - 1 / 64;
      for (let i = cellOf(x - r); i <= cellOf(x + r); i++) for (let j = cellOf(z - r); j <= cellOf(z + r); j++) {
        if (Math.hypot(i - x, j - z) >= r) continue;
        const no = cellNo(i, j), there = t.still.get(no);
        const one = {key: c.key, y, town: towns.get(c.key) ?? ''};
        if (there) there.push(one); else t.still.set(no, [one]);
      }
    }
    return t.still;
  }
  /** Whether one of them, but for some, is on a place. */
  const stoodOn = (t: Turn, x: number, z: number, y: number, but: string, or = '') =>
    !!standersIn(t).get(cellNo(x, z))?.some(o => o.key !== but && o.key !== or && Math.abs(o.y - y) < BODY);

  /** The height of the middle of the cell somebody is on, as a way goes there. Near the top of a stair they are
   * more than a step above that, and so is whoever the edge of the floor before it still holds up over it. */
  function under(t: Turn, b: Body): number | undefined {
    const x = cellOf(b.x), z = cellOf(b.z), col = t.ground.columns(x, z), y = standAt(t.ground, x, z, b.y);
    if (y !== undefined || !col || t.ground.solid(x, z)) return y;
    // Right at the foot of one they are as high as the ground it is on: that counts as on it, or they had no way from there.
    const {top} = surface(col, b.y, b.x, b.z), on = col.spans.find(s => s.ramp && Math.abs(topOf(s, b.x, b.z) - top) < 1 / 16);
    return on && standAt(t.ground, x, z, topOf(on, x, z));
  }

  /** Where a way for somebody starts: their own cell, or the nearest free one beside it
   * if somebody else has that already (aside), which is the first they go to then.
   * So too if going round somebody took them over the edge of their floor, beside
   * stairs that go down there: their cell is the stairs' and has no footing as high. */
  function startOf(t: Turn, b: Body, key: string): Node & {aside?: boolean} {
    const x = cellOf(b.x), z = cellOf(b.z), own = under(t, b), from = {x, z, y: own ?? b.y};
    if (b.vy || b.grip || own !== undefined && !stoodOn(t, x, z, from.y, key)) return from;
    let best: Node | undefined;
    for (let i = x - 1; i <= x + 1; i++) for (let j = z - 1; j <= z + 1; j++) {
      const y = standAt(t.ground, i, j, from.y);
      if (y !== undefined && Math.abs(y - from.y) <= 0.6 && !stoodOn(t, i, j, y, key) && (!best || far({x: i, z: j}, b) < far(best, b))) best = {x: i, z: j, y};
    }
    return best && far(best, b) <= 1.1 ? {...best, aside: true} : from;
  }

  /** The input of somebody in the air with nowhere to go: down. Held up on a head there they slip off by
   * themselves (bodies.ts among), but only straight away from its middle. With a wall or somebody else in the way
   * of that they take the nearest side of it with room for them, over a floor no more than a storey down. */
  function down(t: Turn, b: Body, others: readonly Other[], tick: (mx: number, mz: number, bits?: number) => Walker) {
    const none = {mx: 0, mz: 0}, off = (n: {x: number, z: number}, o: {x: number, z: number}) => Math.hypot(n.x - o.x, n.z - o.z);
    const head = others.filter(o => o.y < b.y && off(b, o) < CLEAR).sort((o, p) => off(b, o) - off(b, p))[0];
    if (!b.vy || clinging(b.grip) || !head) return none;
    const still = tick(0, 0), {columns} = t.scene;
    if (!still.vy || still.x !== b.x || still.z !== b.z || still.y !== b.y) return none;
    const sides = Array.from({length: 16}, (_, i) => ({x: head.x + Math.cos(i * Math.PI / 8) * (CLEAR + 1 / 32), z: head.z + Math.sin(i * Math.PI / 8) * (CLEAR + 1 / 32)}))
      .filter(at => {
        const col = columns(cellOf(at.x), cellOf(at.z)), under = col && Math.max(...[col.base, ...col.spans.map(s => topOf(s, at.x, at.z))].filter(top => top <= b.y));
        return (under === undefined || under > b.y - 3) && fitsAt(columns, at.x, at.z, b.y, heightOf(b)) &&
          others.every(o => o === head || off(at, o) >= CLEAR || o.y >= b.y + BODY || o.y + o.height <= (under ?? b.y - 2));
      }).sort((p, q) => off(p, b) - off(q, b));
    for (const to of sides) {
      const r = off(to, b), mx = Math.round((to.x - b.x) / r * INPUT_SCALE), mz = Math.round((to.z - b.z) / r * INPUT_SCALE), n = tick(mx, mz);
      if (off(n, to) < r - 1 / 32 || off(n, head) >= CLEAR) return {mx, mz};
    }
    return none;
  }

  /** Somebody is right in the way, with no room to go round. */
  function heldUp(m: Me, met: Other) {
    const {t, c, f} = m, {ctx, now, scene} = t, waited = now - f.legAt, turn = waited / SECOND !== (waited - m.every) / SECOND;
    if (t.spent.looked >= LOOKS || !(turn || waited <= m.every)) return; // looked just now
    let o = ctx.db.folk.key.find(met.key.slice(npcKey('').length));
    const way = o ? pathOf(ctx, o) : [], goes = !!o && o.leg < way.length;
    const me = h.characterOf(ctx, c.key)!, touched = h.characterOf(ctx, met.key);
    if (!me.body || !touched?.body) return;
    let them = touched, body = touched.body;
    // Whoever stands there is walked round, by another way if it takes one, and what is nobody's pushed aside if there is none.
    if (!goes && roundThem(m, me.body, met)) return;
    if (stray(ctx, met.key)) { h.shove(ctx, met.key, me.body, scene); return; }
    // Up against two of them, the one they touched may well be clear of their way, and the other in it.
    const path = pathOf(ctx, f), inWay = (b: Body) => through(scene.columns, me.body!, path, legLeft(path, f.leg, me.body!), b);
    if (!goes && !inWay(body)) {
      const other = t.folk.map(({key}) => ctx.db.folk.key.find(key)).find(p => {
        const b = p && p.key !== f.key && p.town === f.town && p.leg >= pathOf(ctx, p).length && h.characterOf(ctx, npcKey(p.key))?.body;
        return !!b && far(b, me.body!) <= 2 && Math.abs(b.y - me.body!.y) < BODY && inWay(b);
      });
      if (other) { o = other; them = h.characterOf(ctx, npcKey(other.key))!; body = them.body!; }
    }
    // One of their own: whoever comes second makes way, or if they can't, the other does.
    if (o && o.town === f.town && !o.foe && (!goes || through(scene.columns, body, way, legLeft(way, o.leg, body), me.body))) {
      const mine = {f, c: me, b: me.body}, theirs = {f: o, c: them, b: body};
      const second = !goes || rankOf(f, me.body) < rankOf(o, body) ? theirs : mine;
      if (!makeWay(t, second, second === mine ? theirs : mine) && goes) makeWay(t, second === mine ? theirs : mine, second);
      return;
    }
    if (goes && waited >= QUEUES) roundThem(m, me.body, met);
  }
  /** Another way to where they are going, past somebody, if it isn't much longer. */
  function roundThem(m: Me, b: Body, met: Other): boolean {
    const {t, c, f} = m, {ctx} = t, path = pathOf(ctx, f), end = path[path.length - 1];
    if (!end || b.vy || b.grip || f.tries >= ROUNDS) return false;
    const from = startOf(t, b, c.key), left = path.length - f.leg;
    const inWay = (x: number, z: number, y: number) => Math.hypot(x - met.x, z - met.z) < CLEAR - 1 / 64 && Math.abs(y - met.y) < BODY;
    if (inWay(end.x, end.z, end.y)) return false;
    // Those of their own would make way for them. Nobody else does, however many stand beside that one:
    // past them all, by a longer way too, or else past that one.
    const strange = (x: number, z: number, y: number) => !!standersIn(t).get(cellNo(x, z))?.some(o => o.key !== c.key && o.town !== f.town && Math.abs(o.y - y) < BODY);
    // Nobody leaps for that alone: only who had to anyhow.
    const leaps = path.slice(f.leg).some(l => keysOf(l.move));
    const past = (all: boolean) => {
      const search: Search = {greed: 1.4, budget: Math.min(3000, 500 + left * 60), hands: !rides(m) && h.canFreeHands(t.ctx,c), spent: t.spent,
        extra: (x, z, y) => inWay(x, z, y) || all && strange(x, z, y) ? Infinity : stoodOn(t, x, z, y, c.key) ? CROWDED : 0};
      return leaps ? wayFor(m, from, [end], search) : findPath(groundFor(t, c), from, [end], search);
    };
    const wide = past(true), way = wide ?? past(false);
    if (!way?.length || way.length > left + (wide && strange(cellOf(met.x), cellOf(met.z), met.y) ? 80 : 40)) return false;
    setOut(ctx, f, from.aside ? [{x: from.x, z: from.z, y: from.y, move: 'walk'}, ...way] : way);
    m.save({leg: 0, tries: f.tries + 1});
    return true;
  }
  /** Off to the nearest place out of the way another is going, to wait there until they are by. */
  function makeWay(t: Turn, who: {f: Folk, c: Actor, b: Body}, whom: {f: Folk, c: Actor, b: Body}): boolean {
    const {ctx, now, scene} = t, {b} = who, path = pathOf(ctx, whom.f), f = ctx.db.folk.key.find(who.f.key)!, leg = legLeft(path, whom.f.leg, whom.b);
    if (!h.idle(ctx, who.c.key) || now < who.c.readyAt) return false;
    // Two on one ladder: the lower lets go of it.
    if (b.grip && whom.b.grip && b.y < whom.b.y) { release(ctx, f, asWas(f)); return true; }
    if (b.vy || b.grip) return false;
    const x = cellOf(b.x), z = cellOf(b.z), from = {x, z, y: under(t, b) ?? b.y}, by = whom.b;
    // The other's body takes up the cells it reaches. That may be the one they are on themselves, a step
    // of a stair, say: then what is beside it but behind the other is no way out either.
    const taken = (i: number, j: number) => Math.hypot(i - by.x, j - by.z) < CLEAR - 1 / 64, close = taken(x, z);
    const behind = (i: number, j: number) => close && Math.abs(i - x) <= 1 && Math.abs(j - z) <= 1 && !clearOf(b, {x: i, z: j}, by);
    const way = nearest(groundFor(t, who.c), from, n => !stoodOn(t, n.x, n.z, n.y, who.c.key) && !through(scene.columns, by, path, leg, n, PAST),
      (i, j, y) => Math.abs(y - by.y) < BODY && (taken(i, j) || behind(i, j)) ? Infinity : stoodOn(t, i, j, y, who.c.key) ? CROWDED : 0, t.spent);
    if (!way) return false;
    const {job, at} = asWas(f), first = rankOf(whom.f, by).split('\n')[1], old = pathOf(ctx, f), to = way[way.length - 1] ?? from, end = old[old.length - 1];
    // Told so already, and on their way there: not from the start again. If that gets them nowhere, the other goes.
    if (f.job === ASIDE && f.leg < old.length && f.at.startsWith(first + '\n') && end.x === to.x && end.z === to.z && end.y === to.y) return now - f.legAt < QUEUES;
    // Where they were comes first: that is what the other has to be past (letsBy).
    setOut(ctx, f, [{x: b.x, z: b.z, y: from.y, move: 'walk'}, ...way.length ? way : [{...from, move: 'walk' as const}]]);
    ctx.db.folk.key.update({...f, job: ASIDE, at: [first, job, at].join('\n'), leg: 1, legAt: now, nextAt: f.key === whom.f.key ? f.nextAt : now});
    return true;
  }
  /** Whether somebody still has to come by where they made way. */
  function letsBy(m: Me): boolean {
    const {t, c} = m, {ctx} = t, path = pathOf(ctx, m.f).slice(0, -1);
    return t.folk.some(({key}) => {
      const o = key !== m.f.key && ctx.db.folk.key.find(key), way = o && o.town === m.f.town && o.job !== ASIDE ? pathOf(ctx, o) : [];
      if (!o || o.leg >= way.length) return false;
      const b = h.characterOf(ctx, npcKey(key))?.body;
      return !!b && far(b, c.body!) <= AWAY && path.some(p => through(t.scene.columns, b, way, legLeft(way, o.leg, b), p, PAST));
    });
  }
  /** The way they are on from now. */
  function setOut(ctx: Context, f: Folk, path: Leg[]) {
    const legs = JSON.stringify(path.flatMap(l => [l.x, l.z, l.y, l.hold ? l.move + HELD + l.hold : l.move])), row = ctx.db.route.key.find(f.key);
    if (row) ctx.db.route.key.update({...row, legs}); else ctx.db.route.insert({key: f.key, roomId: f.roomId, legs});
  }
  const ROUND = 6;     // steps that they go out of their way round a trap, and look ahead for one
  const CROWDED = 8;   // steps out of the way that somebody standing there is worth
  const HURTS = 40;    // steps round that a drop is worth for each health it takes
  const PAST = 16;     // steps of somebody's way that others keep off
  // Ways round somebody on one way to a goal (Folk tries, while they walk). A row of people has each of them send
  // whoever comes round by the next, and every such way begins with a step or two. That is no getting on: after so
  // many, who stands there is asked to make way, and if nobody does, the goal is left alone like any other.
  const ROUNDS = 4;

  /** The ground as somebody finds their way over it: no drop that would be the end of them, and nothing too low for a rider. */
  const groundFor = (t: Turn, c: Actor): Ground => ({...t.ground, level: !!c.mount, columns: c.mount && c.tall && c.body ? headroom(t.ground.columns, c.body.x, c.body.z, c.body.y, c.tall) : t.ground.columns, drops: cubes => hurts(c)(dropSpeed(cubes))});
  /** What coming down so fast is worth to them. */
  const hurts = (c: Actor) => (speed: number) => { const harm = h.harm(speed); return harm >= c.health ? Infinity : harm * HURTS; };

  const going = (m: Me) => m.f.leg < pathOf(m.t.ctx, m.f).length;

  /** Those of the other side they can see (index.ts sightIn). */
  function foesOf(t: Turn, c: Actor): Foe[] {
    let list = t.foes.get(c.faction);
    const feud = h.feudIn(t.ctx, t.roomId), sight = t.sight ??= h.sightIn(t.ctx, t.roomId, feud);
    if (!list) {
      t.foes.set(c.faction, list = t.people.filter(o => relation(c as Character, o, feud) === 'foe')
        .flatMap(o => { const at = {...o, ...spot(o)}; return sight.unseen(c, at) ? [] : [{...h.targetOf(t.scene.world, o), shown: sight.shown(c, at)}]; }));
    }
    if (!list.length || !c.key && !sight.fog) return list;
    // But for whom this one in particular doesn't notice, or can't see from where it is: nobody looks into a fog from a town as such.
    const own = 'of ' + (c.key || ' ' + c.faction), mine = t.foes.get(own) ?? list.filter(o => !sight.dim(c, o) && !(c.key && h.misses(t.ctx, c, o)));
    t.foes.set(own, mine);
    return mine;
  }
  /** Within sight, and no more than high above or below them. Those who wait upstairs mind who is at the door.
   * shown: only of those a spell shows them. */
  function nearestFoe(t: Turn, c: Actor, f: Folk, sight: number, high = 7, shown = false, where: (o: Target) => boolean = () => true, list = foesOf(t, c)): Target | undefined {
    if (!list.length) return undefined;
    let best: Target | undefined, at = sight;
    const y = h.targetOf(t.scene.world, c).y;
    for (const o of list) {
      const d = Math.hypot(o.x - c.body!.x, o.z - c.body!.z);
      if (d <= at && Math.abs(o.y - y) < high && (d <= ARM || !blocked(t, f, o.key, o)) && (!shown || o.shown) && where(o) && h.canSee(t.scene.world, c, o)) { at = d; best = o; }
    }
    return best;
  }
  /** The nearest foe that what they hold would hit from where they stand, however far up or down.
   * where: only of those there. hands: also with what doesn't shoot. */
  function inShot(t: Turn, c: Actor, f: Folk, sight: number, where: (o: Target) => boolean = () => true, hands = false, list = foesOf(t, c)): Target | undefined {
    const at = c.body!, off = (o: Target) => Math.hypot(o.x - at.x, o.z - at.z);
    const near = list.filter(o => off(o) <= sight && where(o)).sort((a, b) => off(a) - off(b)).filter(o => h.canSee(t.scene.world, c, o)).slice(0, 6);
    if (!near.length || !hands && !h.shoots(t.ctx, c)) return undefined;
    return near.find(o => { const d = off(o) || 1; return h.attackOn(t.ctx, c, o, {x: (o.x - at.x) / d, z: (o.z - at.z) / d}, t.scene.world); });
  }

  /** Whom something has them go for before anybody else: one who taunted them, if that is a foe they can get at,
   * and maddened, whoever is nearest, their own too. Within what they hold or look after, as ever. */
  function turnedOn(m: Me, up: boolean, limit: boolean | ((o: Target) => boolean)): Target | undefined {
    const {t, c, f, unit} = m, first = h.first(t.ctx, c.key), mad = h.raves(t.ctx, c.key), b = c.body!;
    if (!first && !mad) return undefined;
    const inside = limit === true ? heldBy(t, m.here, f) : undefined;
    const may = inside ? (o: Target) => Math.hypot(o.x - b.x, o.z - b.z) <= ARM || inside(o.x, o.z) : typeof limit === 'function' ? limit : () => true;
    const sight = unit.waits ? HEARS : brave(unit) ? SIGHT : ARM;
    const pick = (where: (o: Target) => boolean, list = foesOf(t, c)) => (up ? undefined : nearestFoe(t, c, f, sight, unit.waits ? SIGHT : 7, false, where, list))
      ?? (brave(unit) && (up || !b.vy && !b.grip) ? inShot(t, c, f, up ? WATCH : sight, where, !!inside, list) : undefined);
    const them = first ? pick(o => o.key === first && may(o)) : undefined;
    if (them || !mad) return them;
    const feud = h.feudIn(t.ctx, t.roomId), eyes = h.sightIn(t.ctx, t.roomId, feud);
    return pick(may, t.people.filter(o => o.health && mayRave(c as Character, o) && !eyes.hidden(c, {...o, ...spot(o)}) && !h.misses(t.ctx, c, {...o, ...spot(o)})).map(o => ({...h.targetOf(t.scene.world, o), shown: false})));
  }

  /** The near side of the gate to take for a place on the other side of a town's
   * wall, once one is being built: any town's, or only this one's. beyond: what is on that other side. off: how far outside that town somewhere is. */
  function gateTo(t: Turn, from: Node, to: Node, only?: string, cost?: Search['extra']): Node & {beyond(n: Node): boolean, off(n: Node): number} | undefined {
    for (const o of t.here) {
      if (only && o.name !== only) continue;
      const line = walledIn(o), {x, z, size: n} = line ?? o.site, {base} = o.site, within = (p: Node) => inSquare({x, z, size: n}, p);
      const going = within(from);
      if (going === within(to)) continue;
      const town = t.ctx.db.town.key.find(t.roomId + '/' + o.name);
      if (!town || !(line ? worksIn(t, town).some(w => w.name === RING) : o.plan.works.slice(0, town.next).some(w => w.name === 'ring'))) continue;
      const high = (p: {x: number, z: number}, out: boolean) => line ? o.raised?.(p.x, p.z) ?? 0 : out ? 0 : base;
      // One they would rather not go by (a foe is there) only if it is the only one: none at all to be had is up to the look for a way.
      const off = (a: {x: number, z: number}, b: {x: number, z: number}) => { const n = far(a, going ? from : to) + far(b, going ? to : from) + (cost ? cost(a.x, a.z, high(a, false)) + cost(b.x, b.z, high(b, true)) : 0); return n < Infinity ? n : 1e9; };
      const at = o.plan.gates.map(g => ({in: {x: o.site.x + g.in.x, z: o.site.z + g.in.z}, out: {x: o.site.x + g.out.x, z: o.site.z + g.out.z}})).sort((a, b) => off(a.in, a.out) - off(b.in, b.out))[0];
      if (at) return {...(going ? at.out : at.in), y: high(going ? at.out : at.in, going), beyond: p => within(p) !== going, off: p => Math.max(0, x - p.x, z - p.z, p.x - x - n + 1, p.z - z - n + 1)};
    }
    return undefined;
  }
  /** What somebody can do that takes a skill. undefined: nothing, or it came to nothing just now. */
  const leaperFor = ({t, c, f, unit}: Me): Leaper | undefined => {
    const by = saddled(unit) || c.mount || !h.canFreeHands(t.ctx,c) || blocked(t, f, LEAPS) ? undefined : h.leaper(t.ctx, c, t.course, unit.hands);
    return by && {...by, lands: hurts(c)};
  };
  /** findPath, with the leaps of whoever has a skill for them. Trying those out counts as looking. */
  function wayFor(m: Me, from: Node, goals: Node[], search: Search): Leg[] | undefined {
    const {t} = m, ground = groundFor(t, m.c), by = leaperFor(m);
    if (!by) return findPath(ground, from, goals, search);
    const {flown} = t.trials, way = findPath(ground, from, goals, {...search, leaps: {by, trials: t.trials, over: t.course}});
    t.spent.looked += (t.trials.flown - flown) * TRIED;
    return way;
  }
  /** Whether a leap still ends where it did when it was found, from where they are now, and who is in the way of it. From their
   * feet onto their hands that goes for all of the way until they stand again: nobody hangs about for room to get up. */
  function clears(t: Turn, c: Actor, by: Leaper, path: Leg[], at: number): {lands: boolean, met?: Other} {
    let go = lands(t, c, by, path[at - 1], path[at], {...c.body!});
    for (let i = at + 1; go.lands && !go.met && !path[at - 1].hold && path[i - 1].hold && i < path.length; i++) {
      const start = hung(t.ground, path[i - 1]);
      go = start ? lands(t, c, by, path[i - 1], path[i], start) : {lands: false};
    }
    return go;
  }
  function lands(t: Turn, c: Actor, by: Leaper, from: Leg, to: Leg, start: Walker): {lands: boolean, met?: Other} {
    const near = t.people.flatMap(({key, x, z}) => {
      const b = key !== c.key && far({x, z}, from) <= FAR + 2 && h.characterOf(t.ctx, key)?.body;
      return b ? [{key, x: b.x, z: b.z, y: b.y, height: BODY}] : [];
    });
    let met: Other | undefined;
    const lands = !!fly(t.ground, by, from, to, keysOf(to.move)!, start, w => { met ??= near.find(o => Math.hypot(o.x - w.x, o.z - w.z) < CLEAR && Math.abs(o.y - w.y) < BODY); });
    return {lands, met};
  }
  /** Look for a way and set out on it. 'later': too many looked this turn, or it takes a longer
   * look than this one was. 'none': there is none, or none within the longest look they give anything.
   * hold: what a worker keeps spoken for (claimOf) while only on the way to a gate. ahead: so many looks further on it begins. whose: who gives up their place there for them. */
  function route(m: Me, goals: Node[], search: Search & {ahead?: number, whose?: string}, job: string, at: string | ((end: Node) => string), hold?: string, accept?: (path: Leg[], from: Node, job: string, at: string) => boolean): 'found' | 'none' | 'later' {
    const {t, c, f} = m, {ctx} = t;
    if (t.spent.looked >= LOOKS) return 'later';
    // Looking what a skill is good for takes longer: only in a turn that has the time left for it.
    if (leaperFor(m)) {
      if (t.spent.looked >= ROOM) { t.queue.add(f.key); return 'later'; }
      t.queue.delete(f.key);
    }
    const b = h.characterOf(ctx, c.key)!.body!; // where the last step of this turn took them: not back on the ladder they just got off
    const from = startOf(t, b, c.key), {x, z} = from;
    const hands = !rides(m) && h.canFreeHands(ctx,c); // mount or two occupied sets cannot take a ladder
    // Round whoever stands about, where there is a way round, and never to where somebody does.
    const crowded = standersIn(t).size > 0, extra = crowded ? (x: number, z: number, y: number) => stoodOn(t, x, z, y, c.key) ? CROWDED : 0 : undefined;
    const {inside, ahead = 0, whose, ...rest} = search, tries = Math.min(f.tries + ahead, 2), longest = tries > 1 || !!rest.budget, how = {budget: 6000 << tries, greed: 1.4, hands, extra, ...rest, spent: t.spent,
      taken: crowded && !search.close && job !== 'foe' ? (n: Node) => (n.x !== x || n.z !== z) && stoodOn(t, n.x, n.z, n.y, c.key, whose) : undefined,
      inside: inside?.(x, z) ? inside : undefined};
    // In or out of a town with a wall: to its gate first. To shoot into one, or to stay by whoever does, only out of their own.
    const gate = job === 'foe' ? undefined : gateTo(t, from, goals[0], job === 'siege' || escorts(m.unit.role) ? m.town.name : undefined, search.extra);
    const toGate = () => { at = job + ' ' + claim(hold ?? (typeof at === 'string' ? at : '')); job = 'gate'; };
    // Whoever may get over that anywhere has it by the gate or over the wall, told apart by what each takes them
    // to where they are going, with no longer one taken for being nearer to begin with. From within they look as
    // far as outside it, and from far away first only as far as near it, straight for where they are going.
    const near = gate && leaperFor(m) ? gate.off(from) <= NEARBY : undefined, leaving = gate && gate.off(from) === 0;
    const either = near === undefined ? undefined : wayFor(m, from, goals, {...how, budget: Math.min(how.budget, COMPARED), greed: near ? FAIR : how.greed,
      done: leaving ? gate!.beyond : !near ? n => gate!.off(n) <= NEARBY : how.done && (n => gate!.beyond(n) && how.done!(n))});
    // With tries left to make they look again before they take the gate: what came of these is known by then.
    if (near && !leaving && t.trials.out && !longest && !either?.some(l => keysOf(l.move))) { m.save({tries: f.tries + 1}); return 'later'; }
    // Too far to compare in one look: on foot then, from the next on.
    if (near !== undefined && !either && t.spent.cut) { avoid(m, LEAPS); return 'later'; }
    if (either && !(near && !leaving)) toGate();
    const pass = gate && !either && wayFor(m, from, [gate], {greed: 1.4, budget: how.budget, close: 1, hands, extra: how.extra, spent: t.spent});
    if (pass && pass.length) toGate();
    const path = pass && pass.length ? pass : either || wayFor(m, from, goals, how);
    // The same for whoever has a skill, whatever the look was worth, while there are leaps left to try out: no more
    // of them than one turn may are, and what came of those is known the next time.
    const more = !path && !!leaperFor(m) && t.trials.out;
    if (!path && t.spent.cut && (!longest || more && f.tries < AGAIN)) { m.save({tries: f.tries + 1}); return 'later'; }
    if (!path) { if (more) m.save({tries: 0}); return 'none'; }
    const to = typeof at === 'string' ? at : at(path[path.length - 1] ?? from);
    // Already there, and it came to nothing: no use standing about.
    if (!path.length && f.job === job && f.at === to && !f.leg) return 'none';
    const way: Leg[] = from.aside ? [{x, z, y: from.y, move: 'walk'}, ...path] : path;
    if (accept && !accept(way, from, job, to)) return 'none';
    setOut(ctx, f, way);
    m.save({job, at: to, leg: 0, legAt: t.now, tries: 0});
    return 'found';
  }
  /** A trap that they see on the way they are on: round it and on, where that is only a few steps longer.
   * With no such way they go on as they were: it never keeps them from where they are going.
   * Only those on the floor they are on: snares has seen to that, with heights in the world, as b.y is not. */
  function roundTraps(m: Me) {
    const {t, c, f} = m, {ctx} = t, b = c.body!, goes = m.ticks * STEP * h.gait(ctx, c), near = b.vy || b.grip || t.spent.looked >= LOOKS ? [] : h.snares(ctx, c, goes);
    if (!near.length) return;
    const path = pathOf(ctx, f), on = (n: {x: number, z: number}) => near.some(s => Math.hypot(s.x - n.x, s.z - n.z) < s.reach + 0.5);
    const first = path.findIndex((l, i) => i >= f.leg && on(l));
    if (first < 0 || first - f.leg > ROUND + goes) return;
    const past = path.findIndex((l, i) => i > first && !on(l));
    if (past < 0 || path.slice(f.leg, past + 1).some(l => l.move !== 'walk')) return;
    const from = startOf(t, b, c.key), way = findPath(groundFor(t, c), from, [path[past]], {budget: 400, hands: false, spent: t.spent,
      inside: (x, z) => x === from.x && z === from.z || !on({x, z})});
    if (!way?.length || way.length > past - f.leg + ROUND || way.some(l => l.move !== 'walk')) return;
    setOut(ctx, f, [...way, ...path.slice(past + 1)]);
    m.save({leg: 0});
  }
  /** Something holds them where they are: they go on once it lets go, and only come down meanwhile if they are off the ground. */
  function stuck(m: Me) {
    const {ctx, scene, now} = m.t;
    h.stride(ctx, m.c, m.ticks, b => b.vy || clinging(b.grip) ? {mx: 0, mz: 0, bits: 0} : undefined, scene);
    m.save({legAt: now});
  }
  /** Follow the way they are on, for as many ticks as this look is worth. */
  function walkOn(m: Me) {
    if (h.rooted(m.t.ctx, m.c.key)) { stuck(m); return; }
    roundTraps(m);
    const {t, c, unit} = m, {ctx, now} = t, path = pathOf(ctx, m.f), pace = unit.pace ?? 1, usual = STEP * h.gait(ctx, c);
    const there = (at: Leg | undefined) => { // whether that surface is still where the path has it
      if (at?.hold) return !!hung(t.ground, at);
      const y = at && standAt(t.ground, at.x, at.z, at.y);
      return !at || (y !== undefined && Math.abs(y - at.y) <= 0.6);
    };
    let {leg} = m.f, lost = !there(path[leg]), {fx, fz} = m.f;
    const tries = m.f.job === ASIDE ? m.f.tries : 0; // once they are off this way: how often they went round was only for it
    // Both hands for a ladder or a leap: what they hold is put away while they are on it, and by the
    // time they set off on a leap, however far they walk before the next look.
    const climbing = path.slice(leg, leg + 3).some(l => l.move === 'climb') || path.slice(leg, leg + 3 + Math.ceil(m.ticks * STEP)).some(l => keysOf(l.move)) || c.body!.grip > 0;
    if (climbing && !h.canFreeHands(ctx,c)) lost = true;
    if (m.f.climbing !== (climbing && !lost)) h.climbs(ctx, c, () => m.save({climbing:climbing && !lost}));
    let met: Other | undefined, missed = false, tried = -1;
    // Somebody stays on a place of theirs: beside them is as near to it as it gets. But up to a foe
    // they go as far as the two bodies let them, for a clear swing.
    const last = m.f.job === 'foe' ? path[path.length - 1] : undefined;
    const on = (at: Leg, others: readonly Other[]) => others.find(o => Math.hypot(o.x - at.x, o.z - at.z) < CLEAR && Math.abs(o.y - at.y) < BODY);
    // For their life they run where it is flat, and don't dawdle in a game that has no running.
    const flees = claimOf(m.f).job === SHELTER;
    const busy = h.busy(ctx, c); // no hands yet for a ladder or a leap: they wait at the foot of it
    if (!lost) h.stride(ctx, c, m.ticks, (b, others, tick) => {
      const held = others.length ? (at: Leg) => at !== last && !!on(at, others) && stoodOn(t, at.x, at.z, at.y, c.key) : undefined;
      let s = steer({...b}, path, leg, held, usual,t.ground.columns), step = usual, run = 0;
      if (flees && !s.act && !s.lost && path[s.at]?.move === 'walk' && (path[s.at + 1]?.move ?? 'walk') === 'walk') {
        const most = h.sprint(ctx, c, b, s.mx, s.mz);
        if (most > usual) { step = most; run = SPRINT; s = steer({...b}, path, leg, held, step,t.ground.columns); }
      }
      if (s.at !== leg) {
        leg = s.at;
        // Something may have been built or knocked down there since.
        if (!there(path[leg])) { lost = true; return undefined; }
      }
      if (s.lost) { lost = missed = true; return undefined; }
      if (leg >= path.length) return undefined;
      const d = Math.hypot(s.mx, s.mz), {move} = path[leg], keys = keysOf(move), off = keys && path[leg - 1];
      if (busy && !b.vy && !b.grip && (move === 'climb' || keys)) return undefined;
      if (keys && off && tried !== leg && (off.hold ? holdAt(b, off,t.ground.columns) : !b.vy && !clinging(b.grip) && Math.abs(b.y - off.y) <= 0.6 && far(b, off) < 0.3)) {
        // Off only if it still ends where it did when it was found, and with nobody in the way.
        const by = h.leaper(ctx, c, t.scene, unit.hands), go = by && clears(t, {...c, body: b}, by, path, leg);
        if (!go?.lands) { lost = missed = true; return undefined; }
        met = go.met;
        if (met) return undefined;
        tried = leg;
      }
      if (d) { fx = s.mx / d; fz = s.mz / d; }
      const slow = move === 'walk' && !s.act && !flees ? pace : 1, input = {mx: Math.round(s.mx * slow), mz: Math.round(s.mz * slow), bits: s.act | run};
      met = undefined;
      if (!others.length) return input;
      if (b.vy || clinging(b.grip)) {
        // Off their feet nobody goes round anybody: they hold on until there is room.
        const n = tick(input.mx, input.mz, input.bits);
        if (n.x === b.x && n.z === b.z && n.y === b.y) met = others.map(o => ({o, off: Math.hypot(o.x - b.x, o.z - b.z)})).sort((p, q) => p.off - q.off)[0].o;
        return input;
      }
      // A ladder takes one at a time, and nobody jumps to where somebody is.
      met = move === 'climb' ? onLadder(b, path, leg, others) : move === 'walk' ? undefined : on(path[leg], others);
      if (met) return undefined;
      if (move === 'jump' || move === 'drop' || keys) return input;
      const go = skirt(b, input.mx, input.mz, input.bits, others, tick, step);
      met = go.met;
      return met ? undefined : {mx: go.mx, mz: go.mz, bits: input.bits};
    }, t.scene);
    // Somebody has the place they were bound for: they see from here what there is to do.
    const end = path[path.length - 1], at = leg >= path.length && end && h.characterOf(ctx, c.key)!.body!;
    if (at && m.f.job !== ASIDE && far(at, end) > 0.3) { ctx.db.route.key.delete(m.f.key); m.save({leg: 0, legAt: now, fx, fz, tries}); return; }
    // Another way that starts right where they stand gets them no further by itself: only a step does.
    const to = h.characterOf(ctx, c.key)!.body!, moved = to.x !== c.body!.x || to.z !== c.body!.z || to.y !== c.body!.y;
    // A leap may take a while, and is always over by itself.
    const further = moved && (leg !== m.f.leg || leg < path.length && !!keysOf(path[leg].move));
    // One nobody lets them off on is no better: on foot from here, for a while.
    if (leg < path.length && keysOf(path[leg].move) && !further && now - m.f.legAt > (met ? PATIENCE * STALL : STALL)) lost = missed = true;
    if (missed) avoid(m, LEAPS);
    if (m.f.climbing && !to.grip && (lost || leg >= path.length)) h.climbs(ctx, c, () => m.save({climbing: false}));
    if (lost || (!further && now - m.f.legAt > (met ? PATIENCE * STALL : STALL))) {
      ctx.db.route.key.delete(m.f.key);
      m.save({leg: 0, legAt: now, fx, fz, tries: tries + (lost ? 0 : 1)});
      if (m.f.job === ASIDE) m.save(asWas(m.f));
      if (!lost) {
        // Whoever gets nowhere leaves it to the others, and looks at something else first. They were round whoever
        // is in the way already if there was a way (heldUp); who fights looks for another once more.
        const {goal, at} = goalOf(m), again = !!goal && m.unit.role !== 'worker' && !blocked(t, m.f, TWICE + goal);
        if (again) avoid(m, TWICE + goal);
        else avoid(m, goal || [], unit.role === 'worker' ? {at: ''} : {job: '', at: '', foe: ''}, at,
          met || t.people.some(o => o.key !== c.key && o.body && far(o.body, to) <= 2 && Math.abs(o.body.y - to.y) < BODY) ? SOON : RETRY);
      }
    } else {
      m.save({leg, legAt: further ? now : m.f.legAt, fx, fz, tries: leg < path.length ? m.f.tries : tries});
      if (met) { heldUp(m, met); m.again(); }
    }
  }
  /** Nothing to be had there: leave it for a while, longer each time. */
  function giveUp(m: Me, goal: string | string[] = [], at?: {x: number, z: number}) {
    const tries = m.f.tries + 1, wait = SECOND << BigInt(Math.min(tries, 5) - 1);
    if (m.t.ctx.db.route.key.find(m.f.key)) m.t.ctx.db.route.key.delete(m.f.key);
    avoid(m, goal, {job: '', at: '', leg: 0, tries, nextAt: m.t.now + wait}, at);
    if (tries >= 3) breakOut(m);
  }
  const HOLE = 30; // steps that a cell with their town's blocks to take out of it is worth
  /** Shut in, with no way to the hall: a worker takes out what is in front of
   * them on the way their town's own blocks keep them from, and goes out by it.
   * That may be a floor laid at their head while they stood on a rack below it.
   * Nobody fills it until they are through; then it is mended like any breach. */
  function breakOut(m: Me): boolean {
    const {t, here, town} = m, b = h.characterOf(t.ctx, m.c.key)!.body!, over = t.scene.over!;
    if (inArms(m.unit.role) || t.spent.looked >= LOOKS) return false;
    const post = here.outposts?.find(o => !isStreet(o.name) && roundOut(o, 0)(cellOf(b.x), cellOf(b.z)));
    const from = startOf(t, b, m.c.key), work = post ? hallAt(post.n) : hallWork(here), out = [doorOf(here, work)];
    // Before the door, that is: whoever is right behind it may be shut in all the same.
    const outside = (n: Node) => far(n, out[0]) <= 3 && Math.abs(n.y - out[0].y) <= 2.2 && !here.worksAt(n.x, n.z).includes(work);
    const look: Search = {done: outside, budget: 12000, greed: 2, inside: post ? roundOut(post, 20) : insideTown(here), spent: t.spent};
    const ground = groundFor(t, m.c), way = findPath(ground, from, out, look);
    // Through: off by it before the hole is mended, not back to work inside.
    if (way) return m.f.job === 'out' && way.length > 0 && route(m, out, look, 'out', '') === 'found';
    // The same, were nothing of the town's standing at their height.
    const mine = (x: number, y: number, z: number) => {
      const hit = over.blockAt(x, y, z);
      return hit?.work.startsWith(town.key + '/') ? hit : undefined;
    };
    const shuts = (x: number, z: number, s: {lo: number, hi: number}) => s.lo >= from.y - 0.01 && s.lo < from.y + BODY && !!mine(x, (s.lo + s.hi) / 2, z);
    const ghost: Ground = {...ground, columns: (x, z) => {
      const col = ground.columns(x, z);
      return col && {...col, spans: col.spans.filter(s => !shuts(x, z, s))};
    }};
    ghost.columns.ground = ground.columns.ground;
    // By as few of them as can be: they only reach the first two, and what is a step away over a rack may be a whole wall ahead.
    const kept = (x: number, z: number) => (ghost.columns(x, z)?.spans.length ?? 0) < (t.ground.columns(x, z)?.spans.length ?? 0);
    // Going corner to corner takes both cells beside it as well.
    const past = findPath(ghost, from, out, {...look, extra: (x, z) => kept(x, z) ? HOLE : 0}) ?? [];
    const cells = past.flatMap((leg, i) => {
      const at = past[i - 1] ?? from;
      return leg.x === at.x || leg.z === at.z ? [leg] : [{x: leg.x, z: at.z}, {x: at.x, z: leg.z}, leg];
    });
    // Whatever of theirs is there, low or thin as it is, what is before their chest first.
    const chest = from.y + BODY * 0.7, off = (s: {lo: number, hi: number}) => Math.abs((s.lo + s.hi) / 2 - chest);
    for (const cell of cells) for (const s of far(cell, from) > 2 ? [] : (ground.columns(cell.x, cell.z)?.spans ?? []).filter(s => shuts(cell.x, cell.z, s)).sort((p, q) => off(p) - off(q))) {
      const hit = mine(cell.x, (s.lo + s.hi) / 2, cell.z)!;
      m.save({job: 'out', at: '', tries: m.f.tries});
      h.perform(t.ctx, h.characterOf(t.ctx, m.c.key)!, {act: 'work', task: {on: 'block', ...hit, clear: true}}, t.scene);
      m.save({job: 'out', nextAt: t.now + WORKING});
      return true;
    }
    // It may be more than they reach from here, footings or the wall behind a rack: on through what is out by now, to the next of it.
    const shut = past.findIndex(at => kept(at.x, at.z));
    return shut > 0 && route(m, [past[shut - 1]], {...look, done: undefined}, 'out', '') === 'found';
  }

  // ---- Workers ----

  // Before a worker sets out they speak for one thing to do, a block or a tree,
  // and for a place of their own to stand at it: nobody else of the town goes
  // for either. It is said by nothing but their own row (job and at, as
  // TARGET@PLACE), so it is over the moment that says something else: done,
  // given up, no way there, called off, or dead.
  interface Claim {job: string; target: string; place: string; worker?: string}
  const claim = (target: string, place = '') => target + '@' + place;
  const placeOf = (n: Node) => n.x + ',' + n.z + ',' + n.y;
  function claimOf(f: Folk): Claim {
    let {job, at} = asWas(f);
    if (job === 'gate') { const cut = at.indexOf(' '); job = at.slice(0, Math.max(0, cut)); at = at.slice(cut + 1); }
    const cut = at.lastIndexOf('@');
    return cut < 0 ? {job, target: at, place: ''} : {job, target: at.slice(0, cut), place: at.slice(cut + 1)};
  }
  /** A block as they speak for it, and the work and number of one: NaN for none. */
  const blockKey = (work: string, i: number | '') => work + '#' + i;
  function blockIn(target: string): {work: string, i: number} {
    const cut = target.lastIndexOf('#');
    return cut < 0 ? {work: target, i: NaN} : {work: target.slice(0, cut), i: parseInt(target.slice(cut + 1))};
  }
  /** What the town's other workers have spoken for as it stands now, this turn's too. */
  const claimsOf = (m: Me): Claim[] => m.t.folk.filter(o => o.town === m.f.town && o.key !== m.f.key)
    .flatMap(o => { const f = m.t.ctx.db.folk.key.find(o.key); return f && unitOf(m.town, f.unit)?.role === 'worker' ? [{...claimOf(f), worker: f.key}] : []; });


  /** Approximate travel time in walking cells, along the real remaining route,
   * including climbs and terrain-relative heights. A useful margin protects
   * near ties from changing owners every few steps. */
  function timeTo(t: Turn, c: Actor, route: readonly Leg[], pace: number): number {
    if (!c.body) return Infinity;
    let was: Node = c.body, time = 0;
    for (const step of route) {
      const dy = Math.abs(feetAt(t.scene,t.roomId,t.seed,step)-feetAt(t.scene,t.roomId,t.seed,was)), dx = Math.hypot(was.x-step.x,was.z-step.z);
      time += step.move==='walk' ? Math.hypot(dx,dy)/Math.max(0.1,pace) : Math.max(dx,dy*1.5,0.5);
      was=step;
    }
    return time / Math.max(0.1,h.gait(t.ctx,c));
  }
  type Transfer = {claim: Claim, row: Folk, left: number};
  function enRoute(m: Me, claim: Claim): Transfer | undefined {
    const {t,here,town,f}=m, {ctx,now}=t, row=claim.worker && ctx.db.folk.key.find(claim.worker);
    if (!row || row.town!==town.key || row.job!==claim.job || claimOf(row).target!==claim.target || claimOf(row).place!==claim.place || !claim.place ||
        row.climbing || row.foe || postOf(ctx,here,row.key)?.n!==postOf(ctx,here,f.key)?.n || ctx.db.hiring.key.find(row.key)) return;
    const c=h.characterOf(ctx,npcKey(row.key)), path=pathOf(ctx,row).slice(row.leg);
    if (!c?.health || !c.body || c.body.vy || c.body.grip || c.readyAt>now || !h.idle(ctx,c.key) || !path.length ||
        placeOf(path[path.length-1])!==claim.place) return;
    const left=timeTo(t,c,path,unitOf(town,row.unit)?.pace??1);
    return left>2 ? {claim,row,left} : undefined;
  }
  /** Only commit a handoff after route() has found the final work position.
   * Its search may instead find a gate, be deferred, or fail: in every such
   * case the previous assignment remains untouched. */
  function handoff(m: Me, offered: Transfer, goal: Node, search: Search & {ahead?: number}, done: (n:Node)=>boolean,
      claims: Claim[]): 'found' | 'none' | 'later' {
    const {claim: old}=offered, {t,c,unit}=m, {ctx,now}=t;
    const places=new Set(claims.filter(o=>o.worker!==old.worker).map(o=>o.place));
    const b=h.characterOf(ctx,c.key)?.body, retry='handoff:'+old.job+' '+old.target;
    if(!b||blocked(t,m.f,retry)) return 'none';
    // Even the closest acceptable position must beat the current worker by
    // two walking cells or fifteen percent; expensive searches are for plausible transfers only.
    const ahead = Math.max(0,Math.hypot(b.x-goal.x,b.z-goal.z)-workReach) / Math.max(1,(unit.pace??1)*h.gait(ctx,c));
    if (ahead + Math.max(2,offered.left*.15)>=offered.left) return 'none';
    const found=route(m,[goal],{...search,done:n=>!places.has(placeOf(n))&&done(n)},old.job,end=>claim(old.target,placeOf(end)),old.target,(path,from,job,at)=>{
      if(job!==old.job || !at.startsWith(old.target+'@')) return false;
      const live=enRoute(m,old), here=h.characterOf(ctx,c.key);
      if(!live || !here?.body || timeTo(t,here,path,unit.pace??1)+Math.max(2,live.left*.15)>=live.left) return false;
      // Single server reducer: release, then immediately commit the new
      // route/claim. Carried resources and any paid work rows are untouched.
      release(ctx,live.row,{nextAt:now,legAt:now});
      return true;
    });
    // A rejected transfer says nothing about the underlying job. Leave only
    // the optional handoff alone briefly, so a blocked shortcut doesn't
    // spend the town's pathfinding budget every time this worker thinks.
    if(found==='none')avoid(m,retry,{},undefined,SOON);
    return found;
  }

  /** A reachable walking cell is not necessarily a reachable work position:
   * a closed wall may separate the worker from a nearby repair. Check the
   * whole eye-to-block segment; the block being repaired is its end, not an
   * obstacle in front of it. */
  function clearWork(m: Me, w: Work, block: {id:number,x:number,y:number,z:number,turns:number}, at: Node): boolean {
    const span=spanOf(block), y=high(m,w,at)+EYE, top=(span.lo+span.hi)/2;
    const dx=block.x-at.x, dz=block.z-at.z, dy=top-y, steps=Math.ceil(Math.hypot(dx,dy,dz)/.1);
    for(let i=1;i<steps;i++){
      const x=at.x+dx*i/steps,z=at.z+dz*i/steps,h=y+dy*i/steps;
      if(cellOf(x)===block.x&&cellOf(z)===block.z&&h>=span.lo&&h<=span.hi)continue;
      if(m.t.scene.world.solid(x,h,z))return false;
    }
    return true;
  }

  /** Feet as high as a work's blocks count it. */
  const high = (m: Me, w: Work, at: Node) => w.index < OUT ? at.y : feetAt(m.t.scene, m.t.roomId, m.t.seed, at);
  /** The saved finished flag is monotonic: a work once fully raised remains
   * a repair even if every block is destroyed. Only new placements on an
   * unfinished work must wait for the whole preceding layer. */
  function buildFirst(w: Work, fabric: Fabric): (i:number)=>boolean {
    return w.finished ? () => false : fabric.needsLayer();
  }
  /** A finished building is mended from the top down. Not over a hole with something in it that nobody has any more: that
   * comes up only with what is laid under it, and what goes in over its head would have to come down again for that. */
  function overPit(w: Work, fabric: Fabric, ctx: Context, people: Actor[], scene: Scene): (i: number) => boolean {
    const pits = !w.finished || !w.missing ? [] : people.flatMap(o => {
      if (!o.health || !stray(ctx, o.key)) return [];
      const x = o.body?.x ?? o.x, z = o.body?.z ?? o.z, near = (i: number) => Math.abs(fabric.blocks[i].x - x) < 0.5 + RADIUS && Math.abs(fabric.blocks[i].z - z) < 0.5 + RADIUS;
      const holes = [-1, 0, 1].flatMap(dx => [-1, 0, 1].flatMap(dz => fabric.over(cellOf(x) + dx, cellOf(z) + dz))).filter(i => !fabric.state[i] && near(i));
      if (!holes.length) return [];
      const y = o.body ? scene.world.feet(o.body) : scene.world.floor(o.x, o.z), low = Math.min(...holes.map(i => spanOf(fabric.blocks[i])).filter(b => b.hi > y).map(b => b.lo));
      return low < Infinity ? [{near, low}] : [];
    });
    return pits.length ? i => !fabric.state[i] && pits.some(p => p.near(i) && spanOf(fabric.blocks[i]).lo > p.low) : () => false;
  }
  const layerKey = (w: Work, y: number) => w.key + '@layer:' + y;
  /** The blocks of a work that could go up or be mended now, for what the town
   * has and with nobody else standing where they go. What nothing would hold up
   * yet is not to do at all until something does. todo: how many are, up to AHEAD. */
  function wanted(m: Me, w: Work): {fabric: Fabric, blocks: number[], cost: Stock, todo: number} | undefined {
    const fabric = fabricOf(m.t.ctx, w.key), town = m.t.ctx.db.town.key.find(m.town.key)!;
    if (!fabric) return undefined;
    const frame = w.missing ? frameOf(m.t.ctx, town.key) : undefined;
    const firstBlock = buildFirst(w, fabric);
    const pit = overPit(w, fabric, m.t.ctx, m.t.people, m.t.scene);
    // Repair candidates must include lower layers too: the top forty-eight
    // can all be out of reach, spoken for, or unaffordable.
    const todo = fabric.todo(Infinity, i => {
      if (firstBlock(i) || pit(i) || w.finished && blocked(m.t,m.f,layerKey(w,fabric.blocks[i].y))) return true;
      const p = fabric.state[i] ? undefined : frame?.piece(w.index, i);
      return !!p && !frame!.support.stands(p);
    }, w.finished ? 'repair' : 'build');
    // Short of hands, nothing is built with what the next worker costs; and in a town with folk never,
    // so that whoever is raised after the last of them is gone can be paid to begin again.
    const units = defOf(m.town).units, hand = units.find(u => u.role === 'worker')!.cost;
    const few = m.t.folk.filter(o => o.town === m.f.town && unitOf(town, o.unit)?.role === 'worker').length < (towns!.folk?.hands ?? towns!.start.workers);
    // Nor with what somebody is on their way to a job for.
    const has = ownedBy(m.t.ctx, town).town, kept = plus(owed(m.t.ctx, town, 'town'), few || towns!.folk ? hand : {}, towns!.folk?.wages ?? 1);
    // Nor with what goes into the next piece somebody can't take up a job without.
    const first = makesOf(m.t, town).next;
    if (first) for (const [what, n] of parts(first)) kept[what] += n;
    const leaving = m.t.folk.map(o => m.t.ctx.db.folk.key.find(o.key)).filter(o => o?.job === 'out' && o.key !== m.f.key)
      .map(o => m.t.ctx.db.npcBody.key.find(o!.key)!);
    const {x, z, size: n} = m.here.site, post = outpostOf(m.here, w.index), on = post && w.index === hallAt(post.n) ? roundOut(post, 1) : post ? () => true :
      (a: number, b: number) => a >= x && b >= z && a < x + n && b < z + n;
    const bodies = m.t.people.filter(o => o.key !== m.c.key && on(o.x, o.z) && !stray(m.t.ctx, o.key))
      .map(o => h.characterOf(m.t.ctx, o.key)).flatMap(o => o?.health && o.body ? [post ? {...o.body, y: high(m, w, o.body)} : o.body] : []);
    // A town that keeps by pay (`wages`) and has too little for the next of those hands earns that first.
    const poor = few && towns!.folk?.wages !== undefined && !covers(has, hand);
    const cost = stock(), counted = new Map<number,number>();
    const blocks = todo.filter(i => {
      const p = blockOf(towns!, town.index, fabric.blocks[i].id);
      const y = fabric.blocks[i].y, n=counted.get(y) ?? 0;
      if (n < AHEAD) { for (const what of RESOURCES) cost[what] += p[what]; counted.set(y,n+1); }
      return !poor && covers(has, p, towns!.folk ? Object.fromEntries(parts(p).map(([what]) => [what, kept[what]])) : kept) &&
        !leaving.some(b => far(b, fabric.blocks[i]) <= 2.5) && (!!fabric.state[i] || !bodies.some(b => fabric.meets(i, b.x, b.z, b.y, RADIUS, BODY)));
    });
    // Construction order governs placement, not gathering. Keep at most one
    // carry-load of each material still needed by this work on hand, including
    // later layers, so the last stone is not spent before anybody fetches more.
    if (!w.finished) {
      const ahead = stock(), limit = towns!.load;
      for (const i of fabric.todo(Infinity)) {
        const p = blockOf(towns!, town.index, fabric.blocks[i].id);
        for (const what of RESOURCES) ahead[what] = Math.min(limit, ahead[what] + p[what]);
      }
      for (const what of RESOURCES) cost[what] = Math.max(cost[what], ahead[what]);
    }
    return {fabric, blocks, cost, todo: Math.min(AHEAD,todo.length)};
  }

  function toil(m: Me) {
    const {t, c} = m, {ctx, now, scene} = t, {f} = m, def = towns!;
    const b = h.characterOf(ctx, c.key)!.body!, load = loadOf(ctx, f), carrying = total(load);
    const again = () => h.characterOf(ctx, c.key)!;
    const stroke = (task: Task) => {
      if (!scene) return false;
      h.perform(ctx, again(), {act: 'work', task}, scene);
      if (task.on === 'gear' || task.on === 'craft') t.onWay?.delete(m.town.key);
      const after = ctx.db.folk.key.find(f.key)!;
      const done = ctx.db.npcBody.key.find(f.key)!.readyAt > now;
      // What the stroke wrote stands; only when to look next is still ours.
      m.save({gold: after.gold, wood: after.wood, fx: after.fx, fz: after.fz, tries: 0, legAt: now});
      return done;
    };
    if (now < c.readyAt) { m.save(); return; }
    if (f.job === 'out' && breakOut(m)) return;
    const own = claimOf(f), claims = claimsOf(m), spoken = new Set(claims.map(o => o.job + ' ' + o.target)), places = new Set(claims.map(o => o.place));
    const free = (w: Work, blocks: number[]) => blocks.filter(i => !spoken.has('block ' + blockKey(w.key, i)));

    // At it already? The block they came for first, if it is still to do, and
    // then whatever nobody else is coming for within reach, each spoken for in turn. With
    // a full load they had no way home with only until they would try that again.
    if (f.job === 'block' && (carrying < def.load || blocked(t, f, 'store'))) {
      const at = blockIn(own.target), w = ctx.db.townWork.key.find(at.work), want = w && wanted(m, w);
      if (w && want) {
        const y = high(m, w, b), reach = free(w, want.blocks).filter(i => want.fabric.within(i, b.x, b.z, y + EYE) && !want.fabric.meets(i, b.x, b.z, y, RADIUS, BODY));
        if (!w.finished && reach.includes(at.i)) reach.unshift(...reach.splice(reach.indexOf(at.i), 1));
        for (const i of reach) if (stroke({on: 'block', work: w.key, block: i})) {
          m.save({at: claim(blockKey(w.key, reach.find(j => j !== i) ?? ''), own.place)});
          return;
        } else if (!want.fabric.state[i] && t.people.some(o => stray(ctx, o.key) && o.body && want.fabric.meets(i, o.body.x, o.body.z, high(m, w, o.body), RADIUS, BODY)))
          avoid(m, blockKey(w.key, i)); // what stands there can't be pushed off for now
      }
    } else if (f.job === 'tree' && carrying < def.load && own.target) {
      const [x, z] = own.target.split(',').map(Number);
      if (stroke({on: 'tree', x, z})) return;
    } else if (f.job === 'mine' && carrying < def.load) {
      if (stroke({on: 'mine'})) return;
    } else if (f.job === CRAFT && own.target) {
      // It is paid for with the first stroke: what came up since they set out goes before a turn for a shop then too.
      const r = ctx.db.craft.key.find(own.target);
      if (r && onTurn(r) && turnsWait(t, m.town, m.here)) ctx.db.craft.key.delete(r.key);
      else if (stroke({on: 'craft', place: own.target})) return;
    } else if (f.job === 'crop' && carrying < def.load && own.target) {
      if (stroke({on: 'crop', work: own.target})) return;
      if (load.food) { fetchOrCarry(m, places); return; } // the last of it: home with that
    } else if (f.job === 'deposit' && carrying < def.load && own.target) {
      const [x, z] = own.target.split(',').map(Number);
      if (stroke({on: 'deposit', x, z})) return;
      if (load.food) { fetchOrCarry(m, places); return; }
    } else if (f.job === 'store' && carrying) {
      if (stroke({on: 'store'})) return;
    } else if (f.job === TAKE || f.job === BRING) {
      if (stroke({on: 'gear', work: own.target.slice(GEAR.length)})) return;
    }

    // Something else, then. A full load goes home first, or after some other work if they were just kept from it.
    const {here, town} = m, later = () => m.save({at: ''}); // nothing is kept for who isn't on their way
    const shut = (goal: string) => blocked(t, m.f, goal);
    // No way there: that is left alone, and on with the next thing in the same look.
    let missed = false;
    const miss = (goal: string | string[]) => { missed = true; avoid(m, goal, {at: '', tries: m.f.tries + 1}); };
    const home = () => { if (shut('store')) return false; fetchOrCarry(m, places); return true; };
    /** Into a building, to where things are put down there: for gear that waits there, or with some for it. */
    const into = (w: Work, job: string): boolean => {
      const goal = GEAR + w.key, stores = storesAt(ctx, town, here, w.index, w.name), share = m.f.tries > 1;
      const r = route(m, stores, {...wayTo(here, w.index), done: n => stores.some(s => far(n, s) <= (s.cell ? 1 : 2) && handsFrom(m, s, n)) && (share || !places.has(placeOf(n)))},
        job, end => claim(goal, placeOf(end)), goal);
      if (r === 'none') { miss(goal); return false; }
      if (r === 'later') later();
      return true;
    };
    // Gear they have in their hands for another building goes there before anything else.
    const gear = onWay(t, town).filter(i => i.owner === loadBy(f.key)), bound = gear.length ? ctx.db.townWork.key.find(gear[0].slot) : undefined;
    if (hasShelf(ctx, bound) && !shut(GEAR + bound.key) && !beset(t, town, here, bound) && into(bound, BRING)) return;
    if (carrying >= def.load && home()) return;
    const busy = (job: string, work?: string) => claims.filter(o => o.job === job && (work === undefined || blockIn(o.target).work === work)).length;
    const crew = Math.max(1, claims.length);
    // Who works at an outpost sees to that and what lies about it, and leaves the town to the rest.
    const post = postOf(ctx, here, f.key);
    const works = worksOf(ctx, town), row = ctx.db.town.key.find(town.key)!, has = ownedBy(ctx, row), needs = stock();
    const mine = (w: Work) => !post || centreOf(here, w.index) === post;
    /** With outposts, or stores all over the town, the shortest walk there and on to where it can be put down comes first. */
    const byTrip = <T extends {x: number, z: number}>(all: T[], what: Resource): T[] => {
      if (!here.outposts && !towns!.stores) return all;
      const to = storesOf(ctx, town, here, {[what]: 1}).filter(s => !shut('store@' + s.work)), from = post ? {x: post.doorX, z: post.doorZ} : c;
      const off = (p: {x: number, z: number}, q: {x: number, z: number}) => Math.hypot(p.x - q.x, p.z - q.z);
      return all.map(d => ({d, far: off(d, from) + Math.min(...to.map(s => off(d, s)))})).sort((p, q) => p.far - q.far).map(o => o.d);
    };
    /** The deposits of something with any left that nobody else is at. Through a gate on the way to one, that one. */
    const offerAt=(job:string,target:string)=>{const o=claims.find(o=>o.job===job&&o.target===target);return o&&!shut('handoff:'+job+' '+target)?enRoute(m,o):undefined;};
    const mayTake=(job:string,target:string)=>!spoken.has(job+' '+target)||!!offerAt(job,target);
    const deposits = (what: Resource) => {
      const all = here.deposits.filter(d => def.deposits![d.kind].resource === what && mayTake('deposit',d.x+','+d.z) && !shut(d.x + ',' + d.z) && leftAt(ctx, town, d));
      const same = f.job === 'gate' && own.job === 'deposit' ? all.filter(d => d.x + ',' + d.z === own.target) : [];
      if(same.length)return same;
      const offered=all.filter(d=>spoken.has('deposit '+d.x+','+d.z)).sort((p,q)=>far(p,c)-far(q,c)).slice(0,3);
      return [...offered,...byTrip(all.filter(d=>!spoken.has('deposit '+d.x+','+d.z)),what)];
    };
    /** Off to one of these; false if there are none, or no way to any. */
    const go = (to: {x: number, z: number}[]) => {
      if (!to.length) return false;
      for(const q of to){const take=offerAt('deposit',q.x+','+q.z);if(!take)continue;
        const r=handoff(m,take,{...q,y:0},{},n=>far(n,q)<=1&&gettable(ctx,c,{...b,...n},{on:'deposit',x:q.x,z:q.z},scene),claims);
        if(r==='found')return true;if(r==='later'){later();return true;}
      }
      to=to.filter(q=>!spoken.has('deposit '+q.x+','+q.z));if(!to.length)return false;
      const beside = (n: Node) => to.find(q => far(n, q) <= 1);
      const r = route(m, to.map(q => ({x: q.x, z: q.z, y: 0})), {done: n => !!beside(n) && !places.has(placeOf(n))}, 'deposit',
        end => { const q = beside(end)!; return claim(q.x + ',' + q.z, placeOf(end)); }, to[0].x + ',' + to[0].z);
      if (r === 'none') { miss(to.map(q => q.x + ',' + q.z)); return false; }
      if (r === 'later') later();
      return true;
    };
    // Something to eat comes first, while another could be raised for it: what grows nearest, one to each place.
    if (def.folk && (!post || works.some(w => def.buildings[w.name]?.grows && mine(w))) && hungry(m, has.town.food, claims) && !(load.food && shut('store'))) {
      if (load.food) { fetchOrCarry(m, places); return; }
      const off = (w: Work) => far(doorOf(here, w.index), c), ready = works.filter(w => ripe(ctx, w) && mine(w) && !shut(w.key) && mayTake('crop',w.key));
      const w = ready.sort((p, q) => off(p) - off(q))[0], bush = (post ? [] : deposits('food')).sort((p, q) => far(p, c) - far(q, c))[0];
      // With another load that would be mixed up with it: home first.
      const mixed = OTHERS.some(what => load[what]);
      if ((w || bush) && mixed && home()) return;
      for (const field of mixed || carrying >= def.load ? [] : bush && w && far(bush, c) >= off(w) ? [true, false] : [false, true]) {
        if (!field) { if (bush && go([bush])) return; continue; }
        if (!w) continue;
        const at = roomOf(ctx, town, here, w.index, def.buildings[w.name].grows!.room ?? '');
        const take=offerAt('crop',w.key);
        const r=take?handoff(m,take,at,wayTo(here,w.index),n=>far(n,at)<=2&&Math.abs(n.y-at.y)<1,claims):
          route(m, [at], {...wayTo(here, w.index), done: n => far(n, at) <= 2 && Math.abs(n.y - at.y) < 1 && !places.has(placeOf(n))}, 'crop', end => claim(w.key, placeOf(end)), w.key);
        if (r === 'none') { if(!take)miss(w.key); continue; }
        if (r === 'later') later();
        return;
      }
    }
    // Whoever has some of what the town is out of digs the rest of a load, if there is more of it, and brings it home:
    // somebody waits for that, and there is always one more block to lay.
    const out = OTHERS.find(what => load[what] && !has.town[what]);
    if (out && (own.job !== 'store' && go(deposits(out).slice(0, 6)) || home())) return;
    // What was made for another building's shelf is carried there, by up to half of them, with their hands free. First what somebody waits for.
    if (GEARED && !gear.length && busy(TAKE) + busy(BRING) < Math.max(1, crew >> 1)) {
      const waits = new Map<string, {to: string, first: boolean}>();
      for (const i of onWay(t, town)) {
        const at = waitsAt(i);
        if (at === undefined || waits.get(at)?.first) continue;
        const first = awaited(ctx, town, i);
        if (first || !waits.has(at)) waits.set(at, {to: i.slot, first});
      }
      const calm = (key: string) => { const w = works.find(w => w.key === key); return hasShelf(ctx, w) && !shut(GEAR + key) && !beset(t, town, here, w); };
      const from = works.filter(w => waits.has(w.key) && mine(w) && !spoken.has(TAKE + ' ' + GEAR + w.key) && calm(w.key) && calm(waits.get(w.key)!.to));
      const off = (w: Work) => far(doorOf(here, w.index), c), late = (w: Work) => Number(!waits.get(w.key)!.first);
      if (from.length && carrying) { if (home()) return; }
      else for (const w of from.sort((p, q) => late(p) - late(q) || off(p) - off(q)).slice(0, 2)) if (into(w, TAKE)) return;
    }
    // What somebody waits for to take up a job is made before anything is built, by some of them.
    if (def.folk && !post && setTo(m, 'needed', claims, places, home, miss)) return;
    /** How many are at a deposit of that, or on the way, and what the others who aren't have of it with them. */
    const fetched = (what: Resource) => {
      const kind = (o: Claim) => o.job === 'deposit' && here.deposits.some(d => d.x + ',' + d.z === o.target && def.deposits![d.kind].resource === what);
      return {at: claims.filter(kind).length, carried: t.folk.reduce((n, o) => {
        const held = o.town === town.key && o.key !== f.key ? ctx.db.burden.key.find(o.key) : undefined;
        return n + (held?.resource === what && !kind(claimOf(ctx.db.folk.key.find(o.key)!)) ? held.amount : 0);
      }, 0)};
    };
    // Nor is what that takes left lying until everything is built: a few of them fetch what there is too little of.
    if (def.folk && !post && carrying < def.load && busy('deposit') < Math.max(1, crew >> 2)) {
      const {first} = makesOf(t, town);
      for (const what of OTHERS) if (first[what] && !(load[what] ? 0 : total(load))) {
        const {at, carried} = fetched(what);
        if (first[what] > has.town[what] + carried + at * def.load && go(deposits(what).slice(0, 6))) return;
      }
    }
    // Nor do its shops wait for that: with hands enough one of them sees to what one is known for and is out of.
    if (def.folk?.shops && !post && crew >= def.folk.hands && setTo(m, 'turn', claims, places, home, miss)) return;
    const unbuilt = works.filter(w => !w.finished && mine(w));
    // An active outpost used to attract every unposted worker before any
    // core work, delaying the next main building even with plenty of hands.
    // Keep existing assignments until their next choice, and aim at half the
    // general crew for the core while both kinds of work are available.
    const core = unbuilt.filter(w => !centreOf(here, w.index)), outer = unbuilt.filter(w => !!centreOf(here, w.index));
    const general = !post && core.length && outer.length ? t.folk.filter(o => o.town === town.key && unitOf(town, o.unit)?.role === 'worker' && !postOf(ctx, here, o.key)).length : 0;
    const coreFirst = !post && (!outer.length || general > 0 && core.reduce((n, w) => n + busy('block', w.key), 0) < Math.ceil(general / 2));
    const list = [...works.filter(w => broken(w) && mine(w)), ...(coreFirst ? [...core, ...outer] : [...outer, ...core])];
    for (const w of list) {
      const want = wanted(m, w);
      if (!want) continue;
      for (const what of RESOURCES) needs[what] += want.cost[what];
      // Enough in stock to be worth the walk, or to finish it; and somebody
      // always fetches more.
      const worth = want.blocks.length > 0;
      if (!worth || shut(w.key)) continue;
      if (w.finished && nearestFoe(t, c, f, SIGHT)) continue;
      const offers=claims.flatMap(o=>{
        const {work,i}=blockIn(o.target);
        if(o.job!=='block'||work!==w.key||!want.blocks.includes(i)||shut(o.target))return [];
        const take=enRoute(m,o);return take?[{take,i}]:[];
      }).sort((a,o)=>(w.finished?want.fabric.blocks[o.i].y-want.fabric.blocks[a.i].y:0)||far(b,want.fabric.blocks[a.i])-far(b,want.fabric.blocks[o.i]));
      // Taking an existing worker's job does not increase this work's crew.
      // During repair, stay with the highest eligible layer first.
      const over=():'found'|'later'|undefined=>{for(const {take,i} of offers.slice(0,3)){
        const {fabric}=want, first=fabric.blocks[i], out=w.index>=OUT, ahead=out?2:first.y>here.site.base?1:0;
        if(w.finished&&want.blocks.some(j=>fabric.blocks[j].y>first.y&&!shut(blockKey(w.key,j))))continue;
        const r=handoff(m,take,first,{ahead,inside:out?undefined:insideTown(here)},n=>{
          const y=high(m,w,n);
          return fabric.within(i,n.x,n.z,y+EYE,workReach-.5)&&!fabric.meets(i,n.x,n.z,y,RADIUS+.2,BODY)&&clearWork(m,w,first,n)&&
            !claims.some(o=>o.worker!==take.claim.worker&&o.job==='block'&&blockIn(o.target).work===w.key&&fabric.blocks[blockIn(o.target).i]&&fabric.meets(blockIn(o.target).i,n.x,n.z,y,RADIUS,BODY));
        },claims);
        if(r!=='none')return r;
      }return undefined;};
      // What is still to be built goes up soonest with everybody at a block of their own: while there is one nobody has spoken
      // for, a nearer worker takes that, and not somebody else's, who would have to begin their way again.
      const taken=w.finished?over():undefined;
      if(taken){if(taken==='later')later();return;}
      if (busy('block', w.key) < (w.finished ? 2 : Math.max(1, crew - 1))) {
      // Of the blocks nobody has spoken for, those farthest from where the others are at work, up to
      // out of their reach: then nobody waits for anybody, and all sides of a building go up at once.
      const {fabric} = want, mates = claims.flatMap(o => {
        const {work, i} = blockIn(o.target), [x, z] = o.place.split(',').map(Number);
        return o.job !== 'block' || work !== w.key ? [] : o.place ? [{x, z, i}] : fabric.blocks[i] ? [{x: fabric.blocks[i].x, z: fabric.blocks[i].z, i}] : [];
      });
      const apart = (i: number) => mates.reduce((d, o) => Math.min(d, Math.hypot(o.x - fabric.blocks[i].x, o.z - fabric.blocks[i].z)), workReach);
      const left = free(w, want.blocks).filter(i => !shut(blockKey(w.key, i)));
      // Every eligible cell already claimed says nothing about reachability.
      if (left.length) {
      const levels = w.finished ? [...new Set(left.map(i=>fabric.blocks[i].y))].sort((a,b)=>b-a) : [undefined];
      for (const level of levels) {
      const layer = level === undefined ? left : left.filter(i=>fabric.blocks[i].y===level);
      const most = layer.reduce((d, i) => Math.max(d, apart(i)), 0);
      const best = layer.filter(i => apart(i) >= most - 1);
      if (!best.length) continue;
      // With no way to those, to any in this layer. Only after that layer
      // really has no route, consider the next; a deferred search isn't proof.
      for (const blocks of best.length < layer.length ? [best, layer] : [layer]) {
      const first = fabric.blocks[blocks[0]];
      const from = (n: Node) => { const y = high(m, w, n); return blocks.find(i => fabric.within(i, n.x, n.z, y + EYE, workReach - 0.5) && !fabric.meets(i, n.x, n.z, y, RADIUS + 0.2, BODY)); };
      const out = w.index >= OUT, ahead = out ? 2 : first.y > here.site.base ? 1 : 0;
      const r = route(m, [{x: first.x, z: first.z, y: first.y}], {ahead, inside: out ? undefined : insideTown(here), done: n => !places.has(placeOf(n)) && from(n) !== undefined &&
        !mates.some(o => fabric.blocks[o.i] && fabric.meets(o.i, n.x, n.z, high(m, w, n), RADIUS, BODY))}, 'block', end => claim(blockKey(w.key, from(end) ?? ''), placeOf(end)), blockKey(w.key, blocks[0]));
      if (r === 'later') { later(); return; }
      if (r === 'found') return;
      }
      if (level !== undefined) miss(layerKey(w,level));
      }
      miss(w.key);
      }
      }
      const last=w.finished?undefined:over();
      if(last){if(last==='later')later();return;}
    }
    if (def.folk && !post && setTo(m, 'wanting', claims, places, home, miss)) return;
    if (carrying && carrying * 2 >= def.load && home()) return;
    // Fetch what is shorter, counting who is at it already.
    const war = chest(ctx, town);
    if (def.folk) {
      for (const p of [owed(ctx, town, 'town'), groundOf(town, here, works) ?? {}, nextSupplies(town, here), makesOf(t, town).wants]) for (const [what, n] of parts(p)) needs[what] += n;
      // What goes into what is made, for as much of that as is wanting: no more than two loads ahead.
      const makers = new Set(works.filter(w => inUse(ctx, w) && def.buildings[w.name]?.makes).map(w => w.name));
      const short = makers.size ? wanting(ctx, town, works, needs, has) : stock();
      for (const name of makers) {
        const {from, to} = def.buildings[name].makes!, times = Math.max(...parts(to).map(([what, n]) => Math.ceil(short[what] / n)));
        for (const [what, n] of parts(from)) needs[what] += n * Math.min(times, Math.ceil(2 * def.load / n));
      }
    }
    const lack = (need: number, have: number, at: number) => (have + at * def.load) / (1 + need);
    const short = (what: Resource, job: string) => lack(needs[what] + war[what], has.town[what] + Math.min(war[what], has.war[what]), busy(job));
    const digs = short('gold', 'mine'), cuts = short('wood', 'tree');
    // Whatever else is wanting, and shorter than either: all else it needs lies in deposits, or there is none to be had.
    const others = (def.deposits ?? []).map(d => d.resource).filter((what, i, all) => what !== 'food' && all.indexOf(what) === i).flatMap(what => {
      const {at, carried} = fetched(what);
      const need = needs[what] + war[what], have = has.town[what] + Math.min(war[what], has.war[what]) + carried;
      return need > have + at * def.load ? [{what, lack: lack(need, have, at)}] : [];
    }).sort((p, q) => p.lack - q.lack);
    for (const {what, lack} of others) {
      if (lack > Math.min(digs, cuts) && !(f.job === 'gate' && own.job === 'deposit')) break;
      if (carrying >= def.load) break;
      if (OTHERS.some(o => o !== what && load[o])) { if (home()) return; continue; }
      if (go(deposits(what).slice(0, 6))) return;
    }
    // Nothing it needs is short: something for its shops then.
    // While they still put by for war, one of them sees to that.
    const shop = def.folk && !post ? shopOf(t, town) : stock();
    const tending = () => craftsOf(t, town).filter(r => r.who && r.who !== f.key && wareOf(ctx, r)).length + OTHERS.reduce((n, what) => n + (shop[what] ? fetched(what).at : 0), 0);
    if (def.folk && !post && (digs >= 1 && cuts >= 1 || has.town.gold >= needs.gold && has.town.wood >= needs.wood && !tending())) {
      if (setTo(m, 'wares', claims, places, home, miss)) return;
      // What those take that there is none of to spare, and that isn't made here.
      if (carrying < def.load) for (const what of OTHERS) if (shop[what]) {
        const {at, carried} = fetched(what);
        if (shop[what] <= carried + (load[what] ?? 0) + at * def.load) continue;
        if (OTHERS.some(o => o !== what && load[o])) { if (home()) return; continue; }
        if (go(deposits(what).slice(0, 6))) return;
      }
      if (OTHERS.some(what => shop[what] && load[what]) && home()) return;
    }
    // If others are still laying an unfinished work and all actual material
    // and equipment demands are covered, stay nearby for the next available
    // cell rather than making a long trip for surplus. Do not wait when all
    // builders found no route or a resource is genuinely short.
    const working = unbuilt.find(w => busy('block', w.key) > 0);
    if (working && !carrying && digs >= 1 && cuts >= 1 && !others.length) { rest(m, working); return; }
    // Through a gate on the way to one of them they go on with that.
    // Who works at an outpost digs only where that is the nearest place to bring it.
    const pit = here.site.mine, about = post && storesOf(ctx, town, here, {gold: 1}).sort((p, q) => Math.hypot(p.x - pit.x, p.z - pit.z) - Math.hypot(q.x - pit.x, q.z - pit.z)).slice(0, 1).some(s => centreOf(here, s.work) === post);
    const dig = post && !about ? false : f.job === 'gate' && ['mine', 'tree'].includes(own.job) ? own.job === 'mine' : digs < cuts || (digs === cuts && !!(share(f.key) & 1));
    for (const job of carrying >= def.load ? [] : dig ? ['mine', 'tree'] : ['tree', 'mine']) {
      if (job === 'mine') {
        const {x, z} = here.site.mine;
        if (!row.ore || shut('mine')) continue;
        const r = route(m, [{x, z, y: 0}], {done: n => far(n, {x, z}) <= 2 && Math.abs(n.y) < 1 && !places.has(placeOf(n))}, 'mine', end => claim('', placeOf(end)), '');
        if (r === 'later') { later(); return; }
        if (r === 'found') return;
        miss('mine');
        continue;
      }
      const offered=claims.flatMap(o=>{
        if(o.job!=='tree'||!offerAt('tree',o.target)||shut(o.target))return [];
        const [x,z]=o.target.split(',').map(Number);
        return here.trees.some(t=>t.x===x&&t.z===z)&&scene.tree(x,z)?[{x,z}]:[];
      }).sort((p,q)=>far(p,c)-far(q,c)).slice(0,3);
      for(const q of offered){const take=offerAt('tree',q.x+','+q.z);if(!take)continue;
        const r=handoff(m,take,{...q,y:0},{},n=>far(n,q)<=1&&gettable(ctx,c,{...b,...n},{on:'tree',x:q.x,z:q.z},scene),claims);
        if(r==='found')return;if(r==='later'){later();return;}
      }
      const freeTrees:{x:number,z:number}[]=[];
      for(const tree of byTrip(here.trees,'wood')){
        if(freeTrees.length>=6)break;
        if(!spoken.has('tree '+tree.x+','+tree.z)&&!shut(tree.x+','+tree.z)&&scene.tree(tree.x,tree.z))freeTrees.push(tree);
      }
      if(!freeTrees.length)continue;
      const beside = (n: Node) => freeTrees.find(q => far(n, q) <= 1);
      const r = route(m, freeTrees.map(q => ({...q, y: 0})), {done: n => !!beside(n) && !places.has(placeOf(n))}, 'tree',
        end => { const q = beside(end)!; return claim(q.x + ',' + q.z, placeOf(end)); }, freeTrees[0].x + ',' + freeTrees[0].z);
      if (r === 'later') { later(); return; }
      if (r === 'found') return;
      miss(freeTrees.map(q => q.x + ',' + q.z));
    }
    if (carrying) { fetchOrCarry(m, places); return; }
    if (missed) giveUp(m); else rest(m);
  }
  /** Whether the town wants more to eat than it has or is being brought: what the next one raised
   * takes and the one after, and another besides while there are more beds than people. A pack may have it
   * lay by more (`meals`), for the day its fields can't be worked, and half that while it is short of hands. */
  function hungry(m: Me, food: number, claims: Claim[]): boolean {
    const {ctx} = m.t, each = defOf(m.town).units.find(u => u.role === 'folk')!.cost.food!, works = worksOf(ctx, m.town);
    const beds = bedsFor(bedsOf(m.t, m.town, m.here, works)), living = m.t.folk.filter(f => f.town === m.town.key && !guestOf(m.town, f.unit)).length;
    const coming = claims.reduce((n, o) => { const w = o.job === 'crop' ? ctx.db.townWork.key.find(o.target) : undefined; const d = o.job === 'deposit' ? m.here.deposits.find(d => d.x + ',' + d.z === o.target) : undefined;
      return n + Math.min(towns!.load, w ? towns!.buildings[w.name].grows?.each ?? 0 : d && towns!.deposits![d.kind].resource === 'food' ? leftAt(ctx, m.town, d) : 0); }, 0)
      + m.t.folk.reduce((n, f) => { const b = f.town === m.town.key && f.key !== m.f.key ? ctx.db.burden.key.find(f.key) : undefined; return n + (b?.resource === 'food' ? b.amount : 0); }, 0);
    return food + coming < each * Math.max(living < beds ? 3 : 2, Math.ceil((towns!.folk!.meals ?? 0) / (claims.length + 1 < towns!.folk!.hands ? 2 : 1)));
  }
  /** Home with a load, each to a place of their own by the stores. Putting it down takes a moment, so
   * whoever has twice found no place left there, or no way to it, shares one the next time. */
  function fetchOrCarry(m: Me, places: Set<string>) {
    const all = storesOf(m.t.ctx, m.town, m.here, loadOf(m.t.ctx, m.t.ctx.db.folk.key.find(m.f.key)!)).sort((a, b) => far(a, m.c) - far(b, m.c)), share = m.f.tries > 1;
    const wide = all.some(s => s.work >= OUT), left = wide || towns!.stores ? all.filter(s => !blocked(m.t, m.f, 'store@' + s.work)) : [], open = left.length ? left : all;
    // To a storehouse first, unless that is too far out of the way.
    const first = open.filter(s => s.first && far(s, m.c) <= far(open[0], m.c) + (towns!.stores?.detour ?? 16)), stores = first.length ? first : open;
    const r = route(m, stores, {...wide ? {ahead: 2} : {}, done: n => stores.some(s => far(n, s) <= (s.cell ? 1 : 2) && handsFrom(m, s, n)) && (share || !places.has(placeOf(n)))},
      'store', end => claim('', placeOf(end)), '');
    // No way to any of them within the longest look: the nearest is the one that is shut in, so on to the next.
    const shut = new Set((first.length ? first : stores.slice(0, 1)).map(s => s.work));
    if (r === 'none' && (first.length || wide) && left.some(s => !shut.has(s.work))) { avoid(m, [...shut].map(w => 'store@' + w), {at: '', tries: m.f.tries + 1}); fetchOrCarry(m, places); return; }
    if (r === 'none') giveUp(m, 'store'); else if (r === 'later') m.save({at: ''});
  }
  /** Inside a town's walls, or where they will be. */
  const within = (here: TownHere, {x, z}: {x: number, z: number}) => {
    const line = walledIn(here);
    if (line) return inSquare(line, {x, z});
    if (here.natural) return roundAll(here, undefined, 4)(Math.floor(x), Math.floor(z));
    const s = here.site;
    return x >= s.x && z >= s.z && x < s.x + s.size && z < s.z + s.size;
  };
  /** The town, with what is outside its gates, and the ground round it, so a way that isn't there is soon given up on. */
  const insideTown = (here: TownHere) => {
    const {x, z, size: n} = here.site, all = plotsOf(here), [minX, minZ] = [Math.min(x, ...all.map(o => o.minX)), Math.min(z, ...all.map(o => o.minZ))];
    const maxX = Math.max(x + n, ...all.map(o => o.maxX + 1)), maxZ = Math.max(z + n, ...all.map(o => o.maxZ + 1));
    return (a: number, b: number) => a >= minX - 40 && b >= minZ - 40 && a < maxX + 40 && b < maxZ + 40;
  };
  /** How a way to one of its works is looked for: not all over the country for one in the town itself. */
  const wayTo = (here: TownHere, work: number): {inside?: (x: number, z: number) => boolean, ahead?: number} => work < OUT ? {inside: insideTown(here)} : {ahead: 2};
  /** There, or by one of its outposts and what stands round it. */
  const atHome = (here: TownHere) => {
    const all = [insideTown(here), ...outpostsOf(here).map(o => roundAll(here, o, ABOUT))];
    return (x: number, z: number) => all.some(is => is(x, z));
  };
  /** In the town itself, or by one of its outposts: not only near it. */
  const homeOf = (here: TownHere) => {
    const {x, z, size: n} = here.site, posts = [undefined, ...outpostsOf(here)].map(o => roundAll(here, o, ABOUT));
    return (b: {x: number, z: number}) => b.x >= x && b.z >= z && b.x < x + n && b.z < z + n || posts.some(is => is(b.x, b.z));
  };
  /** Nothing to do: off everybody's building plot, to the gate. Nobody can lay
   * a block where somebody stands, and those at rest would never leave. */
  function rest(m: Me, by?: Work) {
    const {t, here, c, town} = m, {x, z} = here.plan.muster, post = by ? undefined : postOf(t.ctx, here, m.f.key);
    const at = by ? doorOf(here, by.index) : post ? doorOf(here, hallAt(post.n)) : {x: here.site.x + x, z: here.site.z + z, y: here.site.base};
    // At an outpost that is outside it, off its road and to a side of its door, which is the way in for everybody.
    const aside = post ? besideOf(here, post) : by && ((x: number, z: number) => far({x, z}, at) > 1 && !here.worksAt(x, z).includes(by.index)), clear = (n: {x: number, z: number}) => !aside || aside(n.x, n.z), near = post ? 7 : 5;
    const open = new Set(worksIn(t, town).filter(w => w.missing).map(w => w.index)), plot = (n: {x: number, z: number}) => here.worksAt(n.x, n.z).some(i => open.has(i));
    // Not even partly: whoever was edged aside may lean over the plot from beside it, and is in the way of its wall as much.
    const b = h.characterOf(t.ctx, c.key)!.body!, lean = RADIUS + 1 / 64, own = {x: cellOf(b.x), z: cellOf(b.z), y: standAt(t.ground, cellOf(b.x), cellOf(b.z), b.y)};
    if (far(c, at) <= near + 1 && !plot(own) && clear(own)) {
      if (![[lean, lean], [lean, -lean], [-lean, lean], [-lean, -lean]].some(([dx, dz]) => plot({x: cellOf(b.x + dx), z: cellOf(b.z + dz)}))) { m.save({job: 'rest', at: '', tries: 0, nextAt: t.now + SECOND}); return; }
      if (own.y !== undefined && !b.vy && !stoodOn(t, own.x, own.z, own.y, c.key)) {
        setOut(t.ctx, m.f, [{x: own.x, z: own.z, y: own.y, move: 'walk'}]);
        m.save({job: 'rest', at: '', leg: 0, legAt: t.now});
        return;
      }
    }
    const taken = new Set(t.people.map(o => o.x + ',' + o.z)), places = new Set(m.unit.role === 'worker' ? claimsOf(m).map(o => o.place) : []);
    const r = route(m, [at], {...post ? {ahead: 2} : {}, done: n => far(n, at) <= near && clear(n) && !taken.has(n.x + ',' + n.z) && !places.has(placeOf(n)) && !plot(n)}, 'rest',
      m.unit.role === 'worker' ? end => claim('', placeOf(end)) : '', m.unit.role === 'worker' ? '' : undefined);
    if (r === 'none') giveUp(m); else if (r === 'later') m.save();
  }

  // ---- What they ride ----

  // A unit whose `rides` names a ridable has it made at the building it is trained in: paid once, from what is put by
  // for war, and then in a place of its own there with nobody up, whether anybody is taken on for it or not. Each such
  // building has as many as the job has places. People are only taken on for those that stand there, have one each
  // (Ridable keeper), and get on and off as anybody does (index.ts getOn). One that is killed, broken, lost with its
  // rider or ridden off by a player leaves its place empty, and the next is paid for like the first.
  const rides = (m: Me) => !!saddled(m.unit) || !!m.c.mount;
  type Ridden = NonNullable<ReturnType<Context['db']['ridable']['key']['find']>>;
  /** Those that belong at a town's buildings, wherever they are. */
  const herd = (ctx: Context, town: Town): Ridden[] => Number(ctx.db.ridable.count()) ? [...ctx.db.ridable.iter()].filter(r => !!r.health && r.home.startsWith(town.key + '/')) : [];
  const keptBy = (ctx: Context, key: string): Ridden | undefined => Number(ctx.db.ridable.count()) ? [...ctx.db.ridable.iter()].find(r => !!r.health && r.keeper === npcKey(key)) : undefined;
  /** For how many more of a unit one stands ready, at this building or in the whole town, those on their way to the job
   * and those with one still to find counted in: less than none when it went to somebody else. Infinity for a unit that needs none. */
  function readyFor(ctx: Context, town: Town, unit: TownUnit, work?: string): number {
    const ride = built(unit);
    // Whoever becomes a master has theirs already.
    if (!ride || unit.master) return Infinity;
    const free = herd(ctx, town).filter(r => r.kind === ride.ridable && r.parked && !r.keeper && !r.rider);
    const coming = [...ctx.db.hiring.iter(), ...ctx.db.training.iter()].filter(r => r.town === town.key && r.unit === unit.creature && !('work' in r && keptBy(ctx, r.key)))
      .map(r => 'work' in r ? r.work as string : r.key);
    const without = [...ctx.db.folk.iter()].filter(f => f.town === town.key && (f.unit === unit.creature || unitOf(town, f.unit)?.master === unit.creature) && !keptBy(ctx, f.key)).length;
    return Math.min(free.length - coming.length - without, ...work ? [free.filter(r => r.home === work).length - coming.filter(w => w === work).length] : []);
  }
  /** Where one more stands at a building: in the room for them, on its ground floor, out of the middle of it, off
   * where people work and off the others, also those left there that are nobody's now, against a wall sooner than not, and high enough for it
   * with somebody up. With no such place, in front of its door; with none there either it waits. */
  function stallAt(t: Turn, town: Town, here: TownHere, w: Work, {ridable, room = ''}: BuiltRide): Node | undefined {
    const {ctx, roomId} = t, tall = h.tall(ridable), base = baseOf(here, w.index), all = spotsOf(ctx, w.key).filter(s => Math.abs(s.y - base) < 0.1), named = all.filter(s => s.name.includes(room));
    const posts = laidOut(ctx, w.key).stations, others = [...ctx.db.ridable.iter()].flatMap(r => r.roomId !== roomId || !r.health ? [] : r.home === w.key ? [{x: r.spotX, z: r.spotZ}] : !r.rider && Math.abs(r.y - base) < 1 ? [r] : []), clear = h.clear(ctx, roomId, t.scene), ground = {...t.ground, level: true}, door = doorOf(here, w.index);
    const free = (n: Node) => others.every(o => Math.hypot(o.x - n.x, o.z - n.z) >= 1.5) && clear(n) && fitsAt(t.scene.columns, n.x, n.z, n.y, tall);
    const walls = (n: Node) => [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([x, z]) => standAt(ground, n.x + x, n.z + z, n.y) === undefined).length;
    for (const from of named.length ? [named, all] : [all]) {
      const cells = from.flatMap(s => flood(ground, s, {budget: 200, inside: (x, z) => far({x, z}, s) <= 3 && here.worksAt(x, z).includes(w.index)}))
        .filter(n => Math.abs(n.y - base) < 0.1 && far(n, door) > 2 && ![...all, ...posts].some(s => s.x === n.x && s.z === n.z) && free(n));
      const best = cells.sort((a, b) => walls(b) - walls(a) || a.x - b.x || a.z - b.z)[0];
      if (best) return best;
    }
    return flood(ground, door, {budget: 400, inside: (x, z) => far({x, z}, door) <= 8}).filter(n => far(n, door) > 1 && !here.worksAt(n.x, n.z).length && free(n)).sort((a, b) => far(a, door) - far(b, door))[0];
  }
  const ridden = (town: Town, u: TownUnit) => town.key + '/ridden/' + u.creature;
  /** A town saved when these were part of whoever rode them, or before there were any: once for each unit, everybody
   * who has the job gets the one they had, under them, and whoever has paid for the job the one that came with it, in
   * its place. More than there are places for, if that is what there was. What is made from then on is paid for. */
  function converted(t: Turn, town: Town, here: TownHere, works: Work[]) {
    const {ctx, roomId, now} = t;
    for (const u of defOf(town).units) {
      const ride = built(u), key = ridden(town, u);
      if (!ride || u.master || ctx.db.training.key.find(key)) continue;
      const homes = works.filter(w => w.name === u.at && w.finished), at = new Map(homes.map(w => [w.key, 0]));
      const give = (who: string, up: boolean, own?: string) => {
        const home = homes.find(w => w.key === own) ?? homes.sort((a, b) => at.get(a.key)! - at.get(b.key)! || a.index - b.index)[0];
        const b = up ? h.characterOf(ctx, npcKey(who))?.body : undefined, stall = home && (stallAt(t, town, here, home, ride) ?? doorOf(here, home.index)) || b;
        if (!stall) return;
        if (home) at.set(home.key, at.get(home.key)! + 1);
        h.putUp(ctx, key + '/' + (who || own), roomId, ride.ridable, {x: stall.x, z: stall.z, y: stall.y}, {faction: town.name, home: home?.key ?? '', keeper: who && npcKey(who)}, up);
      };
      for (const f of t.folk) if (f.town === town.key && f.unit === u.creature && !keptBy(ctx, f.key)) {
        give(f.key, true);
        // What they shot with is on what they drive now: in hand they have what comes with the job.
        const slot = 'kit0.mainHand', arms = u.gear?.flatMap(g => g[slot] ?? []) ?? [];
        if (arms.length && h.breaks(ctx, {...h.characterOf(ctx, npcKey(f.key))!, mount: undefined})) h.rearm(ctx, f.key, roomId, arms[0]);
      }
      for (const r of [...ctx.db.hiring.iter()]) if (r.town === town.key && r.unit === u.creature && r.until) give(r.key, false, r.work);
      for (const r of [...ctx.db.training.iter()]) if (r.town === town.key && r.unit === u.creature) give('', false, r.key);
      ctx.db.training.insert({key, roomId, town: town.key, unit: RIDDEN + u.creature, until: now});
      t.people.splice(0, t.people.length, ...h.charactersIn(ctx, roomId));
    }
  }
  /** What is being made for them. One that is done stands in its place; the next is begun and paid for as soon as there
   * is a place without one, and what is put by for war, but for what is spoken for, covers it. */
  function stables(t: Turn, was: Town, here: TownHere, works: Work[], canLearn: (u: TownUnit, w: Work) => boolean): Town {
    const {ctx, now, roomId} = t, units = defOf(was).units;
    let town = was;
    // One begun at a building the town no longer has.
    for (const row of [...ctx.db.training.iter()]) if (row.town === town.key && row.unit.startsWith(RIDE) && row.key.endsWith(RIDE) && !works.some(w => w.key + RIDE === row.key)) {
      const back = repaid(ctx, town, row.key);
      if (back) { town = back; ctx.db.training.key.delete(row.key); }
    }
    for (const w of works) {
      const u = units.find(o => o.at === w.name && !o.master && built(o)), ride = u && built(u), key = w.key + RIDE, row = ctx.db.training.key.find(key);
      if (!u || !ride || bought(ctx, w.key)) {
        const back = row && repaid(ctx, town, key, w);
        if (back) { town = back; ctx.db.training.key.delete(key); }
        continue;
      }
      if (row) {
        // Paid for already: in ruins, or with nowhere to stand yet, it waits.
        if (!canLearn(u, w)) { if (now < row.until) ctx.db.training.key.update({...row, until: row.until + SECOND}); continue; }
        if (now < row.until) continue;
        const at = stallAt(t, town, here, w, ride);
        if (!at) continue;
        h.putUp(ctx, w.key + '/ride/' + now, roomId, ride.ridable, at, {faction: town.name, home: w.key, keeper: ''});
        t.scene.crowd.put({key: 'ridable:' + w.key + '/ride/' + now, x: at.x, z: at.z});
        ctx.db.training.key.delete(key); ctx.db.paidFor.key.delete(key);
        continue;
      }
      if (!canLearn(u, w) || herd(ctx, town).filter(r => r.home === w.key).length >= u.places!) continue;
      const from = fundOf(ctx, town, u);
      if (!covers(less(ownedBy(ctx, town)[from], owed(ctx, town, from)), ride.cost)) continue;
      town = spend(ctx, town, ride.cost, from, w)!;
      paidOut(ctx, town, key, w.key, ride.cost, from);
      ctx.db.training.insert({key, roomId, town: town.key, unit: RIDE + ride.ridable, until: now + micros(ride.seconds)});
    }
    return town;
  }
  /** On foot, with one of their own to ride: over to it and up, out on a raid, or when it stands somewhere else than in
   * its place, or a foe comes. A foe who would be on them before they are up they fight on foot. Whoever has none takes
   * one that stands free, at home. */
  function mountUp(m: Me, foe?: Target): boolean {
    const {t, f, town, here} = m, {ctx, now} = t, ride = built(m.unit), c = h.characterOf(ctx, m.c.key)!, b = c.body!;
    if (!ride || c.mount) return false;
    // On the way to it already, or to the gate it is beyond.
    const way = claimOf(f);
    let own = keptBy(ctx, f.key);
    if (!own && within(here, b)) {
      const free = herd(ctx, town).filter(r => r.kind === ride.ridable && r.parked && !r.keeper && !r.rider && !blocked(t, f, r.key)).sort((p, q) => Math.hypot(p.x - b.x, p.z - b.z) - Math.hypot(q.x - b.x, q.z - b.z) || (p.key < q.key ? -1 : 1))[0];
      if (free) ctx.db.ridable.key.update(own = {...free, keeper: c.key, revision: free.revision + 1});
    }
    const off = own ? Math.hypot(own.x - b.x, own.z - b.z) : Infinity;
    if (!own || blocked(t, f, own.key, own) || !(f.raid || !own.parked || foe) || foe && Math.hypot(foe.x - b.x, foe.z - b.z) <= off + 2) {
      if (way.job === 'mount') { release(ctx, f); m.again(); }
      return false;
    }
    const {solid, columns, slopes} = t.scene, over = (w: Walker) => straight(w, own!, solid, columns, slopes);
    const near = (n: Node) => Math.hypot(n.x - own!.x, n.z - own!.z) <= MOUNT_REACH - 0.3 && Math.abs(n.y - own!.y) <= 0.9 && over({...n, vy: 0, crouch: false, grip: 0});
    if (Math.hypot(b.x - own.x, b.z - own.z) <= MOUNT_REACH && Math.abs(b.y - own.y) <= 0.9 && !b.vy && !b.grip && over(b)) {
      if (now < c.readyAt) { m.save({legAt: now}); return true; }
      h.perform(ctx, c, {act: 'mount', ridable: own.key}, t.scene);
      if (h.characterOf(ctx, c.key)!.mount) { release(ctx, f); m.again(); m.save({legAt: now, foe: ''}); return true; }
    }
    if (way.job === 'mount' && way.target.startsWith(own.key + ' ') && going(m) && far(own, {x: +way.target.split(' ')[1], z: +way.target.split(' ')[2]}) <= 1) { walkOn(m); return true; }
    const at = {x: cellOf(own.x), z: cellOf(own.z), y: own.y}, taken = new Set(t.people.filter(o => o.key !== c.key).map(o => cellOf(o.x) + ',' + cellOf(o.z)));
    const r = route(m, [at], {close: 1, budget: 12000, greed: 2, done: n => near(n) && !taken.has(n.x + ',' + n.z)}, 'mount', [own.key, at.x, at.z].join(' '));
    if (r === 'none') {
      // It stays theirs for as long as they live: on foot meanwhile, and another look for a way
      // once it is somewhere else, something was built or knocked down, or a while is over.
      avoid(m, own.key, {job: '', at: ''}, own);
      return false;
    }
    if (r === 'later') m.save();
    return true;
  }
  /** At home with nothing to do: what they ride goes back in its place, and they get off and go to their own place, or stay by the door.
   * False for whoever has none, and with no way in. */
  function park(m: Me): boolean {
    const {t, c, f, town} = m, {ctx, now} = t, own = built(m.unit) && keptBy(ctx, f.key), home = own && worksIn(t, town).find(w => w.key === own.home);
    if (!own || !home) return false;
    const b = h.characterOf(ctx, c.key)!.body!;
    if (!c.mount) { if (!toStation(m)) rest(m, home); return true; }
    // A walk may end a hair short of the middle of its last cell; getting off this near puts it back (index.ts PARKED).
    if (Math.hypot(b.x - own.spotX, b.z - own.spotZ) <= 1.3) {
      if (now >= c.readyAt) h.perform(ctx, h.characterOf(ctx, c.key)!, {act: 'dismount'}, t.scene);
      m.save({job: '', at: '', tries: 0, legAt: now, nextAt: now + SECOND});
      return true;
    }
    if (blocked(t, f, own.home)) return false;
    const at = {x: own.spotX, z: own.spotZ, y: baseOf(m.here, home.index)};
    const r = route(m, [at], {budget: 12000, greed: 2, done: n => Math.hypot(n.x - at.x, n.z - at.z) <= 1 && Math.abs(n.y - at.y) < 1}, 'park', own.home);
    if (r === 'none') { avoid(m, own.home, {job: '', at: ''}); return false; }
    if (r === 'later') m.save();
    return true;
  }

  // ---- The town's trade (keepers.ts) ----

  /** Where whoever has their job at one of its works is to be found: their own place in it, or its door; the hall's, without one. */
  function deskOf(m: Me): Node & {work: number, out: boolean} {
    const {ctx} = m.t, own = ctx.db.station.key.find(m.f.key), place = placeAt(ctx, own), w = own && ctx.db.townWork.key.find(own.work);
    const work = w?.index ?? hallWork(m.here);
    return {...place ?? doorOf(m.here, work), work, out: !place};
  }
  /** Where they put so much down: the stores of the building they have their job at, whatever loads others may bring there, if it has room, or
   * else the nearest stores that do (storesOf); but for those they found no way to. undefined: no way to any. */
  function roomFor(m: Me, load: Price): Store | undefined {
    const {ctx} = m.t, {work} = deskOf(m), w = ctx.db.townWork.key.find(workKey(m.town.key, work)), open = (s: Store) => !blocked(m.t, m.f, 'store@' + s.work);
    const own = !w || takesIn(ctx, m.town, w, load) ? storesAt(ctx, m.town, m.here, work, w?.name ?? towns!.hall).filter(open) : [];
    const all = own.length ? own : storesOf(ctx, m.town, m.here, load).filter(open);
    return all.length ? all.reduce((best, s) => far(s, m.c) < far(best, m.c) ? s : best) : undefined;
  }
  /** Where what the town's smiths make waits for whoever it was made for. */
  const anvilsOf = (m: Me): Node[] => worksIn(m.t, m.town).filter(w => towns!.buildings[w.name]?.forges && inUse(m.t.ctx, w)).map(w => roomOf(m.t.ctx, m.town, m.here, w.index, 'forge'));
  const {mind} = keepers<Me>({
    roleOf: (m, f) => unitOf(m.town, f.unit)?.role, deskOf, roomFor, noWay: (m, work) => avoid(m, 'store@' + work, {job: '', at: ''}), anvilsOf, inside: m => atHome(m.here), toStation, wander, rest,
    looks: ({t: {now}, f}) => f.job === STROLL || f.job === LINGER && now >= BigInt(f.at) || !((now / SECOND + BigInt(share(f.key))) % LOOK),
    shuns: (m, f, id) => blocked(m.t, f, LOOT + id), gaveUp: (m, id) => avoid(m, LOOT + id, {job: '', at: ''}),
    after: f => { const {job, target} = claimOf(f); return job === 'loot' && target ? BigInt(target) : undefined; },
    fetch: (m, to, done) => route(m, [{x: cellOf(to.x), z: cellOf(to.z), y: m.c.body!.y}], {close: 1, budget: 8000, inside: insideTown(m.here),
      // A little nearer than arm's length: they stop within a tenth of the middle of a cell.
      done: n => Math.hypot(n.x - to.x, n.z - to.z) <= reachCells - 0.15 && done(n)}, 'loot', String(to.id)),
    bring: (m, to) => route(m, [to], {close: 1, budget: 12000, greed: 2, ...wayTo(m.here, to.work), done: n => far(n, to) <= 1 && handsFrom(m, to, n)}, 'store', ''),
    hands: (m, to, at) => handsTo(m.here, m.t.scene, to, at),
    goods: (ctx, roomId) => h.goods(ctx, roomId).filter(l => !l.raw || dealsIn(l.raw)), rawOf: h.rawOf,
    store: (ctx, key, work, takes) => {
      const town = ctx.db.town.key.find(key), at = workKey(key, work), w = ctx.db.townWork.key.find(at);
      return !!town && (!w || takesIn(ctx, town, w, takes)) && deal(ctx, key, {takes, at});
    },
    reaches: h.reaches, perform: h.perform, characterOf: h.characterOf,
  });

  /** With gear of their own that they don't wear, and nothing else to do: over to the nearest fence of the town, and sold there for what
   * anybody gets for it (index.ts trade), a piece at a time. Thought of now and then, each at their own second. False with nobody who has a use for any. */
  function sell(m: Me): boolean {
    const {t, c, f, town, here} = m, {ctx, now, scene} = t, on = f.job === SELL;
    if (f.raid || c.mount || callsOf(t, town, here).has(f.key) || !on && (!IDLE.has(f.job) || (now / SECOND + BigInt(share(f.key))) % LOOK)) return false;
    const me = h.characterOf(ctx, c.key)!, b = me.body!, home = atHome(here), off = (o: {x: number, z: number}) => Math.hypot(o.x - b.x, o.z - b.z);
    let fences: {key: string, at: Body}[] = [];
    const bid = h.bid(ctx, me, () => {
      fences = t.folk.filter(o => o.town === f.town && o.key !== f.key).flatMap(o => {
        const who = ctx.db.folk.key.find(o.key), role = who && unitOf(town, who.unit)?.role, to = role && trades(role) === 'fence' ? h.characterOf(ctx, npcKey(o.key)) : undefined;
        return to?.health && to.body && home(to.body.x, to.body.z) && !['flee', SHELTER].includes(claimOf(who!).job) && !blocked(t, f, to.key, to.body) ? [{key: o.key, at: to.body}] : [];
      }).sort((p, q) => off(p.at) - off(q.at));
      return fences.length ? counter(ctx, fences[0].key)?.stand : undefined;
    });
    if (!bid) { if (on) m.save({job: '', at: ''}); return false; }
    const [{key, at}] = fences, goal = {x: cellOf(at.x), z: cellOf(at.z), y: scene.columns(cellOf(at.x), cellOf(at.z)) ? at.y : 0}, claimed = [goal.x, goal.z, npcKey(key)].join();
    if (off(at) <= DEAL.open && !b.vy && !b.grip) {
      h.perform(ctx, me, {act: 'trade', trader: key, what: bid.what, side: 'sell', n: 1, gold: bid.gold}, scene);
      const d = off(at) || 1;
      if (ctx.db.item.id.find(bid.id)?.owner !== c.key) { m.save({job: SELL, at: claimed, tries: 0, fx: (at.x - b.x) / d, fz: (at.z - b.z) / d, legAt: now, nextAt: now + SECOND}); return true; }
    }
    const r = route(m, [goal], {close: 1, budget: 12000, greed: 2, ...insideTown(here)(at.x, at.z) ? {inside: insideTown(here)} : {ahead: 2}}, SELL, claimed);
    if (r === 'none') avoid(m, npcKey(key), {job: '', at: ''}, at); else if (r === 'later') m.save();
    return r !== 'none';
  }

  // ---- What they keep at home ----

  /** Whether somebody stands in a building of a town: on a floor that one can walk to from its rooms or the places in them without leaving it. So
   * not in the air there, nor up on its roof. One with nothing known in it, as laid out before there was any of that, goes by its door. In ruins,
   * maybe without those floors, on whatever is left of it no higher than they were (as storesAt has it). */
  function standsIn(ctx: Context, c: Actor, work: string, {columns, solid, slopes}: Scene): boolean {
    const w = towns ? ctx.db.townWork.key.find(work) : undefined, b = c.body;
    if (!w || !b || b.vy || b.grip || w.roomId !== c.roomId) return false;
    const here = townsIn(ctx, w.roomId, h.seedOf(ctx, w.roomId)).find(o => w.roomId + '/' + o.name === w.town), x = cellOf(b.x), z = cellOf(b.z);
    if (!here?.worksAt(x, z).includes(w.index)) return false;
    const {rooms, stations} = laidOut(ctx, work), known: Node[] = [...rooms, ...stations], door = known.length ? undefined : doorOf(here, w.index), from = door ? [door] : known;
    const ground: Ground = {columns, solid, slopes}, seen: Node[] = [], near = (n: Node, o: Node) => n.x === o.x && n.z === o.z && Math.abs(n.y - o.y) < 1;
    if (!upright(w) && !isHall(w)) return standAt(ground, x, z, b.y) !== undefined && from.some(n => b.y - n.y < 1);
    const inside = (k: number, j: number) => here.worksAt(k, j).includes(w.index) || !!door && far({x: k, z: j}, door) <= 3;
    for (const at of from) if (!seen.some(n => near(n, at))) {
      const got = flood(ground, at, {inside, hands: false});
      if (got.some(n => near(n, {x, z, y: b.y}))) return true;
      seen.push(...got);
    }
    return false;
  }
  // ---- Homes to buy ----

  /** What the blocks of a building cost, in hundredths of gold, by the town's looks and its blueprint: the same for as long as those are. */
  const blocksWorth = new Map<string, number | undefined>();
  function builtFor(town: Town, blocks: string): number | undefined {
    const key = town.index + ' ' + blocks;
    if (!blocksWorth.has(key)) {
      const price = stock();
      for (const {id} of unpackBlocks(blocks)) for (const [what, n] of parts(blockOf(towns!, town.index, id))) price[what] += n;
      if (blocksWorth.size >= 256) blocksWorth.clear();
      blocksWorth.set(key, worthOf(price));
    }
    return blocksWorth.get(key);
  }
  /** What a home is sold for: the game's part (`sales`) of what its ground came to, as it was paid, and what its blocks cost, in whole gold and never
   * for nothing. One that was there on the first day or is from before that was written down goes by what such ground costs now. undefined: it can't be. */
  function askedFor(ctx: Context, town: Town, here: TownHere, w: Work): number | undefined {
    const plan = ctx.db.townPlan.key.find(w.key), structure = fittingStructure(ctx, here, w), s = structure && towns!.structures[structure];
    const ground = ctx.db.homeGround.key.find(w.key)?.worth ?? (s ? worthOf(plus({}, towns!.land?.plot ?? {}, s.width * s.depth)) : undefined);
    const blocks = plan ? builtFor(town, plan.blocks) : undefined;
    if (ground === undefined || blocks === undefined) return undefined;
    const gold = Math.max(1, Math.ceil((ground + blocks) * towns!.sales!.homes / 10000));
    return noPrice({gold}) ? undefined : gold;
  }
  /** The homes a town has no need of, and what it asks for each. One it sells stands whole and is nobody's: not bought, nobody has a bed or grows up in
   * it, nobody is on the way to a job there, and neither what somebody keeps nor anything of the town's is in it or meant for it. Without it the town still
   * has, in what stands whole, a bed for everybody who lives there or is on the way and one more for each place at a job that nobody has yet and nobody
   * without a job can take (jobs.ts bedsNeeded). Nobody is ever put out for it. */
  function onSale(ctx: Context, town: Town): Map<string, number> {
    const out = new Map<string, number>();
    if (!towns?.sales || !Number(ctx.db.townWork.count())) return out;
    const works = worksOf(ctx, town), idle = works.filter(w => isHome(towns!, w.name) && w.finished && !w.missing && !w.hurt
      && vacant(residence(ctx, w.key)) && !spokenFor(ctx, w));
    const here = idle.length ? townsIn(ctx, town.roomId, h.seedOf(ctx, town.roomId)).find(o => town.roomId + '/' + o.name === town.key) : undefined;
    if (!here) return out;
    const beds = new Map(works.filter(w => w.finished && !w.missing && !bought(ctx, w.key)).map(w => [w.key, bedsMade(ctx, here, w)]));
    const mine = [...ctx.db.folk.iter()].filter(f => f.town === town.key && !guestOf(town, f.unit)), coming = [...ctx.db.training.iter()].filter(r => r.town === town.key && isRaised(r));
    const spoken = [...ctx.db.hiring.iter()].filter(r => r.town === town.key), {jobs, offer, reach} = workFor(ctx, town, works, n => metBy(here, works, n));
    const needs = bedsNeeded(jobs, offer, reach, everybody(spoken, outFor(ctx, town, here, works, spoken), mine, coming)), all = [...beds.values()].reduce((n, made) => n + made, 0);
    for (const w of idle) {
      const made = beds.get(w.key)!;
      if (!made || all - made < needs) continue;
      const gold = askedFor(ctx, town, here, w);
      if (gold !== undefined) out.set(w.key, gold);
    }
    return out;
  }
  /** Whether a building is spoken for by more than its beds, whatever it was before a new build made it a home. Somebody grows up in it, or something is made
   * there or was begun and paid for, whether or not anybody is at it; somebody is on the way to a job there; goods of the town's are in it; or any piece at all is: what somebody keeps, the town's gear, a set put by
   * for whoever is on the way, or a piece that waits there for another building or is on its way here from one. */
  const spokenFor = (ctx: Context, w: Work): boolean => [w.key, w.key + FORGE, w.key + MAKE, w.key + RIDE].some(key => !!ctx.db.training.key.find(key))
    || [...ctx.db.craft.iter()].some(r => r.work === w.key)
    || [...ctx.db.hiring.iter()].some(r => r.work === w.key) || [...ctx.db.workStock.iter()].some(r => r.work === w.key && (r.amount || r.war))
    || [...ctx.db.item.iter()].some(i => i.slot === w.key || i.owner === boundAt(w.key));
  /** The home a character stands in, if its town would sell it to them: whose it is and for how much. Never to a foe. The same for everybody. */
  function homeOffer(ctx: Context, c: Actor, work: string, scene: Scene): {town: string, gold: number} | undefined {
    const w = towns?.sales ? ctx.db.townWork.key.find(work) : undefined, town = w && w.roomId === c.roomId ? ctx.db.town.key.find(w.town) : undefined;
    if (!town) return undefined;
    const gold = onSale(ctx, town).get(work);
    if (gold === undefined || relation(c, {key: '', faction: town.name}, h.feudIn(ctx, town.roomId)) === 'foe' || !standsIn(ctx, c, work, scene)) return undefined;
    return {town: town.key, gold};
  }
  /** It is theirs from now on, and the town has their gold. Whoever buys it pays in the same reducer. Both, or neither. */
  function sellHome(ctx: Context, c: Actor, work: string, scene: Scene): boolean {
    const sale = homeOffer(ctx, c, work, scene);
    if (!sale || !deal(ctx, sale.town, {takes: {gold: sale.gold}})) return false;
    ctx.db.homeOwner.insert({key: work, roomId: c.roomId, town: sale.town, owner: c.key});
    return true;
  }
  /** The homes of a room that somebody could buy or has bought, with where their doors are. gold: what is asked; 0 for one of their own.
   * What others have bought is not said. */
  function homesFor(ctx: Context, roomId: string, who: string): {key: string, town: string, name: string, x: number, z: number, beds: number, gold: number, mine: boolean}[] {
    if (!towns) return [];
    const own = [...ctx.db.homeOwner.iter()].filter(r => r.roomId === roomId && r.owner === who).map(r => ({key: r.key, town: r.town, gold: 0, mine: true}));
    const sales = towns.sales ? [...ctx.db.town.iter()].filter(t => t.roomId === roomId).flatMap(t => [...onSale(ctx, t)].map(([key, gold]) => ({key, town: t.key, gold, mine: false}))) : [];
    if (!own.length && !sales.length) return [];
    const all = new Map(townsIn(ctx, roomId, h.seedOf(ctx, roomId)).map(o => [roomId + '/' + o.name, o]));
    return [...own, ...sales].flatMap(r => {
      const here = all.get(r.town), w = ctx.db.townWork.key.find(r.key);
      if (!here || !w) return [];
      const {x, z} = doorOf(here, w.index);
      return [{...r, name: w.name, x, z, beds: bedsMade(ctx, here, w)}];
    });
  }

  /** Whether a character may use what is in that home now: standing in it, and theirs to use (residence.ts). */
  const uses = (ctx: Context, c: Actor, work: string, scene: Scene): boolean => mayUse(residence(ctx, work), c.key) && standsIn(ctx, c, work, scene);
  /** With nothing else to do, home to their own bed with gear of their own that is of no use to them (h.spare), to put it away there. With a bed
   * somewhere else than before they get what they left there first, as much as they would carry, and bring it here. Whoever has no bed to
   * walk up to keeps it all on them. False with nothing to bring or get, or no way there for now. */
  function keepAtHome(m: Me): boolean {
    const {t, c, f, town, here} = m, {ctx, now} = t, on = f.job === KEEP;
    if (!bedded || f.raid || c.mount || callsOf(t, town, here).has(f.key) || !on && (!IDLE.has(f.job) || (now / SECOND + BigInt(share(f.key))) % LOOK)) return false;
    const me = h.characterOf(ctx, c.key)!, b = me.body!, own = ctx.db.home.key.find(f.key), w = own && ctx.db.townWork.key.find(own.work), row = own && {work: own.work, kind: BED, n: own.n};
    const bed = w && (upright(w) || isHall(w)) && usable(t, f, row!) ? bedsides(ctx, w)[own!.n] : undefined, there = bed ? piecesOf(ctx, homeFor(c.key)) : [];
    const {over, room, holds} = bed ? h.spare(ctx, me) : {over: [], room: 0, holds: 0}, puts = over.slice(0, Math.max(0, holds - there.filter(i => i.slot === own!.work).length));
    const old = !puts.length && room ? there.find(i => i.slot !== own!.work && !blocked(t, f, KEEP + ' ' + i.slot)) : undefined, from = old && ctx.db.townWork.key.find(old.slot);
    if (!bed || !puts.length && !from) { if (on) m.save({job: '', at: ''}); return false; }
    const to = from ?? w!, goal = from ? doorOf(here, from.index) : bed, name = from ? KEEP + ' ' + from.key : stationKey(row!), claimed = [goal.x, goal.z, name].join();
    const inside = (n: {x: number, z: number}) => here.worksAt(n.x, n.z).includes(to.index), at = {x: cellOf(b.x), z: cellOf(b.z)};
    if (!b.vy && !b.grip && (from ? inside(at) : at.x === bed.x && at.z === bed.z && Math.abs(b.y - bed.y) < 1)) {
      const what = from ? there.filter(i => i.slot === from.key).slice(0, room).map(i => i.id) : puts, was = ctx.db.item.id.find(what[0])!.owner;
      for (const item of what) h.perform(ctx, me, from ? {act: 'fetch', item} : {act: 'keep', item, work: to.key}, t.scene);
      if (ctx.db.item.id.find(what[0])!.owner === was) { avoid(m, name, {job: '', at: ''}); return false; } // not theirs to use any more, say
      m.save({job: '', at: '', tries: 0, nextAt: now + SECOND});
      return true;
    }
    const r = route(m, [goal], {...from && {done: inside}, budget: 12000, greed: 2, ...wayTo(here, to.index)}, KEEP, claimed);
    if (r === 'none') avoid(m, name, {job: '', at: ''}); else if (r === 'later') m.save();
    return r !== 'none';
  }

  // ---- Soldiers ----

  /** Better gear on the ground nearby, or by the town's own anvil while they are
   * at home: over to it, and take it, leaving what it takes the place of. Looked for now and then, each at their own second. */
  function gather(m: Me): boolean {
    const {t, c, unit, town} = m, {ctx, scene} = t, second = t.now / SECOND;
    if ((m.f.job !== 'loot' && (second + BigInt(share(m.f.key))) % LOOK)) return false;
    const theirs = new Set(t.folk.filter(o => o.town === m.f.town && o.key !== m.f.key).map(o => ctx.db.folk.key.find(o.key))
      .flatMap(o => o?.job === 'loot' ? [BigInt(o.at)] : []));
    const me = h.characterOf(ctx, c.key)!, b = me.body!, here = {x: b.x, z: b.z, y: b.y};
    const anvils = m.f.raid || blocked(t, m.f, 'anvil') ? [] : worksIn(t, town).filter(w => towns!.buildings[w.name]?.forges && inUse(ctx, w))
      .map(w => ({...roomOf(ctx, town, m.here, w.index, 'forge'), within: 1.5}));
    if (!unit.scavenge && !anvils.length) return false;
    const prizes = h.prizes(ctx, me, [{...here, within: unit.scavenge ?? 0}, ...anvils], scene, theirs).filter(p => !blocked(t, m.f, LOOT + p.it.id));
    for (const p of prizes) if (h.reaches(scene, me, here, p.it)) {
      h.perform(ctx, me, {act: 'take', item: p.it.id, to: p.to}, scene);
      m.save({job: '', at: '', legAt: t.now});
      return true;
    }
    if (prizes.length && m.f.job !== 'loot') {
      const made = prizes.some(p => anvils.some(a => far(p.it, a) <= a.within));
      // A little nearer than arm's length: they stop within a tenth of the middle of a cell.
      const graspable = (n: Node) => prizes.find(p => Math.hypot(n.x - p.it.x, n.z - p.it.z) <= reachCells - 0.15 && h.reaches(scene, me, n, p.it));
      const r = route(m, prizes.map(({it}) => ({x: cellOf(it.x), z: cellOf(it.z), y: b.y})),
        {close: 1, budget: made ? 8000 : 2500, inside: insideTown(m.here), done: n => !!graspable(n)}, 'loot', end => String(graspable(end)?.it.id ?? 0n));
      if (r === 'found') return true;
      if (r === 'none') avoid(m, made ? 'anvil' : prizes.slice(0, KEPT / 2).map(p => LOOT + p.it.id));
    }
    if (m.f.job === 'loot') m.save({job: '', at: ''});
    return false;
  }

  /** On watch: at the place on the lookout nearest whoever is coming, or else the
   * first that nobody else has. */
  function keepWatch(m: Me, {work, posts, open: there, shun}: Watch) {
    const {t, c, f} = m, {ctx} = t, b = h.characterOf(ctx, c.key)!.body!;
    const off = (p: {x: number, z: number}, q: {x: number, z: number}) => Math.hypot(p.x - q.x, p.z - q.z);
    const foe = foesOf(t, c).filter(o => off(o, b) <= WATCH && !blocked(t, f, o.key, o) && h.canSee(t.scene.world, c, o)).sort((p, q) => off(p, b) - off(q, b))[0];
    if (!foe && gather(m)) return;
    const taken = new Set(t.folk.filter(o => o.town === f.town && o.key !== f.key).map(o => ctx.db.folk.key.find(o.key)).flatMap(o => o && asWas(o).job === 'watch' ? [asWas(o).at] : []));
    const at = posts.findIndex(p => p.x === cellOf(b.x) && p.z === cellOf(b.z) && Math.abs(p.y - b.y) <= 0.6);
    const open = there.filter(i => !taken.has(work + '#' + i) && !blocked(t, f, work + '#' + i) && !stoodOn(t, posts[i].x, posts[i].z, posts[i].y, c.key));
    let to = open.includes(at) ? at : open[0];
    if (to === undefined) { rest(m); return; }
    if (foe) {
      const best = open.reduce((a, i) => off(posts[i], foe) < off(posts[a], foe) ? i : a);
      if (at !== to || off(posts[best], foe) < off(posts[to], foe) - 3) to = best;
    }
    if (to === at) { m.save({job: 'watch', at: work + '#' + at, nextAt: t.now + (foe ? TURN * 3n : SECOND)}); return; }
    const r = route(m, [posts[to]], {budget: 12000, greed: 2, ...wayTo(m.here, m.t.ctx.db.townWork.key.find(work)!.index)}, 'watch', work + '#' + to);
    // No way to this place: another of them next, and with none to that either none of them.
    if (r === 'none') giveUp(m, left(t, f.shun).some(o => blockIn(o.goal).work === work && o.goal !== work) ? shun : work + '#' + to); else if (r === 'later') m.save();
  }

  // ---- Healers ----

  /** Somebody of their own is hurt: mend them from here if what they hold gets
   * there, or go nearer. Whoever is nearest, those another healer is on their
   * way to last. False with nobody to see to. */
  function tend(m: Me): boolean {
    const {t, c, unit} = m, {ctx, now, scene} = t, {f} = m, b = c.body!, reach = h.mends(ctx, c);
    let list = t.hurt.get(c.faction);
    if (!list) t.hurt.set(c.faction, list = t.people.filter(o => o.faction === c.faction && h.ails(ctx, o)));
    if (!list.length || !reach) return false;
    const near = insideTown(m.here), off = (o: {x: number, z: number}) => Math.hypot(o.x - b.x, o.z - b.z);
    const seen = new Set(t.folk.filter(o => o.town === f.town && o.key !== f.key).map(o => ctx.db.folk.key.find(o.key))
      .flatMap(o => o?.job === 'mend' ? [o.at.split(',').slice(2).join()] : []));
    const all = list.filter(o => o.key !== c.key && !blocked(t, f, o.key, o.body ?? o) && (f.raid ? off(o) <= TENDS : near(o.x, o.z)))
      .map(o => ({...h.targetOf(scene.world, o), taken: +seen.has(o.key)})).sort((p, q) => p.taken - q.taken || off(p) - off(q));
    if (!all.length) return false;
    const steady = !b.vy && !b.grip;
    for (const o of steady ? all.filter(o => off(o) <= reach).slice(0, 6) : []) {
      const d = off(o) || 1, facing = {x: (o.x - b.x) / d, z: (o.z - b.z) / d}, mend = h.attackOn(ctx, c, o, facing, scene.world);
      if (!mend) continue;
      m.save({fx: facing.x, fz: facing.z, legAt: now});
      if (now >= c.readyAt + micros(unit.rest ?? 0)) h.perform(ctx, c, mend, scene);
      return true;
    }
    // Along the way they are on while it still ends by that one.
    const [x, z, ...rest] = f.job === 'mend' ? f.at.split(',') : [], to = all.find(o => o.key === rest.join()) ?? all[0];
    const goal = {x: cellOf(to.x), z: cellOf(to.z)};
    if (to.key !== rest.join() || far(goal, {x: +x, z: +z}) > 2 || !going(m)) {
      const r = route(m, [{...goal, y: scene.columns(goal.x, goal.z) ? to.y : 0}], {close: 1, budget: 6000, greed: 2}, 'mend', [goal.x, goal.z, to.key].join());
      // No way there: on with the next one, and no longer a wait for it.
      if (r === 'none') { giveUp(m, to.key, to); m.save({tries: 0, nextAt: now + SECOND}); } else if (r === 'later') m.save();
      if (r !== 'found') return true;
    }
    walkOn(m);
    return true;
  }
  /** Everybody well: with the others on the march, or in the ward of the
   * building they learnt it in. */
  function attend(m: Me) {
    if (gather(m)) return;
    const {t, c, town, here, unit} = m, {ctx} = t, b = h.characterOf(ctx, c.key)!.body!;
    const taken = new Set(t.people.filter(o => o.key !== c.key).map(o => o.x + ',' + o.z));
    const go = (at: Node, within: number, search: Search, job: string, whom = '') => {
      if (far({x: cellOf(b.x), z: cellOf(b.z)}, at) <= within && Math.abs(b.y - at.y) < 1) { m.save({job, at: '', nextAt: t.now + SECOND}); return; }
      if (!whom && blocked(t, m.f, job)) { hold(m); return; }
      const r = route(m, [at], {...search, done: n => far(n, at) <= within && Math.abs(n.y - at.y) < 1 && !taken.has(n.x + ',' + n.z)}, job, whom && [at.x, at.z, whom].join());
      if (r === 'none') giveUp(m, whom || job, whom ? at : undefined); else if (r === 'later') m.save();
    };
    if (m.f.raid) {
      const off = (o: Actor) => Math.hypot(o.body!.x - b.x, o.body!.z - b.z);
      const all = t.folk.flatMap(o => {
        const f = o.town === m.f.town && ctx.db.folk.key.find(o.key), a = f && f.raid && goesOut(town, f.unit) && h.characterOf(ctx, npcKey(f.key));
        return a && a.health && a.body ? [a] : [];
      }).sort((p, q) => off(p) - off(q)), with_ = all.find(o => !blocked(t, m.f, o.key, o.body!));
      if (!with_) { if (all.length) hold(m); else rest(m); return; }
      const x = cellOf(with_.body!.x), z = cellOf(with_.body!.z);
      go({x, z, y: t.scene.columns(x, z) ? with_.body!.y : 0}, 4, {budget: 24000, greed: 2}, 'follow', with_.key);
      return;
    }
    if (toStation(m)) return;
    const w = worksIn(t, town).find(w => w.name === unit.at && inUse(ctx, w) && !w.missing);
    if (!w) { rest(m); return; }
    go(waitsIn(t, town, unit) ?? roomOf(ctx, town, here, w.index, 'ward'), 2, wayTo(here, w.index), 'ward');
  }

  type Warded = {f: Folk, c: Actor & {body: Body}};
  /** Whom an escort looks after now: somebody else with a job at the same building, whom there is a way to. In its town
   * it is given one (wardOf); out of there it keeps to that one, and with them gone has nobody until it is back. */
  function wardFor({t, f, c, here}: Pick<Me, 't' | 'f' | 'c' | 'here'>): Warded | undefined {
    const {ctx} = t, own = ctx.db.station.key.find(f.key), town = ctx.db.town.key.find(f.town);
    if (!own || !town) return undefined;
    const at = new Map<string, Warded>(), fellows: string[] = [], wards: Ward[] = [], taken = new Set<string>(), home = homeOf(here);
    for (const r of ctx.db.station.iter()) if (r.work === own.work) {
      const o = ctx.db.folk.key.find(r.key), unit = o && unitOf(town, o.unit), who = o && h.characterOf(ctx, npcKey(o.key));
      // Whoever learns one job while they still do another has no more than a place there yet.
      if (!who?.health || !who.body || !unit || o.unit !== r.unit) continue;
      if (escorts(unit.role)) { if (home(who.body)) fellows.push(o.key); else taken.add(ctx.db.minding.key.find(o.key)?.who ?? ''); }
      else { wards.push({key: who.key, marches: marches(unit.role), out: o.raid}); at.set(who.key, {f: o, c: who as Warded['c']}); }
    }
    const lost = (key: string) => blocked(t, f, key, at.get(key)!.c), had = ctx.db.minding.key.find(f.key);
    if (!home(c.body!)) {
      if (had && !at.has(had.who)) ctx.db.minding.key.delete(f.key);
      return had && at.has(had.who) && !lost(had.who) ? at.get(had.who) : undefined;
    }
    const who = wardOf(f.key, fellows, wards, lost, key => taken.has(key));
    if (who !== had?.who) { if (had) ctx.db.minding.key.delete(f.key); if (who) ctx.db.minding.insert({key: f.key, roomId: f.roomId, who}); }
    return who ? at.get(who) : undefined;
  }
  /** With whoever they look after: near them and out of their way. While those are at home in the building itself they
   * wait at their own place there. With nobody left to look after they go home, and are there for the next one.
   * True once they have a way there, to be gone at once: theirs doesn't wait. */
  function escort(m: Me, ward: Warded | undefined): boolean {
    const {t, f, c, here} = m, {ctx} = t;
    if (!ward) { if (!gather(m) && !wait(m)) rest(m); return false; }
    const b = h.characterOf(ctx, c.key)!.body!, on = ward.c.body, home = ctx.db.townWork.key.find(ctx.db.station.key.find(f.key)!.work);
    if (!f.raid && gather(m)) return false;
    if (!f.raid && home && here.worksAt(cellOf(on.x), cellOf(on.z)).includes(home.index)) { if (!wait(m)) rest(m, home); return false; }
    const x = cellOf(on.x), z = cellOf(on.z), facing = {x: ward.f.fx, z: ward.f.fz};
    const taken = new Set(t.people.filter(o => o.key !== c.key).map(o => cellOf(o.x) + ',' + cellOf(o.z)));
    const there = (n: {x: number, z: number, y: number}) => beside(n, on, facing) && Math.abs(n.y - on.y) <= 2 && !taken.has(cellOf(n.x) + ',' + cellOf(n.z));
    // By whole cells, as the way there ends on one: near enough there is near enough here.
    if (there({x: cellOf(b.x), z: cellOf(b.z), y: b.y})) { m.save({job: 'follow', at: [x, z, ward.c.key].join(), tries: 0, nextAt: t.now + SECOND}); return false; }
    const r = route(m, [{x, z, y: t.scene.columns(x, z) ? on.y : 0}], {budget: f.raid ? 24000 : 8000, greed: 2, done: there}, 'follow', [x, z, ward.c.key].join());
    // No way to them: whoever else there is at the building, before anything else.
    if (r === 'none') giveUp(m, ward.c.key, on); else if (r === 'later') m.save();
    return r === 'found';
  }

  /** Up or down to the room they wait in, by the building's own stairs, and there. False for
   * who has none, or while it is in ruins, being mended, or has no way in or no room left. */
  function wait(m: Me): boolean {
    if (toStation(m)) return true;
    const {t, c, town, here, f} = m, at = blocked(t, f, 'room') || postOf(t.ctx, here, f.key) ? undefined : waitsIn(t, town, m.unit);
    if (!at) return false;
    const b = h.characterOf(t.ctx, c.key)!.body!, there = (n: {x: number, z: number, y: number}) => far(n, at) <= 2 && Math.abs(n.y - at.y) < 1;
    // A place of their own there: nobody's in it or on the way to it.
    const taken = new Set([...t.people.filter(o => o.key !== c.key).map(o => cellOf(o.x) + ',' + cellOf(o.z)),
      ...t.folk.filter(o => o.town === f.town && o.key !== f.key).map(o => t.ctx.db.folk.key.find(o.key)).flatMap(o => o && asWas(o).job === 'wait' ? [asWas(o).at] : [])]);
    const x = cellOf(b.x), z = cellOf(b.z), spot = x + ',' + z, own = f.job === 'wait' && f.at === spot && far(b, {x, z}) <= 0.3;
    if (there({x, z, y: b.y}) && (own || !taken.has(spot))) { m.save({job: 'wait', at: spot, tries: 0, nextAt: t.now + SECOND}); return true; }
    const r = route(m, [at], {budget: 12000, greed: 2, inside: insideTown(here), done: n => there(n) && !taken.has(n.x + ',' + n.z)}, 'wait', end => end.x + ',' + end.z);
    if (r === 'none') giveUp(m, 'room'); else if (r === 'later') m.save();
    return true;
  }

  /** With something that breaks walls: to within range of the nearest of the
   * rival's buildings still in use, and at it from there, the near side first.
   * What of theirs is in the way, as a town's wall may be, is broken as well;
   * with anything else in the way they go nearer. */
  function bombard(m: Me, rival: TownHere, theirs: Town) {
    const {t, c, town} = m, {ctx, now, scene} = t, {f} = m, reach = h.breaks(ctx, c), b = h.characterOf(ctx, c.key)!.body!;
    const all = marks(ctx, town, theirs), standing = all.filter(w => !blocked(t, f, w.key));
    const [was, step] = f.job === 'siege' ? f.at.split('#') : ['', '0'];
    let closer = Number(step);
    const target = standing.find(w => w.key === was);
    if (target && upright(target) === standing.some(upright)) {
      if (now < c.readyAt + micros(m.unit.rest ?? 0)) { m.save({legAt: now}); return; }
      const fabric = fabricOf(ctx, target.key)!, off = (i: number) => Math.hypot(fabric.blocks[i].x - b.x, fabric.blocks[i].z - b.z);
      const left = fabric.targets(i => off(i) <= reach,off);
      const aimed = highestLob(fabric,left,i=>{
        const {x,z}=fabric.blocks[i], span=spanOf(fabric.blocks[i]);
        const shot=h.lobAt(ctx,h.characterOf(ctx,c.key)!,{x,z,y:(span.lo+span.hi)/2},scene.world);
        const lands=shot?.lands, hit=lands && scene.over!.blockAt(lands.x,lands.y,lands.z);
        if(!shot || !hit?.work.startsWith(theirs.key+'/'))return;
        const struck=fabricOf(ctx,hit.work)?.blocks[hit.block];
        return struck && {shot:{shot,i},height:struck.y};
      });
      if(aimed){
        const {shot,i}=aimed,{x,z}=fabric.blocks[i],d=off(i)||1;
        h.perform(ctx,h.characterOf(ctx,c.key)!,shot.intent,scene);
        m.save({fx:(x-b.x)/d,fz:(z-b.z)/d,legAt:now});
        return;
      }
      closer++;
    }
    const go = target && closer < 4 ? target : [...standing.some(upright) ? standing.filter(upright) : standing]
      .map(w => ({w, at: doorOf(rival, w.index)})).sort((p, q) => far(p.at, b) - far(q.at, b) || p.w.index - q.w.index)[0]?.w;
    if (!go) { if (all.length) hold(m); else rest(m); return; }
    if (go !== target) closer = 0; else if (closer > 3) { giveUp(m, go.key); return; }
    const door = doorOf(rival, go.index), within = reach * (0.8 - closer * 0.2);
    const r = route(m, [door], {done: n => Math.hypot(n.x - door.x, n.z - door.z) <= within, budget: 24000, greed: 2}, 'siege', go.key + '#' + closer);
    if (r === 'none') giveUp(m, go.key); else if (r === 'later') m.save();
  }

  // ---- Those who hold the town ----

  /** What there is to see to in a town, and who of those who hold it goes. */
  function callsOf(t: Turn, town: Town, here: TownHere): Map<string, Call> {
    const known = t.calls.get(town.key);
    if (known) return known;
    const {ctx, now, scene} = t, out: Map<string, Call> = new Map();
    const own = t.folk.filter(o => o.town === town.key).flatMap(o => {
      const f = ctx.db.folk.key.find(o.key), unit = f && unitOf(town, f.unit), c = f && !f.raid && h.characterOf(ctx, npcKey(f.key));
      return unit && c && c.health && c.body ? [{f: f!, unit, c: c as Actor & {body: Body}, post: postOf(ctx, here, o.key)}] : [];
    });
    // The town itself, and each of its outposts by those who have their jobs there.
    for (const post of [undefined, ...outpostsOf(here)]) {
    const near = post ? roundAll(here, post, ABOUT) : insideTown(here), holders: {f: Folk, h: Omit<Holder, 'shun'>}[] = [], hurt: Call[] = [], foes = new Map<string, Call>();
    for (const {f, unit, c, post: at} of own) if (at === post) {
      const {x, z, y} = c.body;
      if (holds(unit.role)) { const {job, target} = claimOf(f); holders.push({f, h: {key: f.key, x, z, rounds: patrols(unit.role), on: job === 'call' ? target.split('|')[0] : job === 'foe' ? f.foe : ''}}); }
      const foe = nearestFoe(t, c, {...f, shun: ''}, SIGHT, 7, false, o => near(o.x, o.z));
      if (foe) foes.set(foe.key, {key: foe.key, foe: true, x: cellOf(foe.x), z: cellOf(foe.z), y: scene.columns(cellOf(foe.x), cellOf(foe.z)) ? foe.y : 0});
      else if (!fights(unit.role) && near(x, z) && h.ails(ctx, c)) hurt.push({key: c.key, foe: false, x: cellOf(x), z: cellOf(z), y});
    }
    const struck = worksIn(t, town).filter(w => centreOf(here, w.index) === post && w.finished && (w.missing || w.hurt) && now - w.stamp < FRESH * SECOND).flatMap((w): Call[] => {
      const fabric = fabricOf(ctx, w.key), i = fabric?.todo(1,undefined,'repair')[0];
      return i === undefined ? [] : [{key: w.key, foe: false, x: fabric!.blocks[i].x, z: fabric!.blocks[i].z, y: baseOf(here, w.index)}];
    });
    const calls = [...foes.values(), ...hurt, ...struck];
    for (const [key, call] of answer(holders.map(({f, h}) => ({...h, shun: f.shun ? calls.filter(c => blocked(t, f, c.key, c)).map(c => c.key) : []})), calls)) out.set(key, call);
    }
    t.calls.set(town.key, out);
    return out;
  }
  /** What one of those who hold the town holds: the town, or the outpost they have their job at. */
  const heldBy = (t: Turn, here: TownHere, f: Folk) => { const post = postOf(t.ctx, here, f.key); return post ? roundAll(here, post, ABOUT) : insideTown(here); };
  /** Whom one of those who hold the town fights. Whoever they can hit from where they stand, at arm's length
   * wherever that is and otherwise in or near the town; and they go after nobody but the one they are called to. */
  function theirFoe(m: Me): Target | undefined {
    const {t, c, f, town, here} = m, b = c.body!, home = heldBy(t, here, f), call = callsOf(t, town, here).get(f.key);
    return inShot(t, c, f, b.vy || b.grip ? ARM : SIGHT, o => Math.hypot(o.x - b.x, o.z - b.z) <= ARM || home(o.x, o.z), true)
      ?? (call?.foe ? nearestFoe(t, c, f, SIGHT, 7, false, o => o.key === call.key && home(o.x, o.z)) : undefined);
  }
  /** Off to where they heard something, no further than what they hold, and a look round there. False when there is nothing to look for. */
  function listens(m: Me): boolean {
    const {t, c, f} = m, {ctx, now} = t, at = h.heard(ctx, c.key), inside = heldBy(t, m.here, f), b = h.characterOf(ctx, c.key)!.body!;
    if (!at) return false;
    const near = far(at, b) <= 2;
    if (near || !inside(at.x, at.z)) { h.heeded(ctx, c.key); if (near) m.save({job: 'look', tries: 0, nextAt: now + SECOND * 3n}); return near; }
    const to = {...at, y: b.y}, r = route(m, [to], {done: n => far(n, at) <= 2, budget: 12000, greed: 2, inside}, 'look', end => claim(placeOf(to), placeOf(end)), placeOf(to));
    if (r === 'none') { h.heeded(ctx, c.key); return false; }
    if (r === 'later') m.save();
    return true;
  }
  /** Nobody to fight in sight: where they are called, or round the town, or ready at home. */
  function defend(m: Me) {
    const {t, c, town, here, unit} = m, {ctx, now} = t;
    const {f} = m, call = callsOf(t, town, here).get(f.key);
    if (smithed(unit.role) && !call && gather(m)) return;
    const b = h.characterOf(ctx, c.key)!.body!, inside = heldBy(t, here, f), post = postOf(ctx, here, f.key);
    const open = new Set(worksIn(t, town).filter(w => w.missing).map(w => w.index)), plot = (n: {x: number, z: number}) => here.worksAt(n.x, n.z).some(i => open.has(i));
    const others = t.folk.filter(o => o.town === f.town && o.key !== f.key).flatMap(o => ctx.db.folk.key.find(o.key) ?? []).map(claimOf).filter(o => ['call', 'round', 'look'].includes(o.job));
    const taken = new Set([...t.people.filter(o => o.key !== c.key).map(o => cellOf(o.x) + ',' + cellOf(o.z)), ...others.map(o => o.place)]);
    const clear = (n: Node) => !taken.has(n.x + ',' + n.z) && !plot(n), spotAt = (n: {x: number, z: number}) => n.x + ',' + n.z;
    if (call) {
      // Beside them, in reach of them, or off the plot of what is to be mended.
      const within = call.foe ? 1 : ctx.db.townWork.key.find(call.key) ? 9 : 3, at = [call.key, call.x, call.z].join('|');
      const person = !call.foe && within === 3, to = {x: call.x, z: call.z, y: call.y};
      // With somebody, and not on the other side of a wall from them.
      const beside = person ? flood(t.ground, to, {inside: (x, z) => far({x, z}, call) <= within}) : [], sides = new Set(beside.map(spotAt));
      const there = (n: Node) => far(n, call) <= within && (Math.abs(n.y - call.y) < 2 || !!post && within === 9 && Math.abs(n.y) < 2) && clear(n) && (!beside.length || sides.has(spotAt(n)));
      const d = Math.hypot(call.x - b.x, call.z - b.z) || 1;
      if (there({x: cellOf(b.x), z: cellOf(b.z), y: b.y})) {
        m.save({job: 'call', at: claim(at, spotAt({x: cellOf(b.x), z: cellOf(b.z)})), tries: 0, fx: (call.x - b.x) / d, fz: (call.z - b.z) / d, legAt: now, nextAt: now + TURN * 5n});
        return;
      }
      const r = route(m, [to], {done: there, budget: 12000, greed: 2, inside}, 'call', end => claim(at, spotAt(end)), at);
      if (r === 'none') avoid(m, call.key, {job: '', at: '', legAt: now, nextAt: now + SECOND}, call); else if (r === 'later') m.save(); else walkOn(m);
      return;
    }
    if (listens(m) || toShelf(m)) return;
    if (!patrols(unit.role)) { if (!wait(m)) rest(m); return; }
    // Round by the doors of what stands and the gates, a moment at each. No two set out for the same one.
    if (f.job === 'round') { m.save({job: 'look', tries: 0, nextAt: now + SECOND * 3n}); return; }
    const {x, z, size: n, base} = here.site, works = worksIn(t, town), walled = works.some(w => w.name === 'ring' && upright(w));
    // Round an outpost it is its door and the ground off each corner.
    const stops = post ? circuit([...plotsOf(here, post).filter(o => works.some(w => w.index === hallAt(o.n) && upright(w))).map(o => doorOf(here, hallAt(o.n))), ...[post.minX - 3, post.maxX + 3].flatMap(x => [post.minZ - 3, post.maxZ + 3].map(z => ({x, z, y: 0})))], post).filter(p => !blocked(t, f, STOP + spotAt(p))) : circuit([...works.filter(w => !isStreet(w.name) && w.name !== 'ring' && !centreOf(here, w.index) && upright(w)).map(w => doorOf(here, w.index)),
      ...walled ? here.plan.gates.map(g => ({x: x + g.in.x, z: z + g.in.z, y: here.natural ? here.raised?.(x + g.in.x, z + g.in.z) ?? 0 : base})) : [], {x: x + here.plan.muster.x, z: z + here.plan.muster.z, y: base}], {x: x + n / 2, z: z + n / 2}).filter(p => !blocked(t, f, STOP + spotAt(p)));
    const off = new Set(others.map(o => o.target)), to = onward(stops, b, f.tries, p => off.has(spotAt(p)));
    if (!to) { rest(m); return; }
    const r = route(m, [to], {done: n => far(n, to) <= 2 && Math.abs(n.y - to.y) < 1 && clear(n), budget: 12000, greed: 2, inside}, 'round', end => claim(spotAt(to), spotAt(end)), spotAt(to));
    if (r === 'none') giveUp(m, STOP + spotAt(to)); else if (r === 'later') m.save();
  }

  /** What of the others' a raid goes for: their town's buildings, or one of their outposts, all of them the same
   * and another the next time. */
  function marks(ctx: Context, town: Town, theirs: Town): Work[] {
    const all = worksOf(ctx, theirs).filter(w => !isStreet(w.name) && w.name !== 'ring' && w.missing < w.total);
    const at = (w: Work) => { const n = outpostAt(w.index); if (n === undefined || n < LOT) return n; const post = ctx.db.lot.key.find(w.key)?.post; return post === HALL ? undefined : post; };
    const parts = [...new Set(all.map(at))], part = parts[Math.max(0, ctx.db.town.key.find(town.key)!.raids - 1) % parts.length];
    return all.filter(w => at(w) === part);
  }

  function patrol(m: Me) {
    if (holds(m.unit.role)) { defend(m); return; }
    const watch = watchOf(m.t, m.town, m.here).get(m.f.key);
    if (watch) { keepWatch(m, watch); return; }
    if (!m.c.mount && !h.breaks(m.t.ctx, m.c) && !guestOf(m.town, m.f.unit) && gather(m)) return;
    const {t, c, town} = m, {ctx, now, scene} = t, {f} = m;
    if (!f.raid) { if (!listens(m) && !park(m) && !wait(m)) rest(m); return; }
    const rival = rivalOf(t, town), theirs = rival && ctx.db.town.key.find(t.roomId + '/' + rival.name);
    if (!rival || !theirs) { rest(m); return; }
    if (h.breaks(ctx, c)) { bombard(m, rival, theirs); return; }
    // At a wall of theirs: knock it about.
    const b = h.characterOf(ctx, c.key)!.body!, x = cellOf(b.x), z = cellOf(b.z);
    const wall = (n: Node) => {
      const feet = scene.world.feet({...n,vy:0,crouch:b.crouch}), heights=strokes(feet,heightOf(b)), reach=h.strikeReach(ctx,c);
      let best:{dx:number,dz:number,y:number}|undefined;
      for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){
        const hit=highestWall(n,{x:dx,z:dz},heights,reach,(x,y,z)=>scene.over!.blockAt(x,y,z),
          (x,y,z)=>scene.world.solid(x,y,z),hit=>hit.work.startsWith(theirs.key+'/'));
        if(hit && (!best || hit.y>best.y))best={dx,dz,y:hit.y};
      }
      return best;
    };
    if (f.job === 'raze') {
      const at = wall({x: b.x, z: b.z, y: b.y});
      if (at) {
        if (now >= c.readyAt + micros(m.unit.rest ?? 0))
          h.perform(ctx, h.characterOf(ctx, c.key)!, {act: 'swing', ax: at.dx * INPUT_SCALE, az: at.dz * INPUT_SCALE, press: true}, scene);
        m.save({fx: at.dx, fz: at.dz, legAt: now});
        return;
      }
    }
    const works = marks(ctx, town, theirs);
    if (!works.length) { rest(m); return; }
    const open = works.filter(w => !blocked(t, f, w.key));
    if (!open.length) { hold(m); return; }
    const w = open[(share(f.key) + f.tries) % open.length], door = doorOf(rival, w.index);
    const r = route(m, [door], {done: n => far(n, door) <= 12 && !!wall(n), budget: 24000, greed: 2}, 'raze', w.key);
    if (r === 'none') giveUp(m, w.key); else if (r === 'later') m.save();
  }

  return {deal, counter, spare, surplus, floors, fitting, holders, turn, clear, work, near, fell, struck, smash, breach, standings, stores, wholeOf, minds, arrival, byGates, residence, standsIn, uses, homeOffer, sellHome, homesFor};
}
