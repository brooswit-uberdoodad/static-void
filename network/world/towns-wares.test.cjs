// What a town makes for its shops besides (making.ts `todays` and `idle`, townsfolk.ts setTo): hundreds of kinds
// in the data, a few of them a day, one at a time, three on a shelf, and nothing it has a use for itself.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-wares.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const ROOM = 'alpha', FLAX = 734, LIST = 300
const ware = (name, from, station) => ({name, from, items: {[name]: 1}, seconds: 12, station: [station]})
const charms = Array.from({length: LIST}, (_, i) => ware('charm-' + i, {wood: 5 + i % 7}, 'desk'))
const change = (pack, tiles) => {
  const t = pack.towns
  tiles.definitions.push({id: FLAX, halfX: 0, halfZ: 0, solidHeight: 0.7, boxes: [{width: 1, depth: 1, base: 0, height: 0.7, rgb: 5}]})
  t.deposits.push({object: FLAX, resource: 'fiber', count: 3, each: 60, again: 60})
  t.raid = {size: 3, first: 36_000, for: 500}
  t.start = {...t.start, gold: 1500, wood: 1500, food: 1500}
  t.order = ['hall', 'farm', 'house']
  t.buildings.house.homes = 10
  t.buildings.hall.wares = charms
  t.tilesets.town.tiles.find(o => o.room === 'council').stations[2].kind = 'counter'
  for (const town of t.towns) town.units.push({creature: town.name + '-keeper', role: 'shopkeeper', at: 'hall', cost: {gold: 40}, seconds: 5, equipment: '', health: 3, places: 1, station: ['counter'], pace: 0.8})
  // Nothing they build or wear takes fiber: these are never made, and nobody goes to fetch any for them.
  t.buildings.farm.wares = [ware('rope', {fiber: 5}, 'bench')]
}
const ruled = source => source.replace("  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n" + [...charms, {name: 'rope'}].map(o => `  '${o.name}': {slots:['chest']},\n`).join(''))
const stage = homes({coast: true, gather: true, stations: true, change, ruled}); stage.check(stage.towns)

// ---- What the data may say ----
{
  const no = (edit, why) => { const t = structuredClone(stage.towns); edit(t.buildings, t); assert.throws(() => stage.check(t), why) }
  no(b => { b.hall.wares = [] }, /wares must list 1\.\.512/)
  no(b => { b.hall.wares = Array.from({length: 513}, (_, i) => ware('w-' + i, {wood: 1}, 'desk')) }, /wares must list 1\.\.512/)
  no(b => { b.hall.wares.push(b.hall.wares[0]) }, /two recipes with the name charm-0/)
  no(b => { b.hall.recipes = [{...ware('charm-0', {wood: 1}, 'desk')}] }, /two recipes with the name charm-0/)
  no(b => { b.hall.wares[0].items = {'charm-0': 2} }, /one piece of one item/)
  no(b => { b.hall.wares[0].items = {'charm-0': 1, 'charm-1': 1} }, /one piece of one item/)
  no(b => { Object.assign(b.hall.wares[0], {items: undefined, to: {food: 1}}) }, /one piece of one item/)
  no(b => { b.hall.wares[0].from = {wood: 5, dust: 2} }, /deals in dust, which is no resource/)
  no(b => { b.hall.wares[0].station = ['anvil'] }, /no place in a room/)
}

// ---- Which of them, and out of what ----
{
  const {todays, idle, KINDS, SHELF} = stage.load('making'), {stock} = stage.load('ledger')
  assert.equal(KINDS, 12); assert.equal(SHELF, 3)
  const on = (key, day) => todays(charms, key, day).map(r => r.name)
  assert.equal(new Set(on('a', 1)).size, 12); assert.deepEqual(on('a', 1), on('a', 1)); assert.notDeepEqual(on('a', 1), on('a', 2)); assert.notDeepEqual(on('a', 1), on('b', 1))
  assert.deepEqual(todays([...charms].reverse(), 'a', 1).map(r => r.name), on('a', 1), 'whatever order the data has them in')
  assert.equal(todays(charms.slice(0, 2), 'a', 1).length, 2)
  const seen = new Set(); for (let day = 0; day < 200; day++) for (const n of on('a', day)) seen.add(n)
  assert.ok(seen.size > LIST * 0.97, 'every kind has its day: ' + seen.size)
  const said = rows => what => rows[what]
  assert.ok(idle({wood: 5}, stock({wood: 25}), stock(), said({wood: {need: 20, keep: 20}})))
  assert.ok(!idle({wood: 5}, stock({wood: 24}), stock(), said({wood: {need: 10, keep: 20}})), 'not for sale')
  assert.ok(!idle({wood: 5}, stock({wood: 24}), stock(), said({wood: {need: 20, keep: 0}})), 'it has a use for it')
  assert.ok(idle({wood: 5}, stock({wood: 24}), stock({wood: 1}), said({wood: {need: 20, keep: 0}})))
  assert.ok(!idle({cloth: 1}, stock({cloth: 9}), stock(), said({})), 'nothing said is no yes')
}

// ---- In a town ----
const w = stage.open(ROOM), {db, host} = w, {stockOf, piecesOf} = w.holdings, {todays} = stage.load('making'), T = 'ember', KEY = ROOM + '/' + T
const charm = i => i.def.startsWith('charm-'), shelf = () => piecesOf(host, stockOf(KEY)), had = new Map()
let paid = 0, most = 0
const look = () => {
  w.books()
  const day = Number(w.clock / 86_400_000_000n)
  for (const k of w.works(T, 'hall')) {
    const at = [...db.craft.iter()].filter(c => c.work === k.key), there = shelf().filter(i => i.slot === k.key)
    assert.ok(at.length <= 1, 'one at a time'); assert.ok(there.length <= 3, 'three on the shelf'); assert.equal(new Set(there.map(i => i.def)).size, there.length, 'of three kinds')
    most = Math.max(most, there.length)
    const today = new Set(todays(charms, k.key, day).map(r => r.name)); for (const c of at) assert.ok(today.has(c.recipe), c.recipe + ' is one of today’s')
  }
  for (const c of db.craft.iter()) {
    if (c.paid && !had.has(c.key + c.recipe)) paid++
    if (c.paid) had.set(c.key + c.recipe, 1); else had.delete(c.key + c.recipe)
    if (c.town === KEY) assert.equal(db.folk.key.find(c.who || '')?.unit ?? T + '-worker', T + '-worker')
  }
  assert.ok(![...db.item.iter()].some(i => i.def === 'rope'), 'out of nothing'); assert.equal(w.stores(T).fiber, 0, 'nobody fetches anything for a shop')
  assert.ok(![...db.burden.iter()].some(b => b.resource === 'fiber'))
}
w.until('three things for its shop', 60 * 60, () => shelf().filter(charm).length === 3, look)
const hall = w.works(T, 'hall')[0], {people} = w.api.inside
for (const i of shelf().filter(charm)) { assert.equal(i.slot, hall.key); assert.ok(!db.issued.id.find(i.id)); assert.equal(people.surplus(host, KEY, i.def, hall.key), 1, 'a shop may sell it') }
assert.ok(people.spare(host, KEY, 'wood') > 0); assert.equal(people.spare(host, KEY, 'fiber'), 0); assert.equal(people.spare(host, KEY, 'dust'), 0); assert.equal(people.spare(host, 'nowhere', 'wood'), 0)
// Their shop has those three to sell, and no line for the hundreds there are none of.
{
  const keeper = () => w.people(T, 'shopkeeper').find(f => db.station.key.find(f.key)?.kind)
  w.until('a shopkeeper', 20 * 60, () => !!keeper(), look)
  const {stand} = people.counter(host, keeper().key); assert.deepEqual([...stand.sells].sort(), shelf().map(i => i.def).sort()); for (const def of stand.sells) assert.equal(stand.spare(def), 1)
}
const before = shelf().map(i => i.id).sort().join()
w.run(5 * 60, look)
assert.equal(shelf().map(i => i.id).sort().join(), before, 'and no more than that')
// One is sold: another is made, not a second of those that lie there.
const [sold] = shelf(); db.item.id.delete(sold.id)
w.until('another in its place', 20 * 60, () => shelf().filter(charm).length === 3, look)
// With no more wood than it has a use for there is none for that, whoever set out to make it.
{
  for (const i of shelf().filter(charm)) db.item.id.delete(i.id)
  const poor = () => { const row = db.town.key.find(KEY), {need, keep} = db.townNeed.key.find([...db.townNeed.iter()].find(r => r.town === KEY && r.resource === 'wood').key); db.town.key.update({...row, wood: Math.min(row.wood, Math.max(keep, need - row.warWood) + 4)}) }
  poor(); w.run(5 * 60, poor)
  assert.equal(shelf().filter(charm).length, 0, 'it can’t spare any'); assert.ok(![...db.craft.iter()].some(c => c.town === KEY && c.paid))
}
console.log('PASS towns-wares: ' + paid + ' made, out of ' + LIST + ' kinds; at most ' + most + ' at once')
