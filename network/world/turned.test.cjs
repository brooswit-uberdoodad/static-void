// Whom an NPC goes for (effects.ts taunted, forgetful, maddened): that one who is taunted goes for whoever did it before a
// nearer foe, one made to forget lets that one be until its time is over or they hurt it, and one who is maddened goes for
// whoever is nearest and hits its friends, and that nobody outside of a fog finds a foe in it; that all of it goes for a camp's, a town's, somebody called and the room's
// creature by the same rules, leaves a player their mind, and that nobody answers to a faction for a hit gone astray.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/turned.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const S = 1_000_000n
const quick = {kind: 'scroll', charges: 4, every: 60, cast: 0.2, recover: 0.2}, self = {kind: 'self'}
const nova = {kind: 'nova', who: 'foes', radius: 8}, taunt = {do: 'taunt', seconds: 6}, quit = {do: 'quit', seconds: 6}, mad = {do: 'has', is: 'maddened', seconds: 6}
const callings = [{kind: 'stone guard', creature: 'guard', equipment: 'sword', health: 12, rest: 0.4}]
const list = [
  {id: 'taunt', ...quick, ai: 'foe', form: nova, does: [taunt]}, {id: 'quit', ...quick, ai: 'foe', form: nova, does: [quit]}, {id: 'mad', ...quick, ai: 'foe', form: nova, does: [mad]},
  {id: 'dart', ...quick, form: {kind: 'bolt', who: 'foes', speed: 20, range: 12}, does: [{do: 'harm', n: 1}]},
  {id: 'shove', ...quick, form: {kind: 'bolt', who: 'foes', speed: 20, range: 12}, does: [{do: 'harm', n: 1}, {do: 'push', n: 4}]},
  {id: 'wall', ...quick, form: {kind: 'spot', who: 'foes', range: 10, radius: 1, delay: 0.2}, does: [{do: 'raise', shape: 'wall', seconds: 5}]},
  {id: 'blast', ...quick, form: nova, does: [{do: 'harm', n: 3}]},
  {id: 'fog', ...quick, form: self, does: [{do: 'fog', radius: 3, seconds: 5}]}, {id: 'star', ...quick, form: {kind: 'seeker', who: 'foes', speed: 8, range: 20}, does: [{do: 'harm', n: 1}]},
  {id: 'dawn', ...quick, form: {kind: 'volley', who: 'foes', speed: 20, range: 12, count: 3}, does: [{do: 'harm', n: 1}, {do: 'lamp', radius: 3, seconds: 6}]},
  {id: 'guard', ...quick, form: self, does: [{do: 'call', kind: 'stone guard', seconds: 20}]},
  {id: 'ring', kind: 'artifact', slots: ['ringLeft'], on: 'felled', cooldown: 1, does: [{do: 'has', is: 'forceful', seconds: 2}]}]
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'turned-'))
const edit = pack => {
  const t = pack.towns
  t.order = ['hall', 'farm', 'barracks', 'farm']; t.start = {gold: 3000, wood: 3000, built: 6, workers: 4}; t.workers = 4; t.raid = {size: 9, first: 36000, for: 400}
  for (const town of t.towns) town.units = town.units.slice(0, 2).map(u => ({...u, health: 20}))
  pack.structures.push({id: 10, name: 'rook-camp', root: true, radius: 2, landmark: {min: 16, max: 26}, flatten: true}, {id: 11, name: 'wren-camp', root: true, radius: 2, landmark: {min: 16, max: 26}, flatten: true})
  const wave = creature => [{creature, equipment: 'sword', gear: [{'kit0.mainHand': 'sword'}], count: 1, health: 20}]
  pack.camps = [{name: 'rook', structure: 'rook-camp', enemies: ['wren'], muster: [{x: 0, z: 0}], wave: wave('rook'), first: 1, every: 3600, cap: 1},
    {name: 'wren', structure: 'wren-camp', muster: [{x: 0, z: 0}], wave: wave('wren'), first: 1, every: 3600, cap: 1}]
  pack.usables = list; pack.callings = callings; pack.conjured = {block: 700, ramp: 703}
}
require('./fixtures/towns.cjs')(out, edit)
fs.appendFileSync(out + '/src/rules.ts', "\nexport const equipmentSlots = ['ringLeft'];\n")
const compile = out => ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns', 'usables', 'pack'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
compile(out)
const {api, client, timer, db, survey} = require('./test-module.cjs')(out), walk = require(out + '/check/walk.js'), {checkUsables} = require(out + '/check/usables.js'), {checkCallings} = require(out + '/check/camps.js')
const {cellOf} = walk, far = (p, q) => Math.hypot(p.x - q.x, p.z - q.z)

// ---- What the data may say ----
{
  const item = (does, form = nova) => ({id: 'a', ...quick, form, does}), no = (e, why) => assert.throws(() => checkUsables([e]), why)
  checkUsables([item([taunt]), {...item([quit, mad]), id: 'b'}])
  for (const p of [taunt, quit]) { no(item([{...p, seconds: 0.2}]), /seconds/); no(item([{...p, seconds: 61}]), /seconds/); no(item([p], self), /./); no(item([p], {...nova, who: 'friends'}), /./) }
  const bolt = {kind: 'bolt', who: 'foes', speed: 20, range: 12}, volley = {...bolt, kind: 'volley', count: 3}, puts = (p, form = bolt, more = []) => item([p, ...more], form)
  for (const [p, most] of [[{do: 'fog', radius: 3, seconds: 5}, 8], [{do: 'lamp', radius: 3, seconds: 5}, 16]]) {
    checkUsables([puts(p), {...puts(p, self), id: 'b'}, {...puts({...p, radius: most, seconds: 60}), id: 'c'}]); for (const x of [{radius: most + 1}, {radius: 0.4}, {seconds: 0.5}, {seconds: 61}]) no(puts({...p, ...x}), /radius 0.5 to/)
    no(puts({do: 'burst', radius: 2, then: [p]}), /inside a burst/); no(puts({do: 'burst', radius: 2, then: [p]}, volley), /inside a burst/) }
  checkUsables([puts({do: 'lamp', radius: 3, seconds: 5}, volley, [{do: 'harm', n: 1}])]); no(puts({do: 'fog', radius: 3, seconds: 5}, volley), /volley/)
  checkUsables([puts({do: 'has', is: 'lit', seconds: 8}, self)]); assert.throws(() => checkUsables([{id: 'a', kind: 'artifact', slots: ['ringLeft'], while: [{do: 'has', is: 'lit'}]}], ['ringLeft']), /while/)
  for (const is of ['taunted', 'forgetful']) no(item([{do: 'has', is, seconds: 3}]), /own/)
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
const A = player(a), B = player(b), N = npc(folkOf('tide', 'worker')[0].key), G = npc(folkOf('tide', 'fighter')[0].key), R = camper('rook'), W = camper('wren')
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
const conds = c => [...db.condition.iter()].filter(r => r.key === c.key).map(r => r.is + ':' + r.by).sort()
const clear = () => { for (const r of [...db.condition.iter()]) db.condition.id.delete(r.id) }
const cast = (c, def, aim = EAST) => { give(c, def); assert.equal(c.use(0, aim) || '', '', def); run(0.4) }
const scores = () => [db.grudge, db.anger, db.reputation].map(t => Number(t.count())).join()
/** Whom it goes for within a while. */
const after = (c, want, seconds = 2) => { for (let i = 0; i < seconds * 10 && c.foe() !== want; i++) run(0.1, true); assert.equal(c.foe(), want) }
const start = () => { clear(); away() }
/** A wall across, so far on from there, and it gone again. */
const raise = dx => { N.set(by(dx - 1.5)); give(N, 'wall'); assert.equal(N.use(0, {ax: 707, ay: -707, az: 0}) || '', ''); run(0.4); N.set(by(-34, 34)); assert.equal(Number(db.conjured.count()), 1) }
const gone = () => { for (const r of [...db.conjured.iter()]) db.conjured.id.update({...r, until: 0n}); run(0.2); assert.equal(Number(db.conjured.count()), 0) }
start()

// ---- One of a camp's, one of a town's ----
for (const [it, one, other, sides] of [[R, A, W, ['wren', 'rook']], [G, A, F, ['ember', 'rook']]]) {
  const put = () => { start(); side(A, sides[0]); side(B, sides[1]); it.set(HERE); other.set(by(-4)); one.set(by(7)) }, hold = () => { it.set(HERE); other.set(by(-4)); one.set(by(7)) }
  put(); after(it, other.key)
  // Taunted, it goes for whoever did it, farther off though they are; and back again once that is over.
  hold(); cast(one, 'taunt'); assert.deepEqual(conds(it), ['taunted:' + one.key]); after(it, one.key, 0.5); run(1, true); assert.equal(it.foe(), one.key)
  run(6); assert.deepEqual(conds(it), []); hold(); after(it, other.key)
  // A taunt goes no further than its eyes: with a wall between them it is whom it sees, and the taunter again once that is gone.
  put(); cast(one, 'taunt'); hold(); after(it, one.key, 0.5); raise(4)
  hold(); after(it, other.key); hold(); run(0.4, true); assert.equal(it.foe(), other.key); assert.deepEqual(conds(it), ['taunted:' + one.key])
  other.set(by(5.5)); one.set(by(7)); it.set(HERE); run(0.5, true); assert.ok(![one.key, other.key].includes(it.foe()), 'neither of them')
  gone(); hold(); cast(one, 'taunt'); hold(); after(it, one.key, 0.5)
  // Made to forget whom it is after, it goes for the next; with nobody else there, for nobody.
  put(); after(it, other.key); cast(one, 'quit'); assert.deepEqual(conds(it), ['forgetful:' + other.key]); after(it, one.key)
  side(A, ''); it.set(HERE); after(it, ''); other.set(by(-7)); run(0.4, true); assert.equal(it.foe(), '')
  // A blow from that one reminds it. Somebody else's doesn't.
  side(A, sides[0]); hold(); cast(one, 'dart', toward(one.body(), it.body())); run(0.5); assert.equal(it.health(), 19); assert.equal(conds(it).length, 1)
  hold(); cast(other, 'dart', toward(other.body(), it.body())); run(0.3); assert.equal(it.health(), 19); assert.deepEqual(conds(it), []); one.set(by(-34)); it.set(HERE); after(it, other.key)
  // Taunted by whom it forgot, it has them back in mind, and forgets nobody else for it.
  put(); one.set(by(-34)); after(it, other.key); one.set(by(7)); cast(one, 'quit'); hold(); cast(other, 'taunt'); assert.deepEqual(conds(it), ['taunted:' + other.key]); after(it, other.key)
  cast(one, 'quit'); assert.deepEqual(conds(it), ['forgetful:' + other.key])
  // After nobody, there is nobody to forget.
  start(); it.set(HERE); one.set(by(7)); cast(one, 'quit'); assert.deepEqual(conds(it), [])
}
{
  // An AI has no use for one on somebody who has it already, or who is after nobody. It leaves a player their mind.
  start(); side(A, 'wren'); side(B, 'rook'); A.set(HERE); B.set(by(4)); cast(A, 'taunt'); cast(A, 'quit'); assert.deepEqual(conds(B), []); cast(A, 'mad'); assert.deepEqual(conds(B), ['maddened:' + A.key])
}

// ---- Maddened ----
side(W, '')
for (const [it, friend, sides] of [[R, B, 'rook'], [G, N, 'tide']]) {
  start(); side(A, ''); side(B, sides); it.set(HERE); friend.set(by(3)); after(it, ''); run(1, true); assert.equal(friend.health(), 20)
  side(A, it === R ? 'wren' : 'ember'); A.set(by(7)); after(it, A.key); friend.set(by(3)); it.set(HERE); A.set(by(7)); const was = scores(); cast(A, 'mad'); assert.ok(conds(it).includes('maddened:' + A.key)); A.set(by(-34))
  after(it, friend.key); for (let i = 0; i < 40 && friend.health() === 20; i++) run(0.1, true); assert.ok(friend.health() < 20, 'hits its friend'); assert.equal(scores(), was)
  // Over, they are friends again.
  clear(); it.set(HERE); friend.set(by(3)); after(it, ''); run(2, true); assert.equal(friend.health(), 20)
  // Taunted besides, that one comes first.
  it.set(HERE); A.set(by(7)); cast(A, 'mad'); it.set(HERE); friend.set(by(3)); after(it, friend.key); cast(A, 'taunt'); it.set(HERE); friend.set(by(3)); after(it, A.key)
}
{
  // What it uses goes for its friends as well, never for itself, and only for as long as that lasts.
  start(); side(A, 'ember'); G.set(HERE); N.set(by(3)); F.set(by(-3)); cast(G, 'blast'); assert.deepEqual([N.health(), F.health(), G.health()], [20, 17, 20])
  A.set(by(7)); cast(A, 'mad'); A.set(by(-34)); cast(G, 'blast'); assert.deepEqual([N.health(), F.health(), G.health()], [17, 14, 20])
}
{
  // A player hits their friends too, and no faction holds against them what they would not have hit.
  start(); side(A, 'tide'); side(B, 'ember'); A.set(HERE); G.set(by(1)); db.item.insert({id: 0n, roomId: 'alpha', def: 'sword', owner: A.owner, slot: 'kit0.mainHand', scope: 'alpha', x: 0, z: 0}); api.setDrawn(a, {drawn: true}); run(1)
  const blow = who => { who.set(by(1), who.health() || 20); A.set(HERE); const h = who.health(); api.swingIntent(a, {sequence: db.player.identity.find(a.sender).actionSeq + 1, ax: 1000, az: 0, strafe: 0}); run(1); return h - (db.npc.key.find(who.row)?.health ?? 0) }
  assert.equal(blow(G), 0); B.set(by(5)); cast(B, 'mad'); B.set(by(-34)); assert.deepEqual(conds(A), ['maddened:' + B.key]); const was = scores(); assert.ok(blow(G) > 0, 'its friend')
  // To the last of them.
  G.set(by(1), 1); assert.ok(blow(G) > 0); assert.ok(!db.npc.key.find(G.row)?.health, 'felled'); assert.equal(scores(), was)
  // Whom they could have hit anyway they do answer for.
  clear(); side(A, ''); B.set(by(5)); cast(B, 'mad'); B.set(by(-34)); F.set(by(1), 1); assert.ok(blow(F) > 0); assert.ok(!db.npc.key.find(F.row)?.health); assert.notEqual(scores(), was)
}
{
  // A shot or what an item does passes a neutral player by, unless whoever sent it is maddened: then their faction doesn't hold it against them either, nor what it throws them into. A swing would have hit them anyway: they answer for that.
  const fell = (does, mad = true) => { start(); for (const t of ['grudge', 'anger']) for (const r of [...db[t].iter()]) db[t].key.delete(r.key); side(A, ''); side(B, 'rook'); A.set(HERE); B.set(by(4), 2)
    if (mad) db.condition.insert({id: A.key + ' maddened', key: A.key, is: 'maddened', by: B.key, until: clock + 60n * S, left: 0, nextAt: 0n, resting: false}); does(); return [B.health(), scores()] }
  const shoot = () => { cast(A, 'dart', toward(A.body(), B.body())); run(0.5) }, blast = () => cast(A, 'blast')
  assert.equal(fell(shoot, false)[0], 2); const none = fell(blast, false); assert.equal(none[0], 2)
  assert.deepEqual(fell(shoot), [1, none[1]]); assert.deepEqual(fell(blast), [0, none[1]])
  assert.deepEqual(fell(() => { G.set(by(5.5), 1); B.set(by(4)); cast(A, 'shove', toward(A.body(), B.body())); run(1); assert.ok(!db.npc.key.find(G.row)?.health, 'thrown into') })[1], none[1])
}
{
  // Nor does what they wear for when they fell somebody answer to one they only hit out of madness: only to one they would have hit anyway. Whoever is down is so all the same.
  const worn = db.item.insert({id: 0n, roomId: 'alpha', def: 'ring', owner: A.owner, slot: 'ringLeft', scope: 'alpha', x: 0, z: 0}), glad = () => conds(A).includes('forceful:' + A.key)
  db.wornSince.insert({item: worn.id, at: 0n})
  const fell = (mine, mad, does) => { start(); for (const t of ['grudge', 'anger']) for (const r of [...db[t].iter()]) db[t].key.delete(r.key); run(1.2); side(A, mine); side(B, 'rook'); A.set(HERE); B.set(by(4), 1); db.condition.insert({id: B.key + ' dulled', key: B.key, is: 'dulled', by: '', until: clock + 60n * S, left: 0, nextAt: 0n, resting: false})
    if (mad) db.condition.insert({id: A.key + ' maddened', key: A.key, is: 'maddened', by: B.key, until: clock + 60n * S, left: 0, nextAt: 0n, resting: false}); does(); for (let i = 0; i < 5 && B.health(); i++) run(0.1); assert.equal(B.health(), 0); assert.deepEqual(conds(B), [], 'down'); return glad() }
  for (const does of [() => cast(A, 'dart', toward(A.body(), B.body())), () => cast(A, 'blast')]) { assert.ok(!fell('', true, does), 'one they would have let be'); assert.ok(fell('wren', true, does), 'a foe'); assert.ok(fell('wren', false, does), 'a foe') }
  db.wornSince.item.delete(worn.id); db.item.id.delete(worn.id)
}
{
  // One an item called turns on its caller, and is theirs again after it.
  start(); side(A, 'wren'); side(B, 'rook'); A.set(HERE); cast(A, 'guard'); const g = it(A); B.set(by(7)); g.set(by(2)); cast(B, 'mad'); assert.ok(conds(g).includes('maddened:' + B.key)); B.set(by(-34)); A.set(HERE); g.set(by(2))
  db.condition.id.delete([...db.condition.iter()].find(r => r.key === A.key).id); const was = scores()
  for (let i = 0; i < 40 && A.health() === 20; i++) run(0.1, true); assert.ok(A.health() < 20, 'hits its caller'); assert.equal(scores(), was)
  clear(); A.set(HERE); g.set(by(2)); run(2, true); assert.equal(A.health(), 20)
}
{
  // The room's creature too: to the taunter first, never to whom it forgot.
  start(); side(A, ''); side(B, ''); const at = by(0), turns = n => { for (let i = 0; i < n; i++) { run(0.6); api.entityTurn(timer(clock), {clock: db.entityClock.roomId.find('alpha')}) } }
  db.entity.insert({roomId: 'alpha', ...at, health: 7, revision: 1}); db.entityClock.insert({scheduledId: 77n, scheduledAt: 0n, roomId: 'alpha'}); const x = () => db.entity.roomId.find('alpha').x
  A.set(by(-3)); B.set(by(6)); turns(1); assert.ok(x() < at.x, 'the nearest')
  cast(B, 'taunt', {ax: -1000, ay: 0, az: 0}); const from = x(); turns(2); assert.ok(x() > from, 'the taunter')
  clear(); db.entity.roomId.update({...db.entity.roomId.find('alpha'), ...at}); cast(A, 'quit'); const then = x(); turns(1); assert.ok(x() > then, 'not the one it forgot')
  // Nor does it go for a taunter behind a wall, but for whom it sees; and with neither of them in sight it stays.
  const back = () => { db.entity.roomId.update({...db.entity.roomId.find('alpha'), ...at}); A.set(by(-3)); B.set(by(6)) }; clear(); back(); cast(B, 'taunt', {ax: -1000, ay: 0, az: 0}); raise(4); back(); turns(1); assert.ok(x() < at.x, 'the one it sees')
  back(); A.set(by(5.5)); turns(1); assert.equal(x(), at.x, 'nobody it sees'); gone(); back(); turns(1); assert.ok(x() > at.x, 'the taunter again')
  // Maddened, it goes for whoever is nearest, an NPC of any side as much as a player; not for one behind a wall, nor one friendly to all. Over it, for players alone again.
  gone(); const madden = until => db.condition.insert({id: 'creature:alpha maddened', key: 'creature:alpha', is: 'maddened', by: A.key, until, left: 0, nextAt: 0n, resting: false}), put = who => { clear(); start(); db.entity.roomId.update({...db.entity.roomId.find('alpha'), ...at}); A.set(by(-6)); B.set(by(-8)); who?.set(by(3)) }
  assert.equal(actor('creature:alpha').kind, 'creature')
  for (const who of [F, R]) { put(who); turns(1); assert.ok(x() < at.x, 'a player'); put(who); madden(clock + 60n * S); turns(1); assert.ok(x() > at.x, 'the nearest, an NPC'); put(who); A.set(by(-2)); madden(clock + 60n * S); turns(1); assert.ok(x() < at.x, 'the nearest, a player') }
  put(F); db.npc.key.update({...db.npc.key.find(F.row), stance: 'friendly'}); madden(clock + 60n * S); turns(1); assert.ok(x() < at.x, 'not one friendly to all'); db.npc.key.update({...db.npc.key.find(F.row), stance: 'neutral'})
  put(); raise(4); F.set(by(5.5)); madden(clock + 60n * S); turns(1); assert.ok(x() < at.x, 'not one behind a wall'); gone()
  put(F); madden(clock + 60n * S); cast(B, 'taunt'); assert.ok(conds({key: 'creature:alpha'}).includes('taunted:' + B.key)); db.entity.roomId.update({...db.entity.roomId.find('alpha'), ...at}); turns(1); assert.ok(x() < at.x, 'whoever taunts it first')
  put(F); clear(); turns(1); assert.ok(x() < at.x, 'over it')
  // An NPC who taunted it is gone after like a player, before a nearer one: only that one, only while it is seen and up, and no longer than it lasts.
  for (let i = 0; i < 30 && rows().length; i++) run(1); side({key: 'creature:alpha'}, 'wren'); put(R); R.set(by(6)); A.set(by(-3)); B.set(by(-34)); const again = () => { db.entity.roomId.update({...db.entity.roomId.find('alpha'), ...at}); R.set(by(6)); A.set(by(-3)); B.set(by(-34)); F.set(by(-34, -34)) }
  again(); turns(1); assert.ok(x() < at.x, 'no other NPC'); again(); cast(R, 'taunt', {ax: -1000, ay: 0, az: 0}); assert.deepEqual(conds({key: 'creature:alpha'}), ['taunted:' + R.key]); again(); F.set(by(0, 3)); turns(2); assert.ok(x() > at.x + 1, 'the NPC who taunted it')
  again(); raise(4); again(); turns(1); assert.ok(x() < at.x, 'not behind a wall'); gone(); again(); db.condition.id.update({...db.condition.id.find('creature:alpha taunted'), until: clock + 60n * S}); turns(1); assert.ok(x() > at.x, 'seen again')
  again(); db.npc.key.update({...db.npc.key.find(R.row), health: 0}); turns(1); assert.ok(x() < at.x, 'not one who is down'); again(); clear(); turns(1); assert.ok(x() < at.x, 'over')
  side({key: 'creature:alpha'}); db.entity.roomId.delete('alpha'); db.entityClock.roomId.delete('alpha')
}
{
  // What is on the room's creature is gone with it, in another world as with a new host; what is on the players there stays.
  const c = client(id('C')), key = 'creature:beta', me = 'player:' + hex(c); c.timestamp.microsSinceUnixEpoch = clock; api.joinRoom(c, {roomId: 'beta', intent: 'host'})
  const put = () => { db.entity.insert({roomId: 'beta', ...db.explorer.identity.find(c.sender), x: 9, z: 9, health: 7, revision: 1})
    for (const who of [key, me]) for (const is of ['taunted', 'maddened']) if (!db.condition.id.find(who + ' ' + is)) db.condition.insert({id: who + ' ' + is, key: who, is, by: me, until: clock + 60n * S, left: 0, nextAt: 0n, resting: false}) }
  for (const anew of [() => api.actionIntent(c, {sequence: db.player.identity.find(c.sender).actionSeq + 1, choice: 100}), () => { api.leave(c); api.joinRoom(c, {roomId: 'beta', intent: 'host'}) }]) {
    put(); assert.equal(conds({key}).length, 2); anew(); assert.ok(!db.entity.roomId.find('beta')); assert.deepEqual([conds({key}), conds({key: me})], [[], ['maddened:' + me, 'taunted:' + me]]) }
}

// ---- Fog ----
{
  const clouds = () => [...db.field.iter()].filter(r => r.kind === 'fog'), sees = (p, c) => api.npcsInMyRoom(p).some(n => n.key === c.row), dry = () => { for (const r of [...db.field.iter()]) db.field.id.delete(r.id); for (const r of [...db.veil.iter()]) db.veil.key.delete(r.key) }
  for (let i = 0; i < 30 && rows().length; i++) run(1); assert.equal(rows().length, 0)
  for (const [it, foe, own] of [[R, 'wren', 'rook'], [G, 'ember', 'tide']]) {
    // It goes for whoever is out in the open, not for the one in the fog; from inside of it, it finds them.
    start(); dry(); side(A, foe); side(B, own); it.set(HERE); A.set(by(7)); after(it, A.key)
    A.set(by(7)); it.set(HERE); cast(A, 'fog'); assert.deepEqual(clouds().map(r => [r.key, r.radius]), [[A.key, 3]]); after(it, ''); A.set(by(7)); it.set(HERE); run(1, true); assert.equal(it.foe(), '')
    for (let i = 0; i < 30 && it.foe() !== A.key; i++) { it.set(by(5)); run(0.1, true) } assert.equal(it.foe(), A.key, 'from inside of it'); run(6); assert.equal(clouds().length, 0, 'over'); A.set(by(7)); it.set(HERE); after(it, A.key)
    // Anybody's fog hides anybody from their foes: from a player's own view, not from their friends' nor from one who is in it.
    dry(); it.set(by(5)); B.set(HERE); A.set(HERE); assert.ok(sees(a, it) && sees(b, it)); it.set(by(5)); B.set(by(5)); cast(B, 'fog'); B.set(by(0, -8)); it.set(by(5)); assert.ok(!sees(a, it), 'from outside'); assert.ok(sees(b, it), 'a friend')
    A.set(by(4)); assert.ok(sees(a, it), 'from inside'); A.set(HERE); it.set(by(9)); assert.ok(sees(a, it), 'out of it again'); it.set(by(5))
    const mark = is => db.condition.insert({id: (is === 'marked' ? it : A).key + ' ' + is, key: (is === 'marked' ? it : A).key, is, by: '', until: clock + 9n * S, left: 0, resting: false})
    mark('marked'); assert.ok(sees(a, it), 'marked'); clear(); mark('farsighted'); assert.ok(sees(a, it), 'by one who sees far'); clear(); assert.ok(!sees(a, it))
    // What seeks goes by; what is sent there lands.
    cast(A, 'star', {ax: 800, ay: 0, az: 600}); run(2); assert.equal(it.health(), 20); it.set(by(5)); A.set(HERE); cast(A, 'dart', toward(A.body(), it.body())); run(0.5); assert.equal(it.health(), 19)
    dry(); it.set(by(5), 20); A.set(HERE); cast(A, 'star', {ax: 800, ay: 0, az: 600}); run(2); assert.equal(it.health(), 19, 'finds it')
  }
  // The room's creature too, for all that it is nobody's foe: not after whoever is in a fog it isn't in, a taunter no more than another.
  start(); dry(); side(A, 'wren'); side(B, 'wren'); for (const n of [F, G, R]) n.set(by(-34, -34))
  const at = by(0), x = () => db.entity.roomId.find('alpha').x, turn = (a, b, from = at) => { db.entity.roomId.update({...db.entity.roomId.find('alpha'), ...from}); A.set(a); B.set(b); run(0.6); A.set(a); B.set(b); api.entityTurn(timer(clock), {clock: db.entityClock.roomId.find('alpha')}); return Math.sign(x() - from.x) }
  db.entity.insert({roomId: 'alpha', ...at, health: 7, revision: 1}); db.entityClock.insert({scheduledId: 77n, scheduledAt: 0n, roomId: 'alpha'})
  const cloud = () => { dry(); A.set(by(-5)); cast(A, 'fog'); assert.deepEqual(clouds().map(r => r.radius), [3]) }, minds = is => { for (const r of [...db.condition.iter()]) db.condition.id.delete(r.id); if (is) db.condition.insert({id: is.key + ' ' + is.is, by: A.key, until: clock + 60n * S, left: 0, nextAt: 0n, resting: false, ...is}) }
  assert.equal(turn(by(-5), by(8)), -1, 'to the first of them'); cloud(); assert.equal(turn(by(-5), by(8)), 1, 'to the one it sees'); assert.equal(turn(by(-5), by(-4)), 0, 'to nobody')
  cloud(); assert.equal(turn(by(-5), by(8), by(-3)), -1, 'from inside of it'); assert.equal(turn(by(-9), by(8)), -1, 'out of it again')
  cloud(); minds({key: 'creature:alpha', is: 'taunted'}); assert.equal(turn(by(-5), by(8)), 1, 'the taunter in it'); minds({key: A.key, is: 'marked'}); assert.equal(turn(by(-5), by(8)), -1, 'marked')
  // Maddened as well, and an NPC.
  cloud(); minds({key: 'creature:alpha', is: 'maddened'}); F.set(by(-4)); assert.equal(turn(by(-5), by(8)), 1, 'no NPC in it'); F.set(by(-34, -34)); minds()
  db.entity.roomId.delete('alpha'); db.entityClock.roomId.delete('alpha')
  // Whoever is unseen lays it unseen. It goes on in a room whose game has it no longer, and goes with its user.
  start(); dry(); side(A, 'wren'); A.set(HERE); db.veil.insert({key: A.key, roomId: 'alpha', until: clock + 60n * S}); cast(A, 'fog'); assert.ok(db.veil.key.find(A.key)); assert.deepEqual(api.fieldsInMyRoom(b).map(f => [f.kind, f.def, f.radius]), [['fog', 'fog', 3]])
  const [r] = clouds(); db.field.id.update({...r, def: 'gone'}); run(3); assert.equal(clouds().length, 1); run(3); assert.equal(clouds().length, 0)
}
{
  // Each of three bolts leaves a light where it stops.
  start(); A.set(HERE); cast(A, 'dawn', DOWN); run(2); const lights = api.fieldsInMyRoom(b); assert.deepEqual(lights.map(f => [f.kind, f.radius]), [['lamp', 3], ['lamp', 3], ['lamp', 3]]); run(6); assert.equal(api.fieldsInMyRoom(b).length, 0)
}
console.log('PASS')
