// Leaps: the ways on that take a skill, for a character who has one. A leap is a
// jump toward a cell further on, or higher, with some keys held: the run key,
// jump, or both, and maybe along a wall to one side. What that comes to (a ledge
// caught and pulled up on, a wallrun, whatever else a held key does) is up to
// walk.ts and to the character's own skills. So nothing here knows how far
// anybody can go: a leap is found by trying it out, with the very ticks the
// character would walk (Tick), and is only a way if that ends standing on the
// place it was for. What is out of anybody's reach is told by the same ticks
// too, taken once over open air (gauge), so that it isn't tried again and again.
//
// Every leap starts and ends standing, on the middle of a cell. On ground that
// holds that gives a character all of its time in the air back (walk.ts), so what
// it has left isn't guessed at but read off the same ticks, once it stands there.
//
// Pure: no tables. nav.ts asks for leaps where a way on foot ends, and takes one
// only where it is cheaper than going round.
import {BODY, GRAVITY, HOLD, INPUT_SCALE, JUMP, JUMP_SPEED, MANTLE_REACH, RADIUS, RUN, SLIDE, SPRINT, SPRINT_START, STEP, STEP_DOWN, STEP_UP, TICK_SECONDS, cellOf, clinging, rideOf, sheer, topOf, type Span, type Walker} from './walk';
import {landing} from './bodies';
import type {Ground, Leg, Node, Steer} from './nav';

/** One tick of a character's own walking, with its own skills and free hands. */
export type Tick = (w: Walker, mx: number, mz: number, act: number) => Walker;
export interface Leaper {
  /** Those with the same skills have the same. */
  who: string;
  tick: Tick;
  /** How far and how high that gets it at best (gauge). */
  reach: Reach;
  /** What landing at this speed (cells a second down) costs them; Infinity: they never would. */
  lands?: (speed: number) => number;
}
/** How a leap is taken: the keys held in the air, and the wall it keeps to: on
 * the right of the way it goes (1), on the left (-1), or none (0). off: how it leaps off a
 * wall on the way (walk.ts Walljump), by letting go of the run key: 'up', wherever a run up or along
 * one is at its highest; 'soon' and 'low', out from a slide down the wall toward WAYS[wall], as
 * soon as it slides or once it has come down far enough for where it is going. */
export type Keys = {held: number, side: number, off?: 'up' | 'soon' | 'low', wall?: number};
export type LeapMove = `leap ${string}`;
/** high: how high its feet get by themselves, at a wall. tall: and leaping up off it, if that is higher.
 * ways: where they are from the middle of the cell a leap starts from, tick by tick over open air, by
 * its keys. out: the same from where it leaps out from a wall; empty for whoever can't. */
export type Reach = {high: number, tall: number, ways: Map<LeapMove, {far: number, up: number}[]>, out: {far: number, up: number}[]};
/** What a leap comes to when it is tried out. speed: how fast it comes down, where it does (bodies.ts landing).
 * skill: the wallrun ticks it takes. used: those still counted as
 * used once they stand there: none, wherever standing gives a character all of it back (walk.ts). */
export type Flight = {ticks: number, skill: number, speed: number, deep: number, used: number};

export const FAR = 12;           // cells a leap may go
export const LONGEST = 160;             // ticks one is tried for
const RUN_UP = 0.5 - RADIUS - 1 / 128; // how far past the middle of a cell it jumps: as far as anybody walks at an edge (walk.ts STEP_OFF)
const LEAN = 400;                // how hard it keeps to a wall, for INPUT_SCALE along it
export const SPOT = 1 / 256;     // how near the middle of its cell a leap starts from
const TOP = 1;                   // cells a second up that a run on a wall is about over at
const MISS = 2.5;                // cells under both ends that a leap is given up as missed
// What a leap costs, in cells walked (a quarter of a second each):
const EFFORT = 4;                // hands empty, stopping for it and getting up again
const SKILL = 1;                 // a second of a skill
const SAFE = 3, FALL = 0.5;      // a cube there is to fall, over the first few
const ACROSS = 5;                // cells to a wall that one slides down
const DEEP = 8;                  // cubes down that one may go
const KEPT = 20000;              // leaps remembered at once

export const leapMove = (k: Keys): LeapMove => `leap ${k.held} ${k.side}${k.off ? ' ' + k.off : ''}${k.wall === undefined ? '' : ' ' + k.wall}`;
/** The keys of a leap; undefined for any other move. */
export function keysOf(move: string): Keys | undefined {
  if (!move.startsWith('leap ')) return undefined;
  const [, held, side, off, wall] = move.split(' ');
  return {held: +held, side: +side, ...off && {off: off as Keys['off']}, ...wall && {wall: +wall}};
}

/** This tick's input for a leap from one place to another, going by nothing but where
 * the walker is now. undefined: it is neither at the start, in the air nor at the end. */
export function leap(w: Walker, from: Node, to: Node, keys: Keys): Omit<Steer, 'at'> | undefined {
  if (keys.wall !== undefined) return leapOut(w, from, to, keys, WAYS[keys.wall]);
  const dx = Math.sign(to.x - from.x), dz = Math.sign(to.z - from.z), far = Math.abs(to.x - from.x) + Math.abs(to.z - from.z);
  const gone = (w.x - from.x) * dx + (w.z - from.z) * dz, left = far - gone;
  const straight = (size: number): Omit<Steer, 'at'> => {
    // To the middle of the cell it is for, the last step only as long as it needs to be.
    const x = to.x - w.x, z = to.z - w.z, length = Math.sqrt(x * x + z * z), scale = INPUT_SCALE / Math.max(length, size);
    return {mx: Math.round(x * scale), mz: Math.round(z * scale), act: 0};
  };
  // Along a wall it goes the same way from the first step on: a turn would take its speed (walk.ts turnLoss).
  const ahead = keys.side ? {mx: dx * INPUT_SCALE + dz * keys.side * LEAN, mz: dz * INPUT_SCALE - dx * keys.side * LEAN} : {mx: dx * INPUT_SCALE, mz: dz * INPUT_SCALE};
  if (w.vy !== 0 || clinging(w.grip ?? 0)) {
    // Hands on something: pull up.
    if (clinging(w.grip ?? 0)) return {mx: dx * INPUT_SCALE, mz: dz * INPUT_SCALE, act: HOLD};
    if (keys.off && tops(w, to)) return {...straight(STEP), act: keys.held & ~SPRINT};
    const run = keys.held & SPRINT ? STEP * Math.max(SPRINT_START, (w.pace ?? 0) / 1_000_000) : STEP;
    return {...keys.side && left > 0.5 ? ahead : straight(run), act: keys.held};
  }
  if (Math.abs(w.y - to.y) <= 0.6 && Math.abs(left) < 0.9) return straight(STEP);
  if (Math.abs(w.y - from.y) > 0.6 || gone < -0.1 || gone > 0.5) return undefined;
  if (w.pace && gone <= SPOT) return {mx: 0, mz: 0, act: 0}; // what is left of the last run would take it another way
  const now = far === 1 || gone >= RUN_UP;
  return {...ahead, act: now ? JUMP | keys.held : keys.held & SPRINT};
}

// Whether a run on a wall is at its highest with more to go than the hands do: the time to leap up off it.
const tops = (w: Walker, to: Node) => rideOf(w).state === RUN && w.vy <= TOP && (to.y - w.y > MANTLE_REACH || !rideOf(w).leaps);
/** leap(), for one that slides down the wall (dx, dz) from here and leaps out from it: into the
 * column of cells it is for, against the wall, and off it. */
function leapOut(w: Walker, from: Node, to: Node, keys: Keys, [dx, dz]: number[]): Omit<Steer, 'at'> | undefined {
  const x = to.x - w.x, z = to.z - w.z, near = Math.max(Math.abs(x), Math.abs(z)), {state, leaps} = rideOf(w);
  const toward = (x: number, z: number, act: number) => { const scale = INPUT_SCALE / Math.max(Math.sqrt(x * x + z * z), STEP); return {mx: Math.round(x * scale), mz: Math.round(z * scale), act} };
  // Across the wall's own way: what is left to the cells it is to come down in.
  const cross = dx ? z : x, along = dx ? [0, Math.sign(to.z - from.z)] : [Math.sign(to.x - from.x), 0], [ax, az] = along[0] || along[1] ? along : [dx, dz];
  if (clinging(w.grip ?? 0)) return leaps ? toward(-dx, -dz, HOLD) : undefined;
  if (w.vy !== 0) {
    if (leaps) return toward(x, z, HOLD);
    // How far down it comes on the way there from the wall.
    const far = Math.max(0, Math.abs(dx ? x : z) - RADIUS - 0.5), time = far / 6, down = 4 * time + GRAVITY / 2 * time * time;
    if (state === SLIDE && (keys.off === 'soon' || w.y - to.y <= down + 0.5)) return {...toward(dx, dz, 0)};
    return Math.abs(cross) > 0.5 ? toward(dx ? dx / 8 : x, dz ? dz / 8 : z, keys.held) : toward(dx || x, dz || z, keys.held);
  }
  if (Math.abs(w.y - to.y) <= 0.6 && near < 0.9) return toward(x, z, 0);
  const gone = (w.x - from.x) * ax + (w.z - from.z) * az;
  if (Math.abs(w.y - from.y) > 0.6 || gone < -0.1 || gone > 0.5) return undefined;
  if (w.pace && gone <= SPOT) return {mx: 0, mz: 0, act: 0};
  return toward(ax, az, gone >= RUN_UP ? JUMP | keys.held : keys.held & SPRINT);
}

const standing = ({x, z, y}: Node, used: number): Walker => ({x, z, y, vy: 0, crouch: false, ...used && {wallran: used}});
/** Try a leap out. undefined: it doesn't end standing on the place it was for. each: is told every place on the way. */
export function fly(g: Ground, by: Leaper, from: Node, to: Node, keys: Keys, start: Walker = standing(from, 0), each?: (w: Walker) => void): Flight | undefined {
  let w = {...start}, speed = 0, deep = 0, skill = 0;
  // Heights as the column it starts from counts them (walk.ts reframe).
  const home = g.columns(from.x, from.z)?.base, frame = (x: number, z: number) => {
    const base = g.columns(cellOf(x), cellOf(z))?.base;
    return home !== undefined && base === undefined ? home : home === undefined && base !== undefined ? -base : 0;
  };
  const there = frame(to.x, to.z), under = Math.min(from.y, to.y + there) - MISS;
  for (let ticks = 0; ticks < LONGEST; ticks++) {
    const still = w.vy === 0 && !clinging(w.grip ?? 0);
    if (still && Math.abs(w.y - to.y) <= STEP_UP && Math.max(Math.abs(w.x - to.x), Math.abs(w.z - to.z)) <= STEP / 2)
      return {ticks, skill: Math.max(0, skill - (start.wallran ?? 0)), speed, deep, used: by.tick(w, 0, 0, 0).wallran ?? 0};
    const go = leap(w, from, to, keys);
    if (!go) return undefined;
    const next = by.tick(w, go.mx, go.mz, go.act);
    if (next.x === w.x && next.z === w.z && next.y === w.y && next.vy === w.vy && (next.grip ?? 0) === (w.grip ?? 0) && next.pace === w.pace) return undefined;
    const off = frame(next.x, next.z), at = next.y + off;
    if (at < under) return undefined;
    // Too low for the hands already, and nothing takes them up again.
    if (next.vy < 0 && next.y < w.y && at < to.y + there - MANTLE_REACH - STEP_UP && !clinging(next.grip ?? 0) && !(keys.off === 'up' && keys.side)) return undefined;
    speed = Math.max(speed, landing(w, next));
    skill = Math.max(skill, next.wallran ?? 0);
    // What there is under it, were it to miss.
    const col = g.columns(cellOf(next.x), cellOf(next.z));
    let floor = col?.base ?? 0;
    for (const s of col?.spans ?? []) { const t = topOf(s, next.x, next.z); if (t <= next.y + 0.01 && t > floor) floor = t; }
    deep = Math.max(deep, from.y - floor - off);
    w = next;
    each?.(w);
  }
  return undefined;
}

/** What a leap is worth going round for, in cells walked: never less than the way itself. undefined: not at any price. */
export function costOf(f: Flight, far: number, by: Leaper): number | undefined {
  const lands = by.lands?.(f.speed) ?? 0;
  if (lands === Infinity) return undefined;
  return Math.max(far, f.ticks * STEP) + EFFORT + f.skill * TICK_SECONDS * SKILL + Math.max(0, f.deep - SAFE) * FALL + lands;
}

type Room = [number, number];
const clear = (spans: readonly Span[], top: number, x: number, z: number) => spans.every(s => s.lo >= top + BODY || topOf(s, x, z) <= top);
const WAYS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
// The keys to try, those that use least of a skill first. Jump alone reaches the
// next cell up by itself (nav.ts jump), so a wall is tried with the hands.
const UP: Keys[] = [{held: HOLD, side: 0}, {held: HOLD | SPRINT, side: 0}];
const OVER: Keys[] = [{held: 0, side: 0}, {held: SPRINT, side: 0}, {held: HOLD, side: 0}, {held: HOLD | SPRINT, side: 0}];
// Higher than here the hands first: they are up there sooner.
const CAUGHT = [...OVER].sort((a, b) => (b.held & HOLD) - (a.held & HOLD));
// With leaps up off a wall on the way: after a jump and a run up it, or along it.
const UPPER: Keys[] = [{held: HOLD | SPRINT, side: 0, off: 'up'}], FURTHER: Keys[] = [1, -1].map(side => ({held: HOLD | SPRINT, side, off: 'up'}));
const ALONG: Keys[] = [1, -1].flatMap(side => [{held: SPRINT, side}, {held: HOLD | SPRINT, side}]);

/** What somebody's own ticks can do at best. ticksOn: those ticks on other ground, with free hands. */
export function gauge(ticksOn: (g: Ground) => Tick): Reach {
  const sheer = {lo: 0, hi: LONGEST}, start: Node = {x: 0, z: 0, y: LONGEST / 2}, end = {...start, x: LONGEST};
  let high = 0, tall = 0;
  // Up a wall with no top to it, with every key a leap may hold.
  const climb = ticksOn({solid: () => false, columns: x => ({base: 0, spans: x > 0 ? [sheer] : []})});
  for (let i = 0, w: Walker = {...start, y: 0, vy: 0, crouch: false}; i < LONGEST; i++) {
    w = climb(w, INPUT_SCALE, 0, i ? HOLD | SPRINT : JUMP | HOLD | SPRINT);
    if (w.y <= high && w.vy <= 0) break;
    high = Math.max(high, w.y);
  }
  // And with a leap up off it wherever it tops out.
  for (let i = 0, w: Walker = {...start, y: 0, vy: 0, crouch: false}; i < LONGEST; i++) {
    const off = tops(w, {...start, y: LONGEST});
    w = climb(w, INPUT_SCALE, 0, i ? HOLD | (off ? 0 : SPRINT) : JUMP | HOLD | SPRINT);
    if (rideOf(w).leaps) tall = Math.max(tall, w.y);
  }
  // Off an edge, with nothing beyond it, or nothing but a wall on the side it keeps to: from the
  // start or from anywhere on, as less of it used on the way up is more of it on the way down.
  const ways: Reach['ways'] = new Map();
  for (const k of [...OVER, ...ALONG, ...tall ? FURTHER : []]) {
    const way: {far: number, up: number}[] = [];
    for (let since = 0; since < (k.side ? FAR : 1); since++) {
      const tick = ticksOn({solid: () => false, columns: (x, z) => ({base: 0, spans: z === -k.side && k.side && x >= since ? [sheer] : x > 0 ? [] : [{lo: 0, hi: start.y}]})});
      let w: Walker = {...start, vy: 0, crouch: false};
      for (let i = 0; i < LONGEST && w.y > start.y - DEEP - MANTLE_REACH; i++) {
        const go = leap(w, start, end, k);
        if (!go) break;
        w = tick(w, go.mx, go.mz, go.act);
        way.push({far: w.x, up: w.y - start.y});
      }
    }
    ways.set(leapMove(k), way);
  }
  if (tall) ways.set(leapMove(UPPER[0]), ways.get(leapMove({held: HOLD | SPRINT, side: 0}))!);
  // Out from a wall beside the way on from an edge, to nothing.
  const out: Reach['out'] = [];
  if (tall) {
    const tick = ticksOn({solid: () => false, columns: (x, z) => ({base: 0, spans: z > 0 ? [sheer] : x || z ? [] : [{lo: 0, hi: start.y}]})}), k: Keys = {held: SPRINT, side: 0, off: 'soon', wall: 2};
    let from: Walker | undefined;
    for (let i = 0, w: Walker = {...start, vy: 0, crouch: false}; i < LONGEST && w.y > start.y - DEEP - MANTLE_REACH; i++) {
      const go = leapOut(w, start, {x: 1, z: -LONGEST, y: 0}, k, WAYS[2]);
      if (!go) break;
      const next = tick(w, go.mx, go.mz, go.act);
      if (rideOf(next).leaps) out.push({far: -next.z, up: next.y - (from ??= w).y});
      w = next;
    }
  }
  return {high, tall: Math.max(high, tall), ways, out};
}
/** Whether somebody might get that far on, and that much up or down, by those keys: no more than a
 * first look, that never says no to what trying it out would find. */
function mayReach({high, tall, ways}: Reach, k: Keys, far: number, up: number, hands = MANTLE_REACH): boolean {
  const way = ways.get(leapMove(k));
  if (!way) return false;
  // The hands are on an edge from as far off as a body is wide, on the way to the next place the
  // ticks have. With a wall there they may run on up it.
  const most = up > 0 && k.held & SPRINT ? Math.max(0, (k.off ? tall : high) - Math.max(...way.map(w => w.up))) : 0;
  return way.some(w => w.far >= far - 1.5 && w.up + most >= up - hands);
}

type Cell<T> = (x: number, z: number) => T;
const once = <T>(read: Cell<T>): Cell<T> => {
  const had = new Map<number, T>();
  return (x, z) => {
    const at = x * 2 ** 26 + z;
    let v = had.get(at);
    if (v === undefined && !had.has(at)) had.set(at, v = read(x, z));
    return v as T;
  };
};
/** What tries are flown over: the ground, and what of it is a wall (walk.ts Wallrun). */
export type Course = Ground & {wall?: Cell<number>};
/** The same, each cell of it read only once however often a try comes by there. */
export const settled = ({columns, solid, slopes, wall}: Course): Course =>
  ({columns: once(columns), solid: once(solid), slopes: slopes && once(slopes), wall: wall && once(wall)});

/** What a search may try, and what came of it: one for everybody who looks in one turn of the server's,
 * so that a leap is tried out once in it however many look, and for the turns after it for a while (renew). */
export class Trials {
  flown = 0;
  private since = 0;
  private places = new Map<string, Hope[]>();
  private flights = new Map<string, Flight | undefined>();
  constructor(readonly most: number) {}
  /** As many tries again, at this time in seconds. What came of the last ones holds for `keep` seconds: whoever
   * takes a leap makes sure of it first anyhow, and one that has become possible since is found that much later. */
  renew(now: number, keep: number) {
    this.flown = 0;
    if (now - this.since < keep && now >= this.since && this.flights.size < KEPT) return this;
    this.since = now; this.places.clear(); this.flights.clear();
    return this;
  }
  /** Whether there are none left to try. */
  get out() { return this.flown >= this.most; }
  /** The leaps there might be from a place, none of them tried. */
  hopes(g: Ground, by: Leaper, n: Node): readonly Hope[] {
    const key = by.who + ' ' + n.x + ' ' + n.z + ' ' + n.y;
    let had = this.places.get(key);
    if (!had) this.places.set(key, had = candidates(g, by, n));
    return had;
  }
  /** Try one out, by somebody with so many wallrun ticks used already. undefined: it comes to
   * nothing, or there are no tries left (out). */
  take(g: Ground, by: Leaper, n: Node, {to, keys}: Hope, used = 0): Found | undefined {
    for (const k of keys) {
      const move = leapMove(k), key = [by.who, n.x, n.z, n.y, to.x, to.z, to.y, move, used].join(' ');
      if (!this.flights.has(key)) {
        if (this.out) return undefined;
        this.flown++;
        this.flights.set(key, fly(g, by, n, to, k, standing(n, used)));
      }
      const f = this.flights.get(key), cost = f && costOf(f, Math.abs(to.x - n.x) + Math.abs(to.z - n.z), by);
      if (cost !== undefined) return {...to, move, cost, used: f!.used};
    }
    return undefined;
  }
}
/** A leap there might be. least: no less than this is what it costs. */
export type Hope = {to: Node, keys: Keys[], least: number};
export type Found = Leg & {cost: number, used: number};
const hope = (n: Node, to: Node, up: number, keys: Keys[]): Hope =>
  ({to, keys, least: Math.max(Math.abs(to.x - n.x) + Math.abs(to.z - n.z), up / JUMP_SPEED / TICK_SECONDS * STEP) + EFFORT + Math.max(0, -up - SAFE) * FALL});

/** The places a leap from here might be for, nearest first: past where a way on foot ends, straight on. */
export function candidates(g: Ground, by: Leaper, n: Node): Hope[] {
  const out: Hope[] = [], here = g.columns(n.x, n.z), base = here?.base ?? 0;
  if (g.slopes && sheer(g.slopes, g.columns, n.x, n.z)) return out;
  // Heights as they are where this cell is: open ground is 0 in its own.
  const tops = (x: number, z: number) => {
    const col = g.columns(x, z);
    if (!col) return [{y: 0, at: here ? base : 0}];
    const up = here ? 0 : -col.base;
    return [col.base, ...col.spans.filter(s => !s.ramp).map(s => s.hi)].filter((t, i, all) => all.indexOf(t) === i && clear(col.spans, t, x, z)).map(t => ({y: t, at: t + up}));
  };
  // Where there is room for somebody's feet there, from the bottom up.
  const rooms = (x: number, z: number): Room[] => {
    const col = g.columns(x, z);
    if (!col) return [[here ? base : 0, Infinity]];
    const up = here ? 0 : -col.base, out: Room[] = [];
    let floor = col.base;
    for (const s of col.spans.filter(s => !s.ramp).sort((a, b) => a.lo - b.lo)) { if (s.lo - BODY >= floor) out.push([floor + up, s.lo - BODY + up]); floor = Math.max(floor, s.hi); }
    return [...out, [floor + up, Infinity]];
  };
  const wall = (x: number, z: number) => g.solid(x, z) || !!g.columns(x, z)?.spans.some(s => s.hi > n.y + 1 && s.lo < n.y + BODY + 1);
  for (const [dx, dz] of WAYS) {
    let before: number[] = [n.y], right = false, left = false, gap = false;
    // The room they can be in as far as here: whatever is over or under that, a wall or a ceiling keeps them from.
    let open = rooms(n.x, n.z).filter(([lo, hi]) => lo <= n.y + STEP_UP && hi >= n.y - STEP_UP);
    const over: number[] = []; // and how high they have to be over each cell on the way
    for (let k = 1; k <= FAR; k++) {
      const x = n.x + dx * k, z = n.z + dz * k;
      if (g.solid(x, z) || g.slopes && sheer(g.slopes, g.columns, x, z)) break;
      const at = tops(x, z), col = g.columns(x, z);
      // On foot from here: a leap from further on is as good.
      if (k === 1 && (!col && !here || at.some(t => Math.abs(t.at - n.y) <= STEP_UP) || col?.spans.some(s => s.ramp && s.hi > n.y - STEP_DOWN && s.lo < n.y + STEP_UP))) break;
      right ||= wall(x + dz, z - dx); left ||= wall(x - dz, z + dx);
      const from = open, meets = ([lo, hi]: Room) => from.some(o => o[0] <= hi + STEP_UP && lo <= o[1] + STEP_UP);
      open = rooms(x, z).filter(meets);
      if (!open.length) break;
      for (const t of at) {
        const up = t.at - n.y;
        // The edge of each surface alone: the rest of it is walked.
        if (before.some(b => Math.abs(b - t.at) <= STEP_UP) && k > 1) continue;
        if (up > by.reach.tall + MANTLE_REACH || up < -DEEP || !open.some(([lo, hi]) => t.at >= lo - STEP_UP && t.at <= hi + STEP_UP)) continue;
        const keys = (k > 1 ? gap || up > 1 ? [...up > STEP_UP ? CAUGHT : OVER, ...ALONG, ...UPPER, ...FURTHER] : [] : up > 1 ? [...UP, ...UPPER] : [])
          .filter(how => (!how.side || (how.side > 0 ? right : left)) && mayReach(by.reach, how, k, up) && over.every((lo, i) => mayReach(by.reach, how, i + 1, lo - n.y, STEP_UP)));
        if (keys.length) out.push(hope(n, {x, z, y: t.y}, up, keys));
      }
      over.push(Math.min(...open.map(([lo]) => lo)));
      gap ||= at.every(t => t.at < n.y - STEP_UP);
      before = at.map(t => t.at);
      // Nobody gets over what is higher than they do.
      if (col?.spans.some(s => s.lo < n.y + 0.5 && s.hi > n.y + by.reach.tall + MANTLE_REACH)) break;
    }
  }
  if (by.reach.out.length) out.push(...outward(g, by, n, tops, wall));
  return out;
}

/** The places a leap from here might be for that slides down a wall first and leaps out from it: over
 * the gap to a wall ahead and back, or beside one that goes on past the edge and away from it.
 * Lower than here, all of them: whatever else is to be had straight. */
function outward(g: Ground, by: Leaper, n: Node, tops: (x: number, z: number) => {y: number, at: number}[], wall: (x: number, z: number) => boolean): Hope[] {
  const out: Hope[] = [], most = Math.max(...by.reach.out.map(o => o.far));
  // Room for somebody from here up.
  const open = (x: number, z: number) => !g.solid(x, z) && !wall(x, z) && tops(x, z).every(t => t.at < n.y - STEP_UP);
  const off = (x: number, z: number, d: number) => {
    const [wx, wz] = WAYS[d];
    let before: number[] = [];
    for (let j = 0; j <= most + 1; j++) {
      const cx = x - wx * j, cz = z - wz * j;
      if (g.solid(cx, cz)) break;
      const at = tops(cx, cz);
      for (const t of at) {
        const down = n.y - t.at;
        if (down < 1 || down > DEEP || before.some(b => Math.abs(b - t.at) <= STEP_UP)) continue;
        if (j && by.reach.out.some(o => o.far >= j - 1.5 && by.reach.high + o.up >= -down - MANTLE_REACH)) out.push(hope(n, {x: cx, z: cz, y: t.y}, -down, (['soon', 'low'] as const).map(off => ({held: SPRINT, side: 0, off, wall: d}))));
      }
      before = at.map(t => t.at);
    }
  };
  for (let d = 0; d < 4; d++) {
    const [dx, dz] = WAYS[d];
    for (let k = 1; k <= ACROSS; k++) {
      const x = n.x + dx * k, z = n.z + dz * k;
      if (g.solid(x, z) || wall(x, z)) { if (k > 1) off(x - dx, z - dz, d); break; }
      if (!open(x, z)) break;
      for (let s = 0; s < 4; s++) if (!(WAYS[s][0] * dx + WAYS[s][1] * dz) && (g.solid(x + WAYS[s][0], z + WAYS[s][1]) || wall(x + WAYS[s][0], z + WAYS[s][1]))) off(x, z, s);
    }
  }
  return out;
}
