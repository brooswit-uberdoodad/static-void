// How the computer's people keep out of each other's way, now that nobody walks
// through anybody (bodies.ts). It decides where somebody means to go and never
// moves them: a refused step is still refused by the walk itself.
//
// Somebody in the way is walked round, on the right when either side would do,
// so two who meet pass each other. Where there is no room to pass, in a
// doorway, on a stair or a ladder, one of the two goes back to the nearest place
// off the other's way and lets them by. Who that is stays the same until they
// are past, and whoever makes way for somebody passes their claim on to anyone
// behind them, so a file backs out from its end. townsfolk.ts says who asks.
//
// Pure: no tables.
import {CLEAR, open, type Other} from './bodies';
import {findPath, type Ground, type Leg, type Node, type Search} from './nav';
import {BODY, INPUT_SCALE, STEP, cellOf, clinging, type Columns, type Walker} from './walk';

type Tick = (mx: number, mz: number, act: number) => Walker;
const TURNS = [[0.82, 0.57], [0.34, 0.94]]; // how far to a side: a little, or nearly across

/** This tick's input, turned to go round whoever is right ahead, and who it is
 * if neither side has room. tick: where an input would take them. */
export function skirt(b: Walker, mx: number, mz: number, act: number, others: readonly Other[], tick: Tick, step = STEP): {mx: number, mz: number, met?: Other} {
  const size = Math.sqrt(mx * mx + mz * mz), want = Math.min(1, size / INPUT_SCALE) * step;
  if (want < 1 / 64) return {mx, mz};
  const ux = mx / size, uz = mz / size, ahead = (o: Other) => (o.x - b.x) * ux + (o.z - b.z) * uz;
  const off = (o: Other) => Math.hypot(o.x - b.x, o.z - b.z);
  // Whoever is a floor above or below is in nobody's way.
  const near = others.filter(o => o.y < b.y + BODY + 0.6 && b.y < o.y + o.height + 0.6 && off(o) < CLEAR + want + 1 / 16 && ahead(o) > 0).sort((p, q) => off(p) - off(q));
  if (!near.length) return {mx, mz};
  // How far that gets them, and how far along; nowhere, if it is off an edge.
  const go = (x: number, z: number) => {
    const n = tick(x, z, act), dx = n.x - b.x, dz = n.z - b.z;
    return n.vy || Math.abs(n.y - b.y) > 0.6 ? {far: 0, along: -1} : {far: Math.hypot(dx, dz), along: dx * ux + dz * uz};
  };
  const straight = go(mx, mz).along;
  if (straight > want * 0.7) return {mx, mz};
  // They stand to one side of the way: past them on the other.
  const o = near[0], side = (o.x - b.x) * uz - (o.z - b.z) * ux; // more than 0: on the left
  const sides = side < -0.1 ? [-1, 1] : [1, -1];
  for (const s of sides) for (const [along, across] of TURNS) {
    const x = Math.round((ux * along - s * uz * across) * size), z = Math.round((uz * along + s * ux * across) * size);
    const n = go(x, z);
    if (n.far > want * 0.6 && n.along > 0) return {mx: x, mz: z};
  }
  return straight > want * 0.3 ? {mx, mz} : {mx, mz, met: o};
}

/** Who is on the ladder that somebody is about to take: it has room for one at a time. */
export function onLadder(b: Walker, path: readonly Leg[], at: number, others: readonly Other[]): Other | undefined {
  if (path[at]?.move !== 'climb' || b.vy || clinging(b.grip ?? 0)) return undefined;
  let end = at, low = b.y, high = b.y;
  while (path[end]?.move === 'climb') { low = Math.min(low, path[end].y); high = Math.max(high, path[end].y); end++; }
  const rungs = path.slice(at, end);
  return others.find(o => o.y > low + 0.3 && o.y < high - 0.3 && rungs.some(l => Math.hypot(l.x - o.x, l.z - o.z) < 0.95));
}

/** Whether the next of a way, from leg `at` and where they are now, leads through somewhere. */
export function through(columns: Columns, from: Node, path: readonly Leg[], at: number, place: Node, legs = 8, room = CLEAR): boolean {
  const body: Other = {key: '', x: 0, z: 0, y: 0, height: 0};
  let a = from;
  for (const b of path.slice(at, at + legs)) {
    // The nearest point of this stretch, at the height of whichever end is nearer.
    const dx = b.x - a.x, dz = b.z - a.z, long = dx * dx + dz * dz;
    const s = long ? Math.max(0, Math.min(1, ((place.x - a.x) * dx + (place.z - a.z) * dz) / long)) : 0, end = s < 0.5 ? a : b;
    const x = a.x + dx * s, z = a.z + dz * s;
    if (Math.hypot(place.x - x, place.z - z) < room - 1 / 64) {
      const base = columns(cellOf(end.x), cellOf(end.z))?.base;
      Object.assign(body, {x: place.x, z: place.z, y: end.y, height: 1.8, base});
      if (!open(columns, place, [body])) return true;
    }
    a = b;
  }
  return false;
}

/** The leg that what is left of a way begins with, for whoever may be in it. A middle they only came beside, since
 * somebody stands on it (steer's taken), is not behind them yet: past the corner of a doorway, say, it is the one way on. */
export function legLeft(path: readonly Leg[], at: number, b: {x: number, z: number}): number {
  const last = path[at - 1], next = path[at];
  if (last?.move !== 'walk' || next?.move !== 'walk') return at;
  const dx = next.x - last.x, dz = next.z - last.z, long = Math.hypot(dx, dz), x = b.x - last.x, z = b.z - last.z;
  return long && (x * dx + z * dz) / long < 0.5 && Math.abs(x * dz - z * dx) / long > 0.3 ? at - 1 : at;
}

/** Whether somebody can go straight from here to there without coming any nearer to another than two bodies do. */
export function clearOf(from: {x: number, z: number}, to: {x: number, z: number}, o: {x: number, z: number}): boolean {
  const dx = to.x - from.x, dz = to.z - from.z, long = dx * dx + dz * dz;
  const s = long ? Math.max(0, Math.min(1, ((o.x - from.x) * dx + (o.z - from.z) * dz) / long)) : 0;
  return s === 0 || Math.hypot(o.x - from.x - dx * s, o.z - from.z - dz * s) >= CLEAR - 1 / 64;
}

/** The way to the nearest place that will do, wherever that is; [] for right here. cost: of a cell beyond the walk itself, Infinity for no way through. */
export function nearest(ground: Ground, from: Node, will: (n: Node) => boolean, cost: (x: number, z: number, y: number) => number, spent?: {looked: number}): Leg[] | undefined {
  return findPath(ground, from, [from], {done: will, greed: 0, budget: 700, hands: false, extra: cost, spent});
}

/** How near somebody goes to a threat on their way from it or round it, in cells, while they have the choice. */
export const WARY = 4;
type Spot = {x: number, z: number};
/** How far the nearest of them is: Infinity for none. */
export const offFrom = (threats: readonly Spot[], p: Spot): number => threats.reduce((d, o) => Math.min(d, Math.hypot(o.x - p.x, o.z - p.z)), Infinity);
/** What a cell costs whoever would keep off those threats, for findPath's `extra`: no way at all right by one, unless
 * they are that near already, and the dearer the nearer up to twice as far. */
export function dread(threats: readonly Spot[], from: Spot): (x: number, z: number) => number {
  const near = Math.min(WARY, offFrom(threats, from) - 0.5);
  return (x, z) => { const d = offFrom(threats, {x, z}); return d < near ? Infinity : d < WARY * 2 ? (WARY * 2 - d) * 2 : 0; };
}
/** Whether what is left of a way from here takes nobody nearer to them than they are. */
export const heeds = (path: readonly Spot[], leg: number, threats: readonly Spot[], from: Spot): boolean => path.slice(leg).every(l => offFrom(threats, l) >= offFrom(threats, from) - 0.75);
/** The way out of danger for whoever can't face it, a person or an animal: to the nearest place `clear` cells off
 * every threat, by a way past none of them; or, where there is no such place in reach, to the one there is that is
 * farthest from them. [] for right here, undefined only for somebody who can't take a step. will: what else a place has to be. */
export function refuge(ground: Ground, from: Node, threats: readonly Spot[], clear: number,
    {will = () => true, extra, budget = 1600, ...rest}: Omit<Search, 'done'> & {will?: (n: Node) => boolean} = {}): Leg[] | undefined {
  const fear = dread(threats, from), cost = (x: number, z: number, y: number) => fear(x, z) + (extra?.(x, z, y) ?? 0);
  let best: Node | undefined, most = -1;
  const look: Search = {greed: 0, ...rest, budget, extra: cost};
  const way = findPath(ground, from, [from], {...look, done: n => {
    const off = offFrom(threats, n);
    if (off <= most || !will(n) || rest.taken?.(n)) return false;
    best = n; most = off;
    return off >= clear;
  }});
  return way ?? (best && findPath(ground, from, [best], look));
}
