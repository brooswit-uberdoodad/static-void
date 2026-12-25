// What a town makes next, out of what is on its shelves and what is already
// being made (goods.ts has the floors and targets).
//
//   lacks   every item there are too few of, the most needed first: what a place
//           somebody learns at goes without, before what a shelf would only like
//           to have, and of two alike the one the shelf has the smaller part of
//   takes   what of each resource all that would take, so that the town's workers
//           fetch it. What is itself made (cloth) counts back to what it is made
//           of. No more is asked for ahead than the dearest single piece takes, or
//           a couple of loads: a town short of forty coats still builds its walls
//
//   todays  which of the wares of a building it keeps up to their targets that day. A
//           game may have hundreds of them, and a shop has room for a few: another choice
//           for each building and each day, always the same one, so there is nothing to
//           keep of it. A list its shelf has room for whole is all made every day. What a
//           shop is known for (`staple`) takes no turns: it has its place there every day,
//           and only the room it leaves is for the others
//   nextWare  which of those a building makes next
//
// Pure: no tables. townsfolk.ts asks this, and its workers do the making.
import {shortOf, type Count, type Recipe, type Shelf, type Ware} from './goods';
import {most as greatest, parts, plus, stock, type Resource, type Stock} from './ledger';

/** An item a town has too few of. n: how many more it makes. low: whether somebody who came for a job now could go without. now: how many of them for that. */
export interface Lack {item: string; n: number; low: boolean; now: number; full: number}

/** What there is to make. shelves: each item on each building's shelf. making: how many of each are being made. first: which of two items just as short
 * comes first, the smaller number. comes: whether there is anybody who could come for one now. What nobody could is never low, and waits for all that is. */
export function lacksOf(shelves: readonly (Shelf & {item: string})[], making: Count, first: (item: string) => number, comes: (item: string) => boolean = () => true): Lack[] {
  const all = new Map<string, {short: number, below: number, has: number, want: number}>();
  for (const s of shelves) {
    if (!s.floor) continue;
    const short = shortOf(s, 0), o = all.get(s.item) ?? {short: 0, below: 0, has: 0, want: 0};
    all.set(s.item, {short: o.short + short, below: o.below + Math.max(0, s.floor - s.aside - s.held), has: o.has + s.held, want: o.want + s.held + short});
  }
  return [...all].flatMap(([item, o]) => {
    const made = making[item] ?? 0, n = o.short - made;
    return n > 0 ? [{item, n, low: o.below > made && comes(item), now: Math.max(0, o.below - made), full: (o.has + made) / o.want}] : [];
  }).sort((a, b) => Number(b.low) - Number(a.low) || a.full - b.full || first(a.item) - first(b.item) || (a.item < b.item ? -1 : 1));
}

/** The recipe a town goes by for an item: the first there is. */
export const forItem = (recipes: readonly Recipe[], item: string): Recipe | undefined => recipes.find(r => r.items?.[item]);

/** How much of each resource a town wants to have for what it lacks. has: what it has and what is being made of it. ahead: so much of each at
 * most, unless one piece alone takes more. recipes: those of the buildings that stand. */
export function takes(lacks: readonly Lack[], recipes: readonly Recipe[], has: Stock, ahead: number): Stock {
  let all = stock(), one: Stock = stock();
  for (const {item, n} of lacks) {
    const r = forItem(recipes, item);
    if (!r) continue;
    all = plus(all, r.from, Math.ceil(n / r.items![item]));
    one = greatest(one, r.from);
  }
  const some = (of: Stock): Stock => stock(Object.fromEntries(parts(of).map(([what, n]) => [what, Math.min(n, Math.max(ahead, one[what]))])));
  const base = madeOf(recipes).reduce((sum, what) => plus(sum, {[what]: Math.max(0, ...recipes.map(r => r.to?.[what] ? r.keep ?? 0 : 0))}), some(all));
  return withParts(base, recipes, (what, n) => n - has[what]);
}
type Turning = Pick<Recipe, 'from' | 'to'>;
const madeOf = (recipes: readonly Turning[]): Resource[] => [...new Set(recipes.flatMap(r => parts(r.to ?? {}).map(([what]) => what)))];
/** What a town wants, with what goes into what of it that has to be made first. short: how much it is short of something, to have n of it. */
export function withParts(base: Stock, recipes: readonly Turning[], short: (what: Resource, n: number) => number): Stock {
  const made = madeOf(recipes);
  // Once for each of them, so that what is made from what is made counts all the way back.
  let want = base;
  for (let i = 0; i < made.length; i++) want = made.reduce((sum, what) => {
    const r = recipes.find(r => r.to?.[what])!;
    return want[what] ? plus(sum, r.from, Math.ceil(Math.max(0, short(what, want[what])) / r.to![what]!)) : sum;
  }, base);
  return want;
}
/** Whether a town wants more of a resource it makes: less than it wants to have, with what is being made. */
export const stuffShort = (r: Recipe, want: Stock, has: Stock): boolean => parts(r.to ?? {}).some(([what]) => has[what] < want[what]);

/** How many of a ware a building may be asked to have; and how many pieces of all its wares it has at most, unless its data says (`shelf`), and then no more than MOST. */
export const TARGET = 8, SHELF = 24, MOST = 64;
const scatter = (key: string): number => { let h = 0x811c9dc5; for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); return (h ^ h >>> 13) >>> 0; };
/** How much of a shelf is for the staples of a list, whatever else lies there. */
export const roomHeld = (wares: readonly Ware[]): number => wares.reduce((n, r) => n + (r.staple ? r.target : 0), 0);
/** The wares a building keeps up to their targets on a day, in the order it goes by: its staples, and all of the others if its shelf has room for
 * that, and of a longer list as many as it has room for. */
export function todays(wares: readonly Ware[], building: string, day: number, shelf = SHELF): Ware[] {
  const staples = wares.filter(r => r.staple), all = wares.filter(r => !r.staple).map(r => ({r, n: scatter(building + ' ' + day + ' ' + r.name)})).sort((a, b) => a.n - b.n || (a.r.name < b.r.name ? -1 : 1)).map(o => o.r);
  let room = shelf - roomHeld(wares);
  const past = all.findIndex(r => (room -= r.target) < 0);
  return [...staples, ...past < 0 ? all : all.slice(0, past)];
}
/** What it makes next for its shelf: of those it has too few of the one it has the smallest part of. there: what of its wares lies there, an item each.
 * What is left there from another day stays, and counts for the room there is for what takes turns; a staple has room of its own. */
export function nextWare(wares: readonly Ware[], there: readonly string[], building: string, day: number, can: (r: Ware) => boolean, shelf = SHELF): Ware | undefined {
  const full = there.filter(item => !wares.some(r => r.staple && r.items![item])).length >= shelf - roomHeld(wares);
  const part = (r: Ware) => there.filter(item => r.items![item]).length / r.target;
  return todays(wares, building, day, shelf).filter(r => part(r) < 1 && (r.staple || !full) && can(r)).reduce<Ware | undefined>((best, r) => best && part(best) <= part(r) ? best : r, undefined);
}
/** Whether a town can do without what a ware takes. has: what it may spend, and what is put by. need, keep: what it said it has a use for, and what
 * of that isn't for sale; what it never said anything of it can't do without. */
export const idle = (from: Recipe['from'], has: Stock, war: Stock, said: (what: Resource) => {need: number, keep: number} | undefined): boolean => parts(from).every(([what, n]) => {
  const own = said(what);
  return !!own && has[what] - n >= own.keep && has[what] + war[what] - n >= own.need;
});
