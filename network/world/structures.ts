import {mix, type HeightField} from './terrain';
import {buildable} from './land';

export interface Rule {
  id: number;
  radius: number; // inclusive square half-extent in cells
  oneIn?: number;
  minHeight?: number;
  maxHeight?: number;
  maxSlope?: number; // maximum absolute rise to a cardinal neighbour
  // On land with a sea (land.ts) only; other worlds never ask. Everything stands
  // on dry ground, in one of these biomes if given, and a level footprint asks
  // for ground it can be built on.
  biomes?: number[];
  level?: boolean;
  children?: {rule: Rule, x: number, z: number, turns?: number}[];
  // A root placed once per world, at a seeded spot on the square ring this many
  // cells from the origin. It skips rarity and terrain tests and wins overlaps.
  // Landmarks keep clear of each other: in id order, one whose spot is taken
  // tries further seeded spots on its ring.
  landmark?: {min: number, max: number};
}

export interface PlanOptions {
  maxDepth?: number;
  maxPlacements?: number;
  // No root footprint comes within this many cells of the origin, where players start.
  keepOut?: number;
}

export interface Placement {
  id: number;
  x: number;
  z: number;
  height: number;
  turns: number;
  depth: number;
  seed: number;
  radius: number;
  landmark?: boolean;
}

const limit = 10_000_000;

// Translate local cells into world cells. One positive turn maps (x,z) to (-z,x).
export function transform(p: Placement, x: number, z: number): {x: number, z: number} {
  for (let i = 0; i < (p.turns & 3); i++) [x, z] = [-z, x];
  return {x: p.x + x, z: p.z + z};
}

function integer(n: number, min: number, max: number): boolean {
  return Number.isInteger(n) && n >= min && n <= max;
}

// Validate once per request, without recursively walking a potentially cyclic graph.
// Shared subtrees reuse the same rule object. A parent reserves its entire subtree.
function definitions(roots: Rule[], size: number): Map<number, Rule> {
  const byId = new Map<number, Rule>();
  const pending = roots.slice();
  if (new Set(roots.map(r => r.id)).size !== roots.length)
    throw new RangeError('Duplicate root rule');
  while (pending.length) {
    const r = pending.pop()!;
    if (byId.get(r.id) === r) continue;
    if (byId.has(r.id) || !integer(r.id, -0x80000000, 0x7fffffff) ||
        !integer(r.radius, 0, size) || !integer(r.oneIn ?? 1, 1, 0x7fffffff) ||
        !((r.minHeight ?? -Infinity) <= (r.maxHeight ?? Infinity)) ||
        !((r.maxSlope ?? Infinity) >= 0) ||
        (r.landmark && !(integer(r.landmark.min, 0, limit - r.radius) &&
                         integer(r.landmark.max, r.landmark.min, limit - r.radius))))
      throw new RangeError('Invalid or conflicting structure rule');
    byId.set(r.id, r);
    for (const slot of r.children ?? []) {
      if (!Number.isInteger(slot.x) || !Number.isInteger(slot.z) ||
          !Number.isSafeInteger(slot.turns ?? 0) ||
          Math.max(Math.abs(slot.x), Math.abs(slot.z)) + slot.rule.radius > r.radius)
        throw new RangeError('Invalid child transform or footprint outside parent');
      pending.push(slot.rule);
    }
  }
  return byId;
}

function place(field: HeightField, rule: Rule, seed: number, x: number, z: number,
               turns: number, depth: number): Placement | undefined {
  const {id, radius, oneIn = 1, minHeight = -Infinity, maxHeight = Infinity,
    maxSlope = Infinity} = rule;
  if (Math.max(Math.abs(x), Math.abs(z)) + radius > limit ||
      (mix(seed, x, z, 3) >>> 0) % oneIn !== 0) return;
  const height = field.sample(x, z);
  if (!Number.isFinite(height) || height < minHeight || height > maxHeight) return;
  if (maxSlope < Infinity) {
    if (Math.abs(x) === limit || Math.abs(z) === limit) return;
    const flat = (a: number, b: number) => Math.abs(field.sample(a, b) - height) <= maxSlope;
    if (!(flat(x - 1, z) && flat(x + 1, z) && flat(x, z - 1) && flat(x, z + 1))) return;
  }
  if (field.sea !== undefined) {
    if (height < field.sea + DRY) return;
    if (rule.biomes && !rule.biomes.includes(field.land!(x, z).biome)) return;
    if (rule.level && !buildable(field, x, z, radius)) return;
  }
  return {id, x, z, height, turns, depth, seed, radius};
}
const DRY = 0.5; // above the sea: nothing grows or stands in the surf

function overlaps(a: Placement, b: Placement): boolean {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z)) <= a.radius + b.radius;
}

function higher(a: Placement, b: Placement): boolean {
  if (!!a.landmark !== !!b.landmark) return !!a.landmark;
  if (a.seed !== b.seed) return a.seed > b.seed;
  if (a.id !== b.id) return a.id < b.id;
  if (a.x !== b.x) return a.x < b.x;
  return a.z < b.z;
}

// One possible anchor of a landmark root: a seeded cell on the square ring at
// a seeded distance from the origin. Same seed, same spot, whichever chunk asks.
function landmark(seed: number, field: HeightField, rule: Rule, attempt: number): Placement {
  const {min, max} = rule.landmark!;
  const first = mix(seed, 0x4c4d, rule.id, 5);
  const roll = attempt ? mix(first, attempt, 0, 6) : first;
  const d = min + (mix(roll, 0, 0, 1) >>> 0) % (max - min + 1);
  const t = (mix(roll, 0, 0, 2) >>> 0) % (2 * d + 1) - d;
  const side = (mix(roll, 0, 0, 3) >>> 0) & 3;
  const [x, z] = side === 0 ? [t, d] : side === 1 ? [d, -t] : side === 2 ? [-t, -d] : [-d, t];
  return {id: rule.id, x, z, height: field.sample(x, z), turns: roll & 3, depth: 0, seed: roll,
    radius: rule.radius, landmark: true};
}

// Where a world's landmarks stand, in id order. Each takes the first of its
// seeded spots clear of the ones before it, so a world with one landmark, or
// whose landmarks never met, is unchanged. A ring too crowded for that keeps
// its first spot, and the usual overlap rule decides (plan).
const landmarkTries = 64;
export function landmarks(seed: number, field: HeightField, rules: Rule[]): Placement[] {
  const out: Placement[] = [];
  for (const rule of rules.filter(r => r.landmark).sort((a, b) => a.id - b.id)) {
    const first = landmark(seed, field, rule, 0);
    // With a sea it also looks for ground it can be built on.
    const free = (p: Placement) => !out.some(o => overlaps(o, p));
    const sound = (p: Placement) => free(p) && buildable(field, p.x, p.z, p.radius);
    let p = first;
    for (let i = 1; i < landmarkTries && !sound(p); i++) p = landmark(seed, field, rule, i);
    if (!sound(p)) for (let i = 0; i < landmarkTries && !free(p); i++) p = landmark(seed, field, rule, i);
    out.push(free(p) ? p : first);
  }
  return out;
}
/** Whether plan builds this landmark: none that outranks it is in its way. */
export const stands = (p: Placement, all: Placement[]): boolean =>
  !all.some(o => higher(o, p) && overlaps(o, p));

// A plan owns roots by half-open anchor coordinates, and all their descendants,
// even across edges. No generated neighbour or prior load order is an input.
export function plan(seed: number, field: HeightField, cx: number, cz: number, size: number,
                     rules: Rule[], options: PlanOptions | number = {}, legacyMax?: number): Placement[] {
  // Older callers pass maxDepth and maxPlacements positionally.
  const o: PlanOptions = typeof options === 'number' ? {maxDepth: options, maxPlacements: legacyMax} : options;
  const maxDepth = o.maxDepth ?? 4, maxPlacements = o.maxPlacements ?? 64, keepOut = o.keepOut ?? -1;
  if (!integer(keepOut, -1, limit) || !integer(seed, -0x80000000, 0xffffffff) || !integer(size, 1, limit) ||
      !integer(cx, -limit, limit) || !integer(cz, -limit, limit) ||
      !integer(maxDepth, 0, 64) || !integer(maxPlacements, 1, 4096))
    throw new RangeError('Invalid structure plan bounds');
  const byId = definitions(rules, size);
  const roots = rules.slice().sort((a, b) => a.id - b.id);
  const largest = roots.reduce((n, r) => Math.max(n, r.radius), 0);
  const halo = Math.ceil(2 * largest / size); // at most two chunks in each direction
  const nearby: Placement[] = [];
  const owned: Placement[] = [];
  const clear = (p: Placement) => Math.max(Math.abs(p.x), Math.abs(p.z)) - p.radius > keepOut;
  for (const p of landmarks(seed, field, roots)) {
    const i = Math.floor(p.x / size), j = Math.floor(p.z / size);
    if (Math.abs(i - cx) > halo || Math.abs(j - cz) > halo) continue;
    nearby.push(p);
    if (i === cx && j === cz) owned.push(p);
  }
  for (let i = cx - halo; i <= cx + halo; i++) {
    for (let j = cz - halo; j <= cz + halo; j++) {
      for (const rule of roots) {
        if (rule.landmark) continue;
        const roll = mix(seed, i, j, rule.id);
        const x = i * size + (mix(roll, 0, 0, 1) >>> 0) % size;
        const z = j * size + (mix(roll, 0, 0, 2) >>> 0) % size;
        const p = place(field, rule, roll, x, z, roll & 3, 0);
        if (!p || !clear(p)) continue;
        nearby.push(p);
        if (i === cx && j === cz) owned.push(p);
      }
    }
  }

  const result: Placement[] = [];
  const path = new Set<number>();
  function expand(parent: Placement): void {
    result.push(parent);
    if (parent.depth >= maxDepth || result.length >= maxPlacements) return;
    path.add(parent.id);
    // Declaration order resolves sibling conflicts. Derive each roll independently
    // so a missing sibling never changes another child's seed.
    const siblings: Placement[] = [];
    for (const slot of byId.get(parent.id)!.children ?? []) {
      if (result.length >= maxPlacements) break;
      if (path.has(slot.rule.id)) continue;
      const {x, z} = transform(parent, slot.x, slot.z);
      const roll = mix(parent.seed, slot.x, slot.z, slot.rule.id);
      const child = place(field, slot.rule, roll, x, z,
        (parent.turns + ((slot.turns ?? 0) & 3)) & 3, parent.depth + 1);
      if (!child || siblings.some(p => overlaps(p, child))) continue;
      siblings.push(child);
      expand(child);
    }
    path.delete(parent.id);
  }
  // Conservative local maxima: even a suppressed neighbour can suppress a root.
  // This trades occasional gaps for bounded work and order-independent ownership.
  for (const root of owned) {
    if (result.length >= maxPlacements) break;
    if (!nearby.some(p => higher(p, root) && overlaps(p, root))) expand(root);
  }
  return result;
}
