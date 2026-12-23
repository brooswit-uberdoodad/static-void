// What a town builds outside its walls: outposts, each a small hall, and the road
// from its door back towards the town. outposts.ts picks the place; this file knows
// the ground there, and what goes up on it.
//
// The ground is never levelled for one, since the land is the seed's and everybody
// has it already. An outpost has its floor at a whole height instead, level with the
// ground at its door, and stands on `footing` where the ground falls away under it.
// So its blocks are all there is to know about it: outside a town, a cell that a begun
// work has blocks over is a column (walk.ts) from then on, with its base at the lowest
// of them, standing or not, and every other cell is open ground.
//
// To the town's books an outpost is two more of its works, a hall and a road, with
// numbers of their own from OUT on: its order of works stays what it was.
//
// What a town builds round an outpost, along its roads, is kept the same way, a building and the road to it
// from the nearest of those: a lot. It has a number from LOT on where outposts count from 0, and says which of them it is at.
import {begins, LEVEL, SIDES, flight, floorOver, footOf, isCourse, laneOf, laying, packRoad, rowsOf, type Budget, type Laid, type Road, type Roadland} from './grades';
import {seekLot, seekOutpost, type Box, type Cell, type Land, type Post, type Site, type Want} from './outposts';
import {atMost, finish, type Seeking} from './seeking';
import {mix} from './terrain';
import {buildable, gradeAt, heightAt, keptClear, landChunk, landKnown, seaOf, shapeOf, size, townsOf, towns, type TownHere} from './survey';
import {doorway, raise, roadWide, surfaceOf, turned, type Raised} from './towns';

/** One as it is kept: all it was when it was laid out, whatever the game's numbers are by now. */
export interface OutpostRow {
  n: number;
  x: number; z: number;                  // its middle
  minX: number; minZ: number; maxX: number; maxZ: number; // its plot, both ends in it
  base: number;                          // its floor
  doorX: number; doorZ: number;          // the cell in front of its door, on open ground, where y is 0 (walk.ts)
  way: string;                           // from the town's nearest door to that one: one cell after another (packWay), or the course of a wide road (grades.ts)
}
/** A building of the town's round one of them, kept the same way; `way` is from the roads there. */
export interface LotRow extends OutpostRow {
  post: number;                          // the outpost it is at
  name: string;                          // which building it is
}
/** One and the cells its works have blocks over, planned or there, and how high the lowest is:
 * the hall's, and the road's once that is begun. */
export interface Outpost extends OutpostRow, Partial<Pick<LotRow, 'post' | 'name'>> {cells: readonly Under[]; road?: readonly Under[]}
/** top: how high somebody walks over it, y by default. stair: that is a stair. */
export type Under = Cell & {y: number, top?: number, stair?: boolean};
/** The numbers of an outpost's works. */
export const OUT = 1000;
export const hallAt = (n: number) => OUT + 2 * n;
export const roadAt = (n: number) => OUT + 2 * n + 1;
/** One that was laid a cell wide, before a game had `grades`: the work that makes it as wide as the town's streets. */
export const wideAt = (n: number) => OUT + roadAt(n);
/** The number of an outpost's first lot, and of all lots after that: there are never so many outposts. */
export const LOT = 64;
/** Which outpost or lot a work belongs to, or undefined for one of the town's own. */
export const outpostAt = (work: number): number | undefined => work < OUT ? undefined : (work - OUT) % OUT >> 1;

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
const structureOf = (name: string) => towns!.buildings[name].structure;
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
    top?: (c: Cell) => number | undefined): Bed | undefined {
  const g = towns!.grades!, {min, wide, long, step: s, out: [dx, dz]} = lie(half, front, structure), x0 = x + min.x, z0 = z + min.z;
  const base = floorOver(height, x0, z0, x0 + wide - 1, z0 + long - 1), door = {x: x + s.x, z: z + s.z};
  for (let i = 0; i < wide; i++) for (let j = 0; j < long; j++) if (base - footOf(height(x0 + i, z0 + j), base) > g.deep) return undefined;
  const lanes = lanesOf(structure, front).map(n => ({x: door.x + (dz && n), z: door.z + (dx && n)}));
  const stairs = flight(g, height, base, door, lanes, front, top);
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
    for (let seed = 1; !made && seed < 32; seed++) made = raise(towns!, 0, {kind: 'building', name: structure, structure, seed, tx: 0, tz: 0, turns, door}, shapeOf);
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
/** A road's middle, cell by cell from what it leads on from to a door. */
export const wayOf = (text: string): Cell[] => isCourse(text) ? laneOf(text) : unpackWay(text);
/** Every cell of one. */
const cellsOf = (text: string): Cell[] => isCourse(text) ? rowsOf(text).flat() : unpackWay(text);

/** Stairs or a road, in the world, each cell on its footing. */
function pave(height: (x: number, z: number) => number, town: number, cells: readonly Laid[]): Raised['cubes'] {
  const def = towns!, g = def.grades!, paint = (id: number) => def.towns[town].paint?.[id] ?? id;
  return cells.flatMap(({x, z, y, up}) => {
    const out: Raised['cubes'] = [];
    for (let foot = footOf(height(x, z), y); foot < y; foot++) out.push({id: paint(g.footing), x, y: foot, z, turns: 0});
    // A ramp rises to the north as it is, and a turn takes that to the west (mason.ts).
    return [...out, up === undefined ? {id: surfaceOf(def, town), x, y, z, turns: 0} : {id: paint(g.stair), x, y, z, turns: (4 - up) & 3}];
  });
}
/** A building on this site, in the world, in the order it goes up: its footing first, then its stairs from the ground up. */
function hallOn(height: (x: number, z: number) => number, town: number, at: Cell, half: Cell, front: number, base: number, seed: number, name: string,
    stairs: readonly Laid[] = []): Raised {
  const def = towns!, out = def.outposts!, structure = structureOf(name), {turns, door, min} = lie(half, front, structure);
  const made = raise(def, town, {kind: 'building', name, structure, seed, tx: 0, tz: 0, turns, door}, shapeOf);
  if (!made) throw Error('No layout for the ' + name + ' of an outpost');
  const put = <T extends {x: number, y: number, z: number}>(c: T): T => ({...c, x: c.x + at.x + min.x, y: c.y + base, z: c.z + at.z + min.z});
  const cubes = made.cubes.map(put), under: typeof cubes = [], done = new Set<string>(), footing = def.towns[town].paint?.[out.footing] ?? out.footing;
  for (const c of cubes) {
    const k = c.x + ',' + c.z;
    if (done.has(k)) continue; // from the ground up: the first over a cell is the lowest
    done.add(k);
    for (let y = def.grades ? footOf(height(c.x, c.z), c.y) : Math.max(base - out.deep, Math.floor(height(c.x, c.z) + STEP)); y < c.y; y++) under.push({id: footing, x: c.x, y, z: c.z, turns: 0});
  }
  under.sort((a, b) => a.y - b.y);
  return {cubes: [...under, ...pave(height, town, [...stairs].reverse()), ...cubes], spots: made.spots.map(put), stations: made.stations.map(put)};
}
const layoutOf = (seed: number, {x, z}: Cell) => mix(seed, x, z, 0x6f70) >>> 0;
/** What is built on a lot, or undefined if the game's building isn't the size any more that the lot was laid out for. */
export function raiseLot(roomId: string, seed: number, here: TownHere, row: LotRow): Raised | undefined {
  const front = row.doorZ > row.maxZ ? 0 : row.doorX > row.maxX ? 1 : row.doorZ < row.minZ ? 2 : 3, structure = towns!.buildings[row.name]?.structure;
  if (!structure) return undefined;
  const half = plotOf(front, structure), {step: door, out: [dx, dz]} = lie(half, front, structure), height = (x: number, z: number) => groundAt(roomId, seed, x, z);
  if (row.x - half.x !== row.minX || row.z - half.z !== row.minZ) return undefined;
  // How far its door comes out from its plot is how many stairs it was laid out with.
  const x = row.doorX - row.x - door.x, z = row.doorZ - row.z - door.z, steps = x * dx + z * dz;
  if (x !== dx * steps || z !== dz * steps || steps && !towns!.grades) return undefined;
  const bed = steps ? bedOn(height, row.x, row.z, half, front, structure, c => here.paved?.(c.x, c.z)) : undefined;
  if (steps && (bed?.steps !== steps || bed.base !== row.base)) return undefined;
  return hallOn(height, here.index, row, half, front, row.base, layoutOf(seed, row), row.name, bed?.cells);
}
/** The road from an outpost back towards its town, from its door on, or from a lot's: over ground that is as good as level
 * with a whole height, and not where two such meet, nor where one lies already. None where there is no such ground.
 * With `grades` (towns.ts) it is as wide as the town's streets instead, and goes along with the land, but for one laid out before that (seekingWide). */
export function roadOn(roomId: string, seed: number, here: TownHere, row: OutpostRow): Raised | undefined {
  if (isCourse(row.way)) {
    const road = towns!.grades && finish(wideOn(roomId, seed, here, row, () => true, row.way));
    return road && laidOut(roomId, seed, here, road);
  }
  const cells: Cell[] = [], ys: number[] = [];
  for (const c of unpackWay(row.way).reverse()) {
    const h = groundAt(roomId, seed, c.x, c.z), y = Math.round(h) + 0 /* never -0 */, last = cells.length - 1;
    if (within(here, c.x, c.z) || Math.abs(h - y) > STEP - HAIR || here.raised?.(c.x, c.z) !== undefined || meets(here, c, y) ||
        last >= 0 && ys[last] !== y && Math.max(Math.abs(cells[last].x - c.x), Math.abs(cells[last].z - c.z)) < 2) continue;
    cells.push(c); ys.push(y);
  }
  return cells.length ? raise(towns!, here.index, {kind: 'road', name: 'road', structure: '', seed: 0, tx: 0, tz: 0, turns: 0, cells, ys}, shapeOf) : undefined;
}
const laidOut = (roomId: string, seed: number, here: TownHere, road: Road): Raised | undefined =>
  road.cells.length ? {cubes: pave((x, z) => groundAt(roomId, seed, x, z), here.index, road.cells), spots: [], stations: []} : undefined;
const frontOf = (o: OutpostRow): number => o.doorZ > o.maxZ ? 0 : o.doorX > o.maxX ? 1 : o.doorZ < o.minZ ? 2 : 3;
/** A road as wide as the streets from a door on. open: where it may go, near: and its middle. course: the one it has to take. */
function wideOn(roomId: string, seed: number, here: TownHere, row: OutpostRow, open: Roadland['open'], course?: string, near?: Roadland['near']): Seeking<Road | undefined> {
  const height = (x: number, z: number) => groundAt(roomId, seed, x, z), {doorX: x, doorZ: z} = row;
  return laying(towns!.grades!, {height, open, near, lies: liesFor(here, height, row.n)}, {x, z, y: here.paved?.(x, z) ?? Math.round(height(x, z)) + 0}, frontOf(row), roadWide(towns!), undefined, course);
}
/** What there is to lay to make a road that was laid out a cell wide as wide as the streets: over that, or as near it as there is room.
 * Nothing of what lies there moves, and all else is new. None where there is no room, or nothing to add. all: every town there is.
 * way: its course, for one that isn't begun: with that it is laid out as any is now (roadOn), and what this gives is all of it. */
export function* seekingWide(roomId: string, seed: number, here: TownHere, row: OutpostRow, all: readonly TownHere[]): Seeking<{raised: Raised, way: string} | undefined> {
  const {built, taken} = thingsOut(all.map(t => t.index === here.index ? here : t)), open = openIn(roomId, seed, here, built), way = unpackWay(row.way);
  for (const c of way) taken.delete(c.x + ',' + c.z);
  for (const by of NEARER) {
    const road = yield* wideOn(roomId, seed, here, row, (x, z) => !taken.has(x + ',' + z) && open(x, z), undefined, roundWay(way, by));
    const raised = road && laidOut(roomId, seed, here, road);
    if (road) return raised && {raised, way: road.course};
  }
  return undefined;
}
/** The ground so near a way, and about how far it is from there to its start. */
const roundWay = (way: readonly Cell[], by: number): Roadland['near'] => {
  const all = new Map<number, number>(), key = (x: number, z: number) => (x + 0x8000) * 0x10000 + z + 0x8000;
  let far = 0;
  for (const [n, c] of way.entries()) {
    if (n) far += Math.abs(c.x - way[n - 1].x) + Math.abs(c.z - way[n - 1].z);
    for (let i = -by; i <= by; i++) for (let j = -by; j <= by; j++) { const k = key(c.x + i, c.z + j), d = far + Math.abs(i) + Math.abs(j); if (d < (all.get(k) ?? Infinity)) all.set(k, d); }
  }
  return (x, z) => all.get(key(x, z));
};
/** Where a road of a town's comes in: the outermost cells of its gates, all of a street's width, or anywhere a way leads through it that has none. */
const edges = new WeakMap<TownHere['plan'], Set<string>>();
function comesIn(here: TownHere, x: number, z: number): boolean {
  const {gates} = here.plan, {site} = here;
  if (!gates.length) return through(here, x, z);
  let all = edges.get(here.plan);
  if (!all) {
    edges.set(here.plan, all = new Set());
    const wide = roadWide(towns!), tile = wide + 2;
    for (const {out, side} of gates) for (let i = 1; i <= wide; i++) {
      const at = Math.floor((side & 1 ? out.z : out.x) / tile) * tile + i, edge = side < 2 ? site.size - 1 : 0;
      all.add(side & 1 ? edge + ',' + at : at + ',' + edge);
    }
  }
  return all.has((x - site.x) + ',' + (z - site.z));
}
/** What a road of a town's meets (grades.ts): the roads that lie there, its own ground, or the open ground before an outpost that has no road.
 * n: whose road it is, if it is one there already: what was laid after that leads on from it, and it goes on by. */
function liesFor(here: TownHere, height: (x: number, z: number) => number, n?: number): Roadland['lies'] {
  const doors = new Map<string, number>();
  for (const o of here.outposts ?? []) if (o.name === undefined && o.n !== n && !o.road?.length) {
    const y = Math.round(height(o.doorX, o.doorZ)) + 0;
    for (const c of rowsOf(packRoad({x: o.doorX, z: o.doorZ}, [frontOf(o)], roadWide(towns!))).flat()) doors.set(c.x + ',' + c.z, Math.abs(height(c.x, c.z) - y) <= LEVEL ? y : Infinity);
  }
  return (x, z) => {
    const road = here.paved?.(x, z);
    if (road !== undefined) {
      const whose = n === undefined ? -1 : Math.min(...here.worksAt(x, z).filter(w => w >= OUT && w & 1).map(w => outpostAt(w)!));
      return whose < (n ?? 0) ? {join: road} : {pass: road, own: whose === n};
    }
    if (within(here, x, z)) return {join: comesIn(here, x, z) ? here.site.base : Infinity, bare: true};
    const door = doors.get(x + ',' + z);
    return door === undefined ? undefined : {join: door, bare: true};
  };
}
/** Whether a road that is there already goes by a cell at another height. */
const meets = (here: TownHere, {x, z}: Cell, y: number) => [-1, 0, 1].some(i => [-1, 0, 1].some(j => {
  const by = here.raised?.(x + i, z + j);
  return by !== undefined && by !== y && here.worksAt(x + i, z + j).some(w => w >= OUT && w & 1);
}));
const within = ({site}: TownHere, x: number, z: number) => x >= site.x && z >= site.z && x < site.x + site.size && z < site.z + site.size;

const wider = new WeakMap<TownHere, Map<string, TownHere>>();
/** The same town with its outposts. One without any is itself. cells: where a work of theirs has blocks, or undefined for one not begun. */
export function withOutposts(here: TownHere, rows: readonly (OutpostRow | LotRow)[], cells: (work: number) => readonly Under[] | undefined): TownHere {
  if (!rows.length) return here;
  const outposts = rows.map(r => ({...r, cells: cells(hallAt(r.n)) ?? [], road: cells(roadAt(r.n)), more: cells(wideAt(r.n))}))
    .map(({more, ...o}) => ({...o, laid: [o.road ?? [], more ?? []], road: o.road && more ? [...o.road, ...more] : o.road})).sort((a, b) => a.n - b.n);
  let known = wider.get(here);
  if (!known) wider.set(here, known = new Map());
  const key = outposts.map(o => [o.n, o.x, o.z, o.base, o.cells.length, o.road?.length, o.way].join()).join('|');
  let t = known.get(key);
  if (!t) {
    const over = new Map<string, number[]>(), low = new Map<string, number>(), paved = new Map<string, number>();
    const mark = (c: Under, work: number) => {
      const k = c.x + ',' + c.z, list = over.get(k);
      low.set(k, Math.min(low.get(k) ?? c.y, c.y));
      if (!list) over.set(k, [work]); else if (!list.includes(work)) list.push(work);
    };
    for (const o of outposts) {
      for (const c of o.cells) mark(c, hallAt(o.n));
      for (const [i, part] of o.laid.entries()) for (const c of part) { mark(c, i ? wideAt(o.n) : roadAt(o.n)); paved.set(c.x + ',' + c.z, c.stair ? Infinity : c.top ?? c.y); }
    }
    t = {...here, outposts, raised: (x, z) => low.get(x + ',' + z), paved: (x, z) => paved.get(x + ',' + z), worksAt: (x, z) => within(here, x, z) ? here.worksAt(x, z) : over.get(x + ',' + z) ?? here.worksAt(x, z)};
    if (known.size >= 8) known.delete(known.keys().next().value!);
    known.set(key, t);
  }
  return t;
}
export const outpostOf = (here: TownHere, work: number): Outpost | undefined => here.outposts?.find(o => o.n === outpostAt(work));
/** A town's outposts alone, without the lots round them. */
export const outpostsOf = (here: TownHere): readonly Outpost[] => here.outposts?.filter(o => o.name === undefined) ?? [];
/** The outpost a work is at: its own, or one of its lots'. Undefined for one of the town itself. */
export function centreOf(here: TownHere, work: number): Outpost | undefined {
  const o = outpostOf(here, work);
  return o?.name === undefined ? o : here.outposts!.find(p => p.name === undefined && p.n === o.post);
}
/** An outpost and all its lots. */
export const plotsOf = (here: TownHere, post: Outpost): readonly Outpost[] => here.outposts!.filter(o => o === post || o.name !== undefined && o.post === post.n);
/** The ground round any of those. */
export const roundAll = (here: TownHere, post: Outpost, by: number) => {
  const all = plotsOf(here, post).map(o => roundOut(o, by));
  return (x: number, z: number): boolean => all.some(is => is(x, z));
};
/** An outpost and the ground round it. */
export const roundOut = (o: Outpost, by: number) => (x: number, z: number): boolean =>
  x >= o.minX - by && z >= o.minZ - by && x <= o.maxX + by && z <= o.maxZ + by;
/** The ground near its door that is in nobody's way: outside it, off its road or where that will be, and not straight out from the door. */
export const besideOf = (o: Outpost) => {
  const road = new Set((o.road ?? cellsOf(o.way)).map(c => c.x + ',' + c.z)), wide = o.doorX >= o.minX && o.doorX <= o.maxX;
  return (x: number, z: number): boolean => !roundOut(o, 0)(x, z) && !road.has(x + ',' + z) && Math.abs(wide ? x - o.doorX : z - o.doorZ) >= 3;
};
/** How high the floor of a work is. */
export const baseOf = (here: TownHere, work: number): number => outpostOf(here, work)?.base ?? here.site.base;

// ---- Where the next one goes ----

/** Whether somebody can walk through a cell of a town: over its roads and through its gates, once all of it stands. */
function through(t: TownHere, x: number, z: number): boolean {
  return t.worksAt(x, z).every(i => { const w = t.plan.works[i]; return !w || w.kind === 'road' || w.structure === towns!.ring?.gate; });
}
/** What is out in the country by now: built, what somebody can't walk through once it stands; taken, the roads and the cells in front of doors. */
function thingsOut(all: readonly TownHere[]) {
  const built = new Set<string>(), taken = new Set<string>();
  for (const o of all.flatMap(t => t.outposts ?? [])) {
    for (const c of o.cells) built.add(c.x + ',' + c.z);
    if (!o.cells.length) {
      for (let x = o.minX; x <= o.maxX; x++) for (let z = o.minZ; z <= o.maxZ; z++) built.add(x + ',' + z);
      // Its stairs will be between that and its door.
      const wide = o.doorX >= o.minX && o.doorX <= o.maxX, [dx, dz] = wide ? [0, o.doorZ > o.maxZ ? -1 : 1] : [o.doorX > o.maxX ? -1 : 1, 0];
      for (let x = o.doorX + dx, z = o.doorZ + dz; !(x >= o.minX && x <= o.maxX && z >= o.minZ && z <= o.maxZ) && Math.abs(x - o.doorX) + Math.abs(z - o.doorZ) <= 8; x += dx, z += dz)
        for (let n = -2; n <= 2; n++) built.add((wide ? x + n : x) + ',' + (wide ? z : z + n));
    }
    for (const c of o.road ?? cellsOf(o.way)) taken.add(c.x + ',' + c.z);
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
// How far from the way on foot a road may be laid, how many places are looked at for one, and for all that one search tries.
const BESIDE = 8, NEARER = [3, BESIDE, 2 * BESIDE], LOOKS = 60000, ALL = 900000;
/** For uneven ground (towns.ts grades): how a building would stand there, if there is room for its stairs, and the road to it. */
function bedsFor(roomId: string, seed: number, here: TownHere, {built, taken}: ReturnType<typeof thingsOut>, open: (x: number, z: number) => boolean,
    structure: string, plot: (side: number) => Cell) {
  const g = towns!.grades!, height = (x: number, z: number) => groundAt(roomId, seed, x, z), sea = seaOf(seed), known = new Map<string, Bed | undefined>(), meets = liesFor(here, height);
  const bed = ({x, z}: Cell, side: number): Bed | undefined => {
    const key = x + ',' + z + ',' + side;
    if (known.has(key)) return known.get(key);
    const half = plot(side), b = bedOn(height, x, z, half, side, structure, c => here.paved?.(c.x, c.z)), strip = b?.cells ?? [];
    const dry = sea === undefined || b !== undefined && [...strip, b.door, {x: x - half.x, z: z - half.z}, {x: x + half.x - 1, z: z - half.z}, {x: x - half.x, z: z + half.z - 1}, {x: x + half.x - 1, z: z + half.z - 1}, {x, z}]
      .every(c => height(c.x, c.z) >= sea + 1);
    const fits = b !== undefined && dry && open(b.door.x, b.door.z) && strip.every(c => open(c.x, c.z) && !taken.has(c.x + ',' + c.z) && !within(here, c.x, c.z)) &&
      begins(g, {height, lies: meets, open: (x, z) => open(x, z) && !taken.has(x + ',' + z)}, {...b.door, y: b.foot}, side, roadWide(towns!));
    known.set(key, fits ? b : undefined);
    return known.get(key);
  };
  const road = function* (at: Cell, side: number, way: readonly Cell[]): Seeking<{way: Cell[], course: string} | {stuck?: Cell}> {
    const b = bed(at, side), half = plot(side), budget: Budget = {left: LOOKS};
    if (!b) return {};
    const stairs = new Set(b.cells.map(c => c.x + ',' + c.z));
    const laid = yield* laying(g, {height, lies: meets, near: roundWay(way, BESIDE), open: (x, z) => {
      const k = x + ',' + z;
      return !stairs.has(k) && !taken.has(k) && !(x >= at.x - half.x && x < at.x + half.x && z >= at.z - half.z && z < at.z + half.z) && open(x, z);
    }}, {...b.door, y: b.foot}, side, roadWide(towns!), budget);
    return laid ? {way: laneOf(laid.course), course: laid.course} : {stuck: budget.got};
  };
  return {bed, road};
}
/** The land as outposts.ts asks about it: here is the town that wants one. all: every town there is, with its outposts. */
export function landFor(roomId: string, seed: number, here: TownHere, all: readonly TownHere[]): Land {
  const out = towns!.outposts!, height = (x: number, z: number) => groundAt(roomId, seed, x, z), half = {x: out.plot / 2, z: out.plot / 2};
  const things = thingsOut(all), {built, taken} = things, open = openIn(roomId, seed, here, built);
  const beds = towns!.grades && bedsFor(roomId, seed, here, things, open, structureOf(out.building), () => half);
  return {
    open, road: beds?.road,
    buildable: beds ? (x, z, _, front) => !!beds.bed({x, z}, front) : (x, z, r, front) => buildable(seed, x, z, r) && bedAt(height, x, z, half, front, out.deep) !== undefined,
    free: (x, z, r) => {
      if (keptClear(seed, x, z, r)) return false;
      for (let i = x - r; i <= x + r; i++) for (let j = z - r; j <= z + r; j++) if (taken.has(i + ',' + j) || !open(i, j)) return false;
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
export function* seekingOutpost(roomId: string, seed: number, here: TownHere, posts: readonly Post[], wants: readonly Want[], land: Land,
    press: readonly Cell[]): Seeking<Chosen | undefined> {
  const out = towns!.outposts!, site = yield* atMost(seekOutpost(out, seed, here.name, posts, wants, land, press), ALL);
  if (!site) return undefined;
  const height = (x: number, z: number) => groundAt(roomId, seed, x, z), half = plotOf(0), {x, z, front} = site;
  const bed = towns!.grades && bedOn(height, x, z, half, front, structureOf(out.building), c => here.paved?.(c.x, c.z));
  const base = bed ? bed.base : bedAt(height, x, z, half, front, out.deep)!, {step: door} = lie(half, front, structureOf(out.building));
  // The way there is to the middle of that side, and from there along it to the door, unless it comes by the door first.
  const way = [...site.way], in_ = bed ? bed.door : {x: x + door.x, z: z + door.z};
  for (let c = way[way.length - 1]; c.x !== in_.x || c.z !== in_.z;) way.push(c = {x: c.x + Math.sign(in_.x - c.x), z: c.z + Math.sign(in_.z - c.z)});
  way.length = way.findIndex(c => c.x === in_.x && c.z === in_.z) + 1;
  return {site, raised: hallOn(height, here.index, site, half, front, base, layoutOf(seed, site), out.building, bed?.cells), row: {
    n: posts.filter(p => p.faction === here.name && !p.hall).length, x, z, minX: x - half.x, minZ: z - half.z, maxX: x + half.x - 1, maxZ: z + half.z - 1,
    base, doorX: in_.x, doorZ: in_.z, way: site.course ?? packWay(way)}};
}

/** All the land seekLot reads round an outpost. */
export const lotsBox = (post: Cell): Box => {
  const reach = towns!.outposts!.grows!.near + 24;
  return {x: post.x - reach, z: post.z - reach, wide: 2 * reach + 1, deep: 2 * reach + 1};
};
/** Where this building goes round an outpost that stands, as it will be kept, or undefined where there is no room for it. */
export const chooseLot = (...of: Parameters<typeof seekingLot>): LotRow | undefined => finish(seekingLot(...of));
/** The same a little at a time. */
export function* seekingLot(roomId: string, seed: number, here: TownHere, all: readonly TownHere[], post: Outpost, name: string): Seeking<LotRow | undefined> {
  const out = towns!.outposts!, grows = out.grows!, structure = structureOf(name), height = (x: number, z: number) => groundAt(roomId, seed, x, z);
  const things = thingsOut(all), {built, taken} = things, open = openIn(roomId, seed, here, built), lots = plotsOf(here, post).filter(o => o !== post);
  // Its roads: from its own door, the one back to the town as far as that is outside it, and those of the lots there.
  const roads = new Map([{x: post.doorX, z: post.doorZ}, ...[post, ...lots].flatMap(o => [...o.road ?? []])].map(({x, z}) => [x + ',' + z, {x, z}]));
  const beds = towns!.grades && bedsFor(roomId, seed, here, things, open, structure, side => plotOf(side, structure));
  const site = yield* atMost(seekLot(grows, seed, post, [...roads.values()], lots.length, {
    open, road: beds?.road,
    lies: side => { const half = plotOf(side, structure); return {half, door: lie(half, side, structure).step, back: towns!.grades?.steps}; },
    fits: ({x, z}, side) => {
      const half = plotOf(side, structure), round = Math.max(half.x, half.z) + grows.gap;
      for (let i = x - half.x - grows.gap; i < x + half.x + grows.gap; i++) for (let j = z - half.z - grows.gap; j < z + half.z + grows.gap; j++)
        // A tree may stand beside it, but nothing somebody built.
        if (i < x - half.x || j < z - half.z || i >= x + half.x || j >= z + half.z ? built.has(i + ',' + j) || within(here, i, j) : taken.has(i + ',' + j) || !open(i, j)) return false;
      return !keptClear(seed, x, z, round) && (beds ? !!beds.bed({x, z}, side) : buildable(seed, x, z, round) && bedAt(height, x, z, half, side, out.deep, structure) !== undefined);
    }
  }), ALL);
  if (!site) return undefined;
  const {x, z, front} = site, half = plotOf(front, structure);
  return {n: LOT + (here.outposts?.filter(o => o.name !== undefined).length ?? 0), post: post.n, name, x, z,
    minX: x - half.x, minZ: z - half.z, maxX: x + half.x - 1, maxZ: z + half.z - 1,
    base: beds ? beds.bed({x, z}, front)!.base : bedAt(height, x, z, half, front, out.deep, structure)!, doorX: site.door.x, doorZ: site.door.z, way: site.course ?? packWay(site.way)};
}
