// Characters are solid to each other. walk.ts moves one body past the ground
// and the walls; this keeps it off the bodies of everybody else, whoever they
// are: a player, an NPC or the room's creature.
//
// A body is an upright cylinder, RADIUS (walk.ts) round and as tall as it is
// now: BODY on its feet, CROUCH crouched, or a rider's own height. Two of them
// are in each other's way only where their heights overlap too, so people on
// two floors, or one jumping over another who crouches, are not.
//
// among() takes one tick of walking. It never brings two bodies nearer than
// CLEAR: a walker stops at contact and slides round, and one that comes down on
// somebody's head is held up there and slips off it. Bodies already nearer than
// that (rooms saved before this, somebody raised where another stands) may
// only move apart, so nobody is held fast by an old overlap and none gets
// deeper. Nobody is ever pushed by another's step.
//
// The server and the Unity client (StaticVoidBodies.cs) run the same steps, as
// they do walk.ts: the same operations in the same order, IEEE doubles, whole
// numbers for input and positions as walk.ts rounds them. The order the others
// are given in doesn't matter.
//
// Pure: no tables. The dead are nobody's obstacle, so callers leave them out.
import {BODY, DUCK, HOLD, INPUT_SCALE, LOW, RADIUS, SKID, SPENT, SPRINT, SPRINT_MAX, STAY, STEP, TICK_SECONDS, CROUCH_STEP, cellOf, clinging, hanging, heightOf, leaping, quantize, reseat, stand, unridden, upright,
  type Columns, type Walker} from './walk';

/** How near two bodies may stand, centre to centre. */
export const CLEAR = 2 * RADIUS;
// Steps aim to stop this much short of contact, more than rounding moves them.
const GAP = 1 / 512;
// Heights that only touch don't overlap: feet on a head, or on a floor.
const TOUCH = 1 / 1024;
const FALLING = -1 / 4096;
/** How fast somebody must come down on a head to land on it, in cells per
 * second: after falling a seventh of a cube or so. Slower than that they rest
 * on it, slip off it or go down with it, and that is no landing. */
export const LANDS = 1.5;
/** Cells around a walker's own in which somebody can be in the way of a tick. */
export const NEAR = 1;

/** Somebody else's body, as walk.ts has its place: y is its feet, base the
 * ground of the tower column it is in, undefined on open terrain. */
export type Other = {key:string, x:number, z:number, y:number, height:number, base?:number};

/** A body as others meet it. One that stands on its cell and never walks has
 * no Walker: it is on the lowest floor there. tall: a rider's height. */
export function other(columns:Columns, key:string, at:{x:number, z:number}, body?:Walker, tall?:number):Other {
  const {x, z} = body ?? at, col = columns(cellOf(x), cellOf(z));
  const height = Math.max(tall ?? 0, body ? heightOf(body) : BODY);
  // Whoever was just put somewhere has no height of its own there until it walks.
  const y = !col ? body?.y ?? 0 : body && (body.vy !== 0 || clinging(body.grip ?? 0)) ? body.y
    : body ? stand(columns, x, z, body.y, heightOf(body)) : reseat(columns, x, z, col.base);
  return {key, x, z, y, height, base:col?.base};
}

// Its feet, in the heights of a place whose column's ground is base.
const feetIn = (o:Other, base:number | undefined) =>
  o.base !== undefined && base === undefined ? o.y - o.base : o.base === undefined && base !== undefined ? o.y + base : o.y;
const baseAt = (columns:Columns, x:number, z:number) => columns(cellOf(x), cellOf(z))?.base;
// Whether a body with feet at y, h tall, is beside it: their heights overlap.
function beside(o:Other, base:number | undefined, y:number, h:number) {
  const f = feetIn(o, base);
  return f < y + h - TOUCH && y < f + o.height - TOUCH;
}

// Whether feet at w, in heights whose column's ground is base, are on o's head.
const on = (o:Other, w:{x:number, z:number, y:number}, base:number | undefined) =>
  (w.x - o.x) * (w.x - o.x) + (w.z - o.z) * (w.z - o.z) < CLEAR * CLEAR && Math.abs(w.y - feetIn(o, base) - o.height) <= TOUCH;

/** Whether a body could stand at a place: clear of everyone given. */
export function open(columns:Columns, at:{x:number, z:number, y:number}, others:readonly Other[], height = BODY):boolean {
  const base = baseAt(columns, at.x, at.z);
  return others.every(o => {
    const dx = at.x - o.x, dz = at.z - o.z;
    return dx * dx + dz * dz >= CLEAR * CLEAR || !beside(o, base, at.y, height);
  });
}

// Input that would run into o, turned to what goes up to it and then round it.
function round(o:Other, w:Walker, dx:number, dz:number):[number, number] {
  const rx = w.x - o.x, rz = w.z - o.z, far = CLEAR + GAP;
  const c = rx * rx + rz * rz - far * far;
  if (c <= 0) {
    // Touching: only what doesn't go toward it, and back out to the gap.
    const r = Math.sqrt(rx * rx + rz * rz);
    if (r === 0) return [dx, dz];
    const nx = rx / r, nz = rz / r, into = dx * nx + dz * nz;
    if (into >= 0) return [dx, dz];
    const out = Math.min(GAP, far - r) - into;
    return [dx + nx * out, dz + nz * out];
  }
  const a = dx * dx + dz * dz, b = rx * dx + rz * dz, under = b * b - a * c;
  if (a === 0 || b >= 0 || under <= 0) return [dx, dz];
  const t = (-b - Math.sqrt(under)) / a;
  if (t >= 1) return [dx, dz];
  const nx = (rx + dx * t) / far, nz = (rz + dz * t) / far, left = 1 - t, into = (dx * nx + dz * nz) * left;
  return [dx * t + dx * left - nx * into, dz * t + dz * left - nz * into];
}

/** One tick of walking among others. step is the tick itself, walk.ts climb()
 * or move() from w with the input it is given, sprint how far a SPRINT one goes
 * (move()'s own), and tall the walker's height when it is a rider's. */
export function among(w:Walker, mx:number, mz:number, act:number, step:(mx:number, mz:number, act:number) => Walker,
    others:readonly Other[], columns:Columns, sprint = 0, tall = 0):Walker {
  // Held up by a head it isn't free in the air (walk.ts LOW): it may crouch there.
  const base = baseAt(columns, w.x, w.z), low = w.vy === FALLING && !clinging(w.grip ?? 0) && others.some(o => on(o, w, base));
  if (low) act |= LOW;
  const speed = act & SKID ? sprint : w.crouch || (act & DUCK) && (w.vy === 0 || low) ? CROUCH_STEP : (act & SPRINT) && sprint > 0 ? sprint : STEP;
  const first = step(mx, mz, act);
  // On a leap off a wall (walk.ts Walljump), which goes its own way.
  const flung = (leaping(first.kick) || leaping(w.kick)) > 0;
  // Nobody within a tick of here: most ticks end so.
  const reach = CLEAR + Math.max(speed, flung ? SPRINT_MAX * TICK_SECONDS : STEP) + 4 * GAP;
  const near = others.map(o => ({o, d:(w.x - o.x) * (w.x - o.x) + (w.z - o.z) * (w.z - o.z)})).filter(n => n.d < reach * reach)
    .sort((a, b) => a.d - b.d || a.o.x - b.o.x || a.o.z - b.o.z || a.o.y - b.o.y || a.o.height - b.o.height);
  if (!near.length) return first;
  const high = (n:Walker) => Math.max(tall, heightOf(n)), here = base;
  // How near each may come now: no nearer than it is, if it is too near already.
  const limit = near.map(n => n.d < CLEAR * CLEAR && beside(n.o, here, w.y, high(w)) ? n.d : CLEAR * CLEAR);
  const meets = (n:Walker) => {
    const base = baseAt(columns, n.x, n.z), h = high(n);
    return near.findIndex(({o}, i) => {
      const dx = n.x - o.x, dz = n.z - o.z;
      return dx * dx + dz * dz < limit[i] && beside(o, base, n.y, h);
    });
  };
  // Its height before the tick, as a place's column counts it.
  const was = (n:Walker) => {
    const base = baseAt(columns, n.x, n.z);
    return here !== undefined && base === undefined ? w.y - here : here === undefined && base !== undefined ? w.y + base : w.y;
  };
  // The tick as it may end: as it is, or held up by the heads it came down on.
  const settled = (n:Walker):Walker | undefined => {
    // Off the head it was on, it is.
    if (meets(n) < 0) { const up = low ? upright(n, 0, columns) : n; return meets(up) < 0 ? up : n; }
    const from = was(n), base = baseAt(columns, n.x, n.z);
    if (w.vy >= 0 && n.vy >= 0 || n.y >= from || clinging(n.grip ?? 0)) return undefined;
    let top = n.y;
    near.forEach(({o}, i) => {
      const dx = n.x - o.x, dz = n.z - o.z, head = feetIn(o, base) + o.height;
      if (dx * dx + dz * dz < limit[i] && head <= from + TOUCH && head > top) top = head;
    });
    const held = {...n, y:Math.min(from, quantize(top + 1 / 8192)), vy:FALLING};
    // It never got to the ground under them, so it has no wallrun or feather time back.
    const ran = Math.max(n.wallran ?? 0, w.wallran ?? 0), feathered = Math.max(n.feathered ?? 0, w.feathered ?? 0);
    if (ran > 0) held.wallran = ran;
    if ((n.ride ?? 0) < unridden(w.ride)) held.ride = unridden(w.ride);
    if (feathered > 0) held.feathered = feathered;
    return held.y > n.y && meets(held) < 0 ? held : undefined;
  };
  const ended = settled(first);
  // On a head with nowhere asked for: slip off it, away from its middle. Not on
  // the tick it comes down there: that one ends on the head (landedOn).
  if (ended && (flung || ended.y === first.y || mx !== 0 || mz !== 0 || w.vy <= -LANDS)) return ended;
  let dx = 0, dz = 0;
  if (ended) {
    for (const {o} of near) if (!beside(o, here, w.y, high(w))) { dx += w.x - o.x; dz += w.z - o.z; }
    const r = Math.sqrt(dx * dx + dz * dz);
    if (r === 0) dx = speed; else { dx *= speed / r; dz *= speed / r; }
  } else {
    const scale = speed / Math.max(Math.sqrt(mx * mx + mz * mz), INPUT_SCALE);
    dx = mx * scale; dz = mz * scale;
  }
  const take = () => step(Math.floor(dx / speed * INPUT_SCALE + 0.5), Math.floor(dz / speed * INPUT_SCALE + 0.5), act);
  if (ended) return settled(take()) ?? ended;
  // Up to whoever is first in the way and round them; then round a second one.
  // A leap isn't turned: it hangs in the air where it is.
  let hit = near[meets(first)].o;
  for (let turn = flung ? 2 : 0; turn < 2; turn++) {
    [dx, dz] = round(hit, w, dx, dz);
    const next = take(), ends = settled(next);
    if (ends) return ends;
    hit = near[meets(next)].o;
  }
  // Wedged: stand, or go on falling, where it is.
  const stay = (act:number) => flung ? step(mx, mz, act | STAY) : step(0, 0, act);
  const still = stay(act), ends = settled(still);
  if (ends) return ends;
  if (!still.crouch && w.crouch) {
    // Somebody overhead: stay down.
    const down = settled(stay(act | DUCK | LOW));
    if (down) return down;
  }
  // It is on no wall while it is.
  const grip = w.grip ?? 0, {kick:_, ride, ...kept} = w as Walker;
  if (unridden(ride) > 0) (kept as Walker).ride = unridden(ride);
  // A ledge or a ladder with somebody on it: wait for them with the hands
  // kept, for as long as they are asked to hold.
  if (clinging(grip) && !(act & HOLD)) return {...kept, vy:FALLING, grip:SPENT};
  // The press that pulls up counts from here on: jump held goes on with it once they are gone.
  if (hanging(grip) && hanging(still.grip ?? 0) && w.vy === 0 && still.vy > 0) return {...kept, vy:still.vy};
  // Jumping up into somebody: fall from here.
  if (!clinging(grip) && still.y > was(still) && w.vy !== 0) return {...kept, vy:FALLING};
  return kept;
}

/** Whose head a tick of among() came down on, from w to n, if it did: feet that
 * were falling, and are now held up on top of somebody. Nobody met from the side
 * or from below, stood on already or slipped off counts, nor somebody let down
 * from a ledge, so each landing is told once. Of several heads as high as each
 * other the nearest, then by place. */
export function landedOn(w:Walker, n:Walker, others:readonly Other[], columns:Columns):Other | undefined {
  if (w.vy > -LANDS || n.vy !== FALLING || clinging(w.grip ?? 0) || clinging(n.grip ?? 0)) return undefined;
  const base = baseAt(columns, n.x, n.z), off = (o:Other) => (n.x - o.x) * (n.x - o.x) + (n.z - o.z) * (n.z - o.z);
  return others.filter(o => on(o, n, base))
    .sort((a, b) => off(a) - off(b) || a.x - b.x || a.z - b.z || (a.key < b.key ? -1 : 1))[0];
}

/** How fast a tick brought feet down onto the ground or a floor, from w to n, in
 * cells per second: 0 when it didn't. What slowed the fall counts, as it is the
 * speed it had by then. Onto a ledge or a ladder is no landing. */
export function landing(w:Walker, n:Walker):number {
  return w.vy < 0 && n.vy === 0 && !clinging(w.grip ?? 0) && !clinging(n.grip ?? 0) ? -w.vy : 0;
}

/** The inputs that take a body out of those it overlaps, the likeliest first,
 * or that give way to somebody beside it who has to get out of an overlap of
 * their own. None when it may stay as it is. Of several on one spot each goes
 * its own way, by key, and those round them make room until all are clear. */
export function apart(columns:Columns, me:Other, others:readonly Other[]):[number, number][] {
  const beyond = (o:Other, p:Other, d:number) => {
    const rx = p.x - o.x, rz = p.z - o.z;
    return o.key === p.key || rx * rx + rz * rz >= d * d || !beside(o, p.base, p.y, p.height);
  };
  let dx = 0, dz = 0, on = false, rank = 0;
  for (const o of others) {
    if (beyond(o, me, CLEAR)) continue;
    const rx = me.x - o.x, rz = me.z - o.z, r = Math.sqrt(rx * rx + rz * rz);
    on = true;
    if (r === 0) { if (o.key < me.key) rank++; } else { dx += rx / r * (CLEAR - r); dz += rz / r * (CLEAR - r); }
  }
  if (!on) for (const o of others) {
    if (beyond(o, me, ROOM) || others.every(p => beyond(p, o, CLEAR))) continue;
    on = true;
    const rx = me.x - o.x, rz = me.z - o.z, r = Math.sqrt(rx * rx + rz * rz);
    dx += rx / r; dz += rz / r;
  }
  if (!on) return [];
  const r = Math.sqrt(dx * dx + dz * dz), [x, z] = r < 1 / 64 ? WAYS[rank % WAYS.length] : [dx / r, dz / r];
  return WAYS.map(([c, s]) => [Math.floor((x * c - z * s) * INPUT_SCALE + 0.5), Math.floor((x * s + z * c) * INPUT_SCALE + 0.5)]);
}
// Ahead, then more and more to either side, and back last.
const WAYS = [[1, 0], [0.7, 0.7], [0.7, -0.7], [0, 1], [0, -1], [-0.7, 0.7], [-0.7, -0.7], [-1, 0]];
// Room enough beside somebody for a third to come out between the two.
const ROOM = 2 * CLEAR;

/** Everybody's bodies by cell, so a walker looks only at those beside it. */
export class Crowd<T extends {key:string, x:number, z:number} = Other> {
  private readonly cells = new Map<string, T[]>();
  private readonly all = new Map<string, T>();
  get size() { return this.all.size; }
  get(key:string) { return this.all.get(key); }
  /** Stand somebody here, or move them here. */
  put(o:T) {
    this.drop(o.key);
    this.all.set(o.key, o);
    const cell = cellOf(o.x) + ',' + cellOf(o.z), there = this.cells.get(cell);
    if (there) there.push(o); else this.cells.set(cell, [o]);
  }
  drop(key:string) {
    const o = this.all.get(key);
    if (!o) return;
    this.all.delete(key);
    const cell = cellOf(o.x) + ',' + cellOf(o.z), left = this.cells.get(cell)!.filter(p => p !== o);
    if (left.length) this.cells.set(cell, left); else this.cells.delete(cell);
  }
  /** Those within some cells of a place, but for one. */
  near(x:number, z:number, but = '', cells = NEAR):T[] {
    const out:T[] = [], cx = cellOf(x), cz = cellOf(z);
    for (let i = cx - cells; i <= cx + cells; i++) for (let j = cz - cells; j <= cz + cells; j++)
      for (const o of this.cells.get(i + ',' + j) ?? []) if (o.key !== but) out.push(o);
    return out;
  }
}
