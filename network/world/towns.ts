// Autonomous towns: factions that found a town, gather gold and wood, lay
// roads, raise generated buildings block by block, train people and march on
// their rivals, with nobody giving orders. This file holds what needs no
// tables: the data a game's world pack describes its towns with, where a
// seed puts them, and the town plan, which decides every plot, road and wall
// before the first block is placed.
//
//   sites   Each town stands at a seeded distance from the origin, the towns
//           well apart round it, on ground levelled for it, with its own
//           forest and gold mine in walking distance.
//   plan    A grid of tiles, the structures' own (mason.ts). The ring of
//           walls and gates goes round the edge. The hall stands near the
//           middle; each building after it takes a plot whose front door opens
//           on a road tile that a road can reach from the hall, and the piece
//           of road it still lacks comes before it in the list of works.
//   works   That list, in order: roads, buildings, walls. A town opens one
//           after another. Every block of each is known, and none is there
//           until somebody has placed it (index.ts).
//
// Pure and deterministic: same data and seed, same towns.
import {seekingBlueprint, checkMason, checkStructure, furnished, spanAt, type Blueprint, type MasonSet, type Spot, type StructurePlan} from './mason';
import {maxScavenge} from './camps';
import {skillsOf, type Skills} from './skills';
import {escorts, inArms, isRole, mounted, noJob, offeredAt, trades, type FolkDef, type JobRole} from './jobs';
import {noRecipe, type Recipe, type Ware} from './goods';
import {MOST, SHELF, TARGET, roomHeld} from './making';
import {noSteps, type Step} from './steps';
import {RESOURCES, isResource, noPrice, parts, plus, stock, total, type Price, type Resource, type Stock} from './ledger';
import {maxHits} from './masonry';
import {badReputation, type ReputationDef} from './repute';
import {maxStrength, Support, type Piece} from './support';
import {type GroundRules} from './grades';
import {KINDS, noStreets, type StreetRules} from './streets';
import {noGrowth, noOutposts, type GrowthRules, type OutpostRules} from './outposts';
import {mix} from './terrain';
import {WADE} from './land';
import {alike, type Cube, type ShapeOf} from './tower';
import {BODY} from './walk';
import {finish, type Seeking} from './seeking';

export type Cell = {x: number, z: number};
export type {Price} from './ledger';
/** What one block of an object costs to place, and to mend, and how many
 * blows it takes. strength: how far from what holds it up it can be (support.ts),
 * 0 for only what stands straight or slanting on the ground through others; once
 * one block says so all of them must, and buildings fall when what holds them up
 * goes. In a game where none does, everything stays where it is, as before.
 * bears: false for furniture and the like, which holds up nothing of a building. */
export interface BlockDef extends Price {hits?: number; strength?: number; bears?: boolean}
/** A piece of gear a smith makes: an item of the game's, and what it takes. */
export interface Forging {item: string; cost: Price; seconds: number}
/** What a building turns into something else: a batch is paid for from the
 * town's stores as it goes in, and is brought back to them once it is done. */
export interface Making {from: Price; to: Price; seconds: number}
/** Something else to gather besides gold and wood, round every town: its people walk
 * there, break it off a stroke at a time and carry it home. With `again` it has
 * grown back so many seconds after the last of it was taken (a bush); without, what it holds is all there ever is. */
export interface Deposit {
  object: number;        // a flat solid object of one cell
  resource: Resource;    // stone, ore, gems, food or fiber
  count: number;         // how many by each town, up to 15; fewer where the ground is too steep
  each: number;          // what one of them holds
  again?: number;
}
export interface TownBuilding {
  structure: string;     // the generated structure it is
  label?: string;        // what players read
  food?: number;         // how many people it feeds, in a town without townsfolk (TownsDef folk)
  homes?: number;        // in one with them: how many people have a bed here, where its rooms have no places at any (`bed`), and those count; on land left as it is, once any building has them, only for what was laid out before (townsfolk.ts bedsMade). It raises townsfolk while there are more beds than people
  /** What is picked here for food: so much of it, and seconds until it has grown again once the last is gone. It
   * is picked in the ground-floor room with this in its name, or else just inside the door. */
  grows?: {each: number, again: number, room?: string};
  needs?: string[];      // buildings that must stand before it is begun
  takes?: Resource[];    // loads that may be brought here as well as to the hall; it stands by the gate they come in at
  holds?: number;        // with `stores` (TownsDef): how many goods there is room for here, of all kinds together, 0 for none. Default: what `stores` says. Not in a home (isHome)
  storehouse?: boolean;  // with `stores` as well: loads are brought here before any other building, also when it is somewhat further off
  makes?: Making;        // in a town with them: what is smelted here, a batch at a time while the town wants for it
  forges?: Forging[];    // gear made here for soldiers who have worse, whichever most of them would take, the first of those that tie
  /** With them too: what workers make here, each at a place for it (goods.ts). Pieces of gear go to the town's stores, for whoever
   * takes a job and for its shops. It makes only what it is short of, and one it can't pay for holds up no other. */
  recipes?: Recipe[];
  /** With them as well: what its shop deals in besides, one piece of something at a time that nobody of theirs wears, each kept up to a
   * `target` of its own. However many kinds there are, a town makes no more of them a day than its shelf has room for, one at a time, once
   * it has nothing better to do and only out of what it has no other use for. What they take that it has none of its workers get, last of all (making.ts). */
  wares?: Ware[];
  shelf?: number;        // how many pieces of all its wares may lie there (default making.ts SHELF)
  /** In a town with townsfolk: units trained at some other building whose job is to be had here as well, and how many may
   * hold it from each such building. They cost and learn the same. */
  jobs?: Record<string, number>;
  watch?: number;        // how many of the town's archers look out from its room with 'lookout' in the name, upstairs; it stands by the front gate
}
/** One that a building makes for those trained in it to ride or drive: a creature or an artifact of its own (ridables.ts), with its own
 * price, health and place there. Nobody comes with one: they are taken on for those that stand ready. */
export interface BuiltRide {
  ridable: string;       // its kind, in the world pack's ridables
  cost: Price;           // paid once, from what is put by for war, as work on it begins
  seconds: number;       // to make one
  room?: string;         // it stands in the ground-floor room with this in its name (default: any)
}
export interface TownUnit {
  creature: string;      // the game's name for it; clients draw npc:CREATURE
  label?: string;
  role: JobRole;         // what it does (jobs.ts): 'worker', 'soldier' or 'healer', who holds what mends (arrow.ts) and does nothing else with it; 'guard' or 'militia', who stay and hold the town (guards.ts); 'rider' or 'pilot', a soldier on a mount or a machine that is made for them (`rides`); with folk also 'folk', 'escort', who goes with somebody else of the same building (escorts.ts), and 'shopkeeper', 'fence' and 'custodian', who mind its trade, need no equipment and run from a foe (trade.ts, errands.ts)
  at: string;            // the building it is trained in; with folk, the one that offers the job
  needs?: string[];      // other buildings it takes
  cost: Price;
  seconds: number;       // to train one
  equipment: string;     // what it holds, as the game's rules name it
  gear?: Record<string, string>[]; // or real items by slot, one of these sets (camps.ts WaveUnit)
  // With folk, how somebody comes to it (steps.ts Step): whom it is taken from, what they are fitted out with from what the town
  // has made, what they may start without, and how long its building takes nobody else after. A unit with a kit is never
  // given `gear` when it learns the job: that is for those who come with the town.
  from?: Step['from'];
  kit?: Step['kit'];
  least?: Step['least'];
  cooldown?: Step['cooldown'];
  master?: Step['master'];
  health?: number;
  pace?: number;         // share of a player's walking speed
  /** What it sits on. One its building makes, which has `places` for as many as may have this job: one stall each.
   * Or, as packs had it before there were such, part of the unit itself: how many times as fast that goes (1..2, in
   * quarters), and how tall the two are together, in cells. */
  rides?: BuiltRide | {pace: number, tall: number};
  rest?: number;         // seconds between attacks, past the weapon's own
  scavenge?: number;     // how far off, in cells, it notices better gear on the ground (default 0: never)
  skills?: Partial<Skills>; // how well it sprints, wallruns, feathers and kicks (skills.ts, default 0 each)
  wallrun?: number;      // skills.wallrun, as packs had it before there were others
  hands?: boolean;       // whether it finds ways along ledges and under beams too, by its hands (handholds.ts). Default: whoever wallruns or feathers does; nobody who rides
  waits?: string;        // while at home with nothing to do: in the room of the building it was trained in with this in its name, on any floor (healers: 'ward', on the ground)
  /** With folk: the kinds of place they learn the job at, and work or wait at if they keep one, first choice first (mason.ts
   * Anchor). Each has one to themselves. Where a building has none left of any, they learn it by its door. */
  station?: string[];
  share?: number;        // how many of these for each of the others in its role, wherever they are trained (default 1)
  places?: number;       // with folk, or a ride its building makes: how many may have this job for each such building in use (default: as many as its share comes to)
  /** Which of the town's called ones they call up when a foe is near, and how many of theirs there may be at once, the fallen counted until their time is up.
   * With `fallen` one comes only where somebody fell near them, within so many seconds, and each who fell is good for one. Healers need that; soldiers may have it. */
  calls?: {creature: string, most: number, fallen?: number};
}
/** What nobody trains: it comes when somebody calls it, fights like a soldier,
 * eats nothing, never leaves anything behind and is gone when its time is up. */
export interface CalledUnit extends Pick<TownUnit, 'creature' | 'label' | 'equipment' | 'health' | 'pace' | 'rest' | 'skills' | 'wallrun' | 'hands'> {
  stays: number;         // seconds
}
/** What a town learns for good, once and paid for, at a building of its own:
 * everybody it is for is better for it from then on, those there already too. */
export interface Study {
  name: string;
  label?: string;
  at: string;            // the building it is learnt at, one at a time
  needs?: string[];      // other buildings it takes
  after?: string;        // a study before it on the list that comes first
  cost: Price;
  seconds: number;
  units: string[];       // who it is for: units of the town's, or ones they call
  health?: number;       // so much more of it
  pace?: number;         // added to theirs, which stays 1 at most
  rest?: number;         // seconds less between attacks
}
export interface TownDef {
  name: string;          // its faction
  label?: string;
  enemies?: string[];    // default: every other town
  paint?: Record<string, number>; // object id to the object it uses instead: its own look
  units: TownUnit[];
  called?: CalledUnit[];
  studies?: Study[];     // in the order it goes about them
}
export interface TownsDef {
  tilesets: Record<string, MasonSet>;
  structures: Record<string, StructurePlan>;
  blocks: Record<string, BlockDef>;    // by object id
  /** Damage divisor for structure above a block (support.ts). Lower is stronger. Off unless given. */
  overburden?: number;
  size: number;          // tiles along each side of a town
  distance: {min: number, max: number}; // from the origin to a town's middle, in cells
  /** One of the first two that would lie under water too deep to stand in goes to dry land instead. Without
   * this it lies there, as it always did, and nobody can live in it; a room saved so founds it anew once a game says this.
   * How many towns the game has the day it first says so, and never changed again: those others stay where they
   * are, and so does this one when more are added. */
  ashore?: number;
  road: number;          // the floor object roads are laid with
  hall: string;          // the building everything starts from; gold and wood are brought here
  buildings: Record<string, TownBuilding>;
  order: string[];       // buildings in the order they go up; 'ring' is the next piece of the wall
  former?: string[][];   // orders the game had before, oldest first; add the last one here when it changes, and never take one out
  /** Frozen placement/furnishing contracts for towns from the levelled-town era.
   * Keys are current structure names, values are retained aliases in structures.
   * These are layouts only, not separate voxel model assets. Never repurpose them. */
  legacyStructures?: Record<string,string>;
  /** Smaller modern alternatives for newly reserved natural lots, tried only
   * after their full-sized structure has no bounded placement. Saved legacy
   * aliases remain a distinct contract. Retain mappings once a lot is saved. */
  compactStructures?: Record<string,string>;
  /** The structures that make up the wall, and how many archers look out from
   * the walk on top of it while they are at home: over each gate first, then on
   * the other pieces with a way up of their own. They go when a raid does. */
  ring?: {gate: string, corner: string, runs: string[], watch?: number,
    /** On land left as it is (natural) the wall goes round the edge of the town's square, up and down with the land. runs: what it is made of there, each closed
     * at both ends, with a door in its front. gates: how many roads go out through it, each over another side, 1..4. deep: how many blocks of footing
     * there may be under one cell of it, 1..16. Without this a town there has none, and one saved without never gets one. */
    land?: {runs: string[], gates: number, deep: number}};
  start: Price & {built: number, workers: number}; // works standing on the first day, and who is there: of those no more than have a bed, in a game with beds in its rooms
  /** Homes raise townsfolk for food, and the nearest of them take the jobs its buildings offer (jobs.ts): nobody
   * is trained out of nothing, and nobody comes for free (unless it asks for `relief`). Each town has one unit of the role 'folk' then.
   * Without this a building trains whoever the town has food for, as ever. */
  folk?: FolkDef;
  wood: {trees: number[], stump: number, each: number, radius: number}; // trees are flat objects, the stump a cube
  gold: {mine: number, each: number}; // a flat solid object; what it holds
  /** With folk: what else there is to gather. New kinds go at the end: each keeps its place for as long as those before it do. */
  deposits?: Deposit[];
  /** What the ground costs a town: road for each cell of a road, plot for each tile a building or a piece
   * of the wall stands on. Paid once, whole, before the work is begun; what stands on the first day is the town's already. */
  land?: {road?: Price, plot?: Price};
  /** How a town gets over what a player did to it, in seconds: it leaves them be `after` so long without another blow from them. Each more of
   * its people they kill doubles that, up to `most`; it remembers as long again. Default: it holds a killing against them for good. */
  forgive?: {after: number, most: number};
  /** In place of `forgive`: each player has a score with every town (repute.ts). Killing its people and breaking
   * its blocks lowers it, and raises that with each town at war with it. A town is after them only while it is below 0,
   * and they come into the world in the town they have the highest with. */
  reputation?: ReputationDef;
  /** Small halls of its own that a town sets out in the country, nearer to what it gathers or to a rival, one at a time, where outposts.ts
   * says. Takes folk. The building is one of `buildings` with a load it `takes`, and isn't in `order`. */
  outposts?: OutpostRules & {
    building: string;
    footing: number;     // the block its feet stand on where the ground is lower than its floor
    deep: number;        // how many of those there may be under one cell, 1..4
    after: number;       // how many works of its plan a town has done before each one it begins, 1..200
    jobs: Record<string, number>; // which of a town's units find a job at one that stands, by creature, and how many of each
    again: number;       // seconds before a town that found no place looks for one again
    grows?: GrowthRules; // the town goes on building round one that stands, along its roads, as it does round its hall. Without it an outpost stays alone
  };
  /** How what a town builds from now on outside its walls meets ground that isn't level (grades.ts): each floor over the highest ground under it,
   * on footing, with stairs from the door down to a road that goes along with the land by stairs of its own. The blocks are
   * painted as any others. Without it those stand only where the ground is level at the door, and their roads have gaps. */
  grades?: GroundRules;
  /** The pieces its roads and paths out there are made of, and what may stand along them (streets.ts): each a building like
   * any other, paid for by `land` road, laid block by block and mended. Plain ones as wide as its streets by default. */
  streets?: StreetRules;
  /** The seeds whose land is left as it is, under the towns too. There a town is no square with a wall round it: its hall stands wherever
   * it needs the least footing, and every building of `order` comes along the roads from its door, just as they do round an outpost.
   * Only rooms begun on one of them have it: one in use keeps the ground it has, also on the same number. Takes grades and outposts that grow.
   * first: buildings of `order` that get their ground first, in this order, such as the biggest. They come when `order` has them, but until then no other
   * building or fence goes where there is room for them and the way there. */
  natural?: {seeds: number[], first?: string[]};
  /** With folk: every building a town has takes in what is brought home, and not only its hall and those that say what they `take` (which still
   * take nothing else), but for people's homes (isHome). Each has room for so many goods of all kinds together (`each`), or for as many as it `holds`. It takes a load
   * whole or not at all, and what it has it keeps, however much that is. The hall takes whatever comes, so that none is ever turned away.
   * detour: how many cells further than to the nearest building they go to one that is a `storehouse` (default 16).
   * Without it there is no telling how much a building holds, and nobody goes anywhere else than before. */
  stores?: {each: number, detour?: number};
  load: number;          // what a worker carries
  bite: number;          // what one stroke brings
  workers: number;       // how many workers a town keeps
  /** Soldiers in a raid, healers not counted; seconds until the first may leave, and before it turns back.
   * spares: nobody sets out against a town with fewer soldiers than this. Without it every rival is fair game. */
  raid: {size: number, first: number, for: number, spares?: number};
  towns: TownDef[];
}

const homes = new WeakMap<TownsDef, Set<string>>();
/** Whether a building is people's home and nothing else: it has beds, and the town has no business there. No loads come in, nothing
 * grows, is made or sold, and nobody has a job, learns one or keeps watch. What lies in one belongs to who lives there: it is
 * no part of what the town has, and nobody brings the town's goods there or takes any out. The hall, an outpost or a farm with
 * beds is not one, and keeps the town's goods apart from its bedrooms. */
export function isHome(def: TownsDef, name: string): boolean {
  let all = homes.get(def);
  if (!all) {
    const busy = new Set([def.hall, def.outposts?.building, ...def.towns.flatMap(t => [...t.units, ...t.studies ?? []].map(o => o.at))]);
    homes.set(def, all = new Set(Object.entries(def.buildings).filter(([name, b]) => !!b.homes && !busy.has(name)
      && !(b.takes || b.grows || b.makes || b.forges || b.recipes || b.wares || b.jobs || b.watch || b.storehouse)).map(([name]) => name)));
  }
  return all.has(name);
}

/** The front door's column of a structure that says none is the middle one (Work door). */
export const doorway = (s: StructurePlan) => s.openings[0].at ?? s.width >> 1;
/** Whether a structure has a way up of its own to its upper floors. */
export const climbs = (s: StructurePlan) => s.climb !== false && s.levels.length > 1;

/** One thing to build, in the town's own cells: x east and z north from its
 * south-west corner. */
export interface Work {
  kind: 'road' | 'building';
  name: string;          // the building, or 'road'
  structure: string;
  seed: number;
  tx: number; tz: number; turns: number; // the plot's south-west tile, and its quarter turns
  door?: number;         // the front door's column, before turning
  front?: Cell;          // the road cell its door opens on
  cells?: Cell[];        // a road's
  ys?: number[];         // and how high each of them lies, for one that isn't in the town
  ring?: boolean;
}
export interface TownPlan {
  size: number;          // cells along each side
  works: Work[];
  gates: {out: Cell, in: Cell, side: number}[]; // cells just past each gate, the front one first
  muster: Cell;          // inside the front gate
  late: string[];        // buildings that were no part of the order it was begun by
}
/** One order a town was laid out by, and how many works it had when the next took over. */
export interface Stage {order: number; until: number}

export const maxTowns = 4;
/** Level ground kept round a town's walls, and the cells it eases out over. */
export const apron = 4, ease = 12;
const step = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const side = (s: number, turns: number) => (s + 3 * turns) & 3;

const whole = (n: unknown, min: number, max: number): n is number =>
  Number.isInteger(n) && (n as number) >= min && (n as number) <= max;
const named = (n: unknown) => typeof n === 'string' && /^[a-z0-9][a-z0-9_-]{0,31}$/.test(n);

/** One of a town's people with what these studies give them. */
export function studied<U extends Pick<TownUnit, 'creature' | 'health' | 'pace' | 'rest'>>(u: U, studies: readonly Study[]): U {
  const mine = studies.filter(s => s.units.includes(u.creature));
  if (!mine.length) return u;
  const sum = (of: 'health' | 'pace' | 'rest') => mine.reduce((n, s) => n + (s[of] ?? 0), 0);
  // To the thousandth, so that tenths add up to what they look like.
  const exact = (n: number) => Math.round(n * 1000) / 1000;
  return {...u, health: (u.health ?? 1) + sum('health'), pace: exact((u.pace ?? 1) + sum('pace')), rest: exact((u.rest ?? 0) - sum('rest'))};
}

/** Whether the rooms a building is laid out with have beds somebody can walk up to (townsfolk.ts house). */
export const hasBeds = (def: TownsDef, b: {structure: string}) => furnished(def.tilesets[def.structures[b.structure].tileset], def.structures[b.structure]).some(r => r.kinds.includes('bed'));

/** Check the world pack's towns once, as the module loads. flat: a flat catalog object that blocks the way; narrow: one of a single cell. */
export function checkTowns(def: TownsDef, known: (id: number) => boolean, shapeOf: ShapeOf, flat: (id: number) => boolean,
    narrow: (id: number) => boolean = flat, kinds: Record<string, {weapon?: string}> = {}): void {
  const fail = (why: string): never => { throw new RangeError('World pack towns: ' + why); };
  for (const [name, set] of Object.entries(def.tilesets ?? {})) checkMason(name, set, known, shapeOf);
  for (const [name, plan] of Object.entries(def.structures ?? {})) checkStructure(name, plan, def.tilesets);
  for (const [name, old] of Object.entries(def.legacyStructures ?? {}))
    if (name === old || !def.structures[name] || !def.structures[old] || def.legacyStructures?.[old]) fail('invalid legacy structure alias ' + name);
  for (const [name, small] of Object.entries(def.compactStructures ?? {})) {
    const primary=def.structures[name], compact=def.structures[small];
    if (typeof small!=='string' || !small || small.includes(',') || name===small || !primary || !compact || def.compactStructures?.[small] || Object.values(def.legacyStructures??{}).includes(small)
        || compact.width>primary.width || compact.depth>primary.depth || compact.width*compact.depth>=primary.width*primary.depth)
      fail('invalid compact structure '+name);
    if (primary.levels.length!==compact.levels.length || primary.levels.some((l,i)=>(l.rooms??[]).some(room=>!compact.levels[i].rooms?.includes(room))))
      fail('compact structure must retain required rooms and floors '+name);
    if (primary.basement && (!compact.basement || (primary.basement.rooms??[]).some(room=>!compact.basement!.rooms?.includes(room))))
      fail('compact structure must retain required basement rooms and floor '+name);
    const kinds=(plan:StructurePlan)=>new Set([...furnished(def.tilesets[plan.tileset],plan), ...plan.basement ? furnished(def.tilesets[plan.tileset],{levels:[plan.basement],openings:[]}) : []].flatMap(room=>room.kinds));
    const actual=kinds(compact);if([...kinds(primary)].some(k=>!actual.has(k)))fail('compact structure must retain station kinds '+name);
    const guaranteed=(plan:StructurePlan) => {
      const set=def.tilesets[plan.tileset], counts=new Map<string,number>(), add=(k:string,n:number)=>counts.set(k,(counts.get(k)??0)+n);
      for(const room of furnished(set,plan).slice(0,plan.openings.length)) for(const k of room.kinds) add(k,1);
      for(const level of [...plan.levels,...plan.basement?[plan.basement]:[]]) for(const room of level.rooms??[]){
        const options=set.tiles.filter(t=>level.groups.includes(t.group)&&t.room===room).map(t=>(t.stations??[]).map(a=>a.kind));
        for(const k of new Set(options.flat())) add(k,Math.min(...options.map(o=>o.filter(s=>s===k).length)));
      }
      return counts;
    };
    const capacity=guaranteed(compact);
    if([...guaranteed(primary)].some(([k,n])=>(capacity.get(k)??0)<n)) fail('compact structure must retain required station capacity '+name);
  }
  const sizes = new Set(Object.values(def.structures ?? {}).map(p => def.tilesets[p.tileset].tileSize));
  if (sizes.size !== 1) fail('every structure must use one tile size');
  if (!whole(def.size, 8, 24)) fail('size must be 8..24 tiles');
  if (def.ashore !== undefined && !whole(def.ashore, 2, Math.max(2, def.towns.length))) fail('ashore is how many towns there were when it was first said, 2 or more');
  const buildings = def.buildings ?? {}, folk = def.folk;
  // What a town can come by: gold from its mine, wood from its trees, food where any grows, what else lies round it,
  // whatever it begins with, and what can be made of any of these.
  const come = new Set<Resource>(['gold', 'wood']), makers = Object.values(buildings).flatMap(b => [...b.makes ? [b.makes] : [], ...b.recipes ?? []]);
  if (folk) for (const what of RESOURCES)
    if (def.start?.[what] || what === 'food' && Object.values(buildings).some(b => b.grows) || def.deposits?.some(d => d.resource === what)) come.add(what);
  if (folk) for (let n = -1; n < come.size;) {
    n = come.size;
    for (const m of makers) if (parts(m.from ?? {}).every(([what]) => come.has(what))) for (const [what] of parts(m.to ?? {})) come.add(what);
  }
  const had = (what: Resource) => come.has(what);
  // The kinds of place in a building, one for each place: only what is in a room that every such building has, or by a door of it, can be counted on.
  const placesIn = (name: string): string[] => {
    const plan = def.structures[buildings[name].structure];
    const primary = furnished(def.tilesets[plan.tileset], plan).flatMap(r => r.kinds), small = def.compactStructures?.[buildings[name].structure];
    if (!small) return primary;
    const compact = def.structures[small], available = furnished(def.tilesets[compact.tileset], compact).flatMap(r => r.kinds);
    // A job guaranteed by either layout must have its place in both.
    return primary.filter((kind,i)=>available.filter(k=>k===kind).length>primary.slice(0,i).filter(k=>k===kind).length);
  };
  // What each piece of gear made somewhere is made of, the dearest way.
  const madeOf = (item: string) => Object.values(buildings).flatMap(b => b.recipes ?? []).filter(r => r.items?.[item]).map(r => r.from);
  const price = (p: Price & {hits?: number} | undefined, of: string) => {
    if (!p || !whole(p.gold ?? 0, 0, 100000) || !whole(p.wood ?? 0, 0, 100000)) fail(of + ' needs gold and wood of 0..100000');
    for (const [what, n] of Object.entries(p!)) if (isResource(what)) {
      const why = noPrice({[what]: n});
      if (why) fail(of + ' ' + why);
      if (n && !had(what)) fail(of + ' takes ' + what + ', which no town can come by');
    }
  };
  if (folk && (!whole(folk.start, 0, 30) || !whole(folk.hands, 1, def.workers) || !whole(folk.near, 1, 400) || !whole(folk.idle, 1, 30)))
    fail('folk needs a start of 0..30, hands of 1 to all its workers, near of 1..400 cells and idle of 1..30');
  if (folk?.relief !== undefined && typeof folk.relief !== 'boolean') fail('folk relief must be true or false');
  if (folk?.meals !== undefined && !whole(folk.meals, 3, 100)) fail('folk meals must be 3 to 100');
  if (folk?.wages !== undefined && !whole(folk.wages, 1, 30)) fail('folk wages must be 1 to 30');
  if (folk?.digs !== undefined && typeof folk.digs !== 'boolean') fail('folk digs must be true or false');
  if (folk?.flees !== undefined && typeof folk.flees !== 'boolean') fail('folk flees must be true or false');
  if (folk?.wanders !== undefined && typeof folk.wanders !== 'boolean') fail('folk wanders must be true or false');
  if (folk?.shelters !== undefined && typeof folk.shelters !== 'boolean') fail('folk shelters must be true or false');
  if (folk?.shops !== undefined && typeof folk.shops !== 'boolean') fail('folk shops must be true or false');
  if (folk?.quiet !== undefined && !whole(folk.quiet, 1, 100)) fail('folk quiet must be 1 to 100 cells');
  // They wait in the middle of the town: a job out of hearing from there would never be anybody's.
  if (folk && folk.near < def.size * [...sizes][0]) fail('folk near must be at least ' + def.size * [...sizes][0] + ' cells, to hear across the town');
  if (def.deposits !== undefined) {
    if (!folk || !Array.isArray(def.deposits)) fail('deposits is a list, and takes folk');
    const most = 2 * Math.floor(def.size * [...sizes][0] / patchAlong);
    if (def.deposits.length > most) fail('deposits must be up to ' + most + ' kinds round a town of this size');
    for (const d of def.deposits) {
      if (!narrow(d?.object)) fail('deposits object ' + d?.object + ' must be a flat solid object of one cell');
      if (!['stone', 'ore', 'gems', 'food', 'fiber'].includes(d.resource)) fail('deposits hold stone, ore, gems, food or fiber');
      if (!whole(d.count, 1, patchMost) || !whole(d.each, 1, 1_000_000_000) || (d.again !== undefined && !(d.again >= 1 && d.again <= 86400)))
        fail('deposits of ' + d.resource + ' need a count of 1..' + patchMost + ', each, and again of 1..86400 seconds if they grow back');
    }
  }
  if (def.land !== undefined && !folk) fail('land takes folk');
  if (def.land !== undefined) for (const [what, p] of Object.entries(def.land)) {
    if (what !== 'road' && what !== 'plot') fail('land has no ' + what + ', only road and plot');
    price(p, 'land ' + what);
  }
  if (def.overburden !== undefined && (!weighty(def) || !whole(def.overburden, 1, 64)))
    fail('overburden needs structural strengths and a damage divisor of 1..64');
  for (const [id, b] of Object.entries(def.blocks ?? {})) {
    if (!shapeOf(Number(id))) fail('blocks names ' + id + ', which is no cube');
    price(b, 'block ' + id);
    const corner = shapeOf(Number(id))!.ledge?.corner; // it goes up wherever two sides of the other meet (mason.ts)
    if (corner !== undefined && !def.blocks![corner]) fail('blocks has ' + id + ' but not ' + corner + ', the corner of its ledge');
    if (!whole(b.hits ?? 1, 1, maxHits)) fail('block ' + id + ' hits must be 1..' + maxHits);
    if (b.strength !== undefined ? !whole(b.strength, 0, maxStrength) : weighty(def)) fail('block ' + id + ' strength must be 0..' + maxStrength + ', for all blocks or none');
    if (b.bears !== undefined && (typeof b.bears !== 'boolean' || b.strength === undefined)) fail('block ' + id + ' bears must be true or false, beside a strength');
  }
  if (shapeOf(def.road)?.shape !== 'floor') fail('road must be a floor object');
  for (const [name, b] of Object.entries(buildings)) {
    if (!named(name) || name === 'road' || name === 'path' || name === 'ring') fail('building name ' + name);
    if (!def.structures[b.structure]) fail(name + ' names a missing structure ' + b.structure);
    if (!whole(b.food ?? 0, 0, 100)) fail(name + ' food must be 0..100');
    if (folk ? b.food : b.homes || b.grows) fail(name + (folk ? ' has food, and with folk it has homes, or grows it' : ' has homes or grows food, which takes folk'));
    if (!whole(b.homes ?? 0, 0, 100)) fail(name + ' homes must be 0..100');
    if (folk && b.homes === undefined && hasBeds(def, b))
      fail(name + ' has beds in its rooms, so it needs homes: how many it has where it was laid out without any, or 0 for nobody to live there');
    if (b.grows && (!whole(b.grows.each, 1, 100000) || !(b.grows.again >= 1 && b.grows.again <= 86400) || (b.grows.room !== undefined &&
        !def.structures[b.structure].levels[0].rooms?.some(r => r.includes(b.grows!.room!)))))
      fail(name + ' grows needs each, again of 1..86400 seconds, and a room of its ground floor if it names one');
    if (b.makes) {
      if (!folk) fail(name + ' makes something, which takes folk');
      price(b.makes.from, name + ' makes from'); price(b.makes.to, name + ' makes to');
      if (!total(b.makes.from) || !total(b.makes.to) || parts(b.makes.from).some(([what]) => b.makes!.to[what] || what === 'food'))
        fail(name + ' makes some of one thing from some of another, and nothing from food');
      if (!(b.makes.seconds >= 1 && b.makes.seconds <= 3600)) fail(name + ' makes a batch in 1..3600 seconds');
    }
    if (b.recipes !== undefined) {
      if (!folk) fail(name + ' has recipes, which takes folk');
      if (!Array.isArray(b.recipes) || !b.recipes.length || b.recipes.length > 32 || new Set(b.recipes.map(r => r?.name)).size !== b.recipes.length) fail(name + ' recipes must list 1..32, each with a name of its own');
      for (const r of b.recipes) {
        const bad = noRecipe(r, had);
        if (bad) fail(name + ' recipe ' + r?.name + ' ' + bad);
        price(r.from, name + ' ' + r.name); price(r.to ?? {}, name + ' ' + r.name + ' to');
        if (!placesIn(name).some(k => r.station.includes(k))) fail(name + ' has no place in a room of it to make ' + r.name + ' at');
      }
    }
    if (b.wares !== undefined) {
      if (!folk) fail(name + ' has wares, which takes folk');
      if (!Array.isArray(b.wares) || !b.wares.length || b.wares.length > 512) fail(name + ' wares must list 1..512');
      const names = new Set((b.recipes ?? []).map(r => r.name)), kinds = placesIn(name), worn = new Set(def.towns.flatMap(t => t.units).flatMap(u => u.kit ?? []).flatMap(k => Object.values(k)));
      if (b.shelf !== undefined && !(Number.isInteger(b.shelf) && b.shelf >= 1 && b.shelf <= MOST)) fail(name + ' shelf must be 1..' + MOST);
      for (const r of b.wares) {
        const bad = noRecipe(r, had);
        if (bad) fail(name + ' ware ' + r?.name + ' ' + bad);
        if (names.has(r.name)) fail(name + ' has two recipes with the name ' + r.name);
        names.add(r.name);
        const [[item, n] = ['', 0], ...more] = Object.entries(r.items ?? {});
        if (n !== 1 || more.length) fail(name + ' ware ' + r.name + ' must be one piece of one item');
        if (!Number.isInteger(r.target) || r.target < 1 || r.target > Math.min(TARGET, b.shelf ?? SHELF)) fail(name + ' ware ' + r.name + ' target must be 1..' + Math.min(TARGET, b.shelf ?? SHELF) + ' pieces to have for sale');
        if (r.staple !== undefined && typeof r.staple !== 'boolean') fail(name + ' ware ' + r.name + ' staple must be true or false');
        if (worn.has(item)) fail(name + ' ware ' + r.name + ' is part of a kit: that goes with the recipes');
        price(r.from, name + ' ' + r.name);
        if (!kinds.some(k => r.station.includes(k))) fail(name + ' has no place in a room of it to make ' + r.name + ' at');
      }
      const room = b.shelf ?? SHELF, always = roomHeld(b.wares);
      if (always > room) fail(name + ' has staples for ' + always + ' pieces and a shelf for ' + room);
    }
    else if (b.shelf !== undefined) fail(name + ' has a shelf and no wares for it');
    for (const n of b.needs ?? []) if (!buildings[n]) fail(name + ' needs a missing building ' + n);
    if ((b.holds !== undefined || b.storehouse !== undefined) && !def.stores) fail(name + ' holds goods, which takes stores');
    if (b.holds !== undefined && !whole(b.holds, 0, 1e6)) fail(name + ' holds must be 0..1000000');
    if (b.storehouse !== undefined && (typeof b.storehouse !== 'boolean' || b.storehouse && (b.holds ?? def.stores!.each) < def.load)) fail(name + ' is a storehouse: true or false, with room for a load');
    if ((b.holds !== undefined || b.storehouse) && name === def.hall) fail(name + ' is the hall, which takes whatever comes');
    if (b.takes && (!Array.isArray(b.takes) || !b.takes.length || new Set(b.takes).size !== b.takes.length || b.takes.some(t => !isResource(t) || !had(t))))
      fail(name + ' takes must list gold, wood or both' + (folk ? ', or what else the towns come by' : ''));
    // Which items there are is the rules' business (index.ts).
    if (b.forges && (!Array.isArray(b.forges) || !b.forges.length || b.forges.length > 16)) fail(name + ' forges must list 1..16 pieces');
    for (const p of b.forges ?? []) {
      if (typeof p?.item !== 'string' || !(p.seconds >= 0 && p.seconds <= 3600)) fail(name + ' forges an item in 0..3600 seconds');
      price(p.cost, name + ' ' + p.item);
    }
    if (b.watch !== undefined && (!whole(b.watch, 1, 8) || !def.structures[b.structure].levels.some((l, k) => k && l.rooms?.some(r => r.includes('lookout')))))
      fail(name + ' watch must be 1..8, and its structure have a lookout on an upper level');
  }
  if (!buildings[def.hall]) fail('hall must be a building');
  for (const [name, b] of Object.entries(buildings)) for (const [creature, n] of Object.entries(b.jobs ?? {})) {
    if (!folk) fail(name + ' offers jobs, which takes folk');
    if (!whole(n, 1, 8)) fail(name + ' jobs of ' + creature + ' must be 1..8');
    const u = def.towns.flatMap(t => t.units).find(u => u.creature === creature);
    if (!u || u.role === 'folk' || u.at === name) fail(name + ' jobs name ' + creature + ', who has no job trained at some other building');
    if (built(u!)) fail(name + ' jobs name ' + creature + ', who rides what the ' + u!.at + ' makes, and is taken on there');
  }
  for (const [name, b] of Object.entries(buildings)) if (b.holds && isHome(def, name)) fail(name + ' holds goods of the town, and is a home and nothing else');
  if (def.stores !== undefined) {
    const {each, detour = 0} = def.stores ?? {};
    if (!folk) fail('stores take folk');
    if (!whole(each, 0, 1e6) || !whole(detour, 0, 200)) fail('stores must have each 0..1000000 and detour 0..200');
  }
  const out = def.outposts;
  if (out !== undefined) {
    const why = noOutposts(out), b = buildings[out.building], s = def.structures[b?.structure];
    if (why) fail(why);
    if (!folk) fail('outposts take folk');
    if (!b || !b.takes || [def.hall, ...def.order ?? [], ...(def.former ?? []).flat()].includes(out.building))
      fail('outposts need a building that takes loads and is in no order');
    if (b.watch || b.grows || b.makes || b.forges || b.needs) fail(out.building + ' is an outpost: it has no watch, field, smelter, forge or needs');
    if (Math.max(s.width, s.depth) * [...sizes][0] > out.plot) fail('outposts plot must hold the ' + out.building);
    if (shapeOf(out.footing)?.shape !== 'block') fail('outposts footing must be a block');
    if (!whole(out.deep, 1, 4)) fail('outposts deep must be 1..4');
    if (!whole(out.after, 1, 200)) fail('outposts after must be 1..200');
    if (!(out.again >= 10 && out.again <= 86400)) fail('outposts again must be 10..86400 seconds');
    for (const [creature, n] of Object.entries(out.jobs ?? {})) {
      if (!whole(n, 1, 8)) fail('outposts jobs of ' + creature + ' must be 1..8');
      if (!def.towns.some(t => t.units.some(u => u.creature === creature && (['worker', 'guard', 'militia'].includes(u.role) || ['fence', 'finds'].includes(trades(u.role) ?? '')))))
        fail('outposts jobs name ' + creature + ', who is no worker, guard, militia, fence or custodian of any town');
    }
    if (out.grows !== undefined) {
      const why = noGrowth(out, out.grows);
      if (why) fail(why);
      for (const name of out.grows.order) if (!buildings[name] || [def.hall, out.building].includes(name)) fail('outposts grow by buildings other than halls and outposts, not ' + name);
    }
  }
  if (def.grades !== undefined) {
    const {footing, stair, deep, steps} = def.grades;
    if (!out) fail('grades take outposts');
    if (shapeOf(footing)?.shape !== 'block') fail('grades footing must be a block');
    for (const [floor, cap] of Object.entries(def.grades.floorCaps ?? {})) {
      if (shapeOf(Number(floor))?.shape !== 'floor' || shapeOf(cap)?.shape !== 'block' || shapeOf(cap)!.height !== 1 || !shapeOf(cap)!.capRgb || !def.blocks[cap])
        fail('grades floor caps must map a floor to a priced one-block footing');
    }
    if (shapeOf(stair)?.shape !== 'ramp' || (shapeOf(stair)!.height ?? 1) !== 1) fail('grades stair must be a ramp one block high');
    if (!whole(deep, 1, 4)) fail('grades deep must be 1..4');
    if (!whole(steps, 1, 8)) fail('grades steps must be 1..8');
  }
  if (def.streets !== undefined) {
    const why = noStreets(def.streets, roadWide(def));
    if (!out) fail('streets take outposts');
    if (why) fail(why);
    for (const kind of KINDS) {
      if (def.streets[kind].surface !== undefined && shapeOf(def.streets[kind].surface!)?.shape !== 'floor') fail('streets need a floor for the surface of a ' + kind);
      if (def.streets[kind].ramp !== undefined && shapeOf(def.streets[kind].ramp!)?.shape !== 'ramp') fail('streets need a ramp for the graded rows of a ' + kind);
    }
    for (const f of def.streets.fences ?? []) if (f.block !== undefined && (shapeOf(f.block)?.shape !== 'block' || (shapeOf(f.block)!.height ?? 1) !== 1 || !def.blocks?.[f.block]))
      fail('the fence ' + f.name + ' must be of a block one high that the towns\' blocks have');
  }
  if (def.order?.[0] !== def.hall) fail('order must begin with the hall');
  if (folk && !buildings[def.hall].homes) fail('the hall must have homes, for somebody to begin again from');
  const before = new Set<string>();
  for (const n of def.order) {
    if (n !== 'ring' && !buildings[n]) fail('order names a missing building ' + n);
    for (const need of buildings[n]?.needs ?? []) if (!before.has(need)) fail('order puts ' + n + ' before ' + need);
    before.add(n);
  }
  const {first} = def.natural ?? {};
  if (first !== undefined && (!Array.isArray(first) || !first.length || new Set(first).size !== first.length || first.some(n => [def.hall, 'ring'].includes(n) || !def.order.includes(n))))
    fail('natural first must list buildings of the order, each once, other than the hall');
  if (def.former !== undefined && (!Array.isArray(def.former) || def.former.length > 64)) fail('former must list up to 64 orders');
  for (const old of def.former ?? []) {
    if (!Array.isArray(old) || old[0] !== def.hall) fail('a former order must begin with the hall');
    for (const n of old) if (n !== 'ring' && !buildings[n]) fail('a former order names a missing building ' + n);
  }
  if (def.ring) {
    for (const s of [def.ring.gate, def.ring.corner, ...def.ring.runs]) if (!def.structures[s]) fail('ring names a missing structure ' + s);
    const corner = def.structures[def.ring.corner];
    if (corner.width !== 1 || corner.depth !== 1) fail('the ring\'s corner must be one tile');
    if (def.ring.watch !== undefined && !(Number.isInteger(def.ring.watch) && def.ring.watch >= 1 && def.ring.watch <= 8 && climbs(def.structures[def.ring.gate])))
      fail('the ring\'s watch must be 1..8, with a way up in its gate');
    if (def.ring.land !== undefined) {
      const {runs, gates, deep} = def.ring.land;
      if (!def.natural) fail('the ring\'s land takes natural');
      if (!Array.isArray(runs) || !runs.length || runs.length > 8 || new Set(runs).size !== runs.length) fail('the ring\'s land needs 1..8 runs');
      for (const s of runs) if (!def.structures[s]) fail('the ring\'s land names a missing structure ' + s);
      const [first] = runs.map(s => def.structures[s]);
      if (runs.some(s => def.structures[s].depth !== first.depth || def.structures[s].tileset !== first.tileset)) fail('the ring\'s land needs runs that are all as deep');
      if (runs.some(s => { const [door] = def.structures[s].openings; return door?.level !== 0 || door.side !== 2; })) fail('the ring\'s land needs runs with a door in front, first of their openings');
      if (!whole(gates, 1, 4)) fail('the ring\'s land gates must be 1..4');
      if (!whole(deep, 1, 16)) fail('the ring\'s land deep must be 1..16');
    }
  } else if ([def.order, ...def.former ?? []].some(o => o.includes('ring'))) fail('order has a ring but no ring is described');
  if (!whole(def.distance?.min, 16, 100000) || !whole(def.distance?.max, def.distance.min, 100000)) fail('distance needs min..max cells');
  // Clear of where players start, whichever way the town lies.
  const room = def.size * def.tilesets[Object.values(def.structures)[0].tileset].tileSize / 2 + apron + ease + 24;
  if (def.distance.min < Math.ceil(room * Math.SQRT2)) fail('distance.min must be at least ' + Math.ceil(room * Math.SQRT2));
  price(def.start, 'start');
  if (!whole(def.start.built, 1, 1000) || !whole(def.start.workers, folk ? 0 : 1, 30)) fail('start needs built and workers');
  if (folk && !folk.start && !def.start.workers) fail('start and folk leave nobody there on the first day');
  // Where there are beds to walk up to, whoever is there on the first day has eaten too (townsfolk.ts settlers).
  if (folk && Object.values(buildings).some(b => hasBeds(def, b)) && def.towns.some(t => (def.start.food ?? 0) < (t.units?.find(u => u.role === 'folk')?.cost?.food ?? 0)))
    fail('start needs food for one of its folk, in a game with beds in its rooms');
  if (!def.wood?.trees?.length || !def.wood.trees.every(flat)) fail('wood.trees must be flat solid objects');
  if (shapeOf(def.wood.stump)?.shape !== 'block' || shapeOf(def.wood.stump)!.height !== 1) fail('wood.stump must be a block one cube high');
  if (!whole(def.wood.each, 1, 100000) || !whole(def.wood.radius, 6, 40)) fail('wood needs each and a radius of 6..40');
  if (!flat(def.gold?.mine) || !whole(def.gold.each, 1, 1_000_000_000)) fail('gold.mine must be a flat solid object, and each what it holds');
  if (def.forgive !== undefined && !(whole(def.forgive?.after, 1, 86400) && whole(def.forgive.most, def.forgive.after, 86400)))
    fail('forgive needs after and most, whole seconds of 1..86400, most no less than after');
  if (def.reputation !== undefined) {
    if (def.forgive !== undefined) fail('a game has either forgive or reputation');
    const why = badReputation(def.reputation);
    if (why) fail(why);
  }
  if (!whole(def.load, 1, 10000) || !whole(def.bite, 1, def.load) || !whole(def.workers, 1, 30)) fail('load, bite and workers');
  if (!whole(def.raid?.size, 1, 30) || !(def.raid.first >= 0) || !(def.raid.for >= 1)) fail('raid needs size, first and for');
  if (def.raid.spares !== undefined && !whole(def.raid.spares, 1, 30)) fail('raid.spares is 1 to 30 soldiers');
  if (!Array.isArray(def.towns) || def.towns.length < 1 || def.towns.length > maxTowns) fail('there must be 1..' + maxTowns + ' towns');
  const names = new Set(def.towns.map(t => t.name));
  const unarmed = (r: unknown) => r === 'folk' || isRole(r) && !!trades(r); // nothing in hand to work or fight with
  const body = (u: Pick<TownUnit, 'creature' | 'equipment' | 'health' | 'pace' | 'rest' | 'skills' | 'wallrun' | 'hands'>) => {
    if (typeof u.equipment !== 'string' || !u.equipment && !unarmed((u as TownUnit).role)) fail(u.creature + ' needs equipment');
    if (!whole(u.health ?? 1, 1, 1_000_000) || !((u.pace ?? 1) >= 0.1 && (u.pace ?? 1) <= 1) || !((u.rest ?? 0) >= 0 && (u.rest ?? 0) <= 60))
      fail(u.creature + ' health, pace or rest');
    if (u.hands !== undefined && typeof u.hands !== 'boolean') fail(u.creature + ' hands must be true or false');
    try { skillsOf(u.creature, u.skills, u.wallrun); } catch (e) { fail((e as Error).message); }
  };
  const seat = new Map<string, number | undefined>(); // one name, one look
  for (const u of def.towns.flatMap((t): Pick<TownUnit, 'creature' | 'rides'>[] => [...t.units ?? [], ...t.called ?? []])) {
    const tall = saddled(u)?.tall;
    if (seat.has(u.creature) && seat.get(u.creature) !== tall) fail(u.creature + ' must ride the same in every town that has it');
    seat.set(u.creature, tall);
  }
  if (names.size !== def.towns.length) fail('names must be unique');
  for (const t of def.towns) {
    if (!named(t.name)) fail('town name ' + t.name);
    for (const e of t.enemies ?? []) if (e === t.name || !names.has(e)) fail(t.name + ' has an unknown enemy ' + e);
    for (const [from, to] of Object.entries(t.paint ?? {})) {
      const a = shapeOf(Number(from)), b = shapeOf(to);
      if (!a || !b || !alike(a, b)) fail(t.name + ' paints ' + from + ' as ' + to + ', which is not the same shape');
    }
    if (!t.units?.some(u => u.role === 'worker' && u.at === def.hall && !u.needs?.length)) fail(t.name + ' needs a worker trained at the hall');
    if (folk && t.units.filter(u => u.role === 'folk').length !== 1) fail(t.name + ' needs one unit of the role folk, and no more');
    const called = t.called ?? [];
    if (new Set([...t.units, ...called].map(u => u.creature)).size !== t.units.length + called.length) fail(t.name + ' units must be unique');
    for (const u of called) {
      if (!named(u.creature) || !(u.stays >= 1 && u.stays <= 600)) fail(u.creature + ' stays must be 1..600 seconds');
      for (const k of Object.keys(u)) if (!['creature', 'label', 'equipment', 'health', 'pace', 'rest', 'skills', 'wallrun', 'hands', 'stays'].includes(k)) fail(u.creature + ' is called, and has no ' + k);
      if (!t.units.some(o => o.calls?.creature === u.creature)) fail(u.creature + ' is called by nobody');
      body(u);
    }
    const at = (u: TownUnit) => offeredAt({at: u.at, also: Object.fromEntries(Object.entries(buildings).flatMap(([n, b]) => b.jobs?.[u.creature] ? [[n, b.jobs[u.creature]]] : []))});
    for (const u of t.units) {
      if (!named(u.creature) || !(isRole(u.role) && (folk || u.role !== 'folk'))) fail(t.name + ' unit ' + u.creature);
      const ride = built(u), rides = saddled(u);
      if (u.places !== undefined && (!folk && !ride || u.role === 'folk' || !whole(u.places, 1, 30))) fail(u.creature + ' places must be 1..30, of a job in a town with folk');
      if (ride && u.master) fail(u.creature + ' is a master, and keeps what they rode before: it names no rides of its own');
      if (ride) {
        if (u.role !== 'soldier' && !mounted(u.role)) fail(u.creature + ' rides what is made for it, and only soldiers, riders and pilots do');
        if (!Object.prototype.hasOwnProperty.call(kinds, ride.ridable)) fail(u.creature + ' rides a missing ridable ' + ride.ridable);
        if (mounted(u.role) && (mounted(u.role) === 'machine') !== !!kinds[ride.ridable].weapon)
          fail(u.creature + ' is a ' + u.role + ', and rides ' + (u.role === 'pilot' ? 'a machine: a ridable with a weapon' : 'a mount: a ridable without a weapon'));
        if (!u.places || u.places > 8) fail(u.creature + ' needs places of 1..8: its building has room for one ' + ride.ridable + ' each');
        if (t.units.some(o => o !== u && !o.master && o.at === u.at && built(o))) fail(u.at + ' makes something to ride for more than one unit');
        price(ride.cost, u.creature + ' ' + ride.ridable);
        if (!(ride.seconds >= 0 && ride.seconds <= 3600)) fail(u.creature + ' ' + ride.ridable + ' seconds must be 0..3600');
        if (ride.room !== undefined && (!ride.room || typeof ride.room !== 'string' ||
            !def.structures[buildings[u.at]?.structure]?.levels[0].rooms?.some(r => r.includes(ride.room!))))
          fail(u.creature + ' ' + ride.ridable + ' room must name one on the ground floor of the ' + u.at);
      }
      if (mounted(u.role) && !ride && !u.master) fail(u.creature + ' is a ' + u.role + ', and rides must name the ridable its building makes');
      if (escorts(u.role) && (!folk || !u.places && !u.master || u.rides || !t.units.some(o => o.role !== 'folk' && !escorts(o.role) && at(o).some(b => at(u).includes(b)))))
        fail(u.creature + ' is an escort: it needs places at a building where somebody else has a job, in a town with folk, and rides nothing');
      if ((u.from || u.kit || u.least || u.cooldown || u.master) && !folk) fail(u.creature + ' says how somebody comes to it, which takes folk');
      // What it is fitted out with counts as what it costs.
      const worn = Object.values(u.kit?.[0] ?? {}).flatMap(item => madeOf(item).slice(0, 1)).reduce<Price>((all, p) => plus(all, p), {});
      if (folk && noJob({role: u.role, cost: u.kit ? plus(u.cost, worn) : u.cost})) fail(u.creature + ' ' + noJob({role: u.role, cost: u.kit ? plus(u.cost, worn) : u.cost}));
      if (u.from && !u.station) fail(u.creature + ' is taken from those who have a job, and needs a station to learn it at');
      if (u.kit && !u.station) fail(u.creature + ' has a kit, and needs a station: one is made for each place it is learnt at');
      for (const item of (u.kit ?? []).flatMap(k => Object.values(k))) if (!madeOf(item).length) fail(u.creature + ' has ' + item + ' in its kit, which nobody makes');
      if (u.role === 'folk' && (!buildings[u.at]?.homes || u.needs?.length || !u.cost?.food || u.gear || u.scavenge))
        fail(u.creature + ' is raised in a home for some food, needs nothing else and has nothing of its own');
      for (const n of [u.at, ...u.needs ?? []]) if (!buildings[n]) fail(u.creature + ' needs a missing building ' + n);
      if (u.waits !== undefined && (!inArms(u.role) || !u.waits || typeof u.waits !== 'string' ||
          !def.structures[buildings[u.at].structure].levels.some(l => l.rooms?.some(r => r.includes(u.waits!)))))
        fail(u.creature + ' waits must name a room of the ' + u.at + ', and workers never wait');
      if (u.station !== undefined) {
        if (!folk || u.role === 'folk' || !Array.isArray(u.station) || !u.station.length || u.station.length > 8 || new Set(u.station).size !== u.station.length)
          fail(u.creature + ' station must list 1..8 kinds of place, of a job in a town with folk');
        for (const name of [u.at, ...Object.keys(buildings).filter(b => buildings[b].jobs?.[u.creature])])
          if (!buildings[name] || !placesIn(name).some(k => u.station!.includes(k))) fail(u.creature + ' has no station of its kinds in a room of the ' + name);
      }
      price(u.cost, u.creature);
      body(u);
      if (!(u.seconds >= 0 && u.seconds <= 3600) || !whole(u.share ?? 1, 1, 20)) fail(u.creature + ' seconds or share');
      if (u.calls && (!inArms(u.role) || !called.some(o => o.creature === u.calls!.creature) || !whole(u.calls.most, 1, 4)))
        fail(u.creature + ' calls must name one of the called ones of ' + t.name + ', 1..4 at once, and no worker calls');
      if (u.calls && (u.calls.fallen === undefined ? u.role === 'healer' : !(u.calls.fallen >= 1 && u.calls.fallen <= 120)))
        fail(u.creature + ' calls fallen must be 1..120 seconds, and a healer calls nobody without');
      if (rides && (!whole(rides.pace * 4, 4, 8) || !(rides.tall >= BODY && rides.tall <= 2.9)))
        fail(u.creature + ' rides needs pace 1..2 in quarters and tall ' + BODY + '..2.9 cells, or it would not fit a door');
      if (u.rides && !inArms(u.role)) fail(u.creature + ' rides, and a worker needs both hands and every ladder');
      if (!((u.scavenge ?? 0) >= 0 && (u.scavenge ?? 0) <= maxScavenge)) fail(u.creature + ' scavenge must be 0..' + maxScavenge + ' cells');
    }
    const wrong = folk && noSteps(t.units);
    if (wrong) fail(wrong);
    // With nobody left and nothing in store there has to be a first one, or nothing is ever made again.
    if (folk && !t.units.some(u => u.role === 'worker' && u.at === def.hall && !u.from && (!u.kit || u.least && !u.least.length)))
      fail(t.name + ' needs a worker who can start with nothing: least of [] if it has a kit');
    if (t.studies !== undefined && (!Array.isArray(t.studies) || t.studies.length > 32)) fail(t.name + ' studies must list up to 32');
    const learnt = new Set<string>(), all: Pick<TownUnit, 'creature' | 'health' | 'pace' | 'rest'>[] = [...t.units, ...called];
    for (const s of t.studies ?? []) {
      const what = t.name + ' study ' + s?.name;
      if (!named(s?.name) || learnt.has(s.name)) fail(what + ' needs a name of its own');
      if (s.after !== undefined && !learnt.has(s.after)) fail(what + ' comes after ' + s.after + ', which is not on the list before it');
      learnt.add(s.name);
      for (const n of [s.at, ...s.needs ?? []]) if (!buildings[n]) fail(what + ' needs a missing building ' + n);
      if (!(s.seconds >= 0 && s.seconds <= 3600)) fail(what + ' seconds must be 0..3600');
      price(s.cost, what);
      if (!Array.isArray(s.units) || !s.units.length || new Set(s.units).size !== s.units.length || !s.units.every(n => all.some(u => u.creature === n)))
        fail(what + ' must be for units of the town');
      if (!whole(s.health ?? 0, 0, 1000) || !((s.pace ?? 0) >= 0 && (s.pace ?? 0) <= 1) || !((s.rest ?? 0) >= 0 && (s.rest ?? 0) <= 60)) fail(what + ' health, pace or rest');
      if (!s.health && !s.pace && !s.rest) fail(what + ' changes nothing');
    }
    for (const u of all) {
      const best = studied(u, t.studies ?? []);
      if (best.pace! > 1 || best.rest! < 0) fail(u.creature + ' would walk faster than 1 or rest less than 0 with all its studies');
    }
  }
}

/** A levelled-town plan must reproduce the same placement and saved signature
 * even after the natural-town architecture was redesigned. Structure names in
 * the generated work refer to retained aliases; raise() and footing() can
 * resolve their exact dimensions and layout through the shared catalog. */
export function legacyLayout(def: TownsDef): TownsDef {
  if (!def.legacyStructures) return def;
  const old = (name:string) => def.legacyStructures?.[name] ?? name;
  return {...def,
    buildings:Object.fromEntries(Object.entries(def.buildings).map(([name,b])=>[name,{...b,structure:old(b.structure)}])),
    ...(def.ring ? {ring:{...def.ring,gate:old(def.ring.gate),corner:old(def.ring.corner),runs:def.ring.runs.map(old)}} : {})};
}
/** The towns as they are played: a master keeps what they rode before, so it rides what those of its job do. */
export function mastered(def: TownsDef): TownsDef {
  const kept = (t: TownsDef['towns'][number], u: TownUnit) => { const of = u.master ? t.units.find(o => o.creature === u.master) : undefined; return of && built(of) ? {...u, rides: of.rides} : u; };
  return {...def, towns: def.towns.map(t => ({...t, units: t.units.map(u => kept(t, u))}))};
}
/** What a unit's building makes for it to ride, or undefined. */
export const built = (u: Pick<TownUnit, 'rides'>): BuiltRide | undefined => u.rides && 'ridable' in u.rides ? u.rides : undefined;
/** What a unit rides that is part of itself, or undefined. */
export const saddled = (u: Pick<TownUnit, 'rides'>): {pace: number, tall: number} | undefined => u.rides && !('ridable' in u.rides) ? u.rides : undefined;

/** Whether two towns fight on sight. */
export function atWar(def: TownsDef | undefined, a: string, b: string): boolean {
  const of = (n: string) => def?.towns.find(t => t.name === n);
  const x = of(a), y = of(b);
  if (!x || !y || a === b) return false;
  return !!(x.enemies ?? [b]).includes(b) || !!(y.enemies ?? [a]).includes(a);
}

/** Seconds a town stays angry with a player once they stop, after so many killings (TownsDef forgive). */
export const angerFor = ({after, most}: {after: number, most: number}, times: number) => Math.min(most, after * 2 ** (times - 1));

// ---- Where they stand ----

export interface TownSite {
  def: number;           // which town
  x: number; z: number;  // its south-west corner
  size: number;          // cells along each side
  base: number;          // the height it is levelled to, a whole number
  front: number;         // the side its main gate is on
  forest: Cell;          // the middle of its forest
  mine: Cell;            // its gold mine
}
export interface Lay {
  height(x: number, z: number): number;
  buildable(x: number, z: number, radius: number): boolean;
  sea?: number; // its height, where there is one
}
const dice = (seed: number, salt: number) => {
  let n = 0;
  return (max: number) => (mix(seed, ++n, salt, 0x546f) >>> 0) % max;
};
/** Ground a town has to itself, as squares: its own with the slope down from it, its forest, its mine. */
const groundsOf = (def: TownsDef, x: number, z: number, half: number, forest: Cell, mine: Cell) =>
  [{x, z, r: half + apron + ease}, {...forest, r: def.wood.radius + 1}, {...mine, r: mineLand}];
const mineLand = 8;
/** Which town a seed puts where: the same for everyone who asks.
 *
 * The first two stand across the origin from each other, exactly where they
 * would with no others in the world, so a game that adds a town never moves one
 * that a saved world has begun. Each later one goes into the widest gap left
 * round the origin, on ground that is nobody else's (not another town's, nor
 * its forest's or mine's), dry, no summit, and that can be walked to from the
 * first town. Where there is none it looks all the way round and farther out,
 * and in the end settles for less.
 *
 * The first two go where the ground is least rough, and that can be the sea
 * floor. With `ashore` one that would lie there is chosen over again as the
 * later ones are, on its own side of the origin first. The others stay. */
export function townSites(def: TownsDef, seed: number, land: Lay): TownSite[] {
  const tile = Object.values(def.tilesets)[0].tileSize, size = def.size * tile, half = size / 2;
  const full = 2 * Math.PI, first = Math.min(def.towns.length, 2), out: TownSite[] = [];
  const turn = (mix(seed, 0, 0, 0x7431) >>> 0) / 2 ** 32 * full;
  const middle = (s: {x: number, z: number}) => ({x: s.x + half, z: s.z + half});
  let walk: ReturnType<typeof ways> | undefined, way: ReturnType<ReturnType<typeof ways>> | undefined;
  const deep = def.ashore && land.sea !== undefined ? land.sea - WADE : -Infinity;
  const pick = (i: number, later: boolean, home = out[0]): TownSite | undefined => {
    // The gap a later town goes into: from one town round to the next.
    let from = 0, gap = 0;
    if (later && i < first) [from, gap] = [turn + (i - 0.5) / first * full, full / first];
    else if (later) {
      const round = out.map(s => { const m = middle(s); return (Math.atan2(m.z, m.x) + full) % full; }).sort((a, b) => a - b);
      round.forEach((a, n) => {
        const wide = (n + 1 < round.length ? round[n + 1] : round[0] + full) - a;
        if (wide > gap) [from, gap] = [a, wide];
      });
    }
    if (later) way = (walk ??= ways(land, 2 * def.distance.max))(out, home);
    const taken = later ? out.flatMap(s => { const m = middle(s); return groundsOf(def, m.x, m.z, half, s.forest, s.mine); }) : [];
    const free = (at: Cell, r: number) => !taken.some(t => Math.max(Math.abs(t.x - at.x), Math.abs(t.z - at.z)) < t.r + r);
    let best: TownSite | undefined, score = -Infinity, looked = 0, high = true;
    // Only ground worth looking at closely counts towards a later town's looks, and
    // while all it has found lies high up, it looks on.
    for (let roll = 0; roll < (later ? 4096 : 48) && looked < (high ? Infinity : 48); roll++) {
      const r = dice(mix(seed, i, roll, 0x7432), 1);
      const loose = (r(1000) / 1000 - 0.5) * (roll < 24 ? 0.3 : 0.8);
      const angle = !later ? turn + (i + loose) / first * full : roll < 96 ? from + gap * (0.5 + loose) : r(1000) / 1000 * full;
      const far = def.distance.min + r(def.distance.max - def.distance.min + 1) + (later ? Math.floor(roll / 64) * tile : 0);
      const cx = Math.round(Math.cos(angle) * far), cz = Math.round(Math.sin(angle) * far);
      if (later ? !free({x: cx, z: cz}, half + apron + ease)
        : out.some(o => { const m = middle(o); return Math.max(Math.abs(m.x - cx), Math.abs(m.z - cz)) < size + 2 * (apron + ease); })) continue;
      if (later && !land.buildable(cx, cz, 0)) continue;
      // The main gate looks to the origin, where the way to the others leads.
      const front = Math.abs(cx) > Math.abs(cz) ? (cx > 0 ? 3 : 1) : (cz > 0 ? 2 : 0);
      const heights: number[] = [], dry: number[] = [];
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
        const x = cx + a * half / 2, z = cz + b * half / 2, h = land.height(x, z);
        heights.push(h);
        if (later && land.buildable(x, z, 0)) dry.push(h);
      }
      const base = Math.round(heights.reduce((a, b) => a + b, 0) / heights.length);
      const site: TownSite = {def: i, x: cx - half, z: cz - half, size, base, front, forest: {x: cx, z: cz}, mine: {x: cx, z: cz}};
      const any = !later || roll >= 3072; // past that, better there than nowhere
      // On dry land, not on what is levelled out into the sea.
      if (later && (dry.length < heights.length * (any ? 0.5 : 0.8) || base < Math.min(...dry))) continue;
      if (!any && !way!(site)) continue;
      looked++;
      const rough = Math.max(...heights) - Math.min(...heights);
      const ok = land.buildable(cx, cz, half + apron);
      // Not on a summit when there is ground about as high as the first town's.
      const climb = later ? Math.max(0, Math.abs(base - (home?.base ?? base)) - 12) : 0;
      const near = (salt: number, radius: number, room: number, not?: Cell): {at: Cell, ok: boolean} | undefined => {
        const q = dice(mix(seed, i, roll, salt), 2);
        let first: Cell | undefined;
        for (let t = 0; t < 24; t++) {
          // Never in front of the main gate, and clear of the levelled ground.
          const s = [1, 3, 2][(t + q(3)) % 3], [dx, dz] = step[(front + s) & 3];
          const out = half + apron + ease + radius + q(6), along = q(size + 1) - half;
          const at = {x: cx + dx * out + (dx ? 0 : along), z: cz + dz * out + (dz ? 0 : along)};
          if (not && Math.max(Math.abs(at.x - not.x), Math.abs(at.z - not.z)) < def.wood.radius + radius + 4) continue;
          if (!free(at, room) || later && !land.buildable(at.x, at.z, 0)) continue;
          first ??= at;
          if (land.buildable(at.x, at.z, Math.min(radius, 13))) return {at, ok: true};
        }
        if (later && !first) return undefined;
        return {at: first ?? {x: cx + half + apron + ease + radius, z: cz}, ok: false};
      };
      const forest = near(0x7433, def.wood.radius, def.wood.radius + 1);
      const mine = forest && near(0x7434, 6, mineLand, forest.at);
      if (!forest || !mine) continue;
      const value = (ok ? 100 : 0) + (forest.ok ? 20 : 0) + (mine.ok ? 20 : 0) - rough - climb;
      if (value > score) {
        // Its own ground may cut another off that could be walked to without it.
        if (!any) {
          // And its people have to get to their forest and their mine.
          const then = walk!([...out, site], home), all = {...site, forest: forest.at, mine: mine.at};
          if (!then(all, true) || out.some(s => way!(s) && !then(s))) continue;
        }
        score = value;
        best = {...site, forest: forest.at, mine: mine.at};
        high = climb > 0;
      }
      if (ok && forest.ok && mine.ok && !climb) break;
    }
    return best;
  };
  for (let i = 0; i < first; i++) {
    const site = pick(i, false);
    if (site) out.push(site);
  }
  const further = (from: number, to: number) => {
    for (let i = from; i < to; i++) {
      const site = pick(i, true);
      if (site) out.push(site);
    }
  };
  // One in the sea is chosen over again after every town there was when the game
  // first said so, and before any it has added since: none moves for another.
  const sunk = out.filter(s => s.base < deep), then = sunk.length ? def.ashore! : first;
  further(first, then);
  for (const s of sunk) out.splice(out.indexOf(s), 1);
  for (const s of sunk) out.push(pick(s.def, true, out.find(o => o.def < first)) ?? s);
  out.sort((a, b) => a.def - b.def);
  further(then, def.towns.length);
  return out;
}
/** Which of some towns can be walked to from one of them, `home` (from the
 * origin without one), looked at in steps of a few cells: over dry ground that
 * rises no more than a cell for a cell, within `reach` of the origin, with the
 * towns' own ground levelled. A town is there when the ground outside its main
 * gate is, and lies no farther above or below it than the slope between them
 * takes; with `works`, its forest and its mine too. */
function ways(land: Lay, reach: number) {
  const pace = 4, n = Math.ceil(reach / pace), wide = 2 * n + 1;
  const raw = new Float64Array(wide * wide).fill(NaN);
  const of = (x: number, z: number) => (Math.round(x / pace) + n) * wide + Math.round(z / pace) + n;
  return (towns: TownSite[], home?: TownSite) => {
    const flats = towns.map(s => ({x: s.x + s.size / 2, z: s.z + s.size / 2, r: s.size / 2 + apron, base: s.base}));
    const tall = new Float64Array(wide * wide).fill(NaN), seen = new Uint8Array(wide * wide);
    const height = (k: number) => {
      if (!Number.isNaN(tall[k])) return tall[k];
      const x = (Math.floor(k / wide) - n) * pace, z = (k % wide - n) * pace;
      if (Number.isNaN(raw[k])) raw[k] = land.buildable(x, z, 0) ? land.height(x, z) : Infinity;
      let h = raw[k];
      for (const t of flats) {
        const past = Math.max(Math.abs(x - t.x), Math.abs(z - t.z)) - t.r;
        if (past < ease) h = past <= 0 ? t.base : t.base + (land.height(x, z) - t.base) * past / ease;
      }
      return tall[k] = h;
    };
    const todo = [home ? of(home.x + home.size / 2, home.z + home.size / 2) : of(0, 0)];
    seen[todo[0]] = 1;
    while (todo.length) {
      const k = todo.pop()!, i = Math.floor(k / wide), j = k % wide;
      for (const [a, b] of step) {
        if (i + a < 0 || j + b < 0 || i + a >= wide || j + b >= wide) continue;
        const to = (i + a) * wide + j + b;
        if (seen[to] || !(Math.abs(height(to) - height(k)) <= pace)) continue;
        seen[to] = 1;
        todo.push(to);
      }
    }
    const there = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(z)) < reach && !!seen[of(x, z)];
    return (s: TownSite, works = false) => {
      const out = s.size / 2 + apron + ease, x = s.x + s.size / 2 + step[s.front][0] * out, z = s.z + s.size / 2 + step[s.front][1] * out;
      return there(x, z) && Math.abs(land.height(x, z) - s.base) <= ease && (!works || there(s.forest.x, s.forest.z) && there(s.mine.x, s.mine.z));
    };
  };
}
/** Trees of a town's forest: one or none in every three by three cells of it,
 * with a cell free all round, so there is always a way through. */
export function treeAt(def: TownsDef, site: TownSite, seed: number, x: number, z: number): number | undefined {
  const r = def.wood.radius, dx = x - site.forest.x, dz = z - site.forest.z;
  if (dx * dx + dz * dz > r * r) return undefined;
  const gx = Math.floor(x / 3), gz = Math.floor(z / 3), roll = mix(seed, gx, gz, 0x7435) >>> 0;
  if (roll % 10 === 0 || x - gx * 3 !== (roll >>> 4) % 2 || z - gz * 3 !== (roll >>> 5) % 2) return undefined;
  return def.wood.trees[(roll >>> 8) % def.wood.trees.length];
}

/** Deposits lie in patches just outside the walls, on the two sides without a gate: cells along a side for each patch, and most in one. */
const patchAlong = 15, patchMost = 15;
/** The deposits round a town, and which kind each is (TownsDef deposits). They
 * go by the site alone, so whatever order the town was built in they lie where they did,
 * and on ground that has always been kept clear round it. good: whether somebody can stand there, and all round it. */
export function depositsAt(def: TownsDef, site: TownSite, seed: number, good: (x: number, z: number) => boolean): (Cell & {kind: number})[] {
  const kinds = def.deposits ?? [], out: (Cell & {kind: number})[] = [];
  if (!kinds.length) return out;
  const lots = [1, 3].flatMap(turn => Array.from({length: Math.floor(site.size / patchAlong)}, (_, n) => ({s: (site.front + turn) & 3, n})))
    .map(l => ({...l, roll: mix(seed, l.s, l.n, 0x743a) >>> 0, cells: patchCells(site, seed, l.s, l.n).filter(c => good(c.x, c.z))}))
    .sort((a, b) => a.roll - b.roll);
  // The first with room for all a patch may hold comes before one with less: how many a game asks for moves nothing.
  for (const [kind, d] of kinds.entries()) {
    const best = lots.reduce((n, l, i) => l.cells.length > lots[n].cells.length ? i : n, 0);
    const [lot] = lots.splice(best, 1);
    out.push(...lot.cells.slice(0, d.count).map(c => ({...c, kind})));
  }
  return out;
}
/** One in every three by three cells, with a cell free all round, in a seeded order. */
function patchCells(site: TownSite, seed: number, s: number, n: number): Cell[] {
  const [dx, dz] = step[s];
  return Array.from({length: patchMost}, (_, i) => {
    const roll = mix(seed, s * 64 + n, i, 0x743b) >>> 0;
    const along = n * patchAlong + (i % 5) * 3 + roll % 2, off = apron + 1 + Math.floor(i / 5) * 3 + (roll >>> 1) % 2;
    const x = dx ? (dx > 0 ? site.x + site.size - 1 + off : site.x - off) : site.x + along;
    const z = dz ? (dz > 0 ? site.z + site.size - 1 + off : site.z - off) : site.z + along;
    return {x, z, roll: roll >>> 2};
  }).sort((a, b) => a.roll - b.roll).map(({x, z}) => ({x, z}));
}
/** What the ground under a work costs (TownsDef land). */
export function landOf(def: TownsDef, work: Work): Stock {
  if (work.kind === 'road') return plus({}, def.land?.road ?? {}, work.cells!.length);
  const s = def.structures[work.structure];
  return plus({}, def.land?.plot ?? {}, s.width * s.depth);
}

// ---- The plan ----

/** A legacy layout alias is still the same gate for traversal and defense. */
export const isTownGate = (def:TownsDef, structure:string|undefined):boolean =>
  !!def.ring && !!structure && (structure === def.ring.gate || structure === def.legacyStructures?.[def.ring.gate]);

/** The pieces of a town's wall to look out from, in the order they are manned,
 * and which way is out: each gate first, then whatever else has a way up of its
 * own. stands: whether a work is in use. Past the gates only pieces joined to
 * one all along the wall, since the way in to them is through it. */
export function wallWatch(def: TownsDef, plan: Pick<TownPlan, 'works'>, stands: (work: number) => boolean): {work: number, out: Cell}[] {
  if (!def.ring?.watch) return [];
  const pieces = plan.works.flatMap((w, work) => {
    if (!w.ring || !stands(work)) return [];
    const p = def.structures[w.structure], odd = w.turns & 1, [x, z] = step[side(2, w.turns)];
    return [{work, out: {x, z}, gate: isTownGate(def,w.structure), up: climbs(p), x0: w.tx, z0: w.tz, x1: w.tx + (odd ? p.depth : p.width), z1: w.tz + (odd ? p.width : p.depth)}];
  });
  const joined = pieces.filter(p => p.gate);
  for (const a of joined) for (const b of pieces) {
    const x = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), z = Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0);
    if (x >= 0 && z >= 0 && x + z > 0 && !joined.includes(b)) joined.push(b);
  }
  return joined.filter(p => p.up).sort((a, b) => +b.gate - +a.gate || a.work - b.work).map(({work, out}) => ({work, out}));
}

/** Where a cell of an unturned plot, w by d, lands once the plot is turned. */
export function turned(x: number, z: number, w: number, d: number, turns: number): Cell {
  switch (turns & 3) {
    case 0: return {x, z};
    case 1: return {x: d - 1 - z, z: x};
    case 2: return {x: w - 1 - x, z: d - 1 - z};
    default: return {x: z, z: w - 1 - x};
  }
}

/** by: where its wood and gold come from, in the town's own cells. past: the
 * former orders a town was laid out by before the game had this one. What it
 * had by then lies where it did, and what the order has that the town lacks
 * comes next, on ground that is still free. */
export function planTown(def: TownsDef, seed: number, front: number, by: Partial<Record<Resource, Cell>> = {}, past: Stage[] = []): TownPlan {
  const stages = [...past.map(p => ({order: def.former![p.order], until: p.until})), {order: def.order, until: Infinity}];
  for (let roll = 0; roll < 64; roll++) {
    const on = mix(seed, roll, front, 0x7436), first = draw(def, on, front, roll > 48, by, [{order: stages[0].order, until: Infinity}]);
    if (first) return past.length ? draw(def, on, front, roll > 48, by, stages)! : first;
  }
  throw new RangeError('World pack towns: no room for every building in ' + def.size + ' by ' + def.size + ' tiles');
}

function draw(def: TownsDef, seed: number, front: number, anyFit: boolean, by: Partial<Record<Resource, Cell>>,
    stages: {order: string[], until: number}[]): TownPlan | undefined {
  const n = def.size, tile = Object.values(def.tilesets)[0].tileSize, r = dice(seed, 3);
  const at = (x: number, z: number) => z * n + x;
  const inside = (x: number, z: number) => x >= 0 && z >= 0 && x < n && z < n;
  const FREE = 0, SHUT = 1, YARD = 2; // YARD: next to a building: a road may cross it, a building may not
  const grid = new Uint8Array(n * n);
  const works: Work[] = [], ring: Work[] = [];
  const gates: {out: Cell, in: Cell, side: number, tx: number, tz: number}[] = [];
  let salt = 0;
  const seedOf = () => mix(seed, ++salt, works.length, 0x7437);
  const plot = (structure: string, turns: number) => {
    const p = def.structures[structure], odd = turns & 1;
    return {w: odd ? p.depth : p.width, d: odd ? p.width : p.depth};
  };

  // The wall: a gate in the front and one in the back, the other sides whole,
  // each side filled with runs in a seeded order.
  if (def.ring) {
    const width = (s: string) => def.structures[s].width;
    const fill = (left: number, gate: boolean): string[] | undefined => {
      if (left === 0) return gate ? undefined : [];
      if (left < 0) return undefined;
      const options = [...new Set([...def.ring!.runs, ...(gate ? [def.ring!.gate] : [])])];
      for (let i = options.length - 1; i > 0; i--) { const j = r(i + 1); [options[i], options[j]] = [options[j], options[i]]; }
      for (const o of options) {
        const rest = fill(left - width(o), gate && o !== def.ring!.gate);
        if (rest) return [o, ...rest];
      }
      return undefined;
    };
    const pieces: Work[][] = [];
    for (let k = 0; k < 4; k++) {
      const s = (front + k) & 3, gated = k === 0 || k === 2, list = fill(n - 2, gated);
      if (!list) return undefined;
      // Outside is side 2 of a structure; this many turns bring it round to s.
      const turns = [0, 1, 2, 3].find(t => side(2, t) === s)!;
      let along = 1;
      const run: Work[] = [];
      for (const name of list) {
        const {w, d} = plot(name, turns), long = def.structures[name].width;
        const tx = s === 2 || s === 0 ? along : s === 1 ? n - w : 0, tz = s === 1 || s === 3 ? along : s === 0 ? n - d : 0;
        run.push({kind: 'building', name: 'ring', structure: name, seed: seedOf(), tx, tz, turns, ring: true});
        for (let x = tx - 1; x <= tx + w; x++) for (let z = tz - 1; z <= tz + d; z++) if (inside(x, z)) {
          const own = x >= tx && z >= tz && x < tx + w && z < tz + d;
          grid[at(x, z)] = own ? SHUT : grid[at(x, z)] || YARD;
        }
        if (name === def.ring!.gate) {
          const p = def.structures[name], column = p.openings[0].at ?? 0;
          const cell = (cx: number, cz: number) => { const c = turned(cx, cz, p.width * tile, p.depth * tile, turns); return {x: tx * tile + c.x, z: tz * tile + c.z}; };
          const mid = column * tile + tile / 2;
          const inner = cell(mid, p.depth * tile - 1), [dx, dz] = step[(s + 2) & 3];
          gates.push({side: s, out: cell(mid, 0), in: {x: inner.x + dx * (tile / 2), z: inner.z + dz * (tile / 2)},
            tx: Math.floor((inner.x + dx) / tile), tz: Math.floor((inner.z + dz) / tile)});
          const last = gates[gates.length - 1];
          last.out = {x: last.out.x - dx * 3, z: last.out.z - dz * 3};
        }
        along += long;
      }
      pieces.push(run);
      const [cx, cz] = [[0, 0], [n - 1, 0], [n - 1, n - 1], [0, n - 1]][[2, 1, 0, 3].indexOf(s)];
      // The corner after side s going round: its open ends face the two runs.
      const turnsOf = cx === 0 ? (cz === 0 ? 0 : 3) : cz === 0 ? 1 : 2;
      pieces.push([{kind: 'building', name: 'ring', structure: def.ring.corner, seed: seedOf(), tx: cx, tz: cz, turns: turnsOf, ring: true}]);
      grid[at(cx, cz)] = SHUT;
    }
    // Outward from the front gate, a piece to the left, a piece to the right.
    const middle = (w: Work) => {
      const {w: a, d: b} = plot(w.structure, w.turns);
      return {x: w.tx + a / 2, z: w.tz + b / 2};
    };
    const all = pieces.flat(), home = middle(all.find(w => w.structure === def.ring!.gate && w.turns === [0, 1, 2, 3].find(t => side(2, t) === front))!);
    // Distance along the ring: over the front side, then up the others.
    const away = (w: Work) => {
      const m = middle(w), [fx, fz] = step[front], c = n / 2;
      const depth = c - ((m.x - c) * fx + (m.z - c) * fz), cross = fx ? m.z - home.z : m.x - home.x;
      const edge = c - (fx ? home.z - c : home.x - c) * Math.sign(cross || 1);
      return depth < 1.6 ? Math.abs(cross) : depth < n - 1.6 ? edge + depth : edge + n + Math.abs(c - Math.abs((fx ? m.z : m.x) - c));
    };
    ring.push(...all.sort((a, b) => away(a) - away(b)));
  }
  gates.sort((a, b) => (a.side === front ? 0 : 1) - (b.side === front ? 0 : 1));

  // Roads. A tile is road from the middle out: four cells square, with an arm
  // four wide to every road or door beside it.
  const road = new Map<number, Set<number>>(); // tile to the sides its arms go to
  const layRoad = (tiles: number[], door?: {tile: number, side: number}) => {
    const cells: Cell[] = [];
    const wide = roadWide(def), arm = (x: number, z: number, s: number) => {
      const has = road.get(at(x, z))!;
      if (has.has(s)) return;
      has.add(s);
      for (let i = 1; i <= wide; i++) {
        const [cx, cz] = s === 0 ? [i, tile - 1] : s === 2 ? [i, 0] : s === 1 ? [tile - 1, i] : [0, i];
        cells.push({x: x * tile + cx, z: z * tile + cz});
      }
    };
    tiles.forEach((t, i) => {
      const x = t % n, z = Math.floor(t / n);
      if (!road.has(t)) {
        road.set(t, new Set());
        for (let a = 1; a <= wide; a++) for (let b = 1; b <= wide; b++) cells.push({x: x * tile + a, z: z * tile + b});
      }
      if (i) {
        const p = tiles[i - 1], s = step.findIndex(([dx, dz]) => at(p % n + dx, Math.floor(p / n) + dz) === t && inside(p % n + dx, Math.floor(p / n) + dz));
        arm(p % n, Math.floor(p / n), s);
        arm(x, z, (s + 2) & 3);
      }
    });
    if (door) arm(door.tile % n, Math.floor(door.tile / n), door.side);
    if (cells.length) works.push({kind: 'road', name: 'road', structure: '', seed: 0, tx: 0, tz: 0, turns: 0, cells});
  };
  /** The way from a tile to the nearest road over free ground, the road end first. */
  const wayFrom = (tx: number, tz: number, shut: (x: number, z: number) => boolean): number[] | undefined => {
    if (road.has(at(tx, tz))) return [at(tx, tz)];
    const back = new Map<number, number>([[at(tx, tz), -1]]);
    const queue = [at(tx, tz)];
    for (let i = 0; i < queue.length; i++) {
      const t = queue[i], x = t % n, z = Math.floor(t / n);
      if (road.has(t)) {
        const path = [t];
        for (let b = back.get(t)!; b >= 0; b = back.get(b)!) path.push(b);
        return path;
      }
      const first = mix(seed, x, z, 9) & 3;
      for (let k = 0; k < 4; k++) {
        const [dx, dz] = step[(first + k) & 3], u = at(x + dx, z + dz);
        if (!inside(x + dx, z + dz) || back.has(u) || grid[u] === SHUT || shut(x + dx, z + dz)) continue;
        back.set(u, t);
        queue.push(u);
      }
    }
    return undefined;
  };

  const c = (n - 1) / 2;
  /** The tile a building would be nearest to: the middle, or inside the gate its loads come in at, or the front one to watch over. */
  const wish = (b: TownBuilding): Cell => {
    if (b.watch) return gates[0] ? {x: gates[0].tx, z: gates[0].tz} : {x: c + step[front][0] * c * 0.6, z: c + step[front][1] * c * 0.6};
    const from = b.takes && by[b.takes[0]];
    if (!from) return {x: c, z: c};
    const off = (at: Cell) => Math.hypot(at.x - from.x, at.z - from.z);
    const gate = [...gates].sort((a, b) => off(a.out) - off(b.out))[0], edge = (v: number) => Math.max(0, Math.min(n - 1, Math.floor(v / tile)));
    return gate ? {x: gate.tx, z: gate.tz} : {x: edge(from.x), z: edge(from.z)};
  };
  const settle = (name: string): boolean => {
    const b = def.buildings[name], p = def.structures[b.structure], first = !road.size, near = wish(b);
    type Lot = {tx: number, tz: number, turns: number, door: number, score: number};
    const lots: Lot[] = [];
    for (let turns = 0; turns < 4; turns++) {
      const {w, d} = plot(b.structure, turns);
      // The hall looks to the main gate.
      if (first && side(2, turns) !== front) continue;
      const door = p.openings[0].at ?? r(p.width);
      for (let tz = 0; tz + d <= n; tz++) for (let tx = 0; tx + w <= n; tx++) {
        let clear = true;
        for (let x = tx; x < tx + w && clear; x++) for (let z = tz; z < tz + d; z++) if (grid[at(x, z)] !== FREE || road.has(at(x, z))) { clear = false; break; }
        if (!clear) continue;
        const off = Math.hypot(tx + (w - 1) / 2 - near.x, tz + (d - 1) / 2 - near.z);
        lots.push({tx, tz, turns, door, score: off + r(first ? 2 : 5)});
      }
    }
    lots.sort((a, b) => a.score - b.score);
    for (const lot of lots.slice(0, 200)) {
      const {w, d} = plot(b.structure, lot.turns), s = side(2, lot.turns), [dx, dz] = step[s];
      const t = turned(lot.door, 0, p.width, p.depth, lot.turns), ex = lot.tx + t.x + dx, ez = lot.tz + t.z + dz;
      if (!inside(ex, ez) || grid[at(ex, ez)] === SHUT) continue;
      const shut = (x: number, z: number) => x >= lot.tx && z >= lot.tz && x < lot.tx + w && z < lot.tz + d;
      const path = first ? [at(ex, ez)] : wayFrom(ex, ez, shut);
      if (!path) continue;
      // Both gates must still have their way to the road.
      const kept = new Set(path);
      if (gates.some(g => !kept.has(at(g.tx, g.tz)) && !open(g.tx, g.tz, at(ex, ez), shut))) continue;
      layRoad(path, {tile: at(ex, ez), side: (s + 2) & 3});
      for (let x = lot.tx - 1; x <= lot.tx + w; x++) for (let z = lot.tz - 1; z <= lot.tz + d; z++) if (inside(x, z))
        grid[at(x, z)] = shut(x, z) ? SHUT : grid[at(x, z)] || YARD;
      works.push({kind: 'building', name, structure: b.structure, seed: seedOf(), tx: lot.tx, tz: lot.tz, turns: lot.turns,
        door: lot.door, front: {x: ex * tile + tile / 2, z: ez * tile + tile / 2}});
      return true;
    }
    return false;
  };
  /** Whether one tile can reach another over ground nothing is planned on. */
  const open = (x: number, z: number, to: number, shut: (x: number, z: number) => boolean) => {
    const seen = new Set([at(x, z)]), queue = [at(x, z)];
    for (let i = 0; i < queue.length; i++) {
      if (queue[i] === to) return true;
      const a = queue[i] % n, b = Math.floor(queue[i] / n);
      for (const [dx, dz] of step) {
        const u = at(a + dx, b + dz);
        if (inside(a + dx, b + dz) && !seen.has(u) && grid[u] !== SHUT && !shut(a + dx, b + dz)) { seen.add(u); queue.push(u); }
      }
    }
    return false;
  };
  const wall = () => {
    const w = ring.shift();
    if (!w) return;
    if (w.structure === def.ring!.gate) {
      const g = gates.find(g => side(2, w.turns) === g.side)!;
      const path = wayFrom(g.tx, g.tz, () => false);
      if (path) layRoad(path, {tile: at(g.tx, g.tz), side: g.side});
      w.front = {x: g.tx * tile + tile / 2, z: g.tz * tile + tile / 2};
    }
    works.push(w);
  };
  const done: string[] = [];
  for (const [k, {order, until}] of stages.entries()) {
    const had = [...done], todo = order.filter(name => { const i = had.indexOf(name); if (i >= 0) had.splice(i, 1); return i < 0; });
    for (const name of todo) {
      if (works.length >= until) break;
      if (name === 'ring') wall();
      // A town that stands goes without what there is no room left for, and without what that would be needed for.
      else if (k && def.buildings[name].needs?.some(n => !done.includes(n))) continue;
      else if (!settle(name)) { if (k || anyFit) continue; return undefined; }
      done.push(name);
    }
    while (ring.length && works.length < until) { wall(); done.push('ring'); }
  }
  // The hall's own piece of road comes after it: nothing stands before the hall.
  const hall = works.findIndex(w => w.name === def.hall);
  if (hall > 0) works.unshift(...works.splice(hall, 1));
  const [fx, fz] = step[front], mid = n * tile / 2;
  return {size: n * tile, works, gates: gates.map(({out, in: i, side}) => ({out, in: i, side})),
    muster: gates[0]?.in ?? {x: mid + fx * mid * 0.6, z: mid + fz * mid * 0.6},
    late: Object.keys(def.buildings).filter(name => !stages[0].order.includes(name))};
}

// ---- The blocks of one work ----

export interface Raised {
  cubes: Cube[];         // in the town's cells, y up from its ground, in the order they are placed
  spots: Spot[];         // its destinations (mason.ts), in the town's cells
  stations: Spot[];      // and its places to work at, by kind
  tops?: Spot[];         // and where its ways up end, of a building
}
/** Whether the blocks of a game's towns need holding up (BlockDef strength). */
export const weighty = (def: TownsDef) => Object.values(def.blocks ?? {}).some(b => b.strength !== undefined);
/** What a block of a town costs, how many blows it takes and what it can bear:
 * its own numbers, or those of the object it is painted over. */
export function blockOf(def: TownsDef, town: number, id: number): Stock & {hits: number, strength: number, bears: boolean} {
  const from = Object.entries(def.towns[town].paint ?? {}).find(([, to]) => to === id)?.[0];
  const b = def.blocks[id] ?? (from === undefined ? undefined : def.blocks[from]) ?? {};
  return {...stock(b), hits: b.hits ?? 1, strength: b.strength ?? maxStrength, bears: b.bears ?? true};
}
/** How wide a town's streets are, and its roads outside. */
export const roadWide = (def: TownsDef): number => Object.values(def.tilesets)[0].tileSize - 2;
/** The surface of all its roads, inside its walls and out. */
export const surfaceOf = (def: TownsDef, town: number): number => def.towns[town].paint?.[def.road] ?? def.road;
/** Along one course of a work, tile by tile, there and back (cells of the town). */
export function along(tile: number, a: {x: number, z: number}, b: {x: number, z: number}): number {
  const strip = (c: {z: number}) => Math.floor(c.z / tile);
  const column = (c: {x: number, z: number}) => { const x = Math.floor(c.x / tile); return strip(c) & 1 ? -x : x; };
  return strip(a) - strip(b) || column(a) - column(b) || a.z - b.z || a.x - b.x;
}
/** A stepped-back structure's new walls may sit in a different place than
 * the lower walls. Do not lay a blueprint workers will never be able to finish.
 * The planned floor is on ground, or on vertical footing down to ground; for a
 * cellar the lowest floor is on the excavation's ground instead. */
export function supportsBlueprint(def: TownsDef, town: number, b: Blueprint, shapeOf: ShapeOf): boolean {
  const paint = def.towns[town].paint ?? {}, columns = new Map<string, Piece[]>(), all: Piece[] = [];
  const ground = b.cubes.reduce((y, c) => Math.min(y, c.y), 0);
  for (const c of b.cubes) {
    const id = paint[c.id] ?? c.id, {lo, hi, beam} = spanAt(c, shapeOf(id)!), {strength, bears} = blockOf(def, town, id);
    const p: Piece = {x: c.x, z: c.z, lo, hi, strength, bears, there: true, ...(beam === undefined ? {} : {ways: beam})};
    const key = c.x + ',' + c.z, list = columns.get(key);
    if (list) list.push(p); else columns.set(key, [p]);
    all.push(p);
  }
  const support = new Support((x, z) => columns.get(x + ',' + z) ?? [], () => ground);
  return all.every(p => support.stands(p));
}
/** Where a basement wall's ceiling itself is the ground floor, its exposed
 * stone top is a floor cap, not a second overlapping slab. This also retains
 * the physical floor's top as the plan's native-terrain seam coordinate. */
export function cellarFloorCaps(def: TownsDef, plan: StructurePlan, b: Blueprint): Blueprint {
  const floor = def.tilesets[plan.tileset].floor, cap = def.grades?.floorCaps?.[floor], foot = def.grades?.footing ?? def.outposts?.footing;
  if (!plan.basement || cap === undefined || foot === undefined) return b;
  const there = new Set(b.cubes.filter(c => c.y === 0).map(c => c.x + ',' + c.z));
  return {...b, cubes: b.cubes.map(c => c.id === foot && c.y === -1 && !there.has(c.x + ',' + c.z) ? {...c, id: cap} : c)};
}
/** Every block of a work, from the ground up: a course at a time, the floors
 * before what stands on them, and along each course tile by tile. */
// Pure data-pack definitions are stable for a server lifetime. Keep a small
// cache of exact layouts of buildings out in the country (not world geometry),
// so the reservation and later construction commit reuse the same blueprint. The
// ones that came to nothing are kept apart, so they never evict one of those.
const LAYOUTS = 64;
const layouts = new WeakMap<TownsDef, WeakMap<ShapeOf, {laid: Map<string, Blueprint>, none: Set<string>}>>();
export function raise(...args: Parameters<typeof seekingRaise>): Raised | undefined { return finish(seekingRaise(...args)); }
export function* seekingRaise(def: TownsDef, town: number, work: Work, shapeOf: ShapeOf, excavate = false): Seeking<Raised | undefined> {
  const paint = def.towns[town].paint ?? {}, tile = Object.values(def.tilesets)[0].tileSize;
  if (work.kind === 'road')
    return {cubes: work.cells!.map((c, i) => ({id: surfaceOf(def, town), x: c.x, y: work.ys?.[i] ?? 0, z: c.z, turns: 0})), spots: [], stations: []};
  const made = yield* seekingLayout(def, town, work, shapeOf, excavate);
  if (!made) return undefined;
  const b = made.blueprint;
  const put = <T extends Cell>(c: T): T => {
    const t = turned(c.x, c.z, b.width, b.depth, work.turns);
    return {...c, x: work.tx * tile + t.x, z: work.tz * tile + t.z};
  };
  const cubes = b.cubes.map(c => ({...put(c), id: paint[c.id] ?? c.id, turns: (c.turns + work.turns) & 3}));
  const floor = (c: Cube) => shapeOf(c.id)!.shape === 'floor' ? 0 : 1;
  cubes.sort((a, b) => a.y - b.y || floor(a) - floor(b) || along(tile, a, b));
  return {cubes, spots: b.spots.map(put), stations: b.stations.map(put), tops: b.ways.map(w => put(w.to))};
}
/** Whether a building out in the country can go up as its lot has it: there is a layout for just that seed, and all of it stands.
 * Whatever plan it has: any with rooms may come to nothing. raise() takes the very same layout afterwards, so what is asked here
 * holds then. It takes the first there is even if that would not stand, for the sake of those begun before anybody asked. */
export function* seekingStands(def: TownsDef, town: number, work: Work, shapeOf: ShapeOf): Seeking<boolean> {
  const asked = seekingLayout(def, town, work, shapeOf, true);
  let step = asked.next();
  // One floor of a few tiles is laid out in a few milliseconds, mostly at the first try. That takes no turn of its own, so such a
  // building goes up no later than it did before anybody asked. Any larger one waits its turn from the first try on: that may take a second.
  const free = !step.done && slight(def, work.structure);
  if (free) step = asked.next();
  while (!step.done) { yield step.value; step = asked.next(); }
  const made = step.value, stands = !!made && (made.checked || supportsBlueprint(def, town, made.blueprint, shapeOf));
  if (free && !stands) yield -3000; // but never two in one turn that come to nothing
  return stands;
}
/** Whether trying a layout of a plan costs next to nothing: one floor of at most four tiles, with nothing below it. */
const slight = (def: TownsDef, structure: string): boolean => {
  const {width, depth, basement, levels} = def.structures[structure];
  return levels.length === 1 && !levels[0].footprints && !basement && width * depth <= 4 && !Object.values(def.compactStructures ?? {}).includes(structure);
};
/** Whether finding a plan's layout may take a great many tries: a cellar, a level smaller than what it stands on, or rooms it must have on more than one. */
export const intricate = (plan: StructurePlan): boolean => !!plan.basement || plan.levels.some(l => l.footprints) || plan.levels.filter(l => l.rooms?.length).length > 1;
/** The layout a building has, by its seed. checked: whether only one that stands will do. */
function* seekingLayout(def: TownsDef, town: number, work: Work, shapeOf: ShapeOf, excavate: boolean): Seeking<{blueprint: Blueprint, checked: boolean} | undefined> {
  const plan = def.structures[work.structure];
  const openings = work.door === undefined ? plan.openings : plan.openings.map((o, i) => i ? o : {...o, at: work.door});
  // Legacy levelled town plans keep their original ground-only layout. Country lots carry a saved foundation and may excavate.
  const terrace = plan.levels.some(l => l.footprints), authored = {...plan, basement: excavate ? plan.basement : undefined, openings};
  const checked = terrace || !!authored.basement || Object.values(def.compactStructures??{}).includes(work.structure);
  let shapes = layouts.get(def); if (!shapes) layouts.set(def, shapes = new WeakMap());
  let known = shapes.get(shapeOf); if (!known) shapes.set(shapeOf, known = {laid: new Map(), none: new Set()});
  const {laid, none} = known, kept = checked || excavate, key = kept ? JSON.stringify([town,work.structure,work.seed,work.door,work.turns,work.tx,work.tz,excavate]) : '';
  if (none.has(key)) return undefined;
  let raw = laid.get(key);
  if (raw) { laid.delete(key); laid.set(key, raw); }
  else {
    raw = checked ? yield* seekingBlueprint(def.tilesets[plan.tileset], authored, work.seed, shapeOf, 128,
      b => supportsBlueprint(def, town, cellarFloorCaps(def, authored, b), shapeOf))
      : yield* seekingBlueprint(def.tilesets[plan.tileset], authored, work.seed, shapeOf, 64);
    if (kept) {
      const all = raw ? laid : none;
      if (all.size >= LAYOUTS) all.delete(all.keys().next().value!);
      if (raw) laid.set(key, raw); else none.add(key);
    }
  }
  return raw && {blueprint: cellarFloorCaps(def, authored, raw), checked};
}
