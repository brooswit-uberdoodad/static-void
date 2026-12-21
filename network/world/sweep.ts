// The front-arc melee sweep: pure functions, no imports, so the server and
// tests share them.
//
// A swing sweeps a blade across an arc in front of the attacker, from one
// side to the other. Facing a direction f, an angle a in degrees is how far a
// point is to the right of f (negative: to the left), so the arc covers
// -arc/2..arc/2. A right-to-left swing starts at +arc/2 and ends at -arc/2;
// left-to-right the other way. Progress p (0..arc) is how far the blade has
// swept: what it meets first has the smallest p.
//
// Strikes alternate R→L then L→R, starting R→L, while standing still or
// moving forward (or back). Strafing left makes every strike R→L, strafing
// right every strike L→R.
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
  cooldownMicros:bigint, windupMicros:bigint, activeMicros:bigint};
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
  return r;
}

// The next strike's side: successive strikes alternate, R→L first, whether
// the attacker stands or moves in any direction, so a swing's direction stays
// readable. last is the previous strike's side ('' for none). strafe is still
// accepted from clients but no longer chooses a side.
export function nextSide(last:string, _strafe = 0):Side {
  return last === 'rl' ? 'lr' : 'rl';
}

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
