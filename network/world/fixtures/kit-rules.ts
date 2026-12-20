// Test rules for kits.test.cjs: the item rules (fixtures/item-rules.ts) with
// kitsOnly on, so weapons come only from drawn kits, and a bow that shoots.
// The old loadout picks are still here, to show a kits-only game ignores
// them. Installed as rules.ts, so it imports nothing.
export type Cell = {x:number, z:number};
export interface Ground { walkable(x:number, z:number):boolean }
export const turnMicros = 1_000_000n;
export const initialPlayerHealth = 2;
const near = (a:Cell, b:Cell) => Math.abs(a.x-b.x) + Math.abs(a.z-b.z) === 1;
export function initialEntity(origin:Cell, ground:Ground) {
  for (let x = origin.x + 2; x < origin.x + 12; x++)
    if (ground.walkable(x, origin.z)) return {x, z:origin.z, health:2};
}
export function counterDamage(from:Cell, target:Cell, _ground:Ground) { return near(from,target) ? 1 : 0; }
export function entityStep(from:Cell, players:Cell[], ground:Ground) {
  const target = players[0];
  if (!target || near(from,target)) return;
  const dx = Math.sign(target.x-from.x), dz = Math.sign(target.z-from.z);
  for (const c of [{x:from.x+dx, z:from.z}, {x:from.x, z:from.z+dz}])
    if ((c.x!==from.x || c.z!==from.z) && ground.walkable(c.x,c.z)) return c;
}
export function validLoadout(choice:number) { return choice === 1; }
export function selectEquipment(loadout:number, choice:number) { return loadout === 1 && choice === 4 ? 'bow' : undefined; }
export const kitsOnly = true;
export function projectile(player:Cell & {equipment:string}) {
  return player.equipment === 'bow' ? {speed:20, range:12, damage:1, cooldownMicros:1_000_000n} : undefined;
}
export function equipmentFor(loadout:number, _player:Cell, _entity?:Cell) { return loadout ? 'sword' : ''; }
export function primaryAction(player:Cell & {equipment:string}, entity:Cell & {health:number}, ground:Ground) {
  // The ground reaches the rules, so a game can block shots with walls.
  if (!ground.walkable(player.x, player.z)) return entity.health;
  return near(player,entity) ? {health:entity.health-1, cooldownMicros:500_000n} : entity.health;
}
export function encounterRequest(choice:number): 'recover' | 'next' | 'world' | undefined {
  if (choice === 10) return 'recover' as const;
  if (choice === 11) return 'next' as const;
  if (choice === 100) return 'world' as const;
}

type Hand = 'one' | 'versatile' | 'two' | 'off';
export const equipmentSlots = ['head', 'chest', 'hands', 'feet', 'ammo'];
export const backpackSize = 4;
export const items: Record<string, {slots?:string[], hand?:Hand, dual?:boolean, equipment?:string, twoHandedEquipment?:string, pierce?:number, cleave?:number}> = {
  sword: {hand:'versatile', dual:true, equipment:'sword', twoHandedEquipment:'sword'},
  knife: {hand:'one', dual:true, equipment:'sword', pierce:0},
  shield: {hand:'off'},
  axe: {hand:'two', equipment:'sword', pierce:3, cleave:2},
  bow: {hand:'two', equipment:'bow'},
  quiver: {slots:['ammo']},
  boots: {slots:['feet']},
};
// On the open ground north-east of the start (cells west and south of the
// start sit in chunks whose neighbours aren't loaded yet), off the slime's
// row. The far sword tests reach; the unknown item is skipped.
export function roomItems(_origin:Cell, _ground:Ground) {
  return [
    {item:'sword', x:0, z:1}, {item:'shield', x:1, z:1}, {item:'axe', x:0, z:2},
    {item:'knife', x:1, z:2}, {item:'bow', x:2, z:2}, {item:'quiver', x:2, z:1},
    {item:'boots', x:3, z:2}, {item:'sword', x:0, z:4}, {item:'nothing', x:1, z:3},
  ];
}
