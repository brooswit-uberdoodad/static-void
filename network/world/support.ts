// What holds a building up. Every solid block needs a way to the ground
// through blocks that touch it, and the way has a cost: a step down, or down
// and across, is free; a step to the side, straight or to a corner, costs 1;
// a step up, or up and across, costs 2. A block stands while its cheapest way
// costs no more than its own strength, which comes from what it is made of
// (towns.ts BlockDef strength) and has nothing to do with the blows it takes.
// With no way to the ground at all it falls whatever its strength, so a loop
// of blocks never holds itself up.
//
// When blocks go, only those whose every cheapest way led through them can
// cost more than before, and those whose ways led through these, and so on.
// fall() follows exactly these, works out what they cost now, and says which
// are too weak for it. Costs only rise as blocks go, so what is left standing
// in the end is the same in whatever order they are taken.
//
// Pure: it reads columns of pieces and the height of the ground from whoever
// asks (townsfolk.ts), whether or not a chunk of theirs is loaded.

/** The strongest a material can be. It bounds how far a search ever goes. */
export const maxStrength = 16;
/** What a block costs with no way to the ground, or none cheap enough for any material. */
export const NONE = maxStrength + 1;
const DOWN = 0, ACROSS = 1, UP = 2, EPS = 1e-6;

/** One block as this file sees it: its cell, how high it reaches, and what it can take. */
export interface Piece {
  readonly x: number; readonly z: number;
  readonly lo: number; readonly hi: number;
  readonly strength: number;
  /** Whether it is part of the building. What isn't, like furniture, needs
   * holding up too, but holds up only more of its kind: a shelf on a chest. */
  readonly bears: boolean;
  /** A beam's arms (walk.ts Span.beam). It touches what is beside it only at
   * the end of one, and another beam only where that has an arm to meet it;
   * nothing touches it from corner to corner. Over and under it, it is as any
   * block. What else there is has none, and touches all round. */
  readonly ways?: number;
  there: boolean;
  cost?: number;                         // while it is there: what its cheapest way costs, once worked out
  would?: {cost: number, at: number};    // while it isn't: what it would, as of so many changes
}

// Whether a piece reaches the cell so far from its own.
const arm = ({ways}: Piece, dx: number, dz: number) => ways === undefined || (!dx && !dz) ||
  !(dx && dz) && !!(ways & (dx > 0 ? 1 : dx < 0 ? 2 : dz > 0 ? 4 : 8));
const meet = (a: Piece, b: Piece) => arm(a, b.x - a.x, b.z - a.z) && arm(b, a.x - b.x, a.z - b.z);
/** What a step from one piece to another costs, or undefined if they don't
 * touch. Sharing a side, an edge or a corner is touching. A floor lies between
 * the blocks under it and those on it, level with the tops of the first. */
export function stepCost(from: Piece, to: Piece): number | undefined {
  if (Math.abs(from.x - to.x) > 1 || Math.abs(from.z - to.z) > 1 || from === to) return undefined;
  const shared = Math.min(from.hi, to.hi) - Math.max(from.lo, to.lo);
  if (shared < -EPS || !meet(from, to)) return undefined;
  if (shared > EPS && (from.x !== to.x || from.z !== to.z)) return ACROSS;
  return to.lo < from.lo - EPS ? DOWN : to.lo > from.lo + EPS ? UP : ACROSS;
}
/** Whether one piece may rest on another, or hang from it. */
const leans = (p: Piece, on: Piece) => on.bears || !p.bears;

/** Pieces by cost, the lowest first. */
class Queue {
  private readonly at: Piece[][] = [];
  private low = 0;
  add(p: Piece, cost: number) { (this.at[cost] ??= []).push(p); if (cost < this.low) this.low = cost; }
  next(): {p: Piece, cost: number} | undefined {
    for (; this.low < this.at.length; this.low++) { const p = this.at[this.low]?.pop(); if (p) return {p, cost: this.low}; }
    return undefined;
  }
}

export class Support {
  /** Pieces looked at so far, for whoever has only so much time. */
  looked = 0;
  private changes = 0;
  /** column: every piece over a cell, there or not, always the same objects. ground: how high it is there. */
  constructor(private readonly column: (x: number, z: number) => readonly Piece[], private readonly ground: (x: number, z: number) => number) {}

  private grounded(p: Piece) { return p.lo <= this.ground(p.x, p.z) + EPS; }
  /** The pieces there that touch one. */
  private touching(p: Piece): Piece[] {
    const out: Piece[] = [];
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const q of this.column(p.x + dx, p.z + dz)) {
      this.looked++;
      if (q.there && q !== p && q.lo <= p.hi + EPS && q.hi >= p.lo - EPS && meet(p, q)) out.push(q);
    }
    return out;
  }

  /** What a piece's cheapest way to the ground costs, or would if it were put
   * there now; NONE if there is none. */
  cost(p: Piece): number {
    if (!p.there) {
      if (p.would?.at !== this.changes) p.would = {cost: this.beside(p), at: this.changes};
      return p.would.cost;
    }
    if (p.cost !== undefined) return p.cost;
    if (this.grounded(p)) return p.cost = 0;
    // Outward from it, cheapest first, until nothing left can beat the best way to the ground, or to a piece whose cost is known.
    const from = new Map<Piece, {cost: number, by?: Piece}>([[p, {cost: 0}]]), done = new Set<Piece>(), queue = new Queue();
    queue.add(p, 0);
    let best = Infinity, end: Piece | undefined;
    for (let n = queue.next(); n && n.cost < best; n = queue.next()) {
      if (done.has(n.p)) continue;
      done.add(n.p);
      const known = this.grounded(n.p) ? 0 : n.p.cost;
      if (known !== undefined && known < NONE) {
        if (n.cost + known < best) { best = n.cost + known; end = n.p; }
        continue;
      }
      for (const q of this.touching(n.p)) {
        if (!leans(n.p, q) || done.has(q)) continue;
        const cost = n.cost + stepCost(n.p, q)!, had = from.get(q);
        if (had && had.cost <= cost) continue;
        from.set(q, {cost, by: n.p});
        queue.add(q, cost);
      }
    }
    // The rest of the cheapest way is the cheapest for each piece on it.
    if (end && best < NONE) for (let q: Piece | undefined = end; q; q = from.get(q)!.by) q.cost = best - from.get(q)!.cost;
    // Too far, or no way at all: then so it is for all of them that are that much nearer to it than the ground is.
    else for (const q of done) if (best - from.get(q)!.cost >= NONE) q.cost = NONE;
    return p.cost = Math.min(best, NONE);
  }
  /** The same by what it touches alone. */
  private beside(p: Piece, but?: Set<Piece>): number {
    if (this.grounded(p)) return 0;
    let cost = NONE;
    for (const q of this.touching(p)) if (leans(p, q) && !but?.has(q)) cost = Math.min(cost, stepCost(p, q)! + this.cost(q));
    return cost;
  }
  /** Whether a piece holds, or would if it were put there now. */
  stands(p: Piece): boolean { return this.cost(p) <= p.strength; }

  /** A piece is put there. */
  place(p: Piece) {
    if (p.there) return;
    const first = this.beside(p), fresh = new Set<Piece>(), queue = new Queue();
    this.changes++;
    p.there = true; p.cost = first;
    queue.add(p, first);
    // Whoever has a cheaper way now, by it.
    for (let n = queue.next(); n; n = queue.next()) {
      if (n.p.cost !== n.cost || n.cost === NONE) continue;
      for (const q of this.touching(n.p)) {
        if (!leans(q, n.p) || this.grounded(q)) continue;
        const cost = n.cost + stepCost(q, n.p)!;
        if (cost >= NONE) continue;
        if (q.cost === undefined) { this.cost(q); fresh.add(q); }
        // One worked out only just now may have it by this way already, and not have told anybody.
        if (cost < q.cost! || (cost === q.cost && fresh.delete(q))) { fresh.delete(q); q.cost = cost; queue.add(q, cost); }
      }
    }
  }

  /** Pieces are gone, all at once: every piece there that doesn't hold and
   * leant on one of them or touches one, the ones that never held too. None of
   * those is taken away yet. */
  fall(list: Iterable<Piece>): Piece[] {
    const gone = new Set([...list].filter(p => p.there));
    if (!gone.size) return [];
    // Whose every cheapest way led through them. Only steps down are free, so no two pieces lean on each other.
    const lost = new Set(gone), queue = [...gone], near = new Set<Piece>();
    for (const p of gone) this.cost(p);
    for (let i = 0; i < queue.length; i++) {
      const p = queue[i];
      for (const q of this.touching(p)) {
        if (gone.has(p) && !gone.has(q)) near.add(q);
        if (lost.has(q) || p.cost === NONE || !leans(q, p) || this.grounded(q)) continue;
        if (this.cost(q) === p.cost! + stepCost(q, p)! && this.beside(q, lost) > q.cost!) { lost.add(q); queue.push(q); }
      }
    }
    this.changes++;
    for (const p of gone) { p.there = false; p.cost = undefined; lost.delete(p); near.delete(p); }
    // What they cost now, inward from those round them whose cost is what it was.
    const open = new Map<Piece, number>(), inward = new Queue();
    for (const q of lost) { const cost = this.beside(q, lost); open.set(q, cost); if (cost < NONE) inward.add(q, cost); }
    for (let n = inward.next(); n; n = inward.next()) {
      if (open.get(n.p) !== n.cost) continue;
      open.delete(n.p); n.p.cost = n.cost;
      for (const q of this.touching(n.p)) {
        const had = open.get(q), cost = n.cost + stepCost(q, n.p)!;
        if (had !== undefined && leans(q, n.p) && cost < had) { open.set(q, cost); inward.add(q, cost); }
      }
    }
    for (const q of open.keys()) q.cost = NONE;
    return [...new Set([...near, ...lost])].filter(q => !this.stands(q));
  }
}
