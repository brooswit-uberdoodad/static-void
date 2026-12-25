// How what a town builds meets ground that isn't level. The ground is the seed's
// and is never touched: a floor lies at a whole height over all the ground under it,
// `footing` blocks fill what is open beneath it, stairs go down from its door, and a
// road goes along with the land, on the level and by stairs, from one to the next.
//
//   level     the height of a floor: the lowest whole one with no ground over it
//             anywhere on its plot, corners and edges too
//   footOf    how far down what bears it goes: to the lowest ground anywhere under its cell,
//             corners and edges too, so that it stands on the ground and on no gap
//   flight    the stairs from a door down to where somebody steps off onto the ground,
//             as few cells as do it, with landings where the ground is not yet there
//   lies      whether one cell of a road, a path or stairs can be there (streets.ts lays those out)
//
// Open ground has no height of its own to somebody on foot, who comes from there onto the
// blocks of a cell at the height of the ground in the middle of it (treadOf). So where stairs
// or a road meet it that is their own height, and never the top of a stair.
//
// Each says no rather than leave a step nobody can take, or stand on more footing than
// the game allows. Where ground is a whole height, give or take less than a step, people
// walk off the one onto the other (walk.ts), so that is as good as level everywhere here.
//
// Pure: no tables, and no land but what it is told.
import {SLAB, STEP_UP} from './walk';

export interface Cell {x: number; z: number}
/** How a game's towns meet uneven ground. */
export interface GroundRules {
  footing: number;       // the block that floors, stairs and roads stand on where the ground is lower
  floorCaps?: Record<string, number>; // floor object id -> one-block-high footing with its finished floor on top
  stair: number;         // the ramp they go up and down by
  deep: number;          // how many blocks of footing there may be under one cell
  steps: number;         // how many cells of stairs there may be before a door
}
export type Height = (x: number, z: number) => number;
/** How far ground and floor may be apart for somebody to walk from one to the other: a step, less a hair. */
export const LEVEL = STEP_UP - 0.02;
/** The ways out of a cell, as the fronts of towns.ts: north (+z), east, south, west. */
export const SIDES = [[0, 1], [1, 0], [0, -1], [-1, 0]] as const;

/** How high the ground reaches anywhere over a plot, both ends in it: over the corners of its cells and along their edges as
 * well as in their middles. Ground is drawn in triangles from middle to middle, each square split from its first corner to
 * the far one (survey.ts tooSteep, StreamedWorld.TryGround), so nothing between is higher, nor lower. */
export function highest(height: Height, minX: number, minZ: number, maxX: number, maxZ: number): number {
  let high = -Infinity;
  for (let x = minX - 1; x <= maxX + 1; x++) for (let z = minZ - 1; z <= maxZ + 1; z++) {
    const inX = x >= minX, inZ = z >= minZ, toX = x <= maxX, toZ = z <= maxZ, h = height(x, z);
    if (inX && inZ && toX && toZ) high = Math.max(high, h);
    // Half way to the next: the edge of a cell of the plot, or a corner.
    if (toX && inZ && toZ) high = Math.max(high, (h + height(x + 1, z)) / 2);
    if (toZ && inX && toX) high = Math.max(high, (h + height(x, z + 1)) / 2);
    if (toX && toZ) high = Math.max(high, (h + height(x + 1, z + 1)) / 2);
  }
  return high;
}
/** And how low it lies anywhere under one cell. */
export function lowest(height: Height, x: number, z: number): number {
  const h = height(x, z), n = height(x, z + 1), e = height(x + 1, z), s = height(x, z - 1), w = height(x - 1, z);
  return Math.min(h, (h + Math.min(n, e, s, w, height(x + 1, z + 1), height(x - 1, z - 1))) / 2, (s + e) / 2, (w + n) / 2);
}
/** The height of a floor over a plot. */
export const floorOver = (height: Height, minX: number, minZ: number, maxX: number, maxZ: number): number =>
  Math.ceil(highest(height, minX, minZ, maxX, maxZ) - 1e-6) + 0;
const HAIR = 1e-6;
/** The lowest block of footing under something at y, down to the ground at its lowest under that cell (lowest): y itself where
 * it lies on the ground all over, or in it. under: how low it reaches itself. */
export const footOf = (low: number, y: number, under = y): number => low >= under - HAIR ? y : Math.min(y, Math.floor(low + HAIR));
/** How high somebody is who comes off open ground onto a cell with blocks from y on, without a gap up to `top`: level with the
 * ground in the middle of it, as near as a step, whatever footing goes further down. The client has the same (TownBlocks.Raised). */
export const treadOf = (ground: number, y: number, top: number): number => Math.max(y, Math.min(top, Math.floor(Math.fround(ground) + LEVEL)));

/** One cell of stairs or road, at the height of its lower end. up: which way it rises from there, or undefined on the level. */
export interface Laid extends Cell {y: number; up?: number}
/** Whether something can lie there: not under the ground, nor on more footing than there may be. */
export const lies = (rules: GroundRules, ground: number, low: number, c: {y: number, up?: number}): boolean =>
  ground - (c.up === undefined ? c.y : c.y + 0.5) <= LEVEL && c.y - footUnder(low, c) <= rules.deep;
/** The lowest block of footing under one: a road is a slab, and lies in the ground that deep, and a stair begins at its lower end. */
export const footUnder = (low: number, {y, up}: {y: number, up?: number}): number => footOf(low, y, up === undefined ? y - SLAB : y);
/** Whether somebody comes off the ground right onto it. */
const bared = (ground: number, y: number): boolean => ground + LEVEL >= y;

/** The stairs in front of a door: cell by cell from the one before it, over all its lanes alike, and how high they end. lanes: the
 * cells before all its width, door the one of them where its road is to be. out: the way out of it. top: how high a road lies already
 * at a cell, or undefined where there is none; they may end at one, but never go over it.
 * [] for a door that is level with the ground before it. undefined: there are none that would do. */
export function flight(rules: GroundRules, height: Height, base: number, door: Cell, lanes: readonly Cell[], out: number, top: (c: Cell) => number | undefined = () => undefined,
    nativeEnd: (c: Cell) => boolean = () => false):
    {steps: number, foot: number, cells: Laid[]} | undefined {
  const [dx, dz] = SIDES[out], at = (c: Cell, n: number) => ({x: c.x + dx * n, z: c.z + dz * n}), down = (out + 2) & 3;
  const fits = (n: number, y: number, up?: number) => lanes.every(c => { const {x, z} = at(c, n); return lies(rules, height(x, z), lowest(height, x, z), {y, up}); });
  const bare = (n: number, y: number) => lanes.every(c => { const {x, z} = at(c, n); return bared(height(x, z), y); });
  for (let steps = 0; steps <= rules.steps; steps++) {
    if (steps && lanes.some(c => top(at(c, steps - 1)) !== undefined)) return undefined; // never over a road
    for (let falls = steps; falls >= 0; falls--) {
      const foot = base - falls, end = at(door, steps), road = top(end);
      if (road === undefined && !bare(steps - 1, foot)) continue; // off its last cell, or its threshold, onto the ground
      if (Math.abs((road ?? height(end.x, end.z)) - foot) > LEVEL) continue;
      // A painted road has no level slab. It meets the lower edge of the
      // entrance on the original terrain triangle, not merely at the centre
      // of the destination cell. Both the edge and the cell must agree with
      // its integer landing, across the actual width of the entrance.
      if (nativeEnd(end) && lanes.some(c=>{
        const a=at(c,steps), b=at(c,steps-1), h=height(a.x,a.z), edge=(h+height(b.x,b.z))/2;
        return Math.abs(h-foot)>LEVEL || Math.abs(edge-foot)>LEVEL-0.10;
      })) continue;
      // Down as soon as the ground lets them, and level from there.
      const cells: Laid[] = [];
      let y = base, n = 0;
      for (; n < steps; n++) {
        const falling = y > foot && fits(n, y - 1, down);
        if (falling) y--; else if (!fits(n, y)) break;
        for (const c of lanes) cells.push({...at(c, n), y, ...falling && {up: down}});
      }
      if (n === steps && y === foot) return {steps, foot, cells};
    }
  }
  return undefined;
}
