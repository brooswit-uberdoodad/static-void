// Which gear made for another building's shelf somebody waits for (townsfolk.ts waitedAt): that goes before anything else that waits in
// the same place, and before building. Each part in a town of its own, with all but the first named left out if any is:
//   none     A job that may be taken with nothing (least: []) waits for nothing: the staff somebody can't go without goes before older clothes for
//            the next worker, and no more than one at a time carries those while they build.
//   some     One that may be taken with a staff alone waits for no clothes, neither for the next who takes it up nor for those who have it. But
//            with the workers it can't do without a town takes on more only with all of a set: their clothes are waited for, and go before older ones.
//   pair     A set with two of the same knife waits for the second with one on the shelf: that goes before older staffs, and not a third.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-waited.test.cjs [part]
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const HAND = 'kit0.mainHand', OFF = 'kit0.offHand', T = 'ember', KEY = 'alpha/' + T, GEAR = ['staff', 'clothes', 'knife']
// Nobody makes any gear here, as nobody has the gems for it: all there is of it this test gives them.
const change = hands => pack => {
  const t = pack.towns
  t.raid = {size: 3, first: 36_000, for: 500}
  t.order = ['hall', 'farm', 'barracks', 'house', 'farm', 'house']
  t.buildings.house.homes = 16
  Object.assign(t.start, {gold: 6000, wood: 4000, food: 3000, metal: 3000, built: 12}); Object.assign(t.folk, {start: 14, hands})
  t.buildings.hall.recipes = GEAR.map(item => ({name: item, from: {gems: 90000}, items: {[item]: 1}, seconds: 12, station: ['desk']}))
  for (const town of t.towns) {
    const unit = role => town.units.find(u => u.role === role)
    Object.assign(unit('worker'), {kit: [{chest: 'clothes'}], least: []})
    Object.assign(unit('militia'), {kit: [{[HAND]: 'staff', chest: 'clothes'}], least: [HAND], places: 2})
    Object.assign(unit('guard'), {kit: [{[HAND]: 'knife', [OFF]: 'knife'}], places: 1})
  }
}
const ruled = source => source.replace("  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n  clothes: {slots:['chest']},\n  staff: {hand:'two', equipment:'staff'},\n  knife: {hand:'one', equipment:'sword'},")
/** A town with its houses to build again and all that takes. */
function town(hands) {
  const {towns: def, check, open} = homes({gather: true, coast: true, stations: true, change: change(hands), ruled}); check(def)
  const w = open('alpha'), {db, host} = w, old = new Set([...db.item.iter()].map(i => i.id)), piece = id => db.item.id.find(id)
  let given = 0
  const look = () => { w.books(); assert.equal([...db.item.iter()].filter(i => GEAR.includes(i.def) && !old.has(i.id) && !db.issued.id.find(i.id)).length, given, 'as many pieces as were given') }
  w.run(1, look)
  const [hall, barracks, farm] = ['hall', 'barracks', 'farm'].map(name => w.works(T, name)[0].key), until = (what, seconds, yes) => w.until(what, seconds, yes, look)
  const give = (item, to, at = to) => { given++; return w.holdings.made(host, 'alpha', KEY, item, to, at) }
  const has = role => w.people(T).filter(f => f.unit === T + '-' + role && !db.hiring.key.find(f.key)).length
  assert.ok(w.works(T, 'house').length, 'there are houses to build'); for (const k of w.works(T, 'house')) w.raze(db.townWork.key.find(k.key))
  w.lose(() => { db.town.key.update({...db.town.key.find(KEY), gold: 5000, wood: 5000}); for (const s of [...db.townStock.iter()]) if (s.town === KEY && s.resource !== 'gems') db.townStock.key.update({...s, amount: 5000}) })
  until('there are workers', 240, () => has('worker') >= 3)
  const gone = id => !piece(id).owner.startsWith('bound:'), held = id => piece(id).owner.startsWith('load:')
  /** Which of these somebody takes with them first. */
  const first = (...ids) => { until('somebody fetches something', 240, () => ids.some(gone)); return ids.filter(held) }
  const carriers = () => w.people(T).filter(f => ['gear', 'bring'].includes(f.job)).length
  return {w, db, hall, barracks, farm, until, look, give, has, gone, held, first, carriers, piece}
}
const parts = {
  none() {
    const {w, hall, barracks, farm, look, give, has, first, carriers, until, gone} = town(8)
    const shirt = give('clothes', hall, farm), staff = give('staff', barracks, farm)
    assert.deepEqual(first(shirt, staff), [staff], 'the staff goes, before the older clothes')
    until('and somebody has a place in the militia with it', 240, () => has('militia') >= 1)
    const more = [barracks, ...w.works(T, 'farm').map(k => k.key)].map(at => give('clothes', hall, at)); let most = 0
    until('they are all carried in the end', 900, () => { most = Math.max(most, carriers()); return more.every(gone) && !carriers() })
    assert.equal(most, 1, 'one at a time')
  },
  some() {
    const {hall, barracks, farm, give, has, first, until} = town(3)
    give('staff', barracks); until('somebody has a place in the militia with only a staff', 240, () => has('militia') >= 1)
    give('staff', barracks)
    const shirt = give('clothes', barracks, farm), needed = give('clothes', hall, farm)
    assert.deepEqual(first(shirt, needed), [needed], 'the clothes for a worker go, before the older ones for the militia')
  },
  pair() {
    const {barracks, farm, give, has, first, gone, until, held} = town(8)
    for (const item of ['staff', 'knife']) give(item, barracks)
    const staffs = [1, 2, 3].map(() => give('staff', barracks, farm)), knife = give('knife', barracks, farm), third = give('knife', barracks, farm), got = first(...staffs, knife, third)
    assert.equal(got.length, 3, 'as many as one can take')
    assert.equal(got.filter(id => id === knife || id === third).length, 1, 'one more knife, and no third before the staffs')
    until('and there is a guard with both', 240, () => has('guard') >= 1)
  },
}
for (const name of process.argv[2] ? [process.argv[2]] : Object.keys(parts)) { parts[name](); console.log('ok ' + name) }
console.log('PASS only gear that somebody has to have for a job is waited for, and as many of it as that takes')
