// No entity by default. A consuming game can supply this module at build time.
type Point = {x:number, y:number};
// Movement is opt-in. The default engine creates no timers.
export const turnMicros = 0n;
export const initialPlayerHealth = 1;
export function counterDamage(_from:Point, _target:Point):number { return 0; }
export function entityStep(_from:Point, _players:Point[]):Point|undefined { return undefined; }
export function initialEntity(_origin:Point): (Point & {health:number}) | undefined {
  return undefined;
}
export function validLoadout(_choice:number):boolean { return false; }
export function selectEquipment(_loadout:number, _choice:number):string|undefined { return undefined; }
export function equipmentFor(_loadout:number, _player:Point, _entity?:Point):string { return ''; }
export function primaryAction(_player:Point & {equipment:string}, entity:Point & {health:number}):number {
  return entity.health;
}
