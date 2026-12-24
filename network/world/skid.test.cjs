// Sliding along the ground (walk.ts skids): crouch pressed on the move carries a
// character on the way it was going, for every character. First walk.ts and
// bodies.ts on their own over hand-made blocks, then the module's real reducers,
// for a player and for an NPC of a camp:
//   1. off a walk and off a sprint: as fast as it went, the way it went, slower
//      by the same every tick until it rests, then crouched like anybody; and it
//      is the last tick's own move that counts, whatever is let go of or asked for
//      as crouch is pressed, and none where that went nowhere;
//   2. nothing pressed or looked at meanwhile changes a bit of it;
//   3. crouch let go at any tick ends it, onto the feet or on into the sprint;
//   4. standing still, crouched already or coming down with crouch held: no slide;
//   5. walls ahead and along the way, curbs, people, and roofs too low to stand
//      under, below which it stays down;
//   6. edges: into a hang with free hands, else off them, on its feet; ground
//      that hasn't arrived and steep ground stop it;
//   7. over blocks at random it only ever gets slower, through nothing;
//   8. the server's rows: what everybody sees, what its own client is told and
//      replays from any tick, and attacks as after any other tick.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/skid.test.cjs [CASES_OUT]
// CASES_OUT, if given, receives cases the C# StaticVoidWalk and StaticVoidBodies
// must match exactly (tools/world/WalkParity.cs).
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const world = __dirname, casesOut = process.argv[2], notes = []
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'skid-'))
{
  fs.writeFileSync(path.join(out, 'rules.ts'), fs.readFileSync(path.join(world, 'fixtures/block-rules.ts'), 'utf8') +
    '\nexport const sprint = {recoveryMicros:350_000n};\nexport const skills = {sprint:1, wallrun:3, feather:3};\n')
  const pack = JSON.parse(fs.readFileSync(path.join(world, 'fixtures/tower-world.json'), 'utf8'))
  const wave = [{creature: 'runner', equipment: 'sword', count: 1, health: 20, skills: {sprint: 1, wallrun: 3, feather: 3}}], far = {landmark: {min: 9, max: 14}, root: true, radius: 2, flatten: true}
  pack.structures.push({id: 10, name: 'ember-camp', ...far}, {id: 11, name: 'tide-camp', ...far})
  pack.camps = [{name: 'ember', structure: 'ember-camp', enemies: ['tide'], muster: [{x: 0, z: 0}], wave, first: 1, every: 3600, cap: 1},
    {name: 'tide', structure: 'tide-camp', muster: [{x: 0, z: 0}], wave, first: 1, every: 3600, cap: 1}]
  fs.writeFileSync(path.join(out, 'World.json'), JSON.stringify(pack))
  require('./stage.cjs').stage(out, {rules: path.join(out, 'rules.ts'), world: path.join(out, 'World.json'), catalog: path.join(world, 'fixtures/tower-tiles.json')})
  const program = ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'bodies'].map(f => out + '/src/' + f + '.ts'),
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
  const errors = ts.getPreEmitDiagnostics(program)
  assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
  program.emit()
}
const game = require('./test-module.cjs')(out), {walk} = game, bodies = require(out + '/check/bodies.js')
const {move, run: legs, cellOf, rideOf, hanging, clinging, keeping, sprinted, ran: winds, heading, JUMP, DUCK, HOLD, SPRINT, AWAY, PLUS, MINUS, SKID, SKIDS, BODY, CROUCH, RADIUS, STEP,
  CROUCH_STEP, STEP_UP, HANG_REACH, SLIDE_BRAKE, SPEED, PACE, TICK_SECONDS, TICK_MICROS, WALLRUN_DAMPER} = walk
const EDGE = 1 / 1024, BIT = 4 / 4096, FALLING = -1 / 4096, WALL = 0.5 - RADIUS, LOSS = SLIDE_BRAKE * TICK_SECONDS / SPEED
const PLAYERS = {sprint: 1, acceleration: 0, juke: 0}, FAST = {sprint: 10, acceleration: 10, juke: 10}

// ---- walk.ts and bodies.ts on their own ----
const cases = [], none = () => false, LOW = {x: -8, z: -8}, HIGH = {x: 20, z: 8}
const boxed = (x, z) => x >= LOW.x && x <= HIGH.x && z >= LOW.z && z <= HIGH.z
const cubes = spans => (x, z) => boxed(x, z) ? {base: 0, spans: spans(x, z)} : undefined
const block = (lo, hi, climb) => climb ? {lo, hi, climb} : {lo, hi}
// Ticks of [mx, mz, act] from a start, recorded for the C# copy, as a player's
// client and the server both take them: with every skill there is. speed: of a
// sprint in a game of one speed, in place of the skills.
function run(columns, start, inputs, {hands = true, speed = 0, skills = speed ? undefined : PLAYERS, others, solid = none} = {}) {
  const step = speed * TICK_SECONDS, wallrun = {ticks: 60, damper: WALLRUN_DAMPER, wall: () => 0, jump: walk.LEAP}, feather = 60
  const lines = ['case', 'hands ' + (hands ? 1 : 0), 'sprint ' + step, 'wr 60 ' + WALLRUN_DAMPER, ['wj', walk.LEAP.up, walk.LEAP.out, walk.LEAP.push, walk.LEAP.grace].join(' '), 'fe ' + feather]
  if (skills) lines.push('skills ' + [skills.sprint, skills.acceleration, skills.juke, 15].join(' '))
  const walls = (x, z) => boxed(x, z) && solid(x, z)
  for (let x = LOW.x; x <= HIGH.x; x++) for (let z = LOW.z; z <= HIGH.z; z++) {
    if (walls(x, z)) lines.push('b ' + x + ' ' + z)
    const c = columns(x, z)
    if (!c) continue
    lines.push('col ' + x + ' ' + z + ' ' + c.base)
    for (const s of c.spans) lines.push('sp ' + [x, z, s.lo, s.hi].join(' ') + (s.climb ? ' ' + s.climb : ''))
  }
  for (const o of others ?? []) lines.push(['o', o.x, o.z, o.y, o.height, 'open'].join(' '))
  let w = {x: 0, z: 0, y: 0, vy: 0, crouch: false, grip: 0, ...start}
  const row = w => [w.x, w.z, w.y, w.vy, w.crouch ? 1 : 0, w.grip ?? 0, w.wallran ?? 0, w.kick ?? 0, w.ride ?? 0, w.pace ?? 0, w.way ?? 0, w.feathered ?? 0, w.speed ?? 0, w.course ?? 0].join(' ')
  lines.push('w ' + row(w))
  const track = [w]
  for (const [mx, mz, act = 0] of inputs) {
    w = legs(w, mx, mz, act, {step, skills, turnRate: 15}, (at, act, step, mx, mz) => {
      const tick = (mx, mz, act) => move(at, mx, mz, act, walls, columns, hands, step, undefined, wallrun, feather)
      return others ? bodies.among(at, mx, mz, act, tick, others, columns, step, 0) : tick(mx, mz, act)
    })
    w = {...w, grip: w.grip ?? 0}; lines.push('ru ' + [mx, mz, act].join(' ') + ' ' + row(w)); track.push(w)
  }
  cases.push(lines.join('\n'))
  return track
}
const repeat = (n, input) => Array.from({length: n}, () => input), says = w => JSON.stringify(w), end = track => track.at(-1)
const slides = w => w.crouch && rideOf(w).state === SKIDS, times = w => (w.pace ?? 0) / PACE, far = (a, b) => Math.hypot(b.x - a.x, b.z - a.z)
// Down off a curb askew, a head may be a step too high for a tick (as on any walk).
const inside = (columns, w, h, others = []) => {
  for (let k = cellOf(w.x - RADIUS + EDGE); k <= cellOf(w.x + RADIUS - EDGE); k++) for (let j = cellOf(w.z - RADIUS + EDGE); j <= cellOf(w.z + RADIUS - EDGE); j++)
    for (const s of columns(k, j)?.spans ?? []) if (s.lo < w.y + h - (w.y % 1 ? STEP_UP : EDGE) && s.hi > w.y + STEP_UP + 1e-9) return true
  return others.some(o => Math.hypot(w.x - o.x, w.z - o.z) < 2 * RADIUS - .001 && o.y < w.y + h - .001 && o.y + o.height > w.y + .001)
}
// The rules every track keeps: in nobody and nothing, a pace while crouched only on a slide, and a slide says so.
function sound(columns, track, what, others) {
  track.forEach((w, i) => {
    assert.ok(!inside(columns, w, w.crouch ? CROUCH : BODY, others), `${what}: inside something at tick ${i} ${says([track[i - 1], w])}`)
    assert.equal(w.crouch && (w.pace ?? 0) > 0, slides(w), `${what}: at tick ${i} ${says(w)}`)
    if (slides(w)) assert.ok(w.vy === 0 && !w.grip, what + ': on the ground')
  })
  return track
}
const flat = cubes(() => []), walkOn = repeat(4, [1000, 0]), sprintOn = n => repeat(n, [1000, 0, SPRINT])

assert.deepEqual([walk.validAct(DUCK | SPRINT), walk.validAct(SKID), walk.validAct(DUCK | SKID)], [true, false, false], 'that somebody slides is not for a client to say')

// 1. Off a walk and off a sprint, every way: how fast, how far, where to and how it ends.
{
  const ways = []
  for (const [what, before, press, opts] of [
    ['a walk', [1000, 0], [1000, 0, DUCK], {}], ['a slow walk', [300, 400], [300, 400, DUCK], {}], ['a walk askew', [-600, 800], [-600, 800, DUCK], {}],
    ['a sprint', [1000, 0, SPRINT], [1000, 0, SPRINT | DUCK], {}], ['a sprint askew', [707, -707, SPRINT], [707, -707, SPRINT | DUCK], {}],
    ['a sprint at one speed', [0, 1000, SPRINT], [0, 1000, SPRINT | DUCK], {speed: 6}], ['a fast sprint', [1000, 0, SPRINT], [1000, 0, SPRINT | DUCK], {skills: FAST}]]) {
    const n = 12, start = {x: before[0] > 0 ? -7 : 7, z: before[1] > 0 ? -7 : before[1] < 0 ? 7 : 0}
    const track = sound(flat, run(flat, start, [...repeat(n, before), ...repeat(170, press)], opts), what), was = track[n], went = far(track[n - 1], was) / STEP
    const at = track.findIndex(slides), rests = track.findIndex((w, i) => i > n && !slides(w)), slid = track.slice(n, rests + 1)
    assert.equal(at, n + 1, what + ': from the press on')
    assert.ok(track.slice(1, n + 1).every(w => !w.crouch) && track.slice(at).every(w => w.crouch && w.y === 0), what + ': down as long as it is held')
    // The first tick is as fast as the last one on its feet, each after that slower by the same.
    const first = far(track[n], track[at]) / STEP; assert.ok(Math.abs(first - went) < .01, `${what}: ${went} then ${first}`)
    for (let i = 2; i < slid.length - 1; i++) assert.ok(Math.abs((far(slid[i - 1], slid[i]) - far(slid[i], slid[i + 1])) / STEP - LOSS) < .015 || i === slid.length - 2, `${what}: the same less each tick, at ${i}`)
    assert.ok(Math.abs(slid.length - 1 - Math.ceil(first / LOSS)) <= 1, `${what}: ${slid.length - 1} ticks`)
    const [dx, dz] = [end(slid).x - was.x, end(slid).z - was.z], full = Math.hypot(before[0], before[1])
    assert.ok(Math.abs(dx * before[1] - dz * before[0]) / full < .03, what + ': straight on')
    assert.ok(Math.abs(far(was, end(slid)) - STEP * first * (first / LOSS + 1) / 2) < .1, what + ': as far as that takes it')
    // At rest it is crouched like anybody else, and goes at a crawl.
    assert.ok(Math.abs(far(track[rests], track[rests + 1]) - CROUCH_STEP * Math.min(1, full / 1000)) < BIT && !end(track).pace && !end(track).ride, what + ': then a crawl')
    ways.push(`${far(was, end(slid)).toFixed(1)} cells off ${what}`)
  }
  notes.push(ways.join(', '))
}
// And from what it did in the last tick, not from what is asked for as crouch is
// pressed: the same slide with every key let go, turned about or a sprint only
// now, off a walk and a sprint, and none for whoever got nowhere.
{
  const rest = repeat(45, [0, 0, DUCK]), keys = [[0, 0, 0], [-1000, 0, 0], [0, 1000, 0], [0, -1000, SPRINT], [-700, 700, SPRINT], [1000, 0, SPRINT], [300, 0, 0]], alike = (track, usual, n, what) => assert.deepEqual(track.slice(n + 1), usual.slice(n + 1), what)
  for (const [what, before, n, opts] of [['a walk', [1000, 0], 6, {}], ['a walk askew', [-600, 800], 6, {}], ['a slow walk', [0, -400], 6, {}], ['a sprint', [1000, 0, SPRINT], 20, {}], ['a sprint askew', [707, -707, SPRINT], 20, {}],
    ['a sprint at one speed', [0, 1000, SPRINT], 15, {speed: 6}], ['a fast sprint', [1000, 0, SPRINT], 9, {skills: FAST}], ['a sprint, hands full', [1000, 0, SPRINT], 20, {hands: false}]]) {
    const start = {x: before[0] > 0 ? -7 : 7, z: before[1] > 0 ? -7 : before[1] < 0 ? 7 : 0}
    const usual = sound(flat, run(flat, start, [...repeat(n, before), [before[0], before[1], (before[2] ?? 0) | DUCK], ...rest], opts), what), was = usual[n], went = far(usual[n - 1], was)
    assert.ok(slides(usual[n + 1]) && Math.abs(far(was, usual[n + 1]) - went) < 2 * BIT && Math.abs(was.speed / PACE - went / STEP) < 1e-6, what + ': as fast as its last tick')
    for (const [k, key] of keys.entries()) {
      alike(run(flat, start, [...repeat(n, before), [key[0], key[1], key[2] | DUCK], ...rest], opts), usual, n, `${what}: other keys with the press, ${k}`)
      // Turned the tick before, it goes the new way: that is how it went last.
      if (k !== 2) continue
      const turned = run(flat, start, [...repeat(n, before), [0, 1000, 0], [0, 0, DUCK], ...rest], opts)
      assert.ok(slides(turned[n + 2]) && turned[n + 2].way === 0 && turned[n + 2].x === turned[n + 1].x, what + ': the way of the tick before')
    }
    // A tick on its feet with no key between, and it stands.
    const stood = run(flat, start, [...repeat(n, before), [0, 0], [before[0], before[1], (before[2] ?? 0) | DUCK]], opts); assert.ok(end(stood).crouch && !slides(end(stood)) && !stood[n + 1].speed, what + ': stopped by then')
  }
  // Setting off and crouching in one, and pushing at a wall or somebody without getting anywhere: ordinary crouch.
  const wall = cubes(x => x >= 2 ? [block(0, 6)] : []), cube = cubes(x => x >= 2 ? [block(0, 1)] : [])
  for (const act of [0, SPRINT]) for (const press of [[1000, 0], [0, 0], [0, 1000], [-1000, 0]]) for (const opts of [{}, {speed: 6}, {skills: FAST}, {speed: 15, hands: false}]) {
    const off = run(flat, {x: 0}, [[press[0], press[1], act | DUCK], ...repeat(6, [press[0], press[1], act | DUCK])], opts); assert.ok(off.slice(1).every(w => w.crouch && !slides(w)), 'from standing: ' + says(off[1]))
    for (const [columns, others] of [[wall], [cube], [flat, [{x: 2 - RADIUS - .2, z: 0, y: 0, height: BODY}]]]) {
      const track = run(columns, {x: 0}, [...repeat(14, [1000, 0, act]), [press[0], press[1], act | DUCK], ...repeat(6, [0, 0, DUCK])], {...opts, others}), at = track[14]
      assert.ok(at.x > .85 && at.x === track[13].x && !at.speed, 'up against it: ' + says(at))
      assert.ok(track.slice(15).every(w => w.crouch && !slides(w)) && far(at, end(track)) <= CROUCH_STEP + BIT, 'and nowhere from there: ' + says(track[15]))
    }
  }
  // Along a wall it pushes into, askew: as fast as it got on along it, and that way, not into it.
  for (const opts of [{}, {speed: 6}, {skills: FAST}]) {
    const track = sound(wall, run(wall, {x: 1, z: -7}, [...repeat(5, [800, 600, SPRINT]), [0, 0, DUCK], ...rest], opts), 'along a wall'), at = track[5], went = far(track[4], at)
    assert.ok(at.x === track[4].x && at.course === 0 && slides(track[6]) && track[6].way === 0 && track[6].x === at.x && Math.abs(far(at, track[6]) - went) < 2 * BIT, 'on along it: ' + says([at, track[6]]))
    assert.ok(!opts.skills && !opts.speed ? at.pace > at.speed : true, 'slower than it sprints')
  }
  notes.push('by its last tick, not by the keys at the press, and none from standing or up against something')
}
// 2. Whatever is pressed or looked at meanwhile: the same slide.
{
  for (const [n, before, opts] of [[4, [1000, 0]], [20, [1000, 0, SPRINT]], [20, [600, -800, SPRINT], {speed: 9}], [20, [1000, 0, SPRINT], {hands: false}]]) {
    const start = {x: -6, z: before[1] < 0 ? 7 : 0}, first = [before[0], before[1], (before[2] ?? 0) | DUCK]
    const usual = run(flat, start, [...repeat(n, before), first, ...repeat(60, [0, 0, DUCK])], opts), rest = usual.findIndex((w, i) => i > n && !slides(w))
    assert.ok(rest > n + 10)
    for (const [k, key] of [[0, 0, 0], [-1000, 0, 0], [0, 1000, 0], [1000, 0, SPRINT], [-700, 700, SPRINT], [0, 0, JUMP], [1000, 0, JUMP | HOLD], [0, -1000, HOLD | SPRINT], [500, 0, AWAY], [0, 0, PLUS | JUMP], [0, 0, MINUS]].entries()) {
      const track = run(flat, start, [...repeat(n, before), first, ...repeat(rest - n - 1, [key[0], key[1], key[2] | DUCK])], opts)
      assert.deepEqual(track, usual.slice(0, track.length), 'the same with other keys, ' + k)
    }
  }
  notes.push('no key, way or look changes it')
}
// 3. Let go of at any tick.
{
  const start = {x: -6}, n = 30
  const track = run(flat, start, [...sprintOn(n), ...repeat(40, [1000, 0, SPRINT | DUCK])]), rest = track.findIndex((w, i) => i > n && !slides(w)); assert.ok(rest > n + 20)
  for (let i = n + 1; i < rest; i++) {
    const w = track[i]
    const [, still] = run(flat, w, [[0, 0]]); assert.ok(!still.crouch && !still.pace && still.x === w.x && !still.ride, 'stands where it is')
    const [, on] = run(flat, w, [[0, 1000]]); assert.ok(!on.crouch && !on.pace && Math.abs(on.z - w.z - STEP) < BIT && on.x === w.x, 'walks where it is told to')
    // Still sprinting, the same way: from as fast as it still goes, never under what a sprint starts at.
    const [, fast] = run(flat, w, [[1000, 0, SPRINT]]); assert.ok(!fast.crouch && times(fast) >= 1.5 && times(fast) <= Math.max(1.5, times(w) + .02) && times(fast) >= times(w), says([w, fast]))
    // Pressed again at once, standing still, it only crouches; on the move, it slides from a walk's pace again.
    const [, , down] = run(flat, w, [[0, 0], [0, 0, DUCK]]); assert.ok(down.crouch && !down.pace && !down.ride)
    const [, , again] = run(flat, w, [[1000, 0], [1000, 0, DUCK]]); assert.ok(slides(again) && Math.abs(times(again) - 1 + LOSS) < 2 * BIT / STEP)
  }
  // No faster for tapping it: a sprint that ducks and gets up over and over never gets over where it would be without.
  const taps = run(flat, {x: -7}, Array.from({length: 90}, (_, i) => [1000, 0, SPRINT | (i % 6 < 3 ? DUCK : 0)])), plain = run(flat, {x: -7}, sprintOn(90))
  assert.ok(taps.every((w, i) => w.x <= plain[i].x + BIT), 'no way to go faster')
  notes.push('over at any tick crouch is let go, on its feet, or on in a sprint no faster than without')
}
// 4. No slide: standing still, crouched already, out of the air, or with a hand on something.
{
  const still = run(flat, {x: 0}, [...repeat(3, [0, 0, DUCK]), ...repeat(5, [1000, 0, DUCK]), ...repeat(5, [1000, 0, DUCK | SPRINT])])
  assert.ok(still.slice(1).every(w => w.crouch && !slides(w)) && still.slice(4).every((w, i) => Math.abs(w.x - CROUCH_STEP * (i + 1)) < 20 * BIT), 'crouched, it crawls')
  for (const [what, from, keys, opts] of [['a jump', {x: -4}, [[1000, 0, JUMP], ...repeat(25, [1000, 0, DUCK])]], ['a leap on the run', {x: -6}, [...sprintOn(6), [1000, 0, SPRINT | JUMP], ...repeat(25, [1000, 0, SPRINT | DUCK])]],
    ['a fast fall', {x: -6, y: 9, vy: FALLING}, repeat(40, [1000, 0, SPRINT | DUCK]), {speed: 15}]]) {
    const track = sound(flat, run(flat, from, keys, opts), what), lands = track.findIndex((w, i) => i > 8 && w.vy === 0)
    assert.ok(lands > 8 && track.slice(lands).every(w => w.crouch && !slides(w)), what + ': crouched where it lands')
    // Pressed anew it does.
    const [, up, down] = run(flat, track[lands], [[1000, 0], [1000, 0, DUCK]]); assert.ok(!up.crouch && slides(down), what)
  }
  notes.push('none from standing, crouched or out of the air')
}
// 5. What is in the way.
{
  // A wall ahead: up against it, and at rest there; then the hands are nowhere on it.
  const wall = cubes(x => x >= 4 ? [block(0, 6)] : [])
  for (const opts of [{}, {speed: 6}, {speed: 15}, {skills: FAST}]) {
    const track = sound(wall, run(wall, {x: -6}, [...sprintOn(opts.speed === 15 || opts.skills ? 6 : 23), ...repeat(40, [1000, 0, SPRINT | DUCK | HOLD])], opts), 'into a wall')
    const stops = track.findIndex((w, i) => slides(track[i - 1] ?? w) && !slides(w)); assert.ok(stops > 0 && Math.abs(track[stops].x - 3.5 + RADIUS) < BIT, says(track[stops]))
    assert.ok(track.slice(stops).every(w => w.crouch && w.vy === 0 && !w.grip), 'and stays down')
  }
  // Along one, askew: it goes on along it, slower for what the wall took.
  const along = sound(wall, run(wall, {x: 0, z: -7}, [...repeat(14, [600, 800, SPRINT]), ...repeat(40, [600, 800, SPRINT | DUCK])]), 'along a wall'), open_ = run(flat, {x: 0, z: -7}, [...repeat(14, [600, 800, SPRINT]), ...repeat(40, [600, 800, SPRINT | DUCK])])
  const meets = along.findIndex((w, i) => slides(w) && times(w) < times(open_[i]) - .1); assert.ok(meets > 0 && slides(along[meets + 1]) && along[meets + 1].z > along[meets].z, 'on along it')
  assert.ok(end(along).z < end(open_).z - .5, 'not as far')
  // Over a curb it can step up; a cube stops it, as it does whoever walks.
  const curb = cubes(x => x >= 2 ? [block(0, .3)] : []), cube = cubes(x => x >= 2 ? [block(0, 1)] : [])
  assert.equal(end(sound(curb, run(curb, {x: -1}, [...walkOn, ...repeat(30, [1000, 0, DUCK])]), 'a curb')).y, walk.quantize(.3))
  assert.equal(end(sound(cube, run(cube, {x: -1}, [...walkOn, ...repeat(30, [1000, 0, DUCK])]), 'a cube')).y, 0)
  // Under a roof only somebody crouched fits below: in, and down there for as long as it is overhead, crouch held or not.
  const roof = cubes(x => x >= 2 && x <= 6 ? [block(CROUCH + .1, 4)] : [])
  const under = sound(roof, run(roof, {x: -6}, [...sprintOn(20), ...repeat(16, [1000, 0, SPRINT | DUCK]), ...repeat(60, [1000, 0])]), 'under a roof')
  assert.ok(run(roof, {x: -6}, sprintOn(60)).every(w => w.x <= 1.5 - RADIUS + EDGE), 'nobody gets in on their feet')
  const let_ = under[24 + 12]; assert.ok(slides(let_) && let_.x > 2, 'under it: ' + says(let_)); assert.ok(under.slice(37).every((w, i) => w.crouch || !inside(roof, w, BODY) && under[36 + i].x > 6.5) && !end(under).crouch, 'up behind it: ' + says(end(under)))
  assert.ok(Math.abs(under[39].x - under[38].x - CROUCH_STEP) < BIT, 'at a crawl under there')
  // Somebody: against them, never into or through them.
  for (const opts of [{}, {speed: 15}, {skills: FAST}]) for (const z of [0, .2, .45]) {
    const others = [{x: 3, z, y: 0, height: BODY}], track = sound(flat, run(flat, {x: -5}, [...sprintOn(8), ...repeat(50, [1000, 0, SPRINT | DUCK])], {...opts, others}), 'into somebody', others)
    assert.ok(z || track.every(w => w.x < 3), 'not through them')
  }
  notes.push('stopped by walls, cubes and people, over curbs, under low roofs and down there until it is out')
}
// 6. Edges.
{
  const brink = tall => cubes(x => x <= 4 ? [block(0, tall)] : [])
  for (const [what, before, opts] of [['a walk', walkOn, {}], ['a sprint', sprintOn(8), {}], ['one speed', sprintOn(8), {speed: 6}], ['a fast one', sprintOn(8), {speed: 15}]]) {
    const act = before[0][2] ?? 0, start = tall => ({x: what === 'a walk' ? 2.9 : what === 'a fast one' ? -3 : 0, y: tall})
    const go = (tall, opts2) => sound(brink(tall), run(brink(tall), start(tall), [...before, ...repeat(60, [1000, 0, act | DUCK])], {...opts, ...opts2}), what + ' off ' + tall)
    // Hands free, three down: over the edge into the hang, held there by the same press; the next lets go.
    const hung = go(3), at = hung.findIndex(w => w.grip); assert.ok(at > before.length && slides(hung[at - 1]) && hanging(hung[at].grip) && keeping(hung[at].grip, hung[at].crouch), what + ': into the hang ' + says(hung[at]))
    assert.ok(hung.slice(at).every(w => hanging(w.grip) && !w.pace && !w.ride) && end(hung).y === 3 - HANG_REACH, what + ': and stays: ' + says(end(hung)))
    const drop = run(brink(3), end(hung), [[0, 0], ...repeat(25, [0, 0, DUCK])]); assert.ok(!hanging(drop[2].grip) && end(drop).y === 0, 'let go of by a new press')
    // Hands full, or only a cube down: off it, on its feet in the air and crouched below, where it doesn't slide on.
    for (const [tall, hands] of [[3, false], [1, true], [1, false]]) {
      const track = go(tall, {hands}), leaves = track.findIndex(w => w.vy), lands = track.findIndex((w, i) => i > leaves && !w.vy)
      assert.ok(slides(track[leaves - 1]) && track.slice(leaves, lands).every(w => !w.crouch && !w.grip | tall === 1), what + ': upright')
      assert.ok(lands > leaves && track[lands].y === 0 && track.slice(lands).every(w => w.crouch && !slides(w)), what + ': down off ' + tall)
    }
  }
  // Without it nobody goes over: that is the walk's own edge.
  assert.ok(run(brink(3), {x: 0, y: 3}, sprintOn(40)).every(w => w.y === 3))
  // Ground that isn't there yet is a wall.
  const wait = run(flat, {x: -3}, [...sprintOn(8), ...repeat(40, [1000, 0, SPRINT | DUCK])], {solid: x => x >= 3}); assert.ok(wait.every(w => w.x <= 2.5 - RADIUS + EDGE) && end(wait).crouch && !end(wait).pace)
  notes.push('over an edge into the hang, or off it on its feet')
}
// 7. At random.
{
  let seed = 20261223
  const random = () => { seed = Math.imul(seed ^ seed >>> 15, seed | 1) ^ (seed += 0x6D2B79F5); return ((seed ^ seed >>> 14) >>> 0) / 4294967296 }
  const seen = {slid: 0, hung: 0, off: 0, stopped: 0, up: 0, sprinted: 0, met: 0}
  for (let n = 0; n < 220; n++) {
    const made = new Map(), columns = cubes((x, z) => {
      const key = x * 100 + z
      if (!made.has(key)) {
        const h = [0, 0, 0, 0, .3, 1, 3, 4][Math.floor(random() * 8)], gap = [.9, 1, 1.5, 1.8, 3][Math.floor(random() * 5)]
        made.set(key, [...h ? [block(0, h, random() < .1 ? 15 : 0)] : [], ...random() < .15 ? [block(h + gap, h + gap + 1)] : []])
      }
      return made.get(key)
    })
    for (let x = LOW.x; x <= HIGH.x; x++) for (let z = LOW.z; z <= HIGH.z; z++) columns(x, z)
    const x = Math.floor(random() * 20 - 4), z = Math.floor(random() * 10 - 5), y = columns(x, z).spans.at(-1)?.hi ?? 0, inputs = []
    while (inputs.length < 240) {
      const a = random() * 7, key = random() < .7 ? SPRINT : 0, go = [Math.round(1000 * Math.cos(a)), Math.round(1000 * Math.sin(a))], jump = random() < .4 ? JUMP | HOLD : 0
      for (let i = 0; i < 6; i++) inputs.push([...go, key | (i ? jump & HOLD : jump)])
      for (let i = Math.floor(random() * 14); i > 0; i--) inputs.push([...random() < .5 ? go : [0, 0], DUCK | (random() < .5 ? key : 0) | (random() < .1 ? JUMP : 0)])
    }
    const top = columns(x + 1, z)?.spans.at(-1)?.hi ?? 0, others = n % 3 ? undefined : [{x: x + 1, z, y: top, height: BODY}]
    const opts = [{}, {speed: 6}, {speed: 15}, {skills: FAST}][n % 4], track = sound(columns, run(columns, {x, z, y}, inputs, {...opts, hands: n % 5 !== 4, others}), 'wandering ' + n, others)
    track.forEach((w, i) => {
      const was = track[i - 1]; if (!was || !slides(was)) return
      seen.slid++
      const [mx, mz, act] = inputs[i - 1]
      if (slides(w)) { assert.ok(w.pace < was.pace && w.way === was.way, 'only ever slower'); if (others && Math.hypot(w.x - others[0].x, w.z - others[0].z) < 2 * RADIUS + .05) seen.met++ }
      else if (hanging(w.grip)) seen.hung++; else if (w.vy) seen.off++; else if (w.crouch) seen.stopped++; else if (w.pace) seen.sprinted++; else seen.up++
      if (act & DUCK && w.crouch) assert.ok(!sprinted(was, w, mx, mz, act) && !winds(was, w, mx, mz, act), 'no sprint, whatever is held')
    })
  }
  for (const [what, n] of Object.entries(seen)) assert.ok(n > 5, `the runs covered ${what}: ${n}`)
  notes.push(`${seen.slid} ticks of it at random: ${seen.stopped} rests, ${seen.hung} hangs, ${seen.off} falls`)
}
if (casesOut) fs.writeFileSync(casesOut, cases.join('\n') + '\n')

// 8. The module: a player and an NPC by the server's own rows, what everybody
// sees of it, what its own client is told and replays from any tick, attacks and
// what ends it.
{
  const ids = {}, id = name => ids[name] ??= {name, isEqual(o) { return o === this }, toHexString() { return 'c0ffee' + name }}
  const {api, client, timer, db, survey} = game, {perform, characterOf} = api.inside
  let clock = 1_000_000n
  const tabs = {A: client(id('A')), B: client(id('B'))}, stamp = () => { for (const p of Object.values(tabs)) p.timestamp.microsSinceUnixEpoch = clock }
  const tick = (camps = false) => {
    clock += TICK_MICROS; stamp()
    const go = (name, reducer) => { const row = db[name].roomId.find('alpha'); if (row) reducer(timer(clock), {clock: row}) }
    if (camps) go('campClock', api.campTurn)
    go('attackClock', api.attackTurn); go('shotClock', api.shotTurn)
  }
  stamp(); api.joinRoom(tabs.A, {roomId: 'alpha', intent: 'host'}); api.joinRoom(tabs.B, {roomId: 'alpha', intent: 'join'})
  for (let i = 0; i < 24; i++) tick(true)
  const unit = [...db.campUnit.iter()].find(u => u.camp === 'ember')?.key; assert.ok(unit, 'ember sent its fighter')
  const clear = key => { for (const t of ['rush', 'momentum', 'sprint', 'wallrun', 'wallride', 'attack']) db[t].key.delete(key) }
  const load = who => { const seed = survey.seedFor('alpha', 0); for (const c of survey.windowFor(db.explorer.identity.find(who))) if (!db.chunk.key.find(c.key)) db.chunk.insert({key: c.key, roomId: 'alpha', payload: JSON.stringify(survey.materialize('alpha', seed, c.cx, c.cz))}) }
  const player = name => {
    const who = id(name), key = 'player:' + who.toHexString()
    const c = {key, body: () => db.motion.identity.find(who), walk: (mx, mz, act) => api.stepIntent(tabs[name], {sequence: c.body().sequence + 1, mx, mz, act}),
      press: () => api.windUp(tabs[name], {sequence: db.player.identity.find(who).actionSeq + 1, ax: 1_000_000, az: 0, strafe: 0}),
      set(at) {
        const cell = {x: cellOf(at.x), z: cellOf(at.z)}
        db.player.identity.update({...db.player.identity.find(who), ...cell, health: 20})
        db.explorer.identity.update({...db.explorer.identity.find(who), ...cell, readyAt: 0n, downUntil: 0n, nextStep: 0n})
        db.motion.identity.update({...c.body(), y: 0, vy: 0, crouch: false, grip: 0, ...at}); clear(key); load(who)
      }}
    return c
  }
  const npcKey = 'npc:' + unit, act = intent => perform(timer(clock), characterOf(timer(clock), npcKey), intent)
  const npc = {key: npcKey, body: () => db.npcBody.key.find(unit), walk: (mx, mz, bits) => act({act: 'walk', mx, mz, bits}), press: () => act({act: 'swing', ax: 1_000_000, az: 0, press: true}),
    set(at) {
      db.npc.key.update({...db.npc.key.find(unit), x: cellOf(at.x), z: cellOf(at.z), health: 20})
      db.npcBody.key.update({...db.npcBody.key.find(unit), y: 0, vy: 0, crouch: false, grip: 0, readyAt: 0n, downUntil: 0n, ...at}); clear(npcKey)
    }}
  const A = player('A'), B = player('B'), start = {x: -4, z: 2}, away = {x: -9, z: -9}
  const pace = c => db.rush.key.find(c.key), last = c => db.momentum.key.find(c.key), ride = (c, who = 'B') => api.wallrideInMyRoom(tabs[who]).find(r => r.key === c.key)
  const at = c => { const {x, z, y, vy, crouch, grip} = c.body(); return {x, z, y, vy, crouch, grip} }
  B.set({x: -9, z: 5})
  const trail = (c, keys, from = start) => { (c === A ? npc : A).set(away); c.set(from); return keys.map(([mx, mz, act]) => { tick(); c.walk(mx, mz, act); return {...at(c), pace: pace(c)?.pace ?? 0, way: pace(c)?.way ?? 0, speed: last(c)?.speed ?? 0, course: last(c)?.course ?? 0, ride: ride(c)?.ride ?? 0, wall: ride(c)?.wall ?? 0} }) }
  const slide = [...repeat(12, [1000, 0, SPRINT]), [1000, 0, SPRINT | DUCK], ...repeat(6, [0, -1000, DUCK]), ...repeat(10, [-1000, 0, SPRINT | DUCK | JUMP]), ...repeat(3, [0, 0, 0]),
    ...repeat(3, [0, 1000, 0]), ...repeat(20, [0, 1000, DUCK]), ...repeat(2, [0, 0, 0]), ...repeat(3, [0, 0, DUCK]),
    // Crouch pressed as the keys are let go, or turned about: off a walk and off a sprint.
    ...repeat(2, [0, 0, 0]), ...repeat(4, [0, -1000, 0]), ...repeat(18, [0, 0, DUCK]), [0, 0, 0], ...repeat(8, [-1000, 0, SPRINT]), ...repeat(4, [1000, 0, SPRINT | DUCK]), ...repeat(2, [0, 0, 0]), ...repeat(3, [0, 0, DUCK])]
  const seen = trail(A, slide)
  assert.deepEqual(trail(npc, slide), seen, 'an NPC as a player')
  assert.ok(seen.slice(12, 28).every(w => w.crouch && w.pace > 0 && w.way === 90000 && w.ride === SKIDS && w.wall === 0), 'everybody sees it slide: ' + says(seen[14]))
  assert.ok(seen.slice(29).every(w => (w.ride === SKIDS) === (w.crouch && w.pace > 0)) && seen[35].ride === SKIDS && !seen[50].ride && seen[50].crouch && !seen.at(-1).ride && seen.at(-1).crouch, 'over when it rests, crouched')
  const let_go = slide.findIndex(([mx, mz, act], i) => i > 60 && act === DUCK && slide[i - 1][1]), about = slide.findIndex(([mx, , act], i) => i > let_go && mx === 1000 && act === (SPRINT | DUCK))
  assert.ok(seen.slice(let_go, let_go + 7).every(w => w.crouch && w.pace > 0 && w.way === 180000 && w.ride === SKIDS && !w.speed) && seen[let_go - 1].course === 180000, 'with the keys let go: ' + says(seen.slice(let_go - 1, let_go + 1)))
  assert.ok(seen.slice(about, about + 4).every((w, i) => w.crouch && w.way === -90000 && w.ride === SKIDS && w.x < seen[about + i - 1].x), 'turned about: ' + says(seen.slice(about - 1, about + 1)))
  // Its own client, by what it alone is told, from the server's row at any tick.
  const [rule] = api.sprintSkillsView(tabs.A), clean = w => ({x: w.x, z: w.z, y: w.y, vy: w.vy, crouch: w.crouch, grip: w.grip ?? 0, pace: w.pace ?? 0, way: w.way ?? 0, speed: w.speed ?? 0, course: w.course ?? 0, ride: rideOf(w).state})
  for (let from = 0; from < slide.length; from++) {
    const {wall, ride: state, ...row} = seen[from]
    let w = {...row, ride: walk.riding ? walk.riding(state, wall, 0) : state}
    for (let i = from + 1; i < slide.length; i++) {
      w = legs(w, ...slide[i], {step: 0, skills: rule, turnRate: rule.turnRate}, (at, act, far, mx, mz) => move(at, mx, mz, act, none, () => undefined, true, far))
      const {wall: _, ...real} = seen[i]; assert.deepEqual(clean(w), {...real}, `replayed from tick ${from} at ${i}`)
    }
  }
  trail(A, slide.slice(0, 16)); assert.equal(api.mySprint(tabs.A)[0].way, 90000); assert.deepEqual(api.mySprint(tabs.B), [], 'their own alone')
  trail(A, slide.slice(0, 6)); { const {speed, course} = last(A); assert.deepEqual([api.myMomentum(tabs.A), api.myMomentum(tabs.B)], [[{speed, course}], []], 'their own alone') }
  // Attacks: none as it sprints or for as long after that as ever; the slide itself holds up none, and none ends it.
  {
    const it = [...db.item.iter()].find(i => i.def === 'sword' && !i.owner); assert.ok(it)
    A.set({x: it.x, z: it.z}); api.pickUp(tabs.A, {itemId: it.id}); api.moveItem(tabs.A, {itemId: it.id, to: 'kit0.mainHand'}); api.setDrawn(tabs.A, {drawn: true})
    const armed = c => db.attack.key.find(c.key)?.startsAt
    for (const c of [A, npc]) {
      if (c === npc) db.npcBody.key.update({...npc.body(), equipment: 'sword'})
      ;(c === A ? npc : A).set(away); for (let i = 0; i < 30; i++) tick()
      c.set(start); for (let i = 0; i < 3; i++) { tick(); c.walk(1000, 0, 0) }
      tick(); c.walk(1000, 0, DUCK); assert.ok(pace(c)); c.press(); const began = armed(c); assert.equal(began, clock, 'one off a walk')
      tick(); c.walk(1000, 0, DUCK); assert.ok(pace(c) && armed(c) === began, 'both go on')
      c.set(start); for (let i = 0; i < 30; i++) tick(); for (let i = 0; i < 9; i++) { tick(); c.walk(1000, 0, SPRINT) }
      const last = clock, sprintRecovery = 350_000n; let hit = 0n
      for (let i = 0; i < 20 && !hit; i++) { tick(); c.walk(1000, 0, DUCK); c.press(); if (armed(c) === clock) hit = clock }
      assert.ok(hit >= last + sprintRecovery && hit <= last + sprintRecovery + 2n * TICK_MICROS && pace(c), `off a sprint only after its recovery, still sliding: ${hit - last}`)
    }
  }
  // What ends it on the server: a knockdown, leaving, and nothing heard for half a second.
  const off = () => { npc.set(away); A.set(start); for (let i = 0; i < 9; i++) { tick(); A.walk(1000, 0, SPRINT) } tick(); A.walk(1000, 0, DUCK); assert.ok(pace(A) && ride(A)) }
  off(); api.inside.delay(timer(clock), characterOf(timer(clock), A.key), clock + 1_000_000n, clock + 1_000_000n); assert.ok(!pace(A) && !ride(A), 'a knockdown')
  off(); for (let i = 0; i < 11; i++) tick(); A.walk(0, 0, DUCK); assert.ok(!pace(A) && !ride(A) && A.body().crouch, 'silence')
  off(); api.leave(tabs.A); assert.ok(!pace(A), 'leaving')
  notes.push('a player and an NPC the same by the server’s rows, seen by others, and replayed by its own client from any tick')
}
console.log('PASS skid: ' + notes.join('; '))
