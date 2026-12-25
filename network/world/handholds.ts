// Ways by the hands: onto a ledge or a beam from where somebody stands, along it, from
// one to the next, and off again. What nav.ts searches is places to stand; here are places
// to hang as well (Node.hold), each in the middle of a cell, and the moves between them:
//
//   catch  a jump, straight up or over a gap, for something to hold on to
//   lower  ducking off an edge, down onto the hands
//   along  as far as the next cell or round the corner, and from beam to beam or ledge
//   pull   up onto what they hang from
//   drop   letting go, onto whatever is below: the hands take the next thing on the way
//   up     a jump from the ledge, or forward under an open edge
//   side   a jump along the wall
//   out    a jump away from it
//
// They are leaps (leaps.ts), and found like all of them: by trying them out with the very
// ticks the character would walk. Where one ends isn't worked out here but seen, so it is the
// next ledge whenever walk.ts has the hands on that. Hanging gives a character all of its time in
// the air back, so one hang after another costs it none.
import {AWAY, BODY, DUCK, HANG, HANG_REACH, INPUT_SCALE, JUMP, MINUS, PLUS, SHIMMY_SPEED, SPRINT, STEP, STEP_UP, TICK_SECONDS, cellOf, clinging, handholds, hanging, handsOn, letGo, pullUp, slung, type Walker, type Columns} from './walk';
import type {Ground, Node, Steer} from './nav';
import type {Hope, Keys, Leaper} from './leaps';

export type Hand = 'catch' | 'lower' | 'along' | 'pull' | 'drop' | 'up' | 'side' | 'out';
const HANDS = new Set<string>(['catch', 'lower', 'along', 'pull', 'drop', 'up', 'side', 'out']);
export const isHand = (s: string): s is Hand => HANDS.has(s);

const DIRS = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
const opposite = (d: number) => d % 2 ? d + 1 : d - 1;
const PACE = SHIMMY_SPEED * TICK_SECONDS;
export const NEAR = 1 / 256;     // how near the middle of its cell somebody hangs before going on
const EDGE = 1 / 1024;
const LEVEL = 1 / 64;            // and how near its height
const GAPS = 4;                  // cells over a gap to something to catch
const LOWER = 4;                 // cubes further down that may be, for the feet
const ledge = (hold: number) => hold < 16;
/** The way somebody with this hold faces, or their beam runs. */
const wayOf = (hold: number) => handsOn(hold) - HANG;
/** What they hold, by nothing but that: no word of a duck still held. */
const holdOf = (grip: number) => slung(grip) ? 64 + handsOn(grip) : handsOn(grip);

// A natural-world hold node stores world height, not relative height at
// an arbitrary point of sloping terrain. Actual walker rows remain relative.
const holdY = (columns:Columns | undefined, w:{x:number,z:number,y:number}) => columns?.ground && !columns(cellOf(w.x),cellOf(w.z)) ? w.y + (columns.ground(w.x,w.z) ?? 0) : w.y;

/** Whether somebody is there, still: on their feet or by their hands. */
export function there(w: Walker, to: Node, columns?: Columns): boolean {
  const grip = w.grip ?? 0, off = Math.max(Math.abs(w.x - to.x), Math.abs(w.z - to.z));
  if (!to.hold) return w.vy === 0 && !clinging(grip) && Math.abs(w.y - to.y) <= STEP_UP && off <= STEP / 2;
  if (w.vy !== 0 || w.crouch || grip !== to.hold || Math.abs(holdY(columns,w) - to.y) > LEVEL) return false;
  return ledge(to.hold) ? Math.abs(DIRS[wayOf(to.hold)][0] ? w.z - to.z : w.x - to.x) <= NEAR && off < 0.5 : off <= NEAR;
}
/** Somebody that hangs there, still, or undefined where nobody can. */
export function hung(g: Ground, {x, z, y, hold}: Node): Walker | undefined {
  const at = handholds(g.columns, x, z).find(h => h.grip === hold && Math.abs(holdY(g.columns,h) - y) <= LEVEL);
  return at && {x: at.x, z: at.z, y: at.y, vy: 0, crouch: false, grip: at.grip};
}

/** This tick's input for a move by the hands, going by nothing but where the walker is. to: undefined until it is
 * known where it ends (explore). undefined: it isn't on the way. */
export function byHand(w: Walker, from: Node, to: Node | undefined, {hand, way = 0, held}: Keys, columns?:Columns): Omit<Steer, 'at'> | undefined {
  const grip = w.grip ?? 0, [dx, dz] = DIRS[way], push = (act: number) => ({mx: dx * INPUT_SCALE, mz: dz * INPUT_SCALE, act}), still = (act = 0) => ({mx: 0, mz: 0, act});
  const middle = (at: Node, act = 0) => {
    const x = at.x - w.x, z = at.z - w.z, scale = INPUT_SCALE / Math.max(Math.sqrt(x * x + z * z), STEP);
    return {mx: Math.round(x * scale), mz: Math.round(z * scale), act};
  };
  // Into the wall a ledge is on, and along it to the middle of the cell to hang in.
  const against = (at: Node, act: number) => {
    const [ix, iz] = DIRS[wayOf(at.hold!)], x = ix || at.x - w.x, z = iz || at.z - w.z, scale = INPUT_SCALE / Math.max(Math.sqrt(x * x + z * z), 1);
    return {mx: Math.round(x * scale), mz: Math.round(z * scale), act};
  };
  if (hand === 'pull') { const up = pullUp(w); if (up) return up; }
  if (hanging(grip)) {
    const hold = holdOf(grip), level = (at: Node) => at.hold === hold && Math.abs(holdY(columns,w) - at.y) <= LEVEL;
    // Let down as far as it goes first.
    if (w.vy !== 0 || w.crouch || grip !== hold) return still();
    // There: to the middle of it.
    const settle = (at: Node) => {
      const x = ledge(hold) && DIRS[wayOf(hold)][0] ? 0 : at.x - w.x, z = ledge(hold) && DIRS[wayOf(hold)][1] ? 0 : at.z - w.z;
      const by = (v: number) => Math.round(Math.max(-1, Math.min(1, v / PACE)) * INPUT_SCALE);
      return ledge(hold) || DIRS[wayOf(hold)][0] ? {mx: by(x), mz: ledge(hold) ? by(z) : 0, act: 0} : {mx: 0, mz: by(z), act: 0};
    };
    if (hand === 'along') {
      if (to && level(to) && Math.max(Math.abs(w.x - to.x), Math.abs(w.z - to.z)) < 1.3) return settle(to);
      // Just round the corner of what they hold: on along the next side of it.
      const [cx, cz] = ledge(hold) && from.hold && ledge(from.hold) && wayOf(hold) === opposite(way) ? DIRS[wayOf(from.hold)] : DIRS[way];
      return {mx: cx * INPUT_SCALE, mz: cz * INPUT_SCALE, act: 0};
    }
    if (from.hold && level(from) && Math.max(Math.abs(w.x - from.x), Math.abs(w.z - from.z)) < 0.4)
      return hand === 'drop' ? still(letGo(w)) : hand === 'up' ? still(JUMP) : hand === 'out' ? still(JUMP | AWAY) : hand === 'side' ? still(JUMP | (way % 2 ? PLUS : MINUS)) : undefined;
    return to && level(to) ? settle(to) : undefined;
  }
  if (clinging(grip)) return undefined;
  if (w.vy !== 0) {
    if (hand === 'catch') return !to?.hold ? push(held) : ledge(to.hold) ? against(to, held) : middle(to, held);
    return hand === 'side' || hand === 'out' || hand === 'up' ? held ? push(0) : still() : hand === 'drop' ? still() : undefined;
  }
  if (to && !to.hold && Math.abs(w.y - to.y) <= 0.6 && Math.max(Math.abs(to.x - w.x), Math.abs(to.z - w.z)) < 0.95) return middle(to);
  // On their feet, before it.
  const gone = (w.x - from.x) * dx + (w.z - from.z) * dz;
  if (from.hold || Math.abs(w.y - from.y) > 0.6 || Math.max(Math.abs(w.x - from.x), Math.abs(w.z - from.z)) > (hand === 'lower' ? 1 : 0.5)) return undefined;
  // Pressed on the move it would slide, the way it came: to a halt first.
  if (hand === 'lower') return w.speed ? still() : push(DUCK);
  if (hand !== 'catch') return undefined;
  if (w.pace && Math.abs(gone) <= NEAR) return still();
  if (to && to.x === from.x && to.z === from.z) return {...ledge(to.hold!) ? push(0) : still(), act: JUMP | held};
  return {...push(0), act: gone >= RUN_UP ? JUMP | held : held & SPRINT};
}
const RUN_UP = 0.5 - 0.3 - 1 / 128; // as leaps.ts has it

/** Where a move by the hands ends: the first place it is still at again. guess: what it is for, if that is known. */
export function explore(g: Ground, by: Leaper, from: Node, start: Walker, keys: Keys, guess: Node | undefined, most: number): {to?: Node, ticks: number} {
  let w = start, to = guess, seen = false, off = false, ticks = 0;
  for (; ticks < most; ticks++) {
    const grip = w.grip ?? 0, hold = hanging(grip) ? holdOf(grip) : undefined, x = cellOf(w.x), z = cellOf(w.z);
    const moved = hold !== from.hold || x !== from.x || z !== from.z || Math.abs((hold ? holdY(g.columns,w) : w.y) - from.y) > LEVEL;
    off ||= w.vy !== 0;
    if (w.vy === 0 && (hold ? grip === hold && !w.crouch : !clinging(grip))) {
      if (hold && off && !moved) return {ticks}; // back where it was
      // Still: this is it, once in its middle. By the hands only where there is something to hold there, as high as it hangs.
      const y = !hold ? from.hold || off ? w.y : undefined : moved ? (hung(g, {x, z, y: holdY(g.columns,w), hold}) ? holdY(g.columns,w) : undefined) : undefined;
      if (y !== undefined && !(to && to.x === x && to.z === z && to.hold === hold && Math.abs(to.y - y) <= LEVEL)) {
        if (seen) return {ticks};
        to = {x, z, y, ...hold && {hold}};
      }
      seen ||= y !== undefined;
      if (seen && there(w, to!, g.columns)) return {to, ticks};
    }
    const go = byHand(w, from, to, keys, g.columns);
    if (!go) return {ticks};
    const next = by.tick(w, go.mx, go.mz, go.act);
    if (next.x === w.x && next.z === w.z && next.y === w.y && next.vy === w.vy && (next.grip ?? 0) === grip && next.pace === w.pace && next.speed === w.speed && next.crouch === w.crouch) return {ticks};
    w = next;
  }
  return {ticks};
}

const EFFORT = {catch: 4, lower: 4, along: 0, pull: 1, drop: 1, up: 2, side: 2, out: 2};
/** What a move by the hands is worth going round for, before how it comes down, in cells walked. */
export const effortOf = (hand: Hand, ticks: number) => ticks * STEP + EFFORT[hand];
/** Whether how far there is to fall counts in it: not for one whose hands never let go. */
export const falls = (hand: Hand) => hand !== 'along' && hand !== 'pull';

type Tops = (x: number, z: number) => {y: number, at: number}[];
/** The moves by the hands there might be from a place. tops: what there is to stand on in a cell, at: as high as from here. */
export function handsFrom(g: Ground, by: Leaper, n: Node, tops: Tops, may: (keys: Keys, far: number, up: number) => boolean): Hope[] {
  const out: Hope[] = [], add = (to: Node, hand: Hand, way: number, helds: number[], least: number, exact = false) =>
    out.push({to, keys: helds.map(held => ({held, side: 0, hand, way})), least: least + EFFORT[hand], ...!exact && {guess: true}});
  if (n.hold) {
    const d = wayOf(n.hold), next = (way: number, far = 1): Node => ({x: n.x + DIRS[way][0] * far, z: n.z + DIRS[way][1] * far, y: n.y, hold: n.hold});
    if (!ledge(n.hold)) { for (let way = 1; way <= 4; way++) add(next(way), 'along', way, [0], 0.2); add({...n}, 'drop', 0, [0], 0.4); return out; }
    const sides = d < 3 ? [3, 4] : [1, 2];
    for (const way of sides) { add(next(way), 'along', way, [0], 0.5); add(next(way, 2), 'side', way, [1, 0], 2); }
    // What is over the ledge, and under it: room to stand, or to go on forward beneath, and more to hold on to in reach of a jump.
    const col = g.columns(n.x + DIRS[d][0], n.z + DIRS[d][1]), feet = n.y - (g.columns.ground || g.columns(n.x, n.z) || !col ? 0 : -col.base), top = feet + HANG_REACH;
    if (!col?.spans.some(s => s.lo < top + BODY - EDGE && s.hi > top + EDGE)) add(next(d), 'pull', d, [0], 2);
    add({...n}, 'drop', 0, [0], 0.4);
    if (!col?.spans.some(s => s.lo < top - 1 - EDGE && s.hi > feet) || handholds(g.columns, n.x, n.z).some(h => holdY(g.columns,h) > n.y + LEVEL && holdY(g.columns,h) <= n.y + 1.5)) add(next(d), 'up', d, [1, 0], 1);
    add(next(opposite(d), 2), 'out', opposite(d), [1, 0], 1);
    return out;
  }
  const here = g.columns(n.x, n.z), base = here?.base ?? 0;
  const holds = (x: number, z: number) => { const col = g.columns(x, z), up = here || !col ? 0 : -col.base; return handholds(g.columns, x, z).map(h => ({to: {x, z, y: holdY(g.columns,h), hold: h.grip}, at: g.columns.ground ? holdY(g.columns,h) - (here ? 0 : g.columns.ground(n.x,n.z) ?? 0) : h.y + up + (here && !col ? base : 0)})); };
  const flat = (x: number, z: number) => tops(x, z).some(t => Math.abs(t.at - n.y) <= STEP_UP);
  for (let way = 1; way <= 4; way++) {
    const [dx, dz] = DIRS[way];
    for (let k = 0; k <= GAPS; k++) {
      const x = n.x + dx * k, z = n.z + dz * k;
      // Where they can walk to they jump from there.
      if (k && (g.solid(x, z) || flat(x, z))) break;
      for (const {to, at} of holds(x, z)) {
        const up = at - n.y, d = ledge(to.hold!) ? wayOf(to.hold!) : 0;
        if (k === 1 && d === opposite(way) && Math.abs(up + 2) <= STEP_UP) { add(to, 'lower', way, [0], 2, true); continue; }
        // One beside the way there, or behind it, from the next cell only: from further off they would be by it.
        if (d ? d === opposite(way) || d !== way && k !== 1 : !k && way > 1) continue;
        if (k ? up < -LOWER : up <= STEP_UP) continue;
        const helds = [0, SPRINT].filter(held => may({held, side: 0}, k, up));
        if (helds.length) add(to, 'catch', way, helds, Math.max(k, up), true);
      }
      if (g.columns(x, z)?.spans.some(s => k > 0 && s.beam === undefined && s.lo < n.y + 0.5 && s.hi > n.y + BODY)) break;
    }
  }
  return out;
}
