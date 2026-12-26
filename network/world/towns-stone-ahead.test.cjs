// What a building takes that lies in deposits, a long walk off: here all of it is of stone, and the town has gold and wood in plenty.
//   1. While others still lay what there is, two of ten are off for more, before the store is empty.
//   2. Once the store is empty, those who can lay nothing go for what the building still takes, to the last layer, or wait by it
//      while that is on its way. Nobody goes off for more gold or wood meanwhile, or the stone would lie there and nobody be back to lay it.
//   3. No more is fetched than the building takes, but for what the next one starts with. All of it is on the books at every tick, each block paid for once.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-stone-ahead.test.cjs
'use strict'
const assert = require('node:assert/strict')
const {towns, open} = require('./fixtures/homes.cjs')({gather: true, change: p => {
  const t = p.towns
  t.start = {...t.start, gold: 6000, wood: 6000, food: 400, stone: 240, workers: 10}; t.workers = 10; t.folk.hands = 10
  for (const b of Object.values(t.blocks)) if (b.wood) { delete b.wood; b.stone = 1 }
  t.raid.first = 36000; for (const town of t.towns) town.studies = []
}})
const w = open('alpha'), names = w.sites.map(s => s.name)
const claim = f => { const {job, at} = w.db.folk.key.find(f.key), c = at.indexOf(' '); return job === 'gate' ? {job: at.slice(0, Math.max(0, c)), at: at.slice(c + 1)} : {job, at} }
const saw = Object.fromEntries(names.map(n => [n, {ahead: 0, off: new Set(), empty: 0, most: 0, laid: 0}]))
w.run(240, () => {
  w.books()
  for (const n of names) {
    const house = w.works(n, 'house').find(k => !k.finished), o = saw[n]
    if (!house) continue
    const spots = new Set(w.sites.find(s => s.name === n).deposits.filter(d => towns.deposits[d.kind].resource === 'stone').map(d => d.x + ',' + d.z))
    const all = w.people(n, 'worker').map(f => ({...claim(f), key: f.key})), of = job => all.filter(c => c.job === job), {stone} = w.stores(n)
    const after = of('deposit').filter(c => spots.has(c.at.split('@')[0])), hands = [...w.db.burden.iter()].reduce((sum, b) => sum + (b.resource === 'stone' && w.db.folk.key.find(b.key)?.town === house.town ? b.amount : 0), 0)
    o.laid = house.total - house.missing
    if (stone && of('block').length) o.ahead = Math.max(o.ahead, after.length)
    // Whoever was off for gold before it ran out may bring that home first.
    if (stone) o.off = new Set(all.filter(c => ['tree', 'mine'].includes(c.job)).map(c => c.key))
    else { o.empty++; for (const job of ['tree', 'mine']) for (const c of of(job)) assert.ok(o.off.has(c.key), n + ': nobody goes off to the ' + job + ' while the house waits for stone') }
    assert.ok(stone + hands <= house.missing + 2 * towns.load, n + ': no more stone than the house takes: ' + [stone, hands, house.missing])
  }
})
for (const n of names) {
  const o = saw[n]
  assert.ok(o.ahead >= 2, n + ': two are off for stone while others still lay what there is, not ' + o.ahead)
  assert.ok(o.empty > 0, n + ': the store does run out, so the rest is seen too')
  assert.ok(o.laid > 200, n + ': and the house goes on going up: ' + o.laid)
}
console.log('PASS stone is fetched while others lay, and nobody goes for spare gold or wood while a building waits for it: ' + names.map(n => n + ' ' + saw[n].laid + ' blocks, ' + saw[n].empty / 10 + ' s without').join(', '))
