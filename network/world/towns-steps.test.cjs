// How a town's people go from one job to another (steps.ts, townsfolk.ts employ,
// graduate): only with a set of gear the town really has, once each kind of
// building, at a place in it, paid for there. They keep the job they have until
// then, and it is open again for somebody else after.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-steps.test.cjs
'use strict'
const assert = require('node:assert/strict')
const stage = require('./fixtures/homes.cjs')
const ROOM = 'alpha', REST = 90, SWORD = 'sword'
const change = pack => {
  const t = pack.towns
  t.raid = {size: 2, first: 7200, for: 120}
  t.start = {...t.start, gold: 3000, wood: 2000, metal: 400, food: 2000, stone: 800}
  t.buildings.house.homes = 12 // beds for whoever takes the jobs others leave
  // They are forged where neither town has a building: the only ones there are come from this test.
  t.buildings.forge = {structure: 'farm', recipes: [{name: SWORD, from: {metal: 10}, items: {[SWORD]: 1}, seconds: 10, station: ['bench']}]}
  for (const town of t.towns) {
    delete t.buildings.hall.jobs[town.name + '-guard'] // so all of them learn it at one building
    const n = town.name, unit = role => town.units.find(u => u.role === role)
    // A guard was militia, and is one with a sword; a keeper was a worker; a knight was a guard, and learns it elsewhere.
    Object.assign(unit('guard'), {from: [n + '-militia'], kit: [{'kit0.mainHand': SWORD}], cooldown: REST, places: 5, station: ['drill']})
    town.units.push(
      {creature: n + '-keeper', role: 'shopkeeper', at: 'farm', station: ['bench'], from: [n + '-worker'], cost: {gold: 25}, seconds: 6, equipment: '', health: 3, places: 1},
      {creature: n + '-knight', role: 'soldier', at: 'smelter', station: ['bench'], from: [n + '-guard'], cost: {gold: 60, metal: 20}, seconds: 6, equipment: 'sword', health: 5, places: 1, rest: 0.6})
  }
}
const {open, towns} = stage({coast: true, gather: true, metal: 400, stations: true, change})
const w = open(ROOM), {db, host} = w, {made, stockOf, asideFor, piecesOf, countOf} = w.holdings
const names = w.sites.map(s => s.name), stood = {}
const unitOf = f => f.unit.split('-').at(-1), of = (n, unit) => w.people(n).filter(f => unitOf(f) === unit)
const going = (n, unit) => [...db.hiring.iter()].filter(r => r.town === ROOM + '/' + n && r.unit === n + '-' + unit)
const been = f => db.career.key.find(f.key)?.been
let most = 0
/** Every tick: the books, and nothing nobody made. */
const look = () => {
  w.books()
  for (const i of db.item.iter()) if (i.def === SWORD && i.owner.includes(':') && !db.issued.id.find(i.id)) assert.ok(swords.has(i.id), 'a sword nobody made')
  for (const n of names) most = Math.max(most, going(n, 'guard').length)
}
const swords = new Set(), forge = n => { const id = made(host, ROOM, ROOM + '/' + n, SWORD, w.works(n, 'barracks')[0].key); swords.add(id); return id }
w.until('a town with its barracks up, militia, and workers to spare', 40 * 60, () => names.some(n => w.works(n, 'barracks')[0]?.finished && of(n, 'militia').length > 2 && of(n, 'worker').length), look)
const N = names.find(n => w.works(n, 'barracks')[0]?.finished && of(n, 'militia').length > 2), T = ROOM + '/' + N, other = names.find(n => n !== N)
const barracks = w.works(N, 'barracks')[0]

// ---- Without a sword nobody is a guard, and nobody waits for one ----
w.run(60, look)
assert.equal(of(N, 'guard').length + going(N, 'guard').length, 0, 'no sword, no guard')
assert.ok(![...db.career.iter()].some(r => r.been.includes('barracks')))

// ---- One sword, one guard: the same person, that very sword, once it is paid for there ----
const id = forge(N), holding = () => w.people(N).filter(f => ['militia', 'guard'].includes(unitOf(f))).length, held = holding(), militia = of(N, 'militia').length
w.until('somebody sets out for it', 30, () => going(N, 'guard').length === 1, look)
const row = going(N, 'guard')[0], who = db.folk.key.find(row.key), was = db.npc.key.find(row.key)
assert.equal(unitOf(who), 'militia', 'still what they were')
assert.equal(db.item.id.find(id).owner, asideFor(who.key), 'the sword is put by for them')
assert.deepEqual(countOf(host, stockOf(T)), {}, 'and for nobody else')
assert.equal(w.api.inside.people.surplus(host, T, SWORD, barracks.key), 0)
assert.ok(holding() >= held, 'nobody less to hold the town meanwhile')
let at
w.until('they learn it', 180, () => {
  if (db.hiring.key.find(who.key)) { const b = db.npcBody.key.find(who.key), s = db.station.key.find(who.key); at = {work: s?.work, kind: s?.kind, job: db.folk.key.find(who.key).job, paid: db.hiring.key.find(who.key).until > 0n}; return false }
  return true
}, look)
assert.deepEqual(at, {work: barracks.key, kind: 'drill', job: 'learn', paid: true}, 'at a place to drill, and paid for')
const now = db.folk.key.find(who.key)
assert.equal(unitOf(now), 'guard'); assert.equal(now.key, who.key); assert.equal(db.npc.key.find(who.key).creature, N + '-guard')
assert.deepEqual([db.item.id.find(id).owner, db.item.id.find(id).slot], ['npc:' + who.key, 'kit0.mainHand'], 'the very sword')
assert.equal(db.npcBody.key.find(who.key).equipment, 'item:' + SWORD)
assert.equal(been(now), 'barracks')
assert.ok(![...db.item.iter()].some(i => i.owner === asideFor(who.key)), 'nothing left put by')

// ---- That building rests, and the job they left is somebody else's ----
const ready = db.facility.key.find(barracks.key).ready
assert.ok(ready > w.clock && ready <= w.clock + BigInt(REST) * 1_000_000n)
const second = forge(N)
{
  // Published again meanwhile: it rests as long as it did, and everybody is what they were.
  const again = open(ROOM, {from: w})
  again.run(REST / 2)
  assert.equal(again.db.facility.key.find(barracks.key).ready, ready)
  assert.ok(![...again.db.hiring.iter()].some(r => r.unit === N + '-guard' && r.town === T), 'nobody while it rests')
  assert.equal(again.db.folk.key.find(who.key).unit, N + '-guard'); assert.equal(again.db.item.id.find(id).owner, 'npc:' + who.key)
}
w.until('it has rested', REST + 5, () => { assert.ok(!going(N, 'guard').length || w.clock >= ready); return w.clock >= ready }, look)
w.until('militia in their place, and a second guard', 6 * 60, () => of(N, 'guard').length === 2, look)
assert.equal(db.item.id.find(second).owner.slice(0, 4), 'npc:')
assert.equal(most, 1, 'one at a time where it rests after')
w.until('others take the jobs they left', 10 * 60, () => of(N, 'militia').length >= militia, look)

// ---- A sale and a promotion of the same stock: one sword over is sold or worn, never both ----
const {people} = w.api.inside
{
  assert.equal(of(other, 'guard').length, 0, 'the other town has its own stores, and no sword')
  const at = barracks.key, {shelve, fenceOf, onShelf} = w.holdings, spare = () => people.surplus(host, T, SWORD, at), shelf = () => onShelf(host, T, at, SWORD).length
  const sell = () => { assert.ok(spare() > 0); shelve(host, onShelf(host, T, at, SWORD).at(-1).id, fenceOf(T)) }
  assert.equal(shelf(), 0)
  assert.equal(people.surplus(host, ROOM + '/' + other, SWORD, w.works(other, 'hall')[0].key), 0)
  /** One more sets out for it, and comes by it. */
  let last
  const sets = (what, within = REST + 90) => { w.until(what, within, () => going(N, 'guard').length === 1, look); last = going(N, 'guard')[0].key }
  const has = () => { w.until('and has it', 180, () => !db.hiring.key.find(last), look); assert.notEqual(unitOf(db.folk.key.find(last)), 'militia') }
  // Three can drill there at once, so three swords stay. The fourth may go.
  for (let i = 0; i < 3; i++) forge(N)
  assert.equal(spare(), 0, 'out of stock, with three there')
  sets('the third sets out all the same'); assert.deepEqual([shelf(), spare()], [2, 0], 'theirs is one of the three')
  has(); assert.deepEqual([shelf(), spare()], [2, 0])
  // One over: first somebody sets out, and then it is sold.
  forge(N); forge(N); assert.deepEqual([shelf(), spare()], [4, 1])
  sets('the fourth sets out'); assert.deepEqual([shelf(), spare()], [3, 1])
  sell(); assert.deepEqual([shelf(), spare()], [2, 0], 'sold once, and theirs is still theirs')
  has()
  // And the other way about.
  forge(N); forge(N); sell(); assert.deepEqual([shelf(), spare()], [3, 0])
  sets('the fifth sets out after the sale', 15 * 60); assert.deepEqual([shelf(), spare()], [2, 0])
  has()
}

// ---- A worker who keeps a stall is replaced by another ----
w.until('a keeper', 20 * 60, () => of(N, 'keeper').length >= 1, look)
const keeper = of(N, 'keeper')[0]
assert.equal(been(keeper), 'farm')
assert.equal(db.station.key.find(keeper.key).kind, 'bench', 'and has a place of their own')
w.until('as many workers as it can’t do without', 10 * 60, () => of(N, 'worker').length >= towns.folk.hands, look)
assert.ok(w.works(N, 'farm').every(f => people.holders(host, f.key).filter(r => r.unit === N + '-keeper').length <= 1), 'one to a shop')

// ---- A knight was a guard, at another kind of building; the last guard stays one ----
w.until('a knight', 40 * 60, () => of(N, 'knight').length === 1, look)
const knight = of(N, 'knight')[0]
assert.equal(been(knight), 'barracks,smelter')
assert.ok(of(N, 'guard').length >= 1, 'there is always a guard')
w.run(120, look)
assert.ok(of(N, 'guard').length >= 1)

console.log(`PASS towns-steps: ${N} has ${w.people(N).map(unitOf).sort().join(' ')}, ${swords.size} swords made and as many there, ${w.ledger.ticks} ticks on the books`)
