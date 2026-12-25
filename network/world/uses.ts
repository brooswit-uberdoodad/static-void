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
import {type Side, type Feud, relation, mayShoot, mayMend, mayRave, maySupport, spot} from './character';
import {type Vec, type Target, aimOf, at as shotAt, burstPoint, fly, inBurst, settle} from './arrow';
import {PASSED} from './projectile';
import {inFront} from './impact';
import {WAYS, turn, type Ways} from './walk';
import {type Held, quickSlot, quickCount} from './items';
import type {Places} from './places';
import type {Conjuring} from './conjured';
import type {Likenesses} from './likeness';
import type {Called} from './called';
import {apart, bounced, passed, toward} from './flights';
import {CONDITIONS, BRITTLE, MARKED, KEEN, FORCEFUL, SLOWED, BLEEDS, CLUMSY, DAZED, CHARGED, HUSHED, PIERCING, SWEEPING, HASTY, type Hands, reach, wholly, land, within, onBodies, touches} from './effects';
import {type Entry, type Usable, type Artifact, type Part, type Test, type Who, WORN_MICROS, isArtifact, motionOf, lookOf, flies, aims, aground, everyPart, roundOf, zoneOf,
  wornOrder, heads, faces, raising, doubling, calling, chargingOf, chargesLeft, spent, microsOf} from './usables';

type World = Scene['world'];
/** Why a use was refused, '' when it wasn't. A refused one costs and changes nothing. */
export type Answer = '' | 'slot' | 'changed' | 'busy' | 'held' | 'silenced' | 'hands' | 'weapon' | 'empty' | 'place';
export type Aim = {ax:number, ay:number, az:number};
/** A trap as somebody walking by has to reckon with it. */
export type Snare = Vec & {reach:number, plain?:boolean};   // plain: in plain sight, however far off

/** A shot of these at a moment of its way: where, how fast, how much longer it may fly and how many it still goes through. */
export type Going = {at:Vec, v:Vec, gravity:number, seconds:number, pierce:number};

export interface Hooks {
  characterOf(ctx:Context, key:string):Actor | undefined;
  charactersIn(ctx:Context, roomId:string):Iterable<Actor>;
  /** The key of the player who carries what is that owner's, if they are in a room. */
  carrying(ctx:Context, owner:string):string | undefined;
  worldOf(ctx:Context, roomId:string):World;
  targetOf(world:World, c:Actor):Target;
  feudIn(ctx:Context, roomId:string):Feud;
  hit(ctx:Context, c:Actor, damage:number, by:HitBy):void;
  saveHealth(ctx:Context, c:Actor, health:number):void;
  /** Its health with nothing wrong, where anybody could say. */
  wholeOf(ctx:Context, c:Actor):number | undefined;
  /** When it may act again. */
  delay(ctx:Context, c:Actor, readyAt:bigint):void;
  /** Whether an AI chooses whom it goes for, and the key of whom it is after now. */
  minds(ctx:Context, c:Actor):boolean;
  after(ctx:Context, c:Actor):string | undefined;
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
  /** The weapon in the main hand of the kit in use, drawn or put away. */
  weapon(ctx:Context, c:Actor):Held | undefined;
  /** Where what it throws or sends that way starts. */
  from(c:Actor, world:World, aim:Vec):Vec;
  fire(ctx:Context, c:Actor, world:World, aim:Vec, shot:{kind:string, speed:number, range:number, gravity:number, pierce:number}):bigint;
  /** The next leg of a shot that turns: from there, that way, for so many seconds at most. All that the shot had goes with it,
   * and it is gone itself, or stays to be seen where it stopped (stays). */
  leg(ctx:Context, id:bigint, leg:Going, stays?:boolean):bigint;
  /** A shot that rests on somebody is there now. */
  shifts(ctx:Context, id:bigint, at:Vec):void;
  /** That shot is no more, with nothing to see of it. */
  forget(ctx:Context, id:bigint):void;
  /** The aim with which such a shot would reach them, undefined for none (attackOn). */
  aimAt(c:Actor, foe:Target, shot:{speed:number, range:number, gravity:number}, world:World):Aim | undefined;
  /** Where people arrive in this room: nobody lays a trap there. */
  arrivals(ctx:Context, roomId:string):{x:number, z:number}[];
  /** Put on the floor under there for a while: a zone, a halo or a reveal, drawn as a shot of that kind (usables.ts Part). */
  lay(ctx:Context, by:Side, roomId:string, part:Part, at:Vec):bigint | undefined;
  /** Unseen by its foes until then. */
  veil(ctx:Context, by:Side, c:Actor, part:Part):void;
  /** Conjured blocks (conjured.ts). */
  raised:Conjuring;
  drawn:Likenesses;
  /** Those it calls (called.ts). */
  called:Called;
  /** Blows to whatever is built round there, as a siege shot's. */
  breach(ctx:Context, by:Side, roomId:string, at:Vec, n:number, radius:number):void;
  /** Dragged so many cells toward there, no further than there, as a hit throws somebody. */
  pull(ctx:Context, key:string, to:Vec, cells:number, by:HitBy):void;
  /** Thrown straight up at so many cells a second, by whom. */
  lift(ctx:Context, key:string, speed:number, who:string):void;
  /** Somewhere else at once, and leaps (places.ts). */
  place:Places;
  /** What it holds is put away by that (to), or, not away, may be in its hands again after it. */
  stows(ctx:Context, c:Actor, away:boolean, to:()=>void):void;
  /** It fell asleep: what it was about to do is dropped, its guard comes down, and an NPC that is in the air or hangs falls. */
  dozes(ctx:Context, c:Actor, who:string):void;
  /** An NPC that is after nobody. */
  unaware(ctx:Context, c:Actor):boolean;
  downed(ctx:Context, key:string):boolean;
  /** Its shield is up. */
  blocking(ctx:Context, c:Actor):boolean;
  /** Both hands to a ledge, a ladder or a wall. */
  climbing(c:Actor):boolean;
  /** Keep the clock of all that lasts going (tick). */
  wake(ctx:Context):void;
}

/** The fogs in that room (usables.ts), and whether one of them hides whoever is there from somebody outside of it: at any height, as what shows who is about does. */
type Spot = {x:number, z:number};
export const fogsIn = (ctx:Reading, roomId:string):(Spot & {radius:number})[] => Number(ctx.db.field.count()) ? [...ctx.db.field.iter()].filter(r => r.kind === 'fog' && r.roomId === roomId) : [];
const inFog = (f:Spot & {radius:number}, p:Spot) => Math.hypot(p.x - f.x, p.z - f.z) <= f.radius;
export const fogged = (fogs:readonly (Spot & {radius:number})[], from:Spot, at:Spot) => fogs.some(f => inFog(f, at) && !inFog(f, from));

// The rest of a volley go this long after one another. How often a shot that turns does, in seconds, from how many degrees off, and how
// far to either side one sees that turns slowly. One that comes back gives up after so many times its way out, and is caught this near.
const VOLLEY_GAP = 200_000n, TURNS = 0.15, STRAIGHT = 2.5, SEES = 90, GIVEN_UP = 4, CAUGHT = 0.8;
const own = (key:string, kind:string) => key + ' ' + kind;
// The traps there are at most, of one layer and in a room, and how near an arrival none is laid.
const TRAPS_EACH = 6, TRAPS_ROOM = 48, CLEAR_OF_ARRIVALS = 4;
// How near a friend has to be for somebody not to be alone, and a foe for the two to be in a duel.
const ALONE_CELLS = 6;
// How far somebody has to have sprinted for it to count, for how long it does after that, and how long a break in it may be.
const RUN_UP = 6, SPRUNG = 2_000_000n, RUN_BREAK = 300_000n;
// How far off the way it sprinted a dodge is, in degrees: straight on or a little off it is none, and back is a turn round.
const DODGES = [60, 120];
// Further from the user than this is far (usables.ts Test).
const FAR_CELLS = 8;
// How near the middle of a strip somebody is on it, and how fast an AI thinks a look goes there.
const STRIP = 0.4, LOOK = 64;
const PLAIN = 10;   // how many cells off the edge of a ring, strip or zone an NPC minds it: further than it looks ahead
const FLOOR = 2;    // and how far over or under it: what lies on another floor of a building is nothing to it
// Up to how far a foe an AI makes itself ready, and lays a trap.
const READY_CELLS = 8, TRAP_CELLS = [2, 6], HEAD_CELLS = 4;
// How far to either side of straight ahead a touch finds somebody, in degrees.
const TOUCH_ARC = 45;
// How far to either side of the aim a tie takes hold, how much further than its reach it holds, how often it does its part unless it says,
// and how much longer than that whatever it puts on them lasts, so that it doesn't run out in between.
const TIE_ARC = 30, TIE_SLACK = 4, TIE_EVERY = 1, TIE_KEPT = 0.3;
// Who covers more than this between two looks didn't walk it: thrown, or put somewhere.
const WALKED = 3;
// What somebody away from the room had to go down of is let go after this long, as their place is.
const AWAY = 600_000_000n;
/** True the first time it is asked. */
const once = () => { let first = true; return () => first && !(first = false); };

const quick = new Set(Array.from({length:quickCount}, (_, i) => quickSlot(i)));

export function uses(entries:ReadonlyMap<string, Entry>, armour:readonly string[], h:Hooks) {
  const nowOf = (ctx:Context) => ctx.timestamp.microsSinceUnixEpoch;
  const usable = (def:string):Usable | undefined => { const e = entries.get(def); return e && !isArtifact(e) ? e : undefined; };
  const artifacts = new Map([...entries.values()].filter(isArtifact).map(e => [e.id, e]));
  // The events any of them answers, and whether any has something back sooner.
  const answering = new Set([...artifacts.values()].map(e => e.on)), recharging = [...artifacts.values()].some(e => e.while?.some(p => p.do === 'recharge'));
  // What an artifact gives for as long as it is worn.
  const always = new Set([...artifacts.values()].flatMap(e => (e.while ?? []).flatMap(p => p.do === 'has' ? [p.is] : [])));
  // Those that change how their wearer moves, which a player's own client goes by.
  const striders = new Set([...artifacts.values()].filter(e => e.while?.some(p => p.do === 'has' && (WAYS as readonly string[]).includes(p.is!) || p.do === 'reach')).map(e => e.id));
  // Those that go off for one who stands still, and those that ask how their wearer has just sprinted.
  const standers = new Set([...artifacts.values()].filter(e => e.on === 'still').map(e => e.id)), dashers = new Set([...artifacts.values()].filter(e => e.if === 'sprinted' || e.on === 'juked').map(e => e.id));

  // ---- Conditions ----
  const conditionsOf = (ctx:Context, key:string) =>
    Number(ctx.db.condition.count()) ? [...ctx.db.condition.iter()].filter(r => r.key === key) : [];
  const conditionOf = (ctx:Context, key:string, is:string) => {
    if (!Number(ctx.db.condition.count())) return;
    const row = ctx.db.condition.id.find(own(key, is));
    return row && !row.resting && row.until > nowOf(ctx) ? row : undefined;
  };
  const has = (ctx:Context, key:string, is:string):boolean => !!conditionOf(ctx, key, is) || always.has(is) && wears(ctx, key, is);
  // Which artifacts give each of those. While nobody has one of them on, nobody is looked up to find that out: every AI asks it of every foe in sight.
  const givers = new Map([...always].map(is => [is, new Set([...artifacts.values()].filter(e => e.while?.some(p => p.do === 'has' && p.is === is)).map(e => e.id))]));
  const given = (ctx:Context, is:string) => !!Number(ctx.db.wornSince.count()) && [...ctx.db.wornSince.iter()].some(({item}) => { const i = ctx.db.item.id.find(item); return !!i && givers.get(is)!.has(i.def); });
  const wears = (ctx:Context, key:string, is:string) => (!noted || given(ctx, is)) && giving(ctx, h.characterOf(ctx, key)).has(is);
  /** All that what it wears gives it now. */
  function giving(ctx:Context, c?:Actor):ReadonlySet<string> {
    return new Set(!c?.health ? [] : wearing(ctx, c).filter(({e}) => e.while && (e.if === undefined || holds(ctx, c, e.if as Test))).flatMap(({e}) => e.while!.flatMap(p => p.do === 'has' ? [p.is!] : [])));
  }
  // Whether that is so of somebody. By the name of a condition: one that it was given, not one that it wears.
  // user: whose doing it would be.
  function holds(ctx:Context, c:Actor, test:Test, user = c.key):boolean {
    if (typeof test !== 'string') return c.health <= test.healthAtMost;
    const whole = h.wholeOf(ctx, c) ?? c.health;
    switch (test) {
      case 'down': return h.downed(ctx, c.key);
      case 'airborne': return !!c.body && !c.mount && !h.climbing(c) && !!c.body.vy;
      case 'hurt': return c.health * 2 <= whole;
      case 'whole': return c.health >= whole;
      case 'alone': {
        const feud = h.feudIn(ctx, c.roomId), side:Side = {key:c.key, faction:c.faction, sparing:c.sparing}, a = spot(c);
        return ![...h.charactersIn(ctx, c.roomId)].some(o => o.key !== c.key && !o.hollow && o.health > 0 && o.kind !== 'ridable' && relation(side, o, feud) === 'ally' &&
          Math.hypot(spot(o).x - a.x, spot(o).z - a.z) <= ALONE_CELLS);
      }
      case 'duel': {
        const feud = h.feudIn(ctx, c.roomId), side:Side = {key:c.key, faction:c.faction, sparing:c.sparing}, a = spot(c);
        return [...h.charactersIn(ctx, c.roomId)].filter(o => o.key !== c.key && o.health > 0 && o.kind !== 'ridable' && relation(side, o, feud) === 'foe' &&
          Math.hypot(spot(o).x - a.x, spot(o).z - a.z) <= ALONE_CELLS).length === 1;
      }
      case 'blocking': return h.blocking(ctx, c);
      case 'sprinted': { const row = ctx.db.runUp.key.find(c.key); return !!row && row.cells >= RUN_UP && nowOf(ctx) - row.at <= SPRUNG; }
      case 'aided': case 'ailing': return ails(ctx, c.key, test === 'ailing');
      case 'winding': return h.pending(ctx, c.key);
      case 'mounted': return !!c.mount;
      case 'climbing': return h.climbing(c);
      case 'unaware': return h.unaware(ctx, c);
      case 'far': { const u = user === c.key ? undefined : h.characterOf(ctx, user), a = spot(c), b = u && spot(u); return !!b && Math.hypot(a.x - b.x, a.z - b.z) > FAR_CELLS; }
      default: return !!conditionOf(ctx, c.key, test);
    }
  }
  /** Whether it is under any bad condition, or any good one. */
  const ails = (ctx:Context, key:string, bad:boolean) => conditionsOf(ctx, key).some(r => !r.resting && r.until > nowOf(ctx) && CONDITIONS[r.is]?.bad === bad && !CONDITIONS[r.is].held);
  const restMicros = (is:string) => microsOf(CONDITIONS[is]?.rests ?? 0);
  // It is over now. One that rests keeps its row until it may come back.
  function over(ctx:Context, row:{id:string, is:string}) {
    const kept = ctx.db.condition.id.find(row.id), now = nowOf(ctx);
    if (!kept || kept.resting) return;
    if (!restMicros(row.is)) ctx.db.condition.id.delete(row.id);
    else {
      const to = () => { ctx.db.condition.id.update({...kept, until:kept.until < now ? kept.until : now, resting:true}); };
      const c = row.is === 'disarmed' ? h.characterOf(ctx, kept.key) : undefined;
      if (c) h.stows(ctx, c, false, to); else to();
    }
  }
  const rests = (ctx:Context, key:string, is:string) => {
    const row = restMicros(is) ? ctx.db.condition.id.find(own(key, is)) : undefined, now = nowOf(ctx);
    return !!row && row.until <= now && now < row.until + restMicros(is);
  };
  // Whether that can't be put on it now.
  const spared = (ctx:Context, key:string, is:string) => rests(ctx, key, is) || !!CONDITIONS[is]?.bad && has(ctx, key, 'clearheaded');
  /** Whether it can hold nothing: until that is over, which is a little after its time (over). */
  const disarmed = (ctx:Reading, key:string):boolean => { const row = Number(ctx.db.condition.count()) ? ctx.db.condition.id.find(own(key, 'disarmed')) : undefined; return !!row && !row.resting; };
  /** quiet: an artifact's doing, so nothing answers it. */
  function put(ctx:Context, c:Actor, is:string, seconds:number, by:string, quiet = false, left = CONDITIONS[is]?.left ?? 0) {
    const kind = CONDITIONS[is], now = nowOf(ctx);
    if (!kind || !c.health || c.kind === 'ridable' || spared(ctx, c.key, is)) return;
    const id = own(c.key, is), old = ctx.db.condition.id.find(id), on = old && !old.resting && old.until > now ? old : undefined;
    const until = now + microsOf(seconds), every = microsOf(kind.steady?.every ?? 0);
    const row = {id, key:c.key, is, by, until:on && on.until > until ? on.until : until,
      left, nextAt:on ? on.nextAt : every ? now + every : 0n, resting:false};
    const to = () => { if (old) ctx.db.condition.id.update(row); else ctx.db.condition.insert(row); };
    if (is === 'disarmed' && !on) h.stows(ctx, c, true, to); else to();
    if (is === 'asleep' && !on) h.dozes(ctx, c, by === c.key ? '' : by);
    if (is === 'bleeding' && !on) trails(ctx, c, 0);
    if (is === 'silenced' && ctx.db.casting.key.find(c.key)) h.dropAttack(ctx, c.key);
    h.wake(ctx);
    if (kind.bad && !on && !quiet) event(ctx, c.key, 'afflicted');
  }
  function endAll(ctx:Context, key:string, which:(is:string)=>boolean = () => true) {
    for (const row of conditionsOf(ctx, key)) if (which(row.is)) over(ctx, row);
  }
  // One hit's worth of it is used up.
  function counts(ctx:Context, row:{id:string, is:string, left:number}, n = 1) {
    if (row.left <= n) over(ctx, row); else ctx.db.condition.id.update({...ctx.db.condition.id.find(row.id)!, left:row.left - n});
  }

  // What it has on it now, good or bad, the one that lasts longest first.
  const having = (ctx:Context, key:string, bad:boolean) => conditionsOf(ctx, key).filter(r => !r.resting && r.until > nowOf(ctx) && CONDITIONS[r.is]?.bad === bad && !CONDITIONS[r.is].held)
    .sort((a, b) => a.until > b.until ? -1 : a.until < b.until ? 1 : a.is < b.is ? -1 : 1);
  // The same on somebody else, for the time it has left.
  const passOn = (ctx:Context, row:{is:string, until:bigint, left:number}, to:Actor, by:string, quiet:boolean) =>
    put(ctx, to, row.is, Number(row.until - nowOf(ctx)) / 1e6, by, quiet, row.left);
  // Where one who bleeds was last seen, and how far they have walked since the last harm.
  function trails(ctx:Context, c:Actor, cells:number) {
    const row = {key:c.key, ...spot(c), cells};
    if (ctx.db.trail.key.find(c.key)) ctx.db.trail.key.update(row); else ctx.db.trail.insert(row);
  }
  function bleeds(ctx:Context, c:Actor, by:string) {
    const was = ctx.db.trail.key.find(c.key), at = spot(c), went = was ? Math.hypot(at.x - was.x, at.z - was.z) : 0;
    if (was && !went) return;
    const cells = (was?.cells ?? 0) + (went <= WALKED ? went : 0), harm = Math.floor(cells / BLEEDS);
    trails(ctx, c, cells - harm*BLEEDS);
    if (harm) h.hit(ctx, c, harm, {who:by, impact:0, cause:'shot', weapon:'bleeding', from:at, steady:true});
  }
  /** Whether it is cowed by that one, and can do nothing to them. */
  const cowed = (ctx:Context, key:string, of:string) => conditionOf(ctx, key, 'cowed')?.by === of;
  /** Whether what it does to its foes lands on its friends as well. */
  const raves = (ctx:Context, key:string) => has(ctx, key, 'maddened');
  const forgot = (ctx:Context, key:string, of:string) => conditionOf(ctx, key, 'forgetful')?.by === of;
  /** Who has an AI go for them before its other foes. */
  const first = (ctx:Context, key:string):string | undefined => conditionOf(ctx, key, 'taunted')?.by;
  /** Whether an AI doesn't notice somebody it would see otherwise, or lets them be. */
  const misses = (ctx:Context, by:{key:string}, at:{x:number, z:number}, o:{key:string, x:number, z:number}):boolean => {
    if (!always.size && !Number(ctx.db.condition.count())) return false;
    const far = Math.hypot(o.x - at.x, o.z - at.z);
    return far > DAZED && has(ctx, by.key, 'dazed') || far > HUSHED && has(ctx, o.key, 'hushed') || cowed(ctx, by.key, o.key) || forgot(ctx, by.key, o.key);
  };
  // An AI's mind on somebody (taunt, quit): taunted by them, it has them back in it; made to forget them, it is taunted by them no more.
  // It forgets nobody it isn't after, and a player goes for whom they like.
  function turned(ctx:Context, c:Actor, how:'taunt' | 'quit', seconds:number, by:string, quiet:boolean) {
    const whom = how === 'taunt' ? by : h.after(ctx, c), is = how === 'taunt' ? 'taunted' : 'forgetful';
    if (!whom || whom === c.key || !h.minds(ctx, c) || spared(ctx, c.key, is)) return;
    const other = conditionOf(ctx, c.key, how === 'taunt' ? 'forgetful' : 'taunted');
    if (other?.by === whom) over(ctx, other);
    put(ctx, c, is, seconds, whom, quiet);
  }
  /** How long it takes over that, with what is on it. */
  const paced = (ctx:Context, key:string, micros:bigint) => {
    const by = micros ? (has(ctx, key, 'clumsy') ? CLUMSY : 1) * (has(ctx, key, 'hasty') ? HASTY : 1) : 1;
    return by === 1 ? micros : BigInt(Math.round(Number(micros) * by));
  };
  /** How many more bodies its weapon's hits pass through, and how much wider it swings. */
  const deeper = (ctx:Context, key:string) => has(ctx, key, 'piercing') ? PIERCING : 0;
  const wider = (ctx:Context, key:string) => has(ctx, key, 'sweeping') ? SWEEPING : 0;
  /** What becomes of a foe's shot that is about to hit it: '' that it does. */
  function turns(ctx:Context, key:string):'' | 'stops' | 'back' {
    const back = conditionOf(ctx, key, 'mirrored'), row = back ?? conditionOf(ctx, key, 'arrowproof');
    if (row) counts(ctx, row);
    return back ? 'back' : row ? 'stops' : '';
  }

  // ---- Charges ----
  // Kept under the item and under its holder with the item's kind; the later one counts.
  const chargeIds = (owner:string, item:bigint, e:Entry) =>
    ['item:' + item, own(owner, isArtifact(e) && e.shares ? 'shares:' + e.shares : e.id)];
  const fullOf = (ctx:Reading, owner:string, item:bigint, e:Entry) => !Number(ctx.db.usableCharge.count()) ? 0n
    : chargeIds(owner, item, e).reduce((full, id) => { const at = ctx.db.usableCharge.id.find(id)?.full ?? 0n; return at > full ? at : full; }, 0n);
  const charges = (ctx:Context, owner:string, item:bigint, e:Entry) => chargesLeft(chargingOf(e), fullOf(ctx, owner, item, e), nowOf(ctx));
  function spend(ctx:Context, c:Actor, item:bigint, e:Entry) {
    const owner = h.carrierOf(c), now = nowOf(ctx), full = spent(chargingOf(e), fullOf(ctx, owner, item, e), now, sooner(ctx, c, e));
    for (const old of [...ctx.db.usableCharge.iter()]) if (old.full <= now) ctx.db.usableCharge.id.delete(old.id);
    for (const [i, id] of chargeIds(owner, item, e).entries()) {
      const row = {id, full, owner:i ? owner : ''};
      if (ctx.db.usableCharge.id.find(id)) ctx.db.usableCharge.id.update(row); else ctx.db.usableCharge.insert(row);
    }
  }

  // By what part of its time a charge of that is back sooner, for what they wear.
  const sooner = (ctx:Context, c:Actor, e:Entry) => isArtifact(e) || !recharging ? 0 : Math.min(0.5, wearing(ctx, c).filter(w => w.e.if === undefined || holds(ctx, c, w.e.if as Test))
    .flatMap(w => w.e.while ?? []).reduce((n, p) => n + (p.do === 'recharge' && p.what === e.kind ? p.by : 0), 0));
  /** The waits a refund makes shorter, and by how much: of the very item that was thrown, if whoever threw it still has it where
   * they threw it from, and of no other like it; or of all in its quick slots. */
  function owed(ctx:Context, c:Actor, p:Part, thrown?:Thrown):{id:string, less:bigint}[] {
    const now = nowOf(ctx), owner = h.carrierOf(c), out = new Map<string, bigint>();
    for (const it of h.carried(ctx, c)) {
      const e = usable(it.def);
      if (!e || (p.what === 'this' ? it.id !== thrown?.item || it.slot !== thrown.slot : !quick.has(it.slot))) continue;
      for (const id of chargeIds(owner, it.id, e)) if ((ctx.db.usableCharge.id.find(id)?.full ?? 0n) > now)
        out.set(id, p.what === 'this' ? microsOf(p.seconds!) : BigInt(p.charges!) * chargingOf(e).every);
    }
    return [...out].map(([id, less]) => ({id, less}));
  }

  // ---- What an entry does ----
  // Whether what is for foes takes on that one: whom a shot of its user may hit.
  const against = (ctx:Context, by:Side, c:Actor, feud:Feud) => (mayShoot(by, c, feud) || mayRave(by, c) && raves(ctx, by.key)) && !cowed(ctx, by.key, c.key);
  const reached = (ctx:Context, by:Side, c:Actor, who:Who, feud:Feud) => c.health > 0 && (c.kind !== 'ridable' || who === 'foes') &&
    (who === 'all' || (who === 'self' ? c.key === by.key : who === 'foes' ? against(ctx, by, c, feud) : maySupport(by, c, feud) && !(who === 'others' && c.key === by.key)));
  function near(ctx:Context, by:Side, roomId:string, world:World, at:Vec, radius:number, who:Who):string[] {
    const feud = h.feudIn(ctx, roomId);
    return [...h.charactersIn(ctx, roomId)].filter(c => reached(ctx, by, c, who, feud) &&
      inBurst(at, radius, h.targetOf(world, c), world.solid)).map(c => c.key);
  }
  type Thrown = {item:bigint, slot:string};
  // The way its user looked at one use of what takes them that way (heads). What that use leaves to be done later keeps it, each its
  // own, so that another use meanwhile, any way or none, changes nothing for it.
  type Way = {ax:number, az:number};
  type Caster = Side & {way?:Way};
  type Kept = 'waiting' | 'spark' | 'trap' | 'field' | 'coat';
  function keeps(ctx:Context, what:Kept, of:bigint, way?:Way) {
    const id = what + of;
    if (ctx.db.heading.id.find(id)) ctx.db.heading.id.delete(id);
    if (way) ctx.db.heading.insert({id, ...way});
  }
  const kept = (ctx:Context, what:Kept, of:bigint):Way | undefined => { const row = ctx.db.heading.id.find(what + of); return row ? {ax:row.ax, az:row.az} : undefined; };
  /** It is no more, nor the way it kept: that is given back. */
  function drops(ctx:Context, what:'waiting' | 'trap' | 'field', of:bigint) {
    const way = kept(ctx, what, of), tie = what === 'field' ? ctx.db.field.id.find(of) : undefined;
    ctx.db[what].id.delete(of);
    if (way) ctx.db.heading.id.delete(what + of);
    if (tie?.kind === 'tether') looses(ctx, tie);
    return way;
  }
  const wipes = (ctx:Context, item:bigint) => { ctx.db.coat.item.delete(item); ctx.db.heading.id.delete('coat' + item); };
  /** What the interpreter (effects.ts) works with, for one use. Everybody is looked up again at each part.
   * first: true once a use, for what it does to its user. fresh: of a throw that reaches nobody twice. thrown: the item, for an artifact that answers a throw. */
  function handsFor(ctx:Context, by:Caster, roomId:string, world:World, weapon:string, quiet = false, steady = false, first = once(), fresh?:Hands<string>['fresh'], thrown?:Thrown):Hands<string> {
    const here = (key:string) => { const c = h.characterOf(ctx, key); return c?.roomId === roomId ? c : undefined; };
    const alive = (key:string) => { const c = here(key); return c?.health ? c : undefined; };
    // The way the user looked at that very use (kept), and for anybody else away from there.
    const wayOf = (key:string, from:Vec) => {
      const me = key === by.key ? by.way : undefined, c = me ? undefined : here(key), at = c && spot(c);
      return {x:me ? me.ax : at ? at.x - from.x : 0, z:me ? me.az : at ? at.z - from.z : 0};
    };
    return {
      fresh,
      harm(key, n, impact, from) { const c = alive(key); if (c) h.hit(ctx, c, n, {who:by.key, impact, cause:'shot', weapon, from:{x:from.x, z:from.z}, quiet, steady:steady && !impact}); },
      mend(key, n) { const c = alive(key), to = c && mended(ctx, c, n); if (c && to !== undefined) { h.saveHealth(ctx, c, to); if (!quiet && !steady) gave(ctx, by.key, c); } },
      put(key, is, seconds) { const c = alive(key); if (c) put(ctx, c, is, seconds, by.key, quiet); },
      turn(key, how, seconds) { const c = alive(key); if (c) turned(ctx, c, how, seconds, by.key, quiet); },
      end(key, bad) { endAll(ctx, key, is => CONDITIONS[is]?.bad === bad && !CONDITIONS[is].held); },
      veil(key, part) { const c = alive(key); if (c && c.kind !== 'ridable') { h.veil(ctx, by, c, part); h.wake(ctx); } },
      is(key, test) { const c = alive(key); return !!c && holds(ctx, c, test, by.key); },
      uses(key, is) { const row = conditionOf(ctx, key, is); if (row) over(ctx, row); },
      lay(part, at) { if (part.do === 'fog' || part.do === 'lamp') { hangs(ctx, by, roomId, world, weapon, part, at); return; } const id = h.lay(ctx, by, roomId, part, at); if (id !== undefined) { ctx.db.spark.insert({id, def:weapon}); keeps(ctx, 'spark', id, by.way); } },
      raise:(part, at) => { if (by.way) h.raised.up(ctx, by, roomId, weapon, part, at, by.way); },
      decoy:(part, at) => h.drawn.up(ctx, by, roomId, part, at, by.way),
      noise:(part, at) => h.drawn.noise(ctx, by, roomId, part, at),
      call:(part, at) => h.called.up(ctx, by, roomId, part, at),
      breach:(at, n, radius) => h.breach(ctx, by, roomId, at, n, radius),
      near(at, radius, who, most) {
        const all = near(ctx, by, roomId, world, at, radius, who);
        return !most ? all : all.flatMap(key => {
          const c = here(key), t = c && h.targetOf(world, c);
          return t && able(ctx, by, world, most.then!, c, undefined, who) ? [{key, away:Math.hypot(t.x - at.x, t.z - at.z)}] : [];
        }).sort((a, b) => a.away - b.away || (a.key < b.key ? -1 : 1)).map(o => o.key);
      },
      user() { const c = alive(by.key); return c && first() ? c.key : undefined; },
      later(key, part, from, who) { const c = alive(key); if (c && c.kind !== 'ridable') waits(ctx, by, c, weapon, part, from, who); },
      steal(key) {
        const c = alive(key), me = alive(by.key), row = c && me && having(ctx, key, false)[0];
        if (row) { over(ctx, row); passOn(ctx, row, me, by.key, quiet); }
      },
      hand(key) {
        const c = alive(key), me = here(by.key);
        if (c && me && c.kind !== 'ridable') for (const row of having(ctx, me.key, true)) if (!spared(ctx, key, row.is)) { over(ctx, row); passOn(ctx, row, c, by.key, quiet); }
      },
      spread(key, radius) {
        const c = here(key), rows = c ? having(ctx, key, true) : [];
        const round = rows.length ? near(ctx, by, roomId, world, middle(world, c!), radius, 'foes').filter(k => k !== key) : [];
        for (const k of fresh ? fresh(round) : round) for (const row of rows) { const o = alive(k); if (o) passOn(ctx, row, o, by.key, quiet); }
      },
      pull(key, cells, to) { if (alive(key)) h.pull(ctx, key, to, cells, {who:by.key, impact:0, cause:'shot', weapon, from:{x:to.x, z:to.z}, quiet}); },
      lift(key, speed) { if (alive(key)) h.lift(ctx, key, speed, by.key); },
      blink(key, cells, from) { if (alive(key)) { h.place.blink(ctx, key, wayOf(key, from), cells, by.key); skips(ctx, key); } },
      scatter(key, cells) { if (alive(key)) { h.place.scatter(ctx, key, cells, by.key); skips(ctx, key); } },
      swap(key) { if (alive(key) && alive(by.key)) { h.place.swap(ctx, key, by.key); skips(ctx, key); skips(ctx, by.key); } },
      fetch(key) { const me = alive(by.key); if (me && alive(key)) { h.place.fetch(ctx, key, by.key, me); skips(ctx, key); } },
      leap(key, {up, out}, from) {
        // On its own feet it leaps no better than it jumps.
        if (alive(key) && (key !== by.key || !has(ctx, key, 'rooted') && !has(ctx, key, 'grounded'))) h.place.leap(ctx, key, up!, out!, wayOf(key, from), by.key);
      },
      hook(at) { if (alive(by.key) && !has(ctx, by.key, 'rooted') && !has(ctx, by.key, 'grounded')) h.place.haul(ctx, by.key, at, by.key); },
      mark(key, part, who) {
        const c = alive(key);
        if (c && markOf(ctx, key, by.key, part)) return false;
        if (c?.body && c.kind !== 'ridable') waits(ctx, by, c, weapon, part, c.body, who);
        return true;
      },
      back(key, part) { const row = markOf(ctx, key, by.key, part); if (row) { drops(ctx, 'waiting', row.id); returns(ctx, row); } },
      refund(key, part) {
        const c = alive(key), now = nowOf(ctx);
        if (c) for (const {id, less} of owed(ctx, c, part, thrown)) { const row = ctx.db.usableCharge.id.find(id)!; ctx.db.usableCharge.id.update({...row, full:row.full - less > now ? row.full - less : now}); }
      },
      where(key) { const c = here(key); return c && middle(world, c); },
    };
  }
  // ---- What waits on somebody ----
  // after: until its time is over. fell: until they go down, or its time is over.
  const waitingOn = (ctx:Context, key:string) => Number(ctx.db.waiting.count()) ? [...ctx.db.waiting.iter()].filter(r => r.key === key).sort((a, b) => a.id < b.id ? -1 : 1) : [];
  const partOf = (r:{def:string, part:number}) => everyPart(entries.get(r.def)?.does ?? [])[r.part] as Part | undefined;
  function waits(ctx:Context, by:Caster, c:Actor, def:string, p:Part, {x, y, z}:Vec, who:Who) {
    const part = everyPart(entries.get(def)?.does ?? []).indexOf(p), fell = p.do === 'fell';
    if (part < 0) return;
    const old = fell ? waitingOn(ctx, c.key).find(r => r.fell && r.by === by.key && r.def === def && r.part === part) : undefined;
    const row = {id:old?.id ?? 0n, roomId:c.roomId, key:c.key, by:by.key, faction:by.faction, sparing:by.sparing, def, part, who:who as string, fell, at:nowOf(ctx) + microsOf(p.seconds!), x, y, z};
    if (old) ctx.db.waiting.id.update(row);
    keeps(ctx, 'waiting', old?.id ?? ctx.db.waiting.insert(row).id, by.way);
    h.wake(ctx);
  }
  const markOf = (ctx:Context, key:string, by:string, p:Part) => waitingOn(ctx, key).find(r => r.by === by && partOf(r) === p);
  /** Back where an anchor holds it. */
  function returns(ctx:Context, {key, roomId, by, x, y, z}:{key:string, roomId:string, by:string} & Vec) {
    if (h.characterOf(ctx, key)?.roomId !== roomId) return;
    h.place.back(ctx, key, {x, y, z}, by);
    skips(ctx, key);
  }
  // It was put somewhere else: nobody bleeds for the way between.
  function skips(ctx:Context, key:string) {
    const was = ctx.db.trail.key.find(key), c = was && h.characterOf(ctx, key);
    if (c) trails(ctx, c, was.cells);
  }
  function happens(ctx:Context, row:NonNullable<ReturnType<Context['db']['waiting']['id']['find']>>, world:World, way?:Way) {
    const e = entries.get(row.def), p = partOf(row), {by:key, faction, sparing, roomId, x, y, z} = row;
    if (e && p?.do === 'anchor') returns(ctx, row);
    else if (e && p?.then) wholly(handsFor(ctx, {key, faction, sparing, way}, roomId, world, e.id, isArtifact(e)), p.then, row.key, {x, y, z}, row.who as Who);
  }
  const middle = (world:World, c:Actor):Vec => { const t = h.targetOf(world, c); return {x:t.x, y:t.y + t.height/2, z:t.z}; };
  // What its health would be after mending, undefined when there is nothing to mend.
  function mended(ctx:Context, c:Actor, n:number):number | undefined {
    const whole = h.wholeOf(ctx, c);
    return whole !== undefined && c.health > 0 && c.health < whole && !unmendable(ctx, c.key) ? Math.min(whole, c.health + n) : undefined;
  }
  /** Whether nothing gives it health now. */
  const unmendable = (ctx:Context, key:string) => has(ctx, key, 'withered') || lingers(ctx, key);
  // Whether any of it would do something to that one, or round there. What absorbs or lingers does so where that is asked (absorbs, falls).
  function able(ctx:Context, by:Side, world:World, does:readonly Part[], c:Actor, other?:Actor, who:Who = 'foes', thrown?:Thrown):boolean {
    return does.some(p => p.do === 'harm' || p.do === 'push' ? true
      : p.do === 'mend' ? mended(ctx, c, p.n!) !== undefined
      : p.do === 'has' ? !spared(ctx, c.key, p.is!)
      : p.do === 'taunt' ? h.minds(ctx, c) && first(ctx, c.key) !== by.key && !spared(ctx, c.key, 'taunted')
      : p.do === 'quit' ? h.minds(ctx, c) && !!h.after(ctx, c) && !spared(ctx, c.key, 'forgetful')
      : p.do === 'cleanse' || p.do === 'strip' ? ails(ctx, c.key, p.do === 'cleanse')
      : p.do === 'burst' ? near(ctx, by, c.roomId, world, middle(world, c), p.radius!, within(p, who)).some(key => {
        const b = h.characterOf(ctx, key); return !!b && able(ctx, by, world, p.then!, b, undefined, within(p, who)); })
      : p.do === 'other' ? !!other?.health && able(ctx, by, world, p.then!, other, undefined, within(p, who))
      : p.do === 'when' ? holds(ctx, c, p.if!, by.key) && able(ctx, by, world, p.then!, c, other, within(p, who), thrown)
      : p.do === 'refund' ? owed(ctx, c, p, thrown).length > 0
      : p.do === 'veil' ? !ctx.db.veil.key.find(c.key)
      : p.do === 'swap' || p.do === 'fetch' ? c.key !== by.key
      : p.do === 'steal' ? ails(ctx, c.key, false)
      : p.do === 'hand' ? ails(ctx, by.key, true)
      : p.do === 'spread' ? ails(ctx, c.key, true)
      : p.do === 'fell' ? !waitingOn(ctx, c.key).some(r => r.fell && r.by === by.key && partOf(r) === p)
      : p.do === 'user' || p.do === 'after' || p.do === 'pull' || p.do === 'lift' || p.do === 'blink' || p.do === 'scatter' || p.do === 'anchor' || p.do === 'leap' || p.do === 'zone' || p.do === 'halo' || p.do === 'reveal' || p.do === 'fog' || p.do === 'lamp' || p.do === 'breach' || p.do === 'raise' || p.do === 'decoy' || p.do === 'noise' || p.do === 'call' || p.do === 'revive');
  }
  // Whether somebody who is unseen gives themselves away with it.
  const strikes = (e:Usable) => e.form.kind !== 'coat' && !e.does.every(p => p.do === 'decoy' || p.do === 'noise' || p.do === 'call' || p.do === 'fog' || p.do === 'lamp') && (e.form.who === 'foes' || e.form.who === 'all' || everyPart(e.does).some(p => p.do === 'harm' || p.do === 'push' || p.do === 'breach'));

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
    if (e.form.kind === 'coat' && !h.weapon(ctx, c)) return 'weapon';
    if (!charges(ctx, h.carrierOf(c), item, e)) return 'empty';
    if (nowOf(ctx) < c.readyAt || h.winded(ctx, c.key)) return 'busy';
    return '';
  }
  function show(ctx:Context, c:Actor, item:bigint, slot:string, e:Entry, phase:'cast' | 'use' | 'broken' | 'trigger') {
    const id = phase === 'trigger' ? c.key + '!' : c.key, old = ctx.db.used.id.find(id), {x, z} = spot(c);
    const again = !!old && (phase === 'broken' || phase === 'use' && old.phase === 'cast');
    const row = {id, key:c.key, roomId:c.roomId, seq:again ? old.seq : ((old?.seq ?? 0) + 1)>>>0, item, slot, def:e.id, motion:isArtifact(e) ? '' : motionOf(e), phase,
      castMicros:isArtifact(e) ? 0n : paced(ctx, c.key, microsOf(e.cast)), recoverMicros:isArtifact(e) ? 0n : paced(ctx, c.key, microsOf(e.recover)), x, y:c.body?.y ?? 0, z};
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
    if (h.pending(ctx, c.key) || (aims(e.form) || faces(e)) && (!c.body || !aimOf(ax, ay, az)) || faces(e) && !ax && !az) return 'busy';
    if (e.form.kind === 'trap' && !layAt(ctx, c, scene.world) || !fits(ctx, c, e, {ax, ay, az}, scene.world)) return 'place';
    if (strikes(e)) h.unveil(ctx, c.key);
    ctx.db.casting.key.delete(c.key);
    ctx.db.casting.insert({key:c.key, roomId:c.roomId, item:it.id, def:it.def, slot:it.slot, ax, ay, az});
    const primed = e.kind === 'scroll' && e.cast ? conditionOf(ctx, c.key, 'primed') : undefined;
    show(ctx, c, it.id, it.slot, e, e.cast && !primed ? 'cast' : 'use');
    if (e.cast && !primed) h.winds(ctx, c, it.def, paced(ctx, c.key, microsOf(e.cast)));
    else goes(ctx, c.key, scene.world, primed);
    return '';
  }
  /** Whether there is room for what it raises, calls, or for the likeness it leaves, if any, where it would. A thrown one takes its chances. */
  function fits(ctx:Context, c:Actor, e:Usable, {ax, ay, az}:Aim, world:World):boolean {
    const part = raising(e), at = () => aground(e.form) ? looked(ctx, c, c, e.form, aimOf(ax, ay, az)!, world) : middle(world, c);
    return (!part || h.raised.fits(ctx, c.roomId, part, at(), {ax, az})) && (!calling(e) || h.called.fits(ctx, c.roomId, at())) && (!doubling(e) || flies(e.form) || h.drawn.fits(ctx, c.roomId, at(), faces(e) ? {x:ax, z:az} : undefined));
  }
  /** The cast is over (strikeDue). False: it can't go off as it stands now, so it is to be dropped. */
  function goes(ctx:Context, key:string, seen?:World, primed?:{id:string, is:string, left:number}):boolean {
    const cast = ctx.db.casting.key.find(key), c = h.characterOf(ctx, key), e = cast && usable(cast.def);
    const it = cast && c ? h.carried(ctx, c).find(i => i.id === cast.item) : undefined;
    if (!cast || !c || !e || it?.slot !== cast.slot || it.def !== cast.def || c.roomId !== cast.roomId || refuses(ctx, c, e, cast.item)) return false;
    const world = seen ?? h.worldOf(ctx, c.roomId), {form:f, does} = e, at = f.kind === 'trap' ? layAt(ctx, c, world) : undefined;
    if (f.kind === 'trap' && !at || !fits(ctx, c, e, cast, world)) return false;
    const now = nowOf(ctx), way = faces(e) ? {ax:cast.ax, az:cast.az} : undefined, side:Caster = {key, faction:c.faction, sparing:c.sparing, way};
    ctx.db.casting.key.delete(key);
    if (primed) counts(ctx, primed);
    spend(ctx, c, cast.item, e);
    show(ctx, c, cast.item, cast.slot, e, 'use');
    h.delay(ctx, c, now + paced(ctx, key, microsOf(e.recover)));
    if (flies(f)) {
      sends(ctx, c, e, cast, world);
      if (f.kind === 'volley') {
        ctx.db.barrage.insert({id:0n, roomId:c.roomId, key, def:e.id, item:cast.item, slot:cast.slot, ax:cast.ax, ay:cast.ay, az:cast.az, left:f.count! - 1, at:now + VOLLEY_GAP});
        h.wake(ctx);
      }
    } else if (at) lays(ctx, side, c.roomId, e, at);
    else if (aground(f) || f.kind === 'aura') opens(ctx, side, c, e, cast, world);
    else if (f.kind === 'tether') ties(ctx, side, c, e, cast, world);
    else if (f.kind === 'coat') {
      const row = {item:h.weapon(ctx, c)!.id, key, def:e.id, left:f.hits!};
      if (ctx.db.coat.item.find(row.item)) ctx.db.coat.item.update(row); else ctx.db.coat.insert(row);
      keeps(ctx, 'coat', row.item, way);
    } else if (f.kind === 'touch' || f.kind === 'cone') {
      const on = handsFor(ctx, side, c.roomId, world, e.id), from = middle(world, c), who = f.who!, direct = onBodies(does);
      const met = ahead(ctx, c, e, cast, world);
      for (const b of met) reach(on, does, b, from, who);
      // Round the one it touched; what a cone does round there it does round its user.
      const there = f.kind === 'cone' ? from : met.length ? on.where(met[0]) : undefined;
      if (there) land(on, does, there, who, b => direct && met.includes(b));
    } else {
      const on = handsFor(ctx, side, c.roomId, world, e.id), from = middle(world, c), who = f.who ?? (f.kind === 'self' ? 'self' : 'foes');
      for (const b of f.kind === 'self' ? [key] : near(ctx, side, c.roomId, world, from, f.radius!, who)) reach(on, does, b, from, roundOf(e));
      land(on, does, from, roundOf(e));
    }
    if (e.kind === 'potion' || e.kind === 'scroll') event(ctx, key, e.kind === 'potion' ? 'drank' : 'usedScroll');
    return true;
  }
  /** Whom a touch or a cone reaches with that aim, the nearest first: of a touch only that one,
   * and of friends only those it would do something for. */
  function ahead(ctx:Context, c:Actor, {form:f, does}:Usable, {ax, az}:{ax:number, az:number}, world:World):string[] {
    const from = middle(world, c), side:Side = {key:c.key, faction:c.faction, sparing:c.sparing}, who = f.who!, touch = f.kind === 'touch';
    const met = near(ctx, side, c.roomId, world, from, f.reach!, who).flatMap(key => {
      const o = key === c.key ? undefined : h.characterOf(ctx, key), t = o && h.targetOf(world, o);
      if (!t || !inFront(from.x, from.z, ax, az, t.x, t.z, Infinity, touch ? TOUCH_ARC : f.arc! / 2) || who === 'friends' && !able(ctx, side, world, does, o!, undefined, who)) return [];
      return [{key, away:Math.hypot(t.x - from.x, t.z - from.z) - t.radius}];
    }).sort((a, b) => a.away - b.away || (a.key < b.key ? -1 : 1)).map(o => o.key);
    return touch ? met.slice(0, 1) : met;
  }
  /** What it sends that way, from where that one is now. */
  function sends(ctx:Context, c:Actor, e:Usable, {item, slot, ax, ay, az}:Aim & {item:bigint, slot:string}, world:World) {
    const {form:f} = e, shot = {kind:lookOf(e), speed:f.speed!, range:f.range!, gravity:f.gravity ?? 0, pierce:f.through ?? 0};
    // One that comes back stops for nobody (full).
    if (f.kind === 'returning') shot.pierce++;
    const ids = fanned(aimOf(ax, ay, az)!, f).map(way => h.fire(ctx, c, world, way, shot));
    for (const id of ids) {
      ctx.db.spark.insert({id, def:e.id});
      keeps(ctx, 'spark', id, faces(e) ? {ax, az} : undefined);
      if (e.kind === 'throwable') ctx.db.thrownItem.insert({id, item, slot});
      if (f.once) ctx.db.volley.insert({id, first:ids[0], met:''});
      const kind = f.kind === 'returning' ? 'out' : f.kind === 'chain' || f.kind === 'seeker' ? f.kind : f.bounces ? 'bounces' : f.sticks ? 'sticks' : '';
      if (kind) ctx.db.course.insert({id, kind, turns:f.kind === 'chain' ? f.count! : f.bounces ?? 0, on:'', x:0, y:0, z:0, met:'', until:nowOf(ctx) + microsOf(GIVEN_UP * f.range! / f.speed!)});
    }
  }
  /** The next of a volley, from wherever its user is by now: one who is down, thrown, asleep or gone sends no more. */
  function follows(ctx:Context, id:bigint, worldOf:(roomId:string)=>World) {
    const row = ctx.db.barrage.id.find(id), e = row && usable(row.def), c = row && h.characterOf(ctx, row.key);
    if (!row) return;
    const on = !!e && !!c?.body && c.health > 0 && c.roomId === row.roomId && !h.reacting(ctx, c.key) && !has(ctx, c.key, 'asleep');
    if (on) sends(ctx, c, e, row, worldOf(row.roomId));
    if (on && row.left > 1) ctx.db.barrage.id.update({...row, left:row.left - 1, at:row.at + VOLLEY_GAP}); else ctx.db.barrage.id.delete(id);
  }
  // Which way each bolt goes: level across that aim, from one end of the arc to the other.
  const fanned = (aim:Vec, {kind, count = 1, arc = 0}:Usable['form']):Vec[] => kind !== 'fan' ? [aim] : Array.from({length:count}, (_, i) => {
    const turn = (i / (count - 1) - 0.5) * arc * Math.PI / 180, cos = Math.cos(turn), sin = Math.sin(turn);
    return {x:aim.x*cos + aim.z*sin, y:aim.y, z:aim.z*cos - aim.x*sin};
  });
  /** A weapon's hit landed on somebody, from there: what is on that weapon does its part, a hit fewer now.
   * Only what whoever struck put there: another's, who has the weapon by now, is not theirs to use up. */
  function oiled(ctx:Context, by:Actor, item:bigint, key:string, from:Vec, world:World) {
    const row = ctx.db.coat.item.find(item), e = row && usable(row.def);
    if (row?.key !== by.key) return;
    const way = kept(ctx, 'coat', item);
    if (!e || row.left <= 1) wipes(ctx, item); else ctx.db.coat.item.update({...row, left:row.left - 1});
    if (e) wholly(handsFor(ctx, {key:by.key, faction:by.faction, sparing:by.sparing, way}, by.roomId, world, e.id, true), e.does, key, from, 'foes');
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
    const ready = nowOf(ctx) + paced(ctx, key, microsOf(e.recover));
    if (c.health && (c.readyAt <= due || c.readyAt < ready)) h.delay(ctx, c, ready);
  }

  // ---- Shots ----
  /** A shot that one of these sent (index.ts sparkKind): whom it meets, what it does to one, and where it ends. */
  function flying(ctx:Context, id:bigint, roomId:string, side:Side, world:World, struck:ReadonlySet<string>, nameOf:(key:string)=>string) {
    const row = ctx.db.spark.id.find(id), e = row && usable(row.def);
    if (!e) return undefined;
    const course = ctx.db.course.id.find(id) ?? undefined, before = course?.met ? course.met.split(' ') : [];
    const by:Caster = {...side, way:kept(ctx, 'spark', id)}, met = new Set([...struck, ...before]), feud = h.feudIn(ctx, roomId), {does} = e, kind = e.form.who!;
    // Of a throw that reaches nobody twice, whom any of its shots has reached so far, by a hit or by
    // what goes off round one: the others go past them and leave them out.
    const volley = ctx.db.volley.id.find(id), had = new Set(volley?.met.split(' '));
    const fresh = !volley ? undefined : (keys:readonly string[]) => {
      const more = [...new Set(keys)].filter(key => !had.has(nameOf(key)));
      for (const key of more) had.add(nameOf(key));
      if (more.length) for (const row of [...ctx.db.volley.iter()]) if (row.first === volley.first) ctx.db.volley.id.update({...row, met:[...had].join(' ').trim()});
      return more;
    };
    // Whether it did something to its user yet is kept: this is built anew at every step of its way.
    const on = handsFor(ctx, by, roomId, world, e.id, false, false, () => { if (ctx.db.sparkUser.id.find(id)) return false; ctx.db.sparkUser.insert({id}); return true; }, fresh);
    const direct = onBodies(does), first = touches(does);
    const rests = course?.kind === 'stuck', past = new Set(before);
    const targets = rests ? [] : [...h.charactersIn(ctx, roomId)].filter(c => c.health > 0 && !had.has(nameOf(c.key)) && !past.has(nameOf(c.key)) && (kind === 'foes' ? against(ctx, by, c, feud)
      : mayMend(by, c, feud) && (!direct || able(ctx, by, world, does, c, undefined, 'friends')))).map(c => h.targetOf(world, c));
    const ends = (p:Vec) => {
      // One that sticks has done nothing yet to whom it is on: that comes now, if they are still there for it.
      const c = rests && course!.on ? h.characterOf(ctx, course!.on) : undefined;
      if (direct && c?.health && c.roomId === roomId && (kind === 'foes' ? against(ctx, by, c, feud) : mayMend(by, c, feud))) reach(on, does, c.key, p, kind);
      land(on, does, p, kind, key => first && met.has(nameOf(key)));
    };
    return {targets, foes:kind === 'foes', rests, ends,
      /** Whether it goes past whomever else it meets on this way out, or back. */
      full:(place:number) => e.form.kind === 'returning' && place + before.length > (e.form.through ?? 0),
      stops(now:Going, how:'hit' | 'wall' | 'spent', hit:string) { if (course) halts(ctx, course, e, by, world, now, how, hit, ends, nameOf); else ends(now.at); },
      flew:course && course.kind !== 'out' && course.kind !== 'bounces' && course.kind !== 'sticks'
        ? (now:Going, from:Vec, flown:number, struck:string) => steers(ctx, course, e, by, roomId, world, now, from, flown, struck, targets) : undefined,
      meets(key:string, from:Vec) {
        const was = kind === 'foes' && e.kind === 'throwable' ? h.characterOf(ctx, key) : undefined;
        met.add(nameOf(key));
        // With nothing for whoever it hits, what goes off there is what reaches them.
        if (first) fresh?.([key]);
        if (direct && course?.kind !== 'sticks') reach(on, does, key, from, kind);
        if (was && was.kind !== 'ridable') event(ctx, by.key, 'thrownHit', was, undefined, ctx.db.thrownItem.id.find(id) ?? undefined);
      }};
  }

  // ---- Shots that turn ----
  type Course = NonNullable<ReturnType<Context['db']['course']['id']['find']>>;
  // The next leg of its way, and what it still has to do after that.
  function on(ctx:Context, course:Course, leg:Going, more:Partial<Course> = {}, stays = false) {
    const id = h.leg(ctx, course.id, leg, stays);
    ctx.db.course.id.delete(course.id);
    ctx.db.course.insert({...course, ...more, id});
  }
  // Whom it goes for by itself, of those it may meet: a foe or somebody hostile, or an ally, and not whoever else a shot
  // may hit or a neutral player it would help; never a mount, and nobody unseen.
  const seeks = (ctx:Context, by:Side, c:Actor, who:Who, feud:Feud) => c.health > 0 && c.kind !== 'ridable' && !ctx.db.veil.key.find(c.key) &&
    (who === 'friends' ? !c.hollow && relation(by, c, feud) === 'ally' : relation(by, c, feud) === 'foe' || c.stance === 'hostile');
  function sought(ctx:Context, by:Side, e:Usable, roomId:string, world:World, at:Vec, within:number, targets:readonly Target[], v?:Vec):Target | undefined {
    const feud = h.feudIn(ctx, roomId), fogs = e.form.who === 'friends' ? [] : fogsIn(ctx, roomId);
    return targets.flatMap(t => {
      const c = h.characterOf(ctx, t.key), to = {x:t.x - at.x, y:t.y + t.height/2 - at.y, z:t.z - at.z}, off = v && e.form.seeks ? apart(v, to) : 0;
      return c && seeks(ctx, by, c, e.form.who!, feud) && !fogged(fogs, at, t) && off <= SEES && inBurst(at, within, t, world.solid)
        ? [{t, off, away:Math.hypot(to.x, to.y, to.z)}] : [];
    }).sort((a, b) => a.off - b.off || a.away - b.away || (a.t.key < b.t.key ? -1 : 1))[0]?.t;
  }
  const between = (at:Vec, t:Target):Vec => ({x:t.x - at.x, y:t.y + t.height/2 - at.y, z:t.z - at.z});
  /** One of them stopped there: where it ends, or turns. hit: whom it stopped at. */
  function halts(ctx:Context, course:Course, e:Usable, by:Caster, world:World, now:Going, how:'hit' | 'wall' | 'spent', hit:string, ends:(p:Vec)=>void, nameOf:(key:string)=>string) {
    const {form:f} = e, roomId = ctx.db.projectile.id.find(course.id)!.roomId;
    // On its way back there is nothing more to do where it stops.
    if (course.kind === 'back') return;
    if (course.kind === 'sticks' && how !== 'spent') {
      const c = hit ? h.characterOf(ctx, hit) : undefined, t = c && h.targetOf(world, c);
      on(ctx, course, {at:now.at, v:{x:0, y:0, z:0}, gravity:0, seconds:f.sticks!, pierce:0},
        {kind:'stuck', met:hit && nameOf(hit), ...(t ? {on:hit, x:now.at.x - t.x, y:now.at.y - t.y, z:now.at.z - t.z} : {})});
      return;
    }
    ends(now.at);
    if (course.kind === 'bounces' && how === 'wall' && course.turns > 0 && now.seconds > 0)
      on(ctx, course, {...now, v:bounced(now.v, now.at, world.solid)}, {turns:course.turns - 1});
    else if (course.kind === 'chain' && hit && course.turns > 1) {
      const met = [...course.met ? course.met.split(' ') : [], nameOf(hit)], feud = h.feudIn(ctx, roomId);
      const direct = onBodies(e.does), left = [...h.charactersIn(ctx, roomId)].filter(c => c.health > 0 && !met.includes(nameOf(c.key)) && (f.who === 'foes' ? against(ctx, by, c, feud)
        : mayMend(by, c, feud) && (!direct || able(ctx, by, world, e.does, c, undefined, 'friends')))).map(c => h.targetOf(world, c));
      const next = sought(ctx, by, e, roomId, world, now.at, f.jump!, left);
      if (next) on(ctx, course, {at:now.at, v:toward({x:f.speed!, y:0, z:0}, between(now.at, next)), gravity:0, seconds:(f.jump! + 1) / f.speed!, pierce:0}, {turns:course.turns - 1, met:met.join(' '), on:next.key}, true);
    } else if (course.kind === 'out') {
      const c = h.characterOf(ctx, by.key), t = c?.health && c.roomId === roomId ? h.targetOf(world, c) : undefined, seconds = Number(course.until - nowOf(ctx)) / 1e6;
      if (t && seconds > 0 && passed(middle(world, c!), now.at, now.at) > CAUGHT) on(ctx, course, {...now, v:toward({x:f.speed!, y:0, z:0}, between(now.at, t)), gravity:0, seconds, pierce:(f.through ?? 0) + 1}, {kind:'back', met:''});
    }
  }
  /** One of them is on its way, from there by now: it turns after whom it heads for, or goes with whom it is on. */
  function steers(ctx:Context, course:Course, e:Usable, by:Caster, roomId:string, world:World, now:Going, from:Vec, flown:number, struck:string, targets:readonly Target[]) {
    const {form:f} = e, {at, v} = now;
    const there = (key:string) => { const c = key ? h.characterOf(ctx, key) : undefined; return c?.health && c.roomId === roomId ? h.targetOf(world, c) : undefined; };
    if (course.kind === 'stuck') {
      const t = there(course.on), to = t && {x:t.x + course.x, y:t.y + course.y, z:t.z + course.z};
      if (to && Math.hypot(to.x - at.x, to.y - at.y, to.z - at.z) > 0.05) h.shifts(ctx, course.id, to);
      // Down or gone, it is on nobody any more, and not on them again once they are back.
      if (!t && course.on) ctx.db.course.id.update({...course, on:'', met:''});
      return;
    }
    if (course.kind === 'back') {
      const t = there(by.key);
      // Nobody is there to catch it, or they have it.
      if (!t || passed({x:t.x, y:t.y + t.height/2, z:t.z}, from, at) <= CAUGHT) { h.forget(ctx, course.id); return; }
      if (flown >= TURNS && apart(v, between(at, t)) > STRAIGHT) {
        const met = [...course.met ? course.met.split(' ') : [], ...struck.split(' ').filter(key => key && !key.startsWith(PASSED))];
        on(ctx, course, {...now, v:toward(v, between(at, t))}, {met:met.join(' ')});
      }
      return;
    }
    if (flown < TURNS) return;
    // A seeker keeps to whom it is after, while it sees them; a chain only ever goes to the one.
    const after = course.on ? h.characterOf(ctx, course.on) : undefined, seen = after && seeks(ctx, by, after, f.who!, h.feudIn(ctx, roomId)) ? targets.find(t => t.key === course.on) : undefined, within = f.speed! * now.seconds;
    const to = course.kind === 'chain' ? seen : seen && sought(ctx, by, e, roomId, world, at, Infinity, [seen], v) || sought(ctx, by, e, roomId, world, at, within, targets, v);
    if (to && apart(v, between(at, to)) > STRAIGHT) on(ctx, course, {...now, v:toward(v, between(at, to), f.seeks ? f.seeks * Math.min(flown, 2 * TURNS) : 180)}, {on:to.key});
  }

  /** A shot of these flies back as somebody else's: what it does is theirs now, and the way it takes its user is turned round with it. */
  function turnsBack(ctx:Context, from:bigint, id:bigint) {
    const row = ctx.db.spark.id.find(from), way = kept(ctx, 'spark', from);
    if (row) ctx.db.spark.insert({...row, id});
    keeps(ctx, 'spark', id, way && {ax:0 - way.ax, az:0 - way.az});
  }
  /** That shot, or what it left, is no more. */
  const forgets = (ctx:Context, id:bigint) => { ctx.db.spark.id.delete(id); ctx.db.heading.id.delete('spark' + id); };

  /** A zone one of these left (index.ts leftKind) does what it does once more. Nobody is thrown off what they are doing by it. */
  function pulse(ctx:Context, id:bigint, roomId:string, by:Side, world:World, at:Vec) {
    const row = ctx.db.spark.id.find(id), e = row && entries.get(row.def), left = e && zoneOf(e);
    if (!e || !left) return;
    const {zone, who} = left, on = handsFor(ctx, {...by, way:kept(ctx, 'spark', id)}, roomId, world, e.id, isArtifact(e), true);
    for (const b of near(ctx, by, roomId, world, at, zone.radius!, who)) wholly(on, zone.then!, b, at, who);
  }

  // ---- Rings, strips, and what goes with somebody (spot, line, aura) ----
  type Field = NonNullable<ReturnType<Context['db']['field']['id']['find']>>;
  const fieldsWhere = (ctx:Context, which:(r:Field)=>boolean):Field[] =>
    Number(ctx.db.field.count()) ? [...ctx.db.field.iter()].filter(which).sort((a, b) => a.id < b.id ? -1 : 1) : [];
  // The ties that have them linked: only while one holds does its user take a part of what hits them.
  const links = (ctx:Context, key:string) => fieldsWhere(ctx, r => r.kind === 'tether' && r.met === key && r.until > nowOf(ctx) &&
    everyPart(usable(r.def)?.does ?? []).some(p => p.do === 'has' && p.is === 'linked'));
  /** That tie is no more, and nor is being linked by it: at once, and not when the condition would have run out. Another's that still holds takes over. */
  function looses(ctx:Context, tie:Field) {
    const row = conditionOf(ctx, tie.met, 'linked'), left = row?.by === tie.key ? links(ctx, tie.met) : [];
    if (row?.by !== tie.key || left.some(r => r.key === tie.key)) return;
    if (left.length) ctx.db.condition.id.update({...row, by:left[0].key}); else over(ctx, row);
  }
  // The floor where it looks: under the first one in the way that it is for, before a wall, or as far as it goes.
  function looked(ctx:Context, by:Side, c:Actor, {who, range}:Usable['form'], aim:Vec, world:World):Vec {
    const feud = h.feudIn(ctx, c.roomId), from = h.from(c, world, aim), v = {x:aim.x*range!, y:aim.y*range!, z:aim.z*range!};
    const others = [...h.charactersIn(ctx, c.roomId)].filter(o => o.key !== c.key && o.kind !== 'ridable' && reached(ctx, by, o, who!, feud)).map(o => h.targetOf(world, o));
    const {hits, stop = 1, reason} = fly(from, v, 0, 0, 1, 1, world.solid, others, new Set(), 1);
    const on = reason === 'target' ? others.find(o => o.key === hits[0].key) : undefined;
    return settle(on ? {x:on.x, y:on.y + 0.5, z:on.z} : reason === 'wall' ? burstPoint(from, v, 0, stop, world.solid) : shotAt(from, v, 0, stop), world.solid);
  }
  function opens(ctx:Context, by:Caster, c:Actor, e:Usable, {ax, ay, az}:Aim, world:World) {
    const {form:f} = e, now = nowOf(ctx), {roomId} = c;
    // One of each at a time, so that nobody stacks them.
    if (f.kind !== 'spot') for (const old of fieldsWhere(ctx, r => r.key === by.key && r.def === e.id)) drops(ctx, 'field', old.id);
    let at = f.kind === 'aura' ? {...spot(c), y:h.targetOf(world, c).y} : looked(ctx, by, c, f, aimOf(ax, ay, az)!, world);
    let dx = 0, dz = 0, length = 0;
    if (f.kind === 'line') {
      // Across the way they look, to either side as far as there is room.
      const flat = Math.hypot(ax, az);
      dx = flat ? az/flat : 1; dz = flat ? 0 - ax/flat : 0;
      const room = [1, -1].map(way => { const v = {x:dx*way*f.length!/2, y:0, z:dz*way*f.length!/2};
        return (fly({...at, y:at.y + 0.5}, v, 0, 0, 1, 1, world.solid, [], new Set(), 1).stop ?? 1) * f.length!/2; });
      const off = (room[0] - room[1])/2;
      length = room[0] + room[1];
      at = {x:at.x + dx*off, y:at.y, z:at.z + dz*off};
    }
    const until = now + microsOf(f.kind === 'spot' ? f.delay! : f.seconds!);
    const {id} = ctx.db.field.insert({id:0n, roomId, kind:f.kind, def:e.id, key:by.key, faction:by.faction, sparing:by.sparing, ...at, dx, dz,
      radius:f.radius ?? STRIP, length, nextAt:f.kind === 'aura' ? now + microsOf(f.every!) : until, until, met:''});
    keeps(ctx, 'field', id, by.way);
    h.wake(ctx);
  }
  /** A cloud or a light on the floor under there, for as long as it lasts: nothing that happens to anybody (fieldTurn). */
  function hangs(ctx:Context, by:Side, roomId:string, world:World, def:string, part:Part, at:Vec) {
    const until = nowOf(ctx) + microsOf(part.seconds!);
    ctx.db.field.insert({id:0n, roomId, kind:part.do, def, key:by.key, faction:by.faction, sparing:by.sparing, ...settle(at, world.solid), dx:0, dz:0, radius:part.radius!, length:0, nextAt:until, until, met:''});
    h.wake(ctx);
  }
  /** Ties its user to whoever is nearest to their aim, and of friends only to one it would do something for. Meeting nobody, it is spent all the same. */
  function ties(ctx:Context, by:Caster, c:Actor, e:Usable, {ax, ay, az}:Aim, world:World) {
    const {form:f, does} = e, from = middle(world, c), aim = aimOf(ax, ay, az)!, now = nowOf(ctx);
    for (const old of fieldsWhere(ctx, r => r.key === by.key && r.def === e.id)) drops(ctx, 'field', old.id);
    const [to] = near(ctx, by, c.roomId, world, from, f.reach!, f.who!).flatMap(key => {
      const o = key === by.key ? undefined : h.characterOf(ctx, key), t = o && h.targetOf(world, o);
      if (!t || !inFront(from.x, from.z, ax, az, t.x, t.z, Infinity, TIE_ARC) || f.who === 'friends' && !able(ctx, by, world, does, o!, undefined, f.who)) return [];
      const x = t.x - from.x, y = t.y + t.height/2 - from.y, z = t.z - from.z;
      return [{key, off:-(x*aim.x + y*aim.y + z*aim.z) / (Math.hypot(x, y, z) || 1)}];
    }).sort((a, b) => a.off - b.off || (a.key < b.key ? -1 : 1));
    if (!to) return;
    const {id} = ctx.db.field.insert({id:0n, roomId:c.roomId, kind:f.kind, def:e.id, key:by.key, faction:by.faction, sparing:by.sparing, ...spot(c), y:h.targetOf(world, c).y, dx:0, dz:0,
      radius:f.reach!, length:0, nextAt:now, until:now + microsOf(f.seconds!), met:to.key});
    keeps(ctx, 'field', id, by.way);
    h.wake(ctx);
    tugs(ctx, ctx.db.field.id.find(id)!, e, world, true);
  }
  /** A tie does its part, if it still holds. */
  function tugs(ctx:Context, row:Field, e:Usable, world:World, first = false) {
    const now = nowOf(ctx), {id, roomId, key, faction, sparing} = row, by:Caster = {key, faction, sparing, way:kept(ctx, 'field', id)}, who = e.form.who!;
    const c = h.characterOf(ctx, key), o = h.characterOf(ctx, row.met), every = e.form.every ?? TIE_EVERY;
    const at = c && middle(world, c), t = o && h.targetOf(world, o);
    if (!at || !t || !c.health || c.roomId !== roomId || o.roomId !== roomId || row.until <= now ||
      !reached(ctx, by, o, who, h.feudIn(ctx, roomId)) ||
      !inBurst(at, Infinity, t, world.solid)) { drops(ctx, 'field', id); return; }
    const base = handsFor(ctx, by, roomId, world, e.id, false, true), on = {...base, put:(b:string, is:string, seconds:number) => base.put(b, is, Math.max(seconds, every + TIE_KEPT))};
    if (!inBurst(at, row.radius + TIE_SLACK, t, world.solid)) {
      // As it breaks, what it does to one who is too far off has its last chance.
      drops(ctx, 'field', id);
      wholly(on, e.does.filter(p => p.do === 'when'), o.key, at, who);
    } else if (row.nextAt <= now) {
      let {nextAt} = row; while (nextAt <= now) nextAt += microsOf(every);
      ctx.db.field.id.update({...row, nextAt});
      wholly(on, first ? e.does : e.does.filter(p => p.do !== 'after' && p.do !== 'fell'), o.key, at, who);
    }
  }
  // The point of a strip that is nearest to there.
  const nearest = (r:Field, x:number, z:number):Vec => { const n = Math.max(-r.length/2, Math.min(r.length/2, (x - r.x)*r.dx + (z - r.z)*r.dz)); return {x:r.x + r.dx*n, y:r.y + 0.5, z:r.z + r.dz*n}; };
  function fieldTurn(ctx:Context, row:Field, world:World) {
    const e = usable(row.def), now = nowOf(ctx), {id, roomId, key, faction, sparing} = row, by:Caster = {key, faction, sparing, way:kept(ctx, 'field', id)};
    // Whatever the game's items are by now: it was only ever going to be over.
    if (row.kind === 'fog' || row.kind === 'lamp') { if (row.until <= now) drops(ctx, 'field', id); return; }
    if (!e || e.form.kind !== row.kind) { drops(ctx, 'field', id); return; }
    const who = e.form.who ?? 'foes', {does} = e;
    if (row.kind === 'tether') tugs(ctx, row, e, world);
    else if (row.kind === 'spot') {
      if (row.nextAt > now) return;
      drops(ctx, 'field', id);
      const on = handsFor(ctx, by, roomId, world, e.id), at = {x:row.x, y:row.y + 0.5, z:row.z}, direct = onBodies(does), first = touches(does);
      const met = direct ? near(ctx, by, roomId, world, at, row.radius, who) : [];
      for (const b of met) reach(on, does, b, at, who);
      // With nothing in it for a body, what is there for its user is so whoever stands in it.
      const user = !first && direct ? on.user() : undefined;
      if (user !== undefined) for (const p of does) if (p.do === 'user') wholly(on, p.then!, user, at, within(p, who));
      land(on, does, at, who, b => first && met.includes(b));
    } else if (row.kind === 'aura') {
      const c = h.characterOf(ctx, key);
      if (!c?.health || c.roomId !== roomId) { drops(ctx, 'field', id); return; }
      if (row.nextAt <= now && row.nextAt <= row.until) {
        let {nextAt} = row; while (nextAt <= now) nextAt += microsOf(e.form.every!);
        ctx.db.field.id.update({...row, nextAt});
        const at = middle(world, c), on = handsFor(ctx, by, roomId, world, e.id, false, true);
        for (const b of near(ctx, by, roomId, world, at, row.radius, who)) wholly(on, does, b, at, who);
      }
      if (row.until <= now) drops(ctx, 'field', id);
    } else {
      if (row.until <= now) { drops(ctx, 'field', id); return; }
      const feud = h.feudIn(ctx, roomId), had = row.met ? row.met.split('\n') : [];
      const on = [...h.charactersIn(ctx, roomId)].flatMap(c => {
        if (c.kind === 'ridable' || !reached(ctx, by, c, who, feud)) return [];
        const t = h.targetOf(world, c), at = nearest(row, t.x, t.z);
        return Math.hypot(t.x - at.x, t.z - at.z) <= row.radius + t.radius && Math.abs(t.y - row.y) < 1.2 && inBurst(at, row.radius + 1, t, world.solid) ? [{key:c.key, at}] : [];
      });
      const met = on.map(o => o.key).join('\n');
      if (met !== row.met) ctx.db.field.id.update({...row, met});
      for (const o of on) if (!had.includes(o.key)) wholly(handsFor(ctx, by, roomId, world, e.id), does, o.key, o.at, who);
    }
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
  function lays(ctx:Context, by:Caster, roomId:string, e:Usable, at:Vec) {
    const now = nowOf(ctx), older = [...ctx.db.trap.iter()].filter(r => r.roomId === roomId).sort((a, b) => a.id < b.id ? -1 : 1);
    const mine = older.filter(r => r.key === by.key), same = mine.filter(r => r.def === e.id);
    const goes = new Set([...same.slice(0, Math.max(0, same.length + 1 - e.charges)), ...mine.slice(0, Math.max(0, mine.length + 1 - TRAPS_EACH)),
      ...older.slice(0, Math.max(0, older.length + 1 - TRAPS_ROOM))].map(r => r.id));
    for (const id of goes) drops(ctx, 'trap', id);
    const {id} = ctx.db.trap.insert({id:0n, roomId, def:e.id, key:by.key, faction:by.faction, sparing:by.sparing, ...at,
      armsAt:now + microsOf(e.form.arm!), until:now + microsOf(e.form.seconds!)});
    keeps(ctx, 'trap', id, by.way);
    h.wake(ctx);
  }
  function springs(ctx:Context, row:{id:bigint, roomId:string, def:string, key:string, faction:string, sparing:boolean, x:number, y:number, z:number}, world:World) {
    const e = usable(row.def), {key, faction, sparing, roomId} = row, by:Caster = {key, faction, sparing, way:kept(ctx, 'trap', row.id)}, feud = h.feudIn(ctx, roomId);
    if (!e || e.form.kind !== 'trap') { drops(ctx, 'trap', row.id); return; }
    const who = e.form.who ?? 'foes', at = {x:row.x, y:row.y + 0.5, z:row.z};
    const on = [...h.charactersIn(ctx, roomId)].filter(c => {
      if (c.kind === 'ridable' || !reached(ctx, by, c, who, feud)) return false;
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
    drops(ctx, 'trap', row.id);
    const does = handsFor(ctx, by, roomId, world, e.id), direct = onBodies(e.does);
    if (direct) for (const b of on) reach(does, e.does, b, at, who);
    land(does, e.does, at, who, b => direct && on.includes(b));
  }

  /** How far a foe is from where a trap goes off, none inside of it: from close enough they see it. */
  const offTrap = (r:{def:string, x:number, z:number}, at:{x:number, z:number}) => Math.max(0, Math.hypot(r.x - at.x, r.z - at.z) - (usable(r.def)?.form.reach ?? 0));
  /** The traps no more cells off somebody that would go off under them and do them no good, and the rings,
   * strips and zones like that, which everybody sees from further off (PLAIN). A strip is as many round ones side by side; what goes
   * along with somebody is no place to keep off. */
  function snares(ctx:Context, c:Actor, cells:number):Snare[] {
    if (!entries.size) return [];
    const at = spot(c), b = c.body ?? {y:0, crouch:false}; let world:World | undefined;
    // On the floor they are on: as high in the world as their feet would be if they stood there, up or down a hill from here, or as
    // they are on built ground, whatever stands about there. Never their own y as it is: over natural ground that counts from the ground.
    const level = (l:Vec) => {
      world ??= h.worldOf(ctx, c.roomId); const feet = h.targetOf(world, c).y;
      return Math.abs(l.y - world.feet({...b, x:l.x, z:l.z, vy:0, grip:0})) < FLOOR || feet === b.y && Math.abs(l.y - feet) < FLOOR;
    };
    // At: the middle of the whole of it, whose floor it is on.
    const found:(Snare & {by:Side, who:Who, at:Vec})[] = [], lies = (by:Side, who:Who, {x, y, z}:Vec, reach:number, plain = true, mid = {x, y, z}) => {
      if ((who === 'foes' || who === 'all') && Math.hypot(x - at.x, z - at.z) - reach <= (plain ? PLAIN : cells)) found.push({x, y, z, reach, plain, by, who, at:mid}); };
    if (Number(ctx.db.trap.count())) for (const r of ctx.db.trap.iter()) {
      const f = r.roomId === c.roomId ? usable(r.def)?.form : undefined;
      if (f?.kind === 'trap') lies(r, f.who ?? 'foes', r, f.reach!, false);
    }
    for (const r of fieldsWhere(ctx, r => r.roomId === c.roomId && (r.kind === 'spot' || r.kind === 'line'))) {
      const who = usable(r.def)?.form.who ?? 'foes', parts = Math.ceil(r.length/0.75);
      for (let i = 0; i <= parts; i++) { const n = parts ? r.length*(i/parts - 0.5) : 0; lies(r, who, {x:r.x + r.dx*n, y:r.y, z:r.z + r.dz*n}, r.radius, true, r); }
    }
    if (Number(ctx.db.spark.count())) for (const {id, def} of ctx.db.spark.iter()) {
      const l = ctx.db.left.id.find(id), p = l?.nextAt ? ctx.db.projectile.id.find(id) : undefined, by = ctx.db.shotBy.id.find(id), e = entries.get(def), left = e && zoneOf(e);
      if (l && by && left && p?.roomId === c.roomId) lies({key:by.who, faction:by.faction, sparing:by.sparing}, left.who, p, l.radius);
    }
    const feud = found.length ? h.feudIn(ctx, c.roomId) : undefined;
    return found.filter(s => reached(ctx, s.by, c, s.who, feud!) && level(s.at)).map(({x, y, z, reach, plain}) => ({x, y, z, reach, plain}));
  }

  /** The clock of what lasts: steady harm and mending, conditions and veils that end, and
   * traps that are over or that somebody steps on. Whether there is any left. */
  function tick(ctx:Context):boolean {
    const now = nowOf(ctx);
    for (const {id} of [...ctx.db.condition.iter()].sort((a, b) => a.id < b.id ? -1 : 1)) {
      let row = ctx.db.condition.id.find(id);
      if (!row) continue;
      if (row.is === 'lingering') { if (row.until <= now) ends(ctx, row); continue; }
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
      if (row.is === 'bleeding' && c?.health) { bleeds(ctx, c, row.by); row = ctx.db.condition.id.find(id); if (!row) continue; }
      if (!kind || row.until + restMicros(row.is) <= now) ctx.db.condition.id.delete(id); else if (row.until <= now) over(ctx, row);
    }
    for (const v of [...ctx.db.veil.iter()]) if (v.until <= now) ctx.db.veil.key.delete(v.key);
    if (Number(ctx.db.trail.count())) for (const {key} of [...ctx.db.trail.iter()]) if (!conditionOf(ctx, key, 'bleeding')) ctx.db.trail.key.delete(key);
    const worlds = new Map<string, World>(), worldOf = (roomId:string) => { if (!worlds.has(roomId)) worlds.set(roomId, h.worldOf(ctx, roomId)); return worlds.get(roomId)!; };
    for (const {id} of [...ctx.db.waiting.iter()].filter(r => r.at <= now).sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1)) {
      const row = ctx.db.waiting.id.find(id);
      if (!row) continue;
      const way = drops(ctx, 'waiting', id);
      if (!row.fell && h.characterOf(ctx, row.key)?.health) happens(ctx, row, worldOf(row.roomId), way);
    }
    if (Number(ctx.db.barrage.count())) for (const {id} of [...ctx.db.barrage.iter()].filter(r => r.at <= now).sort((a, b) => a.id < b.id ? -1 : 1)) follows(ctx, id, worldOf);
    for (const {id} of fieldsWhere(ctx, () => true)) { const row = ctx.db.field.id.find(id); if (row) fieldTurn(ctx, row, worldOf(row.roomId)); }
    for (const {id} of [...ctx.db.trap.iter()].sort((a, b) => a.id < b.id ? -1 : 1)) {
      const row = ctx.db.trap.id.find(id);
      if (!row) continue;
      if (row.until <= now) { drops(ctx, 'trap', id); continue; }
      if (row.armsAt > now) continue;
      springs(ctx, row, worldOf(row.roomId));
    }
    // What somebody wears works after a while, or only for one who is hurt or alone, and they need not move for that.
    const raised = h.raised.tick(ctx), drawn = h.drawn.tick(ctx), called = h.called.tick(ctx);
    let striding = false;
    if (striders.size) for (const owner of new Set([...ctx.db.wornSince.iter()].flatMap(({item}) => { const i = ctx.db.item.id.find(item); return i && striders.has(i.def) && isOn(i) ? [i.owner] : []; }))) striding = gives(ctx, h.carrying(ctx, owner)) || striding;
    if (standers.size) for (const owner of new Set([...ctx.db.wornSince.iter()].flatMap(({item}) => { const i = ctx.db.item.id.find(item); return i && standers.has(i.def) && isOn(i) ? [i.owner] : []; }))) striding = stands(ctx, h.carrying(ctx, owner) ?? owner) || striding;
    return Number(ctx.db.condition.count()) > 0 || Number(ctx.db.trap.count()) > 0 || Number(ctx.db.veil.count()) > 0 || Number(ctx.db.waiting.count()) > 0 || Number(ctx.db.field.count()) > 0 || Number(ctx.db.barrage.count()) > 0 || raised || drawn || called || striding;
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
    const dulled = damage && !by.quiet ? conditionOf(ctx, by.who, 'dulled') : undefined;
    if (dulled) { damage = 0; counts(ctx, dulled); }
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
    const row = damage > 0 && !has(ctx, c.key, 'exposed') ? conditionOf(ctx, c.key, 'shelled') : undefined;
    if (!row) return 0;
    const taken = Math.min(row.left, damage);
    counts(ctx, row, taken);
    return taken;
  }
  /** The part of a hit on one who is linked that whoever linked them takes in their place, while the tie holds: half, and the odd one. It goes on to nobody else. */
  function shares(ctx:Context, c:Actor, damage:number, by:HitBy):number {
    const row = damage > 0 && !by.steady ? conditionOf(ctx, c.key, 'linked') : undefined, to = row && row.by !== c.key && row.by !== by.who && links(ctx, c.key).some(r => r.key === row.by) ? h.characterOf(ctx, row.by) : undefined;
    const from = to && h.characterOf(ctx, by.who);
    if (!to?.health || to.roomId !== c.roomId || from && from.key !== c.key && relation(from, to, h.feudIn(ctx, c.roomId)) === 'ally') return 0;
    const part = Math.ceil(damage/2);
    h.hit(ctx, to, part, {who:by.who, impact:0, cause:'shot', weapon:'linked', from:spot(c), steady:true, quiet:true});
    return part;
  }
  /** It lost health to that: what ends with it. */
  function hurt(ctx:Context, key:string, by:HitBy) {
    endAll(ctx, key, is => !!CONDITIONS[is]?.fragile);
    const stood = standers.size ? ctx.db.stood.key.find(key) : undefined;
    if (stood) ctx.db.stood.key.update({...stood, at:nowOf(ctx)});
    const row = by.steady ? undefined : conditionOf(ctx, key, 'forgetful');
    if (row?.by === by.who) over(ctx, row!);   // that reminds it of them
  }

  /** A blow at one who is charged goes on to the nearest of their friends. */
  function passes(ctx:Context, c:Actor, by:HitBy) {
    if (by.steady || by.quiet || !blows.has(by.cause) || by.who === c.key || !conditionOf(ctx, c.key, 'charged')) return;
    const from = h.characterOf(ctx, by.who), feud = h.feudIn(ctx, c.roomId), at = spot(c);
    if (!from) return;
    const world = h.worldOf(ctx, c.roomId), side:Side = {key:from.key, faction:from.faction, sparing:from.sparing, as:from.as, after:from.after};
    const [to] = near(ctx, side, c.roomId, world, middle(world, c), CHARGED, 'foes').flatMap(key => {
      const o = key === c.key ? undefined : h.characterOf(ctx, key);
      return o && relation(c, o, feud) === 'ally' ? [{o, away:Math.hypot(spot(o).x - at.x, spot(o).z - at.z)}] : [];
    }).sort((a, b) => a.away - b.away || (a.o.key < b.o.key ? -1 : 1));
    if (to) h.hit(ctx, to.o, 1, {who:by.who, impact:0, cause:'shot', weapon:'charged', from:at, steady:true, quiet:true});
  }

  /** A blow that did harm: what its striker has from it, and what they get for coming that close. */
  function answers(ctx:Context, c:Actor, by:HitBy) {
    if (by.steady || by.quiet || !blows.has(by.cause) || by.who === c.key || !Number(ctx.db.condition.count()) && !always.size) return;
    // Which of two hits it is, is kept where no clock of its own needs the place.
    const drinks = conditionOf(ctx, by.who, 'leeching');
    if (drinks) {
      ctx.db.condition.id.update({...drinks, nextAt:drinks.nextAt ? 0n : 1n});
      const o = drinks.nextAt ? h.characterOf(ctx, by.who) : undefined, to = o && mended(ctx, o, 1);
      if (o && to !== undefined) h.saveHealth(ctx, o, to);
    }
    const o = by.cause !== 'shot' && has(ctx, c.key, 'thorny') ? h.characterOf(ctx, by.who) : undefined;
    if (o?.health) h.hit(ctx, o, 1, {who:c.key, impact:0, cause:'shot', weapon:'thorny', from:spot(c), steady:true, quiet:true});
  }

  // ---- Artifacts ----
  // The artifacts somebody has on, by the note of when each was put on: an artifact on somebody always has one, so nobody has to look
  // through all the items there are to find out that they wear none. A new game may make an artifact of what they wore before: that is
  // noted as this server starts, as worn for long enough.
  let noted = !artifacts.size;
  const isOn = (i:{owner:string, slot:string, def:string}) => !!i.owner && armour.includes(i.slot) && artifacts.has(i.def);
  function donned(ctx:Context, owner:string):Held[] {
    if (!noted) {
      noted = true;
      for (const i of [...ctx.db.item.iter()]) if (made(ctx, i.id, i)) noted = false;   // until one look finds nothing to note, as this turn may yet fail
    }
    return [...ctx.db.wornSince.iter()].flatMap(({item}) => { const i = ctx.db.item.id.find(item); return i && i.owner === owner && isOn(i) ? [{id:i.id, def:i.def, slot:i.slot}] : []; });
  }
  /** Somebody comes with it on: it works at once. True if that was news. */
  function made(ctx:Context, item:bigint, i:{owner:string, slot:string, def:string}):boolean {
    if (!isOn(i) || ctx.db.wornSince.item.find(item)) return false;
    ctx.db.wornSince.insert({item, at:0n});
    if (standers.has(i.def)) h.wake(ctx);
    return true;
  }
  // What it has worn for long enough, in the order they answer an event, one of a kind.
  function wearing(ctx:Context, c:Actor):{it:Held, e:Artifact}[] {
    if (!artifacts.size || c.kind !== 'player' && c.kind !== 'npc') return [];
    const now = nowOf(ctx), kinds = new Set<string>();
    return donned(ctx, h.carrierOf(c)).sort((a, b) => wornOrder(a.slot) - wornOrder(b.slot) || (a.slot < b.slot ? -1 : 1)).flatMap(it => {
      const e = artifacts.get(it.def);
      if (!e || kinds.has(e.id)) return [];
      kinds.add(e.id);
      const since = ctx.db.wornSince.item.find(it.id);
      return since && now < since.at + WORN_MICROS ? [] : [{it, e}];
    });
  }
  // Those of them for an event that are ready, and whose test is met.
  // long: for how long that has gone on.
  const worn = (ctx:Context, c:Actor, on:string, other?:Actor, by?:HitBy, long?:bigint):{it:Held, e:Artifact}[] => wearing(ctx, c).filter(({it, e}) =>
    e.on === on && (e.seconds === undefined || long !== undefined && long >= microsOf(e.seconds)) && (!e.cause || !!by && e.cause === (by.cause === 'shot' ? 'shot' : blows.has(by.cause) ? 'strike' : '')) && charges(ctx, h.carrierOf(c), it.id, e) > 0 && (e.if === undefined ||
      (typeof e.if === 'object' && 'other' in e.if ? !!other && holds(ctx, other, e.if.other, c.key) : holds(ctx, c, e.if))));
  function acts(ctx:Context, c:Actor, on:string, other?:Actor, by?:HitBy, thrown?:Thrown, long?:bigint) {
    const all = worn(ctx, c, on, other, by, long);
    if (!all.length) return;
    const world = h.worldOf(ctx, c.roomId), side:Side = {key:c.key, faction:c.faction, sparing:c.sparing};
    for (const {it, e} of all) {
      const me = h.characterOf(ctx, c.key), them = other && h.characterOf(ctx, other.key);
      if (!me?.health) return;
      if (able(ctx, side, world, e.does!, me, them, undefined, thrown)) goesOff(ctx, me, it, e, world, them, thrown);
    }
  }
  // It does what it does, and rests.
  function goesOff(ctx:Context, me:Actor, it:Held, e:Artifact, world:World, them?:Actor, thrown?:Thrown) {
    spend(ctx, me, it.id, e);
    show(ctx, me, it.id, '', e, 'trigger');
    const hands = handsFor(ctx, {key:me.key, faction:me.faction, sparing:me.sparing}, me.roomId, world, e.id, true, false, once(), undefined, thrown), at = middle(world, me);
    reach(hands, e.does!, me.key, at, roundOf(e), them?.key);
    land(hands, e.does!, at, roundOf(e));
  }
  /** That happened to somebody, or they did it: what they wear for it. other: the other one in it, as they were before. */
  function event(ctx:Context, key:string, on:string, other?:Actor, by?:HitBy, thrown?:Thrown) {
    const c = answering.has(on) ? h.characterOf(ctx, key) : undefined;
    if (c?.health && (!other || other.roomId === c.roomId)) acts(ctx, c, on, other, by, thrown);
  }
  /** One gave another health. */
  const gave = (ctx:Context, key:string, to:Actor) => { if (key !== to.key) event(ctx, key, 'gaveHealth', to); };
  // Whether it is somebody's doing that an artifact may answer, and not one's own, a little at a time, or an artifact's.
  const told = (c:Actor, by:HitBy) => !!by.who && by.who !== c.key && !by.steady && !by.quiet && !by.ends;
  /** Whether something it wears takes the whole of a hit (struck) or of a landing for it. */
  function absorbs(ctx:Context, c:Actor, on:'struck' | 'landing', by?:HitBy):boolean {
    if (!answering.has(on) || by && !told(c, by) || lingers(ctx, c.key)) return false;
    const other = by && h.characterOf(ctx, by.who), first = worn(ctx, c, on, other, by).find(({e}) => e.does!.some(p => p.do === 'absorb'));
    if (first) goesOff(ctx, c, first.it, first.e, h.worldOf(ctx, c.roomId), other);
    return !!first;
  }
  /** Whether it would be down by now, but for a while (falls). */
  const lingers = (ctx:Context, key:string) => !!conditionOf(ctx, key, 'lingering');
  // That while is over, and it goes down after all, by whoever had it down then. Whoever is away does so when they are back.
  function ends(ctx:Context, row:{id:string, key:string, by:string, until:bigint}) {
    const c = h.characterOf(ctx, row.key);
    if (!c && nowOf(ctx) < row.until + AWAY) return;
    ctx.db.condition.id.delete(row.id);
    if (c?.health) h.hit(ctx, c, c.health, {who:row.by, impact:0, cause:'shot', weapon:'lingering', from:spot(c), ends:true});
  }
  /** A hit got to somebody. was: as they were before it. */
  function hits(ctx:Context, was:Actor, by:HitBy) {
    if (!was.health || was.kind === 'ridable' || !told(was, by)) return;
    const row = conditionOf(ctx, by.who, 'lingering');
    if (row && (h.characterOf(ctx, was.key)?.health ?? 0) < was.health) over(ctx, row);
    if (by.cause === 'swing' || by.cause === 'counter') event(ctx, by.who, 'hit', was, by);
    else if (by.cause === 'shot' && !entries.has(by.weapon)) event(ctx, by.who, 'shotHit', was, by);
  }
  /** A hit that would have it go down: whether something it wears has it up again instead, or up for a while yet. */
  function falls(ctx:Context, c:Actor, by:HitBy):boolean {
    if (by.quiet) return false;
    const [first] = worn(ctx, c, 'falling', h.characterOf(ctx, by.who), by), up = first?.e.does!.find(p => p.do === 'revive' || p.do === 'linger');
    if (!first || !up) return false;
    if (up.do === 'linger') {
      h.saveHealth(ctx, c, 1);
      put(ctx, c, 'lingering', up.seconds!, by.who);
      goesOff(ctx, h.characterOf(ctx, c.key)!, first.it, first.e, h.worldOf(ctx, c.roomId), h.characterOf(ctx, by.who));
      return true;
    }
    const now = nowOf(ctx), whole = h.wholeOf(ctx, c) ?? up.n!;
    spend(ctx, c, first.it.id, first.e);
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
  /** A hit that would have somebody go down: whether a friend of theirs takes it for them, the nearest who wears something for that and has the health for it.
   * It is that health it costs them: nothing that would take a hit of their own has a part in it, or the friend would be saved for nothing. */
  function takenFor(ctx:Context, c:Actor, harm:number, by:HitBy):boolean {
    if (!answering.has('friendFalling') || !told(c, by) || c.kind === 'ridable' || c.as) return false;
    const feud = h.feudIn(ctx, c.roomId), world = h.worldOf(ctx, c.roomId), at = h.targetOf(world, c), from = h.characterOf(ctx, by.who);
    const off = (o:Actor) => { const t = h.targetOf(world, o); return Math.hypot(t.x - at.x, t.y - at.y, t.z - at.z); };
    const [to] = [...h.charactersIn(ctx, c.roomId)].filter(o => o.key !== c.key && o.key !== by.who && !o.hollow && o.health > harm && !lingers(ctx, o.key) && mayMend({key:o.key, faction:o.faction, sparing:o.sparing}, c, feud) &&
      !(from && relation(from, o, feud) === 'ally')).flatMap(o => { const one = worn(ctx, o, 'friendFalling', c, by).find(({e}) => off(o) <= e.radius!); return one ? [{o, ...one}] : []; })
      .sort((a, b) => off(a.o) - off(b.o) || (a.o.key < b.o.key ? -1 : 1));
    if (!to) return false;
    goesOff(ctx, to.o, to.it, to.e, world, c);
    h.hit(ctx, h.characterOf(ctx, to.o.key)!, harm, {who:by.who, impact:0, cause:'shot', weapon:'takeFor', from:{x:at.x, z:at.z}, steady:true, quiet:true, sure:true});
    return true;
  }
  /** One who wears what goes off for standing still: since when it has stood where it is, by the clock. Whether there is such a one. */
  function stands(ctx:Context, key:string):boolean {
    const c = h.characterOf(ctx, key);
    if (!c?.body) return false;
    const {x, z} = spot(c), {y} = c.body, row = ctx.db.stood.key.find(key), now = nowOf(ctx);
    if (row && c.health && row.x === x && row.y === y && row.z === z) acts(ctx, c, 'still', undefined, undefined, undefined, now - row.at);
    else if (row) ctx.db.stood.key.update({key, x, y, z, at:now}); else ctx.db.stood.insert({key, x, y, z, at:now});
    return true;
  }
  /** It has moved, if only there and back: it stands where it is only from now on. */
  function budged(ctx:Context, key:string) {
    const row = standers.size ? ctx.db.stood.key.find(key) : undefined, c = row && h.characterOf(ctx, key);
    if (c?.body) ctx.db.stood.key.update({key, x:spot(c).x, y:c.body.y, z:spot(c).z, at:nowOf(ctx)});
  }
  /** Somebody came in: what they wear may go off for standing still. */
  const comes = (ctx:Context, key:string) => { const c = standers.size ? h.characterOf(ctx, key) : undefined; if (c && donned(ctx, h.carrierOf(c)).some(i => standers.has(i.def))) h.wake(ctx); };
  /** It has just sprinted so many cells further, that way (walk.ts heading): whether that is a dodge. Kept only for one who wears what asks for that. */
  function sprints(ctx:Context, c:Actor, cells:number, way:number):boolean {
    if (!dashers.size || !(cells > 0) || !donned(ctx, h.carrierOf(c)).some(i => dashers.has(i.def))) return false;
    const now = nowOf(ctx), old = ctx.db.runUp.key.find(c.key), on = !!old && now - old.at <= RUN_BREAK, off = on ? turn(old!.way, way) : 0;
    const row = {key:c.key, cells:cells + (on ? old!.cells : 0), at:now, way};
    if (old) ctx.db.runUp.key.update(row); else ctx.db.runUp.insert(row);
    return off >= DODGES[0] && off <= DODGES[1];
  }
  /** How much further off it can pick something up, in whole hundredths of how far everybody can: just what its client is told. */
  const reaching = (ctx:Context, c:Actor):number => !striders.size || !c.health ? 0 : Math.round(100 * wearing(ctx, c).filter(({e}) => e.while && (e.if === undefined || holds(ctx, c, e.if as Test)))
    .reduce((n, {e}) => n + e.while!.reduce((n, p) => p.do === 'reach' ? n + p.by : n, 0), 0));
  /** It was hurt by somebody and is still up. */
  function struck(ctx:Context, c:Actor, by:HitBy) {
    answers(ctx, c, by);
    passes(ctx, c, by);
    if (told(c, by)) event(ctx, c.key, 'struck', h.characterOf(ctx, by.who), by);
  }
  /** Somebody put it down. */
  function felled(ctx:Context, c:Actor, by:HitBy) {
    const now = nowOf(ctx), waited = waitingOn(ctx, c.key).map(row => ({row, way:drops(ctx, 'waiting', row.id)}));
    for (const row of fieldsWhere(ctx, r => r.key === c.key && r.kind === 'aura' || r.kind === 'tether' && (r.key === c.key || r.met === c.key))) drops(ctx, 'field', row.id);
    // Of the end of a while longer, the blow was before that.
    if (!by.ends) { answers(ctx, c, by); passes(ctx, c, by); }
    endAll(ctx, c.key);
    const falls = waited.filter(({row}) => row.fell && row.at > now);
    if (falls.length) { const world = h.worldOf(ctx, c.roomId); for (const {row, way} of falls) happens(ctx, row, world, way); }
    // Nobody has anything for one that was called, nor for one they only hit out of madness.
    const who = c.as || by.strays || by.quiet || by.steady || by.who === c.key || !artifacts.size ? undefined : h.characterOf(ctx, by.who);
    if (who?.health && who.roomId === c.roomId) acts(ctx, who, 'felled', c);
  }

  // ---- What becomes of the rows ----
  /** An item is about to be somewhere else, or somebody else's (putItem): a use of it is broken. */
  function moved(ctx:Context, was:{id:bigint, owner:string, slot:string, def:string}, now:{owner:string, slot:string}) {
    if (was.owner === now.owner && was.slot === now.slot) return;
    breaks(ctx, was.id);
    if (was.owner !== now.owner) wipes(ctx, was.id);
    if (!artifacts.has(was.def)) return;
    const on = (r:{owner:string, slot:string}) => !!r.owner && armour.includes(r.slot), old = ctx.db.wornSince.item.find(was.id);
    if (on(now) && was.owner === now.owner && on(was)) return;
    if (old) ctx.db.wornSince.item.delete(was.id);
    if (on(now)) ctx.db.wornSince.insert({item:was.id, at:nowOf(ctx)});
    if (on(now) && standers.has(was.def)) h.wake(ctx);
    if (striders.has(was.def)) for (const owner of new Set([was.owner, now.owner])) gives(ctx, h.carrying(ctx, owner));
  }
  function breaks(ctx:Context, item:bigint) {
    if (!Number(ctx.db.casting.count())) return;
    for (const row of [...ctx.db.casting.iter()]) if (row.item === item) h.dropAttack(ctx, row.key);
  }
  /** It is no more, nor its owner's. */
  function unmade(ctx:Context, item:bigint, was?:{owner:string, def:string}) {
    breaks(ctx, item);
    ctx.db.usableCharge.id.delete('item:' + item);
    ctx.db.wornSince.item.delete(item);
    wipes(ctx, item);
    if (was && striders.has(was.def)) gives(ctx, h.carrying(ctx, was.owner));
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
    if (Number(ctx.db.trap.count())) for (const row of [...ctx.db.trap.iter()]) if (row.key === key) drops(ctx, 'trap', row.id);
    for (const row of waitingOn(ctx, key)) drops(ctx, 'waiting', row.id);
    for (const row of fieldsWhere(ctx, r => r.key === key || r.kind === 'tether' && r.met === key)) drops(ctx, 'field', row.id);
    if (Number(ctx.db.barrage.count())) for (const row of [...ctx.db.barrage.iter()]) if (row.key === key) ctx.db.barrage.id.delete(row.id);
    ctx.db.trail.key.delete(key);
    ctx.db.wornWays.key.delete(key);
    ctx.db.stood.key.delete(key); ctx.db.runUp.key.delete(key);
    h.drawn.left(ctx, key);
    h.called.left(ctx, key);
    if (!gone) return;
    for (const row of conditionsOf(ctx, key)) ctx.db.condition.id.delete(row.id);
    if (Number(ctx.db.usableCharge.count())) for (const row of [...ctx.db.usableCharge.iter()]) if (row.owner === key) ctx.db.usableCharge.id.delete(row.id);
  }
  /** Another world, or none: what lies about in it goes. */
  function cleared(ctx:Context, roomId:string) {
    if (Number(ctx.db.trap.count())) for (const row of [...ctx.db.trap.iter()]) if (row.roomId === roomId) drops(ctx, 'trap', row.id);
    if (Number(ctx.db.waiting.count())) for (const row of [...ctx.db.waiting.iter()]) if (row.roomId === roomId) drops(ctx, 'waiting', row.id);
    for (const row of fieldsWhere(ctx, r => r.roomId === roomId)) drops(ctx, 'field', row.id);
    if (Number(ctx.db.barrage.count())) for (const row of [...ctx.db.barrage.iter()]) if (row.roomId === roomId) ctx.db.barrage.id.delete(row.id);
    h.raised.cleared(ctx, roomId);
    h.drawn.cleared(ctx, roomId);
    h.called.cleared(ctx, roomId);
  }

  // ---- An AI's wish ----
  const goingWith = (ctx:Context, key:string, def:string) => fieldsWhere(ctx, r => r.key === key && r.def === def).length > 0;
  /** What it would use now of what it was sent out with, if anything: it asks for it as a person does. */
  function wish(ctx:Context, c:Actor, foe:Target | undefined, world:World) {
    if (!entries.size || !c.body) return;
    const here = spot(c), far = foe ? Math.hypot(foe.x - here.x, foe.z - here.z) : Infinity;
    for (let slot = 0; slot < quickCount; slot++) {
      const what = inSlot(ctx, c, slot);
      if (!what?.e.ai || refuses(ctx, c, what.e, what.it.id)) continue;
      const {e} = what, {form:f} = e, at = (aim:Aim = {ax:0, ay:0, az:1_000_000}) => ({act:'use' as const, slot, ...aim});
      const shot = {speed:f.speed ?? 1, range:f.range ?? 1, gravity:f.gravity ?? 0}, side:Side = {key:c.key, faction:c.faction, sparing:c.sparing};
      const straight = flies(f) ? shot : aground(f) ? {...shot, speed:LOOK} : undefined;
      // Facing them, or with their back to them (-1).
      const turnedTo = (t:Target, on = 1) => {
        const dx = (t.x - here.x) * on, dz = (t.z - here.z) * on, d = Math.hypot(dx, dz);
        return at(d ? {ax:Math.round(dx/d*1_000_000), ay:0, az:Math.round(dz/d*1_000_000)} : undefined);
      };
      // Near enough for a hand or a cone.
      const facing = (t:Target) => (f.kind === 'touch' || f.kind === 'cone' || f.kind === 'tether' && !goingWith(ctx, c.key, e.id)) && inBurst(middle(world, c), f.reach!, t, world.solid) ? turnedTo(t) : undefined;
      // Blocks go up toward its foe, and somebody called comes there, and only where there is room.
      if (raising(e) || calling(e)) { const to = foe && (straight ? h.aimAt(c, foe, straight, world) : turnedTo(foe)); if (!to || !to.ax && !to.az || !fits(ctx, c, e, to, world) || calling(e) && h.called.has(ctx, c.key)) continue; }
      if (e.ai === 'hurt') {
        // What takes it somewhere takes it away from its foe.
        if (c.health * 2 <= (h.wholeOf(ctx, c) ?? 0) && able(ctx, side, world, e.does, c)) return foe && heads(e) ? turnedTo(foe, everyPart(e.does).some(p => p.do === 'leap' && p.out! < 0) ? 1 : -1) : foe && faces(e) ? turnedTo(foe) : at();
      } else if (e.ai === 'friend') {
        const feud = h.feudIn(ctx, c.roomId);
        for (const o of h.charactersIn(ctx, c.roomId)) {
          // Only for one that needs it: hurt, or with something bad on it.
          if (relation(side, o, feud) !== 'ally' || !mayMend(side, o, feud) || !(o.health < (h.wholeOf(ctx, o) ?? 0) || ails(ctx, o.key, true)) || !able(ctx, side, world, e.does, o, undefined, 'friends')) continue;
          const t = h.targetOf(world, o), aim = straight ? h.aimAt(c, t, straight, world) : undefined;
          if (aim) return at(aim);
          const turned = o.key === c.key ? undefined : facing(t);
          if (turned) return turned;
          if ((f.kind === 'nova' || f.kind === 'aura' && !goingWith(ctx, c.key, e.id)) && inBurst(middle(world, c), f.radius!, t, world.solid)) return at();
        }
      } else if (foe) {
        // Nothing turns a player's mind.
        const o = e.does.every(p => p.do === 'taunt' || p.do === 'quit') ? h.characterOf(ctx, foe.key) : undefined;
        if (o && !able(ctx, side, world, e.does, o)) continue;
        const aim = straight ? h.aimAt(c, foe, straight, world) : undefined;
        if (aim) return at(aim);
        const turned = facing(foe);
        if (turned) return turned;
        if (f.kind === 'coat' ? far <= READY_CELLS && !ctx.db.coat.item.find(h.weapon(ctx, c)!.id)
          : f.kind === 'aura' ? !goingWith(ctx, c.key, e.id) && (e.form.who === 'foes' ? inBurst(middle(world, c), f.radius!, foe, world.solid) : far <= READY_CELLS && able(ctx, side, world, e.does, c, undefined, e.form.who))
          : f.kind === 'nova' ? inBurst(middle(world, c), f.radius!, foe, world.solid)
          : f.kind === 'trap' ? far >= TRAP_CELLS[0] && far <= TRAP_CELLS[1] && !!layAt(ctx, c, world)
          : f.kind === 'self' && far <= READY_CELLS && e.does.some(p => p.do === 'has' ? !has(ctx, c.key, p.is!) : p.do === 'zone' ? far <= p.radius! : able(ctx, side, world, [p], c)) && (!heads(e) || far >= HEAD_CELLS)) return faces(e) ? turnedTo(foe) : at();
      }
    }
  }

  /** The part of its speed it walks at for what is on it, none when that is all of it. */
  const slowed = (ctx:Context, key:string):number | undefined => has(ctx, key, 'slowed') ? SLOWED : undefined;

  /** What is on it that changes how it moves (walk.ts Ways). */
  const still:Ways = {};
  function ways(ctx:Context, key:string):Ways {
    if (!striders.size && !Number(ctx.db.condition.count())) return still;
    const worn = striders.size ? giving(ctx, h.characterOf(ctx, key)) : undefined;
    return Object.fromEntries(WAYS.filter(way => conditionOf(ctx, key, way) || worn?.has(way)).map(way => [way, true]));
  }
  /** Those of them a player has from what they wear, kept for their own client to go by (index.ts conditionsInMyRoom): looked
   * at when they come in, when what they wear changes, before each of their inputs and, while they wear any that may, by the clock (tick).
   * True if they do. */
  function gives(ctx:Context, key?:string):boolean {
    const c = striders.size && key ? h.characterOf(ctx, key) : undefined;
    if (!c?.identity) return false;
    const on = donned(ctx, h.carrierOf(c)).some(i => striders.has(i.def)), now = on ? giving(ctx, c) : undefined;
    const far = on ? reaching(ctx, c) : 0, given = now ? [...WAYS.filter(way => now.has(way)), ...far ? ['reach:' + far] : []].join(' ') : '', old = ctx.db.wornWays.key.find(c.key);
    if (on) h.wake(ctx);
    if ((old?.given ?? '') === given) return on;
    if (!given) ctx.db.wornWays.key.delete(c.key); else if (old) ctx.db.wornWays.key.update({key:c.key, given}); else ctx.db.wornWays.insert({key:c.key, given});
    return on;
  }
  const asleep = (ctx:Context, key:string) => !!conditionOf(ctx, key, 'asleep');

  return {use, ways, gives, asleep, goes, broke, oiled, cowed, raves, first, forgot, misses, paced, deeper, wider, turns, disarmed, flying, turnsBack, forgets, pulse, slowed, tick, tempered, shelled, shares, absorbs, takenFor, comes, budged, sprints, reaching, lingers, unmendable, hits, event, gave, hurt, falls, struck, felled, made, moved, unmade, rearmed, left, cleared, wish, snares, offTrap,
    has, fullOf, isUsable:(def:string) => entries.has(def)};
}
