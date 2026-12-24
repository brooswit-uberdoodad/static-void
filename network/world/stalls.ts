// What somebody can do at a town's counter or with one of its fences, and what
// comes of it: a list of offers, each with its price now, or why there is nothing
// to be done about it.
//
//   raw resources   by what the town has and needs (market.ts). The hall's shop
//                   sells what the town can spare and buys nothing; a fence buys
//                   them for the town's stores, and never has any to sell
//   gear            at its own price (trade.ts)
//
// There is nothing to say of a resource the towns of a game don't deal in, so it
// has no offer. One they deal in and are out of has one, that says so.
//
// Somebody who takes an offer up names what they were shown. It is worked out
// again from what is there by then: at a worse price nothing happens, at a better
// one they have that. Any number of units will do, not only those on offer.
//
// Pure: no tables. index.ts reads the rows and changes them all in one go.
import {RESOURCES, type Resource} from './ledger';
import {exchange, purse, stackDefs, type Carried, type Change} from './stacks';
import {LOTS, asks, pays, within, type Quoted} from './market';
import {deal, lines, naming, type Customer, type Stall, type Why} from './trade';
import {freePack, type Defs} from './items';

/** Cells to turn to somebody, and to go on dealing with them. */
export const DEAL = {open: 2.5, stay: 3.5};

export type Side = 'buy' | 'sell'; // the customer's
/** What a town has of a resource: all of it and what it needs, for the price, and how much of it is for sale. */
export interface Shelf {have: number; need: number; spare: number}
/** Who is dealt with. shelves: of what the town deals in. raw: they deal in resources as well as gear. gold: what the town can pay with. */
export interface Stand extends Stall {raw: boolean; shelves: Partial<Record<Resource, Shelf>>}
/** Why nothing comes of it. */
export type No = Exclude<Why, ''> | 'too few' | 'no such thing' | 'price changed';
/** what: a resource, an item, or an item and which (trade.ts named). def: the item it is, to show it by. n: so many of it for this much gold. have: how many are for sale, or
 * how many the customer has. want: what the town makes of a unit just now, in hundredths of what one is worth: 200 when it has none, 50
 * when it has twice what it needs. why: '' when it can be done. */
export interface Offer {key: string; side: Side; kind: 'resource' | 'gear'; what: string; def: string; n: number; gold: number; have: number; want: number; why: '' | No}

const PRICED = (defs: Defs, s: Stand) => {
  const kinds = stackDefs(defs), out: {what: Resource, def: string, q: Quoted, spare: number}[] = [];
  if (s.raw) for (const what of RESOURCES) {
    const shelf = s.shelves[what], worth = kinds[what] && defs[kinds[what]!.def].hundred;
    if (shelf && worth) out.push({what, def: kinds[what]!.def, q: {have: shelf.have, need: shelf.need, worth}, spare: Math.max(0, Math.min(shelf.spare, shelf.have))});
  }
  return out;
};
/** In hundredths of what a unit is worth: how dear the next one is to a town (market.ts). */
export const wanted = ({have, need}: Omit<Quoted, 'worth'>): number =>
  !need || have >= 2 * need ? 50 : Math.round(have <= need ? 200 - 100 * have / need : 150 - 50 * have / need);

/** What so many units go for, or why they don't. */
function weigh(defs: Defs, s: Stand, all: readonly Carried[], backpack: number, side: Side, r: ReturnType<typeof PRICED>[number], n: number): {gold: number, why: '' | No, change?: Change} {
  const has = purse(defs, all);
  if (side === 'buy') {
    const gold = asks(r.q, n) ?? 0;
    if (n > r.spare || !gold) return {gold, why: 'none'};
    if (gold > has.gold) return {gold, why: 'short of gold'};
    const change = exchange(defs, all, backpack, {gold}, {[r.what]: n});
    return change ? {gold, why: '', change} : {gold, why: 'no room'};
  }
  const gold = pays(r.q, n) ?? 0;
  if (n > has[r.what]) return {gold, why: 'none'};
  if (!gold) return {gold, why: 'too few'};
  if (gold > s.gold) return {gold, why: 'town short of gold'};
  const change = exchange(defs, all, backpack, {[r.what]: n}, {gold});
  return change ? {gold, why: '', change} : {gold, why: 'no room'};
}

/** What of theirs they could part with here: gear in their backpack. What they wear or hold is not for sale, and a stack is no gear. */
const customer = (defs: Defs, all: readonly Carried[]): Customer =>
  ({goods: all.filter(i => i.slot.startsWith('pack:') && !i.amount && !defs[i.def]?.resource), gold: purse(defs, all).gold, room: true}); // paid() sees to the room
/** What becomes of a backpack when a piece of gear is dealt with: its price out of it, which may be what makes room for the piece, or
 * into it once the piece is gone. Nothing when there is no room. */
function paid(defs: Defs, all: readonly Carried[], backpack: number, side: Side, gold: number, id?: bigint): Change | undefined {
  if (side === 'sell') return exchange(defs, all.filter(i => i.id !== id), backpack, {}, {gold});
  const change = exchange(defs, all, backpack, {gold});
  return change && freePack(all.filter(i => !change.gone.includes(i.id)), backpack) ? change : undefined;
}

const TASTE = 10; // units a price is given for when there are none to deal with
/** Everything there is to say to this one, in an order that stays the same. */
export function offers(defs: Defs, s: Stand, all: readonly Carried[], backpack: number): Offer[] {
  const out: Offer[] = [], side: Side = s.trade === 'shop' ? 'buy' : 'sell', has = purse(defs, all);
  const put = (o: Omit<Offer, 'key'>) => out.push({key: [o.side, o.what, o.n].join(' '), ...o});
  for (const r of PRICED(defs, s)) {
    const have = side === 'buy' ? r.spare : has[r.what], more = {side, kind: 'resource' as const, what: r.what as string, def: r.def, have, want: wanted(r.q)};
    // As many as they could have now, or be paid for, is offered besides the round numbers.
    const most = within(0, have, n => ['', 'too few'].includes(weigh(defs, s, all, backpack, side, r, n).why) ? 0 : 1);
    const lots = [...new Set([...LOTS.filter(n => n <= have), ...most ? [most] : []])].sort((a, b) => a - b).map(n => ({n, ...weigh(defs, s, all, backpack, side, r, n)}));
    const worth = lots.filter(l => l.why !== 'too few');
    if (worth.length) for (const {n, gold, why} of worth) put({...more, n, gold, why});
    else if (lots.length) put({...more, n: have, gold: 0, why: 'too few'});
    else put({...more, n: side === 'buy' ? 1 : TASTE, gold: side === 'buy' ? 0 : pays(r.q, TASTE) ?? 0, why: 'none'});
  }
  for (const l of lines(defs, s, customer(defs, all)))
    put({side: l.side, kind: 'gear', what: l.what, def: naming(l.what)?.def ?? l.what, n: 1, gold: l.gold, have: l.have, want: 100, why: l.why || paid(defs, all, backpack, l.side, l.gold, naming(l.what)?.id) ? l.why : 'no room'});
  return out;
}

/** What is to change when somebody takes an offer up: change is their backpack, but for the piece of gear itself, which is `id`. */
export type Done = {gold: number, change: Change} & ({resource: Resource, n: number} | {id: bigint, def: string});
/** At the price they were shown, or one that suits them better. */
export function takeUp(defs: Defs, s: Stand, all: readonly Carried[], backpack: number, {what, side, n, gold: shown}: {what: string, side: Side, n: number, gold: number}): Done | No {
  if (!Number.isInteger(n) || n < 1 || !Number.isInteger(shown) || shown < 0) return 'no such thing';
  const r = PRICED(defs, s).find(r => r.what === what);
  if (r) {
    if ((side === 'buy') !== (s.trade === 'shop')) return 'no such thing';
    const {gold, why, change} = weigh(defs, s, all, backpack, side, r, n);
    // Out of it is out of it, whatever it was to cost.
    if (why === 'none') return why;
    if (side === 'buy' ? gold > shown : gold < shown) return 'price changed';
    return why || {gold, resource: r.what, n, change: change!};
  }
  if (n !== 1) return 'no such thing';
  const done = deal(defs, s, customer(defs, all), what, side, shown);
  if (typeof done === 'string') return done || 'no such thing';
  const change = paid(defs, all, backpack, side, done.gold, done.id);
  return change ? {gold: done.gold, id: done.id, def: done.def, change} : 'no room';
}
