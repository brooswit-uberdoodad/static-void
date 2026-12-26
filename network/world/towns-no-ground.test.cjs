// A town on land left as it is whose plan names more homes than there is ground for (townsfolk.ts planned): it is to have no more of them, so nobody goes on
// waiting for a bed in one. Everything here comes of itself: nobody and nothing is put there, but that what it has laid out is up at once.
//   hall    With room at its hall alone, its shopkeeper waits until that has none left, and then has a bed.
//   posts   With `outposts.grows.fillPlanAtOutposts` its homes may go to its outposts too: it waits for those as well, until there is no room at any of them
//           nor for another. Published again then, it goes on the same way.
//   again   The same, but that no place for an outpost was found before its hall was full, for other reasons than its homes: that says nothing about those,
//           so it waits until that is looked into again, and has its outpost.
// The first two are played twice, and the second time its workers build the last home there is ground for: it waits until that stands too, or is called off.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-no-ground.test.cjs [hall|posts|again]
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const WORKERS = 4, HOLD = 2, RAID = 5, BEDS = WORKERS + HOLD + 3, FAR = ['fence', 'custodian'], MANY = 14, HALL = 63
const play = (part, last = 0) => {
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
    Object.assign(t.outposts, {most: part !== 'hall' ? 1 : 2, after: part !== 'hall' ? 1 : 200, jobs: Object.fromEntries(t.towns.map(o => [o.name + '-worker', 1])), again: 600})
    t.outposts.grows = {order: ['house'], most: 3, near: 20, gap: 2, after: 200, each: 0, ...part !== 'hall' && {fillPlanAtOutposts: true}}
  }}); check(towns)
  let w = open('alpha'); const T = w.sites[0].name, KEY = 'alpha/' + T
  const has = role => w.people(T, role).length, from = Number(w.clock / 1_000_000n), at = () => Number(w.clock / 1_000_000n) - from, roomless = n => !!w.db.training.key.find(KEY + '/plot/' + n)?.unit.endsWith('none')
  const homely = () => w.works(T).filter(k => k.name === 'house').length, posts = () => w.works(T).filter(k => k.name === 'outpost' && k.finished).length
  const says = () => part + ' ' + JSON.stringify({at: at(), ...Object.fromEntries(['folk', 'worker', 'militia', 'soldier', ...FAR, 'shopkeeper'].map(r => [r, has(r)])), houses: homely(), posts: posts(), roomless: [HALL, 0].map(roomless)})
  const until = (what, seconds, yes, look = () => {}) => { try { w.until(what, seconds, yes, () => { up(); look() }) } catch (e) { console.log(what, says()); throw e } console.log(what, says()) }
  // The last home there is ground for, once it is known which, is left to its workers.
  let own = 0; const late = () => w.works(T).filter(k => k.name === 'house')[last - 1]
  const up = () => { for (const k of w.works(T)) if (!k.finished && !(last && k.key === late()?.key)) w.raise(k) }
  const gone = part !== 'hall' ? () => posts() === 1 && roomless(HALL) && roomless(0) : () => roomless(HALL)
  if (part === 'again') {
    const old = 'scout:before:none', kept = () => w.db.training.key.find(KEY + '/scout')?.unit === old; let full = 0
    w.lose(() => w.db.training.insert({key: KEY + '/scout', roomId: 'alpha', town: KEY, unit: old, until: w.clock + 700_000_000n}))
    until('its outpost', 1500, () => posts() === 1, () => { if (roomless(HALL)) { full++; assert.equal(has('shopkeeper'), 0, 'waits for what may go out there') } })
    assert.ok(full >= 60 && !kept(), full + ' seconds'); return
  }
  until('no ground left', 3600, gone, () => assert.ok(gone() || !has('shopkeeper'), 'a shopkeeper comes last'))
  const claimed = homely()
  if (last) {
    const waits = () => { if (!late().finished) { own++; assert.equal(has('shopkeeper'), 0, 'waits for that one too') } }
    assert.equal(claimed, last); assert.ok(!late().finished, 'one is still being built'); waits()
    // Published again meanwhile, it waits as before; and once that home is called off it has none to wait for.
    w = open('alpha', {from: w}); w.run(30, () => { up(); waits() }); assert.ok(!late().finished && gone(), says())
    const kept = w, home = late(); w = open('alpha', {from: kept})
    w.lose(() => {
      const {db} = w; assert.ok(db.lot.key.find(home.key))
      for (const rows of [db.lot, db.townWork, db.townPlan, db.townSite]) rows.key.delete(home.key)
      for (const b of [...db.townBlocks.iter()]) if (b.work === home.key) db.townBlocks.key.delete(b.key)
      for (const row of [...db.training.iter()]) if (row.town === KEY && row.unit.endsWith('none')) db.training.key.update({...row, until: w.clock + 36_000_000_000n})
    })
    until('its shopkeeper, that home called off', 60, () => has('shopkeeper') === 1); assert.ok(gone() && w.works(T).filter(k => k.name === 'house').every(k => k.finished), says())
    w = open('alpha', {from: kept}); until('its last home', 3600, () => late().finished, waits)
    assert.ok(own >= 30, own + ' seconds')
  }
  until('its shopkeeper', 60, () => has('shopkeeper') === 1)
  w = open('alpha', {from: w}); w.run(60, up)
  assert.ok([...FAR, 'shopkeeper'].every(r => has(r) === 1), says()); assert.ok(homely() < MANY)
  return claimed
}
for (const part of process.argv[2] ? [process.argv[2]] : ['hall', 'posts', 'again']) { const homes = play(part); if (homes) play(part, homes) }
console.log('PASS a town with no ground left for its homes keeps nobody waiting for them')
