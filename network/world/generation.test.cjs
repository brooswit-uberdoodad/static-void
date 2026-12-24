// Seeded generation offline: the WFC solver, building layout, the world pack
// checks and the chunks a room streams. Compiles survey.ts with the engine's
// sample data (or a game's, with the same options as stage.cjs); needs only
// TypeScript, no server build.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/generation.test.cjs [--world F --catalog F]
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')
const {stage} = require('./stage.cjs')

const args = process.argv.slice(2)
const options = {}
for (let i = 0; i < args.length; i += 2) options[args[i].replace(/^--/, '')] = args[i + 1]
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'generation-'))
stage(out, options)
const program = ts.createProgram(['survey', 'wfc', 'building', 'pack'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
const errors = ts.getPreEmitDiagnostics(program)
assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
program.emit()
const survey = require(out + '/check/survey.js')
const {collapse, turnSockets} = require(out + '/check/wfc.js')
const {layout, checkTileset} = require(out + '/check/building.js')
const {compile} = require(out + '/check/pack.js')
const {catalog} = require(out + '/check/catalog.js')
const {world} = require(out + '/check/worlddata.js')
const slab = catalog.definitions.find(d => d.shape === 'floor')?.id ?? 987653 // the catalog's floor object, or one made up
const defs = new Map(catalog.definitions.map(d => [d.id, d]))
const known = id => defs.has(id) || id === slab
const solid = id => { const d = defs.get(id); return !!d && !d.shape && d.solidHeight > 0 } // as survey.ts tells it
const shapeOf = id => { const d = defs.get(id) ?? (id === slab ? {shape: 'floor'} : undefined); return d?.shape ? {shape: d.shape, height: d.shape === 'block' ? d.height : 1, climb: d.climb, ledge: d.ledge, beam: d.beam, capRgb: d.capRgb} : undefined }
const size = survey.size

// --- WFC solver ------------------------------------------------------------
assert.deepEqual(turnSockets(['n', 'e', 's', 'w'], 1), ['e', 's', 'w', 'n'])
assert.deepEqual(turnSockets(['n', 'e', 's', 'w'], 4), ['n', 'e', 's', 'w'])
const pipes = []
for (const [key, s] of [['end', ['o', 'x', 'x', 'x']], ['bar', ['o', 'x', 'o', 'x']], ['bend', ['o', 'o', 'x', 'x']], ['tee', ['o', 'o', 'o', 'x']]])
  for (let t = 0; t < 4; t++) pipes.push({key: key + t, weight: 1 + t, sockets: turnSockets(s, t), payload: key})
const problem = {tiles: pipes, width: 7, depth: 5, border: () => 'x'}
const solved = collapse(problem, 99)
assert.ok(solved, 'pipes must solve')
assert.deepEqual(collapse(problem, 99), solved, 'same seed, same grid')
const fits = (grid, w, d, border) => {
  for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) {
    const s = grid[z * w + x].sockets
    if (x + 1 < w) assert.equal(s[1], grid[z * w + x + 1].sockets[3])
    if (z + 1 < d) assert.equal(s[0], grid[(z + 1) * w + x].sockets[2])
    if (border) {
      if (z === d - 1) assert.equal(s[0], border(x, z, 0))
      if (x === w - 1) assert.equal(s[1], border(x, z, 1))
      if (z === 0) assert.equal(s[2], border(x, z, 2))
      if (x === 0) assert.equal(s[3], border(x, z, 3))
    }
  }
}
fits(solved.grid, 7, 5, problem.border)
const grids = new Set()
for (let seed = 0; seed < 20; seed++) grids.add(collapse(problem, seed).grid.map(t => t.key).join())
assert.ok(grids.size > 10, 'seeds should give different grids')
// No tile can sit on a border that must show 'o' on two opposite sides of a 1-wide strip of ends.
assert.equal(collapse({tiles: pipes.filter(t => t.key.startsWith('end')), width: 2, depth: 1, border: () => 'o'}, 1, 4), undefined)
let rejected = 0
assert.ok(collapse({...problem, accept: () => ++rejected > 2}, 5).attempt >= 2, 'accept can reject a grid')
assert.throws(() => collapse({tiles: pipes, width: 40, depth: 40}, 1), RangeError)

// --- Building layout -------------------------------------------------------
const foot = id => ({halfX: defs.get(id).halfX, halfZ: defs.get(id).halfZ, solid: defs.get(id).solidHeight > 0})
// Tower tilesets (storeyHeight) are laid out and walked by tower.test.cjs.
for (const [name, set] of Object.entries(world.tilesets)) {
  if (set.storeyHeight !== undefined) continue
  let made = 0
  for (let seed = 1; seed <= 30; seed++) {
    const lay = layout(set, 4, 4, seed, foot)
    if (!lay) continue
    made++
    assert.deepEqual(layout(set, 4, 4, seed, foot), lay)
    const cells = new Set()
    for (const c of lay.cells) {
      assert.ok(c.x >= 0 && c.x < lay.width && c.z >= 0 && c.z < lay.depth, name + ' cell outside')
      assert.ok(!cells.has(c.x + ',' + c.z), name + ' two objects on one cell')
      cells.add(c.x + ',' + c.z)
    }
    if (set.entrance && set.connected) {
      // The doorway: an open cell on the south row that a walker outside can step into.
      const solid = new Set()
      for (const c of lay.cells) {
        const f = foot(c.id)
        if (!f.solid) continue
        const hx = c.turns & 1 ? f.halfZ : f.halfX, hz = c.turns & 1 ? f.halfX : f.halfZ
        for (let z = c.z - hz; z <= c.z + hz; z++) for (let x = c.x - hx; x <= c.x + hx; x++) solid.add(x + ',' + z)
      }
      const doors = []
      for (let x = 0; x < lay.width; x++) if (!solid.has(x + ',0')) doors.push(x)
      assert.ok(doors.length > 0, name + ' needs a doorway')
      const seen = new Set(doors.map(x => x + ',0')), queue = doors.map(x => [x, 0])
      while (queue.length) {
        const [x, z] = queue.pop()
        for (const [dx, dz] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
          const k = (x + dx) + ',' + (z + dz)
          if (x + dx < 0 || z + dz < 0 || x + dx >= lay.width || z + dz >= lay.depth || solid.has(k) || seen.has(k)) continue
          seen.add(k); queue.push([x + dx, z + dz])
        }
      }
      assert.equal(seen.size + solid.size, lay.width * lay.depth, name + ' has a sealed room (seed ' + seed + ')')
    }
  }
  assert.ok(made >= 25, name + ' failed to lay out too often: ' + made + '/30')
  // A floor is no tile of the layout: the same building with and without it.
  const {floor, ...bare} = set
  assert.throws(() => checkTileset(name, {...set, floor: 987654}, known), /floor uses unknown object/)
  for (let seed = 1; seed <= 30; seed++)
    assert.deepEqual(layout({...bare, floor: slab}, 4, 4, seed, foot), layout(bare, 4, 4, seed, foot), name + ' builds the same with a floor')
}

// --- World pack checks -----------------------------------------------------
const bad = change => { const p = JSON.parse(JSON.stringify(world)); change(p); return () => compile(p, known, shapeOf, solid) }
assert.doesNotThrow(bad(() => {}))
assert.throws(bad(p => { p.format = 2 }), /format/)
assert.throws(bad(p => { p.seeds = [] }), /seeds/)
assert.throws(bad(p => { p.structures.push({...p.structures[0]}) }), /unique/)
assert.throws(bad(p => { p.structures[0].children = [{structure: 'nowhere', x: 0, z: 0}] }), /missing child/)
assert.throws(bad(p => { p.structures.find(s => s.object !== undefined).object = 987654 }), /unknown object/)
assert.throws(bad(p => { p.structures.find(s => s.object !== undefined).groundOnly = 'reserve' }), /groundOnly cannot contain geometry/)
assert.throws(bad(p => { p.structures.push({id:987654,name:'unlevelled-clearance',root:false,radius:1,groundOnly:'cell'}) }), /groundOnly raw\/cell must flatten/)
const built = world.structures.find(s => s.build)
if (built) {
  const lay = (floor, change = () => {}) => bad(p => { p.tilesets[built.build.tileset].floor = floor; change(p) })
  const reach = Math.floor(Math.max(built.build.width, built.build.depth) * world.tilesets[built.build.tileset].tileSize / 2)
  const roomy = p => { for (const s of p.structures) if (s.build) { s.flatten = true; s.radius = Math.max(s.radius, reach + 1); delete s.landmark } }
  assert.doesNotThrow(lay(slab, roomy))
  assert.throws(lay(slab, p => { roomy(p); p.structures.find(s => s.name === built.name).radius = reach }), /on a slope/)
  assert.throws(lay(catalog.definitions.find(d => !d.shape).id), /no floor object/)
  assert.throws(lay(slab, p => { for (const s of p.structures) if (s.build) delete s.flatten }), /must flatten: a laid floor/)
  assert.throws(bad(p => { p.structures.find(s => s.name === built.name).radius = 1 }), /smaller than its building/)
  assert.throws(bad(p => { p.structures.find(s => s.name === built.name).build.tileset = 'nowhere' }), /missing tileset/)
}
const landmarkDef = world.structures.find(s => s.landmark && !s.groundOnly)
if (landmarkDef) assert.throws(bad(p => { p.structures.find(s => s.name === landmarkDef.name).landmark = {min: 1, max: 2} }), /spawn clearing/)

// --- Streamed chunks -------------------------------------------------------
const chunk = (room, seed, cx, cz) => JSON.parse(survey.materialize(room, seed, cx, cz))
// Each as the world it makes: one whose towns take the land as they find it (pack.ts natural) isn't its bare number.
const seeds = survey.seeds.map(s => survey.seedAs(s, !!world.towns?.natural?.seeds.includes(s)))
assert.ok(seeds.length >= 2, 'a world pack needs a second seed to switch to')
assert.equal(survey.seedFor('alpha', 0), seeds[0])
assert.equal(survey.seedFor('alpha', seeds.length), seeds[0])
assert.throws(() => survey.seedFor('nowhere', 0))
assert.equal(survey.materialize('alpha', seeds[0], 2, -3), survey.materialize('alpha', seeds[0], 2, -3), 'same seed, same chunk')
assert.equal(survey.materialize('alpha', seeds[0], 0, 0).replace('"roomId":"alpha"', ''),
  survey.materialize('beta', seeds[0], 0, 0).replace('"roomId":"beta"', ''), 'the seed, not the room, decides the world')
const fingerprint = seed => {
  const rows = []
  for (let cz = -1; cz <= 1; cz++) for (let cx = -1; cx <= 1; cx++) { const c = chunk('alpha', seed, cx, cz); rows.push(c.heights, c.tiles, c.cubes ?? []) }
  return JSON.stringify(rows)
}
const prints = new Set(seeds.map(fingerprint))
// Where the pack's towns.ashore takes a town out of the sea, told by the same
// pack without it: every chunk of such a seed says so, and on any other seed
// each is to the letter what it is without.
const relocated = new Set()
if (world.towns?.ashore) {
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'generation-bare-')), {ashore, ...towns} = world.towns
  fs.writeFileSync(bare + '/World.json', JSON.stringify({...world, towns}))
  stage(bare, {...options, world: bare + '/World.json'})
  ts.createProgram([bare + '/src/survey.ts'],
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: bare + '/check'}).emit()
  const without = require(bare + '/check/survey.js'), sites = s => JSON.stringify(s.slice(0, 2).map(t => [t.site.x, t.site.z]))
  for (const seed of seeds) {
    if (sites(survey.townsOf(seed)) !== sites(without.townsOf(seed))) { relocated.add(seed); continue }
    for (const at of [{x: 0, z: 0}, ...survey.townsOf(seed).map(t => t.site)]) {
      const cx = Math.floor(at.x / size), cz = Math.floor(at.z / size)
      assert.equal(survey.materialize('alpha', seed, cx, cz), without.materialize('alpha', seed, cx, cz), 'towns.ashore changes nothing on seed ' + seed)
    }
  }
  fs.rmSync(bare, {recursive: true, force: true})
}
assert.equal(prints.size, seeds.length, 'every seed gives a different spawn area')

const regionsSeen = new Map()
let floors = 0
for (const seed of seeds) {
  const window = new Map()
  for (let cz = -2; cz <= 2; cz++) for (let cx = -2; cx <= 2; cx++) window.set(cx + ':' + cz, chunk('alpha', seed, cx, cz))
  let wfc = 0, towers = 0
  for (const [key, c] of window) {
    // cubes only where a tower stands, a sea and biomes only on a coast seed
    // (land.ts), and how steep ground may be or how many towns stand on it only
    // where the pack says so, the towns from the third on, that the land under
    // them is as it was found only where it is, and that one was taken
    // out of the sea only where it was, so other worlds keep their payloads.
    const coast = Number.isFinite(survey.landAt(seed, 0, 0).sea)
    assert.deepEqual(Object.keys(c), ['format', 'catalog', 'roomId', 'seed',
      ...(world.terrain.steep === undefined ? [] : ['steep']),
      ...((world.towns?.towns.length ?? 0) > 2 ? ['towns'] : []), ...(survey.isNatural(seed) ? ['natural'] : []), ...(relocated.has(seed) ? ['ashore'] : []), ...(world.structures.some(s => s.groundOnly) ? ['clearings'] : []), 'cx', 'cz', 'heights', 'tiles', 'regions',
      ...(c.cubes ? ['cubes'] : []), ...(coast ? ['sea', 'land'] : [])])
    if (world.structures.some(s => s.groundOnly)) assert.match(c.clearings, /^[a-z0-9]+$/, 'retired placement stamp');
    if (coast) assert.ok(c.land.length === c.heights.length && /^[0-7]+$/.test(c.land), 'a biome for every corner of ' + key)
    if (c.cubes) assert.ok(c.cubes.length > 0 && c.cubes.every(q => Math.floor(q.x / size) === c.cx && Math.floor(q.z / size) === c.cz &&
      (defs.get(q.id).shape === 'floor' || !c.tiles.some(t => t.x === q.x && t.z === q.z))), 'cubes inside their chunk and off flat tiles ' + key)
    assert.equal(c.seed, survey.numberOf(seed))
    if ('towns' in c) assert.equal(c.towns, world.towns.towns.length)
    if ('ashore' in c) assert.equal(c.ashore, world.towns.ashore)
    assert.equal(c.heights.length, (size + 1) * (size + 1))
    const cells = new Set()
    for (const t of c.tiles) {
      assert.ok(Math.floor(t.x / size) === c.cx && Math.floor(t.z / size) === c.cz, 'tile outside its chunk ' + key)
      assert.ok(defs.has(t.id))
      assert.ok(!cells.has(t.x + ',' + t.z), 'two tiles on one cell in ' + key)
      cells.add(t.x + ',' + t.z)
    }
    // Shared vertex edges match the neighbour exactly.
    const east = window.get((c.cx + 1) + ':' + c.cz), north = window.get(c.cx + ':' + (c.cz + 1))
    for (let i = 0; i <= size; i++) {
      if (east) assert.equal(c.heights[i * (size + 1) + size], east.heights[i * (size + 1)], 'east seam ' + key)
      if (north) assert.equal(c.heights[size * (size + 1) + i], north.heights[i], 'north seam ' + key)
    }
    for (const r of c.regions) {
      assert.ok(r.maxX >= c.cx * size && r.minX < (c.cx + 1) * size && r.maxZ >= c.cz * size && r.minZ < (c.cz + 1) * size)
      const k = seed + ':' + r.name + ':' + r.minX + ':' + r.minZ
      if (regionsSeen.has(k)) assert.deepEqual(regionsSeen.get(k), r, 'a region reads the same in every chunk')
      regionsSeen.set(k, r)
      // A floor lies under all of its building, its top level with the ground
      // around it, and nobody stands higher or lower for it.
      const set = world.tilesets[world.structures.find(s => s.name === r.name)?.build?.tileset]
      if (r.kind === 'wfc' && set?.floor !== undefined) {
        const slabs = new Map(c.cubes.filter(q => q.id === set.floor).map(q => [q.x + ',' + q.z, q.y]))
        const level = new Set()
        for (let z = Math.max(r.minZ - 1, c.cz * size); z <= Math.min(r.maxZ + 1, (c.cz + 1) * size); z++)
          for (let x = Math.max(r.minX - 1, c.cx * size); x <= Math.min(r.maxX + 1, (c.cx + 1) * size); x++) {
            level.add(c.heights[(z - c.cz * size) * (size + 1) + x - c.cx * size])
            const inside = x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ && x < (c.cx + 1) * size && z < (c.cz + 1) * size
            if (inside) assert.equal(slabs.get(x + ',' + z), c.heights[(z - c.cz * size) * (size + 1) + x - c.cx * size], r.name + ' has no floor at ' + x + ',' + z)
          }
        assert.ok(level.size <= 1, r.name + ' lies on ground of ' + level.size + ' heights')
        floors++
      }
      if (r.kind === 'wfc') wfc++
      if (r.kind === 'tower') towers++
    }
  }
  // Players start at the origin: the spawn clearing keeps it open.
  const home = window.get('0:0')
  for (const [x, z] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const at = window.get(Math.floor(x / size) + ':' + Math.floor(z / size))
    assert.ok(!survey.blocked(JSON.stringify(at), x, z), 'spawn blocked for seed ' + seed)
  }
  assert.ok(home)
  if (landmarkDef) {
    assert.ok(wfc + towers > 0, 'seed ' + seed + ' has no WFC building or tower near spawn')
    const lm = [...window.values()].flatMap(c => c.regions).find(r => r.name === landmarkDef.name)
    assert.ok(lm, 'seed ' + seed + ' lacks the ' + landmarkDef.name + ' landmark')
    const reach = Math.max(Math.abs(lm.minX), Math.abs(lm.maxX), Math.abs(lm.minZ), Math.abs(lm.maxZ))
    assert.ok(reach < 2 * size, 'landmark outside the window a player sees from spawn')
  }
}
if (world.structures.some(s => s.build && world.tilesets[s.build.tileset].floor !== undefined)) assert.ok(floors > 0, 'no building with a floor near spawn')
// The chunk loader stays within its budgets.
const t0 = process.hrtime.bigint()
for (let cz = 4; cz < 7; cz++) for (let cx = 4; cx < 7; cx++) survey.materialize('alpha', seeds[1], cx, cz)
const ms = Number(process.hrtime.bigint() - t0) / 1e6
assert.ok(ms < 2000, 'nine chunks took ' + ms + ' ms')
const {remove, add} = survey.reconcile('alpha', seeds[0], [{roomId: 'alpha', x: 0, z: 0}], [], survey.joinBudget)
assert.equal(remove.length, 0)
assert.equal(add.length, 9)
assert.ok(add.every(c => JSON.parse(c.payload).seed === survey.numberOf(seeds[0])))
console.log('PASS WFC solver, ' + Object.keys(world.tilesets).length + ' tileset(s) connected, pack checks, ' +
  seeds.length + ' seeds distinct, seams, spawn clear, landmark near spawn (' + ms.toFixed(0) + ' ms for 9 chunks)' +
  (world.towns?.ashore ? `, a town taken out of the sea on ${relocated.size}` : ''))
