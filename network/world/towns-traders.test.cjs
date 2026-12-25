// Who minds a town's trade (jobs.ts trades, keepers.ts, errands.ts):
//   hired    With its hands at work and somebody in arms, a town has one fence and one custodian, and no more. They go about.
//   fetch    What lies in the town is picked up, one piece after another, carried on foot, and is the fences' to sell when
//            it gets home: the same rows, none lost and none made. What nobody would pay for is left where it is.
//   race     Somebody else is there first: they go for another, and nobody has anything twice.
//   shut     A thing nobody can get to is left alone, and the one after it fetched.
//   danger   With a foe near a custodian runs to somebody in arms, with what they carry, and goes on once it is gone. The same for a fence.
//   moved    Once a corner hides that foe they run on to whoever is in arms only while that one is there to run to: gone far off, they stop.
//   killed   One who falls on the way home leaves what they had on the ground, and the next one brings it in.
//   full     With all the fences have room for, nothing more is fetched.
//   stores   Stacks of wood, metal and gold go into the town's stores, every unit once, by foot, with the fences full as well; what no
//            town has a use for stays where it is, a room saved on the way home goes on with it, and somebody else may be there first.
//   keeper   A shopkeeper goes to the counter of the building they have their job in, once there is one, and stands there.
//   posts    An outpost of a town has a fence and a custodian too, beside the hall's: that one fetches what lies out there, and
//            brings it home to the outpost, and it is the same town's to sell. Raw stuff is in the outpost's stores then, not the hall's.
//            With no room for it there, they walk on with it to a building that has some.
//   apart    What one town has is not the other's; a room saved and opened again has the same to sell; a new world has none of it.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-traders.test.cjs [hired|fetch|race|shut|danger|moved|killed|full|stores|keeper|posts|apart]
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const cell = v => Math.floor(v + 0.5), far = (a, b) => Math.max(Math.abs(cell(a.x) - cell(b.x)), Math.abs(cell(a.z) - cell(b.z))), off = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)

/** Two towns with two workers, three in arms, and a job each for a fence and a custodian. Swords and axes have a price, a mace has none. Wood, metal, gold and gems come in stacks,
 * and these towns have no use for gems. */
const RAW = ['wood', 'metal', 'gold', 'gems'], MOST = 50
const staged = (outposts = false, stores) => homes({...outposts ? {gather: true, coast: true, outposts} : {metal: 400, stations: true},
  ruled: s => { for (const [was, now] of [["impact?:number, block?:boolean", "impact?:number, price?:number, block?:boolean"], ["sword: {hand:'one',", "sword: {price:60, hand:'one',"], ["handaxe: {", "handaxe: {price:40, "],
    ["twoHandedEquipment?:string,", "twoHandedEquipment?:string, resource?:string, stack?:number,"], ["  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n" + RAW.map(r => `  ${r}: {resource:'${r}', stack:${MOST}},`).join('\n')]]) { assert.ok(s.includes(was), was); s = s.replace(was, now) } return s },
  change: p => {
    p.towns.raid = {size: 2, first: 36_000, for: 60}
    const mind = (t, at) => [{creature: t.name + '-fence', role: 'fence', at: 'hall', cost: {gold: 30}, seconds: 5, equipment: '', health: 3, places: 1, pace: 0.8, ...at && {station: ['desk', 'post']}},
      {creature: t.name + '-custodian', role: 'custodian', at: 'hall', cost: {gold: 20}, seconds: 5, equipment: '', health: 3, places: 1, pace: 0.8, ...at && {station: ['till']}}]
    if (outposts) { p.towns.outposts.most = 1; for (const b of Object.values(p.towns.buildings)) if (b.homes) b.homes += 2; Object.assign(p.towns.folk, {start: 14, wanders: true}); Object.assign(p.towns.start, {gold: 3000, wood: 6000, food: 900, built: 12}); for (const t of p.towns.towns) { t.units.push(...mind(t)); p.towns.outposts.jobs = {[t.name + '-custodian']: 1, [t.name + '-fence']: 1, ...p.towns.outposts.jobs} } if (stores) p.towns.stores = stores; return }
    p.towns.workers = 2
    Object.assign(p.towns.folk, {start: 9, hands: 2, wanders: true}); Object.assign(p.towns.start, {gold: 3000, wood: 3000, food: 600, built: 14})
    p.towns.buildings.hall.jobs = {}
    p.towns.tilesets.town.tiles.find(o => o.room === 'stores').stations.push({kind: 'till', x: 3, z: 2})
    p.towns.tilesets.town.tiles.find(o => o.room === 'council').stations[2].kind = 'counter'
    for (const t of p.towns.towns) {
      for (const u of t.units) if (u.role === 'soldier') u.cost = {gold: 10, metal: 9000}; else if (u.at === 'barracks') { u.at = 'hall'; u.places = u.role === 'guard' ? 1 : 2 }
      t.units.push(...mind(t, true),
        {creature: t.name + '-keeper', role: 'shopkeeper', at: 'hall', cost: {gold: 40}, seconds: 5, equipment: '', health: 3, places: 1, station: ['counter'], pace: 0.8})
    }
  }})
const only = process.argv[2]
let stage = staged(only === 'posts')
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
const pile = (w, what, amount, at) => { const id = lay(w, what, at); w.db.stack.insert({id, roomId: w.room, amount}); return id }
/** Their own, from the fourth place of a backpack on (items.ts isKept). */
const kept = i => i.slot.startsWith('pack:') && Number(i.slot.slice(5)) >= 3
/** How many units of each there are on the ground and in the hands of a town's custodians, but for anybody's pay. */
const loose = w => { const has = Object.fromEntries(RAW.map(r => [r, 0])); for (const s of w.db.stack.iter()) { const i = w.db.item.id.find(s.id); assert.ok(i, 'no units of nothing'); if (!kept(i) && (!i.owner || i.owner.startsWith('npc:'))) has[i.def] += s.amount } return has }
/** Called on every tick instead of books: what of it is gone since the tick before has to be in that town's stores, all of it, and nothing else. */
const handedIn = (w, n) => { let was = loose(w); return () => { const now = loose(w), load = {}; for (const r of RAW) if (now[r] !== was[r]) load[r] = was[r] - now[r]; if (Object.keys(load).length) w.brought.push([n, load]); was = now; w.books() } }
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
/** What somebody has picked up: all in their backpack but their own pay. */
const packed = (w, key) => items(w).filter(i => i.owner === 'npc:' + key && i.slot.startsWith('pack:') && !kept(i)).map(i => i.id)

const parts = {
  hired() {
    const {w, n} = begun(), {custodian, fence} = {custodian: one(w, n, 'custodian').key, fence: one(w, n, 'fence').key}, seen = {[custodian]: new Set(), [fence]: new Set()}
    w.run(200, () => { w.books(); for (const r of ['custodian', 'fence']) assert.ok(w.people(n, r).length <= 1, 'one ' + r); for (const k of [custodian, fence]) if (rowOf(w, k)?.job === 'linger') seen[k].add(cell(bodyOf(w, k).x) + ',' + cell(bodyOf(w, k).z)) })
    for (const s of Object.values(seen)) assert.ok(s.size >= 3, 'they go about: ' + s.size)
    return 'seen at ' + Object.values(seen).map(s => s.size) + ' places in 200 s'
  },
  fetch() {
    const {w, n, site} = begun(), key = one(w, n, 'custodian').key, cells = openCells(w, site), left = lay(w, 'mace', cells[12])
    const ids = [6, 20, 34, 48, 60].map((i, k) => lay(w, k % 2 ? 'sword' : 'handaxe', cells[i], k % 2)), pieces = () => items(w).filter(i => !kept(i)).length, before = pieces()
    let most = 0, last, from = w.clock
    w.until('all of it is the fence\'s', 600, () => ids.every(id => stocked(w, n).includes(id)), () => { w.books(); const b = bodyOf(w, key); most = Math.max(most, packed(w, key).length)
      assert.equal(pieces(), before, 'none lost, none made'); if (last) assert.ok(off(last, b) < 3.5, 'on foot, at most a second at a time'); last = {x: b.x, z: b.z} })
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
  danger(moved = false) {
    const {w, n, other, site} = begun(), {db} = w, foe = w.people(other, 'militia')[0].key, guard = w.people(n, 'guard')[0].key, notes = []
    const at = new Map(), put = (key, p) => { db.npcBody.key.update({...bodyOf(w, key), x: p.x, z: p.z, y: site.base, vy: 0, grip: 0}); db.npc.key.update({...db.npc.key.find(key), x: p.x, z: p.z}) }
    const farOff = {x: site.x + site.size / 2, z: site.z - 90}, hold = () => { for (const [key, p] of at) { put(key, p); db.npc.key.update({...db.npc.key.find(key), health: 500}); db.folk.key.update({...rowOf(w, key), nextAt: w.clock + 900_000_000n}) } }
    at.set(foe, farOff); w.people(n, 'militia').forEach((f, i) => at.set(f.key, {x: farOff.x - 30 - 3 * i, z: farOff.z})); at.set(guard, {...farOff, x: farOff.x + 30})
    for (const role of ['custodian', 'fence']) {
      const key = one(w, n, role).key, id = lay(w, 'sword', openCells(w, site)[60]), me = () => bodyOf(w, key), near = () => off(me(), bodyOf(w, foe)); at.set(foe, farOff); at.set(guard, {...farOff, x: farOff.x + 30})
      const look = () => { w.lose(hold) }
      if (role === 'custodian') w.until('they have it', 300, () => packed(w, key).includes(id), look); else w.until('they are about', 300, () => rowOf(w, key).job === 'linger', look)
      const open = clear(w, site), {canSee, characterOf, sceneOf, targetOf} = w.api.inside, ctx = w.host, {world} = sceneOf(ctx, w.room, true)
      // Where they see it, with no wall in between.
      const mine = characterOf(ctx, 'npc:' + key), its = characterOf(ctx, 'npc:' + foe), seen = c => canSee(world, mine, targetOf(world, {...its, x: c.x, z: c.z, body: {...its.body, x: c.x, z: c.z, y: site.base}}))
      const beside = open.filter(c => off(c, me()) > 7 && off(c, me()) < 10).filter(seen), by = open.find(c => off(c, me()) > 18 && off(c, me()) < 30 && beside.some(q => off(c, q) > off(c, me()) + 5)), q = beside.find(q => off(by, q) > off(by, me()) + 5)
      assert.ok(q && by, 'room for it'); at.set(foe, q); at.set(guard, by); w.lose(hold); const had = near(); let hid = false
      if (moved) {
        const ran = () => { const f = rowOf(w, key); return f.job === 'shelter' && f.at.includes(guard) }, hidden = () => { const m = characterOf(ctx, 'npc:' + key), f = characterOf(ctx, 'npc:' + foe); return !canSee(world, m, targetOf(world, f)) }
        w.until(role + ' runs to the guard', 5, ran, look)
        // The foe behind a wall, still near: they run on.
        const [behind] = open.filter(c => off(c, me()) > 10 && off(c, me()) < 24 && !seen(c)).sort((a, b) => off(b, by) - off(a, by)); assert.ok(behind, 'a corner to hide it'); at.set(foe, behind); w.lose(hold); assert.ok(hidden(), 'out of sight')
        const was = off(me(), by), turn = () => { const {legAt} = rowOf(w, key); w.until('their next turn', 3, () => rowOf(w, key).legAt !== legAt, look) }
        turn(); turn(); assert.ok(ran() && hidden() && off(me(), by) < was - 1, role + ' runs on')
        // And whoever they run to far off, alive and well.
        at.set(guard, {...farOff, x: farOff.x + 30}); w.lose(hold); const from = {x: me().x, z: me().z}, left = off(from, by); turn()
        assert.ok(left > 8 && hidden(), 'with most of the way to go'); assert.ok(!ran(), role + ' lets go of it'); assert.ok(off(from, me()) < 0.5, 'and goes no further that way: ' + off(from, me())); assert.notEqual(rowOf(w, key).foe, 'npc:' + foe)
        at.set(foe, farOff); notes.push(role + ' stops with ' + left.toFixed(1) + ' to go'); continue
      }
      w.until(role + ' gets to the guard', 30, () => off(me(), by) <= 7 && near() > had, () => { look(); hid ||= rowOf(w, key).job === 'shelter' }); assert.ok(hid, role + ' ran for it'); const now = near()
      if (role === 'custodian') { assert.deepEqual(packed(w, key), [id], 'with what they carry'); at.set(foe, farOff); w.until('and brings it in after', 300, () => stocked(w, n).includes(id), look) }
      notes.push(role + ' from ' + had.toFixed(1) + ' off it to ' + now.toFixed(1))
    }
    return notes.join(', ')
  },
  moved() { return parts.danger(true) },
  killed() {
    const {w, n, site} = begun(), {db} = w, {hitCharacter, characterOf} = w.api.inside, key = one(w, n, 'custodian').key, cells = openCells(w, site), ids = [lay(w, 'sword', cells[50], true), lay(w, 'handaxe', cells[56])], wood = pile(w, 'wood', 35, cells[53]), before = items(w).length
    w.until('they have all three', 300, () => [...ids, wood].every(id => packed(w, key).includes(id)), w.books)
    const at = bodyOf(w, key), now = {...w.host, timestamp: {microsSinceUnixEpoch: w.clock}}
    w.lose(() => assert.equal(hitCharacter(now, characterOf(now, 'npc:' + key), 50, {walkable: () => true}, {who: '', impact: 0, cause: 'swing', weapon: 'sword', from: at}), 'kill'))
    assert.equal(db.stack.id.find(wood).amount, 35, 'all of it'); for (const id of [...ids, wood]) { const i = db.item.id.find(id); assert.equal(i.owner, '', 'on the ground'); assert.ok(off(i, at) < 1.5, 'where they fell') }
    w.until('the next one brings it all in', 700, () => ids.every(id => stocked(w, n).includes(id)) && !db.item.id.find(wood), () => w.lose(() => {}))
    const last = one(w, n, 'custodian').key; assert.notEqual(last, key); assert.ok(items(w).length >= before - 1); assert.ok(!db.stack.id.find(wood))
    return 'all three lay where they fell, and were brought in by the next'
  },
  full() {
    const {w, n, site} = begun(), key = one(w, n, 'custodian').key, cells = openCells(w, site), stock = Array.from({length: 39}, () => w.db.item.insert({id: 0n, roomId: w.room, def: 'sword', owner: stallOf(w, n), slot: '', scope: 'away:' + stallOf(w, n), x: 0, z: 0}).id)
    const ids = [20, 30].map(i => lay(w, 'sword', cells[i]))
    w.until('room for one', 300, () => stocked(w, n).length === 40, w.books); w.run(60, () => { w.books(); assert.ok(!packed(w, key).length && stocked(w, n).length === 40, 'and no more') })
    assert.equal(ids.filter(id => !w.db.item.id.find(id).owner).length, 1)
    w.db.item.id.delete(stock[0]); w.until('and the other once one is sold', 300, () => ids.every(id => stocked(w, n).includes(id)), w.books)
    return '40, and the next once there is room'
  },
  stores() {
    let {w, n, site} = begun(), key = one(w, n, 'custodian').key, cells = openCells(w, site)
    for (let i = 0; i < 40; i++) w.db.item.insert({id: 0n, roomId: w.room, def: 'sword', owner: stallOf(w, n), slot: '', scope: 'away:' + stallOf(w, n), x: 0, z: 0})
    const sword = lay(w, 'sword', cells[10]), gems = pile(w, 'gems', 7, cells[12]), all = [['wood', 50, 20], ['wood', 30, 26], ['metal', 20, 34], ['gold', 45, 40], ['wood', 50, 60], ['metal', 9, 70]].map(([what, amount, i]) => pile(w, what, amount, cells[i]))
    let look = handedIn(w, n), most = 0
    w.until('they have some of it', 300, () => packed(w, key).length > 1, look)
    // Saved with it in their hands, and opened again.
    const had = packed(w, key), left = loose(w); w = stage.open('alpha', {from: w}); assert.deepEqual([packed(w, key), loose(w)], [had, left]); look = handedIn(w, n)
    // One of them to somebody else, before anybody has it.
    const theirs = all.filter(id => w.db.item.id.find(id)?.owner === '').pop(), {amount} = w.db.stack.id.find(theirs); w.db.item.id.update({...w.db.item.id.find(theirs), owner: 'c0ffeeB', slot: 'pack:0', scope: 'pack:c0ffeeB'}); look = handedIn(w, n)
    w.until('the rest is in the stores', 600, () => all.every(id => id === theirs || !w.db.item.id.find(id)), () => { look(); most = Math.max(most, packed(w, key).length) })
    w.run(30, look); assert.deepEqual(loose(w), {wood: 0, metal: 0, gold: 0, gems: 7}); assert.equal(w.db.stack.id.find(theirs).amount, amount, 'theirs who took it')
    assert.equal(w.db.item.id.find(gems).owner, '', 'nobody has a use for that'); assert.equal(w.db.item.id.find(sword).owner, '', 'nor room for that')
    assert.ok(most <= 3 && stocked(w, n).length === 40 && stocked(w, n).every(id => w.db.item.id.find(id).def === 'sword'), 'and none of it is for sale at the fence')
    return 'all but what somebody else took, to the unit, with the fences full; saved on the way'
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
    if (only !== 'posts') stage = staged(true)
    const w = stage.open('alpha'), n = w.sites[0].name, at = f => w.db.posted.key.find(f.key)?.work, out = role => w.people(n, role).find(f => /\/\d+$/.test(at(f) ?? '')), post = () => [...w.db.outpost.iter()].find(o => o.town === w.room + '/' + n)
    w.until('an outpost', 600, () => !!post(), w.books); w.until('its two, and the hall\'s', 900, () => !!out('fence') && !!out('custodian') && w.people(n, 'fence').length === 2 && w.people(n, 'custodian').length === 2, w.books)
    const o = post(), key = out('custodian').key, home = {x: o.doorX, z: o.doorZ}, hall = w.people(n, 'custodian').find(f => f.key !== key).key
    // Where they stroll is drawn anew each time, one of all the town's buildings: this once it's a corner of their outpost.
    w.lose(() => { w.db.route.key.delete(key); w.db.folk.key.update({...rowOf(w, key), job: 'gate', at: `stroll ${o.key}#0@`, leg: 0, tries: 0, legAt: w.clock, nextAt: w.clock}) })
    // Wherever they are on their way out there, a pause of theirs is just over, in a second that is not one they look about in anyhow.
    let h = 7; for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0
    const beat = () => Number((w.clock / 1_000_000n + BigInt(h)) % 8n)
    w.until('they are out there', 200, () => off(bodyOf(w, key), home) < 14 && beat() > 1 && beat() < 6, w.books)
    const {x, z} = bodyOf(w, key), id = lay(w, 'sword', {x: Math.round(x), z: Math.round(z)}); let had = false
    w.lose(() => { w.db.route.key.delete(key); w.db.folk.key.update({...rowOf(w, key), job: 'linger', at: String(w.clock), leg: 0, tries: 0, legAt: w.clock, nextAt: w.clock}) })
    w.until('they take what lies at their feet', 1, () => packed(w, key).includes(id), w.books); assert.ok(beat() > 0, 'and at once')
    w.until('it is the town\'s to sell', 200, () => stocked(w, n).includes(id), () => { w.books(); had ||= packed(w, key).includes(id); assert.ok(!packed(w, hall).length, 'not the one from the hall') })
    assert.ok(had && off(bodyOf(w, key), home) < 14, 'brought home to the outpost')
    // Raw stuff goes into the stores of the building they are based in: all of it there, none of it in the hall, and the town has as much more.
    const T = w.room + '/' + n, desk = w.db.station.key.find(key).work, lies = work => { const r = work === T + '/0' ? w.db.townStock.key.find(T + '/stock/metal') : w.db.workStock.key.find(work + '/stock/metal'); return r ? r.amount + r.war : 0 }
    assert.notEqual(desk, T + '/0'); w.until('a moment as before', 10, () => beat() > 1 && beat() < 6, w.books); const b = bodyOf(w, key), raw = pile(w, 'metal', 37, {x: Math.round(b.x), z: Math.round(b.z)}), look = handedIn(w, n); let was
    w.lose(() => { w.db.route.key.delete(key); w.db.folk.key.update({...rowOf(w, key), job: 'linger', at: String(w.clock), leg: 0, tries: 0, legAt: w.clock, nextAt: w.clock}) })
    w.until('they take that too', 1, () => packed(w, key).includes(raw), look)
    w.until('and it is in the stores', 200, () => { if (!w.db.item.id.find(raw)) return true; assert.ok(packed(w, key).includes(raw)); was = {post: lies(desk), hall: lies(T + '/0'), all: w.stores(n).metal}; return false }, look)
    assert.ok(!w.db.stack.id.find(raw) && off(bodyOf(w, key), home) < 14, 'by their own hands, at the outpost')
    assert.deepEqual({post: lies(desk), hall: lies(T + '/0'), all: w.stores(n).metal}, {post: was.post + 37, hall: was.hall, all: was.all + 37}, 'all of it out there')
    for (const role of ['fence', 'custodian']) w.run(20, () => { w.books(); assert.ok(w.people(n, role).length <= 2) })
    // The same world where a building holds only so much (towns.ts stores), and that one is full: they walk on with it to one with room, and put it down there.
    const holds = u => [...u.db.workStock.iter()].filter(g => g.work === desk).reduce((all, g) => all + g.amount + g.war, 0), each = Math.max(200, holds(w) + 37) // however much lies there by now, 37 more is one too many
    const v = staged(true, {each}).open('alpha', {from: w}), held = work => [...v.db.workStock.iter()].filter(g => g.work === work).reduce((all, g) => all + g.amount + g.war, 0), full = desk + '/stock/stone', row = v.db.workStock.key.find(full)
    const fill = each - 36 - held(desk) + (row ? row.amount + row.war : 0); assert.ok(fill > 0, 'room for 36 more there: ' + fill); const it = bodyOf(v, key), more = pile(v, 'metal', 37, {x: Math.round(it.x), z: Math.round(it.z)}), see = handedIn(v, n); let had2, from
    v.lose(() => { const now = {key: full, roomId: v.room, town: T, work: desk, resource: 'stone', amount: fill, war: 0}; if (row) v.db.workStock.key.update(now); else v.db.workStock.insert(now)
      v.db.route.key.delete(key); v.db.folk.key.update({...rowOf(v, key), job: 'linger', at: String(v.clock), leg: 0, tries: 0, legAt: v.clock, nextAt: v.clock}) })
    v.until('they take it', 9, () => packed(v, key).includes(more), see)
    const places = () => Object.fromEntries([...v.db.townWork.iter()].filter(k => k.town === T).map(k => [k.key, k.index ? held(k.key) : 0]))
    v.until('and it is in some stores', 400, () => { if (!v.db.item.id.find(more)) return true; had2 = {places: places(), all: v.stores(n).metal}; from = bodyOf(v, key); return false }, see)
    const now = places(), got = Object.keys(now).find(k => now[k] === had2.places[k] + 37), into = v.db.townWork.key.find(got ?? T + '/0'), s = v.db.townSite.key.find(into.key)
    assert.equal(v.stores(n).metal, had2.all + 37, 'all of it, once'); assert.notEqual(into.key, desk); assert.ok(held(desk) <= each, 'no more there than it holds')
    assert.ok(from.x > s.minX - 4 && from.x < s.maxX + 5 && from.z > s.minZ - 4 && from.z < s.maxZ + 5, 'by their own hands, at the ' + into.name + ': ' + [from.x, from.z, s.minX, s.maxX, s.minZ, s.maxZ])
    return 'one of each at the outpost and at the hall; what lay out there was brought in there, and the metal is in its stores; with those full, at the ' + into.name + ', ' + Math.round(off(from, home)) + ' cells off'
  },
  apart() {
    const {w, n, other} = begun(), of = name => { const s = w.sites.find(s => s.name === name), at = s.plan.works[0].front; return {x: s.site.x + at.x, z: s.site.z + at.z} }, mine = lay(w, 'sword', of(n)), theirs = lay(w, 'sword', of(other))
    w.until('each has its own', 300, () => stocked(w, n).includes(mine) && stocked(w, other).includes(theirs), w.books); assert.ok(!stocked(w, n).includes(theirs) && !stocked(w, other).includes(mine))
    const again = stage.open('alpha', {from: w}); again.run(30, again.books); assert.ok(stocked(again, n).includes(mine) && stocked(again, other).includes(theirs), 'and after it is opened again')
    w.api.leave(w.host); w.api.joinRoom(w.host, {roomId: 'alpha', intent: 'host'}); assert.ok(!stocked(w, n).length && !stocked(w, other).length, 'a new world has none of it')
    return 'each its own, kept over a restart, gone with the world'
  },
}
for (const name of only ? [only] : Object.keys(parts)) { const from = Date.now(); console.log('PASS towns-traders ' + name + ': ' + parts[name]() + (process.env.TIMES ? ' [' + (Date.now() - from) + ' ms]' : '')) }
