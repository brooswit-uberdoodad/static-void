// The world a room explores: the game's data pack (worlddata, written by
// build.sh) run through the engine's generators. Terrain comes from the room's
// seed; structures are placed by structures.ts plan(); a structure that builds
// is laid out by building.ts from its tileset. No settings, positions or
// recipes come from clients.
import { PerlinTerrain, heights, type HeightField } from './terrain';
import { CoastTerrain, WADE, biomes, buildable as sound, type Biome } from './land';
import { farPayload, type FarTile } from './horizon';
import { catalog, hash } from './catalog';
import { world as data } from './worlddata';
import { type Placement, plan, transform, landmarks, stands } from './structures';
import { compile, type WorldPack } from './pack';
import { layout, type Layout } from './building';
import { towerLayout, type Tower, type Shape } from './tower';
import { type Span, SLAB, floors, climbFaces } from './walk';
import { spawnsOf, type Spawn } from './spawns';
import { type CampDef } from './camps';

export const size = 32;
export const maxPlayers = 4;
export const radius = 1;
export const joinBudget = 9;
export const crossingBudget = 3;
export const rooms = ['alpha', 'beta'];
const blend = 3; // cells over which levelled ground eases back into the terrain

type Tile = {id:number,x:number,z:number,turns:number};
type Cube = {id:number,x:number,y:number,z:number,turns:number};
// A catalog object with a shape stands on whole cubes (towers); one without is
// a flat tile on the terrain. Their shape and height are the walking contract.
// A block may tag sides climbable (walk.ts climbFaces): "n", "e", "s" and "w"
// in its own frame, turned with it.
type Definition = {id:number,halfX:number,halfZ:number,solidHeight:number,shape?:Shape,height?:number,climb?:string[]};
const definitions = new Map<number,Definition>((catalog.definitions as Definition[]).map(d=>[d.id,d]));
if (catalog.format!==2 || definitions.size!==catalog.definitions.length) throw Error('Invalid catalog');
for (const d of definitions.values()) if (d.shape !== undefined &&
    (!['block','floor','ramp'].includes(d.shape) || d.halfX !== 0 || d.halfZ !== 0 ||
     (d.shape === 'block' && !(Number.isInteger(d.height) && d.height! >= 1 && d.height! <= 8))))
  throw Error('Invalid catalog shape ' + d.id);
for (const d of definitions.values()) if (d.climb !== undefined &&
    (d.shape !== 'block' || !Array.isArray(d.climb) || d.climb.length < 1 || d.climb.length > 4 ||
     new Set(d.climb).size !== d.climb.length || !d.climb.every(side => ['n','e','s','w'].includes(side))))
  throw Error('Invalid catalog climb ' + d.id);
const shapeOf = (id:number) => {
  const d = definitions.get(id);
  return d?.shape ? {shape:d.shape, height:d.shape==='block' ? d.height! : 1} : undefined;
};
const world = compile(data as unknown as WorldPack, id => definitions.has(id), shapeOf);
// A footprint and its levelling must stay inside the neighbouring chunk, so the
// 3x3 plans a chunk reads always hold every owner of its cells and vertices.
if (2 * world.largest + blend + 1 >= size) throw Error('World pack: structure radius too large for 32-cell chunks');
export const seeds = world.pack.seeds;
// How far a solid tile's footprint reaches from its own cell, over the whole
// catalog: the client computes the same from the catalog it loads.
export const reach = catalog.definitions.reduce((n, d) => d.solidHeight > 0 ? Math.max(n, d.halfX, d.halfZ) : n, 0);

// A room's seed: rooms start on different seeds and step through the list.
export function seedFor(roomId:string, index:number) {
  const room = rooms.indexOf(roomId);
  if (room < 0) throw Error('Unknown survey');
  return seeds[(room + index) % seeds.length];
}
// The same for a room saved when only its place in the list was kept.
export function formerSeedFor(roomId:string, index:number) {
  const list = world.pack.formerSeeds ?? seeds, room = rooms.indexOf(roomId);
  if (room < 0) throw Error('Unknown survey');
  return list[(room + index) % list.length];
}

// A seed the pack's terrain profile covers has a sea and mountains (land.ts);
// any other is the rolling ground it always was, byte for byte.
const profile = world.pack.terrain.profile;
const coastal = (seed:number) => !!profile && (profile.seeds?.includes(seed) ?? true);
const fields = new Map<number, HeightField>();
function terrain(seed:number):HeightField {
  let f = fields.get(seed);
  if (!f) {
    f = coastal(seed) ? new CoastTerrain(seed)
      : new PerlinTerrain(seed, world.pack.terrain.amplitude, world.pack.terrain.scale);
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

/** How far a player on this seed sees distant land, in cells: the pack's
 * default and most. Zero where there is none to draw. */
export const viewFor = (seed:number):{default:number, max:number} =>
  coastal(seed) && profile!.view || {default:0, max:0};
/** One coarse tile of a seed's distant land (horizon.ts). */
export const farTile = (seed:number, tile:FarTile):string => farPayload(terrain(seed), seed, tile);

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
// A tower stands on whole cubes, so its ground is levelled to a whole cell.
const groundOf = (p:Placement) => Math.round(p.height);

// Every placement whose cells or levelling can reach chunk (cx,cz).
function placements(seed:number, cx:number, cz:number) {
  const field = terrain(seed);
  const out:Placement[] = [];
  for (let i=cx-1; i<=cx+1; i++) for (let j=cz-1; j<=cz+1; j++)
    out.push(...plan(seed,field,i,j,size,world.roots,{maxDepth:4,maxPlacements:48,keepOut:world.keepOut}));
  return out;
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
  const flats:{x:number,z:number,radius:number,height:number}[] = [];
  const taken = new Set<string>();
  // A column holds flat tiles or cubes, never both: the first owner keeps it.
  const stacked = new Map<string,string>();
  const x0 = cx*size, z0 = cz*size, x1 = x0+size-1, z1 = z0+size-1;
  function emit(id:number, x:number, z:number, turns:number) {
    if (x<x0 || x>x1 || z<z0 || z>z1) return;
    const d = definitions.get(id);
    if (!d || d.shape) throw Error('Unknown tile');
    if (taken.has(x+','+z)) return;
    taken.add(x+','+z);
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
  for (const p of placements(seed,cx,cz)) {
    const def = world.byId.get(p.id)!;
    if (def.flatten) flats.push({x:p.x,z:p.z,radius:p.radius,height:def.tower ? groundOf(p) : p.height});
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
      for (const c of lay.cells) {
        const at = transform(p, c.x-ox, c.z-oz);
        emit(c.id, at.x, at.z, c.turns+p.turns);
      }
    } else if (def.object !== undefined) {
      emit(def.object, p.x, p.z, p.turns);
    } else if (def.objects) {
      emit(def.objects[(p.seed>>>0)%def.objects.length], p.x, p.z, p.turns);
    }
  }
  // Level the ground under footprints that ask for it, easing out over a few cells.
  const shaped:HeightField = {sample(x,z) {
    const h = raw.sample(x,z);
    let weight = 0, target = h;
    for (const f of flats) {
      const d = Math.max(Math.abs(x-f.x), Math.abs(z-f.z));
      const w = d<=f.radius ? 1 : d<=f.radius+blend ? 1-(d-f.radius)/(blend+1) : 0;
      if (w>weight) { weight = w; target = f.height; }
    }
    return h + (target-h)*weight;
  }};
  // Old worlds keep their exact payload: cubes appear only when there are some,
  // and the sea's level with a biome digit for every vertex only with a sea.
  return JSON.stringify({format:catalog.format,catalog:hash,roomId,seed,cx,cz,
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

export type Position = {roomId:string, x:number, z:number};
export function windowFor(p:Position) {
  const rows = [];
  const x = Math.floor(p.x / size), z = Math.floor(p.z / size);
  for (let cz=z-radius; cz<=z+radius; ++cz)
    for (let cx=x-radius; cx<=x+radius; ++cx)
      rows.push({key:p.roomId+':'+cx+':'+cz,cx,cz});
  return rows;
}

type Payload = {format:number,catalog:string,cx:number,cz:number,heights:number[],tiles:Tile[],cubes?:Cube[],regions:Region[],sea?:number};
function parse(payload:string):Payload {
  const chunk=JSON.parse(payload) as Payload;
  if(chunk.format!==catalog.format || chunk.catalog!==hash) throw Error('Collision contract mismatch');
  return chunk;
}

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
// they cover, as "x,z". Read once per payload, like solidCells.
export type Surface = {cx:number, cz:number, heights:number[], walls:Map<string, number>};
const surfaces = new Map<string, Surface>();
export function surfaceOf(payload:string):Surface {
  let s = surfaces.get(payload);
  if (s) return s;
  const chunk = parse(payload);
  s = {cx:chunk.cx, cz:chunk.cz, heights:chunk.heights, walls:new Map()};
  for (const p of chunk.tiles) {
    const d = definitions.get(p.id)!;
    if (d.shape || !(d.solidHeight > 0)) continue;
    const rotated = (p.turns&1)!==0, hx = rotated?d.halfZ:d.halfX, hz = rotated?d.halfX:d.halfZ;
    for (let x=p.x-hx; x<=p.x+hx; x++) for (let z=p.z-hz; z<=p.z+hz; z++) {
      const key = x+','+z;
      s.walls.set(key, Math.max(s.walls.get(key) ?? 0, d.solidHeight));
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
export type Towers = {regions:Region[], spans:Map<string,Span[]>};
const columns = new Map<string, Towers>();
export function towersOf(payload:string):Towers {
  let t = columns.get(payload);
  if (t) return t;
  const chunk = parse(payload);
  t = {regions:(chunk.regions ?? []).filter(r=>r.kind==='tower'), spans:new Map()};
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
const ramps = [[0,1],[-1,0],[0,-1],[1,0]];
export function spanOf(c:Cube):Span {
  const d = definitions.get(c.id)!;
  if (d.shape==='block') return d.climb ? {lo:c.y, hi:c.y+d.height!, climb:climbFaces(d.climb, c.turns)} : {lo:c.y, hi:c.y+d.height!};
  if (d.shape==='floor') return {lo:c.y-SLAB, hi:c.y};
  const [dx,dz] = ramps[c.turns&3];
  return {lo:c.y, hi:c.y+1, ramp:{x:c.x, z:c.z, dx, dz}};
}

export type Chunk = {key:string,roomId:string,payload:string};
export function reconcile(roomId:string, seed:number, players:Iterable<Position>, current:Iterable<Chunk>, budget:number) {
  const wanted = new Map<string,{cx:number,cz:number}>();
  for (const player of players) if (player.roomId===roomId)
    for (const c of windowFor(player)) wanted.set(c.key,c);
  const remove:string[] = [];
  // A chunk kept from before a publish that changed the room's seed or catalog
  // is made again; that doesn't count against the caller's budget.
  let stale = 0;
  const stamp = JSON.stringify({format:catalog.format,catalog:hash,roomId,seed}).slice(0,-1) + ',';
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
// storey (as the cell grid sees them, tilesOf), so no spawn lands in a wall.
function standingBlocked(payload:string):Set<string> {
  const cells = solidCells(payload);
  const blocks = (parse(payload).cubes ?? []).filter(c => definitions.get(c.id)!.shape==='block');
  if (!blocks.length) return cells;
  const all = new Set(cells);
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
