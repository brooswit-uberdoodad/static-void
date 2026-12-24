// How floors, stairs and roads meet uneven ground (grades.ts), without a town or a
// game: on slopes, ridges, steps and seeded hills made here.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/grades.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'grades-'))
process.on('exit', () => fs.rmSync(out, {recursive: true, force: true}))
const program = ts.createProgram([path.join(__dirname, 'grades.ts')],
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out, rootDir: __dirname})
const errors = ts.getPreEmitDiagnostics(program)
assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => __dirname, getNewLine: () => '\n'}))
program.emit()
const {LEVEL, SIDES, flight, floorOver, footOf, footUnder, highest, lowest, treadOf} = require(out + '/grades.js')
const rules = {footing: 1, stair: 2, deep: 2, steps: 4}, near = (a, b) => Math.abs(a - b) < 1e-9

/** The ground as it is drawn and walked on: every square split from its first corner to the far one. */
const drawn = (h, x, z) => {
  const a = Math.floor(x), b = Math.floor(z), u = x - a, v = z - b, p = h(a, b), q = h(a + 1, b + 1)
  return u > v ? p + u * (h(a + 1, b) - p) + v * (q - h(a + 1, b)) : p + v * (h(a, b + 1) - p) + u * (q - h(a, b + 1))
}

// ---- Floors ----
const level = h => () => h
assert.equal(floorOver(level(0), 0, 0, 5, 5), 0); assert.equal(floorOver(level(3), 0, 0, 5, 5), 3); assert.equal(floorOver(level(3.01), 0, 0, 5, 5), 4)
assert.equal(floorOver(level(-0.5), 0, 0, 5, 5), 0); assert.ok(!Object.is(floorOver(level(-0.5), 0, 0, 5, 5), -0))
{ // Up to its edge, half a cell past the last middle: a slope reaches that much higher there.
  const slope = x => x * 0.4
  assert.ok(near(highest(slope, 0, 0, 5, 5), 5.5 * 0.4)); assert.equal(floorOver(slope, 0, 0, 5, 5), 3)
  assert.ok(near(highest((x, z) => -z * 0.4, 0, 0, 5, 5), 0.2))
  // A peak in the very corner of the ground outside: every square is split from its first corner to the far one, so
  // it reaches the plot's own corner only along that.
  const peak = (px, pz) => (x, z) => x === px && z === pz ? 2 : 0
  for (const [x, z] of [[6, 6], [-1, -1]]) assert.equal(highest(peak(x, z), 0, 0, 5, 5), 1)
  for (const [x, z] of [[6, -1], [-1, 6]]) assert.equal(highest(peak(x, z), 0, 0, 5, 5), 0)
  assert.equal(highest(peak(3, 6), 0, 0, 5, 5), 1); assert.equal(highest(peak(3, 5), 0, 0, 5, 5), 2); assert.equal(highest(peak(7, 3), 0, 0, 5, 5), 0)
}
// Footing goes down until none of it is over the ground, however little: a slab lies a quarter in it, all else on it.
assert.equal(footOf(2, 2), 2); assert.equal(footOf(1.7, 2), 1); assert.equal(footOf(1.99, 2), 1); assert.equal(footOf(1, 2), 1); assert.equal(footOf(-0.1, 2), -1); assert.equal(footOf(2.3, 2), 2)
assert.equal(footUnder(1.75, {y: 2}), 2); assert.equal(footUnder(1.74, {y: 2}), 1); assert.equal(footUnder(1.75, {y: 2, up: 0}), 1)
// Somebody comes onto it level with the ground in the middle, as near as a step, and never in under it or over what is there.
assert.equal(treadOf(2, 0, 2), 2); assert.equal(treadOf(1.7, 0, 2), 2); assert.equal(treadOf(1.6, 0, 2), 1); assert.equal(treadOf(5, 0, 2), 2); assert.equal(treadOf(-3, 0, 2), 0)
{ // The ground as it is drawn, read finely over a whole cell: nowhere lower than `lowest`, and somewhere that low.
  const drawn = (h, x, z) => {
    const x0 = Math.floor(x), z0 = Math.floor(z), a = x - x0, b = z - z0, o = h(x0, z0), f = h(x0 + 1, z0 + 1), e = h(x0 + 1, z0), n = h(x0, z0 + 1)
    return a >= b ? o + a * (e - o) + b * (f - e) : o + b * (n - o) + a * (f - n)
  }
  for (let i = 0; i < 400; i++) {
    const wave = n => { const v = Math.sin(i * 12.9898 + n * 78.233) * 43758.5453; return v - Math.floor(v) }, h = (x, z) => 4 * wave(x * 3 + z * 7 + 20)
    let low = Infinity, high = -Infinity
    for (let a = -8; a <= 8; a++) for (let b = -8; b <= 8; b++) { const y = drawn(h, a / 16, b / 16); low = Math.min(low, y); high = Math.max(high, y) }
    assert.ok(near(lowest(h, 0, 0), low), 'as low as that: ' + [lowest(h, 0, 0), low]); assert.ok(near(highest(h, 0, 0, 0, 0), high))
  }
  // High in its middle, low at one edge or one corner: the review's own case, and the others like it.
  const pit = (px, pz) => (x, z) => x === px && z === pz ? 0 : 2
  for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]]) {
    assert.equal(floorOver(pit(x, z), 0, 0, 0, 0), 2); assert.equal(lowest(pit(x, z), 0, 0), 1)
    assert.equal(footUnder(lowest(pit(x, z), 0, 0), {y: 2}), 1, 'one block of footing, down to that edge')
  }
  for (const [x, z] of [[1, -1], [-1, 1]]) assert.equal(lowest(pit(x, z), 0, 0), 2, 'the ground is split the other way there')
}

// ---- Stairs from a door ----
const door = {x: 0, z: 0}, lanes = [{x: 0, z: 0}, {x: 1, z: 0}]
assert.deepEqual(flight(rules, level(0), 0, door, lanes, 0), {steps: 0, foot: 0, cells: []}, 'none where it is level')
for (const front of [0, 1, 2, 3]) {
  const [dx, dz] = SIDES[front], wide = [door, {x: dz ? 1 : 0, z: dx ? 1 : 0}], down = flight(rules, level(0), 2, door, wide, front)
  assert.equal(down.steps, 2); assert.equal(down.foot, 0); assert.equal(down.cells.length, 4)
  for (const [i, c] of down.cells.entries()) {
    const n = i >> 1, w = wide[i & 1]
    assert.deepEqual(c, {x: w.x + dx * n, z: w.z + dz * n, y: 1 - n, up: (front + 2) & 3}, 'down and away from the door, over all its width')
  }
}
assert.equal(flight(rules, level(0), 5, door, lanes, 0), undefined, 'not more than there may be')
assert.equal(flight(rules, level(1.4), 2, door, lanes, 0), undefined, 'nor onto ground between two heights')
assert.equal(flight(rules, level(2.6), 2, door, lanes, 0), undefined, 'nor up')
{ // Ground as high as the floor before the door, which falls away further out: level first, then down.
  const ledge = (x, z) => z < 1 ? 2.6 : z < 2 ? 1.6 : 1, f = flight(rules, ledge, 3, door, lanes, 0)
  assert.equal(f.foot, 1); assert.ok(f.steps <= rules.steps)
  for (const c of f.cells) assert.ok(ledge(c.x, c.z) - (c.up === undefined ? c.y : c.y + 0.5) <= LEVEL)
  // Lanes that differ go down together, as the higher one lets them.
  const split = (x, z) => x ? ledge(x, z) : 1, g = flight(rules, split, 3, door, lanes, 0)
  for (let i = 0; i < g.cells.length; i += 2) assert.deepEqual([g.cells[i].y, g.cells[i].up], [g.cells[i + 1].y, g.cells[i + 1].up])
}
{ // A hole under the last of them: nobody gets back up on what stands in it.
  const hole = (x, z) => z === 1 && x === 1 ? -1 : 0
  assert.notEqual(flight(rules, hole, 2, door, lanes, 0)?.steps, 2)
}
assert.equal(flight(rules, level(-4), 0, door, lanes, 0), undefined, 'nor on more footing than there may be')
// To a road that is there: at its height and no other, whatever is under it.
assert.equal(flight(rules, level(0), 3, door, lanes, 0, c => c.z === 1 ? 2 : undefined).foot, 2)
assert.equal(flight(rules, level(0), 0, door, lanes, 0, c => c.z === 0 ? 1 : undefined), undefined)

// ---- What a plot costs to stand on ----
/** Every cell down to the lowest ground under all of it, sampled fine, whichever way the ground falls and however it is cut up. */
for (const [w, d] of [[1, 1], [2, 2], [4, 4], [3, 7], [9, 2]]) for (const [what, h] of Object.entries({
  slope: (x, z) => 0.7 * x - 0.4 * z, edge: (x, z) => x < 0 ? -2 : 0, corner: (x, z) => x >= w && z >= d ? -3 : 0, // low beside it, level under every middle
  ridge: x => -Math.abs(x - 1), rough: (x, z) => Math.sin(x * 1.7 + z) + Math.cos(z * 2.3 - x)})) {
  const y = floorOver(h, 0, 0, w - 1, d - 1)
  let blocks = 0
  for (let x = 0; x < w; x++) for (let z = 0; z < d; z++) {
    let low = Infinity
    for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) low = Math.min(low, drawn(h, x - 0.5 + i / 8, z - 0.5 + j / 8))
    const foot = footUnder(lowest(h, x, z), {y}), bottom = foot < y ? foot : y - 0.25
    assert.ok(bottom <= low + 1e-9, [what, w, d, x, z, bottom, low].join() + ': no gap')
    assert.ok(foot === y || foot + 1 > low, 'nor any block more than that takes')
    blocks += y - foot
  }
  if (what === 'edge') assert.equal(blocks, d, 'one under each cell along it, though its middle is on the ground')
  if (what === 'corner') assert.equal(blocks, 2, 'as deep as the corner itself, half way down')
}
console.log('PASS grades: floors over the highest ground of a plot and footing to the lowest under each of its cells, corners and edges too; stairs from doors on every side')
