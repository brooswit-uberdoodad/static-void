// What a town's shops and fences buy and sell that isn't a raw resource: gear.
//
//   a shop   sells what those of its building wear, at the full price, from what
//            the town's makers finished and nobody is waiting for. It never buys
//   a fence  buys anything with a price, however worn, for a quarter of it, and
//            asks three quarters. What one fence of a town holds, all of them do.
//            What they sold on is that very item: its row keeps its id, and only
//            says it is somebody else's
//
// Raw resources go by what a town has and needs (market.ts), and aren't here.
//
// A line is what somebody could do now, at what price, or why not. Whoever takes
// it up names the price they were shown. `deal` works the same line out again from
// what is there by then, and says what is to change, all of it, or why nothing is.
//
// Pure: no tables. Whoever calls keeps the rows and changes them all in one go.
import {priced, type Defs} from './items';

export const PAYS = 25, ASKS = 75; // percent of an item's price, a fence's
/** What a fence gives for something of this price: rounded down. */
export const offered = (price: number): number => Math.floor(price * PAYS / 100);
/** What a fence asks for it: rounded up, and so always more than was given. */
export const asked = (price: number): number => Math.ceil(price * ASKS / 100);

export type Trade = 'shop' | 'fence';
/** One item there is: its row's id, and what it is. */
export interface Good {id: bigint; def: string}
/** Who is asked, and what there is to deal with, all as it is now. */
export interface Stall {
  trade: Trade;
  sells: readonly string[];               // what a shop is for; a fence's is whatever it holds
  goods: readonly Good[];                 // the finished gear of the town, or what its fences hold
  spare: (def: string) => number;         // how many of a kind a shop may part with
  gold: number;                           // what the town can pay out of
  full?: boolean;                         // a fence who has no room for more
  out?: (def: string) => Out;             // what becomes of a kind a shop has none of
}
/** Who asks. */
export interface Customer {
  goods: readonly Good[];                 // what they carry, a stack of a resource left out
  gold: number;
  room: boolean;                          // for one more item
}
/** Why there is none of something: it is being made, the town has nothing to spare of what it takes, or that is all there is to say. */
export type Out = 'none' | 'being made' | `waits for ${string}`;
/** Why nothing can be done about a line now. */
export type Why = '' | Out | 'short of gold' | 'no room' | 'town short of gold' | 'fence full';
/** `side` is the customer's. A shop's line is a kind of item, one like another; a fence's, and what somebody
 * sells, is one item and no other. `have` is how many there are to be had. */
export interface Line {what: string; side: 'buy' | 'sell'; gold: number; have: number; why: Why}
export interface Deal {id: bigint; def: string; side: 'buy' | 'sell'; gold: number}

/** How a line names one item and no other, and how it is read back. */
export const named = (g: Good): string => g.def + '#' + g.id;
export function naming(what: string): {def: string, id?: bigint} | undefined {
  const m = /^([a-z0-9][a-z0-9_-]{0,47})(?:#(0|[1-9][0-9]{0,19}))?$/.exec(what);
  return m ? {def: m[1], ...m[2] === undefined ? {} : {id: BigInt(m[2])}} : undefined;
}

const byId = (a: Good, b: Good) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
const buying = (gold: number, have: number, c: Customer, out: () => Out = () => 'none'): Why => have < 1 ? out() : c.gold < gold ? 'short of gold' : c.room ? '' : 'no room';
/** What a shop would hand over next of a kind: the oldest. */
const next = (s: Stall, def: string) => s.goods.filter(g => g.def === def).sort(byId)[0];
const left = (s: Stall, def: string) => Math.max(0, Math.min(Math.floor(s.spare(def)), s.goods.filter(g => g.def === def).length));

/** Everything this one could do here. What a shop is out of is there too, and says so. */
export function lines(defs: Defs, s: Stall, c: Customer): Line[] {
  if (s.trade === 'shop') return [...new Set(s.sells)].filter(def => priced(defs[def]?.price)).map(def => {
    const gold = defs[def].price!, have = left(s, def);
    return {what: def, side: 'buy' as const, gold, have, why: buying(gold, have, c, () => s.out?.(def) ?? 'none')};
  });
  const of = (all: readonly Good[]) => all.filter(g => priced(defs[g.def]?.price)).sort(byId);
  return [
    ...of(s.goods).map(g => {
      const gold = asked(defs[g.def].price!);
      return {what: named(g), side: 'buy' as const, gold, have: 1, why: buying(gold, 1, c)};
    }),
    ...of(c.goods).map(g => {
      const gold = offered(defs[g.def].price!);
      return {what: named(g), side: 'sell' as const, gold, have: 1, why: s.full ? 'fence full' as const : s.gold < gold ? 'town short of gold' as const : '' as const};
    })
  ];
}

/** Take a line up at the price it was shown at: which item changes hands, and for how much. Or why not, and then nothing
 * may change. Somebody who was shown a worse price than it is now gets the one there is. */
export function deal(defs: Defs, s: Stall, c: Customer, what: string, side: 'buy' | 'sell', shown: number): Deal | Why | 'no such thing' | 'price changed' {
  const line = lines(defs, s, c).find(l => l.what === what && l.side === side);
  if (!line) return side === 'buy' && s.trade === 'fence' && naming(what)?.id !== undefined ? 'none' : 'no such thing';
  if (!Number.isInteger(shown) || (side === 'buy' ? line.gold > shown : line.gold < shown)) return 'price changed';
  if (line.why) return line.why;
  const {def, id} = naming(what)!;
  return {id: id ?? next(s, def)!.id, def, side, gold: line.gold};
}
