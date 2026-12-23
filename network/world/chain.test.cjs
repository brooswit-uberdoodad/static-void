// Hanging as a way of getting about (walk.ts DROPPED, SHIMMY_SPEED, AWAY), over
// hand-built blocks with walk.ts on its own:
//   1. ducking off a ledge catches the next one down, by whichever way it is met:
//      a fall, a slide down the wall, a wallrun, round the corner; never the one
//      just let go before the hands are under it, nor one as high beside it; and
//      a duck begun in the air passes them all;
//   2. a hang gives back what the ground does: wallrun and feather time and the
//      count of leaps, and nothing before the hands hold;
//   3. along a ledge, round outside and inside corners, all four ways about, as
//      far as there is something to hold and room for the body, and no further;
//   4. over a block a press leaps up, out or along by where it looks; from the
//      open edge of a floor forward; anywhere else it is no jump;
//   5. at random over ledges and walls nobody is ever inside a block, holds what
//      isn't there, or gets back a ledge it dropped from without passing it;
//   6. somebody else than a player who ends up on a ledge gets off it: up it if
//      that is where they are going, and otherwise down past every one below.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/chain.test.cjs [CASES_OUT]
// CASES_OUT, if given, receives cases the C# StaticVoidWalk must match exactly
// (tools/world/WalkParity.cs).
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const world = __dirname, casesOut = process.argv[2], notes = []
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'chain-'))
require('./stage.cjs').stage(out)
ts.createProgram([out + '/src/walk.ts', out + '/src/nav.ts'], {strict: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const walk = require(out + '/check/walk.js')
const {steer} = require(out + '/check/nav.js')
const {letGo, move, quantize, cellOf, hanging, climbing, clinging, dropping, leaping, rideOf, handsOn, JUMP, DUCK, HOLD, SPRINT, AWAY, PLUS, MINUS, STAY, SPENT, HANG, HANG_REACH, KEPT,
  LEFT, LEAP, SHIMMY_SPEED, HAND, BODY, CROUCH, RADIUS, STEP, STEP_UP, GRAVITY, TICK_SECONDS} = walk
const EDGE = 1 / 1024, FULL = 1000, N = 9, DIRS = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]], says = w => JSON.stringify(w)
const cases = [], none = () => false
const block = (lo, hi) => ({lo, hi}), repeat = (n, input) => Array.from({length: n}, () => input), end = track => track.at(-1)
const cubes = (spans, base = 0) => (x, z) => Math.abs(x) <= N && Math.abs(z) <= N ? {base, spans: spans(x, z)} : undefined

// Ticks of [mx, mz, act] recorded for the C# copy. hands: whether they are free, by tick.
function run(columns, start, inputs, {solid = none, hands = () => true, wallrun = 0, jump, feather = 0} = {}) {
  let was = hands(0)
  const lines = ['case', 'hands ' + (was ? 1 : 0)], rule = wallrun ? {ticks: wallrun, damper: 0.2, wall: () => 0, jump} : undefined
  if (rule) lines.push('wr ' + wallrun + ' 0.2')
  if (jump) lines.push(['wj', jump.up, jump.out, jump.push, jump.grace].join(' '))
  if (feather) lines.push('fe ' + feather)
  for (let x = -N - 1; x <= N + 1; x++) for (let z = -N - 1; z <= N + 1; z++) {
    if (solid(x, z)) lines.push('b ' + x + ' ' + z)
    const c = columns(x, z)
    if (!c) continue
    lines.push('col ' + x + ' ' + z + ' ' + c.base)
    for (const s of c.spans) lines.push('sp ' + [x, z, s.lo, s.hi].join(' ') + (s.climb ? ' ' + s.climb : ''))
  }
  let w = {y: 0, vy: 0, crouch: false, grip: 0, ...start}
  const row = w => [w.x, w.z, w.y, w.vy, w.crouch ? 1 : 0, w.grip ?? 0, w.wallran ?? 0, w.kick ?? 0, w.ride ?? 0].join(' '), used = w => feather ? ' ' + (w.feathered ?? 0) : ''
  lines.push('w ' + row(w) + ' 0 0' + (used(w) || ' 0'))
  const track = [w]
  inputs.forEach(([mx, mz, act = 0], i) => {
    const now = hands(i)
    if (now !== was) { lines.push('hands ' + (now ? 1 : 0)); was = now }
    w = move(w, mx, mz, act, solid, columns, now, 0, undefined, rule, feather); w = {...w, grip: w.grip ?? 0}
    lines.push('mv ' + [mx, mz, act].join(' ') + ' ' + row(w) + used(w)); track.push(w)
  })
  cases.push(lines.join('\n'))
  track.forEach((w, i) => sound(columns, w, track[i - 1], i, jump))
  return track
}
// Whether hands have room on a top at t in a cell.
const free = (c, t) => !c.spans.some(s => s.hi > t && s.lo < t + walk.HAND_ROOM)
// Where the hands of one that hangs are, over the edge of what it holds.
function hands(w) {
  const [dx, dz] = DIRS[handsOn(w.grip) - HANG], ex = w.x + dx * (RADIUS + 0.05), ez = w.z + dz * (RADIUS + 0.05)
  // On its way round a corner the hand behind is a twentieth of a cell past the end at most.
  return [-1, 1].flatMap(s => [HAND, HAND + 0.06].map(h => [ex + (dx ? 0 : s * h), ez + (dz ? 0 : s * h)]))
}
// Never inside anything, never further than a tick goes, and hanging only from what is there.
function sound(columns, w, was, i, jump) {
  const h = w.crouch ? CROUCH : BODY
  for (let k = cellOf(w.x - RADIUS + EDGE); k <= cellOf(w.x + RADIUS - EDGE); k++) for (let j = cellOf(w.z - RADIUS + EDGE); j <= cellOf(w.z + RADIUS - EDGE); j++)
    for (const s of columns(k, j)?.spans ?? []) assert.ok(!(s.lo < w.y + h - 1e-9 && s.hi > w.y + STEP_UP + 1e-9), `inside a block at tick ${i} ${says(w)}`)
  if (hanging(w.grip) && was) {
    assert.ok(hands(w).some(([x, z]) => { const c = columns(cellOf(x), cellOf(z)); return c && [c.base, ...c.spans.map(s => s.hi)].some(t => t > w.y && t <= w.y + HANG_REACH + EDGE && free(c, t)) }), `holds nothing at tick ${i} ${says([was, w])}`)
  }
  if (!was) return
  const most = Math.max(STEP, (jump?.out ?? LEAP.out) * TICK_SECONDS) + 1 / 2048
  assert.ok(Math.abs(w.x - was.x) <= most && Math.abs(w.z - was.z) <= most, `across too far at tick ${i} ${says([was, w])}`)
}
// What it caught on the way, as [way, height of the feet].
const catches = track => track.flatMap((w, i) => i && hanging(w.grip) && !hanging(track[i - 1].grip) ? [[handsOn(w.grip) - HANG, w.y]] : [])
const toward = (d, spans, base) => cubes((x, z) => x * DIRS[d][0] + z * DIRS[d][1] >= 1 ? spans : [], base)
const against = d => ({x: DIRS[d][0] * (0.5 - RADIUS), z: DIRS[d][1] * (0.5 - RADIUS)})
const into = (d, act = 0) => [DIRS[d][0] * FULL, DIRS[d][1] * FULL, act], other = d => d % 2 ? d + 1 : d - 1
const hung = (d, top, more = {}) => ({...against(d), y: top - HANG_REACH, vy: 0, crouch: false, grip: HANG + d, ...more})
const tap = [[0, 0, DUCK], [0, 0, 0]], key = act => [0, 0, act]

// 1. The next ledge down.
{
  const shelves = [block(0, 2), block(3, 4), block(5, 6), block(7, 8), block(9, 10)]
  for (let d = 1; d <= 4; d++) {
    const wall = toward(d, shelves)
    // A tap each: one after the other, all the way, then the floor.
    for (const push of [[0, 0], into(d), into(other(d) === d ? d : d <= 2 ? 3 : 1)]) {
      const down = run(wall, hung(d, 10), [...repeat(3, [key(DUCK), ...repeat(14, [push[0], push[1], 0])]).flat(), key(DUCK), ...repeat(20, key(0))])
      assert.deepEqual(catches(down), [[d, 6], [d, 4], [d, 2]], 'each in turn ' + says(catches(down)))
      assert.ok(end(down).y === 0 && end(down).vy === 0 && end(down).grip === 0, 'then down ' + says(end(down)))
    }
    // With the key held on: the next one, held by that same press, and only another lets go of it.
    const held = run(wall, hung(d, 10), repeat(40, key(DUCK)))
    assert.deepEqual(catches(held), [[d, 6]], 'the next and no more ' + says(catches(held))); assert.ok(end(held).grip === HANG + d + KEPT && !end(held).crouch, says(end(held)))
    const again = run(wall, end(held), [key(0), ...repeat(20, key(DUCK))]); assert.equal(again[1].grip, HANG + d); assert.deepEqual(catches(again), [[d, 4]])
    // Out of a pull too, and with the ledge above the one in the hands.
    const pulled = run(wall, hung(d, 8), [key(JUMP | HOLD), ...repeat(3, key(HOLD)), key(DUCK), ...repeat(20, key(0))]); assert.deepEqual(catches(pulled), [[d, 4]], says(catches(pulled)))
    // Begun in the air, a duck passes whatever comes.
    const past = run(wall, hung(d, 10), [key(DUCK), key(0), ...repeat(40, key(DUCK))]); assert.deepEqual(catches(past), []); assert.ok(end(past).y === 0)
    // So do full hands, and those are spent till it lands.
    const full = run(wall, hung(d, 10), repeat(40, key(0)), {hands: i => i !== 2}); assert.ok(!catches(full).length && full[3].grip === SPENT && end(full).y === 0)
    // Down the wall on a wallrun, which takes its time.
    const slid = run(wall, hung(d, 10), [[...into(d).slice(0, 2), SPRINT | DUCK], ...repeat(30, into(d, SPRINT))], {wallrun: 60}); assert.deepEqual(catches(slid), [[d, 6]])
  }
  // One ledge only: whatever it does, not that one again, until it has been under it and comes back over it.
  const lone = (d, under) => toward(d, under ? [block(0, 9), block(9, 10)] : [block(9, 10)])
  for (let d = 1; d <= 4; d++) for (const push of [[0, 0], into(d), into(other(d))]) for (const act of [0, HOLD, SPRINT, SPRINT | HOLD, DUCK]) for (const pull of [0, 3, 6]) {
    const track = run(lone(d, !pull), hung(d, 10), [...repeat(pull, key(HOLD)).map((k, i) => i ? k : key(JUMP | HOLD)), key(DUCK), ...repeat(60, [push[0], push[1], act])], {wallrun: 60, feather: 60})
    assert.ok(track.slice(pull + 1).every(w => !clinging(w.grip)), `that ledge again ${says([d, push, act, pull])}`); assert.equal(end(track).y < 10 - HANG_REACH, true)
  }
  // As high beside it, in a corner: not that one either, only a lower one.
  const corner = (low, lo = 0) => cubes((x, z) => x >= 1 ? [block(lo, 10)] : z >= 1 ? [block(lo, low)] : []), at = {...hung(1, 10), z: 0.5 - RADIUS}
  assert.deepEqual(catches(run(corner(10), at, [key(DUCK), ...repeat(40, key(0))])), [])
  assert.deepEqual(catches(run(corner(10, 9), at, [key(JUMP | HOLD), ...repeat(2, key(HOLD)), key(DUCK), ...repeat(40, key(0))])), [])
  assert.deepEqual(catches(run(corner(7), at, [key(DUCK), ...repeat(40, key(0))])), [[3, 5]])
  // Solid blocks on each other are one wall, with no ledges on its face.
  const stacked = toward(1, [block(0, 1), block(1, 2), block(2, 3), block(3, 4), block(4, 5)]); assert.deepEqual(catches(run(stacked, hung(1, 5), [key(DUCK), ...repeat(30, key(0))])), [])
  // Off climbing it is as before: spent.
  assert.equal(run(toward(1, [{lo: 0, hi: 9, climb: 15}]), {...against(1), y: 3, grip: walk.CLIMB + 1}, [key(DUCK)])[1].grip, SPENT)
  // Onto open ground outside, from blocks that stand on it.
  const outside = (x, z) => x <= 0 && Math.abs(z) <= N ? {base: 1, spans: x === 0 ? [block(1, 2), block(3, 4), block(5, 6)] : []} : undefined
  const off = run(outside, {x: 0.5 + RADIUS, z: 0, y: 3, grip: HANG + 2}, [...tap, ...repeat(30, key(0))]); assert.deepEqual(catches(off), [[2, 1]])
  notes.push('a tap a ledge all the way down, held on by that duck, never the one let go nor one beside it, past them all on a duck in the air')
}
// 2. What a hang gives back.
{
  const wall = toward(1, [block(0, 5), block(5.5, 6), block(7, 14)]), jump = {up: 7.5, out: 6, push: 6, grace: 3}
  const track = run(wall, {...against(1), y: 8, vy: -1, wallran: 37, feathered: 21, ride: 32}, [...repeat(3, into(1)), ...repeat(20, key(0))], {wallrun: 60, jump, feather: 60})
  const first = track.findIndex(w => hanging(w.grip)); assert.ok(first > 0, says(track))
  assert.ok(track.slice(0, first).every(w => w.wallran === 37 && w.feathered === 21 && rideOf(w).leaps === 1), 'nothing before'); assert.ok(track.slice(first).every(w => !w.wallran && !w.feathered && !rideOf(w).leaps && !w.kick), 'all of it with the hands on')
  // It doesn't stand: it is still in no state to crouch, and lands like any other.
  assert.ok(!end(run(wall, end(track), repeat(5, key(DUCK)))).crouch)
  // Climbing gives nothing back, as ever.
  const ladder = toward(1, [{lo: 0, hi: 9, climb: 15}]), up = run(ladder, {...against(1), y: 1, vy: -1, wallran: 37}, [...repeat(6, into(1, HOLD))], {wallrun: 60}); assert.ok(climbing(end(up).grip) && end(up).wallran === 37)
  // Leaping off again and again uses none, and is no higher for it.
  const tall = toward(1, [block(0, 6)]), bounce = run(tall, hung(1, 6), repeat(12, [[0, 0, JUMP], ...repeat(16, key(0))]).flat(), {wallrun: 60, jump, feather: 60})
  assert.ok(Math.max(...bounce.map(w => w.y)) < 4 + 1.3 && end(bounce).y === 4 && hanging(end(bounce).grip), says(end(bounce)))
  notes.push('wallrun, feather and leaps back on the catch')
}
// 3. Along it.
{
  const speed = SHIMMY_SPEED * TICK_SECONDS, high = 5
  // A quarter turn at a time: a scene, where it hangs, and what it pushes.
  const turn = ([x, z], n) => n ? turn([z, -x], n - 1) : [x || 0, z || 0], way = v => DIRS.findIndex(q => q[0] === v[0] && q[1] === v[1])
  const scene = (columns, n) => (x, z) => columns(...turn([x, z], (4 - n) % 4))
  for (let n = 0; n < 4; n++) for (const mirror of [1, -1]) {
    const T = v => turn([v[0], v[1] * mirror], n), W = (columns) => scene((x, z) => columns(x, z * mirror), n), from = (v, d, more) => { const [x, z] = T(v); return {x, z, y: high - HANG_REACH, vy: 0, crouch: false, grip: HANG + way(T(DIRS[d])), ...more} }
    const go = (v, act = 0) => [...T(v).map(m => m * FULL), act], is = (w, v, d, what) => { const [x, z] = T(v); assert.ok(Math.abs(w.x - x) < 1 / 200 && Math.abs(w.z - z) < 1 / 200 && w.y === high - HANG_REACH && w.vy === 0 && handsOn(w.grip) === HANG + way(T(DIRS[d])), `${what} ${says([n, mirror, w, T(v), d])}`) }
    const E = 0.5 - RADIUS, still = repeat(3, key(0))
    // Straight along a wall toward +x, z from 0: as fast as it says, and it stops when told.
    const wall = W(cubes(x => x >= 1 ? [block(0, high)] : []))
    const along = run(wall, from([E, 0], 1), [...repeat(20, go([0, 1])), ...still]); is(end(along), [E, 20 * speed], 1, 'along')
    assert.ok(along.slice(1, 21).every((w, i) => Math.abs(Math.hypot(w.x - along[i].x, w.z - along[i].z) - speed) < 1 / 1024), 'evenly')
    is(end(run(wall, from([E, 0], 1), repeat(20, go([0, 0.5])))), [E, 10 * speed], 1, 'half as fast for half the push')
    is(end(run(wall, from([E, 0], 1), repeat(20, go([1, 0])))), [E, 0], 1, 'into it: nowhere'); is(end(run(wall, from([E, 0], 1), repeat(20, go([-1, 0.2])))), [E, 0], 1, 'away from it: nowhere')
    // Not while it pulls up, nor on the way up or down.
    const up = run(W(cubes(x => x >= 1 ? [block(high - 1, high)] : [])), from([E, 0], 1), [go([0, 1], JUMP | HOLD), ...repeat(2, go([0, 1], HOLD)), go([0, 1])]); assert.ok(up[3].y > up[0].y && up.every(w => w.z === up[0].z && w.x === up[0].x))
    // Jump held on from the catch is no pull: along it goes.
    is(end(run(wall, from([E, 0], 1), [...repeat(20, go([0, 1], HOLD)), ...still])), [E, 20 * speed], 1, 'along with jump held')
    // Where the ledge ends for good, with nothing to go round to: both hands on it.
    const stub = W(cubes((x, z) => x >= 1 && z <= 1 ? [block(0, high)] : x >= 1 ? [block(0, 9)] : []))
    is(end(run(stub, from([E, 0], 1), repeat(40, go([0, 1])))), [E, 1.5 - HAND], 1, 'stops at the end')
    // One a step higher or lower is another ledge.
    for (const h of [high - 1, high + 1, high - 0.5]) is(end(run(W(cubes((x, z) => x >= 1 ? [block(0, z <= 1 ? high : h)] : z === 2 ? [block(0, 9)] : [])), from([E, 0], 1), repeat(40, go([0, 1])))), [E, 1.5 - RADIUS], 1, 'no further than ' + h)
    // Something over the ledge leaves the hands no room; a beam lower down leaves the body none.
    is(end(run(W(cubes((x, z) => x >= 1 ? z <= 1 ? [block(0, high)] : [block(0, high), block(high + 0.25, 9)] : [])), from([E, 0], 1), repeat(40, go([0, 1])))), [E, 1.5 - HAND], 1, 'nothing for the hands')
    is(end(run(W(cubes((x, z) => x >= 1 ? [block(0, high)] : x === 0 && z === 2 ? [block(3, 3.5)] : [])), from([E, 0], 1), repeat(40, go([0, 1])))), [E, 1.5 - RADIUS], 1, 'no room for the body')
    // A thin ledge that sticks out over nothing is as good.
    is(end(run(W(cubes(x => x >= 1 ? [block(high - 1, high)] : [])), from([E, 0], 1), repeat(20, go([0, 1])))), [E, 20 * speed], 1, 'a shelf')
    // Round a pillar, one cell and three wide, both ways: the push is along the side it is on, and it comes back to where it was.
    for (const r of [0, 1]) {
      const pillar = W(cubes((x, z) => Math.abs(x - 2) <= r && Math.abs(z) <= r ? [block(0, high)] : [])), out = r + 0.5 + RADIUS
      let w = from([2 - out, 0], 1); const start = w, sides = new Set(), inputs = []
      for (let i = 0; i < 400; i++) {
        const d = handsOn(w.grip) - HANG, q = turn(DIRS[d], 0), side = [-q[1] * mirror, q[0] * mirror]
        inputs.push([side[0] * FULL, side[1] * FULL, 0]); w = move(w, ...inputs.at(-1), none, pillar); sides.add(d); assert.ok(hanging(w.grip), says(w))
        if (sides.size === 4 && handsOn(w.grip) === handsOn(start.grip) && Math.abs(w.x - start.x) + Math.abs(w.z - start.z) < speed) break
      }
      assert.ok(inputs.length < 400 && sides.size === 4, 'all the way round ' + r + says(w)); run(pillar, start, inputs)
    }
    // An outside corner with nothing to hold on the other side, or no room there: it stops short with both hands on.
    const box = more => W(cubes((x, z) => x >= 1 && z <= 1 ? [block(0, high)] : more(x, z)))
    is(end(run(box(() => []), from([E, 0], 1), repeat(16, go([0, 1])))), [E, 1.5 + RADIUS].map((v, i) => i ? Math.min(v, 16 * speed) : v), 1, 'on the way round')
    const round = run(box(() => []), from([E, 0], 1), repeat(18, go([0, 1]))); is(end(round), [E, 1.5 + RADIUS], 4, 'round the corner: it holds the end of it')
    is(end(run(box(() => []), end(round), repeat(10, go([1, 0])))), [E + 10 * speed, 1.5 + RADIUS], 4, 'and on along that'); is(end(run(box(() => []), end(round), repeat(18, go([0, -1])))), [E, 1.5 + RADIUS], 4, 'pushed at it: stays')
    is(end(run(box(() => []), end(round), repeat(16, go([-1, 0])))), [E, 1.5 + RADIUS], 1, 'back to the corner'); is(end(run(box((x, z) => x >= 1 && z === 2 ? [block(0, 9)] : []), from([E, 0], 1), repeat(40, go([0, 1])))), [E, 1.5 - HAND], 1, 'a wall there: no way round')
    // An inside corner: onto the other wall, and off it again the way it came.
    const nook = W(cubes((x, z) => x >= 1 || z >= 2 ? [block(0, high)] : [])), inner = [E, 1.5 - RADIUS]
    const turned = run(nook, from([E, 0], 1), repeat(16, go([0, 1]))); is(end(turned), inner, 3, 'onto the next wall'); is(end(run(nook, end(turned), repeat(10, go([-1, 0])))), [E - 10 * speed, inner[1]], 3, 'along it')
    is(end(run(nook, end(turned), repeat(3, go([1, 0])))), inner, 1, 'and back onto the first')
    // The other wall is higher or lower: it stays on its own.
    for (const h of [high + 2, high - 1]) is(end(run(W(cubes((x, z) => z >= 2 ? [block(0, h)] : x >= 1 ? [block(0, high)] : [])), from([E, 0], 1), repeat(40, go([0, 1])))), inner, 1, 'its own ledge')
    // Pushed into the corner it settles rather than flicker between the two.
    const pressed = run(nook, from([E, 0], 1), repeat(40, go([0.7, 0.7]))).slice(-10); assert.equal(new Set(pressed.map(says)).size, 1, says(pressed.slice(-3)))
    // Blocked cells of the open map stop it as they do anybody.
    const fence = (x, z) => { const [a, b] = turn([x, z], (4 - n) % 4); return a === 0 && b * mirror === 2 }
    is(end(run(wall, from([E, 0], 1), repeat(40, go([0, 1])), {solid: fence})), [E, 1.5 - RADIUS], 1, 'a blocked cell')
    // Hands filled on the way let go; a duck drops it where it is.
    const busy = run(wall, from([E, 0], 1), repeat(10, go([0, 1])), {hands: i => i < 5}); assert.ok(busy[6].grip === SPENT && hanging(busy[5].grip))
    assert.ok(dropping(end(run(wall, from([E, 0], 1), [...repeat(5, go([0, 1])), go([0, 1], DUCK)])).grip))
    // Crouched under a low roof, it goes along as it is and stands up when it is out from under it.
    const eave = W(cubes((x, z) => x >= 1 ? [block(0, high)] : z <= 1 && x === 0 ? [block(high + 0.25, 9)] : [])), low = from([E, 0], 1, {crouch: true, grip: from([0, 0], 1).grip})
    assert.ok(end(run(eave, low, repeat(5, go([0, 1], DUCK)))).crouch); is(end(run(eave, low, repeat(20, go([0, 1], DUCK)))), [E, 20 * speed], 1, 'crouched along')
  }
  notes.push('along at 2 cells a second, round a pillar one and three wide and in and out of a corner, each way about')
}
// 4. Jumps from it.
{
  const high = 6, tall = d => toward(d, [block(0, high)])
  for (let d = 1; d <= 4; d++) for (const [bit, s] of [[PLUS, 1], [MINUS, -1]]) {
    const start = hung(d, high), side = DIRS[d][0] ? [0, s] : [s, 0], way = DIRS.findIndex(q => q[0] === side[0] && q[1] === side[1])
    for (const push of [[0, 0], into(d), into(other(d)), [-side[0] * FULL, -side[1] * FULL]]) {
      const track = run(tall(d), start, [[push[0], push[1], JUMP | bit], ...repeat(LEAP.push, [push[0], push[1], 0])]), first = track[1]
      assert.deepEqual([first.grip, leaping(first.kick), rideOf(first).leaps, first.vy], [0, way, 1, LEAP.up - GRAVITY * TICK_SECONDS], 'leaps along ' + says(first))
      for (let i = 1; i <= LEAP.push; i++) { const a = track[i - 1], b = track[i]; assert.ok(Math.abs((b.x - a.x) * side[0] + (b.z - a.z) * side[1] - LEAP.out * TICK_SECONDS) < 1 / 1024 && Math.abs(DIRS[d][0] ? b.x - a.x : b.z - a.z) < 1 / 1024, 'straight along ' + says([a, b])) }
      assert.ok(Math.max(...track.map(w => w.y)) > start.y + 1, 'and up')
    }
    // Along the same wall it comes down on the same ledge further on; the count starts over there.
    const on = run(tall(d), start, [[0, 0, JUMP | bit], ...repeat(25, key(0))]); assert.ok(end(on).y === start.y && end(on).grip === HANG + d && !rideOf(end(on)).leaps); const far = Math.abs(DIRS[d][0] ? end(on).z - start.z : end(on).x - start.x); assert.ok(far > 1.5, 'far ' + far)
    // Over a gap in it, onto the next.
    const gap = toward(d, [block(0, high)]), cut = (x, z) => { const at = (DIRS[d][0] ? z : x) * s; return at === 1 ? {base: 0, spans: []} : gap(x, z) }
    const over = run(cut, start, [[0, 0, JUMP | bit], ...repeat(25, key(0))]); assert.deepEqual(catches(over), [[d, high - HANG_REACH]]); assert.ok(Math.abs(DIRS[d][0] ? end(over).z : end(over).x) >= 1.5, says(end(over)))
    // Something close on that side, or somebody: no leap, and jump pulls up as ever.
    const shut = (x, z) => (DIRS[d][0] ? z : x) * s === 1 ? {base: 0, spans: [block(0, 9)]} : gap(x, z), near = {...start, ...(DIRS[d][0] ? {z: s * (0.5 - RADIUS)} : {x: s * (0.5 - RADIUS)})}
    const kept = run(shut, near, [[0, 0, JUMP | HOLD | bit], ...repeat(20, key(HOLD))]); assert.ok(kept.every(w => !rideOf(w).leaps) && end(kept).y === high, says(end(kept)))
    const stay = move(start, 0, 0, JUMP | HOLD | bit | STAY, none, tall(d)); assert.ok(hanging(stay.grip) && stay.vy > 0)
  }
  // Up: from what stands on something right under the block in its hands, or on the ground, and nothing else.
  const jumps = (spans, base = 0, act = JUMP) => { const w = run(toward(1, spans, base), hung(1, high), [key(act)])[1]; return !clinging(w.grip) && w.vy > 0 }
  assert.ok(jumps([block(0, high)]) && jumps([block(high - 2, high - 1), block(high - 1, high)]) && jumps([block(high - 1.5, high)]))
  assert.ok(!jumps([block(high - 1, high)]) && !jumps([block(0, high - 2), block(high - 1, high)]) && !jumps([block(high - 0.25, high)]), 'nothing to push off from')
  assert.ok(jumps([block(high - 3, high - 1), block(high - 1, high)])); assert.ok(jumps([block(high - 1, high), block(high - 0.25, high)]), 'a floor laid on a block'); assert.ok(!jumps([block(high - 2, high - 1), block(high - 0.25, high)]), 'nor one well over one')
  // A ceiling right over its head leaves no room for one: it hangs on.
  const roof = cubes(x => x >= 1 ? [block(0, high)] : x === 0 ? [block(high - HANG_REACH + BODY + 0.2, 9)] : []); assert.ok(hanging(move(hung(1, high), 0, 0, JUMP, none, roof).grip))
  // The open edge of a floor: forward under it, looking at it, on a press; looking any other way it pulls up.
  for (let d = 1; d <= 4; d++) for (const thick of [0.25, 0.5]) {
    const floor = toward(d, [block(high - thick, high)]), start = hung(d, high), q = DIRS[d]
    const track = run(floor, start, [key(JUMP), ...repeat(30, key(0))]), first = track[1]
    assert.deepEqual([first.grip, leaping(first.kick), rideOf(first).leaps], [0, d, 1], 'forward ' + says(first)); assert.ok(first.vy < 0 && first.y <= start.y && start.y - first.y <= STEP_UP + 0.06, says(first))
    assert.ok((end(track).x - start.x) * q[0] + (end(track).z - start.z) * q[1] > 1.2 && end(track).y === 0 && !catches(track).length, 'in under it ' + says(end(track)))
    for (const bit of [AWAY, PLUS, MINUS]) { const up = run(floor, start, [key(JUMP | HOLD | bit), ...repeat(20, key(HOLD))]); assert.ok(up.every(w => !rideOf(w).leaps) && end(up).y === high) }
    const held = run(floor, start, repeat(20, key(HOLD))); assert.ok(held.every(w => !rideOf(w).leaps && w.y === start.y && w.grip === start.grip), 'held on from before, it hangs')
    // Anything ahead under it or right over it, and it isn't open.
    for (const more of [block(high - 2, high - 1), block(high + 0.9, high + 2)]) { const w = run(toward(d, [block(high - thick, high), more].sort((a, b) => a.lo - b.lo)), start, [key(JUMP)])[1]; assert.ok(!leaping(w.kick), says([more, w])) }
  }
  // A whole cube over nothing is no floor's edge.
  assert.ok(hanging(move(hung(1, high), 0, 0, JUMP, none, toward(1, [block(high - 1, high)])).grip));
  notes.push('up, out and along over a block, forward from an open floor, else none')
}
// 5. At random.
{
  let seed = 11, drops = 0, chains = 0, turns = 0, moved = 0, leaps = 0
  const random = () => (seed = Math.imul(seed, 1103515245) + 12345 & 0x7fffffff) / 0x7fffffff
  const kinds = [[], [], [], [], [block(0, 2), block(3, 4), block(5, 6), block(7, 8)], [block(0, 3)], [block(0, 6)], [block(2, 3), block(4, 5), block(6, 7)], [block(0, 2), block(4.75, 5), block(6, 7)], [block(0, 1), block(1, 2), block(2, 3), block(3, 4), block(4, 5)], [block(2.75, 3)], [{lo: 0, hi: 6, climb: 15}]]
  for (let n = 0; n < 48; n++) {
    const heights = new Map([[1010, []]]), columns = cubes((x, z) => { const k = Math.floor((x + 20) / 2) * 100 + Math.floor((z + 20) / 2); if (!heights.has(k)) heights.set(k, kinds[Math.floor(random() * kinds.length)]); return heights.get(k) })
    const fence = (x, z) => Math.abs(x) >= 8 || Math.abs(z) >= 8, inputs = [], jump = {up: 7.5, out: 6, push: 6, grace: 3}
    while (inputs.length < 400) {
      const a = Math.floor(random() * 8) * Math.PI / 4 + (random() < 0.3 ? random() : 0), m = [Math.round(FULL * Math.sin(a)), Math.round(FULL * Math.cos(a))], look = [0, 0, AWAY, PLUS, MINUS][Math.floor(random() * 5)], p = random()
      const steady = (p < 0.5 ? HOLD : 0) | (random() < 0.3 ? SPRINT : 0)
      inputs.push([...m, JUMP | steady | look], ...repeat(4 + Math.floor(random() * 16), [...m, steady]))
      if (random() < 0.4) inputs.push(...repeat(1 + Math.floor(random() * 4), [...m, DUCK]), ...repeat(Math.floor(random() * 20), [...m, 0]))
      if (random() < 0.5) inputs.push(...repeat(Math.floor(random() * 25), [...m, 0]))
    }
    const track = run(columns, {x: 0, z: 0}, inputs, {solid: fence, wallrun: n % 3 ? 60 : 0, jump: n % 3 === 2 ? jump : undefined, feather: n % 2 ? 40 : 0})
    let rest
    track.forEach((w, i) => {
      const p = track[i - 1]; if (!p) return
      if (hanging(p.grip) && dropping(w.grip)) { drops++; rest = {y: p.y, d: handsOn(p.grip) - HANG} }
      if (hanging(w.grip) && !hanging(p.grip)) { if (rest) { assert.ok(w.y < rest.y, 'the one it let go ' + says([rest, p, w])); chains++ } }
      if (w.vy > 0 || w.vy === 0 || w.kick) rest = undefined
      if (hanging(w.grip) && hanging(p.grip) && w.y === p.y) { if (w.x !== p.x || w.z !== p.z) moved++; if (handsOn(w.grip) !== handsOn(p.grip)) turns++ }
      if (hanging(p.grip) && rideOf(w).leaps) leaps++
      if (hanging(w.grip)) assert.ok(!w.wallran && !w.feathered && !rideOf(w).leaps)
      if (p.grip === SPENT && p.vy !== 0) assert.ok(!clinging(w.grip), 'spent hands ' + says([p, w]))
    })
  }
  assert.ok(drops > 40 && chains > 5 && turns > 5 && moved > 200 && leaps > 10, 'saw them all: ' + [drops, chains, turns, moved, leaps])
  notes.push(`${drops} drops, ${chains} caught lower, ${moved} ticks along, ${turns} corners and ${leaps} leaps at random`)
}
{ // Three ledges over each other, and somebody left hanging from the top one.
  const columns = cubes(x => x === 1 ? [block(0, 1), block(1, 3), block(3, 5), block(5, 7)].map(({hi}) => block(hi - .25, hi)) : [])
  const wall = cubes(x => x >= 1 ? [block(2.75, 3), block(4.75, 5), block(6.75, 7)] : [])
  for (const [name, columns_] of [['floors', wall], ['shelves', columns]]) for (const from of [HANG + 1, HANG + 1 + KEPT, HANG + 1 + LEFT]) {
    const start = {x: 0.2, z: 0, y: 7 - HANG_REACH, vy: 0, crouch: from === HANG + 1 + LEFT, grip: from}
    let down = start, went = start, n = 0, caught = 0
    for (; (down.vy || down.grip) && n < 200; n++) { const was = down; down = move(down, 0, 0, letGo(down), none, columns_, true); if (hanging(down.grip) && !hanging(was.grip)) caught++ }
    assert.ok(down.y === 0 && !down.vy && caught === 2, name + ': down past the two below: ' + says([down, caught, n]))
    // The same told where to go: down on a drop, down on foot, and up.
    for (const [move_, to] of [['drop', {x: -1, z: 0, y: 0}], ['walk', {x: -1, z: 0, y: 0}], ['walk', {x: 2, z: 0, y: 7}]]) {
      if (name === 'shelves' && to.y) continue
      went = start; let at = 0
      const way = [{...to, move: move_}]
      for (n = 0; n < 300 && at < way.length; n++) { const s = steer(went, way, at); at = s.at; if (at < way.length) went = move(went, s.mx, s.mz, s.act, none, columns_, true) }
      assert.ok(at === 1 && went.y === to.y, name + ': ' + move_ + ' to ' + says(to) + ' ends at ' + says(went))
    }
  }
  notes.push('and nobody is left hanging')
}
if (casesOut) fs.writeFileSync(casesOut, cases.join('\n') + '\n')
fs.rmSync(out, {recursive: true, force: true})
console.log('PASS chain: ' + notes.join('; '))
