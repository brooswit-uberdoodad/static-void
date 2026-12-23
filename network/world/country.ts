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
import {nextLot, nextOutpost, type Box, type Cell, type Land, type Post, type Site, type Want} from './outposts';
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
/** A building of the town's round one of them, kept the same way; `way` is from the roads there. */
export interface LotRow extends OutpostRow {
  post: number;                          // the outpost it is at
  name: string;                          // which building it is
}
/** One and the cells its works have blocks over, planned or there, and how high the lowest is:
 * the hall's, and the road's once that is begun. */
export interface Outpost extends OutpostRow, Partial<Pick<LotRow, 'post' | 'name'>> {cells: readonly Under[]; road?: readonly Under[]}
export type Under = Cell & {y: number};
/** The numbers of an outpost's works. */
export const OUT = 1000;
export const hallAt = (n: number) => OUT + 2 * n;
export const roadAt = (n: number) => OUT + 2 * n + 1;
/** The number of an outpost's first lot, and of all lots after that: there are never so many outposts. */
export const LOT = 64;
/** Which outpost or lot a work belongs to, or undefined for one of the town's own. */
export const outpostAt = (work: number): number | undefined => work < OUT ? undefined : (work - OUT) >> 1;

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
type Lie = {turns: number, door: number, min: Cell, step: Cell, out: Dir};
function lie(half: Cell, front: number, structure: string): Lie {
  const def = towns!, plan = def.structures[structure], tile = def.tilesets[plan.tileset].tileSize;
  // The plan's front, with its door, turned to the plot's: a turn takes it one side back, from the south (towns.ts).
  const turns = (2 - front) & 3, door = doorway(plan), out = step[front], [dx, dz] = out, t = turned(door, 0, plan.width, plan.depth, turns);
  const wide = (turns & 1 ? plan.depth : plan.width) * tile, long = (turns & 1 ? plan.width : plan.depth) * tile;
  const min = {x: dx ? (dx > 0 ? half.x - wide : -half.x) : -(wide >> 1), z: dz ? (dz > 0 ? half.z - long : -half.z) : -(long >> 1)};
  return {turns, door, min, out, step: {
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

const DIRS = [[0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1]];
/** A way as text: its first cell, and which way each step goes. */
export const packWay = (way: readonly Cell[]): string => way[0].x + ',' + way[0].z + ',' +
  way.slice(1).map((c, i) => DIRS.findIndex(([dx, dz]) => c.x - way[i].x === dx && c.z - way[i].z === dz)).join('');
export function unpackWay(text: string): Cell[] {
  const [x, z, steps] = text.split(','), out = [{x: Number(x), z: Number(z)}];
  for (const s of steps) { const {x, z} = out[out.length - 1], [dx, dz] = DIRS[Number(s)]; out.push({x: x + dx, z: z + dz}); }
  return out;
}

/** A building on this site, in the world, in the order it goes up: its footing first. */
function hallOn(height: (x: number, z: number) => number, town: number, at: Cell, half: Cell, front: number, base: number, seed: number, name: string): Raised {
  const def = towns!, out = def.outposts!, structure = structureOf(name), {turns, door, min} = lie(half, front, structure);
  const made = raise(def, town, {kind: 'building', name, structure, seed, tx: 0, tz: 0, turns, door}, shapeOf);
  if (!made) throw Error('No layout for the ' + name + ' of an outpost');
  const put = <T extends {x: number, y: number, z: number}>(c: T): T => ({...c, x: c.x + at.x + min.x, y: c.y + base, z: c.z + at.z + min.z});
  const cubes = made.cubes.map(put), under: typeof cubes = [], done = new Set<string>(), footing = def.towns[town].paint?.[out.footing] ?? out.footing;
  for (const c of cubes) {
    const k = c.x + ',' + c.z;
    if (done.has(k)) continue; // from the ground up: the first over a cell is the lowest
    done.add(k);
    for (let y = Math.max(base - out.deep, Math.floor(height(c.x, c.z) + STEP)); y < c.y; y++) under.push({id: footing, x: c.x, y, z: c.z, turns: 0});
  }
  under.sort((a, b) => a.y - b.y);
  return {cubes: [...under, ...cubes], spots: made.spots.map(put), stations: made.stations.map(put)};
}
const layoutOf = (seed: number, {x, z}: Cell) => mix(seed, x, z, 0x6f70) >>> 0;
/** What is built on a lot, or undefined if the game's building isn't the size any more that the lot was laid out for. */
export function raiseLot(roomId: string, seed: number, here: TownHere, row: LotRow): Raised | undefined {
  const front = row.doorZ > row.maxZ ? 0 : row.doorX > row.maxX ? 1 : row.doorZ < row.minZ ? 2 : 3, structure = towns!.buildings[row.name]?.structure;
  if (!structure) return undefined;
  const half = plotOf(front, structure), {step: door} = lie(half, front, structure);
  if (row.x - half.x !== row.minX || row.z - half.z !== row.minZ || row.x + door.x !== row.doorX || row.z + door.z !== row.doorZ) return undefined;
  return hallOn((x, z) => groundAt(roomId, seed, x, z), here.index, row, half, front, row.base, layoutOf(seed, row), row.name);
}
/** The road from an outpost back towards its town, from its door on, or from a lot's: over ground that is as good as level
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
const within = ({site}: TownHere, x: number, z: number) => x >= site.x && z >= site.z && x < site.x + site.size && z < site.z + site.size;

const wider = new WeakMap<TownHere, Map<string, TownHere>>();
/** The same town with its outposts. One without any is itself. cells: where a work of theirs has blocks, or undefined for one not begun. */
export function withOutposts(here: TownHere, rows: readonly (OutpostRow | LotRow)[], cells: (work: number) => readonly Under[] | undefined): TownHere {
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
/** What is out in the country by now: built, what somebody can't walk through once it stands; taken, the roads and the cells in front of doors. */
function thingsOut(all: readonly TownHere[]) {
  const built = new Set<string>(), taken = new Set<string>();
  for (const o of all.flatMap(t => t.outposts ?? [])) {
    for (const c of o.cells) built.add(c.x + ',' + c.z);
    if (!o.cells.length) for (let x = o.minX; x <= o.maxX; x++) for (let z = o.minZ; z <= o.maxZ; z++) built.add(x + ',' + z);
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
/** The land as outposts.ts asks about it: here is the town that wants one. all: every town there is, with its outposts. */
export function landFor(roomId: string, seed: number, here: TownHere, all: readonly TownHere[]): Land {
  const out = towns!.outposts!, height = (x: number, z: number) => groundAt(roomId, seed, x, z), half = {x: out.plot / 2, z: out.plot / 2};
  const {built, taken} = thingsOut(all), open = openIn(roomId, seed, here, built);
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
  const height = (x: number, z: number) => groundAt(roomId, seed, x, z), half = plotOf(0), {x, z, front} = site;
  const base = bedAt(height, x, z, half, front, out.deep)!, {step: door} = lie(half, front, structureOf(out.building));
  // The way there is to the middle of that side, and from there along it to the door, unless it comes by the door first.
  const way = [...site.way], in_ = {x: x + door.x, z: z + door.z};
  for (let c = way[way.length - 1]; c.x !== in_.x || c.z !== in_.z;) way.push(c = {x: c.x + Math.sign(in_.x - c.x), z: c.z + Math.sign(in_.z - c.z)});
  way.length = way.findIndex(c => c.x === in_.x && c.z === in_.z) + 1;
  return {site, raised: hallOn(height, here.index, site, half, front, base, layoutOf(seed, site), out.building), row: {
    n: posts.filter(p => p.faction === here.name && !p.hall).length, x, z, minX: x - half.x, minZ: z - half.z, maxX: x + half.x - 1, maxZ: z + half.z - 1,
    base, doorX: in_.x, doorZ: in_.z, way: packWay(way)}};
}

/** All the land nextLot reads round an outpost. */
export const lotsBox = (post: Cell): Box => {
  const reach = towns!.outposts!.grows!.near + 24;
  return {x: post.x - reach, z: post.z - reach, wide: 2 * reach + 1, deep: 2 * reach + 1};
};
/** Where this building goes round an outpost that stands, as it will be kept, or undefined where there is no room for it. */
export function chooseLot(roomId: string, seed: number, here: TownHere, all: readonly TownHere[], post: Outpost, name: string): LotRow | undefined {
  const out = towns!.outposts!, grows = out.grows!, structure = structureOf(name), height = (x: number, z: number) => groundAt(roomId, seed, x, z);
  const {built, taken} = thingsOut(all), open = openIn(roomId, seed, here, built), lots = plotsOf(here, post).filter(o => o !== post);
  // Its roads: from its own door, the one back to the town as far as that is outside it, and those of the lots there.
  const roads = new Map([{x: post.doorX, z: post.doorZ}, ...[post, ...lots].flatMap(o => [...o.road ?? []])].map(({x, z}) => [x + ',' + z, {x, z}]));
  const site = nextLot(grows, seed, post, [...roads.values()], lots.length, {
    open,
    lies: side => { const half = plotOf(side, structure); return {half, door: lie(half, side, structure).step}; },
    fits: ({x, z}, side) => {
      const half = plotOf(side, structure), round = Math.max(half.x, half.z) + grows.gap;
      for (let i = x - half.x - grows.gap; i < x + half.x + grows.gap; i++) for (let j = z - half.z - grows.gap; j < z + half.z + grows.gap; j++)
        // A tree may stand beside it, but nothing somebody built.
        if (i < x - half.x || j < z - half.z || i >= x + half.x || j >= z + half.z ? built.has(i + ',' + j) || within(here, i, j) : taken.has(i + ',' + j) || !open(i, j)) return false;
      return !keptClear(seed, x, z, round) && buildable(seed, x, z, round) && bedAt(height, x, z, half, side, out.deep, structure) !== undefined;
    }
  });
  if (!site) return undefined;
  const {x, z, front} = site, half = plotOf(front, structure);
  return {n: LOT + (here.outposts?.filter(o => o.name !== undefined).length ?? 0), post: post.n, name, x, z,
    minX: x - half.x, minZ: z - half.z, maxX: x + half.x - 1, maxZ: z + half.z - 1,
    base: bedAt(height, x, z, half, front, out.deep, structure)!, doorX: site.door.x, doorZ: site.door.z, way: packWay(site.way)};
}
