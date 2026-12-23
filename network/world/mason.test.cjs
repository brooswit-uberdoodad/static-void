// Town structures offline: the route-first generator (mason.ts) and finding a
// way through what it builds (nav.ts), with the functions the server runs. The
// walks at the end are real: walk.ts moves a body one tick at a time on the
// input nav.ts steers with, from the door to every destination and back, up
// each kind of stair and ladder. No position is ever set by the test.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/mason.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')
const {stage} = require('./stage.cjs')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'mason-'))
stage(out)
const program = ts.createProgram(['mason', 'nav', 'walk'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, noUnusedLocals: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
const errors = ts.getPreEmitDiagnostics(program)
assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
program.emit()
const {blueprint, checkMason, checkStructure, columnsOf} = require(out + '/check/mason.js')
const {findPath, flood, reachable, steer} = require(out + '/check/nav.js')
const {move, BODY, STEP} = require(out + '/check/walk.js')

const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/town-structures.json'), 'utf8'))
const set = data.tilesets.town, plans = data.structures
const objects = new Map(data.objects.map(o => [o.id, o]))
const shapeOf = id => { const o = objects.get(id); return o && {shape: o.shape, height: o.height ?? 1, climb: o.climb} }
const notes = []

checkMason('town', set, id => objects.has(id), shapeOf)
for (const [name, plan] of Object.entries(plans)) checkStructure(name, plan, data.tilesets)

// --- layouts ---------------------------------------------------------------
const seeds = [1, 2, 3, 4, 5, 6, 7, 8]
const made = {}
let locked = 0
for (const [name, plan] of Object.entries(plans)) {
  made[name] = seeds.map(seed => {
    const b = blueprint(set, plan, seed, shapeOf)
    assert(b, name + ' ' + seed + ' gives a blueprint')
    // One block to a place, all of them inside the footprint. A floor lies
    // under whatever stands on it, so it has a place of its own.
    const places = new Set(b.cubes.map(c => [c.x, c.y, c.z, shapeOf(c.id).shape === 'floor'].join()))
    assert.equal(places.size, b.cubes.length, name + ' ' + seed + ' puts one block in each place')
    // Every storey's floor is the same slab, the ground's too: under all of it.
    assert.equal(b.cubes.filter(c => c.id === set.floor && c.y === 0).length, b.width * b.depth, name + ' ' + seed + ' has a floor on the ground')
    for (const c of b.cubes) assert(c.x >= 0 && c.x < b.width && c.z >= 0 && c.z < b.depth && c.y >= 0 && c.y <= b.height)
    // Every destination it was asked for is there.
    for (const o of plan.openings) assert(b.spots.some(s => s.name === o.name), name + ' has its ' + o.name)
    for (const r of plan.levels.flatMap(l => l.rooms ?? [])) assert(b.spots.some(s => s.name === r), name + ' has its ' + r)
    assert.equal(b.ways.length, plan.climb === false ? 0 : plan.levels.length - 1, name + ' joins every level')
    // The routes were locked first, and what stands there now leaves them clear:
    // two cells wide and a body high through every side a route crosses. (A
    // connector's own steps are its tile's business; they are walked below.)
    const columns = columnsOf(b.cubes, b.width, b.depth, shapeOf), n = set.tileSize, m = n / 2
    const steps = new Set(set.links.flatMap(l => [l.foot, l.head]))
    for (const l of b.locks) if (!steps.has(l.key.split('~')[0])) for (const s of l.route) for (const lane of [m - 1, m]) {
      const x = l.tx * n + (s === 1 ? n - 1 : s === 3 ? 0 : lane), z = l.tz * n + (s === 0 ? n - 1 : s === 2 ? 0 : lane)
      const floor = l.level * set.storeyHeight
      assert(!columns(x, z).spans.some(p => p.hi > floor + 0.5 && p.lo < floor + BODY && !p.ramp),
        name + ' ' + seed + ' blocks its route at ' + [x, z, 'level', l.level])
      locked++
    }
    return b
  })
  assert.deepEqual(blueprint(set, plan, 1, shapeOf), made[name][0], 'the same seed gives the same ' + name)
}
for (const name of ['hall', 'barracks', 'farm', 'gate', 'bastion']) {
  const layouts = new Set(made[name].map(b => JSON.stringify(b.cubes)))
  // The small ones have few enough layouts that two of eight may come out alike.
  assert(layouts.size >= (name === 'hall' || name === 'barracks' ? seeds.length : seeds.length - 2), 'seeds give different ' + name + 's: ' + layouts.size)
}
// It is the destinations that vary, not only the filling between them.
const moved = pick => new Set(made.hall.map(b => JSON.stringify(pick(b)))).size
assert(moved(b => b.spots[0]) > 1 && moved(b => b.spots.slice(1)) > 4 && moved(b => b.ways) > 4, 'doors, rooms and landings move with the seed')
const kinds = name => new Set(made[name].flatMap(b => b.ways.map(w => w.kind)))
assert.deepEqual([...kinds('gate'), ...kinds('bastion')].filter((k, i, a) => a.indexOf(k) === i).sort(), ['ladder', 'spiral', 'stairs'],
  'the wall walks are reached by ladders, stairs and spirals')
notes.push('layouts (7 structures, ' + seeds.length + ' seeds, ' + locked + ' locked lanes kept clear)')

// Too small for what it must hold: refused after a bounded number of rolls, not forced.
assert.equal(blueprint(set, {...plans.farm, width: 1, depth: 1}, 1, shapeOf), undefined, 'no room for the granary, no farm')
assert.throws(() => checkStructure('bad', {...plans.farm, openings: []}, data.tilesets), /front door/)
assert.throws(() => checkMason('bad', {...set, tiles: set.tiles.map(t => t.name === 'pillars' ? {...t, rows: ['..PP..', ...t.rows.slice(1)]} : t)},
  id => objects.has(id), shapeOf), /in the way|open side/)

// --- places to work at ------------------------------------------------------
{
  const at = {council: ['desk', 'post', 'post'], stores: ['desk'], chamber: ['desk', 'desk'], armory: ['drill', 'drill', 'drill'], granary: ['bench', 'post']}, cells = [[2, 4], [2, 3], [3, 2]]
  const given = of => ({...set, tiles: set.tiles.map(t => at[t.room] ? {...t, stations: of(t)} : t)}), usual = t => at[t.room].map((kind, i) => ({kind, x: cells[i][0], z: cells[i][1]}))
  const rooms = given(usual), ok = s => checkMason('bad', s, id => objects.has(id), shapeOf)
  ok(rooms)
  let count = 0
  for (const name of ['hall', 'barracks', 'farm']) for (const [i, seed] of seeds.entries()) {
    const {stations, ...b} = blueprint(rooms, plans[name], seed, shapeOf), {stations: none, ...was} = made[name][i]
    assert.deepEqual(none, []); assert.deepEqual({...b, spots: b.spots.map(s => s.name)}, {...was, spots: was.spots.map(s => s.name)}, 'a seed lays out ' + name + ' as it did without')
    // Every room it has brings its own, each on a cell to itself, and all of them can be walked to with somebody at every other.
    assert.equal(stations.length, b.spots.reduce((n, s) => n + (at[s.name]?.length ?? 0), 0))
    const cell = s => [s.x, s.z, s.y].join(), taken = new Set(stations.map(cell)), columns = columnsOf(b.cubes, b.width, b.depth, shapeOf)
    assert.equal(taken.size, stations.length)
    for (const s of stations) {
      assert.ok(!b.spots.some(o => cell(o) === cell(s)), 'nobody works in the middle of a room')
      const others = new Set(stations.filter(o => o !== s).map(cell))
      const full = (x, z) => { const c = columns(x, z), here = stations.filter(o => o.x === x && o.z === z && others.has(cell(o))); return here.length ? {...c, spans: [...c.spans, ...here.map(o => ({lo: o.y, hi: o.y + BODY}))]} : c }
      const by = findPath({columns: full, solid: () => false}, b.spots[0], [s], {inside: (x, z) => x >= -3 && z >= -3 && x <= 30 && z <= 30, hands: true})
      assert.ok(by && by.at(-1).x === s.x && by.at(-1).z === s.z, name + ' ' + seed + ': a way to the ' + s.name + ' at ' + cell(s)); count++
    }
  }
  const bad = (stations, why) => assert.throws(() => ok(given(t => t.room === 'council' ? stations : usual(t))), why)
  bad([{kind: 'Desk', x: 2, z: 3}], /small letters/); bad([{kind: 'desk', x: 0, z: 3}], /off its sides/); bad([{kind: 'desk', x: 1, z: 3}], /something on it/)
  bad([{kind: 'desk', x: 3, z: 3}], /in the middle/); bad([{kind: 'desk', x: 2, z: 3}, {kind: 'post', x: 2, z: 3}], /two stations/); bad([{kind: 'desk', x: 2, z: 4}, {kind: 'desk', x: 3, z: 4}], /no way through/); bad([{kind: 'desk', x: 2, z: 2}, {kind: 'desk', x: 2, z: 3}, {kind: 'desk', x: 3, z: 2}], /past the others/)
  notes.push('places to work at (' + count + ' reached past all the others)')
}

// --- walks -----------------------------------------------------------------
const open = () => false
function go(columns, from, to, hands = true) {
  const inside = (x, z) => x >= -3 && z >= -3 && x <= 30 && z <= 30
  const path = findPath({columns, solid: open}, from, [to], {inside, hands})
  if (!path) return undefined
  let w = {x: from.x, z: from.z, y: from.y, vy: 0, crouch: false, grip: 0}, at = 0
  for (let tick = 0; tick < path.length * 12 + 400; tick++) {
    const s = steer(w, path, at)
    at = s.at
    if (at >= path.length) return {path, w, tick}
    const next = move(w, s.mx, s.mz, s.act, open, columns, true)
    assert(Math.hypot(next.x - w.x, next.z - w.z) <= STEP + 0.01, 'no tick outruns a player')
    w = next
  }
  assert.fail('stuck on the way to ' + JSON.stringify(to) + ' at ' + JSON.stringify(w))
}
const took = {}
let walks = 0, ticks = 0
for (const [name, plan] of Object.entries(plans)) for (const [i, b] of made[name].entries()) {
  const columns = columnsOf(b.cubes, b.width, b.depth, shapeOf), door = b.spots[0]
  for (const spot of [...b.spots.slice(1), ...b.ways.map(w => w.to)]) {
    if (plan.climb === false && spot.y > 0) continue // reached from the neighbour it joins
    const there = go(columns, door, spot)
    assert(there, name + ' ' + seeds[i] + ': a way to ' + spot.name)
    assert(Math.abs(there.w.y - spot.y) < 0.6, 'it ends on that floor')
    const back = go(columns, {x: spot.x, z: spot.z, y: there.w.y}, door)
    assert(back && Math.abs(back.w.y - door.y) < 0.6, name + ' ' + seeds[i] + ': and out again from ' + spot.name)
    walks += 2; ticks += there.tick + back.tick
    if (spot.y > 0) for (const w of b.ways) took[w.kind] = (took[w.kind] ?? 0) + 1
  }
}
assert.deepEqual(Object.keys(took).sort(), ['ladder', 'spiral', 'stairs'], 'each kind of way up was really climbed')
notes.push('walks (' + walks + ' there and back, ' + ticks + ' ticks of walk.ts, up ' + Object.entries(took).map(([k, n]) => n + ' ' + k).join(', ') + ')')

// A ladder needs hands: without them that wall walk is out of reach.
const ladder = made.gate.concat(made.bastion).find(b => b.ways[0].kind === 'ladder')
const rungs = columnsOf(ladder.cubes, ladder.width, ladder.depth, shapeOf)
assert.equal(go(rungs, ladder.spots[0], ladder.ways[0].to, false), undefined, 'full hands climb no ladder')

// Walls brick by brick: a way shut by one more block is looked for elsewhere,
// and found again through a breach.
{
  const b = made.farm[0], door = b.spots[0], room = b.spots[1], extra = []
  const columns = () => columnsOf([...b.cubes, ...extra], b.width, b.depth, shapeOf)
  assert(go(columns(), door, room), 'the farm door is open')
  const outside = {x: door.x, z: -2, y: 0}
  for (let x = 0; x < b.width; x++) for (const y of [0, 1]) if (!b.cubes.some(c => c.x === x && c.z === 0 && c.y === y && shapeOf(c.id).shape === 'block'))
    extra.push({id: set.frames.house.solid[0][0], x, y, z: 0, turns: 0})
  assert(extra.length >= 4, 'the door is bricked up')
  assert.equal(go(columns(), outside, room), undefined, 'and nobody gets in')
  const gone = b.cubes.filter(c => c.x === b.width - 1 && c.z === 3 && c.y < 2 && shapeOf(c.id).shape === 'block')
  assert.equal(gone.length, 2)
  const breached = columnsOf([...b.cubes.filter(c => !gone.includes(c)), ...extra], b.width, b.depth, shapeOf)
  const round = go(breached, outside, room)
  assert(round && round.path.some(p => p.x === b.width - 1 && p.z === 3), 'they come in by the breach')
}
// Anywhere in the world, at any height: the same building far out and high up
// is searched exactly as at the origin, and one search tells apart two floors
// and two columns that a packed key would have taken for one.
{
  const b = made.hall[0], door = b.spots[0]
  const near = columnsOf(b.cubes, b.width, b.depth, shapeOf), goals = [...b.spots, ...b.ways.map(w => w.to)]
  const box = (x, z) => x >= -3 && z >= -3 && x <= 30 && z <= 30
  const home = flood({columns: near, solid: open}, door, {inside: box})
  for (const [ox, oz, oy] of [[0, 0, 256], [32760, -32780, 40], [-32780, 32760, 500], [9999000, -9999000, 1200]]) {
    const far = (x, z) => {
      const c = near(x - ox, z - oz)
      return c && {base: c.base + oy, spans: c.spans.map(p => ({...p, lo: p.lo + oy, hi: p.hi + oy,
        ...(p.ramp ? {ramp: {...p.ramp, x: p.ramp.x + ox, z: p.ramp.z + oz}} : {})}))}
    }
    const at = n => ({...n, x: n.x + ox, z: n.z + oz, y: n.y + oy}), inside = (x, z) => box(x - ox, z - oz)
    const there = flood({columns: far, solid: open}, at(door), {inside})
    assert.deepEqual(there.map(n => [n.x - ox, n.z - oz, Math.round((n.y - oy) * 100)]),
      home.map(n => [n.x, n.z, Math.round(n.y * 100)]), 'the same places at ' + [ox, oz, oy])
    assert(reachable(far, open, at(door), goals.map(at), {inside}))
    assert(!reachable(far, open, at(door), [{...at(door), y: at(door).y + 256}], {inside}), 'a floor 256 up is not this one')
  }
  // Two decks 256 apart, joined by a tall ladder: (0, 1) on the low one once
  // shared a key with (0, 0) on the high one.
  const deck = (x, z) => x === 1 && z === 0 ? {base: 0, spans: [{lo: 0, hi: 256, climb: 15}]}
    : z >= 0 && z <= 1 && x >= 0 && x <= 3 ? {base: 0, spans: x === 0 ? [] : [{lo: 255, hi: 256}]} : {base: 0, spans: [{lo: 0, hi: 300}]}
  const all = flood({columns: deck, solid: open}, {x: 0, z: 0, y: 0})
  assert(all.some(n => n.x === 0 && n.z === 1 && n.y === 0) && all.some(n => n.x === 2 && n.z === 1 && n.y === 256), 'both decks in one search')
  assert.equal(new Set(all.map(n => [n.x, n.z, n.y].join())).size, all.length)
  const up = findPath({columns: deck, solid: open}, {x: 0, z: 1, y: 0}, [{x: 2, z: 1, y: 256}])
  assert(up && up.some(l => l.move === 'climb'), 'a path from one to the other')
  // And a lane 65536 cells long, whose two ends once did.
  const lane = (x, z) => (x === 0 && Math.abs(z) <= 32768) || (x === 1 && Math.abs(z) === 32768)
  const long = flood({columns: () => undefined, solid: open}, {x: 1, z: 32768, y: 0}, {inside: lane, budget: 70000})
  assert.equal(long.length, 65537 + 2, 'every cell of a long lane once')
  assert(long.some(n => n.x === 1 && n.z === -32768))
}
notes.push('ladders need hands; a bricked door and a breach are replanned; far out and high up searches the same')

fs.rmSync(out, {recursive: true, force: true})
console.log('Structures: PASS\n  ' + notes.join('\n  '))
