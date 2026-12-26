// Finding a way on foot. Nodes are the places a body can stand: a whole cell
// and the height of the surface there, whether that is open ground, a floor, a
// stair or the top of a wall. The ways between them are what walk.ts lets a
// character do, and each is taken with the same input a player would give:
//
//   walk   onto a neighbouring surface a step up or down away (stairs included)
//   jump   up onto one cube
//   climb  a tagged face (a ladder), pushing into it with the hold kept
//   drop   off a ledge: down one cube just by walking on, down more over the
//          edge with a jump, ducking so the hands don't catch it
//   leap   what takes a skill, for somebody who has one (leaps.ts), and only
//          where a search is given what they can do
//
// steer() turns the path back into that input one tick at a time. Nothing here
// moves anybody: a path is only ever walked by walk.ts, so a wrong path gets a
// character stuck and replanned, never through a wall. Pure and deterministic.
import {BODY, DUCK, FALL_SPEED, GRAVITY, HOLD, INPUT_SCALE, JUMP, JUMP_SPEED, RADIUS, STEP, STEP_DOWN, STEP_OFF, STEPPED, STEP_UP, TICK_SECONDS, bars, clinging, downhill,
  footing, hanging, letGo, pullUp, sheer, topOf, upon,
  type Columns, type Slopes, type Solid, type Span, type Walker} from './walk';
import {there} from './handholds';
import {SPOT, keysOf, leap, spares, type Hope, type LeapMove, type Leaper, type Trials} from './leaps';

/** hold: they hang there, by this grip (walk.ts), and don't stand: only on a way for who goes by the hands (handholds.ts). */
export type Node = {x: number, z: number, y: number, hold?: number};
export type Move = 'walk' | 'jump' | 'climb' | 'drop' | LeapMove;
/** One step of a path: where it leads and how it is taken. */
export type Leg = Node & {move: Move};
export interface Ground {
  columns: Columns;
  solid: Solid;
  slopes?: Slopes;   // where the ground can be too steep: no way goes over it, but for one off it
  drops?: (cubes: number) => number; // added cost of dropping that far (0 or more); Infinity: never
  level?: boolean;   // for whoever only walks, as what is ridden does: no jump, ladder or drop
}
export interface Search {
  inside?: (x: number, z: number) => boolean; // cells the search may use
  extra?: (x: number, z: number, y: number) => number; // added cost of standing there (0 or more); from corner to corner, also the less of the two beside it
  hands?: boolean;   // free to climb; true by default
  budget?: number;   // nodes looked at before giving up
  close?: number;    // stop this near the goal (cells across, a body up or down); 0: on it
  done?: (n: Node) => boolean; // whether a place will do; the goals then only say which way to look
  taken?: (n: Node) => boolean; // whether somebody has a place already that would do
  // Has the nodes looked at added to it, found or not. cut: whether this one ended with some left to look at,
  // so that finding none says nothing about there being none.
  spent?: {looked: number, cut?: boolean};
  leaps?: {by: Leaper, trials: Trials, over?: Ground}; // what else somebody with the skill for it can do; without it every way is the one it always was
  greed?: number;    // over 1: look further toward the goal first, for a way that may be that much longer
}

const way = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const ARRIVALS = 8;  // kept at once at one place, each with more of a skill's time left than the cheaper ones
const DROP = 8;      // cubes a character will drop
const LEAP = 1.2;    // what a jump's 1.225 clears with something to spare
const AT_EDGE = 0.5 - RADIUS; // how far from the middle of a cell a body meets the next one
const MEETS = AT_EDGE - 1 / 4096; // and the last place short of that it can be at (walk.ts GRID)
const COST = {walk: 1, jump: 5, climb: 4, drop: 6};
type OnFoot = keyof typeof COST;

const topIn = (spans: Span[], base: number, at: number, x: number, z: number) => at < 0 ? base : topOf(spans[at], x, z);
/** Whether a body standing at height top in a column has `room` clear over it. */
function clear(spans: Span[], top: number, room: number, x: number, z: number): boolean {
  for (const s of spans) if (s.lo < top + room && topOf(s, x, z) > top) return false;
  return true;
}
/** Whether a beam in a cell bars the middle of it to somebody whose feet are at
 * top: too low to walk under. footing knows none, so nothing else here would. */
const barred = (spans: Span[], top: number) => spans.some(s => s.beam !== undefined && s.lo < top + BODY && s.hi > top);
/** Whether a top in a column lies down in the earth there, as the lowest blocks of a cellar's wall do until those over them
 * are laid: a body in the air is stopped by that earth (walk.ts overlaps), so whoever went onto one could not jump off it. */
const buried = (g: Ground, col: {base: number}, top: number) => !!g.columns.ground && top < col.base - STEP_DOWN;
/** The surface under feet at y in a cell, or undefined where nobody can stand. */
export function standAt(g: Ground, x: number, z: number, y: number): number | undefined {
  if (g.solid(x, z)) return undefined;
  const col = g.columns(x, z);
  if (!col) return 0;
  const on = footing(col, y, x, z);
  return on.at === -2 ? undefined : on.top;
}

function visitFrom(g: Ground, n: Node, hands: boolean, visit: (x: number, z: number, y: number, move: OnFoot) => void): void {
  const here = g.columns(n.x, n.z);
  const on = here && footing(here, n.y, n.x, n.z);
  if (on && on.at === -2) return;
  const flat = [false, false, false, false], {slopes} = g;
  // Nobody sets foot on a slope, but for along its foot where that is as high as
  // they are and holds them. One who is on it already may go down it.
  const slid = !!slopes && sheer(slopes, g.columns, n.x, n.z);
  const slips = (x: number, z: number) => sheer(slopes!, g.columns, x, z) &&
    (slopes!(x, z)!.y !== slopes!(n.x, n.z)?.y || !!downhill(slopes!, g.columns, g.solid, x, z));
  // Land left as it is, is seldom as high as the base of a column in it, nor as high all along: walk.ts has it as it is
  // under the middle of whoever goes there. So how high it is so far toward the next cell: as a body comes to the edge
  // between the two, and as its middle is over that.
  const land = (dx: number, dz: number, off: number, base: number) => g.columns.ground?.(n.x + dx * off, n.z + dz * off) ?? base;
  const meets = (dx: number, dz: number, base: number) => Math.max(land(dx, dz, MEETS, base), land(dx, dz, AT_EDGE, base));
  const ramped = !!on && on.at >= 0 && !!here!.spans[on.at].ramp;
  way.forEach(([dx, dz], s) => {
    const x = n.x + dx, z = n.z + dz;
    if (g.solid(x, z)) return;
    if (slopes && ((!slid && slips(x, z)) || bars(slopes, g.columns, g.solid, n.y, n.x, n.z, x, z))) return;
    const there = g.columns(x, z);
    // Walking: this surface at the shared edge, onto theirs, then to their middle.
    const ex = n.x + dx / 2, ez = n.z + dz / 2;
    if (!there) {
      // Off steps too, over the edge they are as low as the ground at.
      const top = here ? topIn(here.spans, here.base, on!.at, n.x + dx * AT_EDGE, n.z + dz * AT_EDGE) : 0;
      const edge = here ? meets(dx, dz, here.base) : 0, over = here ? land(dx, dz, 0.5, here.base) : 0;
      // How far down is told where their middle leaves the column too: a ramp goes on down until there, so who came up
      // the foot of one, off land a little lower, goes back down it.
      const foot = here ? topIn(here.spans, here.base, on!.at, ex, ez) : 0;
      if ((top - edge <= STEP_UP || foot - over <= STEP_UP) && edge - top <= STEP_DOWN) {
        // Not where that goes on up by more than a step before they are off the column.
        if (over - edge > STEP_UP) return;
        flat[s] = !here || Math.abs(n.y - edge) <= STEP_UP;
        visit(x, z, 0, 'walk');
      } else if (here && !ramped && !g.level && edge > top) {
        // Out of a hole in it, as one still to be filled under a building: over the edge, with room to rise. The top of the
        // jump has to be over all of the land up to the middle of the next cell, or they come down with it over their feet.
        // Where it goes on up past the edge they meet it on their way down: under that top by some more, then.
        const past = Math.max(land(dx, dz, 0.75, here.base), land(dx, dz, 1, here.base)), up = Math.max(edge, over, past) - top;
        if (up <= (past > over ? LEAP - 0.1 : LEAP) && clear(here.spans, n.y, BODY + up, n.x, n.z)) visit(x, z, 0, 'jump');
      }
      return;
    }
    // Onto one from the land beside it goes by that land too, where the body comes to the column and where the middle does.
    const from = here ? topIn(here.spans, here.base, on!.at, ex, ez) : land(dx, dz, 0.5, there.base);
    let step = footing(there, from, ex, ez);
    if (!here && step.at !== -2) {
      const edge = meets(dx, dz, there.base);
      if (step.top - edge > STEP_UP || edge - step.top > STEP_DOWN) return;
    }
    for (let i = 1; i <= 4 && step.at !== -2; i++) step = footing(there, step.top, ex + dx * i / 8, ez + dz * i / 8);
    if (step.at !== -2) {
      if (barred(there.spans, step.top) || buried(g, there, step.top)) return;
      flat[s] = Math.abs(step.top - n.y) < 0.01 || !here;
      visit(x, z, step.top, 'walk');
      return;
    }
    if (!here || g.level) return;
    const tops = [there.base, ...there.spans.filter(t => t.beam === undefined).map(t => topOf(t, x, z))]; // on a beam nobody walks
    // One cube up: over the edge from a flat stand, with room to rise.
    for (const t of tops) if (t > n.y + STEP_UP && t <= n.y + LEAP && !buried(g, there, t) && clear(there.spans, t, BODY, x, z) &&
        clear(here.spans, n.y, t - n.y + BODY, n.x, n.z) && !here.spans.some(p => p.ramp && p.lo <= n.y && p.hi >= n.y)) {
      visit(x, z, t, 'jump');
      return;
    }
    // A tagged face in front: up to the top of what is stacked on it.
    const face = dx > 0 ? 2 : dx < 0 ? 1 : dz > 0 ? 8 : 4;
    if (hands && there.spans.some(t => t.climb && (t.climb & face) && t.lo <= n.y + 1 && t.hi > n.y)) {
      let top = n.y;
      for (let more = true; more;) {
        more = false;
        for (const t of there.spans) if (t.climb && (t.climb & face) && t.lo <= top + 0.01 && t.hi > top) { top = t.hi; more = true; }
      }
      const ledge = tops.filter(t => t > n.y + STEP_UP && t <= top + 0.01 && clear(there.spans, t, BODY, x, z)).sort((a, b) => b - a)[0];
      // Flat against it there is no way up past a ledge that sticks out.
      const past = ledge !== undefined && !there.spans.some(t => t.lip && (t.lip.faces & face) && t.lip.hi > n.y && t.lip.lo < ledge + BODY);
      if (past && clear(here.spans, n.y, ledge - n.y + BODY, n.x, n.z)) { visit(x, z, ledge, 'climb'); return; }
    }
    // Off the edge: open air from here down to the first surface.
    if (there.spans.some(t => t.hi > n.y + 0.01 && t.lo < n.y + BODY)) return;
    const under = tops.filter(t => t < n.y - STEP_DOWN).sort((a, b) => b - a)[0];
    if (under !== undefined && under >= n.y - DROP && !buried(g, there, under) && !there.spans.some(t => t.ramp ? t.hi >= under && t.lo <= under : t.beam !== undefined && t.hi > under && t.lo < n.y))
      visit(x, z, under, 'drop');
  });
  // Past the corner of a column, from land to land: a step on or off it at the most, as high as the land is there.
  const passes = (x: number, z: number, dx: number, dz: number) => {
    const col = g.columns(x, z);
    return !col || [MEETS, 0.5, 1 - AT_EDGE].every(off => footing(col, land(dx, dz, off, col.base), n.x + dx / 2, n.z + dz / 2).at !== -2);
  };
  // Corners, where both ways round are level too: open ground beside one has to
  // be as high as either end, or who comes past it walks down there on the way.
  for (const a of [0, 1]) for (const b of [2, 3]) if (flat[a] && flat[b]) {
    const x = n.x + way[a][0], z = n.z + way[b][1], y = standAt(g, x, z, n.y);
    const there = g.columns(x, z);
    if (slopes && (slid || sheer(slopes, g.columns, x, z))) continue;
    if (y !== undefined && !(there && (barred(there.spans, y) || buried(g, there, y))) && !!there === !!here && (!here || Math.abs(y - n.y) < 0.01) &&
        (!there || Math.abs(y - there.base) <= STEP_UP || (g.columns(x, n.z) && g.columns(n.x, z))) &&
        (here || passes(x, n.z, way[a][0], way[b][1]) && passes(n.x, z, way[a][0], way[b][1]))) visit(x, z, y, 'walk');
  }
}

// Places by cell, then by height. A cell's number is exact for any cell within
// EDGE of the origin (three times as far as structures.ts lets the world go;
// the searches never leave it), and heights are told apart to a LEVEL of a
// cube, whatever they are: walk.ts gives one surface one height, and two a
// body can stand on are at least a body apart, so rounding never joins two.
const EDGE = 2 ** 25, LEVEL = 1 / 8, HELD = 2 ** 24;
const within = (x: number, z: number) => Math.abs(x) < EDGE && Math.abs(z) < EDGE;
class Places<T> {
  private cells = new Map<number, Map<number, T>>();
  /** What was kept for one cell, by height in LEVELs. */
  at(x: number, z: number) { return this.cells.get(x * 2 * EDGE + z); }
  /** hold: by the hands there, which is another place than standing as high. */
  get(x: number, z: number, y: number, hold = 0) { return this.at(x, z)?.get(Math.round(y / LEVEL) + hold * HELD); }
  set(x: number, z: number, y: number, value: T, hold = 0) {
    let cell = this.at(x, z);
    if (!cell) this.cells.set(x * 2 * EDGE + z, cell = new Map());
    cell.set(Math.round(y / LEVEL) + hold * HELD, value);
  }
}

class Heap {
  private f: number[] = [];
  private v: number[] = [];
  get size() { return this.v.length; }
  push(f: number, v: number) {
    const F = this.f, V = this.v;
    let i = V.length;
    F.push(f); V.push(v);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (F[p] < f || (F[p] === f && V[p] <= v)) break;
      F[i] = F[p]; V[i] = V[p]; i = p;
    }
    F[i] = f; V[i] = v;
  }
  pop(): number {
    const F = this.f, V = this.v, top = V[0], f = F.pop()!, v = V.pop()!, n = V.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = i * 2 + 1;
        if (c >= n) break;
        if (c + 1 < n && (F[c + 1] < F[c] || (F[c + 1] === F[c] && V[c + 1] < V[c]))) c++;
        if (F[c] > f || (F[c] === f && V[c] >= v)) break;
        F[i] = F[c]; V[i] = V[c]; i = c;
      }
      F[i] = f; V[i] = v;
    }
    return top;
  }
}

/** The cheapest way from a node to a goal, each leg in turn, without the start
 * itself; [] when already there. undefined: none within the budget. goals:
 * any one of them will do. */
export function findPath(g: Ground, from: Node, goals: Node[], search: Search = {}): Leg[] | undefined {
  const {inside, extra, hands = true, budget = 20000, close = 0, greed = 1, leaps} = search;
  const y = standAt(g, from.x, from.z, from.y);
  if (y === undefined || !goals.length) return undefined;
  const done = search.done ?? ((n: Node) => goals.some(t => close
    ? Math.max(Math.abs(t.x - n.x), Math.abs(t.z - n.z)) <= close && Math.abs(t.y - n.y) <= 2.2
    : t.x === n.x && t.z === n.z && Math.abs(t.y - n.y) <= STEP_UP));
  const left = (x: number, z: number) => {
    let best = Infinity;
    for (const t of goals) {
      const dx = Math.abs(t.x - x), dz = Math.abs(t.z - z);
      best = Math.min(best, Math.max(dx, dz) + Math.min(dx, dz) * 0.4);
    }
    return Math.max(0, best - close * 1.4) * greed;
  };
  // used: what of a skill's time is gone on arriving there and stays gone (leaps.ts Found). Somebody who
  // comes dearer to a place but with more of it left may get further from there: each is kept, unless
  // another is as good in both. next: the next such arrival at the same place, -1 for none.
  type Seen = Leg & {cost: number, back: number, shut: boolean, used: number, next: number};
  const seen: Seen[] = [{x: from.x, z: from.z, y, move: 'walk', cost: 0, back: -1, shut: false, used: 0, next: -1}];
  const index = new Places<number>();
  index.set(from.x, from.z, y, 0);
  const open = new Heap();
  open.push(left(from.x, from.z), 0);
  // Leaps there might be, in the heap by what they cost at least, as -1 less their number here: each is
  // tried out only once nothing cheaper is left to look at, and so hardly any but those on the way.
  const hopes: {at: number, hope: Hope}[] = [];
  if (search.spent) search.spent.cut = false;
  search: for (let looked = 0; open.size;) {
    const top = open.pop(), at = top < 0 ? hopes[-1 - top].at : top, n = seen[at];
    if (top >= 0 && n.shut) continue;
    const visit = (x: number, z: number, y: number, move: Move, own: number, used: number, hold?: number) => {
      if (!within(x, z) || (inside && !inside(x, z))) return;
      const across = x !== n.x && z !== n.z;
      const cost = n.cost + own + (extra ? extra(x, z, y) + (across ? Math.min(extra(x, n.z, y), extra(n.x, z, y)) : 0) : 0);
      if (cost === Infinity) return;
      const first = index.get(x, z, y, hold);
      let last = -1, same = -1, kept = 0;
      for (let i = first ?? -1; i >= 0; i = seen[i].next) {
        const s = seen[i];
        if (spares(s.used, used) && s.cost <= cost || s.used === used && s.shut) return;
        if (s.used === used) same = i;
        // Worse in both: nothing comes of it any more.
        else if (spares(used, s.used) && s.cost >= cost) { s.shut = true; s.used = Infinity; }
        if (!s.shut) kept++;
        last = i;
      }
      if (same >= 0) {
        const s = seen[same];
        s.cost = cost; s.back = at; s.move = move; s.y = y;
        open.push(cost + left(x, z), same);
        return;
      }
      if (kept >= ARRIVALS) return;
      if (last >= 0) seen[last].next = seen.length; else index.set(x, z, y, seen.length, hold);
      open.push(cost + left(x, z), seen.length);
      seen.push({x, z, y, move, cost, back: at, shut: false, used, next: -1, ...hold && {hold}});
    };
    if (top < 0) {
      const {to, least, guess} = hopes[-1 - top].hope;
      // Somebody gets there for less already.
      for (let i = guess ? -1 : index.get(to.x, to.z, to.y, to.hold) ?? -1; i >= 0; i = seen[i].next) if (!seen[i].used && seen[i].cost <= n.cost + least) continue search;
      const l = leaps!.trials.take(leaps!.over ?? g, leaps!.by, n, hopes[-1 - top].hope, n.used);
      if (l) visit(l.x, l.z, l.y, l.move, l.cost, l.used, l.hold);
      continue;
    }
    if (looked >= budget) { if (search.spent) search.spent.cut = true; break; }
    n.shut = true;
    looked++;
    if (search.spent) search.spent.looked++;
    if (!n.hold && done(n) && !search.taken?.(n)) {
      const path: Leg[] = [];
      for (let i = at; i > 0; i = seen[i].back) path.push({x: seen[i].x, z: seen[i].z, y: seen[i].y, move: seen[i].move, ...seen[i].hold && {hold: seen[i].hold}});
      // A leap starts from the very middle of its cell: there first.
      if (path.length && keysOf(path[path.length - 1].move)) path.push({x: from.x, z: from.z, y, move: 'walk'});
      return path.reverse();
    }
    if (!n.hold) visitFrom(g, n, hands, (x, z, y, move) => visit(x, z, y, move, (x !== n.x && z !== n.z ? 1.4 : COST[move]) + (move === 'drop' && g.drops ? g.drops(n.y - y) : 0), n.used));
    if (leaps && !leaps.trials.out) for (const hope of leaps.trials.hopes(leaps.over ?? g, leaps.by, n)) {
      open.push(n.cost + hope.least + left(hope.to.x, hope.to.z), -1 - hopes.length);
      hopes.push({at, hope});
    }
  }
  // None that was found, with leaps left that nobody had a try for.
  if (search.spent && leaps?.trials.out) search.spent.cut = true;
  return undefined;
}

/** Every node that can be reached from one, up to a limit. */
export function flood(g: Ground, from: Node, search: Search = {}): Node[] {
  const y = standAt(g, from.x, from.z, from.y);
  if (y === undefined) return [];
  const out: Node[] = [{x: from.x, z: from.z, y}], seen = new Places<true>();
  seen.set(from.x, from.z, y, true);
  for (let head = 0; head < out.length && head < (search.budget ?? 50000); head++)
    visitFrom(g, out[head], search.hands ?? true, (x, z, y) => {
      if (!within(x, z) || (search.inside && !search.inside(x, z)) || seen.get(x, z, y)) return;
      seen.set(x, z, y, true);
      out.push({x, z, y});
    });
  return out;
}
/** The nearest place to one that will do, to go to from there and back with no climbing either way, for not everybody can. */
export function nearby(g: Ground, from: Node, ok: (n: Node) => boolean, inside: (x: number, z: number) => boolean): Node | undefined {
  const search = {inside, hands: false}, away = (n: Node) => Math.max(Math.abs(n.x - from.x), Math.abs(n.z - from.z)) + Math.abs(n.y - from.y);
  return flood(g, from, search).sort((a, b) => away(a) - away(b)).find(n => ok(n) && !!findPath(g, n, [from], search));
}
/** Whether every goal can be walked to from one place. */
export function reachable(columns: Columns, solid: Solid, from: Node, goals: Node[], search: Search = {}): boolean {
  const got = new Places<number>();
  for (const n of flood({columns, solid}, from, search)) got.set(n.x, n.z, n.y, n.y);
  return goals.every(t => [...got.at(t.x, t.z)?.values() ?? []].some(y => Math.abs(y - t.y) <= STEP_UP));
}

/** How fast somebody who takes a drop of so many cubes comes down on what is
 * under it: they walk off a small one and jump off the rest, as steer() has them. The speed of the tick before
 * they land, as bodies.ts landing() has it and impact.ts fallDamage wants it. */
export function dropSpeed(cubes: number): number {
  for (let vy = cubes <= STEP_OFF ? 0 : JUMP_SPEED, y = 0; ;) {
    const next = Math.max(vy - GRAVITY * TICK_SECONDS, FALL_SPEED);
    y += next * TICK_SECONDS;
    if (next < 0 && y <= -cubes) return -vy;
    vy = next;
  }
}

/** lost: they are nowhere on the way any more. */
export type Steer = {mx: number, mz: number, act: number, at: number, lost?: true};
/** This tick's input toward leg `at` of a path, and the leg it is on now
 * (path.length once the path is walked). taken: whether somebody stands on a
 * leg's middle, so beside them is as near as it gets. */
export function steer(w: Walker, path: Leg[], at: number, taken?: (at: Leg) => boolean, step = STEP, columns?:Columns): Steer {
  const grip = w.grip ?? 0, held = clinging(grip), standing = w.vy === 0 && !held;
  // On to the next leg: near this one's middle, on its surface.
  while (at < path.length) {
    const t = path[at], next = path[at + 1];
    const walks = t.move === 'walk' && (!next || next.move === 'walk'), slack = next && keysOf(next.move) ? SPOT : next && walks ? step : step / 2;
    if (t.hold) { if (!there(w, t, columns)) break; at++; continue; }
    if (!standing || Math.abs(t.y - w.y) > 0.6) break;
    const off = Math.max(Math.abs(t.x - w.x), Math.abs(t.z - w.z));
    if (off > slack && !(walks && off < 0.85 && taken?.(t))) break;
    at++;
  }
  if (at >= path.length) return {mx: 0, mz: 0, act: 0, at};
  const t = path[at], keys = keysOf(t.move);
  if (keys) {
    const go = at > 0 ? leap(w, path[at - 1], t, keys, columns) : undefined;
    return go ? {...go, at} : {mx: 0, mz: 0, act: 0, at, lost: true};
  }
  const dx = t.x - w.x, dz = t.z - w.z, far = Math.max(Math.abs(dx), Math.abs(dz));
  // Whole steps until the last one, which is only as long as it needs to be.
  const length = Math.sqrt(dx * dx + dz * dz), scale = length > step ? INPUT_SCALE / length : INPUT_SCALE / step;
  const mx = Math.round(dx * scale), mz = Math.round(dz * scale);
  let act = 0;
  // On a ledge they came to by a slip or a shove: up it, or on down.
  if (hanging(grip) && t.move !== 'climb' && t.y <= w.y) return {mx: 0, mz: 0, act: letGo(w), at};
  // Up it, or off the top of a ladder onto what that leads to: that takes a press of jump, which may jump first.
  if (hanging(grip) || upon(w.kick)) return {...pullUp(w) ?? {mx: 0, mz: 0, act: letGo(w)}, at};
  if (t.move === 'climb') act = HOLD;
  else if (t.move === 'jump') act = standing && far < 1.05 ? JUMP : 0;
  else if (t.move === 'drop') act = grip === STEPPED ? 0 : standing ? (far < 1.05 && w.y > t.y + STEP_OFF ? JUMP : 0) : DUCK;
  return {mx, mz, act, at};
}
