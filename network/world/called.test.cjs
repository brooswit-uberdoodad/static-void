// Somebody an item calls (called.ts): that a player and a town's own person call one by the same rules, one at a time, at
// no charge where there is no room for it; that it follows its caller, goes for their foes and for whoever comes to blows
// with either of them, and for nobody else; that what it does is its caller's doing; and that it is over with its time or
// its caller, with nothing left behind and nothing to be had for it, in a game that has lost its callings too.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/called.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const S = 1_000_000n
const quick = {kind: 'scroll', charges: 4, every: 60, cast: 0.2, recover: 0.2}, self = {kind: 'self'}
const spot = {kind: 'spot', who: 'friends', range: 14, radius: 1, delay: 0.2}, call = {do: 'call', kind: 'stone guard', seconds: 20}
const callings = [{kind: 'stone guard', creature: 'guard', equipment: 'sword', health: 12, rest: 0.4}, {kind: 'shade', creature: 'shade', equipment: 'bow', health: 4}, {kind: 'post', creature: 'post', equipment: 'bow', health: 1, rest: 3, stays: true}]
const list = [
  {id: 'guard', ...quick, form: self, does: [call]},
  {id: 'there', ...quick, form: spot, does: [call]},
  {id: 'archer', ...quick, form: self, ai: 'foe', does: [{...call, kind: 'shade', seconds: 10}]},
  {id: 'post', ...quick, motion: 'place', form: self, does: [{...call, kind: 'post', seconds: 17}]},
  {id: 'dart', ...quick, form: {kind: 'bolt', who: 'foes', speed: 20, range: 12}, does: [{do: 'harm', n: 3}]},
  {id: 'salve', ...quick, form: {kind: 'nova', who: 'friends', radius: 6}, does: [{do: 'mend', n: 2}]},
  {id: 'blast', ...quick, form: {kind: 'nova', who: 'foes', radius: 6}, does: [{do: 'harm', n: 3}]}]
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'called-'))
const edit = pack => {
  const t = pack.towns
  t.order = ['hall', 'farm', 'barracks', 'farm']; t.start = {gold: 3000, wood: 3000, built: 6, workers: 4}; t.workers = 4; t.raid = {size: 9, first: 36000, for: 400}
  for (const town of t.towns) town.units = town.units.slice(0, 2).map(u => ({...u, health: 20}))
  pack.structures.push({id: 10, name: 'rook-camp', root: true, radius: 2, landmark: {min: 16, max: 26}, flatten: true}, {id: 11, name: 'wren-camp', root: true, radius: 2, landmark: {min: 16, max: 26}, flatten: true})
  const wave = creature => [{creature, equipment: 'sword', gear: [{'kit0.mainHand': 'sword'}], count: 1, health: 20}]
  pack.camps = [{name: 'rook', structure: 'rook-camp', enemies: ['wren'], muster: [{x: 0, z: 0}], wave: wave('rook'), first: 1, every: 3600, cap: 1},
    {name: 'wren', structure: 'wren-camp', muster: [{x: 0, z: 0}], wave: wave('wren'), first: 1, every: 3600, cap: 1}]
  pack.usables = list; pack.callings = callings
}
require('./fixtures/towns.cjs')(out, edit)
const compile = out => ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns', 'usables', 'pack'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
compile(out)
const {api, client, timer, db, survey} = require('./test-module.cjs')(out), walk = require(out + '/check/walk.js'), {checkUsables} = require(out + '/check/usables.js'), {checkCallings} = require(out + '/check/camps.js')
const {cellOf} = walk, far = (p, q) => Math.hypot(p.x - q.x, p.z - q.z)

// ---- What the data may say ----
{
  const names = callings.map(c => c.kind), item = (does, more = {}) => ({id: 'a', ...quick, form: self, does, ...more})
  const no = (e, why) => assert.throws(() => checkUsables([e], [], false, names), why)
  checkUsables([item([call])], [], false, names); checkUsables([item([call, {do: 'mend', n: 1}], {form: spot})], [], false, names)
  no(item([{...call, kind: 'dragon'}]), /callings/); no(item([{do: 'call', seconds: 5}]), /kind/); no(item([{...call, seconds: 61}]), /seconds/); no(item([call, call]), /one call/)
  no(item([{do: 'burst', radius: 2, then: [call]}]), /call/); no(item([call], {form: {kind: 'bolt', who: 'foes', speed: 10, range: 10}}), /one call/); no(item([{do: 'mend', n: 1, kind: 'shade'}]), /kind/)
  const bad = (c, why) => assert.throws(() => checkCallings([c]), why), one = callings[0]
  checkCallings(callings); bad({...one, kind: ''}, /kind/); bad({...one, creature: 'A B'}, /creature/); bad({...one, equipment: ''}, /equipment/); bad({...one, health: 0}, /health/); bad({...one, gear: []}, /gear/); bad({...one, stays: 1}, /stays/); assert.throws(() => checkCallings([one, one]), /kind of their own/)
}

// ---- In a room ----
const id = name => ({name, isEqual(o) { return o === this }, toHexString() { return 'c0ffee' + name }}), a = client(id('A')), b = client(id('B')), hex = p => p.sender.toHexString()
let clock = S, ticks = 0
const stamp = () => { for (const p of [a, b]) p.timestamp.microsSinceUnixEpoch = clock }; stamp()
api.joinRoom(a, {roomId: 'alpha', intent: 'host'}); api.joinRoom(b, {roomId: 'alpha', intent: 'join'})
const run = (seconds, minds = false, each) => {
  for (let i = 0; i < seconds * 20; i++) {
    clock += 50_000n; stamp(); ticks++
    const go = (name, reducer) => { const row = db[name].roomId.find('alpha'); if (row) reducer(timer(clock), {clock: row}) }
    if (minds && ticks % 2 === 0) go('campClock', api.campTurn)
    go('attackClock', api.attackTurn); go('shotClock', api.shotTurn)
    if (ticks % 2 === 0) for (const c of [...db.effectClock.iter()]) api.effectTurn(timer(clock), {clock: c})
    each?.()
  }
}
const folkOf = (town, kind) => [...db.folk.iter()].filter(f => f.town === 'alpha/' + town && f.unit === town + '-' + kind && db.npc.key.find(f.key)?.health)
let s = 0; for (; s < 60 && !(folkOf('ember', 'fighter').length && folkOf('tide', 'fighter').length && Number(db.campUnit.count()) === 2); s++) run(1, true)
const scene = () => api.inside.sceneOf(timer(clock), 'alpha', true), actor = key => api.inside.characterOf(timer(clock), key)
const loadLand = who => { const seed = survey.seedFor('alpha', 0)
  for (const c of survey.windowFor(db.explorer.identity.find(who))) if (!db.chunk.key.find(c.key)) db.chunk.insert({key: c.key, roomId: 'alpha', payload: JSON.stringify(survey.materialize('alpha', seed, c.cx, c.cz))}) }
const rest = key => { for (const t of ['attack', 'hitState', 'hitForce', 'sprint', 'casting', 'used', 'veil']) (db[t].key ?? db[t].id).delete(key) }
const player = p => { const who = p.sender, key = 'player:' + hex(p); return {key, owner: hex(p), body: () => db.motion.identity.find(who), health: () => db.player.identity.find(who).health,
  use(slot, aim) { api.useIntent(p, {sequence: db.player.identity.find(who).actionSeq + 1, slot, item: [...db.item.iter()].find(i => i.owner === hex(p) && i.slot === 'quick:' + slot).id, ...aim}); return api.myUse(p)[0].answer },
  set(to, health = 20) { const cell = {x: cellOf(to.x), z: cellOf(to.z)}
    db.player.identity.update({...db.player.identity.find(who), ...cell, health}); db.explorer.identity.update({...db.explorer.identity.find(who), ...cell, readyAt: 0n, downUntil: 0n})
    db.motion.identity.update({...db.motion.identity.find(who), y: 0, vy: 0, crouch: false, grip: 0, ...to}); rest(key); loadLand(who) }} }
const npc = row => { const key = 'npc:' + row; return {key, row, owner: key, body: () => db.npcBody.key.find(row), health: () => db.npc.key.find(row).health, foe: () => (db.campUnit.key.find(row) ?? db.folk.key.find(row)).foe,
  use: (slot, aim) => api.inside.perform(timer(clock), actor(key), {act: 'use', slot, ...aim}) || '',
  set(to, health = 20) { db.npc.key.update({...db.npc.key.find(row), x: cellOf(to.x), z: cellOf(to.z), health}); db.npcBody.key.update({...db.npcBody.key.find(row), y: 0, vy: 0, crouch: false, grip: 0, readyAt: 0n, downUntil: 0n, ...to}); rest(key)
    const f = db.folk.key.find(row), u = db.campUnit.key.find(row); db.route.key.delete(row)
    if (f) db.folk.key.update({...f, foe: '', shun: '', job: '', at: '', nextAt: 0n}); if (u) db.campUnit.key.update({...u, foe: '', wx: cellOf(to.x), wz: cellOf(to.z), thinkAt: 0n}) }} }
let F = npc(folkOf('ember', 'fighter')[0].key)
const camper = name => npc([...db.campUnit.iter()].find(u => u.camp === name).key)
let R = camper('rook')
const A = player(a), B = player(b), N = npc(folkOf('tide', 'worker')[0].key), G = npc(folkOf('tide', 'fighter')[0].key), W = camper('wren')
const side = (c, faction) => { db.allegiance.key.delete(c.key); if (faction) db.allegiance.insert({key: c.key, roomId: 'alpha', faction}) }
const give = (c, def) => { for (const i of [...db.item.iter()]) if (i.owner === c.owner && i.slot === 'quick:0') db.item.id.delete(i.id)
  for (const r of [...db.usableCharge.iter()]) if (r.owner === c.key || r.owner === c.owner) db.usableCharge.id.delete(r.id)
  return db.item.insert({id: 0n, roomId: 'alpha', def, owner: c.owner, slot: 'quick:0', scope: 'alpha', x: 0, z: 0}).id }
const spentOf = item => !!db.usableCharge.id.find('item:' + item)
const EAST = {ax: 1000, ay: 0, az: 0}, DOWN = {ax: 960, ay: -140, az: 0}
const feet = b => scene().world.feet(b), toward = (from, to) => { const d = [to.x - from.x, feet(to) - feet(from), to.z - from.z], l = Math.hypot(...d); return {ax: Math.round(1000 * d[0] / l), ay: Math.round(1000 * d[1] / l), az: Math.round(1000 * d[2] / l)} }
const {columns, solid} = scene(), open = (x, z, r = 12) => { for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) if (solid(x + i, z + j) || columns(x + i, z + j)) return false; return true }
let HERE; for (let x = 16; x < 90 && !HERE; x++) for (let z = -60; z < 60 && !HERE; z++) if (open(x, z)) HERE = {x, z}
assert.ok(HERE, 'open land'); const by = (dx, dz = 0) => ({x: HERE.x + dx, z: HERE.z + dz})
const others = [...db.npc.iter()].filter(n => ![N, F, G, R, W].some(c => c.row === n.key)).map(n => npc(n.key))
const away = () => { if (!db.npc.key.find(F.row)?.health) F = npc(folkOf('ember', 'fighter')[0].key)
  for (const [n, c] of Object.entries({N, F, G, R, W})) assert.ok(db.npc.key.find(c.row), n + ' is gone'); [A, B, N, F, G, R, W].forEach((c, i) => c.set(by(-34 - 2 * i, c === N || c === G ? 34 : -34))); others.filter(c => db.npc.key.find(c.row)).forEach((c, i) => c.set(by(-34 - 2 * i, -40))) }
const rows = () => [...db.called.iter()], of = c => rows().find(r => r.of === c.key), it = c => npc(of(c).key)
/** Whoever has one uses it, and theirs is there. */
const calls = (c, def = 'guard', aim = EAST) => { give(c, def); assert.equal(c.use(0, aim) || '', '', def); run(0.5); assert.ok(of(c), def + ' of ' + c.key); return it(c) }
/** All that one of them could have cost, earned or left behind. */
const count = () => JSON.stringify(Object.fromEntries(Object.entries(db).filter(([k, t]) => t?.count && !/clock|crescent|used|casting|charge|projectile|flight|spark|chunk|lured|route|swing|blow|hitState|hitForce|attack|thrown|condition|trail|veil|shotBy|calledPast|calledShot|waiting|ways/i.test(k)).map(([k, t]) => [k, k === 'item' ? [...t.iter()].filter(i => !i.slot).length : Number(t.count())])))
const none = was => { assert.equal(rows().length, 0); for (const [k, t] of Object.entries(db)) if (t?.iter && !/crescent|projectile|flight|shotBy|calledPast|spark|strike/i.test(k)) for (const r of t.iter()) assert.ok(!Object.values(r).some(v => typeof v === 'string' && v.includes('/called:') && k !== 'hitState' && k !== 'hitForce'), 'no trace of one in ' + k); if (was) assert.equal(count(), was) }
away(); side(A, 'wren'); side(B, 'rook'); none()

for (const c of [A, N]) {
  const foe = c === A ? R : F
  // One that stays shoots from where it was put, goes nowhere, and one hit is enough for it.
  { away(); c.set(by(0)); const post = calls(c, 'post'), was = post.body(), at = {x: was.x, z: was.z}, place = () => { const b = post.body(); return {x: b.x, z: b.z} }
    run(3, true, () => c.set(by(0, 8))); assert.deepEqual(place(), at, 'it goes after nobody it is with'); let low = 20, hurt = 0; const stand = by(8)
    foe.set(stand, 20); run(8, true, () => { const h = foe.health(); if (h < low) { hurt++; low = h } foe.set(stand, h); c.set(by(0, 8)) }); assert.ok(hurt >= 2 && hurt <= 4, 'an arrow every few seconds: ' + hurt); assert.deepEqual(place(), at, 'nor after a foe')
    api.inside.hitCharacter(timer(clock), actor(post.key), 1, scene().land, {who: foe.key, impact: 0, cause: 'swing', weapon: 'sword', from: stand}); run(0.3); assert.ok(!db.npc.key.find(post.row)?.health); away(); run(18); none() }
  // Beside its user, theirs and their side's, for its time.
  { away(); c.set(HERE); const was = count(), item = give(c, 'guard'); assert.equal(c.use(0, EAST) || '', ''); run(0.5); const g = it(c); assert.ok(spentOf(item)); assert.ok(far(g.body(), HERE) >= 0.6 && far(g.body(), HERE) <= 3, 'beside')
    const n = actor(g.key); assert.equal(n.name, 'guard'); assert.equal(g.health(), 12); assert.equal(n.as, c.key); assert.equal(n.faction, actor(c.key).faction); assert.ok(api.npcsInMyRoom(b).some(m => m.key === g.row))
    run(19); assert.equal(rows().length, 1); run(1.2); none(was); assert.equal(c.health(), 20) }
  // Where its user points. Another takes the place of the first.
  { away(); c.set(HERE); const first = calls(c), second = calls(c, 'there', DOWN); assert.equal(rows().length, 1); assert.notEqual(first.key, second.key); assert.ok(!db.npc.key.find(first.row)); assert.ok(second.body().x - HERE.x > 3); run(21); none() }
  // No room at all: refused, and nothing spent.
  { away(); c.set(HERE); const crowd = []; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (i || j) { const key = 'alpha/x' + i + ',' + j, n = db.npc.key.find(F.row), m = F.body(); db.npc.insert({...n, key, spawn: 'x', x: HERE.x + i, z: HERE.z + j}); db.npcBody.insert({...m, key, ...by(i, j), y: 0}); crowd.push(key) }
    const item = give(c, 'guard'); assert.equal(c.use(0, EAST), 'place'); run(0.5); none(); assert.ok(!spentOf(item)); for (const key of crowd) api.inside.dropNpc(timer(clock), key) }
  // It goes with its user.
  { away(); c.set(HERE); calls(c); c.set(HERE, 0); run(0.3); none(); c.set(HERE) }
  // Its side's help reaches it, and a foe fells it for nothing: no loot, no score, nobody angry.
  { away(); c.set(HERE); const g = calls(c, 'there', DOWN), friend = c === A ? W : G; db.npc.key.update({...db.npc.key.find(g.row), health: 5}); friend.set({x: g.body().x, z: HERE.z + 2}); give(friend, 'salve'); assert.equal(friend.use(0, EAST), ''); run(1); assert.equal(g.health(), 7)
    const had = () => [[...db.item.iter()].filter(i => !i.slot).length, ...[db.grudge, db.anger, db.reputation].map(t => Number(t.count()))].join(), was = had(); for (let i = 0; i < 3 && db.npc.key.find(g.row)?.health; i++) { friend.set(by(-30)); foe.set({x: g.body().x, z: HERE.z + 3}); give(foe, 'blast'); assert.equal(foe.use(0, EAST), ''); run(0.6) }
    assert.ok(!db.npc.key.find(g.row)?.health, 'felled'); run(0.3, true); none(); assert.equal(had(), was) }
}

// ---- What it does of its own ----
{
  // It stays by its caller, and leaves alone whoever leaves them alone: a neutral, a friend and another's.
  away(); A.set(HERE); side(B, ''); B.set(by(5)); W.set(by(0, 5)); const g = calls(A); run(3, true); assert.equal(B.health() + W.health() + A.health(), 60); assert.ok(far(g.body(), HERE) <= 4); assert.equal(g.foe(), '')
  B.set(by(-34)); W.set(by(-38, 0)); A.set(by(9)); let near = 99; run(6, true, () => { near = Math.min(near, far(g.body(), A.body())) }); assert.ok(near <= 4, 'follows, ' + near); run(14); none(); side(B, 'rook')
}
{
  // Its caller's foe: it goes there and strikes, they strike it, and its caller has done nothing.
  away(); A.set(HERE); R.set(by(8)); const g = calls(A); run(0.3, true); assert.equal(g.foe(), R.key); run(8, true); assert.ok(!db.npc.key.find(R.row)?.health || R.health() < 20, 'strikes'); assert.ok(!db.npc.key.find(g.row) || g.health() < 12, 'and is struck')
  assert.equal(A.health(), 20); R.set(by(-34)); run(20); none()
}
{
  // The other side of it: a camp's fighter goes for it as for its caller.
  away(); A.set(by(12)); const g = calls(A, 'there', {ax: -960, ay: -140, az: 0}); R.set({x: g.body().x - 2, z: HERE.z}); run(0.3, true); assert.equal(R.foe(), g.key); R.set(by(-34)); run(21); none()
}
{
  // Another player who is nobody's foe: only once they come to blows, and for a while. Then what it does to them is its caller's doing.
  away(); side(A, ''); side(B, ''); A.set(HERE); B.set(by(5)); const g = calls(A); run(1, true); assert.equal(g.foe(), ''); assert.equal(B.health(), 20)
  B.set(by(5));
  db.item.insert({id: 0n, roomId: 'alpha', def: 'sword', owner: B.owner, slot: 'kit0.mainHand', scope: 'alpha', x: 0, z: 0}); api.setDrawn(b, {drawn: true}); run(1)
  const blow = () => { const h = A.health(); B.set({x: A.body().x + 1, z: A.body().z}); api.swingIntent(b, {sequence: db.player.identity.find(b.sender).actionSeq + 1, ax: -1000, az: 0, strafe: 0}); for (let i = 0; i < 20 && A.health() === h; i++) run(0.05); return h - A.health() }
  assert.ok(blow() > 0, 'B hits A'); B.set(by(4)); run(0.3, true); assert.equal(g.foe(), B.key); const by1 = clock; run(5, true); assert.ok(B.health() < 20, 'it hits back')
  B.set(by(-34), 20); g.set(HERE); clock = by1 + 40n * S; stamp(); run(0.3); none(); side(A, 'wren'); side(B, 'rook')
}
{
  // What it kills, its caller has killed: a town holds it against them.
  away(); side(A, ''); A.set(HERE); const g = calls(A); db.item.insert({id: 0n, roomId: 'alpha', def: 'sword', owner: A.owner, slot: 'kit0.mainHand', scope: 'alpha', x: 0, z: 0}); api.setDrawn(a, {drawn: true}); run(1)
  F.set(by(1)); A.set(HERE); api.swingIntent(a, {sequence: db.player.identity.find(a.sender).actionSeq + 1, ax: 1000, az: 0, strafe: 0}); for (let i = 0; i < 20 && F.health() === 20; i++) run(0.05); assert.ok(F.health() < 20, 'A hits F')
  F.set(by(3), 1); assert.equal(Number(db.grudge.count()), 0); for (let i = 0; i < 50 && db.npc.key.find(F.row)?.health; i++) run(0.1, true); assert.ok(!db.npc.key.find(F.row)?.health, 'felled')
  assert.deepEqual([...db.grudge.iter()].map(r => [r.faction, r.who]), [['ember', A.key]]); assert.ok(g); run(21); none(); side(A, 'wren')
}
{
  // One that shoots.
  away(); A.set(HERE); R.set(by(9)); const g = calls(A, 'archer'); for (let i = 0; i < 40 && R.health() === 20; i++) run(0.1, true); assert.ok(R.health() < 20, 'shoots'); assert.equal(A.health(), 20); R.set(by(-34)); run(10); none(); assert.ok(g)
}

// Its shot is still in the air as it goes, whichever way: it lands on the side it left on, and what it does is its caller's doing.
for (const faction of ['wren', '']) for (const [n, goes] of [g => db.called.key.update({...db.called.key.find(g.row), until: clock}), () => calls(A), () => A.set(HERE, 0), g => db.npc.key.update({...db.npc.key.find(g.row), health: 0})].entries()) {
  const why = [faction, n].join(' '), angry = () => [...db.grudge.iter()].filter(r => r.faction === 'rook').map(r => r.who); for (const r of [...db.grudge.iter()]) db.grudge.key.delete(r.key)
  if (!db.npc.key.find(R.row)?.health) { for (let i = 0; i < 40 && !db.campUnit.key.find(R.row); i++) run(0.5, true); R = camper('rook') }
  away(); side(A, faction); A.set(HERE); R.set(by(14), 1); const g = calls(A, 'archer'), shot = () => [...db.projectile.iter()].find(p => db.shotBy.id.find(p.id)?.who === g.key)
  if (!faction) db.called.key.update({...db.called.key.find(g.row), foe: R.key, foeTill: clock + 60n * S})
  for (let i = 0; i < 80 && !shot(); i++) run(0.05, true); assert.ok(shot(), 'shoots, ' + why); assert.ok(R.health(), why); assert.deepEqual(angry(), [], why); goes(g); run(0.1); if (n < 3) assert.ok(!db.npc.key.find(g.row), 'gone, ' + why); assert.ok(shot(), 'in the air, ' + why)
  for (let i = 0; i < 40 && db.npc.key.find(R.row)?.health; i++) run(0.05); assert.ok(!db.npc.key.find(R.row)?.health, 'lands, ' + why); assert.deepEqual(angry(), [A.key], why)
  A.set(HERE); run(32); none(); assert.equal(Number(db.calledPast.count()) + Number(db.calledShot.count()), 0, 'nothing is kept of it, ' + why)
}
side(A, 'wren'); for (const r of [...db.grudge.iter()]) db.grudge.key.delete(r.key)

// A saved room in a game that has nobody to call any more: it goes at once, with nothing left.
{ const copy = v => typeof v === 'object' && v !== null && !v.isEqual && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)])) : v
  away(); A.set(HERE); const g = calls(A)
  for (const camps of [true, false]) {
    const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'called-'))
    require('./fixtures/towns.cjs')(plain, pack => { edit(pack); delete pack.usables; delete pack.callings; if (!camps) { delete pack.camps; delete pack.towns } }); compile(plain); const m = require('./test-module.cjs')(plain); assert.ok(!m.survey.callings.length)
    for (const [name, table] of Object.entries(db)) for (const row of table.iter()) m.db[name].insert(copy(row))
    assert.ok(m.db.npc.key.find(g.row)); for (const c of [...m.db.effectClock.iter()]) m.api.effectTurn(m.timer(clock), {clock: c})
    assert.ok(!m.db.npc.key.find(g.row) && !m.db.npcBody.key.find(g.row) && !m.db.campUnit.key.find(g.row)); assert.equal(Number(m.db.called.count()), 0)
  }
  run(21); none() }
// Another world, or none: nothing is left.
{ away(); A.set(HERE); N.set(by(8)); calls(A); calls(N); assert.equal(rows().length, 2); api.leave(a); assert.ok(!of(A)) }
console.log('PASS')
