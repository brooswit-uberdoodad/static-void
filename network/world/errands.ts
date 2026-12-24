// What a town's custodians pick up, and who of them goes for what.
//
// Whatever lies about in and round a town is theirs to fetch. One goes for the
// nearest that nobody else is off to, takes it up like anybody would, and brings it
// home, where the town's fences have it to sell. Somebody may be there first; and
// then they go for another. What they found no way to they leave for a while. With
// nothing to fetch they walk about.
//
// Pure: no tables. townsfolk.ts asks here, and does it.
export interface Lying {id: bigint; x: number; z: number}
/** One of them, and what they are after already. */
export interface Fetcher {key: string; x: number; z: number; on?: bigint; shun: readonly bigint[]}

const KEEP = 8;                // cells nearer something else must be to leave what they are after for it
/** How much one carries, and how much a town's fences have before nobody fetches any more: there is room
 * left for what players bring (trade.ts Stall full). */
export const LOAD = 3, FETCHED = 40, STOCKED = 80;
/** Who goes for what, by their key: one each, nobody for the same. `room` is how much more
 * can be sold; what somebody is after already counts first. */
export function fetches(custodians: readonly Fetcher[], lying: readonly Lying[], room = Infinity): Map<string, Lying> {
  const pairs = custodians.flatMap(c => lying.filter(l => !c.shun.includes(l.id))
    .map(l => ({c, l, off: Math.hypot(c.x - l.x, c.z - l.z) - (c.on === l.id ? KEEP : 0)})));
  pairs.sort((a, b) => a.off - b.off || (a.l.id < b.l.id ? -1 : a.l.id > b.l.id ? 1 : 0) || (a.c.key < b.c.key ? -1 : 1));
  const out = new Map<string, Lying>(), taken = new Set<bigint>();
  for (const {c, l} of pairs) if (out.size < room && !out.has(c.key) && !taken.has(l.id)) { out.set(c.key, l); taken.add(l.id); }
  return out;
}

/** Whether to take home what they have: with all they carry, or nothing more to fetch. */
export const homeward = (load: number, target: Lying | undefined): boolean => load >= LOAD || load > 0 && !target;
/** Who holds what a town's fences have to sell. No character's key looks like this, so nobody takes it, wears it or drops it. */
export const stallOf = (town: string): string => 'fence:' + town;
