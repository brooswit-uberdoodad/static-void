// What a usable item does once it reaches somebody (usables.ts Part): one
// interpreter for every potion, scroll, throwable, device and artifact, for
// players and NPCs alike. It decides what and in which order; whose health that
// is, who is a foe of whom and what a hit then does are the engine's (Hands), the
// same as for a swing or a shot. Pure: it keeps no rows itself.
import {type Vec} from './arrow';
import {type Part, type Test, type Who} from './usables';

// ---- Conditions ----
// What a body can have for a while, one of each name at most. All their numbers are here.
export type Condition = {
  /** cleanse ends the bad ones, strip the good ones. */
  bad:boolean,
  /** n off (harm) or back (mend) every so many seconds. spares: never the last point. */
  steady?:{every:number, harm?:number, mend?:number, spares?:boolean},
  /** How much it has left to give: harm it takes, or hits it counts. It ends with the last. */
  left?:number,
  /** Ends when it is hurt. */
  fragile?:boolean,
  /** Can't be put again for this many seconds after it ends. */
  rests?:number,
};
export const CONDITIONS:Readonly<Record<string, Condition>> = {
  burning:   {bad:true, steady:{every:2, harm:1}},
  poisoned:  {bad:true, steady:{every:3, harm:1, spares:true}},
  withered:  {bad:true},                 // can't be mended
  brittle:   {bad:true, left:1},         // the next hit on it has BRITTLE more Impact
  marked:    {bad:true, left:1},         // can't hide; the next hit on it does MARKED more harm
  silenced:  {bad:true, rests:6},        // no quick items, and no staff or wand (items.ts magic)
  slowed:    {bad:true},                 // walks at SLOWED of its speed, and can't sprint (walk.ts laden)
  regrowing: {bad:false, steady:{every:4, mend:1}, fragile:true},
  shelled:   {bad:false, left:2},        // takes the next 2 harm meant for it
  steadfast: {bad:false},                // isn't thrown, dragged or knocked down
  unburnt:   {bad:false},                // steady harm does nothing to it
  keen:      {bad:false, left:1},        // its next hit does KEEN more harm
  forceful:  {bad:false},                // its hits have FORCEFUL more Impact
};
export const BRITTLE = 2, MARKED = 1, KEEN = 1, FORCEFUL = 1;
// StaticVoidWalk.Slowed is the same for a player's own client.
export const SLOWED = 0.5;

// ---- The interpreter ----
/** What the engine does for it: B is somebody, as they are now. Each says nothing to one who is gone. */
export interface Hands<B> {
  harm(b:B, n:number, impact:number, from:Vec):void;
  mend(b:B, n:number):void;
  put(b:B, is:string, seconds:number):void;
  end(b:B, bad:boolean):void;
  /** Unseen by its foes for a while. */
  veil(b:B, part:Part):void;
  /** Whether that is so of it (usables.ts Test). */
  is(b:B, test:Test):boolean;
  /** That condition of it is used up. */
  uses(b:B, is:string):void;
  /** A zone, a halo or a reveal, on the floor under there. */
  lay(part:Part, at:Vec):void;
  /** n blows to every block of a building within radius of there, as a siege shot's. */
  breach(at:Vec, n:number, radius:number):void;
  /** Everybody that it reaches (who) within radius of there with no wall between. */
  near(at:Vec, radius:number, who:Who):B[];
  /** Where it is, a little off its floor; undefined once it is gone. */
  where(b:B):Vec | undefined;
}
/** The parts that happen at a place, not to a body. */
const lies = (p:Part) => p.do === 'zone' || p.do === 'halo' || p.do === 'reveal';
export const placed = (p:Part) => p.do === 'burst' || p.do === 'breach' || lies(p);
export const onBodies = (does:readonly Part[]) => does.some(p => !placed(p));

/** Whom a part, and what is inside of it, is for: whom it names, or else whom what it is
 * inside of is for. The other one in an artifact's event has foes round them, whoever it
 * is. What a game may have (usables.ts) and what is done go by this one rule. */
export const within = (p:Part, who:Who):Who => p.do === 'other' ? 'foes' : p.who ?? who;

/** Everything a list does to one body, in order. from: where it came from, which is
 * the way a hit throws. who: whom what is inside of it is for (within).
 * other: the other one in an artifact's event. A push goes with
 * the harm in the same list, as one hit, or is one of its own. */
export function reach<B>(hands:Hands<B>, does:readonly Part[], b:B, from:Vec, who:Who, other?:B) {
  const impact = does.reduce((n, p) => n + (p.do === 'push' ? p.n! : 0), 0);
  let pushed = false;
  for (const p of does) {
    if (p.do === 'harm' || p.do === 'push') {
      if (p.do === 'push' && (pushed || does.some(q => q.do === 'harm'))) continue;
      hands.harm(b, p.do === 'harm' ? p.n! : 0, pushed ? 0 : impact, from);
      pushed = true;
    } else if (p.do === 'mend') hands.mend(b, p.n!);
    else if (p.do === 'has') hands.put(b, p.is!, p.seconds!);
    else if (p.do === 'cleanse' || p.do === 'strip') hands.end(b, p.do === 'cleanse');
    else if (p.do === 'veil') hands.veil(b, p);
    else if (p.do === 'other' && other !== undefined) wholly(hands, p.then!, other, hands.where(b) ?? from, within(p, who));
    else if (p.do === 'when' && hands.is(b, p.if!)) {
      if (p.ends) hands.uses(b, p.if as string);
      wholly(hands, p.then!, b, from, within(p, who), other);
    }
  }
}
/** Everything a list does to one body, and then round where it is. */
export function wholly<B>(hands:Hands<B>, does:readonly Part[], b:B, from:Vec, who:Who, other?:B) {
  reach(hands, does, b, from, who, other);
  const there = does.some(placed) ? hands.where(b) : undefined;
  if (there) land(hands, does, there, who);
}

/** Everything a list does where it lands, or round the one it is on. met: whoever it
 * has done something to already, and leaves out of what it does round there. Walls
 * come last: people had their shelter until then. */
export function land<B>(hands:Hands<B>, does:readonly Part[], at:Vec, who:Who, met:(b:B)=>boolean = () => false) {
  for (const p of does) if (p.do === 'burst') { for (const b of hands.near(at, p.radius!, within(p, who))) if (!met(b)) wholly(hands, p.then!, b, at, within(p, who)); }
    else if (lies(p)) hands.lay(p, at);
  for (const p of does) if (p.do === 'breach') hands.breach(at, p.n!, p.radius!);
}
