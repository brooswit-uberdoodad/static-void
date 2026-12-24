// Who a town has to trade with, and gear changing hands there: the rows behind trade.ts.
//
//   a shopkeeper  sells what those wear who have their job at that building, off that building's own
//                 shelf and over what it has to keep there (townsfolk.ts surplus). Buys nothing
//   a fence       of the town, wherever its job is: they all have the same to sell
//                 (holdings.ts fenceOf), and buy whatever has a price
//
// Raw resources are market.ts's. What a player pays or is paid goes in and out of their
// own purse (`Purse`), and the town's half through its own deal(), so all of it is
// theirs in one reducer or nothing is.
import {spot} from './character';
import {fenceOf, piecesOf, shelve, stockOf} from './holdings';
import type {Actor, Context, Scene} from './index';
import {freePack, type Defs} from './items';
import {offeredAt, trades} from './jobs';
import type {Price} from './ledger';
import {STOCKED} from './errands';
import type {TownDef, TownsDef, TownUnit} from './towns';
import {deal, lines, type Customer, type Deal, type Line, type Stall, type Trade} from './trade';

/** Somebody to trade with: at which of the town's buildings they have their job, and what kind that is. */
export interface Trader {key: string; town: string; trade: Trade; work: string; building: string}
/** What somebody carries in gold (stacks.ts). `pay` and `get` do all of it or nothing, and say which. */
export interface Purse {
  gold(ctx: Context, who: string): number;
  pay(ctx: Context, who: string, gold: number): boolean;
  get(ctx: Context, who: string, gold: number): boolean;
}
export interface Lent {
  towns?: TownsDef;
  defs: Defs; backpack: number; purse: Purse;
  characterOf(ctx: Context, key: string): Actor | undefined;
  surplus(ctx: Context, town: string, item: string, work: string): number;
  deal(ctx: Context, town: string, load: {takes?: Price, gives?: Price}): boolean;
}
const EARSHOT = 3, STOREY = 1.5, EYE = 1.5; // cells: how near they stand, over a counter too, and how high they look from

/** What a shop in this building is for: whatever those wear who have a job there, each once. */
export function wares(def: Pick<TownDef, 'units'>, building: string, also: (creature: string) => Record<string, number> = () => ({})): string[] {
  const here = def.units.filter((u: TownUnit) => u.role !== 'folk' && offeredAt({at: u.at, also: also(u.creature)}).includes(building));
  return [...new Set(here.flatMap(u => (u.kit ?? u.gear ?? []).flatMap(set => Object.values(set))))];
}
/** Whether these two can talk: near, on one floor, and nothing solid between their heads. */
export function facing({world}: Pick<Scene, 'world'>, a: Actor, b: Actor): boolean {
  const from = spot(a), to = spot(b), dx = to.x - from.x, dz = to.z - from.z, distance = Math.hypot(dx, dz);
  if (!a.body || !b.body || distance > EARSHOT) return false;
  const low = world.feet(a.body), high = world.feet(b.body);
  if (Math.abs(low - high) >= STOREY) return false;
  for (let d = 0.1; d < distance; d += 0.1) {
    const share = d / distance;
    if (world.solid(from.x + dx * share, low + EYE + (high - low) * share, from.z + dz * share)) return false;
  }
  return true;
}

export function counters(h: Lent) {
  const {towns, defs} = h;
  const also = (creature: string) => Object.fromEntries(Object.entries(towns!.buildings).flatMap(([name, b]) => b.jobs?.[creature] ? [[name, b.jobs[creature]]] : []));

  /** Whoever goes by this key, if they trade at all. */
  function traderOf(ctx: Context, key: string): Trader | undefined {
    const f = key.startsWith('npc:') ? ctx.db.folk.key.find(key.slice(4)) : undefined, town = f && ctx.db.town.key.find(f.town);
    const unit = town && towns?.towns[town.index].units.find(u => u.creature === f!.unit), trade = unit && trades(unit.role);
    if (!town || !unit || trade !== 'shop' && trade !== 'fence') return undefined;
    const own = ctx.db.station.key.find(f!.key), work = own && ctx.db.townWork.key.find(own.work);
    return {key, town: town.key, trade, work: work?.key ?? '', building: work?.name ?? unit.at};
  }
  /** The trader somebody can deal with from where they stand. */
  function traderAt(ctx: Context, c: Actor, key: string, scene: Pick<Scene, 'world'>): Trader | undefined {
    const who = traderOf(ctx, key), there = who && h.characterOf(ctx, key);
    return there?.health && c.health && there.roomId === c.roomId && facing(scene, c, there) ? who : undefined;
  }
  function stallOf(ctx: Context, who: Trader): Stall {
    const town = ctx.db.town.key.find(who.town)!, goods = who.trade === 'fence' ? piecesOf(ctx, fenceOf(who.town)) : piecesOf(ctx, stockOf(who.town)).filter(i => i.slot === who.work);
    const kept = [...ctx.db.townNeed.iter()].find(r => r.town === who.town && r.resource === 'gold')?.keep ?? 0;
    return {trade: who.trade, sells: who.trade === 'shop' ? wares(towns!.towns[town.index], who.building, also) : [], goods,
      spare: def => h.surplus(ctx, who.town, def, who.work), gold: Math.max(0, town.gold - kept), full: goods.length >= STOCKED};
  }
  /** What they carry on their back: what somebody wears or holds isn't for sale. */
  function customerOf(ctx: Context, owner: string): Customer & {free?: string} {
    const all = piecesOf(ctx, owner), free = freePack(all, h.backpack);
    return {goods: all.filter(i => i.slot.startsWith('pack:') && !ctx.db.stack.id.find(i.id)), gold: h.purse.gold(ctx, owner), room: free !== undefined, free};
  }
  /** What this one could buy and sell there now, gear only. */
  const gearLines = (ctx: Context, owner: string, who: Trader): Line[] => lines(defs, stallOf(ctx, who), customerOf(ctx, owner));

  /** One piece of gear changes hands, and the gold for it: '' once both have, or why nothing did. `shown` is the price they were shown. */
  function dealGear(ctx: Context, owner: string, who: Trader, what: string, side: 'buy' | 'sell', shown: number): Exclude<ReturnType<typeof deal>, Deal> {
    const c = customerOf(ctx, owner), done = deal(defs, stallOf(ctx, who), c, what, side, shown);
    if (typeof done === 'string') return done;
    const {id, gold} = done, it = ctx.db.item.id.find(id)!;
    // The town goes first, and may still say no. After that the rest has to be right, or the whole reducer is undone.
    if (!h.deal(ctx, who.town, side === 'sell' ? {gives: {gold}} : {takes: {gold}})) return side === 'sell' ? 'town short of gold' : 'none';
    if (side === 'sell') {
      ctx.db.issued.id.delete(id);
      if (!shelve(ctx, id, fenceOf(who.town)) || !h.purse.get(ctx, owner, gold)) throw new Error('Half a deal');
      return '';
    }
    if (!h.purse.pay(ctx, owner, gold)) throw new Error('Half a deal');
    // Paying may have emptied a place: theirs goes in the first there is.
    const slot = freePack(piecesOf(ctx, owner), h.backpack);
    if (!slot) throw new Error('Half a deal');
    ctx.db.item.id.update({...it, owner, slot, scope: 'pack:' + owner});
    return '';
  }
  return {traderOf, traderAt, gearLines, dealGear};
}
