// What a town's people wear and hold, they make (making.ts, townsfolk.ts craft):
// from a town with one of its people in it, no cloth, no gems, no metal and not one
// piece of gear, to its first cloth, its loom, and militia, guards, soldiers and an
// escort, each with what somebody made.
// Every piece and every bit of cloth is paid for once, whole, at the place for it, and
// is there once. The rest, and how many of the workers make things at once: towns-bench.test.cjs.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-makers.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const FLAX = 734, HAND = 'kit0.mainHand', ROOM = 'alpha'
const kinds = {engine: {pace: 0.75, seat: 1.2, tall: 2.8, health: 20, rider: 5, weapon: 'lobber', braced: true}}
const change = (pack, tiles) => {
  const t = pack.towns
  pack.ridables = {kinds}
  tiles.definitions.push({id: FLAX, halfX: 0, halfZ: 0, solidHeight: 0.7, boxes: [{width: 1, depth: 1, base: 0, height: 0.7, rgb: 5}]})
  t.deposits.push({object: FLAX, resource: 'fiber', count: 3, each: 60, again: 60})
  t.raid = {size: 3, first: 36_000, for: 500}
  Object.assign(t.buildings, {weavery: {structure: 'farm', needs: ['farm']}, works: {structure: 'farm', needs: ['smelter']}})
  t.order = ['hall', 'farm', 'house', 'weavery', 'barracks', 'smelter', 'house', 'works', 'farm']
  t.buildings.house.homes = 10
  const cloth = seconds => ({name: 'cloth', from: {fiber: 10}, to: {cloth: 5}, seconds, station: ['desk', 'bench'], keep: 10})
  const piece = (name, item, from, station, seconds = 12) => ({name, from, items: {[item]: 1}, seconds, station: [station]})
  t.buildings.hall.recipes = [cloth(30), piece('axe', 'handaxe', {wood: 10, stone: 5}, 'desk'), piece('club', 'staff', {wood: 10}, 'desk'), piece('shirt', 'clothes', {cloth: 5}, 'desk')]
  t.buildings.weavery.recipes = [cloth(8), piece('shirt', 'clothes', {cloth: 5}, 'bench')]
  t.buildings.barracks.recipes = [piece('sword', 'sword', {metal: 10}, 'drill'), piece('scythe', 'scythe', {metal: 10, gems: 5}, 'drill')]
  for (const town of t.towns) {
    const n = town.name, unit = role => town.units.find(u => u.role === role)
    Object.assign(unit('worker'), {kit: [{[HAND]: 'handaxe', chest: 'clothes'}], least: []})
    Object.assign(unit('militia'), {kit: [{[HAND]: 'staff', chest: 'clothes'}], least: [HAND], places: 2})
    Object.assign(unit('guard'), {from: [n + '-militia'], kit: [{[HAND]: 'sword', chest: 'clothes'}], places: 1})
    Object.assign(unit('soldier'), {kit: [{[HAND]: 'scythe', chest: 'clothes'}], places: 2})
    town.units.push(
      {creature: n + '-pilot', role: 'pilot', at: 'works', cost: {gold: 40, metal: 10}, seconds: 8, equipment: 'sword', health: 5, rest: 1, places: 1, station: ['bench'], rides: {ridable: 'engine', cost: {gold: 60, wood: 30, metal: 10}, seconds: 30}},
      {creature: n + '-escort', role: 'escort', at: 'works', from: [n + '-guard'], kit: [{[HAND]: 'sword', chest: 'clothes'}], cost: {gold: 50, metal: 5}, seconds: 8, equipment: 'sword', health: 6, rest: 0.6, places: 1, station: ['post']})
  }
}
const ruled = source => source.replace("  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n  lobber: {hand:'two', equipment:'lobber'},\n  clothes: {slots:['chest']},\n  staff: {hand:'two', equipment:'staff'},")
  .replace("  if (player.equipment === 'bow')", "  if (player.equipment === 'lobber') return {speed:14, range:18, gravity:10, damage:2, kind:'stone', cooldownMicros:3_000_000n, windupMicros:900_000n, burst:{radius:1.8, damage:1}};\n  if (player.equipment === 'bow')")
  + '\nexport const breaks = {stone:{blows:2, burst:1}};'
const {towns: def, check, open} = homes({coast: true, gather: true, stations: true, change, ruled}); check(def)
const GEAR = ['handaxe', 'staff', 'clothes', 'sword', 'scythe'], unitOf = u => u.split('-').at(-1), cell = v => Math.floor(v + 0.5)

const T = 'ember', KEY = ROOM + '/' + T
/** What is watched, in one build: who makes what where, and that there is only what somebody made. */
function watched(w, made = new Map()) {
  const {db, host} = w, {people} = w.api.inside, first = {}, log = {}
  const of = (kind, n = T) => w.people(n).filter(f => unitOf(f.unit) === kind), mark = what => { first[what] ??= Math.round(Number(w.clock) / 1e6) }
  let bound = new Map() // where each was off to, a look ago
  let fresh = []
  w.finished = (c, o) => { for (const [item, n] of Object.entries(o.items ?? {})) for (let i = 0; i < n; i++) fresh.push({item, town: c.town}) }
  const look = () => {
    fresh = []; w.books()
    const has = i => i.owner.includes(':') && GEAR.includes(i.def) && !/^player:/.test(i.owner) && !db.issued.id.find(i.id)
    for (const i of db.item.iter()) if (has(i) && !made.has(i.id)) {
      const at = fresh.findIndex(f => f.item === i.def && i.owner.includes(f.town)) // two towns can finish the same thing at once
      assert.ok(at >= 0, i.def + ' that nobody made, with ' + i.owner)
      made.set(i.id, fresh.splice(at, 1)[0]); mark(i.def)
    }
    assert.equal(fresh.length, 0, 'made, and not there')
    // Whoever keeps a place gives it up to who makes things there, so no worker leaves one be for want of a way to it, unless kept from it as they went.
    for (const f of db.folk.iter()) for (const [goal, since] of f.shun.split('\n').map(o => o.split('\t'))) {
      const last = bound.get(f.key)
      if (goal.startsWith('station:') && unitOf(f.unit) === 'worker' && last && !last.shun.includes(goal + '\t' + since) && !last.at.startsWith(goal + '@'))
        assert.ok(![...db.station.iter()].some(r => r.kind && `station:${r.work}#${r.kind}${r.n}` === goal && unitOf(r.unit) !== 'worker'), 'a worker finds the way to a place that a soldier keeps')
    }
    bound = new Map([...db.folk.iter()].map(f => [f.key, {at: f.at, shun: f.shun}]))
    for (const [id, m] of made) { const i = db.item.id.find(id); if (i && i.owner.startsWith('stock:')) assert.equal(i.owner, 'stock:' + m.town, 'on its own town’s shelf') }
    const at = {}
    for (const c of db.craft.iter()) {
      const f = c.who && db.folk.key.find(c.who), k = db.townWork.key.find(c.work); at[c.town] = (at[c.town] ?? 0) + (f ? 1 : 0)
      if (!f || !db.npc.key.find(f.key)?.health) continue
      assert.equal(f.town, c.town); assert.equal(unitOf(f.unit), 'worker', 'workers make things')
      if (c.paid && c.until) { assert.equal(f.job, 'craft'); log[c.key] = {who: c.who, recipe: c.recipe, name: k.name} }
    }
    for (const [town, n] of Object.entries(at)) most[town] = Math.max(most[town] ?? 0, n / Math.max(2, w.people(town.split('/')[1], 'worker').length))
    for (const n of ['ember', 'tide']) {
      const row = w.stores(n)
      for (const what of ['fiber', 'cloth', 'metal', 'gems']) if (row[what]) mark(n === T ? what : n + ' ' + what)
      if (n === T) for (const f of w.people(n)) if (!db.hiring.key.find(f.key)) mark('a ' + unitOf(f.unit))
    }
  }
  const most = {}
  const shelves = () => w.works(T).flatMap(k => Object.entries(people.floors(host, KEY, k.key)).map(([item, floor]) => ({at: k.name, item, floor, held: w.holdings.onShelf(host, KEY, k.key, item).length})))
  return {look, of, first, made, most, log, shelves}
}

// ---- From nothing ----
let w = open(ROOM), see = watched(w)
w.run(1, see.look)
const none = w.stores(T)
assert.deepEqual([none.fiber, none.cloth, none.metal, none.gems, none.ore], [0, 0, 0, 0, 0], 'nothing to make anything of')
assert.equal(w.people(T).length, 1); assert.ok(![...w.db.item.iter()].some(i => /^(stock|npc|aside):/.test(i.owner)), 'and nothing made')
const has = kind => see.of(kind).some(f => !w.db.hiring.key.find(f.key))
for (const [what, within] of [['worker', 200], ['militia', 60 * 60], ['guard', 60 * 60], ['fighter', 60 * 60], ['escort', 60 * 60]]) {
  try { w.until('somebody who is a ' + what, within, () => has(what), see.look) } catch (e) {
    const t = w.stores(T); console.log(JSON.stringify({t, first: see.first, crafted: w.ledger.crafted, works: w.works(T).map(k => k.name + ':' + k.finished + ':' + k.missing), people: w.people(T).map(f => unitOf(f.unit) + '/' + f.job), crafts: [...w.db.craft.iter()].filter(c => c.town === KEY).map(c => [c.key, c.recipe, c.paid]), hiring: [...w.db.hiring.iter()].map(r => r.key + r.unit), shelves: see.shelves()})); throw e }
  if (process.env.TRACE) console.log(what, Math.round(Number(w.clock) / 1e6), JSON.stringify(w.ledger.crafted))
}
