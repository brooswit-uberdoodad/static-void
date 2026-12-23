// Ridables (ridables.ts): a mount and an artifact on one contract. The pack's
// data, how a hit is shared, who may get on and what a beast does by itself, as
// pure rules; then in a room, for a player and for an NPC through the very same
// intents: get on, go at its pace, fight with what it brings, be hit, be thrown,
// die, get off and on again, and who is locked out meanwhile.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/ridables.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'ridables-'))
const steed = {pace: 1.5, seat: 1.4, tall: 2.4, health: 8, rider: 75, skittish: true, regard: 10}
const engine = {pace: 0.5, seat: 1.2, tall: 2.8, health: 40, rider: 5, weapon: 'lobber', braced: true}
const WINDUP = 900_000n
require('./fixtures/towns.cjs')(out, pack => {
  pack.ridables = {kinds: {steed, engine}, placed: [{kind: 'engine', x: 6, z: 0, returns: 20}, {kind: 'steed', x: 0, z: 9}]}
}, source => source.replace("  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n  lobber: {hand:'two', equipment:'lobber'},")
  .replace("  if (player.equipment === 'bow')", `  if (player.equipment === 'lobber') return {speed:14, range:18, gravity:10, damage:2, kind:'stone', cooldownMicros:2_000_000n, windupMicros:${WINDUP}n, burst:{radius:1.8, damage:1}};\n  if (player.equipment === 'bow')`))
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns', 'ridables'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const {checkRidables, shared, exposed, refusal, roam, FIRST_OWED} = require(out + '/check/ridables.js'), {checkShot} = require(out + '/check/arrow.js')

// ---- The data ----
checkRidables({kinds: {steed, engine}})
const bad = (change, why) => assert.throws(() => checkRidables({kinds: {steed: {...steed, ...change}}}), why)
bad({pace: 0}, /pace must/); bad({pace: 1.1}, /pace must/); bad({pace: 2.25}, /pace must/); bad({tall: 1}, /tall must/); bad({tall: 3}, /tall must/)
bad({seat: 2.4}, /seat must/); bad({seat: 0}, /seat must/); bad({health: 0}, /health must/); bad({health: 1.5}, /health must/); bad({rider: 101}, /percentage/)
bad({rider: undefined}, /percentage/); bad({regard: 2000}, /regard must/); bad({weapon: ''}, /weapon must/); bad({braced: 1}, /true or false/)
assert.throws(() => checkRidables({kinds: {}}), /1\.\.32 kinds/)
assert.throws(() => checkRidables({kinds: {steed}, placed: [{kind: 'cart', x: 0, z: 0}]}), /missing kind: cart/)
assert.throws(() => checkRidables({kinds: {steed}, placed: [{kind: 'steed', x: 0.5, z: 0}]}), /whole x and z/)
assert.throws(() => checkRidables({kinds: {steed}, placed: [{kind: 'steed', x: 0, z: 0, returns: 1}]}), /returns must/)
const shot = {speed: 10, range: 10}
assert.equal(checkShot(shot).windupMicros, undefined); assert.equal(checkShot({...shot, windupMicros: 5n}).windupMicros, 5n)
for (const windupMicros of [5, -1n, 10_000_001n]) assert.equal(checkShot({...shot, windupMicros}), undefined)

// ---- One hit in two parts that add up to it, and in the end to the kind's shares ----
for (const [kind, rider] of [[steed, 0.75], [engine, 0.05], [{rider: 0}, 0], [{rider: 100}, 1], [{rider: 33}, 0.33]]) for (const damage of [1, 2, 3, 7, 40]) {
  let owed = FIRST_OWED, had = 0, all = 0
  for (let i = 0; i < 400; i++) {
    const part = shared(kind, damage, owed); owed = part.owed
    assert(Number.isInteger(part.rider) && part.rider >= 0 && part.ride >= 0 && part.rider + part.ride === damage && owed >= 0 && owed < 100)
    had += part.rider; all += damage
    assert(Math.abs(had - all * rider) <= 1, 'never a point away from its share')
  }
}
assert(!exposed(steed, 0, undefined) && !exposed(steed, 3, 4.3) && exposed(steed, 3, 4.4))

// ---- Who may get on ----
const held = {health: 5, rider: '', keeper: '', faction: 'ember', parked: true}
const npc = {key: 'npc:1', player: false, faction: 'ember', regard: 0}, person = {key: 'player:1', player: true, faction: '', regard: 9}
for (const [it, asker, says] of [
  [{}, npc, undefined], [{}, {...npc, faction: 'tide'}, 'locked'], [{keeper: 'npc:2'}, npc, 'kept'], [{keeper: 'npc:1'}, npc, undefined],
  [{}, person, 'locked'], [{}, {...person, regard: 10}, undefined], [{keeper: 'npc:2'}, {...person, regard: 10}, undefined],
  [{parked: false, keeper: 'npc:2'}, {...person, regard: 99}, 'kept'], [{parked: false, keeper: 'npc:2'}, npc, 'kept'],
  [{parked: false, faction: ''}, person, undefined], [{parked: false, faction: ''}, {...npc, faction: 'tide'}, undefined],
  [{rider: 'npc:2'}, npc, 'taken'], [{health: 0}, npc, 'dead'], [{health: 0, keeper: 'npc:1'}, npc, 'dead']])
  assert.equal(refusal(steed, {...held, ...it}, asker), says, JSON.stringify([it, asker]))
assert.equal(refusal(engine, held, {...person, regard: 100}), 'locked', 'with no threshold, no player')

// ---- What one does with nobody up ----
const alone = {key: 'x', x: 0, z: 0, keeper: '', parked: false, spotX: 0, spotZ: 0}
const at = (key, x, foe = false) => ({key, x, z: 0, foe})
const runs = (it, near) => { const w = roam(steed, {...alone, ...it}, near, 0); return w?.run ? Math.sign(w.mx) : 0 }
assert.equal(runs({keeper: 'k'}, [at('a', 2)]), -1, 'a kept one keeps from anybody else')
assert.equal(runs({keeper: 'k'}, [at('a', 6)]), 0); assert.equal(runs({keeper: 'k'}, [at('k', 2)]), 0, 'waits for its rider')
assert.equal(runs({keeper: 'k'}, [at('k', 2), at('a', 1)]), 0); assert.equal(runs({keeper: 'k'}, [at('k', 2), at('a', 1, true)]), -1, 'but not among foes')
assert.equal(runs({}, [at('a', 1)]), 0, 'nobody\'s, it minds no neutral'); assert.equal(runs({}, [at('a', 5, true)]), -1)
assert.equal(runs({parked: true}, [at('a', 1, true)]), 0); assert.equal(roam(engine, alone, [at('a', 1, true)], 0), undefined, 'an artifact goes nowhere')
let strolls = 0
for (let s = 0; s < 6000; s += 6) { const w = roam(steed, alone, [], s); if (w) { strolls++; assert(!w.run && Math.abs(Math.hypot(w.mx, w.mz) - 1) < 1e-9) } }
assert(strolls > 300 && strolls < 500); for (let s = 0; s < 600; s += 6) { const w = roam(steed, {...alone, x: 20}, [], s); assert(!w || w.mx === -1, 'and not far') }

// ---- A room ----
const {api, client, timer, db} = require('./test-module.cjs')(out)
const {perform, characterOf, sceneOf} = api.inside
const user = name => ({name, isEqual(o) { return o === this }, toHexString() { return 'c0ffee' + name }})
const A = user('A'), B = user('B'), a = client(A), b = client(B)
let clock = 1_000_000n, ticks = 0
const now = () => { for (const c of [a, b]) c.timestamp.microsSinceUnixEpoch = clock }
now()
api.joinRoom(a, {roomId: 'alpha', intent: 'host'}); api.joinRoom(b, {roomId: 'alpha', intent: 'join'})
const tick = () => {
  clock += 50_000n; now()
  const camp = db.campClock.roomId.find('alpha'); if (camp && ++ticks % 2 === 0) api.campTurn(timer(clock), {clock: camp})
  const attack = db.attackClock.roomId.find('alpha'); if (attack) api.attackTurn(timer(clock), {clock: attack})
  const shots = db.shotClock.roomId.find('alpha'); if (shots) api.shotTurn(timer(clock), {clock: shots})
}
const run = seconds => { for (let i = 0; i < seconds * 20; i++) tick() }
const me = who => db.player.identity.find(who), body = who => db.motion.identity.find(who), key = who => 'player:' + who.toHexString()
const ridable = k => db.ridable.key.find('alpha/placed/' + k), ENGINE = 'alpha/placed/0', STEED = 'alpha/placed/1'
const act = (c, name, args = {}) => api[name](c, {sequence: me(c.sender).actionSeq + 1, ...args})
const step = (c, mx, mz, bits = 0) => api.stepIntent(c, {sequence: body(c.sender).sequence + 1, mx, mz, act: bits})
const put = (who, x, z) => { db.motion.identity.update({...body(who), x, z, y: 0, vy: 0}); db.explorer.identity.update({...db.explorer.identity.find(who), x: Math.round(x), z: Math.round(z)}); db.player.identity.update({...me(who), x: Math.round(x), z: Math.round(z)}) }
const vets = who => { db.player.identity.update({...me(who), health: 40}) }
const seat = who => db.riding.key.find(key(who))?.on
const sound = () => { for (const r of db.ridable.iter()) if (r.rider) assert.equal(db.riding.key.find(r.rider)?.on, r.key); for (const s of db.riding.iter()) assert.equal(db.ridable.key.find(s.on)?.rider, s.key) }
run(0.2)
assert.equal(ridable(0).kind, 'engine'); assert.equal(ridable(1).kind, 'steed'); assert(Math.hypot(ridable(0).x - 6, ridable(0).z) < 3)
assert.equal([...db.ridable.iter()].length, 2); run(1); assert.equal([...db.ridable.iter()].length, 2, 'once each')
const seen = c => new Map(api.ridablesInMyRoom(c).map(r => [r.key, r]))
assert.deepEqual([seen(a).get(ENGINE).refuses, seen(a).get(ENGINE).mine], ['', false])

// Too far, then on; nobody else fits, and what is kept stays theirs.
act(a, 'mountIntent', {ridable: ENGINE}); assert.equal(seat(A), undefined, 'out of reach')
act(a, 'mountIntent', {ridable: 'nothing'}); act(a, 'dismountIntent')
put(A, ridable(0).x - 1, ridable(0).z); put(B, ridable(0).x + 1.2, ridable(0).z)
const held0 = [...db.item.iter()].length
act(a, 'mountIntent', {ridable: ENGINE}); assert.equal(seat(A), ENGINE); sound()
assert.deepEqual([body(A).x, body(A).z], [ridable(0).x, ridable(0).z], 'in its seat')
act(b, 'mountIntent', {ridable: ENGINE}); assert.equal(seat(B), undefined, 'one seat'); assert.equal(seen(b).get(ENGINE).refuses, 'taken')
assert.equal(characterOf(a, key(A)).tall, engine.tall); assert.equal([...db.item.iter()].length, held0, 'and nobody\'s items change')

// It goes at its own pace, feet on the ground, whatever keys are held.
put(B, -20, -20); run(1)
let from = {...body(A)}
for (let i = 0; i < 20; i++) { tick(); step(a, -1000, 0, 1 | 8); }
let gone = from.x - body(A).x
assert(Math.abs(gone - 2) < 0.02, 'half of walking for a second: ' + gone); assert.equal(body(A).y, 0)
assert.equal(seen(b).size, 0 + [...seen(b).values()].length); assert(Math.abs(seen(a).get(ENGINE).x - body(A).x) < 1e-9, 'it is where its rider is')

// Its own attack: readied for all to see, then one stone up and over.
act(a, 'shootIntent', {ax: -700, ay: 700, az: 0})
const row = () => db.attack.key.find(key(A))
assert.deepEqual([row().side, row().phase, row().weapon, row().windup], ['shot', 'release', 'lobber', WINDUP]); assert.equal([...db.projectile.iter()].length, 0)
act(a, 'shootIntent', {ax: -700, ay: 700, az: 0}); run(0.8); assert.equal([...db.projectile.iter()].length, 0)
run(0.2); assert.equal([...db.projectile.iter()].length, 1, 'one'); assert.equal(row().phase, 'strike'); assert.equal([...db.projectile.iter()][0].kind, 'stone')
{ const p = [...db.projectile.iter()][0], up = p.y - api.inside.arrowWorld(a, body(A).roomId).feet(body(A)); assert(Math.abs(up - (1.5 * engine.tall / 1.8 + Math.SQRT1_2 * 0.35)) < 0.01, 'from where its rider looks: ' + up) }
act(a, 'shootIntent', {ax: -700, ay: 700, az: 0}); run(1); assert.equal([...db.projectile.iter()].filter(p => !p.stopped).length, 1, 'and it is loading')
run(3)
// Getting off drops one that is being readied.
act(a, 'shootIntent', {ax: -700, ay: 700, az: 0}); act(a, 'dismountIntent'); assert.equal(seat(A), undefined); sound()
assert.equal(row().phase, 'cancel'); assert.equal([...db.aiming.iter()].length, 0); const flown = [...db.projectile.iter()].length; run(1.5); assert.equal([...db.projectile.iter()].length <= flown, true)
assert(Math.hypot(body(A).x - ridable(0).x, body(A).z - ridable(0).z) >= 0.6, 'beside it, not in it')

// Kept while they live: another is refused, they get on again.
put(B, ridable(0).x + 1, ridable(0).z + 1); assert.equal(seen(b).get(ENGINE).refuses, 'kept'); assert.equal(seen(a).get(ENGINE).mine, true)
act(b, 'mountIntent', {ridable: ENGINE}); assert.equal(seat(B), undefined)
act(a, 'mountIntent', {ridable: ENGINE}); assert.equal(seat(A), ENGINE); act(a, 'dismountIntent')
// Taking another lets it go, for anybody.
run(0.2); put(A, ridable(1).x - 1, ridable(1).z); act(a, 'mountIntent', {ridable: STEED}); assert.equal(seat(A), STEED); assert.equal(ridable(0).keeper, '')
put(B, ridable(0).x + 1, ridable(0).z); act(b, 'mountIntent', {ridable: ENGINE}); assert.equal(seat(B), ENGINE, 'let go, it is B\'s'); act(b, 'dismountIntent'); sound()

// A steed is quicker than anybody on foot.
run(1); from = {...body(A)}
for (let i = 0; i < 20; i++) { tick(); step(a, 0, 1000) }
gone = body(A).z - from.z; assert(Math.abs(gone - 6) < 0.05, 'half as fast again: ' + gone)

// ---- Hits, with data for each kind ----
const g = {who: 'npc:nobody', impact: 0, cause: 'shot', weapon: 'arrow', from: {x: 0, z: 0}}
const hit = (k, damage, more = {}) => api.inside.hitCharacter(a, characterOf(a, k), damage, {walkable: () => true}, {...g, ...more})
const board = (c, id) => { const r = ridable(id); if (seat(c.sender)) act(c, 'dismountIntent'); db.ridable.key.update({...ridable(id), keeper: key(c.sender)}); put(c.sender, r.x - 1, r.z); run(0.1); put(c.sender, ridable(id).x - 1, ridable(id).z); act(c, 'mountIntent', {ridable: 'alpha/placed/' + id}); assert.equal(seat(c.sender), 'alpha/placed/' + id) }
act(a, 'dismountIntent')
for (const [id, kind, rider] of [[1, steed, 3], [0, engine, 0]]) {
  vets(A); board(a, id); db.ridable.key.update({...ridable(id), health: 40, owed: FIRST_OWED})
  hit(key(A), 4); assert.deepEqual([40 - me(A).health, 40 - ridable(id).health], [rider, 4 - rider], kind.pace + ': its shares of 4')
  for (let i = 0; i < 4; i++) hit(key(A), 4)
  const lost = 40 - me(A).health; assert.equal(lost + 40 - ridable(id).health, 20, 'nothing lost, nothing twice'); assert.equal(lost, 20 * kind.rider / 100)
  // Over the seat it is the rider's alone; at the legs it is shared.
  const [mine, its] = [me(A).health, ridable(id).health]
  hit(key(A), 2, {over: kind.seat + 0.2}); assert.deepEqual([me(A).health, ridable(id).health], [mine - 2, its])
  hit(key(A), 20, {over: 0.3}); assert.equal(me(A).health + ridable(id).health, mine + its - 22)
  act(a, 'dismountIntent'); assert.equal(seat(A), undefined)
  // With nobody up it takes all of it, and nobody on foot takes any.
  db.ridable.key.update({...ridable(id), health: 40})
  const [stood, bare] = [ridable(id).health, me(A).health]; hit('ridable:alpha/placed/' + id, 3); assert.deepEqual([ridable(id).health, me(A).health], [stood - 3, bare])
}

// ---- Twenty hits of 1 lose 20 between the two, each its share, however small ----
// Health is whole, so what a hit owes the rider carries over to the next one: 5%
// of 1 is not rounded away. Each is one reaction at most, and never the ridable's own.
for (const [id, rider, its] of [[1, 15, 5], [0, 1, 19]]) {
  vets(A); db.ridable.key.update({...ridable(id), health: 40, owed: FIRST_OWED}); board(a, id)
  const seq = () => [db.hitState.key.find(key(A))?.seq ?? 0, db.hitState.key.find('ridable:alpha/placed/' + id)?.seq ?? 0]
  const [felt, start] = [seq(), clock]; let reactions = 0
  for (let i = 0; i < 20; i++) {
    const [was, both] = [seq()[0], me(A).health + ridable(id).health]
    hit(key(A), 1); assert.equal(both - me(A).health - ridable(id).health, 1, 'one hit, one point')
    assert(seq()[0] - was <= 1, 'and one reaction at most'); reactions += seq()[0] - was
    if (seat(A) !== 'alpha/placed/' + id) assert.fail('light hits throw nobody')
  }
  assert.deepEqual([40 - me(A).health, 40 - ridable(id).health], [rider, its], 'twenty 1-point hits')
  assert.equal(seq()[1], felt[1], 'the ridable has no second reaction'); assert(reactions <= rider, 'and a hit it all took is not felt by the rider'); assert.equal(clock, start)
  // Off it or thrown from it, it stays theirs; only their death lets it go.
  api.inside.getOff ? api.inside.getOff(a, characterOf(a, key(A)), true) : act(a, 'dismountIntent')
  assert.equal(seat(A), undefined); assert.equal(ridable(id).keeper, key(A), 'thrown, it is still theirs'); run(0.2); assert.equal(ridable(id).keeper, key(A))
  put(B, ridable(id).x + 1, ridable(id).z); act(b, 'mountIntent', {ridable: 'alpha/placed/' + id}); assert.equal(seat(B), undefined, 'and nobody else\'s')
  put(B, ridable(0).x + 9, ridable(0).z)
}

// ---- Either may fall, and the other stays ----
vets(A); board(a, 1); db.ridable.key.update({...ridable(1), health: 1, owed: FIRST_OWED})
assert.equal(hit(key(A), 8), 'hit'); assert.equal(ridable(1).health, 0); assert.equal(seat(A), undefined); assert.equal(me(A).health, 34); sound()
assert.equal(characterOf(a, key(A)).tall, undefined); act(a, 'mountIntent', {ridable: STEED}); assert.equal(seat(A), undefined, 'not on a dead one')
run(25); assert.equal(ridable(1).health, 0, 'one that doesn\'t return stays gone'); assert(!seen(a).has(STEED))
board(a, 0); db.player.identity.update({...me(A), health: 1}); const its = ridable(0).health
assert.equal(hit(key(A), 3, {over: 2}), 'kill'); assert.equal(me(A).health, 0); assert.equal(seat(A), undefined); assert.equal(ridable(0).health, its); sound()
run(0.2); assert.equal(ridable(0).keeper, '', 'its rider dead, it is nobody\'s'); put(B, ridable(0).x + 1, ridable(0).z)
act(b, 'mountIntent', {ridable: ENGINE}); assert.equal(seat(B), ENGINE)
db.ridable.key.update({...ridable(0), health: 1}); vets(B); hit(key(B), 40); assert.equal(ridable(0).health, 0); assert.equal(seat(B), undefined)
run(15); assert.equal(ridable(0).health, 0); run(6); assert.equal(ridable(0).health, engine.health, 'and another stands there in its time'); assert(Math.hypot(ridable(0).x - 6, ridable(0).z) < 3)

// ---- An NPC, by the same intents ----
const n = {key: 'alpha/test:1', roomId: 'alpha', chunk: 'alpha:0:0', creature: 'ember-fighter', stance: 'neutral', x: 0, z: 0, health: 4, revision: 0}
const sample = [...db.npcBody.iter()][0], like = [...db.npc.iter()][0]
db.npc.insert({...like, ...n}); db.npcBody.insert({...sample, key: n.key, x: ridable(0).x + 1, z: ridable(0).z, y: 0, vy: 0, crouch: false, grip: 0, readyAt: 0n, downUntil: 0n, equipment: 'sword', side: ''})
db.npc.key.update({...db.npc.key.find(n.key), x: ridable(0).x + 1, z: ridable(0).z})
const it = () => characterOf(a, 'npc:' + n.key), does = intent => perform(a, it(), intent, sceneOf(a, 'alpha', true))
put(B, -20, -20); does({act: 'mount', ridable: ENGINE}); assert.equal(ridable(0).rider, 'npc:' + n.key); sound()
from = it().body.x; for (let i = 0; i < 20; i++) does({act: 'walk', mx: 1000, mz: 0}); assert(Math.abs(it().body.x - from - 2) < 0.02, 'at the same pace')
does({act: 'shoot', ax: 700, ay: 700, az: 0}); assert.equal(db.attack.key.find('npc:' + n.key).side, 'shot'); const before = new Set([...db.projectile.iter()].map(p => p.id))
run(1); assert.equal([...db.projectile.iter()].filter(p => !before.has(p.id) && p.kind === 'stone').length, 1, 'with the same attack')
hit('npc:' + n.key, 20); assert.equal(it().health, 3); assert.equal(ridable(0).health, engine.health - 19)
does({act: 'dismount'}); assert.equal(ridable(0).rider, ''); does({act: 'mount', ridable: ENGINE}); assert.equal(ridable(0).rider, 'npc:' + n.key)
api.inside.dropNpc(a, n.key); sound(); assert.equal(ridable(0).rider, '', 'gone, it leaves it behind'); run(0.2); assert.equal(ridable(0).keeper, '')

// ---- Leaving takes nobody's ridable along ----
put(B, ridable(0).x + 1, ridable(0).z); act(b, 'mountIntent', {ridable: ENGINE}); assert.equal(seat(B), ENGINE)
api.leave(b); sound(); assert.equal([...db.riding.iter()].length, 0); assert.equal(ridable(0).rider, '')
console.log('ok ridables')
