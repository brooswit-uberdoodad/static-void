// What a town builds outside its walls: outposts, each a small hall, and roads with buildings
// along them, from those and from its own gates alike. outposts.ts picks the place for an outpost and
// streets.ts the way of a road; this file knows the ground there, and what goes up on it.
//
// The ground is never levelled for one, since the land is the seed's and everybody
// has it already. An outpost has its floor at a whole height instead, level with the
// ground at its door, and stands on `footing` where the ground falls away under it.
// So its blocks are all there is to know about it: outside a town, a cell that a begun
// work has blocks over is a column (walk.ts) from then on, with its base at the lowest
// of them, standing or not, and every other cell is open ground.
//
// To the town's books an outpost is one more of its works, with a number of its own from OUT on: its
// order of works stays what it was. All else out there is kept the same way, each a lot: every building, and every
// piece of the roads and paths between them, which is laid, paid for, broken and mended as any building is. Lots have
// numbers from LOT on where outposts count from 0, and say which root they are at: an outpost by its number, or the hall (HALL).
// Nobody lays a road from one root to another. Where two happen to meet they are one from there on.
//
// Before there were such pieces, an outpost had a road a cell wide back to its town, and a lot one to
// that. Those stay as they lie, and what is new goes on from them (roadOn).
import {LEVEL, flight, floorOver, footOf, footUnder, lowest, treadOf, type GroundRules, type Laid} from './grades';
import {MAX_OUTPOSTS, seekOutpost, type Box, type Cell, type Land, type Post, type Site, type Want} from './outposts';
import {edged, edgesOf, leads, isStreet, overOf, packPiece, painted, rowsOf, seekStreet, startAt, starting, streetsFor, threshold, unpackPiece, type Piece, type Start, type StreetRules, type Streetland} from './streets';
import {atMost, finish, type Seeking} from './seeking';
import {mix} from './terrain';
import {buildable, gradeAt, heightAt, keptClear, landChunk, landKnown, seaOf, shapeOf, size, spanOf, terrainPaintOf, towns, type TownHere} from './survey';
import {apron, climbs, doorway, intricate, isTownGate, raise, roadWide, seekingRaise, seekingStands, surfaceOf, turned, type Raised, type Work} from './towns';
import {cellOf, type Columns} from './walk';

/** One as it is kept: all it was when it was laid out, whatever the game's numbers are by now. */
export interface OutpostRow {
  n: number;
  x: number; z: number;                  // its middle
  minX: number; minZ: number; maxX: number; maxZ: number; // its plot, both ends in it
  base: number;                          // its floor
  doorX: number; doorZ: number;          // the cell in front of its door, or a piece's first row
  way: string;                           // that cell. For one from before there were pieces, all of a road a cell wide to it (packWay)
}
/** A building of the town's round a root, or a piece of the roads there (streets.ts), kept the same way; `way` is for a piece what it is like (packPiece). */
export interface LotRow extends OutpostRow {
  post: number;                          // the outpost it is at, or HALL
  name: string;                          // which building it is, or kind of piece
}
/** One and the cells its works have blocks over, planned or there, and how high the lowest is:
 * its own, and those of a road a cell wide to it once that is begun. */
export interface Outpost extends OutpostRow, Partial<Pick<LotRow, 'post' | 'name'>> {cells: readonly Under[]; road?: readonly Under[]}
/** top: how high somebody walks over it, y by default. stair: that is a stair. up: the highest block there is from y on with no gap, y by default. */
export type Under = Cell & {y: number, top?: number, stair?: boolean, up?: number, paint?: boolean};
/** The vertical coordinates a plan covers: the cap's upper surface counts
 * as the old floor coordinate for terrain bookkeeping, but never as a block. */
export function underPlan(cubes: ReadonlyArray<Raised['cubes'][number]>): Under[] {
  const low = new Map<string, Under>(), at = new Set<string>();
  for (const {id, x, y, z} of cubes) {
    const k = x + ',' + z, was = low.get(k);
    // Keep a paint-only cell in the plan for ownership and surface placement,
    // but never count its coordinate as a physical floor or foundation.
    if (terrainPaintOf(id)) {
      if (!was) low.set(k,{x,z,y,top:y,paint:true});
      continue;
    }
    const physical = was?.paint ? undefined : was;
    at.add(k + ',' + y);
    const high = shapeOf(id)?.capRgb ? y + 1 : y;
    if (high !== y) at.add(k + ',' + high);
    const top = physical?.top ?? -Infinity;
    low.set(k, {x, z, y: Math.min(y, physical?.y ?? y), paint: false, ...high >= top ? {top: high, stair: shapeOf(id)?.shape === 'ramp'} : {top, stair: physical!.stair}});
  }
  for (const [k, c] of low) { let up = c.y; while (at.has(k + ',' + (up + 1))) up++; c.up = up; }
  return [...low.values()];
}
/** The numbers of an outpost's works. */
export const OUT = 1000;
export const hallAt = (n: number) => OUT + 2 * n;
export const roadAt = (n: number) => OUT + 2 * n + 1;
/** The number of the first lot, and of all lots after that: there are never so many outposts. */
export const LOT = MAX_OUTPOSTS + 1;
/** The root of what is built outside the town's own gates. */
export const HALL = LOT - 1;
/** Which outpost or lot a work belongs to, or undefined for one of the town's own. */
export const outpostAt = (work: number): number | undefined => work < OUT ? undefined : work - OUT >> 1;
/** How anything a town builds out there meets the ground: without `grades` on the level, on an outpost's footing. */
export const groundRules = (): GroundRules => towns!.grades ?? {footing: towns!.outposts!.footing, stair: 0, deep: towns!.outposts!.deep, steps: 0};
export const streetRules = (): StreetRules => towns!.streets ?? streetsFor(roadWide(towns!));
/** The piece of road a row is, if it is one. */
export const pieceOf = (o: OutpostRow & {name?: string}): Piece | undefined => isStreet(o.name) ? unpackPiece(o.name, {x: o.minX, z: o.minZ}, o.base, o.way) : undefined;

/** The ground's height at a cell, loaded or not. */
export function groundAt(roomId: string, seed: number, x: number, z: number): number {
  return heightAt(landChunk(roomId, seed, Math.floor(x / size), Math.floor(z / size)).surface, x, z);
}

// How far ground and floor may be apart for somebody to walk from one to the other, less a hair (walk.ts, nav.ts).
const STEP = 0.35, HAIR = 0.02;
const step = [[0, 1], [1, 0], [0, -1], [-1, 0]];
type Dir = readonly number[];
/** How a building lies in a plot, half so far each way from its middle: its front along the plot's edge, and in the middle of that side.
 * min: its south-west cell, door: the open cell its doorway leads to, both from the plot's middle. */
type Lie = {turns: number, door: number, min: Cell, wide: number, long: number, step: Cell, out: Dir};
function lie(half: Cell, front: number, structure: string): Lie {
  const def = towns!, plan = def.structures[structure], tile = def.tilesets[plan.tileset].tileSize;
  // The plan's front, with its door, turned to the plot's: a turn takes it one side back, from the south (towns.ts).
  const turns = (2 - front) & 3, door = doorway(plan), out = step[front], [dx, dz] = out, t = turned(door, 0, plan.width, plan.depth, turns);
  const wide = (turns & 1 ? plan.depth : plan.width) * tile, long = (turns & 1 ? plan.width : plan.depth) * tile;
  const min = {x: dx ? (dx > 0 ? half.x - wide : -half.x) : -(wide >> 1), z: dz ? (dz > 0 ? half.z - long : -half.z) : -(long >> 1)};
  return {turns, door, min, wide, long, out, step: {
    x: dx ? (dx > 0 ? half.x : -half.x - 1) : min.x + t.x * tile + tile / 2, z: dz ? (dz > 0 ? half.z : -half.z - 1) : min.z + t.z * tile + tile / 2}};
}
/** An outpost's plot, and the one of any other building: just what it stands on. */
const plotOf = (front: number, structure?: string): Cell => {
  if (structure === undefined) return {x: towns!.outposts!.plot / 2, z: towns!.outposts!.plot / 2};
  const {width, depth, tileset} = towns!.structures[structure], tile = towns!.tilesets[tileset].tileSize;
  return front & 1 ? {x: depth * tile / 2, z: width * tile / 2} : {x: width * tile / 2, z: depth * tile / 2};
};
/** Which side of one its door is on. */
const frontOf = (o: OutpostRow): number => o.doorZ > o.maxZ ? 0 : o.doorX > o.maxX ? 1 : o.doorZ < o.minZ ? 2 : 3;
const structureOf = (name: string) => towns!.buildings[name].structure;
/** The pieces of the wall a town has on land left as it is, by the name their works have, as those of any town's. */
export const RING = 'ring';
/** What is on a lot. A piece of the wall says for itself which it is, at the end of its way. undefined: the game has no such building any more. */
export const structureAt = (o: OutpostRow & {name?: string}): string | undefined => {
  const name = o.name === RING ? o.way.split(',')[3] : towns!.buildings[o.name ?? towns!.outposts!.building]?.structure;
  if (name === undefined || !towns!.structures[name]) return undefined;
  const old = towns!.legacyStructures?.[name], front = frontOf(o);
  // A saved lot is a physical reservation, not a request to regenerate its
  // footprint. Match its actual bounds and door alignment before selecting
  // a retained layout, independent of the seed's generation era.
  const matches = (structure:string) => {
    const half=plotOf(front,structure);
    if (o.x-half.x!==o.minX || o.z-half.z!==o.minZ || o.x+half.x-1!==o.maxX || o.z+half.z-1!==o.maxZ) return false;
    const {step:door,out:[dx,dz]}=lie(half,front,structure);
    const x=o.doorX-o.x-door.x,z=o.doorZ-o.z-door.z,steps=x*dx+z*dz;
    return x===steps*dx && z===steps*dz;
  };
  const compact=towns!.compactStructures?.[name], variant=o.name===RING?undefined:o.way.split(',')[3];
  // New compact lots explicitly carry a layout name after the ordinary door
  // path. It must match an allowed variant AND the exact saved physical lot.
  // An old unmarked lot with the same dimensions continues to use its alias.
  if (variant) return variant===compact && matches(variant) ? variant : undefined;
  return old && !matches(name) && matches(old) ? old : name;
};
/** Whether it is a building, with whatever it is for: not a piece of a road, nor of the wall. */
export const isPlot = (o: {name?: string}): boolean => o.name !== undefined && !isStreet(o.name) && o.name !== RING;
/** Consume each mandatory building once. A fallback lot at an outpost fulfils
 * the same requirement as one at the hall; roads, walls and untyped outposts
 * do not consume a job or a planned building. */
export function leftOfOrder(order: readonly string[], rows: readonly {name?: string, post?: number}[], allRoots: boolean): string[] {
  const left = [...order];
  for (const row of rows) if (isPlot(row) && (allRoots || row.post === HALL)) {
    const i = left.indexOf(row.name!); if (i >= 0) left.splice(i,1);
  }
  return left;
}
/** The height an outpost's floor would have here with its door on that side, or undefined on ground that isn't fit:
 * nowhere over the floor, never further under it than its footing goes, and level with it inside and outside the door. */
export function bedAt(height: (x: number, z: number) => number, x: number, z: number, half: Cell, front: number, deep: number,
    structure = structureOf(towns!.outposts!.building)): number | undefined {
  let low = Infinity, high = -Infinity;
  for (let i = -half.x; i < half.x; i++) for (let j = -half.z; j < half.z; j++) { const h = height(x + i, z + j); low = Math.min(low, h); high = Math.max(high, h); }
  const {step: door, out: [dx, dz]} = lie(half, front, structure);
  for (let base = Math.ceil(high - STEP + HAIR); base <= Math.floor(low) + deep; base++) {
    let level = true;
    for (let across = -2; across <= 1 && level; across++) for (let in_ = -3; in_ <= 1; in_++)
      if (Math.abs(height(x + door.x + dx * in_ + (dz && across), z + door.z + dz * in_ + (dx && across)) - base) > STEP - HAIR) { level = false; break; }
    if (level) return base;
  }
  return undefined;
}

/** Where uneven ground is built on (towns.ts grades): how a building would stand there with its door on that side, how many cells of stairs
 * go down from it, over which cells, and how high they end. top: as for flight. undefined: not there. */
type Bed = {base: number, steps: number, foot: number, cells: Laid[], door: Cell};
export function bedOn(height: (x: number, z: number) => number, x: number, z: number, half: Cell, front: number, structure: string,
    top?: (c: Cell) => number | undefined, deep = towns!.grades!.deep, nativeEnd?: (c:Cell)=>boolean): Bed | undefined {
  const g = towns!.grades!, {min, wide, long, step: s, out: [dx, dz]} = lie(half, front, structure), x0 = x + min.x, z0 = z + min.z;
  const base = floorOver(height, x0, z0, x0 + wide - 1, z0 + long - 1), door = {x: x + s.x, z: z + s.z};
  for (let i = 0; i < wide; i++) for (let j = 0; j < long; j++) if (base - footUnder(lowest(height, x0 + i, z0 + j), {y: base}) > deep) return undefined;
  const lanes = lanesOf(structure, front).map(n => ({x: door.x + (dz && n), z: door.z + (dx && n)}));
  const stairs = flight(g, height, base, door, lanes, front, top,nativeEnd);
  return stairs && {...stairs, base, door: {x: door.x + dx * stairs.steps, z: door.z + dz * stairs.steps}};
}
/** How wide a building's door is: its cells, across from the one its road leads to. */
const doors = new Map<string, number[]>();
function lanesOf(structure: string, front: number): number[] {
  const key = structure + '/' + front, tile = towns!.tilesets[towns!.structures[structure].tileset].tileSize;
  let all = doors.get(key);
  if (!all) {
    const {turns, door, min, step: s, out: [dx, dz]} = lie({x: 0, z: 0}, front, structure), x = s.x - dx - min.x, z = s.z - dz - min.z;
    let made: Raised | undefined;
    for (let seed = 1; !made && seed < 32; seed++) made = raise(towns!, 0, {kind: 'building', name: structure, structure, seed, tx: 0, tz: 0, turns, door}, shapeOf, true);
    const shut = new Set(made?.cubes.filter(c => c.y >= 0 && c.y < 2 && shapeOf(c.id)!.shape !== 'floor').map(c => c.x + ',' + c.z));
    all = [0];
    for (const way of [-1, 1]) for (let n = way; Math.abs(n) < tile && !shut.has(x + (dz && n) + ',' + (z + (dx && n))); n += way) all.push(n);
    doors.set(key, all.sort((a, b) => a - b));
  }
  return all;
}

const DIRS = [[0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1]];
/** A way as text: its first cell, and which way each step goes. */
export const packWay = (way: readonly Cell[]): string => way[0].x + ',' + way[0].z + ',' +
  way.slice(1).map((c, i) => DIRS.findIndex(([dx, dz]) => c.x - way[i].x === dx && c.z - way[i].z === dz)).join('');
export function unpackWay(text: string): Cell[] {
  const [x, z, steps] = text.split(','), out = [{x: Number(x), z: Number(z)}];
  for (const s of steps) { const {x, z} = out[out.length - 1], [dx, dz] = DIRS[Number(s)]; out.push({x: x + dx, z: z + dz}); }
  return out;
}
/** Whether one has a road a cell wide to it, from before there were pieces. */
export const laneTo = (o: OutpostRow & {name?: string}): boolean => !isStreet(o.name) && unpackWay(o.way).length > 1;

/** Stairs or a road, in the world, each cell on its footing. */
function pave(height: (x: number, z: number) => number, town: number, cells: readonly Laid[], surface?: number, ramp?: number): Raised['cubes'] {
  const def = towns!, g = groundRules(), paint = (id: number) => def.towns[town].paint?.[id] ?? id;
  return cells.flatMap(({x, z, y, up}) => {
    const out: Raised['cubes'] = [];
    for (let foot = footUnder(lowest(height, x, z), {y, up}); foot < y; foot++) out.push({id: paint(g.footing), x, y: foot, z, turns: 0});
    // A ramp rises to the north as it is, and a turn takes that to the west (mason.ts).
    return [...out, up === undefined ? {id: surface === undefined ? surfaceOf(def, town) : paint(surface), x, y, z, turns: 0} : {id: paint(ramp ?? g.stair), x, y, z, turns: (4 - up) & 3}];
  });
}
/** The work a building on a site is, before it is put there: all that its layout comes from. */
function workOn(half: Cell, front: number, seed: number, name: string, structure: string): Work {
  const {turns, door} = lie(half, front, structure);
  return {kind: 'building', name, structure, seed, tx: 0, tz: 0, turns, door};
}
/** Whether it has a layout that stands. Asked before anybody keeps a place for it: nothing else says so, neither how big it is nor what its plan has. */
const stands = (town: number, half: Cell, front: number, seed: number, name: string, structure: string): Seeking<boolean> =>
  seekingStands(towns!, town, workOn(half, front, seed, name, structure), shapeOf);
/** A building on this site, in the world, in the order it goes up: its footing first, then its stairs from the ground up. undefined: it has no layout. */
function hallOn(height: (x: number, z: number) => number, town: number, at: Cell, half: Cell, front: number, base: number, seed: number, name: string,
    stairs: readonly Laid[] = [], structure = structureOf(name)): Raised | undefined {
  const def = towns!, out = def.outposts!, {min} = lie(half, front, structure);
  const made = raise(def, town, workOn(half, front, seed, name, structure), shapeOf, true);
  if (!made) return undefined; // of one laid out before anybody asked (stands)
  const put = <T extends {x: number, y: number, z: number}>(c: T): T => ({...c, x: c.x + at.x + min.x, y: c.y + base, z: c.z + at.z + min.z});
  const cubes = made.cubes.map(put), under: typeof cubes = [], done = new Set<string>(), paint = def.towns[town].paint ?? {}, footing = paint[out.footing] ?? out.footing;
  const caps = new Map(Object.entries(def.grades?.floorCaps ?? {}).map(([floor, cap]) => [paint[floor] ?? Number(floor), paint[cap] ?? cap]));
  const combined = new Set<(typeof cubes)[number]>();
  for (const c of cubes) {
    const k = c.x + ',' + c.z;
    if (done.has(k)) continue; // from the ground up: the first over a cell is the lowest
    done.add(k);
    for (let y = def.grades ? footOf(lowest(height, c.x, c.z), c.y, spanOf(c).lo) : Math.max(base - out.deep, Math.floor(height(c.x, c.z) + STEP)); y < c.y; y++) {
      // The top quarter of the highest footing already holds the ground floor.
      // Give it that floor as its surface instead of placing a second overlapping slab.
      const cap = y === c.y - 1 && c.y === base ? caps.get(c.id) : undefined;
      if (cap !== undefined) combined.add(c);
      under.push({id: cap ?? footing, x: c.x, y, z: c.z, turns: 0});
    }
  }
  under.sort((a, b) => a.y - b.y);
  return {cubes: [...under, ...pave(height, town, [...stairs].reverse()), ...cubes.filter(c => !combined.has(c))], stations: made.stations.map(put),
    // The watch on the wall starts from where its way up ends, whatever rooms it has (townsfolk.ts postsOf).
    spots: [...made.spots, ...name === RING ? made.tops! : []].map(put)};
}
const layoutOf = (seed: number, {x, z}: Cell) => mix(seed, x, z, 0x6f70) >>> 0;
/** A piece of road or path as any other building, in the world, from the ground up: what of it no other lies on already, then what is along its edges. */
function raisePiece(height: (x: number, z: number) => number, here: TownHere, row: LotRow, p: Piece): Raised {
  const def = towns!, rules = streetRules(), planned = plannedOf(here), paint = (id: number) => def.towns[here.index].paint?.[id] ?? id;
  const own = rowsOf(p).flat().filter(c => (planned.get(c.x + ',' + c.z)?.n ?? row.n) === row.n);
  const laid = painted(p) ? own.map(({x,z}) => ({x,z,y:Math.round(height(x,z))+0,id:paint(rules[p.kind].surface!),turns:0}))
    : pave(height, here.index, own, rules.paint ? undefined : rules[p.kind].surface, rules.paint ? undefined : rules[p.kind].ramp);
  return {cubes: [...laid, ...edgesOf(rules, p).flatMap(({x, z, y, fence}) => {
    if (painted(p)) y = Math.ceil(height(x,z));
    const out: Raised['cubes'] = [], g = groundRules();
    for (let foot = footOf(lowest(height, x, z), y); foot < y; foot++) out.push({id: paint(g.footing), x, y: foot, z, turns: 0});
    // Its front is off the road: a turn takes the north to the west (mason.ts).
    const side = x < row.minX ? 3 : z < row.minZ ? 2 : x > row.maxX ? 1 : 0;
    for (let n = 0; n < fence.tall; n++) out.push({id: paint(fence.block!), x, y: y + n, z, turns: (4 - side) & 3});
    return out;
  })], spots: [], stations: []};
}
/** What is built on a lot, or undefined if the game's building isn't the size any more that the lot was laid out for, or has no layout there. */
export function raiseLot(roomId: string, seed: number, here: TownHere, row: LotRow): Raised | undefined {
  const piece = pieceOf(row);
  if (piece) return raisePiece((x, z) => groundAt(roomId, seed, x, z), here, row, piece);
  const front = frontOf(row), structure = structureAt(row);
  if (!structure) return undefined;
  const half = plotOf(front, structure), {step: door, out: [dx, dz]} = lie(half, front, structure), height = (x: number, z: number) => groundAt(roomId, seed, x, z);
  if (row.x - half.x !== row.minX || row.z - half.z !== row.minZ) return undefined;
  // How far its door comes out from its plot is how many stairs it was laid out with.
  const x = row.doorX - row.x - door.x, z = row.doorZ - row.z - door.z, steps = x * dx + z * dz;
  if (x !== dx * steps || z !== dz * steps || steps && !towns!.grades) return undefined;
  const bed = steps ? bedOn(height, row.x, row.z, half, front, structure, c => roadHeight(plannedOf(here),height,c.x,c.z), row.name === RING ? Infinity : undefined, c=>!!plannedOf(here).get(c.x+','+c.z)?.native) : undefined; // there was footing enough for a piece of the wall when it was laid out
  if (steps && (bed?.steps !== steps || bed.base !== row.base)) return undefined;
  return hallOn(height, here.index, row, half, front, row.base, layoutOf(seed, row), row.name, bed?.cells, structure);
}
/** Whether a lot has a layout, a little at a time: raiseLot() then has it at once. One kept before anybody asked may have none. */
export function* seekingLaid(seed: number, here: TownHere, row: LotRow): Seeking<boolean> {
  const front = frontOf(row), structure = pieceOf(row) ? undefined : structureAt(row);
  return !structure || !!(yield* seekingRaise(towns!, here.index, workOn(plotOf(front, structure), front, layoutOf(seed, row), row.name, structure), shapeOf, true));
}
/** The road to one from before there were pieces, a cell wide, from its door on: over ground that is as good as level
 * with a whole height, and not where two such meet, nor where one lies already. None where there is no such ground. */
export function roadOn(roomId: string, seed: number, here: TownHere, row: OutpostRow): Raised | undefined {
  const cells: Cell[] = [], ys: number[] = [];
  for (const c of unpackWay(row.way).reverse()) {
    const h = groundAt(roomId, seed, c.x, c.z), y = Math.round(h) + 0 /* never -0 */, last = cells.length - 1;
    if (within(here, c.x, c.z) || Math.abs(h - y) > STEP - HAIR || here.raised?.(c.x, c.z) !== undefined || meets(here, c, y) ||
        last >= 0 && ys[last] !== y && Math.max(Math.abs(cells[last].x - c.x), Math.abs(cells[last].z - c.z)) < 2) continue;
    cells.push(c); ys.push(y);
  }
  return cells.length ? raise(towns!, here.index, {kind: 'road', name: 'road', structure: '', seed: 0, tx: 0, tz: 0, turns: 0, cells, ys}, shapeOf) : undefined;
}
/** Whether a road that is there already goes by a cell at another height. */
const meets = (here: TownHere, {x, z}: Cell, y: number) => [-1, 0, 1].some(i => [-1, 0, 1].some(j => {
  const by = here.raised?.(x + i, z + j);
  return by !== undefined && by !== y && here.worksAt(x + i, z + j).some(w => w >= OUT && w & 1);
}));
// ---- A town on land left as it is ----

/** Its hall, a building out in the country like all it has. Undefined for a town in a square of its own, or one not begun. */
export const hallOf = (here: TownHere): Outpost | undefined => here.natural && here.outposts?.find(o => o.name === towns!.hall);
/** The work its hall is, of whichever town. */
export const hallWork = (here: TownHere): number => { const o = hallOf(here); return o ? hallAt(o.n) : 0; };
const halls = new Map<string, LotRow | undefined>(), likely = new Map<string, LotRow | undefined>();
const keep = <T>(of: Map<string, T>, key: string, value: T): T => { if (of.size >= 64) of.delete(of.keys().next().value!); of.set(key, value); return value; };
/** Where the hall of one goes, as it will be kept: in the middle of its square, or as near to that as it stands on little footing and has
 * room for a road before its door, the way its main gate would look if it can, where it has a layout that stands. undefined: nowhere. */
export const hallFor = (roomId: string, seed: number, here: TownHere): LotRow | undefined => finish(seekingHall(roomId, seed, here));
/** The same a little at a time, as layouts take long. It is looked for once; after so many layouts without one there is no such place. */
export function* seekingHall(roomId: string, seed: number, here: TownHere): Seeking<LotRow | undefined> {
  const key = seed + '/' + here.index;
  return halls.has(key) ? halls.get(key) : keep(halls, key, yield* hallAmong(roomId, seed, here, ALL * 4));
}
/** Where that will be as far as anybody knows: before its layout is found, the first place it would be tried at. */
function hallSoFar(roomId: string, seed: number, here: TownHere): LotRow | undefined {
  const key = seed + '/' + here.index;
  return halls.has(key) ? halls.get(key) : likely.has(key) ? likely.get(key) : keep(likely, key, finish(hallAmong(roomId, seed, here)));
}
/** much: how much may go into finding layouts; without it nobody asks for any. */
function* hallAmong(roomId: string, seed: number, here: TownHere, much?: number): Seeking<LotRow | undefined> {
  const {x, z, size: n} = here.natural!, structure = structureOf(towns!.hall), {road} = streetRules(), all: {x: number, z: number, front: number, off: number}[] = [];
  const things = thingsOut([here]), land = streetland(roomId, seed, here, things, openIn(roomId, seed, here, things.built)), room = Math.floor(n / 4);
  for (let i = -room; i <= room; i += 4) for (let j = -room; j <= room; j += 4) for (let d = 0; d < 4; d++)
    all.push({x: x + (n >> 1) + i, z: z + (n >> 1) + j, front: (here.site.front + d) & 3, off: Math.hypot(i, j) + (d && 4)});
  // Those with ground for it, as they are found: a layout, which is what takes long, is only asked of the best once none further out can be better.
  const found: {row: LotRow, cost: number, stands: () => Seeking<boolean>}[] = [];
  const best = function* (off: number): Seeking<LotRow | undefined> {
    for (;;) {
      const at = found.reduce((a, o, i) => a < 0 || o.cost < found[a].cost ? i : a, -1);
      if (at < 0 || found[at].cost > off) return undefined;
      const [{row, stands}] = found.splice(at, 1);
      if (much === undefined) return row;
      const asked = stands();
      let step = asked.next();
      for (; !step.done && much > 0; step = asked.next()) { much -= Math.abs(step.value); yield step.value; }
      if (step.done && step.value) return row;
      if (!step.done) { found.length = 0; return undefined; }
    }
  };
  for (const at of all.sort((a, b) => a.off - b.off)) {
    const row = yield* best(at.off); // each block of footing under a corner of it is as bad as four cells further out
    if (row || much !== undefined && much <= 0) return row;
    const half = plotOf(at.front, structure), bed = standing(land, at.x, at.z, half, at.front, structure, () => undefined);
    if (!bed || !starting(streetRules(), groundRules(), land, startAt(bed.door, at.front, bed.foot, road.size))) continue;
    const lot = {n: LOT, post: HALL, name: towns!.hall, x: at.x, z: at.z, minX: at.x - half.x, minZ: at.z - half.z, maxX: at.x + half.x - 1, maxZ: at.z + half.z - 1,
      base: bed.base, doorX: bed.door.x, doorZ: bed.door.z, way: packWay([bed.door])};
    const cost = at.off + 4 * Math.max(...[lot.minX, lot.maxX].flatMap(i => [lot.minZ, lot.maxZ].map(j => bed.base - land.height(i, j)))) + 2 * bed.steps;
    found.push({row: lot, cost, stands: () => stands(here.index, half, at.front, layoutOf(seed, at), lot.name, structure)});
  }
  return yield* best(Infinity);
}
const settled = new WeakMap<TownHere, Map<string, TownHere>>();
/** The town with its site at the door of its hall, saved or as it will be: there is no more to its site than that. Any other town is itself. */
export function settle(roomId: string, seed: number, here: TownHere, rows: readonly (OutpostRow & {name?: string})[]): TownHere {
  if (!here.natural) return here;
  const hall = rows.find(r => r.name === towns!.hall) ?? hallSoFar(roomId, seed, here);
  if (!hall) return here;
  let known = settled.get(here);
  if (!known) settled.set(here, known = new Map());
  const {doorX: x, doorZ: z} = hall, gates = gatesOf(here, rows), key = [x, z, hall.base, ...gates.flatMap(g => [g.side, g.in.x, g.in.z])].join();
  let t = known.get(key);
  if (!t) {
    const side = frontOf(hall), [dx, dz] = step[side];
    known.set(key, t = {...here, site: {...here.site, x, z, size: 0, front: side, base: Math.round(groundAt(roomId, seed, x, z)) + 0},
      plan: {...here.plan, gates: gates.length ? gates.map(g => ({side: g.side, in: {x: g.in.x - x, z: g.in.z - z}, out: {x: g.out.x - x, z: g.out.z - z}})) : [{in: {x: 0, z: 0}, out: {x: 6 * dx, z: 6 * dz}, side}], muster: {x: 0, z: 0}}});
  }
  return t;
}
/** Where the roads of a town with a wall on land left as it is go through that: for each of them the first cell of its middle that is well outside, and
 * the last well inside. The first out on a side is the gate there. None for a town without a wall. */
function gatesOf({natural}: TownHere, rows: readonly (OutpostRow & {name?: string, post?: number})[]): {side: number, in: Cell, out: Cell}[] {
  const wall = natural ? rows.filter(r => r.name === RING) : [];
  if (!natural || !wall.length) return [];
  // As deep as it was laid out, whatever the game says of such walls by now, if anything.
  const {x, z, size: n} = natural, deep = Math.max(...wall.map(r => frontOf(r) & 1 ? r.maxX - r.minX + 1 : r.maxZ - r.minZ + 1)), found: {side: number, in: Cell, out: Cell}[] = [];
  for (const r of rows.filter(r => r.name === 'road' && r.post === HALL).sort((a, b) => a.n - b.n)) {
    const p = pieceOf(r)!, wide = p.rows.length, side = p.d, far = beyond({x, z, size: n}, r, side);
    if (far < 0 || far >= wide || found.some(g => g.side === side)) continue; // one that is the first with a row outside
    const at = (by: number): Cell => side & 1 ? {x: side === 1 ? x + n + by : x - 1 - by, z: p.z + (wide >> 1)} : {x: p.x + (wide >> 1), z: side ? z - 1 - by : z + n + by};
    found.push({side, in: at(-deep - 2), out: at(1)});
  }
  return found;
}
/** How many cells of a plot are outside a square's side, less one: how far out its last is. */
const beyond = ({x, z, size: n}: {x: number, z: number, size: number}, o: {minX: number, minZ: number, maxX: number, maxZ: number}, side: number): number =>
  side === 0 ? o.maxZ - z - n : side === 1 ? o.maxX - x - n : side === 2 ? z - 1 - o.minZ : x - 1 - o.minX;
/** How many cells deep a wall on such land is to be. One that is there is as deep as its pieces were laid out. */
function wallDeep(): number { const s = towns!.structures[towns!.ring!.land!.runs[0]]; return s.depth * towns!.tilesets[s.tileset].tileSize; }
/** The pieces of that wall with a way up, those beside a gate first, and which way is out. */
export const lookoutsOf = (here: TownHere): {n: number, out: Cell}[] => (here.natural ? here.outposts ?? [] : []).filter(o => o.name === RING && climbs(towns!.structures[structureAt(o)!] ?? {levels: []}))
  .map(o => { const [x, z] = step[(frontOf(o) + 2) & 3]; return {n: o.n, out: {x, z}}; });
const within = ({site, natural}: TownHere, x: number, z: number, by = 0) => !natural && x >= site.x - by && z >= site.z - by && x < site.x + site.size + by && z < site.z + site.size + by;

/** One number for a cell: asked for so often that a text would show. */
const keyOf = (x: number, z: number) => x * 0x100000 + z;
const wider = new WeakMap<TownHere, Map<string, TownHere>>();
/** The same town with its outposts. One without any is itself. cells: where a work of theirs has blocks, or undefined for one not begun.
 * height: the ground there: on to what has footing deeper than that, somebody still comes level with it. */
export function withOutposts(here: TownHere, rows: readonly (OutpostRow | LotRow)[], cells: (work: number) => readonly Under[] | undefined,
    height: (x: number, z: number) => number): TownHere {
  if (!rows.length) return here;
  const outposts = rows.map(r => ({...r, cells: cells(hallAt(r.n)) ?? [], road: cells(roadAt(r.n))})).sort((a, b) => a.n - b.n);
  let known = wider.get(here);
  if (!known) wider.set(here, known = new Map());
  const key = outposts.map(o => [o.n, o.x, o.z, o.base, o.cells.length, o.road?.length, o.way].join()).join('|');
  let t = known.get(key);
  if (!t) {
    const over = new Map<number, number[]>(), low = new Map<number, {y: number, up: number}>(), bases = new Map<number, number>(), paved = new Map<number, number>();
    const mark = (c: Under, work: number) => {
      const k = keyOf(c.x, c.z), list = over.get(k);
      if (!c.paint) {
        const up = c.up ?? c.y, was = low.get(k);
        if (!was) low.set(k, {y: c.y, up}); else {
          const [a, b] = was.y <= c.y ? [was, {y: c.y, up}] : [{y: c.y, up}, was];
          low.set(k, {y: a.y, up: b.y <= a.up + 1 ? Math.max(a.up, b.up) : a.up});
        }
      }
      if (!list) over.set(k, [work]); else if (!list.includes(work)) list.push(work);
    };
    for (const o of outposts) {
      for (const c of o.cells) mark(c, hallAt(o.n));
      for (const c of o.road ?? []) { mark(c, roadAt(o.n)); paved.set(keyOf(c.x, c.z), c.stair ? Infinity : c.top ?? c.y); }
      const p = pieceOf(o), own = new Set(p && o.cells.map(c => keyOf(c.x, c.z)));
      for (const c of p ? rowsOf(p).flat() : []) { const k = keyOf(c.x, c.z); if (own.has(k) && !paved.has(k)) paved.set(k, painted(p!) ? height(c.x,c.z) : c.up === undefined ? c.y : Infinity); }
    }
    const raised = (x: number, z: number) => {
      const k = keyOf(x, z), c = low.get(k);
      if (c && !bases.has(k)) bases.set(k, c.up > c.y ? treadOf(height(x, z), c.y, c.up) : c.y);
      return bases.get(k);
    };
    t = {...here, outposts, raised, paved: (x, z) => paved.get(keyOf(x, z)), worksAt: (x, z) => within(here, x, z) ? here.worksAt(x, z) : over.get(keyOf(x, z)) ?? here.worksAt(x, z)};
    if (known.size >= 8) known.delete(known.keys().next().value!);
    known.set(key, t);
  }
  return t;
}
/** How high every road and path of a town's outside it lies, begun or not, Infinity for stairs, and whose it is: of two in one place the first. */
const planned = new WeakMap<TownHere, ReadonlyMap<string, {y: number, n: number, native?: boolean}>>();
function plannedOf(here: TownHere): ReadonlyMap<string, {y: number, n: number, native?: boolean}> {
  let all = planned.get(here) as Map<string, {y: number, n: number, native?: boolean}> | undefined;
  if (!all) {
    planned.set(here, all = new Map());
    for (const o of here.outposts ?? []) {
      const p = pieceOf(o), put = (c: Cell, y: number, native = false) => { const k = c.x + ',' + c.z; if (!all!.has(k)) all!.set(k, {y, n: o.n, native}); };
      for (const c of o.road ?? []) put(c, c.stair ? Infinity : c.top ?? c.y);
      for (const c of p ? rowsOf(p).flat() : []) put(c, c.up === undefined ? c.y : Infinity, painted(p!));
    }
  }
  return all;
}
const roadHeight = (road: ReturnType<typeof plannedOf>, height: (x:number,z:number)=>number, x:number,z:number):number|undefined => { const p = road.get(x+','+z); return p?.native ? height(x,z) : p?.y; };
export const outpostOf = (here: TownHere, work: number): Outpost | undefined => here.outposts?.find(o => o.n === outpostAt(work));
/** A town's outposts alone, without the lots round them. */
export const outpostsOf = (here: TownHere): readonly Outpost[] => here.outposts?.filter(o => o.name === undefined) ?? [];
/** The outpost a work is at: its own, or one of its lots'. Undefined for one of the town itself. */
export function centreOf(here: TownHere, work: number): Outpost | undefined {
  const o = outpostOf(here, work);
  return o?.name === undefined ? o : here.outposts!.find(p => p.name === undefined && p.n === o.post);
}
/** An outpost and all its buildings, or those outside the town's own gates. */
export const plotsOf = (here: TownHere, post?: Outpost): readonly Outpost[] =>
  here.outposts?.filter(o => o === post || isPlot(o) && o.post === (post ? post.n : HALL)) ?? [];
/** The ground round any of those, and round their roads. */
export const roundAll = (here: TownHere, post: Outpost | undefined, by: number) => {
  const all = (here.outposts ?? []).filter(o => o === post || o.name !== undefined && o.post === (post ? post.n : HALL)).map(o => roundOut(o, by));
  return (x: number, z: number): boolean => all.some(is => is(x, z));
};
/** An outpost and the ground round it. */
export const roundOut = (o: Outpost, by: number) => (x: number, z: number): boolean =>
  x >= o.minX - by && z >= o.minZ - by && x <= o.maxX + by && z <= o.maxZ + by;
/** Whether roads start at its door: an outpost's, or that of a hall out in the country. */
const rooted = (o: Outpost) => o.name === undefined || o.name === towns!.hall;
/** Where the first piece of road from such a door goes. */
const startOf = (o: OutpostRow, y: number): Start => startAt({x: o.doorX, z: o.doorZ}, frontOf(o), y, streetRules().road.size);
const squareOf = ({x, z}: Cell): string[] => { const n = streetRules().road.size; return Array.from({length: n * n}, (_, i) => (x + i % n) + ',' + (z + Math.floor(i / n))); };
/** The ground near its door that is in nobody's way: outside it, off the roads and where the first will be, and not straight out from the door. */
export const besideOf = (here: TownHere, o: Outpost) => {
  const road = plannedOf(here), first = new Set(rooted(o) ? squareOf(startOf(o, 0)) : []), wide = o.doorX >= o.minX && o.doorX <= o.maxX;
  return (x: number, z: number): boolean => { const k = x + ',' + z; return !roundOut(o, 0)(x, z) && !road.has(k) && !first.has(k) && Math.abs(wide ? x - o.doorX : z - o.doorZ) >= 3; };
};
/** How high the floor of a work is. */
export const baseOf = (here: TownHere, work: number): number => outpostOf(here, work)?.base ?? here.site.base;
/** Whether somebody is up on something: that much over the ground they are at, or over the floor of what is built there, where that is higher. On open ground
 * their height is over the ground already, and over a column it is as blocks count it (walk.ts), so each is held against its own. */
export const aloft = (here: TownHere, columns: Columns, {x, z, body}: {x: number, z: number, body?: {y: number}}): boolean => {
  if (!body) return false;
  const i = cellOf(x), j = cellOf(z), col = columns(i, j);
  return body.y > (col ? Math.max(col.base, ...here.worksAt(i, j).map(w => baseOf(here, w))) : 0) + 1.5;
};

// ---- Where the next one goes ----

/** Whether somebody can walk through a cell of a town: over its roads and through its gates, once all of it stands. */
function through(t: TownHere, x: number, z: number): boolean {
  return t.worksAt(x, z).every(i => { const w = t.plan.works[i]; return !w || w.kind === 'road' || isTownGate(towns!,w.structure); });
}
/** What is out in the country by now: built, what somebody can't walk through once it stands; taken, the roads and the cells in front of doors. */
function thingsOut(all: readonly TownHere[]) {
  const built = new Set<string>(), taken = new Set<string>();
  for (const o of all.flatMap(t => t.outposts ?? [])) {
    const p = pieceOf(o);
    if (p) {
      const on = new Set(rowsOf(p).flat().map(c => c.x + ',' + c.z));
      for (const k of on) taken.add(k);
      for (const c of o.cells.length ? o.cells : edgesOf(streetRules(), p)) if (!on.has(c.x + ',' + c.z)) built.add(c.x + ',' + c.z);
      continue;
    }
    for (const c of o.cells) built.add(c.x + ',' + c.z);
    if (!o.cells.length) {
      for (let x = o.minX; x <= o.maxX; x++) for (let z = o.minZ; z <= o.maxZ; z++) built.add(x + ',' + z);
      // Its stairs will be between that and its door.
      const wide = o.doorX >= o.minX && o.doorX <= o.maxX, [dx, dz] = wide ? [0, o.doorZ > o.maxZ ? -1 : 1] : [o.doorX > o.maxX ? -1 : 1, 0];
      for (let x = o.doorX + dx, z = o.doorZ + dz; !(x >= o.minX && x <= o.maxX && z >= o.minZ && z <= o.maxZ) && Math.abs(x - o.doorX) + Math.abs(z - o.doorZ) <= 8; x += dx, z += dz)
        for (let n = -2; n <= 2; n++) built.add((wide ? x + n : x) + ',' + (wide ? z : z + n));
    }
    for (const c of o.road ?? unpackWay(o.way)) taken.add(c.x + ',' + c.z);
    taken.add(o.doorX + ',' + o.doorZ);
  }
  return {built, taken};
}
/** Whether somebody can walk over a cell, whatever is still to come there. */
function openIn(roomId: string, seed: number, here: TownHere, built: ReadonlySet<string>) {
  return (x: number, z: number): boolean => {
    const l = landChunk(roomId, seed, Math.floor(x / size), Math.floor(z / size)), k = x + ',' + z;
    if (l.solid.has(k) || gradeAt(l.surface, x, z).steep || built.has(k)) return false;
    if (within(here, x, z)) return through(here, x, z);
    return !l.towers.regions.some(r => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ);
  };
}
// How much one search may look at, in all.
const ALL = 900000;
type Things = ReturnType<typeof thingsOut>;
/** The land as streets.ts asks about it: for all the town's roads alike, whichever root they are at. door: the cell a root's roads start at. */
function streetland(roomId: string, seed: number, here: TownHere, {taken}: Things, open: (x: number, z: number) => boolean, door?: Cell): Streetland {
  // One search asks for the same cells over and over, so what they are is kept for as long as it goes on.
  const kept = <T>(of: (x: number, z: number) => T) => { const all = new Map<number, T>(); return (x: number, z: number): T => {
    const k = x * 0x100000 + z;
    let v = all.get(k);
    if (v === undefined) all.set(k, v = of(x, z));
    return v;
  }; };
  const height = kept((x, z) => groundAt(roomId, seed, x, z)), sea = seaOf(seed), road = plannedOf(here), {mine} = here.site, own = door && door.x + ',' + door.z;
  // Every outpost keeps the room for its own first piece.
  const first = new Set((here.outposts ?? []).filter(o => rooted(o) && o.doorX + ',' + o.doorZ !== own).flatMap(o => squareOf(startOf(o, 0))));
  return {height, walkable: kept((x,z) => !gradeAt(landChunk(roomId,seed,Math.floor(x/size),Math.floor(z/size)).surface,x,z).steep), road: (x, z) => roadHeight(road,height,x,z), open: kept((x, z) => {
    const k = x + ',' + z;
    return !first.has(k) && (k === own || !taken.has(k)) && !within(here, x, z) && Math.max(Math.abs(x - mine.x), Math.abs(z - mine.z)) > 3 && open(x, z) && (sea === undefined || height(x, z) >= sea + 1);
  })};
}
/** How a building would stand there, whose cells and stairs are all free and dry (Bed). top: how high a road lies at a cell. */
function standing(land: Streetland, x: number, z: number, half: Cell, front: number, structure: string, top: (c: Cell) => number | undefined, deep?: number): Bed | undefined {
  for (let i = x - half.x; i < x + half.x; i++) for (let j = z - half.z; j < z + half.z; j++) if (!land.open(i, j) || land.road(i, j) !== undefined) return undefined;
  let bed: Bed | undefined;
  if (towns!.grades) bed = bedOn(land.height, x, z, half, front, structure, top, deep, c=>{
    const road=top(c);return !!streetRules().paint && road!==undefined && Math.abs(road-land.height(c.x,c.z))<1e-6;
  });
  else {
    const base = bedAt(land.height, x, z, half, front, towns!.outposts!.deep, structure), {step: s} = lie(half, front, structure), door = {x: x + s.x, z: z + s.z};
    if (base !== undefined && (top(door) ?? base) === base) bed = {base, steps: 0, foot: base, cells: [], door};
  }
  return bed?.cells.some(c => land.road(c.x, c.z) !== undefined || !land.open(c.x, c.z)) ? undefined : bed;
}
/** The land as outposts.ts asks about it: here is the town that wants one. all: every town there is, with its outposts. */
export function landFor(roomId: string, seed: number, here: TownHere, all: readonly TownHere[]): Land {
  const out = towns!.outposts!, half = plotOf(0), things = thingsOut(all), open = openIn(roomId, seed, here, things.built);
  const land = streetland(roomId, seed, here, things, open), structure = structureOf(out.building), known = new Map<string, boolean>();
  return {
    open,
    buildable: (x, z, r, front) => {
      const k = x + ',' + z + ',' + front;
      let fits = known.get(k);
      if (fits === undefined) {
        const bed = (towns!.grades || buildable(seed, x, z, r)) && standing(land, x, z, half, front, structure, c => land.road(c.x, c.z));
        known.set(k, fits = !!bed && starting(streetRules(), groundRules(), land, startAt(bed.door, front, bed.foot, streetRules().road.size)));
      }
      return fits;
    },
    free: (x, z, r) => {
      if (keptClear(seed, x, z, r)) return false;
      for (let i = x - r; i <= x + r; i++) for (let j = z - r; j <= z + r; j++) if (things.taken.has(i + ',' + j) || !open(i, j)) return false;
      return true;
    }
  };
}
/** Land for a search, a few chunks at a time, so that no turn waits for all of it. from: how far that is, as this said the
 * last time, 0 at first; -1 once it is all there. */
export function surveyed(roomId: string, seed: number, box: Box, from: number, chunks: number): number {
  const i0 = Math.floor(box.x / size), j0 = Math.floor(box.z / size), wide = Math.floor((box.x + box.wide - 1) / size) - i0 + 1;
  const all = wide * (Math.floor((box.z + box.deep - 1) / size) - j0 + 1);
  for (let i = from; i < all; i++) {
    const cx = i0 + i % wide, cz = j0 + Math.floor(i / wide);
    if (landKnown(seed, cx, cz)) continue;
    if (chunks-- <= 0) return i;
    landChunk(roomId, seed, cx, cz);
  }
  return -1;
}
export interface Chosen {row: OutpostRow; raised: Raised; site: Site}
/** The next one a town should have, as it will be kept, with its blocks, and what it is for. */
export const chooseOutpost = (...of: Parameters<typeof seekingOutpost>): Chosen | undefined => finish(seekingOutpost(...of));
/** The same a little at a time. */
export interface RoomNeed {names: readonly string[]; all: readonly TownHere[]}
export function* seekingOutpost(roomId: string, seed: number, here: TownHere, posts: readonly Post[], wants: readonly Want[], land: Land,
    press: readonly Cell[], forRoom: boolean | RoomNeed = false): Seeking<Chosen | undefined> {
  const out = towns!.outposts!, room = typeof forRoom === 'object' ? forRoom : undefined;
  const height = (x: number, z: number) => groundAt(roomId, seed, x, z), half = plotOf(0), structure = structureOf(out.building);
  const make = (site: Site): Chosen | undefined => {
    const {x,z,front}=site, bed = towns!.grades && bedOn(height, x, z, half, front, structure, c => roadHeight(plannedOf(here),height,c.x,c.z));
    const base = bed ? bed.base : bedAt(height, x, z, half, front, out.deep)!, {step: s} = lie(half, front, structure), door = bed ? bed.door : {x: x + s.x, z: z + s.z};
    const raised = hallOn(height, here.index, site, half, front, base, layoutOf(seed, site), out.building, bed?.cells);
    // No connector road: this root's streets will begin separately.
    return raised && {site, raised, row: {
      n: posts.filter(p => p.faction === here.name && !p.hall).length, x, z, minX: x - half.x, minZ: z - half.z, maxX: x + half.x - 1, maxZ: z + half.z - 1,
      base, doorX: door.x, doorZ: door.z, way: packWay([door])}};
  };
  const witness = room && function*(site: Site): Seeking<boolean> {
    // Provisional only: not paid, inserted or visible. Use the same footprint,
    // cap-aware foundation and independent root as the eventual real outpost.
    const {row,raised}=make(site)!, old=here.outposts ?? [], under=new Map<number,readonly Under[]>();
    for(const o of old) { under.set(hallAt(o.n),o.cells); if(o.road) under.set(roadAt(o.n),o.road); }
    under.set(hallAt(row.n),underPlan(raised.cubes));
    const there=withOutposts(here,[...old,row],n=>under.get(n),height), post=outpostsOf(there).find(o=>o.n===row.n), root=post && rootAt(roomId,seed,there,post);
    if(!root)return false;
    const all=room.all.map(o=>o.index===here.index?there:o);
    // Probe smaller footprints first to establish one feasible required
    // destination. A bounded search cannot accept without an actual lot/road
    // plan. The encompassing scout budget also bounds how many sites are tried.
    const area=(name:string)=>{const s=towns!.structures[structureOf(name)];return s.width*s.depth*towns!.tilesets[s.tileset].tileSize**2;};
    const names=[...new Set(room.names)].sort((a,b)=>area(a)-area(b));
    const possible=function*():Seeking<boolean>{
      for(const name of names) {
        const structure=structureOf(name),def=towns!.structures[structure], complex=intricate(def);
        // A compact alternative can prove a useful root without spending the
        // full-size search budget at every candidate. Actual placement still
        // prefers the original full-size budget when it grows there.
        const compact=!!towns!.compactStructures?.[structure];
        if(compact ? yield* seekingLot(roomId,seed,there,all,root,name,[],120000,180000) : yield* atMost(seekingLot(roomId,seed,there,all,root,name),complex?520000:120000)) return true;
      }
      return false;
    };
    const complex=names.some(name=>intricate(towns!.structures[structureOf(name)]));
    return (yield* atMost(possible(),complex?1560000:360000)) === true;
  };
  const most = room ? ALL*4 : ALL;
  const site = yield* atMost(seekOutpost(out,seed,here.name,posts,wants,land,press,!!forRoom,witness||undefined,
    site => stands(here.index, half, site.front, layoutOf(seed, site), out.building, structure)),most,most);
  return site?make(site):undefined;
}

// ---- Roads, and the buildings along them ----

/** Where roads of a town's start, all by the same rules from there on: an outpost's door, or the hall's gates. */
export interface Root {
  n: number;                             // as its lots say (LotRow post)
  door: Cell;                            // an outpost's, or the cell before the front gate
  starts: readonly Start[];
  box: Box;                              // all the land a search from it reads
  near(x: number, z: number): boolean;   // whether what is at it may be there
}
/** The one of an outpost, or of the hall, with its people's own gates. undefined: a town without any. */
export function rootAt(roomId: string, seed: number, here: TownHere, post?: Outpost): Root | undefined {
  const {near, order} = towns!.outposts!.grows!, wide = streetRules().road.size, reach = near + 24, {site, plan} = here;
  const height = (x: number, z: number) => Math.round(groundAt(roomId, seed, x, z)) + 0;
  if (!order.length) return undefined;
  // A town on land left as it is starts at its hall's door just as an outpost does at its own.
  const own = post ?? hallOf(here);
  if (own) {
    const post = own, near = (own.name === undefined ? 0 : here.natural!.size >> 1) + towns!.outposts!.grows!.near, reach = near + 24;
    // Where its first road is a stair right at the door that starts where the ground is, as it did.
    const door = {x: post.doorX, z: post.doorZ}, level = here.paved?.(door.x, door.z), starts = [startOf(post, level !== undefined && level < Infinity ? level : height(door.x, door.z))];
    // One with a road from before there were pieces goes on from anywhere along that.
    for (const o of [post, ...plotsOf(here, post)]) for (const [i, c] of (o.road ?? []).entries()) if (i % 3 === 0 && !c.stair)
      for (let d = 0; d < 4; d++) starts.push(startAt(c, d, c.top ?? c.y, wide));
    return {n: post.name === undefined ? post.n : HALL, door, starts, box: {x: post.x - reach, z: post.z - reach, wide: 2 * reach + 1, deep: 2 * reach + 1}, near: (x, z) => (x - post.x) ** 2 + (z - post.z) ** 2 <= near ** 2};
  }
  const tile = wide + 2, starts = plan.gates.map(({out, side}) => {
    // Straight on from the street through it, just outside.
    const at = Math.floor((side & 1 ? out.z : out.x) / tile) * tile + 1 + (wide >> 1), edge = side < 2 ? site.size : -1;
    return startAt(side & 1 ? {x: site.x + edge, z: site.z + at} : {x: site.x + at, z: site.z + edge}, side, site.base, wide);
  });
  if (!starts.length) return undefined;
  const off = (at: number, from: number) => Math.max(from - at, 0, at - (from + site.size - 1));
  return {n: HALL, door: {x: starts[0].x, z: starts[0].z}, starts, box: {x: site.x - reach, z: site.z - reach, wide: site.size + 2 * reach, deep: site.size + 2 * reach},
    near: (x, z) => Math.hypot(off(x, site.x), off(z, site.z)) <= near - (towns!.outposts!.plot >> 1)};
}
/** Where this building goes at a root, as it will be kept: every piece of the way to it that isn't there yet, in the order they are laid, and
 * then itself. undefined: there is no room for it. */
export const chooseLot = (...of: Parameters<typeof seekingLot>): LotRow[] | undefined => finish(seekingLot(...of));
/** The same a little at a time. aside: ground kept for others to come (roomFor), where no building of its own goes. Roads may well go where theirs are to be, but no fence. */
export function* seekingLot(roomId: string, seed: number, here: TownHere, all: readonly TownHere[], root: Root, name: string, aside: readonly LotRow[] = [], fullLimit=ALL, compactLimit=ALL): Seeking<LotRow[] | undefined> {
  const structure=structureOf(name), compact=here.natural?towns!.compactStructures?.[structure]:undefined;
  const full=fullLimit>0 ? yield* seekingLotOf(roomId,seed,here,all,root,name,aside,structure,fullLimit) : undefined;
  if(full || !compact || compactLimit<=0) return full;
  return yield* seekingLotOf(roomId,seed,here,all,root,name,aside,compact,compactLimit);
}
function* seekingLotOf(roomId:string,seed:number,here:TownHere,all:readonly TownHere[],root:Root,name:string,aside:readonly LotRow[],structure:string,limit:number):Seeking<LotRow[]|undefined> {
  const {gap}=towns!.outposts!.grows!, rules=streetRules(),ground=groundRules();
  const ways = new Set(aside.flatMap(o => { const p = pieceOf(o); return p ? rowsOf(p).flat().map(c => c.x + ',' + c.z) : []; }));
  const things = thingsOut([...all, {...here, outposts: aside.filter(o => !pieceOf(o)).map(o => ({...o, cells: [], road: []}))}]), {built} = things, open = openIn(roomId, seed, here, built), land = streetland(roomId, seed, here, things, open, root.door);
  const pieces = (here.outposts ?? []).flatMap(o => { const p = pieceOf(o); return p ? [{...p, post: o.post}] : []; }), ahead = overOf(rules, pieces);
  const lots = here.outposts?.filter(o => o.name !== undefined) ?? [], first = lots.reduce((n, o) => Math.max(n, o.n + 1), LOT), roll = mix(seed, root.door.x, root.door.z, 0x6c74 + first) >>> 0;
  type Plot = {at: Cell, front: number, half: Cell, bed: Bed};
  // Yield between WFC attempts, so checking a difficult site does not stall a
  // server turn, and count those apart: a plan that takes many has as much of the
  // land looked at as any. The layout is memoized (towns.ts) for the actual commit.
  const layouts = new Map<string, boolean>(), lays = function*({at:{x,z},front,half}:Plot):Seeking<boolean> {
    const key = x + ',' + z + ',' + front, existing = layouts.get(key);
    if (existing !== undefined) return existing;
    const valid = yield* stands(here.index, half, front, layoutOf(seed,{x,z}), name, structure);
    layouts.set(key, valid); return valid;
  };
  // Nothing stands right beside anybody's door: neither a fence before one there is by now, nor a new door behind a fence.
  const beside = (a: Cell, x: number, z: number) => Math.abs(a.x - x) <= 1 && Math.abs(a.z - z) <= 1, edges = pieces.flatMap(p => edgesOf(rules, p));
  // A building needs that much round it free of anybody's fence, so none is put there while its ground is kept for it.
  const kept = aside.filter(o => !pieceOf(o)), round = (x: number, z: number) => kept.some(o => x >= o.minX - gap && x <= o.maxX + gap && z >= o.minZ - gap && z <= o.maxZ + gap);
  const doors = [...here.outposts?.filter(o => !isStreet(o.name)) ?? [], ...kept].map(o => ({x: o.doorX, z: o.doorZ}));
  // It leaves its root's roads somewhere to go on to, as long as there is anywhere.
  const roads = pieces.filter(p => p.post === root.n), leading = (more: readonly Piece[], taken: (x: number, z: number) => boolean) => leads(rules, ground, root.starts, [...roads, ...more], land, root.near, taken);
  const onward = leading([], () => false);
  const site = yield* atMost(seekStreet<Plot>(rules, ground, roll, root.starts, roads, land, root.near, (at, d, y, over, top) => {
    const front = (d + 2) & 3, half = plotOf(front, structure), {step: s, out: [dx, dz]} = lie(half, front, structure), wide = lanesOf(structure, front);
    // At its end, or so many stairs from there.
    for (let n = 0; n <= ground.steps; n++) {
      const x = at.x - s.x - n * dx, z = at.z - s.z - n * dz, round = Math.max(half.x, half.z) + gap;
      if (!root.near(x, z)) continue;
      const bed = standing(land, x, z, half, front, structure, c => top(c.x, c.z) ?? land.road(c.x, c.z));
      if (!bed || bed.steps !== n || Math.abs(bed.foot-y)>LEVEL) continue;
      const free = (i: number, j: number) => !over(i, j) && !ahead(i, j) && !ways.has(i + ',' + j);
      if (bed.cells.some(c => !free(c.x, c.z)) || edges.some(e => beside(bed.door, e.x, e.z))) continue;
      // All of the way out of a wide door comes down somewhere.
      if (wide.some(w => { const i = at.x + (dz && w), j = at.z + (dx && w); return Math.abs((top(i,j) ?? land.road(i,j) ?? land.height(i,j))-bed.foot)>LEVEL; })) continue;
      let clear = !keptClear(seed, x, z, round, here);
      for (let i = x - half.x - gap; clear && i < x + half.x + gap; i++) for (let j = z - half.z - gap; clear && j < z + half.z + gap; j++)
        // A tree may stand beside it, but nothing somebody built, and it leans on no town's walls.
        clear = i < x - half.x || j < z - half.z || i >= x + half.x || j >= z + half.z ? !built.has(i + ',' + j) && !within(here, i, j, apron) : free(i, j);
      if (clear) return {at: {x, z}, front, half, bed};
    }
    return undefined;
  }, undefined, (more, {at, half, bed}) => {
    const own = new Set([...more.flatMap(p => rowsOf(p).flat()), ...bed.cells].map(c => c.x + ',' + c.z));
    return !onward || leading(more, (x, z) => own.has(x + ',' + z) || x >= at.x - half.x - gap && z >= at.z - half.z - gap && x < at.x + half.x + gap && z < at.z + half.z + gap);
  }, undefined, lays), limit, limit);
  if (!site) return undefined;
  const {at: {x, z}, half, bed} = site.end, stairs = new Set(bed.cells.map(c => c.x + ',' + c.z)), row = {post: root.n};
  const by = (i: number, j: number) => i >= x - half.x - 1 && i <= x + half.x && j >= z - half.z - 1 && j <= z + half.z ||
    [-1, 0, 1].some(a => [-1, 0, 1].some(b => stairs.has((i + a) + ',' + (j + b)) || i + a === bed.door.x && j + b === bed.door.z));
  const lined = edged(rules, ground, roll, root.starts[0], pieces, site.pieces, land, (i, j) => land.road(i, j) === undefined && land.open(i, j) && !by(i, j) && !round(i, j) && !ways.has(i + ',' + j) && !doors.some(d => beside(d, i, j)));
  return [...lined.map((p, i) => laneRow(p, first + i, root.n)), {...row, n: first + lined.length, name, x, z, minX: x - half.x, minZ: z - half.z, maxX: x + half.x - 1, maxZ: z + half.z - 1,
    base: bed.base, doorX: bed.door.x, doorZ: bed.door.z, way: packWay([bed.door])+(structure!==structureOf(name)?','+structure:'')}];
}

/** Where buildings that ask for much room would go if they were the next to come, one after the other, each with the way to it: ground for the others to leave
 * free until those come. roots: the root of a town's roads, as it is to be tried first and then after that. One that there is no room for has no part in it. */
export const roomFor = (...of: Parameters<typeof seekingRoom>): LotRow[][] => finish(seekingRoom(...of));
export function* seekingRoom(roomId: string, seed: number, here: TownHere, all: readonly TownHere[], roots: readonly Root[], names: readonly string[]): Seeking<LotRow[][]> {
  const found: LotRow[][] = [];
  for (const name of names) {
    // As if those before it were laid out there, with nothing of them standing yet.
    const then = {...here, outposts: [...here.outposts ?? [], ...found.flat().map(o => ({...o, cells: []}))]};
    for (const root of roots) {
      const laid = yield* seekingLot(roomId, seed, then, all.map(o => o.index === here.index ? then : o), root, name);
      if (laid) { found.push(laid); break; }
    }
  }
  return found;
}

// ---- A wall on land left as it is ----

/** For whoever looks for ways: the line that a town's wall is on, or undefined without one. */
export const walledIn = (here: TownHere): {x: number, z: number, size: number} | undefined => here.natural && here.outposts?.some(o => o.name === RING) ? here.natural : undefined;
const BARE = 40, PIECE = 6;
/** The wall of a town on such land as it will be kept: first as many roads out through it as the game says and the land has room for, each from its hall over another
 * side, and then every piece of it, those nearest to a gate first. It goes round the edge of the square the hall was looked for in. Each piece is a building of its
 * own with its door to the inside, its floor over the highest ground under it and footing down to the lowest, so the wall goes up and down with the land. Where no
 * piece can stand it has a gap, and over the roads. here: with its hall. []: there is no way out for a road, so there will be none. */
export const wallFor = (...of: Parameters<typeof seekingWall>): LotRow[] => finish(seekingWall(...of));
export function* seekingWall(roomId: string, seed: number, here: TownHere): Seeking<LotRow[]> {
  const {runs, gates, deep} = towns!.ring!.land!, square = here.natural!, {x: x0, z: z0, size: n} = square, thick = wallDeep(), root = rootAt(roomId, seed, here);
  if (!root) return [];
  const rules = streetRules(), ground = groundRules(), wide = rules.road.size, things = thingsOut([here]), open = openIn(roomId, seed, here, things.built);
  const under = streetland(roomId, seed, here, things, open, root.door), roads: Piece[] = [], paved = new Map<string, number>(), used = new Set<number>();
  const land: Streetland = {...under, road: (x, z) => paved.get(x + ',' + z) ?? under.road(x, z)};
  const one = {...rules, path: {...rules.path, most: 1}}, room = wide * 2 + rules.path.size; // of a path there is only the first piece, and that isn't laid
  /** How far outside each side a cell is, 0 for the first of them. */
  const outs = (x: number, z: number) => [0, 1, 2, 3].filter(d => beyond(square, {minX: x, maxX: x, minZ: z, maxZ: z}, d) >= 0);
  /** A cell of the wall's line on a side: so far along it, and so far in from its edge. Each side has one of its corners. */
  const cell = (d: number, along: number, in_: number): Cell => d === 0 ? {x: x0 + along, z: z0 + n - 1 - in_} : d === 1 ? {x: x0 + n - 1 - in_, z: z0 + thick + along} :
    d === 2 ? {x: x0 + thick + along, z: z0 + in_} : {x: x0 + in_, z: z0 + along};
  while (used.size < gates) {
    // The middle of a road, of which no cell may lie in the line of a side that has its road, nor of two at once: past a corner.
    const near = (x: number, z: number) => {
      const road = {minX: x - (wide >> 1), maxX: x + (wide - 1 >> 1), minZ: z - (wide >> 1), maxZ: z + (wide - 1 >> 1)}, on = [0, 1, 2, 3].filter(d => beyond(square, road, d) >= -thick);
      return !on.length || on.length === 1 && !used.has(on[0]) && beyond(square, road, on[0]) < room + wide * 2;
    };
    const found = yield* atMost(seekStreet<number>(one, ground, mix(seed, x0, z0, 0x7761 + used.size) >>> 0, root.starts, roads, land, near, (at, _d, _y, over) => {
      const [side, more] = outs(at.x, at.z);
      if (side === undefined || more !== undefined || used.has(side) || beyond(square, {minX: at.x, maxX: at.x, minZ: at.z, maxZ: at.z}, side) < wide + rules.path.size) return undefined;
      // Straight out through the line: a road along it leaves no room for a wall.
      let crossed = 0;
      for (let i = 0; i < n - thick; i++) for (let j = 0; j < thick + 3; j++) { const c = cell(side, i, j); if (over(c.x, c.z)) { crossed++; break; } }
      return crossed <= wide ? side : undefined;
    }, undefined, undefined, p => { const [side, more] = outs(p.x + (wide >> 1), p.z + (wide >> 1)); return side !== undefined && more === undefined && !used.has(side); }), ALL);
    if (!found) break;
    used.add(found.end);
    for (const p of found.pieces) {
      if (p.kind !== 'road') break;
      roads.push(p);
      for (const c of rowsOf(p).flat()) { const k = c.x + ',' + c.z; if (!paved.has(k)) paved.set(k, painted(p) ? under.height(c.x,c.z) : c.up === undefined ? c.y : Infinity); } // whoever is there first, as everywhere
      if (beyond(square, {minX: p.x, minZ: p.z, maxX: p.x + wide - 1, maxZ: p.z + wide - 1}, found.end) >= wide - 1) break; // all of it outside
    }
  }
  if (!used.size) return [];
  type Stands = {x: number, z: number, half: Cell, bed: Bed, structure: string};
  const pieces: Stands[] = [], stairs = new Set<string>(), inside = (x: number, z: number) => x >= x0 + thick && z >= z0 + thick && x < x0 + n - thick && z < z0 + n - thick;
  for (let d = 0; d < 4; d++) {
    const front = (d + 2) & 3, long = n - thick, [dx, dz] = step[front], best: {cost: number, stands?: Stands, next: number}[] = [];
    best[long] = {cost: 0, next: long};
    for (let i = long - 1; i >= 0; i--) {
      yield 100;
      const crossed = Array.from({length: thick}, (_, j) => cell(d, i, j)).some(c => land.road(c.x, c.z) !== undefined);
      best[i] = {cost: best[i + 1].cost + (crossed ? 0 : BARE), next: i + 1};
      for (const structure of runs) {
        const half = plotOf(front, structure), length = 2 * (d & 1 ? half.z : half.x);
        if (i + length > long || best[i + length].cost + PIECE >= best[i].cost) continue;
        const a = cell(d, i, thick - 1), b = cell(d, i + length - 1, 0), x = Math.min(a.x, b.x) + half.x, z = Math.min(a.z, b.z) + half.z;
        const bed = standing(land, x, z, half, front, structure, c => land.road(c.x, c.z), deep);
        yield 20;
        // Its door comes out inside the wall, where nothing of that is, nor the stairs of one round the corner, with a step to stand on before it.
        if (!bed || ![...bed.cells, bed.door, {x: bed.door.x + dx, z: bed.door.z + dz}].every(c => inside(c.x, c.z) && !stairs.has(c.x + ',' + c.z)) || !land.open(bed.door.x, bed.door.z)) continue;
        const cost = best[i + length].cost + PIECE + (mix(seed, x, z, 0x7270) >>> 0) % 3 + Math.min(deep, Math.max(...[-half.x, half.x - 1].flatMap(p => [-half.z, half.z - 1].map(q => bed.base - land.height(x + p, z + q)))));
        if (cost < best[i].cost) best[i] = {cost, stands: {x, z, half, bed, structure}, next: i + length};
      }
    }
    for (let i = 0; i < long; i = best[i].next) if (best[i].stands) pieces.push(best[i].stands!);
    for (const {bed} of pieces) for (const c of [...bed.cells, bed.door]) stairs.add(c.x + ',' + c.z);
  }
  const ways = roads.filter(p => outs(p.x + (wide >> 1), p.z + (wide >> 1)).length), off = (o: Cell) => Math.min(...ways.map(p => Math.hypot(p.x + wide / 2 - o.x, p.z + wide / 2 - o.z)));
  const first = (here.outposts ?? []).reduce((most, o) => Math.max(most, o.n + 1), LOT);
  return [...roads.map((p, i) => laneRow(p, first + i, HALL)), ...pieces.map(p => ({p, by: off(p)})).sort((a, b) => a.by - b.by).map(({p: {x, z, half, bed, structure}}, i): LotRow =>
    ({n: first + roads.length + i, post: HALL, name: RING, x, z, minX: x - half.x, minZ: z - half.z, maxX: x + half.x - 1, maxZ: z + half.z - 1,
      base: bed.base, doorX: bed.door.x, doorZ: bed.door.z, way: packWay([bed.door]) + ',' + structure}))];
}
/** A piece of a road as it is kept. */
function laneRow(p: Piece, n: number, post: number): LotRow {
  const {size} = streetRules()[p.kind], door = threshold(p);
  return {n, post, name: p.kind, x: p.x + (size >> 1), z: p.z + (size >> 1), minX: p.x, minZ: p.z, maxX: p.x + size - 1, maxZ: p.z + size - 1, base: p.y, doorX: door.x, doorZ: door.z, way: packPiece(p)};
}
