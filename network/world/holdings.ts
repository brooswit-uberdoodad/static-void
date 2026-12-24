// Where the pieces a town has made are: the rows behind goods.ts.
//
// A piece of gear is one row of the table `item` from the day it is made, and
// never copied: it only ever changes hands. `owner` says whose it is.
//
//   stock:TOWN    in the town's stores: made there, nobody's yet
//   aside:KEY     put by for one of its people on the way to a job (their key in the table `folk`)
//   fence:TOWN    what the town's fences have to sell, all of them together
//   npc:KEY, HEX  somebody's, as ever
//
// None of the first three is on the ground or on anybody (their scope is
// away:OWNER), so nobody sees them there or picks them up. Whatever moves a piece
// moves it in one reducer, so it is in one place whatever else happens.
import {pieces, type Count, type Loadout, type Shelf} from './goods';
import type {Context} from './index';

export const stockOf = (town: string) => 'stock:' + town;
export const asideFor = (who: string) => 'aside:' + who;
export const fenceOf = (town: string) => 'fence:' + town;
const awayOf = (owner: string) => 'away:' + owner;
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
/** A piece that wasn't there before. Only for what somebody has just paid for and made. slot: the building it is in. */
export function made(ctx: Context, roomId: string, town: string, def: string, slot: string): bigint {
  const owner = stockOf(town);
  return ctx.db.item.insert({id: 0n, roomId, def, owner, slot, scope: awayOf(owner), x: 0, z: 0}).id;
}
/** Into the hands of one of the first three owners. What nobody made, but came with somebody sent into the world (`issued`), is
 * nobody's to keep: it never gets into a town's stores. Says whether it went there. */
export function shelve(ctx: Context, id: bigint, owner: string, slot = ''): boolean {
  const it = ctx.db.item.id.find(id);
  if (!it || ctx.db.issued.id.find(id)) return false;
  ctx.db.item.id.update({...it, owner, slot, scope: awayOf(owner), x: 0, z: 0});
  return true;
}
/** Put a whole set by for somebody, out of the town's stores, or nothing of it: then a piece was missing. */
export function setAside(ctx: Context, town: string, who: string, set: Loadout): boolean {
  const have = piecesOf(ctx, stockOf(town)), of = (def: string) => have.filter(i => i.def === def);
  const want = Object.entries(pieces(set));
  if (!want.every(([def, n]) => of(def).length >= n)) return false;
  for (const [def, n] of want) for (const i of of(def).slice(0, n)) shelve(ctx, i.id, asideFor(who), i.slot);
  return true;
}
/** And back, once they aren't coming for it. slot kept: the building it was in. */
export function giveBack(ctx: Context, town: string, who: string) {
  for (const i of piecesOf(ctx, asideFor(who))) shelve(ctx, i.id, stockOf(town), i.slot);
}
/** What a town has of an item, for goods.ts. people: the keys of those who live there. */
export function shelfOf(ctx: Reading, town: string, people: readonly string[], item: string, floor: number): Shelf {
  const store = stockOf(town), aside = new Set(people.map(asideFor)), all = [...ctx.db.item.iter()].filter(i => i.def === item);
  return {held: all.filter(i => i.owner === store).length, aside: all.filter(i => aside.has(i.owner)).length, floor};
}
