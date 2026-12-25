// Food laid by (folk.meals, townsfolk.ts):
//   1. What a world pack may say of it.
//   2. A town whose beds are full goes on picking until it has as many people's
//      food in store as its pack says, and no more. Without a word it stops at
//      what the next few eat, as ever.
//   3. Everybody falls and every field is bare: the store is what the town
//      raises people from, each paid for, and it raises that many.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-meals.test.cjs
'use strict'
const assert = require('node:assert/strict')
const MEALS = 8
const stage = meals => require('./fixtures/homes.cjs')({change: p => {
  p.towns.order = ['hall', 'farm', 'house', 'farm', 'house']; p.towns.raid.first = 36_000; p.towns.workers = 10
  p.towns.start = {...p.towns.start, gold: 2000, wood: 1000, built: 6, workers: 4}
  if (meals) p.towns.folk.meals = meals
}})

/** How much one town keeps, and how many it raises once nobody is left and nothing grows. */
function lives(staged) {
  const w = staged.open('alpha'), {db} = w, name = w.sites[0].name, food = () => w.stores(name).food
  w.run(1, w.books)
  const price = w.defOf(name).units.find(u => u.role === 'folk').cost.food, load = staged.towns.load
  const beds = w.works(name).filter(k => k.finished).reduce((n, k) => n + (staged.towns.buildings[k.name]?.homes ?? 0), 0)
  const full = () => w.people(name).length === beds
  w.until('every bed is taken', 40 * 60, full, w.books)
  let most = 0
  w.run(8 * 60, () => { w.books(); most = Math.max(most, food()) })
  assert.ok(full(), 'and they stay')
  const store = food(), was = w.town(name).born
  w.lose(() => {
    for (const f of w.people(name)) db.npc.key.update({...db.npc.key.find(f.key), health: 0})
    for (const farm of w.works(name, 'farm')) db.growth.key.update({...db.growth.key.find(farm.key), left: 0, at: w.clock + 36_000_000_000n})
  })
  let there = 0
  w.run(8 * 60, () => { w.books(); there = Math.max(there, w.people(name).length) })
  const raised = w.town(name).born - was
  assert.ok(raised * price <= store, 'nobody for free')
  return {price, load, most, store, raised, there}
}

const kept = stage(MEALS), {towns, check} = kept, bad = meals => { const t = JSON.parse(JSON.stringify(towns)); t.folk.meals = meals; return () => check(t) }
check(towns); bad(3)(); bad(100)()
for (const no of [0, 2, 101, 4.5, '8', null]) assert.throws(bad(no), /folk meals must be 3 to 100/)

const much = lives(kept), few = lives(stage())
assert.ok(much.most >= MEALS * much.price && much.most < MEALS * much.price + 2 * much.load + much.price, `it lays by ${MEALS} people's food: ${much.most}`)
assert.ok(few.most < 4 * few.price, 'without a word it keeps what the next few eat: ' + few.most)
assert.ok(much.raised >= MEALS - 1 && much.raised > 2 * few.raised, `${much.raised} raised from the store, not ${few.raised}`)
console.log(`PASS towns-meals: ${much.most} food laid by, not ${few.most}; with everybody gone and nothing growing ${much.raised} were raised from it, not ${few.raised}, and ${much.there} stood there at once, not ${few.there}`)
