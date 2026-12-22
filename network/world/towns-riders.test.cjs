// Soldiers who ride (towns.ts rides), trained in a building of their own: the
// same walk as everybody, more of it in the same time; no ladders; as tall as
// they sit for what may hit them; and no more of them, nor fewer, than their
// share, however dear they are. A town runs with nobody near. (Any pace, near and
// far, and the shares within one look: towns-paces.test.cjs.)
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-riders.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-riders-'))
const {towns: def} = require('./fixtures/towns.cjs')(out, pack => {
  const t = pack.towns
  t.buildings.stable = {structure: 'farm', needs: ['farm']}
  t.order = ['hall', 'farm', 'barracks', 'farm', 'stable', 'farm', 'farm']
  t.start = {gold: 2000, wood: 2000, built: 13, workers: 8}
  t.workers = 8; t.raid = {size: 8, first: 60, for: 240}
  for (const town of t.towns) town.units.push({creature: town.name + '-rider', role: 'soldier', at: 'stable', cost: {gold: 400, wood: 40},
    seconds: 5, equipment: 'sword', health: 6, rest: 0.6, rides: {pace: 1.5, tall: 2.6}})
})
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const {checkTowns} = require(out + '/check/towns.js'), {shapeOf} = require(out + '/check/survey.js')

// ---- The data ----
const rider = def.towns[0].units.find(u => u.rides), bad = (change, why, more = {}) => assert.throws(() => checkTowns({...def, ...more,
  towns: def.towns.map((t, i) => i ? t : {...t, units: t.units.map(u => u === rider ? {...u, ...change} : u)})}, () => true, shapeOf, () => true), why)
for (const rides of [{pace: 2.5, tall: 2.5}, {pace: 1.1, tall: 2.5}, {pace: 0.75, tall: 2.5}, {pace: 1.5, tall: 1}, {pace: 1.5, tall: 4}, {pace: 1.5}]) bad({rides}, /rides needs/)
bad({role: 'worker'}, /both hands/)
bad({creature: 'tide-rider', rides: undefined}, /ride the same/)

// ---- A room, with nobody near ----
const {api, client, timer, db} = require('./test-module.cjs')(out)
const who = {name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }}
let a = client(who), clock = 1_000_000n, ticks = 0
a.timestamp.microsSinceUnixEpoch = clock
api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
const names = ['ember', 'tide'], row = name => db.town.key.find('alpha/' + name), kindOf = u => u.split('-')[1]
const alive = f => db.npc.key.find(f.key)?.health
const units = name => def.towns.find(t => t.name === name).units
const kinds = ['fighter', 'archer', 'rider'], share = {fighter: 2, archer: 1, rider: 1}
const top = {fighter: 0, archer: 0, rider: 0}, trained = [], seen = {fighter: 0, archer: 0, rider: 0}
let bodies = new Map(), jobs = new Set(), before, legs = 0
const census = () => Object.fromEntries(names.map(n => [n, Object.fromEntries(kinds.map(k => [k,
  [...db.folk.iter()].filter(f => f.unit === n + '-' + k && alive(f)).length + [...db.training.iter()].filter(r => r.unit === n + '-' + k).length]))]))
function watch() {
  const now = new Map([...db.npcBody.iter()].map(b => [b.key, b]))
  for (const f of db.folk.iter()) {
    const b = now.get(f.key), was = bodies.get(f.key), kind = kindOf(f.unit)
    if (kind in top && b && was) top[kind] = Math.max(top[kind], Math.hypot(b.x - was.x, b.z - was.z))
    const way = kind === 'rider' && db.route.key.find(f.key)
    if (way) { legs++; assert.ok(!JSON.parse(way.legs).includes('climb'), 'a rider keeps off ladders') }
  }
  bodies = now
  const open = new Set(), counts = census()
  for (const r of db.training.iter()) {
    const id = r.key + '@' + r.until, [town, kind] = r.unit.split('-'); open.add(id)
    if (jobs.has(id) || !(kind in share) || !before) continue
    trained.push(r.unit)
    // Those in training too, this one left out; nobody else begins in that town in the same look but by the same rule.
    const at = kinds.map(k => before[town][k] / share[k])
    assert.ok(before[town][kind] / share[kind] < Math.min(...at) + 1 + 1e-9, 'nobody a whole share ahead: ' + r.unit + ' ' + JSON.stringify(before[town]))
  }
  jobs = open; before = counts
}
const run = (seconds, folk = true, look = true) => {
  for (let i = 0; i < seconds * 20; i++) {
    clock += 50_000n; a.timestamp.microsSinceUnixEpoch = clock
    const camp = db.campClock.roomId.find('alpha'); if (folk && camp && ++ticks % 2 === 0) { api.campTurn(timer(clock), {clock: camp}); if (look && names.every(n => row(n)?.next >= def.start.built)) watch() }
    const attack = db.attackClock.roomId.find('alpha'); if (attack) api.attackTurn(timer(clock), {clock: attack})
    const shot = db.shotClock.roomId.find('alpha'); if (shot) api.shotTurn(timer(clock), {clock: shot})
  }
}
const marched = () => names.every(n => row(n)?.raids) && top.rider > 5.9
for (let s = 0; s < 900 && !(marched() && names.every(n => trained.includes(n + '-rider') && trained.includes(n + '-fighter') && trained.includes(n + '-archer'))); s += 5) run(5)
for (const u of trained) seen[kindOf(u)]++
console.log('after', Number(clock / 1_000_000n), 's trained', seen, 'fastest second', top, 'raids', names.map(n => row(n).raids))
assert.ok(marched(), 'both went out, riders too')
for (const n of names) for (const k of kinds) assert.ok(trained.includes(n + '-' + k), n + ' trained a ' + k)
assert.ok(legs > 20, 'on routes of their own')
// Looked at once a second here: twenty steps of 0.2 cells for whoever walks, thirty for a rider.
assert.ok(top.fighter <= 4.001 && top.fighter > 3.9, 'on foot as a player walks: ' + top.fighter)
assert.ok(top.rider <= 6.001, 'half as fast again, and no more: ' + top.rider)

// ---- What may hit them ----
// The same arrow, over the head of one on foot and into one who rides.
const hand = () => db.player.identity.find(a.sender)
const pick = kind => [...db.folk.iter()].find(f => kindOf(f.unit) === kind && alive(f))
for (let s = 0; s < 120 && !(pick('rider') && pick('fighter')); s++) run(1, true, false)
const pair = [pick('fighter'), pick('rider')]
for (const f of [...db.folk.iter()]) if (!pair.includes(f)) db.npc.key.update({...db.npc.key.find(f.key), health: 0})
const me = db.motion.identity.find(a.sender)
const bow = db.item.insert({id: 0n, roomId: 'alpha', def: 'bow', owner: '', slot: '', scope: 'alpha', x: Math.round(me.x), z: Math.round(me.z)}).id
api.pickUp(a, {itemId: bow}); api.moveItem(a, {itemId: bow, to: 'kit0.mainHand'}); api.setDrawn(a, {drawn: true})
const up = 4, results = pair.map(f => {
  // Four cells north of the player, on open ground.
  const x = Math.round(me.x), z = Math.round(me.z) + up, health = 5
  for (const o of pair) if (o !== f) db.npcBody.key.update({...db.npcBody.key.find(o.key), x: x + 40, z})
  db.npcBody.key.update({...db.npcBody.key.find(f.key), x, z, y: 0, vy: 0, crouch: false, grip: 0})
  db.npc.key.update({...db.npc.key.find(f.key), x, z, health})
  run(3, false)
  const world = api.inside.sceneOf(a, 'alpha', true).world, eye = world.eye(db.motion.identity.find(a.sender)), feet = world.feet(db.npcBody.key.find(f.key))
  // To pass 2.2 cells over its feet, with a little for the arrow's fall.
  const dy = feet + 2.2 + 0.1 - eye, len = Math.hypot(dy, up)
  api.shootIntent(a, {sequence: hand().actionSeq + 1, ax: 0, ay: Math.round(dy / len * 1000), az: Math.round(up / len * 1000)})
  assert.ok([...db.projectile.iter()].length, 'shot'); run(3, false)
  return health - db.npc.key.find(f.key).health
})
assert.deepEqual([results[0], results[1] > 0], [0, true], 'over one on foot, into one who rides: ' + results)
console.log('PASS riders are trained in their share however dear, go half as fast again by the same steps, keep off ladders, and are hit where they sit')
