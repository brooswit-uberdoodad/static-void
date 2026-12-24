// Conjured blocks (conjured.ts): the shapes they come in, over even and uneven ground; that a player and
// a town's own person raise them by the same rules, only where nothing and nobody is, never on or by a
// town's ground, at no charge where there is no room; that they hold people up and stop shots, and anybody
// knocks them down, which no town answers or pays for; and that nothing stays behind once they are over.
// Then with a town at work: a worker walled in goes on with it afterwards.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/conjured.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const S = 1_000_000n, SHAPES = {wall: 12, ring: 8, pillar: 10, steps: 12, bridge: 20, dome: 8}
const SPOT = shape => shape === 'wall' || shape === 'bridge' // where their user stands is no place for these
const BLOCK = 700, RAMP = 703
const quick = {kind: 'scroll', charges: 4, every: 60, cast: 0.2, recover: 0.2}
const list = [
  ...Object.entries(SHAPES).map(([shape, seconds]) => ({id: 'my_' + shape, ...quick, ai: 'foe', form: SPOT(shape) ? {kind: 'spot', who: 'foes', range: 10, radius: 1, delay: 0.2} : {kind: 'self'}, does: [{do: 'raise', shape, seconds}]})),
  {id: 'far_wall', ...quick, form: {kind: 'spot', who: 'foes', range: 10, radius: 1, delay: 0.2}, does: [{do: 'raise', shape: 'wall', seconds: 20}]},
  {id: 'dart', ...quick, form: {kind: 'bolt', who: 'foes', speed: 20, range: 9}, does: [{do: 'harm', n: 1}]},
  {id: 'burst', ...quick, form: {kind: 'spot', who: 'foes', range: 10, radius: 1, delay: 0.2}, does: [{do: 'burst', radius: 2, then: [{do: 'harm', n: 1}]}, {do: 'breach', n: 3, radius: 2}]}]
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'conjured-'))
require('./fixtures/towns.cjs')(out, pack => {
  const t = pack.towns
  t.order = ['hall', 'farm', 'barracks', 'farm']; t.start = {gold: 3000, wood: 3000, built: 1, workers: 6}; t.workers = 6; t.raid = {size: 9, first: 36000, for: 400}
  for (const town of t.towns) town.units = [town.units[0]]
  pack.conjured = {block: BLOCK, ramp: RAMP}; pack.usables = list
})
const compile = out => ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns', 'usables', 'conjured', 'pack'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
compile(out)
const {api, client, timer, db, survey} = require('./test-module.cjs')(out)
const {shapeOf} = require(out + '/check/conjured.js'), walk = require(out + '/check/walk.js'), {checkUsables} = require(out + '/check/usables.js')
const cellOf = walk.cellOf, at = (x, z) => x + ',' + z

// ---- What the data may say ----
{
  const item = (does, more = {}) => ({id: 'a', ...quick, form: {kind: 'self'}, does, ...more}), wall = {do: 'raise', shape: 'dome', seconds: 5}
  const no = (e, why, raises = true) => assert.throws(() => checkUsables([e], undefined, raises), why)
  checkUsables([item([wall])], undefined, true)
  no(item([wall]), /conjured/, false); no(item([{...wall, shape: 'tower'}]), /shape/); no(item([{...wall, seconds: 0}]), /seconds/); no(item([wall, wall]), /one/)
  for (const shape of ['wall', 'bridge']) no(item([{...wall, shape}]), /spot/)
  no(item([{do: 'burst', radius: 2, then: [wall]}]), /raise|one/); no(item([{do: 'harm', n: 1, shape: 'wall'}]), /shape/)
  no(item([wall], {form: {kind: 'bolt', who: 'foes', speed: 10, range: 10}}), /raise/)
}

// ---- The shapes ----
const flat = {height: () => 0, free: () => true}
const count = (r, id) => r.blocks.filter(b => b.id === id).length
{
  const go = (shape, land = flat, fx = 0, fz = 1) => shapeOf(shape, {x: 0, z: 0}, fx, fz, land)
  const sizes = {wall: [20, 0], ring: [24, 0], pillar: [4, 0], dome: [36, 0], steps: [3 * (0 + 1 + 2 + 3 + 4), 12], bridge: [21, 6]}
  for (const [shape, [blocks, ramps]] of Object.entries(sizes)) {
    const r = go(shape); assert.deepEqual([count(r, BLOCK), count(r, RAMP)], [blocks, ramps], shape)
    // The same turned any way, and no two in one place.
    for (const [fx, fz] of [[0, -3], [2, 1], [-5, 4]]) assert.equal(go(shape, flat, fx, fz).blocks.length, r.blocks.length)
    assert.equal(new Set(r.blocks.map(b => at(b.x, b.z) + ',' + b.y)).size, r.blocks.length)
    assert.deepEqual([...r.bases.keys()].sort(), [...new Set(r.blocks.map(b => at(b.x, b.z)))].sort())
    assert.ok(!r.bases.has('0,0') || shape === 'bridge' || shape === 'wall', shape + ' leaves room for whoever it goes up round')
  }
  assert.ok(go('wall').blocks.every(b => b.z === 0) && go('wall', flat, 1, 0).blocks.every(b => b.x === 0), 'across the way')
  // Some of a wall can stand, stairs and bridges only with their middle.
  const but = (...cells) => ({height: () => 0, free: (x, z) => !cells.includes(at(x, z))})
  assert.equal(go('wall', but('1,0', '-2,0')).blocks.length, 12); assert.equal(go('wall', {height: () => 0, free: () => false}), undefined)
  assert.equal(count(go('steps', but('1,2')), RAMP), 8); assert.equal(count(go('steps', but('0,1')), RAMP), 12, 'one cell on'); assert.equal(go('steps', but('0,3')), undefined)
  assert.equal(count(go('bridge', but('1,2')), RAMP), 4); assert.equal(go('bridge', but('0,-1')), undefined)
  assert.equal(go('pillar', but('0,1')).blocks[0].z, 2); assert.equal(go('pillar', but('0,1', '0,2')), undefined)
  // Over a ditch, and up a slope: each stands on its own ground, and the deck is level.
  const ditch = {height: (x, z) => Math.abs(z) <= 2 ? -4 : 0, free: () => true}, b = go('bridge', ditch)
  assert.ok(b.blocks.some(c => c.y <= -4 && c.z === 0), 'on piers'); assert.equal(Math.max(...b.blocks.filter(c => c.id === BLOCK).map(c => c.y)), 0)
  assert.equal(go('wall', {height: (x, z) => 9 * z, free: () => true}), undefined, 'not on a cliff')
  for (const steep of [0.2, 0.45, -0.3]) for (const shape of Object.keys(SHAPES)) {
    const land = {height: (x, z) => steep * z + 0.1 * x, free: () => true}, r = go(shape, land)
    for (const [k, base] of r?.bases ?? []) {
      const [x, z] = k.split(',').map(Number), ys = r.blocks.filter(c => at(c.x, c.z) === k).map(c => c.y).sort((p, q) => p - q)
      ys.forEach((y, i) => assert.equal(y, ys[0] + i, shape + ' has no gaps')); assert.ok(ys[0] <= land.height(x, z) && base >= ys[0] && ys[ys.length - 1] >= base, shape + ' reaches the ground')
    }
  }
}

// ---- In a room ----
const id = name => ({name, isEqual(o) { return o === this }, toHexString() { return 'c0ffee' + name }}), a = client(id('A')), b = client(id('B')), hex = p => p.sender.toHexString()
let clock = S, ticks = 0
const stamp = () => { for (const p of [a, b]) p.timestamp.microsSinceUnixEpoch = clock }; stamp()
api.joinRoom(a, {roomId: 'alpha', intent: 'host'}); api.joinRoom(b, {roomId: 'alpha', intent: 'join'})
const run = (seconds, camps = false, each) => {
  for (let i = 0; i < seconds * 20; i++) {
    clock += 50_000n; stamp(); ticks++
    const go = (name, reducer) => { const row = db[name].roomId.find('alpha'); if (row) reducer(timer(clock), {clock: row}) }
    if (camps && ticks % 2 === 0) go('campClock', api.campTurn)
    go('attackClock', api.attackTurn); go('shotClock', api.shotTurn)
    if (ticks % 2 === 0) for (const c of [...db.effectClock.iter()]) api.effectTurn(timer(clock), {clock: c})
    each?.()
  }
}
run(20, true)
const scene = () => api.inside.sceneOf(timer(clock), 'alpha', true), rows = () => [...db.conjured.iter()], cellsOf = row => { const n = JSON.parse(row.bases), c = []; for (let i = 0; i < n.length; i += 3) c.push({x: n[i], z: n[i + 1], base: n[i + 2]}); return c }
const actor = key => api.inside.characterOf(timer(clock), key), feet = c => scene().world.feet(c.body())
const loadLand = who => { const seed = survey.seedFor('alpha', 0)
  for (const c of survey.windowFor(db.explorer.identity.find(who))) if (!db.chunk.key.find(c.key)) db.chunk.insert({key: c.key, roomId: 'alpha', payload: JSON.stringify(survey.materialize('alpha', seed, c.cx, c.cz))}) }
const rest = key => { for (const t of ['attack', 'hitState', 'hitForce', 'sprint', 'casting', 'used']) (db[t].key ?? db[t].id).delete(key) }
const player = p => { const who = p.sender, key = 'player:' + hex(p); return {key, owner: hex(p), p, body: () => db.motion.identity.find(who), health: () => db.player.identity.find(who).health,
  use(slot, aim) { api.useIntent(p, {sequence: db.player.identity.find(who).actionSeq + 1, slot, item: [...db.item.iter()].find(i => i.owner === hex(p) && i.slot === 'quick:' + slot).id, ...aim}); return api.myUse(p)[0].answer },
  set(to, health = 20) { const cell = {x: cellOf(to.x), z: cellOf(to.z)}
    db.player.identity.update({...db.player.identity.find(who), ...cell, health}); db.explorer.identity.update({...db.explorer.identity.find(who), ...cell, readyAt: 0n, downUntil: 0n})
    db.motion.identity.update({...db.motion.identity.find(who), y: 0, vy: 0, crouch: false, grip: 0, ...to}); rest(key); loadLand(who) }} }
const folk = [...db.folk.iter()], person = f => { const key = 'npc:' + f.key; return {key, owner: key, f, body: () => db.npcBody.key.find(f.key), health: () => db.npc.key.find(f.key).health,
  use: (slot, aim) => api.inside.perform(timer(clock), actor(key), {act: 'use', slot, ...aim}),
  set(to, health = 20) { db.npc.key.update({...db.npc.key.find(f.key), x: cellOf(to.x), z: cellOf(to.z), health}); db.npcBody.key.update({...db.npcBody.key.find(f.key), y: 0, vy: 0, crouch: false, grip: 0, readyAt: 0n, downUntil: 0n, ...to}); rest(key) }} }
const A = player(a), B = player(b), N = person(folk[0]), M = person(folk[1])
const give = (c, def) => { for (const i of [...db.item.iter()]) if (i.owner === c.owner && i.slot === 'quick:0') db.item.id.delete(i.id)
  for (const r of [...db.usableCharge.iter()]) if (r.owner === c.key || r.owner === c.owner) db.usableCharge.id.delete(r.id)
  return db.item.insert({id: 0n, roomId: 'alpha', def, owner: c.owner, slot: 'quick:0', scope: 'alpha', x: 0, z: 0}).id }
const spentOf = item => !!db.usableCharge.id.find('item:' + item)
const gone = () => { for (const r of rows()) db.conjured.id.update({...r, until: 0n}); run(0.2); assert.equal(rows().length, 0) }
// Open land with nothing near, and level enough for anything.
const {over, columns, solid, world} = scene(), open = (x, z, r = 9) => { for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) if (solid(x + i, z + j) || columns(x + i, z + j)) return false; return true }
let HERE; for (let x = 12; x < 90 && !HERE; x++) for (let z = -60; z < 60 && !HERE; z++) if (open(x, z)) HERE = {x, z}
// And open land on a slope, for one pillar.
let SLOPE; for (let x = 12; x < 90 && !SLOPE; x++) for (let z = -60; z < 60 && !SLOPE; z++) { const hs = [[0, 0], [2, 0], [1, 1], [1, -1], [2, 1], [2, -1]].map(([i, j]) => world.height(x + i, z + j)); if (open(x, z, 5) && Math.max(...hs) - Math.min(...hs) > 0.3 && Math.abs(hs[1] % 1 - 0.5) < 0.3) SLOPE = {x, z} }
assert.ok(SLOPE, 'a slope'); const kept = (now, high) => assert.ok(Math.abs(now - high) <= 1 / 2048, `${high} is ${now}`); assert.ok(HERE, 'open land'); const EAST = {ax: 1000, ay: 0, az: 0}, DOWN = {ax: 950, ay: -200, az: 0}, OFF = {x: HERE.x - 7, z: HERE.z + 7}
const state = () => JSON.stringify([...db.townBlocks.iter()].map(r => [r.key, r.state])), owed = () => JSON.stringify([...db.townWork.iter()].map(w => [w.key, w.missing, w.total]))
let settled = [state(), owed()], stores = () => JSON.stringify([...db.townStore?.iter() ?? []], (k, v) => typeof v === 'bigint' ? String(v) : v), stored = stores()
const nothingLeft = () => { assert.equal(rows().length, 0); const s = scene(); for (let i = -12; i <= 12; i++) for (let j = -12; j <= 12; j++) { assert.equal(s.columns(HERE.x + i, HERE.z + j), undefined); assert.ok(!s.over.conjured(HERE.x + i, HERE.z + j)) }
  assert.deepEqual([state(), owed(), stores()], [...settled, stored], 'a town is not touched') }
const away = () => { B.set({x: HERE.x - 30, z: HERE.z}); M.set({x: HERE.x - 30, z: HERE.z + 3}); A.set(OFF); N.set({x: OFF.x - 2, z: OFF.z}) }
away(); nothingLeft()

for (const [name, c] of [['a player', A], ['a town\'s person', N]]) {
  const other = c === A ? N : A
  // Each shape, seen by a client as a town's work is, for its time and no longer.
  for (const [shape, seconds] of Object.entries(SHAPES)) {
    away(); c.set(HERE); const item = give(c, 'my_' + shape); assert.equal(c.use(0, SPOT(shape) ? DOWN : EAST) || '', '', name + ' ' + shape); run(0.5)
    const [row] = rows(); assert.ok(row, shape + ' of ' + name); assert.equal(row.key, c.key); assert.ok(spentOf(item))
    const s = scene(), all = [...db.player.iter()].map(p => db.motion.identity.find(p.identity)).concat([...db.folk.iter()].map(f => db.npcBody.key.find(f.key)))
    for (const {x, z} of cellsOf(row)) { assert.ok(s.over.conjured(x, z) && !s.over.town(x, z)); assert.ok(!all.some(b => Math.max(Math.abs(b.x - x), Math.abs(b.z - z)) < 0.5 + walk.RADIUS - 1e-9), shape + ' is in nobody') }
    B.set({x: HERE.x - 5, z: HERE.z}); const seen = api.worksInMyWindow(b).find(w => w.name === 'conjured'), parts = api.masonryInMyWindow(b).filter(m => m.work === seen.key)
    assert.equal(seen.town, ''); assert.equal(seen.blocks, row.blocks); assert.equal(parts.map(p => p.state).join(''), row.state)
    run(seconds - 1); assert.equal(rows().length, 1); run(1); nothingLeft(); assert.ok(!api.worksInMyWindow(b).some(w => w.name === 'conjured'))
  }
  // Somebody where it would go: that cell is left out, whoever it is, up or down.
  away(); c.set(HERE); give(c, 'far_wall'); assert.equal(c.use(0, DOWN) || '', ''); run(0.8); const whole = cellsOf(rows()[0]); assert.equal(whole.length, 5); gone()
  for (const [who, health] of [[other, 20], [B, 20], [B, 0]]) {
    away(); c.set(HERE); who.set({x: whole[1].x + 0.1, z: whole[1].z + 0.1}, health); const b0 = {...who.body()}
    give(c, 'far_wall'); assert.equal(c.use(0, DOWN) || '', ''); run(0.8)
    const [row] = rows(); assert.ok(row); assert.ok(cellsOf(row).length < 5 && !cellsOf(row).some(p => at(p.x, p.z) === at(whole[1].x, whole[1].z))); assert.deepEqual([who.body().x, who.body().z], [b0.x, b0.z]); gone()
  }
  // No room at all: refused, and nothing spent.
  { away(); c.set(HERE); const item = give(c, 'my_pillar'); other.set({x: HERE.x + 1.5, z: HERE.z}); assert.equal(c.use(0, EAST), 'place'); run(0.5); assert.equal(rows().length, 0); assert.ok(!spentOf(item)) }
  // By where people arrive.
  { const c0 = {x: 0, z: 0}; away(); c.set(c0); const item = give(c, 'my_pillar'); assert.equal(c.use(0, EAST), 'place'); assert.ok(!spentOf(item)) }
  // On a town's ground, and right beside it.
  { const [{site: {x, z, size}}] = survey.townsOf(survey.seedFor('alpha', 0))
    for (const p of [{x: x + size / 2 | 0, z: z + size / 2 | 0}, {x: x - 2, z: z + 5}, {x: x + 3, z: z - 2}]) for (const shape of ['pillar', 'ring']) {
      away(); c.set(p); const item = give(c, 'my_' + shape), aim = shape === 'pillar' ? EAST : {ax: 0, ay: 0, az: 1000}; c.use(0, aim); run(0.5)
      for (const r of rows()) for (const q of cellsOf(r)) for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) assert.ok(!scene().over.town(q.x + i, q.z + j), 'not by a town')
      if (!rows().length) assert.ok(!spentOf(item)); for (const r of rows()) db.conjured.id.update({...r, until: 0n}); run(0.2) }
    away(); assert.equal(state(), settled[0]) }
  // Whoever is up on them falls when they go, and lands on the ground.
  { away(); c.set(HERE); give(c, 'my_pillar'); c.use(0, EAST); run(0.5); const [cell] = cellsOf(rows()[0]), ground = scene().world.height(cell.x, cell.z)
    other.set({x: cell.x, z: cell.z, y: cell.base + 4}); const dead = B; dead.set({x: cell.x + 0.2, z: cell.z, y: cell.base + 4}, 0); const high = feet(actor(other.key) && other)
    assert.ok(Math.abs(high - cell.base - 4) < 1e-6, 'stands on it'); gone()
    assert.ok(other.body().y > 0 && other.body().vy < 0, 'falls'); assert.ok(Math.abs(feet(other) - high) < 1.01, 'from where it was'); assert.equal(dead.body().y, 0)
    run(4, true); settled = [state(), owed()]; if (other === N) assert.equal(other.body().y, 0, 'and is down'); nothingLeft() }
  // On uneven ground, over no whole height, they go on from exactly as high in the world as they were, standing or in the air.
  for (const [dx, dz] of [[0, 0], [0.31, -0.22], [-0.4, 0.37]]) for (const {up = 0, ...air} of [{}, {vy: -2, up: 0.6}, {vy: 3, up: 0.3}]) {
    away(); c.set(SLOPE); give(c, 'my_pillar'); assert.equal(c.use(0, EAST) || '', ''); run(0.5); const [cell] = cellsOf(rows()[0])
    other.set({x: cell.x + dx, z: cell.z + dz, y: cell.base + 4 + up, ...air}); const high = feet(other); gone(); kept(feet(other), high); const {vy} = other.body()
    assert.ok(air.vy ? vy === air.vy : vy < 0 && vy > -0.01, 'and falls from there') }
  // Anybody knocks them down, one block in three blows, and what stood on it comes with it.
  { away(); c.set(HERE); give(c, 'my_pillar'); c.use(0, EAST); run(0.5); const [row] = rows(), [cell] = cellsOf(row), people = api.inside.people, work = scene().over.blockAt(cell.x, cell.base + 1.5, cell.z)
    const side = {key: other.key, faction: 'wild', sparing: true}, hit = block => people.smash(timer(clock), side, {work: work.work, block}, 1)
    assert.deepEqual(hit(work.block), {took: 1, broke: false}); assert.equal(rows()[0].state.length, row.state.length); hit(work.block); assert.deepEqual(hit(work.block), {took: 1, broke: true})
    assert.equal(hit(work.block), undefined); const s = scene(); assert.ok(!s.over.blockAt(cell.x, cell.base + 2.5, cell.z)); assert.ok(s.over.blockAt(cell.x, cell.base + 0.5, cell.z)); assert.equal(rows().length, 1)
    for (let i = 0; i < 3; i++) hit(s.over.blockAt(cell.x, cell.base + 0.5, cell.z)?.block ?? 0); nothingLeft() }
  // With a burst that breaches, too.
  { away(); c.set(HERE); give(c, 'far_wall'); assert.equal(c.use(0, DOWN) || '', ''); run(1); const before = rows()[0].state; give(c, 'burst'); assert.equal(c.use(0, DOWN) || '', ''); run(1)
    assert.ok(!rows().length || rows()[0].state !== before); if (rows().length) gone(); nothingLeft() }
  // Three of one's own at a time, the oldest goes; and one in the way of another is not there twice.
  { away(); const ids = []; for (let i = 0; i < 4; i++) { c.set({x: HERE.x - 6 + 3 * i, z: HERE.z - 6}); give(c, 'my_pillar'); assert.equal(c.use(0, EAST) || '', ''); run(0.5); ids.push(rows().map(r => r.id).sort((p, q) => p < q ? -1 : 1).pop()) }
    assert.deepEqual(rows().map(r => r.id).sort((p, q) => p < q ? -1 : 1), ids.slice(1)); const all = rows().flatMap(cellsOf).map(p => at(p.x, p.z)); assert.equal(new Set(all).size, all.length); gone(); nothingLeft() }
}
// A swing meets them as it does a town's, whoever it is; one that is through is gone for the next.
for (const c of [A, N]) { away(); A.set(HERE); give(A, 'my_pillar'); A.use(0, EAST); run(0.5); const [cell] = cellsOf(rows()[0]), was = rows()[0].state
  const swing = () => api.inside.people.struck(timer(clock), 'alpha', {key: c.key, faction: 'wild', sparing: c === N}, {x: cell.x - 1, z: cell.z}, {x: 1, z: 0}, [cell.base + 0.5], 1.5, scene())
  assert.ok(scene().world.solid(cell.x, cell.base + 0.5, cell.z)); assert.equal(swing(), undefined, 'no town had any of it'); assert.notEqual(rows()[0].state, was, c.key)
  swing(); swing(); assert.equal(rows().length, 0, 'what stood on it falls with it'); nothingLeft() }
// The same for a townsperson's whole blow, start to end: no town has any of what it meets.
{ away(); A.set(HERE); give(A, 'my_pillar'); A.use(0, EAST); run(0.5); const [cell] = cellsOf(rows()[0]), was = rows()[0].state, held = N.body().equipment; A.set(OFF); N.set({x: cell.x - 1, z: cell.z, equipment: 'sword'})
  assert.equal(api.inside.perform(timer(clock), actor(N.key), {act: 'swing', ax: 1000, az: 0}) || '', ''); run(1.5); assert.ok(!rows().length || rows()[0].state !== was, 'it is hit'); N.set({...OFF, equipment: held}); if (rows().length) gone(); nothingLeft() }
// A shot stops at them, whoever's it is, theirs too.
for (const c of [A, N]) { const far = () => { give(c, 'dart'); assert.equal(c.use(0, EAST) || '', ''); let x = 0; run(1.5, false, () => { for (const r of db.projectile.iter()) if (r.stopped) x = r.x + r.vx * Number(r.stopped) / 1e6 }); run(12); return x - HERE.x }
  away(); c.set(HERE); const free = far(); c.set(HERE); give(c, 'far_wall'); assert.equal(c.use(0, DOWN) || '', ''); run(1); const [{x}] = cellsOf(rows()[0]); const short = far(); assert.ok(free > 6 && short < x - HERE.x && short > x - HERE.x - 1.1, c.key + ' ' + [free, short, x - HERE.x]); gone(); nothingLeft() }
// An AI raises them toward its foe, and only where there is room.
{ const foe = {key: B.key, radius: 0.3, height: 1.8}, wish = to => api.inside.use.wish(timer(clock), actor(N.key), to && {...foe, ...to}, scene().world)
  for (const item of ['my_pillar', 'my_wall']) { away(); N.set(HERE); B.set({x: HERE.x + 5, z: HERE.z}); give(N, item); run(0.2)
    const to = {x: HERE.x + 5, z: HERE.z, y: feet(B)}, want = wish(to); assert.ok(want && want.act === 'use' && want.ax > 0 && Math.abs(want.az) < want.ax / 4, item + ' ' + JSON.stringify(want)); assert.equal(wish(), undefined, 'no foe')
    assert.equal(N.use(0, want) || '', ''); run(0.6); assert.equal(rows().length, 1); assert.ok(cellsOf(rows()[0]).every(p => p.x > HERE.x && Math.max(Math.abs(p.x - B.body().x), Math.abs(p.z - B.body().z)) > 0.5)); gone()
    N.set({x: 0, z: 0}); B.set({x: 3, z: 0}); give(N, item); if (item === 'my_pillar') assert.equal(wish({x: 3, z: 0, y: 0}), undefined, 'no room') }
  nothingLeft() }
// ---- On ground left as it is, towns and all ----
{
  const w = require('./fixtures/homes.cjs')({gather: true, coast: true, outposts: true, grows: true, grades: true, fences: true, hall: 2, natural: true, change: p => { p.towns.raid = {size: 2, first: 36000, for: 200}
    p.conjured = {block: BLOCK, ramp: RAMP}; p.usables = list }}).open('alpha'), {db, api} = w, scene = () => api.inside.sceneOf(w.host, 'alpha', true)
  assert.ok(db.roomNatural.roomId.find('alpha') && scene().columns.ground); w.until('somebody', 60, () => db.folk.count() > 0)
  const {columns, solid, world} = scene(), who = [...db.folk.iter()][0].key, me = w.host.sender, body = () => db.npcBody.key.find(who), mine = () => db.motion.identity.find(me), feet = b => scene().world.feet(b), spots = []
  const free = (x, z) => { for (let i = -5; i <= 5; i++) for (let j = -5; j <= 5; j++) if (solid(x + i, z + j) || columns(x + i, z + j)) return false; return true }
  for (let x = -400; x < 400 && spots.length < 3; x += 9) for (let z = -400; z < 400 && spots.length < 3; z += 9) { const h = [[1, 0], [2, 0], [1, 1], [2, 1]].map(([i, j]) => world.height(x + i, z + j)); if (free(x, z) && Math.max(...h) - Math.min(...h) > 0.3 && Math.max(...h) - Math.min(...h) < 0.9) spots.push({x, z}) }
  assert.equal(spots.length, 3, 'slopes')
  const effects = n => { for (; n--;) { w.clock += 50_000n; w.host.timestamp.microsSinceUnixEpoch = w.clock; for (const clock of [...db.attackClock.iter()]) api.attackTurn(w.timer(w.clock), {clock}); for (const clock of [...db.effectClock.iter()]) api.effectTurn(w.timer(w.clock), {clock}) } }
  for (const p of spots) for (const [dx, dz] of [[0, 0], [0.31, -0.22]]) {
    const set = (row, b) => { db.npc.key.update({...db.npc.key.find(row), x: Math.round(b.x), z: Math.round(b.z)}); db.npcBody.key.update({...db.npcBody.key.find(row), vy: 0, crouch: false, grip: 0, readyAt: 0n, downUntil: 0n, ...b}) }
    const there = {x: cellOf(p.x), z: cellOf(p.z)}; db.player.identity.update({...db.player.identity.find(me), ...there}); db.explorer.identity.update({...db.explorer.identity.find(me), ...there}); db.motion.identity.update({...mine(), x: p.x - 3, z: p.z, y: 0})
    for (const c of w.survey.windowFor(there)) if (!db.chunk.key.find(c.key)) db.chunk.insert({key: c.key, roomId: 'alpha', payload: JSON.stringify(w.survey.materialize('alpha', w.seed, c.cx, c.cz))})
    set(who, {...p, y: 0}); for (const r of [...db.usableCharge.iter()]) db.usableCharge.id.delete(r.id); for (const i of [...db.item.iter()]) if (i.owner === 'npc:' + who) db.item.id.delete(i.id)
    db.item.insert({id: 0n, roomId: 'alpha', def: 'my_pillar', owner: 'npc:' + who, slot: 'quick:0', scope: 'alpha', x: 0, z: 0})
    assert.equal(api.inside.perform(w.timer(w.clock), api.inside.characterOf(w.host, 'npc:' + who), {act: 'use', slot: 0, ...EAST}) || '', ''); effects(8)
    const [row] = [...db.conjured.iter()], [x, z, base] = JSON.parse(row.bases); set(who, {x: x + dx, z: z + dz, y: base + 4}); db.motion.identity.update({...mine(), x: x - dx, z: z - dz, y: base + 4.5, vy: 1, crouch: false, grip: 0})
    const high = feet(body()), over = feet(mine()); assert.ok(Math.abs(high - base - 4) < 1e-6 && Math.abs(over - base - 4.5) < 1e-6)
    db.conjured.id.update({...row, until: 0n}); effects(1); assert.equal(Number(db.conjured.count()), 0); kept(feet(body()), high); kept(feet(mine()), over)
    // It is down on that ground from there, and never higher than it was on the way.
    let was = high; w.run(2, () => { const now = feet(body()); if (was < Infinity) assert.ok(now <= was + 1 / 1024, 'only down'); was = body().vy ? now : Infinity; return was === Infinity }); assert.equal(body().y, 0) }
}
// ---- A saved room in a game that raises none any more ----
{ const copy = v => typeof v === 'object' && v !== null && !v.isEqual && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)])) : v
  // On a slope and off the middle, so that a height counted from the wrong ground shows.
  away(); A.set(SLOPE); give(A, 'my_pillar'); A.use(0, EAST); run(0.5); const [row] = rows(), [cell] = cellsOf(row)
  A.set({x: cell.x + 0.3, z: cell.z - 0.2, y: cell.base + 4}); run(0.1); const high = A.body().y; assert.ok(high === cell.base + 4 && !A.body().vy, 'up on it')
  const seenBy = m => JSON.stringify([m.api.worksInMyWindow(a).filter(w => w.name === 'conjured'), m.api.masonryInMyWindow(a).filter(w => w.key.includes('/*'))])
  const was = seenBy({api}); assert.ok(was.length > 20)
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'conjured-')); require('./fixtures/towns.cjs')(plain, pack => { delete pack.conjured; pack.usables = list.filter(i => !JSON.stringify(i).includes('raise')) })
  compile(plain)
  for (const [title, edit] of [['its blocks still known', r => r], ['its blocks gone too', r => ({...r, blocks: r.blocks.replace('[' + BLOCK + ',', '[99999,')})]]) {
    const m = require('./test-module.cjs')(plain), all = [...db.conjured.iter()].map(copy); assert.equal(m.survey.conjured, undefined)
    for (const [name, table] of Object.entries(db)) for (const r of table.iter()) m.db[name].insert(name === 'conjured' ? edit(copy(r)) : copy(r))
    const p = {...a, db: m.db}, look = () => { const s = m.api.inside.sceneOf(m.timer(clock), 'alpha', true), n = m.api.worksInMyWindow(p).filter(w => w.name === 'conjured').length, blocks = m.api.masonryInMyWindow(p).filter(w => w.key.includes('/*')).length
      const met = !!s.world.solid(cell.x, cell.base + 1.5, cell.z); assert.deepEqual([!!s.over.conjured(cell.x, cell.z), n > 0, blocks > 0], [met, met, met], title + ': met just where it is seen'); return met }
    const clocks = [...m.db.effectClock.iter()], turn = micros => { for (const c of clocks) { if (!m.db.effectClock.scheduledId.find(c.scheduledId)) m.db.effectClock.insert(c); m.api.effectTurn(m.timer(micros), {clock: c}) } }, body = () => m.db.motion.identity.find(a.sender)
    assert.equal(all.length, 1); assert.equal(look(), title === 'its blocks still known')
    turn(clock)
    if (title === 'its blocks still known') { assert.equal(m.db.conjured.count() + 0, 1, 'for its time'); assert.equal(JSON.stringify([m.api.worksInMyWindow(p).filter(w => w.name === 'conjured'), m.api.masonryInMyWindow(p).filter(w => w.key.includes('/*'))]), was, 'the same to its client'); assert.ok(!body().vy); turn(row.until) }
    assert.equal(Number(m.db.conjured.count()), 0, title + ': and it goes'); assert.equal(look(), false); assert.ok(body().vy < 0 && body().y > 0, 'and whoever stood on it falls')
    kept(m.api.inside.sceneOf(m.timer(clock), 'alpha', true).world.feet(body()), high)
    // So does one who was falling past it already, no faster for it.
    m.db.conjured.insert(edit(copy(row))); m.db.motion.identity.update({...body(), y: high + 0.5, vy: -3, grip: 0}); turn(row.until); assert.equal(Number(m.db.conjured.count()), 0); assert.equal(body().vy, -3); kept(m.api.inside.sceneOf(m.timer(clock), 'alpha', true).world.feet(body()), high + 0.5) }
  gone(); run(4); away(); nothingLeft() }
// ---- With a town at work ----
{ const built = () => [...db.townWork.iter()].reduce((n, w) => n + w.total - w.missing, 0), before = built(); let held = 0, freed = 0

  // Shut in, out in the open: goes on once it is over.
  away(); N.set(HERE); B.set({x: HERE.x + 12, z: HERE.z}); give(B, 'my_dome'); const work = f => JSON.stringify([db.folk.key.find(f.key).job ?? '', db.route.key.find(f.key)?.legs ?? ''])
  B.set({x: HERE.x + 0.2, z: HERE.z + 0.2}); B.use(0, EAST); run(0.5); assert.equal(rows().length, 1); B.set({x: HERE.x - 30, z: HERE.z}); assert.ok(work(N.f))
  run(6, true, () => { const p = N.body(); if (Math.hypot(p.x - HERE.x, p.z - HERE.z) < 2.5) held++ }); assert.ok(held > 100, 'held ' + held)
  run(30, true, () => { const p = N.body(); if (p && Math.hypot(p.x - HERE.x, p.z - HERE.z) > 6) freed++ }); assert.equal(rows().length, 0); assert.ok(freed, 'on its way again')
  run(120, true); assert.ok(built() > before, 'and the town goes on building') }
console.log('PASS')
