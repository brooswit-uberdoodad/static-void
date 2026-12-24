// What a town builds round its outposts (country.ts chooseLot, townsfolk.ts grow), in a room.
//   1. From the day an outpost stands, ordinary buildings of the town go up round it, by the same hands and from the
//      same stores: every tick all seven resources are accounted for (fixtures/homes.cjs). Its roads start at its own
//      door, and nothing joins them to the town. Each piece of road and path is a work like any other, paid for, laid and
//      finished before the building at its end is begun (streets.ts).
//   2. They are the town's: their beds are its people's.
//   3. Knocked down, they are put up again at their price, a piece of road as much as a house.
//   4. A room saved by a game whose outposts stayed alone keeps all it has, and grows round them.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-grown.test.cjs [alpha|beta]
'use strict'
const assert = require('node:assert/strict'), {isDeepStrictEqual} = require('node:util')
const homes = require('./fixtures/homes.cjs'), quiet = p => { p.towns.raid = {size: 2, first: 36000, for: 200} }
const given = {gather: true, coast: true, outposts: true, change: quiet}
const {towns, check, open, out} = homes({...given, grows: true})
const {hallAt, pieceOf} = require(out + '/check/country.js'), {isStreet, rowsOf} = require(out + '/check/streets.js'), {unpackBlocks} = require(out + '/check/masonry.js')
const rules = towns.outposts, notes = [], seconds = w => Number(w.clock / 1_000_000n), off = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
check(towns)
const workOf = (w, town, index) => w.db.townWork.key.find(town + '/' + index)
const rowsIn = w => [...w.db.lot.iter()].sort((a, b) => a.n - b.n), lotsOf = w => rowsIn(w).filter(l => !isStreet(l.name))
/** The cells of a piece of road or path. */
const cellsOf = l => rowsOf(pieceOf(l)).flat()
const plain = (r, by, c) => c.x >= r.minX - by && c.x <= r.maxX + by && c.z >= r.minZ - by && c.z <= r.maxZ + by
const blocksOf = (w, key) => unpackBlocks(w.db.townPlan.key.find(key)?.blocks ?? '')

function watchOf(w) {
  const known = new Set(rowsIn(w).map(l => l.key)), begun = new Set(rowsIn(w).filter(l => workOf(w, l.town, hallAt(l.n))).map(l => l.key))
  return () => {
    w.books()
    for (const l of rowsIn(w)) {
      const own = rowsIn(w).filter(o => o.town === l.town && o.post === l.post), post = [...w.db.outpost.iter()].find(o => o.town === l.town && o.n === l.post)
      if (!begun.has(l.key) && workOf(w, l.town, hallAt(l.n))) { begun.add(l.key); for (const o of own) if (o.n < l.n) assert.ok(workOf(w, l.town, hallAt(o.n))?.finished, l.key + ': what leads to it comes first') }
      if (known.has(l.key)) continue
      known.add(l.key)
      const others = [...w.db.outpost.iter(), ...lotsOf(w)].filter(o => o.key !== l.key), pieces = own.filter(o => isStreet(o.name))
      assert.ok(workOf(w, l.town, hallAt(post.n)).finished, 'round one that stands')
      if (isStreet(l.name)) { for (const c of cellsOf(l)) for (const o of others) assert.ok(!plain(o, 0, c), l.key + ' is on no plot'); continue }
      assert.ok(rules.grows.order.includes(l.name)); assert.ok(off(l, post) <= rules.grows.near)
      for (const o of others) for (let x = l.minX; x <= l.maxX; x++) for (let z = l.minZ; z <= l.maxZ; z++) assert.ok(!plain(o, rules.grows.gap, {x, z}), l.key + ' is clear of ' + o.key)
      // Its path comes to its door, off a road that comes from the outpost's, and none of it from anywhere else.
      const on = new Set([post.doorX + ',' + post.doorZ]), all = new Map(pieces.flatMap(p => cellsOf(p).map(c => [c.x + ',' + c.z, p.name])))
      assert.ok(all.get([...on][0]) === 'road', 'a road starts at the door of the outpost')
      for (const k of on) { const [x, z] = k.split(',').map(Number); for (const o of [[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]].map(String)) if (all.has(o)) on.add(o) }
      assert.equal(on.size, all.size, 'all in one')
      assert.ok([[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([i, j]) => all.get((l.doorX + i) + ',' + (l.doorZ + j)) === 'path'), l.key + ' fronts a path')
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
    const work = workOf(w, l.town, hallAt(l.n)), blocks = blocksOf(w, work.key)
    assert.ok(work.finished && !work.missing && blocks.length > 50, 'all of it is there')
    assert.ok(blocks.every(c => plain(l, 0, c)))
  }
  // Knocked down: up again, block by block, by its own.
  const v = open(room, {from: w}), both = [all[0], rowsIn(v).find(l => l.name === 'road'), rowsIn(v).find(l => l.name === 'path')], down = () => both.filter(l => workOf(v, l.town, hallAt(l.n)).missing).length
  for (const l of both) v.raze(workOf(v, l.town, hallAt(l.n)))
  assert.equal(down(), 3); v.until('they are put up again', 1500, () => !down(), watchOf(v))
}
function saved(room) {
  const before = homes(given), old = before.open(room); old.until('outposts', 2600, () => old.sites.every(s => workOf(old, room + '/' + s.name, hallAt(0))?.finished), old.books)
  const keep = db => ({blocks: [...db.townBlocks.iter()].map(s => [s.key, s.state]), folk: [...db.folk.iter()].map(f => [f.key, f.unit, f.town]), outposts: [...db.outpost.iter()].map(o => ({...o})), posted: [...db.posted.iter()].map(p => ({...p})),
    works: [...db.townWork.iter()].map(k => [k.key, k.finished]), stumps: [...db.felling.iter()].map(f => [f.key, f.left])})
  // At a moment when nobody is about to put a block down, whichever build goes on from there.
  const still = () => { const next = before.open(room, {from: old}); next.run(0.1); return isDeepStrictEqual(keep(next.db), keep(old.db)) }
  for (let i = 0; !still(); i++) { assert.ok(i < 40, 'a quiet moment'); old.run(0.5) }
  const w = open(room, {from: old}), was = keep(w.db), had = w.sites.map(s => w.stores(s.name)), plans = [...w.db.townPlan.iter()].map(p => [p.key, p.blocks, p.full])
  assert.equal(rowsIn(w).length, 0); w.run(0.1)
  assert.deepEqual(keep(w.db), was, 'all of it is kept'); assert.deepEqual(w.sites.map(s => w.stores(s.name)), had)
  grows(w, 1, 2600)
  for (const [key, blocks, full] of plans) { const p = w.db.townPlan.key.find(key); assert.ok(p.blocks === blocks && p.full === full, 'laid as it was: ' + key) }
  notes.push('so does a saved ' + room)
}
const only = process.argv[2]
for (const [name, run] of [['alpha', () => play('alpha')], ['beta', () => play('beta')], ['saved', () => saved('beta')]]) if (!only || only === name) run()
console.log('PASS towns grown: ' + notes.join('; '))
