// A foe's traps on the ways of a town's people: whoever sees one goes round it,
// where that is only a few steps longer, and on to where they were going, and
// the town gets on with its work meanwhile. The same on natural ground, high
// over the world's zero, where a trap over or under the floor they are on is nothing to them. (No way round: camps.test.cjs; a foe near: usables.test.cjs.)
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-traps.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-traps-'))
require('./fixtures/towns.cjs')(out, pack => {
  const t = pack.towns
  t.order = ['hall', 'farm', 'barracks', 'farm']
  t.start = {gold: 3000, wood: 3000, built: 1, workers: 6}
  t.workers = 6; t.raid = {size: 9, first: 3600, for: 400}
  for (const town of t.towns) town.units = [town.units[0]]
  pack.usables = [{id: 'net', kind: 'device', charges: 2, every: 60, cast: 0.2, recover: 0.2, form: {kind: 'trap', who: 'foes', arm: 0.5, seconds: 600, reach: 0.5, keeps: true}, does: [{do: 'has', is: 'slowed', seconds: 1}]}]
})
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns', 'usables'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const {api, client, timer, db} = require('./test-module.cjs')(out)
const who = {name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }}
const a = client(who); let clock = 1_000_000n, ticks = 0
a.timestamp.microsSinceUnixEpoch = clock
api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
const body = f => db.npcBody.key.find(f.key), folk = () => [...db.folk.iter()].filter(f => db.npc.key.find(f.key)?.health)
const way = f => { const row = db.route.key.find(f.key), n = row ? JSON.parse(row.legs) : [], legs = []; for (let i = f.leg * 4; i < n.length; i += 4) legs.push({x: n[i], z: n[i + 1], y: n[i + 2], move: n[i + 3]}); return legs }
const run = (seconds, each) => {
  for (let i = 0; i < seconds * 20; i++) {
    clock += 50_000n; a.timestamp.microsSinceUnixEpoch = clock
    const camp = db.campClock.roomId.find('alpha'); if (camp && ++ticks % 2 === 0) api.campTurn(timer(clock), {clock: camp})
    if (i % 2 === 0) for (const c of [...db.effectClock.iter()]) api.effectTurn(timer(clock), {clock: c})
    each?.()
  }
}
const laid = new Map() // by trap: for whom, and what came of it
const lay = (f, at, faction = 'nobody-of-theirs') => {
  const {id} = db.trap.insert({id: 0n, roomId: 'alpha', def: 'net', key: 'player:c0ffeeA', faction, sparing: false, x: at.x, y: at.y, z: at.z, armsAt: clock, until: clock + 600_000_000n})
  laid.set(id, {f: f.key, id, at, end: way(f).pop(), began: clock, near: 9}); return id
}
const near = (p, q, by) => Math.hypot(p.x - q.x, p.z - q.z) < by
run(20)
// One in front of everybody in turn who has a good way to go on the flat, and gone again once they are past.
let round = 0, over = 0
const all = []
const watch = lays => () => {
  for (const [id, l] of laid) {
    const f = db.folk.key.find(l.f), b = f && body(f)
    if (b) l.near = Math.min(l.near, Math.hypot(b.x - l.at.x, b.z - l.at.z))
    if (!b || clock - l.began > 8_000_000n || !near(b, l.at, 6)) { db.trap.id.delete(id); laid.delete(id); if (b && l.near < 3) { all.push(l); if (l.near > 0.5) round++; else over++ } }
  }
  if (lays) for (const f of folk()) {
    const legs = way(f), b = body(f), at = legs[5]
    if (laid.size < 4 && legs.length > 8 && !b.vy && !b.grip && legs.slice(0, 9).every(l => l.move === 'walk' && Math.abs(l.y - b.y) < 0.6) && ![...laid.values()].some(l => l.f === f.key) &&
      !folk().some(o => near(body(o), at, 3))) lay(f, at)
  }
}
const built = () => [...db.townWork.iter()].reduce((n, w) => n + w.total - w.missing, 0), before = built()
run(240, watch(true))
console.log('traps on somebody\'s way:', all.length, 'gone round:', round, 'walked over:', over, 'blocks laid meanwhile:', built() - before)
assert.ok(all.length >= 20, 'enough of them'); assert.ok(round >= all.length * 0.9, 'nearly all of them are gone round')
assert.ok(built() > before, 'and the town gets on with its work')
{ // A dazed player is sent nobody but those next to them, and everybody again after it.
  const me = db.player.identity.find(a.sender), key = 'player:' + a.sender.toHexString(), sent = () => [api.npcsInMyRoom(a), api.npcMotionInMyRoom(a)].map(l => l.map(n => n.key).sort())
  const [close, off] = folk(), at = db.motion.identity.find(a.sender); db.npcBody.key.update({...body(close), x: at.x + 2, z: at.z}); db.npcBody.key.update({...body(off), x: at.x + 7, z: at.z})
  const [all] = sent(); assert.ok(me && all.includes(close.key) && all.includes(off.key))
  db.condition.insert({id: key + ' dazed', key, is: 'dazed', by: '', until: clock + 3_000_000n, left: 0, nextAt: clock + 99_000_000n, resting: false})
  for (const l of sent()) { assert.ok(l.includes(close.key) && !l.includes(off.key), 'dazed'); assert.ok(l.length < all.length) }
  db.condition.id.delete(key + ' dazed'); assert.deepEqual(sent()[0], all)
}
// On natural ground a trap lies as high as the land does, and those who walk there count their own height from it.
{
  const homes = require('./fixtures/homes.cjs'), net = pack => { pack.usables = [{id: 'net', kind: 'device', charges: 2, every: 60, cast: 0.2, recover: 0.2, form: {kind: 'trap', who: 'foes', arm: 0.5, seconds: 600, reach: 0.5, keeps: true}, does: [{do: 'has', is: 'slowed', seconds: 1}]}] }
  const w = homes({gather: true, coast: true, outposts: true, grows: true, grades: true, fences: true, hall: 2, natural: true, change: p => {
    p.towns.raid = {size: 2, first: 36000, for: 200}; for (const d of p.towns.deposits) if (d.resource === 'stone') d.each = 5000
    net(p) }}).open('alpha'), {db} = w, laid = new Map(), came = {theirs: [0, 0], 'another floor': [0, 0]}
  const body = f => db.npcBody.key.find(f.key), folk = () => [...db.folk.iter()].filter(f => db.npc.key.find(f.key)?.health)
  const way = f => { const row = db.route.key.find(f.key), n = row ? JSON.parse(row.legs) : [], legs = []; for (let i = f.leg * 4; i < n.length; i += 4) legs.push({x: n[i], z: n[i + 1], y: n[i + 2], move: n[i + 3]}); return legs }
  assert.ok(w.natural); let turn = 0
  w.run(400, () => {
    for (const [id, l] of laid) {
      const f = db.folk.key.find(l.f), b = f && body(f); if (b) l.near = Math.min(l.near, Math.hypot(b.x - l.at.x, b.z - l.at.z))
      if (b && w.clock - l.began <= 8_000_000n && near(b, l.at, 6)) continue
      db.trap.id.delete(id); laid.delete(id); if (b && l.near < 3) { came[l.what][l.near > 0.5 ? 0 : 1]++ }
    }
    if (++turn % 5) return
    let world; for (const f of folk()) {
      const legs = way(f), b = body(f), at = legs[5]
      if (laid.size > 3 || legs.length < 9 || b.vy || b.grip || b.y || !legs.slice(0, 9).every(l => l.move === 'walk' && !l.y) || [...laid.values()].some(l => l.f === f.key) || folk().some(o => near(body(o), at, 3))) continue
      world ??= w.api.inside.sceneOf(w.timer(w.clock), 'alpha', true).world; const land = world.feet({x: at.x, z: at.z, y: 0, vy: 0, crouch: false})
      if (Math.abs(land) < 2.1) continue
      const off = [0, 0, -land, 3][turn / 5 % 4], what = off ? 'another floor' : 'theirs'
      const {id} = db.trap.insert({id: 0n, roomId: 'alpha', def: 'net', key: 'player:nobody', faction: 'nobody-of-theirs', sparing: false, x: at.x, y: land + off, z: at.z, armsAt: w.clock, until: w.clock + 600_000_000n})
      laid.set(id, {f: f.key, at, what, began: w.clock, near: 9})
    }
  })
  console.log('on natural ground, gone round and walked over:', JSON.stringify(came))
  const [[round, over], [, other]] = [came.theirs, came['another floor']] // some turn off to something else before they get there, so that only says it is walked over
  assert.ok(round + over >= 50, 'enough of them'); assert.ok(over <= round * 0.1, 'nearly all of them are gone round'); assert.ok(other >= 5, 'one on another floor is walked over')
}
console.log('PASS')
