// Ways between columns and the land around them, where that is left as it is (walk.ts Columns.ground): a footing
// starts at the lowest ground under it, so whoever stands in a hole of it stands lower than the land beside.
//   1. Out of one: a step where a step will do, over the edge with a jump where it takes one, and none where that won't do.
//      Whoever goes that way, by walk.ts itself, comes out on the land.
//   2. Off a course as high as the land: straight on, however far that is over the footing's own base.
//   3. Where the land is as high as the base, as in a levelled town, every way is what it was.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/ways-ground.test.cjs
'use strict'
const assert = require('node:assert/strict')
const {findPath, steer, move} = require('./leaps.test.cjs')

// One hole in a course of blocks `high` over a base at 6, with open land `rise` over that base past it at x > 0.
const site = (rise, floor = 0, high = 2, more = []) => {
  const columns = (x, z) => x > 0 ? undefined
    : {base: 6, spans: [...floor && x === 0 && z === 0 ? [{lo: 6, hi: 6 + floor}] : [], ...x || z ? [{lo: 6, hi: 6 + high}] : more]}
  if (rise !== undefined) columns.ground = () => 6 + rise
  return {columns, solid: () => false}
}
function out(rise, floor, high, more) {
  const g = site(rise, floor, high, more), from = {x: 0, z: 0, y: 6 + (floor ?? 0)}, way = findPath(g, from, [{x: 3, z: 0, y: 0}])
  if (!way) return
  let w = {...from, vy: 0, crouch: false}, at = 0
  for (let i = 0; i < 400 && at < way.length; i++) {
    const s = steer(w, way, at, undefined, undefined, g.columns)
    at = s.at; assert.ok(!s.lost)
    w = move(w, s.mx, s.mz, s.act, g.solid, g.columns, true)
  }
  assert.ok(at >= way.length && Math.abs(w.x - 3) < 0.2 && w.y === 0, 'out by ' + rise + ': ' + JSON.stringify({w, at, way}))
  return way.map(l => l.move).filter(m => m !== 'walk').join()
}
for (const rise of [0, 0.2, 0.35]) assert.equal(out(rise), '', 'a step of ' + rise)
for (const rise of [0.4, 0.55, 0.9, 1.15]) assert.equal(out(rise), 'jump', 'a jump of ' + rise)
for (const rise of [1.25, 1.6, 3]) assert.equal(out(rise), undefined, rise + ' is too high')
assert.equal(out(0.55, 0, 2, [{lo: 8, hi: 9}]), undefined, 'and with no room to rise there is none')
for (const [rise, floor] of [[1, 1], [0.8, 1], [1.3, 1]]) assert.equal(out(rise, floor), '', 'off a block as high as the land')
assert.equal(out(0, 1), undefined, 'nobody walks off a whole cube of it, as before')
assert.equal(out(undefined), '', 'and with no land of its own there is only the base')
console.log('PASS ways between a footing and the land around it')
