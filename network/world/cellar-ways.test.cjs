// The ways through a cellar that is half built (nav.ts), walked as a body walks them (walk.ts).
//
// On land left as it is, a cell of a building outside the town's middle counts from as high as somebody comes onto it
// (country.ts raised): the rooms of its cellar from their floor, and the walls round them from the ground, whatever is laid
// of them down there. So a block of such a wall with none over it yet lies in the earth: whoever is on foot beside it
// could step onto it, and a body in the air can't come to it.
//
//   1. nobody is sent onto the walls down in the earth: not on foot, not by a jump, not down from the ground;
//   2. every way there is in the cellar and out of it, by every layer of its walls, is one a body really goes;
//   3. as soon as a wall is as high as the ground, the ways over it are there;
//   4. ground that counts from below what lies on it has the ways it had, and so has a room with no such land.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/cellar-ways.test.cjs
'use strict'
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), ts = require('typescript')
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020}}).outputText, f)
const world = __dirname
const {findPath, flood, steer} = require(path.join(world, 'nav.ts')), {move, cellOf} = require(path.join(world, 'walk.ts'))
const LAND = 8, FLOOR = 4, none = () => false
// A cellar of five by five round the middle, four deep, its walls laid up to `tops(x, z)`; stairs go up along one side of it.
const wall = (x, z) => Math.max(Math.abs(x), Math.abs(z)) === 3, inside = (x, z) => Math.max(Math.abs(x), Math.abs(z)) < 3
function cellar(tops, {land = true, stairs = false} = {}) {
  const columns = (x, z) => {
    if (wall(x, z)) { const top = tops(x, z); return {base: LAND, spans: Array.from({length: Math.max(0, top - FLOOR)}, (_, i) => ({lo: FLOOR + i, hi: FLOOR + i + 1}))} }
    if (!inside(x, z)) return undefined
    if (!stairs || z !== 2 || x < -1) return {base: FLOOR, spans: []}
    return {base: FLOOR, spans: [...Array.from({length: x + 1}, (_, i) => ({lo: FLOOR + i, hi: FLOOR + i + 1})), {lo: FLOOR + x + 1, hi: FLOOR + x + 2, ramp: {x, z, dx: 1, dz: 0}}]}
  }
  if (land) columns.ground = () => LAND
  return {columns, solid: none}
}
/** Whether a body gets to the end of a way, from the middle of the cell it starts in. */
function goes(g, from, legs) {
  let w = {x: from.x, z: from.z, y: from.y, vy: 0, grip: 0, crouch: false}, at = 0
  for (let n = 0; n < 60 * legs.length + 60; n++) {
    const s = steer(w, legs, at, undefined, undefined, g.columns)
    at = s.at
    if (at >= legs.length || s.lost) break
    w = move(w, s.mx, s.mz, s.act, g.solid, g.columns)
  }
  return at >= legs.length
}
/** Every way from one of these places to another, and what is wrong with each. */
const FROM = [{x: 0, z: 0, y: FLOOR}, {x: -2, z: -2, y: FLOOR}, {x: 5, z: 0, y: 0}], near = (x, z) => Math.abs(x) < 6 && Math.abs(z) < 6
function ways(g) {
  const buried = [], stuck = []
  let walked = 0
  for (const from of FROM) for (const n of flood(g, from, {inside: near})) {
    const legs = findPath(g, from, [n], {inside: near})
    if (!legs?.length) continue
    walked++
    if (wall(n.x, n.z) && n.y < LAND - 0.35) buried.push(n)
    else if (!goes(g, from, legs)) stuck.push({from, legs})
  }
  return {walked, buried, stuck}
}

const corner = (x, z) => x === 3 && z === 3
let walked = 0
for (let layer = 0; layer <= LAND - FLOOR; layer++) for (const stairs of [false, true]) {
  // Laid all round as high as that, and with the last block of that layer still to come.
  for (const last of layer ? [0, 1] : [0]) {
    const g = cellar((x, z) => FLOOR + layer - (corner(x, z) ? last : 0), {stairs}), r = ways(g), what = `${layer} layers${last ? ' but for a corner' : ''}, ${stairs ? 'with' : 'without'} stairs`
    walked += r.walked
    assert.deepEqual(r.buried.slice(0, 3), [], what + ': nobody is sent onto a wall that lies in the earth yet')
    assert.deepEqual(r.stuck.slice(0, 3), [], what + ': a body goes every way there is')
  }
}
assert(walked > 1000, 'ways were walked: ' + walked)

const reach = (g, from, to) => !!findPath(g, from, [to], {inside: near})
{
  // The stairs lead out over the wall by them, up to the ground's height, and the same wall lets them back.
  const up = cellar(() => LAND, {stairs: true}), out = {x: 5, z: 0, y: 0}
  assert(reach(up, FROM[0], {x: 3, z: 2, y: LAND}) && reach(up, FROM[0], out), 'up the stairs, over the wall and out')
  assert(reach(up, out, {x: 3, z: 0, y: LAND}) && reach(up, out, FROM[0]), 'and over the wall and in')
  assert(!reach(cellar(() => LAND), FROM[0], out), 'with no stairs there is no way up a wall four high')
}
{
  // Where no land is told, as in a town on ground levelled for it, a wall of a block is one to jump onto.
  const g = cellar(() => FLOOR + 1, {land: false})
  assert.equal(findPath(g, {x: 2, z: 0, y: FLOOR}, [{x: 3, z: 0, y: FLOOR + 1}], {inside: near})?.at(-1).move, 'jump', 'the ways of a room with levelled towns are what they were')
  // And on such land too, on a footing that goes no deeper than the ground beside it.
  const low = cellar(() => FLOOR + 1), {ground} = low.columns, columns = (x, z) => { const c = low.columns(x, z); return c && {...c, base: Math.min(c.base, FLOOR)} }
  columns.ground = ground
  const legs = findPath({...low, columns}, {x: 2, z: 0, y: FLOOR}, [{x: 3, z: 0, y: FLOOR + 1}], {inside: near})
  assert.equal(legs?.at(-1).move, 'jump', 'a wall that stands clear of the earth is one to jump onto')
  assert(goes({...low, columns}, {x: 2, z: 0, y: FLOOR}, legs), 'and a body does')
}
console.log(`PASS cellar ways: a body went all ${walked} there are, by every layer of the walls`)
