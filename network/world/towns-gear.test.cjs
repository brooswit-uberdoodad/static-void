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
  edit("  sword: {hand:'one',", "  sword: {worth:2, hand:'one',"); edit("handaxe: {hand:'one',", "handaxe: {worth:4, hand:'one',")
  edit("  bow: {hand:'two', equipment:'bow'},", "  bow: {worth:1, hand:'two', equipment:'bow'},\n  longbow: {worth:3, hand:'two', equipment:'bow'}, helmet: {slots:['head']}, boots: {slots:['feet']},")
  return source
})
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const {checkTowns} = require(out + '/check/towns.js'), {towns: def, shapeOf} = require(out + '/check/survey.js')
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

// Out of reach: they look now and then, and go on standing guard.
const far = lie('handaxe', at.x + 400, at.z), before = soldiers('fighter').length
run(10)
assert.equal(item(far).owner, ''); assert.ok(soldiers('fighter').length >= before)

// All of it falls with them, where they fell, once.
const dead = armed[0], had = gearOf(dead).map(i => i.id).sort(), body = db.npcBody.key.find(dead.key)
db.npc.key.update({...db.npc.key.find(dead.key), health: 1})
// A player beside them, as one who saved their game here and comes back to it.
const px = Math.round(body.x) - 1, pz = Math.round(body.z)
if (db.explorer.identity.find(a.sender)) api.leave(a)
db.lastTile.identity.update({...db.lastTile.identity.find(a.sender), x: px, z: pz, feet: body.y})
a = client(a.sender); a.timestamp.microsSinceUnixEpoch = clock
api.joinRoom(a, {roomId: 'alpha', intent: 'resume'})
const blade = lie('sword', px, pz), hand = () => db.player.identity.find(a.sender)
api.pickUp(a, {itemId: blade}); api.moveItem(a, {itemId: blade, to: 'kit0.mainHand'}); api.setDrawn(a, {drawn: true})
api.windUp(a, {sequence: hand().actionSeq + 1, ax: 1_000_000, az: 0, strafe: 0}); api.cancelAttack(a)
run(1, false)
assert.equal(db.npc.key.find(dead.key)?.health ?? 0, 0, 'a player kills them')
for (const i of had) assert.ok(item(i) && item(i).owner !== 'npc:' + dead.key && Math.hypot(item(i).x - body.x, item(i).z - body.z) < 3, 'their gear lies there')
console.log('PASS town soldiers come with real gear, take a better weapon each and leave the old one, and archers keep to bows')
