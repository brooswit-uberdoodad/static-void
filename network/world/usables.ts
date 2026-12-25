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
import {CONDITIONS, within} from './effects';

// others: friends, without the user. Only for a burst.
export type Who = 'foes' | 'friends' | 'others' | 'self' | 'all';
export type Form = {
  // self: the user, at once. bolt: straight at the first one it can touch. lob:
  // in an arc, to where it lands. lance: straight through `through` bodies.
  // nova: everybody within `radius` of the user, unless a wall is between.
  // trap: laid at the user's feet, live after `arm` seconds, until somebody comes
  // within `reach` cells of it or `seconds` are over.
  // touch: the nearest one in front within `reach` cells. cone: everybody in front
  // within `reach` cells and `arc` degrees, unless a wall is between. coat: on the
  // weapon of the kit in use, drawn or put away: the next `hits` hits with it do this too.
  // fan: `count` bolts at once, spread level over `arc` degrees. once: together they reach
  // the same body once, by a hit or a burst, however deep that is; what waits (after, fell) may
  // hold no burst or spread then. spot: a ring on the floor where they aim, up to `range` cells off:
  // everybody within `radius` of it once `delay` seconds are over. line: a strip `length` cells
  // long there, across the way they look, for `seconds`: whoever comes onto it, once, and
  // again only after having left it. aura: goes with the user for `seconds`, everybody within
  // `radius` every `every` seconds, until the user falls or leaves.
  // volley: `count` bolts one after another, all the way they aimed, from wherever the user is by then.
  // chain: from the first it meets to the nearest other within `jump` cells that it can see, and on, `count`
  // of them in all and nobody twice. seeker: goes after the nearest it can see, however that one runs; with
  // seeks, the one nearest to the way they aimed, turning that many degrees a second at most.
  // returning: out to its range or a wall, and back to the user. Each way it reaches 1 + `through` bodies and
  // goes past the others. curve: how wide it is to look as it swings out. Checked and kept only: nothing sends or draws it yet.
  // A lob that bounces does so off walls and floors, so many times, and does what it does where it lands at
  // each of them (once: to nobody twice). One that sticks stays on what it hits, body or wall, for so many
  // seconds, and only then does what it does: to the one it is on, if they are still up and there, and where it is.
  // tether: ties the user to the one nearest to their aim within `reach` cells, for `seconds`: it does its part to that one as
  // it takes hold and every `every` seconds (1 if left out), what waits (after, fell) only as it takes hold. It breaks when either of them
  // falls or leaves, when they lose sight of each other, or when they are more than TIE_SLACK cells further apart than its reach.
  // who: foes, as a shot of theirs lands. friends, whoever may be helped: allies,
  // the user, and any player there is no quarrel with (character.ts maySupport).
  kind:string, who?:Who,
  speed?:number, range?:number, gravity?:number, through?:number,
  radius?:number,
  // keeps: it stays when somebody steps on it, for whoever comes next, and gives
  // each only conditions, anew once less than half of one is left.
  arm?:number, seconds?:number, reach?:number, keeps?:boolean,
  arc?:number, hits?:number,
  count?:number, once?:boolean, delay?:number, length?:number, every?:number,
  jump?:number, seeks?:number, bounces?:number, sticks?:number, curve?:number,
};
// What can be asked of somebody: down (knocked down), airborne, hurt (at half health
// or less), whole, alone (no friend within 6 cells), aided or ailing (under any good or
// bad condition), winding (up a blow or a use), mounted, climbing, unaware (an NPC after
// nobody), far (more than 8 cells from the user), a condition by its name, or health at most so much.
export type Test = string | {healthAtMost:number};
export type Part = {
  // harm, mend: n health off or back. push: n Impact with the harm beside it, or
  // alone. burst: what is in `then` to everybody (who) within `radius` of there.
  // has: a condition (effects.ts CONDITIONS) for `seconds`. cleanse, strip: ends
  // the bad ones, or the good ones. revive: up again with n health after lying
  // down for `down` seconds, only for what is on falling. other: `then` to the
  // other one in an artifact's event. veil: unseen by foes for `seconds`, or until it
  // strikes. zone: does `then` to everybody (who) within `radius` of there every
  // `every` seconds, for `seconds`. halo: takes the next `takes` harm meant for
  // friends within `radius`, for `seconds`. reveal: the user's side sees everybody
  // within `radius`, for `seconds`. breach: n blows to the blocks of a building
  // within `radius`. when: `then`, if that is so of them (Test); ends: that
  // condition is used up by it. look: what kind of shot is drawn for what lies there.
  // user: `then` to the user, once a use, if it reached anybody. after: `then` to them
  // once `seconds` are over, wherever they are by then. fell: `then` where they fall, if
  // they go down within `seconds`. steal: one good condition of theirs is the user's.
  // hand: the user's bad ones are theirs. spread: the bad ones on them, on every foe within
  // `radius` too. pull: dragged n cells toward where it came from. lift: thrown straight up
  // at n cells a second. blink: up to n cells at once the way the user looks, or for anybody
  // else away from there. scatter: n cells or a little less, whichever way. swap: they and the
  // user change places. fetch: they are beside the user. anchor: where they are as this begins
  // holds them: back there once `seconds` are over, or as soon as it is done to them again.
  // leap: off their feet, `up` and `out` cells a second the way of a blink, or backwards for
  // less than 0. hook: the user is hauled to where the shot stops, or turns to come back (places.ts
  // has all of these). most: a burst does it to so many at most, the nearest of those it
  // would do something for.
  // Only an artifact does these four. absorb: the hit or the landing it answers does no harm
  // and throws nobody. linger: what would have it go down leaves it at 1 health, and
  // nothing can hurt or mend it, until `seconds` are over; then it goes down, unless a hit
  // of its own hurt a foe before. refund: a wait shorter by `seconds` for what was thrown
  // (what: this), or `charges` back for all in its quick slots (what: quick). recharge, in
  // while: each charge of that kind of item (what) is back sooner by that part of its time (by).
  // reach, in while: it picks things up from further off, by that part of how far it could (by).
  // takeFor: the hit a friend would fall to is its wearer's instead.
  // raise: blocks conjured up in that shape (shapes) for `seconds`, the way its user aims (conjured.ts).
  // decoy: a likeness of its user that does that (act) for `seconds`, or until anything hits it: it stands, runs the way
  // its user aims, or fights without hurting anybody (likeness.ts). noise: foes within `radius` who have nobody to fight come to look.
  // call: one of that kind (the pack's callings) fights beside its user for `seconds` (called.ts).
  // taunt: an AI goes for the user before its other foes for `seconds`. quit: an AI forgets whom it is after for `seconds`,
  // or until that one hurts it.
  // Whom a burst, a zone or a when doesn't name (who), it has from what it is inside of (effects.ts within).
  do:string, n?:number, radius?:number, who?:Who, is?:string, seconds?:number, down?:number, then?:Part[],
  every?:number, takes?:number, if?:Test, ends?:boolean, look?:string,
  most?:number, what?:string, charges?:number, by?:number, up?:number, out?:number, shape?:string, act?:string, kind?:string,
};
export type Usable = {id:string, kind:'potion' | 'scroll' | 'throwable' | 'device',
  charges:number, every:number, cast:number, recover:number, motion?:string, form:Form, does:Part[], look?:string,
  // When an NPC that has one uses it: with a foe in range, hurt itself, or with a hurt friend in reach.
  ai?:'foe' | 'hurt' | 'friend', price?:number};
// Either on, an event, with what it then does and how long it rests, or while:
// conditions its wearer has, or sooner charges, for as long as it is worn. if: only while
// that is so of the wearer, or, on an event, of the other one in it. cause: only for a
// strike (a swing, a counter, a bash, a kick), or only for a shot.
export type Artifact = {id:string, kind:'artifact', slots:string[], on?:string, cause?:'strike' | 'shot', cooldown?:number, shares?:string, does?:Part[],
  // seconds: how long it has to stand still (on still). radius: how near a friend has to be (on friendFalling).
  seconds?:number, radius?:number,
  while?:Lasts[], if?:Test | {other:Test}, price?:number};
export type Lasts = {do:'has', is:string} | {do:'recharge', what:Usable['kind'], by:number} | {do:'reach', by:number};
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
const forms = new Set(['self', 'bolt', 'lob', 'lance', 'nova', 'trap', 'touch', 'cone', 'coat', 'fan', 'spot', 'line', 'aura', 'volley', 'chain', 'seeker', 'returning', 'tether']);
const parts = new Set(['harm', 'mend', 'push', 'burst', 'has', 'cleanse', 'strip', 'revive', 'other', 'veil', 'zone', 'halo', 'reveal', 'breach', 'when',
  'user', 'after', 'fell', 'steal', 'hand', 'spread', 'pull', 'lift', 'absorb', 'linger', 'refund', 'recharge', 'blink', 'scatter', 'swap', 'anchor', 'leap', 'fetch', 'hook', 'raise', 'decoy', 'noise', 'call', 'taunt', 'quit', 'fog', 'lamp', 'reach', 'takeFor']);
// Those that do what they do over and over, or in many places at once: nothing of theirs lies down.
const over = new Set(['fan', 'line', 'aura', 'volley', 'chain', 'tether']);
const shots = new Set(['bolt', 'lob', 'lance', 'fan', 'volley', 'chain', 'seeker', 'returning']);
// Those that stop somewhere, and only there.
const hauls = new Set(['bolt', 'lob', 'lance', 'seeker', 'returning']);
const lying = new Set(['zone', 'halo', 'reveal', 'breach', 'fog', 'lamp']);
// What a likeness does (likeness.ts).
const acts = ['stand', 'run', 'fight'];
// The shapes of blocks there are to raise (conjured.ts shapeOf).
export const shapes = ['wall', 'ring', 'pillar', 'steps', 'bridge', 'dome'] as const;
export type Shape = typeof shapes[number];
const inner = new Set(['burst', 'other', 'zone', 'when', 'user', 'after', 'fell']);
// What takes from somebody, moves them or turns their mind: never for friends.
const rough = new Set(['harm', 'push', 'steal', 'hand', 'spread', 'pull', 'lift', 'taunt', 'quit']);
export const tests = new Set(['down', 'airborne', 'hurt', 'whole', 'alone', 'aided', 'ailing', 'winding', 'mounted', 'climbing', 'unaware', 'far', 'blocking', 'duel', 'sprinted']);
// What is drawn for what lies on the floor, unless the part says (look).
export const lyingLooks = {zone:'sigil', halo:'halo', reveal:'eye', veil:'veil'} as const;
// What an artifact answers, all of it its wearer's. falling: a hit would have it go down. struck: hurt
// by somebody. felled: it put somebody down. low: down to its last health. blocked: a shield
// took a strike. hit: a swing or a counter of its own got to somebody, shotHit: a shot of its
// weapon, thrownHit: a throwable for foes, bashed: a bash. afflicted: something bad took hold of it.
// gaveHealth: it mended somebody else. drank, usedScroll: a potion or a scroll of its own went
// off. landing: it is about to be hurt by a landing (absorb), or was. juked: sprinting, it turned off to the
// side. airJump: it asked for a jump in the air, and there was nothing to jump off. still: it has stood in one
// place for `seconds`, and nothing hurt it. friendFalling: a hit would have a friend within `radius` go down.
const events = new Set(['falling', 'struck', 'felled', 'low', 'blocked', 'hit', 'shotHit', 'thrownHit', 'afflicted', 'gaveHealth', 'drank', 'usedScroll', 'landing', 'bashed', 'juked', 'airJump', 'still', 'friendFalling']);
// Those with nobody else in them, and those that come by a strike or by a shot.
const lonely = new Set(['low', 'afflicted', 'drank', 'usedScroll', 'landing', 'juked', 'airJump', 'still']), caused = new Set(['struck', 'blocked']);
const fields = {
  usable:['id', 'kind', 'charges', 'every', 'cast', 'recover', 'motion', 'form', 'does', 'look', 'ai', 'price'],
  artifact:['id', 'kind', 'slots', 'on', 'cause', 'cooldown', 'shares', 'does', 'while', 'if', 'seconds', 'radius', 'price'],
  form:['kind', 'who', 'speed', 'range', 'gravity', 'through', 'radius', 'arm', 'seconds', 'reach', 'keeps', 'arc', 'hits', 'count', 'once', 'delay', 'length', 'every', 'jump', 'seeks', 'bounces', 'sticks', 'curve'],
  part:['do', 'n', 'radius', 'who', 'is', 'seconds', 'down', 'then', 'every', 'takes', 'if', 'ends', 'look', 'most', 'what', 'charges', 'by', 'up', 'out', 'shape', 'act', 'kind'],
};

/** The words an entry uses that this engine can't do yet, each once: none when it
 * is ready. A build leaves an entry out while there are any (checkUsables refuses it). */
export function missing(entry:Record<string, unknown>):string[] {
  const out = new Set<string>();
  const known = (o:Record<string, unknown>, names:string[]) => { for (const k of Object.keys(o)) if (!names.includes(k)) out.add(k); };
  const asks = (test:unknown) => {
    if (typeof test === 'string') { if (!tests.has(test) && !CONDITIONS[test]) out.add(test); }
    else if (test && typeof test === 'object') known(test as Record<string, unknown>, ['healthAtMost']);
  };
  const walk = (list:unknown) => { for (const p of Array.isArray(list) ? list as Record<string, unknown>[] : []) {
    if (!parts.has(String(p.do))) out.add(String(p.do)); else known(p, fields.part);
    if (p.do === 'has' && !CONDITIONS[String(p.is)]) out.add(String(p.is));
    asks(p.if);
    walk(p.then);
  } };
  if (entry.kind === 'artifact') {
    known(entry, fields.artifact);
    if (entry.on !== undefined && !events.has(String(entry.on))) out.add(String(entry.on));
    // No shield takes a shot, so nothing would ever set that off.
    if (entry.on === 'blocked' && entry.cause === 'shot') out.add('shot');
    const of = entry.if as {other?:unknown} | undefined;
    asks(of && typeof of === 'object' && 'other' in of ? of.other : of);
    walk(entry.while);
  } else {
    known(entry, fields.usable);
    const form = (entry.form ?? {}) as Record<string, unknown>;
    if (!forms.has(String(form.kind))) out.add(String(form.kind));
    else known(form, fields.form);
  }
  walk(entry.does);
  return [...out].sort();
}

const least = (n:unknown, lo:number, hi:number):n is number => typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi;
const whole = (n:unknown, lo:number, hi:number):n is number => least(n, lo, hi) && Number.isInteger(n);
const whos = ['foes', 'friends', 'self', 'all'];

function checkTest(fail:(why:string)=>never, test:unknown) {
  if (typeof test === 'string' ? !tests.has(test) && !CONDITIONS[test] : !whole((test as {healthAtMost?:unknown} | undefined)?.healthAtMost, 1, 1000))
    fail('if must be one of ' + [...tests].join(', ') + ', a condition, or {healthAtMost:n}');
}

const naming = new Set(['burst', 'zone', 'when']);
/** Whom what an entry does round a place is for, where nothing says. */
export const roundOf = (e:Entry):Who => isArtifact(e) || (e.form.who ?? 'self') === 'self' ? 'foes' : e.form.who!;

// artifact, falling: what kind of entry it is in. who: whom it is for (within). mine: on
// the user themselves. on: the event it answers. round: inside a burst or a zone, where nothing more is laid down.
type Place = {artifact:boolean, falling:boolean, on?:string, who:Who, mine:boolean, depth:number, round:boolean, volley?:boolean};
function checkParts(fail:(why:string)=>never, list:unknown, at:Place) {
  const {artifact, falling, on, who, mine, depth, round} = at;
  if (!Array.isArray(list) || !list.length || list.length > 8) fail('does must list 1 to 8 parts');
  if (depth > 4) fail('parts inside parts go 4 deep at most');
  for (const p of list as Part[]) {
    if ((p.do === 'harm' || p.do === 'mend') && !whole(p.n, 1, 3)) fail(p.do + '.n must be a whole number 1 to 3');
    if (p.do === 'push' && !whole(p.n, 1, 8)) fail('push.n must be a whole number 1 to 8');
    // Friends may be any player there is no quarrel with, so nothing for them hurts.
    if ((who === 'friends' || who === 'others') && (rough.has(p.do) || p.do === 'has' && CONDITIONS[p.is!]?.bad)) fail((p.is ?? p.do) + ' is not for friends');
    if (p.do === 'has' && !least(p.seconds, 0.1, 3600)) fail('has.seconds must be 0.1 to 3600');
    if ((p.do === 'taunt' || p.do === 'quit') && !least(p.seconds, 0.5, 60)) fail(p.do + '.seconds must be 0.5 to 60');
    if (p.do === 'has' && CONDITIONS[p.is!]?.held || p.ends && CONDITIONS[p.if as string]?.held) fail((p.is ?? p.if) + ' is the engine\'s own to give and to end');
    if (p.do === 'burst' && !least(p.radius, 0.5, 6)) fail('burst.radius must be 0.5 to 6');
    if (p.do === 'veil' && !least(p.seconds, 0.5, 60)) fail('veil.seconds must be 0.5 to 60');
    if (p.do === 'zone' && !(least(p.radius, 0.5, 6) && least(p.seconds, 1, 60) && least(p.every, 0.5, 10)))
      fail('a zone needs radius 0.5 to 6, seconds 1 to 60 and every 0.5 to 10');
    if (p.do === 'halo' && !(least(p.radius, 0.5, 6) && least(p.seconds, 1, 60) && whole(p.takes, 1, 6)))
      fail('a halo needs radius 0.5 to 6, seconds 1 to 60 and takes 1 to 6');
    if (p.do === 'reveal' && !(least(p.radius, 0.5, 16) && least(p.seconds, 1, 60))) fail('a reveal needs radius 0.5 to 16 and seconds 1 to 60');
    if (p.do === 'breach' && !(whole(p.n, 1, 6) && least(p.radius, 0.5, 2))) fail('a breach needs n 1 to 6 and radius 0.5 to 2');
    if (p.do === 'fog' && !(least(p.radius, 0.5, 8) && least(p.seconds, 1, 60))) fail('a fog needs radius 0.5 to 8 and seconds 1 to 60');
    if (p.do === 'lamp' && !(least(p.radius, 0.5, 16) && least(p.seconds, 1, 60))) fail('a lamp needs radius 0.5 to 16 and seconds 1 to 60');
    // A volley's few bolts may each leave a light: nothing comes of those but light.
    if (lying.has(p.do) && round && !(p.do === 'lamp' && at.volley)) fail(p.do + ' can\'t be inside a burst or a zone, nor in a fan, a volley, a chain, a line, an aura or a tether');
    if (p.who !== undefined && !naming.has(p.do)) fail('who goes with ' + [...naming].join(', ') + ', not with ' + p.do);
    if (p.who !== undefined && !(whos.includes(p.who) || p.who === 'others' && p.do === 'burst')) fail(p.do + '.who must be one of ' + whos.join(', ') + ', or others for a burst');
    if (p.most !== undefined && !(p.do === 'burst' && whole(p.most, 1, 8))) fail('most goes with burst, a whole number 1 to 8');
    if (p.look !== undefined && !(p.do in lyingLooks && /^[a-z][a-z0-9_-]{0,31}$/.test(p.look))) fail('invalid look in ' + p.do);
    if (p.do === 'when') {
      checkTest(fail, p.if);
      if (p.ends && !(typeof p.if === 'string' && CONDITIONS[p.if])) fail('when.ends goes with a condition');
    } else if (p.if !== undefined || p.ends !== undefined) fail('if and ends go with when');
    if (p.do === 'revive' && (!falling || depth > 1 || !whole(p.n, 1, 3) || !least(p.down, 0, 5)))
      fail('revive goes with on falling, n 1 to 3 and down 0 to 5');
    if (p.do === 'linger' && (!falling || depth > 1 || !least(p.seconds, 1, 10))) fail('linger goes with on falling, for 1 to 10 seconds');
    if (p.do === 'absorb' && (depth > 1 || on !== 'struck' && on !== 'landing')) fail('absorb goes with on struck or on landing');
    if (p.do === 'refund' && !(artifact && mine && (p.what === 'this' ? on === 'thrownHit' && least(p.seconds, 0.5, 600) && p.charges === undefined
      : p.what === 'quick' && whole(p.charges, 1, 4) && p.seconds === undefined)))
      fail('refund is for an artifact\'s wearer: what this on thrownHit with seconds 0.5 to 600, or what quick with charges 1 to 4');
    if (p.do === 'recharge' || p.do === 'reach') fail(p.do + ' goes in while');
    if (p.do === 'takeFor' && (on !== 'friendFalling' || depth > 1)) fail('takeFor goes with on friendFalling');
    if (p.if === 'sprinted') fail('sprinted is what an artifact itself asks of its wearer');
    if (p.what !== undefined && p.do !== 'refund' || p.charges !== undefined && p.do !== 'refund' || p.by !== undefined) fail(p.do + ' has no what, charges or by');
    if (p.do === 'other' && !artifact) fail('other is for artifacts');
    if (p.do === 'other' && lonely.has(on!)) fail('there is no other one on ' + on);
    if (p.do === 'after' && !least(p.seconds, 0.5, 30)) fail('after.seconds must be 0.5 to 30');
    if (p.do === 'fell' && !least(p.seconds, 1, 60)) fail('fell.seconds must be 1 to 60');
    if (p.do === 'spread' && !least(p.radius, 0.5, 6)) fail('spread.radius must be 0.5 to 6');
    if (p.do === 'pull' && !whole(p.n, 1, 8)) fail('pull.n must be a whole number 1 to 8');
    if (p.do === 'lift' && !least(p.n, 1, 12)) fail('lift.n must be 1 to 12');
    if (p.do === 'blink' && !whole(p.n, 1, 12)) fail('blink.n must be a whole number 1 to 12');
    if (p.do === 'scatter' && !whole(p.n, 1, 16)) fail('scatter.n must be a whole number 1 to 16');
    if (p.do === 'anchor' && !least(p.seconds, 0.5, 30)) fail('anchor.seconds must be 0.5 to 30');
    if (p.do === 'leap' ? !least(p.up, 1, 12) || !least(p.out, -13, 13) : p.up !== undefined || p.out !== undefined) fail('up 1 to 12 and out -13 to 13 go with leap, and both are needed');
    // An artifact goes off by itself, with nobody aiming.
    if (artifact && mine && (p.do === 'blink' || p.do === 'leap' && p.out)) fail(p.do + ' needs a way to go, which an artifact\'s wearer doesn\'t give');
    if (p.do === 'raise' && !(shapes.includes(p.shape as Shape) && least(p.seconds, 1, 60))) fail('a raise needs seconds 1 to 60 and a shape, one of ' + shapes.join(', '));
    if (p.shape !== undefined && p.do !== 'raise') fail('shape goes with raise');
    if (p.do === 'decoy' && !(acts.includes(p.act!) && least(p.seconds, 1, 60))) fail('a decoy needs seconds 1 to 60 and an act, one of ' + acts.join(', '));
    if (p.act !== undefined && p.do !== 'decoy') fail('act goes with decoy');
    if (p.do === 'call' && !(typeof p.kind === 'string' && least(p.seconds, 1, 60))) fail('a call needs a kind and seconds 1 to 60');
    if (p.kind !== undefined && p.do !== 'call') fail('kind goes with call');
    if (p.do === 'noise' && !least(p.radius, 1, 32)) fail('noise.radius must be 1 to 32');
    if (p.do === 'noise' && round) fail('a noise is made once, not over and over or in many places');
    if (p.do === 'user' && artifact) fail('an artifact\'s user is whom it is on, so user is not for one');
    if (mine && ['user', 'steal', 'hand', 'pull', 'swap', 'fetch', 'taunt', 'quit'].includes(p.do)) fail(p.do + ' needs somebody other than the user');
    if (inner.has(p.do)) checkParts(fail, p.then, {artifact, falling, on, who:within(p, who), depth:depth + 1, round:round || p.do === 'burst' || p.do === 'zone',
      mine:p.do === 'user' || mine && !['other', 'burst', 'zone'].includes(p.do)});
    else if (p.then !== undefined) fail(p.do + ' has nothing inside it');
  }
}
/** Every part of a list, whatever it is inside of. */
export const everyPart = (list:readonly Part[]):Part[] => list.flatMap(p => [p, ...everyPart(p.then ?? [])]);
/** The one zone an entry leaves, if any, and whom it is for. */
export function zoneOf(e:Entry):{zone:Part, who:Who} | undefined {
  const find = (list:readonly Part[], who:Who):{zone:Part, who:Who} | undefined => {
    for (const p of list) {
      const found = p.do === 'zone' ? {zone:p, who:within(p, who)} : find(p.then ?? [], within(p, who));
      if (found) return found;
    }
    return undefined;
  };
  return find(e.does ?? [], roundOf(e));
}

const lasting = (is:string) => { const c = CONDITIONS[is]; return !!c && !c.bad && !c.left && !c.steady && !c.rests && !c.brief; };
const lasts = (p:Lasts) => p.do === 'has' ? Object.keys(p).length === 2 && lasting(p.is) : p.do === 'reach' ? Object.keys(p).length === 2 && least(p.by, 0.1, 2) : p.do === 'recharge' && Object.keys(p).length === 3 && p.what in motions && least(p.by, 0.05, 0.5);

/** A game's usable items and artifacts, checked once when the module loads: by id.
 * An entry with a word the engine can't do is refused, never half done.
 * raises: whether the game has the blocks to conjure up (pack.ts conjured), calls: whom it has to call (callings). */
export function checkUsables(list:unknown, armour:readonly string[], raises = false, calls:readonly string[] = []):Map<string, Entry> {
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
      const {if:asked} = e, of = asked && typeof asked === 'object' && 'other' in asked ? asked.other : asked;
      if (asked !== undefined) checkTest(fail, of);
      if (of === 'sprinted' && of !== asked) fail('sprinted is what an artifact itself asks of its wearer');
      if (e.on === 'still' ? !least(e.seconds, 1, 60) : e.seconds !== undefined) fail('seconds, 1 to 60, goes with on still');
      if (e.on === 'friendFalling' ? !least(e.radius, 1, 16) : e.radius !== undefined) fail('radius, 1 to 16, goes with on friendFalling');
      if (e.while) {
        if (e.on !== undefined || e.cooldown !== undefined || e.does !== undefined || e.shares !== undefined || e.cause !== undefined) fail('while goes without on, cause, cooldown, shares and does');
        if (of !== asked) fail('there is no other one beside while');
        // What counts hits, runs on a clock or is bad for them can't be there for good.
        if (!Array.isArray(e.while) || !e.while.length || !e.while.every(lasts))
          fail('while must list conditions, of ' + Object.keys(CONDITIONS).filter(lasting).join(', ') + ', or recharge with what a kind of item and by 0.05 to 0.5, or reach with by 0.1 to 2');
        out.set(e.id, e);
        continue;
      }
      if (!events.has(e.on!)) fail('on must be one of ' + [...events].join(', '));
      if (e.cause !== undefined && !(caused.has(e.on!) && (e.cause === 'strike' || e.cause === 'shot'))) fail('cause is strike or shot, and goes with on struck and on blocked');
      if (of !== asked && lonely.has(e.on!)) fail('there is no other one on ' + e.on);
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
      if ((f.kind === 'touch' || f.kind === 'cone') && f.who !== 'foes' && f.who !== 'friends') fail('a ' + f.kind + ' is for foes or for friends');
      if (f.kind === 'touch' && !least(f.reach, 0.5, 3)) fail('touch.reach must be 0.5 to 3');
      if (f.kind === 'cone' && !(least(f.reach, 1, 10) && least(f.arc, 10, 180))) fail('a cone needs reach 1 to 10 and arc 10 to 180');
      if (f.kind === 'coat' && !(whole(f.hits, 1, 8) && f.who === 'foes')) fail('a coat needs hits 1 to 8 and is for foes');
      if (f.kind === 'fan' && !(whole(f.count, 2, 9) && least(f.arc, 10, 120) && f.who === 'foes')) fail('a fan needs count 2 to 9 and arc 10 to 120, and is for foes');
      if (f.once !== undefined && (f.kind !== 'fan' && !f.bounces || typeof f.once !== 'boolean')) fail('once is for a fan or a lob that bounces');
      if (f.kind === 'volley' && !whole(f.count, 2, 9)) fail('a volley needs count 2 to 9');
      if (f.kind === 'chain' && !(whole(f.count, 2, 8) && least(f.jump, 1, 12))) fail('a chain needs count 2 to 8 and jump 1 to 12');
      if ((f.kind === 'chain' || f.kind === 'seeker') && f.through || (f.kind === 'chain' || f.kind === 'seeker' || f.kind === 'returning') && f.gravity) fail('a ' + f.kind + ' has no gravity' + (f.kind === 'returning' ? '' : ' and goes through nobody'));
      if (f.jump !== undefined && f.kind !== 'chain') fail('jump is for a chain');
      if (f.seeks !== undefined && !(f.kind === 'seeker' && least(f.seeks, 10, 720))) fail('seeks is for a seeker, 10 to 720 degrees a second');
      if (f.curve !== undefined && !(f.kind === 'returning' && least(f.curve, 0, 90))) fail('curve is for a returning, 0 to 90 degrees');
      if (f.bounces !== undefined && !(f.kind === 'lob' && whole(f.bounces, 1, 6))) fail('bounces is for a lob, a whole number 1 to 6');
      if (f.sticks !== undefined && !(f.kind === 'lob' && least(f.sticks, 0.5, 5) && !f.bounces && !f.through)) fail('sticks is for a lob that neither bounces nor goes through anybody, 0.5 to 5 seconds');
      if ((f.kind === 'spot' || f.kind === 'line') && (!least(f.range, 1, 32) || f.who !== 'foes' && f.who !== 'friends')) fail('a ' + f.kind + ' needs range 1 to 32 and is for foes or for friends');
      if (f.kind === 'spot' && !(least(f.radius, 0.5, 6) && least(f.delay, 0.2, 5))) fail('a spot needs radius 0.5 to 6 and delay 0.2 to 5');
      if (f.kind === 'line' && !(least(f.length, 1, 12) && least(f.seconds, 1, 60))) fail('a line needs length 1 to 12 and seconds 1 to 60');
      if (f.kind === 'aura' && !(least(f.radius, 0.5, 8) && least(f.seconds, 1, 60) && least(f.every, 0.5, 10))) fail('an aura needs radius 0.5 to 8, seconds 1 to 60 and every 0.5 to 10');
      if (f.kind === 'tether' && !(least(f.reach, 1, 16) && least(f.seconds, 1, 60) && (f.every === undefined || least(f.every, 0.5, 10)) && (f.who === 'foes' || f.who === 'friends')))
        fail('a tether needs reach 1 to 16 and seconds 1 to 60, every 0.5 to 10 if it has one, and is for foes or for friends');
      if (f.keeps !== undefined && (f.kind !== 'trap' || typeof f.keeps !== 'boolean')) fail('keeps is for a trap');
      if (f.keeps && !e.does.every(p => p.do === 'has')) fail('a trap that keeps gives conditions only');
      if (f.kind === 'trap' && Array.isArray(e.does) && everyPart(e.does).some(p => p.do === 'breach')) fail('a trap does nothing to a building');
    }
    checkParts(fail, e.does, {artifact:isArtifact(e), falling:isArtifact(e) && e.on === 'falling', on:isArtifact(e) ? e.on : undefined, who:roundOf(e),
      mine:isArtifact(e) || e.form.kind === 'self', depth:1, round:!isArtifact(e) && over.has(e.form.kind), volley:!isArtifact(e) && e.form.kind === 'volley'});
    if (everyPart(e.does ?? []).some(p => p.do === 'has' && p.is === 'linked') && (isArtifact(e) || e.form.kind !== 'tether')) fail('linked is for a tether');
    if (!isArtifact(e) && (e.form.kind === 'fan' || e.form.kind === 'volley' || e.form.kind === 'line') && everyPart(e.does).some(p => p.do === 'user')) fail('a ' + e.form.kind + ' does nothing to its user');
    if (!isArtifact(e) && e.form.once && everyPart(e.does).some(p => p.most !== undefined)) fail('a ' + e.form.kind + ' with once goes without most');
    if (!isArtifact(e) && e.form.once && everyPart(e.does).some(p => (p.do === 'after' || p.do === 'fell') && everyPart(p.then ?? []).some(q => q.do === 'burst' || q.do === 'spread')))
      fail('a ' + e.form.kind + ' with once reaches nobody twice, so no burst or spread can wait inside its after or fell');
    // Whom it goes on to is whom it reached, and nobody is reached twice.
    if (!isArtifact(e) && e.form.kind === 'chain' && everyPart(e.does).some(p => p.do === 'burst' || p.do === 'spread')) fail('a chain has no burst or spread: it goes from one to the next by itself');
    const hooks = everyPart(e.does!).filter(p => p.do === 'hook').length;
    if (hooks && (isArtifact(e) || !hauls.has(e.form.kind) || e.form.bounces || hooks > 1 || !e.does.some(p => p.do === 'hook')))
      fail('one hook goes with a shot that stops once: right inside does, of a ' + [...hauls].join(', ') + ', without bounces');
    const raised = everyPart(e.does!).filter(p => p.do === 'raise').length;
    if (raised && (isArtifact(e) || e.form.kind !== 'self' && e.form.kind !== 'spot' || raised > 1 || !e.does.some(p => p.do === 'raise')))
      fail('one raise goes with a self or a spot, right inside does');
    if (raised && (e as Usable).form.kind === 'self' && ['wall', 'bridge'].includes(raising(e)!.shape!)) fail('a wall and a bridge go up on a spot: their user stands where they would');
    if (raised && !raises) fail('raise needs a game with towns, and the blocks to raise in its conjured');
    const decoys = everyPart(e.does!).filter(p => p.do === 'decoy').length;
    if (decoys && (isArtifact(e) || e.form.kind !== 'self' && e.form.kind !== 'spot' && !(e.form.kind === 'lob' && !e.form.bounces) || decoys > 1 || !doubling(e)))
      fail('one decoy goes with a self, a spot, or a lob without bounces, right inside does');
    const called = everyPart(e.does!).filter(p => p.do === 'call');
    if (called.length && (isArtifact(e) || e.form.kind !== 'self' && e.form.kind !== 'spot' || called.length > 1 || !calling(e))) fail('one call goes with a self or a spot, right inside does');
    if (called.some(p => !calls.includes(p.kind!))) fail('calls a ' + called[0].kind + ', which the pack\'s callings don\'t have');
    if (isArtifact(e) && e.on === 'falling' && e.does!.filter(p => p.do === 'revive' || p.do === 'linger').length !== 1) fail('on falling needs one revive or one linger');
    if (isArtifact(e) && e.on === 'friendFalling' && e.does!.filter(p => p.do === 'takeFor').length !== 1) fail('on friendFalling needs one takeFor');
    if (everyPart(e.does!).filter(p => p.do === 'zone').length > 1) fail('leaves one zone at most');
    if (everyPart(e.does!).filter(p => p.do === 'user').length > 1) fail('names the user once at most');
    out.set(e.id, e);
  }
  return out;
}
/** Whether it takes its user the way they look. */
export const heads = ({form, does}:Usable) => everyPart(form.kind === 'self' ? does : everyPart(does).flatMap(p => p.do === 'user' ? p.then! : []))
  .some(p => p.do === 'blink' || p.do === 'leap' && !!p.out);
/** What it raises, if anything. */
export const raising = ({does}:{does?:readonly Part[]}) => does?.find(p => p.do === 'raise');
/** The likeness it leaves, if any. */
export const doubling = ({does}:{does?:readonly Part[]}) => does?.find(p => p.do === 'decoy');
/** Whom it calls, if anybody. */
export const calling = ({does}:{does?:readonly Part[]}) => does?.find(p => p.do === 'call');
/** Whether it matters which way its user looks, though it isn't sent there. */
export const faces = (e:Usable) => heads(e) || !!raising(e) || doubling(e)?.act === 'run';
export const flies = (f:Form) => shots.has(f.kind);
/** Whether it is put on the floor where its user aims. */
export const aground = (f:Form) => f.kind === 'spot' || f.kind === 'line';
/** Whether it goes the way its user looks. */
export const aims = (f:Form) => flies(f) || aground(f) || f.kind === 'touch' || f.kind === 'cone' || f.kind === 'tether';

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
export const chargingOf = (e:Entry):Charging => isArtifact(e) ? {max:1, every:microsOf(e.cooldown ?? 0)} : {max:e.charges, every:microsOf(e.every)};

/** How many charges there are at now, with every one of them back at full. */
export function chargesLeft({max, every}:Charging, full:bigint, now:bigint):number {
  if (full <= now) return max;
  const gone = (full - now + every - 1n) / every;
  return gone >= BigInt(max) ? 0 : max - Number(gone);
}
/** When every one is back, after one more is spent at now. by: the part of its time that this
 * one is back sooner, though never so soon that it counts as one that wasn't spent. */
export function spent({every}:Charging, full:bigint, now:bigint, by = 0):bigint {
  const from = full > now ? full : now, gone = (from - now + every - 1n) / every;
  const to = from + every - BigInt(Math.round(Number(every) * by)), most = now + gone*every + 1n;
  return to > most ? to : most;
}
