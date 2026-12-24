// Who minds a town's trade (jobs.ts trades, keepers.ts, errands.ts, counters.ts):
//   hired    With its hands at work and somebody in arms, a town has one fence and one custodian, and no more. They go about.
//   fetch    What lies in the town is picked up, one piece after another, carried on foot, and is the fences' to sell when
//            it gets home: the same rows, none lost and none made. What nobody would pay for is left where it is.
//   race     Somebody else is there first: they go for another, and nobody has anything twice.
//   shut     A thing nobody can get to is left alone, and the one after it fetched.
//   danger   With a foe near a custodian runs to somebody in arms, with what they carry, and goes on once it is gone. The same for a fence.
//   killed   One who falls on the way home leaves what they had on the ground, and the next one brings it in.
//   full     With all the fences have room for, nothing more is fetched.
//   keeper   A shopkeeper goes to the counter of the building they have their job in, once there is one, and stands there.
//   posts    An outpost of a town has a fence and a custodian too, beside the hall's: that one fetches what lies out there, and
//            brings it home to the outpost, and it is the same town's to sell.
//   shop     A shopkeeper sells what stands on the shelf of their own building, over what its own places need: that very piece, at its
//            price, and the gold is the town's. Not what is on another's. They buy nothing. Of two who want the last one the
//            second gets nothing and pays nothing.
//   bought   A fence gives a quarter and asks three, for that piece and no other, and buys nothing with a town short of gold or
//            when full. Nothing is lost or made, of gear or gold. The other town's fence has none of it.
//   across   What the fence at the hall bought, the one at the outpost sells: the same piece. Nobody deals from too far off.
//   apart    What one town has is not the other's; a room saved and opened again has the same to sell; a new world has none of it.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-traders.test.cjs [hired|fetch|race|shut|danger|killed|full|keeper|posts|shop|bought|across|apart]
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const cell = v => Math.floor(v + 0.5), far = (a, b) => Math.max(Math.abs(cell(a.x) - cell(b.x)), Math.abs(cell(a.z) - cell(b.z))), off = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)

/** Two towns with two workers, three in arms, and a job each for a fence and a custodian. Swords and axes have a price, a mace has none. */
const staged = (outposts = false) => homes({...outposts ? {gather: true, coast: true, outposts} : {metal: 400, stations: true},
  ruled: s => { for (const [was, now] of [["impact?:number, block?:boolean", "impact?:number, price?:number, block?:boolean"], ["sword: {hand:'one',", "sword: {price:60, hand:'one',"], ["handaxe: {", "handaxe: {price:40, "]]) { assert.ok(s.includes(was), was); s = s.replace(was, now) } return s },
  change: p => {
    p.towns.raid = {size: 2, first: 36_000, for: 60}
    const mind = (t, at) => [{creature: t.name + '-fence', role: 'fence', at: 'hall', cost: {gold: 30}, seconds: 5, equipment: '', health: 3, places: 1, pace: 0.8, ...at && {station: ['desk', 'post']}},
      {creature: t.name + '-custodian', role: 'custodian', at: 'hall', cost: {gold: 20}, seconds: 5, equipment: '', health: 3, places: 1, pace: 0.8, ...at && {station: ['till']}}]
    if (outposts) { p.towns.outposts.most = 1; for (const b of Object.values(p.towns.buildings)) if (b.homes) b.homes += 2; Object.assign(p.towns.folk, {start: 14, wanders: true}); Object.assign(p.towns.start, {gold: 3000, wood: 6000, food: 900, built: 12}); for (const t of p.towns.towns) { t.units.push(...mind(t)); p.towns.outposts.jobs = {[t.name + '-custodian']: 1, [t.name + '-fence']: 1, ...p.towns.outposts.jobs} } return }
    p.towns.workers = 2
    Object.assign(p.towns.folk, {start: 9, hands: 2, wanders: true}); Object.assign(p.towns.start, {gold: 3000, wood: 3000, food: 600, built: 14})
    p.towns.buildings.hall.jobs = {}
    p.towns.tilesets.town.tiles.find(o => o.room === 'stores').stations.push({kind: 'till', x: 3, z: 2})
    p.towns.tilesets.town.tiles.find(o => o.room === 'council').stations[2].kind = 'counter'
    for (const t of p.towns.towns) {
      for (const u of t.units) if (u.role === 'soldier') u.cost = {gold: 10, metal: 9000}; else if (u.at === 'barracks') { u.at = 'hall'; u.places = u.role === 'guard' ? 1 : 2 }
      t.units.push(...mind(t, true),
        {creature: t.name + '-keeper', role: 'shopkeeper', at: 'hall', cost: {gold: 40}, seconds: 5, equipment: '', health: 3, places: 1, station: ['counter'], pace: 0.8},
        // Who wears a sword made in the hall and learns it there, at two places. Nobody does: it costs what no town has.
        {creature: t.name + '-blade', role: 'soldier', at: 'hall', cost: {gold: 60, metal: 9000}, seconds: 5, equipment: 'sword', health: 3, station: ['counter'], kit: [{'kit0.mainHand': 'sword'}]})
    }
    p.towns.buildings.hall.recipes = [{name: 'sword', from: {metal: 10}, items: {sword: 1}, seconds: 10, station: ['desk']}]
  }})
const only = process.argv[2]
let stage
const bodyOf = (w, key) => w.db.npcBody.key.find(key), rowOf = (w, key) => w.db.folk.key.find(key), stallOf = (w, n) => 'fence:' + w.room + '/' + n
const items = w => [...w.db.item.iter()], stocked = (w, n) => items(w).filter(i => i.owner === stallOf(w, n)).map(i => i.id), one = (w, n, role) => w.people(n, role)[0]
/** A room once its towns have everybody, and nothing on its ground. */
function begun(room = 'alpha') {
  const w = stage.open(room), names = w.sites.map(s => s.name)
  w.until('both towns have a fence and a custodian', 900, () => names.every(n => w.people(n, 'custodian').length === 1 && w.people(n, 'fence').length === 1 && w.people(n, 'guard').length === 1), w.books)
  for (const i of items(w)) if (!i.owner) { w.db.item.id.delete(i.id); w.db.issued.id.delete(i.id) }
  return {w, n: names[0], other: names[1], site: w.sites[0].site}
}
/** Open cells of the first town's streets, nearest its hall first. */
function openCells(w, site) {
  const {plan} = w.sites[0], at = plan.works[0].front
  return plan.works.flatMap(k => k.cells ?? []).map(c => ({x: site.x + c.x, z: site.z + c.z})).sort((a, b) => off(a, {x: site.x + at.x, z: site.z + at.z}) - off(b, {x: site.x + at.x, z: site.z + at.z}))
}
/** Every cell of the first town with nothing built on it or by it. */
function clear(w, site) {
  const all = [...w.db.townSite.iter()].filter(s => s.roomId === w.room), out = []
  for (let x = site.x + 14; x < site.x + site.size - 14; x++) for (let z = site.z + 14; z < site.z + site.size - 14; z++) if (all.every(o => !w.works(w.sites[0].name).find(k => k.key === o.key && k.name !== 'road' && k.name !== 'ring') || x < o.minX - 1 || x > o.maxX + 1 || z < o.minZ - 1 || z > o.maxZ + 1)) out.push({x, z})
  return out
}
const lay = (w, def, at, issued) => { const {id} = w.db.item.insert({id: 0n, roomId: w.room, def, owner: '', slot: '', scope: w.room, x: at.x, z: at.z}); if (issued) w.db.issued.insert({id, roomId: w.room, at: w.clock}); return id }
/** A house made one block of stone, and the middle of it. */
function shutIn(w, n) {
  const {db} = w, {packBlocks, unpackBlocks, SECTION} = require(stage.out + '/check/masonry.js'), work = w.works(n, 'house').find(k => k.finished), s = db.townSite.key.find(work.key), row = db.townPlan.key.find(work.key), base = w.sites[0].site.base
  const ids = new Map(); for (const c of unpackBlocks(row.blocks)) ids.set(c.id, (ids.get(c.id) ?? 0) + 1)
  const id = [...ids].sort((p, q) => q[1] - p[1])[0][0], cubes = []
  for (let x = s.minX; x <= s.maxX; x++) for (let z = s.minZ; z <= s.maxZ; z++) for (let y = 0; y < 3; y++) cubes.push({id, x, y: base + y, z, turns: 0})
  w.lose(() => { db.townPlan.key.update({...row, blocks: packBlocks(cubes), full: '3'.repeat(cubes.length)}); for (const r of [...db.townBlocks.iter()].filter(r => r.work === work.key)) db.townBlocks.key.delete(r.key)
    for (let i = 0; i * SECTION < cubes.length; i++) db.townBlocks.insert({key: work.key + '/' + i, roomId: w.room, work: work.key, section: i, state: '3'.repeat(Math.min(SECTION, cubes.length - i * SECTION))})
    db.townWork.key.update({...work, total: cubes.length, missing: 0, hurt: 0, stamp: work.stamp + 1n}) })
  return {x: (s.minX + s.maxX) >> 1, z: (s.minZ + s.maxZ) >> 1}
}
/** counters.ts over the room's own rows, and what each customer has in gold. */
function trading(w) {
  const ts = require('typescript'), fs = require('node:fs'), had = new Map()
  const load = name => { if (had.has(name)) return had.get(name); const exports = {}; had.set(name, exports)
    new Function('require', 'exports', ts.transpileModule(fs.readFileSync(stage.out + '/src/' + name + '.ts', 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020}}).outputText)(id => id.startsWith('./') ? load(id.slice(2)) : require(id), exports); return exports }
  const {people, characterOf, sceneOf} = w.api.inside, gold = {}, defs = load('rules').items
  const purse = {gold: (_, who) => gold[who] ?? 0, pay: (_, who, n) => gold[who] >= n && (gold[who] -= n, true), get: (_, who, n) => { gold[who] = (gold[who] ?? 0) + n; return true }}
  const c = load('counters').counters({towns: stage.towns, defs, backpack: 2, purse, characterOf, surplus: people.surplus, deal: people.deal}), town = n => w.db.town.key.find(w.room + '/' + n), npc = key => 'npc:' + key
  const all = () => JSON.stringify([gold, [...w.db.town.iter()].map(t => [t.gold, t.warGold]), items(w).map(i => [i.id, i.def, i.owner, i.slot])], (_, v) => typeof v === 'bigint' ? String(v) : v)
  return {gold, town, owns: n => town(n).gold + town(n).warGold, who: key => c.traderOf(w.host, npc(key)), lines: (who, key) => c.gearLines(w.host, who, c.traderOf(w.host, npc(key))),
    at: (key, by, from) => c.traderAt(w.host, {...characterOf(w.host, npc(by)), ...from}, npc(key), sceneOf(w.host, w.room, true)),
    /** One deal, and with a reason why not, nothing at all has changed. */
    deal(who, key, ...of) { let said; const was = all(); w.lose(() => { said = c.dealGear(w.host, who, c.traderOf(w.host, npc(key)), ...of) }); if (said) assert.equal(all(), was, said + ': nothing changed'); return said },
    give: (who, def, slot = 0) => w.db.item.insert({id: 0n, roomId: w.room, def, owner: who, slot: 'pack:' + slot, scope: 'pack:' + who, x: 0, z: 0}).id}
}
const packed = (w, key) => items(w).filter(i => i.owner === 'npc:' + key && i.slot.startsWith('pack:')).map(i => i.id)

/** Standing where that one stands. */
const spotOf = (w, key) => { const {x, z, body} = w.api.inside.characterOf(w.host, 'npc:' + key); return {x, z, body} }

const parts = {
  hired() {
    const {w, n} = begun(), {custodian, fence} = {custodian: one(w, n, 'custodian').key, fence: one(w, n, 'fence').key}, seen = {[custodian]: new Set(), [fence]: new Set()}
    w.run(200, () => { w.books(); for (const r of ['custodian', 'fence']) assert.ok(w.people(n, r).length <= 1, 'one ' + r); for (const k of [custodian, fence]) if (rowOf(w, k)?.job === 'linger') seen[k].add(cell(bodyOf(w, k).x) + ',' + cell(bodyOf(w, k).z)) })
    for (const s of Object.values(seen)) assert.ok(s.size >= 3, 'they go about: ' + s.size)
    return 'seen at ' + Object.values(seen).map(s => s.size) + ' places in 200 s'
  },
  fetch() {
    const {w, n, site} = begun(), key = one(w, n, 'custodian').key, cells = openCells(w, site), left = lay(w, 'mace', cells[12])
    const ids = [6, 20, 34, 48, 60].map((i, k) => lay(w, k % 2 ? 'sword' : 'handaxe', cells[i], k % 2)), before = items(w).length
    let most = 0, last, from = w.clock
    w.until('all of it is the fence\'s', 600, () => ids.every(id => stocked(w, n).includes(id)), () => { w.books(); const b = bodyOf(w, key); most = Math.max(most, packed(w, key).length)
      assert.equal(items(w).length, before, 'none lost, none made'); if (last) assert.ok(off(last, b) < 3.5, 'on foot, at most a second at a time'); last = {x: b.x, z: b.z} })
    assert.ok(most >= 2 && most <= 3, 'several at a time: ' + most); assert.equal(w.db.item.id.find(left).owner, '', 'nobody pays for that')
    for (const id of ids) { const i = w.db.item.id.find(id); assert.equal(i.scope, 'away:' + stallOf(w, n)); assert.equal(i.slot, ''); assert.ok(!w.db.issued.id.find(id), 'and it stays') }
    return ids.length + ' in ' + Number(w.clock - from) / 1e6 + ' s, ' + most + ' at a time'
  },
  race() {
    const {w, n, site} = begun(), key = one(w, n, 'custodian').key, cells = openCells(w, site), [first, second] = [lay(w, 'sword', cells[40]), lay(w, 'handaxe', cells[60])]
    w.until('they are off to one', 60, () => rowOf(w, key).job === 'loot', w.books)
    const on = BigInt(rowOf(w, key).at), rest = on === first ? second : first; w.db.item.id.update({...w.db.item.id.find(on), owner: 'c0ffeeB', slot: 'pack:0', scope: 'pack:c0ffeeB'})
    w.until('and fetch the other', 300, () => stocked(w, n).includes(rest), w.books)
    assert.equal(w.db.item.id.find(on).owner, 'c0ffeeB', 'theirs who took it')
    return 'the other one'
  },
  shut() {
    // One in the middle of a block of stone as wide as a house, and one out on the street.
    const {w, n, site} = begun(), {db} = w, key = one(w, n, 'custodian').key, cells = openCells(w, site), at = shutIn(w, n), stuck = lay(w, 'sword', at), ok = lay(w, 'handaxe', cells[70])
    let on = 0, tried = false
    const look = () => { w.books(); const now = rowOf(w, key).job === 'loot' && rowOf(w, key).at === String(stuck); on += now; tried ||= rowOf(w, key).shun.includes('loot ' + stuck) }
    w.until('they fetch what they can', 400, () => stocked(w, n).includes(ok), look); w.run(100, look)
    assert.equal(db.item.id.find(stuck).owner, '', 'it is still there'); assert.ok(tried, 'though they looked for a way to it'); assert.ok(on < 100, 'and nobody stands about over it: ' + on / 10 + ' s')
    return 'the one after it; ' + on / 10 + ' s of 100 and more spent on what can\'t be had'
  },
  danger() {
    const {w, n, other, site} = begun(), {db} = w, foe = w.people(other, 'militia')[0].key, guard = w.people(n, 'guard')[0].key, notes = []
    const at = new Map(), put = (key, p) => { db.npcBody.key.update({...bodyOf(w, key), x: p.x, z: p.z, y: site.base, vy: 0, grip: 0}); db.npc.key.update({...db.npc.key.find(key), x: p.x, z: p.z}) }
    const farOff = {x: site.x + site.size / 2, z: site.z - 90}, hold = () => { for (const [key, p] of at) { put(key, p); db.npc.key.update({...db.npc.key.find(key), health: 500}); db.folk.key.update({...rowOf(w, key), nextAt: w.clock + 900_000_000n}) } }
    at.set(foe, farOff); w.people(n, 'militia').forEach((f, i) => at.set(f.key, {x: farOff.x - 30 - 3 * i, z: farOff.z})); at.set(guard, {...farOff, x: farOff.x + 30})
    for (const role of ['custodian', 'fence']) {
      const key = one(w, n, role).key, id = lay(w, 'sword', openCells(w, site)[60]), me = () => bodyOf(w, key), near = () => off(me(), bodyOf(w, foe)); at.set(foe, farOff); at.set(guard, {...farOff, x: farOff.x + 30})
      const look = () => { w.lose(hold) }
      if (role === 'custodian') w.until('they have it', 300, () => packed(w, key).includes(id), look); else w.until('they are about', 300, () => rowOf(w, key).job === 'linger', look)
      const open = clear(w, site), beside = open.filter(c => off(c, me()) > 7 && off(c, me()) < 10), by = open.find(c => off(c, me()) > 18 && off(c, me()) < 30 && beside.some(q => off(c, q) > off(c, me()) + 5)), q = beside.find(q => off(by, q) > off(by, me()) + 5)
      assert.ok(q && by, 'room for it'); at.set(foe, q); at.set(guard, by); w.lose(hold); const had = near(); let hid = false
      w.until(role + ' gets to the guard', 30, () => off(me(), by) <= 7 && near() > had, () => { look(); hid ||= rowOf(w, key).job === 'shelter' }); assert.ok(hid, role + ' ran for it'); const now = near()
      if (role === 'custodian') { assert.deepEqual(packed(w, key), [id], 'with what they carry'); at.set(foe, farOff); w.until('and brings it in after', 300, () => stocked(w, n).includes(id), look) }
      notes.push(role + ' from ' + had.toFixed(1) + ' off it to ' + now.toFixed(1))
    }
    return notes.join(', ')
  },
  killed() {
    const {w, n, site} = begun(), {db} = w, {hitCharacter, characterOf} = w.api.inside, key = one(w, n, 'custodian').key, cells = openCells(w, site), ids = [lay(w, 'sword', cells[50], true), lay(w, 'handaxe', cells[56])], before = items(w).length
    w.until('they have both', 300, () => ids.every(id => packed(w, key).includes(id)), w.books)
    const at = bodyOf(w, key), now = {...w.host, timestamp: {microsSinceUnixEpoch: w.clock}}
    w.lose(() => assert.equal(hitCharacter(now, characterOf(now, 'npc:' + key), 50, {walkable: () => true}, {who: '', impact: 0, cause: 'swing', weapon: 'sword', from: at}), 'kill'))
    for (const id of ids) { const i = db.item.id.find(id); assert.equal(i.owner, '', 'on the ground'); assert.ok(off(i, at) < 1.5, 'where they fell') }
    w.until('the next one brings both in', 700, () => ids.every(id => stocked(w, n).includes(id)), () => w.lose(() => {}))
    const last = one(w, n, 'custodian').key; assert.notEqual(last, key); assert.ok(items(w).length >= before)
    return 'both lay where they fell, and were brought in by the next'
  },
  full() {
    const {w, n, site} = begun(), key = one(w, n, 'custodian').key, cells = openCells(w, site), stock = Array.from({length: 39}, () => w.db.item.insert({id: 0n, roomId: w.room, def: 'sword', owner: stallOf(w, n), slot: '', scope: 'away:' + stallOf(w, n), x: 0, z: 0}).id)
    const ids = [20, 30].map(i => lay(w, 'sword', cells[i]))
    w.until('room for one', 300, () => stocked(w, n).length === 40, w.books); w.run(60, () => { w.books(); assert.ok(!packed(w, key).length && stocked(w, n).length === 40, 'and no more') })
    assert.equal(ids.filter(id => !w.db.item.id.find(id).owner).length, 1)
    w.db.item.id.delete(stock[0]); w.until('and the other once one is sold', 300, () => ids.every(id => stocked(w, n).includes(id)), w.books)
    return '40, and the next once there is room'
  },
  keeper() {
    const {w, n} = begun(), keeper = () => one(w, n, 'shopkeeper'); w.until('a shopkeeper', 400, () => !!keeper(), w.books); const key = keeper().key
    const own = () => w.db.station.key.find(key); w.until('at their counter', 120, () => rowOf(w, key).job === 'wait' && w.db.station.key.find(key)?.kind === 'counter', w.books)
    const [x, z] = rowOf(w, key).at.split(',').map(Number), at = {x, z}, s = w.db.townSite.key.find(w.works(n, 'hall')[0].key); let away = 0
    assert.ok(x > s.minX && x < s.maxX && z > s.minZ && z < s.maxZ, 'indoors')
    w.run(120, () => { w.books(); assert.equal(w.people(n, 'shopkeeper').length, 1); away = Math.max(away, off(bodyOf(w, key), at)) }); assert.ok(away < 0.6, 'and there they stay: ' + away)
    return 'at the counter in the hall, never ' + Math.ceil(away * 10) / 10 + ' cells from it in 120 s'
  },
  posts() {
    const w = stage.open('alpha'), n = w.sites[0].name, at = f => w.db.posted.key.find(f.key)?.work, out = role => w.people(n, role).find(f => /\/\d+$/.test(at(f) ?? '')), post = () => [...w.db.outpost.iter()].find(o => o.town === w.room + '/' + n)
    w.until('an outpost', 600, () => !!post(), w.books); w.until('its two, and the hall\'s', 900, () => !!out('fence') && !!out('custodian') && w.people(n, 'fence').length === 2 && w.people(n, 'custodian').length === 2, w.books)
    const o = post(), key = out('custodian').key, home = {x: o.doorX, z: o.doorZ}, hall = w.people(n, 'custodian').find(f => f.key !== key).key
    w.until('they are out there', 200, () => off(bodyOf(w, key), home) < 14, w.books)
    const {x, z} = bodyOf(w, key), id = lay(w, 'sword', {x: Math.round(x), z: Math.round(z)}); let had = false
    w.until('it is the town\'s to sell', 200, () => stocked(w, n).includes(id), () => { w.books(); had ||= packed(w, key).includes(id); assert.ok(!packed(w, hall).length, 'not the one from the hall') })
    assert.ok(had && off(bodyOf(w, key), home) < 14, 'brought home to the outpost'); for (const role of ['fence', 'custodian']) w.run(20, () => { w.books(); assert.ok(w.people(n, role).length <= 2) })
    return 'one of each at the outpost and at the hall; what lay out there was brought in there'
  },
  shop() {
    const {w, n, other} = begun(), t = trading(w); w.until('a shopkeeper', 300, () => !!one(w, n, 'shopkeeper'), w.books)
    const key = one(w, n, 'shopkeeper').key, hall = w.works(n, 'hall')[0].key, T = w.room + '/' + n, make = (work = hall) => w.holdings.made(w.host, w.room, T, 'sword', work), {people} = w.api.inside
    w.until('at their counter', 200, () => t.who(key).work === hall, w.books); assert.deepEqual([t.who(key).trade, t.who(key).building], ['shop', 'hall'])
    Object.assign(t.gold, {ann: 130, bob: 60, cyd: 59}); const line = have => [{what: 'sword', side: 'buy', gold: 60, have, why: have ? '' : 'none'}]
    assert.deepEqual(t.lines('ann', key), line(0)); assert.equal(t.deal('ann', key, 'sword', 'buy', 60), 'none', 'out of stock')
    const first = make(); make(); assert.deepEqual(t.lines('ann', key), line(0), 'the ones its own two places need'); assert.equal(t.deal('ann', key, 'sword', 'buy', 60), 'none')
    const elsewhere = w.works(n, 'house').find(k => k.finished).key; make(elsewhere); make(elsewhere); assert.deepEqual(t.lines('ann', key), line(0), 'what is on another shelf is not for sale here')
    // One more: one sale, and there is still a set for each place.
    const second = make(); assert.deepEqual(t.lines('ann', key), line(1)); assert.equal(t.deal('cyd', key, 'sword', 'buy', 60), 'short of gold'); assert.equal(t.deal('ann', key, 'sword', 'buy', 59), 'price changed')
    const had = t.owns(n); assert.equal(t.deal('ann', key, 'sword', 'buy', 60), ''); assert.deepEqual([t.gold.ann, t.owns(n) - had], [70, 60], 'the gold is the town\'s')
    assert.deepEqual([w.db.item.id.find(first).owner, w.db.item.id.find(first).slot, w.db.item.id.find(first).scope], ['ann', 'pack:0', 'pack:ann'], 'that very piece'); assert.equal(w.db.item.id.find(second).owner, 'stock:' + T)
    assert.equal(t.deal('bob', key, 'sword', 'buy', 60), 'none', 'the second of two'); assert.equal(t.gold.bob, 60)
    const from = () => people.fitting(w.host, w.db.town.key.find(T), w.db.townWork.key.find(hall)).filter(i => i.slot === hall), f = one(w, n, 'folk') ?? one(w, n, 'worker')
    w.lose(() => assert.ok(w.holdings.setAside(w.host, f.key, {'kit0.mainHand': 'sword'}, hall, from()))); assert.equal(t.deal('bob', key, 'sword', 'buy', 60), 'none', 'nor what is put by')
    make(); assert.equal(t.deal('bob', key, 'sword', 'buy', 60), '', 'one over what is put by')
    const kept = owner => items(w).filter(i => i.owner === owner && i.def === 'sword' && i.slot === hall).length
    assert.deepEqual([kept('stock:' + T), kept('aside:' + f.key)], [1, 1], 'one for each of the two places: on the shelf, and put by')
    // They buy nothing, and what somebody has no room for stays.
    assert.ok(t.lines('ann', key).every(l => l.side === 'buy')); assert.equal(t.deal('ann', key, 'sword#' + first, 'sell', 0), 'no such thing')
    make(); t.give('ann', 'mace', 1); assert.equal(t.deal('ann', key, 'sword', 'buy', 60), 'no room'); assert.deepEqual(t.at(key, one(w, n, 'fence').key, spotOf(w, key))?.key, 'npc:' + key)
    return 'one of three sold, for its price; the rest kept for who learns there'
  },
  bought() {
    const {w, n, other} = begun(), t = trading(w), [key, theirs] = [n, other].map(o => one(w, o, 'fence').key), id = t.give('ann', 'sword'), mace = t.give('ann', 'mace', 1), T = w.room + '/' + n
    Object.assign(t.gold, {ann: 0, bob: 45, cyd: 45}); const what = 'sword#' + id, had = t.owns(n), rival = t.owns(other)
    assert.deepEqual(t.lines('ann', key), [{what, side: 'sell', gold: 15, have: 1, why: ''}], 'nothing for what has no price')
    assert.equal(t.deal('ann', key, 'sword', 'sell', 15), 'no such thing'); assert.equal(t.deal('ann', key, what, 'sell', 16), 'price changed'); assert.equal(t.deal('bob', key, what, 'sell', 15), 'no such thing', 'nobody sells what another has')
    const row = w.db.town.key.find(T), need = w.db.townNeed.key.find([...w.db.townNeed.iter()].find(r => r.town === T && r.resource === 'gold').key), purse = gold => w.lose(() => w.db.town.key.update({...w.db.town.key.find(T), gold}))
    purse(need.keep + 14); assert.equal(t.deal('ann', key, what, 'sell', 15), 'town short of gold'); purse(row.gold)
    assert.equal(t.deal('ann', key, what, 'sell', 15), ''); assert.deepEqual([t.gold.ann, t.owns(n) - had], [15, -15]); assert.deepEqual(stocked(w, n), [id]); assert.equal(w.db.item.id.find(mace).owner, 'ann')
    assert.ok(!t.lines('bob', theirs).length, 'the other town has none of it'); assert.equal(t.deal('bob', theirs, what, 'buy', 45), 'none')
    assert.equal(t.deal('ann', key, what, 'buy', 45), 'short of gold'); assert.equal(t.deal('bob', key, what, 'buy', 45), ''); assert.equal(t.deal('cyd', key, what, 'buy', 45), 'none', 'the second of two'); assert.equal(t.gold.cyd, 45)
    assert.deepEqual([t.gold.bob, t.owns(n) - had, w.db.item.id.find(id).owner], [0, 30, 'bob']); assert.equal(t.owns(other), rival); assert.equal(items(w).filter(i => i.id === id).length, 1)
    // Full up, they still sell. And what somebody has on isn't for sale.
    for (let i = 0; i < 80; i++) w.db.item.insert({id: 0n, roomId: w.room, def: 'handaxe', owner: stallOf(w, n), slot: '', scope: 'away', x: 0, z: 0})
    assert.equal(t.deal('bob', key, what, 'sell', 15), 'fence full'); w.db.item.id.update({...w.db.item.id.find(id), slot: 'kit0.mainHand', scope: w.room}); assert.ok(t.lines('bob', key).every(l => l.side === 'buy'))
    return 'a quarter, and three quarters'
  },
  across() {
    const w = stage.open('alpha'), n = w.sites[0].name, T = w.room + '/' + n, out = f => /\/\d+$/.test(w.db.posted.key.find(f.key)?.work ?? '')
    w.until('a fence at the hall and one at the outpost', 1500, () => w.people(n, 'fence').length === 2 && w.people(n, 'fence').filter(out).length === 1, w.books)
    const [far, near] = [true, false].map(o => w.people(n, 'fence').find(f => out(f) === o).key), t = trading(w), id = t.give('ann', 'sword'), what = 'sword#' + id; Object.assign(t.gold, {ann: 0, bob: 45})
    assert.equal(t.deal('ann', near, what, 'sell', 15), ''); assert.ok(t.lines('bob', far).some(l => l.what === what && l.side === 'buy' && l.gold === 45))
    assert.equal(t.at(far, near), undefined, 'from too far off'); assert.equal(t.at(far, near, spotOf(w, far))?.key, 'npc:' + far)
    assert.equal(t.deal('bob', far, what, 'buy', 45), ''); assert.equal(w.db.item.id.find(id).owner, 'bob'); assert.ok(!t.lines('ann', near).length)
    return 'sold at the hall, bought at the outpost, the same piece'
  },
  apart() {
    const {w, n, other} = begun(), of = name => { const s = w.sites.find(s => s.name === name), at = s.plan.works[0].front; return {x: s.site.x + at.x, z: s.site.z + at.z} }, mine = lay(w, 'sword', of(n)), theirs = lay(w, 'sword', of(other))
    w.until('each has its own', 300, () => stocked(w, n).includes(mine) && stocked(w, other).includes(theirs), w.books); assert.ok(!stocked(w, n).includes(theirs) && !stocked(w, other).includes(mine))
    const again = stage.open('alpha', {from: w}); again.run(30, again.books); assert.ok(stocked(again, n).includes(mine) && stocked(again, other).includes(theirs), 'and after it is opened again')
    w.api.leave(w.host); w.api.joinRoom(w.host, {roomId: 'alpha', intent: 'host'}); assert.ok(!stocked(w, n).length && !stocked(w, other).length, 'a new world has none of it')
    return 'each its own, kept over a restart, gone with the world'
  },
}
// Each part gets the towns it is about, whichever ran before it.
const kinds = new Map(), stageFor = name => { const out = name === 'posts' || name === 'across'; if (!kinds.has(out)) kinds.set(out, staged(out)); return kinds.get(out) }
for (const name of only ? [only] : Object.keys(parts)) { const from = Date.now(); stage = stageFor(name); console.log('PASS towns-traders ' + name + ': ' + parts[name]() + (process.env.TIMES ? ' [' + (Date.now() - from) + ' ms]' : '')) }
