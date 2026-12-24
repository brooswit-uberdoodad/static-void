// Using an item from a quick slot, and wearing one that acts by itself
// (usables.ts says what there is): who may, when, what it costs, and what is left
// of it for a while (conditions, traps). For every character alike, a player, a
// camp's NPC or a townsman: somebody's client or an AI makes the intent, index.ts
// perform brings it here, and what it does goes through the engine's own shots,
// hits and mending (Hooks).
//
// A use belongs to the one item that was in the slot as it began (casting.item),
// not to the slot or to its kind. If that one is moved, swapped, dropped or gone
// before the cast is over, the use is broken: it costs nothing, and what is in the
// slot by then is neither used nor shown.
import type {Context, Reading, Actor, HitBy, Scene} from './index';
import {type Side, type Feud, relation, mayShoot, mayMend, maySupport, spot} from './character';
import {type Vec, type Target, aimOf, inBurst} from './arrow';
import {type Held, quickSlot, quickCount} from './items';
import {CONDITIONS, BRITTLE, MARKED, KEEN, FORCEFUL, SLOWED, type Hands, reach, wholly, land, within, onBodies} from './effects';
import {type Entry, type Usable, type Artifact, type Part, type Test, type Who, WORN_MICROS, isArtifact, motionOf, lookOf, flies, everyPart, roundOf, zoneOf,
  wornOrder, chargingOf, chargesLeft, spent, microsOf} from './usables';

type World = Scene['world'];
/** Why a use was refused, '' when it wasn't. A refused one costs and changes nothing. */
export type Answer = '' | 'slot' | 'changed' | 'busy' | 'held' | 'silenced' | 'hands' | 'empty' | 'place';
export type Aim = {ax:number, ay:number, az:number};
/** A trap as somebody walking by has to reckon with it. */
export type Snare = Vec & {reach:number};

export interface Hooks {
  characterOf(ctx:Context, key:string):Actor | undefined;
  charactersIn(ctx:Context, roomId:string):Iterable<Actor>;
  worldOf(ctx:Context, roomId:string):World;
  targetOf(world:World, c:Actor):Target;
  feudIn(ctx:Context, roomId:string):Feud;
  hit(ctx:Context, c:Actor, damage:number, by:HitBy):void;
  saveHealth(ctx:Context, c:Actor, health:number):void;
  /** Its health with nothing wrong, where anybody could say. */
  wholeOf(ctx:Context, c:Actor):number | undefined;
  /** When it may act again. */
  delay(ctx:Context, c:Actor, readyAt:bigint):void;
  /** Put down until then, whatever hit it. */
  down(ctx:Context, c:Actor, by:HitBy, until:bigint):void;
  reacting(ctx:Context, key:string):boolean;
  winded(ctx:Context, key:string):boolean;
  /** Its hands hold on to something: up on a mount, hanging, climbing or along a wall. */
  held(ctx:Context, c:Actor):boolean;
  pending(ctx:Context, key:string):boolean;
  /** Its attack row, of side 'use', which is what makes it wait for the cast (strikeDue). */
  winds(ctx:Context, c:Actor, def:string, cast:bigint):void;
  /** Drop what it has readied, a use as much as a blow. */
  dropAttack(ctx:Context, key:string):void;
  unveil(ctx:Context, key:string):void;
  carried(ctx:Context, c:Actor):Held[];
  /** Whose items those are, in item rows. */
  carrierOf(c:Actor):string;
  /** Whether its off hand is free as it holds things now (index.ts offhandFreeOf). */
  offhandFree(ctx:Context, c:Actor):boolean;
  fire(ctx:Context, c:Actor, world:World, aim:Vec, shot:{kind:string, speed:number, range:number, gravity:number, pierce:number}):bigint;
  /** The aim with which such a shot would reach them, undefined for none (attackOn). */
  aimAt(c:Actor, foe:Target, shot:{speed:number, range:number, gravity:number}, world:World):Aim | undefined;
  /** Where people arrive in this room: nobody lays a trap there. */
  arrivals(ctx:Context, roomId:string):{x:number, z:number}[];
  /** Put on the floor under there for a while: a zone, a halo or a reveal, drawn as a shot of that kind (usables.ts Part). */
  lay(ctx:Context, by:Side, roomId:string, def:string, part:Part, at:Vec):void;
  /** Unseen by its foes until then. */
  veil(ctx:Context, by:Side, c:Actor, part:Part):void;
  /** Blows to whatever is built round there, as a siege shot's. */
  breach(ctx:Context, by:Side, roomId:string, at:Vec, n:number, radius:number):void;
  downed(ctx:Context, key:string):boolean;
  /** Both hands to a ledge, a ladder or a wall. */
  climbing(c:Actor):boolean;
  /** Keep the clock of conditions, veils and traps going (tick). */
  wake(ctx:Context):void;
}

const own = (key:string, kind:string) => key + ' ' + kind;
// The traps there are at most, of one layer and in a room, and how near an arrival none is laid.
const TRAPS_EACH = 6, TRAPS_ROOM = 48, CLEAR_OF_ARRIVALS = 4;
// How near a friend has to be for somebody not to be alone.
const ALONE_CELLS = 6;
// Up to how far a foe an AI makes itself ready, and lays a trap.
const READY_CELLS = 8, TRAP_CELLS = [2, 6];

export function uses(entries:ReadonlyMap<string, Entry>, armour:readonly string[], h:Hooks) {
  const nowOf = (ctx:Context) => ctx.timestamp.microsSinceUnixEpoch;
  const usable = (def:string):Usable | undefined => { const e = entries.get(def); return e && !isArtifact(e) ? e : undefined; };
  const artifacts = new Map([...entries.values()].filter(isArtifact).map(e => [e.id, e]));
  // What an artifact gives for as long as it is worn.
  const always = new Set([...artifacts.values()].flatMap(e => (e.while ?? []).map(p => p.is)));

  // ---- Conditions ----
  const conditionsOf = (ctx:Context, key:string) =>
    Number(ctx.db.condition.count()) ? [...ctx.db.condition.iter()].filter(r => r.key === key) : [];
  const conditionOf = (ctx:Context, key:string, is:string) => {
    if (!Number(ctx.db.condition.count())) return;
    const row = ctx.db.condition.id.find(own(key, is));
    return row && !row.resting && row.until > nowOf(ctx) ? row : undefined;
  };
  const has = (ctx:Context, key:string, is:string):boolean => !!conditionOf(ctx, key, is) || always.has(is) && wears(ctx, key, is);
  const wears = (ctx:Context, key:string, is:string) => {
    const c = h.characterOf(ctx, key);
    return !!c?.health && wearing(ctx, c).some(({e}) => !!e.while?.some(p => p.is === is) && (e.if === undefined || holds(ctx, c, e.if as Test)));
  };
  // Whether that is so of somebody. By the name of a condition: one that it was given, not one that it wears.
  function holds(ctx:Context, c:Actor, test:Test):boolean {
    if (typeof test !== 'string') return c.health <= test.healthAtMost;
    const whole = h.wholeOf(ctx, c) ?? c.health;
    switch (test) {
      case 'down': return h.downed(ctx, c.key);
      case 'airborne': return !!c.body && !c.mount && !h.climbing(c) && !!c.body.vy;
      case 'hurt': return c.health * 2 <= whole;
      case 'whole': return c.health >= whole;
      case 'alone': {
        const feud = h.feudIn(ctx, c.roomId), side:Side = {key:c.key, faction:c.faction, sparing:c.sparing}, a = spot(c);
        return ![...h.charactersIn(ctx, c.roomId)].some(o => o.key !== c.key && o.health > 0 && o.kind !== 'ridable' && relation(side, o, feud) === 'ally' &&
          Math.hypot(spot(o).x - a.x, spot(o).z - a.z) <= ALONE_CELLS);
      }
      case 'aided': case 'ailing': return ails(ctx, c.key, test === 'ailing');
      case 'winding': return h.pending(ctx, c.key);
      case 'mounted': return !!c.mount;
      case 'climbing': return h.climbing(c);
      default: return !!conditionOf(ctx, c.key, test);
    }
  }
  /** Whether it is under any bad condition, or any good one. */
  const ails = (ctx:Context, key:string, bad:boolean) => conditionsOf(ctx, key).some(r => !r.resting && r.until > nowOf(ctx) && CONDITIONS[r.is]?.bad === bad);
  const restMicros = (is:string) => microsOf(CONDITIONS[is]?.rests ?? 0);
  // It is over now. One that rests keeps its row until it may come back.
  function over(ctx:Context, row:{id:string, is:string}) {
    const kept = ctx.db.condition.id.find(row.id), now = nowOf(ctx);
    if (!kept || kept.resting) return;
    if (!restMicros(row.is)) ctx.db.condition.id.delete(row.id);
    else ctx.db.condition.id.update({...kept, until:kept.until < now ? kept.until : now, resting:true});
  }
  const rests = (ctx:Context, key:string, is:string) => {
    const row = restMicros(is) ? ctx.db.condition.id.find(own(key, is)) : undefined, now = nowOf(ctx);
    return !!row && row.until <= now && now < row.until + restMicros(is);
  };
  function put(ctx:Context, c:Actor, is:string, seconds:number, by:string) {
    const kind = CONDITIONS[is], now = nowOf(ctx);
    if (!kind || !c.health || c.kind === 'ridable' || rests(ctx, c.key, is)) return;
    const id = own(c.key, is), old = ctx.db.condition.id.find(id), on = old && !old.resting && old.until > now ? old : undefined;
    const until = now + microsOf(seconds), every = microsOf(kind.steady?.every ?? 0);
    const row = {id, key:c.key, is, by, until:on && on.until > until ? on.until : until,
      left:kind.left ?? 0, nextAt:on ? on.nextAt : every ? now + every : 0n, resting:false};
    if (old) ctx.db.condition.id.update(row); else ctx.db.condition.insert(row);
    if (is === 'silenced' && ctx.db.casting.key.find(c.key)) h.dropAttack(ctx, c.key);
    h.wake(ctx);
  }
  function endAll(ctx:Context, key:string, which:(is:string)=>boolean = () => true) {
    for (const row of conditionsOf(ctx, key)) if (which(row.is)) over(ctx, row);
  }
  // One hit's worth of it is used up.
  function counts(ctx:Context, row:{id:string, is:string, left:number}, n = 1) {
    if (row.left <= n) over(ctx, row); else ctx.db.condition.id.update({...ctx.db.condition.id.find(row.id)!, left:row.left - n});
  }

  // ---- Charges ----
  // Kept under the item and under its holder with the item's kind; the later one counts.
  const chargeIds = (owner:string, item:bigint, e:Entry) =>
    ['item:' + item, own(owner, isArtifact(e) && e.shares ? 'shares:' + e.shares : e.id)];
  const fullOf = (ctx:Reading, owner:string, item:bigint, e:Entry) => !Number(ctx.db.usableCharge.count()) ? 0n
    : chargeIds(owner, item, e).reduce((full, id) => { const at = ctx.db.usableCharge.id.find(id)?.full ?? 0n; return at > full ? at : full; }, 0n);
  const charges = (ctx:Context, owner:string, item:bigint, e:Entry) => chargesLeft(chargingOf(e), fullOf(ctx, owner, item, e), nowOf(ctx));
  function spend(ctx:Context, owner:string, item:bigint, e:Entry) {
    const now = nowOf(ctx), full = spent(chargingOf(e), fullOf(ctx, owner, item, e), now);
    for (const old of [...ctx.db.usableCharge.iter()]) if (old.full <= now) ctx.db.usableCharge.id.delete(old.id);
    for (const [i, id] of chargeIds(owner, item, e).entries()) {
      const row = {id, full, owner:i ? owner : ''};
      if (ctx.db.usableCharge.id.find(id)) ctx.db.usableCharge.id.update(row); else ctx.db.usableCharge.insert(row);
    }
  }

  // ---- What an entry does ----
  const reached = (by:Side, c:Actor, who:Who, feud:Feud) => c.health > 0 && c.kind !== 'ridable' &&
    (who === 'all' || (who === 'self' ? c.key === by.key : who === 'foes' ? mayShoot(by, c, feud) : maySupport(by, c, feud)));
  function near(ctx:Context, by:Side, roomId:string, world:World, at:Vec, radius:number, who:Who):string[] {
    const feud = h.feudIn(ctx, roomId);
    return [...h.charactersIn(ctx, roomId)].filter(c => (who === 'foes' && c.kind === 'ridable' ? c.health > 0 && mayShoot(by, c, feud) : reached(by, c, who, feud)) &&
      inBurst(at, radius, h.targetOf(world, c), world.solid)).map(c => c.key);
  }
  /** What the interpreter (effects.ts) works with, for one use. Everybody is looked up again at each part. */
  function handsFor(ctx:Context, by:Side, roomId:string, world:World, weapon:string, quiet = false, steady = false):Hands<string> {
    const here = (key:string) => { const c = h.characterOf(ctx, key); return c?.roomId === roomId ? c : undefined; };
    const alive = (key:string) => { const c = here(key); return c?.health ? c : undefined; };
    return {
      harm(key, n, impact, from) { const c = alive(key); if (c) h.hit(ctx, c, n, {who:by.key, impact, cause:'shot', weapon, from:{x:from.x, z:from.z}, quiet, steady:steady && !impact}); },
      mend(key, n) { const c = alive(key), to = c && mended(ctx, c, n); if (c && to !== undefined) h.saveHealth(ctx, c, to); },
      put(key, is, seconds) { const c = alive(key); if (c) put(ctx, c, is, seconds, by.key); },
      end(key, bad) { endAll(ctx, key, is => CONDITIONS[is]?.bad === bad); },
      veil(key, part) { const c = alive(key); if (c && c.kind !== 'ridable') { h.veil(ctx, by, c, part); h.wake(ctx); } },
      is(key, test) { const c = alive(key); return !!c && holds(ctx, c, test); },
      uses(key, is) { const row = conditionOf(ctx, key, is); if (row) over(ctx, row); },
      lay:(part, at) => h.lay(ctx, by, roomId, weapon, part, at),
      breach:(at, n, radius) => h.breach(ctx, by, roomId, at, n, radius),
      near:(at, radius, who) => near(ctx, by, roomId, world, at, radius, who),
      where(key) { const c = here(key); return c && middle(world, c); },
    };
  }
  const middle = (world:World, c:Actor):Vec => { const t = h.targetOf(world, c); return {x:t.x, y:t.y + t.height/2, z:t.z}; };
  // What its health would be after mending, undefined when there is nothing to mend.
  function mended(ctx:Context, c:Actor, n:number):number | undefined {
    const whole = h.wholeOf(ctx, c);
    return whole !== undefined && c.health > 0 && c.health < whole && !has(ctx, c.key, 'withered') ? Math.min(whole, c.health + n) : undefined;
  }
  // Whether any of it would do something to that one, or round there.
  function able(ctx:Context, by:Side, world:World, does:readonly Part[], c:Actor, other?:Actor, who:Who = 'foes'):boolean {
    return does.some(p => p.do === 'harm' || p.do === 'push' ? true
      : p.do === 'mend' ? mended(ctx, c, p.n!) !== undefined
      : p.do === 'has' ? !rests(ctx, c.key, p.is!)
      : p.do === 'cleanse' || p.do === 'strip' ? ails(ctx, c.key, p.do === 'cleanse')
      : p.do === 'burst' ? near(ctx, by, c.roomId, world, middle(world, c), p.radius!, within(p, who)).some(key => {
        const b = h.characterOf(ctx, key); return !!b && able(ctx, by, world, p.then!, b, undefined, within(p, who)); })
      : p.do === 'other' ? !!other?.health && able(ctx, by, world, p.then!, other, undefined, within(p, who))
      : p.do === 'when' ? holds(ctx, c, p.if!) && able(ctx, by, world, p.then!, c, other, within(p, who))
      : p.do === 'veil' ? !ctx.db.veil.key.find(c.key)
      : p.do === 'zone' || p.do === 'halo' || p.do === 'reveal' || p.do === 'breach' || p.do === 'revive');
  }
  // Whether somebody who is unseen gives themselves away with it.
  const strikes = (e:Usable) => e.form.who === 'foes' || e.form.who === 'all' || everyPart(e.does).some(p => p.do === 'harm' || p.do === 'push' || p.do === 'breach');

  // ---- Using ----
  // What is in one of its quick slots, and what kind of thing that is.
  function inSlot(ctx:Context, c:Actor, slot:number) {
    const it = Number.isInteger(slot) && slot >= 0 && slot < quickCount ? h.carried(ctx, c).find(i => i.slot === quickSlot(slot)) : undefined;
    const e = it && usable(it.def);
    return it && e ? {it, e} : undefined;
  }
  function refuses(ctx:Context, c:Actor, e:Usable, item:bigint):Answer {
    if (!c.health || h.reacting(ctx, c.key)) return 'busy';
    if (h.held(ctx, c)) return 'held';
    if (has(ctx, c.key, 'silenced')) return 'silenced';
    if (!h.offhandFree(ctx, c)) return 'hands';
    if (!charges(ctx, h.carrierOf(c), item, e)) return 'empty';
    if (nowOf(ctx) < c.readyAt || h.winded(ctx, c.key)) return 'busy';
    return '';
  }
  function show(ctx:Context, c:Actor, item:bigint, slot:string, e:Entry, phase:'cast' | 'use' | 'broken' | 'trigger') {
    const id = phase === 'trigger' ? c.key + '!' : c.key, old = ctx.db.used.id.find(id), {x, z} = spot(c);
    const again = !!old && (phase === 'broken' || phase === 'use' && old.phase === 'cast');
    const row = {id, key:c.key, roomId:c.roomId, seq:again ? old.seq : ((old?.seq ?? 0) + 1)>>>0, item, slot, def:e.id, motion:isArtifact(e) ? '' : motionOf(e), phase,
      castMicros:isArtifact(e) ? 0n : microsOf(e.cast), recoverMicros:isArtifact(e) ? 0n : microsOf(e.recover), x, y:c.body?.y ?? 0, z};
    if (old) ctx.db.used.id.update(row); else ctx.db.used.insert(row);
  }
  /** Somebody uses what is in a quick slot: it goes off when its cast is over, and
   * is spent then. asked: the very item they meant, where somebody chose it by sight. */
  function use(ctx:Context, c:Actor, slot:number, {ax, ay, az}:Aim, scene:Scene, asked?:bigint):Answer {
    const what = inSlot(ctx, c, slot);
    if (!what) return 'slot';
    if (asked !== undefined && asked !== what.it.id) return 'changed';
    const {it, e} = what, no = refuses(ctx, c, e, it.id);
    if (no) return no;
    if (h.pending(ctx, c.key) || flies(e.form) && (!c.body || !aimOf(ax, ay, az))) return 'busy';
    if (e.form.kind === 'trap' && !layAt(ctx, c, scene.world)) return 'place';
    if (strikes(e)) h.unveil(ctx, c.key);
    ctx.db.casting.key.delete(c.key);
    ctx.db.casting.insert({key:c.key, roomId:c.roomId, item:it.id, def:it.def, slot:it.slot, ax, ay, az});
    show(ctx, c, it.id, it.slot, e, e.cast ? 'cast' : 'use');
    if (e.cast) h.winds(ctx, c, it.def, microsOf(e.cast)); else goes(ctx, c.key, scene.world);
    return '';
  }
  /** The cast is over (strikeDue). False: it can't go off as it stands now, so it is to be dropped. */
  function goes(ctx:Context, key:string, seen?:World):boolean {
    const cast = ctx.db.casting.key.find(key), c = h.characterOf(ctx, key), e = cast && usable(cast.def);
    const it = cast && c ? h.carried(ctx, c).find(i => i.id === cast.item) : undefined;
    if (!cast || !c || !e || it?.slot !== cast.slot || it.def !== cast.def || c.roomId !== cast.roomId || refuses(ctx, c, e, cast.item)) return false;
    const world = seen ?? h.worldOf(ctx, c.roomId), {form:f, does} = e, at = f.kind === 'trap' ? layAt(ctx, c, world) : undefined;
    if (f.kind === 'trap' && !at) return false;
    const now = nowOf(ctx), side:Side = {key, faction:c.faction, sparing:c.sparing};
    ctx.db.casting.key.delete(key);
    spend(ctx, h.carrierOf(c), cast.item, e);
    show(ctx, c, cast.item, cast.slot, e, 'use');
    h.delay(ctx, c, now + microsOf(e.recover));
    if (flies(f)) {
      const id = h.fire(ctx, c, world, aimOf(cast.ax, cast.ay, cast.az)!, {kind:lookOf(e), speed:f.speed!, range:f.range!, gravity:f.gravity ?? 0, pierce:f.through ?? 0});
      ctx.db.spark.insert({id, def:e.id});
    } else if (at) lays(ctx, side, c.roomId, e, at);
    else {
      const on = handsFor(ctx, side, c.roomId, world, e.id), from = middle(world, c), who = f.who ?? (f.kind === 'self' ? 'self' : 'foes');
      for (const b of f.kind === 'self' ? [key] : near(ctx, side, c.roomId, world, from, f.radius!, who)) reach(on, does, b, from, roundOf(e));
      land(on, does, from, roundOf(e));
    }
    return true;
  }
  /** What it had readied was dropped (dropAttack): nothing is spent, and it still has
   * to recover. due: when the cast would have been over. */
  function broke(ctx:Context, key:string, due:bigint) {
    const cast = Number(ctx.db.casting.count()) ? ctx.db.casting.key.find(key) : undefined;
    if (!cast) return;
    ctx.db.casting.key.delete(key);
    const c = h.characterOf(ctx, key), e = usable(cast.def);
    if (!c || !e) return;
    show(ctx, c, cast.item, cast.slot, e, 'broken');
    // In place of the cast it was waiting for, unless something else holds it longer.
    const ready = nowOf(ctx) + microsOf(e.recover);
    if (c.health && (c.readyAt <= due || c.readyAt < ready)) h.delay(ctx, c, ready);
  }

  // ---- Shots ----
  /** A shot that one of these sent (index.ts sparkKind): whom it meets, what it does to one, and where it ends. */
  function flying(ctx:Context, id:bigint, roomId:string, by:Side, world:World, struck:ReadonlySet<string>, nameOf:(key:string)=>string) {
    const row = ctx.db.spark.id.find(id), e = row && usable(row.def);
    if (!e) return undefined;
    const met = new Set(struck), feud = h.feudIn(ctx, roomId), on = handsFor(ctx, by, roomId, world, e.id), {does} = e, kind = e.form.who!;
    const direct = onBodies(does);
    const targets = [...h.charactersIn(ctx, roomId)].filter(c => c.health > 0 && (kind === 'foes' ? mayShoot(by, c, feud)
      : mayMend(by, c, feud) && (!direct || able(ctx, by, world, does, c, undefined, 'friends')))).map(c => h.targetOf(world, c));
    return {targets,
      meets(key:string, from:Vec) { met.add(nameOf(key)); if (direct) reach(on, does, key, from, kind); },
      ends(p:Vec) { land(on, does, p, kind, key => direct && met.has(nameOf(key))); }};
  }

  /** A zone one of these left (index.ts leftKind) does what it does once more. Nobody is thrown off what they are doing by it. */
  function pulse(ctx:Context, id:bigint, roomId:string, by:Side, world:World, at:Vec) {
    const row = ctx.db.spark.id.find(id), e = row && entries.get(row.def), left = e && zoneOf(e);
    if (!e || !left) return;
    const {zone, who} = left, on = handsFor(ctx, by, roomId, world, e.id, isArtifact(e), true);
    for (const b of near(ctx, by, roomId, world, at, zone.radius!, who)) wholly(on, zone.then!, b, at, who);
  }

  // ---- Traps ----
  // The floor under it, if a trap can lie there: not in the air, on a stair or a
  // steep slope, in a doorway, or by where people arrive.
  function layAt(ctx:Context, c:Actor, world:World):Vec | undefined {
    const {x, z} = spot(c), feet = h.targetOf(world, c).y;
    const under = (px:number, pz:number) => { let y = feet + 0.6; while (y > feet - 0.6 && !world.solid(px, y, pz)) y -= 0.05; return y; };
    const floor = under(x, z);
    if (feet - floor > 0.2) return;
    for (const [dx, dz] of [[1, 0], [0, 1]]) {
      if (world.solid(x + dx, feet + 1, z + dz) && world.solid(x - dx, feet + 1, z - dz)) return;
      if (Math.abs(under(x + dx*0.45, z + dz*0.45) - under(x - dx*0.45, z - dz*0.45)) > 0.6) return;
    }
    if (h.arrivals(ctx, c.roomId).some(a => Math.hypot(a.x - x, a.z - z) <= CLEAR_OF_ARRIVALS)) return;
    return {x, y:feet, z};
  }
  function lays(ctx:Context, by:Side, roomId:string, e:Usable, at:Vec) {
    const now = nowOf(ctx), older = [...ctx.db.trap.iter()].filter(r => r.roomId === roomId).sort((a, b) => a.id < b.id ? -1 : 1);
    const mine = older.filter(r => r.key === by.key), same = mine.filter(r => r.def === e.id);
    const goes = new Set([...same.slice(0, Math.max(0, same.length + 1 - e.charges)), ...mine.slice(0, Math.max(0, mine.length + 1 - TRAPS_EACH)),
      ...older.slice(0, Math.max(0, older.length + 1 - TRAPS_ROOM))].map(r => r.id));
    for (const id of goes) ctx.db.trap.id.delete(id);
    ctx.db.trap.insert({id:0n, roomId, def:e.id, key:by.key, faction:by.faction, sparing:by.sparing, ...at,
      armsAt:now + microsOf(e.form.arm!), until:now + microsOf(e.form.seconds!)});
    h.wake(ctx);
  }
  function springs(ctx:Context, row:{id:bigint, roomId:string, def:string, key:string, faction:string, sparing:boolean, x:number, y:number, z:number}, world:World) {
    const e = usable(row.def), {key, faction, sparing, roomId} = row, by:Side = {key, faction, sparing}, feud = h.feudIn(ctx, roomId);
    if (!e || e.form.kind !== 'trap') { ctx.db.trap.id.delete(row.id); return; }
    const who = e.form.who ?? 'foes', at = {x:row.x, y:row.y + 0.5, z:row.z};
    const on = [...h.charactersIn(ctx, roomId)].filter(c => {
      if (!reached(by, c, who, feud)) return false;
      const t = h.targetOf(world, c);
      return Math.hypot(t.x - row.x, t.z - row.z) <= e.form.reach! && Math.abs(t.y - row.y) < 0.8 && inBurst(at, e.form.reach! + 1, t, world.solid);
    }).map(c => c.key);
    if (!on.length) return;
    // One that stays gives again what is half over.
    if (e.form.keeps) {
      for (const key of on) for (const p of e.does) {
        const c = h.characterOf(ctx, key), old = conditionOf(ctx, key, p.is!);
        if (c && (!old || (old.until - nowOf(ctx)) * 2n < microsOf(p.seconds!))) put(ctx, c, p.is!, p.seconds!, by.key);
      }
      return;
    }
    ctx.db.trap.id.delete(row.id);
    const does = handsFor(ctx, by, roomId, world, e.id), direct = onBodies(e.does);
    if (direct) for (const b of on) reach(does, e.does, b, at, who);
    land(does, e.does, at, who, b => direct && on.includes(b));
  }

  /** How far a foe is from where a trap goes off, none inside of it: from close enough they see it. */
  const offTrap = (r:{def:string, x:number, z:number}, at:{x:number, z:number}) => Math.max(0, Math.hypot(r.x - at.x, r.z - at.z) - (usable(r.def)?.form.reach ?? 0));
  /** The traps no more cells off somebody that would go off under them and do them no good. */
  function snares(ctx:Context, c:Actor, cells:number):Snare[] {
    if (!entries.size || !Number(ctx.db.trap.count())) return [];
    const at = spot(c), near = [...ctx.db.trap.iter()].filter(r => r.roomId === c.roomId && offTrap(r, at) <= cells);
    const feud = near.length ? h.feudIn(ctx, c.roomId) : undefined;
    return near.flatMap(r => {
      const f = usable(r.def)?.form, who = f?.who ?? 'foes';
      return f?.kind === 'trap' && (who === 'foes' || who === 'all') && reached(r, c, who, feud!) ? [{x:r.x, y:r.y, z:r.z, reach:f.reach!}] : [];
    });
  }

  /** The clock of what lasts: steady harm and mending, conditions and veils that end, and
   * traps that are over or that somebody steps on. Whether there is any left. */
  function tick(ctx:Context):boolean {
    const now = nowOf(ctx);
    for (const {id} of [...ctx.db.condition.iter()].sort((a, b) => a.id < b.id ? -1 : 1)) {
      let row = ctx.db.condition.id.find(id);
      if (!row) continue;
      const kind = CONDITIONS[row.is], c = h.characterOf(ctx, row.key), every = microsOf(kind?.steady?.every ?? 0);
      // Away, nothing happens to them, but its time goes by.
      if (every && row.nextAt <= now && row.until > row.nextAt - every) {
        const due = row.nextAt <= row.until;
        let {nextAt} = row; while (nextAt <= now) nextAt += every;
        ctx.db.condition.id.update({...row, nextAt});
        if (due && c?.health) steadily(ctx, c, row.is, row.by);
        row = ctx.db.condition.id.find(id);
        if (!row) continue;
      }
      if (!kind || row.until + restMicros(row.is) <= now) ctx.db.condition.id.delete(id); else if (row.until <= now) over(ctx, row);
    }
    for (const v of [...ctx.db.veil.iter()]) if (v.until <= now) ctx.db.veil.key.delete(v.key);
    const worlds = new Map<string, World>();
    for (const {id} of [...ctx.db.trap.iter()].sort((a, b) => a.id < b.id ? -1 : 1)) {
      const row = ctx.db.trap.id.find(id);
      if (!row) continue;
      if (row.until <= now) { ctx.db.trap.id.delete(id); continue; }
      if (row.armsAt > now) continue;
      if (!worlds.has(row.roomId)) worlds.set(row.roomId, h.worldOf(ctx, row.roomId));
      springs(ctx, row, worlds.get(row.roomId)!);
    }
    return Number(ctx.db.condition.count()) > 0 || Number(ctx.db.trap.count()) > 0 || Number(ctx.db.veil.count()) > 0;
  }
  function steadily(ctx:Context, c:Actor, is:string, by:string) {
    const {harm = 0, mend = 0, spares = false} = CONDITIONS[is].steady!;
    if (mend) { const to = mended(ctx, c, mend); if (to !== undefined) h.saveHealth(ctx, c, to); }
    if (harm && !(spares && c.health <= harm)) h.hit(ctx, c, harm, {who:by, impact:0, cause:'shot', weapon:is, from:spot(c), steady:true});
  }

  // ---- In a hit (index.ts hitCharacter) ----
  const blows = new Set(['swing', 'shot', 'counter', 'bash', 'kick']);
  /** What conditions on either side make of a hit, before anything takes its part of it. */
  function tempered(ctx:Context, c:Actor, damage:number, by:HitBy):{damage:number, by:HitBy} {
    if (!always.size && !Number(ctx.db.condition.count())) return {damage, by};
    if (by.steady) return {damage:has(ctx, c.key, 'unburnt') ? 0 : damage, by};
    if (!blows.has(by.cause) || by.who === c.key) return {damage, by};
    let {impact} = by;
    const brittle = conditionOf(ctx, c.key, 'brittle'), marked = damage ? conditionOf(ctx, c.key, 'marked') : undefined;
    const keen = damage && !by.quiet ? conditionOf(ctx, by.who, 'keen') : undefined;
    if (brittle) { impact += BRITTLE; counts(ctx, brittle); }
    if (marked) { damage += MARKED; counts(ctx, marked); }
    if (keen) { damage += KEEN; counts(ctx, keen); }
    if (!by.quiet && has(ctx, by.who, 'forceful')) impact += FORCEFUL;
    return {damage, by:impact === by.impact ? by : {...by, impact}};
  }
  /** How much of what would hurt it its shell takes. */
  function shelled(ctx:Context, c:Actor, damage:number):number {
    const row = damage > 0 ? conditionOf(ctx, c.key, 'shelled') : undefined;
    if (!row) return 0;
    const taken = Math.min(row.left, damage);
    counts(ctx, row, taken);
    return taken;
  }
  /** It lost health to that: what ends with it. */
  function hurt(ctx:Context, key:string) { endAll(ctx, key, is => !!CONDITIONS[is]?.fragile); }

  // ---- Artifacts ----
  // What it has worn for long enough, in the order they answer an event, one of a kind.
  function wearing(ctx:Context, c:Actor):{it:Held, e:Artifact}[] {
    if (!artifacts.size || c.kind !== 'player' && c.kind !== 'npc') return [];
    const now = nowOf(ctx), kinds = new Set<string>();
    return h.carried(ctx, c).filter(i => armour.includes(i.slot)).sort((a, b) => wornOrder(a.slot) - wornOrder(b.slot) || (a.slot < b.slot ? -1 : 1)).flatMap(it => {
      const e = artifacts.get(it.def);
      if (!e || kinds.has(e.id)) return [];
      kinds.add(e.id);
      const since = ctx.db.wornSince.item.find(it.id);
      return since && now < since.at + WORN_MICROS ? [] : [{it, e}];
    });
  }
  // Those of them for an event that are ready, and whose test is met.
  const worn = (ctx:Context, c:Actor, on:string, other?:Actor):{it:Held, e:Artifact}[] => wearing(ctx, c).filter(({it, e}) =>
    e.on === on && charges(ctx, h.carrierOf(c), it.id, e) > 0 && (e.if === undefined ||
      (typeof e.if === 'object' && 'other' in e.if ? !!other && holds(ctx, other, e.if.other) : holds(ctx, c, e.if))));
  function acts(ctx:Context, c:Actor, on:string, other?:Actor) {
    const all = worn(ctx, c, on, other);
    if (!all.length) return;
    const world = h.worldOf(ctx, c.roomId), side:Side = {key:c.key, faction:c.faction, sparing:c.sparing};
    for (const {it, e} of all) {
      const me = h.characterOf(ctx, c.key), them = other && h.characterOf(ctx, other.key);
      if (!me?.health) return;
      if (!able(ctx, side, world, e.does!, me, them)) continue;
      spend(ctx, h.carrierOf(me), it.id, e);
      show(ctx, me, it.id, '', e, 'trigger');
      const hands = handsFor(ctx, side, me.roomId, world, e.id, true), at = middle(world, me);
      reach(hands, e.does!, me.key, at, roundOf(e), them?.key);
      land(hands, e.does!, at, roundOf(e));
    }
  }
  /** A hit that would have it go down: whether something it wears has it up again instead. */
  function falls(ctx:Context, c:Actor, by:HitBy):boolean {
    if (by.quiet) return false;
    const [first] = worn(ctx, c, 'falling', h.characterOf(ctx, by.who)), up = first?.e.does!.find(p => p.do === 'revive');
    if (!first || !up) return false;
    const now = nowOf(ctx), whole = h.wholeOf(ctx, c) ?? up.n!;
    spend(ctx, h.carrierOf(c), first.it.id, first.e);
    h.saveHealth(ctx, c, Math.min(whole, up.n!));
    endAll(ctx, c.key, is => CONDITIONS[is]?.bad);
    h.dropAttack(ctx, c.key);
    show(ctx, c, first.it.id, '', first.e, 'trigger');
    if (up.down) h.down(ctx, h.characterOf(ctx, c.key)!, by, now + microsOf(up.down));
    const world = h.worldOf(ctx, c.roomId), hands = handsFor(ctx, {key:c.key, faction:c.faction, sparing:c.sparing}, c.roomId, world, first.e.id, true), at = middle(world, c);
    reach(hands, first.e.does!, c.key, at, roundOf(first.e));
    land(hands, first.e.does!, at, roundOf(first.e));
    return true;
  }
  /** It was hurt by somebody and is still up. */
  function struck(ctx:Context, c:Actor, by:HitBy) {
    if (by.steady || by.quiet || by.who === c.key || !artifacts.size) return;
    acts(ctx, c, 'struck', h.characterOf(ctx, by.who));
  }
  /** Somebody put it down. */
  function felled(ctx:Context, c:Actor, by:HitBy) {
    endAll(ctx, c.key);
    const who = by.quiet || by.steady || by.who === c.key || !artifacts.size ? undefined : h.characterOf(ctx, by.who);
    if (who?.health && who.roomId === c.roomId) acts(ctx, who, 'felled', c);
  }

  // ---- What becomes of the rows ----
  /** An item is about to be somewhere else, or somebody else's (putItem): a use of it is broken. */
  function moved(ctx:Context, was:{id:bigint, owner:string, slot:string, def:string}, now:{owner:string, slot:string}) {
    if (was.owner === now.owner && was.slot === now.slot) return;
    breaks(ctx, was.id);
    if (!artifacts.has(was.def)) return;
    const on = (r:{owner:string, slot:string}) => !!r.owner && armour.includes(r.slot), old = ctx.db.wornSince.item.find(was.id);
    if (on(now) && was.owner === now.owner && on(was)) return;
    if (old) ctx.db.wornSince.item.delete(was.id);
    if (on(now)) ctx.db.wornSince.insert({item:was.id, at:nowOf(ctx)});
  }
  function breaks(ctx:Context, item:bigint) {
    if (!Number(ctx.db.casting.count())) return;
    for (const row of [...ctx.db.casting.iter()]) if (row.item === item) h.dropAttack(ctx, row.key);
  }
  /** It is no more. */
  function unmade(ctx:Context, item:bigint) {
    breaks(ctx, item);
    ctx.db.usableCharge.id.delete('item:' + item);
    ctx.db.wornSince.item.delete(item);
  }
  /** What it has in hand changed: a use goes on only with a free off hand. */
  function rearmed(ctx:Context, key:string) {
    if (!Number(ctx.db.casting.count()) || !ctx.db.casting.key.find(key)) return;
    const c = h.characterOf(ctx, key);
    if (c && !h.offhandFree(ctx, c)) h.dropAttack(ctx, key);
  }
  /** It leaves the room, or is gone for good. Conditions and charges stay with a player. */
  function left(ctx:Context, key:string, gone = false) {
    ctx.db.casting.key.delete(key);
    ctx.db.used.id.delete(key); ctx.db.used.id.delete(key + '!');
    if (Number(ctx.db.trap.count())) for (const row of [...ctx.db.trap.iter()]) if (row.key === key) ctx.db.trap.id.delete(row.id);
    if (!gone) return;
    for (const row of conditionsOf(ctx, key)) ctx.db.condition.id.delete(row.id);
    if (Number(ctx.db.usableCharge.count())) for (const row of [...ctx.db.usableCharge.iter()]) if (row.owner === key) ctx.db.usableCharge.id.delete(row.id);
  }
  /** Another world, or none: what lies about in it goes. */
  function cleared(ctx:Context, roomId:string) {
    if (Number(ctx.db.trap.count())) for (const row of [...ctx.db.trap.iter()]) if (row.roomId === roomId) ctx.db.trap.id.delete(row.id);
  }

  // ---- An AI's wish ----
  /** What it would use now of what it was sent out with, if anything: it asks for it as a person does. */
  function wish(ctx:Context, c:Actor, foe:Target | undefined, world:World) {
    if (!entries.size || !c.body) return;
    const here = spot(c), far = foe ? Math.hypot(foe.x - here.x, foe.z - here.z) : Infinity;
    for (let slot = 0; slot < quickCount; slot++) {
      const what = inSlot(ctx, c, slot);
      if (!what?.e.ai || refuses(ctx, c, what.e, what.it.id)) continue;
      const {e} = what, {form:f} = e, at = (aim:Aim = {ax:0, ay:0, az:1_000_000}) => ({act:'use' as const, slot, ...aim});
      const shot = {speed:f.speed ?? 1, range:f.range ?? 1, gravity:f.gravity ?? 0}, side:Side = {key:c.key, faction:c.faction, sparing:c.sparing};
      if (e.ai === 'hurt') {
        if (c.health * 2 <= (h.wholeOf(ctx, c) ?? 0) && able(ctx, side, world, e.does, c)) return at();
      } else if (e.ai === 'friend') {
        const feud = h.feudIn(ctx, c.roomId);
        for (const o of h.charactersIn(ctx, c.roomId)) {
          // Only for one that needs it: hurt, or with something bad on it.
          if (relation(side, o, feud) !== 'ally' || !mayMend(side, o, feud) || !(o.health < (h.wholeOf(ctx, o) ?? 0) || ails(ctx, o.key, true)) || !able(ctx, side, world, e.does, o, undefined, 'friends')) continue;
          const t = h.targetOf(world, o), aim = flies(f) ? h.aimAt(c, t, shot, world) : undefined;
          if (aim) return at(aim);
          if (f.kind === 'nova' && inBurst(middle(world, c), f.radius!, t, world.solid)) return at();
        }
      } else if (foe) {
        const aim = flies(f) ? h.aimAt(c, foe, shot, world) : undefined;
        if (aim) return at(aim);
        if (f.kind === 'nova' ? inBurst(middle(world, c), f.radius!, foe, world.solid)
          : f.kind === 'trap' ? far >= TRAP_CELLS[0] && far <= TRAP_CELLS[1] && !!layAt(ctx, c, world)
          : f.kind === 'self' && far <= READY_CELLS && e.does.some(p => p.do === 'has' ? !has(ctx, c.key, p.is!) : p.do === 'zone' ? far <= p.radius! : able(ctx, side, world, [p], c))) return at();
      }
    }
  }

  /** The part of its speed it walks at for what is on it, none when that is all of it. */
  const slowed = (ctx:Context, key:string):number | undefined => has(ctx, key, 'slowed') ? SLOWED : undefined;

  return {use, goes, broke, flying, pulse, slowed, tick, tempered, shelled, hurt, falls, struck, felled, moved, unmade, rearmed, left, cleared, wish, snares, offTrap,
    has, fullOf, isUsable:(def:string) => entries.has(def)};
}
