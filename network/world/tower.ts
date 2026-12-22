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
// height y (in cubes) inside their storey; every storey above the first gets
// the tileset's floor object on each cell that no object or void fills. The
// first storey stands on the levelled ground, and gets the tileset's ground
// object the same way if it names one: a slab in the ground, its top level
// with it.
import {collapse, type WfcTile} from './wfc';
import {variants, type Tileset, type Variant} from './building';
import {mix} from './terrain';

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
// its own cell toward the side its turns face.
export type Shape = 'block' | 'floor' | 'ramp';
export type ShapeOf = (id: number) => {shape: Shape, height: number, climb?: string[]} | undefined;

const step = [[0, 1], [1, 0], [0, -1], [-1, 0]];
// A stair foot is entered from its south side and its head leaves north; a
// quarter turn moves side s to side s+3, as wfc.ts turnSockets.
const side = (s: number, turns: number) => (s + 3 * turns) & 3;

export function checkTower(name: string, set: Tileset, width: number, depth: number, storeys: number,
                           shapeOf: ShapeOf): void {
  const fail = (why: string) => { throw new RangeError('Tower ' + name + ': ' + why); };
  if (![width, depth].every(n => Number.isInteger(n) && n >= 2 && n <= 8)) fail('size must be 2..8 tiles');
  if (!Number.isInteger(storeys) || storeys < 2 || storeys > 8) fail('storeys must be 2..8');
  if (set.storeyHeight === undefined || !set.stairs || set.floor === undefined) fail('needs a tower tileset');
  if (shapeOf(set.floor!)?.shape !== 'floor') fail('the floor object must have shape floor');
  if (set.ground !== undefined && shapeOf(set.ground)?.shape !== 'floor') fail('the ground object must have shape floor');
  for (const v of variants(set)) for (const o of v.payload.objects) {
    const s = shapeOf(o.id);
    if (!s) fail('tile ' + v.payload.name + ' uses object ' + o.id + ', which has no shape');
    if (s!.shape === 'block' && (o.y ?? 0) + s!.height > set.storeyHeight!) fail('tile ' + v.payload.name + ' has a block taller than its storey');
  }
}

// Open cells on one storey, in building space: no block standing in the
// walker's way (from the floor to two cubes up) and not a void.
function openCells(grid: WfcTile<Variant>[], width: number, depth: number, size: number, shapeOf: ShapeOf) {
  const w = width * size, d = depth * size;
  const open = new Uint8Array(w * d).fill(1);
  grid.forEach((tile, i) => {
    const tx = i % width, tz = (i - tx) / width;
    for (const o of tile.payload.objects)
      if (shapeOf(o.id)!.shape === 'block' && (o.y ?? 0) < 2) open[(tz * size + o.z) * w + tx * size + o.x] = 0;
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
  const {foot, head} = set.stairs!;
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
        for (const o of tile.payload.objects) {
          const x = tx * size + o.x, z = tz * size + o.z, y = o.y ?? 0;
          cubes.push({id: o.id, x, y: base + y, z, turns: o.turns & 3});
          if (y === 0) filled[z * w + x] = 1;
        }
        for (const v of tile.payload.void) filled[(tz * size + v.z) * w + tx * size + v.x] = 1;
      });
      const slab = k ? set.floor : set.ground;
      if (slab !== undefined) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++)
        if (!filled[z * w + x]) cubes.push({id: slab, x, y: base, z, turns: 0});
    });
    return {cubes, width: w, depth: d, storeys, storeyHeight: height, stairs, door, attempt};
  }
  return undefined;
}
