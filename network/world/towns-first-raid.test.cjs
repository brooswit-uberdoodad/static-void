// A town keeps beds for its first raid only (townsfolk.ts employ): once that has set out, whatever becomes of it, nobody waits for a bed again, though
// every raid after it is due half as long after the last one as the first was. Everything here comes of itself: nobody and nothing is put there, and who
// falls is all the test takes away. Until its houses at the end of its plan stand, a town has beds for its workers, whoever holds it, a fence and a
// custodian, and for nobody besides.
//   first   As many as go on a raid have theirs before its last workers, its fence and its custodian, and it goes on that raid in full.
//   off     Everybody on it falls, and it is called off. The next is due soon, and it has no house yet: the others have those beds as soon as any fighter.
//   lost    So they do again when all of those fall, before the next raid and while that is due. Published again in between, it goes on the same way.
//   second  With a house it has all of them, and goes on that one too. Whoever falls after it is replaced just as soon.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-first-raid.test.cjs [alpha|beta]
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const T = 'ember', WORKERS = 4, HANDS = 3, HOLD = 2, RAID = 3, BEDS = WORKERS + HOLD + 2, FIRST = 300, LASTS = 300, FAR = ['fence', 'custodian'], SOON = 60
const {towns, check, open} = homes({metal: 1200, coast: true, stations: true, change: pack => {
  const t = pack.towns
  t.order = ['hall', 'farm', 'barracks', 'farm', 'farm', 'house', 'house']; t.workers = WORKERS
  t.buildings.hall.homes = BEDS; t.buildings.house.homes = 6
  t.start = {...t.start, gold: 6000, wood: 3000, metal: 1200, food: 3000, built: 6, workers: HANDS}
  Object.assign(t.folk, {start: 0, hands: HANDS}); t.raid = {size: RAID, first: FIRST, for: LASTS}
  for (const town of t.towns) {
    const n = town.name, unit = role => town.units.find(u => u.role === role)
    Object.assign(unit('militia'), {places: HOLD, at: 'hall'}); delete unit('militia').rest
    t.buildings.hall.jobs = {}; town.units = town.units.filter(u => u.role !== 'guard')
    for (const role of FAR) town.units.push({creature: n + '-' + role, role, at: 'hall', cost: {gold: 20}, seconds: 6, equipment: '', health: 2, places: 1, station: ['desk']})
  }
}}); check(towns)
for (const room of process.argv[2] ? [process.argv[2]] : ['alpha', 'beta']) {
  let w = open(room)
  const from = Number(w.clock / 1_000_000n), at = () => Number(w.clock / 1_000_000n) - from, has = role => w.people(T, role).length, due = () => Number(w.town(T).raidAt / 1_000_000n) - from
  const beds = () => w.works(T).filter(k => k.finished).reduce((n, k) => n + (towns.buildings[k.name]?.homes ?? 0), 0), out = () => w.people(T).filter(f => f.raid)
  const says = () => room + ' ' + JSON.stringify({at: at(), beds: beds(), ...Object.fromEntries(['folk', 'worker', 'militia', 'soldier', ...FAR].map(r => [r, has(r)])), works: w.works(T).map(k => k.name + (k.finished ? '' : '-')).join(), raids: w.town(T).raids, due: due(), on: !!w.town(T).raidUntil})
  const until = (what, seconds, yes, look = () => {}) => { try { w.until(what, seconds, yes, () => { w.books(); look() }) } catch (e) { console.log(what, says()); throw e } console.log(what, says()) }
  const others = () => has('worker') === WORKERS && FAR.every(r => has(r) === 1), fall = who => { for (const f of who) w.kill(f) }, again = () => { w = open(room, {from: w}) }
  /** That raid sets out, everybody on it falls, and it is called off. */
  const off = n => { assert.equal(w.town(T).raids, n); assert.ok(out().length >= RAID, 'as many as go on a raid'); fall(out()); until('raid ' + n + ' called off', 30, () => !w.town(T).raidUntil); assert.equal(w.town(T).raids, n) }
  /** All it took on past its hands and those who hold it fall, with the next raid due in less time than one lasts: soon some of the others are there again. */
  const more = () => has('worker') + FAR.reduce((n, r) => n + has(r), 0) - HANDS
  const replaced = () => { fall([...FAR.flatMap(r => w.people(T, r)), ...w.people(T, 'worker').slice(HANDS), ...w.people(T, 'soldier')]); again(); assert.ok(!more() && !w.town(T).raidUntil && due() <= at() + LASTS); until('some of its others again', SOON, () => more() > 0) }

  until('its first raid', FIRST + 2 * LASTS, () => w.town(T).raids === 1, () => assert.ok(FAR.every(r => !has(r)) && has('worker') <= HANDS, 'they wait for the first'))
  assert.equal(beds(), BEDS)
  off(1); assert.equal(beds(), BEDS, 'before it has a house'); assert.ok(due() > at() && due() <= at() + LASTS, 'and the next is due soon')
  until('some of its others', SOON, () => more() > 0); assert.equal(beds(), BEDS)
  replaced(); assert.equal(beds(), BEDS)
  until('the next is due', FIRST, () => at() >= due()); replaced(); assert.equal(w.town(T).raids, 1); assert.equal(beds(), BEDS)
  until('its second raid', 3000, () => w.town(T).raids === 2); assert.ok(others())
  off(2); replaced()
}
console.log('PASS a town keeps beds for its first raid, once')
