// Continuous walking over the cell grid. The world stays in cells (terrain,
// tiles and structures are placed on whole cells, and a cell is centred on its
// integer coordinate), but a player stands anywhere: a walker is a square of
// half-width RADIUS that slides along solid cells.
//
// The server runs this for each walk input and the Unity client runs the same
// steps (Packages/com.brooswit.staticvoid/Runtime/StaticVoidWalk.cs) to predict
// its own player. Keep the two identical: same constants, same order of
// operations, IEEE doubles, positions rounded to 1/4096 of a cell after each
// tick, so a prediction made from the same start and inputs lands on exactly
// the position the server stores.

// One input moves the walker for one tick.
export const TICK_MICROS = 50_000n;
export const TICK_SECONDS = 0.05;
// Cells per second at full input: 0.2 cells per tick, well under half a cell,
// so a tick can never pass through a solid cell.
export const SPEED = 4;
export const STEP = SPEED * TICK_SECONDS;
// Half the walker's footprint in cells (the Unity controller's radius is .29).
export const RADIUS = 0.3;
// Input is a world-frame direction (x east, z north) scaled to this length.
// Shorter input walks slower; longer input is normalized to it.
export const INPUT_SCALE = 1000;
// A walker may run at most this far ahead of the server's clock (jitter and
// bunched inputs), and the budget refills slightly faster than real time so a
// client clock a little faster than the server's isn't refused.
export const BUDGET_MICROS = 500_000n;
export const REFILL_PERCENT = 102n;
// Positions are stored on a 1/4096 grid. EDGE is larger than that rounding,
// so an edge left touching a cell boundary never counts as inside the next
// cell, and a walker can slide along a wall it touches.
const GRID = 4096;
const EDGE = 1 / 1024;

export type Solid = (x:number, z:number) => boolean;
export type Point = {x:number, z:number};

/** The cell a position stands in: cells are centred on whole numbers. */
export function cellOf(v:number) { return Math.floor(v + 0.5); }

export function quantize(v:number) { return Math.floor(v * GRID + 0.5) / GRID; }

/** Valid input: whole numbers, not both zero, each within the scale. */
export function validInput(mx:number, mz:number) {
  return Number.isInteger(mx) && Number.isInteger(mz) && (mx !== 0 || mz !== 0) &&
    Math.abs(mx) <= INPUT_SCALE && Math.abs(mz) <= INPUT_SCALE;
}

// Move along one axis. `along` is the moving coordinate, `across` the other;
// solid(a, c) is asked with the moving axis first.
function axis(along:number, across:number, d:number, solid:Solid):number {
  if (d === 0) return along;
  const lo = cellOf(across - RADIUS + EDGE), hi = cellOf(across + RADIUS - EDGE);
  if (d > 0) {
    const from = cellOf(along + RADIUS - EDGE), to = cellOf(along + d + RADIUS - EDGE);
    for (let k = from + 1; k <= to; k++)
      for (let j = lo; j <= hi; j++)
        if (solid(k, j)) return Math.max(along, k - 0.5 - RADIUS);
  } else {
    const from = cellOf(along - RADIUS + EDGE), to = cellOf(along + d - RADIUS + EDGE);
    for (let k = from - 1; k >= to; k--)
      for (let j = lo; j <= hi; j++)
        if (solid(k, j)) return Math.min(along, k + 0.5 + RADIUS);
  }
  return along + d;
}

/** One tick of walking from (x,z) with input (mx,mz): X first, then Z. */
export function slide(x:number, z:number, mx:number, mz:number, solid:Solid):Point {
  const length = Math.sqrt(mx * mx + mz * mz);
  if (length === 0) return {x, z};
  const scale = STEP / Math.max(length, INPUT_SCALE);
  const nx = axis(x, z, mx * scale, solid);
  const nz = axis(z, nx, mz * scale, (a, c) => solid(c, a));
  return {x:quantize(nx), z:quantize(nz)};
}

// Hold until loaded. A solid footprint reaches at most `reach` cells from its
// tile, so only the chunks overlapping the square of that half-width around a
// cell can make it solid. The cell is open only when every one of those chunks
// is loaded and none of them marks it: a chunk that hasn't arrived yet holds
// the walker at its edge, and the next tick after it arrives walks on. The
// server asks with the chunk rows it has, the client with the chunks its
// window holds (StaticVoidWalk.Held, StreamedWorld.IsSolid).
export type Cells = {has(cell:string):boolean};
export function held(x:number, z:number, reach:number, size:number,
    chunk:(cx:number, cz:number) => Cells | undefined):boolean {
  const key = x + ',' + z;
  for (let cx = Math.floor((x - reach) / size); cx <= Math.floor((x + reach) / size); cx++)
    for (let cz = Math.floor((z - reach) / size); cz <= Math.floor((z + reach) / size); cz++) {
      const cells = chunk(cx, cz);
      if (!cells || cells.has(key)) return true;
    }
  return false;
}

/** The time budget after `elapsed` microseconds, before paying for a tick. */
export function refill(allowance:bigint, elapsed:bigint) {
  const more = allowance + (elapsed > 0n ? elapsed * REFILL_PERCENT / 100n : 0n);
  return more > BUDGET_MICROS ? BUDGET_MICROS : more;
}
