// Test rules for shooting.test.cjs: combat.test.cjs's slime, plus a bow that
// shoots arrows and a longbow whose arrows pierce one target. Installed as
// rules.ts, so it can't import the other rules.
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
export function selectEquipment(loadout:number, choice:number) {
  if (loadout !== 1) return undefined;
  return choice === 3 ? 'sword' : choice === 4 ? 'bow' : choice === 5 ? 'longbow' : undefined;
}
// Swords swing; bows shoot (index.ts shootIntent, arrow.ts).
export function projectile(player:Cell & {equipment:string}) {
  if (player.equipment === 'bow') return {speed:20, range:12, damage:1, cooldownMicros:1_000_000n};
  if (player.equipment === 'longbow') return {speed:20, range:12, pierce:1, damage:1, cooldownMicros:1_000_000n};
  return undefined;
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
