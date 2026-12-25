// Shopkeepers have a bed for good and neither work nor fight, and a town has one for each shop (jobs.ts bedsKept, townsfolk.ts employ): it takes them on
// out of the beds that are over. Everything here comes of itself: nobody and nothing is put there.
//   raid   With beds for its workers, for whoever holds it, for its fence and custodian and for as many as go on a raid, those are who it takes on, and it
//          goes on that raid in full.
//   shops  With another house up, each shop has its shopkeeper too, and they come on top of the others.
//   again  Published before that, it goes on the same way.
//   post   It keeps beds for whoever its outpost has places for too, and none for the people of the other town, whose places are written down with them.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-shops-last.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const T = 'ember', KEY = 'alpha/' + T, WORKERS = 4, HOLD = 3, RAID = 3, SHOPS = ['hall', 'farm', 'barracks'], KEPT = WORKERS + HOLD + 2 + RAID
const change = pack => {
  const t = pack.towns
  t.order = ['hall', 'farm', 'barracks', 'farm', 'house']; t.workers = WORKERS
  t.buildings.hall.homes = KEPT; t.buildings.house.homes = 6
  t.start = {...t.start, gold: 3000, wood: 1500, metal: 600, food: 2000, built: 7}
  Object.assign(t.folk, {start: 4, hands: 2})
  t.raid = {size: RAID, first: 420, for: 120}
  for (const town of t.towns) {
    const n = town.name, unit = role => town.units.find(u => u.role === role)
    Object.assign(unit('militia'), {places: HOLD - 1}); t.buildings.hall.jobs = {...t.buildings.hall.jobs, [n + '-militia']: 1}; delete t.buildings.hall.jobs[n + '-guard']
    town.units = town.units.filter(u => u.role !== 'guard')
    for (const at of SHOPS) town.units.push({creature: n + '-' + at + '-keeper', role: 'shopkeeper', at, cost: {gold: 20}, seconds: 6, equipment: '', health: 3, places: 1, station: ['bench', 'desk', 'drill'], ...at === 'barracks' && {from: [n + '-worker']}})
    for (const role of ['fence', 'custodian']) town.units.push({creature: n + '-' + role, role, at: 'hall', cost: {gold: 20}, seconds: 6, equipment: '', health: 2, places: 1, station: ['desk']})
  }
}
let {towns, check, open} = homes({metal: 600, coast: true, stations: true, change}), kept = KEPT; check(towns)

let w = open('alpha')
const beds = () => w.works(T).filter(k => k.finished).reduce((n, k) => n + (towns.buildings[k.name]?.homes ?? 0), 0)
const has = role => w.people(T, role).length, coming = role => [...w.db.hiring.iter()].filter(r => r.town === KEY && w.unit(T, r.unit).role === role).length
const look = () => { w.books(); const n = has('shopkeeper') + coming('shopkeeper'); assert.ok(n <= Math.max(0, beds() - kept), n + ' shopkeepers with ' + beds() + ' beds') }
const says = () => JSON.stringify({at: Number(w.clock / 1_000_000n), beds: beds(), ...Object.fromEntries(['folk', 'worker', 'militia', 'soldier', 'fence', 'custodian', 'shopkeeper'].map(r => [r, has(r)])), raids: w.town(T).raids})
const until = (what, seconds, yes) => { try { w.until(what, seconds, yes, look) } catch (e) { console.log(what, says()); throw e } }

// ---- raid ----
until('a raid', 900, () => w.town(T).raids > 0)
console.log('raid', says())
assert.ok(w.people(T, 'soldier').filter(f => f.raid).length >= RAID, 'as many as go on a raid')
assert.deepEqual([has('worker'), has('fence'), has('custodian')], [WORKERS, 1, 1], 'and the others are there'); assert.ok(has('militia') > 0, 'and it is held')

// ---- again ----
w = open('alpha', {from: w})
// ---- shops ----
until('every shop has its shopkeeper', 3600, () => SHOPS.every(at => w.people(T).some(f => f.unit === T + '-' + at + '-keeper')))
console.log('shops', says())
assert.equal(beds(), KEPT + 6)

// ---- post ----
// One house for its shops and whoever goes to the outpost, and the next one behind a piece of its wall.
const FAR = ['worker', 'militia', 'fence', 'custodian'];
({towns, check, open} = homes({metal: 600, coast: true, stations: true, outposts: true, change: pack => {
  change(pack); const t = pack.towns
  t.order = ['hall', 'farm', 'barracks', 'farm', 'house', 'ring', 'house']; t.buildings.house.homes = FAR.length + SHOPS.length
  Object.assign(t.outposts, {most: 1, after: 5, jobs: Object.fromEntries(t.towns.flatMap(o => FAR.map(role => [o.name + '-' + role, 1])))})
}})); check(towns); kept = KEPT + FAR.length; w = open('alpha')
assert.ok(towns.towns.length > 1 && Object.keys(towns.outposts.jobs).length === towns.towns.length * FAR.length)
const houses = () => w.works(T).filter(k => k.name === 'house' && k.finished).length, post = () => w.works(T).some(k => k.name === 'outpost')
until('its house and its outpost', 1500, () => houses() && post())
until('every shop has its shopkeeper', 900, () => SHOPS.every(at => w.people(T).some(f => f.unit === T + '-' + at + '-keeper')))
console.log('post', says())
assert.equal(houses(), 1, 'before it has another house'); assert.equal(beds(), kept + SHOPS.length)
