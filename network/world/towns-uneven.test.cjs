// Outposts and what goes up round them on ground that isn't level (grades.ts, country.ts), in a room.
//   1. Towns choose such places by themselves, and workers pay for and put up every block of footing, every stair
//      and every fence as they do any other: each tick all seven resources are accounted for (fixtures/homes.cjs).
//      Nobody's feet jump on the stairs or the road, and people go in and out by them. The same at an outpost by
//      itself, with no road to its town, and at the gates of the hall.
//   2. An outpost, and a piece of road with a fence, knocked away: put back at their price, down to the footing.
//   3. What nobody has any more and has no way out of a hole in the footing, a shallow one and the deepest: each block goes in
//      under it, paid for as any other, and it comes up with them, alive, and is pushed off the floor in the end. What
//      is somebody's isn't moved so: there it waits.
//   4. A room saved by a game without this keeps all it has, as it was laid, and builds on uneven ground from then on.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-uneven.test.cjs [alpha|beta|saved]
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const given = {gather: true, coast: true, outposts: true, grows: true, change: p => {
  p.ridables = {kinds: {steed: {pace: 1.5, seat: 1.4, tall: 2.4, health: 8, rider: 75, skittish: true, regard: 10}}}
  p.towns.raid = {size: 2, first: 36000, for: 200}; Object.assign(p.towns.start, {gold: 3000, wood: 1000, stone: 2000, built: 99}) // within its walls all of a town stands from the first
  p.towns.deposits.find(d => d.resource === 'stone').each = 3000 }} // footing is of stone too, and one of these goes up twice
const {towns, check, open, out} = homes({...given, grades: true, fences: true, hall: 2})
const {HALL, groundAt, hallAt, pieceOf} = require(out + '/check/country.js'), {unpackBlocks, SECTION} = require(out + '/check/masonry.js'), {isStreet} = require(out + '/check/streets.js'), {lowest} = require(out + '/check/grades.js'), {spanOf} = require(out + '/check/survey.js')
const {footing, stair} = towns.grades, notes = [], seconds = w => Number(w.clock / 1_000_000n), cell = v => Math.floor(v + 0.5)
check(towns)
const workOf = (w, town, index) => w.db.townWork.key.find(town + '/' + index)
const blocksOf = (w, town, index) => unpackBlocks(w.db.townPlan.key.find(town + '/' + index)?.blocks ?? '')
const builtOf = w => [...w.db.outpost.iter(), ...w.db.lot.iter()].filter(o => workOf(w, o.town, hallAt(o.n))?.finished)
/** The cells of its stairs: before its door, outside its plot, or anywhere on a road. */
const stairsOf = (w, o) => blocksOf(w, o.town, hallAt(o.n)).filter(c => isStreet(o.name) ? c.id === stair : c.x < o.minX || c.x > o.maxX || c.z < o.minZ || c.z > o.maxZ)
// With no player near they walk a second's worth at a time, so how far their feet go up or down is held against how far
// they went: no stairs are steeper than one up for one along.
function watchOf(w, seen) {
  const feet = new Map(), stairs = new Map(), {sceneOf} = w.api.inside
  return () => {
    w.books()
    for (const o of builtOf(w)) if (!stairs.has(o.key)) stairs.set(o.key, new Set(stairsOf(w, o).map(c => c.x + ',' + c.z)))
    let scene
    for (const f of w.db.folk.iter()) {
      const b = w.db.npcBody.key.find(f.key), on = b && [...stairs.entries()].find(([, cells]) => cells.has(cell(b.x) + ',' + cell(b.z)))
      if (!b || !w.db.npc.key.find(f.key)?.health || !on && !feet.has(f.key)) { feet.delete(f.key); continue }
      scene ??= sceneOf(w.host, w.room, true)
      const y = scene.columns(cell(b.x), cell(b.z)) ? b.y : undefined, was = feet.get(f.key)
      if (y !== undefined && was !== undefined && !b.vy) { seen.jump = Math.max(seen.jump, Math.abs(y - was.y) - Math.hypot(b.x - was.x, b.z - was.z)); seen.ticks++ }
      if (on) { const who = seen.on.get(on[0]) ?? new Set(); who.add(f.key); seen.on.set(on[0], who) }
      // In the air there is nothing to stand on: whoever steps off a wall and is seen once a second lands far below.
      if (on && y !== undefined && !b.vy) feet.set(f.key, {x: b.x, y, z: b.z}); else feet.delete(f.key)
    }
  }
}
/** Until two of what stands out there have stairs of their own and people have been on them, and whatever else is asked for. */
function raisedUp(w, long, many = 2, also = () => true) {
  const seen = {jump: 0, ticks: 0, on: new Map()}, watch = watchOf(w, seen)
  const good = () => builtOf(w).filter(o => stairsOf(w, o).some(c => c.id === stair) && (seen.on.get(o.key)?.size ?? 0) >= 2)
  w.until(many + ' with stairs, in use', long, () => good().length >= many && also(), watch)
  assert.ok(seen.ticks > 5 && seen.jump <= 0.4, 'nobody\'s feet jump there: ' + seen.jump + ' in ' + seen.ticks)
  return good()
}
function sound(w, o) {
  const h = (x, z) => groundAt(w.room, w.seed, x, z), plan = blocksOf(w, o.town, hallAt(o.n)), low = new Map(), work = workOf(w, o.town, hallAt(o.n))
  assert.ok(work.finished && !work.missing)
  for (const c of plan) { const k = c.x + ',' + c.z; low.set(k, Math.min(low.get(k) ?? Infinity, spanOf(c).lo)) }
  for (const [k, y] of low) { const [x, z] = k.split(',').map(Number); assert.ok(y <= lowest(h, x, z) + 1e-6, 'nothing over open ground, not at its edge either') }
  if (!isStreet(o.name)) for (let x = o.minX; x <= o.maxX; x++) for (let z = o.minZ; z <= o.maxZ; z++) if (low.has(x + ',' + z)) assert.ok(h(x, z) <= o.base + 1e-6, 'none under it')
  return plan.filter(c => c.id === footing && c.y < o.base).length
}
const fenced = (w, o) => isStreet(o.name) && pieceOf(o).edge.some(i => towns.streets.fences[i]?.tall)
/** What there is by now at each root: pieces, those with a fence, and buildings. */
const tell = w => Object.entries(Object.groupBy(builtOf(w), o => o.town.split('/')[1] + (o.post === HALL ? "'s hall" : ' outpost ' + (o.post ?? o.n)))).map(([k, all]) => k + ' ' + all.filter(o => isStreet(o.name)).length + '/' + all.filter(o => fenced(w, o)).length + '/' + all.filter(o => o.name && !isStreet(o.name)).length).join(', ')
function play(room) {
  const w = open(room), house = o => o.name && !isStreet(o.name), some = is => builtOf(w).some(is)
  const steps = raisedUp(w, 5200, 2, () => some(o => house(o) && o.post === HALL) && some(o => house(o) && o.post !== HALL) && some(o => fenced(w, o))), all = builtOf(w), feet = all.map(o => sound(w, o))
  assert.ok(feet.some(n => n > 0))
  for (const o of w.db.outpost.iter()) assert.ok(!w.db.townWork.key.find(o.town + '/' + (hallAt(o.n) + 1)), 'no road of any other kind, nor to its town')
  notes.push(room + ': ' + all.map((o, i) => [o, i]).filter(([o]) => steps.some(s => s.key === o.key)).map(([o, i]) => (o.name ?? 'outpost') + ' on ' + feet[i] + ' blocks of footing with ' + stairsOf(w, o).filter(c => c.id === stair).length + ' stairs').join(', ') + ' by ' + seconds(w) + ' s; pieces/fenced/buildings: ' + tell(w))
  // 2. All of it down, and up again from the ground.
  const v = open(room, {from: w}), both = [steps[0], all.find(o => fenced(w, o) && o.key !== steps[0].key) ?? all.find(o => isStreet(o.name) && o.key !== steps[0].key)], down = () => both.filter(o => workOf(v, o.town, hallAt(o.n)).missing)
  for (const o of both) v.raze(workOf(v, o.town, hallAt(o.n)))
  assert.equal(down().length, 2)
  v.until('they are put up again, stairs, fence and all', 1800, () => !down().length, v.books)
  for (const o of both) sound(v, o)
  boxed(v, both)
}
/** A hole down to the ground, everywhere else as it was, with a steed at the bottom of it. */
function boxed(w, some) {
  const feet = r => w.api.inside.sceneOf(w.host, w.room, true).world.feet(r), at = (o, x, z) => blocksOf(w, o.town, hallAt(o.n)).map((c, i) => ({...c, i})).filter(c => c.x === x && c.z === z).sort((a, b) => a.y - b.y)
  const holes = some.flatMap(o => { const deep = new Map(); for (const c of blocksOf(w, o.town, hallAt(o.n))) if (c.id === footing) { const k = c.x + ',' + c.z; deep.set(k, (deep.get(k) ?? 0) + 1) }
    return [...deep].map(([k, n]) => ({o, n, x: +k.split(',')[0], z: +k.split(',')[1]})).filter(({n, x, z}) => spanOf(at(o, x, z)[0]).hi - groundAt(w.room, w.seed, x, z) > 0.7 && [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([i, j]) => at(o, x + i, z + j).length >= 2 && at(o, x + i, z + j)[1].y >= at(o, x, z)[Math.min(n, 2) - 1].y)) })
  const most = Math.max(...holes.map(h => h.n)), least = Math.min(...holes.map(h => h.n)), dig = (keeper, n) => {
    const {o, x, z} = holes.find(h => h.n === n), work = workOf(w, o.town, hallAt(o.n)), out = at(o, x, z), key = w.room + '/lost'
    w.lose(() => { for (const c of out) { const row = w.db.townBlocks.key.find(work.key + '/' + Math.floor(c.i / SECTION)), k = c.i % SECTION; w.db.townBlocks.key.update({...row, state: row.state.slice(0, k) + '0' + row.state.slice(k + 1)}) }
      w.db.townWork.key.update({...work, missing: out.length, stamp: work.stamp + 1n}) })
    w.db.ridable.key.delete(key)
    // Its height is from before there was anything there, as of one that hasn't moved since.
    w.db.ridable.insert({key, roomId: w.room, kind: 'steed', faction: '', home: '', parked: false, keeper, rider: '', x, z, y: 0, vy: 0, crouch: false, grip: 0, fx: 0, fz: 1, spotX: x, spotZ: z,
      health: 8, owed: 0, readyAt: 0n, downUntil: 0n, fears: '', placed: -1, until: 0n, revision: 0})
    const now = () => w.db.ridable.key.find(key), low = feet(now())
    return {o, n, x, z, out, now, low, left: () => workOf(w, o.town, hallAt(o.n)).missing}
  }
  for (const n of new Set([least, most])) {
    const h = dig('', n); let up = h.low, risen = 0
    w.until('the hole of ' + n + ' filled under it', 900, () => !h.left(), () => { w.books(); const y = feet(h.now()); if (y > up + 0.3) { assert.ok(y - up <= 1.3, 'one block at a time: ' + (y - up)); risen++; up = y } })
    const r = h.now(); sound(w, h.o)
    assert.ok(r.health === 8 && !r.rider && risen >= 1 && up >= spanOf(h.out[n - 1]).hi - 0.05, 'alive, and it came up on what was laid: ' + risen)
    assert.ok(!blocksOf(w, h.o.town, hallAt(h.o.n)).some(c => Math.abs(c.x - r.x) < 0.75 && Math.abs(c.z - r.z) < 0.75 && spanOf(c).lo < feet(r) + 1.8 && spanOf(c).hi > feet(r) + 0.6), 'in none of it')
    notes.push('out of a hole of ' + n + ' in ' + risen)
  }
  // Somebody's own is no such thing: only what wouldn't go into it is laid.
  const own = [...w.db.folk.iter()].find(f => w.db.npc.key.find(f.key)?.health), h = dig('npc:' + own.key, least)
  w.run(60); assert.ok(h.left() && Math.abs(feet(h.now()) - h.low) < 0.05, 'somebody\'s own stays where it is')
}
function saved(room) {
  const old = homes(given).open(room); old.until('one built round an outpost', 5200, () => [...old.db.lot.iter()].some(l => workOf(old, l.town, hallAt(l.n))?.finished), old.books)
  const w = open(room, {from: old}), plans = [...w.db.townPlan.iter()].map(p => [p.key, p.blocks, p.full]), rows = () => [...w.db.outpost.iter(), ...w.db.lot.iter()].map(o => ({...o})), was = rows()
  const people = [...w.db.folk.iter()].map(f => f.key)
  // Its workers go straight on, so what is in store is checked by the books: nothing given, nothing taken but what they lay.
  w.books(); w.run(0.1, w.books)
  assert.deepEqual(rows(), was); assert.deepEqual([...w.db.folk.iter()].map(f => f.key), people)
  raisedUp(w, 5200, 1)
  for (const [key, blocks, full] of plans) { const p = w.db.townPlan.key.find(key); assert.ok(p.blocks === blocks && p.full === full, 'laid as it was: ' + key) }
  notes.push('a saved ' + room + ' keeps its ' + was.length + ' and goes on')
}
const only = process.argv[2]
for (const [name, run] of [['alpha', () => play('alpha')], ['beta', () => play('beta')], ['saved', () => saved('beta')]]) if (!only || only === name) run()
console.log('PASS towns uneven: ' + notes.join('; '))
