// Who of those who hold a town goes where (guards.ts), without a town.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/guards.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const guards = {}
new Function('require', 'exports', ts.transpileModule(fs.readFileSync(path.join(__dirname, 'guards.ts'), 'utf8'),
  {compilerOptions: {target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS}}).outputText)(id => { throw Error('guards.ts imports ' + id) }, guards)

const holder = (key, x, more = {}) => ({key, x, z: 0, rounds: true, on: '', shun: [], ...more})
const call = (key, x, foe = false) => ({key, x, z: 0, y: 0, foe})
const sent = (holders, calls) => Object.fromEntries([...guards.answer(holders, calls)].map(([k, c]) => [k, c.key]).sort())
const four = [holder('a', 0), holder('b', 10), holder('c', 20), holder('d', 30)]

assert.deepEqual(sent(four, []), {})
assert.deepEqual(sent([], [call('foe', 0, true)]), {})
assert.equal(guards.ANSWER, 3)
assert.deepEqual(sent(four, [call('foe', 31, true)]), {b: 'foe', c: 'foe', d: 'foe'}, 'three for a foe, the nearest')
assert.deepEqual(sent(four, [call('one', 31, true), call('two', 32, true)]), {a: 'two', b: 'one', c: 'two', d: 'one'}, 'every foe has somebody before any has two')
assert.deepEqual(sent(four, [call('hurt', 21)]), {c: 'hurt'}, 'one for whoever is hurt')
assert.deepEqual(sent(four, [call('hurt', 21), call('wall', 22), call('gate', 23)]), {c: 'hurt', d: 'wall'}, 'half of them at most, so that somebody still goes round')
assert.deepEqual(sent(four, [call('hurt', 21), call('foe', 0, true)]), {a: 'foe', b: 'foe', c: 'foe'}, 'nobody walks with the hurt while a foe takes half of them')
assert.deepEqual(sent([holder('a', 0)], [call('hurt', 21)]), {a: 'hurt'}, 'one alone goes too')
const militia = four.map(h => ({...h, rounds: false}))
assert.deepEqual(sent(militia, [call('hurt', 21), call('wall', 1)]), {}, 'militia stay for anything but a foe')
assert.deepEqual(sent([...militia, holder('e', 90)], [call('hurt', 21), call('foe', 0, true)]), {a: 'foe', b: 'foe', c: 'foe', e: 'hurt'})
// Whoever is on a call already keeps it unless somebody is a good deal nearer.
assert.deepEqual(sent([holder('a', 0, {on: 'hurt'}), holder('b', 6)], [call('hurt', 10)]), {a: 'hurt'})
assert.deepEqual(sent([holder('a', 0, {on: 'hurt'}), holder('b', 7)], [call('hurt', 10)]), {b: 'hurt'})
assert.deepEqual(sent([holder('a', 0, {shun: ['wall', 'hurt']}), holder('b', 90)], [call('hurt', 0)]), {b: 'hurt'}, 'and whoever finds no way there leaves it to another')
assert.deepEqual(sent([...four].reverse(), [call('foe', 15, true)]), sent(four, [call('foe', 15, true)]), 'whatever order they come in')

const at = (x, z) => ({x, z}), places = [at(9, 0), at(0, 9), at(-9, 0), at(0, -9), at(4, 0)]
const round = guards.circuit(places, at(0, 0))
assert.deepEqual(round, [at(0, -9), at(9, 0), at(4, 0), at(0, 9), at(-9, 0)]); assert.equal(places[0].x, 9, 'theirs is left alone')
assert.equal(guards.onward([], at(0, 0)), undefined)
let here = at(8, 1); const seen = new Set()
for (let i = 0; i < 5; i++) seen.add(here = guards.onward(round, here))
assert.equal(seen.size, 5, 'once round is everywhere')
assert.deepEqual(guards.onward(round, at(9, 0), 1), at(0, 9)); assert.deepEqual(guards.onward(round, at(9, 0), 0, p => p.x === 4), at(0, 9))
assert.deepEqual(guards.onward(round, at(9, 0), 0, () => true), at(4, 0), 'with somebody off to each of them, the next as ever')
// The muster is the front gate's own place, and two doors may be on one piece of road: whoever stands there still goes on.
const twice = guards.circuit([...places, at(9, 0), at(0, 9)], at(0, 0)), gone = new Set()
assert.deepEqual(twice, round, 'each place once')
let stands = at(9, 0); for (let i = 0; i < 5; i++) gone.add(stands = guards.onward(twice, stands))
assert.equal(gone.size, 5, 'and all of them from there')
console.log('PASS guards: three for a foe, one for the hurt and for what was struck, half of them on their rounds')
