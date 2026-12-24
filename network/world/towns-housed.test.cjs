// Beds people can walk up to (station `bed`, townsfolk.ts house; the table home in index.ts).
//   life     Every tick: nobody shares a bed, every bed named is one its building has, and nobody is begun
//            while there are as many people as beds. A town fills the few in its hall, stops, and goes on
//            once a house stands.
//   fresh    A game that starts a town with twelve: only as many are there as the hall has beds, workers first, and each
//            has eaten. Those few build a house, and the rest are raised for food. With no beds in its rooms the same
//            game has all twelve there, as ever.
//   wild     The same on land left as it is, with outposts.
//   career   Whoever goes from no job to worker, militia and guard is one person in one bed all along.
//   trouble  A house comes down: everyone in it lives on, whoever can gets a free bed, the rest wait and
//            nobody new comes. One bed's floor goes: only that bed. Mended, everybody has a bed again; and
//            one who dies leaves theirs to somebody who had none.
//   last     Nobody is left who works, and militia have every bed: nobody comes, whatever there is to eat and though the game
//            grants `relief`. One falls: one more is raised, once and for the whole price. In the other town the bed is gone
//            before they come: they wait, paid for, and come once it is there again. A hall in ruins
//            with its beds upstairs and nobody left has none: nobody comes until it stands. With no beds in its
//            rooms the same game raises one more beyond them, as ever.
//   bare     On land left as it is, a farm says that six live there and has no bed in its rooms: nobody does, new or saved, and
//            nobody is raised for it. Only one that stands as an old drawing kept for it says (legacyStructures) has the six.
//   saved    A room saved by a game with no beds in its rooms and none written down: everybody is there still,
//            nothing but beds is new, nothing is paid twice, and those there is no bed for live on. Then a
//            game with a bed more in each hall: nobody moves, and more have one.
//   plain    A game whose rooms have no beds goes on as it did, by its `homes`.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-housed.test.cjs [life|fresh|wild|career|trouble|last|bare|saved|plain]
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs'), only = process.argv[2], notes = []
const quiet = p => { const t = p.towns; t.raid = {size: 2, first: 36_000, for: 60}; Object.assign(t.start, {gold: 1500, wood: 1500, food: 600})
  // One way up: no job, worker, militia at the hall, guard at the barracks.
  for (const o of t.tilesets.town.tiles) if (['stores', 'armory'].includes(o.room)) o.stations = [[2, 4], [2, 3]].map(([x, z]) => ({kind: o.room === 'stores' ? 'post' : 'drill', x, z}))
  for (const {name: n, units} of t.towns) { const unit = role => units.find(u => u.creature === n + '-' + role)
    Object.assign(unit('militia'), {at: 'hall', from: [n + '-worker'], station: ['post'], places: 2}); Object.assign(unit('guard'), {from: [n + '-militia'], station: ['drill'], places: 2}) } }
/** So many beds in each room of a kind, off the way from the door to the middle. */
const bedded = (council, granary) => p => {
  quiet(p)
  const cells = [[2, 4], [2, 3], [3, 2]], at = {council, granary}
  for (const o of p.towns.tilesets.town.tiles) if (at[o.room]) o.stations = cells.slice(0, at[o.room]).map(([x, z]) => ({kind: 'bed', x, z}))
  p.towns.buildings.farm.homes = 0 // the same rooms as a house, and nobody lives there
}
const cell = v => Math.floor(v + 0.5)
const bedsides = (w, work) => JSON.parse(w.db.townPlan.key.find(work).spots).filter(s => s.name === 'station:bed')
const bedOf = r => r.work + '#' + r.n
const rowsOf = (w, n) => [...w.db.home.iter()].filter(r => r.town === w.room + '/' + n)

/** old: whether a building is as a game without beds laid it out, on land left as it is. */
function watcher(w, towns, old = () => false) {
  const some = towns.tilesets.town.tiles.some(o => o.stations?.some(s => s.kind === 'bed'))
  /** How many a building has with nothing gone, and those of a town that are in use, if there is a way to them all. */
  const made = k => { const homes = towns.buildings[k.name]?.homes; return homes ? bedsides(w, k.key).length || (some && w.natural && !old(k) ? 0 : homes) : 0 }
  const beds = n => w.works(n).filter(k => !k.index || k.finished && k.missing * 2 < k.total).reduce((sum, k) => sum + made(k), 0)
  const seen = new Map([...w.db.training.iter()].map(r => [r.key + r.until, true])), was = {}
  const look = () => {
    w.books()
    const taken = new Set()
    for (const r of w.db.home.iter()) {
      assert.ok(!taken.has(bedOf(r)), 'two have one bed: ' + bedOf(r)); taken.add(bedOf(r))
      const k = w.db.townWork.key.find(r.work), f = w.db.folk.key.find(r.key)
      assert.ok(f && f.town === r.town && k.town === r.town && r.roomId === w.room, 'somebody of this town: ' + r.key)
    }
    for (const {name: n} of w.sites) {
      const now = w.people(n).length + [...w.db.training.iter()].filter(r => r.town === w.room + '/' + n && w.unit(n, r.unit)?.role === 'folk').length, had = was[n]
      const begun = [...w.db.training.iter()].filter(r => r.town === w.room + '/' + n && w.unit(n, r.unit)?.role === 'folk' && !seen.has(r.key + r.until))
      for (const r of begun) seen.set(r.key + r.until, true)
      // The first day too: whoever a town starts with has a bed.
      const born = w.town(n)?.born ?? 0
      if (born && had && !had.born) assert.ok(w.people(n).length <= beds(n), n + ' starts with ' + w.people(n).length + ' and ' + beds(n) + ' beds')
      if (begun.length) assert.ok(now <= Math.max(beds(n), had?.beds ?? 0), n + ' begins somebody with ' + now + ' there and ' + beds(n) + ' beds')
      was[n] = {beds: beds(n), born}
    }
  }
  return {look, made, beds}
}
const housed = (w, n) => w.people(n).every(f => w.db.home.key.find(f.key))

if (!only || only === 'life') {
  const {towns, check, open} = homes({metal: 400, change: bedded(2, 3)}); check(towns)
  const less = structuredClone(towns); delete less.buildings.farm.homes; assert.throws(() => check(less), /has beds in its rooms, so it needs homes/)
  const w = open('alpha'), {look, beds} = watcher(w, towns), names = w.sites.map(s => s.name), first = new Map(), full = {}
  const all = () => { look(); for (const f of w.db.folk.iter()) { const r = w.db.home.key.find(f.key); if (r && !first.has(f.key)) first.set(f.key, bedOf(r)) }
    // Nothing is ever broken here, so nobody has a reason to leave the bed they have.
    for (const [key, bed] of first) if (w.db.folk.key.find(key)) assert.equal(bedOf(w.db.home.key.find(key)), bed, key + ' keeps their bed')
    for (const n of names) if (!w.works(n, 'house')[0]?.finished) full[n] = Math.max(full[n] ?? 0, w.people(n).length) }
  w.until('a house stands and every bed is somebody\'s', 1200, () => names.every(n => w.works(n, 'house')[0]?.finished && w.people(n).length === beds(n) && housed(w, n)), all)
  for (const n of names) { const hall = bedsides(w, w.works(n, 'hall')[0].key).length; assert.equal(full[n], hall, 'as many as the hall has beds, until a house stands'); assert.ok(beds(n) > hall) }
  w.run(60, all); for (const n of names) assert.equal(w.people(n).length, beds(n), 'and no more than that')
  notes.push(`life: ${names.map(n => full[n] + ' in the hall, ' + beds(n) + ' with houses').join(', ')}`)
}

const many = p => { p.towns.folk.start = 2; p.towns.start.workers = 10 }
for (const [part, natural] of [['fresh', false], ['wild', true]]) if (!only || only === part) {
  const cost = 30
  const options = {metal: 400, ...natural && {coast: true, natural: true, gather: true, outposts: true, grows: true, grades: true, fences: true, hall: 2}}
  const change = p => { bedded(2, 3)(p); many(p); for (const n of ['outpost', 'smelter']) if (p.towns.buildings[n]) p.towns.buildings[n].homes = 0 }
  const {towns, check, open} = homes({...options, change}); check(towns)
  const hungry = structuredClone(towns); delete hungry.start.food; assert.throws(() => check(hungry), /start needs food for one of its folk/)
  const w = open('alpha'), {look, beds} = watcher(w, towns), names = w.sites.map(s => s.name), day = {}
  assert.equal(w.natural, natural)
  const all = () => { look(); for (const n of names) { const born = w.town(n)?.born
    if (born && !day[n]) day[n] = {people: w.people(n).length, workers: w.people(n, 'worker').length, beds: beds(n), food: w.stores(n).food}
    // Everybody who ever came was one of those or has been paid for: books() has every bite.
    if (born) assert.ok(w.people(n).length <= Math.max(beds(n), day[n].people)) } }
  w.until('both towns have begun', 60, () => names.every(n => day[n]), all)
  for (const n of names) {
    assert.equal(day[n].people, day[n].beds, 'as many as have a bed'); assert.equal(day[n].beds, 4)
    assert.equal(day[n].workers, day[n].beds, 'who work come first'); assert.equal(day[n].food, towns.start.food - cost * day[n].beds, 'and each has eaten')
  }
  const t0 = w.clock
  w.until('those few build a house, and more are raised', 2400, () => names.every(n => w.works(n, 'house').some(k => k.finished && w.people(n).length > day[n].people)), all)
  assert.ok(names.every(n => !w.db.townWork.key.find(w.works(n, 'house')[0].key).missing))
  notes.push(`${part}: ${names.map(n => day[n].people + ' of 12 the first day, ' + w.people(n).length).join('; ')} within ${Math.round(Number(w.clock - t0) / 1e6)} s, once a house stood`)
}

if (!only || only === 'fresh') {
  const {towns, check, open} = homes({metal: 400, change: p => { quiet(p); many(p) }}); check(towns)
  const w = open('alpha'); w.run(2, w.books); for (const {name: n} of w.sites) { assert.equal(w.people(n).length, 12); assert.equal(w.stores(n).food, 600) }
}

if (!only || only === 'career') {
  // With its barracks up from the start, so there is something to become.
  const {towns, check, open} = homes({metal: 400, change: p => { bedded(2, 3)(p); p.towns.start.built = 8; p.towns.folk.start = 7
    for (const t of p.towns.towns) t.units = t.units.filter(u => u.role !== 'soldier') }}); check(towns)
  const w = open('alpha'), {look} = watcher(w, towns), first = new Map(), been = new Map()
  const all = () => { look(); for (const f of w.db.folk.iter()) {
    const r = w.db.home.key.find(f.key); if (r && !first.has(f.key)) first.set(f.key, bedOf(r))
    if (r) assert.equal(bedOf(r), first.get(f.key), f.key + ' keeps their bed')
    been.set(f.key, (been.get(f.key) ?? new Set()).add(w.unit(f.town.split('/')[1], f.unit).role)) } }
  const up = () => [...been].filter(([, roles]) => ['folk', 'worker', 'militia', 'guard'].every(r => roles.has(r)))
  w.until('two have gone all the way up', 1500, () => up().length >= 2, all)
  notes.push(`career: ${up().length} went from no job to worker, militia and guard in one bed each`)
}


if (!only || only === 'trouble') {
  const {towns, check, open, out} = homes({metal: 400, change: p => { bedded(2, 3)(p); p.towns.start.built = 6; p.towns.folk.start = 7 }}); check(towns)
  const {SECTION, unpackBlocks} = require(out + '/check/masonry.js')
  const w = open('alpha'), {look, beds} = watcher(w, towns), [n, other] = w.sites.map(s => s.name)
  w.until('everybody has a bed', 300, () => [n, other].every(o => w.people(o).length >= beds(o) && housed(w, o)), look)
  const house = w.works(n, 'house')[0].key, hall = w.works(n, 'hall')[0].key, there = rowsOf(w, n).filter(r => r.work === house), before = new Set(w.people(n).map(f => f.key)), theirs = JSON.stringify(rowsOf(w, other)), spare = beds(n) - w.people(n).length
  assert.ok(there.length && spare === 0)
  // Nobody mends anything until told: everybody is taken up with nothing.
  w.raze(w.db.townWork.key.find(house))
  let over = 0
  const alive = () => { look(); for (const k of before) assert.ok(w.db.npc.key.find(k)?.health, k + ' lives on'); if (w.people(n).length > beds(n)) { over++; assert.equal(w.people(n).length, before.size, 'and nobody new comes') } }
  w.run(20, alive); assert.equal(w.people(n).length, before.size); assert.ok(over > 0)
  assert.deepEqual(rowsOf(w, n).filter(r => r.work === house).map(bedOf).sort(), there.map(bedOf).sort(), 'with no other free they wait for theirs')
  // One in the hall dies: whoever has been in the town longest of those without one has theirs.
  const [dies] = rowsOf(w, n).filter(r => r.work === hall), age = k => +k.split('#')[1], next = there.map(r => r.key).sort((a, b) => age(a) - age(b))[0]
  before.delete(dies.key); w.kill({key: dies.key})
  w.until('the bed goes to one without', 60, () => { const r = w.db.home.key.find(next); return r.work === hall && r.n === dies.n }, alive)
  w.until('the house is mended, and everybody has a bed again', 900, () => w.db.townWork.key.find(house).finished && !w.db.townWork.key.find(house).missing && housed(w, n) && w.people(n).length === beds(n), () => { look(); for (const k of before) assert.ok(w.db.npc.key.find(k)?.health, k + ' lives on') })
  assert.equal(w.db.home.key.find(next).work, hall, 'who has moved stays')
  assert.equal(JSON.stringify(rowsOf(w, other)), theirs, 'and nobody in the other town moved')
  // What one bed's place stands on goes: that bed and no other, until it is laid again.
  const [r] = rowsOf(w, n).filter(r => r.work === house).sort((a, b) => a.n - b.n), side = bedsides(w, house)[r.n], blocks = unpackBlocks(w.db.townPlan.key.find(house).blocks)
  const under = blocks.map((b, i) => ({i, b, top: w.survey.spanOf(b).hi})).filter(o => o.b.x === side.x && o.b.z === side.z && Math.abs(o.top - side.y) < 0.6).map(o => o.i)
  notes.push(`trouble: ${there.length} of ${before.size + 1} lost their house, ${over} ticks over and nobody came; ` + (under.length ? 'one bed lost its floor' : 'the bed stands on the ground'))
  if (under.length) {
    w.lose(() => { for (const i of under) { const s = w.db.townBlocks.key.find(house + '/' + Math.floor(i / SECTION)), c = [...s.state]; c[i % SECTION] = '0'; w.db.townBlocks.key.update({...s, state: c.join('')}) }
      const k = w.db.townWork.key.find(house); w.db.townWork.key.update({...k, missing: under.length, stamp: k.stamp + 1n}) })
    const rest = JSON.stringify(rowsOf(w, n).filter(o => o.key !== r.key)); w.run(2, look)
    assert.equal(JSON.stringify(rowsOf(w, n).filter(o => o.key !== r.key)), rest, 'the others keep theirs')
    w.until('it is laid again', 400, () => !w.db.townWork.key.find(house).missing, look); w.run(3, look)
    assert.equal(bedOf(w.db.home.key.find(r.key)), bedOf(r), 'and theirs is theirs')
  }
}

if (!only || only === 'last') {
  const change = beds => p => { if (beds) bedded(2, 3)(p); else quiet(p)
    Object.assign(p.towns.start, {built: 1, food: beds ? 600 : 480}); p.towns.folk.start = 4; p.towns.folk.relief = beds }
  /** Everybody there is becomes militia: nobody works, and nobody is without a job. */
  const arm = w => w.lose(() => { for (const f of [...w.db.folk.iter()]) { const n = f.town.split('/')[1], {creature} = w.defOf(n).units.find(u => u.role === 'militia')
    w.db.folk.key.update({...w.db.folk.key.find(f.key), unit: creature, job: ''}); w.db.npc.key.update({...w.db.npc.key.find(f.key), creature}); if (w.db.hiring.key.find(f.key)) w.db.hiring.key.delete(f.key) } })
  const raised = (w, n) => [...w.db.training.iter()].filter(r => r.town === w.room + '/' + n && w.unit(n, r.unit)?.role === 'folk')
  const begin = (w, look) => { w.until('both towns have begun', 60, () => w.sites.every(s => w.people(s.name).length), look); arm(w); for (const {name: n} of w.sites) { assert.equal(w.people(n, 'militia').length, 4); assert.equal(w.stores(n).food, 480) } }
  const {towns, check, open} = homes({metal: 400, change: change(true)}); check(towns)
  const w = open('alpha'), {look, beds} = watcher(w, towns), [a, b] = w.sites.map(s => s.name)
  begin(w, look)
  const full = n => { assert.equal(w.people(n).length, 4); assert.equal(raised(w, n).length, 0); assert.equal(w.stores(n).food, 480) }
  assert.equal(beds(a), 4); w.run(60, () => { look(); full(a); full(b) })
  // A bed is free, and one bite too few: nobody. With that bite too, one.
  const food = (n, amount) => w.lose(() => { const row = [...w.db.townStock.iter()].find(s => s.town === w.room + '/' + n && s.resource === 'food'); w.db.townStock.key.update({...row, amount}) })
  food(a, 29); w.kill(w.people(a)[0])
  w.run(30, () => { look(); full(b); assert.equal(raised(w, a).length, 0); assert.equal(w.people(a).length, 3) })
  food(a, 480)
  w.until('one more is raised', 60, () => w.people(a).length === 4, () => { look(); full(b); assert.ok(w.people(a).length + raised(w, a).length <= 4) })
  assert.equal(w.stores(a).food, 450); assert.ok(housed(w, a))
  // With a house up in both, one in each falls and another is on the way. Before they come the house is gone, and their bed with it.
  const more = homes({metal: 400, change: p => { change(true)(p); p.towns.start.built = 6; p.towns.folk.start = 12 }}); more.check(more.towns)
  const v = more.open('alpha'), {look: see, beds: left} = watcher(v, more.towns), all = v.sites.map(s => s.name), had = {}
  v.until('every bed is somebody\'s', 60, () => all.every(n => v.people(n).length && housed(v, n)), see); arm(v)
  for (const n of all) {
    assert.ok(v.people(n).length === left(n) && left(n) > 4); had[n] = left(n)
    v.kill(v.db.folk.key.find(rowsOf(v, n).find(r => r.work === v.works(n, 'house')[0].key).key))
  }
  const ate = Object.fromEntries(all.map(n => [n, v.stores(n).food]))
  v.until('one is on the way in each', 30, () => all.every(n => raised(v, n).length === 1), see)
  for (const n of all) { assert.equal(v.stores(n).food, ate[n] - 30); v.raze(v.works(n, 'house')[0]) }
  const waits = n => { assert.equal(v.people(n).length, had[n] - 1); assert.equal(raised(v, n).length, 1, 'they wait'); assert.equal(v.stores(n).food, ate[n] - 30, 'and are paid for once') }
  v.run(60, () => { see(); all.forEach(waits) })
  // In one town the house is there again. In the other it is not, and enough fall for one of the hall's beds to be free.
  const [mended, ruined] = all, came = n => v.people(n).length === (n === mended ? had[n] : 4)
  v.raise(v.works(mended, 'house')[0])
  v.until('they come, where there is a bed again', 20, () => came(mended), () => { see(); waits(ruined) })
  while (v.people(ruined).length > 3) { assert.equal(raised(v, ruined).length, 1); v.kill(v.people(ruined)[0]) }
  v.until('they come, to a bed in the hall', 20, () => came(ruined) && housed(v, ruined), see)
  assert.ok(!v.works(ruined, 'house').some(k => k.missing * 2 < k.total))
  v.run(30, see); for (const n of all) { assert.equal(v.stores(n).food, ate[n] - 30); assert.ok(housed(v, n)); assert.equal(raised(v, n).length, 0); assert.ok(came(n)) }
  // Both beds are upstairs. The hall comes down with everybody: there is no bed, so nobody comes, until it stands again.
  const above = homes({metal: 400, change: p => { change(true)(p); bedded(0, 3)(p); for (const o of p.towns.tilesets.town.tiles) if (o.room === 'council') delete o.stations
    else if (o.room === 'chamber') o.stations = [[2, 4], [2, 3]].map(([x, z]) => ({kind: 'bed', x, z})) }}); above.check(above.towns)
  const y = above.open('alpha'), {look: watch} = watcher(y, above.towns), names = y.sites.map(s => s.name)
  y.until('two in each', 60, () => names.every(n => y.people(n).length === 2 && housed(y, n)), watch)
  for (const n of names) { const [hall] = y.works(n, 'hall'); assert.equal(y.stores(n).food, 540); assert.ok(bedsides(y, hall.key).every(s => s.y >= 3)); y.raze(hall); for (const f of y.people(n)) y.kill(f) }
  y.run(60, () => { watch(); for (const n of names) { assert.equal(y.people(n).length + raised(y, n).length, 0); assert.equal(y.stores(n).food, 540) } })
  y.raise(y.works(names[0], 'hall')[0])
  y.until('one comes where it stands again', 60, () => y.people(names[0]).length === 1, () => { watch(); assert.equal(y.people(names[1]).length + raised(y, names[1]).length, 0) })
  assert.equal(y.stores(names[0]).food, 540 - 30 * (1 + raised(y, names[0]).length)); assert.equal(y.stores(names[1]).food, 540)
  // With no beds to walk up to, a town begins again beyond what its homes say.
  const plain = homes({metal: 400, change: change(false)}), x = plain.open('alpha'); begin(x)
  x.until('one more is raised', 60, () => x.sites.every(s => x.people(s.name).length === 5)); for (const s of x.sites) assert.equal(x.stores(s.name).food, 450)
  notes.push(`last: 4 of 4 beds taken and nobody comes for 60 s, one more once one falls; of ${had[mended]} the one whose bed went waited`)
}

if (!only || only === 'bare') {
  // On land left as it is, hall and farm stand from the first day. The farm says six live there, and no room of it has a bed: it is laid out
  // of the granary alone, and beds are in the hall's rooms.
  const land = {metal: 400, coast: true, natural: true, gather: true, outposts: true, grows: true, grades: true, hall: 2}
  const change = beds => p => { if (beds) bedded(2, 0)(p); else quiet(p); many(p); p.towns.buildings.farm.homes = 6; p.towns.buildings.house.homes = 0; p.towns.start.built = 2 }
  const raising = (w, n) => [...w.db.training.iter()].filter(r => r.town === w.room + '/' + n && w.unit(n, r.unit)?.role === 'folk').length
  const farmUp = (w, n) => w.works(n, 'farm').some(k => k.finished)
  const {towns, check, open} = homes({...land, change: change(true)}); check(towns)
  const w = open('alpha'), {look, beds} = watcher(w, towns), names = w.sites.map(s => s.name), up = new Set()
  assert.ok(w.natural)
  const all = () => { look(); for (const n of names) if (w.town(n)?.born) {
    if (farmUp(w, n)) up.add(n)
    assert.equal(beds(n), 4, 'the beds of the hall and no other'); assert.ok(w.people(n).length + raising(w, n) <= 4, 'nobody comes for a bed that is nowhere')
    for (const r of rowsOf(w, n)) assert.equal(w.db.townWork.key.find(r.work).name, 'hall') } }
  w.until('a farm stands in both', 1200, () => up.size === 2, all)
  w.run(120, all); for (const n of names) { assert.equal(w.people(n).length, 4); assert.ok(housed(w, n)); assert.equal(w.ledger.raised, 0); assert.ok(w.stores(n).food >= towns.start.food - 4 * 30) }
  // A town like it saved by a game with no beds at all, where the farm really had six: everybody is there still, and only the hall has beds now.
  const crowd = p => { p.towns.folk.start = 12; p.towns.start.workers = 6; p.towns.start.built = 2 }, old = homes({...land, change: p => { change(false)(p); crowd(p) }}), v = old.open('alpha')
  v.until('a farm stands in both, before there were beds', 1200, () => names.every(n => farmUp(v, n)), v.books); assert.ok(names.every(n => v.people(n).length > 10))
  const next = (more = () => {}) => homes({...land, change: p => { change(true)(p); crowd(p); more(p) }}), there = [...v.db.folk.iter()].map(f => f.key)
  const goOn = (game, count) => { game.check(game.towns); const x = game.open('alpha', {from: v}), farms = new Set(names.flatMap(n => v.works(n, 'farm').map(k => k.key))), {look, beds} = watcher(x, game.towns, k => count && farms.has(k.key))
    const all = () => { look(); for (const k of there) assert.ok(x.db.npc.key.find(k)?.health, k + ' is there still') }
    x.until('whoever can has a bed', 60, () => names.every(n => x.works(n, 'hall').every(k => bedsides(x, k.key).length === 4) && rowsOf(x, n).length === beds(n)), all)
    x.run(30, all); for (const n of names) { assert.equal(beds(n), 4 + count * v.works(n, 'farm').filter(k => k.finished).length); assert.equal(rowsOf(x, n).length, beds(n)) }
    return names.map(beds) }
  const now = goOn(next(), 0)
  // The same with farms drawn anew, and the old drawing kept for what stands: those have the six they said, and are as they were.
  const kept = goOn(next(p => { const t = p.towns; t.structures.croft = {...t.structures.farm, width: 3}; t.buildings.farm.structure = 'croft'; t.legacyStructures = {croft: 'farm'} }), 6)
  notes.push(`bare: saved, ${v.db.folk.count()} people and ${now.join(' and ')} beds, ${kept.join(' and ')} with the old farm's drawing kept`)
  notes.push('bare: a farm that says 6 and has no bed: 4 people in 4 beds, and nobody more')
}

const picture = w => JSON.stringify(['townPlan', 'townBlocks', 'townWork', 'town', 'townStock', 'folk', 'npc', 'item', 'stack', 'lot'].map(t => [t, [...w.db[t].iter()].map(r => t === 'townPlan' ? {...r, spots: 0} : r)]), (_, v) => typeof v === 'bigint' ? String(v) : v)
if (!only || only === 'saved') {
  // The hall said 12 and the house 6, as whoever drew them guessed; now their rooms have beds, and fewer.
  const crowd = p => { quiet(p); p.towns.start.built = 3; p.towns.folk.start = 14; p.towns.buildings.hall.homes = 12 }
  const old = homes({metal: 400, change: crowd}), w = old.open('alpha'), names = w.sites.map(s => s.name)
  w.run(240, w.books)
  // As a build from before there were any rows for it leaves them.
  for (const r of [...w.db.home.iter()]) w.db.home.key.delete(r.key)
  const people = new Map([...w.db.folk.iter()].map(f => [f.key, f.unit])), blocks = [...w.db.townPlan.iter()].map(p => p.key + p.blocks + p.full).sort()
  const next = homes({metal: 400, change: p => { crowd(p); bedded(2, 3)(p) }}); next.check(next.towns)
  const v = next.open('alpha', {from: w})
  assert.equal(picture(v), picture(w), 'the same rows')
  const {look, beds, made} = watcher(v, next.towns), all = () => { look(); for (const k of people.keys()) assert.ok(v.db.npc.key.find(k)?.health, k + ' is there still'); assert.equal(v.db.folk.count(), people.size, 'and nobody new') }
  v.until('everybody has a bed or waits for one', 30, () => names.every(n => v.works(n).every(k => !next.towns.buildings[k.name]?.homes || bedsides(v, k.key).length) && rowsOf(v, n).length === Math.min(beds(n), v.people(n).length)), all)
  v.run(120, all)
  assert.deepEqual([...v.db.townPlan.iter()].filter(p => blocks.some(b => b.startsWith(p.key))).map(p => p.key + p.blocks + p.full).sort().filter(b => !blocks.includes(b)), [], 'not a block of what stood is another')
  for (const n of names) {
    assert.ok(v.people(n).length > beds(n), n + ' has more people than beds')
    assert.equal(rowsOf(v, n).length, beds(n)); for (const r of rowsOf(v, n)) assert.ok(r.n < made(v.db.townWork.key.find(r.work)))
  }
  notes.push('saved: ' + names.map(n => v.people(n).length + ' people, ' + beds(n) + ' beds').join(', ') + ', nobody lost')
  // And one with a bed more in every hall: whoever has one keeps it, and somebody without gets it.
  const more = homes({metal: 400, change: p => { crowd(p); bedded(3, 3)(p) }}), x = more.open('alpha', {from: v}), kept = new Map([...v.db.home.iter()].map(r => [r.key, bedOf(r)]))
  const {look: watch} = watcher(x, more.towns)
  x.until('more of each town have a bed', 60, () => names.every(n => rowsOf(x, n).length > rowsOf(v, n).length), () => { watch(); for (const k of people.keys()) assert.ok(x.db.npc.key.find(k)?.health) })
  for (const [key, bed] of kept) assert.equal(bedOf(x.db.home.key.find(key)), bed)
}

if (!only || only === 'plain') {
  const {towns, check, open} = homes({metal: 400, change: quiet}); check(towns)
  const w = open('alpha'), {look, beds} = watcher(w, towns), names = w.sites.map(s => s.name)
  w.until('a house stands and every bed is somebody\'s', 1500, () => names.every(n => w.works(n, 'house')[0]?.finished && w.people(n).length === beds(n) && housed(w, n)), look)
  for (const n of names) assert.equal(beds(n), 4 + 6 * w.works(n, 'house').filter(k => k.finished).length)
  notes.push('plain: ' + names.map(n => w.people(n).length + ' people by the number each building says').join(', '))
}
for (const s of notes) console.log(s)
console.log('PASS towns-housed' + (only ? ' ' + only : ''))
