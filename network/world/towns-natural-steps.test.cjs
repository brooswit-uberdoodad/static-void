// Going further (steps.ts) in a town on land left as it is, where every building it has stands out in the country, the hall too.
//   guard    Militia of the hall and of the barracks become guards at a building that teaches nothing else.
//   knight   And one of the fighters, who hold none, becomes a knight there.
//   holds    A guard holds the building they learnt to be one at, no longer the one they came from; a knight none.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-natural-steps.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const CLUB = 'staff', SWORD = 'sword', HAND = 'kit0.mainHand', HOLDS = ['militia', 'guard']
const change = pack => {
  const t = pack.towns
  t.raid = {size: 2, first: 36_000, for: 200}
  t.order = ['hall', 'farm', 'works', 'barracks', 'house', 'farm', 'house']
  t.buildings.works = {structure: 'farm', needs: ['farm']}
  // Made where no town has a building: the only ones there are come from this test.
  t.buildings.forge = {structure: 'farm', recipes: [{name: SWORD, from: {metal: 10}, items: {[SWORD]: 1}, seconds: 10, station: ['bench']},
    {name: CLUB, from: {wood: 10}, items: {[CLUB]: 1}, seconds: 10, station: ['bench']}]}
  t.buildings.house.homes = 10
  Object.assign(t.start, {gold: 5000, wood: 3000, food: 1500, metal: 600, built: 7}); t.folk.start = 14
  for (const d of t.deposits) if (d.resource === 'stone') d.each = 5000 // the footings of a whole town take more of it
  t.outposts.jobs = Object.fromEntries(t.towns.flatMap(o => [[o.name + '-worker', 1], [o.name + '-militia', 1]]))
  for (const town of t.towns) {
    const n = town.name, unit = role => town.units.find(u => u.role === role), fighter = unit('soldier')
    Object.assign(unit('militia'), {kit: [{[HAND]: CLUB}], places: 2})
    Object.assign(unit('guard'), {at: 'works', from: [n + '-militia'], kit: [{[HAND]: SWORD}], places: 2, station: ['bench']})
    Object.assign(fighter, {kit: [{[HAND]: SWORD}], places: 2})
    town.units.push({creature: n + '-knight', role: 'soldier', at: 'works', from: [fighter.creature], kit: [{[HAND]: SWORD}], cost: {gold: 50, metal: 5}, seconds: 8, equipment: 'sword', health: 6, places: 1, station: ['bench']})
  }
  for (const town of t.towns) delete t.buildings.hall.jobs?.[town.name + '-guard']
}
const ruled = source => source.replace("  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n  staff: {hand:'two', equipment:'staff'},")
const {towns: def, check, open, out} = homes({gather: true, coast: true, outposts: true, grows: true, grades: true, fences: true, hall: 2, stations: true, natural: true, change, ruled}); check(def)
const {OUT} = require(out + '/check/country.js')

const w = open('alpha'), {db} = w; w.until('a first day', 60, () => w.sites.every(s => w.town(s.name)?.born))
const T = def.towns[0].name, KEY = 'alpha/' + T, unitOf = f => f.unit.split('-').at(-1), going = f => db.hiring.key.find(f.key)
const of = kind => w.people(T).filter(f => unitOf(f) === kind && !going(f)), nameAt = key => db.townWork.key.find(key)?.name
assert.ok(w.natural && w.works(T).every(k => k.index >= OUT), 'all of it out in the country')
const forge = (what, name, n = 1) => { for (let i = 0; i < n; i++) w.holdings.made(w.host, 'alpha', KEY, what, w.works(T, name)[0].key) }
const posts = new Map(), further = new Map()
const look = () => {
  w.books()
  for (const f of w.people(T)) {
    const kind = unitOf(f), at = db.posted.key.find(f.key)?.work, was = posts.get(f.key)
    if (was && was.kind !== kind && was.kind !== 'folk') further.set(kind, {from: was.at && nameAt(was.at), to: at && nameAt(at)})
    if (!going(f)) posts.set(f.key, {kind, at})
  }
}
w.until('all it needs', 900, () => ['barracks', 'works'].every(n => w.works(T, n).some(k => k.finished && !k.missing)), look)
const since = Number(w.clock / 1_000_000n)
forge(CLUB, 'barracks', 2); forge(CLUB, 'hall', 2); forge(SWORD, 'barracks', 2)
w.until('militia and fighters', 600, () => of('militia').length >= 2 && of('soldier').length + of('fighter').length + of('knight').length >= 2, look) // one may go on already, with the sword they have
forge(SWORD, 'works', 3)
w.until('guards and a knight', 900, () => of('guard').length >= 2 && of('knight').length >= 1, look)
for (const f of of('guard')) assert.equal(nameAt(db.posted.key.find(f.key)?.work), 'works', 'a guard holds the building they learnt it at')
for (const f of of('knight')) assert.equal(db.posted.key.find(f.key), undefined, 'and a knight none')
assert.ok(['hall', 'barracks'].includes(further.get('guard').from), 'and held another before')
console.log(`PASS towns-natural-steps: a guard who held the ${further.get('guard').from} holds the ${further.get('guard').to}; ${w.people(T).map(unitOf).sort().join(' ')} by ${Number(w.clock / 1_000_000n)} s, after ${since} s`)
