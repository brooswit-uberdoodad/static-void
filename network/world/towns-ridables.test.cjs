// What a town rides (towns.ts rides, townsfolk.ts What they ride): a stable
// makes beasts and a works makes engines, each paid for once and standing in
// its place with nobody up before anybody is taken on for it; one job for each
// that stands there; their keepers fetch them for a raid, bring them back, and
// fetch them again when thrown; one that is lost is paid for again; one a player
// rides off is not anybody's to be taken on for; what is nobody's stays, whatever
// is built or made there; and one out of reach stays its living rider's.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-ridables.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-ridables-'))
const STEED = {gold: 230, wood: 20}, ENGINE = {gold: 310, wood: 90}
const kinds = {steed: {pace: 1.5, seat: 1.4, tall: 2.4, health: 8, rider: 75, skittish: true, regard: 10},
  engine: {pace: 0.75, seat: 1.2, tall: 2.8, health: 20, rider: 5, weapon: 'lobber', braced: true}}
const {towns: def} = require('./fixtures/towns.cjs')(out, pack => {
  const t = pack.towns
  pack.ridables = {kinds}
  t.buildings.stable = {structure: 'farm', needs: ['farm']}
  t.buildings.works = {structure: 'farm', needs: ['farm']}
  t.order = ['hall', 'farm', 'barracks', 'stable', 'works', 'farm']
  t.start = {gold: 3000, wood: 3000, built: 7, workers: 6}
  t.workers = 6; t.raid = {size: 3, first: 3600, for: 400}
  t.towns[0].units = [t.towns[0].units[0],
    {creature: 'ember-rider', role: 'soldier', at: 'stable', cost: {gold: 70, wood: 10}, seconds: 8, equipment: 'sword', gear: [{'kit0.mainHand': 'sword'}], health: 6, rest: 0.6, places: 2,
      rides: {ridable: 'steed', cost: STEED, seconds: 20}},
    {creature: 'ember-pilot', role: 'soldier', at: 'works', cost: {gold: 90, wood: 10}, seconds: 8, equipment: 'sword', gear: [{'kit0.mainHand': 'sword'}], health: 5, rest: 1, places: 1,
      rides: {ridable: 'engine', cost: ENGINE, seconds: 30}}]
  t.towns[1].units = [t.towns[1].units[0]]
}, source => source.replace("  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n  lobber: {hand:'two', equipment:'lobber'},")
  .replace("  if (player.equipment === 'bow')", "  if (player.equipment === 'lobber') return {speed:14, range:18, gravity:10, damage:2, kind:'stone', cooldownMicros:3_000_000n, windupMicros:900_000n, burst:{radius:1.8, damage:1}};\n  if (player.equipment === 'bow')")
  + '\nexport const breaks = {stone:{blows:2, burst:1}};')
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns', 'ridables'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const {checkTowns} = require(out + '/check/towns.js'), {shapeOf} = require(out + '/check/survey.js')

// ---- The data ----
const rider = def.towns[0].units[1], bad = (change, why, known = kinds) => assert.throws(() => checkTowns({...def,
  towns: def.towns.map((t, i) => i ? t : {...t, units: t.units.map(u => u === rider ? {...u, ...change} : u)})}, () => true, shapeOf, () => true, undefined, known), why)
checkTowns(def, () => true, shapeOf, () => true, undefined, kinds)
bad({}, /ridable|rides/, {}); bad({places: undefined}, /places/); bad({role: 'guard'}, /ride|soldier/)
for (const change of [{cost: {gold: -1}}, {seconds: -1}, {seconds: 4000}, {room: 'cellar'}, {ridable: 'cart'}]) bad({rides: {...rider.rides, ...change}}, /ember-rider/)

// ---- A room, with nobody near ----
const {api, client, timer, db} = require('./test-module.cjs')(out)
const who = {name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }}
const a = client(who); let clock = 1_000_000n, ticks = 0
a.timestamp.microsSinceUnixEpoch = clock
api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
const TOWN = 'alpha/ember', row = () => db.town.key.find(TOWN), npc = f => db.npc.key.find(f.key), body = f => db.npcBody.key.find(f.key)
const folk = kind => [...db.folk.iter()].filter(f => f.town === TOWN && npc(f)?.health && f.unit === 'ember-' + kind)
const works = (n, name) => [...db.townWork.iter()].filter(w => w.town === 'alpha/' + n && (!name || w.name === name))
const all = kind => [...db.ridable.iter()].filter(r => r.kind === kind && r.health && r.home.startsWith(TOWN + '/'))
const idle = kind => all(kind).filter(r => r.parked && !r.rider)
const on = f => db.riding.key.find('npc:' + f.key)?.on, keeps = f => [...db.ridable.iter()].filter(r => r.health && r.keeper === 'npc:' + f.key)
const kindOf = {'ember-rider': 'steed', 'ember-pilot': 'engine'}
// What a town had and has, and everything that is begun: each comes to its price, once.
const made = [], hired = [], stones = [], seen = new Map(); let bodies = new Map(), ups = new Map(), fastest = 0, still = Infinity
function look() {
  for (const r of db.training.iter()) { const id = r.key + '@' + r.unit; if (!seen.has(id) || seen.get(id) < r.until - 3_000_000n) { if (r.unit.startsWith('ride:')) made.push(r.unit.slice(5)); else if (kindOf[r.unit]) hired.push(r.unit) } seen.set(id, r.until) }
  const riders = new Map()
  for (const r of db.riding.iter()) { const b = db.ridable.key.find(r.on); assert.equal(b?.rider, r.key, 'one seat, both ways'); assert.ok(!riders.has(r.on)); riders.set(r.on, r.key) }
  for (const kind of ['steed', 'engine']) for (const w of works('ember')) {
    const here = all(kind).filter(r => r.home === w.key), most = kind === 'steed' ? 2 : 1
    assert.ok(here.length + [...db.training.iter()].filter(r => r.key === w.key + 'ride:').length <= most, 'never more than there are places for')
    for (const p of here) for (const q of here) if (p !== q && p.parked && q.parked) assert.ok(Math.hypot(p.spotX - q.spotX, p.spotZ - q.spotZ) >= 1.5, 'each in a place of its own')
  }
  for (const unit in kindOf) {
    const own = folk(unit.split('-')[1]); for (const f of own) assert.ok(keeps(f).length <= 1, 'one each')
    assert.ok(own.length <= (unit === 'ember-rider' ? 2 : 1), 'one for each place, no more')
  }
  const now = new Map([...db.npcBody.iter()].map(b => [b.key, b]))
  for (const [key, b] of now) { const was = bodies.get(key); if (!was) continue
    const d = Math.hypot(b.x - was.x, b.z - was.z), up = db.riding.key.find('npc:' + key), kind = up && db.ridable.key.find(up.on)?.kind
    if (ups.get(key) !== up?.on) { ups.set(key, up?.on); assert.ok(d <= 9, 'up or down within reach'); continue }
    // A fifth more in the one second in which whoever is by leaves them or comes near (townsfolk.ts act).
    assert.ok(d <= (kind === 'steed' ? 7.21 : 4.81), key + ' walked every step: ' + d + ' ' + kind)
    if (kind === 'steed') fastest = Math.max(fastest, d) }
  bodies = now
}
const run = (seconds, each) => {
  for (let i = 0; i < seconds * 20; i++) {
    clock += 50_000n; a.timestamp.microsSinceUnixEpoch = clock
    const camp = db.campClock.roomId.find('alpha')
    if (camp && ++ticks % 2 === 0) { api.campTurn(timer(clock), {clock: camp}); if (ticks % 20 === 0) look(); each?.() }
    for (const p of db.projectile.iter()) if (p.kind === 'stone' && !stones.some(o => o.id === p.id)) stones.push({...p, by: db.shotBy.id.find(p.id)?.who})
    const attack = db.attackClock.roomId.find('alpha'); if (attack) api.attackTurn(timer(clock), {clock: attack})
    const shot = db.shotClock.roomId.find('alpha'); if (shot) api.shotTurn(timer(clock), {clock: shot})
  }
}
const until = (done, seconds, what, each) => { let s = 0; for (; s < seconds && !done(); s++) run(1, each); assert.ok(done(), what + ' within ' + seconds + ' s'); return s }

// The top of a building, where nobody gets on foot, and a block out of a wall of one that somebody can stand in.
const survey = require(out + '/check/survey.js'), {unpackBlocks} = require(out + '/check/masonry.js')
const cubes = key => unpackBlocks(db.townPlan.key.find(key).blocks)
const roof = (minX, maxX, minZ, maxZ) => {
  const key = works('ember', 'hall')[0].key, all = cubes(key), high = Math.max(...all.map(b => b.y)), b = all.find(b => b.y === high)
  return {x: b.x, z: b.z, y: high + 1}
}
function breach() {
  const {inside} = api, ctx = {...timer(clock), timestamp: {microsSinceUnixEpoch: clock}}, {key: work} = works('ember', 'stable')[0], all_ = cubes(work)
  const y = all('steed')[0].y, f = folk('worker')[0], low = all_.map((b, i) => ({...b, i})).filter(b => b.y > y - 0.5 && b.y < y + 1.5 && all_.some(o => o.x === b.x && o.z === b.z && o.y === b.y + 1))
  const b = low.find(b => low.filter(o => o.x === b.x && o.z === b.z).length)
  for (const o of low.filter(o => o.x === b.x && o.z === b.z)) {
    db.npcBody.key.update({...body(f), x: b.x + 1.5, z: b.z, y, vy: 0, grip: 0, readyAt: 0n, downUntil: 0n})
    inside.perform(ctx, inside.characterOf(ctx, 'npc:' + f.key), {act: 'work', task: {on: 'block', work, block: o.i, clear: true}}, inside.sceneOf(ctx, 'alpha', true))
  }
  assert.ok(db.townWork.key.find(work).missing, 'there is a hole')
  bodies.delete(f.key) // put there by the test, not walked
  return {work, x: b.x, z: b.z, y}
}

// ---- Made first, then people for them ----
const first = {}
until(() => first['ember-rider'] && first['ember-pilot'], 900, 'both are begun', () => {
  for (const r of db.training.iter()) if (kindOf[r.unit] && !first[r.unit]) {
    first[r.unit] = idle(kindOf[r.unit]).length
    assert.ok(first[r.unit] >= 1, 'one stood there, paid for and with nobody up, before anybody was taken on: ' + r.unit)
    assert.equal(folk(r.unit.split('-')[1]).length, 0)
  }
})
until(() => folk('rider').length === 2 && folk('pilot').length === 1 && [...folk('rider'), ...folk('pilot')].every(f => keeps(f).length === 1), 900, 'two riders and a pilot, each with one of their own')
run(60)
assert.deepEqual([made.filter(k => k === 'steed').length, made.filter(k => k === 'engine').length], [2, 1], 'made and paid once each: ' + made)
for (const kind of ['steed', 'engine']) for (const r of all(kind)) assert.ok(r.parked && !r.rider && r.faction === 'ember', 'they stay in their places while there is nothing to do')
console.log('made', made.join(' '), '; taken on', hired.join(' '), 'after', Number(clock / 1_000_000n), 's; places', all('steed').concat(all('engine')).map(r => r.kind + ' ' + r.spotX + ',' + r.spotZ).join('; '))

// ---- Out on a raid: they fetch them, the engine shells, and they bring them back ----
until(() => works('tide').some(w => w.name === 'farm' && w.finished), 600, 'the rival has something to shell')
db.town.key.update({...row(), raidAt: clock, raidUntil: 0n})
let s = until(() => [...folk('rider'), ...folk('pilot')].every(f => f.raid && on(f)), 120, 'all three are up')
console.log('all up', s, 's after the call')
s = until(() => stones.length, 400, 'the first stone')
const pilot = folk('pilot')[0]
assert.equal(stones[0].by, 'npc:' + pilot.key, 'the pilot let it go'); assert.equal(on(pilot), keeps(pilot)[0].key)
until(() => works('tide').some(w => w.name !== 'road' && w.finished && w.missing), 300, 'a building of theirs has a hole in it')
assert.ok(fastest > 4.5 && fastest <= 7.21, 'as fast as what they are on: ' + fastest)
assert.ok(works('ember').every(w => !w.finished || !w.missing), 'and none of their own')
console.log('first stone', s, 's later,', stones.length, 'before a hole; fastest second', fastest.toFixed(2))

// ---- Thrown: it stays theirs, and they are up again ----
{
  const f = folk('pilot')[0], own = keeps(f)[0]
  const b = body(f)
  db.ridable.key.update({...own, rider: '', parked: false, x: b.x, z: b.z, y: b.y, vy: 0}); db.riding.key.delete('npc:' + f.key)
  until(() => on(f) === own.key, 30, 'back up when nobody is by'); assert.equal(keeps(f).length, 1)
}
db.town.key.update({...row(), raidUntil: clock, raidAt: clock + 9_000_000_000_000n})
s = until(() => all('steed').every(r => r.parked) && all('engine').every(r => r.parked) && [...folk('rider'), ...folk('pilot')].every(f => !on(f)), 400, 'home, and each back in its place')
assert.ok(all('steed').concat(all('engine')).every(r => Math.hypot(r.x - r.spotX, r.z - r.spotZ) <= 1.5 && works('ember').find(w => w.key === r.home)))
console.log('back in their places after', s, 's; left:', folk('rider').length, 'riders', folk('pilot').length, 'pilots', all('steed').length, 'steeds', all('engine').length, 'engines')

// What was breached is built up again by the rival's own people, and paid for.
s = until(() => works('tide').every(w => !w.finished || !w.missing), 600, 'their walls whole again')
console.log('mended after', s, 's more')

// ---- Lost: paid for again; ridden off by a player: nobody is taken on for it ----
until(() => folk('rider').length === 2 && folk('pilot').length === 1 && all('steed').length === 2 && all('engine').length === 1, 900, 'whole again')
run(20)
const gold = () => ({...row()}), had = made.length, took = hired.length
{
  const lost = all('engine')[0], f = folk('pilot')[0]
  db.ridable.key.update({...lost, health: 0, keeper: '', parked: false})
  until(() => made.length === had + 1, 120, 'another is begun'); assert.equal(made.at(-1), 'engine')
  until(() => keeps(f).length === 1, 200, 'and it is the same pilot\'s'); assert.notEqual(keeps(f)[0].key, lost.key)
  assert.equal(hired.length, took, 'nobody else was taken on for it')
}
{
  // One rider falls at home: their beast is lost with them, though it stands in its place, and wanders off.
  // Another is paid for, and one is taken on for that.
  const f = folk('rider')[0], own = keeps(f)[0], count = made.length
  assert.ok(own.parked)
  db.npc.key.update({...npc(f), health: 0})
  until(() => !db.ridable.key.find(own.key)?.keeper, 30, 'nobody keeps it any more')
  const lost = db.ridable.key.find(own.key)
  assert.deepEqual([lost.faction, lost.home, lost.parked], ['', '', false], 'and it is no longer the town\'s')
  assert.equal(hired.length, took, 'nobody is taken on for it')
  until(() => made.length === count + 1, 200, 'another is begun'); assert.equal(made.at(-1), 'steed')
  until(() => idle('steed').some(r => !r.keeper), 200, 'it stands there')
  // A player the town thinks well of takes it, as when they get up on it (ridables.test.cjs): one more is made.
  const next = idle('steed').find(r => !r.keeper)
  db.ridable.key.update({...next, parked: false, home: '', faction: '', keeper: 'player:c0ffeeA'})
  until(() => made.length === count + 2, 200, 'then another is made in its stead')
  until(() => folk('rider').length === 2 && folk('rider').every(f => keeps(f).length === 1), 600, 'and in the end each has one again')
  assert.ok(db.ridable.key.find(next.key), 'the player still has theirs')
  assert.equal(made.length, count + 2, 'and no more than one was made for each')
}
const free = r => assert.deepEqual([r?.health > 0, r?.rider, r?.keeper, r?.faction, r?.home, r?.parked], [true, '', '', '', '', false], 'nobody\'s, and there for anybody')
{
  // The pilot falls: their engine stays where it stood, for anybody, also once the next one, paid for, is ready. That
  // one has a place of its own beside it, and the town counts one.
  const f = folk('pilot')[0], own = keeps(f)[0], count = made.length
  assert.ok(own.parked)
  db.npc.key.update({...npc(f), health: 0})
  until(() => made.length === count + 1, 200, 'another is begun'); assert.equal(made.at(-1), 'engine')
  until(() => all('engine').length === 1, 200, 'the new one is ready')
  const next = all('engine')[0], left = db.ridable.key.find(own.key)
  assert.notEqual(next.key, own.key); free(left); assert.deepEqual([left.x, left.z], [own.x, own.z], 'an engine goes nowhere by itself')
  assert.ok(Math.hypot(next.x - left.x, next.z - left.z) >= 1.5, 'each with room of its own')
  until(() => folk('pilot').length === 1 && keeps(folk('pilot')[0]).length === 1, 600, 'and somebody is taken on for it')
  assert.equal(keeps(folk('pilot')[0])[0].key, next.key, 'for the town\'s, not for the one nobody has')
  run(120); assert.equal(made.length, count + 1, 'paid for once'); free(db.ridable.key.find(own.key))
  // Anybody may get up on the old one, whatever the town thinks of them, and only its pilot on the new one (ridables.test.cjs gets on them).
  const {refusal} = require(out + '/check/ridables.js'), stranger = {key: 'player:c0ffeeA', player: true, faction: '', regard: 0}
  assert.deepEqual([own.key, next.key].map(key => refusal(kinds.engine, db.ridable.key.find(key), stranger)), [undefined, 'locked'])
  console.log('the lost engine at', left.x + ',' + left.z, 'stays, the next at', next.x + ',' + next.z)
}
{
  // An engine nobody has stands in the stable, right where the town's own steed did, and a loose steed beside it: neither goes for the town's next one.
  const f = folk('rider')[0], own = keeps(f)[0], spot = {x: own.spotX, z: own.spotZ, y: own.y}, home = own.home, count = made.length
  const stray = {...own, key: 'alpha/stray', home: '', faction: '', keeper: '', parked: false, health: 5, kind: 'engine', ...spot, spotX: spot.x, spotZ: spot.z}
  db.ridable.key.update({...own, health: 0, keeper: '', parked: false})
  db.ridable.insert(stray); db.ridable.insert({...stray, key: 'alpha/loose', kind: 'steed', health: 6, z: spot.z + 1, spotZ: spot.z + 1})
  until(() => made.length === count + 1, 200, 'the lost one is made again')
  until(() => keeps(f).length === 1, 300, 'and theirs')
  const next = keeps(f)[0]
  assert.equal(next.home, home); assert.ok(Math.hypot(next.spotX - spot.x, next.spotZ - spot.z) >= 1.5, 'off the one that strayed in')
  free(db.ridable.key.find('alpha/stray')); free(db.ridable.key.find('alpha/loose')); assert.deepEqual(['stray', 'loose'].map(k => db.ridable.key.find('alpha/' + k).health), [5, 6], 'both as they were'); assert.equal(made.length, count + 1)
}
{
  // Out of reach is not lost. Away from home, thrown, and it is up on a roof: nobody else may have it, the town makes no
  // other, and its rider goes on on foot; once there is a way, they are up again.
  const {minX, maxX, minZ, maxZ} = db.townSite.key.find(works('ember', 'hall')[0].key)
  db.town.key.update({...row(), raidAt: clock, raidUntil: 0n})
  until(() => [...folk('rider'), ...folk('pilot')].every(f => f.raid && on(f)), 200, 'all up once more')
  run(20)
  const f = folk('rider').find(f => on(f)), own = keeps(f)[0], count = made.length, others = all('steed').filter(r => r.key !== own.key), was = body(f), top = roof(minX, maxX, minZ, maxZ)
  db.riding.key.delete('npc:' + f.key)
  const put = at => db.ridable.key.update({...db.ridable.key.find(own.key), rider: '', parked: false, vy: 0, ...at})
  put(top)
  let walked = 0, last = {...was}
  for (let i = 0; i < 150; i++) {
    run(1); const r = db.ridable.key.find(own.key), b = body(f)
    assert.ok(npc(f)?.health, 'still with us')
    assert.deepEqual([r.keeper, r.faction, r.rider, r.health], ['npc:' + f.key, 'ember', '', own.health], 'theirs after ' + i + ' s, though there is no way to it')
    walked += Math.hypot(b.x - last.x, b.z - last.z); last = b
    db.ridable.key.update({...r, ...top, vy: 0})
  }
  assert.ok(all('steed').some(r => r.key === own.key), 'the town still counts it')
  assert.ok(made.slice(count).filter(k => k === 'steed').length <= others.filter(o => !all('steed').some(r => r.key === o.key)).length, 'and makes no other for it')
  assert.ok(walked > 5, 'they went on on foot: ' + walked)
  const b = body(f); put({x: b.x, z: b.z, y: b.y})
  until(() => on(f) === own.key, 60, 'up again once there is a way')
  db.town.key.update({...row(), raidUntil: clock, raidAt: clock + 9_000_000_000_000n})
  until(() => all('steed').every(r => r.parked) && all('engine').every(r => r.parked), 600, 'and all of them home')
  console.log('out of reach for 150 s and still theirs; went', walked.toFixed(0), 'on foot')
}
{
  // An engine that nobody has stands in a breach of one of the town's own walls: it is pushed off, and the wall mended.
  const wall = breach(), old = {...all('engine')[0], key: 'alpha/old', home: '', faction: '', keeper: '', parked: false, x: wall.x, z: wall.z, y: wall.y, spotX: wall.x, spotZ: wall.z}
  db.ridable.insert(old)
  s = until(() => !db.townWork.key.find(wall.work).missing, 240, 'the wall whole again')
  const now = db.ridable.key.find('alpha/old')
  free(now); assert.equal(now.health, old.health); assert.ok(Math.hypot(now.x - wall.x, now.z - wall.z) > 0.7, 'pushed aside, and still there')
  console.log('pushed', Math.hypot(now.x - wall.x, now.z - wall.z).toFixed(2), 'off the breach, mended after', s, 's')
}
console.log('PASS towns make what they ride')
