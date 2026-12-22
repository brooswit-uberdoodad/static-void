// A town's trades (towns.ts takes and forges): a mill that takes in the wood
// near the gate it comes by, and a smith who makes better arms for the soldiers
// one at a time, each paid for, laid by the anvil, and fetched on foot. Both
// towns run with nobody near; every coin and log is accounted for throughout.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-trades.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-trades-'))
const {towns: def} = require('./fixtures/towns.cjs')(out, pack => {
  const t = pack.towns
  Object.assign(t.buildings, {
    mill: {structure: 'farm', needs: ['farm'], takes: ['wood']},
    smith: {structure: 'farm', needs: ['mill'], forges: [
      {item: 'katana', cost: {gold: 40, wood: 10}, seconds: 6}, {item: 'longbow', cost: {gold: 20, wood: 20}, seconds: 4}]}})
  t.buildings.farm.food = 3
  t.order = ['hall', 'farm', 'barracks', 'farm', 'farm', 'mill', 'smith']
  // Every building stands on the first day; the wall, and all else, is theirs to pay for.
  t.start = {gold: 200, wood: 40, built: 14, workers: 8}
  t.workers = 8; t.raid = {size: 30, first: 3600, for: 300}
  for (const town of t.towns) for (const u of town.units) if (u.role === 'soldier') {
    u.gear = [{'kit0.mainHand': u.equipment, feet: 'boots'}]; u.seconds = 2; u.cost = {gold: 20}
    if (u.equipment === 'bow') { u.needs = ['mill']; u.at = 'smith' } // learnt where the bows are made: a place may do both
  }
}, source => {
  const edit = (from, to) => { assert.ok(source.includes(from), from); source = source.replace(from, to) }
  edit('block?:boolean, pierce?:number, cleave?:number}>', 'block?:boolean, pierce?:number, cleave?:number, worth?:number}>')
  edit("  sword: {hand:'one',", "  katana: {worth:6, hand:'one', equipment:'sword'},\n  sword: {worth:2, hand:'one',")
  edit("  bow: {hand:'two', equipment:'bow'},", "  bow: {worth:1, hand:'two', equipment:'bow'},\n  longbow: {worth:3, hand:'two', equipment:'bow'}, boots: {slots:['feet']},")
  return source
})
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const {checkTowns, planTown, blockOf} = require(out + '/check/towns.js'), {shapeOf, townsOf} = require(out + '/check/survey.js')
const {unpackBlocks, SECTION} = require(out + '/check/masonry.js')

// ---- The data ----
const smith = change => ({...def, buildings: {...def.buildings, smith: {...def.buildings.smith, ...change}}})
const bad = (change, why) => assert.throws(() => checkTowns(smith(change), () => true, shapeOf, () => true), why)
bad({takes: ['stone']}, /takes must list/); bad({takes: []}, /takes must list/); bad({forges: []}, /forges must list/)
bad({forges: [{item: 'katana', cost: {gold: -1}, seconds: 1}]}, /gold and wood/); bad({forges: [{item: 'katana', cost: {}, seconds: -1}]}, /seconds/)

// The mill is close to the gate the wood comes in by, whatever the seed. A plan
// in which nothing takes loads is as it was, wherever they come from.
const {tileSize} = Object.values(def.tilesets)[0]
let nearer = 0, sites = 0
for (let seed = 1; seed <= 24; seed++) for (const {site, plan} of townsOf(seed)) {
  const wood = {x: site.forest.x - site.x, z: site.forest.z - site.z}, far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
  const gate = [...plan.gates].sort((a, b) => far(a.out, wood) - far(b.out, wood))[0], at = name => plan.works.find(w => w.name === name).front
  sites++; if (far(at('mill'), gate.in) < far(at('hall'), gate.in)) nearer++
  assert.ok(far(at('mill'), gate.in) < 8 * tileSize, 'a mill by the gate: ' + far(at('mill'), gate.in))
}
assert.equal(nearer, sites, 'nearer than the hall in each')
const plain = {...def, buildings: {...def.buildings, mill: {...def.buildings.mill, takes: undefined}}}
assert.deepEqual(planTown(plain, 5, 0, {wood: {x: 300, z: 0}}), planTown(plain, 5, 0))

// ---- A room, with nobody near ----
const {api, client, timer, db} = require('./test-module.cjs')(out)
const who = {name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }}
let a = client(who), clock = 1_000_000n, ticks = 0
a.timestamp.microsSinceUnixEpoch = clock
api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
const names = ['ember', 'tide'], key = name => 'alpha/' + name, row = name => db.town.key.find(key(name))
const here = name => townsOf(parseInt(row(name).plan)).find(t => t.name === name)
const workOf = (name, what) => [...db.townWork.iter()].find(w => w.town === key(name) && w.name === what)
const soldiers = name => [...db.folk.iter()].filter(f => f.town === key(name) && !f.unit.endsWith('worker') && db.npc.key.find(f.key)?.health)
const weapon = f => [...db.item.iter()].find(i => i.owner === 'npc:' + f.key && i.slot === 'kit0.mainHand')
const room = (name, what) => JSON.parse(db.townPlan.key.find(workOf(name, what).key).spots)
const anvil = name => room(name, 'smith')[0] // these have no room of that name: just inside the door
const lying = name => [...db.item.iter()].filter(i => !i.owner && Math.hypot(i.x - anvil(name).x, i.z - anvil(name).z) < 1)

const plans = new Map(), blocksOf = work => { if (!plans.has(work)) plans.set(work, unpackBlocks(db.townPlan.key.find(work).blocks)); return plans.get(work) }
const read = () => ({
  towns: Object.fromEntries(names.map(n => [n, {...row(n)}])), folk: new Map([...db.folk.iter()].map(f => [f.key, f])), blocks: new Map([...db.townBlocks.iter()].map(s => [s.key, s])),
  jobs: new Map([...db.training.iter()].map(t => [t.key + '@' + t.until, t])), bodies: new Map([...db.npcBody.iter()].map(b => [b.key, b])),
  felled: [...db.felling.iter()].reduce((n, f) => n + def.wood.each - f.left, 0)})
const brought = {ember: {hall: 0, mill: 0, gold: 0}, tide: {hall: 0, mill: 0, gold: 0}}, forged = [], fetched = []
let was, arms = new Map(), wild = false
function watch() {
  const now = read()
  if (was && !wild) {
    let logs = now.felled - was.felled
    for (const n of names) {
      const t = now.towns[n], b = was.towns[n], has = (r, what) => r.towns[n][what] + r.towns[n]['war' + what[0].toUpperCase() + what.slice(1)] +
        [...r.folk.values()].reduce((s, f) => s + (f.town === key(n) ? f[what] : 0), 0)
      const due = {gold: b.ore - t.ore, wood: 0}
      for (const [k, s] of now.blocks) if (s.work.startsWith(key(n) + '/') && s.state !== was.blocks.get(k)?.state) for (let i = 0; i < s.state.length; i++)
        if (parseInt(s.state[i], 36) > parseInt(was.blocks.get(k)?.state[i] ?? '0', 36)) { const p = blockOf(def, t.index, blocksOf(s.work)[s.section * SECTION + i].id); due.gold -= p.gold; due.wood -= p.wood }
      for (const [k, r] of now.jobs) if (r.town === key(n) && !was.jobs.has(k)) {
        const piece = r.unit.startsWith('forge:') && def.buildings.smith.forges.find(p => 'forge:' + p.item === r.unit)
        const {cost} = piece || def.towns[t.index].units.find(u => u.creature === r.unit)
        due.gold -= cost.gold ?? 0; due.wood -= cost.wood ?? 0
        if (piece) {
          forged.push(n + ' ' + piece.item)
          assert.equal(Number(r.until - clock), piece.seconds * 1e6)
          assert.ok(soldiers(n).some(f => weapon(f).def === (piece.item === 'katana' ? 'sword' : 'bow')), 'only what somebody would take')
          assert.ok(!lying(n).some(i => i.def === piece.item), 'one at a time')
        }
      }
      for (const [k, f] of was.folk) if (f.town === key(n) && !now.folk.has(k)) { due.gold -= f.gold; due.wood -= f.wood }
      assert.equal(has(now, 'gold') - has(was, 'gold'), due.gold, n + "'s gold at " + clock)
      logs -= has(now, 'wood') - has(was, 'wood') - due.wood
      assert.ok(t.gold >= 0 && t.wood >= 0 && t.warGold >= 0 && t.warWood >= 0, 'never in debt')
      // Where each load went in.
      for (const [k, f] of was.folk) if (f.town === key(n) && f.gold + f.wood && now.folk.get(k) && !(now.folk.get(k).gold + now.folk.get(k).wood)) {
        const body = now.bodies.get(k), by = what => { const w = workOf(n, what), all = blocksOf(w.key)
          return body.x >= Math.min(...all.map(q => q.x)) - 4 && body.x <= Math.max(...all.map(q => q.x)) + 4 && body.z >= Math.min(...all.map(q => q.z)) - 4 && body.z <= Math.max(...all.map(q => q.z)) + 4 }
        const at = by('mill') ? 'mill' : by('hall') ? 'hall' : assert.fail('a load put in nowhere')
        if (f.gold) { assert.equal(at, 'hall', 'gold goes to the hall'); brought[n].gold++ }
        else brought[n][at]++
      }
    }
    assert.equal(logs, 0, 'wood comes off trees at ' + clock)
    for (const [k, b] of now.bodies) if (was.bodies.has(k)) assert.ok(Math.hypot(b.x - was.bodies.get(k).x, b.z - was.bodies.get(k).z) < 8, 'nobody is moved: a second of walking at most')
  }
  // Whoever has a better weapon than they came with got it at the anvil, on foot.
  for (const n of names) for (const f of soldiers(n)) {
    const it = weapon(f), before = arms.get(f.key)
    if (before && it && before !== it.id) { const body = db.npcBody.key.find(f.key); fetched.push(n + ' ' + it.def)
      assert.ok(Math.hypot(body.x - anvil(n).x, body.z - anvil(n).z) < 5, 'taken from beside the anvil') }
    if (it) arms.set(f.key, it.id)
  }
  was = now
}
const run = seconds => {
  for (let i = 0; i < seconds * 20; i++) {
    clock += 50_000n; a.timestamp.microsSinceUnixEpoch = clock
    const camp = db.campClock.roomId.find('alpha'); if (camp && ++ticks % 2 === 0) { api.campTurn(timer(clock), {clock: camp}); if (was || names.every(n => row(n)?.next >= def.start.built && row(n).born >= def.start.workers)) watch() }
    const attack = db.attackClock.roomId.find('alpha'); if (attack) api.attackTurn(timer(clock), {clock: attack})
  }
}
run(3)
for (const n of names) for (const w of ['mill', 'smith', 'barracks']) assert.ok(workOf(n, w)?.finished, n + ' ' + w)
const armed = n => soldiers(n).length >= 8 && soldiers(n).every(f => ['katana', 'longbow'].includes(weapon(f).def))
for (let s = 0; s < 14 * 60 && !(names.every(armed) && brought.tide.mill > 5); s += 5) run(5)
console.log('after', Number(clock / 1_000_000n), 's', brought, forged.length, 'made', fetched.length, 'fetched', names.map(n => soldiers(n).length + ' soldiers'))
for (const n of names) {
  assert.ok(armed(n), n + ' armed all its soldiers: ' + soldiers(n).map(f => weapon(f).def))
  assert.ok(fetched.includes(n + ' katana') && fetched.includes(n + ' longbow'))
}
assert.equal(forged.length, fetched.length, 'as many made as fetched')
// Tide's people come by the mill on their way in. Ember's trees are across the
// town from its gates, and with no wall yet the hall is the shorter walk.
assert.ok(brought.tide.mill > 5 && !brought.tide.hall, "Tide's wood goes to its mill: " + JSON.stringify(brought))
assert.ok(names.every(n => brought[n].gold > 5))
const quiet = forged.length
run(20); assert.equal(forged.length, quiet, 'and nothing more is made once nobody needs it')

// ---- A mill knocked down ----
// Its wood goes to the hall, and no archer is trained, until it is mended.
wild = true
const mill = workOf('ember', 'mill'), all = blocksOf(mill.key)
for (const s of [...db.townBlocks.iter()]) if (s.work === mill.key) db.townBlocks.key.update({...s, state: s.state.replace(/./g, '0')})
db.townWork.key.update({...mill, missing: all.length, hurt: 0, stamp: clock + 1n})
db.town.key.update({...row('ember'), gold: 0, wood: 0, warGold: 5000, warWood: 5000})
const fell = () => { for (const f of soldiers('ember')) db.npc.key.update({...db.npc.key.find(f.key), health: 0}) }
fell()
run(4)
const mended = () => { const w = workOf('ember', 'mill'); return w.missing * 2 < w.total }
let trained = 0
for (let s = 0; s < 600 && !mended(); s++) { run(1); if (!mended()) trained += [...db.training.iter()].filter(r => r.unit === 'ember-archer').length }
assert.ok(mended(), 'its people raise it again'); assert.equal(trained, 0, 'no archers meanwhile')
fell(); run(60); assert.ok([...db.training.iter()].some(r => r.unit === 'ember-archer') || soldiers('ember').some(f => f.unit === 'ember-archer'), 'and then again')

// ---- What a player may do about it ----
// A piece by the anvil is anybody's: a player who gets there first keeps it.
const smithy = anvil('ember')
db.town.key.update({...row('ember'), warGold: 5000, warWood: 5000})
if (db.explorer.identity.find(a.sender)) api.leave(a)
db.lastTile.identity.update({...db.lastTile.identity.find(a.sender), x: Math.round(smithy.x), z: Math.round(smithy.z), feet: smithy.y})
a = client(who); a.timestamp.microsSinceUnixEpoch = clock
api.joinRoom(a, {roomId: 'alpha', intent: 'resume'})
let mine
for (let s = 0; s < 3000 && !mine; s++) {
  run(0.1)
  const it = lying('ember').find(i => ['katana', 'longbow'].includes(i.def))
  if (it) { api.pickUp(a, {itemId: it.id}); mine = it }
}
assert.ok(mine, 'something was made'); assert.equal(db.item.id.find(mine.id).owner, who.toHexString())
assert.equal(db.issued.id.find(mine.id), undefined, 'theirs for good')
console.log('PASS wood goes to the mill by its gate, a smith arms every soldier one paid piece at a time and they walk over for it, a mill knocked down stops both its trades, and a player can get to the anvil first')
