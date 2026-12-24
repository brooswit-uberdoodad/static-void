// Going off an edge (walk.ts STEP_OFF): walking or sprinting goes down a drop of
// at most a cube and stops at any deeper one; ducking goes off that too, down
// into a hang from the edge if the hands can have it, else in a fall. First
// walk.ts on its own over hand-made cubes and ground, then the module's real
// reducers on a tower, for a player and for an NPC of a camp:
//   1. a cube is walked down and the least bit more isn't, from cubes and from
//      ground alike, at every speed and in every direction, by falling and
//      never through anything; nothing at all under it stops it like a deep one;
//   2. the stop holds on the way down too, over a narrow landing;
//   3. slopes, stairs and ramps, corners, and chunks that haven't arrived;
//   4. ducking: into the hang, held there by the same duck, up on jump, down on
//      the next duck; without hands, room or a grip, a fall;
//   5. jumping, mantling and wallrunning are what they were;
//   6. an NPC walks down one on its way, and leaps down a deep one it was sent
//      down, and walkIntent and stepIntent agree with walk.ts.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/stepdown.test.cjs [CASES_OUT]
// CASES_OUT, if given, receives cases the C# StaticVoidWalk must match exactly
// (tools/world/WalkParity.cs).
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const world = __dirname, casesOut = process.argv[2], notes = []
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'stepdown-'))
{
  fs.writeFileSync(path.join(out, 'rules.ts'), fs.readFileSync(path.join(world, 'fixtures/block-rules.ts'), 'utf8') +
    '\nexport const sprint = {speed:6, recoveryMicros:350_000n};\n')
  const pack = JSON.parse(fs.readFileSync(path.join(world, 'fixtures/tower-world.json'), 'utf8'))
  const wave = [{creature: 'fighter', equipment: 'sword', count: 1, health: 20}], far = {landmark: {min: 9, max: 14}, root: true, radius: 2, flatten: true}
  pack.structures.push({id: 10, name: 'ember-camp', ...far}, {id: 11, name: 'tide-camp', ...far})
  pack.camps = [{name: 'ember', structure: 'ember-camp', enemies: ['tide'], muster: [{x: 0, z: 0}], wave, first: 1, every: 3600, cap: 1},
    {name: 'tide', structure: 'tide-camp', muster: [{x: 0, z: 0}], wave, first: 1, every: 3600, cap: 1}]
  fs.writeFileSync(path.join(out, 'World.json'), JSON.stringify(pack))
  require('./stage.cjs').stage(out, {rules: path.join(out, 'rules.ts'), world: path.join(out, 'World.json'), catalog: path.join(world, 'fixtures/tower-tiles.json')})
  const program = ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'bodies', 'nav'].map(f => out + '/src/' + f + '.ts'),
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
  const errors = ts.getPreEmitDiagnostics(program)
  assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
  program.emit()
}
const game = require('./test-module.cjs')(out), {walk} = game, nav = require(out + '/check/nav.js')
const {move, held, run: legs, reseat, cellOf, quantize, hanging, clinging, dropping, floors, JUMP, DUCK, HOLD, SPRINT, SPENT, HANG, STEPPED, STEP_OFF, HANG_REACH,
  BODY, CROUCH, RADIUS, STEP, STEP_UP, CROUCH_STEP, MANTLE_SPEED, TICK_SECONDS, TICK_MICROS} = walk
const EDGE = 1 / 1024, BIT = 1 / 64

// ---- walk.ts on its own ----
const cases = [], none = () => false, open = () => undefined
const LOW = {x: -8, z: -8}, HIGH = {x: 16, z: 8}
const boxed = (x, z) => x >= LOW.x && x <= HIGH.x && z >= LOW.z && z <= HIGH.z
// Cubes over a floor at base, as wide as the box.
const cubes = (base, spans) => (x, z) => boxed(x, z) ? {base, spans: spans(x, z)} : undefined
const block = (lo, hi) => ({lo, hi})
// Ticks of [mx, mz, act] from a start, recorded for the C# copy. speed: of a
// sprint; hands: whether they are free, or that by tick; wallrun: ticks of it.
function run(columns, start, inputs, {solid = none, hands = true, speed = 6, wallrun = 0} = {}) {
  const free = typeof hands === 'function' ? hands : () => hands, step = speed * TICK_SECONDS
  let was = free(0)
  const lines = ['case', 'hands ' + (was ? 1 : 0), 'sprint ' + step]
  const wr = wallrun ? {ticks: wallrun, damper: 0.2, wall: () => 0} : undefined
  if (wr) lines.push('wr ' + wallrun + ' 0.2')
  for (let x = LOW.x; x <= HIGH.x; x++) for (let z = LOW.z; z <= HIGH.z; z++) {
    if (solid(x, z)) lines.push('b ' + x + ' ' + z)
    const c = columns(x, z)
    if (!c) continue
    lines.push('col ' + x + ' ' + z + ' ' + c.base)
    for (const s of c.spans) lines.push(s.ramp ? ['rp', x, z, s.lo, s.hi, s.ramp.x, s.ramp.z, s.ramp.dx, s.ramp.dz].join(' ')
      : 'sp ' + [x, z, s.lo, s.hi].join(' ') + (s.climb ? ' ' + s.climb : ''))
  }
  let w = {y: 0, vy: 0, crouch: false, grip: 0, ...start}
  const row = w => [w.x, w.z, w.y, w.vy, w.crouch ? 1 : 0, w.grip ?? 0, w.wallran ?? 0, w.kick ?? 0, w.ride ?? 0, w.pace ?? 0, w.way ?? 0, w.feathered ?? 0, w.speed ?? 0, w.course ?? 0].join(' ')
  lines.push('w ' + row(w))
  const track = [w]
  inputs.forEach(([mx, mz, act = 0], i) => {
    const now = free(i)
    if (now !== was) { lines.push('hands ' + (now ? 1 : 0)); was = now }
    w = legs(w, mx, mz, act, {step}, (w, act, step, mx, mz) => move(w, mx, mz, act, solid, columns, now, step, undefined, wr))
    w = {...w, grip: w.grip ?? 0}
    lines.push('ru ' + [mx, mz, act].join(' ') + ' ' + row(w))
    track.push(w)
  })
  cases.push(lines.join('\n'))
  return track
}
const repeat = (n, input) => Array.from({length: n}, () => input)
const says = w => JSON.stringify(w)
// How high a walker is by the heights everything is given in: terrain is at ground.
const height = (columns, w, ground = 0) => columns(cellOf(w.x), cellOf(w.z)) ? w.y : ground + w.y
// Never inside a cube, never put anywhere: a tick goes no further than its
// speed takes it across, and down no faster than it falls.
function sound(columns, track, what, {ground = 0, step = STEP} = {}) {
  track.forEach((w, i) => {
    const h = w.crouch ? CROUCH : BODY, y = height(columns, w, ground)
    for (let k = cellOf(w.x - RADIUS + EDGE); k <= cellOf(w.x + RADIUS - EDGE); k++) for (let j = cellOf(w.z - RADIUS + EDGE); j <= cellOf(w.z + RADIUS - EDGE); j++)
      for (const s of columns(k, j)?.spans ?? []) if (!s.ramp)
        assert.ok(!(s.lo < y + h - 1e-9 && s.hi > y + STEP_UP + 1e-9), `${what}: inside a cube at tick ${i} ${says(w)}`)
    if (!i) return
    const p = track[i - 1], fell = height(columns, p, ground) - y
    assert.ok(Math.abs(w.x - p.x) <= step + 1 / 2048 && Math.abs(w.z - p.z) <= step + 1 / 2048, `${what}: across too far at tick ${i}`)
    // On its feet it goes down a step at most from surface to surface, for each leg of a fast tick.
    const falling = p.vy === 0 ? 0 : Math.max(-p.vy, 0) * TICK_SECONDS + 0.05
    const most = falling + (w.vy === 0 ? 0.35 * Math.ceil(step / 0.325) : 0) + (hanging(w.grip) ? MANTLE_SPEED * TICK_SECONDS : 0) + 1 / 2048
    assert.ok(fell <= most, `${what}: down ${fell} at tick ${i} from ${says(p)} to ${says(w)}`)
  })
  return track
}
const end = track => track.at(-1)
const down = (w, y = 0) => w.y === y && w.vy === 0 && w.grip === 0
const WAYS = [['walking', 0, STEP], ['sprinting', SPRINT, 0.3], ['sprinting fast', SPRINT, 0.75]]

assert.deepEqual([STEP_OFF, STEPPED, hanging(STEPPED), clinging(STEPPED)], [1, 14, false, false])

// A cube and the least bit more, off cubes, at every speed, along both axes and both ways.
{
  let went = 0, stayed = 0
  for (const [how, act, step] of WAYS) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const lead of [0, 0.07, 0.13]) {
    const on = (x, z) => x * dx + z * dz <= 1
    for (const [tall, goes] of [[0.5, true], [1 - 1 / 4096, true], [1, true], [1 + 1 / 4096, false], [1.25, false], [2, false], [6, false]]) {
      const columns = cubes(0, (x, z) => on(x, z) ? [block(0, tall)] : [])
      const track = run(columns, {x: -lead * dx, z: -lead * dz, y: tall}, repeat(28, [dx * 1000, dz * 1000, act]), {speed: step / TICK_SECONDS})
      sound(columns, track, how + ' off ' + tall, {step})
      const last = end(track), at = last.x * dx + last.z * dz
      if (goes) {
        assert.ok(at > 2.5 && down(last), `${how} goes down ${tall}: ${says(last)}`)
        assert.ok(track.some(w => w.vy < 0 && w.y > 0 && w.y < tall) || tall < 0.6, 'by falling: ' + tall)
        assert.ok(track.every(w => w.grip === 0 || w.grip === STEPPED), 'with nothing in its hands')
        went++
      } else {
        assert.ok(down(last, tall) && track.every(w => w.vy === 0) && Math.abs(at - 1.5 + RADIUS) <= 2 * EDGE, `${how} stops at ${tall}: ${says(last)}`)
        stayed++
      }
    }
  }
  notes.push(`${went} times down a cube or less, ${stayed} stopped at 1/4096 more or deeper`)
}
// By the true height: from a floor that isn't at 0, on a cube over a cube, and between cubes and open ground of another height.
{
  const track = run(cubes(3, x => x <= 1 ? [block(3, 5)] : [block(3, 4)]), {x: 0, z: 0, y: 5}, repeat(20, [1000, 0]))
  assert.ok(down(end(track), 4) && end(track).x > 3, 'cubes on a base of 3: ' + says(end(track)))
  // A raised floor's edge to the ground, which counts from 0 out there: columns say where that is.
  for (const [over, goes] of [[0.75, true], [1, true], [1 + BIT, false], [3, false]]) for (const [how, act, step] of WAYS) {
    const columns = (x, z) => boxed(x, z) && x <= 1 ? {base: 7, spans: [block(7, 7 + over)]} : undefined
    const out = run(columns, {x: 0, z: 0, y: 7 + over}, repeat(25, [1000, 0, act]), {speed: step / TICK_SECONDS})
    sound(columns, out, how + ' onto the ground', {ground: 7, step})
    if (goes) assert.ok(down(end(out)) && end(out).x > 2.5, `onto the ground ${over} down: ${says(end(out))}`)
    else assert.ok(down(end(out), 7 + over) && end(out).x <= 1.5 - RADIUS + EDGE, `stops ${over} over the ground: ${says(end(out))}`)
  }
  // And off open ground into a cellar whose floor is lower.
  for (const [deep, goes] of [[1, true], [1 + BIT, false]]) {
    const pit = (x, z) => boxed(x, z) && x >= 2 ? {base: 4, spans: [block(4 - deep, 4 - deep)]} : undefined
    const into = run(pit, {x: 0, z: 0}, repeat(20, [1000, 0]))
    // The ground beside a column is that column's base, so a floor under it isn't there to be fallen to.
    assert.ok(end(into).x > 2 && end(into).vy === 0 && end(into).y === 4, 'nothing is under the ground: ' + says([deep, goes, end(into)]))
  }
  notes.push('by the surfaces\' own heights, from cubes to ground of any height')
}
// Nothing nearer than far below: a tower's roof, a bridge.
{
  const roof = cubes(-400, x => x <= 1 ? [block(-1, 0)] : [])
  for (const [how, act, step] of WAYS) assert.ok(down(end(run(roof, {x: 0, z: 0}, repeat(25, [1000, 0, act]), {speed: step / TICK_SECONDS}))), how + ' stops with nothing under it')
  const fell = run(roof, {x: 0, z: 0}, [...repeat(30, [1000, 0, DUCK]), ...repeat(20, [0, 0])], {hands: false})
  assert.ok(end(fell).vy < 0 && end(fell).y < -5, 'and ducking with full hands falls')
  notes.push('no floor stops it, ducking falls')
}
// The stop holds on the way down: off a cube onto a one-cube ledge over a deep drop.
{
  for (const [how, act, step] of WAYS) {
    const shelf = cubes(0, x => x <= 1 ? [block(0, 9)] : x === 2 ? [block(0, 8)] : [])
    const track = run(shelf, {x: 0, z: 0, y: 9}, repeat(40, [1000, 0, act]), {speed: step / TICK_SECONDS})
    sound(shelf, track, how + ' to a shelf', {step})
    assert.ok(down(end(track), 8) && end(track).x <= 2.5 - RADIUS + EDGE && end(track).x > 2, `${how} lands on the shelf and stops there: ${says(end(track))}`)
  }
  // Steps down of a cube each are run down, however fast.
  const flight = cubes(0, x => [block(0, Math.max(0, 8 - Math.max(0, x)))])
  for (const [how, act, step] of WAYS) {
    const track = run(flight, {x: -2, z: 0, y: 8}, repeat(90, [1000, 0, act]), {speed: step / TICK_SECONDS})
    sound(flight, track, how + ' down a flight', {step})
    assert.ok(track.some(w => w.x > 8 && down(w)), how + ' goes down eight cubes a cube at a time')
  }
  // Two cells wide the landing is over a gap of a cell: under any part of the body is enough to go.
  const gap = cubes(0, x => x <= 1 ? [block(0, 9)] : x === 3 ? [block(0, 9)] : [])
  assert.ok(down(end(run(gap, {x: 0, z: 0, y: 9}, repeat(30, [1000, 0]))), 9), 'a gap is not walked over')
  notes.push('a shelf isn\'t overrun, flights of cubes are')
}
// Corners, on the diagonal: both cells it goes into are looked at.
{
  const N = 707
  const corner = tall => cubes(0, (x, z) => x <= 1 && z <= 1 ? [block(0, tall)] : [])
  for (const [how, act, step] of WAYS) {
    const off = run(corner(1), {x: 0.2, z: 0, y: 1}, repeat(30, [N, N, act]), {speed: step / TICK_SECONDS})
    sound(corner(1), off, how + ' off a corner', {step})
    assert.ok(down(end(off)) && end(off).x > 2.5 && end(off).z > 2.5, how + ' off a corner: ' + says(end(off)))
    const stop = run(corner(3), {x: 0.2, z: 0, y: 3}, repeat(40, [N, N, act]), {speed: step / TICK_SECONDS})
    sound(corner(3), stop, how + ' at a corner', {step})
    assert.ok(down(end(stop), 3), how + ' stops at a corner: ' + says(end(stop)))
    // A cube down one way and deep the other: it slides along the deep side.
    const mixed = cubes(0, (x, z) => z >= 2 ? [] : x <= 1 ? [block(0, 5)] : [block(0, 4)])
    const slid = run(mixed, {x: 0.2, z: 0, y: 5}, repeat(30, [N, N, act]), {speed: step / TICK_SECONDS})
    sound(mixed, slid, how + ' along a deep side', {step})
    assert.ok(down(end(slid), 4) && end(slid).x > 2.5 && end(slid).z <= 1.5 - RADIUS + EDGE, how + ' goes down the one and not the other: ' + says(end(slid)))
  }
  notes.push('corners')
}
// Stairs are ramps: walked as before, both ways, and their side is an edge like any other.
{
  const stairs = cubes(0, (x, z) => x >= 1 && x <= 3 && z >= 0 && z <= 1 ? [{lo: x - 1, hi: x, ramp: {x, z, dx: 1, dz: 0}}] : x >= 4 ? [block(0, 3)] : [])
  for (const [how, act, step] of WAYS) {
    const up = run(stairs, {x: -1, z: 0.5}, repeat(40, [1000, 0, act]), {speed: step / TICK_SECONDS})
    assert.ok(up.some(w => w.x > 4.5 && down(w, 3)) && up.every(w => w.vy === 0), how + ' up the stairs, feet on them')
    const back = run(stairs, {x: 5, z: 0.5, y: 3}, repeat(50, [-1000, 0, act]), {speed: step / TICK_SECONDS})
    assert.ok(back.some(w => w.x < 0 && down(w)), how + ' down the stairs')
    if (step <= 0.2) assert.ok(back.every(w => w.vy === 0), 'and on its feet, not in hops')
  }
  // Off their side: from the low end, not from the high.
  const at = x => { const y = walk.settle(stairs, x, 0.5, x - 0.5, x, 0.5); return {x, z: 0.5, y} }
  const low = end(run(stairs, at(1), repeat(15, [0, 1000])))
  assert.ok(down(low) && low.z > 2, 'off the side of the first step: ' + says([at(1), low]))
  const high = end(run(stairs, at(3), repeat(15, [0, 1000])))
  assert.ok(high.y > 2 && high.z <= 1.5 - RADIUS + EDGE, 'not off the third: ' + says([at(3), high]))
  notes.push('stairs')
}
// A chunk that hasn't arrived is a wall, for ducking too, until it does.
{
  const floor = cubes(0, x => x <= 1 ? [block(0, 1)] : []), size = 32
  for (const act of [0, SPRINT, DUCK]) {
    const missing = (x, z) => x >= 2
    const waits = run(floor, {x: 0, z: 0, y: 1}, repeat(30, [1000, 0, act]), {solid: missing, speed: 15})
    assert.ok(waits.every(w => w.y === 1 && w.vy === 0 && w.x <= 1.5 - RADIUS + EDGE), 'waits at the seam: ' + says(end(waits)))
    const goes = run(floor, end(waits), repeat(30, [1000, 0, act]), {speed: 15})
    assert.ok(down(end(goes)) || (act === DUCK && end(goes).y === 0), 'and goes when it is there: ' + says(end(goes)))
  }
  // The server's own question (held): the seam at cell 32, before and after its chunk comes.
  const empty = {has: () => false}, near = (x, z) => ({base: 0, spans: x <= 31 ? [block(0, 1)] : []})
  const chunks = new Map([['0,0', empty], ['0,-1', empty]]), solid = (x, z) => held(x, z, 0, size, (cx, cz) => chunks.get(cx + ',' + cz))
  let w = {x: 30, z: 0, y: 1, vy: 0, crouch: false, grip: 0}
  for (let i = 0; i < 20; i++) w = move(w, 1000, 0, 0, solid, near)
  assert.ok(w.y === 1 && w.x <= 31.5 - RADIUS + EDGE, 'held at the seam')
  chunks.set('1,0', empty); chunks.set('1,-1', empty)
  for (let i = 0; i < 20; i++) w = move(w, 1000, 0, 0, solid, near)
  assert.ok(w.x > 33 && w.y === 0 && w.vy === 0, 'over the seam and down: ' + says(w))
  notes.push('chunk seams')
}

// ---- Ducking ----
const three = cubes(0, x => x <= 1 ? [block(0, 3)] : [])
const brink = {x: 1.2, z: 0, y: 3}
const off = repeat(12, [1000, 0, DUCK])
const hung = {x: quantize(1.5 + RADIUS), z: 0, y: 1, vy: 0, crouch: true, grip: HANG + 2}
{
  const track = run(three, brink, [...off, ...repeat(20, [0, 0, DUCK])])
  sound(three, track, 'ducking off')
  const first = track.findIndex(w => hanging(w.grip))
  assert.ok(first > 0 && track[first - 1].vy === 0 && track[first - 1].y === 3 && track[first].y >= 2.75 - 1 / 4096 && track[first].vy === -MANTLE_SPEED, 'lowers itself from the top: ' + says(track[first]))
  assert.ok(track.slice(first).every(w => hanging(w.grip)), 'the duck it went off with lets go of nothing')
  assert.deepEqual(end(track), hung, 'and hangs')
  // Let go of duck: an ordinary hang, which the next duck drops from and jump pulls up.
  const loose = run(three, hung, repeat(5, [0, 0]))
  assert.deepEqual(end(loose), {...hung, crouch: false}, 'upright')
  const dropped = run(three, end(loose), repeat(20, [0, 0, DUCK]))
  assert.ok(dropping(dropped[1].grip), 'the second duck drops')
  assert.ok(end(dropped).y === 0 && end(dropped).vy === 0 && dropped.every(w => !hanging(w.grip) || w === dropped[0]), 'to the floor')
  for (const [from, act] of [[end(loose), HOLD], [hung, HOLD], [hung, HOLD | DUCK]]) {
    const up = run(three, from, [[0, 0, act | JUMP], ...repeat(20, [0, 0, act]), [0, 0], [0, 0]])
    sound(three, up, 'pulling up')
    assert.ok(down(end(up), 3) && end(up).x < 1.5, 'jump pulls up: ' + says(end(up)))
  }
  // Letting go on the way down is fine too, and a quick second duck drops there.
  const quick = run(three, brink, [...off.slice(0, first + 1), [0, 0], ...repeat(20, [0, 0, DUCK])])
  assert.ok(quick.some(w => dropping(w.grip)) && end(quick).y === 0, 'a second duck, half way down')
  notes.push('ducks into a hang, held by the same duck, jump up, second duck down')
}
// Every side, from cubes to open ground too, whichever speed it asks for.
{
  let hangs = 0
  for (const [dx, dz, d] of [[1, 0, 2], [-1, 0, 1], [0, 1, 4], [0, -1, 3]]) for (const act of [DUCK, DUCK | SPRINT]) for (const deep of [2.5, 3, 6]) for (const ground of [false, true]) {
    const on = (x, z) => x * dx + z * dz <= 1
    const columns = (x, z) => !boxed(x, z) ? undefined : on(x, z) ? {base: 2, spans: [block(2, 2 + deep)]} : ground ? undefined : {base: 2, spans: []}
    const track = run(columns, {x: 0, z: 0, y: 2 + deep}, [...repeat(30, [dx * 1000, dz * 1000, act]), ...repeat(12, [0, 0, DUCK])], {speed: 15})
    sound(columns, track, 'ducking off ' + [dx, dz, deep, ground], {ground: 2, step: 15 * TICK_SECONDS})
    const w = end(track)
    assert.ok(w.grip === HANG + d && height(columns, w, 2) === 2 + deep - HANG_REACH && w.vy === 0, 'hangs: ' + says([dx, dz, act, deep, ground, w]))
    hangs++
  }
  // On the diagonal it faces the side it goes off first. Out past the very
  // corner there is no edge in front of it, as for any hands: it falls.
  const corner = cubes(0, (x, z) => x <= 1 && z <= 1 ? [block(0, 4)] : []), slant = [...repeat(20, [707, 707, DUCK]), ...repeat(12, [0, 0, DUCK])]
  const track = sound(corner, run(corner, {x: 1.1, z: 0.4, y: 4}, slant), 'ducking off on the diagonal')
  assert.ok(end(track).grip === HANG + 2 && end(track).y === 2, 'on the diagonal: ' + says(end(track)))
  const past = sound(corner, run(corner, {x: 1.1, z: 1, y: 4}, slant), 'ducking off a corner')
  assert.ok(past.every(w => !hanging(w.grip)) && end(past).y === 0, 'past the corner: ' + says(end(past)))
  notes.push(hangs + ' hangs off every side')
}
// A small drop is a small drop, ducked or not; with nothing to hang by, a fall.
{
  const falls = (columns, start, opts, what, inputs = [...repeat(25, [1000, 0, DUCK]), ...repeat(25, [0, 0, DUCK])]) => {
    const track = sound(columns, run(columns, start, inputs, opts), what)
    assert.ok(track.every(w => !hanging(w.grip)) && end(track).vy === 0 && end(track).y < start.y - 0.5 && end(track).x > 1.5, `${what} falls: ${says(end(track))}`)
    assert.ok(track.some(w => w.vy < 0 && w.y > end(track).y), what + ', all the way')
    return track
  }
  falls(cubes(0, x => x <= 1 ? [block(0, 1)] : []), {...brink, y: 1}, {}, 'ducked off a cube')
  falls(cubes(0, x => x <= 1 ? [block(0, 2)] : []), {...brink, y: 2}, {}, 'two cubes, the feet at the floor')
  falls(three, brink, {hands: false}, 'full hands')
  falls(cubes(0, x => x <= 1 ? [block(0, 3)] : [block(0, 1)]), brink, {}, 'no room under it')
  // Hands filled while it hangs let go; and a beam right over the edge leaves them no room.
  const drawn = run(three, hung, repeat(20, [0, 0, DUCK]), {hands: i => i < 2})
  assert.ok(hanging(drawn[2].grip) && drawn[3].grip === SPENT && end(drawn).y === 0, 'filling them lets go')
  // Under a low roof it can hang, crouched as it is, and stays so.
  const eave = cubes(0, x => x <= 1 ? [block(0, 3), block(4, 5)] : x === 2 ? [block(4, 5)] : [])
  const under = run(eave, {...brink, crouch: true}, [...off, ...repeat(12, [0, 0, DUCK]), ...repeat(5, [0, 0])])
  sound(eave, under, 'under a roof')
  assert.ok(hanging(end(under).grip) && end(under).y === 1 && !end(under).crouch, 'hangs clear of the roof: ' + says(end(under)))
  // A pipe under the edge leaves no room for the body to go down by.
  const pipe = cubes(0, x => x <= 1 ? [block(0, 5)] : x === 2 ? [block(3, 4)] : [])
  const on = run(pipe, {...brink, y: 5}, [...repeat(3, [1000, 0, DUCK]), ...repeat(9, [0, 0, DUCK])])
  assert.ok(on.every(w => !hanging(w.grip)), 'no hang over a pipe')
  notes.push('falls with full hands, no room or nothing to reach')
}
// A jump off an edge still catches it, mantles still go up, and stepping down catches nothing and runs no wall.
{
  const leap = run(three, brink, [[1000, 0, JUMP], ...repeat(3, [1000, 0]), ...repeat(20, [0, 0])])
  assert.ok(leap.some(w => w.vy > 0), 'jumps')
  const lane = cubes(0, (x, z) => z >= 1 ? [block(0, 8)] : x <= 1 ? [block(0, 1)] : [])
  const beside = {x: 0, z: 0.5 - RADIUS, y: 1}
  const along = run(lane, beside, repeat(25, [1000, 0, SPRINT]), {speed: 6, wallrun: 40})
  assert.ok(down(end(along)) && along.every(w => !w.wallran), 'sprinting down a cube beside a wall is no wallrun')
  const jumped = run(lane, beside, [[1000, 0, SPRINT | JUMP], ...repeat(10, [1000, 0, SPRINT])], {speed: 6, wallrun: 40})
  assert.ok(jumped.some(w => w.wallran > 0), 'jumping beside it is')
  const up = run(cubes(0, x => x <= 1 ? [block(0, 1)] : x >= 3 ? [block(0, 2)] : []), {x: 0, z: 0, y: 1}, repeat(40, [1000, 0, HOLD]))
  assert.ok(down(end(up), 2) || down(end(up), 0), 'holding jump on the way: ' + says(end(up)))
  notes.push('jumps, mantles and wallruns as before')
}
// Seeded wandering over blocks of every height, sprinting, jumping and ducking:
// what is under somebody who neither jumps nor ducks never drops by more than a
// cube from one cell to the next, on the ground or on the way down.
{
  let seed = 11, small = 0, hangs = 0, drops = 0, ticks = 0
  const random = () => (seed = Math.imul(seed, 1103515245) + 12345 & 0x7fffffff) / 0x7fffffff
  for (let n = 0; n < 60; n++) {
    const tall = new Map(), wild = n % 2 === 1
    const columns = cubes(0, (x, z) => { const key = x * 100 + z; if (!tall.has(key)) tall.set(key, [0, 0, 1, 1, 2, 3, 0.5, 1.25][Math.floor(random() * 8)]); const h = tall.get(key); return h ? [block(0, h)] : [] })
    for (let x = LOW.x; x <= HIGH.x; x++) for (let z = LOW.z; z <= HIGH.z; z++) columns(x, z)
    const fence = (x, z) => x <= LOW.x || x >= HIGH.x || z <= LOW.z || z >= HIGH.z
    const inputs = []
    while (inputs.length < 320) {
      const a = random() * 7, act = (random() < 0.5 ? SPRINT : 0) | (wild ? [0, JUMP, JUMP | HOLD, DUCK, DUCK][Math.floor(random() * 5)] : 0)
      inputs.push(...repeat(8, [Math.round(1000 * Math.cos(a)), Math.round(1000 * Math.sin(a)), act]))
    }
    // From the top of any cell.
    const speed = [4, 6, 15][n % 3]
    const from = {x: Math.floor(random() * 18 - 5), z: Math.floor(random() * 10 - 5)}
    const track = sound(columns, run(columns, {...from, y: tall.get(from.x * 100 + from.z)}, inputs, {solid: fence, speed}), 'wandering ' + n, {step: speed * TICK_SECONDS})
    // The highest top under the feet, wherever the body reaches.
    const holding = w => Math.max(...[-1, 1].flatMap(a => [-1, 1].map(b => { const h = tall.get(cellOf(w.x + a * (RADIUS - EDGE)) * 100 + cellOf(w.z + b * (RADIUS - EDGE))); return h <= w.y ? h : 0 })))
    let last = track[0].y
    track.forEach((w, i) => {
      ticks++
      if (w.grip === STEPPED && track[i - 1]?.grip !== STEPPED) small++
      if (hanging(w.grip) && !hanging(track[i - 1]?.grip ?? 0)) hangs++
      if (!wild && i) {
        const most = STEP_OFF * Math.ceil(speed * TICK_SECONDS / 0.325)
        assert.ok(holding(track[i - 1]) - holding(w) <= most, `over ${holding(w)} from ${holding(track[i - 1])} at tick ${i}: ${says(w)}`)
      }
      if (w.vy !== 0) return
      if (last - w.y > 1.35) drops++
      last = w.y
    })
  }
  assert.ok(small > 100 && hangs > 3 && drops > 3, 'saw them all: ' + [small, hangs, drops])
  notes.push(`${small} small drops, ${hangs} hangs and ${drops} deep drops in ${ticks} wandering ticks`)
}
// A path over land that falls away: its cells are filled up from the ground each stands on, and beside them the ground is
// open. Who comes down past a corner of it is half over the next cell already, which must be a wall to them all the same.
{
  const filled = {'0,0': 5, '0,-1': 5, '-1,-1': 5, '-1,0': 6, '0,1': 6, '1,1': 6, '-1,1': 6, '2,1': 5}
  const path = (x, z) => x + ',' + z in filled ? {base: filled[x + ',' + z], spans: [block(5, 6), block(5.75, 6)]} : undefined
  let rng = 5, down = 0, up = 0
  const next = () => (rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0) / 4294967296
  for (let n = 0; n < 600; n++) {
    const low = n % 2, x = quantize(1 + (next() - 0.5) * 0.9), z = quantize(1 - low + (next() - 0.5) * 0.9), start = {x, z, y: low ? 0 : 6}
    let a = 0
    const track = run(path, start, Array.from({length: 24}, () => {
      if (next() < 0.4) a = next() * 7
      return [Math.round(Math.cos(a) * 1000), Math.round(Math.sin(a) * 1000), next() < 0.1 ? JUMP : 0]
    }), {hands: n % 3 === 0})
    track.forEach((w, i) => {
      if (!path(cellOf(w.x), cellOf(w.z))) { down++; return }
      up++
      assert(w.y >= 6 || (w.grip >= 1 && w.grip <= 4), 'nobody gets into the side of a path: ' + says([track[i - 1], w]))
    })
  }
  assert(down > 1000 && up > 1000)
  // And no way leads over that corner, past open ground a cube lower.
  const way = nav.findPath({columns: path, solid: none}, {x: 1, z: 1, y: 6}, [{x: 0, z: 0, y: 6}], {inside: boxed})
  assert.deepEqual(way.map(n => [n.x, n.z]).slice(-2), [[0, 1], [0, 0]], 'round by the path itself')
  notes.push(`a path's side beside lower ground (${down} ticks beside it, ${up} on it, none in it)`)
}
if (casesOut) fs.writeFileSync(casesOut, cases.join('\n') + '\n')

// ---- An NPC's way ----
{
  const follow = (columns, from, to, ground = 0) => {
    const way = nav.findPath({columns, solid: none}, from, [to], {inside: boxed})
    assert.ok(way, 'a way there')
    let w = {...from, vy: 0, crouch: false, grip: 0}, at = 0, jumped = false, n = 0
    const track = [w]
    for (; at < way.length && n < 400; n++) {
      const go = nav.steer(w, way, at); at = go.at
      if (at >= way.length) break
      jumped ||= (go.act & JUMP) !== 0
      w = move(w, go.mx, go.mz, go.act, none, columns); track.push(w)
    }
    assert.ok(at >= way.length, 'and gets there: ' + says([way, w]))
    return {way, track: sound(columns, track, 'an NPC', {ground}), jumped}
  }
  const small = follow(cubes(0, x => x <= 1 ? [block(0, 1)] : []), {x: 0, z: 0, y: 1}, {x: 5, z: 0, y: 0})
  assert.ok(!small.jumped && small.track.every(w => w.y <= 1), 'walks down a cube')
  // Steps that end on open ground with nothing laid there, as an outpost's do before its first road: up them, and off them again.
  const plot = (x, z) => boxed(x, z) && x >= 1 && Math.abs(z) <= 1 ? {base: 7, spans: [x === 1 ? {lo: 7, hi: 8, ramp: {x, z, dx: 1, dz: 0}} : block(7, 8)]} : undefined
  const off = nav.findPath({columns: plot, solid: none}, {x: 1, z: 0, y: 7.5}, [{x: -2, z: 0, y: 0}], {inside: boxed})
  assert.deepEqual(off?.[0], {x: 0, z: 0, y: 0, move: 'walk'}, 'straight off the foot of them')
  for (const [from, to] of [[{x: -2, z: 0, y: 0}, {x: 3, z: 0, y: 8}], [{x: 3, z: 0, y: 8}, {x: -2, z: 0, y: 0}], [{x: 1, z: 0, y: 7.5}, {x: 1, z: 3, y: 0}]]) follow(plot, from, to, 7)
  const deep = follow(three, {x: 0, z: 0, y: 3}, {x: 5, z: 0, y: 0})
  assert.ok(deep.jumped, 'leaps down three, which its way asks for')
  // With stairs a little further, it takes what the finder prefers; pushed at an edge it stops like anybody.
  let w = {x: 0, z: 0, y: 3, vy: 0, crouch: false, grip: 0}
  for (let i = 0; i < 30; i++) w = move(w, 1000, 0, 0, none, three)
  assert.ok(w.y === 3 && w.vy === 0, 'and never walks off a deep one')
  notes.push('NPCs walk down a cube and leap down three when sent')
}

// ---- The module ----
{
  const ids = {}, id = name => ids[name] ??= {name, isEqual(o) { return o === this }, toHexString() { return 'c0ffee' + name }}
  const room = 'alpha', {api, client, timer, db, survey} = game, {perform, characterOf, sceneOf} = api.inside
  let clock = 1_000_000n
  const a = client(id('A')), who = id('A')
  const tick = (camps = false) => {
    clock += TICK_MICROS; a.timestamp.microsSinceUnixEpoch = clock
    for (const [name, reducer] of [...camps ? [['campClock', api.campTurn]] : [], ['attackClock', api.attackTurn]]) {
      const row = db[name].roomId.find(room)
      if (row) reducer(timer(clock), {clock: row})
    }
  }
  tick(); api.joinRoom(a, {roomId: room, intent: 'host'})
  for (let i = 0; i < 24; i++) tick(true)
  const s = sceneOf(timer(clock), room), unit = [...db.campUnit.iter()].find(u => u.camp === 'ember')?.key
  assert.ok(unit, 'ember sent its fighter')
  const sequence = () => db.motion.identity.find(who).sequence + 1
  const player = {body: () => db.motion.identity.find(who),
    set(at) {
      const cell = {x: cellOf(at.x), z: cellOf(at.z)}
      db.player.identity.update({...db.player.identity.find(who), ...cell, health: 20})
      db.explorer.identity.update({...db.explorer.identity.find(who), ...cell, readyAt: 0n, downUntil: 0n, nextStep: 0n})
      db.motion.identity.update({...player.body(), vy: 0, crouch: false, grip: 0, ...at})
    }}
  const npc = {body: () => db.npcBody.key.find(unit), set(at) {
    db.npc.key.update({...db.npc.key.find(unit), x: cellOf(at.x), z: cellOf(at.z), health: 20})
    db.npcBody.key.update({...db.npcBody.key.find(unit), vy: 0, crouch: false, grip: 0, readyAt: 0n, downUntil: 0n, ...at})
  }}
  const ways = [
    ['walkIntent', player, (mx, mz) => api.walkIntent(a, {sequence: sequence(), mx, mz})],
    ['stepIntent', player, (mx, mz) => api.stepIntent(a, {sequence: sequence(), mx, mz, act: 0})],
    ['stepIntent, sprinting', player, (mx, mz) => api.stepIntent(a, {sequence: sequence(), mx, mz, act: SPRINT})],
    ['an NPC', npc, (mx, mz) => perform(timer(clock), characterOf(timer(clock), 'npc:' + unit), {act: 'walk', mx, mz, bits: 0})]]
  // Edges anywhere in the towers round the start, by how deep they are.
  const edges = {small: [], deep: []}
  const surface = (x, z) => { const c = s.columns(x, z); return c && !s.solid(x, z) ? floors(c, x, z) : [] }
  for (let x = -40; x <= 40; x++) for (let z = -40; z <= 40; z++) for (const y of surface(x, z)) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const on = {x, z, y, vy: 0, crouch: false, grip: 0}
    if (reseat(s.columns, x, z, y) !== y) continue
    let w = on
    for (let i = 0; i < 14; i++) w = move(w, dx * 1000, dz * 1000, 0, s.solid, s.columns)
    let ducked = on
    for (let i = 0; i < 26; i++) ducked = move(ducked, dx * 1000, dz * 1000, DUCK, s.solid, s.columns, false)
    if (!s.columns(cellOf(w.x), cellOf(w.z)) || !s.columns(cellOf(ducked.x), cellOf(ducked.z))) continue
    if (w.vy === 0 && y - w.y > 0.36 && y - w.y <= 1) edges.small.push({x, z, y, dx, dz})
    else if (w.y === y && y - ducked.y > 1.4 && Math.abs(w.x - x) + Math.abs(w.z - z) > 0.15) edges.deep.push({x, z, y, dx, dz})
  }
  const tried = {small: 0, deep: 0}
  for (const kind of ['small', 'deep']) for (const e of edges[kind].filter((_, i, all) => i % Math.ceil(all.length / 12) === 0)) for (const [how, c, go] of ways) {
    (c === npc ? player : npc).set({x: -28, z: -28, y: 0}); c.set({x: e.x, z: e.z, y: e.y})
    let w = {x: e.x, z: e.z, y: e.y, vy: 0, crouch: false, grip: 0}
    const act = how.includes('sprint') ? SPRINT : 0
    for (let i = 0; i < 14; i++) {
      tick(); go(e.dx * 1000, e.dz * 1000)
      w = legs(w, e.dx * 1000, e.dz * 1000, act, {step: 0.3}, (w, act, step, mx, mz) => move(w, mx, mz, act, s.solid, s.columns, false, step))
      const b = c.body()
      assert.deepEqual([b.x, b.z, b.y, b.vy, b.grip], [w.x, w.z, w.y, w.vy, w.grip ?? 0], `${how} is walk.ts's at tick ${i}: ${says(e)}`)
    }
    const b = c.body()
    if (kind === 'deep') assert.equal(b.y, e.y, how + ' stops at a deep one')
    tried[kind]++
  }
  notes.push(`${tried.small} small and ${tried.deep} deep edges of a tower with the real reducers (${edges.small.length} and ${edges.deep.length} found)`)
}
console.log('PASS stepdown: ' + notes.join(', '))
