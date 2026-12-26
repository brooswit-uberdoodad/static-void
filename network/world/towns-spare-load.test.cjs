// While enough of them build, one of them keeps a load of wood and one of gold to spare in the town.
//   1. What is already on its way there counts, on foot or in hand: for a building of much wood they go for what it still takes
//      and one load more, not all of them for a load each.
//   2. Where no tree is to be had, they see to the gold.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-spare-load.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const world = start => homes({gather: true, change: p => {
  const t = p.towns
  t.start = {...t.start, gold: 6000, food: 400, workers: 10, ...start}; t.workers = 10; t.folk.hands = 10
  for (const b of Object.values(t.blocks)) { delete b.stone; b.wood = start.each }
  t.raid.first = 36000; for (const town of t.towns) town.studies = []
}})
const claim = f => { const {job, at} = f, c = at.indexOf(' '); return job === 'gate' ? at.slice(0, Math.max(0, c)) : job }
/** Runs it for that long and tells of everyone who leaves for a tree or the mine: what there is of that then, with all that is on its way. */
function trips(w, load, seconds, tell) {
  const out = new Map()
  w.run(seconds, () => {
    w.books()
    for (const {name} of w.sites) {
      const people = w.people(name, 'worker').map(f => ({...w.db.folk.key.find(f.key)})), has = w.stores(name)
      const missing = w.works(name).filter(k => !k.finished).reduce((n, k) => n + k.missing, 0), laying = people.some(f => claim(f) === 'block')
      for (const [job, what] of [['tree', 'wood'], ['mine', 'gold']]) {
        const off = people.filter(f => claim(f) === job).map(f => f.key), had = out.get(name + job) ?? []
        out.set(name + job, off)
        off.filter(key => !had.includes(key)).forEach((key, i) => {
          const before = off.filter(k => had.includes(k)).length + i
          tell({name, job, laying, missing, before, stock: has[what], sure: has[what] + before * load + people.reduce((n, f) => n + (f.key === key ? 0 : f[what]), 0)})
        })
      }
    }
  })
}

{
  const each = 3, {towns, open} = world({wood: 900, each}), w = open('alpha')
  let sent = 0, most = -Infinity
  trips(w, towns.load, 215, t => {
    // Only while there is wood in the town and others are laying it, and somebody is out for more already.
    if (t.job !== 'tree' || !t.laying || !t.missing || t.stock < 2 * towns.load || !t.before) return
    sent++; most = Math.max(most, t.sure - t.missing * each)
  })
  console.log('takes a lot of wood: ' + sent + ' more sent while one was out, at most ' + most + ' over')
  assert.ok(sent, 'more than one goes while the building still takes more than there is')
  assert.ok(most < 2 * towns.load, 'and nobody for what is already on its way: ' + most + ' over')
}
{
  const {towns, open} = world({wood: 560, gold: 400, each: 1}), w = open('alpha')
  w.run(1)
  w.lose(() => { for (const s of w.sites) for (const {x, z} of s.trees) w.db.felling.insert({key: 'alpha/' + x + '/' + z, roomId: 'alpha', x, z, left: 0, base: 0}) })
  w.run(107)
  // Less than a load of gold left, and of wood once this is up.
  w.lose(() => { for (const t of [...w.db.town.iter()]) w.db.town.key.update({...t, gold: 40}) })
  const mined = new Set()
  let n = 0
  trips(w, towns.load, 22, t => {
    assert.notEqual(t.job, 'tree')
    if (t.laying) { mined.add(t.name); n++ }
  })
  console.log('no tree to be had: ' + [...mined].join(' and ') + ' see to the gold, ' + n + ' trips')
  assert.deepEqual([...mined].sort(), w.sites.map(s => s.name).sort(), 'with no tree to be had somebody sees to the gold')
}
