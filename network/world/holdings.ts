// Where the pieces a town has made are: the rows behind goods.ts.
//
// A piece of gear is one row of the table `item` from the day it is made, and
// never copied: it only ever changes hands. `owner` says whose it is.
//
//   stock:TOWN    in the town's stores: made there, nobody's yet. Each piece is on the
//                 shelf of one of its buildings, whose key is in `slot`
//   aside:KEY     put by for one of its people on the way to a job (their key in the table `folk`)
//   bound:WORK    lying in the building it was made in, or was over in, until one of the town's workers takes it to the building in `slot`
//   load:KEY      in the hands of that worker, on the way to the building in `slot`: the town's, not theirs
//   fence:TOWN    what the town's fences have to sell, all of them together
//   home:WHO      put away in a home by that character (npc:KEY, player:HEX), and theirs still: no town ever counts it, spends it, sells it or
//                 carries it off. The building's key is in `slot`, and x, z is where they stood
//   npc:KEY, HEX  somebody's, as ever
//
// None of those before npc:KEY is on the ground or on anybody (their scope is
// away:OWNER), so nobody sees them there or picks them up. Whatever moves a piece
// moves it in one reducer, so it is in one place whatever else happens.
import {pieces, type Count, type Loadout, type Shelf} from './goods';
import type {Context} from './index';

export const stockOf = (town: string) => 'stock:' + town;
export const asideFor = (who: string) => 'aside:' + who;
export const boundAt = (work: string) => 'bound:' + work;
export const loadBy = (who: string) => 'load:' + who;
export const fenceOf = (town: string) => 'fence:' + town;
export const homeFor = (who: string) => 'home:' + who;
const isHome = (owner: string) => owner.startsWith('home:');
export const awayOf = (owner: string) => 'away:' + owner;
type Piece = NonNullable<ReturnType<Context['db']['item']['id']['find']>>;
type Reading = {db: {item: Pick<Context['db']['item'], 'iter'>}};

/** Every piece an owner has, the longest there first. */
export const piecesOf = (ctx: Reading, owner: string): Piece[] =>
  [...ctx.db.item.iter()].filter(i => i.owner === owner).sort((a, b) => a.id < b.id ? -1 : 1);
/** How many of each item an owner has. */
export function countOf(ctx: Reading, owner: string): Count {
  const out: Count = {};
  for (const i of ctx.db.item.iter()) if (i.owner === owner) out[i.def] = (out[i.def] ?? 0) + 1;
  return out;
}
/** What is on the shelf of one of a town's buildings, the longest there first: all that its shop has to sell. */
export const onShelf = (ctx: Reading, town: string, work: string, item: string): Piece[] =>
  piecesOf(ctx, stockOf(town)).filter(i => i.slot === work && i.def === item);
/** What anybody at all has put away in that building. One with something in it isn't empty, whoever lives there. */
export const keptIn = (ctx: Reading, work: string): Piece[] => [...ctx.db.item.iter()].filter(i => isHome(i.owner) && i.slot === work);
/** What anybody has put away in the homes of a room, or of one of its towns. */
export const keptAll = (ctx: Reading, roomId: string, town?: string): Piece[] =>
  [...ctx.db.item.iter()].filter(i => i.roomId === roomId && isHome(i.owner) && (!town || i.slot.startsWith(town + '/')));
/** What is on its way to another building of a town: waiting to be fetched, or carried by one of these people. */
export const onTheWay = (ctx: Reading, town: string, people: readonly string[]): Piece[] => {
  const hands = new Set(people.map(loadBy)), waiting = boundAt(town + '/');
  return [...ctx.db.item.iter()].filter(i => i.owner.startsWith(waiting) || hands.has(i.owner)).sort((a, b) => a.id < b.id ? -1 : 1);
};
/** The building a piece waits in for somebody to fetch it, or undefined where it doesn't. */
export const waitsAt = (i: {owner: string}): string | undefined => i.owner.startsWith('bound:') ? i.owner.slice('bound:'.length) : undefined;
/** Whether somebody is on the way to that building with one in their hands. */
export const carriedTo = (ctx: Reading, work: string, item: string): boolean => [...ctx.db.item.iter()].some(i => i.slot === work && i.def === item && i.owner.startsWith(loadBy('')));
/** A piece that wasn't there before. Only for what somebody has just paid for and made. slot: the building whose shelf it
 * is for, and at the one it was made in. Made in another, it waits there to be carried over. */
export function made(ctx: Context, roomId: string, town: string, def: string, slot: string, at = slot): bigint {
  const owner = at === slot ? stockOf(town) : boundAt(at);
  return ctx.db.item.insert({id: 0n, roomId, def, owner, slot, scope: awayOf(owner), x: 0, z: 0}).id;
}
/** Off to another building's shelf from the one it is in, for somebody to carry there, or onto this one's own. */
export const send = (ctx: Context, id: bigint, town: string, at: string, to: string): boolean => shelve(ctx, id, at === to ? stockOf(town) : boundAt(at), to);
/** Into the hands of one of the first five owners. What nobody made, but came with somebody sent into the world (`issued`), is
 * nobody's to keep: it never gets into a town's stores. Says whether it went there. */
export function shelve(ctx: Context, id: bigint, owner: string, slot = ''): boolean {
  const it = ctx.db.item.id.find(id);
  if (!it || ctx.db.issued.id.find(id)) return false;
  ctx.db.item.id.update({...it, owner, slot, scope: awayOf(owner), x: 0, z: 0});
  return true;
}
/** Put a whole set by for somebody who is to be fitted out in a building, or nothing of it: then a piece was missing. from: the
 * pieces that may be had for it, the first choice first (townsfolk.ts fitting). They are that building's from then on. */
export function setAside(ctx: Context, who: string, set: Loadout, work: string, from: readonly Piece[]): boolean {
  const of = (def: string) => from.filter(i => i.def === def), want = Object.entries(pieces(set));
  if (!want.every(([def, n]) => of(def).length >= n)) return false;
  for (const [def, n] of want) for (const i of of(def).slice(0, n)) shelve(ctx, i.id, asideFor(who), work);
  return true;
}
/** And back, once they aren't coming for it, onto the shelf of the building it was for. */
export function giveBack(ctx: Context, town: string, who: string) {
  for (const i of piecesOf(ctx, asideFor(who))) shelve(ctx, i.id, stockOf(town), i.slot);
}
/** What one of a town's buildings has of an item, for goods.ts. people: the keys of those who live in the town. */
export function shelfOf(ctx: Reading, town: string, work: string, people: readonly string[], item: string, floor: number): Shelf {
  const store = stockOf(town), aside = new Set(people.map(asideFor)), all = [...ctx.db.item.iter()].filter(i => i.def === item && i.slot === work);
  return {held: all.filter(i => i.owner === store).length, aside: all.filter(i => aside.has(i.owner)).length, floor};
}
