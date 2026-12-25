// A town's roads and paths. They are nothing of their own: each is a row of pieces, and a
// piece is a building like any other, with a plan, blocks that somebody pays for and lays one by
// one, and hits that somebody mends (country.ts, townsfolk.ts). This file says which pieces.
//
//   road      a square piece, four cells wide. It leads on from the one before it, or out of the
//             side of one that is level all over
//   path      a square piece half as wide: one, or as many as it takes, from the side of a road to a door
//   building  goes at the end of a path, and nowhere else
//   root      where roads start: a hall or an outpost, whichever, and there is nothing in here that
//             asks which. Each has roads of its own, and nobody has to join two. Where one comes to
//             another at the same height it goes on over it, and then they are one
//
// A piece goes along with the land: level, or with rows of stairs across it, on the same `footing` as a
// building (grades.ts). The way comes first: a search from the root over pieces, the cheapest first, till
// one ends at a door the building fits at. So there is never a building without a way to it.
//
// Then the edges. Beside a piece, off its own cells, may be a fence, by wave function collapse (wfc.ts)
// along each line of pieces. What has to stay open is fixed as open before that: whatever another piece, a road's
// end or a door comes to, stairs, and every so many pieces, for whatever comes later.
//
// Pure: no tables, and no land but what it is told.
import {LEVEL, SIDES, footUnder, lies, lowest, type Cell, type GroundRules, type Height, type Laid} from './grades';
import type {Seeking} from './seeking';
import {mix} from './terrain';
import {collapse, type WfcTile} from './wfc';

/** The pieces, by the names their works have. */
export const KINDS = ['road', 'path'] as const;
export type Kind = typeof KINDS[number];
export const isStreet = (name: string | undefined): name is Kind => name === 'road' || name === 'path';
export interface PieceRules {
  size: number;          // cells along each side
  rises: number;         // rows of stairs in one, at most
  surface?: number;      // what it is laid with; the town's road by default
  ramp?: number;         // graded rows use this surface, or the town's stair by default
  cost?: number;         // route selection cost per fresh piece; defaults preserve older packs
}
/** What may stand along an edge. tall 0: nothing. */
export interface Fence {name: string; tall: number; weight: number; block?: number}
export interface StreetRules {
  road: PieceRules;
  path: PieceRules & {most?: number}; // optional maximum pieces in one path; otherwise search-budget bounded
  /** New roadway pieces are terrain paint, following the native walkable slopes. Older saved rows retain their geometry. */
  paint?: boolean;
  fences?: Fence[];
  every?: number;        // how many pieces from one that keeps its sides open to the next, 3 by default
}
/** For a game that says nothing about them. road: how wide its towns' streets are. */
export const streetsFor = (road: number): StreetRules =>
  ({road: {size: road, rises: road >> 1 < road ? road >> 1 : 0}, path: {size: Math.max(1, road >> 1), rises: road > 3 ? 1 : 0, most: 4}});

const whole = (n: unknown, min: number, max: number) => Number.isInteger(n) && (n as number) >= min && (n as number) <= max;
/** What is wrong with a game's, if anything. road: how wide its towns' streets are. */
export function noStreets(s: StreetRules, road: number): string | undefined {
  if (s?.road?.size !== road) return 'streets need a road of ' + road + ' cells, as wide as the town\'s';
  if (!whole(s.path?.size, 1, road)) return 'streets need a path no wider than their road';
  if (!whole(s.road.rises, 0, road - 1) || !whole(s.path.rises, 0, s.path.size - 1)) return 'streets have fewer rises in a piece than it has rows';
  if (s.path.most !== undefined && !whole(s.path.most, 1, 16)) return 'streets need a path of 1..16 pieces at most, or no explicit maximum';
  for (const kind of KINDS) if (s[kind].cost !== undefined && !whole(s[kind].cost, 1, 256)) return 'streets need a ' + kind + ' cost of 1..256';
  if (s.paint && KINDS.some(k => s[k].surface === undefined)) return 'painted streets need a material for both kinds';
  if (s.paint !== undefined && typeof s.paint !== 'boolean') return 'streets paint must be true or false';
  if (s.every !== undefined && !whole(s.every, 1, 16)) return 'streets keep every 1..16 pieces open';
  if (s.fences && (!Array.isArray(s.fences) || !s.fences.length || s.fences.length > 32)) return 'streets need 1..32 fences, or none said';
  for (const f of s.fences ?? []) {
    if (typeof f?.name !== 'string' || !whole(f.tall, 0, 2) || !whole(f.weight, 1, 1000)) return 'a fence needs a name, a weight of 1..1000, and to be 0, 1 or 2 tall';
    if ((f.block === undefined) !== (f.tall === 0)) return 'the fence ' + f.name + ' needs a block if it is any height, and none if not';
  }
  if (s.fences && !s.fences.some(f => !f.tall)) return 'one of the fences must be none, 0 tall';
  return undefined;
}

/** One piece: its lowest corner, which way it leads (SIDES), and how high it starts. rows: one after another that
 * way, '=' level, '+' a stair up, '-' one down, 'p' native terrain paint. edge: what is along its left and right (Fence), by its place in the game's list, -1 for nothing. */
export interface Piece extends Cell {kind: Kind; d: number; y: number; rows: string; edge: readonly [number, number]}
export const packPiece = (p: Piece): string => [p.d, p.rows, ...p.edge].join();
/** One from its text, and what its row says besides. */
export function unpackPiece(kind: Kind, {x, z}: Cell, y: number, text: string): Piece {
  const [d, rows, left, right] = text.split(',');
  return {kind, x, z, y, d: Number(d), rows, edge: [Number(left), Number(right)]};
}
const sizeOf = (p: Pick<Piece, 'rows'>) => p.rows.length;
/** The cells of a row of a square, from its near side on. */
const across = ({x, z}: Cell, d: number, size: number, n: number): Cell[] => {
  const far = SIDES[d][0] + SIDES[d][1] > 0 ? n : size - 1 - n;
  return Array.from({length: size}, (_, i) => d & 1 ? {x: x + far, z: z + i} : {x: x + i, z: z + far});
};
/** Its rows, each cell as it lies. */
export function rowsOf(p: Pick<Piece, 'x' | 'z' | 'y' | 'd' | 'rows'>): Laid[][] {
  let y = p.y;
  return [...p.rows].map((row, n) => {
    if (row === '-') y--;
    const cells = across(p, p.d, sizeOf(p), n).map(c => ({...c, y, ...(row === '+' || row === '-') && {up: row === '+' ? p.d : (p.d + 2) & 3}}));
    if (row === '+') y++;
    return cells;
  });
}
/** How high it ends. */
export const endOf = (p: Pick<Piece, 'y' | 'rows'>): number => [...p.rows].reduce((y, r) => r === '+' ? y + 1 : r === '-' ? y - 1 : y, p.y);
const level = (rows: string) => !/[+-]/.test(rows);
export const painted = (p: Pick<Piece,'rows'>):boolean => p.rows.startsWith('p');
const kindsOf = (rules: StreetRules, size: number, rises: number):string[] => rules.paint ? ['p'.repeat(size)] : rowsFor(size,rises);
/** The cells beside it on the left (0) or the right (1), as somebody goes along it. */
export function besides(p: Pick<Piece, 'x' | 'z' | 'd' | 'rows'>, side: number): Cell[] {
  const s = (p.d + (side ? 1 : 3)) & 3;
  return across({x: p.x + SIDES[s][0] * sizeOf(p), z: p.z + SIDES[s][1] * sizeOf(p)}, s, sizeOf(p), 0);
}
/** What stands along its edges, bottom block of each. */
export const edgesOf = (rules: StreetRules, p: Piece): (Cell & {y: number, fence: Fence})[] => p.edge.flatMap((i, side) => {
  const fence = rules.fences?.[i];
  return fence?.tall ? besides(p, side).map(c => ({...c, y: p.y, fence})) : [];
});
/** The square of a size on from another, out of its side d. shift: how far along that side. */
const onFrom = (p: Cell, size: number, d: number, next: number, shift = 0): Cell => {
  const [dx, dz] = SIDES[d], by = dx + dz > 0 ? size : -next;
  return dx ? {x: p.x + by, z: p.z + shift} : {x: p.x + shift, z: p.z + by};
};

export interface Streetland {
  height: Height;
  /** Whether native terrain can be walked at this cell (actual world slope rule). */
  walkable?(x: number,z: number): boolean;
  /** Whether something may be laid there: nothing built or to be, nobody's door, and no road. */
  open(x: number, z: number): boolean;
  /** How high a road lies there already, or will, whoever's, or Infinity for its stairs. */
  road(x: number, z: number): number | undefined;
}
/** Where the roads of one start: the cell before its door, all of the street's width round it, or before its gate. */
export interface Start extends Cell {d: number; y: number}
/** The square of the first piece from a door's cell on: that is in its nearest row, in the middle. */
export const startAt = (door: Cell, d: number, y: number, size: number): Start => ({d, y, ...d & 1
  ? {x: d === 1 ? door.x : door.x - size + 1, z: door.z - (size >> 1)} : {x: door.x - (size >> 1), z: d ? door.z - size + 1 : door.z}});

/** Every way the rows of a piece can go: level, or so many stairs, all up or all down. */
const shapes = new Map<string, string[]>();
function rowsFor(size: number, rises: number): string[] {
  const key = size + ',' + rises;
  let all = shapes.get(key);
  if (!all) {
    shapes.set(key, all = ['=']);
    for (let i = 1; i < size; i++) all = all.flatMap(r => [r + '=', r + 's']);
    all = all.flatMap(r => [r, 's' + r.slice(1)]).filter((r, i, l) => l.indexOf(r) === i && [...r].filter(c => c === 's').length <= rises)
      .flatMap(r => r.includes('s') ? [r.replace(/s/g, '+'), r.replace(/s/g, '-')] : [r]).sort((a, b) => a.replace(/=/g, '').length - b.replace(/=/g, '').length || (a < b ? -1 : 1));
    shapes.set(key, all);
  }
  return all;
}
/** Whether a road can start there at all. */
export const starting = (rules: StreetRules, ground: GroundRules, land: Streetland, s: Start): boolean =>
  kindsOf(rules,rules.road.size, ground.steps ? rules.road.rises : 0).some(rows => laying(ground, land, {...s, rows}));
/** The cell of a piece that stands for all of it: in the middle of its first row. */
export const threshold = (p: Piece): Cell => across(p, p.d, sizeOf(p), 0)[sizeOf(p) >> 1];
const FLAT = 10, STAIR = 8, TURN = 6, FOOT = 4, OFF = 3, PATH = 8;
/** What it would cost to lay this one, and how many cells of it there are to lay yet; undefined where it can't lie. */
export function laying(ground: GroundRules, land: Streetland, p: Pick<Piece, 'x' | 'z' | 'y' | 'd' | 'rows'>): {cost: number, fresh: number} | undefined {
  let cost = 0, fresh = 0;
  if (painted(p)) {
    for (const row of rowsOf(p)) for (const c of row) {
      const h = land.height(c.x,c.z), there = land.road(c.x,c.z);
      if (land.walkable && !land.walkable(c.x,c.z)) return undefined;
      if (there !== undefined) { if (Math.abs(there-h)>LEVEL) return undefined; continue; }
      if (!land.open(c.x,c.z)) return undefined;
      fresh++;
    }
    // No painted road may join an old raised surface with an impassable step.
    for (const row of rowsOf(p)) for (const c of row)
      for (const [dx,dz] of SIDES) { const h = land.road(c.x+dx,c.z+dz); if (h !== undefined && Math.abs(h-land.height(c.x+dx,c.z+dz))>LEVEL && Math.abs(h-land.height(c.x,c.z))>LEVEL) return undefined; }
    return {cost, fresh};
  }
  for (const row of rowsOf(p)) {
    for (const c of row) {
      const there = land.road(c.x, c.z);
      if (there !== undefined) { if (there !== c.y || c.up !== undefined) return undefined; continue; }
      const h = land.height(c.x, c.z), low = lowest(land.height, c.x, c.z);
      if (!land.open(c.x, c.z) || !lies(ground, h, low, c)) return undefined;
      fresh++;
      cost += (c.y - footUnder(low, c)) * FOOT + OFF * Math.abs((c.up === undefined ? c.y : c.y + 0.5) - h);
    }
    // Along no other road but at its height: nobody falls off the one onto the other.
    const [a, b] = [row[0], row[row.length - 1]], [dx, dz] = p.d & 1 ? [0, 1] : [1, 0];
    for (const o of [land.road(a.x - dx, a.z - dz), land.road(b.x + dx, b.z + dz)]) if (o !== undefined && (o !== a.y || a.up !== undefined)) return undefined;
  }
  return {cost: Math.round(cost / p.rows.length), fresh};
}

/** What the end of a path comes to. at: the cell of its last row that is before the door, d: the way in, y: how high.
 * over: whether the way there, or the way on from it, goes over a cell. top: how high the new part of it lies there. */
export type Fits<T> = (at: Cell, d: number, y: number, over: (x: number, z: number) => boolean, top: (x: number, z: number) => number | undefined) => T | undefined;
export interface Street<T> {pieces: Piece[]; end: T}
type Place = Omit<Piece, 'edge'> & {end: number, cost: number, back: number, many: number, fresh: boolean, last?: boolean};
/** The pieces it takes from the root to a door, and what is there: the cheapest there is, give or take what the seed says. laid: what the root
 * has. near: whether a road may go there. looks: how many places may be looked at. leaves: whether there is a way on for the roads with
 * that there; one without is taken only where a while longer finds none with. off: whether a path
 * may go off a piece of road. */
export function* seekStreet<T>(rules: StreetRules, ground: GroundRules, seed: number, starts: readonly Start[], laid: readonly Piece[], land: Streetland,
    near: (x: number, z: number) => boolean, fits: Fits<T>, looks = 200000, leaves: (pieces: readonly Piece[], end: T) => boolean = () => true,
    off: (road: Omit<Piece, 'edge'>) => boolean = () => true, accepts?: (end: T) => Seeking<boolean>): Seeking<Street<T> | undefined> {
  const seen: Place[] = [], best = new Map<string, number>(), queue: number[][] = [];
  const roll = (c: Cell, salt: number, of: number) => (mix(seed, c.x, c.z, salt) >>> 0) % of;
  let least = 0, second: Street<T> | undefined;
  const add = (p: Place) => {
    const k = [p.kind, p.x, p.z, p.d, p.end, level(p.rows), p.last, p.kind === 'path' && rules.path.most !== undefined ? p.many : 0].join();
    if ((best.get(k) ?? Infinity) <= p.cost) return;
    best.set(k, p.cost);
    (queue[Math.max(least, p.cost)] ??= []).push(seen.length);
    seen.push(p);
  };
  const known = new Map<string, ReturnType<typeof laying>>();
  const on = (kind: Kind, square: Cell, d: number, y: number, back: number, cost: number, many: number) => {
    const {size, rises} = rules[kind], mid = size >> 1;
    if (kind === 'road' && !near(square.x + mid, square.z + mid)) return;
    for (const rows of kindsOf(rules,size, ground.steps ? rises : 0)) {
      if (rules.paint) { const at = threshold({kind,...square,d,rows,y,edge:[-1,-1]}); y = Math.round(land.height(at.x,at.z)); }
      const p = {kind, x: square.x, z: square.z, d, y, rows}, k = [kind, p.x, p.z, d, y, rows].join();
      if (!known.has(k)) known.set(k, laying(ground, land, p));
      const l = known.get(k);
      // One that lies there already takes no piece. A path never goes over a road.
      if (!l || kind === 'path' && l.fresh < size * size) continue;
      const stairs = rows.replace(/[=p]/g, '').length;
      add({...p, end: endOf(p), back, many, fresh: l.fresh > 0, cost: cost + (l.fresh ? l.cost + (kind === 'road' ? (rules.road.cost ?? FLAT) + roll(p, 0x7374, FLAT) : rules.path.cost ?? PATH) + stairs * STAIR : 1)});
    }
  };
  for (const p of laid) if (p.kind === 'road') add({kind: p.kind, x: p.x, z: p.z, d: p.d, y: p.y, rows: p.rows, end: endOf(p), back: -1, many: 0, fresh: false, cost: 0});
  for (const s of starts) if (!laid.some(p => p.x === s.x && p.z === s.z)) on('road', s, s.d, s.y, -1, 0, 0);
  for (; least < queue.length; least++) for (let next = 0; next < (queue[least]?.length ?? 0); next++) {
    const i = queue[least][next], p = seen[i];
    if (p.cost < least) continue;
    if (--looks < 0) return second;
    if (looks % 100 === 0) yield 1500;
    const size = sizeOf(p);
    if (p.last) {
      yield 200;
      const way: Place[] = [];
      for (let o: Place | undefined = p; o; o = seen[o.back]) way.push(o);
      way.reverse();
      const pieces = way.filter(o => o.fresh).map((o): Piece => ({kind: o.kind, x: o.x, z: o.z, y: o.y, d: o.d, rows: o.rows, edge: [-1, -1]}));
      // Worked out no sooner than somebody asks: most doors are nowhere a building could be.
      let at: ReturnType<typeof sound> | null = null, over: ReturnType<typeof overOf> | undefined;
      const tops = () => at === null ? at = sound(pieces,land) : at;
      const last = across(p, p.d, size, size - 1)[size >> 1];
      const end = fits(last, p.d, painted(p) ? land.height(last.x,last.z) : p.end, (x, z) => (over ??= overOf(rules, [...laid, ...pieces]))(x, z), (x, z) => tops()?.get(x + ',' + z)?.y);
      if (end === undefined || !tops() || accepts && !(yield* accepts(end))) continue;
      if (leaves(pieces, end)) return {pieces, end};
      if (!second) { second = {pieces, end}; looks = Math.min(looks, LONGER); }
      continue;
    }
    const even = level(p.rows), left = (p.d + 3) & 3, right = (p.d + 1) & 3;
    if (p.kind === 'path') {
      add({...p, last: true, cost: p.cost + roll(p, 0x656e, FLAT)});
      if (rules.path.most === undefined || p.many < rules.path.most) for (const d of even ? [p.d, left, right] : [p.d]) on('path', onFrom(p, size, d, size), d, p.end, i, p.cost + (d === p.d ? 0 : TURN), p.many + 1);
      continue;
    }
    for (const d of even ? [p.d, left, right] : [p.d]) on('road', onFrom(p, size, d, size), d, p.end, i, p.cost + (d === p.d ? 0 : TURN), 0);
    const {size: by} = rules.path;
    if (even && off(p)) for (const d of [left, right]) for (let shift = 0; shift <= size - by; shift++)
      on('path', onFrom(p, size, d, by, shift), d, p.end, i, p.cost + Math.abs(2 * shift - size + by), 1);
  }
  return second;
}
const LONGER = 6000, ON = 20;
/** Whether a road can go on from the end of any of these, or from a start with nothing at it: twenty cells over ground with none, further
 * than any one building could block. taken: what more there would be by then. */
export function leads(rules: StreetRules, ground: GroundRules, starts: readonly Start[], laid: readonly Piece[], land: Streetland, near: (x: number, z: number) => boolean, taken: (x: number, z: number) => boolean): boolean {
  const {size, rises} = rules.road, mid = size >> 1, been = new Set<string>(), open = {...land, open: (x: number, z: number) => !taken(x, z) && land.open(x, z)};
  const go = (at: Cell, d: number, y: number, far: number): boolean => {
    const key = [at.x, at.z, d, y].join();
    if (been.has(key) || !near(at.x + mid, at.z + mid)) return false;
    been.add(key);
    return kindsOf(rules,size, ground.steps ? rises : 0).some(rows => {
      const p = {kind: 'road' as const, ...at, d, y, rows};
      return laying(ground, open, p)?.fresh === size * size && (far <= size || on(p, far - size));
    });
  };
  const on = (p: Omit<Piece, 'edge'>, far: number) => (level(p.rows) ? [p.d, (p.d + 3) & 3, (p.d + 1) & 3] : [p.d]).some(d => go(onFrom(p, size, d, size), d, endOf(p), far));
  const roads = laid.filter(p => p.kind === 'road').reverse();
  return roads.some(p => on(p, ON)) || starts.some(s => !roads.some(p => p.x === s.x && p.z === s.z) && go(s, s.d, s.y, ON));
}
/** How high each cell of them lies, if no two lie over each other, nor side by side at other heights but where one leads on to the next. */
function sound(pieces: readonly Piece[], land: Streetland): Map<string, {y: number, n: number, native?: boolean}> | undefined {
  const at = new Map<string, {y: number, n: number, native?: boolean}>();
  for (const [n, p] of pieces.entries()) for (const c of rowsOf(p).flat()) {
    const k = c.x + ',' + c.z;
    if (at.has(k)) return undefined;
    at.set(k, {y: painted(p) ? land.height(c.x,c.z) : c.up === undefined ? c.y : Infinity, n, native:painted(p)});
  }
  for (const [k, a] of at) {
    const [x, z] = k.split(',').map(Number);
    for (const [dx, dz] of [SIDES[0], SIDES[1]]) { const b = at.get((x + dx) + ',' + (z + dz)); if (b && Math.abs(a.n - b.n) > 1 && !(a.native && b.native) && (Math.abs(a.y-b.y) > LEVEL || !Number.isFinite(a.y))) return undefined; }
  }
  return at;
}
/** Whether a cell is on one of these, or where a road's end goes on to. */
export function overOf(rules: StreetRules, pieces: readonly Piece[]): (x: number, z: number) => boolean {
  const all = new Set<string>(), put = (c: Cell, size: number) => { for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) all.add((c.x + i) + ',' + (c.z + j)); };
  for (const p of pieces) { put(p, sizeOf(p)); if (p.kind === 'road') put(onFrom(p, sizeOf(p), p.d, rules.road.size), rules.road.size); }
  return (x, z) => all.has(x + ',' + z);
}

/** Pieces with something along their edges: all that is to stay open is settled first. laid: what is there by now, start: where they
 * start from. free: whether something may stand there, with all of it built. */
export function edged(rules: StreetRules, ground: GroundRules, seed: number, start: Cell, laid: readonly Piece[], fresh: readonly Piece[], land: Pick<Streetland, 'height'>,
    free: (x: number, z: number) => boolean): Piece[] {
  const {fences} = rules;
  if (!fences?.some(f => f.tall)) return [...fresh];
  const all = [...laid, ...fresh], over = overOf(rules, all), out = fresh.map(p => ({...p, edge: [...p.edge] as [number, number]}));
  /** Whether that edge has to stay open. */
  const clear = (p: Piece, side: number): boolean => {
    if (!level(p.rows)) return true;
    const n = Math.floor((Math.abs(p.x - start.x) + Math.abs(p.z - start.z)) / rules.road.size);
    if (p.kind === 'road' && n % (rules.every ?? 3) === 0) return true;
    if (p.kind === 'path') { // at both its ends: off the road, and before the door
      const next = fresh.indexOf(p), of = (o: Piece | undefined) => o?.kind === 'path';
      if (!of(fresh[next - 1]) || !of(fresh[next + 1])) return true;
    }
    return besides(p, side).some(({x, z}) => {
      const h = land.height(x, z), low = lowest(land.height, x, z);
      const y = painted(p) ? Math.ceil(h) : p.y;
      return over(x, z) || !free(x, z) || h - y > LEVEL || y - footUnder(low, {y, up: 0}) > ground.deep;
    });
  };
  // A tile for each, for every way it can go on: a fence never changes into another but with a gap between them.
  const tiles = fences.flatMap((f, i): WfcTile<number>[] => (f.tall ? [['start', 'stop'], ['start', i], [i, 'stop'], [i, i]] : [['open', 'open'], ['stop', 'open'], ['open', 'start'], ['stop', 'start']])
    .map(([west, east]) => ({key: String(f.tall ? i : 'none'), weight: f.weight, sockets: ['', String(east), '', String(west)], payload: f.tall ? i : -1})));
  // Along each line of pieces that lead on from one another, on each side of it.
  const done = new Set<Piece>();
  for (const p of fresh) {
    if (done.has(p)) continue;
    const next = (o: Piece, by: number) => { const c = onFrom(o, sizeOf(o), by > 0 ? o.d : (o.d + 2) & 3, sizeOf(o)); return all.find(q => q.x === c.x && q.z === c.z && q.kind === o.kind && q.d === o.d && sizeOf(q) === sizeOf(o)); };
    let first = p;
    for (let o = next(p, -1); o; o = next(o, -1)) first = o;
    const line: Piece[] = [];
    for (let o: Piece | undefined = first; o; o = next(o, 1)) line.push(o);
    for (const side of [0, 1]) {
      const made = collapse({tiles, width: line.length, depth: 1, fixed: x => {
        const o = line[x];
        return fresh.includes(o) ? clear(o, side) ? 'none' : undefined : fences[o.edge[side]]?.tall ? String(o.edge[side]) : 'none';
      }}, mix(seed, p.x, p.z, 0x6664 + side));
      for (const [x, o] of line.entries()) if (fresh.includes(o)) out[fresh.indexOf(o)].edge[side] = made?.grid[x].payload ?? -1;
    }
    for (const o of line) done.add(o);
  }
  if (rules.paint) {
    // Native streets can turn freely in uneven ground. Two otherwise independent
    // WFC fence lines can want the same outside corner. First planned edge owns
    // the whole cell; drop the conflicting edge rather than overlap foundations.
    const used = new Set(laid.flatMap(p=>edgesOf(rules,p).map(c=>c.x+','+c.z)));
    for (const p of out) for (const side of [0,1]) {
      if (!fences[p.edge[side]]?.tall) continue;
      const keys = besides(p,side).map(c=>c.x+','+c.z);
      if (keys.some(k=>used.has(k))) p.edge[side]=-1; else for (const k of keys) used.add(k);
    }
  }
  return out;
}
