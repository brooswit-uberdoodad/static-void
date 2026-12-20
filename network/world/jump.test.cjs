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
const {move, JUMP, DUCK, BODY, CROUCH, STEP, CROUCH_STEP, RADIUS, TICK_MICROS} = walk

const none = () => false
const cases = []
// A tower region from (-6,-6) to (12,6) on base `base`, with spans by cell.
function tower(base, spansAt) {
  return (x, z) => x >= -6 && x <= 12 && z >= -6 && z <= 6 ? {base, spans:spansAt(x, z)} : undefined
}
// Run ticks of [mx, mz, act] from a walker, recording a parity case.
function run(name, columns, start, inputs, solid = none) {
  const lines = ['case']
  for (let x = -8; x <= 14; x++) for (let z = -8; z <= 8; z++) {
    if (solid(x, z)) lines.push('b ' + x + ' ' + z)
    const c = columns(x, z)
    if (!c) continue
    lines.push('col ' + x + ' ' + z + ' ' + c.base)
    for (const s of c.spans) lines.push('sp ' + x + ' ' + z + ' ' + s.lo + ' ' + s.hi)
  }
  let w = {...start}
  lines.push('w ' + w.x + ' ' + w.z + ' ' + w.y + ' ' + w.vy + ' ' + (w.crouch ? 1 : 0))
  const path = []
  for (const [mx, mz, act] of inputs) {
    w = move(w, mx, mz, act, solid, columns)
    lines.push('mv ' + mx + ' ' + mz + ' ' + act + ' ' + w.x + ' ' + w.z + ' ' + w.y + ' ' + w.vy + ' ' + (w.crouch ? 1 : 0))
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
  // Off the cube's far side: walking won't step down a cube, a jump does.
  const ledge = tower(0, x => x <= 2 ? [{lo:0, hi:1}] : [])
  const edge = run('ledge-walk', ledge, {x:1, z:0, y:1, vy:0, crouch:false}, repeat(20, [1000, 0, 0]))
  assert(edge.at(-1).x < 2.5 && edge.at(-1).y === 1, 'walking stops at a ledge')
  const down = run('ledge-jump', ledge, edge.at(-1), [[1000, 0, JUMP], ...repeat(30, [1000, 0, 0])])
  assert(down.at(-1).x > 3 && down.at(-1).y === 0 && down.at(-1).vy === 0, 'jumps down: ' + JSON.stringify(down.at(-1)))
  notes.push('one cube yes, two no, down a ledge')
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
  assert.throws(() => api.stepIntent(at(a, clock), {sequence:1, mx:0, mz:0, act:4}), /Invalid walk/)
  assert.throws(() => api.stepIntent(at(a, clock), {sequence:1, mx:1001, mz:0, act:0}), /Invalid walk/)
  step(a, 0, 0, JUMP)
  assert.deepEqual([mine(a).y, mine(a).vy, mine(a).sequence], [walk.quantize(0.325), 6.5, 1])
  const seen = api.motionInMyRoom(b).find(r => r.identity === 'A')
  assert.deepEqual([seen.y, seen.vy, seen.crouch], [walk.quantize(0.325), 6.5, false], 'the other player sees the jump')
  for (let i = 0; i < 13; i++) step(a, 0, 0, 0)
  assert.deepEqual([mine(a).y, mine(a).vy], [0, 0])
  step(a, 0, 0, DUCK)
  assert.equal(mine(a).crouch, true)
  assert.equal(api.motionInMyRoom(b).find(r => r.identity === 'A').crouch, true, 'and the crouch')
  // walkIntent while crouched goes through move() and stands up.
  clock += TICK_MICROS
  api.walkIntent(at(a, clock), {sequence:++sequence, mx:1000, mz:0})
  assert.deepEqual([mine(a).crouch, mine(a).x], [false, walk.quantize(STEP)])
  api.leave(a); api.leave(b)
  notes.push('stepIntent jump and crouch shared')
}

if (casesOut) fs.writeFileSync(casesOut, cases.join('\n') + '\n')
console.log('PASS jump: ' + notes.join(', '))
