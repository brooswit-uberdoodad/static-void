// What a town makes for its shops besides (making.ts `todays` and `idle`, townsfolk.ts setTo): hundreds of kinds
// in the data, no more kinds a day than its shelf has room for, each up to its own target, one at a time, and out of nothing it has a use for itself.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-wares.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const ROOM = 'alpha', FLAX = 734, LIST = 300
const ware = (name, from, station) => ({name, from, items: {[name]: 1}, seconds: 12, station: [station], target: 2})
const charms = Array.from({length: LIST}, (_, i) => ware('charm-' + i, {wood: 5 + i % 7}, 'desk'))
const change = (pack, tiles) => {
  const t = pack.towns
  tiles.definitions.push({id: FLAX, halfX: 0, halfZ: 0, solidHeight: 0.7, boxes: [{width: 1, depth: 1, base: 0, height: 0.7, rgb: 5}]})
  t.deposits.push({object: FLAX, resource: 'fiber', count: 3, each: 60, again: 60})
  t.raid = {size: 3, first: 36_000, for: 500}
  t.start = {...t.start, gold: 1500, wood: 1500, food: 1500}
  t.order = ['hall', 'farm', 'house']
  t.buildings.house.homes = 10
  t.buildings.hall.wares = charms; t.buildings.hall.shelf = 6
  t.tilesets.town.tiles.find(o => o.room === 'council').stations[2].kind = 'counter'
  for (const town of t.towns) town.units.push({creature: town.name + '-keeper', role: 'shopkeeper', at: 'hall', cost: {gold: 40}, seconds: 5, equipment: '', health: 3, places: 1, station: ['counter'], pace: 0.8})
  // There is no smelter, so no way to get metal: these are never made. And nobody fetches fiber, which nothing takes.
  t.buildings.farm.wares = [ware('rope', {metal: 5}, 'bench')]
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
  for (const target of [undefined, 0, -1, 1.5, 7, '2']) no(b => { b.hall.wares[0].target = target }, /charm-0 target must be 1\.\.6 pieces/)
  no(b => { delete b.hall.shelf; b.hall.wares[0].target = 9 }, /charm-0 target must be 1\.\.8 pieces/)
  for (const shelf of [0, 65, 2.5]) no(b => { b.hall.shelf = shelf }, /shelf must be 1\.\.64/)
  no(b => { b.house.shelf = 4 }, /house has a shelf and no wares for it/)
}

// ---- Which of them, and out of what ----
{
  const {todays, nextWare, idle, SHELF} = stage.load('making'), {stock} = stage.load('ledger')
  assert.equal(SHELF, 24)
  const on = (key, day, shelf) => todays(charms, key, day, shelf).map(r => r.name)
  assert.equal(new Set(on('a', 1)).size, 12, 'two each of twelve'); assert.equal(on('a', 1, 6).length, 3); assert.equal(on('a', 1, 7).length, 3, 'no half a target')
  assert.deepEqual(on('a', 1), on('a', 1)); assert.notDeepEqual(on('a', 1), on('a', 2)); assert.notDeepEqual(on('a', 1), on('b', 1))
  assert.deepEqual(todays([...charms].reverse(), 'a', 1).map(r => r.name), on('a', 1), 'whatever order the data has them in')
  for (let day = 0; day < 9; day++) assert.equal(todays(charms.slice(0, 3), 'a', day, 6).length, 3, 'a list there is room for is all made every day')
  // Next is what it has the smallest part of, each up to its own target and no further than there is room.
  const list = [{...charms[0], target: 4}, {...charms[1], target: 1}, {...charms[2], target: 2}], any = () => true
  const next = (there, can = any, shelf = 7) => nextWare(list, there, 'a', 1, can, shelf)?.name
  assert.equal(next(['charm-1', 'charm-0', 'charm-2']), 'charm-0'); assert.equal(next(['charm-1', 'charm-0', 'charm-0', 'charm-0', 'charm-2']), 'charm-2')
  assert.equal(next(['charm-0', 'charm-0', 'charm-2']), 'charm-1'); assert.equal(next(['charm-0', 'charm-2', 'charm-2'], r => r.name !== 'charm-1'), 'charm-0', 'not what it has nothing for')
  assert.equal(next(['charm-1', 'charm-0', 'charm-0', 'charm-0', 'charm-0', 'charm-2', 'charm-2']), undefined, 'all there'); assert.equal(next([], () => false), undefined)
  assert.equal(next(Array(7).fill('charm-9')), undefined, 'no room for more, whatever it is that lies there')
  let there = []; for (let name; (name = next(there));) there.push(name); assert.deepEqual(there.sort(), ['charm-0', 'charm-0', 'charm-0', 'charm-0', 'charm-1', 'charm-2', 'charm-2'])
  const seen = new Set(); for (let day = 0; day < 400; day++) for (const n of on('a', day)) seen.add(n)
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
    assert.ok(at.length <= 1, 'one at a time'); assert.ok(there.length <= 6, 'six on the shelf'); for (const def of new Set(there.map(i => i.def))) assert.ok(there.filter(i => i.def === def).length <= 2, 'two of a kind')
    most = Math.max(most, there.length)
    const today = new Set(todays(charms, k.key, day, 6).map(r => r.name)); for (const c of at) assert.ok(today.has(c.recipe), c.recipe + ' is one of today’s')
  }
  for (const c of db.craft.iter()) {
    if (c.paid && !had.has(c.key + c.recipe)) paid++
    if (c.paid) had.set(c.key + c.recipe, 1); else had.delete(c.key + c.recipe)
    if (c.town === KEY) assert.equal(db.folk.key.find(c.who || '')?.unit ?? T + '-worker', T + '-worker')
  }
  assert.ok(![...db.item.iter()].some(i => i.def === 'rope'), 'out of nothing'); assert.equal(w.stores(T).fiber, 0, 'nobody fetches what nothing takes')
  assert.ok(![...db.burden.iter()].some(b => b.resource === 'fiber'))
}
const full = () => shelf().filter(charm).length === 6
w.until('its shelf is full', 60 * 60, full, look)
assert.equal(new Set(shelf().filter(charm).map(i => i.def)).size, 3, 'two each of the three it has today')
const hall = w.works(T, 'hall')[0], {people} = w.api.inside
for (const i of shelf().filter(charm)) { assert.equal(i.slot, hall.key); assert.ok(!db.issued.id.find(i.id)); assert.equal(people.surplus(host, KEY, i.def, hall.key), 2, 'a shop may sell both') }
assert.ok(people.spare(host, KEY, 'wood') > 0); assert.equal(people.spare(host, KEY, 'fiber'), 0); assert.equal(people.spare(host, KEY, 'dust'), 0); assert.equal(people.spare(host, 'nowhere', 'wood'), 0)
// Their shop has those to sell, and no line for the hundreds there are none of.
{
  const keeper = () => w.people(T, 'shopkeeper').find(f => db.station.key.find(f.key)?.kind)
  w.until('a shopkeeper', 20 * 60, () => !!keeper(), look)
  const {stand} = people.counter(host, keeper().key); assert.deepEqual([...stand.sells].sort(), [...new Set(shelf().map(i => i.def))].sort()); for (const def of stand.sells) assert.equal(stand.spare(def), 2)
}
const before = shelf().map(i => i.id).sort().join()
w.run(5 * 60, look)
assert.equal(shelf().map(i => i.id).sort().join(), before, 'and no more than that')
// One is sold: that one is made again, and no third of the others.
const [sold] = shelf(); db.item.id.delete(sold.id)
w.until('another in its place', 20 * 60, full, look); assert.equal(shelf().filter(i => i.def === sold.def).length, 2)
// Another day: what lies there stays and is for sale, and nothing is made until there is room for it.
{
  const day = Number(w.clock / 86_400_000_000n), of = n => todays(charms, hall.key, n, 6).map(r => r.name), lies = shelf().map(i => i.id).sort().join()
  assert.ok(!of(day).some(n => of(day + 1).includes(n)), 'three others tomorrow')
  w.clock += 86_400_000_000n; w.run(120, look); assert.equal(shelf().map(i => i.id).sort().join(), lies, 'nothing of yesterday’s is taken away')
  const [first] = shelf(); db.item.id.delete(first.id); w.until('one of tomorrow’s', 20 * 60, full, look)
  assert.ok(of(day + 1).includes(shelf().find(i => !lies.split(',').includes(String(i.id))).def))
}
// With no more wood than it has a use for there is none for that, whoever set out to make it.
{
  for (const i of shelf().filter(charm)) db.item.id.delete(i.id)
  const poor = () => { const row = db.town.key.find(KEY), {need, keep} = db.townNeed.key.find([...db.townNeed.iter()].find(r => r.town === KEY && r.resource === 'wood').key); db.town.key.update({...row, wood: Math.min(row.wood, Math.max(keep, need - row.warWood) + 4)}) }
  poor(); w.run(5 * 60, poor)
  assert.equal(shelf().filter(charm).length, 0, 'it can’t spare any'); assert.ok(![...db.craft.iter()].some(c => c.town === KEY && c.paid))
}
console.log('PASS towns-wares: ' + paid + ' made, out of ' + LIST + ' kinds; at most ' + most + ' at once')
