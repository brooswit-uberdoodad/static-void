// Autonomous towns on the world server (towns.ts, townsfolk.ts and index.ts),
// with the module's real reducers, clocks and views over in-memory tables, two
// rival towns and the structures of fixtures/town-structures.json:
//   1. Nobody near, no orders: both towns dig, fell, carry, build and train,
//      then send a raid. Nothing comes free: every coin and log is accounted
//      for on every tick, against each block that went up.
//   2. One stroke of work: its exact price, and everything that refuses it.
//   3. A player opens a breach blow by blow, walks through it, and the town's
//      people come and mend it for exactly its price. Two players see the same.
//   4. A player fells a tree; its stump blocks, and can be jumped onto.
//   5. A worker shut in by their own town's blocks gets out, and they are mended.
//   6. What a new host clears and a resume keeps.
// Before them, the parts that need no tables: pack checks, sites and plans.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns.test.cjs [--cases FILE]
// FILE receives what the C# client must make of the same rows (tools/world/TownBlocksCheck.cs).
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const world = __dirname, out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-'))
const casesOut = process.argv[2] === '--cases' ? process.argv[3] : undefined
const sdk = process.env.STATIC_VOID_SDK_ROOT || (process.env.NODE_PATH || '').split(path.delimiter)[0]
assert.ok(sdk && fs.existsSync(path.join(sdk, 'spacetimedb')), 'set STATIC_VOID_SDK_ROOT or NODE_PATH to the locked dependencies')
const {towns, catalog, STUMP} = require('./fixtures/towns.cjs')(out)
const show = errors => ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'})
const program = ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
const errors = ts.getPreEmitDiagnostics(program)
assert.equal(errors.length, 0, show(errors))
program.emit()
fs.symlinkSync(sdk, out + '/node_modules', 'dir')
const moduleErrors = ts.getPreEmitDiagnostics(ts.createProgram([out + '/src/index.ts'], {strict: true, skipLibCheck: true, noEmit: true, isolatedModules: true,
  target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, lib: ['lib.es2021.d.ts', 'lib.dom.d.ts']}))
assert.equal(moduleErrors.length, 0, show(moduleErrors))
const notes = []

// ---- The parts without tables ----
const {checkTowns, atWar, blockOf} = require(out + '/check/towns.js')
const {SECTION, packBlocks, unpackBlocks} = require(out + '/check/masonry.js')
const objects = new Map(catalog.definitions.map(o => [o.id, o]))
const shapeOf = id => { const o = objects.get(id); return o?.shape && {shape: o.shape, height: o.height ?? 1, climb: o.climb} }
const check = def => checkTowns(def, id => objects.has(id), shapeOf, id => !!objects.get(id) && !shapeOf(id) && objects.get(id).solidHeight > 0)
check(towns)
const bad = (change, why) => assert.throws(() => check({...towns, ...change}), why)
bad({land: {road: {gold: 1}, plot: {gold: 2}}}, /land takes folk/) // a pack without townsfolk stands on free ground
bad({road: 700}, /road must be a floor/); bad({hall: 'keep'}, /hall must be a building/); bad({order: ['farm']}, /begin with the hall/)
bad({order: ['hall', 'barracks', 'farm']}, /barracks before farm/); bad({size: 40}, /size must be/)
bad({blocks: {...towns.blocks, 700: {gold: 1, hits: 99}}}, /hits must be/); bad({blocks: {20: {gold: 1}}}, /no cube/)
assert.ok(atWar(towns, 'ember', 'tide') && !atWar(towns, 'ember', 'ember'))

// ---- A room ----
const {api, client, timer, db, survey, walk, rolls} = require('./test-module.cjs')(out)
const ids = {}, id = name => ids[name] ??= {name, isEqual(o) { return o === this }, toHexString() { return 'c0ffee' + name }}
let a = client(id('A')), b = client(id('B')), clock = 1_000_000n, ticks = 0
const sync = () => { for (const p of [a, b]) p.timestamp.microsSinceUnixEpoch = clock }
function run(seconds, look = () => {}, folk = true) {
  for (let i = 0; i < seconds * 20; i++) {
    clock += 50_000n; sync()
    const camp = db.campClock.roomId.find('alpha')
    if (folk && camp && ++ticks % 2 === 0) api.campTurn(timer(clock), {clock: camp})
    const attack = db.attackClock.roomId.find('alpha'); if (attack) api.attackTurn(timer(clock), {clock: attack})
    const shot = db.shotClock.roomId.find('alpha'); if (shot) api.shotTurn(timer(clock), {clock: shot})
    look()
  }
}
const me = p => db.player.identity.find(p.sender), bodyOf = p => db.motion.identity.find(p.sender)
const townRow = name => db.town.key.find('alpha/' + name)
const worksOf = name => [...db.townWork.iter()].filter(w => w.town === 'alpha/' + name).sort((p, q) => p.index - q.index)
const folkOf = name => [...db.folk.iter()].filter(f => f.town === 'alpha/' + name && db.npc.key.find(f.key)?.health)
const roleOf = f => towns.towns[townRow(f.town.slice(6)).index].units.find(u => u.creature === f.unit).role
const stateOf = (work, i) => parseInt(db.townBlocks.key.find(work + '/' + Math.floor(i / SECTION))?.state[i % SECTION] ?? '0', 36)
const plans = new Map(), blocksOf = work => {
  if (!plans.has(work)) plans.set(work, unpackBlocks(db.townPlan.key.find(work).blocks))
  return plans.get(work)
}

sync()
api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
const seed = survey.seedFor('alpha', 0), sites = survey.townsOf(seed)
assert.deepEqual(sites.map(t => t.name), ['ember', 'tide'])
for (const t of sites) {
  const {x, z, size} = t.site, middle = Math.hypot(x + size / 2, z + size / 2)
  assert.ok(middle > towns.distance.min - 1 && middle < towns.distance.max + 1, t.name + ' stands ' + middle + ' cells off')
  assert.ok(t.trees.length > 40, 'a forest within reach: ' + t.trees.length)
}
const apart = Math.hypot(sites[0].site.x - sites[1].site.x, sites[0].site.z - sites[1].site.z)
assert.ok(apart > 200, 'the towns are far apart: ' + apart)

// ---- 1. Nobody near, no orders ----
// The books. What a town has and what its people carry changes only by what
// came out of the mine or off a tree, less the price of each block that went
// up or was mended, of each person trained, and what the fallen carried.
let was
const carried = name => { const c = {gold: 0, wood: 0}; for (const f of db.folk.iter()) if (f.town === 'alpha/' + name) { c.gold += f.gold; c.wood += f.wood } return c }
function reading() {
  const r = {towns: {}, blocks: new Map(), training: new Map(), folk: new Map(), felled: 0}
  for (const {name} of sites) { const t = townRow(name); if (t) r.towns[name] = {...t} }
  for (const s of db.townBlocks.iter()) r.blocks.set(s.key, s)
  for (const t of db.training.iter()) r.training.set(t.key + '@' + t.until, t)
  for (const f of db.folk.iter()) r.folk.set(f.key, f)
  for (const f of db.felling.iter()) r.felled += towns.wood.each - f.left
  return r
}
const paid = {blocks: 0, mended: 0, people: 0}
let quietTicks = 0
function books() {
  const now = reading()
  if (was && Object.keys(was.towns).length === 2 && Object.values(was.towns).every(t => t.born >= 6)) {
    const due = {}
    let logs = now.felled - was.felled
    for (const {name} of sites) {
      due[name] = {gold: was.towns[name].ore - now.towns[name].ore, wood: 0}
      assert.ok(now.towns[name].gold >= 0 && now.towns[name].wood >= 0 && now.towns[name].warGold >= 0 && now.towns[name].warWood >= 0, 'never in debt')
    }
    for (const [key, s] of now.blocks) {
      const before = was.blocks.get(key)?.state ?? '', name = s.work.split('/')[1]
      if (before === s.state) continue
      for (let k = 0; k < s.state.length; k++) {
        const from = parseInt(before[k] ?? '0', 36), to = parseInt(s.state[k], 36)
        if (to <= from) continue
        const price = blockOf(towns, now.towns[name].index, blocksOf(s.work)[s.section * SECTION + k].id)
        assert.equal(to, price.hits, 'a stroke leaves its block whole')
        due[name].gold -= price.gold; due[name].wood -= price.wood; paid.blocks++; if (from) paid.mended++
      }
    }
    for (const [key, t] of now.training) if (!was.training.has(key)) {
      const {cost} = towns.towns[now.towns[t.town.slice(6)].index].units.find(u => u.creature === t.unit)
      // A town with less than half its first hands left takes the next worker for whatever it has.
      const name = t.town.slice(6), hands = [...was.folk.values(), ...was.training.values()].filter(f => f.town === t.town && f.unit.endsWith('-worker')).length
      const short = t.unit.endsWith('-worker') && hands * 2 < towns.start.workers, pays = what => Math.min(cost[what] ?? 0, short ? was.towns[name][what] : Infinity)
      due[name].gold -= pays('gold'); due[name].wood -= pays('wood'); paid.people++
    }
    for (const [key, f] of was.folk) if (!now.folk.has(key)) { const d = due[f.town.slice(6)]; d.gold -= f.gold; d.wood -= f.wood }
    const has = (r, name) => { let gold = r.towns[name].gold + r.towns[name].warGold, wood = r.towns[name].wood + r.towns[name].warWood
      for (const f of r.folk.values()) if (f.town === 'alpha/' + name) { gold += f.gold; wood += f.wood }
      return {gold, wood} }
    let wood = 0
    for (const {name} of sites) {
      const x = has(was, name), y = has(now, name)
      assert.equal(y.gold - x.gold, due[name].gold, name + "'s gold at " + clock)
      wood += y.wood - x.wood - due[name].wood
    }
    assert.equal(wood, logs, 'wood comes off trees at ' + clock)
    quietTicks++
  }
  was = now
}
const first = {}, watch = () => {
  books()
  for (const {name} of sites) {
    const mark = (what, yes) => { if (yes) first[name + ' ' + what] ??= Number(clock / 1_000_000n) }
    for (const w of worksOf(name)) if (w.finished) mark(w.name + ' ' + w.index, true)
    mark('soldier', folkOf(name).some(f => roleOf(f) === 'soldier'))
    mark('raid', townRow(name)?.raids > 0)
  }
}
// A people of its own, not wherever it can stand: a worker who gets nowhere for long is stuck.
const spots = new Map()
let still = 0
const nobodyStuck = () => {
  for (const f of db.folk.iter()) {
    const n = db.npcBody.key.find(f.key), s = spots.get(f.key)
    if (roleOf(f) !== 'worker') continue
    if (!s || Math.hypot(s.x - n.x, s.z - n.z) > 1.5 || s.work !== f.gold + f.wood || db.npcBody.key.find(f.key).readyAt !== s.readyAt)
      spots.set(f.key, {x: n.x, z: n.z, work: f.gold + f.wood, readyAt: n.readyAt, at: clock})
    else still = Math.max(still, Number(clock - s.at) / 1e6)
  }
}
const minute = 60, each = () => { watch(); if (ticks % 20 === 0) nobodyStuck() }
run(17 * minute, each)
// Whoever was raided first may still have its second farm to finish: a minute more, at most.
const farms = name => worksOf(name).filter(w => w.finished && w.name === 'farm').length
for (let i = 0; i < 6 && sites.some(s => farms(s.name) < 2); i++) run(minute / 6, each)
assert.ok(quietTicks > 10_000 && paid.blocks > 3000 && paid.people > 8, JSON.stringify(paid))
for (const {name, plan} of sites) {
  const works = worksOf(name), done = works.filter(w => w.finished)
  assert.ok(done.some(w => w.name === 'barracks') && done.filter(w => w.name === 'farm').length >= 2, name + ' raised a farm and barracks: ' + done.map(w => w.name))
  assert.ok(first[name + ' soldier'] && first[name + ' raid'], name + ' trained soldiers and raided')
  // A building only ever starts behind a finished road, in the plan's order.
  assert.deepEqual(works.map(w => w.name), plan.works.slice(0, works.length).map(w => w.name))
  assert.ok(works.slice(0, -1).every(w => w.finished), 'one work after another')
}
assert.ok(still < 45, 'nobody stands about for long: ' + still + ' s')
assert.deepEqual([me(a).x, me(a).z, me(a).health], [0, 0, 20], 'the only player never moved, and was left alone')
notes.push('17 minutes with nobody near: ' + paid.blocks + ' blocks and ' + paid.people + ' people paid for to the coin')

// The rest wants a whole town, whichever of them the war went against: no more raids, until it has mended and has its hands again.
{
  const mended = () => worksOf('ember').every(w => !w.finished || !w.missing) && folkOf('ember').filter(f => roleOf(f) === 'worker').length >= towns.start.workers
  for (const {name} of sites) db.town.key.update({...townRow(name), raidUntil: townRow(name).raidUntil && clock})
  run(2, books) // called home, if they were out
  for (const {name} of sites) db.town.key.update({...townRow(name), raidAt: clock + 100_000_000_000n})
  let s = 0
  while (s < 600 && !mended()) { run(1, books); s++ }
  assert.ok(mended(), 'a town left alone recovers')
  notes.push('ember recovered from the war in ' + s + ' s')
}

// ---- 2. One stroke of work ----
const {inside} = api, ctx = () => ({...timer(clock), timestamp: {microsSinceUnixEpoch: clock}})
const ember = sites[0]
const stroke = (f, task) => inside.perform(ctx(), inside.characterOf(ctx(), 'npc:' + f.key), {act: 'work', task})
const stand = (f, at) => {
  db.npcBody.key.update({...db.npcBody.key.find(f.key), x: at.x, z: at.z, y: at.y, vy: 0, grip: 0, readyAt: 0n, downUntil: 0n})
  db.npc.key.update({...db.npc.key.find(f.key), x: walk.cellOf(at.x), z: walk.cellOf(at.z)})
}
const setHits = (work, i, hits) => { // as a blow would leave it
  const row = db.townWork.key.find(work), k = work + '/' + Math.floor(i / SECTION), s = db.townBlocks.key.find(k), c = [...s.state]
  c[i % SECTION] = hits.toString(36)
  db.townBlocks.key.update({...s, state: c.join('')})
  let missing = 0, hurt = 0
  blocksOf(work).forEach((q, j) => { const h = stateOf(work, j); if (!h) missing++; else if (h < blockOf(towns, 0, q.id).hits) hurt++ })
  db.townWork.key.update({...row, missing, hurt, stamp: row.stamp + 1n})
}
{
  const farm = worksOf('ember').find(w => w.name === 'farm' && w.finished).key, blocks = blocksOf(farm)
  // The end wall's bottom row: wood, with open ground outside it.
  const scene = inside.sceneOf(ctx(), 'alpha', true), open = (x, z) => {
    const c = scene.columns(x, z)
    return c && c.spans.every(s => s.hi <= ember.site.base + 0.01 || s.lo >= ember.site.base + 2) && !scene.solid(x, z) }
  let spot, i = -1
  for (let j = 0; j < blocks.length && i < 0; j++) if (blocks[j].y === ember.site.base && towns.blocks[blocks[j].id].wood && blocks[j].id !== towns.tilesets.town.floor && stateOf(farm, j) === 3)
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (open(blocks[j].x + dx * 2, blocks[j].z + dz * 2)) {
      i = j; spot = {x: blocks[j].x + dx * 2, z: blocks[j].z + dz * 2, y: ember.site.base}; break }
  assert.ok(i >= 0)
  const task = {on: 'block', work: farm, block: i}, at = blocks[i], [w1, w2] = folkOf('ember').filter(f => roleOf(f) === 'worker')
  for (const f of db.folk.iter()) if (f.key !== w1.key && f.key !== w2.key && Math.max(Math.abs(db.npc.key.find(f.key).x - at.x), Math.abs(db.npc.key.find(f.key).z - at.z)) < 6)
    stand(f, {x: ember.site.x - 30, z: ember.site.z - 30, y: 0})
  stand(w1, spot); stand(w2, spot)
  const stock = n => db.town.key.update({...townRow('ember'), gold: 50, wood: n}), wood = () => townRow('ember').wood
  const refused = why => { const before = JSON.stringify([stateOf(farm, i), townRow('ember').gold, wood()]); stroke(w1, task)
    assert.equal(JSON.stringify([stateOf(farm, i), townRow('ember').gold, wood()]), before, why)
    db.npcBody.key.update({...db.npcBody.key.find(w1.key), readyAt: 0n}) }
  stock(5)
  refused('a whole block takes nothing')
  setHits(farm, i, 0)
  assert.equal(worksOf('ember').find(w => w.key === farm).missing, 1)
  stock(0); refused('nothing in stock: nothing built')
  stock(5)
  stand(w1, {...spot, x: at.x + (spot.x - at.x) * 4, z: at.z + (spot.z - at.z) * 4}); refused('out of reach'); stand(w1, spot)
  stand(w2, {x: at.x, z: at.z, y: at.y}); refused('never where somebody stands'); stand(w2, spot)
  assert.equal(folkOf('tide').length > 0 && (stroke(folkOf('tide')[0], task), stateOf(farm, i)), 0, "nor by a rival's people")
  db.npcBody.key.update({...db.npcBody.key.find(w1.key), readyAt: clock + 1n})
  stroke(w1, task); assert.equal(stateOf(farm, i), 0, 'still at the last stroke')
  db.npcBody.key.update({...db.npcBody.key.find(w1.key), readyAt: 0n})
  stroke(w1, task); stroke(w2, task)
  assert.deepEqual([stateOf(farm, i), wood(), townRow('ember').gold], [3, 4, 50], 'two hands, one block, one price')
  assert.ok(db.npcBody.key.find(w1.key).readyAt > clock, 'and a moment to do it')
  assert.equal(db.npcBody.key.find(w2.key).readyAt, 0n, 'the second never struck')
  setHits(farm, i, 1); stock(1)
  db.npcBody.key.update({...db.npcBody.key.find(w1.key), readyAt: 0n})
  stroke(w1, task); stroke(w2, task)
  assert.deepEqual([stateOf(farm, i), wood()], [3, 0], 'mending a damaged block costs its price once')
  was = undefined
}
notes.push('one stroke, one block, one price; seven ways to be refused')

// ---- 3. A breach, and its mending ----
// Leave and come back where the last place says: the world loads round it.
const visit = (p, x, z, y = 0) => {
  if (db.explorer.identity.find(p.sender)) api.leave(p)
  const last = db.lastTile.identity.find(p.sender)
  db.lastTile.identity.update({...last, x, z, feet: y, feetSeed: BigInt(seed)})
  const next = client(p.sender)
  next.timestamp.microsSinceUnixEpoch = clock
  api.joinRoom(next, {roomId: 'alpha', intent: 'resume'})
  return next
}
const wield = (p, def, x, z) => {
  const at = {x: me(p).x, z: me(p).z}, item = [...db.item.iter()].find(i => i.def === def && i.x === x && i.z === z && !i.owner)
  db.player.identity.update({...me(p), x, z}); db.motion.identity.update({...bodyOf(p), x, z})
  api.pickUp(p, {itemId: item.id}); api.moveItem(p, {itemId: item.id, to: 'kit0.mainHand'}); api.setDrawn(p, {drawn: true})
  db.player.identity.update({...me(p), ...at}); db.motion.identity.update({...bodyOf(p), ...at})
}
api.joinRoom(b, {roomId: 'alpha', intent: 'join'})
wield(a, 'sword', 0, 2)
const swing = (p, dx, dz) => { api.windUp(p, {sequence: me(p).actionSeq + 1, ax: dx * 1_000_000, az: dz * 1_000_000, strafe: 0}); api.cancelAttack(p); run(1, () => {}, false) }
const walkOn = (p, dx, dz, seconds, act = 0, folk = false) => { for (let i = 0; i < seconds * 20; i++) {
  api.stepIntent(p, {sequence: bodyOf(p).sequence + 1, mx: Math.round(dx * 1000), mz: Math.round(dz * 1000), act: i ? 0 : act}); run(0.05, () => {}, folk) } }
// What the C# client is given and must make of it (tools/world/TownBlocksCheck.cs):
// a line for each work near, its blocks with the span the server gives each, the
// digits of each section, then what stands over some cells of the window.
const cases = [], spanText = q => [q.lo, q.hi, q.ramp ? 1 : 0, q.x ?? 0, q.z ?? 0, q.dx ?? 0, q.dz ?? 0, q.climb ?? 0].join(',')
function drawn(p) {
  const {works, masonry} = views(p), over = inside.sceneOf(ctx(), 'alpha', true).over, cx = Math.floor(me(p).x / survey.size), cz = Math.floor(me(p).z / survey.size)
  cases.push('frame ' + works.length)
  for (const w of works) cases.push(['work', w.key, w.town, w.name, w.index, w.full, blocksOf(w.key).map(q => [q.id, q.x, q.y, q.z, q.turns].join(',')).join(';'),
    blocksOf(w.key).map(q => spanText(survey.spanOf(q))).join(';')].join(' '))
  for (const m of masonry) cases.push(['section', m.work, m.section, m.state].join(' '))
  for (let x = (cx - 1) * survey.size; x < (cx + 2) * survey.size; x++) for (let z = (cz - 1) * survey.size; z < (cz + 2) * survey.size; z++) {
    const spans = over.spans(x, z)
    if (spans.length || (x + z) % 7 === 0) cases.push(['cell', x, z, spans.map(spanText).join(';')].join(' '))
  }
  cases.push('end')
}
const views = p => ({works: api.worksInMyWindow(p), masonry: api.masonryInMyWindow(p), stumps: api.stumpsInMyWindow(p), towns: api.townsInMyRoom(p)})
{
  // Their people stand still far off while the wall is opened.
  const scene = inside.sceneOf(ctx(), 'alpha', true), base = ember.site.base, wide = 1.8
  const clear = (x, z) => { const c = scene.columns(x, z)
    return !!c && c.base === base && !scene.solid(x, z) && c.spans.every(s => s.hi <= base + 0.01 || s.lo >= base + wide) }
  let hole
  for (const w of worksOf('ember').filter(w => w.finished && ['barracks', 'farm'].includes(w.name))) {
    const all = blocksOf(w.key), at = (x, y, z) => all.findIndex((q, j) => q.x === x && q.y === y && q.z === z && q.id !== towns.tilesets.town.floor && stateOf(w.key, j))
    for (let i = 0; i < all.length && !hole; i++) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const {x, y, z} = all[i], up = at(x, y + 1, z)
      if (y !== base || up < 0 || at(x, y, z) !== i || !towns.blocks[all[i].id].wood || !towns.blocks[all[up].id].wood) continue
      // One cell of wall, open ground on both sides of it, no doorway beside it.
      if ([1, 2, 3].every(n => clear(x - dx * n, z - dz * n) && clear(x + dx * n, z + dz * n)) &&
          scene.columns(x - dx, z - dz).spans.length === 0 && scene.columns(x + dx, z + dz).spans.length > 0)
        { hole = {work: w.key, i, up, x, z, dx, dz}; break }
    }
  }
  assert.ok(hole, 'a wall between a room and the open')
  a = visit(a, hole.x - hole.dx, hole.z - hole.dz, base); b = visit(b, hole.x - 2 * hole.dx, hole.z - 2 * hole.dz, base)
  run(0.5, () => {}, false)
  assert.deepEqual(views(a), views(b), 'two players side by side are sent the same')
  assert.ok(views(a).works.some(w => w.key === hole.work) && views(a).towns.length === 2)
  const {x, z, dx, dz} = hole, along = q => (bodyOf(q).x - x) * dx + (bodyOf(q).z - z) * dz
  for (const f of folkOf('ember')) if (Math.hypot(db.npc.key.find(f.key).x - x, db.npc.key.find(f.key).z - z) < 8) stand(f, {x: ember.site.x - 30, z: ember.site.z - 30, y: 0})
  walkOn(a, dx, dz, 1); assert.ok(along(a) < -0.5, 'the wall holds')
  drawn(a)
  const hits = []
  for (let n = 0; n < 10 && (stateOf(hole.work, hole.i) || stateOf(hole.work, hole.up)); n++) {
    swing(a, dx, dz); hits.push(stateOf(hole.work, hole.up) + ',' + stateOf(hole.work, hole.i))
  }
  assert.deepEqual(hits, ['2,3', '1,3', '0,3', '0,2', '0,1', '0,0'], 'blow by blow, from the top of it down')
  assert.deepEqual(views(a), views(b))
  const seen = views(b).masonry.find(m => m.work === hole.work && m.section === Math.floor(hole.i / SECTION))
  assert.equal(seen.state[hole.i % SECTION], '0', 'and both are told')
  assert.ok(views(b).towns[0].missing >= 2)
  drawn(a)
  walkOn(a, dx, dz, 1.2); assert.ok(along(a) > 0.8, 'through the breach: ' + along(a))
  // While somebody stands in it, it stays open; then it is mended, for its price.
  walkOn(a, -dx, -dz, 0.5)
  db.motion.identity.update({...bodyOf(a), x, z}); db.player.identity.update({...me(a), x, z}); db.explorer.identity.update({...db.explorer.identity.find(a.sender), x, z})
  // The town was left short by the stroke test: give it some to go on with, and see it wait first.
  db.town.key.update({...townRow('ember'), gold: 0, wood: 0, ore: 0})
  for (const f of folkOf('ember')) db.folk.key.update({...db.folk.key.find(f.key), gold: 0, wood: 0})
  was = undefined
  run(20, books)
  assert.equal(stateOf(hole.work, hole.i), 0, 'nothing goes up inside anybody')
  a = visit(a, x - 4 * dx, z - 4 * dz, base)
  let brokeAt = 0
  was = undefined
  for (let s = 0; s < 240 && !(stateOf(hole.work, hole.i) && stateOf(hole.work, hole.up)); s++) { run(1, books); brokeAt = s }
  assert.deepEqual([stateOf(hole.work, hole.i), stateOf(hole.work, hole.up)], [3, 3], 'the wall stands again after ' + brokeAt + ' s')
  assert.deepEqual(views(a).masonry, views(b).masonry)
  a = visit(a, x - dx, z - dz, base); walkOn(a, dx, dz, 1)
  assert.ok(along(a) < -0.5, 'and holds again')
  notes.push('a breach opened in 6 blows, walked through, and mended for its price ' + brokeAt + ' s after it was clear')
}

// ---- 4. A tree, and its stump ----
{
  const scene = inside.sceneOf(ctx(), 'alpha', true)
  const level = (x, z) => !scene.columns(x, z) && !scene.solid(x, z)
  const tree = ember.trees.find(({x, z}) => scene.tree(x, z) && !db.felling.key.find('alpha/' + x + '/' + z) && [1, 2, 3, 4].every(n => level(x - n, z) && level(x + n, z)))
  assert.ok(tree, 'a tree in the open')
  const {x, z} = tree
  a = visit(a, x - 1, z); b = visit(b, x - 3, z)
  walkOn(a, 1, 0, 0.5); assert.ok(bodyOf(a).x < x - 0.5, 'a tree stands in the way')
  for (let n = 1; n <= towns.wood.each / towns.bite; n++) {
    assert.equal(views(b).stumps.some(s => s.x === x && s.z === z), false)
    swing(a, 1, 0)
    assert.equal(db.felling.key.find('alpha/' + x + '/' + z).left, towns.wood.each - n * towns.bite)
  }
  const mine = views(b).stumps.find(s => s.x === x && s.z === z)
  assert.deepEqual([mine.object, views(a).stumps], [STUMP, views(b).stumps], 'both see the stump')
  assert.ok(!inside.sceneOf(ctx(), 'alpha', true).tree(x, z), 'nobody fells it twice')
  walkOn(a, 1, 0, 0.5); assert.ok(bodyOf(a).x < x - 0.5, 'a stump still blocks')
  walkOn(a, 1, 0, 0.4, 1)
  for (let n = 0; n < 20 && bodyOf(a).vy; n++) walkOn(a, 0, 0, 0.05)
  assert.deepEqual([me(a).x, me(a).z, bodyOf(a).y], [x, z, mine.base + 1], 'jumped onto it')
  walkOn(a, 1, 0, 0.6, 1); assert.ok(bodyOf(a).x > x + 0.8, 'and off its far side')
  notes.push('a tree felled in 5 blows, its stump blocks and is jumped onto')
  // Away and back, and through its chunk loading again.
  a = visit(a, 0, 0); b = visit(b, 0, 0)
  assert.equal(views(b).works.length + views(b).stumps.length, 0, 'nothing of a far town is sent')
  assert.equal(views(b).towns.length, 2, 'only how it is doing')
  a = visit(a, x - 1, z)
  assert.ok(views(a).stumps.some(s => s.x === x && s.z === z))
  walkOn(a, 1, 0, 0.5); assert.ok(bodyOf(a).x < x - 0.5, 'the stump is still there')
}

// ---- 5. Shut in ----
// Four posts round a worker, the corners between them open: nothing stands on
// the way out itself, only beside it. The worker takes some down and leaves by
// it, and only then is it made good, for its price. The same with a wall all
// round them three thick, of which they reach no more than two from where they stand.
for (const thick of [1, 3]) {
  const farm = worksOf('ember').find(w => w.name === 'farm' && w.finished).key, {base} = ember.site
  const plan = db.townPlan.key.find(farm), rows = [...db.townBlocks.iter()].filter(s => s.work === farm), blocks = blocksOf(farm)
  const scene = inside.sceneOf(ctx(), 'alpha', true), about = r => Array.from({length: 2 * r + 1}, (_, i) => i - r), square = r => about(r).flatMap(dx => about(r).map(dz => [dx, dz]))
  const open = (x, z) => { const c = scene.columns(x, z); return c && c.spans.every(s => s.hi <= base + 0.01 || s.lo >= base + 3) && !scene.solid(x, z) }
  const at = blocks.find(({x, z}) => square(2).every(([dx, dz]) => open(x + dx, z + dz)))
  assert.ok(at, 'floor enough in a farm')
  const wood = blocks.find(q => towns.blocks[q.id].wood).id
  const all = [...blocks, ...(thick > 1 ? square(thick).filter(([dx, dz]) => (dx || dz) && open(at.x + dx, at.z + dz)) : [[1, 0], [-1, 0], [0, 1], [0, -1]]).flatMap(([dx, dz]) => [0, 1, 2].map(k => ({id: wood, x: at.x + dx, y: base + k, z: at.z + dz, turns: 0})))]
  const set = blocks => {
    plans.delete(farm)
    db.townPlan.key.update({...plan, blocks: packBlocks(blocks), full: blocks.map(q => blockOf(towns, 0, q.id).hits.toString(36)).join('')})
    for (const s of [...db.townBlocks.iter()]) if (s.work === farm) db.townBlocks.key.delete(s.key)
    const full = db.townPlan.key.find(farm).full
    for (let s = 0; s * SECTION < blocks.length; s++) db.townBlocks.insert({...rows[0], key: farm + '/' + s, section: s, state: full.slice(s * SECTION, (s + 1) * SECTION)})
    db.townSite.key.update({...db.townSite.key.find(farm), sections: Math.ceil(blocks.length / SECTION)})
    const row = db.townWork.key.find(farm)
    db.townWork.key.update({...row, total: blocks.length, missing: 0, hurt: 0, stamp: row.stamp + 1n})
  }
  set(all)
  db.town.key.update({...townRow('ember'), gold: 500, wood: 500})
  const worker = folkOf('ember').find(f => roleOf(f) === 'worker'), where = () => db.npcBody.key.find(worker.key)
  for (const f of db.folk.iter()) if (f.key !== worker.key && Math.hypot(db.npc.key.find(f.key).x - at.x, db.npc.key.find(f.key).z - at.z) < 8) stand(f, {x: ember.site.x - 30, z: ember.site.z - 30, y: 0})
  stand(worker, {x: at.x, z: at.z, y: base})
  if (db.route.key.find(worker.key)) db.route.key.delete(worker.key)
  db.folk.key.update({...db.folk.key.find(worker.key), job: '', at: '', leg: 0, tries: 0, shun: '', nextAt: 0n})
  const posts = () => all.slice(blocks.length).filter((_, k) => !stateOf(farm, blocks.length + k)).length
  let left = 0, most = 0
  was = undefined
  run(2, books)
  assert.ok(Math.hypot(where().x - at.x, where().z - at.z) < 1, 'shut in')
  for (let s = 1; s <= 60 && !left; s++) { run(1, books); most = Math.max(most, posts()); if (Math.hypot(where().x - at.x, where().z - at.z) > 6) left = s }
  assert.ok(left && most, 'a worker shut in gets out: ' + most + ' blocks taken down')
  let whole = 0
  for (let s = 1; s <= 120 && !whole; s++) { run(1, books); if (!posts()) whole = s }
  assert.ok(whole && Math.hypot(where().x - at.x, where().z - at.z) > 1.5, 'and it is made good behind them')
  notes.push('a worker shut in by a wall ' + thick + ' thick took ' + most + ' blocks down, was out in ' + left + ' s, and all of it stood again ' + whole + ' s later')
  set(blocks)
  was = undefined
}

// ---- 6. Saves ----
{
  const before = JSON.stringify([...db.townBlocks.iter()].map(r => [r.key, r.state]))
  a = visit(a, 0, 0); b = visit(b, 0, 0)
  assert.equal(JSON.stringify([...db.townBlocks.iter()].map(r => [r.key, r.state])), before, 'a resume keeps every block')
  // A town that lies otherwise than the data has it is founded again rather than
  // half believed, and only that one (towns-upgrade.test.cjs).
  const works = worksOf('ember').length
  db.town.key.update({...townRow('tide'), plan: seed + ':1'})
  run(3)
  assert.ok(townRow('tide').plan !== seed + ':1' && worksOf('tide').length <= 3 && worksOf('ember').length >= works)
  api.leave(a); api.leave(b)
  const standing = clock; run(30)
  assert.ok(worksOf('ember').every(w => w.total) && [...db.folk.iter()].every(f => f.nextAt <= standing + 2_000_000n), 'an empty room stands still')
  const fresh = client(id('C')); fresh.timestamp.microsSinceUnixEpoch = clock
  api.joinRoom(fresh, {roomId: 'alpha', intent: 'host'})
  assert.equal(db.folk.count() + db.townBlocks.count() + db.route.count() + db.training.count(), 0, 'a new host starts the towns over')
}
if (casesOut) fs.writeFileSync(casesOut, cases.join('\n') + '\n')
fs.rmSync(out, {recursive: true, force: true})

console.log('towns: ' + notes.join('; '))
