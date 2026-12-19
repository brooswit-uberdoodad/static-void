// Building layout: the second step after structure placement. A tileset is data
// from the game: each tile is an arrangement of reusable objects (catalog ids)
// on a tileSize x tileSize patch, with a socket on each side. collapse() picks
// tiles; this file turns the result into object cells in building space.
import {collapse, turnSockets, type Sockets, type WfcTile} from './wfc';
import {mix} from './terrain';

export type ObjectCell = {id: number, x: number, z: number, turns: number};
export interface TileDef {
  name: string;
  weight?: number;
  rotate?: boolean;      // also offer the three quarter turns
  sockets: Sockets;      // north (+z), east (+x), south (-z), west (-x)
  objects: ObjectCell[]; // at most one per cell, cells in [0,tileSize)
}
export interface Tileset {
  tileSize: number;
  border: string;        // socket every outer side must show
  entrance?: string;     // socket of the one doorway on the south side
  connected?: boolean;   // every open cell reachable from the doorway
  tiles: TileDef[];
}
export interface Footprint { halfX: number, halfZ: number, solid: boolean }
export interface Layout { cells: ObjectCell[], width: number, depth: number, attempt: number }

export function checkTileset(name: string, set: Tileset, known: (id: number) => boolean): void {
  const fail = (why: string) => { throw new RangeError('Tileset ' + name + ': ' + why); };
  if (!Number.isInteger(set.tileSize) || set.tileSize < 1 || set.tileSize > 8) fail('tileSize must be 1..8');
  if (typeof set.border !== 'string' || !Array.isArray(set.tiles) || !set.tiles.length) fail('needs border and tiles');
  if (set.connected && !set.entrance) fail('connected needs an entrance');
  const names = new Set<string>();
  for (const t of set.tiles) {
    if (typeof t.name !== 'string' || names.has(t.name)) fail('tile names must be unique');
    names.add(t.name);
    if (!Array.isArray(t.sockets) || t.sockets.length !== 4 || t.sockets.some(s => typeof s !== 'string'))
      fail(t.name + ' needs four sockets');
    const taken = new Set<string>();
    for (const o of t.objects ?? []) {
      if (!known(o.id)) fail(t.name + ' uses unknown object ' + o.id);
      if (![o.x, o.z].every(v => Number.isInteger(v) && v >= 0 && v < set.tileSize) ||
          !Number.isInteger(o.turns ?? 0)) fail(t.name + ' has an object outside the tile');
      if (taken.has(o.x + ',' + o.z)) fail(t.name + ' has two objects on one cell');
      taken.add(o.x + ',' + o.z);
    }
  }
}

// Every tile, and its quarter turns when it allows them. Objects turn about the
// tile's centre with the same convention as structures.ts transform.
function variants(set: Tileset): WfcTile<ObjectCell[]>[] {
  const out: WfcTile<ObjectCell[]>[] = [];
  const last = set.tileSize - 1;
  for (const t of set.tiles) {
    const seen = new Set<string>();
    for (let turns = 0; turns < (t.rotate ? 4 : 1); turns++) {
      const objects = (t.objects ?? []).map(o => {
        let {x, z} = o;
        for (let i = 0; i < turns; i++) [x, z] = [last - z, x];
        return {id: o.id, x, z, turns: ((o.turns ?? 0) + turns) & 3};
      });
      const sockets = turnSockets(t.sockets, turns);
      const key = sockets.join('|') + '#' + JSON.stringify(objects.slice().sort((a, b) => a.x - b.x || a.z - b.z));
      if (seen.has(key)) continue; // a symmetric tile adds no new variant
      seen.add(key);
      out.push({key: t.name + '@' + turns, weight: t.weight ?? 1, sockets, payload: objects});
    }
  }
  return out;
}

function cellsOf(grid: WfcTile<ObjectCell[]>[], width: number, size: number): ObjectCell[] {
  const cells: ObjectCell[] = [];
  grid.forEach((tile, i) => {
    const tx = i % width, tz = (i - tx) / width;
    for (const o of tile.payload) cells.push({id: o.id, x: tx * size + o.x, z: tz * size + o.z, turns: o.turns});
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
