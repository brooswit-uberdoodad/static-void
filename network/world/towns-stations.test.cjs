// Places to work at (mason.ts Anchor, townsfolk.ts reserve): everybody with a job in
// a building has a spot of their own in there, goes to it to learn the job, and those
// who keep a place wait at it.
//   life     A town from its first second, whose hall has jobs for militia and a guard.
//            Every tick: no two have one place, nobody has more than the building offers,
//            and whoever pays for a job stands at their place, inside. Militia with
//            nothing to do are at theirs; the guard walks his rounds and keeps his.
//   trouble  Somebody stands in the way, and later the floor under a place is gone: they
//            take another, keep the job, and go back in when it is mended.
//   saved    A room saved by a game whose rooms had none: the buildings get them, not a
//            block changes, and everybody keeps the job they had. Changed again: again.
//   mounts   A stable whose riders have a steed made for each of them (towns.ts rides) and a place to
//            work at too: nobody learns it before one stands there, and who finds it gone on arrival
//            pays nothing. Off duty they are at their places and the steeds in their stalls.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-stations.test.cjs [life|trouble|saved|mounts]
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs'), quiet = p => { p.towns.raid = {size: 2, first: 36_000, for: 60}; Object.assign(p.towns.start, {gold: 1500, wood: 1500, food: 240}); p.towns.folk.start = 5 }
/** The same with its barracks up from the start. */
const ahead = p => { quiet(p); p.towns.start.built = 12; p.towns.folk.start = 7 }
const cell = v => Math.floor(v + 0.5), only = process.argv[2], notes = []
const rowsOf = (w, name) => [...w.db.station.iter()].filter(r => r.town === w.room + '/' + name)
/** The places a building has, by kind and number. */
const placesOf = (w, work) => { const n = {}; return JSON.parse(w.db.townPlan.key.find(work).spots).filter(s => s.name.startsWith('station:')).map(s => { const kind = s.name.slice(8); n[kind] = (n[kind] ?? -1) + 1; return {...s, kind, n: n[kind]} }) }
const placeOf = (w, r) => placesOf(w, r.work).find(s => s.kind === r.kind && s.n === r.n)
const isAt = (w, r) => { const b = w.db.npcBody.key.find(r.key), s = placeOf(w, r); return !!s && cell(b.x) === s.x && cell(b.z) === s.z && Math.abs(b.y - s.y) < 1 }
const offers = (towns, unit, building) => unit.at === building ? unit.places ?? Infinity : towns.buildings[building].jobs?.[unit.creature] ?? 0

/** What holds on every tick, whatever happens. */
function watcher(w, towns) {
  const paid = new Map()
  const look = () => {
    w.books()
    const taken = new Set(), held = new Map()
    for (const r of w.db.station.iter()) {
      const name = r.town.split('/')[1], unit = w.unit(name, r.unit), work = w.db.townWork.key.find(r.work)
      if (!w.db.npc.key.find(r.key)?.health || !work) continue
      if (r.kind) { const k = r.work + r.kind + r.n; assert.ok(!taken.has(k), 'two have one place: ' + k); taken.add(k); assert.ok(unit.station.includes(r.kind) && placeOf(w, r), 'a place of theirs, that there is: ' + k) }
      const k = r.work + ' ' + r.unit, n = (held.get(k) ?? 0) + 1
      held.set(k, n)
      assert.ok(work.index >= 1000 || n <= offers(towns, unit, work.name), 'no more than it offers: ' + k)
    }
    for (const h of w.db.hiring.iter()) if (h.until && !paid.has(h.key)) {
      const r = w.db.station.key.find(h.key)
      assert.ok(r && r.work === h.work && r.unit === h.unit, h.key + ' is counted where they learn it')
      if (r.kind) assert.ok(isAt(w, r), h.key + ' learns it at their own place')
      paid.set(h.key, r)
    }
  }
  return {look, paid}
}

if (!only || only === 'life') {
  const {towns, check, open} = homes({metal: 400, stations: true, change: quiet}); check(towns)
  const w = open('alpha'), {look, paid} = watcher(w, towns), names = w.sites.map(s => s.name)
  const hall = n => w.works(n, 'hall')[0].key, at = (n, role) => rowsOf(w, n).filter(r => r.work === hall(n) && w.unit(n, r.unit).role === role && !w.db.hiring.key.find(r.key))
  w.until('militia and a guard at each hall', 900, () => names.every(n => at(n, 'militia').length === 2 && at(n, 'guard').length === 1), look)
  for (const n of names) {
    const militia = at(n, 'militia'), guard = at(n, 'guard')[0]
    for (const r of [...militia, guard]) { assert.ok(r.kind, 'each has a place'); assert.equal(w.db.npcBody.key.find(r.key).equipment, w.unit(n, r.unit).equipment, 'armed for it') }
    // Both at theirs at once, on two cells of the hall, and staying there.
    w.until(n + "'s militia at their places", 240, () => militia.every(r => { const now = w.db.station.key.find(r.key); return now?.kind && isAt(w, now) }), look)
    assert.equal(new Set(militia.map(r => { const b = w.db.npcBody.key.find(r.key); return cell(b.x) + ',' + cell(b.z) })).size, 2)
    // He is out on his rounds, and the place is his all the same.
    let out = 0
    w.run(60, () => { look(); if (!isAt(w, w.db.station.key.find(guard.key))) out++ })
    assert.ok(out > 100, n + "'s guard goes round: " + out); assert.ok(w.db.station.key.find(guard.key).work === hall(n))
  }
  const spots = new Set([...paid.values()].filter(r => r.kind).map(r => r.work + r.kind + r.n)), kinds = new Set([...paid.values()].map(r => r.kind))
  assert.ok(spots.size >= 6 && [...paid.values()].filter(r => r.kind).length > paid.size * 0.7, 'most learn at a place of their own: ' + [...spots])
  notes.push('life: ' + paid.size + ' jobs learnt at ' + spots.size + ' places (' + [...kinds].map(k => k || 'the door') + ')')
}

if (!only || only === 'trouble') {
  const {towns, check, open, out} = homes({metal: 400, stations: true, change: quiet}); check(towns)
  const {SECTION, unpackBlocks} = require(out + '/check/masonry.js')
  const w = open('alpha'), {look} = watcher(w, towns), n = w.sites[0].name
  w.run(1, look)
  const hall = w.works(n, 'hall')[0].key
  const mine = () => rowsOf(w, n).filter(r => r.work === hall && w.unit(n, r.unit).role === 'militia' && !w.db.hiring.key.find(r.key))
  w.until('militia at their places', 900, () => mine().length === 2 && mine().every(r => r.kind && isAt(w, r)), look)
  // Its owner is put outside, and somebody stands where he was.
  const [r] = mine(), was = placeOf(w, r), before = r.kind + r.n, body = w.db.npcBody.key.find(r.key), door = JSON.parse(w.db.townPlan.key.find(hall).spots)[0]
  w.db.npcBody.key.update({...body, x: door.x, z: door.z, y: door.y})
  const stand = () => { const m = w.db.motion.identity?.find(w.host.sender) ?? [...w.db.motion.iter()][0]; const table = w.db.motion; table.identity.update({...m, x: was.x, z: was.z, y: was.y}) }
  stand()
  w.until('he takes another place', 120, () => { const now = w.db.station.key.find(r.key); return now.kind + now.n !== before && (!now.kind || isAt(w, now)) }, () => { stand(); look() })
  assert.equal(w.db.station.key.find(r.key).work, hall, 'and has the job there still')
  // Something of the hall goes, as in a raid: what a place upstairs is on, where there is one, or a wall beside one.
  const all = mine().map(x => placeOf(w, x) ?? was).sort((p, q) => q.y - p.y), spot = all[0], blocks = unpackBlocks(w.db.townPlan.key.find(hall).blocks)
  const under = blocks.map((b, i) => ({i, d: Math.abs(b.x - spot.x) + Math.abs(b.z - spot.z) + Math.abs(b.y + 1 - spot.y)})).sort((p, q) => p.d - q.d)[0], i = under.i
  const state = () => [...w.db.townBlocks.iter()].find(s => s.work === hall && s.section === Math.floor(i / SECTION))
  w.lose(() => { const s = state(); w.db.townBlocks.key.update({...s, state: s.state.slice(0, i % SECTION) + '0' + s.state.slice(i % SECTION + 1)})
    const k = w.db.townWork.key.find(hall); w.db.townWork.key.update({...k, missing: 1, stamp: k.stamp + 1n}) })
  const had = rowsOf(w, n).filter(x => x.work === hall).map(x => x.key + x.unit).sort().join()
  w.until('they keep off it', 60, () => mine().every(x => !isAt(w, x)), look)
  w.until('it is mended', 400, () => w.db.townWork.key.find(hall).missing === 0, look)
  for (const k of mine()) assert.ok(had.includes(k.key + k.unit), 'nobody lost the job over it')
  assert.ok(mine().length === 2)
  w.until('and they are back at their places', 240, () => mine().every(x => x.kind && isAt(w, x)), look)
  notes.push('trouble: moved from ' + before + ', and back in after a block ' + under.d + ' cells off was mended')
}

if (!only || only === 'saved') {
  const old = homes({metal: 400, change: ahead}), next = homes({metal: 400, stations: true, change: ahead})
  // Everything one cell on: the same rooms, furnished anew.
  const moved = homes({metal: 400, stations: true, change: p => { ahead(p); for (const o of p.towns.tilesets.town.tiles) { if (o.room === 'council') o.stations = o.stations.slice(0, 1); if (o.name === 'entrance') o.stations = [{kind: 'counter', x: 1, z: 3}] } }})
  // A place by the door counts as one in a room does, where whatever a door may lead into has it.
  const sells = ({towns}) => ({...towns, towns: towns.towns.map(o => ({...o, units: o.units.map(u => /militia$/.test(u.creature) ? {...u, station: ['counter']} : u)}))})
  moved.check(sells(moved)); assert.throws(() => next.check(sells(next)), /has no station of its kinds/)
  const w = old.open('alpha'), n = w.sites[0].name
  w.until('a town with people at work', 900, () => w.works(n, 'barracks')[0]?.finished && w.people(n, 'militia').length >= 2 && w.people(n, 'worker').length >= 4, w.books)
  const state = x => JSON.stringify([[...x.db.townPlan.iter()].map(p => [p.key, p.blocks, p.full]).sort(), [...x.db.townWork.iter()].map(k => [k.key, k.total]).sort()])
  const jobs = x => [...x.db.folk.iter()].map(f => [f.key, f.unit]), rooms = x => JSON.stringify([...x.db.townPlan.iter()].map(p => [p.key, JSON.parse(p.spots).filter(s => !s.name.includes(':'))]).sort())
  assert.ok([...w.db.townPlan.iter()].every(p => !p.spots.includes('"station:')), 'nothing about places in a game without')
  const before = state(w), had = jobs(w), were = rooms(w)
  const v = next.open('alpha', {from: w}), {look} = watcher(v, next.towns)
  assert.equal(state(v), before)
  v.until('every building has its places', 60, () => ['hall', 'barracks', 'farm', 'house'].every(b => v.sites.every(s => v.works(s.name, b).every(k => placesOf(v, k.key).length > 0))), look)
  for (const [key, blocks, full] of JSON.parse(before)[0]) { const p = v.db.townPlan.key.find(key); assert.ok(p.blocks === blocks && p.full === full, 'not a block of ' + key + ' changed') }
  for (const [key, unit] of had) if (v.db.folk.key.find(key) && !/folk$/.test(unit)) assert.equal(v.db.folk.key.find(key).unit, unit, 'everybody keeps the job they had')
  for (const f of v.people(n)) if (!/folk$/.test(f.unit)) assert.equal(v.db.station.key.find(f.key)?.unit, f.unit, f.key + ' is counted')
  for (const [key, spots] of JSON.parse(were)) {
    const now = JSON.parse(v.db.townPlan.key.find(key).spots).filter(s => !s.name.includes(':')), cell = s => [s.x, s.z, s.y].join()
    assert.deepEqual(now.map(s => s.name), spots.map(s => s.name), 'the same rooms')
    const taken = new Set(placesOf(v, key).map(cell)); assert.ok(!now.some(s => taken.has(cell(s))), 'and nobody works in the middle of one')
  }
  v.until("the militia it had at places of their own", 300, () => v.people(n, 'militia').every(f => { const r = v.db.station.key.find(f.key); return r?.kind && isAt(v, r) }), look)
  // And its rooms are arranged anew.
  const u = moved.open('alpha', {from: v}), hall = u.works(n, 'hall')[0].key, prior = placesOf(u, hall), many = prior.length, by = () => JSON.parse(u.db.townPlan.key.find(hall).spots).at(-1).name, first = by()
  u.until('the hall as it is now', 60, () => by() !== first, watcher(u, moved.towns).look)
  for (const o of placesOf(u, hall)) { const was = prior.find(p => p.kind === o.kind && p.n === o.n); if (was) assert.deepEqual(o, was, 'an existing station keeps its exact anchor and kind ordinal'); }
  assert.equal(placesOf(u, hall).filter(s => s.name.endsWith('counter')).length, 1, 'and somewhere to sell, by the door of a hall that has stood all along')
  assert.ok(placesOf(u, hall).length < many && u.db.townPlan.key.find(hall).blocks === w.db.townPlan.key.find(hall).blocks)
  notes.push('saved: ' + many + ' places in an old hall, ' + placesOf(u, hall).length + ' as arranged later')
}

if (!only || only === 'mounts') {
  const COST = {gold: 100, wood: 20}, kinds = {steed: {pace: 1.5, seat: 1.4, tall: 2.4, health: 8, rider: 75, skittish: true}}
  const {towns, check, open} = homes({metal: 400, stations: true, change: p => {
    ahead(p); const t = p.towns
    p.ridables = {kinds}
    t.buildings.stable = {structure: 'farm', needs: ['barracks']}
    t.order = ['hall', 'farm', 'house', 'barracks', 'stable', 'farm', 'house', 'ring']
    for (const o of t.towns) o.units.push({creature: o.name + '-rider', role: 'soldier', at: 'stable', cost: {gold: 60, metal: 10}, seconds: 10, equipment: 'sword', health: 5, rest: 1,
      places: 2, station: ['post', 'bench'], rides: {ridable: 'steed', cost: COST, seconds: 20}})
  }})
  check(towns, kinds)
  assert.throws(() => check({...towns, buildings: {...towns.buildings, hall: {...towns.buildings.hall, jobs: {...towns.buildings.hall.jobs, [towns.towns[0].name + '-rider']: 1}}}}, kinds), /rides what the stable makes/)
  const w = open('alpha'), {look, paid} = watcher(w, towns), n = w.sites[0].name, stable = () => w.works(n, 'stable')[0], rows = () => rowsOf(w, n).filter(r => r.unit === n + '-rider')
  const steeds = () => [...w.db.ridable.iter()].filter(r => r.health && r.home === stable()?.key), of = r => steeds().find(s => s.keeper === 'npc:' + r.key), learnt = () => rows().filter(r => !w.db.hiring.key.find(r.key))
  const each = () => {
    look()
    if (!stable()) return
    const all = steeds(), stood = placesOf(w, stable().key)
    assert.ok(all.length <= 2 && learnt().length <= 2, 'a stall and a place for each, no more')
    for (const s of all) assert.ok(!stood.some(p => p.x === cell(s.spotX) && p.z === cell(s.spotZ)), 'nobody has to work where one is kept')
  }
  // Nobody before one stands there; and one that is gone before they come costs them nothing.
  w.until('somebody sets out for the first', 1200, () => rows().length === 1, () => { each(); if (!steeds().some(s => s.parked && !s.keeper)) assert.equal(rows().length, 0, 'nothing to ride, and nobody goes to learn it') })
  const key = rows()[0].key, off = () => { for (const s of steeds()) w.db.ridable.key.update({...s, home: '', faction: '', keeper: 'player:c0ffeeA', parked: false}) }
  assert.ok(!w.db.hiring.key.find(key).until, 'on the way, not paid yet')
  off()
  w.until('they find it gone', 120, () => w.db.hiring.key.find(key)?.unit !== n + '-rider', () => { each(); assert.ok(!(w.db.hiring.key.find(key)?.unit === n + '-rider' && w.db.hiring.key.find(key).until), 'and pay nothing'); off() })
  assert.ok(w.db.folk.key.find(key) && w.db.station.key.find(key)?.unit !== n + '-rider', 'their place is free again')
  // Both kinds of job at once: riders with one each, and who holds the hall.
  w.until('two riders, each with a steed and a place of their own', 1500, () => learnt().length === 2 && learnt().every(r => r.kind && of(r)), each)
  assert.ok(learnt().every(r => paid.get(r.key)?.kind), 'and learnt it there')
  // This town has beds for no more than one of each of them there.
  const hall = role => rowsOf(w, n).filter(r => r.work === w.works(n, 'hall')[0].key && w.unit(n, r.unit).role === role && r.kind)
  w.until('militia and a guard at the hall as well', 900, () => hall('militia').length > 0 && hall('guard').length > 0, each)
  const home = () => learnt().length === 2 && learnt().every(r => isAt(w, r) && of(r)?.parked && !of(r).rider)
  w.until('off duty they are at their places, and the steeds in their stalls', 300, home, each)
  // Called out they go and fetch them, and afterwards all are back where they belong.
  const same = learnt().map(r => [r.key, r.kind, r.n, of(r).key].join()).sort()
  w.db.town.key.update({...w.town(n), raidAt: w.clock, raidUntil: 0n})
  w.until('up and out', 200, () => learnt().every(r => w.db.riding.key.find('npc:' + r.key)?.on === of(r)?.key), each)
  w.db.town.key.update({...w.town(n), raidUntil: w.clock, raidAt: w.clock + 9_000_000_000_000n})
  w.until('home again', 400, home, each)
  assert.deepEqual(learnt().map(r => [r.key, r.kind, r.n, of(r).key].join()).sort(), same, 'the same places, and the same steeds')
  notes.push(`mounts: ${w.ledger.rides} steeds paid for once each, two riders with one and a place each, out and back`)
}
for (const s of notes) console.log(s)
