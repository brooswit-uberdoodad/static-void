// What a worker carries that the town is out of (townsfolk.ts toil).
//   Both towns have all they need to build with, so there is always one more block to lay, and not a single gem.
//   One worker of each has some in hand, less than half a load:
//   1. They lay no other block before it is home, with whatever more they dig on the way, and the town has it to spend.
//   2. With some in store already nobody waits for theirs: they build on, as with a little wood.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-load.test.cjs
'use strict'
const assert = require('node:assert/strict')
const {towns, open} = require('./fixtures/homes.cjs')({gather: true, coast: true, change: p => { p.towns.raid = {size: 2, first: 3600, for: 120}; for (const t of p.towns.towns) t.studies = [] }})
const SOME = 40, notes = []
assert.ok(SOME * 2 < towns.load, 'a small load')

function play(room, inStore) {
  const w = open(room), {db} = w, names = w.sites.map(s => s.name)
  const gems = n => db.townStock.key.find(room + '/' + n + '/stock/gems'), burden = f => db.burden.key.find(f.key)
  const plenty = () => { for (const n of names) {
    db.town.key.update({...w.town(n), gold: 5000, wood: 5000})
    for (const s of [...db.townStock.iter()]) if (s.town === room + '/' + n && s.resource !== 'gems') db.townStock.key.update({...s, amount: 5000})
  } }
  w.run(1); plenty()
  w.until('each has three at work, one of them on a building', 300, () => names.every(n => w.people(n, 'worker').length > 2 && w.people(n, 'worker').some(f => f.job === 'block' && !burden(f)?.amount)), plenty)
  const who = Object.fromEntries(names.map(n => {
    const f = w.people(n, 'worker').find(f => f.job === 'block' && !burden(f)?.amount)
    const row = {key: f.key, roomId: room, resource: 'gems', amount: SOME}
    if (burden(f)) db.burden.key.update(row); else db.burden.insert(row)
    db.townStock.key.update({...gems(n), amount: inStore, war: 0})
    return [n, f.key]
  })), from = w.clock, home = {}
  w.run(90, () => { plenty(); for (const n of names) if (!home[n] && !db.burden.key.find(who[n])?.amount) home[n] = Number((w.clock - from) / 1_000_000n) || 1; return names.every(n => home[n]) })
  return {names, home, stock: Object.fromEntries(names.map(n => [n, gems(n).amount + gems(n).war]))}
}
{ const {names, home, stock} = play('alpha', 0)
  for (const n of names) { assert.ok(home[n], n + ': what it was out of never came home'); assert.ok(stock[n] >= SOME, n + ' has it to spend') }
  notes.push('out of it: home in ' + names.map(n => home[n] + ' s with ' + stock[n]).join(' and ')) }
{ const {names, home} = play('alpha', 100)
  assert.ok(names.some(n => !home[n]), 'with some in store they build on')
  notes.push('with some in store: ' + names.map(n => home[n] ? home[n] + ' s' : 'still building after 90 s').join(' and ')) }
console.log('PASS towns-load: what a town is out of comes home first\n  ' + notes.join('\n  '))
