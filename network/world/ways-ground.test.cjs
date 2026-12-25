// Ways between columns and the land around them, where that is left as it is (walk.ts Columns.ground): a footing
// starts at the lowest ground under it, so whoever stands in a hole of it stands lower than the land beside.
//   1. Out of one: a step where a step will do, over the edge with a jump where it takes one, and none where that won't do.
//      Whoever goes that way, by walk.ts itself, comes out on the land.
//   2. Off a course as high as the land: straight on, however far that is over the footing's own base.
//   3. Land that rises, falls or leans past the edge, as natural land does: no way leads out into it, or in off it, that
//      walk.ts doesn't walk to its end. Where that can't be told by its height here and there, there is none.
//   4. Where the land is as high as the base, as in a levelled town, every way is what it was.
//   5. A door over the land, with a ramp down to it: whoever comes in by that gets out by it, however the land lies there.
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

// Every way there is gets there: walked by walk.ts to its end, on the land and at rest.
function walked(g, from, goal, name) {
  const way = findPath(g, from, [goal])
  if (!way) return
  let w = {...from, vy: 0, crouch: false}, at = 0, lost = false
  for (let i = 0; i < 1200 && at < way.length && !lost; i++) {
    const s = steer(w, way, at, undefined, undefined, g.columns)
    at = s.at; lost = !!s.lost
    if (!lost) w = move(w, s.mx, s.mz, s.act, g.solid, g.columns, true)
  }
  assert.ok(!lost && at >= way.length && w.y === 0 && w.vy === 0 && Math.hypot(w.x - goal.x, w.z - goal.z) < 0.3,
    name + ' ends at ' + JSON.stringify({w, leg: way[at], way}))
  return way.map(l => l.move).filter(m => m !== 'walk').join()
}
const between = (v, a, b) => Math.max(a, Math.min(b, v))
// Land at some height over a hole's floor where they come to the edge, that goes on from there in its own way.
const lands = {
  up: (k, x) => k * (between(x, 0, 1) - 0.2), later: (k, x) => k * between(x - 0.5, 0, 2), down: (k, x) => -k * (between(x, 0, 2) - 0.2),
  hump: (k, x) => k * Math.max(0, 0.3 - Math.abs(x - 0.5)), aside: (k, x, z) => k * z, both: (k, x, z) => k * (between(x, 0, 2) - 0.2) + k * z,
}
const past = (kind, rise, k, floor = 0) => {
  const g = site(rise, floor, 3)
  g.columns.ground = (x, z) => 6 + floor + rise + lands[kind](k, x, z)
  return walked(g, {x: 0, z: 0, y: 6 + floor}, {x: 2, z: 0, y: 0}, [kind, 'land', rise, 'over the floor at a grade of', k].join(' '))
}
// The one of a jump that is high enough at the edge, and not a cell further on.
assert.equal(past('up', 1.15, 0.4), undefined, 'no jump into land that goes on up over the top of it')
const ways = {}
for (const kind in lands) for (const floor of [0, 1]) for (let r = -4; r <= 15; r++) for (const k of [0, 0.1, 0.2, 0.4, 0.7, 1, 1.5, 3]) {
  const way = past(kind, r / 10, k, floor), n = ways[kind] ??= {none: 0, walk: 0, jump: 0}
  n[way === undefined ? 'none' : way === '' ? 'walk' : 'jump']++
}
for (const kind in ways) assert.ok(ways[kind].none && ways[kind].walk && ways[kind].jump, kind + ': some of each')
assert.equal(past('up', 0.9, 0.2), 'jump', 'land that rises a little takes no way out from anybody')
assert.equal(past('down', 1.1, 0.5), 'jump', 'nor land that falls')
// A step at the edge is one as walk.ts counts it, up and down.
for (const [rise, way] of [[0.349, ''], [0.351, 'jump'], [-0.349, ''], [-0.351, undefined]]) assert.equal(past('up', rise, 0), way, 'a step of ' + rise)
assert.equal(past('later', 0.3, 0.1), '')

// A floor at 8 whose door is at x = 0: a ramp from there down to 7, its foot, and the land past that some way under or over it.
const door = {in: 0, out: 0, low: 0}
for (const kind in lands) for (let r = -8; r <= 8; r++) for (const k of [0, 0.03, 0.1, 0.2, 0.4, 0.7]) {
  const rise = r / 20, inside = {x: -3, z: 0, y: 8}, land = {x: 3, z: 0, y: 0}, name = [kind, 'land', rise, 'over a ramp\'s foot at a grade of', k].join(' ')
  const columns = (x, z) => x > 0 || x < -5 ? undefined : {base: 7, spans: x ? [{lo: 6, hi: 8}] : [{lo: 6, hi: 7}, {lo: 7, hi: 8, ramp: {x, z, dx: -1, dz: 0}}]}
  columns.ground = (x, z) => 7 + rise + lands[kind](k, x, z)
  const g = {columns, solid: () => false}, back = walked(g, inside, land, 'out over ' + name), way = findPath(g, land, [inside])
  if (back !== undefined) door.out++
  if (!way) continue
  door.in++; if (rise < -0.05) door.low++
  assert.equal(back, '', 'in and never out again over ' + name)
}
assert.ok(door.in > 300 && door.low > 100, JSON.stringify(door))

// Footings of any heights and ramps with gaps between, on land of any lie: out of one of them, by the others and off and on the land.
let seed = 1
const random = () => {
  seed = seed + 0x6d2b79f5 | 0
  let t = Math.imul(seed ^ seed >>> 15, 1 | seed)
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
  return ((t ^ t >>> 14) >>> 0) / 4294967296
}
let gone = 0
for (let n = 0; n < 2500; n++) {
  const steep = random() * 1.4, off = n % 2 ? 0 : 0.5, gx = (random() - 0.5) * steep, gz = (random() - 0.5) * steep
  const corners = Array.from({length: 19}, () => Array.from({length: 19}, random)), at = new Map()
  for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) if (random() < 0.5 || !x && !z) {
    const high = [0, 0, 1, 1, 2][Math.floor(random() * 5)]
    const spans = high ? [{lo: 6, hi: 6 + high}] : []
    // Some of them go up, or down to the land, as the steps to a door do.
    if (high && random() < 0.4) {
      const [dx, dz] = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(random() * 4)]
      spans.splice(0, 1, ...high > 1 ? [{lo: 6, hi: 5 + high}] : [], {lo: 5 + high, hi: 6 + high, ramp: {x, z, dx, dz}})
    }
    at.set(x + ',' + z, {base: 6, spans})
  }
  const columns = (x, z) => at.get(x + ',' + z)
  columns.ground = (x, z) => {
    const i = Math.floor(x + off), j = Math.floor(z + off), u = x + off - i, v = z + off - j, c = (a, b) => corners[between(i + a + 9, 0, 18)][between(j + b + 9, 0, 18)]
    return 6.6 + gx * x + gz * z + steep * 0.7 * (u + v < 1 ? c(0, 0) + (c(1, 0) - c(0, 0)) * u + (c(0, 1) - c(0, 0)) * v
      : c(1, 1) + (c(0, 1) - c(1, 1)) * (1 - u) + (c(1, 0) - c(1, 1)) * (1 - v))
  }
  if (at.get('0,0').spans.some(s => s.ramp)) at.set('0,0', {base: 6, spans: []})
  const along = Math.round(random() * 4 - 2), goal = random() < 0.5 ? {x: 4, z: along, y: 0} : {x: along, z: -4, y: 0}
  if (walked({columns, solid: () => false}, {x: 0, z: 0, y: at.get('0,0').spans[0]?.hi ?? 6}, goal, 'site ' + n) !== undefined) gone++
}
assert.ok(gone > 2000, 'and most have a way: ' + gone)
console.log('PASS ways between a footing and the land around it')
