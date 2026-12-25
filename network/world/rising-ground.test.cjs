// Open land that rises under somebody in the air beside something built (walk.ts meets), where their height is a real
// one and no longer goes up with the land:
//   1. the two falls out of the world that were found: off a jump up a slope past a block, and out of a hole. They land;
//   2. any jump up, down or along a slope past a block, or out of a hole or off a wall into it, at every pace and either
//      way round: the feet are never under the land, nothing is passed through, and it ends standing on the ground;
//   3. a jump that still rises goes on rising, over the land it met; with no room over the land it stops short of it;
//   4. on level land and going down nothing is met, and nobody already under the land is lifted out of it.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/rising-ground.test.cjs [CASES_OUT]
// CASES_OUT, if given, receives cases the C# StaticVoidWalk must match exactly (tools/world/WalkParity.cs).
'use strict'
const assert = require('node:assert/strict')
const {move, run} = require('./leaps.test.cjs')

const JUMP = 1, DUCK = 2, HOLD = 4, SPRINT = 8, HANG_ON = 100, BODY = 1.8, casesOut = process.argv[2], cases = []
const between = (v, a, b) => Math.max(a, Math.min(b, v)), quantize = v => Math.round(v * 4096) / 4096
const cellOf = v => Math.floor(v + 0.5)
// Land at y, rising by gx along X between x = a and x = b, and by gz along Z everywhere.
const land = (y, gx, gz = 0, a = -HANG_ON, b = HANG_ON) => ({line: [y, gx, gz, a, b], at: (x, z) => y + gx * between(x, a, b) + gz * z})
// built: 'x,z' of a cell -> its column.
function site(ground, built) {
  const columns = (x, z) => built[x + ',' + z]
  columns.ground = ground.at
  return {ground, built, columns}
}
let landed = 0
// Ticks of [mx, mz, act] from a start, written down for the C# copy. pace: a sprint's step; legs: as a client asks for it (run).
function go(g, start, inputs, {pace = 0.3, legs = false, hands = true, record = true, under = false} = {}) {
  const lines = ['case', 'hands ' + (hands ? 1 : 0), 'sprint ' + pace, 'land ' + g.ground.line.join(' ')]
  for (const [cell, c] of Object.entries(g.built)) {
    const [x, z] = cell.split(',')
    lines.push(['col', x, z, c.base].join(' '))
    for (const s of c.spans) lines.push(['sp', x, z, s.lo, s.hi].join(' '))
  }
  let w = {y: 0, vy: 0, crouch: false, grip: 0, ...start}
  const row = w => [w.x, w.z, w.y, w.vy, w.crouch ? 1 : 0, w.grip ?? 0, w.wallran ?? 0, w.kick ?? 0, w.ride ?? 0]
  lines.push('w ' + row(w).join(' '))
  const track = [w]
  for (const [mx, mz, act = 0] of inputs) {
    const was = w, tick = (w, act, step, mx, mz) => move(w, mx, mz, act, () => false, g.columns, hands, step)
    w = legs ? run(w, mx, mz, act, {step: pace}, tick) : tick(w, act, pace, mx, mz)
    lines.push(legs ? ['ru', mx, mz, act, ...row(w), w.pace ?? 0, w.way ?? 0, w.feathered ?? 0, w.speed ?? 0, w.course ?? 0].join(' ') : ['mv', mx, mz, act, ...row(w), w.feathered ?? 0].join(' '))
    track.push(w)
    if (under || w.grip || was.grip || !w.vy && (!was.vy || legs)) continue
    const here = JSON.stringify({land: g.ground.line, start, tick: track.length - 1, was, w})
    if (g.columns(cellOf(w.x), cellOf(w.z))) continue
    assert.ok(w.y >= 0, 'under the land: ' + here)
    if (was.vy < 0 && w.vy === 0 && w.y === 0) landed++
  }
  if (record) cases.push(lines.join('\n'))
  return track
}
const ticks = (n, mx, mz, first = JUMP, act = 0) => Array.from({length: n}, (_, i) => [mx, mz, act | (i ? 0 : first)])
const rests = (w, name) => assert.ok(w.y === 0 && w.vy === 0, name + ' ends at ' + JSON.stringify(w))
const block = (base, lo, hi) => ({base, spans: [{lo, hi}]})
// A hole in a course of blocks at x = 0, z = 0, with open land past it at x > 0.
const hole = (base = 6, high = 4) => {
  const built = {'0,0': {base, spans: []}}
  for (const [x, z] of [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1]]) built[x + ',' + z] = block(base, base, base + high)
  return built
}

// 1. As they were found, and to the tick.
{
  const up = go(site(land(6, 0.3), {'0,1': block(6, 6, 7)}), {x: -2.2900390625, z: 0}, ticks(200, 1000, 0))
  assert.ok(up[13].y > 0 && up[13].vy < 0, 'still in the air over it')
  assert.deepEqual([up[14].x, up[14].y, up[14].vy], [0.50927734375, 0, 0], 'down on the slope as it comes up to the feet')
  rests(up[200], 'up a slope past a block')
  const out = go(site(land(7.07, 0.4, 0, 0, 1), hole()), {x: 0, z: 0, y: 6}, ticks(200, 1000, 0))
  assert.ok(out[7].y > 6 && out[7].vy > 0, 'over the edge, on the way up')
  assert.deepEqual([out[8].x, out[8].y, out[8].vy], [0.599853515625, 0, 0], 'out on the land')
  rests(out[200], 'out of a hole')
}
// 2. Everywhere round it, at every pace. The same turned a quarter, so that the land rises along the other axis too.
const turned = g => {
  const [y, gx, gz] = g.ground.line, built = {}
  for (const [cell, c] of Object.entries(g.built)) { const [x, z] = cell.split(','); built[z + ',' + x] = c }
  return site(land(y, gz, gx), built)
}
let jumps = 0
for (const slope of [0, 0.3, 0.6, 1.1, -0.3, -1.1]) for (const aside of [0, 0.4]) for (const near of [block(6, 6, 7), block(5, 5, 6.5), {base: 6, spans: [{lo: 6, hi: 6.3}, {lo: 8.6, hi: 9}]}]) {
  const g = site(land(6, slope, aside), {'0,1': near}), q = turned(g)
  for (let s = -3; s <= -0.55; s += 0.17) for (const [mx, mz] of [[1000, 0], [927, -375], [940, 340], [400, 0]]) for (const act of [0, SPRINT, HOLD, DUCK]) {
    const x = quantize(s), z = quantize(-0.31 * (jumps % 3) / 2), record = jumps++ % 29 === 0, legs = act === SPRINT && jumps % 2 === 0
    const how = {record, legs, pace: legs ? 0.6 : 0.3}
    for (const [g2, from, a, b] of [[g, {x, z}, mx, mz], [q, {x: z, z: x}, mz, mx]]) {
      const end = go(g2, from, ticks(60, a, b, JUMP, act), how).at(-1)
      if (!end.grip) rests({...end, y: g2.columns(cellOf(end.x), cellOf(end.z)) ? 0 : end.y}, 'past a block')
    }
  }
}
for (const slope of [0, 0.2, 0.4, 0.8, 1.1]) for (const rise of [0.2, 0.6, 0.9, 1.15]) for (const aside of [0, 0.3]) for (let wait = 0; wait < 6; wait++) for (const at of [-0.19, 0, 0.11, 0.19]) {
  const g = site(land(6 + rise - 0.2 * slope, slope, aside), hole()), x = quantize(at), record = jumps++ % 23 === 0
  const end = go(g, {x, z: 0, y: 6}, [...ticks(wait, 0, 0), ...ticks(80, 1000, 0, wait ? 0 : JUMP)], {record, hands: false}).at(-1)
  if (!g.columns(cellOf(end.x), cellOf(end.z))) rests(end, 'out of a hole')
}
for (const slope of [0.3, 0.8, 1.1]) for (const high of [6.5, 7, 9]) for (const [mx, mz] of [[1000, 0], [800, 600]]) for (let s = -0.4; s < 0.5; s += 0.11) {
  const end = go(site(land(6, slope), {'0,0': block(6, 6, high), '0,1': block(6, 6, high)}), {x: quantize(s), z: 0, y: high}, ticks(80, mx, mz), {record: jumps++ % 5 === 0}).at(-1)
  rests(end, 'off a wall into a hill')
}
assert.ok(landed > 1000, 'landings ' + landed)
// 3. Up a bank as steep as a wall: it is met on the way up, and the jump is as high over it as it had left to rise.
{
  const g = site(land(6, 6, 0, -0.4, 0.2), {'0,1': block(6, 6, 7)}), track = go(g, {x: -0.75, z: 0}, ticks(60, 1000, 0))
  const at = track.findIndex((w, i) => i && w.vy > 0 && w.y < track[i - 1].y && w.y === w.vy / 20)
  assert.ok(at > 0, 'met on the way up')
  assert.equal(track[at + 1].vy, track[at].vy - 1, 'and it goes on up')
  rests(track.at(-1), 'over the bank')
  // Under an overhang the land takes the room away: whoever is in the air stops where the body still fits.
  const over = {base: 6, spans: [{lo: 8.7, hi: 12}]}, low = site(land(6, 0.8, 0, -3, 3), {'1,1': over, '1,-1': over, '0,1': over})
  const clash = w => !low.columns(cellOf(w.x), cellOf(w.z)) && w.y + low.ground.at(w.x, w.z) + BODY > 8.7 + 2 / 4096 &&
    [[1, 1], [1, -1], [0, 1]].some(([x, z]) => Math.hypot(w.x - between(w.x, x - 0.5, x + 0.5), w.z - between(w.z, z - 0.5, z + 0.5)) < 0.3 - 2 / 4096)
  let stopped = 0
  for (let s = -2.5; s < 0.4; s += 0.07) for (const z of [-0.21, 0, 0.21]) for (const act of [0, SPRINT]) {
    const track = go(low, {x: quantize(s), z: quantize(z)}, ticks(40, 1000, 0, JUMP, act), {record: jumps++ % 7 === 0})
    for (let i = 1; i < track.length; i++) {
      const was = track[i - 1], w = track[i]
      if (i > 1 && !was.vy || clash(was)) continue
      assert.ok(!clash(w), 'its head in the overhang: ' + JSON.stringify({s, z, was, w}))
      if (w.x === was.x) stopped++
    }
  }
  assert.ok(stopped, 'and some are stopped by it')
}
// 4. Nothing to meet: on level land and downhill it is the jump it was, and whoever is below the land stays so.
{
  const flat = go(site(land(6, 0), {'0,1': block(6, 6, 7)}), {x: -2, z: 0}, ticks(30, 1000, 0)), bare = go(site(land(6, 0), {}), {x: -2, z: 0}, ticks(30, 1000, 0))
  assert.deepEqual(flat, bare)
  const under = go(site(land(6, 0.3), {'0,1': block(6, 6, 7)}), {x: -1, z: 0, y: -3, vy: -1}, ticks(10, 1000, 0, 0), {under: true})
  assert.ok(under.every((w, i) => !i || w.y < under[i - 1].y), 'nobody is lifted out of the ground')
}
if (casesOut) require('node:fs').writeFileSync(casesOut, cases.join('\n') + '\n')
console.log('PASS land that rises beside something built: ' + jumps + ' jumps, ' + landed + ' landings, ' + cases.length + ' cases for the C# copy')
