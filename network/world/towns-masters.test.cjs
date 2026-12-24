// A town's masters, and shopkeepers who were workers (masters.ts, steps.ts, townsfolk.ts employ, act).
//   saved    A room saved before a town had either goes on: its shopkeeper keeps the shop, and whoever they are stays that.
//   one      With one set of gear for a master, one of those who have that trade there sets out: who has been in the town longest. They
//            walk to a master's place indoors, learn it there, and wear that very set. Nobody else sets out meanwhile, nor after,
//            gear or no gear. Two trades of one building have a master each, with a place each.
//   away     On a raid they are still the master.
//   stands   A master who works goes for a foe that other workers run from, and leaves alone another town's who only came for wood.
//   next     One who falls leaves the set they had, once, and the next of the trade becomes the master.
//   shop     With the shopkeeper gone a worker takes the counter, somebody new comes to the town for a job, and the shop sells what is over of its own
//            shelf and buys nothing.
//   again    Opened again, everybody is what they were, and there is still one of each.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-masters.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const ROOM = 'alpha', PRICE = 60, off = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const swap = (s, [was, now]) => { assert.ok(s.includes(was), was); return s.replace(was, now) }
const ruled = s => [['twoHandedEquipment?:string,', '$& resource?:string, stack?:number, hundred?:number,'], ['impact?:number, block?:boolean', 'impact?:number, price?:number, block?:boolean'], ["sword: {hand:'one',", `sword: {price:${PRICE}, hand:'one',`],
  ["  bow: {hand:'two', equipment:'bow'},", "$&\n  gold: {resource:'gold', stack:1000},"]].reduce(swap, s)
/** Guards were militia, and learn it at the barracks, where fighters do too, and where the shop is. masters: with a master of each, and of the workers. */
const staged = masters => homes({coast: true, gather: true, metal: 400, stations: true, ruled, change: p => {
  const t = p.towns, {tiles} = t.tilesets.town, furnish = (room, ...all) => { tiles.find(o => o.room === room).stations = all }
  t.raid = {size: 2, first: 72_000, for: 300}; Object.assign(t.folk, {flees: true})
  t.start = {...t.start, gold: 5000, wood: 3000, metal: 900, food: 3000, stone: 800}
  t.buildings.house.homes = 12
  // All of it is forged where no town has a building: the only pieces there are come from this test.
  t.buildings.forge = {structure: 'farm', recipes: ['sword', 'battleaxe', 'pike', 'scythe'].map(name => ({name, from: {metal: 10}, items: {[name]: 1}, seconds: 10, station: ['bench']}))}
  furnish('bunks', {kind: 'master', x: 2, z: 4}, {kind: 'counter', x: 2, z: 3}, {kind: 'master', x: 3, z: 2}); furnish('chamber', {kind: 'master', x: 2, z: 3})
  for (const {name: n, units} of t.towns) {
    delete t.buildings.hall.jobs[n + '-guard']
    const unit = role => units.find(u => u.role === role), hand = item => [{'kit0.mainHand': item}]
    Object.assign(unit('guard'), {from: [n + '-militia'], kit: hand('sword'), places: 4, station: ['drill']}); Object.assign(unit('soldier'), {share: 3, station: ['drill']})
    units.push({creature: n + '-keeper', role: 'shopkeeper', at: 'barracks', station: ['counter'], cost: {gold: 25}, seconds: 6, equipment: '', health: 3, places: 1, ...masters && {from: [n + '-worker']}})
    if (masters) for (const [role, kit] of [['guard', 'battleaxe'], ['soldier', 'pike'], ['worker', 'scythe']]) {
      const of = unit(role), {places, share, cooldown, least, ...rest} = of
      units.push({...rest, creature: of.creature + '-master', master: of.creature, from: [of.creature], kit: hand(kit), station: ['master'], cost: role === 'worker' ? {gold: 40} : {gold: 60, metal: 10}, seconds: 6, health: of.health + 3})
    }
  }
}})

// ---- saved ----
const before = staged(false).open(ROOM), names = before.sites.map(s => s.name), unitIn = (w, n, unit) => w.people(n).filter(f => f.unit === n + '-' + unit)
const swords = (w, n, count) => { for (let i = 0; i < count; i++) w.holdings.made(w.host, ROOM, ROOM + '/' + n, 'sword', w.works(n, 'barracks')[0].key) }
const ready = n => before.works(n, 'barracks')[0]?.finished && unitIn(before, n, 'militia').length > 2 && unitIn(before, n, 'keeper').length === 1 && unitIn(before, n, 'fighter').length > 1
before.until('a town with a shop, militia and fighters', 60 * 60, () => names.some(ready), before.books)
const N = names.find(ready), other = names.find(n => n !== N), T = ROOM + '/' + N, kept = before.people(N).map(f => [f.key, f.unit])
const w = staged(true).open(ROOM, {from: before}), {db, host, api} = w, {made, stockOf, asideFor, onShelf} = w.holdings
const barracks = w.works(N, 'barracks')[0].key, hall = w.works(N, 'hall')[0].key
const of = (unit, n = N) => unitIn(w, n, unit), going = unit => [...db.hiring.iter()].filter(r => r.town === T && r.unit === N + '-' + unit), bodyOf = f => db.npcBody.key.find(f.key), rowOf = f => db.folk.key.find(f.key)
const age = key => +key.split('#').at(-1), eldest = all => [...all].sort((p, q) => age(p.key) - age(q.key))[0].key
/** Every tick: the books, and one master of a trade at most in a building, on the way there or there. */
const look = () => {
  w.books(); const had = new Set()
  for (const r of db.station.iter()) if (r.unit.endsWith('-master') && db.npc.key.find(r.key)?.health) { const seat = r.work + ' ' + r.unit; assert.ok(!had.has(seat), 'two for ' + seat); had.add(seat) }
}
const forge = (def, at = barracks) => made(host, ROOM, T, def, at)
w.run(20, look)
const keeper = of('keeper')[0]
assert.deepEqual(kept.filter(([key]) => db.npc.key.find(key)?.health && !db.hiring.key.find(key)).filter(([key, unit]) => rowOf({key}).unit !== unit && unit !== N + '-folk'), [], 'everybody goes on as what they were')
assert.ok(kept.some(([key, unit]) => key === keeper.key && unit === keeper.unit), 'the shop is still theirs')
for (const u of ['guard', 'fighter', 'worker']) assert.equal(of(u + '-master').length + going(u + '-master').length, 0, 'no master without what one wears')

// ---- one ----
swords(w, N, 3); w.until('three guards', 20 * 60, () => of('guard').length === 3, look)
/** Somebody of that trade becomes its master, in that very gear. */
function rises(unit, def, at, id = forge(def, at)) {
  const all = of(unit), first = eldest(all.filter(f => !rowOf(f).raid)); let seen, last
  w.until('one sets out to be master ' + unit, 120, () => going(unit + '-master').length === 1, look)
  const {key} = going(unit + '-master')[0], from = {...bodyOf({key})}; assert.ok(key === first || unit === 'worker' && all.some(f => f.key === key), 'who has been there longest, and of workers whoever has their hands free'); assert.equal(rowOf({key}).unit, N + '-' + unit); assert.equal(db.item.id.find(id).owner, asideFor(key))
  const gear = () => [...db.item.iter()].filter(i => i.owner === 'npc:' + key && i.def !== 'gold') // their pay is theirs too (towns-pay.test.cjs)
  const had = gear()
  const spare = forge(def, at); let far = 0
  w.until('and becomes it', 240, () => { const h = db.hiring.key.find(key), b = bodyOf({key}); if (last) assert.ok(off(last, b) < 5, 'on foot, a second at a time'); last = {x: b.x, z: b.z}; far = Math.max(far, off(from, b)); if (h) seen = {work: h.work, kind: db.station.key.find(key).kind, job: rowOf({key}).job, paid: h.until > 0n}; return !h }, look)
  assert.deepEqual(seen, {work: at, kind: 'master', job: 'learn', paid: true}, 'at a place for a master, and paid for')
  assert.equal(rowOf({key}).unit, N + '-' + unit + '-master'); const mine = gear()
  assert.deepEqual(mine.map(i => [i.id, i.def, i.slot]), [...had.map((i, k) => [i.id, i.def, 'pack:' + (7 - k)]), [id, def, 'kit0.mainHand']], 'that one, with what they had put away, and nothing else'); assert.equal(bodyOf({key}).equipment, 'item:' + def); assert.equal(db.npc.key.find(key).health, w.unit(N, N + '-' + unit).health + 3)
  w.run(90, () => { look(); assert.equal(going(unit + '-master').length, 0, 'nobody else, with another there to wear') })
  assert.equal(db.item.id.find(spare).owner, stockOf(T))
  const b = bodyOf({key}), s = db.townSite.key.find(at); return {key, id, spare, far, inside: unit === 'worker' || b.x >= s.minX && b.x <= s.maxX && b.z >= s.minZ && b.z <= s.maxZ}
}
const guard = rises('guard', 'battleaxe', barracks), fighter = rises('fighter', 'pike', barracks), worker = rises('worker', 'scythe', hall)
{
  const [a, b] = [guard, fighter].map(o => db.station.key.find(o.key)); assert.deepEqual([a.kind, b.kind], ['master', 'master']); assert.notEqual(a.n, b.n, 'a place each')
  const all = [...db.item.iter()].filter(i => i.def === 'sword' && i.owner).map(i => i.owner); assert.equal(all.length, 3, 'the sword the guard had is still there')
  assert.ok(all.includes('npc:' + guard.key), 'and still theirs'); assert.ok(all.every(o => o === 'npc:' + guard.key || of('guard').some(f => o === 'npc:' + f.key)), 'as the others have their own')
}

// ---- away ----
{
  db.town.key.update({...w.town(N), raidAt: w.clock, raidUntil: 0n}); let out = 0
  w.until('the master is on a raid, and out of the town', 600, () => { const s = w.sites.find(s => s.name === N).site, b = bodyOf(fighter); if (rowOf(fighter).raid && (b.x < s.x || b.z < s.z || b.x > s.x + s.size || b.z > s.z + s.size)) out++; return out > 100 }, () => { look(); assert.equal(going('fighter-master').length, 0, 'that is no place to be had'); w.lose(() => db.npc.key.update({...db.npc.key.find(fighter.key), health: 500})) })
  w.lose(() => db.town.key.update({...w.town(N), raidUntil: w.clock, raidAt: w.clock + 72_000_000_000n})); w.until('home', 600, () => !rowOf(fighter).raid, look)
}

// ---- stands ----
{
  const {site, plan} = w.sites.find(s => s.name === N), cells = plan.works.flatMap(k => k.cells ?? []).map(c => ({x: site.x + c.x, z: site.z + c.z})), away = {x: site.x - 100, z: site.z - 100}
  // More than one who fights can hold off, and one of theirs who came for wood.
  const [cutter, ...foes] = [...unitIn(w, other, 'worker').slice(0, 1), ...w.people(other).filter(f => f.unit !== other + '-worker').slice(0, 5)], others = of('worker').filter(f => !db.hiring.key.find(f.key)); assert.equal(foes.length, 5)
  const put = (f, p) => { db.npcBody.key.update({...bodyOf(f), x: p.x, z: p.z, y: site.base, vy: 0, grip: 0}); db.npc.key.update({...db.npc.key.find(f.key), x: p.x, z: p.z, health: 500}) }, still = f => db.folk.key.update({...rowOf(f), nextAt: w.clock + 900_000_000n}), fled = f => rowOf(f).job === 'flee'
  const hold = [...w.people(N), ...w.people(other)].filter(f => ![worker, cutter, ...foes, ...others].some(o => o.key === f.key)), units = foes.map(f => rowOf(f).unit), was = [...hold, cutter, ...foes].map(f => [f, {...bodyOf(f)}])
  const spot = cells.find(c => cells.filter(o => off(o, c) < 6).length > 14), by = cells.filter(c => off(c, spot) > 4 && off(c, spot) < 6), beside = cells.filter(c => off(c, by[0]) < 9 && by.slice(0, foes.length).every(p => off(c, p) > 5)) // out of anybody's reach, or whoever has an axe in hand hits back
  const aside = (f, i) => put(f, {x: away.x - 3 * i, z: away.z})
  for (const fight of [false, true]) {
    const here = fight ? foes : [cutter], theirs = () => here.forEach((f, i) => put(f, by[i % by.length])); let on = 0, ran = 0
    w.lose(() => { [...hold, cutter, ...foes].forEach(aside); if (fight) for (const f of foes) db.folk.key.update({...rowOf(f), unit: other + '-fighter', raid: true}); others.forEach((f, i) => put(f, beside[i % beside.length])); put(worker, spot); theirs() })
    w.run(20, () => { look(); w.lose(() => { [...hold, cutter, ...foes].forEach(still); theirs(); if (!fight) put(worker, spot) }); on += rowOf(worker).foe !== ''; ran += others.filter(fled).length; assert.ok(!fled(worker), 'a master doesn\'t run') })
    if (fight) { assert.ok(on > 20, 'but goes for them: ' + on); assert.ok(ran, 'which the others run from') } else assert.equal(on + ran, 0, 'who came for wood is let be')
  }
  w.lose(() => { foes.forEach((f, i) => db.folk.key.update({...rowOf(f), unit: units[i], raid: false, foe: ''})); for (const f of [...hold, cutter, ...foes]) db.folk.key.update({...rowOf(f), nextAt: w.clock}); for (const [f, {x, y, z}] of was) { put(f, {x, z}); db.npcBody.key.update({...bodyOf(f), y}) } })
}

// ---- next ----
{
  const lies = () => [...db.item.iter()].filter(i => i.def === 'battleaxe' && !i.owner).map(i => i.id); assert.deepEqual(lies(), [])
  const left = of('guard'), all = [...db.item.iter()].filter(i => i.def === 'battleaxe').length; assert.ok(left.length > 1, 'others to follow'); w.kill(guard); w.run(1, look)
  assert.deepEqual(lies(), [guard.id], 'what they had, once'); assert.equal([...db.item.iter()].filter(i => i.def === 'battleaxe').length, all)
  const second = rises('guard', 'battleaxe', barracks, guard.spare); assert.notEqual(second.key, guard.key); guard.key = second.key
}

// ---- shop ----
{
  const all = w.people(N).length, {hands} = staged(true).towns.folk; w.kill(keeper); let row
  w.until('a worker sets out for the counter', 20 * 60, () => { row = going('keeper')[0]; return !!row }, look); assert.equal(rowOf(row).unit, N + '-worker')
  w.until('and keeps it', 300, () => rowOf(row).unit === N + '-keeper' && rowOf(row).job === 'wait', look)
  assert.deepEqual([db.station.key.find(row.key).kind, db.station.key.find(row.key).work], ['counter', barracks])
  w.until('and somebody new has a job in the town', 15 * 60, () => w.people(N).length === all && !unitIn(w, N, 'folk').length, () => { look(); assert.ok(of('worker').length + of('worker-master').length >= hands, 'with hands enough all along') })
  // A player beside them, with gold and a sword.
  const c = w.client({name: 'B', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeB' }}); c.timestamp.microsSinceUnixEpoch = w.clock; api.joinRoom(c, {roomId: ROOM, intent: 'join'})
  const hex = c.sender.toHexString(), me = () => db.player.identity.find(c.sender), mine = def => [...db.item.iter()].filter(i => i.owner === hex && i.def === def), at = bodyOf(row), give = (def, slot, amount) => { const {id} = db.item.insert({id: 0n, roomId: ROOM, def, owner: hex, slot, scope: 'pack:' + hex, x: 0, z: 0}); if (amount) db.stack.insert({id, roomId: ROOM, amount}) }
  for (const i of [...db.item.iter()].filter(i => i.owner === hex)) { db.item.id.delete(i.id); db.stack.id.delete(i.id) }
  give('gold', 'pack:0', 200); give('sword', 'pack:1')
  const deal = go => { let lines = []
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { db.explorer.identity.update({...db.explorer.identity.find(c.sender), x: Math.round(at.x + dx), z: Math.round(at.z + dz), readyAt: 0n, downUntil: 0n}); db.player.identity.update({...me(), x: Math.round(at.x + dx), z: Math.round(at.z + dz), health: 20}); db.motion.identity.update({...db.motion.identity.find(c.sender), x: at.x + dx, z: at.z + dz, y: at.y, vy: 0}); api.tradeWith(c, {sequence: me().actionSeq + 1, trader: row.key}); if ((lines = api.tradeLines(c)).length) break }
    return go ? go(lines) : lines }
  const line = () => deal().find(l => l.what === 'sword'), ask = (side, what) => w.lose(() => api.tradeIntent(c, {sequence: me().actionSeq + 1, side, what, n: 1, gold: PRICE})), {surplus} = api.inside.people
  assert.ok(deal().every(l => l.side === 'buy' && l.kind === 'gear'), 'gear, and they buy nothing'); while (surplus(host, T, 'sword', barracks) > 0) { const i = onShelf(host, T, barracks, 'sword')[0]; db.item.id.delete(i.id); db.issued.id.delete(i.id) }
  const own = mine('sword')[0]; assert.equal(line().why, 'none', 'what the guards need is not for sale'); ask('buy', 'sword'); ask('sell', 'sword#' + own.id); assert.deepEqual(mine('sword').map(i => i.id), [own.id])
  while (surplus(host, T, 'sword', barracks) < 1) forge('sword')
  const {gold} = w.stores(N); assert.deepEqual([line().why, line().have, line().gold], ['', 1, PRICE]); ask('buy', 'sword'); ask('buy', 'sword')
  assert.equal(mine('sword').length, 2, 'one, and then it is out of them'); assert.equal(w.stores(N).gold, gold + PRICE)
}

// ---- again ----
{
  const all = () => Object.fromEntries(['guard', 'fighter', 'worker'].map(u => [u, of(u + '-master').map(f => f.key)])), was = all(), shop = of('keeper')[0].key; assert.deepEqual(was, {guard: [guard.key], fighter: [fighter.key], worker: [worker.key]})
  const later = staged(true).open(ROOM, {from: w}); later.run(60, () => { later.books(); assert.ok(![...later.db.hiring.iter()].some(r => r.town === T && r.unit.endsWith('-master'))) })
  for (const [u, [key]] of Object.entries(was)) assert.deepEqual(unitIn(later, N, u + '-master').map(f => [f.key, later.db.npcBody.key.find(f.key).equipment]), [[key, bodyOf({key}).equipment]])
  assert.equal(unitIn(later, N, 'keeper')[0].key, shop)
}
console.log(`PASS towns-masters: ${N} has ${w.people(N).map(f => f.unit.slice(N.length + 1)).sort().join(' ')}; the guard walked ${Math.round(guard.far)} cells to it, ${w.ledger.ticks} ticks on the books`)
