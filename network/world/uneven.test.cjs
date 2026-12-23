// What a town builds outside its walls on ground that isn't level (country.ts with
// grades.ts), without a room, on hilly seeded worlds. The ground is never touched.
//   1. Every floor lies over the highest ground under it, corners and edges too, and
//      no higher than it must; under every cell of it blocks go down to the ground.
//   2. Every block of it is one the game has a price for, on its own plot or on the
//      stairs before its door, none in another, and each has a way down to the ground.
//   3. Its road goes cell by cell from the town's to the foot of its stairs, each cell
//      as high as the one before it where they meet, and joins what it leads on from.
//   4. On foot, tick by tick, from the far end of that road up the stairs and in to
//      where things are put down, and out again: never a jump up or down.
//   5. Where the ground falls away further than footing goes, nothing is built.
//   6. What was laid out before a game had this is raised as it was.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/uneven.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs'), hilly = p => { p.terrain = {...p.terrain, amplitude: 9, scale: 20} }
const {towns, check, out, COAST} = homes({gather: true, outposts: true, grows: true, coast: true, grades: true, change: hilly})
const load = name => require(out + '/check/' + name + '.js')
const {bedOn, chooseLot, chooseOutpost, groundAt, hallAt, landFor, outpostsOf, raiseLot, roadAt, roadOn, wayOf, seekingWide, wideAt, withOutposts, seekingLot, seekingOutpost} = load('country'), {some} = load('seeking')
const {gradeAt, landChunk, size, spanOf, townsOf} = load('survey'), {findPath} = load('nav'), {NONE, Support} = load('support'), {shapeOf} = load('survey')
const {INPUT_SCALE, STEP, cellOf, climb} = load('walk'), {LEVEL, SIDES, isCourse, rowsOf} = load('grades'), {surfaceOf, roadWide} = load('towns')
const room = 'alpha', rules = towns.grades, half = towns.outposts.plot / 2, key = c => c.x + ',' + c.z, STREET = roadWide(towns)
const within = ({site}, c) => c.x >= site.x && c.z >= site.z && c.x < site.x + site.size && c.z < site.z + site.size, paint = (here, id) => towns.towns[here.index].paint?.[id] ?? id

// ---- The data ----
const bad = (change, why) => { const t = JSON.parse(JSON.stringify(towns)); change(t); assert.throws(() => check(t), why) }
bad(t => { t.grades.footing = 703 }, /footing must be a block/)
bad(t => { t.grades.stair = 700 }, /stair must be a ramp/)
bad(t => { t.grades.deep = 5 }, /deep must be 1..4/)
bad(t => { t.grades.steps = 0 }, /steps must be 1..8/)
bad(t => { delete t.outposts }, /take outposts/)

const tally = {posts: 0, lots: 0, raisedUp: 0, footed: 0, stairs: 0, ramps: 0, roads: 0, cells: 0, footing: 0, walked: 0, highest: 0, gates: 0}
const height = seed => (x, z) => groundAt(room, seed, x, z)
/** The lowest block over each cell, how high somebody walks over it, and whether that is a stair: as townsfolk.ts keeps it. */
const lows = cubes => {
  const all = new Map()
  for (const c of cubes) {
    const s = shapeOf(c.id), was = all.get(key(c)) ?? {x: c.x, z: c.z, y: c.y, top: c.y}
    all.set(key(c), {...was, y: Math.min(was.y, c.y), top: Math.max(was.top, c.y), stair: was.stair || s.shape === 'ramp'})
  }
  return [...all.values()]
}
/** How high open ground is anywhere, as it is drawn from the middle of one cell to that of the next. */
const between = (h, x, z) => {
  const x0 = Math.floor(x), z0 = Math.floor(z), a = x - x0, b = z - z0
  return (h(x0, z0) * (1 - a) + h(x0 + 1, z0) * a) * (1 - b) + (h(x0, z0 + 1) * (1 - a) + h(x0 + 1, z0 + 1) * a) * b
}
/** A building where a town put it, with its road, held to all that must be so of any. had: what stands there by then. */
function held(seed, here, row, raised, road, had, wide) {
  const h = height(seed), front = row.doorZ > row.maxZ ? 0 : row.doorX > row.maxX ? 1 : row.doorZ < row.minZ ? 2 : 3, [dx, dz] = SIDES[front]
  const inside = c => c.x >= row.minX && c.x <= row.maxX && c.z >= row.minZ && c.z <= row.maxZ
  const floors = raised.cubes.filter(c => inside(c)), before = raised.cubes.filter(c => !inside(c)), over = new Map()
  for (const c of floors) over.set(key(c), [...over.get(key(c)) ?? [], c])
  // 1. As high as the highest ground under it, taken at every half cell of what it stands on, and no block higher than it must be.
  const xs = floors.map(c => c.x), zs = floors.map(c => c.z), box = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)]
  let top = -Infinity
  for (let x = box[0] - 0.5; x <= box[2] + 0.5; x += 0.5) for (let z = box[1] - 0.5; z <= box[3] + 0.5; z += 0.5) {
    const x0 = Math.floor(x), z0 = Math.floor(z), x1 = Math.ceil(x), z1 = Math.ceil(z)
    top = Math.max(top, (h(x0, z0) + h(x1, z1)) / 2, (h(x0, z1) + h(x1, z0)) / 2)
  }
  assert.ok(row.base >= top - 1e-6, 'no ground over its floor: ' + (top - row.base)); assert.ok(row.base < top + 1, 'nor a floor higher than it must be')
  assert.ok(floors.some(c => c.y === row.base)); tally.highest = Math.max(tally.highest, row.base)
  let feet = 0
  for (let x = box[0]; x <= box[2]; x++) for (let z = box[1]; z <= box[3]; z++) {
    const list = over.get(x + ',' + z); assert.ok(list, 'something stands on every cell of it')
    const y = Math.min(...list.map(c => c.y)); assert.ok(y - h(x, z) <= LEVEL + 1e-9, 'down to the ground: ' + (y - h(x, z)))
    for (let at = y; at < row.base; at++) { assert.ok(list.some(c => c.y === at), 'with none left out'); feet++ }
    assert.ok(row.base - y <= rules.deep)
  }
  tally.raisedUp += feet > 0; tally.footed += feet
  // 2. Paid for, block by block, in an order somebody can put them up in; and all of it holds.
  const all = [...raised.cubes, ...road?.cubes ?? []], spans = new Map(), pieces = new Map()
  for (const c of all) {
    assert.ok(towns.blocks[c.id], 'a block with a price: ' + c.id)
    const span = spanOf(c), list = spans.get(key(c)) ?? []
    if (span.hi - span.lo >= 0.5) for (const s of list) assert.ok(s.hi - s.lo < 0.5 || s.hi <= span.lo + 1e-6 || s.lo >= span.hi - 1e-6, 'none in another')
    spans.set(key(c), [...list, span]); pieces.set(key(c), [...pieces.get(key(c)) ?? [], {x: c.x, z: c.z, lo: span.lo, hi: span.hi, strength: 6, bears: true, there: true}])
  }
  const steps = Math.abs((row.doorX - (front === 1 ? row.maxX + 1 : front === 3 ? row.minX - 1 : row.doorX)) + (row.doorZ - (front === 0 ? row.maxZ + 1 : front === 2 ? row.minZ - 1 : row.doorZ)))
  assert.ok(steps <= rules.steps)
  for (const c of before) assert.ok(Math.abs(dx ? c.z - row.doorZ : c.x - row.doorX) <= 3, 'on the stairs before its door')
  tally.stairs += steps > 0; tally.ramps += raised.cubes.filter(c => c.id === rules.stair).length
  const planned = wide([...had.map(o => o.row), row], new Map([...had.flatMap(o => [[hallAt(o.row.n), lows(o.raised.cubes)], [roadAt(o.row.n), lows(o.road?.cubes ?? [])]]), [hallAt(row.n), lows(raised.cubes)], [roadAt(row.n), lows(road?.cubes ?? [])]]))
  const support = new Support((x, z) => pieces.get(x + ',' + z) ?? [], (x, z) => planned.raised(x, z) ?? here.site.base)
  for (const list of pieces.values()) for (const p of list) assert.ok(support.cost(p) < NONE, 'every block of it has a way down to the ground')
  // 3. The road, from where it leads on to the foot of the stairs.
  const way = wayOf(row.way), laid = new Map(lows(road?.cubes ?? []).map(c => [key(c), c])), rows = rowsOf(row.way)
  assert.deepEqual([way.at(-1).x, way.at(-1).z], [row.doorX, row.doorZ])
  for (const [i, c] of way.entries()) if (i) assert.equal(Math.abs(c.x - way[i - 1].x) + Math.abs(c.z - way[i - 1].z), 1, 'from side to side')
  // As a street of the town's: as wide, level across, of the same surface, and with none of it left out.
  const lies = c => laid.get(key(c)) ?? (planned.paved(c.x, c.z) === undefined ? undefined : {top: planned.paved(c.x, c.z)})
  if (rows.length === 1) { // by a road already: on it, or with just its own row made whole
    const tops = (road ? rows[0] : [{x: row.doorX, z: row.doorZ}]).map(c => planned.paved(c.x, c.z))
    assert.ok(tops.every(y => Number.isFinite(y) && y === tops[0]), 'by a road already')
  }
  else for (const [i, cells] of rows.entries()) {
    assert.equal(cells.length, STREET)
    const last = i === rows.length - 1, tops = cells.map(lies)
    if (!last) { assert.ok(tops.every(Boolean) || !road, 'laid on every cell of it'); assert.equal(new Set(tops.filter(Boolean).map(t => t.top)).size <= 1, true, 'level across') }
    // In at a gate: all its width, by just the cells its own street comes out at.
    else if (cells.some(c => within(here, c))) {
      assert.ok(cells.every(c => within(here, c))); tally.gates++
      const {gates} = here.plan, side = c => [c.x - here.site.x, c.z - here.site.z], [x, z] = side(cells[0]), [x1, z1] = side(cells.at(-1))
      if (gates.length) assert.ok(gates.some(({out, side: s}) => (s & 1 ? [z, z1] : [x, x1]).every((v, i) => v === Math.floor((s & 1 ? out.z : out.x) / (STREET + 2)) * (STREET + 2) + (i ? STREET : 1)) &&
        (s & 1 ? x : z) === (s < 2 ? here.site.size - 1 : 0)), 'by a gate')
    }
  }
  for (const c of road?.cubes ?? []) assert.ok([surfaceOf(towns, here.index), paint(here, rules.stair), paint(here, rules.footing)].includes(c.id))
  for (const c of road?.cubes ?? []) if (c.y === laid.get(key(c)).top) {
    const g = h(c.x, c.z), stair = shapeOf(c.id).shape === 'ramp'
    assert.ok(g - (stair ? c.y + 0.5 : c.y) <= LEVEL + 1e-9, 'not under the ground')
    tally.ramps += stair; tally.cells++
  } else { assert.equal(c.id, rules.footing); tally.footing++ }
  tally.roads += !!road
  // 4. On foot.
  const land = (x, z) => landChunk(room, seed, Math.floor(x / size), Math.floor(z / size)), blocks = new Map()
  for (const o of [...had, {raised, road}]) for (const c of [...o.raised.cubes, ...o.road?.cubes ?? []]) blocks.set(key(c), [...blocks.get(key(c)) ?? [], spanOf(c)])
  const ground = {solid: (x, z) => land(x, z).solid.has(x + ',' + z), slopes: (x, z) => gradeAt(land(x, z).surface, x, z),
    columns: (x, z) => { const spans = blocks.get(x + ',' + z); return spans && {base: planned.raised(x, z), spans} }, drops: () => Infinity} // not off the side of its stairs
  const store = raised.spots.find(s => s.y === row.base) ?? raised.spots[0], from = way[0], door = way.at(-1), paved = new Set([...rows.flat(), ...way].map(key)), stairs = new Set([door, ...before].map(key))
  const at = c => { const y = planned.paved(c.x, c.z); return {x: c.x, z: c.z, y: y === undefined || y === Infinity ? 0 : y} }
  const feetAt = m => ground.columns(cellOf(m.x), cellOf(m.z)) ? m.y : between(h, m.x, m.z) + m.y
  // Along the road and no other way, then up its stairs; and back.
  const along = (x, z) => paved.has(x + ',' + z), up = (x, z) => stairs.has(x + ',' + z) || inside({x, z})
  for (const [a, b, inside] of [[at(from), at(door), along], [at(door), store, up], [store, at(door), up], [at(door), at(from), along]]) {
    const path = findPath(ground, a, [b], {inside, hands: false})
    assert.ok(path, 'a way in and out, front ' + front + ', ' + steps + ' steps: ' + JSON.stringify({seed, a, b, row}))
    assert.ok(path.every(n => n.move === 'walk'), 'on foot all the way: ' + JSON.stringify({seed, a, b, row, odd: path.filter(n => n.move !== 'walk')}))
    let me = {x: a.x, z: a.z, y: a.y}, was = feetAt(me)
    for (const n of path) for (let i = 0; ; i++) {
      const x = n.x - me.x, z = n.z - me.z, far = Math.hypot(x, z)
      if (far < 0.05) break
      assert.ok(i < 40, 'nothing in the way')
      me = climb(me.x, me.z, me.y, x / far * INPUT_SCALE, z / far * INPUT_SCALE, ground.solid, ground.columns, undefined, Math.min(far, STEP), ground.slopes)
      const feet = feetAt(me)
      assert.ok(Math.abs(feet - was) <= 0.36, 'no jump up or down: ' + JSON.stringify({seed, was, feet, me, row, n}))
      was = feet; tally.walked++
    }
  }
  return planned
}
/** As a town looks for one, turn by turn. */
const slowly = seeking => { for (;;) { const found = some(seeking, 700); if (found) return found.value } }
const order = ['house', 'farm', 'barracks', 'smelter']
function grown(seed, here, all, had, wide) {
  if (had.length > 4) return
  const works = new Map(had.flatMap(o => [[hallAt(o.row.n), lows(o.raised.cubes)], [roadAt(o.row.n), lows(o.road?.cubes ?? [])]]))
  const now = wide(had.map(o => o.row), works), [post] = outpostsOf(now), others = all.map(t => t === here ? now : t), name = order[(had.length - 1) % order.length]
  const row = chooseLot(room, seed, now, others, post, name)
  if (!row) return
  assert.deepEqual(slowly(seekingLot(room, seed, now, others, post, name)), row, 'the same a little at a time')
  const planned = wide([...had.map(o => o.row), row], works), raised = raiseLot(room, seed, planned, row), road = roadOn(room, seed, planned, row)
  assert.ok(raised, name)
  const taken = new Set(had.flatMap(o => [...o.raised.cubes, ...o.road?.cubes ?? []]).map(key))
  for (const c of [...raised.cubes, ...road?.cubes ?? []]) assert.ok(!taken.has(key(c)), 'nothing laid where something lies')
  held(seed, here, row, raised, road, had, wide)
  tally.lots++
  grown(seed, here, all, [...had, {row, raised, road}], wide)
}
const worlds = [...COAST, ...Array.from({length: 10}, (_, i) => i + 1)].slice(0, process.env.QUICK ? 3 : undefined)
let steep = 0, tried = 0
for (const seed of worlds) {
  const all = townsOf(seed), h = height(seed)
  for (const here of all) for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    const {x, z, size: n} = here.site, wants = [{what: 'stone', need: 1, spots: [{x: x + n / 2 + dx * 170, z: z + n / 2 + dz * 170}]}]
    const posts = all.map(t => ({faction: t.name, x: t.site.x + t.site.size / 2, z: t.site.z + t.site.size / 2, door: {x: t.site.x + t.plan.muster.x, z: t.site.z + t.plan.muster.z}, hall: true, stands: true}))
    const land = () => landFor(room, seed, here, all), found = chooseOutpost(room, seed, here, posts, wants, land(), [])
    // 5. Where nothing would hold.
    for (let i = 0; i < 40; i++) {
      const at = {x: x + n / 2 + dx * 90 + (i % 8) * 7 - 28, z: z + n / 2 + dz * 90 + (i >> 3) * 7 - 14}; tried++
      let low = Infinity, high = -Infinity
      for (let a = 1 - half; a < half - 1; a++) for (let b = 1 - half; b < half - 1; b++) { const y = h(at.x + a, at.z + b); low = Math.min(low, y); high = Math.max(high, y) }
      if (high - low > rules.deep + 1) { steep++; for (const side of [0, 1, 2, 3]) assert.equal(bedOn(h, at.x, at.z, {x: half, z: half}, side, 'farm'), undefined, 'not there') }
    }
    if (!found) continue
    assert.deepEqual(slowly(seekingOutpost(room, seed, here, posts, wants, land(), [])), found, 'the same a little at a time')
    const wide = (rows, works) => withOutposts(here, rows, work => works.get(work)), {row, raised} = found
    const road = roadOn(room, seed, wide([row], new Map([[hallAt(row.n), lows(raised.cubes)]])), row)
    held(seed, here, row, raised, road, [], wide); tally.posts++
    grown(seed, here, all, [{row, raised, road}], wide)
  }
}
assert.ok(tally.posts >= 5 * worlds.length && tally.lots > tally.posts, 'on hills too steep for level ground: ' + tally.posts + ', ' + tally.lots)
assert.ok(tally.raisedUp > tally.posts && tally.stairs > tally.posts && tally.footing > 50 && steep > 100, JSON.stringify({tally, steep}))

// ---- 6. The game before it had this: it finds less, and what it did lay out goes up as it would have ----
const before = homes({gather: true, outposts: true, grows: true, coast: true}), was = name => require(before.out + '/check/' + name + '.js')
const now = homes({gather: true, outposts: true, grows: true, coast: true, grades: true}), is = name => require(now.out + '/check/' + name + '.js')
let kept = 0, roads = 0, wider = 0
for (const seed of COAST) {
  const all = was('survey').townsOf(seed)
  for (const [i, here] of all.entries()) {
    const {x, z, size: n} = here.site, wants = [{what: 'stone', need: 1, spots: [{x: x + n / 2 + 170, z: z + n / 2}]}]
    const posts = all.map(t => ({faction: t.name, x: t.site.x + t.site.size / 2, z: t.site.z + t.site.size / 2, door: {x: t.site.x + t.plan.muster.x, z: t.site.z + t.plan.muster.z}, hall: true, stands: true}))
    const c = was('country'), found = c.chooseOutpost(room, seed, here, posts, wants, c.landFor(room, seed, here, all), [])
    if (!found) continue
    const road = c.roadOn(room, seed, here, found.row), blocks = new Map([[hallAt(0), lows(found.raised.cubes)], [roadAt(0), lows(road?.cubes ?? [])]]), work = k => blocks.get(k)
    const old = c.withOutposts(here, [found.row], work), row = c.chooseLot(room, seed, old, all.map(t => t === here ? old : t), c.outpostsOf(old)[0], 'house')
    assert.deepEqual(is('country').roadOn(room, seed, is('survey').townsOf(seed)[i], found.row)?.cubes.length > 0, !!road, 'its road'); roads += !!road
    // And its road is made as wide as the streets, begun or not: beside or over what lies there, which stays, once, and in one piece.
    const c2 = is('country'), town = is('survey').townsOf(seed)[i], every = t => is('survey').townsOf(seed).map(o => o.index === t.index ? t : o)
    for (const begun of [true, false]) {
      const had = begun ? road?.cubes ?? [] : [], by = new Map([[hallAt(0), blocks.get(hallAt(0))], ...begun ? [[roadAt(0), lows(had)]] : []]), before = c2.withOutposts(town, [found.row], k => by.get(k))
      const wide = slowly(c2.seekingWide(room, seed, before, found.row, every(before))), more = wide?.raised
      if (!more) continue
      if (!begun) assert.deepEqual(c2.roadOn(room, seed, before, {...found.row, way: wide.way}), more, 'laid out as any other by its course')
      wider++
      const all = [...had, ...more.cubes], spans = new Map()
      for (const c of more.cubes) {
        assert.ok(towns.blocks[c.id], 'all of it is paid for')
        const {lo, hi} = spanOf(c)
        for (const o of had) if (key(o) === key(c)) { const s = spanOf(o); assert.ok(s.hi <= lo + 1e-6 || s.lo >= hi - 1e-6, 'and none of it in what lies there') }
      }
      by.set(begun ? wideAt(0) : roadAt(0), lows(more.cubes))
      const after = c2.withOutposts(town, [found.row], k => by.get(k)), tops = new Map(lows(all).map(c => [key(c), c]))
      for (const c of [...found.raised.cubes, ...all]) spans.set(key(c), [...spans.get(key(c)) ?? [], is('survey').spanOf(c)])
      const land = (x, z) => is('survey').landChunk(room, seed, Math.floor(x / size), Math.floor(z / size))
      const ground = {solid: (x, z) => land(x, z).solid.has(x + ',' + z), slopes: (x, z) => is('survey').gradeAt(land(x, z).surface, x, z),
        columns: (x, z) => { const s = spans.get(x + ',' + z); return s && {base: after.raised(x, z), spans: s} }, drops: () => Infinity}
      const at = c => { const y = after.paved(c.x, c.z); return {x: c.x, z: c.z, y: y === undefined || y === Infinity ? 0 : y} }
      // From its door to the end of what is new, on what was laid and on no ground.
      const fresh = new Set(lows(more.cubes).map(key)), door = {x: found.row.doorX, z: found.row.doorZ}, far = [...tops.values()].filter(c => !c.stair && fresh.has(key(c)))
        .map(c => ({c, d: Math.hypot(c.x - x - n / 2, c.z - z - n / 2)})).sort((a, b) => a.d - b.d)[0]?.c
      if (far) for (const [a, b] of [[door, far], [far, door]]) {
        const path = is('nav').findPath(ground, at(a), [at(b)], {inside: (x, z) => tops.has(x + ',' + z) || x === door.x && z === door.z, hands: false})
        assert.ok(path?.every(p => p.move === 'walk'), 'on foot all along it: ' + JSON.stringify({seed, town: town.name, begun, a, b}))
      }
    }
    if (!row) continue
    const next = is('country').withOutposts(is('survey').townsOf(seed)[i], [found.row, row], work), floor = r => r.cubes.filter(b => b.id !== rules.footing || b.y >= row.base)
    const planned = c.withOutposts(here, [found.row, row], work), a = c.raiseLot(room, seed, planned, row), b = is('country').raiseLot(room, seed, next, row)
    assert.deepEqual(floor(b), floor(a), 'the same building at the same height'); assert.deepEqual(b.spots, a.spots); kept++
  }
}
assert.ok(kept > 1 && roads > 1 && wider > 3, JSON.stringify({kept, roads, wider}))
console.log('PASS uneven: ' + tally.posts + ' outposts and ' + tally.lots + ' buildings round them on ' + worlds.length + ' hilly worlds, ' + tally.raisedUp + ' with ' + tally.footed + ' blocks of footing and ' + tally.stairs + ' with stairs, ' +
  tally.roads + ' roads over ' + tally.cells + ' cells, ' + tally.walked + ' ticks on foot along them, in and out; none at ' + steep + ' places too steep; ' + wider + ' old roads made wide')
