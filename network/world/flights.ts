// How a usable item's shot turns (usables.ts chain, seeker, returning, bounces): the sums
// alone, no tables. A shot flies straight or falls, and whoever draws it goes by that, so
// one that turns is a row of such legs, each its own projectile from where the last left
// off (index.ts leg, uses.ts courses).
import type {Space, Vec} from './arrow';

const long = ({x, y, z}:Vec) => Math.hypot(x, y, z);

/** How far one way is off another, in degrees. */
export function apart(a:Vec, b:Vec):number {
  const n = long(a) * long(b);
  return n ? Math.acos(Math.max(-1, Math.min(1, (a.x*b.x + a.y*b.y + a.z*b.z) / n))) * 180 / Math.PI : 0;
}

/** As fast as before, but toward there: by so many degrees at most. */
export function toward(v:Vec, to:Vec, most = 180):Vec {
  const speed = long(v), n = long(to), off = apart(v, to);
  if (!speed || !n) return v;
  const d = {x:to.x / n, y:to.y / n, z:to.z / n};
  if (off <= most) return {x:d.x * speed, y:d.y * speed, z:d.z * speed};
  // Between the two along the arc; right behind it, round to one side.
  const u = {x:v.x / speed, y:v.y / speed, z:v.z / speed}, along = d.x*u.x + d.y*u.y + d.z*u.z;
  let side = {x:d.x - u.x*along, y:d.y - u.y*along, z:d.z - u.z*along};
  if (long(side) < 1e-6) side = Math.hypot(u.x, u.z) > 1e-6 ? {x:u.z, y:0, z:0 - u.x} : {x:1, y:0, z:0};
  const s = long(side), turn = most * Math.PI / 180, c = Math.cos(turn) * speed, r = Math.sin(turn) * speed / s;
  return {x:u.x*c + side.x*r, y:u.y*c + side.y*r, z:u.z*c + side.z*r};
}

// What is left of its speed into what it bounces off, and how near that has to be.
const SPRING = 0.75, FEELS = 0.2;
/** Its way after it met something solid right after `at`, a point in the open: back along each axis
 * on which something is in the way, or along all of them when that is only so of them together. */
export function bounced(v:Vec, at:Vec, solid:Space):Vec {
  const met = {x:v.x !== 0 && solid(at.x + Math.sign(v.x) * FEELS, at.y, at.z), y:v.y !== 0 && solid(at.x, at.y + Math.sign(v.y) * FEELS, at.z),
    z:v.z !== 0 && solid(at.x, at.y, at.z + Math.sign(v.z) * FEELS)}, corner = !met.x && !met.y && !met.z;
  const back = (n:number, hit:boolean) => hit || corner ? 0 - n * SPRING : n;
  return {x:back(v.x, met.x), y:back(v.y, met.y), z:back(v.z, met.z)};
}

/** How near it came to p on its way from a to b. */
export function passed(p:Vec, a:Vec, b:Vec):number {
  const d = {x:b.x - a.x, y:b.y - a.y, z:b.z - a.z}, n = d.x*d.x + d.y*d.y + d.z*d.z;
  const t = n ? Math.max(0, Math.min(1, ((p.x - a.x)*d.x + (p.y - a.y)*d.y + (p.z - a.z)*d.z) / n)) : 0;
  return Math.hypot(a.x + d.x*t - p.x, a.y + d.y*t - p.y, a.z + d.z*t - p.z);
}
