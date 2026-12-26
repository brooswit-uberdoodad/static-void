// A town on land left as it is, with everything up that it began and no gold yet for the ground of the next building. Which that is,
// and where, isn't known until its ground is paid for; but it will take stone, and that is a long walk off. So a load of it is fetched
// before then, as the last building took some, and no more: no ground is taken for it, no block laid, and nothing paid.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-stone-next.test.cjs
'use strict'
const assert = require('node:assert/strict')
const {towns, open} = require('./fixtures/homes.cjs')({gather: true, coast: true, natural: true, outposts: true, grows: true, grades: true, fences: true, change: p => {
  const t = p.towns
  t.start = {...t.start, gold: 400, wood: 4000, food: 400, stone: 0, metal: 300, workers: 6}; t.workers = 6; t.folk.hands = 6
  t.land = {road: {gold: 1}, plot: {gold: 9000}}
  t.raid.first = 36000; for (const town of t.towns) town.studies = []
}})
const w = open('alpha'), names = w.sites.map(s => s.name)
assert.ok(w.natural)
const stone = Object.fromEntries(w.sites.map(s => [s.name, new Set(s.deposits.filter(d => towns.deposits[d.kind].resource === 'stone').map(d => d.x + ',' + d.z))]))
const most = Object.fromEntries(names.map(n => [n, 0])), went = {...most}
w.run(1)
const works = () => names.map(n => w.works(n).map(k => k.name + ' ' + k.missing).join(', ')), begun = works()
w.run(150, () => {
  w.books()
  for (const n of names) {
    const {key} = w.town(n), hands = [...w.db.burden.iter()].reduce((sum, b) => sum + (b.resource === 'stone' && w.db.folk.key.find(b.key)?.town === key ? b.amount : 0), 0)
    went[n] = Math.max(went[n], w.people(n, 'worker').filter(f => f.job === 'deposit' && stone[n].has(f.at.split('@')[0])).length)
    most[n] = Math.max(most[n], w.stores(n).stone + hands)
  }
})
for (const n of names) {
  assert.equal(went[n], 1, n + ': one goes for it, not ' + went[n])
  assert.equal(most[n], towns.load, n + ': a load of it, and no more')
  assert.equal(w.stores(n).stone, towns.load, n + ': and it is in the store')
}
assert.deepEqual(works(), begun, 'no ground is taken for anything, and no block laid')
console.log('PASS on land left as it is, a load of stone lies ready before the ground of the next building is paid for: ' + names.join(', '))
