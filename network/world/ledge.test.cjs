// Ledge catch and hang: walk.ts move() over hand-built cube columns. Falling
// past a ledge in reach catches it, holding jump pulls up (a peek until the
// feet reach the ledge), ducking or busy hands let go, and a ladder's top
// hangs the same way.
// Usage: NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/ledge.test.cjs [CASES_OUT]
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
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'ledge-'))
stage(out, {world: path.join(__dirname, 'fixtures/tower-world.json'), catalog: path.join(__dirname, 'fixtures/tower-tiles.json')})
const program = ts.createProgram([out + '/src/walk.ts'],
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
const errors = ts.getPreEmitDiagnostics(program)
assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
program.emit()
const walk = require(out + '/check/walk.js')
const {move, JUMP, DUCK, HOLD, SPENT, HANG, HANG_REACH, BODY, RADIUS, STEP, STEP_UP, MANTLE_SPEED, hanging, climbing, clinging, dropping, quantize, cellOf} = walk
const notes = []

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
    for (const s of c.spans) lines.push(s.ramp ? ['rp', x, z, s.lo, s.hi, s.ramp.x, s.ramp.z, s.ramp.dx, s.ramp.dz].join(' ')
      : 'sp ' + x + ' ' + z + ' ' + s.lo + ' ' + s.hi + (s.climb ? ' ' + s.climb : '')), s.lip && lines.push(['lip', x, z, s.lip.faces, s.lip.lo, s.lip.hi].join(' '))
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
const inside = (columns, w) => {
  const h = w.crouch ? walk.CROUCH : BODY
  for (let k = cellOf(w.x - RADIUS + 1 / 1024); k <= cellOf(w.x + RADIUS - 1 / 1024); k++)
    for (let j = cellOf(w.z - RADIUS + 1 / 1024); j <= cellOf(w.z + RADIUS - 1 / 1024); j++)
      for (const s of columns(k, j)?.spans ?? []) if (!s.ramp && s.lo < w.y + h - 1e-9 && s.hi > w.y + STEP_UP + 1e-9) return true
  return false
}
const neverInside = (columns, path, what) => path.forEach((w, i) => assert(!inside(columns, w), what + ': inside at tick ' + i + ' ' + JSON.stringify(w)))
// Never up by more than a jump's first tick (a catch takes the feet to the
// hang, at most where they were), never across by more than a step.
const smooth = (path, what) => {
  for (let i = 1; i < path.length; i++)
    assert(path[i].y - path[i - 1].y <= walk.JUMP_SPEED * 0.05 + 1 / 4096 && Math.abs(path[i].x - path[i - 1].x) <= STEP + 1 / 4096
      && Math.abs(path[i].z - path[i - 1].z) <= STEP + 1 / 4096, what + ': a jump at tick ' + i)
}
const hangs = path => path.filter(w => hanging(w.grip)).length
const face = {x:1.5 - RADIUS, z:0.5, y:0, vy:0, crouch:false}
const jump = [[0, 0, JUMP], ...repeat(30, [0, 0, 0])]
const offTop = path => path.every(w => w.x <= 1.5 - RADIUS + 1 / 1024)

assert.deepEqual([HANG, hanging(9), hanging(10), hanging(13), hanging(14), clinging(11), climbing(11), HANG_REACH], [9, false, true, true, false, true, false, 2])

// A three-cube wall: a plain jump beside it, no input at all, catches the
// ledge falling back and hangs with the feet two cubes under it.
const three = tower(0, x => x >= 2 ? [{lo:0, hi:3}] : [])
const caught = run(three, face, jump)
{
  const at = caught.findIndex(w => hanging(w.grip))
  assert(at > 0 && caught[at - 1].vy < 0, 'caught falling: ' + at)
  assert.deepEqual(caught.at(-1), {...face, y:1, vy:0, grip:HANG + 1}, 'hangs toward +x, feet a cube up')
  assert(offTop(caught))
  neverInside(three, caught, 'catch')
  notes.push('a plain jump catches a three-cube ledge')
}
const hung = caught.at(-1)
// Four cubes are out of the hands' reach: the jump lands again.
{
  const four = tower(0, x => x >= 2 ? [{lo:0, hi:4}] : [])
  const path = run(four, face, jump)
  assert(hangs(path) === 0 && path.at(-1).y === 0 && path.at(-1).vy === 0, 'four cubes: ' + JSON.stringify(path.at(-1)))
  // Two cubes: the hands pass the ledge with the feet at the floor, so no hang.
  const two = tower(0, x => x >= 2 ? [{lo:0, hi:2}] : [])
  assert.equal(hangs(run(two, face, jump)), 0, 'no hang with the feet on the floor')
  notes.push('four cubes and two are not caught')
}
// A press of jump, held, pulls up, smoothly, and onto the ledge.
const shelf = tower(0, x => x >= 2 ? [{lo:2, hi:3}] : [])
const pull = n => [[0, 0, JUMP | HOLD], ...repeat(n - 1, [0, 0, HOLD])]
{
  const path = run(shelf, hung, pull(30))
  assert.equal(path[0].y, quantize(1 + MANTLE_SPEED * 0.05), 'rising at the mantle speed')
  assert(hanging(path[0].grip) && path[0].vy === MANTLE_SPEED)
  const end = path.at(-1)
  assert(end.y === 3 && end.vy === 0 && end.grip === 0 && end.x > 1.5, 'stands on the ledge: ' + JSON.stringify(end))
  assert(path.some(w => w.grip === 1), 'committed as a mantle toward +x')
  smooth([hung, ...path], 'pull up')
  neverInside(shelf, path, 'pull up')
  notes.push('the held pull stands on the ledge')
}
// The same over a block to push off: up off it, and onto the ledge while jump stays held,
// at once pushing toward it and a moment later with no push. A tap only jumps, and is caught again.
{
  const still = run(three, hung, pull(30)), pushing = run(three, hung, pull(30).map(([, , act]) => [1000, 0, act]))
  for (const path of [still, pushing]) {
    assert(path[0].vy > MANTLE_SPEED && !path[0].grip, 'a jump: ' + JSON.stringify(path[0]))
    assert(path.at(-1).y === 3 && path.at(-1).vy === 0 && path.at(-1).x > 1.5 - RADIUS && !hangs(path), 'and onto it: ' + JSON.stringify(path.at(-1)))
    smooth([hung, ...path], 'up off a block'); neverInside(three, path, 'up off a block')
  }
  assert.equal(pushing.findIndex(w => w.grip === 1), 1); assert.equal(still.findIndex(w => w.grip === 1), 4)
  for (const n of [1, 2, 3, 4]) {
    const tap = run(three, hung, [...pull(n), ...repeat(30, [0, 0, 0])])
    assert(tap.every(w => !(w.grip >= 1 && w.grip <= 4)), 'a tap pulls up nowhere')
    assert.deepEqual(tap.at(-1), hung, 'caught again: ' + JSON.stringify(tap.at(-1)))
  }
  notes.push('over a block a press jumps, held it goes on onto the ledge')
}
// Jump held on from before the catch does nothing: neither pulls up nor jumps, whether it was a
// jump, a feathered fall or a slide that came to the ledge, and however long it stays held.
// Let go and pressed again it pulls up.
for (const [what, columns] of [['over a wall', three], ['a shelf', shelf]]) for (const push of [0, 1000]) for (const start of [face, {...face, y:2.4, vy:-1}, {...face, y:2.9, vy:-9}]) {
  if (push && columns === shelf && start === face) continue // It walks under that one.
  const path = run(columns, start, [[push, 0, start.vy ? HOLD : JUMP | HOLD], ...repeat(60, [push, 0, HOLD])])
  const at = path.findIndex(w => hanging(w.grip))
  assert(at >= 0 && path.slice(at).every(w => w.y === 1 && w.vy === 0 && w.grip === HANG + 1 && Math.abs(w.x - hung.x) < 1 / 1024), `held into ${what} ${push}: ` + JSON.stringify(path.at(-1)))
  const again = run(columns, path.at(-1), [[push, 0, 0], ...pull(30).map(([, , act]) => [push, 0, act])])
  assert(hanging(again[0].grip) && again.at(-1).y === 3 && again.at(-1).grip === 0, 'a new press: ' + JSON.stringify(again.at(-1)))
}
notes.push('jump held on from before the catch settles into the hang')
// One press, held, with every way to come to it: a ledge the hands can hold, with room to hang from it, is
// caught, and takes a new press; the same thing with no hold on it, or no room to hang, is gone up at once,
// with jump neither let go nor pressed again. In pairs that differ in only that, from each side.
{
  const DIRS = [, [1, 0], [-1, 0], [0, 1], [0, -1]]
  // What stands from two cells ahead on, by how far to the side; the top cell of the wall is a slope or carries a ledge.
  const slope = (lo, up) => (x, z, [dx, dz]) => ({lo, hi:lo + 1, ramp:{x, z, dx:dx * up, dz:dz * up}})
  const over = (h, more) => () => (x, z, d) => [{lo:0, hi:h}, ...more ? [more(x, z, d)] : []]
  const lip = (lo, hi) => ({lip:{lo:hi - 0.2, hi, faces:15}, lo, hi})
  const pairs = [
    ['a three-cube block', {spans:over(3)}, 1, 3, 'a two-cube one', {spans:over(2)}, 2],
    ['two cubes and a half', {spans:over(2.5)}, 0.5, 2.5, 'with a slope on it, its high side near', {spans:over(2.5, slope(2.5, -1))}, 3.199],
    ['a slope whose high side is in reach', {spans:over(2, slope(2, -1))}, 1, 2.699, 'the same half a cube higher', {spans:over(2.5, slope(2.5, -1))}, 3.199],
    ['a ledge out of a wall', {spans:() => () => [lip(0, 2.5)]}, 0.5, 2.5, 'between ones half a cube higher that are in the way of the hands',
      {spans:side => () => [lip(0, side ? 2.5 : 2)]}, 2.5, 0.2],
    ['a shelf over a pit', {spans:over(3), floor:0.4}, 1, 3, 'over a step', {spans:over(3), floor:1}, 3],
  ]
  const build = ({spans, floor = 0}, d, base) => {
    const [dx, dz] = DIRS[d]
    const at = (x, z) => ({ahead:x * dx + z * dz, side:dx ? z : x})
    const shape = (x, z) => { const {ahead, side} = at(x, z); return ahead >= 2 ? spans(side)(x, z, DIRS[d]) : ahead > -6 && floor ? [{lo:0, hi:floor}] : [] }
    return (x, z) => Math.abs(x) <= 6 && Math.abs(z) <= 6 ? {base, spans:shape(x, z).map(s => ({...s, lo:s.lo + base, hi:s.hi + base, ...s.lip && {lip:{...s.lip, lo:s.lip.lo + base, hi:s.lip.hi + base}}}))} : undefined
  }
  let vaults = 0, caught = 0
  for (const [name, can, rest, top, other, cannot, onto, shy = 0] of pairs) for (const d of [1, 2, 3, 4]) for (const base of [0, 3]) for (const near of [1.5 - RADIUS, 1, 0.6]) for (const side of shy ? [-shy, shy] : [0, 0.3, -0.5]) {
    const [dx, dz] = DIRS[d], start = floor => ({x:quantize(dx * near + (dx ? 0 : side)), z:quantize(dz * near + (dz ? 0 : side)), y:base + floor, vy:0, crouch:false, grip:0})
    const push = act => [dx * 1000, dz * 1000, act], held = [push(JUMP | HOLD), ...repeat(50, push(HOLD))], where = ` toward ${d} at ${base} from ${near}, ${side} to the side`
    // Can be hung from: hands on it, and there it stays, until let go and pressed anew.
    {
      const columns = build(can, d, base), path = run(columns, start(can.floor ?? 0), held), at = path.findIndex(w => hanging(w.grip))
      assert(at > 0 && path.slice(at).every(w => w.y === base + rest && w.vy === 0 && w.grip === HANG + d), name + where + ' is caught: ' + JSON.stringify(path.at(-1)))
      const press = run(columns, path.at(-1), [push(0), push(JUMP | HOLD), ...repeat(40, push(HOLD))])
      const again = press.slice(press.findIndex(w => w.grip === d)).find(w => !w.grip) ?? press.at(-1)
      assert(Math.abs(again.y - base - top) < 1 / 512 && again.vy === 0 && !again.grip, name + where + ' takes a new press: ' + JSON.stringify(again))
      neverInside(columns, path, name + where); caught++
    }
    // Can't: up at once, by the press it jumped with, or by one from before that.
    {
      const columns = build(cannot, d, base), from = start(cannot.floor ?? 0)
      for (const [how, w, inputs] of [['jumping', from, held], ['in the air already', {...start((cannot.floor ?? 0) + 1), ...near > 1 && {x:from.x - 0.2 * dx, z:from.z - 0.2 * dz}, vy:4}, held.map(() => push(HOLD))]]) {
        const path = run(columns, w, inputs), up = path.findIndex(w => w.grip === d), end = path.at(-1), what = other + where + ' ' + how
        assert(hangs(path) === 0 && up >= 0, what + ' is gone up: ' + JSON.stringify(end))
        const stood = path.slice(up).find(w => !w.grip)
        assert(Math.abs(stood.y - base - onto) < 1 / 256 && stood.vy === 0 && (stood.x * dx + stood.z * dz) > 1.5, what + ' stands on it: ' + JSON.stringify(stood))
        smooth([w, ...path], what); neverInside(columns, path, what); vaults++
      }
      // Let go on the way it goes up nothing.
      const tap = run(columns, from, [push(JUMP), ...repeat(30, push(0))])
      assert(tap.every(w => w.y < base + (cannot.floor ?? 0) + 1.3), other + where + ' takes jump held')
    }
  }
  notes.push(caught + ' ledges to hang from caught and held, ' + vaults + ' others gone up by one press')
}
// Walls of every height with something on top, one press held: in reach with room to stand on, it ends up on it or hanging
// from it, never back on the floor, and from there a new press gets it up.
{
  let on = 0, hung = 0
  for (let h = 0.5; h <= 3; h += 0.25) for (const what of ['flat', 'to', 'fro', 'along', 'back', 'roof']) for (const x0 of [1.5 - RADIUS, 0.9]) for (const z0 of [0, 0.2, ...what === 'along' || what === 'back' ? [] : [-0.45]]) {
    const ramp = (x, z) => ({to:[-1, 0], fro:[1, 0], along:[0, 1], back:[0, -1]})[what] && {lo:h, hi:h + 1, ramp:{x, z, dx:({to:-1, fro:1})[what] ?? 0, dz:({along:1, back:-1})[what] ?? 0}}
    const columns = tower(0, (x, z) => x >= 2 ? [{lo:0, hi:h}, ...ramp(x, z) ? [ramp(x, z)] : [], ...what === 'roof' ? [{lo:h + 2, hi:h + 3}] : []] : [])
    // How high it would stand there, just past the edge.
    const high = Math.max(...[-RADIUS, 0, RADIUS].map(s => { const c = columns(2, cellOf(z0 + s)); return Math.max(...c.spans.filter(s => s.lo <= h).map(s2 => walk.topOf(s2, 1.8, z0 + s))) }))
    if (high > 3.1) continue
    const path = run(columns, {x:x0, z:quantize(z0), y:0, vy:0, crouch:false}, [[1000, 0, JUMP | HOLD], ...repeat(50, [1000, 0, HOLD])]), end = path.at(-1)
    const stands = w => w.vy === 0 && !w.grip && w.y >= h - 1 / 512 && w.x > 1.5, up = path.some(stands)
    assert(up || hanging(end.grip), `${h} ${what} from ${x0},${z0}: ` + JSON.stringify(end))
    if (!up) { const last = run(columns, end, [[1000, 0, 0], [1000, 0, JUMP | HOLD], ...repeat(40, [1000, 0, HOLD])]); assert(last.some(stands), `${h} ${what} from ${x0},${z0} takes a new press: ` + JSON.stringify(last.at(-1))) }
    up ? on++ : hung++
  }
  notes.push(on + ' tops stood on and ' + hung + ' hung from, none missed')
}
// Releasing jump before the feet reach the ledge lowers back to the hang: a
// peek. Holding on again goes on only by a new press.
{
  const path = run(shelf, hung, [...pull(5), ...repeat(10, [0, 0, 0]), ...pull(20)])
  const late = run(shelf, hung, [...pull(5), ...repeat(2, [0, 0, 0]), ...repeat(20, [0, 0, HOLD])])
  assert.deepEqual(late.at(-1), hung, 'lowered all the way with it held again')
  assert(path[4].y > 2 && hanging(path[4].grip), 'peeking: ' + JSON.stringify(path[4]))
  assert(path[5].vy < 0 && hanging(path[5].grip), 'lowering')
  assert.deepEqual(path[14], hung, 'back to the hang')
  assert(path.slice(0, 15).every(w => hanging(w.grip) && w.x === hung.x))
  assert.equal(path.at(-1).y, 3, 'then onto the ledge')
  smooth([hung, ...path], 'peek')
  notes.push('released before the top, back to the hang')
}
// No room on top: the pull peeks a cube under the ledge and goes no higher.
{
  const capped = tower(0, x => x >= 2 ? [{lo:2, hi:3}, {lo:4, hi:5}] : [])
  const path = run(capped, hung, pull(30))
  assert(path.every(w => hanging(w.grip) && w.x === hung.x) && top(path) === 2, 'peeks only: ' + top(path))
  const back = run(capped, path.at(-1), repeat(10, [0, 0, 0]))
  assert.deepEqual(back.at(-1), hung)
  // No room for the hands (a span right over the ledge): nothing to catch.
  const shut = tower(0, x => x >= 2 ? [{lo:0, hi:3}, {lo:3.25, hi:5}] : [])
  assert.equal(hangs(run(shut, face, jump)), 0, 'no room for the hands')
  notes.push('a blocked top only peeks, no hand room no catch')
}
// A low roof over the walker stops the pull with the head under it.
{
  const roof = tower(0, x => x >= 2 ? [{lo:2, hi:3}] : x === 1 ? [{lo:4.2, hi:5}] : [])
  const path = run(roof, hung, pull(20))
  assert(path.every(w => hanging(w.grip) && w.y + BODY <= 4.2), 'under the roof')
  neverInside(roof, path, 'roof')
}
// Ducking drops: down to the floor, never back on that ledge on the way, though
// jump is held (the next one down is chain.test.cjs's); on the floor it can jump and catch again.
{
  const path = run(three, hung, [[0, 0, DUCK], ...repeat(20, [0, 0, HOLD])])
  assert(dropping(path[0].grip), 'let go')
  const landed = path.findIndex(w => w.vy === 0)
  assert(landed > 0 && path[landed].y === 0 && path[landed].grip === 0, 'on the floor: ' + JSON.stringify(path[landed]))
  assert(path.slice(0, landed).every(w => dropping(w.grip) || w.grip === 0), 'no regrab while falling')
  // Falling with duck held catches nothing either.
  const ducked = run(three, face, [[0, 0, JUMP], ...repeat(30, [0, 0, DUCK])])
  assert.equal(hangs(ducked), 0, 'falling while ducking catches nothing')
  notes.push('duck drops with no regrab')
}
// Hands: a drawn weapon catches nothing, and drawing while hanging lets go.
{
  const drawn = run(three, face, jump, none, false)
  assert(hangs(drawn) === 0 && drawn.at(-1).y === 0, 'no catch with a weapon drawn')
  const busy = run(three, hung, repeat(20, [0, 0, HOLD]), none, i => i < 2)
  assert(hanging(busy[1].grip) && busy[2].grip === SPENT, 'busy hands let go')
  assert(busy.at(-1).y === 0 && offTop(busy))
  notes.push('a drawn weapon blocks the catch, drawing drops')
}
// Any direction: a wall behind (-z) is caught with no input toward it, and
// jumping off the edge of a three-cube platform catches the edge left behind.
{
  const back = tower(0, (x, z) => z <= -1 ? [{lo:0, hi:3}] : [])
  const path = run(back, {x:0.5, z:-0.5 + RADIUS, y:0, vy:0, crouch:false}, jump)
  assert.equal(path.at(-1).grip, HANG + 4, 'toward -z')
  const platform = tower(0, x => x <= 1 ? [{lo:0, hi:3}] : [])
  const off = run(platform, {x:1.2, z:0.5, y:3, vy:0, crouch:false}, [[1000, 0, JUMP], [1000, 0, 0], [1000, 0, 0], ...repeat(30, [0, 0, 0])])
  const end = off.at(-1)
  assert(end.grip === HANG + 2 && end.y === 1 && cellOf(end.x) === 2, 'jumped off and caught the edge: ' + JSON.stringify(end))
  neverInside(platform, off, 'jump off')
  // And back up onto it.
  assert.equal(run(platform, end, pull(30)).at(-1).y, 3)
  notes.push('caught in any direction, jumping off an edge too')
}
// Hanging from a ledge with nothing under it, a jump press is no new jump (over a
// block it is: holdleap.test.cjs), and a four-cube wall stays out of reach.
{
  const path = run(tower(0, x => x >= 2 ? [{lo:2, hi:3}] : []), hung, repeat(10, [0, 0, JUMP]))
  assert(path.every(w => hanging(w.grip) && w.y === 1), 'no jump from a hang')
  const terrace = tower(0, x => x >= 2 ? [{lo:0, hi:4}] : [])
  assert(top(run(terrace, face, [[1000, 0, JUMP | HOLD], ...repeat(40, [1000, 0, HOLD])])) < 2)
}
// A ladder's top hangs: climbing a tagged five-cube face, the climb turns into
// the hang as the hands reach the top, and there it stays, jump held on or let
// go; a new press stands on top.
{
  const ladder = tower(0, x => x >= 2 ? [{lo:0, hi:5, climb:2}] : [])
  const up = [[1000, 0, JUMP | HOLD], ...repeat(80, [1000, 0, HOLD])]
  const path = run(ladder, face, up)
  const first = path.findIndex(w => hanging(w.grip))
  assert(first > 0 && climbing(path[first - 1].grip) && path[first - 1].y < 3 && path[first].y >= 3 && path[first].y < 3 + walk.CLIMB_SPEED * 0.05, 'climb into the hang: ' + JSON.stringify(path.slice(first - 1, first + 1)))
  assert.deepEqual(path.at(-1), {...face, y:3, vy:0, grip:HANG + 1}, 'held on: it hangs')
  smooth(path, 'ladder')
  assert.equal(run(ladder, path.at(-1), up.slice(0, 30)).at(-1).y, 5, 'a new press right away')
  const stop = run(ladder, face, [...up.slice(0, first + 2), ...repeat(20, [0, 0, 0])])
  assert.deepEqual(stop.at(-1), {...face, y:3, vy:0, grip:HANG + 1}, 'released at the top, hanging')
  assert.equal(run(ladder, stop.at(-1), pull(30)).at(-1).y, 5, 'the held pull tops out')
  // A short ladder (two cubes) has no room to hang under its top: it tops
  // out as a mantle, as before.
  const short = tower(0, x => x >= 2 ? [{lo:0, hi:2, climb:2}] : [])
  const low = run(short, face, up)
  assert(hangs(low) === 0 && low.at(-1).y === 2, 'short ladder: ' + JSON.stringify(low.at(-1)))
  notes.push('a ladder top is the same hang and needs the held pull')
}
// From the open terrain, a tower's outer wall (base 1) three cubes over the ground.
{
  const edge = tower(1, x => x === 12 ? [{lo:1, hi:4}] : [])
  const path = run(edge, {x:12.5 + RADIUS + 1 / 4096, z:0, y:0, vy:0, crouch:false}, jump)
  assert.equal(path.at(-1).grip, HANG + 2, 'caught the tower edge: ' + JSON.stringify(path.at(-1)))
  const on = run(edge, path.at(-1), pull(30)).at(-1)
  assert(on.y === 4 && cellOf(on.x) === 12 && on.vy === 0, 'onto the tower: ' + JSON.stringify(on))
}
// Seeded wandering among walls one to five cubes high, jumping, holding and
// ducking: never inside a cube, smooth, and some ledges caught and climbed.
{
  const walls = tower(0, (x, z) => {
    const h = ((x * 7 + z * 13) % 6 + 6) % 6
    return (x + z) % 3 === 0 && h > 0 ? [{lo:0, hi:h}] : []
  })
  let rng = 5
  const next = () => (rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0) / 4294967296
  const inputs = []
  for (let i = 0; i < 200; i++) {
    const a = next() * 2 * Math.PI, hold = next() < 0.5, jumpNow = next() < 0.6, duck = next() < 0.1, still = next() < 0.3
    for (let j = 0; j < 10; j++) inputs.push(still ? [0, 0, (j === 0 && jumpNow ? JUMP : 0) | (hold ? HOLD : 0)]
      : [Math.round(Math.sin(a) * 1000), Math.round(Math.cos(a) * 1000), (j === 0 && jumpNow ? JUMP : 0) | (hold ? HOLD : 0) | (duck ? DUCK : 0)])
  }
  const fence = (x, z) => x < -5 || x > 13 || z < -5 || z > 5
  const path = run(walls, {x:0.5, z:0.5, y:0, vy:0, crouch:false}, inputs, fence)
  neverInside(walls, path, 'wandering')
  smooth(path, 'wandering')
  path.forEach((w, i) => { if (i && hanging(w.grip) && !hanging(path[i - 1].grip)) assert(w.y <= path[i - 1].y, 'a catch never lifts the feet: ' + i) })
  const catches = path.filter((w, i) => hanging(w.grip) && !hanging(path[i - 1]?.grip ?? 0)).length
  const pulled = path.filter((w, i) => w.grip >= 1 && w.grip <= 4 && (hanging(path[i - 1]?.grip ?? 0) || walk.upon(path[i - 1]?.kick ?? 0))).length
  assert(catches >= 3 && pulled >= 1, 'caught ' + catches + ', pulled up ' + pulled)
  notes.push(catches + ' catches and ' + pulled + ' pull-ups in ' + path.length + ' wandering ticks')
}

if (casesOut) fs.writeFileSync(casesOut, cases.join('\n') + '\n')
console.log('PASS ledge: ' + notes.join(', '))
