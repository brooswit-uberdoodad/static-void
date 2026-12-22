// Authoritative world cells in, metres out. No mutable RNG or chunk-local seed.
export interface HeightField {
  sample(x: number, z: number): number;
  /** A terrain with a sea (land.ts): its level, and what grows where. */
  sea?: number;
  land?(x: number, z: number): {height: number, biome: number};
}

/** Ordered 32-bit words, with a signed int32 result usable as another seed. */
export function mix(seed: number, x: number, z: number, salt: number): number {
  let h = Math.imul(seed ^ 0x811c9dc5, 0x01000193);
  h = Math.imul(h ^ x, 0x01000193);
  h = Math.imul(h ^ z, 0x01000193);
  h = Math.imul(h ^ salt, 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return h ^ (h >>> 16);
}

export function checkCell(value: number): void {
  if (!Number.isInteger(value) || Math.abs(value) > 10_000_000)
    throw new RangeError('World cell outside integer bounds');
}

export function metres(value: number): number {
  const mm = Math.round(value * 1000);
  if (!Number.isSafeInteger(mm)) throw new RangeError('Invalid height');
  return mm === 0 ? 0 : mm / 1000;
}

function fade(t: number): number {
  return t * t * t * (t * (6 * t - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function dot(seed: number, i: number, j: number, x: number, z: number): number {
  switch (mix(seed, i, j, 0) & 7) {
    case 0: return x;
    case 1: return -x;
    case 2: return z;
    case 3: return -z;
    case 4: return (x + z) * Math.SQRT1_2;
    case 5: return (x - z) * Math.SQRT1_2;
    case 6: return (z - x) * Math.SQRT1_2;
    default: return (-x - z) * Math.SQRT1_2;
  }
}

/** Gradient noise at (u, v), one lattice unit per whole step; about -1 to 1. */
export function perlin(seed: number, u: number, v: number): number {
  const i = Math.floor(u), j = Math.floor(v);
  const dx = u - i, dz = v - j, t = fade(dx);
  const near = lerp(dot(seed, i, j, dx, dz), dot(seed, i + 1, j, dx - 1, dz), t);
  const far = lerp(dot(seed, i, j + 1, dx, dz - 1), dot(seed, i + 1, j + 1, dx - 1, dz - 1), t);
  return lerp(near, far, fade(dz));
}

/** Scale is cells per lattice unit; use > 1 to avoid sampling only lattice vertices. */
export class PerlinTerrain implements HeightField {
  constructor(private readonly seed: number, private readonly amplitude: number,
              private readonly scale: number) {
    if (!Number.isSafeInteger(seed)) throw new RangeError('Invalid seed');
    if (!Number.isFinite(amplitude) || amplitude < 0) throw new RangeError('Invalid amplitude');
    if (!Number.isFinite(scale) || scale <= 0) throw new RangeError('Invalid scale');
  }

  sample(x: number, z: number): number {
    checkCell(x);
    checkCell(z);
    return metres(this.amplitude * perlin(this.seed, x / this.scale, z / this.scale));
  }
}

/** Row-major vertices. A 32-cell chunk owns [0,32)² but shares its +X/+Z edges. */
export function heights(field: HeightField, cx: number, cz: number, size: number): number[] {
  if (!Number.isInteger(size) || size < 1 || size > 1024)
    throw new RangeError('Chunk size must be 1..1024 cells');
  checkCell(cx);
  checkCell(cz);
  const ox = cx * size, oz = cz * size;
  checkCell(ox);
  checkCell(oz);
  checkCell(ox + size);
  checkCell(oz + size);
  const result: number[] = [];
  for (let z = 0; z <= size; z++)
    for (let x = 0; x <= size; x++)
      result.push(metres(field.sample(ox + x, oz + z)));
  return result;
}
