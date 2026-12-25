// Seeded climbable towers offline: the layout (tower.ts), the cubes a room
// streams for it (survey.ts) and the floor-aware walking over those cubes
// (walk.ts climb), with the same functions the server runs. A breadth-first
// search walks the real chunks from outside the tower, a cell at a time with
// whole walking ticks, and must reach the top storey up the stairs.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/tower.test.cjs [--world F --catalog F] [--cases OUT]
// Defaults to the tower fixture in network/world/fixtures. OUT, if given,
// receives climb cases over the streamed towers that the C# StaticVoidWalk
// must match exactly (tools/world/WalkParity.cs).
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')
const {stage} = require('./stage.cjs')

const args = process.argv.slice(2)
const options = {world: path.join(__dirname, 'fixtures/tower-world.json'),
  catalog: path.join(__dirname, 'fixtures/tower-tiles.json')}
for (let i = 0; i < args.length; i += 2) options[args[i].replace(/^--/, '')] = args[i + 1]
const casesOut = options.cases
delete options.cases
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tower-'))
stage(out, options)
const program = ts.createProgram(['survey', 'walk', 'tower', 'items'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
const errors = ts.getPreEmitDiagnostics(program)
assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
program.emit()
const survey = require(out + '/check/survey.js')
const walk = require(out + '/check/walk.js')
const {towerLayout, checkTower} = require(out + '/check/tower.js')
const {catalog} = require(out + '/check/catalog.js')
const {world} = require(out + '/check/worlddata.js')
const defs = new Map(catalog.definitions.map(d => [d.id, d]))
const shapeOf = id => { const d = defs.get(id); return d?.shape ? {shape: d.shape, height: d.shape === 'block' ? d.height : 1, climb: d.climb, ledge: d.ledge, beam: d.beam, capRgb: d.capRgb} : undefined }
const {climb, settle, reseat, cellOf, BODY} = walk
const size = survey.size
const def = world.structures.find(s => s.tower)
assert(def, 'the world data has a tower')
const set = world.tilesets[def.tower.tileset]
const {width, depth, storeys} = def.tower
const notes = []

// --- the layout alone ------------------------------------------------------
checkTower('fixture', set, width, depth, storeys, shapeOf)
const a = towerLayout(set, width, depth, storeys, 41, shapeOf)
assert(a, 'seed 41 lays out a tower')
assert.deepEqual(towerLayout(set, width, depth, storeys, 41, shapeOf), a, 'the same seed gives the same tower')
const plans = new Set()
for (let seed = 1; seed <= 12; seed++) {
  const t = towerLayout(set, width, depth, storeys, seed, shapeOf)
  assert(t, 'seed ' + seed + ' lays out a tower')
  assert.equal(t.stairs.length, storeys - 1)
  for (const c of t.cubes) assert(c.x >= 0 && c.x < t.width && c.z >= 0 && c.z < t.depth && c.y >= 0 && c.y < storeys * t.storeyHeight)
  plans.add(JSON.stringify(t.cubes))
}
assert(plans.size >= 11, 'different seeds give different mazes: ' + plans.size + ' of 12')
notes.push('layout (deterministic, ' + plans.size + ' of 12 seeds distinct)')
for (const n of [0, 9, 1.5]) assert.throws(() => checkTower('bad', set, width, depth, n, shapeOf), /storeys/)

// A small one: one storey, down to a single tile, from a tileset that needs no stairs.
const {stairs, ...low} = set
low.tiles = set.tiles.filter(t => t.name !== stairs.foot && t.name !== stairs.head).concat(
  {name: 'cell', sockets: [set.border, set.border, set.entrance, set.border], rows: ['######', '#....#', '#....#', '#....#', '#....#', '##..##']})
for (const [w, d] of [[1, 1], [1, 3], [3, 3]]) {
  checkTower('low', low, w, d, 1, shapeOf)
  const looks = new Set()
  for (let seed = 1; seed <= 12; seed++) {
    const t = towerLayout(low, w, d, 1, seed, shapeOf)
    assert(t && !t.stairs.length && t.storeys === 1, w + ' by ' + d + ' tiles, seed ' + seed)
    assert(t.cubes.every(c => c.y < set.storeyHeight), 'has one storey')
    looks.add(JSON.stringify(t.cubes))
  }
  if (w === 3) assert(looks.size >= 8, 'and not always the same: ' + looks.size + ' of 12')
}
checkTower('low', set, 1, 1, 1, shapeOf)
assert.throws(() => checkTower('bad', low, 3, 3, 2, shapeOf), /needs stairs/)
assert.throws(() => checkTower('bad', set, 1, 3, 2, shapeOf), /2\.\.8 tiles for more/)
notes.push('one storey, one tile')
assert.throws(() => checkTower('bad', {...set, floor: set.legend['#'].id}, width, depth, storeys, shapeOf), /floor/)

// Drawn as a stack of single blocks (tall), or as a last one with more of it below (under), a wall is the same wall.
{
  const wall = set.legend['#'].id, high = shapeOf(wall).height, one = 9001, of = id => id === one ? {shape: 'block', height: 1} : shapeOf(id)
  const cut = list => list.flatMap(c => c.id === wall ? Array.from({length: high}, (_, h) => ({...c, id: one, y: c.y + h, turns: 0})) : [c])
  const drawn = entry => ({...set, legend: {...set.legend, '#': entry}})
  for (const entry of [{id: one, tall: high}, {id: one, y: high - 1, under: one}]) {
    checkTower('stacked', drawn(entry), width, depth, storeys, of)
    for (const seed of [1, 2, 3]) assert.deepEqual(towerLayout(drawn(entry), width, depth, storeys, seed, of).cubes.map(c => c.id === one ? {...c, turns: 0} : c),
      cut(towerLayout(set, width, depth, storeys, seed, shapeOf).cubes), 'seed ' + seed + ' ' + JSON.stringify(entry))
  }
  assert.throws(() => checkTower('bad', drawn({id: one, tall: set.storeyHeight + 1}), width, depth, storeys, of), /taller than its storey/)
  assert.throws(() => checkTower('bad', drawn({id: one, y: 1, under: set.floor}), width, depth, storeys, of), /one cube tall under/)
}
notes.push('walls stacked of single blocks')

// Every storey has the same floor, the ground storey too: a slab on every cell
// that nothing stands on, and never two things at the foot of one cell.
for (let seed = 1; seed <= 12; seed++) {
  const t = towerLayout(set, width, depth, storeys, seed, shapeOf), foot = t.cubes.filter(c => c.y === 0)
  assert.equal(new Set(foot.map(c => c.x + ',' + c.z)).size, t.width * t.depth, 'seed ' + seed + ': no cell of the ground storey is bare')
  assert.equal(foot.length, t.width * t.depth, 'and none has two objects at its foot')
  assert(foot.some(c => c.id === set.floor) && foot.every(c => c.id === set.floor || shapeOf(c.id).shape !== 'floor'))
}
notes.push('ground floors')

// --- walking spans on their own ---------------------------------------------
// One cell with a ramp rising north from 0 to 1, and a ceiling.
const ramp = {lo: 0, hi: 1, ramp: {x: 0, z: 0, dx: 0, dz: 1}}
assert.equal(walk.topOf(ramp, 0, -0.5), 0); assert.equal(walk.topOf(ramp, 0, 0.5), 1); assert.equal(walk.topOf(ramp, 0, 0), 0.5)
const flat = (x, z) => ({base: 0, spans: x === 0 && z === 0 ? [ramp] : x === 0 && z === 1 ? [{lo: 0, hi: 1}] : []})
let p = {x: 0, z: -1, y: 0}
for (let i = 0; i < 12; i++) p = climb(p.x, p.z, p.y, 0, 1000, () => false, flat)
assert(cellOf(p.z) === 1 && p.y === 1, 'walks up a ramp onto the block behind it: ' + JSON.stringify(p))
p = {x: 0, z: -1, y: 0}
for (let i = 0; i < 12; i++) p = climb(p.x, p.z, p.y, 1000, 0, () => false, (x, z) => ({base: 0, spans: x === 1 ? [{lo: 0, hi: 1}] : []}))
assert(p.x < 0.71 && p.y === 0, 'a whole cube is a wall without stairs: ' + JSON.stringify(p))
p = {x: 0, z: 0, y: 0}
for (let i = 0; i < 12; i++) p = climb(p.x, p.z, p.y, 1000, 0, () => false, (x, z) => ({base: 0, spans: x === 1 ? [{lo: 1.5, hi: 1.5 + 1}] : []}))
assert(p.x < 0.71, 'no walking under a beam lower than the body: ' + JSON.stringify(p))
p = {x: 0, z: 0, y: 0}
for (let i = 0; i < 12; i++) p = climb(p.x, p.z, p.y, 1000, 0, () => false, (x, z) => ({base: 0, spans: x === 1 ? [{lo: BODY + 0.01, hi: 4}] : []}))
assert(cellOf(p.x) === 2, 'walks under a lintel the body clears: ' + JSON.stringify(p))
p = {x: 0, z: 0, y: 3}
const ledge = (x, z) => ({base: 0, spans: x <= 0 ? [{lo: 2.75, hi: 3}] : []})
for (let i = 0; i < 12; i++) p = climb(p.x, p.z, p.y, 1000, 0, () => false, ledge)
assert(p.x < 0.21 && p.y === 3, 'does not walk off a ledge: ' + JSON.stringify(p))
assert.equal(reseat(ledge, 2, 0, 3), 0, 'a stale height drops to the ground')
assert.equal(reseat(ledge, -2, 0, 3), 3)
assert.equal(settle(() => undefined, 0, 0, 3, 1, 0), 0, 'open terrain stands at 0')
notes.push('spans (ramp, wall, beam, lintel, ledge, reseat)')

// --- the streamed tower -----------------------------------------------------
function streamed(roomId, seed, from = survey) {
  const chunks = new Map()
  for (let cz = -2; cz <= 1; cz++) for (let cx = -2; cx <= 1; cx++)
    chunks.set(cx + ':' + cz, from.materialize(roomId, seed, cx, cz))
  const of = (x, z) => chunks.get(Math.floor(x / size) + ':' + Math.floor(z / size))
  const region = [...chunks.values()].flatMap(c => from.towersOf(c).regions)[0]
  assert(region, 'seed ' + seed + ' streams a tower')
  const columns = (x, z) => {
    const payload = of(x, z)
    if (!payload) return undefined
    const t = from.towersOf(payload)
    const r = t.regions.find(r => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ)
    return r ? {base: r.base, spans: t.spans.get(x + ',' + z) ?? []} : undefined
  }
  const solid = (x, z) => { const payload = of(x, z); return !payload || from.solidCells(payload).has(x + ',' + z) }
  return {chunks, region, columns, solid}
}

// Breadth-first over (cell, feet height) from every cell just outside the
// tower, moving to a neighbouring cell's centre with real ticks.
function search(w) {
  const {region, columns, solid} = w
  const states = new Map(), queue = []
  const add = (x, z, y, from) => {
    const k = x + ',' + z + ',' + y
    if (states.has(k)) return
    states.set(k, from); queue.push([x, z, y])
  }
  for (let x = region.minX - 1; x <= region.maxX + 1; x++) for (const z of [region.minZ - 1, region.maxZ + 1]) add(x, z, 0, null)
  for (let z = region.minZ; z <= region.maxZ; z++) for (const x of [region.minX - 1, region.maxX + 1]) add(x, z, 0, null)
  const top = region.base + (region.storeys - 1) * region.storeyHeight
  let reached = null, entered = false
  for (let head = 0; head < queue.length && !reached; head++) {
    const [x, z, y] = queue[head]
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const tx = x + dx, tz = z + dz
      if (tx < region.minX - 1 || tx > region.maxX + 1 || tz < region.minZ - 1 || tz > region.maxZ + 1) continue
      let q = {x, z, y}
      for (let i = 0; i < 8 && Math.abs(q.x - tx) + Math.abs(q.z - tz) > 0.15; i++)
        q = climb(q.x, q.z, q.y, dx * 1000, dz * 1000, solid, columns)
      if (cellOf(q.x) !== tx || cellOf(q.z) !== tz || Math.abs(q.x - tx) + Math.abs(q.z - tz) > 0.15) continue
      const ny = settle(columns, q.x, q.z, q.y, tx, tz)
      if (columns(tx, tz)) entered = true
      add(tx, tz, ny, x + ',' + z + ',' + y)
      if (ny >= top - 1e-9 && columns(tx, tz)) { reached = [tx, tz, ny]; break }
    }
  }
  return {reached, entered, top, states}
}

// Climb cases for the C# copy: the tower's columns and nearby solid cells,
// then the route found above walked tick by tick, and seeded wandering.
const cases = []
function record(w, found, seed) {
  const r = w.region, lines = ['case']
  for (let x = r.minX - 2; x <= r.maxX + 2; x++) for (let z = r.minZ - 2; z <= r.maxZ + 2; z++) {
    if (w.solid(x, z)) lines.push('b ' + x + ' ' + z)
    const c = w.columns(x, z)
    if (!c) continue
    lines.push('col ' + x + ' ' + z + ' ' + c.base)
    for (const s of c.spans) lines.push(s.ramp ? 'rp ' + x + ' ' + z + ' ' + s.lo + ' ' + s.hi + ' ' + s.ramp.x + ' ' + s.ramp.z + ' ' + s.ramp.dx + ' ' + s.ramp.dz
      : 'sp ' + x + ' ' + z + ' ' + s.lo + ' ' + s.hi)
  }
  const route = []
  for (let k = found.reached.join(','); k; k = found.states.get(k)) route.unshift(k.split(',').map(Number))
  let q = {x: route[0][0], z: route[0][1], y: route[0][2]}, ticks = 0
  lines.push('t ' + q.x + ' ' + q.z + ' ' + q.y)
  const tick = (mx, mz) => {
    q = climb(q.x, q.z, reseat(w.columns, q.x, q.z, q.y), mx, mz, w.solid, w.columns)
    lines.push('ti ' + mx + ' ' + mz + ' ' + q.x + ' ' + q.z + ' ' + q.y); ticks++
  }
  for (const [x, z] of route.slice(1))
    for (let i = 0; i < 8 && Math.abs(q.x - x) + Math.abs(q.z - z) > 0.15; i++)
      tick(Math.sign(x - q.x) * Math.min(1000, Math.round(Math.abs(x - q.x) / walk.STEP * 1000)),
           Math.sign(z - q.z) * Math.min(1000, Math.round(Math.abs(z - q.z) / walk.STEP * 1000)))
  assert(q.y >= found.top - 0.4, 'the recorded route climbs: ' + q.y)
  let rng = seed >>> 0 || 1
  const next = () => (rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0) / 4294967296
  for (const start of [0, 0.25, 0.5, 0.75, 1]) {
    const [x, z, y] = route[Math.min(route.length - 1, Math.floor(start * route.length))]
    q = {x, z, y}
    lines.push('t ' + x + ' ' + z + ' ' + y)
    for (let i = 0; i < 40; i++) {
      const mx = Math.round(next() * 2000 - 1000), mz = Math.round(next() * 2000 - 1000)
      for (let j = 0; j < 10; j++) tick(mx, mz)
    }
  }
  // Jumping and crouching over the same tower (walk.ts move).
  for (const start of [0, 0.5, 1]) {
    const [x, z, y] = route[Math.min(route.length - 1, Math.floor(start * route.length))]
    let m = {x, z, y, vy:0, crouch:false}
    lines.push('w ' + x + ' ' + z + ' ' + y + ' 0 0')
    for (let i = 0; i < 40; i++) {
      const mx = Math.round(next() * 2000 - 1000), mz = Math.round(next() * 2000 - 1000)
      const act = next() < 0.35 ? walk.JUMP : next() < 0.25 ? walk.DUCK : 0
      for (let j = 0; j < 8; j++) {
        const a = act === walk.DUCK || j === 0 ? act : 0
        m = walk.move(m, mx, mz, a, w.solid, w.columns)
        lines.push('mv ' + mx + ' ' + mz + ' ' + a + ' ' + m.x + ' ' + m.z + ' ' + m.y + ' ' + m.vy + ' ' + (m.crouch ? 1 : 0) + ' ' + (m.grip ?? 0)); ticks++
      }
    }
  }
  cases.push(lines.join('\n'))
  return ticks
}

const seen = new Set()
let alphaTop
for (const [roomId, seed, laid] of [['alpha', world.seeds[0]], ['alpha', world.seeds[1]], ['beta', 7], ['beta', 8, true]]) {
  // The last one lays its ground. Nobody has asked for that seed before, so
  // nothing of it was kept.
  const kept = set.ground
  if (laid) set.ground ??= set.floor
  const w = streamed(roomId, seed)
  const r = w.region
  assert.equal(r.storeys, storeys); assert.equal(r.storeyHeight, set.storeyHeight)
  // Same seed, same chunks: a second player streams the same layout.
  const again = streamed(roomId, seed)
  for (const [k, v] of w.chunks) assert.equal(again.chunks.get(k), v, 'chunk ' + k + ' is the same for a second reader')
  const cubes = [...w.chunks.values()].flatMap(c => JSON.parse(c).cubes ?? [])
  if (laid) {
    for (let z = r.minZ; z <= r.maxZ; z++) for (let x = r.minX; x <= r.maxX; x++) {
      const foot = cubes.filter(c => c.x === x && c.z === z && c.y === r.base)
      assert.equal(foot.length, 1, 'something lies on ' + x + ',' + z)
      if (foot[0].id !== set.ground) continue
      // Whoever stands there stands where they did on the bare ground.
      const {base, spans} = w.columns(x, z)
      const bare = {base, spans: spans.filter(s => s.hi > base)}
      assert.equal(bare.spans.length, spans.length - 1)
      assert.deepEqual(walk.floors({base, spans}, x, z), walk.floors(bare, x, z), 'the same floors at ' + x + ',' + z)
      assert.equal(settle(w.columns, x, z, base, x, z), settle(() => bare, x, z, base, x, z))
      assert(!w.solid(x, z), 'and it is no wall')
    }
    if (kept === undefined) delete set.ground
  }
  const keys = new Set(cubes.map(c => c.x + ',' + c.y + ',' + c.z))
  assert.equal(keys.size, cubes.length, 'one cube per cell')
  seen.add(JSON.stringify(cubes))
  const found = search(w)
  assert(found.entered, 'seed ' + seed + ': walks in through the entrance')
  assert(found.reached, 'seed ' + seed + ': walks from outside to the top storey (' + found.states.size + ' states)')
  // Every storey on the way: the path back from the top passes each floor.
  const floors = new Set()
  for (let k = found.reached.join(','); k; k = found.states.get(k)) {
    const [x, z, y] = k.split(',').map(Number)
    if (w.columns(x, z) && Number.isInteger(y - r.base) && (y - r.base) % r.storeyHeight === 0) floors.add((y - r.base) / r.storeyHeight)
  }
  assert.equal(floors.size, storeys, 'seed ' + seed + ': the route stands on every storey: ' + [...floors])
  // NPC placement: the cell reached at the top lists that floor among its floors.
  const [tx, tz, ty] = found.reached
  const at = survey.floorsAt(w.chunks.get(Math.floor(tx / size) + ':' + Math.floor(tz / size)), tx, tz)
  assert(at && at.includes(ty), 'floorsAt lists the top floor: ' + at)
  assert.equal(survey.floorsAt(w.chunks.get('0:0'), 0, 0), undefined, 'open terrain has no floors list')
  if (roomId === 'alpha' && seed === survey.seedFor('alpha', 0)) alphaTop = found.reached
  const ticks = casesOut ? record(w, found, seed) : 0
  notes.push(roomId + ' ' + seed + ' (' + cubes.length + ' cubes, top at ' + found.top + (ticks ? ', ' + ticks + ' parity ticks' : '') + ')')
}
assert.equal(seen.size, 4, 'a new seed changes the tower')

// --- small ones, many to a world -------------------------------------------
// Tents of one tile round a camp, streamed and walked into like the tower.
{
  const pack = {...world, tilesets: {low}, structures: [
    {id: 1, name: 'camp', root: true, radius: 10, landmark: {min: 20, max: 24}, flatten: true,
      children: [{structure: 'tent', x: -5, z: 0}, {structure: 'tent', x: 5, z: 0, turns: 1}]},
    {id: 2, name: 'tent', radius: 4, flatten: true, tower: {tileset: 'low', width: 1, depth: 1, storeys: 1}}]}
  const small = fs.mkdtempSync(path.join(os.tmpdir(), 'tower-low-')), file = path.join(small, 'world.json')
  fs.writeFileSync(file, JSON.stringify(pack))
  stage(small, {...options, world: file})
  ts.createProgram([small + '/src/survey.ts'], {skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: small + '/check'}).emit()
  const from = require(small + '/check/survey.js')
  for (const seed of world.seeds) {
    const w = streamed('alpha', seed, from), tents = new Map([...w.chunks.values()].flatMap(c => from.towersOf(c).regions).map(r => [r.minX + ',' + r.minZ, r]))
    assert.equal(tents.size, 2, 'seed ' + seed + ' has both tents')
    for (const region of tents.values()) {
      assert.equal(region.name, 'tent'); assert.equal(region.storeys, 1)
      assert(search({...w, region}).reached, 'seed ' + seed + ': walks into the tent')
    }
  }
  notes.push('tents of one tile round a camp')
}

// --- the world server: leaving upstairs and coming back -------------------
// The module's own reducers over in-memory tables (test-module.cjs). A player
// who disconnects on the top floor resumes on that floor, not at its foot; a
// fresh join and a new seed start on the ground.
{
  assert(alphaTop, 'room alpha streams its first seed above')
  const {api, client, db, rules} = require('./test-module.cjs')(out)
  const [tx, tz, ty] = alphaTop
  let clock = 1n
  const at = ctx => { ctx.timestamp.microsSinceUnixEpoch = (clock += 1_000_000n); return ctx }
  const mine = id => db.motion.identity.find(id)
  const host = client('H')
  api.joinRoom(at(host), {roomId: 'alpha', intent: 'host'})
  let a = client('A')
  api.joinRoom(at(a), {roomId: 'alpha', intent: 'join'})
  // Where walking up the stairs left this player (the search above).
  db.explorer.identity.update({...db.explorer.identity.find('A'), x: tx, z: tz})
  db.player.identity.update({...db.player.identity.find('A'), x: tx, z: tz})
  db.motion.identity.update({...mine('A'), x: tx, z: tz, y: ty})
  api.leave(a)
  a = client('A')
  api.joinRoom(at(a), {roomId: 'alpha', intent: 'resume'})
  assert.deepEqual([mine('A').x, mine('A').z, mine('A').y], [tx, tz, ty], 'a resume stands on the floor the player left')
  // A slow walking tick keeps that floor: the server's walk agrees.
  api.walkIntent(at(a), {sequence: 1, mx: 1, mz: 0})
  assert.equal(mine('A').y, ty, 'the next walking tick stays upstairs')
  // Someone already standing there at that height: the resume doesn't stack them.
  api.leave(a)
  const b = client('B')
  api.joinRoom(at(b), {roomId: 'alpha', intent: 'join'})
  for (const t of [db.explorer, db.player]) t.identity.update({...t.identity.find('B'), x: tx, z: tz})
  db.motion.identity.update({...mine('B'), x: tx, z: tz, y: ty})
  a = client('A')
  api.joinRoom(at(a), {roomId: 'alpha', intent: 'resume'})
  const moved = mine('A')
  assert.equal(moved.y, ty, 'a taken spot resumes on the same floor')
  assert.equal(Math.abs(moved.x - tx) + Math.abs(moved.z - tz), 1, 'on the next free cell of that floor')
  assert.deepEqual([db.player.identity.find('A').x, db.player.identity.find('A').z], [moved.x, moved.z])
  api.leave(a)
  api.leave(b)
  // A fresh join starts on the ground at the origin.
  a = client('A')
  api.joinRoom(at(a), {roomId: 'alpha', intent: 'join'})
  assert.equal(mine('A').y, 0, 'a fresh join starts on the ground')
  // A new seed: the room's saved places are dropped, so nothing comes back upstairs.
  db.motion.identity.update({...mine('A'), x: tx, z: tz, y: ty})
  api.leave(a)
  api.actionIntent(at(host), {sequence: db.player.identity.find('H').actionSeq + 1, choice: rules.worldChoice})
  a = client('A')
  assert.throws(() => api.joinRoom(at(a), {roomId: 'alpha', intent: 'resume'}), 'no resume into a changed world')
  notes.push('resume upstairs (same seed keeps the floor, a taken spot moves along it, fresh join and new seed start on the ground)')
}

// --- into a ramp from its side ----------------------------------------------
// A body beside a ramp has its edge over the ramp's cell already, so that cell alone doesn't stop it: neither its own
// steps nor anything it leans on may bring its middle in under the slope. On open ground, on a tower's floor and beside a stair, for all four turns.
{
  const {footing, topOf, RADIUS, STEP_UP, BODY: tall} = walk
  const up = ([dx, dz]) => ({x: 0, z: 0, dx, dz}), dirs = [[0, 1], [1, 0], [0, -1], [-1, 0]]
  const places = {
    'on open ground': (x, z, d) => x === 0 && z === 0 ? {base: 7, spans: [{lo: 7, hi: 8, ramp: up(d)}]} :
      x === d[0] && z === d[1] ? {base: 7, spans: [{lo: 7, hi: 8}]} : undefined,
    'on a floor': (x, z, d) => Math.max(Math.abs(x), Math.abs(z)) > 3 ? undefined : {base: 0, spans: x === 0 && z === 0 ? [{lo: 0, hi: 1, ramp: up(d)}] :
      x === d[0] && z === d[1] ? [{lo: 0, hi: 1}] : []},
    'beside a stair': (x, z, d) => {
      const on = x * d[0] + z * d[1], off = x * d[1] - z * d[0]
      if (Math.abs(off) > 1 || on < 0 || on > 3) return undefined
      return {base: 2, spans: off === 1 ? [] : on === 3 ? [{lo: 2, hi: 5}] : [...on ? [{lo: 2, hi: 2 + on}] : [], {lo: 2 + on, hi: 3 + on, ramp: {x, z, dx: d[0], dz: d[1]}}]}
    }
  }
  let rng = 11
  const next = () => (rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0) / 4294967296
  // Whether something fills the place of a body's shins at a point.
  const inside = (c, x, z, y) => !!c && c.spans.some(s => s.lo < y + tall && topOf(s, x, z) > y + STEP_UP)
  let walked = 0, climbed = 0, freed = 0
  for (const [name, place] of Object.entries(places)) for (const d of dirs) {
    const columns = (x, z) => place(x, z, d), lines = ['case']
    for (let x = -5; x <= 5; x++) for (let z = -5; z <= 5; z++) {
      const c = columns(x, z)
      if (!c) continue
      lines.push('col ' + x + ' ' + z + ' ' + c.base)
      for (const s of c.spans) lines.push(s.ramp ? 'rp ' + [x, z, s.lo, s.hi, s.ramp.x, s.ramp.z, s.ramp.dx, s.ramp.dz].join(' ') : 'sp ' + [x, z, s.lo, s.hi].join(' '))
    }
    const go = (p, ticks, turn) => {
      let a = next() * 7
      lines.push('t ' + p.x + ' ' + p.z + ' ' + p.y)
      for (let i = 0; i < ticks; i++) {
        if (next() < turn) a = next() * 7
        const mx = Math.round(Math.cos(a) * 1000), mz = Math.round(Math.sin(a) * 1000), from = p
        p = climb(p.x, p.z, reseat(columns, p.x, p.z, p.y), mx, mz, () => false, columns)
        lines.push('ti ' + mx + ' ' + mz + ' ' + p.x + ' ' + p.z + ' ' + p.y); walked++
        const c = columns(cellOf(p.x), cellOf(p.z))
        assert(!inside(c, p.x, p.z, p.y), name + ', uphill ' + d + ': walked in under the slope from ' + JSON.stringify([from, mx, mz, p]))
        if (c && c.spans.some(s => s.ramp) && p.y > c.base + 0.7) climbed++
      }
    }
    for (let run = 0; run < 400; run++) {
      const x = walk.quantize(next() * 6 - 3), z = walk.quantize(next() * 6 - 3), c = columns(cellOf(x), cellOf(z)), y = c ? reseat(columns, x, z, c.base) : 0
      // From where a body has room.
      const clear = [-RADIUS, 0, RADIUS].every(a => [-RADIUS, 0, RADIUS].every(b => {
        const o = columns(cellOf(x + a), cellOf(z + b))
        return !inside(o, x + a, z + b, c ? y : o ? o.base : 0)
      }))
      if (clear) go({x, z, y}, 40, 0.15)
    }
    // One that is in there from before comes out on the slope at once, and walks on.
    const c = columns(0, 0), x = 0.3 * d[0], z = 0.3 * d[1]
    assert(inside(c, x, z, c.base))
    const y = reseat(columns, x, z, c.base)
    assert.equal(y, walk.quantize(c.base + 0.8), name + ', uphill ' + d + ': out of the ramp onto its slope')
    assert.notEqual(footing(c, y, x, z).at, -2)
    go({x, z, y: c.base}, 40, 0.15); freed++
    cases.push(...lines)
  }
  assert(climbed > 500, 'and the ramps are walked up as before: ' + climbed)
  notes.push('ramps from the side (' + walked + ' ticks in 12 places, ' + climbed + ' of them high on a ramp, none under it; ' + freed + ' bodies out of one)')
}

if (casesOut) fs.writeFileSync(casesOut, cases.join('\n') + '\n')
console.log('PASS tower: ' + notes.join(', '))
