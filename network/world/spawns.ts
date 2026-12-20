// Seeded NPC spawns for structures. A game's world pack names spawn lists
// (weighted entries with a stance) and puts spawn points on structures; the
// world server rolls each point once per placed structure. A roll depends only
// on the world seed, the structure instance (its id and anchor cell) and the
// point's index, so the same seed always gives the same NPCs, whichever chunks
// load first. Data only: the pack never carries code.
import {mix} from './terrain';

export type Stance = 'friendly' | 'neutral' | 'hostile';
export const stances: readonly Stance[] = ['friendly', 'neutral', 'hostile'];

export interface SpawnEntry {
  creature: string;      // the game's name for what spawns; the engine only carries it
  weight: number;        // whole number, relative to the list's other entries
  stance: Stance;
  health?: number;       // default 1
}
export interface SpawnList {
  empty?: number;        // weight of rolling nothing at a point (default 0)
  entries: SpawnEntry[];
}
// A spawn point in the structure's own cells, turned with the placement.
export interface SpawnPoint { list: string; x: number; z: number }

// One structure instance: placements are fixed by the world seed, so id and
// anchor name the same instance in every chunk that plans it.
export interface Instance { id: number; x: number; z: number }

export interface Spawn {
  key: string;           // stable: instance and point, the same for every load order
  structure: number;
  point: number;
  creature: string;
  stance: Stance;
  health: number;
  x: number;
  z: number;
}

export const maxPoints = 32;      // per structure
const maxWeight = 1_000_000;
const salt = 0x5350;              // 'SP'

const whole = (n: unknown, min: number, max: number): n is number =>
  Number.isInteger(n) && (n as number) >= min && (n as number) <= max;

export function checkSpawnList(name: string, list: SpawnList): void {
  const fail = (why: string): never => { throw new RangeError('World pack: spawn list ' + name + ' ' + why); };
  if (!list || !Array.isArray(list.entries) || !list.entries.length || list.entries.length > 64)
    fail('needs 1..64 entries');
  if (!whole(list.empty ?? 0, 0, maxWeight)) fail('empty must be a whole number 0..' + maxWeight);
  let total = list.empty ?? 0;
  for (const e of list.entries) {
    if (typeof e?.creature !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,31}$/.test(e.creature))
      fail('creature names are 1..32 of a-z, 0-9, - and _');
    if (!whole(e.weight, 1, maxWeight)) fail(e.creature + ' weight must be a whole number 1..' + maxWeight);
    if (!stances.includes(e.stance)) fail(e.creature + ' stance must be friendly, neutral or hostile');
    if (!whole(e.health ?? 1, 1, 1_000_000)) fail(e.creature + ' health must be 1..1000000');
    total += e.weight;
  }
  if (total > 0x7fffffff) fail('weights add up past 2^31-1');
}

export function checkSpawnPoints(structure: string, radius: number, points: SpawnPoint[],
                                 lists: Record<string, SpawnList>): void {
  const fail = (why: string): never => { throw new RangeError('World pack: ' + structure + ' ' + why); };
  if (!Array.isArray(points) || points.length > maxPoints) fail('has more than ' + maxPoints + ' spawn points');
  const seen = new Set<string>();
  for (const p of points) {
    if (typeof p?.list !== 'string' || !Object.prototype.hasOwnProperty.call(lists, p.list))
      fail('spawns from a missing list ' + p?.list);
    if (!whole(p.x, -radius, radius) || !whole(p.z, -radius, radius)) fail('has a spawn point outside its radius');
    if (seen.has(p.x + ',' + p.z)) fail('has two spawn points on one cell');
    seen.add(p.x + ',' + p.z);
  }
}

// The roll for one point of one instance: 32 seeded bits.
export function rollFor(worldSeed: number, instance: Instance, point: number): number {
  return mix(mix(worldSeed, instance.x, instance.z, instance.id), point, 0, salt) >>> 0;
}

// Pick an entry by weight, or undefined for the list's empty share.
export function pick(list: SpawnList, roll: number): SpawnEntry | undefined {
  const total = list.entries.reduce((n, e) => n + e.weight, list.empty ?? 0);
  let r = roll % total;
  for (const e of list.entries) {
    if (r < e.weight) return e;
    r -= e.weight;
  }
  return undefined;
}

export function instanceKey(instance: Instance): string {
  return instance.id + '@' + instance.x + ',' + instance.z;
}

// Every spawn of one instance, at world cells given by `at` (the placement's
// transform). Points that roll empty are left out.
export function spawnsOf(worldSeed: number, instance: Instance, points: SpawnPoint[],
                         lists: Record<string, SpawnList>,
                         at: (x: number, z: number) => {x: number, z: number}): Spawn[] {
  const out: Spawn[] = [];
  points.forEach((p, i) => {
    const entry = pick(lists[p.list], rollFor(worldSeed, instance, i));
    if (!entry) return;
    const cell = at(p.x, p.z);
    out.push({key: instanceKey(instance) + '#' + i, structure: instance.id, point: i, creature: entry.creature,
      stance: entry.stance, health: entry.health ?? 1, x: cell.x, z: cell.z});
  });
  return out;
}

// Rows the server keeps for its resident chunks. A chunk that leaves takes its
// NPCs with it; a chunk that arrives adds its own, unless they are already
// there. The result depends only on which chunks are resident, not on the order
// they arrived in.
export type SpawnRow = Spawn & {chunk: string};
export function resident(current: Iterable<SpawnRow>, removed: Iterable<string>,
                         added: Iterable<{key: string, spawns: Spawn[]}>): {remove: string[], add: SpawnRow[]} {
  const gone = new Set(removed);
  const have = new Set<string>();
  const remove: string[] = [];
  for (const row of current) {
    if (gone.has(row.chunk)) remove.push(row.key); else have.add(row.key);
  }
  const add: SpawnRow[] = [];
  for (const chunk of added)
    for (const s of chunk.spawns)
      if (!have.has(s.key)) { have.add(s.key); add.push({...s, chunk: chunk.key}); }
  return {remove, add};
}
