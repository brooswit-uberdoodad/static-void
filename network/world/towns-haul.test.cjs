// Goods all over a town (towns.ts stores): what is brought home goes into a building they can walk to.
//   1. What such data must say, and a town without it takes loads nowhere else than before.
//   2. A load goes into the nearest building with room, once, and they are in it when they put it down. Not into a home,
//      though they stand in one with room for it: what is in there is its people's, and the town neither counts, spends nor moves it.
//      Nor from outside it, however near they are to its room with a wall between: only in there, on its floor.
//      Should the building fill up while they are on their way, they keep the load and take it on to the next, and none of it
//      turns up anywhere else. With no room anywhere it goes to the hall.
//   3. A storehouse comes first, also a little further off, at a place of its own (station `store`). Not from too far off,
//      not without room, and not when there is no way in: then the load ends up in another.
//   4. A town of before opened with such data: nothing of it moves, and no building is ever over what it holds.
//      All of it is on the books at every tick.
//   5. A custodian of an outpost on a raised floor, down on the ground beside it with metal they found, which no worker may bring
//      there: they have it until they are up in it, and then it lies there alone, once.
//   6. The same for the hall of a town on land left as it is, which is a building out there like any other: a worker with a load
//      and a custodian with metal come from outside its door and have all of it until they stand in there, up on its floor.
//      While it lies in ruins, without a floor to stand on, they put it down on the ground in there.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-haul.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const quiet = p => { p.towns.raid = {size: 2, first: 3600, for: 120}; for (const t of p.towns.towns) t.studies = [] }
const {towns, check, open, out} = homes({gather: true, storing: true, change: quiet})
const {unpackBlocks, packBlocks, SECTION} = require(out + '/check/masonry.js'), {roomIn} = require(out + '/check/stores.js'), {isHome} = require(out + '/check/towns.js')
const notes = [], cell = v => Math.floor(v + 0.5), off = (p, q) => Math.max(Math.abs(p.x - q.x), Math.abs(p.z - q.z))

// ---- 1. The data ----
{
  const copy = change => { const t = JSON.parse(JSON.stringify(towns)); change(t); return t }, bad = (change, why) => assert.throws(() => check(copy(change)), why)
  check(copy(() => {}))
  bad(t => { delete t.stores }, /holds goods, which takes stores/)
  bad(t => { t.stores.each = -1 }, /stores must have/); bad(t => { t.stores = {} }, /stores must have/); bad(t => { t.stores.detour = 0.5 }, /stores must have/)
  bad(t => { t.buildings.farm.holds = 1.5 }, /farm holds must be/); bad(t => { t.buildings.house.holds = 500 }, /house holds goods of the town, and is a home/); bad(t => { t.buildings.hall.holds = 5 }, /hall is the hall/)
  bad(t => { t.buildings.storehouse.holds = towns.load - 1 }, /room for a load/); bad(t => { t.buildings.storehouse.storehouse = 1 }, /true or false/)
  // A home is where there are beds and the town has nothing to do.
  const only = (name, change = () => {}) => isHome(copy(change), name)
  assert.deepEqual(Object.keys(towns.buildings).filter(name => only(name)), ['house'])
  assert.ok(!only('farm', t => { t.buildings.farm.homes = 2 }), 'a farm with a bedroom is still a farm')
  for (const [k, v] of Object.entries({takes: ['wood'], storehouse: true, grows: {each: 40, again: 90}, jobs: {x: 1}})) assert.ok(!only('house', t => { t.buildings.house[k] = v }), k)
  assert.ok(!only('house', t => { t.towns[0].units[1].at = 'house' }), 'nor is one where somebody learns a job')
  assert.deepEqual([roomIn(20), roomIn(20, {town: {wood: 8}, war: {gold: 5}}), roomIn(20, {town: {wood: 30}, war: {}})], [20, 7, 0])
}

// ---- 2. and 3. One load at a time ----
const w = open('alpha'), {db} = w, [{name: n}] = w.sites, one = what => w.works(n, what)[0]
const plenty = () => w.lose(() => { db.town.key.update({...w.town(n), gold: 3000, wood: 3000}); for (const r of ['stone', 'food']) { const key = 'alpha/' + n + '/stock/' + r, row = db.townStock.key.find(key); if (row) db.townStock.key.update({...row, amount: 900}) } })
// Whatever they begin is up at once.
w.run(1); plenty()
w.until('a house, a farm and a storehouse', 400, () => ['house', 'farm', 'storehouse'].every(k => one(k)?.finished), () => { for (const k of [...db.townWork.iter()]) if (k.town === 'alpha/' + n && !k.finished) w.raise(k) })
for (const g of [...db.workStock.iter()]) w.lose(() => db.workStock.key.delete(g.key))
const inIt = (v, work) => [...v.db.workStock.iter()].filter(g => g.work === work.key).reduce((all, g) => all + g.amount + g.war, 0)
const blocksOf = (v, work) => unpackBlocks(v.db.townPlan.key.find(work.key).blocks)
const about = work => { const all = blocksOf(w, work), of = f => all.map(f); return {minX: Math.min(...of(b => b.x)), maxX: Math.max(...of(b => b.x)), minZ: Math.min(...of(b => b.z)), maxZ: Math.max(...of(b => b.z))} }
const inside = (work, b) => { const o = about(work); return cell(b.x) >= o.minX && cell(b.x) <= o.maxX && cell(b.z) >= o.minZ && cell(b.z) <= o.maxZ }
const spots = work => JSON.parse(db.townPlan.key.find(work.key).spots)
const all = w.works(n).filter(k => towns.buildings[k.name] && k.finished)
/** Goods put there, for them to find. */
const fill = (v, work, amount, room = 'alpha') => { const key = work.key + '/stock/stone'; if (v.db.workStock.key.find(key)) v.db.workStock.key.delete(key); if (amount) v.db.workStock.insert({key, roomId: room, town: work.town, work: work.key, resource: 'stone', amount, war: 0}) }
/** The same town once more, with a change to it; one worker with a load of wood in hand stands at that spot, and nobody else there works. Where the load goes.
 * during: called at every tick they have it in hand; true when it has just changed what lies there. */
function carry(spot, change = () => {}, during = () => {}, job = '') {
  const v = open('alpha', {from: w}), f = v.people(n, 'worker')[0] ?? v.people(n, 'folk')[0], {key} = f
  v.lose(() => {
    change(v)
    for (const o of v.people(n)) if (o.key !== key) v.db.npc.key.update({...v.db.npc.key.find(o.key), health: 0})
    v.db.npcBody.key.update({...v.db.npcBody.key.find(key), x: spot.x, z: spot.z, y: 0, vy: 0, grip: 0}); v.db.npc.key.update({...v.db.npc.key.find(key), x: spot.x, z: spot.z})
    v.db.folk.key.update({...f, unit: n + '-worker', job, at: '', tries: 0, leg: 0, gold: 0, wood: towns.load, nextAt: 0n, shun: ''}); v.db.route.key.delete(key); v.db.burden.key.delete(key)
  })
  const had = all.map(k => inIt(v, k)), hall = v.town(n), from = v.clock
  v.until('a load is put down', 200, () => !v.db.folk.key.find(key).wood, () => {
    v.books()
    if (!v.db.folk.key.find(key).wood) return
    assert.equal(v.db.folk.key.find(key).wood, towns.load, 'all of it in hand until then')
    if (during(v, v.db.npcBody.key.find(key))) all.forEach((k, i) => { had[i] = inIt(v, k) })
  })
  const at = v.db.npcBody.key.find(key), got = all.filter((k, i) => k.index && inIt(v, k) !== had[i]), now = v.town(n)
  if (got.length) { const [k] = got; assert.equal(got.length, 1); assert.equal(inIt(v, k), had[all.indexOf(k)] + towns.load, 'once, and whole') }
  else assert.equal(now.wood + now.warWood, hall.wood + hall.warWood + towns.load)
  return {work: got[0] ?? one('hall'), at, seconds: Number(v.clock - from) / 1e6}
}
const house = one('house'), store = one('storehouse'), farm = one('farm'), room = work => spots(work).find(s => !/^(door$|station:|fitted:)/.test(s.name))
{
  assert.ok(house.finished && store.finished && farm.finished)
  const none = v => fill(v, store, 2000), here = room(house)
  const put = carry(here, none), at = put.work; assert.notEqual(at.name, 'house', 'past the home they stand in, which has room'); assert.ok(at.index && inside(at, put.at), 'into another: ' + at.name)
  const next = carry(here, v => { fill(v, store, 2000 - towns.load); fill(v, at, 201 - towns.load) })
  assert.ok(![at.key, house.key].includes(next.work.key), 'not where there is no room'); assert.ok(next.work.index && inside(next.work, next.at), 'on to another: ' + next.work.name)
  // The last of the room goes to somebody else just before they get there, and there is some again in the storehouse.
  let filled
  const late = carry(here, none, (v, b) => { const to = room(at); if (filled || Math.hypot(b.x - to.x, b.z - to.z) > 12) return; filled = v.clock; v.lose(() => { fill(v, at, 201 - towns.load); fill(v, store, 2000 - towns.load) }); return true })
  assert.ok(filled, 'they were nearly there'); assert.equal(late.work.key, store.key, 'on to the storehouse with all of it'); assert.ok(inside(late.work, late.at), 'by their own hands')
  const full = v => { for (const k of all) if (k.index && k.name !== 'house') fill(v, k, k === store ? 2000 : 900) }
  const last = carry(here, full); assert.equal(last.work.index, 0, 'the hall takes what no other does'); assert.ok(inside(last.work, last.at))
  notes.push('from a home past it into the ' + at.name + ', without room into the ' + next.work.name + ', filled on the way into the ' + late.work.name + ', and with none anywhere into the hall')
}
{
  // They begin right outside the farm, and then the hall, as if they had got there, at places on open ground within arm's reach of its room but for the
  // wall. (The farm's is one cell nearer to it than it was planned.) Nothing goes through the wall: they have it until they stand in there, on its floor.
  const nearer = {...room(farm), x: room(farm).x + 1}, moved = v => { const plan = v.db.townPlan.key.find(farm.key); v.db.townPlan.key.update({...plan, spots: JSON.stringify(spots(farm).map(s => s.name === nearer.name && s.y === nearer.y ? nearer : s))}) }
  for (const [work, to] of [[farm, nearer], [one('hall'), room(one('hall'))]]) {
    const o = about(work), outside = []
    assert.ok(inside(work, to) && !blocksOf(w, work).some(b => b.x === to.x && b.z === to.z && b.y > 0 && b.y < 3), 'a place to stand')
    for (let x = o.minX - 1; x <= o.maxX + 1; x++) for (let z = o.minZ - 1; z <= o.maxZ + 1; z++)
      if ((x < o.minX || x > o.maxX || z < o.minZ || z > o.maxZ) && Math.max(Math.abs(x - to.x), Math.abs(z - to.z)) <= 3.5) outside.push({x, z})
    assert.ok(outside.length > 2, 'places outside near the room of the ' + work.name + ': ' + outside.length)
    for (const s of [outside[0], outside[outside.length >> 1], outside[outside.length - 1]]) {
      const put = carry(s, v => { fill(v, store, 2000); moved(v) }, () => {}, 'store'), floor = put.work === farm ? nearer : room(put.work)
      assert.ok(inside(put.work, put.at), 'put down only in there: ' + JSON.stringify([put.work.name, put.at.x, put.at.z])); assert.ok(Math.abs(put.at.y - floor.y) < 1, 'on its floor')
    }
    notes.push('from 3 of ' + outside.length + ' places outside the ' + work.name + ' within reach of its room but for the wall, a load is put down only once they are inside')
  }
}
{
  // What is in somebody's home, in a town that has next to nothing itself.
  const v = open('alpha', {from: w}), rows = u => [...u.db.workStock.iter()].filter(g => g.work === house.key), told = u => JSON.stringify([u.stores(n), u.api.townsInMyRoom({sender: u.host.sender, db: u.db})], (_, x) => typeof x === 'bigint' ? String(x) : x)
  v.lose(() => { v.db.town.key.update({...v.town(n), gold: 5, wood: 5, warGold: 0, warWood: 0}); for (const g of [...v.db.workStock.iter()]) v.db.workStock.key.delete(g.key) })
  const said = told(v)
  v.lose(() => { for (const resource of ['gold', 'wood', 'stone', 'metal', 'food']) v.db.workStock.insert({key: house.key + '/stock/' + resource, roomId: 'alpha', town: house.town, work: house.key, resource, amount: 5000, war: 700}) })
  assert.equal(told(v), said, 'the town has no more for it')
  const theirs = JSON.stringify(rows(v)); v.run(90, () => { v.books(); assert.equal(JSON.stringify(rows(v)), theirs, 'and nobody takes any, or brings more') })
  const again = open('alpha', {from: v}); assert.equal(JSON.stringify(rows(again)), theirs); again.run(20, again.books); assert.equal(JSON.stringify(rows(again)), theirs, 'nor once it is opened again')
  notes.push('5,700 each of five things in a home stay there for 110 s, uncounted, in a town with 5 gold and 5 wood')
}
{
  const cells = spots(store).filter(s => s.name === 'station:store'); assert.ok(cells.length)
  // Somewhere nearer to another than to the storehouse, but not much, and somewhere far from it.
  const by = all.filter(k => k.index && k !== store).map(k => ({k, at: room(k), more: Math.min(...cells.map(c => off(c, room(k))))})).sort((p, q) => p.more - q.more)
  const near = by[0], others = by.filter(k => k.k.name !== 'house'), far = others[others.length - 1]
  notes.push('the storehouse is ' + near.more + ' cells from the ' + near.k.name + ' and ' + far.more + ' from the ' + far.k.name)
  assert.ok(near.more < 30 && far.more > 40, 'one of them near enough, and one not')
  const first = carry(near.at); notes.push('from the first the load goes to the ' + first.work.name)
  assert.equal(first.work.key, store.key); assert.ok(inside(store, first.at) && cells.some(c => Math.hypot(c.x - first.at.x, c.z - first.at.z) <= 1.7), 'at a place of its own')
  assert.equal(carry(far.at).work.key, far.k.key, 'not from too far off')
  assert.equal(carry(near.at, v => fill(v, store, 2001 - towns.load)).work.key, others.reduce((a, b) => off(a.at, near.at) <= off(b.at, near.at) ? a : b).k.key, 'nor without room')
  // Its doorway built shut.
  const shut = v => {
    const o = about(store), plan = v.db.townPlan.key.find(store.key), blocks = blocksOf(v, store), at = new Set(blocks.filter(b => b.y < 2).map(b => b.x + ',' + b.z + ',' + b.y)), more = []
    const y0 = cells[0].y
    for (let x = o.minX; x <= o.maxX; x++) for (let z = o.minZ; z <= o.maxZ; z++) if ([o.minX, o.maxX].includes(x) || [o.minZ, o.maxZ].includes(z))
      for (const y of [y0, y0 + 1]) if (!at.has(x + ',' + z + ',' + y)) more.push({id: 700, x, y, z, turns: 0})
    assert.ok(more.length >= 2 && more.length < 12, 'a doorway to fill: ' + more.length)
    const now = [...blocks, ...more], full = plan.full + more.map(() => '5').join('')
    let state = ''; for (let s = 0; s * SECTION < blocks.length; s++) state += v.db.townBlocks.key.find(store.key + '/' + s).state
    state += more.map(() => '5').join('')
    for (let s = 0; s * SECTION < now.length; s++) { const part = {...v.db.townBlocks.key.find(store.key + '/0'), key: store.key + '/' + s, section: s, state: state.slice(s * SECTION, (s + 1) * SECTION)}
      if (v.db.townBlocks.key.find(part.key)) v.db.townBlocks.key.update(part); else v.db.townBlocks.insert(part) }
    v.db.townPlan.key.update({...plan, blocks: packBlocks(now), full}); const k = v.db.townWork.key.find(store.key); v.db.townWork.key.update({...k, total: now.length, stamp: k.stamp + 1n})
  }
  const past = carry(near.at, shut); assert.notEqual(past.work.key, store.key, 'nor through a wall')
  notes.push('and with its door built shut to the ' + past.work.name + ', after ' + past.seconds.toFixed(0) + ' s, not ' + first.seconds.toFixed(0))
}

// ---- 4. A town of before ----
{
  const plain = homes({gather: true, change: quiet}), after = homes({gather: true, change: p => { quiet(p); p.towns.stores = {each: 60} }})
  assert.equal(plain.towns.stores, undefined)
  const old = plain.open('beta'), names = old.sites.map(s => s.name), dump = v => ['town', 'townStock', 'workStock', 'townWork', 'burden'].map(t => [...v.db[t].iter()])
  const rich = v => v.lose(() => { for (const m of names) v.db.town.key.update({...v.town(m), gold: 3000, wood: 3000}) })
  old.run(1); rich(old)
  old.run(60, () => { old.books(); for (const k of [...old.db.townWork.iter()]) if (!k.finished) old.raise(k) })
  const made = [...old.db.workStock.iter()].filter(g => !['smelter', 'barracks'].includes(old.db.townWork.key.find(g.work).name)); assert.deepEqual(made, [], 'loads go to the hall, as they did')
  // More than any building may hold, from the days when nobody counted.
  const [far] = old.works(names[0], 'farm'); old.lose(() => fill(old, far, 90, 'beta'))
  const was = names.map(m => old.stores(m)), v = after.open('beta', {from: old})
  assert.deepEqual(names.map(m => v.stores(m)), was); assert.deepEqual(dump(v), dump(old), 'opened, and nothing moved')
  let most = 0; const used = new Set(), held = new Map([...v.db.townWork.iter()].map(k => [k.key, inIt(v, k)]))
  v.run(150, () => { v.books(); for (const k of [...v.db.townWork.iter()]) {
    const has = inIt(v, k), had = held.get(k.key) ?? 0; held.set(k.key, has); if (!k.index) continue
    if (has) used.add(k.name); assert.ok(!has || k.name !== 'house', 'none of it in a home'); if (k.key !== far.key) most = Math.max(most, has); assert.ok(has <= Math.max(60, had), k.key + ' takes in no more than it holds: ' + has)
  } })
  assert.ok(used.size > 1, 'goods lie in several buildings: ' + [...used])
  notes.push('a town of before, opened so: the same goods in the same places; 150 s on they lie in ' + [...used].sort().join(', ') + ', no more than ' + most + ' in one, and what held 90 keeps ' + inIt(v, far))
}

const metals = s => { for (const [was, now] of [['twoHandedEquipment?:string,', 'twoHandedEquipment?:string, resource?:string, stack?:number,'], ["  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n  metal: {resource:'metal', stack:50},"]]) { assert.ok(s.includes(was), was); s = s.replace(was, now) } return s }
const custodians = p => { for (const t of p.towns.towns) { t.units.push({creature: t.name + '-custodian', role: 'custodian', at: 'hall', cost: {gold: 20}, seconds: 5, equipment: '', health: 3, places: 1, pace: 0.8}); p.towns.outposts.jobs[t.name + '-custodian'] = 1 } }
// ---- 5. Up to an outpost, by who is based there ----
{
  const far = homes({gather: true, coast: true, outposts: true, storing: true,
    ruled: metals, change: p => { quiet(p); Object.assign(p.towns.start, {gold: 3000, wood: 6000}); custodians(p) }})
  const v = far.open('beta'), up = () => { for (const k of [...v.db.townWork.iter()]) if (!k.finished) v.raise(k) }
  v.until('an outpost', 900, () => [...v.db.outpost.iter()].length > 0, up); up()
  const [o] = v.db.outpost.iter(), m = o.town.split('/')[1], {key: work, name} = v.works(m, 'outpost')[0], to = JSON.parse(v.db.townPlan.key.find(work).spots).find(s => s.name === 'door')
  assert.ok(!far.towns.buildings[name].takes.includes('metal'), 'workers bring none there'); assert.ok(o.base >= 2 && to.y === o.base, 'its floor is up above the ground: ' + to.y)
  const metal = u => JSON.stringify([...[...u.db.workStock.iter()].map(g => [g.work, g]), ...[...u.db.townStock.iter()].map(g => [g.town, g])].filter(([, g]) => g.town === o.town && g.resource === 'metal' && g.amount + g.war).map(([at, g]) => [at, g.amount + g.war]).sort())
  const within = b => cell(b.x) >= o.minX && cell(b.x) <= o.maxX && cell(b.z) >= o.minZ && cell(b.z) <= o.maxZ && Math.abs(b.y - to.y) < 1, took = []
  // Behind its back wall, and right in front of its door.
  for (const spot of [{x: o.minX + o.maxX - to.x, z: o.minZ + o.maxZ - to.z}, {x: o.doorX, z: o.doorZ}]) {
    const u = far.open('beta', {from: v}), [f] = u.people(m), {key} = f, out = {x: spot.x + (spot.x === o.maxX ? 1 : spot.x === o.minX ? -1 : 0), z: spot.z + (spot.z === o.maxZ ? 1 : spot.z === o.minZ ? -1 : 0)}
    assert.ok(cell(out.x) < o.minX || cell(out.x) > o.maxX || cell(out.z) < o.minZ || cell(out.z) > o.maxZ, 'outside'); let id
    u.lose(() => {
      u.db.npcBody.key.update({...u.db.npcBody.key.find(key), ...out, y: 0, vy: 0, grip: 0}); u.db.npc.key.update({...u.db.npc.key.find(key), ...out})
      u.db.folk.key.update({...f, unit: m + '-custodian', job: '', at: '', tries: 0, leg: 0, gold: 0, wood: 0, nextAt: 0n, shun: ''}); u.db.route.key.delete(key); u.db.burden.key.delete(key)
      u.db.posted.insert({key, roomId: 'beta', town: o.town, work}); u.db.station.key.delete(key); u.db.station.insert({key, roomId: 'beta', town: o.town, work, unit: m + '-custodian', kind: '', n: 0})
      id = u.db.item.insert({id: 0n, roomId: 'beta', def: 'metal', owner: 'npc:' + key, slot: 'pack:0', scope: 'pack:npc:' + key, x: 0, z: 0}).id; u.db.stack.insert({id, roomId: 'beta', amount: 37})
    })
    const from = u.clock; assert.equal(metal(u), '[]')
    u.until('it is put down', 120, () => !u.db.stack.id.find(id), () => { if (u.db.stack.id.find(id)) { assert.equal(u.db.stack.id.find(id).amount, 37); assert.equal(metal(u), '[]', 'none of it anywhere before that') } })
    const b = u.db.npcBody.key.find(key); assert.ok(within(b), 'up in there, on its floor: ' + [b.x, b.z, b.y]); assert.ok(!u.db.item.id.find(id))
    assert.equal(metal(u), JSON.stringify([[work, 37]]), 'all of it there and nowhere else'); took.push(Number(u.clock - from) / 1e6)
    u.run(20, () => assert.equal(metal(u), JSON.stringify([[work, 37]]), 'once'))
  }
  notes.push('37 metal of a custodian based at an outpost ' + o.base + ' blocks up: in its stores alone once they are up in it, ' + took.map(s => s.toFixed(0) + ' s').join(' and ') + ' from the ground behind it and at its door')
}
// ---- 6. A hall on land left as it is ----
{
  const wild = homes({gather: true, coast: true, natural: true, outposts: true, grows: true, grades: true, fences: true, storing: true, ruled: metals, change: p => { quiet(p); custodians(p) }})
  const v = wild.open('alpha'), took = []; assert.ok(v.natural)
  // The layout of a hall is tried once a turn, so the second town may begin a little over a second in.
  v.until('both towns begin', 10, () => v.sites.every(s => v.people(s.name).length))
  for (const {name: m} of v.sites) {
    const [hall] = v.works(m, 'hall'), town = 'alpha/' + m, plan = v.db.townPlan.key.find(hall.key), all = unpackBlocks(plan.blocks), rooms = JSON.parse(plan.spots), door = rooms.find(s => s.name === 'door'), to = rooms.find(s => s.name === 'stores')
    assert.ok(hall.index && hall.finished && !v.db.townWork.key.find(town + '/0'), 'a building with a number of its own'); assert.ok(to && to.y >= 2, 'and its floor up on its footing')
    const o = {minX: Math.min(...all.map(b => b.x)), maxX: Math.max(...all.map(b => b.x)), minZ: Math.min(...all.map(b => b.z)), maxZ: Math.max(...all.map(b => b.z))}
    const within = (b, low) => cell(b.x) >= o.minX && cell(b.x) <= o.maxX && cell(b.z) >= o.minZ && cell(b.z) <= o.maxZ && (low ? b.y < to.y + 1 : Math.abs(b.y - to.y) < 1)
    // Three cells out from the wall its door is in.
    const [[dx, dz]] = [[door.x - o.minX, [-1, 0]], [o.maxX - door.x, [1, 0]], [door.z - o.minZ, [0, -1]], [o.maxZ - door.z, [0, 1]]].sort((p, q) => p[0] - q[0]).map(p => p[1])
    const spot = {x: dx < 0 ? o.minX - 3 : dx > 0 ? o.maxX + 3 : door.x, z: dz < 0 ? o.minZ - 3 : dz > 0 ? o.maxZ + 3 : door.z}
    for (const how of ['worker', 'custodian', 'ruins']) {
      const u = wild.open('alpha', {from: v}), [f] = u.people(m), {key} = f, held = what => what === 'wood' ? u.town(m).wood + u.town(m).warWood : u.stores(m)[what], what = how === 'custodian' ? 'metal' : 'wood', much = what === 'metal' ? 37 : towns.load; let id
      u.lose(() => {
        for (const p of u.people(m)) if (p.key !== key) u.db.npc.key.update({...u.db.npc.key.find(p.key), health: 0})
        u.db.npcBody.key.update({...u.db.npcBody.key.find(key), ...spot, y: 0, vy: 0, grip: 0}); u.db.npc.key.update({...u.db.npc.key.find(key), ...spot})
        u.db.folk.key.update({...f, unit: m + (what === 'metal' ? '-custodian' : '-worker'), job: '', at: '', tries: 0, leg: 0, gold: 0, wood: what === 'wood' ? much : 0, nextAt: 0n, shun: ''}); u.db.route.key.delete(key); u.db.burden.key.delete(key)
        for (const k of u.works(m)) if (k.key !== hall.key) fill(u, k, 9000) // nowhere else to go with it
        if (what === 'metal') { id = u.db.item.insert({id: 0n, roomId: 'alpha', def: 'metal', owner: 'npc:' + key, slot: 'pack:0', scope: 'pack:npc:' + key, x: 0, z: 0}).id; u.db.stack.insert({id, roomId: 'alpha', amount: much}) }
      })
      if (how === 'ruins') u.raze(u.db.townWork.key.find(hall.key))
      const has = () => what === 'metal' ? u.db.stack.id.find(id)?.amount ?? 0 : u.db.folk.key.find(key).wood, was = held(what), from = u.clock
      u.until(how + ': it is put down', 120, () => !has(), () => { if (has()) assert.deepEqual([has(), held(what)], [much, was], 'all of it in hand until then') })
      const b = u.db.npcBody.key.find(key)
      assert.ok(within(b, how === 'ruins'), how + ' of ' + m + ': ' + [b.x, b.z, b.y]); assert.equal(held(what), was + much, 'in the hall, once')
      assert.ok(![...u.db.workStock.iter()].some(g => g.town === town && g.resource === what), 'and nowhere else'); took.push(how + ' ' + (Number(u.clock - from) / 1e6).toFixed(0) + ' s')
    }
  }
  notes.push('into the hall of a town on land left as it is only from inside, up on its floor, or on the ground in there while it lies in ruins: ' + took.join(', '))
}
console.log('PASS towns-haul: loads go into the buildings of a town that people can walk to\n  ' + notes.join('\n  '))
