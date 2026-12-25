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
export type Point3 = {x:number, z:number, y:number};

// Standing on cubes (towers). Cells are cubes, one unit on every axis, and y
// is the height of the walker's feet in cells. A walker is BODY cells tall
// (about two cubes) and steps up or down at most STEP_UP / STEP_DOWN between
// cells; anything taller is a wall and anything lower is an edge. It goes off
// one with ground within a cube below, and stops at a deeper one unless it
// ducks (STEP_OFF below). A ramp rises one cell over its own cell, so stairs
// are ramps.
export const BODY = 1.8;
export const STEP_UP = 0.35;
export const STEP_DOWN = 0.35;
// A floor object is a slab this thick just under its cube's bottom.
export const SLAB = 0.25;
// The part of a cell's column one object fills, from lo up to hi. A ramp's
// top runs from lo at its low edge to lo + 1 at the edge it faces (dx, dz);
// (x, z) is its cell. climb: the block's climbable faces (climbFaces), if any.
// lip: a ledge that sticks out of some of the block's faces, LIP past them, from
// lo to hi. beam: instead of the whole cell the object fills only a beam through
// its middle, BEAM to either side, with an arm to the cell's edge for each of ways.
// Faces and ways are bits as climb's are.
export type Span = {lo:number, hi:number, ramp?:{x:number, z:number, dx:number, dz:number}, climb?:number,
  lip?:{faces:number, lo:number, hi:number}, beam?:number};
// A cell inside a tower: the height of its ground and the spans over it, in
// payload order. undefined: a cell of open terrain, walked as before.
export type Column = {base:number, spans:Span[]} | undefined;
export type Columns = ((x:number, z:number) => Column) & {ground?: (x:number, z:number) => number | undefined};
// A terrain-relative walker's y is over the actual ground at its centre,
// not over the base of any neighbouring constructed column. The optional
// provider uses the same triangle interpolation as the drawn surface.
// Old callers with no terrain provider retain their previous reference.
const ground = (columns:Columns, x:number, z:number, fallback:number) => columns.ground?.(x,z) ?? fallback;
const shiftAt = (columns:Columns, x:number, z:number, centre:Column, col:Column) =>
  centre ? 0 : col ? -ground(columns,x,z,col.base) : 0;
const groundAt = (columns:Columns, x:number, z:number, centre:Column, col:Column, shift:number) =>
  col ? col.base + shift : centre ? ground(columns,x,z,centre.base) : 0;

const clamp = (v:number, lo:number, hi:number) => v < lo ? lo : v > hi ? hi : v;

// Things narrower than a cell. A cell is a wall or a floor as a whole, but for
// ledges that stick out of a wall and beams through the middle of a cell. They
// are where they are drawn: a body stops at them, stands on them and has its head
// under them by its own footprint, beside whatever the cells do.
/** How far a ledge sticks out of its wall. Whoever walks down the middle of the
 * next cell passes it, and so does a body between two of them in a gap one cell wide. */
export const LIP = 0.2;
/** Half the width of a beam. */
export const BEAM = 0.15;
// One such thing, in the frame of whoever asks: the ground it covers and its
// height. lip: the face of its wall it is on, as DIRS; 0 a beam. (k, j): its block's cell.
type Box = {x0:number, x1:number, z0:number, z1:number, lo:number, hi:number, lip:number, k:number, j:number};
const NO_BOXES:Box[] = [];
// The boxes of a beam, or of what sticks out of a block, in the cell (k, j).
function parts(s:Span, k:number, j:number, shift:number, add:(b:Box) => void) {
  if (s.beam !== undefined) {
    const lo = s.lo + shift, hi = quantize(s.hi + shift);
    if (s.beam & 3 || !(s.beam & 12)) add({x0:k - (s.beam & 2 ? 0.5 : BEAM), x1:k + (s.beam & 1 ? 0.5 : BEAM), z0:j - BEAM, z1:j + BEAM, lo, hi, lip:0, k, j});
    if (s.beam & 12) add({x0:k - BEAM, x1:k + BEAM, z0:j - (s.beam & 8 ? 0.5 : BEAM), z1:j + (s.beam & 4 ? 0.5 : BEAM), lo, hi, lip:0, k, j});
  } else if (s.lip) {
    // Two that meet at a corner of the block fill the corner too.
    const {faces} = s.lip, lo = s.lip.lo + shift, hi = quantize(s.lip.hi + shift);
    const w = faces & 2 ? LIP : 0, e = faces & 1 ? LIP : 0, b = faces & 8 ? LIP : 0, n = faces & 4 ? LIP : 0;
    if (e) add({x0:k + 0.5, x1:k + 0.5 + LIP, z0:j - 0.5 - b, z1:j + 0.5 + n, lo, hi, lip:1, k, j});
    if (w) add({x0:k - 0.5 - LIP, x1:k - 0.5, z0:j - 0.5 - b, z1:j + 0.5 + n, lo, hi, lip:2, k, j});
    if (n) add({x0:k - 0.5 - w, x1:k + 0.5 + e, z0:j + 0.5, z1:j + 0.5 + LIP, lo, hi, lip:3, k, j});
    if (b) add({x0:k - 0.5 - w, x1:k + 0.5 + e, z0:j - 0.5 - LIP, z1:j - 0.5, lo, hi, lip:4, k, j});
  }
}
/** Whether what fills span s of the cell (k, j) is at a point, for what flies
 * and what is aimed at: a beam only where its wood is, and a block with what
 * sticks out of it over its neighbours. */
export function fills(s:Span, k:number, j:number, x:number, y:number, z:number):boolean {
  if (s.beam === undefined && cellOf(x) === k && cellOf(z) === j && y >= s.lo && y < topOf(s, x, z)) return true;
  if (s.beam === undefined && !s.lip) return false;
  let at = false;
  parts(s, k, j, 0, b => { at ||= x >= b.x0 && x < b.x1 && z >= b.z0 && z < b.z1 && y >= b.lo && y < b.hi; });
  return at;
}
// All that reach into this much ground. centre: whether the asker counts heights as a tower does.
function boxes(columns:Columns, centre:boolean, x0:number, x1:number, z0:number, z1:number, ox:number, oz:number):Box[] {
  let out = NO_BOXES;
  const add = (b:Box) => {
    if (b.x0 >= x1 || b.x1 <= x0 || b.z0 >= z1 || b.z1 <= z0) return;
    if (out === NO_BOXES) out = [];
    out.push(b);
  };
  for (let k = cellOf(x0 - LIP); k <= cellOf(x1 + LIP); k++) for (let j = cellOf(z0 - LIP); j <= cellOf(z1 + LIP); j++) {
    const col = columns(k, j);
    if (col) for (const s of col.spans) if (s.beam !== undefined || s.lip) parts(s, k, j, centre ? 0 : -ground(columns,ox,oz,col.base), add);
  }
  return out;
}
// Those in the footprint of a body at (x, z), in its own frame.
const beside = (columns:Columns, x:number, z:number, centre = !!columns(cellOf(x), cellOf(z)), ox=x, oz=z) =>
  boxes(columns, centre, x - RADIUS + EDGE, x + RADIUS - EDGE, z - RADIUS + EDGE, z + RADIUS - EDGE, ox, oz);
// How far a body at (x, z), feet at f, gets toward `to` on one axis before one of
// them with its top over f + step is in its way.
function clip(columns:Columns, x:number, z:number, f:number, h:number, step:number, to:number, along:'x' | 'z') {
  const from = along === 'x' ? x : z;
  if (to === from) return to;
  const a0 = Math.min(from, to) - RADIUS + EDGE, a1 = Math.max(from, to) + RADIUS - EDGE, across = along === 'x' ? z : x;
  const c0 = across - RADIUS + EDGE, c1 = across + RADIUS - EDGE, centre = !!columns(cellOf(x), cellOf(z));
  for (const b of along === 'x' ? boxes(columns, centre, a0, a1, c0, c1, x, z) : boxes(columns, centre, c0, c1, a0, a1, x, z)) {
    if (b.lo >= f + h || b.hi <= f + step) continue;
    const lo = along === 'x' ? b.x0 : b.z0, hi = along === 'x' ? b.x1 : b.z1;
    // Not what it is in already.
    if (to > from) { if (lo >= from + RADIUS - EDGE) to = Math.max(from, Math.min(to, lo - RADIUS)); }
    else if (hi <= from - RADIUS + EDGE) to = Math.min(from, Math.max(to, hi + RADIUS));
  }
  return to;
}

/** The top of a span at a point of its cell. */
export function topOf(s:Span, px:number, pz:number) {
  if (!s.ramp) return s.hi;
  const u = (px - s.ramp.x) * s.ramp.dx + (pz - s.ramp.z) * s.ramp.dz;
  return s.lo + clamp(u + 0.5, 0, 1);
}

// Where a walker whose feet are at f stands in a column, at a point of that
// column: the highest top (the ground first, then spans in order) within a
// step of f, if the body fits above it. -2: nowhere; -1: the ground; else the
// span's index. Ties keep the earlier surface. on: the ledges and beams there,
// in the column's frame: -3 is one of them.
export function footing(col:{base:number, spans:Span[]}, f:number, px:number, pz:number, h = BODY, on:readonly {hi:number}[] = NO_BOXES):{at:number, top:number} {
  let at = -2, top = 0;
  const near = (t:number) => t <= f + STEP_UP && t >= f - STEP_DOWN;
  if (near(col.base)) { at = -1; top = col.base; }
  for (let i = 0; i < col.spans.length; i++) {
    if (col.spans[i].beam !== undefined) continue;
    const t = topOf(col.spans[i], px, pz);
    if (near(t) && (at === -2 || t > top)) { at = i; top = t; }
  }
  for (const {hi} of on) if (near(hi) && (at === -2 || hi > top)) { at = -3; top = hi; }
  if (at === -2) return {at, top};
  for (let i = 0; i < col.spans.length; i++) {
    const s = col.spans[i];
    // A ramp fills its column up to its slope at this point, not to its hi.
    if (i !== at && s.beam === undefined && s.lo < top + h && topOf(s, px, pz) > top) return {at:-2, top:0};
  }
  return {at, top};
}

// Whether a walker at (px, pz) with feet at f may step into cell (k, j):
// tested at the point of that cell nearest the walker, from the height the
// walker's own surface has toward it (so a ramp runs on into the next ramp).
function fits(columns:Columns, px:number, pz:number, f:number, k:number, j:number, h = BODY) {
  const target = columns(k, j);
  const ck = cellOf(px), cj = cellOf(pz);
  const here = columns(ck, cj);
  // On open terrain f is over the ground: 0 but for a body still held by an edge beside it.
  const floor = here ? ground(columns,px,pz,here.base) : 0;
  if (!target) return f <= floor + STEP_UP && f >= floor - STEP_DOWN;
  const tx = clamp(px, k - 0.5, k + 0.5), tz = clamp(pz, j - 0.5, j + 0.5);
  let ref = ground(columns,px,pz,target.base) + f, only = true;
  if (here) {
    ref = f;
    const on = footing(here, f, px, pz, h);
    // What sticks out over the edge it comes to holds nobody up who isn't on it already.
    only = on.at !== -2;
    if (on.at >= 0 && here.spans[on.at].ramp)
      ref = topOf(here.spans[on.at], clamp(tx, ck - 0.5, ck + 0.5), clamp(tz, cj - 0.5, cj + 0.5));
  }
  const on = beside(columns, tx, tz, true);
  return footing(target, ref, tx, tz, h, only && on.length ? on.filter(b => !b.lip) : on).at !== -2;
}

/** Where a walker at (x, z) really stands: y if it fits there, else the
 * column's lowest footing (a jump, a resume or a cardinal step may leave a
 * stale height), or the slope of the ramp it is in; 0 on open terrain. The server and the client both reseat
 * before walking or drawing a walker. */
export function reseat(columns:Columns, x:number, z:number, y:number, h = BODY) {
  const col = columns(cellOf(x), cellOf(z));
  if (!col) return 0;
  if (footing(col, y, x, z, h, beside(columns, x, z)).at !== -2) return y;
  const low = footing(col, col.base, x, z, h);
  if (low.at !== -2) return quantize(low.top);
  // Inside a ramp, however it got there, there is nowhere to go: up onto its slope.
  for (const s of col.spans) if (s.ramp && s.lo <= y) {
    const on = footing(col, topOf(s, x, z), x, z, h);
    if (on.at !== -2 && on.top > y) return quantize(on.top);
  }
  return y;
}

/** Where a body at rest at height y really is: there while anything under its
 * footprint holds it, as after a landing half over a floor's edge, else
 * reseated. Everybody who asks about a standing walker goes by this. */
export function stand(columns:Columns, x:number, z:number, y:number, h = BODY) {
  const near = around(columns, x, z, y, h);
  return near.hit || near.floor < y - STEP_DOWN ? reseat(columns, x, z, y, h) : y;
}

/** Whether nothing under its footprint holds a body at rest at height y any more:
 * it falls from there. Not one that something is in the way of, nor one that only
 * has a small step down under it. For the moment a floor goes: a height that is out
 * of date for any other reason is stand's. */
export function unheld(columns:Columns, x:number, z:number, y:number, h = BODY) {
  const near = around(columns, x, z, y, h);
  return !near.hit && near.floor < y - STEP_DOWN;
}

/** Every height a body can stand at in a tower column, at a point of it,
 * lowest first: the ground or a span's top with headroom over it. For
 * placing things on tower floors (an NPC spawn) the way walkers stand. */
export function floors(col:{base:number, spans:Span[]}, px:number, pz:number):number[] {
  const out:number[] = [];
  for (const t of [col.base, ...col.spans.filter(s => s.beam === undefined).map(s => topOf(s, px, pz))]) {
    const on = footing(col, t, px, pz);
    if (on.at !== -2 && on.top === t && !out.includes(t)) out.push(t);
  }
  return out.sort((a, b) => a - b);
}

/** The height a walker stands at after moving from (fromX, fromZ) with feet
 * at f to (x, z): 0 on open terrain, where f counts from the ground. */
export function settle(columns:Columns, fromX:number, fromZ:number, f:number, x:number, z:number, h = BODY) {
  const col = columns(cellOf(x), cellOf(z));
  if (!col) return 0;
  const ref = columns(cellOf(fromX), cellOf(fromZ)) ? f : ground(columns,fromX,fromZ,col.base) + f;
  const on = footing(col, ref, x, z, h, beside(columns, x, z));
  // Onto a ramp and up it in one step: the height it came onto it at first (climb goes X first).
  if (on.at === -2 && x !== fromX && z !== fromZ && sided(columns, x, z, ref, h)) {
    const by = settle(columns, fromX, fromZ, f, x, fromZ, h), next = columns(cellOf(x), cellOf(fromZ)) ? by : ground(columns,x,fromZ,col.base) + by;
    const up = footing(col, next, x, z, h, beside(columns, x, z));
    if (up.at !== -2) return quantize(up.top);
  }
  return quantize(on.at === -2 ? ref : on.top);
}

// Whether what stands in a cell is out of a step's reach there for feet at f, as that column counts them. The slope of a
// ramp is a wall there, though its foot, which is in the same cell, is not; and so is the side of anything else
// a body leans over by now, as one does that came down past its corner. In the air (step 0) it can't step up at all.
function sided(columns:Columns, x:number, z:number, f:number, h:number, step = STEP_UP) {
  const col = columns(cellOf(x), cellOf(z));
  return !!col && col.spans.some(s => s.beam === undefined && s.lo < f + h && topOf(s, x, z) > f + (s.ramp ? STEP_UP : step)) &&
    (!step || footing(col, f, x, z, h, beside(columns, x, z)).at === -2);
}

// How far a walker gets along one axis before the side of a ramp, or of what it leans over, bars its centre. A cell is asked for its room
// where a body first leans over it, which may be a ramp's foot: from there it could go on up beside the ramp and then in under its slope.
function flanks(columns:Columns, x:number, z:number, f:number, nx:number, nz:number, h:number, along:'x' | 'z', step = STEP_UP) {
  // By where rounding leaves it: that may be over the line into a cell it stops short of.
  nx = quantize(nx); nz = quantize(nz);
  const k = cellOf(nx), j = cellOf(nz), to = along === 'x' ? nx : nz;
  if ((k === cellOf(x) && j === cellOf(z)) || !sided(columns, nx, nz, reframe(columns, x, z, nx, nz, f), h, step)) return to;
  const from = along === 'x' ? x : z, c = along === 'x' ? k : j;
  return to > from ? Math.max(from, c - 0.5 - EDGE) : Math.min(from, c + 0.5);
}

// Whether span s of the cell (k, j) comes down onto a body leaning over it from (x, z), feet at f in its own frame: its
// underside is between the feet and the head. What stands on something else has none.
function lowers(columns:Columns, x:number, z:number, f:number, h:number, k:number, j:number, col:NonNullable<Column>, s:Span) {
  if (s.beam !== undefined || col.spans.some(o => o.beam === undefined && o.lo < s.lo && o.hi >= s.lo)) return false;
  if (k < cellOf(x - RADIUS + EDGE) || k > cellOf(x + RADIUS - EDGE) || j < cellOf(z - RADIUS + EDGE) || j > cellOf(z + RADIUS - EDGE)) return false;
  const lo = s.lo + shiftAt(columns, x, z, columns(cellOf(x), cellOf(z)), col);
  return lo > f && lo < f + h;
}

// Whether a body at (x, z), going along, is on its way in to the cell (k, j), and can stand in there: a door may be lower
// than the land outside. A cell beside the way it goes is part of one only with a column between them.
function enters(columns:Columns, x:number, z:number, f:number, h:number, k:number, j:number, col:NonNullable<Column>, along:'x' | 'z') {
  const ck = cellOf(x), cj = cellOf(z);
  return !!(along === 'x' ? columns(k, cj) : columns(ck, j)) &&
    footing(col, f - shiftAt(columns, x, z, columns(ck, cj), col), clamp(x, k - 0.5, k + 0.5), clamp(z, j - 0.5, j + 0.5), h).at !== -2;
}

// How far a walker gets along one axis over open land before the land it goes up takes the room under something it leans
// over. A cell is asked for its room where a body first leans over it, and further up its head may be in what hangs
// there. Never kept in: what it is in already doesn't hold it, nor what it leaves straight behind it, and out of a door
// it goes on in or back. air: its feet aren't on the land, though a jump's first tick goes up with it, and it may come
// up to them.
function bows(columns:Columns, x:number, z:number, f:number, nx:number, nz:number, h:number, along:'x' | 'z', air = false) {
  const to = along === 'x' ? nx : nz, from = along === 'x' ? x : z;
  nx = quantize(nx); nz = quantize(nz);
  const ck = cellOf(nx), cj = cellOf(nz);
  if (to === from || columns(ck, cj)) return to;
  const centre = columns(cellOf(x), cellOf(z)), at = reframe(columns, x, z, nx, nz, f);
  const feet = air ? Math.max(at, 0) : at <= STEP_UP && at >= -STEP_DOWN ? 0 : at;
  let low = false;
  under(nx, nz, (k, j) => {
    const col = columns(k, j);
    if (low || !col || (along === 'x' ? j === cj && (to > from ? k < ck : k > ck) : k === ck && (to > from ? j < cj : j > cj))) return;
    const over = col.spans.filter(s => lowers(columns, nx, nz, feet, h, k, j, col, s));
    if (!over.length || enters(columns, nx, nz, feet, h, k, j, col, along)) return;
    const up = feet - shiftAt(columns, nx, nz, undefined, col) > f - shiftAt(columns, x, z, centre, col);
    low = up && over.some(s => !lowers(columns, x, z, f, h, k, j, col, s)) ||
      enters(columns, x, z, f, h, k, j, col, 'x') || enters(columns, x, z, f, h, k, j, col, 'z');
  });
  return low ? from : to;
}

/** The cell a position stands in: cells are centred on whole numbers. */
export function cellOf(v:number) { return Math.floor(v + 0.5); }

// Steep ground. A game may set how steep its ground can be before nobody can
// stand on it (pack.ts terrain.steep, a rise over a run); without one there are
// no Slopes and everything here walks as before. A walker is always in the cell
// under its centre, so that is what the rule goes by: its footprint may lean
// over a slope as it leans over nothing else, and never wedges on one.
// Between two cells where either is steep, a walker never goes up: walking or
// in the air, so a jump gains nothing on a slope either. Standing on a steep
// cell it slides down it, whatever it is doing: input only steers, half as
// strongly, and it can't jump until it is off. A steep cell with nothing lower
// beside it is a slope's foot and holds it; where ground was levelled up to a
// bank, that is the way along the bank, so it is walked like the level ground
// it is as high as. The ground of a tower or a town, and a stump, is level and
// has its own surfaces, so it is never steep.
/** The ground at a cell: its height, and whether it is too steep to stand on.
 * undefined: not known (its chunk isn't loaded, which holds a walker anyway). */
export type Grade = {y:number, steep:boolean} | undefined;
export type Slopes = (x:number, z:number) => Grade;
const FLAT:Columns = () => undefined;

/** Whether a cell is open ground too steep to stand on. */
export function sheer(slopes:Slopes, columns:Columns, k:number, j:number) {
  return !!slopes(k, j)?.steep && !columns(k, j);
}

/** The way a steep cell slides, as a unit direction: toward the lower
 * neighbours it could go to, the further down the more. undefined: this cell
 * holds a walker, being level enough, a slope's foot or the bottom of a pit. */
export function downhill(slopes:Slopes, columns:Columns, solid:Solid, k:number, j:number):{x:number, z:number} | undefined {
  if (!sheer(slopes, columns, k, j)) return undefined;
  const y = slopes(k, j)!.y;
  const drop = (a:number, b:number) => {
    const g = slopes(a, b);
    return g && g.y < y && !solid(a, b) && fits(columns, k, j, 0, a, b) ? y - g.y : 0;
  };
  const e = drop(k + 1, j), w = drop(k - 1, j), n = drop(k, j + 1), s = drop(k, j - 1);
  const dx = e >= w ? e : -w, dz = n >= s ? n : -s;
  const length = Math.sqrt(dx * dx + dz * dz);
  return length === 0 ? undefined : {x:dx / length, z:dz / length};
}

/** Whether a slope keeps a walker in one cell, feet at f, out of the next. */
export function bars(slopes:Slopes, columns:Columns, solid:Solid, f:number, k:number, j:number, k2:number, j2:number) {
  if (k === k2 && j === j2) return false;
  const a = slopes(k, j), b = slopes(k2, j2);
  if (!a || !b || (!a.steep && !b.steep)) return false;
  const on = columns(k, j), from = !!a.steep && !on;
  if (!from && !(b.steep && !columns(k2, j2))) return false;
  if (b.y <= (on ? Math.max(a.y, f) : a.y)) return false;
  // Out of a pit, with no way on that isn't up, it may climb any way it can.
  const out = (c:number, d:number) => { const g = slopes(c, d); return !!g && g.y <= a.y && !solid(c, d) && fits(columns, k, j, 0, c, d); };
  return !from || out(k + 1, j) || out(k - 1, j) || out(k, j + 1) || out(k, j - 1);
}

// How far a walker gets along one axis before a slope bars its centre. x and z
// are the ends of that move; along says which of them it is on.
function reach(slopes:Slopes, columns:Columns, solid:Solid, f:number, x:number, z:number, nx:number, nz:number, along:'x' | 'z') {
  const k = cellOf(nx), j = cellOf(nz), to = along === 'x' ? nx : nz;
  if (!bars(slopes, columns, solid, f, cellOf(x), cellOf(z), k, j)) return to;
  const from = along === 'x' ? x : z, c = along === 'x' ? k : j;
  return to > from ? Math.max(from, c - 0.5 - EDGE) : Math.min(from, c + 0.5);
}

// Half a step from v toward the middle of its cell.
function inward(v:number) {
  const c = cellOf(v), s = STEP / 2;
  return c > v ? Math.min(c, v + s) : Math.max(c, v - s);
}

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
  const next = climb(x, z, 0, mx, mz, solid);
  return {x:next.x, z:next.z};
}

/** One tick of walking that also stands on cubes: y is the walker's feet (0
 * on open terrain), and a cell it can't step onto counts as solid. On open
 * terrain alone it moves exactly as slide(). With slopes, ground too steep to
 * stand on is only gone down, and slides whoever is on it. act: given by
 * move() alone, for a walker that may go off an edge (STEP_OFF); it is then
 * left at its own height where nothing is in a step of it. */
export function climb(x:number, z:number, y:number, mx:number, mz:number, solid:Solid, columns?:Columns, h = BODY, step = STEP, slopes?:Slopes, act?:number):Point3 {
  const length = Math.sqrt(mx * mx + mz * mz);
  const down = slopes && downhill(slopes, columns ?? FLAT, solid, cellOf(x), cellOf(z));
  if (length === 0 && !down) return {x, z, y};
  let scale = step / Math.max(length, INPUT_SCALE), dx = mx * scale, dz = mz * scale;
  if (down) {
    // Always a whole step, so it is never further than a walk.
    scale = STEP / 2 / Math.max(length, INPUT_SCALE);
    dx = down.x * STEP + mx * scale; dz = down.z * STEP + mz * scale;
    const slid = STEP / Math.sqrt(dx * dx + dz * dz);
    dx *= slid; dz *= slid;
  }
  const shut = (columns:Columns, px:number, pz:number, f:number, k:number, j:number) =>
    solid(k, j) || !(fits(columns, px, pz, f, k, j, h) || (act !== undefined && leaves(columns, px, pz, f, k, j, h, act)));
  const xs:Solid = columns ? (k, j) => shut(columns, x, z, y, k, j) : solid;
  let nx = axis(x, z, dx, xs);
  if (columns) nx = clip(columns, x, z, y, h, STEP_UP, nx, 'x');
  if (columns) nx = flanks(columns, x, z, y, nx, z, h, 'x');
  if (slopes) nx = reach(slopes, columns ?? FLAT, solid, y, x, z, nx, z, 'x');
  if (columns) nx = bows(columns, x, z, y, nx, z, h, 'x');
  // Its feet as the column it is in by now counts them.
  const f = columns ? reframe(columns, x, z, nx, z, y) : y;
  const zs:Solid = columns ? (a, c) => shut(columns, nx, z, f, c, a) : (a, c) => solid(c, a);
  let nz = axis(z, nx, dz, zs);
  if (columns) nz = clip(columns, nx, z, f, h, STEP_UP, nz, 'z');
  if (columns) nz = flanks(columns, nx, z, f, nx, nz, h, 'z');
  if (slopes) nz = reach(slopes, columns ?? FLAT, solid, f, nx, z, nx, nz, 'z');
  if (columns) nz = bows(columns, nx, z, f, nx, nz, h, 'z');
  let qx = quantize(nx), qz = quantize(nz);
  // Sliding, but caught on the corner of something beside the way down: in toward the middle of the cell, clear of it.
  if (down && qx === x && qz === z) { qx = quantize(inward(x)); qz = quantize(inward(z)); }
  if (!columns) return {x:qx, z:qz, y};
  if (act !== undefined && !columns(cellOf(qx), cellOf(qz))) {
    const over = reframe(columns, x, z, qx, qz, y);
    return {x:qx, z:qz, y:over <= STEP_UP && over >= -STEP_DOWN ? 0 : over};
  }
  return {x:qx, z:qz, y:settle(columns, x, z, y, qx, qz, h)};
}

// Jumping and crouching. A walker is a Walker: where it stands, its feet y,
// its vertical speed vy in cells per second (0 standing) and whether it is
// crouched. Each tick takes an input (mx, mz may both be 0) and act bits:
// JUMP on the tick the jump is pressed, DUCK while crouch is held.
// Crouching is for the ground. DUCK crouches a walker that stands, and in the air
// it changes neither its height nor its speed: all it says there is that the hands
// take hold of nothing. Whoever leaves the ground crouched stands up at once, or
// as soon as there is room: until then it stays low, so nobody ends up inside a
// ceiling. Landing with DUCK held, it is crouched at once.
export const JUMP = 1;
export const DUCK = 2;
// vy is 0 exactly while standing on a surface. A tick in the air takes
// GRAVITY * TICK_SECONDS (exactly 1) off vy, then moves the feet
// by vy * TICK_SECONDS. A jump starts at JUMP_SPEED, so the feet rise
// 0.05 * (6.5 + 5.5 + ... + 0.5) = 1.225 cells: over one cube, not two.
export const GRAVITY = 20;
export const JUMP_SPEED = 7.5;
/** The same for whoever is springy (Ways): twice as high. */
export const SPRINGY_SPEED = 10.5;
// The fastest fall (cells per second): a cube a tick.
export const FALL_SPEED = -20;
// Crouched, a walker is one cube tall (with room) and walks at half speed.
export const CROUCH = 0.9;
export const CROUCH_STEP = STEP / 2;
/** How tall a walker is now: BODY standing, CROUCH crouched. Its collider, its
 * eye and what an arrow can hit of it all go by this. */
export const heightOf = (m:{crouch:boolean}) => m.crouch ? CROUCH : BODY;
// wallran: the ticks of wallrunning used since this walker last stood on
// stable ground (below); none is 0. kick: what a walljump goes by (below).
// ride: whether it runs or slides on a wall, which, and its leaps, or slides on
// the ground (rideOf below).
// feathered: the ticks of feathering used, as wallran (below).
// pace and way: how fast it sprints, or crouched slides, and where to (below).
// speed and course: how fast and where to its last tick took it on its feet (moved).
export type Walker = {x:number, z:number, y:number, vy:number, crouch:boolean, grip?:number, wallran?:number, kick?:number, ride?:number, feathered?:number, pace?:number, way?:number, speed?:number, course?:number};

// Mantling. HOLD is set on every tick jump is held. In the air, holding jump
// while pushing into a wall pulls the walker up onto a ledge at most
// MANTLE_REACH above its feet, if its hands are free (no drawn weapon) and
// the body fits on the ledge and on the way up: with a jump's 1.225 that
// makes three cubes reachable and four not. One the hands could hold and hang from
// instead (below) they catch, and it hangs there; any other it goes up at once, by
// the same jump held. grip says what the hands do:
// 0 nothing, 1 to 4 mantling toward +x, -x, +z, -z (DIRS), SPENT after a
// mantle that couldn't finish, so a walker mantles once per time in the air,
// and CLIMB + 1 to 4 climbing a tagged face (below).
// A mantle rises at MANTLE_SPEED to the ledge, then moves onto it at walking
// speed, and it ignores movement input until it stands. The hands stay
// required the whole way: if they become busy mid-mantle the walker lets go
// and falls, spent, until it lands.
export const HOLD = 4;
export const MANTLE_REACH = 2;
export const MANTLE_SPEED = 5;
export const SPENT = 5;
const DIRS = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];

// Climbing tagged faces. A block's catalog definition may tag some of its
// sides climbable (a ladder, vines, a brick face): Span.climb has bit 1 for
// its face toward +x, 2 toward -x, 4 toward +z, 8 toward -z. Pushing into
// such a face with jump held (HOLD) and free hands climbs it, on the ground or
// in the air: grip CLIMB + d (6 to 9, d as DIRS, toward the face). The walker
// rises at CLIMB_SPEED while the tagged surface goes on, and stops a cube
// under its top or at a ceiling over its own footprint. Once a ledge is
// within MANTLE_REACH and the body fits on it (the mantle's own headroom
// checks), the climb tops out as a mantle toward the face. Pushing any other
// way, ducking or busy hands let go: the walker falls, spent, until it lands.
// So does releasing jump, but the hands stay on the face for LOOSE more ticks,
// still, whatever else is asked: long enough to press jump again, which leaps
// off it (springs, below). Untagged walls are only mantled, as before.
export const CLIMB = SPENT;
export const CLIMB_SPEED = 3;
/** The ticks a climber keeps its hold after letting go of jump. grip has those
 * it has left on top of what it holds, LEFT for each. */
export const LOOSE = 4;
export const LEFT = 16;
/** What the hands are on, whether or not they are about to let go of it: a
 * grip from 0 to STEPPED. */
export function handsOn(grip:number) { return grip % LEFT; }
/** Climbing a tagged face (grip CLIMB + 1 to CLIMB + 4, and any LEFT). */
export function climbing(grip:number) { return handsOn(grip) > CLIMB && handsOn(grip) <= CLIMB + 4; }

// Hanging from a ledge. Falling past a ledge in reach of the hands, in any
// direction the walker touches a wall, catches it if the hands are free, the
// walker isn't ducking (DUCK held, though it doesn't crouch), the ledge has HAND_ROOM over it and the body fits
// hanging below it, feet HANG_REACH under the ledge and clear of any floor:
// grip HANG + d (10 to 13, d as DIRS, toward the ledge). A jump's hands reach
// 1.225 + 2 over the floor, so a three-cube ledge can be caught and a four not.
// Jump held through the catch does nothing there: only a press made while
// hanging does (JUMP), and with nothing to push off from (below) it pulls the
// walker up at MANTLE_SPEED for as long as it is held; releasing it
// before the feet reach the ledge lowers it back to the hang (a peek). Feet
// at the ledge with room to stand on it commit: the walker moves onto it as a
// mantle does. With no room on top the pull stops a cube under the ledge (or
// with the head under a ceiling) and only peeks. Ducking lets go, as busy
// hands do: the walker falls, spent, and catches nothing until it lands.
// Climbing a tagged face to a ledge with room to hang enters the same hang,
// so a ladder's top needs that press too. A hang with no room under it
// (feet a step off the floor) isn't one: a short climb tops out as a mantle.
// Ducking off an edge with hands free lowers the walker into the same hang
// (lower() below), still crouched, and the duck it began with doesn't let go:
// only a new press does, whatever room there is to stand up in. Hanging
// crouched says that this duck is still held; let go of under something too low
// to stand up beneath, it stays crouched until it is clear of that, with LEFT
// on top of its grip.
export const HANG = CLIMB + 4;
export const HANG_REACH = 2;
export const HAND_ROOM = 0.5;
/** Hanging from a ledge, still or pulling up (grip HANG + 1 to HANG + 4, and any LEFT). */
export function hanging(grip:number) { return handsOn(grip) > HANG && handsOn(grip) <= HANG + 4; }
// Going off an edge. A walker walks or sprints off one where every cell its
// front reaches has a surface at most STEP_OFF, a cube, under its feet, and
// stops at any other, or with DUCK held goes off that too. Nothing puts it
// down there: it keeps its height while anything under its footprint holds it,
// then falls like anybody in the air. Heights are the surfaces' own, as cubes
// and terrain have them, whatever kind of ground is on either side, and a cell
// that isn't loaded is solid, not a drop.
// After a small drop its grip is STEPPED until it lands: it isn't a leap. The
// hands catch no ledge, it runs on no wall, and the stop still holds, by what
// it is coming down on: it isn't carried past a narrow landing over a drop of
// more than STEP_OFF from there, DUCK held or not. Jumping is no part of this.
export const STEP_OFF = 1;
export const STEPPED = HANG + 5;
// Letting go of a ledge. Ducking drops from a hang, and the hands are free to
// catch the next ledge the walker falls, slides or wallruns past, whether or not
// that duck is still held; a duck begun in the air passes them all, as ever. They
// never go back on the ledge just let go: not before they are under it, or it is
// out of reach. grip is DROPPED + LEFT * n until then: n % 5 is the way to that
// ledge (as DIRS, 0 once cleared), and n is 5 more while the duck it dropped
// with is held. On the way down the hands also reach in to a ledge that is LIP
// further back than the one let go, and take one it would land on hugging the wall. A ledge caught with that duck is held on to until a new one:
// grip has KEPT on top. Busy hands and a ledge that is gone still leave them
// spent until it lands.
// A hang gives back all that standing on stable ground does: wallrun and feather
// time, and the count of leaps.
export const DROPPED = STEPPED + 1;
export const KEPT = 2 * LEFT;
// Hanging under a beam (sling() below). Falling with the hands past the underside
// of a beam over its middle, a character with free hands takes it from below: the
// feet hang BEAM_HANG under it, a tenth of a cell more than it is tall, so its head
// passes beneath. grip has SLUNG on top of HANG + 1 or HANG + 3, the way the beam
// runs. It goes along like a ledge, on into the next beam that meets this one at the
// same height and round the corners of one with arms that way, and at the end onto a
// ledge there within reach. There is nothing to push off from or pull up onto: a duck
// lets go, like any hang's.
export const SLUNG = 4 * LEFT;
export const BEAM_HANG = BODY + 0.1;
/** How far off a beam's middle line the hands still take it. */
export const BEAM_REACH = 0.5;
/** Hanging under a beam. */
export function slung(grip:number) { return hanging(grip) && grip >= SLUNG; }
/** Whether one that hangs with this grip holds on whatever duck it has down: the
 * one it came to the ledge with. */
export function keeping(grip:number, crouch?:boolean) { return hanging(grip) && (grip % SLUNG >= KEPT || !!crouch && grip % SLUNG < LEFT); }
/** The act bits that let go of a hang, tick by tick, by a new duck each time. */
export function letGo(w:{grip?:number, crouch?:boolean}) { const grip = w.grip ?? 0; return hanging(grip) && !keeping(grip, w.crouch) ? DUCK : 0; }
/** Off a ledge it let go by ducking, which it hasn't cleared or not with that duck still held. */
export function dropping(grip:number) { return handsOn(grip) === DROPPED; }
// Going along a ledge (shimmy() below). Hanging still, input along the ledge
// takes the walker that way at SHIMMY_SPEED, hands HAND either side of its
// middle, as far as the ledge goes on at that height with room for the body
// under it: round an outside corner where the same block can be held from its
// next side, and at an inside one onto the ledge of the wall it comes up to.
export const SHIMMY_SPEED = 2;
export const HAND = 0.25;
// Leaping off what the hands are on. A press of jump (JUMP) while climbing, but
// for the one the climb began with, lets go and leaps straight out from the face
// as a walljump does, never along the way the walker was going, and the hands are
// spent until it lands, so they are back on nothing.
// While hanging, a press is a jump only with something to push off from: a solid
// block right under the one held (footed() below). Which one goes by where the
// walker is going, or looks if no way is pressed, which comes with the press: at
// the ledge, an ordinary jump straight up, and with jump held on, up onto it;
// away from it (AWAY), the same leap straight out; along it (PLUS,
// MINUS), up and along the wall as a leap goes. Hanging from the edge of a thin
// floor with nothing over or under it there is nothing to push off from, but
// also nothing ahead: looking at it, the press swings forward under it. After
// any of these the hands may catch and pull up as in any other jump.
// None takes or costs wallrun time. With no such block, no room that way or
// somebody in it (STAY) the press is what it was: it climbs on, or pulls up.
// The leaps count among those off
// walls (Walker.ride), so whoever sees or hears those has them too, NPCs' as
// well as players'.
/** Set with JUMP by a walker that looks away from the ledge it hangs from. */
export const AWAY = 64;
/** Set with JUMP by one that looks along it, toward +x or +z. */
export const PLUS = 16;
/** Set with JUMP by one that looks along it, toward -x or -z. */
export const MINUS = 32;
/** The act bit for somebody that hangs from a ledge toward DIRS[d] and goes or
 * looks toward (lx, lz), each of the four a quarter turn wide: 0 at the ledge. */
export function facing(d:number, lx:number, lz:number) {
  const [dx, dz] = DIRS[d], into = lx * dx + lz * dz, side = dx ? lz : lx;
  return Math.abs(side) > Math.abs(into) ? side > 0 ? PLUS : MINUS : into < 0 ? AWAY : 0;
}
/** Hands on a wall or a ledge: mantling, climbing or hanging. Feet are where
 * the row says, not reseated on a floor. */
export function clinging(grip:number) { return (grip >= 1 && grip <= 4) || climbing(grip) || hanging(grip); }
// The face of the next cell a walker moving toward DIRS[d] touches.
const FACING = [0, 2, 1, 8, 4];
// Sides in a catalog definition's own frame: n +z, e +x, s -z, w -x.
const SIDES:{[side:string]:[number, number]} = {n:[0, 1], e:[1, 0], s:[0, -1], w:[-1, 0]};
/** The climbable faces of a block turned `turns` quarter turns, as Span.climb
 * bits. A quarter turn takes (dx, dz) to (-dz, dx), as ramps turn. */
export function climbFaces(sides:readonly string[], turns:number):number {
  let mask = 0;
  for (const side of sides) {
    let [dx, dz] = SIDES[side];
    for (let i = 0; i < (turns & 3); i++) [dx, dz] = [-dz, dx];
    mask |= dx > 0 ? 1 : dx < 0 ? 2 : dz > 0 ? 4 : 8;
  }
  return mask;
}

// Sprinting. SPRINT is set on every tick the run key is held while moving, and
// in the air also when it isn't: wallrunning goes by it too (below). The
// game's sprint speed (rules.ts sprint) then takes the place of the walking
// one for that tick, on the ground and in the air, in any direction. A crouched
// walker never sprints, and one with its hands on a wall or a ledge climbs at
// its usual speed. A game without a sprint speed walks on as if the bit
// weren't there.
export const SPRINT = 8;
// The fastest sprint one step of walking can take, in cells per second: a tick
// of it up a ramp (a cell up over a cell) stays inside STEP_UP, with room for
// the rounding. Faster than this a tick is several steps (run below).
export const SPRINT_MAX = 6.5;
/** Whether a tick of move() was a sprint: `before` and `after` are the walker
 * either side of it. */
export function sprinted(before:Walker, after:Walker, mx:number, mz:number, act:number) {
  return (act & SPRINT) !== 0 && (mx !== 0 || mz !== 0) && (!after.crouch || (act & LITHE) !== 0) &&
    !clinging(before.grip ?? 0) && !clinging(after.grip ?? 0);
}

/** Whether a tick was on the run: a sprint, or one that used wallrun time, which
 * with no way asked for, or low under a ceiling, is no sprint. Neither leaves the hands or
 * the feet for an attack, so whoever does either can't act for a while. */
export function ran(before:Walker, after:Walker, mx:number, mz:number, act:number) {
  return sprinted(before, after, mx, mz, act) || (act & SPRINT) !== 0 && (after.wallran ?? 0) > (before.wallran ?? 0);
}

// Building up speed. In a game that names no sprint speed a sprint starts at
// SPRINT_START times the walking speed and builds up to SPRINT_TOP plus the
// character's sprint skill, as its acceleration skill has it, in rampSeconds.
// A turn takes speed off (turnLoss), but no sprint is ever slower than the
// SPRINT_START it began at. What counts as a turn is the way the walker is asked
// to go, not the way it looks or the way it gets past a wall or somebody. Any
// tick that is no sprint ends it: the next one starts over.
export type SprintSkills = {sprint:number, acceleration:number, juke:number};
export const SPRINT_START = 1.5, SPRINT_TOP = 2, TURN_RATE = 15;
const skill = (n:number) => Number.isFinite(n) && n > 0 ? n : 0;
/** How many seconds a sprint takes from its start to its top speed. */
export const rampSeconds = (acceleration:number) => 4 * ((4 / (1 + skill(acceleration))) / 4);
/** What turning so many degrees in one tick takes off a sprint, in times the
 * walking speed: degrees / (rate * (1 + juke skill) * the tick in seconds). A
 * tick is only a twentieth of a second, so this is a strong brake: at the
 * rate of TURN_RATE and no juke, 0.75 of a degree in one tick costs a whole
 * walking speed, and 1.2 of them take a sprint at three times down to where it
 * started, the least there is. A game sets the rate (rules.ts sprint.turnRate):
 * twice the rate, half the cost. */
export const turnLoss = (degrees:number, juke:number, rate = TURN_RATE) => degrees / (rate * (1 + skill(juke)) * TICK_SECONDS);
/** The most times the walking speed a sprint gets to. */
export const sprintTop = (sprint:number) => SPRINT_TOP + skill(sprint);

// A walker keeps both as whole numbers, which every side rounds alike: pace is
// its sprint in millionths of the walking speed (0: it isn't sprinting), way
// where it was last asked to go, in thousandths of a degree from +z toward +x.
export const PACE = 1_000_000;
const whole = (n:number) => Math.floor(n + 0.5);
export const heading = (mx:number, mz:number) => whole(Math.atan2(mx, mz) * 180_000 / Math.PI);
/** The shortest way round between two headings, in degrees: 0 to 180. */
export function turn(a:number, b:number) {
  const d = Math.abs(a - b) % 360_000;
  return Math.min(d, 360_000 - d) / 1000;
}
/** The pace and way of a walker's next sprinting tick. */
export function paced(w:Walker, mx:number, mz:number, skills:SprintSkills, turnRate?:number):{pace:number, way:number} {
  const way = heading(mx, mz), top = sprintTop(skills.sprint);
  if (!w.pace) return {pace:SPRINT_START * PACE, way};
  const gain = whole((top - SPRINT_START) * TICK_SECONDS / rampSeconds(skills.acceleration) * PACE);
  const loss = whole(turnLoss(turn(w.way ?? 0, way), skills.juke, turnRate) * PACE);
  return {pace:Math.max(SPRINT_START * PACE, Math.min(whole(top * PACE), w.pace + gain - loss)), way};
}

/** How a character sprints: step cells every tick, or, with skills, building up
 * by them, turnRate the game's (turnLoss). Neither (a step of 0): it walks. */
export type Sprint = {step:number, skills?:SprintSkills, turnRate?:number};
/** The most cells a tick of it can go, walking included. */
export const farthest = (s:Sprint, brisk = false) => Math.max(brisk ? STEP * BRISK_PACE : STEP, s.skills ? STEP * sprintTop(s.skills.sprint) : s.step);
// One step of walking is only sure of its ramps, edges and corners, and of
// whom it meets (bodies.ts), up to this far. So a tick that goes further is as
// many equal steps as it takes: the first is the whole tick (it jumps, falls,
// lands, catches a ledge), and the rest only carry the walker on across, on the
// ground or at the height it is at in the air (GLIDE, an act bit of these steps
// alone, never a client's). Each is checked like any other step, so nobody
// passes through at speed what stops a walk.
const LEG = SPRINT_MAX * TICK_SECONDS;
export const GLIDE = 512;
/** Act bits of these steps too, never a client's: what lasts on the walker (Ways) that
 * a step goes by. It walks at BRISK_PACE times the speed, or jumps at SPRINGY_SPEED. */
export const BRISK = 4096, SPRINGY = 8192, BRISK_PACE = 1.5;
/** And one of somebody a leap carries (soars), crouched or not as far as it is told. */
export const SOAR = 16384;
/** And one of somebody on their feet with nothing to grip (slippery): as far as it is told. */
export const SLICK = 32768;
/** And one of somebody slight, who doesn't hold DUCK: crouched on the ground of their own accord, which
 * takes no speed from them, and back up to jump or to reach for something with their hands. */
export const LITHE = 65536;
/** How far a step of move() goes across, sprint as move() is told it. */
export const stepOf = (act:number, crouch:boolean, sprint:number) =>
  act & SOAR || act & SLICK && !(crouch && !(act & LITHE)) ? sprint : crouch && !(act & LITHE) ? act & SKID ? sprint : act & BRISK ? CROUCH_STEP * BRISK_PACE : CROUCH_STEP
    : (act & SPRINT) && sprint > 0 ? sprint : act & BRISK ? STEP * BRISK_PACE : STEP;
/** One step of a tick: move(), on its own or among others, from w with these act
 * bits and this input, step cells far. */
export type Leg = (w:Walker, act:number, step:number, mx:number, mz:number) => Walker;

// Sliding along the ground. DUCK pressed by somebody who stands and is on the move
// doesn't stop them: crouched, they slide on the way they were going, as fast as
// they were, walking or sprinting, and lose SLIDE_BRAKE cells a second of it every
// second. That is what their last tick did (moved), after walls and people had
// their say, and not what they ask for as they press it: with every other key let
// go or changed by then they slide on all the same, and up against a wall they
// go nowhere. Nothing they press or look at turns, speeds up or holds them up. It is
// over when DUCK is let go (they stand up, where there is room), when they have
// come to rest (still held, they are crouched like anybody else), or once the
// ground is: at an edge they let themselves down as whoever is crouched does
// (lower), and off it they fall, a sprinter who asks for it as fast as they
// slid. What is in the way takes the speed that is lost on
// it, so a wall ahead ends it at once and one along the way soon. Whoever lands with
// DUCK held already just crouches, as does whoever stands still, setting off only now or not.
// It is kept in pace and way, as a sprint is: a crouched walker has them only
// while it slides. ride says so too, for everybody who sees it (SKIDS).
export const SLIDE_BRAKE = 6;
const SLIDE_LOSS = whole(SLIDE_BRAKE * TICK_SECONDS / SPEED * PACE);
// An act bit of its steps alone, never a client's: crouched, as far as it is told.
export const SKID = 2048;
/** The way of a slide as an input (mx, mz) of its own. */
export const headed = (way:number):[number, number] =>
  [whole(Math.sin(way * Math.PI / 180_000) * INPUT_SCALE), whole(Math.cos(way * Math.PI / 180_000) * INPUT_SCALE)];
/** How fast and where to a walker slides along the ground in its next tick, if it does. */
export function skids(w:Walker, act:number):{pace:number, way:number} | undefined {
  if (!(act & DUCK) || w.vy !== 0 || w.grip) return undefined;
  const {pace = 0, way = 0} = w.crouch && !w.speed ? w : {pace:w.speed, way:w.course};
  return pace > 0 ? {pace, way} : undefined;
}
/** After a tick: how fast and where to it really took a walker who is on their feet
 * on the ground now, as a pace and a way. Neither in the air, crouched (but for
 * whoever is slight), with a hand on something or where they were. */
function moved(from:Walker, to:Walker, act:number):Walker {
  const dx = to.x - from.x, dz = to.z - from.z;
  if (to.vy !== 0 || to.crouch && !(act & LITHE) || to.grip || from.grip || dx === 0 && dz === 0) return to;
  return {...to, speed:whole(Math.sqrt(dx * dx + dz * dz) / STEP * PACE), course:heading(dx, dz)};
}
function skid(w:Walker, act:number, {pace, way}:{pace:number, way:number}, runs:boolean, leg:Leg):Walker {
  const {pace:_, way:__, speed:___, course:____, ...from} = w, [mx, mz] = headed(way), far = STEP * pace / PACE, legs = Math.max(1, Math.ceil(far / LEG));
  const bits = act & ~SPRINT | SKID, on = (n:Walker) => n.crouch && n.vy === 0 && !n.grip;
  let next = leg(from, bits, far / legs, mx, mz);
  for (let i = 1; i < legs && on(next); i++) next = leg(next, bits & ~JUMP | GLIDE, far / legs, mx, mz);
  if (!on(next)) return runs && !next.grip ? {...next, pace, way} : next;
  const went = ((next.x - w.x) * mx + (next.z - w.z) * mz) / INPUT_SCALE;
  const left = Math.min(pace - SLIDE_LOSS, went < far - 1 / 64 ? whole(went / STEP * PACE) : pace);
  return left > 0 ? {...next, pace:left, way, ride:riding(SKIDS, 0, rideOf(next).leaps)} : next;
}

// A leap that something else than their own legs gave them (places.ts). It carries
// whoever it threw, on the way and at the speed it did, for as long as they are in the air
// with nothing in their hands: what they press or look at neither turns nor speeds nor holds
// them up, but they catch a ledge in reach as they do in any jump, and that ends it. What
// is in the way takes the speed that is lost on it, as of a slide, and once there is none
// left they steer again like anybody who falls. It is kept as a slide is, in pace, way and
// ride: SKIDS on the ground is a slide, and in the air this.
/** How fast and where to a leap carries a walker in its next tick, if one does. */
export function soars(w:Walker):{pace:number, way:number} | undefined {
  const {pace = 0, way = 0} = w;
  return w.vy !== 0 && pace > 0 && !clinging(w.grip ?? 0) && rideOf(w).state === SKIDS ? {pace, way} : undefined;
}
function soar(w:Walker, act:number, {pace, way}:{pace:number, way:number}, leg:Leg):Walker {
  const {pace:_, way:__, speed:___, course:____, ...from} = w, [mx, mz] = headed(way), far = STEP * pace / PACE, legs = Math.max(1, Math.ceil(far / LEG));
  const bits = act & ~(SPRINT | JUMP) | SOAR, on = (n:Walker) => n.vy !== 0 && !clinging(n.grip ?? 0);
  let next = leg(from, bits, far / legs, mx, mz);
  for (let i = 1; i < legs && on(next); i++) next = leg(next, bits | GLIDE, far / legs, mx, mz);
  // Down with DUCK held: crouched at once, as after any fall.
  if (!on(next)) return act & DUCK && next.vy === 0 && !next.grip ? {...next, crouch:true} : next;
  const went = ((next.x - w.x) * mx + (next.z - w.z) * mz) / INPUT_SCALE, left = went < far - 1 / 64 ? whole(went / STEP * PACE) : pace;
  return left > 0 ? {...next, pace:left, way, ride:riding(SKIDS, 0, rideOf(next).leaps)} : next;
}

// Ground with no grip (Ways slippery). Whoever walks or runs on it keeps the speed and the way
// their last tick really had (moved), and what they ask for only draws them toward it,
// by SLICK_GRIP cells a second every second: they set off slowly, go wide in a turn and slide on when
// they let go, a second's worth from a walk. A wall or a body takes the speed that is lost on it, and
// nobody goes faster than they went or ask to go. Only on their feet: in the air, crouched
// or sliding, nothing is different, so ducking stops a walker as it always does a while later.
export const SLICK_GRIP = 4;
const SLICK_PULL = whole(SLICK_GRIP * TICK_SECONDS / SPEED * PACE);
/** Whether a tick with these act bits is one on such ground. */
const slick = (w:Walker, act:number) => (act & SLICK) !== 0 && !(act & DUCK) && w.vy === 0 && !w.grip && (!w.crouch || (act & LITHE) !== 0);
/** How fast and where to it goes, for a walker who asks for (mx, mz) at so many cells a tick. */
export function drift(w:Walker, mx:number, mz:number, far:number):{pace:number, way:number} {
  const [hx, hz] = headed(w.course ?? 0), had = (w.speed ?? 0) / INPUT_SCALE, k = far / STEP * PACE / Math.max(Math.sqrt(mx * mx + mz * mz), INPUT_SCALE);
  const vx = hx * had, vz = hz * had, dx = mx * k - vx, dz = mz * k - vz, off = Math.sqrt(dx * dx + dz * dz), part = off > SLICK_PULL ? SLICK_PULL / off : 1;
  const x = vx + dx * part, z = vz + dz * part, pace = whole(Math.sqrt(x * x + z * z));
  return pace > 0 ? {pace, way:heading(x, z)} : {pace:0, way:0};
}

/** One tick for a character that may sprint, slide along the ground, or be carried by a
 * leap: one or more legs of it. */
export function run(w:Walker, mx:number, mz:number, act:number, sprint:Sprint, leg:Leg):Walker {
  const icy = slick(w, act);
  act &= ~SLICK;
  const flight = soars(w), slide = skids(w, act);
  if (flight) return soar(w, act, flight, leg);
  if (slide) return skid(w, act, slide, (act & SPRINT) !== 0 && !!sprint.skills && (mx !== 0 || mz !== 0), leg);
  const {pace, way, speed, course, ...from} = w, asked = (act & SPRINT) !== 0 && (mx !== 0 || mz !== 0);
  const going = asked && sprint.skills ? paced(w, mx, mz, sprint.skills, sprint.turnRate) : undefined;
  let far = going ? STEP * going.pace / PACE : sprint.step;
  // No sprint is slower than its walk.
  if (act & BRISK && far > 0) far = Math.max(far, STEP * BRISK_PACE);
  // With no grip it goes on as it went, and only somewhat as asked.
  const on = icy ? drift(w, mx, mz, asked && far > 0 ? far : stepOf(act & ~SPRINT, false, 0)) : undefined, slides = !!on?.pace;
  let bits = act, gx = mx, gz = mz;
  if (on?.pace) {
    [gx, gz] = headed(on.way);
    far = STEP * on.pace / PACE;
    bits = (asked ? act : act & ~SPRINT) | SLICK;
  }
  const legs = (asked || slides) && far > LEG ? Math.ceil(far / LEG) : 1;
  let next = leg(from, bits, far / legs, gx, gz);
  // Down with DUCK held: crouched at once, so that it doesn't count as pressed there.
  if (act & DUCK && w.vy !== 0 && next.vy === 0 && !next.grip) next = {...next, crouch:true};
  const running = sprinted(w, next, mx, mz, act);
  if (!running && !slides) return moved(w, next, act);
  // A leap off a wall goes at its own speed. A sprint never ducks: with DUCK held it
  // began in the air, and what it lands on within the tick it doesn't duck off.
  for (let i = 1; i < legs && !leaping(next.kick); i++) next = leg(next, bits & ~DUCK | GLIDE, far / legs, gx, gz);
  // How fast it went along a wall is the whole tick's.
  if (legs > 1) next = rated(w, next);
  next = moved(w, next, act);
  return going && running ? {...next, ...going} : next;
}

/** What a walker is asked to do in a tick, while its hands are busy loading what
 * it shoots with (arrow.ts loads): the same way, at this part of the walking
 * speed, and never a sprint. */
export function laden<Bits extends number | undefined>(mx:number, mz:number, act:Bits, part:number):{mx:number, mz:number, act:Bits} {
  const k = part * INPUT_SCALE / Math.max(Math.sqrt(mx * mx + mz * mz), INPUT_SCALE);
  return {mx:Math.trunc(mx * k), mz:Math.trunc(mz * k), act:(act === undefined ? act : act & ~SPRINT) as Bits};
}

/** What lasts on somebody that changes how it moves (effects.ts CONDITIONS): the
 * same for players and NPCs, and what each client predicts its own by. */
export type Ways = {readonly [way in typeof WAYS[number]]?:boolean};
export const WAYS = ['rooted', 'grounded', 'asleep', 'quick', 'swift', 'nimble', 'springy', 'feathered', 'wallborne', 'ghostly', 'slippery', 'slight'] as const;
/** What comes of what a walker is asked to do in a tick, under those. Rooted it
 * stays where it is, or falls where it is, and may duck; asleep it does nothing. */
export function underWays(mx:number, mz:number, act:number, w:Ways):{mx:number, mz:number, act:number} {
  if (w.asleep) return {mx:0, mz:0, act:0};
  if (w.rooted) { mx = 0; mz = 0; act &= DUCK; }
  if (w.grounded) act &= ~(JUMP | HOLD);
  return {mx, mz, act:act | (w.quick ? BRISK : 0) | (w.springy ? SPRINGY : 0) | (w.slippery ? SLICK : 0) | (w.slight && !(act & DUCK) ? LITHE : 0)};
}
/** The walker itself: one that can't go on doesn't slide on either. */
export const halted = <W extends Walker>(b:W, w:Ways):W => (w.rooted || w.asleep) && (b.pace || b.speed) ? {...b, pace:0, way:0, speed:0, course:0} : b;
/** Whether it has its hands for ledges, ladders and walls. */
export const handy = (w:Ways) => !w.asleep && !w.grounded;
// What being swift adds: to both skills, or to a game's one sprint in walking speeds.
const SWIFT = 1, SWIFT_STEP = 0.5, UNTURNED = 1e9;
/** The ticks of wallrun or feather time of somebody who has it for as long as that lasts. */
export const ENDLESS = 1e9;
/** How it sprints under those. */
export function sprintUnder(s:Sprint, w:Ways):Sprint {
  if (s.skills && (w.swift || w.nimble)) {
    const {sprint, acceleration, juke} = s.skills, more = w.swift ? SWIFT : 0;
    return {...s, skills:{sprint:skill(sprint) + more, acceleration:skill(acceleration) + more, juke:w.nimble ? UNTURNED : juke}};
  }
  return w.swift && s.step > 0 ? {...s, step:s.step + STEP * SWIFT_STEP} : s;
}
/** How it wallruns, of what it would without them (own) and what it has for as long as it is wallborne (all). */
export const wallrunUnder = (own:Wallrun | undefined, w:Ways, all:() => Wallrun):Wallrun | undefined => w.grounded ? undefined : w.wallborne ? {...all(), ticks:ENDLESS} : own;
/** The ticks it can feather for. */
export const featherUnder = (own:number, w:Ways) => w.grounded ? 0 : w.feathered ? ENDLESS : own;

/** Valid act bits: it looks one way at most. */
export function validAct(act:number) {
  const looks = act & (AWAY | PLUS | MINUS);
  return Number.isInteger(act) && act >= 0 && (act & ~(JUMP | DUCK | HOLD | SPRINT | AWAY | PLUS | MINUS)) === 0 && (looks & looks - 1) === 0;
}

// The cells a footprint at (x, z) covers, as axis() counts them.
function under(x:number, z:number, visit:(k:number, j:number) => void) {
  for (let k = cellOf(x - RADIUS + EDGE); k <= cellOf(x + RADIUS - EDGE); k++)
    for (let j = cellOf(z - RADIUS + EDGE); j <= cellOf(z + RADIUS - EDGE); j++) visit(k, j);
}

// Heights in a footprint, in the frame of the column the walker's centre is
// in: a tower's own heights there, and on open terrain heights above the
// ground (a tower column counts from its base; a terrain cell's ground is the
// centre tower's base). floor: the highest surface at most f. ceiling: the
// lowest span bottom at least f + h. hit: whether the body from f to f + h
// overlaps something more than a step above its feet.
function around(columns:Columns, x:number, z:number, f:number, h:number) {
  const centre = columns(cellOf(x), cellOf(z));
  let floor = -Infinity, ceiling = Infinity, hit = false;
  under(x, z, (k, j) => {
    const col = columns(k, j);
    const tx = clamp(x, k - 0.5, k + 0.5), tz = clamp(z, j - 0.5, j + 0.5);
    const shift = shiftAt(columns,x,z,centre,col);
    const ground = groundAt(columns,x,z,centre,col,shift);
    if (ground <= f) floor = Math.max(floor, ground);
    else if (ground > f + STEP_UP) hit = true;
    if (!col) return;
    for (const s of col.spans) {
      if (s.beam !== undefined) continue;
      const lo = s.lo + shift, top = quantize(topOf(s, tx, tz) + shift);
      if (top <= f) floor = Math.max(floor, top);
      if (lo >= f + h) ceiling = Math.min(ceiling, lo);
      else if (top > f + STEP_UP) hit = true;
    }
  });
  for (const b of beside(columns, x, z, !!centre)) {
    if (b.hi <= f) floor = Math.max(floor, b.hi);
    if (b.lo >= f + h) ceiling = Math.min(ceiling, b.lo);
    else if (b.hi > f + STEP_UP) hit = true;
  }
  return {floor, ceiling, hit};
}

/** Whether a body h tall has room at a place with its feet at y: nothing more than
 * a step above its feet reaches into it. */
export const fitsAt = (columns:Columns, x:number, z:number, y:number, h = BODY) => !around(columns, x, z, y, h).hit;

/** The same columns for somebody taller than BODY, as a rider is with what they
 * are up on: what hangs over a floor reaches down by as much as they are taller,
 * so a tick of move() passes only where all of them fits. Where they are too tall
 * already, as when something was built over them, it is no hindrance on the way out. */
export function headroom(columns:Columns, x:number, z:number, y:number, tall:number):Columns {
  const more = tall - BODY;
  if (!(more > 0)) return columns;
  const seen = new Map<number, Column>();
  const lowered:Columns = (k, j) => {
    const key = k * 2 ** 26 + j, col = seen.get(key) ?? columns(k, j);
    if (!col?.spans.length || seen.has(key)) return col;
    const spans:Span[] = col.spans.map(s => s.ramp ? s :
      {...s, lo:s.lo - more, ...(s.lip ? {lip:{...s.lip, lo:s.lip.lo - more}} : {})});
    // A ramp's top goes by its lo, so its underside is a span of its own.
    for (const s of col.spans) if (s.ramp) spans.push({lo:s.lo - more, hi:s.lo});
    const low = {base:col.base, spans};
    seen.set(key, low);
    return low;
  };
  lowered.ground = columns.ground;
  return fitsAt(lowered, x, z, y) ? lowered : columns;
}

/** Whether a body on foot gets straight from one place to another by walking as
 * everybody does (move): always right at it, so it slides past a corner that is
 * in its way by a shoulder, but never goes round a wall. */
export function straight(from:Walker, to:{x:number, z:number}, solid:Solid, columns:Columns, slopes?:Slopes):boolean {
  if (!fitsAt(columns, from.x, from.z, from.y)) return false;
  let w:Walker = {x:from.x, z:from.z, y:from.y, vy:from.vy, crouch:false, grip:0};
  const left = () => Math.hypot(to.x - w.x, to.z - w.z);
  for (let ticks = 2 * Math.ceil(left() / STEP) + 1; ticks > 0 && left() > 2 / GRID; ticks--) {
    const pace = Math.min(1, left() / STEP) / left() * INPUT_SCALE;
    w = move(w, Math.round((to.x - w.x) * pace), Math.round((to.z - w.z) * pace), 0, solid, columns, false, 0, slopes);
  }
  return left() <= 2 / INPUT_SCALE;
}

// Whether anything reaches into the body there at all, in the same frame.
function overlaps(columns:Columns, x:number, z:number, f:number, h:number) {
  const centre = columns(cellOf(x), cellOf(z));
  let hit = false;
  under(x, z, (k, j) => {
    const col = columns(k, j);
    const tx = clamp(x, k - 0.5, k + 0.5), tz = clamp(z, j - 0.5, j + 0.5);
    const shift = shiftAt(columns,x,z,centre,col);
    if ((groundAt(columns,x,z,centre,col,shift)) > f) hit = true;
    if (col) for (const s of col.spans) if (s.beam === undefined && s.lo + shift < f + h && quantize(topOf(s, tx, tz) + shift) > f) hit = true;
  });
  return hit || beside(columns, x, z, !!centre).some(b => b.lo < f + h && b.hi > f);
}

// Whether anything in cell (k, j) reaches into a body at (px, pz) with feet at
// f, in its own frame.
function obstructs(columns:Columns, px:number, pz:number, f:number, h:number, k:number, j:number) {
  const centre = columns(cellOf(px), cellOf(pz)), col = columns(k, j);
  const tx = clamp(px, k - 0.5, k + 0.5), tz = clamp(pz, j - 0.5, j + 0.5);
  const shift = shiftAt(columns,px,pz,centre,col);
  if ((groundAt(columns,px,pz,centre,col,shift)) > f) return true;
  if (col) for (const s of col.spans) if (s.beam === undefined && s.lo + shift < f + h && topOf(s, tx, tz) + shift > f) return true;
  return false;
}

// What feet at f would come down on in cell (k, j): its highest surface no
// higher than f where the cell is nearest to (px, pz), or its ground. A beam
// under them there counts, a ledge doesn't: an edge is one with or without it.
function below(columns:Columns, px:number, pz:number, f:number, k:number, j:number) {
  const centre = columns(cellOf(px), cellOf(pz)), col = columns(k, j);
  const tx = clamp(px, k - 0.5, k + 0.5), tz = clamp(pz, j - 0.5, j + 0.5);
  const shift = shiftAt(columns,px,pz,centre,col);
  let top = quantize(groundAt(columns,px,pz,centre,col,shift));
  if (col) for (const s of col.spans) {
    if (s.beam !== undefined) continue;
    const t = quantize(topOf(s, tx, tz) + shift);
    if (t <= f && t > top) top = t;
  }
  for (const b of beside(columns, tx, tz, !!centre, px,pz)) if (!b.lip && b.hi <= f && b.hi > top) top = b.hi;
  return top;
}

// The same for a whole footprint: what holds it, or what it will land on.
function bearing(columns:Columns, x:number, z:number, f:number) {
  let top = -Infinity;
  under(x, z, (k, j) => { top = Math.max(top, below(columns, x, z, f, k, j)); });
  for (const b of beside(columns, x, z)) if (b.lip && b.hi <= f) top = Math.max(top, b.hi);
  return top;
}

// The highest surface a body with feet at f is on the way over, a step above
// them at most: walking leaves it half over one while the cell its centre is in
// holds it. undefined: none.
function leans(columns:Columns, x:number, z:number, f:number) {
  let top:number | undefined;
  under(x, z, (k, j) => {
    const t = below(columns, x, z, f + STEP_UP, k, j);
    if (t > f && (top === undefined || t > top)) top = t;
  });
  for (const b of beside(columns, x, z)) if (b.lip && b.hi > f && b.hi <= f + STEP_UP && (top === undefined || b.hi > top)) top = b.hi;
  return top;
}

// Whether a walker at (px, pz) standing at f goes off its edge into cell
// (k, j), which fits() keeps it out of.
function leaves(columns:Columns, px:number, pz:number, f:number, k:number, j:number, h:number, act:number) {
  return !obstructs(columns, px, pz, f, h, k, j) &&
    ((act & DUCK) !== 0 || f - below(columns, px, pz, f, k, j) <= STEP_OFF);
}

// Across while airborne: a cell blocks if it is solid or the body at f
// would overlap it, or, for one that stepped off an edge, if it is past the edge
// of what it is coming down on (STEPPED): what is under it now, or comes under
// it in the same row of cells. y: its feet there, in that place's own frame.
// Open land that comes up to them on the way carries them (meets), or, with no
// room for the body over it, is in the way.
function airAxis(columns:Columns, x:number, z:number, y:number, h:number, dx:number, dz:number, solid:Solid, slopes?:Slopes, stepped = false):Point3 {
  const blocks = (k:number, j:number, px:number, pz:number, f:number, on:number) =>
    solid(k, j) || obstructs(columns, px, pz, f, h, k, j) || (stepped && on - below(columns, px, pz, f, k, j) > STEP_OFF);
  const on = stepped ? bearing(columns, x, z, y) : 0;
  let nx = axis(x, z, dx, (k, j) => {
    let top = on;
    if (stepped) for (let b = cellOf(z - RADIUS + EDGE); b <= cellOf(z + RADIUS - EDGE); b++) top = Math.max(top, below(columns, x, z, y, k, b));
    return blocks(k, j, x, z, y, top);
  });
  nx = flanks(columns, x, z, y, clip(columns, x, z, y, h, 0, nx, 'x'), z, h, 'x', 0);
  if (slopes) nx = reach(slopes, columns, solid, y, x, z, nx, z, 'x');
  nx = bows(columns, x, z, y, nx, z, h, 'x', true);
  // Its feet as the column it is in by now counts them.
  let f = reframe(columns, x, z, nx, z, y);
  const carried = meets(columns, x, z, nx, z, y, f);
  if (carried) {
    if (around(columns, quantize(nx), z, 0, h).hit) { nx = x; f = y; } else f = 0;
  }
  const next = stepped ? bearing(columns, nx, z, f) : 0;
  let nz = axis(z, nx, dz, (j, k) => {
    let top = next;
    if (stepped) for (let a = cellOf(nx - RADIUS + EDGE); a <= cellOf(nx + RADIUS - EDGE); a++) top = Math.max(top, below(columns, nx, z, f, a, j));
    return blocks(k, j, nx, z, f, top);
  });
  nz = flanks(columns, nx, z, f, nx, clip(columns, nx, z, f, h, 0, nz, 'z'), h, 'z', 0);
  if (slopes) nz = reach(slopes, columns, solid, f, nx, z, nx, nz, 'z');
  nz = bows(columns, nx, z, f, nx, nz, h, 'z', true);
  // All the way at once, but from where the land carried it on the way.
  const fromX = carried ? nx : x, from = carried ? f : y, tx = quantize(nx), tz = quantize(nz);
  const to = reframe(columns, fromX, z, tx, tz, from);
  if (!meets(columns, fromX, z, tx, tz, from, to)) return {x:tx, z:tz, y:to};
  if (!around(columns, tx, tz, 0, h).hit) return {x:tx, z:tz, y:0};
  const back = reframe(columns, fromX, z, tx, z, from);
  return {x:tx, z, y:meets(columns, fromX, z, tx, z, from, back) ? 0 : back};
}

// Whether open land rises to the feet of a body in the air, and past them, on
// its way from (fromX, fromZ), where they are at y, to (x, z), where that is f.
// Beside a column its height there is a real one (reframe), so land can; away
// from any, it goes up with the land it is over.
const meets = (columns:Columns, fromX:number, fromZ:number, x:number, z:number, y:number, f:number) =>
  f < 0 && !columns(cellOf(x), cellOf(z)) && (y >= 0 || !!columns(cellOf(fromX), cellOf(fromZ)));

// A height in the frame of the column at (fromX, fromZ), seen from the
// column at (x, z): a tower counts from its base, open terrain from the
// ground at the tower.
function reframe(columns:Columns, fromX:number, fromZ:number, x:number, z:number, y:number) {
  const a = columns(cellOf(fromX), cellOf(fromZ)), b = columns(cellOf(x), cellOf(z));
  if (a && !b) return quantize(y - ground(columns,x,z,a.base));
  if (!a && b) return quantize(y + ground(columns,fromX,fromZ,b.base));
  if (!a && !b && y !== 0 && columns.ground) {
    const near = (px:number,pz:number) => DIRS.slice(1).some(([dx,dz]) => columns(cellOf(px)+dx,cellOf(pz)+dz));
    if (near(fromX,fromZ) || near(x,z)) return quantize(y + ground(columns,fromX,fromZ,0) - ground(columns,x,z,0));
  }
  return y;
}

const opposite = (d:number) => d % 2 ? d + 1 : d - 1;
// The ledges out of a wall that a body at (x, z) has right ahead toward d, or is over already.
// far: so much further along to either side.
function lips(columns:Columns, x:number, z:number, d:number, far = 0):Box[] {
  const [dx, dz] = DIRS[d], a = 2 * EDGE, fx = dx ? 0 : far, fz = dz ? 0 : far;
  return boxes(columns, !!columns(cellOf(x), cellOf(z)), x - RADIUS - fx + (dx < 0 ? -a : EDGE), x + RADIUS + fx + (dx > 0 ? a : -EDGE),
    z - RADIUS - fz + (dz < 0 ? -a : EDGE), z + RADIUS + fz + (dz > 0 ? a : -EDGE), x, z).filter(b => b.lip === opposite(d));
}
// Those it has ahead and isn't over: it touches their edge.
const edged = (columns:Columns, x:number, z:number, d:number, far = 0) => {
  const [dx, dz] = DIRS[d];
  return lips(columns, x, z, d, far).filter(b => (dx > 0 ? b.x0 - x : dx < 0 ? x - b.x1 : dz > 0 ? b.z0 - z : z - b.z1) >= RADIUS - 2 * EDGE);
};
// Where a body is that hangs outside one of them.
const outside = (b:Box, x:number, z:number):Point => ({
  x:b.lip === 1 ? quantize(b.x1 + RADIUS) : b.lip === 2 ? quantize(b.x0 - RADIUS) : x,
  z:b.lip === 3 ? quantize(b.z1 + RADIUS) : b.lip === 4 ? quantize(b.z0 - RADIUS) : z});

// Whether a walker with feet at t at (x, z) could stand at (lx, lz), as high.
function roomy(columns:Columns, x:number, z:number, t:number, lx:number, lz:number, solid:Solid) {
  let blocked = false;
  under(lx, lz, (a, b) => { if (solid(a, b)) blocked = true; });
  if (blocked) return false;
  const ty = reframe(columns, x, z, lx, lz, t), on = around(columns, lx, lz, ty, BODY);
  return !on.hit && on.floor === ty && on.ceiling >= ty + BODY;
}

// Where a walker with feet at y goes to stand from the edge of what it pulled up
// onto toward d: just past the edge of the next cell. Over a ledge out of a wall
// that is the wall's own top if it is as high, and else on the ledge, back to the wall.
function onto(columns:Columns, x:number, z:number, y:number, d:number, solid:Solid):Point {
  const [dx, dz] = DIRS[d], lip = lips(columns, x, z, d).find(b => Math.abs(b.hi - y) < EDGE);
  const k = lip ? lip.k : cellOf(x + dx * (RADIUS + 2 * EDGE)), j = lip ? lip.j : cellOf(z + dz * (RADIUS + 2 * EDGE));
  const over = {x:dx ? quantize(k - dx * (0.5 - RADIUS - EDGE)) : x, z:dz ? quantize(j - dz * (0.5 - RADIUS - EDGE)) : z};
  if (!lip || roomy(columns, x, z, y, over.x, over.z, solid)) return over;
  return {x:dx ? quantize(k - dx * (0.5 + RADIUS)) : x, z:dz ? quantize(j - dz * (0.5 + RADIUS)) : z};
}

// Where a walker at (x, z) with feet at f would stand after mantling in
// direction d: the lowest top in the next cell over, above `above` and at
// most MANTLE_REACH over f, with the body clear standing on it just past the
// cell's edge and clear over its own footprint at that height (the way up
// and across: the footprints between the two cover the same cells). t is in
// the walker's frame; lx, lz is where it stands, ty its height there.
function ledge(columns:Columns, x:number, z:number, f:number, d:number, above:number, solid:Solid) {
  const [dx, dz] = DIRS[d];
  const k = dx ? cellOf(x + dx * (RADIUS + 2 * EDGE)) : cellOf(x);
  const j = dz ? cellOf(z + dz * (RADIUS + 2 * EDGE)) : cellOf(z);
  const tops = edged(columns, x, z, d).map(b => b.hi);
  if (k !== cellOf(x) || j !== cellOf(z)) {
    const lx = dx ? quantize(k - dx * (0.5 - RADIUS - EDGE)) : x;
    const lz = dz ? quantize(j - dz * (0.5 - RADIUS - EDGE)) : z;
    const centre = columns(cellOf(x), cellOf(z)), col = columns(k, j);
    const shift = shiftAt(columns,x,z,centre,col);
    tops.push(groundAt(columns,x,z,centre,col,shift));
    if (col) for (const s of col.spans) if (s.beam === undefined) tops.push(quantize(topOf(s, lx, lz) + shift));
  }
  tops.sort((a, b) => a - b);
  for (const t of tops) {
    if (t <= above || t > f + MANTLE_REACH) continue;
    const way = around(columns, x, z, t, BODY);
    if (way.hit || way.ceiling < t + BODY || around(columns, x, z, f, BODY).ceiling < t + BODY) continue;
    const {x:lx, z:lz} = onto(columns, x, z, t, d, solid);
    if (roomy(columns, x, z, t, lx, lz, solid)) return {t, lx, lz};
  }
  return undefined;
}

// The top of the tagged surface a walker at (x, z) with feet at f and height
// h touches toward d: a climbable face of the cells just past its edge that
// overlaps the body, run on up through the climbable faces stacked on it.
// Heights in the walker's frame. undefined: no such face (or not touching).
function surface(columns:Columns, x:number, z:number, f:number, h:number, d:number):number | undefined {
  const [dx, dz] = DIRS[d];
  const k = dx ? cellOf(x + dx * (RADIUS + 2 * EDGE)) : cellOf(x);
  const j = dz ? cellOf(z + dz * (RADIUS + 2 * EDGE)) : cellOf(z);
  if (k === cellOf(x) && j === cellOf(z)) return undefined;
  const centre = columns(cellOf(x), cellOf(z));
  const parts:number[][] = [];
  const visit = (a:number, b:number) => {
    const col = columns(a, b);
    if (!col) return;
    const shift = - (centre ? 0 : ground(columns,x,z,col.base));
    for (const s of col.spans) if (s.climb && (s.climb & FACING[d])) parts.push([s.lo + shift, s.hi + shift]);
  };
  if (dx) for (let b = cellOf(z - RADIUS + EDGE); b <= cellOf(z + RADIUS - EDGE); b++) visit(k, b);
  else for (let a = cellOf(x - RADIUS + EDGE); a <= cellOf(x + RADIUS - EDGE); a++) visit(a, j);
  parts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let top:number | undefined;
  for (const [lo, hi] of parts) {
    if (top === undefined) { if (lo < f + h && hi > f) top = hi; }
    else if (lo <= top) top = Math.max(top, hi);
  }
  return top;
}

// The direction input (mx, mz) pushes into a tagged face the walker touches:
// x first, then z. 0: none.
function toward(columns:Columns, x:number, z:number, f:number, mx:number, mz:number) {
  const dx = mx > 0 ? 1 : mx < 0 ? 2 : 0, dz = mz > 0 ? 3 : mz < 0 ? 4 : 0;
  if (dx && surface(columns, x, z, f, BODY, dx) !== undefined) return dx;
  if (dz && surface(columns, x, z, f, BODY, dz) !== undefined) return dz;
  return 0;
}

// Something the hands can hold: how high its top is (t), and just past its edge, where
// one stands on it (on: a slope goes on up or down from there), the block it is of, in
// cell (k, j) from lo up to hi, and from where to where it goes along. lip: how low
// the ledge out of that block is, where the hold is one.
type Hold = {t:number, on:number, k:number, j:number, lo:number, hi:number, from:number, to:number, lip?:number};
// Those of a walker toward d, lowest first: in the cell just past its edge the
// ground or a span's top with HAND_ROOM clear over it in that cell, or a ledge out of
// a wall that it touches the edge of, with as much clear over that. over: so many
// cells along from there. Heights in the walker's frame.
function holdings(columns:Columns, x:number, z:number, d:number, over = 0):Hold[] {
  const [dx, dz] = DIRS[d], centre = columns(cellOf(x), cellOf(z)), out:Hold[] = [];
  let k = dx ? cellOf(x + dx * (RADIUS + 2 * EDGE)) : cellOf(x);
  let j = dz ? cellOf(z + dz * (RADIUS + 2 * EDGE)) : cellOf(z);
  const next = k !== cellOf(x) || j !== cellOf(z);
  if (dx) j += over; else k += over;
  if (next) {
    const lx = dx ? k - dx * 0.5 : x, lz = dz ? j - dz * 0.5 : z, col = columns(k, j);
    const px = dx ? quantize(k - dx * (0.5 - RADIUS - EDGE)) : x, pz = dz ? quantize(j - dz * (0.5 - RADIUS - EDGE)) : z;
    const shift = shiftAt(columns,x,z,centre,col), along = dx ? j : k, base = groundAt(columns,x,z,centre,col,shift);
    const spans = (col?.spans ?? []).filter(s => s.beam === undefined).map(s => ({lo:s.lo + shift, top:quantize(topOf(s, lx, lz) + shift), on:quantize(topOf(s, px, pz) + shift)}));
    for (const {lo, top, on} of [{lo:-Infinity, top:base, on:base}, ...spans])
      if (spans.every(s => s.top <= top || s.lo >= top + HAND_ROOM)) out.push({t:top, on, k, j, lo, hi:top, from:along - 0.5, to:along + 0.5});
  }
  for (const b of edged(columns, x, z, d, over ? 1 : 0)) {
    if ((dx ? b.j : b.k) !== (dx ? j : k)) continue;
    // In the open in front of its wall, and over it.
    const fk = b.k - dx, fj = b.j - dz, front = columns(fk, fj), wall = columns(b.k, b.j)!;
    const shift = shiftAt(columns,x,z,centre,front), up = shiftAt(columns,x,z,centre,wall);
    if (front?.spans.some(s => s.beam === undefined && s.lo + shift < b.hi + HAND_ROOM && s.hi + shift > b.hi)) continue;
    if (boxes(columns, !!centre, b.x0, b.x1, b.z0, b.z1, x, z).some(a => a.lo < b.hi + HAND_ROOM && a.hi > b.hi)) continue;
    const of = wall.spans.find(s => s.lip && s.lip.lo + up === b.lo && quantize(s.lip.hi + up) === b.hi && s.lip.faces & 1 << b.lip - 1)!;
    out.push({t:b.hi, on:b.hi, k:b.k, j:b.j, lo:of.lo + up, hi:quantize(of.hi + up), from:dx ? b.z0 : b.x0, to:dx ? b.z1 : b.x1, lip:b.lo});
  }
  return out.sort((a, b) => a.t - b.t);
}
const holds = (columns:Columns, x:number, z:number, d:number, over = 0) => holdings(columns, x, z, d, over).map(h => h.t);
// Whether one with that in its hands has room to stand on it, once its feet are high enough.
const atop = (columns:Columns, x:number, z:number, y:number, d:number, {on}:Hold, solid:Solid) =>
  ledge(columns, x, z, Math.max(y, quantize(on - MANTLE_REACH)), d, on - 1 / GRID, solid)?.t === on;

// Whether a walker at (x, z) can hang from a hold at t: the body, HANG_REACH
// tall from t - HANG_REACH, overlaps nothing and has no ceiling under t, and
// no floor holds it up.
function hangs(columns:Columns, x:number, z:number, t:number) {
  const f = quantize(t - HANG_REACH), at = around(columns, x, z, f, HANG_REACH);
  return !overlaps(columns, x, z, f, HANG_REACH) && at.ceiling >= t && at.floor < f - STEP_UP;
}

// The hold a walker hanging toward d with feet at y has: the lowest one over
// its feet, in reach, that it still fits under. undefined: let go. rise: as much
// higher as it still gets first.
function holding(columns:Columns, x:number, z:number, y:number, d:number, rise = 0) {
  return holds(columns, x, z, d).find(t => t > y && t <= y + rise + HANG_REACH && hangs(columns, x, z, t));
}

// The same for one that already hangs, and may be on its way round the end of
// the ledge: also in a cell its side is still beside. over: how many along. Of
// several over each other: the one its hands are on, on the way up the first with
// room to stand on, or without any the highest in reach, hand over hand.
function gripped(columns:Columns, x:number, z:number, y:number, d:number, solid:Solid):Hold & {over:number} | undefined {
  const at = DIRS[d][0] ? z : x;
  for (const over of [0, -1, 1]) {
    const near = holdings(columns, x, z, d, over).filter(h => h.t > y && h.t <= y + HANG_REACH + EDGE &&
      h.from <= at + RADIUS + 2 * EDGE && h.to >= at - RADIUS - 2 * EDGE && hangs(columns, x, z, h.t));
    if (!near.length) continue;
    const top = near[near.length - 1];
    if (near.length === 1 || top.t - HANG_REACH - y >= -EDGE) return {...top, over};
    const stand = ledge(columns, x, z, y, d, y, solid)?.t;
    return {...near.find(h => h.on === stand) ?? top, over};
  }
  return undefined;
}

// A ledge caught falling from feet at `from` to `to`: a hold the hands pass,
// toward the way the walker pushes first, then any way it touches. left: the way
// to the ledge it let go, which it hasn't cleared: only one lower than that then.
// reach: it also goes for one so far ahead of where it falls, and is then there.
function caught(columns:Columns, x:number, z:number, from:number, to:number, mx:number, mz:number, left:number, solid:Solid, reach:number) {
  const order = [mx > 0 ? 1 : mx < 0 ? 2 : 0, mz > 0 ? 3 : mz < 0 ? 4 : 0, 1, 2, 3, 4];
  const under = left ? Math.max(...holds(columns, x, z, left).filter(t => t <= from + HANG_REACH)) : Infinity;
  for (const far of reach ? [0, reach] : [0]) for (const d of order) {
    if (!d) continue;
    const at = far ? airAxis(columns, x, z, from, BODY, DIRS[d][0] * far, DIRS[d][1] * far, solid) : {x, z};
    if (far && reframe(columns, x, z, at.x, at.z, from) !== from) continue;
    const t = holds(columns, at.x, at.z, d).reverse().find(t => t <= from + HANG_REACH && t >= to + HANG_REACH && t < under && hangs(columns, at.x, at.z, t));
    if (t !== undefined) return {d, t, x:at.x, z:at.z};
  }
  return undefined;
}

// The feet of a walker that comes down at (x, z) on the ledge out of the wall
// beside it, as high as t: over its edge, hands on it, into a hang. undefined: something
// else holds it there too, or it has no room to hang.
function letDown(columns:Columns, x:number, z:number, t:number, crouch:boolean):Walker | undefined {
  const on = beside(columns, x, z).filter(b => b.hi === t);
  if (!on.length || on.some(b => !b.lip)) return undefined;
  let top = -Infinity;
  under(x, z, (k, j) => { top = Math.max(top, below(columns, x, z, t, k, j)); });
  if (top === t) return undefined;
  for (const b of on) {
    const p = outside(b, x, z), at = reframe(columns, x, z, p.x, p.z, t), d = opposite(b.lip), f = quantize(at - MANTLE_SPEED * TICK_SECONDS);
    if (holds(columns, p.x, p.z, d).includes(at) && hangs(columns, p.x, p.z, at) && !overlaps(columns, p.x, p.z, f, crouch ? CROUCH : BODY))
      return {x:p.x, z:p.z, y:f, vy:-MANTLE_SPEED, crouch, grip:HANG + d};
  }
  return undefined;
}

// Whether the ledge toward d that the hands let go is behind a walker that fell
// from feet at from to feet at to: they went past one, or none is under them in reach.
const cleared = (columns:Columns, x:number, z:number, from:number, to:number, d:number) => {
  const all = holds(columns, x, z, d);
  return all.some(t => t <= from + HANG_REACH && t > to + HANG_REACH) || !all.some(t => t > to && t <= to + HANG_REACH);
};

// A walker that ducked off an edge, no longer held at (x, z) with feet at y:
// back against that edge and down into a hang from it, at the speed a pull is
// let down, if the hands can hold it and the body has room there. The way it
// came from first; (fromX, fromZ) is where it stood. undefined: it falls.
function lower(columns:Columns, fromX:number, fromZ:number, x:number, z:number, y:number, mx:number, mz:number):Walker | undefined {
  const dx = mx > 0 ? 2 : mx < 0 ? 1 : 0, dz = mz > 0 ? 4 : mz < 0 ? 3 : 0;
  for (const d of Math.abs(mx) >= Math.abs(mz) ? [dx, dz] : [dz, dx]) {
    if (!d) continue;
    const [ax, az] = DIRS[d], lip = beside(columns, fromX, fromZ).find(b => b.lip === opposite(d) && Math.abs(b.hi - reframe(columns, x, z, fromX, fromZ, y)) <= STEP_DOWN);
    const hx = lip ? outside(lip, x, z).x : ax ? quantize(cellOf(fromX + ax * (RADIUS - EDGE)) - ax * (0.5 + RADIUS)) : x;
    const hz = lip ? outside(lip, x, z).z : az ? quantize(cellOf(fromZ + az * (RADIUS - EDGE)) - az * (0.5 + RADIUS)) : z;
    // It went off some other side: that one is still ahead of it.
    if ((hx - x) * ax + (hz - z) * az < -2 * EDGE) continue;
    const at = reframe(columns, x, z, hx, hz, y);
    const t = holds(columns, hx, hz, d).find(t => Math.abs(t - at) <= STEP_DOWN && hangs(columns, hx, hz, t));
    if (t === undefined) continue;
    const f = quantize(Math.min(at, t) - MANTLE_SPEED * TICK_SECONDS);
    if (!overlaps(columns, hx, hz, f, CROUCH)) return {x:hx, z:hz, y:f, vy:-MANTLE_SPEED, crouch:true, grip:HANG + d};
  }
  return undefined;
}

// One step on the ground, for tick() and glide(): as climb() goes, and off an
// edge (STEP_OFF).
function tread(columns:Columns, x:number, z:number, y:number, mx:number, mz:number, act:number, solid:Solid, h:number, step:number,
    slopes:Slopes | undefined, crouch:boolean, hands:boolean):Walker {
  let next = climb(x, z, y, mx, mz, solid, columns, h, step, slopes, act);
  // Up or down onto a ledge or a beam, or beside one, into something else that is there: one way only, or not at all.
  const into = (p:Point3) => (p.x !== x || p.z !== z) && around(columns, p.x, p.z, p.y, h).hit;
  if (beside(columns, next.x, next.z).length + beside(columns, x, z).length && into(next) && !around(columns, x, z, y, h).hit) {
    const one = mx && mz ? climb(x, z, y, mx, 0, solid, columns, h, step, slopes, act) : undefined;
    next = one && !into(one) ? one : mx && mz ? climb(x, z, y, 0, mz, solid, columns, h, step, slopes, act) : {x, z, y};
    if (into(next)) next = {x, z, y};
  }
  const on = bearing(columns, next.x, next.z, next.y);
  if ((next.x === x && next.z === z) || on >= next.y - STEP_DOWN) return {x:next.x, z:next.z, y:next.y, vy:0, crouch, grip:0};
  // Something beside it still holds it, a little higher: up onto that, not down through it.
  const up = leans(columns, next.x, next.z, next.y);
  if (up !== undefined) return overlaps(columns, next.x, next.z, up, h) ? {x, z, y, vy:0, crouch, grip:0} : {x:next.x, z:next.z, y:up, vy:0, crouch, grip:0};
  // Off the side of a ledge or a beam it goes as off any edge (leaves), along it otherwise.
  if (!(act & DUCK) && next.y - on > STEP_OFF && beside(columns, x, z).length) {
    for (const [ax, az] of mx && mz ? [[mx, 0], [0, mz]] : []) {
      const to = climb(x, z, y, ax, az, solid, columns, h, step, slopes, act);
      if (!into(to) && bearing(columns, to.x, to.z, to.y) >= to.y - STEP_DOWN) return {x:to.x, z:to.z, y:to.y, vy:0, crouch, grip:0};
    }
    return {x, z, y, vy:0, crouch, grip:0};
  }
  const hung = act & DUCK && hands ? lower(columns, x, z, next.x, next.z, next.y, mx, mz) : undefined;
  return hung ?? {x:next.x, z:next.z, y:next.y, vy:-1 / GRID, crouch, grip:next.y - on <= STEP_OFF ? STEPPED : 0};
}

// One tick hanging toward d: ducking (but for the duck it began with, held
// since: began) or busy hands let go; a press of jump, held, pulls up, onto the ledge once the feet
// reach it if there is room to stand there; otherwise, also with a jump held since
// before the catch, down to the hang, and along it as (mx, mz) asks. vy: how it came to be there.
function hang(columns:Columns, x:number, z:number, y:number, vy:number, d:number, mx:number, mz:number, act:number, solid:Solid, crouch:boolean, hands:boolean, began:boolean):Walker {
  if (crouch && !(act & DUCK) && !around(columns, x, z, y, BODY).hit) crouch = false;
  const held = hands ? gripped(columns, x, z, y, d, solid) : undefined;
  if (!held) return {x, z, y, vy:-1 / GRID, crouch, grip:SPENT};
  if (act & DUCK && !began) return {x, z, y, vy:-1 / GRID, crouch, grip:DROPPED + LEFT * (5 + d)};
  const extra = began && act & DUCK ? crouch ? 0 : KEPT : crouch ? LEFT : 0, grip = HANG + d + extra;
  const t = held.t, rest = quantize(t - HANG_REACH);
  // Jump held pulls up only since a press while the hands were on this ledge: it goes on, or is as far up as it gets.
  if (act & HOLD && (act & JUMP || vy > 0 || vy === 0 && y > rest + EDGE)) {
    // As high as its edge, the feet go on up a slope as a mantle does.
    const clear = atop(columns, x, z, y, d, held, solid), top = Math.min(t, held.on);
    let cap = clear ? top : quantize(t - 1), stop = NaN;
    // Up to where the next one over it can be held: that takes a press of its own.
    if (!clear) for (const over of holds(columns, x, z, d)) {
      const next = quantize(over - HANG_REACH);
      if (over > t && next > y && next < cap && hangs(columns, x, z, over)) { cap = stop = next; break; }
    }
    const ceiling = around(columns, x, z, y, BODY).ceiling;
    if (cap + BODY > ceiling) cap = Math.floor((ceiling - BODY) * GRID) / GRID;
    const f = Math.max(y, Math.min(cap, quantize(y + MANTLE_SPEED * TICK_SECONDS)));
    if (clear && f === top) return {x, z, y:f, vy:f < held.on ? MANTLE_SPEED : 0, crouch, grip:d};
    return {x, z, y:f, vy:f > y && f !== stop ? MANTLE_SPEED : 0, crouch, grip};
  }
  const f = y <= rest ? y : Math.max(rest, quantize(y - MANTLE_SPEED * TICK_SECONDS));
  if (f === y) {
    const next = shimmy(columns, x, z, y, d, mx, mz, solid);
    if (next) return {x:next.x, z:next.z, y:next.y, vy:0, crouch, grip:HANG + next.d + extra};
  }
  return {x, z, y:f, vy:f < y ? -MANTLE_SPEED : 0, crouch, grip};
}

// Whether a walker could hang at (x, z), feet at y, by the ledge toward d, so
// many cells along, that is as high as its hands.
function hangable(columns:Columns, x:number, z:number, y:number, d:number, over:number, solid:Solid) {
  let blocked = false;
  under(x, z, (k, j) => { if (solid(k, j)) blocked = true; });
  const t = holds(columns, x, z, d, over).find(t => Math.abs(t - HANG_REACH - y) <= EDGE);
  return !blocked && t !== undefined && hangs(columns, x, z, t);
}

// One tick along the ledge toward d that a walker at (x, z) hangs from, feet at
// y, and round its corners: where it is then, and the way to the ledge it holds
// there. undefined: it stays.
function shimmy(columns:Columns, x:number, z:number, y:number, d:number, mx:number, mz:number, solid:Solid):{x:number, z:number, y:number, d:number} | undefined {
  const [dx, dz] = DIRS[d], into = Math.abs(mx * dx + mz * dz), side = dx ? mz : mx;
  // Looking a little askew at the wall it pushes into, it stays.
  if (Math.abs(side) * 2 <= into) return undefined;
  const held = gripped(columns, x, z, y, d, solid);
  if (!held) return undefined;
  const s = side > 0 ? 1 : -1, at = dx ? z : x, here = cellOf(at);
  const far = Math.abs(side) * SHIMMY_SPEED * TICK_SECONDS / Math.max(Math.sqrt(mx * mx + mz * mz), INPUT_SCALE);
  const shut = (k:number, j:number) => solid(k, j) || obstructs(columns, x, z, y, HANG_REACH, k, j);
  let to = axis(at, dx ? x : z, s * far, dx ? (a, c) => shut(c, a) : shut);
  to = clip(columns, x, z, y, HANG_REACH, 0, to, dx ? 'z' : 'x');
  // The ways along: ahead and back, as DIRS.
  const ahead = dx ? s > 0 ? 3 : 4 : s > 0 ? 1 : 2, back = ahead % 2 ? ahead + 1 : ahead - 1;
  const place = (v:number, out = 0) => ({x:dx ? quantize(x + dx * out) : quantize(v), z:dz ? quantize(z + dz * out) : quantize(v)});
  const feet = (p:Point) => reframe(columns, x, z, p.x, p.z, y);
  const could = (p:Point, d:number, over:number) => hangable(columns, p.x, p.z, feet(p), d, over, solid);
  let next = d;
  const lead = cellOf(to + s * HAND), end = s > 0 ? held.to : held.from;
  if ((held.lip === undefined ? s * (here + held.over - lead) <= 0 : s * (to + s * HAND - end) > 0) && !could({x, z}, d, lead - here)) {
    // The ledge ends here. Round its corner, if the hands can go on along the next side of what they hold.
    const corner = end + s * RADIUS, round = place(corner);
    if (could(round, back, dx || dz) && could(place(corner, RADIUS + HAND), back, 0) && gripped(columns, round.x, round.z, feet(round), back, solid)) {
      if (s * (to - corner) >= -EDGE) { to = corner; next = back; }
    } else to = s > 0 ? Math.max(at, Math.min(to, end - HAND)) : Math.min(at, Math.max(to, end + HAND));
  } else if (Math.abs(side) > into && s * (to - at) < far - 2 * EDGE && could(place(to), ahead, 0)) next = ahead;
  const p = place(to), f = feet(p);
  if (next === d && p.x === x && p.z === z) return undefined;
  const there = gripped(columns, p.x, p.z, f, next, solid);
  if (!there) return undefined;
  const rest = quantize(there.t - HANG_REACH);
  return {x:p.x, z:p.z, y:Math.abs(rest - f) <= EDGE ? rest : f, d:next};
}

// One tick on a tagged face toward d: hang from a ledge in reach of the
// hands, else top out as a mantle where a ledge is
// in reach with room on it, else rise, a cube under the surface's top at
// most and never into a ceiling. With nothing left to hold, let go.
function clamber(columns:Columns, x:number, z:number, y:number, d:number, solid:Solid, crouch:boolean):Walker {
  const top = surface(columns, x, z, y, BODY, d);
  if (top === undefined) return {x, z, y, vy:-1 / GRID, crouch, grip:SPENT};
  let f = Math.min(quantize(y + CLIMB_SPEED * TICK_SECONDS), quantize(top - 1));
  const ceiling = around(columns, x, z, y, BODY).ceiling;
  if (f + BODY > ceiling) f = Math.floor((ceiling - BODY) * GRID) / GRID;
  if (f < y) f = y;
  // A ledge to hang from ends the climb there, with the hands on it.
  if (holding(columns, x, z, f, d) !== undefined) return hang(columns, x, z, f, -1 / GRID, d, 0, 0, 0, solid, crouch, true, false);
  const up = ledge(columns, x, z, y, d, y, solid);
  if (up) {
    const f = Math.min(up.t, quantize(y + MANTLE_SPEED * TICK_SECONDS));
    return {x, z, y:f, vy:f === up.t ? 0 : MANTLE_SPEED, crouch, grip:d};
  }
  return {x, z, y:f, vy:f > y ? CLIMB_SPEED : 0, crouch, grip:CLIMB + d};
}

// Wallrunning. In the air with the run key held (SPRINT) beside a wall, whether
// or not it is asked to go anywhere, a character with free hands and wallrun time left rises under half gravity, and falls
// with part of its speed taken off every tick (the damper: 0.2 settles at 4
// cells a second).
// It is never pushed up or moved to the wall: a jump goes on from the speed it
// had. Every such tick uses one of the character's; the tick a jump starts
// doesn't, nor one with the key let go, with no wall beside it or with the hands
// on a ledge or a climbable face, so it can be spent a little at a time. Only
// standing on ground that holds it gives a character its whole time back:
// not the air, the wall, a slope it slides down or somebody's head.
// Hands are free as they are for a ledge (move's hands: no weapon or shield
// drawn). The tick they are busy a wallrun is over: gravity is whole again,
// nothing more is used, and jump pressed leaps off nothing, also once they are
// free again, until it has run a wall anew. Letting go of the run key does the
// same, and no more.
// A wall is a cube or a solid tile that overlaps the body's own height, within
// WALLRUN_REACH of its side. Ground, deep water, chunks that haven't arrived
// and other characters are none.
export const WALLRUN_REACH = 1 / 16;
export const WALLRUN_DAMPER = 0.2;
/** Wallrunning for one character: the ticks it has in all, the part of its
 * falling speed a tick takes off (0 to 1), and how high the solid tile over a
 * cell stands on its ground, 0 for none. */
export type Wallrun = {ticks:number, damper:number, wall:(x:number, z:number) => number, jump?:Walljump};
/** The whole ticks in some seconds of wallrunning. */
export const wallrunTicks = (seconds:number) => Math.floor(seconds / TICK_SECONDS + 0.5);

// Feathering. In the air with jump held (HOLD), a character with feather time
// left has half the gravity, up and down, whatever is beside it or in its hands.
// It never adds speed, so it is no second jump. Every such tick uses one of its
// own; the tick a jump starts doesn't, nor one on the ground, mantling,
// climbing or hanging. Letting go stops the count, and what gives a wallrun its
// time back gives this back too: standing on ground that holds it.
// The two are apart, each with its own key and time, and where both go on both
// count: up a wall a quarter of the gravity, down it the damper on a fall under
// half of it (0.2 settles at 2 cells a second).
/** The whole ticks in some seconds of feathering. */
export const featherTicks = wallrunTicks;

// Running and sliding. A wallrunning character does one or the other, by how it
// really moves and not by what it is asked for: rising, or going along the wall
// fast, it runs; falling with little or no way along it, it slides. RUN_START
// cells a second along the wall make a run of a slide, and it stays one down to
// RUN_KEEP, so that a speed in between doesn't flicker. Everything that tells
// the two apart goes by this: the leap below, poses and sounds.
// ride keeps it as one whole number: what it does (RUN, SLIDE or 0), the wall as
// DIRS, toward it, and how many leaps off walls it has made since it last stood
// on stable ground, so that whoever watches sees each of them. A character stays
// with the wall it was on while that is in reach; else, of several, it takes the
// one it pushes toward most.
export const RUN = 1, SLIDE = 2;
/** And what somebody sliding along the ground does (run above), on no wall. */
export const SKIDS = 3;
export const RUN_START = 3.5, RUN_KEEP = 2.5;
const LEAPS = 32;
export const riding = (state:number, wall:number, leaps:number) => state + 4 * wall + LEAPS * leaps;
/** What a walker's ride says: state is 0 for neither, RUN or SLIDE; wall the
 * way to the wall, 1 to 4 for +x, -x, +z and -z, or 0; leaps the count. On the
 * ground state is SKIDS for whoever slides along it, and in the air for whoever a leap carries. */
export function rideOf(w:{ride?:number}) {
  const ride = w.ride ?? 0;
  return {state:ride % 4, wall:Math.floor(ride % LEAPS / 4), leaps:Math.floor(ride / LEAPS)};
}
/** The same, off the wall: only its leaps are left. */
export const unridden = (ride = 0) => ride - ride % LEAPS;

// The tick from `before` to `after`, with what it did on its wall by how far it
// went. Its time to leap off (kick below) goes by the same.
function rated(before:Walker, after:Walker):Walker {
  const {wall, leaps} = rideOf(after);
  if (!wall) return after;
  const along = Math.abs(DIRS[wall][0] ? after.z - before.z : after.x - before.x) / TICK_SECONDS;
  const ran = rideOf(before).state === RUN || graceOf(before.kick).state === RUN;
  const state = after.vy > 0 || along >= (ran ? RUN_KEEP : RUN_START) ? RUN : SLIDE;
  const next = {...after, ride:riding(state, wall, leaps)};
  if (after.kick) next.kick = after.kick - after.kick % KICK + 4 * state + wall;
  return next;
}

// Walljumping. A press of jump (JUMP) on a wallrun leaps off the wall, whatever
// way the character is asked to go. A run leaps up, at `up`, and goes on across
// as it is asked to: nothing pushes it off the wall. A slide leaps straight out
// from the wall's face, at `out` for `push` ticks in place of what it asks for,
// and falls as it did. Either costs WALLJUMP_TICKS of the wallrun time, and takes
// more than that left; the tick it leaps on is no wallrun, so it uses no more.
// The wall must still stand in the cell next to the walker's own, and there must
// be room for the leap's first tick: over the head for a run, out from the wall
// for a slide. Without those the press does nothing, and uses nothing. Where the
// same press pulls it up (jump held, into a ledge or a climbable face in reach),
// it does that instead.
// Only the press counts: jump held on (HOLD) leaps no second time, and feathers
// as anywhere. Letting go of the run key ends the wallrun and does nothing else.
// With it still held, a character that comes off its wall may leap for `grace`
// ticks after the last one it ran; a leap ends that, and the next one takes
// another wallrun, which one up off a run goes straight on with. So do busy
// hands; a leap already made goes on. One out ends early against something or on
// another wallrun.
// kick is 0, or KICK * ticks + d for a leap that goes on so long toward DIRS[d],
// or KICK * ticks + 4 * RUN or SLIDE + d for the ticks in which a press may
// still leap off the wall toward DIRS[d], after a run or a slide.
export type Walljump = {up:number, out:number, push:number, grace:number};
/** A leap's numbers in a game that names none: seconds for push and grace. */
export const WALLJUMP = {up:JUMP_SPEED, out:6, push:0.3, grace:0.15};
/** The same in ticks, for a leap by a character with no wallrun of its own. */
export const LEAP:Walljump = {up:WALLJUMP.up, out:WALLJUMP.out, push:wallrunTicks(WALLJUMP.push), grace:wallrunTicks(WALLJUMP.grace)};
/** What a leap costs: one second of wallrunning. */
export const WALLJUMP_TICKS = 20;
export const KICK = 16;
/** The way a kick carries its walker out from a wall, as DIRS; 0 for none. */
export const leaping = (kick = 0) => kick % KICK <= 4 ? kick % KICK : 0;
// What a kick is instead after a jump straight up from a ledge with room on it, for as many ticks
// as that rises, while jump stays held: pushing toward that ledge, or, with no push at all, once
// only UPON_LEFT of them are left, the same press pulls up onto it. A tap only jumps.
const UPON = 3, UPON_TICKS = 8, UPON_LEFT = 5;
/** The way to the ledge somebody in the air has just jumped up from to get onto, as DIRS; 0 for none. */
export const upon = (kick = 0) => kick >= KICK && (kick - 1) % KICK >= 4 * UPON ? (kick - 1) % 4 + 1 : 0;
/** The input that gets somebody up onto what their hands are on, tick by tick, by one press of jump;
 * undefined with nothing in them to pull up on. */
export function pullUp(w:Walker):{mx:number, mz:number, act:number} | undefined {
  const grip = w.grip ?? 0, d = upon(w.kick) || (slung(grip) ? 0 : hanging(grip) ? handsOn(grip) - HANG : grip <= 4 ? grip : 0);
  return d ? {mx:DIRS[d][0] * INPUT_SCALE, mz:DIRS[d][1] * INPUT_SCALE, act:hanging(grip) && w.vy <= 0 ? JUMP | HOLD : HOLD} : undefined;
}
// The wall a kick may still leap off, and what was done on it.
function graceOf(kick = 0) {
  const code = kick % KICK;
  return code > 4 && code <= 12 ? {state:code <= 8 ? RUN : SLIDE, wall:(code - 1) % 4 + 1} : {state:0, wall:0};
}
/** An act bit of bodies.ts alone, never a client's: somebody is in the way of
 * a leap out, so there is none, or it hangs in the air. */
export const STAY = 256;
/** The other one: somebody else's body holds this one up or down, so it isn't
 * free in the air, and may be crouched there as on the ground. */
export const LOW = 1024;

/** The kick that sends a body at (x, z), feet at y and h tall, straight out
 * from the wall or face toward DIRS[d] beside it, or 0 with no room for a tick
 * of it: for a walljump off a slide, and for whoever leaps off anything else
 * they hold on to. */
export function pushOff(columns:Columns, x:number, z:number, y:number, h:number, d:number, solid:Solid, slopes?:Slopes, leap:Walljump = LEAP):number {
  const way = d % 2 ? d + 1 : d - 1, far = leap.out * TICK_SECONDS;
  const tx = x + DIRS[way][0] * far, tz = z + DIRS[way][1] * far;
  const to = airAxis(columns, x, z, y, h, DIRS[way][0] * far, DIRS[way][1] * far, solid, slopes);
  if (Math.abs(to.x - tx) > 2 * EDGE || Math.abs(to.z - tz) > 2 * EDGE) return 0;
  return KICK * leap.push + way;
}

/** A walljump off the wall toward DIRS[d] by a body at (x, z), feet at y and h
 * tall, that ran (RUN) or slid (SLIDE) on it: its new vy and kick, and the
 * wallrun ticks used and leaps made after it; or undefined, with nothing used,
 * when it can't. The one rule for whoever decides to leap: a press of jump
 * goes through it, and a search for a way asks it the same. stay: somebody
 * stands where it would go. */
export function leapOff(columns:Columns, x:number, z:number, y:number, h:number, vy:number, d:number, state:number, had:{used:number, leaps:number},
    wallrun:Wallrun, solid:Solid, slopes?:Slopes, stay = false):{vy:number, kick:number, used:number, leaps:number} | undefined {
  const leap = wallrun.jump, [dx, dz] = DIRS[d];
  if (!leap || wallrun.ticks - had.used <= WALLJUMP_TICKS) return undefined;
  if (!flank(columns, x, z, y, h, wallrun.wall, d, cellOf(dx ? x : z) + dx + dz)) return undefined;
  let kick = 0;
  if (state === SLIDE) {
    if (!stay) kick = pushOff(columns, x, z, y, h, d, solid, slopes, leap);
    if (!kick) return undefined;
  } else {
    if (state !== RUN || vy >= leap.up || y + leap.up * TICK_SECONDS + h > around(columns, x, z, y, h).ceiling) return undefined;
    vy = leap.up;
  }
  return {vy, kick, used:had.used + WALLJUMP_TICKS, leaps:had.leaps + 1};
}

// Whether a wall stands in the row of cells `next` along DIRS[d], beside a body
// at (x, z), feet at f and h tall, that doesn't reach into it.
function flank(columns:Columns, x:number, z:number, f:number, h:number, wall:Wallrun['wall'], d:number, next:number) {
  const centre = columns(cellOf(x), cellOf(z));
  const stands = (k:number, j:number) => {
    const col = columns(k, j);
    const shift = shiftAt(columns,x,z,centre,col);
    const ground = groundAt(columns,x,z,centre,col,shift);
    if (ground <= f && ground + quantize(wall(k, j)) > f) return true;
    if (!col) return false;
    const tx = clamp(x, k - 0.5, k + 0.5), tz = clamp(z, j - 0.5, j + 0.5);
    return col.spans.some(s => s.beam === undefined && s.lo + shift < f + h && topOf(s, tx, tz) + shift > f);
  };
  const [dx, dz] = DIRS[d], along = dx ? x : z, across = dx ? z : x;
  // The edge of a ledge out of one is as good.
  if (boxes(columns, !!centre, x + (dx > 0 ? RADIUS - EDGE : dx < 0 ? -RADIUS - WALLRUN_REACH : -RADIUS + EDGE), x + (dx > 0 ? RADIUS + WALLRUN_REACH : dx < 0 ? -RADIUS + EDGE : RADIUS - EDGE),
      z + (dz > 0 ? RADIUS - EDGE : dz < 0 ? -RADIUS - WALLRUN_REACH : -RADIUS + EDGE), z + (dz > 0 ? RADIUS + WALLRUN_REACH : dz < 0 ? -RADIUS + EDGE : RADIUS - EDGE), x, z)
    .some(b => b.lip === opposite(d) && b.lo < f + h && b.hi > f)) return true;
  if (next === cellOf(along + (dx + dz) * (RADIUS - EDGE))) return false;
  for (let c = cellOf(across - RADIUS + EDGE); c <= cellOf(across + RADIUS - EDGE); c++)
    if (dx ? stands(next, c) : stands(c, next)) return true;
  return false;
}

// The wall that body has within WALLRUN_REACH of its side, as DIRS, or 0: the
// one toward `was` if it is there, else the one it pushes toward most.
function flanked(columns:Columns, x:number, z:number, f:number, h:number, mx:number, mz:number, wall:Wallrun['wall'], was:number) {
  let found = 0, most = 0;
  for (let d = 1; d <= 4; d++) {
    const [dx, dz] = DIRS[d], into = mx * dx + mz * dz;
    if (!flank(columns, x, z, f, h, wall, d, cellOf((dx ? x : z) + (dx + dz) * (RADIUS + WALLRUN_REACH)))) continue;
    if (d === was) return d;
    if (!found || into > most) { found = d; most = into; }
  }
  return found;
}

/** One tick of walking, jumping and crouching (stepIntent). On a surface it
 * walks as climb() does, with the body's height and speed. A jump, or a
 * walker left with nothing under it, moves under gravity until it lands.
 * sprint: how far a SPRINT tick goes, in cells; 0 for a game without one.
 * slopes: the ground's, in a game with ground too steep to stand on.
 * wallrun: this character's, if it has any. feather: the ticks it can feather for. */
export function move(w:Walker, mx:number, mz:number, act:number, solid:Solid, columns:Columns, hands = true, sprint = 0, slopes?:Slopes, wallrun?:Wallrun, feather = 0):Walker {
  if (act & GLIDE) return glide(w, mx, mz, act, solid, columns, hands, sprint, slopes);
  const ran = {used:w.wallran ?? 0, kick:0, wall:0, leaps:rideOf(w).leaps, feathered:w.feathered ?? 0};
  const {wallran:_, ...next} = upright(tick(w, mx, mz, act, solid, columns, hands, sprint, slopes, wallrun, feather, ran), act, columns);
  // Hanging gives back what the ground does.
  if (hanging(next.grip ?? 0)) ran.used = ran.leaps = ran.feathered = 0;
  if (ran.used > 0) (next as Walker).wallran = ran.used;
  if (ran.feathered > 0) next.feathered = ran.feathered;
  if (ran.kick > 0) next.kick = ran.kick;
  if (ran.wall > 0 || ran.leaps > 0) next.ride = riding(0, ran.wall, ran.leaps);
  return rated(w, next);
}

/** Nobody is crouched in the open air: a walker that is, with room to stand up
 * where it is, stands. Hands on a ledge or a face hold it as they did. */
export function upright(w:Walker, act:number, columns:Columns):Walker {
  if (!w.crouch || w.vy === 0 || act & LOW || clinging(w.grip ?? 0) || around(columns, w.x, w.z, w.y, BODY).hit) return w;
  return {...w, crouch:false};
}

// One more step across within a tick (run above). A slope carries the walker
// itself, and in the air it stops short of what rises into it: the next tick
// lands on that, as it would have.
function glide(w:Walker, mx:number, mz:number, act:number, solid:Solid, columns:Columns, hands:boolean, step:number, slopes?:Slopes):Walker {
  const {x, z, y} = w, h = heightOf(w);
  if (w.vy === 0) {
    if (slopes && downhill(slopes, columns, solid, cellOf(x), cellOf(z))) return w;
    return upright({...w, ...tread(columns, x, z, y, mx, mz, act, solid, h, step, slopes, w.crouch, hands)}, act, columns);
  }
  const scale = step / Math.max(Math.sqrt(mx * mx + mz * mz), INPUT_SCALE);
  const to = airAxis(columns, x, z, y, h, mx * scale, mz * scale, solid, slopes, w.grip === STEPPED);
  const f = reframe(columns, x, z, to.x, to.z, y);
  return overlaps(columns, to.x, to.z, f, h) ? w : {...w, x:to.x, z:to.z, y:f};
}

// The kick of a leap straight out from the face toward DIRS[d], which the hands
// hold, or 0: not without room out there, nor with somebody in the way (STAY).
function springs(columns:Columns, x:number, z:number, y:number, crouch:boolean, d:number, act:number, solid:Solid, slopes:Slopes | undefined, leap?:Walljump) {
  return act & STAY ? 0 : pushOff(columns, x, z, y, heightOf({crouch:crouch && around(columns, x, z, y, BODY).hit}), d, solid, slopes, leap);
}

// What a walker hanging toward d, feet at y, has its hands on: how high it is
// (t), whether it stands on something, a block or the ground right under the cube
// of it that they hold (footed), and how high its underside is where there is
// nothing for a cube over or under it either (open), as at the edge of a floor.
function handhold(columns:Columns, x:number, z:number, y:number, d:number, solid:Solid):{held:Hold, footed:boolean, open?:number} | undefined {
  const held = gripped(columns, x, z, y, d, solid);
  if (!held) return undefined;
  const {k, j, lip} = held, [dx, dz] = DIRS[d];
  const lx = dx ? k - dx * 0.5 : clamp(x, k - 0.5, k + 0.5), lz = dz ? j - dz * 0.5 : clamp(z, j - 0.5, j + 0.5);
  const centre = columns(cellOf(x), cellOf(z)), col = columns(k, j);
  if (!col) return {held, footed:false};
  // The block it holds, or that the ledge in its hands is out of.
  const shift = - (centre ? 0 : ground(columns,x,z,col.base)), top = held.hi, spans = col.spans.filter(s => s.beam === undefined);
  let under = top - 1, lo = -Infinity;
  for (const s of spans) if (quantize(topOf(s, lx, lz) + shift) === top) { under = Math.max(under, s.lo + shift); lo = Math.max(lo, s.lo + shift); }
  if (col.base + shift >= under || spans.some(s => s.lo + shift < under && topOf(s, lx, lz) + shift >= under)) return {held, footed:true};
  const clear = col.base + shift < lo - 1 && !spans.some(s => s.lo + shift < top + 1 && topOf(s, lx, lz) + shift > lo - 1 && quantize(topOf(s, lx, lz) + shift) !== top);
  return {held, footed:false, open:clear ? Math.min(lo, lip ?? lo) : undefined};
}

// What a press of jump does for a walker hanging toward d, looking as act says:
// the speed up and the kick it leaves with, and the feet it leaves from.
// undefined: no jump from there.
function hangLeap(columns:Columns, x:number, z:number, y:number, crouch:boolean, d:number, act:number, solid:Solid, slopes:Slopes | undefined,
    leap:Walljump = LEAP):{y:number, vy:number, kick:number} | undefined {
  const on = handhold(columns, x, z, y, d, solid), away = d % 2 ? d + 1 : d - 1;
  if (!on) return undefined;
  // Under the ledge at once, so that it isn't what the hands catch first.
  const low = y - 1 / GRID;
  if (!on.footed) {
    if (act & (AWAY | PLUS | MINUS | STAY) || on.open === undefined) return undefined;
    // Forward under a thin floor: down as far as that takes, at most a step.
    const f = Math.min(low, Math.floor((on.open - BODY) * GRID) / GRID);
    const kick = y - f <= STEP_UP && !overlaps(columns, x, z, f, BODY) ? pushOff(columns, x, z, f, BODY, away, solid, slopes, leap) : 0;
    return kick ? {y:f, vy:-1 / GRID, kick} : undefined;
  }
  if (act & AWAY) {
    const kick = springs(columns, x, z, y, crouch, d, act, solid, slopes, leap);
    return kick ? {y:low, vy:-1 / GRID, kick} : undefined;
  }
  // Up, or up and along: only with room over the head to start with.
  const h = heightOf({crouch:crouch && around(columns, x, z, y, BODY).hit}), up = act & (PLUS | MINUS) ? leap.up : JUMP_SPEED;
  if (quantize(y + (up - GRAVITY * TICK_SECONDS) * TICK_SECONDS) + h > around(columns, x, z, y, h).ceiling) return undefined;
  // Jump held on goes on up onto the ledge it left, if there is room on it.
  if (!(act & (PLUS | MINUS))) return {y, vy:up, kick:act & HOLD && atop(columns, x, z, y, d, on.held, solid) ? KICK * UPON_TICKS + 4 * UPON + d : 0};
  const kick = springs(columns, x, z, y, crouch, (DIRS[d][0] ? 3 : 1) + (act & PLUS ? 1 : 0), act, solid, slopes, leap);
  return kick ? {y, vy:up, kick} : undefined;
}

// The beams over the cell (x, z) is in, and how low their undersides are in its frame.
const rails = (columns:Columns, x:number, z:number) => {
  const col = columns(cellOf(x), cellOf(z));
  return (col?.spans ?? []).filter(s => s.beam !== undefined).map(s => ({lo:s.lo, ways:s.beam!}));
};
// The feet of one that hangs under a beam as low as lo, or undefined with no room there.
function slings(columns:Columns, x:number, z:number, lo:number) {
  const f = Math.floor((lo - BEAM_HANG) * GRID) / GRID, at = around(columns, x, z, f, BEAM_HANG);
  return !overlaps(columns, x, z, f, BODY) && at.ceiling >= lo && at.floor < f - STEP_UP ? f : undefined;
}
/** Everything somebody could hang from with its middle over cell (k, j)'s, whatever brings it there: the place, feet and grip
 * it hangs there with, still. For whoever looks for a way by the hands (handholds.ts). */
export function handholds(columns:Columns, k:number, j:number):(Point3 & {grip:number})[] {
  const out:(Point3 & {grip:number})[] = [];
  // Up against the next cell, or outside a ledge out of its wall.
  for (let d = 1; d <= 4; d++) for (const off of [0.5 - RADIUS, 0.5 - RADIUS - LIP]) {
    const x = quantize(k + DIRS[d][0] * off), z = quantize(j + DIRS[d][1] * off);
    for (const h of holdings(columns, x, z, d)) if ((h.lip === undefined) === off > EDGE && h.lo > -Infinity && hangs(columns, x, z, h.t))
      out.push({x, z, y:quantize(h.t - HANG_REACH), grip:HANG + d});
  }
  for (const {lo, ways} of rails(columns, k, j)) {
    const y = slings(columns, k, j, lo);
    if (y !== undefined) for (const d of [1, 3]) if (ways & (d === 1 ? 3 : 12)) out.push({x:k, z:j, y, grip:SLUNG + HANG + d});
  }
  return out;
}
// The beam a walker falling from feet at from to feet at to has its hands pass,
// within BEAM_REACH: where its feet hang, and the way it runs there, as DIRS 1 or 3.
function strung(columns:Columns, x:number, z:number, from:number, to:number, mx:number, mz:number) {
  const px = x - cellOf(x), pz = z - cellOf(z);
  let best:{f:number, d:number} | undefined, least = BEAM_REACH + EDGE;
  for (const {lo, ways} of rails(columns, x, z)) {
    const f = slings(columns, x, z, lo);
    if (f === undefined || f > from || f < to || best && f < best.f) continue;
    for (const d of Math.abs(mz) > Math.abs(mx) ? [3, 1] : [1, 3]) {
      const run = d === 1 ? ways & 3 || !(ways & 12) : ways & 12, plus = d === 1 ? 1 : 4, a = d === 1 ? px : pz, c = d === 1 ? pz : px;
      if (!run) continue;
      const e = a - clamp(a, ways & 2 * plus ? -0.5 : 0, ways & plus ? 0.5 : 0), off = Math.sqrt(c * c + e * e);
      if (off < least - EDGE) { least = off; best = {f, d}; }
    }
  }
  return best;
}

// One tick hanging under a beam that runs toward d (1 or 3): as hang() lets go;
// otherwise the hands come to its middle line, and go along it as (mx, mz) asks.
function sling(columns:Columns, x:number, z:number, y:number, d:number, mx:number, mz:number, act:number, solid:Solid, hands:boolean, began:boolean):Walker {
  const on = hands ? rails(columns, x, z).find(r => slings(columns, x, z, r.lo) === y) : undefined;
  if (!on) return {x, z, y, vy:-1 / GRID, crouch:false, grip:SPENT};
  // Under it at once, so that it isn't what the hands catch first.
  if (act & DUCK && !began) return {x, z, y:y - 1 / GRID, vy:-1 / GRID, crouch:false, grip:DROPPED + 5 * LEFT};
  const extra = SLUNG + (began && act & DUCK ? KEPT : 0), pace = SHIMMY_SPEED * TICK_SECONDS;
  const length = Math.sqrt(mx * mx + mz * mz), far = pace * Math.min(1, length / INPUT_SCALE);
  // The way it is asked to go, and what the beam does that way.
  const go = !length ? 0 : Math.abs(mz) > Math.abs(mx) ? mz > 0 ? 3 : 4 : mx > 0 ? 1 : 2, arm = go ? on.ways & 1 << go - 1 : 0;
  const k = cellOf(x), j = cellOf(z), px = x - k, pz = z - j, toward = (v:number, to:number, by:number) => v > to ? Math.max(to, v - by) : Math.min(to, v + by);
  let a = d === 1 ? px : pz, way = d;
  if (go && (go > 2) === (d === 3)) {
    const s = go % 2 ? 1 : -1, [ex, ez] = DIRS[go];
    // On into the next one if they meet there.
    const meets = arm && columns(k + ex, j + ez)?.spans.some(b => b.beam !== undefined && b.beam & 1 << opposite(go) - 1 && Math.abs(b.lo - on.lo) <= EDGE);
    a = meets ? a + s * far : s > 0 ? Math.max(Math.min(a, 0.5), Math.min(arm ? 0.5 - HAND : 0, a + far)) : Math.min(Math.max(a, -0.5), Math.max(arm ? HAND - 0.5 : 0, a - far));
  } else if (arm) {
    a = toward(a, 0, far);
    if (a === 0) way = go > 2 ? 3 : 1;
  }
  const c = toward(d === 1 ? pz : px, 0, pace);
  const at = airAxis(columns, x, z, y, BODY, (d === 1 ? a - px : c - px), (d === 1 ? c - pz : a - pz), solid);
  const f = reframe(columns, x, z, at.x, at.z, y);
  const holdsOn = rails(columns, at.x, at.z).some(r => slings(columns, at.x, at.z, r.lo) === f);
  if (holdsOn && (at.x !== x || at.z !== z || way !== d)) return {x:at.x, z:at.z, y:f, vy:0, crouch:false, grip:HANG + way + extra};
  // As far as it goes: onto a ledge there.
  if (go && holding(columns, x, z, y, go) !== undefined) return {x, z, y, vy:-MANTLE_SPEED, crouch:false, grip:HANG + go + extra - SLUNG};
  return {x, z, y, vy:0, crouch:false, grip:HANG + d + extra};
}

// move() itself. ran: the wallrun and feather ticks used and the leaps made,
// which this one may add to or clear, and the kick and the wall it leaves.
function tick(w:Walker, mx:number, mz:number, act:number, solid:Solid, columns:Columns, hands:boolean, sprint:number, slopes:Slopes | undefined,
    wallrun:Wallrun | undefined, feather:number, ran:{used:number, kick:number, wall:number, leaps:number, feathered:number}):Walker {
  let {x, z, y, vy, crouch} = w;
  let grip = w.grip ?? 0;
  // What a leap goes by; set here when one lets go of a face or a ledge, which
  // then goes on below as any other does.
  let kick = w.kick ?? 0;
  const held = hanging(grip) || climbing(grip);
  if (held) {
    const hung = hanging(grip), d = handsOn(grip) - (hung ? HANG : CLIMB);
    // Ducking lets go, but for the duck a hang began with; so does a face that is gone.
    const began = keeping(grip, crouch);
    if (slung(grip)) return sling(columns, x, z, y, d, mx, mz, act, solid, hands, began);
    const holds = hands && (!(act & DUCK) || began) && (hung || surface(columns, x, z, y, BODY, d) !== undefined);
    const gone = holds && act & JUMP && hung ? hangLeap(columns, x, z, y, crouch, d, act, solid, slopes, wallrun?.jump) : undefined;
    kick = gone ? gone.kick : holds && act & JUMP && !hung ? springs(columns, x, z, y, crouch, d, act, solid, slopes, wallrun?.jump) : 0;
    if (!gone && !kick) {
      if (hung) return hang(columns, x, z, y, vy, d, mx, mz, act, solid, crouch, hands, began);
      // Still climbing: jump held, pushing toward the face.
      if (holds && act & HOLD && mx * DIRS[d][0] + mz * DIRS[d][1] > 0) return clamber(columns, x, z, y, d, solid, crouch);
      const left = !holds || act & HOLD ? 0 : grip < LEFT ? LOOSE : Math.floor(grip / LEFT) - 1;
      return left > 0 ? {x, z, y, vy:0, crouch, grip:CLIMB + d + LEFT * left} : {x, z, y, vy:-1 / GRID, crouch, grip:SPENT};
    }
    vy = gone ? gone.vy : -1 / GRID; grip = gone ? 0 : SPENT;
    if (gone) y = gone.y;
    if (leaping(kick)) ran.leaps++;
  }
  // Letting go of the duck it dropped from a ledge with, or landed since.
  const dropped = dropping(grip);
  if (dropped && !(act & DUCK) && grip >= DROPPED + 5 * LEFT) grip -= 5 * LEFT;
  const left = dropped ? Math.floor(grip / LEFT) % 5 : 0;
  if (grip >= 1 && grip <= 4) {
    const [dx, dz] = DIRS[grip];
    if (!hands) return {x, z, y, vy:-1 / GRID, crouch, grip:SPENT};
    if (vy > 0) {
      // Rising to the ledge (it is still there: nothing changed under it).
      const up = ledge(columns, x, z, y, grip, y - 1 / GRID, solid);
      if (!up) return {x, z, y, vy:-1 / GRID, crouch, grip:SPENT};
      const f = Math.min(up.t, quantize(y + MANTLE_SPEED * TICK_SECONDS));
      return {x, z, y:f, vy:f === up.t ? 0 : MANTLE_SPEED, crouch, grip};
    }
    // Onto it, at walking speed, to just past the edge.
    const {x:lx, z:lz} = onto(columns, x, z, y, grip, solid);
    const nx = dx > 0 ? Math.min(lx, quantize(x + STEP)) : dx < 0 ? Math.max(lx, quantize(x - STEP)) : x;
    const nz = dz > 0 ? Math.min(lz, quantize(z + STEP)) : dz < 0 ? Math.max(lz, quantize(z - STEP)) : z;
    const ny = reframe(columns, x, z, nx, nz, y);
    if (nx === lx && nz === lz) { grip = 0; ran.used = 0; ran.leaps = 0; ran.feathered = 0; }
    return {x:nx, z:nz, y:ny, vy:0, crouch, grip};
  }
  // On the ground, crouch while DUCK is held. Stand up again where there is
  // room, and in the air whether it is held or not.
  if ((act & DUCK || act & LITHE && !(act & (JUMP | HOLD))) && (vy === 0 || act & LOW)) crouch = true;
  else if (crouch && !around(columns, x, z, y, BODY).hit) crouch = false;
  const h = heightOf({crouch});
  let step = stepOf(act, crouch, sprint);
  // vy is 0 only on a surface. Standing where nothing holds the body (a
  // join or resume left a stale height): reseat.
  let air = vy !== 0;
  if (!air) y = stand(columns, x, z, y, h);
  // Sliding down a slope, the feet have nothing to push off from.
  const slips = !air && !!slopes && !!downhill(slopes, columns, solid, cellOf(x), cellOf(z));
  if (!air && !slips) { ran.used = 0; ran.leaps = 0; ran.feathered = 0; }
  // Pushing into a tagged face with jump held: climb it.
  if (!air && !slips && grip === 0 && (act & HOLD) && !crouch && hands) {
    const d = toward(columns, x, z, y, mx, mz);
    if (d) return clamber(columns, x, z, y, d, solid, crouch);
  }
  if (!air && !slips && (act & JUMP) && !crouch) { air = true; vy = act & SPRINGY ? SPRINGY_SPEED : JUMP_SPEED; }
  const stepped = air && grip === STEPPED;
  if (!air) return tread(columns, x, z, y, mx, mz, act, solid, h, step, slopes, crouch, hands);
  const leap = wallrun?.jump;
  let way = leaping(kick);
  // Up off a ledge with jump held since: on up onto it.
  const lift = hands && act & HOLD ? upon(kick) : 0;
  if (!way && !lift && (!leap || !hands)) kick = 0;
  if (lift && !mx && !mz && (kick - 1) / KICK < UPON_LEFT) { mx = DIRS[lift][0] * INPUT_SCALE; mz = DIRS[lift][1] * INPUT_SCALE; }
  // Jump pressed on a wallrun, or just after it: a leap off the wall.
  const {state, wall:ridden} = graceOf(kick);
  let leaps = !!wallrun && !!leap && !!ridden && !!(act & JUMP), leapt = false, nears = false;
  // In the air: across at the height it was at, then up or down.
  for (;;) {
    // One that goes on, or has just begun, goes its own way.
    if (way) {
      const out = act & STAY ? 0 : INPUT_SCALE;
      mx = DIRS[way][0] * out; mz = DIRS[way][1] * out; step = (leap ?? LEAP).out * TICK_SECONDS;
    }
    const length = Math.sqrt(mx * mx + mz * mz);
    const scale = step / Math.max(length, INPUT_SCALE);
    const next = length > 0 ? airAxis(columns, x, z, y, h, mx * scale, mz * scale, solid, slopes, stepped) : {x, z, y};
    // Pushing into a wall with jump held: mantle, once per time in the air, and
    // not while ducking. A ledge there is room to hang from is caught instead, on the way
    // down past it (below), but for one the hands find no hold on, at most as high as the
    // jump goes at half gravity, or the one the same press left upward.
    const stopped = (v:number, to:number) => Math.abs(v - to) > 2 * EDGE;
    const d = mx !== 0 && stopped(next.x, x + mx * scale) ? (mx > 0 ? 1 : 2)
      : mz !== 0 && stopped(next.z, z + mz * scale) ? (mz > 0 ? 3 : 4) : 0;
    const from = next.y;
    if (d && !held && (grip === 0 || stepped || dropped && !left) && (act & HOLD) && (!(act & DUCK) || d === lift) && !crouch && hands) {
      const up = ledge(columns, next.x, next.z, from, d, from + STEP_UP, solid);
      if (!(up && d === lift) && surface(columns, next.x, next.z, from, BODY, d) !== undefined) return clamber(columns, next.x, next.z, from, d, solid, crouch);
      nears = !!up;
      if (up && (d === lift || !hangs(columns, next.x, next.z, up.t) || holding(columns, next.x, next.z, from, d, vy > 0 ? vy * vy / GRAVITY : 0) === undefined)) {
        const f = Math.min(up.t, quantize(from + MANTLE_SPEED * TICK_SECONDS));
        return {x:next.x, z:next.z, y:f, vy:f === up.t ? 0 : MANTLE_SPEED, crouch, grip:d};
      }
    }
    // With nothing there to pull up on, the press is a leap.
    const gone = leaps ? leapOff(columns, x, z, y, h, vy, ridden, state, ran, wallrun!, solid, slopes, !!(act & STAY)) : undefined;
    leaps = false;
    if (gone) {
      ({vy, kick} = gone); way = leaping(kick); ran.used = gone.used; ran.leaps = gone.leaps; leapt = true;
      if (way) continue;
    }
    y = from; x = next.x; z = next.z;
    if (d || length === 0) way = 0;
    break;
  }
  // What is left of the leap, or of the time to leap in.
  kick = way || lift || act & SPRINT && !leaping(kick) ? Math.max(0, kick - KICK) : 0;
  if (kick <= KICK) kick = 0;
  // What gravity takes off this tick: half while it feathers, on a wall or not.
  let pull = GRAVITY * TICK_SECONDS;
  if (w.vy !== 0 && !held && (act & HOLD) && ran.feathered < feather) { ran.feathered++; pull /= 2; }
  let wall = 0;
  if (wallrun && !leapt && hands && !stepped && w.vy !== 0 && (act & SPRINT) && ran.used < wallrun.ticks)
    wall = flanked(columns, x, z, y, h, mx, mz, wallrun.wall, rideOf(w).wall || graceOf(w.kick).wall);
  if (wallrun && wall) {
    ran.used++;
    if (leap) kick = KICK * (1 + leap.grace);
    vy = vy > 0 ? vy - pull / 2 : Math.max(FALL_SPEED, quantize((vy - pull) * (1 - wallrun.damper)));
  } else vy = Math.max(FALL_SPEED, vy - pull);
  // In the air: 0 would say it stands.
  if (vy === 0) vy = -1 / 4096;
  let near = around(columns, x, z, y, h);
  let f = quantize(y + vy * TICK_SECONDS);
  // Up under a ledge out of the wall it hugs: round its edge, a step at most.
  if (vy > 0 && f + h > near.ceiling) {
    const over = beside(columns, x, z).filter(b => b.lip && b.lo >= y + h && b.lo < f + h), ways = over.map(b => outside(b, x, z));
    // Out of a corner of two of them: both ways at once.
    if (over.length > 1) ways.push(over.reduce<Point>((p, b) => outside(b, p.x, p.z), {x, z}));
    let least = Infinity, round:{x:number, z:number, y:number, near:ReturnType<typeof around>} | undefined;
    for (const p of ways) {
      const ax = Math.abs(p.x - x), az = Math.abs(p.z - z);
      if (ax + az >= least || ax > STEP + 2 * EDGE || az > STEP + 2 * EDGE) continue;
      const to = airAxis(columns, x, z, y, h, p.x - x, p.z - z, solid, slopes), ty = to.y, next = around(columns, to.x, to.z, ty, h);
      if (Math.abs(to.x - p.x) > 2 * EDGE || Math.abs(to.z - p.z) > 2 * EDGE || ty + vy * TICK_SECONDS + h > next.ceiling) continue;
      least = ax + az; round = {x:to.x, z:to.z, y:ty, near:next};
    }
    if (round) { x = round.x; z = round.z; y = round.y; near = round.near; f = quantize(y + vy * TICK_SECONDS); }
  }
  // A ceiling stops the rise; the next tick falls from there (vy stays
  // non-zero: only a landing sets it to 0). Never down to it: a gap just as tall
  // as the walker would round to a grid step under the floor, and let it through.
  if (vy > 0 && f + h > near.ceiling) { f = Math.max(y, Math.floor((near.ceiling - h) * GRID) / GRID); vy = -1 / 4096; }
  else if (vy <= 0) {
    // Falling past a ledge in reach: catch it and hang.
    const free = (dropped ? !(act & DUCK) || grip >= DROPPED + 5 * LEFT : (grip === 0 || stepped && nears) && !(act & DUCK)) && hands && !crouch, kept = act & DUCK ? KEPT : 0;
    const c = free ? caught(columns, x, z, y, f, mx, mz, left, solid, dropped ? LIP : 0) : undefined;
    if (c) return {x:c.x, z:c.z, y:quantize(c.t - HANG_REACH), vy:0, crouch, grip:HANG + c.d + kept};
    const b = free ? strung(columns, x, z, y, f, mx, mz) : undefined;
    if (b) return {x, z, y:b.f, vy:0, crouch, grip:SLUNG + HANG + b.d + kept};
    if (f <= near.floor) {
      // Down a wall onto a ledge out of it, let go of one above, on the wall or fast: into the hands, not onto the feet.
      const hung = free && (dropped || wall || w.vy < -(act & SPRINGY ? SPRINGY_SPEED : JUMP_SPEED)) ? letDown(columns, x, z, near.floor, crouch) : undefined;
      if (hung) return {...hung, grip:hung.grip! + kept};
      f = near.floor; vy = 0; grip = 0;
      if (!slopes || !downhill(slopes, columns, solid, cellOf(x), cellOf(z))) { ran.used = 0; ran.leaps = 0; ran.feathered = 0; }
    }
  }
  if (vy !== 0) { ran.kick = kick; ran.wall = wall; }
  if (dropped && vy !== 0) {
    // The ledge it let go is behind it once its hands are under it, or it is out of reach.
    if (left && cleared(columns, x, z, y, f, left)) grip -= left * LEFT;
  }
  return {x, z, y:f, vy, crouch, grip};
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
