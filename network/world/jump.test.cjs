// Jumping and crouching: walk.ts move() over hand-built cube columns, and the
// real stepIntent reducer with in-memory tables (test-module.cjs).
// Usage: node network/world/jump.test.cjs MODULE_BUILD [CASES_OUT]
// CASES_OUT, if given, receives move cases the C# StaticVoidWalk.Move must
// match exactly (tools/world/WalkParity.cs).
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const out = process.argv[2]
const casesOut = process.argv[3]
const {api, client, walk} = require('./test-module.cjs')(out)
const {move, JUMP, DUCK, HOLD, SPENT, BODY, CROUCH, STEP, CROUCH_STEP, RADIUS, TICK_MICROS} = walk

const none = () => false
const cases = []
// A tower region from (-6,-6) to (12,6) on base `base`, with spans by cell.
function tower(base, spansAt) {
  return (x, z) => x >= -6 && x <= 12 && z >= -6 && z <= 6 ? {base, spans:spansAt(x, z)} : undefined
}
// Run ticks of [mx, mz, act] from a walker, recording a parity case.
// hands: whether the walker's hands are free to mantle (no drawn weapon), or
// a function of the tick for hands that change on the way.
function run(name, columns, start, inputs, solid = none, hands = true) {
  const free = typeof hands === 'function' ? hands : () => hands
  let was = free(0)
  const lines = ['case', 'hands ' + (was ? 1 : 0)]
  for (let x = -8; x <= 14; x++) for (let z = -8; z <= 8; z++) {
    if (solid(x, z)) lines.push('b ' + x + ' ' + z)
    const c = columns(x, z)
    if (!c) continue
    lines.push('col ' + x + ' ' + z + ' ' + c.base)
    for (const s of c.spans) lines.push('sp ' + x + ' ' + z + ' ' + s.lo + ' ' + s.hi)
  }
  let w = {...start}
  lines.push('w ' + w.x + ' ' + w.z + ' ' + w.y + ' ' + w.vy + ' ' + (w.crouch ? 1 : 0) + ' ' + (w.grip ?? 0))
  const path = []
  for (const [i, [mx, mz, act]] of inputs.entries()) {
    const now = free(i)
    if (now !== was) { lines.push('hands ' + (now ? 1 : 0)); was = now }
    w = move(w, mx, mz, act, solid, columns, now)
    lines.push('mv ' + mx + ' ' + mz + ' ' + act + ' ' + w.x + ' ' + w.z + ' ' + w.y + ' ' + w.vy + ' ' + (w.crouch ? 1 : 0) + ' ' + (w.grip ?? 0) + ' ' + (w.wallran ?? 0) + ' ' + (w.kick ?? 0) + ' ' + (w.ride ?? 0))
    path.push(w)
  }
  cases.push(lines.join('\n'))
  return path
}
const repeat = (n, input) => Array.from({length:n}, () => input)
const top = path => Math.max(...path.map(w => w.y))
const notes = []
const near = (a, b) => Math.abs(a - b) <= 1 / 512

// Open terrain: a jump rises 1.225 cells and lands back on the ground.
{
  const path = run('flat', () => undefined, {x:0, z:0, y:0, vy:0, crouch:false}, [[0, 0, JUMP], ...repeat(20, [0, 0, 0])])
  assert.equal(path[0].vy, 6.5)
  assert(near(top(path), 1.225), 'apex ' + top(path))
  const landed = path.findIndex((w, i) => i > 0 && w.vy === 0)
  assert.equal(path[landed].y, 0)
  assert.equal(landed, 13, 'lands on the 14th tick')
  // Holding jump on the ground again jumps again; a still input in the air is fine.
  const again = run('again', () => undefined, path[landed], [[0, 0, JUMP], [0, 0, JUMP]])
  assert.equal(again[1].vy, 5.5, 'a held jump in the air changes nothing')
  notes.push('apex 1.225, down on tick 14')
}
// Walking still works as before on a tower floor and the jump is the same.
{
  const flat = tower(2, () => [])
  const path = run('floor', flat, {x:0, z:0, y:2, vy:0, crouch:false}, [[1000, 0, 0], [0, 0, JUMP], ...repeat(14, [0, 0, 0])])
  assert.equal(path[0].x, walk.quantize(STEP))
  assert(near(top(path), 3.225))
  assert.equal(path.at(-1).y, 2)
}
// One cube: walking stops at its face, jumping toward it lands on top.
{
  const step = tower(0, x => x >= 2 ? [{lo:0, hi:1}] : [])
  const blocked = run('step-walk', step, {x:0, z:0, y:0, vy:0, crouch:false}, repeat(20, [1000, 0, 0]))
  assert(Math.abs(blocked.at(-1).x - (1.5 - RADIUS)) < 1 / 1024 && blocked.at(-1).y === 0, 'walks up to the cube')
  const up = run('step-jump', step, blocked.at(-1), [[1000, 0, JUMP], ...repeat(20, [1000, 0, 0])])
  assert(up.at(-1).x > 2 && up.at(-1).y === 1 && up.at(-1).vy === 0, 'jumps onto one cube: ' + JSON.stringify(up.at(-1)))
  // Two cubes: no jump gets on top or past the face.
  const wall = tower(0, x => x >= 2 ? [{lo:0, hi:2}] : [])
  const no = run('wall-jump', wall, blocked.at(-1), [[1000, 0, JUMP], ...repeat(20, [1000, 0, 0]), [1000, 0, JUMP], ...repeat(20, [1000, 0, 0])])
  assert(no.every(w => w.x <= 1.5 - RADIUS + 1 / 1024) && no.at(-1).y === 0, 'two cubes stay a wall')
  // Off the cube's far side: walking steps down one cube, falling all the way,
  // and stops over anything deeper; a jump goes down either.
  const low = tower(0, x => x <= 2 ? [{lo:0, hi:1}] : [])
  const off = run('ledge-walk', low, {x:1, z:0, y:1, vy:0, crouch:false}, repeat(20, [1000, 0, 0]))
  assert(off.at(-1).x > 3 && off.at(-1).y === 0 && off.at(-1).vy === 0, 'walks down one cube')
  assert(off.some(w => w.y > 0 && w.y < 1 && w.vy < 0), 'by falling')
  const ledge = tower(0, x => x <= 2 ? [{lo:0, hi:1.5}] : [])
  const edge = run('ledge-stop', ledge, {x:1, z:0, y:1.5, vy:0, crouch:false}, repeat(20, [1000, 0, 0]))
  assert(edge.at(-1).x < 2.5 + RADIUS && edge.at(-1).y === 1.5, 'walking stops at a deeper ledge')
  const down = run('ledge-jump', ledge, edge.at(-1), [[1000, 0, JUMP], ...repeat(30, [1000, 0, 0])])
  assert(down.at(-1).x > 3 && down.at(-1).y === 0 && down.at(-1).vy === 0, 'jumps down: ' + JSON.stringify(down.at(-1)))
  notes.push('one cube up and down, two no, down a ledge')
}
// A ceiling 2.4 over the floor: the head stops the rise and the walker falls.
{
  const low = tower(0, () => [{lo:2.4, hi:3.4}])
  const path = run('ceiling', low, {x:0, z:0, y:0, vy:0, crouch:false}, [[0, 0, JUMP], ...repeat(20, [0, 0, 0])])
  assert.equal(top(path), Math.floor((2.4 - BODY) * 4096) / 4096)
  assert(path.every(w => w.y + BODY <= 2.4))
  assert.equal(path.at(-1).y, 0)
  assert.equal(path.at(-1).vy, 0)
  notes.push('ceiling stops the head')
}
// A one-cube opening (a beam at 1 to 2 over cells 2 to 4): standing can't
// pass, crouching can at half speed and stays down under it, and standing
// up again waits for room.
{
  const beam = tower(0, x => x >= 2 && x <= 4 ? [{lo:1, hi:2}] : [])
  const stand = run('beam-stand', beam, {x:0, z:0, y:0, vy:0, crouch:false}, repeat(20, [1000, 0, 0]))
  assert(stand.at(-1).x <= 1.5 - RADIUS + 1 / 1024, 'standing stops at the beam')
  const duck = run('beam-duck', beam, stand.at(-1), repeat(30, [1000, 0, DUCK]))
  assert(duck.every(w => w.crouch))
  assert.equal(duck[1].x - duck[0].x, walk.quantize(CROUCH_STEP), 'half speed')
  assert(duck.at(-1).x > 3, 'crouched under the beam: ' + duck.at(-1).x)
  const rise = run('beam-rise', beam, duck.at(-1), [[0, 0, JUMP], ...repeat(3, [0, 0, 0]), ...repeat(30, [1000, 0, 0]), [0, 0, 0]])
  assert.equal(rise[0].vy, 0, 'no jump while crouched')
  assert(rise[3].crouch, 'stays crouched under the beam')
  assert(rise.at(-1).x > 5 && !rise.at(-1).crouch, 'stands once clear: ' + JSON.stringify(rise.at(-1)))
  assert(CROUCH < 1 && BODY > 1)
  notes.push('crouch under a one-cube beam')
}
// Jumping off a tower onto the terrain beside it lands on the ground.
{
  const raised = tower(3, () => [])
  const path = run('out', raised, {x:11, z:0, y:3, vy:0, crouch:false}, [[1000, 0, JUMP], ...repeat(24, [1000, 0, 0])])
  assert(path.at(-1).x > 12.5 && path.at(-1).y === 0 && path.at(-1).vy === 0, 'lands outside: ' + JSON.stringify(path.at(-1)))
  const back = run('in', raised, path.at(-1), [[-1000, 0, JUMP], ...repeat(24, [-1000, 0, 0])])
  assert(back.at(-1).x < 12.5 && back.at(-1).y === 3 && back.at(-1).vy === 0, 'and back in: ' + JSON.stringify(back.at(-1)))
}
// Solid cells (a creature, unloaded chunks) stay walls in the air.
{
  const path = run('solid', () => undefined, {x:0, z:0, y:0, vy:0, crouch:false},
    [[1000, 0, JUMP], ...repeat(20, [1000, 0, 0])], (x, z) => x === 1)
  assert(path.every(w => w.x <= 0.5 - RADIUS + 1 / 1024))
}
// Seeded wandering with jumps and crouches over stairs and beams: never
// inside a cube, always back on a surface.
{
  const mixed = tower(0, (x, z) => {
    if (x === 3 && z >= -1 && z <= 1) return [{lo:0, hi:1}]
    if (x === 5) return [{lo:1.1, hi:2.1}]
    if (x === 7 && z === 0) return [{lo:0, hi:2}]
    if (x >= 9 && z >= 2) return [{lo:0, hi:1}]
    return []
  })
  let rng = 99
  const next = () => (rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0) / 4294967296
  const inputs = []
  for (let i = 0; i < 120; i++) {
    const a = next() * 2 * Math.PI, act = next() < 0.15 ? JUMP : next() < 0.15 ? DUCK : 0
    for (let j = 0; j < 6; j++) inputs.push([Math.round(Math.sin(a) * 1000), Math.round(Math.cos(a) * 1000), j === 0 || act === DUCK ? act : 0])
  }
  const path = run('wander', mixed, {x:0, z:0, y:0, vy:0, crouch:false}, inputs)
  for (const w of path) {
    const h = w.crouch ? CROUCH : BODY
    for (let k = walk.cellOf(w.x - RADIUS + 1 / 1024); k <= walk.cellOf(w.x + RADIUS - 1 / 1024); k++)
      for (let j = walk.cellOf(w.z - RADIUS + 1 / 1024); j <= walk.cellOf(w.z + RADIUS - 1 / 1024); j++)
        for (const s of mixed(k, j)?.spans ?? [])
          assert(!(s.lo < w.y + h - 1e-9 && s.hi > w.y + walk.STEP_UP + 1e-9), 'inside a cube at ' + JSON.stringify(w))
  }
  assert(path.some(w => w.y >= 1), 'got on a cube')
  notes.push(path.length + ' wandering ticks')
}

// Mantling: in the air, holding jump (HOLD) while pushing into a wall pulls
// the walker up onto a ledge at most two cubes above its feet. With a jump's
// 1.225 that reaches three cubes and not four.
{
  const inside = (columns, w) => {
    const h = w.crouch ? CROUCH : BODY
    for (let k = walk.cellOf(w.x - RADIUS + 1 / 1024); k <= walk.cellOf(w.x + RADIUS - 1 / 1024); k++)
      for (let j = walk.cellOf(w.z - RADIUS + 1 / 1024); j <= walk.cellOf(w.z + RADIUS - 1 / 1024); j++)
        for (const s of columns(k, j)?.spans ?? [])
          if (s.lo < w.y + h - 1e-9 && s.hi > w.y + walk.STEP_UP + 1e-9) return true
    return false
  }
  const face = {x:1.5 - RADIUS, z:0, y:0, vy:0, crouch:false}
  const climbUp = [[1000, 0, JUMP | HOLD], ...repeat(40, [1000, 0, HOLD])]
  // A ledge with room to hang from it is caught on the way there, and takes a second press.
  const twice = [...climbUp, ...climbUp]
  const stays = (path, why) => assert(path.every(w => w.x <= 1.5 - RADIUS + 1 / 1024) && path.at(-1).y === 0 && path.at(-1).vy === 0, why + ': ' + JSON.stringify(path.at(-1)))
  // Three cubes: up and onto the top, standing, a smooth rise of whole ticks.
  const three = tower(0, x => x >= 2 ? [{lo:0, hi:3}] : [])
  const caught = run('mantle-3-held', three, face, climbUp).at(-1)
  assert(walk.hanging(caught.grip) && caught.y === 1 && caught.vy === 0, 'jump held through the catch only hangs: ' + JSON.stringify(caught))
  const up = run('mantle-3', three, face, twice)
  const on = up.at(-1)
  assert(on.y === 3 && on.vy === 0 && on.grip === 0 && on.x > 1.5, 'mantles three cubes: ' + JSON.stringify(on))
  assert(up.every(w => !inside(three, w)), 'never inside the wall')
  const rising = up.filter(w => w.grip >= 1 && w.grip <= 4)
  assert(rising.length > 0 && rising.every(w => w.grip === 1), 'mantles toward +x')
  for (let i = 1; i < up.length; i++) assert(Math.abs(up[i].y - up[i - 1].y) <= walk.JUMP_SPEED * 0.05 + 1 / 4096 && Math.abs(up[i].x - up[i - 1].x) <= STEP + 1 / 4096, 'a smooth sweep, no snap, at tick ' + i)
  // Two cubes, which no jump clears alone, mantle too.
  const two = tower(0, x => x >= 2 ? [{lo:0, hi:2}] : [])
  assert.equal(run('mantle-2', two, face, climbUp).at(-1).y, 2)
  // Four cubes stay out of reach.
  stays(run('mantle-4', tower(0, x => x >= 2 ? [{lo:0, hi:4}] : []), face, climbUp), 'four cubes are a wall')
  // Only on purpose: without HOLD the jump never gets on top. Falling back,
  // the hands catch the ledge and hang there (ledge.test.cjs).
  const offTop = (path, why) => assert(path.every(w => w.x <= 1.5 - RADIUS + 1 / 1024 && !inside(three, w)), why + ': ' + JSON.stringify(path.at(-1)))
  const noHold = run('mantle-no-hold', three, face, [[1000, 0, JUMP], ...repeat(40, [1000, 0, 0])])
  offTop(noHold, 'no mantle without holding jump')
  assert(walk.hanging(noHold.at(-1).grip) && noHold.at(-1).y === 1, 'it hangs instead: ' + JSON.stringify(noHold.at(-1)))
  // A drawn weapon keeps the hands busy.
  stays(run('mantle-hands', three, face, twice, none, false), 'no mantle with a weapon drawn')
  // The hands stay required the whole way: busy hands just after the mantle
  // starts let go, and the walker falls back down, spent until it lands.
  const starts = up.findIndex(w => w.grip === 1)
  const letGo = run('mantle-let-go', three, face, twice, none, i => i <= starts)
  assert.equal(letGo[starts + 1].grip, SPENT, 'busy hands let go of the ledge')
  stays(letGo, 'drawing mid-mantle drops the walker')
  assert(top(letGo) < 2, 'never on top: ' + top(letGo))
  // No room on top (a span over the ledge), or no room on the way up (a
  // ceiling over the walker under the body's reach), means no mantle: the
  // walker can only hang there and peek (ledge.test.cjs).
  const capped = tower(0, x => x >= 2 ? [{lo:0, hi:3}, {lo:4, hi:5}] : [])
  const roof = tower(0, x => x >= 2 ? [{lo:0, hi:3}] : x === 1 ? [{lo:4.2, hi:5}] : [])
  for (const [name, columns, why] of [['mantle-capped', capped, 'no mantle into a blocked top'], ['mantle-roof', roof, 'no mantle under a low roof']]) {
    const path = run(name, columns, face, twice)
    assert(path.every(w => w.x <= 1.5 - RADIUS + 1 / 1024 && !inside(columns, w) && w.grip === 0 || walk.hanging(w.grip)) && top(path) < 3, why + ': ' + JSON.stringify(path.at(-1)))
  }
  // Once on top, standing: holding jump toward the next wall does nothing
  // until a new jump.
  const terrace = tower(0, x => x >= 4 ? [{lo:0, hi:5}] : x >= 2 ? [{lo:0, hi:3}] : [])
  const first = run('mantle-terrace', terrace, face, [...twice, ...repeat(20, [1000, 0, HOLD])])
  assert(first.at(-1).y === 3 && first.at(-1).x <= 3.5 - RADIUS + 1 / 1024, 'stands at the next wall: ' + JSON.stringify(first.at(-1)))
  const second = run('mantle-again', terrace, first.at(-1), climbUp)
  assert.equal(second.at(-1).y, 5, 'a new jump mantles the next wall')
  // A spent mantle (one that couldn't finish) waits for a landing.
  const spent = run('mantle-spent', two, {x:1.5 - RADIUS, z:0, y:0.5, vy:2, crouch:false, grip:SPENT}, repeat(30, [1000, 0, HOLD]))
  stays(spent, 'spent until it lands')
  assert.equal(spent.at(-1).grip, 0)
  // From the terrain outside onto a tower's three-cube wall (its own base 1).
  const edge = tower(1, x => x === 12 ? [{lo:1, hi:4}] : [])
  const outside = run('mantle-in', edge, {x:12.5 + RADIUS + 1 / 4096, z:0, y:0, vy:0, crouch:false}, twice.map(([x, z, act]) => [-x, z, act]))
  assert(outside.at(-1).y === 4 && walk.cellOf(outside.at(-1).x) === 12 && outside.at(-1).vy === 0, 'onto the tower: ' + JSON.stringify(outside.at(-1)))
  notes.push('mantle three cubes yes, four no, only held, hands free the whole way, room on top and on the way, once per jump')
}
// Seeded wandering that jumps and holds jump among walls one to four cubes
// high: never inside a cube, and some walls get mantled.
{
  const walls = tower(0, (x, z) => {
    const h = ((x * 7 + z * 13) % 5 + 5) % 5
    return (x + z) % 3 === 0 && h > 0 ? [{lo:0, hi:h}] : []
  })
  let rng = 7
  const next = () => (rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0) / 4294967296
  const inputs = []
  for (let i = 0; i < 150; i++) {
    const a = next() * 2 * Math.PI, hold = next() < 0.6
    for (let j = 0; j < 8; j++) inputs.push([Math.round(Math.sin(a) * 1000), Math.round(Math.cos(a) * 1000), (j === 0 ? JUMP : 0) | (hold ? HOLD : 0)])
  }
  // Kept inside the tower: its edge to the open terrain is the climb tests' business.
  const fence = (x, z) => x < -5 || x > 11 || z < -5 || z > 5
  const path = run('wander-mantle', walls, {x:0.5, z:0.5, y:0, vy:0, crouch:false}, inputs, fence)
  for (const w of path) {
    for (let k = walk.cellOf(w.x - RADIUS + 1 / 1024); k <= walk.cellOf(w.x + RADIUS - 1 / 1024); k++)
      for (let j = walk.cellOf(w.z - RADIUS + 1 / 1024); j <= walk.cellOf(w.z + RADIUS - 1 / 1024); j++)
        for (const s of walls(k, j)?.spans ?? [])
          assert(!(s.lo < w.y + BODY - 1e-9 && s.hi > w.y + walk.STEP_UP + 1e-9), 'inside a cube at ' + JSON.stringify(w))
  }
  const mantles = path.filter((w, i) => w.grip >= 1 && w.grip <= 4 && !(path[i - 1]?.grip >= 1 && path[i - 1]?.grip <= 4)).length
  assert(mantles >= 3, 'mantled ' + mantles + ' times')
  notes.push(mantles + ' mantles in ' + path.length + ' wandering ticks')
}

// --- the stepIntent reducer --------------------------------------------------
{
  const a = client('A'), b = client('B')
  let clock = 1_000_000n
  const at = (ctx, micros) => ({...ctx, timestamp:{microsSinceUnixEpoch:micros}})
  api.joinRoom(at(a, clock), {roomId:'alpha', intent:'host'})
  api.joinRoom(at(b, clock), {roomId:'alpha', intent:'join'})
  const mine = ctx => api.motionInMyRoom(ctx).find(r => r.identity === ctx.sender)
  let sequence = 0
  const step = (ctx, mx, mz, act) => { clock += TICK_MICROS; return api.stepIntent(at(ctx, clock), {sequence:++sequence, mx, mz, act}) }
  assert.throws(() => api.stepIntent(at(a, clock), {sequence:1, mx:0, mz:0, act:128}), /Invalid walk/)
  assert.throws(() => api.stepIntent(at(a, clock), {sequence:1, mx:1001, mz:0, act:0}), /Invalid walk/)
  step(a, 0, 0, JUMP)
  assert.deepEqual([mine(a).y, mine(a).vy, mine(a).sequence], [walk.quantize(0.325), 6.5, 1])
  const seen = api.motionInMyRoom(b).find(r => r.identity === 'A')
  assert.deepEqual([seen.y, seen.vy, seen.crouch], [walk.quantize(0.325), 6.5, false], 'the other player sees the jump')
  for (let i = 0; i < 13; i++) step(a, 0, 0, 0)
  assert.deepEqual([mine(a).y, mine(a).vy], [0, 0])
  // Holding jump on the ground (act 4) is accepted and moves nothing.
  step(a, 0, 0, HOLD)
  assert.deepEqual([mine(a).y, mine(a).vy, mine(a).grip], [0, 0, 0])
  step(a, 0, 0, DUCK)
  assert.equal(mine(a).crouch, true)
  assert.equal(api.motionInMyRoom(b).find(r => r.identity === 'A').crouch, true, 'and the crouch')
  // walkIntent while crouched goes through move() and stands up.
  clock += TICK_MICROS
  api.walkIntent(at(a, clock), {sequence:++sequence, mx:1000, mz:0})
  assert.deepEqual([mine(a).crouch, mine(a).x], [false, walk.quantize(STEP)])
  api.leave(a); api.leave(b)
  notes.push('stepIntent jump, crouch and held jump shared')
}

if (casesOut) fs.writeFileSync(casesOut, cases.join('\n') + '\n')
console.log('PASS jump: ' + notes.join(', '))
