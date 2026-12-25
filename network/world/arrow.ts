// Arrows and other things a player shoots: a point that travels from a launch
// point at a fixed velocity, pulled down by gravity, through the world's solid
// geometry and its targets. Pure, so the server's tick and the tests share it;
// the client draws the same path from the same row (Unity ShotFlight).
//
// Heights here are world heights, as the client draws them: the terrain's own
// height on open ground, a tower's cube heights inside a tower. x east, z
// north, y up, one cell per unit, times in seconds since launch.
import {LIP, fills, cellOf, stand, BODY, heightOf, type Columns} from './walk';

export type Vec = {x:number, y:number, z:number};

// What a game's rules give a ranged weapon (rules.ts projectile). speed and
// range in cells and cells per second; the shot is spent once it has flown
// range / speed seconds. pierce: how many targets it passes through, so it
// hits up to pierce + 1 different targets, nearest along its path first.
// gravity pulls it down in cells per second squared. damage comes off each
// target's health. cooldownMicros: recovery after releasing a shot, hit or not.
// windupMicros: how long it is readied, for everybody to see, before it leaves
// where it was aimed; left out, it leaves at once.
// loads: for one with a windupMicros. The press loads it instead, over that time,
// while whoever loads it walks at this part of their speed (over 0, at most 1) and
// can't sprint (walk.ts laden). It stays loaded, and the next press lets it go at
// once where it is aimed then. Left out, nothing is loaded: a bow.
// impact (impact.ts) raises each hit's chance to flinch, stagger or knock down.
// mends: it hurts nobody. It gives this much health back to a hurt friend it
// reaches, up to what they began with, and passes everybody else by.
// burst: where it stops, in somebody, in a wall or at the end of its flight, it
// does `damage` to everybody else it could have hit within `radius` cells of
// there, unless a wall is between (inBurst).
// leaves: where it stops it leaves something of its own `kind` on the floor
// below (settle) for `seconds`, which every `every` seconds, the first time
// that long after it is left, does `damage` to everybody the shot could have
// hit who is then within `radius` cells of it, unless a wall is between.
// wards: for one that mends. The first friend it mends has something of its own
// `kind` left on the floor by them for `seconds`. Until it has taken `takes`
// damage in all, it takes what would hurt its sender or a friend of theirs
// within `radius` cells of it, unless a wall is between.
// veils: for one that mends. The first friend it mends goes unseen by foes for
// `seconds`, or until they strike or shoot; something of its own `kind` lies a
// moment on the floor where that began.
// reveals: for one that doesn't mend. Where it stops it leaves something of its
// own `kind` on the floor for `seconds`: the shooter's side sees everybody within
// `radius` cells of it, veiled or not, whatever is between.
// scatter: one press lets go `count` shots like this one, each with all of its
// damage, spread over a cone of `spread` degrees around where it is aimed
// (scattered). Not for one that does something where it stops, or mends.
export type Shot = {speed:number, range:number, pierce?:number, gravity?:number, damage?:number,
  cooldownMicros?:bigint, windupMicros?:bigint, loads?:number, kind?:string, impact?:number, mends?:number, burst?:Burst, leaves?:Leaves, wards?:Wards,
  veils?:Veils, reveals?:Reveals, scatter?:Scatter};
export type Scatter = {count:number, spread:number};
export type Burst = {radius:number, damage:number};
export type Leaves = Burst & {kind:string, seconds:number, every:number};
export type Wards = {kind:string, radius:number, seconds:number, takes:number};
export type Veils = {kind:string, seconds:number};
export type Reveals = {kind:string, radius:number, seconds:number};

// Something an arrow can hit: an upright cylinder standing on y.
export type Target = {key:string, x:number, z:number, y:number, radius:number, height:number};

// true where a point is inside solid geometry, or in space the server can't
// see yet (a chunk that isn't loaded). Arrows stop there.
export type Space = (x:number, y:number, z:number) => boolean;

// Never sample further apart than this, in cells: thinner than any floor slab.
const SAMPLE = 0.1;
// How finely to find where a sampled step went into geometry.
const REFINE = 12;
// Limits a game's shot can't exceed, so one row can't run the tick for long.
export const MAX_SPEED = 120, MAX_RANGE = 64, MAX_PIERCE = 15, MAX_GRAVITY = 100, MAX_BURST = 6, MAX_REVEAL = 16, MAX_LEFT = 30, MIN_EVERY = 0.25, MAX_SCATTER = 12, MAX_SPREAD = 45;

/** A game's shot with its numbers checked and its defaults filled in, or
 * undefined if it can't be flown. */
export function checkShot(s:Shot|undefined) {
  if (!s) return;
  const ok = (v:number, max:number, min = 0) => Number.isFinite(v) && v >= min && v <= max;
  const pierce = s.pierce ?? 0, gravity = s.gravity ?? 0, mends = s.mends ?? 0;
  const damage = s.damage ?? (mends ? 0 : 1), impact = s.impact ?? 0;
  const cooldownMicros = s.cooldownMicros ?? 0n, windupMicros = s.windupMicros ?? 0n, {loads, burst, leaves, wards, veils, reveals, scatter} = s;
  const round = (radius:number, n:number) => ok(radius, MAX_BURST) && radius > 0 && Number.isInteger(n) && ok(n, 0xffffffff, 1);
  const kind = s.kind ?? (mends ? 'mend' : 'arrow');
  const stays = (l:{kind:string, seconds:number}) => typeof l.kind === 'string' && !!l.kind && l.kind !== 'crescent' && l.kind !== kind && ok(l.seconds, MAX_LEFT, MIN_EVERY);
  if (!ok(s.speed, MAX_SPEED) || s.speed <= 0 || !ok(s.range, MAX_RANGE) || s.range <= 0 ||
      !Number.isInteger(pierce) || !ok(pierce, MAX_PIERCE) || !ok(gravity, MAX_GRAVITY) ||
      !Number.isInteger(damage) || !ok(damage, 0xffffffff) || !Number.isInteger(impact) || !ok(impact, 16) ||
      !Number.isInteger(mends) || !ok(mends, 0xffffffff) || (mends && (damage || impact || burst || leaves)) ||
      (burst && !round(burst.radius, burst.damage)) ||
      (leaves && (!round(leaves.radius, leaves.damage) || !stays(leaves) || !ok(leaves.every, leaves.seconds, MIN_EVERY))) ||
      (wards && (!mends || !round(wards.radius, wards.takes) || !stays(wards))) ||
      (veils && (!mends || !stays(veils))) ||
      (reveals && (mends || !ok(reveals.radius, MAX_REVEAL) || reveals.radius <= 0 || !stays(reveals))) ||
      (scatter && (!Number.isInteger(scatter.count) || !ok(scatter.count, MAX_SCATTER, 2) || !ok(scatter.spread, MAX_SPREAD) || scatter.spread <= 0 ||
        mends || burst || leaves || reveals)) ||
      (loads !== undefined && (!ok(loads, 1) || loads <= 0 || !windupMicros)) ||
      typeof cooldownMicros !== 'bigint' ||
      cooldownMicros < 0n || typeof windupMicros !== 'bigint' || windupMicros < 0n || windupMicros > 10_000_000n) return;
  return {speed:s.speed, range:s.range, pierce, gravity, damage, cooldownMicros, ...windupMicros && {windupMicros}, ...loads && {loads}, kind, impact, mends, ...burst && {burst}, ...leaves && {leaves}, ...wards && {wards},
    ...veils && {veils}, ...reveals && {reveals}, ...scatter && {scatter}};
}

/** Which way each shot of one press goes, as unit aims. The same for the same
 * aim every time: the first goes exactly where it was aimed, and the rest lie
 * evenly round it, each further out than the last, up to `spread` degrees off. */
export function scattered(aim:Vec, scatter?:Scatter):Vec[] {
  if (!scatter) return [aim];
  const flat = Math.hypot(aim.x, aim.z), wide = scatter.spread * Math.PI / 180;
  // Straight up or down has no left or right of its own.
  const rx = flat > 1e-6 ? aim.z / flat : 1, rz = flat > 1e-6 ? -aim.x / flat : 0;
  const ux = aim.y * rz, uy = aim.z * rx - aim.x * rz, uz = -aim.y * rx;
  return Array.from({length:scatter.count}, (_, i) => {
    if (!i) return aim;
    const off = wide * Math.sqrt(i / (scatter.count - 1)), turn = i * GOLDEN;
    const on = Math.cos(off), right = Math.sin(off) * Math.cos(turn), up = Math.sin(off) * Math.sin(turn);
    return {x:aim.x * on + rx * right + ux * up, y:aim.y * on + uy * up, z:aim.z * on + rz * right + uz * up};
  });
}
// Turned by this from one to the next, no two of them line up.
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/** What a kind of shot does to the blocks of a town it lands in (rules.ts
 * breaks): blows to each block within burst cells of there, or, with no burst,
 * to the one it hit. */
export type Breaks = {blows:number, burst?:number};
export const MAX_BLOWS = 35, MAX_BREACH = 3;
export function checkBreaks(all:Record<string, Breaks>|undefined):ReadonlyMap<string, Required<Breaks>> {
  const out = new Map<string, Required<Breaks>>();
  for (const [kind, {blows, burst = 0}] of Object.entries(all ?? {})) {
    if (!Number.isInteger(blows) || blows < 1 || blows > MAX_BLOWS || !(burst >= 0 && burst <= MAX_BREACH))
      throw Error('breaks ' + kind + ' needs blows 1..' + MAX_BLOWS + ' and burst 0..' + MAX_BREACH);
    out.set(kind, {blows, burst});
  }
  return out;
}

/** The lowest aim that takes a shot over dx, dy, dz as it falls, or undefined
 * where it can't be thrown that far. */
export function lob(dx:number, dy:number, dz:number, speed:number, gravity:number):Vec|undefined {
  const d = Math.hypot(dx, dz), v = speed * speed;
  let x = d, y = dy;
  if (gravity > 0 && d > 1e-6) {
    const root = v * v - gravity * (gravity * d * d + 2 * dy * v);
    if (root < 0) return;
    x = gravity * d; y = v - Math.sqrt(root);
  }
  const length = Math.hypot(x, y);
  return length < 1e-6 ? undefined : {x:d && dx / d * x / length, y:y / length, z:d && dz / d * x / length};
}

/** A unit aim from a client's integer direction, or undefined if it has none. */
export function aimOf(ax:number, ay:number, az:number):Vec|undefined {
  const ok = (v:number) => Number.isInteger(v) && Math.abs(v) <= 1_000_000;
  if (!ok(ax) || !ok(ay) || !ok(az)) return;
  const length = Math.sqrt(ax * ax + ay * ay + az * az);
  return length ? {x:ax / length, y:ay / length, z:az / length} : undefined;
}

// A shot leaves from the shooter's eye, EYE over their feet (scaled by
// CROUCH / BODY crouched, as the client camera is), MUZZLE along the aim.
export const EYE = 1.5, MUZZLE = 0.35;

/** A walker's feet in world height, from its motion row: on open terrain the
 * ground plus how far up a jump is; in a tower its own cube height, in the
 * air where the row has it and standing where it stands (walk.ts stand). */
export function feetOf(columns:Columns, ground:(x:number, z:number) => number|undefined,
    m:{x:number, z:number, y:number, vy:number, crouch:boolean, grip?:number}) {
  return !columns(cellOf(m.x), cellOf(m.z)) ? (ground(m.x, m.z) ?? 0) + m.y : m.vy !== 0 || m.grip ? m.y : stand(columns, m.x, m.z, m.y, heightOf(m));
}

/** A walker's eye in world height: over its feet, lower crouched, and higher on
 * something it rides: tall is how high the two reach. */
export function eyeOf(columns:Columns, ground:(x:number, z:number) => number|undefined,
    m:{x:number, z:number, y:number, vy:number, crouch:boolean, grip?:number}, tall = heightOf(m)) {
  return feetOf(columns, ground, m) + EYE * tall / BODY;
}

/** Where a shot is t seconds after launch. */
export function at(launch:Vec, velocity:Vec, gravity:number, t:number):Vec {
  return {x:launch.x + velocity.x * t, y:launch.y + velocity.y * t - gravity * t * t / 2, z:launch.z + velocity.z * t};
}

/** How long a shot flies before it is spent. */
export function flightTime(shot:{speed:number, range:number}) { return shot.range / shot.speed; }

/** The terrain's height anywhere, on the same triangles the client draws
 * (StreamedWorld.TryGround: each square split from (x, z) to (x+1, z+1)).
 * corner gives the height at whole cells, undefined where not loaded. */
export function terrain(corner:(x:number, z:number) => number|undefined, x:number, z:number):number|undefined {
  const x0 = Math.floor(x), z0 = Math.floor(z), fx = x - x0, fz = z - z0;
  const h00 = corner(x0, z0), h11 = corner(x0 + 1, z0 + 1);
  if (h00 === undefined || h11 === undefined) return;
  if (fz >= fx) {
    const h01 = corner(x0, z0 + 1);
    return h01 === undefined ? undefined : h00 + fz * (h01 - h00) + fx * (h11 - h01);
  }
  const h10 = corner(x0 + 1, z0);
  return h10 === undefined ? undefined : h00 + fx * (h10 - h00) + fz * (h11 - h10);
}

/** Solid geometry for arrows, from what walking already knows. columns: the
 * cells inside towers (walk.ts), whose ground is base and whose cubes fill
 * their spans, a beam only what its wood does and a ledge what it sticks out. ground: the terrain's height anywhere else, undefined where it
 * isn't loaded. wall: how tall a solid tile stands over a cell's ground, 0
 * where there is none. */
export function space(columns:Columns, ground:(x:number, z:number) => number|undefined,
    wall:(x:number, z:number) => number):Space {
  // A ledge that sticks out of a block next to this one, over it.
  const ledge = (k:number, j:number, x:number, y:number, z:number) => {
    const i = cellOf(x - LIP) < k ? -1 : cellOf(x + LIP) > k ? 1 : 0, l = cellOf(z - LIP) < j ? -1 : cellOf(z + LIP) > j ? 1 : 0;
    for (const [dx, dz] of i && l ? [[i, 0], [0, l], [i, l]] : i || l ? [[i, l]] : [])
      if (columns(k + dx, j + dz)?.spans.some(s => s.lip && fills(s, k + dx, j + dz, x, y, z))) return true;
    return false;
  };
  return (x, y, z) => {
    const k = cellOf(x), j = cellOf(z);
    const col = columns(k, j);
    if (ledge(k, j, x, y, z)) return true;
    let floor:number;
    if (col) {
      if (y < col.base) return true;
      for (const s of col.spans) if (fills(s, k, j, x, y, z)) return true;
      floor = col.base;
    } else {
      const g = ground(x, z);
      if (g === undefined || y < g) return true;
      floor = ground(k, j) ?? g;
    }
    const w = wall(k, j);
    return w > 0 && y < floor + w;
  };
}

// Where a straight piece of path from p to q (s from 0 to 1) is inside a
// target's cylinder: the first s, or undefined if it never is.
function enters(p:Vec, q:Vec, c:Target):number|undefined {
  const dx = q.x - p.x, dz = q.z - p.z, fx = p.x - c.x, fz = p.z - c.z;
  const a = dx * dx + dz * dz, b = 2 * (fx * dx + fz * dz), k = fx * fx + fz * fz - c.radius * c.radius;
  let lo = 0, hi = 1;
  if (a === 0) { if (k > 0) return; }
  else {
    const disc = b * b - 4 * a * k;
    if (disc < 0) return;
    const r = Math.sqrt(disc);
    lo = Math.max(lo, (-b - r) / (2 * a));
    hi = Math.min(hi, (-b + r) / (2 * a));
  }
  const dy = q.y - p.y, bottom = c.y, top = c.y + c.height;
  if (dy === 0) { if (p.y < bottom || p.y > top) return; }
  else {
    const s1 = (bottom - p.y) / dy, s2 = (top - p.y) / dy;
    lo = Math.max(lo, Math.min(s1, s2));
    hi = Math.min(hi, Math.max(s1, s2));
  }
  return lo <= hi ? lo : undefined;
}

/** Where a shot that went into something t seconds after launch bursts: back
 * along the way it came, in the open, never more than SAMPLE cells from where
 * it went in. Measured in cells and not in time, since gravity can leave it
 * next to no speed there: at the top of its flight a moment is no distance at
 * all, and a set distance may be seconds ago. */
export function burstPoint(launch:Vec, velocity:Vec, gravity:number, t:number, solid:Space):Vec {
  const met = at(launch, velocity, gravity, t), step = SAMPLE / 10;
  let clear:Vec|undefined;
  // It may rise and fall again within SAMPLE cells, so the way back can be longer than that.
  for (let i = 0, back = t; i < 200 && back > 0; i++) {
    const speed = Math.hypot(velocity.x, velocity.y - gravity * back, velocity.z);
    // No further than a step or so, however much faster it was before.
    back = Math.max(0, back - step / (speed + Math.sqrt(2 * gravity * step)));
    const p = at(launch, velocity, gravity, back);
    if (Math.hypot(p.x - met.x, p.y - met.y, p.z - met.z) > SAMPLE + 1e-6) break;
    if (!solid(p.x, p.y, p.z)) clear = p;
    else if (clear) break;
  }
  return clear ?? met;
}

/** Where what a shot leaves at p comes to rest: half a cell over the floor
 * below, or as high as there is room for. */
export function settle(p:Vec, solid:Space):Vec {
  let y = p.y;
  if (solid(p.x, y, p.z)) return p;
  for (let i = 0; i < 2 * MAX_RANGE / SAMPLE && !solid(p.x, y - SAMPLE, p.z); i++) y -= SAMPLE;
  for (let i = 0; i < 5 && !solid(p.x, y + SAMPLE, p.z); i++) y += SAMPLE;
  return {...p, y};
}

/** A line from an eye to a target's exposed body. The same authoritative
 * 3D solid space as arrows sees terrain, intact walls, stairs and beams.
 * Sample finer than a slab; just seeing someone's head over low cover counts.
 * Distance and hostility are the acquisition caller's independent rules. */
export function seesTarget(eye: Vec, target: Target, solid: Space): boolean {
  return [0.9, 0.5, 0.1].some(h => {
    const dx = target.x - eye.x, dy = target.y + target.height * h - eye.y, dz = target.z - eye.z;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy, dz) / (SAMPLE / 2)));
    for (let i = 0; i <= steps; i++)
      if (solid(eye.x + dx * i / steps, eye.y + dy * i / steps, eye.z + dz * i / steps)) return false;
    return true;
  });
}

/** Whether a burst at p reaches a target: some of it is within radius, and
 * nothing solid is between p and its head, its middle or its feet. A burst
 * comes off what stopped it, so p is a point in the open. */
export function inBurst(p:Vec, radius:number, c:Target, solid:Space):boolean {
  const flat = Math.max(0, Math.hypot(c.x - p.x, c.z - p.z) - c.radius);
  const up = Math.max(0, c.y - p.y, p.y - c.y - c.height);
  if (flat * flat + up * up > radius * radius) return false;
  return [0.9, 0.5, 0.1].some(h => {
    const dx = c.x - p.x, dy = c.y + c.height * h - p.y, dz = c.z - p.z;
    const steps = Math.ceil(Math.hypot(dx, dy, dz) / SAMPLE);
    for (let i = 0; i < steps; i++) if (solid(p.x + dx * i / steps, p.y + dy * i / steps, p.z + dz * i / steps)) return false;
    return true;
  });
}

export type Leg = {
  // Targets hit on this part of the flight, in the order the shot reached them.
  hits:{key:string, t:number}[],
  // When the shot stopped, if it did: in geometry ('wall'), in its last
  // target ('target'), or spent at the end of its range ('spent').
  stop?:number, reason?:'wall' | 'target' | 'spent'
};

/** Fly a shot from time `from` to time `to` (seconds since launch). Targets
 * in `done` were hit earlier and are passed through; at most `room` more are
 * hit before the shot stops in the last of them. Solid geometry stops it
 * where it first meets it, and no target beyond that point is hit. `end` is
 * when it is spent. */
export function fly(launch:Vec, velocity:Vec, gravity:number, from:number, to:number, end:number,
    solid:Space, targets:readonly Target[], done:ReadonlySet<string>, room:number):Leg {
  const hits:{key:string, t:number}[] = [];
  const last = Math.min(to, end);
  if (room <= 0) return {hits, stop:from, reason:'target'};
  if (from === 0) {
    const p = launch;
    if (solid(p.x, p.y, p.z)) return {hits, stop:0, reason:'wall'};
  }
  const fastest = Math.hypot(velocity.x, velocity.y, velocity.z) + gravity * last;
  const dt = SAMPLE / Math.max(fastest, 1);
  const taken = new Set(done);
  let t0 = from, p = at(launch, velocity, gravity, from);
  while (t0 < last) {
    const t1 = Math.min(last, t0 + dt);
    const q = at(launch, velocity, gravity, t1);
    // Where this step first goes into geometry, if it does.
    let wall:number|undefined;
    if (solid(q.x, q.y, q.z)) {
      let a = t0, b = t1;
      for (let i = 0; i < REFINE; i++) {
        const m = (a + b) / 2, r = at(launch, velocity, gravity, m);
        if (solid(r.x, r.y, r.z)) b = m; else a = m;
      }
      wall = b;
    }
    const step:{key:string, t:number}[] = [];
    for (const c of targets) {
      if (taken.has(c.key)) continue;
      const s = enters(p, q, c);
      if (s === undefined) continue;
      const t = t0 + (t1 - t0) * s;
      if (wall === undefined || t <= wall) step.push({key:c.key, t});
    }
    step.sort((a, b) => a.t - b.t || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    for (const h of step) {
      hits.push(h);
      taken.add(h.key);
      if (hits.length >= room) return {hits, stop:h.t, reason:'target'};
    }
    if (wall !== undefined) return {hits, stop:wall, reason:'wall'};
    t0 = t1;
    p = q;
  }
  return last >= end ? {hits, stop:end, reason:'spent'} : {hits};
}
