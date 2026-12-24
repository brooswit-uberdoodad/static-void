// Towns on land left as it is (towns.ts natural): no square is levelled and no wall goes round it. The hall stands where
// it needs little footing, and the town's own buildings come along the roads from its door as they do round an outpost.
//   1. What a pack may say of it, and what it leaves alone: a world of any other seed is to the byte what it was.
//   2. On both natural worlds the ground under every town is as the land has it, and its hall and all of its own order stand on
//      it: held to all that holds for an outpost's roads and buildings (fixtures/roots.cjs), up steps and slopes.
//   3. In a room: a first day with as many works standing as elsewhere, people, stores, all seven resources accounted for on
//      every tick; it builds on in its order, sends out for an outpost, and that grows too. Saved and opened again it is the same.
//   4. With the hall in ruins from the first day somebody still learns to build, and begins on it.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-natural.test.cjs [land|ruin|alpha|beta]
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs'), only = process.argv[2], notes = []
const given = {gather: true, coast: true, outposts: true, grows: true, grades: true, fences: true, hall: 2, change: p => {
  p.towns.raid = {size: 2, first: 36000, for: 200}
  for (const d of p.towns.deposits) if (d.resource === 'stone') d.each = 5000 // the footings of a whole town take more of it
}}
const stage = homes({...given, natural: true}), {towns, check, open, out, COAST} = stage
const load = name => require(out + '/check/' + name + '.js')
const c = load('country'), {landChunk, townsOf} = load('survey'), {isStreet} = load('streets')
const own = towns.order.filter(name => name !== 'ring' && name !== 'hall')
check(towns)

function land() {
  const bad = (more, why) => assert.throws(() => require(homes({...given, natural: true, ...more}).out + '/check/survey.js'), why)
  for (const natural of [{seeds: []}, {seeds: [5]}, {}]) bad({change: p => { given.change(p); p.towns.natural = natural }}, /natural seeds must/)
  bad({change: p => { p.formerSeeds = [COAST[0]]; p.terrain.profile.seeds = [COAST[1]] }}, /natural must leave the formerSeeds/)
  bad({grades: false, fences: false}, /natural takes grades/)
  // Whatever else there is stays as it was.
  const before = homes(given), was = require(before.out + '/check/survey.js')
  for (const t of was.townsOf(7)) for (const [i, j] of [[0, 0], [1, 1]]) {
    const at = [t.site.x, t.site.z].map((v, k) => Math.floor(v / 16) + [i, j][k]); assert.deepEqual(landChunk('alpha', 7, ...at), was.landChunk('alpha', 7, ...at))
  }
  const {rooted, under, ground} = require('./fixtures/roots.cjs')(stage)
  for (const seed of COAST) {
    const raw = townsOf(seed), height = ground(seed)
    assert.deepEqual(raw.map(t => [t.name, t.natural]), was.townsOf(seed).map(t => [t.name, {x: t.site.x, z: t.site.z, size: t.site.size}]), 'where it would be')
    const all = raw.map(t => c.settle('alpha', seed, t, []))
    for (const [i, here] of all.entries()) {
      const {x, z, size} = here.natural, hall = c.hallFor('alpha', seed, raw[i]), at = []
      for (let a = 0; a < size; a += 3) for (let b = 0; b < size; b += 3) at.push(height(x + a, z + b))
      assert.ok(hall, 'it has a hall'); assert.equal(hall, c.hallFor('alpha', seed, raw[i])); assert.equal(c.settle('alpha', seed, raw[i], [hall]), here, 'the same before it is saved and after')
      assert.deepEqual([here.site.x, here.site.z, here.site.size], [hall.doorX, hall.doorZ, 0]); assert.ok(Math.hypot(hall.x - x - size / 2, hall.z - z - size / 2) <= size / 2)
      const town = rooted(seed, here, all, [{row: hall, raised: c.raiseLot('alpha', seed, here, hall)}]), built = own.filter(name => town.grow(name))
      town.held()
      assert.ok(built.length >= own.length - 1, here.name + ' of ' + seed + ' has room for its own: ' + built)
      const t = town.tally; notes.push(here.name + ' of ' + seed + ': ' + built.length + ' of ' + own.length + ' on ground from ' + Math.min(...at).toFixed(1) + ' to ' + Math.max(...at).toFixed(1) + ' with ' + t.footing + ' footings, ' + t.stairs + ' rows of steps')
    }
  }
}

function play(room) {
  const w = open(room), {db} = w, seconds = () => Number(w.clock / 1_000_000n), lots = name => [...db.lot.iter()].filter(l => l.town === room + '/' + name && !isStreet(l.name)).sort((a, b) => a.n - b.n)
  w.until('a first day', 60, () => w.sites.every(s => w.town(s.name)?.born))
  for (const {name} of w.sites) {
    assert.deepEqual(lots(name).map(l => l.name), ['hall', ...own.slice(0, towns.start.built / 2 - 1)], 'what it begins with'); assert.ok(w.works(name).every(k => k.finished && !k.missing && k.index >= c.OUT)); assert.equal(w.town(name).next, 0)
    assert.ok(w.people(name).length)
  }
  const done = () => w.sites.some(({name}) => { const all = w.works(name).filter(k => k.finished).map(k => k.name); return own.every(n => all.filter(o => o === n).length >= own.filter(o => o === n).length) })
  w.until('all of its own order', 8000, done, w.books); notes.push(room + ': its own by ' + seconds() + ' s')
  w.until('an outpost', 4000, () => w.sites.some(s => w.works(s.name, 'outpost').some(k => k.finished)), w.books); notes.push('an outpost by ' + seconds() + ' s')
  // Saved, and opened by the next version: all there, and it goes on.
  const next = open(room, {from: w}), rows = o => [...o.db.lot.iter()].map(l => ({...l})); assert.deepEqual(rows(next), rows(w)); const [work] = next.works(w.sites[0].name, 'hall')
  next.raze(work); next.until('its hall is put up again', 4000, () => !next.works(w.sites[0].name, 'hall')[0].missing, next.books)
}
/** With its hall in ruins from the first day, and nobody yet who builds: whoever learns to does all the same, and begins on it. */
function ruin() {
  const w = open('beta'), {name} = w.sites[0], hall = () => w.works(name, 'hall')[0]
  w.until('a first day', 60, () => !!w.town(name)?.born)
  w.raze(hall()); const all = hall().missing
  w.until('somebody who builds', 150, () => w.people(name, 'worker').length > 0, w.books)
  w.until('some of it stands again', 300, () => hall().missing < all, w.books); notes.push('a hall in ruins is begun on by ' + Number(w.clock / 1_000_000n) + ' s')
}
for (const [name, run] of [['land', land], ['ruin', ruin], ['alpha', () => play('alpha')], ['beta', () => play('beta')]]) if (!only || only === name) run()
console.log('PASS towns natural: ' + notes.join('; '))
