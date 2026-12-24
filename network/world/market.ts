// What a town gives and asks for what it is made of: a price in gold for any
// number of units, worked out from how much it has and how much it needs. What
// a resource is worth is data (the world pack's), and one with no worth is not
// traded there, which is not the same as there being none of it.
//
// Units are priced one by one along a curve: worth twice as much to a town
// that has none, once at what it needs, half from twice that on. A sale of
// many is the sum over the units it moves the stock by, so it comes to the
// same however it is split. The town pays three quarters of that and asks five
// quarters, rounded its own way both times. To sell and buy back, or buy and
// sell back, goes along the same stretch of the curve twice, so nobody comes
// out ahead, whatever the stock was and however it was split.
//
// Pure: no tables. index.ts and townsfolk.ts keep the rows.

/** What a town has of something, for prices: all of it, what is put by for war too. need: what it calls for, whether or not it has it. */
export type Supply = {have: number, need: number};
/** worth: gold for one unit when the town has just what it needs. */
export type Quoted = Supply & {worth: number};

/** The town's cut, in quarters of what a unit is worth. */
export const PAYS = 3n, ASKS = 5n;
const QUARTERS = 4n;
export const MAX_WORTH = 10_000, MAX_UNITS = 1_000_000_000;

const whole = (n: number, max = MAX_UNITS) => Number.isInteger(n) && n >= 0 && n <= max;
/** The sum of the first n whole numbers from 0. */
const upTo = (n: bigint) => n * (n - 1n) / 2n;

/** What the units that take a stock from nothing to `to` are worth together, as shares of 2 * need of one unit's worth. */
function under(to: bigint, need: bigint): bigint {
  // Unit number s, from 0: 4 need - 2 s up to what is needed, then 3 need - s up to twice that, then need.
  const a = to < need ? to : need, b = (to < 2n * need ? to : 2n * need) - a, c = to - a - b;
  return 4n * need * a - 2n * upTo(a) + (b > 0n ? 3n * need * b - (upTo(a + b) - upTo(a)) : 0n) + need * c;
}
/** The units from one stock to a higher one, with a cut: a fraction of gold. */
function stretch({worth, need}: Quoted, from: number, to: number, cut: bigint): [bigint, bigint] {
  if (!need) return [BigInt(worth) * BigInt(to - from) * cut, 2n * QUARTERS];
  const n = BigInt(need);
  return [BigInt(worth) * (under(BigInt(to), n) - under(BigInt(from), n)) * cut, 2n * n * QUARTERS];
}
const sound = (q: Quoted, n: number) => whole(q.worth, MAX_WORTH) && q.worth > 0 && whole(q.have) && whole(q.need) && whole(n) && n > 0;

/** What a town pays for so many units; 0 when they are too few to be worth any gold. undefined: no sale. */
export function pays(q: Quoted, n: number): number | undefined {
  if (!sound(q, n) || !whole(q.have + n)) return undefined;
  const [gold, of] = stretch(q, q.have, q.have + n, PAYS);
  return Number(gold / of);
}
/** What it asks for so many of what it has, at least 1. undefined: it hasn't so many. */
export function asks(q: Quoted, n: number): number | undefined {
  if (!sound(q, n) || n > q.have) return undefined;
  const [gold, of] = stretch(q, q.have - n, q.have, ASKS);
  return Number((gold + of - 1n) / of);
}

/** The most units, up to `most`, whose price is no more than that much gold. Prices only go up with how many there are. */
export function within(gold: number, most: number, price: (n: number) => number | undefined): number {
  let lo = 0, hi = Math.max(0, most);
  while (lo < hi) {
    const n = Math.ceil((lo + hi) / 2), p = price(n);
    if (p !== undefined && p <= gold) lo = n; else hi = n - 1;
  }
  return lo;
}

/** The numbers of units to offer: these, those there are enough for, and all there can be. */
export const LOTS = [1, 10, 100];
export const lotsUpTo = (most: number): number[] => [...LOTS.filter(n => n < most), ...most > 0 ? [most] : []];

/** Why these are no worths, if they aren't: whole gold for resources there are, and none for gold itself. */
export function noWorths(p: unknown, isResource: (name: string) => boolean): string | undefined {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'must be worths';
  for (const [name, n] of Object.entries(p)) {
    if (!isResource(name)) return 'has no ' + name;
    if (name === 'gold') return 'gold is what the others are paid in';
    if (!Number.isInteger(n) || (n as number) < 1 || (n as number) > MAX_WORTH) return name + ' must be 1..' + MAX_WORTH;
  }
  return undefined;
}
