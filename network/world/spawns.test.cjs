// Seeded NPC spawns from the world pack's spawn lists (spawns.ts): the pack
// checks, weighted rolls, one owner per spawn point, the same NPCs whatever
// order chunks load in, and the server's npc rows and view with in-memory
// tables (test-module.cjs). Compiles the module's sources with the engine's
// sample data (or a game's, with the same options as stage.cjs); needs only
// TypeScript, no server build.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/spawns.test.cjs [--world F --catalog F --rules F]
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
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'spawns-'))
stage(out, options)
const program = ts.createProgram(['survey', 'walk', 'items', 'spawns', 'pack'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
const errors = ts.getPreEmitDiagnostics(program)
assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
program.emit()
const spawns = require(out + '/check/spawns.js')
const {compile} = require(out + '/check/pack.js')
const {catalog} = require(out + '/check/catalog.js')
const {world} = require(out + '/check/worlddata.js')
const known = id => catalog.definitions.some(d => d.id === id)
const solid = id => catalog.definitions.some(d => d.id === id && !d.shape && d.solidHeight > 0) // as survey.ts tells it
const shapeOf = id => { const d = catalog.definitions.find(d => d.id === id); return d?.shape ? {shape: d.shape, height: d.shape === 'block' ? d.height : 1, climb: d.climb, ledge: d.ledge, beam: d.beam, capRgb: d.capRgb} : undefined }
const clone = v => JSON.parse(JSON.stringify(v))

// --- Pack checks -----------------------------------------------------------
compile(world, known, shapeOf, solid)
// Some packs deliberately retire every static spawn point and leave NPCs to
// the autonomous towns. Verify zero static spawns, rather than requiring a
// decorative legacy structure solely to satisfy this fixture.
if (!Object.keys(world.spawnLists ?? {}).length) {
  assert.ok(world.structures.every(s => !(s.spawns ?? []).length), 'no points without spawn lists')
  const survey = require(out + '/check/survey.js')
  for (const roomId of survey.rooms) for (let i = 0; i < survey.seeds.length; i++) {
    const seed = survey.seedFor(roomId, i)
    for (let cx = -4; cx <= 4; cx++) for (let cz = -4; cz <= 4; cz++) {
      assert.deepEqual(survey.spawnsIn(roomId, seed, cx, cz), [], 'no retired static NPC spawns')
      const chunk = JSON.parse(survey.materialize(roomId, seed, cx, cz))
      const cleared = new Set(world.structures.filter(s => s.groundOnly).map(s => s.name))
      assert.ok(chunk.regions.every(r => !cleared.has(r.name)), 'no retired visible region')
    }
  }
  fs.rmSync(out, {recursive:true,force:true})
  console.log('PASS no static spawns or retired structure regions in this pack')
  process.exit(0)
}
const broken = (why, edit) => {
  const pack = clone(world)
  edit(pack)
  assert.throws(() => compile(pack, known, shapeOf, solid), RangeError, why)
}
const firstList = Object.keys(world.spawnLists)[0]
const withSpawns = world.structures.find(s => s.spawns?.length)
assert.ok(withSpawns, 'some structure should have spawn points')
broken('unknown stance', p => { p.spawnLists[firstList].entries[0].stance = 'grumpy' })
broken('zero weight', p => { p.spawnLists[firstList].entries[0].weight = 0 })
broken('fractional weight', p => { p.spawnLists[firstList].entries[0].weight = 1.5 })
broken('no entries', p => { p.spawnLists[firstList].entries = [] })
broken('bad creature name', p => { p.spawnLists[firstList].entries[0].creature = 'Has Spaces' })
broken('negative empty', p => { p.spawnLists[firstList].empty = -1 })
broken('missing list', p => { p.structures.find(s => s.name === withSpawns.name).spawns[0].list = 'nowhere' })
broken('outside radius', p => { const s = p.structures.find(s => s.name === withSpawns.name); s.spawns[0].x = s.radius + 1 })
broken('two points on one cell', p => { const s = p.structures.find(s => s.name === withSpawns.name); s.spawns.push(clone(s.spawns[0])) })
broken('spawnLists not an object', p => { p.spawnLists = [] })
compile({...clone(world), spawnLists: undefined, structures: clone(world.structures).map(s => ({...s, spawns: undefined}))}, known, shapeOf, solid)

// --- Weighted rolls --------------------------------------------------------
const list = {empty: 2, entries: [{creature: 'a', weight: 6, stance: 'hostile'}, {creature: 'b', weight: 2, stance: 'friendly'}]}
const counts = {a: 0, b: 0, none: 0}
for (let i = 0; i < 20000; i++)
  counts[spawns.pick(list, spawns.rollFor(7, {id: 3, x: i * 37 - 5000, z: (i * 101) % 977}, i % 5))?.creature ?? 'none']++
assert.ok(Math.abs(counts.a / 20000 - 0.6) < 0.02 && Math.abs(counts.b / 20000 - 0.2) < 0.02 &&
  Math.abs(counts.none / 20000 - 0.2) < 0.02, 'weights 6:2 with empty 2: ' + JSON.stringify(counts))
assert.equal(spawns.pick({entries: [{creature: 'only', weight: 1, stance: 'neutral'}]}, 0xffffffff).creature, 'only')
// A roll is keyed to the world seed, the instance and the point, nothing else.
const base = spawns.rollFor(1337, {id: 20, x: 12, z: -4}, 2)
assert.equal(spawns.rollFor(1337, {id: 20, x: 12, z: -4}, 2), base)
for (const other of [spawns.rollFor(2718, {id: 20, x: 12, z: -4}, 2), spawns.rollFor(1337, {id: 21, x: 12, z: -4}, 2),
  spawns.rollFor(1337, {id: 20, x: 13, z: -4}, 2), spawns.rollFor(1337, {id: 20, x: 12, z: -4}, 3)])
  assert.notEqual(other, base)

// --- Chunks: one owner per point, any load order ---------------------------
const survey = require(out + '/check/survey.js')
const size = survey.size
const grid = []
for (let cx = -4; cx <= 4; cx++) for (let cz = -4; cz <= 4; cz++) grid.push([cx, cz])
const shuffle = (items, seed) => {
  const a = items.slice()
  for (let i = a.length - 1; i > 0; i--) { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; const j = seed % (i + 1); [a[i], a[j]] = [a[j], a[i]] }
  return a
}
const bySeed = new Map()
let found = 0
const seen = new Set()
for (const roomId of survey.rooms) for (let index = 0; index < survey.seeds.length; index++) {
  const seed = survey.seedFor(roomId, index)
  if (bySeed.has(seed)) continue
  const first = new Map(grid.map(([cx, cz]) => [cx + ',' + cz, survey.spawnsIn(roomId, seed, cx, cz)]))
  for (const order of [grid.slice().reverse(), shuffle(grid, seed)]) {
    for (const [cx, cz] of order)
      assert.deepEqual(survey.spawnsIn(roomId, seed, cx, cz), first.get(cx + ',' + cz), 'same spawns in any load order')
  }
  const keys = new Set()
  for (const [chunk, list] of first) {
    const [cx, cz] = chunk.split(',').map(Number)
    const payload = JSON.parse(survey.materialize(roomId, seed, cx, cz))
    for (const s of list) {
      assert.ok(!keys.has(s.key), 'one owner per spawn point: ' + s.key)
      keys.add(s.key)
      assert.equal(Math.floor(s.x / size), cx); assert.equal(Math.floor(s.z / size), cz)
      assert.ok(spawns.stances.includes(s.stance))
      assert.ok(Number.isInteger(s.health) && s.health >= 1)
      assert.ok(!survey.blocked(JSON.stringify(payload), s.x, s.z), 'spawn on a solid tile')
      assert.ok(Math.max(Math.abs(s.x), Math.abs(s.z)) > (world.spawn?.clear ?? 4), 'spawn inside the start clearing')
      seen.add(s.stance)
    }
  }
  found += keys.size
  bySeed.set(seed, [...keys].sort().join())
}
assert.ok(found >= 10, 'the pack should spawn something within 4 chunks of the start (' + found + ')')
assert.equal(new Set(bySeed.values()).size, bySeed.size, 'different seeds give different spawns')

// Two players reach the same chunks by different routes: the server's rows
// (resident() over reconcile's deltas) end up the same.
function walkRoute(route) {
  let chunks = [], rows = []
  const seed = survey.seedFor('alpha', 0)
  for (const at of route) {
    const delta = survey.reconcile('alpha', seed, [{roomId: 'alpha', ...at}], chunks, 9)
    chunks = chunks.filter(c => !delta.remove.includes(c.key)).concat(delta.add)
    const step = spawns.resident(rows, delta.remove, delta.add.map(c => {
      const [, cx, cz] = c.key.split(':')
      return {key: c.key, spawns: survey.spawnsIn('alpha', seed, Number(cx), Number(cz))}
    }))
    rows = rows.filter(r => !step.remove.includes(r.key)).concat(step.add)
  }
  return {chunks: chunks.map(c => c.key).sort(), rows: rows.map(r => r.key + '@' + r.chunk).sort()}
}
const east = walkRoute([{x: 0, z: 0}, {x: 40, z: 0}, {x: 80, z: 0}, {x: 80, z: 40}, {x: 80, z: 80}])
const north = walkRoute([{x: 0, z: 0}, {x: 0, z: 40}, {x: 0, z: 80}, {x: 40, z: 80}, {x: 80, z: 80}])
const direct = walkRoute([{x: 80, z: 80}])
assert.deepEqual(east.chunks, direct.chunks)
assert.deepEqual(east, direct, 'route east then north')
assert.deepEqual(north, direct, 'route north then east')

// --- The server's npc rows and view ----------------------------------------
const {api, client, db} = require('./test-module.cjs')(out)
// Those of every chunk round anybody there: all at the origin, or at a town where the pack's towns keep scores.
const around = p => survey.windowFor({roomId: p.roomId, x: p.x, z: p.z})
const expected = (roomId, seed) => [...new Map([...db.player.iter()].filter(p => p.roomId === roomId).flatMap(around).map(c => [c.key, c])).values()]
  .flatMap(({key, cx, cz}) => survey.spawnsIn(roomId, seed, cx, cz).map(s => roomId + '/' + s.key + '@' + key)).sort()
const rowsOf = roomId => [...db.npc.iter()].filter(n => n.roomId === roomId).map(n => n.key + '@' + n.chunk).sort()
// Identities compare with isEqual and print as hex, as SpacetimeDB's do (a pack
// with roomItems hands out ground items, which are owned by identity hex).
const ids = {}, id = name => ids[name] ??= {name, isEqual(o) { return o === this }, toHexString() { return 'c0ffee' + name }}
const host = client(id('H')), guest = client(id('G')), other = client(id('O'))
api.joinRoom(host, {roomId: 'alpha', intent: 'host'})
assert.deepEqual(rowsOf('alpha'), expected('alpha', survey.seedFor('alpha', 0)))
api.joinRoom(guest, {roomId: 'alpha', intent: 'join'})
api.joinRoom(other, {roomId: 'beta', intent: 'host'})
assert.deepEqual(rowsOf('beta'), expected('beta', survey.seedFor('beta', 0)))
const view = p => api.npcsInMyRoom(p).map(n => n.key).sort()
assert.deepEqual(view(host), view(guest), 'everyone in a room sees the same NPCs')
assert.ok(view(host).every(k => k.startsWith('alpha/')) && view(other).every(k => k.startsWith('beta/')), 'rooms see only their own')
for (const n of api.npcsInMyRoom(host)) {
  assert.ok(spawns.stances.includes(n.stance) && n.creature && n.revision === 1 && n.health >= 1)
  assert.equal(n.key, 'alpha/' + n.spawn)
}
// The room moves to the next seed: the old NPCs go, the new world's come.
const before = rowsOf('alpha')
api.actionIntent(host, {sequence: 1, choice: 100})
const after = rowsOf('alpha')
assert.deepEqual(after, expected('alpha', survey.seedFor('alpha', 1)))
if (before.length || after.length) assert.notDeepEqual(after, before)
// Everyone leaves: chunks and NPCs go with them.
for (const p of [host, guest]) api.leave(p)
assert.deepEqual(rowsOf('alpha'), [])
assert.ok(rowsOf('beta').length === expected('beta', survey.seedFor('beta', 0)).length)

console.log('PASS spawn list checks, weighted rolls, ' + found + ' spawns over ' + bySeed.size +
  ' seeds with one owner each and the same in any load order, two routes agree, npc rows and view per room, world switch, leave (' +
  [...seen].sort().join('/') + ')')
