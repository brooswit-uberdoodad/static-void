// What a town builds round its outposts (country.ts chooseLot, townsfolk.ts grow), in a room.
//   1. From the day an outpost stands with its road, ordinary buildings of the town go up round
//      it, by the same hands and from the same stores: every tick all seven resources are
//      accounted for (fixtures/homes.cjs). Each fronts a road that leads to the outpost, clear of
//      everything else, and none is begun before its road is laid.
//   2. They are the town's: their beds are its people's.
//   3. Knocked down, they are put up again at their price.
//   4. A room saved by a game whose outposts stayed alone keeps all it has, and grows round them.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-grown.test.cjs [alpha|beta]
'use strict'
const assert = require('node:assert/strict'), {isDeepStrictEqual} = require('node:util')
const homes = require('./fixtures/homes.cjs'), quiet = p => { p.towns.raid = {size: 2, first: 36000, for: 200} }
const given = {gather: true, coast: true, outposts: true, change: quiet}
const {towns, check, open, out} = homes({...given, grows: true})
const {hallAt, outpostAt, roadAt, unpackWay} = require(out + '/check/country.js'), {unpackBlocks} = require(out + '/check/masonry.js')
const rules = towns.outposts, notes = [], seconds = w => Number(w.clock / 1_000_000n), off = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
check(towns)
const workOf = (w, town, index) => w.db.townWork.key.find(town + '/' + index)
const lotsOf = w => [...w.db.lot.iter()].sort((a, b) => a.n - b.n)
const plain = (r, by, c) => c.x >= r.minX - by && c.x <= r.maxX + by && c.z >= r.minZ - by && c.z <= r.maxZ + by
const blocksOf = (w, key) => unpackBlocks(w.db.townPlan.key.find(key)?.blocks ?? '')

function watchOf(w) {
  const known = new Set(lotsOf(w).map(l => l.key))
  return () => {
    w.books()
    for (const l of w.db.lot.iter()) {
      if (known.has(l.key)) { if (workOf(w, l.town, hallAt(l.n))) assert.ok(workOf(w, l.town, roadAt(l.n))?.finished, 'its road comes first'); continue }
      known.add(l.key)
      const post = [...w.db.outpost.iter()].find(o => o.town === l.town && o.n === l.post), others = [...w.db.outpost.iter(), ...w.db.lot.iter()].filter(o => o.key !== l.key)
      assert.ok(workOf(w, l.town, hallAt(post.n)).finished && workOf(w, l.town, roadAt(post.n)).finished, 'round one that stands, with its road')
      assert.ok(rules.grows.order.includes(l.name)); assert.ok(off(l, post) <= rules.grows.near)
      for (const o of others) for (let x = l.minX; x <= l.maxX; x++) for (let z = l.minZ; z <= l.maxZ; z++) assert.ok(!plain(o, rules.grows.gap, {x, z}), l.key + ' is clear of ' + o.key)
      const roads = [{x: post.doorX, z: post.doorZ}, ...blocksOf(w, l.town + '/' + roadAt(post.n)), ...others.filter(o => o.post === l.post && o.town === l.town).flatMap(o => unpackWay(o.way))], way = unpackWay(l.way)
      assert.ok(roads.some(c => c.x === way[0].x && c.z === way[0].z), 'off one of its roads'); assert.deepEqual([way.at(-1).x, way.at(-1).z], [l.doorX, l.doorZ])
      assert.ok(lotsOf(w).filter(o => o.town === l.town && o.post === l.post).length <= rules.grows.most)
    }
  }
}
const stands = (w, l) => !!workOf(w, l.town, hallAt(l.n))?.finished

const near = (w, l) => lotsOf(w).filter(o => o.town === l.town && o.post === l.post && stands(w, o))
/** Until some outpost has this many round it, and what they are for is in use: a bed, or a job. */
function grows(w, many, long) {
  w.until(many + ' buildings round one outpost', long, () => lotsOf(w).some(l => near(w, l).length >= many), watchOf(w))
  const [l] = lotsOf(w).filter(l => near(w, l).length >= many), all = near(w, l)
  assert.equal(new Set(all.map(o => o.name)).size, all.length, 'not all the same')
  notes.push(w.room + ': ' + all.map(o => o.name).join(', ') + ' round ' + l.town.split('/')[1] + "'s by " + seconds(w) + ' s, ' + Math.round(off(l, siteOf(w, l.town))) + ' cells from its hall')
  return all
}
const siteOf = (w, town) => { const {site} = w.sites.find(s => town.endsWith('/' + s.name)); return {x: site.x + site.size / 2, z: site.z + site.size / 2} }

function play(room) {
  const w = open(room), all = grows(w, 2, 5200), {db} = w, name = all[0].town.split('/')[1]
  // One town: what stands there counts for it as what stands at home does.
  const beds = w.works(name).filter(k => k.finished).reduce((n, k) => n + (towns.buildings[k.name]?.homes ?? 0), 0)
  assert.ok(w.people(name).length <= beds, 'no more people than beds, wherever those are')
  for (const l of all) {
    const work = workOf(w, l.town, hallAt(l.n)), road = workOf(w, l.town, roadAt(l.n)), blocks = blocksOf(w, work.key)
    assert.ok(work.finished && road.finished && !work.missing && blocks.length > 50, 'all of it is there')
    assert.ok(blocks.every(c => plain(l, 0, c)))
  }
  // Knocked down: up again, block by block, by its own.
  const v = open(room, {from: w}), l = all[0], work = workOf(v, l.town, hallAt(l.n)); v.raze(work)
  assert.ok(workOf(v, l.town, hallAt(l.n)).missing)
  v.until('it is put up again', 1500, () => !workOf(v, l.town, hallAt(l.n)).missing, watchOf(v))
}
function saved(room) {
  const before = homes(given), old = before.open(room); old.until('outposts', 2600, () => old.sites.every(s => workOf(old, room + '/' + s.name, roadAt(0))?.finished), old.books)
  const keep = db => ({blocks: [...db.townBlocks.iter()].map(s => [s.key, s.state]), folk: [...db.folk.iter()].map(f => [f.key, f.unit, f.town]), outposts: [...db.outpost.iter()].map(o => ({...o})), posted: [...db.posted.iter()].map(p => ({...p})),
    works: [...db.townWork.iter()].map(k => [k.key, k.finished]), stumps: [...db.felling.iter()].map(f => [f.key, f.left])})
  // At a moment when nobody is about to put a block down, whichever build goes on from there.
  const still = () => { const next = before.open(room, {from: old}); next.run(0.1); return isDeepStrictEqual(keep(next.db), keep(old.db)) }
  for (let i = 0; !still(); i++) { assert.ok(i < 40, 'a quiet moment'); old.run(0.5) }
  const w = open(room, {from: old}), was = keep(w.db), had = w.sites.map(s => w.stores(s.name)), plans = [...w.db.townPlan.iter()].map(p => [p.key, p.blocks, p.full])
  assert.equal(lotsOf(w).length, 0); w.run(0.1)
  assert.deepEqual(keep(w.db), was, 'all of it is kept'); assert.deepEqual(w.sites.map(s => w.stores(s.name)), had)
  grows(w, 1, 2600)
  for (const [key, blocks, full] of plans) { const p = w.db.townPlan.key.find(key); assert.ok(p.blocks === blocks && p.full === full, 'laid as it was: ' + key) }
  notes.push('so does a saved ' + room)
}
const only = process.argv[2]
for (const [name, run] of [['alpha', () => play('alpha')], ['beta', () => play('beta')], ['saved', () => saved('beta')]]) if (!only || only === name) run()
console.log('PASS towns grown: ' + notes.join('; '))
