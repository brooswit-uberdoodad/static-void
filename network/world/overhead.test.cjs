// Ledges that stick out of walls and beams through the middle of a cell (walk.ts
// Span.lip, Span.beam, sling), over hand-built blocks with walk.ts on its own:
//   1. a ledge is where it is drawn: LIP out of the faces that have it, in the way of
//      a body beside it, under its feet and over its head, and of nobody else;
//   2. it is held like any: caught, chained, pulled up onto and off, along it, round
//      outside corners where both faces have one, into inside ones, and leapt from;
//   3. a beam is walked on, bumped into and hung under: caught falling past it only,
//      along its arms, across where they meet and on into the next, onto a ledge
//      at its end, and let go of by a new duck;
//   4. at random over all of it nobody is ever inside anything, holds what isn't
//      there, or takes back what it let go without passing it.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/overhead.test.cjs [CASES_OUT]
// CASES_OUT, if given, receives cases the C# StaticVoidWalk must match exactly
// (tools/world/WalkParity.cs).
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const world = __dirname, casesOut = process.argv[2], notes = []
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'overhead-'))
require('./stage.cjs').stage(out)
ts.createProgram([out + '/src/walk.ts'], {strict: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const walk = require(out + '/check/walk.js')
const {move, quantize, cellOf, hanging, slung, keeping, clinging, dropping, handsOn, JUMP, DUCK, HOLD, SPRINT, AWAY, PLUS, MINUS, SPENT, HANG, HANG_REACH, KEPT, SLUNG, BEAM_HANG,
  LEFT, LEAP, SHIMMY_SPEED, HAND, BODY, CROUCH, RADIUS, STEP, STEP_UP, TICK_SECONDS, LIP, BEAM} = walk
const EDGE = 1 / 1024, GRID = 4096, FULL = 1000, N = 9, DIRS = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]], says = w => JSON.stringify(w)
const cases = [], none = () => false, repeat = (n, input) => Array.from({length: n}, () => input), end = track => track.at(-1)
const block = (lo, hi) => ({lo, hi}), E = 1, W = 2, NO = 4, S = 8, ALL = 15
// A block with a ledge at its top, a fifth of a cell thick, or as said.
const ledged = (lo, hi, faces, from = hi - 0.2, to = hi) => ({lo, hi, lip: {faces, lo: from, hi: to}}), beam = (lo, ways, thick = 0.3) => ({lo, hi: lo + thick, beam: ways})
const cubes = (spans, base = 0) => (x, z) => Math.abs(x) <= N && Math.abs(z) <= N ? {base, spans: spans(x, z) ?? []} : undefined

function run(columns, start, inputs, {solid = none, hands = () => true, wallrun = 0, feather = 0} = {}) {
  let was = hands(0)
  const lines = ['case', 'hands ' + (was ? 1 : 0)], rule = wallrun ? {ticks: wallrun, damper: 0.2, wall: () => 0} : undefined
  if (rule) lines.push('wr ' + wallrun + ' 0.2')
  if (feather) lines.push('fe ' + feather)
  for (let x = -N - 1; x <= N + 1; x++) for (let z = -N - 1; z <= N + 1; z++) {
    if (solid(x, z)) lines.push('b ' + x + ' ' + z)
    const c = columns(x, z)
    if (!c) continue
    lines.push('col ' + x + ' ' + z + ' ' + c.base)
    for (const s of c.spans) lines.push('sp ' + [x, z, s.lo, s.hi].join(' ')), s.lip && lines.push(['lip', x, z, s.lip.faces, s.lip.lo, s.lip.hi].join(' ')), s.beam !== undefined && lines.push(['beam', x, z, s.beam].join(' '))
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
  track.forEach((w, i) => { try { sound(columns, w, track[i - 1], i) } catch (e) { if (process.env.T) console.log(says(solids(columns, track[i-1].x, track[i-1].z)), says(inputs[i-1]), says(track.slice(Math.max(0,i-3),i+1))); throw e } })
  return track
}
// Everything there as boxes, on its own: walk.ts has its own way to them.
function solids(columns, x, z) {
  const all = [], frame = columns(cellOf(x), cellOf(z))
  for (let k = cellOf(x) - 1; k <= cellOf(x) + 1; k++) for (let j = cellOf(z) - 1; j <= cellOf(z) + 1; j++) {
    const c = columns(k, j)
    if (!c) continue
    const up = frame ? 0 : -c.base, add = (x0, x1, z0, z1, lo, hi, kind) => all.push({x0, x1, z0, z1, lo: lo + up, hi: hi + up, kind, k, j})
    for (const s of c.spans) {
      if (s.beam !== undefined) {
        const w = s.beam & 2 ? 0.5 : BEAM, e = s.beam & 1 ? 0.5 : BEAM, n = s.beam & 4 ? 0.5 : BEAM, b = s.beam & 8 ? 0.5 : BEAM
        add(k - w, k + e, j - BEAM, j + BEAM, s.lo, s.hi, 'beam'); add(k - BEAM, k + BEAM, j - b, j + n, s.lo, s.hi, 'beam')
        continue
      }
      add(k - 0.5, k + 0.5, j - 0.5, j + 0.5, s.lo, s.hi, 'block')
      if (s.lip) {
        const f = s.lip.faces, e = f & 1 ? LIP : 0, w = f & 2 ? LIP : 0, n = f & 4 ? LIP : 0, b = f & 8 ? LIP : 0
        if (e) add(k + 0.5, k + 0.5 + LIP, j - 0.5 - b, j + 0.5 + n, s.lip.lo, s.lip.hi, 'lip')
        if (w) add(k - 0.5 - LIP, k - 0.5, j - 0.5 - b, j + 0.5 + n, s.lip.lo, s.lip.hi, 'lip')
        if (n) add(k - 0.5 - w, k + 0.5 + e, j + 0.5, j + 0.5 + LIP, s.lip.lo, s.lip.hi, 'lip')
        if (b) add(k - 0.5 - w, k + 0.5 + e, j - 0.5 - LIP, j - 0.5, s.lip.lo, s.lip.hi, 'lip')
      }
    }
  }
  return all
}
const has = (b, x, z) => x >= b.x0 - EDGE && x <= b.x1 + EDGE && z >= b.z0 - EDGE && z <= b.z1 + EDGE
function sound(columns, w, was, i) {
  const h = w.crouch ? CROUCH : BODY, all = solids(columns, w.x, w.z), r = RADIUS - EDGE
  for (const b of all) assert.ok(!(b.x0 < w.x + r && b.x1 > w.x - r && b.z0 < w.z + r && b.z1 > w.z - r && b.lo < w.y + h - 1e-9 && b.hi > w.y + STEP_UP + 1e-9), `inside a ${b.kind} at tick ${i} ${says([was, w, b])}`)
  if (slung(w.grip) && was) {
    assert.ok(all.some(b => b.kind === 'beam' && Math.abs(b.lo - BEAM_HANG - w.y) <= 2 / GRID && w.x > b.x0 - 0.5 && w.x < b.x1 + 0.5 && w.z > b.z0 - 0.5 && w.z < b.z1 + 0.5), `under no beam at tick ${i} ${says([was, w])}`)
  } else if (hanging(w.grip) && was) {
    const [dx, dz] = DIRS[handsOn(w.grip) - HANG], ex = w.x + dx * (RADIUS + 0.05), ez = w.z + dz * (RADIUS + 0.05)
    const frame = columns(cellOf(w.x), cellOf(w.z))
    assert.ok([-1, 1].some(s => [HAND, HAND + 0.06].some(a => {
      const hx = ex + (dx ? 0 : s * a), hz = ez + (dz ? 0 : s * a), c = columns(cellOf(hx), cellOf(hz)), ground = c ? frame ? c.base : 0 : frame ? undefined : 0
      return [...all.filter(b => b.kind !== 'beam' && has(b, hx, hz)).map(b => b.hi), ...ground === undefined ? [] : [ground]].some(t => t > w.y && t <= w.y + HANG_REACH + EDGE
        && !all.some(b => has(b, hx, hz) && b.lo < t + walk.HAND_ROOM - EDGE && b.hi > t + EDGE))
    })), `holds nothing at tick ${i} ${says([was, w])}`)
  }
  if (!was) return
  // Into a hang, or round one from under, it also goes the width of a ledge.
  const most = Math.max(STEP, LEAP.out * TICK_SECONDS) + 1 / 2048 + (hanging(w.grip) || w.vy > 0 ? LIP : 0)
  assert.ok(Math.abs(w.x - was.x) <= most && Math.abs(w.z - was.z) <= most, `across too far at tick ${i} ${says([was, w])}`)
}
// Each hold taken: which way, and how high it hangs once it does.
const catches = track => track.flatMap((w, i) => { if (!i || !hanging(w.grip) || hanging(track[i - 1].grip)) return []; let j = i; while (track[j + 1] && hanging(track[j + 1].grip)) j++; return [[handsOn(w.grip) - HANG, Math.min(...track.slice(i, j + 1).map(w => w.y))]] })
const near = (a, b, e = 0.003) => Math.abs(a - b) <= e, into = (d, act = 0) => [DIRS[d][0] * FULL, DIRS[d][1] * FULL, act], other = d => d % 2 ? d + 1 : d - 1, FACE = [0, W, E, S, NO], key = act => [0, 0, act]
// A wall ahead toward d: blocks from the next cell on. far: how far a body is from its middle against it.
const toward = (d, spans, base) => cubes((x, z) => x * DIRS[d][0] + z * DIRS[d][1] === 1 ? spans : [], base)
const at = (d, far) => ({x: quantize(DIRS[d][0] * far), z: quantize(DIRS[d][1] * far)}), WALL = 0.5 - RADIUS, OUT = WALL - LIP
const hung = (d, top, more = {}) => ({...at(d, OUT), y: top - HANG_REACH, grip: HANG + d, ...more})
const far = (d, w) => w.x * DIRS[d][0] + w.z * DIRS[d][1]

// 1. In the way, underfoot and overhead.
for (const base of [0, 2]) for (let d = 1; d <= 4; d++) {
  const wall = (lo, hi) => toward(d, [{...block(0, 6), lip: {faces: FACE[d], lo, hi}}].map(s => ({...s, lo: s.lo + base, hi: s.hi + base, lip: {...s.lip, lo: lo + base, hi: hi + base}})), base)
  const y = base, go = (wall, y, inputs, more) => run(wall, {...at(d, OUT), y: y + base, ...more}, inputs)
  // At the height of the body it stops it; over its head and as a step it doesn't.
  assert.ok(near(far(d, end(go(wall(1, 1.2), 0, repeat(6, into(d))))), OUT)); assert.ok(near(far(d, end(go(wall(1.7, 1.9), 0, repeat(6, into(d))))), OUT))
  assert.ok(near(far(d, end(go(wall(1.8, 2), 0, repeat(6, into(d))))), WALL)); const up = end(go(wall(0.1, 0.3), 0, repeat(6, into(d)))); assert.ok(near(far(d, up), WALL) && near(up.y, base + 0.3), says(up))
  assert.ok(near(far(d, end(go(wall(0.2, 0.4), 0, repeat(6, into(d))))), OUT))
  // Standing on it, back to the wall: it holds, goes along it, and off its side only ducking or where that is no drop.
  const on = {...at(d, WALL)}, side = d <= 2 ? [0, FULL] : [FULL, 0], stood = go(wall(2.8, 3), 3, repeat(5, key(0)), on); assert.ok(end(stood).y === base + 3 && !end(stood).vy)
  const offIt = go(wall(2.8, 3), 3, repeat(10, into(other(d))), on); assert.ok(end(offIt).y === base + 3 && !end(offIt).vy, 'it stops at the edge ' + says(end(offIt)))
  const skew = go(wall(2.8, 3), 3, repeat(4, [side[0] - DIRS[d][0] * FULL, side[1] - DIRS[d][1] * FULL, 0]), on); assert.ok(end(skew).y === base + 3 && Math.abs(d <= 2 ? end(skew).z : end(skew).x) > 0.15, 'along it instead ' + says(end(skew)))
  const low = go(wall(0.6, 0.8), 0.8, repeat(12, into(other(d))), on); assert.ok(end(low).y === base && !end(low).vy, 'down a small drop ' + says(end(low)))
  const ducked = go(wall(2.8, 3), 3, repeat(14, into(other(d), DUCK)), on); assert.ok(end(ducked).grip === HANG + d && near(end(ducked).y, base + 1) && near(far(d, end(ducked)), OUT), 'ducking off it hangs from it ' + says(end(ducked)))
  // Jumping under one, hugging its wall: round its edge and on up.
  const jumped = go(wall(2.2, 2.4), 0, [key(JUMP), ...repeat(3, into(d))], at(d, WALL)); assert.ok(near(far(d, jumped[3]), OUT) && jumped[4].y > base + 0.75, 'round it ' + says(jumped))
  // Too much over it to go round: it bumps.
  const roofed = toward(d, [{lo: base, hi: base + 6}]), shut = (x, z) => { const c = roofed(x, z); return c && x * DIRS[d][0] + z * DIRS[d][1] === 0 ? {...c, spans: [block(base + 2.2, base + 2.4)]} : c }
  assert.ok(Math.max(...go(shut, 0, [key(JUMP), ...repeat(8, key(0))], at(d, WALL)).map(w => w.y)) <= base + 0.4)
}
// Between two of them, a cell apart, and round a corner of them, there is room for a body.
{
  const alley = cubes((x, z) => Math.abs(x) === 1 ? [ledged(0, 3, ALL, 1, 1.2)] : [])
  const through = run(alley, {x: 0, z: -4}, repeat(40, [0, FULL])); assert.ok(near(end(through).z, 4, 0.02) && end(through).y === 0)
  const nook = cubes((x, z) => x === 1 || z === 1 ? [ledged(0, 6, W | S, 2.2, 2.4)] : []), up = run(nook, {x: WALL, z: WALL}, [key(JUMP), ...repeat(3, key(0))]); assert.ok(near(up[3].x, OUT) && near(up[3].z, OUT) && up[3].y > 0.6, 'out of a corner of two ' + says(up))
  const askew = run(alley, {x: 0, z: -4}, repeat(60, [300, FULL])); assert.ok(end(askew).x <= 0.001 || end(askew).z > 0, says(end(askew)))
  notes.push('ledges in the way of a body beside them, a step or a ceiling at that height, stood on and gone along, walked off only a cube down or ducking, jumped round from under, room to pass between')
}
// 2. Held.
for (const base of [0, 3]) for (let d = 1; d <= 4; d++) {
  const wall = (...spans) => toward(d, spans.map(s => ({...s, lo: s.lo + base, hi: s.hi + base, ...s.lip ? {lip: {...s.lip, lo: s.lip.lo + base, hi: s.lip.hi + base}} : {}})), base), F = FACE[d]
  const from = (top, more) => hung(d, top + base, more)
  // A jump up catches a ledge three cubes up in the middle of a wall; held jump stands on it, back to the wall.
  const mid = wall(ledged(0, 6, F, 2.8, 3)), jump = [key(JUMP | HOLD), ...repeat(9, key(HOLD))]
  const caught = run(mid, {...at(d, OUT), y: base}, [key(JUMP), ...repeat(12, key(0))]); assert.deepEqual(catches(caught), [[d, base + 1]])
  const stood = run(mid, end(caught), [key(JUMP | HOLD), ...repeat(20, key(HOLD))]); assert.ok(end(stood).y === base + 3 && !end(stood).vy && end(stood).grip === 0 && near(far(d, end(stood)), WALL), 'up onto it ' + says(end(stood)))
  // In one go too, and at the top of the wall onto the wall.
  const over = run(wall(ledged(0, 3, F)), {...at(d, OUT), y: base}, [into(d, JUMP | HOLD), ...repeat(20, into(d, HOLD)), into(d, 0), into(d, JUMP | HOLD), ...repeat(20, into(d, HOLD))]); assert.ok(end(over).y === base + 3 && far(d, end(over)) > 0.7, 'over the top ' + says(end(over)))
  // No room on it: it only peeks; no room for a hand over it: not held.
  const shutIn = wall(ledged(2.2, 3, F, 2.8, 3), block(3.9, 6)), lid = (x, z) => { const c = shutIn(x, z); return c && x * DIRS[d][0] + z * DIRS[d][1] === 0 ? {...c, spans: [block(base + 3.8, base + 4)]} : c }
  const peek = run(lid, from(3), [key(JUMP | HOLD), ...repeat(20, key(HOLD))]); assert.ok(hanging(end(peek).grip) && near(end(peek).y, base + 2, 0.01), 'it peeks ' + says(end(peek)))
  const tight = (x, z) => { const c = shutIn(x, z); return c && x * DIRS[d][0] + z * DIRS[d][1] === 0 ? {...c, spans: [block(base + 3.4, base + 4)]} : c }
  assert.equal(end(run(tight, from(3), [key(0)])).grip, SPENT)
  // One after the other down a wall of them, by a tap each, whatever is pushed; then the ground.
  const rows = wall(ledged(0, 9, F, 2.8, 3), {lo: 9, hi: 9}, ledged(9, 12, F, 9.8, 10)), stack = wall(...[0, 1, 2, 3].map(i => ledged(3 * i, 3 * i + 3, F, 3 * i + 2.8, 3 * i + 3)))
  for (const push of [[0, 0], into(d), into(other(d)), into(d <= 2 ? 3 : 1)]) for (const wallrun of [0, 60]) {
    const act = wallrun ? SPRINT : 0
    const down = run(stack, from(12), [...repeat(2, [key(DUCK), ...repeat(20, [push[0], push[1], act])]).flat(), key(DUCK), ...repeat(30, key(0))], {wallrun})
    if (push[0] === DIRS[other(d)][0] * FULL && push[1] === DIRS[other(d)][1] * FULL) assert.deepEqual(catches(down), [], 'away from the wall there is none')
    else assert.deepEqual(catches(down), [[d, base + 7], [d, base + 4], [d, base + 1]], says([push, wallrun, catches(down)]))
    const home = run(stack, end(down), [key(DUCK), ...repeat(20, key(0))], {wallrun}); assert.ok(end(home).y === base && !end(home).vy && !end(home).grip)
  }
  // From one that sticks out to one flush with the wall below, and from that to one that sticks out: it reaches in, and comes to the edge.
  const flush = run(wall(block(0, 5), ledged(6, 9, F)), from(9), [key(DUCK), ...repeat(30, key(0))]); assert.deepEqual(catches(flush), [[d, base + 3]]); assert.ok(near(far(d, end(flush)), WALL))
  const mixed = run(wall(ledged(0, 6, F, 2.8, 3), block(7, 10)), {...from(10), ...at(d, WALL)}, [key(DUCK), ...repeat(20, key(0)), key(DUCK), ...repeat(20, key(0))]); assert.deepEqual(catches(mixed), [[d, base + 4], [d, base + 1]]); assert.ok(near(far(d, end(mixed)), OUT))
  const edge = run(wall(ledged(0, 9, F, 2.8, 3)), {...at(d, WALL), y: base + 6, vy: -8}, repeat(20, key(0))); assert.ok(hanging(end(edge).grip) && end(edge).y === base + 1 && near(far(d, end(edge)), OUT), 'a hard fall down the wall ends in the hands ' + says(end(edge)))
  const soft = run(wall(ledged(0, 9, F, 2.8, 3)), {...at(d, WALL), y: base + 3.5, vy: -1}, repeat(10, key(0))); assert.ok(end(soft).y === base + 3 && end(soft).grip === 0, 'a soft one on the feet ' + says(end(soft)))
  const busy = run(wall(ledged(0, 9, F, 2.8, 3)), {...at(d, WALL), y: base + 6, vy: -8}, repeat(20, key(0)), {hands: () => false}); assert.ok(end(busy).y === base + 3 && end(busy).grip === 0)
  // Never the one let go.
  for (const push of [[0, 0], into(d)]) for (const act of [0, HOLD, SPRINT, SPRINT | HOLD, DUCK]) {
    const lone = run(mid, from(3), [key(DUCK), ...repeat(40, [push[0], push[1], act])], {wallrun: 60, feather: 60}); assert.ok(!lone.slice(1).some(w => hanging(w.grip)) && end(lone).y === base, says([d, push, act, end(lone)]))
  }
  // The leaps: the wall under it to push off from.
  const high = wall(ledged(0, 9, F, 5.8, 6)), leaps = [[JUMP, w => w.vy > 0 && !w.kick], [JUMP | AWAY, w => w.kick % 16 === other(d)], [JUMP | PLUS, w => w.vy > 0 && w.kick % 16 === (d <= 2 ? 3 : 1)], [JUMP | MINUS, w => w.vy > 0 && w.kick % 16 === (d <= 2 ? 4 : 2)]]
  for (const [act, went] of leaps) assert.ok(went(run(high, from(6), [key(act), ...repeat(10, key(0))])[1]), 'a leap ' + act)
  const thin = run(wall(ledged(5.8, 6, F, 5.8, 6)), from(6), [key(JUMP), ...repeat(12, key(0))]); assert.ok(thin[1].kick % 16 === d && far(d, thin[8]) > 1, 'forward under a thin floor ' + says(thin[1]))
  // Along it and off its end where the wall goes on without.
  const run2 = cubes((x, z) => { const a = x * DIRS[d][0] + z * DIRS[d][1], b = d <= 2 ? z : x; return a !== 1 ? [] : [b < 2 ? ledged(base, base + 6, F, base + 4.8, base + 5) : block(base, base + 6)] }, base)
  const along = run(run2, from(5), repeat(40, d <= 2 ? [0, FULL] : [FULL, 0])), v = d <= 2 ? 'z' : 'x'
  assert.ok(near(end(along)[v], 1.5 - HAND) && hanging(end(along).grip) && near(along[5][v], 5 * SHIMMY_SPEED * TICK_SECONDS), 'to its end ' + says(along.map(w => w[v])))
}
{
  // All the way round a pillar, one wide and three, over ledges on every face, both ways.
  for (const [r, seen] of [[0, new Set], [1, new Set]]) for (const turn of [1, -1]) for (const base of [0, 2]) {
    const pillar = (x, z) => Math.abs(x) <= r && Math.abs(z) <= r ? {base, spans: [ledged(base, base + 6, (x === r ? E : 0) | (x === -r ? W : 0) | (z === r ? NO : 0) | (z === -r ? S : 0), base + 4.8, base + 5)]} : Math.abs(x) <= N && Math.abs(z) <= N ? {base, spans: []} : undefined
    let w = {x: quantize(-r - 1), z: 0, y: base + 3, grip: HANG + 1}
    const goes = [], total = Math.ceil((8 * r + 4 + 8 * (LIP + RADIUS)) / (SHIMMY_SPEED * TICK_SECONDS)) + 8
    for (let i = 0; i < total; i++) {
      const d = handsOn(w.grip) - HANG, [dx, dz] = DIRS[d]
      w = end(run(pillar, w, [[-dz * turn * FULL, dx * turn * FULL, 0]])); goes.push(d); assert.ok(hanging(w.grip) && w.y === base + 3, `round it at ${i} ${says(w)}`)
    }
    assert.equal(new Set(goes).size, 4, 'every side ' + says(goes))
  }
  // Only round a corner that has one on both sides.
  const half = (x, z) => x === 0 && z === 0 ? {base: 0, spans: [ledged(0, 6, W | NO, 4.8, 5)]} : {base: 0, spans: []}
  const stops = run(half, {x: -1, z: 0, y: 3, grip: HANG + 1}, repeat(30, [0, -FULL])); assert.ok(handsOn(end(stops).grip) === HANG + 1 && near(end(stops).z, -0.5 + HAND), says(end(stops)))
  const turns = run(half, {x: -1, z: 0, y: 3, grip: HANG + 1}, repeat(30, [FULL, FULL])); assert.ok(turns.some(w => handsOn(w.grip) === HANG + 4), says(end(turns)))
  // Into an inside corner, from either wall onto the other.
  const inside = (x, z) => ({base: 0, spans: x === 3 ? [ledged(0, 6, W, 4.8, 5)] : z === 3 ? [ledged(0, 6, S, 4.8, 5)] : []})
  const one = run(inside, {x: 0, z: 2, y: 3, grip: HANG + 3}, [...repeat(30, [FULL, 0]), ...repeat(20, [0, -FULL])]); assert.ok(handsOn(end(one).grip) === HANG + 1 && near(end(one).x, 2) && end(one).z < 1, says(end(one)))
  const two = run(inside, {x: 2, z: 0, y: 3, grip: HANG + 1}, [...repeat(30, [0, FULL]), ...repeat(20, [-FULL, 0])]); assert.ok(handsOn(end(two).grip) === HANG + 3 && near(end(two).z, 2) && end(two).x < 1, says(end(two)))
  // A wallrun goes on beside one.
  const long = cubes((x, z) => z === 1 ? [ledged(0, 9, S, 2.2, 2.4)] : []), ran = run(long, {x: -6, z: WALL, y: 0}, [[FULL, 0, JUMP], ...repeat(8, [FULL, 0, SPRINT])], {wallrun: 60})
  assert.ok(near(ran[4].z, OUT) && ran[7].wallran > ran[5].wallran, says(ran))
  notes.push('ledges caught and chained, by a hard fall down the wall too, up onto in the middle of a wall or over its top, leapt from, along to their ends, round every corner with one on both sides and into inside ones')
}
// 3. Beams.
{
  const F = 5, level = F - BEAM_HANG, near2 = (a, b) => near(a, b, 2 / GRID)
  const line = cubes((x, z) => z === 0 ? [beam(F, E | W)] : []), under = (x, z, more) => ({x, z, y: Math.floor(level * GRID) / GRID, grip: SLUNG + HANG + 1, ...more})
  for (const act of [0, HOLD, SPRINT]) for (const z of [0, 0.2, -0.45, 0.45]) {
    const fell = run(line, {x: 0.1, z, y: 3.18, vy: -1}, repeat(20, key(act))); assert.ok(slung(end(fell).grip) && near2(end(fell).y, level) && near(end(fell).z, 0) && !end(fell).vy && !end(fell).kick, 'caught ' + says(end(fell)))
  }
  assert.ok(!run(line, {x: 0, z: 0.6, y: 3.18, vy: -1}, repeat(20, key(0))).some(w => clinging(w.grip)), 'out of reach')
  assert.ok(!run(line, {x: 0, z: 0, y: 3, vy: -1}, repeat(20, key(DUCK))).some(w => clinging(w.grip)), 'nor ducking'); assert.ok(!run(line, {x: 0, z: 0, y: 3.15, vy: -1}, repeat(20, key(0)), {hands: () => false}).some(w => clinging(w.grip)), 'nor with full hands')
  // A jump takes one three cubes over the floor: the head comes up to it, then the hands hold.
  const low = cubes((x, z) => z === 0 ? [beam(3, E | W)] : []), jump = run(low, {x: 0, z: 0}, [key(JUMP), ...repeat(14, key(0))]); assert.ok(slung(end(jump).grip) && near2(end(jump).y, 3 - BEAM_HANG), says(end(jump)))
  assert.ok(!run(cubes((x, z) => z === 0 ? [beam(3.3, E | W)] : []), {x: 0, z: 0}, [key(JUMP), ...repeat(20, key(0))]).some(w => clinging(w.grip)))
  // Along it at two cells a second, on through cells, to where it ends; across does nothing.
  const short = cubes((x, z) => z === 0 && Math.abs(x) <= 2 ? [beam(F, x === 2 ? W : x === -2 ? E : E | W)] : [])
  const along = run(short, under(0, 0), repeat(40, [FULL, 0])); assert.ok(near(along[10].x, 1, 0.01) && near(end(along).x, 2) && slung(end(along).grip)); assert.ok(near(end(run(short, under(0, 0), repeat(50, [-FULL, 0]))).x, -2))
  assert.deepEqual([end(run(short, under(0, 0), repeat(20, [0, FULL]))).x, end(run(short, under(0, 0), repeat(20, [0, FULL]))).z], [0, 0])
  // It goes no further onto one that doesn't meet it, or as high.
  for (const next of [beam(F, E), beam(F + 0.2, E | W), undefined]) { const gap = cubes((x, z) => z ? [] : x === 0 ? [beam(F, E | W)] : x === 1 && next ? [next] : []); assert.ok(near(end(run(gap, under(0, 0), repeat(20, [FULL, 0]))).x, 0.5 - HAND)) }
  // Round a corner, across a crossing and into a T.
  const cross = cubes((x, z) => x === 0 && z === 0 ? [beam(F, ALL)] : z === 0 && Math.abs(x) <= 3 ? [beam(F, E | W)] : x === 0 && Math.abs(z) <= 3 ? [beam(F, NO | S)] : [])
  const turned = run(cross, under(-1, 0), [...repeat(6, [FULL, 0]), ...repeat(16, [0, FULL])]); assert.ok(handsOn(end(turned).grip) === HANG + 3 && near(end(turned).x, 0) && end(turned).z > 1, says(end(turned)))
  const elbow = cubes((x, z) => x === 0 && z === 0 ? [beam(F, W | S)] : z === 0 && x < 0 ? [beam(F, E | W)] : x === 0 && z < 0 ? [beam(F, NO | S)] : [])
  const bent = run(elbow, under(-2, 0), [...repeat(26, [FULL, 0]), ...repeat(20, [0, -FULL])]); assert.ok(near(bent[26].x, 0) && end(bent).z < -1.5 && near(end(bent).x, 0), says(end(bent)))
  // Onto a ledge at its end, flush or out of the wall, and up it.
  for (const wall of [block(0, 5), ledged(0, 8, W, 4.3, 4.5)]) {
    const room = cubes((x, z) => x === 3 ? [wall] : z === 0 ? [beam(F, E | W)] : []), over = run(room, under(0, 0), [...repeat(34, [FULL, 0]), ...repeat(20, key(HOLD))])
    assert.ok(over.some(w => w.grip === HANG + 1), 'onto the ledge ' + says(end(over)))
  }
  // The duck it came with doesn't let go, another does, and it goes for the next below: a beam, or a ledge.
  const two = cubes((x, z) => z === 0 ? [beam(8, E | W)] : z === 1 ? [beam(3, E | W)] : []), from = {x: 0, z: 0, y: Math.floor((8 - BEAM_HANG) * GRID) / GRID, grip: SLUNG + HANG + 1 + KEPT}
  for (const held of [0, DUCK]) {
    const chained = run(two, from, [...repeat(5, key(DUCK)), key(0), key(DUCK), ...repeat(3, [0, 900, held]), ...repeat(20, key(held))])
    assert.ok(chained[5].y === from.y && slung(chained[5].grip) && slung(end(chained).grip) && near2(end(chained).y, 3 - BEAM_HANG) && near(end(chained).z, 1) && keeping(end(chained).grip) === !!held, says(end(chained)))
    const down = run(two, end(chained), [key(0), key(DUCK), ...repeat(20, key(0))]); assert.ok(end(down).y === 0 && !end(down).grip)
  }
  const onto = run(cubes((x, z) => z === 0 ? [beam(8, E | W)] : z === 1 ? [ledged(0, 6, S, 4.8, 5)] : []), {...from, grip: SLUNG + HANG + 1}, [key(DUCK), ...repeat(20, key(0)), key(DUCK), ...repeat(20, key(0))]); assert.deepEqual(catches(onto), [[3, 3]]); assert.equal(end(onto).y, 0)
  // Full hands let go; a hang gives back what the ground does; no leap off it, nor a pull.
  assert.equal(end(run(line, under(0, 0), [key(0)], {hands: () => false})).grip, SPENT); const back = run(line, under(0, 0, {wallran: 20, ride: 64, feathered: 9}), [key(JUMP), key(HOLD), key(JUMP | AWAY)]); assert.ok(!back[1].wallran && !back[1].ride && near(end(back).x, 0) && slung(end(back).grip) && near2(end(back).y, level))
  // Walked along on top, off the end of it only ducking; bumped into beside it; passed under.
  const top = run(line, {x: 0, z: 0, y: 5.3}, repeat(20, [FULL, 0])); assert.ok(near(end(top).x, 4, 0.02) && end(top).y === quantize(5.3) && !end(top).vy, says(end(top)))
  const side = run(line, {x: 0, z: 0, y: 5.3}, repeat(20, [0, FULL])); assert.ok(end(side).y === quantize(5.3) && end(side).z < BEAM + RADIUS); const off = run(line, {x: 0, z: 0, y: 5.3}, repeat(40, [0, FULL, DUCK])); assert.equal(end(off).y, 0)
  const bump = run(cubes((x, z) => z === 0 ? [beam(1, E | W)] : []), {x: 0, z: -2}, repeat(20, [0, FULL])); assert.ok(near(end(bump).z, -BEAM - RADIUS)); assert.ok(near(end(run(line, {x: 0, z: -2}, repeat(20, [0, FULL]))).z, 2, 0.02))
  notes.push('beams caught falling past within half a cell and off a jump three cubes up, along, across and round corners, on only where they meet as high, onto a ledge at the end, let go of by a new duck and chained, walked on, bumped into and passed under')
}
// 4. At random.
{
  let seed = +(process.env.SEED ?? 7)
  const rand = n => { seed = (Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ seed >>> 7, 61 | seed); t ^= t >>> 14; return Math.floor((t >>> 0) / 4294967296 * n) }
  let held = 0, onBeams = 0, onLips = 0, drops = 0
  for (let round = 0; round < +(process.env.ROUNDS ?? 260); round++) {
    const base = rand(3) ? 0 : 1 + rand(3), cells = new Map
    for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) {
      const spans = []
      const kind = process.env.LIPS && rand(2) ? 0 : rand(5)
      if (x === 0 && z === 0) continue
      if (kind === 0) { let lo = base; for (let i = 1 + rand(3); i > 0; i--) { const hi = lo + 1 + rand(3); const at = hi - rand(3) * 0.4; spans.push(rand(3) ? ledged(lo, hi, 1 + rand(15), at - 0.2, at) : block(lo, hi)); lo = hi + (rand(3) ? 0 : 1) } }
      if (kind >= 3 || kind === 1 && rand(2)) spans.push(beam(base + 2.5 + rand(6) * 0.5, rand(4) ? (rand(2) ? E | W : NO | S) : 1 + rand(15)))
      cells.set(x + ',' + z, spans)
    }
    const outside = rand(3) === 0, columns = (x, z) => outside && x > 2 ? undefined : Math.abs(x) <= N && Math.abs(z) <= N ? {base, spans: cells.get(x + ',' + z) ?? []} : undefined
    const inputs = []
    let mx = 0, mz = 0, act = 0
    for (let i = 0; i < 160; i++) {
      if (!rand(12)) { mx = (rand(3) - 1) * FULL; mz = (rand(3) - 1) * FULL }
      if (!rand(9)) act = [0, 0, HOLD, HOLD, SPRINT, SPRINT, SPRINT | HOLD, DUCK][rand(8)]
      inputs.push([mx, mz, act & DUCK || rand(7) ? act : act | JUMP | [0, 0, AWAY, PLUS, MINUS][rand(5)]])
    }
    const up = rand(2) ? 0 : rand(9), track = run(columns, {x: 0, z: 0, y: base + up, ...up ? {vy: -1} : {}}, inputs, {wallrun: rand(2) ? 60 : 0, feather: rand(2) ? 40 : 0, hands: i => rand.busy ? i % 60 < 50 : true})
    let let_ = undefined, from_ = 0
    track.forEach((w, i) => {
      const was = track[i - 1]
      if (slung(w.grip)) onBeams++; else if (hanging(w.grip)) { held++; if (!near(Math.abs(w.x - cellOf(w.x)), WALL, 0.01) && !near(Math.abs(w.z - cellOf(w.z)), WALL, 0.01)) onLips++ }
      if (!was) return
      if (hanging(was.grip) && dropping(w.grip)) { let_ = was.y; from_ = was.grip; drops++ }
      else if (hanging(w.grip) && let_ !== undefined) { assert.ok(slung(w.grip) && !slung(from_) ? w.y <= let_ : w.y < let_, `one as high again ${round} ${says([let_, was, w])}`); let_ = undefined }
      else if (!dropping(w.grip)) let_ = undefined
    })
  }
  assert.ok(held > 300 && onBeams > 300 && onLips > 60 && drops > 20, says([held, onBeams, onLips, drops]))
  notes.push(`at random ${held} ticks on ledges and ${onBeams} under beams, never inside anything`)
}
if (casesOut) fs.writeFileSync(casesOut, cases.join('\n') + '\n')
console.log('PASS overhead: ' + notes.join('; '))
