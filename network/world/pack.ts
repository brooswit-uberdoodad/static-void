// A game's world data pack, checked once when the module loads. The game
// supplies it at build time (STATIC_VOID_WORLD in build.sh); the engine's
// Samples~/WorldSurvey/World.json is the default. It holds data only: seeds,
// terrain shape, placement rules, building tilesets, NPC spawn lists, rival
// camps and towns. The generators stay here.
import {type Rule} from './structures';
import {checkTileset, expandTile, type Tileset} from './building';
import {checkTower, type ShapeOf} from './tower';
import {checkCallings, checkCamps, type Calling, type CampDef} from './camps';
import {checkRidables, type RidablesDef} from './ridables';
import {checkTowns, type TownsDef} from './towns';
import {biomes, landVersion, type Biome} from './land';
import {farGrid, maxView} from './horizon';
import {checkSpawnList, checkSpawnPoints, type SpawnList, type SpawnPoint} from './spawns';

export interface StructureDef {
  id: number;            // stable: seeds derive from it, so renaming keeps the world
  name: string;
  root?: boolean;        // placed on its own; others appear only as children
  radius: number;
  oneIn?: number;
  minHeight?: number;
  maxHeight?: number;
  maxSlope?: number;
  landmark?: {min: number, max: number};
  flatten?: boolean;     // level the ground under the footprint
  // Retired structure placement: keep its terrain footprint and seeded spacing, with no geometry or inhabitants.
  groundOnly?: 'raw' | 'cell' | 'reserve';
  object?: number;       // one catalog object at the anchor
  objects?: number[];    // or one of these, picked by the placement's seed
  build?: {tileset: string, width: number, depth: number};  // or a WFC building
  // or a tower of WFC storeys linked by staircases (tower.ts); needs flatten
  tower?: {tileset: string, width: number, depth: number, storeys: number};
  children?: {structure: string, x: number, z: number, turns?: number}[];
  biomes?: Biome[];      // coastal land only (land.ts): where it may stand; any dry ground without
  spawns?: SpawnPoint[]; // NPC spawn points in the structure's own cells (spawns.ts)
}
/** A landscape a pack opts into (land.ts). Seeds it doesn't name keep the
 * rolling ground they had, so a game adds new worlds beside its old ones. */
export interface TerrainProfile {
  name: 'coast-to-summit';
  version: number;       // land.ts landVersion: a new shape is a new version
  seeds?: number[];      // of the pack's seeds; all of them without
  view?: {default: number, max: number};  // cells of distant land (horizon.ts)
}
/** Added to the number of a seed whose land is left as it is under the towns (towns.ts natural), for all that asks which world it is:
 * the same number without it is the world with levelled towns it always was. Beyond every number a pack can list. */
export const NATURAL = 2 ** 32;
export interface WorldPack {
  format: 1;
  seeds: number[];       // a room starts on the first; switching moves to the next
  // The list as it was when rooms kept only a place in it (index.ts roomSeed).
  // Give it when the list changes on a server that has such rooms, and never
  // change it after: it is that old list, not the last one.
  formerSeeds?: number[];
  // The databases that also have the playtest room (index.ts PLAYTEST), which
  // nobody hosts and which clears itself away after use: the public identity of
  // each, 64 hex digits as SpacetimeDB prints it. The same module refuses the
  // room in every other database, and everywhere if this is missing or empty.
  playtest?: string[];
  // Rolling ground of one kind; a profile puts a landscape on some or all seeds.
  // steep: how much the ground may rise over a cell's run before nobody can
  // stand on it (1 is 45 degrees). Walkers slide down steeper ground, can't go up
  // it and find ways round it (walk.ts Slopes). Any ground will do without.
  terrain: {amplitude: number, scale: number, steep?: number, profile?: TerrainProfile};
  spawn?: {clear?: number};
  tilesets: Record<string, Tileset>;
  structures: StructureDef[];
  spawnLists?: Record<string, SpawnList>;  // named weighted lists that spawn points roll from
  camps?: CampDef[];     // groups of NPCs that send out waves and fight each other (camps.ts)
  ridables?: RidablesDef;  // mounts and artifacts anybody may ride (ridables.ts)
  towns?: TownsDef;      // factions that found, build and fight for a town each (towns.ts)
  // The blocks that a usable item raises (usables.ts raise): one a cell high, and a ramp. Only in a world with towns.
  conjured?: {block: number, ramp: number};
  callings?: Calling[];  // whom a usable item calls to fight beside its user (usables.ts call, called.ts)
  usables?: unknown[];   // what is used from a quick slot, and artifacts (usables.ts checkUsables)
}
export interface Compiled {
  pack: WorldPack;
  roots: Rule[];
  byId: Map<number, StructureDef>;
  keepOut: number;
  largest: number;
}

export function compile(pack: WorldPack, known: (id: number) => boolean, shapeOf: ShapeOf = () => undefined,
    solid: (id: number) => boolean = () => false, narrow = solid): Compiled {
  const fail = (why: string): never => { throw new RangeError('World pack: ' + why); };
  if (pack?.format !== 1) fail('format must be 1');
  if (!Array.isArray(pack.seeds) || !pack.seeds.length || pack.seeds.length > 64 ||
      pack.seeds.some(s => !Number.isInteger(s) || s < 0 || s > 0xffffffff)) fail('seeds must be 1..64 integers in 0..2^32-1');
  if (pack.formerSeeds !== undefined && (!Array.isArray(pack.formerSeeds) || !pack.formerSeeds.length ||
      pack.formerSeeds.some(s => !pack.seeds.includes(s)))) fail('formerSeeds must be some of the seeds');
  if (pack.playtest !== undefined && (!Array.isArray(pack.playtest) || pack.playtest.length > 16 ||
      pack.playtest.some(d => typeof d !== 'string' || !/^[0-9a-f]{64}$/.test(d)) || new Set(pack.playtest).size !== pack.playtest.length))
    fail('playtest must be at most 16 different database identities, 64 lowercase hex digits each');
  const {amplitude, scale, steep} = pack.terrain ?? ({} as WorldPack['terrain']);
  if (!(Number.isFinite(amplitude) && amplitude >= 0 && amplitude <= 64 && Number.isFinite(scale) && scale >= 1 && scale <= 4096))
    fail('terrain needs amplitude 0..64 and scale 1..4096');
  if (steep !== undefined && !(Number.isFinite(steep) && steep >= 0.5 && steep <= 8)) fail('terrain.steep must be 0.5..8');
  const profile = pack.terrain.profile;
  if (profile !== undefined) {
    if (profile?.name !== 'coast-to-summit' || profile.version !== landVersion)
      fail('terrain.profile must be coast-to-summit version ' + landVersion);
    if (profile.seeds !== undefined && (!Array.isArray(profile.seeds) || !profile.seeds.length ||
        profile.seeds.some(s => !pack.seeds.includes(s)))) fail('terrain.profile.seeds must be some of the seeds');
    // People may be standing on one of those: its ground can't change under them.
    if (pack.formerSeeds?.some(s => profile.seeds?.includes(s) ?? true)) fail('terrain.profile must leave the formerSeeds as they are');
    const view = profile.view;
    if (view !== undefined && !(Number.isInteger(view.default) && Number.isInteger(view.max) && view.default >= 0 &&
        view.default <= view.max && view.max <= maxView && view.default % farGrid === 0 && view.max % farGrid === 0))
      fail('terrain.profile.view needs multiples of ' + farGrid + ', default up to max up to ' + maxView);
  }
  if (pack.conjured !== undefined) {
    const {block, ramp} = pack.conjured ?? {}, whole = shapeOf(block);
    if (!pack.towns) fail('conjured needs towns');
    if (whole?.shape !== 'block' || whole.height !== 1 || whole.ledge || whole.beam || shapeOf(ramp)?.shape !== 'ramp')
      fail('conjured needs a block that is 1 high and a ramp');
  }
  const keepOut = pack.spawn?.clear ?? 4;
  if (!Number.isInteger(keepOut) || keepOut < 0 || keepOut > 64) fail('spawn.clear must be 0..64');
  for (const [name, set] of Object.entries(pack.tilesets ?? {})) checkTileset(name, set, known);
  const lists = pack.spawnLists ?? {};
  if (typeof lists !== 'object' || Array.isArray(lists)) fail('spawnLists must be an object of named lists');
  for (const [name, list] of Object.entries(lists)) checkSpawnList(name, list);

  const byName = new Map<string, StructureDef>();
  const byId = new Map<number, StructureDef>();
  for (const s of pack.structures ?? []) {
    if (typeof s.name !== 'string' || byName.has(s.name) || !Number.isInteger(s.id) || byId.has(s.id))
      fail('structure names and ids must be unique');
    byName.set(s.name, s);
    byId.set(s.id, s);
    const shapes = [s.object !== undefined, s.objects !== undefined, s.build !== undefined, s.tower !== undefined].filter(Boolean).length;
    if (shapes > 1) fail(s.name + ' has more than one of object, objects, build and tower');
    if (s.groundOnly !== undefined) {
      if (!['raw', 'cell', 'reserve'].includes(s.groundOnly) || shapes || s.spawns?.length) fail(s.name + ' groundOnly cannot contain geometry or spawns');
      if ((s.groundOnly !== 'reserve') !== !!s.flatten) fail(s.name + ' groundOnly raw/cell must flatten and reserve must not');
    }
    for (const id of s.object !== undefined ? [s.object] : s.objects ?? []) {
      if (!known(id)) fail(s.name + ' uses unknown object ' + id);
      if (shapeOf(id)) fail(s.name + ' places cube object ' + id + ' on the terrain; cube objects are for towers');
    }
    if (s.objects && !s.objects.length) fail(s.name + ' has an empty objects list');
    if (s.build) {
      const set = pack.tilesets?.[s.build.tileset];
      if (!set) fail(s.name + ' names a missing tileset');
      const {width, depth} = s.build;
      if (![width, depth].every(n => Number.isInteger(n) && n >= 1 && n <= 16)) fail(s.name + ' build size must be 1..16 tiles');
      const reach = Math.floor(Math.max(width, depth) * set!.tileSize / 2);
      if (s.radius < reach) fail(s.name + ' radius ' + s.radius + ' is smaller than its building (' + reach + ')');
      for (const t of set!.tiles) for (const o of expandTile(set!, t).objects)
        if (shapeOf(o.id)) fail(s.name + ' builds with cube object ' + o.id + '; cube objects are for towers');
      const {floor} = set!;
      if (floor !== undefined && set!.storeyHeight === undefined) {
        if (shapeOf(floor)?.shape !== 'floor') fail(s.name + ' lays its floor with ' + floor + ', which is no floor object');
        if (!s.flatten) fail(s.name + ' must flatten: a laid floor needs level ground');
        // The ground starts to ease back at the radius, so level under the whole
        // of the outermost cells takes one more.
        if (s.radius <= reach) fail(s.name + ' radius ' + s.radius + ' leaves the edge of its laid floor on a slope (' + (reach + 1) + ' keeps it level)');
      }
    }
    if (s.tower) {
      const set = pack.tilesets?.[s.tower.tileset];
      if (!set) fail(s.name + ' names a missing tileset');
      if (set!.storeyHeight === undefined) fail(s.name + ' needs a tower tileset (storeyHeight)');
      if (!s.flatten) fail(s.name + ' must flatten: a tower stands on level ground');
      const {width, depth, storeys} = s.tower;
      checkTower(s.name, set!, width, depth, storeys, shapeOf);
      // One cell of level ground all round, so walking in and out stays flat.
      const reach = Math.floor(Math.max(width, depth) * set!.tileSize / 2) + 1;
      if (s.radius < reach) fail(s.name + ' radius ' + s.radius + ' is smaller than its tower and a cell around it (' + reach + ')');
    } else if (s.build && pack.tilesets?.[s.build.tileset]?.storeyHeight !== undefined) {
      fail(s.name + ' builds from a tower tileset; use tower');
    }
    if (s.biomes !== undefined && (!Array.isArray(s.biomes) || !s.biomes.length || s.biomes.some(b => !biomes.includes(b))))
      fail(s.name + ' names an unknown biome');
    if (s.spawns !== undefined) checkSpawnPoints(s.name, s.radius, s.spawns, lists);
    if (s.landmark && s.landmark.min - s.radius <= keepOut) fail(s.name + ' landmark sits inside the spawn clearing');
  }
  if (pack.camps !== undefined) checkCamps(pack.camps, byName);
  if (pack.callings !== undefined) checkCallings(pack.callings);
  if (pack.ridables !== undefined) checkRidables(pack.ridables, !!pack.towns);
  if (pack.towns !== undefined) {
    checkTowns(pack.towns, known, shapeOf, solid, narrow, pack.ridables?.kinds);
    const {natural} = pack.towns;
    if (natural !== undefined) {
      if (!Array.isArray(natural.seeds) || !natural.seeds.length || natural.seeds.some(s => !pack.seeds.includes(s))) fail('towns natural seeds must be some of the seeds');
      // This list is only for rooms begun from now on: one in use stays on the ground it has, whatever its seed is (index.ts roomNatural).
      // A room that kept only its place in the list finds its seed by the old one. Every such room is from before profiles, so none is on a seed with one.
      if (!pack.formerSeeds && pack.seeds.some(s => !profile || !(profile.seeds?.includes(s) ?? true))) fail('towns natural needs formerSeeds, the list as it was before');
      if (!pack.towns.grades || !pack.towns.outposts?.grows) fail('towns natural takes grades and outposts that grow');
    }
    for (const t of pack.towns.towns) if (pack.camps?.some(c => c.name === t.name)) fail('a town and a camp are both named ' + t.name);
  }
  // Rules share objects for shared children, as structures.ts expects.
  const rules = new Map<string, Rule>();
  const rule = (s: StructureDef): Rule => {
    let r = rules.get(s.name);
    if (r) return r;
    r = {id: s.id, radius: s.radius, oneIn: s.oneIn, minHeight: s.minHeight, maxHeight: s.maxHeight,
      maxSlope: s.maxSlope, landmark: s.landmark, biomes: s.biomes?.map(b => biomes.indexOf(b)),
      level: !!(s.flatten || s.build || s.tower)};
    rules.set(s.name, r);
    r.children = (s.children ?? []).map(c => {
      const child = byName.get(c.structure);
      if (!child) fail(s.name + ' has a missing child ' + c.structure);
      if (s.groundOnly && !child!.groundOnly) fail(s.name + ' groundOnly requires groundOnly children');
      return {rule: rule(child!), x: c.x, z: c.z, turns: c.turns};
    });
    return r;
  };
  const roots = (pack.structures ?? []).filter(s => s.root).map(rule);
  if (!roots.length) fail('needs at least one root structure');
  const largest = Math.max(...[...byId.values()].map(s => s.radius));
  return {pack, roots, byId, keepOut, largest};
}
