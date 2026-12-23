// What holds a town's blocks up (support.ts) in a room: whoever breaks a block,
// what leant on it comes down with it, in other works and across chunks too,
// once, for nobody's gain, and the workers put it back at its price, never
// before something would hold it. A great deal comes down over a few turns, the
// same after a restart. A town saved with blocks in the air keeps them until
// something near them goes, and a game that says nothing of strength goes on as ever.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-collapse.test.cjs
'use strict'
const assert = require('node:assert/strict')

const FURNITURE = [710, 719], strong = p => { for (const [id, b] of Object.entries(p.towns.blocks))
  Object.assign(b, {strength: 6}, +id >= FURNITURE[0] && +id <= FURNITURE[1] ? {bears: false} : {}) }
const ruled = source => source.replace("  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n  sling: {hand:'two', equipment:'sling'},")
  .replace("  if (player.equipment === 'bow')", "  if (player.equipment === 'sling') return {speed:14, range:18, gravity:10, damage:2, kind:'stone', cooldownMicros:2_000_000n};\n  if (player.equipment === 'bow')")
  + '\nexport const breaks = {stone:{blows:5, burst:1.2}};\nexport const fall = {safe:1, damage:1};'
const homes = require('./fixtures/homes.cjs'), on = homes({change: strong, ruled}), off = homes({ruled})
const {SECTION, packBlocks, unpackBlocks} = require(on.out + '/check/masonry.js'), {stepCost, NONE} = require(on.out + '/check/support.js'), {lob} = require(on.out + '/check/arrow.js')
const [STONE, WOOD, FLOOR, CRATE] = [700, 701, on.towns.tilesets.town.floor, 711]
const text = v => JSON.stringify(v, (_, x) => typeof x === 'bigint' ? x + 'n' : x), notes = []

// ---- Data that doesn't fit is refused ----
const with_ = blocks => () => on.check({...on.towns, blocks: {...on.towns.blocks, ...blocks}}), stone = on.towns.blocks[STONE]
with_({})()
for (const strength of [-1, 1.5, 17, '4']) assert.throws(with_({[STONE]: {...stone, strength}}), /strength must be/)
assert.throws(with_({[STONE]: {...stone, strength: undefined}}), /for all blocks or none/); assert.throws(with_({[STONE]: {...stone, bears: 1}}), /bears must be/)

// ---- The room as it is, read afresh each time ----
/** Every block of a town that stands, and what its cheapest way to the ground costs by a search of the whole town. */
function reckon(w, name = 'ember') {
  const base = w.sites.find(s => s.name === name).site.base, cells = new Map(), all = []
  for (const work of w.works(name)) states(w, work.key).forEach((hits, i) => {
    if (!hits) return
    const b = plan(w, work.key)[i], {lo, hi} = w.survey.spanOf(b), k = b.x + ',' + b.z
    const p = {x: b.x, z: b.z, lo, hi, id: b.id, at: work.key + '#' + i, bears: b.id < FURNITURE[0] || b.id > FURNITURE[1], cost: lo <= base ? 0 : NONE}
    all.push(p); cells.set(k, [...cells.get(k) ?? [], p])
  })
  for (let next = all.filter(p => !p.cost); next.length;) {
    const more = new Set()
    for (const p of next) for (let x = p.x - 1; x <= p.x + 1; x++) for (let z = p.z - 1; z <= p.z + 1; z++) for (const q of cells.get(x + ',' + z) ?? []) {
      const step = p.bears || !q.bears ? stepCost(q, p) : undefined
      if (step !== undefined && p.cost + step < q.cost) { q.cost = p.cost + step; more.add(q) }
    }
    next = [...more]
  }
  return all
}
const plans = new Map(), plan = (w, key) => { const s = w.db.townPlan.key.find(key).blocks; if (!plans.has(s)) plans.set(s, unpackBlocks(s)); return plans.get(s) }
const states = (w, key) => { const n = plan(w, key).length; let s = ''
  for (let i = 0; i * SECTION < n; i++) s = s.padEnd(i * SECTION, '0') + (w.db.townBlocks.key.find(key + '/' + i)?.state ?? '')
  return [...s.padEnd(n, '0')].map(c => parseInt(c, 36)) }
const hanging = (w, name) => reckon(w, name).filter(p => p.cost > 6).map(p => p.at).sort()
const standing = w => new Set(['ember', 'tide'].flatMap(n => w.works(n)).flatMap(k => states(w, k.key).flatMap((h, i) => h ? [k.key + '#' + i] : [])))
const lost = (w, had) => { const now = standing(w); return [...had].filter(at => !now.has(at)).sort() }
/** What should be gone: these, and then whatever a search of the whole town says doesn't hold, until all of it does. */
function expected(w, first) {
  const gone = new Set(first), {db} = w, back = [...db.townBlocks.iter()].map(r => ({...r}))
  for (let next = [...first]; next.length; next = hanging(w).filter(at => !gone.has(at))) for (const at of next) {
    gone.add(at)
    const [key, i] = at.split('#'), row = db.townBlocks.key.find(key + '/' + Math.floor(i / SECTION)), c = [...row.state]
    c[i % SECTION] = '0'; db.townBlocks.key.update({...row, state: c.join('')})
  }
  for (const r of back) db.townBlocks.key.update(r)
  return [...gone].sort()
}

// ---- What people do ----
const still = w => { for (const t of ['folk', 'town']) for (const r of [...w.db[t].iter()]) w.db[t].key.update({...r, nextAt: w.clock + 9_000_000_000n}) }
const awake = w => { for (const t of ['folk', 'town']) for (const r of [...w.db[t].iter()]) w.db[t].key.update({...r, nextAt: w.clock}) }
const ctx = w => ({...w.timer(w.clock), timestamp: {microsSinceUnixEpoch: w.clock}})
/** One of its workers beside a block does something to it at once. */
function stroke(w, at, clear) {
  const [work, n] = at.split('#'), i = Number(n), b = plan(w, work)[i], {lo} = w.survey.spanOf(b), f = w.people('ember', 'worker')[0] ?? w.people('ember')[0]
  w.clock += 50_000n
  w.db.npcBody.key.update({...w.db.npcBody.key.find(f.key), x: b.x + 1.5, z: b.z, y: lo - 0.6, vy: 0, grip: 0, readyAt: 0n, downUntil: 0n})
  const c = ctx(w), {inside} = w.api
  inside.perform(c, inside.characterOf(c, 'npc:' + f.key), {act: 'work', task: {on: 'block', work, block: i, ...clear && {clear}}})
}
const wealth = w => text([w.stores('ember'), w.stores('tide'), [...w.db.folk.iter()].map(f => [f.gold, f.wood]), [...w.db.item.iter()].length])
/** A plot with something else on it: [id, x, y, z, hits?] from its middle or another cell; hits 0 for what isn't there yet. */
function replan(w, key, cubes, from) {
  const {db} = w, s = db.townSite.key.find(key), base = w.sites.find(t => key.startsWith('alpha/' + t.name)).site.base, row = db.townWork.key.find(key)
  const x0 = from?.x ?? (s.minX + s.maxX) >> 1, z0 = from?.z ?? (s.minZ + s.maxZ) >> 1, full = cubes.map(([id]) => on.towns.blocks[id].hits), state = cubes.map(([, , , , hits], i) => hits ?? full[i])
  w.lose(() => {
    db.townPlan.key.update({...db.townPlan.key.find(key), blocks: packBlocks(cubes.map(([id, x, y, z]) => ({id, x: x0 + x, y: base + y, z: z0 + z, turns: 0}))), full: full.map(n => n.toString(36)).join('')})
    for (const r of [...db.townBlocks.iter()]) if (r.work === key) db.townBlocks.key.delete(r.key)
    for (let i = 0; i * SECTION < state.length; i++) db.townBlocks.insert({key: key + '/' + i, roomId: 'alpha', work: key, section: i, state: state.slice(i * SECTION, (i + 1) * SECTION).map(n => n.toString(36)).join('')})
    db.townSite.key.update({...s, sections: Math.ceil(state.length / SECTION)})
    db.townWork.key.update({...row, total: state.length, missing: state.filter(n => !n).length, hurt: state.filter((n, i) => n && n < full[i]).length, stamp: row.stamp + 1n})
  })
  return {base, x0, z0, at: (x, y, z) => key + '#' + cubes.findIndex(c => c[1] === x && c[2] === y && c[3] === z)}
}
const box = (id, xs, ys, zs) => xs.flatMap(x => ys.flatMap(y => zs.map(z => [id, x, y, z]))), to = (a, b) => Array.from({length: b - a + 1}, (_, i) => a + i)

// ---- 1. One of the town's own buildings, block by block ----
const w = on.open('alpha')
w.run(3); still(w)
const [hall] = w.works('ember', 'hall'), farm = w.works('ember', 'farm').find(k => k.finished), {db} = w
assert.ok(hall.finished && farm)
assert.deepEqual([hanging(w), hanging(w, 'tide')], [[], []], 'all of it stands')
{
  // All of the hall a block above its floor, in no order: walls, posts, steps and what stands about.
  let seed = 7, came = 0, most = 0, chunks = 0, struck = 0, later = 0
  const dice = n => { seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0; return (seed >>> 0) % n }
  const rich = wealth(w), prints = text([...db.townPlan.iter()]), key = db.townBlocks.key, {update} = key, writes = []
  const block = at => { const [k, i] = at.split('#'); return plan(w, k)[i] }, low = [...states(w, hall.key).keys()].map(i => hall.key + '#' + i).filter(at => block(at).y === w.sites[0].site.base + 1)
  for (;;) {
    const had = standing(w), all = low.filter(at => had.has(at)), at = all[dice(all.length)]
    if (!at) break
    const want = expected(w, [at])
    writes.length = 0; key.update = r => { writes.push(r.key); return update(r) }
    stroke(w, at, true); key.update = update
    const whole = !db.townFall.count()
    if (!whole) { later++; assert.ok(w.run(5, () => !db.townFall.count()), 'it ends') }
    assert.deepEqual(lost(w, had), want, at + ' and what leant on it, no more and no less')
    if (whole) assert.deepEqual(writes.sort(), [...new Set(want.map(b => b.split('#')[0] + '/' + Math.floor(b.split('#')[1] / SECTION)))].sort(), 'each row is written once')
    struck++; came += want.length - 1; most = Math.max(most, want.length)
    if (new Set(want.map(b => Math.floor(block(b).x / w.survey.size) + ',' + Math.floor(block(b).z / w.survey.size))).size > 1) chunks++
    // Out of everybody's way, at once.
    const {over} = w.api.inside.sceneOf(ctx(w), 'alpha', true)
    for (const b of want) { const {lo, hi} = w.survey.spanOf(block(b)), hit = over.blockAt(block(b).x, (lo + hi) / 2, block(b).z); assert.notEqual(hit && hit.work + '#' + hit.block, b) }
  }
  assert.ok(came > 50 && chunks, [came, chunks].join())
  assert.equal(wealth(w), rich, 'nobody has a coin more or less for it'); assert.equal(text([...db.townPlan.iter()]), prints, 'and the blueprint is what it was')
  for (const k of w.works('ember')) { const s = states(w, k.key), row = db.townWork.key.find(k.key); assert.equal(row.missing, s.filter(h => !h).length) }
  notes.push(`${struck} blocks out of the hall took ${came} with them, up to ${most} at once and ${chunks} times across a chunk's edge, ${later} times over more turns than one`)
}

// ---- 2. A bridge of our own on the farm's plot ----
// Two posts four up, a floor of planks between them seven long, a hut wall and two crates on that.
// A tile of ground floor by it: a building without any is taken for one saved before there were floors.
const TILE = [FLOOR, 0, 0, 2], bridge = [TILE, ...[-4, 4].flatMap(x => box(STONE, [x], to(0, 3), [0])), ...box(WOOD, to(-3, 3), [3], [0]), [WOOD, 0, 4, 0], [CRATE, 1, 4, 0], [CRATE, 1, 5, 0]]
// A block of flats on one post: 4 floors of 11 by 11, all of it held by the one.
const TOWER = [TILE, ...box(STONE, [0], to(0, 2), [0]), ...box(WOOD, to(-5, 5), to(3, 6), to(-5, 5))]
{
  const b = replan(w, farm.key, bridge), rich = wealth(w), had = standing(w)
  assert.deepEqual(hanging(w).filter(at => at.startsWith(farm.key)), [])
  // The far post holds six cells across the end of the first, which lies seven off: that one falls, and no more.
  stroke(w, b.at(-4, 2, 0), true)
  assert.deepEqual(lost(w, had), [b.at(-4, 2, 0), b.at(-4, 3, 0)].sort(), 'what stood on it; the planks reach the other post')
  stroke(w, b.at(4, 2, 0), true)
  assert.deepEqual(lost(w, had).length, 2 + 2 + 7 + 3, 'with that gone too, all that was between them and on them')
  assert.equal(wealth(w), rich)
  // Nothing is put where it would only come down again, or paid for it; what stands on the ground is.
  const stroked = at => { const before = [states(w, farm.key).join(''), wealth(w)]; w.lose(() => db.town.key.update({...w.town('ember'), gold: 500, wood: 500})); const paid = wealth(w); stroke(w, at); return [states(w, farm.key).join('') !== before[0], wealth(w) !== paid] }
  for (const at of [b.at(-4, 3, 0), b.at(0, 3, 0), b.at(1, 4, 0)]) assert.deepEqual(stroked(at), [false, false], at + ' has nothing under it')
  for (const at of [b.at(-4, 2, 0), b.at(-4, 3, 0), b.at(-3, 3, 0)]) assert.deepEqual(stroked(at), [true, true], at + ' has')
}
{
  // A blow of a player's sword, and a stone that breaks a whole post at once.
  const b = replan(w, farm.key, bridge.map(([id, x, y, z]) => [id, x, y, z, ...x === -4 && y === 1 ? [1] : []])), a = w.host
  const arm = def => { for (const i of [...db.item.iter()]) if (i.owner === a.sender.toHexString()) w.api.dropItem(a, {itemId: i.id})
    const m = db.motion.identity.find(a.sender), {id} = db.item.insert({id: 0n, roomId: 'alpha', def, owner: '', slot: '', scope: 'alpha', x: Math.round(m.x), z: Math.round(m.z)})
    w.api.pickUp(a, {itemId: id}); w.api.moveItem(a, {itemId: id, to: 'kit0.mainHand'}); w.api.setDrawn(a, {drawn: true}) }
  // Both come back where they were last seen, by the bridge, so that the world is loaded round them.
  const other = w.client({name: 'B', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeB' }}), {lastTile} = db
  other.timestamp.microsSinceUnixEpoch = w.clock; w.api.joinRoom(other, {roomId: 'alpha', intent: 'join'})
  for (const [p, x] of [[a, b.x0 - 4], [other, b.x0 - 6]]) {
    w.api.leave(p); lastTile.identity.update({...lastTile.identity.find(p.sender), x, z: b.z0 - 2, feet: b.base, feetSeed: BigInt(w.seed)})
    w.api.joinRoom(p, {roomId: 'alpha', intent: 'resume'})
  }
  const be = (x, z) => { db.player.identity.update({...db.player.identity.find(a.sender), x, z}); db.motion.identity.update({...db.motion.identity.find(a.sender), x, z, y: b.base, vy: 0}) }
  const seq = () => db.player.identity.find(a.sender).actionSeq + 1, had = standing(w)
  be(b.x0 - 4, b.z0 - 1); arm('sword')
  // What both are given is the same before and after, and what the server has.
  const seen = p => [...w.api.masonryInMyWindow(p)].filter(r => r.work === farm.key).sort((p, q) => p.section - q.section).map(r => r.state).join(''), agree = () => {
    other.timestamp.microsSinceUnixEpoch = w.clock
    assert.equal(seen(a), states(w, farm.key).map(h => h.toString(36)).join('')); assert.equal(seen(other), seen(a)) }
  agree()
  w.api.windUp(a, {sequence: seq(), ax: 0, az: 1_000_000, strafe: 0}); w.api.cancelAttack(a); w.run(1)
  assert.deepEqual(lost(w, had), [1, 2, 3].map(y => b.at(-4, y, 0)).sort(), 'the last blow takes it, and what stood on it')
  agree()
  assert.equal(states(w, farm.key)[b.at(0, 3, 0).split('#')[1]], 3, 'and hurts nothing else')
  be(b.x0 + 4, b.z0 - 5); arm('sling')
  // Somebody of the town's and a player stand on it by then.
  const deck = b.base + 4, on_ = w.people('ember')[0], body = () => db.npcBody.key.find(on_.key), theirs = () => db.motion.identity.find(other.sender)
  db.npcBody.key.update({...body(), x: b.x0 + 2, z: b.z0, y: deck, vy: 0, grip: 0}); db.npc.key.update({...db.npc.key.find(on_.key), x: b.x0 + 2, z: b.z0}); db.folk.key.update({...db.folk.key.find(on_.key), nextAt: 0n})
  db.player.identity.update({...db.player.identity.find(other.sender), x: b.x0 + 3, z: b.z0}); db.motion.identity.update({...theirs(), x: b.x0 + 3, z: b.z0, y: deck, vy: 0})
  const {health} = db.player.identity.find(other.sender)
  const d = lob(0, 0, 4.5, 14, 10)
  w.api.shootIntent(a, {sequence: seq(), ax: Math.round(d.x * 1000), ay: Math.round(d.y * 1000), az: Math.round(d.z * 1000)})
  // Whoever stood on it is on the ground, and not left in the air.
  w.run(3, () => { other.timestamp.microsSinceUnixEpoch = w.clock; w.api.stepIntent(other, {sequence: theirs().sequence + 1, mx: 0, mz: 0, act: 0}) })
  for (const of of [body, theirs]) assert.ok(of().y === b.base, 'down with it: ' + of().y)
  assert.equal(db.player.identity.find(other.sender).health, health, 'which is no fall, though the game has falls hurt')
  assert.equal(states(w, farm.key).filter(Boolean).length <= 3, true, 'a stone through the other brings down the rest: ' + states(w, farm.key)); agree()
  notes.push('a sword and a stone bring down a bridge, for two who look on alike, and whoever stands on it is on the ground')
  // Who broke it is kept with what of it is still to come down, each with their own.
  still(w)
  const t = replan(w, farm.key, [...TOWER.map(c => c[0] === STONE && c[2] === 1 ? [...c, 1] : c), [STONE, 4, 0, 4], ...box(WOOD, to(2, 4), [1], [4])]), whose = () => {
    const by = {}; for (const line of db.townFall.key.find('alpha/ember').blocks.split('\n')) { const cut = line.indexOf(' '); by[line.slice(cut + 1)] = line.slice(0, cut).split(',') }
    return by }
  be(t.x0, t.z0 - 1); arm('sword')
  w.api.windUp(a, {sequence: seq(), ax: 0, az: 1_000_000, strafe: 0}); w.api.cancelAttack(a)
  // The blow and no turn of the town's after it, which would go on with the rest.
  for (let i = 0; i < 20 && !db.townFall.count(); i++) {
    w.clock += 50_000n; w.host.timestamp.microsSinceUnixEpoch = w.clock
    for (const [table, turn] of [['attackClock', 'attackTurn'], ['shotClock', 'shotTurn']]) { const clock = db[table].roomId.find('alpha'); if (clock) w.api[turn](w.timer(w.clock), {clock}) }
  }
  assert.deepEqual(Object.keys(whose()), ['player:c0ffeeA'])
  stroke(w, t.at(4, 0, 4), true)
  const by = whose(), [npc] = Object.keys(by).filter(k => k.startsWith('npc:'))
  assert.equal(Object.keys(by).length, 2)
  assert.deepEqual(by[npc].map(k => k.split('#')[1]).sort(), [2, 3, 4].map(x => t.at(x, 1, 4).split('#')[1]).sort())
  w.run(2); assert.equal(db.townFall.count(), 0); assert.equal(states(w, farm.key).filter(Boolean).length, 2, 'down to what stands on the ground')
}

{
  // Planks over a road, held by the wall of the hall beside it: another building's blocks, down with that.
  const here = w.sites.find(s => s.name === 'ember'), {site} = here, road = w.works('ember', 'road').find(k => k.finished), rich = wealth(w)
  let at
  for (let x = site.x; x < site.x + site.size && !at; x++) for (let z = site.z; z < site.z + site.size && !at; z++) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const on = (n, i) => here.worksAt(x + n * dx, z + n * dz).includes(i)
    if (on(0, hall.index) && !on(0, road.index) && [1, 2, 3].every(n => on(n, road.index) && !on(n, hall.index))) at = {x, z, dx, dz}
  }
  const {dx, dz} = at, of = replan(w, hall.key, [[FLOOR, -dx, 0, -dz], ...box(STONE, [0], to(0, 2), [0])], at)
  const planks = replan(w, road.key, [[FLOOR, dx, 0, dz], ...[1, 2, 3].map(n => [WOOD, n * dx, 2, n * dz])], at), had = standing(w)
  assert.deepEqual(hanging(w), [])
  stroke(w, of.at(0, 1, 0), true)
  assert.deepEqual(lost(w, had), [of.at(0, 1, 0), of.at(0, 2, 0), ...[1, 2, 3].map(n => planks.at(n * dx, 2, n * dz))].sort()); assert.equal(wealth(w), rich)
  assert.deepEqual([hall.key, road.key].map(k => db.townWork.key.find(k).missing), [2, 3])
  notes.push('the hall takes what leant on it over the road along')
}

// ---- 3. The workers put it back ----
{
  const missing = () => db.townWork.key.find(farm.key).missing, key = farm.key
  // What was paid for here: what was paid for at all, but for what went up anywhere else.
  const blocks = () => w.ledger.blocks - [...db.townWork.iter()].reduce((n, k) => n + (k.key === key ? 0 : k.total - k.missing), 0)
  for (const k of w.works('ember')) if (k.key !== key && k.total) w.lose(() => { // everything else is whole
    for (const r of [...db.townBlocks.iter()]) if (r.work === k.key) db.townBlocks.key.delete(r.key)
    const full = db.townPlan.key.find(k.key).full
    if (k.finished) for (let i = 0; i * SECTION < full.length; i++) db.townBlocks.insert({key: k.key + '/' + i, roomId: 'alpha', work: k.key, section: i, state: full.slice(i * SECTION, (i + 1) * SECTION)})
    db.townWork.key.update({...db.townWork.key.find(k.key), missing: k.finished ? 0 : k.total, hurt: 0, stamp: k.stamp + 1n})
  })
  // With some of it that nothing ever holds, however strong: a ring of eight in the air.
  const ring = [[-1, -4], [0, -4], [1, -4], [1, -3], [1, -2], [0, -2], [-1, -2], [-1, -3]].map(([x, z]) => [WOOD, x, 2, z, 0])
  const b = replan(w, key, [...bridge.map(c => [...c, 0]), ...ring]), n = bridge.length
  w.lose(() => db.town.key.update({...w.town('ember'), gold: 900, wood: 900})); awake(w)
  let looks = 0
  w.until('the bridge stands again', 900, () => missing() === ring.length, () => { w.books(); if (++looks % 5 === 0) assert.deepEqual(hanging(w), [], 'and nothing of it is ever up before what holds it') })
  assert.ok(states(w, key).every((h, i) => !!h === i < n), 'all but the ring')
  const paid = blocks()
  // Nor sets out for it: they go on with what there is to do elsewhere.
  w.run(120, () => { w.books(); for (const f of w.people('ember')) assert.ok(!new RegExp(key + '#[0-9]').test(f.at), f.key + ' sets out for ' + f.at) })
  assert.deepEqual([blocks(), missing()], [paid, ring.length], 'nobody pays for that, over and over or once')
  // What was hurt is mended even so, and what falls again goes up again, at its price each time.
  still(w)
  for (let round = 1; round <= 2; round++) {
    w.lose(() => { stroke(w, b.at(-4, 0, 0), true); stroke(w, b.at(4, 0, 0), true) }); assert.equal(missing(), n - 1 + ring.length, 'all of it down but the tile')
    w.books(); const had = blocks()
    awake(w); w.until('and up, time ' + round, 900, () => missing() === ring.length, w.books); still(w)
    assert.equal(blocks() - had, n - 1, 'each block once')
  }
  notes.push(`the workers raised it three times, ${n - 1} blocks each, and never touched the ${ring.length} that nothing holds`)
}

// ---- 4. More than comes down in one turn ----
{
  const tower = TOWER, all = tower.length
  const count = r => states(r, farm.key).filter(Boolean).length
  still(w)
  const b = replan(w, farm.key, tower)
  assert.deepEqual(hanging(w).filter(at => at.startsWith(farm.key)), [])
  stroke(w, b.at(0, 1, 0), true)
  const first = all - count(w)
  assert.ok(first > 100 && first < 200, 'some at once: ' + first); assert.equal(db.townFall.count(), 1, 'and the rest is written down')
  // Another server, begun in the middle of it, takes the rest down just the same.
  const twin = on.open('alpha', {from: w}); still(twin)
  const took = []
  for (const r of [w, twin]) { let turns = 0; for (; r.db.townFall.count() && turns < 50; turns++) { const had = count(r); r.run(0.1); assert.ok(had - count(r) <= first, 'never more in one turn') } took.push(turns); assert.equal(count(r), 2, 'down to what stands on the ground') }
  assert.equal(took[0], took[1]); assert.ok(took[0] > 1)
  // Propped up at an edge in the middle of it, what that holds stays, and no more.
  const c = replan(w, farm.key, [...tower, ...box(STONE, [6], [0, 1], [0]), [STONE, 6, 2, 0, 0]])
  stroke(w, c.at(0, 1, 0), true); w.lose(() => db.town.key.update({...w.town('ember'), gold: 500, wood: 500}))
  const left = count(w); stroke(w, c.at(6, 2, 0)); w.run(1)
  const kept = count(w)
  assert.equal(db.townFall.count(), 0); assert.deepEqual(hanging(w).filter(at => at.startsWith(farm.key)), [])
  assert.ok(kept > 5 && kept < left, kept + ' of ' + left + ' stay')
  notes.push(`${all} blocks on one post come down ${first} at once and the rest in ${took[0]} turns, the same after a restart; a new post in the middle of it kept ${kept - 5} up`)
}

// ---- 5. A town saved in a game that knew nothing of this ----
{
  const old = off.open('alpha'); old.run(3); still(old)
  const [home] = old.works('ember', 'farm').filter(k => k.finished), b = replan(old, home.key, bridge), had = standing(old)
  stroke(old, b.at(-4, 0, 0), true); stroke(old, b.at(4, 0, 0), true); old.run(1)
  assert.deepEqual(lost(old, had), [b.at(-4, 0, 0), b.at(4, 0, 0)].sort(), 'there, what is over a hole stays'); assert.equal(old.db.townFall.count(), 0)
  const tables = ['town', 'townWork', 'townPlan', 'townSite', 'townBlocks', 'townStock', 'folk', 'npc', 'training', 'hiring', 'felling', 'growth', 'burden'], dump = r => tables.map(t => [...r.db[t].iter()].map(text).sort())
  const now = on.open('alpha', {from: old}), kept = dump(old)
  assert.equal(hanging(now).length, bridge.length - 3, 'all in the air')
  now.run(5)
  assert.deepEqual(dump(now), kept, 'published over it, not a block or anything else is gone')
  // Its workers mend it from the ground up: put back what holds it, and it is as sound as any.
  const twin = on.open('alpha', {from: now})
  awake(twin); twin.lose(() => twin.db.town.key.update({...twin.town('ember'), gold: 900, wood: 900}))
  twin.until('mended', 600, () => !twin.db.townWork.key.find(home.key).missing, twin.books); assert.deepEqual(hanging(twin).filter(at => at.startsWith(home.key)), [])
  // Break some of it instead, and what hangs by it goes.
  stroke(now, b.at(-4, 2, 0), true)
  assert.deepEqual(states(now, home.key).filter(Boolean).length, 1, 'all but the tile')
  notes.push(`a saved town keeps its ${bridge.length - 3} hanging blocks through the update, until one of them is broken or somebody props them up`)
}
console.log('PASS collapse: ' + notes.join('; '))
