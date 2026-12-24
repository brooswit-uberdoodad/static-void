// Likenesses and noises (likeness.ts): that a player and a town's own person leave one by the same rules, one at a
// time, at no charge where there is no room for it; that it stands, runs or fights, takes nothing and harms nobody, is
// over at any hit with nobody the worse or the wiser for it, and leaves nothing behind; that a camp's, a town's and the
// room's creature take it for whom it is of, unless they are right there; and that a noise has foes go and look once they
// have nobody to fight, a town's no further than what they hold.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/likeness.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const S = 1_000_000n
const quick = {kind: 'scroll', charges: 4, every: 60, cast: 0.2, recover: 0.2}, self = {kind: 'self'}
const spot = {kind: 'spot', who: 'friends', range: 14, radius: 1, delay: 0.2}, lob = {kind: 'lob', who: 'foes', speed: 12, range: 14, gravity: 14}
const list = [
  {id: 'stands', ...quick, form: self, does: [{do: 'decoy', act: 'stand', seconds: 10}]},
  {id: 'runs', ...quick, form: self, does: [{do: 'decoy', act: 'run', seconds: 5}]},
  {id: 'fights', ...quick, form: self, does: [{do: 'decoy', act: 'fight', seconds: 6}, {do: 'veil', seconds: 4}]},
  {id: 'there', ...quick, form: spot, does: [{do: 'decoy', act: 'stand', seconds: 10}]},
  {id: 'thrown', ...quick, kind: 'device', form: lob, does: [{do: 'decoy', act: 'stand', seconds: 10}]},
  {id: 'wall', ...quick, form: {...spot, who: 'foes'}, does: [{do: 'raise', shape: 'wall', seconds: 5}]},
  {id: 'cry', ...quick, form: self, does: [{do: 'noise', radius: 20}]},
  {id: 'rattle', ...quick, kind: 'device', form: lob, does: [{do: 'noise', radius: 20}]},
  {id: 'dart', ...quick, form: {kind: 'bolt', who: 'foes', speed: 20, range: 12}, does: [{do: 'harm', n: 3}, {do: 'push', n: 3}, {do: 'has', is: 'rooted', seconds: 3}]},
  {id: 'salve', ...quick, form: {kind: 'nova', who: 'friends', radius: 6}, does: [{do: 'mend', n: 2}, {do: 'has', is: 'quick', seconds: 5}]},
  {id: 'blast', ...quick, form: {kind: 'nova', who: 'foes', radius: 6}, does: [{do: 'harm', n: 1}]}]
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'likeness-'))
const edit = pack => {
  const t = pack.towns
  t.order = ['hall', 'farm', 'barracks', 'farm']; t.start = {gold: 3000, wood: 3000, built: 6, workers: 4}; t.workers = 4; t.raid = {size: 9, first: 36000, for: 400}
  for (const town of t.towns) town.units = town.units.slice(0, 2).map(u => ({...u, health: 20}))
  pack.structures.push({id: 10, name: 'rook-camp', root: true, radius: 2, landmark: {min: 16, max: 26}, flatten: true}, {id: 11, name: 'wren-camp', root: true, radius: 2, landmark: {min: 16, max: 26}, flatten: true})
  const wave = creature => [{creature, equipment: 'sword', gear: [{'kit0.mainHand': 'sword'}], count: 1, health: 20}]
  pack.camps = [{name: 'rook', structure: 'rook-camp', enemies: ['wren'], muster: [{x: 0, z: 0}], wave: wave('rook'), first: 1, every: 3600, cap: 1},
    {name: 'wren', structure: 'wren-camp', muster: [{x: 0, z: 0}], wave: wave('wren'), first: 1, every: 3600, cap: 1}]
  pack.usables = list; pack.conjured = {block: 700, ramp: 703}
}
require('./fixtures/towns.cjs')(out, edit)
const compile = out => ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns', 'usables', 'pack'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
compile(out)
const {api, client, timer, db, survey} = require('./test-module.cjs')(out), walk = require(out + '/check/walk.js'), {checkUsables} = require(out + '/check/usables.js')
const {cellOf} = walk, far = (p, q) => Math.hypot(p.x - q.x, p.z - q.z)

// ---- What the data may say ----
{
  const item = (does, more = {}) => ({id: 'a', ...quick, form: self, does, ...more}), one = {do: 'decoy', act: 'stand', seconds: 5}, noise = {do: 'noise', radius: 8}
  const no = (e, why) => assert.throws(() => checkUsables([e]), why)
  checkUsables([item([one, noise])]); checkUsables([item([one], {form: spot}), {...item([one], {form: lob}), id: 'b'}])
  no(item([{...one, act: 'dance'}]), /act/); no(item([{...one, seconds: 0}]), /seconds/); no(item([{do: 'veil', seconds: 3, act: 'run'}]), /act/); no(item([one, one]), /one decoy/)
  no(item([{do: 'burst', radius: 2, then: [one]}]), /decoy/); no(item([one], {form: {kind: 'bolt', who: 'foes', speed: 10, range: 10}}), /one decoy/); no(item([one], {form: {...lob, bounces: 2}}), /one decoy/)
  no(item([{do: 'noise', radius: 40}]), /radius/); no(item([{do: 'burst', radius: 2, then: [noise]}]), /noise/)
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
const camper = name => npc([...db.campUnit.iter()].find(u => u.camp === name).key)
const A = player(a), B = player(b), N = npc(folkOf('tide', 'worker')[0].key), F = npc(folkOf('ember', 'fighter')[0].key), G = npc(folkOf('tide', 'fighter')[0].key), R = camper('rook'), W = camper('wren')
const side = (c, faction) => { db.allegiance.key.delete(c.key); if (faction) db.allegiance.insert({key: c.key, roomId: 'alpha', faction}) }
const give = (c, def) => { for (const i of [...db.item.iter()]) if (i.owner === c.owner && i.slot === 'quick:0') db.item.id.delete(i.id)
  for (const r of [...db.usableCharge.iter()]) if (r.owner === c.key || r.owner === c.owner) db.usableCharge.id.delete(r.id)
  return db.item.insert({id: 0n, roomId: 'alpha', def, owner: c.owner, slot: 'quick:0', scope: 'alpha', x: 0, z: 0}).id }
const spentOf = item => !!db.usableCharge.id.find('item:' + item)
const EAST = {ax: 1000, ay: 0, az: 0}, DOWN = {ax: 960, ay: -140, az: 0}
const feet = b => scene().world.feet(b), toward = (from, to) => { const d = [to.x - from.x, feet(to) - feet(from), to.z - from.z], l = Math.hypot(...d); return {ax: Math.round(1000 * d[0] / l), ay: Math.round(1000 * d[1] / l), az: Math.round(1000 * d[2] / l)} }
const rows = () => [...db.likeness.iter()], bodyOf = r => db.npcBody.key.find(r.key)
/** Whoever has one uses it, and theirs is there. */
const makes = (c, def, aim = EAST) => { give(c, def); assert.equal(c.use(0, aim) || '', '', def); run(def === 'thrown' ? 2 : 0.5); const r = rows().find(r => r.of === c.key); assert.ok(r, def + ' of ' + c.key); return r }
const {columns, solid} = scene(), open = (x, z, r = 12) => { for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) if (solid(x + i, z + j) || columns(x + i, z + j)) return false; return true }
let HERE; for (let x = 16; x < 90 && !HERE; x++) for (let z = -60; z < 60 && !HERE; z++) if (open(x, z)) HERE = {x, z}
assert.ok(HERE, 'open land'); const by = (dx, dz = 0) => ({x: HERE.x + dx, z: HERE.z + dz})
const others = [...db.npc.iter()].filter(n => ![N, F, G, R, W].some(c => c.row === n.key)).map(n => npc(n.key))
const away = () => { for (const [n, c] of Object.entries({N, F, G, R, W})) assert.ok(db.npc.key.find(c.row), n + ' is gone'); [A, B, N, F, G, R, W].forEach((c, i) => c.set(by(-34 - 2 * i, c === N || c === G ? 34 : -34))); others.filter(c => db.npc.key.find(c.row)).forEach((c, i) => c.set(by(-34 - 2 * i, -40))) }
/** All that one of them could have cost, earned or left behind. */
const count = () => JSON.stringify(Object.fromEntries(Object.entries(db).filter(([k, t]) => t?.count && !/clock|crescent|used|casting|charge|projectile|flight|spark|chunk|lured|route|swing|blow|hitState|hitForce|attack|thrown|condition|trail|veil|shotBy|waiting|ways/i.test(k)).map(([k, t]) => [k, k === 'item' ? [...t.iter()].filter(i => !i.slot).length : Number(t.count())])))
const none = was => { assert.equal(rows().length, 0); assert.ok(![...db.npc.iter()].some(n => n.key.includes('/likeness:')) && ![...db.npcBody.iter()].some(n => n.key.includes('/likeness:')) && ![...db.allegiance.iter(), ...db.condition.iter(), ...db.hitState.iter()].some(r => (r.key ?? r.who).includes('/likeness:')), 'no trace of one'); if (was) assert.equal(count(), was) }
away(); side(A, 'wren'); side(B, 'rook'); none()

for (const c of [A, N]) {
  const foe = c === A ? R : F
  // It stands beside its user, on nobody, for its time; and is known to clients for theirs.
  { away(); c.set(HERE); const was = count(), item = give(c, 'stands'); B.set(by(4, 4)); assert.equal(c.use(0, EAST) || '', ''); run(0.5); const [r] = rows(); assert.ok(r && spentOf(item)); const at = {...bodyOf(r)}
    assert.ok(far(at, HERE) >= 0.6 && far(at, HERE) <= 3, 'beside'); const n = db.npc.key.find(r.key); assert.equal(n.creature, c === A ? 'player' : db.npc.key.find(c.row).creature)
    assert.deepEqual(api.likenessesInMyRoom(b), [{key: r.key, of: c.key}]); assert.ok(api.npcsInMyRoom(b).some(m => m.key === r.key)); assert.equal(actor('npc:' + r.key).as, c.key)
    run(9); assert.equal(rows().length, 1); assert.ok(far(bodyOf(r), at) < 1e-9, 'stays'); run(1.2); none(was); assert.equal(c.health(), 20); assert.deepEqual(api.likenessesInMyRoom(b), []) }
  // It runs the way its user aims, and round what is in its way.
  { away(); c.set(HERE); const r = makes(c, 'runs', {ax: 0, ay: 0, az: 1000}); run(4); const at = bodyOf(r); assert.ok(at.z - HERE.z > 10 && Math.abs(at.x - HERE.x) < 6, 'ran ' + JSON.stringify([at.x - HERE.x, at.z - HERE.z])); run(1); none() }
  // It goes for a foe and hurts nobody, and its user is out of sight meanwhile.
  { away(); c.set(HERE); foe.set(by(6)); const r = makes(c, 'fights'); assert.ok(db.veil.key.find(c.key)); let swings = 0; run(5, false, () => { swings = Math.max(swings, db.attack.key.find('npc:' + r.key)?.seq ?? 0) })
    assert.ok(far(bodyOf(r), foe.body()) < 2, 'gets there'); assert.ok(swings, 'swings'); assert.equal(foe.health(), 20); run(1); none() }
  // Where its user points, and where it is thrown.
  for (const def of ['there', 'thrown']) { away(); c.set(HERE); const at = {...bodyOf(makes(c, def, DOWN))}; assert.ok(at.x - HERE.x > 3, def + ' ' + (at.x - HERE.x)); run(11); none() }
  // Another takes the place of the first.
  { away(); c.set(HERE); const first = makes(c, 'stands'), second = makes(c, 'there', DOWN); assert.equal(rows().length, 1); assert.notEqual(first.key, second.key); assert.ok(!db.npc.key.find(first.key)); run(11); none() }
  // No room at all: refused, and nothing spent.
  { away(); c.set(HERE); const crowd = []; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (i || j) { const key = 'alpha/x' + i + ',' + j, n = db.npc.key.find(F.row), m = F.body(); db.npc.insert({...n, key, spawn: 'x', x: HERE.x + i, z: HERE.z + j}); db.npcBody.insert({...m, key, ...by(i, j), y: 0}); crowd.push(key) }
    const item = give(c, 'stands'); assert.equal(c.use(0, EAST), 'place'); run(0.5); none(); assert.ok(!spentOf(item)); for (const key of crowd) api.inside.dropNpc(timer(clock), key) }
  // Any hit, of a shot or all round, is the end of it: nobody has killed or wronged anyone, and it leaves nothing. Its user is none the worse.
  for (const def of ['dart', 'blast']) { away(); c.set(HERE); const was = count(), r = makes(c, 'there', DOWN), at = bodyOf(r); foe.set({x: at.x, z: at.z + 4}); give(foe, def); assert.equal(foe.use(0, toward(foe.body(), at)), ''); run(1); assert.equal(rows().length, 0, def); run(12); none(was); assert.equal(c.health(), 20) }
  // Nor does its own side's help do anything for it, or their blows meet it.
  { away(); c.set(HERE); makes(c, 'there', DOWN); const friend = c === A ? W : G; friend.set(by(3)); give(friend, 'salve'); assert.equal(friend.use(0, EAST), ''); run(1); assert.equal(rows().length, 1); assert.ok(![...db.condition.iter()].some(r => JSON.stringify(r, (k, v) => typeof v === 'bigint' ? 0 : v).includes('likeness')))
    give(friend, 'blast'); friend.use(0, EAST); run(1); assert.equal(rows().length, 1); run(11); none() }
  // It goes with its user.
  { away(); c.set(HERE); makes(c, 'stands'); c.set(HERE, 0); run(0.3); none(); c.set(HERE) }
}

// ---- Whom an AI goes for ----
const minds = (c, seconds = 0.3) => { run(seconds, true); return c.foe() }
{
  // A camp's: the likeness while its user isn't right there, and it alone; then its user again.
  away(); A.set(by(7)); R.set(by(0, 1)); assert.equal(minds(R), A.key)
  away(); A.set(by(7)); const r = makes(A, 'there', {ax: -960, ay: -140, az: 0}); R.set({x: bodyOf(r).x - 5, z: HERE.z}); assert.equal(minds(R), 'npc:' + r.key)
  for (let i = 0; i < 80 && rows().length; i++) run(0.1, true); assert.equal(rows().length, 0, 'struck down'); assert.equal(A.health(), 20); assert.equal(minds(R), A.key, 'and sees whom it was of')
  away(); A.set(by(7)); const q = makes(A, 'there', {ax: -960, ay: -140, az: 0}); R.set(by(5.5, 0.5)); assert.equal(minds(R), A.key, 'right beside them'); assert.ok(q)
  // From too far off nobody takes it for them.
  R.set({x: bodyOf(q).x + 18, z: HERE.z}); assert.equal(minds(R), A.key); run(11); none()
  // Nor does anybody who can't see it: it is behind a wall and they aren't.
  away(); A.set(by(1, 6)); const w = makes(A, 'stands'), put = () => { db.npcBody.key.update({...bodyOf(w), ...by(5)}); db.npc.key.update({...db.npc.key.find(w.key), ...by(5)}); R.set(HERE) }
  put(); assert.equal(minds(R), 'npc:' + w.key); B.set(by(1)); give(B, 'wall'); assert.equal(B.use(0, {ax: 707, ay: -707, az: 0}), ''); run(0.4); B.set(by(-34, 20)); assert.equal(Number(db.conjured.count()), 1)
  A.set(by(1, 6)); put(); assert.equal(minds(R), A.key, 'the one it sees'); A.set(by(7)); put(); assert.ok(![A.key, 'npc:' + w.key].includes(minds(R)), 'neither of them')
  run(5); assert.equal(Number(db.conjured.count()), 0); A.set(by(1, 6)); put(); assert.equal(minds(R), 'npc:' + w.key); run(11); none()
}
{
  // The room's creature, by the cell it goes to.
  away(); A.set(by(6)); const r = makes(A, 'there', {ax: -960, ay: -140, az: 0}), at = {...bodyOf(r)}
  db.entity.insert({roomId: 'alpha', x: cellOf(at.x), z: HERE.z + 5, health: 7, revision: 1}); db.entityClock.insert({scheduledId: 77n, scheduledAt: 0n, roomId: 'alpha'})
  const from = {...db.entity.roomId.find('alpha')}; for (let i = 0; i < 3; i++) { run(0.6); api.entityTurn(timer(clock), {clock: db.entityClock.roomId.find('alpha')}) }
  const now = db.entity.roomId.find('alpha'); assert.ok(far(now, at) < far(from, at) - 1 && Math.abs(now.x - from.x) <= 1, 'toward it ' + JSON.stringify([from.x - at.x, now.x - at.x, now.z - at.z]))
  run(11); none(); for (let i = 0; i < 3; i++) { run(0.6); api.entityTurn(timer(clock), {clock: db.entityClock.roomId.find('alpha')}) }
  assert.ok(far(db.entity.roomId.find('alpha'), A.body()) < far(now, A.body()), 'and then toward them'); db.entity.roomId.delete('alpha'); db.entityClock.roomId.delete('alpha')
}
// A town's own fighter, on their own ground.
const [{site}] = survey.townsOf(survey.seedFor('alpha', 0)), [town] = [...db.town.iter()].filter(t => t.name === 'ember')
const home = survey.townsOf(survey.seedFor('alpha', 0)).find(t => t.name === 'ember')?.site ?? site
let IN; { const free = (x, z, r) => { for (let i = -r - 1; i <= r + 1; i++) for (let j = -2; j <= 2; j++) if (solid(x + i, z + j) || columns(x + i, z + j)?.spans.length) return false; return true }; for (let r = 6; r >= 3 && !IN; r--) for (let x = home.x + r; x < home.x + home.size - r && !IN; x++) for (let z = home.z + r; z < home.z + home.size - r && !IN; z++) if (free(x, z, r)) IN = {x, z, r} }
assert.ok(IN && town, 'open ground in town'); 
{
  away(); side(A, 'tide'); A.set({x: IN.x + IN.r + 6, z: IN.z}); F.set({x: IN.x - 1, z: IN.z}); const seen = minds(F); assert.equal(seen, A.key)
  const r = makes(A, 'stands'); db.npcBody.key.update({...bodyOf(r), x: IN.x + 1, z: IN.z}); db.npc.key.update({...db.npc.key.find(r.key), x: IN.x + 1, z: IN.z}); F.set({x: IN.x - 1, z: IN.z}); assert.equal(minds(F), 'npc:' + r.key)
  run(4, true); assert.equal(rows().length, 0); run(11); none(); side(A, 'wren')
}

// ---- Noises ----
const lured = c => db.lured.key.find(c.row)
{
  // Its foes go and look, and then that was that. Its friends and those who are out of earshot don't.
  away(); A.set(by(-8)); R.set(by(-8, 10)); W.set(by(-10, 8)); F.set(by(40)); db.veil.insert({...db.veil.iter().next?.().value, key: A.key, roomId: 'alpha', until: clock + 30n * S})
  give(A, 'rattle'); assert.equal(A.use(0, {ax: 900, ay: 400, az: 0}), ''); run(3); const row = lured(R); assert.ok(row, 'heard'); assert.ok(!lured(W) && !lured(F)); side(W, 'rook'); let near = 99;
  run(8, true, () => { near = Math.min(near, far(R.body(), row)) }); assert.ok(near <= 2.6, 'went to look, ' + near); assert.ok(!lured(R)); const at = {...R.body()}; run(1, true); assert.ok(far(R.body(), at) < 1.1, 'and that was that'); side(W, 'wren')
  // Not with a foe in sight.
  db.veil.key.delete(A.key); away(); A.set(HERE); R.set(by(6)); give(A, 'cry'); A.use(0, EAST); run(0.5); assert.ok(lured(R)); assert.equal(minds(R), A.key); assert.ok(!lured(R))
  // It is forgotten after a while.
  away(); A.set(HERE); R.set(by(6)); give(A, 'cry'); A.use(0, EAST); run(0.5); assert.ok(lured(R)); A.set(by(-34)); clock += 13n * S; stamp(); side(W, 'rook'); side(A, 'rook'); const was = {...R.body()}; run(1, true); assert.ok(!lured(R) && far(R.body(), was) < 0.1); side(W, 'wren'); side(A, 'wren')
}
{
  // A town's fighter: within the town, and no further.
  const calls = (c, to) => { db.lured.key.delete(c.row); db.lured.insert({key: c.row, roomId: 'alpha', x: to.x, z: to.z, until: clock + 12n * S}) }
  away(); F.set({x: IN.x - IN.r, z: IN.z}); const inside = {x: IN.x + IN.r, z: IN.z}; calls(F, inside); let near = 99; run(6, true, () => { near = Math.min(near, far(F.body(), inside)) }); assert.ok(near <= 2.6, 'looks ' + near); assert.ok(!lured(F))
  F.set({x: IN.x - IN.r, z: IN.z}); const outside = {x: home.x - 60, z: IN.z}; calls(F, outside); near = 99; run(3, true, () => { near = Math.min(near, far(F.body(), outside)) }); assert.ok(near > 6, 'stays ' + near); assert.ok(!lured(F))
  assert.equal(db.folk.key.find(F.row).raid, false)
}
// A saved room in a game that has no such items any more: it is still whose it was, for its time, and leaves nothing.
{ const copy = v => typeof v === 'object' && v !== null && !v.isEqual && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)])) : v
  away(); A.set(HERE); const r = makes(A, 'stands'), plain = fs.mkdtempSync(path.join(os.tmpdir(), 'likeness-'))
  require('./fixtures/towns.cjs')(plain, pack => { edit(pack); delete pack.usables }); compile(plain); const m = require('./test-module.cjs')(plain); assert.ok(!m.survey.usables?.length)
  for (const [name, table] of Object.entries(db)) for (const row of table.iter()) m.db[name].insert(copy(row))
  const p = {...a, db: m.db}, shown = q => JSON.stringify(q.api.likenessesInMyRoom(q === m ? p : a)), turn = micros => { for (const c of [...m.db.effectClock.iter()]) m.api.effectTurn(m.timer(micros), {clock: c}) }
  assert.ok(shown(m).includes(A.key)); assert.equal(shown(m), shown({api})); assert.equal(m.api.inside.characterOf(m.timer(clock), 'npc:' + r.key).as, A.key)
  turn(clock); assert.ok(m.db.npc.key.find(r.key), 'for its time'); turn(clock + 60n * S); assert.ok(!m.db.npc.key.find(r.key)); assert.equal(Number(m.db.likeness.count()), 0); assert.equal(shown(m), '[]')
  run(12) }
// Another world, or none: nothing is left.
{ away(); A.set(HERE); N.set(by(8)); makes(A, 'stands'); makes(N, 'stands'); assert.equal(rows().length, 2); api.leave(a); assert.equal(rows().filter(r => r.of === A.key).length, 0) }
console.log('PASS')
