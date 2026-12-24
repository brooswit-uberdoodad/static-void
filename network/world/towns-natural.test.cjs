// Towns on land left as it is (towns.ts natural): no square is levelled and no wall goes round it. The hall stands where
// it needs little footing, and the town's own buildings come along the roads from its door as they do round an outpost.
//   1. What a pack may say of it, and what it leaves alone: a world of any other seed is to the byte what it was.
//   2. On both natural worlds the ground under every town is as the land has it, and its hall and all of its own order stand on
//      it: held to all that holds for an outpost's roads and buildings (fixtures/roots.cjs), up steps and slopes.
//   3. In a room: a first day with as many works standing as elsewhere, people, stores, all seven resources accounted for on
//      every tick; it builds on in its order, sends out for an outpost, and that grows too. Saved and opened again it is the same.
//   4. With the hall in ruins from the first day somebody still learns to build, and begins on it.
//   5. A room in use on a seed still in the list keeps its ground, blocks, people, stores, learners and felled trees when natural
//      seeds come into the list, also one from before a room's seed was saved.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-natural.test.cjs [land|saved|ruin|alpha|beta]
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs'), only = process.argv[2], notes = []
const given = {gather: true, coast: true, outposts: true, grows: true, grades: true, fences: true, hall: 2, change: p => {
  p.towns.raid = {size: 2, first: 36000, for: 200}
  for (const d of p.towns.deposits) if (d.resource === 'stone') d.each = 5000 // the footings of a whole town take more of it
}}
const stage = homes({...given, natural: true}), {towns, check, open, out, COAST, NATURAL} = stage
const load = name => require(out + '/check/' + name + '.js')
const c = load('country'), {landChunk, townsOf} = load('survey'), {isStreet} = load('streets')
const own = towns.order.filter(name => name !== 'ring' && name !== 'hall')
check(towns)

function land() {
  const bad = (more, why) => assert.throws(() => require(homes({...given, natural: true, ...more}).out + '/check/survey.js'), why)
  for (const natural of [{seeds: []}, {seeds: [5]}, {}]) bad({change: p => { given.change(p); p.towns.natural = natural }}, /natural seeds must be some/)
  // A number a room may be on already is never a natural one, and a natural one is nothing else.
  bad({change: p => { p.towns.natural.seeds.push(COAST[0]) }}, /natural seeds must be new ones/)
  bad({change: p => { p.towns.natural.seeds.pop() }}, /are for towns natural/)
  bad({change: p => { delete p.towns.natural }}, /are for towns natural/)
  bad({change: p => { p.formerSeeds = [NATURAL[0]]; p.terrain.profile.seeds = COAST }}, /natural must leave the formerSeeds/)
  bad({grades: false, fences: false}, /natural takes grades/)
  // Whatever else there is stays as it was.
  const before = homes(given), was = require(before.out + '/check/survey.js')
  for (const seed of [7, COAST[0]]) for (const t of was.townsOf(seed)) for (const [i, j] of [[0, 0], [1, 1]]) {
    const at = [t.site.x, t.site.z].map((v, k) => Math.floor(v / 16) + [i, j][k]); assert.deepEqual(landChunk('alpha', seed, ...at), was.landChunk('alpha', seed, ...at))
  }
  const {rooted, under, ground} = require('./fixtures/roots.cjs')(stage)
  for (const seed of NATURAL) {
    const raw = townsOf(seed), height = ground(seed)
    assert.deepEqual(raw.map(t => [t.name, t.natural]), raw.map(t => [t.name, {x: t.site.x, z: t.site.z, size: t.site.size}]), 'the square it would have')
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
/** A room in use on a seed that is still in the list, when the game puts natural ones before it: it keeps its levelled ground and all it has. */
function saved() {
  const before = homes(given)
  for (const room of ['alpha', 'beta']) {
    const w = before.open(room), {db} = w, had = () => w.sites.map(s => w.town(s.name))
    assert.ok(COAST.includes(w.seed))
    w.until('some of everything', 1500, () => db.felling.count() && db.hiring.count() + db.training.count() && had().some(t => t?.next > towns.start.built) && w.sites.some(s => w.people(s.name, 'worker').length) && [...db.townStock.iter()].some(s => s.amount), w.books)
    const rows = o => Object.fromEntries(['roomSeed', 'town', 'townSite', 'townWork', 'townPlan', 'townBlocks', 'townStock', 'felling', 'growth', 'training', 'hiring', 'folk', 'burden', 'lot'].map(t => [t, new Map([...o.db[t].iter()].map(r => [r.key ?? r.roomId, {...r}]))]))
    const kept = rows(w)
    // The second room was saved when only its place in the list was.
    if (room === 'beta') db.roomSeed.roomId.delete(room)
    const next = open(room, {from: w})
    next.seed = w.seed; next.sites = next.survey.townsOf(w.seed); next.natural = false
    const laid = () => { let n = 0; for (const [key, b] of kept.townBlocks) { const now = next.db.townBlocks.key.find(key); assert.ok(now, key + ' is still there'); for (let i = 0; i < b.state.length; i++) { if (b.state[i] !== '0') n++; assert.ok(b.state[i] === '0' || now.state[i] !== '0', 'a block of ' + key) } } return n }
    next.run(1)
    assert.equal(next.db.roomSeed.roomId.find(room).seed, w.seed, 'on the seed it had')
    const now = rows(next)
    for (const t of ['townSite', 'townPlan']) assert.deepEqual(now[t], kept[t], t)
    for (const t of ['town', 'townWork', 'felling', 'training', 'hiring', 'folk', 'lot']) for (const key of kept[t].keys()) assert.ok(now[t].has(key) || t === 'training' || t === 'hiring', t + ' ' + key)
    for (const [key, t] of kept.town) { assert.equal(now.town.get(key).plan, t.plan); assert.ok(now.town.get(key).next >= t.next, 'not founded again') }
    for (const [key, f] of kept.felling) assert.ok(now.felling.get(key).left <= f.left, 'a tree chopped is chopped')
    const n = laid(), next0 = had().map(t => t.next); next.until('more is built', 1500, () => next.sites.some((s, i) => next.town(s.name).next > next0[i]), next.books); laid()
    notes.push(room + ' on seed ' + w.seed + ' keeps its ' + n + ' blocks, ' + kept.folk.size + ' people and ' + kept.felling.size + ' felled trees')
    // Only whoever hosts it anew gets the new land.
    for (const e of [...next.db.explorer.iter()]) next.db.explorer.identity.delete(e.identity); next.api.joinRoom(next.host, {roomId: room, intent: 'host'}); assert.ok(NATURAL.includes(next.db.roomSeed.roomId.find(room).seed))
  }
}
for (const [name, run] of [['land', land], ['saved', saved], ['ruin', ruin], ['alpha', () => play('alpha')], ['beta', () => play('beta')]]) if (!only || only === name) run()
console.log('PASS towns natural: ' + notes.join('; '))
