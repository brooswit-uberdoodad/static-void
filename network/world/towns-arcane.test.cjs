// Casters (arrow.ts burst, towns.ts waits): soldiers like any other but for a
// shot that bursts where it stops. Trained and paid for in a building of three
// floors, they wait in its study at the top, come down for a foe by the stairs
// they went up by, and shoot by the same intent a player does. A burst hurts
// those the shot itself could have hit and nobody else, and not through a wall.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-arcane.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-arcane-'))
const {towns: def} = require('./fixtures/towns.cjs')(out, pack => {
  const t = pack.towns, inside = rooms => ({groups: ['room', 'stair'], frame: 'house', rooms})
  t.tilesets.town.tiles.push({name: 'study', group: 'room', room: 'study', rotate: true, weight: 1, sockets: ['open|door', 'part|solid', 'part|solid', 'part|solid'],
    rows: ['......', '.K..K.', '......', '......', '..NN..', '......']})
  t.structures.works = {tileset: 'town', width: 4, depth: 3, border: 'solid', roof: true, links: ['stairs', 'spiral'],
    levels: [inside(['chamber']), inside(['chamber']), inside(['study'])], openings: [{level: 0, side: 2, socket: 'entry', name: 'door'}]}
  t.buildings.works = {structure: 'works', needs: ['barracks']}
  t.order = ['hall', 'farm', 'barracks', 'ring', 'works', 'farm']
  t.start = {gold: 6000, wood: 5000, built: 6, workers: 6}
  t.ring.watch = 8 // the study is where they wait, not the wall
  t.workers = 6; t.raid = {size: 30, first: 3600, for: 240}
  for (const town of t.towns) {
    town.units.push({creature: town.name + '-caster', role: 'soldier', at: 'works', waits: 'study', cost: {gold: 120, wood: 10}, seconds: 6, equipment: 'wand', health: 3, rest: 1})
    for (const u of town.units.filter(u => /archer|caster/.test(u.creature))) { u.gear = [{'kit0.mainHand': u.equipment}]; u.scavenge = 12 }
  }
}, source => source.replace("  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow', worth:1},\n  wand: {hand:'two', equipment:'wand', worth:2},\n  yew: {hand:'two', equipment:'bow', worth:3},\n  rod: {hand:'two', equipment:'wand', worth:4},")
  .replace("cleave?:number}>", "cleave?:number, worth?:number}>")
  .replace("  if (player.equipment === 'bow')", "  if (player.equipment === 'wand') return {speed:14, range:12, damage:2, kind:'arcane', burst:{radius:2, damage:1}, cooldownMicros:1_500_000n};\n  if (player.equipment === 'bow')"))
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const {checkTowns} = require(out + '/check/towns.js'), {shapeOf, townsOf} = require(out + '/check/survey.js'), {checkShot, inBurst} = require(out + '/check/arrow.js')

// ---- Data that doesn't fit is refused ----
const shot = {speed: 14, range: 12}
for (const burst of [{radius: 0, damage: 1}, {radius: 7, damage: 1}, {radius: NaN, damage: 1}, {radius: 2, damage: 0}, {radius: 2, damage: 1.5}, {radius: 2}]) assert.equal(checkShot({...shot, burst}), undefined, JSON.stringify(burst))
assert.equal(checkShot({...shot, mends: 1, burst: {radius: 2, damage: 1}}), undefined, 'mends or bursts')
assert.deepEqual(checkShot({...shot, burst: {radius: 2, damage: 1}}).burst, {radius: 2, damage: 1}); assert.equal(checkShot(shot).burst, undefined)
const packed = require(out + '/check/worlddata.js').world.towns, refused = (creature, waits) => {
  const towns = packed.towns.map(t => ({...t, units: t.units.map(u => u.creature === creature ? {...u, waits} : u)}))
  assert.throws(() => checkTowns({...packed, towns}, () => true, shapeOf, () => true), new RegExp(creature + ' waits must name a room'))
}
refused('ember-caster', 'ward'); refused('ember-caster', ''); refused('ember-worker', 'chamber'); refused('ember-fighter', 'study')

// ---- What a burst reaches ----
{
  const body = (x, z, y = 0) => ({key: 'k', x, z, y, radius: 0.4, height: 1.8}), p = {x: 0, y: 1, z: 0}, none = () => false
  assert.ok(inBurst(p, 2, body(2.3, 0), none)); assert.ok(!inBurst(p, 2, body(2.5, 0), none))
  assert.ok(inBurst(p, 2, body(0, 0, 2.9), none)); assert.ok(!inBurst(p, 2, body(0, 0, 3.1), none)); assert.ok(!inBurst(p, 2, body(1.8, 0, 2.6), none), 'as the crow flies')
  assert.ok(!inBurst(p, 2, body(2, 0), (x) => x > 0.9 && x < 1.1), 'a wall between')
  assert.ok(inBurst(p, 2, body(2, 0), (x, y) => x > 0.9 && x < 1.1 && y < 1), 'a low one hides only their feet')
}

// ---- A room, with nobody near ----
const {api, client, timer, db} = require('./test-module.cjs')(out), {sceneOf, characterOf} = api.inside
const who = {name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }}
const a = client(who); let clock = 1_000_000n, ticks = 0
a.timestamp.microsSinceUnixEpoch = clock
api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
const names = ['ember', 'tide'], npc = f => db.npc.key.find(f.key), body = f => db.npcBody.key.find(f.key), row = n => db.town.key.find('alpha/' + n)
const folk = (n, kind) => [...db.folk.iter()].filter(f => f.town === 'alpha/' + n && npc(f)?.health && (!kind || f.unit === n + '-' + kind))
const site = n => townsOf(Number(db.roomSeed.roomId.find('alpha')?.seed ?? 0)).find(s => s.name === n).site
const works = n => [...db.townWork.iter()].filter(w => w.town === 'alpha/' + n), tower = n => works(n).find(w => w.name === 'works')
let bodies = new Map(); const held = new Set(), bolts = new Map()
const watch = () => {
  for (const f of db.folk.iter()) assert.ok(!(f.unit.endsWith('-caster') && f.job === 'watch'), 'casters wait in the study, not on the wall')
  const now = new Map([...db.npcBody.iter()].map(b => [b.key, b]))
  for (const [key, b] of now) { const was = bodies.get(key); if (was && !held.has(key)) assert.ok(Math.hypot(b.x - was.x, b.z - was.z) <= 4.001 && b.y - was.y <= 4.5, 'walked every step: ' + key) }
  bodies = now
}
const run = (seconds, each) => {
  for (let i = 0; i < seconds * 20; i++) {
    clock += 50_000n; a.timestamp.microsSinceUnixEpoch = clock
    const camp = db.campClock.roomId.find('alpha'); if (camp && ++ticks % 2 === 0) { api.campTurn(timer(clock), {clock: camp}); watch(); each?.() }
    const attack = db.attackClock.roomId.find('alpha'); if (attack) api.attackTurn(timer(clock), {clock: attack})
    for (const p of db.projectile.iter()) if (p.kind === 'arcane' && !bolts.has(p.id)) bolts.set(p.id, db.shotBy.id.find(p.id).who)
    const s = db.shotClock.roomId.find('alpha'); if (s) api.shotTurn(timer(clock), {clock: s})
  }
}
const until = (done, seconds, what, each) => { let s = 0; for (; s < seconds && !done(); s++) run(1, each); assert.ok(done(), what + ' within ' + seconds + ' s'); return s }

// ---- After the first of the wall, built by hand, up to its roof ----
until(() => works('ember').length >= 4, 5, 'the first day')
assert.ok(!tower('ember')?.finished, 'not there from the first')
const begun = new Map()
let s = until(() => names.every(n => tower(n)?.finished), 2400, 'both have built it', () => { for (const n of names) { const w = tower(n); if (w && !begun.has(n)) { begun.set(n, true); assert.ok(works(n).filter(w => w.name === 'ring').every(w => w.finished) && works(n).some(w => w.name === 'ring'), 'the wall came first'); assert.equal(w.missing, w.total, 'and it is begun with nothing') } } })
assert.ok(names.every(n => tower(n).total > 500))
const spots = n => JSON.parse(db.townPlan.key.find(tower(n).key).spots), study = n => spots(n).find(p => p.name.includes('study'))
for (const n of names) { assert.equal(new Set(spots(n).map(p => p.y)).size, 3, 'rooms on three floors'); assert.ok(study(n).y > site(n).base + 7, 'the study at the top') }
console.log('built after', s, 's:', names.map(n => tower(n).total + ' blocks').join(', '))

// ---- Trained there, and up to the study on their own feet ----
const upstairs = f => Math.hypot(body(f).x - study('ember').x, body(f).z - study('ember').z) <= 3 && Math.abs(body(f).y - study('ember').y) < 1
s = until(() => folk('ember', 'caster').length >= 2, 900, 'two casters')
assert.equal(bolts.size, 0, 'nobody to shoot at')
const low = new Set(), mid = new Set(), base = site('ember').base
s = until(() => folk('ember', 'caster').filter(upstairs).length >= 2, 200, 'two up in the study', () => { for (const f of folk('ember', 'caster')) { const y = body(f).y - base; if (y < 1) low.add(f.key); if (y > 3.5 && y < 5) mid.add(f.key) } })
assert.ok([...low].some(k => mid.has(k)), 'by way of the floor between')
console.log('two casters are up in the study', s, 's later'); run(30)
{ const up = folk('ember', 'caster').filter(upstairs); assert.ok(up.length >= 2, 'and stay there'); assert.equal(new Set(up.map(f => Math.round(body(f).x) + ',' + Math.round(body(f).z))).size, up.length, 'each in a place of their own') }

// ---- Down to a foe at the door, who is all that is hurt ----
{
  const foe = folk('tide', 'fighter')[0], front = (() => { const t = townsOf(Number(db.roomSeed.roomId.find('alpha')?.seed ?? 0)).find(s => s.name === 'ember'), {front} = t.plan.works[tower('ember').index]; return {x: t.site.x + front.x, z: t.site.z + front.z} })()
  held.add(foe.key); const was = new Map(folk('ember').map(f => [f.key, npc(f).health]))
  const pin = () => { if (!npc(foe)?.health) return; db.folk.key.update({...db.folk.key.find(foe.key), nextAt: clock + 10_000_000n}); db.npcBody.key.update({...body(foe), ...front, y: base, vy: 0, grip: 0}) }
  for (const f of folk('ember')) if (f.unit !== 'ember-caster') db.folk.key.update({...f, nextAt: clock + 300_000_000n}) // the rest leave them to it
  pin(); s = until(() => !npc(foe)?.health, 120, 'they see to them', pin)
  assert.ok(bolts.size && [...bolts.values()].every(k => folk('ember', 'caster').some(f => k === 'npc:' + f.key)), 'with bolts of theirs')
  for (const f of folk('ember')) if (was.has(f.key)) assert.equal(npc(f).health, was.get(f.key), 'and none of their own is hurt')
  for (const f of folk('ember')) if (f.unit !== 'ember-caster') db.folk.key.update({...db.folk.key.find(f.key), nextAt: clock})
  console.log('a foe at the door fell after', s, 's and', bolts.size, 'bolts')
  until(() => folk('ember', 'caster').filter(upstairs).length >= 2, 200, 'then up again')
}

// ---- Better gear, each their own kind ----
{
  const lay = (f, item) => db.item.insert({id: 0n, roomId: 'alpha', def: item, owner: '', slot: '', scope: 'alpha', x: Math.round(body(f).x), z: Math.round(body(f).z)}).id
  const caster = folk('ember', 'caster')[0], archer = until(() => folk('ember', 'archer').length, 300, 'an archer') >= 0 && folk('ember', 'archer')[0]
  const ids = [lay(caster, 'yew'), lay(archer, 'rod')]
  run(40, () => { for (const id of ids) { const i = db.item.id.find(id), by = i.owner && [...db.folk.iter()].find(f => i.owner === 'npc:' + f.key); if (by) assert.ok(by.unit.endsWith(i.def === 'yew' ? 'archer' : 'caster'), i.def + ' in the hands of ' + by.unit) } })
  const better = lay(folk('ember', 'caster')[0], 'rod')
  until(() => [...db.item.iter()].some(i => i.def === 'rod' && i.owner && [...db.folk.iter()].find(f => i.owner === 'npc:' + f.key)?.unit === 'ember-caster'), 120, 'a caster takes the better wand')
  for (const id of [...ids, better]) if (!db.item.id.find(id).owner) db.item.id.delete(id)
}

// ---- The same shot by the same intent, whoever sends it ----
const me = () => db.player.identity.find(a.sender), at = db.motion.identity.find(a.sender), here = {x: Math.round(at.x), z: Math.round(at.z)}
const caster = folk('ember', 'caster')[0], cast = [caster, folk('ember', 'worker')[0], folk('tide', 'worker')[0], folk('tide', 'fighter')[0] ?? folk('tide', 'worker')[1], folk('ember', 'worker')[1]]
const [, friend, foe, second, stranger] = cast
for (const f of [...db.folk.iter()]) if (!cast.some(c => c.key === f.key)) h_away(f)
function h_away(f) { db.npcBody.key.update({...body(f), x: here.x + 200, z: here.z + 200}); held.add(f.key) }
for (const f of cast) held.add(f.key)
const wand = db.item.insert({id: 0n, roomId: 'alpha', def: 'wand', owner: '', slot: '', scope: 'alpha', ...here}).id
api.pickUp(a, {itemId: wand}); api.moveItem(a, {itemId: wand, to: 'kit0.mainHand'}); api.setDrawn(a, {drawn: true})
const place = (f, x, z, health) => { db.npcBody.key.update({...body(f), x, z, y: 0, vy: 0, crouch: false, grip: 0, downUntil: 0n}); db.npc.key.update({...npc(f), x, z, health}) }
const settle = seconds => { for (let i = 0; i < seconds * 20; i++) { clock += 50_000n; a.timestamp.microsSinceUnixEpoch = clock; const s = db.shotClock.roomId.find('alpha'); if (s) api.shotTurn(timer(clock), {clock: s}) } }
const side = (key, faction) => { db.allegiance.key.delete(key); if (faction) db.allegiance.insert({key, roomId: 'alpha', faction}) }
const player = 'player:' + a.sender.toHexString(), UP = 5, level = {ax: 0, ay: -40, az: 999}
const byPlayer = aim => api.shootIntent(a, {sequence: me().actionSeq + 1, ...aim})
const byCaster = aim => { place(caster, here.x, here.z, 3); api.inside.perform(a, characterOf(a, 'npc:' + caster.key), {act: 'shoot', ...aim}, sceneOf(a, 'alpha', true)) }
/** What one shot north does to these: [who, cells to the side, cells past UP, faction]. */
const effect = (shoot, list, aim = level) => {
  for (const f of cast) place(f, here.x + 60, here.z + 60, 9)
  for (const [f, dx, dz, faction] of list) { place(f, here.x + dx, here.z + UP + dz, 9); side('npc:' + f.key, faction) }
  settle(3); const had = db.projectile.count(), blasts = db.blast.count(); shoot(aim)
  assert.equal(db.projectile.count(), had + 1, 'a shot'); assert.equal(db.blast.count(), blasts + 1); settle(3)
  return list.map(([f]) => npc(f).health)
}
const results = {}
for (const [name, shoot] of [['player', byPlayer], ['npc', byCaster]]) {
  side(player, 'ember'); side('npc:' + caster.key, 'ember')
  results[name] = {
    // Whoever it hits takes the shot's own damage, the next one the burst's, and not both.
    near: effect(shoot, [[foe, 0, 0, 'tide'], [second, 2, 0, 'tide']]),
    far: effect(shoot, [[foe, 0, 0, 'tide'], [second, 3, 0, 'tide']]),
    // One of their own beside the foe, and one in the way.
    own: effect(shoot, [[foe, 0, 0, 'tide'], [friend, 1, 0, 'ember'], [stranger, 0, -2, 'ember']]),
    // Into the ground in front of them.
    ground: effect(shoot, [[foe, 0, 0, 'tide'], [second, 1, 0, 'tide']], {ax: 0, ay: -350, az: 937}),
  }
}
assert.deepEqual(results.player, {near: [7, 8], far: [7, 9], own: [7, 9, 9], ground: [8, 8]})
assert.deepEqual(results.npc, results.player, 'an NPC\'s is no other')
side(player, '')
assert.deepEqual(effect(byCaster, [[foe, 0, 0, 'tide'], [stranger, 1, 0, '']]), [7, 9], 'theirs spares one of nobody\'s')
assert.deepEqual(effect(byPlayer, [[foe, 0, 0, 'tide'], [stranger, 1, 0, '']]), [7, 8], 'as a player\'s other shots, it does not')
{ // Through no wall: beside one of the hall's a block thick, with somebody on either side of it.
  const {world} = sceneOf(a, 'alpha', true), y = base + 1.5, {x, z, size} = site('ember'), free = (i, k) => [0.2, 1, 1.7].every(h => !world.solid(i, base + h, k))
  let found
  for (let i = x + 2; i < x + size - 2 && !found; i++) for (let k = z + 6; k < z + size - 2 && !found; k++)
    if ([0.2, 1, 1.7].every(h => [-1, 0, 1].every(d => world.solid(i + d, base + h, k))) && free(i, k - 1) && free(i, k + 1) && [2, 3, 4].every(d => free(i, k - d))) found = {x: i, z: k}
  assert.ok(found, 'a wall one block thick')
  for (const wall of [true, false]) {
    for (const f of cast) place(f, here.x + 60, here.z + 60, 9)
    const o = wall ? {...found, y: base} : {x: here.x, z: here.z + UP, y: 0}
    for (const [f, dz] of [[caster, -4], [foe, 1], [second, -1]]) { place(f, o.x + (f === second ? 0.9 : 0), o.z + dz, 9); side('npc:' + f.key, f === caster ? 'ember' : 'tide') }
    settle(3); for (const f of [caster, foe, second]) db.npcBody.key.update({...body(f), y: o.y})
    api.inside.perform(a, characterOf(a, 'npc:' + caster.key), {act: 'shoot', ax: 0, ay: 0, az: 1000}, sceneOf(a, 'alpha', true)); settle(3)
    assert.deepEqual([npc(foe).health, npc(second).health], wall ? [9, 8] : [7, 9 - +(Math.hypot(0.9, 1.6) <= 2.4)], wall ? 'only this side of the wall' : 'in the open')
  }
}
settle(60); assert.deepEqual([db.projectile.count(), db.blast.count(), db.shotBy.count()], [0, 0, 0], 'and nothing is left of any of them')
console.log('PASS casters')
