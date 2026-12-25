// Pocket Yard: the least a game's rules can be. Nobody to fight, a yard to walk
// round. The exports are the ones the world server calls (network/world/rules.ts).
export type Cell = {x:number, z:number};
export type Ground = {walkable(x:number, z:number):boolean};
export type Hit = number | {health:number, cooldownMicros:bigint};
type Creature = Cell & {health:number};

export const turnMicros = 0n;
export const initialPlayerHealth = 3;
export function initialEntity(_origin:Cell, _ground:Ground):Creature | undefined { return undefined; }
export function counterDamage(_from:Cell, _target:Cell, _ground:Ground):number { return 0; }
export function entityStep(_from:Cell, _players:Cell[], _ground:Ground):Cell | undefined { return undefined; }
export function validLoadout(_choice:number):boolean { return false; }
export function selectEquipment(_loadout:number, _choice:number):string | undefined { return undefined; }
export function equipmentFor(_loadout:number, _player:Cell, _entity?:Cell):string { return ''; }
export function primaryAction(_player:Cell & {equipment:string}, entity:Creature, _ground:Ground):Hit { return entity.health; }
// The other seed, on the choice number the engine's own rules use for it.
export function encounterRequest(choice:number):'recover' | 'next' | 'world' | undefined { return choice === 100 ? 'world' : undefined; }
export const nextEntity:((origin:Cell, requester:Cell, occupied:Cell[], ground:Ground) => Creature | undefined) | undefined = undefined;
