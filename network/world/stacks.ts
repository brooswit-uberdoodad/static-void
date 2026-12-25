// What somebody carries of what towns are made of: so many units of a resource
// in one place of a backpack. A stack is an item like any other (items.ts), one
// record with an id, that is picked up, moved, dropped and lost like any other;
// how many units it is of is said beside it. Nothing here makes units or loses
// any: a change is worked out whole, or there is none.
//
// Pure: no tables. index.ts keeps the rows.
import {RESOURCES, isResource, noPrice, parts, stock, type Price, type Resource, type Stock} from './ledger';
import {MAX_WORTH} from './market';
import {freePack, packSlot, type Defs, type Held} from './items';

export const MAX_STACK = 1_000_000;
/** amount: how many units, 0 for what is no stack. */
export type Carried = Held & {amount: number};
/** What becomes of a backpack: stacks that are of another number of units from now on, stacks that are gone, new ones. */
export type Change = {now: {id: bigint, amount: number}[], gone: bigint[], more: {def: string, slot: string, amount: number}[]};

/** The kind of item each resource is carried as, in this game; one that isn't can't be carried. */
export function stackDefs(defs: Defs): Partial<Record<Resource, {def: string, most: number}>> {
  const out: Partial<Record<Resource, {def: string, most: number}>> = {};
  for (const [def, d] of Object.entries(defs)) if (d.resource !== undefined) out[d.resource as Resource] = {def, most: d.stack!};
  return out;
}
/** A game's data, checked once when the module loads: one kind of item for each resource that has one, held in no hand and worn nowhere. */
export function checkStacks(defs: Defs) {
  const seen = new Set<string>();
  for (const [id, d] of Object.entries(defs)) {
    if (d.resource === undefined && d.stack === undefined && d.hundred === undefined) continue;
    if (!isResource(d.resource)) throw Error(id + ' is a stack of no resource there is: ' + d.resource);
    if (!Number.isInteger(d.stack) || d.stack! < 1 || d.stack! > MAX_STACK) throw Error(id + ': stack must be a whole number 1 to ' + MAX_STACK);
    if (d.hand || d.slots?.length || d.worth) throw Error(id + ': a stack goes in a backpack and nowhere else');
    if (d.hundred !== undefined && (d.resource === 'gold' || !Number.isInteger(d.hundred) || d.hundred < 1 || d.hundred > MAX_WORTH))
      throw Error(id + ': hundred must be whole gold 1 to ' + MAX_WORTH + ', and gold is what the others are paid in');
    if (seen.has(d.resource)) throw Error('Two kinds of item are ' + d.resource);
    seen.add(d.resource);
  }
}

const order = (slot: string) => Number(slot.slice('pack:'.length));
const stacksOf = (carried: readonly Carried[], def: string) => carried.filter(i => i.def === def && i.amount > 0).sort((a, b) => order(a.slot) - order(b.slot));

/** All somebody carries, of every resource. */
export function purse(defs: Defs, carried: readonly Carried[]): Stock {
  const has = stock(), kinds = stackDefs(defs);
  for (const r of RESOURCES) if (kinds[r]) has[r] = stacksOf(carried, kinds[r]!.def).reduce((n, i) => n + i.amount, 0);
  return has;
}
/** How many more units of something there is room for: in the stacks there are, and in the places that are free. */
export function roomFor(defs: Defs, carried: readonly Carried[], backpack: number, what: Resource): number {
  const kind = stackDefs(defs)[what];
  if (!kind) return 0;
  const used = new Set(carried.map(i => i.slot));
  let free = 0;
  for (let n = 0; n < backpack; n++) if (!used.has(packSlot(n))) free++;
  return stacksOf(carried, kind.def).reduce((n, i) => n + Math.max(0, kind.most - i.amount), free * kind.most);
}
/** So much out of a backpack and so much into it, at once: what goes makes room for what comes. undefined, and nothing
 * changes, if there isn't so much or it doesn't all fit, or if either is no record of whole units of 0..100000 of resources there
 * are (ledger.ts noPrice), whoever asked. Out of the last places first and into the first. */
export function exchange(defs: Defs, carried: readonly Carried[], backpack: number, out: Price, into: Price = {}): Change | undefined {
  if (noPrice(out) || noPrice(into)) return undefined;
  const kinds = stackDefs(defs), pack = carried.map(i => ({...i})), was = new Map(carried.map(i => [i.id, i.amount]));
  for (const [what, n] of parts(out)) {
    let left = n;
    for (const s of kinds[what] ? stacksOf(pack, kinds[what]!.def).reverse() : []) {
      const it = pack.find(i => i.id === s.id)!, taken = Math.min(left, it.amount);
      it.amount -= taken; left -= taken;
      if (!it.amount) pack.splice(pack.indexOf(it), 1);
    }
    if (left) return undefined;
  }
  const more: Change['more'] = [];
  for (const [what, n] of parts(into)) {
    const kind = kinds[what];
    let left = n;
    if (!kind) return undefined;
    for (const s of stacksOf(pack, kind.def)) {
      const it = pack.find(i => i.id === s.id)!, put = Math.min(left, Math.max(0, kind.most - it.amount));
      it.amount += put; left -= put;
    }
    while (left) {
      const slot = freePack([...pack, ...more.map(m => ({id: 0n, ...m}))], backpack), put = Math.min(left, kind.most);
      if (!slot) return undefined;
      more.push({def: kind.def, slot, amount: put});
      left -= put;
    }
  }
  const stays = new Map(pack.map(i => [i.id, i.amount]));
  return {
    now: [...stays].filter(([id, n]) => n !== was.get(id)).map(([id, amount]) => ({id, amount})),
    gone: carried.filter(i => !stays.has(i.id)).map(i => i.id), more};
}
/** A stack put on top of another of its kind: how many units go over. 0 when it is full or not the same. */
export function merges(defs: Defs, from: Carried, onto: Carried): number {
  const most = defs[from.def]?.stack;
  return most && from.id !== onto.id && from.def === onto.def ? Math.max(0, Math.min(from.amount, most - onto.amount)) : 0;
}
