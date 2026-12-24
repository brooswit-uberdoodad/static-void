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
import {AWAY, BODY, CLIMB_SPEED, GRAVITY, HAND_ROOM, HANG_REACH, HOLD, INPUT_SCALE, JUMP, JUMP_SPEED, MANTLE_REACH, RADIUS, RUN, SLIDE, SPRINT, SPRINT_START, STEP, STEP_DOWN, STEP_UP, TICK_SECONDS, cellOf, climbing, clinging, hanging, pullUp, rideOf, sheer, topOf, upon, type Span, type Walker} from './walk';
import {landing} from './bodies';
import {byHand, effortOf, explore, falls, handsFrom, hung, isHand, there, type Hand} from './handholds';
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
  /** Jump held brings them down slower (walk.ts Feathering): worth trying where they would land hard. */
  feathers?: boolean;
  /** Whether it goes by its hands too: along ledges and under beams, and from one to the next (handholds.ts). */
  hands?: boolean;
}
/** How a leap is taken: the keys held in the air, and the wall it keeps to: on
 * the right of the way it goes (1), on the left (-1), or none (0). off: how it leaps off a
 * wall on the way (walk.ts Walljump), by a press of jump: 'up', wherever a run up or along
 * one is at its highest; 'soon' and 'low', out from a slide down the wall toward WAYS[wall], as
 * soon as it slides or once it has come down far enough for where it is going; 'hands', out from what
 * its hands hold on the wall toward WAYS[wall]: an edge, as soon as they have it, or rungs, once they are
 * `rise` cubes up them.
 * hand: a move by the hands (handholds.ts), toward `way`, as walk.ts numbers those. */
export type Keys = {held: number, side: number, hand?: Hand, way?: number, off?: 'up' | 'soon' | 'low' | 'hands', wall?: number, rise?: number};
export type LeapMove = `leap ${string}`;
/** high: how high its feet get by themselves, at a wall. tall: and leaping up off it, if that is higher.
 * ways: where they are from the middle of the cell a leap starts from, tick by tick over open air, by
 * its keys. out: the same from where it leaps out from a wall it slid down; hands: from one it held on to. Empty for whoever can't. */
export type Reach = {high: number, tall: number, ways: Map<LeapMove, {far: number, up: number}[]>, out: {far: number, up: number}[], hands: {far: number, up: number}[]};
/** What a leap comes to when it is tried out. speed: how fast it comes down, where it does (bodies.ts landing).
 * skill: the ticks of wallrunning and of feathering it takes. used: those still counted as
 * used once they stand there (spent): none, wherever standing gives a character all of it back (walk.ts). */
export type Flight = {ticks: number, skill: number, speed: number, deep: number, used: number};

/** What of its skills' time a character has used, wallrunning and feathering, as one whole number. */
export const spent = (w: Walker) => (w.wallran ?? 0) + APART * (w.feathered ?? 0);
const APART = 2 ** 16;
/** Whether whoever has used `a` has as much left of each as with `b` used. */
export const spares = (a: number, b: number) => a === b || a % APART <= b % APART && Math.floor(a / APART) <= Math.floor(b / APART);

export const FAR = 12;           // cells a leap may go
export const LONGEST = 160;             // ticks one is tried for
const RUN_UP = 0.5 - RADIUS - 1 / 128; // how far past the middle of a cell it jumps: as far as anybody walks at an edge (walk.ts STEP_OFF)
const LEAN = 400;                // how hard it keeps to a wall, for INPUT_SCALE along it
export const SPOT = 1 / 256;     // how near the middle of its cell a leap starts from
const TOP = 1;                   // cells a second up that a run on a wall is about over at
const UNDER = JUMP_SPEED * JUMP_SPEED / 2 / GRAVITY; // how high a jump alone takes them
const MISS = 2.5;                // cells under both ends that a leap is given up as missed
// What a leap costs, in cells walked (a quarter of a second each):
const EFFORT = 4;                // hands empty, stopping for it and getting up again
const SKILL = 1;                 // a second of a skill
const SAFE = 3, FALL = 0.5;      // a cube there is to fall, over the first few
const ACROSS = 5;                // cells to a wall that one slides down
const DEEP = 8;                  // cubes down that one may go, and twice that for whoever comes down at half the weight
const KEPT = 20000;              // leaps remembered at once
const WHOLE = 80, LEAST = 0.05;  // ticks of a move by the hands that count as one try, and the least of one that any does

export const leapMove = (k: Keys): LeapMove => k.hand ? `leap ${k.hand} ${k.way} ${k.held}` : `leap ${k.held} ${k.side}${k.off ? ' ' + k.off : ''}${k.wall === undefined ? '' : ' ' + k.wall}${k.rise === undefined ? '' : ' ' + k.rise}`;
/** The keys of a leap; undefined for any other move. */
export function keysOf(move: string): Keys | undefined {
  if (!move.startsWith('leap ')) return undefined;
  const [, held, side, off, wall, rise] = move.split(' ');
  if (isHand(held)) return {held: +off, side: 0, hand: held, way: +side};
  return {held: +held, side: +side, ...off && {off: off as Keys['off']}, ...wall && {wall: +wall}, ...rise && {rise: +rise}};
}

/** This tick's input for a leap from one place to another, going by nothing but where
 * the walker is now. undefined: it is neither at the start, in the air nor at the end. */
export function leap(w: Walker, from: Node, to: Node, keys: Keys, columns?:Ground["columns"]): Omit<Steer, 'at'> | undefined {
  if (keys.hand) return byHand(w, from, to, keys, columns);
  if (keys.rise !== undefined) return letGo(w, from, to, keys, WAYS[keys.wall!]);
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
    // Hands on something: pull up, by a press of jump.
    if (clinging(w.grip ?? 0) || upon(w.kick)) return pullUp(w) ?? {mx: dx * INPUT_SCALE, mz: dz * INPUT_SCALE, act: HOLD};
    const off = keys.off && tops(w, to) ? JUMP : 0;
    const run = keys.held & SPRINT ? STEP * Math.max(SPRINT_START, (w.pace ?? 0) / 1_000_000) : STEP;
    return {...keys.side && left > 0.5 ? ahead : straight(run), act: keys.held | off};
  }
  if (Math.abs(w.y - to.y) <= 0.6 && Math.abs(left) < 0.9) return straight(STEP);
  if (Math.abs(w.y - from.y) > 0.6 || gone < -0.1 || gone > 0.5) return undefined;
  if (w.pace && gone <= SPOT) return {mx: 0, mz: 0, act: 0}; // what is left of the last run would take it another way
  const now = far === 1 || gone >= RUN_UP;
  return {...ahead, act: now ? JUMP | keys.held : keys.held & SPRINT};
}

// Whether a run on a wall is at its highest with more to go than the hands do: the time to leap up off it.
const tops = (w: Walker, to: Node) => rideOf(w).state === RUN && w.vy <= TOP && (to.y - w.y > MANTLE_REACH || !rideOf(w).leaps);
/** leap(), for one that slides down the wall (dx, dz) from here, or catches an edge on it, and leaps out from there: into the
 * column of cells it is for, against the wall, and off it. */
function leapOut(w: Walker, from: Node, to: Node, keys: Keys, [dx, dz]: number[]): Omit<Steer, 'at'> | undefined {
  const x = to.x - w.x, z = to.z - w.z, near = Math.max(Math.abs(x), Math.abs(z)), {state, leaps} = rideOf(w);
  const toward = (x: number, z: number, act: number) => { const scale = INPUT_SCALE / Math.max(Math.sqrt(x * x + z * z), STEP); return {mx: Math.round(x * scale), mz: Math.round(z * scale), act} };
  // Across the wall's own way: what is left to the cells it is to come down in.
  const cross = dx ? z : x, along = dx ? [0, Math.sign(to.z - from.z)] : [Math.sign(to.x - from.x), 0], [ax, az] = along[0] || along[1] ? along : [dx, dz];
  const grip = w.grip ?? 0;
  // Its hands on the wall it is to leap out from, or on whatever it came to after that: up onto that.
  const up = pullUp(w);
  if (up && up.mx * dx + up.mz * dz <= 0) return up;
  if (clinging(grip) || up) return leaps ? toward(-dx, -dz, HOLD) : keys.off === 'hands' && hanging(grip) ? toward(x, z, JUMP | AWAY) : undefined;
  if (w.vy !== 0) {
    if (leaps) return toward(x, z, HOLD);
    // How far down it comes on the way there from the wall.
    const far = Math.max(0, Math.abs(dx ? x : z) - RADIUS - 0.5), time = far / 6, down = 4 * time + GRAVITY / 2 * time * time;
    if (state === SLIDE && keys.off !== 'hands' && (keys.off === 'soon' || w.y - to.y <= down + 0.5)) return toward(dx, dz, JUMP);
    return Math.abs(cross) > 0.5 ? toward(dx ? dx / 8 : x, dz ? dz / 8 : z, keys.held) : toward(dx || x, dz || z, keys.held);
  }
  if (Math.abs(w.y - to.y) <= 0.6 && near < 0.9) return toward(x, z, 0);
  const gone = (w.x - from.x) * ax + (w.z - from.z) * az;
  if (Math.abs(w.y - from.y) > 0.6 || gone < -0.1 || gone > 0.5) return undefined;
  if (w.pace && gone <= SPOT) return {mx: 0, mz: 0, act: 0};
  return toward(ax, az, gone >= RUN_UP ? JUMP | keys.held : keys.held & SPRINT);
}

/** leap(), for one off the rungs on the wall (dx, dz) from here: as high up them as it is to be, and out from there. */
function letGo(w: Walker, from: Node, to: Node, keys: Keys, [dx, dz]: number[]): Omit<Steer, 'at'> | undefined {
  const x = to.x - w.x, z = to.z - w.z, grip = w.grip ?? 0, into = {mx: dx * INPUT_SCALE, mz: dz * INPUT_SCALE}, {leaps} = rideOf(w);
  const toward = (act: number) => { const scale = INPUT_SCALE / Math.max(Math.sqrt(x * x + z * z), STEP); return {mx: Math.round(x * scale), mz: Math.round(z * scale), act}; };
  if (clinging(grip)) {
    if (leaps || !climbing(grip)) return undefined;
    return w.y - from.y >= keys.rise! ? toward(JUMP | AWAY) : {...into, act: HOLD};
  }
  if (leaps && w.vy !== 0) return toward(HOLD);
  if (w.vy !== 0) return {...into, act: keys.held};
  if (Math.abs(w.y - to.y) <= 0.6 && Math.max(Math.abs(x), Math.abs(z)) < 0.9) return toward(0);
  if (leaps || Math.abs(w.y - from.y) > 0.6 || Math.abs(w.x - from.x) + Math.abs(w.z - from.z) > 0.5) return undefined;
  if (w.pace && Math.abs(w.x - from.x) + Math.abs(w.z - from.z) <= SPOT) return {mx: 0, mz: 0, act: 0};
  return {...into, act: HOLD};
}

const standing = ({x, z, y}: Node, used: number): Walker => ({x, z, y, vy: 0, crouch: false, ...used % APART && {wallran: used % APART}, ...used >= APART && {feathered: Math.floor(used / APART)}});
/** Try a leap out. undefined: it doesn't end standing on the place it was for. each: is told every place on the way. */
export function fly(g: Ground, by: Leaper, from: Node, to: Node, keys: Keys, start: Walker = standing(from, 0), each?: (w: Walker) => void): Flight | undefined {
  let w = {...start}, speed = 0, deep = 0, skill = (start.wallran ?? 0) + (start.feathered ?? 0);
  // Heights as the column it starts from counts them (walk.ts reframe).
  const home = g.columns(from.x, from.z)?.base, frame = (x: number, z: number) => {
    const base = g.columns(cellOf(x), cellOf(z))?.base;
    if (g.columns.ground) {
      const groundHere=home===undefined ? g.columns.ground(from.x,from.z) ?? 0 : 0;
      const groundThere=base===undefined ? g.columns.ground(x,z) ?? 0 : 0;
      return groundThere-groundHere;
    }
    return home !== undefined && base === undefined ? home : home === undefined && base !== undefined ? -base : 0;
  };
  const shift = frame(to.x, to.z), under = Math.min(from.y, to.y + shift) - MISS;
  for (let ticks = 0; ticks < LONGEST; ticks++) {
    if (there(w, to, g.columns))
      return {ticks, skill: skill - (start.wallran ?? 0) - (start.feathered ?? 0), speed, deep, used: spent(by.tick(w, 0, 0, 0))};
    const go = leap(w, from, to, keys, g.columns);
    if (!go) return undefined;
    const next = by.tick(w, go.mx, go.mz, go.act);
    if (next.x === w.x && next.z === w.z && next.y === w.y && next.vy === w.vy && (next.grip ?? 0) === (w.grip ?? 0) && next.pace === w.pace && next.speed === w.speed && next.crouch === w.crouch) return undefined;
    const off = frame(next.x, next.z), at = next.y + off;
    if (at < under) return undefined;
    // Too low for the hands already, and nothing takes them up again.
    if (next.vy < 0 && next.y < w.y && !keys.hand && at < to.y + shift - MANTLE_REACH - STEP_UP && !clinging(next.grip ?? 0) && !(keys.off === 'up' && keys.side) && keys.off !== 'hands') return undefined;
    speed = Math.max(speed, landing(w, next));
    skill = Math.max(skill, (next.wallran ?? 0) + (next.feathered ?? 0));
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
export function costOf(f: Flight, far: number, by: Leaper, hand?: Hand): number | undefined {
  const lands = by.lands?.(f.speed) ?? 0;
  if (lands === Infinity) return undefined;
  if (hand) return Math.max(far, effortOf(hand, f.ticks)) + f.skill * TICK_SECONDS * SKILL + (falls(hand) ? Math.max(0, f.deep - SAFE) * FALL : 0) + lands;
  return Math.max(far, f.ticks * STEP) + EFFORT + f.skill * TICK_SECONDS * SKILL + Math.max(0, f.deep - SAFE) * FALL + lands;
}

type Room = [number, number];
type Tops = (x: number, z: number) => {y: number, at: number}[];
const clear = (spans: readonly Span[], top: number, x: number, z: number) => spans.every(s => s.lo >= top + BODY || topOf(s, x, z) <= top);
const WAYS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
// The keys to try, those that use least of a skill first. Jump alone reaches the
// next cell up by itself (nav.ts jump), so a wall is tried with the hands.
const DOWN: Keys[] = [{held: HOLD, side: 0}];
const UP: Keys[] = [{held: HOLD, side: 0}, {held: HOLD | SPRINT, side: 0}];
const OVER: Keys[] = [{held: 0, side: 0}, {held: SPRINT, side: 0}, {held: HOLD, side: 0}, {held: HOLD | SPRINT, side: 0}];
// Higher than here the hands first: they are up there sooner.
const CAUGHT = [...OVER].sort((a, b) => (b.held & HOLD) - (a.held & HOLD));
// With leaps up off a wall on the way: after a jump and a run up it, or along it.
const UPPER: Keys[] = [{held: HOLD | SPRINT, side: 0, off: 'up'}], FURTHER: Keys[] = [1, -1].map(side => ({held: HOLD | SPRINT, side, off: 'up'}));
const ALONG: Keys[] = [1, -1].flatMap(side => [{held: SPRINT, side}, {held: HOLD | SPRINT, side}]);

/** The places a leap from here might be for that is made off rungs, straight out from them. */
function offRungs(g: Ground, by: Leaper, n: Node, tops: Tops): Hope[] {
  const out: Hope[] = [], {hands} = by.reach, most = Math.max(...hands.map(h => h.far));
  const here = g.columns(n.x, n.z);
  if (!here) return out;
  WAYS.forEach(([dx, dz], wall) => {
    const col = g.columns(n.x + dx, n.z + dz), face = dx > 0 ? 2 : dx < 0 ? 1 : dz > 0 ? 8 : 4;
    if (!col) return;
    let rungs = n.y;
    for (const s of [...col.spans].sort((a, b) => a.lo - b.lo)) if (s.climb && s.climb & face && s.lo <= Math.max(rungs, n.y + 1) + 0.01 && s.hi > rungs) rungs = s.hi;
    if (rungs <= n.y + 1) return;
    let gap = false, before: number[] = [n.y];
    for (let j = 1; j <= most + 1; j++) {
      const x = n.x - dx * j, z = n.z - dz * j;
      if (g.solid(x, z)) break;
      const at = tops(x, z);
      for (const t of at) {
        const up = t.at - n.y;
        if (before.some(b => Math.abs(b - t.at) <= STEP_UP) || up < -DEEP || !gap && up <= STEP_UP + 1) continue;
        // From no lower than still brings them over its edge.
        const need = Math.max(0, up - Math.max(...hands.filter(h => h.far >= j - 0.5).map(h => h.up)));
        const keys = [0.25, 1].map(more => Math.ceil((need + more) * 4) / 4).filter(rise => rise < rungs - 1 - n.y).map(rise => ({held: HOLD, side: 0, off: 'hands' as const, wall, rise}));
        if (keys.length) out.push(hope(n, {x, z, y: t.y}, Math.max(up, need), keys));
      }
      gap ||= at.every(t => t.at < n.y - STEP_UP);
      before = at.map(t => t.at);
    }
  });
  return out;
}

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
    w = climb(w, INPUT_SCALE, 0, HOLD | SPRINT | (off || !i ? JUMP : 0));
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
      for (let i = 0; i < LONGEST && w.y > start.y - 2 * DEEP - MANTLE_REACH; i++) {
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
  // And off rungs, from well up them.
  const hands: Reach['hands'] = [];
  {
    const tick = ticksOn({solid: () => false, columns: x => ({base: 0, spans: x > 0 ? [{...sheer, climb: 15}] : []})}), up = 2 * DEEP;
    let w: Walker = {...start, y: 0, vy: 0, crouch: false}, from = w;
    for (let i = 0; i < up / CLIMB_SPEED / TICK_SECONDS + LONGEST; i++) {
      const go = letGo(w, {...start, y: 0}, {x: -LONGEST, z: 0, y: 0}, {held: HOLD, side: 0, off: 'hands', wall: 0, rise: up}, WAYS[0]);
      if (!go) break;
      const next = tick(w, go.mx, go.mz, go.act);
      if (rideOf(next).leaps) hands.push({far: from.x - next.x, up: next.y - from.y}); else from = next;
      if (next.y <= 0 && i > 2) break;
      w = next;
    }
  }
  return {high, tall: Math.max(high, tall), ways, out, hands};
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
  ({columns: Object.assign(once(columns), {ground: columns.ground}), solid: once(solid), slopes: slopes && once(slopes), wall: wall && once(wall)});

/** What a search may try, and what came of it: one for everybody who looks in one turn of the server's,
 * so that a leap is tried out once in it however many look, and for the turns after it for a while (renew). */
export class Trials {
  flown = 0;
  private since = 0;
  private places = new Map<string, Hope[]>();
  private flights = new Map<string, Flight | undefined>();
  private ends = new Map<string, Found | undefined>();
  constructor(readonly most: number) {}
  /** As many tries again, at this time in seconds. What came of the last ones holds for `keep` seconds: whoever
   * takes a leap makes sure of it first anyhow, and one that has become possible since is found that much later. */
  renew(now: number, keep: number) {
    this.flown = 0;
    if (now - this.since < keep && now >= this.since && this.flights.size + this.ends.size < KEPT) return this;
    this.since = now; this.places.clear(); this.flights.clear(); this.ends.clear();
    return this;
  }
  /** Whether there are none left to try. */
  get out() { return this.flown >= this.most; }
  /** The leaps there might be from a place, none of them tried. */
  hopes(g: Ground, by: Leaper, n: Node): readonly Hope[] {
    const key = by.who + ' ' + n.x + ' ' + n.z + ' ' + n.y + ' ' + (n.hold ?? '');
    let had = this.places.get(key);
    if (!had) this.places.set(key, had = candidates(g, by, n));
    return had;
  }
  /** Try one out, by somebody with so much of their skills' time used already (spent). undefined: it comes to
   * nothing, or there are no tries left (out). */
  take(g: Ground, by: Leaper, n: Node, hope: Hope, used = 0): Found | undefined {
    const {to, keys} = hope;
    if (keys[0].hand) return this.byHand(g, by, n, hope, used);
    let best: Found | undefined;
    for (const k of keys) {
      // It would do, but for how hard it comes down: only what is slower may be better.
      if (best && !(k.held & HOLD)) continue;
      const move = leapMove(k), key = [by.who, n.x, n.z, n.y, to.x, to.z, to.y, move, used].join(' ');
      if (!this.flights.has(key)) {
        if (this.out) return best;
        this.flown++;
        // From as far back in the middle of the cell as whoever takes it may set off from.
        this.flights.set(key, fly(g, by, n, to, k, standing({...n, x: n.x - Math.sign(to.x - n.x) * SPOT, z: n.z - Math.sign(to.z - n.z) * SPOT}, used)));
      }
      const f = this.flights.get(key), cost = f && costOf(f, Math.abs(to.x - n.x) + Math.abs(to.z - n.z), by);
      if (cost === undefined || best && best.cost <= cost) continue;
      best = {...to, move, cost, used: f!.used};
      if (!by.feathers || k.held & HOLD || !by.lands?.(f!.speed)) return best;
    }
    return best;
  }
  /** The same for a move by the hands: wherever it ends, by the keys that get them furthest for what they cost. */
  private byHand(g: Ground, by: Leaper, n: Node, {to, keys, guess}: Hope, used: number): Found | undefined {
    for (const k of keys) {
      const move = leapMove(k), key = [by.who, n.x, n.z, n.y, n.hold, to.x, to.z, to.y, move, used].join(' ');
      if (!this.ends.has(key)) {
        if (this.out) return undefined;
        const start = n.hold ? hung(g, n) : standing(n, used), seen = start && explore(g, by, n, start, k, guess ? undefined : to, LONGEST);
        // Once more from the start, as whoever takes it goes.
        const f = seen?.to && fly(g, by, n, seen.to, k, start), cost = f && costOf(f, 0, by, k.hand);
        this.flown += Math.max(LEAST, ((seen?.ticks ?? 0) + (f?.ticks ?? 0)) / WHOLE);
        this.ends.set(key, cost === undefined ? undefined : {...seen!.to!, move, cost, used: f!.used});
      }
      const end = this.ends.get(key);
      if (end) return end;
    }
    return undefined;
  }
}
/** A leap there might be. least: no less than this is what it costs. guess: it may end somewhere else than at `to`. */
export type Hope = {to: Node, keys: Keys[], least: number, guess?: boolean};
export type Found = Leg & {cost: number, used: number};
const hope = (n: Node, to: Node, up: number, keys: Keys[]): Hope =>
  ({to, keys, least: Math.max(Math.abs(to.x - n.x) + Math.abs(to.z - n.z), up / JUMP_SPEED / TICK_SECONDS * STEP) + EFFORT + Math.max(0, -up - SAFE) * FALL});

/** The places a leap from here might be for, nearest first: past where a way on foot ends, straight on. */
export function candidates(g: Ground, by: Leaper, n: Node): Hope[] {
  if (n.hold) return handsFrom(g, by, n, () => [], () => true);
  const out: Hope[] = [], here = g.columns(n.x, n.z), base = here?.base ?? 0, deep = by.feathers ? 2 * DEEP : DEEP;
  if (g.slopes && sheer(g.slopes, g.columns, n.x, n.z)) return out;
  // Heights as they are where this cell is: open ground is 0 in its own.
  const tops = (x: number, z: number) => {
    const col = g.columns(x, z);
    if (!col) return [{y: 0, at: g.columns.ground ? (g.columns.ground(x,z) ?? 0) - (here ? 0 : g.columns.ground(n.x,n.z) ?? 0) : here ? base : 0}];
    const up = here ? 0 : -(g.columns.ground?.(n.x,n.z) ?? col.base);
    return [col.base, ...col.spans.filter(s => !s.ramp && s.beam === undefined).map(s => s.hi)].filter((t, i, all) => all.indexOf(t) === i && clear(col.spans, t, x, z)).map(t => ({y: t, at: t + up}));
  };
  // Where there is room for somebody's feet there, from the bottom up.
  const rooms = (x: number, z: number): Room[] => {
    const col = g.columns(x, z);
    if (!col) return [[g.columns.ground ? (g.columns.ground(x,z) ?? 0) - (here ? 0 : g.columns.ground(n.x,n.z) ?? 0) : here ? base : 0, Infinity]];
    const up = here ? 0 : -(g.columns.ground?.(n.x,n.z) ?? col.base), out: Room[] = [];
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
        if (up > by.reach.tall + MANTLE_REACH || up < -deep || !open.some(([lo, hi]) => t.at >= lo - STEP_UP && t.at <= hi + STEP_UP)) continue;
        const keys = (k === 1 && by.feathers && up < -SAFE ? DOWN : k > 1 ? gap || up > 1 ? [...up > STEP_UP ? CAUGHT : OVER, ...ALONG, ...UPPER, ...FURTHER] : [] : up > 1 ? [...UP, ...UPPER] : [])
          .filter(how => (up >= -DEEP || how.held & HOLD) && (!how.side || (how.side > 0 ? right : left)) && mayReach(by.reach, how, k, up) && over.every((lo, i) => mayReach(by.reach, how, i + 1, lo - n.y, STEP_UP)));
        if (keys.length) out.push(hope(n, {x, z, y: t.y}, up, keys));
      }
      over.push(Math.min(...open.map(([lo]) => lo)));
      gap ||= at.every(t => t.at < n.y - STEP_UP);
      before = at.map(t => t.at);
      // Nobody gets over what is higher than they do.
      if (col?.spans.some(s => s.lo < n.y + 0.5 && s.hi > n.y + by.reach.tall + MANTLE_REACH)) break;
    }
  }
  if (by.reach.out.length || by.reach.hands.length) out.push(...outward(g, by, n, tops, wall));
  if (by.reach.hands.length) out.push(...offRungs(g, by, n, tops));
  if (by.hands) out.push(...handsFrom(g, by, n, tops, (keys, far, up) => far ? mayReach(by.reach, keys, far, up, STEP_UP) : up <= (keys.held ? by.reach.high : UNDER) + STEP_UP));
  return out;
}

/** The places a leap from here might be for that slides down a wall first, or catches an edge on one, and leaps out from it: over
 * the gap to a wall ahead and back, or beside one that goes on past the edge and away from it.
 * Lower than here, all of them: whatever else is to be had straight. */
function outward(g: Ground, by: Leaper, n: Node, tops: Tops, wall: (x: number, z: number) => boolean): Hope[] {
  const here = g.columns(n.x, n.z);
  const out: Hope[] = [], {reach} = by, most = Math.max(...reach.out.map(o => o.far), ...reach.hands.map(o => o.far));
  // Room for somebody from here up.
  const open = (x: number, z: number) => !g.solid(x, z) && !wall(x, z) && tops(x, z).every(t => t.at < n.y - STEP_UP);
  // Whether there is a wall to slide down, and how high the feet are by the highest edge on it to catch.
  const slides = (x: number, z: number) => reach.out.length > 0 && (g.solid(x, z) || wall(x, z));
  const edge = (x: number, z: number) => {
    const col = g.columns(x, z), up = here ? 0 : -(col?.base ?? 0);
    let high = -Infinity;
    for (const {hi} of col?.spans ?? []) { const feet = hi + up - HANG_REACH; if (feet <= n.y + reach.high && feet > n.y - DEEP && col!.spans.every(s => s.lo >= hi + HAND_ROOM || s.hi <= hi)) high = Math.max(high, feet - n.y); }
    return high;
  };
  const off = (x: number, z: number, d: number) => {
    const [wx, wz] = WAYS[d], slide = slides(x + wx, z + wz), hang = edge(x + wx, z + wz);
    if (!slide && hang === -Infinity) return;
    let before: number[] = [];
    for (let j = 0; j <= most + 1; j++) {
      const cx = x - wx * j, cz = z - wz * j;
      if (g.solid(cx, cz)) break;
      const at = tops(cx, cz);
      for (const t of at) {
        const down = n.y - t.at;
        if (!j || down < 1 || down > DEEP || before.some(b => Math.abs(b - t.at) <= STEP_UP)) continue;
        const keys: Keys[] = [];
        if (hang > -down && reach.hands.some(o => o.far >= j - 1.5 && hang + o.up >= -down - MANTLE_REACH)) keys.push({held: 0, side: 0, off: 'hands', wall: d}, {held: SPRINT, side: 0, off: 'hands', wall: d});
        if (slide && reach.out.some(o => o.far >= j - 1.5 && reach.high + o.up >= -down - MANTLE_REACH)) keys.push(...(['soon', 'low'] as const).map(off => ({held: SPRINT, side: 0, off, wall: d})));
        if (keys.length) out.push(hope(n, {x: cx, z: cz, y: t.y}, -down, keys));
      }
      before = at.map(t => t.at);
    }
  };
  for (let d = 0; d < 4; d++) {
    const [dx, dz] = WAYS[d];
    for (let k = 1; k <= ACROSS; k++) {
      const x = n.x + dx * k, z = n.z + dz * k;
      if (!open(x, z)) { if (k > 1) off(x - dx, z - dz, d); break; }
      for (let s = 0; s < 4; s++) if (!(WAYS[s][0] * dx + WAYS[s][1] * dz)) off(x, z, s);
    }
  }
  return out;
}
