// What people of a town have of their own and don't wear they sell to one of its fences (townsfolk.ts sell): with nothing else to do they walk
// over, and get for it what anybody gets there, out of the same stores and by the same trade (index.ts trade, trade.ts).
//   sold       On every tick, for each piece: it is the fence's now, the very item, its price out of the town's stores and with whoever had it,
//              once. What has no price, what came with them and what a custodian found stays where it is, and so does all they wear.
//   full       Nobody sells to a fence that has all it can keep: they keep it, and go about their day. With room there again, they do.
//   laden      With their pack full, and no place in it for the price of one piece, they keep that one and sell the next whose price fits, once,
//              and don't stand at the fence for the other. With room for its price they sell that too.
//   saved      Over a publish, on the way to the fence: they have it still, sell it after, and have the price of it once.
//   alone      With no fence left they keep it too.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-sells.test.cjs [sold|full|laden|saved|alone]
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const ROOM = 'alpha', PRICE = 60, PAID = 15, STOCKED = 80, DEAR = 600, PAYS = {sword: PAID, bow: 150}, PLACES = 8
const change = pack => {
  const t = pack.towns
  t.raid = {size: 2, first: 36_000, for: 60}
  t.start = {...t.start, gold: 3000, wood: 2000, metal: 400, food: 2000, stone: 800}
  Object.assign(t.folk, {start: 9, hands: 2, wanders: true})
  t.buildings.house.homes = 12
  t.tilesets.town.tiles.find(o => o.room === 'stores').stations.push({kind: 'till', x: 3, z: 2})
  for (const town of t.towns) {
    const n = town.name, job = (role, gold, more) => ({creature: n + '-' + role, role, at: 'hall', cost: {gold}, seconds: 5, equipment: '', health: 3, places: 1, pace: 0.8, ...more})
    delete t.buildings.hall.jobs[n + '-guard']; town.units = town.units.filter(u => u.role !== 'guard')
    town.units.push(job('fence', 30, {station: ['desk', 'post']}), job('custodian', 20, {station: ['till']}))
  }
}
const ruled = s => [["impact?:number, block?:boolean", "impact?:number, price?:number, block?:boolean"], ["sword: {hand:'one',", `sword: {price:${PRICE}, hand:'one',`],
  ['twoHandedEquipment?:string,', '$& resource?:string, stack?:number,'], ["  bow: {hand:'two', equipment:'bow'},", `  bow: {price:${DEAR}, hand:'two', equipment:'bow'},` + "\n  gold: {resource:'gold', stack:50},"]]
  .reduce((s, [was, now]) => { assert.ok(s.includes(was), was); return s.replace(was, now) }, s)
const stage = homes({coast: true, gather: true, metal: 400, stations: true, change, ruled})

const units = (w, i) => w.db.stack.id.find(i.id).amount, items = w => [...w.db.item.iter()], golds = w => items(w).filter(i => i.def === 'gold'), sum = (w, all) => all.reduce((n, i) => n + units(w, i), 0)
const has = (w, key) => sum(w, golds(w).filter(i => i.owner === 'npc:' + key)), at = (w, id) => w.db.item.id.find(id), jobOf = (w, key) => w.db.folk.key.find(key).job
const kind = (w, n, role) => w.people(n).filter(f => f.unit === n + '-' + role), fence = (w, n) => 'fence:' + ROOM + '/' + n
const inPack = (w, key, def, place) => w.db.item.insert({id: 0n, roomId: ROOM, def, owner: 'npc:' + key, slot: 'pack:' + place, scope: 'pack:npc:' + key, x: 0, z: 0}).id
/** Of pay and sales the test looks at the sales: all gold there is on people is more by the pay of a job and the price of a piece, theirs whose it is. */
function looks(w, n) {
  const read = () => ({goods: new Set(items(w).filter(i => i.owner === fence(w, n)).map(i => i.id)), had: new Map(items(w).map(i => [i.id, i.owner])), of: new Map([...w.db.folk.iter()].map(f => [f.key, has(w, f.key)])), hiring: new Map([...w.db.hiring.iter()].map(r => [r.key, {...r}]))})
  let was = read(); const sales = []
  const look = () => {
    const now = read(), due = new Map(was.of), more = (key, gold) => due.set(key, (due.get(key) ?? 0) + gold)
    for (const [key, r] of now.hiring) if (r.until && !was.hiring.get(key)?.until) more(key, w.unit(r.town.split('/')[1], r.unit).cost.gold)
    for (const id of now.goods) if (!was.goods.has(id)) {
      const key = was.had.get(id).slice(4); const pays = PAYS[at(w, id).def]; assert.ok(pays); assert.ok(w.db.folk.key.find(key), 'one of theirs had it')
      more(key, pays); w.brought.push([n, {gold: -pays}]); sales.push({id, key})
    }
    w.books(); for (const [key, gold] of now.of) assert.equal(gold, due.get(key) ?? 0, key + ' has what they had, and what is due to them')
    was = now
  }
  return Object.assign(look, {sales, again: () => { was = read() }})
}
function begun() {
  const w = stage.open(ROOM), ready = n => ['fence', 'custodian'].every(r => kind(w, n, r).length) && kind(w, n, 'militia').length >= 2 && kind(w, n, 'folk').length
  w.until('a town with a fence, a custodian, militia and folk', 2400, () => w.sites.some(s => ready(s.name)))
  const n = w.sites.map(s => s.name).find(ready)
  return {w, n, look: looks(w, n)}
}
let first; const town = () => first ??= begun()
const parts = {
  sold() {
    const {w, n, look} = town(), [a, b] = kind(w, n, 'militia').map(f => f.key), c = kind(w, n, 'folk')[0].key, d = kind(w, n, 'custodian')[0].key, own = key => items(w).filter(i => i.owner === 'npc:' + key && !i.slot.startsWith('pack:')).map(i => [i.id, i.slot])
    w.db.item.insert({id: 0n, roomId: ROOM, def: 'sword', owner: 'npc:' + a, slot: 'kit0.mainHand', scope: 'hand:npc:' + a, x: 0, z: 0})
    const worn = [a, b, c, d].map(own); assert.equal(worn[0].length, 1)
    const goods = [[a, inPack(w, a, 'sword', 5)], [a, inPack(w, a, 'sword', 6)], [b, inPack(w, b, 'sword', 23)], [c, inPack(w, c, 'sword', 4)], [d, inPack(w, d, 'sword', 7)]]
    const mace = inPack(w, a, 'mace', 7), given = inPack(w, b, 'sword', 9); w.db.issued.insert({id: given, roomId: ROOM}); look.again()
    w.until('all of it sold', 900, () => goods.every(([, id]) => at(w, id).owner === fence(w, n)), look)
    assert.deepEqual(look.sales.map(s => [s.key, s.id]).sort(), goods.map(g => [...g]).sort()); w.run(60, look)
    assert.equal(look.sales.length, goods.length); assert.equal(at(w, mace).owner, 'npc:' + a); assert.equal(at(w, given).owner, 'npc:' + b)
    assert.deepEqual([a, b, c, d].map(own), worn); assert.ok([a, b, c, d].every(key => jobOf(w, key) !== 'sell'))
    w.db.item.id.delete(mace); w.db.item.id.delete(given); w.db.issued.id.delete(given)
    // What a custodian finds is the town's, and no price of it is theirs.
    const find = inPack(w, d, 'sword', 0), had = has(w, d); look.again()
    w.until('and it is with the fence', 600, () => at(w, find).owner === fence(w, n), () => w.books()); assert.equal(has(w, d), had); look.again()
    return goods.length + ' swords for ' + PAID + ' gold each, to four who had them; what has no price, what they came with and what they wear is with them still'
  },
  full() {
    const {w, n, look} = town(), key = kind(w, n, 'militia')[0].key, id = inPack(w, key, 'sword', 5)
    const filler = []; while (items(w).filter(i => i.owner === fence(w, n)).length < STOCKED) filler.push(w.db.item.insert({id: 0n, roomId: ROOM, def: 'mace', owner: fence(w, n), slot: 'store:x' + filler.length, scope: '', x: 0, z: 0}).id)
    look.again(); w.run(60, () => { look(); assert.notEqual(jobOf(w, key), 'sell') }); assert.equal(at(w, id).owner, 'npc:' + key)
    for (const i of filler) w.db.item.id.delete(i); look.again()
    w.until('sold with room for it', 300, () => at(w, id).owner === fence(w, n), look)
    return 'kept while the fence had ' + STOCKED + ' things, sold with room for it'
  },
  laden() {
    const {w, n, look} = town(), key = kind(w, n, 'militia')[0].key, held = () => new Set(items(w).filter(i => i.owner === 'npc:' + key).map(i => i.slot)), free = [...Array(PLACES).keys()].slice(3).filter(i => !held().has('pack:' + i))
    const dear = inPack(w, key, 'bow', free[0]), cheap = inPack(w, key, 'sword', free[1]), filler = free.slice(2).map(i => inPack(w, key, 'mace', i)), had = has(w, key); look.again()
    assert.ok(w.stores(n).gold >= PAYS.bow + PAID, 'the town could pay for both')
    w.until('the one whose price fits', 180, () => at(w, cheap).owner === fence(w, n), look)
    w.run(5, look); w.run(180, () => { look(); assert.notEqual(jobOf(w, key), 'sell', 'on with their day') })
    assert.equal(at(w, dear).owner, 'npc:' + key); assert.equal(has(w, key), had + PAID)
    for (const i of filler) w.db.item.id.delete(i); look.again()
    w.until('with room for its price the other', 300, () => at(w, dear).owner === fence(w, n), look); assert.equal(has(w, key), had + PAID + PAYS.bow)
    // The parts after this one need places of theirs free.
    for (const i of golds(w).filter(i => i.owner === 'npc:' + key)) w.db.item.id.delete(i.id); look.again()
    return 'the sword sold once, the bow kept until its ' + PAYS.bow + ' gold had room'
  },
  saved() {
    const {w, n, look} = town(), key = kind(w, n, 'militia')[1].key, id = inPack(w, key, 'sword', 5), had = has(w, key); look.again()
    w.until('on the way to the fence', 120, () => jobOf(w, key) === 'sell', look); assert.equal(at(w, id).owner, 'npc:' + key)
    const people = [...w.db.folk.iter()].map(f => [f.key, f.unit]), gear = items(w).map(i => ({...i})), next = stage.open(ROOM, {from: w})
    assert.deepEqual([...next.db.folk.iter()].map(f => [f.key, f.unit]), people); assert.deepEqual(items(next), gear)
    const after = looks(next, n); next.until('sold after it', 300, () => at(next, id).owner === fence(next, n), after); next.run(30, after)
    assert.equal(has(next, key), had + PAID); assert.equal(after.sales.length, 1)
    w.until('sold here too', 300, () => at(w, id).owner === fence(w, n), look)
    return 'sold after it, once, with everybody and everything else as it was'
  },
  alone() {
    const {w, n, look} = town(), key = kind(w, n, 'militia')[0].key, {hitCharacter, characterOf} = w.api.inside; look.again()
    const f = kind(w, n, 'fence')[0].key, body = w.db.npcBody.key.find(f), now = {...w.host, timestamp: {microsSinceUnixEpoch: w.clock}}
    w.lose(() => assert.equal(hitCharacter(now, characterOf(now, 'npc:' + f), 50, {walkable: () => true}, {who: '', impact: 0, cause: 'swing', weapon: 'sword', from: body}), 'kill'))
    const id = inPack(w, key, 'sword', 5)
    let gone = 0; w.until('another fence, and it is sold', 1200, () => at(w, id).owner === fence(w, n), () => { const alone = !kind(w, n, 'fence').length; if (alone) { gone++; assert.notEqual(jobOf(w, key), 'sell'); assert.equal(at(w, id).owner, 'npc:' + key) } })
    assert.ok(gone); first = undefined
    return 'kept with no fence, sold to the next one'
  },
}
for (const name of process.argv[2] ? [process.argv[2]] : Object.keys(parts)) console.log('PASS towns-sells ' + name + ': ' + parts[name]())
