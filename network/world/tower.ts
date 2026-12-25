// Tower layout: a building of storeys stacked on whole cubes. Each storey is a
// flat WFC maze from the same solver and tile data as building.ts; storeys
// are linked by real staircases. The staircases are reserved first: for each
// storey but the top, the seed picks a tile and a turn for a stair foot, and
// the storey above gets the matching stair head on the same tile, so the climb
// lands where the stair leads. Then each storey is solved around its reserved
// tiles, and a storey is kept only when every open cell on it is reachable
// from where you arrive (the entrance, or the stair head's landing). Together
// that guarantees a walking route from the entrance to the top storey.
//
// Cells are cubes: a cell is one unit wide, deep and tall. Objects stand at a
// height y (in cubes) inside their storey; every storey gets the tileset's
// floor object on each cell that no object or void fills. The first storey's
// slabs lie in the levelled ground, their tops level with it.
import {collapse, type WfcTile} from './wfc';
import {expandTile, variants, type ObjectCell, type TileDef, type Tileset, type Variant} from './building';
import {mix} from './terrain';
import {BODY, climbFaces} from './walk';

export type Cube = {id: number, x: number, y: number, z: number, turns: number};
export interface Stair { storey: number, tx: number, tz: number, turns: number }
export interface Tower {
  cubes: Cube[];          // building space: x in [0,width), z in [0,depth), y up from the ground
  width: number;          // in cells
  depth: number;
  storeys: number;
  storeyHeight: number;
  stairs: Stair[];        // stairs[k] climbs from storey k to storey k+1
  door: number;           // the entrance tile's column on the south side
  attempt: number;
}
// How an object takes up its cube column: a block fills `height` cubes from
// its y, a floor is a slab just under its y, and a ramp rises one cube over
// its own cell toward the side its turns face. A beam fills only a bar through
// the middle of its cube.
export type Shape = 'block' | 'floor' | 'ramp' | 'beam';
export const shapes: readonly Shape[] = ['block', 'floor', 'ramp', 'beam'];
/** Sides of an object in its own frame, north first: they turn with it (walk.ts climbFaces). */
export type Sides = string[];
/** A ledge that sticks out of a block, for hands and feet: out of which sides,
 * how high over the block's bottom it begins, and how thick it is. How far it
 * sticks out is the same for all (walk.ts LIP). Where two walls meet in a corner
 * of a building, corner is the block with a ledge out of both of them. */
export interface LedgeDef { sides: Sides; base: number; height: number; corner?: number }
/** A beam: the sides of its cube it reaches, how high over the cube's bottom its
 * underside is, and how thick it is. How wide is the same for all (walk.ts BEAM).
 * An arm ends in the middle of that side of the cube, and is joined there if the
 * next cube has a block, or a beam with an arm to meet it (looseEnds). */
export interface BeamDef { ways: Sides; base: number; height: number }
export interface ShapeInfo { shape: Shape; height: number; climb?: Sides; ledge?: LedgeDef; beam?: BeamDef; capRgb?: number }
export type ShapeOf = (id: number) => ShapeInfo | undefined;

/** The least a ledge or a beam can be thick, and the most that sticks up of
 * one in its cube: a slab over it, a storey's floor, starts there. */
export const thinnest = 0.1;
const sides = (list: unknown): list is Sides => Array.isArray(list) && list.length > 0 && list.length <= 4 &&
  new Set(list).size === list.length && list.every(s => ['n', 'e', 's', 'w'].includes(s));
/** What is wrong with an object's shape in a catalog, or undefined. of: the
 * others there, for the corner a ledge names. */
export function badShape(d: {shape?: string, height?: number, climb?: unknown, ledge?: Partial<LedgeDef>, beam?: Partial<BeamDef>, capRgb?: number},
                         of: (id: number) => {shape?: string, height?: number, ledge?: Partial<LedgeDef>} | undefined): string | undefined {
  const block = d.shape === 'block', whole = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
  if (d.shape !== undefined && !shapes.includes(d.shape as Shape)) return 'shape';
  if (block && !(Number.isInteger(d.height) && d.height! >= 1 && d.height! <= 8)) return 'shape';
  if (d.capRgb !== undefined && !(block && d.height === 1 && Number.isInteger(d.capRgb) && d.capRgb > 0 && d.capRgb <= 0xffffff)) return 'floor cap';
  if (d.climb !== undefined && !(block && sides(d.climb))) return 'climb';
  const within = (p: {base?: number, height?: number}, top: number) =>
    whole(p.base) && whole(p.height) && p.base >= 0 && p.height >= thinnest && p.base + p.height <= top;
  if ((d.shape === 'beam') !== (d.beam !== undefined)) return 'beam';
  if (d.beam && !(sides(d.beam.ways) && within(d.beam, 1))) return 'beam';
  if (d.ledge === undefined) return undefined;
  if (!block || !d.ledge || !sides(d.ledge.sides) || !within(d.ledge, d.height!)) return 'ledge';
  if (d.ledge.corner === undefined) return undefined;
  const c = of(d.ledge.corner), l = c?.ledge;
  return d.ledge.sides.length === 1 && c?.shape === 'block' && c.height === d.height && l && sides(l.sides) && l.sides.length === 2 &&
    !['ns', 'sn', 'ew', 'we'].includes(l.sides.join('')) && l.base === d.ledge.base && l.height === d.ledge.height ? undefined : 'ledge corner';
}
/** Whether an object y cubes over a floor leaves room to walk under it. */
export const overhead = (s: ShapeInfo, y: number) => s.shape === 'beam' && y + s.beam!.base >= BODY;
/** Whether two objects are the same to touch: one may be painted as the other
 * where the first already stands. */
export function alike(a: ShapeInfo, b: ShapeInfo): boolean {
  const same = (p?: LedgeDef | BeamDef, q?: LedgeDef | BeamDef) => {
    const of = (r?: LedgeDef | BeamDef) => r && [r.base, r.height, ...('sides' in r ? r.sides : r.ways).slice().sort()].join();
    return of(p) === of(q);
  };
  return a.shape === b.shape && a.height === b.height && !!a.capRgb === !!b.capRgb && same(a.ledge, b.ledge) && same(a.beam, b.beam);
}
const ends: [string, number, number, string][] = [['n', 0, 1, 's'], ['e', 1, 0, 'w'], ['s', 0, -1, 'n'], ['w', -1, 0, 'e']];
/** The arms of beams that end in the air, for tests and tools: which cube, and
 * the cell it points to. */
export function looseEnds(cubes: readonly Cube[], shapeOf: ShapeOf): {cube: Cube, x: number, z: number}[] {
  const at = new Map<string, Cube[]>(), out: {cube: Cube, x: number, z: number}[] = [];
  for (const c of cubes) { const k = c.x + ',' + c.z, l = at.get(k); if (l) l.push(c); else at.set(k, [c]); }
  const reach = (c: Cube, s: ShapeInfo) => climbFaces(s.beam!.ways, c.turns);
  for (const c of cubes) {
    const s = shapeOf(c.id);
    if (s?.shape !== 'beam') continue;
    const lo = c.y + s.beam!.base, hi = lo + s.beam!.height;
    for (const [side, dx, dz, back] of ends) if (reach(c, s) & climbFaces([side], 0)) {
      const met = (at.get((c.x + dx) + ',' + (c.z + dz)) ?? []).some(o => {
        const t = shapeOf(o.id);
        if (t?.shape === 'block') return o.y < hi && o.y + t.height > lo;
        return t?.shape === 'beam' && !!(reach(o, t) & climbFaces([back], 0)) && o.y + t.beam!.base < hi && o.y + t.beam!.base + t.beam!.height > lo;
      });
      if (!met) out.push({cube: c, x: c.x + dx, z: c.z + dz});
    }
  }
  return out;
}

const step = [[0, 1], [1, 0], [0, -1], [-1, 0]];
// A stair foot is entered from its south side and its head leaves north; a
// quarter turn moves side s to side s+3, as wfc.ts turnSockets.
const side = (s: number, turns: number) => (s + 3 * turns) & 3;

export function checkTower(name: string, set: Tileset, width: number, depth: number, storeys: number,
                           shapeOf: ShapeOf): void {
  const fail = (why: string) => { throw new RangeError('Tower ' + name + ': ' + why); };
  if (![width, depth].every(n => Number.isInteger(n) && n >= 1 && n <= 8)) fail('size must be 1..8 tiles');
  if (!Number.isInteger(storeys) || storeys < 1 || storeys > 8) fail('storeys must be 1..8');
  if (set.storeyHeight === undefined || set.floor === undefined) fail('needs a tower tileset');
  if (storeys > 1 && !set.stairs) fail('needs stairs in its tileset to have more than one storey');
  if (storeys > 1 && Math.min(width, depth) < 2) fail('size must be 2..8 tiles for more than one storey');
  if (shapeOf(set.floor!)?.shape !== 'floor') fail('the floor object must have shape floor');
  for (const v of variants(set)) for (const o of v.payload.objects) {
    const s = shapeOf(o.id);
    if (!s) fail('tile ' + v.payload.name + ' uses object ' + o.id + ', which has no shape');
    if (o.under && (shapeOf(o.under)?.shape !== 'block' || shapeOf(o.under)!.height !== 1)) fail('tile ' + v.payload.name + ' needs a block one cube tall under ' + o.id);
    if (!Number.isInteger(o.tall ?? 1) || (o.tall ?? 1) < 1) fail('tile ' + v.payload.name + ' has a stack of no height');
    if (s!.shape === 'block' && (o.y ?? 0) + (o.tall ?? 1) * s!.height > set.storeyHeight!) fail('tile ' + v.payload.name + ' has a block taller than its storey');
  }
  for (const t of set.tiles) { const why = clash(set, t, shapeOf); if (why) fail(why); }
}

/** What is wrong with where a tile's objects stand, or undefined: what hangs over a
 * cell (building.ts TileDef.over) has to clear what stands on it, two to a cube is one too many. */
export function clash(set: Tileset, t: TileDef, shapeOf: ShapeOf): string | undefined {
  const taken = new Set<string>();
  for (const o of expandTile(set, t).objects) {
    const y = o.y ?? 0, tall = (o.tall ?? 1) * (shapeOf(o.id)?.height ?? 1);
    if (y === 0 && shapeOf(o.id)?.shape === 'beam') return t.name + ' has a beam in the floor';
    for (let h = o.under ? 0 : y; h < y + tall; h++) {
      const cube = o.x + ',' + h + ',' + o.z;
      if (taken.has(cube)) return t.name + ' has two objects in one cube';
      taken.add(cube);
    }
  }
  return undefined;
}

/** What a drawn object stands for, cube by cube: a stack `tall` high with the block `under` filling
 * whatever is below it (building.ts LegendEntry). */
export function stacked(o: ObjectCell, height: number): (ObjectCell & {y: number})[] {
  const {tall = 1, under, ...one} = o, y = o.y ?? 0, out: (ObjectCell & {y: number})[] = [];
  if (under) for (let h = 0; h < y; h++) out.push({id: under, x: o.x, z: o.z, turns: 0, y: h});
  for (let h = 0; h < tall; h++) out.push({...one, y: y + h * height});
  return out;
}

// Open cells on one storey, in building space: no block standing in the
// walker's way (from the floor to two cubes up), no beam too low to walk under
// and not a void.
const shuts = (s: ShapeInfo, y: number) => y < 2 && (s.shape === 'block' || (s.shape === 'beam' && !overhead(s, y)));
function openCells(grid: WfcTile<Variant>[], width: number, depth: number, size: number, shapeOf: ShapeOf) {
  const w = width * size, d = depth * size;
  const open = new Uint8Array(w * d).fill(1);
  grid.forEach((tile, i) => {
    const tx = i % width, tz = (i - tx) / width;
    for (const p of tile.payload.objects) for (const o of stacked(p, shapeOf(p.id)!.height))
      if (shuts(shapeOf(o.id)!, o.y)) open[(tz * size + o.z) * w + tx * size + o.x] = 0;
    for (const v of tile.payload.void) open[(tz * size + v.z) * w + tx * size + v.x] = 0;
  });
  return open;
}

// Every open cell reachable from the start cells by cardinal steps.
function connected(open: Uint8Array, w: number, d: number, start: number[]): boolean {
  let total = 0;
  for (let i = 0; i < open.length; i++) total += open[i];
  const seen = new Uint8Array(w * d);
  const queue: number[] = [];
  for (const c of start) if (open[c] && !seen[c]) { seen[c] = 1; queue.push(c); }
  for (let head = 0; head < queue.length; head++) {
    const c = queue[head], x = c % w, z = (c - x) / w;
    for (const [dx, dz] of step) {
      const nx = x + dx, nz = z + dz;
      if (nx < 0 || nx >= w || nz < 0 || nz >= d) continue;
      const n = nz * w + nx;
      if (open[n] && !seen[n]) { seen[n] = 1; queue.push(n); }
    }
  }
  return total > 0 && queue.length === total;
}

// width and depth count tiles. The entrance's tile column and the stairs come
// from the seed.
export function towerLayout(set: Tileset, width: number, depth: number, storeys: number, seed: number,
                            shapeOf: ShapeOf, attempts = 24): Tower | undefined {
  const size = set.tileSize, height = set.storeyHeight!;
  const all = variants(set);
  // Without stairs there is one storey, and neither is asked for.
  const {foot, head} = set.stairs ?? {foot: '', head: ''};
  const key = (name: string, turns: number) => all.find(t => t.payload.name === name && t.payload.turns === turns)!.key;
  const door = (mix(seed, width, depth, 0x44) >>> 0) % width;
  const w = width * size, d = depth * size;
  const inGrid = (x: number, z: number) => x >= 0 && x < width && z >= 0 && z < depth;
  const same = (a: number[] | undefined, x: number, z: number) => !!a && a[0] === x && a[1] === z;

  for (let attempt = 0; attempt < attempts; attempt++) {
    // Reserve the staircases first, storey by storey.
    const stairs: Stair[] = [];
    let below: number[] | undefined, landing: number[] | undefined;
    for (let k = 0; k < storeys - 1; k++) {
      const options: Stair[] = [];
      for (let tz = 0; tz < depth; tz++) for (let tx = 0; tx < width; tx++) for (let turns = 0; turns < 4; turns++) {
        const enter = side(2, turns), leave = side(0, turns);
        const ex = tx + step[enter][0], ez = tz + step[enter][1];
        const lx = tx + step[leave][0], lz = tz + step[leave][1];
        // The way in and the way off must stay inside the tower...
        if (!inGrid(ex, ez) && !(k === 0 && tz === 0 && tx === door && enter === 2)) continue;
        if (!inGrid(lx, lz)) continue;
        // ...and clear of the staircase that arrived on this storey.
        if (same(below, tx, tz) || same(below, ex, ez) || same(landing, tx, tz)) continue;
        if (k === 0 && tz === 0 && tx === door && enter !== 2) continue;
        options.push({storey: k, tx, tz, turns});
      }
      if (!options.length) return undefined;
      const s = options[(mix(seed, attempt, k, 0x5354) >>> 0) % options.length];
      stairs.push(s);
      below = [s.tx, s.tz];
      landing = [s.tx + step[side(0, s.turns)][0], s.tz + step[side(0, s.turns)][1]];
    }
    const grids: WfcTile<Variant>[][] = [];
    for (let k = 0; k < storeys; k++) {
      const up = stairs[k], down = stairs[k - 1];
      const start: number[] = [];
      if (k === 0) for (let x = door * size; x < (door + 1) * size; x++) start.push(x);
      else for (let z = 0; z < size; z++) for (let x = 0; x < size; x++)
        start.push((down.tz * size + z) * w + down.tx * size + x);
      const result = collapse({
        tiles: all, width, depth,
        border: (x, z, s) => k === 0 && s === 2 && x === door && z === 0 ? set.entrance : set.border,
        fixed: (x, z) => up && up.tx === x && up.tz === z ? key(foot, up.turns)
          : down && down.tx === x && down.tz === z ? key(head, down.turns) : undefined,
        free: t => t.payload.name !== foot && t.payload.name !== head,
        accept: grid => connected(openCells(grid, width, depth, size, shapeOf), w, d, start)
      }, mix(seed, attempt, k, 0x5354), 16);
      if (!result) break;
      grids.push(result.grid);
    }
    if (grids.length < storeys) continue;

    const cubes: Cube[] = [];
    grids.forEach((grid, k) => {
      const base = k * height;
      const filled = new Uint8Array(w * d);
      grid.forEach((tile, i) => {
        const tx = i % width, tz = (i - tx) / width;
        for (const p of tile.payload.objects) for (const o of stacked(p, shapeOf(p.id)!.height)) {
          const x = tx * size + o.x, z = tz * size + o.z, y = o.y;
          cubes.push({id: o.id, x, y: base + y, z, turns: o.turns & 3});
          if (y === 0) filled[z * w + x] = 1;
        }
        for (const v of tile.payload.void) filled[(tz * size + v.z) * w + tx * size + v.x] = 1;
      });
      for (let z = 0; z < d; z++) for (let x = 0; x < w; x++)
        if (!filled[z * w + x]) cubes.push({id: set.floor!, x, y: base, z, turns: 0});
    });
    return {cubes, width: w, depth: d, storeys, storeyHeight: height, stairs, door, attempt};
  }
  return undefined;
}
