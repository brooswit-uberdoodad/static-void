// Game rules for the world server. The default has no creatures and no combat:
// players only explore. A game supplies its own rules.ts at build time
// (STATIC_VOID_RULES in build.sh) with these same exports.
//
// Cells are world cells: x east, z north (Unity Z). Ground answers whether a
// creature can stand on a cell, using the terrain tiles the server has loaded
// around the room's players. Cells outside them read as not walkable.
export type Cell = {x:number, z:number};
export interface Ground { walkable(x:number, z:number):boolean }
export type Hit = number | {health:number, cooldownMicros:bigint};

// Turn length for a room's creature. Zero means creatures never act on their own.
export const turnMicros = 0n;
export const initialPlayerHealth = 1;

// The room's creature when the first player hosts, placed relative to the
// room's start cell. Undefined means no creature.
export function initialEntity(_origin:Cell, _ground:Ground): (Cell & {health:number}) | undefined {
  return undefined;
}
// Damage the creature deals back to a player who just hit it, on its next turn.
export function counterDamage(_from:Cell, _target:Cell, _ground:Ground):number { return 0; }
// One cardinal step for the creature, or undefined to stay.
export function entityStep(_from:Cell, _players:Cell[], _ground:Ground):Cell|undefined { return undefined; }
// Loadouts and equipment are the game's own numbers and names.
export function validLoadout(_choice:number):boolean { return false; }
export function selectEquipment(_loadout:number, _choice:number):string|undefined { return undefined; }
export function equipmentFor(_loadout:number, _player:Cell, _entity?:Cell):string { return ''; }
// The creature's health after this player's primary action, optionally with a cooldown.
// Ground lets a ranged attack check that nothing solid stands in the way.
export function primaryAction(_player:Cell & {equipment:string}, entity:Cell & {health:number},
                              _ground:Ground):Hit {
  return entity.health;
}
// Optional: map a choice number to 'recover' (a downed player stands up),
// 'next' (replace a defeated creature) or 'world' (move the whole room to the
// world pack's next seed, everyone back at the start). Optional: nextEntity
// places that creature. The default offers only 'world', on choice 100.
export const worldChoice = 100;
export function encounterRequest(choice:number): 'recover' | 'next' | 'world' | undefined {
  return choice === worldChoice ? 'world' : undefined;
}
export const nextEntity: ((origin:Cell, requester:Cell, occupied:Cell[], ground:Ground) =>
  (Cell & {health:number}) | undefined) | undefined = undefined;
