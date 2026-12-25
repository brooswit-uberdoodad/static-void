// Building layout: the second step after structure placement. A tileset is data
// from the game: each tile is an arrangement of reusable objects (catalog ids)
// on a tileSize x tileSize patch, with a socket on each side. collapse() picks
// tiles; this file turns the result into object cells in building space.
import {collapse, turnSockets, type Sockets, type WfcTile} from './wfc';
import {mix} from './terrain';

export type ObjectCell = {id: number, x: number, z: number, turns: number, y?: number, tall?: number, under?: number};
export type Cell2 = {x: number, z: number};
export interface TileDef {
  name: string;
  weight?: number;
  rotate?: boolean;      // also offer the three quarter turns
  sockets: Sockets;      // north (+z), east (+x), south (-z), west (-x)
  objects?: ObjectCell[]; // at most one per cell, cells in [0,tileSize)
  // Or draw the tile: one string per row, north row first, one character per
  // cell, west to east, each looked up in the tileset's legend.
  rows?: string[];
  // Towers and mason.ts only: a second drawing over the first, looked up in the
  // same legend, for what hangs over what stands there (a beam over a table).
  over?: string[];
  void?: Cell2[];        // tower tiles: cells with no floor (a stairwell)
}
// What a legend character puts on its cell: an object, a void (no floor), or
// nothing (absent from the legend, or null).
// tall (a stack of that many, one on the other) and under (the block filling
// the cubes below its y) are for towers and mason.ts only.
export type LegendEntry = {id: number, y?: number, turns?: number, tall?: number, under?: number} | {void: true} | null;
export interface Tileset {
  tileSize: number;
  border: string;        // socket every outer side must show
  entrance?: string;     // socket of the one doorway on the south side
  connected?: boolean;   // every open cell reachable from the doorway
  legend?: Record<string, LegendEntry>;
  // The catalog's floor object, a slab with its top at a storey's height. A
  // tower gets one on every storey, on each cell nothing else fills; a building
  // on the ground, if it names one, under every cell of it. On the ground its
  // top is level with it, so it changes nobody's height and no way through.
  floor?: number;
  // Towers (tower.ts) only: objects stand at a height y (in cubes) inside a
  // storey this many cubes tall, and the two stair tiles are reserved before
  // the rest of each storey is solved.
  storeyHeight?: number;
  stairs?: {foot: string, head: string};
  tiles: TileDef[];
}
export interface Footprint { halfX: number, halfZ: number, solid: boolean }
export interface Layout { cells: ObjectCell[], width: number, depth: number, attempt: number }

// A drawn tile's rows become its objects and voids. Rows run north to south,
// so row 0 is the cells with z = tileSize - 1.
export function expandTile(set: Tileset, t: TileDef): {objects: ObjectCell[], void: Cell2[]} {
  const objects = (t.objects ?? []).slice(), voids = (t.void ?? []).slice();
  for (const rows of [t.rows, t.over]) rows?.forEach((row, r) => [...row].forEach((ch, x) => {
    const entry = set.legend?.[ch];
    if (!entry) return;
    const z = set.tileSize - 1 - r;
    if ('void' in entry) voids.push({x, z});
    else objects.push({id: entry.id, x, z, turns: entry.turns ?? 0, ...(entry.y !== undefined ? {y: entry.y} : {}), ...(entry.tall ? {tall: entry.tall} : {}), ...(entry.under ? {under: entry.under} : {})});
  }));
  return {objects, void: voids};
}

export function checkTileset(name: string, set: Tileset, known: (id: number) => boolean): void {
  const fail = (why: string) => { throw new RangeError('Tileset ' + name + ': ' + why); };
  if (!Number.isInteger(set.tileSize) || set.tileSize < 1 || set.tileSize > 8) fail('tileSize must be 1..8');
  if (typeof set.border !== 'string' || !Array.isArray(set.tiles) || !set.tiles.length) fail('needs border and tiles');
  if (set.connected && !set.entrance) fail('connected needs an entrance');
  if (set.floor !== undefined && !known(set.floor)) fail('floor uses unknown object ' + set.floor);
  const tower = set.storeyHeight !== undefined;
  if (tower) {
    if (!Number.isInteger(set.storeyHeight) || set.storeyHeight! < 2 || set.storeyHeight! > 8) fail('storeyHeight must be 2..8');
    if (set.floor === undefined) fail('a tower tileset needs a known floor object');
    if (!set.entrance) fail('a tower tileset needs an entrance');
    // Without stairs it is for towers of one storey (tower.ts checkTower).
    if (set.stairs) {
      const {foot, head} = set.stairs;
      for (const stair of [foot, head]) {
        const t = set.tiles.find(t => t.name === stair);
        if (!t) fail('stairs must name two of its tiles');
        if (!t!.rotate) fail('stair tile ' + stair + ' must rotate');
      }
      if (foot === head) fail('stair foot and head must differ');
    }
  } else if (set.stairs) fail('stairs need storeyHeight');
  for (const [ch, entry] of Object.entries(set.legend ?? {})) {
    if ([...ch].length !== 1) fail('legend keys must be single characters');
    if (entry && !('void' in entry) && !known(entry.id)) fail('legend ' + ch + ' uses unknown object ' + entry.id);
    if (entry && 'void' in entry && !tower) fail('legend ' + ch + ': only towers have voids');
  }
  const names = new Set<string>();
  for (const t of set.tiles) {
    if (typeof t.name !== 'string' || names.has(t.name)) fail('tile names must be unique');
    names.add(t.name);
    if (!Array.isArray(t.sockets) || t.sockets.length !== 4 || t.sockets.some(s => typeof s !== 'string'))
      fail(t.name + ' needs four sockets');
    if (t.rows && (!Array.isArray(t.rows) || t.rows.length !== set.tileSize ||
        t.rows.some(r => typeof r !== 'string' || [...r].length !== set.tileSize)))
      fail(t.name + ' rows must be ' + set.tileSize + ' strings of ' + set.tileSize + ' characters');
    if (t.void && !tower) fail(t.name + ': only towers have voids');
    if (t.over && !tower) fail(t.name + ': only towers have anything over');
    if (t.over && (!Array.isArray(t.over) || t.over.length !== set.tileSize ||
        t.over.some(r => typeof r !== 'string' || [...r].length !== set.tileSize)))
      fail(t.name + ' over must be ' + set.tileSize + ' strings of ' + set.tileSize + ' characters');
    const {objects, void: voids} = expandTile(set, t);
    const taken = new Set<string>();
    const inside = (v: number) => Number.isInteger(v) && v >= 0 && v < set.tileSize;
    for (const o of objects) {
      if (!known(o.id)) fail(t.name + ' uses unknown object ' + o.id);
      if (![o.x, o.z].every(inside) || !Number.isInteger(o.turns ?? 0)) fail(t.name + ' has an object outside the tile');
      if (o.y !== undefined && (!tower || !Number.isInteger(o.y) || o.y < 0 || o.y >= set.storeyHeight!))
        fail(t.name + ' has an object outside its storey');
      if (taken.has(o.x + ',' + o.z) && !t.over) fail(t.name + ' has two objects on one cell'); // tower.ts clash
      taken.add(o.x + ',' + o.z);
    }
    for (const v of voids) {
      if (![v.x, v.z].every(inside)) fail(t.name + ' has a void outside the tile');
      if (taken.has(v.x + ',' + v.z) && !t.over) fail(t.name + ' has an object on a void cell');
      taken.add(v.x + ',' + v.z);
    }
  }
}

// Every tile, and its quarter turns when it allows them. Objects turn about the
// tile's centre with the same convention as structures.ts transform.
export interface Variant { name: string, turns: number, objects: ObjectCell[], void: Cell2[] }
export function variants(set: Tileset): WfcTile<Variant>[] {
  const out: WfcTile<Variant>[] = [];
  const last = set.tileSize - 1;
  const turn = (x: number, z: number, turns: number) => {
    for (let i = 0; i < turns; i++) [x, z] = [last - z, x];
    return {x, z};
  };
  for (const t of set.tiles) {
    const seen = new Set<string>();
    const drawn = expandTile(set, t);
    for (let turns = 0; turns < (t.rotate ? 4 : 1); turns++) {
      const objects = drawn.objects.map(o => ({...o, ...turn(o.x, o.z, turns), turns: ((o.turns ?? 0) + turns) & 3}));
      const voids = drawn.void.map(v => turn(v.x, v.z, turns));
      const sockets = turnSockets(t.sockets, turns);
      const sort = <T extends Cell2>(list: T[]) => list.slice().sort((a, b) => a.x - b.x || a.z - b.z);
      const key = sockets.join('|') + '#' + JSON.stringify(sort(objects)) + '#' + JSON.stringify(sort(voids));
      if (seen.has(key)) continue; // a symmetric tile adds no new variant
      seen.add(key);
      out.push({key: t.name + '@' + turns, weight: t.weight ?? 1, sockets,
        payload: {name: t.name, turns, objects, void: voids}});
    }
  }
  return out;
}

function cellsOf(grid: WfcTile<Variant>[], width: number, size: number): ObjectCell[] {
  const cells: ObjectCell[] = [];
  grid.forEach((tile, i) => {
    const tx = i % width, tz = (i - tx) / width;
    for (const o of tile.payload.objects) cells.push({id: o.id, x: tx * size + o.x, z: tz * size + o.z, turns: o.turns});
  });
  return cells;
}

// width and depth count tiles. The doorway's tile column comes from the seed.
export function layout(set: Tileset, width: number, depth: number, seed: number,
                       footprint: (id: number) => Footprint, attempts = 24): Layout | undefined {
  const size = set.tileSize;
  const door = set.entrance ? (mix(seed, width, depth, 0x44) >>> 0) % width : -1;
  const w = width * size, d = depth * size;
  const result = collapse({
    tiles: variants(set), width, depth,
    border: (x, z, side) => side === 2 && x === door && z === 0 ? set.entrance : set.border,
    accept: grid => {
      if (!set.connected) return true;
      const cells = cellsOf(grid, width, size);
      const start: number[] = [];
      for (let x = door * size; x < (door + 1) * size; x++) start.push(x);
      return reachable(cells, w, d, start, footprint);
    }
  }, seed, attempts);
  if (!result) return undefined;
  return {cells: cellsOf(result.grid, width, size), width: w, depth: d, attempt: result.attempt};
}

// Open cells reachable from the doorway's south row by cardinal steps, against
// every open cell in the building. Solid objects block their whole rectangle,
// as on the server.
function reachable(cells: ObjectCell[], w: number, d: number, start: number[],
                   footprint: (id: number) => Footprint): boolean {
  const solid = new Uint8Array(w * d);
  for (const c of cells) {
    const f = footprint(c.id);
    if (!f.solid) continue;
    const hx = c.turns & 1 ? f.halfZ : f.halfX, hz = c.turns & 1 ? f.halfX : f.halfZ;
    for (let z = c.z - hz; z <= c.z + hz; z++) for (let x = c.x - hx; x <= c.x + hx; x++)
      if (x >= 0 && x < w && z >= 0 && z < d) solid[z * w + x] = 1;
  }
  let open = 0;
  for (let i = 0; i < solid.length; i++) if (!solid[i]) open++;
  const seen = new Uint8Array(w * d);
  const queue: number[] = [];
  for (const c of start) if (!solid[c] && !seen[c]) { seen[c] = 1; queue.push(c); }
  let reached = 0;
  for (let head = 0; head < queue.length; head++) {
    const c = queue[head];
    reached++;
    const x = c % w, z = (c - x) / w;
    for (const [dx, dz] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      const nx = x + dx, nz = z + dz;
      if (nx < 0 || nx >= w || nz < 0 || nz >= d) continue;
      const n = nz * w + nx;
      if (!solid[n] && !seen[n]) { seen[n] = 1; queue.push(n); }
    }
  }
  return open > 0 && reached === open;
}
