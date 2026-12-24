// Which of the things round somebody a stroke is for (aim.ts), with no world:
// the edges of the rule one by one, then thousands of places at random against
// the rule written out another way. Every one of them can be written down as a
// case for the client's copy (Runtime/StaticVoidAim.cs, tools/world/AimCheck.cs).
//   node network/world/aim.test.cjs [CASES]
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'aim-'))
process.on('exit', () => fs.rmSync(out, {recursive: true, force: true}))
const program = ts.createProgram([path.join(__dirname, 'aim.ts')], {strict: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out})
assert.deepEqual(ts.getPreEmitDiagnostics(program).map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')), [])
program.emit()
const {aimed, gets, shut} = require(out + '/aim.js'), {line} = require('./fixtures/aim-cases.cjs')

const lines = [], TREE = 1.6, MINE = 2.6
/** cells: 'k,j' to {ground, wall, spans}; all others are open ground, `flat` high. */
function pick(name, at, [ax, az], things, cells = {}, flat = 0) {
  const all = things.map(([x, z, reach = TREE, ground = flat]) => ({x, z, reach, ground})), from = {feet: flat, ...at}
  const closed = (k, j, h) => { const c = cells[k + ',' + j] ?? {}; return shut(c.spans && {base: c.ground ?? flat, spans: c.spans}, c.ground ?? flat, c.wall ?? 0, h) }
  const best = aimed(all, from, ax, az, closed)
  // Whatever order they come in.
  const turned = aimed([...all].reverse(), from, ax, az, closed)
  assert.equal(turned < 0 ? -1 : all.length - 1 - turned, best, name + ', the other way round')
  lines.push(line(name, from, [ax, az], best, all, cells, flat))
  return {best, all, from, closed}
}
const is = (name, want, ...rest) => assert.equal(pick(name, ...rest).best, want, name)
const E = [1000000, 0], N = [0, 1000000], NE = [1000000, 1000000], HERE = {x: 0, z: 0}

// ---- In reach: a corner as good as a side ----
is('beside', 0, {x: -1, z: 0}, E, [[0, 0]])
is('diagonal', 0, {x: -1.5, z: -1.5}, NE, [[0, 0]])
is('at the edge of its reach', 0, {x: -1.6, z: -1.6}, NE, [[0, 0]])
is('past the edge of its reach', -1, {x: -1.61, z: -1.5}, NE, [[0, 0]])
is('a mine is wider', 0, {x: -2.5, z: -2.5}, NE, [[0, 0, MINE]])
is('nothing about', -1, HERE, E, [])

// ---- In front ----
is('behind', -1, HERE, E, [[-1, 0]])
is('at their side', -1, HERE, E, [[0, 1]])
is('at the corner of what they see', 0, HERE, E, [[1, 1]])
is('just within 60 degrees', 0, HERE, [500100, 866025], [[1, 0]])
is('just outside them', -1, HERE, [499000, 866025], [[1, 0]])
is('no way at all', -1, HERE, [0, 0], [[1, 0]])
is('under their feet, whichever way', 0, HERE, [-1000000, 0], [[0, 0]])
is('one behind doesn\'t hide one ahead', 1, HERE, E, [[-1, 0], [1, 1]])

// ---- One of several ----
is('the one most ahead', 1, HERE, E, [[1, 1], [1, 0], [1, -1]])
is('the nearer of two in a line', 1, {x: -0.6, z: 0}, E, [[1, 0], [0, 0]])
is('two as far to either side: the lower z', 1, HERE, E, [[1, 1], [1, -1]])
is('two as far to either side: the lower x', 1, HERE, N, [[1, 1], [-1, 1]])
is('between two, a little to one side', 0, HERE, [1000000, 1000], [[1, 1], [1, -1]])
is('a mine and a tree', 1, HERE, E, [[2, 1, MINE], [1, 0]])

// ---- To be got at ----
const W = wall => ({wall})
is('through a wall', -1, HERE, E, [[2, 0, 2.1]], {'1,0': W(3)})
is('over a low rock', 0, HERE, E, [[2, 0, 2.1]], {'1,0': W(1)})
is('the one this side of a wall', 0, HERE, E, [[1, 1], [2, 0, 2.1]], {'1,0': W(3)})
is('through the corner of a wall', -1, {x: -0.6, z: -0.6}, NE, [[1, 1]], {'0,0': W(3)})
is('past the corner of a wall', 0, HERE, NE, [[1, 1]], {'1,0': W(3), '0,1': W(3)})
is('what it is itself hides nothing', 0, HERE, E, [[1, 0]], {'1,0': W(4)})
is('nor all of a mine', 0, HERE, E, [[2, 0, MINE]], {'1,0': W(2), '1,1': W(2), '2,0': W(2)})
is('one tree behind another', 1, {x: -0.4, z: 0}, [1000000, 50000], [[1, 1], [0, 0], [1, 0]], {'0,0': W(4), '1,0': W(4), '1,1': W(4)})
is('blocks at arm\'s height', -1, HERE, E, [[2, 0, 2.1]], {'1,0': {spans: [{lo: 0, hi: 2}]}})
is('under a block over their heads', 0, HERE, E, [[2, 0, 2.1]], {'1,0': {spans: [{lo: 2, hi: 3}]}})
is('through a window', 0, HERE, E, [[2, 0, 2.1]], {'1,0': {spans: [{lo: 0, hi: 1}, {lo: 2, hi: 3}]}})
is('past stairs and a beam', 0, HERE, E, [[2, 0, 2.1]], {'1,0': {spans: [{lo: 1, hi: 2, ramp: {x: 0, z: 0, dx: 0, dz: 1}}, {lo: 1, hi: 2, beam: 1}]}})
is('over ground that rises between', -1, HERE, E, [[2, 0, 2.1]], {'1,0': {ground: 1.5}})
is('the floor above', -1, {x: 0, z: 0, feet: 3}, E, [[1, 0]])
is('from a step up', 0, {x: 0, z: 0, feet: 1}, E, [[1, 0]])
is('up a bank', 0, HERE, E, [[1, 0, TREE, 1.5]])
is('up a cliff', -1, HERE, E, [[1, 0, TREE, 2]])
is('as high up as all the land is', 0, {x: 0, z: 0}, E, [[1, 0]], {}, 37.25)

// ---- The rule another way, over and over ----
let n = 7
const roll = max => (n = Math.imul(n, 48271) % 0x7fffffff, Math.abs(n) % max), some = (from, to, parts) => from + (to - from) * roll(parts + 1) / parts
let none = 0, one = 0, unlike = 0
for (let i = 0; i < 4000; i++) {
  const cells = {}, flat = roll(5)
  for (let c = roll(6); c--;) cells[roll(5) - 2 + ',' + (roll(5) - 2)] = roll(2) ? {wall: 1 + roll(3)} : roll(2) ? {ground: flat + some(-2, 2, 8)} : {spans: [{lo: flat + roll(3), hi: flat + 1 + roll(3)}]}
  const things = [...new Set(Array.from({length: 2 + roll(8)}, () => roll(5) - 2 + ',' + (roll(5) - 2)))].map(s => [...s.split(',').map(Number), roll(4) ? TREE : MINE, flat + (roll(4) ? 0 : some(-2, 2, 16))])
  const way = roll(4) ? [roll(2000001) - 1000000, roll(2) ? 1000000 : -1000000] : [[1000000, 0], [0, -1000000], [1000000, -1000000]][roll(3)]
  const {best, all, from, closed} = pick('at random ' + i, {x: some(-0.5, 0.5, 100), z: some(-0.5, 0.5, 100), feet: flat + (roll(5) ? 0 : some(0, 2, 16))}, way, things, cells, flat)
  const turn = t => Math.abs(((Math.atan2(t.z - from.z, t.x - from.x) - Math.atan2(way[1], way[0])) * 180 / Math.PI + 540) % 360 - 180), long = t => Math.hypot(t.x - from.x, t.z - from.z)
  const open = all.filter(t => gets(from, t, closed) && (long(t) < 1e-4 || turn(t) < 60.05))
  if (best < 0) { none++; assert.ok(open.every(t => turn(t) > 59.95), 'nothing left out') ; continue }
  const it = all[best]
  assert.ok(open.includes(it), 'one that is ahead and open')
  assert.ok(Math.max(Math.abs(it.x - from.x), Math.abs(it.z - from.z)) <= it.reach && Math.abs(it.ground - from.feet) <= 1.8)
  if (long(it) > 1e-4) for (const t of open) if (long(t) > 1e-4) assert.ok(turn(it) <= turn(t) + 1.8, 'nothing clearly more ahead')
  one++; if (open.length > 1) unlike++
}
assert.ok(none > 500 && one > 1000 && unlike > 300, [none, one, unlike] + '')
if (process.argv[2]) fs.writeFileSync(process.argv[2], lines.join('\n') + '\n')
console.log('PASS aim: ' + (lines.length - none - one) + ' edges of what a stroke is for; ' + one + ' picks at random, ' + unlike + ' of them among several, ' + none + ' of nothing')
