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
  /** Only for a while: no artifact gives it for as long as it is worn. */
  brief?:boolean,
  /** Only the engine gives it, and no part ends it, takes it or passes it on. */
  held?:boolean,
};
export const CONDITIONS:Readonly<Record<string, Condition>> = {
  burning:   {bad:true, steady:{every:2, harm:1}},
  poisoned:  {bad:true, steady:{every:3, harm:1, spares:true}},
  withered:  {bad:true},                 // can't be mended
  brittle:   {bad:true, left:1},         // the next hit on it has BRITTLE more Impact
  marked:    {bad:true, left:1},         // can't hide; the next hit on it does MARKED more harm
  silenced:  {bad:true, rests:6},        // no quick items, and no staff or wand (items.ts magic)
  slowed:    {bad:true},                 // walks at SLOWED of its speed, and can't sprint (walk.ts laden)
  bleeding:  {bad:true},                 // takes 1 harm for every BLEEDS cells it walks
  exposed:   {bad:true},                 // no ward and no shell takes anything for it
  dulled:    {bad:true, left:1},         // its next hit does no harm
  clumsy:    {bad:true},                 // winds up and recovers CLUMSY times as long
  dazed:     {bad:true},                 // sees nobody further than DAZED cells off
  cowed:     {bad:true, rests:6},        // can't strike or shoot whoever did this to it
  charged:   {bad:true},                 // each hit on it does 1 harm to the nearest of its friends within CHARGED cells
  disarmed:  {bad:true, rests:6},        // what it holds is put away, and can't be drawn
  regrowing: {bad:false, steady:{every:4, mend:1}, fragile:true},
  shelled:   {bad:false, left:2},        // takes the next 2 harm meant for it
  steadfast: {bad:false},                // isn't thrown, dragged or knocked down
  unburnt:   {bad:false},                // steady harm does nothing to it
  keen:      {bad:false, left:1},        // its next hit does KEEN more harm
  forceful:  {bad:false},                // its hits have FORCEFUL more Impact
  hushed:    {bad:false},                // an AI notices it from no further than HUSHED cells, and clients play none of its own sounds (Conditions.Hushed)
  surefooted:{bad:false},                // no landing hurts it
  clearheaded:{bad:false},               // no bad condition can take hold of it
  arrowproof:{bad:false, left:2},        // the next 2 shots of foes that would hit it stop dead
  mirrored:  {bad:false, left:1},        // the next one flies back the way it came
  unyielding:{bad:false, brief:true},    // its health can't go below 1
  piercing:  {bad:false},                // its weapon's hits pass through PIERCING more bodies
  sweeping:  {bad:false},                // its swings have SWEEPING more Cleave
  hasty:     {bad:false},                // winds up and recovers in HASTY of the time
  leeching:  {bad:false, brief:true},    // every second hit it lands mends it 1
  thorny:    {bad:false},                // whoever strikes it from close by takes 1 harm
  farsighted:{bad:false, brief:true},    // its side sees everybody within FARSIGHTED cells of it, hidden or not
  primed:    {bad:false, left:1},        // its next scroll has no wind-up
  // What changes how it moves, players and NPCs alike (walk.ts Ways).
  rooted:    {bad:true, rests:6},        // can't walk, jump or climb on, but may turn, fight and use items
  grounded:  {bad:true},                 // can't jump, climb, hang, wallrun or fall slowly
  asleep:    {bad:true, fragile:true, rests:6}, // does nothing at all until it is over, or it is hurt
  quick:     {bad:false},                // walks at BRISK_PACE times the speed
  swift:     {bad:false},                // sprints faster, and gets there sooner
  nimble:    {bad:false},                // loses no speed in a turn
  springy:   {bad:false},                // jumps twice as high
  feathered: {bad:false},                // falls slowly for as long as jump is held
  wallborne: {bad:false},                // wallruns for as long as this lasts
  ghostly:   {bad:false},                // walks through people, never through walls
  slippery:  {bad:true},                 // keeps sliding when it stops or turns
  slight:    {bad:false},                // as low as when crouched, at full speed
  lit:       {bad:false, brief:true},    // a light 6 cells round it, only to be seen (StaticVoidFields)
  // What changes whom an AI goes for (uses.ts misses, first).
  maddened:  {bad:true},                 // its hits land on its own friends too (character.ts mayRave), and an AI goes for whoever is nearest
  taunted:   {bad:true, held:true},      // an AI goes for whoever did this to it before its other foes
  forgetful: {bad:true, held:true},      // an AI doesn't notice whom it was after, until that one hurts it
  linked:    {bad:false, brief:true},    // whoever has it on a tie takes half of each hit on it, and the odd one, and it is over with the tie
  lingering: {bad:false, brief:true, held:true}, // at 1 health, past hurting and mending, and down when it is over (uses.ts falls)
};
export const BRITTLE = 2, MARKED = 1, KEEN = 1, FORCEFUL = 1, BLEEDS = 8, CLUMSY = 1.5, DAZED = 4, CHARGED = 3,
  PIERCING = 1, SWEEPING = 2, HASTY = 2/3, FARSIGHTED = 10;
// Half of how far off anybody is noticed (townsfolk.ts SIGHT).
export const HUSHED = 7;
// StaticVoidWalk.Slowed is the same for a player's own client.
export const SLOWED = 0.5;

// ---- The interpreter ----
/** What the engine does for it: B is somebody, as they are now. Each says nothing to one who is gone. */
export interface Hands<B> {
  harm(b:B, n:number, impact:number, from:Vec):void;
  mend(b:B, n:number):void;
  put(b:B, is:string, seconds:number):void;
  /** An AI goes for the user first, or forgets whom it was after. */
  turn(b:B, how:'taunt' | 'quit', seconds:number):void;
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
  /** Everybody that it reaches (who) within radius of there with no wall between. most: only
   * those which what is in that part would do something for, the nearest first. */
  near(at:Vec, radius:number, who:Who, most?:Part):B[];
  /** Whoever uses it, the first time this is asked for one use; undefined after that, or when they are gone. */
  user():B | undefined;
  /** What is inside of that part (after, fell) waits for it. */
  later(b:B, part:Part, from:Vec, who:Who):void;
  /** One good condition of it is the user's now. */
  steal(b:B):void;
  /** The user's bad conditions are its own now. */
  hand(b:B):void;
  /** Its bad conditions are on every foe within radius of it too. */
  spread(b:B, radius:number):void;
  /** Dragged so many cells toward there. */
  pull(b:B, cells:number, to:Vec):void;
  /** Thrown up at so many cells a second. */
  lift(b:B, speed:number):void;
  /** Up to so many cells ahead at once: the way the user faces, or for anybody else away from there. */
  blink(b:B, cells:number, from:Vec):void;
  /** So many cells off at once, whichever way. */
  scatter(b:B, cells:number):void;
  /** It and the user change places. */
  swap(b:B):void;
  /** Beside the user at once. */
  fetch(b:B):void;
  /** Off its feet, as fast up and out as the part says: ahead as for blink, or backwards. */
  leap(b:B, part:Part, from:Vec):void;
  /** To be back where it is now once the part's time is over. False when it is to be back somewhere by that part already. */
  mark(b:B, part:Part, who:Who):boolean;
  /** Back there now. */
  back(b:B, part:Part):void;
  /** The user is hauled to there. */
  hook(at:Vec):void;
  /** Blocks conjured up round there. */
  raise(part:Part, at:Vec):void;
  /** A likeness of the user beside there, and a noise there (likeness.ts). */
  decoy(part:Part, at:Vec):void;
  noise(part:Part, at:Vec):void;
  /** Somebody to fight beside the user, beside there (called.ts). */
  call(part:Part, at:Vec):void;
  /** Its items are back sooner (usables.ts refund). */
  refund(b:B, part:Part):void;
  /** Only for a throw that reaches nobody twice (usables.ts once): those of these that nothing
   * of it has reached yet, who count as reached from now on. */
  fresh?(bs:readonly B[]):B[];
  /** Where it is, a little off its floor; undefined once it is gone. */
  where(b:B):Vec | undefined;
}
/** The parts that happen at a place, not to a body. */
const lies = (p:Part) => p.do === 'zone' || p.do === 'halo' || p.do === 'reveal' || p.do === 'fog' || p.do === 'lamp';
export const placed = (p:Part) => p.do === 'burst' || p.do === 'breach' || p.do === 'hook' || p.do === 'raise' || p.do === 'decoy' || p.do === 'noise' || p.do === 'call' || lies(p);
export const onBodies = (does:readonly Part[]) => does.some(p => !placed(p));
/** Whether any of them does something to the body it is on, and not only to the user. */
export const touches = (does:readonly Part[]) => does.some(p => !placed(p) && p.do !== 'user');

/** Whom a part, and what is inside of it, is for: whom it names, or else whom what it is
 * inside of is for. The other one in an artifact's event has foes round them, whoever it
 * is, and so has the user. What a game may have (usables.ts) and what is done go by this one rule. */
export const within = (p:Part, who:Who):Who => p.do === 'other' || p.do === 'user' ? 'foes' : p.who ?? who;

/** Everything a list does to one body, in order. from: where it came from, which is
 * the way a hit throws. who: whom what is inside of it is for (within).
 * other: the other one in an artifact's event. A push goes with
 * the harm in the same list, as one hit, or is one of its own. An anchor holds the place
 * it was at before any of this, and takes it back there, a second time, after all of it. */
export function reach<B>(hands:Hands<B>, does:readonly Part[], b:B, from:Vec, who:Who, other?:B) {
  const impact = does.reduce((n, p) => n + (p.do === 'push' ? p.n! : 0), 0);
  const due = does.filter(p => p.do === 'anchor' && !hands.mark(b, p, who));
  let pushed = false;
  for (const p of does) {
    if (p.do === 'harm' || p.do === 'push') {
      if (p.do === 'push' && (pushed || does.some(q => q.do === 'harm'))) continue;
      hands.harm(b, p.do === 'harm' ? p.n! : 0, pushed ? 0 : impact, from);
      pushed = true;
    } else if (p.do === 'mend') hands.mend(b, p.n!);
    else if (p.do === 'has') hands.put(b, p.is!, p.seconds!);
    else if (p.do === 'taunt' || p.do === 'quit') hands.turn(b, p.do, p.seconds!);
    else if (p.do === 'cleanse' || p.do === 'strip') hands.end(b, p.do === 'cleanse');
    else if (p.do === 'veil') hands.veil(b, p);
    else if (p.do === 'after' || p.do === 'fell') hands.later(b, p, from, within(p, who));
    else if (p.do === 'steal') hands.steal(b);
    else if (p.do === 'hand') hands.hand(b);
    else if (p.do === 'spread') hands.spread(b, p.radius!);
    else if (p.do === 'pull') hands.pull(b, p.n!, from);
    else if (p.do === 'lift') hands.lift(b, p.n!);
    else if (p.do === 'blink') hands.blink(b, p.n!, from);
    else if (p.do === 'scatter') hands.scatter(b, p.n!);
    else if (p.do === 'swap') hands.swap(b);
    else if (p.do === 'fetch') hands.fetch(b);
    else if (p.do === 'leap') hands.leap(b, p, from);
    else if (p.do === 'refund') hands.refund(b, p);
    else if (p.do === 'user') { const user = hands.user(); if (user !== undefined) wholly(hands, p.then!, user, from, within(p, who)); }
    else if (p.do === 'other' && other !== undefined) wholly(hands, p.then!, other, hands.where(b) ?? from, within(p, who));
    else if (p.do === 'when' && hands.is(b, p.if!)) {
      if (p.ends) hands.uses(b, p.if as string);
      wholly(hands, p.then!, b, from, within(p, who), other);
    }
  }
  for (const p of due) hands.back(b, p);
}
/** Everything a list does to one body, and then round where it is. */
export function wholly<B>(hands:Hands<B>, does:readonly Part[], b:B, from:Vec, who:Who, other?:B) {
  reach(hands, does, b, from, who, other);
  const there = does.some(placed) ? hands.where(b) : undefined;
  if (there) land(hands, does, there, who);
}

/** Everything a list does where it lands, or round the one it is on. met: whoever it
 * has done something to already, and leaves out of what it does round there. Walls
 * come last: people had their shelter until then. Of a throw that reaches nobody
 * twice, the bursts of one landing share whom they reach, and those further in, or of
 * its other bolts, leave them out. */
export function land<B>(hands:Hands<B>, does:readonly Part[], at:Vec, who:Who, met:(b:B)=>boolean = () => false) {
  const round = (p:Part) => hands.near(at, p.radius!, within(p, who), p.most ? p : undefined).filter(b => !met(b)).slice(0, p.most);
  const open = hands.fresh && new Set(hands.fresh(does.flatMap(p => p.do === 'burst' ? round(p) : [])));
  for (const p of does) if (p.do === 'burst') { for (const b of round(p)) if (!open || open.has(b)) wholly(hands, p.then!, b, at, within(p, who)); }
    else if (lies(p)) hands.lay(p, at);
    else if (p.do === 'hook') hands.hook(at);
    else if (p.do === 'raise') hands.raise(p, at);
    else if (p.do === 'decoy') hands.decoy(p, at);
    else if (p.do === 'call') hands.call(p, at);
    else if (p.do === 'noise') hands.noise(p, at);
  for (const p of does) if (p.do === 'breach') hands.breach(at, p.n!, p.radius!);
}
