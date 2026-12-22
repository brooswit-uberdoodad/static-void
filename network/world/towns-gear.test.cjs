// Gear on a town's soldiers (townsfolk.ts gather): each comes with a real set,
// goes over to something better that lies in reach of a way, leaves what it
// takes the place of, and everything they carry falls with them, once. The
// same items, upgrades and winner as for everybody (gear.test.cjs has those).
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-gear.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-gear-'))
const kit = (def, rest = {}) => ({'kit0.mainHand': def, feet: 'boots', ...rest})
const {towns} = require('./fixtures/towns.cjs')(out, pack => {
  const t = pack.towns
  t.start = {gold: 20000, wood: 20000, built: 8, workers: 2}
  t.workers = 2; t.raid = {size: 20, first: 3600, for: 300}
  for (const town of t.towns) for (const u of town.units) if (u.role === 'soldier') {
    u.gear = [kit(u.equipment, {head: 'helmet'})]; u.scavenge = 12; u.seconds = 1; u.cost = {gold: 1}
  }
}, source => {
  const edit = (from, to) => { assert.ok(source.includes(from), from); source = source.replace(from, to) }
  edit('block?:boolean, pierce?:number, cleave?:number}>', 'block?:boolean, pierce?:number, cleave?:number, worth?:number}>')
  edit("  sword: {hand:'one',", "  katana: {worth:6, hand:'one', equipment:'sword'},\n  sword: {worth:2, hand:'one',"); edit("handaxe: {hand:'one',", "handaxe: {worth:4, hand:'one',")
  edit("  bow: {hand:'two', equipment:'bow'},", "  bow: {worth:1, hand:'two', equipment:'bow'},\n  longbow: {worth:3, hand:'two', equipment:'bow'}, helmet: {slots:['head']}, boots: {slots:['feet']},")
  return source
})
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const {checkTowns} = require(out + '/check/towns.js'), {towns: def, shapeOf, townsOf} = require(out + '/check/survey.js')
const {packBlocks, unpackBlocks, SECTION} = require(out + '/check/masonry.js')
assert.throws(() => checkTowns({...def, towns: [{...def.towns[0], units: [{...def.towns[0].units[0], scavenge: 17}]}, def.towns[1]]},
  () => true, shapeOf, () => true), /scavenge must be/)

const {api, client, timer, db} = require('./test-module.cjs')(out)
const id = name => ({name, isEqual(o) { return o === this }, toHexString() { return 'c0ffee' + name }})
let a = client(id('A'))
let clock = 1_000_000n, ticks = 0
const run = (seconds, folk = true) => {
  for (let i = 0; i < seconds * 20; i++) {
    clock += 50_000n; a.timestamp.microsSinceUnixEpoch = clock
    const camp = db.campClock.roomId.find('alpha'); if (folk && camp && ++ticks % 2 === 0) api.campTurn(timer(clock), {clock: camp})
    const attack = db.attackClock.roomId.find('alpha'); if (attack) api.attackTurn(timer(clock), {clock: attack})
    const shot = db.shotClock.roomId.find('alpha'); if (shot) api.shotTurn(timer(clock), {clock: shot})
  }
}
a.timestamp.microsSinceUnixEpoch = clock
api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
const soldiers = kind => [...db.folk.iter()].filter(f => f.unit === 'ember-' + kind && db.npc.key.find(f.key)?.health)
const item = id => db.item.id.find(id), gearOf = f => [...db.item.iter()].filter(i => i.owner === 'npc:' + f.key)
const held = f => gearOf(f).find(i => i.slot === 'kit0.mainHand')
const lie = (def, x, z) => db.item.insert({id: 0n, roomId: 'alpha', def, owner: '', slot: '', scope: 'alpha', x, z}).id
for (let s = 0; s < 180 && (soldiers('fighter').length < 2 || !soldiers('archer').length); s++) run(1)
run(20) // to the gate, and at rest
const [one, two] = soldiers('fighter'), [archer] = soldiers('archer')
assert.ok(one && two && archer, 'two fighters and an archer in arms')
assert.deepEqual(gearOf(one).map(i => i.def).sort(), ['boots', 'helmet', 'sword'])

// Two axes near the gate: a fighter takes each, and leaves its sword there.
const at = db.npc.key.find(one.key)
const axes = [lie('handaxe', at.x + 3, at.z), lie('handaxe', at.x - 3, at.z)].sort(), spare = lie('sword', at.x + 2, at.z + 1)
run(40)
const fighters = soldiers('fighter'), armed = fighters.filter(f => held(f).def === 'handaxe')
assert.deepEqual(armed.map(f => held(f).id).sort(), axes, 'the same two axes, one each')
assert.equal([...db.item.iter()].filter(i => i.owner === '' && i.def === 'sword' && Math.hypot(i.x - at.x, i.z - at.z) < 20).length, 
  3, 'two swords left for them, and one nobody wanted')
assert.equal(item(spare).owner, ''); assert.equal(held(archer).def, 'bow', 'an archer keeps to bows')
assert.ok(armed.every(f => gearOf(f).length === 3), 'nothing else changed hands')
const long = lie('longbow', at.x, at.z + 2)
run(40)
assert.ok(soldiers('archer').some(f => held(f).id === long), 'and takes a better one')

// A hand's breadth too far, from where one stands about in its cell, cornerwise: it takes the step.
{
  const f = soldiers('fighter')[0], b = db.npcBody.key.find(f.key), x = Math.round(b.x), z = Math.round(b.z)
  for (const o of soldiers('fighter')) if (o.key !== f.key) db.npc.key.update({...db.npc.key.find(o.key), health: 0})
  db.npcBody.key.update({...b, x: x - 0.09, z: z - 0.09}); db.npc.key.update({...db.npc.key.find(f.key), x, z})
  const blade = lie('katana', x + 1, z + 1)
  run(15); assert.equal(item(blade).owner, 'npc:' + f.key, 'taken from the next cell')
  for (let s = 0; s < 60 && soldiers('fighter').length < 3; s++) run(1)
}

// Out of reach: they look now and then, and go on standing guard.
const far = lie('handaxe', at.x + 400, at.z), before = soldiers('fighter').length
run(10)
assert.equal(item(far).owner, ''); assert.ok(soldiers('fighter').length >= before)

// ---- Walls ----
// A player as one who saved their game somewhere and comes back to it.
const hand = () => db.player.identity.find(a.sender)
function visit(x, z, feet) {
  if (db.explorer.identity.find(a.sender)) api.leave(a)
  db.lastTile.identity.update({...db.lastTile.identity.find(a.sender), x: Math.round(x), z: Math.round(z), feet})
  a = client(a.sender); a.timestamp.microsSinceUnixEpoch = clock
  api.joinRoom(a, {roomId: 'alpha', intent: 'resume'})
  db.motion.identity.update({...db.motion.identity.find(a.sender), x, z, y: feet})
}
{
  const farm = [...db.townWork.iter()].find(w => w.town === 'alpha/ember' && w.name === 'farm' && w.finished)
  const plan = () => db.townPlan.key.find(farm.key), blocks = unpackBlocks(plan().blocks), was = plan(), rows = [...db.townBlocks.iter()].filter(s => s.work === farm.key)
  const here = townsOf(parseInt(db.town.key.find('alpha/ember').plan)).find(t => t.name === 'ember'), {base} = here.site
  const [x0, x1, z0, z1] = [Math.min(...blocks.map(b => b.x)), Math.max(...blocks.map(b => b.x)), Math.min(...blocks.map(b => b.z)), Math.max(...blocks.map(b => b.z))]
  const solid = (x, z, up = 0.5) => api.inside.sceneOf(a, 'alpha', true).world.solid(x, base + up, z)
  // Its blocks as they are now: some taken away, or more of them than were planned.
  const stamp = more => db.townWork.key.update({...db.townWork.key.find(farm.key), stamp: clock + 1n, ...more})
  function set(all, state) {
    db.townPlan.key.update({...plan(), blocks: packBlocks(all), full: '1'.repeat(all.length)})
    for (const row of [...db.townBlocks.iter()]) if (row.work === farm.key) db.townBlocks.key.delete(row.key)
    for (let s = 0; s * SECTION < all.length; s++)
      db.townBlocks.insert({...rows[0], key: farm.key + '/' + s, section: s, state: all.slice(s * SECTION, (s + 1) * SECTION).map(state).join('')})
    db.townSite.key.update({...db.townSite.key.find(farm.key), sections: Math.ceil(all.length / SECTION)})
    stamp({total: all.length}); run(0.05, false)
  }
  const shut = [], outer = []
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) if (x === x0 || x === x1 || z === z0 || z === z1) (solid(x, z) ? outer : shut).push({x, z})
  assert.ok(shut.length === 2, 'one doorway, two cells wide: ' + shut.length)
  // A wall with open floor behind it and open ground before it.
  const wall = outer.map(({x, z}) => ({x, z, dx: x === x0 ? 1 : x === x1 ? -1 : 0, dz: z === z0 ? 1 : z === z1 ? -1 : 0}))
    .find(w => Math.abs(w.dx) + Math.abs(w.dz) === 1 && !shut.some(s => Math.hypot(s.x - w.x, s.z - w.z) < 4) &&
      [1, 2].every(k => !solid(w.x + k * w.dx, w.z + k * w.dz)) && [1, 2].every(k => !solid(w.x - k * w.dx, w.z - k * w.dz)))
  assert.ok(wall, 'a wall to stand at')
  const out = {x: wall.x - 0.82 * wall.dx, z: wall.z - 0.82 * wall.dz}, within = {x: wall.x + 0.55 * wall.dx, z: wall.z + 0.55 * wall.dz}
  const pick = i => { api.pickUp(a, {itemId: i}); return item(i).owner === a.sender.toHexString() }, putBack = i => api.dropItem(a, {itemId: i})
  visit(out.x, out.z, base)
  const axe = lie('sword', within.x, within.z)
  assert.ok(!pick(axe), 'not through a wall')
  const everything = () => '1', gone = b => b.x === wall.x && b.z === wall.z && b.y >= base && b.y < base + 3 ? '0' : '1'
  set(blocks, gone); assert.ok(pick(axe), 'through the hole where the wall was, from the same spot'); set(blocks, everything)
  // Through the doorway, and not from the floor above.
  const sill = shut[0], [ix, iz] = [sill.x === x0 ? 1 : sill.x === x1 ? -1 : 0, sill.z === z0 ? 1 : sill.z === z1 ? -1 : 0]
  visit(sill.x - 0.6 * ix, sill.z - 0.6 * iz, base); const mat = lie('sword', sill.x + 0.6 * ix, sill.z + 0.6 * iz)
  assert.ok(pick(mat), 'through an open doorway')
  const roof = Math.max(...api.inside.sceneOf(a, 'alpha', true).columns(sill.x + ix, sill.z + iz).spans.map(s => s.hi)), below = lie('sword', sill.x + ix, sill.z + iz)
  visit(sill.x + ix, sill.z + iz, roof); assert.ok(!pick(below), 'not from the floor above'); visit(sill.x + ix, sill.z + iz, base); assert.ok(pick(below), 'but beside it')

  // A soldier who wants what lies in there: not while there is no way in, and then by the way in.
  visit(0, 0, 0)
  const plugged = [...blocks, ...shut.flatMap(({x, z}) => [0, 1, 2].map(k => ({...blocks.find(b => b.x === outer[0].x && b.z === outer[0].z), x, z, y: base + k})))]
  set(plugged, everything)
  const v = soldiers('fighter').find(f => gearOf(f).every(i => i.def !== 'katana')), best = lie('katana', within.x, within.z)
  const place = () => { db.npcBody.key.update({...db.npcBody.key.find(v.key), x: out.x, z: out.z, y: base, vy: 0}); db.npc.key.update({...db.npc.key.find(v.key), x: Math.round(out.x), z: Math.round(out.z)})
    if (db.route.key.find(v.key)) db.route.key.delete(v.key); db.folk.key.update({...db.folk.key.find(v.key), job: '', at: '', leg: 0}) }
  // Kept where they stand until they have looked round, as they do every few seconds.
  for (let k = 0; k < 180; k++) { place(); run(0.1); assert.notEqual(db.folk.key.find(v.key).job, 'loot', 'no way to it') }
  assert.equal(item(best).owner, '', 'nobody takes it through the wall')
  set(blocks, everything)
  for (let k = 0; k < 180 && db.folk.key.find(v.key).job !== 'loot'; k++) { place(); run(0.1) }
  let from
  for (let k = 0; k < 300 && !from; k++) { run(0.1); const o = item(best).owner; if (o) from = db.npcBody.key.find(o.slice(4)) }
  assert.ok(from && from.x > x0 && from.x < x1 && from.z > z0 && from.z < z1, 'once there is, one goes in and takes it')
  set(blocks, everything); db.townPlan.key.update(was); for (const r of rows) db.townBlocks.key.update(r); stamp({stamp: clock + 2n}); run(1)
}

// All of it falls with them, where they fell, once.
const dead = soldiers('fighter').find(f => held(f).def === 'handaxe'), had = gearOf(dead).map(i => i.id).sort()
// A little way off from the rest, so that the swing meets nobody else first.
{
  const at = db.npcBody.key.find(dead.key), alone = (x, z) => [...db.npcBody.iter()].every(o => o.key === dead.key || Math.hypot(o.x - x, o.z - z) > 4)
  const scene = api.inside.sceneOf(a, 'alpha', true), open = (x, z) => [-1, 0, 1].every(d => scene.columns(x + d, z) && !scene.columns(x + d, z).spans.length)
  let spot
  for (let r = 0; r < 30 && !spot; r++) for (let dx = -r; dx <= r && !spot; dx++) for (const dz of [-r, r]) {
    const x = Math.round(at.x) + dx, z = Math.round(at.z) + dz; if (alone(x, z) && open(x, z)) { spot = {x, z}; break }
  }
  assert.ok(spot, 'somewhere to be alone')
  db.npcBody.key.update({...at, ...spot}); db.npc.key.update({...db.npc.key.find(dead.key), ...spot})
}
const body = db.npcBody.key.find(dead.key)
db.npc.key.update({...db.npc.key.find(dead.key), health: 1})
const px = Math.round(body.x) - 1, pz = Math.round(body.z)
visit(px, pz, body.y)
const blade = lie('sword', px, pz)
api.pickUp(a, {itemId: blade}); api.moveItem(a, {itemId: blade, to: 'kit0.mainHand'}); api.setDrawn(a, {drawn: true})
api.windUp(a, {sequence: hand().actionSeq + 1, ax: 1_000_000, az: 0, strafe: 0}); api.cancelAttack(a)
run(1, false)
assert.equal(db.npc.key.find(dead.key)?.health ?? 0, 0, 'a player kills them')
for (const i of had) assert.ok(item(i) && item(i).owner !== 'npc:' + dead.key && Math.hypot(item(i).x - body.x, item(i).z - body.z) < 3, 'their gear lies there')
console.log('PASS town soldiers come with real gear, take a better weapon each and leave the old one, archers keep to bows, and a wall is in everybody\'s way')
