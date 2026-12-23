// How what a town builds meets ground that isn't level. The ground is the seed's
// and is never touched: a floor lies at a whole height over all the ground under it,
// `footing` blocks fill what is open beneath it, stairs go down from its door, and a
// road goes along with the land, on the level and by stairs, from one to the next.
//
//   level     the height of a floor: the lowest whole one with no ground over it
//             anywhere on its plot, corners and edges too
//   flight    the stairs from a door down to where somebody steps off onto the ground,
//             as few cells as do it, with landings where the ground is not yet there
//   roadway   a road from a door on, as wide as the town's streets: row by row, all of a row at one
//             whole height or up or down one across it, and round corners on a level square
//
// Open ground has no height of its own to somebody on foot, who comes from there onto the
// lowest block of a cell (walk.ts). So where stairs or a road meet it there is no footing
// under them, and never the top of a stair.
//
// Each says no rather than leave a step nobody can take, or stand on more footing than
// the game allows. Where ground is a whole height, give or take less than a step, people
// walk off the one onto the other (walk.ts), so that is as good as level everywhere here.
//
// Pure: no tables, and no land but what it is told.
import {finish, type Seeking} from './seeking';
import {STEP_UP} from './walk';

export interface Cell {x: number; z: number}
/** How a game's towns meet uneven ground. */
export interface GroundRules {
  footing: number;       // the block that floors, stairs and roads stand on where the ground is lower
  stair: number;         // the ramp they go up and down by
  deep: number;          // how many blocks of footing there may be under one cell
  steps: number;         // how many cells of stairs there may be before a door
}
export type Height = (x: number, z: number) => number;
/** How far ground and floor may be apart for somebody to walk from one to the other: a step, less a hair. */
export const LEVEL = STEP_UP - 0.02;
/** The ways out of a cell, as the fronts of towns.ts: north (+z), east, south, west. */
export const SIDES = [[0, 1], [1, 0], [0, -1], [-1, 0]] as const;

/** How high the ground reaches anywhere over a plot, both ends in it: over the corners of its cells and along their
 * edges as well as in their middles. Ground is drawn in triangles from middle to middle, so nothing between is higher. */
export function highest(height: Height, minX: number, minZ: number, maxX: number, maxZ: number): number {
  let high = -Infinity;
  for (let x = minX - 1; x <= maxX + 1; x++) for (let z = minZ - 1; z <= maxZ + 1; z++) {
    const inX = x >= minX, inZ = z >= minZ, toX = x <= maxX, toZ = z <= maxZ, h = height(x, z);
    if (inX && inZ && toX && toZ) high = Math.max(high, h);
    // Half way to the next: the edge of a cell of the plot, or a corner, by whichever way the square is split.
    if (toX && inZ && toZ) high = Math.max(high, (h + height(x + 1, z)) / 2);
    if (toZ && inX && toX) high = Math.max(high, (h + height(x, z + 1)) / 2);
    if (toX && toZ) high = Math.max(high, (h + height(x + 1, z + 1)) / 2, (height(x + 1, z) + height(x, z + 1)) / 2);
  }
  return high;
}
/** The height of a floor over a plot. */
export const floorOver = (height: Height, minX: number, minZ: number, maxX: number, maxZ: number): number =>
  Math.ceil(highest(height, minX, minZ, maxX, maxZ) - 1e-6) + 0;
/** The lowest block of footing under something at y over ground this high: y itself where it needs none. */
export const footOf = (ground: number, y: number): number => Math.min(y, Math.floor(ground + LEVEL));

/** One cell of stairs or road, at the height of its lower end. up: which way it rises from there, or undefined on the level. */
export interface Laid extends Cell {y: number; up?: number}
/** Whether something can lie there: not under the ground, nor on more footing than there may be. */
const lies = (rules: GroundRules, ground: number, {y, up}: {y: number, up?: number}): boolean =>
  ground - (up === undefined ? y : y + 0.5) <= LEVEL && y - footOf(ground, y) <= rules.deep;

/** The stairs in front of a door: cell by cell from the one before it, over all its lanes alike, and how high they end. lanes: the
 * cells before all its width, door the one of them where its road is to be. out: the way out of it. top: how high a road lies already
 * at a cell, or undefined where there is none; they may end at one, but never go over it.
 * [] for a door that is level with the ground before it. undefined: there are none that would do. */
export function flight(rules: GroundRules, height: Height, base: number, door: Cell, lanes: readonly Cell[], out: number, top: (c: Cell) => number | undefined = () => undefined):
    {steps: number, foot: number, cells: Laid[]} | undefined {
  const [dx, dz] = SIDES[out], at = (c: Cell, n: number) => ({x: c.x + dx * n, z: c.z + dz * n}), down = (out + 2) & 3;
  const fits = (n: number, y: number, up?: number) => lanes.every(c => { const {x, z} = at(c, n); return lies(rules, height(x, z), {y, up}); });
  const bare = (n: number, y: number) => lanes.every(c => { const {x, z} = at(c, n); return footOf(height(x, z), y) === y; });
  for (let steps = 0; steps <= rules.steps; steps++) {
    if (steps && lanes.some(c => top(at(c, steps - 1)) !== undefined)) return undefined; // never over a road
    for (let falls = steps; falls >= 0; falls--) {
      const foot = base - falls, end = at(door, steps), road = top(end);
      if (road === undefined && !bare(steps - 1, foot)) continue; // off its last cell, or its threshold, onto the ground
      if (road === undefined ? Math.abs(height(end.x, end.z) - foot) > LEVEL : road !== foot) continue;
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

/** A road is as wide as the town's streets, and level across: a row of cells at a time, from a square of them on, out of
 * whichever of its sides. A square is known by its lowest corner. */
const lead = ({x, z}: Cell, way: number, wide: number): Cell[] =>
  Array.from({length: wide}, (_, i) => way & 1 ? {x: way === 1 ? x + wide - 1 : x, z: z + i} : {x: x + i, z: way ? z : z + wide - 1});
/** The square whose row on the way out of a door is the one before it, the door's own cell in the middle of that. */
const before = ({x, z}: Cell, out: number, wide: number): Cell => {
  const mid = wide >> 1;
  return out & 1 ? {x: out === 1 ? x - wide + 1 : x, z: z - mid} : {x: x - mid, z: out ? z : z - wide + 1};
};
/** A road's course as text: the cell at its door, the way each of its rows goes from there, the one in front of the door
 * first and the one of what it joins last, and how wide it is. */
export const packRoad = (door: Cell, ways: readonly number[], wide: number): string => [door.x, door.z, ways.join(''), wide].join();
/** The rows of a course, from the door on. */
export function rowsOf(text: string): Cell[][] {
  const [x, z, ways, wide] = text.split(','), w = Number(wide), all = [...ways].map(Number);
  let at = before({x: Number(x), z: Number(z)}, all[0], w);
  return all.map((way, i) => { if (i) at = {x: at.x + SIDES[way][0], z: at.z + SIDES[way][1]}; return lead(at, way, w); });
}
/** Whether a way kept as text is the course of a road, and not one cell after another (country.ts). */
export const isCourse = (text: string): boolean => text.split(',').length === 4;
/** One lane of a course, cell by cell from what it joins to the door. */
export function laneOf(text: string): Cell[] {
  const mid = Number(text.split(',')[3]) >> 1, out: Cell[] = [];
  for (const row of rowsOf(text)) {
    const to = row[mid], along = row.length > 1 && row[0].x === row[1].x ? 'z' : 'x', last = out[out.length - 1];
    // Round a corner over the square: along the row it came by, then out of its side.
    if (last) for (const by of [along, along === 'x' ? 'z' : 'x'] as const) for (let c = out[out.length - 1]; c[by] !== to[by];) out.push(c = {...c, [by]: c[by] + Math.sign(to[by] - c[by])});
    else out.push(to);
  }
  return out.reverse();
}

/** What a road is laid over. */
export interface Roadland {
  height: Height;
  open(x: number, z: number): boolean;                 // somebody can walk there, and nothing stands or is to stand there
  /** About how many rows it still is from there on, or undefined where the middle of it may not go by. Anywhere by default: where
   * this says how far it is, it goes that way first, and doesn't look at everything for a road that is a little cheaper. */
  near?(x: number, z: number): number | undefined;
  /** What lies there. join: how high a road it may end at is there, or one's stairs, Infinity, where it may not; bare: ground
   * of the town's, or other ground where it may end, over all its width. pass: a road it may go over at that height without
   * a block more; own: the narrow one it takes the place of, which it may go over at that height or cover, and lie beside
   * at any. undefined: nothing. */
  lies(x: number, z: number): {join: number, bare?: boolean} | {pass: number, own?: boolean} | undefined;
}
/** A road: its blocks' cells, all its width, from the door on, and its course (packRoad). */
export interface Road {cells: Laid[]; course: string}
/** How many places may be looked at yet. got: the middle of the place it came to that is nearest to where it is going (Roadland near), for one that never gets there. */
export interface Budget {left: number; got?: Cell}
const FLAT = 10, STAIR = 9, TURN = 6, FOOT = 6, OFF = 4, AHEAD = 15;
/** Whether a road so wide could begin before such a door at all: its first row. */
export const begins = (rules: GroundRules, land: Pick<Roadland, 'height' | 'open' | 'lies'>, from: Laid, out: number, wide: number): boolean =>
  lead(before(from, out, wide), out, wide).every(({x, z}) => land.lies(x, z) !== undefined || land.open(x, z) && lies(rules, land.height(x, z), {y: from.y}));
/** A road so wide from the cell before a door, at that height, straight out of it and on to the first there is to join: the cheapest way over
 * what footing, stairs and turns cost. No cells where the door is on a road already. It turns on a level square of its own, never
 * on stairs, and goes on its own width at least before it turns again. undefined: no road can be laid. budget: how many places may be looked at yet. course: the one it has to take. */
export const roadway = (rules: GroundRules, land: Roadland, from: Laid, out: number, wide: number, budget: Budget = {left: 60000}, course?: string): Road | undefined =>
  finish(laying(rules, land, from, out, wide, budget, course));
/** The same a little at a time: it says now and then how many places it has looked at since. */
export function* laying(rules: GroundRules, land: Roadland, from: Laid, out: number, wide: number, budget: Budget = {left: 60000}, course?: string): Seeking<Road | undefined> {
  type There = {h: number, open: boolean, lies: ReturnType<Roadland['lies']>};
  const known = new Map<number, There>(), at = (x: number, z: number): There => {
    const k = (x - from.x + 2048) * 4096 + z - from.z + 2048;
    let c = known.get(k);
    if (!c) { const lies = land.lies(x, z); known.set(k, c = {h: land.height(x, z), lies, open: lies ? 'pass' in lies : land.open(x, z)}); }
    return c;
  };
  const door = at(from.x, from.z).lies, ends = (l: There['lies']): l is {join: number, bare?: boolean} => !!l && 'join' in l;
  if (ends(door) && !door.bare) return door.join === from.y ? {cells: [], course: packRoad(from, [out], wide)} : undefined;
  /** What a row would cost, on the level or a stair from y on, or undefined where it can't lie. */
  const rows = new Map<number, number | undefined>();
  const row = (cells: readonly Cell[], d: number, y: number, up?: number): number | undefined => {
    const k = ((((cells[0].x - from.x + 2048) * 4096 + cells[0].z - from.z + 2048) * 256 + y - from.y + 128) * 2 + (d & 1)) * 5 + (up ?? 4);
    if (!rows.has(k)) rows.set(k, rowAt(cells, d, y, up));
    return rows.get(k);
  };
  const rowAt = (cells: readonly Cell[], d: number, y: number, up?: number): number | undefined => {
    let cost = 0;
    for (const {x, z} of cells) {
      const c = at(x, z), l = c.lies;
      if (l && 'pass' in l && (l.own ? y < l.pass : y !== l.pass || up !== undefined)) return undefined;
      if (!ends(l) && !(c.open && lies(rules, c.h, {y, up}))) return undefined;
      cost += (y - footOf(c.h, y)) * FOOT + OFF * Math.abs((up === undefined ? y : y + 0.5) - c.h);
    }
    // No other road along either side of it but at its own height.
    const [a, b] = [cells[0], cells[cells.length - 1]], dx = d & 1 ? 0 : 1, dz = 1 - dx;
    for (const o of [at(a.x - dx, a.z - dz).lies, at(b.x + dx, b.z + dz).lies])
      if (o && !(ends(o) ? o.bare : o.own) && (up !== undefined || (ends(o) ? o.join : o.pass) !== y)) return undefined;
    return Math.round(cost / cells.length);
  };
  // A place: a square whose row on the way `d` is laid, and how high it is left by there. level: how many rows of it are, all its
  // width at most. n: how many rows there are by then, for a course that is given.
  type Place = Laid & {d: number, level: number, n: number, cost: number, back: number, shut: boolean, end?: boolean};
  const ways = course === undefined ? undefined : [...course.split(',')[2]].map(Number);
  const seen: Place[] = [], index = new Map<number, number>(), queue: number[][] = [], mid = wide >> 1, most = new Map<number, number>();
  const spot = (p: Omit<Place, 'shut'>): number => ((ways ? p.n : (p.x - from.x + 2048) * 4096 + p.z - from.z + 2048) * 256 + p.y - from.y + 128) * 4 + p.d;
  let least = 0;
  let nearest = Infinity;
  const add = (p: Omit<Place, 'shut'>) => {
    const k = spot(p) * (wide + 1) + p.level, was = p.end ? undefined : index.get(k);
    if (was !== undefined && seen[was].cost <= p.cost) return;
    if (was !== undefined) seen[was].shut = true;
    if (!p.end) index.set(k, seen.length);
    const far = p.end ? 0 : land.near?.(p.x + mid, p.z + mid) ?? 0;
    if (far < nearest) { nearest = far; budget.got = {x: p.x + mid, z: p.z + mid}; }
    (queue[Math.max(least, p.cost + AHEAD * far)] ??= []).push(seen.length);
    seen.push({...p, shut: false});
  };
  /** One more row, on to that square: where it ends if there is something to join, or as far as it can go. */
  const on = (back: number, square: Cell, d: number, y: number, level: number, cost: number) => {
    const cells = lead(square, d, wide), was = seen[back], n = was ? was.n + 1 : 0, all = cells.map(c => at(c.x, c.z).lies), met = all.filter(ends);
    if (met.length) {
      if (met.some(l => l.join !== y)) return;
      const more = row(cells, d, y);
      if (more === undefined) return;
      // Onto ground: off all its width at once, and from a row that somebody can come back onto.
      if (met.some(l => l.bare) && (met.length < wide || !was || seen[was.back] && seen[was.back].y < was.y && was.level === 0 ||
        lead(was, d, wide).some(c => footOf(at(c.x, c.z).h, y) !== y))) return;
      add({...square, y, d, level, n, cost: cost + more, back, end: true});
      return;
    }
    if (was && land.near?.(square.x + mid, square.z + mid) === undefined && land.near) return;
    const flat = row(cells, d, y);
    if (flat !== undefined) add({...square, y, d, level: Math.min(wide, level + 1), n, cost: cost + FLAT + flat, back});
    if (!was) return; // on the level before a door
    for (const low of [y, y - 1]) {
      const stair = row(cells, d, low, low === y ? d : (d + 2) & 3);
      if (stair !== undefined) add({...square, y: low === y ? y + 1 : low, d, level: 0, n, cost: cost + FLAT + STAIR + stair, back});
    }
  };
  on(-1, before(from, out, wide), out, from.y, 0, 0);
  for (; least < queue.length; least++) for (let next = 0; next < (queue[least]?.length ?? 0); next++) {
    const i = queue[least][next], p = seen[i];
    if (p.shut) continue;
    p.shut = true;
    // From more rows on the level, as cheap, somebody gets wherever they would from fewer.
    if (!p.end) { const k = spot(p); if ((most.get(k) ?? -1) >= p.level) continue; most.set(k, p.level); }
    if (--budget.left < 0) return undefined;
    if (budget.left % 1000 === 0) yield 1000;
    if (p.end) {
      const rows: Place[] = [];
      for (let o: Place | undefined = p; o; o = seen[o.back]) rows.push(o);
      rows.reverse();
      // Not across itself: one that winds up a hill could come back over its own stairs.
      const all = rows.flatMap(r => lead(r, r.d, wide)).map(c => c.x + ',' + c.z);
      if (new Set(all).size < all.length) continue;
      // Of two as cheap along one course it is always the same one, so that what is kept of a road says all of it.
      if (!ways) return roadway(rules, land, from, out, wide, undefined, packRoad(from, rows.map(r => r.d), wide));
      return {course: packRoad(from, rows.map(r => r.d), wide), cells: rows.flatMap((r, i) => {
        const y0 = i ? rows[i - 1].y : from.y, y = Math.min(y0, r.y), up = y0 === r.y ? undefined : r.y > y0 ? r.d : (r.d + 2) & 3;
        return lead(r, r.d, wide).filter(c => { const l = at(c.x, c.z).lies; return !l || 'pass' in l && (l.pass !== y || up !== undefined); }).map(c => ({...c, y, ...up !== undefined && {up}}));
      })};
    }
    for (let d = 0; d < 4; d++) if ((!ways || d === ways[p.n + 1]) && (d === p.d || d !== ((p.d + 2) & 3) && p.level === wide))
      on(i, {x: p.x + SIDES[d][0], z: p.z + SIDES[d][1]}, d, p.y, d === p.d ? p.level : 0, p.cost + (d === p.d ? 0 : TURN));
  }
  return undefined;
}
