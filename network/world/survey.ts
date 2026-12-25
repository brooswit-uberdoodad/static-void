// The world a room explores: the game's data pack (worlddata, written by
// build.sh) run through the engine's generators. Terrain comes from the room's
// seed; structures are placed by structures.ts plan(); a structure that builds
// is laid out by building.ts from its tileset. No settings, positions or
// recipes come from clients.
import { PerlinTerrain, heights, mix, type HeightField } from './terrain';
import { CoastTerrain, WADE, biomes, buildable as sound, type Biome } from './land';
import { farBorder, farPayload, farSize, farStep, type FarTile } from './horizon';
import { type Box, type Solid, UNIT, chunkOf, join, packBoxes, silhouette } from './silhouette';
import { catalog, hash } from './catalog';
import { world as data } from './worlddata';
import { type Placement, plan, transform, landmarks, stands } from './structures';
import { compile, NATURAL, type StructureDef, type WorldPack } from './pack';
import { layout, type Layout } from './building';
import { badShape, towerLayout, type BeamDef, type LedgeDef, type ShapeInfo, type Tower, type Shape } from './tower';
import { spanAt } from './mason';
import { type Span, floors } from './walk';
import { spawnsOf, type Spawn } from './spawns';
import type { Outpost } from './country';
import { type Calling, type CampDef } from './camps';
import { apron, depositsAt, ease, legacyLayout, mastered, planTown, raise, townSites, treeAt, type Lay, type Raised, type Stage, type TownPlan, type TownSite, type TownsDef } from './towns';

export const size = 32;
export const maxPlayers = 4;
export const radius = 1;
export const joinBudget = 9;
export const crossingBudget = 3;
const TOWN_STOREY = 4, TOWN_STOREYS = 4; // how a town's cubes count storeys
const blend = 3; // cells over which levelled ground eases back into the terrain

type Tile = {id:number,x:number,z:number,turns:number};
type Cube = {id:number,x:number,y:number,z:number,turns:number};
// A catalog object with a shape stands on whole cubes (towers); one without is
// a flat tile on the terrain. Their shape and height are the walking contract.
// A block may tag sides climbable (walk.ts climbFaces): "n", "e", "s" and "w"
// in its own frame, turned with it. So go the sides a ledge sticks out of a block
// and those a beam reaches (tower.ts LedgeDef, BeamDef).
type Definition = {id:number,halfX:number,halfZ:number,solidHeight:number,shape?:Shape,height?:number,climb?:string[],
  ledge?:LedgeDef,beam?:BeamDef,rgb?:number,capRgb?:number,terrainPaint?:number,boxes?:{width:number,depth:number,height:number,base:number,rgb:number}[]};
const definitions = new Map<number,Definition>((catalog.definitions as Definition[]).map(d=>[d.id,d]));
if (catalog.format!==2 || definitions.size!==catalog.definitions.length) throw Error('Invalid catalog');
for (const d of definitions.values()) {
  const why = badShape(d, id => definitions.get(id)) ?? (d.shape !== undefined && (d.halfX !== 0 || d.halfZ !== 0) ? 'shape' : undefined) ?? (d.capRgb !== undefined && d.boxes?.length ? 'floor cap boxes' : undefined);
  if (why) throw Error('Invalid catalog ' + why + ' ' + d.id);
  if (d.terrainPaint !== undefined && (d.shape !== 'floor' || !Number.isInteger(d.terrainPaint) || d.terrainPaint < 1)) throw Error('Terrain paint must be a logical floor: ' + d.id);
}
const infos = new Map<number,ShapeInfo>();
for (const {id, shape, height, climb, ledge, beam, capRgb} of definitions.values()) if (shape)
  infos.set(id, {shape, height:shape==='block' ? height! : 1, climb, ...(ledge ? {ledge} : {}), ...(beam ? {beam} : {}), ...(capRgb ? {capRgb} : {})});
export const shapeOf = (id:number) => infos.get(id);
/** A priced, persistent town-plan record that paints, rather than fills, its cell. */
export const terrainPaintOf = (id: number): number => definitions.get(id)?.terrainPaint ?? 0;
const paintStreets = (data as unknown as WorldPack).towns?.streets;
if (paintStreets?.paint) for (const kind of ['road','path'] as const)
  if (!terrainPaintOf(paintStreets[kind].surface ?? -1)) throw Error('Painted '+kind+' requires a terrain paint surface');
const world = compile(data as unknown as WorldPack, id => definitions.has(id), shapeOf, id => {
  const d = definitions.get(id);
  return !!d && !d.shape && d.solidHeight > 0;
}, id => {
  const d = definitions.get(id);
  return !!d && !d.shape && d.solidHeight > 0 && !d.halfX && !d.halfZ;
});
// A footprint and its levelling must stay inside the neighbouring chunk, so the
// 3x3 plans a chunk reads always hold every owner of its cells and vertices.
if (2 * world.largest + blend + 1 >= size) throw Error('World pack: structure radius too large for 32-cell chunks');
export const seeds = world.pack.seeds;
/** What a usable item raises (conjured.ts), in a game that has some. */
export const conjured = world.pack.conjured;
// The room for tests, in packs that name databases for one (index.ts keeps it
// apart from the others, and shut in any other database). It starts where
// alpha does, so a test sees the same ground.
export const PLAYTEST = 'playtest';
export const playtestDatabases = world.pack.playtest ?? [];
export const rooms = ['alpha', 'beta', ...(playtestDatabases.length ? [PLAYTEST] : [])];
const placeOf = (roomId:string) => roomId === PLAYTEST && rooms.includes(roomId) ? 0 : rooms.indexOf(roomId);
// How far a solid tile's footprint reaches from its own cell, over the whole
// catalog: the client computes the same from the catalog it loads.
export const reach = catalog.definitions.reduce((n, d) => d.solidHeight > 0 ? Math.max(n, d.halfX, d.halfZ) : n, 0);

/** A seed's number in the pack's list, whether or not its land is left as it is (pack.ts NATURAL). */
export const numberOf = (seed:number) => seed % NATURAL;
/** Whether the towns of a seed's world are on land left as it is. */
export const isNatural = (seed:number) => seed >= NATURAL;
export const seedAs = (number:number, natural:boolean) => natural ? number + NATURAL : number;

// A room's seed: rooms start on different seeds and step through the list.
export function seedFor(roomId:string, index:number) {
  const room = placeOf(roomId);
  if (room < 0) throw Error('Unknown survey');
  const number = seeds[(room + index) % seeds.length];
  return seedAs(number, !!towns?.natural?.seeds.includes(number));
}
// The same for a room saved when only its place in the list was kept, and all land under towns was levelled.
export function formerSeedFor(roomId:string, index:number) {
  const list = world.pack.formerSeeds ?? seeds, room = placeOf(roomId);
  if (room < 0) throw Error('Unknown survey');
  return list[(room + index) % list.length];
}

// A seed the pack's terrain profile covers has a sea and mountains (land.ts);
// any other is the rolling ground it always was, byte for byte.
const profile = world.pack.terrain.profile;
const coastal = (seed:number) => !!profile && (profile.seeds?.includes(numberOf(seed)) ?? true);
const fields = new Map<number, HeightField>();
function terrain(seed:number):HeightField {
  let f = fields.get(seed);
  if (!f) {
    f = coastal(seed) ? new CoastTerrain(numberOf(seed))
      : new PerlinTerrain(numberOf(seed), world.pack.terrain.amplitude, world.pack.terrain.scale);
    if (fields.size >= 16) fields.delete(fields.keys().next().value!);
    fields.set(seed, f);
  }
  return f;
}

/** The ground a seed generates at a whole cell, before any levelling, loaded or
 * not: its height, the sea's (-Infinity where there is none) and its biome. */
export function landAt(seed:number, x:number, z:number):{height:number, sea:number, biome:Biome} {
  const f = terrain(seed);
  if (f.sea === undefined || !f.land) return {height:f.sample(x,z), sea:-Infinity, biome:'grass'};
  const at = f.land(x,z);
  return {height:at.height, sea:f.sea, biome:biomes[at.biome]};
}
/** Whether a square of ground (radius cells each way) is dry and level enough
 * to build on. Always true on a seed without a sea. */
export const buildable = (seed:number, x:number, z:number, radius:number):boolean => sound(terrain(seed), x, z, radius);
/** How high the sea is in a seed's world, or undefined where it has none. */
export const seaOf = (seed:number):number | undefined => terrain(seed).sea;

/** How far a player on this seed sees distant land, in cells: the pack's
 * default and most. Zero where there is none to draw. */
export const viewFor = (seed:number):{default:number, max:number} =>
  coastal(seed) && profile!.view || {default:0, max:0};

// Building layouts are pure, so a small cache saves repeating them for the
// neighbouring chunks that read the same plan.
const built = new Map<string, Layout | null>();
function building(seed:number, p:Placement) {
  const key = seed + '|' + p.id + '|' + p.seed;
  if (built.has(key)) return built.get(key) ?? undefined;
  const def = world.byId.get(p.id)!.build!;
  const result = layout(world.pack.tilesets[def.tileset], def.width, def.depth, p.seed, id => {
    const d = definitions.get(id)!;
    return {halfX:d.halfX, halfZ:d.halfZ, solid:d.solidHeight>0};
  }) ?? null;
  if (built.size >= 512) built.delete(built.keys().next().value!);
  built.set(key, result);
  return result ?? undefined;
}

const towers = new Map<string, Tower | null>();
function tower(seed:number, p:Placement) {
  const key = seed + '|' + p.id + '|' + p.seed;
  if (towers.has(key)) return towers.get(key) ?? undefined;
  const def = world.byId.get(p.id)!.tower!;
  const result = towerLayout(world.pack.tilesets[def.tileset], def.width, def.depth, def.storeys, p.seed, shapeOf) ?? null;
  if (towers.size >= 64) towers.delete(towers.keys().next().value!);
  towers.set(key, result);
  return result ?? undefined;
}
// A tower stands on whole cubes, and so does a building's floor: their ground is
// levelled to a whole cell.
const groundOf = (p:Placement) => Math.round(p.height);
const floorOf = (def:StructureDef) => def.build && world.pack.tilesets[def.build.tileset].floor;

// What stands in a square of chunks, always in the same order. A plan is pure,
// and neighbouring chunks and far tiles read the same ones.
const plans = new Map<string, readonly Placement[]>();
function planned(seed:number, cx:number, cz:number):readonly Placement[] {
  const key = seed+'/'+cx+'/'+cz;
  let p = plans.get(key);
  if (!p) {
    p = plan(numberOf(seed),terrain(seed),cx,cz,size,world.roots,{maxDepth:4,maxPlacements:48,keepOut:world.keepOut});
    if (plans.size >= 4096) plans.delete(plans.keys().next().value!);
    plans.set(key, p);
  }
  return p;
}
function standing(seed:number, minX:number, minZ:number, maxX:number, maxZ:number) {
  const out:Placement[] = [];
  for (let i=minX; i<=maxX; i++) for (let j=minZ; j<=maxZ; j++) out.push(...planned(seed,i,j));
  const kept = townsOf(seed);
  return kept.length ? out.filter(p => !kept.some(t => t.keeps(p.x, p.z, p.radius))) : out;
}
// Every placement whose cells or levelling can reach chunk (cx,cz).
const placements = (seed:number, cx:number, cz:number) => standing(seed, cx-1, cz-1, cx+1, cz+1);

/** Whether a square of ground (radius cells each way) is somebody's already: a town's with all it keeps clear, that round
 * the origin where people start, or a structure's: a tower, a building, whatever levels its ground or has anybody living at it.
 * own: a town for which only its forest and its mine are. */
export function keptClear(seed:number, x:number, z:number, radius:number, own?:TownHere):boolean {
  if (Math.max(Math.abs(x), Math.abs(z)) <= world.keepOut+radius || townsOf(seed).some(t => (t.index===own?.index ? t.works : t.keeps)(x, z, radius))) return true;
  const chunk = (n:number) => Math.floor(n/size), more = radius+size;
  return standing(seed, chunk(x-more), chunk(z-more), chunk(x+more), chunk(z+more)).some(p => {
    const def = world.byId.get(p.id)!;
    return !!(def.build || def.tower || def.flatten || p.depth || def.spawns?.length) && Math.max(Math.abs(p.x-x), Math.abs(p.z-z)) <= p.radius+blend+radius;
  });
}

// Ground levelled under what asks for it, easing out over a few cells. Where two
// meet the first listed wins a tie, so the order is part of the world.
type Flat = {x:number,z:number,radius:number,height:number,ease:number};
function flatsOf(seed:number, found:readonly Placement[]):Flat[] {
  const flats:Flat[] = [];
  for (const p of found) {
    const def = world.byId.get(p.id)!;
    if (def.flatten) flats.push({x:p.x,z:p.z,radius:p.radius,height:def.groundOnly === 'cell' || def.tower || floorOf(def) !== undefined ? groundOf(p) : p.height,ease:blend});
  }
  for (const {site, natural} of townsOf(seed)) {
    const half = site.size/2, {mine} = site;
    if (!natural) flats.push({x:site.x+half-0.5,z:site.z+half-0.5,radius:half+apron,height:site.base,ease});
    flats.push({x:mine.x,z:mine.z,radius:MINE,height:terrain(seed).sample(mine.x, mine.z),ease:blend});
  }
  return flats;
}
function levelled(raw:HeightField, flats:readonly Flat[]):HeightField {
  return {sample(x,z) {
    const h = raw.sample(x,z);
    let weight = 0, target = h;
    for (const f of flats) {
      const d = Math.max(Math.abs(x-f.x), Math.abs(z-f.z));
      const w = d<=f.radius ? 1 : d<=f.radius+f.ease ? 1-(d-f.radius)/(f.ease+1) : 0;
      if (w>weight) { weight = w; target = f.height; }
    }
    return h + (target-h)*weight;
  }};
}

// The world pack's towns (towns.ts) as a seed lays them out: where each stands
// and its plan. Known before any of its chunks are loaded.
export const ridables = world.pack.ridables;
export const towns:TownsDef | undefined = world.pack.towns && mastered(world.pack.towns);
export const usables = world.pack.usables;
const tileSize = towns ? Object.values(towns.tilesets)[0].tileSize : 1;
export type TownHere = {
  index:number, name:string, site:TownSite, plan:TownPlan,
  past:readonly Stage[],                                 // the former orders it was laid out by, none for one begun by today's
  natural?:{x:number, z:number, size:number},            // on land left as it is (towns.ts natural): the square its hall was looked for in
  keeps:(x:number, z:number, radius:number) => boolean,  // ground kept clear of the seed's structures
  works:(x:number, z:number, radius:number) => boolean,  // of that its forest and its mine
  worksAt:(x:number, z:number) => readonly number[],     // the works whose tiles hold a world cell
  trees:{x:number, z:number}[],                          // its forest, nearest first
  outposts?:readonly Outpost[],                          // what it has outside it, where it has any (country.ts)
  /** How high the lowest block is that these have over a cell, there or still to come. */
  raised?(x:number, z:number):number | undefined;
  /** How high a road of theirs lies over a cell, or Infinity for its stairs. */
  paved?(x:number, z:number):number | undefined;
  deposits:{x:number, z:number, kind:number}[]};         // and what else there is to gather, nearest first (towns.ts deposits)
const laid = new Map<number, TownHere[]>();
function layOut(seed:number, site:TownSite, past:readonly Stage[]):Pick<TownHere, 'plan' | 'past' | 'worksAt'> {
  const def = isNatural(seed) ? towns! : legacyLayout(towns!), plan = planTown(def, mix(seed, site.def, 0, 0x7438)>>>0, site.front,
    {wood:{x:site.forest.x-site.x, z:site.forest.z-site.z}, gold:{x:site.mine.x-site.x, z:site.mine.z-site.z}}, [...past]), n = def.size;
  const tiles:number[][] = Array.from({length:n*n}, () => []);
  const mark = (tx:number, tz:number, i:number) => { const t = tiles[tz*n+tx]; if (!t.includes(i)) t.push(i); };
  plan.works.forEach((w, i) => {
    if (w.cells) for (const c of w.cells) mark(Math.floor(c.x/tileSize), Math.floor(c.z/tileSize), i);
    else {
      const s = def.structures[w.structure], odd = w.turns&1;
      for (let x=0; x<(odd ? s.depth : s.width); x++) for (let z=0; z<(odd ? s.width : s.depth); z++) mark(w.tx+x, w.tz+z, i);
    }
  });
  return {plan, past, worksAt:(x:number, z:number) => {
    const tx = Math.floor((x-site.x)/tileSize), tz = Math.floor((z-site.z)/tileSize);
    return tx>=0 && tz>=0 && tx<n && tz<n ? tiles[tz*n+tx] : [];
  }};
}
const older = new Map<string, TownHere>();
/** The same town as one that was begun by former orders lies (towns.ts Stage). */
export function townSince(seed:number, here:TownHere, past:readonly Stage[]):TownHere {
  if (!past.length) return here;
  const key = seed+'/'+here.index+'/'+past.map(p => p.order+'@'+p.until).join();
  let t = older.get(key);
  if (!t) {
    t = {...here, ...layOut(seed, here.site, past)};
    if (older.size >= 64) older.delete(older.keys().next().value!);
    older.set(key, t);
  }
  return t;
}
const layOf = (seed:number):Lay => ({height:(x,z) => landAt(seed,x,z).height, buildable:(x,z,r) => buildable(seed,x,z,r), sea:terrain(seed).sea});
const MINE = 3; // level ground round a mine's middle
export function townsOf(seed:number):TownHere[] {
  if (!towns) return [];
  let list = laid.get(seed);
  if (list) return list;
  const def = towns;
  list = townSites(def, seed, layOf(seed)).map(site => {
    const half = site.size/2, cx = site.x+half-0.5, cz = site.z+half-0.5, r = def.wood.radius;
    const box = (x:number, z:number, reach:number, at:{x:number, z:number}) => Math.max(Math.abs(x-at.x), Math.abs(z-at.z)) <= reach;
    const trees:{x:number, z:number}[] = [];
    for (let x=site.forest.x-r; x<=site.forest.x+r; x++) for (let z=site.forest.z-r; z<=site.forest.z+r; z++)
      if (treeAt(def, site, seed, x, z) !== undefined) trees.push({x, z});
    const far = (t:{x:number, z:number}) => (t.x-cx)**2 + (t.z-cz)**2;
    trees.sort((a, b) => far(a)-far(b) || a.x-b.x || a.z-b.z);
    // On ground as it will be, levelled for the town: dry, and no steeper anywhere round it than a step.
    const natural = isNatural(seed), ground = levelled(terrain(seed), natural ? [] : [{x:cx, z:cz, radius:half+apron, height:site.base, ease}]);
    const good = (x:number, z:number) => {
      if (!buildable(seed, x, z, 1)) return false;
      const all = [-1, 0, 1, 2].flatMap(i => [-1, 0, 1, 2].map(j => ground.sample(x+i, z+j)));
      return Math.max(...all) - Math.min(...all) <= 2;
    };
    const deposits = depositsAt(def, site, seed, good).sort((a, b) => far(a)-far(b) || a.x-b.x || a.z-b.z);
    const works = (x:number, z:number, radius:number) => box(x, z, r+radius+1, site.forest) || box(x, z, MINE+blend+radius+1, site.mine);
    return {index:site.def, name:def.towns[site.def].name, site, trees, deposits, works,
      // One on land left as it is has no plan: all it has is out in the country (country.ts settle).
      ...natural ? {natural:{x:site.x, z:site.z, size:site.size}, past:[], worksAt:() => [], plan:{size:0, works:[], gates:[], muster:{x:half, z:half}, late:[]}} : layOut(seed, site, []),
      keeps:(x:number, z:number, radius:number) => box(x, z, half+apron+ease+radius, {x:cx, z:cz}) || works(x, z, radius)};
  });
  if (laid.size >= 8) laid.delete(laid.keys().next().value!);
  laid.set(seed, list);
  return list;
}
/** The town whose ground a cell is on. */
export function townAt(seed:number, x:number, z:number):TownHere | undefined {
  return towns && townsOf(seed).find(t => x>=t.site.x && z>=t.site.z && x<t.site.x+t.site.size && z<t.site.z+t.site.size);
}
/** Every block of one work of a town, in the world, in the order they go up. */
export function raisedAt(t:TownHere, work:number):Raised | undefined {
  const w = t.plan.works[work], r = w && raise(towns!, t.index, w, shapeOf);
  if (!r) return undefined;
  const put = <T extends {x:number, y:number, z:number}>(c:T):T => ({...c, x:c.x+t.site.x, y:c.y+t.site.base, z:c.z+t.site.z});
  return {cubes:r.cubes.map(put), spots:r.spots.map(put), stations:r.stations.map(put)};
}

// ---- What stands far away ----
//
// The buildings of a seed as plain boxes (silhouette.ts), sent with the coarse
// tile they stand on: display only, like the tile. What a town has built isn't
// the seed's business; workBoxes is for whoever knows what stands (index.ts).

/** Tells one build's far tiles from another's: they show the pack and the catalog. */
export const farLook = (() => {
  let h = 0x811c9dc5;
  for (const c of 'built 1 '+hash+JSON.stringify(data)) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
  return (h>>>0).toString(36);
})();
// By level: cells to a side of the blocks buildings are made of, how far into the
// ground their feet go (coarse ground runs over and under the real one), and
// how high above it, and how thick, a thing has to be to be worth drawing.
const farBlock = [1, 1, 2], farFoot = [1, 2, 4], farLeast = [.5, 1, 2], farThin = [0, .4, 1];
// Most boxes one tile holds: the biggest stay.
export const farMost = 800;

// Blocks as a silhouette reads them: no stairs, no furnishings, no floor on the ground.
function solidsOf(cubes:Iterable<{id:number,x:number,y:number,z:number}>, base:number):Solid[] {
  const out:Solid[] = [];
  for (const {id, x, y, z} of cubes) {
    const d = definitions.get(id), rgb = d?.rgb ?? 0x808080;
    if (!d || d.terrainPaint) continue; // a saved block the game no longer has, or only a terrain material
    if (d.shape==='block' && !d.boxes?.length) out.push({x, y, z, height:d.height!, rgb});
    else if (d.shape==='floor' && y>base) out.push({x, y:y-1, z, height:1, rgb, slab:true});
  }
  return out;
}
const footed = (boxes:Box[], base:number, foot:number):Box[] =>
  boxes.map(b => b[1] <= base*UNIT ? [b[0], (base-foot)*UNIT, ...b.slice(2)] as Box : b);
const shown = new Map<string, Box[]>();
/** One placement's boxes in the world, or none for what is only scenery: a
 * building, a tower, or a site that levels its ground and what belongs to it. */
function boxesOf(seed:number, p:Placement, level:number, ground:HeightField):Box[] {
  const def = world.byId.get(p.id)!;
  if (!(def.build || def.tower || def.flatten || p.depth)) return [];
  const key = [seed, p.id, p.x, p.z, level].join();
  let boxes = shown.get(key);
  if (boxes) return boxes;
  boxes = [];
  const t = def.tower ? tower(seed, p) : undefined;
  if (t) {
    const ox = Math.floor(t.width/2), oz = Math.floor(t.depth/2), base = groundOf(p);
    boxes = footed(silhouette(solidsOf(t.cubes.map(c => ({id:c.id, y:base+c.y, ...transform(p, c.x-ox, c.z-oz)})), base), farBlock[level]), base, farFoot[level]);
  } else {
    const put = (id:number, x:number, z:number, turns:number) => {
      const y = ground.sample(x, z);
      for (const b of definitions.get(id)!.boxes ?? []) {
        if (b.base+b.height < farLeast[level] || b.height < farThin[level]) continue;
        const w = (turns&1 ? b.depth : b.width)/2, d = (turns&1 ? b.width : b.depth)/2, at = (n:number) => Math.round(n*UNIT);
        boxes!.push([at(x-w), at(y+(b.base<0 ? -farFoot[level] : b.base)), at(z-d), at(x+w), at(y+b.base+b.height), at(z+d), b.rgb]);
      }
    };
    const lay = def.build && building(seed, p);
    if (lay) for (const c of lay.cells) {
      const at = transform(p, c.x-Math.floor(lay.width/2), c.z-Math.floor(lay.depth/2));
      put(c.id, at.x, at.z, c.turns+p.turns);
    } else if (def.object !== undefined) put(def.object, p.x, p.z, p.turns);
    else if (def.objects) put(def.objects[(p.seed>>>0)%def.objects.length], p.x, p.z, p.turns);
    boxes = join(boxes.filter(b => b[3]>b[0] && b[4]>b[1] && b[5]>b[2]));
  }
  if (shown.size >= 512) shown.delete(shown.keys().next().value!);
  shown.set(key, boxes);
  return boxes;
}
const bulk = (b:Box) => (b[3]-b[0])*(b[4]-b[1])*(b[5]-b[2]);

/** One coarse tile of a seed's distant land (horizon.ts), on the ground its
 * chunks have, with the buildings on it. */
export function farTile(seed:number, tile:FarTile):string {
  const raw = terrain(seed), chunks = farSize(tile.level)/size, cx = tile.x*chunks, cz = tile.z*chunks;
  const edge = Math.ceil(farBorder*farStep(tile.level)/size)+1;
  const found = standing(seed, cx-edge, cz-edge, cx+chunks-1+edge, cz+chunks-1+edge);
  const ground = levelled(raw, flatsOf(seed, found));
  const here = (b:Box) => {
    const x = chunkOf(b[0], b[3])-cx, z = chunkOf(b[2], b[5])-cz;
    return x>=0 && z>=0 && x<chunks && z<chunks;
  };
  let boxes = found.flatMap(p => boxesOf(seed, p, tile.level, ground)).filter(here);
  if (boxes.length > farMost) boxes = boxes.sort((a, b) => bulk(b)-bulk(a)).slice(0, farMost);
  const land = raw.land && ((x:number, z:number) => ({...raw.land!(x, z), height:ground.sample(x, z)}));
  return farPayload({sea:raw.sea, land, sample:ground.sample}, numberOf(seed), tile, packBoxes(boxes, cx*size, cz*size));
}

/** What stands of one work of a town (its blocks, in the world), as a client far
 * from it draws it: '' for nothing to see. detail 1 is near, 2 far. */
export function workBoxes(seed:number, base:number, blocks:Iterable<{id:number,x:number,y:number,z:number}>, detail:1|2):string {
  const boxes = footed(silhouette(solidsOf(blocks, base), detail, false), base, farFoot[detail]);
  if (!boxes.length) return '';
  let x = Infinity, z = Infinity;
  for (const b of boxes) { x = Math.min(x, Math.floor(b[0]/UNIT)); z = Math.min(z, Math.floor(b[2]/UNIT)); }
  return JSON.stringify({format:1, seed:numberOf(seed), x, z, ...packBoxes(boxes, x, z)});
}

// kind 'wfc' is a building; kind 'tower' also gives the height of its ground
// (base) and its storeys, so a cube at height y is on storey
// floor((y - base) / storeyHeight).
export type Region = {name:string,kind:string,minX:number,minZ:number,maxX:number,maxZ:number,
  base?:number,storeys?:number,storeyHeight?:number};

// One tile per cell: clients reject a chunk with two. plan() lists every parent
// before its children, so a parent keeps a cell it shares with a child.
export function materialize(roomId:string, seed:number, cx:number, cz:number) {
  if (!rooms.includes(roomId)) throw Error('Unknown survey');
  const raw = terrain(seed);
  const tiles:Tile[] = [];
  const cubes:Cube[] = [];
  const regions:Region[] = [];
  const taken = new Set<string>(), flat = new Set<string>();
  // A column holds flat tiles or cubes, never both, but for a building's floor
  // under its own tiles: the first owner keeps it.
  const stacked = new Map<string,string>();
  const x0 = cx*size, z0 = cz*size, x1 = x0+size-1, z1 = z0+size-1;
  function emit(id:number, x:number, z:number, turns:number, owner?:string) {
    if (x<x0 || x>x1 || z<z0 || z>z1) return;
    const d = definitions.get(id);
    if (!d || d.shape) throw Error('Unknown tile');
    const column = x+','+z;
    if (flat.has(column) || taken.has(column) && stacked.get(column)!==owner) return;
    taken.add(column); flat.add(column);
    tiles.push({id,x,z,turns:turns&3});
  }
  function emitCube(id:number, x:number, y:number, z:number, turns:number, owner:string) {
    if (x<x0 || x>x1 || z<z0 || z>z1) return;
    if (!definitions.get(id)?.shape) throw Error('Unknown cube');
    const column = x+','+z, key = column+','+y;
    if (taken.has(column) && stacked.get(column)!==owner) return;
    if (taken.has(key)) return;
    taken.add(column); taken.add(key); stacked.set(column, owner);
    cubes.push({id,x,y,z,turns:turns&3});
  }
  const found = placements(seed,cx,cz);
  for (const p of found) {
    const def = world.byId.get(p.id)!;
    if (def.tower) {
      const t = tower(seed,p);
      if (!t) continue;
      const ox = Math.floor(t.width/2), oz = Math.floor(t.depth/2), base = groundOf(p);
      let minX=Infinity, minZ=Infinity, maxX=-Infinity, maxZ=-Infinity;
      for (const corner of [[0,0],[t.width-1,0],[0,t.depth-1],[t.width-1,t.depth-1]]) {
        const c = transform(p, corner[0]-ox, corner[1]-oz);
        minX=Math.min(minX,c.x); maxX=Math.max(maxX,c.x); minZ=Math.min(minZ,c.z); maxZ=Math.max(maxZ,c.z);
      }
      if (maxX>=x0 && minX<=x1 && maxZ>=z0 && minZ<=z1)
        regions.push({name:def.name,kind:'tower',minX,minZ,maxX,maxZ,base,storeys:t.storeys,storeyHeight:t.storeyHeight});
      const owner = p.id+':'+p.x+':'+p.z;
      for (const c of t.cubes) {
        const at = transform(p, c.x-ox, c.z-oz);
        emitCube(c.id, at.x, base+c.y, at.z, c.turns+p.turns, owner);
      }
    } else if (def.build) {
      const lay = building(seed,p);
      if (!lay) continue;
      const ox = Math.floor(lay.width/2), oz = Math.floor(lay.depth/2);
      let minX=Infinity, minZ=Infinity, maxX=-Infinity, maxZ=-Infinity;
      for (const corner of [[0,0],[lay.width-1,0],[0,lay.depth-1],[lay.width-1,lay.depth-1]]) {
        const c = transform(p, corner[0]-ox, corner[1]-oz);
        minX=Math.min(minX,c.x); maxX=Math.max(maxX,c.x); minZ=Math.min(minZ,c.z); maxZ=Math.max(maxZ,c.z);
      }
      if (maxX>=x0 && minX<=x1 && maxZ>=z0 && minZ<=z1)
        regions.push({name:def.name,kind:'wfc',minX,minZ,maxX,maxZ});
      const floor = floorOf(def), owner = p.id+':'+p.x+':'+p.z;
      if (floor!==undefined) for (let z=Math.max(minZ,z0); z<=Math.min(maxZ,z1); z++) for (let x=Math.max(minX,x0); x<=Math.min(maxX,x1); x++)
        emitCube(floor, x, groundOf(p), z, 0, owner);
      for (const c of lay.cells) {
        const at = transform(p, c.x-ox, c.z-oz);
        emit(c.id, at.x, at.z, c.turns+p.turns, owner);
      }
    } else if (def.object !== undefined) {
      emit(def.object, p.x, p.z, p.turns);
    } else if (def.objects) {
      emit(def.objects[(p.seed>>>0)%def.objects.length], p.x, p.z, p.turns);
    }
  }
  // Towns: level ground to build on, where their blocks may stand (what of them
  // does is not the seed's business, index.ts), and their forest and mine.
  for (const t of townsOf(seed)) {
    const {site, name} = t;
    const minX=site.x, minZ=site.z, maxX=site.x+site.size-1, maxZ=site.z+site.size-1;
    if (!t.natural && maxX>=x0 && minX<=x1 && maxZ>=z0 && minZ<=z1)
      regions.push({name,kind:'tower',minX,minZ,maxX,maxZ,base:site.base,storeys:TOWN_STOREYS,storeyHeight:TOWN_STOREY});
    const {mine} = site;
    emit(towns!.gold.mine, mine.x, mine.z, 0);
    for (const {x, z, kind} of t.deposits) emit(towns!.deposits![kind].object, x, z, mix(seed, x, z, 0x743c)&3);
    const r = towns!.wood.radius, {forest} = site;
    for (let z=Math.max(z0, forest.z-r); z<=Math.min(z1, forest.z+r); z++)
      for (let x=Math.max(x0, forest.x-r); x<=Math.min(x1, forest.x+r); x++) {
        const id = treeAt(towns!, site, seed, x, z);
        if (id !== undefined) emit(id, x, z, mix(seed, x, z, 0x7439)&3);
      }
  }
  const shaped = levelled(raw, flatsOf(seed, found));
  // Old worlds keep their exact payload: cubes appear only when there are some,
  // and the sea's level with a biome digit for every vertex only with a sea.
  return JSON.stringify({format:catalog.format,catalog:hash,roomId,seed:numberOf(seed),...steepness,...settled,...landed(seed),...clearings,cx,cz,
    heights:heights(shaped,cx,cz,size),tiles,regions,...(cubes.length ? {cubes} : {}),
    ...(raw.sea !== undefined && raw.land ? {sea:raw.sea, land:digits(raw,x0,z0)} : {})});
}
function digits(field:HeightField, x0:number, z0:number) {
  let out = '';
  for (let z=z0; z<=z0+size; z++) for (let x=x0; x<=x0+size; x++) out += field.land!(x,z).biome;
  return out;
}

// The world pack's camps (camps.ts), and where each stands on a seed: the cells
// its waves muster on, in the world, and its structure's id. The spot depends
// only on the seed, so it is known before any of its chunks are loaded.
export const camps:readonly CampDef[] = world.pack.camps ?? [];
/** Whom a usable item can call (called.ts). */
export const callings:readonly Calling[] = world.pack.callings ?? [];
export type CampSite = {camp:CampDef, structure:number, muster:{x:number, z:number}[]};
const sites = new Map<number, CampSite[]>();
export function campSites(seed:number):CampSite[] {
  let list = sites.get(seed);
  if (list) return list;
  list = [];
  const spots = camps.length ? landmarks(seed, terrain(seed), world.roots) : [];
  for (const camp of camps) {
    const p = spots.find(p => world.byId.get(p.id)!.name === camp.structure)!;
    if (stands(p, spots)) list.push({camp, structure:p.id, muster:camp.muster.map(m => transform(p, m.x, m.z))});
  }
  if (sites.size >= 16) sites.delete(sites.keys().next().value!);
  sites.set(seed, list);
  return list;
}

// How steep the ground may be, as a chunk carries it: after the seed, so the
// start of a payload says all it was made by but its place (reconcile). A world
// that sets none has the payload it always had.
const steepness:{steep?:number} = world.pack.terrain.steep === undefined ? {} : {steep:world.pack.terrain.steep};
// How many towns lie on it, said the same way once there are more than the two
// that a chunk without it was made with: another one levels ground and plants a forest.
const settled:{towns?:number} = (towns?.towns.length ?? 0) > 2 ? {towns:towns!.towns.length} : {};
// A retired placement changes the visible chunk even when its catalogue and terrain have not changed.
// Omit the marker for packs without ground-only reservations, preserving their existing chunk stamp.
const clearings = (() => {
  const rules = world.pack.structures.filter(s => s.groundOnly);
  if (!rules.length) return {};
  let h = 0x811c9dc5;
  for (const c of JSON.stringify(rules)) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
  return {clearings:(h>>>0).toString(36)};
})();
// And whether the pack's `ashore` (towns.ts) took one of them out of the sea on
// this seed: a chunk made before it did levels the sea floor for it. And whether
// the land under them is left as it is.
const moved = new Map<number, {ashore?:number}>();
function landed(seed:number):{natural?:1, ashore?:number} {
  return isNatural(seed) ? {natural:1, ...ashored(seed)} : ashored(seed);
}
function ashored(seed:number):{ashore?:number} {
  if (!towns?.ashore || terrain(seed).sea === undefined) return {};
  let m = moved.get(seed);
  if (!m) {
    const before = townSites({...towns, towns:towns.towns.slice(0,2), ashore:undefined}, seed, layOf(seed)), now = townsOf(seed);
    m = before.some((s, i) => s.x !== now[i].site.x || s.z !== now[i].site.z) ? {ashore:towns.ashore} : {};
    if (moved.size >= 16) moved.clear();
    moved.set(seed, m);
  }
  return m;
}
// What the payload of every chunk of a room starts with: all it was made by but its place.
const stamps = new Map<string, string>();
function stampOf(roomId:string, seed:number):string {
  const key = seed+'/'+roomId;
  let s = stamps.get(key);
  if (!s) {
    s = JSON.stringify({format:catalog.format,catalog:hash,roomId,seed:numberOf(seed),...steepness,...settled,...landed(seed),...clearings}).slice(0,-1) + ',"cx":';
    if (stamps.size >= 16) stamps.clear();
    stamps.set(key, s);
  }
  return s;
}
/** Whether this world has ground nobody can stand on for its slope. */
export const hasSlopes = steepness.steep !== undefined;

export type Position = {roomId:string, x:number, z:number};
export function windowFor(p:Position) {
  const rows = [];
  const x = Math.floor(p.x / size), z = Math.floor(p.z / size);
  for (let cz=z-radius; cz<=z+radius; ++cz)
    for (let cx=x-radius; cx<=x+radius; ++cx)
      rows.push({key:p.roomId+':'+cx+':'+cz,cx,cz});
  return rows;
}

type Payload = {format:number,catalog:string,cx:number,cz:number,heights:number[],tiles:Tile[],cubes?:Cube[],regions:Region[],sea?:number,steep?:number};
function parse(payload:string):Payload {
  const chunk=JSON.parse(payload) as Payload;
  if(chunk.format!==catalog.format || chunk.catalog!==hash) throw Error('Collision contract mismatch');
  return chunk;
}

/** A chunk row's payload, to be read by this build. One kept from before a
 * publish that changed what it is made by can't be: a room keeps those until somebody
 * joins it or crosses a chunk edge (reconcile), and until then its ground is
 * read as this build makes it from the same seed. */
export function currentPayload(row:Chunk, seed:number):string {
  if (row.payload.startsWith(stampOf(row.roomId, seed))) return row.payload;
  const key = seed+'/'+row.key;
  let made = remade.get(key);
  if (!made) {
    const [cx, cz] = row.key.slice(row.roomId.length+1).split(':').map(Number);
    made = materialize(row.roomId, seed, cx, cz);
    if (remade.size >= 128) remade.delete(remade.keys().next().value!);
    remade.set(key, made);
  }
  return made;
}
const remade = new Map<string, string>();

// The cell grid's view of a chunk, for everything that moves a cell at a
// time (creatures, rules, cardinal steps): flat tiles, and a tower's blocks
// as one-cell footprints whatever storey they are on.
export function tilesOf(payload:string):Tile[] {
  const chunk=parse(payload);
  const blocks=(chunk.cubes ?? []).filter(c=>definitions.get(c.id)!.shape==='block')
    .map(c=>({id:c.id,x:c.x,z:c.z,turns:0}));
  return blocks.length ? chunk.tiles.concat(blocks) : chunk.tiles;
}

export function blocked(payload:string,x:number,z:number) {
  return solid(tilesOf(payload),x,z) || waterOf(payload).has(x+','+z);
}

// Cells of a chunk under water too deep to stand in, as "x,z". A cell's middle
// is a vertex, so its depth is that vertex's. Empty in a world without a sea.
const waters = new Map<string, Set<string>>();
export function waterOf(payload:string):Set<string> {
  let cells = waters.get(payload);
  if (cells) return cells;
  cells = new Set();
  const chunk = parse(payload);
  if (chunk.sea !== undefined)
    for (let z=0; z<size; z++) for (let x=0; x<size; x++)
      if (chunk.heights[z*(size+1)+x] < chunk.sea - WADE) cells.add((chunk.cx*size+x)+','+(chunk.cz*size+z));
  if (waters.size >= 64) waters.delete(waters.keys().next().value!);
  waters.set(payload, cells);
  return cells;
}

// Every cell nobody can walk on in this chunk payload, as "x,z": those under
// a solid tile, and deep water. Walking
// asks about a few cells per tick, so each payload is read once.
const solids = new Map<string, Set<string>>();
export function solidCells(payload:string):Set<string> {
  let cells = solids.get(payload);
  if (cells) return cells;
  cells = new Set(waterOf(payload));
  for (const p of parse(payload).tiles) {
    const d = definitions.get(p.id)!;
    if (!(d.solidHeight > 0)) continue;
    const rotated = (p.turns&1)!==0, hx = rotated?d.halfZ:d.halfX, hz = rotated?d.halfX:d.halfZ;
    for (let x=p.x-hx; x<=p.x+hx; x++) for (let z=p.z-hz; z<=p.z+hz; z++) cells.add(x+','+z);
  }
  if (solids.size >= 64) solids.delete(solids.keys().next().value!);
  solids.set(payload, cells);
  return cells;
}

// What arrows need from a chunk payload (arrow.ts): the terrain's height at
// each of the chunk's (size+1) by (size+1) cell corners, as the client draws
// it (StreamedWorld.TryHeight), and how tall solid tiles stand over each cell
// they cover, as "x,z"; and the open cells too steep to stand on (walk.ts
// Slopes): either triangle the square from there to the next cells east and north
// is drawn as rises more than the chunk says it may. The client works them out the
// same way, in floats (StreamedWorld.Slope). Read once per payload, like solidCells.
/** Whether a square of ground is steeper than limit, a rise over a run: its
 * corners' heights, split from the first to the far one as the client draws it
 * (StreamedWorld.Surface, TryGround). C# copy: StaticVoidWalk.TooSteep. */
export function tooSteep(corner:number, east:number, north:number, far:number, limit:number) {
  const rise = (dx:number, dz:number) => dx*dx + dz*dz > limit*limit;
  return rise(east-corner, far-east) || rise(far-north, north-corner);
}
export type Surface = {cx:number, cz:number, heights:number[], walls:Map<string, number>, steep:Set<string>};
const surfaces = new Map<string, Surface>();
export function surfaceOf(payload:string):Surface {
  let s = surfaces.get(payload);
  if (s) return s;
  const chunk = parse(payload);
  s = {cx:chunk.cx, cz:chunk.cz, heights:chunk.heights, walls:new Map(), steep:new Set()};
  for (const p of chunk.tiles) {
    const d = definitions.get(p.id)!;
    if (d.shape || !(d.solidHeight > 0)) continue;
    const rotated = (p.turns&1)!==0, hx = rotated?d.halfZ:d.halfX, hz = rotated?d.halfX:d.halfZ;
    for (let x=p.x-hx; x<=p.x+hx; x++) for (let z=p.z-hz; z<=p.z+hz; z++) {
      const key = x+','+z;
      s.walls.set(key, Math.max(s.walls.get(key) ?? 0, d.solidHeight));
    }
  }
  if (chunk.steep !== undefined) {
    const at = (i:number) => Math.fround(chunk.heights[i]);
    const level = chunk.regions.filter(r => r.kind==='tower');
    for (let j=0; j<size; j++) for (let i=0; i<size; i++) {
      const n = j*(size+1)+i, x = s.cx*size+i, z = s.cz*size+j;
      if (tooSteep(at(n), at(n+1), at(n+size+1), at(n+size+2), chunk.steep) && !level.some(r => x>=r.minX && x<=r.maxX && z>=r.minZ && z<=r.maxZ)) s.steep.add(x+','+z);
    }
  }
  if (surfaces.size >= 64) surfaces.delete(surfaces.keys().next().value!);
  surfaces.set(payload, s);
  return s;
}
/** A surface's terrain height at a whole cell of its chunk. */
export function heightAt(s:Surface, x:number, z:number):number {
  return s.heights[(z - s.cz*size)*(size+1) + (x - s.cx*size)];
}

/** The ground at a cell of its chunk, as walkers take it (walk.ts Slopes). */
export function gradeAt(s:Surface, x:number, z:number) {
  return {y:Math.fround(heightAt(s, x, z)), steep:s.steep.size > 0 && s.steep.has(x+','+z)};
}

export function solid(tiles:Tile[],x:number,z:number) {
  return tiles.some(p=>{
    const d=definitions.get(p.id)!;
    if (d.shape) return d.shape==='block' && p.x===x && p.z===z;
    const rotated=(p.turns&1)!==0;
    return d.solidHeight>0 && Math.abs(x-p.x)<=(rotated?d.halfZ:d.halfX)
      && Math.abs(z-p.z)<=(rotated?d.halfX:d.halfZ);
  });
}

// What standing on cubes needs from a chunk payload (walk.ts Columns): the
// towers over it and, for each cell holding cubes, their spans from the
// bottom up. Read once per payload, like solidCells.
// trees: its cells with a tree a town could fell (towns.ts), as "x,z".
export type Towers = {regions:Region[], spans:Map<string,Span[]>, trees:Set<string>};
const columns = new Map<string, Towers>();
export function towersOf(payload:string):Towers {
  let t = columns.get(payload);
  if (t) return t;
  const chunk = parse(payload);
  t = {regions:(chunk.regions ?? []).filter(r=>r.kind==='tower'), spans:new Map(),
    trees:new Set(chunk.tiles.filter(p=>towns?.wood.trees.includes(p.id)).map(p=>p.x+','+p.z))};
  for (const c of chunk.cubes ?? []) {
    const key = c.x+','+c.z;
    let list = t.spans.get(key);
    if (!list) t.spans.set(key, list = []);
    list.push(spanOf(c));
  }
  if (columns.size >= 64) columns.delete(columns.keys().next().value!);
  columns.set(payload, t);
  return t;
}

/** The heights a body can stand at on cell (x, z) of a chunk payload, lowest
 * first, if the cell is inside a tower (walk.ts floors); undefined on open
 * terrain, where things stand on the ground as before. */
export function floorsAt(payload:string, x:number, z:number):number[] | undefined {
  const t = towersOf(payload);
  const r = t.regions.find(r => x>=r.minX && x<=r.maxX && z>=r.minZ && z<=r.maxZ);
  return r ? floors({base:r.base!, spans:t.spans.get(x+','+z) ?? []}, x, z) : undefined;
}

// The part of a cube column one placed object fills.
export const spanOf = (c:Cube):Span => spanAt(c, infos.get(c.id)!);

export type Chunk = {key:string,roomId:string,payload:string};
export function reconcile(roomId:string, seed:number, players:Iterable<Position>, current:Iterable<Chunk>, budget:number) {
  const wanted = new Map<string,{cx:number,cz:number}>();
  for (const player of players) if (player.roomId===roomId)
    for (const c of windowFor(player)) wanted.set(c.key,c);
  const remove:string[] = [];
  // A chunk kept from before a publish that changed the room's seed, the catalog,
  // how steep its ground may be or which towns stand where on it is made again; that doesn't count against the caller's budget.
  let stale = 0;
  const stamp = stampOf(roomId, seed);
  for (const c of current) {
    if (c.roomId!==roomId) continue;
    const old = !c.payload.startsWith(stamp);
    if (old && wanted.has(c.key)) stale++;
    if (old || !wanted.delete(c.key)) remove.push(c.key);
  }
  if (wanted.size - stale > budget) throw Error('Generation budget exceeded');
  const add:Chunk[] = [];
  for (const [key,{cx,cz}] of wanted)
    add.push({key,roomId,payload:materialize(roomId,seed,cx,cz)});
  return {remove,add};
}

// NPCs the world pack's spawn lists put in chunk (cx,cz): every spawn point of
// every structure placed nearby whose cell is in this chunk, rolled from the
// room's seed, the structure instance and the point (spawns.ts). One owner per
// point, so a spawn appears once whichever chunks are loaded and in what order.
// A point that lands on a solid tile spawns nothing; neither does one inside
// the origin's clearing, where players start. A caller that has just made this
// chunk's payload may pass it, to save making it again.
// Cells an NPC can't stand on: solid tiles, and a tower's blocks on any
// storey (as the cell grid sees them, tilesOf), so no spawn lands in a wall;
// and ground too steep to stay on.
function standingBlocked(payload:string):Set<string> {
  const cells = solidCells(payload);
  const blocks = (parse(payload).cubes ?? []).filter(c => definitions.get(c.id)!.shape==='block');
  const {steep} = surfaceOf(payload);
  if (!blocks.length && !steep.size) return cells;
  const all = new Set([...cells, ...steep]);
  for (const c of blocks) all.add(c.x+','+c.z);
  return all;
}

export function spawnsIn(roomId:string, seed:number, cx:number, cz:number, payload?:string):Spawn[] {
  if (!rooms.includes(roomId)) throw Error('Unknown survey');
  const lists = world.pack.spawnLists ?? {};
  const x0 = cx*size, z0 = cz*size;
  const owned = (c:{x:number,z:number}) => c.x>=x0 && c.x<x0+size && c.z>=z0 && c.z<z0+size;
  const out:Spawn[] = [];
  for (const p of placements(seed,cx,cz)) {
    const points = world.byId.get(p.id)!.spawns;
    if (!points?.length) continue;
    for (const s of spawnsOf(seed, p, points, lists, (x,z) => transform(p,x,z)))
      if (owned(s) && Math.max(Math.abs(s.x),Math.abs(s.z)) > world.keepOut) out.push(s);
  }
  if (!out.length) return out;
  // Solid cells around this chunk: its own tiles and any footprint reaching in.
  const payloads = new Map<string,Set<string>>();
  if (payload !== undefined) payloads.set(cx+','+cz, standingBlocked(payload));
  const solidAt = (x:number, z:number) => {
    for (let i=Math.floor((x-reach)/size); i<=Math.floor((x+reach)/size); i++)
      for (let j=Math.floor((z-reach)/size); j<=Math.floor((z+reach)/size); j++) {
        const key = i+','+j;
        if (!payloads.has(key)) payloads.set(key, standingBlocked(materialize(roomId,seed,i,j)));
        if (payloads.get(key)!.has(x+','+z)) return true;
      }
    return false;
  };
  // Two points on one cell: the first planned (a parent before its children) keeps it.
  const taken = new Set<string>();
  return out.filter(s => {
    const key = s.x+','+s.z;
    if (taken.has(key) || solidAt(s.x,s.z)) return false;
    taken.add(key);
    return true;
  });
}

// The land an AI walks where nobody has a chunk loaded: the same payload a
// player there would be sent, read once and kept, for as many chunks as two
// towns and the way between them take.
export type Land = {solid:Set<string>, towers:Towers, surface:Surface};
const lands = new Map<string, Land>();
export function landChunk(roomId:string, seed:number, cx:number, cz:number):Land {
  const key = seed+':'+cx+':'+cz;
  let l = lands.get(key);
  if (!l) {
    const payload = materialize(roomId, seed, cx, cz);
    l = {solid:solidCells(payload), towers:towersOf(payload), surface:surfaceOf(payload)};
    if (lands.size >= 512) lands.delete(lands.keys().next().value!);
    lands.set(key, l);
  }
  return l;
}
/** Whether that is ready to be read. */
export const landKnown = (seed:number, cx:number, cz:number) => lands.has(seed+':'+cx+':'+cz);
