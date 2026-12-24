// Standing blocks: what of a town's plan (towns.ts) is really there. A work's
// blocks are known from the start, in the order they are placed; each is
// missing, whole or damaged, and only the ones there hold anybody up or stand
// in anybody's way. index.ts keeps that as text, a character per block, so a
// placed block changes one short row; this file reads and writes that text,
// and turns it into what walking, shooting and pathfinding ask about a cell.
import {BODY, LIP, cellOf, fills, type Span} from './walk';
import {flood, type Node} from './nav';
import {type Cube} from './tower';
import {type Spot} from './mason';

/** Blocks in one row of a work's state. */
export const SECTION = 128;
/** The most blows a block can take: its state is one digit, base 36. */
export const maxHits = 35;
/** How far from its eye a character works: enough for a storey from the ground. */
export const workReach = 6;

const EDGE = 2 ** 25;
const cell = (x: number, z: number) => x * 2 * EDGE + z;

export const packBlocks = (cubes: Cube[]) => JSON.stringify(cubes.flatMap(c => [c.id, c.x, c.y, c.z, c.turns]));
export function unpackBlocks(text: string): Cube[] {
  const n = JSON.parse(text) as number[], out: Cube[] = [];
  for (let i = 0; i + 4 < n.length; i += 5) out.push({id: n[i], x: n[i + 1], y: n[i + 2], z: n[i + 3], turns: n[i + 4]});
  return out;
}

/** One work: its blocks and which are there. Kept in memory between calls and
 * checked against the rows' stamp (index.ts), so it is never trusted alone. */
export class Fabric {
  stamp = -1n;
  readonly state: Uint8Array;
  private readonly spans: Span[];
  private readonly columns = new Map<number, number[]>();
  private readonly standing = new Map<number, Span[]>();
  private readonly lowFirst: number[];
  private readonly highFirst: number[];
  private readonly ledges: boolean; // whether any block of it has something that sticks out
  constructor(readonly blocks: Cube[], readonly full: Uint8Array, spanOf: (c: Cube) => Span, readonly paint: (id: number) => number = () => 0) {
    this.state = new Uint8Array(blocks.length);
    this.spans = blocks.map(spanOf);
    this.ledges = this.spans.some(s => s.lip);
    const byHeight = (i: number, j: number) => blocks[i].y - blocks[j].y;
    this.lowFirst = blocks.map((_, i) => i).sort((i,j) => byHeight(i,j) || i-j);
    this.highFirst = [...this.lowFirst].sort((i,j) => byHeight(j,i) || i-j);
    blocks.forEach((b, i) => {
      const k = cell(b.x, b.z), list = this.columns.get(k);
      if (list) list.push(i); else this.columns.set(k, [i]);
    });
  }
  get sections() { return Math.ceil(this.blocks.length / SECTION); }
  /** A block's state now: 0 when it isn't there. */
  set(i: number, hits: number) {
    if (this.state[i] === hits) return;
    if (!this.state[i] !== !hits) this.standing.delete(cell(this.blocks[i].x, this.blocks[i].z));
    this.state[i] = hits;
  }
  text(section: number): string {
    let s = '';
    for (let i = section * SECTION; i < Math.min(this.blocks.length, (section + 1) * SECTION); i++) s += this.state[i].toString(36);
    return s;
  }
  read(section: number, text: string) {
    for (let k = 0; k < text.length; k++) this.set(section * SECTION + k, parseInt(text[k], 36) || 0);
  }
  /** What stands over a cell, as walk.ts has it. */
  spansAt(x: number, z: number): Span[] {
    const k = cell(x, z);
    let s = this.standing.get(k);
    if (!s) this.standing.set(k, s = (this.columns.get(k) ?? []).filter(i => this.state[i] && !this.paint(this.blocks[i].id)).map(i => this.spans[i]));
    return s;
  }
  /** The blocks of its blueprint over a cell, there or not. */
  over(x: number, z: number): readonly number[] { return this.columns.get(cell(x, z)) ?? []; }
  /** The block that fills a point, if one is there: with a ledge out of it, a cell off too. */
  blockAt(x: number, y: number, z: number): number | undefined {
    const k = cellOf(x), j = cellOf(z);
    const at = (k: number, j: number) => this.columns.get(cell(k, j))?.find(i => this.state[i] && !this.paint(this.blocks[i].id) && fills(this.spans[i], k, j, x, y, z));
    const here = at(k, j);
    if (here !== undefined || !this.ledges) return here;
    for (let i = cellOf(x - LIP); i <= cellOf(x + LIP); i++) for (let l = cellOf(z - LIP); l <= cellOf(z + LIP); l++) {
      const there = i === k && l === j ? undefined : at(i, l);
      if (there !== undefined) return there;
    }
    return undefined;
  }
  /** Whether a body standing with its feet at y would be inside block i, or in what sticks out of it. */
  meets(i: number, x: number, z: number, y: number, radius: number, height: number): boolean {
    const s = this.spans[i], b = this.blocks[i], out = s.lip;
    if (this.paint(b.id)) return false;
    if (Math.abs(x - b.x) < 0.5 + radius && Math.abs(z - b.z) < 0.5 + radius && s.lo < y + height && s.hi > y + 1e-6) return true;
    if (!out || out.lo >= y + height || out.hi <= y + 1e-6) return false;
    const {faces} = out;
    return x - b.x < 0.5 + radius + (faces & 1 ? LIP : 0) - 1e-6 && b.x - x < 0.5 + radius + (faces & 2 ? LIP : 0) - 1e-6 &&
      z - b.z < 0.5 + radius + (faces & 4 ? LIP : 0) - 1e-6 && b.z - z < 0.5 + radius + (faces & 8 ? LIP : 0) - 1e-6;
  }
  /** Whether hands at an eye height over (x, z) reach block i. */
  within(i: number, x: number, z: number, eye: number, reach = workReach): boolean {
    const b = this.blocks[i];
    return (b.x - x) ** 2 + (b.z - z) ** 2 + ((this.spans[i].lo + this.spans[i].hi) / 2 - eye) ** 2 <= reach * reach;
  }
  /** Initial construction finishes every missing block in a layer before
   * placing the next, including actual foundations and fused floor caps.
   * Do not infer foundations from material or plot.base: a cellar's stone
   * walls belong to its ordinary construction layers. */
  needsLayer(): (i:number) => boolean {
    // Surface records cost resources but have no physical layer. They neither
    // delay the next physical layer nor wait for any physical layer themselves.
    const physical = (i:number) => !this.paint(this.blocks[i].id);
    const next = this.lowFirst.find(i => !this.state[i] && physical(i));
    const y = next === undefined ? Infinity : this.blocks[next].y;
    return i => !this.state[i] && physical(i) && this.blocks[i].y > y;
  }
  /** Still-standing blocks in descending physical layer, distance breaking ties. */
  targets(reach: (i:number) => boolean, distance: (i:number) => number): number[] {
    return this.highFirst.filter(i => this.state[i] && !this.paint(this.blocks[i].id) && reach(i))
      .sort((i,j) => this.blocks[j].y - this.blocks[i].y || distance(i)-distance(j) || i-j);
  }
  /** The first blocks still to place or mend, in order, up to a count. */
  todo(count: number, skip: (i: number) => boolean = () => false, order?: 'build' | 'repair'): number[] {
    const out: number[] = [];
    const indices = order === 'build' ? this.lowFirst : order === 'repair' ? this.highFirst : this.state.keys();
    for (const i of indices) {
      if (out.length >= count) break;
      if (this.state[i] < this.full[i] && !skip(i)) out.push(i);
    }
    return out;
  }
  tally() {
    let missing = 0, hurt = 0;
    for (let i = 0; i < this.state.length; i++) if (!this.state[i]) missing++; else if (this.state[i] < this.full[i]) hurt++;
    return {missing, hurt};
  }
}

/** Highest strike ray that can actually reach an eligible wall. A nearer
 * stone, terrain, or ally on a ray blocks it; another height can still be
 * tried. The same probe chooses the raid direction and resolves the hit. */
export function highestWall<T>(at:{x:number,z:number}, facing:{x:number,z:number}, heights:number[], reach:number,
    hitAt:(x:number,y:number,z:number)=>T|undefined, solid:(x:number,y:number,z:number)=>boolean, enemy:(hit:T)=>boolean):{hit:T,y:number}|undefined {
  for (const y of [...heights].sort((a,b)=>b-a)) for (let d=0.1;d<=reach;d+=0.1) {
    const x=at.x+facing.x*d,z=at.z+facing.z*d, hit=hitAt(x,y,z);
    if (hit) { if (enemy(hit)) return {hit,y}; break; }
    if (solid(x,y,z)) break;
  }
}

/** The highest reachable actual siege impact among the physical lob probes,
 * not simply the closest block aimed at. Search high layers first; a small
 * set spread over each layer keeps projectile ray work bounded and lower
 * layers are still tried when higher targets are occluded. */
export function highestLob<T>(f:Fabric, candidates:number[], probe:(i:number)=>{shot:T, height:number}|undefined):T|undefined {
  let best:{shot:T,height:number}|undefined;
  for (let a=0;a<candidates.length;) {
    const y=f.blocks[candidates[a]].y;
    let b=a+1; while(b<candidates.length && f.blocks[candidates[b]].y===y)b++;
    if (best && best.height>=y) break;
    const count=Math.min(6,b-a);
    for(let k=0;k<count;k++){
      const hit=probe(candidates[a+Math.floor(k*(b-a)/count)]);
      if(hit && (!best || hit.height>best.height))best=hit;
      if(best && best.height>=y)break;
    }
    a=b;
  }
  return best?.shot;
}

/** Places to work at (mason.ts Anchor) for a building that was laid out without any: by the middle of each of its rooms,
 * where whoever comes in by `from` gets to with everybody else at theirs, and never in anybody's way through. kinds: what
 * a room of that name has, in the order it has them. Where there is no room for one, there are fewer. */
export function refit(work: Fabric, spanOf: (c: Cube) => Span, rooms: Spot[], kinds: (room: string) => string[]): Spot[] {
  const f = new Fabric(work.blocks, work.full, spanOf), out: Spot[] = [];
  f.state.set(work.full);
  if (!rooms.length) return out;
  const inside = (x: number, z: number) => work.over(x, z).length > 0;
  const nodes = flood({solid: () => false, columns: (x, z) => ({base: -Infinity, spans: f.spansAt(x, z)})}, rooms[0], {inside});
  const beside = [[1, 0], [-1, 0], [0, 1], [0, -1]], had = new Set<string>();
  for (const {name, x, z, y} of rooms) {
    const key = (a: number, b: number) => a + ',' + b, at = [x, z, y].join();
    // As far as two cells off, so that whatever a place next to the middle could cut off is looked at too.
    const free = new Set(nodes.filter(n => Math.abs(n.x - x) <= 2 && Math.abs(n.z - z) <= 2 && Math.abs(n.y - y) < 0.1).map(n => key(n.x, n.z)));
    if (had.has(at) || !free.has(key(x, z))) continue;
    had.add(at);
    const round = (a: number, b: number) => beside.map(([i, j]) => key(a + i, b + j)).filter(k => free.has(k)), taken: string[] = [];
    const reach = () => {
      const seen = new Set([key(x, z)]);
      for (const k of seen) { const [a, b] = k.split(',').map(Number); for (const o of round(a, b)) seen.add(o); }
      return seen;
    };
    let could = reach().size;
    for (const kind of kinds(name)) {
      const cells = beside.concat([[1, 1], [1, -1], [-1, 1], [-1, -1]]).map(([i, j]) => ({x: x + i, z: z + j})).filter(c => free.has(key(c.x, c.z)))
        .sort((a, b) => round(a.x, a.z).length - round(b.x, b.z).length || a.z - b.z || a.x - b.x);
      const cell = cells.find(c => {
        free.delete(key(c.x, c.z));
        const seen = reach();
        if (seen.size === could - 1 && [...taken, key(c.x, c.z)].every(k => { const [a, b] = k.split(',').map(Number); return round(a, b).some(o => seen.has(o)); })) return true;
        free.add(key(c.x, c.z));
        return false;
      });
      if (!cell) break;
      could--;
      taken.push(key(cell.x, cell.z));
      out.push({name: kind, ...cell, y});
    }
  }
  return out;
}

const RINGS = [3, 8, 14], AROUND = 16; // cells out from its walls that a lookout ought to see, and in how many directions
/** Where to stand on one level of a building to see the most of the ground
 * round it, over its own parapets, were all of it there: the best place first,
 * and each after it for what those before it miss. Once they miss nothing more,
 * the places left that see anything follow, each as far as can be from the ones
 * before. No more than there are, so there may be fewer than asked for.
 * from: a place on that level. out: only that side of it, and the ground there, counts. */
export function outlooks(work: Fabric, spanOf: (c: Cube) => Span, from: Node, ground: number, eye: number, most = 8, out?: {x: number, z: number}): Node[] {
  const f = new Fabric(work.blocks, work.full, spanOf);
  f.state.set(work.full);
  const xs = f.blocks.map(b => b.x), zs = f.blocks.map(b => b.z), top = f.blocks.reduce((y, b) => Math.max(y, b.y + 1), 0);
  const x0 = xs.reduce((a, b) => Math.min(a, b)), x1 = xs.reduce((a, b) => Math.max(a, b)), z0 = zs.reduce((a, b) => Math.min(a, b)), z1 = zs.reduce((a, b) => Math.max(a, b));
  const inside = (x: number, z: number) => x >= x0 && x <= x1 && z >= z0 && z <= z1;
  const marks = RINGS.flatMap(r => Array.from({length: AROUND}, (_, i) => {
    const a = i / AROUND * 2 * Math.PI, u = Math.cos(a), v = Math.sin(a), k = 1 / Math.max(Math.abs(u) / ((x1 - x0 + 1) / 2), Math.abs(v) / ((z1 - z0 + 1) / 2));
    return out && u * out.x + v * out.z < 0.3 ? [] : [{x: (x0 + x1) / 2 + u * (k + r), y: ground + BODY * 0.7, z: (z0 + z1) / 2 + v * (k + r)}];
  }).flat());
  const sees = (n: Node, m: {x: number, y: number, z: number}) => {
    const dx = m.x - n.x, dy = m.y - n.y - eye, dz = m.z - n.z, steps = Math.ceil(Math.hypot(dx, dy, dz) * 4);
    for (let i = 1; i < steps; i++) {
      const x = n.x + dx * i / steps, y = n.y + eye + dy * i / steps, z = n.z + dz * i / steps;
      if (!inside(Math.round(x), Math.round(z))) return true;
      if (y < top && f.blockAt(x, y, z) !== undefined) return false;
    }
    return true;
  };
  // By the edge is where there is anything to see: a place in a gap of the parapet, or the one behind it.
  const edge = (n: Node) => Math.min(...[[n.x - x0, -1, 0], [x1 - n.x, 1, 0], [n.z - z0, 0, -1], [z1 - n.z, 0, 1]]
    .map(([far, x, z]) => out && out.x * x + out.z * z <= 0 ? Infinity : far)) <= 1;
  const places = flood({solid: () => false, columns: (x, z) => ({base: ground, spans: f.spansAt(x, z)})}, from, {inside: (x, z) => inside(x, z)})
    .filter(n => edge(n) && Math.abs(n.y - from.y) <= 1.1).sort((a, b) => a.x - b.x || a.z - b.z || a.y - b.y)
    .map(n => ({n, seen: marks.map(m => sees(n, m))})).filter(p => p.seen.includes(true));
  const chosen: Node[] = [], had = marks.map(() => false);
  const apart = (n: Node) => chosen.reduce((d, o) => Math.min(d, Math.hypot(n.x - o.x, n.z - o.z)), Infinity);
  while (chosen.length < most) {
    let best: typeof places[0] | undefined, gain = 0;
    for (const p of places) { const g = p.seen.reduce((k, s, i) => k + (s && !had[i] ? 1 : 0), 0); if (g > gain) { gain = g; best = p; } }
    if (!best) for (const p of places) { const g = apart(p.n); if (g > gain) { gain = g; best = p; } }
    if (!best) break;
    chosen.push(best.n);
    best.seen.forEach((s, i) => { had[i] ||= s; });
  }
  return chosen;
}
