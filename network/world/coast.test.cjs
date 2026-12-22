// Coast to summit (land.ts, horizon.ts), end to end on the world server's own
// code with in-memory tables:
//   - a seed is one landscape, whatever order it is asked for in, and the
//     rolling worlds from before it are unchanged;
//   - all water is one sea, and sea, sand, hills and snow are on every start's
//     island;
//   - chunks and distant tiles meet: every corner of a tile is a chunk vertex;
//   - players join, share a view, change it, walk on and leave, inside the
//     budget, without one chunk more than before;
//   - one player really walks from deep water's edge to the snow.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/coast.test.cjs
'use strict'
const assert = require('node:assert/strict')
const {createHash} = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')
const {stage, defaults} = require('./stage.cjs')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'coast-'))
const pack = JSON.parse(fs.readFileSync(defaults.world, 'utf8'))
const old = pack.seeds, coast = [11, 12]
const profile = {name: 'coast-to-summit', version: 1, seeds: coast, view: {default: 512, max: 768}}
pack.seeds = [...coast, ...old]
pack.terrain.profile = profile
fs.writeFileSync(out + '/World.json', JSON.stringify(pack))
stage(out, {world: out + '/World.json'})
const program = ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'horizon'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
const errors = ts.getPreEmitDiagnostics(program)
assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
program.emit()
const survey = require(out + '/check/survey.js')
const {CoastTerrain, WADE, biomes, buildable} = require(out + '/check/land.js')
const {PerlinTerrain} = require(out + '/check/terrain.js')
const {farTiles, farQuads, farSize, farStep, farBudget, farReach, farBorder, maxView, centreOf, viewCells, farKey} = require(out + '/check/horizon.js')
const {compile} = require(out + '/check/pack.js')
const {size} = survey
const digest = write => { const h = createHash('sha256'); write(s => h.update(s)); return h.digest('hex').slice(0, 16) }

// --- One seed, one landscape ----------------------------------------------
const patch = seed => digest(add => {
  const f = new CoastTerrain(seed)
  for (let z = -900; z <= 900; z += 60) for (let x = -900; x <= 900; x += 60) { const at = f.land(x, z); add(at.height + ':' + at.biome + ';') }
})
// A change here is another world under the same number: raise landVersion with it.
assert.deepEqual([patch(11), patch(1337)], ['706fb181e35f86c9', '95cd35632b7754ae'], 'version 1 worlds keep their shape')
const forward = new CoastTerrain(11), cells = []
for (let i = 0; i < 400; i++) cells.push([(i * 7919) % 5001 - 2500, (i * 104729) % 5001 - 2500])
const seen = cells.map(([x, z]) => forward.sample(x, z))
const backward = new CoastTerrain(11)
assert.deepEqual(cells.slice().reverse().map(([x, z]) => backward.sample(x, z)).reverse(), seen, 'order never matters')
assert.deepEqual(cells.map(([x, z]) => backward.land(x, z).height), seen)

// The worlds from before: the very same ground, and nothing new in their chunks.
assert.equal(digest(add => {
  for (const seed of old) { const f = new PerlinTerrain(seed, 6, 24); for (let z = -64; z < 64; z += 3) for (let x = -64; x < 64; x += 3) add(f.sample(x, z) + ';') }
}), '8002a1c2f4c9d93a', 'old worlds are unchanged')
const plain = JSON.parse(survey.materialize('alpha', old[0], 2, -3))
assert.ok(!('sea' in plain) && !('land' in plain))
assert.deepEqual(survey.landAt(old[0], 5, 5), {height: new PerlinTerrain(old[0], 6, 24).sample(5, 5), sea: -Infinity, biome: 'grass'})
assert.ok(survey.buildable(old[0], 5, 5, 12))
assert.deepEqual(survey.viewFor(old[0]), {default: 0, max: 0})
assert.throws(() => survey.farTile(old[0], {level: 0, x: 0, z: 0}), /No distant land/)
const without = compile({...pack, seeds: old, terrain: {amplitude: 6, scale: 24}}, () => true)
assert.equal(without.pack.terrain.profile, undefined)

// What a pack may ask for.
const refuses = (change, why) => assert.throws(() => compile({...pack, terrain: {...pack.terrain, profile: {...profile, ...change}}}, () => true), why)
refuses({name: 'moon'}, /coast-to-summit version 1/); refuses({version: 2}, /version 1/); refuses({seeds: [5]}, /some of the seeds/)
refuses({view: {default: 500, max: 768}}, /multiples of 128/); refuses({view: {default: 512, max: 1024}}, /up to 768/)
assert.throws(() => compile({...pack, structures: [{...pack.structures[0], biomes: ['lava']}]}, () => true), /unknown biome/)

// --- One sea; sand, hills and snow on every start's island ------------------
const step = 8, half = 137 // cells of a coarse map 2192 cells across, past the start's island and its neighbours' shores
for (const seed of [11, 12, 1337, 0, 0xffffffff]) {
  const f = new CoastTerrain(seed), n = 2 * half + 1, h = new Float64Array(n * n), kinds = new Set()
  let peak = 0
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const at = f.land((i - half) * step, (j - half) * step)
    h[j * n + i] = at.height
    peak = Math.max(peak, at.height)
  }
  const flood = (start, ok) => {
    const got = new Uint8Array(n * n), queue = start.filter(k => ok(h[k]))
    for (const k of queue) got[k] = 1
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q] % n, j = (queue[q] - i) / n
      for (const [a, b] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) {
        const k = b * n + a
        if (a >= 0 && b >= 0 && a < n && b < n && !got[k] && ok(h[k])) { got[k] = 1; queue.push(k) }
      }
    }
    return got
  }
  const edge = []
  for (let i = 0; i < n; i++) edge.push(i, (n - 1) * n + i, i * n, i * n + n - 1)
  const wet = flood(edge, v => v < 0)
  for (let k = 0; k < n * n; k++) assert.ok(h[k] >= 0 || wet[k], 'seed ' + seed + ' has no water the sea does not reach')
  const home = flood([half * n + half], v => v >= 0)
  for (let k = 0; k < n * n; k++) if (home[k]) kinds.add(biomes[f.land((k % n - half) * step, (Math.floor(k / n) - half) * step).biome])
  assert.deepEqual([...kinds].sort(), ['beach', 'forest', 'grass', 'hills', 'rock', 'snow'], 'seed ' + seed + ' has every kind of ground on foot')
  assert.ok(peak > 120, 'seed ' + seed + ' has tall peaks: ' + peak)
  assert.ok(f.sample(0, 0) > 3 && buildable(f, 0, 0, 12), 'the start is dry and level')
}

// --- Seams ------------------------------------------------------------------
const chunk = (seed, cx, cz) => JSON.parse(survey.materialize('alpha', seed, cx, cz))
const n1 = size + 1
for (const [cx, cz] of [[0, 0], [-4, 3], [6, 6], [9, -8]]) {
  const a = chunk(11, cx, cz), e = chunk(11, cx + 1, cz), b = chunk(11, cx, cz + 1)
  assert.equal(a.land.length, n1 * n1)
  for (let i = 0; i <= size; i++) {
    assert.equal(a.heights[i * n1 + size], e.heights[i * n1]); assert.equal(a.land[i * n1 + size], e.land[i * n1])
    assert.equal(a.heights[size * n1 + i], b.heights[i]); assert.equal(a.land[size * n1 + i], b.land[i])
  }
}
// Every corner of a distant tile is a vertex of the chunks, at its height,
// away from ground a structure has levelled; and levels agree with each other.
const far = (seed, t) => JSON.parse(survey.farTile(seed, t))
const row = farQuads + 1 + 2 * farBorder, corner = (tile, i, j) => tile.heights[(j + farBorder) * row + i + farBorder]
let matched = 0, levelled = 0
for (const t of farTiles(0, 0, 512).filter(t => t.level < 2).slice(0, 18)) {
  const tile = far(11, t), s = farSize(t.level), d = farStep(t.level)
  assert.deepEqual([tile.heights.length, tile.land.length, tile.step, tile.sea], [row * row, (farQuads + 1) ** 2, d, 0])
  const cx = t.x * s / size, cz = t.z * s / size, near = chunk(11, cx, cz)
  for (let j = 0; j <= size / d; j++) for (let i = 0; i <= size / d; i++) {
    const at = j * d * n1 + i * d
    if (Math.round(near.heights[at] * 1000) === corner(tile, i, j)) matched++; else levelled++
    assert.equal(tile.land[j * (farQuads + 1) + i], near.land[at])
  }
  const east = far(11, {...t, x: t.x + 1})
  for (let j = -farBorder; j <= farQuads + farBorder; j++) for (let i = -farBorder; i <= farBorder; i++)
    assert.equal(corner(tile, farQuads + i, j), corner(east, i, j))
  if (t.x % 2 === 0 && t.z % 2 === 0) {
    const coarse = far(11, {level: t.level + 1, x: t.x / 2, z: t.z / 2})
    for (let j = 0; j <= farQuads; j += 2) for (let i = 0; i <= farQuads; i += 2) assert.equal(corner(tile, i, j), corner(coarse, i / 2, j / 2))
  }
}
assert.ok(matched > 500 && levelled < matched / 10, 'tiles match chunks: ' + matched + ', levelled under structures: ' + levelled)

// --- Which tiles, and what they cost -----------------------------------------
let most = 0
for (let cz = 0; cz < 512; cz += 64) for (let cx = 32; cx < 512; cx += 64) for (const cellsOut of [256 + farReach, 512 + farReach, maxView + farReach]) {
  const tiles = farTiles(cx - 1024, cz + 512, cellsOut), px = cx - 1024, pz = cz + 512
  most = Math.max(most, tiles.length)
  const boxes = tiles.map(t => ({...t, s: farSize(t.level), x0: t.x * farSize(t.level), z0: t.z * farSize(t.level)}))
  for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) {
    const gap = Math.max(a.x0 - b.x0 - b.s, b.x0 - a.x0 - a.s, a.z0 - b.z0 - b.s, b.z0 - a.z0 - a.s)
    assert.ok(gap >= 0, 'tiles never overlap')
    if (gap === 0) assert.ok(Math.abs(a.level - b.level) <= 1, 'neighbours differ by one level at most')
  }
  for (let k = 0; k < 64; k++) for (const r of [10, cellsOut / 2, cellsOut - 2]) {
    const x = px + r * Math.cos(k / 64 * 2 * Math.PI), z = pz + r * Math.sin(k / 64 * 2 * Math.PI)
    assert.ok(boxes.some(b => x >= b.x0 && x <= b.x0 + b.s && z >= b.z0 && z <= b.z0 + b.s), 'no gap inside the view')
  }
  // The finest tiles lie round the middle, and any chunk is whole squares of any tile.
  // (Runtime/FarMesh.cs bends each level into the next before these distances.)
  for (const b of boxes) {
    const away = Math.max(b.x0 - px, px - b.x0 - b.s, b.z0 - pz, pz - b.z0 - b.s)
    assert.ok(away >= [-Infinity, 128, 384][b.level])
  }
  for (const b of boxes) assert.equal(size % farStep(b.level), 0)
}
assert.ok(most <= farBudget.tiles && most * (farQuads + 1) ** 2 <= farBudget.vertices && most * farQuads ** 2 * 2 <= farBudget.triangles,
  'the largest view is ' + most + ' tiles')
assert.deepEqual([viewCells(0, 768), viewCells(1, 768), viewCells(500, 768), viewCells(9999, 768), viewCells(512, 0)], [0, 256, 512, 768, 0])
assert.deepEqual([centreOf(32, 0), centreOf(33, 0), centreOf(100, 128), centreOf(90, 128), centreOf(-300)], [0, 32, 128, 96, -288])

// The same land for the client's own geometry (tools/world/FarMeshCheck.cs):
// a player walking a straight line and a corner, one view after the next.
const casesAt = process.argv.indexOf('--cases')
if (casesAt > 0) {
  const lines = []
  for (const [seed, path] of [[11, [[0, 0], [32, 0], [64, 0], [96, 0], [128, 0], [128, 32], [128, 64]]], [12, [[-320, 288], [-288, 288], [-256, 288]]]]) {
    const near = new Set()
    for (const [x, z] of path) {
      lines.push(['view', seed, x, z].join(' '))
      for (const t of farTiles(x, z, 512 + farReach)) { const f = far(seed, t); lines.push(['tile', t.level, t.x, t.z, f.heights, f.land].join(' ')) }
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) near.add((x / size + i) + ' ' + (z / size + j))
    }
    for (const at of near) {
      const [cx, cz] = at.split(' ').map(Number), c = chunk(seed, cx, cz), wet = survey.waterOf(JSON.stringify(c))
      const deep = c.heights.map((h, k) => k).filter(k => k % n1 < size && k < n1 * size && wet.has((cx * size + k % n1) + ',' + (cz * size + Math.floor(k / n1))))
      lines.push(['chunk', seed, cx, cz, c.sea, c.heights, c.land, deep].join(' '))
    }
  }
  fs.writeFileSync(process.argv[casesAt + 1], lines.join('\n') + '\n')
}

// --- Players on the real reducers and views -----------------------------------
const {api, client, timer, db} = require('./test-module.cjs')(out)
const player = name => { const it = {isEqual: other => other === it, toHexString: () => name}; return client(it) }
let now = 1_000_000n
const wait = micros => { now += BigInt(micros) }
const call = (who, name, args = {}) => { who.timestamp = {microsSinceUnixEpoch: now}; return api[name](who, args) }
const tick = roomId => { const clock = db.farClock.roomId.find(roomId); if (clock) api.farTurn(timer(now), {clock}); return !!clock }
const landOf = who => api.distantLand(who), viewOf = who => api.viewDistance(who)[0]
const settle = () => { let ticks = 0; while (tick('alpha')) assert.ok(++ticks < 60); return ticks }

const ann = player('a1'), bob = player('b2')
call(ann, 'joinRoom', {roomId: 'alpha', intent: 'host'})
assert.equal(db.chunk.count(), 9, 'a view brings no chunks')
assert.deepEqual(viewOf(ann), {seed: 11n, cells: 512, most: 768, tiles: farTiles(0, 0, 512 + farReach).length})
assert.equal(landOf(ann).length, 0)
tick('alpha')
assert.equal(landOf(ann).length, 2, 'tiles come a few at a time')
const ticks = settle()
assert.equal(landOf(ann).length, viewOf(ann).tiles)
assert.ok(ticks <= 24 && !db.farClock.count(), 'a view is made in about a second, then the clock stops')
call(bob, 'joinRoom', {roomId: 'alpha', intent: 'join'})
assert.deepEqual(landOf(bob), landOf(ann), 'a second player sees the same land at once')
assert.ok(!db.farClock.count(), 'and nothing is made twice')
call(bob, 'setViewDistance', {cells: 768})
assert.equal(viewOf(bob).cells, 512, 'the view on screen stays until the next is whole')
settle()
assert.deepEqual([viewOf(bob).cells, landOf(bob).length, viewOf(ann).cells], [768, viewOf(bob).tiles, 512])
assert.throws(() => call(bob, 'setViewDistance', {cells: -1}), /Invalid view/)
call(bob, 'setViewDistance', {cells: 0})
assert.deepEqual([viewOf(bob).cells, landOf(bob).length, db.farLand.count()], [0, 0, viewOf(ann).tiles], 'off is off, and its tiles go')

// --- From the water to the snow -------------------------------------------------
// The real walkIntent, twenty times a second, steered over the cells the loaded
// chunks leave open: first down to the sea, as far in as it lets anyone wade,
// then up to the snow. Distant land is made as the clock would.
const at = () => db.motion.identity.find(ann.sender)
const open = () => {
  const chunks = new Map()
  for (const c of db.chunk.iter()) if (c.roomId === 'alpha') { const [, cx, cz] = c.key.split(':'); chunks.set(cx + ',' + cz, survey.solidCells(c.payload)) }
  return (x, z) => {
    for (let i = Math.floor((x - 1) / size); i <= Math.floor((x + 1) / size); i++) for (let j = Math.floor((z - 1) / size); j <= Math.floor((z + 1) / size); j++)
      if (!chunks.has(i + ',' + j)) return false
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const c of [Math.floor((x + i) / size) + ',' + Math.floor((z + j) / size)])
      if (chunks.get(c)?.has((x + i) + ',' + (z + j)) && (i === 0 || j === 0)) return false
    return true
  }
}
// The best open cell to head for within reach, by breadth-first search, and the way there.
const way = goal => {
  const free = open(), start = {x: Math.round(at().x), z: Math.round(at().z)}, key = c => c.x + ',' + c.z
  const from = new Map([[key(start), undefined]]), queue = [start]
  let best = start, score = goal(start)
  for (let q = 0; q < queue.length && q < 3000; q++) {
    const c = queue[q], s = goal(c)
    if (s < score) { best = c; score = s }
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const next = {x: c.x + dx, z: c.z + dz}
      if (from.has(key(next)) || !free(next.x, next.z)) continue
      from.set(key(next), c); queue.push(next)
    }
  }
  const steps = []
  for (let c = best; c; c = from.get(key(c))) steps.push(c)
  return steps.reverse().slice(1, 40)
}
let sequence = 0, peakChunks = 0, peakTiles = 0, inputs = 0, crossings = 0, blinks = 0, late = 0, lastWindow = ''
const biomesMet = new Set()
const walkTo = c => {
  for (let i = 0; i < 20; i++) {
    const m = at(), dx = c.x - m.x, dz = c.z - m.z, d = Math.hypot(dx, dz)
    if (d < 0.12) return true
    const f = Math.min(1, d / 0.2)
    wait(50_000); inputs++
    call(ann, 'walkIntent', {sequence: ++sequence, mx: Math.round(dx / d * 1000 * f), mz: Math.round(dz / d * 1000 * f)})
    tick('alpha')
    // All of the view is there, and the middle keeps up, at every step.
    const v = viewOf(ann), shown = db.vista.identity.find(ann.sender)
    if (landOf(ann).length !== v.tiles) blinks++
    late = Math.max(late, Math.abs(at().x - shown.x), Math.abs(at().z - shown.z))
  }
  return false
}
const journey = (goal, done) => {
  for (let legs = 0; legs < 120; legs++) {
    for (const c of way(goal)) {
      assert.ok(walkTo(c), 'the walker keeps moving at ' + JSON.stringify(c))
      const land = survey.landAt(11, c.x, c.z)
      biomesMet.add(land.biome)
      peakChunks = Math.max(peakChunks, db.chunk.count()); peakTiles = Math.max(peakTiles, db.farLand.count())
      const win = Math.floor(c.x / size) + ',' + Math.floor(c.z / size)
      if (win !== lastWindow) { crossings++; lastWindow = win }
      if (done(land)) return land
    }
  }
  assert.fail('never got there, at ' + JSON.stringify(at()))
}
// Where to go, from the same land the server makes: the nearest deep water and snow.
const nearest = test => {
  let best
  for (let z = -600; z <= 600; z += 12) for (let x = -600; x <= 600; x += 12)
    if (test(survey.landAt(11, x, z)) && (!best || Math.hypot(x, z) < Math.hypot(best.x, best.z))) best = {x, z}
  return best
}
const deep = nearest(l => l.height < -3), snow = nearest(l => l.biome === 'snow')
const toward = to => c => Math.hypot(c.x - to.x, c.z - to.z)
const shore = journey(toward(deep), l => l.height < -0.75)
assert.ok(shore.height >= -WADE, 'nobody wades past ' + WADE)
for (let i = 0; i < 100; i++) {
  wait(50_000)
  const m = at(), dx = deep.x - m.x, dz = deep.z - m.z, d = Math.hypot(dx, dz)
  call(ann, 'walkIntent', {sequence: ++sequence, mx: Math.round(dx / d * 1000), mz: Math.round(dz / d * 1000)})
}
assert.ok(survey.landAt(11, Math.round(at().x), Math.round(at().z)).height >= -WADE, 'the sea stops them')
const top = journey(toward(snow), l => l.biome === 'snow')
assert.ok(top.height > 70)
for (const b of ['shallows', 'beach', 'grass', 'hills', 'rock', 'snow']) assert.ok(biomesMet.has(b), 'the way crosses ' + b)
assert.equal(blinks, 0, 'distant land never blinks out')
assert.ok(late < 40, 'the view keeps up with a walker, never more than 40 cells behind: ' + late)
assert.ok(peakChunks <= 18, 'two players hold at most two windows of chunks: ' + peakChunks)
settle()
const here = {x: at().x, z: at().z}, view = viewOf(ann)
assert.ok(view.cells === 512 && landOf(ann).length === view.tiles)
const held = landOf(ann).map(r => JSON.parse(r.payload))
assert.ok(held.some(t => t.x * farSize(t.level) <= here.x && here.x <= (t.x + 1) * farSize(t.level) && t.z * farSize(t.level) <= here.z && here.z <= (t.z + 1) * farSize(t.level) && t.level === 0))
// From up here the sea and the shore are both in view, though no chunk holds them.
const kindsFar = new Set(held.flatMap(t => [...t.land])), kindsNear = new Set([...db.chunk.iter()].filter(c => c.key.startsWith('alpha:' + Math.floor(here.x / size) + ':')).flatMap(c => [...JSON.parse(c.payload).land]))
assert.ok(kindsFar.has('0') && kindsFar.has('2') && kindsFar.has('7') && !kindsNear.has('0'))

// --- Another world, and nobody left ------------------------------------------------
const stale = [...db.chunk.iter()][0]
const again = survey.reconcile('alpha', 12, [{roomId: 'alpha', x: here.x | 0, z: here.z | 0}], [...db.chunk.iter()], 3)
assert.ok(again.remove.includes(stale.key) && again.add.every(c => JSON.parse(c.payload).seed === 12), 'chunks of another seed are made again')
call(bob, 'leave'); call(ann, 'leave')
assert.deepEqual([db.vista.count(), db.farLand.count(), db.farClock.count(), db.farNext.count(), db.chunk.count()], [0, 0, 0, 0, 0], 'an empty room keeps nothing')

// --- Four players far apart, the most a room holds -----------------------------------
// No two share a tile, so every view has to be made on its own. Two tiles a tick
// go round all four, also while two of them never stop needing more.
const four = ['c1', 'c2', 'c3', 'c4'].map(player)
four.forEach((who, i) => {
  call(who, 'joinRoom', {roomId: 'alpha', intent: i ? 'join' : 'host'})
  // Stand each 4000 cells from the last, then ask for the largest view from there.
  const e = db.explorer.identity.find(who.sender)
  db.explorer.identity.update({...e, x: i * 4000, z: 0})
  call(who, 'setViewDistance', {cells: 768})
})
const wants = who => { const v = db.vista.identity.find(who.sender); return farTiles(v.nextX, v.nextZ, v.nextCells + farReach).map(t => farKey('alpha', 11, t)) }
const madeFor = who => wants(who).filter(key => db.farLand.key.find(key)).length
assert.equal(new Set(four.flatMap(wants)).size, four.reduce((n, who) => n + wants(who).length, 0), 'four views with nothing in common')
const before = four.map(madeFor), start = db.farLand.count()
for (let t = 1; t <= 10; t++) {
  tick('alpha')
  const got = four.map((who, i) => madeFor(who) - before[i])
  assert.equal(db.farLand.count(), start + 2 * t, 'still two tiles a tick for the room')
  assert.ok(Math.max(...got) - Math.min(...got) <= 1, 'four players share the ticks evenly, after ' + t + ': ' + got)
  if (t === 2) assert.deepEqual(got, [1, 1, 1, 1], 'each has a tile within two ticks')
}
// The first two keep moving on to land nobody has made, and their lists never empty.
let waited = 0
for (; [2, 3].some(i => madeFor(four[i]) < wants(four[i]).length); waited++) {
  // A quarter of two tiles a tick each: twice as many ticks as one view has tiles.
  assert.ok(waited < 2 * farBudget.tiles, 'the other two views are finished all the same')
  if (waited % 10 === 0) for (const i of [0, 1]) {
    const e = db.explorer.identity.find(four[i].sender)
    db.explorer.identity.update({...e, z: e.z + 4000})
    call(four[i], 'setViewDistance', {cells: waited % 20 ? 768 : 640})
  }
  tick('alpha')
  assert.ok([0, 1].every(i => madeFor(four[i]) < wants(four[i]).length), 'the first two never catch up')
}
// Back where they joined: they were only stood elsewhere, their chunks never moved.
for (const who of four) db.explorer.identity.update({...db.explorer.identity.find(who.sender), x: 0, z: 0})
for (const who of four) call(who, 'leave')
assert.deepEqual([db.farLand.count(), db.farClock.count(), db.farNext.count()], [0, 0, 0])

fs.rmSync(out, {recursive: true, force: true})
console.log('PASS coast to summit: one sea and six kinds of ground on 5 seeds, seams, ' + matched + ' shared corners, ' +
  most + ' tiles at most; ' + inputs + ' walk inputs from ' + shore.height.toFixed(2) + ' to ' + top.height.toFixed(1) + ' over ' + crossings +
  ' chunk crossings, ' + peakChunks + ' chunks and ' + peakTiles + ' tiles at most')
