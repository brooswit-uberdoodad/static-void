// A town short of coats and of cloth, with places where either can be made (townsfolk.ts setTo):
//   first  With as much cloth in store as they keep by, or as every coat somebody waits for takes, those are sewn before any more is woven.
//   then   Without that they weave, so everybody has a coat in the end, each paid for once, and the cloth to keep by is there too.
//   again  Published with somebody at the loom: what was begun is finished, and the same goes on.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-sew.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const ROOM = 'alpha', T = 'ember', KEY = ROOM + '/' + T, COAT = 5, BOLT = 5, KEEP = 20, hands = 6
const change = pack => {
  const t = pack.towns
  t.raid = {size: 3, first: 36_000, for: 500}
  t.start = {...t.start, gold: 1500, wood: 1500, food: 1500, fiber: 600, cloth: KEEP, workers: hands}
  t.order = ['hall', 'farm', 'house']
  t.buildings.house.homes = 10
  t.buildings.hall.recipes = [
    {name: 'cloth', from: {fiber: 10}, to: {cloth: BOLT}, seconds: 8, station: ['desk', 'bench', 'post'], keep: KEEP},
    {name: 'coat', from: {cloth: COAT}, items: {clothes: 1}, seconds: 12, station: ['desk', 'bench', 'post']}]
  for (const town of t.towns) Object.assign(town.units.find(u => u.role === 'worker'), {kit: [{chest: 'clothes'}], least: []})
}
const ruled = source => source.replace("  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n  clothes: {slots:['chest']},")
const {towns, check, open} = homes({coast: true, gather: true, stations: true, change, ruled}); check(towns)

let w = open(ROOM)
const crafts = () => [...w.db.craft.iter()].filter(c => c.town === KEY), name = c => c.key + c.recipe + c.who
// The town's coats: on somebody, and wherever else, for whoever is next.
const wearer = i => i.owner.startsWith('npc:') ? w.db.folk.key.find(i.owner.slice(4)) : undefined
const coats = worn => [...w.db.item.iter()].filter(i => i.def === 'clothes' && (worn ? wearer(i)?.town === KEY : i.slot.startsWith(KEY + '/'))).length
// Who sets out to make what, how many coats somebody waits for then, and how much cloth there is for those: in store,
// but for what coats about to be sewn take, and with what is at the looms.
let was = {seen: new Set(crafts().map(name)), cloth: KEEP}, begun = []
const look = () => {
  w.books()
  const all = crafts(), coat = all.filter(c => c.recipe === 'coat'), cloth = Math.min(was.cloth, w.stores(T).cloth) - coat.filter(c => !c.paid).length * COAT
  const waiting = (w.api.inside.people.floors(w.host, KEY, w.works(T, 'hall')[0].key).clothes ?? 0) - coats(false) - coat.length
  for (const c of all) if (!c.paid && !was.seen.has(name(c))) begun.push({what: c.recipe, waiting, cloth, coming: cloth + all.filter(o => o !== c && o.recipe === 'cloth').length * BOLT})
  was = {seen: new Set(all.map(name)), cloth: w.stores(T).cloth}
}
const until = (what, seconds, yes) => { try { w.until(what, seconds, () => !!yes(), look) } catch (e) { console.log(what, JSON.stringify({begun, coats: [coats(true), coats(false)], stores: w.stores(T), crafted: w.ledger.crafted, crafts: crafts().map(c => c.recipe)})); throw e } }

// ---- first ----
until('somebody sets out to make something', 60, () => begun.length)
assert.equal(begun[0].what, 'coat', 'the cloth there is goes into coats before more is woven')

// ---- then ----
until('somebody at the loom', 5 * 60, () => crafts().some(c => c.recipe === 'cloth' && c.paid && c.until))

// ---- again ----
{
  const old = w, c = crafts().find(c => c.recipe === 'cloth' && c.paid && c.until)
  w = open(ROOM, {from: old}); was = {seen: new Set(crafts().map(name)), cloth: w.stores(T).cloth}; w.run(1, look)
  const made = () => Object.values(w.ledger.crafted).reduce((n, m) => n + m, 0), unpaid = () => made() + [...w.db.craft.iter()].filter(c => c.paid).length - w.ledger.crafts, before = unpaid()
  assert.ok(w.db.craft.key.find(c.key)?.paid, 'the loom goes on')
  until('everybody has a coat', 20 * 60, () => coats(true) >= w.people(T, 'worker').length)
  until('and there is cloth to keep by', 20 * 60, () => w.stores(T).cloth >= KEEP)
  assert.equal(unpaid(), before, 'each paid for once')
}
const early = begun.filter(b => b.what === 'cloth' && b.waiting > 0 && b.cloth >= COAT && b.coming >= Math.min(b.waiting * COAT, KEEP))
assert.deepEqual(early, [], 'nobody weaves more than they keep by while somebody waits for a coat')
console.log('PASS towns-sew: ' + begun.map(b => b.what).join(' '))
