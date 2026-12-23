// Where a town puts an outpost: a small hall of its own, out where the walks are
// long, so that loads have less far to go, or nearer a rival. This picks the
// place and nothing else. It is told what there is: every faction's halls and
// outposts, the land, and what the town is short of. It answers with one site or none.
//
//   how far   within `far` of a hall or outpost of the town's own that stands, so one
//             may lead on to the next, and at least `apart` from everybody's, those
//             in ruins or only planned among them
//   ground    level, dry and free, with a way on foot from one of its own to the
//             door. It needs no road: `way` is where one could be laid later
//   what for  the walks to whatever it is short of, there and back, by how badly it
//             is needed. Only where none of those gets much shorter, and there is a
//             rival to press, a foothold nearer to them
//   how many  up to `most`, and none while another is still to be built or mended
//
// An outpost that stands is a middle of its own for the same town: roads go on from it, and the town's
// ordinary buildings go up along them (nextLot), as they do round its hall.
//
// Whether the town can pay is the town's business, as for anything it builds.
// The places it looks at go by the seed and the map alone, and what it is told may
// come in any order: the same town in the same straits always picks the same one.
// Pure: no tables. The towns' own rules (townsfolk.ts) ask it, when they are rich enough for one.
import {RESOURCES, type Resource} from './ledger';
import {finish, type Seeking} from './seeking';
import {mix} from './terrain';

export interface Cell {x: number; z: number}
/** A hall or an outpost, by its middle. */
export interface Post extends Cell {
  faction: string;
  door: Cell;            // open ground in front of it, where its people come and go
  hall?: boolean;        // the town's own hall, not an outpost
  stands: boolean;       // built and in use: not planned, half built or in ruins
}
export interface Land {
  buildable(x: number, z: number, radius: number, side: number): boolean; // dry and level, so many cells each way, with its door on
                                                            // that side (Site front)
  free(x: number, z: number, radius: number): boolean;      // nothing there: no town, forest, mine, camp, or structure
                                                            // of any kind, a landmark's tower among them
  open(x: number, z: number): boolean;                      // somebody can walk there, on the ground: not inside a tower
  road?: Road;
}
/** The road to a site as it can be laid there, near this way on foot, from what it leads on from to the cell its door comes out
 * at, wherever its stairs put that. stuck: none can be, and how far one gets. Without this the way is taken as it is. */
type Road = (at: Cell, side: number, way: readonly Cell[]) => Seeking<{way: Cell[], course: string} | {stuck?: Cell}>;
/** Something a town is short of. */
export interface Want {
  what: Resource;
  need: number;          // how badly, against the others; 0: not at all
  spots: readonly Cell[]; // where there is any left
}
/** How a game sets its outposts, in cells. */
export interface OutpostRules {
  plot: number;          // along each side, an even number
  margin: number;        // level, free ground round that
  far: number;           // from the nearest of its own that stands, at most, middle to middle
  apart: number;         // from anybody's, at least
  walk: number;          // the longest way on foot worth anything
  most: number;          // outposts to a town
  saves: number;         // what one walk there and back must be shorter by, at least
  gains: number;         // how much nearer a rival a foothold must be, at least
}
export interface Site extends Cell {
  front: number;         // the side its door is on: 0 north (+z), 1 east, 2 south, 3 west, as in towns.ts
  door: Cell;            // the open cell in front of it
  way: Cell[];           // on foot from the door of the nearest of its own to that one, both of them included
  course?: string;       // the road there, where the land says how it lies (Land road)
  why: 'trips' | 'foothold';
  saves: Partial<Record<Resource, number>>; // how much shorter each walk gets, there and back
  gains: number;         // how much nearer a rival it is than any they have; 0 for one that is for trips
}

/** How a town grows round its outposts. */
export interface GrowthRules {
  order: string[];       // the buildings it puts up round one, in turn; one that takes another the town hasn't yet waits its turn out
  most: number;          // to an outpost
  near: number;          // from the outpost's middle to theirs, at most: never more than half of `apart`, so nobody else's is among them
  gap: number;           // free ground round each, but for the road
  after: number;         // how many works of its plan a town has done before the first
  each: number;          // and how many more before each one after that, until the plan is done
}

const whole = (n: unknown, min: number, max: number) => Number.isInteger(n) && (n as number) >= min && (n as number) <= max;
/** What is wrong with a game's numbers, if anything. */
export function noOutposts(r: OutpostRules): string | undefined {
  if (!whole(r?.plot, 6, 60) || r.plot % 2) return 'outposts need a plot of 6..60 cells, an even number';
  if (!whole(r.margin, 1, 16)) return 'outposts need a margin of 1..16 cells';
  if (!whole(r.apart, r.plot + 2 * r.margin, 400)) return 'outposts must be apart by at least ' + (r.plot + 2 * r.margin) + ' cells, and at most 400';
  if (!whole(r.far, r.apart, 400)) return 'outposts must reach as far as they are apart, and at most 400 cells';
  if (!whole(r.walk, r.far, 800)) return 'outposts need a walk from far to 800 cells';
  if (!whole(r.most, 1, 8)) return 'outposts need a most of 1..8';
  if (!whole(r.saves, 1, 2 * r.walk) || !whole(r.gains, 1, r.far)) return 'outposts need saves and gains of a cell or more';
  return undefined;
}

/** The same for how it grows round them. */
export function noGrowth(r: OutpostRules, g: GrowthRules): string | undefined {
  if (!Array.isArray(g?.order) || !g.order.length) return 'outposts grow by an order of buildings';
  if (!whole(g.most, 1, 16)) return 'outposts grow by a most of 1..16';
  if (!whole(g.near, r.plot, r.apart >> 1)) return 'outposts grow near, from their plot to half of what they are apart';
  if (!whole(g.gap, 1, 8)) return 'outposts grow with a gap of 1..8 cells';
  if (!whole(g.after, 1, 200) || !whole(g.each, 0, 50)) return 'outposts grow after 1..200 works, and each 0..50 more';
  return undefined;
}

const square = (a: Cell, b: Cell) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
/** Whether the distances let a faction have an outpost there: near enough to one
 * of its own that stands, and far enough from everybody's, whatever state they are in. */
export const allowed = (r: OutpostRules, faction: string, posts: readonly Post[], at: Cell): boolean =>
  posts.every(p => square(p, at) >= r.apart ** 2) &&
  posts.some(p => p.faction === faction && p.stands && square(p, at) <= r.far ** 2);

/** The same site as a post: from now on it keeps everybody else away. */
export const planned = (faction: string, s: Site): Post => ({faction, x: s.x, z: s.z, door: s.door, stands: false});

const step = [[0, 1], [1, 0], [0, -1], [-1, 0]];
/** The cell in front of a plot's side, in the middle of it. A plot runs from its middle less half to its middle and half, that cell not. */
const doorOf = (r: OutpostRules, at: Cell, side: number): Cell => {
  const [dx, dz] = step[side], half = r.plot / 2, out = dx + dz > 0 ? half : half + 1;
  return {x: at.x + dx * out, z: at.z + dz * out};
};

// ---- Walks ----

// Whole numbers, so that sums are exact: 5 to the next cell, 7 across a corner.
const STRAIGHT = 5, ACROSS = 7, FAR = 0x7fffffff;
// How far round a spot that nobody can stand on to look for ground beside it.
const BESIDE = 4;
export interface Box {x: number; z: number; wide: number; deep: number}
type Open = (x: number, z: number) => boolean;
/** How far every cell of a box is on foot from the nearest of some others, up to `most`. Nothing is open outside the box. */
class Walks {
  readonly cost: Int32Array;
  constructor(private readonly box: Box, private readonly open: Open, from: readonly Cell[], most: number) {
    const {wide, deep} = box, cost = this.cost = new Int32Array(wide * deep).fill(FAR);
    // A queue for each cost there can be ahead of the one it is at: no sorting.
    const queue: number[][] = Array.from({length: ACROSS + 1}, () => []);
    for (const c of from) if (this.has(c.x, c.z)) { const i = this.at(c.x, c.z); if (cost[i]) { cost[i] = 0; queue[0].push(i); } }
    for (let now = 0, idle = 0; idle <= ACROSS && now <= most; now++) {
      const list = queue[now % queue.length];
      idle = list.length ? 0 : idle + 1;
      for (const i of list) {
        if (cost[i] !== now) continue; // reached sooner since
        const x = box.x + i % wide, z = box.z + Math.floor(i / wide);
        this.beside(x, z, (nx, nz, more) => {
          const j = this.at(nx, nz), then = now + more;
          if (then >= cost[j] || then > most) return;
          cost[j] = then;
          queue[then % queue.length].push(j);
        });
      }
      list.length = 0;
    }
  }
  private at(x: number, z: number) { return (z - this.box.z) * this.box.wide + x - this.box.x; }
  private has(x: number, z: number) { const {box} = this; return x >= box.x && z >= box.z && x < box.x + box.wide && z < box.z + box.deep; }
  /** The cells next to one, corners only where both ways round are open. */
  private beside(x: number, z: number, visit: (x: number, z: number, more: number) => void) {
    const {open} = this, e = open(x + 1, z), w = open(x - 1, z), n = open(x, z + 1), s = open(x, z - 1);
    if (n) visit(x, z + 1, STRAIGHT);
    if (e) visit(x + 1, z, STRAIGHT);
    if (s) visit(x, z - 1, STRAIGHT);
    if (w) visit(x - 1, z, STRAIGHT);
    if (n && e && open(x + 1, z + 1)) visit(x + 1, z + 1, ACROSS);
    if (s && e && open(x + 1, z - 1)) visit(x + 1, z - 1, ACROSS);
    if (s && w && open(x - 1, z - 1)) visit(x - 1, z - 1, ACROSS);
    if (n && w && open(x - 1, z + 1)) visit(x - 1, z + 1, ACROSS);
  }
  to(c: Cell): number { return this.has(c.x, c.z) ? this.cost[this.at(c.x, c.z)] : FAR; }
  nearest(of: readonly Cell[]): number { return of.reduce((n, c) => Math.min(n, this.to(c)), FAR); }
  /** The way from one of those it was measured from. */
  way(to: Cell): Cell[] {
    const out = [to];
    for (let c = to, left = this.to(c); left > 0;) {
      let next: Cell | undefined;
      this.beside(c.x, c.z, (x, z, more) => { if (!next && this.to({x, z}) === left - more) next = {x, z}; });
      out.push(c = next!);
      left = this.to(c);
    }
    return out.reverse();
  }
}
/** The ground nearest a spot that somebody can stand on: itself, or the ring of cells round whatever is in the way. */
function around(open: Open, c: Cell): Cell[] {
  for (let r = 0; r <= BESIDE; r++) {
    const ring: Cell[] = [];
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++)
      if (Math.max(Math.abs(dx), Math.abs(dz)) === r && open(c.x + dx, c.z + dz)) ring.push({x: c.x + dx, z: c.z + dz});
    if (ring.length) return ring;
  }
  return [];
}

/** Where no road gets by, though people do. What one search runs into, every later way of it goes round, or is not looked at at all. */
class Bars {
  private readonly cells = new Set<number>();
  private round?: Walks;
  constructor(private readonly box: Box, private readonly open: Open, private readonly from: readonly Cell[], private readonly most: number) {}
  private at(x: number, z: number) { return (z - this.box.z) * this.box.wide + x - this.box.x; }
  /** Whether there may still be a way to there. */
  leaves(to: Cell): boolean { return !this.round || this.round.to(to) <= this.most; }
  /** The road to a site near the way on foot from there, or near the next best where that one gets stuck. undefined: none. */
  *road(road: Road, at: Cell, side: number, door: Cell, past: Open, foot: readonly Cell[]): Seeking<{way: Cell[], course: string} | undefined> {
    for (;;) {
      if (foot.some(c => this.cells.has(this.at(c.x, c.z)))) {
        yield WALKS;
        const out = new Walks(this.box, (x, z) => past(x, z) && !this.cells.has(this.at(x, z)), [door], this.most), end = out.nearest(this.from);
        if (end > this.most) return undefined;
        foot = out.way(this.from.find(c => out.to(c) === end)!).reverse();
      }
      const laid = yield* road(at, side, foot);
      if ('way' in laid) return laid;
      const {stuck} = laid;
      // At its own door it is the site that won't do.
      if (!stuck || Math.max(Math.abs(stuck.x - door.x), Math.abs(stuck.z - door.z)) < 2 * BAR) return undefined;
      const c = foot.reduce((a, b) => square(b, stuck) < square(a, stuck) ? b : a), before = this.cells.size;
      for (let z = c.z - BAR; z <= c.z + BAR; z++) for (let x = c.x - BAR; x <= c.x + BAR; x++)
        if (x >= this.box.x && z >= this.box.z && x < this.box.x + this.box.wide && z < this.box.z + this.box.deep) this.cells.add(this.at(x, z));
      if (this.cells.size === before) return undefined;
      yield WALKS;
      this.round = new Walks(this.box, (x, z) => this.open(x, z) && !this.cells.has(this.at(x, z)), this.from, this.most);
    }
  }
}

// ---- Choosing ----

// About what one search on foot is worth (seeking.ts), in places a road looks at.
const WALKS = 1500;
// How far to each side of where one gets stuck no other is tried: about as far as it looked beside its way (country.ts).
const BAR = 8;
// The places looked at: one in every square of the map this wide, wherever in it the seed says.
const GRID = 6;
const place = (seed: number, gx: number, gz: number): Cell => {
  const roll = mix(seed, gx, gz, 0x7441) >>> 0;
  return {x: gx * GRID + roll % GRID, z: gz * GRID + (roll >>> 8) % GRID};
};

/** All the land a search reads: the ground within reach of what stands of theirs, what they go
 * for as far as anybody walks, and some more for ways round. */
export function ranged(r: OutpostRules, from: readonly Post[], wants: readonly Want[]): Box {
  const room = r.far + r.plot + 32;
  const goals = wants.flatMap(w => w.spots).filter(s => from.some(p => Math.max(Math.abs(p.x - s.x), Math.abs(p.z - s.z)) <= r.walk));
  const span = (of: 'x' | 'z') => {
    const low = Math.min(...from.map(p => p[of] - room)), high = Math.max(...from.map(p => p[of] + room));
    return goals.reduce(([a, b], s) => [Math.min(a, s[of] - 32), Math.max(b, s[of] + 32)], [low, high]);
  };
  const [x0, x1] = span('x'), [z0, z1] = span('z');
  return {x: x0, z: z0, wide: x1 - x0 + 1, deep: z1 - z0 + 1};
}

/** Where a faction's next outpost goes, or undefined where there is no good place
 * or it should have no more. press: the rivals' halls it would do well to be nearer
 * to, for as long as it would; none: it only looks after its walks. */
export const nextOutpost = (...of: Parameters<typeof seekOutpost>): Site | undefined => finish(seekOutpost(...of));
/** The same a little at a time. */
export function* seekOutpost(r: OutpostRules, seed: number, faction: string, posts: readonly Post[], wants: readonly Want[], land: Land,
    press: readonly Cell[] = []): Seeking<Site | undefined> {
  const own = posts.filter(p => p.faction === faction), from = own.filter(p => p.stands), mine = own.filter(p => !p.hall);
  if (!from.length || mine.length >= r.most || mine.some(p => !p.stands)) return undefined;

  const half = r.plot / 2, box = ranged(r, from, wants);
  const known = new Uint8Array(box.wide * box.deep);
  const open: Open = (x, z) => {
    const dx = x - box.x, dz = z - box.z;
    if (dx < 0 || dz < 0 || dx >= box.wide || dz >= box.deep) return false;
    const i = dz * box.wide + dx;
    return (known[i] ||= land.open(x, z) ? 1 : 2) === 1;
  };
  const most = r.walk * STRAIGHT, doors = from.flatMap(p => around(open, p.door)), home = new Walks(box, open, doors, most);

  // What each walk is today, and from anywhere else. Not for what they have enough of: nor may a
  // shorter walk to that be the reason for one.
  const trips = RESOURCES.flatMap(what => {
    const all = wants.filter(w => w.what === what && w.need > 0);
    if (!all.length) return [];
    const spots = all.flatMap(w => w.spots.flatMap(s => around(open, s)));
    const now = Math.min(home.nearest(spots), most); // none within reach: as good as the longest
    return [{what, need: Math.max(...all.map(w => w.need)), spots, now, walks: new Walks(box, open, spots, now)}];
  });
  const cells = (cost: number) => 2 * cost / STRAIGHT;
  const saved = (walks: readonly number[]) => trips.map((t, i) => cells(Math.max(0, t.now - walks[i])));
  const worth = (s: readonly number[]) => s.some(n => n >= r.saves) ? s.reduce((n, of, i) => n + of * trips[i].need, 0) : 0;
  const off = (at: Cell) => press.reduce((n, p) => Math.min(n, Math.sqrt(square(p, at))), Infinity), today = from.reduce((n, p) => Math.min(n, off(p)), Infinity);

  type Option = {at: Cell, side: number, door: Cell, score: number, walk: number};
  const forTrips: Option[] = [], footholds: Option[] = [];
  for (let gz = Math.floor(box.z / GRID); gz * GRID < box.z + box.deep; gz++) for (let gx = Math.floor(box.x / GRID); gx * GRID < box.x + box.wide; gx++) {
    const at = place(seed, gx, gz);
    if (!allowed(r, faction, posts, at)) continue;
    const gains = press.length ? today - off(at) : 0;
    for (let side = 0; side < 4; side++) {
      const door = doorOf(r, at, side), walk = home.to(door);
      if (walk > most) continue;
      const score = worth(saved(trips.map(t => t.walks.to(door)))), o = {at, side, door, walk};
      if (score) forTrips.push({...o, score});
      if (gains >= r.gains) footholds.push({...o, score: gains});
    }
  }
  const order = (a: Option, b: Option) => b.score - a.score || a.walk - b.walk || a.at.x - b.at.x || a.at.z - b.at.z || a.side - b.side;
  const bars = new Bars(box, open, doors, most);
  for (const why of ['trips', 'foothold'] as const) for (const {at, side, door, score} of (why === 'trips' ? forTrips : footholds).sort(order)) {
    if (!bars.leaves(door) || !land.buildable(at.x, at.z, half + r.margin, side) || !land.free(at.x, at.z, half + r.margin)) continue;
    // As it will be with the outpost there: nobody walks through that.
    yield WALKS;
    const past: Open = (x, z) => (x < at.x - half || z < at.z - half || x >= at.x + half || z >= at.z + half) && open(x, z);
    const out = new Walks(box, past, [door], most), end = out.nearest(doors);
    if (end > most) continue;
    const saves = saved(trips.map(t => out.nearest(t.spots)));
    if (why === 'trips' && !worth(saves)) continue;
    const foot = out.way(doors.find(c => out.to(c) === end)!).reverse(), road = land.road && (yield* bars.road(land.road, at, side, door, past, foot));
    if (land.road && !road) continue;
    const {way} = road ?? {way: foot};
    return {...at, front: side, door: way[way.length - 1], why, way, ...road && {course: road.course},
      saves: Object.fromEntries(trips.flatMap((t, i) => saves[i] ? [[t.what, saves[i]]] : [])), gains: why === 'foothold' ? score : 0};
  }
  return undefined;
}

// ---- Growing round one ----

/** The land as nextLot asks about it. */
export interface LotLand {
  open(x: number, z: number): boolean;                 // as for an outpost
  fits(at: Cell, side: number): boolean;               // dry, level and free, the building with its front to that side and the gap round it
  /** How far the building goes from its middle each way with its front to that side, and where the cell in front of its door is from there.
   * back: how much further from a road it may stand, for stairs down to it; 0 by default. */
  lies(side: number): {half: Cell, door: Cell, back?: number};
  road?: Road;
}
export interface Lot extends Cell {
  front: number;         // as for an outpost
  door: Cell;            // the open cell in front of it
  way: Cell[];           // from a cell of the outpost's roads to that one, both included: just that one where a road goes by already
  course?: string;       // as for an outpost
}
// How long a new street is, at least.
const STREET = 8;
/** Where the next building round an outpost goes, or undefined where there is no room: with its door on one of the
 * roads that lead to that outpost, or at the end of one more that leads on from them. post: its middle.
 * roads: its door, and every cell of its roads. n: how many there are round it already: every third
 * one, the first among them, opens a street of its own where there is any room for that. */
export const nextLot = (...of: Parameters<typeof seekLot>): Lot | undefined => finish(seekLot(...of));
/** The same a little at a time. */
export function* seekLot(g: GrowthRules, seed: number, post: Cell, roads: readonly Cell[], n: number, land: LotLand): Seeking<Lot | undefined> {
  const reach = g.near + 24, box = {x: post.x - reach, z: post.z - reach, wide: 2 * reach + 1, deep: 2 * reach + 1};
  const on = new Set(roads.map(c => c.x + ',' + c.z));
  // Asked once of every cell: the land costs far more to ask than to look up.
  const known = new Int8Array(box.wide * box.deep), open: Open = (x, z) => {
    const i = (z - box.z) * box.wide + x - box.x;
    if (x < box.x || z < box.z || x >= box.x + box.wide || z >= box.z + box.deep) return false;
    return (known[i] ||= on.has(x + ',' + z) || land.open(x, z) ? 1 : -1) > 0;
  };
  const most = 2 * g.near * STRAIGHT, walks = new Walks(box, open, roads, most), first = new Walks(box, open, roads.slice(0, 1), 2 * most);
  const near = (at: Cell) => square(at, post) <= g.near ** 2, sides = [0, 1, 2, 3].map(side => ({side, ...land.lies(side)}));
  type Option = {at: Cell, side: number, door: Cell, score: number, street: boolean};
  const options: Option[] = [], add = (at: Cell, side: number, door: Cell) => {
    const walk = walks.to(door);
    // The nearest first on foot, give or take what the seed says.
    if (near(at) && walk <= most) options.push({at, side, door, street: walk >= STREET * STRAIGHT, score: first.to(door) + 3 * walk + (mix(seed, at.x, at.z, 0x6c74) >>> 0) % 40});
  };
  // Not over the road itself: off the edge of one that is wide.
  for (const {side, door, back = 0} of sides) for (const c of roads) if (square(c, post) <= (2 * g.near) ** 2 && !on.has((c.x - step[side][0]) + ',' + (c.z - step[side][1])))
    for (let n = 0; n <= back; n++) add({x: c.x - door.x - n * step[side][0], z: c.z - door.z - n * step[side][1]}, side, c);
  const low = (at: number) => Math.floor((at - g.near) / GRID), high = (at: number) => Math.floor((at + g.near) / GRID);
  for (let gz = low(post.z); gz <= high(post.z); gz++) for (let gx = low(post.x); gx <= high(post.x); gx++) {
    const at = place(seed, gx, gz);
    for (const {side, door} of sides) add(at, side, {x: at.x + door.x, z: at.z + door.z});
  }
  const wants = n % 3 === 0;
  options.sort((a, b) => Number(b.street === wants) - Number(a.street === wants) || a.score - b.score || a.at.x - b.at.x || a.at.z - b.at.z || a.side - b.side);
  const bars = new Bars(box, open, roads, most);
  for (const {at, side, door} of options) {
    if (!bars.leaves(door) || !land.fits(at, side)) continue;
    yield WALKS;
    const {half} = sides[side], past: Open = (x, z) => (x < at.x - half.x || z < at.z - half.z || x >= at.x + half.x || z >= at.z + half.z) && open(x, z);
    const out = new Walks(box, past, [door], most), end = out.nearest(roads);
    if (end > most) continue;
    const foot = out.way(roads.find(c => out.to(c) === end)!).reverse(), road = land.road && (yield* bars.road(land.road, at, side, door, past, foot));
    if (land.road && !road) continue;
    const {way} = road ?? {way: foot};
    return {...at, front: side, door: way[way.length - 1], way, ...road && {course: road.course}};
  }
  return undefined;
}
