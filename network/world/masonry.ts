// Standing blocks: what of a town's plan (towns.ts) is really there. A work's
// blocks are known from the start, in the order they are placed; each is
// missing, whole or damaged, and only the ones there hold anybody up or stand
// in anybody's way. index.ts keeps that as text, a character per block, so a
// placed block changes one short row; this file reads and writes that text,
// and turns it into what walking, shooting and pathfinding ask about a cell.
import {topOf, type Span} from './walk';
import {type Cube} from './tower';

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
  constructor(readonly blocks: Cube[], readonly full: Uint8Array, spanOf: (c: Cube) => Span) {
    this.state = new Uint8Array(blocks.length);
    this.spans = blocks.map(spanOf);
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
    if (!s) this.standing.set(k, s = (this.columns.get(k) ?? []).filter(i => this.state[i]).map(i => this.spans[i]));
    return s;
  }
  /** The block that fills a point, if one is there. */
  blockAt(x: number, y: number, z: number): number | undefined {
    const k = Math.floor(x + 0.5), j = Math.floor(z + 0.5);
    return this.columns.get(cell(k, j))?.find(i => this.state[i] && this.spans[i].lo <= y && y < topOf(this.spans[i], x, z));
  }
  /** Whether a body standing with its feet at y would be inside block i. */
  meets(i: number, x: number, z: number, y: number, radius: number, height: number): boolean {
    const s = this.spans[i], b = this.blocks[i];
    return Math.abs(x - b.x) < 0.5 + radius && Math.abs(z - b.z) < 0.5 + radius && s.lo < y + height && s.hi > y + 1e-6;
  }
  /** Whether hands at an eye height over (x, z) reach block i. */
  within(i: number, x: number, z: number, eye: number, reach = workReach): boolean {
    const b = this.blocks[i];
    return (b.x - x) ** 2 + (b.z - z) ** 2 + ((this.spans[i].lo + this.spans[i].hi) / 2 - eye) ** 2 <= reach * reach;
  }
  /** The first blocks still to place or mend, in order, up to a count. */
  todo(count: number, skip: (i: number) => boolean = () => false): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.state.length && out.length < count; i++) if (this.state[i] < this.full[i] && !skip(i)) out.push(i);
    return out;
  }
  tally() {
    let missing = 0, hurt = 0;
    for (let i = 0; i < this.state.length; i++) if (!this.state[i]) missing++; else if (this.state[i] < this.full[i]) hurt++;
    return {missing, hurt};
  }
}
