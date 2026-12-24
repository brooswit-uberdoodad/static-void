// How those go about their day who mind a town's trade (jobs.ts `trades`): a
// shopkeeper stands at their counter; a fence goes about the town; and a custodian
// fetches what lies about in it (errands.ts), and goes about it with nothing to fetch.
//
// None of them fights: from a foe they run to who does (townsfolk.ts act). They
// walk, reach and take things as any character does, by what townsfolk.ts lends.
import type {Actor, Context, Scene} from './index';
import {spot} from './character';
import {isKept} from './items';
import {FETCHED, fetches, homeward, type Lying} from './errands';
import {fenceOf, piecesOf, shelve} from './holdings';
import {trades, type JobRole} from './jobs';
import {type Price, type Resource} from './ledger';

type Folk = NonNullable<ReturnType<Context['db']['folk']['key']['find']>>;
interface Node {x: number; z: number; y: number}
/** A place in one of the town's buildings (work: its number, 0 for the hall), or outside its door. */
type Desk = Node & {work: number, out: boolean};
/** Whose turn it is (townsfolk.ts Me). */
export interface Mind {
  t: {ctx: Context; roomId: string; now: bigint; scene: Scene; people: Actor[]; folk: Folk[]};
  c: Actor; town: {key: string}; unit: {role: JobRole}; readonly f: Folk;
  save(change?: Partial<Folk>): void;
}
type Way = 'found' | 'none' | 'later';
export interface Lent<M extends Mind> {
  roleOf(m: M, f: Folk): JobRole | undefined;
  deskOf(m: M): Desk;
  /** Where that much of what they have goes: the stores of the building they have their job at, if there is room for it, or else the nearest with
   * room; undefined with no way to any. And with no way there. */
  roomFor(m: M, load: Price): Desk | undefined;
  noWay(m: M, work: number): void;
  anvilsOf(m: M): Node[];
  /** Whether that is in their town, or by an outpost of it. */
  inside(m: M): (x: number, z: number) => boolean;
  toStation(m: M): boolean; wander(m: M): boolean; rest(m: M): void;
  /** Whether they look round now: every so often, and where they stroll to before they stop there and before they go on. */
  looks(m: M): boolean;
  shuns(m: M, f: Folk, id: bigint): boolean; gaveUp(m: M, id: bigint): void;
  /** What that one is off to take up. */
  after(f: Folk): bigint | undefined;
  fetch(m: M, to: Lying, done: (n: Node) => boolean): Way;
  bring(m: M, to: Desk): Way;
  /** Whether they can put something down there from where they are: in the building, on its floor, with no wall between. */
  hands(m: M, to: Desk, at: Node): boolean;
  goods(ctx: Context, roomId: string): Lying[];
  /** What an item is so many units of, if it is (items.ts resource). */
  rawOf(def: string): Resource | undefined;
  /** So much into what one of a town's buildings holds (work: its number, 0 for the hall); false if there is no room for it. */
  store(ctx: Context, town: string, work: number, load: Price): boolean;
  reaches(scene: Scene, c: Actor, from: Node, item: Lying): boolean;
  perform(ctx: Context, c: Actor, action: {act: 'take', item: bigint}, scene: Scene): unknown;
  characterOf(ctx: Context, key: string): Actor | undefined;
}
const BESIDE = 1.5;            // cells round an anvil where what lies waits for whoever it was made for
const AT_ONCE = 100000;         // units, the most one price is of (ledger.ts noPrice)
const npc = (key: string) => 'npc:' + key;
const off = (a: {x: number, z: number}, b: {x: number, z: number}) => Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z));

export function keepers<M extends Mind>(h: Lent<M>) {
  /** What one of them has picked up and not brought home. What is their own is no find (items.ts isKept). */
  const finds = (ctx: Context, key: string) => piecesOf(ctx, npc(key)).filter(i => i.slot.startsWith('pack:') && !isKept(i.slot));

  /** So many units of something into the stores of the building they are in. Every one of them is either there or still in their hands. */
  function store(ctx: Context, town: string, work: number, id: bigint, what: Resource) {
    const row = ctx.db.stack.id.find(id);
    let left = row?.amount ?? 0;
    for (let n = Math.min(left, AT_ONCE); n && h.store(ctx, town, work, {[what]: n}); n = Math.min(left, AT_ONCE)) left -= n;
    if (row && left) { if (left < row.amount) ctx.db.stack.id.update({...row, amount: left}); return; }
    ctx.db.item.id.delete(id); ctx.db.stack.id.delete(id); ctx.db.issued.id.delete(id);
  }
  /** Home with what they have: what the town has a use for into the stores of the building they have their job at, or into others while there
   * is no room for it there (towns.ts stores); and then the rest to their own place, where the town's fences have it from then on. */
  function bring(m: M, mine: ReturnType<typeof finds>, at: Node): boolean {
    const {ctx, now} = m.t, load: Price = {}, there = (to: Desk) => off(at, to) < 1.5 && h.hands(m, to, at);
    const raws = mine.flatMap(i => { const raw = h.rawOf(i.def); return raw ? [{id: i.id, raw}] : []; }), rest = mine.filter(i => !h.rawOf(i.def));
    for (const {id, raw} of raws) load[raw] = (load[raw] ?? 0) + (ctx.db.stack.id.find(id)?.amount ?? 0);
    const stores = raws.length ? h.roomFor(m, load) : undefined;
    if (stores) {
      if (there(stores)) {
        for (const {id, raw} of raws) store(ctx, m.town.key, stores.work, id, raw);
        m.save({job: '', at: '', tries: 0, legAt: now});
        return true;
      }
      const way = h.bring(m, stores);
      if (way === 'later') m.save(); else if (way === 'none') h.noWay(m, stores.work);
      return true;
    }
    if (!rest.length) return false;
    const desk = h.deskOf(m);
    if (there(desk)) {
      // Found, and so nobody's any more who was sent out with it.
      for (const i of rest) { ctx.db.issued.id.delete(i.id); shelve(ctx, i.id, fenceOf(m.town.key)); }
      m.save({job: '', at: '', tries: 0, legAt: now});
      return true;
    }
    if (h.toStation(m)) return true;
    const way = h.bring(m, desk);
    if (way === 'later') m.save();
    return way !== 'none';
  }
  /** Over to what lies in the town or by an outpost of it and somebody would pay for, or its stores have a use for, take it up, and home
   * with it to where they have their job. False with nothing to fetch and nothing to bring. */
  function errand(m: M): boolean {
    const {t, town} = m, {ctx, scene} = t, mine = finds(ctx, m.f.key);
    if (m.f.job !== 'loot' && !mine.length && !h.looks(m)) return false;
    const me = h.characterOf(ctx, m.c.key)!, b = me.body!, at = {x: b.x, z: b.z, y: b.y}, near = h.inside(m), anvils = h.anvilsOf(m);
    const about = h.goods(ctx, t.roomId).filter(l => near(l.x, l.z) && (l.raw || !anvils.some(a => off(l, a) <= BESIDE)));
    const all = t.folk.filter(o => o.town === town.key).flatMap(o => ctx.db.folk.key.find(o.key) ?? []).filter(o => h.roleOf(m, o) === m.unit.role);
    const seekers = all.flatMap(f => {
      const p = f.key === m.f.key ? me : t.people.find(p => p.key === npc(f.key)), on = h.after(f);
      return p ? [{key: f.key, ...spot(p), on, shun: about.filter(l => h.shuns(m, f, l.id)).map(l => l.id)}] : [];
    });
    const room = FETCHED - piecesOf(ctx, fenceOf(town.key)).length - all.reduce((n, o) => n + finds(ctx, o.key).filter(i => !h.rawOf(i.def)).length, 0);
    const to = fetches(seekers, about, room).get(m.f.key);
    if (homeward(mine.length, to)) return bring(m, mine, at);
    if (!to) { if (m.f.job === 'loot') m.save({job: '', at: ''}); return false; }
    if (h.reaches(scene, me, at, to)) {
      h.perform(ctx, me, {act: 'take', item: to.id}, scene);
      m.save({job: '', at: '', tries: 0, legAt: t.now});
      return true;
    }
    const way = h.fetch(m, to, n => h.reaches(scene, me, n, to));
    if (way === 'none') h.gaveUp(m, to.id); else if (way === 'later') m.save();
    return true;
  }
  /** One turn of somebody who minds the town's trade. */
  function mind(m: M): void {
    const at = trades(m.unit.role);
    if (at === 'finds' && errand(m) || at === 'shop' && h.toStation(m)) return;
    if (at === 'shop' || !h.wander(m)) h.rest(m);
  }
  return {mind};
}
