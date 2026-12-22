// A lookout over the front gate (towns.ts watch): the archers with the longest
// reach climb it by its own stairs, a step at a time, stay up there while the
// rest march, shoot at foes on the ground and are shot back at; when one falls
// another goes up, and with the tower in ruins they come down.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-watch.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-watch-'))
const {towns: def} = require('./fixtures/towns.cjs')(out, pack => {
  const t = pack.towns, inside = {groups: ['room', 'stair'], frame: 'house'}
  t.tilesets.town.tiles.push({name: 'beacon', group: 'walk', room: 'lookout', sockets: ['open|solid', 'open|solid', 'open|solid', 'open|solid'],
    rows: ['......', '.G..C.', '......', '......', '....G.', '......']})
  t.structures.tower = {tileset: 'town', width: 2, depth: 2, border: 'solid',
    levels: [inside, inside, {groups: ['walk', 'stair'], frame: 'walk', rooms: ['lookout']}],
    openings: [{level: 0, side: 2, socket: 'entry', name: 'door'}]}
  t.buildings.tower = {structure: 'tower', needs: ['barracks'], watch: 2}
  t.order = ['hall', 'farm', 'barracks', 'tower', 'farm', 'farm', 'ring']
  t.start = {gold: 2000, wood: 2000, built: 11, workers: 8}
  t.workers = 8; t.raid = {size: 4, first: 90, for: 120}
}, source => source.replace('speed:20, range:12', "speed:24, range:player.equipment === 'longbow' ? 24 : 16")
  .replace("player.equipment === 'bow')", "player.equipment === 'bow' || player.equipment === 'longbow')"))
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const {checkTowns, planTown} = require(out + '/check/towns.js'), {shapeOf, spanOf} = require(out + '/check/survey.js')
const {Fabric, outlooks, unpackBlocks} = require(out + '/check/masonry.js')

// ---- The data and the plan ----
const bad = tower => assert.throws(() => checkTowns({...def, buildings: {...def.buildings, tower: {...def.buildings.tower, ...tower}}}, () => true, shapeOf, () => true), /watch must be/)
for (const watch of [0, 9, 1.5]) bad({watch})
bad({structure: 'barracks'})
const tile = def.tilesets.town.tileSize
for (let seed = 1; seed <= 12; seed++) for (const front of [0, 1, 2, 3]) {
  const plan = planTown(def, seed, front), to = plan.gates.find(g => g.side === front).in, w = plan.works.find(w => w.name === 'tower')
  const off = Math.hypot((w.tx + 1) * tile - to.x, (w.tz + 1) * tile - to.z)
  assert.ok(off < 8 * tile, 'by the front gate: ' + off)
}

// ---- A room, with nobody near ----
const {api, client, timer, db} = require('./test-module.cjs')(out)
const who = {name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }}
let a = client(who), clock = 1_000_000n, ticks = 0
a.timestamp.microsSinceUnixEpoch = clock
api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
const names = ['ember', 'tide'], row = name => db.town.key.find('alpha/' + name), folk = n => [...db.folk.iter()].filter(f => f.town === 'alpha/' + n && db.npc.key.find(f.key)?.health)
const body = f => db.npcBody.key.find(f.key), archers = n => folk(n).filter(f => f.unit === n + '-archer')
const sites = require(out + '/check/survey.js').townsOf(Number(db.roomSeed.roomId.find('alpha')?.seed ?? 0))
const base = n => sites.find(s => s.name === n).site.base
const top = 9 // two storeys, and a block of the parapet to stand on
const high = n => folk(n).filter(f => body(f).y >= base(n) + top - 0.1)
let bodies = new Map(), held = ''
const shots = new Set()
const watch = () => {
  const now = new Map([...db.npcBody.iter()].map(b => [b.key, b]))
  for (const [key, b] of now) {
    const was = bodies.get(key)
    if (was && key !== held) assert.ok(Math.hypot(b.x - was.x, b.z - was.z) <= 4.001 && b.y - was.y <= 4.5, 'walked every step: ' + key)
  }
  bodies = now
}
const run = (seconds, each) => {
  for (let i = 0; i < seconds * 20; i++) {
    clock += 50_000n; a.timestamp.microsSinceUnixEpoch = clock
    const camp = db.campClock.roomId.find('alpha'); if (camp && ++ticks % 2 === 0) { api.campTurn(timer(clock), {clock: camp}); watch(); each?.() }
    const attack = db.attackClock.roomId.find('alpha'); if (attack) api.attackTurn(timer(clock), {clock: attack})
    const shot = db.shotClock.roomId.find('alpha'); if (shot) api.shotTurn(timer(clock), {clock: shot})
  }
}
const until = (done, seconds, what, each) => { let s = 0; for (; s < seconds && !done(); s++) run(1, each); assert.ok(done(), what + ' within ' + seconds + ' s'); return s }

let s = until(() => names.every(n => high(n).length === 2), 400, 'two of each up there')
for (const n of names) {
  const up = high(n)
  assert.ok(up.every(f => f.unit === n + '-archer' && f.job === 'watch'), 'archers')
  assert.equal(new Set(up.map(f => f.at)).size, 2, 'each a place of their own')
}
console.log('watched after', s, 's')

// Places that see the ground: from the first four every mark round it but what the building itself hides.
const work = n => [...db.townWork.iter()].find(w => w.town === 'alpha/' + n && w.name === 'tower')
const placesOf = n => {
  const p = db.townPlan.key.find(work(n).key), blocks = unpackBlocks(p.blocks)
  return outlooks(new Fabric(blocks, Uint8Array.from(blocks, () => 1), spanOf), spanOf, JSON.parse(p.spots).find(s => s.name === 'lookout'), base(n), 1.5)
}
for (const n of names) { const p = placesOf(n); assert.ok(p.length >= 4 && p.every(q => q.y === base(n) + top), 'in the gaps of the parapet: ' + JSON.stringify(p)) }

// ---- The rest march, these stay ----
s = until(() => names.every(n => row(n).raids), 300, 'both march', () => {
  for (const n of names) if (row(n).raidUntil) for (const f of folk(n)) if (f.job === 'watch') assert.ok(!f.raid, 'not on the march')
})
for (const n of names) assert.equal(high(n).length, 2, 'two of ' + n + ' are up there still')
console.log('marched after', s, 's')

// ---- One on the ground is shot at, and one who can shoot shoots back ----
for (const n of names) db.town.key.update({...row(n), raidUntil: 0n, raidAt: clock + 3_600_000_000n})
for (const f of db.folk.iter()) if (f.raid) db.folk.key.update({...f, raid: false, job: '', at: ''})
until(() => high('ember').length === 2, 300, 'both back up')
const others = () => { for (const f of [...db.folk.iter()]) if (!keep.has(f.key)) db.npc.key.update({...db.npc.key.find(f.key), health: 0}) }
until(() => archers('ember').length >= 3 && archers('tide').length && high('ember').length === 2, 300, 'a third archer')
const [one, two] = high('ember'), third = archers('ember').find(f => !high('ember').some(h => h.key === f.key)), foe = archers('tide')[0]
const keep = new Set([one, two, third, foe].map(f => f.key)); others()
const at = body(one), world = api.inside.sceneOf(a, 'alpha', true)
const spot = (() => { // open ground outside the walls the first of them looks out at
  const w = [...db.townSite.iter()].find(s => s.key === work('ember').key), cx = (w.minX + w.maxX) / 2, cz = (w.minZ + w.maxZ) / 2, dx = Math.sign(Math.round((at.x - cx) / 5.5)), dz = Math.sign(Math.round((at.z - cz) / 5.5))
  for (const d of [8, 7, 9, 6, 10]) for (const side of [0, 1, -1, 2, -2, 3, -3]) {
    const x = Math.round(at.x + dx * d + dz * side), z = Math.round(at.z + dz * d + dx * side)
    let open = true
    for (let y = 0.3; y < 9 && open; y += 0.5) open = !world.world.solid(x, base('ember') + y, z)
    if (open) return {x, z, y: base('ember')}
  }
})()
assert.ok(spot, 'somewhere open below')
const hold = () => { // the foe keeps to the spot, and nobody dies of it
  db.npcBody.key.update({...body(foe), ...spot, vy: 0, crouch: false, grip: 0}); db.npc.key.update({...db.npc.key.find(foe.key), x: spot.x, z: spot.z, health: Math.max(db.npc.key.find(foe.key).health, 1)})
}
db.npc.key.update({...db.npc.key.find(foe.key), health: 40}); for (const f of [one, two]) db.npc.key.update({...db.npc.key.find(f.key), health: 40})
held = foe.key
let down = 0, back = 0
s = until(() => 40 - db.npc.key.find(foe.key).health >= 3, 60, 'hit from above', () => {
  hold()
  for (const p of db.projectile.iter()) if (!shots.has(p.id)) { shots.add(p.id); if (p.y > base('ember') + top) down++; else back++ }
})
assert.ok(high('ember').length === 2, 'and stayed up there')
console.log('three hits after', s, 's;', down, 'arrows down,', back, 'up')

// ---- One falls, the next goes up; and down again from a ruin ----
db.npc.key.update({...db.npc.key.find(foe.key), health: 0})
db.npc.key.update({...db.npc.key.find(one.key), health: 0})
s = until(() => high('ember').length === 2 && high('ember').some(f => f.key !== two.key), 120, 'another takes the place')
const up = high('ember')
const w = work('ember')
for (const r of [...db.townBlocks.iter()]) if (r.work === w.key) db.townBlocks.key.update({...r, state: r.state.replace(/./g, '0')})
db.townWork.key.update({...db.townWork.key.find(w.key), missing: w.total, hurt: 0, stamp: clock + 1n})
until(() => !folk('ember').some(f => f.job === 'watch') && up.every(f => !db.npc.key.find(f.key)?.health || body(f).y < base('ember') + 1), 120, 'down from a tower in ruins')
console.log('relieved after', s, 's')
console.log('PASS archers climb the lookout, stay while the rest march, shoot down at foes and are relieved')
