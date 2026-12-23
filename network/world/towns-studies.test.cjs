// What a town learns for good (towns.ts studies): each once, for its exact
// price out of what is put by for soldiers, one at a time at the building it is
// learnt at and in order, while soldiers go on being trained. Those it is for
// are the better for it, whether they were there before or come after.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-studies.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-studies-'))
const studies = name => [
  {name: 'plate', at: 'smith', cost: {gold: 300, wood: 40}, seconds: 20, units: [name + '-fighter', name + '-archer'], health: 2},
  {name: 'thicker', at: 'smith', after: 'plate', cost: {gold: 500}, seconds: 30, units: [name + '-fighter'], health: 1},
  {name: 'heads', at: 'smith', cost: {gold: 100}, seconds: 25, units: [name + '-archer'], rest: 0.2},
  {name: 'drill', at: 'barracks', needs: ['smith'], after: 'plate', cost: {gold: 200}, seconds: 15, units: [name + '-fighter'], pace: 0.3, rest: 0.4}]
const {towns: def} = require('./fixtures/towns.cjs')(out, pack => {
  const t = pack.towns
  t.buildings.smith = {structure: 'farm', needs: ['barracks']}
  t.order = ['hall', 'farm', 'barracks', 'smith', 'farm', 'farm']
  // Every building stands on the first day, and nobody goes to war meanwhile.
  t.start = {gold: 400, wood: 200, built: 12, workers: 6}
  t.raid = {size: 4, first: 36_000, for: 300}
  for (const town of t.towns) {
    for (const u of town.units) if (u.role === 'soldier') { u.seconds = 2; u.pace = 0.6 }
    town.units.push({creature: town.name + '-healer', role: 'healer', at: 'barracks', cost: {gold: 90}, seconds: 2, equipment: 'staff', health: 3, rest: 1})
    town.studies = studies(town.name)
  }
}, source => source.replace("  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n  staff: {hand:'two', equipment:'staff'},")
  .replace("  if (player.equipment === 'bow')", "  if (player.equipment === 'staff') return {speed:16, range:8, mends:2, cooldownMicros:1_000_000n};\n  if (player.equipment === 'bow')"))
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const {checkTowns, studied, blockOf} = require(out + '/check/towns.js'), {shapeOf} = require(out + '/check/survey.js')
const {unpackBlocks, SECTION} = require(out + '/check/masonry.js')

// ---- The data ----
const bad = (change, why, i = 0) => assert.throws(() => checkTowns({...def, towns: [{...def.towns[0],
  studies: studies('ember').map((s, k) => k === i ? {...s, ...change} : s)}, def.towns[1]]}, () => true, shapeOf, () => true), why)
bad({name: 'thicker'}, /name of its own/, 0); bad({name: 'No'}, /name of its own/); bad({after: 'drill'}, /not on the list before it/); bad({after: 'plate'}, /not on the list before it/); bad({at: 'mill'}, /missing building mill/); bad({needs: ['mill']}, /missing building mill/)
bad({seconds: -1}, /seconds/); bad({cost: {gold: -1}}, /gold and wood/); bad({units: []}, /units of the town/); bad({units: ['tide-archer']}, /units of the town/)
bad({units: ['ember-archer', 'ember-archer']}, /units of the town/); bad({health: 1.5}, /health, pace or rest/); bad({health: 0}, /changes nothing/)
bad({pace: 0.2}, /faster than 1/); bad({rest: 0.3}, /rest less than 0/)
const plain = def.towns[0].units.find(u => u.creature === 'ember-fighter'), worker = def.towns[0].units[0]
assert.deepEqual((({health, pace, rest}) => ({health, pace, rest}))(studied(plain, def.towns[0].studies)), {health: 7, pace: 0.9, rest: 0.2})
assert.equal(studied(worker, def.towns[0].studies), worker, 'nothing for whom it is not for')

// ---- A room, with nobody near ----
const {api, client, timer, db} = require('./test-module.cjs')(out)
const who = {name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }}
const a = client(who); let clock = 1_000_000n, ticks = 0
a.timestamp.microsSinceUnixEpoch = clock
api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
const names = ['ember', 'tide'], key = n => 'alpha/' + n, row = n => db.town.key.find(key(n))
const workOf = (n, what) => [...db.townWork.iter()].find(w => w.town === key(n) && w.name === what)
const folk = (n, unit) => [...db.folk.iter()].filter(f => f.town === key(n) && f.unit === n + '-' + unit && db.npc.key.find(f.key)?.health)
const health = f => db.npc.key.find(f.key).health, state = (n, s) => db.training.key.find(key(n) + '/study/' + s)?.unit.split(':')[0]
const read = () => ({blocks: new Map([...db.townBlocks.iter()].map(s => [s.key, s])), felled: [...db.felling.iter()].reduce((n, f) => n + def.wood.each - f.left, 0), jobs: new Map([...db.training.iter()].map(r => [r.key + r.unit + r.until, r])),
  towns: Object.fromEntries(names.map(n => { const t = row(n), sum = what => [...db.folk.iter()].reduce((s, f) => s + (f.town === t.key ? f[what] : 0), 0)
    return [n, {ore: t.ore, gold: t.gold + t.warGold + sum('gold'), wood: t.wood + t.warWood + sum('wood')}] }))})
const learnt = {ember: [], tide: []}; let was
// Every coin and log: what comes off the seam and the trees, less the price of
// each block placed and each new row in training.
function watch() {
  const now = read()
  if (was) {
    let wood = now.felled - was.felled
    for (const n of names) {
      const t = def.towns.find(o => o.name === n), due = {gold: was.towns[n].ore - now.towns[n].ore, wood: 0}
      for (const [k, s] of now.blocks) if (s.work.startsWith(key(n) + '/') && s.state !== was.blocks.get(k)?.state) for (let i = 0; i < s.state.length; i++)
        if (parseInt(s.state[i], 36) > parseInt(was.blocks.get(k)?.state[i] ?? '0', 36)) {
          const p = blockOf(def, row(n).index, unpackBlocks(db.townPlan.key.find(s.work).blocks)[s.section * SECTION + i].id); due.gold -= p.gold; due.wood -= p.wood }
      for (const [k, r] of now.jobs) if (r.town === key(n) && !was.jobs.has(k)) {
        const s = r.unit.startsWith('study:') && t.studies.find(o => 'study:' + o.name === r.unit)
        if (r.unit.startsWith('known:') || s && [...was.jobs.values()].some(o => o.key === r.key)) continue // done, or put off
        const cost = (s || t.units.find(u => u.creature === r.unit)).cost
        due.gold -= cost.gold ?? 0; due.wood -= cost.wood ?? 0
        if (s) { learnt[n].push(s.name); assert.equal(Number(r.until - clock), s.seconds * 1e6)
          assert.equal([...now.jobs.values()].filter(o => o.town === key(n) && o.unit.startsWith('study:') && t.studies.find(p => 'study:' + p.name === o.unit).at === s.at).length, 1, 'one at a time') }
      }
      assert.equal(now.towns[n].gold - was.towns[n].gold, due.gold, n + "'s gold at " + clock)
      wood -= now.towns[n].wood - was.towns[n].wood - due.wood
      assert.ok(row(n).warGold >= 0 && row(n).warWood >= 0, 'never in debt')
    }
    assert.equal(wood, 0, 'wood at ' + clock)
  }
  was = now
}
const run = seconds => { for (let i = 0; i < seconds * 10; i++) {
  clock += 100_000n; a.timestamp.microsSinceUnixEpoch = clock
  const camp = db.campClock.roomId.find('alpha'); if (camp) api.campTurn(timer(clock), {clock: camp})
  const blow = db.attackClock.roomId.find('alpha'); if (blow) api.attackTurn(timer(clock), {clock: blow})
  const shot = db.shotClock.roomId.find('alpha'); if (shot) api.shotTurn(timer(clock), {clock: shot})
  if (++ticks > 30) watch()
} }
const until = (what, most, why) => { for (let s = 0; s < most; s++) { if (what()) return s; run(1) } assert.ok(what(), why) }
run(4)
const mine = n => ['fighter', 'archer'].flatMap(u => folk(n, u))
until(() => state('ember', 'plate'), 900, 'begun on the first')
assert.equal(state('ember', 'plate'), 'study')
for (const n of names) if (state(n, 'plate') !== 'known') assert.ok(mine(n).length && mine(n).every(f => health(f) === def.towns.find(t => t.name === n).units.find(u => u.creature === f.unit).health), 'nobody is better for it yet')

// ---- The building it is learnt at knocked down ----
// It waits, and goes on from where it was.
const w = workOf('ember', 'smith'), left = () => db.training.key.find(key('ember') + '/study/plate').until - clock, before = left()
const rows = [...db.townBlocks.iter()].filter(s => s.work === w.key)
for (const s of rows) db.townBlocks.key.update({...s, state: s.state.replace(/./g, '0')})
db.townWork.key.update({...w, missing: w.total, hurt: 0, stamp: clock + 1n}); was = undefined
run(5); assert.ok(before - left() <= 1_000_000n, 'it waits while the smith is down: ' + left())
for (const s of rows) db.townBlocks.key.update(s) // as it was, at once
db.townWork.key.update({...w, stamp: clock + 2n}); was = undefined

// ---- Learnt: those there already have it, and are none the worse ----
const there = new Map(mine('ember').map(f => [f.key, health(f)]))
until(() => state('ember', 'plate') === 'known', 60, 'learnt')
assert.ok(there.size >= 2); for (const [k, h] of there) assert.equal(db.npc.key.find(k).health, h + 2, 'two more for each who was there')
assert.equal(folk('ember', 'worker').every(f => health(f) === 3), true, 'and nothing for the workers')

// ---- All of it, in time, with soldiers trained meanwhile ----
// The towns may be full by now, so each loses two whose places are there to fill.
for (const n of names) for (const u of ['fighter', 'archer']) db.npc.key.update({...db.npc.key.find(folk(n, u)[0].key), health: 0})
run(1)
const count = names.map(n => mine(n).length)
const took = until(() => names.every(n => studies(n).every(s => state(n, s.name) === 'known')), 1800, 'everything learnt')
run(40)
for (const [i, n] of names.entries()) {
  assert.deepEqual([...learnt[n]].sort(), ['drill', 'heads', 'plate', 'thicker'], 'each once')
  assert.equal(learnt[n][0], 'plate'); assert.ok(learnt[n].indexOf('thicker') < learnt[n].indexOf('heads'), 'in order')
  assert.ok(mine(n).length > count[i], 'soldiers came meanwhile: ' + count[i] + ' to ' + mine(n).length)
  for (const f of folk(n, 'fighter')) assert.equal(health(f), 7, 'fighters old and new')
  for (const f of folk(n, 'archer')) assert.equal(health(f), 5, 'archers old and new')
}

// ---- Whole is what they have learnt to be ----
assert.ok(folk('ember', 'healer').length)
const hurt = folk('ember', 'fighter')[0]; db.npc.key.update({...db.npc.key.find(hurt.key), health: 4})
until(() => health(hurt) === 7, 120, 'as many as they came with, and mended all the same')

// ---- How they walk and strike ----
// The fighters of one town marching out, the drill still to learn and then learnt.
const speed = (n, drilled) => {
  const k = key(n) + '/study/drill', r = db.training.key.find(k); if (!drilled) db.training.key.update({...r, unit: 'study:drill', until: clock + 36_000_000_000n})
  const at = o => ({...db.npcBody.key.find(o.key), aside: db.folk.key.find(o.key).job === 'aside'}) // who made way goes on before their second is over
  const start = new Map(folk(n, 'fighter').map(o => [o.key, at(o)])); let best = 0
  db.town.key.update({...row(n), raidAt: clock}); was = undefined
  for (let s = 0; s < 40; s++) { run(1); for (const o of folk(n, 'fighter')) { const b = at(o), p = start.get(o.key); if (p && !p.aside) best = Math.max(best, Math.hypot(b.x - p.x, b.z - p.z)); start.set(o.key, b) } }
  db.training.key.update(r)
  db.town.key.update({...row(n), raidUntil: clock, raidAt: clock + 36_000_000_000n});
  return best
}
const slow = speed('ember', false); run(60); const fast = speed('ember', true)
console.log('all learnt', took, 's on;', mine('ember').length, 'and', mine('tide').length, 'soldiers;', slow.toFixed(2), 'then', fast.toFixed(2), 'cells a second')
assert.ok(Math.abs(fast / slow - 1.5) < 0.1, 'half as fast again: ' + fast / slow)

// ---- Everybody back in ----
const text = () => JSON.stringify([...db.training.iter()].filter(r => /^(study|known):/.test(r.unit)), (_, v) => typeof v === 'bigint' ? String(v) : v), knows = text()
api.joinRoom(a, {roomId: 'alpha', intent: 'join'}); run(20); assert.equal(text(), knows, 'kept, and nothing is learnt twice')
console.log('PASS studies')
