// What a town has made and keeps by: real pieces of gear, each one somebody
// made from what the town had, and each one gone once somebody has it.
//
//   recipes  what a building makes (towns.ts TownBuilding `recipes`): so much of
//            some resources becomes pieces of gear, or another resource, at a place
//            of a kind in it that one of the town's people has to stand at
//   floor    what the town has to have by, so that whoever takes a job can be
//            fitted out: in each building that stands, one whole set for each of
//            its points. A point is a place somebody can learn a job at, so there are
//            as many as can learn one there at once. Whatever else is learnt at the
//            same places is instead of that, and not as well: of each item a point
//            needs the most that any one set has
//   target   half as many again, rounded up. A town makes more while it has fewer
//            Each building has its own floor and its own shelf, and makes up its own
//            half as many again: two smithies with a place each keep one and make two
//            each. What stands on one shelf is not there to be sold in another
//   spare    what is over the floor, and all that a shop may sell. Whoever is on the
//            way to a job already has their set put aside for them. That takes up
//            their point, so what is put aside counts towards the floor
//
// Zero is not the same as never: a town has a row for everything its game deals
// in, with nothing in it if it has run out, and none for what the game has no
// use for (`deals`).
//
// Pure: no tables. holdings.ts keeps the rows.
import {isResource, parts, plus, stock, type Price, type Resource, type Stock} from './ledger';

/** One set of gear: which item goes in which slot, as a unit's `gear` has it. */
export type Loadout = Readonly<Record<string, string>>;
/** So many of each item. */
export type Count = Record<string, number>;

/** What a building makes out of what the town has. Paid for whole as somebody begins at the place for it, and
 * there once they have been at it for as long as it takes: never both, never half. */
export interface Recipe {
  name: string;          // its own in this building, and never changed: what is being made goes by it
  label?: string;
  from: Price;
  items?: Count;         // pieces of gear, by item id
  to?: Price;            // or resources. One of the two
  seconds: number;
  station: string[];     // the kinds of place it is made at, first choice first (mason.ts Anchor)
  /** Of resources: how much of it a town keeps by, beyond what its recipes and jobs take at once (default 0). */
  keep?: number;
}
/** A piece a building makes for its shop and nobody there wears. target: how many of it are to lie there for sale. staple: its shop always
 * has a place for that many, and says so when it is out of it; the others take turns at what room is left. */
export interface Ware extends Recipe { target: number; staple?: boolean }

/** How many of each item one set has. The same item in two slots is two of them. */
export const pieces = (set: Loadout): Count => {
  const out: Count = {};
  for (const item of Object.values(set)) out[item] = (out[item] ?? 0) + 1;
  return out;
};
/** Of each item the most any of these has. */
const mostOf = (of: readonly Count[]): Count => {
  const out: Count = {};
  for (const c of of) for (const [item, n] of Object.entries(c)) out[item] = Math.max(out[item] ?? 0, n);
  return out;
};
/** The places of one kind in a building that stands: how many, and the set of each job somebody may learn there. */
export interface Offer {points: number; sets: readonly Loadout[]}
/** The floor of a building: what fits out everybody who could be at one of these points at once, whichever set they need. */
export function floorOf(offers: readonly Offer[]): Count {
  const out: Count = {};
  for (const {points, sets} of offers) for (const [item, n] of Object.entries(mostOf(sets.map(pieces)))) out[item] = (out[item] ?? 0) + n * points;
  return out;
}
/** How many a building has made for it: half as many again as it has to have. */
export const targetOf = (floor: number): number => Math.ceil(floor * 1.5);

/** One item in one building. held: pieces on its shelf. aside: those put by for somebody on the way to a job there. */
export interface Shelf {held: number; aside: number; floor: number}
/** How many may be sold without anybody going short. */
export const spareOf = ({held, aside, floor}: Shelf): number => Math.max(0, held - Math.max(0, floor - aside));
/** Whether so many may be sold together: all of them or none. */
export const maySell = (s: Shelf, n = 1): boolean => Number.isInteger(n) && n > 0 && n <= spareOf(s);
/** How many more a building wants made for its shelf, with so many being made. */
export const shortOf = ({held, floor}: Pick<Shelf, 'held' | 'floor'>, making: number): number => Math.max(0, targetOf(floor) - held - making);

/** What somebody can be fitted out with from what there is: the first of these sets there is every piece of. Where a job may
 * be taken with less (`least`: the slots nobody goes without), as much of the first as there is, once there is that. What they
 * have on already (`worn`) needs no second piece: a set is whole with it, and it isn't among what this gives. */
export function setFrom(sets: readonly Loadout[], held: (item: string) => number, least?: readonly string[], worn: Loadout = {}): Loadout | undefined {
  const has = Object.keys(worn).length > 0, rest = has ? sets.map(s => Object.fromEntries(Object.entries(s).filter(([slot, item]) => worn[slot] !== item))) : sets;
  const whole = rest.find(s => Object.entries(pieces(s)).every(([item, n]) => held(item) >= n));
  if (whole || !least || !rest.length) return whole;
  const left = new Map<string, number>(), some: Record<string, string> = {}, slots = Object.keys(rest[0]), must = least.filter(s => slots.includes(s));
  for (const slot of [...must, ...slots.filter(s => !must.includes(s))]) {
    const item = rest[0][slot], n = left.get(item) ?? held(item);
    if (n > 0) { some[slot] = item; left.set(item, n - 1); } else if (must.includes(slot)) return undefined;
  }
  return some;
}

/** How much of each resource a town likes to have for what it makes and whom it takes on: enough of each at once for
 * everything on this list, and what its recipes say it keeps. */
export function wantedFor(costs: readonly Price[], recipes: readonly Recipe[]): Stock {
  return recipes.reduce<Stock>((all, r) => plus(all, Object.fromEntries(parts(r.to ?? {}).map(([what]) => [what, r.keep ?? 0]))),
    costs.reduce<Stock>((all, c) => plus(all, c), stock()));
}

/** Why a recipe is no good, as data, if it isn't. deals: whether towns can come by a resource. */
export function noRecipe(r: Recipe, deals: (what: Resource) => boolean): string | undefined {
  if (!r || typeof r.name !== 'string' || !/^[a-z][a-z0-9-]{0,31}$/.test(r.name)) return 'needs a name of small letters';
  const items = Object.entries(r.items ?? {}), to = parts(r.to ?? {}), from = parts(r.from ?? {});
  if (!from.length) return 'is made of nothing';
  const no = Object.keys({...r.from, ...r.to}).find(what => !isResource(what));
  if (no) return 'deals in ' + no + ', which is no resource';
  if (!items.length === !to.length) return 'makes either items or resources';
  if (items.some(([, n]) => !Number.isInteger(n) || n < 1 || n > 20)) return 'makes 1..20 of an item';
  if (from.some(([what]) => r.to?.[what])) return 'makes a thing from itself';
  const never = from.find(([what]) => !deals(what));
  if (never) return 'takes ' + never[0] + ', which no town can come by';
  if (!(r.seconds >= 1 && r.seconds <= 3600)) return 'takes 1..3600 seconds';
  if (!Array.isArray(r.station) || !r.station.length || r.station.length > 8) return 'needs 1..8 kinds of place to be made at';
  if (r.keep !== undefined && (!to.length || !Number.isInteger(r.keep) || r.keep < 0 || r.keep > 100000)) return 'keeps 0..100000 of a resource it makes';
}
