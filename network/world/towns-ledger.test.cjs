// What a town has, needs and keeps by, for whoever deals with it (townsfolk.ts
// deal, surplus, town_need; holdings.ts), and a saved world published again as a
// game that also deals in fiber and cloth and makes gear: nothing anybody has
// moves, and the town has none of the new ones yet, which isn't the same as never.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-ledger.test.cjs
'use strict'
const assert = require('node:assert/strict')
const stage = require('./fixtures/homes.cjs')
const FLAX = 734, ROOM = 'alpha', SEVEN = ['gold', 'wood', 'food', 'stone', 'ore', 'metal', 'gems']
const calm = p => { p.towns.raid = {size: 2, first: 7200, for: 120} }
const how = {coast: true, gather: true, stations: true}
const text = r => JSON.stringify(r, (_, v) => typeof v === 'bigint' ? String(v) : v), dump = (db, t) => [...db[t].iter()].map(text).sort()
const needs = (w, town) => Object.fromEntries([...w.db.townNeed.iter()].filter(r => r.town === town).map(r => [r.resource, r]))

// ---- The game as it is: seven resources ----
const old = stage({...how, change: calm}).open(ROOM)
old.run(6 * 60, old.books)
const names = old.sites.map(s => s.name), [N] = names, T = ROOM + '/' + N
for (const n of names) assert.deepEqual(Object.keys(needs(old, ROOM + '/' + n)).sort(), [...SEVEN].sort(), 'a row for each it deals in, and none for the rest')
assert.ok(!old.api.inside.people.stores(old.host, ROOM).some(r => r.resource === 'fiber' || r.resource === 'cloth'))
assert.equal(old.api.inside.people.deal(old.host, T, {takes: {cloth: 1}}), false, 'nor will it take what it has no use for')

// ---- Published again: fiber to pick, cloth to weave, swords to forge, and fighters who need one ----
const again = (pack, tiles) => {
  calm(pack)
  const t = pack.towns
  tiles.definitions.push({id: FLAX, halfX: 0, halfZ: 0, solidHeight: 0.7, boxes: [{width: 1, depth: 1, base: 0, height: 0.7, rgb: 5}]})
  t.deposits.push({object: FLAX, resource: 'fiber', count: 2, each: 40, again: 120}) // the last, so the others lie where they lay
  t.buildings.farm.recipes = [{name: 'cloth', from: {fiber: 10}, to: {cloth: 5}, seconds: 20, station: ['bench'], keep: 10}]
  t.buildings.barracks.recipes = [{name: 'sword', from: {metal: 10}, items: {sword: 1}, seconds: 600, station: ['drill']}] // longer than this looks
  for (const town of t.towns) {
    town.units.find(u => u.role === 'soldier').kit = [{'kit0.mainHand': 'sword'}]
    town.units.find(u => u.role === 'militia').cost.fiber = 10 // so there is a use for it before anybody weaves
  }
}
const {open, towns, check} = stage({...how, change: again})
const tables = ['town', 'townPlan', 'townSite', 'townBlocks', 'townWork', 'folk', 'npc', 'npcBody', 'station', 'felling', 'growth', 'burden', 'hiring', 'training', 'townStock', 'townNeed', 'item']
const saved = Object.fromEntries(tables.map(t => [t, dump(old.db, t)])), had = Object.fromEntries(names.map(n => [n, old.stores(n)]))
{
  const w = open(ROOM, {from: old}), {db} = w
  for (const f of [...db.folk.iter()]) db.folk.key.update({...f, nextAt: w.clock + 60_000_000n})
  for (const t of [...db.town.iter()]) db.town.key.update({...t, nextAt: w.clock + 60_000_000n})
  w.run(0.5)
  for (const t of tables) if (!['town', 'folk', 'npc', 'npcBody'].includes(t)) assert.deepEqual(dump(db, t), saved[t], t + ' is as it was saved')
  const who = d => [...d.folk.iter()].map(f => f.key + ' ' + f.unit + ' ' + d.npc.key.find(f.key).health).sort()
  assert.deepEqual(who(db), who(old.db), 'everybody is there, and as well as they were')
  for (const n of names) assert.deepEqual(w.stores(n), had[n], n + ' has what it had')
}
const w = open(ROOM, {from: old}), {db, host} = w, {people} = w.api.inside
const lines = () => Object.fromEntries(people.stores(host, ROOM).filter(r => r.town === T).map(r => [r.resource, r.amount + r.war]))
assert.deepEqual([lines().fiber, lines().cloth], [0, 0], 'none yet, and a line that says so')
w.run(5, w.books)
assert.deepEqual(Object.keys(needs(w, T)).sort(), [...SEVEN, 'fiber', 'cloth'].sort())
w.until('somebody brings the first fiber in', 25 * 60, () => names.some(n => w.stores(n).fiber > 0), w.books)
assert.ok(names.every(n => w.stores(n).cloth === 0), 'and nobody has cloth that nobody wove')
for (const n of names) for (const p of w.works(n).slice(0, 4)) assert.ok(saved.townPlan.includes(text(db.townPlan.key.find(p.key))), 'what stood stands')

// ---- need and keep ----
{
  // Told only when it changes, and never less because of what there is of it.
  let writes = 0, last = needs(w, T)
  const update = db.townNeed.key.update
  db.townNeed.key.update = row => { writes++; const was = db.townNeed.key.find(row.key); assert.ok(was.need !== row.need || was.keep !== row.keep); return update.call(db.townNeed.key, row) }
  w.run(20, w.books)
  db.townNeed.key.update = update
  for (const r of db.townNeed.iter()) assert.ok(Number.isInteger(r.need) && Number.isInteger(r.keep) && r.keep >= 0 && r.need >= r.keep, text(r))
  for (const t of [...db.town.iter()]) db.town.key.update({...t, nextAt: w.clock})
  last = needs(w, T)
  w.lose(() => { const row = db.townStock.key.find(needs(w, T).ore.key); db.townStock.key.update({...row, amount: row.amount + 5000}) })
  w.run(0.5)
  assert.ok(needs(w, T).metal.need >= last.metal.need && needs(w, T).ore.need >= last.ore.need, 'no less for having more')
  assert.ok(writes < 200, 'and not written every turn: ' + writes)
}

// ---- A deal: both sides of it, or neither ----
{
  const put = (what, amount, keep) => {
    const row = needs(w, T)[what]
    db.townNeed.key.update({...row, keep})
    const t = db.town.key.find(T)
    if (what === 'gold') db.town.key.update({...t, gold: amount}); else db.townStock.key.update({...db.townStock.key.find(row.key), amount})
  }
  for (const h of [...db.hiring.iter()]) db.hiring.key.delete(h.key)
  put('gold', 100, 40); put('metal', 30, 10); put('gems', 0, 0)
  const all = () => text(names.map(n => w.stores(n))), was = w.stores(N), before = all()
  for (const [why, bad] of Object.entries({'what it keeps': {gives: {gold: 61}}, 'one of two it can’t': {takes: {gems: 5}, gives: {gold: 60, metal: 21}}, 'none of it': {gives: {gems: 1}},
    'less than nothing': {takes: {gold: -5}}, 'half a thing': {gives: {gold: 0.5}},
    // What isn't a resource is no part of a deal that would do without it: the whole of it is off.
    'a resource there isn’t': {takes: {gold: 5, silver: 5}}, 'one to hand over': {takes: {gems: 5}, gives: {silver: 1}}, 'none of the unknown': {takes: {gems: 5, silver: 0}},
    'one with a name of its own': {takes: {gems: 5, constructor: 1}}, 'a number in words': {takes: {gems: '5'}}, 'no number': {takes: {gems: NaN}}, 'no end of it': {takes: {gems: Infinity}},
    'nothing said': {takes: {gems: undefined}}, 'a list': {takes: [5]}, 'none': {takes: null}, 'more than one deal is for': {takes: {gems: 100001}}, 'less than nothing to hand over': {gives: {gold: -1}},
    'nothing': {}, 'nothing either way': {takes: {gems: 0}, gives: {gold: 0}}, 'gold for gold': {takes: {gold: 5}, gives: {gold: 4}}})) {
    assert.equal(people.deal(host, T, bad), false, why); assert.equal(all(), before, why + ': nothing changed')
  }
  // A town's stores count so far and no further, both purses together. What fits to the last of it is taken, and one more isn't.
  for (const what of ['gold', 'gems']) {
    const row = () => what === 'gold' ? db.town.key.find(T) : db.townStock.key.find(needs(w, T).gems.key), purse = what === 'gold' ? ['gold', 'warGold'] : ['amount', 'war']
    const was = row(), set = (a, b) => (what === 'gold' ? db.town : db.townStock).key.update({...row(), [purse[0]]: a, [purse[1]]: b}), both = () => row()[purse[0]] + row()[purse[1]]
    assert.ok(purse.every(p => p in was), what + ' is where this looks')
    for (const [a, b] of [[0xffffffff - 10, 5], [5, 0xffffffff - 10]]) {
      set(a, b); const full = all()
      assert.equal(people.deal(host, T, {takes: {[what]: 6}}), false, 'more ' + what + ' than it can count'); assert.equal(all(), full)
      assert.equal(people.deal(host, T, {takes: {[what]: 5}}), true); assert.equal(both(), 0xffffffff)
      assert.ok(purse.every(p => row()[p] >= 0 && row()[p] <= 0xffffffff))
    }
    set(was[purse[0]], was[purse[1]])
  }
  assert.equal(all(), before)
  assert.equal(people.deal(host, ROOM + '/nowhere', {gives: {}}), false)
  const other = w.stores(names[1])
  assert.equal(people.deal(host, T, {takes: {gems: 5, fiber: 7}, gives: {gold: 60, metal: 20}}), true)
  const now = w.stores(N)
  assert.deepEqual(['gems', 'fiber', 'gold', 'metal'].map(r => now[r] - was[r]), [5, 7, -60, -20])
  assert.deepEqual(w.stores(names[1]), other, 'each town has its own')
  assert.equal(people.deal(host, T, {gives: {gold: 1}}), false, 'and what is left is what it keeps')
}

// ---- Gear it has made: what is over the floor, and a set put aside comes back once ----
{
  const {made, setAside, stockOf, asideFor, piecesOf, countOf, shelve} = w.holdings
  const up = () => names.find(n => w.works(n, 'barracks')[0]?.finished)
  w.until('one of them has its barracks up', 25 * 60, () => !!up(), w.books)
  const N = up(), T = ROOM + '/' + N, rival = names.find(n => n !== N)
  const barracks = w.works(N, 'barracks')[0], spare = () => people.surplus(host, T, 'sword', barracks.key), ids = []
  const points = 3 // the places to drill in its armory
  for (let i = 0; i < points; i++) ids.push(made(host, ROOM, T, 'sword', barracks.key))
  assert.equal(spare(), 0, 'one for each place is not for sale')
  ids.push(made(host, ROOM, T, 'sword', barracks.key))
  assert.equal(spare(), 1)
  assert.equal(people.surplus(host, ROOM + '/' + rival, 'sword', barracks.key), 0, 'nor is it another town’s')
  const f = w.people(N, 'folk')[0] ?? w.people(N)[0], set = {'kit0.mainHand': 'sword'}
  const from = () => people.fitting(host, db.town.key.find(T), db.townWork.key.find(barracks.key))
  assert.ok(setAside(host, f.key, set, barracks.key, from()))
  assert.equal(spare(), 1, 'whoever has theirs has the place it was for')
  assert.deepEqual([countOf(host, stockOf(T)), countOf(host, asideFor(f.key))], [{sword: 3}, {sword: 1}])
  assert.equal(setAside(host, f.key, {...set, 'kit0.offHand': 'shield'}, barracks.key, from()), false); assert.deepEqual(countOf(host, asideFor(f.key)), {sword: 1}, 'whole, or not at all')
  // They die on the way there: it goes back, the same piece, once.
  w.kill(f); w.run(8)
  assert.ok(!db.folk.key.find(f.key), 'gone')
  assert.deepEqual(piecesOf(host, stockOf(T)).filter(i => i.def === 'sword').map(i => i.id), ids)
  assert.deepEqual(countOf(host, asideFor(f.key)), {})
  assert.equal(spare(), 1)
  // What somebody was sent into the world with was never made, and is nobody's to put on a shelf.
  const issued = [...db.item.iter()].find(i => db.issued.id.find(i.id))
  if (issued) { assert.equal(shelve(host, issued.id, stockOf(T)), false); assert.deepEqual(db.item.id.find(issued.id), issued) }
  // Nobody in the room sees or can pick up what is in store.
  for (const i of piecesOf(host, stockOf(T))) assert.ok(i.scope !== ROOM && i.owner !== '')
}

// ---- Two shops with a place each: what one sells is on its own shelf, over what its own place needs ----
{
  // The same towns, where somebody can learn to fight at a farm and at the smelter: each has one bench for it, and it takes a bow.
  const next = stage({...how, change: (pack, tiles) => {
    again(pack, tiles)
    for (const town of pack.towns.towns) town.units.push({creature: town.name + '-archer', role: 'soldier', at: 'farm', cost: {gold: 60}, seconds: 10, equipment: 'bow', health: 3, station: ['bench'], kit: [{'kit0.mainHand': 'bow'}]})
    pack.towns.buildings.smelter.jobs = Object.fromEntries(pack.towns.towns.map(({name}) => [name + '-archer', 1]))
    pack.towns.buildings.farm.recipes.push({name: 'bow', from: {wood: 10, metal: 1}, items: {bow: 1}, seconds: 10, station: ['bench']})
  }}).open(ROOM, {from: w}), {db, host} = next, {people} = next.api.inside, {made, setAside, giveBack, shelve, onShelf, stockOf, piecesOf} = next.holdings
  const N = names.find(n => ['farm', 'smelter'].every(b => next.works(n, b)[0]?.finished)), T = ROOM + '/' + N, town = () => db.town.key.find(T)
  assert.ok(N, 'one of them has both up')
  const [A, B] = ['farm', 'smelter'].map(b => next.works(N, b)[0].key), spare = key => people.surplus(host, T, 'bow', key), make = key => made(host, ROOM, T, 'bow', key)
  // Three in the town, all on one shelf: two of them are for sale there, and the other shop has nothing.
  const three = [make(A), make(A), make(A)]
  assert.deepEqual([spare(A), spare(B)], [2, 0]); assert.deepEqual(onShelf(host, T, B, 'bow'), []); assert.deepEqual(onShelf(host, T, A, 'bow').map(i => i.id), three)
  // Two and one: one to sell where there are two, and the other keeps its only one.
  shelve(host, three[2], stockOf(T), B)
  assert.deepEqual([spare(A), spare(B)], [1, 0])
  assert.deepEqual(['hall', 'barracks'].map(b => next.works(N, b)[0]).map(o => o ? people.surplus(host, T, 'bow', o.key) : 0), [0, 0], 'nor has a building with none on its shelf')
  assert.equal(people.surplus(host, T, 'bow', 'nowhere'), 0)
  const other = names.find(n => n !== N && next.works(n, 'farm')[0]); if (other) assert.equal(people.surplus(host, T, 'bow', next.works(other, 'farm')[0].key), 0, 'a shop of another town')
  const [one, two] = [...next.people(N, 'folk'), ...next.people(N)].map(f => f.key), bow = {'kit0.mainHand': 'bow'}, from = key => people.fitting(host, town(), db.townWork.key.find(key))
  // Stock two, a sale and then somebody who learns: both. The other way round too, and never a third.
  assert.equal(spare(A), 1); shelve(host, onShelf(host, T, A, 'bow')[0].id, 'fence:' + T); assert.equal(spare(A), 0)
  assert.ok(setAside(host, one, bow, A, from(A))); assert.deepEqual([spare(A), spare(B)], [0, 0])
  giveBack(host, T, one); shelve(host, three[0], stockOf(T), A); assert.equal(spare(A), 1)
  assert.ok(setAside(host, one, bow, A, from(A))); assert.equal(spare(A), 1); shelve(host, onShelf(host, T, A, 'bow')[0].id, 'fence:' + T); assert.equal(spare(A), 0)
  // A is empty now and B has just its own: nobody takes that to be fitted out at A, and at B they do.
  assert.deepEqual(from(A), []); assert.ok(!setAside(host, two, bow, A, from(A))); assert.equal(onShelf(host, T, B, 'bow').length, 1)
  // With two at B there is one for A, but nobody has it there before somebody has carried it over (towns-carried). It is A's from then on, also when they don't come for it.
  make(B); assert.deepEqual(from(A), []); assert.ok(!setAside(host, two, bow, A, from(A)))
  shelve(host, onShelf(host, T, B, 'bow')[1].id, stockOf(T), A); assert.equal(from(A).length, 1); assert.ok(setAside(host, two, bow, A, from(A))); assert.deepEqual([spare(A), spare(B)], [0, 0])
  giveBack(host, T, two); assert.equal(onShelf(host, T, A, 'bow').length, 1); assert.equal(onShelf(host, T, B, 'bow').length, 1)
  // What a building that is gone has left is for whoever needs it.
  const left = made(host, ROOM, T, 'bow', T + '/gone'); assert.equal(spare(A), 1, 'the place there is somebody’s already')
  assert.deepEqual(from(B).map(i => i.id), [onShelf(host, T, B, 'bow')[0].id], 'its own, and nothing from afar')
  next.run(1.5); assert.equal(db.item.id.find(left).slot, next.works(N, 'hall')[0].key, 'the hall has it, and from there it goes on')
  assert.equal(new Set([...db.item.iter()].map(i => i.id)).size, [...db.item.iter()].length)
}
// ---- A new world: the old one's stores go with it ----
assert.ok([...db.item.iter()].some(i => /^stock:/.test(i.owner)))
people.clear(host, ROOM)
assert.equal([...db.townNeed.iter()].length, 0)
assert.ok(![...db.item.iter()].some(i => /^(stock|aside|fence):/.test(i.owner)), 'no gear without its town')

for (const [change, why] of [[u => { u.kit = [{'kit0.mainHand': 'pike'}] }, /nobody makes/]]) {
  const bad = JSON.parse(JSON.stringify(towns)); change(bad.towns[0].units.find(u => u.role === 'soldier')); assert.throws(() => check(bad), why)
}
console.log(`PASS towns-ledger: ${names.length} saved towns kept all they had, ${w.ledger.ticks} ticks on the books, fiber 0, then ${w.ledger.got.fiber} picked`)
