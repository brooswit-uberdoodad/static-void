// A town on land left as it is whose plan names more homes than there is ground for (townsfolk.ts planned): it is to have no more of them, so nobody goes on
// waiting for a bed in one. Everything here comes of itself: nobody and nothing is put there, but that what it has laid out is up at once.
//   hall    With room at its hall alone, its shopkeeper waits until that has none left, and then has a bed.
//   posts   With `outposts.grows.fillPlanAtOutposts` its homes may go to its outposts too: it waits for those as well, until there is no room at any of them
//           nor for another. Published again then, it goes on the same way.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-no-ground.test.cjs [hall|posts]
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const WORKERS = 4, HOLD = 2, RAID = 5, BEDS = WORKERS + HOLD + 3, FAR = ['fence', 'custodian'], MANY = 14, HALL = 63
for (const part of process.argv[2] ? [process.argv[2]] : ['hall', 'posts']) {
  const {towns, check, open} = homes({coast: true, natural: true, gather: true, outposts: true, grows: true, grades: true, stations: true, change: pack => {
    const t = pack.towns
    t.order = ['hall', 'farm', 'barracks', ...Array(MANY).fill('house')]; t.workers = WORKERS
    t.buildings.hall.homes = BEDS; t.buildings.house = {structure: 'hall', bedrooms: undefined, homes: 1}
    t.start = {gold: 60000, wood: 30000, metal: 6000, food: 9000, stone: 30000, built: 1, workers: WORKERS}
    Object.assign(t.folk, {start: 0, hands: 2}); t.raid = {size: RAID, first: 36000, for: 300}
    for (const town of t.towns) {
      const n = town.name, unit = role => town.units.find(u => u.role === role)
      Object.assign(unit('militia'), {places: HOLD, at: 'hall'}); delete unit('militia').rest
      t.buildings.hall.jobs = {}; town.units = town.units.filter(u => u.role !== 'guard' && u.role !== 'soldier' || u.role === 'soldier' && Object.assign(u, {places: 1}))
      delete town.studies
      for (const role of FAR) town.units.push({creature: n + '-' + role, role, at: 'hall', cost: {gold: 20}, seconds: 6, equipment: '', health: 2, places: 1, station: ['desk']})
      town.units.push({creature: n + '-keeper', role: 'shopkeeper', at: 'farm', cost: {gold: 20}, seconds: 6, equipment: '', health: 3, places: 1, station: ['bench', 'post']})
    }
    Object.assign(t.outposts, {most: part === 'posts' ? 1 : 2, after: part === 'posts' ? 1 : 200, jobs: Object.fromEntries(t.towns.map(o => [o.name + '-worker', 1])), again: 600})
    t.outposts.grows = {order: ['house'], most: 3, near: 20, gap: 2, after: 200, each: 0, ...part === 'posts' && {fillPlanAtOutposts: true}}
  }}); check(towns)
  let w = open('alpha'); const T = w.sites[0].name, KEY = 'alpha/' + T
  const has = role => w.people(T, role).length, from = Number(w.clock / 1_000_000n), at = () => Number(w.clock / 1_000_000n) - from, roomless = n => !!w.db.training.key.find(KEY + '/plot/' + n)?.unit.endsWith('none')
  const homely = () => w.works(T).filter(k => k.name === 'house').length, posts = () => w.works(T).filter(k => k.name === 'outpost' && k.finished).length
  const says = () => part + ' ' + JSON.stringify({at: at(), ...Object.fromEntries(['folk', 'worker', 'militia', 'soldier', ...FAR, 'shopkeeper'].map(r => [r, has(r)])), houses: homely(), posts: posts(), roomless: [HALL, 0].map(roomless)})
  const until = (what, seconds, yes, look = () => {}) => { try { w.until(what, seconds, yes, () => { up(); look() }) } catch (e) { console.log(what, says()); throw e } console.log(what, says()) }
  const up = () => { for (const k of w.works(T)) if (!k.finished) w.raise(k) }
  const gone = part === 'posts' ? () => posts() === 1 && roomless(HALL) && roomless(0) : () => roomless(HALL)
  until('no ground left', 3600, gone, () => assert.ok(gone() || !has('shopkeeper'), 'a shopkeeper comes last'))
  assert.ok(homely() < MANY, 'its plan names more'); assert.ok(FAR.every(r => has(r) === 1)); assert.equal(has('worker'), WORKERS + (part === 'posts'))
  until('its shopkeeper', 60, () => has('shopkeeper') === 1)
  w = open('alpha', {from: w}); w.run(60, up)
  assert.ok([...FAR, 'shopkeeper'].every(r => has(r) === 1), says()); assert.ok(homely() < MANY)
}
console.log('PASS a town with no ground left for its homes keeps nobody waiting for them')
