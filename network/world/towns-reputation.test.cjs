// What each town makes of a player (repute.ts, towns.ts reputation), with four
// towns at war with one another: a killing or damage to its blocks costs the one
// it was done to and pleases each of the others, once, and only what a player
// did. Below 0 a town is after them, and it climbs back by the server's clock.
// They come in and get up again at the town that thinks most of them, by lot
// among equals, somewhere they can stand and leave. A saved grudge becomes a
// score that ends when it would have; without such numbers all is as ever.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-reputation.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const NAMES = ['ember', 'tide', 'moss', 'dusk']
const ruled = source => source.replace("  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n  sling: {hand:'two', equipment:'sling'},")
  .replace("  if (player.equipment === 'bow')", "  if (player.equipment === 'sling') return {speed:14, range:18, gravity:10, damage:2, kind:'stone', cooldownMicros:2_000_000n};\n  if (player.equipment === 'bow')")
  .replace('export function roomItems(_origin:Cell, _ground:Ground) {', "export function roomItems(at:Cell, _ground:Ground) {\n  if (at) return [{item:'sword', x:at.x+2, z:at.z+2}];")
  + '\nexport const breaks = {stone:{blows:5, burst:1.2}};\nexport const fall = {safe:7, damage:20};\n'
let out
const build = (reputation, change) => {
  out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-reputation-')); const at = out
  process.on('exit', () => fs.rmSync(at, {recursive: true, force: true}))
  require('./fixtures/towns.cjs')(out, pack => {
    const t = pack.towns, units = JSON.stringify(t.towns[0].units)
    t.towns = NAMES.map(name => ({name, units: JSON.parse(units.replaceAll('ember', name))}))
    t.order = ['hall', 'farm', 'barracks', 'farm']
    t.start = {gold: 3000, wood: 3000, built: 6, workers: 6}; t.workers = 6; t.raid = {size: 4, first: 36000, for: 400}
    for (const b of Object.values(t.blocks)) b.strength = 16
    if (reputation) t.reputation = reputation
    change?.(t)
  }, ruled)
  ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns', 'repute'].map(f => out + '/src/' + f + '.ts'),
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
  return out
}
const testModule = require('./test-module.cjs'), sec = 1_000_000n
const NUMBERS = {kill: {loss: 40, gain: 20}, block: {loss: 2, gain: 1}, fade: 3, least: -320, most: 200}

// ---- The numbers alone ----
{
  build(NUMBERS); const {faded, shifted, owed, ranked, badReputation} = require(out + '/check/repute.js')
  const from = {score: -10, at: 0n}
  assert.deepEqual([2, 3, 7, 29, 30, 99].map(s => faded(NUMBERS, from, BigInt(s) * sec).score), [-10, -9, -8, -1, 0, 0])
  let step = from; for (let i = 1; i <= 200; i++) step = faded(NUMBERS, step, BigInt(i) * sec / 7n)
  assert.deepEqual(step, faded(NUMBERS, from, 200n * sec / 7n), 'as often as anybody looks')
  assert.deepEqual(faded(NUMBERS, {score: 50, at: 0n}, 999n * sec), {score: 50, at: 0n}, 'what they thank for stays')
  assert.equal(shifted(NUMBERS, {score: 190, at: 0n}, sec, 20).score, 200); assert.equal(shifted(NUMBERS, {score: -310, at: 0n}, sec, -40).score, -320)
  assert.equal(shifted(NUMBERS, undefined, sec, -40).score, -40)
  assert.deepEqual([0, 1, 3, 4, 120, 99999].map(s => owed(NUMBERS, s) + 0), [0, -1, -1, -2, -40, -320])
  const score = {a: 5, b: 7, c: 5, d: -1, e: 5}, seen = new Set()
  for (let i = 0; i < 30; i++) seen.add(ranked(Object.keys(score), n => score[n], () => (i % 30) / 30).join(''))
  assert.ok([...seen].every(s => s[0] === 'b' && s[4] === 'd')); assert.deepEqual([...new Set([...seen].map(s => s[1]))].sort(), ['a', 'c', 'e'])
  ranked(['a', 'b', 'd'], n => score[n], () => assert.fail('no lot without a tie'))
  for (const bad of [5, {}, {...NUMBERS, kill: {loss: 1}}, {...NUMBERS, block: {loss: -1, gain: 0}}, {...NUMBERS, fade: 0}, {...NUMBERS, least: 0}, {...NUMBERS, most: 0.5}])
    assert.throws(() => testModule(build(bad)), /reputation/, JSON.stringify(bad))
  assert.ok(badReputation(5)); assert.throws(() => testModule(build(NUMBERS, t => { t.forgive = {after: 20, most: 60} })), /either forgive or reputation/)
}

// ---- A room to play in ----
const person = n => { const it = {name: n, isEqual(o) { return o === it }, toHexString() { return 'c0ffee' + n }}; return it }
const who = person('A'), key = p => 'player:' + p.toHexString(), player = key(who)
let {api, client, timer, db, rolls} = testModule(build(NUMBERS)), clock = sec, ticks = 0, idle = false
const clients = new Map(), of = id => { if (!clients.has(id)) clients.set(id, client(id)); const c = clients.get(id); c.timestamp.microsSinceUnixEpoch = clock; return c }
const a = () => of(who), join = (intent, id = who) => api.joinRoom(of(id), {roomId: 'alpha', intent})
const survey = () => require(out + '/check/survey.js'), nav = () => require(out + '/check/nav.js')
const sites = () => survey().townsOf(Number(db.roomSeed.roomId.find('alpha')?.seed ?? 0)), siteOf = n => sites().find(s => s.name === n).site
const me = (id = who) => db.player.identity.find(id), feet = (id = who) => db.motion.identity.find(id)
const npc = f => db.npc.key.find(f.key), body = f => db.npcBody.key.find(f.key)
const folk = (n, kind) => [...db.folk.iter()].filter(f => f.town === 'alpha/' + n && npc(f)?.health && (!kind || f.unit === n + '-' + kind))
const run = seconds => {
  for (let i = 0; i < Math.round(seconds * 20); i++) {
    clock += 50_000n; for (const id of clients.keys()) of(id)
    const camp = db.campClock.roomId.find('alpha'); if (camp && !idle && ++ticks % 2 === 0) api.campTurn(timer(clock), {clock: camp})
    const attack = db.attackClock.roomId.find('alpha'); if (attack) api.attackTurn(timer(clock), {clock: attack})
    const s = db.shotClock.roomId.find('alpha'); if (s) api.shotTurn(timer(clock), {clock: s})
    if (me()?.health && me().health < 20) db.player.identity.update({...me(), health: 20})
  }
}
const later = seconds => { clock += BigInt(Math.round(seconds * 1000)) * 1000n; run(0.1) }
const score = (town, id = who) => db.reputation.key.find('alpha/' + town + '/' + key(id))?.score ?? 0
const scores = (id = who) => NAMES.map(n => score(n, id))
const set = (id, ...all) => NAMES.forEach((faction, i) => { const k = 'alpha/' + faction + '/' + key(id)
  db.reputation.key.delete(k); if (all[i]) db.reputation.insert({key: k, roomId: 'alpha', faction, who: key(id), score: all[i], at: clock}) })
/** The town somebody is at, and that they can stand there, clear of everybody, and walk to its gate. */
const townAt = (id = who, y = feet(id).y) => {
  const {x, z} = me(id), near = sites().map(s => ({s, off: Math.hypot(s.site.x + s.site.size / 2 - x, s.site.z + s.site.size / 2 - z)})).sort((p, q) => p.off - q.off)[0]
  assert.ok(near.off < near.s.site.size / 2 + 45, 'at a town'); const {site, plan, name} = near.s
  const {columns, solid, slopes} = api.inside.sceneOf(of(id), 'alpha', true), ground = {columns, solid, slopes}
  assert.ok(!solid(x, z)); assert.ok(Math.abs(nav().standAt(ground, x, z, y) - y) < 0.1, 'on the ground')
  for (const p of [...db.player.iter()].filter(p => p.identity !== id && p.roomId === 'alpha' && p.health).concat([...db.npcBody.iter()].filter(b => db.npc.key.find(b.key)?.health)))
    assert.ok(Math.hypot(p.x - x, p.z - z) >= 0.99, 'clear of everybody')
  const gates = plan.gates.map(g => ({x: site.x + g.out.x, z: site.z + g.out.z})).map(g => ({...g, y: nav().standAt(ground, g.x, g.z, site.base) ?? site.base}))
  if (gates.length) assert.ok(nav().findPath(ground, {x, z, y}, gates, {budget: 40_000}), 'with a way to a gate')
  return name
}

// ---- 1. A new room: nobody knows them, and the lot says where they begin ----
rolls.push(0.6); join('host'); assert.deepEqual(scores(), [0, 0, 0, 0]); assert.equal(rolls.length, 0, 'one lot')
assert.equal(townAt(), 'moss'); assert.equal(db.reputation.count(), 0, 'neutral is no row')
const view = id => api.myReputation(of(id))
assert.deepEqual(view(who), NAMES.map(town => ({town, score: 0, least: -320, most: 200})))
const swords = () => [...db.item.iter()].filter(i => !i.owner && i.def === 'sword')
assert.deepEqual(swords().map(i => [i.x - me().x, i.z - me().z]), [[2, 2]], 'and what there is to begin with lies beside them')
{
  const places = new Set()
  for (const roll of [0, 0.3, 0.55, 0.99]) { api.leave(a()); rolls.push(roll); join('host'); places.add(townAt()) }
  assert.deepEqual([...places], ['ember', 'tide', 'moss', 'dusk'], 'each of them in turn, by lot')
}
// Not again for coming back, whatever they think of them by then.
{
  const was = {x: me().x, z: me().z}; set(who, 5, 0, 9, -3); rolls.push(0)
  api.leave(a()); join('resume'); assert.deepEqual({x: me().x, z: me().z}, was); assert.deepEqual(scores(), [5, 0, 9, -3])
  const b = person('B'); api.joinRoom(of(b), {roomId: 'alpha', intent: 'join'}); assert.equal(rolls.length, 0, 'somebody new, their own lot')
  assert.equal(townAt(b), 'ember'); assert.deepEqual(scores(b), [0, 0, 0, 0], 'scores are each one\'s own'); assert.deepEqual(view(b).map(v => v.score), [0, 0, 0, 0])
  const at = {x: me().x, z: me().z}; api.leave(a()); join('join'); assert.deepEqual({x: me().x, z: me().z}, at, 'nor by the front door'); api.leave(of(b))
}

// ---- 2. Everybody up again at the best town, never on top of one another ----
const {inside} = api
db.entity.insert({roomId: 'alpha', x: 3, z: 0, health: 0, revision: 1}) // a room without one lets nobody up
const die = id => { db.player.identity.update({...me(id), health: 0}) }
for (const [all, want] of [[[0, 7, 6, -50], 'tide'], [[-9, -30, -8, -100], 'moss'], [[-300, -310, -320, -299], 'dusk'], [[1, 0, 0, 0], 'ember']]) {
  set(who, ...all); const gear = [...db.item.iter()].filter(i => i.owner).length
  die(who); clock += sec; api.actionIntent(a(), {sequence: me().actionSeq + 1, choice: 10})
  assert.ok(me().health > 0); assert.equal(townAt(), want, all.join())
  assert.deepEqual(scores().map(Math.sign), all.map(Math.sign)); assert.equal([...db.item.iter()].filter(i => i.owner).length, gear, 'with what they had')
}
{ // Equals: the lot again for each time they get up.
  const got = []; for (const roll of [0, 0.5, 0.99]) { set(who, 3, 3, -1, 3); die(who); rolls.push(roll); clock += sec; api.actionIntent(a(), {sequence: me().actionSeq + 1, choice: 10}); got.push(townAt()) }
  assert.deepEqual(got, ['ember', 'tide', 'dusk']); run(1); assert.equal(townAt(), 'dusk', 'and not by the by')
  const crowd = ['C', 'D', 'E'].map(person); for (const c of crowd) { rolls.push(0.99); join('join', c) }
  assert.deepEqual(crowd.map(c => townAt(c)), ['dusk', 'dusk', 'dusk']); assert.equal(townAt(), 'dusk')
  for (const c of crowd) { api.leave(of(c)); db.lastTile.identity.delete(c) }
}
// A town with nobody left is no place to come to; with none at all it is the origin, as ever.
{
  for (let i = 0; i < 20 && ![...db.town.iter()].every(t => t.born); i++) run(1)
  set(who, 9, 0, 0, 0); const dead = names => { for (const n of names) for (const f of folk(n)) db.npc.key.update({...npc(f), health: 0}) }
  const save = [...db.npc.iter()].map(n => ({...n}))
  dead(['ember']); die(who); rolls.push(0.2); clock += sec
  api.actionIntent(a(), {sequence: me().actionSeq + 1, choice: 10}); assert.equal(townAt(), 'tide')
  dead(NAMES); die(who); clock += sec; api.actionIntent(a(), {sequence: me().actionSeq + 1, choice: 10})
  assert.ok(me().health > 0 && Math.hypot(me().x, me().z) < 10, 'the origin'); for (const n of save) db.npc.key.update(n)
}

// ---- 3. Deeds ----
set(who); for (let i = 0; i < 400 && !NAMES.every(n => folk(n, 'fighter').length); i++) run(1)
const here = {x: Math.round(feet().x), z: Math.round(feet().z)}, home = feet().y
const give = def => {
  for (const i of [...db.item.iter()]) if (i.owner === who.toHexString()) api.dropItem(a(), {itemId: i.id})
  const id = db.item.insert({id: 0n, roomId: 'alpha', def, owner: '', slot: '', scope: 'alpha', x: me().x, z: me().z}).id
  api.pickUp(a(), {itemId: id}); api.moveItem(a(), {itemId: id, to: 'kit0.mainHand'}); if (!me().drawn) api.setDrawn(a(), {drawn: true})
  assert.equal(db.item.id.find(id).slot, 'kit0.mainHand', def)
}
give('sword')
const never = 9_000_000_000_000n
const put = (f, x, z, y = home) => db.npcBody.key.update({...body(f), x, z, y, vy: 0, crouch: false, grip: 0, downUntil: 0n, readyAt: 0n})
const mind = (f, at) => db.folk.key.update({...db.folk.key.find(f.key), nextAt: at, foe: '', shun: '', job: '', at: '', leg: 0})
const away = () => { for (const f of [...db.folk.iter()]) if (body(f)) { put(f, here.x + 300, here.z + 300); mind(f, never) } for (const t of [...db.town.iter()]) db.town.key.update({...t, nextAt: never}) }
const swing = () => { api.windUp(a(), {sequence: me().actionSeq + 1, ax: 0, az: 1_000_000, strafe: 0}); api.cancelAttack(a()); run(1) }
const blow = (town, health) => {
  away(); const f = folk(town)[0]; assert.ok(f, 'somebody left in ' + town)
  put(f, here.x, here.z + 1); db.npc.key.update({...npc(f), health}); const was = npc(f).health; swing()
  assert.ok((npc(f)?.health ?? 0) < was, 'the blow landed'); return f
}
const goesFor = town => {
  away(); const f = folk(town, 'fighter')[0]; assert.ok(f); put(f, here.x + 4, here.z + 4); mind(f, clock)
  db.npc.key.update({...npc(f), health: 40}); run(0.4); const {foe} = db.folk.key.find(f.key); away(); return foe
}
assert.deepEqual(NAMES.map(goesFor), ['', '', '', ''], 'neutral to begin with')
blow('tide', 20); assert.deepEqual(scores(), [0, 0, 0, 0], 'a wound alone is nothing')
blow('tide', 1); assert.deepEqual(scores(), [20, -40, 20, 20], 'its enemies thank them, each of the three')
assert.deepEqual(view(who).map(v => v.score), scores()); assert.deepEqual([db.grudge.count(), db.anger.count()], [0, 0], 'instead of a grudge')
assert.deepEqual(NAMES.map(goesFor), ['', player, '', ''], 'and only it is after them')
blow('ember', 1); assert.equal(score('ember'), -20); assert.equal(score('moss'), 40); assert.equal(goesFor('ember'), player)
// Back up to 0 by the clock, a point each 3 s, and what is above it stays.
{
  set(who, 30, -10, 0, 0); assert.equal(goesFor('tide'), player); later(15); assert.ok(score('tide') >= -5 && score('tide') < 0); assert.equal(goesFor('tide'), player)
  later(15); assert.deepEqual(scores(), [30, 0, 0, 0]); assert.equal(goesFor('tide'), '', 'forgiven'); assert.equal(db.reputation.count(), 1)
  set(who, 0, -40, 0, 0); api.leave(a()); clock += 60n * sec; join('resume'); run(0.1); assert.ok(score('tide') <= -19 && score('tide') >= -21, 'with nobody there to see too: ' + score('tide'))
  later(70); assert.equal(score('tide'), 0)
}
// Coming down on somebody is the lander's deed; a fall of their own is nobody's.
{
  const down = (drop, step) => { for (let i = 0; i < 200 && npc(drop)?.health; i++) step() }
  set(who, 0, 0, 0, 0); away(); const f = folk('dusk')[0], was = {...feet()}
  put(f, here.x, here.z); db.npc.key.update({...npc(f), x: here.x, z: here.z, health: 1}); db.motion.identity.update({...was, x: here.x, z: here.z, y: home + 12, vy: -1 / 4096, grip: 0})
  down(f, () => { clock += 50_000n; api.stepIntent(a(), {sequence: feet().sequence + 1, mx: 0, mz: 0, act: 0}) })
  assert.ok(!npc(f)?.health, 'somebody of dusk went down under them'); assert.deepEqual(scores(), [20, 20, 20, -40])
  set(who, 0, 0, 0, 0); db.motion.identity.update({...feet(), x: was.x, z: was.z, y: home, vy: 0, grip: 0}); const g = folk('dusk')[0]
  put(g, here.x + 5, here.z + 5, home + 14); db.npcBody.key.update({...body(g), vy: -1 / 4096}); db.npc.key.update({...npc(g), health: 1}); mind(g, clock)
  down(g, () => run(0.1)); assert.ok(!npc(g)?.health, 'and one fell'); assert.equal(db.reputation.count(), 0)
}
// The towns' own war is nobody's credit, and neither is a death that is nobody's.
{
  set(who, 0, 0, 0, 0); const [f, g] = [folk('ember', 'fighter')[0], folk('moss')[0]]
  away(); put(f, here.x + 6, here.z + 5); put(g, here.x + 6, here.z + 6); db.npc.key.update({...npc(g), health: 1}); db.npc.key.update({...npc(f), health: 40}); mind(f, clock)
  for (let i = 0; i < 100 && npc(g)?.health; i++) run(0.1)
  assert.ok(!npc(g)?.health, 'one of ember killed one of moss'); assert.equal(db.reputation.count(), 0)
}

// ---- 4. Its blocks: what they really lost, once ----
const {unpackBlocks, SECTION} = require(out + '/check/masonry.js')
const states = work => { let s = ''; const n = unpackBlocks(db.townPlan.key.find(work).blocks).length
  for (let i = 0; i * SECTION < n; i++) s = s.padEnd(i * SECTION, '0') + (db.townBlocks.key.find(work + '/' + i)?.state ?? '')
  return [...s.padEnd(n, '0')].map(c => parseInt(c, 36)) }
const health = town => [...db.townWork.iter()].filter(w => w.town === 'alpha/' + town).reduce((n, w) => n + states(w.key).reduce((p, q) => p + q, 0), 0)
const wall = town => {
  const {world, over} = inside.sceneOf(a(), 'alpha', true), {x, z, size, base} = siteOf(town), chest = base + 1, free = (i, k) => [0.2, 1, 1.7].every(h => !world.solid(i, base + h, k))
  for (let i = x + 2; i < x + size - 2; i++) for (let k = z + 3; k < z + size - 2; k++)
    if (over.blockAt(i, chest, k) && over.blockAt(i, base + 0.6, k) && free(i, k - 1) && free(i, k - 2)) return {x: i, z: k - 1, y: base}
  assert.fail('a wall to stand before')
}
const stand = at => { db.player.identity.update({...me(), x: at.x, z: at.z}); db.motion.identity.update({...feet(), x: at.x, z: at.z, y: at.y, vy: 0}) }
/** What they do to a town's blocks, and what it and the others make of it. Its clock stands still but for the blow. */
const harm = (town, act) => { set(who, 0, 0, 0, 0); const was = health(town), t0 = clock; act(); const lost = was - health(town), back = Number(clock - t0) / 3e6
  const rest = NAMES.filter(n => n !== town).map(n => score(n)); assert.ok(rest.every(s => s === rest[0]), 'the same with each rival'); return {lost, own: score(town), back, rival: rest[0]} }
{
  away(); const at = wall('tide'); stand(at)
  const one = harm('tide', swing); assert.ok(one.lost > 0); assert.equal(one.rival, one.lost); assert.ok(one.own <= -2 * one.lost + 1 && one.own >= -2 * one.lost, 'a swing: ' + JSON.stringify(one))
  // Mended and struck again: it costs as much with the town, and is worth nothing more to its rivals.
  const {work} = [...db.townBlocks.iter()].map(r => ({work: r.work})).find(r => [...db.townDent.iter()].some(d => d.key.startsWith(r.work + '/')))
  const dents = [...db.townDent.iter()], full = db.townPlan.key.find(work).full
  for (const r of [...db.townBlocks.iter()]) if (r.work === work) { const s = db.townSite.key.find(work); db.townBlocks.key.update({...r, state: full.slice(r.section * SECTION, (r.section + 1) * SECTION)}); db.townSite.key.update({...s}) }
  db.townWork.key.update({...db.townWork.key.find(work), missing: 0, hurt: 0, stamp: db.townWork.key.find(work).stamp + 1n})
  const again = harm('tide', swing); assert.equal(again.lost, one.lost); assert.equal(again.rival, 0, 'no farming it'); assert.ok(again.own < 0)
  const deeper = harm('tide', swing); assert.equal(deeper.rival, deeper.lost, 'further down is new'); assert.ok(dents.length)
  // A stone from afar that bursts: every block it really hurt, whatever came down with it.
  give('sling'); const slung = harm('tide', () => {
    stand({...at, z: at.z - 1}); clock += 3n * sec; api.shootIntent(a(), {sequence: me().actionSeq + 1, ax: 0, ay: 0, az: 1_000_000}); run(3) })
  assert.ok(slung.lost > 0, 'the stone broke something'); assert.ok(slung.rival > 0 && slung.rival <= slung.lost); assert.ok(slung.own < 0)
  give('sword')
}
// What comes down because of a block somebody broke is theirs too, once; for one of the town's own people, nobody's.
{
  const {packBlocks} = require(out + '/check/masonry.js'), WOOD = 701, tall = 9, bare = [...db.townWork.iter()].filter(w => w.town === 'alpha/moss' && w.name === 'farm' && w.finished)[0]
  assert.ok(bare); const s = db.townSite.key.find(bare.key), {base} = siteOf('moss'), at = {x: (s.minX + s.maxX) >> 1, z: (s.minZ + s.maxZ) >> 1}
  const pole = () => { // a pole in place of the farm, its foot about to give
    const cubes = Array.from({length: tall}, (_, y) => ({id: WOOD, ...at, y: base + y, turns: 0})), row = db.townWork.key.find(bare.key)
    db.townPlan.key.update({...db.townPlan.key.find(bare.key), blocks: packBlocks(cubes), full: '3'.repeat(tall)})
    for (const r of [...db.townBlocks.iter()]) if (r.work === bare.key) db.townBlocks.key.delete(r.key)
    db.townBlocks.insert({key: bare.key + '/0', roomId: 'alpha', work: bare.key, section: 0, state: '1' + '3'.repeat(tall - 1)})
    db.townSite.key.update({...s, sections: 1}); db.townWork.key.update({...row, total: tall, missing: 0, hurt: 1, stamp: row.stamp + 1n})
    ;({api, client, timer, db, rolls} = testModule(out, db)); clients.clear(); api.joinRoom(a(), {roomId: 'alpha', intent: 'resume'}); away()
  }
  idle = true; api.leave(a()); pole(); assert.equal(states(bare.key).reduce((p, q) => p + q), 25); stand({x: at.x, z: at.z - 1, y: base})
  if (!me().drawn) api.setDrawn(a(), {drawn: true})
  const fell = harm('moss', () => { for (let i = 0; i < 4 && states(bare.key)[0]; i++) swing() }); assert.deepEqual(states(bare.key), Array(tall).fill(0), 'all of it came down')
  assert.equal(fell.lost, 25); assert.equal(fell.rival, 25, 'each point of it once'); assert.ok(fell.own <= -48 && fell.own >= -50, String(fell.own))
  api.leave(a()); pole(); set(who, 0, 0, 0, 0); const f = folk('moss', 'worker')[0]; put(f, at.x + 1.5, at.z, base)
  api.inside.perform(a(), api.inside.characterOf(a(), 'npc:' + f.key), {act: 'work', task: {on: 'block', work: bare.key, block: 0, clear: true}})
  assert.deepEqual(states(bare.key), Array(tall).fill(0), 'cleared, and what stood on it'); assert.equal(db.reputation.count(), 0); idle = false
}

// ---- 5. Who can't come back leaves no dents, and keeps their score; a fresh room knows nothing ----
set(who, 0, 0, 25, 0); assert.ok(db.townDent.count())
const other = person('F'); join('join', other); api.leave(a()); db.lastTile.identity.delete(who); run(0.3)
api.leave(of(other)); assert.equal(db.townDent.count(), 0); assert.equal(score('moss'), 25); join('resume', other); join('join')
assert.equal(townAt(), 'moss', 'and that is where they come back to')
api.leave(of(other)); api.leave(a()); db.lastTile.identity.delete(who); rolls.push(0); join('host'); assert.deepEqual([db.reputation.count(), db.townDent.count()], [0, 0]); assert.equal(townAt(), 'ember')

// ---- 6. A room saved with grudges ----
api.leave(a())
;({api, client, timer, db, rolls} = testModule(build(undefined, t => { t.forgive = {after: 120, most: 960} }))); clients.clear()
join('host'); assert.ok(Math.hypot(me().x, me().z) < 10, 'the origin, without scores'); assert.deepEqual(view(who), []); run(0.2)
const hold = (town, seconds, id = who) => { const row = {key: 'alpha/' + town + '/' + key(id), roomId: 'alpha', faction: town, who: key(id)}
  if (seconds !== 0) db.grudge.insert(row); if (seconds !== undefined) db.anger.insert({...row, times: 2, until: clock + BigInt(seconds || 50) * sec}) }
hold('ember', 90); hold('tide'); hold('moss', 0); db.grudge.insert({key: 'alpha/bandits/' + player, roomId: 'alpha', faction: 'bandits', who: player})
{
  const kept = {x: me().x, z: me().z}, blocks = [...db.townBlocks.iter()].map(r => ({...r})), people_ = [...db.folk.iter()].length, items = db.item.count(); api.leave(a())
  ;({api, client, timer, db, rolls} = testModule(build(NUMBERS), db)); clients.clear(); join('resume')
  assert.deepEqual({x: me().x, z: me().z}, kept, 'where they were'); run(0.1)
  assert.deepEqual(scores(), [-30, -40, 0, 0], 'back at 0 when it would have ended, a killing\'s worth without an end, and no more'); assert.equal(db.anger.count(), 0)
  assert.deepEqual([...db.grudge.iter()].map(g => g.faction), ['bandits'], 'who is no town keeps grudges')
  for (const r of blocks) assert.ok([...r.state].every((c, i) => c <= db.townBlocks.key.find(r.key).state[i]), 'no block lost'); assert.ok([...db.folk.iter()].length >= people_); assert.equal(db.item.count(), items)
  later(89); assert.ok(score('ember') < 0 || scores()[0] === 0); later(2); assert.equal(score('ember'), 0)
}
console.log('PASS towns reputation: four towns, one hurt and three pleased by a killing and by what blocks really lose, once; nobody\'s for the towns\' own war; climbing back to 0; in and up again at the best town, by lot among equals, clear and with a way out; back where they were on coming back; saved grudges carried over')
