// Front-arc melee geometry: pure functions, no imports, so the server and
// tests share them. The server swings with a crescent (crescentRange,
// crescentContact, crescentLeg at the end): one fast, short projectile per
// committed swing that meets targets nearest first as its front travels.
// sweep() below is the older instant sweep of a blade across the arc, kept
// for its tests and for games that call it; the server no longer uses it to
// land swings.
//
// A swing sweeps a blade across an arc in front of the attacker, from one
// side to the other. Facing a direction f, an angle a in degrees is how far a
// point is to the right of f (negative: to the left), so the arc covers
// -arc/2..arc/2. A right-to-left swing starts at +arc/2 and ends at -arc/2;
// left-to-right the other way. Progress p (0..arc) is how far the blade has
// swept: what it meets first has the smallest p.
//
// Strikes alternate R→L then L→R, starting R→L, whichever way the attacker
// moves (nextSide).
//
// Pierce N: the blade passes through and damages N targets, then damages the
// next and stops there (0 hits one). Cleave widens the arc, never its reach
// or how many it hits. Solid geometry stops the blade where it meets it, and
// a target behind it is out of reach.

export type Side = 'rl' | 'lr';
export type SweepTarget = {key:string, x:number, z:number, radius:number};
export type StopReason = 'pierce' | 'wall' | 'end';
export type SweepResult = {hits:string[], stop:number, reason:StopReason};

// Game data (the optional sweep export): reach in cells from the attacker's
// centre, the baseline arc in degrees, how many degrees each point of Cleave
// adds, the widest arc, how finely the blade's path is checked for walls, and
// the recovery after a swing's cut in microseconds, the wind-up before a
// strike lands in microseconds (windUp: one press starts it and the strike
// follows by itself; 0 keeps the old instant swing), and how long the cut
// itself sweeps, for every client's rig, trail and effects (0: the rig's clip
// as authored). A weapon's own swing timing (items.ts ItemDef.swing) takes
// the place of all three for that weapon.
export type SweepRules = {reach:number, arc:number, perCleave:number, maxArc:number, step:number,
  cooldownMicros:bigint, windupMicros:bigint, activeMicros:bigint, fixedSide?:Side};
export const defaultSweep:SweepRules = {reach:1.5, arc:60, perCleave:20, maxArc:240, step:5,
  cooldownMicros:600_000n, windupMicros:0n, activeMicros:0n};

export function checkSweep(s:Partial<SweepRules>|undefined):SweepRules {
  const r = {...defaultSweep, ...(s ?? {})};
  const num = (v:number, lo:number, hi:number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
  if (!num(r.reach, 0.5, 8)) throw Error('sweep.reach must be 0.5 to 8');
  if (!num(r.arc, 5, 360) || !num(r.maxArc, r.arc, 360)) throw Error('sweep.arc must be 5 to 360 and maxArc from arc to 360');
  if (!num(r.perCleave, 0, 90)) throw Error('sweep.perCleave must be 0 to 90');
  if (!num(r.step, 0.5, 30)) throw Error('sweep.step must be 0.5 to 30');
  if (typeof r.cooldownMicros !== 'bigint' || r.cooldownMicros < 0n || r.cooldownMicros > 10_000_000n)
    throw Error('sweep.cooldownMicros must be 0 to 10 s');
  if (typeof r.windupMicros !== 'bigint' || r.windupMicros < 0n || r.windupMicros > 2_000_000n)
    throw Error('sweep.windupMicros must be 0 to 2 s');
  if (typeof r.activeMicros !== 'bigint' || r.activeMicros < 0n || r.activeMicros > 1_000_000n)
    throw Error('sweep.activeMicros must be 0 to 1 s');
  if (r.fixedSide !== undefined && r.fixedSide !== 'rl' && r.fixedSide !== 'lr')
    throw Error('sweep.fixedSide must be rl or lr');
  return r;
}

// The next strike's side: successive strikes alternate, R→L first, whether
// the attacker stands or moves in any direction, so a swing's direction stays
// readable. last is the previous strike's side ('' for none). strafe is still
// accepted from clients but no longer chooses a side.
export function nextSide(last:string, _strafe = 0):Side {
  return last === 'rl' ? 'lr' : 'rl';
}

// Games may opt into a single side; use the same side for the tell and cut.
export const swingSide = (rules:SweepRules, last:string):Side => rules.fixedSide ?? nextSide(last);

// The swing's arc in degrees for a weapon's Cleave.
export const arcOf = (rules:SweepRules, cleave:number) => Math.min(rules.maxArc, rules.arc + Math.max(0, cleave) * rules.perCleave);

const DEG = 180 / Math.PI;

// Degrees to the right of facing (fx, fz) for a point offset (dx, dz) from the
// attacker: x is right of z (a facing of +z has +x on its right).
export function angleRight(fx:number, fz:number, dx:number, dz:number):number {
  return Math.atan2(dx * fz - dz * fx, dx * fx + dz * fz) * DEG;
}

// Progress along a swing for an angle (see the top).
export const progress = (side:Side, arc:number, a:number) => side === 'rl' ? arc / 2 - a : a + arc / 2;
// The angle at a progress.
export const angleAt = (side:Side, arc:number, p:number) => side === 'rl' ? arc / 2 - p : p - arc / 2;

// Unit direction at an angle to the right of facing (fx, fz).
export function direction(fx:number, fz:number, a:number):{x:number, z:number} {
  const len = Math.hypot(fx, fz) || 1, ux = fx / len, uz = fz / len, r = a / DEG;
  const c = Math.cos(r), s = Math.sin(r);
  // Rotate toward the right vector (uz, -ux).
  return {x:ux * c + uz * s, z:uz * c - ux * s};
}

/** One swing. at: the attacker's centre; facing: where it faces (a zero
 * facing is +z); clear(dx, dz, distance): how far from the attacker the blade
 * travels along unit direction (dx, dz) before something solid, up to
 * distance (return distance when nothing is in the way). Targets are the ones
 * the game counts (eligible); each is hit at most once. */
export function sweep(at:{x:number, z:number}, facing:{x:number, z:number}, side:Side, arc:number, reach:number,
    pierce:number, targets:readonly SweepTarget[], clear:(dx:number, dz:number, distance:number) => number,
    step = defaultSweep.step):SweepResult {
  const fx = facing.x || facing.z ? facing.x : 0, fz = facing.x || facing.z ? facing.z : 1;
  // Where the blade first meets something solid, sampling its path.
  let wall = Infinity;
  const steps = Math.max(1, Math.ceil(arc / step));
  for (let i = 0; i <= steps; i++) {
    const p = Math.min(arc, i * arc / steps), d = direction(fx, fz, angleAt(side, arc, p));
    if (clear(d.x, d.z, reach) < reach) { wall = p; break; }
  }
  type Contact = {key:string, p:number, distance:number};
  const contacts:Contact[] = [];
  const listed = new Set<string>();
  for (const t of targets) {
    if (listed.has(t.key)) continue;
    listed.add(t.key);
    const dx = t.x - at.x, dz = t.z - at.z, distance = Math.hypot(dx, dz);
    if (distance - t.radius > reach) continue;
    // The blade is a segment from the attacker out to `reach`, never a ray:
    // `width` is how far either side of the target's own angle any part of
    // it still touches the target's circle. Within reach of the tangent
    // points that is the silhouette; beyond, only the blade's tip touches.
    let p:number, width:number;
    if (distance <= t.radius || distance < 1e-9) { p = 0; width = 0; }
    else {
      p = progress(side, arc, angleRight(fx, fz, dx, dz));
      const r = t.radius, tangent = Math.sqrt(distance * distance - r * r);
      width = tangent <= reach
        ? Math.asin(Math.min(1, r / distance)) * DEG
        : Math.acos(Math.max(-1, Math.min(1, (distance * distance + reach * reach - r * r) / (2 * distance * reach)))) * DEG;
    }
    if (p + width < 0 || p - width > arc) continue;
    const first = Math.max(0, p - width);
    if (first > wall) continue;
    // Behind something solid: check the ray the blade is on when it first
    // touches, out to where it enters the target's circle.
    if (distance > t.radius) {
      const d = direction(fx, fz, angleAt(side, arc, first));
      const off = (p - first) / DEG, along = distance * Math.cos(off), across = distance * Math.sin(off);
      const enter = along - Math.sqrt(Math.max(0, t.radius * t.radius - across * across));
      const near = Math.max(0, Math.min(reach, enter));
      if (near > 0 && clear(d.x, d.z, near) < near) continue;
    }
    contacts.push({key:t.key, p:first, distance});
  }
  contacts.sort((a, b) => a.p - b.p || a.distance - b.distance || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const limit = Math.max(0, Math.floor(pierce)) + 1;
  // The (N+1)th target takes the hit and stops the blade there.
  if (contacts.length >= limit) {
    const hits = contacts.slice(0, limit);
    return {hits:hits.map(c => c.key), stop:hits[limit - 1].p, reason:'pierce'};
  }
  const hits = contacts.map(c => c.key);
  return wall <= arc ? {hits, stop:wall, reason:'wall'} : {hits, stop:arc, reason:'end'};
}

// The melee crescent. A swing no longer sweeps its arc in an instant: once
// its wind-up has run it releases one crescent, a short projectile the server
// flies in the room's shot tick. The crescent is the swing's arc (the facing
// ± arc/2, wider with Cleave) at a radius that grows from the attacker at a
// fixed speed, up to the swing's reach: it meets a target when its front
// first touches the target's circle. It meets nearer targets first, whatever
// the side (the side now only says which way the rig cuts). Pierce N: it
// passes through N targets and stops on the next. Solid geometry stops it
// where it first meets it anywhere along its width, and it never meets what
// is behind a wall. Each target is met at most once.

export const CRESCENT = 'crescent';

// The crescent's speed in cells a second: across the swing's reach in the
// weapon's cut (activeMicros), or in a tenth of a second when there is none.
export function crescentSpeed(reach:number, activeMicros:bigint):number {
  const s = activeMicros > 0n ? Number(activeMicros) / 1e6 : 0.1;
  return reach / Math.max(0.02, s);
}

// How far the crescent travels before something solid (walled) or out to
// reach: the nearest wall along any of its rays, sampled every `step` degrees
// across the arc and on both edges.
export function crescentRange(facing:{x:number, z:number}, arc:number, reach:number,
    clear:(dx:number, dz:number, distance:number) => number, step = defaultSweep.step):{range:number, walled:boolean} {
  const fx = facing.x || facing.z ? facing.x : 0, fz = facing.x || facing.z ? facing.z : 1;
  const span = Math.min(360, arc), steps = Math.max(1, Math.ceil(span / step));
  let range = reach;
  for (let i = 0; i <= steps; i++) {
    const d = direction(fx, fz, -span / 2 + i * span / steps);
    range = Math.min(range, clear(d.x, d.z, range));
  }
  return {range, walled:range < reach};
}

// Where that wall is: the nearest solid point across the arc, as an offset from
// the crescent's origin, on the ray closest to the facing where several are as
// near. Undefined when nothing is in the way.
export function crescentWall(facing:{x:number, z:number}, arc:number, reach:number,
    clear:(dx:number, dz:number, distance:number) => number, step = defaultSweep.step):{x:number, z:number} | undefined {
  const fx = facing.x || facing.z ? facing.x : 0, fz = facing.x || facing.z ? facing.z : 1;
  const half = Math.min(360, arc) / 2, steps = Math.max(1, Math.ceil(half / step));
  let range = reach, met:{x:number, z:number} | undefined;
  for (let i = 0; i <= steps; i++) for (const side of i ? [-1, 1] : [1]) {
    const d = direction(fx, fz, side * i * half / steps), at = clear(d.x, d.z, range);
    if (at < range) { range = at; met = {x:d.x * at, z:d.z * at}; }
  }
  return met;
}

// Where along its travel the crescent's front touches a target's circle:
// enter and leave are radii from the crescent's origin (undefined when it
// never does), a the angle (degrees right of facing) of the ray it touches
// on, and near how far out along that ray the circle begins.
export type Contact = {enter:number, leave:number, a:number, near:number};
export function crescentContact(at:{x:number, z:number}, facing:{x:number, z:number}, arc:number,
    t:SweepTarget):Contact | undefined {
  const fx = facing.x || facing.z ? facing.x : 0, fz = facing.x || facing.z ? facing.z : 1;
  const dx = t.x - at.x, dz = t.z - at.z, d = Math.hypot(dx, dz), r = t.radius;
  // Standing in it: met at once.
  if (d <= r || d < 1e-9) return {enter:0, leave:d + r, a:0, near:0};
  const a = angleRight(fx, fz, dx, dz), half = arc / 2;
  if (arc >= 360 || Math.abs(a) <= half) return {enter:d - r, leave:d + r, a, near:d - r};
  // Off to one side: only the edge ray nearer the target can touch it.
  const edge = a > 0 ? half : -half, u = direction(fx, fz, edge);
  const along = dx * u.x + dz * u.z, across = Math.abs(dx * u.z - dz * u.x);
  if (across > r) return undefined;
  const half2 = Math.sqrt(r * r - across * across);
  if (along + half2 <= 0) return undefined;
  const enter = Math.max(0, along - half2);
  return {enter, leave:along + half2, a:edge, near:enter};
}

// One leg of a crescent's flight, its front moving from radius `from` to `to`
// (a first leg passes from < 0, so what it starts inside counts): the targets
// it meets on the way, nearest first (then by key), up to `left`, skipping
// those in `done` and any behind a wall. range is how far it can travel.
export function crescentLeg(at:{x:number, z:number}, facing:{x:number, z:number}, arc:number, range:number,
    from:number, to:number, targets:readonly SweepTarget[], clear:(dx:number, dz:number, distance:number) => number,
    done:ReadonlySet<string>, left:number):{key:string, at:number}[] {
  const fx = facing.x || facing.z ? facing.x : 0, fz = facing.x || facing.z ? facing.z : 1;
  const front = Math.min(to, range);
  const met:{key:string, at:number}[] = [];
  const listed = new Set<string>();
  for (const t of targets) {
    if (done.has(t.key) || listed.has(t.key)) continue;
    listed.add(t.key);
    const c = crescentContact(at, facing, arc, t);
    if (!c || c.enter > front || c.leave < from) continue;
    // Behind something solid: the ray it touches on, out to the circle.
    const near = Math.min(range, c.near);
    const ray = direction(fx, fz, c.a);
    if (near > 0 && clear(ray.x, ray.z, near) < near) continue;
    met.push({key:t.key, at:Math.max(0, c.enter)});
  }
  met.sort((p, q) => p.at - q.at || (p.key < q.key ? -1 : p.key > q.key ? 1 : 0));
  return met.slice(0, Math.max(0, left));
}
