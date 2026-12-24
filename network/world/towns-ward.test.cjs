// What a shot that mends leaves by whom it mends (arrow.ts wards): it lies on
// the floor for a while and takes what would hurt its sender or their friends
// near it with no wall between, up to so much in all. The same by a player's
// shot or a town healer's.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-ward.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-ward-'))
require('./fixtures/towns.cjs')(out, pack => {
  const t = pack.towns
  t.order = ['hall', 'farm', 'barracks', 'farm']
  t.start = {gold: 3000, wood: 3000, built: 6, workers: 6}
  t.workers = 6; t.raid = {size: 9, first: 3600, for: 400}
  t.towns[0].units[1] = {...t.towns[0].units[1], creature: 'ember-healer', role: 'healer', equipment: 'staff', health: 20, rest: 1}
  t.towns[0].units[0] = {...t.towns[0].units[0], health: 20}
  t.towns[1].units[2] = {...t.towns[1].units[2], creature: 'tide-caster', equipment: 'wand'}
}, source => source.replace("  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n  staff: {hand:'two', equipment:'staff'},\n  wand: {hand:'two', equipment:'wand'},")
  .replace("  if (player.equipment === 'bow')", "  if (player.equipment === 'staff') return {speed:16, range:8, mends:2, cooldownMicros:1_000_000n, wards:{kind:'light', radius:2, seconds:4, takes:5}};\n  if (player.equipment === 'wand') return {speed:14, range:12, damage:2, kind:'seed', cooldownMicros:100_000n, leaves:{kind:'mire', radius:2, damage:1, seconds:4, every:1}};\n  if (player.equipment === 'bow')")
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
let s = 0; for (; s < 400 && !(folk('ember', 'healer').length > 1 && folk('tide', 'caster').length && folk('tide', 'fighter').length); s++) run(1, true)
const [healer, second] = folk('ember', 'healer'), [friend, near] = folk('ember', 'worker'), [foe] = folk('tide', 'fighter'), [hex] = folk('tide', 'caster')
const cast = [healer, second, friend, near, foe, hex]; assert.ok(cast.every(Boolean)); console.log('all there after', s, 's')

const me = () => db.player.identity.find(a.sender), at = db.motion.identity.find(a.sender), here = {x: Math.round(at.x), z: Math.round(at.z)}, UP = 5
const staff = db.item.insert({id: 0n, roomId: 'alpha', def: 'staff', owner: '', slot: '', scope: 'alpha', ...here}).id
api.pickUp(a, {itemId: staff}); api.moveItem(a, {itemId: staff, to: 'kit0.mainHand'}); api.setDrawn(a, {drawn: true})
const put = (f, x, z, y = 0) => db.npcBody.key.update({...body(f), x, z, y, vy: 0, crouch: false, grip: 0, downUntil: 0n})
/** From where whoever is mended stands, UP north of the player. */
const place = (f, dx, dz, health = 20) => { put(f, here.x + dx, here.z + UP + dz); db.npc.key.update({...npc(f), health}) }
const side = (key, faction) => { db.allegiance.key.delete(key); if (faction) db.allegiance.insert({key, roomId: 'alpha', faction}) }
const player = 'player:' + a.sender.toHexString(), north = {ax: 0, ay: -40, az: 999}, south = {ax: 0, ay: -300, az: -954}
for (const f of [...db.folk.iter()]) if (!cast.some(c => c.key === f.key)) put(f, here.x + 200, here.z + 200)
const does = (f, intent) => { db.npcBody.key.update({...body(f), readyAt: 0n}); api.inside.perform(a, characterOf(a, 'npc:' + f.key), intent, sceneOf(a, 'alpha', true)) }
const byPlayer = () => api.shootIntent(a, {sequence: me().actionSeq + 1, ...north})
const byHealer = (f = healer) => { put(f, here.x, here.z); does(f, {act: 'shoot', ...north}) }
/** A blow of 1 at whoever stands south of it, and a bolt of 2 that leaves a mire of 1 a second, four times. */
const cut = (dx = 0) => { place(foe, dx, 1); does(foe, {act: 'swing', ax: 0, az: -1000}); run(0.3); place(foe, 60, 60) }
const bolt = () => { place(hex, 0, 4); does(hex, {act: 'shoot', ...south}); run(0.5); place(hex, 60, 60) }
const wards = () => [...db.projectile.iter()].filter(p => p.kind === 'light'), up = () => wards().filter(p => !p.stopped)
const health = (...of) => of.map(f => npc(f).health), takes = () => [...db.ward.iter()].filter(w => w.up).map(w => w.takes)
const none = () => assert.deepEqual([db.projectile.count(), db.ward.count(), db.balm.count(), db.left.count(), db.flight.count(), db.shotBy.count()], [0, 0, 0, 0, 0, 0], 'nothing is left of any of them')
const clear = () => { run(6); for (const f of cast) place(f, 60, 60); none() }
/** What the last swing of the foe's met. */
const met = () => [...db.strike.iter()].filter(r => r.by === 'npc:' + foe.key && r.target).map(r => r.outcome)
const reeled = f => db.hitState.key.find('npc:' + f.key)?.seq ?? 0

for (const [name, mend, by] of [['player', byPlayer, player], ['npc', byHealer, 'npc:' + healer.key]]) {
  side(player, 'ember'); clear()
  // One of theirs who is well is passed by, and nothing is left there.
  place(friend, 0, 0); mend(); run(1); assert.equal(wards().length, 0, 'nobody to mend')
  clear(); place(friend, 0, 0, 10); mend(); run(0.6)
  const [w] = wards(); assert.deepEqual([wards().length, health(friend), takes()], [1, [12], [5]], name + ' mends, and leaves it there')
  assert.deepEqual([w.vx, w.vy, w.vz, w.gravity, w.stopped, w.until], [0, 0, 0, 0, 0n, 4_000_000n]); assert.equal(db.shotBy.id.find(w.id).who, by)
  assert.ok(Math.hypot(w.x - here.x, w.z - here.z - UP) < 0.1); assert.ok(!sceneOf(a, 'alpha', true).world.solid(w.x, w.y, w.z) && sceneOf(a, 'alpha', true).world.solid(w.x, w.y - 0.7, w.z), 'on the ground by them')
  // A blow is stopped, and does nothing at all to them.
  const was = reeled(friend); cut(); assert.deepEqual([health(friend), takes(), met(), reeled(friend)], [[12], [4], ['blocked'], was], 'taken whole')
  // So is one at somebody else of theirs beside it, but not at one out of reach of it.
  place(near, 1.5, 0); cut(1.5); assert.deepEqual([health(near), takes()], [[20], [3]]); place(near, 3, 0); cut(3); assert.deepEqual([health(near), takes(), met()], [[19], [3], ['hit']], 'out of reach')
  assert.ok(reeled(near), 'which does throw them off'); place(near, 60, 60)
  // It takes no more than it can: 2 of the bolt, 1 of what that left, and then it is over with time to spare.
  bolt(); assert.deepEqual([health(friend), takes()], [[12], [1]]); run(1); assert.deepEqual([health(friend), up().length], [[12], 0], 'spent, and gone')
  run(1); assert.deepEqual(health(friend), [11], 'and shelters nobody any more')
  // Half a blow when that is what it has left.
  clear(); place(friend, 0, 0, 10); mend(); run(0.6); for (let i = 0; i < 4; i++) cut(); assert.deepEqual([health(friend), takes()], [[12], [1]]); bolt(); assert.deepEqual([health(friend), up().length], [[11], 0], 'the rest gets through')
  // Time runs out on it too.
  clear(); place(friend, 0, 0, 10); mend(); run(4.3); cut(); assert.deepEqual([health(friend), met()], [[11], ['hit']], 'four seconds')
  // A second of theirs ends the first.
  clear(); place(friend, 0, 0, 10); mend(); run(2); const [first] = up(); mend(); run(0.6); assert.equal(up().length, 1, 'one at a time'); assert.notEqual(up()[0].id, first.id); assert.equal(health(friend)[0], 14)
}
{ // Two healers' do add up, the older first; and a healer has the good of their own.
  clear(); place(friend, 0, 0, 10); byHealer(); run(0.6); put(healer, here.x + 9, here.z); byHealer(second); run(0.6); assert.equal(up().length, 2)
  const of = f => db.ward.id.find(up().find(p => db.shotBy.id.find(p.id).who === 'npc:' + f.key)?.id)?.takes
  cut(); assert.deepEqual([of(healer), of(second), health(friend)], [4, 5, [14]]); place(healer, 1, 0); cut(1); assert.deepEqual([of(healer), health(healer)], [3, [20]])
  bolt(); assert.equal(of(healer), 1); run(1); assert.equal(of(healer), undefined); assert.equal(health(friend)[0], 14)
}
{ // A foe who stands by it has nothing of it, whoever cuts them.
  clear(); place(friend, 0, 0, 10); byHealer(); run(0.6); place(friend, 60, 60); place(hex, 0, 0); side('npc:' + foe.key, 'ember'); cut(); assert.deepEqual([health(hex), takes()], [[19], [5]]); side('npc:' + foe.key, 'tide')
}
{ // Not through a wall: against one of the hall's a block thick, with somebody on either side of it.
  clear(); const {world} = sceneOf(a, 'alpha', true), {site: {x, z, size, base}} = require(out + '/check/survey.js').townsOf(Number(db.roomSeed.roomId.find('alpha')?.seed ?? 0)).find(s => s.name === 'ember')
  const y = base, free = (i, k) => [0.2, 1, 1.7].every(h => !world.solid(i, y + h, k)); let o
  for (let i = x + 2; i < x + size - 2 && !o; i++) for (let k = z + 6; k < z + size - 2 && !o; k++)
    if ([0.2, 1, 1.7].every(h => [-2, -1, 0, 1, 2].every(d => world.solid(i + d, y + h, k))) && free(i, k - 1) && free(i, k + 1) && free(i, k + 2) && [2, 3, 4].every(d => free(i, k - d))) o = {x: i, z: k}
  assert.ok(o, 'a wall one block thick')
  put(friend, o.x, o.z - 1, y); put(near, o.x, o.z + 1, y); put(healer, o.x, o.z - 4, y); for (const f of [friend, near]) db.npc.key.update({...npc(f), health: 10})
  does(healer, {act: 'shoot', ...north}); run(0.6); assert.deepEqual([up().length, health(friend, near)], [1, [12, 10]])
  put(foe, o.x, o.z + 2, y); does(foe, {act: 'swing', ax: 0, az: -1000}); run(0.3); assert.deepEqual([health(near), takes()], [[9], [5]], 'the far side has nothing of it')
  put(foe, o.x, o.z - 2, y); does(foe, {act: 'swing', ax: 0, az: 1000}); run(0.3); assert.deepEqual([health(friend), takes()], [[12], [4]])
}
{ // Another player who is no foe is mended and sheltered too, though not from the sender's own blow; one who is a foe isn't.
  clear(); const other = {name: 'C', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeC' }}, c = client(other), key = 'player:c0ffeeC', it = () => db.player.identity.find(other).health
  c.timestamp.microsSinceUnixEpoch = clock; api.joinRoom(c, {roomId: 'alpha', intent: 'join'})
  const stand = health => { db.motion.identity.update({...db.motion.identity.find(other), x: here.x, z: here.z + UP, y: 0, vy: 0}); db.player.identity.update({...db.player.identity.find(other), x: here.x, z: here.z + UP, health}) }
  const blow = who => api.inside.hitCharacter(a, characterOf(a, key), 1, sceneOf(a, 'alpha', true).land, {who, impact: 0, cause: 'swing', weapon: 'sword', from: here})
  side(player, ''); side(key, 'ember'); stand(10); byPlayer(); run(0.6); assert.deepEqual([it(), takes()], [12, [5]], 'mended, with a ward')
  stand(12); cut(); assert.deepEqual([it(), takes()], [12, [4]], 'which takes what a foe of theirs does')
  assert.equal(blow(player), 'hit'); assert.deepEqual([it(), takes()], [11, [4]], 'not what its sender does'); assert.equal(blow('npc:' + foe.key), 'blocked')
  clear(); side(key, ''); stand(10); byPlayer(); run(0.6); assert.deepEqual([it(), takes()], [12, [5]], 'nor does either need a faction')
  clear(); side(player, 'ember'); side(key, 'tide'); stand(10); byPlayer(); run(0.6); assert.deepEqual([it(), takes()], [10, []], 'a player at war with them has none of it')
  // In the lee of one of theirs, a foe is out in the open.
  stand(20); place(friend, 0, 0, 10); byHealer(); run(0.6); assert.deepEqual(takes(), [5]); place(friend, 60, 60); stand(10); blow(player); assert.deepEqual([it(), takes()], [9, [5]])
  side(key, ''); api.leave(c); clear()
}
{ // One in each room: cast in alpha, leave, host beta and cast there. Alpha's lies its whole time, and neither takes what is done in the other.
  clear(); side(player, 'ember'); place(friend, 0, 0, 10); byPlayer(); run(0.6); const [m] = up(), was = db.item.id.find(staff), ends = p => db.flight.id.find(p.id).end
  api.leave(a); api.joinRoom(a, {roomId: 'beta', intent: 'host'})
  const spot = db.motion.identity.find(a.sender), other = db.item.insert({...was, id: 0n, roomId: 'beta', owner: '', slot: '', scope: 'beta', x: spot.x, z: spot.z}).id
  api.pickUp(a, {itemId: other}); api.moveItem(a, {itemId: other, to: 'kit0.mainHand'}); api.setDrawn(a, {drawn: true})
  const them = {name: 'B', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeB' }}, b = client(them), ally = 'player:' + them.toHexString()
  b.timestamp.microsSinceUnixEpoch = clock; api.joinRoom(b, {roomId: 'beta', intent: 'join'})
  for (const key of [player, ally]) { db.allegiance.key.delete(key); db.allegiance.insert({key, roomId: 'beta', faction: 'ember'}) }
  db.motion.identity.update({...db.motion.identity.find(them), x: spot.x, z: spot.z + 2})
  const hurt = () => { const p = db.player.identity.find(them); db.player.identity.update({...p, health: p.health - 2}) }
  const beta = seconds => { for (let i = 0; i < seconds * 20; i++) { clock += 50_000n; a.timestamp.microsSinceUnixEpoch = clock; const c = db.shotClock.roomId.find('beta'); if (c) api.shotTurn(timer(clock), {clock: c}) } }
  const there = () => up().filter(p => p.roomId === 'beta')
  hurt(); byPlayer(); beta(0.6); assert.equal(there().length, 1, 'one in beta too'); assert.equal(ends(m), 4_000_000n, "alpha's is left alone")
  cut(); assert.deepEqual([health(friend), db.ward.id.find(m.id).takes], [[12], 4], 'and still shelters whoever is there')
  const [first] = there(); hurt(); beta(1); byPlayer(); beta(0.6); const [last] = there(); assert.ok(there().length === 1 && last.id !== first.id, 'one at a time in beta'); assert.equal(ends(m), 4_000_000n)
  run(2); assert.ok(!up().some(p => p.id === m.id)); db.projectile.id.update({...db.projectile.id.find(last.id), x: m.x, y: m.y, z: m.z})
  cut(); assert.deepEqual([health(friend), db.ward.id.find(last.id).takes], [[11], 5], "beta's shelters nobody in alpha"); beta(6)
}
run(6); none()
console.log('PASS wards')
