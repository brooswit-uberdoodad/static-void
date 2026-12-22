// Rival camps: groups of NPCs that a game's world pack places in the world,
// that send out waves on a clock and fight each other. A camp is data (its
// structure, who its enemies are, what a wave is and how often one leaves);
// this file holds the rules that don't need tables: checking that data, who
// joins the next wave under the camp's cap, which foe is nearest and the next
// cell on the way to it. That is all policy: a camp's NPCs are characters like
// any other (character.ts), who walk, fight and are hit as players are.
// index.ts owns the rows: which faction each character is in, which players a
// camp has turned on, and what its members want to do next (think).
//
// Allegiance: a camp is a faction. It is hostile to the camps it names in
// enemies (both ways, whichever of the two names the other) and neutral to
// everyone else. A player who lands the killing blow on one of its members
// becomes its enemy, and only its, for every member it has now or sends out
// later.
//
// Pure: the only import is a type.
import {type StructureDef} from './pack';

/** One kind of NPC in a camp's wave. Times are in seconds. */
export interface WaveUnit {
  creature:string;       // the game's name for it; clients draw npc:CREATURE
  equipment:string;      // what it fights with, as the game's rules name it: rules.projectile makes it an archer
  count:number;          // how many a full wave has
  health?:number;        // default 1
  pace?:number;          // how fast it walks, as a share of a player's walking speed (default 1)
  rest?:number;          // after the weapon's own recovery, before it attacks again (default 0)
}
export interface CampDef {
  name:string;
  structure:string;      // a landmark root structure: one per world, at a seeded spot
  enemies?:string[];     // camps it fights on sight
  muster:{x:number, z:number}[];  // where a wave appears, in the structure's own cells
  wave:WaveUnit[];
  first?:number;         // seconds until its first wave (default every)
  every:number;          // seconds between waves
  cap:number;            // the most living members it keeps in a room; a wave only fills up to it
}

const whole = (n:unknown, min:number, max:number):n is number =>
  Number.isInteger(n) && (n as number) >= min && (n as number) <= max;
const span = (n:unknown, min:number, max:number) => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;
const named = (n:unknown) => typeof n === 'string' && /^[a-z0-9][a-z0-9_-]{0,31}$/.test(n);

export const maxCamps = 8, maxCap = 32;

/** Check the world pack's camps once, as the module loads. */
export function checkCamps(camps:CampDef[], structures:ReadonlyMap<string, StructureDef>):void {
  if (!Array.isArray(camps) || camps.length > maxCamps) throw new RangeError('World pack: camps must be a list of up to ' + maxCamps);
  const names = new Set(camps.map(c => c?.name)), placed = new Set<string>();
  if (names.size !== camps.length) throw new RangeError('World pack: camp names must be unique');
  for (const c of camps) {
    const fail = (why:string):never => { throw new RangeError('World pack: camp ' + c?.name + ' ' + why); };
    if (!named(c?.name)) fail('name must be 1..32 of a-z, 0-9, - and _');
    const at = structures.get(c.structure);
    if (!at) fail('stands on a missing structure ' + c.structure);
    if (!at!.root || !at!.landmark) fail('structure ' + c.structure + ' must be a root with a landmark ring');
    if (placed.has(c.structure)) fail('shares its structure ' + c.structure);
    placed.add(c.structure);
    if (!Array.isArray(c.enemies ?? [])) fail('enemies must be a list of camps');
    for (const e of c.enemies ?? []) if (e === c.name || !names.has(e)) fail('has an unknown enemy ' + e);
    if (!Array.isArray(c.muster) || !c.muster.length || c.muster.length > 32) fail('needs 1..32 muster cells');
    for (const m of c.muster) if (!whole(m?.x, -at!.radius, at!.radius) || !whole(m?.z, -at!.radius, at!.radius))
      fail('has a muster cell outside its structure');
    if (!Array.isArray(c.wave) || !c.wave.length || c.wave.length > 8) fail('needs 1..8 kinds in its wave');
    for (const u of c.wave) {
      if (!named(u?.creature)) fail('creature names are 1..32 of a-z, 0-9, - and _');
      if (typeof u.equipment !== 'string' || !u.equipment) fail(u.creature + ' needs equipment');
      if (!whole(u.count, 1, maxCap)) fail(u.creature + ' count must be 1..' + maxCap);
      if (!whole(u.health ?? 1, 1, 1_000_000)) fail(u.creature + ' health must be 1..1000000');
      if (!span(u.pace ?? 1, 0.1, 1)) fail(u.creature + ' pace must be 0.1 to 1');
      if (!span(u.rest ?? 0, 0, 60)) fail(u.creature + ' rest must be 0 to 60 seconds');
    }
    if (!span(c.first ?? c.every, 0, 3600)) fail('first must be 0 to 3600 seconds');
    if (!span(c.every, 1, 3600)) fail('every must be 1 to 3600 seconds');
    if (!whole(c.cap, 1, maxCap)) fail('cap must be 1..' + maxCap);
  }
}

/** Whether two camps fight on sight: either one names the other. */
export function rivals(camps:readonly CampDef[], a:string, b:string):boolean {
  if (a === b) return false;
  const names = (x:string, y:string) => !!camps.find(c => c.name === x)?.enemies?.includes(y);
  return names(a, b) || names(b, a);
}

/** Who leaves in the next wave when `living` members are still about: the
 * whole wave, or as much of it as fits under the cap. A wave that doesn't fit
 * takes one of each kind in turn, so its one archer isn't always the one left
 * behind. */
export function nextWave(camp:CampDef, living:number):WaveUnit[] {
  const room = Math.max(0, camp.cap - living), out:WaveUnit[] = [];
  for (let round = 0; out.length < room; round++) {
    const more = camp.wave.filter(u => round < u.count);
    if (!more.length) break;
    out.push(...more.slice(0, room - out.length));
  }
  return out;
}

export type Foe = {key:string, x:number, z:number};
/** The nearest foe in a straight line; the smaller key breaks a tie. */
export function nearest<T extends Foe>(from:{x:number, z:number}, foes:Iterable<T>):T | undefined {
  let best:T | undefined, far = Infinity;
  for (const f of foes) {
    const d = (f.x - from.x) ** 2 + (f.z - from.z) ** 2;
    if (d < far || (d === far && best && f.key < best.key)) { best = f; far = d; }
  }
  return best;
}

type Cell = {x:number, z:number};
const ways = [[0, -1], [1, 0], [0, 1], [-1, 0]];

/** The first cardinal step of a shortest way from one cell to another over
 * open cells (the goal's own cell needn't be open: somebody stands there).
 * With no way there within `budget` cells it heads for the closest cell it
 * found; undefined when it is already as close as it gets. */
export function stepToward(from:Cell, goal:Cell, open:(x:number, z:number) => boolean, budget = 600):Cell | undefined {
  type Node = Cell & {g:number, h:number, first?:Cell};
  const far = (x:number, z:number) => Math.abs(goal.x - x) + Math.abs(goal.z - z);
  const start:Node = {x:from.x, z:from.z, g:0, h:far(from.x, from.z)};
  if (!start.h) return undefined;
  // Every step changes g + h by 0 or 2, so nodes wait in one list per value.
  const lists:Node[][] = [[start]];
  const seen = new Map([[from.x + ',' + from.z, 0]]);
  let best = start, tried = 0;
  for (let i = 0; i < lists.length; i++) {
    const list = lists[i] ?? [];
    while (list.length) {
      const n = list.pop()!;
      if (n.g > seen.get(n.x + ',' + n.z)!) continue;
      if (n.h < best.h) best = n;
      if (n.h === 1) return n.first ?? (open(goal.x, goal.z) ? {x:goal.x, z:goal.z} : undefined);
      if (++tried > budget) return best.first;
      for (const [dx, dz] of ways) {
        const x = n.x + dx, z = n.z + dz, key = x + ',' + z, g = n.g + 1;
        if ((seen.get(key) ?? Infinity) <= g || !open(x, z)) continue;
        seen.set(key, g);
        const h = far(x, z);
        (lists[(g + h - start.h) / 2] ??= []).push({x, z, g, h, first:n.first ?? {x, z}});
      }
    }
  }
  return best.first;
}

/** The nearest open cell to a muster cell, itself included, within a few
 * cells of it, so a wave still leaves when somebody stands on one. */
export function openNear(from:Cell, open:(x:number, z:number) => boolean, within = 3):Cell | undefined {
  const queue:Cell[] = [from], seen = new Set([from.x + ',' + from.z]);
  for (let i = 0; i < queue.length; i++) {
    const c = queue[i];
    if (open(c.x, c.z)) return c;
    for (const [dx, dz] of ways) {
      const x = c.x + dx, z = c.z + dz, key = x + ',' + z;
      if (seen.has(key) || Math.max(Math.abs(x - from.x), Math.abs(z - from.z)) > within) continue;
      seen.add(key);
      queue.push({x, z});
    }
  }
}
