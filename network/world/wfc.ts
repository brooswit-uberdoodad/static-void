// Seeded wave function collapse over a small grid. Reusable: it knows tiles only
// by their four side sockets and weight; callers attach whatever a tile means.
// Two neighbours fit when the sockets on their shared side are the same label.
// No Math.random and no clock: the same seed and tiles give the same grid.
import {mix} from './terrain';

// Sides of a cell: 0 north (+z), 1 east (+x), 2 south (-z), 3 west (-x).
export type Sockets = [string, string, string, string];
export interface WfcTile<P> { key: string; weight: number; sockets: Sockets; payload: P }

export interface WfcProblem<P> {
  tiles: WfcTile<P>[];
  width: number;
  depth: number;
  // The socket a border cell must show on an outer side, or undefined for any.
  border?: (x: number, z: number, side: number) => string | undefined;
  // A finished grid the caller rejects (say, not connected) costs one attempt.
  accept?: (grid: WfcTile<P>[]) => boolean;
  // The key of the tile a cell must take, chosen before solving (say, a
  // staircase reserved first), or undefined for a free cell.
  fixed?: (x: number, z: number) => string | undefined;
  // Tiles a free cell may take; the rest are only placed where fixed.
  free?: (tile: WfcTile<P>) => boolean;
}

export interface WfcResult<P> { grid: WfcTile<P>[]; attempt: number }

const step = [[0, 1], [1, 0], [0, -1], [-1, 0]];

// One positive turn maps (x,z) to (-z,x), as structures.ts transform: the east
// side faces north afterwards, so the socket on side s moves to side s+3.
export function turnSockets(s: Sockets, turns: number): Sockets {
  let out = s.slice() as Sockets;
  for (let i = 0; i < (turns & 3); i++) out = [out[1], out[2], out[3], out[0]];
  return out;
}

export function collapse<P>(problem: WfcProblem<P>, seed: number, attempts = 16): WfcResult<P> | undefined {
  const {tiles, width, depth} = problem;
  const n = tiles.length;
  if (!Number.isInteger(width) || !Number.isInteger(depth) || width < 1 || depth < 1 ||
      width * depth > 1024 || n < 1 || n > 512 || !Number.isInteger(attempts) || attempts < 1 || attempts > 64)
    throw new RangeError('Invalid WFC problem');
  for (const t of tiles)
    if (!Number.isSafeInteger(t.weight) || t.weight < 1 || t.weight > 1_000_000 || t.sockets.length !== 4)
      throw new RangeError('Invalid WFC tile');
  // fits[side][a] lists every b that may sit on side `side` of a.
  const fits = step.map((_, side) => tiles.map(a =>
    tiles.map((b, i) => a.sockets[side] === b.sockets[(side + 2) & 3] ? i : -1).filter(i => i >= 0)));
  const cells = width * depth;
  const at = (x: number, z: number) => z * width + x;

  for (let attempt = 0; attempt < attempts; attempt++) {
    const roll = mix(seed, attempt, 0x57, 0x46);
    const domain = Array.from({length: cells}, () => new Uint8Array(n).fill(1));
    const count = new Array<number>(cells).fill(n);
    const queue: number[] = [];
    let broken = false;
    const remove = (c: number, keep: (t: number) => boolean) => {
      let changed = false;
      for (let t = 0; t < n; t++) if (domain[c][t] && !keep(t)) { domain[c][t] = 0; count[c]--; changed = true; }
      if (count[c] === 0) broken = true;
      if (changed) queue.push(c);
    };
    if (problem.border) for (let z = 0; z < depth; z++) for (let x = 0; x < width; x++) {
      for (let side = 0; side < 4; side++) {
        const nx = x + step[side][0], nz = z + step[side][1];
        if (nx >= 0 && nx < width && nz >= 0 && nz < depth) continue;
        const want = problem.border(x, z, side);
        if (want !== undefined) remove(at(x, z), t => tiles[t].sockets[side] === want);
      }
    }
    const propagate = () => {
      while (queue.length && !broken) {
        const c = queue.shift()!;
        const x = c % width, z = (c - x) / width;
        for (let side = 0; side < 4; side++) {
          const nx = x + step[side][0], nz = z + step[side][1];
          if (nx < 0 || nx >= width || nz < 0 || nz >= depth) continue;
          const allowed = new Uint8Array(n);
          for (let t = 0; t < n; t++) if (domain[c][t]) for (const b of fits[side][t]) allowed[b] = 1;
          remove(at(nx, nz), t => allowed[t] === 1);
        }
      }
    };
    if (problem.fixed || problem.free) for (let z = 0; z < depth; z++) for (let x = 0; x < width; x++) {
      const key = problem.fixed?.(x, z);
      if (key !== undefined) remove(at(x, z), t => tiles[t].key === key);
      else if (problem.free) remove(at(x, z), t => problem.free!(tiles[t]));
    }
    propagate();
    for (let pick = 0; !broken; pick++) {
      // Fewest options first; a seeded order breaks ties.
      let best = -1, bestCount = Infinity, bestRank = 0;
      for (let c = 0; c < cells; c++) {
        if (count[c] <= 1) continue;
        const rank = mix(roll, c, pick, 1) >>> 0;
        if (count[c] < bestCount || (count[c] === bestCount && rank < bestRank)) {
          best = c; bestCount = count[c]; bestRank = rank;
        }
      }
      if (best < 0) break;
      let total = 0;
      for (let t = 0; t < n; t++) if (domain[best][t]) total += tiles[t].weight;
      let r = (mix(roll, best, pick, 2) >>> 0) % total, chosen = -1;
      for (let t = 0; t < n && chosen < 0; t++) if (domain[best][t]) {
        if (r < tiles[t].weight) chosen = t; else r -= tiles[t].weight;
      }
      remove(best, t => t === chosen);
      propagate();
    }
    if (broken) continue;
    const grid = domain.map(d => tiles[d.indexOf(1)]);
    if (!problem.accept || problem.accept(grid)) return {grid, attempt};
  }
  return undefined;
}
