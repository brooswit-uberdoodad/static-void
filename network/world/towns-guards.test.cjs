// Those who hold a town (guards.ts, townsfolk.ts defend): guards go round it,
// militia stand ready, and neither goes along on a raid. A foe anybody of the
// town sees has them all told, a few of them there, and nobody after it once it
// is far off. A guard walks with a hurt worker until they are well and stands by
// a wall that was struck, and leaves mending both to those whose work it is.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-guards.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-guards-'))
require('./fixtures/towns.cjs')(out, pack => {
  const t = pack.towns
  t.order = ['hall', 'farm', 'barracks', 'farm']; t.start = {gold: 3000, wood: 3000, built: 6, workers: 2}; t.workers = 2
  t.raid = {size: 2, first: 36_000, for: 600}
  const [worker, fighter] = t.towns[0].units, more = {gold: 80}
  t.towns[0].units = [{...worker, health: 30}, fighter, {...fighter, creature: 'ember-guard', role: 'guard', cost: more, health: 60}, {...fighter, creature: 'ember-militia', role: 'militia', cost: more, equipment: 'handaxe', health: 60}]
  t.towns[1].units = t.towns[1].units.slice(0, 1).concat({...t.towns[1].units[1], health: 3})
})
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const {checkTowns} = require(out + '/check/towns.js'), {shapeOf, townsOf} = require(out + '/check/survey.js'), {SECTION} = require(out + '/check/masonry.js')
const packed = require(out + '/check/worlddata.js').world.towns
const role = r => checkTowns({...packed, towns: packed.towns.map(o => ({...o, units: o.units.map((u, i) => i ? {...u, role: r} : u)}))}, () => true, shapeOf, () => true)
role('guard'); role('militia'); assert.throws(() => role('folk'), /unit/); assert.throws(() => role('mayor'), /unit/)

const {api, client, timer, db} = require('./test-module.cjs')(out)
const a = client({name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }}); let clock = 1_000_000n
a.timestamp.microsSinceUnixEpoch = clock
api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
const row = n => db.town.key.find('alpha/' + n), folk = kind => [...db.folk.iter()].filter(f => f.unit === kind)
const body = f => db.npcBody.key.find(f.key ?? f), now = f => db.folk.key.find(f.key), health = (f, n) => db.npc.key.update({...db.npc.key.find(f.key), health: n})
const turn = () => { clock += 100_000n; a.timestamp.microsSinceUnixEpoch = clock; api.campTurn(timer(clock), {clock: db.campClock.roomId.find('alpha')})
  const blow = db.attackClock.roomId.find('alpha'); if (blow) api.attackTurn(timer(clock), {clock: blow})
  const shot = db.shotClock.roomId.find('alpha'); if (shot) api.shotTurn(timer(clock), {clock: shot}) }
const off = (p, q) => Math.hypot(p.x - q.x, p.z - q.z)
const until = (done, seconds, what, each = () => {}) => { for (let i = 0; i < seconds * 10; i++) { turn(); each(); if (done()) return i / 10 } assert.fail(what) }
const rich = () => { for (const n of ['ember', 'tide']) db.town.key.update({...row(n), gold: 3000, wood: 3000, warGold: 900, warWood: 300}) }
turn(); rich()
const crew = {'ember-fighter': 2, 'ember-guard': 2, 'ember-militia': 2, 'ember-worker': 2}
let n = 0
until(() => Object.entries(crew).every(([k, m]) => folk(k).length >= m), 600, 'two of each', () => { if (!(++n % 100)) rich() })
// From here on nobody new comes, and the player is near enough for every turn to count.
const still = () => { for (const r of [...db.training.iter()]) db.training.key.delete(r.key); for (const n of ['ember', 'tide']) db.town.key.update({...row(n), gold: 0, wood: 0, warGold: 0, warWood: 0, nextAt: clock + 9_000_000_000n}) }
still()
const drop = f => { for (const t of ['folk', 'npc', 'npcBody', 'route']) if (db[t].key.find(f.key)) db[t].key.delete(f.key) }
for (const [k, m] of Object.entries(crew)) folk(k).slice(m).forEach(drop)
const {site} = townsOf(Number(db.roomSeed.roomId.find('alpha')?.seed ?? 0)).find(t => t.name === 'ember')
const [guards, militia, workers, fighters] = ['guard', 'militia', 'worker', 'fighter'].map(k => folk('ember-' + k)), holders = [...guards, ...militia]
const whole = () => holders.forEach(h => health(h, 60)), spots = list => list.map(f => ({...body(f)}))
const called = h => { const f = now(h), at = f.job === 'gate' ? f.at.slice(f.at.indexOf(' ') + 1) : f.at; return (f.job === 'gate' ? f.at.split(' ')[0] : f.job) === 'call' ? at.split('|')[0] : '' }
// legs: x, z, height and move, one after the other.
const walking = f => now(f).leg * 4 < JSON.parse(db.route.key.find(f.key)?.legs ?? '[]').length
const idle = () => holders.every(h => !called(h) && !now(h).foe)
// Everybody stays where they are put, whatever else happens.
const hold = f => { const b = body(f); return () => { db.npcBody.key.update({...body(f), x: b.x, z: b.z, y: b.y, vy: 0}); db.folk.key.update({...now(f), nextAt: clock + 900_000_000n}) } }
const free = f => db.folk.key.update({...now(f), job: '', at: '', leg: 0, nextAt: clock})

{ // ---- Round the town, and ready at home ----
  until(() => militia.every(m => now(m).job === 'rest' && !walking(m)), 90, 'militia go to the green')
  const seen = guards.map(() => new Set()), from = spots(militia); let apart = 0, beats = 0
  for (let i = 0; i < 1800; i++) {
    turn()
    guards.forEach((g, j) => { const f = now(g); if (f.job === 'look') seen[j].add(f.at.split('@')[0]) })
    beats++; apart += off(body(guards[0]), body(guards[1])) > 6
  }
  for (const s of seen) assert.equal(s.size, 4, 'every guard has been at each building and the green: ' + [...s])
  assert.deepEqual([...seen[0]].sort(), [...seen[1]].sort())
  assert.ok(apart > beats * 0.8, 'and not side by side: ' + apart + ' of ' + beats)
  militia.forEach((m, i) => assert.ok(off(body(m), from[i]) < 14, 'militia stay on the green'))
}
{ // ---- Only soldiers march ----
  db.town.key.update({...row('ember'), raidAt: clock, nextAt: clock}); turn(); turn()
  assert.ok(row('ember').raidUntil); assert.ok(fighters.every(f => now(f).raid)); assert.ok([...holders, ...workers].every(f => !now(f).raid))
  still(); fighters.forEach(drop)
}
const foe = folk('tide-fighter')[0], worker = workers[0]
const put = (x, z, y) => { db.npc.key.update({...db.npc.key.find(foe.key), health: 500, x: Math.round(x), z: Math.round(z)}); db.npcBody.key.update({...body(foe), x, z, y, vy: 0, grip: 0}) }
folk('tide-fighter').slice(1).forEach(drop)
let response
{ // ---- A foe one of them sees ----
  until(idle, 60, 'nothing to see to'); const stay = hold(worker), near = {...body(worker)}; stay()
  put(near.x + 1, near.z, near.y); const halt = hold(foe); halt()
  const reach = () => holders.filter(h => off(body(h), body(foe)) < 3).length, whoComes = new Set()
  response = until(() => reach() >= 3, 60, 'three of them get there', () => { stay(); halt(); whole(); holders.forEach(h => { if (called(h) === db.npc.key.find(foe.key).key || now(h).foe) whoComes.add(h.key) }) })
  until(() => db.npc.key.find(foe.key).health < 490, 30, 'and fight', () => { stay(); halt(); whole() })
  assert.ok(militia.some(m => whoComes.has(m.key)) && guards.some(g => whoComes.has(g.key)), 'guards and militia both')
  // Three are enough for one: a guard who isn't called sees them too, and goes on with the round.
  const theirs = db.npc.key.find(foe.key).key, after = h => called(h) === theirs || now(h).job === 'foe'
  const [fourth] = [...holders].sort((g, h) => off(body(h), body(foe)) - off(body(g), body(foe))), spare = guards.find(g => g === fourth) ?? guards[1]
  if (fourth !== spare) { const p = {...body(fourth)}, q = {...body(spare)}; for (const [h, o] of [[spare, p], [fourth, q]]) db.npcBody.key.update({...body(h), x: o.x, z: o.z, y: o.y, vy: 0, grip: 0}); [spare, fourth].forEach(free) }
  let most = 0, close = 0; const stops = new Set()
  for (let i = 0; i < 1200; i++) {
    turn(); stay(); halt(); whole(); db.npc.key.update({...db.npc.key.find(foe.key), health: 500})
    if (i > 20) { most = Math.max(most, holders.filter(after).length); assert.ok(!after(spare), 'nobody goes after a foe uncalled') }
    close += off(body(spare), body(foe)) < 12; if (now(spare).job === 'look') stops.add(now(spare).at.split('@')[0])
  }
  assert.ok(most <= 3, 'three at the most: ' + most); assert.ok(close > 20, 'the spare guard has them in sight: ' + close); assert.ok(stops.size >= 3, 'and goes round: ' + stops.size)
  // One with a bow leaves whoever is past the edge of what they hold alone, and shoots at them once they are inside it.
  const archer = militia[0], hands = body(archer).equipment, edge = site.x + site.size + 40, z = site.z + site.size / 2
  const at = x => { db.npcBody.key.update({...body(archer), equipment: 'bow', x: edge - 6, z, y: 0, vy: 0, grip: 0}); put(x, z, 0); db.folk.key.update({...now(foe), nextAt: clock + 900_000_000n}) }
  const shots = (x, n) => { let shot = 0; for (let i = 0; i < n; i++) { at(x); turn(); whole(); shot += [...db.projectile.iter()].length > 0 } return shot }
  free(archer); shots(edge + 60, 30)
  assert.equal(shots(edge + 1, 200), 0, 'not past the edge'); assert.ok(shots(edge - 1, 200) > 0, 'but inside it')
  db.npcBody.key.update({...body(archer), equipment: hands}); free(archer)
  // Far from the town it is nobody's business.
  put(site.x + site.size + 60, near.z, 0); const away = hold(foe)
  until(idle, 60, 'they let it go', () => { stay(); away() })
  for (let i = 0; i < 300; i++) { turn(); stay(); away(); for (const h of holders) assert.ok(off(body(h), {x: site.x + site.size / 2, z: site.z + site.size / 2}) < site.size, 'nobody is after it') }
  drop(foe); free(worker)
}
{ // ---- One who is hurt ----
  whole(); until(idle, 60, 'nothing to see to')
  health(worker, 9)
  // Out at the mine each of them has a look once a second, so one is some steps on before the other follows.
  const by = () => guards.filter(g => called(g) && off(body(g), body(worker)) < 9)
  until(() => by().length, 60, 'a guard comes')
  let beside = 0, both = 0; const start = {...body(worker)}; let went = 0
  for (let i = 0; i < 1200; i++) { turn(); const n = by().length; beside += n > 0; both += guards.every(g => called(g)); went = Math.max(went, off(start, body(worker))) }
  assert.ok(went > 10, 'the worker goes on with their work: ' + went); assert.ok(beside > 1100, 'and has a guard by them: ' + beside); assert.equal(both, 0, 'one of the two')
  assert.ok(militia.every(m => !called(m))); assert.equal(db.npc.key.find(worker.key).health, 9, 'who mends nobody')
  health(worker, 30); until(idle, 10, 'and leaves them once they are well')
}
{ // ---- What was struck ----
  const work = [...db.townWork.iter()].find(w => w.town === 'alpha/ember' && w.name === 'barracks'), part = () => [...db.townBlocks.iter()].filter(r => r.work === work.key).sort((p, q) => p.section - q.section)
  const state = () => part().map(r => r.state).join(''), full = state(), stays = workers.map(hold)
  const gone = [...full].findIndex(c => c !== '0'); assert.ok(gone >= 0)
  const r = part()[Math.floor(gone / SECTION)]; db.townBlocks.key.update({...r, state: [...r.state].map((c, i) => i === gone % SECTION ? '0' : c).join('')})
  const strike = () => db.townWork.key.update({...db.townWork.key.find(work.key), missing: 1, stamp: clock}); strike()
  const there = () => guards.filter(g => called(g) === work.key && !walking(g))
  until(() => there().length === 1, 60, 'a guard comes to stand by it', () => stays.forEach(s => s()))
  for (let i = 0; i < 300; i++) { turn(); stays.forEach(s => s()) }
  assert.equal(there().length, 1); assert.ok(militia.every(m => !called(m))); assert.notEqual(state(), full, 'and does not mend it')
  const spot = there()[0], other = guards.find(g => g !== spot); assert.ok(!called(other), 'the other goes round')
  const left = until(idle, 60, 'a minute after the last blow they go', () => stays.forEach(s => s())); assert.ok(left > 5)
  strike(); until(() => guards.some(g => called(g)), 30, 'and come back for the next', () => stays.forEach(s => s()))
  workers.forEach(free); db.town.key.update({...row('ember'), gold: 100, wood: 100})
  until(() => state() === full, 120, 'the workers mend it, with a guard there')
}
console.log('PASS towns guards: round every building, home when others march, three with a foe in ' + response + ' s, one by the hurt and by what was struck, and nothing mended by them')
fs.rmSync(out, {recursive: true, force: true})
