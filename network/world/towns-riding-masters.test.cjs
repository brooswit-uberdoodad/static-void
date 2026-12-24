// Masters of those who ride, and of those who go along with them (steps.ts, towns.ts mastered, townsfolk.ts What they ride):
// a master of riders or of pilots keeps what they rode before, which has one of the places there are for such, and nothing is
// made or paid for them; nobody goes along with less for it. Every tick the books of both towns are done (fixtures/homes.cjs).
//   data     A master names nothing to ride, and rides what those of the job do.
//   saved    A room saved before there were such masters goes on with everybody, and with everything they ride, each their own.
//   rider    One of two goes for it, on foot, and comes back to the very same beast. No third is made, nor anybody taken on.
//   raid     Out on a raid they ride that one.
//   pilot    The only one may be the master too. Once they fall one engine is made and one pilot taken on, each paid for once.
//   escort   The only one may be, and as it rides nothing another is taken on.
//   up       Somebody on the way who is up on theirs puts it back first. Whose own is lost on the way is the master all the
//            same, and has another made for them.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-riding-masters.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const ROOM = 'alpha', T = ROOM + '/ember'
const kinds = {steed: {pace: 1.5, seat: 1.4, tall: 2.4, health: 8, rider: 75, skittish: true, regard: 10}, engine: {pace: 0.75, seat: 1.2, tall: 2.8, health: 20, rider: 5, weapon: 'lobber', braced: true}}
const ruled = s => s.replace("  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n  lobber: {hand:'two', equipment:'lobber'},")
  .replace("  if (player.equipment === 'bow')", "  if (player.equipment === 'lobber') return {speed:14, range:18, gravity:10, damage:2, kind:'stone', cooldownMicros:3_000_000n, windupMicros:900_000n, burst:{radius:1.8, damage:1}};\n  if (player.equipment === 'bow')")
  + '\nexport const breaks = {stone:{blows:2, burst:1}};'
const GEAR = {rider: 'pike', pilot: 'battleaxe', escort: 'scythe'}
const staged = masters => homes({metal: 600, stations: true, ruled, change: p => {
  const t = p.towns; p.ridables = {kinds}
  t.tilesets.town.tiles.find(o => o.room === 'granary').stations = [{kind: 'master', x: 2, z: 4}, {kind: 'master', x: 2, z: 3}, {kind: 'post', x: 3, z: 2}]
  t.buildings.stable = {structure: 'farm', needs: ['farm']}; t.buildings.works = {structure: 'farm', needs: ['farm']}
  // Forged where no town has a building: the only pieces there are come from this test.
  t.buildings.forge = {structure: 'farm', recipes: Object.values(GEAR).map(name => ({name, from: {metal: 10}, items: {[name]: 1}, seconds: 10, station: ['post']}))}
  t.buildings.hall.jobs = {'tide-militia': 2}
  t.order = ['hall', 'farm', 'barracks', 'house', 'stable', 'works', 'farm', 'house']
  Object.assign(t.start, {gold: 6000, wood: 4000, food: 900, built: 8}); t.folk.start = 12; t.raid = {size: 3, first: 36_000, for: 500}
  const job = (role, at, more) => ({creature: 'ember-' + role, role, at, station: ['post'], cost: {gold: 70, metal: 10}, seconds: 8, equipment: 'sword', health: 6, rest: 0.6, ...more})
  const jobs = [job('rider', 'stable', {places: 2, rides: {ridable: 'steed', cost: {gold: 100, wood: 20}, seconds: 20}}), job('pilot', 'works', {places: 1, rides: {ridable: 'engine', cost: {gold: 150, wood: 60, metal: 30}, seconds: 30}}), job('escort', 'works', {places: 1})]
  t.towns[0].units = [...t.towns[0].units.slice(0, 2), ...jobs, ...masters ? jobs.map(({places, rides, ...of}) => ({...of, creature: of.creature + '-master', master: of.creature, from: [of.creature], kit: [{'kit0.mainHand': GEAR[of.role]}],
    station: ['master'], cost: {gold: 60, metal: 10}, seconds: 6, health: 9})) : []]
  t.towns[1].units = t.towns[1].units.slice(0, 3)
}})

// ---- data ----
const old = staged(false), now = staged(true); old.check(old.towns); now.check(now.towns)
{
  const wrong = (kind, but, why) => { const d = structuredClone(now.towns); Object.assign(d.towns[0].units.find(u => u.creature === 'ember-' + kind), but); assert.throws(() => now.check(d), why, kind) }
  const units = now.towns.towns[0].units, unit = c => units.find(u => u.creature === 'ember-' + c), played = now.load('towns').mastered(now.towns).towns[0].units
  wrong('rider-master', {rides: unit('rider').rides}, /names no rides/); wrong('rider', {rides: undefined}, /rides must name/); wrong('escort', {places: undefined}, /places/); wrong('escort-master', {from: ['ember-rider'], master: 'ember-rider'}, /master/)
  for (const u of played) assert.deepEqual(u.rides, unit(u.creature.slice(6).replace('-master', '')).rides, u.creature)
}

// ---- saved ----
const all = (w, kind) => w.people('ember').filter(f => f.unit === 'ember-' + kind), herd = w => [...w.db.ridable.iter()].filter(r => r.health && r.home.startsWith(T + '/')), keeps = (w, key) => herd(w).filter(r => r.keeper === 'npc:' + key)
const before = old.open(ROOM)
before.until('two riders, a pilot and an escort, those who ride with one each', 1500, () => all(before, 'rider').length === 2 && all(before, 'pilot').length === 1 && all(before, 'escort').length === 1 && [...all(before, 'rider'), ...all(before, 'pilot')].every(f => keeps(before, f.key).length === 1), before.books)
before.run(30, before.books); assert.deepEqual(before.ledger.made, {steed: 2, engine: 1})
const kept = before.people('ember').map(f => [f.key, f.unit]), had = herd(before).map(r => [r.key, r.keeper, r.home]), w = now.open(ROOM, {from: before}), {db} = w
const of = kind => all(w, kind), rowOf = key => db.folk.key.find(key), bodyOf = key => db.npcBody.key.find(key), on = key => db.riding.key.find('npc:' + key)?.on, work = name => w.works('ember', name)[0].key, MOST = {steed: 2, engine: 1}
const hired = new Set(), made = kind => w.ledger.made[kind] ?? 0, going = kind => [...db.hiring.iter()].filter(r => r.town === T && r.unit === 'ember-' + kind + '-master')
/** Every tick: the books; one of each master at most; no more to ride than there are places; one each. */
const look = () => {
  w.books(); for (const h of db.hiring.iter()) if (h.until && h.town === T && !h.unit.endsWith('-master')) hired.add(h.key + ' ' + h.unit)
  for (const kind of Object.keys(GEAR)) assert.ok(new Set([...of(kind + '-master'), ...going(kind)].map(o => o.key)).size <= 1, 'one master ' + kind)
  for (const kind in MOST) assert.ok(herd(w).filter(r => r.kind === kind).length + [...db.training.iter()].filter(t => t.town === T && t.unit === 'ride:' + kind).length <= MOST[kind], 'no more ' + kind + 's than places')
  for (const [job, most] of [['rider', 2], ['pilot', 1]]) assert.ok(of(job).length + of(job + '-master').length <= most, 'no more of them than there is for them to ride: ' + job)
  for (const f of w.people('ember')) assert.ok(keeps(w, f.key).length <= 1, 'one each')
}
w.run(40, look)
assert.deepEqual(kept.filter(([key, unit]) => rowOf(key)?.unit !== unit && !unit.endsWith('-folk')), [], 'everybody goes on as what they were')
assert.deepEqual(herd(w).map(r => [r.key, r.keeper, r.home]), had, 'and with their own'); assert.deepEqual([made('steed'), made('engine'), hired.size], [0, 0, 0])

const forge = (kind, name) => w.holdings.made(w.host, ROOM, T, GEAR[kind], work(name))
const sets = (kind, name) => { const id = forge(kind, name); w.until('one sets out to be master ' + kind, 120, () => going(kind).length === 1, look); const {key} = going(kind)[0]; assert.ok(!on(key), 'on foot'); return {id, key} }
const becomes = (kind, name, {id, key}) => {
  let seen; w.until('and becomes it', 300, () => { const h = db.hiring.key.find(key); if (h?.until) { assert.ok(!on(key), 'nobody learns it from up there'); seen = db.station.key.find(key) } return !h }, look)
  assert.equal(rowOf(key).unit, 'ember-' + kind + '-master'); assert.deepEqual([seen.kind, seen.work], ['master', work(name)])
  assert.deepEqual([...db.item.iter()].filter(i => i.owner === 'npc:' + key).map(i => [i.id, i.slot]), [[id, 'kit0.mainHand']], 'in the very gear that was made for it')
}

// ---- rider ----
const rider = (() => {
  const go = sets('rider', 'stable'), own = keeps(w, go.key)[0]; becomes('rider', 'stable', go); w.run(150, look)
  assert.equal(keeps(w, go.key)[0].key, own.key, 'the same one as ever'); assert.deepEqual([made('steed'), hired.size, of('rider').length, of('rider-master').length], [0, 0, 1, 1]); return {...go, own: own.key}
})()

// ---- pilot ----
{
  const go = sets('pilot', 'works'), own = keeps(w, go.key)[0]; becomes('pilot', 'works', go); w.run(150, look)
  assert.equal(keeps(w, go.key)[0].key, own.key); assert.deepEqual([made('engine'), hired.size, of('pilot').length, of('pilot-master').length], [0, 0, 0, 1])

  // ---- raid ----
  db.town.key.update({...w.town('ember'), raidAt: w.clock, raidUntil: 0n}); const up = new Set()
  w.until('both masters are up on their own', 180, () => { for (const o of [{key: go.key, own: own.key}, rider]) if (on(o.key)) { assert.equal(on(o.key), o.own); up.add(o.key) } return up.size === 2 }, look)
  w.lose(() => db.town.key.update({...w.town('ember'), raidUntil: w.clock, raidAt: w.clock + 72_000_000_000n})); w.until('home, and everything back in its place', 600, () => herd(w).every(r => r.parked && !r.rider), look)

  // They fall: what they rode is anybody's (towns-ridables.test.cjs), so another is made, and then somebody taken on for it.
  hired.clear(); const count = made('engine'); w.kill(go); w.until('another pilot, on another engine', 900, () => of('pilot').length === 1 && keeps(w, of('pilot')[0].key).length === 1, look); w.run(60, look)
  assert.equal(made('engine'), count + 1, 'one was made'); assert.equal([...hired].filter(h => h.endsWith('-pilot')).length, 1, 'and one taken on'); assert.equal(of('pilot-master').length, 0, 'nobody is the master without its gear')
}

// ---- escort ----
{
  hired.clear(); const was = of('escort').map(f => f.key), go = sets('escort', 'works'); assert.deepEqual([go.key], was, 'the only one there is'); becomes('escort', 'works', go)
  w.until('and another is taken on', 900, () => of('escort').length === 1, look); assert.equal(of('escort-master').length, 1); assert.ok(!on(go.key))
}

// ---- up ----
{
  // The rider's master falls, and the next is up on theirs as they are off for it.
  w.kill(rider); w.until('two riders again', 900, () => of('rider').length === 2 && of('rider').every(f => keeps(w, f.key).length === 1) && herd(w).every(r => r.parked), look)
  const go = sets('rider', 'stable'), own = keeps(w, go.key)[0], b = bodyOf(go.key)
  w.lose(() => { db.npcBody.key.update({...b, x: own.x, z: own.z, y: own.y, vy: 0, grip: 0}); db.ridable.key.update({...own, rider: 'npc:' + go.key, parked: false}); db.riding.insert({key: 'npc:' + go.key, roomId: ROOM, on: own.key}) })
  w.until('they put it back', 120, () => !on(go.key) && db.ridable.key.find(own.key).parked, look)
  // And there it is lost.
  const count = made('steed'); assert.ok(db.hiring.key.find(go.key), 'still on the way, or learning it')
  w.lose(() => db.ridable.key.update({...db.ridable.key.find(own.key), health: 0, keeper: '', parked: false})); becomes('rider', 'stable', go)
  w.until('another is theirs', 300, () => keeps(w, go.key).length === 1, look); w.run(60, look); assert.equal(made('steed'), count + 1, 'made for them, once')
}
console.log(w.ledger.ticks, 'ticks of books;', w.ledger.blocks, 'blocks,', w.ledger.learnt, 'learnt, made', JSON.stringify(w.ledger.made))
