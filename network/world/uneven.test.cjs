// What stands outside a town's walls on ground that isn't level (country.ts with grades.ts
// and streets.ts), without a room, on hilly seeded worlds. The ground is never touched.
//   1. An outpost with no road to its town, and the hall, each start their own roads and
//      buildings, by one planner: held to one set of rules (fixtures/roots.cjs). Floors over
//      the highest ground under them, blocks down to the lowest under every cell, corners
//      and edges too, every one with a price; and on foot, tick by tick, from where the
//      roads start to every door and in, with fences up and stairs where the ground falls.
//   2. That one planner is all there is: the same start gives the same roads whoever's it
//      is, and without it neither gets any.
//   3. Where the ground falls away further than footing goes, nothing is built.
//   4. What was laid out before a game had this is raised as it was, and roads go on from it.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/uneven.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs'), hilly = p => { p.terrain = {...p.terrain, amplitude: 9, scale: 20} }
const all = {gather: true, outposts: true, grows: true, coast: true, hall: 8}, game = homes({...all, grades: true, fences: true, change: hilly}), {towns, check, out, COAST} = game
const {posted, rooted, load, slowly} = require('./fixtures/roots.cjs')(game), {bedOn, groundAt, outpostsOf, rootAt, seekingLot, unpackWay} = load('country'), {townsOf} = load('survey'), streets = load('streets')
const room = 'alpha', rules = towns.grades, half = towns.outposts.plot / 2, order = ['house', 'farm', 'barracks', 'smelter']
const sides = ({x, z, size: n}) => [[1, 0], [0, 1], [-1, 0], [0, -1]].map(([dx, dz]) => ({dx, dz, wants: [{what: 'stone', need: 1, spots: [{x: x + n / 2 + dx * 170, z: z + n / 2 + dz * 170}]}]}))

// ---- The data ----
const bad = (change, why) => { const t = JSON.parse(JSON.stringify(towns)); change(t); assert.throws(() => check(t), why) }
bad(t => { t.grades.footing = 703 }, /footing must be a block/)
bad(t => { t.grades.stair = 700 }, /stair must be a ramp/)
bad(t => { t.grades.deep = 5 }, /deep must be 1..4/)
bad(t => { t.grades.steps = 0 }, /steps must be 1..8/)
bad(t => { delete t.outposts }, /take outposts/)

bad(t => { t.streets.road.size = 3 }, /./)
bad(t => { t.streets.path.size = 5 }, /path/)
bad(t => { t.streets.fences[1].tall = 3 }, /tall/)
bad(t => { t.streets.fences[1].block = t.grades.stair }, /block/)

// ---- 1. Two roots, one set of rules ----
const [part, parts] = (process.env.PART ?? '1/1').split('/').map(Number), worlds = [...COAST, ...Array.from({length: 4}, (_, i) => i + 1)].filter((_, i) => i % parts === part - 1)
const sum = {post: {}, hall: {}}, add = (to, t) => { to.of = (to.of ?? 0) + 1; for (const k in t) to[k] = k === 'far' ? Math.max(to[k] ?? 0, t[k]) : (to[k] ?? 0) + t[k] }
let steep = 0, posts = 0, same = 0
for (const seed of worlds) {
  const every = townsOf(seed), h = (x, z) => groundAt(room, seed, x, z)
  for (const here of every) {
    const {x, z, size: n} = here.site; let found
    for (const {dx, dz, wants} of sides(here.site)) {
      // 3. Where nothing would hold.
      for (let i = 0; i < 40; i++) {
        const at = {x: x + n / 2 + dx * 90 + (i % 8) * 7 - 28, z: z + n / 2 + dz * 90 + (i >> 3) * 7 - 14}
        let low = Infinity, high = -Infinity
        for (let a = 1 - half; a < half - 1; a++) for (let b = 1 - half; b < half - 1; b++) { const y = h(at.x + a, at.z + b); low = Math.min(low, y); high = Math.max(high, y) }
        if (high - low > rules.deep + 1) { steep++; for (const side of [0, 1, 2, 3]) assert.equal(bedOn(h, at.x, at.z, {x: half, z: half}, side, 'farm'), undefined, 'not there') }
      }
      found ??= posted(seed, here, every, wants)
    }
    if (found) { posts++; assert.deepEqual(unpackWay(found.row.way), [{x: found.row.doorX, z: found.row.doorZ}], 'an outpost has no road to its town') }
    for (const post of found ? [found.row, undefined] : [undefined]) {
      const town = rooted(seed, here, every, found ? [found] : [])
      for (const name of order) town.grow(name, post)
      add(sum[post ? 'post' : 'hall'], town.tally)
    }
    if (found && same < 3) same += alike(seed, here, every, found)
  }
}

// ---- 2. One planner ----
/** The hall's root and the outpost's, with only the number on them changed for the other's: the same pieces and the same building. And it
 * is `seekStreet` that both ask, with the same rules: with that gone neither has any other way to a road. */
function alike(seed, here, every, found) {
  const town = rooted(seed, here, every, [found]), now = town.town(), others = every.map(t => t === here ? now : t), asked = [], real = streets.seekStreet
  const post = rootAt(room, seed, now, outpostsOf(now)[0]), hall = rootAt(room, seed, now), plan = root => slowly(seekingLot(room, seed, now, others, root, 'house')), bare = rows => rows?.map(({post, ...row}) => row)
  assert.ok(post && hall && post.n !== hall.n)
  try {
    streets.seekStreet = function* (...of) { asked.push(of); return yield* real(...of) }
    const from = plan(post), gate = plan(hall)
    if (!from || !gate) return 0
    assert.equal(asked.length, 2); assert.deepEqual(asked[0][0], asked[1][0], 'by the same rules'); assert.equal(asked[0][0], asked[1][0]); assert.equal(asked[0][1], asked[1][1], 'of the same ground')
    assert.deepEqual([asked[0][3], asked[1][3]], [post.starts, hall.starts], 'each from its own')
    for (const [rows, root] of [[from, post], [gate, hall]]) {
      const other = root === post ? hall : post, taken = plan({...root, n: other.n})
      assert.deepEqual(bare(taken), bare(rows), 'the same whoever it is of'); assert.ok(taken.every(r => r.post === other.n))
    }
    streets.seekStreet = function* () { return undefined }
    assert.deepEqual([plan(post), plan(hall)], [undefined, undefined], 'and no other way to one')
  } finally { streets.seekStreet = real }
  return 1
}
if (parts === 1) {
  assert.ok(same >= 2, 'both at one planner: ' + same)
  assert.ok(steep > 100 && posts >= worlds.length, JSON.stringify({steep, posts}))
  for (const t of [sum.post, sum.hall]) assert.ok(t.lots >= 2 * t.of && t.roads && t.paths && t.fences && t.raisedUp >= t.lots / 2 && t.footing > 100, JSON.stringify(sum))
  assert.ok(sum.post.stairs > 20 && sum.post.far > 20, 'roads that go up and down: ' + JSON.stringify(sum.post))
}

// ---- 4. The game before it had this: what it did lay out goes up as it would have, and there is more to come ----
const before = homes(all), now = homes({...all, grades: true, fences: true}), was = require('./fixtures/roots.cjs')(before), is = require('./fixtures/roots.cjs')(now)
let kept = 0, on = 0, roads = 0
if (part === 1) for (const seed of COAST) {
  const c = was.load('country'), c2 = is.load('country'), every = was.load('survey').townsOf(seed), next = is.load('survey').townsOf(seed)
  for (const [i, here] of every.entries()) for (const {wants} of sides(here.site)) {
    const found = was.posted(seed, here, every, wants); if (!found) continue
    // A road a cell wide, as it was kept and laid then, and a building by it.
    const {row} = found, [dx, dz] = [[0, 1], [1, 0], [0, -1], [-1, 0]][found.site.front], old = {...row, way: c.packWay(Array.from({length: 20}, (_, i) => ({x: row.doorX + dx * (19 - i), z: row.doorZ + dz * (19 - i)})))}
    const road = c.roadOn(room, seed, here, old); if (!road) continue
    const town = was.rooted(seed, here, every, [{row: old, raised: found.raised, road}]), lot = town.grow('house', row)?.at(-1); if (!lot) continue
    const paved = new Set(town.works.flatMap(w => { const p = c.pieceOf(w.row); return p ? was.load('streets').rowsOf(p).flat().map(q => q.x + ',' + q.z) : [] })), start = town.works.map(w => c.pieceOf(w.row)).find(Boolean)
    const cells = [...paved].map(k => { const [x, z] = k.split(',').map(Number); return {x, z} }).filter(q => q.x === lot.doorX || q.z === lot.doorZ).sort((a, b) => Math.abs(b.x - lot.doorX) + Math.abs(b.z - lot.doorZ) - Math.abs(a.x - lot.doorX) - Math.abs(a.z - lot.doorZ))
    const lane = {...lot, n: 64, way: c.packWay(cells.filter(q => Math.abs(q.x - lot.doorX) + Math.abs(q.z - lot.doorZ) <= 3 && (dx ? q.x === lot.doorX : q.z === lot.doorZ) || q.x === lot.doorX && q.z === lot.doorZ))}
    if (!start) continue
    const plan = (c, here) => c.withOutposts(here, [old, lane], k => k === c.hallAt(0) ? was.lows(found.raised.cubes) : k === c.roadAt(0) ? was.lows(road.cubes) : undefined, was.ground(seed))
    const a = plan(c, here), b = plan(c2, next[i]), up = c.raiseLot(room, seed, a, lane), again = c2.raiseLot(room, seed, b, lane), floor = r => r.cubes.filter(q => q.y >= lane.base || q.id !== rules.footing)
    assert.deepEqual(floor(again), floor(up), 'the same building at the same height'); assert.deepEqual(again.spots, up.spots); kept++
    const laid = c2.roadOn(room, seed, next[i], old); assert.ok(laid?.cubes.length, 'its road'); roads++
    // And roads of today's go on from there, over none of it.
    const grown = is.rooted(seed, next[i], next, [{row: old, raised: found.raised, road: laid}])
    for (const name of ['house', 'farm']) on += !!grown.grow(name, row)
  }
}
if (part === 1) assert.ok(kept > 1 && roads > 1 && on > 1, JSON.stringify({kept, roads, on}))
const say = t => t.lots + ' buildings on ' + t.roads + ' pieces of road and ' + t.paths + ' of path, ' + t.stairs + ' rows of stairs, ' + t.fences + ' cells of fence, ' + t.footing + ' blocks of footing, ' + t.ticks + ' ticks on foot'
console.log('PASS uneven: on ' + worlds.length + ' hilly worlds, ' + posts + ' outposts with no road to their towns: ' + say(sum.post) + '; round the halls: ' + say(sum.hall) + '; both by one planner; none at ' + steep + ' places too steep; ' +
  kept + ' buildings and ' + roads + ' roads from before as they were, ' + on + ' more along those')
