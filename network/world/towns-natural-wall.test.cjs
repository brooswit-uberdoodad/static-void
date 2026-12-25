// A wall round a town on land left as it is (towns.ts ring.land, country.ts wallFor): laid out on its first day with the roads
// out through it, and built in its order as any town's is. Every piece stands on its own footing, so it goes up and down with the land.
//   1. What a pack may say of it, and that towns whose ground is levelled have the wall they had.
//   2. On both natural worlds: the same every time and a little at a time; on the edge of the square and nowhere else, no piece in
//      another or on a road, each with a block under every part of it down to the ground; a way on foot from the hall out by every
//      gate and into every piece; and with all of it up nobody walks in but by the roads and where no piece could stand.
//   3. In a room: the line is there from the first day and the wall goes up in the order, each block paid for; people go out and
//      come home, and somebody is on watch up on it. Saved and opened again it is the same, and what is shot down is put up again.
//   0. (height) Who is up on something counts the same on a hill as on ground under zero.
//   4. A natural town saved before there were such walls gets none, and loses nothing.
//   5. (kept, changed) One saved with a wall keeps that whatever the game says of such walls later: nothing, another depth, other
//      pieces, or its own ones in another size. The same gates and the same blocks, and in a room it is lived in, mended and gone on with.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-natural-wall.test.cjs [height|land|kept|changed|alpha|beta|saved]
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs'), only = process.argv[2], notes = []
const given = {gather: true, coast: true, outposts: true, grows: true, grades: true, fences: true, hall: 2, natural: true, change: p => {
  p.towns.raid = {size: 2, first: 36000, for: 200}
  for (const d of p.towns.deposits) if (d.resource === 'stone') d.each = 5000 // the footings of a whole town take more of it
  p.towns.buildings.house.homes = 20; p.towns.workers = 14 // hands enough for that many blocks, and somebody left to fight once the hall has its own
  for (const t of p.towns.towns) t.units.push({creature: t.name + '-archer', role: 'soldier', at: 'barracks', cost: {gold: 60, metal: 10}, seconds: 10, equipment: 'bow', health: 3, share: 2, rest: 0.6})
}}
const stage = homes({...given, walls: true}), {towns, open, out, NATURAL, COAST} = stage
const load = name => require(out + '/check/' + name + '.js')
const c = load('country'), {gradeAt, landChunk, shapeOf, size, townsOf} = load('survey'), {findPath} = load('nav'), streets = load('streets')
const key = o => o.x + ',' + o.z, isRing = o => o.name === c.RING
/** The square a natural town was laid out in, and how far in from its edge a cell is: under 0 is outside. */
const inFrom = ({x, z, size: n}, p) => Math.min(p.x - x, p.z - z, x + n - 1 - p.x, z + n - 1 - p.z)

function land() {
  const bad = (more, why) => assert.throws(() => require(homes({...given, walls: true, ...more}).out + '/check/survey.js'), why), change = f => ({change: p => { given.change(p); f(p.towns.ring.land, p.towns) }})
  bad(change(l => { l.runs = [] }), /the ring's land/); bad(change(l => { l.runs = ['nothing'] }), /the ring's land/); bad(change(l => { l.gates = 0 }), /the ring's land/); bad(change(l => { l.gates = 5 }), /the ring's land/); bad(change(l => { l.deep = 0 }), /the ring's land/)
  // A world of another seed is what it was.
  const plain = {...given, natural: false}, a = require(homes(plain).out + '/check/survey.js'), b = require(homes({...plain, change: p => { given.change(p); p.towns.ring.land = undefined }}).out + '/check/survey.js')
  for (const seed of [7, COAST[0]]) assert.deepEqual(a.townsOf(seed).map(t => t.plan.works), b.townsOf(seed).map(t => t.plan.works))
  const {solid, stands, lows, ground, slowly} = require('./fixtures/roots.cjs')(stage)
  for (const seed of NATURAL) for (const raw of townsOf(seed)) {
    const hall = c.hallFor('alpha', seed, raw), h = ground(seed), bare = c.withOutposts(c.settle('alpha', seed, raw, [hall]), [hall], () => undefined, h), square = bare.natural, rows = c.wallFor('alpha', seed, bare)
    assert.deepEqual(slowly(c.seekingWall('alpha', seed, bare)), rows, 'the same a little at a time')
    assert.equal(c.walledIn(bare), undefined)
    const here = c.withOutposts(c.settle('alpha', seed, raw, [hall, ...rows]), [hall, ...rows], () => undefined, h), ring = rows.filter(isRing), lanes = rows.filter(o => !isRing(o))
    assert.deepEqual(c.walledIn(here), square); assert.ok(lanes.every(o => o.name === 'road') && ring.length)
    assert.deepEqual(rows.map(r => r.n), rows.map((_, i) => rows[0].n + i))
    // Each road goes out over a side of its own, and there is a gate where it does.
    const {gates} = here.plan, at = p => ({x: p.x + here.site.x, z: p.z + here.site.z})
    assert.equal(gates.length, towns.ring.land.gates, 'as many ways out as it is to have'); assert.equal(new Set(gates.map(g => g.side)).size, gates.length)
    for (const g of gates) { assert.ok(inFrom(square, at(g.out)) < 0); assert.ok(inFrom(square, at(g.in)) > 0, JSON.stringify([seed, here.name, here.site, square, gates])) }
    const paved = new Map(lanes.flatMap(o => streets.rowsOf(c.pieceOf(o)).flat()).map(q => [key(q), q])), line = new Set(), deep = ring[0].maxX - ring[0].minX < ring[0].maxZ - ring[0].minZ ? ring[0].maxX - ring[0].minX + 1 : ring[0].maxZ - ring[0].minZ + 1
    for (const o of ring) for (let x = o.minX; x <= o.maxX; x++) for (let z = o.minZ; z <= o.maxZ; z++) {
      const k = x + ',' + z, d = inFrom(square, {x, z}); assert.ok(d >= 0 && d < deep, 'on the edge of the square'); assert.ok(!line.has(k), 'in no other piece'); assert.ok(!paved.has(k), 'on no road'); line.add(k)
    }
    // What goes up: the hall, those roads and every piece, each block with a price and a way down to the ground.
    const works = [hall, ...rows].map(row => { const made = c.raiseLot('alpha', seed, here, row); assert.ok(made?.cubes.length, 'it can be built: ' + JSON.stringify(row)); return {row, ...made} })
    const blocks = new Map(works.map(w => [c.hallAt(w.row.n), lows(w.cubes)])), up = c.withOutposts(c.settle('alpha', seed, raw, [hall, ...rows]), [hall, ...rows], n => blocks.get(n), h), spans = solid(seed, up, works, up.raised)
    const chunk = (x, z) => landChunk('alpha', seed, Math.floor(x / size), Math.floor(z / size))
    const on = {solid: (x, z) => chunk(x, z).solid.has(x + ',' + z), slopes: (x, z) => gradeAt(chunk(x, z).surface, x, z), columns: (x, z) => { const s = spans.get(x + ',' + z); return s && {base: up.raised(x, z), spans: s} }, drops: () => Infinity}
    const node = p => ({x: p.x, z: p.z, y: stands(up, spans, p)}), from = node({x: hall.doorX, z: hall.doorZ}), roads = new Set([...paved.keys(), key(from)])
    const walk = (to, inside, what) => { const way = findPath(on, from, to, {inside, hands: false, budget: 400000}); assert.ok(way?.every(n => n.move === 'walk'), 'on foot ' + what + ': ' + JSON.stringify([seed, here.name, from, to, way?.find(n => n.move !== 'walk')])) }
    for (const g of gates) walk([node(at(g.out))], (x, z) => roads.has(x + ',' + z), 'out along its road')
    for (const w of works) if (isRing(w.row)) walk(w.spots, (x, z) => inFrom(square, {x, z}) >= 0, 'into ' + w.row.n)
    // How much of the line is wall, and that what is not is a road, or too steep for one.
    let all = 0, open = 0
    for (let x = square.x; x < square.x + square.size; x++) for (let z = square.z; z < square.z + square.size; z++) { const d = inFrom(square, {x, z}); if (d < 0 || d >= deep) continue; all++; if (!line.has(x + ',' + z) && !paved.has(x + ',' + z)) open++ }
    notes.push(here.name + ' of ' + seed + ': ' + ring.length + ' pieces, ' + gates.length + ' gates, ' + Math.round(open / all * 100) + '% open' )
  }
}
/** Who is up on something and who is only high up, whatever the height of the land: on open ground a body's own height is over the ground there, and
 * over what is built, a stump or a tower's floor it is as blocks count it. */
function height() {
  const {aloft} = c, ground = 1000, stairs = 1002, wall = 1004, seen = []
  for (const h of [2.553, 40, -3.4, -40]) {
    const low = Math.floor(h), floor = low + 3 // the floor of a hall over a slope, at the highest of the ground under it
    // By cell: 0 is open ground, 1 is that hall where it stands deepest, 2 a piece of wall, 3 a stump, 4 a way of stairs
    const cols = {1: low, 2: low, 3: low, 4: low}, works = {1: [ground], 2: [wall], 4: [stairs]}
    const here = {natural: {x: 0, z: 0, size: 120}, site: {x: 0, z: 0, size: 0, base: floor}, raised: x => x === 3 ? undefined : cols[x], worksAt: x => works[x] ?? [],
      outposts: [{n: 0, base: floor}, {n: 1, base: low}, {n: 2, base: low}]}
    const up = (x, y) => aloft(here, x => x in cols ? {base: cols[x], spans: []} : undefined, {x, z: 0, body: {y}})
    seen.push([up(0, 0), up(0, 0.4), up(0, 2), up(1, floor), up(1, floor + 4), up(2, low + 1), up(2, low + 4), up(3, low + 1), up(4, low + 1)])
    assert.equal(aloft(here, () => undefined, {x: 0, z: 0}), false, 'nor anybody with no body yet')
  }
  // On the ground; a step up; in the air over it; on the hall's floor, and on the one over that; at the foot of a wall and on top of it; on a stump; on the stairs.
  for (const s of seen) assert.deepEqual(s, [false, false, true, false, true, false, true, false, false], 'the same on a hill as under zero')
}
const lots = (w, name) => [...w.db.lot.iter()].filter(l => l.town === w.room + '/' + name).sort((a, b) => a.n - b.n)
function play(room) {
  const w = open(room), {db} = w, seconds = () => Number(w.clock / 1_000_000n), rings = name => w.works(name).filter(isRing)
  w.until('a first day', 120, () => w.sites.every(s => w.town(s.name)?.born))
  const first = new Map(w.sites.map(({name}) => [name, lots(w, name).filter(isRing).map(l => ({...l}))]))
  for (const [name, all] of first) { assert.ok(all.length, name + ' has the line of its wall from the first day'); notes.push(name + ' ' + all.length + ' pieces') }
  w.until('a piece of it', 4000, () => w.sites.some(s => rings(s.name).some(k => k.finished)), w.books); notes.push(room + ': a first piece by ' + seconds() + ' s')
  // Out and home again, on their feet.
  const out = new Set(), home = new Set(), look = () => {
    w.books()
    for (const f of db.folk.iter()) { const m = db.npc.key.find(f.key), s = w.sites.find(s => f.town === room + '/' + s.name); if (!m?.health || !s) continue; const d = inFrom(s.natural, {x: m.x / 1, z: m.z / 1}); if (d < -3) out.add(f.key); else if (d > 6 && out.has(f.key)) home.add(f.key) }
  }
  const whole = () => w.sites.some(({name}) => rings(name).filter(k => k.finished).length >= first.get(name).length)
  // On one world they build all of one themselves; on the other the rest of it is there as they begin it, for what comes after.
  const by = room === 'beta' ? look : () => { look(); for (const {name} of w.sites) for (const k of rings(name)) if (!k.finished) w.raise(k) }
  w.until('all of a wall', 14000, whole, by); notes.push('all of one by ' + seconds() + ' s'); assert.ok(home.size, 'somebody has been out and home'); notes.push(home.size + ' out and home')
  const town = w.sites.find(({name}) => rings(name).filter(k => k.finished).length >= first.get(name).length)
  assert.deepEqual(lots(w, town.name).filter(isRing), first.get(town.name), 'as it was laid out')
  // Up on it, over whatever ground there is, for as long as nobody is called out.
  const body = f => db.npcBody.key.find(f.key), aloft = f => body(f).y > c.groundAt(room, w.seed, Math.floor(body(f).x + 0.5), Math.floor(body(f).z + 0.5)) + 1.5
  const onWatch = f => f.job === 'watch' && isRing(db.townWork.key.find(f.at.split('#')[0])) && aloft(f)
  w.until('an archer', 6000, () => w.people(town.name).some(f => f.unit.endsWith('-archer')), by); notes.push('an archer by ' + seconds() + ' s')
  w.until('somebody on watch up on it', 1500, () => w.people(town.name).some(onWatch), w.books); notes.push('on watch by ' + seconds() + ' s')
  // The other town's come in, and home again.
  const other = w.sites.find(s => s !== town), row = name => w.town(name), raiders = () => w.people(other.name).filter(f => f.raid), had = new Set()
  w.until('somebody to send', 9000, () => w.people(other.name).filter(f => /-(fighter|archer)$/.test(f.unit) && !db.hiring.key.find(f.key)).length > 2, by); notes.push('and to send by ' + seconds() + ' s')
  // Each raid goes for another part of a town, its outposts too: this one for what is inside the wall.
  const part = k => { const n = c.outpostAt(k.index), post = n >= c.LOT ? db.lot.key.find(k.key).post : n; return post === c.HALL ? undefined : post }
  const raids = [...new Set(w.works(town.name).filter(k => !['ring', 'road', 'path'].includes(k.name) && k.missing < k.total).map(part))].indexOf(undefined); assert.ok(raids >= 0)
  w.lose(() => db.town.key.update({...row(other.name), raids, raidAt: w.clock}))
  // It is the way in and out that counts here, not who wins: those sent don't fall to the few at home.
  w.until('in at them', 1500, () => raiders().some(f => inFrom(town.natural, body(f)) > 8), () => { w.books(); for (const f of raiders()) { had.add(f.key); const m = db.npc.key.find(f.key); if (m?.health) db.npc.key.update({...m, health: Math.max(m.health, 5)}) } }); notes.push('raiders in by ' + seconds() + ' s')
  w.lose(() => db.town.key.update({...row(other.name), raidUntil: w.clock, raidAt: w.clock + 90_000_000_000n}))
  w.until('home again', 1500, () => w.people(other.name).filter(f => had.has(f.key)).every(f => !f.raid && inFrom(town.natural, body(f)) < -3), w.books); notes.push('and gone by ' + seconds() + ' s')
  const next = open(room, {from: w}); assert.deepEqual(lots(next, town.name), lots(w, town.name))
  const [work] = next.works(town.name).filter(isRing); next.raze(work)
  next.until('it is put up again', 4000, () => !next.works(town.name).find(k => k.key === work.key).missing, next.books)
}
/** What a game may say of such walls after it has some. thick: deeper pieces, that of its saves are still there; other: its own ones are deeper now. */
const deeper = t => { t.structures.thick = {...structuredClone(t.structures.rampart), depth: 2}; t.structures.block = {...structuredClone(t.structures.stub), depth: 2}; t.ring.land = {runs: ['thick', 'block'], gates: 2, deep: 1} }
const LATER = {none: t => { t.ring.land = undefined }, thick: deeper, other: t => { t.structures.rampart.depth = t.structures.stub.depth = 2 }, gone: t => { deeper(t); delete t.structures.rampart; delete t.structures.stub }}
const games = {}, later = name => games[name] ??= homes({...given, walls: true, change: p => { given.change(p); LATER[name](p.towns) }})
/** The rows of a wall are all there is to know of it: its gates, and what stands or is still to go up. */
function kept() {
  const {solid, stands, lows, ground} = require('./fixtures/roots.cjs')(stage)
  for (const seed of NATURAL) for (const raw of townsOf(seed)) {
    const h = ground(seed), hall = c.hallFor('alpha', seed, raw), bare = c.withOutposts(c.settle('alpha', seed, raw, [hall]), [hall], () => undefined, h), rows = [hall, ...c.wallFor('alpha', seed, bare)]
    const was = c.withOutposts(c.settle('alpha', seed, raw, rows), rows, () => undefined, h), made = rows.map(r => c.raiseLot('alpha', seed, was, r))
    for (const name of Object.keys(LATER)) {
      const {out} = later(name), d = require(out + '/check/country.js'), at = require(out + '/check/survey.js').townsOf(seed).find(t => t.name === raw.name), why = name + ' ' + seed + ' ' + raw.name
      const here = d.withOutposts(d.settle('alpha', seed, at, rows), rows, () => undefined, h)
      assert.deepEqual(here.plan.gates, was.plan.gates, 'its gates: ' + why); assert.deepEqual(d.walledIn(here), was.natural, why); d.lookoutsOf(here)
      // What isn't the size it was laid out for any more, or isn't there, isn't begun. What is keeps every block, also over more footing than there may be now.
      const again = rows.map(r => d.raiseLot('alpha', seed, here, r)), same = name === 'none' || name === 'thick'
      rows.forEach((r, i) => { if (isRing(r) && !same) assert.equal(again[i], undefined, why); else assert.deepEqual(again[i], made[i], why + ' ' + r.n) })
      // A town with no wall gets none of what is there already, and has the way out it had.
      if (name === 'none') { const open = [hall], a = d.withOutposts(d.settle('alpha', seed, at, open), open, () => undefined, h); assert.deepEqual(a.plan.gates, bare.plan.gates, why); assert.equal(d.walledIn(a), undefined) }
    }
    // And with all of it up, each gate is still a way out on foot.
    const blocks = new Map(rows.map((r, i) => [c.hallAt(r.n), lows(made[i].cubes)])), d = require(later('none').out + '/check/country.js'), nav = require(later('none').out + '/check/nav.js')
    const up = d.withOutposts(d.settle('alpha', seed, raw, rows), rows, n => blocks.get(n), h), spans = solid(seed, up, rows.map((row, i) => ({row, ...made[i]})), up.raised), chunk = (x, z) => landChunk('alpha', seed, Math.floor(x / size), Math.floor(z / size))
    const on = {solid: (x, z) => chunk(x, z).solid.has(x + ',' + z), slopes: (x, z) => gradeAt(chunk(x, z).surface, x, z), columns: (x, z) => { const s = spans.get(x + ',' + z); return s && {base: up.raised(x, z), spans: s} }, drops: () => Infinity}
    const node = p => ({x: p.x, z: p.z, y: stands(up, spans, p)}), roads = new Set([key({x: hall.doorX, z: hall.doorZ}), ...rows.filter(o => o.name === 'road').flatMap(o => streets.rowsOf(c.pieceOf(o)).flat()).map(key)])
    for (const g of up.plan.gates) assert.ok(nav.findPath(on, node({x: hall.doorX, z: hall.doorZ}), [node({x: g.out.x + up.site.x, z: g.out.z + up.site.z})], {inside: (x, z) => roads.has(x + ',' + z), hands: false, budget: 400000})?.every(n => n.move === 'walk'), 'out by its road')
    notes.push('kept ' + raw.name + ' of ' + seed + ': ' + rows.filter(isRing).length + ' pieces')
  }
}
/** The same in a room, opened again by a game that says something else of its walls: one with some of that built, and some not. */
function changed() {
  const w = open('alpha'), rings = (w, name) => w.works(name).filter(isRing), walls = w => w.sites.map(({name}) => lots(w, name).filter(isRing))
  w.until('a first day', 120, () => w.sites.every(s => w.town(s.name)?.born)); w.until('two pieces of it each', 6000, () => w.sites.every(s => rings(w, s.name).length > 1), () => { for (const {name} of w.sites) for (const k of w.works(name)) if (!k.finished) w.raise(k) })
  for (const name of Object.keys(LATER)) {
    const next = later(name).open('alpha', {from: w}), had = walls(w), stood = next.sites.map(s => rings(next, s.name)), blocks = k => [...next.db.townBlocks.iter()].filter(b => b.work === k.key).map(b => b.state)
    const before = new Map(stood.flat().map(k => [k.key, blocks(k)])), [shot] = stood[0], out = new Set(), home = new Set()
    next.raze(shot)
    const look = () => { next.books(); for (const f of next.db.folk.iter()) { const m = next.db.npc.key.find(f.key), s = next.sites.find(s => f.town === 'alpha/' + s.name); if (!m?.health || !s) continue; const d = inFrom(s.natural, {x: m.x, z: m.z}); if (d < -3) out.add(f.key); else if (d > 6 && out.has(f.key)) home.add(f.key) } }
    next.until(name + ': what is shot down is put up again', 4000, () => !next.db.townWork.key.find(shot.key).missing, look)
    assert.deepEqual(blocks(shot), before.get(shot.key), name); for (const k of stood.flat()) if (k !== shot) assert.deepEqual(blocks(k), before.get(k.key), name + ' ' + k.key)
    assert.deepEqual(walls(next), had, name + ': the line as it was laid out')
    if (name === 'none' || name === 'thick') next.until(name + ': it goes on with it', 4000, () => next.sites.some((s, i) => rings(next, s.name).length > stood[i].length), look)
    next.until(name + ': out by its gates and home', 4000, () => home.size > 0, look)
    notes.push(name + ': ' + stood.flat().length + ' pieces kept, ' + home.size + ' out and home')
  }
}
/** A natural town that was founded before such towns had walls keeps to that: its buildings stand where one would go. */
function saved() {
  const w = homes(given).open('alpha'); w.until('a first day', 60, () => w.sites.every(s => w.town(s.name)?.born)); w.run(60)
  const had = [...w.db.lot.iter()].map(l => l.key), next = open('alpha', {from: w}); next.run(300, next.books)
  assert.ok(![...next.db.lot.iter()].some(isRing)); assert.ok(had.every(k => next.db.lot.key.find(k))); notes.push('one from before has none')
}
for (const [name, run] of [['height', height], ['land', land], ['kept', kept], ['changed', changed], ['saved', saved], ['alpha', () => play('alpha')], ['beta', () => play('beta')]]) if (!only || only === name) run()
console.log('PASS towns natural wall: ' + notes.join('; '))
