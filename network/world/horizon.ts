// Distant land: which coarse squares of ground a player sees past the detailed
// chunks, and what each holds. They are samples of the same terrain the chunks
// are made of (survey.ts), for drawing only: nothing collides with them, no
// NPC lives on them, and they start no chunk. Pure, so it can be tested alone.
import { type HeightField } from './terrain';

/** Squares along a tile's side. Level l has 4 << l cells between its corners. */
export const farQuads = 32;
export const farStep = (level: number) => 4 << level;
export const farSize = (level: number) => farQuads * farStep(level);
export const farLevels = 3;
// Tiles are whole squares of this many cells, and a view is rounded to it.
export const farGrid = 128;
/** Budget for one player's view at the largest radius; coast.test.cjs holds it. */
export const farBudget = {tiles: 60, vertices: 66_000, triangles: 123_000};
export const maxView = 768;

export type FarTile = {level: number, x: number, z: number};
/** look tells tiles made by another version of the game apart, so none is kept. */
export const farKey = (roomId: string, seed: number, t: FarTile, look: string) =>
  [roomId, seed, t.level, t.x, t.z, look].join(':');

/** A view distance a player may ask for: 0 is off, else whole grid steps. */
export function viewCells(asked: number, max: number): number {
  if (!(asked > 0) || max < 2 * farGrid) return 0;
  return Math.max(2, Math.min(Math.floor(max / farGrid), Math.round(asked / farGrid))) * farGrid;
}

/** The middle of a player's view: a chunk corner that follows them loosely, so
 * walking to and fro over an edge changes nothing. They stay within farSlack
 * cells of it each way, and tiles reach farReach past the view, so all of the
 * view is there wherever they stand. A chunk is a whole number of squares on
 * every level, so a client can cut the detailed ground out of whichever tiles
 * it falls on. */
export const farSlack = 32;
export const farReach = 48;
export function centreOf(at: number, before?: number): number {
  return before !== undefined && Math.abs(at - before) <= farSlack ? before : Math.round(at / farSlack) * farSlack;
}

// A tile splits into four finer ones when the middle is this close to its box.
// So a player is never nearer than 96 cells to a level 1 tile, or 352 to a
// level 2 one, and the client bends each level into the next before then
// (Runtime/FarMesh.cs): nothing jumps when tiles change.
const split = [0, 128, 384];

/** The tiles that cover a view: no two overlap, neighbours differ by at most
 * one level, nearest first. */
export function farTiles(cx: number, cz: number, radius: number): FarTile[] {
  const out: {t: FarTile, d: number}[] = [];
  const visit = (level: number, x: number, z: number) => {
    const s = farSize(level);
    const dx = Math.max(x * s - cx, 0, cx - x * s - s), dz = Math.max(z * s - cz, 0, cz - z * s - s);
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d >= radius) return;
    if (level > 0 && Math.max(dx, dz) < split[level]) {
      for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) visit(level - 1, 2 * x + i, 2 * z + j);
      return;
    }
    out.push({t: {level, x, z}, d});
  };
  if (radius > 0) {
    const s = farSize(farLevels - 1), at = (n: number) => Math.floor(n / s);
    for (let z = at(cz - radius); z <= at(cz + radius); z++)
      for (let x = at(cx - radius); x <= at(cx + radius); x++) visit(farLevels - 1, x, z);
  }
  return out.sort((a, b) => a.d - b.d || a.t.level - b.t.level || a.t.z - b.t.z || a.t.x - b.t.x).map(o => o.t);
}

/** What to make next, at most `count`: players in a fixed order, one tile each,
 * starting with the one after `after`, who had the last. A tile two of them want
 * is made once. Keep the new `after` for the next call and nobody is passed over,
 * whoever joins, leaves or never finishes. */
export function takeTurns<T extends {key: string}>(wanting: Map<string, T[]>, after: string, count: number): {made: T[], after: string} {
  const order = [...wanting.keys()].sort();
  const start = order.findIndex(who => who > after);
  const ring = start > 0 ? [...order.slice(start), ...order.slice(0, start)] : order;
  const made: T[] = [], keys = new Set<string>();
  for (let idle = 0, i = 0; ring.length && made.length < count && idle < ring.length; i++) {
    const who = ring[i % ring.length], next = wanting.get(who)!.find(t => !keys.has(t.key));
    if (!next) { idle++; continue; }
    idle = 0; made.push(next); keys.add(next.key); after = who;
  }
  return {made, after};
}

export const farBorder = 2;

/** One tile as sent: whole millimetres of height, row by row, with farBorder
 * extra corners on every side so its light matches its neighbours', on its own
 * level and the next, and a biome digit for each corner of its own. Every corner
 * is a chunk vertex, at its height. built is what stands on it (silhouette.ts). */
export function farPayload(field: HeightField, seed: number, t: FarTile, built?: {colors: number[], boxes: number[]}): string {
  if (field.sea === undefined || !field.land) throw Error('No distant land here');
  const step = farStep(t.level), s = farSize(t.level);
  const heights: number[] = [];
  let land = '';
  for (let j = -farBorder; j <= farQuads + farBorder; j++) for (let i = -farBorder; i <= farQuads + farBorder; i++) {
    const x = t.x * s + i * step, z = t.z * s + j * step;
    if (i < 0 || j < 0 || i > farQuads || j > farQuads) { heights.push(Math.round(field.sample(x, z) * 1000)); continue; }
    const at = field.land(x, z);
    heights.push(Math.round(at.height * 1000));
    land += at.biome;
  }
  return JSON.stringify({format: 1, seed, level: t.level, x: t.x, z: t.z, step, sea: field.sea, heights, land,
    ...(built?.boxes.length ? {built} : {})});
}
