// Ridables: the creatures and artifacts a Character can sit on, whoever that
// Character is. A mount from a stable and a catapult from a siege works are the
// same thing here, told apart only by their kind's data:
//
//   - a kind is data in the world pack (`ridables.kinds`): how fast it goes with
//     somebody up, where the seat is, its own health, how a hit is shared between
//     it and its rider, the weapon it brings, and whether it has legs and nerves
//     of its own (`skittish`) or just stands where it was left;
//   - a ridable is a row of its own, with its own health and place. It has one
//     seat. Whoever is in it is still an ordinary Character: same intents, same
//     walk, same attacks (index.ts);
//   - whose it is, and so who may get on, is one rule for people and NPCs alike:
//     `refusal` below.
//
// This file holds the parts that need no database: the pack's contract, the seat,
// the sharing of a hit, the lock and what a beast with nobody up does next.

import {BODY} from './walk';

export interface RidableKind {
  pace: number;        // times walking speed with somebody up, in quarters: 0.25..2
  seat: number;        // cells from its feet to the seat; a hit from there up lands on the rider alone
  tall: number;        // cells from its feet to the top of whoever is up
  health: number;      // its own, 1..100
  rider: number;       // percent of a shared hit that the rider takes, 0..100; it takes the rest
  weapon?: string;     // an item whose attack the rider makes in place of their own
  braced?: boolean;    // a hit neither throws it back nor breaks off what its rider is doing
  skittish?: boolean;  // moves by itself: runs from what it fears and wanders when it is nobody's
  regard?: number;     // the standing with its town at which a player may take one that is parked; left out, never
}
export interface PlacedRidable {
  kind: string;
  x?: number; z?: number;  // it stands at the nearest clear cell to here
  by?: 'gates';          // or, in place of x and z, one outside each town's front gate: the playtest room only
  playtest?: true;       // only in the disposable playtest room (index.ts PLAYTEST), never where a town is kept
  returns?: number;      // seconds after it is lost that another stands there; left out, never
}
export interface RidablesDef {
  kinds: Record<string, RidableKind>;
  placed?: PlacedRidable[];  // ones that belong to no town, once in each room 
}

/** The highest anybody's head may be on something: a tower storey has to clear it. */
export const TALLEST = 2.9;
/** How close, in cells between middles, somebody must be to get on. */
export const MOUNT_REACH = 2.2;

export function checkRidables(def: RidablesDef, towns = false): void {
  const fail = (why: string): never => { throw new RangeError('World pack: ridables ' + why); };
  if (!def || typeof def !== 'object' || typeof def.kinds !== 'object' || !def.kinds || Array.isArray(def.kinds) ||
      !Object.keys(def.kinds).length || Object.keys(def.kinds).length > 32) fail('need 1..32 kinds');
  const whole = (n: unknown, low: number, high: number) => Number.isInteger(n) && (n as number) >= low && (n as number) <= high;
  for (const [name, k] of Object.entries(def.kinds)) {
    if (!/^[a-z][a-z0-9-]{0,31}$/.test(name)) fail(name + ' needs a short lowercase name');
    if (!whole(k.pace * 4, 1, 8)) fail(name + ' pace must be 0.25..2 in quarters');
    if (!(k.tall >= BODY && k.tall <= TALLEST)) fail(name + ' tall must be ' + BODY + '..' + TALLEST);
    if (!(k.seat >= 0.4 && k.seat < k.tall)) fail(name + ' seat must be 0.4 up to under its tall');
    if (!whole(k.health, 1, 100)) fail(name + ' health must be 1..100');
    if (!whole(k.rider, 0, 100)) fail(name + ' rider must be a percentage, 0..100');
    if (k.regard !== undefined && !whole(k.regard, -1000, 1000)) fail(name + ' regard must be -1000..1000');
    if (k.weapon !== undefined && (typeof k.weapon !== 'string' || !k.weapon)) fail(name + ' weapon must name an item');
    for (const flag of ['braced', 'skittish'] as const)
      if (k[flag] !== undefined && typeof k[flag] !== 'boolean') fail(name + ' ' + flag + ' must be true or false');
  }
  const {placed} = def;
  if (placed === undefined) return;
  if (!Array.isArray(placed) || placed.length > 32) fail('placed must be at most 32');
  for (const p of placed) {
    if (!def.kinds[p?.kind]) fail('placed names a missing kind: ' + p?.kind);
    if (p.by !== undefined) {
      if (p.by !== 'gates' || p.x !== undefined || p.z !== undefined) fail('placed ' + p.kind + ' stands at x and z or by: "gates"');
      if (p.playtest !== true) fail('placed ' + p.kind + ' stands by gates in the playtest room only: towns make their own');
      if (!towns) fail('placed ' + p.kind + ' stands by gates, and there are no towns');
    } else if (!whole(p.x, -4096, 4096) || !whole(p.z, -4096, 4096)) fail('placed ' + p.kind + ' needs whole x and z');
    if (p.playtest !== undefined && p.playtest !== true) fail('placed ' + p.kind + ' playtest is true or left out');
    if (p.returns !== undefined && !whole(p.returns, 5, 86_400)) fail('placed ' + p.kind + ' returns must be 5..86400 seconds');
  }
}

/** What a new one owes: half a point, so the first shared hits round to the nearest. */
export const FIRST_OWED = 50;

/** One hit on an occupied ridable, already past every shield and ward, shared by
 *  its kind's data. What doesn't divide is owed in hundredths and carried to the
 *  next hit, so the two parts always add up to the hit and, over many hits, to the
 *  kind's exact shares. */
export function shared(kind: Pick<RidableKind, 'rider'>, damage: number, owed: number): {rider: number, ride: number, owed: number} {
  const total = owed + damage * (100 - kind.rider), ride = Math.floor(total / 100);
  return {rider: damage - ride, ride, owed: total - ride * 100};
}

/** Whether something at this height hits whoever is up and nothing else. No height
 *  known (a burst, a fall, standing in fire) is a hit on the pair. */
export const exposed = (kind: Pick<RidableKind, 'seat'>, feet: number, at?: number) =>
  at !== undefined && at >= feet + kind.seat;

/** What the lock looks at. */
export interface Held {
  health: number;
  rider: string;    // who is up, or ''
  keeper: string;   // the living Character it is assigned to, or ''
  faction: string;  // the town it belongs to, or ''
  parked: boolean;  // standing in its place at its building
}
/** Who asks to get on. `regard` is their standing with the ridable's town. */
export interface Asker { key: string; player: boolean; faction: string; regard: number }
export type Refusal = 'dead' | 'taken' | 'kept' | 'locked';

/** Why this one can't be got on by them, or undefined when it can. It must be read
 *  after a keeper who died or left has been taken off (`lost` in index.ts).
 *   - Parked: its town's own people, and players the town thinks well enough of.
 *   - Out with a keeper who lives: the keeper and nobody else.
 *   - Nobody's: anybody. */
export function refusal(kind: Pick<RidableKind, 'regard'>, it: Held, who: Asker): Refusal | undefined {
  if (!it.health) return 'dead';
  if (it.rider) return 'taken';
  if (it.keeper === who.key) return undefined;
  if (it.parked) {
    if (who.player) return kind.regard !== undefined && who.regard >= kind.regard ? undefined : 'locked';
    if (!it.faction || who.faction !== it.faction) return 'locked';
  }
  return it.keeper ? 'kept' : undefined;
}

// With nobody up. An artifact stands where it was left; a beast has nerves.

/** Somebody near a ridable, and how it sees them. */
export interface Nearby { key: string; x: number; z: number; foe: boolean }
export const SHY = 4;       // it moves off when somebody it doesn't want is this near
export const TRUST = 8;     // its keeper this near keeps it standing
export const ROAM = 12;     // how far one that is nobody's strays from where it was let go
const STROLL = 6;           // seconds between changes of mind

/** Which way a skittish one with nobody up goes now, or undefined to stand.
 *  Parked, it stands. With a keeper it keeps from everybody else, and waits for
 *  the keeper. Nobody's, it runs from foes and whoever hurt it, not from neutral
 *  people, and otherwise strolls about. */
export function roam(kind: Pick<RidableKind, 'skittish'>, it: {key: string, x: number, z: number, keeper: string, parked: boolean, spotX: number, spotZ: number},
    near: Iterable<Nearby>, seconds: number): {mx: number, mz: number, run: boolean} | undefined {
  if (!kind.skittish || it.parked) return undefined;
  let ax = 0, az = 0, waits = false, scared = false;
  for (const n of near) {
    const dx = it.x - n.x, dz = it.z - n.z, far = Math.hypot(dx, dz);
    if (it.keeper && n.key === it.keeper) { waits ||= far <= TRUST; continue; }
    if (!(it.keeper || n.foe) || far > (n.foe ? SHY * 2 : SHY)) continue;
    // The nearer they are, the more they count; somebody on the very spot is run from eastwards.
    const w = 1 / Math.max(0.25, far);
    ax += far > 1e-6 ? dx / far * w : w;
    az += far > 1e-6 ? dz / far * w : 0;
    scared ||= n.foe;
  }
  const away = Math.hypot(ax, az);
  if (waits && !scared) return undefined;
  if (away > 1e-6) return {mx: ax / away, mz: az / away, run: true};
  if (it.keeper) return undefined;
  const turn = scatter(it.key, Math.floor(seconds / STROLL));
  if (turn < 0.6) return undefined;
  const dx = it.spotX - it.x, dz = it.spotZ - it.z, far = Math.hypot(dx, dz);
  if (far > ROAM) return {mx: dx / far, mz: dz / far, run: false};
  const heading = (turn - 0.6) / 0.4 * 2 * Math.PI;
  return {mx: Math.cos(heading), mz: Math.sin(heading), run: false};
}

/** 0..1, the same for the same beast and moment on any machine. */
function scatter(key: string, turn: number): number {
  let h = 2166136261 ^ turn;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  h = Math.imul(h ^ h >>> 15, 2246822507);
  return ((h ^ h >>> 13) >>> 0) / 2 ** 32;
}
