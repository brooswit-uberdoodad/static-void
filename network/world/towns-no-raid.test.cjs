// A town keeps beds from its last workers, its fence and its custodian only for a raid that can come, and only for a while (townsfolk.ts employ).
// Everything here comes of itself: nobody and nothing is put there. Each town has beds for its workers, for whoever holds it, for a fence and a
// custodian, and for nobody besides, until it has built the houses at the end of its plan.
//   alone  With no town it is at war with, there is nobody to raid: all of those have their beds before it has a house, though its raids are due.
//   few    With places for fewer fighters than go on a raid, whatever else it builds, there is never one: the same.
//   broke  With a rival and places enough, but no metal to take on a single fighter: it keeps those beds for as long as a raid might
//          still come. That ends when two raids would be over from when the first was due, to the second, as its barracks doesn't stand by then.
//   armed  The same with that barracks from its first day: when three would be over. It is to have no outpost before that, so it ends there.
//   posts  In all others the town and its outpost end with one fence and one custodian each.
//   shop   Its shopkeeper comes last whatever becomes of its raids, out of the beds that are over, and no later than when all its homes stand.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-no-raid.test.cjs [alone|few|broke|armed]
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const T = 'ember', KEY = 'alpha/' + T, WORKERS = 6, HOLD = 3, RAID = 5, BEDS = WORKERS + HOLD + 2, FIRST = 240, LASTS = 300, FAR = ['fence', 'custodian']
const PARTS = {
  alone: t => { for (const town of t.towns) town.enemies = [] },
  few: t => { for (const town of t.towns) for (const u of town.units) if (u.role === 'soldier') u.places = RAID - 1 },
  broke: t => { t.start.metal = 1 },
  armed: t => { t.start.metal = 1; t.start.built = 6; t.order.splice(3, 0, 'farm', 'farm', 'farm'); t.outposts.after = 100 }
}
for (const part of process.argv[2] ? [process.argv[2]] : Object.keys(PARTS)) {
  const {towns, check, open} = homes({metal: 1200, coast: true, stations: true, outposts: true, change: pack => {
    const t = pack.towns
    t.order = ['hall', 'farm', 'barracks', 'house', 'house']; t.workers = WORKERS
    t.buildings.hall.homes = BEDS; t.buildings.house.homes = 6
    t.start = {...t.start, gold: 6000, wood: 3000, metal: 1200, food: 3000, built: 4, workers: 4}
    Object.assign(t.folk, {start: 2, hands: 3}); t.raid = {size: RAID, first: FIRST, for: LASTS}
    for (const town of t.towns) {
      const n = town.name, unit = role => town.units.find(u => u.role === role)
      Object.assign(unit('militia'), {places: HOLD, at: 'hall'}); delete unit('militia').rest
      t.buildings.hall.jobs = {}; town.units = town.units.filter(u => u.role !== 'guard')
      for (const role of FAR) town.units.push({creature: n + '-' + role, role, at: 'hall', cost: {gold: 20}, seconds: 6, equipment: '', health: 2, places: 1, station: ['desk']})
      town.units.push({creature: n + '-keeper', role: 'shopkeeper', at: 'farm', cost: {gold: 20}, seconds: 6, equipment: '', health: 3, places: 1, station: ['bench', 'post']})
    }
    Object.assign(t.outposts, {most: 1, after: 5, jobs: Object.fromEntries(t.towns.flatMap(o => FAR.map(role => [o.name + '-' + role, 1])))})
    PARTS[part](t)
  }}); check(towns)
  const w = open('alpha'), beds = () => w.works(T).filter(k => k.finished).reduce((n, k) => n + (towns.buildings[k.name]?.homes ?? 0), 0), at = () => Number(w.clock / 1_000_000n) - from
  const from = Number(w.clock / 1_000_000n), out = f => w.db.posted.key.find(f.key), has = (role, far = false) => w.people(T, role).filter(f => !!out(f) === far).length
  const says = () => part + ' ' + JSON.stringify({at: at(), beds: beds(), ...Object.fromEntries(['folk', 'worker', 'militia', 'soldier', ...FAR, 'shopkeeper'].map(r => [r, has(r)])), far: FAR.map(r => has(r, true)), raids: w.town(T).raids, works: w.works(T).map(k => k.name + (k.finished ? '' : '-')).join()})
  const until = (what, seconds, yes, look = () => {}) => { try { w.until(what, seconds, yes, () => { w.books(); look() }) } catch (e) { console.log(what, says()); throw e } console.log(what, says()) }
  const all = () => has('worker') === WORKERS && FAR.every(r => has(r) === 1)
  if (part === 'broke' || part === 'armed') {
    // Those who raid have none of these beds yet, and nobody else gets them, though there is nobody to fight in them.
    until('its raid is due', FIRST + 5, () => at() >= FIRST); assert.ok(!all() && has('worker') + FAR.reduce((n, r) => n + has(r), 0) + HOLD < BEDS, 'beds for a raid that might come')
    // Not one of them sets out for a job before the last moment it waits for, and then they do so at once. Learning it takes a while longer.
    const end = Number(w.town(T).raidAt / 1_000_000n) - from + (part === 'armed' ? 3 : 2) * LASTS, going = () => all() || [...w.db.hiring.iter()].some(r => r.town === KEY && ['worker', ...FAR].includes(w.unit(T, r.unit).role))
    const were = has('worker') + FAR.reduce((n, r) => n + has(r), 0); assert.equal(end, FIRST + (part === 'armed' ? 900 : 600)); assert.ok(!going())
    until('nobody waits any more', 3 * LASTS + 30, going); assert.ok(at() >= end && at() <= end + 5, at() + ' s, of ' + end); assert.equal(has('worker') + FAR.reduce((n, r) => n + has(r), 0), were)
    assert.equal(w.works(T).some(k => k.name === 'barracks' && k.finished), part === 'armed')
    until('they are at work', 240, all); assert.equal(has('soldier'), 0)
  } else until('its workers, its fence and its custodian', FIRST + LASTS, all)
  assert.equal(beds(), BEDS, 'before it has another house'); assert.equal(w.town(T).raids, 0)
  if (part === 'armed') continue
  until('an outpost with one of each', 3600, () => FAR.every(r => has(r, true) === 1)); assert.ok(FAR.every(r => has(r) === 1)); assert.equal(w.town(T).raids, 0)
  const homely = () => w.works(T).filter(k => k.name === 'house' && k.finished).length === 2
  if (!has('shopkeeper')) { until('all its homes', 3600, () => homely() || has('shopkeeper') === 1); until('its shopkeeper', 120, () => has('shopkeeper') === 1) }
  assert.ok(FAR.every(r => has(r) === 1 && has(r, true) === 1)); assert.equal(w.town(T).raids, 0)
}
console.log('PASS a town that can go on no raid keeps no bed for one')
