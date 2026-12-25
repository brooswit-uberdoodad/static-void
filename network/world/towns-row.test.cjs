// A row of people across a town's gate or a door, shoulder to shoulder, and a worker who has
// to be through it (townsfolk.ts heldUp). There is always a way round any one of them: by the
// next one's place. That is no way through, however often they set out on it.
//   1. Four of their own at rest in the gate: one makes way, and the worker goes on to the work.
//   2. Four strangers there, who make way for nobody, and open country beside it: round that way.
//   3. Two strangers in the only door out: the worker leaves that work alone, speaks for it no
//      more, and tries for other work. Once the door is free they are out by it.
// Every tick nobody is nearer to anybody than two bodies are, and all go on their own feet.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-row.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-row-'))
require('./fixtures/towns.cjs')(out, pack => {
  const t = pack.towns
  t.order = ['hall', 'farm', 'barracks', 'farm', 'ring', 'farm']; t.raid = {size: 20, first: 36_000, for: 60}
  t.start = {gold: 9000, wood: 9000, built: 9, workers: 8}; t.workers = 8
  for (const town of t.towns) for (const u of town.units) { u.health = 40; if (u.role === 'soldier') u.cost = {gold: 80} }
})
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns', 'bodies'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const {api, client, timer, db} = require('./test-module.cjs')(out), {SECTION} = require(out + '/check/masonry.js'), {CLEAR} = require(out + '/check/bodies.js')
const {townsOf} = require(out + '/check/survey.js'), {findPath, standAt} = require(out + '/check/nav.js')
const tabs = [...'ABCD'].map(n => client({name: n, isEqual(o) { return o === this }, toHexString() { return 'c0ffee' + n }})), [a] = tabs
let clock = 1_000_000n
for (const p of tabs) p.timestamp.microsSinceUnixEpoch = clock
tabs.forEach((p, i) => api.joinRoom(p, {roomId: 'alpha', intent: i ? 'join' : 'host'}))
const HOME = 'alpha/ember', now = f => db.folk.key.find(f.key), body = f => db.npcBody.key.find(f.key)
const folk = kind => [...db.folk.iter()].filter(f => f.unit === 'ember-' + kind && db.npc.key.find(f.key)?.health)
const works = () => [...db.townWork.iter()].filter(w => w.town === HOME)
function run(seconds, done = () => false, each = () => {}) {
  let i = 0
  for (; i < seconds * 10 && !done(); i++) { clock += 100_000n; for (const p of tabs) p.timestamp.microsSinceUnixEpoch = clock; api.campTurn(timer(clock), {clock: db.campClock.roomId.find('alpha')}); each() }
  return i / 10
}
const stand = (i, at) => {
  const who = tabs[i].sender, x = Math.round(at.x), z = Math.round(at.z)
  db.player.identity.update({...db.player.identity.find(who), x, z}); db.explorer.identity.update({...db.explorer.identity.find(who), x, z})
  db.motion.identity.update({...db.motion.identity.find(who), y: 0, vy: 0, crouch: false, grip: 0, ...at})
}
const off = i => ({x: 300 + 2 * i, z: 300, y: 0})
tabs.forEach((_, i) => stand(i, off(i)))

// A town with its ring up, five soldiers at rest and one more farm to build outside of what this looks at.
run(30, () => works().length)
db.town.key.update({...db.town.key.find(HOME), warGold: 4000, warWood: 4000})
run(400, () => works().some(w => w.name === 'ring') && folk('fighter').length > 4)
for (const w of works().filter(w => w.name === 'ring')) {
  const {full} = db.townPlan.key.find(w.key)
  for (const r of [...db.townBlocks.iter()].filter(r => r.work === w.key)) db.townBlocks.key.delete(r.key)
  for (let i = 0; i * SECTION < full.length; i++) db.townBlocks.insert({key: w.key + '/' + i, roomId: 'alpha', work: w.key, section: i, state: full.slice(i * SECTION, (i + 1) * SECTION)})
  db.townWork.key.update({...w, missing: 0, hurt: 0, finished: true, stamp: w.stamp + 1n})
}
const {site, plan} = townsOf(Number(db.roomSeed.roomId.find('alpha')?.seed ?? 0)).find(t => t.name === 'ember'), ground = () => api.inside.sceneOf(a, 'alpha', true)


const open = (x, z) => standAt(ground(), x, z, site.base) === site.base
/** The narrowest between two places, one straight across from the other: the cells side by side that a row of people closes. */
function narrow(from, to) {
  const dx = Math.sign(to.x - from.x), dz = Math.sign(to.z - from.z), rows = []
  for (let {x, z} = from; x !== to.x || z !== to.z; x += dx, z += dz) {
    const row = []
    for (const way of [-1, 1]) for (let i = way < 0 ? 0 : 1; i < 12 && open(x + way * i * dz, z + way * i * dx); i++) row.push({x: x + way * i * dz, z: z + way * i * dx, y: site.base})
    if (row.length) rows.push(row.sort((p, q) => p.x - q.x || p.z - q.z))
  }
  return {from, to, dx, dz, row: rows.sort((p, q) => p.length - q.length)[0]}
}
const local = p => ({x: site.x + p.x, z: site.z + p.z, y: site.base})
const gate = narrow(local(plan.gates[0].in), local(plan.gates[0].out))
assert.equal(gate.row.length, 4, 'a gate four wide')
const {front} = plan.works.find(w => w.name === 'farm'), hall = plan.works.find(w => w.name === 'hall').front
assert.equal(front.x, hall.x, 'the farm looks out on the road that the hall is by')
const door = narrow(local({x: front.x - 7, z: front.z}), local(front))
assert.equal(door.row.length, 2, 'a door two wide')

// One worker, with nothing to build with, on their way out to fetch some.
const [one, ...others] = folk('worker'), stay = f => db.folk.key.update({...now(f), nextAt: clock + 9_000_000_000_000n})
for (const f of others) for (const table of ['folk', 'npc', 'npcBody', 'route']) if (db[table].key.find(f.key)) db[table].key.delete(f.key)
const purse = () => db.town.key.update({...db.town.key.find(HOME), gold: 0, wood: 0, warGold: 0, warWood: 0, raidAt: clock + 9_000_000_000_000n, raidUntil: 0n})
/** What they have spoken for. */
const claim = () => { const {job, at} = now(one), [, was, ...rest] = at.split('\n'), it = job === 'aside' ? was + ' ' + rest.join('\n') : job === 'gate' ? at : job + ' ' + at; return it.split('@')[0] }
/** How far beyond a row. */
const past = ({row: [c], dx, dz}) => (body(one).x - c.x) * dx + (body(one).z - c.z) * dz
let was
/** Nobody in anybody, and nobody further on than a tick or two on foot takes them. */
function check() {
  const all = [...db.npcBody.iter()].filter(b => db.npc.key.find(b.key)?.health).map(b => ({...b}))
  for (const p of tabs) all.push({...db.motion.identity.find(p.sender), key: p.sender.name})
  const near = all.filter(o => Math.hypot(o.x - body(one).x, o.z - body(one).z) < 8)
  for (const p of near) for (const q of near) if (p.key < q.key && Math.abs(p.y - q.y) < 0.89) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) >= CLEAR, p.key + ' in ' + q.key)
  const b = {...body(one)}; if (was) assert.ok(Math.hypot(b.x - was.x, b.z - was.z) < 0.6, 'on their own feet: ' + [was.x, was.z, b.x, b.z]); was = b
}
const notes = [], each = () => { purse(); check() }
/** The worker a few steps before it, bound through it for something to dig or fell, and the row across it:
 * whoever is in it stands a little off the middle of a cell, as people do. */
function close({from, to, dx, dz, row}, put) {
  const off = [0.06, -0.08, -0.07, 0.04], begin = change => {
    if (db.route.key.find(one.key)) db.route.key.delete(one.key)
    db.npcBody.key.update({...body(one), ...from, vy: 0, grip: 0, crouch: false, readyAt: 0n}); was = undefined
    db.folk.key.update({...now(one), job: '', at: '', foe: '', shun: '', leg: 0, tries: 0, gold: 0, wood: 0, nextAt: clock, ...change})
  }
  begin({}); run(5, () => ['tree', 'mine', 'gate'].includes(now(one).job), purse)
  const goal = claim(); assert.match(goal, /^(tree|mine) /, 'something to fetch')
  begin({job: 'gate', at: goal + '@', legAt: clock})
  db.route.insert({key: one.key, roomId: 'alpha', legs: JSON.stringify(findPath(ground(), from, [to]).flatMap(l => [l.x, l.z, l.y, l.move]))})
  row.forEach((c, i) => put(i, {x: c.x + off[i] * Math.abs(dz) - 0.07 * dx, z: c.z + off[i] * Math.abs(dx) - 0.07 * dz, y: c.y}))
  return goal
}
const soldiers = folk('fighter'), away = () => soldiers.forEach((f, i) => {
  db.npcBody.key.update({...body(f), x: 320 + 2 * i, z: 320}); if (db.route.key.find(f.key)) db.route.key.delete(f.key); stay(f)
})
away()

// ---- 1. Their own ----
{
  // With somebody looking on, so that a turn is a tick or two of walking and not a whole second's.
  const at = {x: gate.to.x + 30 * gate.dx, z: gate.to.z + 30 * gate.dz}
  stand(0, {...at, y: standAt(ground(), at.x, at.z)})
  const goal = close(gate, (i, at) => {
    const f = soldiers[i]
    db.npcBody.key.update({...body(f), ...at, vy: 0, crouch: false, grip: 0, readyAt: 0n}); db.npc.key.update({...db.npc.key.find(f.key), x: Math.round(at.x), z: Math.round(at.z)})
    db.folk.key.update({...now(f), job: 'rest', at: '', foe: '', shun: '', leg: 0, tries: 0, nextAt: clock})
  })
  const t = run(20, () => past(gate) > 3, each)
  assert.ok(past(gate) > 3, 'through four of their own: ' + JSON.stringify([now(one).job, now(one).at, now(one).tries]))
  assert.equal(claim(), goal, 'and still at what they set out for')
  notes.push(`through a row of their own in ${t} s`)
  away(); stand(0, off(0))
}
// ---- 2. Strangers in the gate ----
{
  close(gate, stand)
  const t = run(30, () => past(gate) > 6, each)
  assert.ok(past(gate) > 6, 'round a row of strangers: ' + JSON.stringify([now(one).job, now(one).at, now(one).tries]))
  notes.push(`round a row of strangers in ${t} s`)
  tabs.forEach((_, i) => stand(i, off(i)))
}
// ---- 3. Strangers in the only door ----
{
  const goal = close(door, stand), left = run(30, () => claim() !== goal, each)
  assert.ok(claim() !== goal, 'left alone: ' + goal)
  const next = claim(); run(30, () => ![goal, next].includes(claim()), each)
  assert.ok(past(door) < 0, 'nobody lets them by')
  tabs.forEach((_, i) => stand(i, i ? off(i) : {x: door.to.x + 20, z: door.to.z, y: site.base}))
  const t = run(20, () => past(door) > 0.9, each)
  assert.ok(past(door) > 0.9, 'out once the door is free: ' + JSON.stringify([now(one).job, now(one).at, now(one).tries]))
  notes.push(`${goal} left alone after ${left} s at a door that strangers stand in, out ${t} s after they left`)
}
console.log('PASS ' + notes.join('; '))
