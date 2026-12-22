// Going unseen, and seeing (arrow.ts veils, reveals; index.ts sightIn): whoever a
// shot that mends veils is no longer gone after by their foes, nor sent to a player
// who is one, until time is up or they strike or shoot; and where a shot that
// reveals stops, its side sees them for all that, and from further off. The same by
// a player's shot or one of a town's people.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-veil.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-veil-'))
require('./fixtures/towns.cjs')(out, pack => {
  const t = pack.towns
  t.order = ['hall', 'farm', 'barracks', 'farm']
  t.start = {gold: 3000, wood: 3000, built: 6, workers: 6}
  t.workers = 6; t.raid = {size: 9, first: 3600, for: 400}
  t.towns[0].units[1] = {...t.towns[0].units[1], creature: 'ember-healer', role: 'healer', equipment: 'staff', health: 20, rest: 1}
  t.towns[0].units[0] = {...t.towns[0].units[0], health: 20}
  t.towns[1].units[2] = {...t.towns[1].units[2], creature: 'tide-caster', equipment: 'wand', health: 20}
  t.towns[1].units[1] = {...t.towns[1].units[1], health: 20}
}, source => source.replace("  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n  staff: {hand:'two', equipment:'staff'},\n  wand: {hand:'two', equipment:'wand'},")
  .replace("  if (player.equipment === 'bow')", "  if (player.equipment === 'staff') return {speed:16, range:8, mends:2, cooldownMicros:1_000_000n, veils:{kind:'mist', seconds:6}};\n  if (player.equipment === 'wand') return {speed:14, range:12, damage:2, kind:'seed', cooldownMicros:100_000n, reveals:{kind:'eye', radius:5, seconds:4}};\n  if (player.equipment === 'bow')")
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
const put = (f, x, z, y = 0) => { db.npcBody.key.update({...body(f), x, z, y, vy: 0, crouch: false, grip: 0, downUntil: 0n}); db.npc.key.update({...npc(f), x: Math.round(x), z: Math.round(z)}) }
/** From where whoever is mended stands, UP north of the player. */
const place = (f, dx, dz, health = 20) => { put(f, here.x + dx, here.z + UP + dz); db.npc.key.update({...npc(f), health}) }
const side = (key, faction) => { db.allegiance.key.delete(key); if (faction) db.allegiance.insert({key, roomId: 'alpha', faction}) }
const player = 'player:' + a.sender.toHexString(), north = {ax: 0, ay: -40, az: 999}, south = {ax: 0, ay: -300, az: -954}
for (const f of [...db.folk.iter()]) if (!cast.some(c => c.key === f.key)) put(f, here.x + 200, here.z + 200)
const does = (f, intent) => { db.npcBody.key.update({...body(f), readyAt: 0n}); api.inside.perform(a, characterOf(a, 'npc:' + f.key), intent, sceneOf(a, 'alpha', true)) }
const byPlayer = () => api.shootIntent(a, {sequence: me().actionSeq + 1, ...north})
const byHealer = (f = healer) => { put(f, here.x, here.z); does(f, {act: 'shoot', ...north}) }
const laid = kind => [...db.projectile.iter()].filter(p => p.kind === kind && !p.stopped), veiled = () => [...db.veil.iter()].map(v => v.key).sort()
const health = (...of) => of.map(f => npc(f).health)
const none = () => assert.deepEqual([db.projectile.count(), db.veil.count(), db.omen.count(), db.balm.count(), db.flight.count(), db.shotBy.count()], [0, 0, 0, 0, 0, 0], 'nothing is left of any of them')
const clear = () => { run(12); for (const f of cast) place(f, 60, 60); db.veil.key.delete(player); for (const v of [...db.veil.iter()]) db.veil.key.delete(v.key); none() }

/** Whether the player is sent somebody: who they are, and where they stand. */
const sent = f => { const l = [api.npcsInMyRoom(a), api.npcMotionInMyRoom(a)].map(l => l.some(n => n.key === f.key)); assert.equal(l[0], l[1]); return l[0] }
/** Whom one of a town's goes after when they look now, from where they stand. */
const after = f => {
  db.folk.key.update({...db.folk.key.find(f.key), foe: '', shun: '', job: '', at: '', nextAt: 0n}); db.npcBody.key.update({...body(f), readyAt: 0n, vy: 0})
  for (const o of cast) if (o !== f && db.folk.key.find(o.key)) db.folk.key.update({...db.folk.key.find(o.key), nextAt: clock * 1000n})
  db.route.key.delete(f.key); const {key: _, ...was} = body(f)
  clock += 100_000n; a.timestamp.microsSinceUnixEpoch = clock; api.campTurn(timer(clock), {clock: db.campClock.roomId.find('alpha')})
  const {foe} = db.folk.key.find(f.key); db.npcBody.key.update({...body(f), ...was}); db.attack.key.delete('npc:' + f.key)
  return foe
}
const bolt = (dx = 0, dz = 4) => { place(hex, dx, dz); does(hex, {act: 'shoot', ...south}); run(0.5); place(hex, 60, 60) }
const is = f => 'npc:' + f.key

for (const [name, mend, by] of [['player', byPlayer, player], ['npc', byHealer, is(healer)]]) {
  side(player, 'ember'); clear()
  place(friend, 0, 0); mend(); run(1); assert.deepEqual([veiled(), laid('mist').length], [[], 0], 'nobody to mend')
  clear(); place(friend, 0, 0, 10); place(foe, 4, 0); assert.equal(after(foe), is(friend), 'gone after while they are seen')
  mend(); run(0.5); place(healer, 60, 60); const [m] = laid('mist')
  assert.deepEqual([veiled(), health(friend), laid('mist').length], [[is(friend)], [12], 1], name + ' mends and veils'); assert.equal(db.shotBy.id.find(m.id).who, by)
  assert.ok(Math.hypot(m.x - body(friend).x, m.z - body(friend).z) < 0.5 && !m.vx && !m.vz)
  // Sent to their own and to whoever has no quarrel with them, not to a foe.
  assert.ok(sent(friend)); side(player); assert.ok(sent(friend)); assert.equal(after(foe), '', 'and then nobody goes after them'); side(player, 'tide'); assert.ok(!sent(friend)); assert.ok(sent(foe))
  // What is on its way at them lands all the same, and shows them to its side.
  bolt(); assert.deepEqual([health(friend), laid('mist').length], [[10], 1]); assert.equal(laid('eye').length, 1); assert.deepEqual(veiled(), [is(friend)])
  assert.equal(after(foe), is(friend)); assert.ok(sent(friend), 'seen by a foe where the eye is')
  put(friend, here.x + 6, here.z + UP); assert.equal(after(foe), '', 'out of its reach'); assert.ok(!sent(friend)); put(friend, here.x, here.z + UP)
  run(3.8); assert.equal(laid('eye').length, 0); assert.equal(laid('mist').length, 0); assert.equal(after(foe), '', 'gone with the eye')
  run(2.5); after(foe); assert.deepEqual(veiled(), []); assert.equal(after(foe), is(friend), 'and the veil when its time is up'); assert.ok(sent(friend))
}
side(player)
{ // It ends with whatever they do to somebody, but not with mending.
  const veil = f => { place(f, 0, 0, 10); byHealer(second); run(0.5); assert.deepEqual(veiled(), [is(f)]) }
  clear(); veil(healer); put(friend, here.x, here.z + UP + 3); does(healer, {act: 'shoot', ...north}); assert.deepEqual(veiled(), [is(healer)], 'mending')
  for (const [f, intent] of [[foe, {act: 'swing', ax: 0, az: 1000, press: true}], [foe, {act: 'swing', ax: 0, az: 1000}], [hex, {act: 'shoot', ...north}]]) {
    side(is(f), 'ember'); clear(); veil(f); does(f, intent); assert.deepEqual(veiled(), [], intent.act); side(is(f), 'tide')
  }
  // And with them.
  clear(); veil(friend); db.npc.key.update({...npc(friend), health: 1}); bolt(); assert.ok(!npc(friend)?.health); assert.deepEqual(veiled(), [], 'dead')
}
{ // Seen from further off than anybody sees by themselves, and only while it lasts.
  clear(); place(near, 0, 0); place(foe, 22, 0); assert.equal(after(foe), '', 'too far off'); bolt(); assert.equal(laid('eye').length, 1)
  assert.equal(after(foe), is(near)); run(5); assert.equal(after(foe), '')
  side(is(hex), 'ember'); bolt(); run(0.5); assert.equal(laid('eye').length, 1); assert.equal(after(foe), '', 'the other side has nothing of it'); side(is(hex), 'tide')
}
{ // At an edge their row and their motion come and go together (sent), by where they really stand.
  const EYE = 5, FOLK_SEEN = 48; let shown = 0, not = 0
  side(player, 'tide'); clear(); place(near, 0, 0, 10); byHealer(); run(0.3); bolt(); const [eye] = laid('eye'); assert.ok(eye); assert.deepEqual(veiled(), [is(near)])
  for (let i = 0; i < 96; i++) for (const r of [4.75, 4.9, 4.999, 5.001, 5.1, 5.25]) {
    put(near, eye.x + r * Math.cos(i * Math.PI / 48), eye.z + r * Math.sin(i * Math.PI / 48)); const s = sent(near)
    assert.equal(s, r < EYE, `${r} from the eye, ${i}`); s ? shown++ : not++
  }
  assert.deepEqual([shown, not], [288, 288])
  // The same where nobody is sent any more, veiled or not.
  const {x, z} = me(), far = why => { for (const d of [47.6, 48, 48.2, 48.4, 48.6]) for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    put(foe, x + sx * d, z + sz * d); assert.equal(sent(foe), d <= FOLK_SEEN, `${d} off, ${why}`) } }
  far('with a veil about'); for (const v of [...db.veil.iter()]) db.veil.key.delete(v.key); far('without')
  const had = body(foe); db.npcBody.key.delete(foe.key); db.npc.key.update({...npc(foe), x: x + 3, z})
  assert.ok(api.npcsInMyRoom(a).some(n => n.key === foe.key), 'by their row while they have no body'); db.npcBody.insert(had); side(player)
}
{ // Everything goes with the room's old world.
  clear(); place(near, 0, 0, 10); byHealer(); run(0.5); assert.equal(veiled().length, 1); api.leave(a); api.joinRoom(a, {roomId: 'alpha', intent: 'host'}); assert.deepEqual(veiled(), [])
}
console.log('PASS veils and eyes, and their edges the same in both views')
