// Towns on land left as it is (towns.ts natural): no square is levelled and no wall goes round it. The hall stands where
// it needs little footing, and the town's own buildings come along the roads from its door as they do round an outpost.
//   1. What a pack may say of it, and what it leaves alone: a world of any other seed is to the byte what it was.
//   2. On both natural worlds the ground under every town is as the land has it, and its hall and all of its own order stand on
//      it: held to all that holds for an outpost's roads and buildings (fixtures/roots.cjs), up steps and slopes.
//   3. In a room: a first day with as many works standing as elsewhere, people, stores, all seven resources accounted for on
//      every tick; it builds on in its order, sends out for an outpost, and that grows too. Saved and opened again it is the same.
//   4. With the hall in ruins from the first day somebody still learns to build, and begins on it.
//   5. A room in use keeps its ground, blocks, people, stores, learners and felled trees when natural seeds come into the list, also
//      when its own is one of them. Any number a pack could list before is still good, and is only natural where the pack says so.
//   6. The same for rooms on low and high numbers, with the seed saved or only its place in the list, natural ones put first, last
//      or the very same: through another publish, a switch and a new host. A natural room is natural whatever the list says later.
//   7. Whoever stands right where a hall's steps begin on open ground goes on from there.
//   8. A worker with the foot of a hall's wall still to be laid where they stand, right by its door but with no way to it, gets out, and the hall is whole again.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-natural.test.cjs [land|kept|saved|ruin|steps|shut|alpha|beta]
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs'), only = process.argv[2], notes = []
const given = {gather: true, coast: true, outposts: true, grows: true, grades: true, fences: true, hall: 2, change: p => {
  p.towns.raid = {size: 2, first: 36000, for: 200}
  for (const d of p.towns.deposits) if (d.resource === 'stone') d.each = 5000 // the footings of a whole town take more of it
}}
const stage = homes({...given, natural: true}), {towns, check, open, out, COAST, NUMBERS, NATURAL} = stage
const load = name => require(out + '/check/' + name + '.js')
const c = load('country'), {landChunk, townsOf} = load('survey'), {isStreet} = load('streets')
const own = towns.order.filter(name => name !== 'ring' && name !== 'hall')
check(towns)

function land() {
  const bad = (more, why) => assert.throws(() => require(homes({...given, natural: true, ...more}).out + '/check/survey.js'), why)
  for (const natural of [{seeds: []}, {seeds: [5]}, {}]) bad({change: p => { given.change(p); p.towns.natural = natural }}, /natural seeds must be some/)
  bad({change: p => { delete p.formerSeeds }}, /natural needs formerSeeds/)
  bad({grades: false, fences: false}, /natural takes grades/)
  // Whatever else there is stays as it was.
  const before = homes(given), was = require(before.out + '/check/survey.js')
  for (const seed of [7, 2 ** 31 + 7, 2 ** 32 - 1, COAST[0]]) for (const t of was.townsOf(seed)) for (const [i, j] of [[0, 0], [1, 1]]) {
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
const SWITCH = 100, plain = {...given, coast: false}, listed = (seeds, natural) => homes({...plain, change: p => {
  given.change(p); p.seeds = seeds; if (natural) { p.formerSeeds = [LOW, HIGH]; p.towns.natural = {seeds: natural} }
}}), LOW = 5, HIGH = 2 ** 31 + 5, NEW = [77, 2 ** 31 + 77]
/** What a list with natural seeds in it does to rooms from before: nothing, until somebody hosts them anew or switches. */
function kept() {
  const old = listed([LOW, HIGH]), first = listed([...NEW, LOW, HIGH], NEW), last = listed([LOW, HIGH, ...NEW], NEW), same = listed([LOW, HIGH], [LOW, HIGH]), one = listed([LOW, HIGH], [HIGH])
  const parts = w => Object.fromEntries(['room', 'roomSeed', 'roomNatural', 'chunk', 'town', 'townSite', 'townPlan', 'townWork', 'townBlocks', 'lot'].map(t => [t, new Map([...w.db[t].iter()].map(r => [r.key ?? r.roomId, {...r}]))]))
  const ground = w => [...w.db.chunk.iter()].map(r => JSON.parse(r.payload))
  const goes = (w, natural, number, why) => {
    assert.deepEqual([w.db.roomSeed.roomId.find(w.room).seed, !!w.db.roomNatural.roomId.find(w.room), w.natural], [number, natural, natural], why)
    assert.ok(w.sites.every(s => !!s.natural === natural), why); assert.ok(ground(w).length && ground(w).every(c => c.seed === number && !!c.natural === natural), why)
  }
  const again = (stage, w) => { const n = stage.open(w.room, {from: w}); n.run(1); return n }
  const stays = (stage, w, natural, why) => {
    const was = parts(w), n = again(stage, w), now = parts(n)
    goes(n, natural, w.seed % 2 ** 32, why)
    for (const t of ['chunk', 'townSite', 'townPlan']) for (const [key, row] of was[t]) assert.deepEqual(now[t].get(key), row, why + ': ' + key)
    for (const t of ['town', 'townWork', 'townBlocks', 'lot']) for (const key of was[t].keys()) assert.ok(now[t].has(key), why + ': ' + key)
    for (const [key, t] of was.town) { const u = now.town.get(key); assert.ok(u.born === t.born && u.next >= t.next && parseInt(u.plan) === w.seed && (u.next > t.next || u.plan === t.plan), why + ': not founded again') }
    return n
  }
  const anew = (stage, w) => {
    const n = stage.open(w.room, {from: w}); n.api.leave(n.host); n.api.joinRoom(n.host, {roomId: w.room, intent: 'host'})
    const o = again(stage, n); o.until('a first day', 60, () => o.sites.every(s => o.town(s.name)?.born)); return o
  }
  for (const [room, number] of [['alpha', LOW], ['beta', HIGH]]) {
    const w = old.open(room); w.until('a first day', 60, () => w.sites.every(s => w.town(s.name)?.born)); goes(w, false, number, 'before')
    for (const seedless of [false, true]) {
      if (seedless) { w.db.roomSeed.roomId.delete(room); w.seed = number }
      for (const [how, stage] of Object.entries({old, first, last, same, one})) {
        const why = room + ' with ' + how + (seedless ? ', from its place in the list' : ''), n = stays(stage, w, false, why)
        stays(old, stays(stage, n, false, why + ', twice'), false, why + ', and back')
      }
    }
    w.db.roomSeed.insert({roomId: room, seed: number})
    // A new host gets what the list says, on the same number too, and that is as lasting.
    const [i] = [room === 'beta' ? 1 : 0], fresh = anew(first, w), over = anew(same, w), not = anew(last, w), some = anew(one, w)
    goes(fresh, true, NEW[i], 'a new one'); goes(over, true, number, 'the same number'); goes(not, false, number, 'not a natural one'); goes(some, number === HIGH, number, 'one of two')
    for (const n of [fresh, over]) for (const [how, stage] of Object.entries({first, last, same})) stays(stage, n, true, room + ', natural, with ' + how)
    goes(anew(last, over), false, number, 'and back to levelled land')
  }
  // A switch goes to another number, or round to the very same world.
  const only = homes({...plain, change: p => { given.change(p); p.formerSeeds = p.seeds = [LOW]; p.towns.natural = {seeds: [LOW]} }}), w = old.open('alpha')
  const switched = stage => { const n = stage.open('alpha', {from: w}); n.run(1); n.api.actionIntent(n.host, {sequence: n.db.player.identity.find(n.host.sender).actionSeq + 1, choice: SWITCH}); return again(stage, n) }
  w.run(1); goes(switched(same), true, HIGH, 'on to a natural one'); goes(switched(only), false, LOW, 'the same again'); goes(switched(old), false, HIGH, 'on as before')
  notes.push('rooms on ' + LOW + ' and ' + HIGH + ' stay as they are')
}
/** A room in use when the game puts natural seeds first, one of them the seed the second room is on: it keeps its levelled ground and all it has. */
function saved() {
  const used = [COAST[0], NUMBERS[1]], before = homes({...given, change: p => { given.change(p); p.seeds.splice(0, 2, ...used); p.terrain.profile.seeds = used }})
  for (const room of ['alpha', 'beta']) {
    const w = before.open(room), {db} = w, had = () => w.sites.map(s => w.town(s.name))
    assert.equal(w.seed, used[room === 'beta' ? 1 : 0])
    w.until('some of everything', 1500, () => db.felling.count() && db.hiring.count() + db.training.count() && had().some(t => t?.next > towns.start.built) && w.sites.some(s => w.people(s.name, 'worker').length) && [...db.townStock.iter()].some(s => s.amount), w.books)
    const rows = o => Object.fromEntries(['roomSeed', 'town', 'townSite', 'townWork', 'townPlan', 'townBlocks', 'townStock', 'felling', 'growth', 'training', 'hiring', 'folk', 'burden', 'lot'].map(t => [t, new Map([...o.db[t].iter()].map(r => [r.key ?? r.roomId, {...r}]))]))
    const kept = rows(w)
    const next = open(room, {from: w})
    assert.ok(next.seed === w.seed && !next.natural)
    // All a client gets says the number in the list, whichever land it is.
    const afar = natural => {
      for (let i = 0, clock; (clock = next.db.farClock.roomId.find(room)); i++) { assert.ok(i < 100); next.api.farTurn(next.timer(next.clock), {clock}) }
      const [v] = next.api.viewDistance(next.host), land = next.api.distantLand(next.host), {seed} = next.db.roomSeed.roomId.find(room)
      assert.ok(v.seed === BigInt(seed) && v.tiles && land.length === v.tiles && land.every(t => JSON.parse(t.payload).seed === seed) && !!next.db.roomNatural.roomId.find(room) === natural, 'the land far off')
    }
    const laid = () => { let n = 0; for (const [key, b] of kept.townBlocks) { const now = next.db.townBlocks.key.find(key); assert.ok(now, key + ' is still there'); for (let i = 0; i < b.state.length; i++) { if (b.state[i] !== '0') n++; assert.ok(b.state[i] === '0' || now.state[i] !== '0', 'a block of ' + key) } } return n }
    next.run(1)
    assert.equal(next.db.roomSeed.roomId.find(room).seed, w.seed, 'on the seed it had')
    const now = rows(next)
    for (const t of ['townSite', 'townPlan']) assert.deepEqual(now[t], kept[t], t)
    for (const t of ['town', 'townWork', 'felling', 'training', 'hiring', 'folk', 'lot']) for (const key of kept[t].keys()) assert.ok(now[t].has(key) || t === 'training' || t === 'hiring', t + ' ' + key)
    for (const [key, t] of kept.town) { assert.equal(now.town.get(key).plan, t.plan); assert.ok(now.town.get(key).next >= t.next, 'not founded again') }
    for (const [key, f] of kept.felling) assert.ok(now.felling.get(key).left <= f.left, 'a tree chopped is chopped')
    afar(false)
    const n = laid(), next0 = had().map(t => t.next); next.until('more is built', 1500, () => next.sites.some((s, i) => next.town(s.name).next > next0[i]), next.books); laid()
    notes.push(room + ' on seed ' + w.seed + ' keeps its ' + n + ' blocks, ' + kept.folk.size + ' people and ' + kept.felling.size + ' felled trees')
    // Only whoever hosts it anew gets the new land.
    next.api.leave(next.host); next.api.joinRoom(next.host, {roomId: room, intent: 'host'}); assert.ok(NUMBERS.includes(next.db.roomSeed.roomId.find(room).seed) && next.db.roomNatural.roomId.find(room)); afar(true)
  }
}
/** Where its slope begins a step is as high as the ground before it, and yet that spot is of the step's own cell. */
function steps() {
  const w = open('alpha'), {db} = w, {unpackBlocks} = load('masonry'); w.until('somebody', 60, () => w.sites.every(s => w.people(s.name).length > 1))
  // The road before them would be a floor of its own: an outpost's steps are up before any road is laid out there.
  w.lose(() => { for (const k of [...db.townWork.iter()]) if (isStreet(k.name)) { for (const t of [db.townWork, db.townPlan, db.townSite]) t.key.delete(k.key); for (const s of [...db.townBlocks.iter()]) if (s.work === k.key) db.townBlocks.key.delete(s.key) } })
  const {columns} = w.api.inside.sceneOf(w.host, w.room, true), [who] = db.folk.iter()
  const feet = [...db.townWork.iter()].filter(k => k.name === 'hall').flatMap(k => unpackBlocks(db.townPlan.key.find(k.key).blocks)).flatMap(({x, z}) => {
    const col = columns(x, z), ramp = col?.spans.find(s => s.ramp && s.lo === col.base)?.ramp
    return ramp && ramp.dx + ramp.dz > 0 && !columns(x - ramp.dx, z - ramp.dz) ? [{x: x - ramp.dx / 2, z: z - ramp.dz / 2, y: col.base}] : []
  })
  assert.ok(feet.length, 'steps up from open ground')
  const at = () => db.npcBody.key.find(who.key)
  for (const f of [...db.folk.iter()]) if (f.key !== who.key) w.kill(f) // nobody else in the way of it
  for (const p of feet) {
    db.npcBody.key.update({...at(), ...p, vy: 0, grip: 0}); db.npc.key.update({...db.npc.key.find(who.key), x: Math.round(p.x), z: Math.round(p.z)}); db.route.key.delete(who.key)
    db.folk.key.update({...db.folk.key.find(who.key), job: '', at: '', leg: 0, tries: 0, nextAt: w.clock})
    w.until('off the foot of the steps at ' + [p.x, p.z, p.y], 30, () => Math.hypot(at().x - p.x, at().z - p.z) > 2)
  }
  notes.push('off the foot of ' + feet.length + ' steps')
}
/** The foot of the wall beside the door was left for last where a worker stands: a step down from the floor, with the wall over them too low to get back up,
 * and before them what stands two high outside, as the steps of a road do. The front of the door is only two cells off, but not for them. */
function shut() {
  const w = open('alpha'), {db} = w, {unpackBlocks, packBlocks, SECTION} = load('masonry'), {findPath} = load('nav'), {name} = w.sites[0]
  w.until('a worker', 200, () => w.people(name, 'worker').length > 0, w.books)
  const hall = () => w.works(name, 'hall')[0], {key} = hall(), who = w.people(name, 'worker')[0], at = () => db.npcBody.key.find(who.key)
  const lot = [...db.lot.iter()].find(l => l.town === hall().town && l.name === 'hall'), {doorX, doorZ, base} = lot, plan = db.townPlan.key.find(key), own = unpackBlocks(plan.blocks)
  const {columns, solid} = w.api.inside.sceneOf(w.host, w.room, true), low = (x, z) => own.some(q => q.x === x && q.z === z && q.y === base) && columns(x, z)?.spans.some(s => s.lo === base + 1)
  // Its door is in the wall two cells back: beside it, two together that this wall goes on over.
  const [dx, dz] = [[doorX, lot.minX, lot.maxX], [doorZ, lot.minZ, lot.maxZ]].map(([v, min, max]) => v < min ? -1 : v > max ? 1 : 0)
  const [hole] = [1, -1].map(k => [2, 3].map(n => ({x: doorX - 2 * dx + k * n * dz, z: doorZ - 2 * dz + k * n * dx}))).filter(cells => cells.every(p => low(p.x, p.z)))
  assert.ok(hole, 'a wall beside the door')
  const front = hole.flatMap(p => [2, 1, 0].map(up => ({...own[0], x: p.x + dx, z: p.z + dz, y: base - up}))), all = [...own, ...front]
  const full = plan.full + front.map(() => plan.full[0]).join(''), gone = i => own[i] && (own[i].y === base || own[i].y === base - 1) && hole.some(p => p.x === own[i].x && p.z === own[i].z), state = [...full].map((v, i) => gone(i) ? '0' : v).join('')
  w.lose(() => {
    db.townPlan.key.update({...plan, blocks: packBlocks(all), full})
    const [some] = [...db.townBlocks.iter()].filter(s => s.work === key); for (const s of [...db.townBlocks.iter()]) if (s.work === key) db.townBlocks.key.delete(s.key)
    for (let n = 0; n * SECTION < all.length; n++) db.townBlocks.insert({...some, key: key + '/' + n, section: n, state: state.slice(n * SECTION, (n + 1) * SECTION)})
    db.townSite.key.update({...db.townSite.key.find(key), sections: Math.ceil(all.length / SECTION)}); db.townWork.key.update({...hall(), total: all.length, missing: [...state].filter(v => v === '0').length, stamp: hall().stamp + 1n})
    db.npcBody.key.update({...at(), ...hole[0], y: base - 1, vy: 0, grip: 0}); db.npc.key.update({...db.npc.key.find(who.key), ...hole[0]}); db.route.key.delete(who.key)
    db.folk.key.update({...db.folk.key.find(who.key), job: '', at: '', leg: 0, tries: 0, shun: '', nextAt: w.clock})
  })
  const now = w.api.inside.sceneOf(w.host, w.room, true), street = {x: doorX + 6 * dx, z: doorZ + 6 * dz, y: base}
  assert.equal(findPath({columns: now.columns, solid: now.solid}, {...hole[0], y: base - 1}, [street], {close: 3, budget: 30000}), undefined, 'no way out of there')
  const began = w.clock, since = () => Number((w.clock - began) / 1_000_000n)
  w.until('out of there', 60, () => hole.every(p => Math.hypot(at().x - p.x, at().z - p.z) > 1.5)); const left = since()
  w.until('the hall whole again', 600, () => !hall().missing); notes.push('a worker shut in beside the door is out in ' + left + ' s, and the hall whole ' + (since() - left) + ' s later')
}
for (const [name, run] of [['land', land], ['kept', kept], ['saved', saved], ['ruin', ruin], ['steps', steps], ['shut', shut], ['alpha', () => play('alpha')], ['beta', () => play('beta')]]) if (!only || only === name) run()
console.log('PASS towns natural: ' + notes.join('; '))
