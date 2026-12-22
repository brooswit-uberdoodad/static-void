// From one home and one resident to a town, and back up again after a loss,
// with nobody's help (townsfolk.ts, jobs.ts). Both towns, on both coast worlds,
// with a player standing idle far off:
//   1. A minimal start. The one resident takes a worker's job, and is the same
//      person after. They bring in what the farm grew, and that raises the
//      next; and so on, to all the workers the town keeps. Those who hold it
//      have wooden clubs, and the towns never see any metal.
//   2. A grown town loses a worker, then its farms, then everybody. Each time
//      it is what it was again, and has paid for every one of them in full.
//   3. Everybody, and all it had in store: nobody comes for nothing, unless the
//      pack grants relief (jobs.ts). Then it is a town again.
// Every tick, all seven resources are accounted for (fixtures/homes.cjs):
// nothing comes from nowhere, and nothing is paid for twice.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-start.test.cjs
'use strict'
const assert = require('node:assert/strict')
const stage = require('./fixtures/homes.cjs')
const {towns, open, COAST} = stage({coast: true})
assert.ok(!towns.folk.relief, 'nobody comes for free')
const MINUTE = 60, notes = [], full = towns.workers

for (const [i, room] of ['alpha', 'beta'].entries()) {
  const w = open(room), {db} = w, names = w.sites.map(s => s.name), at = () => Number(w.clock / 1_000_000n)
  assert.equal(Number(w.seed), COAST[i], room + ' stands on a coast world')

  // ---- 1. One home, one resident ----
  w.run(1, w.books)
  const first = {}, marks = {}
  for (const n of names) {
    const own = w.people(n)
    assert.deepEqual(own.map(f => w.unit(n, f.unit).role), ['folk'], n + ' begins with one resident, and no job')
    assert.deepEqual(w.works(n).filter(k => k.finished && k.name !== 'road').map(k => k.name), ['hall', 'farm'])
    assert.equal(w.stores(n).food, 0, 'and nothing to eat')
    first[n] = own[0].key; marks[n] = {}
  }
  const seen = Object.fromEntries(names.map(n => [n, new Set([first[n]])]))
  const watch = () => {
    w.books()
    for (const n of names) {
      const own = w.people(n), m = marks[n], mark = (what, yes) => { if (yes) m[what] ??= at() }
      mark('worker', own.some(f => f.key === first[n] && w.unit(n, f.unit).role === 'worker'))
      mark('food', w.stores(n).food > 0)
      for (const f of own) if (!seen[n].has(f.key)) {
        seen[n].add(f.key)
        assert.equal(w.unit(n, f.unit).role, 'folk', 'whoever comes, comes without a job')
        assert.ok(m.food, 'and only once there was something to eat')
        mark('second', true)
      }
      mark('full', w.people(n, 'worker').length === full)
      mark('militia', w.people(n, 'militia').length)
      assert.equal(w.stores(n).metal, 0)
    }
  }
  w.run(60, watch)
  for (const n of names) assert.ok(marks[n].worker, n + "'s resident has a job within a minute")
  w.until('everybody has work and the first militia stand', 30 * MINUTE, () => names.every(n => marks[n].full && marks[n].militia), watch)
  for (const n of names) {
    const m = marks[n]
    assert.ok(m.worker < m.food && m.food < m.second && m.second < m.full, n + ': a job, a harvest, a neighbour, a town: ' + JSON.stringify(m))
    notes.push(room + ' ' + n + ' ' + Object.entries(m).map(([k, v]) => k + ' ' + v + ' s').join(', '))
  }

  // ---- 2. What it can lose ----
  for (const n of names) {
    const workers = () => w.people(n, 'worker').length, born = () => w.town(n).born
    // Somebody: another is raised, or was waiting, and takes the job.
    let had = born(), beds = w.people(n).length, from = at()
    w.kill(w.people(n, 'worker')[0])
    assert.equal(workers(), full - 1)
    w.until(n + ' has another worker', 10 * MINUTE, () => workers() === full && w.people(n).length >= beds && born() > had, w.books)
    const one = at() - from

    // Every farm, and what was in store, with a worker gone besides: they build it up again, and eat.
    from = at(); had = born()
    for (const k of w.works(n, 'farm')) w.raze(k)
    w.kill(w.people(n, 'worker')[0])
    for (const f of w.people(n, 'folk')) w.kill(f)
    const store = () => [...db.townStock.iter()].find(s => s.town === room + '/' + n && s.resource === 'food')
    w.lose(() => db.townStock.key.update({...store(), amount: 0, war: 0}))
    w.until(n + ' eats again', 30 * MINUTE, () => workers() === full && born() > had && w.works(n, 'farm').some(k => k.finished && !k.missing), w.books)
    const farms = at() - from

    // Everybody: it has kept by what one eats and is paid, and begins again with those.
    const eats = w.defOf(n).units.find(u => u.role === 'folk').cost.food
    w.until(n + ' has something kept by', 10 * MINUTE, () => store().amount >= eats, w.books)
    from = at(); had = born()
    for (const f of w.people(n)) w.kill(f)
    // Whoever is raised, or being raised, by the time the first is there has been paid for by then.
    const kept = w.stores(n).food, raising = () => born() + [...db.training.iter()].filter(t => t.town === room + '/' + n && t.unit === w.defOf(n).units.find(u => u.role === 'folk').creature).length, by = raising()
    w.until(n + ' raises somebody for food', MINUTE, () => born() > had, w.books)
    assert.ok(raising() > by); assert.equal(w.stores(n).food, kept - eats * (raising() - by), 'at the full price')
    w.until(n + ' is a town again', 40 * MINUTE, () => workers() === full, w.books)
    notes.push(room + ' ' + n + ' back after a worker in ' + one + ' s, its farms ' + farms + ' s, everybody ' + (at() - from) + ' s')
  }
  assert.ok(w.ledger.ticks > 5000 && w.ledger.picked > 0 && w.ledger.learnt >= 2 * full)
  notes.push(room + ': ' + w.ledger.ticks + ' ticks on the books, ' + w.ledger.blocks + ' blocks, ' + w.ledger.raised + ' raised, ' + w.ledger.learnt + ' jobs')

  // ---- 3. Everybody, and all there was ----
  ruin(w)
  const gone = Object.fromEntries(names.map(n => [n, w.town(n).born]))
  w.run(5 * MINUTE, w.books)
  for (const n of names) assert.deepEqual([w.people(n).length, w.town(n).born, w.stores(n).food], [0, gone[n], 0], n + ' is gone')
}
/** Both towns lose everybody, and all they had in store. */
function ruin(w) {
  for (const {name: n} of w.sites) for (const f of w.people(n)) w.kill(f)
  w.lose(() => {
    for (const s of [...w.db.townStock.iter()]) w.db.townStock.key.update({...s, amount: 0, war: 0})
    for (const {name: n} of w.sites) w.db.town.key.update({...w.town(n), gold: 0, wood: 0, warGold: 0, warWood: 0})
    for (const t of [...w.db.training.iter()]) w.db.training.key.delete(t.key)
  })
}
{
  const w = stage({coast: true, change: p => { p.towns.folk.relief = true }}).open('alpha'), names = w.sites.map(s => s.name)
  const manned = () => names.every(n => w.people(n, 'worker').length >= towns.folk.hands)
  w.until('both have their hands', 10 * MINUTE, manned, w.books)
  ruin(w)
  const from = w.clock
  w.until('with relief both begin again from nothing', 10 * MINUTE, manned, w.books)
  notes.push('with relief, from nothing to ' + towns.folk.hands + ' hands in ' + Number((w.clock - from) / 1_000_000n) + ' s')
}
console.log('PASS towns-start: one resident each, on two coasts\n  ' + notes.join('\n  '))
