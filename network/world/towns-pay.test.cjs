// What a town pays for a job is their pay who take it (townsfolk.ts, index.ts earns): the gold of its price goes out of the town's
// stores and into their own backpack, as an item like any other, in the same tick, once for each job.
//   paid       On every tick all that people of a town have of their own is more by just the gold of what was paid for then, and the town's
//              books say it is less by the same. A first job and the ones after it alike; what else a job takes is used up.
//   kept       A custodian brings what they find to the town and keeps what is their own, on a stack of its own.
//   fallen     Whoever dies leaves it where they fell, to the coin, for anybody to pick up.
//   full       With no place left in the backpack for all of it nobody goes from one job to the next: they don't set out, or don't go on
//              with it, and nothing is paid, put by or put down. With room for all of it they do, over a publish too, and are paid once.
//   first      That of a first job lies at their feet then, on as many stacks as it takes, and they have the job all the same.
//   saved      Over a publish: who had paid before there was any pay gets none, who hadn't yet is paid as they do, and all a custodian had on
//              them is still the town's.
//   none       In a game without gold to carry a job costs what it did, and nobody has anything of it.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-pay.test.cjs [paid|kept|fallen|full|first|saved|none]
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const ROOM = 'alpha', MOST = 50, SWORD = 'sword'
const change = pack => {
  const t = pack.towns
  t.raid = {size: 2, first: 36_000, for: 60}
  t.start = {...t.start, gold: 3000, wood: 2000, metal: 400, food: 2000, stone: 800}
  t.buildings.house.homes = 12
  t.buildings.forge = {structure: 'farm', recipes: [{name: SWORD, from: {metal: 10}, items: {[SWORD]: 1}, seconds: 10, station: ['bench']}]}
  t.tilesets.town.tiles.find(o => o.room === 'stores').stations.push({kind: 'till', x: 3, z: 2})
  for (const town of t.towns) {
    const n = town.name, unit = role => town.units.find(u => u.role === role)
    delete t.buildings.hall.jobs[n + '-guard']
    // More than one stack takes, so that it is on two.
    Object.assign(unit('guard'), {from: [n + '-militia'], kit: [{'kit0.mainHand': SWORD}], places: 5, station: ['drill'], cost: {gold: 70, metal: 10}})
    town.units.push({creature: n + '-custodian', role: 'custodian', at: 'hall', cost: {gold: 20}, seconds: 5, equipment: '', health: 3, places: 1, pace: 0.8, station: ['till']})
  }
}
const ruled = s => [['twoHandedEquipment?:string,', '$& resource?:string, stack?:number,'], ["  bow: {hand:'two', equipment:'bow'},", `$&\n  gold: {resource:'gold', stack:${MOST}},`]]
  .reduce((s, [was, now]) => { assert.ok(s.includes(was), was); return s.replace(was, now) }, s)
const only = process.argv[2], options = {coast: true, gather: true, metal: 400, stations: true, change}
const stage = only === 'none' ? undefined : homes({...options, ruled})

const units = (w, i) => w.db.stack.id.find(i.id).amount, golds = w => [...w.db.item.iter()].filter(i => i.def === 'gold'), sum = (w, all) => all.reduce((n, i) => n + units(w, i), 0)
/** Their own, from the fourth place of a backpack on (items.ts isKept). */
const kept = i => i.slot.startsWith('pack:') && Number(i.slot.slice(5)) >= 3
const purse = (w, key) => golds(w).filter(i => i.owner === 'npc:' + key), has = (w, key) => sum(w, purse(w, key)), own = (w, key) => sum(w, purse(w, key).filter(kept))
const costOf = (w, r) => w.unit(r.town.split('/')[1], r.unit).cost
/** Every tick: the books, and all the gold there is on people and on the ground is more by the pay of just now, theirs whose job it is. */
function looks(w) {
  const read = () => ({all: sum(w, golds(w)), of: new Map([...w.db.folk.iter()].map(f => [f.key, own(w, f.key)])), hiring: new Map([...w.db.hiring.iter()].map(r => [r.key, {...r}]))})
  let was = read(); const paid = []
  const look = () => {
    w.books()
    const now = read(); let due = 0
    for (const [key, r] of now.hiring) if (r.until && !was.hiring.get(key)?.until) {
      const {gold} = costOf(w, r); due += gold; paid.push({key, unit: r.unit, gold})
      assert.equal(now.of.get(key) - was.of.get(key), gold, key + ' has the gold of it'); was.of.set(key, now.of.get(key))
    }
    assert.equal(now.all - was.all, due, 'and nobody has any other')
    for (const [key, n] of now.of) assert.equal(n, was.of.get(key) ?? 0, key + ' has what they had')
    for (const i of golds(w)) assert.ok(units(w, i) > 0 && units(w, i) <= MOST)
    was = now
  }
  // For what the test itself has moved.
  return Object.assign(look, {paid, again: () => { was = read() }})
}
const forge = (w, n) => w.holdings.made(w.host, ROOM, ROOM + '/' + n, SWORD, w.works(n, 'barracks')[0].key)
const kind = (w, n, unit) => w.people(n).filter(f => f.unit === n + '-' + unit)
/** A town with people in its jobs, and everybody's pay looked at from the first day. */
function begun() {
  const w = stage.open(ROOM), look = looks(w), ready = n => w.works(n, 'barracks')[0]?.finished && kind(w, n, 'militia').length && kind(w, n, 'custodian').length
  w.until('a town with militia and a custodian', 2400, () => w.sites.some(s => ready(s.name)), look)
  return {w, look, n: w.sites.map(s => s.name).find(ready)}
}
let first; const town = () => first ??= begun()
/** Somebody on the way to be a guard, who hasn't paid yet. */
function hopeful(w, n, look) {
  forge(w, n); let row
  w.until('militia on the way to be a guard', 900, () => !!(row = [...w.db.hiring.iter()].find(r => r.unit === n + '-guard' && !r.until)), look)
  return row.key
}
const parts = {
  paid() {
    const {w, look, n} = town(), key = hopeful(w, n, look), before = own(w, key), was = kind(w, n, 'militia')[0].unit
    assert.equal(before, w.unit(n, was).cost.gold, 'the pay of their first job')
    w.until('a guard', 300, () => w.db.folk.key.find(key).unit === n + '-guard', look)
    assert.equal(own(w, key), before + 70); assert.ok(purse(w, key).length > 1 && purse(w, key).every(i => i.slot.startsWith('pack:') && i.scope === 'pack:npc:' + key && !w.db.issued.id.find(i.id)))
    assert.ok(new Set(look.paid.map(p => p.unit)).size >= 4); assert.equal(sum(w, golds(w)), look.paid.reduce((s, p) => s + p.gold, 0), 'all the gold there is out of the stores')
    return look.paid.length + ' jobs paid for, ' + sum(w, golds(w)) + ' gold, all of it with those who took them; a guard has the pay of both'
  },
  kept() {
    const {w, look, n} = town(), {key} = kind(w, n, 'custodian')[0], mine = purse(w, key).map(i => [i.id, units(w, i)]), b = w.db.npcBody.key.find(key)
    assert.equal(own(w, key), 20)
    const {id} = w.db.item.insert({id: 0n, roomId: ROOM, def: 'gold', owner: '', slot: '', scope: ROOM, x: Math.round(b.x), z: Math.round(b.z)}); w.db.stack.insert({id, roomId: ROOM, amount: 17}); look.again()
    // The town's own books tell what comes in; what the test lays down it says itself.
    let held = false, found = 17
    w.until('it is the town\'s', 600, () => !w.db.item.id.find(id), () => {
      const now = w.db.stack.id.find(id)?.amount ?? 0; if (now !== found) w.brought.push([n, {gold: found - now}]); found = now
      if (w.db.item.id.find(id)?.owner === 'npc:' + key) { held = true; assert.ok(!kept(w.db.item.id.find(id))) }
      w.books(); assert.equal(own(w, key), 20)
    })
    assert.ok(held); assert.deepEqual(purse(w, key).map(i => [i.id, units(w, i)]), mine, 'the very stack they had'); look.again()
    return 'the 17 they found are in the stores, and their own 20 with them'
  },
  fallen() {
    const {w, look, n} = town(), {key} = kind(w, n, 'militia')[0], mine = purse(w, key).map(i => i.id), had = has(w, key), {hitCharacter, characterOf} = w.api.inside
    assert.ok(had >= 30)
    const at = w.db.npcBody.key.find(key), now = {...w.host, timestamp: {microsSinceUnixEpoch: w.clock}}
    w.lose(() => assert.equal(hitCharacter(now, characterOf(now, 'npc:' + key), 50, {walkable: () => true}, {who: '', impact: 0, cause: 'swing', weapon: 'sword', from: at}), 'kill'))
    assert.equal(sum(w, mine.map(id => w.db.item.id.find(id))), had); for (const id of mine) assert.equal(w.db.item.id.find(id).owner, '', 'nobody\'s now')
    for (const id of mine) { w.db.item.id.delete(id); w.db.stack.id.delete(id) } look.again()
    return 'all ' + had + ' of it on the ground, and nobody\'s'
  },
  full() {
    const {w, look, n} = town(), key = hopeful(w, n, look), before = own(w, key), mine = purse(w, key).map(i => [i.id, units(w, i)]), militia = w.db.folk.key.find(key).unit
    const aside = (d = w) => [...d.db.item.iter()].filter(i => i.owner === 'aside:' + key).length, going = (d = w) => d.db.hiring.key.find(key), sword = [...w.db.item.iter()].find(i => i.owner === 'aside:' + key).id
    const theirs = (k = key, d = w) => [...d.db.item.iter()].filter(i => i.owner === 'npc:' + k)
    const fill = (d, k) => { const used = new Set(theirs(k, d).map(i => i.slot)); return Array.from({length: 24}, (_, i) => 'pack:' + i).filter(slot => !used.has(slot)).map(slot => d.db.item.insert({id: 0n, roomId: ROOM, def: 'mace', owner: 'npc:' + k, slot, scope: 'pack:npc:' + k, x: 0, z: 0}).id) }
    const stuff = fill(w, key)
    // The 30 they have take 20 more on that stack, and the other 50 a place of their own.
    const lies = golds(w).filter(i => !i.owner).length, paid = look.paid.length, was = theirs().map(i => [i.id, i.slot]).sort(), guards = () => look.paid.slice(paid).filter(p => p.key === key).length
    w.run(1, look); w.until('they don\'t go for it after all', 60, () => !going(), look)
    w.run(90, () => { look(); assert.ok(!going(), 'nor set out again'); assert.equal(aside(), 0) })
    assert.ok(!['aside:' + key, 'npc:' + key].includes(w.db.item.id.find(sword).owner), 'and the sword isn\'t theirs: the town\'s again, or already with another')
    assert.deepEqual(theirs().map(i => [i.id, i.slot]).sort(), was, 'all of theirs where it was'); assert.deepEqual(purse(w, key).map(i => [i.id, units(w, i)]), mine)
    assert.equal(w.db.folk.key.find(key).unit, militia); assert.equal(guards(), 0, 'nothing paid'); assert.equal(golds(w).filter(i => !i.owner).length, lies, 'and none of it on the ground')
    // The same after a publish, and with one place for it they go, and have all of it.
    const again = stage.open(ROOM, {from: w}); again.run(30, () => { again.books(); assert.ok(!going(again)) })
    for (const d of [again, w]) {
      const free = stuff.find(id => Number(d.db.item.id.find(id).slot.slice(5)) >= 3); d.db.item.id.delete(free)
      // Nobody else of the militia has any for theirs, so the sword is for them.
      const others = kind(d, n, 'militia').filter(f => f.key !== key).flatMap(f => fill(d, f.key)); forge(d, n)
      d.until('a guard, with a place for the pay', 600, () => d.db.folk.key.find(key).unit === n + '-guard', d === w ? look : d.books)
      for (const id of others) d.db.item.id.delete(id)
      assert.equal(own(d, key), before + 70, 'paid once'); assert.equal(golds(d).filter(i => !i.owner).length, lies)
      for (const id of stuff) if (id !== free) assert.equal(d.db.item.id.find(id).owner, 'npc:' + key)
    }
    assert.equal(guards(), 1)
    return 'nobody set out, before a publish or after it; with one place more ' + before + ' and 70 are all with them'
  },
  first() {
    const {w, look, n} = town(); let row
    // One of a job with nobody waiting for it any more: the next of them is somebody's first.
    w.kill(kind(w, n, 'militia')[0]); w.run(1, w.books); for (const i of golds(w)) if (!i.owner) { w.db.item.id.delete(i.id); w.db.stack.id.delete(i.id) } look.again()
    w.until('somebody on the way to their first job', 900, () => !!(row = [...w.db.hiring.iter()].find(r => r.town.endsWith('/' + n) && !r.until && w.db.folk.key.find(r.key).unit === n + '-folk')), look)
    const {key} = row, {gold} = costOf(w, row), there = new Set(golds(w).map(i => i.id)), used = new Set([...w.db.item.iter()].filter(i => i.owner === 'npc:' + key).map(i => i.slot))
    for (let i = 0; i < 24; i++) if (!used.has('pack:' + i)) w.db.item.insert({id: 0n, roomId: ROOM, def: 'mace', owner: 'npc:' + key, slot: 'pack:' + i, scope: 'pack:npc:' + key, x: 0, z: 0})
    w.until('paid', 300, () => w.db.hiring.key.find(key)?.until > 0n, () => w.books())
    const down = golds(w).filter(i => !there.has(i.id) && !i.owner), b = w.db.npcBody.key.find(key)
    assert.equal(own(w, key), 0); assert.equal(sum(w, down), gold)
    for (const i of down) { assert.ok(Math.hypot(i.x - b.x, i.z - b.z) < 1); w.db.item.id.delete(i.id); w.db.stack.id.delete(i.id) }
    look.again(); w.until('the job is theirs all the same', 300, () => w.db.folk.key.find(key).unit === row.unit, look)
    return gold + ' at their feet, and the job is theirs'
  },
  saved() {
    const {w, look, n} = town(), key = hopeful(w, n, look), custodian = kind(w, n, 'custodian')[0].key
    // As a server from before has them: nobody has any pay.
    const before = () => { for (const i of golds(w)) { w.db.item.id.delete(i.id); w.db.stack.id.delete(i.id) } }
    before(); const find = w.db.item.insert({id: 0n, roomId: ROOM, def: 'gold', owner: 'npc:' + custodian, slot: 'pack:0', scope: 'pack:npc:' + custodian, x: 0, z: 0}).id; w.db.stack.insert({id: find, roomId: ROOM, amount: 9}); look.again()
    const people = [...w.db.folk.iter()].map(f => [f.key, f.unit]), gear = [...w.db.item.iter()].map(i => ({...i}))
    const unpaid = stage.open(ROOM, {from: w}); assert.deepEqual([...unpaid.db.folk.iter()].map(f => [f.key, f.unit]), people); assert.deepEqual([...unpaid.db.item.iter()], gear)
    unpaid.until('paid after it', 300, () => unpaid.db.hiring.key.find(key)?.until > 0n); assert.equal(own(unpaid, key), 70)
    unpaid.until('what the custodian had is the town\'s', 600, () => !unpaid.db.item.id.find(find))
    w.until('paid before it', 300, () => w.db.hiring.key.find(key)?.until > 0n); before()
    const paid = stage.open(ROOM, {from: w}); paid.until('a guard', 300, () => paid.db.folk.key.find(key).unit === n + '-guard'); assert.equal(has(paid, key), 0)
    // And once more, by a server that has them: what is theirs is theirs still.
    const again = stage.open(ROOM, {from: unpaid}); again.run(60); assert.equal(own(again, key), 70)
    first = undefined
    return 'no pay for what was paid for before, 70 for what wasn\'t yet, and what a custodian had found went to the town'
  },
  none() {
    const w = homes(options).open(ROOM); w.until('jobs', 600, () => w.ledger.learnt > 5, w.books)
    assert.ok(![...w.db.stack.iter()].length)
    return w.ledger.learnt + ' jobs, for what they cost'
  },
}
for (const name of only ? [only] : Object.keys(parts)) console.log('PASS towns-pay ' + name + ': ' + parts[name]())
