// Continuous walking: the real walkIntent reducer and motion_in_my_room view
// with in-memory tables (test-module.cjs), and walk.ts on its own.
// Usage: node network/world/walk.test.cjs MODULE_BUILD [FIXTURE_OUT]
// FIXTURE_OUT, if given, receives slide cases the C# StaticVoidWalk must match
// exactly (tools/world/WalkParity.cs).
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const out = process.argv[2]
const {api, client, db, survey, walk} = require('./test-module.cjs')(out)
const {slide, cellOf, held, STEP, RADIUS, TICK_MICROS, BUDGET_MICROS} = walk

// --- walk.ts alone ----------------------------------------------------------
const none = () => false
const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e
assert.deepEqual(slide(0, 0, 0, 0, none), {x:0, z:0})
const q = walk.quantize
assert.deepEqual(slide(0, 0, 1000, 0, none), {x:q(STEP), z:0})
assert.deepEqual(slide(0, 0, -1000, 0, none), {x:q(-STEP), z:0})
// Half input walks at half speed; longer input is normalized.
assert(near(slide(0, 0, 500, 0, none).x, STEP / 2, 1 / 4096))
const diagonal = slide(0, 0, 1000, 1000, none)
assert(near(Math.hypot(diagonal.x, diagonal.z), STEP, 1 / 2048), 'diagonals are no faster')
assert.equal(diagonal.x, diagonal.z)
assert.equal(cellOf(0.49), 0); assert.equal(cellOf(0.5), 1); assert.equal(cellOf(-0.5), 0); assert.equal(cellOf(-0.51), -1)
// A wall at cell 1: the walker's edge stops at its face, x = 0.5 - RADIUS.
const wall = (x, z) => x === 1
let p = {x:0, z:0}
for (let i = 0; i < 20; i++) p = slide(p.x, p.z, 1000, 0, wall)
assert(near(p.x, 0.5 - RADIUS, 1 / 4096) && p.x + RADIUS <= 0.5 + 1 / 4096, 'stops at the wall face: ' + p.x)
// Pushing into it again never gets through, and a diagonal slides along it.
for (let i = 0; i < 50; i++) p = slide(p.x, p.z, 1000, 300, wall)
assert(p.x + RADIUS <= 0.5 + 1 / 4096 && p.z > 2, 'slides along the wall: ' + JSON.stringify(p))
// Walking away and back stops at the same face.
for (let i = 0; i < 5; i++) p = slide(p.x, p.z, -1000, 0, wall)
for (let i = 0; i < 10; i++) p = slide(p.x, p.z, 1000, 0, wall)
assert(near(p.x, 0.5 - RADIUS, 1 / 4096))
// A one-cell gap between two walls lets the walker through (0.6 < 1 cell).
const gap = (x, z) => z === 3 && x !== 0
p = {x:0, z:0}
for (let i = 0; i < 40; i++) p = slide(p.x, p.z, 0, 1000, gap)
assert(p.z > 4, 'walks through a one-cell gap')
// Corners: never ends a tick overlapping a solid cell, from any start, any input.
let seed = 7
const rand = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32
const cases = []
for (let n = 0; n < 400; n++) {
  const blocks = new Set()
  for (let i = 0; i < 12; i++) blocks.add(Math.floor(rand() * 9 - 4) + ',' + Math.floor(rand() * 9 - 4))
  blocks.delete('0,0')
  const solid = (x, z) => blocks.has(x + ',' + z)
  let q = {x:walk.quantize(rand() * 0.4 - 0.2), z:walk.quantize(rand() * 0.4 - 0.2)}
  const start = [q.x, q.z]
  const inputs = [], path = []
  for (let t = 0; t < 30; t++) {
    const a = rand() * 2 * Math.PI, full = rand() < 0.8
    const mx = Math.round(Math.sin(a) * (full ? 1000 : 600)), mz = Math.round(Math.cos(a) * (full ? 1000 : 600))
    q = slide(q.x, q.z, mx, mz, solid)
    inputs.push([mx, mz]); path.push([q.x, q.z])
    for (let i = cellOf(q.x - RADIUS + 1 / 1024); i <= cellOf(q.x + RADIUS - 1 / 1024); i++)
      for (let j = cellOf(q.z - RADIUS + 1 / 1024); j <= cellOf(q.z + RADIUS - 1 / 1024); j++)
        assert(!solid(i, j), `case ${n} tick ${t} overlaps ${i},${j}: ${JSON.stringify(q)}`)
  }
  if (cases.length < 60) cases.push({blocks:[...blocks].map(k => k.split(',').map(Number)), start, inputs, path})
}
// Hold until loaded: only chunks within reach of a cell decide it, a missing
// one holds, a marking one blocks.
{
  const loaded = new Map([['0,0', new Set()], ['-1,0', new Set(['-1,5'])]])
  const chunk = (cx, cz) => loaded.get(cx + ',' + cz)
  assert.equal(held(5, 5, 2, 32, chunk), false, 'deep inside a loaded chunk')
  assert.equal(held(1, 5, 2, 32, chunk), false, 'near a loaded neighbour')
  assert.equal(held(-1, 5, 2, 32, chunk), true, 'marked by its chunk')
  assert.equal(held(-1, 6, 2, 32, chunk), false, 'open beside the mark')
  assert.equal(held(5, 31, 2, 32, chunk), true, 'within reach of a chunk not loaded (0,1)')
  assert.equal(held(5, 29, 2, 32, chunk), false, 'out of reach of it')
  assert.equal(held(5, 31, 0, 32, chunk), false, 'reach 0: own chunk only')
  assert.equal(held(40, 5, 2, 32, chunk), true, 'own chunk not loaded')
  assert(survey.reach >= 0 && Number.isInteger(survey.reach), 'catalog reach ' + survey.reach)
}
// Held cases for the C# StaticVoidWalk.Held: random loaded chunks and marks.
const heldCases = []
for (let n = 0; n < 40; n++) {
  const reach = n % 4, chunks = new Map()
  for (let cx = -2; cx <= 1; cx++) for (let cz = -2; cz <= 1; cz++) if (rand() < 0.8) {
    const set = new Set()
    for (let i = 0; i < 6; i++) set.add(Math.floor(rand() * 128 - 64) + ',' + Math.floor(rand() * 128 - 64))
    chunks.set(cx + ',' + cz, set)
  }
  const queries = []
  for (let i = 0; i < 50; i++) {
    const x = Math.floor(rand() * 128 - 64), z = Math.floor(rand() * 128 - 64)
    queries.push([x, z, held(x, z, reach, 32, (cx, cz) => chunks.get(cx + ',' + cz)) ? 1 : 0])
  }
  heldCases.push({reach, chunks, queries})
}
// Plain lines, so the C# check needs no JSON reader: "case", then "b X Z"
// for each solid cell, "s X Z" for the start and "i MX MZ X Z" for each
// input and where it ends.
if (process.argv[3]) fs.writeFileSync(process.argv[3], cases.map(c => ['case', ...c.blocks.map(b => 'b ' + b.join(' ')),
  's ' + c.start.join(' '), ...c.inputs.map((m, i) => 'i ' + m.join(' ') + ' ' + c.path[i].join(' '))].join('\n'))
  // "held REACH", then "c CX CZ" for each loaded chunk, "m CX CZ X Z" for each
  // cell it marks, and "q X Z HELD" for each question and walk.ts's answer.
  .concat(heldCases.map(h => ['held ' + h.reach, ...[...h.chunks].flatMap(([k, set]) =>
    ['c ' + k.replace(',', ' '), ...[...set].map(cell => 'm ' + k.replace(',', ' ') + ' ' + cell.replace(',', ' '))]),
    ...h.queries.map(q => 'q ' + q.join(' '))].join('\n'))).join('\n') + '\n')

// --- the reducer -----------------------------------------------------------
const a = client('A'), b = client('B')
const at = (ctx, micros) => { ctx.timestamp.microsSinceUnixEpoch = micros; return ctx }
let clock = 1_000_000n
const tick = (ctx, sequence, mx, mz) => { clock += TICK_MICROS; return api.walkIntent(at(ctx, clock), {sequence, mx, mz}) }
const motion = ctx => api.motionInMyRoom(ctx)
const mine = ctx => motion(ctx).find(r => r.identity === ctx.sender)
const cell = ctx => { const r = db.player.identity.find(ctx.sender); return {x:r.x, z:r.z} }

api.joinRoom(at(a, clock), {roomId:'alpha', intent:'host'})
api.joinRoom(at(b, clock), {roomId:'alpha', intent:'join'})
assert.deepEqual(mine(a), {identity:'A', roomId:'alpha', x:0, z:0, sequence:0, jump:0, y:0, vy:0, crouch:false, grip:0})
assert.equal(motion(b).length, 2, 'both players see both rows')

// B stands well out of A's way.
for (const t of [db.explorer, db.player, db.motion]) t.identity.update({...t.identity.find('B'), x:3, z:6})

// Inputs must come from the bound connection, be whole numbers, within scale.
assert.throws(() => api.walkIntent(client('A'), {sequence:1, mx:1000, mz:0}))
assert.throws(() => tick(a, 1, 1001, 0))
assert.throws(() => tick(a, 1, 0, 0))
assert.throws(() => tick(a, 1, 0.5, 0))

// Stop mid-tile: two ticks east leave A between cells, still on cell 0.
tick(a, 1, 1000, 0); tick(a, 2, 1000, 0)
assert.deepEqual([mine(a).x, mine(a).z, mine(a).sequence], [slide(q(STEP), 0, 1000, 0, none).x, 0, 2])
assert(near(mine(a).x, 2 * STEP, 1e-3))
assert.deepEqual(cell(a), {x:0, z:0})
// B sees the same sub-cell position.
assert.deepEqual(motion(b).find(r => r.identity === 'A'), mine(a))
// An old or repeated input is ignored.
tick(a, 2, 1000, 0)
assert(near(mine(a).x, 2 * STEP, 1e-3))
// A third tick puts A past the cell edge (0.6): player and explorer follow.
tick(a, 3, 1000, 0)
assert.deepEqual(cell(a), {x:1, z:0})
assert.equal(db.explorer.identity.find('A').x, 1)
// Back to the origin, then diagonally: same speed as straight.
for (let s = 4; s <= 6; s++) tick(a, s, -1000, 0)
assert(near(mine(a).x, 0, 1e-3))
tick(a, 7, 1000, -1000)
const from = {x:mine(a).x, z:mine(a).z - 0}
tick(a, 8, -1000, 1000)
assert(near(mine(a).x, from.x - 0.1414, 2e-3) && near(mine(a).z, from.z + 0.1414, 2e-3), 'diagonal step ' + JSON.stringify(mine(a)))

// The time budget: a burst over the budget is consumed but doesn't move.
const burst = Number(BUDGET_MICROS / TICK_MICROS)
clock += 10_000_000n
let sequence = 8
const start = mine(a).z
for (let i = 0; i < burst + 3; i++) api.walkIntent(at(a, clock), {sequence:++sequence, mx:0, mz:1000})
assert(near(mine(a).z - start, burst * STEP, 1e-2), 'moved ' + (mine(a).z - start))
assert.equal(mine(a).sequence, sequence, 'refused inputs are consumed')
for (let s = 0; s < burst; s++) tick(a, ++sequence, 0, -1000)
assert(near(mine(a).z, start, 1e-2))

// A wall: put B beside a solid cell from the start window and walk into it.
for (const t of [db.explorer, db.player, db.motion]) t.identity.update({...t.identity.find('B'), x:0, z:0})
const tiles = api.myChunks(b).flatMap(row => JSON.parse(row.payload).tiles)
const solidCell = (x, z) => api.myChunks(b).some(row => survey.solidCells(row.payload).has(x + ',' + z))
let target
for (const t of tiles) for (let x = t.x - 8; x <= t.x + 8 && !target; x++) {
  // Approach from the west along row t.z: three free cells, each free on both sides.
  if (!solidCell(x, t.z) && Math.abs(x) < 20 && Math.abs(t.z) < 20 && solidCell(x + 3, t.z) &&
      [0, 1, 2].every(d => !solidCell(x + d, t.z) && !solidCell(x + d, t.z - 1) && !solidCell(x + d, t.z + 1)) &&
      Math.floor(x / 32) === 0 && Math.floor((x + 3) / 32) === 0 && Math.floor(t.z / 32) === 0)
    target = {x, z:t.z}
}
assert(target, 'the start window has a wall with a clear approach')
db.explorer.identity.update({...db.explorer.identity.find('B'), ...target})
db.player.identity.update({...db.player.identity.find('B'), ...target})
db.motion.identity.update({...db.motion.identity.find('B'), ...target})
let bs = 0
for (let i = 0; i < 30; i++) tick(b, ++bs, 1000, 0)
const face = target.x + 3 - 0.5 - RADIUS
assert(near(mine(b).x, face, 1 / 4096), `stopped at the wall face ${face}: ${mine(b).x}`)
assert.deepEqual(cell(b), {x:target.x + 2, z:target.z}, 'never on the solid cell')

// Hold until loaded at a seam: A stands at the origin with chunk -1's row
// missing (still pending). Walking west stops at cell -1's face; once the row
// arrives, the next tick walks on into chunk -1.
{
  const origin = {x:0, z:0}
  for (const t of [db.explorer, db.player, db.motion]) t.identity.update({...t.identity.find('A'), ...origin})
  const key = 'alpha:-1:0'
  const pending = db.chunk.key.find(key)
  assert(pending, 'chunk -1,0 is loaded around the origin')
  const clear = (x, z) => ![...db.chunk.iter()].some(r => survey.solidCells(r.payload).has(x + ',' + z))
  assert([-2, -1, 0].every(x => clear(x, 0)), 'the origin row is clear')
  db.chunk.key.delete(key)
  for (let i = 0; i < 4; i++) tick(a, ++sequence, -1000, 0)
  assert(near(mine(a).x, -0.5 + RADIUS, 1 / 4096), 'held at the face of the cell whose chunk is missing: ' + mine(a).x)
  assert.deepEqual(cell(a), origin)
  db.chunk.insert(pending)
  tick(a, ++sequence, -1000, 0)
  assert(mine(a).x < -0.5 + RADIUS, 'walks on once the row has arrived: ' + mine(a).x)
  for (let i = 0; i < 2; i++) tick(a, ++sequence, -1000, 0)
  assert.equal(cell(a).x, -1, 'and enters chunk -1')
  for (let i = 0; i < 6; i++) tick(a, ++sequence, 1000, 0)
  for (const t of [db.explorer, db.player, db.motion]) t.identity.update({...t.identity.find('A'), ...origin})
}

// A chunk seam: A walks west from the origin into chunk -1. The window moves
// with A, and B (in chunk 0) sees the same position.
const before = db.chunk.count()
let crossed = false
for (let i = 0; i < 6; i++) {
  tick(a, ++sequence, -1000, 0)
  if (cell(a).x < 0 && !crossed) {
    crossed = true
    assert(api.myChunks(a).map(r => JSON.parse(r.payload)).every(r => r.cx >= -2 && r.cx <= 0), 'window follows A across the seam')
    assert(db.chunk.count() > before)
  }
}
assert(crossed, 'A crossed into chunk -1: ' + JSON.stringify(mine(a)))
assert.deepEqual(motion(b).find(r => r.identity === 'A'), mine(a))
assert.equal(api.myPosition(a)[0].x, cellOf(mine(a).x), 'the window position is the cell A stands in')

// A new world is a jump: everyone back at the origin, jump counted.
const jumped = mine(a).jump
api.actionIntent(a, {sequence:1, choice:100})
assert.deepEqual([mine(a).x, mine(a).z, mine(a).jump], [0, 0, jumped + 1])
assert.equal(Math.abs(mine(b).x) + Math.abs(mine(b).z), 1, 'and B beside A')

// The old cardinal step still works, with nobody there, and keeps the motion row on its cell.
for (const t of [db.explorer, db.player, db.motion]) t.identity.update({...t.identity.find('B'), x:3, z:6})
clock += 1_000_000n
api.moveIntent(at(a, clock), {dx:1, dy:0})
assert.deepEqual([mine(a).x, mine(a).z], [1, 0])

// Leaving drops the rows; a resume stands on the saved cell's centre and starts
// the sequence again.
tick(a, ++sequence, 0, 1000)
api.leave(a)
assert.equal(db.motion.identity.find('A'), undefined)
assert.equal(db.pace.identity.find('A'), undefined)
const back = client('A')
api.joinRoom(at(back, clock), {roomId:'alpha', intent:'resume'})
assert.equal(mine(back).sequence, 0)
assert.deepEqual([mine(back).x, mine(back).z], [cell(back).x, cell(back).z])
tick(back, 1, 1000, 0)
assert.equal(mine(back).sequence, 1)
// A downed player's input is consumed without moving.
db.player.identity.update({...db.player.identity.find('A'), health:0})
const still = mine(back).x
tick(back, 2, 1000, 0)
assert.deepEqual([mine(back).x, mine(back).sequence], [still, 2])

for (const ctx of [back, b]) api.leave(ctx)
console.log(`PASS walk.ts (stop, diagonal, wall face, slide, gap, 400 corner runs) and walkIntent ` +
  `(mid-cell stop, shared view, budget ${burst} ticks, wall at ${face}, held at a pending chunk then walks on, seam into chunk -1, jump, resume)`)
