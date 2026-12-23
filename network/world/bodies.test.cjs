// Characters are solid to each other (bodies.ts), on its own: no tables, no
// server. Hand-built ground and crowds, each tick checked for the same things:
// nobody is nearer to anybody beside them than CLEAR, nobody who already was
// gets nearer, and walls hold as they do for one.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/bodies.test.cjs [CASES_OUT]
// CASES_OUT receives ticks among others for the C# copy (tools/world/WalkParity.cs).
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'bodies-'))
for (const f of ['walk', 'bodies']) fs.writeFileSync(path.join(out, f + '.js'), ts.transpileModule(
  fs.readFileSync(path.join(__dirname, f + '.ts'), 'utf8'), {compilerOptions: {target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS}}).outputText)
const walk = require(out + '/walk.js'), bodies = require(out + '/bodies.js')
const {BODY, CROUCH, STEP, RADIUS, JUMP, DUCK, HOLD, SPRINT, SPENT, HANG, cellOf, climb, move, quantize, climbFaces, hanging, heightOf} = walk
const {among, apart, open, other, landedOn, landing, Crowd, CLEAR} = bodies
const casesOut = process.argv[2], cases = [], stands = [], notes = []

const flat = () => undefined, none = () => false
const at = (x, z, y = 0, more = {}) => ({x, z, y, vy: 0, crouch: false, grip: 0, ...more})
// One tick of w among people, as the server takes it, kept as a parity case.
function tick(w, [mx, mz, act = 0], people, {columns = flat, solid = none, hands = true, sprint = 0, tall = 0, keep = true} = {}) {
  const others = people.map((p, i) => other(columns, 'o' + i, p, p.vy === undefined ? undefined : p, p.tall))
  const next = among(w, mx, mz, act, (x, z, a) => move(w, x, z, a, solid, columns, hands, sprint), others, columns, sprint, tall)
  if (casesOut && keep && cases.length < 4000) cases.push({w, input: [mx, mz, act], hands, sprint, tall, others, next, ground: ground(columns, solid, w)})
  return {grip: 0, ...next}
}
function ground(columns, solid, w) {
  const lines = []
  for (let x = cellOf(w.x) - 3; x <= cellOf(w.x) + 3; x++) for (let z = cellOf(w.z) - 3; z <= cellOf(w.z) + 3; z++) {
    if (solid(x, z)) lines.push('b ' + x + ' ' + z)
    const c = columns(x, z)
    if (!c) continue
    lines.push('col ' + x + ' ' + z + ' ' + c.base)
    for (const s of c.spans) lines.push(s.ramp ? 'rp ' + [x, z, s.lo, s.hi, s.ramp.x, s.ramp.z, s.ramp.dx, s.ramp.dz].join(' ') : 'sp ' + [x, z, s.lo, s.hi, s.climb ?? 0].join(' '))
  }
  return lines
}
// How far apart two are, or undefined on two heights that don't meet.
function gap(columns, p, q) {
  const a = other(columns, 'a', p, p, p.tall), b = other(columns, 'b', q, q, q.tall)
  return open(columns, a, [{...b, x: a.x, z: a.z}], a.height) ? undefined : Math.hypot(a.x - b.x, a.z - b.z)
}

// ---- Walking into somebody ----
{
  // Straight at them: up to contact and no further, from every side.
  for (const [mx, mz] of [[1000, 0], [-1000, 0], [0, 1000], [0, -1000], [707, 707]]) {
    const me = {x: 0, z: 0}, far = Math.hypot(mx, mz) / 2
    let w = at(-mx / far, -mz / far)
    for (let i = 0; i < 40; i++) w = tick(w, [mx, mz], [at(me.x, me.z)])
    const d = Math.hypot(w.x, w.z)
    assert(d >= CLEAR && d < CLEAR + 0.01, 'stops at contact: ' + d)
  }
  // A little to one side: round them, on the way it was going.
  for (const side of [0.1, 0.3, 0.55]) {
    let w = at(-2, side)
    for (let i = 0; i < 60; i++) w = tick(w, [1000, 0], [at(0, 0)])
    assert(w.x > 2, 'slides past from ' + side + ' off: ' + w.x)
  }
  // One who stands on a cell and never walks (no body) is as solid.
  let w = at(-2, 0)
  for (let i = 0; i < 40; i++) w = tick(w, [1000, 0], [{x: 0, z: 0}])
  assert(w.x <= -CLEAR && w.x > -CLEAR - 0.01)
  // Between two with room for one, but not for one with less.
  for (const [half, through] of [[0.65, true], [0.55, false]]) {
    let w = at(-2, 0)
    for (let i = 0; i < 60; i++) w = tick(w, [1000, 0], [at(0, half), at(0, -half)])
    assert.equal(w.x > 1, through, 'a gap of ' + 2 * half)
  }
  // As far along a wall as it can, never through it.
  const solid = (x, z) => z >= 1
  w = at(-2, 0.1)
  for (let i = 0; i < 60; i++) { w = tick(w, [1000, 300], [at(0, -0.35)], {solid}); assert(w.z <= 0.5 - RADIUS + 1e-3) }
  assert(w.x < -0.2 && w.x > -0.3, 'no room between them and the wall: ' + w.x)
  // A sprint's step, the fastest the engine takes, is stopped as a walk's is.
  let s = at(-3, 0)
  for (let i = 0; i < 40; i++) s = tick(s, [1000, 0, SPRINT], [at(0, 0)], {sprint: 6.5 / 20})
  assert(-s.x >= CLEAR && -s.x < CLEAR + 0.01, 'a sprint stops at contact: ' + s.x)
}

// ---- Heights ----
const tower = spansAt => (x, z) => x >= -6 && x <= 12 && z >= -6 && z <= 6 ? {base: 2, spans: spansAt(x, z)} : undefined
{
  // Two floors: one walks over the other's head, and under their feet.
  const two = tower(() => [{lo: 4, hi: 4.25}])
  let low = at(-2, 0, 2), up = at(-2, 0, 4.25)
  for (let i = 0; i < 20; i++) { low = tick(low, [1000, 0], [at(0, 0, 4.25)], {columns: two}); up = tick(up, [1000, 0], [at(0, 0, 2)], {columns: two}) }
  assert(low.x > 1.9 && up.x > 1.9 && low.y === 2 && up.y === 4.25)
  // A tower's ground is its base and open terrain's is 0: they meet at its edge.
  const edge = (x, z) => x >= 1 ? {base: 5, spans: []} : undefined
  let w = at(-1, 0)
  for (let i = 0; i < 30; i++) w = tick(w, [1000, 0], [at(1, 0, 5)], {columns: edge})
  assert(w.x <= 1 - CLEAR && w.x > 0.38, 'stopped at the edge of a tower: ' + w.x)
  // Just put there, with no height yet (0 in a tower): on its lowest floor.
  assert.equal(other(edge, 'o', at(1, 0, 0), at(1, 0, 0)).y, 5)
  // Somebody who landed half over a floor's edge stands on that floor,
  // whatever is below, and nobody on it walks into them; and only there: nobody
  // who walks below, and once off it they fall as ever. An upper floor over a
  // room, a wall's top, and a slab right on the ground.
  for (const [lo, hi] of [[9, 9.25], [2, 9], [2, 2.25]]) {
    const floor = tower(x => x <= 0 ? [{lo, hi}] : []), more = {columns: floor}
    let w = at(0, 0, hi)
    for (let i = 0; i < 40; i++) w = tick(w, [w.x < 0.5 ? 1000 : 0, 0, i ? 0 : JUMP], [], more)
    assert(w.x > 0.5 && w.x < 0.5 + RADIUS && w.y === hi && w.vy === 0, 'landed half over the edge: ' + JSON.stringify(w))
    w = tick(w, [0, 0], [], more)
    assert(w.y === hi && other(floor, 'o', w, w).y === hi, 'stands up there')
    for (const x of [0, 0.6, w.x, 0.79, 0.9]) { const p = at(x, 0, hi); stands.push({w: p, y: other(floor, 'o', p, p).y, ground: ground(floor, none, p)}) }
    assert(stands.at(-1).y === (hi > 4 ? 2 : hi) && stands.at(-3).y === hi, 'not past it, but for a step down')
    let mate = at(-2, 0, hi)
    for (let i = 0; i < 40; i++) mate = tick(mate, [1000, 0], [w], more)
    assert(mate.x <= w.x - CLEAR && mate.x > w.x - CLEAR - 0.01, 'stopped at contact: ' + (w.x - mate.x))
    if (hi > 4) {
      let low = at(4, 0, 2)
      for (let i = 0; i < 30; i++) low = tick(low, [-1000, 0], [w], more)
      assert(low.x < 2, 'on by below: ' + low.x)
      let falls = 0
      for (let i = 0; i < 80 && w.y > 2; i++) { const y = w.y; w = tick(w, [1000, 0, i ? 0 : JUMP], [], more); assert(y - w.y < 2, 'no drop but by falling'); if (w.vy < 0) falls++ }
      assert(w.y === 2 && falls > 10, 'jumps off and falls: ' + falls)
    }
  }
  // Half over the edge with a low ceiling beyond it: there is room up there
  // for one who crouches only.
  const eaves = tower(x => x <= 0 ? [{lo: 4.75, hi: 5}] : [{lo: 6.1, hi: 6.35}])
  for (const crouch of [true, false]) {
    const p = at(0.6, 0, 5, {crouch}), y = other(eaves, 'o', p, p).y
    assert.equal(y, crouch ? 5 : 2, crouch ? 'crouched, on the edge' : 'no room to stand there')
    assert.equal(tick(p, [0, 0, crouch ? DUCK : 0], [], {columns: eaves}).y, y, 'as their own next step has it')
    stands.push({w: p, y, ground: ground(eaves, none, p)})
  }
  // Over one who crouches, not over one who stands.
  for (const [crouch, over] of [[true, true], [false, false]]) {
    let w = at(-0.9, 0), top = 0
    for (let i = 0; i < 40; i++) { w = tick(w, [1000, 0, i === 0 ? JUMP : 0], [at(0, 0, 0, {crouch})]); top = Math.max(top, w.y) }
    assert.equal(w.x > 1, over, crouch ? 'jumps over a crouched one' : 'not over a standing one: ' + w.x)
  }
  // Crouched, under a beam: another crouched one is in the way there too.
  const beam = tower(x => x >= 0 && x <= 2 ? [{lo: 3, hi: 5}] : [])
  w = at(-1, 0, 2)
  for (let i = 0; i < 60; i++) w = tick(w, [1000, 0, DUCK], [at(1, 0, 2, {crouch: true})], {columns: beam})
  assert(w.x <= 1 - CLEAR && w.x > 0.38 && w.crouch, 'behind the other under the beam: ' + w.x)
  // A rider's height counts, not only a body's.
  const rider = other(flat, 'r', at(0, 0), at(0, 0), 2.6)
  assert.equal(rider.height, 2.6)
  assert(!open(flat, {x: 0, z: 0, y: 2}, [rider]) && open(flat, {x: 0, z: 0, y: 2.6}, [rider]) && open(flat, {x: 0, z: 0, y: 1.8}, [{...rider, height: BODY}]))
}

// ---- Coming down on somebody ----
{
  const drop = (w, input, people, ground = {}) => {
    const seen = []
    for (let i = 0; i < 200 && (w.vy !== 0 || !i); i++) { w = tick(w, input, people, ground); seen.push(w); people.forEach(p => { const d = gap(ground.columns ?? flat, w, p); assert(d === undefined || d >= CLEAR, 'inside somebody at ' + JSON.stringify(w)) }) }
    return {w, seen}
  }
  for (const [x, z] of [[0, 0], [0.2, 0], [-0.3, 0.3], [0, -0.59]]) {
    const {w, seen} = drop(at(x, z, 5, {vy: -1}), [0, 0], [at(0, 0)])
    assert(w.y === 0 && w.vy === 0 && Math.hypot(w.x, w.z) >= CLEAR, 'slips off a head to the ground: ' + JSON.stringify(w))
    assert(Math.hypot(x, z) > 0.4 || seen.some(s => s.y >= BODY && s.y < BODY + 0.01), 'held up by the head from ' + x + ' ' + z)
  }
  // Told once, on the tick it comes down there and with the speed it came at, however fast; it slips off from the
  // next one on. Then the ground is a landing of its own, from no height to speak of.
  for (const vy of [0, 2, 4, 7, 10, 13, 16, 19, 20].map(v => -v || -1 / 4096)) for (const input of [[0, 0], [1000, 0]]) {
    const mate = at(0, 0), others = [other(flat, 'o', mate, mate)], on = [], ground = []
    let w = input[0] ? at(-0.5, 0, 2.4, {vy}) : at(0.1, 0, 4, {vy})
    for (let i = 0; i < 100 && w.vy !== 0; i++) {
      const next = tick(w, input, [mate])
      if (landedOn(w, next, others, flat)) on.push([-w.vy, next.y])
      if (landing(w, next)) ground.push(landing(w, next))
      w = next
    }
    assert(on.length === 1 && on[0][0] >= -vy && on[0][1] >= BODY && on[0][1] < BODY + 0.01, 'one landing at ' + -vy + ': ' + JSON.stringify(on))
    assert(ground.length === 1 && ground[0] <= 9, 'and one on the ground, from their height: ' + ground)
  }
  // Off an edge (walk.ts STEP_OFF): a cube down on foot is slower than a jump on the level comes down, with or
  // without somebody crouching right below; and one who ducks over a deeper one is let down, not landed.
  for (const [deep, act, crouch] of [[1, 0, false], [1, SPRINT, false], [1, 0, true], [1, SPRINT, true], [4, DUCK, true], [4, DUCK, false], [1, DUCK, true]]) {
    const cliff = tower(x => x <= 0 ? [{lo: 2, hi: 2 + deep}] : []), more = {columns: cliff, sprint: act & SPRINT ? 0.3 : 0}
    const mates = crouch || deep > 1 ? [at(1.1, 0, 2, {crouch})] : [], others = mates.map(p => other(cliff, 'o', p, p))
    let w = at(-0.5, 0, 2 + deep), fast = 0, off = false
    for (let i = 0; i < 60; i++) {
      const next = tick(w, [1000, 0, act], mates, more)
      assert(!landedOn(w, next, others, cliff), 'a step down is no landing on them: ' + JSON.stringify([w, next]))
      fast = Math.max(fast, landing(w, next)); off ||= next.y < 2 + deep; w = next
    }
    assert(off && fast <= 5.01, 'off the edge, and down at ' + fast)
    if (deep > 1) assert(hanging(w.grip), 'let down to hang there: ' + JSON.stringify(w))
  }
  // Walled in with them: up there, never inside, and down once they go.
  const shaft = (x, z) => x !== 0 || z !== 0
  let w = at(0, 0, 4, {vy: -1})
  for (let i = 0; i < 60; i++) w = tick(w, [1000, 0], [at(0.1, 0)], {solid: shaft})
  assert(w.y >= BODY && w.y < BODY + 0.01)
  for (let i = 0; i < 20; i++) w = tick(w, [0, 0], [], {solid: shaft})
  assert(w.y === 0 && w.vy === 0)
  // Up into somebody overhead: no further, and no standing up into them.
  w = at(0, 0)
  let top = 0
  for (let i = 0; i < 20; i++) { w = tick(w, [0, 0, i ? 0 : JUMP], [at(0, 0, 2.4, {vy: -1})]); top = Math.max(top, w.y) }
  assert(top <= 0.6 && w.y === 0, 'a jump stops under them: ' + top)
  w = tick(at(0, 0, 0, {crouch: true}), [0, 0, 0], [at(0, 0, 1, {vy: -1})])
  assert(w.crouch, 'stays down with somebody overhead')
}

// ---- Ladders and ledges ----
{
  const ladder = tower((x, z) => x >= 1 ? [{lo: 2, hi: 3, climb: 2}, {lo: 3, hi: 4, climb: 2}, {lo: 4, hi: 5, climb: 2}, {lo: 5, hi: 6, climb: 2}] : [])
  const up = (people, ticks = 120) => { let w = at(0.19, 0, 2); const seen = []; for (let i = 0; i < ticks; i++) { w = tick(w, [1000, 0, walk.hanging(w.grip) ? JUMP | HOLD : HOLD], people(i), {columns: ladder}); seen.push(w) } return {w, seen} }
  assert(up(() => []).w.x > 1 && up(() => []).w.y === 6, 'a ladder alone')
  // Somebody higher on it: below their feet until they are off it.
  const {w, seen} = up(i => i < 80 ? [at(0.19, 0, 4.6, {grip: 6, vy: 3})] : [])
  assert(Math.max(...seen.slice(0, 80).map(s => s.y)) <= 4.6 - BODY + 0.002 && w.y === 6, 'waits below them, then goes on up')
  // Somebody at the top of it: holds on, and lets go only when asked to.
  const wait = up(() => [at(0.9, 0, 6)], 200)
  assert(wait.w.y <= 6 && wait.w.x < 0.5 && walk.clinging(wait.w.grip), 'waits on the ladder: ' + JSON.stringify(wait.w))
  let let_go = wait.w
  for (let i = 0; i < 60; i++) let_go = tick(let_go, [0, 0, DUCK], [at(0.9, 0, 6)], {columns: ladder})
  assert(let_go.y === 2 && let_go.vy === 0)
}

// ---- Old overlaps ----
{
  // On one spot, or nearly: every way leads out of it, none further in.
  for (const [x, z] of [[0, 0], [0.1, 0], [-0.2, 0.3]]) for (let a = 0; a < 16; a++) {
    let w = at(x, z), d = Math.hypot(x, z)
    const input = [Math.round(1000 * Math.cos(a * Math.PI / 8)), Math.round(1000 * Math.sin(a * Math.PI / 8))]
    for (let i = 0; i < 20; i++) {
      const next = tick(w, input, [at(0, 0)]), now = Math.hypot(next.x, next.z)
      assert(now >= Math.min(d, CLEAR), 'no nearer: ' + d + ' then ' + now)
      w = next; d = now
    }
    if (x === 0) assert(d > CLEAR, 'walks out: ' + d)
  }
  // Left to themselves they come apart, by the same steps whichever goes first.
  for (const n of [2, 3, 8, 12]) {
    let people = Array.from({length: n}, (_, i) => at(0, 0)), rounds = 0
    const all = () => people.map((p, i) => other(flat, 'p' + String(i).padStart(2, '0'), p, p))
    for (; rounds < 400; rounds++) {
      let moved = false
      for (let i = 0; i < n; i++) {
        const others = all(), ways = apart(flat, others[i], others)
        if (!ways.length) continue
        moved = true
        for (const way of ways) {
          const next = tick(people[i], way, people.filter((_, j) => j !== i))
          if (Math.hypot(next.x - people[i].x, next.z - people[i].z) < 0.05) continue
          people[i] = next
          break
        }
      }
      if (!moved) break
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) assert(Math.hypot(people[i].x - people[j].x, people[i].z - people[j].z) >= CLEAR)
    notes.push(n + ' on one spot apart in ' + rounds)
  }
}

// ---- Crowds ----
// Everyone wants somewhere at random, in rooms with pillars, a doorway, stairs
// and an upper floor, jumping and crouching as they go. Checked every tick.
let seed = 1
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
{
  const pillars = (x, z) => Math.abs(x) > 6 || Math.abs(z) > 6 || (x % 3 === 0 && z % 3 === 0)
  const house = (x, z) => {
    if (x < -5 || x > 5 || z < -5 || z > 5) return undefined
    if (x === 0 && z !== 1) return {base: 1, spans: [{lo: 1, hi: 5}]}           // a wall with one door
    if (z === -4 && x >= 1 && x <= 3) return {base: 1, spans: [...x > 1 ? [{lo: 1, hi: x}] : [], {lo: x, hi: x + 1, ramp: {x, z, dx: 1, dz: 0}}]}
    return {base: 1, spans: x >= 1 && (z !== -4 || x >= 4) && z < 0 ? [{lo: 3.75, hi: 4}] : []}
  }
  const outside = (x, z) => Math.abs(x) > 7 || Math.abs(z) > 7
  let steps = 0, stopped = 0, near = 0
  for (const [name, columns, solid, count, start] of [['yard', flat, pillars, 24, 0], ['house', house, outside, 24, 1]]) {
    const people = [], crowd = new Crowd()
    while (people.length < count) {
      const x = Math.floor(random() * 11) - 5, z = Math.floor(random() * 11) - 5
      const c = columns(x, z), y = c ? c.base : 0
      if (solid(x, z) || (c && c.spans.length) || people.some(p => p.x === x && p.z === z)) continue
      people.push(at(x, z, y, {aim: [0, 0], tall: people.length % 6 ? undefined : 2.4}))
    }
    people.forEach((p, i) => crowd.put(other(columns, '' + i, p, p, p.tall)))
    for (let t = 0; t < 500; t++) people.forEach((p, i) => {
      if (random() < 0.05) { const a = random() * 2 * Math.PI, s = random() < 0.2 ? 500 : 1000; p.aim = [Math.round(s * Math.cos(a)), Math.round(s * Math.sin(a))] }
      const act = (i % 3 === 0 && t % 90 < 45 ? SPRINT : 0) | (random() < 0.05 ? JUMP : 0) | (i % 5 === 0 && t % 60 < 20 ? DUCK : 0) | (i % 4 === 0 ? HOLD : 0)
      const {aim, tall, ...w} = p, others = crowd.near(w.x, w.z, '' + i)
      const step = (x, z, a) => move(w, x, z, a, solid, columns, true, 0.3)
      const next = {grip: 0, ...among(w, aim[0], aim[1], act, step, others, columns, 0.3, tall)}
      if (casesOut && t % 25 === 0 && others.length) cases.push({w, input: [...aim, act], hands: true, sprint: 0.3, tall: tall ?? 0, others, next, ground: ground(columns, solid, w)})
      const alone = step(aim[0], aim[1], act)
      steps++; if (alone.x !== next.x || alone.z !== next.z || alone.y !== next.y) stopped++
      people[i] = {...next, aim, tall}
      crowd.put(other(columns, '' + i, next, next, tall))
      people.forEach((q, j) => {
        if (j === i) return
        const d = gap(columns, people[i], q)
        if (d !== undefined && d < 1) near++
        assert(d === undefined || d >= CLEAR, name + ' tick ' + t + ': ' + i + ' and ' + j + ' ' + d + ' apart ' + JSON.stringify([people[i], q]))
      })
      assert(!solid(cellOf(next.x), cellOf(next.z)))
      assert(others.length === people.filter((q, j) => j !== i && Math.abs(cellOf(q.x) - cellOf(w.x)) <= 1 && Math.abs(cellOf(q.z) - cellOf(w.z)) <= 1).length, 'the crowd keeps up')
    })
  }
  assert(stopped > steps / 50 && near > 1000, 'they did meet: ' + stopped + ' of ' + steps)
  notes.push('48 in a yard and a house, ' + steps + ' ticks, ' + stopped + ' of them stopped or turned by somebody')
}

// The order the others come in changes nothing.
for (let i = 0; i < 2000; i++) {
  const people = Array.from({length: 4}, () => at(quantize(random() * 2 - 1), quantize(random() * 2 - 1), random() < 0.3 ? 1 : 0, {crouch: random() < 0.3}))
  const w = at(0, 0), input = [Math.round(random() * 2000 - 1000), Math.round(random() * 2000 - 1000), 0]
  const a = tick(w, input, people), b = tick(w, input, [...people].reverse())
  assert.deepEqual(a, b)
}
// Alone, it is walk.ts to the bit.
for (let i = 0; i < 200; i++) { const w = at(quantize(random()), quantize(random())), input = [Math.round(random() * 1000), 500, i % 3 ? 0 : JUMP]; assert.deepEqual(tick(w, input, [at(5, 5)]), {grip: 0, ...move(w, ...input, none, flat, true)}) }

// A client isn't told how tall a rider is: it takes everybody for BODY
// (StaticVoidFirstPerson.cs Gather). From the ground, and jumping, that makes no
// difference to any tick. It does to one who comes from above: the server holds
// them up by the rider's real height. The client goes on from the server's last
// row with the inputs still on their way, so it is off by no more than those,
// and right again once they have come.
{
  const RIDER = 2.4, LATE = 6
  // Not a parity case each: there are enough of those above.
  const step = (w, input, people, more) => tick(w, input, people, {...more, keep: false})
  for (let i = 0; i < 4000; i++) {
    const angle = random() * 2 * Math.PI, from = 0.62 + random(), rider = p => [{...p, tall: RIDER}]
    let w = at(quantize(from * Math.cos(angle)), quantize(from * Math.sin(angle)))
    const mx = Math.round(-1000 * Math.cos(angle + random() - 0.5)), mz = Math.round(-1000 * Math.sin(angle + random() - 0.5)), act = i % 2 ? SPRINT : 0
    for (let t = 0; t < 20; t++) {
      const input = [mx, mz, act | (t === i % 7 ? JUMP : 0)], next = step(w, input, rider(at(0, 0)), {sprint: 0.3})
      assert.deepEqual(next, step(w, input, [at(0, 0)], {sprint: 0.3}), 'a rider met on the level')
      w = next
    }
  }
  // Down over one, as off a wall, and on past them.
  const real = [at(0, 0, 0, {tall: RIDER})], seen = [at(0, 0)], last = 60
  let runs = 0, off = 0, most = 0
  for (let i = 0; i < 400; i++) {
    const angle = random() * 2 * Math.PI, input = [Math.round(1000 * Math.cos(angle)), Math.round(1000 * Math.sin(angle)), 0]
    const rows = [at(quantize(-random() * 2 * Math.cos(angle)), quantize(-random() * 2 * Math.sin(angle)), quantize(2.45 + random()), {vy: -1 / 4096})]
    let wrong = -LATE
    for (let t = 1; t < last; t++) {
      rows.push(step(rows[t - 1], input, real))
      const d = gap(flat, rows[t], real[0])
      assert(d === undefined || d >= CLEAR, 'the server lets nobody into a rider')
      if (JSON.stringify(step(rows[t - 1], input, seen)) !== JSON.stringify(rows[t])) wrong = t
      let w = rows[Math.max(0, t - LATE)]
      for (let k = Math.max(0, t - LATE); k < t; k++) w = step(w, input, seen)
      if (JSON.stringify(w) === JSON.stringify(rows[t])) continue
      assert(t < wrong + LATE, 'right again within ' + LATE + ' ticks')
      off++; most = Math.max(most, Math.hypot(w.x - rows[t].x, w.z - rows[t].z))
    }
    if (wrong > 0) runs++
    assert(wrong < last - LATE && Math.hypot(rows[last - 1].x, rows[last - 1].z) >= CLEAR && rows[last - 1].y === 0, 'past the rider in the end')
  }
  assert(runs > 50 && most <= LATE * STEP + 0.01, 'some do come down on one: ' + runs + ', ' + most)
  notes.push('a rider\'s height unknown to a client: no difference on the level, from above ' + runs + ' of 400 were off, for ' + (off / runs).toFixed(1) + ' ticks and by ' + most.toFixed(2) + ' at most, then right')
}

if (casesOut) fs.writeFileSync(casesOut, stands.map(s => ['case stands', ...s.ground, 'at ' + [s.w.x, s.w.z, s.w.y, s.y, s.w.crouch ? 1 : 0].join(' ')].join('\n')).join('\n') + '\n' + cases.map(c => ['case bodies', ...c.ground, 'hands ' + (c.hands ? 1 : 0), 'sprint ' + c.sprint, 'tall ' + c.tall,
  ...c.others.map(o => 'o ' + [o.x, o.z, o.y, o.height, o.base ?? 'open'].join(' ')),
  'w ' + [c.w.x, c.w.z, c.w.y, c.w.vy, c.w.crouch ? 1 : 0, c.w.grip ?? 0, c.w.wallran ?? 0, c.w.kick ?? 0, c.w.ride ?? 0].join(' '),
  'am ' + [...c.input, c.next.x, c.next.z, c.next.y, c.next.vy, c.next.crouch ? 1 : 0, c.next.grip ?? 0, c.next.wallran ?? 0, c.next.kick ?? 0, c.next.ride ?? 0].join(' ')].join('\n')).join('\n') + '\n')
fs.rmSync(out, {recursive: true, force: true})
console.log('PASS bodies: contact from every side, round one off-centre, between two, along a wall, a sprint; two floors, a tower\'s edge, half over a floor\'s, over a crouched one, riders; onto a head, once at any speed, and off it, under one, ladders; a cube down on foot and a hang from an edge are no landing; ' + notes.join('; '))
