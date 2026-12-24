// Everybody a town starts with is there, on land left as it is too (townsfolk.ts arrive). Around the door of a hall on a
// slope little is as high as the door: whoever found no room there was left out, and nobody heard of it.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-arrive.test.cjs
'use strict'
const assert = require('node:assert/strict')
const {nearby, findPath, place} = require('./leaps.test.cjs')
// Which place that is, on small maps with the door in the first cell and somebody in its way (nav.ts nearby): one down a
// slope, a step at a time and back up it; none over an edge three deep, where a ladder is the only way back, though
// somebody free to climb would get up there; and past such an edge the slope still.
{
  const door = {x: 0, z: 0, y: 5}, free = n => n.x + n.z > 0, inside = (x, z) => x >= 0 && z >= 0 && x < 4 && z < 2
  const rung = {'0,0': [{lo: 0, hi: 5, climb: 15}]}, find = (rows, over) => nearby(place(rows, over), door, free, inside)
  const down = n => ({x: n[0], z: n[1], y: n[2]})
  assert.deepEqual(find('5432'), down([1, 0, 4]), 'the next one down a slope')
  assert.deepEqual(nearby(place('5432'), door, n => n.x === 3, inside), down([3, 0, 2]), 'and further down it')
  assert.equal(find('5222'), undefined, 'none with no way back')
  const over = place('5222', rung), back = hands => findPath(over, down([1, 0, 2]), [door], {inside, hands})
  assert.equal(back(true)?.at(-1).move, 'climb', 'a ladder leads up there')
  assert.equal(back(false), undefined, 'but not for everybody')
  assert.equal(find('5222', rung), undefined, 'none with only a ladder back')
  assert.deepEqual(find('4322\n5222', rung), down([0, 1, 4]), 'down the slope beside it instead')
}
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
