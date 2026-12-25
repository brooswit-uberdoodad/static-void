// A town with a master and a shopkeeper who was a worker, with a turn for its shop while it builds (towns.ts `folk.shops`) and without.
//   rises    What its master wears is made by one of its people. One worker becomes the master and another takes the counter.
//   turns    With it on what the shop is known for is made while there is more to build, one at a time and for the whole price, and
//            the shopkeeper has it to sell. With it off it waits for the last spare axe, and the shop is out of it.
//   next     With the master gone and nothing on the shelf for the next, that gear is made before the shop's again.
//   switched A town saved with one of the two goes on under the other, with the same master and shopkeeper.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-masters-turns.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const ROOM = 'alpha', N = 'ember', T = ROOM + '/' + N, HAND = 'kit0.mainHand', PRICE = 20
const swap = (s, [was, now]) => { assert.ok(s.includes(was), was); return s.replace(was, now) }
const ruled = s => [['twoHandedEquipment?:string,', '$& resource?:string, stack?:number,'], ['impact?:number, block?:boolean', 'impact?:number, price?:number, block?:boolean'],
  ["  bow: {hand:'two', equipment:'bow'},", `$&\n  dart: {slots:['chest'], price:${PRICE}},\n  gold: {resource:'gold', stack:1000},`]].reduce(swap, s)
const staged = shops => homes({coast: true, gather: true, stations: true, ruled, change: p => {
  const t = p.towns, room = name => t.tilesets.town.tiles.find(o => o.room === name)
  t.raid = {size: 3, first: 72_000, for: 300}
  t.start = {...t.start, gold: 4000, wood: 4500, food: 1500, stone: 3000}
  t.order = ['hall', 'farm', 'house', ...Array(8).fill('farm')]; t.buildings.house.homes = 10
  t.buildings.hall.jobs = Object.fromEntries(t.towns.map(({name}) => [name + '-militia', 1])) // nobody minds a shop before somebody is in arms
  room('council').stations = [{kind: 'desk', x: 2, z: 4}, {kind: 'counter', x: 2, z: 3}, {kind: 'master', x: 3, z: 2}]
  const piece = (name, wood) => ({name, from: {wood}, items: {[name]: 1}, seconds: 12, station: ['desk']})
  // Spare axes take a great deal of wood: there are some to be made all this while, and hands with nothing to do come to no more than those.
  t.buildings.hall.recipes = [piece('handaxe', 400), piece('scythe', 60)]
  t.buildings.hall.wares = [{...piece('dart', 9), target: 2, staple: true}]
  if (shops) t.folk.shops = true
  for (const town of t.towns) {
    delete town.studies
    const n = town.name, worker = town.units.find(u => u.role === 'worker'); Object.assign(worker, {kit: [{[HAND]: 'handaxe'}], least: []})
    town.units.push({...worker, creature: n + '-worker-master', master: worker.creature, from: [worker.creature], kit: [{[HAND]: 'scythe'}], station: ['master'], cost: {gold: 40}, health: 6},
      {creature: n + '-keeper', role: 'shopkeeper', at: 'hall', from: [worker.creature], station: ['counter'], cost: {gold: 25}, seconds: 6, equipment: '', health: 3, places: 1})
    delete town.units.at(-2).least
  }
}})
const on = staged(true), off = staged(false)

const at = w => {
  const {db, host} = w, {stockOf, piecesOf} = w.holdings, paid = new Set()
  const o = {begun: [], crafts: () => [...db.craft.iter()].filter(c => c.town === T), shelf: def => piecesOf(host, stockOf(T)).filter(i => i.def === def),
    unit: unit => w.people(N).filter(f => f.unit === N + '-' + unit), going: unit => [...db.hiring.iter()].filter(r => r.town === T && r.unit === N + '-' + unit), builds: () => w.works(N).some(k => !k.finished),
    clear: (...defs) => w.lose(() => { for (const def of defs) for (const i of o.shelf(def)) db.item.id.delete(i.id) }),
    /** Never all of the spare axes they are to have, and never none, with wood enough. */
    short: () => w.lose(() => { for (const i of o.shelf('handaxe').slice(2)) db.item.id.delete(i.id); if (w.town(N).wood < 2000) db.town.key.update({...w.town(N), wood: 4000}) }),
    /** Every tick: the books, one at a time for the shop, one master and one at the counter at most, on the way there or there; and what is begun. */
    look: () => {
      w.books(); const all = o.crafts()
      assert.ok(all.filter(c => c.recipe === 'dart' && c.who).length <= 1, 'one of its people at a time')
      for (const u of ['worker-master', 'keeper']) assert.ok(new Set([...o.unit(u), ...o.going(u)].map(f => f.key)).size <= 1, 'one ' + u)
      const now = all.filter(c => c.paid).map(c => c.key + ' ' + c.recipe)
      for (const c of all) { const id = c.key + ' ' + c.recipe; if (c.paid && !paid.has(id)) { paid.add(id); o.begun.push({what: c.recipe, builds: o.builds()}) } }
      for (const id of [...paid]) if (!now.includes(id)) paid.delete(id)
    }}
  return o
}
const names = o => o.begun.map(b => b.what)
const settled = (w, o, why) => w.until(why, 30 * 60, () => o.unit('worker-master').length === 1 && o.unit('keeper').length === 1, o.look)
/** What the shop of the one at the counter shows of that. */
const line = (w, o, i = 0) => {
  const {db, api} = w, name = 'B' + i, c = w.client({name, isEqual(p) { return p === this }, toHexString() { return 'c0ffee' + name }}); c.timestamp.microsSinceUnixEpoch = w.clock
  if (!db.player.identity.find(c.sender)) api.joinRoom(c, {roomId: ROOM, intent: 'join'})
  const [keeper] = o.unit('keeper'), b = db.npcBody.key.find(keeper.key), me = () => db.player.identity.find(c.sender); let lines = []
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const x = b.x + dx, z = b.z + dz; db.explorer.identity.update({...db.explorer.identity.find(c.sender), x: Math.round(x), z: Math.round(z), readyAt: 0n, downUntil: 0n}); db.player.identity.update({...me(), x: Math.round(x), z: Math.round(z), health: 20}); db.motion.identity.update({...db.motion.identity.find(c.sender), x, z, y: b.y, vy: 0})
    api.tradeWith(c, {sequence: me().actionSeq + 1, trader: keeper.key}); if ((lines = api.tradeLines(c)).length) break
  }
  return lines.find(l => l.what === 'dart')
}

const saved = []
for (const [rule, stage] of [['on', on], ['off', off]]) {
  const w = stage.open(ROOM), o = at(w), {db} = w

  // ---- rises ----
  const were = new Set(); settled(w, {...o, look: () => { o.look(); for (const f of o.unit('worker')) were.add(f.key) }}, rule + ': a master, and somebody at the counter')
  const [master] = o.unit('worker-master'), [keeper] = o.unit('keeper')
  assert.ok(were.has(master.key) && were.has(keeper.key), 'both were workers'); assert.notEqual(master.key, keeper.key)
  assert.ok(names(o).includes('scythe'), 'made in the town: ' + names(o)); assert.equal([...db.item.iter()].filter(i => i.owner === 'npc:' + master.key && i.def === 'scythe').length, 1)
  assert.deepEqual([master, keeper].map(f => db.station.key.find(f.key).kind), ['master', 'counter'])

  // ---- turns ----
  o.begun.length = 0
  w.run(420, () => { o.look(); o.short(); if (o.shelf('dart').length > 1) o.clear('dart') })
  assert.ok(o.builds(), 'there is more to build')
  const darts = o.begun.filter(b => b.what === 'dart' && b.builds).length
  if (rule === 'on') { assert.ok(darts >= 1, 'made while it builds: ' + names(o)); w.until('one on the shelf', 300, () => o.shelf('dart').length > 0, o.look); assert.deepEqual((({why, side, gold, have}) => [why, side, gold, have > 0])(line(w, o)), ['short of gold', 'buy', PRICE, true], 'theirs, for who can pay') }
  else { assert.equal(darts, 0, 'waits until all of that is there'); assert.equal(line(w, o).why, 'none') }

  // ---- next ----
  w.until('nobody at anything', 600, () => !o.crafts().length, () => { o.look(); if (rule === 'on') o.clear('dart') })
  o.clear('scythe', 'dart'); o.begun.length = 0; w.kill(master)
  // Whoever is sent for it may come from farther off than whoever is sent for the shop's next, so it goes by who is sent first.
  const sent = []
  w.until('a new master', 30 * 60, () => o.unit('worker-master').length === 1, () => { o.look(); for (const c of o.crafts()) if (c.who && !sent.includes(c.recipe)) sent.push(c.recipe) })
  assert.notEqual(o.unit('worker-master')[0].key, master.key)
  assert.ok(names(o).includes('scythe') && sent[0] === 'scythe', 'what the next one wears comes first: ' + [sent, names(o)])
  assert.equal(o.unit('keeper')[0].key, keeper.key)
  saved.push([w, o.unit('worker-master')[0].key, keeper.key])
}

// ---- switched ----
for (const [[from, master, keeper], stage, rule] of [[saved[0], off, 'off'], [saved[1], on, 'on']]) {
  const w = stage.open(ROOM, {from}), o = at(w), look = () => { o.look(); o.short() }; w.run(60, look)
  assert.deepEqual([o.unit('worker-master')[0].key, o.unit('keeper')[0].key], [master, keeper], 'the same two')
  w.until('nobody at anything for the shop', 120, () => !o.crafts().some(c => c.recipe === 'dart'), look); o.clear('dart'); o.begun.length = 0
  w.run(300, look); assert.ok(o.builds())
  assert.equal(names(o).includes('dart'), rule === 'on', rule + ' now: ' + names(o))
}
console.log('PASS towns-masters-turns: a master and a shopkeeper rise from the workers with a turn for the shops and without; the next master’s gear goes before what the shop sells')
