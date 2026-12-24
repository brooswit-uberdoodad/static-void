// Usable items and artifacts, as data: a potion, a scroll, a throwable or a
// device that goes in one of four quick slots (items.ts) and is used up a
// charge at a time, and an artifact that is worn and acts by itself on an event.
// The game's world pack lists them (usables, written from its own item files).
// This file is the words they are written in, the checks, and the arithmetic of
// charges; what a word does to somebody is effects.ts, and who may use one, when,
// is index.ts (use). Pure.
//
// An entry is one FORM, how it reaches somebody, and a list of PARTS, what it then
// does to them. missing(entry) says which of its words this engine can't do yet.
import {type ItemDef, type Defs} from './items';
import {CONDITIONS} from './effects';

export type Who = 'foes' | 'friends' | 'self' | 'all';
export type Form = {
  // self: the user, at once. bolt: straight at the first one it can touch. lob:
  // in an arc, to where it lands. lance: straight through `through` bodies.
  // nova: everybody within `radius` of the user, unless a wall is between.
  // trap: laid at the user's feet, live after `arm` seconds, until somebody comes
  // within `reach` cells of it or `seconds` are over.
  // who: foes, as a shot of theirs lands. friends, whoever may be helped: allies,
  // the user, and any player there is no quarrel with (character.ts maySupport).
  kind:string, who?:Who,
  speed?:number, range?:number, gravity?:number, through?:number,
  radius?:number,
  arm?:number, seconds?:number, reach?:number, keeps?:boolean,
};
export type Part = {
  // harm, mend: n health off or back. push: n Impact with the harm beside it, or
  // alone. burst: what is in `then` to everybody (who) within `radius` of there.
  // has: a condition (effects.ts CONDITIONS) for `seconds`. cleanse, strip: ends
  // the bad ones, or the good ones. revive: up again with n health after lying
  // down for `down` seconds, only for what is on falling. other: `then` to the
  // other one in an artifact's event.
  do:string, n?:number, radius?:number, who?:Who, is?:string, seconds?:number, down?:number, then?:Part[],
};
export type Usable = {id:string, kind:'potion' | 'scroll' | 'throwable' | 'device',
  charges:number, every:number, cast:number, recover:number, motion?:string, form:Form, does:Part[], look?:string,
  // When an NPC that has one uses it: with a foe in range, hurt itself, or with a hurt friend in reach.
  ai?:'foe' | 'hurt' | 'friend', price?:number};
export type Artifact = {id:string, kind:'artifact', slots:string[], on:string, cooldown:number, shares?:string, does:Part[], price?:number};
export type Entry = Usable | Artifact;

export const isArtifact = (e:Entry):e is Artifact => e.kind === 'artifact';
export const motions = {potion:'drink', scroll:'read', throwable:'throw', device:'place'} as const;
export const motionOf = (e:Usable) => e.motion ?? motions[e.kind];
export const lookOf = (e:Usable) => e.look ?? e.id;
// How long somebody has to have worn an artifact before it does anything.
export const WORN_MICROS = 10_000_000n;
// The slots of artifacts in the order they answer one event.
const wearing = ['amulet', 'ringLeft', 'ringRight', 'belt', 'hands'];
export const wornOrder = (slot:string) => { const i = wearing.indexOf(slot); return i < 0 ? wearing.length : i; };

// ---- What the engine can do ----
const forms = new Set(['self', 'bolt', 'lob', 'lance', 'nova', 'trap']);
const parts = new Set(['harm', 'mend', 'push', 'burst', 'has', 'cleanse', 'strip', 'revive', 'other']);
const events = new Set(['falling', 'struck', 'felled']);
const fields = {
  usable:['id', 'kind', 'charges', 'every', 'cast', 'recover', 'motion', 'form', 'does', 'look', 'ai', 'price'],
  artifact:['id', 'kind', 'slots', 'on', 'cooldown', 'shares', 'does', 'price'],
  form:['kind', 'who', 'speed', 'range', 'gravity', 'through', 'radius', 'arm', 'seconds', 'reach'],
  part:['do', 'n', 'radius', 'who', 'is', 'seconds', 'down', 'then'],
};

/** The words an entry uses that this engine can't do yet, each once: none when it
 * is ready. A build leaves an entry out while there are any (checkUsables refuses it). */
export function missing(entry:Record<string, unknown>):string[] {
  const out = new Set<string>();
  const known = (o:Record<string, unknown>, names:string[]) => { for (const k of Object.keys(o)) if (!names.includes(k)) out.add(k); };
  const walk = (list:unknown) => { for (const p of Array.isArray(list) ? list as Record<string, unknown>[] : []) {
    if (!parts.has(String(p.do))) out.add(String(p.do)); else known(p, fields.part);
    if (p.do === 'has' && !CONDITIONS[String(p.is)]) out.add(String(p.is));
    walk(p.then);
  } };
  if (entry.kind === 'artifact') {
    known(entry, fields.artifact);
    if (entry.on !== undefined && !events.has(String(entry.on))) out.add(String(entry.on));
  } else {
    known(entry, fields.usable);
    const form = (entry.form ?? {}) as Record<string, unknown>;
    if (!forms.has(String(form.kind))) out.add(String(form.kind));
    // One that is over when it has gone off once says so by leaving it out.
    else known(form.keeps === false ? (({keeps:_, ...rest}) => rest)(form) : form, fields.form);
  }
  walk(entry.does);
  return [...out].sort();
}

const least = (n:unknown, lo:number, hi:number):n is number => typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi;
const whole = (n:unknown, lo:number, hi:number):n is number => least(n, lo, hi) && Number.isInteger(n);
const whos = ['foes', 'friends', 'self', 'all'];

function checkParts(fail:(why:string)=>never, list:unknown, artifact:boolean, falling:boolean, who:Who, depth = 1) {
  if (!Array.isArray(list) || !list.length || list.length > 8) fail('does must list 1 to 8 parts');
  if (depth > 4) fail('parts inside parts go 4 deep at most');
  for (const p of list as Part[]) {
    if ((p.do === 'harm' || p.do === 'mend') && !whole(p.n, 1, 3)) fail(p.do + '.n must be a whole number 1 to 3');
    if (p.do === 'push' && !whole(p.n, 1, 8)) fail('push.n must be a whole number 1 to 8');
    // Friends may be any player there is no quarrel with, so nothing for them hurts.
    if (who === 'friends' && (p.do === 'harm' || p.do === 'push' || p.do === 'has' && CONDITIONS[p.is!]?.steady?.harm)) fail((p.is ?? p.do) + ' is not for friends');
    if (p.do === 'has' && !least(p.seconds, 0.1, 3600)) fail('has.seconds must be 0.1 to 3600');
    if (p.do === 'burst') {
      if (!least(p.radius, 0.5, 6)) fail('burst.radius must be 0.5 to 6');
      if (p.who !== undefined && !whos.includes(p.who)) fail('burst.who must be one of ' + whos.join(', '));
    }
    if (p.do === 'revive' && (!falling || depth > 1 || !whole(p.n, 1, 3) || !least(p.down, 0, 5)))
      fail('revive goes with on falling, n 1 to 3 and down 0 to 5');
    if (p.do === 'other' && !artifact) fail('other is for artifacts');
    if (p.do === 'burst' || p.do === 'other') checkParts(fail, p.then, artifact, falling, p.do === 'other' ? 'foes' : p.who ?? who, depth + 1);
    else if (p.then !== undefined) fail(p.do + ' has nothing inside it');
  }
}

/** A game's usable items and artifacts, checked once when the module loads: by id.
 * An entry with a word the engine can't do is refused, never half done. */
export function checkUsables(list:unknown, armour:readonly string[]):Map<string, Entry> {
  const out = new Map<string, Entry>();
  if (list === undefined) return out;
  if (!Array.isArray(list)) throw Error('usables must be a list');
  for (const e of list as Entry[]) {
    const fail = (why:string):never => { throw Error('usable ' + e?.id + ': ' + why); };
    if (!e || typeof e.id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,47}$/.test(e.id)) fail('invalid id');
    if (out.has(e.id)) fail('is there twice');
    const lacks = missing(e);
    if (lacks.length) fail('this engine can\'t do ' + lacks.join(', '));
    if (isArtifact(e)) {
      if (!Array.isArray(e.slots) || !e.slots.length || e.slots.some(s => !armour.includes(s))) fail('slots must be some of the game\'s equipmentSlots');
      if (!events.has(e.on)) fail('on must be one of ' + [...events].join(', '));
      if (!least(e.cooldown, 1, 604_800)) fail('cooldown must be 1 to 604800 seconds');
      // One body gets up again by one of them at a time, however many it wears.
      if (e.on === 'falling' ? e.shares !== 'falling' : e.shares !== undefined) fail('shares must be "falling" for what is on falling, and left out otherwise');
    } else {
      if (!(e.kind in motions)) fail('unknown kind ' + e.kind);
      if (!whole(e.charges, 1, 8)) fail('charges must be 1 to 8');
      if (!least(e.every, 1, 86_400)) fail('every must be 1 to 86400 seconds');
      if (!least(e.cast, 0, 3)) fail('cast must be 0 to 3 seconds');
      if (!least(e.recover, 0.2, 5)) fail('recover must be 0.2 to 5 seconds');
      if (!(Object.values(motions) as string[]).includes(motionOf(e))) fail('unknown motion ' + e.motion);
      if (e.look !== undefined && !/^[a-z][a-z0-9_-]{0,31}$/.test(e.look)) fail('invalid look');
      if (e.ai !== undefined && !['foe', 'hurt', 'friend'].includes(e.ai)) fail('unknown ai ' + e.ai);
      const {form:f} = e;
      if (f.who !== undefined && !whos.includes(f.who)) fail('form.who must be one of ' + whos.join(', '));
      if (flies(f)) {
        if (!least(f.speed, 1, 120) || !least(f.range, 1, 64) || !least(f.gravity ?? 0, 0, 100) || !whole(f.through ?? 0, 0, 15))
          fail('a shot needs speed 1 to 120 and range 1 to 64, with gravity to 100 and through to 15');
        if (f.who !== 'foes' && f.who !== 'friends') fail('a shot is for foes or for friends');
      }
      if (f.kind === 'nova' && !least(f.radius, 0.5, 8)) fail('nova.radius must be 0.5 to 8');
      if (f.kind === 'trap' && (!least(f.arm, 0.5, 10) || !least(f.seconds, 1, 600) || !least(f.reach, 0.5, 3)))
        fail('a trap needs arm 0.5 to 10, seconds 1 to 600 and reach 0.5 to 3');
    }
    checkParts(fail, e.does, isArtifact(e), isArtifact(e) && e.on === 'falling', isArtifact(e) ? 'self' : e.form.who ?? 'foes');
    out.set(e.id, e);
  }
  return out;
}
export const flies = (f:Form) => f.kind === 'bolt' || f.kind === 'lob' || f.kind === 'lance';

/** The game's item definitions with its usable ones among them (items.ts): one for a quick
 * slot, or one that is worn. A game may give one of its own under the same id, for its worth. */
export function withUsables(defs:Defs, usables:ReadonlyMap<string, Entry>):Defs {
  const more = [...usables.values()].map((e):[string, ItemDef] => {
    const own = defs[e.id];
    if (own && (own.hand || own.resource || own.slots)) throw Error('usable ' + e.id + ' is already an item that is held or worn');
    return [e.id, {...own, ...(e.price === undefined ? {} : {price:e.price}), ...(isArtifact(e) ? {slots:e.slots} : {quick:true})}];
  });
  return more.length ? {...defs, ...Object.fromEntries(more)} : defs;
}

// ---- Charges ----
// One number for each: full, the server's time at which every charge is back. They
// come back one after another, so it also says how many there are now. In microseconds.
export type Charging = {max:number, every:bigint};
export const microsOf = (seconds:number) => BigInt(Math.round(seconds * 1e6));
export const chargingOf = (e:Entry):Charging => isArtifact(e) ? {max:1, every:microsOf(e.cooldown)} : {max:e.charges, every:microsOf(e.every)};

/** How many charges there are at now, with every one of them back at full. */
export function chargesLeft({max, every}:Charging, full:bigint, now:bigint):number {
  if (full <= now) return max;
  const gone = (full - now + every - 1n) / every;
  return gone >= BigInt(max) ? 0 : max - Number(gone);
}
/** When every one is back, after one more is spent at now. */
export const spent = ({every}:Charging, full:bigint, now:bigint):bigint => (full > now ? full : now) + every;
