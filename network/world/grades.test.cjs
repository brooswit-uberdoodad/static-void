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
const {LEVEL, SIDES, flight, floorOver, footOf, highest, laneOf, roadway, rowsOf} = require(out + '/grades.js')
const rules = {footing: 1, stair: 2, deep: 2, steps: 4}, near = (a, b) => Math.abs(a - b) < 1e-9

// ---- Floors ----
const level = h => () => h
assert.equal(floorOver(level(0), 0, 0, 5, 5), 0); assert.equal(floorOver(level(3), 0, 0, 5, 5), 3); assert.equal(floorOver(level(3.01), 0, 0, 5, 5), 4)
assert.equal(floorOver(level(-0.5), 0, 0, 5, 5), 0); assert.ok(!Object.is(floorOver(level(-0.5), 0, 0, 5, 5), -0))
{ // Up to its edge, half a cell past the last middle: a slope reaches that much higher there.
  const slope = x => x * 0.4
  assert.ok(near(highest(slope, 0, 0, 5, 5), 5.5 * 0.4)); assert.equal(floorOver(slope, 0, 0, 5, 5), 3)
  assert.ok(near(highest((x, z) => -z * 0.4, 0, 0, 5, 5), 0.2))
  // A peak in the very corner of the ground outside, whichever way the squares are split.
  const peak = (px, pz) => (x, z) => x === px && z === pz ? 2 : 0
  for (const [x, z] of [[6, 6], [-1, -1], [6, -1], [-1, 6]]) assert.equal(highest(peak(x, z), 0, 0, 5, 5), 1)
  assert.equal(highest(peak(3, 6), 0, 0, 5, 5), 1); assert.equal(highest(peak(3, 5), 0, 0, 5, 5), 2); assert.equal(highest(peak(7, 3), 0, 0, 5, 5), 0)
}
assert.equal(footOf(2, 2), 2); assert.equal(footOf(1.7, 2), 2); assert.equal(footOf(1.6, 2), 1); assert.equal(footOf(-0.1, 2), 0); assert.equal(footOf(2.3, 2), 2)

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

// ---- Roads ----
/** All that must be so of any road over this ground: row by row all its width, each row at one height, on foot from one to
 * the next, neither in the ground nor in the air, and round corners on the level only. */
function sound(height, from, out, wide, road, to, what) {
  const rows = rowsOf(road.course), at = new Map(road.cells.map(c => [c.x + ',' + c.z, c])), cells = new Set(), ways = [...road.course.split(',')[2]].map(Number)
  assert.equal(at.size, road.cells.length, what + ': none twice'); assert.equal(ways[0], out, what + ': straight out of the door')
  let y = from.y, climbs = 0, level = 0
  for (const [i, row] of rows.entries()) {
    assert.equal(row.length, wide)
    const laid = row.map(c => at.get(c.x + ',' + c.z)), [one] = laid, d = ways[i]
    if (i === rows.length - 1) { for (const c of laid) if (c) { cells.add(c); assert.equal(c.y, y); assert.equal(c.up, undefined) } break }
    for (const c of laid) {
      assert.ok(c, what + ': all its width'); cells.add(c)
      assert.deepEqual([c.y, c.up], [one.y, one.up], what + ': level across')
      const h = height(c.x, c.z)
      assert.ok(h - (c.up === undefined ? c.y : c.y + 0.5) <= LEVEL, what + ': not under the ground')
      assert.ok(c.y - footOf(h, c.y) <= rules.deep, what + ': not on stilts'); assert.ok(Number.isInteger(c.y))
    }
    if (i && d !== ways[i - 1]) { assert.ok(level >= wide, what + ': a corner on a level square'); assert.notEqual(d, (ways[i - 1] + 2) & 3) }
    if (one.up === undefined) { assert.equal(one.y, y, what + ': on the level'); level++ }
    else {
      assert.ok(i, 'no stairs right at the door'); climbs++; level = 0
      assert.ok(d === one.up || d === ((one.up + 2) & 3)); assert.equal(y, d === one.up ? one.y : one.y + 1, what + ': into stairs at their own end')
      y = d === one.up ? one.y + 1 : one.y
    }
  }
  assert.equal(cells.size, at.size, what + ': and nothing beside it')
  assert.equal(y, to, what + ': and in at the height of what is there')
  const lane = laneOf(road.course), on = new Set(rows.flat().map(c => c.x + ',' + c.z)); assert.deepEqual(lane.at(-1), {x: from.x, z: from.z})
  for (const [i, c] of lane.entries()) { assert.ok(on.has(c.x + ',' + c.z)); if (i) assert.equal(Math.abs(c.x - lane[i - 1].x) + Math.abs(c.z - lane[i - 1].z), 1) }
  return climbs
}
const field = (height, goal, more = {}) => ({height, open: () => true, lies: (x, z) => goal(x, z), ...more})
const line = (z, y, bare) => (x, z0) => z0 === z ? {join: y, bare} : undefined
for (const wide of [1, 2, 4]) {
  const mid = wide >> 1, go = (land, from, out = 0) => roadway(rules, land, from, out, wide), is = (h, from, road, to, what, out = 0) => sound(h, from, out, wide, road, to, wide + ' ' + what)
  {
    const from = {x: 0, z: 0, y: 0}, flat = go(field(level(0), line(9, 0)), from)
    assert.equal(flat.cells.length, 9 * wide); assert.equal(is(level(0), from, flat, 0, 'level'), 0)
    assert.deepEqual(go(field(level(0), line(0, 0)), from).cells, [], 'nothing where one lies already')
    assert.equal(go(field(level(0), line(0, 1)), from), undefined, 'nor at another height')
    // Out of a door on every side, and round a corner to a road that goes the same way.
    for (const out of [0, 1, 2, 3]) for (const turn of [1, 3]) {
      const [a, b] = SIDES[(out + turn) & 3], side = (x, z) => x * a + z * b === 15 ? {join: 0} : undefined, road = go(field(level(0), side), from, out)
      is(level(0), from, road, 0, 'a corner', out); assert.equal(new Set(road.course.split(',')[2]).size, 2)
    }
  }
  { // Up a slope to a town above, and down one from it: stairs, and the ground under all of it.
    const slope = (x, z) => z * 0.3, from = {x: 0, z: 0, y: 0}, top = {x: 0, z: 20, y: 6}, up = go(field(slope, line(20, 6)), from)
    assert.equal(is(slope, from, up, 6, 'up'), 6)
    const back = go(field(slope, line(0, 0, true)), top, 2)
    assert.equal(is(slope, top, back, 0, 'down', 2), 6)
    assert.deepEqual(go(field(slope, line(20, 6)), from), up, 'the same again')
    // Laid by its course alone, as it is kept.
    assert.deepEqual(roadway(rules, field(slope, line(20, 6)), from, 0, wide, undefined, up.course), up)
    assert.equal(roadway(rules, field(slope, line(20, 12)), from, 0, wide, undefined, up.course), undefined)
  }
  { // Steeper than stairs.
    const steep = (x, z) => Math.max(0, Math.min(12, z * 2)), pass = (x, z) => x > 8 ? Math.max(0, Math.min(12, z * 0.5)) : steep(x, z), from = {x: 0, z: -4, y: 0}
    assert.equal(go(field(steep, line(30, 12), {open: x => x >= -mid && x < wide - mid}), from), undefined, 'not straight up a cliff')
    const round = go(field(pass, line(30, 12), {open: (x, z) => Math.abs(x) < 24 && z > -14}), from)
    is(pass, from, round, 12, 'round'); assert.ok(round.cells.some(c => c.x > 8), 'where it is easier')
  }
  { // A gully is filled, as far as footing goes; a deeper one is gone round or not crossed.
    const gully = deep => (x, z) => z === 5 || z === 6 ? -deep : 0, from = {x: 0, z: 0, y: 0}, open = x => Math.abs(x) < 6
    is(gully(2), from, go(field(gully(2), line(12, 0), {open}), from), 0, 'gully')
    assert.equal(roadway({...rules, deep: 1}, field(gully(6), line(12, 0), {open}), from, 0, wide), undefined)
  }
  { // Onto open ground off a row that somebody can come back onto: no footing under any of it, nor the top of a stair.
    const drop = (x, z) => z > 7 && x < 4 ? -0.6 : 0, from = {x: 0, z: 0, y: 0}, end = go(field(drop, line(10, 0, true)), from)
    is(drop, from, end, 0, 'edge')
    const last = end.cells.filter(c => c.z === 9); assert.equal(last.length, wide)
    for (const c of last) { assert.equal(footOf(drop(c.x, c.z), c.y), c.y); assert.ok(c.x >= 4) }
    assert.equal(go(field((x, z) => z < 6 ? 0 : 1, line(6, 1, true), {open: x => x >= -mid && x < wide - mid}), from), undefined)
    // Through an opening its own width: square into it.
    const gate = go(field(level(0), (x, z) => z === 20 ? {join: x >= 7 && x < 7 + wide ? 0 : Infinity, bare: true} : undefined), from)
    is(level(0), from, gate, 0, 'gate'); assert.deepEqual(rowsOf(gate.course).at(-1).map(c => c.x), Array.from({length: wide}, (_, i) => 7 + i))
  }
  { // Round what stands in its way, and never over a stair of another road.
    const from = {x: 0, z: 0, y: 0}, wall = go(field(level(0), line(19, 0), {open: (x, z) => z !== 6 || x > 8}), from)
    is(level(0), from, wall, 0, 'wall'); assert.ok(wall.cells.some(c => c.x > 8))
    const other = go(field(level(0), (x, z) => z === 19 ? {join: Math.abs(x) < 2 ? Infinity : 0} : undefined), from)
    is(level(0), from, other, 0, 'another\'s stairs'); assert.ok(rowsOf(other.course).at(-1).every(c => Math.abs(c.x) >= 2))
    // Nor right beside one that isn't at its height.
    const by = go(field(level(0), (x, z) => z === 29 ? {join: 0} : x === wide - mid && z > 8 && z < 20 ? {join: Infinity} : undefined), from)
    is(level(0), from, by, 0, 'beside'); for (const c of by.cells) assert.ok(!(c.x === wide - mid - 1 && c.z > 8 && c.z < 20))
  }
  { // Over a narrow road of its own from before, which stays: the rest of its width is filled in, and where it has to be higher it goes over it.
    const from = {x: 0, z: 0, y: 0}, dip = (x, z) => z > 4 && z < 9 ? -0.9 : 0, old = (x, z) => x === 0 && z < 14 ? {pass: z > 4 && z < 9 ? -1 : 0, own: true} : z === 14 ? {join: 0} : undefined
    const road = go(field(dip, old), from); assert.equal(road.course, '0,0,' + '0'.repeat(15) + ',' + wide)
    assert.equal(road.cells.length, 14 * (wide - 1) + road.cells.filter(c => c.x === 0).length)
    for (const c of road.cells) if (c.x === 0) assert.ok(c.y > -1 || c.up !== undefined)
    // Over somebody else's only at its height, with nothing laid there.
    const cross = go(field(level(0), (x, z) => z === 14 ? {join: 0} : z === 6 ? {pass: 0} : undefined), from)
    assert.equal(cross.cells.length, 13 * wide); assert.ok(cross.cells.every(c => c.z !== 6))
    assert.equal(go(field(level(0), (x, z) => z === 14 ? {join: 0} : z === 6 ? {pass: 1} : undefined, {open: x => Math.abs(x) < 6}), from)?.cells.some(c => c.z === 6), false)
  }
}
// Hills, seeded, with a few cells between one height and the next.
const wide = 4
let roads = 0, none = 0, climbs = 0, cells = 0, filled = 0, looked = 0
const began = Date.now()
for (let seed = 1; seed <= 30; seed++) {
  const wave = i => { const v = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453; return v - Math.floor(v) }
  const tall = 1 + 5 * wave(1), a = 0.05 + 0.1 * wave(2), b = 0.05 + 0.1 * wave(3), hills = (x, z) => tall * (Math.sin(x * a + 6 * wave(4)) + Math.sin(z * b + 6 * wave(5)))
  // From a door before which it is level with a whole height to a stretch of ground that is too.
  const flat = (x0, z0, r0) => { for (let r = 0; r < 20; r++) for (let x = x0 - r; x <= x0 + r; x++) for (let z = z0 - r; z <= z0 + r; z++) { const y = Math.round(hills(x, z)); if (Array.from({length: r0}, (_, i) => hills(x + i - 2, z)).every(h => Math.abs(h - y) <= 0.3)) return {x, z, y: y + 0} } }
  const from = flat(0, 0, 4), to = flat(45, 30, 4)
  if (!from || !to) { none++; continue }
  const land = field(hills, (x, z) => z === to.z && x >= to.x - 2 && x < to.x + 2 ? {join: to.y, bare: true} : undefined, {open: (x, z) => x > -20 && z > -20 && x < 70 && z < 60}), budget = {left: 400000}
  const road = roadway(rules, land, from, 0, wide, budget); looked = Math.max(looked, 400000 - budget.left)
  if (!road) { none++; continue }
  roads++; climbs += sound(hills, from, 0, wide, road, to.y, 'hills ' + seed); cells += road.cells.length
  assert.deepEqual(roadway(rules, land, from, 0, wide, undefined, road.course), road)
  filled += road.cells.filter(c => footOf(hills(c.x, c.z), c.y) < c.y).length
}
assert.ok(roads > 20 && climbs > roads, [roads, none, climbs].join())
assert.ok(filled < cells / 2, 'mostly on the ground: ' + filled + ' of ' + cells)
console.log('PASS grades: floors over the highest ground of a plot, corners and edges too; stairs from doors on every side; ' + roads + ' roads over seeded hills, 4 wide, ' + cells + ' cells, ' +
  climbs + ' rows of stairs, ' + filled + ' cells on footing, ' + none + ' that can\'t be, ' + Math.round((Date.now() - began) / 30) + ' ms each, ' + looked + ' places looked at at most')
