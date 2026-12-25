// What a town owns, and what things cost: nine resources, each counted in
// whole units that somebody dug, cut, picked or made. Fiber is picked, and
// cloth woven from it, as metal is smelted from ore. Prices are data (the
// world pack's), and this is the one place that adds, takes away and compares
// them, so that a thing is paid for whole or not at all.
//
// Pure: no tables. townsfolk.ts keeps the rows.
export const RESOURCES = ['gold', 'wood', 'stone', 'ore', 'metal', 'gems', 'food', 'fiber', 'cloth'] as const;
export type Resource = typeof RESOURCES[number];
/** So much of each; what is left out is none. */
export type Price = Partial<Record<Resource, number>>;
/** The same with every one of them said. */
export type Stock = Record<Resource, number>;

export const isResource = (n: unknown): n is Resource => (RESOURCES as readonly unknown[]).includes(n);
/** What a price is made of, in the order of RESOURCES. */
export const parts = (p: Price): [Resource, number][] => RESOURCES.flatMap(r => p[r] ? [[r, p[r]!] as [Resource, number]] : []);
const each = (of: (r: Resource) => number) => Object.fromEntries(RESOURCES.map(r => [r, of(r)])) as Stock;
/** A price or a stock with every resource said. */
export const stock = (p: Price = {}): Stock => each(r => p[r] ?? 0);
export const plus = (a: Price, b: Price, times = 1): Stock => each(r => (a[r] ?? 0) + (b[r] ?? 0) * times);
/** What is left once that is taken away, and none of what there is too little of. */
export const less = (a: Price, b: Price): Stock => each(r => Math.max(0, (a[r] ?? 0) - (b[r] ?? 0)));
/** Whether there is all of a price, with this much left over besides: of every
 * resource that is to be left, those the price has none of too. */
export const covers = (have: Price, price: Price, over: Price = {}): boolean =>
  RESOURCES.every(r => (have[r] ?? 0) >= (price[r] ?? 0) + (over[r] ?? 0));
/** Of each resource the least and the most any of these has. */
export const least = (a: Price, b: Price): Stock => each(r => Math.min(a[r] ?? 0, b[r] ?? 0));
export const most = (...all: Price[]): Stock => each(r => Math.max(0, ...all.map(p => p[r] ?? 0)));
/** How much there is of it all together. */
export const total = (p: Price): number => RESOURCES.reduce((n, r) => n + (p[r] ?? 0), 0);
/** Pay for something: what is left, or nothing at all when there isn't enough. */
export const pay = (have: Price, price: Price): Stock | undefined => covers(have, price) ? less(have, price) : undefined;

/** What is in all of these places together. */
export const sum = (all: Price[]): Stock => all.reduce<Stock>((a, b) => plus(a, b), stock());
/** Pay for something out of several places, the first of them first: what each has left, in the same order, or nothing at all
 * when all of them together have too little. No place ends with more than it had, and together they end with just that much less. */
export function draw(places: Price[], price: Price): Stock[] | undefined {
  if (!covers(sum(places), price)) return undefined;
  let due = stock(price);
  return places.map(has => { const takes = least(has, due); due = less(due, takes); return less(has, takes); });
}

/** Why this is no price, if it isn't one: whole numbers of 0..max of the resources there are. */
export function noPrice(p: unknown, max = 100000): string | undefined {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'must be a price';
  for (const [name, n] of Object.entries(p)) {
    if (!isResource(name)) return 'has no ' + name + ', only ' + RESOURCES.join(', ');
    if (!Number.isInteger(n) || (n as number) < 0 || (n as number) > max) return name + ' must be 0..' + max;
  }
  return undefined;
}
