// Siege (rules.ts breaks, arrow.ts Breaks): shots that break a town's blocks
// where they land, whoever sends them. A town's siege people go along with a
// raid, keep their distance and shell the rival's buildings, and whatever of
// the rival's is in the way, its wall too; never their own. The rival's workers
// put back what they broke, a block at a time and at its price. An arrow breaks
// nothing, and a usable item that says so breaks as a stone does.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-siege.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const BLOWS = 2, BURST = 1
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-siege-'))
const {towns: def} = require('./fixtures/towns.cjs')(out, pack => {
  const t = pack.towns
  t.order = ['hall', 'farm', 'barracks', 'ring', 'farm']
  t.start = {gold: 3000, wood: 3000, built: 6, workers: 6}
  t.workers = 6; t.raid = {size: 2, first: 3600, for: 400}; t.forgive = {after: 100, most: 100}
  // One town of workers and siege, and one of workers alone: what falls in the second is the first's doing.
  t.towns[0].units = [t.towns[0].units[0], {creature: 'ember-slinger', role: 'soldier', at: 'barracks', cost: {gold: 200, wood: 60}, seconds: 8, equipment: 'sling', health: 4, pace: 0.8, rest: 1}]
  t.towns[1].units = [t.towns[1].units[0]]
  // The same from a quick slot (usables.ts breach).
  pack.usables = [{id: 'petard', kind: 'device', charges: 2, every: 60, cast: 0.2, recover: 0.2, form: {kind: 'lob', who: 'foes', speed: 14, range: 18, gravity: 10}, does: [{do: 'breach', n: BLOWS, radius: BURST}]}]
}, source => source.replace("  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n  sling: {hand:'two', equipment:'sling'},")
  .replace("  if (player.equipment === 'bow')", "  if (player.equipment === 'sling') return {speed:14, range:18, gravity:10, damage:2, kind:'stone', cooldownMicros:2_000_000n, burst:{radius:1.8, damage:1}};\n  if (player.equipment === 'bow')")
  + `\nexport const breaks = {stone:{blows:${BLOWS}, burst:${BURST}}};`)
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const {checkBreaks, lob} = require(out + '/check/arrow.js'), {townsOf} = require(out + '/check/survey.js'), {unpackBlocks} = require(out + '/check/masonry.js')

// ---- Data that doesn't fit is refused, and an aim comes down where it is meant to ----
for (const b of [{blows: 0}, {blows: 1.5}, {blows: 99}, {blows: 1, burst: -1}, {blows: 1, burst: 9}, {blows: 1, burst: NaN}]) assert.throws(() => checkBreaks({stone: b}), /breaks stone needs/)
assert.deepEqual([...checkBreaks({stone: {blows: 3}})], [['stone', {blows: 3, burst: 0}]]); assert.equal(checkBreaks(undefined).size, 0)
let thrown = 0
for (const g of [0, 6, 10]) for (let dx = -14; dx <= 14; dx += 3.5) for (let dz = -14; dz <= 14; dz += 3.5) for (const dy of [-4, 0, 1.2, 5]) {
  const v = 14, d = Math.hypot(dx, dz), aim = lob(dx, dy, dz, v, g)
  if (!d) continue
  if (!aim) { assert(g && g * (g * d * d + 2 * dy * v * v) > v ** 4 - 1e-6, 'only what is out of reach is refused'); continue }
  assert(Math.abs(Math.hypot(aim.x, aim.y, aim.z) - 1) < 1e-9)
  const s = d / (Math.hypot(aim.x, aim.z) * v)
  assert(Math.hypot(aim.x * v * s - dx, aim.y * v * s - g * s * s / 2 - dy, aim.z * v * s - dz) < 1e-6, 'it comes down there'); thrown++
}
assert(thrown > 400); assert.equal(lob(20.5, 0, 0, 14, 10), undefined); assert.equal(lob(0, 0, 0, 14, 0), undefined)

// ---- A room, with nobody near ----
const {api, client, timer, db} = require('./test-module.cjs')(out)
const who = {name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }}
const a = client(who); let clock = 1_000_000n, ticks = 0
a.timestamp.microsSinceUnixEpoch = clock
api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
const row = n => db.town.key.find('alpha/' + n), npc = f => db.npc.key.find(f.key), body = f => db.npcBody.key.find(f.key)
const folk = (n, kind) => [...db.folk.iter()].filter(f => f.town === 'alpha/' + n && npc(f)?.health && f.unit === n + '-' + kind)
const works = n => [...db.townWork.iter()].filter(w => w.town === 'alpha/' + n)
/** What stands of a work: the state of each of its blocks, 0 where there is none. */
const standing = w => [...db.townBlocks.iter()].filter(r => r.work === w.key).sort((p, q) => +p.key.split('/').pop() - +q.key.split('/').pop()).flatMap(r => [...r.state].map(c => parseInt(c, 36)))
const state = n => new Map(works(n).filter(w => w.name !== 'road').map(w => [w.key, standing(w)]))
const stones = new Map() // each one's row as it was last seen
const landed = []        // {at, lost: [work, block, from, to]}
let bodies = new Map()
const run = (seconds, each) => {
  for (let i = 0; i < seconds * 20; i++) {
    clock += 50_000n; a.timestamp.microsSinceUnixEpoch = clock
    const camp = db.campClock.roomId.find('alpha')
    if (camp && ++ticks % 2 === 0) {
      api.campTurn(timer(clock), {clock: camp}); each?.()
      const now = new Map([...db.npcBody.iter()].map(b => [b.key, b]))
      for (const [key, b] of now) { const was = bodies.get(key); if (was) assert.ok(Math.hypot(b.x - was.x, b.z - was.z) <= 4.01 && b.y - was.y <= 4.5, 'walked every step: ' + key) }
      bodies = now
    }
    for (const p of db.projectile.iter()) if (p.kind === 'stone' && !stones.has(p.id)) stones.set(p.id, {...p, by: db.shotBy.id.find(p.id)?.who})
    const attack = db.attackClock.roomId.find('alpha'); if (attack) api.attackTurn(timer(clock), {clock: attack})
    const shot = db.shotClock.roomId.find('alpha')
    if (shot) { const was = state('tide'), had = state('ember'); api.shotTurn(timer(clock), {clock: shot})
      const lost = []; for (const [key, s] of state('tide')) s.forEach((n, i) => { if (n !== was.get(key)[i]) lost.push([key, i, was.get(key)[i], n]) })
      if (lost.length) landed.push(lost)
      if (!own) assert.deepEqual(state('ember'), had, 'none of it lands on their own') }
  }
}
let own = false
const until = (done, seconds, what, each) => { let s = 0; for (; s < seconds && !done(); s++) run(1, each); assert.ok(done(), what + ' within ' + seconds + ' s'); return s }

until(() => folk('ember', 'slinger').length >= 2, 300, 'two of them are trained and paid for')
until(() => works('tide').some(w => w.name === 'ring' && w.finished) && works('ember').some(w => w.name === 'ring' && w.finished), 900, 'both towns have a wall up')
until(() => works('tide').every(w => !w.missing || !w.finished), 60, 'nothing of it is broken')
console.log('walls up and', folk('ember', 'slinger').length, 'slingers after', Number(clock / 1_000_000n), 's;', works('tide').map(w => w.name + ' ' + w.missing + '/' + w.total).join(', '))
assert.equal(stones.size, 0, 'nobody shells anything before they set out')

// ---- Out with a raid: from a distance, at the rival's buildings and what is in the way ----
db.town.key.update({...row('ember'), raidAt: clock})
let s = until(() => stones.size, 300, 'the first stone')
assert.ok([...stones.values()].every(p => p.by.startsWith('npc:alpha/town:ember')), 'from one of ember\'s')
let near = Infinity
const whole = state('tide'), first = clock
until(() => works('tide').some(w => w.name !== 'ring' && w.name !== 'road' && w.finished && w.missing), 300, 'a building of theirs has a hole in it', () => {
  for (const f of folk('ember', 'slinger')) { const p = body(f); if (f.job === 'siege') for (const w of works('tide')) if (w.name !== 'road') for (const q of blocks(w)) near = Math.min(near, Math.hypot(q.x - p.x, q.z - p.z)) }
})
function blocks(w) { return (blocks.of ??= new Map()).get(w.key) ?? (blocks.of.set(w.key, unpackBlocks(db.townPlan.key.find(w.key).blocks)), blocks.of.get(w.key)) }
const hit = [...new Set(landed.flat().map(([key]) => works('tide').find(w => w.key === key).name))]
assert.ok(landed.length && landed.flat().every(([, , from, to]) => to === Math.max(0, from - BLOWS)), 'each block takes its blows')
assert.ok(landed.every(lost => lost.length <= 60) && landed.some(lost => lost.length > 1), 'and more than one at a time')
for (const lost of landed) for (const [k1, i1] of lost) for (const [k2, i2] of lost) { const p = blocks(works('tide').find(w => w.key === k1))[i1], q = blocks(works('tide').find(w => w.key === k2))[i2]
  assert.ok(Math.hypot(p.x - q.x, p.z - q.z) <= 2 * BURST + 1.5, 'all of them near where it came down') }
console.log('first stone after', s, 's, a hole after', Number((clock - first) / 1_000_000n), 's more;', stones.size, 'stones,', landed.length, 'of them broke something of', hit.join(' and '), '; nearest they stood to any of it', near.toFixed(1))

// ---- Home again, and the rival mends ----
db.town.key.update({...row('ember'), raidUntil: clock, raidAt: clock + 9_000_000_000n})
run(3); const thrownBy = stones.size, before = state('tide'), stock = {...row('tide')}
assert.ok(folk('ember', 'slinger').every(f => !f.raid), 'called home')
const broken = [...before].flatMap(([key, b]) => works('tide').find(w => w.key === key).finished ? b.filter((n, i) => n < whole.get(key)[i]).length : [0]).reduce((p, q) => p + q, 0)
assert.ok(broken, 'there is something to mend')
// What they have gone on to build since is no part of that.
s = until(() => { const now = state('tide'); return [...whole].every(([key, was]) => was.every((n, i) => now.get(key)?.[i] >= n)) }, 900, 'every block is back as it was')
assert.equal(stones.size, thrownBy, 'and nobody shells it meanwhile')
console.log(broken, 'blocks mended in', s, 's')

// ---- The same shot from a player, and an arrow, which breaks nothing ----
own = true
const farm = works('ember').find(w => w.name === 'farm' && w.finished), site = townsOf(Number(db.roomSeed.roomId.find('alpha')?.seed ?? 0)).find(t => t.name === 'ember')
for (const f of [...db.folk.iter()]) db.folk.key.update({...f, nextAt: clock + 9_000_000_000n}) // everybody stays as they are
const arm = item => { for (const i of [...db.item.iter()]) if (i.owner === a.sender.toHexString()) api.dropItem(a, {itemId: i.id})
  const m = db.motion.identity.find(a.sender), {id} = db.item.insert({id: 0n, roomId: 'alpha', def: item, owner: '', slot: '', scope: 'alpha', x: Math.round(m.x), z: Math.round(m.z)})
  api.pickUp(a, {itemId: id}); api.moveItem(a, {itemId: id, to: 'kit0.mainHand'}); api.setDrawn(a, {drawn: true}) }
{ // on its road, facing its front wall a little beside the door
  const {front} = site.plan.works[farm.index], at = {x: site.site.x + front.x, z: site.site.z + front.z}
  const wall = blocks(farm).map((q, i) => ({...q, i, d: Math.hypot(q.x - at.x, q.z - at.z)})).filter(q => q.d > 3 && q.y < 3 && q.y >= 1).sort((p, q) => p.d - q.d)[0]
  db.motion.identity.update({...db.motion.identity.find(a.sender), x: at.x, z: at.z, y: site.site.base, vy: 0})
  const lost = {}, by = folk('ember', 'worker')[0], len = Math.hypot(at.x - wall.x, at.z - wall.z), [ux, uz] = [(at.x - wall.x) / len, (at.z - wall.z) / len]
  db.npcBody.key.update({...body(by), x: wall.x + ux * 1.1 - uz * 1.1, z: wall.z + uz * 1.1 + ux * 1.1, y: site.site.base, vy: 0, grip: 0}); bodies = new Map(); const health = npc(by).health // beside where it comes down, not in its way
  for (const item of ['bow', 'sling']) {
    arm(item)
    const was = standing(farm), d = lob(wall.x - at.x, site.site.base + wall.y + .5 - (site.site.base + 1.5), wall.z - at.z, item === 'sling' ? 14 : 20, item === 'sling' ? 10 : 0), had = db.projectile.count()
    api.shootIntent(a, {sequence: db.player.identity.find(a.sender).actionSeq + 1, ax: Math.round(d.x * 1000), ay: Math.round(d.y * 1000), az: Math.round(d.z * 1000)})
    assert.equal(db.projectile.count(), had + 1, 'a shot from a ' + item); run(4)
    lost[item] = standing(farm).filter((n, i) => n < was[i]).length
  }
  assert.equal(lost.bow, 0, 'an arrow breaks nothing'); assert.ok(lost.sling >= 1, "a player's stone breaks a wall, anybody's")
  assert.ok((npc(by)?.health ?? 0) < health, 'and the same stone hurts whoever stands by, as its burst says')
  console.log("a player's stone broke or cracked", lost.sling, 'blocks, an arrow none')
  { // What breaks walls from a quick slot does it as a stone does, whoever throws it, and hurts nobody it doesn't say it hurts.
    const {id} = db.item.insert({id: 0n, roomId: 'alpha', def: 'petard', owner: a.sender.toHexString(), slot: 'quick:0', scope: 'alpha', x: 0, z: 0})
    api.setDrawn(a, {drawn: false}); run(1); const was = standing(farm), had = npc(by).health, d = lob(wall.x - at.x, wall.y - 1, wall.z - at.z, 14, 10)
    api.useIntent(a, {sequence: db.player.identity.find(a.sender).actionSeq + 1, slot: 0, item: id, ax: Math.round(d.x * 1000), ay: Math.round(d.y * 1000), az: Math.round(d.z * 1000)}); assert.equal(api.myUse(a)[0].answer, ''); run(4)
    const now = standing(farm), took = now.flatMap((n, i) => n < was[i] ? [[was[i], n]] : [])
    assert.ok(took.length >= 1 && took.every(([p, q]) => q === Math.max(0, p - BLOWS)), 'and a petard breaks one: ' + took); assert.equal(npc(by).health, had)
    api.dropItem(a, {itemId: id}); api.setDrawn(a, {drawn: true}); console.log('a petard broke or cracked', took.length, 'blocks')
  }
  // A town angry with them minds its walls alone (towns.ts forgive).
  for (const f of folk('ember')) db.npcBody.key.update({...body(f), x: at.x + 300, z: at.z + 300}); bodies = new Map()
  const key = 'alpha/ember/player:' + a.sender.toHexString(), quarrel = {key, roomId: 'alpha', faction: 'ember', who: 'player:' + a.sender.toHexString()}
  db.grudge.key.delete(key); db.anger.key.delete(key); db.grudge.insert(quarrel); db.anger.insert({...quarrel, times: 1, until: clock + 5_000_000n})
  const d = lob(wall.x - at.x, wall.y - 1, wall.z - at.z, 14, 10)
  api.shootIntent(a, {sequence: db.player.identity.find(a.sender).actionSeq + 1, ax: Math.round(d.x * 1000), ay: Math.round(d.y * 1000), az: Math.round(d.z * 1000)}); run(4)
  assert.ok(db.anger.key.find(key).until > clock + 90_000_000n, 'a stone at its walls starts the time again')
}
console.log('PASS siege')
