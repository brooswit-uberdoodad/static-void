// Open land that goes up beneath something that hangs over it (walk.ts bows). A body leans RADIUS over the cells beside
// it, and the land carries its head up as it goes:
//   1. the walk that was found, up a slope by a slab, whose head was in the slab to above its top: it stops where its
//      head still fits, on foot, at a run and at a jump;
//   2. at any slope, room, pace, height and way round, on foot or in the air, no head gets into what it wasn't in;
//   3. it isn't held there: it slides along, goes back down, and whoever is in something already walks out of it;
//   4. what was free stays so: level land, going down, room enough, and doors higher or lower than the land outside.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/low-overhang.test.cjs [CASES_OUT]
// CASES_OUT, if given, receives cases the C# StaticVoidWalk must match exactly (tools/world/WalkParity.cs).
'use strict'
const assert = require('node:assert/strict')
const {move, run} = require('./leaps.test.cjs')

const JUMP = 1, DUCK = 2, SPRINT = 8, RADIUS = 0.3, BODY = 1.8, LOW = 0.9, casesOut = process.argv[2], cases = []
const between = (v, a, b) => Math.max(a, Math.min(b, v)), quantize = v => Math.round(v * 4096) / 4096
const cellOf = v => Math.floor(v + 0.5)
// Land at 6 where x and z are 0, rising by gx along X and gz along Z; built: 'x,z' of a cell -> its column.
function site(gx, gz, built) {
  const columns = (x, z) => built[x + ',' + z]
  columns.ground = (x, z) => 6 + gx * x + gz * z
  return {gx, gz, built, columns}
}
const slab = (lo, base = 6) => ({base, spans: [{lo, hi: lo + 3}]})
// The same turned a quarter, so that the land rises along the other axis.
const turned = g => site(g.gz, g.gx, Object.fromEntries(Object.entries(g.built).map(([cell, c]) => [cell.split(',').reverse().join(','), c])))
// How far a head is up in what hangs beside whoever stands on open land there, or in the air over it. What is straight
// ahead with a floor to go in on, a step at most from the land outside, is a door, and isn't asked about here.
function into(g, w) {
  if (g.columns(cellOf(w.x), cellOf(w.z))) return 0
  const feet = g.columns.ground(w.x, w.z) + w.y, head = feet + (w.crouch ? LOW : BODY)
  let deep = 0
  for (const [cell, c] of Object.entries(g.built)) {
    const [x, z] = cell.split(',').map(Number)
    if (Math.max(Math.abs(w.x - x), Math.abs(w.z - z)) >= 0.5 + RADIUS - 2 / 1024) continue
    const height = w.crouch ? LOW : BODY, step = g.columns.ground(w.x, w.z) - c.base
    if ((x === cellOf(w.x) || z === cellOf(w.z)) && Math.abs(step) <= 0.35 && c.spans.every(s => s.lo - c.base >= height)) continue
    for (const s of c.spans) if (s.lo > feet && s.hi > feet) deep = Math.max(deep, head - s.lo)
  }
  return deep
}
// Ticks of [mx, mz, act] from a start, written down for the C# copy. pace: a sprint's step; legs: as a client asks for it (run).
function go(g, start, n, mx, mz, act = 0, {pace = 0.3, legs = false, record = true} = {}) {
  const lines = ['case', 'hands 1', 'sprint ' + pace, 'land ' + [6, g.gx, g.gz, -100, 100].join(' ')]
  for (const [cell, c] of Object.entries(g.built)) {
    lines.push('col ' + cell.replace(',', ' ') + ' ' + c.base)
    for (const s of c.spans) lines.push('sp ' + cell.replace(',', ' ') + ' ' + s.lo + ' ' + s.hi)
  }
  let w = {y: 0, vy: 0, crouch: false, grip: 0, ...start}
  const row = w => [w.x, w.z, w.y, w.vy, w.crouch ? 1 : 0, w.grip ?? 0, w.wallran ?? 0, w.kick ?? 0, w.ride ?? 0]
  lines.push('w ' + row(w).join(' '))
  const track = [w], tick = (w, act, step, mx, mz) => move(w, mx, mz, act, () => false, g.columns, true, step)
  for (let i = 0; i < n; i++) {
    w = legs ? run(w, mx, mz, act, {step: pace}, tick) : tick(w, act, pace, mx, mz)
    lines.push(legs ? ['ru', mx, mz, act, ...row(w), w.pace ?? 0, w.way ?? 0, w.feathered ?? 0, w.speed ?? 0, w.course ?? 0].join(' ') : ['mv', mx, mz, act, ...row(w), w.feathered ?? 0].join(' '))
    track.push(w)
  }
  if (record) cases.push(lines.join('\n'))
  return track
}
const clear = (g, track, what) => {
  for (const w of track) assert.ok(into(g, w) <= 1 / 1024, what + ': its head is ' + into(g, w).toFixed(3) + ' up in what hangs there: ' + JSON.stringify({land: [g.gx, g.gz], built: g.built, w}))
}

// 1. As it was found: it was 0.14 in at tick 19 and came out over the top.
{
  const g = site(0.8, 0, {'1,1': {base: 6, spans: [{lo: 8.7, hi: 12}]}}), from = {x: -2.5, z: 0.4501953125}
  const track = go(g, from, 40, 1000, 0)
  clear(g, track, 'on foot up a slope')
  assert.deepEqual([track[18].x, track[19].x, track[40].x], [1.09912109375, 1.09912109375, 1.09912109375], 'it stops where its head still fits')
  for (const [name, act, how] of [['at a jump', JUMP, {}], ['at a run', SPRINT, {legs: true, pace: 0.6}], ['at a running jump', JUMP | SPRINT, {legs: true, pace: 0.6}]]) {
    const track = go(g, from, 60, 1000, 0, act, how)
    clear(g, track, name)
    assert.ok(track.at(-1).x > 0.4 && track.at(-1).x < 1.2, name + ' it ends by the slab at ' + track.at(-1).x)
  }
}
// 2. Everywhere round it.
let walks = 0, stopped = 0
for (const slope of [0.1, 0.2, 0.4, 0.6, 0.8, 1]) for (const aside of [0, 0.3]) for (const room of [1.85, 2.1, 2.5, 3.1]) for (const cells of [[[1, 1]], [[1, 1], [2, 1], [3, 1]], [[1, 1], [1, -1]]]) for (const base of [6, 4]) {
  const g = site(slope, aside, Object.fromEntries(cells.map(([x, z]) => [x + ',' + z, slab(quantize(6 + slope * 0.2 + aside * 0.2 + room), base)])))
  for (const [mx, mz] of [[1000, 0], [990, 140], [400, 0], [700, 700]]) for (const act of [0, JUMP, DUCK, SPRINT, JUMP | SPRINT]) {
    const from = {x: quantize(-2.5 - 0.07 * (walks % 5)), z: quantize([0.45, 0.25, 0.21, 0, -0.25][walks % 5])}, legs = !!(act & SPRINT) && walks % 2 === 0, how = {record: walks % 13 === 0, legs, pace: legs ? 0.6 : 0.3}
    walks++
    // Over a floor it could go in on, for whoever walks; over a hole for all.
    if (into(g, {...from, y: 0}) || base === 6 && act & JUMP) continue
    for (const [g2, start, a, b] of [[g, from, mx, mz], [turned(g), {x: from.z, z: from.x}, mz, mx]]) {
      const track = go(g2, start, 45, a, b, act, how), free = track.findIndex(w => g2.columns(cellOf(w.x), cellOf(w.z)))
      // Up on top of it, or in under it, it is that column's to say.
      clear(g2, free < 0 ? track : track.slice(0, free), 'round it')
      const [w, was] = [track.at(-1), track.at(-9)]
      if (w.x === was.x && w.z === was.z) stopped++
    }
  }
}
assert.ok(stopped > 100, 'and some are stopped by it: ' + stopped)
// 3. It isn't held there.
{
  const g = site(0.8, 0, {'1,1': {base: 6, spans: [{lo: 8.7, hi: 12}]}}), at = go(g, {x: -2.5, z: 0.4501953125}, 40, 1000, 0).at(-1)
  assert.ok(go(g, at, 20, -1000, 0).at(-1).x < -2, 'back down')
  const round = go(g, at, 40, 900, -400)
  clear(g, round, 'round it')
  assert.ok(round.at(-1).x > 4, 'it slides along it and past: ' + round.at(-1).x)
  // Built over somebody, or saved with a head in it: out either way.
  for (const mx of [1000, -1000]) {
    const out = go(g, {x: 1.4, z: 0.4501953125}, 30, mx, 0).at(-1)
    assert.ok(mx > 0 ? out.x > 5 : out.x < -3, 'out of what it is in already: ' + out.x)
  }
}
// 4. What was free stays so, to the tick: as if nothing hung there.
{
  const same = (gx, lo, name) => {
    for (const act of [0, JUMP, SPRINT]) {
      const g = site(gx, 0, {'1,1': slab(lo)}), track = go(g, {x: -2, z: 0.25}, 25, 1000, 0, act)
      assert.ok(track.at(-1).x > 2.2, name + ' it goes by, to ' + track.at(-1).x)
      if (!(act & JUMP)) assert.deepEqual(track, go(site(gx, 0, {}), {x: -2, z: 0.25}, 25, 1000, 0, act, {record: false}), name)
    }
  }
  same(0, 7.9, 'on level land')
  same(-0.6, 8.2, 'going down')
  same(0.5, 9.2, 'with room enough')
  // A house with its floor at 6, a door 2 high and a wall round it: in from land lower or higher than the floor, and out again.
  for (const [rise, slope] of [[-0.3, 0], [0.3, 0], [0.25, 0.3], [-0.2, -0.3], [0.2, -0.2]]) for (const wide of [false, true]) for (const z of [0, 0.15]) {
    const built = {}
    for (let x = 2; x <= 4; x++) for (let j = -2; j <= 2; j++) built[x + ',' + j] = {base: 6, spans: x === 2 && !(j === 0 || wide && j === 1) ? [{lo: 6, hi: 9}] : [{lo: 8, hi: 9}]}
    // The land comes to the door at 6 + rise.
    const g = site(slope, 0, built)
    const door = {...g, columns: Object.assign((x, j) => g.columns(x, j), {ground: (x, j) => 6 + rise + slope * (x - 1.5)})}
    const inside = go(door, {x: -1, z}, 23, 1000, 0, 0, {record: false}).at(-1)
    assert.ok(inside.x > 3, 'in at the door: ' + JSON.stringify({rise, slope, wide, z, inside}))
    const outside = go(door, inside, 40, -1000, 0, 0, {record: false}).at(-1)
    assert.ok(outside.x < 0, 'and out: ' + JSON.stringify({rise, slope, wide, z, outside}))
  }
}
if (casesOut) require('node:fs').writeFileSync(casesOut, cases.join('\n') + '\n')
console.log('PASS land that goes up beneath something low: ' + 2 * walks + ' walks and jumps, ' + stopped + ' stopped, ' + cases.length + ' cases for the C# copy')
