// What a town gathers besides gold, wood and what its fields grow, what it makes
// of it, and what it pays for its ground (towns.ts deposits, makes and land):
//   1. What a world pack may say of them.
//   2. Where deposits lie: by each town, clear of its walls and of each other,
//      and where they were when a later pack has more of them or more kinds.
//   3. A stroke at one: from beside it, by its own town, a kind at a time. Ore
//      is gone once it is dug; berries grow again.
//   4. Both towns on both coast worlds, from one resident and none of any of it:
//      stone for the walls, ore smelted into metal, and only from that guards and
//      soldiers, gems for what is learnt, berries for the table. Every tick all
//      seven resources are accounted for (fixtures/homes.cjs), the ground of every
//      building and road among them, paid for once.
//   5. A batch waits while its smelter lies in ruins, and comes out once.
//   6. A resume keeps all of it, and a new host begins again.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-gather.test.cjs [alpha|beta]
'use strict'
const assert = require('node:assert/strict')
const {towns, check, open, out} = require('./fixtures/homes.cjs')({gather: true, coast: true, change: p => { p.towns.raid = {size: 2, first: 240, for: 120} }})
const {depositsAt, landOf} = require(out + '/check/towns.js'), survey = require(out + '/check/survey.js')
const MINUTE = 60, notes = [], kindOf = what => towns.deposits.findIndex(d => d.resource === what)

// ---- 1. The data ----
check(towns)
const bad = (change, why) => { const t = JSON.parse(JSON.stringify(towns)); change(t); assert.throws(() => check(t), why) }
bad(t => { delete t.folk }, /takes folk/)
bad(t => { t.deposits[0].object = 22 }, /flat solid object of one cell/) // the mine is three across
bad(t => { t.deposits[0].object = 700 }, /flat solid object of one cell/)
bad(t => { t.deposits[0].resource = 'gold' }, /hold stone, ore, gems, food or fiber/)
bad(t => { t.deposits[0].resource = 'metal' }, /hold stone, ore, gems, food or fiber/)
bad(t => { t.deposits[0].count = 16 }, /count of 1..15/)
bad(t => { t.deposits[1].again = 0 }, /again of 1/)
bad(t => { t.deposits = Array(17).fill(t.deposits[0]) }, /up to 16 kinds/)
bad(t => { t.land.sea = {gold: 1} }, /land has no sea/)
bad(t => { t.land.plot = {gold: -1} }, /land plot/)
bad(t => { t.buildings.smelter.makes.to = {ore: 1} }, /some of one thing from some of another/)
bad(t => { t.buildings.smelter.makes.from = {food: 1} }, /nothing from food/)
bad(t => { t.buildings.smelter.makes.seconds = 0 }, /a batch in 1..3600 seconds/)
bad(t => { t.deposits.shift() }, /which no town can come by/) // no ore, so no metal either
bad(t => { delete t.buildings.smelter; t.order = t.order.filter(n => n !== 'smelter') }, /metal, which no town can come by/)

// ---- 2. Where they lie ----
{
  const size = towns.size * 6, counts = {}
  let nearest = Infinity
  for (const seed of [21, 4242, ...Array.from({length: 30}, (_, i) => i + 1)]) for (const s of survey.townsOf(seed)) {
    const all = s.deposits, {site} = s
    for (const [kind, d] of towns.deposits.entries()) {
      const n = all.filter(o => o.kind === kind).length
      assert.ok(n <= d.count); counts[d.resource] = Math.min(counts[d.resource] ?? Infinity, n)
      if (seed === 21 || seed === 4242) assert.equal(n, d.count, s.name + ' has all its ' + d.resource + ' on ' + seed)
    }
    for (const [i, d] of all.entries()) {
      const outside = Math.max(site.x - d.x, d.x - (site.x + size - 1), site.z - d.z, d.z - (site.z + size - 1))
      assert.ok(outside > 1 && outside < 40, 'just outside the walls')
      for (const e of all.slice(i + 1)) nearest = Math.min(nearest, Math.max(Math.abs(d.x - e.x), Math.abs(d.z - e.z)))
    }
    // The next version of the game has more of them, and other kinds after these.
    const good = (x, z) => (x * 7 + z * 13 + seed) % 5 > 0, key = d => d.kind + '@' + d.x + ',' + d.z
    const was = depositsAt(towns, site, seed, good).map(key)
    const more = {...towns, deposits: [...towns.deposits.map(d => ({...d, count: d.count + 3})), {...towns.deposits[0]}, {...towns.deposits[1]}]}
    const now = new Set(depositsAt(more, site, seed, good).map(key))
    assert.ok(was.every(k => now.has(k)), 'what was there stays')
  }
  assert.ok(nearest >= 2, 'with room to get by between them: ' + nearest)
  assert.ok(Object.values(counts).every(n => n > 0), 'some of every kind by every town: ' + JSON.stringify(counts))
}
// What the ground costs, by what is on it.
const [road, plot] = [towns.land.road.gold, towns.land.plot.gold]
for (const work of survey.townsOf(21)[0].plan.works) {
  const s = towns.structures[work.structure]
  assert.equal(landOf(towns, work).gold, work.kind === 'road' ? work.cells.length * road : s.width * s.depth * plot)
}

/** One room, from the first second. */
function play(room) {
  const w = open(room), {db, api} = w, names = w.sites.map(s => s.name), {perform, characterOf, sceneOf} = api.inside
  const at = () => Number(w.clock / 1_000_000n), role = f => w.unit(f.town.split('/')[1], f.unit).role
  w.run(1, w.books)

  // ---- 3. A stroke ----
  {
    const [n, other] = names, [f] = w.people(n), body = () => db.npcBody.key.find(f.key), before = {...body()}
    const lie = (what, name = n) => w.sites.find(s => s.name === name).deposits.find(d => d.kind === kindOf(what))
    const held = () => { const b = db.burden.key.find(f.key); return b?.amount ? b.resource + ' ' + b.amount : '' }
    const left = d => db.growth.key.find(room + '/' + n + '/deposit/' + d.x + ',' + d.z)?.left
    const act = d => {
      db.npcBody.key.update({...body(), readyAt: 0n})
      perform(w.host, characterOf(w.host, 'npc:' + f.key), {act: 'work', task: {on: 'deposit', x: d.x, z: d.z}}, sceneOf(w.host, room, true))
    }
    const stand = (d, off = 1) => db.npcBody.key.update({...body(), x: d.x + off + 0.5, z: d.z + 0.5, y: 0, vy: 0})
    const ore = lie('ore'), bush = lie('food'), {each} = towns.deposits[ore.kind], bite = towns.bite
    stand(ore, 4); act(ore); assert.equal(held(), '', 'not from afar')
    stand(ore); act({x: ore.x + 1, z: ore.z}); assert.equal(held(), '', 'nor where none lies')
    stand(lie('ore', other)); act(lie('ore', other)); assert.equal(held(), '', "nor the other town's")
    stand(ore); act(ore); assert.equal(held(), 'ore ' + bite); assert.equal(left(ore), each - bite)
    stand(bush); act(bush); assert.equal(held(), 'ore ' + bite, 'one kind at a time')
    stand(ore)
    const drop = () => db.burden.key.delete(f.key)
    for (let i = 0; i < 40; i++) { act(ore); if (db.burden.key.find(f.key)?.amount >= towns.load) drop() }
    drop(); act(ore)
    assert.deepEqual([held(), left(ore)], ['', 0], 'dug out')
    stand(bush)
    const {each: berries, again} = towns.deposits[bush.kind]
    for (let i = 0; i < 9; i++) act(bush)
    assert.deepEqual([held(), left(bush)], ['food ' + berries, 0], 'picked bare')
    drop()
    const row = db.growth.key.find(room + '/' + n + '/deposit/' + bush.x + ',' + bush.z), oreRow = db.growth.key.find(room + '/' + n + '/deposit/' + ore.x + ',' + ore.z)
    assert.deepEqual([row.at, oreRow.at], [w.clock + BigInt(again) * 1_000_000n, 0n])
    const now = w.clock
    w.host.timestamp.microsSinceUnixEpoch = row.at - 1n; act(bush); assert.equal(held(), '', 'not before it has grown')
    w.host.timestamp.microsSinceUnixEpoch = row.at; act(bush); assert.equal(held(), 'food ' + bite, 'and then it has'); assert.equal(left(bush), berries - bite)
    act(ore); w.host.timestamp.microsSinceUnixEpoch = now; drop()
    db.npcBody.key.update({...before}); for (const g of [...db.growth.iter()]) db.growth.key.delete(g.key)
    w.lose(() => {})
  }

  // ---- 4. From nothing ----
  const marks = Object.fromEntries(names.map(n => [n, {}]))
  const watch = () => {
    w.books()
    for (const n of names) {
      const m = marks[n], has = w.stores(n), mark = (what, yes) => { if (yes) m[what] ??= at() }
      for (const r of ['stone', 'ore', 'metal', 'gems']) mark(r, has[r])
      for (const f of w.people(n)) if (['militia', 'guard', 'soldier'].includes(role(f))) mark(role(f), true)
      mark('charm', db.training.key.find(room + '/' + n + '/study/charm')?.unit === 'known:charm')
      mark('trade', m.metal && m.guard && m.soldier && m.charm)
    }
  }
  w.until('both dig, smelt, arm and learn', 60 * MINUTE, () => names.every(n => marks[n].trade), watch)
  for (const n of names) {
    const m = marks[n]
    assert.ok(m.militia < m.metal, n + ' has its militia before any metal')
    assert.ok(m.ore < m.metal && m.metal < m.guard && m.metal < m.soldier && m.gems < m.charm, n + ': ore, metal, guards: ' + JSON.stringify(m))
    notes.push(room + ' ' + n + ' ' + Object.entries(m).map(([k, v]) => k + ' ' + v + ' s').join(', '))
  }
  const L = w.ledger
  assert.ok(L.got.food > L.picked && L.picked > 0, 'they eat from the fields and from the bushes')
  assert.ok(L.land > 0 && L.batches >= 2 && L.studied === 2)
  notes.push(`${room}: ${L.ticks} ticks on the books, ${L.batches} batches, ${L.land} gold for ground, gathered ${JSON.stringify(L.got)}`)

  // ---- 5. A ruined smelter ----
  const [n] = names, smelter = w.works(n, 'smelter')[0], batch = () => db.training.key.find(smelter.key + 'make:')
  w.until('a batch goes in', 20 * MINUTE, () => !!batch() && batch().until > w.clock + 8_000_000n, () => { w.books()
    if (!batch()) w.lose(() => { for (const s of [...db.townStock.iter()]) if (s.town === room + '/' + n && s.resource === 'metal') db.townStock.key.update({...s, amount: 0, war: 0}) }) })
  const short = batch().until - w.clock
  w.raze(smelter)
  // Nobody mends it, so nobody can be seen to be quick about it.
  const still = () => { w.books(); for (const f of w.people(n)) db.folk.key.update({...db.folk.key.find(f.key), nextAt: w.clock + 60_000_000n}) }
  w.run(1, still); w.run(40, still)
  assert.ok(batch() && batch().until > w.clock, 'it waits')
  assert.ok(batch().until - w.clock <= short && batch().until - w.clock > short - 4_000_000n, 'for as long as it had still to go: ' + [short, batch().until - w.clock])
  w.lose(() => { for (const s of [...db.townBlocks.iter()]) if (s.work === smelter.key) db.townBlocks.key.update({...s, state: s.state.replace(/./g, '5')}); db.townWork.key.update({...db.townWork.key.find(smelter.key), missing: 0, hurt: 0, stamp: w.clock}) })
  const metal = w.stores(n).metal, ends = new Set(); let most = metal
  w.until('and comes out', 40, () => (most = Math.max(most, w.stores(n).metal)) > metal, () => { w.books(); if (batch()) ends.add(batch().until) })
  assert.equal(most, metal + towns.buildings.smelter.makes.to.metal)
  assert.ok(ends.size <= 2, 'the one that waited, and no more than the next after it')

  // ---- 6. On, and again ----
  const rows = () => ['town', 'townStock', 'growth', 'burden', 'training', 'folk'].map(t => JSON.stringify([...db[t].iter()], (_, v) => typeof v === 'bigint' ? String(v) : v)), kept = rows()
  assert.ok([...db.growth.iter()].some(g => g.key.includes('/deposit/')))
  api.leave(w.host); api.joinRoom(w.host, {roomId: room, intent: 'resume'})
  assert.deepEqual(rows(), kept, 'a resume leaves it as it was')
  api.leave(w.host); api.joinRoom(w.host, {roomId: room, intent: 'host'})
  w.lose(() => {}); w.run(1)
  assert.deepEqual([[...db.growth.iter()].length, w.stores(n).stone, w.stores(n).metal], [0, 0, 0], 'a new host begins again')
}
for (const room of process.argv[2] ? [process.argv[2]] : ['alpha', 'beta']) play(room)
console.log('PASS towns-gather: dug, smelted, paid for\n  ' + notes.join('\n  '))
