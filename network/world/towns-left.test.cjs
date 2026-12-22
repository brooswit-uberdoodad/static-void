// What a shot leaves where it stops (arrow.ts leaves): it lies on the floor for
// a while and hurts, time after time, whoever the shot could have hit and is
// near it with no wall between. The same by a player's shot or a town caster's;
// a new one from the same hands in the same room ends the last; and nothing is left of any.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-left.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-left-'))
require('./fixtures/towns.cjs')(out, pack => {
  const t = pack.towns
  t.order = ['hall', 'farm', 'barracks', 'farm']
  t.start = {gold: 3000, wood: 3000, built: 6, workers: 6}
  t.workers = 6; t.raid = {size: 9, first: 3600, for: 400}
  t.towns[0].units[1] = {...t.towns[0].units[1], creature: 'ember-caster', equipment: 'wand', health: 6, rest: 1}
}, source => source.replace("  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n  wand: {hand:'two', equipment:'wand'},")
  .replace("  if (player.equipment === 'bow')", "  if (player.equipment === 'wand') return {speed:14, range:12, damage:2, kind:'seed', cooldownMicros:1_000_000n, leaves:{kind:'mire', radius:2, damage:1, seconds:4, every:1}};\n  if (player.equipment === 'bow')")
  // Whatever can, throws them off what they are doing.
  .replace(/export function reactionOdds[\s\S]*?\n}\n/, '') + "\nexport function reactionOdds() { return {flinch:1}; }\n")
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const {api, client, timer, db} = require('./test-module.cjs')(out), {sceneOf, characterOf} = api.inside
const who = {name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }}
const a = client(who); let clock = 1_000_000n, ticks = 0
a.timestamp.microsSinceUnixEpoch = clock
api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
const npc = f => db.npc.key.find(f.key), body = f => db.npcBody.key.find(f.key)
const folk = (n, kind) => [...db.folk.iter()].filter(f => f.town === 'alpha/' + n && npc(f)?.health && (!kind || f.unit === n + '-' + kind))
const run = (seconds, camps) => {
  for (let i = 0; i < seconds * 20; i++) {
    clock += 50_000n; a.timestamp.microsSinceUnixEpoch = clock
    const camp = camps && db.campClock.roomId.find('alpha'); if (camp && ++ticks % 2 === 0) api.campTurn(timer(clock), {clock: camp})
    const s = db.shotClock.roomId.find('alpha'); if (s) api.shotTurn(timer(clock), {clock: s})
  }
}
let s = 0; for (; s < 400 && !(folk('ember', 'caster').length && folk('tide', 'fighter').length); s++) run(1, true)
const [caster] = folk('ember', 'caster'), [friend] = folk('ember', 'worker'), [foe, second, third] = [...folk('tide', 'fighter'), ...folk('tide', 'worker')]
assert.ok(caster && friend && third); console.log('a caster after', s, 's')

const me = () => db.player.identity.find(a.sender), at = db.motion.identity.find(a.sender), here = {x: Math.round(at.x), z: Math.round(at.z)}, UP = 5
const wand = db.item.insert({id: 0n, roomId: 'alpha', def: 'wand', owner: '', slot: '', scope: 'alpha', ...here}).id
api.pickUp(a, {itemId: wand}); api.moveItem(a, {itemId: wand, to: 'kit0.mainHand'}); api.setDrawn(a, {drawn: true})
const put = (f, x, z, y = 0) => db.npcBody.key.update({...body(f), x, z, y, vy: 0, crouch: false, grip: 0, downUntil: 0n})
const place = (f, dx, dz, health = 20) => { put(f, here.x + dx, here.z + UP + dz); db.npc.key.update({...npc(f), health}) }
const side = (key, faction) => { db.allegiance.key.delete(key); if (faction) db.allegiance.insert({key, roomId: 'alpha', faction}) }
const player = 'player:' + a.sender.toHexString(), level = {ax: 0, ay: -40, az: 999}, cast = [caster, friend, foe, second, third]
const byPlayer = (aim = level) => api.shootIntent(a, {sequence: me().actionSeq + 1, ...aim})
const byCaster = (aim = level) => { put(caster, here.x, here.z); db.npcBody.key.update({...body(caster), readyAt: 0n}); api.inside.perform(a, characterOf(a, 'npc:' + caster.key), {act: 'shoot', ...aim}, sceneOf(a, 'alpha', true)) }
for (const f of [...db.folk.iter()]) if (!cast.some(c => c.key === f.key)) put(f, here.x + 200, here.z + 200)
const lying = () => [...db.projectile.iter()].filter(p => p.kind === 'mire'), health = (...of) => of.map(f => npc(f).health)
const clear = () => { run(6); for (const f of cast) place(f, 60, 60); assert.deepEqual([db.projectile.count(), db.left.count(), db.flight.count(), db.shotBy.count()], [0, 0, 0, 0], 'nothing is left of any of them') }

for (const [name, shoot, by] of [['player', byPlayer, player], ['npc', byCaster, 'npc:' + caster.key]]) {
  side(player, 'ember'); clear()
  // One hit and staying in it, one beside them, one of the shooter's own there too.
  place(foe, 0, 0); place(second, 1, 0); place(friend, -1, 0); shoot()
  assert.equal(lying().length, 0, 'not before it lands'); run(0.5)
  const [m] = lying(); assert.equal(lying().length, 1); assert.equal(db.projectile.count(), 2, 'the shot and what it left')
  assert.deepEqual([m.vx, m.vy, m.vz, m.gravity, m.stopped, m.until], [0, 0, 0, 0, 0n, 4_000_000n], name)
  assert.equal(db.shotBy.id.find(m.id).who, by)
  assert.deepEqual(health(foe, second, friend), [18, 20, 20], 'the shot alone, to begin with')
  const {world} = sceneOf(a, 'alpha', true); assert.ok(!world.solid(m.x, m.y, m.z) && world.solid(m.x, m.y - 0.7, m.z), 'on the ground')
  const reeled = db.hitState.key.find('npc:' + foe.key)?.seq ?? 0
  run(1); assert.deepEqual(health(foe, second, friend), [17, 19, 20], 'a second in')
  place(second, 9, 0, 19); place(third, 0, 1); run(1); assert.deepEqual(health(foe, second, third), [16, 19, 19], 'out of it, and into it')
  run(4); assert.deepEqual(health(foe, second, third, friend), [14, 19, 17, 20], 'four times in all')
  assert.equal(db.hitState.key.find('npc:' + foe.key)?.seq ?? 0, reeled, 'and it threw nobody off')
  assert.equal(db.hitState.key.find('npc:' + third.key), undefined)
  // Spent in the air at the end of its flight, it lies on the ground below; and a second ends the first.
  clear(); shoot({ax: 0, ay: 300, az: 954}); run(1.5); const [high] = lying(); assert.ok(high.z > here.z + 10 && !world.solid(high.x, high.y, high.z) && world.solid(high.x, high.y - 0.7, high.z), 'fallen to the ground')
  place(foe, 0, 0); shoot(); run(1); assert.equal(lying().filter(p => !p.stopped).length, 1, 'one at a time'); assert.ok(!lying().some(p => p.id === high.id && !p.stopped))
  // Killed by it, long after it was cast: that is the shooter's doing.
  db.npc.key.update({...npc(foe), health: 1}); for (const g of [...db.grudge.iter()]) db.grudge.key.delete(g.key)
  run(1); assert.equal(npc(foe).health, 0); assert.equal(db.grudge.count(), name === 'player' ? 1 : 0, name + '\'s doing'); db.npc.key.update({...npc(foe), health: 20})
}
{ // Whom it hurts goes by whose it is: a caster's spares one of nobody's, a player's does not.
  clear(); side('npc:' + third.key, '')
  for (const [shoot, left] of [[byCaster, 20], [byPlayer, 16]]) { side(player, ''); clear(); place(foe, 0, 0); place(third, 1, 0); shoot(); run(5); assert.deepEqual(health(foe, third), [14, left]) }
  side('npc:' + third.key, 'tide')
}
{ // A clock that comes late owes what fell due while it lay there, and no more.
  clear(); place(foe, 0, 0); byPlayer(); run(0.5); assert.deepEqual(health(foe), [18]); clock += 20_000_000n; run(0.1); assert.deepEqual(health(foe), [14])
}
{ // Through no wall: against one of the hall's a block thick, with somebody on either side of it.
  clear(); const {world} = sceneOf(a, 'alpha', true), {site: {x, z, size, base}} = require(out + '/check/survey.js').townsOf(Number(db.roomSeed.roomId.find('alpha')?.seed ?? 0)).find(s => s.name === 'ember')
  const y = base, free = (i, k) => [0.2, 1, 1.7].every(h => !world.solid(i, y + h, k)); let o
  for (let i = x + 2; i < x + size - 2 && !o; i++) for (let k = z + 6; k < z + size - 2 && !o; k++)
    if ([0.2, 1, 1.7].every(h => [-2, -1, 0, 1, 2].every(d => world.solid(i + d, y + h, k))) && free(i, k - 1) && free(i, k + 1) && [2, 3, 4].every(d => free(i, k - d))) o = {x: i, z: k}
  assert.ok(o, 'a wall one block thick')
  put(caster, o.x, o.z - 4, y); put(foe, o.x, o.z + 1, y); put(second, o.x, o.z - 3, y); side(player, ''); for (const f of [foe, second]) db.npc.key.update({...npc(f), health: 20})
  db.npcBody.key.update({...body(caster), readyAt: 0n}); api.inside.perform(a, characterOf(a, 'npc:' + caster.key), {act: 'shoot', ...level}, sceneOf(a, 'alpha', true)); put(second, o.x + 1, o.z - 1, y)
  run(5); assert.deepEqual(health(foe, second), [20, 16], 'only this side of the wall')
}
{ // One in each room: cast in alpha, leave, host beta and cast there, and alpha's lies its whole time; a second in beta ends only beta's.
  side(player, ''); clear(); byPlayer(); run(1); const [m] = lying(), ends = p => db.flight.id.find(p.id).end; assert.equal(ends(m), 4_000_000n)
  const was = db.item.id.find(wand); api.leave(a); api.joinRoom(a, {roomId: 'beta', intent: 'host'})
  const other = was && db.item.insert({...was, id: 0n, roomId: 'beta', owner: '', slot: '', scope: 'beta', x: db.motion.identity.find(a.sender).x, z: db.motion.identity.find(a.sender).z}).id
  api.pickUp(a, {itemId: other}); api.moveItem(a, {itemId: other, to: 'kit0.mainHand'}); api.setDrawn(a, {drawn: true})
  const beta = seconds => { for (let i = 0; i < seconds * 20; i++) { clock += 50_000n; a.timestamp.microsSinceUnixEpoch = clock; const c = db.shotClock.roomId.find('beta'); if (c) api.shotTurn(timer(clock), {clock: c}) } }
  const there = () => lying().filter(p => p.roomId === 'beta')
  byPlayer(); beta(1); const [first] = there(); assert.ok(first, 'one in beta too'); assert.equal(ends(m), 4_000_000n, "alpha's is left alone")
  beta(0.5); byPlayer(); beta(1); assert.equal(there().filter(p => !p.stopped).length, 1, 'still one at a time in beta'); assert.ok(!there().some(p => p.id === first.id && !p.stopped))
  assert.equal(ends(m), 4_000_000n); beta(6); assert.equal(there().length, 0); run(1); assert.equal(lying().length, 0)
}
assert.deepEqual([db.projectile.count(), db.left.count(), db.flight.count(), db.shotBy.count()], [0, 0, 0, 0])
console.log('PASS left')
