// Those who are called (towns.ts calls and called): a soldier with a foe near
// calls up a fighter beside them, by an intent like any other (character.ts
// Task). It fights as a soldier does, on its own feet, is nobody the town feeds
// or counts, leaves nothing behind and is gone when its time is up; until then
// it counts against how many its caller may have, fallen or not.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-called.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const STAYS = 40, MOST = 2
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-called-'))
const {towns: def} = require('./fixtures/towns.cjs')(out, pack => {
  const t = pack.towns
  t.order = ['hall', 'farm', 'barracks', 'farm']
  t.start = {gold: 3000, wood: 3000, built: 6, workers: 6}
  t.workers = 6; t.raid = {size: 2, first: 3600, for: 400}
  t.towns[0].units = [t.towns[0].units[0], {creature: 'ember-caller', role: 'soldier', at: 'barracks', cost: {gold: 200, wood: 60}, seconds: 8, equipment: 'bow', health: 6, rest: 1, calls: {creature: 'ember-shade', most: MOST}}]
  t.towns[0].called = [{creature: 'ember-shade', equipment: 'sword', health: 2, stays: STAYS}]
  t.towns[1].units = [t.towns[1].units[0], {...t.towns[1].units[1], health: 30}]
})
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const {checkTowns} = require(out + '/check/towns.js'), {shapeOf, townsOf} = require(out + '/check/survey.js')

// ---- Data that doesn't fit is refused ----
const packed = require(out + '/check/worlddata.js').world.towns, check = ember => checkTowns({...packed, towns: [{...packed.towns[0], ...ember}, packed.towns[1]]}, () => true, shapeOf, () => true)
const [worker, caller] = packed.towns[0].units, [shade] = packed.towns[0].called
check({})
const called = u => ({called: [{...shade, ...u}]}), calls = u => ({units: [worker, {...caller, ...u}]})
for (const [bad, why] of [[called({stays: 0}), /stays/], [called({stays: 601}), /stays/], [called({equipment: ''}), /equipment/], [called({health: 0}), /health/], [called({gear: [{}]}), /has no gear/],
  [called({cost: {gold: 1}}), /has no cost/], [{called: []}, /calls must name/], [{called: [shade, shade]}, /unique/], [{called: [shade, {...shade, creature: 'ember-other'}]}, /called by nobody/], [calls({calls: undefined}), /called by nobody/], [called({creature: 'ember-worker'}), /unique/],
  [calls({calls: {creature: 'ember-shade', most: 5}}), /calls must name/], [{units: [worker, caller, {...caller, creature: 'ember-lost', calls: {creature: 'ember-worker', most: 1}}]}, /calls must name/], [calls({role: 'healer'}), /healer calls nobody without/], [calls({calls: {creature: 'ember-shade', most: 1, fallen: 0}}), /fallen must be/], [calls({calls: {creature: 'ember-shade', most: 1, fallen: 121}}), /fallen must be/],
  [{units: [{...worker, calls: {creature: 'ember-shade', most: 1, fallen: 5}}, caller]}, /no worker calls/]])
  assert.throws(() => check(bad), why, JSON.stringify(bad))
check(calls({role: 'healer', calls: {creature: 'ember-shade', most: 1, fallen: 5}})); check(calls({calls: {creature: 'ember-shade', most: 1, fallen: 120}}))

// ---- A room, with nobody near ----
const {api, client, timer, db} = require('./test-module.cjs')(out), {sceneOf, characterOf, perform} = api.inside
const who = {name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }}
const a = client(who); let clock = 1_000_000n, ticks = 0
a.timestamp.microsSinceUnixEpoch = clock
api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
const row = n => db.town.key.find('alpha/' + n), npc = f => db.npc.key.find(f.key), body = f => db.npcBody.key.find(f.key)
const folk = (n, kind) => [...db.folk.iter()].filter(f => f.town === 'alpha/' + n && npc(f)?.health && f.unit === n + '-' + kind)
const told = n => api.townsInMyRoom({sender: a.sender, db}).find(t => t.name === n)
let bodies = new Map()
const seen = new Map()   // each one called: {by, from, to, near}
const watch = () => {
  const now = new Map([...db.npcBody.iter()].map(b => [b.key, b]))
  for (const [key, b] of now) { const was = bodies.get(key); if (was) assert.ok(Math.hypot(b.x - was.x, b.z - was.z) <= 4.001 && b.y - was.y <= 4.5, 'walked every step: ' + key) }
  bodies = now
  for (const f of folk('ember', 'shade')) {
    if (!seen.has(f.key)) {
      const r = db.training.key.find('alpha/ember/called/' + f.key.split('#')[1]), by = r.unit.slice('called:'.length), c = db.npcBody.key.find(by), b = body(f)
      assert.ok(Math.hypot(c.x - b.x, c.z - b.z) <= 3.6 && Math.abs(c.y - b.y) <= 0.7, 'beside who called it')
      assert.equal(r.until, clock + BigInt(STAYS) * 1_000_000n)
      assert.ok(!sceneOf(a, 'alpha', true).solid(Math.floor(b.x + .5), Math.floor(b.z + .5)), 'on open ground')
      seen.set(f.key, {by, from: clock, raid: f.raid})
    }
    seen.get(f.key).to = clock
  }
  const each = new Map(); for (const r of db.training.iter()) if (r.unit.startsWith('called:')) each.set(r.unit, (each.get(r.unit) ?? 0) + 1)
  for (const n of each.values()) assert.ok(n <= MOST, 'never more than they may')
}
const run = (seconds, each) => {
  for (let i = 0; i < seconds * 20; i++) {
    clock += 50_000n; a.timestamp.microsSinceUnixEpoch = clock
    const camp = db.campClock.roomId.find('alpha'); if (camp && ++ticks % 2 === 0) { api.campTurn(timer(clock), {clock: camp}); watch(); each?.() }
    const attack = db.attackClock.roomId.find('alpha'); if (attack) api.attackTurn(timer(clock), {clock: attack})
    const s = db.shotClock.roomId.find('alpha'); if (s) api.shotTurn(timer(clock), {clock: s})
  }
}
const until = (done, seconds, what, each) => { let s = 0; for (; s < seconds && !done(); s++) run(1, each); assert.ok(done(), what + ' within ' + seconds + ' s'); return s }

until(() => folk('ember', 'caller').length >= 2 && folk('tide', 'fighter').length >= 2, 400, 'soldiers on both sides')
run(30); assert.equal(seen.size, 0, 'nobody is called with no foe about')
{ // asked for outright by one who may call, rested and on their feet: only a living foe near by will do
  const f = folk('ember', 'caller')[0], foe = folk('tide', 'fighter')[0], own = folk('ember', 'worker')[0], b = {...body(f)}
  const ask = (f, who, change = {}, health) => { // with somebody put there for just this one look
    const at = who && {...body(who)}, was = who && {...npc(who)}, n = db.npc.count()
    if (who) { db.npcBody.key.update({...at, ...change}); if (health !== undefined) db.npc.key.update({...was, health}) }
    db.npcBody.key.update({...body(f), vy: 0, grip: 0, readyAt: 0n}); perform(a, characterOf(a, 'npc:' + f.key), {act: 'work', task: {on: 'call'}}, sceneOf(a, 'alpha', true))
    if (who) { db.npcBody.key.update(at); db.npc.key.update(was) }
    return db.npc.count() - n
  }
  assert.equal(ask(f), 0, 'no foe anywhere near')
  assert.equal(ask(f, own, {x: b.x + 2, z: b.z, y: b.y}), 0, 'their own do not count')
  assert.equal(ask(f, foe, {x: b.x + 14.5, z: b.z, y: b.y}), 0, 'nor one out of sight')
  assert.equal(ask(f, foe, {x: b.x + 6, z: b.z, y: b.y + 3, vy: 1}), 0, 'nor one well above')
  assert.equal(ask(f, foe, {x: b.x + 6, z: b.z, y: b.y}, 0), 0, 'nor a dead one')
  assert.equal(ask(f, foe, {x: b.x + 6, z: b.z, y: b.y}), 1, 'a living foe near by does')
  // Out in open country, where a body's height counts from the ground: near is near there too, and nobody is stood on.
  const {columns, solid, world} = sceneOf(a, 'alpha', true), hill = (x, z) => world.floor(x, z)
  let at; for (let r = 40; r < 400 && !at; r += 3) for (let k = 0; k < 24 && !at; k++) {
    const x = Math.round(b.x + r * Math.cos(k / 24 * 6.283)), z = Math.round(b.z + r * Math.sin(k / 24 * 6.283)), all = [-6, -4, -2, 0, 2, 4, 6].flatMap(i => [-6, -4, -2, 0, 2, 4, 6].map(j => [x + i, z + j]))
    if (Math.min(Math.abs(hill(x, z)), Math.abs(hill(x - 6, z))) > 2.2 && all.every(([i, j]) => !columns(i, j) && !solid(i, j) && Math.abs(hill(i, j) - hill(x, z)) < 1.5)) at = {x, z, y: 0}
  }
  assert.ok(at, 'open country well above or below')
  const g = folk('ember', 'caller')[1], home = {...body(g)}, {fx, fz} = db.folk.key.find(g.key), stood = {...body(own)}, ahead = ([i, j]) => i * fx + j * fz - Math.abs(Math.hypot(i, j) - 1.5)
  const [i, j] = [-2, -1, 0, 1, 2].flatMap(i => [-2, -1, 0, 1, 2].map(j => [i, j])).filter(([i, j]) => i || j).sort((p, q) => ahead(q) - ahead(p))[0]
  db.npcBody.key.update({...home, ...at}); db.npcBody.key.update({...stood, ...at, x: at.x + i, z: at.z + j}) // somebody right where they would call it
  assert.equal(ask(g, foe, {...at, x: at.x - 6}), 1, 'called out there')
  const shade = folk('ember', 'shade').at(-1), s = body(shade), w = body(own)
  assert.ok(!columns(Math.round(s.x), Math.round(s.z)) && Math.hypot(s.x - at.x, s.z - at.z) <= 3.6 && Math.hypot(s.x - w.x, s.z - w.z) >= 1, 'beside them, on nobody')
  db.npcBody.key.update(home); db.npcBody.key.update(stood); for (const o of folk('ember', 'shade')) seen.set(o.key, {})
  run(STAYS + 1); assert.equal(seen.size, 2); assert.equal(folk('ember', 'shade').length, 0, 'gone again'); seen.clear() }
{ // asked for by one who may not, it changes nothing
  const w = folk('ember', 'worker')[0], n = db.npc.count(); perform(a, characterOf(a, 'npc:' + w.key), {act: 'work', task: {on: 'call'}}, sceneOf(a, 'alpha', true)); assert.equal(db.npc.count(), n) }

// ---- Out with a raid ----
db.town.key.update({...row('ember'), raidAt: clock})
let s = until(() => seen.size, 300, 'the first one called')
assert.ok([...seen.values()].every(o => o.raid), 'out on the raid with who called it')
const first = [...seen.keys()][0], people = folk('ember', 'worker').length + folk('ember', 'caller').length
{ const t = told('ember'); assert.equal(t.workers + t.soldiers, people, 'the town counts its own alone') }
const goods = db.item.count(), blows = new Set()
until(() => seen.size >= MOST && blows.size, 120, 'one strikes at them', () => { for (const s of db.shotBy.iter()) if (seen.has(s.who.slice(4))) blows.add(s.id) })
{ // asked for by one who has all they may, rested and with room, nobody comes
  const has = f => [...db.training.iter()].filter(r => r.unit === 'called:' + f.key).length, by = () => folk('ember', 'caller').find(f => has(f) >= MOST)
  until(by, 60, 'one who has all they may')
  const f = by(), n = db.npc.count(); db.npcBody.key.update({...body(f), vy: 0, grip: 0, readyAt: 0n}); perform(a, characterOf(a, 'npc:' + f.key), {act: 'work', task: {on: 'call'}}, sceneOf(a, 'alpha', true)); assert.equal(db.npc.count(), n, 'no more than they may')
}
console.log('first one called', s, 's into the raid;', seen.size, 'so far')
until(() => !db.folk.key.find(first), STAYS + 5, 'its time is up')
const life = Number(seen.get(first).to - seen.get(first).from) / 1e6
assert.ok(life <= STAYS + 0.2, 'no longer than it may stay: ' + life)
assert.ok(!db.npc.key.find(first) && !db.npcBody.key.find(first) && !db.allegiance.key.find('npc:' + first), 'and nothing is left of it')

// ---- Another only when the time of one is up, the fallen counted ----
run(120)
for (const by of new Set([...seen.values()].map(o => o.by))) {
  const at = [...seen.values()].filter(o => o.by === by).map(o => o.from).sort((p, q) => p < q ? -1 : 1)
  for (let i = MOST; i < at.length; i++) assert.ok(at[i] - at[i - MOST] >= BigInt(STAYS) * 1_000_000n, 'one for each whose time was up')
}
// ---- Home again, and nobody more ----
db.town.key.update({...row('ember'), raidUntil: clock, raidAt: clock + 9_000_000_000n})
run(2); assert.ok(folk('ember', 'shade').every(f => !f.raid), 'called home too')
for (const f of folk('tide', 'fighter')) db.folk.key.update({...f, nextAt: clock + 9_000_000_000n})
until(() => !folk('ember', 'shade').length && ![...db.training.iter()].some(r => r.unit.startsWith('called:')), 400, 'the last of them gone')
assert.equal(db.item.count(), goods, 'none of them left anything')
console.log(seen.size, 'called in all, the first for', life.toFixed(1), 's')
console.log('PASS called')
