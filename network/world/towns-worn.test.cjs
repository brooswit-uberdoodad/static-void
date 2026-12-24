// What somebody has on counts towards the set of their next job (goods.ts setFrom, townsfolk.ts employ, graduate).
//   worn     The town puts by only what they lack. They keep the very pieces they wear, and what the job has no use for in their own pack.
//   kept     That is theirs over a restart, and nobody else's: the town gets none of it. Handed out and never made, it is nothing a shelf or a
//            fence takes. With no place left in their pack a piece lies at their feet, and one they were
//            only handed is gone. Dead, they leave each piece once.
//   whole    A set is still whole, or nobody goes: not in less, and not in what was only handed to them.
//   who      Of two, the one it makes whole goes, though the other is nearer.
//   pieces   Every tick: each piece somebody made is there once, and no other is.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-worn.test.cjs
'use strict'
const assert = require('node:assert/strict')
const stage = require('./fixtures/homes.cjs')
const ROOM = 'alpha', HAND = 'kit0.mainHand', CLUB = 'staff', COAT = 'clothes', SWORD = 'sword'
const change = pack => {
  const t = pack.towns
  t.raid = {size: 2, first: 36_000, for: 120}
  t.start = {...t.start, gold: 3000, wood: 2000, metal: 400, food: 2000, stone: 800}
  t.buildings.house.homes = 12
  // They are made where neither town has a building: the only ones there are come from this test.
  t.buildings.forge = {structure: 'farm', recipes: [CLUB, COAT, SWORD].map(item => ({name: item, from: item === SWORD ? {metal: 10} : {wood: 10}, items: {[item]: 1}, seconds: 10, station: ['bench']}))}
  for (const town of t.towns) {
    const n = town.name, unit = role => town.units.find(u => u.role === role)
    delete t.buildings.hall.jobs[n + '-guard']; delete t.buildings.hall.jobs[n + '-militia'] // so all of them learn it at one building
    Object.assign(unit('militia'), {kit: [{[HAND]: CLUB, chest: COAT}], least: [HAND], places: 3})
    Object.assign(unit('guard'), {from: [n + '-militia'], kit: [{[HAND]: SWORD, chest: COAT}], cooldown: 1, places: 3, station: ['drill']})
  }
}
const ruled = source => source.replace("  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n  clothes: {slots:['chest']},\n  staff: {hand:'two', equipment:'staff'},")
const {open} = stage({coast: true, gather: true, metal: 400, stations: true, change, ruled})
const w = open(ROOM), {db, host} = w, {made, asideFor, onShelf, countOf} = w.holdings
const N = w.sites[0].name, T = ROOM + '/' + N, unitOf = f => f.unit.split('-').at(-1)
const of = unit => w.people(N).filter(f => unitOf(f) === unit), going = unit => [...db.hiring.iter()].filter(r => r.town === T && r.unit === N + '-' + unit)
const on = f => Object.fromEntries([...db.item.iter()].filter(i => i.owner === 'npc:' + f.key && !i.slot.startsWith('pack:')).map(i => [i.slot, i]))
const wears = f => Object.fromEntries(Object.entries(on(f)).map(([slot, i]) => [slot, i.def]))
const packed = f => Object.fromEntries([...db.item.iter()].filter(i => i.owner === 'npc:' + f.key && i.slot.startsWith('pack:')).map(i => [i.slot, i]))
const mine = new Map(), seen = new Set(), before = new Set([...db.item.iter()].map(i => i.id)) // what the player came with
let shelf
const lay = item => { const id = made(host, ROOM, T, item, shelf); mine.set(id, item); return id }
/** Every tick: the books, every piece there once, and no guard in less than a whole set of them. */
const look = () => {
  w.books()
  const there = [...db.item.iter()].filter(i => [CLUB, COAT, SWORD].includes(i.def) && !before.has(i.id) && !db.issued.id.find(i.id))
  assert.deepEqual(there.map(i => [i.id, i.def]).sort(), [...mine].sort(), 'each piece somebody made, once')
  for (const f of of('guard')) if (!seen.has(f.key)) { seen.add(f.key); assert.deepEqual(wears(f), {[HAND]: SWORD, chest: COAT}, 'whole as they start') }
}
const becomes = f => { w.until('they learn it', 240, () => unitOf(db.folk.key.find(f.key)) === 'guard', look); return on(db.folk.key.find(f.key)) }
const quiet = why => { w.run(60, look); assert.equal(going('guard').length, 0, why) }

w.until('a town with its barracks up', 40 * 60, () => (shelf = w.works(N, 'barracks').find(k => k.finished)?.key) && of('worker').length > 2, look)

// ---- One in club and coat, one with a club alone ----
lay(CLUB); lay(COAT)
w.until('one in a coat', 300, () => of('militia').length === 1, look)
const [dressed] = of('militia'); assert.deepEqual(wears(dressed), {[HAND]: CLUB, chest: COAT})
lay(CLUB)
w.until('and one without', 300, () => of('militia').length === 2, look)
const bare = of('militia').find(f => f.key !== dressed.key); assert.deepEqual(wears(bare), {[HAND]: CLUB})

// ---- A sword, and no coat but the one that is worn: that one goes, in it ----
quiet('no sword, no guard')
const was = on(dressed), gold = lay(SWORD)
w.until('somebody sets out for it', 60, () => going('guard').length === 1, look)
assert.equal(going('guard')[0].key, dressed.key, 'who is whole with it')
assert.deepEqual(countOf(host, asideFor(dressed.key)), {[SWORD]: 1}, 'only what they lack is put by')
const now = becomes(dressed)
assert.deepEqual([now[HAND].id, now.chest.id], [gold, was.chest.id], 'that sword, and the very coat they had on')
const club = was[HAND].id, holds = (d = db) => { const {owner, slot, def} = d.item.id.find(club); return [owner, slot, def] }, theirs = ['npc:' + dressed.key, 'pack:7', CLUB]
assert.deepEqual(holds(), theirs, 'and their old club, the same one, is still theirs, in their pack')
assert.equal(countOf(host, w.holdings.stockOf(T))[CLUB], undefined, 'the town has it nowhere')
assert.deepEqual(countOf(host, asideFor(dressed.key)), {})

// ---- Another sword is not enough for who has no coat, nor is a coat that was only handed to them ----
quiet('nobody takes up a job with a club of somebody else’s'); assert.equal(of('militia').length, 1); assert.deepEqual(holds(), theirs)
lay(CLUB)
w.until('the town needs another for the next', 300, () => of('militia').length === 2, look)
lay(SWORD); quiet('nobody goes in less')
const lent = made(host, ROOM, T, COAT, shelf); db.issued.insert({id: lent}); db.item.id.update({...db.item.id.find(lent), owner: 'npc:' + bare.key, slot: 'chest'})
quiet('nor in what no town made')
db.item.id.delete(lent); db.issued.id.delete(lent)
const coat = lay(COAT)
w.until('with a coat there too, somebody goes', 60, () => going('guard').length === 1, look)
const next = db.folk.key.find(going('guard')[0].key)
{
  // Published again on the way: they come by it all the same.
  const again = open(ROOM, {from: w})
  again.until('they learn it there', 240, () => again.db.folk.key.find(next.key).unit === N + '-guard')
  const all = [...again.db.item.iter()]
  assert.deepEqual(all.filter(i => i.owner === 'npc:' + next.key).map(i => i.def).sort(), [COAT, CLUB, SWORD].sort(), 'with the club they had')
  assert.deepEqual(holds(again.db), theirs, 'and the first still has theirs')
  assert.deepEqual(all.filter(i => mine.has(i.id)).map(i => i.id).sort(), [...mine.keys()].sort(), 'all of it is there, once')
  assert.equal(new Set(all.map(i => i.id)).size, all.length)
}
assert.equal(becomes(next).chest.id, coat, 'put by for them, or on them before') // fitAt gives one to who lacks it
assert.equal(onShelf(host, T, shelf, COAT).length, 0)
assert.equal(seen.size, 2)

// ---- A pack with no place left, and a coat that was only handed to them ----
lay(CLUB); w.until('two in arms', 300, () => of('militia').length === 2, look) // a town keeps the last one
const give = (f, def, slot) => { const id = made(host, ROOM, T, def, shelf); db.item.id.update({...db.item.id.find(id), owner: 'npc:' + f.key, slot}); return id }
for (const f of of('militia')) if (!on(f).chest) db.issued.insert({id: give(f, COAT, 'chest'), roomId: ROOM, at: 0n})
lay(SWORD); lay(COAT)
w.until('and one of them sets out', 120, () => going('guard').length === 1, look)
const third = db.folk.key.find(going('guard')[0].key)
{
  // They find so much on the way that there is one place left for the two things that come off, and the coat among those was only handed to them.
  const old = on(third)[HAND].id, handed = on(third).chest.id, full = []; assert.ok(db.issued.id.find(handed))
  for (let n = 3; n < 7; n++) { const id = give(third, CLUB, 'pack:' + n); mine.set(id, CLUB); full.push(id) }
  const has = becomes(third), at = id => db.item.id.find(id), carried = f => [...db.item.iter()].filter(i => i.owner === 'npc:' + f.key)
  assert.deepEqual([has[HAND].def, has.chest.def], [SWORD, COAT])
  assert.deepEqual([at(old).owner, at(old).slot], ['npc:' + third.key, 'pack:7'], 'their club has the last place')
  assert.equal(at(handed), undefined, 'and what they were handed is not left for anybody to find')
  assert.ok(full.every(id => at(id).owner === 'npc:' + third.key), 'nothing else moved')

  // ---- Dead ----
  const spare = give(third, COAT, 'pack:0'); db.issued.insert({id: spare, roomId: ROOM, at: 0n}); db.item.id.update({...at(full[0]), slot: 'pack:1'}); db.item.id.update({...at(spare), slot: 'pack:3'})
  assert.ok(!w.holdings.shelve(host, spare, w.holdings.fenceOf(T)) && !w.holdings.shelve(host, spare, w.holdings.stockOf(T)), 'handed out and put away, it is nothing the town can have or sell')
  const keeps = carried(third).filter(i => i.id !== spare).map(i => i.id); assert.equal(keeps.length, 7)
  w.kill(third); w.run(1)
  assert.deepEqual(carried(third), [], 'nothing stays with them'); assert.equal(at(spare), undefined, 'that is gone with them')
  assert.ok(keeps.every(at), 'each piece somebody made is still there')
  assert.deepEqual([...db.item.iter()].filter(i => mine.has(i.id)).map(i => i.id).sort(), [...mine.keys()].sort(), 'once')
}

// ---- No place left at all ----
{
  lay(CLUB); w.until('two in arms again', 300, () => of('militia').length === 2, look)
  for (const f of of('militia')) for (let n = 3; n < 8; n++) mine.set(give(f, CLUB, 'pack:' + n), CLUB)
  const clubs = new Map(of('militia').map(f => [f.key, on(f)[HAND].id])); lay(SWORD); lay(COAT)
  w.until('one more sets out', 200, () => going('guard').length === 1, look)
  const f = db.folk.key.find(going('guard')[0].key), lies = () => db.item.id.find(clubs.get(f.key))
  w.until('they learn it', 240, () => unitOf(db.folk.key.find(f.key)) === 'guard', look)
  assert.equal(lies().owner, '', 'their old club lies at their feet, and the town has not taken it'); assert.deepEqual(wears(f), {[HAND]: SWORD, chest: COAT})
}
console.log(`PASS towns-worn: ${seen.size} guards, each whole as they started, and ${mine.size} pieces of gear that are all still there`)
