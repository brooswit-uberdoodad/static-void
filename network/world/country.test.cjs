// What a town builds outside its walls (country.ts), without a room: what a world
// pack may say of outposts, and on many worlds the ground one gets, its blocks, its
// door, the way in for somebody on foot and what holds it up; and what goes up round it and
// round the hall, each at its own root, along roads and paths laid piece by piece.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/country.test.cjs [--cases FILE]
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const homes = require('./fixtures/homes.cjs')({gather: true, outposts: true, grows: true, coast: true, hall: 8, change:(p,tiles)=>tiles.definitions.push({id:890,halfX:0,halfZ:0,solidHeight:0,boxes:[],shape:"floor",rgb:1,terrainPaint:1})}), {towns, check, out, COAST} = homes
const load = name => require(out + '/check/' + name + '.js')
const {bedAt, besideOf, chooseOutpost, groundAt, hallAt, landFor, outpostAt, outpostOf, packWay, roadAt, roadOn, surveyed, unpackWay, withOutposts} = load('country')
const {gradeAt, landChunk, size, spanOf, townsOf} = load('survey'), {findPath} = load('nav'), {NONE, Support} = load('support'), {ranged} = load('outposts')
const {INPUT_SCALE, STEP, cellOf, climb} = load('walk'), {rooted} = require('./fixtures/roots.cjs')(homes)

// A surface mark may be retained in the plan but cannot occupy a physical
// coordinate in a mixed cellar/ramp column, including before walls are paid.
{
 const {underPlan}=load('country'), cube=(id,x,y)=>({id,x,y,z:0,turns:0});
 const records=[cube(890,0,-3),cube(701,0,-4),cube(701,0,0),cube(890,1,5)];
 for(const order of [records,[...records].reverse()]){
   const cells=underPlan(order), mixed=cells.find(c=>c.x===0), mark=cells.find(c=>c.x===1);
   assert.deepEqual([mixed.y,mixed.up,mixed.top,mixed.paint],[-4,-4,0,false]);
   assert.deepEqual([mark.y,mark.up,mark.top,mark.paint],[5,5,5,true]);
 }
}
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
bad(grows({hall: 17}), /hall/)
bad(t => { t.outposts.jobs['ember-worker'] = 0 }, /jobs of ember-worker must be 1..8/)
bad(t => { t.outposts.jobs['ember-fighter'] = 1 }, /who is no worker, guard, militia, fence or custodian/)
bad(t => { t.outposts.jobs['ember-folk'] = 1 }, /who is no worker, guard, militia, fence or custodian/)

// Mandatory town plan is a multiset, and each building at any approved root
// fulfils the same requirement, not a second copy at the hall.
{
  const {leftOfOrder,HALL}=load('country'), order=['hall','farm','farm','stable'];
  const rows=[{name:'hall',post:HALL},{name:'farm',post:HALL},{name:'farm',post:0},{name:'stable',post:0},{name:'path',post:0},{post:0}];
  assert.deepEqual(leftOfOrder(order,rows,false),['farm','stable']);
  assert.deepEqual(leftOfOrder(order,rows,true),[]);
  assert.deepEqual(leftOfOrder(order,rows.slice(0,3),true),['stable']);
}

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
  assert.deepEqual(unpackWay(row.way), [{x: row.doorX, z: row.doorZ}], 'nobody lays a road to it: its own start at its door')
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
  const wide = withOutposts(here, [row], work => work === hallAt(0) ? under : undefined, height), o = outpostOf(wide, hallAt(0))
  assert.equal(withOutposts(here, [], () => undefined, height), here)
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
  const aside = besideOf(wide, o)
  assert.ok(!aside(row.doorX, row.doorZ))
  // A road from before there were pieces, a cell wide, is laid as it was: one block to a cell, on ground as good as level with it.
  const [ox, oz] = [[0, 1], [1, 0], [0, -1], [-1, 0]][site.front], old = {...row, way: packWay(Array.from({length: 12}, (_, i) => ({x: row.doorX + ox * (11 - i), z: row.doorZ + oz * (11 - i)})))}
  const road = roadOn(room, seed, here, old)
  for (const c of road?.cubes ?? []) { assert.ok(Math.abs(height(c.x, c.z) - c.y) < 0.35); assert.ok(!low.has(c.x + ',' + c.z), 'and ends at its door') }
  laid += !!road
  // What goes up round it, and from the gates of the hall, by the very same rules.
  const has = road && places % 2 ? {row: old, raised, road} : {row, raised}
  if (!halls.has(here)) for (const post of [row, undefined]) {
    const town = rooted(seed, here, all, [has]), t = town.tally
    for (const name of ['house', 'farm', 'barracks', 'smelter']) town.grow(name, post)
    if (!post) halls.add(here)
    const sum = post ? round : hall
    for (const k of ['lots', 'roads', 'paths', 'ticks']) sum[k] += t[k]
    round.far = Math.max(round.far, t.far); alone += !t.lots
  }
  if (made < 3) {
    const town = rooted(seed, here, all, [{row, raised}]); if (!town.grow('house', row)) return
    const now = town.town(), all3 = town.works.flatMap(w => w.cubes); made++
    cases.push('land ' + made)
    for (const [index, name, {cubes}] of [[0, 'hall', {cubes: [{id: 700, x: row.x + 3, y: 90, z: row.z, turns: 0}]}], ...town.works.map(w => [hallAt(w.row.n), w.row.name ?? 'outpost', w])])
      cases.push(['work', here.name + '/' + index, here.name, name, index, cubes.map(c => [c.id, c.x, c.y, c.z, c.turns].join(',')).join(';')].join(' '))
    const xs = all3.map(c => c.x), zs = all3.map(c => c.z)
    for (let x = Math.min(...xs) - 1; x <= Math.max(...xs) + 1; x++) for (let z = Math.min(...zs) - 1; z <= Math.max(...zs) + 1; z++)
      if (now.raised(x, z) !== undefined || (x + z) % 7 === 0) cases.push(['ground', x, z, now.raised(x, z) ?? 'none', height(x, z)].join(' '))
    cases.push('done')
  }
}
let alone = 0, made = 0
const none = () => ({lots: 0, roads: 0, paths: 0, ticks: 0, far: 0}), round = none(), hall = none(), halls = new Set()
// PART=1/4 is the first quarter of them, for a few at once.
const [part, parts] = (process.env.PART ?? '1/1').split('/').map(Number), worlds = [...COAST, ...Array.from({length: 8}, (_, i) => i + 1)].filter((_, i) => i % parts === part - 1), whole = parts === 1
for (const seed of worlds) {
  const all = townsOf(seed)
  for (const here of all) for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    const {x, z, size: n} = here.site, wants = [{what: 'stone', need: 1, spots: [{x: x + n / 2 + dx * 170, z: z + n / 2 + dz * 170}]}]
    put(seed, here, all, wants)
  }
}
if (whole) assert.ok(fronts.every(n => n > 2), 'with doors on every side: ' + fronts)
if (whole) assert.ok(uneven > 5 && feet > 0, 'on uneven ground too')
if (whole) assert.ok(laid > 5, 'with roads from before: ' + laid)
if (whole) assert.ok(round.lots > 3 && round.roads > round.lots && round.far > 15, 'and room round them for more: ' + JSON.stringify({halls: halls.size, round, alone}))
assert.ok(hall.lots > halls.size && hall.roads && hall.paths, 'as round the halls: ' + JSON.stringify(hall))
if (casesOut) fs.writeFileSync(casesOut, cases.join('\n') + '\n')
console.log('PASS country: ' + places + ' outposts on ' + worlds.length + ' worlds, doors north, east, south and west ' + fronts.join(', ') + ', ' + uneven + ' on feet over uneven ground, ' +
  'their land read in up to ' + most + ' turns; ' + round.lots + ' buildings round them on ' + round.roads + ' pieces of road and ' + round.paths + ' of path, ' + hall.lots + ' round ' + halls.size + ' halls on ' + hall.roads + ' and ' + hall.paths)
