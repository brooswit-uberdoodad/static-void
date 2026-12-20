// The world a room explores: the game's data pack (worlddata, written by
// build.sh) run through the engine's generators. Terrain comes from the room's
// seed; structures are placed by structures.ts plan(); a structure that builds
// is laid out by building.ts from its tileset. No settings, positions or
// recipes come from clients.
import { PerlinTerrain, heights, type HeightField } from './terrain';
import { catalog, hash } from './catalog';
import { world as data } from './worlddata';
import { type Placement, plan, transform } from './structures';
import { compile, type WorldPack } from './pack';
import { layout, type Layout } from './building';
import { spawnsOf, type Spawn } from './spawns';

export const size = 32;
export const maxPlayers = 4;
export const radius = 1;
export const joinBudget = 9;
export const crossingBudget = 3;
export const rooms = ['alpha', 'beta'];
const blend = 3; // cells over which levelled ground eases back into the terrain

type Tile = {id:number,x:number,z:number,turns:number};
const definitions = new Map(catalog.definitions.map(d=>[d.id,d]));
if (catalog.format!==2 || definitions.size!==catalog.definitions.length) throw Error('Invalid catalog');
const world = compile(data as unknown as WorldPack, id => definitions.has(id));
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

const fields = new Map<number, PerlinTerrain>();
function terrain(seed:number) {
  let f = fields.get(seed);
  if (!f) {
    f = new PerlinTerrain(seed, world.pack.terrain.amplitude, world.pack.terrain.scale);
    if (fields.size >= 16) fields.delete(fields.keys().next().value!);
    fields.set(seed, f);
  }
  return f;
}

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

// Every placement whose cells or levelling can reach chunk (cx,cz).
function placements(seed:number, cx:number, cz:number) {
  const field = terrain(seed);
  const out:Placement[] = [];
  for (let i=cx-1; i<=cx+1; i++) for (let j=cz-1; j<=cz+1; j++)
    out.push(...plan(seed,field,i,j,size,world.roots,{maxDepth:4,maxPlacements:48,keepOut:world.keepOut}));
  return out;
}

export type Region = {name:string,kind:string,minX:number,minZ:number,maxX:number,maxZ:number};

// One tile per cell: clients reject a chunk with two. plan() lists every parent
// before its children, so a parent keeps a cell it shares with a child.
export function materialize(roomId:string, seed:number, cx:number, cz:number) {
  if (!rooms.includes(roomId)) throw Error('Unknown survey');
  const raw = terrain(seed);
  const tiles:Tile[] = [];
  const regions:Region[] = [];
  const flats:{x:number,z:number,radius:number,height:number}[] = [];
  const taken = new Set<string>();
  const x0 = cx*size, z0 = cz*size, x1 = x0+size-1, z1 = z0+size-1;
  function emit(id:number, x:number, z:number, turns:number) {
    if (x<x0 || x>x1 || z<z0 || z>z1) return;
    if (!definitions.has(id)) throw Error('Unknown tile');
    if (taken.has(x+','+z)) return;
    taken.add(x+','+z);
    tiles.push({id,x,z,turns:turns&3});
  }
  for (const p of placements(seed,cx,cz)) {
    const def = world.byId.get(p.id)!;
    if (def.flatten) flats.push({x:p.x,z:p.z,radius:p.radius,height:p.height});
    if (def.build) {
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
  return JSON.stringify({format:catalog.format,catalog:hash,roomId,seed,cx,cz,
    heights:heights(shaped,cx,cz,size),tiles,regions});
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

export function tilesOf(payload:string):Tile[] {
  const chunk=JSON.parse(payload) as {format:number,catalog:string,tiles:Tile[]};
  if(chunk.format!==catalog.format || chunk.catalog!==hash) throw Error('Collision contract mismatch');
  return chunk.tiles;
}

export function blocked(payload:string,x:number,z:number) {
  return solid(tilesOf(payload),x,z);
}

// Every cell covered by a solid tile in this chunk payload, as "x,z". Walking
// asks about a few cells per tick, so each payload is read once.
const solids = new Map<string, Set<string>>();
export function solidCells(payload:string):Set<string> {
  let cells = solids.get(payload);
  if (cells) return cells;
  cells = new Set();
  for (const p of tilesOf(payload)) {
    const d = definitions.get(p.id)!;
    if (!(d.solidHeight > 0)) continue;
    const rotated = (p.turns&1)!==0, hx = rotated?d.halfZ:d.halfX, hz = rotated?d.halfX:d.halfZ;
    for (let x=p.x-hx; x<=p.x+hx; x++) for (let z=p.z-hz; z<=p.z+hz; z++) cells.add(x+','+z);
  }
  if (solids.size >= 64) solids.delete(solids.keys().next().value!);
  solids.set(payload, cells);
  return cells;
}

export function solid(tiles:Tile[],x:number,z:number) {
  return tiles.some(p=>{
    const d=definitions.get(p.id)!;
    const rotated=(p.turns&1)!==0;
    return d.solidHeight>0 && Math.abs(x-p.x)<=(rotated?d.halfZ:d.halfX)
      && Math.abs(z-p.z)<=(rotated?d.halfX:d.halfZ);
  });
}

export type Chunk = {key:string,roomId:string,payload:string};
export function reconcile(roomId:string, seed:number, players:Iterable<Position>, current:Iterable<Chunk>, budget:number) {
  const wanted = new Map<string,{cx:number,cz:number}>();
  for (const player of players) if (player.roomId===roomId)
    for (const c of windowFor(player)) wanted.set(c.key,c);
  const remove:string[] = [];
  for (const c of current)
    if (c.roomId===roomId && !wanted.delete(c.key)) remove.push(c.key);
  if (wanted.size > budget) throw Error('Generation budget exceeded');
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
  if (payload !== undefined) payloads.set(cx+','+cz, solidCells(payload));
  const solidAt = (x:number, z:number) => {
    for (let i=Math.floor((x-reach)/size); i<=Math.floor((x+reach)/size); i++)
      for (let j=Math.floor((z-reach)/size); j<=Math.floor((z+reach)/size); j++) {
        const key = i+','+j;
        if (!payloads.has(key)) payloads.set(key, solidCells(materialize(roomId,seed,i,j)));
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
