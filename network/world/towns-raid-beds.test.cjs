// A town with few beds keeps some for whoever goes on a raid before it takes on every worker it may have (jobs.ts bedsKept, townsfolk.ts employ).
// Everything here comes of itself: nobody and nothing is put there. It has 15 beds, ten workers from its first day and places for twelve, and three who hold it.
//   begun   It is to have a barracks, so it takes on no more workers before that is begun either: those beds stay free once it is held.
//   fight   With the barracks up, whoever fights has those, though there is no other house yet.
//   raid    The next house has four beds more. A raid's worth of fighters comes before the rest of the workers, and it goes on that raid in full.
//   again   Published before that, it goes on the same way.
//   grown   With all its houses up it has its twelve workers as well.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-raid-beds.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const T = 'ember', KEY = 'alpha/' + T, BEDS = 15, MORE = 4, START = 10, WORKERS = 12, HOLD = 3, RAID = 5
const {towns, check, open} = homes({metal: 1200, coast: true, stations: true, change: pack => {
  const t = pack.towns
  t.order = ['hall', 'farm', 'barracks', 'house', 'house', 'house']; t.workers = WORKERS
  t.buildings.hall.homes = BEDS; t.buildings.house.homes = MORE
  t.start = {...t.start, gold: 4000, wood: 2500, metal: 1200, food: 2000, built: 4, workers: START}
  Object.assign(t.folk, {start: 0, hands: 4})
  t.raid = {size: RAID, first: 240, for: 300}
  for (const town of t.towns) {
    const n = town.name, unit = role => town.units.find(u => u.role === role)
    Object.assign(unit('militia'), {places: HOLD - 1, at: 'hall'}); delete unit('militia').rest
    t.buildings.hall.jobs = {}; Object.assign(unit('guard'), {places: 1, at: 'hall'})
  }
}}); check(towns)

let w = open('alpha')
const works = name => w.works(T).filter(k => k.name === name), beds = () => w.works(T).filter(k => k.finished).reduce((n, k) => n + (towns.buildings[k.name]?.homes ?? 0), 0)
const has = role => w.people(T, role).length, coming = role => [...w.db.hiring.iter()].filter(r => r.town === KEY && w.unit(T, r.unit).role === role).length
const says = () => JSON.stringify({at: Number(w.clock / 1_000_000n), beds: beds(), ...Object.fromEntries(['folk', 'worker', 'militia', 'guard', 'soldier'].map(r => [r, has(r)])), raids: w.town(T).raids})
const look = () => { w.books(); if (beds() < BEDS + 3 * MORE) { const n = has('worker') + coming('worker'); assert.ok(n <= Math.max(START, beds() - HOLD - RAID), n + ' workers with ' + beds() + ' beds') } }
const until = (what, seconds, yes) => { try { w.until(what, seconds, yes, look) } catch (e) { console.log(what, says()); throw e } console.log(what, says()) }

// ---- begun ----
until('its barracks is begun', 600, () => works('barracks').length > 0)
assert.equal(beds(), BEDS)
// ---- fight ----
until('its barracks is up', 1200, () => works('barracks').some(k => k.finished))
until('somebody fights in each bed that is over', 600, () => has('soldier') + coming('soldier') >= BEDS - START - HOLD)
assert.equal(beds(), BEDS, 'before it has another house'); assert.equal(has('worker') + coming('worker'), START)

// ---- again ----
w = open('alpha', {from: w})
// ---- raid ----
until('a raid', 1800, () => w.town(T).raids > 0)
assert.ok(w.people(T, 'soldier').filter(f => f.raid).length >= RAID, 'as many as go on a raid'); assert.equal(beds(), BEDS + MORE)

// ---- grown ----
until('all its workers', 1800, () => has('worker') === WORKERS)
assert.ok(beds() > BEDS + MORE)
console.log('PASS a town with few beds has somebody to go on a raid')
