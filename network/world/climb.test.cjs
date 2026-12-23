// Climbing tagged faces: walk.ts move() over hand-built cube columns whose
// blocks tag some faces climbable, the catalog's climb sides (survey.ts
// spanOf), and a catalog that tags them wrongly.
// Usage: NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/climb.test.cjs [CASES_OUT]
// CASES_OUT, if given, receives move cases the C# StaticVoidWalk.Move must
// match exactly (tools/world/WalkParity.cs).
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')
const {stage} = require('./stage.cjs')

const casesOut = process.argv[2]
const fixture = {world: path.join(__dirname, 'fixtures/tower-world.json'),
  catalog: path.join(__dirname, 'fixtures/tower-tiles.json')}
// Stage and compile the walking and survey sources over a catalog.
function compile(options) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'climb-'))
  stage(out, options)
  const program = ts.createProgram(['survey', 'walk'].map(f => out + '/src/' + f + '.ts'),
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
  const errors = ts.getPreEmitDiagnostics(program)
  assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
  program.emit()
  return out + '/check/'
}
const built = compile(fixture)
const walk = require(built + 'walk.js')
const survey = require(built + 'survey.js')
const {move, JUMP, DUCK, HOLD, SPENT, CLIMB, BODY, RADIUS, STEP_UP, MANTLE_SPEED, CLIMB_SPEED, climbFaces, climbing, clinging, handsOn, LOOSE, LEFT, quantize, cellOf} = walk
const notes = []

// --- climbable sides in the catalog ------------------------------------------
{
  // Bits: 1 +x, 2 -x, 4 +z, 8 -z. A quarter turn takes north (+z) to west (-x).
  assert.deepEqual([0, 1, 2, 3].map(t => climbFaces(['n'], t)), [4, 2, 8, 1])
  assert.deepEqual([0, 1, 2, 3].map(t => climbFaces(['e'], t)), [1, 4, 2, 8])
  assert.equal(climbFaces(['n', 'e', 's', 'w'], 3), 15)
  // survey.ts spanOf reads them from the catalog: 604 is a three-cube block
  // with its north face climbable, 605 one cube with north and east.
  const span = (id, turns) => survey.spanOf({id, x:4, y:3, z:-2, turns})
  assert.deepEqual(span(604, 0), {lo:3, hi:6, climb:4})
  assert.deepEqual(span(604, 1), {lo:3, hi:6, climb:2})
  assert.deepEqual(span(605, 2), {lo:3, hi:4, climb:2 | 8})
  assert.deepEqual(span(600, 0), {lo:3, hi:6}, 'an untagged block has no climb')
  assert.deepEqual([CLIMB, climbing(6), climbing(9), climbing(5), climbing(10), clinging(2), clinging(5), clinging(8)],
    [SPENT, true, true, false, false, true, false, true])
  // Only blocks, only n, e, s and w, each once.
  const base = JSON.parse(fs.readFileSync(fixture.catalog))
  const bad = (change, why) => {
    const catalog = structuredClone(base)
    Object.assign(catalog.definitions.find(d => d.id === 605), change)
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'climb-cat-')), 'tiles.json')
    fs.writeFileSync(file, JSON.stringify(catalog))
    assert.throws(() => require(compile({...fixture, catalog:file}) + 'survey.js'), /Invalid catalog climb 605/, why)
  }
  bad({shape:'ramp'}, 'a ramp has no climbable face')
  bad({climb:['up']}, 'unknown side')
  bad({climb:['n', 'n']}, 'a side twice')
  bad({climb:[]}, 'no sides')
  bad({climb:'n'}, 'not a list')
  notes.push('catalog sides turn with the block, only blocks, only n e s w')
}

// --- moving on tagged faces ----------------------------------------------------
const none = () => false
const cases = []
function tower(base, spansAt) {
  return (x, z) => x >= -6 && x <= 14 && z >= -6 && z <= 6 ? {base, spans:spansAt(x, z)} : undefined
}
// Run ticks of [mx, mz, act] from a walker, recording a parity case; hands
// may be a function of the tick.
function run(columns, start, inputs, solid = none, hands = true) {
  const free = typeof hands === 'function' ? hands : () => hands
  let was = free(0)
  const lines = ['case', 'hands ' + (was ? 1 : 0)]
  for (let x = -8; x <= 16; x++) for (let z = -8; z <= 8; z++) {
    if (solid(x, z)) lines.push('b ' + x + ' ' + z)
    const c = columns(x, z)
    if (!c) continue
    lines.push('col ' + x + ' ' + z + ' ' + c.base)
    for (const s of c.spans) lines.push('sp ' + x + ' ' + z + ' ' + s.lo + ' ' + s.hi + (s.climb ? ' ' + s.climb : ''))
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
// Inside: the body overlaps a span by more than a step (stairs aside, none here).
const inside = (columns, w) => {
  const h = w.crouch ? walk.CROUCH : BODY
  for (let k = cellOf(w.x - RADIUS + 1 / 1024); k <= cellOf(w.x + RADIUS - 1 / 1024); k++)
    for (let j = cellOf(w.z - RADIUS + 1 / 1024); j <= cellOf(w.z + RADIUS - 1 / 1024); j++)
      for (const s of columns(k, j)?.spans ?? []) if (s.lo < w.y + h - 1e-9 && s.hi > w.y + STEP_UP + 1e-9) return true
  return false
}
const neverInside = (columns, path, what) => path.forEach((w, i) => assert(!inside(columns, w), what + ': inside at tick ' + i + ' ' + JSON.stringify(w)))
const climbs = path => path.filter(w => climbing(w.grip)).length
const face = {x:1.5 - RADIUS, z:0.5, y:0, vy:0, crouch:false}
const up = [[1000, 0, JUMP | HOLD], ...repeat(80, [1000, 0, HOLD])]
// The climb ends with the hands on the top (hanging), however long jump was held: a new press goes over it.
const over = [...up.slice(0, 41), [1000, 0, JUMP | HOLD], ...repeat(39, [1000, 0, HOLD])]

// The acceptance pair: a climbable wall five cubes tall (its west face,
// toward the walker, tagged) beside a plain wall just as tall.
const pair = tower(0, (x, z) => x >= 2 ? [z >= 0 ? {lo:0, hi:5, climb:2} : {lo:0, hi:5}] : [])
{
  const kept = run(pair, face, up).at(-1)
  assert(kept.y === 3 && kept.vy === 0 && walk.hanging(kept.grip), 'held on, it hangs from the top: ' + JSON.stringify(kept))
  const path = run(pair, face, over)
  const end = path.at(-1)
  assert(end.y === 5 && end.vy === 0 && end.grip === 0 && end.x > 1.5, 'climbs five cubes and stands on top: ' + JSON.stringify(end))
  assert.equal(path[0].grip, CLIMB + 1, 'climbing toward +x from the first tick, no jump')
  assert.equal(path[0].y, quantize(CLIMB_SPEED * 0.05))
  const rise = path.filter(w => climbing(w.grip))
  assert(rise.length >= 15 && rise.every(w => w.x === face.x), 'climbs in place against the face: ' + rise.length)
  assert(path.some(w => w.grip === 1), 'and tops out as a mantle')
  for (let i = 1; i < path.length; i++)
    assert(Math.abs(path[i].y - path[i - 1].y) <= (walk.upon(path[i].kick ?? 0) ? walk.JUMP_SPEED : MANTLE_SPEED) * 0.05 + 1 / 4096 && Math.abs(path[i].x - path[i - 1].x) <= walk.STEP + 1 / 4096, 'smooth at tick ' + i)
  neverInside(pair, path, 'tagged climb')
  // The plain wall beside it: the same input jumps and falls back.
  const plain = run(pair, {...face, z:-1.5}, up)
  assert(plain.at(-1).y === 0 && plain.at(-1).x < 1.5 && climbs(plain) === 0, 'the plain wall stays a wall: ' + JSON.stringify(plain.at(-1)))
  assert(top(plain) < 1.3, 'a plain jump only: ' + top(plain))
  neverInside(pair, plain, 'plain wall')
  notes.push('five tagged cubes climbed and topped out, the plain wall beside them not')
}
// A jump into the tagged face catches it in the air and climbs on.
{
  const path = run(pair, {...face, x:1}, over)
  const caught = path.findIndex(w => climbing(w.grip))
  assert(caught > 0 && path[caught - 1].vy > 0, 'caught in the air: ' + caught)
  assert.equal(path.at(-1).y, 5)
}
// Releasing jump lets go after LOOSE ticks, still on the face until then: down
// to the floor, spent, no grabbing on the way.
{
  const off = 12 + LOOSE
  const path = run(pair, face, [...up.slice(0, 12), ...repeat(LOOSE + 1, [1000, 0, 0]), ...repeat(30, [1000, 0, HOLD])])
  assert(climbing(path[11].grip) && path[11].y > 1)
  assert(path.slice(12, off).every((w, i) => handsOn(w.grip) === CLIMB + 1 && w.grip === CLIMB + 1 + LEFT * (LOOSE - i) && w.y === path[11].y && w.x === face.x && w.vy === 0), 'still for a moment')
  assert.equal(path[off].grip, SPENT, 'then let go')
  const landed = path.findIndex((w, i) => i > off && w.vy === 0)
  assert(landed > off && path[landed].y === 0 && path[landed].grip === 0, 'falls to the floor: ' + JSON.stringify(path[landed]))
  assert(path.slice(off, landed).every(w => w.grip === SPENT), 'no regrab while falling, though jump is held again')
  assert(climbing(path[landed + 1].grip), 'on the floor, holding on again climbs again')
  neverInside(pair, path, 'release')
}
// Pushing elsewhere, ducking and busy hands let go too; none of them start a climb.
{
  const sideways = run(pair, face, [...up.slice(0, 8), ...repeat(20, [0, 1000, HOLD])])
  assert.equal(sideways[8].grip, SPENT, 'pushing along the wall lets go')
  const duck = run(pair, face, [...up.slice(0, 8), ...repeat(20, [1000, 0, HOLD | DUCK])])
  assert.equal(duck[8].grip, SPENT, 'ducking lets go')
  assert(duck.slice(8).every(w => !climbing(w.grip)))
  const busy = run(pair, face, up.slice(0, 30), none, i => i < 8)
  assert.equal(busy[8].grip, SPENT, 'drawing a weapon lets go')
  assert.equal(busy.at(-1).y, 0)
  const drawn = run(pair, face, up.slice(0, 30), none, false)
  assert(climbs(drawn) === 0 && top(drawn) < 1.3, 'no climbing with a weapon drawn')
  const along = run(pair, {...face, x:1}, repeat(20, [0, 1000, HOLD]))
  assert.equal(climbs(along), 0, 'walking past a tagged face with jump held does not climb it')
  const away = run(pair, face, repeat(10, [-1000, 0, HOLD]))
  assert.equal(climbs(away), 0, 'nor walking away from it')
  notes.push('let go a moment after release, at once sideways, duck or a drawn weapon, spent until landing')
}
// Only the tagged face: the east face of the same blocks is plain.
{
  const east = tower(0, x => x === 2 ? [{lo:0, hi:5, climb:2}] : [])
  const back = run(east, {x:2.5 + RADIUS, z:0, y:0, vy:0, crouch:false}, repeat(40, [-1000, 0, HOLD]))
  assert(climbs(back) === 0 && top(back) === 0, 'the untagged east face does not climb')
  const front = run(east, {x:1.5 - RADIUS, z:0, y:0, vy:0, crouch:false}, over)
  assert.equal(front.at(-1).y, 5, 'its tagged west face does')
}
// A blocked top: no room on the ledge, so the climb hangs from it. A press
// is no way past it either: off the wall under it, and onto it again, never through the slab over it.
{
  const capped = tower(0, x => x >= 2 ? [{lo:0, hi:5, climb:2}, {lo:5.5, hi:7}] : [])
  const path = run(capped, face, over)
  const end = path.at(-1)
  assert(end.y === 3 && walk.hanging(end.grip) && end.vy === 0 && top(path) > 3 && top(path) < 5, 'hangs from a blocked top: ' + JSON.stringify(end))
  assert(path.every(w => Math.abs(w.x - face.x) <= 1 / 4096), 'never onto it')
  neverInside(capped, path, 'blocked top')
}
// A ceiling over the walker's own cells stops the climb under it.
{
  const roof = tower(0, x => x >= 2 ? [{lo:0, hi:6, climb:2}] : x === 1 ? [{lo:4, hi:5}] : [])
  const path = run(roof, face, up)
  const end = path.at(-1)
  assert.equal(end.y, Math.floor((4 - BODY) * 4096) / 4096, 'stops with the head under the roof')
  assert(path.every(w => w.y + BODY <= 4))
  neverInside(roof, path, 'roof')
}
// Stacked tagged blocks climb as one surface; an untagged block on top ends it.
{
  const stack = tower(0, x => x >= 2 ? [{lo:0, hi:3, climb:2}, {lo:3, hi:6, climb:2}] : [])
  assert.equal(run(stack, face, over).at(-1).y, 6, 'six cubes of tagged blocks')
  const ends = tower(0, x => x >= 2 ? [{lo:0, hi:3, climb:2}, {lo:3, hi:6}] : [])
  const path = run(ends, face, up)
  assert(path.at(-1).y === 2 && climbing(path.at(-1).grip), 'stops where the tagged surface ends: ' + JSON.stringify(path.at(-1)))
  neverInside(ends, path, 'surface ends')
}
// From the open terrain onto a tower's outer wall (base 1), tagged on its east face.
{
  const edge = tower(1, x => x === 12 ? [{lo:1, hi:6, climb:1}] : [])
  const path = run(edge, {x:12.5 + RADIUS + 1 / 4096, z:0, y:0, vy:0, crouch:false}, over.map(([mx, mz, act]) => [-mx, mz, act]))
  const end = path.at(-1)
  assert(end.y === 6 && cellOf(end.x) === 12 && end.vy === 0 && end.grip === 0, 'onto the tower: ' + JSON.stringify(end))
  assert(climbs(path) > 10)
}
// Seeded wandering that holds jump among walls one to five cubes high, some
// tagged: never inside a cube, and some walls get climbed.
{
  const walls = tower(0, (x, z) => {
    const h = ((x * 7 + z * 13) % 6 + 6) % 6
    const tag = ((x * 5 + z * 3) % 4 + 4) % 4
    return (x + z) % 3 === 0 && h > 0 ? [tag ? {lo:0, hi:h, climb:[0, 3, 12, 15][tag]} : {lo:0, hi:h}] : []
  })
  let rng = 11
  const next = () => (rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0) / 4294967296
  const inputs = []
  for (let i = 0; i < 160; i++) {
    const a = next() * 2 * Math.PI, hold = next() < 0.7, jump = next() < 0.5
    for (let j = 0; j < 10; j++) inputs.push([Math.round(Math.sin(a) * 1000), Math.round(Math.cos(a) * 1000), (j === 0 && jump ? JUMP : 0) | (hold ? HOLD : 0)])
  }
  const fence = (x, z) => x < -5 || x > 13 || z < -5 || z > 5
  const path = run(walls, {x:0.5, z:0.5, y:0, vy:0, crouch:false}, inputs, fence)
  neverInside(walls, path, 'wandering')
  const started = path.filter((w, i) => climbing(w.grip) && !climbing(path[i - 1]?.grip ?? 0)).length
  assert(started >= 5, 'climbed ' + started + ' times')
  notes.push(started + ' climbs in ' + path.length + ' wandering ticks')
}

if (casesOut) fs.writeFileSync(casesOut, cases.join('\n') + '\n')
console.log('PASS climb: ' + notes.join(', '))
