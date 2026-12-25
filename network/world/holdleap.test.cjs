// Leaping off what the hands are on (walk.ts AWAY): jump pressed while climbing,
// or while hanging with the back to the ledge over a solid block, goes straight
// out from the face. First walk.ts on its own over hand-made cubes, then the
// module's real reducers on a tower, for a player and for an NPC of a camp:
//   1. the press a climb began with only climbs; the next leaps, along the
//      face's normal whatever way is asked for, in every direction, at a wall
//      slide's leap, falling from rest and never through anything;
//   2. jump may be let go first: the hands stay LOOSE ticks for that press;
//   3. it can't take hold again before it lands, and with no room, somebody in
//      the way or full hands it climbs on or falls as it did;
//   4. hanging: out only with the back to the ledge and a block right under the
//      one held, or else up as ever; ducking still drops;
//   5. it costs no wallrunning, nor any feathering on the tick it goes, takes a game's own leap, and is counted among
//      the leaps everybody in the room is told of;
//   6. stepIntent and an NPC's walk are walk.ts's, and their leaps are told.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/holdleap.test.cjs [CASES_OUT]
// CASES_OUT, if given, receives cases the C# StaticVoidWalk must match exactly
// (tools/world/WalkParity.cs).
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const world = __dirname, casesOut = process.argv[2], notes = []
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'holdleap-'))
{
  fs.copyFileSync(path.join(world, 'fixtures/block-rules.ts'), path.join(out, 'rules.ts'))
  const pack = JSON.parse(fs.readFileSync(path.join(world, 'fixtures/tower-world.json'), 'utf8'))
  const wave = [{creature: 'fighter', equipment: 'sword', count: 1, health: 20}], far = {landmark: {min: 9, max: 14}, root: true, radius: 2, flatten: true}
  pack.structures.push({id: 10, name: 'ember-camp', ...far}, {id: 11, name: 'tide-camp', ...far})
  pack.camps = [{name: 'ember', structure: 'ember-camp', enemies: ['tide'], muster: [{x: 0, z: 0}], wave, first: 1, every: 3600, cap: 1},
    {name: 'tide', structure: 'tide-camp', muster: [{x: 0, z: 0}], wave, first: 1, every: 3600, cap: 1}]
  fs.writeFileSync(path.join(out, 'World.json'), JSON.stringify(pack))
  // The tower's walls, climbable all round.
  const tiles = JSON.parse(fs.readFileSync(path.join(world, 'fixtures/tower-tiles.json'), 'utf8'))
  for (const d of tiles.definitions) if (d.id === 600 || d.id === 601) d.climb = ['n', 'e', 's', 'w']
  fs.writeFileSync(path.join(out, 'tiles.json'), JSON.stringify(tiles))
  require('./stage.cjs').stage(out, {rules: path.join(out, 'rules.ts'), world: path.join(out, 'World.json'), catalog: path.join(out, 'tiles.json')})
  const program = ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'bodies'].map(f => out + '/src/' + f + '.ts'),
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
  const errors = ts.getPreEmitDiagnostics(program)
  assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
  program.emit()
}
const game = require('./test-module.cjs')(out), {walk} = game, bodies = require(out + '/check/bodies.js')
const {move, quantize, cellOf, climbing, hanging, clinging, dropping, leaping, facing, validAct, JUMP, DUCK, HOLD, SPRINT, STAY, AWAY, PLUS, MINUS, SPENT, CLIMB, HANG, HANG_REACH, LOOSE, LEAP,
  LEFT, BODY, CROUCH, RADIUS, STEP, STEP_UP, GRAVITY, TICK_SECONDS, TICK_MICROS} = walk
const EDGE = 1 / 1024, FULL = 1000, DIRS = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]], says = w => JSON.stringify(w)

// ---- walk.ts on its own ----
const cases = [], none = () => false
const boxed = (x, z) => x >= -8 && x <= 8 && z >= -8 && z <= 8
const cubes = spans => (x, z) => boxed(x, z) ? {base: 0, spans: spans(x, z)} : undefined
const leapsOf = w => walk.rideOf(w).leaps
// Ticks of [mx, mz, act] recorded for the C# copy. hands: whether they are free,
// or that by tick; others: who else is about; wallrun: ticks of it, with jump
// the leap a game gives.
function run(columns, start, inputs, {solid = none, hands = true, others, wallrun = 0, jump, feather = 0} = {}) {
  const free = typeof hands === 'function' ? hands : () => hands
  let was = free(0)
  const lines = ['case', 'hands ' + (was ? 1 : 0)], rule = wallrun ? {ticks: wallrun, damper: 0.2, wall: () => 0, jump} : undefined
  if (rule) lines.push('wr ' + wallrun + ' 0.2')
  if (jump) lines.push(['wj', jump.up, jump.out, jump.push, jump.grace].join(' '))
  if (feather) lines.push('fe ' + feather)
  for (let x = -8; x <= 8; x++) for (let z = -8; z <= 8; z++) {
    if (solid(x, z)) lines.push('b ' + x + ' ' + z)
    const c = columns(x, z)
    if (!c) continue
    lines.push('col ' + x + ' ' + z + ' ' + c.base)
    for (const s of c.spans) lines.push('sp ' + [x, z, s.lo, s.hi].join(' ') + (s.climb ? ' ' + s.climb : ''))
  }
  for (const o of others ?? []) lines.push(['o', o.x, o.z, o.y, o.height, 'open'].join(' '))
  let w = {y: 0, vy: 0, crouch: false, grip: 0, ...start}
  const row = w => [w.x, w.z, w.y, w.vy, w.crouch ? 1 : 0, w.grip ?? 0, w.wallran ?? 0, w.kick ?? 0, w.ride ?? 0].join(' '), used = w => feather ? ' ' + (w.feathered ?? 0) : ''
  lines.push('w ' + row(w))
  const track = [w]
  inputs.forEach(([mx, mz, act = 0], i) => {
    const now = free(i), from = w
    if (now !== was) { lines.push('hands ' + (now ? 1 : 0)); was = now }
    const tick = (mx, mz, act) => move(from, mx, mz, act, solid, columns, now, 0, undefined, rule, feather)
    w = others ? bodies.among(from, mx, mz, act, tick, others, columns, 0, 0) : tick(mx, mz, act)
    w = {...w, grip: w.grip ?? 0}
    if (others) lines.push('w ' + row(from), 'am ' + [mx, mz, act].join(' ') + ' ' + row(w) + used(w))
    else lines.push('mv ' + [mx, mz, act].join(' ') + ' ' + row(w) + used(w))
    track.push(w)
  })
  cases.push(lines.join('\n'))
  // Nothing puts it anywhere: no further than a leap goes in a tick, never inside a cube.
  const most = Math.max(STEP, (jump?.out ?? LEAP.out) * TICK_SECONDS) + 1 / 2048
  track.forEach((w, i) => {
    const h = w.crouch ? CROUCH : BODY
    for (let k = cellOf(w.x - RADIUS + EDGE); k <= cellOf(w.x + RADIUS - EDGE); k++) for (let j = cellOf(w.z - RADIUS + EDGE); j <= cellOf(w.z + RADIUS - EDGE); j++)
      for (const s of columns(k, j)?.spans ?? []) assert.ok(!(s.lo < w.y + h - 1e-9 && s.hi > w.y + STEP_UP + 1e-9), `inside a cube at tick ${i} ${says(w)}`)
    if (i) assert.ok(Math.abs(w.x - track[i - 1].x) <= most && Math.abs(w.z - track[i - 1].z) <= most, `across too far at tick ${i} ${says(track[i - 1])} ${says(w)}`)
  })
  return track
}
const repeat = (n, input) => Array.from({length: n}, () => input)
const end = track => track.at(-1)
// A wall toward DIRS[d], from the cells at 1 on, and a walker against it.
const toward = (d, spans) => cubes((x, z) => x * DIRS[d][0] + z * DIRS[d][1] >= 1 ? spans : [])
const against = d => ({x: DIRS[d][0] * (0.5 - RADIUS), z: DIRS[d][1] * (0.5 - RADIUS)})
const into = (d, act = 0) => [DIRS[d][0] * FULL, DIRS[d][1] * FULL, act]
const FACES = 15, other = d => d % 2 ? d + 1 : d - 1
// How far out from the face toward d.
const outward = (d, a, b) => -(DIRS[d][0] * (b.x - a.x) + DIRS[d][1] * (b.z - a.z))
const along = (d, a, b) => Math.abs(DIRS[d][0] ? b.z - a.z : b.x - a.x)
// From track[i] to the next: the first tick of a leap, and the ones it is carried through.
function leapt(track, i, d, {out = LEAP.out, push = LEAP.push, before = 0} = {}) {
  const was = track[i], first = track[i + 1], step = quantize(out * TICK_SECONDS)
  assert.ok(clinging(was.grip), 'held on until then ' + says(was))
  assert.deepEqual([first.grip, leaping(first.kick ?? 0), leapsOf(first)], [climbing(was.grip) ? SPENT : 0, other(d), before + 1], 'lets go in a leap ' + says(first))
  assert.ok(first.vy < 0 && first.y <= was.y, 'no higher for it')
  for (let n = 1; n <= push; n++) {
    const a = track[i + n - 1], b = track[i + n]
    assert.ok(Math.abs(outward(d, a, b) - step) < 1 / 1024, `tick ${n} straight out ${says(a)} ${says(b)}`)
    assert.equal(along(d, a, b), 0, 'and no other way')
    if (n > 1) assert.ok(Math.abs(b.vy - a.vy + GRAVITY * TICK_SECONDS) < 1e-3, 'falling as anybody does')
  }
}
const tall = d => toward(d, [{lo: 0, hi: 7, climb: FACES}])

// 1. Climbing.
{
  for (let d = 1; d <= 4; d++) {
    const on = into(d, HOLD), climb = [into(d, JUMP | HOLD), ...repeat(20, on)]
    const only = run(tall(d), against(d), climb)
    assert.ok(only.slice(1).every(w => climbing(w.grip) && !leapsOf(w)), 'the press it began with, and jump held on, only climb')
    // Whatever way is asked for then, and with the run key or not.
    for (const [mx, mz] of [into(d), [0, 0], into(other(d)), [DIRS[d][1] * FULL, DIRS[d][0] * FULL], [700, -700]]) for (const extra of [0, SPRINT, AWAY]) {
      const track = run(tall(d), against(d), [...climb, [mx, mz, JUMP | HOLD | extra], ...repeat(30, into(d, HOLD))])
      leapt(track, climb.length, d)
      const landed = track.findIndex((w, i) => i > climb.length + 1 && w.vy === 0)
      assert.ok(landed > 0 && track.slice(climb.length + 1, landed).every(w => w.grip === SPENT), 'and takes hold of nothing before it lands')
      assert.equal(leapsOf(track[landed]), 0)
    }
  }
  // Caught in the air: a press in the air before the catch, held on, is the one it began with.
  const air = run(tall(1), {x: -0.4, z: 0}, [into(1, JUMP | HOLD), ...repeat(12, into(1, HOLD)), into(1, JUMP | HOLD), ...repeat(8, into(1, HOLD))])
  const caught = air.findIndex(w => climbing(w.grip))
  assert.ok(caught > 1 && air.slice(caught, 14).every(w => climbing(w.grip)), 'caught, and climbs on')
  leapt(air, 13, 1)
  notes.push('climbers go straight out on the next press, in every direction')
}
// 2. Letting jump go first.
{
  const up = [into(1, JUMP | HOLD), ...repeat(9, into(1, HOLD))]
  for (let still = 0; still <= LOOSE + 2; still++) for (const [mx, mz] of [[FULL, 0], [0, 0], [-FULL, 0]]) {
    const track = run(tall(1), against(1), [...up, ...repeat(still, [mx, mz, 0]), [mx, mz, JUMP | HOLD], ...repeat(8, [mx, mz, HOLD])])
    if (still <= LOOSE) {
      assert.ok(track.slice(10, 11 + still).every(w => w.y === track[10].y && climbing(w.grip)), 'still while it may')
      leapt(track, 10 + still, 1)
    } else {
      assert.equal(track[10 + LOOSE + 1].grip, SPENT, 'fell ' + LOOSE + ' ticks on')
      assert.ok(track.every(w => !leapsOf(w)) && track[11 + still].grip === SPENT, 'and a press is too late')
    }
  }
  // Held again without a press it climbs on.
  const on = run(tall(1), against(1), [...up, ...repeat(2, into(1)), ...repeat(4, into(1, HOLD))])
  assert.ok(end(on).y > on[10].y && end(on).grip === CLIMB + 1)
  // Ducking, or something in hand, lets go at once in that moment too.
  for (const [act, hands] of [[DUCK, true], [0, i => i < 11]]) assert.equal(run(tall(1), against(1), [...up, into(1), into(1, act)], {hands})[12].grip, SPENT)
  notes.push(`${LOOSE * TICK_SECONDS} s to press again after letting go`)
}
// 3. Where it can't.
{
  const up = [into(1, JUMP | HOLD), ...repeat(9, into(1, HOLD))], press = into(1, JUMP | HOLD)
  // A wall close behind, with room for a tick of it or without: out as far as it goes, or it climbs on.
  const shaft = cubes(x => x >= 1 ? [{lo: 0, hi: 7, climb: FACES}] : x <= -1 ? [{lo: 0, hi: 7}] : [])
  const narrow = run(shaft, {x: 0.5 - RADIUS, z: 0}, [...up, press, ...repeat(4, into(1, HOLD))])
  leapt(narrow, 10, 1, {push: 1})
  assert.ok(narrow.every(w => w.x >= -0.5 + RADIUS), 'never through the wall behind')
  const tight = run(shaft, {x: 0.5 - RADIUS, z: 0}, [...up, press, ...repeat(3, into(1, HOLD))], {wallrun: 60, jump: {up: 7.5, out: 9, push: 6, grace: 3}})
  assert.ok(tight.slice(1).every(w => climbing(w.grip) && w.x === 0.5 - RADIUS && !leapsOf(w)) && end(tight).y > tight[10].y, 'climbs on ' + says(end(tight)))
  // Somebody there: round nobody, it climbs on; behind, but higher, they are in nobody's way.
  const before = run(tall(1), against(1), up)
  const behind = y => [{key: 'b', x: before[10].x - 0.75, z: 0, y, height: BODY}]
  const kept = run(tall(1), against(1), [...up, press, into(1, HOLD)], {others: behind(before[10].y)})
  assert.ok(kept.slice(1).every(w => climbing(w.grip) && !leapsOf(w)) && end(kept).y > kept[10].y, 'climbs on ' + says(end(kept)))
  leapt(run(tall(1), against(1), [...up, press, ...repeat(6, into(1, HOLD))], {others: behind(before[10].y + 3)}), 10, 1)
  // Nothing in hand but a weapon drawn on that very tick.
  assert.equal(run(tall(1), against(1), [...up, press], {hands: i => i < 10})[11].grip, SPENT)
  assert.ok(!leapsOf(run(tall(1), against(1), [...up, into(1, JUMP | HOLD | DUCK)])[11]), 'nor ducking')
  notes.push('none into a wall or somebody, with full hands or ducking')
}
// 4. Hanging.
{
  const {base, high} = {base: 0, high: 4}
  const block = (lo, hi) => ({lo, hi}), hung = (d, y = high - HANG_REACH, crouch = false) => ({...against(d), y, vy: 0, crouch, grip: HANG + d})
  const whole = d => toward(d, [block(base, high)]), stacked = d => toward(d, [block(0, 1), block(1, 2), block(2, 3), block(3, 4)])
  const shelf = d => toward(d, [block(3, 4)]), gap = d => toward(d, [block(0, 2), block(3, 4)]), deep = d => toward(d, [block(1, 4)])
  for (let d = 1; d <= 4; d++) {
    for (const wall of [whole, stacked, deep]) for (const way of [[0, 0], into(other(d)), into(d)]) {
      const track = run(wall(d), hung(d), [[0, 0, 0], [way[0], way[1], JUMP | HOLD | AWAY], ...repeat(20, [0, 0, HOLD])])
      leapt(track, 1, d)
      assert.ok(track.slice(2).every(w => !hanging(w.grip)), 'and is out of its reach')
    }
    // Looking at it: an ordinary jump straight up, which with jump held goes on up onto it.
    for (const wall of [whole, stacked, deep]) {
      const track = run(wall(d), hung(d), [[0, 0, 0], [0, 0, JUMP], ...repeat(7, [0, 0, 0])]), jump = run(cubes(() => []), {x: 0, z: 0}, [[0, 0, JUMP], ...repeat(7, [0, 0, 0])])
      jump.slice(1).forEach((w, i) => assert.ok(Math.abs(track[i + 2].y - 2 - w.y) < 1 / 1024 && track[i + 2].vy === w.vy && !track[i + 2].grip, 'as from the ground ' + says(track[i + 2])))
      assert.ok(track.every(w => !leapsOf(w) && w.x === track[0].x && w.z === track[0].z))
      for (const way of [[0, 0], into(d)]) {
        const on = run(wall(d), hung(d), [[way[0], way[1], JUMP | HOLD], ...repeat(30, [way[0], way[1], HOLD])]); assert.ok(on.every(w => !leapsOf(w)) && end(on).y === high && !end(on).grip, 'and up onto it ' + says(end(on)))
      }
      // With nothing asked for it comes down on the same ledge, no higher and no lower.
      const back = run(wall(d), hung(d), [[0, 0, JUMP], ...repeat(20, [0, 0, 0])]); assert.deepEqual([end(back).grip, end(back).y], [HANG + d, high - HANG_REACH])
    }
    // With nothing under what it holds: a pull up, as ever.
    for (const [wall, bits] of [[shelf, AWAY], [gap, AWAY], [gap, 0], [shelf, PLUS], [gap, MINUS]]) {
      const track = run(wall(d), hung(d), [[0, 0, 0], [0, 0, JUMP | HOLD | bits], ...repeat(20, [0, 0, HOLD])])
      assert.ok(track.every(w => !leapsOf(w)) && end(track).y === high && end(track).grip === 0, 'pulls up ' + says(end(track)))
    }
    // Ducking drops, looking away or not, and so does something in hand.
    for (const bits of [DUCK, DUCK | JUMP | HOLD | AWAY]) {
      const track = run(whole(d), hung(d), [[0, 0, bits], ...repeat(3, [0, 0, 0])])
      assert.ok(dropping(track[1].grip) && track.every(w => !leapsOf(w)), 'drops')
    }
    assert.ok(!leapsOf(run(whole(d), hung(d), [[0, 0, JUMP | HOLD | AWAY]], {hands: false})[1]))
  }
  // Jump held on from the catch is no press.
  for (const bits of [0, AWAY, PLUS, MINUS]) assert.ok(run(whole(1), hung(1), repeat(12, [0, 0, HOLD | bits])).every(w => !leapsOf(w) && w.y === high - HANG_REACH && w.grip === HANG + 1))
  // The duck it went over the edge with, still down: out, as low as it is.
  leapt(run(whole(1), hung(1, undefined, true), [[0, 0, DUCK], [0, 0, DUCK | JUMP | HOLD | AWAY], ...repeat(6, [0, 0, DUCK])]), 1, 1)
  // Halfway up a pull a press for another way is none: it goes on up.
  const half = run(shelf(1), hung(1), [[0, 0, JUMP | HOLD], ...repeat(2, [0, 0, HOLD]), [0, 0, JUMP | HOLD | AWAY], ...repeat(20, [0, 0, HOLD])]); assert.ok(half.every(w => !leapsOf(w)) && end(half).y === high)
  // No room out there, or somebody: up.
  const shaft = cubes(x => x >= 1 ? [block(0, 4)] : x <= -1 ? [block(0, 6)] : [])
  const near = run(shaft, hung(1), [[0, 0, JUMP | HOLD | AWAY], ...repeat(20, [0, 0, HOLD])], {wallrun: 60, jump: {up: 7.5, out: 9, push: 6, grace: 3}})
  assert.ok(near.every(w => !leapsOf(w)) && end(near).y === high, 'no room: up ' + says(end(near)))
  const held = run(whole(1), hung(1), [[0, 0, JUMP | HOLD | AWAY], ...repeat(20, [0, 0, HOLD])], {others: [{key: 'b', x: 0.5 - RADIUS - 0.75, z: 0, y: 2, height: BODY}]})
  assert.ok(held.every(w => !leapsOf(w)) && end(held).y === high, 'somebody in the way: up ' + says(end(held)))
  // Which way it looks: a quarter of the way round each.
  for (let d = 1; d <= 4; d++) for (let deg = 0; deg < 360; deg += 5) {
    if (deg % 90 === 45) continue
    const a = deg * Math.PI / 180, x = Math.sin(a), z = Math.cos(a), at = x * DIRS[d][0] + z * DIRS[d][1], side = DIRS[d][0] ? z : x
    const bits = at > Math.SQRT1_2 ? 0 : at < -Math.SQRT1_2 ? AWAY : side > 0 ? PLUS : MINUS
    assert.equal(facing(d, x * 3, z * 3), bits, d + ' at ' + deg)
    cases.push(['looks', HANG + d, deg, bits].join(' '))
  }
  cases.push('looks ' + (CLIMB + 1) + ' 270 0')
  assert.ok(!facing(1, 0, 0) && [AWAY, PLUS, MINUS].every(b => validAct(b | JUMP | HOLD)) && !validAct(STAY) && !validAct(128) && !validAct(PLUS | MINUS) && !validAct(AWAY | PLUS))
  notes.push('hanging: over a block out with the back turned and up looking at it, else a pull')
}
// 5. Wallrunning's: none used, and a game's own leap.
{
  const up = [into(1, JUMP | HOLD), ...repeat(9, into(1, HOLD))], jump = {up: 9, out: 5, push: 4, grace: 3}
  const leap = [...up, into(1, JUMP | HOLD), ...repeat(8, [0, 0, HOLD])]
  for (const rule of [{wallrun: 60}, {wallrun: 60, jump}, {wallrun: 5, jump}]) {
    const track = run(tall(1), against(1), leap, rule)
    leapt(track, 10, 1, rule.jump ?? {})
    assert.ok(track.every(w => !w.wallran), 'costs none')
  }
  // Feathering starts the tick after, from a climb and from a pull up a ledge alike.
  const wall = toward(1, [{lo: 0, hi: 4}]), pull = {...against(1), y: 4 - HANG_REACH, grip: HANG + 1}
  for (const [columns, from, inputs, at] of [[tall(1), against(1), leap, 10], [wall, pull, [...repeat(3, [0, 0, HOLD]), [0, 0, JUMP | HOLD | AWAY], ...repeat(8, [0, 0, HOLD])], 3]]) {
    const track = run(columns, from, inputs, {feather: 60})
    assert.ok(track.slice(0, at + 2).every(w => !w.feathered) && track[at + 1].vy === -1 / 4096 - GRAVITY * TICK_SECONDS, 'none on the tick it lets go ' + says(track[at + 1]))
    assert.ok(track[at + 2].feathered === 1 && Math.abs(track[at + 2].vy - track[at + 1].vy + GRAVITY / 2 * TICK_SECONDS) < 1e-3, 'then half the gravity ' + says(track[at + 2]))
  }
  // From one to the next across a shaft wide enough: spent, until the floor.
  const chimney = cubes(x => x >= 1 || x <= -3 ? [{lo: 0, hi: 7, climb: FACES}] : [])
  const across = run(chimney, against(1), [...up, into(1, JUMP | HOLD), ...repeat(16, into(2, HOLD))])
  leapt(across, 10, 1)
  const floor = across.findIndex((w, i) => i > 11 && w.vy === 0 && w.y === 0)
  assert.ok(floor > 11 && across[floor - 1].x < -1 && across.slice(11, floor).every(w => w.grip === SPENT), 'takes hold of nothing across ' + floor)
  notes.push('no wallrunning used, feathering from the next tick, a game\'s own leap taken')
}
// Seeded wandering among ladders and ledges, pressing jump whenever, alone.
{
  let seed = 7, leaps = 0, climbs = 0, hangs = 0
  const random = () => (seed = Math.imul(seed, 1103515245) + 12345 & 0x7fffffff) / 0x7fffffff
  for (let n = 0; n < 24; n++) {
    const heights = new Map()
    const columns = cubes((x, z) => { const key = x * 100 + z; if (!heights.has(key)) heights.set(key, [[], [], [], [{lo: 0, hi: 3}], [{lo: 0, hi: 5, climb: FACES}], [{lo: 2, hi: 3}], [{lo: 0, hi: 4, climb: FACES}]][Math.floor(random() * 7)]); return x || z ? heights.get(key) : [] })
    const fence = (x, z) => Math.abs(x) >= 7 || Math.abs(z) >= 7, inputs = []
    while (inputs.length < 300) {
      const a = random() * 7, m = [Math.round(FULL * Math.cos(a)), Math.round(FULL * Math.sin(a))], away = random() < 0.5 ? AWAY : 0
      inputs.push([...m, JUMP | HOLD | away], ...repeat(3 + Math.floor(random() * 12), [...m, HOLD]))
      if (random() < 0.5) inputs.push(...repeat(1 + Math.floor(random() * 5), [...m, random() < 0.2 ? DUCK : 0]))
    }
    const track = run(columns, {x: 0, z: 0}, inputs, {solid: fence, wallrun: n % 3 ? 60 : 0, jump: n % 3 === 2 ? {up: 7.5, out: 6, push: 6, grace: 3} : undefined})
    track.forEach((w, i) => {
      const p = track[i - 1]
      if (!p) return
      if (leapsOf(w) > leapsOf(p) && clinging(p.grip)) leaps++
      if (climbing(w.grip) && !climbing(p.grip)) climbs++
      if (hanging(w.grip) && !hanging(p.grip)) hangs++
      assert.ok(!(p.grip === SPENT && clinging(w.grip) && p.vy !== 0), 'spent hands take nothing ' + says([p, w]))
    })
  }
  assert.ok(leaps > 20 && climbs > 20 && hangs > 5, 'saw them all: ' + [leaps, climbs, hangs])
  notes.push(`${leaps} leaps off ${climbs} climbs and ${hangs} hangs wandering`)
}
if (casesOut) fs.writeFileSync(casesOut, cases.join('\n') + '\n')

// ---- The module ----
{
  const ids = {}, id = name => ids[name] ??= {name, isEqual(o) { return o === this }, toHexString() { return 'c0ffee' + name }}
  const room = 'alpha', {api, client, timer, db} = game, {perform, characterOf, sceneOf} = api.inside
  let clock = 1_000_000n
  const a = client(id('A')), b = client(id('B')), who = id('A')
  const tick = (camps = false) => {
    clock += TICK_MICROS; for (const c of [a, b]) c.timestamp.microsSinceUnixEpoch = clock
    if (camps) { const row = db.campClock.roomId.find(room); if (row) api.campTurn(timer(clock), {clock: row}) }
  }
  tick(); api.joinRoom(a, {roomId: room, intent: 'host'}); api.joinRoom(b, {roomId: room, intent: 'join'})
  for (let i = 0; i < 24; i++) tick(true)
  const s = sceneOf(timer(clock), room), unit = [...db.campUnit.iter()].find(u => u.camp === 'ember')?.key
  assert.ok(unit, 'ember sent its fighter')
  const player = {key: 'player:' + who.toHexString(), body: () => db.motion.identity.find(who),
    go: (mx, mz, act) => api.stepIntent(a, {sequence: player.body().sequence + 1, mx, mz, act}),
    set(at) {
      const cell = {x: cellOf(at.x), z: cellOf(at.z)}
      db.player.identity.update({...db.player.identity.find(who), ...cell, health: 20})
      db.explorer.identity.update({...db.explorer.identity.find(who), ...cell, readyAt: 0n, downUntil: 0n, nextStep: 0n})
      db.motion.identity.update({...player.body(), vy: 0, crouch: false, grip: 0, ...at})
    }}
  const npc = {key: 'npc:' + unit, body: () => db.npcBody.key.find(unit),
    go: (mx, mz, bits) => perform(timer(clock), characterOf(timer(clock), npc.key), {act: 'walk', mx, mz, bits}),
    set(at) {
      db.npc.key.update({...db.npc.key.find(unit), x: cellOf(at.x), z: cellOf(at.z), health: 20})
      db.npcBody.key.update({...db.npcBody.key.find(unit), vy: 0, crouch: false, grip: 0, readyAt: 0n, downUntil: 0n, equipment: '', ...at})
    }}
  // The west side of the tower that stands there on this seed, from the ground beside it.
  const beside = {x: -19 + 0.5 - RADIUS, z: -28, y: 0}, wall = s.columns(-18, -28)
  assert.ok(!s.columns(-19, -28) && wall.spans.some(p => p.lo === wall.base && p.hi - p.lo === 3 && p.climb), 'a climbable wall there')
  // Its top, from the ground outside.
  const top = Math.max(...wall.spans.map(p => p.hi)) - wall.base
  // The leaps of whoever, as anybody in it is told.
  const told = key => api.wallrideInMyRoom(b).find(r => r.key === key)?.leaps ?? 0
  const on = [FULL, 0, HOLD]
  for (const [how, c] of [['a player', player], ['an NPC', npc]]) for (const [what, from, inputs] of [
    ['climbing', {}, [[FULL, 0, JUMP | HOLD], ...repeat(8, on), [FULL, 0, 0], [FULL, 0, 0], [FULL, 0, JUMP | HOLD], ...repeat(6, on)]],
    ['hanging', {y: top - HANG_REACH, grip: HANG + 1}, [[0, 0, 0], [0, 0, JUMP | HOLD | AWAY], ...repeat(6, [0, 0, 0])]]]) {
    (c === npc ? player : npc).set({x: -28, z: -20, y: 0}); c.set({...beside, ...from})
    let w = {...beside, vy: 0, crouch: false, grip: 0, ...from}, leaps = 0
    inputs.forEach(([mx, mz, act], i) => {
      tick(); c.go(mx, mz, act)
      w = move(w, mx, mz, act, s.solid, s.columns, true)
      const b = c.body()
      assert.deepEqual([b.x, b.z, b.y, b.vy, b.grip], [w.x, w.z, w.y, w.vy, w.grip ?? 0], `${how} ${what} is walk.ts's at tick ${i}`)
      assert.equal(told(c.key), leapsOf(w), `${how} ${what}: everybody is told of it at tick ${i}`)
      leaps = Math.max(leaps, leapsOf(w))
    })
    assert.ok(leaps === 1 && w.x < beside.x - 1, `${how} ${what} leaps out ${says(w)}`)
  }
  notes.push('a player and an NPC leap off a tower with the real reducers, told to the room')
}
console.log('PASS holdleap: ' + notes.join(', '))
