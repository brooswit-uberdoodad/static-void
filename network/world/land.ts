// Coast to summit: a seeded landscape with sea, beaches, plains, foothills,
// valleys and snowy peaks. It is a terrain profile a world pack opts into
// (pack.ts terrain.profile); without one, terrain.ts PerlinTerrain is the
// world, unchanged.
//
// The sea is one body of water. Land comes as islands on a loose lattice, each
// narrower than its share of it, so there is always open water between two of
// them. An island's outline is star-shaped around its middle: the warp that
// bends the coast changes slower than one cell per cell, so no water is ever
// cut off inland. The middle is always high enough for snow. The start (0, 0)
// is on the coastal plain of an island of its own, HOME cells from the shore,
// so sea and summit are both within walking distance on every seed.
//
// Only + - * / Math.sqrt, floor and round are used, which every engine rounds
// the same way: one seed is one world on any machine.
import { checkCell, metres, mix, perlin, type HeightField } from './terrain';

/** In payloads a biome is its digit here. Append only: clients draw by it. */
export const biomes = ['deep', 'shallows', 'beach', 'grass', 'forest', 'hills', 'rock', 'snow'] as const;
export type Biome = typeof biomes[number];
export const landVersion = 1;

const SEA = 0;
const LATTICE = 1680, JITTER = 60;     // cells between island middles
const HOME = 105;                      // cells from the start to its shore
const SQUASH = 1.3;                    // how much longer than wide an island is
const BEACH = 20;                      // cells of sand

// Whole-number triangles, so the turns are exact: 3-4-5, 5-12-13, 8-15-17, 20-21-29.
const TURNS = [[3 / 5, 4 / 5], [12 / 13, 5 / 13], [15 / 17, -8 / 17], [20 / 29, 21 / 29], [4 / 5, -3 / 5]];

type Island = {x: number, z: number, radius: number, ux: number, uz: number};

const clamp = (t: number, lo: number, hi: number) => t < lo ? lo : t > hi ? hi : t;
/** 0 up to a, 1 from b, smooth between. */
function ease(a: number, b: number, t: number): number {
  const u = clamp((t - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
}

export class CoastTerrain implements HeightField {
  readonly sea = SEA;
  private readonly salts: number[] = [];
  private readonly islands = new Map<string, Island>();
  private readonly home: Island;

  constructor(private readonly seed: number) {
    if (!Number.isSafeInteger(seed)) throw new RangeError('Invalid seed');
    for (let i = 0; i < 13; i++) this.salts.push(mix(seed, 0x4c41, i, 7));
    // Put the start HOME cells inland, in a seeded direction from the middle.
    const at = this.shape(0, 0);
    const [dx, dz] = this.direction(0, 0, 4);
    const out = (at.radius * (1 + this.warp(0, 0)) - HOME) / this.reach(at, dx, dz);
    this.home = {...at, x: dx * out, z: dz * out};
  }

  // Gradient noise shows its grid, so each channel lies at its own angle.
  private noise(channel: number, x: number, z: number, scale: number): number {
    const [c, s] = TURNS[channel % TURNS.length];
    return perlin(this.salts[channel], (x * c - z * s) / scale, (x * s + z * c) / scale);
  }

  /** A seeded unit vector. */
  private direction(i: number, j: number, salt: number): [number, number] {
    const x = (mix(this.seed, i, j, salt) >>> 0) / 0x80000000 - 1;
    const z = (mix(this.seed, i, j, salt + 1) >>> 0) / 0x80000000 - 1;
    const d = Math.sqrt(x * x + z * z);
    return d < 1e-3 ? [1, 0] : [x / d, z / d];
  }

  private shape(i: number, j: number): Island {
    const [ux, uz] = this.direction(i, j, 2);
    return {x: 0, z: 0, ux, uz, radius: 440 + (mix(this.seed, i, j, 1) >>> 0) % 121};
  }

  private island(i: number, j: number): Island {
    if (i === 0 && j === 0) return this.home;
    const key = i + ',' + j;
    let it = this.islands.get(key);
    if (it) return it;
    const roll = mix(this.seed, i, j, 8);
    it = {...this.shape(i, j),
      x: this.home.x + (i + (j & 1) / 2) * LATTICE + (mix(roll, 0, 0, 1) >>> 0) % (2 * JITTER + 1) - JITTER,
      z: this.home.z + j * LATTICE + (mix(roll, 0, 0, 2) >>> 0) % (2 * JITTER + 1) - JITTER};
    if (this.islands.size >= 256) this.islands.clear();
    this.islands.set(key, it);
    return it;
  }

  /** Distance from an island's middle, longer across than along. */
  private reach(o: Island, dx: number, dz: number): number {
    const along = dx * o.ux + dz * o.uz, across = (dx * o.uz - dz * o.ux) * SQUASH;
    return Math.sqrt(along * along + across * across);
  }

  /** How far the coast bends out or in here, as a share of an island's radius. */
  private warp(x: number, z: number): number {
    return clamp(0.36 * this.noise(0, x, z, 430) + 0.03 * this.noise(1, x, z, 110), -0.28, 0.28);
  }

  /** Cells inland from the nearest shore; below 0 at sea. Also how far up the island. */
  private inland(x: number, z: number): {s: number, middle: number} {
    const j = Math.floor((z - this.home.z) / LATTICE + 0.5);
    const w = 1 + this.warp(x, z);
    let s = -Infinity, middle = 0;
    // The nearest island is one of these: each keeps to within JITTER of its place.
    for (let b = j - 1; b <= j + 1; b++) {
      const i = Math.floor((x - this.home.x) / LATTICE - (b & 1) / 2 + 0.5);
      for (let a = i - 1; a <= i + 1; a++) {
        const o = this.island(a, b), d = this.reach(o, x - o.x, z - o.z), r = o.radius * w;
        if (r - d > s) { s = r - d; middle = 1 - d / r; }
      }
    }
    return {s: s + 2.5 * this.noise(2, x, z, 26), middle};
  }

  private relief(x: number, z: number): {height: number, s: number} {
    checkCell(x);
    checkCell(z);
    const {s, middle} = this.inland(x, z);
    // The shore runs through 0 at one slope, a wading shelf on one side and sand on the other.
    if (s <= 0) return {s, height: SEA + 0.085 * Math.max(s, -40) - (17 + 5 * this.noise(3, x, z, 70)) * ease(20, 150, -s)};
    let height = SEA + 0.085 * Math.min(s, BEACH) + 5.5 * ease(12, 100, s) +
      1.3 * ease(24, 80, s) * this.noise(3, x, z, 36);
    // Ranges reach further towards the coast in some places than in others.
    const range = s > 120 ? s + 45 * this.noise(4, x, z, 230) : 0;
    const hills = ease(150, 290, range);
    if (hills > 0) {
      const qx = x + 26 * this.noise(5, x, z, 120), qz = z + 26 * this.noise(6, x, z, 120);
      // Valleys: long lines where the high ground dips, except around the summit.
      const valley = (1 - ease(0.03, 0.22, Math.abs(this.noise(7, qx, qz, 290)))) * (1 - ease(0.45, 0.7, middle));
      let up = hills * (13 + 14 * this.noise(8, x, z, 105) + 4 * this.noise(9, x, z, 44));
      const high = ease(230, 390, range);
      if (high > 0) {
        const ridge = 1 - Math.min(1, 1.7 * Math.abs(this.noise(10, qx, qz, 205)));
        const spur = 1 - Math.min(1, 1.7 * Math.abs(this.noise(11, qx, qz, 78)));
        up += high * (18 + 84 * ridge * ridge + 24 * spur * spur);
      }
      up += 26 * ease(0.5, 1, middle);
      height += up * (1 - 0.62 * valley);
    }
    return {height, s};
  }

  sample(x: number, z: number): number { return metres(this.relief(x, z).height); }

  land(x: number, z: number): {height: number, biome: number} {
    const {height: h, s} = this.relief(x, z);
    const height = metres(h);
    if (height < SEA) return {height, biome: height < SEA - 3 ? 0 : 1};
    if (s < BEACH) return {height, biome: 2};
    const patch = this.noise(12, x, z, 64);
    if (height > 80 + 9 * patch) return {height, biome: 7};
    if (height > 47 + 14 * patch) return {height, biome: 6};
    if (patch > 0.1 && height < 40) return {height, biome: 4};
    return {height, biome: height > 21 + 8 * patch ? 5 : 3};
  }
}

/** Under this much water nobody can stand: players and NPCs wade no deeper.
 * Between two millimetres, so a client's floats agree with the server. */
export const WADE = 0.9005;

/** Whether a square of ground is dry and level enough to build on. Always true
 * without a coastal profile, where structures have never asked. */
export function buildable(field: HeightField, x: number, z: number, radius: number): boolean {
  if (field.sea === undefined) return true;
  let lo = Infinity, hi = -Infinity;
  const n = radius > 0 ? Math.max(1, Math.ceil(radius / 6)) : 0;
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    const h = field.sample(x + (n ? Math.round(i * radius / n) : 0), z + (n ? Math.round(j * radius / n) : 0));
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  return lo >= field.sea + 1 && hi - lo <= 1 + 0.2 * radius;
}
