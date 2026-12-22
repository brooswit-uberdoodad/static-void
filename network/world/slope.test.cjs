// Ground too steep to stand on (walk.ts Slopes, pack.ts terrain.steep). First
// walk.ts on its own over hand-made and random ground, then the module's real
// reducers on in-memory tables, on hilly ground, for a player and for an NPC of
// a camp:
//   1. steep is what the client draws steep: either triangle of a square;
//      nobody gets up it: walking, sprinting, jumping, holding jump or a cell at
//      a time; along its foot they walk on, and out of a door that opens on one;
//   2. whoever is on one slides down it, with nothing asked for, against it or
//      across it, and can't jump until they are off; the bottom of a pit holds
//      them and lets them out;
//   3. a player or an NPC a room was saved with on a slope comes down it too;
//   4. a route goes round a slope and never over it, and no NPC is put on one;
//   5. a world that doesn't ask for it has the chunks and the walking it had,
//      and one published with it over a running room makes that room's chunks
//      again, on the same ground.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/slope.test.cjs [CASES_OUT]
// CASES_OUT, if given, receives cases the C# StaticVoidWalk must match exactly
// (tools/world/WalkParity.cs).
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const world = __dirname, SPEED = 6, LIMIT = 1, casesOut = process.argv[2], notes = []
// Hills of a few cells, two camps on them and a tower. change: what else the pack says.
function build(name, change) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'slope-' + name + '-'))
  fs.writeFileSync(path.join(out, 'rules.ts'), fs.readFileSync(path.join(world, 'fixtures/block-rules.ts'), 'utf8') +
    '\nexport const sprint = {speed:' + SPEED + ', recoveryMicros:350_000n};\n')
  const pack = JSON.parse(fs.readFileSync(path.join(world, 'fixtures/tower-world.json'), 'utf8'))
  const wave = [{creature: 'fighter', equipment: 'sword', count: 1, health: 20}], far = {landmark: {min: 9, max: 14}, root: true, radius: 2, flatten: true}
  pack.structures.push({id: 10, name: 'ember-camp', ...far}, {id: 11, name: 'tide-camp', ...far})
  pack.camps = [{name: 'ember', structure: 'ember-camp', enemies: ['tide'], muster: [{x: 0, z: 0}], wave, first: 1, every: 3600, cap: 1},
    {name: 'tide', structure: 'tide-camp', muster: [{x: 0, z: 0}], wave, first: 1, every: 3600, cap: 1}]
  Object.assign(pack.terrain, {amplitude: 12, scale: 14}, change)
  fs.writeFileSync(path.join(out, 'World.json'), JSON.stringify(pack))
  require('./stage.cjs').stage(out, {rules: path.join(out, 'rules.ts'), world: path.join(out, 'World.json'), catalog: path.join(world, 'fixtures/tower-tiles.json')})
  const program = ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'bodies', 'nav'].map(f => out + '/src/' + f + '.ts'),
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
  const errors = ts.getPreEmitDiagnostics(program)
  assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
  program.emit()
  return {out, on: tables => require('./test-module.cjs')(out, tables)}
}
const steep = build('steep', {steep: LIMIT}), {walk} = steep.on()
const nav = require(steep.out + '/check/nav.js')
const {tooSteep} = steep.on().survey, {move, climb, reseat, sheer, downhill, bars, cellOf, clinging, quantize, JUMP, DUCK, HOLD, SPRINT, STEP, RADIUS, TICK_SECONDS, TICK_MICROS} = walk

// ---- walk.ts on its own ----
const cases = [], BOX = 14, none = () => false, open = () => undefined
let slid = 0, held = 0
// Ground by its height at every corner, the way a chunk's becomes slopes.
function land(height) {
  const h = (x, z) => Math.fround(height(x, z)), known = new Map()
  const slopes = (x, z) => {
    if (Math.abs(x) > BOX || Math.abs(z) > BOX) return undefined
    const key = x * 100 + z
    if (!known.has(key)) known.set(key, {y: h(x, z), steep: tooSteep(h(x, z), h(x + 1, z), h(x, z + 1), h(x + 1, z + 1), LIMIT)})
    return known.get(key)
  }
  return {slopes, height: h}
}
// Ticks of [mx, mz, act] from a start, recorded for the C# copy; plain: as walkIntent does it.
function run(ground, start, inputs, {solid = none, columns = open, plain = false} = {}) {
  const lines = ['case', 'hands 1', 'sprint ' + SPEED * TICK_SECONDS, 'steep ' + LIMIT]
  for (let x = -BOX; x <= BOX; x++) for (let z = -BOX; z <= BOX; z++) {
    lines.push('g ' + [x, z, ground.height(x, z), ground.height(x + 1, z), ground.height(x, z + 1), ground.height(x + 1, z + 1)].join(' '))
    if (solid(x, z)) lines.push('b ' + x + ' ' + z)
    const c = columns(x, z)
    if (c) { lines.push('col ' + x + ' ' + z + ' ' + c.base); for (const s of c.spans) lines.push('sp ' + [x, z, s.lo, s.hi].join(' ')) }
  }
  const {slopes} = ground
  let w = {y: 0, vy: 0, crouch: false, grip: 0, ...start}
  lines.push(plain ? 't ' + [w.x, w.z, w.y].join(' ') : 'w ' + [w.x, w.z, w.y, w.vy, w.crouch ? 1 : 0, w.grip].join(' '))
  const track = [w]
  for (const [mx, mz, act = 0] of inputs) {
    const was = w, k = cellOf(w.x), j = cellOf(w.z), sliding = !w.vy && !clinging(w.grip) && !!downhill(slopes, columns, solid, k, j)
    w = plain ? {...w, ...climb(w.x, w.z, reseat(columns, w.x, w.z, w.y), mx, mz, solid, columns, undefined, undefined, slopes)}
      : move(w, mx, mz, act, solid, columns, true, SPEED * TICK_SECONDS, slopes)
    w = {...w, grip: w.grip ?? 0}
    lines.push(plain ? 'ti ' + [mx, mz, w.x, w.z, w.y].join(' ') : 'mv ' + [mx, mz, act, w.x, w.z, w.y, w.vy, w.crouch ? 1 : 0, w.grip].join(' '))
    track.push(w)
    if (sliding) { slid++; assert.ok(!w.vy && !w.grip, 'nobody jumps off a slope, or climbs from it') }
    // Along one axis at a time, a step to or from a slope is a step down.
    const k2 = cellOf(w.x), j2 = cellOf(w.z)
    if (k2 !== k && j2 !== j || k2 === k && j2 === j || clinging(was.grip)) continue
    if (sheer(slopes, columns, k2, j2) && !sheer(slopes, columns, k, j) && !columns(k, j)) assert.ok(slopes(k2, j2).y <= slopes(k, j).y, 'nobody goes up onto a slope')
    if (sliding) assert.ok(slopes(k2, j2).y <= slopes(k, j).y, 'a slope is never gone up')
  }
  cases.push(lines.join('\n'))
  return track
}
const repeat = (n, input) => Array.from({length: n}, () => input)
{
  // Steep by the slope of the ground as it is drawn, taken off StreamedWorld.TryGround's triangles at a point in each.
  const drawn = ([a, e, n, f]) => {
    const y = (x, z) => z >= x ? a + z * (n - a) + x * (f - n) : a + x * (e - a) + z * (f - e), d = 1 / 64
    return [[0.75, 0.25], [0.25, 0.75]].some(([x, z]) => Math.hypot(y(x + d, z) - y(x, z), y(x, z + d) - y(x, z)) / d > LIMIT)
  }
  for (const [corners, is] of [[[0, 0, 0, 0], false], [[0, 0, 0, 3], true], [[3, 0, 0, 0], true], [[0, 1.5, 1.5, 0], true], // only the far corner, only the near one, a saddle
    [[0, 0.875, 0.875, 0.875], false], [[0, 0.875, 0.875, 1.75], true],   // both edges at once are over the limit, which neither triangle need be
    [[0, 1.5, 0, 0], true], [[0, 0, 1.5, 0], true], [[0, 1.5, 0, 1.5], true]]) {
    assert.equal(tooSteep(...corners, LIMIT), is, 'steep: ' + corners)
    assert.equal(drawn(corners), is, 'as drawn: ' + corners)
  }
  let seed = 3, both = [0, 0]
  const random = () => (seed = Math.imul(seed, 1103515245) + 12345 & 0x7fffffff) / 0x7fffffff
  for (let i = 0; i < 20000; i++) {
    const corners = Array.from({length: 4}, () => Math.round(random() * 192) / 64), is = tooSteep(...corners, LIMIT)
    assert.equal(is, drawn(corners), 'steep as drawn: ' + corners); both[+is]++
  }
  assert.ok(both.every(n => n > 1000), 'some of each: ' + both)
  // A single corner pushed up in a field: nobody walks up the square that leads to it cornerwise either.
  const peak = land((x, z) => x === 4 && z === 4 ? 3 : 0)
  assert.ok(sheer(peak.slopes, open, 3, 3) && !sheer(peak.slopes, open, 2, 2))
  assert.ok(run(peak, {x: 0, z: 0}, repeat(60, [1000, 1000])).every(w => cellOf(w.x) !== 4 || cellOf(w.z) !== 4), 'not up a peak from its corner')
}
// Level to x 3, up 1.5 a cell to x 8, level from there. The cell at 3 is its foot: as high as the level, and as far as anybody gets.
const bank = land(x => 1.5 * Math.min(5, Math.max(0, x - 3)))
{
  // Up it, however hard: the centre stays on the level.
  for (const [what, inputs] of [['walking', repeat(40, [1000, 0])], ['sprinting', repeat(30, [1000, 0, SPRINT])], ['at a slant', repeat(40, [900, 435])],
    ['jumping', repeat(60, [1000, 0, JUMP | HOLD])], ['sprinting and jumping', repeat(60, [1000, 0, SPRINT | JUMP | HOLD])], ['crouched', repeat(60, [1000, 0, DUCK])]]) {
    const to = run(bank, {x: 0, z: -5}, inputs), last = to.at(-1)
    assert.ok(to.every(w => w.x < 3.5) && last.x > 3.49, what + ' stops at the foot: ' + last.x)
    if (inputs[0][1]) assert.ok(last.z > -2, 'and goes on along it: ' + last.z)
    held++
  }
  assert.ok(run(bank, {x: 0, z: 0}, repeat(30, [1000, 0]), {plain: true}).at(-1).x < 3.5)
  // Off the top: down all of it, at a walk and no faster.
  const off = run(bank, {x: 9, z: 0}, repeat(60, [-1000, 0]))
  assert.ok(off.at(-1).x < 0 && off.every((w, i) => !i || off[i - 1].x - w.x <= STEP + 1 / 1024))
  // Put down in the middle, by either call: down to the foot, asked for nothing, and there they stay.
  for (const plain of [false, true]) {
    const down = run(bank, {x: 6.2, z: 0.1}, repeat(60, [0, 0]), {plain}), rest = down.at(-1)
    assert.ok(rest.x < 3.5 && rest.x > 3 && rest.x === down.at(-2).x && Math.abs(rest.z - 0.1) < 1 / 1024, 'slides to the foot: ' + rest.x)
    assert.deepEqual(down.map(w => w.x), down.map(w => w.x).sort((a, b) => b - a), 'without ever stopping or turning')
  }
  // Pushing up it all the while saves nobody; pushing along it steers, where that way is lower too.
  for (const act of [0, SPRINT, JUMP | HOLD, DUCK]) assert.ok(run(bank, {x: 7, z: 0}, repeat(60, [1000, 0, act])).slice(35).every(w => w.x < 3.5), 'no holding on')
  const tilted = land((x, z) => 1.5 * Math.min(5, Math.max(0, x - 3)) - 0.2 * z), across = run(tilted, {x: 7, z: -5}, repeat(20, [0, 1000]))
  assert.ok(across.at(-1).x < 5 && across.at(-1).z > -4, 'steers as it slides: ' + [across.at(-1).x, across.at(-1).z])
  for (let i = 1; i < 20; i++) assert.ok(Math.hypot(across[i].x - across[i - 1].x, across[i].z - across[i - 1].z) <= STEP + 1 / 1024, 'a slide is a walk long')
  // A jump from the top over it lands on it and slides on.
  const leap = run(bank, {x: 8.4, z: 0}, [[-1000, 0, JUMP], ...repeat(8, [-1000, 0]), ...repeat(60, [0, 0])])
  assert.ok(leap.some(w => w.vy) && leap.at(-1).x < 3.5)
  // A wall across the slope holds them there: nothing lower to go to, so they may walk along it, and slide on from its end.
  const caught = run(bank, {x: 6, z: 0}, [...repeat(30, [0, 0]), ...repeat(90, [0, 1000])], {solid: (x, z) => x === 5 && Math.abs(z) < 3})
  assert.ok(caught[30].x > 5.5 && caught.at(-1).x < 3.5, 'a wall holds them, and lets them round it: ' + [caught[30].x, caught.at(-1).x])
  // Ground levelled right up to a bank, and a house on it whose only door is on that side: out along the bank's foot,
  // on foot and by the ways the finder gives, and never up it.
  const wall = (x, z) => Math.abs(x) <= 2 && z >= -2 && z <= 2 && !(Math.abs(x) < 2 && Math.abs(z) < 2) && !(x === 2 && z === 0)
  const out = run(bank, {x: 0, z: 0}, [...repeat(20, [1000, 0]), ...repeat(20, [0, 1000]), ...repeat(30, [-1000, 0])], {solid: wall})
  assert.ok(out.every(w => w.x < 3.5) && out.at(-1).x < -1, 'out of the door and away: ' + [out.at(-1).x, out.at(-1).z])
  const inside = (x, z) => Math.abs(x) < 12 && Math.abs(z) < 12, house = {columns: open, solid: wall, slopes: bank.slopes}
  for (const [from, to] of [[[0, 0], [-5, 0]], [[-5, 0], [0, 0]]]) {
    const way = nav.findPath(house, {x: from[0], z: from[1], y: 0}, [{x: to[0], z: to[1], y: 0}], {inside, limit: 6000})
    assert.ok(way && way.every(l => l.x <= 3), 'a way through the door')
  }
  assert.ok(!nav.findPath(house, {x: 0, z: 0, y: 0}, [{x: 9, z: 0, y: 0}], {inside, limit: 6000}), 'and none up the bank')
  // A floor laid over it is a floor: the same height all over, and walked on.
  const deck = run(bank, {x: 2, z: 0, y: 0}, repeat(60, [1000, 0]), {columns: (x, z) => x >= 2 && x <= 9 && Math.abs(z) < 3 ? {base: 0, spans: []} : undefined})
  assert.ok(deck.at(-1).x > 8)
  // Gentler ground is walked as if there were no rule.
  const gentle = land((x, z) => 0.6 * x + 0.5 * z), some = repeat(50, 0).map((_, i) => [Math.round(1000 * Math.cos(i / 9)), Math.round(1000 * Math.sin(i / 9)), i % 17 ? 0 : JUMP])
  let w = {x: 0, z: 0, y: 0, vy: 0, crouch: false, grip: 0}
  const flat = [w, ...some.map(([mx, mz, act]) => w = {...move(w, mx, mz, act, none, open)})]
  assert.deepEqual(run(gentle, {x: 0, z: 0}, some).map(w => [w.x, w.z, w.y]), flat.map(w => [w.x, w.z, w.y]))
}
{
  // Random ground, walls, floors and keys: whoever lets go comes to rest off every slope, or in a pit.
  let seed = 7, rested = 0, pits = 0
  const random = () => (seed = Math.imul(seed, 1103515245) + 12345 & 0x7fffffff) / 0x7fffffff
  for (let n = 0; n < 150; n++) {
    const wave = Array.from({length: 4}, () => [random() * 0.8, random() * 0.8, random() * 6, random() * 2.5])
    const hills = land((x, z) => wave.reduce((h, [a, b, c, d]) => h + d * Math.sin(a * x + b * z + c), 0))
    const walls = new Set(), decks = new Map()
    for (let i = 0; i < 25; i++) walls.add(Math.floor(random() * 25 - 12) + ',' + Math.floor(random() * 25 - 12))
    if (n % 3 === 0) { const ox = Math.floor(random() * 10 - 6), oz = Math.floor(random() * 10 - 6), base = Math.round(hills.height(ox, oz)); for (let x = 0; x < 4; x++) for (let z = 0; z < 4; z++) decks.set((ox + x) + ',' + (oz + z), {base, spans: random() < 0.3 ? [{lo: base, hi: base + 1}] : []}) }
    const solid = (x, z) => walls.has(x + ',' + z) || Math.abs(x) > 12 || Math.abs(z) > 12, columns = (x, z) => decks.get(x + ',' + z)
    let from
    do from = {x: quantize(random() * 20 - 10), z: quantize(random() * 20 - 10)}
    while ([-1, 1].some(a => [-1, 1].some(b => solid(cellOf(from.x + a * RADIUS), cellOf(from.z + b * RADIUS)) || columns(cellOf(from.x + a * RADIUS), cellOf(from.z + b * RADIUS)))))
    const inputs = []
    while (inputs.length < 80) { const a = random() * 7, act = [0, 0, SPRINT, JUMP, HOLD, DUCK][Math.floor(random() * 6)]; inputs.push(...repeat(8, [Math.round(1000 * Math.cos(a)), Math.round(1000 * Math.sin(a)), act])) }
    const last = run(hills, from, [...inputs, ...repeat(260, [0, 0])], {solid, columns}).slice(-2), k = cellOf(last[1].x), j = cellOf(last[1].z)
    assert.ok(!downhill(hills.slopes, columns, solid, k, j), 'at rest at last')
    assert.deepEqual([last[0].x, last[0].z, last[0].vy], [last[1].x, last[1].z, 0], 'and still')
    if (sheer(hills.slopes, columns, k, j)) pits++; else rested++
  }
  assert.ok(rested > 100)
  notes.push(`${held} ways up a slope stopped at its foot, ${slid} ticks sliding, ${rested} of 150 random walks at rest on level ground and ${pits} in a pit`)
}
if (casesOut) fs.writeFileSync(casesOut, cases.join('\n') + '\n')

// ---- The module ----
const ids = {}, id = name => ids[name] ??= {name, isEqual(o) { return o === this }, toHexString() { return 'c0ffee' + name }}
const room = 'alpha'
// before: the open room this one is published over, whose people stay connected.
function open_(game, before) {
  let clock = before ? before.now() : 1_000_000n
  const {api, client, timer, db, survey} = game, {perform, characterOf, sceneOf} = api.inside, a = before ? before.a : client(id('A')), b = client(id('B')), who = id('A')
  const g = {...game, a, b, who, now: () => clock, scene: () => sceneOf(timer(clock), room),
    tick(camps = false) {
      clock += TICK_MICROS
      for (const p of [a, b]) p.timestamp.microsSinceUnixEpoch = clock
      for (const [name, reducer] of [...camps ? [['campClock', api.campTurn]] : [], ['attackClock', api.attackTurn]]) {
        const row = db[name].roomId.find(room)
        if (row) reducer(timer(clock), {clock: row})
      }
    },
    load() {
      const seed = survey.seedFor(room, db.room.roomId.find(room)?.seedIndex ?? 0)
      for (const c of survey.windowFor(db.explorer.identity.find(who))) if (!db.chunk.key.find(c.key))
        db.chunk.insert({key: c.key, roomId: room, payload: survey.materialize(room, seed, c.cx, c.cz)})
    }}
  g.player = {body: () => db.motion.identity.find(who),
    walk: (mx, mz, act = 0) => api.stepIntent(a, {sequence: g.player.body().sequence + 1, mx, mz, act}),
    set(at) {
      const cell = {x: cellOf(at.x), z: cellOf(at.z)}
      db.player.identity.update({...db.player.identity.find(who), ...cell, health: 20})
      db.explorer.identity.update({...db.explorer.identity.find(who), ...cell, readyAt: 0n, downUntil: 0n, nextStep: 0n})
      db.motion.identity.update({...g.player.body(), y: 0, vy: 0, crouch: false, grip: 0, ...at}); g.load()
    }}
  g.npc = camp => {
    const row = [...db.campUnit.iter()].find(u => u.camp === camp)?.key
    assert.ok(row, camp + ' sent its fighter')
    return {row, body: () => db.npcBody.key.find(row), walk: (mx, mz, bits = 0) => perform(timer(clock), characterOf(timer(clock), 'npc:' + row), {act: 'walk', mx, mz, bits}),
      set(at) {
        db.npc.key.update({...db.npc.key.find(row), x: cellOf(at.x), z: cellOf(at.z), health: 20})
        db.npcBody.key.update({...db.npcBody.key.find(row), y: 0, vy: 0, crouch: false, grip: 0, readyAt: 0n, downUntil: 0n, ...at})
      }}
  }
  return g
}
const g = open_(steep.on()), {api, db, survey} = g
g.tick(); api.joinRoom(g.a, {roomId: room, intent: 'host'})
for (let i = 0; i < 24; i++) g.tick(true)
const E = g.npc('ember'), P = g.player, T = g.npc('tide')
{
  // A slope to climb and another to slide down, anywhere in the nine chunks round the start.
  const s = g.scene(), at = (x, z) => sheer(s.slopes, s.columns, x, z), clear = (x, z) => !s.solid(x, z) && !s.columns(x, z)
  const level = (x, z) => clear(x, z) && !at(x, z), feet = [], tops = [], far = {x: -28, z: -28}
  for (let x = -26; x < 26; x++) for (let z = -26; z < 26; z++) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const up = [1, 2].map(n => [x + n * dx, z + n * dz]), y = s.slopes(x, z).y
    if (![-1, 0, 1].every(a => [-1, 0, 1].every(b => clear(x + a, z + b)))) continue
    if (level(x, z) && up.every(([a, b]) => clear(a, b) && at(a, b)) && s.slopes(...up[0]).y > y && s.slopes(...up[1]).y > s.slopes(...up[0]).y) feet.push({x, z, dx, dz})
    if (at(x, z) && downhill(s.slopes, s.columns, s.solid, x, z)) tops.push({x, z})
  }
  assert.ok(feet.length > 5 && tops.length > 20, 'hills to try: ' + [feet.length, tops.length])
  T.set(far)
  for (const [name, c, other] of [['a player', P, E], ['an NPC', E, P]]) {
    let n = 0
    for (const f of feet.slice(0, 12)) for (const act of [0, SPRINT, JUMP | HOLD]) {
      other.set({x: -24, z: 24}); c.set({x: f.x, z: f.z})
      for (let i = 0; i < 25; i++) {
        g.tick(); c.walk(f.dx * 1000, f.dz * 1000, act)
        const b = c.body(), k = cellOf(b.x), j = cellOf(b.z)
        assert.ok(!(k === f.x + f.dx && j === f.z + f.dz), name + ' never gets onto it')
      }
      n++
    }
    let far = 0
    for (let i = 0; i < tops.length; i += Math.ceil(tops.length / 25)) {
      const top = tops[i]
      other.set({x: -24, z: 24}); c.set({x: top.x, z: top.z})
      let ticks = 0
      while (downhill(s.slopes, s.columns, s.solid, cellOf(c.body().x), cellOf(c.body().z))) {
        assert.ok(ticks++ < 400, name + ' comes down in the end')
        g.tick(); c.walk(0, 0, 0); assert.ok(!c.body().vy)
      }
      const b = c.body()
      assert.ok(s.slopes(cellOf(b.x), cellOf(b.z)).y <= s.slopes(top.x, top.z).y, 'no higher than before')
      far = Math.max(far, Math.hypot(b.x - top.x, b.z - top.z)); n++
    }
    notes.push(`${name}: ${n} tries at the hills round the start, up to ${far.toFixed(1)} cells down one`)
  }
  // The camp's own turn brings its fighter down, with nobody giving it an intent; a room saved with it there, or with a player.
  const top = tops[Math.floor(tops.length / 2)]
  P.set({x: -24, z: 24}); E.set({x: top.x, z: top.z})
  for (let i = 0; i < 200; i++) g.tick(true)
  assert.ok(!sheer(s.slopes, s.columns, cellOf(E.body().x), cellOf(E.body().z)), 'an NPC left on a slope walks on from below it')
  // A cell at a time.
  const f = feet[0]
  E.set({x: -24, z: 20}); P.set({x: f.x, z: f.z}); for (let i = 0; i < 8; i++) g.tick()
  const step = () => { for (let i = 0; i < 8; i++) g.tick(); api.moveIntent(g.a, {dx: f.dx, dy: f.dz}) }
  assert.throws(step, /Blocked cell/)

  // Routes: between any two places people can walk to, never onto a slope; some that would be, go round.
  const ground = {columns: s.columns, solid: s.solid, slopes: s.slopes}, plain = {columns: s.columns, solid: s.solid}, inside = (x, z) => Math.abs(x) <= 28 && Math.abs(z) <= 28
  let ways = 0, longer = 0
  const spots = [[0, 0], [20, 20], [-20, 20], [20, -20], [-20, -20], [24, 0], [0, 24], [-24, 0], [0, -24]].map(([x, z]) => {
    for (let r = 0; r < 12; r++) for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) if (level(x + a, z + b)) return {x: x + a, z: z + b, y: 0}
  })
  for (const from of spots) for (const to of spots) if (from !== to) {
    const way = nav.findPath(ground, from, [to], {inside, limit: 6000}), before = nav.findPath(plain, from, [to], {inside, limit: 6000})
    if (!way) continue
    ways++
    assert.ok(way.every(l => !downhill(s.slopes, s.columns, s.solid, l.x, l.z)), 'no way goes over a slope')
    if (way.length > before.length || before.some(l => sheer(s.slopes, s.columns, l.x, l.z))) longer++
  }
  assert.ok(ways > 20 && longer > 5, 'routes: ' + [ways, longer])
  // And somebody walks one: with the steps the finder gives, on the server's own ticks.
  E.set(spots[5])
  const way = nav.findPath(ground, spots[5], [spots[0]], {inside, limit: 6000})
  if (way) {
    let i = 0, n = 0
    for (; i < way.length && n < way.length * 12 + 100; n++) { const go = nav.steer(E.body(), way, i); i = go.at; if (i < way.length) { g.tick(); E.walk(go.mx, go.mz, go.act) } }
    assert.ok(i >= way.length, 'the NPC gets there')
  }
  notes.push(`${ways} routes, ${longer} of them round a slope`)
}

// ---- Without it, and turned on over a running room ----
{
  const before = build('before', {}), was = open_(before.on())
  was.tick(); was.api.joinRoom(was.a, {roomId: room, intent: 'host'}); for (let i = 0; i < 24; i++) was.tick(true)
  assert.equal(was.scene().slopes, undefined)
  const old = JSON.parse(was.survey.materialize(room, 7, 1, 1)), now = JSON.parse(survey.materialize(room, 7, 1, 1))
  assert.ok(!('steep' in old) && now.steep === LIMIT)
  delete now.steep
  assert.deepEqual(now, old, 'the same ground, and one number more')
  // Somebody is left on a slope, and the room is published over.
  const kept = [...was.db.chunk.iter()].map(c => ({...c})), then = open_(steep.on(was.db), was), s = () => then.scene()
  const spot = kept.flatMap(c => { const f = then.survey.surfaceOf(JSON.stringify({...JSON.parse(c.payload), steep: LIMIT})); return [...f.steep].map(k => k.split(',').map(Number)) })
    .find(([x, z]) => Math.abs(x) < 24 && Math.abs(z) < 24 && !was.scene().solid(x, z))
  was.player.set({x: spot[0], z: spot[1]})
  then.api.joinRoom(then.b, {roomId: room, intent: 'join'})
  const rows = [...then.db.chunk.iter()]
  assert.ok(rows.length >= 9 && rows.every(c => JSON.parse(c.payload).steep === LIMIT), 'every chunk is made again')
  for (const c of kept) { const n = then.db.chunk.key.find(c.key); if (n) assert.deepEqual(JSON.parse(n.payload).heights, JSON.parse(c.payload).heights) }
  for (let i = 0; i < 300 && downhill(s().slopes, s().columns, s().solid, cellOf(then.player.body().x), cellOf(then.player.body().z)); i++) { then.tick(); then.player.walk(0, 0) }
  assert.ok(!downhill(s().slopes, s().columns, s().solid, cellOf(then.player.body().x), cellOf(then.player.body().z)), 'and whoever stood on a slope comes down it')
  // One who left from there and comes back is put on level ground.
  then.player.set({x: spot[0], z: spot[1]}); then.api.leave(then.a)
  const again = then.client(then.who); again.timestamp.microsSinceUnixEpoch = then.now()
  then.api.joinRoom(again, {roomId: room, intent: 'resume'})
  const back = then.player.body()
  assert.ok(!sheer(s().slopes, s().columns, cellOf(back.x), cellOf(back.z)) && Math.hypot(back.x - spot[0], back.z - spot[1]) < 17, 'back beside it: ' + [back.x, back.z])
}
console.log('PASS slopes: ' + notes.join('; '))
