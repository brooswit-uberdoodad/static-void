// Everybody a town starts with is there, on land left as it is too (townsfolk.ts arrive). Around the door of a hall on a
// slope little is as high as the door: whoever found no room there was left out, and nobody heard of it.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-arrive.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs'), SOME = 18, notes = []
const change = p => { p.towns.folk.start = SOME; Object.assign(p.towns.start, {workers: SOME, food: 5000}) }
const {towns, check, open} = homes({coast: true, natural: true, gather: true, outposts: true, grows: true, grades: true, fences: true, hall: 2, change}); check(towns)
const room = 'alpha', w = open(room), names = w.sites.map(s => s.name)
assert(w.natural)
w.until('the first day', 100, () => names.every(n => w.town(n)?.born))
for (const n of names) {
  const all = [...w.db.npcBody.iter()].filter(b => b.key.startsWith(room + '/town:' + n + '#')), y = new Map(all.map(b => [b.key, b.y]))
  assert.deepEqual([w.people(n, 'worker').length, w.people(n, 'folk').length], [SOME, SOME], `${room}/${n}: everybody is there`)
  assert.equal(new Set(all.map(b => [Math.floor(b.x + 0.5), Math.floor(b.z + 0.5), Math.round(b.y)].join())).size, all.length, `${room}/${n}: each in a place of their own`)
  notes.push(`${n} ${Math.min(...y.values())} to ${Math.max(...y.values())} high`)
}
// None is stuck where they came: every worker has gone somewhere a while later, and nobody is lost.
const from = new Map([...w.db.npcBody.iter()].map(b => [b.key, b.x + ',' + b.z])), still = new Set(names.flatMap(n => w.people(n, 'worker').map(f => f.key)))
w.run(120, () => { for (const key of still) { const b = w.db.npcBody.key.find(key); if (b && b.x + ',' + b.z !== from.get(key)) still.delete(key) } })
for (const n of names) assert.equal(w.people(n).length, 2 * SOME, `${room}/${n}: all of them well`)
assert.deepEqual([...still], [], room + ': every worker gets away from there')
console.log('PASS towns-arrive: ' + 2 * SOME + ' in each town, ' + notes.join('; '))
