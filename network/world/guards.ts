// What those who hold a town do all day (jobs.ts: whoever fights and doesn't
// raid). Militia stand ready at home, guards go the rounds, and both go where
// they are called:
//
//   a foe     seen by anybody of the town in or near it. Everybody hears of it,
//             and as many go as one foe takes
//   the hurt  who can't fight for themselves. A guard goes with them and stays by
//             them until they are well. Mending them is the healers' business
//   a wall    or anything else that has just been struck. A guard goes and stands
//             by it while it is knocked about and mended, off the plot. Mending it
//             is the workers'
//
// Worked out afresh each turn from what is there to be seen, so nothing is kept
// and nobody has to be told that a call is over.
//
// Pure: no tables. townsfolk.ts asks here.
export interface Place {x: number; z: number; y: number}
/** Something to see to: whom or what, where, and whether it is a foe. */
export interface Call extends Place {key: string; foe: boolean}
/** One of those who may go: whether they go the rounds, the call they are on
 * already, and those they found no way to. */
export interface Holder {key: string; x: number; z: number; rounds: boolean; on: string; shun: readonly string[]}

export const ANSWER = 3;       // how many go for one foe
const KEEP = 6;                // cells nearer somebody else must be to take over a call
/** Who goes where, by their key. Foes first, one for each before anybody makes a
 * second, up to ANSWER; then those on their rounds see to the rest, one each and
 * no more than half of them, so that somebody still goes round. The nearest goes. */
export function answer(holders: readonly Holder[], calls: readonly Call[]): Map<string, Call> {
  const out = new Map<string, Call>();
  const send = (of: readonly Holder[], c: Call) => {
    const off = (h: Holder) => Math.hypot(h.x - c.x, h.z - c.z) - (h.on === c.key ? KEEP : 0);
    const best = of.filter(h => !out.has(h.key) && !h.shun.includes(c.key)).sort((a, b) => off(a) - off(b) || (a.key < b.key ? -1 : 1))[0];
    if (best) out.set(best.key, c);
    return !!best;
  };
  const foes = calls.filter(c => c.foe);
  for (let n = 0; n < ANSWER; n++) for (const c of foes) send(holders, c);
  const round = holders.filter(h => h.rounds);
  let left = Math.ceil(round.length / 2) - round.filter(h => out.has(h.key)).length;
  for (const c of calls) if (!c.foe && left > 0 && send(round, c)) left--;
  return out;
}

/** The places of a round in the order they are gone by: round the middle, and
 * those in the same direction from the outside in. Each once, however many share
 * it (a gate and the muster, two doors on one piece of road): the next after a
 * place is never that place again. */
export function circuit<T extends {x: number, z: number}>(places: readonly T[], middle: {x: number, z: number}): T[] {
  const turn = (p: T) => Math.atan2(p.z - middle.z, p.x - middle.x), off = (p: T) => Math.hypot(p.x - middle.x, p.z - middle.z);
  return [...places].sort((a, b) => turn(a) - turn(b) || off(b) - off(a) || a.x - b.x || a.z - b.z)
    .filter((p, i, all) => !i || p.x !== all[i - 1].x || p.z !== all[i - 1].z);
}
/** The next of them for somebody who stands here: the one after the nearest that
 * nobody else is off to, or that at least, and `skip` further. */
export function onward<T extends {x: number, z: number}>(round: readonly T[], at: {x: number, z: number}, skip = 0, busy: (p: T) => boolean = () => false): T | undefined {
  if (!round.length) return undefined;
  const off = (p: T) => Math.hypot(p.x - at.x, p.z - at.z);
  const near = round.reduce((best, p, i) => off(p) < off(round[best]) ? i : best, 0);
  const next = round.map((_, i) => round[(near + 1 + skip + i) % round.length]);
  return next.find(p => !busy(p)) ?? next[0];
}
