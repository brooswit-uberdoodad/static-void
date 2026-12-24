// Healers (towns.ts role 'healer', arrow.ts mends): trained in a building of
// their own with rooms and a floor above, paid as soldiers are, out of what is
// put by for those; waiting while it stands in ruins. They walk to whoever of
// their town is hurt and mend them with a shot like any other: a player with
// the same faction and the same staff mends by the same intent, and neither
// mends a foe, a neutral NPC, the dead or the well, nor through a wall. One stays
// at home while the others go along with a raid.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-heal.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-heal-'))
const {towns: def} = require('./fixtures/towns.cjs')(out, pack => {
  const t = pack.towns, inside = rooms => ({groups: ['room', 'stair'], frame: 'house', rooms})
  t.tilesets.town.tiles.push({name: 'ward', group: 'room', room: 'ward', rotate: true, weight: 1, sockets: ['open|door', 'part|solid', 'part|solid', 'part|solid'],
    rows: ['......', '.K..K.', '......', '.K..K.', '..NN..', '......']})
  t.structures.temple = {tileset: 'town', width: 3, depth: 3, border: 'solid', roof: true, links: ['stairs', 'spiral'],
    levels: [inside(['ward']), inside(['chamber'])], openings: [{level: 0, side: 2, socket: 'entry', name: 'door'}]}
  t.buildings.temple = {structure: 'temple', needs: ['barracks']}
  t.order = ['hall', 'farm', 'barracks', 'temple', 'farm', 'farm']
  t.start = {gold: 2500, wood: 2500, built: 12, workers: 6}
  t.workers = 6; t.raid = {size: 4, first: 3600, for: 240}
  for (const town of t.towns) {
    town.units.push({creature: town.name + '-healer', role: 'healer', at: 'temple', cost: {gold: 150, wood: 10}, seconds: 6, equipment: 'staff', health: 3, rest: 1})
    for (const u of town.units.filter(u => /archer|healer/.test(u.creature))) { u.gear = [{'kit0.mainHand': u.equipment}]; u.scavenge = 12 } // archer and healer
  }
}, source => source.replace("  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n  staff: {hand:'two', equipment:'staff', worth:1},\n  crook: {hand:'two', equipment:'staff', worth:2},\n  yew: {hand:'two', equipment:'bow', worth:2},")
  .replace("cleave?:number}>", "cleave?:number, worth?:number}>")
  .replace("  if (player.equipment === 'bow')", "  if (player.equipment === 'staff') return {speed:16, range:8, mends:2, cooldownMicros:1_000_000n};\n  if (player.equipment === 'bow')"))
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()

const {checkTowns} = require(out + '/check/towns.js'), {shapeOf, spanOf} = require(out + '/check/survey.js'), {Fabric, unpackBlocks} = require(out + '/check/masonry.js')
const start = () => require('./test-module.cjs')(out)

// ---- Data that doesn't fit is refused ----
const units = require(out + '/check/worlddata.js').world.towns.towns[0].units
const refused = (creature, change, why, load = start) => {
  const u = units.find(u => u.creature === creature), was = {...u}
  Object.assign(u, change); assert.throws(load, why); Object.assign(u, was)
}
refused('ember-healer', {equipment: 'bow'}, /is a healer and needs equipment whose shot mends/)
refused('ember-fighter', {equipment: 'staff'}, /is no healer, and its equipment mends/)
refused('ember-archer', {gear: [{'kit0.mainHand': 'staff'}]}, /is no healer, and its equipment mends/)
refused('ember-healer', {role: 'monk'}, /unit ember-healer/, () => checkTowns({...def, towns: [{...def.towns[0], units}]}, () => true, shapeOf, () => true))

// ---- A room, with nobody near ----
const {api, client, timer, db} = start(), {sceneOf, characterOf} = api.inside
const who = {name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }}
const a = client(who); let clock = 1_000_000n, ticks = 0
a.timestamp.microsSinceUnixEpoch = clock
api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
const names = ['ember', 'tide'], row = n => db.town.key.find('alpha/' + n), npc = f => db.npc.key.find(f.key), body = f => db.npcBody.key.find(f.key)
const folk = (n, kind) => [...db.folk.iter()].filter(f => f.town === 'alpha/' + n && npc(f)?.health && (!kind || f.unit === n + '-' + kind))
const whole = {worker: 3, fighter: 4, archer: 3, healer: 3}, kindOf = f => f.unit.split('-')[1]
const sites = require(out + '/check/survey.js').townsOf(Number(db.roomSeed.roomId.find('alpha')?.seed ?? 0)), site = n => sites.find(s => s.name === n).site
const inTown = (n, b) => { const {x, z, size} = site(n); return b.x > x - 41 && b.z > z - 41 && b.x < x + size + 41 && b.z < z + size + 41 }
let bodies = new Map(), mends = 0
const held = new Set(), bolts = new Set()
const watch = () => {
  const now = new Map([...db.npcBody.iter()].map(b => [b.key, b]))
  for (const [key, b] of now) {
    const was = bodies.get(key)
    if (was && !held.has(key)) assert.ok(Math.hypot(b.x - was.x, b.z - was.z) <= 4.01 && b.y - was.y <= 4.5, 'walked every step: ' + key)
  }
  bodies = now
  for (const f of db.folk.iter()) if (npc(f)) assert.ok(npc(f).health <= whole[kindOf(f)] || held.has(f.key), 'never more than they came with')
}
const run = (seconds, each) => {
  for (let i = 0; i < seconds * 20; i++) {
    clock += 50_000n; a.timestamp.microsSinceUnixEpoch = clock
    const camp = db.campClock.roomId.find('alpha'); if (camp && ++ticks % 2 === 0) { api.campTurn(timer(clock), {clock: camp}); watch(); each?.() }
    const attack = db.attackClock.roomId.find('alpha'); if (attack) api.attackTurn(timer(clock), {clock: attack})
    for (const p of db.projectile.iter()) if (p.kind === 'mend' && !bolts.has(p.id)) { bolts.add(p.id); mends++ }
    const shot = db.shotClock.roomId.find('alpha'); if (shot) api.shotTurn(timer(clock), {clock: shot})
  }
}
const until = (done, seconds, what, each) => { let s = 0; for (; s < seconds && !done(); s++) run(1, each); assert.ok(done(), what + ' within ' + seconds + ' s'); return s }

// ---- Trained at the temple, out of what is put by for soldiers ----
const temple = n => [...db.townWork.iter()].find(w => w.town === 'alpha/' + n && w.name === 'temple')
const state = (w, to) => {
  for (const r of [...db.townBlocks.iter()]) if (r.work === w.key) db.townBlocks.key.update({...r, state: r.state.replace(/./g, to)})
  db.townWork.key.update({...db.townWork.key.find(w.key), missing: to === '0' ? w.total : 0, hurt: 0, stamp: clock + 1n})
}
until(() => names.every(n => temple(n)?.finished), 5, 'both temples stand')
assert.ok(names.every(n => temple(n).total > 500), 'and are built of something')
state(temple('tide'), '0') // and one of them falls
const paid = new Map()
until(() => folk('ember', 'healer').length >= 2, 400, 'two healers', () => {
  const now = row('ember'), open = db.training.key.find(temple('ember').key)
  if (open && !paid.has(open.until)) { paid.set(open.until, open.unit); assert.equal(open.unit, 'ember-healer', 'nobody else learns there')
    assert.ok(now.warGold <= 600 - 150 && now.warWood <= 80 - 10, 'paid out of what is put by, which is 600 and 80 at most: ' + [now.warGold, now.warWood]) }
  if (temple('tide').missing > temple('tide').total / 2) assert.ok(!db.training.key.find(temple('tide').key) && !folk('tide', 'healer').length, 'nobody learns in ruins')
})
assert.ok(paid.size >= 2)
console.log('two healers after', Number(clock / 1_000_000n), 's')

// At home, everybody well: in the ward.
const ward = n => { const p = db.townPlan.key.find(temple(n).key); return JSON.parse(p.spots).find(s => s.name.includes('ward')) }
until(() => folk('ember', 'healer').every(f => Math.hypot(body(f).x - ward('ember').x, body(f).z - ward('ember').z) <= 3), 200, 'they wait in the ward')
{ // a real one: an upper floor too, and a way up
  const spots = JSON.parse(db.townPlan.key.find(temple('ember').key).spots)
  assert.ok(new Set(spots.map(s => s.y)).size >= 2, 'rooms on two floors: ' + JSON.stringify(spots))
}

// ---- A worker hurt outside is walked to and mended ----
assert.equal(mends, 0, 'nobody hurt, nobody mended')
const [patient] = folk('ember', 'worker')
db.npc.key.update({...npc(patient), health: 1})
let s = until(() => npc(patient).health === 3, 90, 'mended')
assert.ok(mends >= 1, 'by a bolt')
console.log('a worker with 1 of 3 was whole again after', s, 's')
run(5); { const was = mends; run(10); assert.equal(mends, was, 'and then they leave off') }

// One with somebody by them to look on, at the pace of whoever is near a player: the same.
{
  const from = {...db.motion.identity.find(a.sender)}, b = body(patient)
  db.motion.identity.update({...from, x: b.x, z: b.z, y: b.y}); db.npc.key.update({...npc(patient), health: 1})
  s = until(() => npc(patient).health === 3, 90, 'mended with a player there')
  db.motion.identity.update(from)
  console.log('and with a player there', s, 's')
}
// Up over the temple's roof, where nobody gets to them: they leave off, look again now and then, and see to the next.
{
  const [far, next] = folk('ember', 'fighter'), at = body(far), up = {...ward('ember'), y: site('ember').base + 30}
  held.add(far.key)
  const pin = () => { db.folk.key.update({...db.folk.key.find(far.key), nextAt: clock + 10_000_000n}); db.npcBody.key.update({...body(far), x: up.x, z: up.z, y: up.y, vy: -0.01}); db.npc.key.update({...npc(far), health: 1}) }
  let gone = 0, off = 0, looks = 0, was = new Map()
  pin(); run(60, () => { pin(); for (const f of folk('ember', 'healer')) { looks++; off += +(f.shun.includes('npc:' + far.key) && f.job !== 'mend'); gone += +(!f.job && was.get(f.key) !== ''); was.set(f.key, f.job) } })
  assert.ok(gone && gone <= 8 * was.size && off > looks / 2 && npc(far).health === 1, 'they tried now and then: ' + [gone, off, looks])
  console.log('tried', gone, 'times in a minute for one out of reach, and were elsewhere', off, 'of', looks, 'looks')
  db.npc.key.update({...npc(next), health: 1})
  until(() => npc(next).health >= 3, 90, 'the next one is mended all the same', pin)
  db.npcBody.key.update({...body(far), ...at}); db.folk.key.update({...db.folk.key.find(far.key), nextAt: clock}); db.npc.key.update({...npc(far), health: 4}); bodies.delete(far.key); held.delete(far.key)
}
// Better gear: a staff for a healer and a bow for an archer, and not the other way about.
{
  const lay = (f, item) => db.item.insert({id: 0n, roomId: 'alpha', def: item, owner: '', slot: '', scope: 'alpha', x: Math.round(body(f).x), z: Math.round(body(f).z)}).id
  const h = folk('ember', 'healer')[0], bow = folk('ember', 'archer')[0], wrong = [lay(h, 'yew'), lay(bow, 'crook')]
  const holds = f => [...db.item.iter()].filter(i => i.owner === 'npc:' + f.key).map(i => i.def)
  const none = () => { for (const id of wrong) { const i = db.item.id.find(id), by = i.owner && [...db.folk.iter()].find(f => i.owner === 'npc:' + f.key); if (by) assert.ok(kindOf(by) === (i.def === 'yew' ? 'archer' : 'healer'), i.def + ' in the hands of a ' + kindOf(by)) } }
  const right = lay(h, 'crook')
  // It stays by them as they walk, for they look about them only now and then.
  const follow = () => { none(); const i = db.item.id.find(right); if (!i.owner) db.item.id.update({...i, x: Math.round(body(h).x), z: Math.round(body(h).z)}) }
  until(() => folk('ember', 'healer').some(f => holds(f).includes('crook')), 120, 'a healer takes the better staff', follow)
  run(10, none)
  for (const id of [...wrong, right]) if (!db.item.id.find(id).owner) db.item.id.delete(id)
}

// ---- One stays, the rest go along ----
for (const [n, k] of [['ember', 3]]) until(() => folk(n, 'healer').length >= 2 && folk(n, 'fighter').length >= 2, 400, 'enough for a raid')
db.town.key.update({...row('ember'), raidAt: clock})
until(() => row('ember').raidUntil, 60, 'a raid')
run(2)
const out_ = folk('ember', 'healer').filter(f => f.raid), home = folk('ember', 'healer').filter(f => !f.raid)
assert.equal(home.length, 1, 'one healer stays'); assert.ok(out_.length, 'the rest go along')
const behind = () => {
  const with_ = folk('ember', 'healer').filter(f => f.raid), men = folk('ember').filter(f => f.raid && kindOf(f) !== 'healer')
  return Math.min(...with_.flatMap(f => men.map(o => Math.hypot(body(o).x - body(f).x, body(o).z - body(f).z))))
}
const atHome = () => { for (const f of folk('ember', 'healer')) if (!f.raid) assert.ok(inTown('ember', body(f)), 'the one at home is at home') }
// However many the rival has by now: the raid is not lost before the healers are up with it.
const onTheWay = () => { atHome(); for (const f of folk('ember')) if (f.raid && kindOf(f) !== 'healer') db.npc.key.update({...npc(f), health: whole[kindOf(f)]}) }
s = until(() => { const f = folk('ember', 'healer').find(f => f.raid); return f && inTown('tide', body(f)) && behind() < 8 }, 200, 'they come up with the soldiers at the rival\'s', onTheWay)
{ // and are of use there
  const soldier = folk('ember').filter(f => f.raid && kindOf(f) === 'fighter')[0], was = mends
  db.npc.key.update({...npc(soldier), health: 1})
  s += until(() => mends > was, 60, 'mended out there', atHome)
}
console.log('mended at the rival\'s', s, 's after they left')
db.town.key.update({...row('ember'), raidUntil: clock})
run(2); assert.ok(folk('ember', 'healer').every(f => !f.raid), 'called home with the others')

// ---- The same shot by the same intent, whoever sends it ----
// A player of ember with a staff and an ember healer, one after the other, on
// the same spot: each at somebody four cells off.
const me = () => db.player.identity.find(a.sender), at = db.motion.identity.find(a.sender), here = {x: Math.round(at.x), z: Math.round(at.z)}
const healer = folk('ember', 'healer')[0], friend = folk('ember', 'worker')[0], foe = folk('tide', 'worker')[0], stranger = folk('ember', 'fighter')[0]
const cast = [healer, friend, foe, stranger]
for (const f of [...db.folk.iter()]) if (!cast.some(c => c.key === f.key)) db.npc.key.update({...npc(f), health: 0})
for (const f of cast) held.add(f.key)
const staff = db.item.insert({id: 0n, roomId: 'alpha', def: 'staff', owner: '', slot: '', scope: 'alpha', ...here}).id
api.pickUp(a, {itemId: staff}); api.moveItem(a, {itemId: staff, to: 'kit0.mainHand'}); api.setDrawn(a, {drawn: true})
const place = (f, x, z, health) => {
  db.npcBody.key.update({...body(f), x, z, y: 0, vy: 0, crouch: false, grip: 0}); db.npc.key.update({...npc(f), x, z, health})
}
const settle = seconds => { // shots only, nobody minds their own business
  for (let i = 0; i < seconds * 20; i++) {
    clock += 50_000n; a.timestamp.microsSinceUnixEpoch = clock
    const shot = db.shotClock.roomId.find('alpha'); if (shot) api.shotTurn(timer(clock), {clock: shot})
  }
}
const side = (key, faction) => { db.allegiance.key.delete(key); if (faction) db.allegiance.insert({key, roomId: 'alpha', faction}) }
const player = 'player:' + a.sender.toHexString()
const UP = 4, aim = {ax: 0, ay: -100, az: 995}
const byPlayer = () => api.shootIntent(a, {sequence: me().actionSeq + 1, ...aim})
const byHealer = () => { place(healer, here.x, here.z, 3); api.inside.perform(a, characterOf(a, 'npc:' + healer.key), {act: 'shoot', ...aim}, sceneOf(a, 'alpha', true)) }
/** What a shot north does to these, {who, health, faction}, in a row from UP on. */
const effect = (shoot, row_) => {
  for (const f of cast) place(f, here.x + 40, here.z + 40, 3)
  row_.forEach(({f, health, faction}, i) => { place(f, here.x, here.z + UP + i, health); side('npc:' + f.key, faction) })
  settle(3); const had = db.projectile.count(); shoot()
  assert.equal(db.projectile.count(), had + 1, 'a shot'); settle(3)
  return row_.map(({f}) => npc(f).health)
}
const results = {}
for (const [name, shoot] of [['player', byPlayer], ['npc', byHealer]]) {
  side(player, 'ember'); side('npc:' + healer.key, 'ember')
  results[name] = {
    hurt: effect(shoot, [{f: friend, health: 1, faction: 'ember'}]),
    whole: effect(shoot, [{f: friend, health: 2, faction: 'ember'}]),
    well: effect(shoot, [{f: friend, health: 3, faction: 'ember'}]),
    dead: effect(shoot, [{f: friend, health: 0, faction: 'ember'}]),
    // Past a foe, one of nobody's and a friend with nothing wrong, to the hurt one behind them.
    past: effect(shoot, [{f: foe, health: 1, faction: 'tide'}, {f: stranger, health: 1, faction: ''}, {f: friend, health: 2, faction: 'ember'}]),
    // One shot, one friend.
    first: effect(shoot, [{f: friend, health: 1, faction: 'ember'}, {f: stranger, health: 1, faction: 'ember'}]),
  }
}
assert.deepEqual(results.player, {hurt: [3], whole: [3], well: [3], dead: [0], past: [1, 1, 3], first: [3, 1]})
assert.deepEqual(results.npc, results.player, 'an NPC\'s is no other')
side(player, '')
assert.deepEqual(effect(byPlayer, [{f: friend, health: 1, faction: 'ember'}]), [1], 'somebody of no faction mends no NPC')
side(player, 'ember')
{ // Nor through a wall: from one side of the hall's to the other.
  const {world} = sceneOf(a, 'alpha', true), base = site('ember').base, y = base + 1.5, {x, z, size} = site('ember')
  let found
  for (let i = x; i < x + size && !found; i++) for (let k = z; k < z + size && !found; k++)
    if (!world.solid(i, y, k - 2) && !world.solid(i, y, k + 2) && world.solid(i, y, k) && !world.solid(i, y, k - 1) && !world.solid(i, y, k + 1)) found = {x: i, z: k}
  assert.ok(found, 'a wall one block thick')
  for (const gap of [0, 1]) { // and the same shot with nothing between them
    const by = gap ? {...here, y: 0} : {x: found.x, z: found.z - 2, y: base}
    place(friend, by.x, by.z + UP, 1); side('npc:' + friend.key, 'ember'); place(healer, by.x, by.z, 3); settle(3)
    for (const f of [friend, healer]) db.npcBody.key.update({...body(f), y: by.y})
    api.inside.perform(a, characterOf(a, 'npc:' + healer.key), {act: 'shoot', ...aim}, sceneOf(a, 'alpha', true)); settle(3)
    assert.equal(npc(friend).health, gap ? 3 : 1, gap ? 'in the open' : 'through a wall')
  }
}
for (const f of cast) place(f, here.x + 40, here.z + 40, 3)

// A hurt player of a faction is one of its people like any other.
db.player.identity.update({...me(), health: 5}); place(healer, here.x, here.z - UP, 3)
api.inside.perform(a, characterOf(a, 'npc:' + healer.key), {act: 'shoot', ...aim}, sceneOf(a, 'alpha', true)); settle(3)
assert.equal(me().health, 7, 'a player of theirs is mended')
db.player.identity.update({...me(), health: 20})
settle(60); assert.deepEqual([db.projectile.count(), db.balm.count()], [0, 0], 'and nothing is left of any of them')
console.log('PASS healers are trained at the temple and paid for, wait in its ward, walk to the hurt and mend them, go along with a raid but for one, and a player mends by the same shot')
