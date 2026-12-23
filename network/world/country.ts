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
import {nextOutpost, type Box, type Cell, type Land, type Post, type Site, type Want} from './outposts';
import {mix} from './terrain';
import {buildable, gradeAt, heightAt, keptClear, landChunk, landKnown, shapeOf, size, townsOf, towns, type TownHere} from './survey';
import {doorway, raise, turned, type Raised} from './towns';

/** One as it is kept: all it was when it was laid out, whatever the game's numbers are by now. */
export interface OutpostRow {
  n: number;
  x: number; z: number;                  // its middle
  minX: number; minZ: number; maxX: number; maxZ: number; // its plot, both ends in it
  base: number;                          // its floor
  doorX: number; doorZ: number;          // the cell in front of its door, on open ground, where y is 0 (walk.ts)
  way: string;                           // from the town's nearest door to that one
}
/** One and the cells its works have blocks over, planned or there, and how high the lowest is:
 * the hall's, and the road's once that is begun. */
export interface Outpost extends OutpostRow {cells: readonly Under[]; road?: readonly Under[]}
export type Under = Cell & {y: number};
/** The numbers of an outpost's works. */
export const OUT = 1000;
export const hallAt = (n: number) => OUT + 2 * n;
export const roadAt = (n: number) => OUT + 2 * n + 1;
/** Which outpost a work belongs to, or undefined for one of the town's own. */
export const outpostAt = (work: number): number | undefined => work < OUT ? undefined : (work - OUT) >> 1;

/** The ground's height at a cell, loaded or not. */
export function groundAt(roomId: string, seed: number, x: number, z: number): number {
  return heightAt(landChunk(roomId, seed, Math.floor(x / size), Math.floor(z / size)).surface, x, z);
}

// How far ground and floor may be apart for somebody to walk from one to the other, less a hair (walk.ts, nav.ts).
const STEP = 0.35, HAIR = 0.02;
const step = [[0, 1], [1, 0], [0, -1], [-1, 0]];
type Dir = readonly number[];
/** How a plot's building lies in it: its front along the plot's edge, and in the middle of that side. min: its south-west
 * cell, door: the open cell its doorway leads to, both from the plot's middle. */
function lie(half: number, front: number): {turns: number, door: number, min: Cell, step: Cell, out: Dir} {
  const def = towns!, plan = def.structures[def.buildings[def.outposts!.building].structure], tile = def.tilesets[plan.tileset].tileSize;
  // The plan's front, with its door, turned to the plot's: a turn takes it one side back, from the south (towns.ts).
  const turns = (2 - front) & 3, door = doorway(plan), out = step[front], [dx, dz] = out, t = turned(door, 0, plan.width, plan.depth, turns);
  const wide = (turns & 1 ? plan.depth : plan.width) * tile, long = (turns & 1 ? plan.width : plan.depth) * tile;
  const min = {x: dx ? (dx > 0 ? half - wide : -half) : -(wide >> 1), z: dz ? (dz > 0 ? half - long : -half) : -(long >> 1)};
  return {turns, door, min, out, step: {
    x: dx ? (dx > 0 ? half : -half - 1) : min.x + t.x * tile + tile / 2, z: dz ? (dz > 0 ? half : -half - 1) : min.z + t.z * tile + tile / 2}};
}
/** The height an outpost's floor would have here with its door on that side, or undefined on ground that isn't fit:
 * nowhere over the floor, never further under it than its footing goes, and level with it inside and outside the door. */
export function bedAt(height: (x: number, z: number) => number, x: number, z: number, half: number, front: number, deep: number): number | undefined {
  let low = Infinity, high = -Infinity;
  for (let i = -half; i < half; i++) for (let j = -half; j < half; j++) { const h = height(x + i, z + j); low = Math.min(low, h); high = Math.max(high, h); }
  const {step: door, out: [dx, dz]} = lie(half, front);
  for (let base = Math.ceil(high - STEP + HAIR); base <= Math.floor(low) + deep; base++) {
    let level = true;
    for (let across = -2; across <= 1 && level; across++) for (let in_ = -3; in_ <= 1; in_++)
      if (Math.abs(height(x + door.x + dx * in_ + (dz && across), z + door.z + dz * in_ + (dx && across)) - base) > STEP - HAIR) { level = false; break; }
    if (level) return base;
  }
  return undefined;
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

/** An outpost's hall on this site, in the world, in the order it goes up: its footing first. */
function hallOn(height: (x: number, z: number) => number, town: number, at: Cell, front: number, base: number, seed: number): Raised {
  const def = towns!, out = def.outposts!, {turns, door, min} = lie(out.plot / 2, front), structure = def.buildings[out.building].structure;
  const made = raise(def, town, {kind: 'building', name: out.building, structure, seed, tx: 0, tz: 0, turns, door}, shapeOf);
  if (!made) throw Error('No layout for an outpost');
  const put = <T extends {x: number, y: number, z: number}>(c: T): T => ({...c, x: c.x + at.x + min.x, y: c.y + base, z: c.z + at.z + min.z});
  const cubes = made.cubes.map(put), under: typeof cubes = [], done = new Set<string>(), footing = def.towns[town].paint?.[out.footing] ?? out.footing;
  for (const c of cubes) {
    const k = c.x + ',' + c.z;
    if (done.has(k)) continue; // from the ground up: the first over a cell is the lowest
    done.add(k);
    for (let y = Math.max(base - out.deep, Math.floor(height(c.x, c.z) + STEP)); y < c.y; y++) under.push({id: footing, x: c.x, y, z: c.z, turns: 0});
  }
  under.sort((a, b) => a.y - b.y);
  return {cubes: [...under, ...cubes], spots: made.spots.map(put)};
}
/** The road from an outpost back towards its town, from its door on: over ground that is as good as level
 * with a whole height, and not where two such meet. None where there is no such ground. */
export function roadOn(roomId: string, seed: number, here: TownHere, row: OutpostRow): Raised | undefined {
  const cells: Cell[] = [], ys: number[] = [];
  for (const c of unpackWay(row.way).reverse()) {
    const h = groundAt(roomId, seed, c.x, c.z), y = Math.round(h) + 0 /* never -0 */, last = cells.length - 1;
    if (within(here, c.x, c.z) || Math.abs(h - y) > STEP - HAIR ||
        last >= 0 && ys[last] !== y && Math.max(Math.abs(cells[last].x - c.x), Math.abs(cells[last].z - c.z)) < 2) continue;
    cells.push(c); ys.push(y);
  }
  return cells.length ? raise(towns!, here.index, {kind: 'road', name: 'road', structure: '', seed: 0, tx: 0, tz: 0, turns: 0, cells, ys}, shapeOf) : undefined;
}
const within = ({site}: TownHere, x: number, z: number) => x >= site.x && z >= site.z && x < site.x + site.size && z < site.z + site.size;

const wider = new WeakMap<TownHere, Map<string, TownHere>>();
/** The same town with its outposts. One without any is itself. cells: where a work of theirs has blocks, or undefined for one not begun. */
export function withOutposts(here: TownHere, rows: readonly OutpostRow[], cells: (work: number) => readonly Under[] | undefined): TownHere {
  if (!rows.length) return here;
  const outposts = rows.map(r => ({...r, cells: cells(hallAt(r.n)) ?? [], road: cells(roadAt(r.n))})).sort((a, b) => a.n - b.n);
  let known = wider.get(here);
  if (!known) wider.set(here, known = new Map());
  const key = outposts.map(o => [o.n, o.x, o.z, o.base, o.cells.length, o.road?.length, o.way].join()).join('|');
  let t = known.get(key);
  if (!t) {
    const over = new Map<string, number[]>(), low = new Map<string, number>();
    const mark = (c: Under, work: number) => {
      const k = c.x + ',' + c.z, list = over.get(k);
      low.set(k, Math.min(low.get(k) ?? c.y, c.y));
      if (!list) over.set(k, [work]); else if (!list.includes(work)) list.push(work);
    };
    for (const o of outposts) {
      for (const c of o.cells) mark(c, hallAt(o.n));
      for (const c of o.road ?? []) mark(c, roadAt(o.n));
    }
    t = {...here, outposts, raised: (x, z) => low.get(x + ',' + z), worksAt: (x, z) => within(here, x, z) ? here.worksAt(x, z) : over.get(x + ',' + z) ?? here.worksAt(x, z)};
    if (known.size >= 8) known.delete(known.keys().next().value!);
    known.set(key, t);
  }
  return t;
}
export const outpostOf = (here: TownHere, work: number): Outpost | undefined => here.outposts?.find(o => o.n === outpostAt(work));
/** An outpost and the ground round it. */
export const roundOut = (o: Outpost, by: number) => (x: number, z: number): boolean =>
  x >= o.minX - by && z >= o.minZ - by && x <= o.maxX + by && z <= o.maxZ + by;
/** The ground near its door that is in nobody's way: outside it, off its road or where that will be, and not straight out from the door. */
export const besideOf = (o: Outpost) => {
  const road = new Set((o.road ?? unpackWay(o.way)).map(c => c.x + ',' + c.z)), wide = o.doorX >= o.minX && o.doorX <= o.maxX;
  return (x: number, z: number): boolean => !roundOut(o, 0)(x, z) && !road.has(x + ',' + z) && Math.abs(wide ? x - o.doorX : z - o.doorZ) >= 3;
};
/** How high the floor of a work is. */
export const baseOf = (here: TownHere, work: number): number => outpostOf(here, work)?.base ?? here.site.base;

// ---- Where the next one goes ----

/** Whether somebody can walk through a cell of a town: over its roads and through its gates, once all of it stands. */
function through(t: TownHere, x: number, z: number): boolean {
  return t.worksAt(x, z).every(i => { const w = t.plan.works[i]; return !w || w.kind === 'road' || w.structure === towns!.ring?.gate; });
}
/** The land as outposts.ts asks about it: here is the town that wants one. all: every town there is, with its outposts. */
export function landFor(roomId: string, seed: number, here: TownHere, all: readonly TownHere[]): Land {
  const out = towns!.outposts!, at = (x: number, z: number) => landChunk(roomId, seed, Math.floor(x / size), Math.floor(z / size));
  const height = (x: number, z: number) => heightAt(at(x, z).surface, x, z), half = out.plot / 2;
  const built = new Set<string>(), taken = new Set<string>();
  for (const o of all.flatMap(t => t.outposts ?? [])) {
    for (const c of o.cells) built.add(c.x + ',' + c.z);
    for (const c of o.road ?? []) taken.add(c.x + ',' + c.z);
  }
  const open = (x: number, z: number) => {
    const l = at(x, z), k = x + ',' + z;
    if (l.solid.has(k) || gradeAt(l.surface, x, z).steep || built.has(k)) return false;
    if (within(here, x, z)) return through(here, x, z);
    return !l.towers.regions.some(r => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ);
  };
  return {
    open,
    buildable: (x, z, r, front) => buildable(seed, x, z, r) && bedAt(height, x, z, half, front, out.deep) !== undefined,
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
export function chooseOutpost(roomId: string, seed: number, here: TownHere, posts: readonly Post[], wants: readonly Want[], land: Land,
    press: readonly Cell[]): Chosen | undefined {
  const out = towns!.outposts!, site = nextOutpost(out, seed, here.name, posts, wants, land, press);
  if (!site) return undefined;
  const height = (x: number, z: number) => groundAt(roomId, seed, x, z), half = out.plot / 2, {x, z, front} = site;
  const base = bedAt(height, x, z, half, front, out.deep)!, {step: door} = lie(half, front);
  // The way there is to the middle of that side, and from there along it to the door, unless it comes by the door first.
  const way = [...site.way], in_ = {x: x + door.x, z: z + door.z};
  for (let c = way[way.length - 1]; c.x !== in_.x || c.z !== in_.z;) way.push(c = {x: c.x + Math.sign(in_.x - c.x), z: c.z + Math.sign(in_.z - c.z)});
  way.length = way.findIndex(c => c.x === in_.x && c.z === in_.z) + 1;
  return {site, raised: hallOn(height, here.index, site, front, base, mix(seed, x, z, 0x6f70) >>> 0), row: {
    n: posts.filter(p => p.faction === here.name && !p.hall).length, x, z, minX: x - half, minZ: z - half, maxX: x + half - 1, maxZ: z + half - 1,
    base, doorX: in_.x, doorZ: in_.z, way: packWay(way)}};
}
