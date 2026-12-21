// Test rules for swings.test.cjs: the reaction rules (fixtures/impact-rules.ts)
// plus weapons with Pierce and Cleave and a sweepHit that counts the slime,
// hostile NPCs and other players (1 damage each) and passes friendly NPCs by.
// Installed as rules.ts, so it imports nothing.
export type Cell = {x:number, z:number};
export interface Ground { walkable(x:number, z:number):boolean }
export const turnMicros = 1_000_000n;
export const initialPlayerHealth = 4;
const near = (a:Cell, b:Cell) => Math.abs(a.x-b.x) + Math.abs(a.z-b.z) === 1;
export function initialEntity(origin:Cell, ground:Ground) {
  for (let x = origin.x + 2; x < origin.x + 12; x++)
    if (ground.walkable(x, origin.z)) return {x, z:origin.z, health:7};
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
export const backpackSize = 8;
export const items: Record<string, {slots?:string[], hand?:Hand, dual?:boolean, equipment?:string,
    twoHandedEquipment?:string, impact?:number, block?:boolean, pierce?:number, cleave?:number}> = {
  mace: {hand:'one', equipment:'sword', impact:1},
  shield: {hand:'off', block:true, impact:1},
  sword: {hand:'one', equipment:'sword'},
  handaxe: {hand:'one', equipment:'handaxe', pierce:1},
  // Reach through a line, but only the narrow arc.
  pike: {hand:'two', equipment:'pike', pierce:3},
  // A wide arc that still stops on the first target.
  scythe: {hand:'two', equipment:'scythe', cleave:4},
  // A battle axe: both.
  battleaxe: {hand:'two', equipment:'battleaxe', pierce:3, cleave:4},
};
// On the open ground north-east of the start, off the slime's row.
export function roomItems(_origin:Cell, _ground:Ground) {
  return [{item:'sword', x:0, z:2}, {item:'handaxe', x:0, z:3}, {item:'pike', x:0, z:4}, {item:'scythe', x:0, z:5},
    {item:'battleaxe', x:0, z:6}, {item:'mace', x:0, z:7}];
}

// Long windows, so a test can land several hits inside one reaction.
export const reactionMicros = {flinch:2_000_000n, stagger:3_000_000n, knockdown:4_000_000n};
// The odds grow with the share of current health the hit took and with
// Impact: half of them a flinch, three tenths a stagger, a fifth a knockdown.
export type Hit = {ratio:number, impact:number, damage:number, health:number, cause:string, weapon:string};
export const seen: Hit[] = [];
export function reactionOdds(hit:Hit) {
  seen.push(hit);
  const p = Math.min(1, hit.ratio + 0.1 * hit.impact);
  return {flinch:p * 0.5, stagger:p * 0.3, knockdown:p * 0.2};
}

export type Victim = {kind:'creature' | 'npc' | 'player', name:string, stance:string, health:number, x:number, z:number};
export const swept: {attacker:string, target:Victim}[] = [];
export function sweepHit(attacker:Cell & {equipment:string}, target:Victim, _ground:Ground) {
  swept.push({attacker:attacker.equipment, target});
  return target.kind === 'npc' && target.stance === 'friendly' ? undefined : 1;
}
// Weapons only from drawn kits, as an opt-in game has it.
export const kitsOnly = true;
