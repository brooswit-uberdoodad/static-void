// What a town makes to be used, from its stores to somebody's quick slot, in real towns (towns.ts wares, townsfolk.ts, stalls.ts, uses.ts):
//   retail  A potion in the hall and a scroll at the farm, each in the shop that makes it and in no other. Out of the scroll its shop has no
//           offer; the potion is one the hall always has a place for, so its line stays and says what it waits for.
//           The town has none of what either takes: once there is nothing better to do its workers fetch fiber and gems, weave cloth
//           out of some of it, and make one; a player buys that very one, for its price to the coin, and
//           uses it from a quick slot, and it has a charge less. What people wear is made and kept as before, and nobody is given a potion.
//   fence   A scroll with charges out that was lost in the street is fetched, sold by a fence, and has as many out as when it was lost,
//           which come back when they would have; so it is in a room saved and opened again.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-retail.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const POTION = 'healing_draught', SCROLL = 'ember_dart', PRICE = {[POTION]: 24, [SCROLL]: 40}, EVERY = 600
const list = require('./fixtures/usables.json').items.filter(e => PRICE[e.id]).map(e => ({...e, price: PRICE[e.id], every: e.id === SCROLL ? EVERY : e.every}))
const FLAX = 734, WEAVE = {name: 'weave', from: {fiber: 5}, to: {cloth: 4}, seconds: 8, station: ['bench']}
const ware = (item, from, station) => ({name: item.replace('_', '-'), from, items: {[item]: 1}, seconds: 10, station: [station], target: 2})
const FROM = {[POTION]: {fiber: 3}, [SCROLL]: {cloth: 2, gems: 1}}
const ruled = s => [['impact?:number, block?:boolean', 'impact?:number, price?:number, block?:boolean'], ['twoHandedEquipment?:string,', '$& resource?:string, stack?:number,'],
  ["  bow: {hand:'two', equipment:'bow'},", "$&\n  gold: {resource:'gold', stack:1000},"]].reduce((s, [was, now]) => { assert.ok(s.includes(was), was); return s.replace(was, now) }, s)
const stage = homes({metal: 400, coast: true, gather: true, stations: true, ruled, change: (p, tiles) => {
  p.usables = list
  const t = p.towns, rooms = Object.fromEntries(t.tilesets.town.tiles.map(o => [o.room, o]))
  t.raid = {size: 2, first: 36_000, for: 60}; t.workers = 3
  Object.assign(t.folk, {start: 11, hands: 2, wanders: true}); Object.assign(t.start, {gold: 3000, wood: 3000, food: 900, built: 14, stone: 300})
  tiles.definitions.push({id: FLAX, halfX: 0, halfZ: 0, solidHeight: 0.7, boxes: [{width: 1, depth: 1, base: 0, height: 0.7, rgb: 5}]})
  t.deposits.push({object: FLAX, resource: 'fiber', count: 3, each: 60, again: 60})
  t.buildings.hall.jobs = {}
  rooms.council.stations[2].kind = 'counter'; rooms.granary.stations[1].kind = 'counter'; rooms.stores.stations.push({kind: 'till', x: 3, z: 2})
  Object.assign(t.buildings.hall, {wares: [{...ware(POTION, FROM[POTION], 'desk'), staple: true}], shelf: 4}); Object.assign(t.buildings.farm, {wares: [ware(SCROLL, FROM[SCROLL], 'bench')], recipes: [WEAVE]})
  for (const n of t.towns) {
    delete n.studies // nothing but the wares takes gems
    for (const u of n.units) if (u.role === 'soldier') u.cost = {gold: 10, metal: 9000}; else if (u.at === 'barracks') { u.at = 'hall'; u.places = 1 }
    const one = (name, role, at, station) => ({creature: n.name + '-' + name, role, at, cost: {gold: 30}, seconds: 5, equipment: '', health: 3, places: 1, pace: 0.8, station})
    n.units.push(one('keeper', 'shopkeeper', 'hall', ['counter']), one('reader', 'shopkeeper', 'farm', ['counter']), one('fence', 'fence', 'hall', ['desk', 'post']), one('custodian', 'custodian', 'hall', ['till']))
  }
}})
const w = stage.open('alpha'), {db, api} = w, n = w.sites[0].name, T = 'alpha/' + n
const micros = s => BigInt(Math.round(s * 1e6)), bodyOf = key => db.npcBody.key.find(key), all = def => [...db.item.iter()].filter(i => i.def === def)

/** Somebody who plays there. */
function person(c, w_ = w) {
  const {db, api, survey, seed} = w_, who = c.sender, hex = who.toHexString(), row = () => db.player.identity.find(who), mine = () => [...db.item.iter()].filter(i => i.owner === hex)
  const p = {c, hex, row, mine,
    stand({x, z, y}) {
      const at = {x: Math.round(x), z: Math.round(z)}
      db.explorer.identity.update({...db.explorer.identity.find(who), ...at, readyAt: 0n, downUntil: 0n})
      for (const o of survey.windowFor(db.explorer.identity.find(who))) if (!db.chunk.key.find(o.key)) db.chunk.insert({key: o.key, roomId: row().roomId, payload: JSON.stringify(survey.materialize(row().roomId, seed, o.cx, o.cz))})
      db.player.identity.update({...row(), ...at}); db.motion.identity.update({...db.motion.identity.find(who), x, z, y: y ?? 0, vy: 0}); c.timestamp.microsSinceUnixEpoch = w_.clock
    },
    /** Up to somebody of the town, with nothing between. */
    to(key) { const b = db.npcBody.key.find(key); for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { p.stand({x: b.x + x, z: b.z + z, y: b.y}); api.tradeWith(c, {sequence: row().actionSeq + 1, trader: key}); if ([...db.dealing.iter()].some(d => d.key.endsWith(hex) && d.trader === key)) return } assert.fail('no way up to them') },
    lines: () => api.tradeLines(c), line: def => p.lines().find(l => l.def === def || l.what === def),
    buy(l, gold = l.gold) { api.tradeIntent(c, {sequence: row().actionSeq + 1, side: 'buy', what: l.what, n: 1, gold}) },
    gold: () => mine().filter(i => i.def === 'gold').reduce((sum, i) => sum + db.stack.id.find(i.id).amount, 0),
    given(gold) { const {id} = db.item.insert({id: 0n, roomId: row().roomId, def: 'gold', owner: hex, slot: 'pack:7', scope: 'pack:' + hex, x: 0, z: 0}); db.stack.insert({id, roomId: row().roomId, amount: gold}) },
    use(slot, item) { c.timestamp.microsSinceUnixEpoch = w_.clock; api.useIntent(c, {sequence: row().actionSeq + 1, slot, item, ax: 1000, ay: 0, az: 0}); return api.myUse(c)[0].answer },
    full: item => { c.timestamp.microsSinceUnixEpoch = w_.clock; return api.myCharges(c).find(o => o.id === item)?.full ?? 0n }}
  return p
}
const joined = name => { const c = w.client({name, isEqual(o) { return o === this }, toHexString() { return 'c0ffee' + name }}); c.timestamp.microsSinceUnixEpoch = w.clock; api.joinRoom(c, {roomId: 'alpha', intent: 'join'}); return person(c) }
const a = person(w.host), b = joined('B')
const {stockOf, fenceOf, piecesOf} = w.holdings, charge = item => db.usableCharge.id.find('item:' + item)?.full ?? 0n
const minding = (at, key) => w.people(n, 'shopkeeper').find(f => f.unit === n + '-' + at && db.station.key.find(f.key)?.kind === 'counter' && f.job === 'wait' && (!key || f.key === key))
const same = (why, go) => { const now = () => JSON.stringify([w.stores(n), [...db.item.iter()], [...db.stack.iter()]], (k, v) => typeof v === 'bigint' ? String(v) : v), was = now(); go(); assert.equal(now(), was, why) }

// ---- retail ----
// Whatever either shop makes is on the books, and so is what is dug and woven for it. Here besides: it is paid for once, out of the stores, by a worker.
const made = {[POTION]: 0, [SCROLL]: 0}, paid = new Set(), MADE = ['fiber', 'cloth', 'gems']
w.run(1, w.books); let had = w.stores(n), woven = 0; for (const r of MADE) assert.equal(had[r], 0, 'a town with no ' + r)
const look = () => {
  w.books()
  const has = w.stores(n), now = [...db.craft.iter()].filter(c => c.town === T && c.paid), took = Object.fromEntries(MADE.map(r => [r, 0]))
  for (const c of now) if (!paid.has(c.key)) {
    paid.add(c.key); assert.equal(db.folk.key.find(c.who).unit, n + '-worker')
    const def = [POTION, SCROLL].find(d => c.recipe === ware(d).name); if (def) made[def]++; else woven++
    for (const [r, k] of Object.entries(def ? FROM[def] : WEAVE.from)) took[r] += k
  }
  for (const key of [...paid]) if (!now.some(c => c.key === key)) paid.delete(key)
  for (const r of MADE) assert.ok(has[r] >= had[r] - took[r] && (r !== 'cloth' || (has[r] - had[r] + took[r]) % 4 === 0), r + ' ' + had[r] + ' to ' + has[r])
  had = has
  for (const d of [POTION, SCROLL]) assert.ok(all(d).every(i => !i.owner.startsWith('aside:') && !(i.owner.startsWith('npc:') && !i.slot.startsWith('pack:'))), 'it is nobody’s gear')
}
let told // why the hall had no potion
function retail(def, at, other, effect) {
  let k; w.until('somebody at the counter of the ' + at, 1200, () => !!(k = minding(at)), look)
  const work = db.station.key.find(k.key).work, shelf = () => all(def).filter(i => i.owner === stockOf(T) && i.slot === work)
  // Out of it: no line but that of what a shop always has a place for, and none to be had by asking. (What they had made by then is gone, on nobody's books.)
  w.lose(() => { for (const i of shelf()) db.item.id.delete(i.id) })
  a.to(k.key); a.given(PRICE[def])
  const none = a.line(def); if (def === POTION) { assert.deepEqual([none.have, none.gold, none.side, none.def], [0, PRICE[def], 'buy', def]); assert.match(none.why, /^(waits for fiber|being made|none)$/); told = none.why } else assert.equal(none, undefined, 'no offer of what there is none of')
  same('nor is there any', () => a.buy({what: def, gold: PRICE[def]}))
  // Made.
  const before = made[def]; w.until('one is made', 2400, () => shelf().length > 0, look); assert.ok(made[def] > before, 'out of the town’s own stores')
  const [{id}] = shelf(), there = shelf().length
  // Bought: that very one, for all the gold there is, and not a coin sooner.
  w.until('its shopkeeper is there', 600, () => { k = minding(at); return !!k && db.station.key.find(k.key).work === work }, look)
  a.to(k.key); const l = a.line(def), stores = w.stores(n); assert.deepEqual([l.gold, l.have, l.why, l.side], [PRICE[def], shelf().length, '', 'buy'])
  same('for less', () => a.buy(l, l.gold - 1)); assert.ok(shelf().length >= there)
  const lay = shelf().length; w.lose(() => { a.buy(l); a.buy(l) })
  assert.deepEqual([a.gold(), a.mine().map(i => i.id), w.stores(n), shelf().length], [0, [id], {...stores, gold: stores.gold + PRICE[def]}, lay - 1], 'one, once, the oldest, for its price')
  assert.equal(a.line(def)?.have ?? 0, lay - 1); assert.equal(a.line(def) !== undefined, def === POTION || lay > 1); assert.ok(!shelf().some(i => i.id === id))
  // Not in the other shop, whatever lies on this one's shelf.
  const o = minding(other); if (o) { a.to(o.key); assert.equal(a.line(def), undefined, 'not made there, not sold there') }
  // Used.
  api.moveItem(a.c, {itemId: id, to: 'quick:0'}); assert.deepEqual([db.item.id.find(id).slot, a.full(id)], ['quick:0', 0n], 'with all its charges')
  effect(id); const e = list.find(e => e.id === def); assert.equal(charge(id) - w.clock > micros(e.every - 3), true, 'one out'); assert.ok(charge(id) - w.clock <= micros(e.every))
  assert.equal(db.item.id.find(id).owner, a.hex, 'and it is kept')
  return id
}
const hearts = v => { if (v !== undefined) db.player.identity.update({...a.row(), health: v}); return a.row().health }
const potion = retail(POTION, 'keeper', 'reader', id => { hearts(2); assert.equal(a.use(0, id), ''); w.run(1.5, look); assert.equal(hearts(), 4, 'two hearts better') })
api.moveItem(a.c, {itemId: potion, to: 'pack:3'}); w.lose(() => db.item.id.delete(potion))
const scroll = retail(SCROLL, 'reader', 'keeper', id => { assert.equal(a.use(0, id), ''); w.run(1, look) })
// The rest of its shelf fills up to what the data says, and no further.
w.until('two of each', 1500, () => [POTION, SCROLL].every(d => all(d).some(i => all(d).filter(o => o.slot === i.slot && o.owner === stockOf(T)).length === 2)), look)
const most = d => Math.max(0, ...all(d).filter(i => i.owner === stockOf(T)).map(i => all(d).filter(o => o.slot === i.slot && o.owner === i.owner).length))
w.run(120, () => { look(); for (const d of [POTION, SCROLL]) assert.ok(most(d) <= 2) })

// ---- fence ----
{
  assert.equal(a.use(0, scroll), ''); w.run(1, look); const full = charge(scroll), out = () => Math.ceil(Number(full - w.clock) / 1e6 / EVERY); assert.equal(out(), 2, 'two of its four')
  // Lost in the street, by the hall's door.
  const {plan, site} = w.sites[0], f = plan.works[0].front; a.stand({x: site.x + f.x, z: site.z + f.z, y: site.base})
  api.dropItem(a.c, {itemId: scroll}); assert.equal(db.item.id.find(scroll).owner, '')
  w.until('it is brought to the fences', 900, () => db.item.id.find(scroll).owner === fenceOf(T), look); assert.equal(charge(scroll), full, 'as it was')
  const key = w.people(n, 'fence')[0].key; b.to(key); const l = b.line(SCROLL); assert.deepEqual([l.gold, l.what, l.side], [PRICE[SCROLL] * 3 / 4, SCROLL + '#' + scroll, 'buy'])
  b.given(l.gold); const {gold} = w.stores(n); w.lose(() => b.buy(l)); assert.deepEqual([b.gold(), w.stores(n).gold - gold, db.item.id.find(scroll).owner], [0, l.gold, b.hex])
  assert.deepEqual([charge(scroll), b.full(scroll)], [full, full], 'nobody has had a charge of it back by buying it')
  api.moveItem(b.c, {itemId: scroll, to: 'quick:1'})
  assert.deepEqual([b.use(1, scroll)], ['']); w.run(1, look); assert.equal(charge(scroll), full + micros(EVERY)); assert.equal(b.use(1, scroll), ''); w.run(1, look)
  assert.equal(b.use(1, scroll), 'empty', 'all four are out')
  const again = stage.open('alpha', {from: w}); assert.equal(again.db.usableCharge.id.find('item:' + scroll).full, full + micros(2 * EVERY), 'kept over a restart')
}
console.log(`PASS towns-retail: ${made[POTION]} potions and ${made[SCROLL]} scrolls made, ${woven} times woven; the hall out of potions said “${told}”; each bought once, used, and a lost one back with its charges out`)
