// Town structures (halls, houses, walls, gates) on whole cubes, generated from
// a game's tile data. Where building.ts and tower.ts let wave function collapse
// decide the ways through and then ask whether they happen to join, here the
// ways through come first:
//
//   1. destinations  The seed picks where the doors, rooms, stair and ladder
//                    landings and wall-walk ends go.
//   2. routes        A seeded walk over the tile grid joins all of them on every
//                    level. Every tile side a route crosses must be open.
//   3. locks         Each route tile and each connector (stairs, spiral stair,
//                    ladder) gets its tile, before anything else is solved.
//   4. collapse      wfc.ts fills the rest around those fixed tiles. A
//                    contradiction, or a layout with a closed-off corner, is
//                    solved again with the next roll: same destinations, same
//                    routes, same locks.
//   5. validation    The finished cubes are walked (nav.ts, on walk.ts's own
//                    collision) from the door to every destination and back.
//
// The result is a blueprint: the whole list of blocks, one cube each, and
// nothing here places any of them. A place holds one block, and a floor lies
// under whatever stands on it, so the two can share a place. Pure and
// deterministic: same data, size and seed, same blueprint.
import {collapse, type WfcTile} from './wfc';
import {expandTile, variants, type ObjectCell, type Tileset, type TileDef, type Variant} from './building';
import {mix} from './terrain';
import {climbFaces, SLAB, type Columns, type Span} from './walk';
import {flood, reachable, type Ground, type Node} from './nav';
import {clash, overhead, type Cube, type ShapeInfo, type ShapeOf} from './tower';
import {finish, type Seeking} from './seeking';

/** A tile of a structure. Its rows draw only what stands inside it: the walls
 * along its sides come from its sockets and the level's frame. A socket may
 * list alternatives ("open|door|solid"): the tile stands for one tile of each. */
export interface MasonTile extends TileDef {
  group: string;         // what levels name to use it (Level.groups)
  room?: string;         // the destination it furnishes; used only there
  stations?: Anchor[];   // where people work in it, each on a free cell of its floor
}
/** What a socket label puts along a side: columns of blocks from the floor up,
 * one per cell, west to east seen from outside the south side; 0 is a gap. A
 * block with a ledge is turned so that its own north is the side it stands on,
 * and in the corner of two sides its ledge goes round (tower.ts LedgeDef.corner). */
export interface Frame { [socket: string]: number[][] }
/** A way between two levels, drawn as two tiles on the same spot: foot on the
 * lower level and head on the one above. enter and leave are the sides (0
 * north, 1 east, 2 south, 3 west) a walker comes in by below and goes out by
 * above, from and to the cells it starts and ends on. */
export interface LinkDef {
  kind: string; weight?: number; foot: string; head: string;
  enter: number; leave: number; from: {x: number, z: number}; to: {x: number, z: number};
}
export interface MasonSet {
  tileSize: number;
  storeyHeight: number;
  floor: number;         // the slab under every level; the ground's lie in it, their tops level with it
  legend: Tileset['legend'];
  frames: Record<string, Frame>;
  passable: string[];    // the sockets a route may cross
  wide: string[];        // those open along their whole side: nothing may stand along it
  weights?: Record<string, number>; // how much a tile showing this socket is favoured
  tiles: MasonTile[];
  links: LinkDef[];
}
/** The tile rectangle a level occupies, relative to the lot's south-west
 * corner. A floor may step back but never overhang its predecessor. */
export interface Footprint {x: number; z: number; width: number; depth: number}
const inFootprint = (r: Footprint, x: number, z: number): boolean => x >= r.x && z >= r.z && x < r.x + r.width && z < r.z + r.depth;
const withinFootprint = (outer: Footprint, inner: Footprint): boolean => inFootprint(outer, inner.x, inner.z) && inFootprint(outer, inner.x + inner.width - 1, inner.z + inner.depth - 1);
export interface Level {
  groups: string[];
  frame: string;
  height?: number;       // cubes of headroom under the next level; the set's by default
  rooms?: string[];      // destinations on this level, one tile each
  footprints?: Footprint[]; // seeded alternatives, contained in the previous level; omitted inherits it
}
/** An opening in the outer sides: on level, the side it is on and the tile
 * column or row, local to that level's footprint; a column left out is rolled from the seed. */
export interface Opening { level: number; side: number; at?: number; socket: string; name: string; terrace?: boolean }
export interface StructurePlan {
  tileset: string;
  width: number; depth: number; // in tiles
  levels: Level[];
  basement?: Level & {links?: string[]}; // one excavated level below level 0; optional connector kinds
  border: string;        // the socket of every other outer side
  openings: Opening[];   // the first is the front door
  links?: string[];      // the kinds of connector this structure may use, all by default
  climb?: boolean;       // false: no connector here; upper levels are reached from a neighbour's
  roof?: boolean;        // a slab over the top level
}
export interface Spot { name: string; x: number; z: number; y: number }
/** A place to work at, on the floor of a tile and turned with it: one cell for one person. The game's data says what
 * kinds there are; whoever goes to one looks it up by that (towns.ts TownUnit station), and a kind nobody names is just there. */
export interface Anchor { kind: string; x: number; z: number }
export interface Way { kind: string; from: Spot; to: Spot }
/** One storey's fixed decisions, for tests and tools: what was locked before the collapse. */
export interface Lock { level: number; tx: number; tz: number; key: string; route: number[] }
export interface Blueprint {
  cubes: Cube[];         // structure space: x in [0,width), z in [0,depth), y up from the ground
  width: number; depth: number; height: number; // in cells
  spots: Spot[];         // every destination; the first is the front door
  stations: Spot[];      // the places to work at, by kind: those that can be walked to
  ways: Way[];
  locks: Lock[];
  attempt: number;       // collapses it took over all levels
  footprints?: Footprint[]; // selected level rectangles, only for plans that ask for them
}

const step = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const opposite = (s: number) => (s + 2) & 3;
const side = (s: number, turns: number) => (s + 3 * turns) & 3;

export function checkMason(name: string, set: MasonSet, known: (id: number) => boolean, shapeOf: ShapeOf): void {
  const fail = (why: string): never => { throw new RangeError('Structure tileset ' + name + ': ' + why); };
  const n = set.tileSize;
  const shows = (t: MasonTile, s: number, of: string[]) => t.sockets[s].split('|').some(l => of.includes(l));
  if (!Number.isInteger(n) || n < 4 || n > 8 || n & 1) fail('tileSize must be 4, 6 or 8');
  if (!Number.isInteger(set.storeyHeight) || set.storeyHeight < 3 || set.storeyHeight > 8) fail('storeyHeight must be 3..8');
  if (shapeOf(set.floor)?.shape !== 'floor') fail('the floor object must have shape floor');
  if (!Array.isArray(set.passable) || !set.passable.length) fail('needs passable sockets');
  for (const [frame, sides] of Object.entries(set.frames ?? {})) for (const [socket, columns] of Object.entries(sides)) {
    if (!Array.isArray(columns) || columns.length !== n) fail('frame ' + frame + '.' + socket + ' needs ' + n + ' columns');
    for (const id of columns.flat()) if (id && shapeOf(id)?.shape !== 'block') fail('frame ' + frame + '.' + socket + ' uses ' + id + ', not a block');
  }
  const names = new Set<string>(), flat = tileset(set);
  for (const t of set.tiles) {
    if (names.has(t.name)) fail('tile names must be unique');
    names.add(t.name);
    if (!t.group) fail(t.name + ' needs a group');
    if (!t.rows || t.rows.length !== n || t.rows.some(r => [...r].length !== n)) fail(t.name + ' rows must be ' + n + ' by ' + n);
    if (t.over && (t.over.length !== n || t.over.some(r => [...r].length !== n))) fail(t.name + ' over must be ' + n + ' by ' + n);
    const objects = expandTile(flat, t).objects;
    for (const o of objects) {
      if (!known(o.id) || !shapeOf(o.id)) fail(t.name + ' uses object ' + o.id + ', which is no cube');
      if (shapeOf(o.id)!.height !== 1) fail(t.name + ' uses object ' + o.id + ', which is taller than one cube; stack it with tall');
    }
    const why = clash(flat, t, shapeOf);
    if (why) fail(why);
    // The lanes a route takes: from the middle to every side it may cross.
    const link = set.links.some(l => l.foot === t.name || l.head === t.name);
    if (link && !t.rotate) fail(t.name + ' is a connector and must rotate');
    if (link) continue;
    const taken = new Set(objects.filter(o => o.under || !overhead(shapeOf(o.id)!, o.y ?? 0)).map(o => o.x + ',' + o.z));
    const m = n / 2;
    for (let s = 0; s < 4; s++) if (shows(t, s, set.wide)) for (let i = 0; i < n; i++)
      if (taken.has(s === 0 ? i + ',' + (n - 1) : s === 2 ? i + ',0' : s === 1 ? (n - 1) + ',' + i : '0,' + i)) fail(t.name + ' stands something along its open side ' + s);
    for (let s = 0; s < 4; s++) if (shows(t, s, set.passable))
      for (let i = 0; i < m + 1; i++) for (const lane of [m - 1, m]) {
        const x = s === 1 ? n - 1 - i : s === 3 ? i : lane, z = s === 0 ? n - 1 - i : s === 2 ? i : lane;
        if (taken.has(x + ',' + z)) fail(t.name + ' stands something in the way to side ' + s);
      }
  }
  for (const t of set.tiles) checkAnchors(set, t, fail);
  for (const l of set.links) for (const t of [l.foot, l.head]) if (!names.has(t)) fail('link ' + l.kind + ' names a missing tile ' + t);
}
/** With somebody at every one of a tile's places to work, there is still a way in from each side it may be entered by, to
 * the middle of a room, to right beside every one of them, and from each of those sides to the next. */
function checkAnchors(set: MasonSet, t: MasonTile, fail: (why: string) => never): void {
  if (t.stations === undefined) return;
  const n = set.tileSize, m = n / 2, at = (c: {x: number, z: number}) => c.x + ',' + c.z;
  if (!Array.isArray(t.stations) || t.stations.length > n * n) fail(t.name + ' stations must be a list');
  if (set.links.some(l => l.foot === t.name || l.head === t.name)) fail(t.name + ' is a connector, and nobody works on it');
  const {objects, void: open} = expandTile(tileset(set), t);
  const full = new Set([...objects, ...open].map(at)), taken = new Set<string>();
  for (const a of t.stations) {
    if (!a || typeof a.kind !== 'string' || !/^[a-z][a-z0-9-]{0,31}$/.test(a.kind)) fail(t.name + ' stations need a kind of small letters');
    // The cells along a side may have its wall on them.
    if (![a.x, a.z].every(c => Number.isInteger(c) && c >= 1 && c < n - 1)) fail(t.name + ' ' + a.kind + ' station must be on a cell off its sides');
    if (full.has(at(a))) fail(t.name + ' ' + a.kind + ' station has something on it, or no floor');
    if (a.x === m && a.z === m) fail(t.name + ' ' + a.kind + ' station is in the middle, where whoever has none there goes');
    if (taken.has(at(a))) fail(t.name + ' has two stations on one cell');
    taken.add(at(a));
  }
  const doors: string[][] = [];
  for (let s = 0; s < 4; s++) if (t.sockets[s].split('|').some(l => set.passable.includes(l)))
    doors.push([m - 1, m].map(i => at(s === 0 ? {x: i, z: n - 1} : s === 1 ? {x: n - 1, z: i} : s === 2 ? {x: i, z: 0} : {x: 0, z: i})));
  const lanes = new Set(doors.flat()), free = (x: number, z: number) => {
    const c = at({x, z});
    return x >= 0 && z >= 0 && x < n && z < n && (lanes.has(c) || (x > 0 && z > 0 && x < n - 1 && z < n - 1)) && !full.has(c) && !taken.has(c);
  };
  const seen = new Set<string>(), queue: number[][] = [];
  const go = (x: number, z: number) => { if (free(x, z) && !seen.has(at({x, z}))) { seen.add(at({x, z})); queue.push([x, z]); } };
  const [x, z] = (doors[0]?.find(c => { const [x, z] = c.split(',').map(Number); return free(x, z); }) ?? '-1,-1').split(',').map(Number);
  go(x, z);
  for (const [x, z] of queue) for (const [dx, dz] of step) go(x + dx, z + dz);
  if (doors.some(d => !d.some(c => seen.has(c))) || t.room && !seen.has(at({x: m, z: m}))) fail(t.name + ' stations leave no way through');
  for (const a of t.stations) if (!step.some(([dx, dz]) => seen.has(at({x: a.x + dx, z: a.z + dz})))) fail(t.name + ' ' + a.kind + ' station at ' + at(a) + ' cannot be reached past the others');
}
export function checkStructure(name: string, plan: StructurePlan, sets: Record<string, MasonSet>): void {
  const fail = (why: string): never => { throw new RangeError('Structure ' + name + ': ' + why); };
  const set = sets[plan.tileset];
  if (!set) fail('names a missing tileset ' + plan.tileset);
  if (![plan.width, plan.depth].every(n => Number.isInteger(n) && n >= 1 && n <= 16)) fail('size must be 1..16 tiles');
  if (!plan.levels?.length || plan.levels.length > 6) fail('needs 1..6 levels');
  if (!plan.openings?.length || plan.openings[0].level !== 0) fail('needs a front door on the ground');
  if (plan.basement && (plan.climb === false || (plan.basement.height ?? set.storeyHeight) !== set.storeyHeight || plan.basement.footprints !== undefined)) fail('basement needs regular-height climbable full-lot levels');
  if (plan.openings.some(o => o.terrace && o.level < 1)) fail('terrace exits need an upper level');
  const full = {x: 0, z: 0, width: plan.width, depth: plan.depth};
  let previous = [full];
  for (const [k, l] of plan.levels.entries()) {
    if (l.footprints !== undefined) {
      if (!Array.isArray(l.footprints) || !l.footprints.length || l.footprints.length > 16 || l.footprints.some(r =>
          !r || ![r.x, r.z, r.width, r.depth].every(Number.isInteger) || r.width < 1 || r.depth < 1 || !withinFootprint(full, r) ||
          !k && (r.width !== full.width || r.depth !== full.depth))) fail('footprints must be 1..16 whole tile rectangles within the lot, ground full');
      if (l.footprints.some(r => !previous.some(p => withinFootprint(p, r))) || previous.some(p => !l.footprints!.some(r => withinFootprint(p, r))))
        fail('each footprint alternative must step back from its preceding level');
      previous = l.footprints;
    }
    if (plan.levels.some(l => l.footprints) && plan.openings.some(o => o.level === k && o.at !== undefined && (!Number.isInteger(o.at) || previous.some(r => o.at! < 0 || o.at! >= (o.side & 1 ? r.depth : r.width)))))
      fail('an opening column is outside its level footprint');
    if (!set.frames[l.frame]) fail('names a missing frame ' + l.frame);
    if (!set.tiles.some(t => l.groups.includes(t.group))) fail('has a level with no tiles: ' + l.groups);
    for (const r of l.rooms ?? []) if (!set.tiles.some(t => l.groups.includes(t.group) && t.room === r)) fail('has no tile for its room ' + r);
  }
  if (plan.basement) {
    const l = plan.basement;
    if (!set.frames[l.frame]) fail('names a missing frame ' + l.frame);
    if (!set.tiles.some(t => l.groups.includes(t.group))) fail('has a basement with no tiles: ' + l.groups);
    for (const r of l.rooms ?? []) if (!set.tiles.some(t => l.groups.includes(t.group) && t.room === r)) fail('has no tile for its basement room ' + r);
  }
  for (const k of [...plan.links ?? [], ...plan.basement?.links ?? []]) if (!set.links.some(l => l.kind === k)) fail('names a missing connector ' + k);
}

const tileset = (set: MasonSet): Tileset => ({tileSize: set.tileSize, border: '', legend: set.legend, tiles: set.tiles,
  storeyHeight: set.storeyHeight});
type Tile = WfcTile<Variant & {group: string, room?: string, link: boolean}>;
const cooked = new WeakMap<MasonSet, Tile[]>();
function tilesOf(set: MasonSet): Tile[] {
  let all = cooked.get(set);
  if (!all) {
    all = [];
    const links = new Set(set.links.flatMap(l => [l.foot, l.head]));
    for (const t of set.tiles) {
      // One tile for each choice of its sockets, weighed by what they show.
      let shown: string[][] = [[]];
      for (const s of t.sockets) shown = shown.flatMap(had => s.split('|').map(l => [...had, l]));
      const defs = shown.map((sockets, i): TileDef => ({...t, name: t.name + '~' + i, sockets: sockets as TileDef['sockets'],
        weight: Math.max(1, Math.round(sockets.reduce((w, l) => w * (set.weights?.[l] ?? 1), t.weight ?? 1)))}));
      const seen = new Set<string>();
      for (const v of variants({...tileset(set), tiles: defs})) {
        const twin = v.payload.turns + '|' + v.sockets.join('|'), flat = v.sockets.join('|') + '#' +
          JSON.stringify(v.payload.objects.slice().sort((a, b) => a.x - b.x || a.z - b.z)) + JSON.stringify(v.payload.void);
        if (seen.has(links.has(t.name) ? twin : flat)) continue; // a turn that draws one had already
        seen.add(links.has(t.name) ? twin : flat);
        all.push({...v, payload: {...v.payload, name: t.name, group: t.group, room: t.room, link: links.has(t.name)}});
      }
    }
    cooked.set(set, all);
  }
  return all;
}

type Rolled = {def: LinkDef, tx: number, tz: number, turns: number};
type Need = {sides: Set<number>, room?: string, link?: {name: string, turns: number}};

/** The blueprint for a plan and a seed; undefined if no roll of the bounded
 * retries gives one whose every destination can be walked to. */
export function blueprint(...args: Parameters<typeof seekingBlueprint>): Blueprint | undefined { return finish(seekingBlueprint(...args)); }
/** Each WFC attempt can be paced by a caller doing world search. */
export function* seekingBlueprint(set: MasonSet, plan: StructurePlan, seed: number, shapeOf: ShapeOf, rolls = 64, accept?: (b: Blueprint) => boolean): Seeking<Blueprint | undefined> {
  const basement = plan.basement, ground = basement ? 1 : 0;
  // Keep public openings/levels numbered from the entry level. Internally solve from
  // bottom to top with the same locked routes, then translate the coordinate origin.
  const kinds = basement?.links ?? set.links.map(l => l.kind);
  const groups = (side: 'foot' | 'head') => set.links.filter(l => kinds.includes(l.kind)).map(l => set.tiles.find(t => t.name === l[side])!.group);
  const add = (l: Level, more: string[]): Level => ({...l, groups: [...new Set([...l.groups, ...more])]});
  const expanded = basement ? {...plan, levels: [add(basement, groups('foot')), add(plan.levels[0], groups('head')), ...plan.levels.slice(1)],
    openings: plan.openings.map(o => ({...o, level: o.level + ground}))} : plan;
  for (let roll = 0; roll < rolls; roll++) {
    yield -3000; // One bounded WFC attempt per server slice, including founding.
    const b = draft(set, expanded, mix(seed, roll, plan.width * 64 + plan.depth, 0x4d53), shapeOf, ground, kinds);
    if (!b) continue;
    if (!basement) { if (!accept || accept(b)) return b; continue; }
    const depth = basement.height ?? set.storeyHeight, lower = <T extends {y: number}>(c: T): T => ({...c, y: c.y - depth});
    const made = {...b, height: b.height - depth, cubes: b.cubes.map(lower), spots: b.spots.map(lower), stations: b.stations.map(lower),
      ways: b.ways.map(w => ({...w, from: lower(w.from), to: lower(w.to)})), locks: b.locks.map(l => ({...l, level: l.level - ground})),
      ...b.footprints ? {footprints: b.footprints.slice(ground)} : {}};
    if (!accept || accept(made)) return made;
  }
  return undefined;
}

function draft(set: MasonSet, plan: StructurePlan, seed: number, shapeOf: ShapeOf, ground = 0,
    cellarLinks: string[] = []): Blueprint | undefined {
  const {width, depth} = plan, size = set.tileSize, all = tilesOf(set), levels = plan.levels.length;
  const passable = new Set(set.passable);
  let count = 0;
  const roll = (n: number) => (mix(seed, ++count, 0, 0x526f) >>> 0) % n;
  const full = {x: 0, z: 0, width, depth}, regions: Footprint[] = [];
  for (let k = 0; k < levels; k++) {
    const below = regions[k - 1] ?? full, choices = plan.levels[k].footprints?.filter(r => withinFootprint(below, r));
    if (choices && !choices.length) return undefined;
    regions.push({...choices ? choices.length === 1 ? choices[0] : choices[roll(choices.length)] : below});
  }
  const inLevel = (k: number, x: number, z: number) => inFootprint(regions[k], x, z);
  const at = (x: number, z: number) => z * width + x;

  // 1. Destinations. Openings first, then one connector per gap, then rooms.
  const openings = plan.openings.map(o => {
    const r = regions[o.level], along = o.at ?? roll(o.side & 1 ? r.depth : r.width);
    const [tx, tz] = o.side === 0 ? [along, r.depth - 1] : o.side === 2 ? [along, 0] : o.side === 1 ? [r.width - 1, along] : [0, along];
    return {...o, tx: r.x + tx, tz: r.z + tz};
  });
  // An explicitly named terrace exit must have a terrace on its far side in
  // the particular footprint roll, rather than be an upper door over open air.
  if (openings.some(o => o.terrace && (o.level < 1 || !inLevel(o.level - 1, o.tx + step[o.side][0], o.tz + step[o.side][1])))) return undefined;
  const links: Rolled[] = [];
  const climbs = plan.climb !== false && levels > 1;
  for (let k = 0; climbs && k < levels - 1; k++) {
    const options: Rolled[] = [];
    for (const def of set.links) {
      const kinds = k < ground ? cellarLinks : plan.links;
      if (kinds && !kinds.includes(def.kind)) continue;
      const group = (name: string) => set.tiles.find(t => t.name === name)!.group;
      if (!plan.levels[k].groups.includes(group(def.foot)) || !plan.levels[k + 1].groups.includes(group(def.head))) continue;
      for (let tz = 0; tz < depth; tz++) for (let tx = 0; tx < width; tx++) for (let turns = 0; turns < 4; turns++) {
        const enter = side(def.enter, turns), leave = side(def.leave, turns);
        if (!inLevel(k, tx, tz) || !inLevel(k + 1, tx, tz) || !inLevel(k, tx + step[enter][0], tz + step[enter][1]) || !inLevel(k + 1, tx + step[leave][0], tz + step[leave][1])) continue;
        if (openings.some(o => (o.level === k || o.level === k + 1) && o.tx === tx && o.tz === tz)) continue;
        const below = links[k - 1];
        if (below && ((below.tx === tx && below.tz === tz) ||
            same(below, side(below.def.leave, below.turns), tx, tz) || same({tx, tz}, enter, below.tx, below.tz))) continue;
        for (let w = def.weight ?? 1; w > 0; w--) options.push({def, tx, tz, turns});
      }
    }
    // A kind first, so the kind with the most room doesn't always win.
    if (!options.length) return undefined;
    const kinds = [...new Set(options.map(o => o.def.kind))];
    const kind = kinds[roll(kinds.length)], of = options.filter(o => o.def.kind === kind);
    links.push(of[roll(of.length)]);
  }
  const needs: Map<number, Need>[] = plan.levels.map(() => new Map());
  const need = (level: number, tx: number, tz: number) => {
    let n = needs[level].get(at(tx, tz));
    if (!n) needs[level].set(at(tx, tz), n = {sides: new Set()});
    return n;
  };
  const linkOn = (level: number, tx: number, tz: number) =>
    links.findIndex((l, k) => (k === level || k === level - 1) && l.tx === tx && l.tz === tz);
  const rooms: {level: number, name: string, tx: number, tz: number}[] = [];
  for (let k = 0; k < levels; k++) for (const name of plan.levels[k].rooms ?? []) {
    // Clear of the connectors and of the tiles they are entered and left by.
    const kept = (tx: number, tz: number) => links.some((l, i) => (i === k && same(l, side(l.def.enter, l.turns), tx, tz)) ||
      (i === k - 1 && same(l, side(l.def.leave, l.turns), tx, tz)));
    const free: number[][] = [];
    for (let tz = 0; tz < depth; tz++) for (let tx = 0; tx < width; tx++)
      if (inLevel(k, tx, tz) && linkOn(k, tx, tz) < 0 && !kept(tx, tz) && !rooms.some(r => r.level === k && r.tx === tx && r.tz === tz) &&
          !openings.some(o => o.level === k && o.tx === tx && o.tz === tz)) free.push([tx, tz]);
    if (!free.length) return undefined;
    const [tx, tz] = free[roll(free.length)];
    rooms.push({level: k, name, tx, tz});
    need(k, tx, tz).room = name;
  }

  // 2. Routes: on each level, from where a walker arrives to every
  // destination, the cheapest way over seeded side costs. A connector is
  // entered and left only by its own sides, so no route runs through one.
  for (let k = 0; k < levels; k++) {
    const up = links[k], down = links[k - 1];
    const targets: number[] = [];
    let start: number;
    if (k > 0 && down) {
      const s = side(down.def.leave, down.turns);
      start = at(down.tx + step[s][0], down.tz + step[s][1]);
      need(k, down.tx, down.tz).link = {name: down.def.head, turns: down.turns};
      need(k, down.tx, down.tz).sides.add(s);
      need(k, down.tx + step[s][0], down.tz + step[s][1]).sides.add(opposite(s));
    } else {
      const o = openings.find(o => o.level === k);
      if (o) start = at(o.tx, o.tz);
      else if (k < ground && up) {
        // An underground level has no outside entrance; the up-connector is
        // its way back to daylight and the origin of its reserved routes.
        const s = side(up.def.enter, up.turns);
        start = at(up.tx + step[s][0], up.tz + step[s][1]);
      } else return undefined; // nothing leads here
    }
    for (const o of openings) if (o.level === k) { need(k, o.tx, o.tz); targets.push(at(o.tx, o.tz)); }
    for (const r of rooms) if (r.level === k) targets.push(at(r.tx, r.tz));
    if (up) {
      const s = side(up.def.enter, up.turns), nx = up.tx + step[s][0], nz = up.tz + step[s][1];
      need(k, up.tx, up.tz).link = {name: up.def.foot, turns: up.turns};
      need(k, up.tx, up.tz).sides.add(s);
      need(k, nx, nz).sides.add(opposite(s));
      targets.push(at(nx, nz));
    }
    const salt = mix(seed, k, 0, 0x5257);
    // The cost of crossing between two tiles, the same from either side.
    const cost = (a: number, b: number) => 4 + (mix(salt, Math.min(a, b), Math.max(a, b), 1) >>> 0) % 7;
    const joined = new Set([start]);
    need(k, start % width, Math.floor(start / width));
    for (const target of targets) {
      if (joined.has(target)) continue;
      const best = new Map<number, number>(), from = new Map<number, number>(), open = new Set<number>(joined);
      for (const c of joined) best.set(c, 0);
      while (open.size) {
        let c = -1;
        for (const o of open) if (c < 0 || best.get(o)! < best.get(c)! || (best.get(o) === best.get(c) && o < c)) c = o;
        open.delete(c);
        if (c === target) break;
        // A room is the end of a way, not part of one.
        if (needs[k].get(c)?.room) continue;
        const x = c % width, z = (c - x) / width;
        for (let s = 0; s < 4; s++) {
          const nx = x + step[s][0], nz = z + step[s][1];
          if (!inLevel(k, nx, nz) || linkOn(k, nx, nz) >= 0) continue;
          const n = at(nx, nz), d = best.get(c)! + cost(c, n);
          if (d < (best.get(n) ?? Infinity)) { best.set(n, d); from.set(n, c); open.add(n); }
        }
      }
      if (!best.has(target)) return undefined;
      for (let c = target; !joined.has(c);) {
        const p = from.get(c)!;
        const s = step.findIndex(([dx, dz]) => at((p % width) + dx, Math.floor(p / width) + dz) === c &&
          inLevel(k, (p % width) + dx, Math.floor(p / width) + dz));
        need(k, p % width, Math.floor(p / width)).sides.add(s);
        need(k, c % width, Math.floor(c / width)).sides.add(opposite(s));
        joined.add(c);
        c = p;
      }
    }
  }

  const border = (level: number, x: number, z: number, s: number) =>
    openings.find(o => o.level === level && o.side === s && o.tx === x && o.tz === z)?.socket ?? plan.border;
  const placeable = (t: Tile, k: number) => {
    for (let z = 0; z < depth; z++) for (let x = 0; x < width; x++)
      if (inLevel(k, x, z) && step.every(([dx, dz], s) => inLevel(k, x + dx, z + dz) ? t.sockets[s] !== plan.border : t.sockets[s] === border(k, x, z, s))) return true;
    return false;
  };
  const locks: Lock[] = [];
  const grids: Tile[][] = [];
  let attempts = 0;
  for (let k = 0; k < levels; k++) {
    // 3. Locks: a tile for every tile on a route, before the collapse. A
    // short search that backs up when two of them can't stand side by side.
    // Tiles this level may use, less those no cell's outer sides allow.
    const group = all.filter(t => plan.levels[k].groups.includes(t.payload.group) && placeable(t, k));
    const cells = [...needs[k].keys()].sort((a, b) => a - b);
    const could = new Map(cells.map(c => {
      const n = needs[k].get(c)!, x = c % width, z = (c - x) / width;
      return [c, group.filter(t => (n.link ? t.payload.name === n.link.name && t.payload.turns === n.link.turns : !t.payload.link && t.payload.room === n.room) &&
        step.every(([dx, dz], s) => (!n.sides.has(s) || passable.has(t.sockets[s])) &&
          (inLevel(k, x + dx, z + dz) || t.sockets[s] === border(k, x, z, s))))];
    }));
    let grid: Tile[] | undefined, picked = new Map<number, Tile>();
    for (let l = 0; l < 6 && !grid; l++) {
      picked = new Map();
      let budget = 400;
      const lock = (): boolean => {
        // The tile with the fewest choices left goes next.
        let c = -1, fits: Tile[] = [];
        for (const o of cells) if (!picked.has(o)) {
          const x = o % width, z = (o - x) / width;
          const beside = step.map(([dx, dz]) => inLevel(k, x + dx, z + dz) ? picked.get(at(x + dx, z + dz)) : undefined);
          const left = could.get(o)!.filter(t => beside.every((n, s) => !n || n.sockets[opposite(s)] === t.sockets[s]));
          if (!left.length) return false;
          if (c < 0 || left.length < fits.length) { c = o; fits = left; }
        }
        if (c < 0) return true;
        for (const t of shuffled(fits, mix(seed, k * 64 + l, c, 0x4c4f))) {
          if (--budget < 0) return false;
          picked.set(c, t);
          if (lock()) return true;
          picked.delete(c);
        }
        return false;
      };
      if (!lock()) continue;
      // 4. The rest, around them. Every open cell must join the routes.
      const first = cells.find(c => !needs[k].get(c)!.link)!;
      const r = regions[k], m = size / 2, w = r.width * size;
      const origin = ((Math.floor(first / width) - r.z) * size + m) * w + (first % width - r.x) * size + m;
      for (let a = 0; a < 6 && !grid; a++) {
        attempts++;
        const solved = collapse({
          tiles: group.filter(t => (!t.payload.link && !t.payload.room) || [...picked.values()].includes(t)), width: r.width, depth: r.depth,
          border: (x, z, s) => border(k, r.x + x, r.z + z, s),
          fixed: (x, z) => picked.get(at(r.x + x, r.z + z))?.key,
          free: t => !t.payload.link && !t.payload.room,
          accept: g => joinedUp(set, plan.levels[k], g, r.width, r.depth, shapeOf, origin)
        }, mix(seed, k * 64 + l, a, 0x4653), 4);
        grid = solved?.grid;
      }
    }
    if (!grid) return undefined;
    for (const [c, t] of picked) locks.push({level: k, tx: c % width, tz: Math.floor(c / width), key: t.key, route: [...needs[k].get(c)!.sides].sort()});
    grids.push(grid);
  }

  // The blocks, bottom up: each level's slab, its walls and what stands in it.
  const cubes: Cube[] = [], w = width * size, d = depth * size;
  let base = 0;
  const bases: number[] = [];
  const filledUnder = new Set<string>(); // cells whose level below reaches this floor
  const put = (id: number, x: number, y: number, z: number, turns: number) => cubes.push({id, x, y, z, turns: turns & 3});
  for (let k = 0; k <= levels; k++) {
    bases.push(base);
    const roof = k === levels;
    if (roof && !plan.roof) break;
    const r = regions[k], under = k ? regions[k - 1] : r, voids = new Set<string>();
    if (!roof) grids[k].forEach((t, i) => { for (const v of t.payload.void) voids.add(((r.x + i % r.width) * size + v.x) + ',' + ((r.z + Math.floor(i / r.width)) * size + v.z)); });
    // The roof of what stood below becomes a terrace where this floor steps
    // back. Its openings and stairs only remove their explicitly reserved voids.
    for (let z = under.z * size; z < (under.z + under.depth) * size; z++) for (let x = under.x * size; x < (under.x + under.width) * size; x++)
      if (!voids.has(x + ',' + z) && !filledUnder.has(x + ',' + z)) put(set.floor, x, base, z, 0);
    if (roof) break;
    filledUnder.clear();
    const height = plan.levels[k].height ?? set.storeyHeight;
    for (const c of standing(set, plan.levels[k], grids[k], r.width, shapeOf)) {
      const x = r.x * size + c.x, z = r.z * size + c.z;
      put(c.id, x, base + c.y, z, c.turns);
      if (shapeOf(c.id)!.shape === 'block' && c.y + 1 === height) filledUnder.add(x + ',' + z);
    }
    base += height;
  }

  // Where everyone is going, in cells.
  const m = size / 2;
  const spot = (name: string, tx: number, tz: number, level: number): Spot => ({name, x: tx * size + m, z: tz * size + m, y: bases[level]});
  const turned = (l: Pick<Rolled, 'tx' | 'tz' | 'turns'>, c: {x: number, z: number}) => {
    let {x, z} = c;
    for (let i = 0; i < l.turns; i++) [x, z] = [size - 1 - z, x];
    return {x: l.tx * size + x, z: l.tz * size + z};
  };
  const spots = [...openings.map(o => {
    // Just inside the opening, on its threshold.
    const s = spot(o.name, o.tx, o.tz, o.level);
    if (o.side === 0) s.z = (o.tz + 1) * size - 1; else if (o.side === 2) s.z = o.tz * size; else if (o.side === 1) s.x = (o.tx + 1) * size - 1; else s.x = o.tx * size;
    return s;
  }), ...rooms.map(r => spot(r.name, r.tx, r.tz, r.level))];
  // An opening onto a setback has another destination just out on the
  // terrace. Require an actual traversable floor both ways through its door.
  const terraces = openings.flatMap((o, i): Spot[] => {
    const [dx, dz] = step[o.side];
    return o.level > 0 && inLevel(o.level - 1, o.tx + dx, o.tz + dz) && !inLevel(o.level, o.tx + dx, o.tz + dz)
      ? [{...spots[i], name: o.name + '-terrace', x: spots[i].x + dx, z: spots[i].z + dz}] : [];
  });
  const ways = links.map((l, k): Way => ({kind: l.def.kind,
    from: {name: l.def.kind, ...turned(l, l.def.from), y: bases[k]}, to: {name: l.def.kind, ...turned(l, l.def.to), y: bases[k + 1]}}));

  // 5. Walk it. A level with no way up of its own (a wall section between two
  // stairs) is walked from its own ends.
  const columns = columnsOf(cubes, w, d, shapeOf);
  const inside = (x: number, z: number) => x >= -1 && z >= -1 && x <= w && z <= d;
  for (let k = 0; k < levels; k++) {
    if (k > 0 && climbs) break;
    const from = ground && climbs ? spots[0] : spots.find(s => s.y === bases[k])!;
    const goals: Node[] = [...spots, ...terraces, ...ways.map(l => l.to)].filter(s => climbs || s.y === bases[k]);
    if (!reachable(columns, () => false, from, goals, {inside})) return undefined;
    if ((climbs || terraces.length > 0) && !goals.every(g => reachable(columns, () => false, g, [from], {inside}))) return undefined;
  }
  return {cubes, width: w, depth: d, height: base, spots: [...settled(), ...terraces], stations: anchored(), ways, locks, attempt: attempts,
    ...plan.levels.some(l => l.footprints) ? {footprints: regions} : {}};
  /** The rooms' own spots, turned with their tile where people work there, so that they are never on a place of theirs. */
  function settled(): Spot[] {
    return spots.map((s, i) => {
      const r = rooms[i - openings.length], f = r && regions[r.level], t = r && grids[r.level][(r.tz - f.z) * f.width + r.tx - f.x].payload;
      return r && set.tiles.find(o => o.name === t!.name)!.stations?.length ? {...s, ...turned({tx: r.tx, tz: r.tz, turns: t!.turns}, {x: m, z: m})} : s;
    });
  }
  // What a layout has of them is no reason to take another: a seed lays out as it did before a game's tiles had any.
  function anchored(): Spot[] {
    const all = grids.flatMap((grid, k) => grid.flatMap((t, i) => (set.tiles.find(o => o.name === t.payload.name)!.stations ?? []).map(a => {
      let {x, z} = a;
      for (let n = 0; n < t.payload.turns; n++) [x, z] = [size - 1 - z, x];
      const r = regions[k];
      return {name: a.kind, x: (r.x + i % r.width) * size + x, z: (r.z + Math.floor(i / r.width)) * size + z, y: bases[k]};
    })));
    return all.length ? walkable({columns, solid: () => false}, spots[0], all, inside) : [];
  }
}

/** The kinds of place there are sure to be in a building of this plan, by the name of its room or opening, in the order its
 * tile has them. What an opening leads into is any tile that can have it in its side, so only what each of those has counts. */
export function furnished(set: MasonSet, plan: Pick<StructurePlan, 'levels' | 'openings'>): {name: string, kinds: string[]}[] {
  const kindsOf = (t: MasonTile) => (t.stations ?? []).map(a => a.kind), on = (l: Level) => set.tiles.filter(t => l.groups.includes(t.group));
  return [...plan.openings.map(o => {
    const could = on(plan.levels[o.level]).filter(t => !t.room && t.sockets.some(s => s.split('|').includes(o.socket))).map(kindsOf);
    return {name: o.name, kinds: could.length ? could[0].filter((k, i) => could.every(c => c.filter(o => o === k).length > could[0].slice(0, i).filter(o => o === k).length)) : []};
  }), ...plan.levels.flatMap(l => (l.rooms ?? []).flatMap(name => on(l).filter(t => t.room === name).map(t => ({name, kinds: kindsOf(t)}))))];
}

/** Those of these places that somebody who comes in there can walk to. */
export function walkable(g: Ground, from: Node, places: Spot[], inside: (x: number, z: number) => boolean): Spot[] {
  const got = new Map<string, number[]>();
  for (const n of flood(g, from, {inside})) { const c = n.x + ',' + n.z, list = got.get(c); if (list) list.push(n.y); else got.set(c, [n.y]); }
  return places.filter(p => got.get(p.x + ',' + p.z)?.some(y => Math.abs(y - p.y) < 0.1));
}
const same = (a: {tx: number, tz: number}, s: number, tx: number, tz: number) => a.tx + step[s][0] === tx && a.tz + step[s][1] === tz;
function shuffled(list: Tile[], seed: number): Tile[] {
  // Heavier tiles tend to come first; ties by key keep it stable.
  return list.map((t, i) => ({t, r: Math.pow(((mix(seed, i, 0, 7) >>> 0) + 1) / 4294967297, 1 / t.weight)}))
    .sort((a, b) => b.r - a.r || (a.t.key < b.t.key ? -1 : 1)).map(o => o.t);
}

/** The blocks standing on a level: what its tiles draw, and the frame along
 * their sides, a wall winning over furniture. */
function standing(set: MasonSet, level: Level, grid: Tile[], width: number, shapeOf: ShapeOf): (ObjectCell & {y: number})[] {
  const size = set.tileSize, out: (ObjectCell & {y: number})[] = [], frame = set.frames[level.frame];
  grid.forEach((t, i) => {
    const tx = i % width, tz = Math.floor(i / width), ox = tx * size, oz = tz * size;
    const cells = new Map<string, ObjectCell[]>();
    for (const o of t.payload.objects) {
      const list: ObjectCell[] = cells.get(o.x + ',' + o.z) ?? [], y = o.y ?? 0;
      if (o.under) for (let h = 0; h < y; h++) list.push({id: o.under, x: ox + o.x, z: oz + o.z, turns: 0, y: h});
      for (let h = 0; h < (o.tall ?? 1); h++) list.push({id: o.id, x: ox + o.x, z: oz + o.z, turns: o.turns, y: y + h});
      cells.set(o.x + ',' + o.z, list);
    }
    const last = size - 1;
    for (let s = 0; s < 4; s++) {
      const columns = frame[t.sockets[s]];
      // Between two tiles the one to the south or west draws the wall.
      if (!columns || (s === 2 && tz > 0) || (s === 3 && tx > 0)) continue;
      columns.forEach((column, c) => {
        const x = s === 0 ? last - c : s === 2 ? c : s === 1 ? last : 0, z = s === 1 ? c : s === 3 ? last - c : s === 0 ? last : 0;
        const list = column.map((id, y) => ({id, x: ox + x, z: oz + z, turns: id && shapeOf(id)!.ledge ? -s & 3 : 0, y})).filter(o => o.id);
        // Where two sides meet, the corner takes the taller of the two.
        const key = x + ',' + z, had = cells.get(key);
        if (!list.length) return;
        if (!had || !frameOwned.has(had)) { cells.set(key, list); frameOwned.add(list); return; }
        const [over, less] = had.length >= list.length ? [had, list] : [list, had], both = over.map(o => rounded(o, less.find(l => l.y === o.y), shapeOf));
        cells.set(key, both); frameOwned.add(both);
      });
    }
    for (const list of cells.values()) out.push(...list as (ObjectCell & {y: number})[]);
  });
  return out;
}
/** What stands in the corner of two walls: a ledge out of either goes on to the
 * end of its wall, and where both have one of a kind it goes round. */
function rounded(a: ObjectCell, b: ObjectCell | undefined, shapeOf: ShapeOf): ObjectCell {
  const p = shapeOf(a.id)!.ledge, q = b && shapeOf(b.id)!.ledge;
  if (!q) return a;
  if (!p) return b!;
  const id = p.corner ?? q.corner, c = id !== undefined && shapeOf(id)?.ledge;
  if (!c || c.base !== p.base || c.base !== q.base || c.height !== p.height || c.height !== q.height) return a;
  const want = climbFaces(p.sides, a.turns) | climbFaces(q.sides, b!.turns);
  for (let turns = 0; turns < 4; turns++) if (climbFaces(c.sides, turns) === want) return {...a, id: id as number, turns};
  return a;
}
const frameOwned = new WeakSet<ObjectCell[]>();

// Every cell of a level a body can stand on joins the routes: no block in the
// way from the floor to two cubes up, no beam too low to walk under, and no void.
function joinedUp(set: MasonSet, level: Level, grid: Tile[], width: number, depth: number, shapeOf: ShapeOf, origin: number): boolean {
  const size = set.tileSize, w = width * size, d = depth * size, open = new Uint8Array(w * d).fill(1);
  for (const c of standing(set, level, grid, width, shapeOf)) if (c.y < 2 && shapeOf(c.id)!.shape !== 'floor' && !overhead(shapeOf(c.id)!, c.y)) open[c.z * w + c.x] = 0;
  grid.forEach((t, i) => { for (const v of t.payload.void) { open[(Math.floor(i / width) * size + v.z) * w + i % width * size + v.x] = 0; } });
  const linkCells = new Set<number>(); // a connector's own nooks are its tile's business
  grid.forEach((t, i) => { if (t.payload.link)
    for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) linkCells.add((Math.floor(i / width) * size + z) * w + i % width * size + x); });
  if (!open[origin]) return false;
  const seen = new Uint8Array(w * d);
  const fill = (from: number) => {
    const queue = [from];
    seen[from] = 1;
    for (let head = 0; head < queue.length; head++) {
      const c = queue[head], x = c % w, z = (c - x) / w;
      for (const [dx, dz] of step) {
        const nx = x + dx, nz = z + dz, n = nz * w + nx;
        if (nx >= 0 && nx < w && nz >= 0 && nz < d && open[n] && !seen[n]) { seen[n] = 1; queue.push(n); }
      }
    }
    return queue;
  };
  fill(origin);
  // A gap behind furniture is no room; anything bigger that is shut off is.
  for (let c = 0; c < w * d; c++) if (open[c] && !seen[c] && !linkCells.has(c) && fill(c).length > size) return false;
  return true;
}

const rise = [[0, 1], [-1, 0], [0, -1], [1, 0]];
/** The part of a column one block fills (walk.ts Span), its sides turned with it. */
export function spanAt(c: Cube, {shape, height, climb, ledge, beam}: ShapeInfo): Span {
  if (shape === 'block') {
    const s: Span = {lo: c.y, hi: c.y + height};
    if (climb) s.climb = climbFaces(climb, c.turns);
    if (ledge) s.lip = {faces: climbFaces(ledge.sides, c.turns), lo: c.y + ledge.base, hi: c.y + (ledge.base + ledge.height)};
    return s;
  }
  if (shape === 'beam') return {lo: c.y + beam!.base, hi: c.y + (beam!.base + beam!.height), beam: climbFaces(beam!.ways, c.turns)};
  if (shape === 'floor') return {lo: c.y - SLAB, hi: c.y};
  const [dx, dz] = rise[c.turns & 3];
  return {lo: c.y, hi: c.y + 1, ramp: {x: c.x, z: c.z, dx, dz}};
}
export function columnsOf(cubes: Cube[], w: number, d: number, shapeOf: ShapeOf): Columns {
  const base = cubes.reduce((y, c) => Math.min(y, c.y), 0);
  const spans = new Map<number, Span[]>(), none = {base: 0, spans: []};
  for (const c of cubes) {
    const key = c.z * w + c.x, list = spans.get(key), s = spanAt(c, shapeOf(c.id)!);
    if (list) list.push(s); else spans.set(key, [s]);
  }
  return (x, z) => {
    if (x < 0 || z < 0 || x >= w || z >= d) return none;
    const list = spans.get(z * w + x);
    return list ? {base, spans: list} : {base, spans: []};
  };
}
