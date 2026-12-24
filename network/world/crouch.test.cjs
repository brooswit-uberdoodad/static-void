// Crouching is for the ground (walk.ts DUCK), for every character: in the air the
// key changes nothing but what the hands take hold of. First walk.ts and
// bodies.ts on their own over hand-made blocks, then the module's real reducers,
// for a player and for an NPC of a camp:
//   1. a jump, a fall, a wallrun, a leap off a wall and feathering are the same
//      to the last bit with crouch held, standing up all the while;
//   2. whoever leaves the ground crouched stands up at once, or as soon as what
//      is overhead ends, and is never inside any of it;
//   3. held on the way down, it lands crouched, and doesn't slide from there
//      (skid.test.cjs has what pressing it on the ground does);
//   4. off an edge into a hang, down on a fresh press, also where a low roof keeps
//      it crouched for a while, off a ladder, and nothing caught in the air with
//      it held;
//   5. somebody else's head holds a body up, so it may crouch there; off it it
//      stands, and under somebody it stays low;
//   6. over blocks at random nobody is ever crouched in the air with room to stand.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/crouch.test.cjs [CASES_OUT]
// CASES_OUT, if given, receives cases the C# StaticVoidWalk and StaticVoidBodies
// must match exactly (tools/world/WalkParity.cs).
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const world = __dirname, casesOut = process.argv[2], notes = []
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'crouch-'))
{
  fs.writeFileSync(path.join(out, 'rules.ts'), fs.readFileSync(path.join(world, 'fixtures/block-rules.ts'), 'utf8') +
    '\nexport const sprint = {speed:6, recoveryMicros:350_000n};\nexport const skills = {wallrun:3, feather:3};\n')
  const pack = JSON.parse(fs.readFileSync(path.join(world, 'fixtures/tower-world.json'), 'utf8'))
  const wave = [{creature: 'runner', equipment: 'sword', count: 1, health: 20, skills: {wallrun: 3, feather: 3}}], far = {landmark: {min: 9, max: 14}, root: true, radius: 2, flatten: true}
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
const game = require('./test-module.cjs')(out), {walk} = game, bodies = require(out + '/check/bodies.js'), nav = require(out + '/check/nav.js')
const {move, run: legs, cellOf, hanging, climbing, clinging, dropping, leaping, JUMP, DUCK, HOLD, SPRINT, SPENT, LOW: HELD, BODY, CROUCH, RADIUS, STEP, CROUCH_STEP, STEP_UP,
  TICK_SECONDS, TICK_MICROS, WALLRUN_DAMPER} = walk
const EDGE = 1 / 1024, FALLING = -1 / 4096, EAST = 0.5 - RADIUS

// ---- walk.ts and bodies.ts on their own ----
const cases = [], none = () => false, LOW = {x: -8, z: -8}, HIGH = {x: 16, z: 8}
const boxed = (x, z) => x >= LOW.x && x <= HIGH.x && z >= LOW.z && z <= HIGH.z
const cubes = spans => (x, z) => boxed(x, z) ? {base: 0, spans: spans(x, z)} : undefined
const block = (lo, hi, climb) => climb ? {lo, hi, climb} : {lo, hi}
// Ticks of [mx, mz, act] from a start, recorded for the C# copy, as a player's
// client and the server both take them: with every skill there is.
function run(columns, start, inputs, {hands = true, speed = 6, others} = {}) {
  const step = speed * TICK_SECONDS, wallrun = {ticks: 60, damper: WALLRUN_DAMPER, wall: () => 0, jump: walk.LEAP}, feather = 60
  const lines = ['case', 'hands ' + (hands ? 1 : 0), 'sprint ' + step, 'wr 60 ' + WALLRUN_DAMPER, ['wj', walk.LEAP.up, walk.LEAP.out, walk.LEAP.push, walk.LEAP.grace].join(' '), 'fe ' + feather]
  for (let x = LOW.x; x <= HIGH.x; x++) for (let z = LOW.z; z <= HIGH.z; z++) {
    const c = columns(x, z)
    if (!c) continue
    lines.push('col ' + x + ' ' + z + ' ' + c.base)
    for (const s of c.spans) lines.push('sp ' + [x, z, s.lo, s.hi].join(' ') + (s.climb ? ' ' + s.climb : ''))
  }
  for (const o of others ?? []) lines.push(['o', o.x, o.z, o.y, o.height, 'open'].join(' '))
  let w = {z: 0, y: 0, vy: 0, crouch: false, grip: 0, ...start}
  const row = w => [w.x, w.z, w.y, w.vy, w.crouch ? 1 : 0, w.grip ?? 0, w.wallran ?? 0, w.kick ?? 0, w.ride ?? 0, w.pace ?? 0, w.way ?? 0, w.feathered ?? 0, w.speed ?? 0, w.course ?? 0].join(' ')
  lines.push('w ' + row(w))
  const track = [w]
  for (const [mx, mz, act = 0] of inputs) {
    const once = (at, act, step, mx, mz) => {
      const tick = (mx, mz, act) => move(at, mx, mz, act, none, columns, hands, step, undefined, wallrun, feather)
      return others ? bodies.among(at, mx, mz, act, tick, others, columns, step, 0) : tick(mx, mz, act)
    }
    w = legs(w, mx, mz, act, {step}, once); w = {...w, grip: w.grip ?? 0}
    lines.push('ru ' + [mx, mz, act].join(' ') + ' ' + row(w)); track.push(w)
  }
  cases.push(lines.join('\n'))
  return track
}
const repeat = (n, input) => Array.from({length: n}, () => input), says = w => JSON.stringify(w), end = track => track.at(-1)
const ducked = inputs => inputs.map(([mx, mz, act = 0]) => [mx, mz, act | DUCK])
// Whether a body h tall at w is inside any block, but for what it steps up on, or somebody.
const inside = (columns, w, h, others = []) => {
  for (let k = cellOf(w.x - RADIUS + EDGE); k <= cellOf(w.x + RADIUS - EDGE); k++) for (let j = cellOf(w.z - RADIUS + EDGE); j <= cellOf(w.z + RADIUS - EDGE); j++)
    for (const s of columns(k, j)?.spans ?? []) if (s.lo < w.y + h - 1e-9 && s.hi > w.y + STEP_UP + 1e-9) return true
  return others.some(o => Math.hypot(w.x - o.x, w.z - o.z) < 2 * RADIUS - .001 && o.y < w.y + h - .001 && o.y + o.height > w.y + .001)
}
const borne = (w, others = []) => others.some(o => Math.hypot(w.x - o.x, w.z - o.z) < 2 * RADIUS && Math.abs(o.y + o.height - w.y) < .001)
const seen = {low: 0, stood: 0, air: 0, head: 0}
// The rule: in nobody and nothing, and crouched in the air only where standing up would be.
function sound(columns, track, what, others) {
  track.forEach((w, i) => {
    assert.ok(!inside(columns, w, w.crouch ? CROUCH : BODY, others), `${what}: inside something at tick ${i} ${says([track[i - 1], w])}`)
    if (w.vy === 0 || clinging(w.grip)) return
    seen.air++
    if (!w.crouch) { if (track[i - 1]?.crouch) seen.stood++; return }
    if (borne(w, others)) { seen.head++; return }
    assert.ok(inside(columns, w, BODY, others), `${what}: crouched in the open air at tick ${i} ${says([track[i - 1], w])}`); seen.low++
  })
  return track
}
const flat = cubes(() => [])

assert.deepEqual([walk.validAct(DUCK), walk.validAct(HELD), walk.validAct(DUCK | HELD)], [true, false, false], 'that a head holds it is not for a client to say')

// 1. In the air with the key held or not: the same, up to the landing, which it makes where the other does and crouched.
{
  const wall = cubes((x, z) => x === 1 ? [block(0, 40)] : []), shaft = cubes((x, z) => x === 1 || x === -1 ? [block(0, 40)] : [])
  const wide = cubes(x => x >= 6 || x <= -6 ? [block(0, 40)] : []), roof = cubes(() => [block(2.4, 5)])
  const ways = [
    ['a jump', flat, {x: 0}, [[0, 0, JUMP], ...repeat(30, [0, 0])]],
    ['a jump on the run', flat, {x: -4}, [...repeat(6, [1000, 0, SPRINT]), [1000, 0, SPRINT | JUMP], ...repeat(30, [1000, 0, SPRINT])]],
    ['a jump into a low ceiling', roof, {x: 0}, [[600, 0, JUMP], ...repeat(20, [600, 0])]],
    ['a fall', flat, {x: 0, y: 14, vy: FALLING}, repeat(40, [300, -700])],
    ['feathering', flat, {x: 0}, [[0, 0, JUMP | HOLD], ...repeat(45, [500, 0, HOLD])]],
    ['feathering down', flat, {x: 0, y: 12, vy: FALLING}, repeat(70, [0, 1000, HOLD])],
    ['a wallrun', wall, {x: EAST}, [[0, 0, JUMP | SPRINT], ...repeat(60, [0, 1000, SPRINT])]],
    ['a slide down a wall', wall, {x: EAST, y: 20, vy: -6}, repeat(80, [0, 0, SPRINT])],
    ['both up a wall', wall, {x: EAST}, [[0, 0, JUMP | HOLD | SPRINT], ...repeat(60, [0, 0, HOLD | SPRINT])]],
    ['leaps off a wall', wide, {x: 6 - .5 - RADIUS, y: 12, vy: -1}, [...repeat(5, [0, 0, SPRINT]), [-1000, 0, SPRINT | JUMP], ...repeat(39, [-1000, 0]), ...repeat(20, [-1000, 0, SPRINT])]],
    ['leaps up between two', shaft, {x: EAST, y: 5, vy: -1}, Array.from({length: 40}, (_, i) => i % 8 < 5 ? [0, 0, SPRINT] : [0, 300, i % 8 > 5 ? 0 : SPRINT | JUMP])]]
  // How fast it went on its feet is what a slide would go on with: crouched it has none.
  const onFeet = ({speed, course, ...w}) => w
  let ticks = 0
  const did = {feathered: 0, wallran: 0, kick: 0}
  for (const [what, columns, start, inputs] of ways) {
    // From the tick after it leaves the ground: on it the key crouches.
    const plain = sound(columns, run(columns, start, inputs), what), from = plain.findIndex(w => w.vy !== 0), low = inputs.map((k, i) => i < from ? k : ducked([k])[0])
    const held = sound(columns, run(columns, start, low), what + ' with crouch held')
    const lands = plain.findIndex((w, i) => i > from && w.vy === 0), last = lands < 0 ? plain.length - 1 : lands
    assert.ok(last - from > 4, what + ' lasts')
    for (let i = 0; i <= last; i++) { assert.deepEqual(held[i], i === lands ? {...onFeet(plain[i]), crouch: true} : plain[i], `${what} at tick ${i}`) }
    // Down, it stays crouched: held since the air the key is no press on the ground, so it doesn't slide.
    if (lands >= 0 && lands < inputs.length) assert.ok(held[lands + 1].crouch && held[lands + 1].vy === 0 && !held[lands + 1].pace, what + ' lands crouched')
    ticks += last - from
    for (const k of Object.keys(did)) if (held.some(w => k === 'kick' ? leaping(w.kick) : w[k])) did[k]++
  }
  assert.ok(did.feathered >= 3 && did.wallran >= 5 && did.kick >= 2, says(did))
  // Pressed and let go on the way, at any tick: nothing either.
  const jump = [[700, 0, JUMP], ...repeat(12, [700, 0])], usual = run(flat, {x: 0}, jump)
  for (let i = 1; i < 12; i++) assert.deepEqual(run(flat, {x: 0}, jump.map((k, j) => j === i ? ducked([k])[0] : k)), usual, 'a tap at tick ' + i)
  // Both keys on the ground: it crouches and doesn't jump, as before.
  assert.ok(run(flat, {x: 0}, [[0, 0, JUMP | DUCK]])[1].crouch && run(flat, {x: 0}, [[0, 0, JUMP | DUCK]])[1].vy === 0)
  notes.push(`${ways.length} ways through the air the same with crouch held, ${ticks} ticks, and crouched from the landing on`)
}
// 2. Off the ground crouched.
{
  // Down a cube, whatever is in the hands, and down three with something in them: upright from the first tick.
  for (const [tall, hands] of [[1, true], [1, false], [3, false]]) {
    const columns = cubes(x => x <= 1 ? [block(0, tall)] : [])
    const track = sound(columns, run(columns, {x: 0, y: tall}, repeat(50, [1000, 0, DUCK]), {hands}), 'off ' + tall), at = track.findIndex(w => w.vy !== 0)
    assert.ok(track[at - 1].crouch && at > 5, 'crawls to it'); assert.ok(!track[at].crouch, 'up as it goes')
    // Across it goes as anybody in the air.
    assert.ok(tall === 1 || Math.abs(track[at + 2].x - track[at + 1].x - STEP) <= 2 / 4096)
    const lands = track.findIndex((w, i) => i > at && w.vy === 0)
    assert.ok(track[lands].y === 0 && track[lands].crouch && track[lands + 1].crouch, 'down, and crouched there')
  }
  // Out of a crawlway over a drop: low while any of its roof is overhead, then up.
  const crawl = cubes(x => x <= 1 ? [block(0, 4), block(5, 6)] : [])
  for (const [act, hands] of [[DUCK, false], [0, false], [SPRINT | DUCK, false]]) {
    const track = sound(crawl, run(crawl, {x: 0, y: 4, crouch: true}, repeat(70, [1000, 0, DUCK | act]), {hands}), 'out of a crawlway')
    const at = track.findIndex(w => w.vy !== 0), up = track.findIndex((w, i) => i >= at && !w.crouch)
    assert.ok(at > 0 && up >= at && end(track).y === 0, says([at, up]))
    assert.ok(track.slice(at, up).every(w => w.crouch)); assert.ok(track.slice(up, up + 5).every(w => !w.crouch))
  }
  // The floor of one gone from under it: it sinks as anything does, low until its head is under the roof of nothing.
  const gone = cubes(x => [block(5, 6)]), sunk = sound(gone, run(gone, {x: 0, y: 4, vy: FALLING, crouch: true}, repeat(30, [0, 0, DUCK])), 'a floor gone')
  const free = run(flat, {x: 0, y: 4, vy: FALLING}, repeat(30, [0, 0]))
  sunk.forEach((w, i) => { if (free[i].vy) assert.deepEqual([w.y, w.vy], [free[i].y, free[i].vy]) })
  assert.ok(sunk[1].crouch && sunk.filter(w => w.vy && w.crouch).length > 3); assert.equal(sunk.find(w => !w.crouch).y <= 5 - BODY, true)
  // Down a hole no taller than it is low: across at a crawl there, not at a run.
  assert.ok(Math.abs(end(run(gone, {x: 0, y: 4, vy: FALLING, crouch: true}, [[1000, 0, DUCK]])).x - CROUCH_STEP) <= 2 / 4096)
  // With no room to stand it doesn't on the ground either, and can't jump.
  const under = cubes(() => [block(1.2, 3)]), stuck = sound(under, run(under, {x: 0, crouch: true}, [[0, 0, JUMP], ...repeat(5, [500, 0, HOLD])]), 'under a low roof')
  assert.ok(stuck.every(w => w.crouch && w.vy === 0))
  // Nor through the floor where standing room is exactly as tall as it is, whatever that rounds to.
  for (const gap of [BODY, 1.85, 2, 2.5]) {
    const snug = cubes(() => [block(0, 1), block(1 + gap, 4)])
    for (const act of [0, DUCK, HOLD]) assert.ok(sound(snug, run(snug, {x: 0, y: 1}, Array.from({length: 40}, (_, i) => [300, 0, i % 5 ? act : JUMP])), 'jumping under ' + gap).every(w => w.y >= 1), 'stays over the floor under ' + gap)
  }
  // No taller for the key in the air: a slot a crouched body fits is entered from the ground, not in a jump.
  const slot = cubes(x => x >= 2 ? [block(0, 1), block(2.2, 6)] : [])
  assert.ok(run(slot, {x: 0}, [[1000, 0, JUMP], ...repeat(20, [1000, 0, DUCK])]).every(w => w.x < 1.5 - RADIUS + EDGE))
  notes.push('off a cube or three upright at once, out from under a roof as soon as there is room')
}
// 4. Hands: the hang and what lets go of it, a ladder, and nothing caught with the key held.
{
  const three = cubes(x => x <= 1 ? [block(0, 3)] : []), brink = {x: 1.1, y: 3}
  const over = sound(three, run(three, brink, repeat(20, [1000, 0, DUCK])), 'over an edge')
  assert.ok(hanging(end(over).grip) && over.every(w => w.crouch || w === over[0]), 'crouched over it into the hang: ' + says(end(over)))
  const held = run(three, end(over), repeat(20, [0, 0, DUCK])); assert.ok(held.every(w => hanging(w.grip)), 'which that press holds')
  const drop = sound(three, run(three, end(over), [...repeat(3, [0, 0]), ...repeat(25, [0, 0, DUCK])]), 'let go'), lets = drop.findIndex(w => !hanging(w.grip))
  assert.equal(lets, 4, 'and the next lets go'); assert.ok(dropping(drop[lets].grip) && !drop[lets].crouch && drop[lets].vy < 0, says(drop[lets]))
  assert.ok(end(drop).y === 0 && end(drop).crouch, 'down, and crouched there')
  // Past a ledge: caught without the key, passed with it, whichever way it goes; at any speed of a sprint too.
  for (const [mx, act, speed] of [[-1000, 0, 6], [-1000, SPRINT, 6], [-1000, SPRINT, 15], [0, 0, 6]]) {
    const from = {x: 1.5 + RADIUS, y: 2, vy: -2}, keys = repeat(20, [mx, 0, act])
    const plain = run(three, from, keys, {speed}), with_ = sound(three, run(three, from, ducked(keys), {speed}), 'past a ledge')
    if (mx && !act) assert.ok(plain.some(w => hanging(w.grip)), 'caught'); assert.ok(with_.every(w => !w.grip), 'not with crouch held: ' + says(with_.find(w => w.grip)))
  }
  // Nor up over one with jump held.
  const wall = cubes(x => x >= 1 ? [block(0, 2)] : []), climbs = [[1000, 0, JUMP | HOLD], ...repeat(40, [1000, 0, HOLD])]
  assert.ok(run(wall, {x: EAST - .5}, climbs).some(w => w.y === 2 && w.vy === 0), 'up over it'); assert.ok(run(wall, {x: EAST - .5}, [climbs[0], ...ducked(climbs.slice(1))]).every(w => !clinging(w.grip)))
  // One too high for that is hung from, and passed with crouch held as well.
  const high = cubes(x => x >= 1 ? [block(0, 3)] : [])
  assert.ok(hanging(end(run(high, {x: EAST - .1}, climbs)).grip), 'hangs'); assert.ok(run(high, {x: EAST - .1}, [climbs[0], ...ducked(climbs.slice(1))]).every(w => w.y < 3 && !clinging(w.grip)))
  // A sprint that comes down within a tick on the brink doesn't duck off it.
  for (let d = 0; d < 12; d++) {
    const track = run(three, {x: -.6 + d / 16, y: 3.3, vy: -4}, repeat(3, [1000, 0, SPRINT | DUCK]), {speed: 15})
    const lands = track.findIndex(w => w.vy === 0); assert.ok(lands > 0 && track[lands].crouch && track.slice(0, lands + 1).every(w => (!w.crouch || w === track[lands]) && !w.grip), says(track))
  }
  // A ladder: up it, let go by the key, spent and upright.
  const ladder = cubes(x => x === 1 ? [block(0, 8, 15)] : []), up = run(ladder, {x: EAST}, [[1000, 0, JUMP | HOLD], ...repeat(20, [1000, 0, HOLD])])
  assert.ok(climbing(end(up).grip)); const off = sound(ladder, run(ladder, end(up), repeat(25, [0, 0, DUCK])), 'off a ladder')
  assert.ok(off[1].grip === SPENT && !off[1].crouch && off[1].vy < 0 && end(off).y === 0); assert.ok(off.every(w => !clinging(w.grip) || w === off[0]))
  // Under a roof a cube over the edge: the same sequence, though it can't stand up until it is
  // most of the way down. Let go of at any tick, and pressed again at any after it: that press drops it.
  const eave = cubes(x => x <= 1 ? [block(0, 3), block(4, 5)] : x === 2 ? [block(4, 5)] : [])
  const under = sound(eave, run(eave, {...brink, crouch: true}, repeat(30, [1000, 0, DUCK])), 'under a roof'), first = under.findIndex(w => hanging(w.grip))
  assert.ok(first > 0 && under.slice(first).every(w => hanging(w.grip) && w.grip < walk.LEFT && w.crouch) && end(under).y === 1, 'down into the hang and held there: ' + says(end(under)))
  const low = under.filter((w, i) => i >= first && inside(eave, w, BODY)).length; assert.ok(low > 2, 'the roof keeps it low for a while')
  for (let i = first; i < first + low + 2; i++) for (const loose of [1, 2, 3, low + 3]) for (const key of [0, HOLD]) {
    const what = `let go of at ${i} for ${loose}`, back = sound(eave, run(eave, under[i], [...repeat(loose, [0, 0, key]), ...repeat(30, [0, 0, DUCK])]), what)
    assert.ok(back.slice(0, loose + 1).every(w => hanging(w.grip)), what + ': hangs on')
    assert.ok(dropping(back[loose + 1].grip) && back[loose + 1].vy < 0 && back.slice(loose + 1).every(w => !clinging(w.grip)) && end(back).y === 0, what + ': the next press drops it, ' + says(back[loose + 1]))
  }
  notes.push('the hang, its drop, under a low roof too, a ladder and a mantle as before, and nothing caught in the air with crouch held')
}
// 5. Among others: on a head, off it, and under somebody.
{
  const under = [{x: 0, z: 0, y: 0, height: BODY}], on = {x: 0, y: 2.6, vy: FALLING}
  // Six down to it, three crouched there, one up again, then crawling off; with no way asked for it slips off it a little all the while.
  const track = sound(flat, run(flat, on, [...repeat(9, [0, 0, DUCK]), [0, 0], ...repeat(30, [0, 300, DUCK])], {others: under}), 'on a head', under)
  const head = track.findIndex(w => borne(w, under)); assert.ok(head === 6 && track.slice(0, 7).every(w => !w.crouch), 'down on it on its feet')
  assert.deepEqual(track.slice(7, 12).map(w => [w.crouch, borne(w, under)]), [true, true, true, false, true].map(c => [c, true]), 'then it may crouch, and get up')
  const off = track.findIndex((w, i) => i > 10 && !borne(w, under)); assert.ok(off > 12 && track.slice(11, off).every(w => w.crouch), 'crawls on it')
  assert.ok(!track[off].crouch && track[off].vy < 0, 'and is upright off it: ' + says(track[off])); assert.ok(end(track).y === 0 && end(track).crouch)
  // Off the ground on its own under somebody it stays low, as under a roof: on the ground, and as its floor goes.
  const above = [{x: 0, z: 0, y: 1.2, height: BODY}], stays = run(flat, {x: 0, crouch: true}, [[0, 0], [0, 0], [0, 0, JUMP]], {others: above})
  assert.ok(stays.every(w => w.crouch && !w.vy))
  const sinks = sound(flat, run(flat, {x: 0, y: 5, vy: FALLING, crouch: true}, repeat(20, [0, 0]), {others: [{x: 0, z: 0, y: 6, height: BODY}]}), 'under somebody', [{x: 0, z: 0, y: 6, height: BODY}])
  assert.ok(sinks[1].crouch && !end(sinks).crouch)
  notes.push('crouched on a head, upright off it, low under somebody')
}
// 6. At random: blocks of every height with roofs and shelves over them, a ladder or two, keys as they come.
{
  let seed = 29, ticks = 0
  const random = () => (seed = Math.imul(seed, 1103515245) + 12345 & 0x7fffffff) / 0x7fffffff
  for (let n = 0; n < 60; n++) {
    const made = new Map()
    const columns = cubes((x, z) => {
      const key = x * 100 + z
      if (!made.has(key)) {
        const h = [0, 0, 1, 2, 3, 4][Math.floor(random() * 6)], gap = [.9, 1, 1.5, 1.8, 2, 3][Math.floor(random() * 6)]
        made.set(key, [...h ? [block(0, h, random() < .1 ? 15 : 0)] : [], ...random() < .4 ? [block(h + gap, h + gap + 1)] : []])
      }
      return made.get(key)
    })
    for (let x = LOW.x; x <= HIGH.x; x++) for (let z = LOW.z; z <= HIGH.z; z++) columns(x, z)
    const inputs = []
    while (inputs.length < 300) {
      const a = random() * 7, act = (random() < .5 ? DUCK : 0) | (random() < .4 ? SPRINT : 0) | (random() < .4 ? HOLD : 0), jump = random() < .5 ? JUMP : 0
      const go = [Math.round(1000 * Math.cos(a)), Math.round(1000 * Math.sin(a))]
      for (let i = 0; i < 6; i++) inputs.push([...go, act | (i ? 0 : jump)])
    }
    const x = Math.floor(random() * 16 - 4), z = Math.floor(random() * 10 - 5), y = columns(x, z).spans.at(-1)?.hi ?? 0
    // Somebody in every third, on the open top of a cell next to it, up to whom nothing reaches.
    const top = columns(x + 1, z)?.spans.at(-1)?.hi ?? 0, others = n % 3 ? undefined : [{x: x + 1, z, y: top, height: BODY}]
    ticks += sound(columns, run(columns, {x, z, y}, inputs, {hands: n % 4 !== 3, speed: [6, 9, 15][n % 3], others}), 'wandering ' + n, others).length
  }
  for (const [what, n] of Object.entries(seen)) assert.ok(n > 9, `the runs covered ${what}: ${n}`)
  notes.push(`${ticks} wandering ticks, ${seen.air} in the air of all, ${seen.low} of them low under something, ${seen.stood} stood up`)
}
if (casesOut) fs.writeFileSync(casesOut, cases.join('\n') + '\n')

// An NPC sent off a ledge leaps with the key held so its hands catch nothing: upright all the way.
{
  const three = cubes(x => x <= 1 ? [block(0, 3)] : []), way = nav.findPath({columns: three, solid: none}, {x: 0, z: 0, y: 3}, [{x: 5, z: 0, y: 0}], {inside: boxed})
  let w = {x: 0, z: 0, y: 3, vy: 0, crouch: false, grip: 0}, at = 0, keys = 0
  for (let n = 0; at < way.length && n < 200; n++) {
    const go = nav.steer(w, way, at); at = go.at
    if (at >= way.length) break
    w = move(w, go.mx, go.mz, go.act, none, three); if (w.vy && go.act & DUCK) keys++
    assert.ok(!w.crouch && !clinging(w.grip ?? 0), says(w))
  }
  assert.ok(at >= way.length && w.y === 0 && keys > 5, says([w, at, keys]))
  notes.push('an NPC sent down three drops upright')
}

// ---- The module ----
{
  const ids = {}, id = name => ids[name] ??= {name, isEqual(o) { return o === this }, toHexString() { return 'c0ffee' + name }}
  const {api, client, timer, db, survey} = game, {perform, characterOf, sceneOf} = api.inside
  let clock = 1_000_000n
  const a = client(id('A')), who = id('A')
  const tick = (camps = false) => {
    clock += TICK_MICROS; a.timestamp.microsSinceUnixEpoch = clock
    if (camps) { const row = db.campClock.roomId.find('alpha'); if (row) api.campTurn(timer(clock), {clock: row}) }
  }
  tick(); api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
  for (let i = 0; i < 24; i++) tick(true)
  const unit = [...db.campUnit.iter()].find(u => u.camp === 'ember')?.key, s = sceneOf(timer(clock), 'alpha')
  assert.ok(unit, 'ember sent its fighter')
  const load = () => { const seed = survey.seedFor('alpha', 0); for (const c of survey.windowFor(db.explorer.identity.find(who))) if (!db.chunk.key.find(c.key)) db.chunk.insert({key: c.key, roomId: 'alpha', payload: JSON.stringify(survey.materialize('alpha', seed, c.cx, c.cz))}) }
  const player = {body: () => db.motion.identity.find(who), walk: (mx, mz, act) => api.stepIntent(a, {sequence: player.body().sequence + 1, mx, mz, act}),
    set(at) {
      const cell = {x: cellOf(at.x), z: cellOf(at.z)}
      db.player.identity.update({...db.player.identity.find(who), ...cell, health: 20})
      db.explorer.identity.update({...db.explorer.identity.find(who), ...cell, readyAt: 0n, downUntil: 0n, nextStep: 0n})
      db.motion.identity.update({...player.body(), y: 0, vy: 0, crouch: false, grip: 0, ...at}); load()
    }}
  const npc = {body: () => db.npcBody.key.find(unit), walk: (mx, mz, bits) => perform(timer(clock), characterOf(timer(clock), 'npc:' + unit), {act: 'walk', mx, mz, bits}),
    set(at) {
      db.npc.key.update({...db.npc.key.find(unit), x: cellOf(at.x), z: cellOf(at.z), health: 20})
      db.npcBody.key.update({...db.npcBody.key.find(unit), y: 0, vy: 0, crouch: false, grip: 0, readyAt: 0n, downUntil: 0n, equipment: '', ...at})
    }}
  const beside = {x: -19 + EAST, z: -28}, ground = {x: -22, z: -28}, off = {x: -40, z: -40}
  const at = c => { const {x, z, y, vy, crouch, grip} = c.body(); return {x, z, y, vy, crouch, grip} }
  // Each on its own, the other well away: the same rows for the same keys, and with crouch held in the air the same as without.
  const go = (from, keys) => {
    const rows = []
    for (const c of [player, npc]) {
      (c === npc ? player : npc).set(off); c.set(from)
      const track = keys.map(([mx, mz, act]) => { tick(); c.walk(mx, mz, act); return at(c) }); rows.push(track)
      for (const w of track) assert.ok(!w.crouch || !w.vy || clinging(w.grip), 'crouched in the air: ' + says(w))
    }
    assert.deepEqual(rows[1], rows[0], 'an NPC as a player')
    return rows[0]
  }
  for (const [what, from, keys] of [
    ['a jump', ground, [[300, 0, JUMP], ...repeat(16, [300, 0, 0])]],
    ['a feathered one', ground, [[0, 0, JUMP | HOLD], ...repeat(30, [0, 0, HOLD])]],
    ['a wallrun', beside, [[0, 0, JUMP | SPRINT], ...repeat(30, [0, 0, SPRINT])]],
    ['a fall', {...ground, y: 9, vy: FALLING}, repeat(30, [0, 500, 0])]]) {
    const plain = go(from, keys), first = plain.findIndex(w => w.vy !== 0), held = go(from, keys.map((k, i) => i <= first && what !== 'a fall' ? k : ducked([k])[0]))
    const lands = plain.findIndex((w, i) => i > first && w.vy === 0); assert.ok(lands > 8, what)
    assert.deepEqual(held.slice(0, lands), plain.slice(0, lands), what + ' with crouch held')
    assert.deepEqual(held[lands], {...plain[lands], crouch: true}, 'and down there crouched')
    assert.ok(held[lands + 1]?.crouch ?? true, 'and crouched after it')
  }
  // Off the tower's edges crouched: into the hang, or down upright with something in the hands.
  const deep = []
  for (let x = -40; x <= 40 && deep.length < 6; x++) for (let z = -40; z <= 40 && deep.length < 6; z++) {
    const c = s.columns(x, z); if (!c || s.solid(x, z)) continue
    for (const y of walk.floors(c, x, z)) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (y < 2.5 || walk.reseat(s.columns, x, z, y) !== y) continue
      let w = {x, z, y, vy: 0, crouch: false, grip: 0}
      for (let i = 0; i < 22; i++) w = move(w, dx * 1000, dz * 1000, DUCK, s.solid, s.columns)
      if (hanging(w.grip ?? 0)) deep.push({x, z, y, dx, dz})
    }
  }
  assert.ok(deep.length >= 4, 'edges to hang from')
  for (const e of deep) {
    const track = go({x: e.x, z: e.z, y: e.y}, [...repeat(22, [e.dx * 1000, e.dz * 1000, DUCK]), ...repeat(3, [0, 0, 0]), ...repeat(40, [0, 0, DUCK])])
    assert.ok(hanging(track[21].grip) && hanging(track[24].grip) && !hanging(track[25].grip) && track.at(-1).y < e.y - 1, says(e))
    // Let go of under something low, the row says so, and the next press drops both.
    const loose = go({...track[21], grip: track[21].grip + walk.LEFT}, [[0, 0, DUCK]]); assert.ok(dropping(loose[0].grip), says(loose[0]))
    const fell = track.slice(25).filter(w => w.vy); assert.ok(fell.length && fell.every(w => !w.crouch && !clinging(w.grip)))
  }
  notes.push(`a player and an NPC the same through the real reducers, ${deep.length} edges included`)
}
console.log('PASS crouch: ' + notes.join('; '))
