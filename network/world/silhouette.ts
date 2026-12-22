// What a building looks like from far away: a few plain boxes in its own
// colours, made from the same blocks it stands on when a player is near. For
// drawing only (horizon.ts has the ground under them). Pure, so it can be tested
// alone.

/** A box in eighths of a cell: its low corner, its high corner, its colour (0xrrggbb). */
export type Box = [x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, rgb: number];
/** What one block fills: its cell, from the level y up, height cells high. slab: a floor, thinner than its cell. */
export type Solid = {x: number, y: number, z: number, height: number, rgb: number, slab?: boolean};

export const UNIT = 8;
const CHUNK = 32;
/** Boxes stop at chunk lines, so a client can leave out the ones over ground it
 * has in full: this is the chunk one of them belongs to. */
export const chunkOf = (lo: number, hi: number) => Math.floor(((lo + hi) / 2 + UNIT / 2) / (CHUNK * UNIT));

const EMPTY = 0, INSIDE = 1, HIDDEN = 2, SEEN = 3;

/** The boxes of a building of whole blocks, `step` cells to a side (1 is every
 * block, 2 a quarter of the columns). What nobody outside can see is left out,
 * or filled in where that makes one box of several: rooms, and the middle of
 * thick walls. `split` keeps boxes inside chunks. */
export function silhouette(solids: readonly Solid[], step = 1, split = true): Box[] {
  if (!solids.length) return [];
  const down = (n: number) => Math.floor(n / step);
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (const s of solids) {
    x0 = Math.min(x0, down(s.x)); x1 = Math.max(x1, down(s.x)); z0 = Math.min(z0, down(s.z)); z1 = Math.max(z1, down(s.z));
    y0 = Math.min(y0, s.y); y1 = Math.max(y1, s.y + s.height - 1);
  }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, d = z1 - z0 + 1, n = w * h * d;
  const at = (x: number, y: number, z: number) => (y * d + z) * w + x;
  // How many cells of each place are filled, and with what most of all.
  const count = new Uint8Array(n), tally = new Map<number, Map<number, number>>(), color = new Int32Array(n);
  for (const s of solids) for (let k = 0; k < s.height; k++) {
    const i = at(down(s.x) - x0, s.y + k - y0, down(s.z) - z0);
    count[i]++;
    if (step === 1) { if (!s.slab || !color[i]) color[i] = s.rgb; continue; }
    let t = tally.get(i);
    if (!t) tally.set(i, t = new Map());
    t.set(s.rgb, (t.get(s.rgb) ?? 0) + (s.slab ? 1 : 4));
  }
  for (const [i, t] of tally) color[i] = [...t].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  // A wall one cell thick fills half of a coarse place, wherever it runs.
  const kind = new Uint8Array(n), least = step * step / 2;
  for (let i = 0; i < n; i++) if (count[i] >= least) kind[i] = HIDDEN;

  // Inside is under a roof and walled on three sides at least (the fourth may be
  // a doorway, which is then drawn shut: a way through, like a gate, stays open).
  const walled = new Uint8Array(n), roofed = new Uint8Array(n);
  const sweep = (from: number, stride: number, length: number) => {
    for (let k = 0, i = from, wall = 0; k < length; k++, i += stride) { walled[i] += wall; if (kind[i] === HIDDEN) wall = 1; }
  };
  for (let y = 0; y < h; y++) {
    for (let z = 0; z < d; z++) { sweep(at(0, y, z), 1, w); sweep(at(w - 1, y, z), -1, w); }
    for (let x = 0; x < w; x++) { sweep(at(x, y, 0), w, d); sweep(at(x, y, d - 1), -w, d); }
  }
  for (let i = n - 1; i >= 0; i--) if (i + w * d < n) roofed[i] = roofed[i + w * d] || kind[i + w * d] === HIDDEN ? 1 : 0;
  for (let i = 0; i < n; i++) if (kind[i] === EMPTY && roofed[i] && walled[i] >= 3) kind[i] = INSIDE;
  // Seen: a side or the top is in the open.
  for (let y = 0; y < h; y++) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) {
    const i = at(x, y, z);
    if (kind[i] !== HIDDEN) continue;
    if (x === 0 || x === w - 1 || z === 0 || z === d - 1 || y === h - 1 || kind[i - 1] === EMPTY || kind[i + 1] === EMPTY ||
        kind[i - w] === EMPTY || kind[i + w] === EMPTY || kind[i + w * d] === EMPTY) kind[i] = SEEN;
  }

  // Grow a box from each place still to be drawn: over its own colour and
  // whatever can't be seen, whichever way takes in the most.
  const done = new Uint8Array(n), out: Box[] = [];
  const size = [w, h, d], low = [x0, y0, z0], stride = [1, w * d, w], lines = split ? CHUNK / step : 0;
  const orders = [[0, 2, 1], [2, 0, 1], [1, 0, 2], [1, 2, 0]];
  const grow = (start: number, from: number[], order: number[]) => {
    const extent = [1, 1, 1], rgb = color[start];
    for (const a of order) {
      const [b, c] = [0, 1, 2].filter(k => k !== a);
      for (;;) {
        const next = from[a] + extent[a];
        if (next >= size[a] || (lines && a !== 1 && (next + low[a]) % lines === 0)) break;
        let fits = true;
        for (let j = 0; fits && j < extent[b]; j++) for (let k = 0; k < extent[c]; k++) {
          const i = start + extent[a] * stride[a] + j * stride[b] + k * stride[c];
          if (kind[i] === EMPTY || (kind[i] === SEEN && color[i] !== rgb)) { fits = false; break; }
        }
        if (!fits) break;
        extent[a]++;
      }
    }
    return extent;
  };
  const each = (start: number, extent: number[], f: (i: number) => void) => {
    for (let y = 0; y < extent[1]; y++) for (let z = 0; z < extent[2]; z++) for (let x = 0; x < extent[0]; x++)
      f(start + x * stride[0] + y * stride[1] + z * stride[2]);
  };
  for (let y = 0; y < h; y++) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) {
    const start = at(x, y, z);
    if (kind[start] !== SEEN || done[start]) continue;
    let best = [1, 1, 1], most = 0;
    for (const order of orders) {
      const extent = grow(start, [x, y, z], order);
      let fresh = 0;
      each(start, extent, i => { if (kind[i] === SEEN && !done[i]) fresh++; });
      if (fresh > most) { most = fresh; best = extent; }
    }
    each(start, best, i => { done[i] = 1; });
    // A cell's middle is its whole coordinate, so its edges are half a cell off.
    const side = (k: number, a: number) => (k + low[a]) * step * UNIT - UNIT / 2;
    out.push([side(x, 0), (y + y0) * UNIT, side(z, 2), side(x + best[0], 0), (y + best[1] + y0) * UNIT, side(z + best[2], 2), color[start]]);
  }
  return out;
}

/** Boxes that meet end to end, with the same section and colour, made one; never over a chunk line. */
export function join(boxes: readonly Box[]): Box[] {
  let list = boxes.map(b => [...b] as Box);
  for (let again = true; again;) {
    again = false;
    for (const a of [1, 0, 2]) {
      const rows = new Map<string, Box[]>();
      for (const b of list) {
        const key = [0, 1, 2].filter(k => k !== a).map(k => b[k] + ',' + b[k + 3]).join() + ',' + b[6] +
          (a === 1 ? '' : ',' + chunkOf(b[a], b[a + 3]));
        const row = rows.get(key);
        if (row) row.push(b); else rows.set(key, [b]);
      }
      list = [];
      for (const row of rows.values()) {
        row.sort((p, q) => p[a] - q[a]);
        let last: Box | undefined;
        for (const b of row) {
          if (last && b[a] <= last[a + 3]) { last[a + 3] = Math.max(last[a + 3], b[a + 3]); again = true; }
          else list.push(last = b);
        }
      }
    }
  }
  return list;
}

/** Boxes as sent: a palette, and seven whole numbers a box, x and z from a corner of the sender's choice. */
export function packBoxes(boxes: readonly Box[], x: number, z: number): {colors: number[], boxes: number[]} {
  const colors: number[] = [], place = new Map<number, number>(), flat: number[] = [];
  for (const b of boxes) {
    let c = place.get(b[6]);
    if (c === undefined) { place.set(b[6], c = colors.length); colors.push(b[6]); }
    flat.push(b[0] - x * UNIT, b[1], b[2] - z * UNIT, b[3] - x * UNIT, b[4], b[5] - z * UNIT, c);
  }
  return {colors, boxes: flat};
}
