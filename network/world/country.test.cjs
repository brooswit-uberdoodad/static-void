// What a town builds outside its walls (country.ts), without a room: what a world
// pack may say of outposts, and on many worlds the ground one gets, its blocks, its
// door, the way in for somebody on foot, what holds it up, and its road.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/country.test.cjs [--cases FILE]
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const {towns, check, out, COAST} = require('./fixtures/homes.cjs')({gather: true, outposts: true, grows: true, coast: true})
const load = name => require(out + '/check/' + name + '.js')
const {bedAt, besideOf, centreOf, chooseLot, chooseOutpost, groundAt, hallAt, landFor, lotsBox, outpostAt, outpostOf, outpostsOf, packWay, plotsOf, raiseLot, roadAt, roadOn, surveyed, unpackWay, withOutposts} = load('country')
const {gradeAt, landChunk, size, spanOf, townsOf} = load('survey'), {findPath} = load('nav'), {NONE, Support} = load('support'), {ranged} = load('outposts')
const {INPUT_SCALE, STEP, cellOf, climb} = load('walk')

// ---- The data ----
check(towns)
const bad = (change, why) => { const t = JSON.parse(JSON.stringify(towns)); change(t); assert.throws(() => check(t), why) }
bad(t => { delete t.folk; for (const o of t.towns) o.units = o.units.filter(u => u.role === 'worker' || u.role === 'soldier'); delete t.outposts.jobs }, /folk/)
bad(t => { t.outposts.building = 'nowhere' }, /in no order/)
bad(t => { t.order.push('outpost') }, /in no order/)
bad(t => { delete t.buildings.outpost.takes }, /takes loads/)
bad(t => { t.buildings.outpost.needs = ['farm'] }, /no watch, field, smelter, forge or needs/)
bad(t => { t.outposts.plot = 8 }, /plot must hold/)
bad(t => { t.outposts.plot = 13 }, /even number/)
bad(t => { t.outposts.footing = 20 }, /footing must be a block/)
bad(t => { t.outposts.deep = 0 }, /deep must be 1..4/)
bad(t => { t.outposts.after = 0 }, /after must be 1..200/)
bad(t => { delete t.outposts.after }, /after must be 1..200/)
bad(t => { t.outposts.again = 1 }, /again must be 10/)
bad(t => { t.outposts.apart = 10 }, /apart by at least/)
bad(t => { t.outposts.far = 60 }, /reach as far as they are apart/)
const grows = change => t => { t.outposts.grows = {order: ['farm', 'house'], most: 4, near: 30, gap: 2, after: 4, each: 1, ...change} }
{ const t = JSON.parse(JSON.stringify(towns)); grows({})(t); check(t) }
bad(grows({order: []}), /an order of buildings/)
bad(grows({order: ['farm', 'outpost']}), /not outpost/)
bad(grows({order: ['hall']}), /not hall/)
bad(grows({order: ['nowhere']}), /not nowhere/)
bad(grows({most: 0}), /most of 1..16/)
bad(grows({near: 60}), /half of what they are apart/)
bad(grows({gap: 0}), /gap of 1..8/)
bad(grows({each: undefined}), /each 0..50/)
bad(t => { t.outposts.jobs['ember-worker'] = 0 }, /jobs of ember-worker must be 1..8/)
bad(t => { t.outposts.jobs['ember-fighter'] = 1 }, /who is no worker, guard or militia/)
bad(t => { t.outposts.jobs['ember-folk'] = 1 }, /who is no worker, guard or militia/)

// ---- The numbers of its works, and its way as it is kept ----
for (let n = 0; n < 8; n++) { assert.equal(outpostAt(hallAt(n)), n); assert.equal(outpostAt(roadAt(n)), n) }
assert.equal(outpostAt(999), undefined)
const loop = [[0, 0], [0, 1], [1, 2], [2, 2], [3, 1], [3, 0], [2, -1], [1, -1], [0, 0]].map(([x, z]) => ({x: x - 5, z: z + 7}))
assert.deepEqual(unpackWay(packWay(loop)), loop)

// ---- On many worlds ----
const fronts = [0, 0, 0, 0], half = towns.outposts.plot / 2, room = 'alpha'
// Three of them for the client, which finds the ground under them by itself (tools/world/TownBlocksCheck.cs).
const cases = [], casesOut = process.argv[2] === '--cases' ? process.argv[3] : undefined
let feet = 0, uneven = 0, laid = 0, most = 0, places = 0
/** One outpost where a town would put it, held to all that must be so of any. */
function put(seed, here, all, wants) {
  const posts = all.map(t => ({faction: t.name, x: t.site.x + t.site.size / 2, z: t.site.z + t.site.size / 2, door: {x: t.site.x + t.plan.muster.x, z: t.site.z + t.plan.muster.z}, hall: true, stands: true}))
  // Its land comes a little at a time.
  const box = ranged(towns.outposts, posts.filter(p => p.faction === here.name), wants)
  let from = 0, turns = 0
  while (from >= 0) { const next = surveyed(room, seed, box, from, 24); assert.ok(next < 0 || next > from); from = next; turns++ }
  most = Math.max(most, turns)
  const found = chooseOutpost(room, seed, here, posts, wants, landFor(room, seed, here, all), [])
  if (!found) return
  places++
  const {row, raised, site} = found, height = (x, z) => groundAt(room, seed, x, z)
  assert.deepEqual(chooseOutpost(room, seed, here, posts, wants, landFor(room, seed, here, all), []), found, 'the same again')
  fronts[site.front]++
  assert.equal(row.base, bedAt(height, row.x, row.z, {x: half, z: half}, site.front, towns.outposts.deep))
  assert.deepEqual([row.doorX, row.doorZ], [unpackWay(row.way).at(-1).x, unpackWay(row.way).at(-1).z], 'the way there ends at the cell its door opens on')
  // Its blocks: on its own plot, none in another, none buried and none in the air.
  const columns = new Map(), low = new Map()
  for (const c of raised.cubes) {
    assert.ok(c.x >= row.minX && c.x <= row.maxX && c.z >= row.minZ && c.z <= row.maxZ, 'on its own plot')
    const span = spanOf(c), k = c.x + ',' + c.z, list = columns.get(k) ?? []
    // A floor lies in the top of what is under it.
    if (span.hi - span.lo >= 0.5) for (const s of list) assert.ok(s.hi - s.lo < 0.5 || s.hi <= span.lo + 1e-6 || s.lo >= span.hi - 1e-6, 'none in another')
    columns.set(k, [...list, span]); low.set(k, Math.min(low.get(k) ?? c.y, c.y))
  }
  for (const [k, y] of low) {
    const [x, z] = k.split(',').map(Number), h = height(x, z)
    assert.ok(y - h < 1, 'its feet are on the ground: ' + (y - h)); assert.ok(h - row.base < 0.35, 'which is nowhere over its floor')
    if (y < row.base) feet++
  }
  // As its town has it, with its blocks: what holds them up, and the way in.
  const under = [...low].map(([k, y]) => ({x: +k.split(',')[0], z: +k.split(',')[1], y}))
  const wide = withOutposts(here, [row], work => work === hallAt(0) ? under : undefined), o = outpostOf(wide, hallAt(0))
  assert.equal(withOutposts(here, [], () => undefined), here)
  assert.ok(under.every(c => wide.raised(c.x, c.z) === c.y && wide.worksAt(c.x, c.z).includes(hallAt(0))))
  assert.equal(wide.raised(row.doorX, row.doorZ), undefined, 'open ground in front of its door')
  const pieces = new Map([...columns].map(([k, spans]) => [k, spans.map(({lo, hi}) => ({x: +k.split(',')[0], z: +k.split(',')[1], lo, hi, strength: 6, bears: true, there: true}))]))
  const support = new Support((x, z) => pieces.get(x + ',' + z) ?? [], (x, z) => wide.raised(x, z) ?? here.site.base)
  for (const list of pieces.values()) for (const p of list) assert.ok(support.cost(p) < NONE, 'every block of it has a way down to the ground')
  const land = (x, z) => landChunk(room, seed, Math.floor(x / size), Math.floor(z / size))
  const ground = {solid: (x, z) => land(x, z).solid.has(x + ',' + z), slopes: (x, z) => gradeAt(land(x, z).surface, x, z),
    columns: (x, z) => { const y = low.get(x + ',' + z); return y === undefined ? undefined : {base: y, spans: columns.get(x + ',' + z)} }}
  const store = raised.spots.find(s => s.y === row.base) ?? raised.spots[0], door = {x: row.doorX, z: row.doorZ, y: 0}
  const near = (x, z) => Math.abs(x - row.x) <= half + 8 && Math.abs(z - row.z) <= half + 8
  const way = findPath(ground, door, [store], {inside: near, hands: false})
  assert.ok(way && way.length < 3 * half, 'in through its door on front ' + site.front)
  assert.ok(way.every(n => n.move === 'walk'), 'on the level')
  // On foot, a tick at a time, straight at each cell of that way: no more than a step up or down in any of them.
  let me = {x: door.x, z: door.z, y: 0}, height0 = height(door.x, door.z)
  for (const n of way) for (let i = 0; ; i++) {
    const dx = n.x - me.x, dz = n.z - me.z, far = Math.hypot(dx, dz)
    if (far < 0.05) break
    assert.ok(i < 40, 'nothing in the way')
    me = climb(me.x, me.z, me.y, dx / far * INPUT_SCALE, dz / far * INPUT_SCALE, ground.solid, ground.columns, undefined, Math.min(far, STEP), ground.slopes)
    const on = low.has(cellOf(me.x) + ',' + cellOf(me.z)), feet = on ? me.y : height(cellOf(me.x), cellOf(me.z)) + me.y
    assert.ok(Math.abs(feet - height0) <= 0.36, 'no jump up or down at its door: ' + (feet - height0))
    height0 = feet
  }
  if (under.some(c => c.y < row.base)) uneven++
  // Whoever waits there is off its road and out of the way in.
  const aside = besideOf(o)
  assert.ok(!aside(row.doorX, row.doorZ))
  assert.ok(o.road || unpackWay(row.way).every(c => !aside(c.x, c.z)), 'nor where its road will be')
  // Its road: one block to a cell, on ground as good as level with it, and off the town's own.
  const road = roadOn(room, seed, here, row)
  if (!road) return
  if (laid++ < 3) {
    const both = withOutposts(here, [row], work => (work === hallAt(0) ? raised : road).cubes)
    cases.push('land ' + laid)
    for (const [index, name, {cubes}] of [[0, 'hall', {cubes: [{id: 700, x: row.x + 3, y: 90, z: row.z, turns: 0}]}], [hallAt(0), 'outpost', raised], [roadAt(0), 'road', road]])
      cases.push(['work', here.name + '/' + index, here.name, name, index, cubes.map(c => [c.id, c.x, c.y, c.z, c.turns].join(',')).join(';')].join(' '))
    const xs = [...raised.cubes, ...road.cubes].map(c => c.x), zs = [...raised.cubes, ...road.cubes].map(c => c.z)
    for (let x = Math.min(...xs) - 1; x <= Math.max(...xs) + 1; x++) for (let z = Math.min(...zs) - 1; z <= Math.max(...zs) + 1; z++)
      if (both.raised(x, z) !== undefined || (x + z) % 7 === 0) cases.push(['ground', x, z, both.raised(x, z) ?? 'none'].join(' '))
    cases.push('done')
  }
  grown(seed, here, all, [{row, raised, road}])
  const {site: s} = here
  for (const [i, c] of road.cubes.entries()) {
    assert.ok(Math.abs(height(c.x, c.z) - c.y) < 0.35 && !(c.x >= s.x && c.z >= s.z && c.x < s.x + s.size && c.z < s.z + s.size))
    assert.ok(!low.has(c.x + ',' + c.z), 'its road ends at its door')
    const b = road.cubes[i - 1]
    if (b && Math.max(Math.abs(b.x - c.x), Math.abs(b.z - c.z)) === 1) assert.equal(b.y, c.y)
  }
  assert.ok(Math.hypot(road.cubes[0].x - row.doorX, road.cubes[0].z - row.doorZ) < 12, 'and starts there')
}
/** What goes up round it, one after another, each as its town has it with all that went before. */
let lots = 0, streets = 0, alone = 0, far = 0
const order = ['house', 'farm', 'barracks', 'smelter']
function grown(seed, here, all, had) {
  if (had.length > 5) return
  const {near, gap} = towns.outposts.grows, height = (x, z) => groundAt(room, seed, x, z), blocks = new Map(had.flatMap(({row, raised, road}) => [[hallAt(row.n), raised.cubes], [roadAt(row.n), road?.cubes ?? []]]))
  const lows = cubes => { const low = new Map(); for (const c of cubes) { const k = c.x + ',' + c.z; low.set(k, Math.min(low.get(k) ?? c.y, c.y)) } return [...low].map(([k, y]) => ({x: +k.split(',')[0], z: +k.split(',')[1], y})) }
  const wide = withOutposts(here, had.map(h => h.row), work => blocks.has(work) ? lows(blocks.get(work)) : undefined), [post] = outpostsOf(wide), others = all.map(t => t === here ? wide : t)
  assert.equal(outpostsOf(wide).length, 1); assert.equal(plotsOf(wide, post).length, had.length)
  if (had.length === 1) for (let from = 0; from >= 0;) from = surveyed(room, seed, lotsBox(post), from, 24)
  const name = order[(had.length - 1) % order.length], row = chooseLot(room, seed, wide, others, post, name)
  if (!row) { alone += had.length === 1; return }
  lots++; streets += unpackWay(row.way).length > 8; far = Math.max(far, off(row, post))
  assert.deepEqual(chooseLot(room, seed, wide, others, post, name), row, 'the same again')
  assert.ok(off(row, post) <= near, 'round its own'); assert.equal(row.post, post.n)
  const roads = new Set([post.doorX + ',' + post.doorZ, ...had.flatMap(h => [...h.row === had[0].row ? h.road.cubes : unpackWay(h.row.way)]).map(c => c.x + ',' + c.z)]), way = unpackWay(row.way)
  assert.ok(roads.has(way[0].x + ',' + way[0].z), 'its road leads on from one of the outpost\'s'); assert.deepEqual([way.at(-1).x, way.at(-1).z], [row.doorX, row.doorZ])
  const plain = (r, by = 0) => (x, z) => x >= r.minX - by && x <= r.maxX + by && z >= r.minZ - by && z <= r.maxZ + by
  for (const {row: r} of had) for (let x = row.minX; x <= row.maxX; x++) for (let z = row.minZ; z <= row.maxZ; z++) assert.ok(!plain(r, gap)(x, z), 'clear of all the others')
  assert.ok(![...roads].some(k => plain(row)(...k.split(',').map(Number))), 'and of their roads'); assert.ok(!way.some(c => plain(row)(c.x, c.z)))
  for (const {row: r} of had) assert.ok(!way.some(c => plain(r)(c.x, c.z)))
  const planned = withOutposts(here, [...had.map(h => h.row), row], work => blocks.has(work) ? lows(blocks.get(work)) : undefined)
  const road = roadOn(room, seed, planned, row), raised = raiseLot(room, seed, planned, row)
  assert.ok(raised, name); assert.ok(raised.spots.length)
  for (const c of raised.cubes) assert.ok(plain(row)(c.x, c.z), 'on its own plot')
  for (const [i, c] of (road?.cubes ?? []).entries()) { assert.ok(Math.abs(height(c.x, c.z) - c.y) < 0.35); assert.ok(!blocks.get(roadAt(0)).some(b => b.x === c.x && b.z === c.z), 'nothing laid twice ' + i) }
  assert.equal(centreOf(planned, hallAt(row.n)).n, post.n); assert.equal(centreOf(planned, roadAt(row.n)).n, post.n); assert.equal(centreOf(planned, 0), undefined)
  assert.equal(hallAt(row.n) >= hallAt(64), true)
  grown(seed, here, all, [...had, {row, raised, road}])
}
const off = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const worlds = [...COAST, ...Array.from({length: 14}, (_, i) => i + 1)]
for (const seed of process.env.QUICK ? worlds.slice(0, 3) : worlds) {
  const all = townsOf(seed)
  for (const here of all) for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    const {x, z, size: n} = here.site, wants = [{what: 'stone', need: 1, spots: [{x: x + n / 2 + dx * 170, z: z + n / 2 + dz * 170}]}]
    put(seed, here, all, wants)
  }
}
assert.ok(fronts.every(n => n > 2), 'with doors on every side: ' + fronts)
assert.ok(uneven > 5 && feet > 0, 'on uneven ground too')
assert.ok(laid > places / 2)
assert.ok(lots > laid && streets > laid / 2 && far > 15, 'and room round them for more: ' + [lots, laid, streets, far, alone])
if (casesOut) fs.writeFileSync(casesOut, cases.join('\n') + '\n')
console.log('PASS country: ' + places + ' outposts on 16 worlds, doors north, east, south and west ' + fronts.join(', ') + ', ' + uneven + ' on feet over uneven ground, ' +
  laid + ' with ground for a road, their land read in up to ' + most + ' turns; ' + lots + ' buildings round them, ' + streets + ' on streets of their own')
