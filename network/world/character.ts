// Characters: everyone who fights: a player, an NPC and the room's creature. This
// file is the model they share and the rules about them that need no tables;
// index.ts keeps the rows and does what an intent asks (perform).
//
// Three things stay apart:
//   state and execution   What a character is (Character) and what it does:
//                         walking and collision (walk.ts), swings and shots
//                         (sweep.ts, arrow.ts, projectile.ts), hits and
//                         reactions (impact.ts), and what is in its hands
//                         (items.ts). One implementation for everyone.
//   intents               What it wants to do next (Intent). A person's client
//                         sends theirs through the reducers, which check the
//                         connection, the sequence and the time budget; an AI
//                         (index.ts think, counter) makes them on the server. Both go
//                         to the same perform().
//   policy                Whose side it is on, who spawns and whom an AI goes
//                         after (camps.ts). A faction is a name that any
//                         character may carry.
//
// Pure.
import {type Skills} from './skills';

/** Where a character's body is (walk.ts Walker), whoever moves it. wallran: the
 * ticks of its wallrun it has used since it last stood on stable ground. kick:
 * how it stands with a leap off a wall (walk.ts Walljump). ride: whether it runs
 * or slides on a wall, which, and its leaps (walk.ts rideOf). feathered: the
 * ticks it has feathered for, as wallran. pace and way: how fast it sprints, and
 * where to (walk.ts paced). speed and course: how fast and where to its last
 * tick took it on its feet (walk.ts moved). */
export type Body = {x:number, z:number, y:number, vy:number, crouch:boolean, grip:number, wallran?:number, kick?:number, ride?:number, feathered?:number, pace?:number, way?:number, speed?:number, course?:number};

export type Character = {
  /** 'player:HEX', 'npc:KEY', 'ridable:KEY' or 'creature:ROOM': the name attack and hit rows call it by. */
  key:string;
  /** ridable: a mount or an artifact with nobody up (ridables.ts). */
  kind:'player' | 'npc' | 'creature' | 'ridable';
  roomId:string;
  /** A likeness (likeness.ts) or somebody called (called.ts): whose. It stands to everyone as they do. */
  as?:string;
  /** A likeness: there is nobody to help or to hurt. */
  hollow?:boolean;
  /** Whom it is after though they are no foe (called.ts): its attacks land on them. */
  after?:string;
  /** What the game calls it: an NPC's creature, a player's equipment. */
  name:string;
  /** An NPC's stance (friendly, neutral or hostile), 'player', or hostile for the creature. */
  stance:string;
  /** The cell it is in. */
  x:number; z:number;
  health:number;
  /** How tall it is on its feet, for what may hit it, when that is not walk.ts
   * BODY: someone riding. What it can pass under is a body's, for everyone. */
  tall?:number;
  /** The ridable it is up on, by its row's key: it goes at that one's pace, fights
   * with the weapon that brings, and shares its hits with it (ridables.ts). */
  mount?:string;
  /** How well it sprints, wallruns and feathers (skills.ts). A player's come from the
   * game's rules, an NPC's from the world pack, which leaves most at 0. */
  skills:Skills;
  /** Undefined for one who stands on its cell and never walks: an NPC that
   * keeps to its post (a spawn list's), which nothing moves. */
  body?:Body;
  /** Server clock: no new attack before readyAt, no walking before downUntil. */
  readyAt:bigint; downUntil:bigint;
  /** '' for none. */
  faction:string;
  /** Its attacks pass through whoever it isn't at odds with. True for an AI:
   * only a person may pick a fight with a neutral. */
  sparing:boolean;
};

/** What a character wants to do now. Aims are in world axes, up to 1000000 on
 * each. mx and mz are up to walk.ts INPUT_SCALE, which is full speed. */
export type Intent =
  /** One tick of walking. bits: jump, crouch, mantle (walk.ts); without them
   * it only walks. */
  | {act:'walk', mx:number, mz:number, bits?:number}
  /** Swing the weapon in hand. press: wind up first, whatever its timing. */
  | {act:'swing', ax:number, az:number, strafe?:number, press?:boolean}
  /** Shoot with what is in hand: at a foe, or at a friend with what mends. */
  | {act:'shoot', ax:number, ay:number, az:number}
  /** The Bash control (impact.ts): a shield bash behind a raised shield, else
   * a kick, the way it faces (0, 0 for whoever is nearest). */
  | {act:'bash', ax:number, az:number}
  /** Take an item off the ground within reach: into the backpack, or with `to`
   * straight into that slot, laying what it displaces at its own feet. */
  | {act:'take', item:bigint, to?:string}
  /** Get on a ridable within reach, if it may (ridables.ts refusal), and off the
   * one it is on, to beside it. */
  | {act:'mount', ridable:string}
  | {act:'dismount'}
  /** Put one of its items on the ground where it stands. */
  | {act:'drop', item:bigint}
  /** One stroke of work for its town. */
  | {act:'work', task:Task}
  // Use what is in quick slot 0 to 3, aimed like a shot.
  | {act:'use', slot:number, item?:bigint, ax:number, ay:number, az:number}
  /** Deal with a shopkeeper or a fence within reach (stalls.ts): so many of
   * something bought or sold, at a price no worse than this. */
  | {act:'trade', trader:string, what:string, side:'buy' | 'sell', n:number, gold:number}
  /** Put one of its items away in the home it stands in, if it may use what is in there (residence.ts). work: that building's key. */
  | {act:'keep', item:bigint, work:string}
  /** Take something of its own back out of the home it stands in, into the backpack. */
  | {act:'fetch', item:bigint}
  /** Buy the home it stands in from the town that has no need of it, for no more gold than this (townsfolk.ts onSale). home: that
   * building's key. Nobody of the server's comes to this by themselves: a town gives its people their homes. */
  | {act:'buyHome', home:string, gold:number};

/** What one of a town's people puts their hands to (townsfolk.ts): place or
 * mend a block of its town's (or take it out again, to get past), cut a tree,
 * dig at the mine, pick what grows in a building, break something off a
 * deposit (stone, ore, gems or berries), lay a load down in the stores, call something up to fight beside them, or take up the job they came
 * to a building for. */
export type Task = {on:'block', work:string, block:number, clear?:boolean} | {on:'tree', x:number, z:number} | {on:'mine'}
  | {on:'crop', work:string} | {on:'deposit', x:number, z:number} | {on:'craft', place:string} | {on:'store'} | {on:'gear', work:string} | {on:'call'} | {on:'job'};

/** Whom an attack comes from: all of it that a hit needs, kept apart from the
 * character so a shot still lands as theirs once they have gone. */
export type Side = {key:string, faction:string, sparing:boolean, as?:string, after?:string};

/** The quarrels there are: enemies says whether two factions are at war,
 * grudge whether a faction has turned on one character. */
export type Feud = {enemies(a:string, b:string):boolean, grudge(faction:string, key:string):boolean};
export type Relation = 'ally' | 'neutral' | 'foe';

/** How two characters stand to each other. A grudge comes before a shared
 * faction; without a faction on both sides nobody else is an ally or a foe. */
export function relation(a:{key:string, faction:string, as?:string}, b:{key:string, faction:string, as?:string}, feud:Feud):Relation {
  const one = a.as ?? a.key, other = b.as ?? b.key;
  if (one === other) return 'ally';
  if ((a.faction && feud.grudge(a.faction, other)) || (b.faction && feud.grudge(b.faction, one))) return 'foe';
  if (!a.faction || !b.faction) return 'neutral';
  return a.faction === b.faction ? 'ally' : feud.enemies(a.faction, b.faction) ? 'foe' : 'neutral';
}

/** Whether a swing may land on a character: never on an ally, always on a foe,
 * and on a neutral unless the swinger spares them and isn't after them. What it then does is the
 * game's sweepHit, asked the same way whoever swings. */
export function mayStrike(by:Side, target:Character, feud:Feud):boolean {
  const r = relation(by, target, feud);
  return r === 'foe' || (r === 'neutral' && (!by.sparing || by.after === target.key));
}

/** Whether a shot may land: as a swing may, except that it also passes through
 * a friendly NPC and any player its shooter has no quarrel with. */
export function mayShoot(by:Side, target:Character, feud:Feud):boolean {
  return mayStrike(by, target, feud) &&
    (relation(by, target, feud) === 'foe' || (target.kind !== 'player' && !target.as?.startsWith('player:') && target.stance !== 'friendly'));
}

/** Whom somebody maddened may hit besides: its own friends too, and nobody who only stands there for all. */
export const mayRave = (by:Side, target:Character):boolean =>
  target.key !== by.key && target.kind !== 'ridable' && target.stance !== 'friendly';

/** Whether what helps may take: on an ally, oneself included, and on any player
 * there is no quarrel with. Never on a foe, nor on an NPC that is nobody's
 * friend, nor on a likeness: there is nobody to help. Whom an AI sets out to help is its own choice, its allies. */
export function maySupport(by:Side, target:Character, feud:Feud):boolean {
  const r = relation(by, target, feud);
  return !target.hollow && (r === 'ally' || (r === 'neutral' && target.kind === 'player'));
}

/** Whether a shot that helps may take: as above, but on a living body and never
 * one's own. */
export const mayMend = (by:Side, target:Character, feud:Feud):boolean =>
  target.health > 0 && target.key !== by.key && maySupport(by, target, feud);

/** Whether it can walk at all now. */
export const canWalk = (c:Character, now:bigint) => c.health > 0 && c.downUntil <= now;

/** Where it stands, between cell centres when it has a body. */
export const spot = (c:Character):{x:number, z:number} => c.body ? {x:c.body.x, z:c.body.z} : {x:c.x, z:c.z};
